# IMPLEMENTATION REPORT — الدفعة المنفَّذة (بعد موافقة «الكل»)

> **التاريخ:** 2026-12-17 (آخر تحديث: 2026-12-21 — **إغلاق كل بنود التدقيق**: الدفعات 1–6 + توحيد الساعة + حسم auth + INV-03 + ATT-01/ATT-02)
> **النطاق:** نفّذت **كل** بنود «الكل» المعتمدة من `APPROVAL.md` **وكل الإضافات F-01…F-10** وتحققت منها.
> **المبدأ:** لا تعديل بدون اختبار. كل بند منفَّذ له تحقق (اختبار آلي أو فحص حيّ).

---

## ✅ ما تم تنفيذه والتحقق منه

### الدفعة 1 — أمان / نزاهة (Critical) 🔴

| البند | التغيير | التحقق |
|-------|---------|--------|
| **CA-01** | إزالة PII (اسم/هاتف) من سجلات `ActivityLog`/`audit_log` في استعادة/حذف العملاء (فردي + جماعي) → استبدال بـ `customer_id` | ✅ `test_restore_log_contains_no_pii`, `test_permanent_delete_log_contains_no_pii` |
| **CA-02** | الحذف النهائي الفردي يرفض العميل النشط (`is_deleted != True` → 409) | ✅ `test_permanent_delete_refuses_active_customer`, `test_permanent_delete_allows_archived_customer` |
| **CA-03** | توحيد صلاحيات UI مع API: `canRestoreSingle`/`canBulkRestore` = owner/admin/manager (إزالة cashier، إضافة manager) | ✅ `test_manager_can_restore_single`, `test_cashier_cannot_bulk_restore` + typecheck |
| **EMP-01** | `/payroll/expected-net`: غير الإدارة يطلب موظف آخر → 403 صريح (بدل إعادة توجيه صامت)؛ self-service يعمل | ✅ `test_expected_net_self_service_allowed_other_forbidden` |

**ملف الاختبار الجديد:** `backend/tests/test_customer_archive_security.py` (7 اختبارات — كلها ناجحة).

### الدفعة 2 — ترجمة / إمكانية وصول (High) 🟠

| البند | التغيير | التحقق |
|-------|---------|--------|
| **X-I18N** | إضافة **56 مفتاح** ناقص للـ ar/en: attendance (29)، hr (23)، inventory (1)، common (1)، empArch (1)، + `tabRecords`/`tabFinancial` | ✅ فحص حيّ: **صفر مفاتيح خام** في الصفحات الست + parity ar/en |
| **ATT-01** | مغلق ضمن X-I18N: مفاتيح `attendance.*` الناقصة (`tabRecords`/`tabFinancial`/`statusAll`/`yesterdaySummary`/`savedViews`/`exportCsv`/`noRecordsForFilter`…) | ✅ فحص آلي (2026-12-21): **7/7 عينة موجودة** في ar وen |
| **IA-01** | إصلاح تباين لوني (serious): `text-warning`→`text-warning-content`، `text-success`→`text-success-content` في `ArchiveSummaryCards` | ✅ فحص حيّ axe: **0 violations** (كانت 1) |
| **INV-04** | إضافة مفتاح `inventory.inventoryTable` | ✅ |
| **HRA-01** | زر «الانتقال إلى فريق العمل» في أرشيف الموظفين الفارغ + مفتاح `empArch.goToTeam` | ✅ typecheck |

**المفاتيح المضافة (56):** انظر `frontend/src/i18n/locales/{ar,en}/owner.json` + `common.json`. حُافظت على CRLF والتنسيق (indent=2) — الـ diff يعرض الإضافات فقط.

### الدفعة 3 — UX / أداء (Medium) 🟡

