import importlib.util, pathlib, sys

root = pathlib.Path(__file__).resolve().parents[3] / "backend"
sys.path.insert(0, str(root))
spec = importlib.util.spec_from_file_location("mig", root / "scripts" / "migrate_sqlite_to_postgres.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
order = [t.name for t in mod.ordered_tables()]
for name in ("users", "employees", "activity_logs", "customers", "cashbox_accounts", "business_settings"):
    print(name, "->", order.index(name) if name in order else "MISSING")
print("total tables:", len(order))
print("first 15:", order[:15])
