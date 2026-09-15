import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type * as Mediabunny from 'mediabunny';
import type { AudioCodec, OutputFormat } from 'mediabunny';
import { wavToAiff } from '../../src/handlers/audio/shared/aiff';
import { choose } from '../e2e/ui';

/**
 * One-second stereo test tones (440 Hz left, 554 Hz right, a click at 0.5 s) muxed by
 * mediabunny in the browser: WAV with and without ID3 tags and cover art, M4A (AAC) with art,
 * and Ogg Opus. AIFF is derived from the WAV in Node; MP3 and FLAC come from the app itself
 * in the second test, so they exercise the shipped encoders.
 */
const dir = fileURLToPath(new URL('../../fixtures/audio/', import.meta.url));
const bundle = fileURLToPath(
  new URL('../../node_modules/mediabunny/dist/bundles/mediabunny.mjs', import.meta.url)
);
const artPath = fileURLToPath(new URL('../../fixtures/images/pattern.png', import.meta.url));

test.describe.configure({ mode: 'serial' });

test('generate WAV, M4A, Opus and AIFF fixtures', async ({ page }) => {
  await page.route('**/mediabunny.mjs', (route) =>
    route.fulfill({ path: bundle, contentType: 'text/javascript' })
  );
  await page.goto('/');
  const art = (await readFile(artPath)).toString('base64');

  const clips = await page.evaluate(
    async ({ artB64 }) => {
      const url = '/mediabunny.mjs';
      const mb = (await import(/* @vite-ignore */ url)) as typeof Mediabunny;
      const RATE = 44100;
      const SECONDS = 1;
      const artBytes = Uint8Array.from(atob(artB64), (c) => c.charCodeAt(0));
      const tags = {
        title: 'Fixture Tone',
        artist: 'Convert Tests',
        album: 'Fixtures',
        images: [{ data: artBytes, mimeType: 'image/png', kind: 'coverFront' as const }],
      };
      const toB64 = (buffer: ArrayBuffer) => {
        const bytes = new Uint8Array(buffer);
        let s = '';
        for (const b of bytes) s += String.fromCharCode(b);
        return btoa(s);
      };

      async function makeClip(spec: { format: OutputFormat; codec: AudioCodec; tagged: boolean }) {
        const target = new mb.BufferTarget();
        const output = new mb.Output({ format: spec.format, target });
        const source = new mb.AudioSampleSource(
          spec.codec.startsWith('pcm')
            ? { codec: spec.codec }
            : { codec: spec.codec, quality: new mb.Quality('high') }
        );
        output.addAudioTrack(source, { languageCode: 'eng' });
        if (spec.tagged) output.setMetadataTags(tags);
        await output.start();
        const chunk = RATE / 10;
        for (let t = 0; t < SECONDS; t += 0.1) {
          const data = new Float32Array(chunk * 2);
          for (let k = 0; k < chunk; k++) {
            const time = t + k / RATE;
            const click = time > 0.5 && time < 0.51 ? 0.4 : 0;
            data[k * 2] = Math.sin(2 * Math.PI * 440 * time) * 0.4 + click;
            data[k * 2 + 1] = Math.sin(2 * Math.PI * 554.37 * time) * 0.3 + click;
          }
          const sample = new mb.AudioSample({
            data,
            format: 'f32',
            numberOfChannels: 2,
            sampleRate: RATE,
            timestamp: t,
          });
          await source.add(sample);
          sample.close();
        }
        source.close();
        await output.finalize();
        return toB64(target.buffer as ArrayBuffer);
      }

      const aac = await mb.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE });
      return {
        codecs: { aac },
        'tone.wav': await makeClip({
          format: new mb.WavOutputFormat(),
          codec: 'pcm-s16',
          tagged: false,
        }),
        'tone-tagged.wav': await makeClip({
          format: new mb.WavOutputFormat({ metadataFormat: 'id3' }),
          codec: 'pcm-s16',
          tagged: true,
        }),
        'tone-art.m4a': await makeClip({
          format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
          codec: aac ? 'aac' : 'opus',
          tagged: true,
        }),
        'tone.opus': await makeClip({
          format: new mb.OggOutputFormat(),
          codec: 'opus',
          tagged: true,
        }),
      };
    },
    { artB64: art }
  );

  expect(
    clips.codecs.aac,
    'AAC encoder needed for the M4A fixture; run the generator in Chrome'
  ).toBe(true);
  for (const [name, b64] of Object.entries(clips)) {
    if (name === 'codecs') continue;
    const bytes = new Uint8Array(Buffer.from(b64 as string, 'base64'));
    expect(bytes.length).toBeGreaterThan(1000);
    await writeFile(dir + name, bytes);
  }
  const wav = new Uint8Array(await readFile(dir + 'tone.wav'));
  await writeFile(dir + 'tone.aiff', wavToAiff(wav).aiff);
});

async function convertThroughApp(page: Page, source: string, target: string, index: number) {
  await page.getByTestId('file-input').setInputFiles(dir + source);
  const card = page.getByTestId('job-card').nth(index);
  await expect(card).toHaveAttribute('data-status', 'ready');
  await choose(card.getByTestId('target-select'), target);
  await card.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  const b64 = await page.evaluate(async (url) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, href);
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

test('generate MP3 and FLAC fixtures through the app itself', async ({ page }) => {
  await page.goto('/');
  const mp3 = await convertThroughApp(page, 'tone-tagged.wav', 'audio/mpeg', 0);
  expect(String.fromCharCode(...mp3.subarray(0, 3))).toBe('ID3');
  await writeFile(dir + 'tone-tagged.mp3', mp3);
  const flac = await convertThroughApp(page, 'tone.wav', 'audio/flac', 1);
  expect(String.fromCharCode(...flac.subarray(0, 4))).toBe('fLaC');
  await writeFile(dir + 'tone.flac', flac);
});
