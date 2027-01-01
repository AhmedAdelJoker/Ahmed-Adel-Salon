import { test, expect } from '@playwright/test';

/**
 * Financial reports smoke: login as seeded admin (superuser can open
 * finance pages), KPIs + compare/granularity controls render, and a
 * ?drill= deep link opens the server drilldown panel unaided.
 * Runs in CI via the e2e-smoke job (playwright.smoke.config.ts) — the
 * launcher seeds admin/TestAdmin123 into a throwaway DB, so no secrets
 * or pre-seeded users are required.
 */
async function loginAsAdmin(page: import('@playwright/test').Page) {
  await page.goto('/login');
  const username = page.locator('input[autocomplete="username"]');
  const password = page.locator('input[autocomplete="current-password"]');
  await expect(username).toBeVisible({ timeout: 15000 });
  await username.fill('admin');
  await password.fill('TestAdmin123');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.includes('login'), { timeout: 25000 });
}

test('financial reports KPIs and controls render', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/owner/financial');

  await expect(page.getByRole('heading', { name: /التقارير المالية/ })).toBeAttached();
  await expect(page.getByText(/صافي الإيراد قبل الضريبة/).first()).toBeVisible({ timeout: 30000 });

  const compareSelect = page.getByLabel(/المقارنة/);
  await expect(compareSelect).toBeVisible();
  await compareSelect.selectOption('none');
  await expect.poll(() => new URL(page.url()).searchParams.get('compare')).toBe('none');

  await page.getByRole('button', { name: 'شهري' }).click();
  await expect(page.getByRole('button', { name: 'شهري' })).toHaveAttribute('aria-pressed', 'true');
});

test('drilldown deep link opens the panel', async ({ page }) => {
  await loginAsAdmin(page);
  const today = new Date();
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  await page.goto(`/owner/financial?drill=day:${day}`);

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 30000 });
  await expect(dialog).toContainText(day);
});
