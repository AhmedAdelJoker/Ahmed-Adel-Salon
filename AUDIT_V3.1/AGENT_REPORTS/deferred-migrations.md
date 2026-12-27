# الترحيلات المؤجلة الثلاثة — INV-12 · POS-16 · APPR-10

| الحقل | القيمة |
|---|---|
| التاريخ | 2026-12-21 |
| النطاق | ثلاث مراجعات Alembic متسلسلة بعد `hidesal20261` + تحديثات الموديلين المطلوبين |
| المراجع | `AUDIT_V3.1/AGENT_REPORTS/invoices-low-medium.md` (INV-12)، `pos-low-remaining.md` (POS-16)، `approvals-low-medium.md` (APPR-10) |
| القيود | لا git، لا تثبيت حزم، لا dev servers، لم يُلمس `.env` ولا `salon_pro.db` الأصلية ولا عنقود 5432 |

## السلسلة

```
hidesal20261 (قبل) -> invadj20261 -> paychk20261 -> apponly20261 (head)
```

| البند | Revision ID | الملف | down_revision |
|---|---|---|---|
| INV-12 | `invadj20261` | `backend/alembic/versions/invadj20261_pending_adjustment_unique.py` | `hidesal20261` |
| POS-16 | `paychk20261` | `backend/alembic/versions/paychk20261_invoice_payments_check.py` | `invadj20261` |
| APPR-10 | `apponly20261` | `backend/alembic/versions/apponly20261_approval_events_append_only.py` | `paychk20261` |

تعديلات الموديلات (فقط): `backend/app/models/invoice_adjustment_request.py` و`backend/app/models/invoice_payment.py`. لا trigger في `approval_event.py`.

---

## 1) INV-12 — طلب تعديل واحد معلّق لكل فاتورة (`invadj20261`)

**upgrade()**
1. إن لم يوجد جدول `invoice_adjustment_requests` (قاعدة قديمة مختومة قبل إنشائه) يتخطى مثل `hidesal20261`.
2. يفحص التكرارات القائمة:
   `SELECT invoice_id, COUNT(*) FROM invoice_adjustment_requests WHERE status = 'pending' GROUP BY invoice_id HAVING COUNT(*) > 1`.
3. إن وُجد أي تكرار: `RuntimeError` برسالة `INV-12: refusing to create ...` تتضمن استعلام الفحص وSQL الإصلاح اليدوي، **ولا يغيّر حالة أي طلب**.
4. إن لم يوجد الفهرس: `op.create_index("uq_invoice_adjustment_pending", ..., unique=True, sqlite_where=text("status = 'pending'"), postgresql_where=text("status = 'pending'"))`.

**downgrade():** يحذف الفهرس إن وُجد فقط.

**الموديل:** `Index("uq_invoice_adjustment_pending", "invoice_id", unique=True, sqlite_where=..., postgresql_where=...)` في `__table_args__`، مطابق للترحيل. الاسم `uq_` كما اقترح التقرير؛ `env.py` يستثني فهارس `uq_*` من مقارنة autogenerate فالفهرس لا يظهر كـ drift من أي جهة.

**التكرارات في بيانات التطوير:** لا يوجد أي تكرار (فحص نسخة `salon_pro.db`: صفر صفوف). اختُبر مسار الإجهاض صناعيًا بإدراج طلبين معلّقين لنفس الفاتورة: فشل `alembic upgrade head` برسالة INV-12 وبقيت `alembic_version` على `hidesal20261` (لم يُطبّق أي شيء)، ثم حُذفت النسخة.

**SQL الإصلاح اليدوي (عند وجود تكرار):**
```sql
-- الفحص:
SELECT id, invoice_id, request_type, status, created_at, requested_by_user_id
FROM invoice_adjustment_requests WHERE status = 'pending' ORDER BY invoice_id, id;
-- بعد قرار بشري (بنسخة احتياطية) رفض الزائد:
UPDATE invoice_adjustment_requests
SET status = 'rejected', reviewed_at = CURRENT_TIMESTAMP,
    decision_note = 'resolved manually before uq_invoice_adjustment_pending'
WHERE invoice_id = <invoice_id> AND status = 'pending' AND id <> <kept_id>;
-- ثم: alembic upgrade head
```

**SQLite:** طُبّق الفهرس على نسخة التطوير؛ إدراج طلب معلّق ثانٍ لنفس الفاتورة رُفض بـ `UNIQUE constraint failed` (صف بحالة `rejected` لنفس الفاتورة مرّ)، والـ downgrade حذفه، وإعادة الـ upgrade أعادته.

**Postgres:** طُبّق ضمن السلسلة الكاملة (`tests/test_postgres_migration_chain.py` نجح)، و`pg_indexes` يعيد:
`CREATE UNIQUE INDEX uq_invoice_adjustment_pending ON public.invoice_adjustment_requests USING btree (invoice_id) WHERE ((status)::text = 'pending'::text)`.

**ملاحظة:** مع الفهرس، خاسر سباق الإدراج على SQLite قد يحصل على 500 بدل 409 لأن الـ endpoint لا يلتقط `IntegrityError`؛ القيد يمنع الطلب المزدوج بأمان، وتحويل الخطأ إلى 409 تحسين لاحق خارج نطاق هذه المهمة (لا يعدّل كود التطبيق).

