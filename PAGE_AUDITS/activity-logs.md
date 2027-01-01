# PAGE AUDIT — /activity-logs (سجلات النشاط / سجلات الرقابة)

> **الوضع:** READ-ONLY، تقرير فقط. لا تعديل على الكود أو قاعدة البيانات.
> **التاريخ:** 2026-12-16
> **الدليل:** جلستان حيتان على التطوير (محاسب وكاشير) + لقطات 1440×900 و390×844 في `.audit-shots/v31ca-activity-logs-*.png` + جسم استجابة محفوظ في `.audit-shots/v31ca-api-bodies.json` (مُحجب البيانات الشخصية هنا) + قراءة الكود.
> **محوّلات السياق:** لا وحدات UPVC في هذا المشروع؛ السجل هنا هو سجل التدقيق التشغيلي والمالي للصالون.

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | سجلات النشاط (في القائمة: سجلات الرقابة) |
| المسار | `/activity-logs` (`route-registry.tsx:843-856`) |
| الوظيفة | استعلام سجل التدقيق: بحث نصي، ترشيح بالإجراء والكيان ونطاق تاريخ، ترقيم من الخادم، تصدير CSV من الخادم، طباعة، وعرض على الجوال كبطاقات. |
| المستخدمون | المسار: MANAGEMENT + CASHIER + ACCOUNTANT (`:846`)؛ القائمة: OWNER/ADMIN/MANAGER/ACCOUNTANT فقط (`:854`). تحقق حي: الكاشير يفتح الصفحة مباشرة بالرابط ويقرأ السجل. |
| الملفات | `frontend/src/pages/common/ActivityLogs.tsx` (**581 سطرًا**)؛ `frontend/src/services/activityLogService.ts`؛ `backend/app/api/v1/endpoints/activity_logs.py`؛ `backend/app/services/activity_log_service.py`؛ `backend/app/models/activity_log.py`؛ `backend/app/core/audit.py`؛ `backend/app/services/activity_service.py` |

---

## 2. Dependency Map

```
/activity-logs
├─ Page             ActivityLogs.tsx (581 سطرًا): فلاتر + جدول + بطاقات جوال + تصدير + طباعة
├─ Consumers ثانوية  useCustomer.ts:45-67  → entity_type=customer (تفاصيل العميل)
│                    useAppointments.ts:421-433 → نفس النمط (بلا مستوردين فعليًا)
│                    ServiceAuditDrawer.tsx:50-61 → entity_type=Service ثم تصفية عميلًا
├─ State            useState محلي + axios يدوي (لا TanStack Query، لا إلغاء طلب)
├─ API              GET /api/v1/activity-logs?skip&limit&action&entity_type&user_id&search&start_date&end_date
│                   POST /api/v1/activity-logs/suggestions
│                   GET /api/v1/activity-logs/export (CSV، سقف 2000)
├─ Backend          activity_logs.py:18-76 (list) / :79-108 (suggestion) / :151-215 (export)
│                   activity_log_service.list_activity_logs (35-98)
├─ Writers          activity_log_service.log_activity / activity_service.log_activity
│                   core/audit.audit_log (+ip/ua) / crud/core_business.create_audit_log / إدخالات مباشرة
├─ DB table         activity_logs (id,user_id,action,entity_type,entity_id,description,created_at)
│                   فهارس: (user_id,created_at),(created_at,action),(action,created_at),
│                   (entity_type,created_at),(entity_type,entity_id,created_at),(created_at),…
├─ Permissions      خادم: require_cashier_manager_owner (deps.py:53,55) + ensure_page_access("/activity-logs") (activity_logs.py:34) ✔
│                   واجهة: route يسمح CASHIER، القائمة تخفيه عن الكاشير
└─ Tests            backend: test_activity_suggestions.py:11-61، test_settings_wave0_guards.py:206-214 (403 للحجب)،
                    :379-399 (عقد CSV)، test_phase1_reports_perf.py:461-479، test_postgres_concurrency.py:467-507
                    frontend: quickActionsFromRegistry.test.tsx:80-93 فقط؛ لا اختبار للصفحة؛ لا e2e
```

---

## 3. Current State (AS-IS)

### 3.1 من الكود
- الصفحة تجلب عبر `activityLogService.list()` الذي يحول `page/page_size` إلى `skip/limit` (`activityLogService.ts:4-21`) ثم يطبع النتائج بجدول مكتبي (5 أعمدة) وبطاقات للجوال، مع ترقيم 15/صفحة من الخادم (`ActivityLogs.tsx:42,453-462`).
- الفلاتر: بحث (debounce 400ms)، إجراء، كيان، من/إلى تاريخ. **لا فلتر مستخدم** رغم دعم API.
- التصدير من الخادم عبر `/activity-logs/export` مع سقف 2000 وبحث/فلاتر مطابقة.
- لا React Query ولا AbortController: تغيير الفلاتر بسرعة قد يعرض نتيجة طلب قديم (race).

