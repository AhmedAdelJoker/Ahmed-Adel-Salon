# IMPLEMENTATION BATCH 11 — Owner dashboard period & drill-down (OWNER-01, OWNER-02)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** واجهة `/owner` فقط — عقد الطلب ووضوح «بيانات فترة سابقة». لا تغيير في الخادم.

---

## 1) السبب الجذري

- **OWNER-01:** الرابط `?scope=employee&employeeId=7` كان يُرسل كما هو إلى `/owner/dashboard-stats` بمعامل `scope`، والـ endpoint يعامل `scope` كاسم فترة قديم (`owner.py:41-52`) → `employee` ليست فترة صالحة → 422 وشريط خطأ وقيم صفرية. فلترة الموظف أصلًا تتم عبر `employee_id`.
- **OWNER-02:** `placeholderData: keepPreviousData` يُبقي بيانات الفترة السابقة معروضة أثناء تحميل الجديدة، بينما العنوان يعرض اسم الفترة الجديدة، وزر تصدير اللقطة كان نشطًا → تصدير مختلط أو أصفار.

## 2) التغييرات (4 ملفات)

| الملف | التغيير |
|---|---|
| `frontend/src/features/reports-dashboard/hooks/useReportsDashboard.ts` | الطلب يرسل `{ employee_id, period }` فقط (حذف `scope`). إضافة `isStale: query.isPlaceholderData` إلى العائد. |
| `frontend/src/pages/owner/ReportsDashboard.tsx` | `busy` يشمل `isStale` (aria-busy + دوران أيقونة التحديث)؛ عنوان الصفحة يضيف «جارٍ تحديث بيانات الفترة...»؛ زر تصدير اللقطة يُعطَّل أثناء `isStale` مع tooltip، ودالة التصدير نفسها ترفض العمل في هذه الحالة. |
| `frontend/src/i18n/locales/{ar,en}/owner.json` | مفتاح `reports.refreshingPeriod`. |
| `frontend/src/test/ownerDashboardPeriod.test.tsx` **(جديد)** | اختباران: (1) `api.get` يُستدعى بـ `{employee_id:"7", period:"month"}` وبدون `scope`؛ (2) تبديل الفترة يُبقي الأرقام القديمة مع `isStale=true`، وعند وصول البيانات الجديدة يتغير الرقم ويصبح `false`. |

**لم يُنفذ:** OWNER-03 (عرض فشل/عدم توفر operating-summary) وOWNER-04 (تقادم `daily_rollups`) — تُطرح كدفعات منفصلة؛ الثانية تحتاج سياسة تحديث/backfill.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `vitest ownerDashboardPeriod.test.tsx` | **2 passed** |
| انحدار: `dashboardNoFakeNumbers + dashboardActivity + managerDashboard + i18n` | **18 passed** |
| `npm run typecheck` | ناجح |

## 4) التراجع

```powershell
git checkout -- frontend/src/features/reports-dashboard/hooks/useReportsDashboard.ts `
  frontend/src/pages/owner/ReportsDashboard.tsx `
  frontend/src/i18n/locales/ar/owner.json `
  frontend/src/i18n/locales/en/owner.json
Remove-Item frontend/src/test/ownerDashboardPeriod.test.tsx
```
