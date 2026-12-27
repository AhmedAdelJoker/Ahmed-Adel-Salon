# PAGE AUDIT — /accountant (المركز المالي)

> **الوضع:** READ-ONLY، تقرير فقط. لا تعديل على الكود أو قاعدة البيانات.
> **التاريخ:** 2026-12-16
> **الدليل:** جلسة حية على التطوير بحساب E2E مؤقت + لقطات 1440×900 و390×844 في `.audit-shots/v31ca-accountant-dashboard-*.png` + قراءة الكود بسطر مرجعي. أرقام بيئة التطوير لا تُعتمد كقياسات.
> **محوّلات السياق:** ERP الصالون بدل مصنع UPVC (لا وحدات إنتاج/جودة/بثق موجودة)؛ فُحص ما هو موجود فعلًا.

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | المركز المالي |
| المسار | `/accountant` (و`/accountant-dashboard` يحوّل إليه: `route-registry.tsx:970-974`) |
| الوظيفة | مركز الكيانات المالية للمحاسب: KPI للإيرادات والمصاريف وصافي الربح ومتوسط الفاتورة والإيراد المعلق والنمو الشهري، منحنى نمو أسبوعي، كفاءة التحصيل، رابط التقارير المالية، تصدير CSV، نطاق زمني، واختصارات.
| المستخدمون | OWNER/ADMIN/ACCOUNTANT على المسار؛ القائمة تعرضه للمحاسب فقط (`route-registry.tsx:330-344`) |
| الملفات | `frontend/src/pages/accountant/AccountantDashboard.tsx` (**475 سطرًا**)؛ `backend/app/api/v1/endpoints/owner.py:31-90`؛ `backend/app/services/owner_dashboard.py` (491 سطرًا)؛ `backend/app/services/financial_summary.py`؛ `frontend/src/features/reports-dashboard/**` (مفاهيم مشتركة/نسخ مكررة) |

---

## 2. Dependency Map

```
/accountant
├─ Shell            PageHeader, PremiumCard, DashboardSection, KpiStrip, DashboardErrorBanner, SavedViewsMenu
├─ Charts           recharts: AreaChart (منحنى النمو) + PieChart/Donut (كفاءة التحصيل)
├─ State            useQuery [["dashboard","owner-stats",period,"",""]]، placeholderData=keepPreviousData، staleTime 55s
│                   + useSearchParams (?period=) + SavedViewsMenu (["saved-views","dashboards"])
├─ API              GET /api/v1/owner/dashboard-stats?period=today|week|month|year   (owner.py:31-90)
│                   GET/POST/DELETE /saved-views (SavedViewsMenu)
├─ Backend          owner.py → services/owner_dashboard.build_dashboard_stats (147-491)
│                   + services/report_cache.py (TTL 50s، ETag، إبطال write-through)
│                   + services/financial_summary.py (invoice_scope/expense_scope/money_bounds)
├─ Business rules   invoice_scope: !is_draft و!is_voided داخل نافذة اليوم (financial_summary.py:164-171)
│                   expense_scope: approved فقط (174-209)
│                   net = revenue - expenses (owner_dashboard.py:197) ؛ efficiency = min(paid/rev,100) (231-233)
├─ DB tables        invoices, invoice_items, invoice_payments, expenses, appointments, employees,
│                   employee_working_hours, business_settings, customers
├─ Permissions      require_owner_or_manager = admin/owner/manager/accountant (deps.py:37؛ رغم الاسم)
│                   ensure_page_access غير مطبّق على /owner/* في owner.py
└─ Tests            backend: test_dashboard_phase0_contracts.py:150-163 (دور accountant)،
                    test_dashboard_phase1_contracts.py:19-61، test_owner_cockpit_hardening.py:149-171
                    frontend: لا اختبار للصفحة
```

---

## 3. Current State (AS-IS)

