import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import { choose, inspect as openInspector, row } from './ui';

const videoFixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/video/${name}`, import.meta.url));
const audioFixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/audio/${name}`, import.meta.url));

interface Converted {
  handler: string;
  warnings: string[];
  dimensions: string | null;
  duration: string | null;
  bytes: Uint8Array;
}

const consoleLog: string[] = [];

/**
 * Attaches the request log before navigation so the "nothing loads up front" check is honest,
 * and mirrors ffmpeg's own log to the console so a failed job can report it.
 */
async function open(page: Page): Promise<string[]> {
  const coreRequests: string[] = [];
  consoleLog.length = 0;
  await page.addInitScript(() => localStorage.setItem('debug:ffmpeg', '1'));
  page.on('console', (message) => consoleLog.push(`[${message.type()}] ${message.text()}`));
  page.on('pageerror', (error) => consoleLog.push(`[pageerror] ${error.message}`));
  page.on('request', (request) => {
    if (/ffmpeg-core/.test(request.url())) coreRequests.push(request.url());
  });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  return coreRequests;
}

async function text(card: Locator, id: string): Promise<string | null> {
  const node = card.getByTestId(id);
  if (!(await node.count())) return null;
  return (await node.textContent())?.replace(/^\s*·\s*/, '').trim() ?? null;
}

async function convert(
  page: Page,
  path: string,
  target: string,
  configure?: (inspector: Locator) => Promise<void>,
  index = 0
): Promise<Converted> {
  await page.getByTestId('file-input').setInputFiles(path);
  const card = row(page, index);
  await expect(card).toHaveAttribute('data-status', 'ready');
  await choose(card.getByTestId('target-select'), target);
  const inspector = await openInspector(page, card);
  if (configure) await configure(inspector);
  await inspector.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', /^(done|failed)$/, { timeout: 240_000 });
  if ((await card.getAttribute('data-status')) === 'failed') {
    const summary = (await inspector.innerText()).replace(/\s+/g, ' ');
    throw new Error(`job failed: ${summary}\n${consoleLog.slice(-30).join('\n')}`);
  }
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  expect(href).toMatch(/^blob:/);
  const b64 = await page.evaluate(async (url) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, href);
  return {
    handler: (await card.getAttribute('data-handler')) ?? '',
    warnings: await inspector.getByTestId('result-warning').allTextContents(),
    dimensions: await text(card, 'result-dimensions'),
    duration: await text(card, 'result-duration'),
    bytes: new Uint8Array(Buffer.from(b64, 'base64')),
  };
}

/** Reads the output back with mediabunny in Node. */
async function inspect(bytes: Uint8Array) {
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  const audio = await input.getPrimaryAudioTrack();
  return {
    format: (await input.getFormat()).name,
    videoCodec: video ? await video.getCodec() : null,
    width: video?.displayWidth ?? 0,
    height: video?.displayHeight ?? 0,
    audioCodec: audio ? await audio.getCodec() : null,
    sampleRate: audio?.sampleRate ?? 0,
    channels: audio?.numberOfChannels ?? 0,
    duration: await input.computeDuration(),
    tags: await input.getMetadataTags(),
  };
}

const magic = (bytes: Uint8Array, offset: number, text: string) =>
  String.fromCharCode(...bytes.subarray(offset, offset + text.length)) === text;

