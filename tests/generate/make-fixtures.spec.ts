import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import * as gifencModule from 'gifenc';
import * as utifModule from 'utif';
import { encodeBmp } from '../../src/handlers/image/shared/encoders/bmp';
import { buildIco } from '../../src/handlers/image/shared/encoders/ico';
import { injectJpegMetadata } from '../../src/handlers/image/shared/metadata/jpeg';
import { injectPngMetadata } from '../../src/handlers/image/shared/metadata/png';
import { injectWebpMetadata } from '../../src/handlers/image/shared/metadata/webp';
import { buildDisplayP3Profile } from '../support/icc';
import { buildCameraExif } from '../support/tiff-builder';
import { choose } from '../e2e/ui';

/**
 * The test pattern is 64×48: red top-left, green top-right, blue bottom-left, and a
 * transparent→white gradient bottom-right. Orientation tests rely on the quadrant colours.
 */
const W = 64;
const H = 48;

/* Both packages are CommonJS; under Node ESM their named exports may only exist on `default`. */
const unwrap = <T extends object>(mod: T): T => ((mod as { default?: T }).default ?? mod) as T;
const { GIFEncoder, applyPalette, quantize } = unwrap(gifencModule);
const UTIF = unwrap(utifModule);

const dir = fileURLToPath(new URL('../../fixtures/images/', import.meta.url));
const save = (name: string, bytes: Uint8Array) => writeFile(dir + name, bytes);
const fromB64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));

test.describe.configure({ mode: 'serial' });

async function drawPattern(page: Page) {
  return page.evaluate(
    async ({ W, H }) => {
      const toB64 = async (canvas: OffscreenCanvas, type: string, quality?: number) => {
        const blob = await canvas.convertToBlob(
          quality === undefined ? { type } : { type, quality }
        );
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = '';
        for (const b of bytes) s += String.fromCharCode(b);
        return btoa(s);
      };
      const canvas = new OffscreenCanvas(W, H);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(0, 0, W / 2, H / 2);
      ctx.fillStyle = '#00ff00';
      ctx.fillRect(W / 2, 0, W / 2, H / 2);
      ctx.fillStyle = '#0000ff';
      ctx.fillRect(0, H / 2, W / 2, H / 2);
      const gradient = ctx.createLinearGradient(W / 2, 0, W, 0);
      gradient.addColorStop(0, 'rgba(255,255,255,0)');
      gradient.addColorStop(1, 'rgba(255,255,255,1)');
      ctx.fillStyle = gradient;
      ctx.fillRect(W / 2, H / 2, W / 2, H / 2);

      const opaque = new OffscreenCanvas(W, H);
      const octx = opaque.getContext('2d')!;
      octx.fillStyle = '#ffffff';
      octx.fillRect(0, 0, W, H);
      octx.drawImage(canvas, 0, 0);

      const icon = new OffscreenCanvas(32, 32);
      icon.getContext('2d')!.drawImage(canvas, 0, 0, 32, 32);

      return {
        png: await toB64(canvas, 'image/png'),
        webp: await toB64(canvas, 'image/webp', 0.9),
        jpeg: await toB64(opaque, 'image/jpeg', 0.92),
        icon32: await toB64(icon, 'image/png'),
        rgba: Array.from(ctx.getImageData(0, 0, W, H).data),
        rgbaOpaque: Array.from(octx.getImageData(0, 0, W, H).data),
      };
    },
    { W, H }
  );
}

test('generate raster, vector, and metadata fixtures', async ({ page }) => {
  await page.goto('/');
  const drawn = await drawPattern(page);
  const png = fromB64(drawn.png);
  const jpeg = fromB64(drawn.jpeg);
  const webp = fromB64(drawn.webp);
  const rgba = new Uint8ClampedArray(drawn.rgba);
  const rgbaOpaque = new Uint8ClampedArray(drawn.rgbaOpaque);
  const p3 = buildDisplayP3Profile();

  await save('pattern.png', png);
  await save(
    'pattern-p3-exif.png',
    injectPngMetadata(png, { exif: buildCameraExif(1), icc: p3 }).bytes
  );
  await save('pattern.jpg', jpeg);
  // Landscape pixels tagged orientation 6: viewers show it as a 48×64 portrait, rotated 90° clockwise.
  await save(
    'portrait-orientation6-p3-gps.jpg',
    injectJpegMetadata(jpeg, { exif: buildCameraExif(6), icc: p3 }).bytes
  );
  await save('pattern.webp', webp);
  await save(
    'pattern-exif.webp',
    injectWebpMetadata(webp, { exif: buildCameraExif(1), width: W, height: H, hasAlpha: true })
      .bytes
  );
  await save('pattern.bmp', encodeBmp({ data: rgbaOpaque, width: W, height: H }));
  await save('pattern.ico', buildIco([{ size: 32, png: fromB64(drawn.icon32) }]));

  const palette = quantize(rgbaOpaque, 256, { format: 'rgb565' });
  const still = GIFEncoder();
  still.writeFrame(applyPalette(rgbaOpaque, palette, 'rgb565'), W, H, { palette });
  still.finish();
  await save('static.gif', still.bytes());

  const animated = GIFEncoder();
  const inverted = rgbaOpaque.map((v, i) => (i % 4 === 3 ? v : 255 - v));
  const framePalette = quantize(inverted, 256, { format: 'rgb565' });
  animated.writeFrame(applyPalette(rgbaOpaque, palette, 'rgb565'), W, H, {
    palette,
    delay: 100,
    repeat: 0,
  });
  animated.writeFrame(applyPalette(inverted, framePalette, 'rgb565'), W, H, {
    palette: framePalette,
    delay: 100,
  });
  animated.finish();
  await save('animated.gif', animated.bytes());

  await save('pattern.tif', new Uint8Array(UTIF.encodeImage(new Uint8Array(rgba), W, H)));

  await save(
    'shapes.svg',
    new TextEncoder().encode(
      `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">\n  <rect width="100" height="100" fill="#ff0000"/>\n  <circle cx="150" cy="50" r="40" fill="#0000ff"/>\n  <text x="20" y="60" font-size="24" fill="#ffffff">Hi</text>\n</svg>\n`
    )
  );
  await save(
    'unsized.svg',
    new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><rect width="1" height="1" fill="#00ff00"/><rect x="1" width="1" height="1" fill="#ff00ff"/></svg>\n`
    )
  );
  expect(png.length).toBeGreaterThan(0);
});

test('generate an AVIF through the app itself', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(dir + 'pattern.png');
  const card = page.getByTestId('job-card');
  await expect(card).toHaveAttribute('data-status', 'ready');
  await choose(page.getByTestId('target-select'), 'image/avif');
  await page.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  const href = (await page.getByTestId('download-link').getAttribute('href')) ?? '';
  const b64 = await page.evaluate(async (url) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, href);
  const avif = fromB64(b64);
  expect(String.fromCharCode(...avif.subarray(4, 12))).toBe('ftypavif');
  await save('pattern.avif', avif);
});