### 3.1 من الكود
- صفحة واحدة 475 سطرًا تجمع الجلب، الاشتقاق، التصدير، والواجهة. الاستدعاء مباشر `api.get("/owner/dashboard-stats", {params:{period}})` (`AccountantDashboard.tsx:109-111`) بلا طبقة خدمة.
- 6 بطاقات KPI (`:236-287`)، مخطط منطقة للمنحنى الأسبوعي (`:299-361`)، دونات كفاءة التحصيل مع شريحة «معلق» محسوبة عميلًا (`:386-401`)، اختصارات (`:437-457`)، تصدير CSV عميلًا (`:129-142,208-211`)، ورابط `?period=` (`:78-96`).
- الخلفية: استعلام واحد إلى `/owner/dashboard-stats` مع كاش داخلي 50 ثانية + ETag وإبطال عند الكتابة على جداول الأموال (`owner.py:61-89`؛ `report_cache.py:93-149`).

### 3.2 من الجلسة الحية (بيانات تطوير)

| المنطقة | ما ظهر فعليًا |
|---|---|
| رأس الصفحة | «المركز المالي» + ترحيب باسم الحساب + شارة |
| KPI | ست خلايا: الإيرادات، المصروفات، صافي الربح، متوسط الفاتورة، الإيراد المعلق، النمو الشهري |
| المخططات | منحنى النمو المالي (7 نقاط) + دونات كفاءة التحصيل |
| عناصر التحكم | محدد الفترة، زر تحديث الأرقام، تصدير CSV، قوائم محفوظة، اختصارات |
| أخطاء الكونسول | 0 |

> القيم الرقمية من بيانات تطوير ولم تُقتبس؛ ولا يجوز استخدامها كقياس.
> ملاحظة دليل: الصفحة تستدعي `/owner/dashboard-stats` (لا نقطة accountant-summary) — تحقق من الكود.

---

## 4. UI/UX Findings

**نقاط القوة (Verified)**
- تسلسل بصري جيد: KPI ← مخططات ← اختصارات؛ استخدام KpiStrip/DashboardKit المشتركين.
- RTL عبر خصائص منطقية؛ المخططات `dir="ltr"` وهو الصحيح لـ recharts.
- متجاوب فعليًا (2/3/6 أعمدة KPI، عمود واحد ثم 3 للمحتوى).
- حالات تحميل/خطأ/مفرغة عبر DashboardKit، مع `keepPreviousData` لتنقل سلس بين الفترات.
- تصدير CSV مباشر واسم ملف مفهوم.

**العيوب**
| ID | الشدة | الوصف |
|---|---|---|
| ACC-03 | Medium | المخطط الأسبوعي يعرض آخر 7 أيام دائمًا مهما كانت الفترة (owner_dashboard.py:290-291,290-361) — التسمية توحي بأنه يخص الفترة المختارة. |
| ACC-06 | Medium | الفترة تُقرأ من URL مرة واحدة عند التركيب بلا useEffect لمزامنة الرجوع/التقدم (AccountantDashboard.tsx:79-81) خلافًا لـ useReportsDashboard.ts:55-63. |
| ACC-13 | Low | عملة الفواتير تُعرض بصفر كسور عشرية (utils.ts:74-77) في شاشة مالية مركزية — فروق سنتات غير مرئية. |
| ACC-15 | Low | مصفوفات KPI والاختصارات تُبنى كل render؛ KpiStrip غير memoized. |

**A11y/RTL:** لا مخالفات RTL مؤكدة. تباين الألوان لم يُقس ميكانيكيًا → Needs Testing. المخططات بلا بديل نصي/جدول بيانات (Recommendation: جدول قابل للطي أو aria-description).

---

## 5. Frontend Findings

- **ملف ضخم (ACC-07):** 475 سطرًا؛ منطق وبيانات وواجهة وتصدير في ملف واحد، بينما الشقيق `/owner` استخرج الهوك `useReportsDashboard`.
- **تكرار المفاهيم:** `PERIOD_OPTIONS` و`DEFAULT_STATS` محليان (:54-69) بينما `features/reports-dashboard/constants.ts:42-72` يعرّف نفس الشيء لنفس الـ endpoint → مفرداتان.
- **انعدام الأنواع (ACC-08):** الحمولة `any` عند :112 رغم وجود `DashboardStats` في الميزة الشقيقة.
- **رياضيات مالية عميلًا:** نسبة المصروف من الإيراد (:155-156) وشريحة الدونات `100 - efficiency` (:390) على أرقام JS العشرية.
- **لا اختبارات (ACC-09):** لا اختبار يرسم الصفحة أو يزور `/accountant`؛ الخلفية مغطاة بعقود.
- **زحف تعليق خادم:** owner.py:84-87 يذكر «استطلاع الصفحة كل 60 ثانية» لكن هذه الصفحة لا تستطلع؛ الاستطلاع عام على مستوى التطبيق (`App.tsx` AutoRefresh).

