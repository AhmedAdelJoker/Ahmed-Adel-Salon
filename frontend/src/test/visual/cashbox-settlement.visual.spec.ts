import { test, expect } from '@playwright/test';
import { existsSync } from 'node:fs';

/**
 * Visual regression baselines for the drawer settlement page
 * (/owner/cashbox-settlement): day view, archive view, mobile sheet.
 *
 * Auth comes from global-setup's FINANCE storage state (e2e_accountant,
 * a settlement-capable role that is not MFA-gated). When no finance
 * account is seeded the suite skips cleanly instead of failing on the
 * role gate. Baselines are tied to the dev database state — regenerate
 * with `npm run playwright:visual -- --update-snapshots` after
 * intentional UI changes, and review the PNG diff before committing.
 */
const FINANCE_AUTH_STATE = 'test-results-auth/financial.json';
if (existsSync(FINANCE_AUTH_STATE)) {
  test.use({ storageState: FINANCE_AUTH_STATE });
}

function requireFinanceState() {
  test.skip(
    !existsSync(FINANCE_AUTH_STATE),
    'No finance auth state — seed e2e_accountant (backend/scripts/seed_e2e_users.py) ' +
      'or set E2E_FINANCE_USERNAME/E2E_FINANCE_PASSWORD.',
  );
}

test.describe('cashbox settlement visuals', () => {
  test.setTimeout(180000);

  test('day view (desktop)', async ({ page }) => {
    requireFinanceState();
    await page.goto('/owner/cashbox-settlement');
    test.skip(page.url().includes('/login'), 'Finance login bounced to /login.');
    await expect(page.getByText('تسوية الدرج').first()).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await expect(page).toHaveScreenshot('settlement-day-desktop.png', {
      fullPage: true,
      animations: 'disabled',
    });
  });

  test('archive view (desktop)', async ({ page }) => {
    requireFinanceState();
    await page.goto('/owner/cashbox-settlement?view=archive');
    test.skip(page.url().includes('/login'), 'Finance login bounced to /login.');
    await expect(page.getByText('تسوية الدرج').first()).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await expect(page).toHaveScreenshot('settlement-archive-desktop.png', {
      fullPage: true,
      animations: 'disabled',
    });
  });

  test('day view + details sheet (mobile)', async ({ page }) => {
    requireFinanceState();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/owner/cashbox-settlement');
    test.skip(page.url().includes('/login'), 'Finance login bounced to /login.');
    await expect(page.getByText('تسوية الدرج').first()).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await expect(page).toHaveScreenshot('settlement-day-mobile.png', {
      fullPage: true,
      animations: 'disabled',
    });

    const detailsButton = page.getByRole('button', { name: /عرض التفاصيل/ }).first();
    if (await detailsButton.isVisible().catch(() => false)) {
      await detailsButton.click();
      await page.waitForTimeout(800);
      await expect(page).toHaveScreenshot('settlement-mobile-sheet.png', {
        animations: 'disabled',
      });
    }
  });
});
