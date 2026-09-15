import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { choose, inspect, row } from './ui';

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
    const card = row(page);
    await expect(card).toHaveAttribute('data-status', 'ready');
    await choose(card.getByTestId('target-select'), 'image/png');
    const inspector = await inspect(page, card);
    const prop = (id: string) => inspector.getByTestId(`prop-${id}`);
    await expect(prop('exif')).toHaveAttribute('data-before', 'present');
    await expect(prop('exif')).toHaveAttribute('data-after', 'removed');
    await expect(prop('gps')).toHaveAttribute('data-before', 'present');
    await expect(prop('icc')).toHaveAttribute('data-after', 'kept');
    await expect(prop('orientation')).toHaveAttribute('data-after', 'changed');
    await expect(prop('alpha')).toHaveAttribute('data-before', 'absent');
    await expect(inspector.getByTestId('keep-gps')).toBeDisabled();

    // The eye shows the metadata itself, read-only.
    await inspector.getByTestId('details-exif').click();
    await expect(inspector.getByTestId('details-panel-exif')).toContainText('FixtureCam');
    await inspector.getByTestId('details-icc').click();
    await expect(inspector.getByTestId('details-panel-icc')).toContainText('Fixture Display P3');
    await inspector.getByTestId('details-exif').click();
    await expect(inspector.getByTestId('details-panel-exif')).toHaveCount(0);

    await inspector.getByTestId('keep-metadata').check();
    await expect(prop('exif')).toHaveAttribute('data-after', 'kept');
    await expect(prop('gps')).toHaveAttribute('data-after', 'removed');
    await inspector.getByTestId('keep-gps').check();
    await expect(prop('gps')).toHaveAttribute('data-after', 'kept');
    await inspector.getByTestId('keep-icc').uncheck();
    await expect(prop('icc')).toHaveAttribute('data-after', 'changed');

    // The panel reflects the target, whether it changes in the row or in the inspector: BMP
    // cannot carry EXIF at all.
    await choose(card.getByTestId('target-select'), 'image/bmp');
    await expect(inspector.getByTestId('inspector-target')).toHaveAttribute(
      'data-value',
      'image/bmp'
    );
    await expect(prop('exif')).toHaveAttribute('data-after', 'removed');
    await expect(inspector.getByTestId('keep-metadata')).toBeDisabled();
  });

  test('explains transparency loss before converting, and the privacy switch overrides', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('file-input').setInputFiles(fixture('images/pattern.png'));
    const card = row(page);
    await expect(card).toHaveAttribute('data-status', 'ready');
    await choose(card.getByTestId('target-select'), 'image/jpeg');
    const inspector = await inspect(page, card);
    const alpha = inspector.getByTestId('prop-alpha');
    await expect(alpha).toHaveAttribute('data-before', 'present');
    await expect(alpha).toHaveAttribute('data-after', 'removed');
    await expect(alpha).toContainText('flattened');
    await choose(inspector.getByTestId('inspector-target'), 'image/webp');
    await expect(card.getByTestId('target-select')).toHaveAttribute('data-value', 'image/webp');
    await expect(alpha).toHaveAttribute('data-after', 'kept');

    await page.getByTestId('privacy-switch').check();
    await expect(inspector.getByTestId('keep-metadata')).toBeDisabled();
    await expect(inspector.getByTestId('prop-exif')).toContainText('Strip all metadata is on');
  });

  test('audio shows tags and artwork with their own switches', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('file-input').setInputFiles(fixture('audio/tone-tagged.wav'));
    const card = row(page);
    await expect(card).toHaveAttribute('data-status', 'ready');
    await choose(card.getByTestId('target-select'), 'audio/mpeg');
    const inspector = await inspect(page, card);
    const prop = (id: string) => inspector.getByTestId(`prop-${id}`);
    await expect(prop('tags')).toHaveAttribute('data-before', 'present');
    await expect(prop('tags')).toHaveAttribute('data-after', 'kept');
    await expect(prop('artwork')).toHaveAttribute('data-before', 'present');
    await expect(prop('artwork')).toHaveAttribute('data-after', 'kept');
    await expect(prop('audio')).toContainText('stereo');
    await inspector.getByTestId('details-tags').click();
    await expect(inspector.getByTestId('details-panel-tags')).toContainText('Fixture Tone');
    await inspector.getByTestId('details-artwork').click();
    await expect(inspector.getByTestId('details-panel-artwork').locator('img')).toBeVisible();

    await inspector.getByTestId('keep-artwork').uncheck();
    await expect(prop('artwork')).toHaveAttribute('data-after', 'removed');
    await inspector.getByTestId('keep-metadata').uncheck();
    await expect(prop('tags')).toHaveAttribute('data-after', 'removed');
    await expect(inspector.getByTestId('keep-artwork')).toBeDisabled();

    await choose(card.getByTestId('target-select'), 'audio/aiff');
    await expect(inspector.getByTestId('keep-metadata')).toBeDisabled();
    await expect(prop('tags')).toContainText('no tag block');
  });
});
