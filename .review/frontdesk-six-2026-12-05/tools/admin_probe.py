import pathlib, sqlite3, urllib.request, urllib.parse, json

con = sqlite3.connect(r"C:\Users\Ahmed\Downloads\SalonPro_External\data\salon_pro.db")
con.row_factory = sqlite3.Row
rows = con.execute("select id, username, role, is_active from users").fetchall()
print("users:", [dict(r) for r in rows])
cols = [r[1] for r in con.execute("pragma table_info(users)")]
print("user cols:", cols)

root = pathlib.Path(__file__).resolve().parents[3]
env = {}
for line in (root / "backend" / ".env").read_text(encoding="utf-8", errors="ignore").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
data = urllib.parse.urlencode({"username": "admin", "password": env.get("FIRST_SUPERUSER_PASSWORD", "")}).encode()
req = urllib.request.Request("http://localhost:8000/api/v1/auth/login", data=data)
try:
    with urllib.request.urlopen(req, timeout=10) as r:
        print("status:", r.status)
except urllib.error.HTTPError as e:
    body = e.read().decode("utf-8", errors="replace")
    print("HTTP", e.code, body.encode("unicode_escape").decode())