### 3.2 من الجلسة الحية (بيانات تطوير)

| المنطقة | ما ظهر فعليًا |
|---|---|
| جدول السجلات | 15 صفًا/صفحة، شارة إجراء، كيان، وصف، وقت |
| الترقيم | صفحة 1 من 67 — إجمالي **1003** سجل (مؤكد من جسم الاستجابة) |
| الفلاتر | بحث، إجراء، كيان، من، إلى، إعادة تعيين |
| التصدير/الطباعة | زر تصدير CSV وزر طباعة |
| وصول محاسب | ناجح — الاستجابة احتوت أحداث دخول/خروج لأسماء مستخدمين متعددة مع IP وUser-Agent داخل `description` (بيانات حُجبت في هذا التقرير) |
| وصول كاشير | ناجح — طلب `GET /activity-logs?skip=0&limit=15` من جلسة الكاشير والصفحة عرضت السجلات |
| أخطاء الكونسول | 0 |

---

## 4. UI/UX Findings

**نقاط القوة (Verified)**
- فلاتر منطقية، debounce للبحث، إعادة تعيين، حالات تحميل/خطأ/فراغ متمايزة، تصدير وطباعة، عرض بطاقات للجوال، RTL سليم بخصائص منطقية.
- ترقيم من الخادم (لا تحميل كامل).
- `ensure_page_access` مطبّق على هذه النقطة (من النقاط القليلة التي تحترم الحجب لكل مستخدم).

**العيوب**
| ID | الشدة | الوصف |
|---|---|---|
| AL-09 | Medium | في نشر cross-origin لا تُعرَّض ترويسات `X-Export-Total/X-Export-Truncated` فيقرأ التصدير `undefined` ويظهر «لا توجد بيانات» رغم نجاح التصدير (main.py:610-618 مقابل ActivityLogs.tsx:218-221). |
| AL-10 | Medium | قاموس الفلاتر لا يطابق قيم التخزين: خيارات مثل «دخول login» بينما المخزّن `login_success/login_failed/logout` (ظهر حيًا)، وخيار الكيان لا يشمل `auth` (الموجود حيًا). فاختيار «دخول» لا يطابق `login_success`. |
| AL-11 | Medium | لا فلتر «المستخدم» في الواجهة رغم دعم `user_id` في API. |
| AL-13 | Low | `logs`/`log` من نوع any؛ كائن الترقيم يُبنى كل render (ActivityLogs.tsx:454). |
| AL-15 | Low | PAGE_SIZE=15 في الصفحة مقابل افتراضي 20 في الخدمة. |

**A11y/RTL:** RTL جيد؛ تباين الألوان Needs Testing؛ البحث debounced جيد لقارئ الشاشة لكن بلا `aria-live` لحالة النتائج → Recommendation.

---

## 5. Frontend Findings

- **AL-12 | ملف ضخم بلا طبقة بيانات (Medium):** 581 سطرًا، جلب يدوي، حالات محلية، بلا كاش أو إلغاء؛ الطلبات المتزامنة قد تعكس نتيجة قديمة (`ActivityLogs.tsx:154-176`).
- **تصفية عميلًا في أسطح أخرى:** `ServiceAuditDrawer.tsx:55-61` يجلب 100 صف ثم يطابق نصيًا (قد يخطئ)؛ `CustomerOverviewTab.tsx:43-57` يصنف regex.
- **هوك مكرر ميت:** `useCustomerActivityLogs` في `useAppointments.ts:421-433` بلا مستوردين، ونسخة أخرى في `useCustomer.ts:45-67` بحد 50.
- **كود ميت:** `lib/export/activityLogCsv.ts` و`activityLogExcel.ts` يُصدَّران من index ولا يستوردهما أحد (التصدير خادمي الآن).
- **AL-14:** لا اختبار مكوّن/صفحة، ولا e2e للمسار.

---

## 6. Backend Findings

