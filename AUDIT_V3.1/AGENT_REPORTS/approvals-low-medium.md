# تقرير تنفيذ: مركز الموافقات — بنود Low/Medium المتبقية

| الحقل | القيمة |
|---|---|
| المرجع | `AUDIT_V3.1/PAGE_AUDITS/approvals.md` (§15) |
| البنود المطلوبة | APPR-12، APPR-13، APPR-16، APPR-18، وAPPR-10 (الجزء الممكن بدون migration) |
| توصيات | APPR-11 (اختبارات)، APPR-14، APPR-19 |
| التاريخ | 2026-12-20 |
| المنهجية | قراءة الكود الحالي، إصلاح داخل النطاق فقط، اختبارات مستهدفة. لا migrations، لا git، لا تثبيت حزم، لا dev servers، لا Playwright. |
| تداخل | أُعيد فحص الملفات على القرص بعد التشغيل؛ كل العلامات موجودة (لم ترتد الملفات). |

---

## 1. جدول الحصيلة

| ID | الحالة | الاختبارات |
|---|---|---|
| APPR-10 | **منفَّذ جزئيًا + `deferred-migration`** — حارس ORM يمنع UPDATE/DELETE على `approval_events`، والجزء الخاص بقاعدة البيانات موثّق مع SQL جاهز (§4) | `test_approval_events_are_append_only_in_the_orm` |
| APPR-11 | **منفَّذ (توسيع)** — اختبارات جديدة للمسارات الحرجة: APPR-10، APPR-12، APPR-13، APPR-14، APPR-16، APPR-18، APPR-19 | 3 backend + 4 frontend جديدة |
| APPR-12 | **منفَّذ** | `drops a page-scoped selection when the page changes` |
| APPR-13 | **منفَّذ** | `keeps the last good page when a refresh fails` |
| APPR-14 | **منفَّذ** | `follows ?tab changes after mount (back/forward)` |
| APPR-16 | **منفَّذ** | `test_list_retries_when_a_source_row_vanishes` |
| APPR-18 | **منفَّذ** | `test_page_access_revocation_is_enforced_on_approval_reads` |
| APPR-19 | **منفَّذ** | `exports the visible page as CSV and prints` |
| APPR-20 | لم يُلمس — مدحوض سابقًا (session timezone مثبتة UTC) | — |
| APPR-21 | لم يُلمس — مدحوض سابقًا (حالة `processing` لا تُحفظ عبر الـ API) | — |

---

## 2. التفاصيل بندًا بندًا

### APPR-10 · [Medium] · append-only لسجل الموافقات

- **السبب الجذري:** الحماية كانت انضباطًا برمجيًا فقط؛ أي ORM أو SQL يمكنه تعديل/حذف الحدث.
- **المنفَّذ (بدون migration):**
  - `AppendOnlyViolation(RuntimeError)` في `approval_event.py`.
  - مستمعا SQLAlchemy `before_update` / `before_delete` على `ApprovalEvent` يرفعان الاستثناء قبل أي flush.
  - توثيق العقد في docstring الموديل و`approval_events.py` (الخدمة تضيف فقط ولا تعدّل).
- **الحدود:** الأحداث الجماعية (`query(...).update()/delete()`) وSQL الخام تتجاوز مستمعي ORM؛ ولهذا كان الجزء الداخلي:
- **`deferred-migration`:** trigger + صلاحيات قاعدة البيانات (§4). لا migration في هذه المهمة.
- **الملفات:** `backend/app/models/approval_event.py`، `backend/app/services/approval_events.py`.
- **الاختبار:** `backend/tests/test_approvals_summary.py::test_approval_events_are_append_only_in_the_orm` (محاولة تعديل ثم حذف → استثناء، والقيمة الأصلية باقية).
- **التراجع:** حذف `AppendOnlyViolation` والمستمعين؛ لا تغيير في المخطط أو البيانات.

### APPR-11 · [Medium] · اختبارات للمسارات الحرجة

أُضيفت اختبارات للبنود التي أُصلحت في هذه الجولة (ولم تكن مغطاة):

