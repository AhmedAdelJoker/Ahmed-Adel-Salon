# MASTER PROJECT AUDIT — Salon Management Pro

> **النوع:** تدقيق شامل Read-Only على مستوى المشروع بالكامل (وليس Design System فقط).
> **التاريخ:** 2026-12-15
> **الحالة المرجعية:** `HEAD f038015` + شجرة العمل الحالية غير المودَعة (تغييرات المستخدم في التقدم).
> **قاعدة العمل:** AUDIT → REPORT → APPROVAL → IMPLEMENT → TEST → REPORT → STOP.
> **لا تعديل على كود المشروع في هذه المرحلة.** الملف الوحيد الذي أُنشئ هو هذا التقرير.

---

## 0. منهجية التدقيق والوكلاء

تم تنفيذ التدقيق باستخدام **Subagents حقيقية** متوازية في هذه البيئة، بإجمالي **9 وكلاء تدقيق متخصصين** + المنسق الرئيسي:

| الوكيل | المجال | كيف نُفِّذ |
|---|---|---|
| AGENT 01 | Chief Software Architect | المنسق الرئيسي (جولة Recon على `main.py`، `api.py`، `session.py`، `route-registry.tsx`، CI، الهجرات) |
| AGENT 02 | UI/UX & Product Designer | Subagent متخصص (مع AGENT 11) |
| AGENT 03 | Frontend Engineering | Subagent متخصص |
| AGENT 04 | Backend Engineering | Subagent متخصص |
| AGENT 05 | Database Architect | Subagent متخصص |
| AGENT 06 | Security Specialist | Subagent متخصص |
| AGENT 07 | Financial & Business Logic | Subagent متخصص |
| AGENT 08 | Performance Engineer | Subagent متخصص |
| AGENT 09 | QA Automation | Subagent متخصص (مع AGENT 10) |
| AGENT 10 | DevOps & Deployment | Subagent متخصص (مع AGENT 09) |
| AGENT 11 | Accessibility & Localization | Subagent متخصص (مع AGENT 02) |
| AGENT 12 | Integration & Workflow | Subagent متخصص |

**قيود التدقيق (مهمة للشفافية):**
- تحليل ساكن فقط: لم تُشغَّل الاختبارات، ولم يُشغَّل السيرفر، ولم تُفتح قواعد بيانات `.db` الحقيقية، ولم تُنفَّذ هجرات.
- لم تُقَس أوقات أداء ميدانية (LCP/INP/CLS) — أي ذكر للأداء نوعي ومبني على الكود، وليس قياسًا.
- نسب التباين محسوبة رياضيًا من قيم الـ tokens وفق صيغة WCAG، وليست مقاسة على شاشة.
- الصفحات: تم فحص 8 صفحات رئيسية بعمق (Login، Dashboard، POS، Appointments، Cashbox، Settings، Customers، Payroll) بدل كل صفحة من 74.
- `public-site/` وElectron runtime مشمولان بدرجة أخف.
- الشجرة كانت تتغير أثناء التدقيق (WIP)، وأرقام الأسطر تعكس حالة القراءة.
- بعض النتائج فرضيات (موسومة بـ **H**) تحتاج تحققًا زمن تشغيل.

**وسم الأدلة:**
- ✓ = تم التحقق منها مباشرة بواسطة المنسق بقراءة الكود.
- بدون وسم = دليل ساكن من الوكيل المتخصص (ملف:سطر).
- (H) = فرضية غير مؤكدة.

---

## A. Executive Summary

### الحالة العامة
المشروع في مستوى نضج عالٍ مقارنةً بما يُتوقع: طبقات واضحة، أموال بـ Decimal، أقفال صفّية وCAS على PostgreSQL، مفاتيح Idempotency على مستوى قاعدة البيانات، سجل مسارات مركزي في الواجهة، تحصين Electron، وCI استثنائي العمق (pytest + Postgres حقيقي + Alembic drift + Bandit/Gitleaks/CodeQL + تدقيق صلاحيات + تشغيل إنتاجي).

لكن التدقيق وجد **0 مشكلات P0، و8 مشكلات P1، و75 P2، و43 P3** (الإجمالي 126) — أغلب الـ P1 متركز في مسارات المال والتزامن وحزمة الإصدار، وليست في الأساس الأمني للمصادقة.

### نقاط القوة
1. **المصادقة والأمان الأساسي:** Argon2id، JWT bearer-only مع jti denylist وtoken_version، تدوير refresh tokens، رفع ملفات مُحصَّن (magic bytes + re-encode عبر Pillow).
2. **سلامة الأموال جزئيًا:** `Decimal` في الصندوق، قيود `CHECK` وpartial unique indexes وidempotency على الفواتير وحركات الصندوق.
3. **قابلية الاختبار والبوابات:** 180 ملف اختبار للباك إند، 151 ملف اختبار للفرونت إند، وCI يغطي الترحيل على PostgreSQL الحقيقي وتزامنه.
4. **الواجهة:** `route-registry.tsx` مصدر واحد للصفحات والصلاحيات والقوائم، مع lazy loading شامل.

### نقاط الضعف الحرجة (ملخص الـ P1)
1. **مسودة الفاتورة تتجاوز خط أنابيب البيع:** لا VAT، لا عمولة حلاق، لا بوابة وردية/قناة دفع، ولا حد خصم الكاشير عند الترسيل (SYS-001).
2. **النقد المتوقع في الدرج لا يخصم المرتجعات:** المرتجع الجزئي يُخصم مرتين فيظهر عجز وهمي عند الإغلاق (SYS-014).
3. **مسار `issue-invoice` معرّف مرتين:** النسخة التي تختبرها الاختبارات غير قابلة للوصول (SYS-018 ✓).
4. **فقد تحديث محتمل على SQLite:** مسارات الخزينة/النقاط تقرأ-تعدّل-تكتب دون قفل صفّي (SYS-025 ✓).
5. **XSS في نافذة طباعة الحجوزات:** أسماء العملاء تُدرج خامًا في `document.write` (SYS-039 ✓).
6. **`async def` مع SQLAlchemy متزامن:** يحجب حلقة الأحداث لكل الطلبات (SYS-054 ✓).
7. **تباين أزرار الإجراء الأساسية:** ≈3.65:1 في الثيم الداكن، أقل من AA (SYS-085 ✓).
8. **سير إصدار Electron لا يبني الفرونت إند:** قد يُنتج حزمة بلا واجهة على runner نظيف (SYS-113 ✓).

### ما لم يمكن فحصه
- زمن التشغيل الفعلي والسباقات الحقيقية (تحتاج Postgres/بيئة تشغيل).
- كل صفحات الواجهة الـ74 وملفات الترجمات بالكامل.
- بيانات الإنتاج الحقيقية (لم تُفتح ملفات `.db`).
- محتوى `public-site/` تفصيليًا.

---

## B. Architecture Assessment

### B.1 البنية الحالية

| الطبقة | التقنية | الموقع |
|---|---|---|
| Frontend ERP | React 18.2 + TS + Vite 8 + Tailwind 4 + TanStack Query + React Router 7 + i18next + Electron 44 | `frontend/src` (937 ملف ts/tsx) |
| Backend API | FastAPI 0.141 + SQLAlchemy 2 + Pydantic 2 + Alembic + APScheduler + Uvicorn | `backend/app` (330+ ملف) |
| قاعدة البيانات | SQLite افتراضيًا (WAL، busy_timeout، NullPool) + PostgreSQL اختياري (UTC، READ COMMITTED) | `backend/app/db` |
| Public site | Vite + React + Tailwind 4 + prerender | `public-site/` |
| التغليف | Electron + electron-builder + PyInstaller | `frontend/electron-main.cjs`، `backend.spec` |

**الراوترات:** 86+ وحدة endpoint تُجمَّع في `backend/app/api/v1/api.py` (491 مسارًا إجمالًا، 213 مع `response_model`). **الترتيب مهم:** مسارات ديناميكية مثل `/appointments/{id}` تُظلّل مسارات لاحقة إن سُجّلت قبلها (وقد حدث ذلك فعليًا — SYS-018).

**الواجهة:** `route-registry.tsx` هو SOT للصفحات والقوائم والصلاحيات ومصفوفة الأذونات؛ كل الصفحات `lazy()`. التقسيم `pages/` (shell) مقابل `features/` (تنفيذ) مقصود لكنه غير موثّق.

**التزامن:** جلسة SQLAlchemy متزامنة لكل طلب، `commit` يملكه الـ endpoint؛ APScheduler داخل العملية محمي بـ Redis locks؛ WebSocket fan-out عبر Redis pub/sub؛ SQLite أولًا مع دعم PostgreSQL.