| البند | التغيير | التحقق |
|-------|---------|--------|
| **CA-04** | بطاقة «إجمالي الأرشيف» تعرض الإجمالي غير المفلتر (`archiveTotal`) بدل العدد المفلتر المكرر | ✅ typecheck |
| **CA-05** | رسالة فشل الاستعادة تعرض `detail` من الـ Backend (مثل تعارض الهاتف 409) | ✅ typecheck |
| **INV-05** | `/products/facets` يرجّع الإجمالي الحقيقي (بما فيهم غير المصنّفين) لشارة «الكل» | ✅ `test_product_facets_and_logs.py` (36 اختبار منتج ناجحة) |
| **CA-07** | تحديث التعليقات القديمة في `customers_bulk.py` | ✅ |
| **INV-03** | **تأكيد سياسة إنشاء المنتج (لا تغيير سلوك):** يبقى `require_cashier_manager_owner` بدون `_require_management` — الإنشاء تسجيل كتالوج بكمية 0، وهي نفس حالة المنتج غير المخزّن التي يسمح `update_product` للـ front-desk بتعديلها؛ + تعليق توثيقي في `products_catalog.py` (13 سطرًا، صفر حذف) | ✅ **6 اختبارات جديدة** في `test_products.py`: 4 أدوار (cashier/accountant/manager/owner) → 201 و`quantity==0`، مجهول → 401، `toggle-archive` management-only — **35/35** مع `test_inventory_permissions` + facets |
| **ATT-02** | 🟢 **موثّق بلا تغيير:** `month-register` يتطلب `year`+`month` (422 بدونهما) والواجهة تمررهما في **كل** مواضع الاستدعاء الثلاثة (`MonthlyRegister` صريحًا، `MonthlyView`/`AttendanceDashboardView` عبر params) — عقد API صحيح مقصود | ✅ مراجعة كود: 3/3 مواضع تمرر الوسيطين |
| **ATT-03/ATT-04** | 🟢 ATT-03 مغلق بـ **F-01** (جولة الحضور onboarding) · ATT-04 موثّق متسق بالتصميم (register gate يشمل accountant عمدًا — قراءة فقط) | ✅ batch 5 + مراجعة كود |

### الدفعة 4 — البنود الكبيرة (بعد موافقة «الكل» على تنفيذها) 🟠

| البند | التغيير | التحقق |
|-------|---------|--------|
| **IA-02** | ترجمة كاملة لأرشيف الفواتير: **148 مفتاح** ar/en في مساحة `invoiceArchive` + تحويل 8 ملفات (الصفحة، Toolbar، SummaryCards، MonthArchiveRow، CloseReopenDialogs، الـ hook) من النصوص العربية الثابتة إلى `i18n.t(...)` | ✅ فحص حيّ: وضع English يعرض إنجليزي فعليًا (`hasEnglishStrings: true`) + صفر مفاتيح خام |
| **أسماء الشهور** | helper مشترك `monthLabel()` (ملف جديد `monthLabel.ts`) يختار `label` (إنجليزي) أو `label_ar` (عربي) حسب اللغة، مع fallbacks؛ بحث الشهر يطابق اللغتين؛ تصدير PDF يستخدم التسمية المناسبة | ✅ فحص حيّ (English): `englishMonthFound: November 2026`، `arabicMonthFound: NONE` + اختبار `invoiceArchiveMonthRow` 12/12 |
| **IA-03** | `useInvoiceArchive` → React Query (list/total/monthly) — dedupe للنداءات المكررة في StrictMode | ✅ typecheck + اختبارات |
| **IA-04** | `invoices.py`: إجمالي القفل/الملخص الشهري يستثني الفواتير **الملغاة** | ✅ 10 اختبارات invoice ناجحة |
| **CA-06** | `CustomerArchive.tsx` → React Query (list + total، invalidation بعد الاستعادة/الحذف) مع الحفاظ على CA-04/CA-05 | ✅ typecheck + `customerArchive.test.tsx` 5/5 (مع لفّ `QueryClientProvider` في الاختبار) |
| **HR-01** | قراءات HR → React Query | ✅ typecheck |
| **INV-02** | `useInventoryInsights` → React Query | ✅ typecheck |
| **INV-01** | تنظيف بيانات: المنتج id=6 (`image_url` لملف مفقود) → `image_url=NULL` في الـ DB الحيّ (**بموافقتك الصريحة**) | ✅ صفر مراجع يتيمة في `SalonPro_External\data\salon_pro.db` |

**ملاحظة بيئة:** التحقق الحيّ جرى على **:5174** لأن **:5173 مشغول بمشروع آخر** (`Supermarket Erp`)؛ باكإند Salon على **:8000**.

### الدفعة 5 — اللمسات + الإضافات (HRA-02, HR-02, F-01…F-10) 🟢💡

نفّذت عبر **13 وكيلًا متوازيًا** بملفات غير متداخلة، ومفاتيح i18n عبر staging منفصل (`tools/merge_i18n_staging.py`) دمجت **101 مفتاح** جديد ar/en (تحقق آلي من قواعد اختبار الـ i18n الصارمة قبل الكتابة).

