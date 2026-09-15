import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type * as Mediabunny from 'mediabunny';
import { choose } from '../e2e/ui';

/**
 * Timing notes for docs/PERFORMANCE.md. A 10-second, 640×360, 30 fps clip (300 frames, a moving
 * square and a frame counter, with a tone) is synthesised in the page with WebCodecs, then pushed
 * through each engine. Times run from the Convert click to the card reporting "done", so they
 * include worker start-up and UI overhead, as a user would experience them. `npm run bench`; not
 * part of CI. mediabunny is served into the page through a Playwright route for the synthesis
 * only; the app itself is untouched.
 */
const bundle = fileURLToPath(
  new URL('../../node_modules/mediabunny/dist/bundles/mediabunny.mjs', import.meta.url)
);

const W = 640;
const H = 360;
const FPS = 30;
const SECONDS = 10;
const FRAMES = FPS * SECONDS;

interface Timing {
  label: string;
  handler: string;
  ms: number;
  outputBytes: number;
}

interface Clip {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

async function synthesise(page: Page): Promise<{ webm: Clip; mp4: Clip }> {
  const clips = await page.evaluate(
    async ({ W, H, FPS, SECONDS }) => {
      const url = '/mediabunny.mjs';
      const mb = (await import(/* @vite-ignore */ url)) as typeof Mediabunny;
      const toB64 = (buffer: ArrayBuffer) => {
        const bytes = new Uint8Array(buffer);
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        return btoa(s);
      };
      async function make(format: Mediabunny.OutputFormat, video: Mediabunny.VideoCodec) {
        const target = new mb.BufferTarget();
        const output = new mb.Output({ format, target });
        const canvas = new OffscreenCanvas(W, H);
        const ctx = canvas.getContext('2d')!;
        const source = new mb.CanvasSource(canvas, {
          codec: video,
          quality: new mb.Quality('medium'),
          keyFrameInterval: 2,
        });
        output.addVideoTrack(source, { frameRate: FPS });
        const audio = new mb.AudioSampleSource({
          codec: video === 'vp9' ? 'opus' : 'aac',
          quality: new mb.Quality('medium'),
        });
        output.addAudioTrack(audio);
        await output.start();
        for (let f = 0; f < FPS * SECONDS; f++) {
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect((f / (FPS * SECONDS)) * (W - 80), 80, 80, 80);
          ctx.fillStyle = '#f43f5e';
          ctx.fillRect(40, 240, 120, 60);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 48px sans-serif';
          ctx.fillText(String(f), 440, 300);
          await source.add(f / FPS, 1 / FPS);
        }
        source.close();
        const rate = 48000;
        const chunk = rate / 10;
        for (let t = 0; t < SECONDS; t += 0.1) {
          const data = new Float32Array(chunk);
          for (let k = 0; k < chunk; k++)
            data[k] = Math.sin(2 * Math.PI * 440 * (t + k / rate)) * 0.25;
          const sample = new mb.AudioSample({
            data,
            format: 'f32',
            numberOfChannels: 1,
            sampleRate: rate,
            timestamp: t,
          });
          await audio.add(sample);
          sample.close();
        }
        audio.close();
        await output.finalize();
        return toB64(target.buffer as ArrayBuffer);
      }
      return {
        webm: await make(new mb.WebMOutputFormat(), 'vp9'),
        mp4: await make(new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), 'avc'),
      };
    },
    { W, H, FPS, SECONDS }
  );
  return {
    webm: { name: 'bench.webm', mimeType: 'video/webm', buffer: Buffer.from(clips.webm, 'base64') },
    mp4: { name: 'bench.mp4', mimeType: 'video/mp4', buffer: Buffer.from(clips.mp4, 'base64') },
  };
}

async function time(
  page: Page,
  label: string,
  clip: Clip,
  target: string,
  index: number,
  configure?: (card: Locator) => Promise<void>
): Promise<Timing & { clip: Clip }> {
  await page.getByTestId('file-input').setInputFiles(clip);
  const card = page.getByTestId('job-card').nth(index);
  await expect(card).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
  await choose(card.getByTestId('target-select'), target);
  if (configure) {
    await card.getByTestId('options-toggle').click();
    await configure(card);
  }
  const started = performance.now();
  await card.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 600_000 });
  const ms = performance.now() - started;
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  const b64 = await page.evaluate(async (url) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }, href);
  const buffer = Buffer.from(b64, 'base64');
  return {
    label,
    handler: (await card.getAttribute('data-handler')) ?? '',
    ms,
    outputBytes: buffer.length,
    clip: { name: `out-${index}.${target.split('/')[1]}`, mimeType: target, buffer },
  };
}

test('engine timings on a 10-second 640×360 clip', async ({ page }) => {
  test.setTimeout(1_800_000);
  await page.route('**/mediabunny.mjs', (route) =>
    route.fulfill({ path: bundle, contentType: 'text/javascript' })
  );
  await page.goto('/');
  const cores = await page.evaluate(() => navigator.hardwareConcurrency);
  const { webm, mp4 } = await synthesise(page);

  const timings: Timing[] = [];
  let i = 0;
  const run = async (
    label: string,
    clip: Clip,
    target: string,
    configure?: (card: Locator) => Promise<void>
  ) => {
    const t = await time(page, label, clip, target, i++, configure);
    timings.push(t);
    return t;
  };

  const forceH264 = async (card: Locator) => {
    await choose(card.getByTestId('video-codec'), 'avc');
  };

  // Native path (mediabunny + WebCodecs).
  await run('MP4 H.264 → MOV, stream copy (mediabunny remux)', mp4, 'video/quicktime');
  await run('WebM VP9 → MP4 H.264 (WebCodecs decode + encode)', webm, 'video/mp4', forceH264);
  await run('MP4 H.264 → WebM VP9 (WebCodecs decode + encode)', mp4, 'video/webm');
  await run('MP4 H.264 → GIF 12 fps, 480 px (WebCodecs frames + gifenc)', mp4, 'image/gif');
  await run('MP4 → MP3 192 kbps (WebCodecs AAC decode + LAME)', mp4, 'audio/mpeg');

  // Legacy input for the ffmpeg path: the WebM re-encoded to MPEG-4 part 2 + MP3 in AVI.
  const avi = (
    await run('WebM VP9 → AVI (ffmpeg.wasm, cold: core load included)', webm, 'video/x-msvideo')
  ).clip;
  avi.name = 'bench.avi';
  avi.mimeType = 'video/x-msvideo';
  await run('AVI → MP4 H.264 (ffmpeg.wasm libx264 veryfast, 4 threads)', avi, 'video/mp4');
  await run('AVI → WebM VP8 (ffmpeg.wasm libvpx, 1 thread)', avi, 'video/webm');
  await run('AVI → GIF 12 fps, 480 px (ffmpeg.wasm palettegen)', avi, 'image/gif');
  await run('AVI → MP3 192 kbps (ffmpeg.wasm libmp3lame)', avi, 'audio/mpeg');

  const ua = await page.evaluate(() => navigator.userAgent);
  const lines = [
    `BENCH ${ua} · ${cores} logical cores · ${FRAMES} frames at ${W}×${H}`,
    ...timings.map((t) => {
      const fps = t.label.includes('MP3') ? '' : ` | ${(FRAMES / (t.ms / 1000)).toFixed(0)} fps`;
      return `BENCH ${t.label} | ${t.handler} | ${(t.ms / 1000).toFixed(1)} s${fps} | ${(t.outputBytes / 1024).toFixed(0)} KB`;
    }),
  ];
  process.stdout.write(`\n${lines.join('\n')}\n`);
});