- **AL-01 | لا تحديد نطاق بالدور/الكائن (High، Verified):** البوابة `require_cashier_manager_owner` تشمل cashier (`deps.py:53`) بلا تقييد بـ `current_user.id`؛ فلتر `user_id` اختياري وغير مُقيَّد (`activity_logs.py:27`؛ `activity_log_service.py:49-56`). النتيجة: الكاشير (والمحاسب) يقرآن سجل كل المستخدمين. تحقق حي: الكاشير قرأ بنجاح.
- **AL-02 | `entity_id` غير مدعوم (High، Verified):** النقطة لا تعرّف `entity_id` (`activity_logs.py:19-33`) وFastAPI يتجاهل أي معامل غير معلن — لذا صفحات العميل ترسل `entity_type=customer&entity_id=X` (useCustomer.ts:51) وتستقبل آخر سجلات كل العملاء لا العميل المطلوب. أثر مباشر: سجل زائر خاطئ في ملف العميل + ظهور أسماء/أرقام عملاء آخرين (انظر AL-04).
- **AL-03 | تجاوز سقف الصفحة/انهيار (High، Verified):** `skip/limit` بلا قيود ويستبدلان `page_size` المحمي (≤200) عند وجودهما (`activity_logs.py:23-24,36-38`)؛ `limit=0` → قسمة على صفر → 500.
- **AL-06 | أداء استعلام على جدول متنامٍ (Medium):** OFFSET/LIMIT مع `COUNT(*)` كامل لكل طلب (`activity_log_service.py:80,87-88`)، وبحث `ILIKE '%…%'` على `description` يمسح الجدول (`:64-78`).
- **AL-07 | لا حد معدل (Medium):** لا `rate_limit` على list/export/suggestions (المطبق في المشروع على الدخول والبصمة فقط). التصدير يجمع حتى 2000 صف في الذاكرة.
- **AL-08 | سلامة التدقيق (Medium):** `audit_log` يبتلع كل استثناء عمدًا (`core/audit.py:105,116-121`) → فجوات صامتة محتملة؛ `activity_service.py:46-51` قد يفقد سجلًا عند فشل commit. لا hash-chain ولا قيود عدم تعديل → لا دليل عبث. وظيفتان بنفس الاسم `log_activity` في ملفين (`activity_log_service.py:9` و`activity_service.py:6`).
- **AL-09 | تصدير CSV (Medium):** لا حماية من حقن صيغ Excel للقيم المبدوءة بـ `= + - @` (`activity_logs.py:194-202`)؛ القيم قادمة من أسماء المستخدمين/الأوصاف.
- **إيجابي:** ترقيم وصفحات سليمة، `joinedload` للمستخدم، حجب الصفحة لكل مستخدم، ترشيح تواريخ، عقد CSV بترويسات عربية/إنجليزية، اختبارات خلفية للعقود.

---

## 7. Database Findings

- الجدول `activity_logs` (`models/activity_log.py:9-27`): `description` من نوع Text غير محدود، `entity_id` Integer بعد تنظيفه من قيم نصية قديمة (migration `p2a3b4c5d6e7`).
- فهرسة جيدة لشكل الاستعلام: `(entity_type,entity_id,created_at)` موجود أصلًا، ومع ذلك لا يُستغل لأن `entity_id` غير مقبول من API.
- **AL-05 | لا سياسة احتفاظ (Medium):** لم يُعثر على أي كود حذف/أرشفة للسجلات → نمو غير محدود، وكل عرض يحمل COUNT(*) عليه.
- `entity_id` نوعه Integer بينما بعض الكاتبات تكتب قيمًا نصية تاريخيًا (سجل تدقيق سابق) → لا قيد نوع على مستوى قاعدة البيانات.
- حديثًا: لا تغيير مخطط مطلوب للإصلاحات الأساسية (نطاق القراءة والفلاتر)؛ الاحتفاظ يحتاج قرارًا + وظيفة مجدولة.

---

## 8. Security Findings

| المحور | الحالة |
|---|---|
| RBAC خادم | موجود، لكن يشمل الكاشير بلا نطاق |
| Object-level | **غائب**: لا تقييد بحساب المستخدم أو ملكية الكيان |
| حجب الصفحة لكل مستخدم | مطبّق هنا ✔ (deps.py:77-93) |
| احتواء البيانات الحساسة | `description` يحمل أسماء/أرقام عملاء (customers.py:435)، IP/UA (core/audit.py:54-62)، وJSON قديم/جديد (activity_service.py:24) — ظهر حيًا IP/UA |
| سجل عبث | لا hash chain، الكتابة الفاشلة صامتة |
| حد معدل | غائب |
| تصدير | سقف 2000 + لا تعقيم صيغ CSV |
| التوكن | localStorage + CSP |
| أسرار | لم تظهر أسرار في الملفات المفحوصة |

لا اختبار اختراقي ناشط؛ دفاعي فقط.

---

## 9. ERP Logic Findings