| البند | التغيير | التحقق |
|-------|---------|--------|
| **HRA-02 + F-03 (موظفون)** | تصدير أرشيف الموظفين: endpoints جديدان `GET /exports/employees/archive/{excel,csv}` (14 عمودًا بمفاتيح ثابتة + `columns` + `q`) + حوار تصدير خفيف (صيغة/أعمدة/نطاق البحث) في `EmployeeArchive.tsx` | ✅ `test_exports_batch.py` (16 اختبارًا) + حيّ: CSV **200** + حوار يفتح بالأعمدة الـ14 |
| **HR-02** | دمج شريطي التنبيه (مستندات + عقود) في بطاقة واحدة `HrAlertsPanel.tsx` — كل عقد قابل للنقر (كان الأول فقط)، عدادات + overflow chips | ✅ `hrAlertsPanel.test.tsx` 7/7 |
| **F-01** | جولة تعريفية للحضور (6 خطوات، spotlight على `#attendance-tab-*`، auto-start مرة واحدة + زر إعادة، بلا مكتبات) — **أُصلح portal لـ `document.body`** بعد فحص حيّ كشف تصادم stacking مع السايدبار | ✅ `attendanceTour.test.tsx` 9/9 + حيّ: auto-start ✓ تخطي ✓ زر إعادة ✓ |
| **F-02** | تصدير Excel لأرشيف الفواتير: endpoints `GET /exports/invoices/archive/{excel,csv}` (`month_key`/`q`/`columns`؛ الملغاة تظهر بحالة «ملغاة») + زر عام في الصفحة + زر شهري | ✅ اختبارات + حيّ: `month_key=2026-11` → **200** |
| **F-03 (عملاء)** | `columns` param على تصدير أرشيف العملاء الموجود + popover أعمدة (12 checkbox) — التصدير الكامل ما زال byte-identical | ✅ `customerArchive.test.tsx` 10/10 + حيّ: popover بـ12 checkbox |
| **F-04** | تصعيد تنبيهات العقود **3 مستويات**: عادي ≤30 / عاجل ≤15 / حرِج ≤7 (titles مختلفة ⇒ إشعار جديد عند كل مستوى؛ dedupe كما هو) + أيام متبقية لكل عقد في الرسالة | ✅ `test_expiry_reminders.py` 21 + scheduler 15 |
| **F-05** | الصفوف الملغاة: tint أحمر + شطب على الإجمالي + الشارة القائمة (3 إشارات غير لونية)؛ التوكيد أن الإجماليات مستثنية أصلًا (IA-04) | ✅ اختبارات monthRow + فحص نصوص |
| **F-06** | تحديد جماعي في أرشيف الموظفين: checkboxes + select-all + شريط جماعي (استعادة عبر `Promise.allSettled` مع تقرير جزئي / تصدير المحدد عبر `/employees/export?ids`) | ✅ `employeeArchiveBulkExport.test.tsx` 10/10 |
| **F-07** | «حذف بواسطة» مع **الدور** (`role` أُضيف لـ `UserBrief` باسوميًا) + tooltip (تاريخ+اسم+دور) + «غير مسجل» عند الغياب | ✅ اختبارات + حيّ |
| **F-08** | لوحة تهيئة مرئية في صفحة HR: endpoint تجميعي `GET /employees/onboarding-summary?within_days=30` (snake_case، cap=25، بدون N+1) + `OnboardingPanel` (progress bars + خطوات متبقية ثنائية اللغة + navigating للبروفايل) | ✅ `test_onboarding_summary.py` 8 + `onboardingPanel.test.tsx` 9 + حيّ: endpoint **200** (لوحة مخفية = لا موظفين جدد في الـ DB — صحيح) |
| **F-09** | فلترة متقدمة داخل الشهر: حالة (الكل/نهائية/ملغاة) + نطاق تاريخ (clamp داخل الشهر) + بحث عميل/فاتورة (debounce 400ms) + مسح الفلاتر — server-side عبر `GET /invoices` الموجودة | ✅ `invoiceArchiveFilters.test.tsx` 8 + `MonthRow` +7 + حيّ: شريط الفلاتر يظهر |
| **F-10** | إخفاء اختياري للراتب: `hide_salaries_in_hr` في BusinessSettings (migration `hidesal20261` قابلة للتراجع + GET camelCase + PATCH `/business-settings/shop` owner/admin) + `useHideSalaries` (fail-open) + أقنعة في `EmployeeTable`/`EmployeeCardGrid` + toggle للمالك/المدير | ✅ `test_salary_hiding_setting.py` 7 + `salaryHiding.test.tsx` 16 + حيّ: migration مطبقة على الـ DB + toggle ظاهر للمالك |

