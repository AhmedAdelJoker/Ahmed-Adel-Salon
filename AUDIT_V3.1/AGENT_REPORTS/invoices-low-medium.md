# الفواتير — تنفيذ بنود Low/Medium المتبقية (INV-06 … INV-24 + CUST-32)

| البند | القيمة |
|---|---|
| النطاق | Low/Medium من `AUDIT_V3.1/PAGE_AUDITS/invoices.md` + CUST-32 من تدقيق العملاء |
| التاريخ | 2026-12-20 |
| القاعدة | لا migrations، لا git، لا تثبيت حزم، لا dev servers، لا Playwright |
| الاختبارات | pytest (فواتير/تعديلات) + vitest (فواتير) + `npx tsc --noEmit` — كلها خضراء |

## الحصيلة

| ID | الحالة | الملفات | الاختبارات |
|---|---|---|---|
| **INV-06** | ✅ done | `invoice_adjustment_requests.py` | `test_invoice_adjustment_guards.py::test_adjustment_request_rejected_for_voided_and_draft_invoices`، `::test_approval_rechecks_voided_invoice` |
| **INV-09** | ✅ done | `useInvoicesData.ts` | `invoicesPageLogic.test.tsx::keeps ?page=3 from a deep link` |
| **INV-10** | ⚠️ partial | `useInvoicesData.ts` (مسار PDF) | لا اختبار آلي (سلوك متصفح) |
| **INV-11** | ✅ done | `Invoices.tsx` | لا اختبار آلي (تمرير prop) |
| **INV-12** | ✅ code-side / 🕓 deferred-migration | `invoice_adjustment_requests.py` | `test_invoice_adjustment_guards.py::test_second_partial_return_is_capped_at_approval` |
| **INV-15** | ✅ done | `invoices.py` | `test_invoices.py::test_list_invoices_rejects_invalid_and_reversed_dates`، `::test_list_invoices_payment_filter_escapes_like_wildcards` |
| **INV-16** | ✅ done | `InvoicesTable.tsx`، `ar/en/invoices.json` | `invoicesPageLogic.test.tsx` (3 اختبارات) |
| **INV-17** | ✅ done | `invoices.py` | `test_invoices.py::test_get_invoice_pdf_is_read_only` |
| **INV-18** | ✅ done | `invoices.py` | `test_invoices.py::test_delete_draft_audit_snapshot_uses_real_columns` |
| **INV-19** | ✅ done | `invoices.py` | تغطية غير مباشرة (limiter مشترك مختبَر في المشروع) |
| **INV-22** | ✅ done | `invoice_adjustment_requests.py` | `test_invoice_adjustment_guards.py::test_uppercase_cashier_role_is_scoped_to_own_requests` |
| **INV-23** | ✅ already-fixed (سابقًا) | `invoices.py:328-356` | `test_pos_remaining_fixes.py::test_shift_gate_settings_failure_is_loud` |
| **CUST-32** | ✅ code-side / 🕓 deferred-migration | `invoices.py`، `pos_checkout_service.py` | `test_invoice_adjustment_guards.py::test_new_draft_uses_active_walk_in_not_archived` |
| **INV-13** | ⏭️ deferred (موثّق أدناه) | — | — |
| **INV-20** | ✅ done (باستثناء تضييق الأنواع) | `useInvoicesData.ts`، `InvoicesPagination.tsx`، `invoiceService.ts` | `invoicesPageLogic.test.tsx` |
| **INV-21** | ✅ done (الأعمدة) | `useInvoicesData.ts` | `invoicesPageLogic.test.tsx::persists visibility` |
| **INV-24** | ✅ done | `Invoices.tsx` | لا اختبار آلي (سلوك UI) |
| **INV-14** | — يبقى needs-data | — | — |

## التفاصيل

### INV-06 — تعديل فاتورة ملغاة/مسودة
- بوابة موحّدة في `_validate_requested_change` ترفض `is_draft` و`is_voided` لكل الأنواع (كان الخصم وطريقة الدفع يمرّان)، وأُعيدت نفس البوابة داخل `_apply_approved_request` تحت قفل صف الفاتورة لأن الفاتورة قد تُلغى بين الطلب والموافقة.
- أُزيلت الفحوص المكررة داخل فرعي `partial_return` و`void`.

### INV-09 — deep link `?page=3`
- الـ debounce لم يعد يعيد الصفحة إلى 1 عند أول mount: يُقارن النص مع آخر قيمة مطبقة (`appliedQuery` ref) ولا يعيد الضبط إلا عند تغيّر فعلي.
- اختبار `renderHook` مع `MemoryRouter` يثبت أن كل طلبات الجلب بعد 400ms تحمل `skip=40`.

