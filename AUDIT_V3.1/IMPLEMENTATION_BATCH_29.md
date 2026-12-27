# IMPLEMENTATION BATCH 29 — Honest approval-center counters (APPR-07)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم.
**النطاق:** `/approvals` — عدّادات مركز الموافقات ومؤشرات SLA.

---

## 1) السبب الجذري

1. حقل واحد (`total`) كان يُكتب من مصدرين: `fetchTab` (إجمالي **مفلتر** للصفحة) و`probeCounts` (إجمالي **كامل** من summary) → شارة التاب و«إجمالي المعلق» يتذبذبان حسب آخر طلب، ويكذبان عند وجود فلتر.
2. «متأخر SLA» و«أقدم طلب» كانا يُحسبان من `queueRows` = صفحة واحدة (20 صفًا كحد أقصى) → طلب متأخر في صفحة 2 يظهر «0 متأخر».
3. الترقيم كان يستخدم نفس الحقل الملوّث بدل إجمالي النتائج المفلترة.

## 2) التغييرات (5 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/approvals.py` | `/approvals/summary` يعيد فوق العدادات لكل طابور: `overdue` (عدد المتأخر عن SLA) و`oldest` (أقدم `created_at` ISO) من نفس استعلام الـ UNION. مفاتيح إضافية متوافقة خلفيًا. |
| `backend/tests/test_approvals_summary.py` | تحديث اختبار العقد للشكل الجديد + اختبار أن طلبًا قديمًا (3 أيام) يُحتسب overdue ويظهر أقدم تاريخ له. |
| `frontend/src/features/approvals/types.ts` | `TabState`: `total` (كامل، من summary)، `resultTotal` (مفلتر)، `overdue`، `oldestAt`. |
| `frontend/src/features/approvals/useApprovalQueues.ts` | `fetchTab` يكتب `resultTotal` فقط؛ `probeCounts` يكتب `total/overdue/oldestAt` من summary. |
| `frontend/src/pages/owner/ApprovalsPage.tsx` | بطاقات: إجمالي المعلق (مجموع الكامل)، الطابور النشط (الكامل)، متأخر SLA وأقدم طلب من الـ summary للطابور النشط؛ الترقيم وعدّاد الجدول من `resultTotal`. إزالة الحسابات من الصفحة.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest tests/test_approvals_summary.py` | **8 passed** |
| `vitest src/test/approvalsPage.test.tsx` | **7 passed** |
| `tsc --noEmit` | ناجح |

## 4) التراجع

```powershell
git checkout -- backend/app/api/v1/endpoints/approvals.py `
  backend/tests/test_approvals_summary.py `
  frontend/src/features/approvals/types.ts `
  frontend/src/features/approvals/useApprovalQueues.ts `
  frontend/src/pages/owner/ApprovalsPage.tsx
```
