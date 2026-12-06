import os, pathlib, sqlite3, sys

root = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(root / "backend"))
env = {}
for line in (root / "backend" / ".env").read_text(encoding="utf-8", errors="ignore").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
password = env.get("FIRST_SUPERUSER_PASSWORD", "")

con = sqlite3.connect(r"C:\Users\Ahmed\Downloads\SalonPro_External\data\salon_pro.db")
row = con.execute("select hashed_password from users where username='admin'").fetchone()
print("hash prefix:", (row[0] or "")[:12], "len:", len(row[0] or ""))
try:
    from app.core.security import verify_password
    print("verify app.core.security:", verify_password(password, row[0]))
except Exception as e:
    print("verify import/call failed:", type(e).__name__, e)
    try:
        from argon2 import PasswordHasher
        from argon2.exceptions import VerifyMismatchError
        ph = PasswordHasher()
        try:
            ph.verify(row[0], password)
            print("argon2 verify: True")
        except VerifyMismatchError:
            print("argon2 verify: False (mismatch)")
    except Exception as e2:
        print("argon2 path failed:", e2)