### INV-10 — `window.open` بعد `await`
- مسار PDF في `openInvoicePdf`: تُفتح نافذة `about:blank` **قبل** الطلب ثم تُوجَّه إلى الـ Blob بعد وصوله؛ عند حجب النافذة يتم التنزيل كبديل مع toast (`toasts.pdfFallbackDownload`).
- **متبقٍ (خارج النطاق المسموح):** `printThermalReceipt` في `frontend/src/lib/print/receipt.ts` لا يزال ينتظر `QRCode.toDataURL` قبل `window.open`. إصلاحه يتطلب تعديل `receipt.ts` (فتح النافذة قبل الـ await أو تمرير نافذة مفتوحة مسبقًا)، وهو ملف خارج نطاق هذه المهمة. مسار الطباعة الحرارية لم يُعدّل.

### INV-11 — إجراء POS في الفراغ
- `onCreateFromPos` يُمرَّر فقط عندما `canCreateInvoice` (غير ACCOUNTANT/BARBER)، فلا يُدفع المحاسب إلى `/pos` غير المصرح.

### INV-12 — طلبان معلقان/إرجاع زائد
- الجانب الكودي:
  - إنشاء الطلب يفتح قفل صف الفاتورة (`with_for_update` على PostgreSQL) قبل فحص الطلب المعلق ثم الإدراج، فيُسلسل الطلبان المتزامنان.
  - عند الاعتماد يُعاد التحقق من الكمية المتبقية (`item.quantity - المعتمد سابقًا`) تحت قفل الفاتورة، وتُرفض البنود المجهولة/المكررة/غير الصالحة قبل أي استرجاع مخزون.
- **deferred-migration:** الفهرس الفريد الجزئي يحتاج migration. المقترح:

```sql
-- فحص التكرارات قبل الإنشاء:
SELECT invoice_id, COUNT(*) FROM invoice_adjustment_requests
WHERE status = 'pending' GROUP BY invoice_id HAVING COUNT(*) > 1;

-- PostgreSQL:
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_invoice_adjustment_pending
  ON invoice_adjustment_requests (invoice_id)
  WHERE status = 'pending';
-- SQLite (نفس الدلالة):
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_adjustment_pending
  ON invoice_adjustment_requests (invoice_id)
  WHERE status = 'pending';
```

وفـ Alembic: `op.create_index("uq_invoice_adjustment_pending", ..., unique=True, postgresql_where=sa.text("status = 'pending'"), sqlite_where=sa.text("status = 'pending'"))`. لم يُعدّل `models/invoice_adjustment_request.py` بهذا الفهرس لأنه تغيير مخطط يتطلب migration.

