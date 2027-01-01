# CUST-12 — فصل تسمية «VIP» (الزيارات مقابل الولاء)

**التاريخ:** 2026-12-21
**القرار المعتمد من المستخدم:** فصل التسمية بدل توحيد المعنيين.
**الحالة:** **fixed**

## المشكلة كما تحققت

محوران مختلفان كانا يتشاركان كلمة «VIP»:

| المحور | المصدر | الدليل |
|---|---|---|
| تصنيف الزيارات | `visits_count` — الشريحة `vip` = أكثر من 10 زيارات | `backend/app/api/v1/endpoints/customers.py:38-45,109-118` |
| فئة الولاء | `current_tier` من سلم يحدده المالك في إعدادات الولاء | `backend/app/services/loyalty_service.py:208-220` (يُسند في `:270` و`:287-291`) |

النتيجة العملية: عميل بفئة **gold** وزيارات 3 كان يظهر باسم «VIP» في الشرائح/KPI بينما شارته «ذهبي»، وعميل **bronze** بزيارات 20 كان العكس. الواجهة كانت تعرض الشارتين متجاورتين بنفس الشكل دون تمييز للمحور: `frontend/src/features/customers/components/CustomerTable.tsx:124-128,167-177` و`CustomerCards.tsx:66-69,113-121`.

## نموذج الفصل المعتمد

| المحور | ما يُعرض الآن | القيمة الداخلية |
|---|---|---|
| **الولاء** | شارة باسم الفئة الفعلية (`ذهبي/فضي/برونزي` أو اسم الفئة المخصصة كما هو) مع تلميح `فئة الولاء: {{tier}}` | `current_tier` — لا تغيير |
| **الزيارات** | «عميل دائم · 20 زيارة» / «عميل متكرر · 3 زيارة» / «عميل جديد · 1 زيارة» | `new` ≤1، `regular` 2–10، `frequent` 11+ |
| **الفلتر** | تبويبات «الكل / عميل دائم / عميل متكرر / عميل جديد» | `segment=vip` بقي قيمة enum قديمة بمعنى «عميل دائم» فقط، حفاظًا على الروابط والعروض المحفوظة |

**قرار الخادم:** لم أضف فلترًا ثانيًا للولاء — فئة الولاء تبقى سمة عرض (شارة + حوار التفاصيل). السطر `segment=vip` موحّد وموثّق بمعنى واحد: **الزيارات 11+**، وليس فئة الولاء. أي فلترة مستقبلية بالولاء يجب أن تكون معاملًا مستقلًا (`tier=`) وليس إعادة تفسير `vip`.

## تغييرات الخادم

`backend/app/api/v1/endpoints/customers.py`:

- توثيق المعنى وثوابت العتبة: `FREQUENT_MIN_VISITS = 11` و`REGULAR_MIN_VISITS = 2` — `:38-45`.
- الفلتر يستخدم الثوابت بعتبات مكافئة للسلوك السابق (10 لا تزال `regular`، و11 أول `frequent`): `:108-118`.
- `/customers/stats` في `customers_duplicates.py:313-322` وتصدير العملاء في `exports.py:523-525` يستخدمان نفس قاعدة `> 10` أصلًا، فلم يُغيَّر أي منهما؛ الدلالة الآن موثقة في مكان واحد.

لم تتغير أي قيمة enum أو معامل API، поэтому كل المستهلكين (الواجهة، العروض المحفوظة، التصدير) يعملون كما هم.

## تغييرات الواجهة

