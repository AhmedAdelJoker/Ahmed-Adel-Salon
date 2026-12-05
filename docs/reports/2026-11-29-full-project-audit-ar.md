# تقرير الفحص الشامل — Salon Management Pro

**التاريخ:** 2026-11-29  
**نوع الفحص:** قراءة وتحليل فقط — **لم يتم تعديل أي ملف كود أو schema أو إعدادات**.  
**ملاحظة git:** كان مستودع العمل يحتوي بالفعل على تعديلات غير ملتزمة (خاصة `.gitignore` وملفات `.opencode/skills/impeccable/`) قبل بدء هذا الفحص. هذه التعديلات **ليست من هذا التقرير** ولم يُمسّ بها.

---

## 0. ملخص تنفيذي

المشروع **ليس تطبيقاً بسيطاً**؛ هو ERP تشغيلي متكامل لصالون (POS + فواتير + حجوزات + عملاء + ولاء + مخزون + موارد بشرية + رواتب + مصروفات + تقارير + صلاحيات + موقع عمومي). البنية فوقها قوية بشكل غير متوقع: أمان متقدم (Argon2id + TOTP إلزامي + rate limiting + تدقيق)، دقة مالية (Numeric/Decimal)، RTL أصيل، واختبارات كثيرة.

لكن للوصول إلى **منتج عالمي احترافي قابل للبيع** توجد أربع فجوات هيكلية حقيقية:

| # | الفجوة | الأثر |
|---|--------|-------|
| 1 | **لا يوجد أي `tenant_id` / `salon_id` في قاعدة البيانات أو الكود** | لا يمكن بيعه لعدة صالونات؛ العزل الوحيد هو أدوار مستخدمين داخل صالون واحد |
| 2 | **الترجمة غير مكتملة**: 8243 كلمة عربية مكتوبة مباشرة في الكود مقابل 5501 استدعاء `t()` | واجهة إنجليزية مكسورة جزئياً = عائق مباشر أمام "عالمي" |
| 3 | **ازدواج أنظمة التصميم والتوثيق**: رموز لون v1/v2 معاً، 160 لون hex ثابت، وDESIGN.md يقول React 19 بينما الحزمة 18.2 | تكلفة صيانة عالية وعدم اتساق بصري |
| 4 | **الإنتاج والتشغيل**: SQLite افتراضي، Redis اختياري (فارغ)، لا نسخ احتياطي مؤتمت موثّق، لا مؤشرات SLO/مراقبة، وبيانات تجريبية فقط | غير جاهز لعميل حقيقي متعدد الفروع |

**التوصية:** لا تبدأ إعادة هيكلة قبل اعتماد ترتيب الأولويات في القسم 6. الأعمال التي تلمس الـ schema (تعدد الصالونات، Postgres) يجب أن تتم مرة واحدة وبMigration مدروسة، لا على دفعات.

---

## 1. خريطة المشروع (ما الموجود فعلياً)

| الجزء | التقنية | الحجم المقاس |
|-------|---------|--------------|
| Frontend (ERP) | Vite 8 + React 18.2 + TypeScript + Tailwind 4 + TanStack Query + React Router 7 + i18next + Electron 44 | 689 ملف `ts/tsx`، 72 صفحة، 33 مجلد feature |
| Backend | FastAPI 0.141 + SQLAlchemy 2.0 + Pydantic 2 + Alembic + APScheduler + Uvicorn | ~65 راوتر/Endpoint module، 55 موديل، 68 migration |
| Public site | Vite + React 18 + Tailwind 4 + prerender + Netlify/Vercel | موقع تسويق/hreflang/SEO منفصل |
| قاعدة البيانات | SQLite (افتراضي) + PostgreSQL (اختياري عبر psycopg2) | WAL + foreign_keys + busy_timeout + Numeric للمبالغ |
| الأمان | Argon2id (مع ترقية bcrypt القديمة)، TOTP إلزامي لأدوار الإدارة، JWT HS256 مع jti/ver/revocation، slowapi، TrustedHost، CSP، lockout | `backend/app/core/security.py`, `config.py` |
| الاختبارات | pytest 104 ملف، vitest 77 ملف، axe/playwright a11y، فحوص RTL وi18n | `.github/workflows/{ci,accessibility,electron-release}.yml` |
| التوثيق | PRODUCT.md، DESIGN.md، PRODUCTION_DESIGN_SYSTEM.md، README_RUN_PROJECT.md، تقارير مراجعة عربية في `docs/reports/` | موجود ومفصّل |

