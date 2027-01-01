# تنفيذ بنود لوحة المالك المتبقية (OWNER-17 … OWNER-31)

| الحقل | القيمة |
|---|---|
| الصفحة | `/owner` — لوحة المالك / التقارير الإحصائية |
| المصدر | `AUDIT_V3.1/PAGE_AUDITS/owner-dashboard.md` — سجل المشكلات |
| التاريخ | 2026-12-19 |
| الحالة | منفّذ ومُختبَر للبنود `Verified` الواقعة داخل النطاق المسموح |
| خارج التنفيذ | OWNER-04/08/13/32 (`Likely`، تُركت حسب التعليمات) — OWNER-24/28 وجزء من OWNER-29 (ملفات خارج النطاق) |

> **ملاحظة بيئة:** أُعيد تشغيل الخادم في منتصف الجلسة. بعد إعادة التشغيل تم التحقق من كل تعديل على القرص (23 فحصًا) وكلها موجودة؛ لم تُفقد أي تعديلات.

---

## البنود المنفّذة

### OWNER-17 — ثلاثة مصادر استطلاع متزامنة

- **السبب الجذري:** المسح العام في `App.tsx` (60 ثانية) + `refetchInterval: 60_000` داخل استعلامي اللوحة + مؤقّت يدوي لبطاقة التنبيهات = كل دورة تحديث تُنفَّذ مرتين أو ثلاثًا.
- **التغيير:**
  - `frontend/src/features/reports-dashboard/hooks/useReportsDashboard.ts` — حُذف `refetchInterval`.
  - `frontend/src/features/reports-dashboard/hooks/useOperatingSummary.ts` — حُذف `refetchInterval`.
  - `frontend/src/features/reports-dashboard/hooks/useNeedsAttention.ts` — أُعيدت كتابته على `useQuery` (مفتاح تحت `["dashboard", …]`: `["dashboard", "needs-attention", limit]`) بدل `useState` + `useAutoRefresh`، فصار المسح العام هو مصدر التحديث الوحيد (staleTime = `OWNER_STALE_MS`).
  - `frontend/src/pages/owner/ReportsDashboard.tsx` — تحديث تعليق «ملكية الحداثة» ليعكس أن المسح العام هو المصدر الوحيد.
- **الاختبار:** `frontend/src/test/needsAttention.test.tsx` حُدّث ليلفّ البطاقة بـ`QueryClientProvider` (retry: false) مع الحفاظ على كل الحالات القديمة.
- **النتيجة:** ناجح (11/11 في الملف).
- **التراجع:** إعادة `refetchInterval: 60_000` للسطرين، وإعادة نسخة الـhook السابقة (useAutoRefresh) من git.

### OWNER-18 — مفتاح صف الجدول بالاسم

- **السبب الجذري:** `key={row.name}` رغم توفر `id` من الخادم → مفاتيح React مكررة عند تشابه أسماء الموظفين.
- **التغيير:** `frontend/src/features/reports-dashboard/components/RankingTable.tsx` — `key={row.id ?? row.name}`.
- **الاختبار:** `ownerReportsDashboard.test.tsx` — صفّان بنفس الاسم ومعرّفين مختلفين لا يُنتجان تحذير «same key» من React.
- **النتيجة:** ناجح.
- **التراجع:** إعادة `key={row.name}`.

### OWNER-19 — كود ميت وتصدير غير مستخدم

- **السبب الجذري:** `QuickActions` و`formatStatValue` مُصدَّران بلا أي مستهلك في التطبيق (المستهلك الوحيد اختبارات)، و`formatStatValue` يحوّل المال بعملة EGP مثبتة بدل المنسّق المشترك.
- **التغيير:**
  - `frontend/src/features/reports-dashboard/utils.ts` — `formatStatValue` يستخدم `formatCurrency` من `lib/core/utils` بدل `Intl.NumberFormat` بعملة ثابتة (وحُذفت الاستيرادات التي لم تعد مستخدمة).
  - `frontend/src/features/reports-dashboard/index.ts` و`components/index.ts` — حُذف تصدير `QuickActions` و`formatStatValue`.
  - `frontend/src/features/reports-dashboard/components/QuickActions.tsx` — حُذف المكوّن (الكود الميت).
  - `frontend/src/test/quickActionsFromRegistry.test.tsx` — أُعيدت كتابته ليثبّت سلوك `getQuickNavItems` في الـroute registry (تغطية العمليات اليومية ومفاتيح فريدة) بعد حذف المكوّن.
  - **ملاحظة:** ادعاء التقرير أن مفاتيح `ui.quickAccess*` مفقودة من owner namespace لا ينطبق حاليًا: المكوّن كان يقرأ من namespace `routes` والمفاتيح موجودة هناك (`ar/routes.json:158-159`, `en/routes.json:158-159`). لم تُحذف أي مفاتيح i18n.
