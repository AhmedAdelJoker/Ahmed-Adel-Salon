import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { existsSync } from 'node:fs';

/**
 * Financial reports page (/owner/financial) — accessibility + interaction E2E.
 *
 * Auth comes from global-setup's FINANCE storage state (e2e_accountant
 * by default, or E2E_FINANCE_USERNAME/E2E_FINANCE_PASSWORD). When no
 * finance-capable account is available the whole suite skips cleanly
 * instead of failing on the role gate. The CI-gated equivalent lives in
 * src/test/e2e/financial.spec.ts (smoke suite, seeded superuser).
 */
const FINANCE_AUTH_STATE = 'test-results-auth/financial.json';
if (existsSync(FINANCE_AUTH_STATE)) {
  test.use({ storageState: FINANCE_AUTH_STATE });
}

test.describe('Financial Reports Page - Accessibility E2E', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(
      !existsSync(FINANCE_AUTH_STATE),
      'No finance auth state — seed e2e_accountant (backend/scripts/seed_e2e_users.py) ' +
        'or set E2E_FINANCE_USERNAME/E2E_FINANCE_PASSWORD.',
    );
    await page.goto('/owner/financial');
    test.skip(
      page.url().includes('/login'),
      'Finance login bounced to /login — check E2E_FINANCE_* credentials.',
    );
    // h1 lives in the app header and is visually collapsed at some
    // device widths — attached is the reliable "page mounted" signal.
    await page.waitForSelector('h1', { state: 'attached', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => undefined);
  });

  test('renders KPIs and controls', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /التقارير المالية/ })).toBeAttached();
    await expect(page.getByText(/صافي الإيراد قبل الضريبة/).first()).toBeVisible();
    await expect(page.getByLabel(/المقارنة/)).toBeVisible();
  });

  test('Full page has no accessibility violations', async ({ page }) => {
    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2aa', 'wcag21aa', 'best-practice'])
      .analyze();

    expect(accessibilityScanResults.violations).toEqual([]);
  });

  test('Color contrast meets WCAG AA', async ({ page }) => {
    const accessibilityScanResults = await new AxeBuilder({ page })
      .withRules(['color-contrast'])
      .analyze();

    expect(accessibilityScanResults.violations).toEqual([]);
  });

  test('comparison basis switch updates the URL', async ({ page }) => {
    const select = page.getByLabel(/المقارنة/);
    await select.selectOption('none');
    await expect.poll(() => new URL(page.url()).searchParams.get('compare')).toBe('none');
    await select.selectOption('lastYear');
    await expect.poll(() => new URL(page.url()).searchParams.get('compare')).toBe('lastYear');
  });

  test('monthly granularity switch is pressed', async ({ page }) => {
    await page.getByRole('button', { name: 'شهري' }).click();
    await expect(page.getByRole('button', { name: 'شهري' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('visual baseline (desktop chromium)', async ({ page }, testInfo) => {
    // Baseline captured on win32; font rendering differs across platforms,
    // so the pixel comparison only gates on the capture platform.
    test.skip(testInfo.project.name !== 'chromium' || process.platform !== 'win32', 'baseline captured for desktop chromium on win32 only');
    await page.evaluate(() => document.querySelector('main')?.scrollTo({ top: 0 }));
    // The app header carries a live clock + cashbox totals that legitimately
    // change between runs; mask it and allow digit-level drift elsewhere.
    await expect(page).toHaveScreenshot('financial-overview.png', {
      maxDiffPixels: 9000,
      mask: [page.locator('header').first()],
    });
  });
});