---

## 2. الواجهة الأمامية (Frontend / UI)

### 2.1 نقاط قوة (ما يستحق الحفاظ عليه)
- **RTL أصيل:** 454 استخداماً لخصائص منطقية (`ms-*`, `me-*`, `ps-*`, `pe-*`) مقابل 16 فقط من الخصائص الفيزيائية (`ml-*`, `pr-*`...)، مع test يحظرها (`src/test/rtl-logical-spacing.test.ts`).
- Design tokens واضحة في `frontend/src/styles/tokens.css` + `tailwind.config.js`، مع theme/accent/density/motion قابلة للتبديل.
- تحميل صفحات كسول (`lazy`) وroute registry مركزي مع مصفوفة أدوار (`src/app/route-registry.tsx`).
- TanStack Query مع WebSocket invalidation بدلاً من polling كثيف (`src/App.tsx`), ومع interceptor لتجديد التوكن (`src/services/api.ts`).
- أدوات a11y و i18n و RTL مدمجة في npm scripts و CI.

### 2.2 المشكلات المقترحة للحل

| الأولوية | المشكلة | الدليل | الحل المقترح |
|---------|---------|--------|--------------|
| عالية | ترجمة غير مكتملة: نصوص عربية hardcoded في مكونات UI | `route-registry.tsx` (325)، `pages/common/Settings.tsx` (284)، `pages/common/ActivityLogs.tsx` (244)، `features/daily-summary/labels.ts` (489). الإجمالي 8243 مقابل 5501 `t("` | استخراج النصوص إلى namespaces (`owner`, `routes`, `activityLogs`, `dailySummary`)، ثم قاعدة ESLint تمنع الحروف العربية في JSX مع استثناء ملفات البيانات، وربطها بـ `npm run check:tokens` في CI |
| عالية | ازدواج جيل التصميم: v1 (`primary`, `soft`, `muted`) مع v2 (`accent`, `canvas`, `content`) | DESIGN.md §16 يذكر 365 ملفاً لم تُهاجر بعد؛ وُجد 160 لون hex ثابت في ts/tsx | حذف aliases تدريجياً عبر codemod، وتحويل الألوان الثابتة إلى CSS variables، وإضافة قاعدة lint الثابتة hex |
| عالية | توكن/جلسة في `localStorage` | `src/services/api.ts`, `src/context/AuthContext.tsx` | نقل access token إلى الذاكرة + refresh token في cookie `HttpOnly; Secure; SameSite`، والاحتفاظ بالـ CSP. (يخفض ضرر XSS بشكل كبير) |
| متوسطة | صفحات إعدادات مكررة | `common/Settings.tsx` + `owner/Settings.tsx` + BusinessSettingsPage (موثّق في DESIGN.md §16) | توحيدها في موديول `settings` واحد بمسارات/frgments واضحة |
| متوسطة | فجوة a11y معلومة: `scope` على رؤوس الجداول، أسماء وصول للأيقونات، حالات التحميل | DESIGN.md §14 + إعدادات `lint:a11y` | تشغيل `npm run lint:a11y` و`npm run test:a11y` كـ gate إلزامي، وإصلاح المتبقي في الجداول |
| متوسطة | لا يوجد visual regression gate | DESIGN.md §16.6 | إضافة Playwright snapshot على الشاشات الحرجة (POS، DailySummary، Cashbox) في RTL وLTR |
| منخفضة | انحراف التوثيق عن الكود | DESIGN.md يذكر React 19 بينما `frontend/package.json` = 18.2؛ PRODUCT.md يذكر gold accent بينما DESIGN.md يعتمد indigo | جعل DESIGN.md/PRODUCT.md مولّدين أو إضافة فحص CI يتحقق من إصدارات الحزم |
| منخفضة | 16 خصائص فيزيائية متبقية | `ShiftSidebar.tsx` (3) + 13 ملفاً أخرى بـ 1 لكل منها | تطبيق `npm run codemod:rtl` على الملفات المتبقية |
| منخفضة | سكربت فحص الترميز نفسه تالف | `frontend/scripts/check-encoding.mjs` يحتوي على حرفين U+FFFD داخل التعابير النمطية (تم التحقق بايت-ببايت) | إعادة كتابة regex بـ `\uFFFD` و`\u0600-\u06FF` و`\u0080-\uFFFF` صراحةً |