- **الاختبار:** `quickActionsFromRegistry.test.tsx` (نسخة registry-only) و`occupancyIsNotFabricated.test.ts` (يثبت أن `formatStatValue` يحافظ على فرق null ≠ 0).
- **النتيجة:** ناجح. `tsc --noEmit` نظيف (لا استيراد متبقٍ للمكوّن المحذوف).
- **التراجع:** استعادة `QuickActions.tsx` وملف الاختبار الأصلي والتصديرات من git، وإعادة كتلة `Intl.NumberFormat` القديمة.

### OWNER-20 — ETag يُرسل ولا يُقرأ

- **السبب الجذري:** الترويسة تُضاف في `owner.py`/`owner_operating.py` بينما `If-None-Match` لا يُقرأ أبدًا، و`Request` غير مستخدم.
- **التغيير:**
  - `backend/app/api/v1/endpoints/owner.py` و`owner_operating.py` — helper `_with_etag`: عند مطابقة `If-None-Match` للـETag المحسوب تُعاد `304` بلا جسم (مع `ETag`)، وإلا تُضاف الترويسة ويُعاد الجسم كما كان. لا يُرسل `304` إلا لمن طلبه صراحة، لذا axios في الواجهة لا يستقبله أبدًا (نفس قرار `dashboard.py:63-79` الموثّق).
  - حُدّثت وثيقة الوحدة في `owner.py`.
- **الاختبار:** `backend/tests/test_owner_dashboard_stats.py::test_etag_is_revalidated_with_if_none_match` و`test_owner_operating_summary.py::test_etag_is_revalidated_on_the_operating_summary` (304 مع تطابق، 200 مع عدم تطابق، جسم فارغ).
- **النتيجة:** ناجح.
- **التراجع:** حذف الاستدعاءات وإعادة `response.headers["ETag"] = …; return payload`.

### OWNER-21 — زر التصدير على الموبايل بلا اسم وصولي

- **السبب الجذري:** نص الزر داخل `hidden sm:inline`، فلا اسم له على الشاشات الصغيرة.
- **التغيير:** `frontend/src/pages/owner/ReportsDashboard.tsx` — `aria-label={tDash("shared.exportSnapshot")}` على الزر.
- **الاختبار:** `ownerReportsDashboard.test.tsx` — الزر موجود باسمه الوصولي «تصدير لقطة» على كل عرض.
- **النتيجة:** ناجح.
- **التراجع:** حذف `aria-label`.

### OWNER-22 — أولوية التنبيه باللون فقط + لا مؤشر تركيز

- **السبب الجذري:** الأولوية لا تُعرض إلا كلون نقطة، وصف التنبيه زر بلا `focus-visible`.
- **التغيير:** `frontend/src/features/reports-dashboard/components/NeedsAttention.tsx`:
  - اسم وصولي لكل صف: `aria-label="<الأولوية>: <العنوان>"` عبر مفاتيح `needsAttention.high/medium/low` الموجودة، والنقطة صارت `aria-hidden`.
  - `focus-visible:ring-2 ring-inset ring-accent/60` على الزر، و`text-right` → `text-start`.
- **الاختبار:** `needsAttention.test.tsx` — الصف يُعثر عليه باسمه الوصولي `/حرجة/` ويحمل صنف حلقة التركيز.
- **النتيجة:** ناجح.
- **التراجع:** إعادة نسخة الزر السابقة من git.

### OWNER-23 — تسلسل العناوين يتخطى h4

- **السبب الجذري:** `InsightCard` يستخدم `h5` تحت `h3` اللوحات.
- **التغيير:** `frontend/src/features/reports-dashboard/components/InsightCard.tsx` — `h5` → `h4`.
- **الاختبار:** `ownerReportsDashboard.test.tsx` — `getByRole("heading", { level: 4, name: "معدل الإلغاء" })`.
- **النتيجة:** ناجح.
- **التراجع:** إعادة `h5`.

### OWNER-24 — تعارض توثيق report_cache

- **لم يُنفَّذ:** `backend/app/services/report_cache.py` خارج النطاق المسموح.
- **المطلوب لو أُذن:** تحديث وثيقة الأسطر 15-18 (TTL هو الإبطال) لتذكر write-through عند commit (`_after_commit`، الأسطر 121-149).
- **الاختبار:** لا تغيير سلوكي، لا اختبار مطلوب.

### OWNER-25 — حفظ saved view يترك promise مرفوضًا