**معماريًا:** F-08/F-10 استغلّا أنظمة موجودة (onboarding checklists + BusinessSettings toggles) بدل بناء من الصفر؛ F-04 طوّر `expiry_reminders_service` الموجود ( Scheduler job جاهز)؛ F-09 استخدم فلاتر `GET /invoices` الموجودة (بلا تغيير backend).

### الدفعة 6 — الملاحظات الاختيارية الثلاث (بموافقتك) 🟢

| البند | التغيير | التحقق |
|-------|---------|--------|
| **WebSocket 403 (dev)** | **السبب الجذري:** `_origin_allowed` في `notifications.py` يخزّن قائمة origins ثابتة (5173/3000) بينما الفرونتاير عمليًا على **:5174** (Vite يتقدم تلقائيًا إلى 5174 عندما 5173 مشغول — وحالته على جهازك كذا). REST سليم لأنه عبر Vite proxy (same-origin) لكن WS يفحص Origin. **الإصلاح:** إضافة `localhost:5174` + `127.0.0.1:5174` لقائمة التطوير (سطران + تعليق) — `BACKEND_CORS_ORIGINS` ظل مخرج الإعداد للإنتاج | ✅ `test_notifications_ws_origin.py` **11 اختبارًا** (unit + endpoint: 101 مع توكن، 4401 بلا توكن بعد نجاح البوابة، 4403 لevil origin) + 20 notification + 11 auth-cookies |
| **approvalsPage flakes** | **التشخيص: لا يوجد أي باج في كود WIP بتاعك** —(Group «تصفية حسب الطابور» يُرسم مرة واحدة في `ApprovalsPage.tsx:660-699`). الفشل كان **تسريب DOM في ملف الاختبار نفسه**: `vi.resetModules()` + استيراد ديناميكي كان يعيد تقييم كامل مخطط المكوّنات قبل كل اختبار → تحت الحمل انتهى الـ timeout والاستيراد المعلّق حُل **بعد** الـ cleanup → نسخة صفحة متسربة في الـ DOM → الاختبار التالي شاف مجموعتين. **الإصلاح (ملف الاختبار فقط):** استيراد static + `renderPage` متزامن + حذف resetModules + `asyncUtilTimeout` 15s→5s (تحت `testTimeout` عشان الفشل يبقى مقروءًا مش تسريب) + استعلامات `within(container)` | ✅ **10/10 × 3 Runs متتالية** + 105 اختبارًا مع 9 ملفات مجاورة + tsc=0 — **صفر تغيير في كود التطبيق** |
| **ترجمة PDF الفواتير** | `handleExportPDF` بقى **لغويًا**: عربي RTL (النصوص الحالية كما هي حرفيًا — صفر انزياح نسخ) / إنجليزي LTR جديد. إعادة استخدام 4 مفاتيح موجودة + **12 مفتاحًا جديدًا** (`invoiceArchive.pdf*`) + `monthLabel()` لأسماء الشهور + عملة محايدة `Intl.NumberFormat` + كود العملة من `getCurrency()` (مؤمنة لكل عملات) + تواريخ locale-aware + `escapeHtml` متطابق في اللغتين + تنسيق `text-align: start/end` منطقي يخدم اللغتين | ✅ `invoiceArchivePdf.test.tsx` **7 اختبارات** (RTL/LTR، غياب أي حرف عربي في EN، تكافؤ البيانات بين اللغتين، تدفق الطباعة) + 34/34 مع ملفات الأرشيف |

**دمج i18n:** مفتاحا `pdf` (12) دُمجا في `owner.json` ar/en — الإجمالي التراكمي للجلسة: **113 مفتاحًا** (101 + 12).

**التحقق الحيّ النهائي (بعد إعادة تشغيل السيرفرين):**
- **WS:** `ws://localhost:5174/api/v1/notifications/ws/1` متصل و**صفر أخطاء console** (لا 403) — `connectedOk: true`.
- **PDF عربي:** `dir="rtl" lang="ar"` + عنوان «تقرير أرشيف الفواتير» + شهر «ديسمبر 2026» + «ج.م» + صفر مفاتيح خام.
- **PDF إنجليزي:** `dir="ltr" lang="en"` + «Invoice archive report» + «November 2026» + «EGP» + **صفر حرف عربي** + صفر مفاتيح خام.
- **axe** على أرشيف الفواتير: 0 violations.
- **الجري الكامل النظيف (بدون حمل متوازٍ):** **161 ملف / 1231 اختبار — كلها نجحت** (`VITEST_EXIT=0`) — إثبات نهائي لاستقرار `approvalsPage`.