| الملف | الاختبار |
|---|---|
| `backend/tests/test_approvals_summary.py` | `test_page_access_revocation_is_enforced_on_approval_reads` |
| `backend/tests/test_approvals_summary.py` | `test_approval_events_are_append_only_in_the_orm` |
| `backend/tests/test_approvals_summary.py` | `test_list_retries_when_a_source_row_vanishes` |
| `frontend/src/test/approvalsPage.test.tsx` | `drops a page-scoped selection when the page changes` |
| `frontend/src/test/approvalsPage.test.tsx` | `keeps the last good page when a refresh fails` |
| `frontend/src/test/approvalsPage.test.tsx` | `follows ?tab changes after mount (back/forward)` |
| `frontend/src/test/approvalsPage.test.tsx` | `exports the visible page as CSV and prints` |

> بنود High (APPR-01…04) خارج النطاق المسموح لهذه المهمة، ولم تُضف اختباراتها.

### APPR-12 · [Medium] · التحديد لا يطابق المنفَّذ

- **الإصلاح في `ApprovalsPage.tsx`:**
  - `changePage()` يصفّر التحديد والمؤشر النشط قبل جلب الصفحة، ويُستدعى من `Pagination` بدل `fetchTab` المباشر.
  - effect يشذب مفاتيح التحديد التي لم تعد في الصفحة (قرار/تحديث تلقائي/ترقيم).
  - شريط القرار الجماعي والعدّاد يُبنَيان من `selectedRows` (الصفوف الظاهرة القابلة للتنفيذ) لا من `selected.size`.
- **الاختبار:** تحديد صف في صفحة 1 (total=21) → «التالي» → يظهر صف الصفحة 2 ولا يبقى «1 محدد».
- **التراجع:** إعادة `onPageChange={(page) => void fetchTab(...)}` وحذف effect التشذيب والرجوع إلى `selected.size`.

### APPR-13 · [Low] · المقاومة عند فشل التحديث

- **الإصلاح في `useApprovalQueues.ts`:**
  - فشل الجلب بعد نجاح سابق يحافظ على `items` و`total` و`resultTotal` ويضع `error: true` فقط → يظهر بانر الخطأ (الفرع كان غير قابل للوصول) بدل جدول فارغ.
  - `toast.error` مرة واحدة فقط قبل أول استجابة ناجحة؛ لا إزعاج كل 60 ثانية.
  - `lastUpdatedAt` يُحدَّث عند النجاح فقط (was updated even on failure).
  - `probeCounts` صار له `AbortController` (آخر summary يفوز) بدل ردود متداخلة بترتيب غير مضمون.
- **إضافة في `ApprovalsPage.tsx`:** الـ poll يقرأ الصفحة الحالية من `tabsRef` بدل الاعتماد على كائن `tabs` كاملًا في `useEffect` (كانت الـ interval تُعاد عند كل تحديث حالة).
- **الاختبار:** نجاح أولي → فشل شبكة عند «تحديث» → الصفوف تبقى وبانر `role="alert"` يظهر.
- **التراجع:** إعادة catch القديم (`items: [], total: 0` + toast)، وحذف `summaryInflight`/`settledOnce`، وإعادة `tabs` إلى تبعيات الـ poll.

### APPR-14 · [Low] · `?tab` مصدر حقيقة وليس قيمة هبوط

- **الإصلاح:** حُذف `initialTab` (memo بتبعيات فارغة). يُشتق `urlTab` من `searchParams`، وeffect يزامن `activeTab` عند تغيّر الـ URL → back/forward وروابط الإشعارات تعمل بعد mount. `selectTab` يبقى يكتب الـ URL.
- **الاختبار:** محرّك URL داخل `MemoryRouter`: الانتقال إلى `?tab=discounts` ثم الرجوع يعيد «تعديلات الفواتير».
- **التراجع:** إعادة memo القيمة الابتدائية وحذف effect المزامنة.

### APPR-16 · [Low] · total لا يطابق الصفحة

