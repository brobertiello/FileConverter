import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/** The experimental conversions: audio → picture and images → video. */

const fixture = (relative: string) =>
  fileURLToPath(new URL(`../../fixtures/${relative}`, import.meta.url));

async function resultOf(page: Page, index: number) {
  const card = page.getByTestId('job-card').nth(index);
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 120_000 });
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
    warnings: await card.getByTestId('result-warning').allTextContents(),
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
  const card = page.getByTestId('job-card').first();
  await expect(card).toHaveAttribute('data-status', 'ready');
  await card.getByTestId('target-select').selectOption('image/png');
  await card.getByTestId('options-toggle').click();
  await card.getByTestId('image-width').fill('400');
  await card.getByTestId('image-height').fill('100');
  await card.getByTestId('waveform-style').selectOption('mirror');
  await expect(card.getByTestId('prop-audio')).toContainText('drawn as a waveform');
  await card.getByTestId('convert-button').click();
  const png = await resultOf(page, 0);
  expect(png.handler).toBe('audio-image');
  expect(png.dimensions).toBe('400×100');
  expect(String.fromCharCode(...png.bytes.subarray(1, 4))).toBe('PNG');
  expect(png.warnings.join(' ')).toContain('Waveform of');

  await card.getByTestId('target-select').selectOption('image/svg+xml');
  await card.getByTestId('convert-button').click();
  const svg = await resultOf(page, 0);
  const svgText = Buffer.from(svg.bytes).toString('utf8');
  expect(
    svgText.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"')
  ).toBe(true);
  expect(svgText).toContain('<path d="M');

  await card.getByTestId('target-select').selectOption('image/jpeg');
  await card.getByTestId('audio-image').selectOption('spectrogram');
  await expect(card.getByTestId('prop-audio')).toContainText('drawn as a spectrogram');
  await card.getByTestId('convert-button').click();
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
    await expect(page.getByTestId('job-card').nth(i)).toHaveAttribute('data-status', 'ready');
  }
  await page.getByTestId('make-sequence').click();
  await expect(page.getByTestId('job-card')).toHaveCount(1);
  const card = page.getByTestId('job-card').first();
  await expect(card).toHaveAttribute('data-status', 'ready');
  await expect(card.getByTestId('job-title')).toContainText('3 images');
  await expect(card.getByTestId('target-select')).toHaveValue('video/mp4');

  await card.getByTestId('target-select').selectOption('video/webm');
  await card.getByTestId('options-toggle').click();
  await card.getByTestId('sequence-mode').selectOption('slideshow');
  await card.getByTestId('sequence-seconds').fill('1');
  await expect(card.getByTestId('prop-sequence')).toContainText('3.0 s of video');
  await card.getByTestId('convert-button').click();
  const webm = await resultOf(page, 0);
  expect(webm.handler).toBe('image-sequence');
  expect(webm.dimensions).toBe('64×48');
  expect(webm.duration).toBe('0:03');
  expect(webm.warnings.join(' ')).toContain('3 images as');

  await card.getByTestId('target-select').selectOption('image/gif');
  await card.getByTestId('convert-button').click();
  const gif = await resultOf(page, 0);
  expect(gif.handler).toBe('image-sequence');
  expect(String.fromCharCode(...gif.bytes.subarray(0, 6))).toBe('GIF89a');
  expect(gif.duration).toBe('0:03');
});
