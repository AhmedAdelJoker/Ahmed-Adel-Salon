import { test, expect, type Page } from '@playwright/test';

/**
 * POS end-to-end (Sprint 4 hardening): real sale, offline queue replay,
 * and shift close against the seeded E2E backend.
 *
 * Seeded catalogue (app/db/seed.py): product "جل شعر" (Hair Gel). The till
 * auto-opens in products mode, so the tile is on screen without mode
 * switching. Each test opens the shift only if needed, because the suite
 * shares one backend process (workers: 1).
 */

const E2E_API = 'http://127.0.0.1:18001/api/v1';

async function login(page: Page) {
  await page.goto('/login');
  const username = page.locator('input[autocomplete="username"]');
  await expect(username).toBeVisible({ timeout: 15000 });
  await username.fill('admin');
  await page.locator('input[autocomplete="current-password"]').fill('TestAdmin123');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.includes('login'), {
    timeout: 25000,
  });
}

async function openShiftIfNeeded(page: Page) {
  const shiftButton = page.getByRole('button', { name: /الوردية/ }).first();
  await expect(shiftButton).toBeVisible({ timeout: 30000 });
  if ((await shiftButton.innerText()).includes('نشطة')) return;

  await shiftButton.click();
  await page.locator('#opening-cash').fill('100');
  await page.getByRole('button', { name: /فتح الوردية/ }).click();
  // Close the dialog first: while it is open, the first /الوردية/ match is
  // the dialog's own close button, not the header shift button.
  await page.keyboard.press('Escape');
  await expect(shiftButton).toContainText('نشطة', { timeout: 20000 });
}

async function addSeededProduct(page: Page) {
  const tile = page.getByRole('button', { name: /جل شعر/ }).first();
  await expect(tile).toBeVisible({ timeout: 30000 });
  await tile.click();
}

async function fillGuestCustomer(page: Page, name: string) {
  await page.locator('#pos-customer-name').fill(name);
}

async function checkout(page: Page) {
  await page.locator('button[data-pos-checkout="true"]').click();
}

test('cashier completes a cash product sale', async ({ page }) => {
  test.setTimeout(120000);
  await login(page);
  await page.goto('/pos');
  await openShiftIfNeeded(page);

  await addSeededProduct(page);
  await fillGuestCustomer(page, 'أحمد محمد علي');
  await checkout(page);

  await expect(page.getByText('تم الدفع بنجاح')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: /العميل التالي/ }).click();
  await expect(page.getByText('تم الدفع بنجاح')).toBeHidden({ timeout: 15000 });
});

test('offline sale queues locally and replays on reconnect', async ({ page, context }) => {
  test.setTimeout(150000);
  await login(page);
  await page.goto('/pos');
  await openShiftIfNeeded(page);

  await addSeededProduct(page);
  await fillGuestCustomer(page, 'منى سامي حسن');

  await context.setOffline(true);
  await checkout(page);

  // The sale is parked in the user-scoped offline queue, not lost.
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('pos.offlineInvoiceQueue.v1');
          if (!raw) return 0;
          try {
            return (JSON.parse(raw) as unknown[]).length;
          } catch {
            return -1;
          }
        }),
      { timeout: 20000 },
    )
    .toBeGreaterThan(0);

  await context.setOffline(false);

  // Replay drains the queue without cashier action.
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('pos.offlineInvoiceQueue.v1');
          if (!raw) return 0;
          try {
            return (JSON.parse(raw) as unknown[]).length;
          } catch {
            return -1;
          }
        }),
      { timeout: 30000 },
    )
    .toBe(0);
});

test('shift closes against the server-computed expected cash', async ({ page }) => {
  test.setTimeout(150000);
  await login(page);
  await page.goto('/pos');
  await openShiftIfNeeded(page);

  await addSeededProduct(page);
  await fillGuestCustomer(page, 'كريم وليد سمير');
  await checkout(page);
  await expect(page.getByText('تم الدفع بنجاح')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: /العميل التالي/ }).click();

  const token =
    (await page.context().cookies()).find(
      (cookie) => cookie.name === 'salonpro_access',
    )?.value ?? '';
  const stats = await page.evaluate(async ({ apiBase, token }) => {
    const res = await fetch(`${apiBase}/pos-shifts/current/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.json();
  }, { apiBase: E2E_API, token });
  const expected = Number(stats?.stats?.expected_closing_cash ?? 0);
  expect(expected).toBeGreaterThan(0);

  await page.getByRole('button', { name: /الوردية/ }).first().click();
  await page.getByRole('button', { name: /إغلاق الوردية/ }).click();
  await page.locator('input[placeholder="0.00"]').fill(String(expected));
  await page.getByRole('button', { name: /إنهاء الوردية والطباعة/ }).click();

  // Poll: the click returns before the close POST commits.
  await expect
    .poll(
      async () => {
        const token =
          (await page.context().cookies()).find(
            (cookie) => cookie.name === 'salonpro_access',
          )?.value ?? '';
        return page.evaluate(async ({ apiBase, token }) => {
          const res = await fetch(`${apiBase}/pos-shifts/current`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const body = await res.json();
          return body === null;
        }, { apiBase: E2E_API, token });
      },
      { timeout: 20000 },
    )
    .toBe(true);
});
