# تقرير تنفيذ: OWNER-06 وOWNER-07 (لوحة المالك)

> **النطاق:** `backend/app/services/owner_dashboard.py`، `backend/app/schemas/dashboard.py`، `frontend/src/pages/owner/ReportsDashboard.tsx`، `frontend/src/features/reports-dashboard/**`، والاختبارات المرتبطة.
> **المرجع:** `AUDIT_V3.1/PAGE_AUDITS/owner-dashboard.md` §15 (سجل المشكلات).
> **التاريخ:** 2026-12-18.
> **الحالة:** OWNER-06 وOWNER-07 منفَّذان. لم يُمَس أي بند منفَّذ سابقًا (OWNER-01/02/03/05/09/10/11/12/14/15/16).

---

## OWNER-06 · أسماء أيام عربية ثابتة من الخادم في واجهة en · [Verified] · Medium · منفَّذ

### السبب الجذري
التوطين كان يحدث في طبقة الخادم: `build_dashboard_stats` يبني سلسلة `weekly_data` بأسماء أيام عربية من `weekday_map`، والاحتياطي لاسم الخدمة في `service_distribution` كان النص العربي `"خدمة"`. الواجهة تعرض هذه القيم كما هي، فتظهر أيام عربية في واجهة إنجليزية وفي تصدير CSV.

### الإصلاح
- `owner_dashboard.py`: كل صف أسبوعي صار يحمل `date` (ISO `YYYY-MM-DD`) بجانب `name` القديم، في المسار الرئيسي ومسار الاحتياط. الحقل `date` موجود أصلًا في `WeeklyDataRowRead`، فالعقد إضافي فقط ولم يُكسر أي عميل قديم.
- `owner_dashboard.py`: احتياطي الخدمة صار رمزًا ثابتًا `"unknown"` بدل النص العربي `"خدمة"`.
- `utils.ts`: دالة `weeklyDayLabel(row, locale)` توطّن اليوم من `date` عبر `Intl.DateTimeFormat` (بـ `timeZone: "UTC"` لتفادي انزياح اليوم)، وتعود إلى `name` فقط عند غياب `date` (حمولة قديمة).
- `RevenueChart.tsx`: محاور المخطط والجدول البديل (sr-only) تستخدم `label` الموطَّن بدل `name` الخام.
- `ReportsDashboard.tsx`: صفوف `weekly_data` في CSV تستخدم `weeklyDayLabel` بالتوقيت المحلي للغة.
- `constants.ts`: `WeeklyRow.date?: string`.

### الملفات
- `backend/app/services/owner_dashboard.py`
- `backend/app/schemas/dashboard.py` (تعليق توضيحي فقط على `WeeklyDataRowRead`)
- `frontend/src/features/reports-dashboard/utils.ts` · `index.ts` · `constants.ts`
- `frontend/src/features/reports-dashboard/components/RevenueChart.tsx`
- `frontend/src/pages/owner/ReportsDashboard.tsx`
- `backend/tests/test_owner_dashboard_stats.py` (اختباران جديدان)
- `frontend/src/test/ownerReportsDashboard.test.tsx` (اختباران جديدان)

### الاختبارات والنتائج
- `test_weekly_rows_carry_the_iso_day_beside_the_legacy_name`: الصفوف السبعة تحمل تواريخ آخر 7 أيام بترتيبها، و`name` ما زال موجودًا للعملاء القدامى.
- `test_unnamed_service_slice_uses_a_code_not_arabic_text`: فاتورة بخدمة اسمها فارغ → الشريحة `{"name": "unknown", "value": 100}` وليست `"خدمة"`.
- `localizes the chart table from the ISO date, not the server's Arabic name`: الصف `2026-12-12` يظهر «السبت» في ar ثم "Sat" في en بعد تبديل اللغة، ولا يبقى «السبت».
- `keeps the legacy name when an older payload has no date`: صف بلا `date` يبقى باسمه القديم.

### التراجع
إزالة `"date"` من صفوف `weekly_data`، وإعادة `"خدمة"` كاحتياطي، وحذف `weeklyDayLabel` واستخداماتها، وحذف الاختبارات الأربعة. لا تغيير في المخطط أو قاعدة البيانات.

---

