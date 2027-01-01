import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright visual-regression baselines (see src/test/visual).
 * Runs against the vite dev server (reused when already up) and compares
 * screenshots pixel-wise; regenerate after intentional UI changes with
 * `npm run playwright:visual -- --update-snapshots` and review the diff.
 */
export default defineConfig({
  globalSetup: './src/test/a11y/e2e/global-setup.ts',
  timeout: 180000,
  testDir: './src/test/visual',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['html', { outputFolder: 'playwright-report-visual' }],
    ['list'],
  ],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    animation: 'disabled',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run dev -- --port 5173 --host 127.0.0.1',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 180000,
  },
  expect: {
    timeout: 20000,
    toHaveScreenshot: {
      maxDiffPixels: 100,
    },
  },
});