- **السبب الجذري:** `mutateAsync` ترمي عند الفشل و`void submitSave()` بلا catch، والحوار كان يُغلق حتى عند الفشل.
- **التغيير:** `frontend/src/features/operational-reports/components/SavedViewsMenu.tsx`:
  - `submitSave` داخل try/catch: يُغلق الحوار ويُفرّغ الاسم عند النجاح فقط، ويُبتلع الرفض عند الفشل (الـhook يعرض toast بالفعل).
  - نفس المعالجة لحذف العرض (`onConfirm`) لأن الجذر واحد.
- **الاختبار:** لم يُضف اختبار جديد لهذا المكوّن؛ لا يوجد ملف اختبار لـSavedViewsMenu حاليًا، والتحقق عبر `tsc` والتشغيل اليدوي المنطقي. (يمكن إضافة اختبار تفاعلي في جولة لاحقة إن طُلب.)
- **النتيجة:** `tsc --noEmit` نظيف.
- **التراجع:** إعادة النسختين السابقتين من git.

### OWNER-26 — ادعاء عكس SVG + text-right ثابت + تواريخ غير موطّنة

- **السبب الجذري:** تعليق يزعم أن `dir` يعكس هندسة SVG (غير صحيح)، `text-right` ثابت في جدول وخلية KPI، وتواريخ `MM-DD` خام.
- **التغيير:**
  - `RevenueSparkline.tsx` — تصحيح التعليق (المحور الزمني يبقى LTR عربيًا لأن `direction` لا يعكس إحداثيات SVG)، دمج `useTranslation`، وتوطين الطرفين عبر `Intl.DateTimeFormat` (UTC لتجنّب انزياح اليوم).
  - `RankingTable.tsx` — `text-right` → `text-start` على الجدول.
  - `ReportsDashboard.tsx` — `text-right` → `text-start` على زر خلية KPI.
- **الاختبار:** `ownerReportsDashboard.test.tsx` — في واجهة en يُعرض `12/10` ولا يُعرض `12-10` الخام.
- **النتيجة:** ناجح. (لم يُعكس رسم الـSVG فعليًا؛ التقرير طلب تصحيح التعليق فقط.)
- **التراجع:** إعادة الأسطر من git.

### OWNER-27 — رسالة فراغ المخطط تناقض نافذته الثابتة

- **السبب الجذري:** الرسم دائمًا آخر 7 أيام بينما النص يقول «الفترة المحددة».
- **التغيير:** `frontend/src/i18n/locales/ar/owner.json` و`en/owner.json` — قيمة `revenueChart.noData` أصبحت «لا توجد بيانات لآخر 7 أيام» / "No data for the last 7 days". (تعديل قيمة مفتاح قائم فقط، لم يُحذف أي مفتاح.)
- **الاختبار:** غطّاه تشغيل `ownerReportsDashboard` العامة؛ لا اختبار نصي مخصص (التغيير نصي بحت).
- **النتيجة:** ناجح.
- **التراجع:** إعادة النص السابق.

### OWNER-28 — CSV formula injection

- **لم يُنفَّذ:** `frontend/src/components/shared/DashboardKit.tsx` (المساعد المشترك) خارج النطاق المسموح.
- **المطلوب لو أُذن:** في `downloadDashboardCsv` تسبيق `'` لكل خلية نصية تبدأ بـ`= + - @`.
- **ملاحظة:** الصفوف المصدّرة من `/owner` حاليًا أرقام وتسميات i18n ثابتة، فالأثر هنا نظري كما ذكر التقرير.

### OWNER-29 — نوع Employee خاطئ + اسم بوابة مضلل

- **السبب الجذري:** `require_owner_or_manager` تُرجع `User` بينما التوقيع يعلن `Employee`.
- **التغيير:** `backend/app/api/v1/endpoints/owner_operating.py` — `current_user: User` مع استيراد `app.models.user.User`.
- **لم يُنفَّذ:** إعادة تسمية البوابة في `backend/app/api/deps.py:36-37` — الملف خارج النطاق.
- **الاختبار:** تغيير نوعي فقط؛ غطّاه تشغيل اختبارات owner الناجح. لا اختبار وقت تشغيل يمكنه إثبات تعليق نوع.
- **التراجع:** إعادة التوقيع `Employee`.

### OWNER-30 — بطاقة التنبيهات تربط `/owner` بصلاحية `/owner/alerts`

