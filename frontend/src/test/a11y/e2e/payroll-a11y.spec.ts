import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { existsSync } from 'node:fs';

/**
 * Payroll pages (/owner/payroll + /owner/payroll/archive) — accessibility
 * E2E. Auth comes from global-setup's FINANCE storage state (accountant
 * can open the finance-gated payroll routes). Without it the suite skips
 * cleanly instead of scanning a login bounce.
 */
const FINANCE_AUTH_STATE = 'test-results-auth/financial.json';
if (existsSync(FINANCE_AUTH_STATE)) {
  test.use({ storageState: FINANCE_AUTH_STATE });
}

async function expectAxeClean(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2aa', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(results.violations).toEqual([]);
}

test.describe('Payroll Page - Accessibility E2E', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(
      !existsSync(FINANCE_AUTH_STATE),
      'No finance auth state — seed e2e_accountant (backend/scripts/seed_e2e_users.py).',
    );
    await page.goto('/owner/payroll');
    test.skip(page.url().includes('/login'), 'Finance login bounced to /login.');
    await page.waitForSelector('h1', { state: 'attached', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => undefined);
  });

  test('renders payroll heading and density radiogroup', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /الرواتب/ }).first()).toBeAttached();
    // Density radiogroup mounts with the actions bar after period data loads.
    await expect.poll(() => page.getByRole('radiogroup').count()).toBeGreaterThan(0);
  });

  test('detail tabs follow the arrow-key pattern', async ({ page }) => {
    const staffTab = page.getByRole('tab', { name: /الكادر الحالي|Staff/ }).first();
    const advancesTab = page.getByRole('tab', { name: /السلف|Advances/ }).first();
    await staffTab.focus();
    // RTL app: the visually-next tab (advances, to the left) follows ArrowLeft.
    await page.keyboard.press('ArrowLeft');
    await expect(advancesTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toBeAttached();
  });

  test('payroll page has no accessibility violations', async ({ page }) => {
    await expectAxeClean(page);
  });

  test('color contrast meets WCAG AA on payroll', async ({ page }) => {
    const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(results.violations).toEqual([]);
  });
});

test.describe('Payroll Archive Page - Accessibility E2E', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(
      !existsSync(FINANCE_AUTH_STATE),
      'No finance auth state — seed e2e_accountant (backend/scripts/seed_e2e_users.py).',
    );
    await page.goto('/owner/payroll/archive');
    test.skip(page.url().includes('/login'), 'Finance login bounced to /login.');
    await page.waitForSelector('h1', { state: 'attached', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => undefined);
  });

  test('renders archive heading and filters', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /أرشيف الرواتب/ }).first()).toBeAttached();
    await expect(page.getByLabel(/بحث بالاسم|Search by name/i)).toBeVisible();
  });

  test('archive page has no accessibility violations', async ({ page }) => {
    await expectAxeClean(page);
  });

  test('color contrast meets WCAG AA on archive', async ({ page }) => {
    const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(results.violations).toEqual([]);
  });
});
