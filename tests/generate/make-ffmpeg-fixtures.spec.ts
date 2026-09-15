import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { choose } from '../e2e/ui';

const dir = fileURLToPath(new URL('../../fixtures/video/', import.meta.url));

/**
 * The legacy AVI fixture comes out of the app's own ffmpeg.wasm handler: the VP9 WebM clip
 * re-encoded to MPEG-4 part 2 ("xvid") video with MP3 audio, a container and codec pair that
 * nothing lighter in the app can read, so every ffmpeg test starts from it.
 */
test('generate the legacy AVI fixture through the app (ffmpeg.wasm)', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(dir + 'clip-vp9.webm');
  const card = page.getByTestId('job-card').first();
  await expect(card).toHaveAttribute('data-status', 'ready');
  await choose(card.getByTestId('target-select'), 'video/x-msvideo');
  await card.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 240_000 });
  expect(await card.getAttribute('data-handler')).toBe('ffmpeg-wasm');
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  const b64 = await page.evaluate(async (url) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, href);
  const bytes = Buffer.from(b64, 'base64');
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
  expect(bytes.subarray(8, 12).toString('latin1')).toBe('AVI ');
  await writeFile(dir + 'clip-legacy.avi', bytes);
});