---

## 3. الباك إند (Backend / API)

### 3.1 نقاط قوة
- **الأمان فوق المتوسط:** `backend/app/core/security.py` يستخدم Argon2id بمعاملات OWASP ويحتفظ بـ bcrypt للتحقق فقط مع ترقية صامتة عند الدخول؛ `config.py` يرفض `SECRET_KEY` الضعيف ويمنع مفتاح الاختبار في production.
- **TOTP ليس زينة:** `deps_auth.py` يرفض توكن الالتحاق (scope) مركزياً قبل كل مسار موظفين، و`first_login_at` يمنح 7 أيام سماح.
- حماية طبقية: `TrustedHostMiddleware`، CORS مضبوط، `X-Forwarded-For` لا يُثق به افتراضياً (`TRUSTED_PROXY_IPS=""`)، CSP، lockout، rate limits، ws-rate limits، disable docs/OpenAPI في production (`app/main.py`).
- idempotency حقيقية للفواتير: عمود `idempotency_key` + unique constraint + request hash (`app/models/invoice.py`, `alembic/versions/a9d1e2f3b4c5_...`).
- جدولة background jobs مع distributed lock (Redis إن وُجد، محلياً وإلا) و TTL أطول من أسوأ حالة تنفيذ.
- تدقيق واسع (ActivityLog / AuditLog / BookingAuditLog / CashSettlementAudit) و `/health/ready` يقرأ حالة المكونات.

### 3.2 المشكلات المقترحة للحل

| الأولوية | المشكلة | الدليل | الحل المقترح |
|---------|---------|--------|--------------|
| **حرجة للسوق العالمي** | لا عزل مستأجرين (tenancy) على مستوى API ولا DB | بحث شامل عن `tenant_id`/`salon_id`/`organization_id` في `backend/app` أعاد صفر نتائج | إدخال `tenant_id` في كل الجداول التجارية + composite indexes + Depends إلزامي يستخرجTenant من التوكن + سياسات RLS على Postgres. **هذا شرط أي بيع لـ Multi-salon SaaS** |
| عالية | Rate limiting محلي لكل عملية إذا لم يُضبط Redis | `REDIS_URL: str = ""` في `config.py`؛ التعليق يقول صراحة "كل worker يفرض حصته، النشر أضعف مما يبدو" | إلزام `REDIS_URL` في production عبر model validator + health يفشل عبرة `degraded` إن غاب |
| عالية | معرفات عددية متسلسلة وقابلة للتعداد | `id = Column(Integer, ...)` في كل الموديلات | إضافة معرف عام UUIDv7 خارجي (`public_id`) للكيانات الحساسة (فواتير، عملاء، مستخدمون) مع الاحتفاظ بـ integer داخلي للأداء |
| عالية | سطح API ضخم (~65 راوتر) بلا عقد/إصدار معلن | `app/api/v1/api.py` | توليد OpenAPI في بيئة staging، نشر مرجع API، وسياسة deprecation إصدارية (`v1` → `v2`) قبل OPENها لشركاء |
| متوسطة | منطق أعمال متكرر في endpoints بدلاً من services | تقارير المراجعة في `docs/reports/` توثّق تكرار حساب `total = subtotal - discount + tax` قبل أن يُصلح | توحيد قواعد الحساب في `app/core/invoice_totals.py` واستخدامها من كل endpoint (لا يزال يستحق فحصاً شاملاً لكل نقاط الحساب) |
| متوسطة | الـ scheduler يعتمد على قفل محلي إن غاب Redis | `app/core/scheduler_lock.py` + `main.py` | نفس معالجة Redis أعلاه؛ RUNbook يوضح أن replica واحدة فقط تملك jobs في النشر المؤقت |
| متوسطة | المراقبة تقتصر على request-id/telemetry | `app/core/logging_setup.py`, `endpoints/telemetry.py` | إضافة `/metrics` بصيغة Prometheus (latency, error rate, DB pool, lock wait) + تنبيهات على `5xx` و`database is locked` |
| منخفضة | تضارب هوية المنتج وإعدادات الجذر | repository `Ahmed-Adel-Salon`، `site.config.json` يستخدم `salon-pro.com`، الاسم `SalonPro` مقابل `Salon Management Pro`، root `package.json` فيه `test` يفشل عمداً و`license: ISC` | توحيد الاسم/النطاق/الترخيص؛ حذف root package.json الزائد أو تحويله إلى workspace monorepo حقيقي |