### INV-15 — تحقق مدخلات `GET /invoices`
- `from_date`/`to_date` غير الصالحة (غير الفارغة) → `422` بدل التجاهل الصامت.
- `from > to` → `422`.
- `payment_method` يهرب `\` و`%` و`_` ويستخدم `ilike(..., escape="\\")` (فلتر `%` حرفيًا لا "كل شيء").
- التواريخ الصالحة تبقى `200` بنفس السلوك.

### INV-16 — a11y الجدول
- حالة التحميل: `<div role="status" aria-live="polite">` حول الـ skeleton مع نص `sr-only` (`table.loading`).
- checkbox رأس الصفحة: `aria-checked="mixed"` + `data-state="indeterminate"` مع شرطة بصرية عند التحديد الجزئي، والنقر عليها يحدد كل الصفحة بدل إلغاء التحديد.
- مؤشر الترتيب المخفي: أُضيف `group/th` على `th` القابلة للترتيب ليعمل `group-hover/th`.

### INV-17 — أثر جانبي في GET
- `_ensure_invoice_pdf_path(..., persist=False)` افتراضيًا: `GET /{id}/pdf` يولّد عند الحاجة لكن لا يكتب `pdf_path` ولا يعمل commit.
- `POST /send-whatsapp-pdf` يستدعي `persist=True` (POST يسمح بالأثر) ثم يرسل المسار الحالي، ما يعالج أيضًا فاتورة مُسح PDFها بعد تعديل.
- **خطر متبقٍ (موثّق):** توليد PDF إلى ملف بنفس الاسم `invoice_{no}.pdf` من طلبين متزامنين قد يتسابق على الملف نفسه؛ إصلاحه الجذري (اسم مؤقت + `os.replace` أو ملف فريد لكل طلب) يحتاج تعديل `pdf_service.py` خارج النطاق.

### INV-18 — لقطة تدقيق حذف المسودة
- `invoice_number`/`total` (غير موجودين في النموذج) → `invoice_no`/`total_amount`، فلم تعد اللقطة تسجل `null/0`.

### INV-19 — rate limiting للوثائق
- `rate_limit_invoice_pdf` (30/دقيقة) على `GET /{id}/pdf`.
- `rate_limit_invoice_whatsapp` (10/دقيقة) على `POST /{id}/send-whatsapp-pdf`.
- عبر `rate_limit` الموجود (Redis عند التهيئة وإلا in-process)، والنافذة من `RATE_LIMIT_WINDOW_SECONDS`.

### INV-22 — تطبيع الدور
- `current_user.role == "cashier"` → `normalize_role(current_user.role) == "cashier"`، فدور `"CASHIER"` يرى طلباته فقط.

### INV-23 — كتم أخطاء بوابة الوردية
- **already-fixed في الشجرة الحالية**: `invoices.py` يلتقط `HTTPException` ويعيد رميها، ويسجل أي استثناء آخر ويعيد `503` (لا `pass`). يوجد اختبار انحدار قائم `test_shift_gate_settings_failure_is_loud`. لا تغيير مطلوب.

### CUST-32 — صف Walk-in المؤرشف
- `create_draft_invoice` و`PosCheckoutService.resolve_customer` يبحثان الآن عن Walk-in **نشط فقط** (`is_deleted.is_(False)`) بترتيب `customer_id` تصاعدي، وينشئان صفًا نشطًا جديدًا عند غيابه، فلا ترتبط فاتورة جديدة بصف مؤرشف.
- **deferred-migration:** علم `is_system` واستثناء Walk-in من قوائم/إحصاءات CRM يحتاج migration + تعديل endpoints العملاء (خارج نطاق الفواتير). المقترح:

```sql
ALTER TABLE customers ADD COLUMN is_system BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE customers SET is_system = TRUE
 WHERE first_name = 'Walk-in' AND last_name = 'Customer';
CREATE INDEX IF NOT EXISTS ix_customers_is_system ON customers (is_system);
```

ثم تستثني قوائم/إحصاءات CRM `is_system = TRUE` (مع إبقائه متاحًا لربط الفواتير).

### INV-13 — واجهة الإرجاع الجزئي (مؤجّل بقرار)
- الخادم يدعم `partial_return`، لكن الواجهة تحتاج عرض "الكمية المتبقية" لكل بند، والـ API لا يُرجع الكميات المرتجعة لكل بند حتى الآن، كما أن سياسة الإرجاع/الـ credit note معلّقة على قرارات INV-03/INV-04/INV-05 (High). تنفيذ واجهة نصف مكتملة قد يجعل الصراف يُدخل كمية خاطئة اعتمادًا على "متاح" غير حقيقي. أُبقي كما هو بقرار موثّق بدل تنفيذ غير آمن.

### INV-20 / POS-24 — الصيانة
- `invoiceService.ts` أصبحت العقد الوحيد الذي تستخدمه الصفحة (`list`، `listAdjustments`، `downloadPdf`، `sendWhatsappPdf`، `createAdjustmentRequest`) بعد حذف الطرق الميتة (`createManual/getById/update/getPdfUrl` و`normalize*`).
- باني CSV واحد `buildInvoicesCsv` للتصدير الحالي وللمحدد.
- `fetchAdjustments` محمي بتسلسل (`adjustmentsSeq`) ضد الاستجابة القديمة.
- `InvoicesPagination`: أُزيل تعديل كائن `useMemo` بعد إنشائه؛ الحالة تُمرر كاعتماديات صحيحة.
- حُذف `old_values` من الـ payload المرسل (الخادم لم يكن يقبله أصلًا).
- **لم يُنفذ:** تضييق `InvoiceRecord` (حذف `[key: string]: unknown`) لأن الكود الحالي يقرأ حقولًا قديمة عبره (`invoice.customer`)، والتضييق الكامل يحتاج مسحًا لكل الحقول ويتجاوز نطاق هذه المهمة. ولم يُضف `AbortController` لأن حماية التسلسل تمنع كتابة الحالة القديمة بالفعل (الطلب القديم يستهلك شبكة فقط).

### INV-21 — حفظ تخصيص العرض
- `visibleColumns` تُقرأ/تُكتب في `localStorage` (`salonpro.invoices.columns`) بمفاتيح معروفة فقط وبتجاهل JSON التالف.
- حجم الصفحة ثابت 20 ولا يوجد منتقي حجم في الصفحة، فلا شيء يُحفظ له.

### INV-24 — اتساق UX
- "مسح الفلاتر" يعيد preset الافتراضي `last30` بدل `month`.
- شارة عدد السجل في `TableCard` صار لها `countLabel` = "شامل الملغاة" لتمييزها عن `summary.count` في hero (الملغاة مستثناة من رقم المبيعات).
- بطاقات hero تفاعلية: "عدد الفواتير" يعرض الكل، "ملغاة" تُبدّل فلتر الحالة، "طلبات تعديل" تنتقل إلى الموافقات (للمراجع فقط)؛ مع `aria-pressed` و`active` بصري.

## الاختبارات المنفذة

### Backend (من `backend/`)

```text
.venv\Scripts\python.exe -m pytest \
  tests/test_invoices.py tests/test_invoice_create.py tests/test_invoice_archive.py \
  tests/test_invoice_void_reversal.py tests/test_invoice_quote.py \
  tests/test_invoice_adjustment_guards.py tests/test_p0_security_regressions.py \
  tests/test_month_lock_timezone.py tests/test_daily_summary.py \
  tests/test_pos_remaining_fixes.py tests/test_refund_netting.py tests/test_shift_cash_refunds.py -q