### جري backend الكامل النهائي — 1641 ناجح / 4 فشل / 32 استبعاد (ونسبة الفشل الأربعة)

الفشل **ليس من تعديلات هذه الجلسة** — أدلة الإسناد:

1. **التوقيت:** الملفات الأربعة الفاشلة اجتازت في الجري الكامل 00:15 (1617/1618). بينه وبين جري 07:50 عُدِّلت طبقة الـ Auth — `auth_cookies.py` + `deps_auth.py` (07:24)، `csrf.py` + `main.py` (07:25)، `auth.py` (07:26)، وثلاثة اختبارات أمان حدّثها صاحبها (07:29–07:33) — **شغل المستخدم الحيّ الجاري** (cookie-fallback auth: «header first, cookie second» + إعادة بناء 401/403 + CSRF).
2. **نمط الفشل 100% دلالات auth:** «مجهول» يرجع **200 أو 403 بدل 401** — بالضبط ما يغيّره تصميم الكوكيز الجديد (عملاء الاختبار التي كانت تعتمد «بلا header = مجهول» قد تحمل الآن session cookie).
3. **التعارض صفري:** ملفات الجلسة (توحيد الساعة 07:12–07:16 + WS 07:35–07:36) منفصلة تمامًا عن ملفات auth (07:24–07:33)، وكل مجسّات انحدار الجلسة خضراء (494 + 42 + 10). الفشلان المتعلقان بـ employees/onboarding يظهران **قبل** تنفيذ أي منطق endpoint (أرقام حالة للمجهول) — تعديلات الـ cutoff/serializers لا يمكن أن تغيرها.
4. **اختبارات أمان المستخدم نفسها** التي حدّثها (test_auth_cookies / test_p0_security_regressions / test_totp_enforcement / test_phase3_security) — **نجحت كلها** في نفس الجري.

**الفشل الأربعة:** `test_exchange_rates_endpoint_shape` · `test_expense_receipt_download_requires_auth...` · `test_onboarding_summary::test_view_gate_allows_accountant...` · `test_owner_operating_summary::test_a_manager_may_read_it...` (ملف الاختبار نفسه معدل محليًا من المستخدم).

### ✅ الجري النهائي النظيف (بعد حسم الفشل الأربعة): **1668 ناجح / 0 فشل / 32 استبعاد** (`PYTEST_EXIT=0` — 15 دقيقة)

### ✅ الجري الكامل الأخير (بعد INV-03 + HRA-03 + تغييرات جلسة متوازية 21:12–21:18): **1690 ناجح / 0 فشل / 32 استبعاد** (1722 مُجمَّع · `PYTEST_EXIT=0` — 17:37)

شمل كل ما في شجرة العمل حتى 21:18 — بما فيها تعديلات جلسة أخرى متوازية على ~33 ملف app (إعادة تسمية `require_owner_or_manager` → `require_owner_manager_or_accountant` + بوابات فصل مهام جديدة `require_payroll_decider`/`require_discount_approver`) — **بلا أي تعارض**. الفرق عن 1668: +7 اختباراتي (6 INV-03 + 1 HRA-03) + اختبارات جلسات متوازية (ومنها حذف اختبار واحد في `test_working_hours.py` ضمن تعديل 21:13). تحقق مستقل: `--collect-only` → 1722 = 1690 + 32 ✓.

### ✅ حسم الفشل الأربعة (21:30 → 21:45) — كلهم أخضر

التشخيص تأكد: عقد auth الجديد سليم (**بلا Credentials = 401** عبر `_credentials_exception()`)؛ الفشل كان **تسريب session cookie في TestClient** — `auth_headers()` يسجّل دخولًا يترك الكوكيز في الـ jar، و«المجهول» التالي صار مصادَقًا. الإصلاح بنمط المستخدم نفسه (`client.cookies.clear()`):

| الاختبار | الإصلاح | النتيجة |
|----------|---------|---------|
| `test_exchange_rates_endpoint_shape` | تصفير الـ jar قبل طلب «المرفوض» (تسريب جلسة owner) | ✅ |
| `test_expense_receipt_download...` | **إصلاح المستخدم نفسه (21:24)** — تحقق سلبية من الوكيل أنه فعّال | ✅ |
| `test_onboarding_summary::test_view_gate...` | تصفير الـ jar بين assertions الـ cashier والمجهول (تسريب جلسة cashier → 403 بدل 401) | ✅ |
| `test_owner_operating_summary::test_a_manager_may_read...` | هكنكا واحد (~سطر 287): تصفير قبل طلب «ليس عامًّا» — **للمراجعة في diff الـ WIP بتاعك** | ✅ |

