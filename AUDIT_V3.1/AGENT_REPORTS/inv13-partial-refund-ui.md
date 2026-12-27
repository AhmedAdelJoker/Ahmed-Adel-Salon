# INV-13 — واجهة الإرجاع الجزئي للفاتورة

| البند | القيمة |
|---|---|
| النطاق | INV-13 من `AUDIT_V3.1/PAGE_AUDITS/invoices.md` (Medium recommendation، تنفيذ بقرار المستخدم) |
| الصفحة | `/invoices` + حوار تعديل الفاتورة |
| التاريخ | 2026-12-21 |
| القاعدة | لا migrations، لا git، لا تثبيت حزم، لا dev servers، لا Playwright |
| الاختبارات | pytest (فواتير/تعديلات) + vitest (فواتير) + `npx tsc --noEmit` — كلها خضراء |

## الحصيلة

| البند | الحالة | الملفات | الاختبارات |
|---|---|---|---|
| **INV-13** — واجهة الإرجاع الجزئي | ✅ fixed | `InvoicesDialogs.tsx`، `useInvoicesData.ts`، `invoices.json` (ar/en)، `invoiceService.ts`، `invoice.ts`، `partialReturn.ts` (جديد)، `InvoicesTable.tsx`، `Invoices.tsx` | `invoicePartialReturn.test.tsx` (12 اختبارًا) |
| **INV-13** — حجب "طلب تعديل" عن غير المصرح (شطر INV-01 الواجهي) | ✅ fixed | `InvoicesTable.tsx`، `Invoices.tsx` | `invoicePartialReturn.test.tsx::adjustment action visibility` |
| الكميات المرتجعة لكل بند غير متاحة في الـ API (سبب التأجيل السابق) | ✅ refuted | `invoice_adjustment_requests.py` (`GET /invoices/{invoice_id}/return-summary`) | `test_invoice_adjustment_guards.py::test_return_summary_reports_remaining_lines_and_refundable_balance` |
| سقف مبلغ الاسترداد على الخادم نفسه (لا الواجهة) | ✅ fixed | `invoice_adjustment_requests.py` (`_assert_refund_within_balance`) | `test_invoice_adjustment_guards.py::test_partial_return_above_refundable_balance_is_rejected_at_creation`، `::test_partial_return_rechecks_refundable_balance_at_approval` |

## التفاصيل

### ما كان موجودًا
- الخادم يدعم `partial_return` في `AdjustmentRequestCreate` (`invoice_adjustment_requests.py:37`)، ويتحقق من البنود والكميات المتبقية عند الإنشاء (`:190-226`) ويعيد التحقق منها تحت قفل الفاتورة عند الاعتماد (`:434-526`).
- حوار الواجهة كان يعرض ثلاثة أنواع فقط (خصم/طريقة دفع/إلغاء) في `ADJUSTMENT_TYPES`، فلا وسيلة لبناء `requested_values.lines`.
- الفاتورة تُرجع مشتقات الإرجاع المالي أصلًا من `_serialize_invoice` (`invoices.py:844-863`): `refunded_amount`، `net_paid_amount`، `balance_due` — بقرار INV-03 (لا صفوف دفع سالبة).

### ما نُفذ
1. **حقل المتبقي لكل بند (قراءة فقط):** `GET /invoices/{invoice_id}/return-summary` في `invoice_adjustment_requests.py` يعيد:
   - `paid_amount`، `refunded_amount`، `returnable_amount = max(paid - refunded, 0)`، `has_pending_request`.
   - لكل بند: `quantity`، `returned_quantity` (من `_approved_returned_quantities`)، `remaining_quantity`، `unit_price`.
   - لا يغيّر أي عقد مالي ولا يكتب شيئًا؛ يستخدم نفس الأرقام التي تستخدمها بوابات الطلب/الاعتماد. البوابة `require_cashier_manager_owner_read` (قراءة فقط، تشمل المحاسب كبقية مسارات القراءة).
2. **حوار الإرجاع الجزئي:** نوع رابع `partial_return` بأيقونة `RotateCcw`، يعرض:
   - القابل للإرجاع الآن، والمبلغ المدفوع/المرتجع سابقًا.
   - تحذير إن وُجد طلب معلق.
   - بنود الفاتورة بالأصل/المرتجع سابقًا/المتبقي، مع حقل كمية لكل بند (يُعطّل عند المتبقي صفر).
   - معاينة الاسترداد بنفس معادلة الخادم: `refund = total × Σ(unit_price × qty) / subtotal`، والمتبقي بعد الإرجاع.
   - نص يوضح أن المدير يراجع الطلب، والخادم يعيد فحص الكميات والمبلغ.