### B.2 المشاكل المعمارية الرئيسية
1. **دوران الاعتماديات:** خدمات تستورد داخليات الـ endpoints (`payroll_discharge_service.py`, `scheduled_reports.py`, `approvals.py`)، و`crud/core_business.py` يستورد service (SYS-056).
2. **تكرار مصدر الحقيقة المالي:** حساب الإجماليات موزع بين `PosCheckoutService.calculate_totals` و`core/invoice_totals.recompute_invoice_totals` و`pos_shift_service` و`pos_shifts.py` — أدى فعليًا إلى اختلاف نتائج (SYS-001، 002، 015).
3. **دلالات SQLite غير مكتملة:** الكود يعتمد على أقفال صفّية غير موجودة على SQLite (SYS-025/026/027) رغم أنه المحرك الافتراضي في نسخة Electron.
4. **اختلاط async/sync:** معالجات `async def` تنفّذ DB متزامنًا (SYS-054).
5. **حدود الوصول للبيانات في الواجهة:** 496 استدعاء `api.*` مباشرًا في 132 ملفًا مقابل طبقة services مهجورة جزئيًا، و89 مصفوفة queryKey مضمّنة (SYS-068/069/070).
6. **عقد الـ API غير مُوحَّد:** 777 `HTTPException` مقابل 32 `http_error`، وثلاثة أشكال لأجسام الأخطاء (SYS-055).
7. **الإصدار والنسخ الاحتياطي:** لا نسخ احتياطي تلقائي للقاعدة قبل الهجرات التدميرية، والـ updater يكتب فوق التطبيق الحي (SYS-034).

### B.3 التوصيات المعمارية
1. **مسار مالي واحد:** كل إنشاء/ترسيل فاتورة يمر عبر `PosCheckoutService`، وكل اشتقاق للنقد من دفتر حركات الصندوق، وتصنيف التندر من `InvoicePayment` في كل الشاشات.
2. **استراتيجية كتابة SQLite:** `BEGIN IMMEDIATE` لجلسات الكتابة + تحديثات CAS على الأرصدة.
3. **عقد API موحّد:** معالج أخطاء عام واحد + Pydantic schemas لكل PATCH.
4. **اتفاقيات الواجهة:** Query Key Factory، حد data-access واحد، وإبطال عبر mutations.
5. **بوابات جودة حقيقية:** حد أدنى للتغطية، نقل اختبارات a11y E2E إلى CI الجذري، وvisual regression.
6. **سلامة الإصدار:** بناء الفرونت إند داخل سير الإصدار + توقيع Authenticode + نسخة احتياطية/استرجاع.
7. **سداد دين i18n/a11y** تدريجيًا مع اختبارات parity.

---

## C. Module-by-Module Assessment

> كل وحدة: ما فُحص، أهم المشاكل (IDs)، والتوصية.

### C.1 المواعيد والحجوزات (Appointments / Bookings)
- **السطح:** 6 وحدات endpoint (appointments + analytics + bulk + export + invoicing + reception board)، صفة `bookings` كبيرة في الفرونت إند (WIP نشط).
- **المشاكل:** SYS-018 (P1 ✓)، SYS-019، SYS-020، SYS-021، SYS-022، SYS-023، SYS-024، SYS-027.
- **التوصية:** حسم التكرار بين `appointments.py` و`appointments_invoicing.py`، تثبيت عقد envelope، ومنع التعديل بعد الفوترة.

### C.2 نقطة البيع والورديات (POS / Shifts / Settlement)
- **السطح:** `pos_shifts.py`, `pos_shift_service.py`, `pos_checkout_service.py`, `cash_settlement_service.py` وشاشات `pos`, `cash-settlement`.
- **المشاكل:** SYS-014 (P1)، SYS-015، SYS-016، SYS-017، SYS-005، SYS-010، SYS-107.
- **التوصية:** اشتقاق متوقع الدرج من حركات الصندوق، توحيد تصنيف التندر، وفصل مهمة التسوية عن الاعتماد.

### C.3 الخزينة (Cashbox)
- **السطح:** `cashbox.py`, `cashbox_monthly_service.py`, `cashbox_reconciliation_service.py`, `crud/core_business.py`.
- **المشاكل:** SYS-025 (P1 ✓)، SYS-013، SYS-009.
- **التوصية:** CAS على الأرصدة + `BEGIN IMMEDIATE` على SQLite، وتحديث الـ aggregates ذريًا.

### C.4 الفواتير والمسودات والخصومات (Invoices / Drafts / Approvals)
- **السطح:** `invoices.py` (كبير جدًا)، `invoice_adjustment_requests.py`, `discount_approvals.py`, `core/invoice_totals.py`.
- **المشاكل:** SYS-001 (P1 ✓ جزئي)، SYS-002، SYS-003، SYS-004، SYS-019.
- **التوصية:** توحيد calculate/recompute في دالة واحدة، وإعادة تسوية المدفوعات عند أي تغيير بعد الدفع.

### C.5 الرواتب والموارد البشرية (Payroll / HR / Discharge / Advances)
- **السطح:** `payroll.py`, `payroll_service.py`, `payroll_plugins.py`, `salary_discharge.py`, `salary_advances.py`, `attendance.py` + صفحات HR/Payroll.
- **المشاكل:** SYS-006، SYS-007، SYS-008، SYS-076، SYS-096.
- **ملاحظة:** WIP الحالي يحذف `PayrollPeriodLockControl` واختبارات القفل — النتائج هنا تصف الشجرة الحالية وقد تتغير مع استكمال العمل.
- **التوصية:** حسم مصير Period Lock قبل إصلاح FIN-09.

### C.6 المصروفات (Expenses)
- **السطح:** `expenses/*`, `expense_edit_requests.py`, `expense_governance.py`, `expense_recurring.py`.
- **المشاكل:** SYS-011 (تكرار التوليد)، SYS-005 (تكرار عكسي للـ aggregates).
- **التوصية:** قيد unique على (reference, due date) للمصروفات المتكررة.

### C.7 العملاء (Customers)
- **السطح:** `customers*.py` (5 وحدات) + `features/customers`.
- **المشاكل:** SYS-043 (P2)، SYS-090، SYS-105.
- **التوصية:** تقييد تعديل الهوية على manager/owner مع activity log، وإصلاح round-trip التصدير/الاستيراد.

### C.8 التقارير والتصدير والاستيراد (Reports / Exports / Imports)
- **السطح:** `reports.py`, `exports.py` (3707 سطرًا، 40 مسارًا)، `exports_runtime.py`, `imports.py`, `report_schedules.py`.
- **المشاكل:** SYS-058، SYS-105، SYS-109، SYS-110، SYS-111.
- **التوصية:** تقسيم `exports.py` لخدمات حسب المجال ودفع الفلاتر إلى SQL.

### C.9 الإشعارات والتكامل (Notifications / Integration)
- **السطح:** `notifications.py`, `booking_public.py`, `member_public.py`, `whatsapp_integration.py`, `reminders.py` + `SocketContext`.
- **المشاكل:** SYS-067، SYS-103، SYS-104، SYS-106، SYS-102.
- **التوصية:** نشر الإشعارات عبر WebSocket للمستخدم المحدد، وتوحيد عنوان الإشعار بين role وuser_id.

### C.10 الإعدادات والأمان (Settings / Security / Users)
- **السطح:** `business_settings.py`, `security_settings.py`, `users_roles.py`, `sessions.py`, `auth.py`, `deps_auth.py`.
- **المشاكل:** SYS-040..053، SYS-060، SYS-099.
- **التوصية:** تنفيذ أو إزالة الإعدادات الخاملة، تقوية مسار تعطيل 2FA، وفصل مفاتيح التشفير.

### C.11 الموقع العام والحجز العام (Public site / Public booking)
- **السطح:** `public-site/src`, `booking_public.py`, `public_seo.py`, `member_public.py`.
- **المشاكل:** SYS-106 (ساعات عمل من snapshot قديمة مقابل تحقق حي).
- **التوصية:** بثّ الحقول التشغيلية مباشرة من الإعدادات الحية.

### C.12 الواجهة ونظام التصميم (Frontend shell / Design System / A11y / i18n)
- **السطح:** `app/`, `components/ui`, `styles/tokens.css`, 39 feature folder، 74 صفحة.
- **المشاكل:** SYS-039 (P1 ✓)، SYS-065..084، SYS-085..101.
- **التوصية:** إصلاح التباين أولًا (P1)، ثم RTL في primitives، ثم سداد i18n تدريجيًا.

### C.13 Electron والتحديثات (Desktop / Updates)
- **السطح:** `electron-main.cjs`, `electron-preload.cjs`, `scripts/prepare-update.mjs`, `electron-release.yml`.
- **المشاكل:** SYS-113 (P1 ✓)، SYS-041، SYS-102، SYS-119، SYS-125.
- **التوصية:** بناء dist داخل السير، تثبيت مفتاح التحقق المضمّن فقط، وتوقيع الـ exe.

