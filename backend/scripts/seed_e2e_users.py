"""Seed the disposable E2E login accounts (idempotent).

Creates the throwaway users the Playwright suites log in with:

- ``e2e_cashier``    (cashier)    — a11y POS/appointments specs, smoke fallback
- ``e2e_accountant`` (accountant) — financial reports specs (finance-role gated)
- ``e2e_owner``      (owner)      — owner dashboard a11y spec (/owner is owner-only)

Passwords default to the values in ``frontend/src/test/a11y/e2e/global-setup.ts``
and can be overridden with ``E2E_CASHIER_PASSWORD`` / ``E2E_ACCOUNTANT_PASSWORD``
/ ``E2E_OWNER_PASSWORD``. The owner account is privileged and lands in the
mandatory-2FA grace window on first login; it is a throwaway dev/CI account and
must never exist in production.
Existing users keep their password and role unless ``--reset-passwords`` is
passed. DEV/CI ONLY — never run this against a production database: the
defaults are committed to the repo by design so CI needs no secrets.

Usage (from backend/):
    python scripts/seed_e2e_users.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app.db.base  # noqa: E402,F401  (registers every mapper User relates to)
from app.core.security import get_password_hash  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.models.user import User  # noqa: E402


E2E_USERS = (
    ("e2e_cashier", "cashier", "E2E Cashier", "E2E_CASHIER_PASSWORD", "E2eCashier!2026"),
    ("e2e_accountant", "accountant", "E2E Accountant", "E2E_ACCOUNTANT_PASSWORD", "E2eAccountant!2026"),
    ("e2e_owner", "owner", "E2E Owner", "E2E_OWNER_PASSWORD", "E2eOwner!2026"),
)


def seed_e2e_users(reset_passwords: bool = False) -> list[str]:
    db = SessionLocal()
    actions: list[str] = []
    try:
        for username, role, full_name, env_key, default_password in E2E_USERS:
            password = os.getenv(env_key, default_password)
            user = db.query(User).filter(User.username == username).first()
            if user is None:
                db.add(
                    User(
                        username=username,
                        hashed_password=get_password_hash(password),
                        full_name=full_name,
                        role=role,
                        is_active=True,
                    )
                )
                actions.append(f"created {username} ({role})")
            elif reset_passwords:
                user.hashed_password = get_password_hash(password)
                user.is_active = True
                actions.append(f"reset password for {username}")
            else:
                actions.append(f"exists  {username} ({role}) — password unchanged")
        db.commit()
        return actions
    finally:
        db.close()


if __name__ == "__main__":
    for line in seed_e2e_users(reset_passwords="--reset-passwords" in sys.argv):
        print(line)
