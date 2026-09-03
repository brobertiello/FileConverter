import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readImageMetadata } from '../../src/handlers/image/shared/metadata';

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/video/${name}`, import.meta.url));

interface MediaFacts {
  width: number;
  height: number;
  duration: number;
}

interface Converted {
  handler: string;
  warnings: string[];
  dimensions: string | null;
  duration: string | null;
  bytes(): Promise<Uint8Array>;
  /** Loads the result into a <video> element; null when the browser cannot decode it. */
  media(): Promise<MediaFacts | null>;
}

async function convert(
  page: Page,
  name: string,
  target: string,
  configure?: (card: Locator) => Promise<void>,
  index = 0
): Promise<Converted> {
  await page.getByTestId('file-input').setInputFiles(fixture(name));
  const card = page.getByTestId('job-card').nth(index);
  await expect(card).toHaveAttribute('data-status', 'ready');
  await card.getByTestId('target-select').selectOption(target);
  if (configure) {
    await card.getByTestId('options-toggle').click();
    await configure(card);
  }
  await card.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 120_000 });
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  expect(href).toMatch(/^blob:/);
  const handler = (await card.getAttribute('data-handler')) ?? '';
  const warnings = await card.getByTestId('result-warning').allTextContents();
  const text = async (id: string) =>
    (await card.getByTestId(id).count())
      ? ((await card.getByTestId(id).textContent())?.replace(/^\s*·\s*/, '').trim() ?? null)
      : null;
  return {
    handler,
    warnings,
    dimensions: await text('result-dimensions'),
    duration: await text('result-duration'),
    bytes: async () => {
      const b64 = await page.evaluate(async (url) => {
        const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
        let s = '';
        for (const b of bytes) s += String.fromCharCode(b);
        return btoa(s);
      }, href);
      return new Uint8Array(Buffer.from(b64, 'base64'));
    },
    media: () =>
      page.evaluate(
        (url) =>
          new Promise<MediaFacts | null>((resolve) => {
            const video = document.createElement('video');
            video.preload = 'metadata';
            video.muted = true;
            video.onloadedmetadata = () =>
              resolve({
                width: video.videoWidth,
                height: video.videoHeight,
                duration: video.duration,
              });
            video.onerror = () => resolve(null);
            setTimeout(() => resolve(null), 10_000);
            video.src = url;
          }),
        href
      ),
  };
}

const canDecodeH264 = (page: Page) =>
  page.evaluate(async () => {
    try {
      return (await VideoDecoder.isConfigSupported({ codec: 'avc1.42E01E' })).supported === true;
    } catch {
      return false;
    }
  });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test.describe('video conversions', () => {
  test('MOV → MP4 copies the streams and keeps the rotation @webkit', async ({ page }) => {
    const out = await convert(page, 'clip-rotated.mov', 'video/mp4');
    expect(out.handler).toBe('mediabunny-remux');
    expect(out.warnings.join(' ')).toContain('Streams copied without re-encoding');
    expect(out.dimensions).toBe('240×320'); // stored 320×240, shown rotated
    expect(out.duration).toBe('0:02');
    if (await canDecodeH264(page)) {
      const facts = await out.media();
      expect(facts).not.toBeNull();
      expect([facts!.width, facts!.height]).toEqual([240, 320]);
      expect(facts!.duration).toBeGreaterThan(1.7);
      expect(facts!.duration).toBeLessThan(2.3);
    }
  });

  test('MP4 → MKV and MKV → MP4 are remuxes; extra audio tracks survive', async ({ page }) => {
    const mkv = await convert(page, 'clip-h264.mp4', 'video/x-matroska');
    expect(mkv.handler).toBe('mediabunny-remux');
    const mp4 = await convert(page, 'clip-two-audio.mkv', 'video/mp4', undefined, 1);
    expect(mp4.handler).toBe('mediabunny-remux');
    expect(mp4.warnings.join(' ')).not.toContain('dropped');
    const bytes = await mp4.bytes();
    expect(String.fromCharCode(...bytes.subarray(4, 8))).toBe('ftyp');
  });

  test('a quality change forces a WebCodecs re-encode', async ({ page }) => {
    const out = await convert(page, 'clip-vp9.webm', 'video/webm', async (card) => {
      await card.getByTestId('reencode-toggle').check();
      await card.getByTestId('quality-slider').fill('30');
    });
    expect(out.handler).toBe('mediabunny-transcode');
    const facts = await out.media();
    expect(facts).not.toBeNull();
    expect([facts!.width, facts!.height]).toEqual([320, 240]);
    expect(facts!.duration).toBeGreaterThan(1.7);
  });

  test('WebM → MP4 re-encodes into a codec MP4 can hold and explains why', async ({ page }) => {
    const out = await convert(page, 'clip-vp9.webm', 'video/mp4', async (card) => {
      // AV1 is encodable in every Chromium build; H.264 depends on the platform.
      await card.getByTestId('video-codec').selectOption('av1');
    });
    expect(out.handler).toBe('mediabunny-transcode');
    const facts = await out.media();
    expect(facts).not.toBeNull();
    expect([facts!.width, facts!.height]).toEqual([320, 240]);
    const bytes = await out.bytes();
    expect(String.fromCharCode(...bytes.subarray(4, 8))).toBe('ftyp');
  });

  test('trimming shortens the output', async ({ page }) => {
    const out = await convert(page, 'clip-vp9.webm', 'video/webm', async (card) => {
      await card.getByTestId('reencode-toggle').check();
      await card.getByTestId('trim-start').fill('0.5');
      await card.getByTestId('trim-end').fill('1.5');
    });
    expect(out.duration).toBe('0:01');
    const facts = await out.media();
    expect(facts).not.toBeNull();
    expect(facts!.duration).toBeGreaterThan(0.7);
    expect(facts!.duration).toBeLessThan(1.4);
  });

  test('resizing a rotated clip applies the limit to the displayed picture', async ({ page }) => {
    test.skip(!(await canDecodeH264(page)), 'needs an H.264 decoder and encoder');
    const out = await convert(page, 'clip-rotated.mov', 'video/mp4', async (card) => {
      await card.getByTestId('reencode-toggle').check();
      await card.getByTestId('resize-mode').selectOption('fit');
      await card.getByLabel('Max width').fill('120');
      await card.getByLabel('Max height').fill('4000');
    });
    expect(out.handler).toBe('mediabunny-transcode');
    expect(out.dimensions).toBe('120×160');
    const facts = await out.media();
    expect(facts).not.toBeNull();
    expect([facts!.width, facts!.height]).toEqual([120, 160]);
  });

  test('video → GIF respects fps and trim', async ({ page }) => {
    const out = await convert(page, 'clip-vp9.webm', 'image/gif', async (card) => {
      await card.getByTestId('gif-fps').fill('10');
      await card.getByTestId('trim-end').fill('1');
    });
    expect(out.handler).toBe('video-gif');
    expect(out.dimensions).toBe('320×240');
    expect(out.duration).toBe('0:01');
    const bytes = await out.bytes();
    expect(String.fromCharCode(...bytes.subarray(0, 6))).toBe('GIF89a');
    expect(readImageMetadata(bytes, 'image/gif').animated).toBe(true);
  });
});
