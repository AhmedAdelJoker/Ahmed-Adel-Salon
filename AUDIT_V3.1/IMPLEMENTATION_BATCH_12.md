# IMPLEMENTATION BATCH 12 — Operating-summary loading state (OWNER-03)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل يلا»).
**النطاق:** خطاف ملخص التشغيل في لوحة المالك فقط.

---

## 1) السبب الجذري

`useOperatingSummary` كان يحسب `failures` كـ `!summary || summary.x === null`. أثناء التحميل الأولى `summary` يساوي `null`، فتُعلن كل الأقسام «غير متاحة» بدل «قيد التحميل» — فتعرض `DayStatusBar` و`RevenueSparkline` و`RankingTable` رسالة الفشل في أول ثانية من كل فتح للصفحة.

## 2) التغيير (ملفان)

| الملف | التغيير |
|---|---|
| `frontend/src/features/reports-dashboard/hooks/useOperatingSummary.ts` | `unavailable = !summary && !query.isLoading`؛ وكل قسم يصبح غير متاح فقط بعد انتهاء التحميل (أو عند `null` صريح من الخادم بعد الوصول). أخطاء إعادة الجلب الخلفي تبقى كما هي. |
| `frontend/src/test/cockpitPanels.test.tsx` | اختبار جديد: أثناء الطلب الأول (promise معلّق) كل `failures` = false؛ الاختباران القائمان (قسم واحد فاشل، وفشل كامل) ما زالا يثبتان السلوك بعد التحميل. |

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `vitest cockpitPanels.test.tsx` | **21 passed** |
| `npm run typecheck` | ناجح |

## 4) التراجع

```powershell
git checkout -- frontend/src/features/reports-dashboard/hooks/useOperatingSummary.ts `
  frontend/src/test/cockpitPanels.test.tsx
```