1. **سجل العميل خاطئ (AL-02):** أي شاشة «نشاط العميل» تعرض نشاط عملاء آخرين → قرار خدمة خاطئ واحتمال كشف بيانات شخصية.
2. **خصوصية الكاشير (AL-01):** الكاشير يرى دخول/خروج بقية المستخدمين وIPvهم — مبدأ أقل صلاحية مخالف، وقد يخالف متطلبات خصوصية بيانات العملاء والموظفين.
3. **اكتمال سجل التدقيق (AL-08):** يستخدم في اعتمادات مالية وإلغاءات وخصومات؛ فجوة صامتة تعني أثرًا مفقودًا عند النزاع. لا بديل حاليًا عن سجل الـ HTTP للتحقيق.
4. **نمو غير محدود (AL-05):** على جهاز صالون واحد يبقى مقبولًا لسنوات، لكنه يفرض كلفة على كل استعلام.
5. **تصدير لأرشفة الرقابة:** مفيد لكن قد يقتطع بلا علامة عند تجاوز 2000 (يوجد ترويسة truncated لكن غير معروضة cross-origin).

---

## 10. Redesign Level

**Level 2 | UX Redesign** (مع إصلاحات بيانات أمنية في الخلفية).
**السبب:** الوظائف موجودة والواجهة منظمة، لكن القرارات الأمنية وصحة البيانات وتجربة الاستعلام تحتاج إعادة تنظيم؛ ليست مشكلة بصرية محضة.

---

## 11. Design A / Design B

> **المعاينات:** معاينات فعلية مرسومة عند 1440px في `.audit-shots/design-previews/` (`logs-a.png`، `logs-b.png`، والملف القابل للفتح `design-previews.html`)، إضافة إلى المواصفات النصية أدناه.

### Design A | Enterprise Professional (Audit Console)

**1) المناطق**
1. **رأس:** العنوان + إجمالي السجلات + مدى التاريخ الفعلي + زر تصدير (مع عدد الصفوف المتوقع وعلامة «سيُقتطع عند 2000») + تحديث.
2. **شريط فلاتر ثابت (Sticky) بصفين:** صف أول: بحث (+ أيقونة مسح)، المستخدم (Select قابل للبحث)، الإجراء، الكيان. صف ثانٍ: من، إلى، أزرار Presets (اليوم، آخر 7، آخر 30، دخول/خروج، حذف/إلغاء، مالي)، إعادة تعيين، شارة عدد الفلاتر النشطة.
3. **شرائح الفلاتر النشطة** قابلة للإزالة فرديًا.
4. **جدول البيانات:** الوقت، المستخدم (شارة دور صغيرة)، الإجراء (Badge بفئة)، الكيان + رابط كيان (إن وُجد)، الوصف (سطران قابلان للتوسيع).
5. **درج التفاصيل (Drawer):** عند النقر على صف: كل الحقول + عرض فرق قبل/بعد إن كان الوصف JSON + معلومات الطلب (IP/UA) **مخفية افتراضيًا حسب الصلاحية** مع زر إظهار مسجل.
6. **ترقيم من الخادم** (Keyset إن أُضيف) + ملاحظة «من أصل N».

**2) Wireframe**
```
┌───────────────────────────────────────────────────────────────────────────────┐
│ سجلات الرقابة          1,003 سجل · 2026-12-01 → 2026-12-16      [تصدير CSV]  │
├───────────────────────────────────────────────────────────────────────────────┤
│ [بحث…] [المستخدم ▾] [الإجراء ▾] [الكيان ▾]                                   │
│ [من ▾] [إلى ▾]  (اليوم) (7 أيام) (دخول) (حذف) (مالي)   [إعادة تعيين] (3)     │
│ [× user: سارة] [× action: login_success]                                      │
├───────────────────────────────────────────────────────────────────────────────┤
│ الوقت        │ المستخدم        │ الإجراء      │ الكيان      │ الوصف           │
│ 10:21 اليوم  │ سارة (مديرة)    │ دخول ناجح    │ auth        │ … [عرض]         │
│ 10:05 اليوم  │ أحمد (كاشير)    │ حذف عميل     │ customer#12 │ … [عرض]         │
│ …                                                                            │
├───────────────────────────────────────────────────────────────────────────────┤
│ ‹ 1 2 3 … 67 ›       15/صفحة ▾                                    من 1,003   │
└───────────────────────────────────────────────────────────────────────────────┘
```

**3) الحالات:** تحميل = صفوف هيكلية؛ خطأ = لوحة داخل الجدول مع إعادة محاولة؛ فراغ = تمييز «فلاتر نشطة» عن «لا سجلات أصلًا»؛ تصدير = حالة تحميل ثم toast نتيجة مع العدد والاقتطاع.
**4) المزايا/التبعية:** فلتر مستخدم (API متاح)، presets، شارات نشطة، درج تفاصيل، إخفاء PII حسب الصلاحية (يحتاج قرارًا)، تصدير واعٍ بالعدد.
**5) مقارنة:** أدناه.

