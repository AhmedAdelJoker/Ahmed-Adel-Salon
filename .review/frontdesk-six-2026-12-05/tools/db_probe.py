import sqlite3

con = sqlite3.connect(r"C:\Users\Ahmed\Downloads\SalonPro_External\data\salon_pro.db")
print("version:", con.execute("select * from alembic_version").fetchall())
for t in ("appointments", "pos_shifts", "walk_in_queue"):
    row = con.execute(
        "select sql from sqlite_master where tbl_name=? and type='table'", (t,)
    ).fetchone()
    sql = row[0] if row else ""
    print(t, "has CHECK:", "CHECK" in (sql or ""))
print("walk_in_counters:", bool(con.execute("select name from sqlite_master where name='walk_in_counters'").fetchall()))
print("uq phone_norm:", bool(con.execute("select name from sqlite_master where name='uq_customers_phone_norm_active'").fetchall()))
print("phone_norm active populated:", con.execute("select count(*) from customers where not is_deleted and phone_norm is not null").fetchone(), "active total:", con.execute("select count(*) from customers where not is_deleted").fetchone())
print("statuses:", con.execute("select status,count(*) from appointments group by status").fetchall())
print("fk_check:", con.execute("pragma foreign_key_check").fetchall()[:3])
print("integrity:", con.execute("pragma integrity_check").fetchone())
print("approver col:", any(r[1] == "approver_user_id" for r in con.execute("pragma table_info(invoices)")))
print("updated_at customers:", any(r[1] == "updated_at" for r in con.execute("pragma table_info(customers)")))
print("idx count:", con.execute("select count(*) from sqlite_master where type='index'").fetchone())
row = con.execute("select sql from sqlite_master where tbl_name='service_sessions' and type='table'").fetchone()
print("ck_service_sessions_status present:", "ck_service_sessions_status" in (row[0] if row else ""))