- **السبب:** `total` من UNION ثم `items` مفلترة بـ `found`؛ إن اختفى صف مصدر بين الاستعلامين ظهرت صفحة أقل من 20 أو فارغة رغم `total > 0`.
- **الإصلاح في `approvals.py`:** إن وجد معرّف بلا payload، تُعاد قراءة count والصفحة مرة واحدة من نفس الحالة ثم يُبنى الغلاف منهما. إن بقي صف غير قابل للتسلسل يُخصم من `total` كي لا يبالغ الغلاف.
- **الاختبار:** صفحتان معلّقتان، ثم حذف صف المصدر داخل أول تحميل payload → الطلب يعيد 200، `total=1`، وصف واحد فقط، والمُحمِّل استُدعي مرتين.
- **التراجع:** إعادة بناء `items` مباشرة من `found` مع `total` الأول.

### APPR-18 · [Low] · سحب الصفحة يُطبَّق على الـ API

- **الإصلاح:** `require_approvals_access` في `approvals.py` = `require_owner_or_manager` + `ensure_page_access(current_user, "/approvals")`، ويُستخدم في `summary` و`list` و`detail`. لا تغيير على سلوك `deps.py` ولا على صلاحيات بقية النطاقات.
- **الاختبار:** مالك بـ `permissions={"/approvals": False}` → 403 للمسارات الثلاثة؛ ثم `True` → 200. (حارس الدور يبقى: cashier مرفوض أصلًا.)
- **التراجع:** إعادة `Depends(require_owner_or_manager)` في المسارات الثلاثة وحذف الدالة.
- **ملاحظة:** مسارات القرار نفسها تقع في routers النطاقات (discounts/payroll/expenses/…) خارج ملفات النطاق المسموح، فلم تُمس.

### APPR-19 · [Low] · كود ميت/مفاتيح غير مستخدمة

- **المنفَّذ:**
  - حُذف `rowSearchText` من `format.ts` (مُصدَّر وغير مستخدم).
  - حُذف alias `filteredRows = queueRows` واستُبدل بالاسم الحقيقي.
  - «آخر تحديث» يظهر مرة واحدة (في الـ toolbar) بدل مرتين (الهيدر + الـ toolbar).
  - تصحيح تعليق «four» → «five» في `useApprovalQueues.ts`.
  - تفعيل مفتاحي i18n الموجودين `approvals.exportCsv` و`approvals.print`: زر تصدير CSV لصفحة الجدول الحالية (عبر `downloadDashboardCsv` مع تهريب الخلايا) وزر طباعة (`window.print`). لا مفاتيح ترجمة جديدة.
- **الاختبار:** زر التصدير يستدعي `URL.createObjectURL` + نقر رابط التنزيل + `revokeObjectURL`، وزر الطباعة يستدعي `window.print`.
- **التراجع:** حذف الزرّين والاستيرادات، وإعادة `rowSearchText`/`filteredRows`/`lastUpdated` المكرر، أو (بديل) حذف المفتاحين من `ar/en owner.json`.

---

## 3. الملفات المعدَّلة

| الملف | البنود |
|---|---|
| `backend/app/api/v1/endpoints/approvals.py` | APPR-16، APPR-18 |
| `backend/app/models/approval_event.py` | APPR-10 |
| `backend/app/services/approval_events.py` | APPR-10 (توثيق العقد) |
| `backend/tests/test_approvals_summary.py` | APPR-10، APPR-11، APPR-16، APPR-18 |
| `frontend/src/pages/owner/ApprovalsPage.tsx` | APPR-12، APPR-13، APPR-14، APPR-19 |
| `frontend/src/features/approvals/useApprovalQueues.ts` | APPR-13، APPR-19 |
| `frontend/src/features/approvals/format.ts` | APPR-19 |
| `frontend/src/test/approvalsPage.test.tsx` | APPR-11، APPR-12، APPR-13، APPR-14، APPR-19 |

---

## 4. `deferred-migration` — APPR-10 (trigger + صلاحيات)

لا migration في هذه المهمة. المقترح عند قرار المالك (Alembic، يدعم Postgres وSQLite):

