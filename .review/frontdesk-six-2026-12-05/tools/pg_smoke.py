import json, pathlib, urllib.parse, urllib.request

root = pathlib.Path(__file__).resolve().parents[3]
env = {}
for line in (root / "backend" / ".env").read_text(encoding="utf-8", errors="ignore").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")

BASE = "http://127.0.0.1:8019/api/v1"
data = urllib.parse.urlencode({"username": "admin", "password": env["FIRST_SUPERUSER_PASSWORD"]}).encode()
req = urllib.request.Request(BASE + "/auth/login", data=data)
with urllib.request.urlopen(req, timeout=15) as r:
    token = json.loads(r.read().decode())["access_token"]
print("login: 200")

def get(path):
    req = urllib.request.Request(BASE + path, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.status, json.loads(r.read().decode())

for path in ("/appointments?date_filter=today&limit=5", "/invoices?limit=5", "/customers?limit=5", "/pos-shifts/current"):
    try:
        status, body = get(path)
        n = len(body) if isinstance(body, list) else (len(body.get("items", [])) if isinstance(body, dict) else "?")
        print(f"GET {path} -> {status} items={n}")
    except urllib.error.HTTPError as e:
        print(f"GET {path} -> HTTP {e.code}: {e.read().decode()[:160]}")
