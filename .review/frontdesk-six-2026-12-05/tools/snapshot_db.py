import sqlite3, pathlib

src_path = r"C:\Users\Ahmed\Downloads\SalonPro_External\data\salon_pro.db"
dst_path = pathlib.Path(r"C:\Users\Ahmed\AppData\Local\Temp\opencode\snap-copy-test.db")
src = sqlite3.connect(src_path)
dst = sqlite3.connect(str(dst_path))
with dst:
    src.backup(dst)
print("snapshot:", dst_path, dst.execute("select count(*) from customers").fetchone())
