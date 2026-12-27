"""Before/after screenshots for the FinancialRules impeccable polish pass.

- Overview + rules tab as-is.
- Makes ONE sensitive draft change (taxRate), fills dock gate fields, and
  opens the sensitive-save review dialog WITHOUT confirming (cancel only).
  If the approver gate fields are absent (second approver not required),
  it does NOT click Save at all -- that would persist the draft to the DB.
- Clicks Undo and screenshots whatever happens (before: silent discard;
  after: confirm dialog).
Console errors are collected and printed.
"""
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

ROOT = Path(r"C:\Users\Ahmed\Downloads\Salon-Management-Pro")
OUT = ROOT / ".audit-shots" / "2026-12-26-finrules-polish"
OUT.mkdir(parents=True, exist_ok=True)
BASE = "http://localhost:5173"
TAG = sys.argv[1] if len(sys.argv) > 1 else "before"

env = {}
for line in (ROOT / "backend" / ".env").read_text(encoding="utf-8").splitlines():
    m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$", line.strip())
    if m:
        env[m.group(1)] = m.group(2).strip().strip('"').strip("'")

issues = []

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ar")
    page = ctx.new_page()
    page.on("console", lambda m: issues.append(f"console.{m.type}: {m.text[:250]}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: issues.append(f"pageerror: {str(e)[:250]}"))

    page.goto(BASE + "/login", timeout=30000)
    page.wait_for_timeout(1500)
    page.fill("#login-username", env.get("FIRST_SUPERUSER", "admin"))
    page.fill("#login-password", env["FIRST_SUPERUSER_PASSWORD"])
    page.click('button[type="submit"]')
    page.wait_for_function("() => !location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(2000)

    page.goto(BASE + "/owner/financial-rules", timeout=30000)
    page.wait_for_timeout(3500)
    page.screenshot(path=str(OUT / f"overview-{TAG}.png"))
    print(f"overview-{TAG}.png -> {page.url}")

    page.goto(BASE + "/owner/financial-rules?tab=rules", timeout=30000)
    page.wait_for_timeout(3500)
    page.screenshot(path=str(OUT / f"rules-{TAG}.png"))
    print(f"rules-{TAG}.png -> {page.url}")

    # --- one sensitive draft change (never saved) ---
    # Turn the second-approver rule ON in the draft so the gate fields and
    # the review dialog appear. Draft-only: the browser context is disposed
    # at the end, so nothing reaches the server (we cancel, never confirm).
    sw = page.locator("#fr-switch-requireSecondApproverForSensitiveRules")
    if sw.count():
        try:
            sw.first.click(timeout=3000)
            page.wait_for_timeout(600)
            print("second-approver switch toggled ON (draft)")
        except Exception as exc:  # noqa: BLE001
            print(f"switch click failed: {exc}")
    else:
        print("NOTE: second-approver switch not found on rules tab")
    tax = page.locator("#fr-num-taxRate")
    if tax.count() == 0:
        print("ABORT: #fr-num-taxRate not found (rules tab layout changed?)")
        browser.close()
        sys.exit(1)
    current = (tax.first.input_value() or "").strip()
    new_value = "15" if current != "15" else "14"
    tax.first.fill(new_value)
    page.wait_for_timeout(600)
    print(f"taxRate draft: {current!r} -> {new_value!r}")

    approver_user = page.locator("#dock-approver-username")
    if approver_user.count() == 0:
        print("NOTE: approver gate fields absent (secondApproverRequired=false) -- Save NOT clicked.")
        page.screenshot(path=str(OUT / f"dock-no-gate-{TAG}.png"))
    else:
        page.fill("#dock-change-reason", "مراجعة بصرية — لا تحفظ")
        approver_user.first.fill("admin")
        page.fill("#dock-approver-password", "not-confirmed-test")
        page.click("#dock-save-btn")
        try:
            page.wait_for_selector("[role='dialog']", state="visible", timeout=6000)
            page.wait_for_timeout(800)
            page.screenshot(path=str(OUT / f"sensitive-dialog-{TAG}.png"))
            print(f"sensitive-dialog-{TAG}.png captured")
            # Cancel only -- never confirm.
            cancel = page.locator("[role='dialog']").get_by_role("button", name="إلغاء").first
            if cancel.count():
                cancel.click()
                page.wait_for_timeout(600)
        except PWTimeout:
            print("WARNING: sensitive dialog did not appear")
            page.screenshot(path=str(OUT / f"sensitive-dialog-{TAG}-missing.png"))

    page.screenshot(path=str(OUT / f"dock-dirty-{TAG}.png"))
    print(f"dock-dirty-{TAG}.png captured")

    # --- Undo behaviour ---
    undo = page.get_by_role("button", name="تراجع").first
    if undo.count():
        undo.click()
        page.wait_for_timeout(1000)
        page.screenshot(path=str(OUT / f"after-undo-click-{TAG}.png"))
        dlg = page.locator("[role='dialog']")
        print(f"after-undo-click-{TAG}.png captured; dialog visible: {bool(dlg.count() and dlg.first.is_visible())}")
    else:
        print("Undo button button not found by text تراجع (layout changed?)")

    browser.close()

print(f"\nconsole issues: {len(issues)}")
for i in issues[:10]:
    print(" -", i)
print(f"screenshots in: {OUT}")
