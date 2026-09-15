import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { choose, inspect } from './ui';

const fixture = (relative: string) =>
  fileURLToPath(new URL(`../../fixtures/${relative}`, import.meta.url));

// The other suites block service workers so their request mocks stay in charge; this one wants it.
test.use({ serviceWorkers: 'allow' });

async function convertPng(page: Page): Promise<void> {
  await page.getByTestId('file-input').setInputFiles(fixture('images/mislabeled-png.jpg'));
  const card = page.getByTestId('job-card').last();
  await expect(card).toHaveAttribute('data-status', 'ready');
  await choose(card.getByTestId('target-select'), 'image/jpeg');
  const inspector = await inspect(page, card);
  await inspector.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
}

test('serves a manifest, installs a service worker, and keeps working with the network cut', async ({
  page,
  context,
}) => {
  await page.goto('/');

  const manifest = await page.request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBe(true);
  expect((await manifest.json()).name).toBe('Convert');
  expect((await page.request.get('/icons/icon-192.png')).ok()).toBe(true);

  // The worker installs after load and precaches the shell under a content-hashed cache name.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const keys = (await caches.keys()).filter((key) => key.startsWith('convert-'));
          if (keys.length === 0) return 0;
          const cache = await caches.open(keys[0]!);
          return (await cache.keys()).length;
        }),
      { timeout: 30_000 }
    )
    .toBeGreaterThan(2);

  // One conversion online so the codec chunk it needs gets cached on use.
  await convertPng(page);

  // Go offline. (Route mocks would not do: Playwright intercepts page requests before the
  // service worker sees them, so a blanket abort proves nothing about the cache.)
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('footer-credit')).toContainText('Developed by');
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

  // And the cached codec still converts.
  await convertPng(page);
});
