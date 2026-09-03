import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { exifHasGps, parseExif, TAG } from '../../src/handlers/image/shared/metadata/exif';
import { extractJpegMetadata } from '../../src/handlers/image/shared/metadata/jpeg';
import { extractPngMetadata } from '../../src/handlers/image/shared/metadata/png';
import { buildDisplayP3Profile } from '../support/icc';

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

/** Uploads one fixture, applies options, converts, and returns the result bytes plus UI facts. */
async function convert(
  page: Page,
  name: string,
  target: string,
  configure?: (card: Locator) => Promise<void>,
  index = 0
): Promise<Converted> {
  await page.getByTestId('file-input').setInputFiles(fixture(name));
  const card = page.getByTestId('job-card').nth(index);
  await expect(card).toHaveAttribute('data-status', 'ready');
  await card.getByTestId('target-select').selectOption(target);
  if (configure) {
    await card.getByTestId('options-toggle').click();
    await configure(card);
  }
  await card.getByTestId('convert-button').click();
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
  const warnings = await card.getByTestId('result-warning').allTextContents();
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
      async (card) => {
        await card.getByTestId('keep-metadata').check();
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
      async (card) => {
        await card.getByTestId('keep-metadata').check();
        await card.getByTestId('keep-gps').check();
      }
    );
    const exif = parseExif(extractJpegMetadata(out.bytes).exif!)!;
    expect(exifHasGps(exif)).toBe(true);
    expect(exif.orientation).toBe(1);
  });

  test('the privacy switch overrides a per-file "keep metadata" choice', async ({ page }) => {
    const out = await convert(page, 'pattern-p3-exif.png', 'image/webp', async (card) => {
      await page.getByTestId('privacy-switch').check();
      await expect(card.getByTestId('keep-metadata')).toBeDisabled();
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
      async (card) => {
        await card.getByTestId('raster-width').fill('300');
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
    const small = await convert(page, 'pattern.jpg', 'image/jpeg', async (card) => {
      await card.getByTestId('quality-slider').fill('15');
      await card.getByTestId('resize-mode').selectOption('scale');
      await card.getByTestId('scale-percent').fill('50');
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
    await expect(page.getByTestId('job-card').nth(1)).toHaveAttribute('data-status', 'ready');
    await page.getByTestId('convert-all').click();
    await expect(page.getByTestId('job-card').nth(0)).toHaveAttribute('data-status', 'done', {
      timeout: 60_000,
    });
    await expect(page.getByTestId('job-card').nth(1)).toHaveAttribute('data-status', 'done', {
      timeout: 60_000,
    });
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-all').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('converted-files.zip');
    const zip = unzipSync(new Uint8Array(await readFile((await download.path())!)));
    // Both default to WebP and share a base name, so the second entry is disambiguated.
    expect(Object.keys(zip).sort()).toEqual(['pattern (2).webp', 'pattern.webp']);
    for (const entry of Object.values(zip)) expect(entry.length).toBeGreaterThan(0);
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

test.describe('pages', () => {
  test('the hero links open the modals; Esc and the close button return to the page', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('open-how-it-works').click();
    const how = page.getByTestId('modal-how-it-works');
    await expect(how).toBeVisible();
    await expect(page).toHaveURL(/[/]how-it-works$/);
    await expect(how.getByRole('heading', { name: 'How it works' })).toBeVisible();
    // Converter cards keep their format lists in a hover card.
    await how.getByTestId('tab-converters').click();
    await expect(how.locator('[data-id="image-codecs"]')).toContainText('in ·');
    await how.locator('[data-id="image-codecs"]').hover();
    await expect(page.getByRole('tooltip')).toContainText('JPEG');
    await page.keyboard.press('Escape');
    await expect(how).toBeHidden();
    await expect(page).toHaveURL(/[/]$/);

    await page.getByTestId('open-capabilities').click();
    const caps = page.getByTestId('modal-capabilities');
    await expect(caps).toBeVisible();
    await expect(caps.getByTestId('device-stats')).toBeVisible();
    // Info icons explain things in place, inside the modal's top layer too.
    await caps.getByTestId('info-measure').hover();
    await expect(page.getByRole('tooltip')).toContainText('Nothing is uploaded');
    await caps.getByTestId('modal-close').click();
    await expect(caps).toBeHidden();
    await expect(page.getByTestId('drop-zone')).toBeVisible();

    await page.getByTestId('info-experimental').hover();
    await expect(page.getByRole('tooltip')).toContainText('remembered on this device');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.getByTestId('info-experimental').focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
  });

  test('the page focuses once a file is added and relaxes when the list is emptied', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('hero')).toHaveAttribute('data-compact', 'false');
    await expect(page.getByTestId('format-explorer')).toHaveAttribute('data-open', 'true');
    await page.getByTestId('file-input').setInputFiles(fixture('pattern.png'));
    await expect(page.getByTestId('hero')).toHaveAttribute('data-compact', 'true');
    await expect(page.getByTestId('hero')).toContainText('without uploading');
    await expect(page.getByTestId('hero')).not.toContainText('converted by your own browser');
    await expect(page.getByTestId('drop-zone')).toHaveAttribute('data-compact', 'true');
    // The Formats section stays at the bottom but folds; opening it is not remembered, and
    // adding another file folds it again. The footer control is for phones only.
    const explorer = page.getByTestId('format-explorer');
    await expect(explorer).toHaveAttribute('data-open', 'false');
    await expect(page.getByTestId('footer-formats')).toHaveCount(0);
    await page.getByTestId('formats-toggle').click();
    await expect(explorer).toHaveAttribute('data-open', 'true');
    await page.getByTestId('file-input').setInputFiles(fixture('pattern-p3-exif.png'));
    await expect(explorer).toHaveAttribute('data-open', 'false');
    // The tools are still there, icon-only on the title's row, and the drop row and the files
    // sit together in the middle of the space under the title.
    const capabilities = page.getByTestId('open-capabilities');
    await expect(capabilities).toBeVisible();
    expect((await capabilities.boundingBox())!.width).toBeLessThan(48);
    await expect
      .poll(async () => {
        const area = await page.getByTestId('work-area').boundingBox();
        const drop = await page.getByTestId('drop-zone').boundingBox();
        const list = await page.getByTestId('job-list').boundingBox();
        const above = drop!.y - area!.y;
        const below = area!.y + area!.height - (list!.y + list!.height);
        return Math.abs(above - below);
      })
      .toBeLessThan(8);
    await page.getByTestId('clear-all').click();
    await page.getByTestId('clear-all').click();
    await expect(page.getByTestId('hero')).toHaveAttribute('data-compact', 'false');
    await expect(page.getByTestId('format-explorer')).toHaveAttribute('data-open', 'true');
    await expect(page.getByTestId('footer-formats')).toHaveCount(0);
    await expect(page.getByTestId('drop-zone-privacy')).toBeVisible();
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 800 }, hasTouch: true });

    test('with a file on the page the drop zone becomes a choose and a paste button', async ({
      page,
    }) => {
      await page.goto('/');
      await page.getByTestId('file-input').setInputFiles(fixture('pattern.png'));
      await expect(page.getByTestId('choose-files')).toBeVisible();
      await expect(page.getByTestId('paste-button')).toContainText('Paste');
      const choose = await page.getByTestId('choose-files').boundingBox();
      const paste = await page.getByTestId('paste-button').boundingBox();
      expect(choose!.width / paste!.width).toBeGreaterThan(1.7);
      // The tool links keep their icons only; the Formats section leaves the page for a footer
      // control (with a brief tip) that opens the modal, whose own tip carries the full story.
      const link = page.getByTestId('open-capabilities');
      await expect(link).toBeVisible();
      expect((await link.boundingBox())!.width).toBeLessThan(48);
      await expect(page.getByTestId('format-explorer')).toHaveCount(0);
      await page.getByTestId('info-formats-footer').tap();
      await expect(page.getByTestId('info-formats-footer-tooltip')).toContainText(
        'Every format this page reads or writes'
      );
      await page.getByTestId('footer-formats').click();
      await expect(page.getByTestId('modal-formats')).toBeVisible();
      await page.getByTestId('modal-formats-lead').tap();
      await expect(page.getByTestId('modal-formats-lead-tooltip')).toContainText('coloured dot');
    });

    test('the file toolbar stays on one row', async ({ page }) => {
      await page.getByTestId('file-input').setInputFiles(fixture('pattern.png'));
      await expect(page.getByTestId('job-card')).toHaveAttribute('data-status', 'ready');
      // Both boxes in one frame: the list is still sliding into place, and two reads at
      // different moments would disagree by however far it moved in between.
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
    });

    test('the Formats header opens the map as a modal instead of unfolding it', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page.getByTestId('format-explorer')).toContainText('tap to see');
      await expect(page.getByTestId('formats-map')).toHaveCount(0);
      await page.getByTestId('formats-toggle').click();
      const modal = page.getByTestId('modal-formats');
      await expect(modal).toBeVisible();
      await expect(page).toHaveURL(/[/]formats$/);
      await modal.locator('[data-testid="format-chip"][data-mime="image/png"]').click();
      await expect(modal).toContainText('PNG can become');
      await modal.getByTestId('modal-close').click();
      await expect(modal).toBeHidden();
      await expect(page).toHaveURL(/[/]$/);
    });
  });

  test('the paste button reads the clipboard and explains when there is no media on it', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await page.evaluate(() => navigator.clipboard.writeText('just text'));
    await page.getByTestId('paste-button').click();
    await expect(page.getByTestId('notice')).toContainText('Nothing to paste');
    // The click did not open the file picker's zone as a job, and the privacy line sits at the bottom.
    await expect(page.getByTestId('job-card')).toHaveCount(0);
    const zone = await page.getByTestId('drop-zone').boundingBox();
    const line = await page.getByTestId('drop-zone-privacy').boundingBox();
    expect(zone!.y + zone!.height - (line!.y + line!.height)).toBeLessThan(20);
  });

  test('capabilities page probes the main thread and a worker', async ({ page }) => {
    await page.goto('/capabilities');
    const probes = page.getByTestId('probes-grid');
    await page.getByTestId('tab-probes').click();
    await expect(probes).toBeVisible({ timeout: 30_000 });
    await expect(probes).toContainText('Cross-origin isolated');
    await expect(
      probes.locator('[data-testid="probe-chip"][data-id="cross-origin-isolated"]')
    ).toHaveAttribute('data-state', 'yes');
    // The device tab reads what the browser exposes and turns it into plain statements.
    await page.getByTestId('tab-device').click();
    await expect(page.getByTestId('device-stats')).toContainText(/cores/i);
    await expect(page.getByTestId('implication-parallel')).toBeVisible();
    await page.getByTestId('measure-button').click();
    await expect(page.getByTestId('implication-video')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('implication-image')).toContainText('WebP');
  });

  test('removing and clearing ask twice, in place', async ({ page }) => {
    await page.getByTestId('file-input').setInputFiles(fixture('pattern.png'));
    await expect(page.getByTestId('job-card')).toHaveAttribute('data-status', 'ready');
    const remove = page.getByTestId('remove-job');
    const clear = page.getByTestId('clear-all');
    await expect(clear).toHaveText('Clear');
    await clear.click();
    await expect(clear).toHaveAttribute('data-armed', 'true');
    await expect(clear).toHaveText('Confirm');
    await expect(clear).toHaveAccessibleName('Confirm clearing every file');
    // A press elsewhere disarms it, and the file is still there.
    await page.getByTestId('hero').click();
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
    // Two presses remove.
    await remove.click();
    await remove.click();
    await expect(page.getByTestId('job-card')).toHaveCount(0);
  });

  test('the format map at the bottom of the page lights up what a format can become', async ({
    page,
  }) => {
    await page.goto('/');
    const chip = (mime: string) =>
      page.locator('[data-testid="format-chip"][data-mime="' + mime + '"]');
    await expect(chip('image/heic')).toBeVisible();
    await chip('image/png').click();
    await expect(chip('image/png')).toHaveAttribute('data-state', 'source');
    await expect(chip('image/jpeg')).toHaveAttribute('data-state', 'target');
    await expect(chip('image/jpeg')).toHaveAttribute('data-engine', 'wasm');
    await expect(chip('audio/mpeg')).toHaveAttribute('data-state', 'dimmed');
    await expect(page.getByTestId('format-explorer')).toContainText('can become');
    await chip('video/quicktime').click();
    await expect(chip('video/mp4')).toHaveAttribute('data-state', 'target');
    await expect(chip('video/mp4')).toHaveAttribute('data-engine', 'remux');
    // A video can become a picture (one frame) but never an SVG.
    await expect(chip('image/png')).toHaveAttribute('data-state', 'target');
    await expect(chip('image/png')).toHaveAttribute('data-engine', 'native');
    await expect(chip('image/svg+xml')).toHaveAttribute('data-state', 'dimmed');

    // Experiments only light up once the switch is on: audio → SVG is a waveform.
    await chip('audio/wav').click();
    await expect(chip('image/svg+xml')).toHaveAttribute('data-state', 'dimmed');
    await page.getByTestId('experimental-switch').check();
    await expect(chip('image/svg+xml')).toHaveAttribute('data-state', 'target');
    await expect(chip('image/svg+xml')).toHaveAttribute('data-experimental', 'true');

    // The map folds away to nothing (and remembers it), then opens again.
    const explorer = page.getByTestId('format-explorer');
    await page.getByTestId('formats-toggle').click();
    await expect(explorer).toHaveAttribute('data-open', 'false');
    await expect(page.getByTestId('formats-map')).toHaveCSS('height', '0px');
    await expect(explorer).toContainText('open to see what each can become');
    await page.reload();
    await expect(page.getByTestId('format-explorer')).toHaveAttribute('data-open', 'false');
    await expect(page.getByTestId('formats-map')).toHaveCSS('height', '0px');
    await page.getByTestId('formats-toggle').click();
    await expect(chip('image/png')).toBeVisible();
    await expect(page.getByTestId('formats-map')).not.toHaveCSS('height', '0px');
  });
});