---

## 2) POS-16 — `invoice_payments` (`paychk20261`)

**upgrade()**
1. يتخطى إن لم يوجد الجدول.
2. يفحص وجود `ck_invoice_payments_amount_non_negative` (بالاسم أو بنص `amount >= 0`) و`ondelete` للـ FK على `shift_id` عبر inspector.
3. إن كان القيد مفقودًا: فحص `SELECT COUNT(*) FROM invoice_payments WHERE amount < 0` → عند وجود أي صف سالب `RuntimeError` برسالة POS-16 (بلا تصفير أو تعديل أي صف).
4. إن كان أحدهما ناقصًا: `op.batch_alter_table("invoice_payments", recreate="always" على SQLite و"auto" على Postgres, naming_convention={"fk": ...})`:
   - `create_check_constraint(ck_invoice_payments_amount_non_negative, "amount >= 0")` عند الحاجة،
   - `drop_constraint` للـ FK القائم (بالاسم المنعكس أو الاسم الاصطلاحي) ثم `create_foreign_key(fk_invoice_payments_shift_id_pos_shifts, pos_shifts, [shift_id], [id], ondelete="SET NULL")`.

**downgrade():** إعادة بناء/ALTER عكسي: إسقاط الـ CHECK، وإسقاط FK الـ SET NULL وإعادة إنشائه بلا `ondelete` (NO ACTION). الأسماء تبقى ثابتة، الدلالات تعود لما قبل الترحيل.

**الموديل:** `CheckConstraint("amount >= 0", name="ck_invoice_payments_amount_non_negative")`، و`ForeignKey("pos_shifts.id", name="fk_invoice_payments_shift_id_pos_shifts", ondelete="SET NULL")`. الحارسان يطابقان الترحيل.

**البيانات:** 36 صف دفع في نسخة التطوير، صفر صفوف سالبة. اختُبر مسار الإجهاض بإدراج دفع `-12.5`: فشل الترحيل برسالة POS-16 وبقيت القاعدة على `invadj20261` (المراجعة السابقة نجحت في معاملتها الخاصة)، ثم حُذفت النسخة.

**SQL الإصلاح اليدوي (عند وجود صفوف سالبة):**
```sql
SELECT id, invoice_id, shift_id, amount, payment_method FROM invoice_payments WHERE amount < 0;
-- تصحيح كل صف يدويًا (بعكس العملية من التطبيق أو إصلاح الاستيراد) بعد نسخة احتياطية
-- ثم: alembic upgrade head
```

**SQLite (إعادة بناء الجدول):** بعد الـ upgrade حُفظت الفهارس الخمسة كلها (`ix_invoice_payments_id`، `invoice_id`، `shift_id`، `shift_received`، `invoice_received`) والـ FKs الثلاثة، مع:
- `CONSTRAINT ck_invoice_payments_amount_non_negative CHECK (amount >= 0)` — إدراج `-1` رُفض، و`7` مرّ.
- `CONSTRAINT fk_invoice_payments_shift_id_pos_shifts FOREIGN KEY(shift_id) REFERENCES pos_shifts (id) ON DELETE SET NULL` — حذف وردية مرتبطة أعاد `shift_id` إلى `NULL`.
- بعد الـ downgrade: لا CHECK، والـ FK عاد `NO ACTION`، والفهارس الخمسة باقية. إعادة الـ upgrade نجحت مرة أخرى.

**Postgres:** داخل السلسلة الكاملة ظهر القيدان:
`ck_invoice_payments_amount_non_negative :: CHECK ((amount >= (0)::numeric))` و
`fk_invoice_payments_shift_id_pos_shifts :: FOREIGN KEY (shift_id) REFERENCES pos_shifts(id) ON DELETE SET NULL`.
اختبار سلوكي مباشر على العنقود المؤقت: إدراج `-1` رُفض بالقيد، وإدراج `7` نجح، وحذف الوردية جعل `shift_id = NULL`. كما نجح `downgrade hidesal20261` ثم `upgrade head` على Postgres أيضًا.

---

## 3) APPR-10 — append-only على `approval_events` (`apponly20261`)

**upgrade()**
- Postgres: `CREATE OR REPLACE FUNCTION approval_events_reject_mutation()` (plpgsql، `RAISE EXCEPTION ... USING ERRCODE = 'insufficient_privilege'`) ثم `DROP TRIGGER IF EXISTS` و`CREATE TRIGGER trg_approval_events_append_only BEFORE UPDATE OR DELETE ON approval_events FOR EACH ROW EXECUTE FUNCTION ...`.
- SQLite: `DROP TRIGGER IF EXISTS` + `CREATE TRIGGER trg_approval_events_no_update BEFORE UPDATE ... RAISE(ABORT, 'approval_events is append-only')` ومثله `trg_approval_events_no_delete` للـ DELETE (كل عبارة في `op.execute` منفصل).
- أي dialect آخر: `RuntimeError` صريح بدل المتابعة الصامتة بلا حارس.