### C.14 قاعدة البيانات والهجرات (Database / Migrations)
- **السطح:** 73 ملف موديل (76 جدولًا)، 154 هجرة (رأس واحد `templates20261`، 8 merge revisions).
- **المشاكل:** SYS-025..038.
- **التوصية:** فحص FK parity، وجعل هجرات PostgreSQL قابلة للتشغيل بدل create_all+stamp.

### C.15 الجودة والتشغيل (QA / DevOps)
- **السطح:** `backend/tests` (180 ملفًا، 1411 دالة اختبار)، `frontend/src/test` (151 ملفًا)، 3 workflows جذرية + 1 مدمجة، `backend.spec`, `run.ps1`.
- **المشاكل:** SYS-113..126.
- **التوصية:** نقل a11y E2E إلى CI الجذري، حد أدنى للتغطية، تثبيت الاعتماديات، ومراقبة/تنبيهات.

---

## D. Issue Register

> **Legend:** P0 خطأ مالي/أمني/فساد بيانات/تعطل أساسي، P1 مشكلة كبيرة، P2 تحسين مهم، P3 اختياري.
> **Status** يبدأ الجميع بـ `New`. ✓ = تم التحقق بواسطة المنسق. (H) = فرضية.

### D.1 المالية والفواتير والرواتب

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-001 | **P1** | Financial | Invoices/Drafts | `backend/app/api/v1/endpoints/invoices.py:1399-1630` | ترسيل المسودة يضيف رسم الخدمة فقط بلا VAT أو عمولة حلاق أو بوابة وردية/قناة دفع أو حد خصم الكاشير، بينما البيع المباشر يمر عبر `PosCheckoutService.calculate_totals` (FIN-02، INT-01، INT-09، INT-10، FIN-12). ✓ جزئيًا (VAT) | تمرير الترسيل عبر نفس خدمة الحساب/التحقق قبل تسجيل الدفع | New |
| SYS-002 | P2 | Financial | Invoice totals | `backend/app/core/invoice_totals.py:31-34` | `recompute_invoice_totals` يسقط `service_charge_amount` ويتجاهل `serviceChargeTaxable`، ويُستخدم عند الموافقة على الخصم/التعديل (FIN-03، INT-05) | إدراج رسم الخدمة وضريبيته في الدالة المشتركة الواحدة | New |
| SYS-003 | P2 | Financial | Discount approvals | `backend/app/api/v1/endpoints/discount_approvals.py:142-181` | موافقة الخصم تعيد كتابة إجمالي فاتورة مدفوعة دون تعديل `InvoicePayment`/حركات الصندوق ودون فحص إغلاق الشهر (FIN-07، INT-06) | رفضها للمدفوعة/الشهر المغلق أو تسجيل فرق الاسترداد كحركة صندوق | New |
| SYS-004 | P2 | Financial | Invoice adjustments | `backend/app/api/v1/endpoints/invoice_adjustment_requests.py:370-376` | تعديل `payment_method` يغيّر رأس الفاتورة فقط ويترك صفوف الدفع والحركة على الوسيلة القديمة (FIN-08) | إعادة تسجيل الدفع والحركة أو رفض التعديل عند وجود دفعات | New |
| SYS-005 | P2 | Financial | Cashbox aggregates | `backend/app/crud/core_business.py:801-811` | إلغاء حركة نقدية يعكس الخزينة المخزنة دون خصم الـ aggregate اليومي، بخلاف الإلغاء اليدوي (FIN-06) | استدعاء `record_movement_aggregate(sign=-1)` في نفس الحلقة | New |
| SYS-006 | P2 | Financial | Salary advances | `backend/app/api/v1/endpoints/salary_advances.py:149-153` | سلفة مسددة جزئيًا يمكن حذفها مع عكس كامل المبلغ للصندوق رغم استرداد جزء من الراتب (FIN-04) | منع الحذف عند `settled_amount > 0` أو عكس المتبقي فقط | New |
| SYS-007 | P2 | Financial | Payroll | `backend/app/services/payroll_service.py:214-215` | نافذة شهر العمولة تُبنى بالتوقيت المحلي بينما `Invoice.created_at` مخزّن UTC، فينزاح الحد (FIN-05) | التحويل عبر `salon_to_utc_naive` قبل الفلترة | New |
| SYS-008 | P2 | Financial | Payroll discharge | `backend/app/services/payroll_discharge_service.py:198-318` | اعتماد المخالصة يعدّل سجلات رواتب رغم قفل الفترة، وإعادة التوليد تستبدل سجلات عدّلها المالك يدويًا (FIN-09، FIN-10) | فحص القفل لكل بند، وتخطي السجلات المعدلة يدويًا | New |
| SYS-009 | P2 | Financial | POS shifts | `backend/app/api/v1/endpoints/pos_shifts.py:264-279` | عهدة فتح الوردية تُسجّل كداخل للخزينة دون تسجيل خروج مقابل عند الإغلاق، فتتضخم الخزينة بمقدار العهدة (H) (FIN-13) | معاملة العهدة كأمانة درج (خروج عند الفتح، دخول عند الإغلاق) | New |
| SYS-010 | P3 | Concurrency | Settlement | `backend/app/api/v1/endpoints/pos_shifts.py:1799-1848` | `with_for_update` لا يفعل شيئًا على SQLite، فقد يتكرر التدقيق وتظهر تصحيحات مكررة كخطأ 500 غير معالج (FIN-17) | حجز ذري بـ conditional UPDATE + unique (shift_id, action) | New |
| SYS-011 | P3 | Idempotency | Recurring expenses | `backend/app/services/expense_recurring.py:199-206` | فحص "تم التوليد" قراءة عادية بلا قيد unique، فتشغيلان متزامنان قد يولّدان المصروف مرتين (FIN-15) | unique (reference_type, reference_id, business_date) ومعالجة التعارض | New |
| SYS-012 | P3 | Money math | Shared | `backend/app/api/v1/endpoints/salary_advances.py:88` | تمرير الأموال عبر float قبل التخزين (`float(payload.amount)`، وكذلك `pos_shifts.py:264`) (FIN-16) | تمرير Decimal وتقريب واحد عند الحدود | New |
| SYS-013 | P3 | Concurrency | Cashbox aggregates | `backend/app/services/cashbox_reconciliation_service.py:61-82` | `record_movement_aggregate` يقرأ-يعدّل-يكتب دون قفل صفّي، فحركتان متزامنتان على نفس الحزمة قد تفقدان إحداهما (FIN-14) | `UPDATE ... SET total = total + :delta` ذري أو `with_for_update` | New |

### D.2 الصندوق والورديات (POS)

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-014 | **P1** | Financial | POS shifts | `backend/app/services/pos_shift_service.py:249-251` | النقد المتوقع = افتتاحي + مبيعات نقدية − مصروفات نقدية فقط، بينما المرتجع الجزئي يُسجَّل خروجًا نقديًا (`invoice_adjustment_requests.py:441`) ويُعاد احتسابه كتصحيح عجز عند الإغلاق (FIN-01، INT-07). ✓ الصيغة | اشتقاق المتوقع من دفتر حركات الصندوق الخاص بالوردية أو خصم كل أنواع الحركة | New |
| SYS-015 | P2 | Financial | POS/Reports | `backend/app/services/pos_shift_service.py:218-225` مقابل `pos_shifts.py:629-654,1404-1410` | ثلاث شاشات مال تصنّف نفس الفاتورة مختلفًا: إغلاق الوردية من `InvoicePayment`، والملخص اليومي والتسوية من `Invoice.payment_method` — فالبيع المنقسم يظهر بلا نقد (FIN-11، INT-17) | توحيد التصنيف من صفوف الدفع في كل المستهلكين | New |
| SYS-016 | P2 | Shift attribution | POS/Invoices | `backend/app/services/pos_checkout_service.py:194-201` | الفاتورة تُختم بوردية المستخدم نفسه فقط، رغم أن المحل يسمح بوردية واحدة شاملة، فبيع المدير أثناء وردية الكاشير يصبح `shift_id = NULL` ويغيب عن الدرج (INT-04) | حل الوردية المفتوحة على مستوى المحل بنفس منطق البوابة | New |
| SYS-017 | P2 | Segregation of duties | POS/Cashbox | `backend/app/api/v1/endpoints/pos_shifts.py:1784-1898` | نفس المدير يمكنه تسجيل النقد المعدود واعتماد الفارق لنفس الوردية (SEC-05) | رفض الاعتماد إذا كان المعتمِد هو من سجّل التسوية أو صاحب الوردية | New |

