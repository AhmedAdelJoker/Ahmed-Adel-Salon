import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for accessibility E2E tests
 * Runs axe-core against built application
 */
export default defineConfig({
  globalSetup: './src/test/a11y/e2e/global-setup.ts',
  timeout: 120000,
  testDir: './src/test/a11y/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // Capped locally: six fully-parallel device projects starve each
  // other's page loads and turn axe runs into timeout flakes.
  workers: process.env.CI ? 1 : 2,
  reporter: [
    ['html', { outputFolder: 'playwright-report-a11y' }],
    ['json', { outputFile: 'test-results/a11y-results.json' }],
    ['junit', { outputFile: 'test-results/a11y-junit.xml' }],
  ],
  use: {
    baseURL: 'http://localhost:5173',
    storageState: 'test-results-auth/a11y.json',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
    // Mobile viewports
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 5'] },
    },
    {
      name: 'mobile-safari',
      use: { ...devices['iPhone 12'] },
    },
    // Tablet
    {
      name: 'tablet',
      use: { ...devices['iPad Pro'] },
    },
  ],
  webServer: {
    command: 'npm run preview -- --port 5173',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
  expect: {
    timeout: 15000,
    toHaveScreenshot: {
      maxDiffPixels: 100,
    },
  },
});