3. **التحقق قبل الإرسال:**
   - الكمية ≥ 1 لكل بند مضاف، ولا تتجاوز المتبقي من ملخص الخادم.
   - قيمة الاسترداد > 0.
   - قيمة الاسترداد ≤ المتبقي القابل للإرجاع (المدفوع − refunded) بهامش نصف سنت لتقريب المعاينة.
   - زر الإرسال معطّل حتى تتحقق الشروط (بما فيها انتظار تحميل الملخص لتفادي "متاح" غير حقيقي).
4. **الحوكمة:** إجراء "طلب تعديل" يُخفى في الجدول (ديسكتوب وموبايل) عن من لا يملك بوابة الكتابة: cashier/manager/admin/owner (`canRequestInvoiceAdjustment`)، ما يطابق `require_cashier_manager_owner_write` على الخادم ويحمي `ACCOUNTANT` القراءة فقط. الفحص أيضًا في `onRequestAdjustment` بالصفحة.
5. **الاستدعاء:** `invoiceService.getReturnSummary` جديد، والـ payload للإرجاع `{ lines: [{ invoice_item_id, quantity }] }` فقط (بدون `old_values` الميت).
6. **التحديث بعد النجاح:** لا يوجد TanStack Query في هذه الصفحة؛ `refreshAll()` (إعادة جلب القائمة + الملخص + عدّاد الطلبات المعلقة) هو مكافئ الـ invalidation. الحوار يُغلق ويُصفّر.
7. **i18n:** 19 مفتاحًا جديدًا في `adjustment.*` و`toasts.*` في `ar` و`en` بالتوازي الكامل، ورسائل أخطاء الخادم تظهر كما هي عبر `getApiErrorMessage`.
8. **حالات:** تحميل الملخص/خطؤه، خطأ التحقق inline، نجاح يُحدّث القوائم، وتعطيل الإدخال عند المتبقي صفر.

### سقف الخادم (تكملة INV-13)
الواجهة وحدها ليست ضمانًا: أي عميل يمكنه استدعاء الـ API مباشرة. لذلك:
- `_invoice_paid_amount` يجمع صفوف `invoice_payments` باستعلام مباشر (لا عبر العلاقة المخزّنة) و`_invoice_refunded_amount` يجمع حركات `invoice_return` غير الملغاة من دفتر النقد — نفس مشتقات الـ serializer.
- `_refundable_balance = max(paid - refunded, 0)`، و`_assert_refund_within_balance` يرفض `refund_total <= 0` أو `> refundable` بـ **400** ورسالة عربية تحمل القيمتين.
- **عند الإنشاء:** داخل `_validate_requested_change` بعد تطبيع البنود، تُحسب قيمة الاسترداد بنفس معادلة الاعتماد (`total × Σ(unit_price × qty) / subtotal`) وتُفحص. الكميات تُفحص مسبقًا مقابل `item.quantity - المعتمد سابقًا` (نفس حساب `/return-summary`).
- **عند الاعتماد:** تحت قفل صف الفاتورة، تُعاد الكميات والكمية المتبقية، ويُعاد حساب `refund_total` من الإجماليات الحالية، ثم يُفحص الرصيد **قبل** أي أثر على المخزون أو الولاء أو النقد. لو تغيّر المدفوع أو `refunded_amount` بين الإنشاء والاعتماد يُرفض الطلب (400) ويبقى معلقًا.
- لا تُكتب صفوف دفع سالبة ولا تُعدّل صفوف الدفع: الإرجاع يبقى حركة نقد خارجة (`invoice_return`) — قرار INV-03 محفوظ.

## الاختبارات المنفذة

### Backend (من `backend/`)

```text
.venv\Scripts\python.exe -m pytest tests/test_invoices.py tests/test_invoice_adjustment_guards.py -q
```

**النتيجة: 20 passed** (12 في `test_invoices.py` + 8 في `test_invoice_adjustment_guards.py`).

اختبارات تعديلات الفواتير الجديدة (3):
- `test_return_summary_reports_remaining_lines_and_refundable_balance`: بيع ثم إرجاع معتمد، ثم الملخص يعرض `returned=1`, `remaining=1`, `refunded=50`, `returnable=50`، و404 لفاتورة غير موجودة.
- `test_partial_return_above_refundable_balance_is_rejected_at_creation`: بعد خفض المدفوع إلى 30، إرجاع بقيمة 100 → 400 برسالة «تتجاوز»، وكمية 3 من بند أصله 2 → 400 برسالة الكمية.
- `test_partial_return_rechecks_refundable_balance_at_approval`: طلب صالح بقيمة 50، ثم خفض المدفوع إلى 10 قبل الاعتماد → 400، والفاتورة والمخزون بلا تغيير والطلب ما زال `pending`؛ وبعد إعادة المدفوع إلى 100 يُعتمد نفس الطلب → 200 والإجمالي 50.

