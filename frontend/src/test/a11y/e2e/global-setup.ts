import { chromium, type Browser, type FullConfig } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Real logins shared by every project via storageState.
 *
 * Without this the POS spec ran unauthenticated: the router bounced
 * /pos to /login, the checkout/category selectors did not exist, and
 * axe scanned the login page while claiming to audit the POS. The
 * e2e_cashier user is a disposable dev-database account (created for
 * this fixture; override with E2E_USERNAME / E2E_PASSWORD).
 *
 * The financial reports page is finance-role gated, so a cashier state
 * cannot open it. A second, best-effort login runs with finance
 * credentials (E2E_FINANCE_USERNAME / E2E_FINANCE_PASSWORD, falling
 * back to the seeded e2e_accountant disposable account — see
 * backend/scripts/seed_e2e_users.py). If that login is unavailable the
 * financial spec skips itself instead of failing the whole suite.
 */
export const AUTH_STATE = 'test-results-auth/a11y.json';
export const FINANCE_AUTH_STATE = 'test-results-auth/financial.json';
export const OWNER_AUTH_STATE = 'test-results-auth/owner.json';

async function tryLoginOnce(
  browser: Browser,
  baseURL: string,
  username: string,
  password: string,
  statePath: string,
): Promise<boolean> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    // Generous waits: on a loaded dev machine the preview + backend can
    // take far longer than Playwright's defaults to mount the login form.
    page.setDefaultTimeout(90000);
    await page.goto(`${baseURL}/login`);
    await page.getByRole('textbox', { name: /اسم المستخدم|username/i }).fill(username);
    await page.getByLabel(/كلمة المرور|password/i).first().fill(password);
    await page.getByRole('button', { name: /دخول|log in|sign in/i }).first().click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => undefined);
    mkdirSync(dirname(statePath), { recursive: true });
    await context.storageState({ path: statePath });
    return true;
  } catch {
    return false;
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function loginAndSave(
  browser: Browser,
  baseURL: string,
  username: string,
  password: string,
  statePath: string,
): Promise<boolean> {
  if (await tryLoginOnce(browser, baseURL, username, password, statePath)) return true;
  // The login endpoint rate-limits per IP (5/min by default); repeated
  // local suite runs exhaust the window and every attempt counts against
  // it. Wait out one window and try exactly once more.
  console.warn(`[a11y global-setup] login for "${username}" failed; waiting 65s for the rate-limit window, then one retry.`);
  await new Promise((resolve) => setTimeout(resolve, 65_000));
  return tryLoginOnce(browser, baseURL, username, password, statePath);
}

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use?.baseURL ?? 'http://localhost:5173';
  const username = process.env.E2E_USERNAME ?? 'e2e_cashier';
  const password = process.env.E2E_PASSWORD ?? 'E2eCashier!2026';
  const financeUsername = process.env.E2E_FINANCE_USERNAME ?? 'e2e_accountant';
  const financePassword = process.env.E2E_FINANCE_PASSWORD ?? 'E2eAccountant!2026';
  const ownerUsername = process.env.E2E_OWNER_USERNAME ?? 'e2e_owner';
  const ownerPassword = process.env.E2E_OWNER_PASSWORD ?? 'E2eOwner!2026';

  const browser = await chromium.launch();
  try {
    const cashierOk = await loginAndSave(browser, baseURL, username, password, AUTH_STATE);
    if (!cashierOk) {
      throw new Error(
        `a11y global-setup: login failed for "${username}". ` +
          'Seed the dev database (backend/scripts/seed_e2e_users.py) or set E2E_USERNAME/E2E_PASSWORD.',
      );
    }

    const financeOk = await loginAndSave(browser, baseURL, financeUsername, financePassword, FINANCE_AUTH_STATE);
    if (!financeOk) {
      console.warn(
        `[a11y global-setup] finance login unavailable ("${financeUsername}") — ` +
          'financial-a11y spec will skip. Seed it via backend/scripts/seed_e2e_users.py ' +
          'or set E2E_FINANCE_USERNAME/E2E_FINANCE_PASSWORD.',
      );
    }

    // /owner is owner/admin-gated, so neither the cashier nor the accountant
    // state can open it. Best-effort like the finance login: the owner spec
    // skips itself if e2e_owner has not been seeded.
    const ownerOk = await loginAndSave(browser, baseURL, ownerUsername, ownerPassword, OWNER_AUTH_STATE);
    if (!ownerOk) {
      console.warn(
        `[a11y global-setup] owner login unavailable ("${ownerUsername}") — ` +
          'owner a11y spec will skip. Seed it via backend/scripts/seed_e2e_users.py ' +
          'or set E2E_OWNER_USERNAME/E2E_OWNER_PASSWORD.',
      );
    }
  } finally {
    await browser.close();
  }
}
