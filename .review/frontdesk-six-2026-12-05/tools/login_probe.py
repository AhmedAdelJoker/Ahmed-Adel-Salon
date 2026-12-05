import pathlib, urllib.request, urllib.parse, json

root = pathlib.Path(__file__).resolve().parents[3]
env = {}
for line in (root / "backend" / ".env").read_text(encoding="utf-8", errors="ignore").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")

user = env.get("FIRST_SUPERUSER", "admin")
pw = env.get("FIRST_SUPERUSER_PASSWORD", "")
print("user:", user, "pw len:", len(pw))
data = urllib.parse.urlencode({"username": user, "password": pw}).encode()
req = urllib.request.Request("http://localhost:8000/api/v1/auth/login", data=data)
try:
    with urllib.request.urlopen(req, timeout=10) as r:
        body = json.loads(r.read().decode())
        print("status:", r.status, "keys:", list(body.keys()))
except urllib.error.HTTPError as e:
    print("HTTPError:", e.code, e.read().decode()[:300])
except Exception as e:
    print("ERR:", e)