### D.3 المواعيد (Appointments)

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-018 | **P1** | API contract | Appointments | `backend/app/api/v1/endpoints/appointments.py:1917` و`appointments_invoicing.py:89` | `POST /appointments/{id}/issue-invoice` معرّف في راوترين، و`appointments` مسجّل أولًا في `api.py`، فالنسخة الثانية ميتة، بينما `test_appointment_invoice_unification.py:62` تستمح النسخة الميتة (BE-01، INT-03). ✓ | الإبقاء على تنفيذ واحد ونقل المنطق المشترك إلى service وإعادة توجيه الاختبارات | New |
| SYS-019 | P2 | Void dead-end | Appointments/Invoices | `backend/app/services/pos_checkout_service.py:205` | إلغاء فاتورة موعد يترك الصف موجودًا، فحارس "موعد مفوتَر" يمنع إعادة الفوترة للأبد ويبقى الموعد `done` (INT-08) | استثناء الفواتير الملغاة من الحارس وإعادة فتح الموعد | New |
| SYS-020 | P2 | Invoiced record mutability | Appointments | `backend/app/api/v1/endpoints/appointments.py:1410,1499,1845-1849` | PATCH/PUT قد يغيّر التاريخ والحلاق والخدمات بعد إصدار الفاتورة رغم أن DELETE يرفض ذلك (INT-15) | رفض تعديلات الموعد المفوتر أو تمريرها عبر إشعار دائن | New |
| SYS-021 | P2 | Validation | Appointments | `backend/app/api/v1/endpoints/appointments.py:1502-1628` | PATCH يستقبل `dict` غير مُنمّط ثم يعدّل الكيانات قبل فحص الحقول المسموحة، فقد تظهر 500 بدل 422 (BE-04) | Pydantic patch schema والتحقق قبل أي setattr | New |
| SYS-022 | P2 | REST semantics | Appointments | `backend/app/api/v1/endpoints/appointments.py:879-916` | GET يعدّل صفوف المواعيد ويُرجع `waiting` ثم `commit` (BE-12) | جعله للقراءة فقط أو نقل الإصلاح إلى POST/الجدولة | New |
| SYS-023 | P3 | Duplication | Appointments | `backend/app/api/v1/endpoints/appointments.py:282-364` | دوال الفتحات منسوخة من `services/appointments/slot_rules.py:19-101` وتوجد نسختان حيّتان (BE-03) | الاستيراد من الخدمة وحذف النسخ المحلية | New |
| SYS-024 | P3 | Contract drift | Appointments | `backend/app/api/v1/endpoints/appointments.py:698` | الفرونت يرسل `envelope=true` والـ schema والاختبار يتوقعان `{items,total,page...}` لكن الـ endpoint لا يعرفه ويعيد قائمة خامة (INT-18) | تنفيذ الفرع الاختياري أو إزالة العَلم والاختبار | New |

### D.4 قاعدة البيانات والتزامن

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-025 | **P1** | Concurrency | Locking | `backend/app/core/locking.py:15-27` + `crud/core_business.py:347-360` | على SQLite لا يوجد `FOR UPDATE`، فمسار الخزينة يقرأ الرصيد ويقرر ويكتب دون أي تسلسل إضافي — فقد تحديث (DB-01). ✓ النمط | `BEGIN IMMEDIATE` لجلسات الكتابة + تحديث CAS على الرصيد |
| SYS-026 | P2 | Concurrency | Session | `backend/app/db/session.py:50-87` | معاملات SQLite تبدأ deferred، فقراءة ثم كتابة تحت WAL قد تُفشل بـ `SQLITE_BUSY_SNAPSHOT` الذي لا ينتظره busy_timeout، ولا يوجد `BEGIN IMMEDIATE` في الكود كله (DB-02) | مستمع يبدأ `BEGIN IMMEDIATE` لجلسات الكتابة |
| SYS-027 | P2 | Concurrency | Appointment | `backend/app/models/appointment.py:38-83` | partial unique يمنع التطابق التام فقط لا التداخل الزمني، والتعليق يعترف أن الاعتماد على قفل صفّ غير موجود على SQLite (DB-09) | PostgreSQL exclusion constraint + تسلسل على SQLite |
| SYS-028 | P2 | Integrity | Invoice payment | `backend/app/models/invoice_payment.py:12-23` | لا يوجد `CHECK (amount > 0)` ولا ثابت يربط مجموع الدفعات بإجمالي الفاتورة رغم أن التقارير وبوابات POS تجمعهما (DB-08) | إضافة القيد والتحقق الذري من الثابت |
| SYS-029 | P2 | Datetime | Invoices | `backend/app/models/invoice.py:125` | `DateTime(timezone=True)` يخزن aware وnaive حسب المحرك والكاتب، فالمقارنات غير متسقة (DB-07) | توحيد: naive UTC دائمًا + `Date` للحقول اليومية |
| SYS-030 | P2 | Auditing | Activity log | `backend/app/models/activity_log.py:35` | `entity_id` عدد صحيح بينما كانت القيم نصية (مثل "2026-10")، وهجرة الإصلاح أفرغت ما لم يُتحول إلى NULL؛ وهناك مسارا تدقيق منفصلان (DB-10) | توسيعه إلى String وتوحيد مسارَي التدقيق |
| SYS-031 | P2 | Integrity | Alembic env | `backend/alembic/env.py:75-76` | كل فروق المفاتيح الأجنبية مستثناة من autogenerate/check، فانحراف FK لا يظهر أبدًا (DB-03) | فحص FK parity مخصص في CI |
| SYS-032 | P2 | Migrations | Postgres bootstrap | `backend/scripts/bootstrap_postgres.py:5-19` | PostgreSQL يُبنى بـ `create_all` ويُطبع head بينما SQLite يعيد تشغيل 154 هجرة، فكائنات الهجرات فقط لا وجود لها على PG (DB-04) | جعل السلسلة محايدة اللهجة أو baseline لـ PG |
| SYS-033 | P2 | Startup | Migrations | `backend/app/db/migrate_on_startup.py:191-254` | كل إقلاع يشغّل الهجرات والبذر بلا قفل بين العمليات، مع نسخ تحذف أو تفرغ بيانات ولا ترجيع لها (DB-05، BE-10) | تشغيل الهجرات خطوة نشر أو قفل استشاري، وفصل التدميرية |
| SYS-034 | P2 | Backup/DR | Data safety | `backend/app/core/paths.py:161-162` + `frontend/electron-main.cjs:450-452` + `run.ps1:133-141` | لا نسخ احتياطي تلقائي للقاعدة ولا استرجاع، والـ updater يكتب فوق التطبيق الحي، و`-Fresh` يحذف القاعدة بلا نسخة (DB-06، OPS-03) | نسخ SQLite قبل الهجرات والتحديث، والاحتفاظ بنسخ N، وأمر استرجاع |
| SYS-035 | P3 | Constraints | Status columns | `backend/app/models/discount_approval_request.py:42` وأمثلته | 18 عمود حالة نص حر رغم اعتماد partial indexes والتقارير على قيم محددة (DB-11) | CHECK constraints أو enums مشتركة |
| SYS-036 | P3 | Duplication | Business settings | `backend/app/models/business_settings.py:93-96` | إعدادات الولاء والطباعة موجودة مرتين (JSON + جداول singleton) والقراء يتنقلون بينهما (DB-12) | الجداول المنظّمة مصدرًا وحيدًا بعد backfill |
| SYS-037 | P3 | Referential integrity | Settings revision | `backend/app/models/settings_revision.py:24` | `business_settings_id` مرجع بلا ForeignKey، فسجلات الاسترجاع قد تُيتَّم (DB-13) | إضافة FK مع ondelete CASCADE |
| SYS-038 | P3 | Types | Employee/Review | `backend/app/models/employee.py:41-53` + `review.py:16` | تواريخ يومية مخزنة DateTime، وتقييم Float بلا CHECK (DB-14) | ترحيل إلى Date وإضافة CHECK (1-5) |

