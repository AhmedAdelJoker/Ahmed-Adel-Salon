import sqlite3

con = sqlite3.connect(r"C:\Users\Ahmed\Downloads\SalonPro_External\data\salon_pro.db")
tables = [
    r[0]
    for r in con.execute(
        "select name from sqlite_master where type='table' and (name like '%login%' or name like '%lock%' or name like '%attempt%')"
    )
]
print("lock tables:", tables)
for t in tables:
    print(t, con.execute(f"select count(*) from {t}").fetchone())
    cols = [r[1] for r in con.execute(f"pragma table_info({t})")]
    print(" cols:", cols)
    for row in con.execute(f"select * from {t} limit 5"):
        print(" ", row)
