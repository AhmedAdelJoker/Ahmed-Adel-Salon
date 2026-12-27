# IMPLEMENTATION BATCH 27 — Separation of duties (APPR-05/06)

**التاريخ:** 2026-12-16
**الاعتماد:** قرار المستخدم: **Owner/Admin للمال، Manager للتشغيل**.
**النطاق:** حراس قرارات الموافقات في الخادم + انعكاس المصفوفة في أزرار الواجهة.

---

## 1) المصفوفة المعتمدة

| الطابور | من يعتمد | ملاحظات |
|---|---|---|
| الخصومات | Owner / Admin / Manager | حوكمة يومية |
| تعديلات الفواتير | Owner / Admin / Manager | كما هي |
| المصروفات (اعتماد/رفض) | Owner / Admin | مال مباشر |
| الرواتب (تدقيق/إلغاء) | Owner / Admin | قرار مالي لا رجعة فيه |
| تعديلات المصروفات | مرحلتان: Manager ثم Owner/Admin | كما هي |
| المحاسب | قراءة/تقارير فقط | لا قرارات مالية |

## 2) التغييرات (5 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/deps.py` | بوابتان مسماتان: `require_payroll_decider` (owner/admin) و`require_discount_approver` (owner/admin/manager). |
| `backend/app/api/v1/endpoints/payroll.py` | `audit` و`cancel` بقت `require_payroll_decider` بدل `require_owner_or_manager` (التي كانت تشمل المحاسب والمدير). |
| `backend/app/api/v1/endpoints/discount_approvals.py` | `approve` و`reject` بقت `require_discount_approver` بدل `require_owner_or_manager` (منع المحاسب من الاعتماد). |
| `backend/tests/test_approval_sod.py` **(جديد)** | المحاسب يُرفض على اعتماد الخصم وعليه الطلب يبقى متاحًا للمدير الذي ينجح؛ المدير والمحاسب يُرفضان على تدقيق/إلغاء الرواتب والمالك ينجح. |
| `frontend/src/pages/owner/ApprovalsPage.tsx` | `canDecide`/`blockedReason` بقت تعكس المصفوفة: `requesterOf` لكل طابور (maker-checker)، منع مراجعة النفس، Owner/Admin للمصروفات والرواتب، وOwner/Admin/Manager للخصومات والتعديلات، مع سبب واضح للتعطيل. |

**قرارات لم تُنفذ:** توليد `capabilities` من الخادم لكل صف (الحل النهائي في APPR-05) — الواجهة الآن تعكس البوابات نفسها، وهي تغطية كافية للدفعات الحالية.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_approval_sod.py test_discount_approvals.py test_payroll_management.py test_manager_approval_tokens.py` | **22 passed** |
| `vitest approvalsPage.test.tsx` | **7 passed** |
| `tsc --noEmit` | ناجح |

## 4) التراجع

```powershell
git checkout -- backend/app/api/deps.py `
  backend/app/api/v1/endpoints/payroll.py `
  backend/app/api/v1/endpoints/discount_approvals.py `
  frontend/src/pages/owner/ApprovalsPage.tsx
Remove-Item backend/tests/test_approval_sod.py
```
