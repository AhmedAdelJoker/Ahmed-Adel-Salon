import json

r = json.load(open(r".audit-shots\2026-12-25-erp-ux\report.json", encoding="utf-8"))
print("LOGIN ok:", r["login"].get("ok"), "->", r["login"].get("landed_on"))
print("LOGIN issues:", len(r["login"].get("issues", [])))
for i in r["login"].get("issues", [])[:6]:
    print("  -", i["kind"], "|", i["text"][:130])
print()
for group in ("screens", "dark", "mobile"):
    for s in r[group]:
        if s.get("issues"):
            print(f"{s['name']} ({s['route']}):")
            for i in s["issues"]:
                print("  -", i["kind"], "|", i["text"][:250])
print()
print("screens captured:", len(r["screens"]), "| dark:", len(r["dark"]), "| mobile:", len(r["mobile"]))
