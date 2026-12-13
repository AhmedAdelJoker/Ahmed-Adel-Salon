import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Financial reports page (/owner/financial) — accessibility + interaction E2E.
 *
 * Auth comes from global-setup's storageState. The default fixture user
 * (e2e_cashier) CANNOT open this page (finance roles only), so run this
 * spec with a finance-capable dev account:
 *   E2E_USERNAME=<owner> E2E_PASSWORD=<pw> npm run playwright:a11y -- financial
 */
test.describe('Financial Reports Page - Accessibility E2E', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/owner/financial');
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
    test.skip(testInfo.project.name !== 'chromium', 'baseline captured for desktop chromium only');
    await page.evaluate(() => document.querySelector('main')?.scrollTo({ top: 0 }));
    await expect(page).toHaveScreenshot('financial-overview.png', { maxDiffPixels: 1200 });
  });
});
