/**
 * Unified personal settings (Option B): /appearance is a redirect into the
 * appearance tab of /settings, the theme choice includes `system`, and the
 * settings search jumps to sections by label.
 *
 * Runs against the smoke stack (e2e_server on :18001 + preview on :5174),
 * signed in as the seeded superuser — same fixture as appearance.spec.ts.
 */

import { test, expect, type Page } from "@playwright/test";

const USERNAME = "admin";
const PASSWORD = "TestAdmin123";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[autocomplete="username"]').fill(USERNAME);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.includes("login"), {
    timeout: 60_000,
  });
  await page.waitForSelector("#main-content", { timeout: 60_000 });
}

async function storedTheme(page: Page): Promise<string> {
  // The session cookie is httpOnly: page JS cannot read it, but the Playwright
  // context can.
  const token =
    (await page.context().cookies()).find(
      (cookie) => cookie.name === "salonpro_access",
    )?.value ?? "";
  return page.evaluate(async (accessToken) => {
    const res = await fetch("http://127.0.0.1:18001/api/v1/preferences", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = (await res.json()) as { theme?: string };
    return data.theme ?? "";
  }, token);
}

test.describe("unified personal settings", () => {
  // WebKit cold-boot plus a freshly migrated database can exceed the
  // default 30s test budget on sign-in alone; the Chromium project
  // finishes in a third of that.
  test.setTimeout(120_000);
  test("/appearance redirects into the appearance tab", async ({ page }) => {
    await signIn(page);

    await page.goto("/appearance");
    await expect(page).toHaveURL(/\/settings\?tab=appearance/);

    // One rail, four tabs: the old standalone page must not reappear as a
    // second entry point.
    await expect(page.getByRole("tab")).toHaveCount(4);
    await expect(
      page.getByRole("radio", { name: /حسب النظام/ }),
    ).toBeVisible();
  });

  test("system theme persists and follows the OS without a reload", async ({
    page,
  }) => {
    await signIn(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/settings?tab=appearance");

    await page.getByRole("radio", { name: /حسب النظام/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => storedTheme(page)).toBe("system");

    // Flipping the OS scheme repaints in place: the preference stays
    // `system`, only the resolution changes.
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect.poll(() => storedTheme(page)).toBe("system");

    await page.getByRole("radio", { name: /^فاتح/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect.poll(() => storedTheme(page)).toBe("light");
  });

  test("settings search jumps to the theme section", async ({ page }) => {
    await signIn(page);
    await page.goto("/settings");

    await page
      .getByRole("combobox", { name: /ابحث في إعدادات الحساب/ })
      .fill("السمة");

    await page.getByRole("option", { name: /السمة/ }).click();

    await expect(page).toHaveURL(/tab=appearance/);
    await expect(
      page.getByRole("radio", { name: /حسب النظام/ }),
    ).toBeVisible();
  });
});