تشغيل مساند للمسارات المالية المرتبطة:

```text
.venv\Scripts\python.exe -m pytest tests/test_invoice_void_reversal.py tests/test_refund_netting.py tests/test_shift_cash_refunds.py -q
```

**النتيجة: 6 passed.**

### Frontend (من `frontend/`)

لم تُلمس أي ملفات واجهة في تكملة سقف الخادم. آخر تشغيل (الجزء الأول):

```text
npx tsc --noEmit
npx vitest run src/test/invoicePartialReturn.test.tsx src/test/invoicesFeature.test.tsx \
  src/test/invoicesA11y.test.tsx src/test/invoicesPageLogic.test.tsx src/test/i18n.test.ts
```

**النتيجة: `tsc` exit 0، و5 ملفات / 37 اختبارًا ناجحًا** — منها 12 اختبارًا جديدًا في `invoicePartialReturn.test.tsx`:
- حوار يفتح ويعرض المتبقي من الخادم.
- منع الكمية التي تتجاوز المتبقي، وتمكين كمية صالحة.
- معاينة الاسترداد (100) والمتبقي بعده (50).
- إرسال ناجح: الـ payload الصحيح + إعادة جلب القائمة/الملخص/العدّاد.
- عدم استدعاء الـ API عند تجاوز المبلغ القابل للإرجاع.
- إخفاء إجراء التعديل عن الأدوار غير المصرح بها وإبقاؤه للصراف/المدير.
- دوال نقية: تصفية البنود، سقف الكمية، سقف المبلغ، وأدوار مقدمي الطلب.

## التراجع (Rollback)

لا migrations ولا تغييرات بيانات:

| الملف | التراجع |
|---|---|
| `backend/app/api/v1/endpoints/invoice_adjustment_requests.py` | حذف `GET /invoices/{invoice_id}/return-summary` و`_invoice_refunded_amount` واستيرادَي `func`/`CashTransaction`؛ وحذف `_invoice_paid_amount`/`_refundable_balance`/`_assert_refund_within_balance` واستيراد `InvoicePayment`، وإزالة استدعاءي الفحص من `_validate_requested_change` و`_apply_approved_request` (وإعادة استرجاع المخزون قبل حساب المال) |
| `backend/tests/test_invoice_adjustment_guards.py` | حذف الاختبارات الثلاثة الجديدة و`_sale_two_units` |
| `frontend/src/features/invoices/utils/partialReturn.ts` | حذف الملف وإزالته من `index.ts` |
| `frontend/src/features/invoices/components/InvoicesDialogs.tsx` | إزالة نوع `partial_return`، بنود الإرجاع، والحقول الجديدة من `AdjustmentDialogState` |
| `frontend/src/features/invoices/hooks/useInvoicesData.ts` | إزالة حالة الملخص/تأثير الجلب/فرع التحقق والـ payload |
| `frontend/src/features/invoices/components/InvoicesTable.tsx` | إزالة `canRequestAdjustment` والعودة لإظهار الإجراء دائمًا |
| `frontend/src/pages/cashier/Invoices.tsx` | إزالة `canRequestAdjustment` وتمرير خصائص الملخص |
| `frontend/src/services/invoiceService.ts` | حذف `getReturnSummary` |
| `frontend/src/features/invoices/utils/invoice.ts` | حذف المشتقات الجديدة وحقول `refunded_amount`/`net_paid_amount`/`balance_due` |
| `frontend/src/i18n/locales/{ar,en}/invoices.json` | حذف المفاتيح الجديدة (19 لكل لغة) |
| `frontend/src/test/invoicePartialReturn.test.tsx` | حذف الملف |
| `frontend/src/test/invoicesA11y.test.tsx` | إزالة `return_quantities` من حالة الحوار |

اختبارات الانحدار الإلزامية بعد أي تراجع: نفس أوامر pytest/vitest أعلاه.

## ملاحظات متبقية

- سقف الخادم أصبح مطبّقًا عند الإنشاء والاعتماد (400 برسالة عربية)، ولا يزال `/return-summary` هو المصدر الذي تعرضه الواجهة لنفس الأرقام.
- **خارج النطاق:** INV-04 (الإلغاء بعد إرجاع جزئي) وINV-05 (PDF قديم بعد التعديل) — الخادم يمسح `pdf_path` بعد كل تعديل معتمد، لكنهما قرارات تدقيق مستقلة.
- RTL منطقي في كل الإضافات (`ms/me/ps/pe`, `text-start/end`)، ولا نصوص عربية داخل `en` أو إنجليزية داخل `ar`.