## OWNER-07 · فشل عدّ العملاء الجدد يُرجع 0 · [Verified] · Medium · منفَّذ

### السبب الجذري
كتلة عدّ العملاء الجدد في `build_dashboard_stats` كانت تبتلع الاستثناء وتعيد `newCustomersThisWeek = 0`، فيظهر «0 عملاء جدد» كأنه قياس ناجح بينما الاستعلام فشل. الواجهة بدورها كانت تحوّل `null/undefined` إلى 0 في لوحتين (`?? 0`).

### الإصلاح
- `owner_dashboard.py`: عند الفشل تُعاد `None` (مع تعليق يوضح أن «غير معروف» ≠ «صفر»)، والقيمة الناجحة تبقى `int`.
- `schemas/dashboard.py`: `newCustomersThisWeek: int | None = None` ليقبل العقد القيمة `null`.
- `useReportsDashboard.ts`: القيمة `null` تُحفظ عند الدمج مع `DEFAULT_STATS` بدل إسقاطها.
- `ReportsDashboard.tsx`: `MiniPanel` يستقبل القيمة كما هي؛ تعرض «—» للقيمة غير المعروفة.
- `SmartInsights.tsx`: عند `null` تعرض «تعذّر الحساب» بدل «0 عميلًا جديدًا».

### الملفات
- `backend/app/services/owner_dashboard.py`
- `backend/app/schemas/dashboard.py`
- `frontend/src/features/reports-dashboard/constants.ts` · `hooks/useReportsDashboard.ts` · `components/SmartInsights.tsx`
- `frontend/src/pages/owner/ReportsDashboard.tsx`
- `backend/tests/test_owner_dashboard_stats.py` (اختباران جديدان)
- `frontend/src/test/ownerReportsDashboard.test.tsx` · `frontend/src/test/ownerDashboardPeriod.test.tsx` (اختبار لكل منهما)

### الاختبارات والنتائج
- `test_failed_new_customers_count_is_null_not_zero`: تعطيل استعلام `Customer` داخل الخدمة → الاستجابة `newCustomersThisWeek: null` (يمر عبر `OwnerDashboardStatsRead`).
- `test_new_customers_count_is_measured_when_the_query_works`: عميل جديد واحد → `1` (لا يتأثر المسار الناجح).
- `renders an em dash and says it could not calculate instead of 0`: الصفحة تعرض «—» في صف «عملاء جدد (آخر 7 أيام)» و«تعذّر الحساب» في الرؤى.
- `keeps a null new-customers count as unknown instead of dropping it to 0`: الـ hook يعيد `null` لا `undefined`.

### التراجع
إعادة `newCustomersThisWeek = 0` عند الفشل، وإعادة `newCustomersThisWeek: int = 0` في المخطط، وإزالة حفظ `null` في الـ hook، وإعادة `?? 0` في الصفحة و`SmartInsights`، وحذف الاختبارات الأربعة.

---

## التحقق العام

### الاختبارات (مستهدفة فقط، بلا سويتة كاملة)
```
backend:
  .\.venv\Scripts\python.exe -m pytest tests/test_owner_dashboard_stats.py tests/test_owner_cockpit_hardening.py -q
    → 12 passed (4 جديدة + 8 قائمة)

frontend:
  npx vitest run src/test/ownerReportsDashboard.test.tsx src/test/ownerDashboardPeriod.test.tsx src/test/cockpitPanels.test.tsx
    → 3 files, 41 passed
  npx tsc --noEmit
    → 0 errors
```

### التحقق من التعديلات على القرص
بعد الانتهاء فُحصت علامات الإصلاح كلها على القرص: `"date": day_key` و`"date": day_date.isoformat()` و`r.service_name or "unknown"` و`newCustomersThisWeek: int | None` و`newCustomersThisWeek = None` في الخادم، و`newCustomersThisWeek: int | None = None` في المخطط، و`weeklyDayLabel` واستخداماها و`dataKey="label"` و`key === "newCustomersThisWeek"` و`newCustomersThisWeek == null` واختبارات ar/en في الواجهة. كلها موجودة ولم تُعَد أي ملفات إلى حالتها القديمة.

### ما لم يُشغَّل
لا سويتة كاملة، لا dev server، لا migrations، لا تثبيت حزم، ولا أي عملية git معدِّلة.
