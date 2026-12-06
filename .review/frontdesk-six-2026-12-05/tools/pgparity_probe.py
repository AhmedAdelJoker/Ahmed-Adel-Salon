import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[3] / "backend"))
from sqlalchemy import create_engine, inspect
import app.db.base  # noqa
from app.db.base_class import Base

URL = "postgresql+psycopg2://postgres@127.0.0.1:55433/salon_chain_test"
eng = create_engine(URL)
insp = inspect(eng)
missing = {}
extra = {}
for name, table in Base.metadata.tables.items():
    if not insp.has_table(name):
        missing.setdefault("__TABLE__", []).append(name)
        continue
    db_cols = {c["name"] for c in insp.get_columns(name)}
    model_cols = {c.name for c in table.columns}
    miss = sorted(model_cols - db_cols)
    ext = sorted(db_cols - model_cols)
    if miss:
        missing[name] = miss
    if ext:
        extra[name] = ext
print("MISSING TABLES:", missing.get("__TABLE__", []))
print("\nMISSING COLUMNS (model has, PG replay lacks):")
for t, cols in missing.items():
    if t != "__TABLE__":
        print(f"  {t}: {cols}")
print("\nEXTRA COLUMNS (PG has, model lacks):")
for t, cols in extra.items():
    print(f"  {t}: {cols}")
print("\ntables with drift:", len([t for t in missing if t != '__TABLE__']) + len(extra))