test.describe('ffmpeg.wasm fallback', () => {
  test.describe.configure({ timeout: 300_000 });

  test('AVI → MP4 fetches the core on demand and produces H.264/AAC', async ({ page }) => {
    const coreRequests = await open(page);
    expect(coreRequests).toHaveLength(0);

    const out = await convert(page, videoFixture('clip-legacy.avi'), 'video/mp4');
    expect(out.handler).toBe('ffmpeg-wasm');
    expect(coreRequests.some((url) => url.endsWith('.wasm'))).toBe(true);
    expect(magic(out.bytes, 4, 'ftyp')).toBe(true);

    const info = await inspect(out.bytes);
    expect(info.format).toBe('MP4');
    expect(info.videoCodec).toBe('avc');
    expect(info.audioCodec).toBe('aac');
    expect([info.width, info.height]).toEqual([320, 240]);
    expect(info.duration).toBeGreaterThan(1.8);
    expect(info.duration).toBeLessThan(2.3);
    expect(out.dimensions).toBe('320×240');
    expect(out.duration).toBe('0:02');
  });

  test('AVI → MP3 pulls the audio through LAME inside ffmpeg', async ({ page }) => {
    await open(page);
    const out = await convert(page, videoFixture('clip-legacy.avi'), 'audio/mpeg');
    expect(out.handler).toBe('ffmpeg-wasm');
    const info = await inspect(out.bytes);
    expect(info.audioCodec).toBe('mp3');
    expect(info.videoCodec).toBeNull();
    expect(info.duration).toBeGreaterThan(1.8);
    expect(info.duration).toBeLessThan(2.3);
  });

  test('AVI → GIF goes through the palette pipeline with the size and fps options', async ({
    page,
  }) => {
    await open(page);
    const out = await convert(page, videoFixture('clip-legacy.avi'), 'image/gif', async (card) => {
      const fps = card.getByTestId('gif-fps');
      if ((await fps.evaluate((node) => node.tagName)) === 'SELECT') {
        const values = await fps
          .locator('option')
          .evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value));
        await choose(fps, values[0]!);
      } else {
        await fps.fill('5');
      }
      if (await card.getByTestId('trim-end').count()) await card.getByTestId('trim-end').fill('1');
    });
    expect(out.handler).toBe('ffmpeg-wasm');
    expect(magic(out.bytes, 0, 'GIF89a')).toBe(true);
    const width = out.bytes[6]! | (out.bytes[7]! << 8);
    const height = out.bytes[8]! | (out.bytes[9]! << 8);
    expect([width, height]).toEqual([320, 240]);
    expect(out.bytes.length).toBeGreaterThan(1000);
  });

  test('WAV → OGG Vorbis exists only through ffmpeg and keeps the tags', async ({ page }) => {
    await open(page);
    const out = await convert(page, audioFixture('tone-tagged.wav'), 'audio/ogg');
    expect(out.handler).toBe('ffmpeg-wasm-audio');
    expect(magic(out.bytes, 0, 'OggS')).toBe(true);
    const info = await inspect(out.bytes);
    expect(info.audioCodec).toBe('vorbis');
    expect([info.sampleRate, info.channels]).toEqual([44100, 2]);
    expect(info.tags.title).toBe('Fixture Tone');
    expect(out.warnings.join(' ')).toContain('Album art');
  });

  test('cancelling while the core loads stops that job; the next job still gets a working instance', async ({
    page,
  }) => {
    await open(page);
    // Hold the 32 MB core so the first job sits in "loading" for as long as the test needs.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const core = /ffmpeg-core.*.wasm$/;
    await page.route(core, async (route) => {
      await held;
      await route.continue();
    });
    await page.getByTestId('file-input').setInputFiles(videoFixture('clip-legacy.avi'));
    const first = row(page, 0);
    await expect(first).toHaveAttribute('data-status', 'ready');
    await choose(first.getByTestId('target-select'), 'video/mp4');
    const inspector = await openInspector(page, first);
    await inspector.getByTestId('convert-button').click();
    await expect(first).toHaveAttribute('data-status', 'running', { timeout: 60_000 });
    await expect(first).toContainText('Loading converter');
    // The row carries a stop button while it runs; the inspector has the wordy one.
    await first.getByTestId('cancel-button').click();
    await expect(first).toHaveAttribute('data-status', 'cancelled', { timeout: 10_000 });
    release();

    const out = await convert(page, videoFixture('clip-legacy.avi'), 'video/webm', undefined, 1);
    expect(out.handler).toBe('ffmpeg-wasm');
    const info = await inspect(out.bytes);
    expect(info.format).toBe('WebM');
    expect(info.videoCodec).toBe('vp8');
    expect(info.audioCodec).toBe('opus');
    expect(out.warnings.join(' ')).toContain('VP8');
  });
});
