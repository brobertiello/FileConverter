import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import { choose, inspect as openInspector, optionText, row } from './ui';

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/audio/${name}`, import.meta.url));
const videoFixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/video/${name}`, import.meta.url));

interface Converted {
  handler: string;
  warnings: string[];
  duration: string | null;
  bytes: Uint8Array;
  href: string;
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
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 120_000 });
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  expect(href).toMatch(/^blob:/);
  const b64 = await page.evaluate(async (url) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, href);
  const duration = (await card.getByTestId('result-duration').count())
    ? ((await card.getByTestId('result-duration').textContent())?.replace(/^\s*·\s*/, '').trim() ??
      null)
    : null;
  return {
    handler: (await card.getAttribute('data-handler')) ?? '',
    warnings: await inspector.getByTestId('result-warning').allTextContents(),
    duration,
    bytes: new Uint8Array(Buffer.from(b64, 'base64')),
    href,
  };
}

/** Reads the output back with mediabunny in Node: codec, rate, channels, duration, tags. */
async function inspect(bytes: Uint8Array) {
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  const video = await input.getPrimaryVideoTrack();
  const tags = await input.getMetadataTags();
  return {
    format: (await input.getFormat()).name,
    codec: track ? await track.getCodec() : null,
    sampleRate: track?.sampleRate ?? 0,
    channels: track?.numberOfChannels ?? 0,
    duration: await input.computeDuration(),
    tags,
    video: video
      ? {
          codec: await video.getCodec(),
          width: video.displayWidth,
          height: video.displayHeight,
        }
      : null,
  };
}

const imageFixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/images/${name}`, import.meta.url));

const magic = (bytes: Uint8Array, offset: number, text: string) =>
  String.fromCharCode(...bytes.subarray(offset, offset + text.length)) === text;

const canDecodeAac = (page: Page) =>
  page.evaluate(async () => {
    try {
      return (
        (
          await AudioDecoder.isConfigSupported({
            codec: 'mp4a.40.2',
            sampleRate: 44100,
            numberOfChannels: 2,
          })
        ).supported === true
      );
    } catch {
      return false;
    }
  });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test.describe('audio conversions', () => {
  test('WAV → MP3 with the LAME encoder, tags and artwork kept @webkit', async ({ page }) => {
    const out = await convert(page, fixture('tone-tagged.wav'), 'audio/mpeg');
    expect(out.handler).toBe('mediabunny-audio');
    expect(magic(out.bytes, 0, 'ID3')).toBe(true);
    const info = await inspect(out.bytes);
    expect(info.codec).toBe('mp3');
    expect([info.sampleRate, info.channels]).toEqual([44100, 2]);
    expect(info.duration).toBeGreaterThan(0.95);
    expect(info.duration).toBeLessThan(1.15);
    expect(info.tags.title).toBe('Fixture Tone');
    expect(info.tags.artist).toBe('Convert Tests');
    expect(info.tags.images?.length).toBe(1);
    expect(info.tags.images?.[0]?.mimeType).toBe('image/png');
    expect(out.duration).toBe('0:01');
  });

  test('previews: the cover art of a tagged song, the waveform of a plain one, and a player', async ({
    page,
  }) => {
    await page
      .getByTestId('file-input')
      .setInputFiles([fixture('tone-art.m4a'), fixture('tone.wav')]);
    await expect(row(page, 0).getByTestId('thumb')).toHaveAttribute('data-kind', 'artwork');
    await expect(row(page, 1).getByTestId('thumb')).toHaveAttribute('data-kind', 'waveform');
    const inspector = await openInspector(page, row(page, 1));
    await expect(inspector.getByTestId('source-waveform')).toHaveAttribute('src', /^blob:/);
    await expect(inspector.locator('audio')).toHaveAttribute('src', /^blob:/);
    const target = inspector.getByTestId('inspector-target');
    expect(await optionText(target, 'audio/mpeg')).toBe('MP3 · browser codecs');
    expect(await optionText(target, 'audio/wav')).toBe('WAV · stream copy');
  });

  test('"Strip everything" removes tags and artwork from audio', async ({ page }) => {
    const out = await convert(page, fixture('tone-tagged.wav'), 'audio/mpeg', async (card) => {
      await card.getByTestId('keep-metadata').uncheck();
    });
    const info = await inspect(out.bytes);
    expect(info.tags.title).toBeUndefined();
    expect(info.tags.images ?? []).toHaveLength(0);
  });

  test('MP3 → WAV decodes to PCM and warns about nothing', async ({ page }) => {
    const out = await convert(page, fixture('tone-tagged.mp3'), 'audio/wav');
    expect(magic(out.bytes, 0, 'RIFF') && magic(out.bytes, 8, 'WAVE')).toBe(true);
    const info = await inspect(out.bytes);
    expect(info.codec).toBe('pcm-s16');
    expect(info.duration).toBeGreaterThan(0.95);
    expect(info.tags.title).toBe('Fixture Tone');
  });

  test('WAV → FLAC is lossless: the browser decodes it back to the same samples', async ({
    page,
  }) => {
    const out = await convert(page, fixture('tone.wav'), 'audio/flac');
    expect(magic(out.bytes, 0, 'fLaC')).toBe(true);
    const info = await inspect(out.bytes);
    expect(info.codec).toBe('flac');
    expect([info.sampleRate, info.channels]).toEqual([44100, 2]);
    expect(out.bytes.length).toBeLessThan((await readFile(fixture('tone.wav'))).length);

    const sourceB64 = (await readFile(fixture('tone.wav'))).toString('base64');
    const comparison = await page.evaluate(
      async ({ flacUrl, sourceB64 }) => {
        const ctx = new AudioContext({ sampleRate: 44100 });
        const decode = async (buffer: ArrayBuffer) => ctx.decodeAudioData(buffer);
        const source = await decode(
          Uint8Array.from(atob(sourceB64), (c) => c.charCodeAt(0)).buffer
        );
        const flac = await decode(await (await fetch(flacUrl)).arrayBuffer());
        let maxDiff = 0;
        for (let c = 0; c < source.numberOfChannels; c++) {
          const a = source.getChannelData(c);
          const b = flac.getChannelData(c);
          const n = Math.min(a.length, b.length);
          for (let i = 0; i < n; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i]! - b[i]!));
        }
        return {
          sourceLength: source.length,
          flacLength: flac.length,
          channels: flac.numberOfChannels,
          maxDiff,
        };
      },
      { flacUrl: out.href, sourceB64 }
    );
    expect(comparison.channels).toBe(2);
    expect(Math.abs(comparison.flacLength - comparison.sourceLength)).toBeLessThan(2);
    expect(comparison.maxDiff).toBeLessThan(1 / 32768 + 1e-6);
  });

  test('FLAC → MP3 and M4A → MP3 (artwork survives, generation loss is explained)', async ({
    page,
  }) => {
    const fromFlac = await convert(page, fixture('tone.flac'), 'audio/mpeg');
    expect((await inspect(fromFlac.bytes)).codec).toBe('mp3');

    test.skip(!(await canDecodeAac(page)), 'needs an AAC decoder');
    const fromM4a = await convert(page, fixture('tone-art.m4a'), 'audio/mpeg', undefined, 1);
    const info = await inspect(fromM4a.bytes);
    expect(info.codec).toBe('mp3');
    expect(info.tags.images?.length).toBe(1);
    expect(fromM4a.warnings.join(' ')).toContain('Lossy-to-lossy');
  });

  test('video → M4A copies the AAC stream; video → MP3 re-encodes it', async ({ page }) => {
    const m4a = await convert(page, videoFixture('clip-h264.mp4'), 'audio/mp4');
    expect(m4a.handler).toBe('mediabunny-audio-remux');
    expect(m4a.warnings.join(' ')).toContain('Audio copied without re-encoding (AAC)');
    expect(m4a.warnings.join(' ')).toContain('Only the audio track was kept');
    const m4aInfo = await inspect(m4a.bytes);
    expect(m4aInfo.codec).toBe('aac');
    expect(m4aInfo.format).toBe('MP4');

    test.skip(!(await canDecodeAac(page)), 'needs an AAC decoder');
    const mp3 = await convert(page, videoFixture('clip-h264.mp4'), 'audio/mpeg', undefined, 1);
    expect(mp3.handler).toBe('mediabunny-audio');
    expect((await inspect(mp3.bytes)).codec).toBe('mp3');
  });

  test('WebM (Opus) → .opus is a copy, WAV → Opus encodes', async ({ page }) => {
    const copied = await convert(page, videoFixture('clip-vp9.webm'), 'audio/opus');
    expect(copied.handler).toBe('mediabunny-audio-remux');
    expect(magic(copied.bytes, 0, 'OggS')).toBe(true);
    const encoded = await convert(page, fixture('tone.wav'), 'audio/opus', undefined, 1);
    expect(encoded.handler).toBe('mediabunny-audio');
    expect((await inspect(encoded.bytes)).codec).toBe('opus');
  });

  test('WAV ↔ AIFF', async ({ page }) => {
    const aiff = await convert(page, fixture('tone.wav'), 'audio/aiff');
    expect(magic(aiff.bytes, 0, 'FORM') && magic(aiff.bytes, 8, 'AIFF')).toBe(true);
    expect(aiff.handler).toBe('mediabunny-audio-remux');
    const wav = await convert(page, fixture('tone.aiff'), 'audio/wav', undefined, 1);
    const info = await inspect(wav.bytes);
    expect(info.codec).toBe('pcm-s16');
    expect([info.sampleRate, info.channels]).toEqual([44100, 2]);
    expect(info.duration).toBeGreaterThan(0.95);
  });

  test('sample rate, channel, bitrate and trim options are honoured', async ({ page }) => {
    const small = await convert(page, fixture('tone.wav'), 'audio/mpeg', async (card) => {
      await choose(card.getByTestId('audio-bitrate'), '96');
      await choose(card.getByTestId('sample-rate'), '22050');
      await choose(card.getByTestId('channels'), '1');
      await card.getByTestId('trim-end').fill('0.5');
    });
    const info = await inspect(small.bytes);
    expect([info.sampleRate, info.channels]).toEqual([22050, 1]);
    expect(info.duration).toBeGreaterThan(0.4);
    expect(info.duration).toBeLessThan(0.65);
    const full = await convert(page, fixture('tone.wav'), 'audio/mpeg', undefined, 1);
    expect(small.bytes.length).toBeLessThan(full.bytes.length / 2);
  });

  test('audio → video paints the cover art, or an attached picture, behind the sound', async ({
    page,
  }) => {
    // WebM cannot hold PCM, so the WAV is re-encoded to Opus; the cover art sets the frame size.
    const art = await convert(page, fixture('tone-tagged.wav'), 'video/webm', async (card) => {
      await expect(card.getByTestId('prop-picture')).toContainText('the cover art');
    });
    expect(art.handler).toBe('audio-video');
    expect(art.warnings.join(' ')).toContain('cover art is the picture');
    expect(art.duration).toBe('0:01');
    const artInfo = await inspect(art.bytes);
    expect(artInfo.codec).toBe('opus');
    expect(artInfo.video).not.toBeNull();
    expect([artInfo.video!.width, artInfo.video!.height]).toEqual([64, 48]);
    expect(artInfo.duration).toBeGreaterThan(0.9);
    expect(artInfo.duration).toBeLessThan(1.3);

    // A picture of the user's choice, on a square frame, with the title written on it.
    const own = await convert(
      page,
      fixture('tone.wav'),
      'video/webm',
      async (card) => {
        await choose(card.getByTestId('still-source'), 'image');
        await card.getByTestId('background-file').setInputFiles(imageFixture('pattern.jpg'));
        await expect(card).toContainText('Picture: pattern.jpg');
        await choose(card.getByTestId('frame-preset'), 'square');
        await choose(card.getByTestId('still-fit'), 'blur');
        await card.getByTestId('trim-end').fill('0.5');
      },
      1
    );
    expect(own.handler).toBe('audio-video');
    const ownInfo = await inspect(own.bytes);
    expect([ownInfo.video!.width, ownInfo.video!.height]).toEqual([1080, 1080]);
    expect(ownInfo.duration).toBeGreaterThan(0.4);
    expect(ownInfo.duration).toBeLessThan(0.7);

    // AAC stays AAC in MP4: the packets are copied, the cover art travels along. The file's
    // bytes say MP4; the probe finds no video track and re-classifies it as M4A first.
    const copied = await convert(
      page,
      fixture('tone-art.m4a'),
      'video/mp4',
      async (card) => {
        await expect(card).toContainText('M4A');
      },
      2
    );
    expect(copied.handler).toBe('audio-video');
    expect(copied.warnings.join(' ')).toContain('Audio copied without re-encoding (AAC)');
    const copiedInfo = await inspect(copied.bytes);
    expect(copiedInfo.format).toBe('MP4');
    expect(copiedInfo.codec).toBe('aac');
    expect(copiedInfo.video).not.toBeNull();
  });
});