### D.5 الأمان والصلاحيات

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-039 | **P1** | Security (XSS) | Bookings bulk print | `frontend/src/features/bookings/components/BulkActionBar.tsx:64-94` | اسم العميل واسم الحلاق والخدمات تُدرج خامًا في `document.write` لنافذة same-origin، بخلاف وحدات طباعة أخرى تستخدم escape (FE-01). ✓ | استخدام `escapeHtml` المشترك (موجود في `lib/print/a4.ts:35`) على كل قيمة ديناميكية |
| SYS-040 | P2 | Security | Auth/Shell | `frontend/src/services/api.ts:83,140,175` + `index.html` | توكنات الوصول وrefresh (7 أيام) في localStorage، مع غياب CSP لصدفة SPA/Electron (SEC-01، FE-03، FE-11) | access في الذاكرة، refresh في HttpOnly cookie، وإضافة CSP |
| SYS-041 | P2 | Update integrity | Electron | `frontend/electron-main.cjs:384-396` | مفتاح التحقق يُقرأ من مجلد التحديثات القابل للكتابة (أو env) قبل المفتاح المضمّن، فحزمة معدّلة تجلب مفتاحها (SEC-04). ✓ | الاعتماد على المفتاح المضمّن فقط |
| SYS-042 | P2 | Secrets | Config | `backend/.env.example:5` + `backend/app/core/config.py:214-239` | قيم placeholder للمفتاح السري وكلمة مرور السوبر يوزر تمر من التحقق، فنسخ الملف كما هو يعطي مفتاحًا معروفًا (SEC-03) | رفض القيم المثال حرفيًا أو توليد سر عند أول تشغيل |
| SYS-043 | P2 | Access control | Customers | `backend/app/api/v1/endpoints/customers.py:331-374` | `PUT /customers/{id}` مفتوح لأي موظف (بما فيهم الحلاق) لتعديل الهوية المشتركة دون سجل تدقيق، بينما مسار الحلاق يرفض نفس التعديل 403 (SEC-02) | قصره على manager/owner + activity log |
| SYS-044 | P2 | Security (H) | Report cache | `backend/app/services/report_cache.py:76` | مفتاح الكاش لا يتضمن هوية المستخدم/الدور، فأي حمولة تعتمد على الدور قد تُقدَّم لمستخدم آخر (ملاحظة وكيل الأداء) | تضمين هوية المستخدم/الصلاحيات في المفتاح حيث يلزم |
| SYS-045 | P3 | Session mgmt | Auth | `backend/app/api/v1/endpoints/auth.py:211-302` | refresh بلا تحديد معدل ويمدّ الجلسة بلا حد أقصى، والتدوير غير ذري (SEC-06) | Rate limit + سقف مطلق + إلغاء عائلة التوكن عند إعادة الاستخدام |
| SYS-046 | P3 | 2FA | Auth | `backend/app/api/v1/deps_auth.py:116-186` | توكن التسجيل الإلزامي 2FA لا يُفحص مقابل token_version (SEC-07) | تطبيق نفس الفحص |
| SYS-047 | P3 | 2FA | Auth | `backend/app/api/v1/endpoints/auth.py:439-468` | تعطيل 2FA بكلمة المرور فقط دون حد معدل أو رمز TOTP (SEC-08) | طلب رمز TOTP/استرداد + rate limit |
| SYS-048 | P3 | Config | Security settings | `backend/app/api/v1/endpoints/security_settings.py:32-35` | `lockClosedShiftEdits` و`requireDiscountApproval` محفوظان ومعروضان في الواجهة لكن لا يقرأهما أحد (SEC-09) | تنفيذهما أو إزالتهما من الواجهة |
| SYS-049 | P3 | Input/DoS | Telemetry | `backend/app/api/v1/endpoints/telemetry.py:48-78` | استقبال أخطاء العميل مفتوح بلا مصادقة ولا تحديد معدل ويكتب في ActivityLog (SEC-10) | rate limit + تقييد الحجم والتدوير |
| SYS-050 | P3 | Access control | Audit | `backend/app/api/v1/endpoints/activity_logs.py:32,161` | الكاشير والمحاسب يقرآن ويصدّران سجل التدقيق الكامل بما فيه أحداث الرواتب والمستخدمين (SEC-11) | قصره على owner/admin والمدققين المصرح لهم |
| SYS-051 | P3 | Audit quality | Audit | `backend/app/core/audit.py:34-37` | تسجيل IP الطلب من peer الـ socket دون سياسة proxy الموثوق، يظهر الوكيل بدل الفاعل (SEC-12) | إعادة استخدام `client_identifier(request)` |
| SYS-052 | P3 | Key management | Crypto | `backend/app/core/totp_crypto.py:44-57` | نفس SECRET_KEY يوقّع JWT ويشتق مفتاح تشفير بذور TOTP (SEC-13) | مفتاح مستقل قابل للتدوير |
| SYS-053 | P3 | Access control (H) | RBAC | `backend/app/core/rbac.py:64-68` | `role_level` لا يطبّع حالة الدور بينما `has_permission` يفعل، فصف بدور "Owner" قد يُرتب صفرًا (SEC-14) | تطبيق `normalize_role` |

### D.6 الباك إند والبنية

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-054 | **P1** | Performance | Backend async | `backend/app/api/v1/endpoints/appointments.py:1500,1664,1796` + `barber.py:577` + `barber_presence_register.py:27` | معالجات `async def` تنفّذ SQLAlchemy متزامنًا (`db.query`/`db.commit`) داخل حلقة الأحداث، فتوقف كل الطلبات وWebSocket في نفس العملية أثناء انتظار قاعدة البيانات (PERF-01، BE-02). ✓ المبدأ | تحويلها إلى `def` عادية (threadpool) أو عزل العمل عبر `run_in_threadpool` |
| SYS-055 | P2 | Error handling | API-wide | `backend/app/main.py:624` | لا معالج لـ HTTPException/Validation، فتوجد ثلاثة أشكال لأجسام الخطأ: 777 `HTTPException` و32 `http_error` و422 من FastAPI (BE-06) | معالج موحّد لكل الأخطاء ضمن envelope واحد |
| SYS-056 | P2 | Layering | Services | `backend/app/services/payroll_discharge_service.py:329` | الخدمات تستورد داخليات الـ endpoints (payroll، scheduled_reports، approvals) و`crud/core_business.py:17` يستورد service (BE-07) | نقل المنطق المشترك إلى services/core |
| SYS-057 | P2 | Duplication | Activity logging | `backend/app/services/activity_service.py:6-47` + `activity_log_service.py:17` | تنفيذان لـ log_activity؛ القديم يلتزم جلسة المستدعي دائمًا ويتجاهل `commit=False` (BE-08) | حذف القديم والاحتفاظ بالمنظّم |
| SYS-058 | P2 | Module size | Exports | `backend/app/api/v1/endpoints/exports.py:1-1179` | 3707 سطرًا و40 مسارًا ومنطق استعلام لكل المجالات في ملف واحد (BE-11) | استخراج خدمات تصدير حسب المجال |
| SYS-059 | P2 | Testing | Tests | `backend/conftest.py:173-174` | الاختبارات تبني المخطط من الموديلات (`create_all`) لا من الهجرات الـ154، فلا يمكن لعيب هجرة أن يُفشل الحزمة (BE-09) | تجهيز قاعدة الاختبار بـ `alembic upgrade head` أو أصل عدم وجود diff |
| SYS-060 | P2 | Validation | Users | `backend/app/api/v1/endpoints/users_roles.py:146-165` | PATCH خام: `is_active` غير البولياني (`0` أو `"false"`) يتجاوز حارس آخر owner | Pydantic schema وفحص القيمة الحقيقية قبل التعطيل |
| SYS-061 | P3 | Dead code | Admin | `backend/app/api/v1/endpoints/admin.py:15-79` | راوتر غير مسجّل ويعيد نجاحًا مزيفًا دون كتابة (BE-13) | حذف أو توصيل وتنفيذ |
| SYS-062 | P3 | Structure | Models | `backend/app/models/__init__.py:2` + `db/base.py:37` | تسجيل `Base.metadata` موزع على ملفين يجب مزامنتهما لـ autogenerate (BE-14) | توحيد الاستيرادات في `db/base.py` |
| SYS-063 | P3 | Pydantic 2 | Schemas | `backend/app/core/pagination.py:14` | بقايا Pydantic v1 (`.dict()`) وschemas داخلية داخل ملفات endpoints (BE-15) | `model_dump()` وتوحيد `app/schemas` |
| SYS-064 | P3 | Global state | Config | `backend/app/db/session.py:18` | تحويلة settings العالمية تُعدَّل وقت الاستيراد | حسبان URL محليًا وتمريره لـ `create_engine` |