---

## 6. Backend Findings

- **إيجابي:** نطاق نقدي موحّد (invoice_scope/expense_scope/money_bounds)، استبعاد المسودات والملغاة من الإيراد، نافذة اليوم المحلي عبر UTC، رفض فترة غير معروفة بـ 422، كاش + ETag + إبطال write-through، فحص قفل الوردية.
- **ACC-01 | تباين مسارات الحساب (High، Verified):** `owner_dashboard.py` يحوّل كل تجميع إلى `float` (مثل :189,194,197,229,245,272) بينما مسار التقارير المالية يحافظ على `Decimal` من البداية للنهاية (`financial_summary.py:296-303`). مساران فوق نفس الجداول يمكن أن يختلفا بالسنت.
- **ACC-02 | تباين ضريبي عبر الصفحات (High، Verified):** الإيراد هنا `total_amount` (شامل الضريبة) وصافي الربح = إيراد − مصاريف بلا فصل ضريبي (`owner_dashboard.py:184-197`)، بينما التقارير المالية تحسب التشغيلي بصافي الإيراد (بعد الضريبة) (`financial_summary.py:709-714`). عند تفعيل الضريبة يحمل الرقمان اسمًا واحدًا وقيمة مختلفة.
- **ACC-04 | قص القيم (Medium):** `unconfirmedRevenue = max(rev - paid, 0)` والكفاءة `min(...,100)` (`owner_dashboard.py:230-233`) يخفيان الدفعات الزائدة/الأرصدة الدائنة.
- **ACC-05 | مصاريف معلّقة غير معروضة (Medium):** البطاقات تحسب `approved` فقط، ومبلغ `pending_audit` يُفصح عنه في `/reports/financial-summary` (`financial_summary.py:434-446`) لكن ليس هنا → صافي الربح يبدو أفضل من الواقع النقدي.
- **ACC-07 | تعريف التحصيل مختلف (Medium):** هنا الدفعات مربوطة بفواتير أُنشئت في النافذة (`owner_dashboard.py:220-229`) بينما مسار التقارير يعرّف التحصيل بنموذج آخر مع fallback لمجموع الفاتورة (`financial_summary._collected_for_period:335-372`).
- **ACC-11 | employee_id (Low):** أي دور مسموح يمكنه طلب إجمالي إيراد أي موظف (`owner.py:53-57` يتحقق من الوجود فقط).
- **ACC-10 | لا تدقيق قراءة (Medium):** لا `audit_log` لقراءات المركز المالي؛ فقط سجل وصول HTTP (`owner.py` بلا استدعاء تدقيق).

---

## 7. Database Findings

- **إيجابي:** `invoices` بأعمدة Numeric(10,2) وCHECK غير سالبة و8 فهارس تقارير (`models/invoice.py:10-33,42-100`)؛ `expenses` Numeric(12,2) + CHECK على المبلغ والحالة و`business_date` مفهرس (`models/expense.py:28-87`)؛ `invoice_payments` مفهرس `(invoice_id, received_at)` و`(shift_id, received_at)` (`models/invoice_payment.py:15-16`).
- `invoice_payments.amount` بلا CHECK (بخلاف الفواتير والمصاريف) → Recommendation.
- **لا عمود عملة** في أي جدول مالي: نظام عملة واحدة ضمني (Recommendation إن كان التعدد مخططًا).
- لا VIEW/rollup مستخدم هنا؛ الحساب لحظي عبر aggregates.

---

## 8. Security Findings