---

## 4. قاعدة البيانات (Database / Schema / Migrations)

### 4.1 نقاط قوة
- **المبالغ `Numeric(p,2)` في كل الجداول المالية تقريباً** دون أي عمود `Float` (تحقق من invoice/product/expense/payroll/cashbox/loyalty...). هذا قرار صحيح جداً.
- فهارس مدروسة حسب نمط الاستعلام (مثلاً `ix_invoices_barber_draft_created` بترتيب equality ثم range).
- قيود فريدة حقيقية: `appointment_id` unique، `uq_invoices_creator_idempotency_key`، `invoice_no` unique.
- FK مفعل صراحة (`PRAGMA foreign_keys=ON`)، WAL + busy_timeout + NORMAL + pool صغير، وحل دائرة `users ↔ employees` بـ `use_alter=True` لدعم Postgres.
- 68 Alembic migration + `ensure_runtime_schema()` كشبكة أمان + seed منفصل.

### 4.2 المشكلات المقترحة للحل

| الأولوية | المشكلة | الدليل | الحل المقترح |
|---------|---------|--------|--------------|
| **حرجة** | غياب عمود المستأجر في كل الجداول | صفر نتائج لبحث tenant/salon ids | خطة migration واحدة: إضافة `tenant_id`، backfill لقيمة صالون واحد، فهارس مركبة، ثم فرض NOT NULL. يُفضّل RLS في Postgres كطبقة دفاع ثانية |
| عالية | آليتا تغيير schema متوازيتان (Alembic + `runtime_schema.ensure_runtime_schema`) | `app/db/runtime_schema.py` يستدعى في `lifespan` قبل أي طلب | تحديد مصدر واحد للحقيقة؛ الأفضل Alembic وحده في production، مع test يفشل عند `alembic check` |
| عالية | لا نسخ احتياطي/استعادة مؤتمت ولا خطة DR موثّقة | توجد نسخ يدوية في `backend/backups/`، PRODUCT.md يقول "النسخ على جهاز الصالون" بدون جدولة | جدولة `pg_dump`/SQLite backup مشفّرة + اختبار استعادة ربع سنوي + فصل بيانات الاعتماد عن النسخة |
| عالية | بيانات حقيقية/إنتاج لم تُدخل بعد | PRODUCT.md: "النظام يعمل على seed/demo data؛ لم يحدث cutover" | خطة cutover: تنظيف/ترحيل البيانات، تعطيل `SEED_DEMO_DATA` في production، التحقق من صحة الأرقام، ثم تدريب المستخدمين |
| متوسطة | التوقيت في SQLite | `DateTime(timezone=True)` على SQLite يُخزّن دون منطقة زمنية فعلية؛ الحل الحالي هو `SALON_TIMEZONE` + `business_date` ( repaired في تقارير سابقة) | توحيد كل الاستعلامات الزمنية على دالة `app/core/clock.py`، وتخزين `business_date` صراحةً في كل جدول يحتاج تقارير يومية، وتشغيل الاختبارات على Postgres أيضاً في CI |
| متوسطة | تضخم 68 migration | `backend/alembic/versions/` | squashing دوري ربع سنوي مع الحفاظ على `down_revision` سليم، وCI يشغّل `alembic upgrade head` على قاعدة فارغة ثم `alembic check` |
| متوسطة | بيانات شخصية محسّاسة بلا سياسة احتفاظ/تشفير واضحة | `customer` (هاتف/اسم)، `employee_document` (صور مستندات)، `users` (TOTP مشفر Already عبر `totp_crypto.py`) | تصنيف PII، تشفير مستندات الموظفين على القرص، سياسة حذف/أرشفة، وصفحة "الخصوصية" في الموقع العمومي (شرط GDPR/قوانين محلية) |
| منخفضة | تناقض Soft-delete/Aрхив بين الموديلات | بعض الموديلات `is_archived` وبعضها `is_active` وبعضها بلا شيء | توحيد سياسة `archived_at` + `archived_by` في base mixin مشترك |