**PostgreSQL (upgrade):**
```sql
CREATE OR REPLACE FUNCTION approval_events_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'approval_events is append-only (attempted % on id %)',
    TG_OP, OLD.id
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER trg_approval_events_append_only
BEFORE UPDATE OR DELETE ON approval_events
FOR EACH ROW EXECUTE FUNCTION approval_events_reject_mutation();

-- الامتيازات: دور التطبيق يكتب ويقرأ فقط
REVOKE UPDATE, DELETE, TRUNCATE ON approval_events FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON approval_events FROM app_role; -- استبدل بدور التطبيق
GRANT SELECT, INSERT ON approval_events TO app_role;
-- TRUNCATE لا يُلتقط بـ BEFORE UPDATE/DELETE؛ الـ REVOKE هو الحارس
```

**SQLite (upgrade بديل للنسخة المكتبية):**
```sql
CREATE TRIGGER trg_approval_events_append_only
BEFORE UPDATE ON approval_events
BEGIN
  SELECT RAISE(ABORT, 'approval_events is append-only');
END;

CREATE TRIGGER trg_approval_events_no_delete
BEFORE DELETE ON approval_events
BEGIN
  SELECT RAISE(ABORT, 'approval_events is append-only');
END;
```

**downgrade:**
```sql
DROP TRIGGER IF EXISTS trg_approval_events_append_only ON approval_events;
DROP FUNCTION IF EXISTS approval_events_reject_mutation();
GRANT UPDATE, DELETE ON approval_events TO app_role;
```
```sql
DROP TRIGGER IF EXISTS trg_approval_events_append_only;
DROP TRIGGER IF EXISTS trg_approval_events_no_delete;
```

**اختياري (سلسلة hash للتحقق من العبث):** أعمدة `prev_hash`/`entry_hash` تُحسب في `record_approval_event`، مع فهرس فريد على `entry_hash` — يجعل الحذف أو التعديل المكتشف بالـ chain قابلًا للفحص حتى لو تجاوز أحدهم الصلاحيات. يحتاج قرار مالك ونافذة إعادة حساب للأحداث القديمة.

**التحقق المطلوب بعد الـ migration:** اختبار Postgres يحاول `UPDATE approval_events SET note=...` و`DELETE` ويُرفض، واختبار صلاحيات للدور.

---

## 5. التشغيل والنتائج

```
# Backend
backend\.venv\Scripts\python.exe -m pytest tests/test_approvals_summary.py -q
→ 14 passed

backend\.venv\Scripts\python.exe -m pytest tests/test_approvals_summary.py tests/test_approval_sla.py tests/test_discount_approvals.py tests/test_expense_edit_approval.py tests/test_payroll_management.py tests/test_approval_sod.py tests/test_approval_integrity.py -q
→ 45 passed, 1 failed

backend\.venv\Scripts\python.exe -m pytest tests/test_expenses_integrity.py tests/test_authorization_audit.py tests/test_payroll_flow.py -q
→ 35 passed

# Frontend
frontend> npx tsc --noEmit
→ exit 0

frontend> npx vitest run src/test/approvalsPage.test.tsx
→ 1 file passed, 14 tests passed
```

**الفشل الوحيد غير المتعلق:** `tests/test_expense_edit_approval.py::test_expense_receipt_download_requires_auth_and_serves_the_file_inline` يتوقع 401 لطلب غير مُصادَق على تنزيل إيصال مصروف، والبيئة الحالية تعيد 403 (سلوك auth عام في الشجرة المشتركة). لم أعدّل `expenses/ledger.py` ولا مسار المصادقة، وهو خارج نطاق هذه المهمة؛ يتكرر في تشغيل منفرد لنفس الاختبار (assert 403 == 401).

---

## 6. التراجع الكلي

لا تغييرات قاعدة بيانات ولا migrations ولا بيانات. التراجع = إعادة الملفات الثمانية أعلاه إلى نسخها السابقة (كل بند يحتفظ بخشمه الفردي في §2)، والاختبارات الجديدة تُحذف معها. الأجزاء المتعلقة بالـ trigger/الصلاحيات لم تُنفَّذ أصلًا (§4).
