"""Identify the exact 404 (and any >=400) responses on /owner/settings and /owner/users."""
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(r"C:\Users\Ahmed\Downloads\Salon-Management-Pro")
env = {}
for line in (ROOT / "backend" / ".env").read_text(encoding="utf-8").splitlines():
    m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$", line.strip())
    if m:
        env[m.group(1)] = m.group(2).strip().strip('"').strip("'")

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ar")
    page = ctx.new_page()
    bad = []
    page.on("response", lambda r: bad.append((r.status, r.request.method, r.url)) if r.status >= 400 else None)

    page.goto("http://localhost:5173/login", timeout=30000)
    page.wait_for_timeout(1500)
    page.fill("#login-username", env.get("FIRST_SUPERUSER", "admin"))
    page.fill("#login-password", env["FIRST_SUPERUSER_PASSWORD"])
    page.click('button[type="submit"]')
    page.wait_for_function("() => !location.pathname.startsWith('/login')", timeout=20000)
    page.wait_for_timeout(2000)

    for route in ("/owner/settings", "/owner/users"):
        bad.clear()
        page.goto("http://localhost:5173" + route, timeout=30000)
        page.wait_for_timeout(4000)
        print(f"\n=== {route}: {len(bad)} response(s) >= 400 ===")
        for status, method, url in bad:
            print(f"  {status} {method} {url[:180]}")

    browser.close()