---

## 5. موقع العميل (Public Site)

- **جيد:** Prerender + hreflang + canonical + OG عربي، تحرير الكتالوج من نفس الـ backend، فصل النشر (Netlify/Vercel).
- **يحتاج عملاً قبل "عالمي":**
  - `public-site/src/lib/mockCatalog.ts` لا يزال مصدر محتوى تجريبي؛ يجب ربط كل النصوص/الصور بـ CMS/API موثوق قبل إطلاق عميل حقيقي (PRODUCT.md يؤكد أن كل المحتوى demo).
  - التصميم يعتمد هوية ذهبية (`#D4AF37`) بينما الـ ERP صار indigo افتراضياً — توحيد هوية العلامة أو فصل مقصود موثّق.
  - النطاق `salon-pro.com` في `site.config.json` قد لا يكون مملوكاً؛ التحقق من DNS/SSL/الترخيص قبل البيع.
  - إضافة serving حقيقي للغات (لا يكفي hreflang مع صفحة عربية واحدة).

---

## 6. خطة العمل المقترحة (مرتبة — لا تبدأ قبل الموافقة)

| المرحلة | المدة التقديرية | العمل | لماذا أولاً |
|---------|----------------|-------|-------------|
| **P0 — تجميد وتأسيس** | 3–5 أيام | تثبيت git الحالي، تشغيل CI كاملاً، إصلاح `check-encoding.mjs`، مزامنة DESIGN.md/PRODUCT.md مع الحزمة، كتابة ADR واحد للقرارات | لا تبني على أساس غير معلوم |
| **P1 — جاهزية اللغة والواجهة** | 2–3 أسابيع | إنهاء i18n (صفر hardcoded في JSX)، توحيد tokens، حماية JWT، أغلاق فجوات a11y وvisual regression | شرط "عالمي" الأول |
| **P2 — جاهزية البيانات والتشغيل الذاتي** | 3–5 أسابيع | `tenant_id` + RLS، Postgres في CI، Redis إلزامي، نسخ احتياطي/استعادة، `/metrics`، تقليص migrations | شرط "منتج مُشغّل professionally" |
| **P3 — جاهزية المنتج التجاري** | 4–6 أسابيع | onboarding/ترخيص، حزم تسعير، عقد API ونسخة v2، توحيد هوية POS/الموقع، سياسة خصوصية، نطاق وSSL | شرط "يُباع worldwide" |
| **P4 — Cutover والتدريب** | أسبوعان | إدخال بيانات صالون حقيقي، تعطيل demo seed، تدريب الموظفين، runbook حوادث | القيمة الحقيقية تبدأ هنا |

---

## 7. ما لم أفعله (مهم)
- لم أعدّل أي كود، migration، إعداد، أو ملف حزمة.
- لم أشغّل `pytest`/`npm test` (الفحص كان تحليلياً؛ running suites قد يولّد قواعد `test_*.db` موجودة أصلاً في `backend/`).
- لم أحذف أي ملف (بما في ذلك قواعد الاختبار العديدة وملفات `DESIGN_MOCKUP*.html`).
-هذا التقرير هو الملف الوحيد المضاف: `docs/reports/2026-11-29-full-project-audit-ar.md`.

---

## 8. مؤشرات القياس (للتوثيق)
```
frontend src ts/tsx files      = 689
frontend pages                 = 72
frontend feature modules       = 33
backend endpoint modules       ≈ 65
backend ORM models             = 55
alembic migrations             = 68
pytest test files              = 104
vitest test files              = 77
Arabic literal matches         = 8243   (incl. data/labels/tests)
t(" calls                      = 5501
hardcoded #RRGGBB in src       = 160
logical spacing utilities      = 454
physical spacing utilities     = 16
tenant/salon/organization ids  = 0
Float money columns            = 0
U+FFFD in check-encoding.mjs   = 2
```
