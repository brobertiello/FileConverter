import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * Regenerates the hand-testing pack under `samples/` (`npm run samples`). It runs against the
 * production build like the e2e suite so the app's own encoders (MP3, FLAC, AVIF, ffmpeg) are
 * the ones that produce their samples. One worker, no retries, Chromium only.
 */
export default defineConfig({
  ...base,
  testDir: './tests/samples',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
