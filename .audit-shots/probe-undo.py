"""Probe: click the DOCK Undo button precisely and capture its confirm dialog."""
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(r"C:\Users\Ahmed\Downloads\Salon-Management-Pro")
OUT = ROOT / ".audit-shots" / "2026-12-26-finrules-polish"
env = {}
for line in (ROOT / "backend" / ".env").read_text(encoding="utf-8").splitlines():
    m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$", line.strip())
    if m:
        env[m.group(1)] = m.group(2).strip().strip('"').strip("'")

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ar")
    page = ctx.new_page()
    page.goto("http://localhost:5173/login", timeout=30000)
    page.wait_for_timeout(1500)
    page.fill("#login-username", env.get("FIRST_SUPERUSER", "admin"))
    page.fill("#login-password", env["FIRST_SUPERUSER_PASSWORD"])
    page.click('button[type="submit"]')
    page.wait_for_function("() => !location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(2000)

    page.goto("http://localhost:5173/owner/financial-rules?tab=rules", timeout=30000)
    page.wait_for_timeout(3500)

    # Make the draft dirty with a harmless toggle (draft-only, never saved).
    sw = page.locator("#fr-switch-requireSecondApproverForSensitiveRules")
    sw.first.click(timeout=5000)
    page.wait_for_timeout(700)

    # The dock Undo is the exact-name button inside the save button's parent.
    dock = page.locator("#dock-save-btn").locator("..")
    undo = dock.get_by_role("button", name="تراجع", exact=True).first
    print("dock Undo found:", undo.count() > 0)
    undo.click(timeout=5000)
    page.wait_for_timeout(1200)
    page.screenshot(path=str(OUT / "undo-dialog-after.png"))
    dlg = page.locator("[role='dialog']")
    visible = bool(dlg.count() and dlg.first.is_visible())
    print("undo confirm dialog visible:", visible)
    if visible:
        txt = dlg.first.inner_text()[:300].replace("\n", " | ")
        print("dialog text:", txt)
        dlg.get_by_role("button", name="إلغاء").first.click()
        page.wait_for_timeout(500)
        print("cancelled (draft untouched, context discarded on close)")
    browser.close()