### D.7 الفرونت إند

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-065 | P2 | TypeScript | tsconfig | `frontend/tsconfig.json:15` | `noImplicitAny: false` يعطّل جوهر `strict`، و431 سطرًا يحتوي `any` (FE-04) | إزالة التجاوز ومعالجة النتائج |
| SYS-066 | P2 | Tooling | ESLint | `frontend/eslint.config.js:206-214` | `react-hooks/exhaustive-deps` و`no-explicit-any` معطّلان، وjsx-a11y مسجّل دون قواعد (FE-05) | تفعيلها كتحذيرات/أخطاء مع baseline |
| SYS-067 | P2 | State | WebSocket fallback | `frontend/src/context/SocketContext.tsx:209-222` | فرع الرجوع إلى polling بعد فشل WS غير قابل للوصول (ينفَّذ فقط بعد unmount) و`wsEnabledRef` لا يُعاد ضبطه (FE-06) | نقل الرجوع إلى مسار إعادة الاتصال |
| SYS-068 | P2 | Query strategy | TanStack Query | `frontend/src/App.tsx:18-42` + 66 ملف mutation | معظم الطفرات لا تُبطل الكاش، والمسح العام كل 60 ثانية يعيد جلب كل شيء نشط رغم `staleTime` (FE-07، PERF-05) | `useMutation` مع إبطال مفاتيح محددة، وإضعاف المسح الدوري |
| SYS-069 | P2 | Query keys | TanStack Query | `frontend/src/lib/queryKeys.ts:16-53` | لا Factory مركزية: 89 مفتاحًا مضمّنًا في 36 ملفًا، وخريطة إبطال الـ socket تفترض بادئات غير مشتركة (FE-09) | Factory مكتوبة الأنواع ومشتقة منها خريطة الإبطال |
| SYS-070 | P2 | Architecture | Data access | `frontend/src/pages/barber/BarberProfile.tsx:113` | 496 استدعاء `api.*` مباشرًا في 132 ملفًا مقابل طبقة services مهجورة جزئيًا وفي موقعين (FE-10) | حد واحد + حظر lint خارجها + ترحيل تدريجي |
| SYS-071 | P2 | Error handling | Router | `frontend/src/app/router.tsx:383` | errorElement على المسار الجذري فقط، فأي خطأ صفحة يبتلع القشرة كلها (FE-08) | errorElement على مسار MainLayout |
| SYS-072 | P2 | Boot payload | i18n | `frontend/src/i18n/index.ts:4-27` | كل 24 ملف ترجمة للغتين مستورد ساكنًا عند الإقلاع (~820KB خام مقاسة) بدل تحميل اللغة النشطة (PERF-02) | استيراد ديناميكي للغة غير النشطة ولكل namespace حسب الحاجة |
| SYS-073 | P2 | Eager dep | Salon context | `frontend/src/context/SalonContext.tsx:11` | `qrcode` يدخل حزمة الإقلاع رغم استخدامه مرة واحدة بعد تحميل الإعدادات (PERF-03) | `await import` داخل الفرع |
| SYS-074 | P2 | Eager dep | Router shell | `frontend/src/app/router.tsx:18` | `framer-motion` والقشرة مستوردان ساكنًا فيصل motion حتى على `/login` (PERF-04) | CSS transitions أو تحميل كسول |
| SYS-075 | P2 | Render-blocking | Fonts | `frontend/index.html:166-170` | أربع عائلات Google Fonts من الشبكة في تطبيق Electron يُفترض أنه يعمل offline | استضافة الخطوط محليًا مع `font-display: swap` |
| SYS-076 | P2 | Render scale | HR table | `frontend/src/features/hr/components/EmployeeTable.tsx:309,486` | جدول الموظفين يعرض الصفوف مرتين (جدول + كروت موبايل) بلا virtualization رغم سماح الـ endpoint بـ2000 صف (PERF-09) | `@tanstack/react-virtual` المثبتة أصلًا |
| SYS-077 | P3 | Maintainability | Pages | `frontend/src/pages/owner/PayrollArchive.tsx:1` | 13 صفحة تتجاوز 30KB (أكبرها 63KB) (FE-12) | استخراج hooks وأقسام إلى feature folder |
| SYS-078 | P3 | TypeScript | Boundaries | `frontend/src/lib/access/roles.ts:43` | `hasRoleAccess(user: any, allowedRoles: any[])` وآخرون بلا أنواع (FE-14) | استخدام `AuthUser` و`readonly string[]` |
| SYS-079 | P3 | UX consistency | Async states | `frontend/src/components/shared/AsyncState.tsx:10` | المكوّن المعياري مستخدم في 4 ملفات فقط مقابل 220 Skeleton و127 EmptyState و81 isLoading (FE-15) | اعتماده كافتراضي للعروض المرتبطة بالاستعلام |
| SYS-080 | P3 | Hygiene | Console | `frontend/src/features/customers/services/importService.ts:25` | 18 log/warn في 12 ملفًا إنتاجيًا (FE-16) | تمريرها لأدوات الأخطاء أو إزالتها |
| SYS-081 | P3 | Routing | Login | `frontend/src/app/router.tsx:346` | `/login` معرّف مرتين (ثابت في الراوتر وعنصر عام في السجل يتم تجاوزه) (FE-17) | عرض المسارات العامة من السجل |
| SYS-082 | P3 | TypeScript | Env | `frontend/src/vite-env.d.ts:3` | تعريف متغيرين فقط بينما الكود يقرأ VITE_WS_URL وVITE_WS_PORT وغيرها (FE-18) | تعريف كل المتغيرات المستخدمة |
| SYS-083 | P3 | Re-render | UI context | `frontend/src/context/UIContext.tsx:15-21` | قيمة كائن جديد غير memoized في كل render | `useCallback` + `useMemo` |
| SYS-084 | P3 | Dead dependency | Bundle | `frontend/package.json:125` | `exceljs` مصرّح به ولا يصل لأي صفحة (يُعاد تصديره من barrel لا يُستورد) (PERF-12) | إزالته أو تقسيمه ديناميكيًا لميزة قادمة |

