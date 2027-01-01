# IMPLEMENTATION BATCH 20 — Derived refunded amount (INV-03)

**التاريخ:** 2026-12-16
**الاعتماد:** قرار المستخدم: **حقل `refunded_amount` مشتق** للعرض والتقارير، دون المساس بصفوف الدفع التاريخية.
**النطاق:** تسلسل الفواتير + الملخص المالي. لا schema ولا migration.

---

## 1) السبب الجذري

بعد اعتماد إرجاع جزئي: الإجمالي يقل، صفوف `invoice_payments` تبقى (العميل دفعها فعلًا)، والمبلغ المرجع موجود فقط كحركة نقدية `invoice_return`. النتيجة:
- المتبقي المحسوب كـ `total − paid` يصبح سالبًا (مثال: 50 − 100 = −50).
- في التقارير `collected` يتجاوز `revenue`، و`outstanding` كان يُخفيه `max(0, ...)`.

## 2) التغييرات (4 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/invoices.py` | `_refunded_amounts(db, ids)` استعلام مجمّع واحد (تفادي N+1) لحركات `invoice_return` غير الملغاة. `_serialize_invoice` يقبل `refunded_amount` ويضيف: `refunded_amount`، `net_paid_amount` (المدفوع − المرجع)، `balance_due` (الإجمالي − المدفوع + المرجع). طُبق على قائمتي الفواتير والتفاصيل. |
| `backend/app/services/financial_summary.py` | `_refunded_for_period` بحركات النقد في نافذة التقارير؛ `collected` أصبح صافيًا (المحصّل − المرجع)، وأُضيف حقل `refunded`، و`outstanding = max(0, revenue − net_collected)`. |
| `backend/tests/test_invoice_void_reversal.py` | بعد الإرجاع: `refunded_amount=50`, `net_paid_amount=50`, `balance_due=0` من `GET /invoices/{id}`. |
| `backend/tests/test_refund_netting.py` **(جديد)** | فاتورة 60 + دفعة 100 + إرجاع 40 → revenue 60، refunded 40، collected 60، outstanding 0. |

**ملاحظة:** المرجع يُقاس بتاريخ الحركة النقدية نفسها، فيظهر في الفترة التي خرج فيها المال حتى لو كانت الفاتورة في شهر سابق.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_refund_netting.py test_invoice_void_reversal.py` | **3 passed** |
| انحدار: `test_financial_summary.py test_invoice_archive.py test_pos_cashier_contract.py` | **40 passed** |

## 4) التراجع

```powershell
git checkout -- backend/app/services/financial_summary.py `
  backend/app/api/v1/endpoints/invoices.py `
  backend/tests/test_invoice_void_reversal.py
Remove-Item backend/tests/test_refund_netting.py
```

## 5) المتبقي
- REC-05 (ربط التذكرة بالموعد) — الدفعة التالية.