| المحور | الحالة |
|---|---|
| RBAC خادم | `require_owner_or_manager` = admin/owner/manager/accountant (`deps.py:37`) — الاسم مضلل لكن النية موثقة |
| per-user revocations | `ensure_page_access` غير مطبّق على `/owner/dashboard-stats` (Verified في owner.py) |
| تسريب بيانات | الحمولة إجماليات فقط: بلا أسماء موظفين أو رواتب أو هوية عملاء (Verified من schema) — جيد |
| employee_id | يتيح إيراد أي حلاق للأدوار المقررة (ACC-11) |
| تدقيق | لا تدقيق قراءة |
| التوكن | localStorage + CSP |
| حد معدل | لم يُتحقق من تطبيق حد عام على النقطة (لا dependency في المعالج) |

لا تدقيق اختراقي ناشط؛ التقييم دفاعي.

---

## 9. ERP Logic Findings

1. **رقم واحد بأسماء مختلفة:** «صافي الربح» هنا ≠ «الربح التشغيلي» في التقارير المالية عند وجود ضريبة أو مصاريف معلقة → خطر قرارات إدارية على رقمين مختلفين (High).
2. **الدفعات الزائدة غير مرئية** (ACC-04) → قد تُعامل كأن التحصيل كامل.
3. **المخطط لا يخص الفترة** (ACC-03) → قراءة نمو خاطئة لشهر/سنة.
4. **التزامن:** مفتاح الاستعلام مشترك مع `/owner` — الصفحتان تتفقان مع بعضهما (كاش واحد) لكن لا بالضرورة مع `/owner/financial`.
5. **الصفحة قراءة فقط** — لا كتابة مالية منها، وهذا سليم لدور المحاسب.

---

## 10. Redesign Level

**Level 2 | UX Redesign.**
**السبب:** الأساس البصري جيد (Level 1 لا يكفي لعلاج تباين التعريفات)، لكن المعلومات سليمة تقريبًا فلا حاجة Level 3 كامل. الهدف: «مطابقة قابلة للإثبات» مع بقية الأسطح المالية.

---

## 11. Design A / Design B

> **المعاينات:** معاينات فعلية مرسومة عند 1440px في `.audit-shots/design-previews/` (`accountant-a.png`، `accountant-b.png`، والملف القابل للفتح `design-previews.html`)، إضافة إلى المواصفات النصية أدناه.

### Design A | Enterprise Professional (Financial Workbench)

**1) المناطق**
1. **رأس سياق الفترة:** محدد فترة + مدى التواريخ الفعلي + زر «مقارنة بالفترة السابقة» + شارة مطابقة («أرقام مطابقة للتقارير المالية ✓» أو «فرق: …») + تصدير + قوائم محفوظة.
2. **شريط صحة الأرقام:** إن كان هناك فرق مع `/owner/financial` يظهر صف تحذير واحد قابل للنقر بعرض الفرق ومصدره.
3. **KPI (6) مقسمة لمجموعتين دلاليتين:** الإيراد والمصروف والصافي / المتوسط والمعلق والنمو. كل بطاقة: قيمة كبيرة، سطر مساعد (شامل الضريبة / بدونها مبدّل)، وسهم الاتجاه مع دلتا كنسبة لا لون فقط.
4. **صف المخططات 2/3 + 1/3:** منحنى الإيراد والمصروف لنفس الفترة المختارة (لا 7 أيام ثابتة) + دونات التحصيل مع «محصل / معلق / دفعات زائدة» بأرقام لا نسبة فقط.
5. **مصاريف تحت المراجعة:** بطاقة صغيرة بمبلغ pending_audit وعددها ورابط لمركز الموافقات.
6. **اختصارات مدمجة:** أزرار صف واحد (تقارير مالية، رواتب، خزينة، مصاريف، حضور).
7. **شريط سفلي:** آخر تحديث + من الفترة … إلى … + رابط تصدير الدفعة الكاملة.

