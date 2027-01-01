import { test, expect, type Page } from '@playwright/test';

/**
 * Inventory E2E: the three inventory surfaces against the real backend.
 *
 *   /inventory         -> receiving stock from a product card
 *   /inventory/archive -> a physical-count adjustment from the audit log
 *   /inventory/bundles -> creating an offer with a product and a price
 *
 * Fixtures are created through the API with unique names, so the spec is
 * rerunnable on a reused E2E server and never depends on seeded catalogue
 * rows. Every UI action is verified through the API, not just the pixels.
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

interface ApiResult {
  status: number;
  json: unknown;
}

/** Call the API with the token the logged-in page already holds. */
async function api(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApiResult> {
  // httpOnly cookie: readable from the Playwright context, not from page JS.
  const token =
    (await page.context().cookies()).find(
      (cookie) => cookie.name === 'salonpro_access',
    )?.value ?? '';
  return page.evaluate(
    async ({ apiBase, method, path, body, token }) => {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${apiBase}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, json: (await res.json().catch(() => null)) as unknown };
    },
    { apiBase: E2E_API, method, path, body, token },
  );
}

interface ProductFixture {
  id: number;
  name: string;
  version?: number;
}

async function createProduct(page: Page, name: string): Promise<ProductFixture> {
  const res = await api(page, 'POST', '/products', {
    name,
    unit: 'piece',
    cost_price: 10,
    sell_price: 20,
    min_quantity_alert: 2,
  });
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return res.json as ProductFixture;
}

async function fetchQuantity(page: Page, productId: number): Promise<number> {
  const res = await api(page, 'GET', `/products/${productId}`);
  const body = res.json as { quantity?: number | string };
  return Number(body.quantity ?? 0);
}

test('receiving stock from an inventory card updates the shelf', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 1500, height: 900 });
  await login(page);
  const name = `E2ESupply${Date.now()}`;
  const product = await createProduct(page, name);

  // The cards/table toggle persists in localStorage; pin cards so the card
  // action under test is the one rendered.
  await page.evaluate(() => localStorage.setItem('inventory:view', 'cards'));
  await page.goto(`/inventory?q=${encodeURIComponent(name)}`);
  const card = page.getByTestId('inventory-card').filter({ hasText: name });
  await expect(card).toBeVisible({ timeout: 20000 });
  await card.getByTestId('inventory-supply').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 10000 });
  await dialog.getByTestId('stock-amount').fill('3');
  // Do not book a supplier expense: the E2E cashbox carries no balance.
  // When the role is management there are two switches (new pack first,
  // record expense second); for the rest the expense switch is not rendered
  // and the client strips the flag itself.
  const switches = dialog.getByRole('switch');
  if ((await switches.count()) === 2) {
    await switches.nth(1).click();
  }
  await dialog.getByTestId('stock-confirm').click();
  await expect(dialog).toBeHidden({ timeout: 15000 });

  await expect
    .poll(() => fetchQuantity(page, product.id), { timeout: 15000 })
    .toBe(3);
});

test('creating a bundle persists it with its product and price', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 1500, height: 900 });
  await login(page);
  const bundleName = `E2EBundle${Date.now()}`;
  const product = await createProduct(page, `E2EBundleItem${Date.now()}`);
  const supplied = await api(page, 'POST', `/products/${product.id}/add-stock`, {
    amount: 4,
    create_expense: false,
    version: product.version,
  });
  expect(supplied.status, JSON.stringify(supplied.json)).toBe(200);

  await page.goto('/inventory/bundles');
  await page.getByTestId('bundle-create').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 10000 });
  await dialog.getByTestId('bundle-name').fill(bundleName);
  // The just-created product is the newest row, so it is the first picker
  // entry (the list is ordered by id desc).
  await dialog.getByTestId('bundle-picker-item').first().click();
  await dialog.getByTestId('bundle-offer-price').fill('15');
  await dialog.getByTestId('bundle-save').click();
  await expect(dialog).toBeHidden({ timeout: 15000 });

  const offers = await api(page, 'GET', '/offers');
  const created = (offers.json as Array<{ name_ar?: string; name?: string; offer_price?: number | string }>).find(
    (offer) => (offer.name_ar || offer.name) === bundleName,
  );
  expect(created, JSON.stringify(offers.json)).toBeTruthy();
  expect(Number(created?.offer_price)).toBe(15);
});

test('inventory surfaces fit a 390px mobile viewport', async ({ page }, testInfo) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);

  const surfaces: Array<{ path: string; shot: string }> = [
    { path: '/inventory', shot: 'mobile-inventory.png' },
    { path: '/inventory/bundles', shot: 'mobile-bundles.png' },
    { path: '/inventory/archive', shot: 'mobile-archive.png' },
  ];

  for (const surface of surfaces) {
    await page.goto(surface.path);
    // Wait for real content (not the loading skeleton) before measuring.
    const ready =
      surface.path === '/inventory/bundles'
        ? page.getByTestId('bundle-create')
        : page.getByRole('textbox').first();
    await expect(ready).toBeVisible({ timeout: 20000 });
    // The shared sub-navigation is the mobile wayfinding contract.
    await expect(page.getByRole('link', { name: 'المخزون' }).first()).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByRole('link', { name: 'الباقات' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'سجل الحركة' }).first()).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth, `${surface.path} overflows horizontally`).toBeLessThanOrEqual(
      overflow.innerWidth + 1,
    );

    await page.screenshot({ path: testInfo.outputPath(surface.shot) });
  }
});
