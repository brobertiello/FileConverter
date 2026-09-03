import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/** Timing run for docs/PERFORMANCE.md: `npm run bench`. One worker, no retries, Chromium only. */
export default defineConfig({
  ...base,
  testDir: './tests/bench',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