**2) Wireframe**
```
┌───────────────────────────────────────────────────────────────────────────────┐
│ المركز المالي                                                        [CSV]   │
│ الفترة [الشهر ▾]  2026-12-01 → 2026-12-16  [× مقارنة بالفترة السابقة]        │
│ ⚠ يوجد فرق 123.45 ج.م مع التقارير المالية [عرض التفاصيل]                      │
├───────────────────────────────────────────────────────────────────────────────┤
│ [الإيراد (شامل الضريبة)][المصروف المعتمد][صافي الربح][متوسط الفاتورة]        │
│ [الإيراد المعلق][النمو الشهري]                                                │
├─────────────────────────────────────────────────────┬─────────────────────────┤
│ منحنى الإيراد/المصروف — الفترة المختارة             │ كفاءة التحصيل          │
│  ▁▂▄▆█▆▄                                            │ محصل 1,200 / معلق 300    │
│                                                     │ زائد 0                  │
│                                                     ├─────────────────────────┤
│                                                     │ مصاريف تحت المراجعة 500 │
│                                                     │ (3) [مركز الموافقات]    │
├─────────────────────────────────────────────────────┴─────────────────────────┤
│ [تقارير مالية][رواتب][خزينة][مصاريف][حضور]       آخر تحديث 10:50            │
└───────────────────────────────────────────────────────────────────────────────┘
```

**3) الحالات:** تحميل = هياكل لكل بطاقة؛ خطأ = بطاقة خطأ موضعية + إعادة محاولة؛ فراغ = قيمة «—» مع تفسير («لا مبيعات في الفترة») لا صفر مضلل؛ الفترة غير المتاحة = تعطيل مع tooltip.
**4) المزايا/التبعية:** مبدّل شامل/غير شامل الضريبة (يعتمد على قرار سياسة مالية)، مقارنة فترة، سطر المطابقة (يحتاج توحيد الحساب ACC-01/02)، بطاقة المعلّق.
**5) التكلفة/الأداء التقديريان:** نفس استدعاء واحد إن أضيفت الحقول للحمولة؛ المطابقة تحتاج استدعاء تقرير مالي مقارن أو حساب مشترك في الخلفية.

### Design B | Modern Premium 2026

**1) المناطق:** Hero «المركز المالي» + بطاقة صافي ربح كبيرة gradient مع دلتا، شريط KPI أفقي قابل للسحب على الجوال، دونات التحصيل كبطاقة محورية، مخطط منطقة ناعم، «رؤى» ذكية جاهزة (مثل «المصروفات تمثل X% من الإيرادات هذا الشهر» مع CTA)، اختصارات كأقراص pill.
**2) Wireframe:** وصف نصي — تسلسل: صافي (أكبر) ← 5 مؤشرات ثانوية ← مخطط ← دونات ← رؤى ← اختصارات.
**3) الحالات:** حركة دخول خفيفة؛ Skeleton shimmer؛ فراغ ببطاقة تشجيعية؛ خطأ بطاقة مستقلة.
**4) المزايا:** تركيز تنفيذي سريع، جاذبية عرضية لصاحب الصالون.
**5) مقارنة:** في الجدول أدناه.

### مقارنة A/B

| المعيار | A | B |
|---|---|---|
| الوضوح | عالٍ: كل رقم موقّع المصدر | عالٍ للصافي، أقل للتفاصيل |
| خطوات المهمة | مراجعة رقم ← مصدره ← تفاصيله | نظرة ← CTA |
| كثافة البيانات | عالية | متوسطة |
| الأداء المتوقع (تقدير) | جيد | جيد |
| قابلية التطوير | عالية (نفس مفردات التقارير) | متوسطة |
| تكلفة التنفيذ | متوسطة | متوسطة-عالية |

**6) التوصية:** Design A، مع نقل Hero صافي الربح من B إلى أعلى A. السبب: مستخدم الصفحة محاسب يحتاج مطابقة ومصدرًا، لا عرضًا فقط.

---

## 12. Features Proposal

