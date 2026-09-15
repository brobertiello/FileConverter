import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { exifHasGps, parseExif, TAG } from '../../src/handlers/image/shared/metadata/exif';
import { extractJpegMetadata } from '../../src/handlers/image/shared/metadata/jpeg';
import { extractPngMetadata } from '../../src/handlers/image/shared/metadata/png';
import { buildDisplayP3Profile } from '../support/icc';
import { choose, inspect, optionText, row } from './ui';

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/images/${name}`, import.meta.url));

interface Converted {
  bytes: Uint8Array;
  type: string;
  warnings: string[];
  dimensions: string | null;
  /** Decoded pixels of the result at a few probe points, via the browser's own decoder. */
  probe: (
    points: Array<[number, number]>
  ) => Promise<{ width: number; height: number; pixels: number[][] }>;
}

/** Uploads one fixture, applies options in the inspector, converts, and returns the result. */
async function convert(
  page: Page,
  name: string,
  target: string,
  configure?: (inspector: Locator) => Promise<void>,
  index = 0
): Promise<Converted> {
  await page.getByTestId('file-input').setInputFiles(fixture(name));
  const card = row(page, index);
  await expect(card).toHaveAttribute('data-status', 'ready');
  await choose(card.getByTestId('target-select'), target);
  const inspector = await inspect(page, card);
  if (configure) await configure(inspector);
  await inspector.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 90_000 });
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  expect(href).toMatch(/^blob:/);
  const { b64, type } = await page.evaluate(async (url) => {
    const blob = await (await fetch(url)).blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return { b64: btoa(s), type: blob.type };
  }, href);
  const warnings = await inspector.getByTestId('result-warning').allTextContents();
  const dimensions = (await card.getByTestId('result-dimensions').count())
    ? ((await card.getByTestId('result-dimensions').textContent())?.replace(/[^0-9×]/g, '') ?? null)
    : null;
  const probe = (points: Array<[number, number]>) =>
    page.evaluate(
      async ({ url, points }) => {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob());
        // Some WebKit builds have no OffscreenCanvas; a DOM canvas reads pixels just as well.
        const canvas =
          typeof OffscreenCanvas !== 'undefined'
            ? new OffscreenCanvas(bitmap.width, bitmap.height)
            : Object.assign(document.createElement('canvas'), {
                width: bitmap.width,
                height: bitmap.height,
              });
        const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
        ctx.drawImage(bitmap, 0, 0);
        return {
          width: bitmap.width,
          height: bitmap.height,
          pixels: points.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data)),
        };
      },
      { url: href, points }
    );
  return { bytes: new Uint8Array(Buffer.from(b64, 'base64')), type, warnings, dimensions, probe };
}

const near = (pixel: number[], expected: number[], tolerance = 12) =>
  expected.every((v, i) => Math.abs((pixel[i] ?? 0) - v) <= tolerance);

const magic = (bytes: Uint8Array, offset: number, text: string) =>
  String.fromCharCode(...bytes.subarray(offset, offset + text.length)) === text;

/** A PNG that claims to be `width`×`height` without carrying the pixels: enough for the checks. */
function pngClaiming(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    return Buffer.concat([length, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', Buffer.from([0x78, 0x9c, 0x03, 0x00])),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test.describe('image conversions', () => {
  test('PNG with alpha → JPEG flattens onto white and says so', async ({ page }) => {
    const out = await convert(page, 'pattern.png', 'image/jpeg');
    expect(out.type).toBe('image/jpeg');
    expect(out.bytes[0]).toBe(0xff);
    expect(out.bytes[1]).toBe(0xd8);
    expect(out.dimensions).toBe('64×48');
    expect(out.warnings.join(' ')).toContain('no transparency');
    const { pixels } = await out.probe([
      [8, 8],
      [60, 44],
    ]);
    expect(near(pixels[0]!, [255, 0, 0])).toBe(true);
    expect(near(pixels[1]!, [255, 255, 255])).toBe(true); // transparent corner filled with white
  });

  test('PNG → WebP keeps transparency @webkit', async ({ page }) => {
    const out = await convert(page, 'pattern.png', 'image/webp');
    expect(magic(out.bytes, 0, 'RIFF') && magic(out.bytes, 8, 'WEBP')).toBe(true);
    const { pixels } = await out.probe([[33, 25]]);
    expect(pixels[0]![3]).toBeLessThan(40); // still transparent at the gradient start
  });

  test('rotated JPEG comes out upright, keeps EXIF minus GPS and its colour profile', async ({
    page,
  }) => {
    const out = await convert(
      page,
      'portrait-orientation6-p3-gps.jpg',
      'image/png',
      async (inspector) => {
        await inspector.getByTestId('keep-metadata').check();
      }
    );
    expect(out.dimensions).toBe('48×64');
    const { width, height, pixels } = await out.probe([
      [44, 4], // top-right: was top-left (red) before the 90° clockwise rotation
      [4, 4], // top-left: was bottom-left (blue)
    ]);
    expect([width, height]).toEqual([48, 64]);
    expect(near(pixels[0]!, [255, 0, 0])).toBe(true);
    expect(near(pixels[1]!, [0, 0, 255])).toBe(true);

    const meta = extractPngMetadata(out.bytes);
    expect(meta.icc).not.toBeNull();
    expect(Array.from(meta.icc!)).toEqual(Array.from(buildDisplayP3Profile()));
    const exif = parseExif(meta.exif!)!;
    expect(exif.orientation).toBe(1);
    expect(exifHasGps(exif)).toBe(false);
    const make = exif.ifd0.find((e) => e.tag === 0x010f)!;
    expect(new TextDecoder().decode(make.data)).toBe('FixtureCam\0');
    expect(exif.ifd0.some((e) => e.tag === TAG.GPS_IFD)).toBe(false);
    expect(out.warnings.join(' ')).toContain('Location data (GPS) was removed');
  });

  test('JPEG → JPEG strips EXIF by default but keeps the colour profile', async ({ page }) => {
    const out = await convert(page, 'portrait-orientation6-p3-gps.jpg', 'image/jpeg');
    const meta = extractJpegMetadata(out.bytes);
    expect(meta.exif).toBeNull();
    expect(meta.icc).not.toBeNull();
    expect(out.dimensions).toBe('48×64');
  });

  test('keeping GPS is an explicit opt-in', async ({ page }) => {
    const out = await convert(
      page,
      'portrait-orientation6-p3-gps.jpg',
      'image/jpeg',
      async (inspector) => {
        await inspector.getByTestId('keep-metadata').check();
        await inspector.getByTestId('keep-gps').check();
      }
    );
    const exif = parseExif(extractJpegMetadata(out.bytes).exif!)!;
    expect(exifHasGps(exif)).toBe(true);
    expect(exif.orientation).toBe(1);
  });

  test('the privacy switch overrides a per-file "keep metadata" choice', async ({ page }) => {
    const out = await convert(page, 'pattern-p3-exif.png', 'image/webp', async (inspector) => {
      await page.getByTestId('privacy-switch').check();
      await expect(inspector.getByTestId('keep-metadata')).toBeDisabled();
    });
    expect(magic(out.bytes, 8, 'WEBP')).toBe(true);
    // No EXIF chunk anywhere in the file.
    expect(Buffer.from(out.bytes).indexOf('EXIF')).toBe(-1);
  });

  test('HEIC → JPEG decodes through libheif', async ({ page }) => {
    const out = await convert(page, 'rainbow-451x461.heic', 'image/jpeg');
    expect(out.type).toBe('image/jpeg');
    expect(out.dimensions).toBe('451×461');
    const { pixels } = await out.probe([[0, 0]]);
    expect(near(pixels[0]!, [159, 9, 254], 20)).toBe(true);
  });

  test('HEIC with alpha → PNG keeps the alpha channel', async ({ page }) => {
    const out = await convert(page, 'with-alpha-512x512.heic', 'image/png');
    expect(out.dimensions).toBe('512×512');
    const { pixels } = await out.probe([[0, 0]]);
    expect(pixels[0]![3]).toBe(0);
  });

  test('SVG rasterises at its declared size, or at a chosen width', async ({ page }) => {
    const sized = await convert(page, 'shapes.svg', 'image/png');
    expect(sized.dimensions).toBe('200×100');
    const { pixels } = await sized.probe([
      [10, 10],
      [150, 50],
    ]);
    expect(near(pixels[0]!, [255, 0, 0])).toBe(true);
    expect(near(pixels[1]!, [0, 0, 255])).toBe(true);

    const unsized = await convert(
      page,
      'unsized.svg',
      'image/png',
      async (inspector) => {
        await inspector.getByTestId('raster-width').fill('300');
      },
      1
    );
    expect(unsized.dimensions).toBe('300×150');
  });

  test('TIFF, BMP, ICO and GIF inputs decode', async ({ page }) => {
    const tiff = await convert(page, 'pattern.tif', 'image/png');
    expect(tiff.dimensions).toBe('64×48');
    const bmp = await convert(page, 'pattern.bmp', 'image/png', undefined, 1);
    expect(bmp.dimensions).toBe('64×48');
    const ico = await convert(page, 'pattern.ico', 'image/png', undefined, 2);
    expect(ico.dimensions).toBe('32×32');
    const gif = await convert(page, 'animated.gif', 'image/png', undefined, 3);
    expect(gif.dimensions).toBe('64×48');
    expect(gif.warnings.join(' ')).toContain('first frame');
  });

  test('PNG → GIF, BMP, ICO and AVIF outputs are well-formed', async ({ page }) => {
    const gif = await convert(page, 'pattern.png', 'image/gif');
    expect(magic(gif.bytes, 0, 'GIF89a') || magic(gif.bytes, 0, 'GIF87a')).toBe(true);
    expect(gif.warnings.join(' ')).toContain('semi-transparent');

    const bmp = await convert(page, 'pattern.png', 'image/bmp', undefined, 1);
    expect(magic(bmp.bytes, 0, 'BM')).toBe(true);
    expect(bmp.warnings.join(' ')).toContain('no transparency');

    const ico = await convert(page, 'pattern.png', 'image/x-icon', undefined, 2);
    expect(Array.from(ico.bytes.subarray(0, 4))).toEqual([0, 0, 1, 0]);
    expect(ico.bytes[4]).toBe(4); // 16, 32, 48, 256 by default

    const avif = await convert(page, 'pattern.png', 'image/avif', undefined, 3);
    expect(magic(avif.bytes, 4, 'ftypavif')).toBe(true);
    const { width, height } = await avif.probe([]);
    expect([width, height]).toEqual([64, 48]);
  });

  test('AVIF input decodes', async ({ page }) => {
    const out = await convert(page, 'pattern.avif', 'image/png');
    expect(out.dimensions).toBe('64×48');
  });

  test('quality and resize options take effect', async ({ page }) => {
    const small = await convert(page, 'pattern.jpg', 'image/jpeg', async (inspector) => {
      await inspector.getByTestId('quality-slider').fill('15');
      await choose(inspector.getByTestId('resize-mode'), 'scale');
      await inspector.getByTestId('scale-percent').fill('50');
    });
    expect(small.dimensions).toBe('32×24');
    const full = await convert(page, 'pattern.jpg', 'image/jpeg', undefined, 1);
    expect(full.dimensions).toBe('64×48');
    expect(small.bytes.length).toBeLessThan(full.bytes.length);
  });
});

test.describe('batch and notices', () => {
  test('converts all and downloads a ZIP with every result', async ({ page }) => {
    await page
      .getByTestId('file-input')
      .setInputFiles([fixture('pattern.png'), fixture('pattern.jpg')]);
    await expect(page.getByTestId('job-card')).toHaveCount(2);
    await expect(row(page, 1)).toHaveAttribute('data-status', 'ready');
    await page.getByTestId('convert-all').click();
    await expect(row(page, 0)).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
    await expect(row(page, 1)).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-all').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('converted-files.zip');
    const zip = unzipSync(new Uint8Array(await readFile((await download.path())!)));
    // Both default to WebP and share a base name, so the second entry is disambiguated.
    expect(Object.keys(zip).sort()).toEqual(['pattern (2).webp', 'pattern.webp']);
    for (const entry of Object.values(zip)) expect(entry.length).toBeGreaterThan(0);
  });

  test('ticked rows scope Convert to themselves', async ({ page }) => {
    await page
      .getByTestId('file-input')
      .setInputFiles([fixture('pattern.png'), fixture('pattern.jpg')]);
    await expect(row(page, 1)).toHaveAttribute('data-status', 'ready');
    const convertAll = page.getByTestId('convert-all');
    await expect(convertAll).toHaveText('Convert all');
    await row(page, 1).getByTestId('job-check').check();
    await expect(row(page, 1)).toHaveAttribute('data-checked', 'true');
    await expect(convertAll).toHaveText('Convert (1)');
    await convertAll.click();
    await expect(row(page, 1)).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
    await expect(row(page, 0)).toHaveAttribute('data-status', 'ready');
    // The header tick takes every row, then none.
    await page.getByTestId('select-all').click();
    await expect(row(page, 0)).toHaveAttribute('data-checked', 'true');
    await page.getByTestId('select-all').click();
    await expect(row(page, 0)).toHaveAttribute('data-checked', 'false');
    await expect(row(page, 1)).toHaveAttribute('data-checked', 'false');
  });

  test('ignores the video half of a Live Photo pair', async ({ page }) => {
    const heic = await readFile(fixture('rainbow-451x461.heic'));
    await page.getByTestId('file-input').setInputFiles([
      { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: heic },
      {
        name: 'IMG_0001.MOV',
        mimeType: 'video/quicktime',
        buffer: Buffer.from('not really a movie'),
      },
    ]);
    await expect(page.getByTestId('notice')).toContainText('video half of a Live Photo');
    await expect(page.getByTestId('job-card')).toHaveCount(1);
  });
});

test.describe('the workbench', () => {
  test('the help opens with the page on the first visit, its tabs are routes, and it closes to the queue', async ({
    page,
  }) => {
    // A first visit lands on How it works, beside the empty queue.
    await expect(page).toHaveURL(/[/]how-it-works$/);
    const panel = page.getByTestId('side-panel');
    await expect(panel).toHaveAttribute('data-panel', 'help');
    await expect(page.getByTestId('help-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('tab-how')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('drop-zone')).toBeVisible();
    // Converter cards keep their format lists in a hover card.
    await page.getByTestId('see-converters').click();
    await expect(page.locator('[data-id="image-codecs"]')).toContainText('in ·');
    await page.locator('[data-id="image-codecs"]').hover();
    await expect(page.getByRole('tooltip')).toContainText('JPEG');

    await page.getByTestId('tab-device').click();
    await expect(page).toHaveURL(/[/]capabilities$/);
    await expect(page.getByTestId('device-stats')).toBeVisible();
    // Info icons explain things in place.
    await page.getByTestId('info-measure').hover();
    await expect(page.getByRole('tooltip')).toContainText('Nothing is uploaded');

    await page.getByTestId('help-close').click();
    await expect(page).toHaveURL(/[/]$/);
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('help-toggle')).toHaveAttribute('aria-pressed', 'false');
    // The "?" brings back the tab that was showing.
    await page.getByTestId('help-toggle').click();
    await expect(page).toHaveURL(/[/]capabilities$/);
    await expect(panel).toHaveAttribute('data-panel', 'help');
    await page.getByTestId('help-close').click();
    // Closing it is remembered across visits; the "?" still opens it.
    await page.reload();
    await expect(page).toHaveURL(/[/]$/);
    await expect(panel).toHaveCount(0);
    await page.getByTestId('help-toggle').click();
    await expect(panel).toHaveAttribute('data-panel', 'help');

    await page.getByTestId('info-experimental').hover();
    await expect(page.getByRole('tooltip')).toContainText('remembered on this device');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.getByTestId('info-experimental').focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
  });

  test('a file takes the panel over as the inspector; the help and the inspector share it', async ({
    page,
  }) => {
    const panel = page.getByTestId('side-panel');
    await page
      .getByTestId('file-input')
      .setInputFiles([fixture('pattern.png'), fixture('pattern.jpg')]);
    // The first file added opens in the inspector, in place of the help.
    await expect(panel).toHaveAttribute('data-panel', 'inspector');
    await expect(page).toHaveURL(/[/]$/);
    const inspector = page.getByTestId('inspector');
    await expect(inspector).toContainText('pattern.png');
    await expect(row(page, 0)).toHaveAttribute('data-selected', 'true');
    await expect(row(page, 1)).toHaveAttribute('data-selected', 'false');
    await expect(inspector.getByTestId('inspector-target')).toHaveAttribute(
      'data-value',
      'image/webp'
    );
    // The file shows itself: a thumbnail in the row, the picture in the inspector.
    await expect(row(page, 0).getByTestId('thumb')).toHaveAttribute('data-kind', 'picture');
    await expect(inspector.getByTestId('source-preview')).toHaveAttribute('data-kind', 'picture');
    await expect(inspector.getByTestId('source-preview').locator('img')).toHaveAttribute(
      'src',
      /^blob:/
    );
    // The targets name the engine that would do them, and the plan line agrees.
    expect(await optionText(inspector.getByTestId('inspector-target'), 'image/jpeg')).toBe(
      'JPEG · built-in codec'
    );
    await expect(inspector.getByTestId('plan-line')).toHaveAttribute('data-engine', 'wasm');
    await expect(inspector.getByTestId('plan-line')).toContainText('built into this page');
    await expect(row(page, 0)).toHaveAttribute('data-preflight', 'ok');
    // The row's own select and the inspector's are the same choice.
    await choose(row(page, 0).getByTestId('target-select'), 'image/png');
    await expect(inspector.getByTestId('inspector-target')).toHaveAttribute(
      'data-value',
      'image/png'
    );
    // Options in the inspector reach the row's summary line.
    await choose(inspector.getByTestId('resize-mode'), 'scale');
    await expect(row(page, 0)).toContainText('Scale 50%');
    // The help borrows the panel and gives it back; the selection survives.
    await page.getByTestId('help-toggle').click();
    await expect(panel).toHaveAttribute('data-panel', 'help');
    await expect(row(page, 0)).toHaveAttribute('data-selected', 'true');
    await page.getByTestId('help-close').click();
    await expect(panel).toHaveAttribute('data-panel', 'inspector');
    // Picking the other row switches the inspector; removing it from there empties the panel.
    await inspect(page, row(page, 1));
    await expect(inspector).toContainText('pattern.jpg');
    await inspector.getByTestId('inspector-remove').click();
    await expect(inspector.getByTestId('inspector-remove')).toHaveText('Press again to remove');
    await inspector.getByTestId('inspector-remove').click();
    await expect(page.getByTestId('job-card')).toHaveCount(1);
    await expect(panel).toHaveAttribute('data-panel', 'empty');
    await expect(panel).toContainText('One file in the queue');
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 800 }, hasTouch: true });

    test('the queue is a list of cards and a file opens as a sheet', async ({ page }) => {
      // No help sheet over an empty phone page.
      await expect(page).toHaveURL(/[/]$/);
      await expect(page.getByTestId('help-sheet')).toBeHidden();
      await expect(page.getByTestId('choose-files')).toContainText('Tap to choose files');
      await page.getByTestId('file-input').setInputFiles(fixture('pattern.png'));
      await expect(row(page)).toHaveAttribute('data-status', 'ready');
      // Nothing opens by itself on a phone; the strip stays for more files.
      await expect(page.getByTestId('inspector-sheet')).toBeHidden();
      await expect(page.getByTestId('drop-zone')).toHaveAttribute('data-mode', 'strip');
      await expect(page.getByTestId('paste-button')).toBeVisible();
      // The toolbar stays one row: count, strip switch, Convert all, Clear. Both boxes in one
      // frame, since the list may still be sliding into place.
      await expect
        .poll(() =>
          page.evaluate(() => {
            const middle = (selector: string) => {
              const box = document.querySelector(selector)!.getBoundingClientRect();
              return box.y + box.height / 2;
            };
            return Math.abs(
              middle('[data-testid="job-toolbar"] h3') - middle('[data-testid="clear-all"]')
            );
          })
        )
        .toBeLessThan(4);
      await row(page).getByTestId('options-toggle').tap();
      const sheet = page.getByTestId('inspector-sheet');
      await expect(sheet).toBeVisible();
      await expect(sheet.getByTestId('inspector')).toContainText('pattern.png');
      await expect(sheet.getByTestId('inspector-target')).toHaveAttribute(
        'data-value',
        'image/webp'
      );
      await sheet.getByTestId('inspector-close').tap();
      await expect(sheet).toBeHidden();
      await expect(row(page)).toHaveAttribute('data-selected', 'false');
    });

    test('the help opens as a sheet from the "?" and the Formats tab lights up the map', async ({
      page,
    }) => {
      await page.getByTestId('help-toggle').tap();
      const sheet = page.getByTestId('help-sheet');
      await expect(sheet).toBeVisible();
      await expect(page).toHaveURL(/[/]how-it-works$/);
      await sheet.getByTestId('tab-formats').tap();
      await expect(page).toHaveURL(/[/]formats$/);
      await sheet.locator('[data-testid="format-chip"][data-mime="image/png"]').tap();
      await expect(sheet).toContainText('PNG can become');
      await sheet.getByTestId('info-formats').tap();
      await expect(sheet.getByTestId('info-formats-tooltip')).toContainText('coloured dot');
      await sheet.getByTestId('help-close').tap();
      await expect(sheet).toBeHidden();
      await expect(page).toHaveURL(/[/]$/);
    });
  });

  test('the paste button reads the clipboard and explains when there is no media on it', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => navigator.clipboard.writeText('just text'));
    await page.getByTestId('paste-button').click();
    await expect(page.getByTestId('notice')).toContainText('Nothing to paste');
    // The click did not open the file picker's zone as a job, and the notice can be dismissed.
    await expect(page.getByTestId('job-card')).toHaveCount(0);
    await expect(page.getByTestId('drop-zone-privacy')).toBeVisible();
    await page.getByTestId('notice').getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByTestId('notice')).toHaveCount(0);
  });

  test('this device probes the main thread and a worker', async ({ page }) => {
    await page.goto('/capabilities');
    const probes = page.getByTestId('probes-grid');
    await expect(probes).toBeVisible({ timeout: 30_000 });
    await expect(probes).toContainText('Cross-origin isolated');
    await expect(
      probes.locator('[data-testid="probe-chip"][data-id="cross-origin-isolated"]')
    ).toHaveAttribute('data-state', 'yes');
    // The readings turn what the browser exposes into plain statements.
    await expect(page.getByTestId('device-stats')).toContainText(/cores/i);
    await expect(page.getByTestId('implication-parallel')).toBeVisible();
    // Memory in use shows in the header and on the memory tile (Chromium reports it).
    await expect(page.getByTestId('memory-meter')).toContainText(/[KMG]B/);
    await expect(page.getByTestId('memory-live')).toContainText('in use');
    await page.getByTestId('measure-button').click();
    await expect(page.getByTestId('implication-video')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('implication-image')).toContainText('WebP');
  });

  test('removing and clearing ask twice, in place', async ({ page }) => {
    await page.getByTestId('file-input').setInputFiles(fixture('pattern.png'));
    await expect(row(page)).toHaveAttribute('data-status', 'ready');
    const remove = page.getByTestId('remove-job');
    const clear = page.getByTestId('clear-all');
    await expect(clear).toHaveText('Clear');
    await clear.click();
    await expect(clear).toHaveAttribute('data-armed', 'true');
    await expect(clear).toHaveText('Confirm');
    await expect(clear).toHaveAccessibleName('Confirm clearing every file');
    // A press elsewhere disarms it, and the file is still there.
    await page.getByTestId('header').click();
    await expect(clear).toHaveAttribute('data-armed', 'false');
    await expect(clear).toHaveText('Clear');
    await expect(page.getByTestId('job-card')).toHaveCount(1);
    // Escape disarms too.
    await remove.click();
    await expect(remove).toHaveAttribute('data-armed', 'true');
    await expect(remove).toHaveAccessibleName('Confirm removing pattern.png');
    await page.keyboard.press('Escape');
    await expect(remove).toHaveAttribute('data-armed', 'false');
    await expect(page.getByTestId('job-card')).toHaveCount(1);
    // Two presses remove; the queue empties and the drop zone comes back.
    await remove.click();
    await remove.click();
    await expect(page.getByTestId('job-card')).toHaveCount(0);
    await expect(page.getByTestId('drop-zone')).toHaveAttribute('data-mode', 'hero');
  });

  test('a long inspector scrolls inside the panel, never the page', async ({ page }) => {
    // Short enough that the GIF → MP4 options push the properties table below the fold.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByTestId('file-input').setInputFiles(fixture('animated.gif'));
    const inspector = page.getByTestId('inspector');
    await expect(inspector.getByTestId('inspector-target')).toHaveAttribute(
      'data-value',
      'image/png'
    );
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollHeight - document.documentElement.clientHeight
      );
    for (const target of ['video/mp4', 'image/gif', 'video/mp4']) {
      await choose(inspector.getByTestId('inspector-target'), target);
      await expect(inspector.getByTestId('properties-panel')).toBeAttached();
      await expect.poll(overflow).toBe(0);
    }
    // The panel itself is what scrolls.
    const scrolls = await inspector.evaluate((node) => {
      const container = node.parentElement!;
      return container.scrollHeight > container.clientHeight;
    });
    expect(scrolls).toBe(true);
  });

  test('the checks say no before a conversion that cannot run', async ({ page }) => {
    await page.getByTestId('file-input').setInputFiles({
      name: 'huge.png',
      mimeType: 'image/png',
      buffer: pngClaiming(20000, 20000),
    });
    const card = row(page);
    await expect(card).toHaveAttribute('data-preflight', 'block');
    // The pill swaps with an animation, so the outgoing one is still in the tree for a moment.
    await expect(card.locator('[data-testid="status-pill"][data-preflight="block"]')).toHaveText(
      'Too large'
    );
    await expect(card.getByTestId('row-preflight')).toContainText('80 megapixels');
    await expect(page.getByTestId('count-blocked')).toContainText('1 won’t run');
    await expect(page.getByTestId('convert-all')).toBeDisabled();
    // The inspector opened with it and says the same, with its Convert button off.
    const inspector = page.getByTestId('inspector');
    await expect(inspector.getByTestId('inspector-status')).toHaveText('Too large');
    await expect(
      inspector.locator('[data-testid="preflight-item"][data-level="block"]')
    ).toContainText('more than a browser can decode');
    await expect(inspector.getByTestId('convert-button')).toBeDisabled();
    // A file that will run is offered, with the engine that will do it.
    await page.getByTestId('file-input').setInputFiles(fixture('pattern.png'));
    const fine = row(page, 1);
    await expect(fine).toHaveAttribute('data-preflight', 'ok');
    await expect(fine).toHaveAttribute('data-engine', 'wasm');
    expect(await optionText(fine.getByTestId('target-select'), 'image/webp')).toBe(
      'WebP · built-in codec'
    );
    await expect(page.getByTestId('convert-all')).toBeEnabled();
    await expect(page.getByTestId('convert-all')).toHaveText('Convert all');
    await page.getByTestId('convert-all').click();
    await expect(fine).toHaveAttribute('data-status', 'done', { timeout: 90_000 });
    // The blocked file was left alone rather than failed.
    await expect(card).toHaveAttribute('data-status', 'ready');
  });

  test('the Formats tab lights up what a format can become', async ({ page }) => {
    await page.goto('/formats');
    await expect(page.getByTestId('tab-formats')).toHaveAttribute('aria-selected', 'true');
    const chip = (mime: string) =>
      page.locator('[data-testid="format-chip"][data-mime="' + mime + '"]');
    await expect(chip('image/heic')).toBeVisible();
    await chip('image/png').click();
    await expect(chip('image/png')).toHaveAttribute('data-state', 'source');
    await expect(chip('image/jpeg')).toHaveAttribute('data-state', 'target');
    await expect(chip('image/jpeg')).toHaveAttribute('data-engine', 'wasm');
    await expect(chip('audio/mpeg')).toHaveAttribute('data-state', 'dimmed');
    await expect(page.getByTestId('format-map')).toContainText('can become');
    // Under the map: which engine does what, and where the file would land.
    await expect(page.getByTestId('format-notes')).toContainText('built into this page');
    await expect(page.getByTestId('format-notes')).toContainText('WebP pre-selected');
    await chip('video/quicktime').click();
    await expect(chip('video/mp4')).toHaveAttribute('data-state', 'target');
    await expect(chip('video/mp4')).toHaveAttribute('data-engine', 'remux');
    // A video can become a picture (one frame) but never an SVG.
    await expect(chip('image/png')).toHaveAttribute('data-state', 'target');
    await expect(chip('image/png')).toHaveAttribute('data-engine', 'native');
    await expect(chip('image/svg+xml')).toHaveAttribute('data-state', 'dimmed');

    // Experiments stay on the map as a promise: audio → SVG is a waveform, dashed and dim
    // until the switch is on, then lit like any other target.
    await chip('audio/wav').click();
    await expect(chip('image/svg+xml')).toHaveAttribute('data-state', 'lab');
    await expect(page.getByTestId('format-map')).toContainText('+4');
    await page.getByTestId('experimental-switch').check();
    await expect(chip('image/svg+xml')).toHaveAttribute('data-state', 'target');
    await expect(chip('image/svg+xml')).toHaveAttribute('data-experimental', 'true');
  });
});
