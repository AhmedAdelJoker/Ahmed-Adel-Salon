"""Model <-> migration index drift check for the daily-summary tables."""

import os
import sqlite3
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[3] / "backend"
REPO = BACKEND.parent
sys.path.insert(0, str(BACKEND))
os.chdir(BACKEND)

from stub_env import provision  # noqa: E402

SCRATCH = BACKEND / "scratch_drift.db"
if SCRATCH.exists():
    SCRATCH.unlink()

provision(
    {
        "DATABASE_URL": f"sqlite:///{SCRATCH.as_posix()}",
        "TESTING": "true",
        "SECRET_KEY": "review-only-secret-key-0123456789abcdef",
        "FIRST_SUPERUSER_PASSWORD": "ReviewOnly123",
        "ALLOWED_HOSTS": "localhost,127.0.0.1",
    },
    overwrite=True,
)

from sqlalchemy import create_engine, inspect  # noqa: E402

from app.db.base_class import Base  # noqa: E402
import app.db.base  # noqa: F401,E402

engine = create_engine(f"sqlite:///{SCRATCH.as_posix()}")
Base.metadata.create_all(engine)
insp = inspect(engine)

TABLES = ("invoices", "expenses", "pos_shifts")
fresh = {t: set(i["name"] for i in insp.get_indexes(t)) for t in TABLES}

backup = REPO / "backend" / "backups" / "salon_pro_pre_unique_ref_20261121_213909.db"
conn = sqlite3.connect(backup)
cur = conn.cursor()
live = {}
for t in TABLES:
    live[t] = set(
        r[0]
        for r in cur.execute(
            "select name from sqlite_master where type='index' and tbl_name=?", (t,)
        )
    )
conn.close()

print("=" * 78)
print("J) indexes present in the MIGRATED database but missing from the MODELS")
print("   (a fresh `create_all` database - what the test suite and a new")
print("    install get - therefore lacks them too)")
print("=" * 78)
for t in TABLES:
    missing = sorted(live[t] - fresh[t])
    extra = sorted(fresh[t] - live[t])
    print(f"\n  {t}")
    print(f"    live (migrated) : {sorted(live[t])}")
    print(f"    fresh (models)  : {sorted(fresh[t])}")
    print(f"    >> live-only (autogenerate would DROP them): {missing}")
    print(f"    >> model-only (autogenerate would CREATE them): {extra}")

engine.dispose()
if SCRATCH.exists():
    SCRATCH.unlink()
print("\nDONE")