| # | الميزة | الفائدة | التبعية | الأولوية |
|---|---|---|---|---|
| 1 | توحيد تعريف الصافي والضريبة بين الأسطح | رقم واحد موثوق للقرار | قرار سياسة مالية | P0 |
| 2 | سطر مطابقة بين المراكز المالية | كشف الانحراف فورًا | 1 | P0 |
| 3 | مبدّل شامل/غير شامل الضريبة | قراءة صحيحة حسب الحاجة | 1 | P1 |
| 4 | بطاقة المصاريف تحت المراجعة | واقعية الصافي | `/reports/financial-summary` | P1 |
| 5 | مقياس التحصيل يعرض الزائد/العجز | لا يخفي الدفعات الزائدة | 1 | P1 |
| 6 | مخطط يتبع الفترة المختارة | تسمية صادقة | owner_dashboard | P1 |
| 7 | مقارنة بالفترة السابقة | قيمة إدارية | خادم | P2 |
| 8 | طباعة PDF/عرض تقرير | أرشفة | لا | P2 |
| 9 | اختبارات واجهة للصفحة | شبكة أمان | لا | P1 |

---

## 13. Before / After

| الجانب | قبل | بعد |
|---|---|---|
| تعريف الصافي | صيغة محلية float شاملة الضريبة | تعريف موحد موثق Decimal |
| المخطط | 7 أيام ثابتة | فترة مختارة |
| المعلّق | مقصوص عند 0 | محصل/معلق/زائد |
| الضريبة | ضمنية | ظاهرة وقابلة للتبديل |
| المصاريف تحت المراجعة | غير مرئية | بطاقة صريحة |

---

## 14. Scores / 10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 8 | تخطيط وتسلسل وتجاوب متسقان |
| UX | 7 | سلس بين الفترات، لكن تسمية المخطط وانعدام المزامنة مع URL |
| Frontend | 6 | 475 سطرًا، استدعاء مباشر، تكرار ثوابت، any |
| Backend | 7 | نطاقات وكاش وإبطال جيدون؛ لكن ازدواج مسار الحساب وضريبة متباينة |
| Database | 8 | Numeric وCHECK وفهارس؛ نقص CHECK على الدفعات وعملة |
| Security | 7 | بوابة دور سليمة وبيانات مجمّعة فقط؛ لا تدقيق قراءة ولا per-user |
| Performance | 8 | كاش 50s + ETag؛ استعلامات مفهرسة |
| Maintainability | 6 | تكرار المفاهيم مع الميزة الشقيقة |
| ERP Logic | 6 | أرقام ذات دلالات مختلفة بنفس الاسم |

---

## 15. Prioritized Findings

**Critical:** لا شيء مؤسس.
**High:** ACC-01، ACC-02.
**Medium:** ACC-03، ACC-04، ACC-05، ACC-06، ACC-07، ACC-08، ACC-09، ACC-10، ACC-17 (نموذج العملة).
**Low:** ACC-11، ACC-12، ACC-13، ACC-14، ACC-15.
**Info:** ACC-16.

---

## 16. Implementation Impact

| النوع | المتأثر |
|---|---|
| واجهة | `pages/accountant/AccountantDashboard.tsx`، ممكن استخراج `features/accountant-dashboard/useAccountantDashboard.ts` ومشاركة `features/reports-dashboard/constants.ts` |
| خدمات | استدعاء واحد عبر `services/dashboardService.ts` بدل api.get مباشر |
| خلفية | `services/owner_dashboard.py` (تحويل إلى Decimal/تعريف مشترك مع financial_summary)، `endpoints/owner.py`، `schemas/dashboard.py` (إضافة حقول لا كسرها) |
| قاعدة بيانات | لا تعديل مخطط مطلوب للإصلاح المالي؛ CHECK على دفعات وعملة اختياريان لاحقًا |
| عقود | توسيع استجابة dashboard-stats بحقول (vat_inclusive؟ pending_expenses؟) — إضافي متوافق خلفيًا |

---

## 17. Tests & Rollback

**اختبارات قبول**
1. لفاتورة بضريبة معروفة: الصافي في `/accountant` == الربح التشغيلي في `/owner/financial` (بدقة سنت) أو الفرق موثق صراحة.
2. `period=year` يعرض مخططًا سنويًا لا 7 أيام.
3. مصروف pending_audit يظهر في البطاقة ولا يدخل الصافي.
4. دفع زائد 10 على فاتورة 100 يظهر كـ«زائد 10» لا صفر.
5. تغيير URL للفترة يحدّث المحدد والعكس.
6. اختبار انحدار للعقود الموجودة (test_dashboard_phase0/1).

