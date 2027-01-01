# تقرير تنفيذ: إصلاحات مركز الموافقات الخلفية (APPR-08 / APPR-09)

> **النطاق:** `backend/app/api/v1/endpoints/approvals.py`، `backend/app/services/approval_events.py`، `backend/app/models/approval_event.py`، واختبارات الموافقات.
> **التاريخ:** 2026-12-17 · **المرجع:** `AUDIT_V3.1/PAGE_AUDITS/approvals.md` البندان APPR-08 وAPPR-09.

---

## APPR-08 — N+1 في صفحة `/approvals` · منفَّذ

### السبب الجذري
`list_approvals` كان ينفّذ استعلام `UNION + count` لجلب الصفحة، ثم يعيد لكل صف تنفيذ getter نطاق منفصل مع `joinedloads` (حتى 20 getter لكل صفحة). ولطابور المصروفات كان `ExpenseRead.created_by_user` يُحمَّل lazy-load لكل صف إضافية، فصفحة مصروفات من 20 صفًا تكلّف نحو 22 استعلامًا على جدول `expenses` + 20 استعلامًا على `users`.

### الإصلاح
- استُبدل dict الـ getters بستة loaders (`_load_adjustments`, `_load_expenses`, `_load_payroll`, `_load_expense_edits`, `_load_discounts`) تُجمَّع في `_LOADERS`، وواجهة واحدة `_load_items(kind, db, user, ids)`.
- كل loader يصل لـ `id IN (...)` دفعة واحدة مع نفس `joinedloads` التي كان يستخدمها getter، وأُضيف `joinedload(Expense.created_by_user)` لأن serializer المصروف يقرأ `created_by_user` و`created_by`.
- مسار التفاصيل `GET /approvals/{kind}/{id}` يمر بنفس `_load_items` بمعرّف واحد، فبقي التسلسل في مكان واحد فقط وبنفس الـ payload لكل نوع.
- ترتيب الصفوف محفوظ: يُبنى `items` من ترتيب صفوف الصفحة كما كان (`[found[row.source_id] for row in rows ...]`)، وعقد الاستجابة `{kind,id,status,created_at,payload}` + `total/page/size` لم يتغيّر.
- `_GETTERS` استُبدل في summary بـ `QUEUE_KINDS` (نفس الخمسة أنواع).

### الملفات
- `backend/app/api/v1/endpoints/approvals.py`
- `backend/tests/test_approvals_summary.py` (اختبار جديد `test_list_page_serializes_payloads_in_one_batch_per_kind`)

### عدد الاستعلامات قبل/بعد (صفحة 20 صفًا، kind=expenses)
| | على جدول `expenses` | إجمالي SELECTs في الطلب |
|---|---|---|
| قبل (تحليليًا من الكود القديم) | 22 (count + page + 20 getter) | ~42 (+20 lazy-load لـ `users`) |
| بعد (مقاس بـ SQLAlchemy `before_cursor_execute`) | **3** (count + page + batch واحد) | **5** (منها استعلاما المصادقة) |

> لم يُعَد تشغيل الكود القديم للقياس؛ رقم «قبل» محسوب من مسار الكود قبل الإصلاح (getter لكل صف + lazy-load لكل صف)، ورقم «بعد» مقاس فعليًا في الاختبار الجديد الذي يفشل إذا تجاوز عدد استعلامات `expenses` ثلاثة.

---

## APPR-09 — أحداث تدقيق مكررة في `approval_events` · منفَّذ (بدون migration)

### السبب الجذري
`record_approval_event` كان يضيف `ApprovalEvent` دائمًا بلا أي فحص وجود سابق، وجدول `approval_events` لا يحمل قيدًا فريدًا. نقر مزدوج أو إعادة إرسال لقرار سبق أن نُفِّذ تنتج حدثًا ثانيًا لنفس الانتقال.

### الإصلاح
- في `record_approval_event`: قبل الإضافة يُبحث عن حدث مطابق لنفس القرار `(kind, source_id, action, from_status, to_status)`:
  1. أولًا بين الكائنات المعلّقة في نفس المعاملة (`db.new`) لأن الجلسة تعمل بـ `autoflush=False` فلا يراها الاستعلام؛
  2. ثم في قاعدة البيانات بـ SELECT واحد.
