import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * E2E Accessibility Tests using Playwright + axe-core
 * Tests the unified appointments page at /appointments (list surface).
 * Auth comes from global-setup's storageState (e2e_cashier).
 */

test.describe('Appointments Page - Accessibility E2E', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/appointments');

    // Wait for the page header (toolbar/board mount below it).
    await page.waitForSelector('h1', { state: 'visible', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => undefined);

    // Ensure RTL direction
    await page.evaluate(() => {
      document.documentElement.dir = 'rtl';
      document.documentElement.lang = 'ar';
    });
  });

  test('Full page has no accessibility violations', async ({ page }) => {
    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2aa', 'wcag21aa', 'best-practice'])
      .analyze();

    expect(accessibilityScanResults.violations).toEqual([]);
  });

  test('Color contrast meets WCAG AA', async ({ page }) => {
    // Scope to the AA color-contrast rule on purpose: cat.color also pulls
    // in color-contrast-enhanced (AAA, 7:1), which the accent solid buttons
    // (white on accent-600, 6.28:1 at 12px) do not meet. The project target
    // is WCAG AA — the same scope as the full-page scan above — and AAA
    // would require darkening the brand accent app-wide.
    const accessibilityScanResults = await new AxeBuilder({ page })
      .withRules(['color-contrast'])
      .analyze();

    expect(accessibilityScanResults.violations).toEqual([]);
  });

  test('Keyboard navigation works correctly', async ({ page }) => {
    // `region` (best-practice landmark containment) rides along in
    // cat.keyboard but audits the shared app shell's landmark structure,
    // not this page's keyboard operability — it is tracked with the shell,
    // so it is excluded here rather than silently failing every page.
    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['cat.keyboard'])
      .disableRules(['region'])
      .analyze();

    expect(accessibilityScanResults.violations).toEqual([]);
  });

  test('Focus indicators are visible', async ({ page }) => {
    let indicated = false;
    for (let i = 0; i < 15 && !indicated; i++) {
      await page.keyboard.press('Tab');
      indicated = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return false;
        const cs = getComputedStyle(el);
        const hasOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
        return hasOutline || cs.boxShadow !== 'none';
      });
    }

    expect(indicated).toBeTruthy();
  });

  test('Dark mode has no accessibility violations', async ({ page }) => {
    // Same page, dark tokens. The theme is applied through data-theme plus
    // the `.dark` class (DESIGN.md §13), exactly what the toggle writes.
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      document.documentElement.classList.add('dark');
    });

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2aa', 'wcag21aa'])
      .analyze();
    expect(accessibilityScanResults.violations).toEqual([]);
  });
});
