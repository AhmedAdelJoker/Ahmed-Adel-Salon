# INV-14 — المبالغ المالية نصوص عشرية في JSON الفواتير

| البند | القيمة |
|---|---|
| القرار | تحويل مبالغ واجهات الفواتير إلى نصوص عشرية، والواجهة تحسب بالوحدات الصغرى (cents) |
| السياق | `AUDIT_V3.1/PAGE_AUDITS/invoices.md` (INV-14)، `AUDIT_V3.1/AGENT_REPORTS/invoices-low-medium.md` |
| القاعدة | لا migrations، لا git، لا تثبيت حزم، لا dev servers، لا Playwright |
| الاختبارات | pytest: **151 passed** · vitest: **14 ملفًا / 111 اختبارًا** · `npx tsc --noEmit`: **exit 0** |

## الحصيلة

`INV-14` ✅ منفّذ على سطح الفواتير بالكامل. الخادم يبقى `Decimal` في كل الحساب، ويُسلسل
المال عند الحدود كنص عشري (`"123.45"`)، والواجهة تتحول إلى وحدات صغرى صحيحة عند
الاستقبال وتجمع/تطرح/تقسم بأعداد صحيحة، ثم تعرض بـ `Intl` عبر `formatCurrency`.
لا تغيير في الأعمدة أو قواعد البيانات، ولا في schemas المدخلات.

## الحقول المتغيرة (JSON)

| الاستجابة | الحقول | قبل | بعد |
|---|---|---|---|
| `_serialize_invoice` — مستخدمة في `GET /invoices`, `/invoices/today`, `/invoices/drafts`, `/invoices/{id}`, إنشاء/تحديث/إتمام المسودة | `subtotal_amount`, `discount_amount`, `points_redeemed`, `redemption_discount_amount`, `tax_rate`, `tax_amount`, `service_charge_amount`, `total_amount`, `refunded_amount`, `net_paid_amount`, `balance_due`, `payments[].amount`, `items[].unit_price`, `items[].total_price`, `items[].commission_amount` | float | نص عشري |
| `GET /invoices` — `summary` | `total`, `average` | float | نص عشري |
| `GET /invoices/archive/monthly` | `total_amount`, `paid_amount`, `refunded_amount` | float | نص عشري |
| `POST /invoices/archive/monthly/{ym}/close` | `total_amount` | float | نص عشري |
| `GET /invoices/{id}/return-summary` | `paid_amount`, `refunded_amount`, `returnable_amount`, `lines[].unit_price` | float | نص عشري |
| `POST /invoices/quote` (`InvoiceQuoteRead`) | كل حقول `Decimal` في الملخص والبنود + `approval_limit` | نصوص فعليًا عبر Pydantic | مثبّتة صراحةً بـ `DecimalString` |
| `POST /invoices/manual` (`InvoiceRead`) | حقول الفاتورة والبنود | نصوص فعليًا عبر Pydantic | مثبّتة صراحةً بـ `DecimalString` |
| لقطة تدقيق حذف المسودة (JSON داخلي في activity log) | `total_amount` | float | نص عشري |

**لم تتغير:** schemas المدخلات (`InvoiceManualCreate.discount_amount`, `split_payments[].amount`, `unit_price` …) تبقى `Decimal`؛ ولا أي حقل مالي في الرواتب/المصروفات/المواعيد/العملاء/لوحة التحكم/التقرير المالي؛ ولا أعمدة قاعدة البيانات.

## الملفات

### الباك إند
- `backend/app/core/money.py` **(جديد)** — `money_str(value)` مصدر واحد: `Decimal(str(value)).quantize(0.01)` ثم `str`.
- `backend/app/api/v1/endpoints/invoices.py` — `_serialize_invoice`، `summary`، أرشيف الأشهر و`change_percent`، `close_month`، لقطة حذف المسودة.
- `backend/app/api/v1/endpoints/invoice_adjustment_requests.py` — `return-summary`.
- `backend/app/schemas/invoice.py` — `DecimalString = Annotated[Decimal, PlainSerializer(..., when_used="json")]` على schemas الاستجابة فقط (`InvoiceItemRead`, `InvoiceRead`, `InvoiceQuoteLineRead`, `InvoiceQuoteRead`).
- الاختبارات: `test_invoices.py` (اختبار جديد للنصوص + تحديث الملخص والترتيب واللقطة)، `test_invoice_archive.py`, `test_invoice_adjustment_guards.py`, `test_invoice_void_reversal.py`, `test_invoice_quote.py`.