**التحقق:** الأربعة معًا **4/4** (فحص مستقل) · الملفات الثلاثة كاملة **32/32** · sanity على `-k "auth or token or session or cookie or security"` → **172 ناجح / 0 فشل** شاملة كل اختبارات أمان المستخدم · **صفر تغيير في كود التطبيق** (لا `backend/app/**` ولا conftest/helpers). ملاحظة للمراجعة: تعديل `test_owner_operating_summary.py` محلي أصلًا (WIP) — التغيير الجديد هكنكا واحد فقط (~287).

---

## 📊 نتائج التحقق الإجمالية

| الفحص | النتيجة |
|-------|---------|
| **TypeScript (`tsc --noEmit`)** | ✅ 0 أخطاء (بعد دمج 101 مفتاح i18n) |
| **اختبارات frontend كاملة (vitest)** | ✅ **161 ملف / 1231 اختبار — كلها نجحت** في الجري النهائي النظيف (`VITEST_EXIT=0`، بدون حمل متوازٍ) — بعد تثبيت `approvalsPage` (كان 1196/1198 مع فشلين لحمل الجهاز) |
| **اختبارات backend كاملة (pytest)** | ✅ **1618 اختبار / 13.5 دقيقة** — الفشل الوحيد آنذاك (`test_same_day_salary_correction`) كان عيب نافذة UTC/محلي **موجودًا مسبقًا — وأُصلح جذريًا بموافقتك** (الدفعة «توحيد الساعة»): +5 اختبارات جديدة حتمية، والملف 10/10، وانحدار 494+42 اختبارًا affected-areas صفر فشل |
| **الجري الكامل الأخير (backend)** | ✅ **1690 ناجح / 0 فشل / 32 استبعاد** (1722 مُجمَّع، `PYTEST_EXIT=0`) — يشمل كل الإصلاحات + INV-03/HRA-03 + تغييرات جلسة متوازية (21:12–21:18) |
| **اختبارات الدفعة 5 الجديدة** | ✅ exports 16 + onboarding-summary 8 + expiry tiers 21 + salary-setting 7 + tour 9 + hrAlerts 7 + onboardingPanel 9 + salaryHiding 16 + employeeArchiveBulk 10 + invoiceFilters 8 + monthRow +7 + customerArchive 10 |
| **اختبارات ما قبل الدفعة 5 (عدم انحدار)** | ✅ عملاء 38 + منتجات 36 + رواتب 12 + فواتير 10 + أمان 7 + `invoiceArchiveMonthRow` 12/12 |
| **فحص حيّ (Playwright + axe)** | ✅ الصفحات الست: **صفر مفاتيح خام + صفر axe violations** (بما في ذلك حالة أرشيف الفواتير **الممدودة** — الفولت الوحيد الظاهر سابقًا كان خطأ سكربت فحص عندي لا في التطبيق) |
| **فحص حيّ — ميزات الدفعة 5** | ✅ الجولة (auto-start + تخطي + زر إعادة) · فلاتر الفواتير (chips + تاريخ + بحث) · Excel شهري `month_key=2026-11` → **200** · CSV موظفين → **200** · popover أعمدة العملاء (12 checkbox) · toggle الراتب ظاهر للمالك · `onboarding-summary` → **200** (اللوحة مخفية = لا موظفين جدد في الـ DB الحيّ — سلوك صحيح) |
| **أسماء الشهور بالإنجليزي (الدفعة 4)** | ✅ `englishMonthFound: November 2026`، `arabicMonthFound: NONE` |
| **Migration على الـ DB الحيّ** | ✅ `hidesal20261` طُبقت تلقائيًا عند إقلاع الباكإند (عمود `hide_salaries_in_hr` موجود + `alembic_version` محدث) |

### عيوب مكتشَفَة أثناء التحقق

