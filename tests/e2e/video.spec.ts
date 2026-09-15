import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readImageMetadata } from '../../src/handlers/image/shared/metadata';
import { choose, inspect, optionText, row } from './ui';

const fixture = (name: string) =>
  isAbsolute(name) ? name : fileURLToPath(new URL(`../../fixtures/video/${name}`, import.meta.url));
const imageFixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/images/${name}`, import.meta.url));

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
  configure?: (inspector: Locator) => Promise<void>,
  index = 0
): Promise<Converted> {
  await page.getByTestId('file-input').setInputFiles(fixture(name));
  const card = row(page, index);
  await expect(card).toHaveAttribute('data-status', 'ready');
  await choose(card.getByTestId('target-select'), target);
  const inspector = await inspect(page, card);
  if (configure) await configure(inspector);
  await inspector.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 120_000 });
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  expect(href).toMatch(/^blob:/);
  const handler = (await card.getAttribute('data-handler')) ?? '';
  const warnings = await inspector.getByTestId('result-warning').allTextContents();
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

  test('shows a poster frame, a player and the engine behind each target before converting', async ({
    page,
  }) => {
    await page.getByTestId('file-input').setInputFiles(fixture('clip-rotated.mov'));
    const card = row(page);
    await expect(card).toHaveAttribute('data-status', 'ready');
    await expect(card.getByTestId('thumb')).toHaveAttribute('data-kind', 'frame');
    const select = card.getByTestId('target-select');
    expect(await optionText(select, 'video/mp4')).toBe('MP4 · stream copy');
    expect(await optionText(select, 'video/webm')).toBe('WebM · browser codecs');
    await expect(card).toHaveAttribute('data-engine', 'remux');
    const inspector = await inspect(page, card);
    await expect(inspector.getByTestId('source-preview')).toHaveAttribute('data-kind', 'video');
    await expect(inspector.getByTestId('source-preview')).toHaveAttribute('poster', /^blob:/);
    await expect(inspector.getByTestId('plan-line')).toHaveAttribute('data-engine', 'remux');
    await expect(inspector.getByTestId('plan-line')).toContainText('no re-encoding');
    // Asking for a re-encode moves the plan to the browser's codecs, in the row and the panel.
    await inspector.getByTestId('reencode-toggle').check();
    await expect(inspector.getByTestId('plan-line')).toHaveAttribute('data-engine', 'native');
    await expect(card).toHaveAttribute('data-engine', 'native');
    // Turning the picture into a GIF is a drawn conversion, with its caps said up front.
    await choose(select, 'image/gif');
    await expect(inspector.getByTestId('plan-line')).toHaveAttribute('data-mode', 'draw');
    await expect(inspector.getByTestId('plan-line')).toContainText('redrawn as a GIF');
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
      await choose(card.getByTestId('video-codec'), 'av1');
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
      await choose(card.getByTestId('resize-mode'), 'fit');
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

  test('GIF → WebM keeps the frame timing and repeats the animation', async ({ page }) => {
    const out = await convert(page, imageFixture('animated.gif'), 'video/webm', async (card) => {
      await choose(card.getByTestId('repeat-select'), 'x3');
      await expect(card.getByTestId('prop-animation')).toHaveAttribute('data-after', 'changed');
      await expect(card.getByTestId('prop-animation')).toContainText('plays 3 times');
    });
    expect(out.handler).toBe('animated-video');
    expect(out.dimensions).toBe('64×48');
    expect(out.warnings.join(' ')).toContain('played 3 times');
    const facts = await out.media();
    expect(facts).not.toBeNull();
    expect([facts!.width, facts!.height]).toEqual([64, 48]);
    // Two frames of 100 ms, three times over.
    expect(facts!.duration).toBeGreaterThan(0.5);
    expect(facts!.duration).toBeLessThan(0.75);
  });

  test('video → PNG grabs one frame; a contact sheet needs the experimental switch', async ({
    page,
  }) => {
    const out = await convert(page, 'clip-vp9.webm', 'image/png', async (card) => {
      await expect(card.getByTestId('frame-mode')).toHaveCount(0);
      await card.getByTestId('frame-time').fill('1');
      await expect(card.getByTestId('prop-video')).toContainText('one frame at 0:01');
    });
    expect(out.handler).toBe('video-frames');
    expect(out.dimensions).toBe('320×240');
    expect(out.warnings.join(' ')).toContain('Frame at 0:01');
    const bytes = await out.bytes();
    expect(String.fromCharCode(...bytes.subarray(1, 4))).toBe('PNG');

    await page.getByTestId('experimental-switch').check();
    const sheet = await convert(
      page,
      'clip-vp9.webm',
      'image/jpeg',
      async (card) => {
        await choose(card.getByTestId('frame-mode'), 'sheet');
        await card.getByTestId('sheet-count').fill('6');
        await card.getByTestId('sheet-columns').fill('3');
        await card.getByTestId('sheet-thumb').fill('160');
      },
      1
    );
    expect(sheet.handler).toBe('video-frames');
    // 3 columns of 160 px with 8 px gaps and 16 px padding; 2 rows of 120 px plus 18 px labels,
    // a 30 px header.
    expect(sheet.dimensions).toBe('528×346');
    expect(sheet.warnings.join(' ')).toContain('6 frames tiled 3×2');
  });
});