| الملف | التغيير |
|---|---|
| `frontend/src/features/customers/components/CustomerTable.tsx:129-131,174,200-203` | تصنيف الزيارة `visitSegment` + تلميح محور الولاء + شارة زيارات صريحة |
| `frontend/src/features/customers/components/CustomerCards.tsx:70-72,118,137-140` | نفس الفصل في عرض البطاقات |
| `frontend/src/features/customers/components/CustomerKpis.tsx:3,20-21` | أيقونة `Repeat` بدل `Star`، والتسمية من i18n صارت «عملاء دائمون» |
| `frontend/src/features/customers/components/CustomerToolbar.tsx:12-16` | تعليق يوثّق أن `vip` enum قديم للزيارات لا للولاء |
| `frontend/src/i18n/locales/ar/customers.json` و`en/customers.json` | القيم أدناه |

مفاتيح i18n (المفاتيح نفسها بقيت، والقيم وحدها تغيّرت حفاظًا على العقد):

| المفتاح | ar | en |
|---|---|---|
| `stats.vip` | عملاء دائمون | Frequent customers |
| `stats.regular` | عملاء متكررون | Returning customers |
| `filterTabs.vip` | عميل دائم | Frequent |
| `filterTabs.regular` | عميل متكرر | Returning |
| `filterTabs.new` | عميل جديد | New |
| `filter.vip` (قديم) | عميل دائم | Frequent |
| `filter.regular` (قديم) | عميل متكرر | Returning |
| `table.visitBadge` | `{{segment}} · {{count}} زيارة` | `{{segment}} · {{count}} visits` |
| `visitSegment.new/regular/frequent` (جديد) | عميل جديد / عميل متكرر / عميل دائم | New / Returning / Frequent |
| `badges.loyalty` (جديد) | فئة الولاء: {{tier}} | Loyalty tier: {{tier}} |

النصوص كلها في ملفي ar/en معًا (لا نص عربي مضمّن في المكوّنات)، والاتجاه RTL كما هو.

## الاختبارات

| الأمر | النتيجة |
|---|---|
| `pytest` لملفات العملاء العشرة (منها `test_customers.py`) | **87 passed** (كان 86 قبل إضافة اختبار CUST-12) |
| `npx vitest run` لملفات: customersPage، customersLowMedium، customerTier، customerDetailsDialog، mergeCustomersDialog، duplicatesAlert، customerArchive، customerInvoiceDetails، i18n | **60 passed** |
| `npx tsc --noEmit` | **exit 0** |

- **خلفي:** `test_visit_segments_are_independent_of_loyalty_tier` في `backend/tests/test_customers.py:148-183` يثبت الحدود (10 ≠ 11)، وأن gold بزيارات 3 يظهر في `regular`، وbronze بزيارات 20 يظهر في `vip` مع بقاء `current_tier == "bronze"`، وأن `/stats` يعطي نفس الأعداد.
- **واجهي:** `keeps loyalty tier and visit class as separate, explicit badges (CUST-12)` في `frontend/src/test/customersLowMedium.test.tsx:241-280` يعرض gold+3 وbronze+20 في البطاقات والجدول ويثبت وجود شارة الولاء «ذهبي/برونزي» بجانب شارة الزيارة «عميل متكرر/دائم» في نفس الصف. واختبارات فلتر القطاع حُدّثت إلى التسميات الجديدة مع بقاء القيمة `segment=vip`.

## التراجع

- `customers.py`: حذف الثوابت `FREQUENT_MIN_VISITS`/`REGULAR_MIN_VISITS` وإعادة الشروط الحرفية `> 10` و`between(2, 10)` و`<= 1`.
- `CustomerTable.tsx` و`CustomerCards.tsx`: إعادة `{t("table.visitBadge", { count: visits })}` وحذف `title` من شارة الولاء و`visitSegment`.
- `CustomerKpis.tsx`: إعادة أيقونة `Star`.
- `customers.json` (ar/en): إعادة قيم `stats.vip` و`stats.regular` و`filterTabs.*` و`filter.*` و`table.visitBadge` وحذف `visitSegment` و`badges`.
- الاختبارات: حذف `test_visit_segments_are_independent_of_loyalty_tier` واختبار الشارتين، وإعادة `/VIP/` و`/منتظم/` في اختبارات الواجهة.