### الواجهة
- `frontend/src/features/invoices/utils/invoice.ts` — `type Money = string`، `moneyToCents`, `centsToMoney`, `moneyToNumber` (للعرض فقط), `addMoney`, `subtractMoney`, `moneyIsPositive`; وكل مساعدات المال (`invoiceTotal`, `invoiceSubtotal`, `invoiceDiscount`, `invoiceTaxAmount`, `itemTotal`, `itemUnitPrice`, `invoiceRefundedAmount`, `invoiceNetPaid`, `invoiceReturnableAmount`) ترجع/تتعامل مع `Money`. `invoiceTaxRate` يبقى رقمًا لأنه نسبة لا مبلغ.
- `frontend/src/features/invoices/utils/partialReturn.ts` — معاينة الإرجاع والتحقق منها بالوحدات الصغرى، وقسمة `total × returned ÷ subtotal` بـ `BigInt` بتقريب half-to-even مطابق لـ `Decimal.quantize` على الخادم.
- `frontend/src/features/invoices/hooks/useInvoicesData.ts` — `DEFAULT_SUMMARY` نصوص، CSV بلا `toFixed` على نصوص، فحص الخصم والإرجاع بالسنت.
- `frontend/src/features/invoices/components/InvoicesTable.tsx`, `InvoicesDialogs.tsx`, `printSelected.ts`.
- `frontend/src/features/invoice-archive/{types.ts, hooks/useInvoiceArchive.ts, components/ArchiveSummaryCards.tsx}` — `total_amount` من الخادم نصًا؛ كل الجمع/المتوسط/المقارنة/ارتفاع المخطط بالسنت.
- `frontend/src/features/customers/hooks/useCustomerDetailPage.ts`, `components/CustomerDetails360.tsx`, `components/CustomerInvoicesTab.tsx` — جمع «المدفوع» بالسنت.
- `frontend/src/features/pos/types.ts`, `frontend/src/features/cashier-dashboard/types.ts` — أنواع حقول مبالغ الفواتير `number | string`.
- `frontend/src/features/operational-reports/components/DayInvoicesDialog.tsx`, `frontend/src/features/reports/components/EmployeeInvoiceDialog.tsx`.
- `frontend/src/pages/cashier/POS/components/RecentInvoicesDialog.tsx`.
- الاختبارات: `frontend/src/test/invoiceMoney.test.ts` **(جديد، 10 اختبارات)** + تحديث fixtures في `invoicePartialReturn.test.tsx`, `invoiceArchiveFilters.test.tsx`, `invoiceArchiveMonthRow.test.tsx`, `invoiceArchivePdf.test.tsx`.

لا نصوص UI جديدة، لذلك لم تُعدّل ملفات i18n؛ التخطيط الحالي يستخدم خصائص منطقية ولا تغيير بصريًا.

## الاختبارات قبل/بعد

```text
# Backend (15 ملفًا: فواتير/تعديلات/أرشيف/ورديات/ملخص يومي/POS/مرتجعات)
قبل: الأساس أخضر (تقرير invoices-low-medium: 136 passed على مجموعة مشابهة)
بعد: 151 passed, 0 failed   (منها test_list_invoices_money_is_decimal_strings الجديد)

# Frontend
قبل: 7 ملفات / 59 اختبارًا (تقرير invoices-low-medium) + tsc أخضر
بعد: 14 ملفًا / 111 اختبارًا passed + npx tsc --noEmit exit 0
```

اختبارات `invoiceMoney.test.ts` تثبت: `0.1 + 0.2 !== 0.3` بينما `addMoney("0.10","0.20") === "0.30"`، جمع سلسلة كاملة يظل `"1.00"`، تحويل النص/الرقم القديم إلى سنتات، رفض القيم غير الصالحة (`""`, `"12,5"`, `"abc"`, `NaN`) بإرجاع `null`، تنسيق السالب، وتحويل `0.015` إلى `"0.02"` و`0.005` إلى `"0.00"` (half-to-even مثل الخادم).

## ما تبقى (خارج أو حدود النطاق)

- وحدات أخرى ما زالت تُسلسل `Decimal` كـ float (لوحة التحكم، drilldown مالي، رواتب، مصروفات، مواعيد، عملاء، ملخص يومي). خارج نطاق INV-14، والواجهة تتحمل الاثنين عبر اتحادات `number | string`.
- `lib/print/receipt.ts` و`SuccessOverlay` و`CheckoutBar` و`lib/offline/invoiceQueue` ما زالت تحوّل قيمة مفردة إلى `Number` للعرض/المقارنة الواحدة؛ كانت تعمل بالنصوص أصلًا (quote كان نصًا قبل التغيير) ولا يوجد فيها جمع مبالغ. تحويلها إلى cents تحسين لاحق.
- `InvoicePaymentRead` schema غير مستخدم في أي endpoint، وبقي `Decimal`.
- `InvoiceRecord` في الواجهة يبقى اتحاد `number | string` للحقول القديمة بسبب استمرار وحدات أخرى بأرقام JSON.
- لم يُختبر السلوك في متصفح حقيقي (ممنوع Playwright في هذه المهمة)؛ التغطية من vitest + tsc + pytest.

## التراجع (Rollback)

لا migrations ولا تغييرات بيانات، فالتراجع إعادة الملفات المذكورة وحدها. ملاحظة ترتيب:
- **الواجهة الجديدة مع باك إند قديم:** آمنة — مساعدات المال تقبل الأرقام القديمة.
- **باك إند جديد مع واجهة قديمة:** غير آمن على مسارات الجمع (أرشيف الأشهر، طباعة المحدد، معاينة الإرجاع) لأن `+` على نص يلصق القيم؛ تراجع الاثنين معًا.