### D.8 UI/UX وRTL وi18n وإمكانية الوصول

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-085 | **P1** | Accessibility (contrast) | Shared UI | `frontend/src/styles/tokens.css:377-380` | نص أسود على accent-500 (#4f52e3) = ≈3.65:1، أقل من AA 4.5:1. الأبيض على نفس اللون = ≈5.75:1 (UX-01). ✓ محسوب | نص أبيض على الأزرار الأساسية في الثيم الداكن (أو accent أغمق) والتحقق من كل الألوان | New |
| SYS-086 | P2 | Contrast | Theme accents | `frontend/src/styles/tokens.css:212-225,294` | في الثيم الفاتح، النص الأبيض على gold ≈3.4:1 وemerald ≈3.8:1 وcyan ≈4.1:1 (UX-02) | لون on-accent لكل accent/theme بتباين ≥4.5 | New |
| SYS-087 | P2 | Contrast | Dark theme | `frontend/src/styles/tokens.css:341` | `content-tertiary` الداكن (#71717a على #08080a) ≈4.15:1، يُستخدم في عناوين 11px (UX-04) | رفع القيمة إلى zinc-500/400 | New |
| SYS-088 | P2 | RTL | Select/Dropdown | `frontend/src/components/ui/select.tsx:104-111` + `dropdown-menu.tsx:114-140` | علامة الاختيار مثبتة `right-3` بينما العنصر يحجز `pe-10`، فتنقلب في RTL وتغطي النص (UX-03) | `end-3` مع الحشو المنطقي |
| SYS-089 | P2 | Typography | Design system | `frontend/src/components/ui/badge.tsx:7,21-22` | شارات مشتركة 9-10px أقل من الحد الموثّق 12px، وصفحات تستخدم 8-9px (UX-05) | رفع أصغر المقاسات إلى ≥12px |
| SYS-090 | P2 | i18n | Customers | `frontend/src/features/customers/constants.ts:8` + `CustomerToolbar.tsx:10,37` + `Customers.tsx:124` | تبويبات شرائح العملاء نص عربي مثبت، ومنطق الصفحة يقارن النص نفسه (UX-06) | مفاتيح ثابتة عبر namespace |
| SYS-091 | P2 | i18n | Barber Earnings | `frontend/src/pages/barber/BarberEarnings.tsx:143-285` | 59 نصًا عربيًا دون namespace، فمستخدم الإنجليزية يرى صفحة عربية (UX-07) | استخراج namespace ar/en |
| SYS-092 | P2 | i18n | Shared states | `frontend/src/components/shared/AsyncState.tsx:34,79,82` + `EmptyState.tsx:95` | الافتراضيات (Loading/Error/Empty) عربية فقط (UX-08) | حلّها عبر i18next داخل المكوّن |
| SYS-093 | P2 | A11y/RTL | Mobile nav | `frontend/src/app/router.tsx:318-341` | درج التنقل بلا دلالات dialog أو حبس تركيز أو Escape أو استعادة تركيز، ومثبت على الحافة اليمنى حتى في LTR (UX-09، UX-10) | Radix Dialog/Sheet وتثبيت على inline-start |
| SYS-094 | P2 | RTL | Shared Dialog | `frontend/src/components/ui/dialog.tsx:55,71` | رأس الحوار يفرض `text-right` وزر الإغلاق `left-4` بدل الاتجاه المنطقي (UX-11) | `text-start` و`end-4` |
| SYS-095 | P2 | RTL | Login | `frontend/src/pages/common/Login.tsx:222-298` | أيقونات اسم المستخدم/TOTP مثبتة `right-5` بينما الحقل يحجز `pe-14` (UX-12) | `end-5` |
| SYS-096 | P2 | A11y | Attendance drawer | `frontend/src/features/attendance/components/AttendanceDayDetailDialog.tsx:83-137` | `role=dialog` و`aria-modal` بلا حبس تركيز أو إرجاعه للمشغّل (UX-13) | Radix Dialog أو حبس تركيز يدوي |
| SYS-097 | P3 | i18n/RTL | Sidebar/Header | `frontend/src/components/layout/Sidebar.tsx:294` + `Header.tsx:222` | alt الصورة "User" إنجليزي دائمًا، وشارة الإشعارات `-right-1` مقابل `-end-1` للصورة (UX-14، UX-15) | alt مترجم و`-end-1` |
| SYS-098 | P3 | Design system | Shell | `frontend/src/app/router.tsx:272,293` + `dialog.tsx:48` + `select.tsx:55` | أصناف لوحة ألوان خام بدل tokens دلالية | استبدال بـ canvas/raised/content |
| SYS-099 | P3 | i18n | Permissions | `frontend/src/app/route-registry.tsx:66-70,160-166,1198-1201` | مجموعات التنقل وفئات الصلاحيات والتسميات عربية فقط | مفاتيح ترجمة تُترجم عند العرض |
| SYS-100 | P3 | QA | RTL guard | `frontend/src/test/rtl-logical-spacing.test.ts:32-43,97` | الحارس يدّعي تتبع `left-*`/`right-*` لكنا لا يعدّها (145 baseline موثّق، 69 متبقيًا) | عدّها مع allowlist صريحة |
| SYS-101 | P3 | i18n | Umbrella | متعدد | 1711 سطرًا يحتوي حروفًا عربية خارج i18n/tests مقابل 6251 استدعاء `t(`، فالإنجليزية جزئية (FE-13) | اختبار parity يفشل على أي نص عربي جديد + ترحيل تدريجي |

### D.9 التكامل وسير العمل

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-102 | P2 | Electron integration | Native printing | `frontend/src/lib/print/thermal.ts:432-437` + `electron-preload.cjs:3-15` | جسر الطباعة يستدعي `electronAPI.printReceipt`/`listPrinters` غير المعرّضين في preload، فخيار الطابعة Electron ينهار وقت الطباعة (FE-02) | إضافة IPC handlers وتعريضها أو إزالة الجسر |
| SYS-103 | P2 | Realtime delivery | Notifications | `backend/app/services/notification_service.py:16` + `SocketContext.tsx:97-180` | الإشعارات تُحفظ فقط ولا تُنشر عبر WebSocket، والفرونت يوقف polling عند اتصال الـ socket، فلا تظهر مباشرة (INT-11) | نشر كل إشعار للمستخدم المعني أو إبقاء polling منخفض |
| SYS-104 | P2 | Notification addressing | Notifications | `backend/app/api/v1/endpoints/booking_public.py:618` + `notifications.py:72-103` | إشعارات عامة موجهة بـ user_role فقط بينما قائمة الجرس وmark-read يفلتران user_id حصريًا (INT-12) | توزيعها على مستخدمين فعليين أو مطابقة الدور في القراءة |
| SYS-105 | P2 | Export/import | Exports/Imports | `backend/app/api/v1/endpoints/exports.py:1318-1326` + `imports.py:38-60` | تصدير العملاء يكتب عمود اسم واحد بلا first_name، والمستورد يتطلب first_name، فالملف المصدَّر لا يُستورد (INT-13) | تصدير أعمدة الاسم الأول/الأخير المتوقعة أو تعليم المستورد الصيغة |
| SYS-106 | P2 | Snapshot staleness | Public site | `backend/app/api/v1/endpoints/booking_public.py:254-260` مقابل `463-469` | الكتالوج العام يخدم ساعات العمل من snapshot منشورة بينما الحجز يتحقق من الساعات الحية، فيعلن الموقع ساعات قد يرفضها الباك إند (INT-14) | بثّ الحقول التشغيلية حية |
| SYS-107 | P2 | FE↔BE contract | Cash settlement | `frontend/src/hooks/useApi.ts:295-366` + `CashboxSettlement.tsx:346` + `ShiftDetails.tsx:294` | الواجهة تستدعي `detail` و`export.xlsx` و`reopen` غير الموجودة حاليًا في الباك إند (INT-02، على ملفات WIP) | استعادة المسارات الثلاثة أو إزالة الاستدعاءات قبل التسليم |
| SYS-108 | P2 | Pricing preview (H) | POS frontend | `frontend/src/features/pos/domain/pricing.ts:140-146` | المعاينة تعتبر المعدل ≤1 كسرًا (1% تصير 100%) بينما الباك إند يقسم على 100 دائمًا، وتقرأ مصدر إعدادات مختلف عن الـ checkout (INT-16) | عرض عرض السعر من السيرفر أو توحيد محلل المعدل |

### D.10 الأداء

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-109 | P2 | Unbounded scan | Reports | `backend/app/api/v1/endpoints/reports.py:737-748` | تجميع أفواج العملاء يحمّل كل صفوف الفواتير في الذاكرة عند كل miss للكاش (60 ثانية) | تحديد الفترة (≈24 شهرًا) والتجميع في SQL |
| SYS-110 | P2 | Per-month loop | Invoices archive | `backend/app/api/v1/endpoints/invoices.py:824-843` | استعلام تجميع لكل شهر حتى 600 تكرار بلا ترقيم أو كاش | GROUP BY واحد على تعبير الشهر أو جدول rollup |
| SYS-111 | P2 | Unbounded export | Exports | `backend/app/api/v1/endpoints/exports.py:89,618-662` | التصدير يحمّل جداول كاملة ثم يفلتر في Python قبل فحص الحجم | دفع الفلاتر والحدود إلى SQL وفحص count أولًا |
| SYS-112 | P3 | Unbounded list | POS bridge | `backend/app/api/v1/endpoints/booking_pos_bridge.py:76-90` | قائمة "جاهز للـ POS" بلا حد مع eager-load لثلاث علاقات لكل صف | إضافة limit تشغيلي |

### D.11 QA وDevOps والتشغيل

| Issue ID | Sev | Category | Module | Location | Problem / Evidence | Recommended Fix | Status |
|---|---|---|---|---|---|---|---|
| SYS-113 | **P1** | Release integrity | Electron release | `.github/workflows/electron-release.yml:30-32` | سير الإصدار يشغّل `electron-builder --win --dir` بدون `npm run build` مسبق، و`frontend/dist/` مستبعد من git، فلا واجهة في الحزمة على runner نظيف (OPS-01). ✓ | تشغيل البناء قبل electron-builder والفشل إذا غاب `dist/index.html` |
| SYS-114 | P2 | CI gate | Accessibility E2E | `.github/workflows/accessibility.yml:29-34` + `frontend/.github/workflows/accessibility.yml:45-75` | مهمة a11y E2E موجودة فقط داخل مسار لا ينفذه GitHub Actions؛ الجذري يشغّل lint + اختبار Vitest واحدًا (QA-01). ✓ | نقلها إلى الجذر مع باك إند مبذور وبناء صحيح |
| SYS-115 | P2 | Visual regression | UI | `frontend/playwright.visual.config.ts:9-44` | لا وظيفة CI تشغّلها، والـ baselines الوحيدة win32 | وظيفة CI بـ baselines حسب المنصة أو توثيقها كاختبار محلي |
| SYS-116 | P2 | Test collection | Vitest | `frontend/vitest.config.ts:23-24` | include يجمع spec الخاص بـ Playwright visual (يستورد `@playwright/test`) | استثناء `src/test/visual/**` |
| SYS-117 | P2 | Flaky test | E2E smoke | `frontend/src/test/e2e/debug-trace.spec.ts:54` | سكربت تشخيص فيه sleeps وتسجيل console ويعدّل بيانات مشتركة داخل وظيفة CI | نقله خارج مجلد e2e وتحويل النوم إلى انتظار locator |
| SYS-118 | P2 | Coverage gate | Whole repo | `backend/pytest.ini:6` + `frontend/vitest.config.ts:25-36` | لا حد أدنى للتغطية في أي حزمة | pytest-cov fail-under وحدود Vitest للمجلدات الحرجة |
| SYS-119 | P2 | Release/signing | Electron | `.github/workflows/electron-release.yml:14-15,47-56` | الـ exe غير موقّع (SmartScreen) والسير لا ينشر إصدارًا | توقيع Authenticode وخطوة نشر أو توثيق التوزيع اليدوي |
| SYS-120 | P2 | Dependency pinning | Backend | `backend/requirements.txt:34-38,58-59,84` | ستة اعتماديات وقت تشغيل بنطاقات (requests، reportlab، slowapi، pandas، openpyxl، rapidocr) | تثبيت دقيق (ويفضل hashes) |
| SYS-121 | P3 | Coverage gap | API endpoints | `backend/app/api/v1/endpoints/public_seo.py:1` | وحدات endpoints بلا اختبار يذكر بادئتها (`/seo`، `bridge`، `/barber-availability`) (H) (QA-06) | اختبار عقد "مثبّت ومحمي" لكل راوتر |
| SYS-122 | P3 | Test isolation | E2E | `frontend/playwright.smoke.config.ts:19-22` | 16 spec تتشارك قاعدة بيانات وحسابًا واحدًا وبترتيب ثابت (QA-07) | مساحات بيانات فريدة أو إعادة تهيئة بين الاختبارات |
| SYS-123 | P3 | Test config | Pytest | `backend/pytest.ini:8` | marker `slow` غير مستخدم بلا `--strict-markers` (QA-08) | تفعيل strict وتنظيف الماركر |
| SYS-124 | P3 | Supply chain | CI actions | `.github/workflows/ci.yml:13,454` | Actions مثبتة على tags متغيرة لا SHAs (OPS-05) | تثبيت SHA مع Dependabot |
| SYS-125 | P3 | Build integrity | Portable build | `frontend/build-portable.ps1:29` | تنزيل Electron من GitHub بلا تحقق تجزئة | التحقق من SHA256 المنشورة |
| SYS-126 | P3 | Observability | Backend | `backend/app/core/logging_setup.py:61-96` | تسجيل منظّم بلا error tracking أو metrics أو تنبيهات أو تدوير سجلات | إضافة crash reporting ومقاييس صحية أساسية |

---

## E. Priority Matrix

| الأولوية | العدد | المعنى | العناصر |
|---|---|---|---|
| **P0** | **0** | خطأ مالي/أمني/فساد بيانات/تعطل أساسي | لا يوجد ما ثبت بهذا التصنيف |
| **P1** | **8** | مشكلة كبيرة تؤثر على الاستقرار/الاستخدام/الوصول/المال | SYS-001، SYS-014، SYS-018، SYS-025، SYS-039، SYS-054، SYS-085، SYS-113 |
| **P2** | **75** | تحسينات مهمة: أداء، أمان دفاعي، سلامة بيانات، عقد واجهات، جودة | انظر السجل — تتركز في: الفواتير/الدفع (D.1)، التزامن (D.4)، الأمان الدفاعي (D.5)، البنية (D.6)، اتفاقيات الفرونت (D.7)، RTL/i18n/a11y (D.8)، التكامل (D.9)، QA/DevOps (D.11) |
| **P3** | **43** | تحسينات اختيارية وديون تقنية صغيرة | انظر السجل |

**قراءة المصفوفة:**
- كل الـ P1 قابلة للإصلاح بخطوات صغيرة منفصلة، ما عدا SYS-001 (المالي) وSYS-025 (التزامن) التي تحتاج تخطيطًا واختبارات أوسع.
- لا توجد مشكلة P0 مثبتة. أقرب ما لذلك: SYS-001 (اختلاف ضريبي بين مسارين)، SYS-014 (عجز وهمي في الدرج)، SYS-025 (فقد تحديث محتمل)، لكنها لم تُثبت أنها تُنتج خطأ ماليًا فعليًا في الإنتاج بعد — تحتاج اختبارًا زمن تشغيل قبل ترقيتها.

---

## F. Implementation Roadmap

> كل خطوة صغيرة مستقلة، لها تقرير قبل/بعد واختبارات. لا تنفيذ قبل موافقة صريحة على كل خطوة.

### المرحلة 1: إصلاحات P1
| Step | الهدف | Issues | الملفات الرئيسية | المخاطر | الاختبارات | معيار القبول |
|---|---|---|---|---|---|---|
| STEP-01 | تغليف HTML في طباعة الحجوزات | SYS-039 | `BulkActionBar.tsx` + test | منخفضة | vitest + طباعة يدوية RTL | لا يظهر أي HTML من بيانات المستخدم خامًا، والمخرجات العادية دون تغيير بصري |
| STEP-02 | تصحيح تباين أزرار الإجراء | SYS-085، SYS-086 | `tokens.css` | منخفضة | فحص تباين لكل accent/theme | كل الأزرار الأساسية ≥4.5:1 |
| STEP-03 | توحيد ترسيل المسودات عبر checkout | SYS-001 | `invoices.py`, `pos_checkout_service.py`, tests | **عالية (مالية)** | اختبارات وحدة + تكامل لـ VAT/عمولة/بوابات/حد خصم | مسودة وبيع مباشر يعطيان نفس الإجماليات والضريبة والعمولة |
| STEP-04 | اشتقاق النقد المتوقع من دفتر الحركات | SYS-014 | `pos_shift_service.py`, `pos_shifts.py`, `invoice_adjustment_requests.py`, tests | عالية (مالية) | اختبار مرتجع جزئي ثم إغلاق وردية | لا عجز وهمي بعد مرتجع جزئي، والمتوقع = افتتاحي + حركات الدرج |
| STEP-05 | حسم تكرار مسار issue-invoice | SYS-018 | `appointments.py`, `appointments_invoicing.py`, `test_appointment_invoice_unification.py` | متوسطة (WIP) | تشغيل اختبارات الفوترة | تنفيذ واحد حيّ والاختبارات تستهدف الحيّ |
| STEP-06 | تسلسل كتابة SQLite + CAS على الأرصدة | SYS-025، SYS-026، SYS-013 | `session.py`, `locking.py`, `core_business.py`, `loyalty_service.py`, concurrency test | عالية (تزامن) | اختبار تزامن حقيقي على SQLite + Postgres | لا فقد تحديث في 100 طلب متوازٍ |
| STEP-07 | إزالة الحجب من async endpoints | SYS-054 | `appointments.py`, `barber.py`, `barber_presence_register.py` | متوسطة | اختبارات APIs + فحص `audit_sync_broadcasts` | تحويل إلى `def` مع بقاء السلوك |
| STEP-08 | إصلاح سير إصدار Electron | SYS-113 | `electron-release.yml` | منخفضة | بناء ناجح يتضمن `dist/index.html` | الحزمة الناتجة تحتوي واجهة |

### المرحلة 2: P2 المالية والبيانات
دفعات: (أ) قيود وثوابت الدفع SYS-028 + عكس الـ aggregates SYS-005 + السلف SYS-006؛ (ب) تزامن المواعيد SYS-027 + DateTimes SYS-029 + سجل التدقيق SYS-030؛ (ج) تسوية الموافقات SYS-002/003/004 + تصنيف التندر SYS-015 + ختم الوردية SYS-016؛ (د) الإغلاق/المخالصة SYS-008/010 + العهدة SYS-009.

### المرحلة 3: P2 الفرونت إند والـ UX
noImplicitAny SYS-065 → ESLint SYS-066 → Query keys وإبطال SYS-068/069 → رجوع WS SYS-067 → error boundary SYS-071 → تحميل الترجمات SYS-072 والخطوط SYS-075 → تباين الثيم الفاتح SYS-086/087 → RTL primitives SYS-088/093/094/095/096 → استخراج i18n SYS-090/091/092/099.

### المرحلة 4: P2 التشغيل والتكامل
الإشعارات SYS-102/103/104 → عقد التسوية SYS-107 → تصدير/استيراد SYS-105 → snapshot الموقع SYS-106 → النسخ الاحتياطي SYS-034 → بوابات التغطية SYS-118 وa11y SYS-114 وvisual SYS-115/116/117 → تثبيت الاعتماديات SYS-120 وتوقيع الإصدار SYS-119.

### المرحلة 5: P3 (تنظيف تدريجي)
حسب السجل: dead code، أي/any، console، tokens، حالات CHECK، مكونات طويلة، مراقبة، Actions SHAs، إلخ.

---

## Appendix: Coverage & Limits

- **ملفات المصدر المفحوصة:** ~937 ملف ts/tsx/css (فرونت)، ~330 ملف py (باك إند)، 73 موديل، 154 هجرة، 180 ملف اختبار باك إند، 151 ملف اختبار فرونت.
- **الأعداد المقاسة ساكنًا:** 491 مسار API، 213 `response_model`، 777 `HTTPException`، 196 `except Exception`، 0 TODO/FIXME في الباك إند، 0 bare except حقيقي.
- **لم يُفحص:** التشغيل الفعلي، سباقات حقيقية، بيانات الإنتاج، كل صفحات الواجهة، الترجمات كاملة، public-site بالتفصيل.
- **ما يحتاج تحققًا زمن تشغيل قبل الإصلاح:** SYS-025 (تكرار السباق)، SYS-044 (كاش التقارير)، SYS-009 (عهدة الوردية)، SYS-053 (حالة الدور)، SYS-108 (معاينة السعر)، SYS-121 (تغطية endpoints).