1. **نافذة ساعة في سجل الرواتب (موجود مسبقًا) — ✅ أُصلحت بموافقتك (2026-12-20):**
   - **السبب الجذري:** عمود `hire_date` يخزّن **naive UTC** (`server_default=func.now()` = CURRENT_TIMESTAMP في SQLite)، بينما منطق «نفس اليوم» في `record_compensation_if_changed` يقارن بـ `salon_now().date()` (**محلي**). بين 00:00 والفجر محليًا يختلف التاريخان → راتب «نفس اليوم» يُضاف كصف بدل استبدال صف اليوم.
   - **الإصلاح (اتفاقية المشروع نفسها في `core/clock.py`: «التخزين UTC دائمًا» + helper `utc_to_salon_naive`):** التوحيد **عند القراءة** — كل موضع يشتق «يوم عمل» من `hire_date` يحوّل UTC→محليًا أولًا. **التخزين لم يتغير** (متفق مع الاتفاقية) و**لا migration ولا تعديل بيانات**. المواضع (7 ملفات):
     1. `employee_service._history_start` (الجوهري: بذور عقود/تعويضات التاريخ)
     2. `employee_service.archive_instant` (مقارنة آخر يوم عمل بتاريخ التعيين)
     3. `absence_service._hire_date` (الغيابات + الحضور + لوحة الحضور — 3 مستهلكين)
     4. `payroll_service` (clamp بداية حساب الرواتب على يوم التعيين)
     5. `schemas/employee.py` (فاليداتور «العقد لا ينتهي قبل التعيين» ×2)
     6. `employees.py` (cutoff الـ onboarding-summary بـ `salon_day_bounds_utc` + serializerين لتاريخ التعيين)
     7. `exports.py` (خليتا تاريخ التعيين في تصدير الموظفين العادي والأرشيف)
   - **الاختبارات:** 5 اختبارات جديدة حتمية في `test_employee_history.py` (تحاكي النافذة بثوابت زمنية — تعمل مهما كان وقت تشغيل الجري): **10/10** في الملف · انحدار **494 اختبارًا** (275 employee/absence/payroll/export/penalty + 219 attendance/presence/barber/shift) **صفر فشل** · import OK · الباكإند أعيد تشغيله بالإصلاح.
   - **شهادة الأدلة (قبل الإصلاح):** نجح 124/124 نحو 23:00 · فشل عبر منتصف الليل (12-19 UTC مقابل 12-20 محلي) · فشل معزولًا 01:45 · نجح 5/5 بعد 02:05 بدون تغيير — ثم أُصلح جذريًا.
2. **`approvalsPage.test.tsx` حساس للحمل (WIP المستخدم) — ✅ حُسم (الدفعة 6):** التشخيص أثبت **سلامة كود التطبيق** (لا باج تكرار رسم)؛ المشكلة كانت في ملف الاختبار نفسه (تسريب DOM بعد timeout تحت الحمل). ثبّت الإصلاح: **10/10 × 3 Runs متتالية + 105 مع 9 ملفات مجاورة** — بتغييرات في ملف الاختبار **فقط**، وصفر تغيير في كود الـ WIP. التفاصيل في قسم الدفعة 6.

### لقطة ما بعد الإصلاح (حيّ)

| الصفحة | مفاتيح خام | axe violations |
|--------|------------|----------------|
| manager-hr | NONE ✅ | 0 |
| attendance | NONE ✅ | 0 |
| invoices-archive | NONE ✅ | 0 (كانت 1) |
| owner-customers-archive | NONE ✅ | 0 |
| inventory | NONE ✅ | 0 |
| manager-hr-archive | NONE ✅ | 0 |

**الأدلة:** `AUDIT_V3.1_HR_INVENTORY/evidence/post-fix/` (لقطات + `post-fix-summary.json`).

---

## ⏳ ما تبقّى

**لا شيء من البنود المعتمدة** — HRA-02/HR-02 وF-01…F-10 كلها منفذة ومتحققة (الدفعة 5 أعلاه). المتبقي اختياري بحت:

### ملاحظات خارج النطاق (مش انحدارات من هذا الشغل)
- ~~نافذة الرواتب UTC/محلي~~ — **أُصلحت بموافقتك** (انظر «عيوب مكتشَفة» أعلاه).
- ~~`approvalsPage` flakes~~ — **حُسمت** (الدفعة 6: تثبيت في ملف الاختبار فقط، كود WIP سليم).
- ~~WebSocket 403~~ — **أُصلح** (الدفعة 6: origins قائمة التطوير + 5174، مع 11 اختبارًا).
- ~~تصدير PDF لأرشيف الفواتير~~ — **تُرجم كاملًا** (الدفعة 6: عربي RTL / إنجليزي LTR حسب اللغة).
- **توثيق F-04:** عناوين إشعارات الخادم عربية فقط (نمط النظام كله — مفيش i18n للإشعارات الخلفية)؛ المستويات الثلاثة تظهر في العنوان فقط.
- **توثيق F-02:** تصدير Excel لشهر **غير مقفل** يُنتج ملفًا فارغًا (نطاق «الأرشيف» = الشهور المقفلة حصرًا) — سلوك مقصود وموثق في الكود.
- **توثيق F-10:** سياسة الإخفاء: الإعداد شغال = مقنّع لـ Manager/Accountant، وOwner/Admin دايمًا يشوفوا (fail-open لو الإعداد مش متاح). الـ toggle حاليًا في رأس جدول الموظفين (عرض الجدول) — نقله لصفحة الإعدادات ممكن لاحقًا.

