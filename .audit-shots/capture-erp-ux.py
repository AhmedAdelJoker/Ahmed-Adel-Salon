"""Capture cashier/owner screens of Salon Pro ERP for UX + design review.

- Logs in through the real UI with the admin account from backend/.env
  (password is read but never printed).
- Walks the route list, screenshots each at desktop viewport, and records
  console errors/warnings, page errors, and failed requests per screen.
- Second pass: dark theme on the key screens (localStorage theme=dark).
- Third pass: 375px mobile on /pos and /cashier (barber/mobile-adjacent use).
- Writes report.json next to the screenshots and prints a compact summary.

Run:  python .audit-shots/capture-erp-ux.py   (servers must be up on :8000/:5173)
"""
import json
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

ROOT = Path(r"C:\Users\Ahmed\Downloads\Salon-Management-Pro")
OUT = ROOT / ".audit-shots" / "2026-12-25-erp-ux"
OUT.mkdir(parents=True, exist_ok=True)
BASE = "http://localhost:5173"

# ---- credentials (never printed) -----------------------------------------
env = {}
for line in (ROOT / "backend" / ".env").read_text(encoding="utf-8").splitlines():
    m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$", line.strip())
    if m:
        env[m.group(1)] = m.group(2).strip().strip('"').strip("'")
USERNAME = env.get("FIRST_SUPERUSER", "admin")
PASSWORD = env.get("FIRST_SUPERUSER_PASSWORD", "")
if not PASSWORD:
    sys.exit("FATAL: FIRST_SUPERUSER_PASSWORD not found in backend/.env")

# ---- routes ---------------------------------------------------------------
DESKTOP_ROUTES = [
    ("/pos", "pos"),
    ("/cashier", "cashier-dashboard"),
    ("/appointments", "appointments"),
    ("/reception-board", "reception-board"),
    ("/owner", "owner-dashboard"),
    ("/owner/cashbox", "owner-cashbox"),
    ("/owner/financial", "owner-financial"),
    ("/owner/financial-rules", "owner-financial-rules"),
    ("/owner/reports", "owner-reports"),
    ("/owner/settings", "owner-settings"),
    ("/owner/users", "owner-users"),
    ("/owner/payroll", "owner-payroll"),
]
DARK_ROUTES = ["/pos", "/owner/cashbox", "/owner/financial-rules", "/owner/settings"]
MOBILE_ROUTES = [("/pos", "pos-mobile"), ("/cashier", "cashier-dashboard-mobile")]

report = {"login": {}, "screens": [], "dark": [], "mobile": [], "errors": []}


def settle(page, extra_ms=2500):
    """Wait for the SPA to render: networkidle best-effort, then fixed settle."""
    try:
        page.wait_for_load_state("networkidle", timeout=8000)
    except PWTimeout:
        pass  # dev-server websockets can keep the network busy; fixed wait covers it
    page.wait_for_timeout(extra_ms)


class ScreenLog:
    """Mutable current-list holder.

    Listeners are attached once per page and always push to `log.current`;
    capture() swaps the list between screens. Playwright Python has no
    remove_all_listeners, and re-attaching per screen would double-report.
    """

    def __init__(self):
        self.current = []


def attach_listeners(page, log):
    def on_console(msg):
        if msg.type in ("error", "warning"):
            log.current.append({"kind": f"console.{msg.type}", "text": msg.text[:400]})

    def on_pageerror(err):
        log.current.append({"kind": "pageerror", "text": str(err)[:400]})

    def on_reqfail(req):
        url = req.url
        if "localhost:5173/@vite" in url or "localhost:5173/node_modules" in url:
            return  # HMR/dev-chunk noise
        log.current.append({"kind": "requestfailed", "text": f"{req.method} {url[:160]} :: {req.failure}"})

    page.on("console", on_console)
    page.on("pageerror", on_pageerror)
    page.on("requestfailed", on_reqfail)


