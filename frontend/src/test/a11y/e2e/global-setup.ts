import { chromium, type FullConfig } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * One real login, shared by every project via storageState.
 *
 * Without this the POS spec ran unauthenticated: the router bounced
 * /pos to /login, the checkout/category selectors did not exist, and
 * axe scanned the login page while claiming to audit the POS. The
 * e2e_cashier user is a disposable dev-database account (created for
 * this fixture; override with E2E_USERNAME / E2E_PASSWORD).
 */
export const AUTH_STATE = 'test-results-auth/a11y.json';

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use?.baseURL ?? 'http://localhost:5173';
  const username = process.env.E2E_USERNAME ?? 'e2e_cashier';
  const password = process.env.E2E_PASSWORD ?? 'E2eCashier!2026';

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${baseURL}/login`);
    await page.getByRole('textbox', { name: /اسم المستخدم|username/i }).fill(username);
    await page.getByLabel(/كلمة المرور|password/i).first().fill(password);
    await page.getByRole('button', { name: /دخول|log in|sign in/i }).first().click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => undefined);
    mkdirSync(dirname(AUTH_STATE), { recursive: true });
    await page.context().storageState({ path: AUTH_STATE });
  } finally {
    await browser.close();
  }
}