```

**النتيجة: 136 passed** (منها ملف جديد `test_invoice_adjustment_guards.py` بـ 5 اختبارات، و4 اختبارات جديدة في `test_invoices.py`).

### Frontend (من `frontend/`)

```text
npx tsc --noEmit        # exit 0
npx vitest run src/test/invoicesFeature.test.tsx src/test/invoicesA11y.test.tsx \
  src/test/invoicesPageLogic.test.tsx src/test/invoiceArchiveMonthRow.test.tsx \
  src/test/invoiceArchiveFilters.test.tsx src/test/invoiceArchivePdf.test.tsx \
  src/test/i18n.test.ts
```

**النتيجة: 7 ملفات، 59 اختبارًا ناجحًا** (منها ملف جديد `invoicesPageLogic.test.tsx` بـ 6 اختبارات).

## التراجع (Rollback)

لا migrations ولا تغييرات بيانات، فالتراجع إعادة الملفات المتأثرة وحدها:

| الملف | التراجع |
|---|---|
| `backend/app/api/v1/endpoints/invoices.py` | إعادة الوظائف/المسارات الأصلية (`_ensure_invoice_pdf_path` بلا `persist`، تجاهل التواريخ، ilike بلا escape، snapshot القديم، لا limiters، استعلام Walk-in بلا `is_deleted`) |
| `backend/app/api/v1/endpoints/invoice_adjustment_requests.py` | إزالة البوابة الموحدة وإعادة فحوص الفروع القديمة، إزالة القفل وإعادة فحص الكميات، إعادة مقارنة الدور الحرفية |
| `backend/app/services/pos_checkout_service.py` | إعادة استعلام Walk-in بلا فلتر `is_deleted` |
| `frontend/src/features/invoices/**` | إعادة `useInvoicesData` القديم (debounce يعيد الصفحة، `api` مباشرة، CSV مكرر، `old_values`)، و`InvoicesTable` (بلا indeterminate/status/group)، و`InvoicesPagination` |
| `frontend/src/pages/cashier/Invoices.tsx` | إعادة `applyPreset("month")`، `onCreateFromPos` غير مقيد، وبطاقات hero ثابتة |
| `frontend/src/services/invoiceService.ts` | إعادة الطرق القديمة أو حذف الملف (كان ميتًا قبل التغيير) |
| `frontend/src/i18n/locales/{ar,en}/invoices.json` | حذف المفاتيح الجديدة (`table.loading`، `table.countIncludesCancelled`، `toasts.pdfFallbackDownload`) |
| `backend/tests/test_invoice_adjustment_guards.py`، `frontend/src/test/invoicesPageLogic.test.tsx` | حذف الملفين الجديدين |

اختبارات الانحدار الإلزامية بعد أي تراجع: نفس أوامر pytest/vitest أعلاه.

## ملاحظات ختامية

- كل تعديلات المال تبقى `Decimal` على الخادم؛ لم تُضف صفوف دفع سالبة (قرار INV-03 محفوظ).
- RTL/i18n: كل نص جديد موجود في `ar` و`en`، والتخطيط يستخدم خصائص منطقية (لا تغيير تخطيطي هنا).
- لم تُشغّل dev servers أو Playwright، ولم يُجرَ أي commit.