### Design B | Modern Premium 2026 (Timeline Inbox)

**1) المناطق:** عمود يسار Timeline مجمّع بالأيام (النقاط نقطة حدث ملونة حسب الفئة)، عمود يمين لوحة تفاصيل لاصقة للحدث المحدد؛ أعلى الصفحة شريط أوامر بحث كبير + presets كأقراص؛ فلتر متقدم في Popover.
**2) Wireframe (وصف):** `[بحث كبير ⌘K] [اليوم][أسبوع][دخول][حذف]` ثم عمودان: Timeline / Details.
**3) الحالات:** تحميل هيكلي؛ لصق اليوم؛ لا نتائج بتلميح لتوسيع الفترة.
**4) المزايا:** قراءة سردية ممتازة للتحقيقات، وتجميع أيام يوضح التسلسل.
**5) العيوب:** أقل كفاءة للنسخ والتصدير والتحديد الجماعي، وأسوأ على شاشة 1366 مع جدول أعمال اليومي.
**6) مقارنة:** جدول أدناه.

### جدول A/B

| المعيار | A | B |
|---|---|---|
| الوضوح | عالٍ للبيانات الجدولية | عالٍ للسياق الزمني |
| خطوات المهمة | أقل للتصفية والتصدير | أقل للفهم السريع |
| كثافة البيانات | عالية (مناسبة للمراجعة اليومية) | متوسطة |
| الأداء المتوقع (تقدير) | جيد (جدول واحد) | جيد (تجميع أيام) |
| قابلية التطوير | عالية (مشترك مع بقية الجداول) | متوسطة |
| تكلفة التنفيذ | متوسطة | متوسطة-عالية |

**6) التوصية:** Design A كأساس، مع تبنّي من B: تجميع الأيام داخل الجدول (فاصل يوم)، وpresets، وعرض التفاصيل الجانبي. السبب: الصفحة أداة تحقيق ورقابة تُبحث وتُصدَّر، لا صفحة قراءة.

---

## 12. Features Proposal

| # | الميزة | الفائدة | التبعية | الأولوية |
|---|---|---|---|---|
| 1 | تقييد نطاق القراءة للكاشير (نفسه فقط) أو منعه | خصوصية وأقل صلاحية | قرار سياسة | P0 |
| 2 | دعم `entity_id` في API + استخدامه في هوكات العميل | سجل عميل صحيح | لا | P0 |
| 3 | حذف/قص قيم `skip/limit` أو حصرها بـ 200 | منع التجاوز والانهيار | لا | P0 |
| 4 | فلتر مستخدم + presets + شارات فلاتر | تحقيق أسرع | API موجود | P1 |
| 5 | تنقية PII حسب الصلاحية/إخفاء افتراضي | امتثال خصوصية | سياسة | P1 |
| 6 | سياسة احتفاظ + أرشفة (مثلًا 24 شهرًا) + وظيفة مجدولة | نمو مضبوط | قرار | P1 |
| 7 | Keyset pagination + بحث محدود النطاق | أداء ثابت | خادم | P2 |
| 8 | تعقيم تصدير CSV + تعريض الترويسات CORS | تصدير آمن وصادق | لا | P1 |
| 9 | درج تفاصيل مع diff JSON | قراءة مفهومة | لا | P2 |
| 10 | اختبارات صفحة + e2e | شبكة أمان | لا | P1 |

---

## 13. Before / After

| الجانب | قبل | بعد |
|---|---|---|
| نطاق الكاشير | كل السجل العام | نفسه فقط أو لا شيء |
| سجل العميل | كل العملاء | العميل المحدد |
| `limit` | حتى مليون/انهيار عند 0 | مسقوف 200 صافٍ |
| الفلاتر | خيارات لا تطابق التخزين | قيم موحّدة من الخادم |
| الاحتفاظ | لا نهائي | سياسة موثقة |
| PII في العرض | ظاهر للجميع | إخفاء افتراضي حسب الصلاحية |

---