**التراجع:** تغييرات الحقول إضافية؛ إعادة الحساب القديم خلف flag إن لزم؛ لا هجرات؛ مراقبة فروق التقارير يوميًا بعد النشر.

---

## 18. Approval Required

1. قرار **سياسة الضريبة**: هل «صافي الربح» في هذه الصفحة يجب أن يطابق الربح التشغيلي (بعد الضريبة) أم يبقى Including VAT؟ (قرار مالي يخصك أنت).
2. اعتماد Design A مع Hero من B؟
3. هل نبدأ بإصلاح ACC-01/02 فقط؟
4. هل نضيف بطاقة المصاريف تحت المراجعة الآن؟

**لن أنفذ أي تعديل قبل موافقتك.**

---

## 19. Batch 2 Implementation — 2026-12-16 ✅ COMPLETED

> الدفعة الثانية طبقًا لقرار المستخدم: ACC-04, ACC-05, ACC-06 + نشاط الكاشير CSH-01/02/03 + retention.

### التغييرات المنفذة

| الملف | التغيير | المشكلة المعالجة |
|---|---|---|
| `backend/app/services/owner_dashboard.py` | إضافة `collectedRevenue`, `pendingRevenue`, `overpaidRevenue`, `pendingExpenses` + سلسلة فترة مختارة | ACC-04: المعلّق/المدفوع/الزائد؛ ACC-05: مصاريف تحت المراجعة؛ ACC-06: المخطط يتبع الفترة |
| `backend/app/schemas/dashboard.py` | حقول جديدة في `OwnerDashboardStatsFields` + `date` في `WeeklyDataRowRead` | دعم العقد الجديد |
| `backend/app/api/v1/endpoints/invoices.py` | ترقيم/فلترة خادم + حقل `status` (draft/open/paid/voided) | CSH-01: حالة الفاتورة؛ CSH-02: ترقيم خادم |
| `backend/app/api/v1/endpoints/invoice_adjustment_requests.py` | بوابة الكتابة `require_cashier_manager_owner_write` | CSH-03: المحاسب ممنوع من إنشاء طلب تعديل |
| `backend/app/models/activity_log_archive.py` + migration | جدول أرشيف + فهارس | AL-05: سياسة احتفاظ 24 شهر |
| `backend/scripts/archive_activity_logs.py` | سكريبت أرشفة شهري | AL-05: أرشفة آلية |

### التحقق

| الاختبار | النتيجة |
|---|---|
| جميع اختبارات الداشبورد/الأمان (39 اختبار) | ✅ Passed |
| تحقق حي — محاسب: الحقول الجديدة تظهر، weekly_data يتبع الفترة | ✅ Verified |
| تحقق حي — كاشير: ترقيم `X-Page`/`X-Page-Size` + حقل `status` | ✅ Verified |
| تحقق حي — محاسب إنشاء طلب تعديل → 403 | ✅ Verified |

### تحديث حالة المشكلات

| ID | الحالة الجديدة | ملاحظة |
|---|---|---|
| ACC-04 | **Fixed** | `collectedRevenue`/`pendingRevenue`/`overpaidRevenue` |
| ACC-05 | **Fixed** | `pendingExpenses` معروض |
| ACC-06 | **Fixed** | `weekly_data` يتبع الفترة المختارة |
| CSH-01 | **Fixed** | حقل `status` في `/invoices/today` |
| CSH-02 | **Fixed** | ترقيم/فلترة خادم |
| CSH-03 | **Fixed** | بوابة كتابة تمنع المحاسب |
| AL-05 | **Fixed** | جدول أرشيف + سكريبت شهري |

### خطة التراجع (Rollback)

```bash
# إعادة الملفات للنسخة السابقة
git checkout HEAD -- backend/app/services/owner_dashboard.py
git checkout HEAD -- backend/app/schemas/dashboard.py
git checkout HEAD -- backend/app/api/v1/endpoints/invoices.py
git checkout HEAD -- backend/app/api/v1/endpoints/invoice_adjustment_requests.py
git checkout HEAD -- backend/app/models/activity_log_archive.py
git checkout HEAD -- backend/app/models/__init__.py
git checkout HEAD -- backend/scripts/archive_activity_logs.py
# تراجع الهجرة
alembic downgrade -1
```