def capture(page, log, path, name, variant=""):
    entry = {"name": name, "route": path, "issues": []}
    try:
        log.current = []  # fresh bucket per screen; listeners push to log.current
        page.goto(BASE + path, timeout=30000)
        settle(page)
        entry["final_url"] = page.url
        shot = OUT / f"{name}{variant}.png"
        page.screenshot(path=str(shot))
        entry["screenshot"] = shot.name
        entry["issues"] = list(log.current)
    except Exception as exc:  # noqa: BLE001 - report, don't crash the walk
        entry["error"] = str(exc)[:300]
        report["errors"].append(f"{name}: {exc}")
    report["screens" if not variant else ("dark" if "dark" in variant else "mobile")].append(entry)
    print(f"  {'OK ' if 'error' not in entry else 'ERR'} {name}: {len(entry.get('issues', []))} issue(s)")
    return entry


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)

    # ---- login ------------------------------------------------------------
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ar")
    page = ctx.new_page()
    login_log = ScreenLog()
    attach_listeners(page, login_log)
    page.goto(BASE + "/login", timeout=30000)
    settle(page, 1500)
    page.fill("#login-username", USERNAME)
    page.fill("#login-password", PASSWORD)
    totp = page.locator("#login-totp")
    if totp.count() and totp.first.is_visible():
        report["errors"].append("TOTP field is visible - 2FA enforcement is ON; automated login blocked")
    page.click('button[type="submit"]')
    try:
        page.wait_for_function("() => !location.pathname.startsWith('/login')", timeout=20000)
        report["login"] = {"ok": True, "landed_on": page.url}
    except PWTimeout:
        report["login"] = {"ok": False, "landed_on": page.url}
        report["errors"].append(f"login did not leave /login (still at {page.url})")
    settle(page, 2000)
    page.screenshot(path=str(OUT / "after-login.png"))
    report["login"]["issues"] = list(login_log.current)
    print(f"login: {report['login'].get('ok')} -> {page.url}")

    # ---- desktop pass ------------------------------------------------------
    print("desktop pass:")
    for path, name in DESKTOP_ROUTES:
        capture(page, login_log, path, name)

    # ---- dark pass ---------------------------------------------------------
    print("dark pass:")
    ctx.add_init_script("try{localStorage.setItem('theme','dark')}catch(e){}")
    dark_page = ctx.new_page()
    dark_log = ScreenLog()
    attach_listeners(dark_page, dark_log)
    for path in DARK_ROUTES:
        name = path.strip("/").replace("/", "-")
        capture(dark_page, dark_log, path, name, variant="-dark")
    dark_page.close()

    # ---- mobile pass -------------------------------------------------------
    print("mobile pass:")
    mob_ctx = browser.new_context(
        viewport={"width": 375, "height": 812}, locale="ar",
        is_mobile=True, has_touch=True, device_scale_factor=2,
    )
    mob_page = mob_ctx.new_page()
    # carry the session over: same storage state as the desktop context
    mob_page.goto(BASE + "/login", timeout=30000)  # warms origin for storage read
    state = ctx.storage_state()
    mob_ctx.close()
    mob_ctx2 = browser.new_context(
        viewport={"width": 375, "height": 812}, locale="ar",
        is_mobile=True, has_touch=True, device_scale_factor=2,
        storage_state=state,
    )
    mob_page = mob_ctx2.new_page()
    mob_log = ScreenLog()
    attach_listeners(mob_page, mob_log)
    for path, name in MOBILE_ROUTES:
        capture(mob_page, mob_log, path, name, variant="-mobile")
    mob_ctx2.close()
    browser.close()

(OUT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

total_issues = sum(len(s.get("issues", [])) for s in report["screens"] + report["dark"] + report["mobile"])
print(f"\nDONE: {len(report['screens'])} desktop + {len(report['dark'])} dark + {len(report['mobile'])} mobile screenshots")
print(f"total console/network issues: {total_issues}")
print(f"report: {OUT / 'report.json'}")