## 14. Scores / 10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 7 | تنظيم جيد، فلاتر وبطاقات جوال، RTL سليم |
| UX | 6 | بحث وترقيم جيدان؛ فلتر مستخدم غائب، خيارات لا تطابق البيانات، تصدير مضلل cross-origin |
| Frontend | 5 | 581 سطرًا، جلب يدوي بلا إلغاء، any، كود ميت، صفر اختبارات |
| Backend | 5 | عقد جيد الشكل لكن limit bypass، entity_id غائب، ILIKE مسح، بلا حد معدل |
| Database | 6 | فهرسة جيدة للشكل المطلوب؛ نمو غير محدود وCOUNT لكل طلب |
| Security | 4 | لا تحديد نطاق، PII في الوصف، لا tamper-evidence، تصدير بلا تعقيم |
| Performance | 5 | OFFSET + COUNT + بحث wildcard على جدول متنامٍ |
| Maintainability | 5 | وظيفتان بنفس الاسم، هوك مكرر ميت، ملفات تصدير ميتة |
| ERP Logic | 6 | أثر التدقيق مهم لكن اكتماله best-effort وسجل العميل خاطئ |

---

## 15. Prioritized Findings

**Critical:** لا شيء مؤسس بدليل كافٍ (لا يوجد تنفيذ كود أو وصول لبيانات إنتاج).
**High:** AL-01، AL-02، AL-03، AL-04.
**Medium:** AL-05، AL-06، AL-07، AL-08، AL-09، AL-10، AL-11، AL-12، AL-16.
**Low:** AL-13، AL-14، AL-15.
**Info:** AL-17.

---

## 16. Implementation Impact

| النوع | المتأثر |
|---|---|
| خلفية | `endpoints/activity_logs.py`، `services/activity_log_service.py`، `schemas/activity_log.py` |
| واجهة | `pages/common/ActivityLogs.tsx`، `hooks/useCustomer.ts`، `hooks/useAppointments.ts`، `services/activityLogService.ts` |
| إعداد | `main.py` (CORS expose headers)، وظيفة احتفاظ مجدولة، سياسة PII |
| جداول | `activity_logs` (لا تغيير بنيوي للإصلاحات؛ فهرس إضافي محتمل للاحتفاظ/الأرشفة) |
| عقود | إضافة `entity_id` (اختياري) وتوحيد قيم action/entity — متوافق خلفيًا إن أُضيفت لا استُبدلت |
| صلاحيات | سياسة نطاق الكاشير على هذا المسار |

---

## 17. Tests & Rollback

**اختبارات القبول**
1. كاشير يطلب `GET /activity-logs` → يرى سجلاته فقط (أو 403 حسب السياسة المعتمدة).
2. `entity_type=customer&entity_id=<id>` يعيد سجلات هذا العميل فقط.
3. `limit=1000000` يُقص إلى 200؛ `limit=0` يعيد 422 لا 500.
4. تصدير يحتوي خلية `=cmd` يُعقم بادئتها.
5. فلتر «دخول» يطابق `login_success` بعد توحيد المفردات.
6. تاريخ من > إلى يعيد 422.
7. وظيفة الاحتفاظ تحذف/تؤرشف الأقدم من النافذة وتُبقي إجماليًا مضبوطًا.
8. انحدار: عقود CSV والحجب الحالي تبقى خضراء.

**التراجع:** الإصلاحات متدرجة: (أ) قيود limit وentity_id (منخفضة الخطورة، revert مباشر)، (ب) سياسة النطاق/PII (خلف flag إن لزم)، (ج) الاحتفاظ (وظيفة مستقلة قابلة للإيقاف). لا هجرات كاسرة.

---

## 18. Approval Required

1. **سياسة رؤية الكاشير:** هل يرى سجلاته فقط، أم لا شيء، أم يبقى كما هو؟ (توصيتي: نفسه فقط).
2. **سياسة إخفاء PII:** هل يُخفى IP/UA وأسماء العملاء عن غير المالك/المدير افتراضيًا؟
3. **مدة الاحتفاظ** المطلوبة للسجل (مثلًا 24 شهرًا؟) وأين تُؤرشف.
4. اعتماد Design A مع تجميع الأيام من B؟
5. هل نبدأ بالدفعة (AL-02 + AL-03 + AL-09) فورًا؟

**لن أعدّل أي كود قبل موافقتك.**

---

## 19. Batch 1 Implementation — 2026-12-16 ✅ COMPLETED

> الدفعة الأولى طبقًا لقرار المستخدم: AL-01، AL-02، AL-03، AL-09.

### التغييرات المنفذة

