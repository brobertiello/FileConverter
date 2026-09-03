import { defineConfig, devices } from '@playwright/test';

/**
 * Smoke tests run against the production build (`vite preview`) so the cross-origin isolation
 * headers and worker bundling are exercised exactly as they ship.
 */
export default defineConfig({
  testDir: './tests/e2e',
  // Codec downloads plus AVIF encodes can take a while on a cold CI runner.
  timeout: 120_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
    // Request mocks (page.route) must stay in charge; pwa.spec.ts opts back in.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // WebKit is opt-in: run `npx playwright test --project=webkit` after `npx playwright install webkit`.
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grep: /@webkit/ },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
