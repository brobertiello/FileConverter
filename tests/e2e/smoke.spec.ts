import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { choose, inspect, row } from './ui';

const fixture = (relative: string) =>
  fileURLToPath(new URL(`../../fixtures/${relative}`, import.meta.url));

test('is cross-origin isolated and credits its developer', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('footer-credit')).toContainText('Developed by Brandon Robertiello');
  await expect(page.getByTestId('drop-zone-privacy')).toContainText('never leave this device');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
});

test('converts a mislabeled PNG to JPEG in a worker with no upload @webkit', async ({ page }) => {
  // Anything that is not a same-origin GET (or an in-page blob:/data: URL) would be an upload.
  const suspicious: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    const inPage = url.protocol === 'blob:' || url.protocol === 'data:';
    const sameOrigin = url.origin === 'http://localhost:4173';
    if (!inPage && (request.method() !== 'GET' || !sameOrigin)) {
      suspicious.push(`${request.method()} ${url.href}`);
    }
  });

  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture('images/mislabeled-png.jpg'));

  const card = row(page);
  await expect(card).toHaveAttribute('data-status', 'ready');
  await expect(card).toContainText('bytes say PNG');

  await choose(card.getByTestId('target-select'), 'image/jpeg');
  const inspector = await inspect(page, card);
  await inspector.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 30_000 });

  const download = card.getByTestId('download-link');
  await expect(download).toHaveAttribute('download', 'mislabeled-png.jpg');
  const href = (await download.getAttribute('href')) ?? '';
  expect(href).toMatch(/^blob:/);

  const output = await page.evaluate(async (url) => {
    const blob = await fetch(url).then((response) => response.blob());
    return { size: blob.size, type: blob.type };
  }, href);
  expect(output.type).toBe('image/jpeg');
  expect(output.size).toBeGreaterThan(0);

  expect(suspicious).toEqual([]);
});