---

## 🔒 ما لم ألمسه (عمداً)

- بوابات الصلاحيات الأساسية (`require_*`) — متينة.
- منطق `month_closures` / `apply_punch` / PIN / idempotency (عدا استثناء الملغاة من الإجمالي في IA-04 حسب الموافقة).
- `ProductThumb` fallback، optimistic locking، audit atomic.
- **منطق سجل الرواتب/التعويضات** — عيب نافذة الساعة (UTC/محلي) **أُصلح بموافقتك الصريحة** (2026-12-20): تحويل عند القراءة فقط (`utc_to_salon_naive`)، **بلا تغيير تخزين أو بيانات تاريخية** — التفاصيل والاختبارات في قسم «عيوب مكتشَفة».
- **ميزات approvals كلها** (WIP غير مثبت من المستخدم) — لم يلمسها أي وكيل في أي دفعة.
- **تعديلات البيانات الحيّة:** تنظيف `image_url` اليتيم للمنتج id=6 (INV-01 — بموافقتك الصريحة) + **تطبيق migration `hidesal20261` على الـ DB الحيّ** (إضافة عمود `hide_salaries_in_hr` بقيمة افتراضية 0 — إجراء تلقائي من التطبيق نفسه عند الإقلاع، قابل للتراجع بـ downgrade). لا تغييرات بيانات أخرى.
- **لم أعمل reset/checkout** — شغلك الحالي (dirty repo) محفوظ.

---

## 🧭 الخطوة التالية

**كل بنود التدقيق مغلقة** — لم يبقَ إلا قرار منتج واحد:

1. ~~قرار نافذة الرواتب~~ — **منفَّذ** (توحيد الساعة عند القراءة، 7 مواضع + 5 اختبارات).
2. ~~تثبيت اختبارات `approvalsPage`~~ — **منفَّذ** (الاختبار فقط؛ WIP سليم).
3. ~~WebSocket 403~~ — **منفَّذ** (origins + اختبارات).
4. ~~ترجمة PDF الفواتير~~ — **منفَّذ** (لغوي بالكامل).
5. ~~البنود الأصلية~~ — «الكل» + HRA-02/HR-02 + F-01…F-10 — كلها منفَّذة ومتحققة.
6. ~~INV-03~~ — **مغلق**: السياسة مؤكدة (إنشاء المنتج للـ front-desk بكمية 0) + تعليق توثيقي + 6 اختبارات (35/35).
7. ~~ATT-01/ATT-02/ATT-03/ATT-04~~ — **مغلقة** (i18n ضمن X-I18N · `month-register` موثّق بالتصميم · جولة الحضور F-01 · register gate متسق).
8. ~~فشل اختبارات auth الأربعة~~ — **محسوم** (عزل cookie-jar بنمط المستخدم — 3 اختبارات + إصلاحك 21:24، والجري الكامل: **1668 ناجح / 0 فشل**).

**✅ HRA-03 (🟢 منخفض) — محسوم 2026-12-21 بقرار المستخدم: «الإبقاء كما هو».**
`restore_employee_record` يعيد دائمًا `status='active'` — حتى لو كان الموظف **موقوفًا (suspended)** قبل أرشفته (`archive_employee_record` يكتب `resigned` فوق الحالة دون حفظها). **مقصود:** الأرشفة تعني انتهاء فترة العمل فتنتهي معها حالة الإيقاف؛ الإيقاف مجددًا يُدار من شاشة الموظف. بلا تغيير سلوك: تعليق توثيقي في `employee_service.py` (**+7/−0**) + اختبار تثبيت `test_restore_from_a_suspended_archive_returns_active_by_policy` في `test_employees_archive.py` (**+28/−0**) — ✅ **31/31** (17 أرشيف + 10 تاريخ + 4 إحصائيات).

**كل بنود التدقيق مغلقة الآن** (المتبقي صفر). أي اتجاه قادم سيكون ميزة جديدة من عندك أو عيبًا جديدًا يظهر من الفحص.
