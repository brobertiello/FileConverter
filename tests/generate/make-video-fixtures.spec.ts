import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { AudioCodec, AudioSampleSource, OutputFormat, Rotation, VideoCodec } from 'mediabunny';
import type * as Mediabunny from 'mediabunny';

/**
 * Short synthetic clips (320×240, 2 s, 15 fps: a moving square and a frame counter, with a sine
 * tone) muxed by mediabunny inside a real browser so WebCodecs does the encoding. The library
 * bundle is served into the page through a Playwright route; nothing is added to the app.
 */
const dir = fileURLToPath(new URL('../../fixtures/video/', import.meta.url));
const bundle = fileURLToPath(
  new URL('../../node_modules/mediabunny/dist/bundles/mediabunny.mjs', import.meta.url)
);

test('generate video fixtures', async ({ page }) => {
  await page.route('**/mediabunny.mjs', (route) =>
    route.fulfill({ path: bundle, contentType: 'text/javascript' })
  );
  await page.goto('/');

  const clips = await page.evaluate(async () => {
    // A variable specifier keeps TypeScript from resolving the routed URL as a module.
    const url = '/mediabunny.mjs';
    const mb = (await import(/* @vite-ignore */ url)) as typeof Mediabunny;
    const W = 320;
    const H = 240;
    const FPS = 15;
    const SECONDS = 2;
    const RATE = 48000;

    const toB64 = (buffer: ArrayBuffer) => {
      const bytes = new Uint8Array(buffer);
      let s = '';
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s);
    };

    const hasVideo = (codec: VideoCodec) => mb.canEncodeVideo(codec, { width: W, height: H });
    const hasAudio = (codec: AudioCodec) =>
      mb.canEncodeAudio(codec, { numberOfChannels: 1, sampleRate: RATE });

    async function makeClip(spec: {
      format: OutputFormat;
      video: VideoCodec;
      audio: AudioCodec;
      audioTracks?: number;
      rotation?: Rotation;
    }) {
      const target = new mb.BufferTarget();
      const output = new mb.Output({ format: spec.format, target });
      const canvas = new OffscreenCanvas(W, H);
      const ctx = canvas.getContext('2d')!;
      const videoSource = new mb.CanvasSource(canvas, {
        codec: spec.video,
        quality: new mb.Quality('medium'),
        keyFrameInterval: 1,
      });
      output.addVideoTrack(videoSource, { rotation: spec.rotation ?? 0, frameRate: FPS });
      const audioSources: AudioSampleSource[] = [];
      for (let i = 0; i < (spec.audioTracks ?? 1); i++) {
        const source = new mb.AudioSampleSource({
          codec: spec.audio,
          quality: new mb.Quality('medium'),
        });
        output.addAudioTrack(source, {
          languageCode: i === 0 ? 'eng' : 'spa',
          name: i === 0 ? 'Main' : 'Commentary',
        });
        audioSources.push(source);
      }
      await output.start();

      for (let f = 0; f < FPS * SECONDS; f++) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#38bdf8';
        const x = (f / (FPS * SECONDS)) * (W - 60);
        ctx.fillRect(x, 60, 60, 60);
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(20, 160, 80, 40);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 32px sans-serif';
        ctx.fillText(String(f), 220, 200);
        await videoSource.add(f / FPS, 1 / FPS);
      }
      videoSource.close();

      for (const [i, source] of audioSources.entries()) {
        const chunk = RATE / 10;
        for (let t = 0; t < SECONDS; t += 0.1) {
          const data = new Float32Array(chunk);
          const hz = 440 * (i + 1);
          for (let k = 0; k < chunk; k++)
            data[k] = Math.sin(2 * Math.PI * hz * (t + k / RATE)) * 0.25;
          const sample = new mb.AudioSample({
            data,
            format: 'f32',
            numberOfChannels: 1,
            sampleRate: RATE,
            timestamp: t,
          });
          await source.add(sample);
          sample.close();
        }
        source.close();
      }
      await output.finalize();
      return toB64(target.buffer as ArrayBuffer);
    }

    const avc = await hasVideo('avc');
    const aac = await hasAudio('aac');
    const mp4Video: VideoCodec = avc ? 'avc' : 'av1';
    const mp4Audio: AudioCodec = aac ? 'aac' : 'opus';
    return {
      codecs: { avc, aac },
      'clip-h264.mp4': await makeClip({
        format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
        video: mp4Video,
        audio: mp4Audio,
      }),
      'clip-rotated.mov': await makeClip({
        format: new mb.MovOutputFormat({ fastStart: 'in-memory' }),
        video: mp4Video,
        audio: mp4Audio,
        rotation: 90,
      }),
      'clip-vp9.webm': await makeClip({
        format: new mb.WebMOutputFormat(),
        video: 'vp9',
        audio: 'opus',
      }),
      'clip-two-audio.mkv': await makeClip({
        format: new mb.MkvOutputFormat(),
        video: 'vp9',
        audio: 'opus',
        audioTracks: 2,
      }),
    };
  });

  expect(
    clips.codecs.avc,
    'H.264 encoder needed for the MP4/MOV fixtures; run the generator in Chrome'
  ).toBe(true);
  for (const [name, b64] of Object.entries(clips)) {
    if (name === 'codecs') continue;
    const bytes = new Uint8Array(Buffer.from(b64 as string, 'base64'));
    expect(bytes.length).toBeGreaterThan(1000);
    await writeFile(dir + name, bytes);
  }
});
