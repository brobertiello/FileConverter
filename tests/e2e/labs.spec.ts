import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { choose, inspect, row } from './ui';

/** The experimental conversions: audio → picture and images → video. */

const fixture = (relative: string) =>
  fileURLToPath(new URL(`../../fixtures/${relative}`, import.meta.url));

/** Waits for the nth file to finish and reads its result from the row and the inspector. */
async function resultOf(page: Page, index: number) {
  const card = row(page, index);
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 120_000 });
  const inspector = page.getByTestId('inspector');
  await expect(inspector).toHaveAttribute('data-status', 'done');
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  const b64 = await page.evaluate(async (url) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, href);
  const text = async (id: string) =>
    (await card.getByTestId(id).count())
      ? ((await card.getByTestId(id).textContent())?.replace(/^\s*·\s*/, '').trim() ?? null)
      : null;
  return {
    card,
    handler: (await card.getAttribute('data-handler')) ?? '',
    warnings: await inspector.getByTestId('result-warning').allTextContents(),
    dimensions: await text('result-dimensions'),
    duration: await text('result-duration'),
    bytes: new Uint8Array(Buffer.from(b64, 'base64')),
  };
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('experimental-switch').check();
});

test('audio → waveform PNG and SVG, and a spectrogram, once experiments are on', async ({
  page,
}) => {
  await page.getByTestId('file-input').setInputFiles(fixture('audio/tone.wav'));
  const card = row(page);
  await expect(card).toHaveAttribute('data-status', 'ready');
  await choose(card.getByTestId('target-select'), 'image/png');
  const inspector = await inspect(page, card);
  await inspector.getByTestId('image-width').fill('400');
  await inspector.getByTestId('image-height').fill('100');
  await choose(inspector.getByTestId('waveform-style'), 'mirror');
  await expect(inspector.getByTestId('prop-audio')).toContainText('drawn as a waveform');
  await inspector.getByTestId('convert-button').click();
  const png = await resultOf(page, 0);
  expect(png.handler).toBe('audio-image');
  expect(png.dimensions).toBe('400×100');
  expect(String.fromCharCode(...png.bytes.subarray(1, 4))).toBe('PNG');
  expect(png.warnings.join(' ')).toContain('Waveform of');

  await choose(card.getByTestId('target-select'), 'image/svg+xml');
  await inspector.getByTestId('convert-button').click();
  const svg = await resultOf(page, 0);
  const svgText = Buffer.from(svg.bytes).toString('utf8');
  expect(
    svgText.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"')
  ).toBe(true);
  expect(svgText).toContain('<path d="M');

  await choose(card.getByTestId('target-select'), 'image/jpeg');
  await choose(inspector.getByTestId('audio-image'), 'spectrogram');
  await expect(inspector.getByTestId('prop-audio')).toContainText('drawn as a spectrogram');
  await inspector.getByTestId('convert-button').click();
  const jpeg = await resultOf(page, 0);
  expect(jpeg.dimensions).toBe('400×100');
  expect(jpeg.bytes[0]).toBe(0xff);
  expect(jpeg.bytes[1]).toBe(0xd8);
  expect(jpeg.warnings.join(' ')).toContain('Spectrogram of');
});

test('images → video folds several image jobs into one sequence', async ({ page }) => {
  await page
    .getByTestId('file-input')
    .setInputFiles([
      fixture('images/pattern.png'),
      fixture('images/pattern.jpg'),
      fixture('images/pattern.webp'),
    ]);
  await expect(page.getByTestId('job-card')).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await expect(row(page, i)).toHaveAttribute('data-status', 'ready');
  }
  // Combine takes the ticked images and nothing else; untick everything and it has nothing.
  await expect(page.getByTestId('make-sequence')).toBeDisabled();
  await page.getByTestId('select-all').check();
  await expect(page.getByTestId('make-sequence')).toContainText('Combine (3)');
  await page.getByTestId('make-sequence').click();
  await expect(page.getByTestId('job-card')).toHaveCount(1);
  const card = row(page);
  await expect(card).toHaveAttribute('data-status', 'ready');
  await expect(card.getByTestId('job-title')).toContainText('3 images');
  await expect(card.getByTestId('target-select')).toHaveAttribute('data-value', 'video/mp4');

  await choose(card.getByTestId('target-select'), 'video/webm');
  const inspector = await inspect(page, card);
  await choose(inspector.getByTestId('sequence-mode'), 'slideshow');
  await inspector.getByTestId('sequence-seconds').fill('1');
  await expect(inspector.getByTestId('prop-sequence')).toContainText('3.0 s of video');
  await inspector.getByTestId('convert-button').click();
  const webm = await resultOf(page, 0);
  expect(webm.handler).toBe('image-sequence');
  expect(webm.dimensions).toBe('64×48');
  expect(webm.duration).toBe('0:03');
  expect(webm.warnings.join(' ')).toContain('3 images as');

  await choose(card.getByTestId('target-select'), 'image/gif');
  await inspector.getByTestId('convert-button').click();
  const gif = await resultOf(page, 0);
  expect(gif.handler).toBe('image-sequence');
  expect(String.fromCharCode(...gif.bytes.subarray(0, 6))).toBe('GIF89a');
  expect(gif.duration).toBe('0:03');
});
