# IMPLEMENTATION BATCH 6 — Month lock correctness (INV-02) & discount governance (APPR-04)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** قفل الشهر في مساري تعديلات الفواتير واعتماد الخصومات، ورفض الخصم الأكبر من الفاتورة بدل قصّه بصمت. لا تغيير في مصفوفة الأدوار.

---

## 1) السبب الجذري

- **INV-02:** `_month_is_locked` كان يقارن `MonthClosure.year/month` مع `invoice.created_at.year/month` الخام، و`created_at` مخزّن UTC. فاتورة 00:30 بتوقيت الصالون تقع في الشهر UTC السابق → إما تعديل يمر على شهر مقفل، أو تعديل مشروع يُرفض. الملف `invoices.py` كان يعالج المشكلة صراحةً (`utc_to_salon_naive`) بينما مسار التعديلات لم يكن.
- **APPR-04:** مسار اعتماد الخصومات (`discount_approvals.approve`) لم يكن يفحص `MonthClosure` إطلاقًا، وكان يقصّ المبلغ المطلوب إلى subtotal بصمت (الموافق يرى رقمًا والتعديل يسجّل غيره).

## 2) التغييرات (4 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/invoice_adjustment_requests.py` | `_month_is_locked` يحوّل `as_utc_naive(created_at)` ثم `utc_to_salon_naive` قبل استخراج السنة/الشهر. |
| `backend/app/api/v1/endpoints/discount_approvals.py` | فحص قفل الشهر (بنفس التحويل) قبل اعتماد الخصم → 409؛ ورفض المبلغ الأكبر من subtotal → 400 مع `rollback` لحالة الطلب كي يبقى قابلًا للمراجعة. |
| `backend/tests/test_discount_approvals.py` | فاتورة الاختبار لها subtotal حقيقي (200) بدل صفر. |
| `backend/tests/test_month_lock_timezone.py` **(جديد)** | 4 اختبارات: فاتورة 00:30 أول نوفمبر + قفل نوفمبر → رفض؛ 00:30 أول ديسمبر (ما زال 30 نوفمبر UTC) + قفل نوفمبر → سماح؛ اعتماد خصم في شهر مقفل → 409؛ خصم 150 على فاتورة 100 → 400 والطلب يبقى pending والفاتورة بلا تغيير. |

**لم يُنفذ:** دمج/تفسير الخصم السابق عند اعتماد خصم جديد (يستبدله حاليًا) — قرار مالك في دلالة الخصم (إضافي أم نهائي)، موثق في `PAGE_AUDITS/approvals.md` APPR-04.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_month_lock_timezone.py test_discount_approvals.py test_invoice_void_reversal.py` | **7 passed** |
| انحدار: `test_p0_security_regressions.py test_invoice_archive.py test_approvals_summary.py test_daily_summary.py` | **82 passed** |

## 4) التراجع

```powershell
git checkout -- backend/app/api/v1/endpoints/invoice_adjustment_requests.py `
  backend/app/api/v1/endpoints/discount_approvals.py `
  backend/tests/test_discount_approvals.py
Remove-Item backend/tests/test_month_lock_timezone.py
```

لا تغييرات schema ولا بيانات.
