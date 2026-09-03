import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));

/**
 * PWA icons rendered from public/favicon.svg by a real browser: plain icons keep the mark's own
 * rounded square, the maskable one puts the arrows inside the 80% safe zone on a full-bleed
 * background so launchers can crop it to any shape.
 */
test('render the PWA icons from the favicon', async ({ page }) => {
  const svg = await readFile(`${root}public/favicon.svg`, 'utf8');
  const arrows = /<path[^>]*\/>/.exec(svg)?.[0];
  if (!arrows) throw new Error('favicon.svg has no path element');

  const variants: Array<{ file: string; size: number; maskable: boolean }> = [
    { file: 'icon-192.png', size: 192, maskable: false },
    { file: 'icon-512.png', size: 512, maskable: false },
    { file: 'apple-touch-icon.png', size: 180, maskable: true },
    { file: 'maskable-512.png', size: 512, maskable: true },
  ];

  for (const variant of variants) {
    const inner = variant.maskable
      ? `<rect width="32" height="32" fill="#0f172a"/><g transform="translate(16 16) scale(0.72) translate(-16 -16)">${arrows}</g>`
      : svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
    await page.setContent(
      `<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="${variant.size}" height="${variant.size}" style="display:block">${inner}</svg></body>`
    );
    await page.locator('svg').screenshot({
      path: `${root}public/icons/${variant.file}`,
      omitBackground: true,
    });
  }
});
