import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * Fixture generation runs as a Playwright "test" so it can use the real browser encoders
 * (canvas JPEG/PNG/WebP, the app's own AVIF path) together with this repo's metadata writers.
 * Run with `npm run fixtures`; the outputs are committed under fixtures/images.
 */
export default defineConfig({
  ...base,
  testDir: './tests/generate',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
