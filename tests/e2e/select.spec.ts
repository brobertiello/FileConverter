import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { choose, inspect, optionText, row } from './ui';

const fixture = (path: string) => fileURLToPath(new URL(`../../fixtures/${path}`, import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test.describe('the dropdowns and the file name', () => {
  test('targets sit behind tabs by kind, the upload’s own kind first, each with its engine in colour; the keyboard drives it all', async ({
    page,
  }) => {
    await page.getByTestId('file-input').setInputFiles(fixture('video/clip-h264.mp4'));
    const card = row(page);
    await expect(card).toHaveAttribute('data-status', 'ready');
    const select = card.getByTestId('target-select');
    await choose(select, 'video/mp4');

    // A video's targets come as three tabs, its own kind first and open.
    await select.click();
    const menu = page.getByTestId('target-select-menu');
    await expect(menu).toBeVisible();
    const tabs = menu.getByRole('tab');
    await expect(tabs).toHaveCount(3);
    expect((await tabs.allTextContents()).map((t) => t.trim())).toEqual([
      'Video',
      'Images',
      'Audio',
    ]);
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await expect(menu).toHaveAttribute('data-tab', 'Video');
    await expect(menu.getByRole('option')).toHaveCount(5);
    // Each option names its engine, in that engine's colour, and the chosen one is ticked.
    const mp4 = menu.locator('[role="option"][data-value="video/mp4"]');
    await expect(mp4).toContainText('stream copy');
    await expect(mp4).toHaveAttribute('aria-selected', 'true');
    await expect(mp4.locator('.bg-emerald-400')).toHaveCount(1);
    // Another tab, another kind: the audio targets, by the browser's codecs.
    await tabs.nth(2).click();
    await expect(menu).toHaveAttribute('data-tab', 'Audio');
    const mp3 = menu.locator('[role="option"][data-value="audio/mpeg"]');
    await expect(mp3).toContainText('browser codecs');
    await expect(mp3.locator('.bg-sky-400')).toHaveCount(1);
    // Left and right move between tabs; Escape closes and hands focus back to the field.
    await page.keyboard.press('ArrowLeft');
    await expect(menu).toHaveAttribute('data-tab', 'Images');
    await page.keyboard.press('ArrowRight');
    await expect(menu).toHaveAttribute('data-tab', 'Audio');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(select).toBeFocused();

    // Arrows open the list on the chosen tab and move through it; Enter picks. (MP4 is the
    // last row of its tab, so the move is upwards.)
    await page.keyboard.press('ArrowDown');
    await expect(menu).toHaveAttribute('data-tab', 'Video');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    const picked = (await select.getAttribute('data-value')) ?? '';
    expect(picked).not.toBe('video/mp4');
    expect(picked.startsWith('video/')).toBe(true);
    // Letters find within the tab: "mk" lands on MKV.
    await select.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('mk');
    await page.keyboard.press('Enter');
    await expect(select).toHaveAttribute('data-value', 'video/x-matroska');
    // The helper reaches a target on another tab, and the inspector's own field agrees.
    await choose(select, 'audio/wav');
    const inspector = await inspect(page, card);
    await expect(inspector.getByTestId('inspector-target')).toHaveAttribute(
      'data-value',
      'audio/wav'
    );
    // AAC has to be decoded to become PCM, so this one is the browser's codecs, not a copy.
    await expect(inspector.getByTestId('inspector-target')).toContainText('browser codecs');
  });

  test('a kind only the experimental switch offers keeps its tab, locked, until the switch in the footer is on', async ({
    page,
  }) => {
    await page.getByTestId('file-input').setInputFiles(fixture('audio/tone.wav'));
    const card = row(page);
    await expect(card).toHaveAttribute('data-status', 'ready');
    const select = card.getByTestId('target-select');
    await select.click();
    const menu = page.getByTestId('target-select-menu');
    const locked = menu.locator('[role="tab"][data-group="Images"]');
    await expect(locked).toHaveAttribute('data-locked', 'true');
    await expect(menu.locator('[role="tab"][data-group="Audio"]')).toHaveAttribute(
      'data-locked',
      'false'
    );
    // The locked tab shows what it would offer, disabled, and says what unlocks it.
    await locked.click();
    await expect(menu).toHaveAttribute('data-tab', 'Images');
    const png = menu.locator('[role="option"][data-value="image/png"]');
    await expect(png).toHaveAttribute('aria-disabled', 'true');
    await expect(png.locator('.select-badge')).toHaveText('experimental');
    await expect(page.getByTestId('target-select-note')).toContainText('Experimental');
    // A press on a disabled row does nothing (forced: Playwright would otherwise wait for it).
    await png.click({ force: true });
    await expect(menu).toBeVisible();
    await expect(select).not.toHaveAttribute('data-value', 'image/png');
    await page.keyboard.press('Escape');
    // The switch lives in the footer now, not the header.
    await expect(page.getByTestId('header').getByTestId('experimental-switch')).toHaveCount(0);
    await page.getByTestId('footer').getByTestId('experimental-switch').check();
    await select.click();
    await expect(menu.locator('[role="tab"][data-group="Images"]')).toHaveAttribute(
      'data-locked',
      'false'
    );
    await page.keyboard.press('Escape');
    await choose(select, 'image/png');
  });

  test('the option fields are the site’s own too, with hints, badges and colour', async ({
    page,
  }) => {
    await page.getByTestId('file-input').setInputFiles(fixture('video/clip-h264.mp4'));
    const card = row(page);
    await choose(card.getByTestId('target-select'), 'video/mp4');
    const inspector = await inspect(page, card);
    // The codec field: keeping the source codec is the copy colour, any codec the re-encode one.
    const codec = inspector.getByTestId('video-codec');
    await expect(codec).toHaveAttribute('data-value', '');
    expect(await optionText(codec, 'avc')).toBe('H.264 · plays everywhere');
    await codec.click();
    const codecMenu = page.getByTestId('video-codec-menu');
    await expect(codecMenu.locator('[data-value=""] .bg-emerald-400')).toHaveCount(1);
    await expect(codecMenu.locator('[data-value="avc"] .bg-sky-400')).toHaveCount(1);
    await page.keyboard.press('Escape');
    // A default is tagged as one.
    await choose(card.getByTestId('target-select'), 'audio/mpeg');
    const bitrate = inspector.getByTestId('audio-bitrate');
    await expect(bitrate).toHaveAttribute('data-value', '192');
    await bitrate.click();
    await expect(
      page.getByTestId('audio-bitrate-menu').locator('[data-value="192"] .select-badge')
    ).toHaveText('default');
    await page.keyboard.press('Escape');
    await choose(bitrate, '96');
    await expect(bitrate).toHaveAttribute('data-value', '96');
    await expect(bitrate).toContainText('96 kbps');
  });

  test('the file can be named before (and after) it is downloaded', async ({ page }) => {
    await page.getByTestId('file-input').setInputFiles(fixture('images/pattern.png'));
    const card = row(page);
    await expect(card).toHaveAttribute('data-status', 'ready');
    const inspector = page.getByTestId('inspector');
    const name = inspector.getByTestId('output-name');
    // Empty means the original name; the extension follows the target.
    await expect(name).toHaveAttribute('placeholder', 'pattern');
    await expect(inspector.getByTestId('output-ext')).toHaveText('.webp');
    await choose(card.getByTestId('target-select'), 'image/jpeg');
    await expect(inspector.getByTestId('output-ext')).toHaveText('.jpg');
    // What a file system refuses is dropped on the way in.
    await name.fill('holiday: snaps/2026');
    await name.press('Tab');
    await expect(name).toHaveValue('holiday snaps2026');
    await inspector.getByTestId('convert-button').click();
    await expect(card).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
    await expect(card.getByTestId('download-link')).toHaveAttribute(
      'download',
      'holiday snaps2026.jpg'
    );
    await expect(inspector.getByTestId('download-link')).toContainText('holiday snaps2026.jpg');
    // Renaming after the fact changes the download on the spot; the reset brings the original back.
    await name.fill('final');
    await name.press('Enter');
    await expect(card.getByTestId('download-link')).toHaveAttribute('download', 'final.jpg');
    await inspector.getByTestId('output-name-reset').click();
    await expect(card.getByTestId('download-link')).toHaveAttribute('download', 'pattern.jpg');
    await expect(name).toHaveValue('');
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 800 }, hasTouch: true });

    test('the list opens inside the sheet', async ({ page }) => {
      await page.getByTestId('file-input').setInputFiles(fixture('images/pattern.png'));
      const card = row(page);
      await expect(card).toHaveAttribute('data-status', 'ready');
      await card.getByTestId('options-toggle').tap();
      const sheet = page.getByTestId('inspector-sheet');
      await expect(sheet).toBeVisible();
      const select = sheet.getByTestId('inspector-target');
      await select.tap();
      // Portalled into the dialog, so it sits above the sheet rather than under it.
      await expect(sheet.getByTestId('inspector-target-menu')).toBeVisible();
      await sheet.locator('[role="option"][data-value="image/jpeg"]').tap();
      await expect(select).toHaveAttribute('data-value', 'image/jpeg');
      // The card behind (phones have no field of their own) says the same.
      await expect(card).toContainText('JPEG');
    });
  });
});