- **السبب الجذري:** 403 من نقطة التنبيهات كان يُعرض كخطأ أحمر أعلى صفحة مسموحة.
- **التغيير:** `useNeedsAttention.ts` يكشف `403` ويعيد `forbidden`؛ `NeedsAttention.tsx` يعيد `null` عندها بدل شريط خطأ. (`owner_alerts.py` لم يُمسّ.)
- **الاختبار:** `needsAttention.test.tsx` — رفض بـ`{ response: { status: 403 } }` لا يُنتج بطاقة ولا خطأ، بينما فشل عادي يبقى خطأً (اختبار قديم).
- **النتيجة:** ناجح.
- **التراجع:** حذف فرع `forbidden`.

### OWNER-31 — لا rate limit على قراءات اللوحة

- **السبب الجذري:** مسارا القراءة المكلفان بلا حد معدل بينما مسارات أخرى في المشروع محمية.
- **التغيير:**
  - `owner.py` — `dependencies=[Depends(rate_limit("owner-dashboard-stats", max_requests=60, window_seconds=60))]`.
  - `owner_operating.py` — نفس الشيء بـ`owner-operating-summary`.
  - 60/دقيقة لكل عميل = أضعاف الاستخدام الحقيقي (استطلاع الدقيقة × مستخدمين خلف نفس العنوان)، ويمنع حلقة نصية.
- **الاختبار:** `test_owner_dashboard_stats.py::test_cockpit_reads_are_rate_limited` و`test_owner_operating_summary.py::test_operating_summary_is_rate_limited` عبر monkeypatch لـ`limiter.hit` → 429 مع `Retry-After`.
- **النتيجة:** ناجح.
- **التراجع:** حذف قائمتي `dependencies`.

---

## البنود غير المنفذة

| البند | السبب |
|---|---|
| OWNER-04 | `Likely` — خارج التفويض (Verified فقط). |
| OWNER-08 | `Likely` — قرار منتج مطلوب. |
| OWNER-13 | `Likely` — عرض التحصيل قرار تصميم. |
| OWNER-24 | `Verified` لكن الملف `report_cache.py` خارج النطاق المسموح. |
| OWNER-28 | `Verified` لكن `DashboardKit.tsx` خارج النطاق المسموح. |
| OWNER-32 | `Likely` وموروث خارج نطاق الصفحة. |
| جزء OWNER-29 | إعادة تسمية البوابة في `deps.py` خارج النطاق. |

---

## الاختبارات والنتائج

**الواجهة (Vitest، ملفات اللوحة/التقارير فقط):**

```
npx vitest run src/test/ownerReportsDashboard.test.tsx src/test/ownerDashboardPeriod.test.tsx
  src/test/needsAttention.test.tsx src/test/cockpitPanels.test.tsx
  src/test/quickActionsFromRegistry.test.tsx src/test/occupancyIsNotFabricated.test.ts
→ 6 ملفات ناجحة، 63 اختبارًا ناجحًا
```

**فحص الأنواع:** `npx tsc --noEmit` → نظيف (exit 0).

**الخلفية (pytest، ملفات test_owner_*):**

```
.venv\Scripts\python.exe -m pytest tests/test_owner_dashboard_stats.py
  tests/test_owner_operating_summary.py tests/test_owner_cockpit_hardening.py -q
→ 32 passed
```

```
.venv\Scripts\python.exe -m pytest tests/test_owner_alerts.py
  tests/test_dashboard_phase1_contracts.py -q
→ 13 passed, 1 failed
```

**فشل سابق قائم (ليس من هذا التغيير):** `test_dashboard_phase1_contracts.py::test_operating_summary_backfills_rollup_for_closed_days` ما زال يتوقع أن تنفّذ قراءة GET عملية backfill وكتابة لـrollups — وهو السلوك الذي أزاله إصلاح OWNER-09 المنفَّذ سابقًا (`owner_operating.py:118-124` توثق القراءة للقراءة فقط). لم يُعدَّل الاختبار لأنه خارج نطاق هذه المهمة، ولا علاقة لتغييراتي (ETag/rate limit/نوع) بمنطق rollups.

---

## التراجع العام

- لا ترحيلات ولا تغييرات مخطط: التراجع = استعادة الملفات المعدّلة من git.
- الأسطح المتغيرة: `RankingTable`, `InsightCard`, `NeedsAttention`, `RevenueSparkline`, `useNeedsAttention`, `useReportsDashboard`, `useOperatingSummary`, `SavedViewsMenu`, `ReportsDashboard.tsx`, `owner.json (ar/en)`, `owner.py`, `owner_operating.py` + ملفات الاختبارات المذكورة أعلاه، وحذف `QuickActions.tsx` مع اختباره.
- معايير إعادة النشر: نجاح المجموعات المستهدفة أعلاه، ووجود `ETag` في استجابة 200 مع `304` عند الإرسال المطابق، وعدم ظهور 429 في الاستخدام الطبيعي (60 طلبًا/دقيقة لكل عميل).