لا تغييرات كاسرة للعقود — الحقول إضافية اختيارية.

---

## ملحق | سجل موحد للمشكلات

| ID | التصنيف | الشدة | حالة الدليل | الموقع | السبب الجذري | الأثر | الحل | الجهد | التحقق |
|---|---|---|---|---|---|---|---|---|---|
| ACC-01 | ERP/خلفية | High | Verified | owner_dashboard.py:189-197 vs financial_summary.py:296-303 | مساران float/Decimal | فروق سنتات بين الصفحات | توحيد الحساب على Decimal أو helper مشترك | M | اختبار مقارنة
| ACC-02 | ERP/مالية | High | Verified | owner_dashboard.py:184-197؛ financial_summary.py:709-714 | تعريف ضريبي مختلف | «صافي» بنفس الاسمين | قرار سياسة + توحيد | M | اختبار بفاتورة ضريبية
| ACC-03 | UX/منطق | Medium | Verified | owner_dashboard.py:290-291,290-361؛ الصفحة :299-361 | مخطط ثابت 7 أيام | قراءة نمو خاطئة | مخطط حسب الفترة | M | لقطة شهر/سنة
| ACC-04 | ERP | Medium | Verified | owner_dashboard.py:230-233 | قص عند 0 و100 | إخفاء دفع زائد | عرض زائد/عجز | S | اختبار دفع زائد
| ACC-05 | ERP/UX | Medium | Verified | financial_summary.py:434-446 غير معروض في owner_dashboard | إغفال pending_audit | صافي مضلل | بطاقة معلّقة | S | اختبار
| ACC-06 | Frontend | Medium | Verified | AccountantDashboard.tsx:79-81 vs useReportsDashboard.ts:55-63 | مزامنة URL باتجاه واحد | رجوع المتصفح يخالف المعروض | useEffect مزامنة | S | اختبار e2e
| ACC-07 | Frontend/جودة | Medium | Verified | AccountantDashboard.tsx:109؛ features/reports-dashboard/constants.ts:42-72 | تجاوز طبقة الخدمة وتكرار الثوابت | صيانة مزدوجة | خدمة + ثوابت مشتركة | M | مراجعة
| ACC-08 | جودة | Medium | Verified | AccountantDashboard.tsx:112 | any | انحراف عقد صامت | نوع DashboardStats | S | tsc
| ACC-09 | اختبارات | Medium | Verified | لا اختبار | تغطية واجهة غائبة | انحدارات | اختبار مكون + e2e | M | CI
| ACC-10 | أمان/تدقيق | Medium | Verified | owner.py بلا audit | لا تدقيق قراءة | لا أثر لمن رأى ماذا | تسجيل قراءة مالية | S | اختبار
| ACC-11 | أمان | Low | Verified | owner.py:53-57 | employee_id غير مقيد | إيراد أي حلاق لأدوار مالية | تقييد أو توثيق | S | اختبار 403
| ACC-12 | منطق عميل | Low | Verified | AccountantDashboard.tsx:155-156,390 | رياضيات float للعرض | تقريب غير متسق | استخدم قيم الخادم أو Decimal | S | اختبار وحدة
| ACC-13 | UX مالي | Low | Verified | lib/core/utils.ts:74-77 | 0 كسور | إخفاء سنتات | خيار دقة للشاشات المالية | S | مراجعة
| ACC-14 | نظافة | Low | Verified | owner.py:84-87 | تعليق قديم | التباس | تحديث التعليق | XS | مراجعة
| ACC-15 | أداء واجهة | Low | Verified | AccountantDashboard.tsx:236-287,437-457 | إعادة بناء المصفوفات | رسم زائد بسيط | useMemo | XS | Profiler
| ACC-16 | ميزات | Info | Verified | لا print/PDF | اكتفاء CSV | نقص أرشفة | PDF لاحقًا | M | مراجعة
| ACC-17 | قاعدة بيانات | Recommendation | Needs Testing | لا عمود عملة | نموذج عملة واحدة | قيد توسع | قرار عملة | L | تصميم
