import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const fixture = (relative: string) =>
  fileURLToPath(new URL(`../../fixtures/${relative}`, import.meta.url));

test.describe('properties panel', () => {
  test('shows what the file holds, what the result keeps, and lets switches decide', async ({
    page,
  }) => {
    await page.goto('/');
    await page
      .getByTestId('file-input')
      .setInputFiles(fixture('images/portrait-orientation6-p3-gps.jpg'));
    const card = page.getByTestId('job-card');
    await expect(card).toHaveAttribute('data-status', 'ready');
    await card.getByTestId('target-select').selectOption('image/png');
    await card.getByTestId('options-toggle').click();
    const row = (id: string) => card.getByTestId(`prop-${id}`);
    await expect(row('exif')).toHaveAttribute('data-before', 'present');
    await expect(row('exif')).toHaveAttribute('data-after', 'removed');
    await expect(row('gps')).toHaveAttribute('data-before', 'present');
    await expect(row('icc')).toHaveAttribute('data-after', 'kept');
    await expect(row('orientation')).toHaveAttribute('data-after', 'changed');
    await expect(row('alpha')).toHaveAttribute('data-before', 'absent');
    await expect(card.getByTestId('keep-gps')).toBeDisabled();

    // The eye shows the metadata itself, read-only.
    await card.getByTestId('details-exif').click();
    await expect(card.getByTestId('details-panel-exif')).toContainText('FixtureCam');
    await card.getByTestId('details-icc').click();
    await expect(card.getByTestId('details-panel-icc')).toContainText('Fixture Display P3');
    await card.getByTestId('details-exif').click();
    await expect(card.getByTestId('details-panel-exif')).toHaveCount(0);

    await card.getByTestId('keep-metadata').check();
    await expect(row('exif')).toHaveAttribute('data-after', 'kept');
    await expect(row('gps')).toHaveAttribute('data-after', 'removed');
    await card.getByTestId('keep-gps').check();
    await expect(row('gps')).toHaveAttribute('data-after', 'kept');
    await card.getByTestId('keep-icc').uncheck();
    await expect(row('icc')).toHaveAttribute('data-after', 'changed');

    // The panel reflects the target: BMP cannot carry EXIF at all.
    await card.getByTestId('target-select').selectOption('image/bmp');
    await expect(row('exif')).toHaveAttribute('data-after', 'removed');
    await expect(card.getByTestId('keep-metadata')).toBeDisabled();
  });

  test('explains transparency loss before converting, and the privacy switch overrides', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('file-input').setInputFiles(fixture('images/pattern.png'));
    const card = page.getByTestId('job-card');
    await expect(card).toHaveAttribute('data-status', 'ready');
    await card.getByTestId('target-select').selectOption('image/jpeg');
    await card.getByTestId('options-toggle').click();
    const alpha = card.getByTestId('prop-alpha');
    await expect(alpha).toHaveAttribute('data-before', 'present');
    await expect(alpha).toHaveAttribute('data-after', 'removed');
    await expect(alpha).toContainText('flattened');
    await card.getByTestId('target-select').selectOption('image/webp');
    await expect(alpha).toHaveAttribute('data-after', 'kept');

    await page.getByTestId('privacy-switch').check();
    await expect(card.getByTestId('keep-metadata')).toBeDisabled();
    await expect(card.getByTestId('prop-exif')).toContainText('Strip all metadata is on');
  });

  test('audio shows tags and artwork with their own switches', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('file-input').setInputFiles(fixture('audio/tone-tagged.wav'));
    const card = page.getByTestId('job-card');
    await expect(card).toHaveAttribute('data-status', 'ready');
    await card.getByTestId('target-select').selectOption('audio/mpeg');
    await card.getByTestId('options-toggle').click();
    const row = (id: string) => card.getByTestId(`prop-${id}`);
    await expect(row('tags')).toHaveAttribute('data-before', 'present');
    await expect(row('tags')).toHaveAttribute('data-after', 'kept');
    await expect(row('artwork')).toHaveAttribute('data-before', 'present');
    await expect(row('artwork')).toHaveAttribute('data-after', 'kept');
    await expect(row('audio')).toContainText('stereo');
    await card.getByTestId('details-tags').click();
    await expect(card.getByTestId('details-panel-tags')).toContainText('Fixture Tone');
    await card.getByTestId('details-artwork').click();
    await expect(card.getByTestId('details-panel-artwork').locator('img')).toBeVisible();

    await card.getByTestId('keep-artwork').uncheck();
    await expect(row('artwork')).toHaveAttribute('data-after', 'removed');
    await card.getByTestId('keep-metadata').uncheck();
    await expect(row('tags')).toHaveAttribute('data-after', 'removed');
    await expect(card.getByTestId('keep-artwork')).toBeDisabled();

    await card.getByTestId('target-select').selectOption('audio/aiff');
    await expect(card.getByTestId('keep-metadata')).toBeDisabled();
    await expect(row('tags')).toContainText('no tag block');
  });
});