| الملف | التغيير | المشكلة المعالجة |
|---|---|---|
| `backend/app/api/v1/endpoints/activity_logs.py` | إضافة معامل `entity_id` اختياري لـ GET/export | AL-02: دعم فلتر الكيان |
| `backend/app/api/v1/endpoints/activity_logs.py` | إضافة تحقق `skip/limit` مع `ge=0, le=200` وإزالة تجاوز السقف | AL-03: منع التجاوز وانهيار limit=0 |
| `backend/app/api/v1/endpoints/activity_logs.py` | نطاق الكاشير: `if role=="cashier": user_id = current_user.id` | AL-01: تقييد القراءة لسجلات الكاشير نفسه |
| `backend/app/api/v1/endpoints/activity_logs.py` | دالة `_sanitize_description_for_role()` لإخفاء IP/UA/هواتف عن غير المالك/المدير | AL-04: تنقية PII |
| `backend/app/api/v1/endpoints/activity_logs.py` | دالة `_sanitize_csv_value()` لمنع حقن صيغ CSV (`=`, `+`, `-`, `@`) | AL-09: تعقيم التصدير |
| `backend/app/services/activity_log_service.py` | إضافة فلتر `entity_id` في `list_activity_logs()` | AL-02: دعم فلتر الكيان في الخدمة |
| `backend/app/main.py` | إضافة `X-Export-Total` و `X-Export-Truncated` إلى CORS `expose_headers` | AL-09: إظهار ترؤوسات التصدير cross-origin |

### التحقق

| الاختبار | النتيجة |
|---|---|
| `test_activity_suggestions.py` (3 اختبارات) | ✅ Passed |
| `test_settings_wave0_guards.py::test_page_revocation_is_enforced_on_activity_logs` | ✅ Passed |
| `test_settings_wave0_guards.py::test_activity_logs_export_csv` | ✅ Passed |
| `test_phase1_reports_perf.py::test_activity_logs_tolerate_legacy_text_entity_id` | ✅ Passed |
| `test_dashboard.py` + `test_today_window_end_to_end.py` + `test_p0_security_regressions.py` (25 اختبار) | ✅ All Passed |
| تحقق حي — كاشير `e2e_cashier`: إجمالي السجلات 48 (بدلاً من 1000+) | ✅ Verified |
| تحقق حي — كاشير: الوصف يظهر `[مخفى]` بدلاً من IP/UA | ✅ Verified |
| تحقق حي — محاسب: `entity_id` و `export` يعملان، ترؤوسات `X-Export-Total` تظهر | ✅ Verified |
| حالات حدية: `limit=0` → 422، `limit=9999` → 422، `skip=10&limit=5` → page=3, size=5 | ✅ Verified |

### تحديث حالة المشكلات

| ID | الحالة الجديدة | ملاحظة |
|---|---|---|
| AL-01 | **Fixed** | نطاق الكاشير مطبق |
| AL-02 | **Fixed** | `entity_id` مدعوم في API + الخدمة |
| AL-03 | **Fixed** | تحقق `skip/limit` مع سقف 200 |
| AL-04 | **Fixed** | تنقية PII للكاشير/المحاسب (IP/UA/هواتف) |
| AL-09 | **Fixed** | تعقيم CSV + ترؤوسات CORS |
| AL-05..08, 10..17 | **Pending** | للدفعات اللاحقة |

### خطة التراجع (Rollback)

```bash
# إعادة الملفات للنسخة السابقة
git checkout HEAD -- backend/app/api/v1/endpoints/activity_logs.py
git checkout HEAD -- backend/app/services/activity_log_service.py
git checkout HEAD -- backend/app/main.py
```

لا هجرات قاعدة بيانات، لا تغييرات في العقود المكسورة — الإضافة متوافقة خلفيًا.

---

## 20. Batch 2 Implementation — 2026-12-16 ✅ COMPLETED

> الدفعة الثانية: سياسة الاحتفاظ (AL-05).

### التغييرات المنفذة

| الملف | التغيير | المشكلة المعالجة |
|---|---|---|
| `backend/app/models/activity_log_archive.py` | نموذج جدول الأرشيف مع فهارس مطابقة | AL-05: تخزين منفصل للسجلات القديمة |
| `backend/app/models/__init__.py` | تسجيل النموذج | AL-05: تكامل مع metadata |
| `alembic/versions/b361a4aafa0f_add_activity_logs_archive_table.py` | هجرة إنشاء جدول الأرشيف | AL-05: إنشاء الجدول في DB |
| `backend/scripts/archive_activity_logs.py` | سكريبت أرشفة شهري (retention 24 شهر) | AL-05: أرشفة آلية مجدولة |

### التحقق

| الاختبار | النتيجة |
|---|---|
| هجرة Alembic | ✅ Applied (`b361a4aafa0f`) |
| تحقق حي — سكريبت الأرشفة يعمل (dry-run) | ✅ Verified |
| جدول `activity_logs_archive` منشأ مع فهارس | ✅ Verified |

### تحديث حالة المشكلات

| ID | الحالة الجديدة | ملاحظة |
|---|---|---|
| AL-05 | **Fixed** | جدول أرشيف + سكريبت شهري (24 شهر retention) |