**downgrade():** Postgres: حذف الـ trigger ثم الدالة إن وُجدت. SQLite: حذف الـ triggerين.

**لا trigger في الموديل:** `create_all` (الاختبارات وقواعد التطوير الجديدة) يبقى بلا triggers كي يعمل تنظيف الجداول بين الاختبارات، وحارس الـ ORM الحالي هو الجزء التابع للموديل.

**الصلاحيات:** لم تُطبَّق `REVOKE/GRANT` لأن اسم دور التطبيق خاص بكل تنصيب، والـ trigger هو الحارس المحمول؛ TRUNCATE لا يلتقطه trigger صفّي على أي المحركين ويبقى شأن صلاحيات موثّقًا هنا.

**SQLite:** `UPDATE` و`DELETE` على صف حدث رُفضا بـ `approval_events is append-only` وبقي الصف. بعد الـ downgrade اختفت الـ triggers، وإعادة الـ upgrade أعادتها.

**Postgres:** بعد السلسلة الكاملة:
```
INSERT approval_events ... -> id=1
UPDATE approval_events SET note='rewritten' -> ERROR: approval_events is append-only (attempted UPDATE on id 1)
DELETE FROM approval_events              -> ERROR: approval_events is append-only (attempted DELETE on id 1)
SELECT count(*) -> 1 (الصف باقٍ)
```
وحذف الـ downgrade للـ trigger/الدالة ثم إعادة الـ upgrade نجحا.

---

## التحقق المنفَّذ

| الخطوة | الأمر | النتيجة |
|---|---|---|
| SQLite round-trip | نسخة من `salon_pro.db` إلى temp، `DATABASE_URL` في البيئة، `upgrade head` → `downgrade hidesal20261` → `upgrade head` | ✅ كل المراحل نجحت، `current = apponly20261 (head)`، ثم حُذفت النسخة |
| SQLite من قاعدة فارغة | `alembic upgrade head` على ملف جديد | ✅ السلسلة الكاملة (159+ مراجعة) تنتهي على `apponly20261` |
| SQLite drift | `alembic check` على النسخة بعد الـ upgrade | ✅ `No new upgrade operations detected` |
| Postgres | عنقود مؤقت (initdb trust، منفذ 55432) + `TEST_POSTGRES_URL` + `pytest tests/test_postgres_migration_chain.py` | ✅ **11 passed** — إعادة السلسلة كاملة، مطابقة الموديلات، الرأس، التكرارية، فهارس trigram، وقيد BOOLEAN |
| pytest مستهدف | `test_invoice_adjustment_guards`، `test_approval_sla`، `test_approvals_summary`، `test_pos_low_remaining`، `test_invoices`، `test_shift_lifecycle`، `test_shift_cash_refunds` | ✅ **49 passed** |
| pytest أوسع (جولة سابقة على نفس التعديلات) | حزم الفواتير/الورديات/الموافقات/الدفع | ✅ 114 + 96 passed |

العنقود المؤقت أُوقف وحُذف (`pg_ctl stop -m fast` + حذف المجلد)، وعنقود 5432 لم يُلمس.

## تكييف الاختبارات (ثلاثة ملفات)

الفهرس الفريد الجزئي صار مطبقًا في مخطط الاختبارات (conftest يبني من الموديلات)، فحالات كانت تُنشئ طلبين معلّقين لنفس الفاتورة أصبحت مستحيلة — كُيّفت مع الحفاظ على نية كل اختبار:

| الملف/الاختبار | التعديل |
|---|---|
| `tests/test_invoice_adjustment_guards.py::test_second_partial_return_is_capped_at_approval` | صار يتأكد أن الطلب المعلّق الثاني يُرفض بـ `IntegrityError` (الفهرس)، ثم يعتمد الأول، ثم يُدرج الثاني مباشرة بكمية زائدة ويعتمد → 400 (إعادة فحص الكمية عند الاعتماد تحت قفل الفاتورة). |
| `tests/test_approval_sla.py::test_escalates_only_stale_items_to_eligible_reviewers` | الطلب «الحديث» صار على فاتورة ثانية بدل مشاركة فاتورة الطلب «القديم». |
| `tests/test_approvals_summary.py` (`test_summary_reports_overdue_from_the_whole_queue`، `test_list_retries_when_a_source_row_vanishes`) | كل طلب معلّق ثانٍ صار على فاتورة مستقلة. |

لم يُعدَّل أي كود تطبيق غير الموديلين المذكورين.

## التراجع (Rollback)

- الكل دفعة واحدة: `alembic downgrade hidesal20261` (مُختبَر على SQLite وPostgres).
- فردي: `alembic downgrade paychk20261` (يزيل APPR-10)، `alembic downgrade invadj20261` (يزيل POS-16)، `alembic downgrade hidesal20261` (يزيل INV-12).
- لا تغييرات بيانات في أي من المراجعات الثلاث: التراجع يعيد القيود/الفهارس/الـ triggers فقط. تعديلات الموديلات تُرجع معها، والاختبارات الثلاثة المُكيّفة تعود لحالتها السابقة.