- إن وُجد يُعاد الحدث القائم بدل إضافة نسخة جديدة. اختلاف `from_status`/`action`/`to_status` يعني قرارًا مختلفًا فيُسجَّل (مثبت في الاختبار: `audit` ثم `cancel` = حدثان).
- لا تغيير على `approval_event.py` ولا migration، ولم يُشغَّل `alembic upgrade`.

### لماذا لا قيد فريد في قاعدة البيانات؟
- توصية التقرير نفسها تسمح ببديل: فحص داخل نفس المعاملة أو قفل صف المصدر.
- معظم مسارات القرار تطالب بحالة المصدر ذريًا (`UPDATE ... WHERE status=...`) والرواتب تقفل الصف بـ `FOR UPDATE`، فالقرار نفسه مُسلسَل؛ الفحص الجديد يغلق نافذة إعادة الإرسال/التراجع.
- إضافة قيد فريد تتطلب أولًا تنظيف أي تكرار تاريخي في قاعدة الإنتاج (تغيير هدّام على بيانات)، ومعالجة قيم `NULL` في `from_status` تختلف بين SQLite وPostgres. لذلك لم تُضف.
- القيد المتبقي: تحت READ COMMITTED وبلا فهرس فريد، قد تُدرج معاملتان متزامنتان الحدث نفسه إذا لم تصادف إحداهما الأخرى. موثّق في docstring الخدمة.

### الملفات
- `backend/app/services/approval_events.py`
- `backend/tests/test_approvals_summary.py` (اختبار جديد `test_duplicate_decision_event_is_recorded_once`)

---

## التحقق من منع تدقيق الرواتب المكرر
لم يُعدَّل `payroll.py`. المسار الحالي: `lock_one` (FOR UPDATE على Postgres) ثم رفض كل حالة ليست `calculated` بـ 409 (`payroll.py:1360-1371`)، ثم كتابة الحالة والحدث والـ commit. أُضيف اختبار `test_auditing_a_payroll_twice_is_refused_and_logged_once` في `backend/tests/test_approval_sod.py` يثبت:
- أول تدقيق لكشف `calculated` → 200 والحالة `audited`؛
- التدقيق الثاني → **409**؛
- عدد أحداث `approval_events` لكشف الراتب = **1**.

> اختبار التزامن الحقيقي (طلبان متوازيان) يحتاج Postgres لتفعيل `FOR UPDATE`؛ بيئة الاختبار SQLite.

---

## الاختبارات والنتائج
```
.venv\Scripts\python.exe -m pytest tests/test_approvals_summary.py tests/test_approval_sod.py tests/test_discount_approvals.py tests/test_payroll_management.py tests/test_approval_sla.py tests/test_expense_edit_approval.py tests/test_approval_integrity.py -q
======================= 42 passed, 46 warnings in 17.86s =======================
```
- `test_approvals_summary.py`: 10 (منها اختبارا APPR-08 وAPPR-09 الجديدان)
- `test_approval_sod.py`: 4 (منها اختبار التدقيق المزدوج الجديد)
- `test_discount_approvals.py`: 2 · `test_payroll_management.py`: 12 · `test_approval_sla.py`: 4 · `test_expense_edit_approval.py`: 9 · `test_approval_integrity.py`: 2
- لم تُشغَّل السويتة الكاملة، ولا dev server، ولم تُثبَّت حزم.

## التحقق من التعديلات على القرص
بعد تشغيل الاختبارات أُعيد فحص الملفات بحثًا عن علامات الإصلاح (`_LOADERS`/`_load_items`/`QUEUE_KINDS`، `_is_same_decision`/`db.new`، وأسماء الاختبارات الثلاثة الجديدة) وكلها موجودة على القرص. لم تُلاحظ أي إعادة للملفات لحالتها القديمة.

## التراجع (Rollback)
كل التغييرات برمجية فقط، بلا migration وبلا تغيير في قاعدة البيانات:
1. `approvals.py`: إعادة حلقة getter لكل صف مكان `_load_items` (وإرجاع `_GETTERS`).
2. `approval_events.py`: حذف فحص التكرار والعودة إلى `db.add(event)` مباشرة.
3. الاختبارات: حذف الدوال الثلاثة الجديدة.