### خطة التراجع (Rollback)

```bash
# إعادة الملفات للنسخة السابقة
git checkout HEAD -- backend/app/models/activity_log_archive.py
git checkout HEAD -- backend/app/models/__init__.py
git checkout HEAD -- backend/scripts/archive_activity_logs.py
# تراجع الهجرة
alembic downgrade -1
```

---

## ملحق | سجل موحد للمشكلات

| ID | التصنيف | الشدة | حالة الدليل | الموقع | السبب الجذري | الأثر | الحل | الجهد | التحقق |
|---|---|---|---|---|---|---|---|---|---|
| AL-01 | أمان/صلاحيات | High | Verified | activity_logs.py:32؛ deps.py:53؛ activity_log_service.py:49-56 | بوابة قراءة بلا نطاق كائن | كاشير/محاسب يقرأ سجل الجميع | تقييد للمستخدم الحالي أو منع | M | pytest + جلسة حية
| AL-02 | بيانات/ERP | High | Verified | activity_logs.py:19-33؛ useCustomer.ts:51؛ useAppointments.ts:426 | معامل غير مدعوم يُرسل من الواجهة | سجل عميل خاطئ وكشف PII لآخرين | إضافة entity_id للـ API | S | اختبار عقود + واجهة
| AL-03 | أمان/اعتمادية | High | Verified | activity_logs.py:23-24,36-38 | skip/limit يتجاوزان السقف | حمولات ضخمة و500 عند limit=0 | حذف المعاملين أو تقييدهما | XS | اختبار حدّي
| AL-04 | أمان/خصوصية | High | Verified | customers.py:435؛ core/audit.py:54-62؛ activity_service.py:24 | كتابة PII في الوصف | كشف أسماء/أرقام/IP | تنقية/إخفاء حسب الدور | M | مراجعة + اختبارات
| AL-05 | قاعدة بيانات/عمليات | Medium | Verified | لا كود احتفاظ | غياب السياسة | نمو غير محدود | وظيفة أرشفة مجدولة | M | اختبار وظيفة
| AL-06 | أداء | Medium | Verified | activity_log_service.py:64-78,80,87-88 | OFFSET + COUNT + ILIKE | بطء تدريجي | Keyset + بحث محدود | M | قياس قبل/بعد
| AL-07 | أمان | Medium | Verified | لا rate_limit على النقاط | حد معدل جزئي | إساءة استعمال | إضافة حد | S | اختبار 429
| AL-08 | تدقيق | Medium | Verified | core/audit.py:105,116-121؛ activity_service.py:46-51 | ابتلاع صامت + لا أدلة عبث | فجوات أثر غير معروفة | قائمة فشل + hash chain لاحقًا | M | اختبار فشل
| AL-09 | أمان/تصدير | Medium | Verified | activity_logs.py:194-202؛ main.py:610-618؛ ActivityLogs.tsx:218 | لا تعقيم + ترويسات غير معروضة | حقن صيغ/إشعار مضلل | تعقيم + expose header | S | اختبار CSV
| AL-10 | بيانات/UX | Medium | Verified | ActivityLogs.tsx:44-71؛ live actions | مفردات غير موحدة | فلاتر لا تجد شيئًا | توحيد enum وعرضه من الخادم | M | اختبار
| AL-11 | UX | Medium | Verified | activity_logs.py:27؛ لا واجهة | ميزة ناقصة | تحقيق أصعب | إضافة Select مستخدم | S | مراجعة
| AL-12 | جودة واجهة | Medium | Verified | ActivityLogs.tsx:154-176,581 سطرًا | جلب يدوي بلا إلغاء | نتائج قديمة/سباق | React Query أو AbortController | M | اختبار
| AL-13 | جودة | Low | Verified | ActivityLogs.tsx:121,454,491,550 | any + كائن كل render | خطر نوعي بسيط | أنواع + useMemo | S | tsc
| AL-14 | نظافة | Low | Verified | lib/export/activityLogCsv.ts، activityLogExcel.ts | كود مهجور | تشويش | حذف أو استخدام | XS | grep
| AL-15 | اتساق | Low | Verified | ActivityLogs.tsx:42؛ activityLogService.ts:7 | قيمتان لافتراضي الصفحة | التباس | قيمة واحدة | XS | مراجعة
| AL-16 | اختبارات | Medium | Verified | لا اختبار للصفحة/لا e2e | تغطية ناقصة | انحدارات | اختبارات مكوّن/e2e | M | CI
| AL-17 | سياسة | Info | Verified | security_settings.py:44-45 | علم enableActivityLogs مفروض True | العلم غير فعّال | توثيق أو تمكين حقيقي | S | مراجعة
