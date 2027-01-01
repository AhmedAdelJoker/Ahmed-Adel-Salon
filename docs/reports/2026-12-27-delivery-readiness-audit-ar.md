# تدقيق جاهزية التسليم — Salon Management Pro

> **التاريخ:** 2026-12-27
> **الحالة المرجعية:** `security/postgres-hardening` @ `d823b85` + شجرة العمل غير المودَعة (439 معدَّل / 120 محذوف / 514 غير متتبَّع بـ `-uall`).
> **قاعدة العمل:** تدقيق → تقرير → موافقة → تنفيذ → اختبار → تقرير → توقّف.
> **في هذه المرحلة لا يوجد أي تعديل على كود المشروع.** الملف الوحيد المُنشأ هو هذا التقرير.
> **المنهجية:** مسح مباشر للمنسق + **4 وكلاء تدقيق read-only متوازين** (جرد الملفات / جاهزية التسليم / قابلية التوسع / تICTriage التدقيق السابق) + تفعيل مهارات المشروع في `.opencode/skills`.
> **أسلوب الأدلة:** كل بند إمّا مُتحقَّق منه بقراءة الكود مباشرة (مع `file:line`)، أو مُعلَّم بوضوح بـ «لم يُتحقَّق». أرقام الوكلاء مُعلَّمة بمصدرها.

---

## 0. الخلاصة التنفيذية

### الحكم: **المشروع غير جاهز للتسليم الآن** — لكنه ليس مشروعًا متعفّنًا

المشروع ناضج تقنيًا بشكل لافت: CI عميق (pytest + Postgres حقيقي + فحص drift + Bandit/Gitleaks + تدقيق صلاحيات + اختبار فهرسة على مليون صف)، 217 ملف اختبار باك (40,842 سطرًا)، 164 هجرة Alembic بسلسلة **رأس واحد بلا تصادم**، `job_lock` موزَّع، حدّ معدل sliding-window على Redis، تصميم طباعي حيّ، وتوثيق يشرح **لماذا** لا «ماذا» فقط. المشكلة ليست في جوهر الكود.

**المشكلة الحقيقية ثلاث طبقات:**

1. **حالة المستودع غير صالحة للإصدار (حاجز).** 439 ملف معدَّل و120 محذوف و514 غير متتبَّع، على فرع متأخر 8 commits، و`main` متأخرة **170 commit** عن `origin/main`، مع **3 أشجار عمل** نشطة. لا يوجد commit صالح لإطلاق release منه اليوم. ⇒ **أول دفعة = تجميد الحالة، لا تنظيف.**
2. **مسار الإصدار المكتوب مكسور (حاجز).** `electron-release.yml` لا يبني الفرونت إند ولا الـ backend ⇒ حزمة بلا واجهة على runner نظيف، أو تسقط إلى `python` غير موجود على جهاز الصالون.
3. **تضخّم غير مستخدم (حاجز ثانوي).** ≈55MB من artifacts تدقيق، منها ≈31.2MB **متعقَّبة في Git** رغم أن `.gitignore` يتجاهلها، و132.9MB `node_modules` جذر لثلاث حزم غير مستوردة، و49 ملف قاعدة اختبار (36.9MB) في جذر `backend`، وحزم npm ميتة من عصر Prisma، وأداة **تُصدر توكنات دخول** متتبَّعة.

### الصورة الصحيحة للخطورة اليوم (بعد إعادة التحقق من سجل التدقيق)

| الدرجة | لقطة 2026-12-15 | **اليوم (متحقَّق)** | مفتوح | جزئي | مُغلق |
|---|---|---|---|---|---|
| P0 | 0 | **0** | 0 | 0 | 0 |
| P1 | 8 | **8** | 5 | 1 | 2 |
| P2 | 75 | 30 مُتحقَّق | 21 | 6 | 3 | 
| P3 | 43 | 3 مُتحقَّق | 2 | 0 | 0 |

> أرقام P2/P3 **تقديرية** (مُستخرَجة من نسبة المجموعة المُتحقَّق منها 10% مُغلق / 20% جزئي / 70% مفتوح). عمود P1 **دقيق**.

**P1 — الحالة الحقيقية (كلها مُتحقَّقة على الشجرة الحالية):**

| SYS | الادعاء | الحالة | الدليل |
|---|---|---|---|
| SYS-113 | سير الإصدار لا يبني الفرونت إند | **مفتوح** | `.github/workflows/electron-release.yml:27-32` — لا `npm run build` في الملف كله |
| SYS-025 | SQLite بلا تسلسل كتابة | **مفتوح** | `backend/app/core/locking.py:15-18` + `crud/core_business.py:204-211` (قراءة-تعديل-كتابة بلا CAS). `BEGIN IMMEDIATE` = **0 نتيجة في المستودع كله** |
| SYS-039 | XSS في طباعة الحجوزات | **مفتوح** | `frontend/src/features/bookings/components/BulkActionBar.tsx:68-96` — أسماء خام في `document.write` بلا `escapeHtml` (المساعد موجود: `lib/print/a4.ts:35`) |
| SYS-085 | تباين زر الإجراء الأساسي في الثيم الداكن | **مفتوح** | `frontend/src/styles/tokens.css:377-380` — `#000` على `#4f52e3` = **3.65:1** < 4.5:1. الإصلاح: token واحد → `#ffffff` (= 5.75:1) |
| SYS-054 | `async def` + SQLAlchemy متزامن | **جزئي** | 22 handler متزامن، **10 منها** تنفّذ DB متزامنًا على حلقة الأحداث (35 موضع استدعاء) |
| SYS-001 | مسار ترسيل المسودة يتجاوز مسار البيع | **جزئي** | 3 من 5 ادعاءات أُصلحت؛ ما زال ناقصًا: **VAT**، **عمولة الحلاق**، **حد خصم الكاشير** (`invoices.py:1939-1949`) |
| SYS-014 | النقد المتوقع لا يخصم المرتجعات | **مُغلق ✅** | `pos_shift_service.py:300-302` يطرح `cash_refunds` من دفتر `CashTransaction` |
| SYS-018 | مسار `issue-invoice` معرّف مرتين | **مغلق ✅** | بقي مسار واحد: `appointments_invoicing.py:89` (commit `3600dd5`) |

**مُغلق أيضًا (تحقّق منها الوكلاء):** SYS-040 (JWT → httpOnly cookies: `frontend/src/services/api.ts:53-60`)، SYS-090 (تبويبات شرائح العميل)، SYS-116 (استبعاد specs البصريّة من Vitest)، SYS-024، SYS-107.

### أعلى 12 بندًا مرتبة (الترتيب = أولوية التنفيذ)

| # | البند | النوع | الدليل | الحجم |
|---|---|---|---|---|
| 1 | `electron-release.yml` لا يبني `frontend/dist` ولا `backend.exe` | حاجز إصدار | `electron-release.yml:27-32` | S |
| 2 | لا يوجد أمر بناء واحد للنسخة؛ README يشير إلى `build-windows.bat` غير الموجود | توصيق/عملية | `README_RUN_PROJECT.md:216-223` | S |
| 3 | شجرة العمل: 439/120/514 + فرع متأخر + 3 worktrees | حاجز إصدار | `git status -uall` | S |
| 4 | `.review/` — 211 ملف لقطات (31.2MB) **متعقَّبة** رغم `.gitignore:59` | حجم/نظافة | `git ls-files .review` | S |
| 5 | `backend/mktoken.py` يُصدر توكن دخول صالح لأي مستخدم | أمن | `backend/mktoken.py:1-5` (متتبَّع) | S |
| 6 | SYS-039 XSS في `document.write` | أمن | `BulkActionBar.tsx:84` | S |
| 7 | SYS-085 تباين 3.65:1 في الثيم الداكن | a11y/امتثال | `tokens.css:377-380` | S |
| 8 | `root package.json` (3 حزم غير مستوردة) + `node_modules` 132.9MB | تنظيف | `package.json:21-25` — لا `import` لأي منها | S |
| 9 | `backend/package.json` + lock من era Prisma | تنظيف | `backend/app/core/db.py:3-4` | S |
| 10 | 100 تقرير عربي (`docs/reports/*.md`) محذوف بلا بديل متتبَّع | توثيق | `git status -- docs` | M |
| 11 | `backend/test_*.db*` — 49 ملف (36.9MB) في جذر الباك | تنظيف | `backend/*.db` listing | S |
| 12 | 6 تبعيات بايثون بنطاقات مفتوحة + `REDIS_URL`/`SCHEDULER_ENABLED` ناقصة في `.env.example` | تكرارية/أمان تشغيلي | `backend/requirements.txt:34,35,38,58,59,84` |
| 13 | **التطبيق المُحزَّم لا يقلع الـ backend: لا `SECRET_KEY`** (B1) | **حاجز إصدار** | `config.py:36,96,202` + `electron-main.cjs:312-333` |
| 14 | **`npm run lint` يفشل ⇒ بوابة `frontend-lint` تحجب كل PR** (B4) | **حاجز CI** | `useHideSalaries.ts:54,73,74` + `InvoicesDialogs.tsx:47` |
| 15 | JWT إداري حقيقي في تاريخ Git + `.env.example` يسلّم أسرارًا تجريبية **تمرّ** من الفحص (B6/B7) | أمن | `.gitleaks.toml` ملاحظة 7 + `backend/.env.example:3,5,14` | S |

### البنود الجيدة — لا تُصلحها

- **سلسلة Alembic**: 164 هجرة، **رأس واحد** (`custtrgmn20261`)، 8 merge revisions، **صفر تصادم** في المعرّفات، صفر `down_revision` معلّق.
- **`target_metadata`**: `db/base.py` يسجّل 71 من 74 موديلًا مباشرة + 3 عبورًا؛ لا جدول ناقص ⇒ لا فخّ `drop_table`.
- **قفل الجدولة**: 12 مهمة كلها داخل `job_lock` Redis، والتحرير compare-and-delete Lua (لا يمكن لمهمة متأخرة أن تحذف قفل خلفها).
- **حدّ المعدل**: sliding-window log داخل Lua واحد، والبديل في الذاكرة **محدود** (20,000 مفتاح + LRU) — لا DoS.
- **قفل الحساب**: محوران (`user:` و`ip:`)، والفحص للقراءة فقط فلا يُقفل النموذج أثناء الاستطلاع.
- **Fan-out اللحظي**: `publish()` متزامن عمدًا؛ كان `ensure_future` يسقط كل أحداث الدفع بصمت.
- **تقسيم حقيقي للحزمة**: 43 `lazy()` + تقسيم يدوي إلى 7 حزم + تحميل `jspdf` عند التصدير فقط.
- **منع N+1**: `backend/tests/test_n_plus_one_queries.py` يربط بالمحرك لا بالجلسة.
- **Idempotency-Key** على كتابة المال مع إعادة تشغيل آمنة.

---

## 1. ما الذي نسلّمه فعلًا (مقاس)

| الوحدة | التقنية | الحجم | ملاحظات |
|---|---|---|---|
| ERP الواجهة | React 18.2 + TS + Vite 8 + Tailwind 4 + TanStack Query + Router 7 + i18next | `frontend/src`: **1068 ملف / 188,039 سطر** | `route-registry.tsx` (1206 سطر) ≈ **65 مسارًا** |
| واجهة Electron | Electron 44 + electron-builder + PyInstaller | `electron-main.cjs` (~25KB) + preload + CSP | CSP مطبَّق في الإنتاج، تحديث موقَّع |
| الـ API | FastAPI 0.141 + SQLAlchemy 2 + Pydantic 2 + Alembic + APScheduler | `backend/app`: **340 ملف / 67,294 سطر** | SQLite افتراضيًا (WAL + busy_timeout) |
| اختبارات الباك | pytest | `backend/tests`: **217 ملف / 40,842 سطر** | + Postgres حقيقي وتزامن وفهرسة في CI |
| الموقع العام | Vite + React + Tailwind + prerender + Vercel | `public-site/src`: **41 ملف / 8,927 سطر** | منفصل عن الـ ERP |
| i18n | 12 نطاقًا × (ar/en) | **24 ملف** — ar 517KB + en 408KB (903KB إجمالًا) | `owner.json` وحده 646KB (70%) |
| موديلات/هجرات | 74 موديل / ~76 جدول / 164 هجرة | `backend/alembic/versions` | رأس واحد |

**تكلفة القرص:** `backend` 763MB • `frontend` 505MB • `.git` 206MB (pack 16.8MB + 184MB loose) • `public-site` 167MB • `.venv` جذر 451MB • **`node_modules` جذر 132.9MB (13,654 ملفًا)**.

**التطبيق المثبَّت الحالي** (مرجع): `C:\Users\Ahmed\Downloads\SalonPro_External\` — `app/SalonPro.exe` (244MB)، `app/resources/app/backend/backend.exe` (74MB, PyInstaller)، `Data/salon_pro.db` (2.67MB، آخر تعديل 2026-12-27) + 11 نسخة `.bak`. ⚠️ النسخة القديمة تحوي `.env` داخل الحزمة (`app/resources/app/backend/.env`, 587 بايت) — الإعداد الحالي يستبعده، لكن لا توجد بوابة CI تمنع عودته.

---

## 2. حالة المستودع (الحاجز الأول)

| البند | القيمة | الأثر |
|---|---|---|
| الفرع الحالي | `security/postgres-hardening` @ `d823b85` — **متأخر 8** | لا إصدار من هنا |
| `main` | `e3519c8` — **متأخر 170** عن `origin/main` | الفجوة الكبرى مخفية |
| شجرة العمل | 439 `M` • 120 `D` • 514 `??` | لا نقطة انطلاق نظيفة |
| التوزيع | `frontend` 281M + 143?? • `backend` 154M + 81?? • `docs` **100 D** • أدلة التدقيق 91+67+76+18+16+14 `??` | WIP عبر وحدتين |
| الـ worktrees | ① `…/worktree/282cb6/financial-rules-r4` (`fix/financial-rules-ceremony-regressions` @ 1a94ffa) ② `Downloads/Salon-Merge3` (`fix/pr3-ci-gates` @ 7c50505) | عمل متشعّب في مكانين |
| **تتبّع أدلة التدقيق** | `git ls-files` = **0** لكل `AUDIT_V3.1*/` و`PAGE_AUDITS/` و`.audit-shots/` | ⚠️ **الحذف سيُقابله استبدال صفري** |
| **`.review/`** | **211 ملف متتبَّع (31.2MB)** رغم `.gitignore:59` | أكبر بند حجم في المستودع |
| `.git` | كائن تالف `.git/objects/68/tmp_obj_w004kp` | `git gc` عند التجميد |

**الخلاصة:** أول عمل ليس حذفًا — **تجميد**. ثلاثة مواقع فيها عمل غير محفوظ؛ أي `git clean -fd` أو `reset --hard` دمار.

---

## 3. جاهزية التسليم — CI والتغليف

### 3.1 ما يفعله CI فعلًا (جيد)

`.github/workflows/ci.yml` — 6 وظائف على `push` (main/develop) و`pull_request` (main):

| الوظيفة | البوابات |
|---|---|
| `root-dependency-audit` | `npm ci` + `npm audit --omit=dev --audit-level=high` |
| `backend-tests` | `pytest -v` • `verify_postgres_schema.py` (بناء المخطط على Postgres 18 حقيقي) • `audit_postgres_readiness.py` • `audit_sync_broadcasts.py` + `verify_sync_broadcast_guard.py` • `check_mojibake.py` • clean-room `alembic upgrade head` + `verify_migration_head.py` • **`alembic check`** (بوابة drift) |
| `frontend-lint` | `npm audit` • `lint` • `typecheck` • `check:tokens` + `prune:css:check` • `test:run` • `build` |
| `public-site` | `npm audit` • lint • typecheck • build • `test:contracts` |
| `e2e-smoke` | بناء بـ `VITE_API_URL` → `:18001` + Playwright smoke + رفع artifacts |
| `security-sast` | Bandit (HIGH+MEDIUM) • `scan_secrets.py` • `audit_authorization.py` (كل endpoint: مصادقة + دور) • إعادة تشغيل سلسلة الهجرات على Postgres • اختبار التزامن • **اختبار فهرسة على مليون صف** • Gitleaks (CLI gate + action بـ `continue-on-error` عن قصد) |

`.github/workflows/accessibility.yml` (جذري): `npm run lint:a11y` + `npm run test:a11y -- --run`.

**فجوات CI (غير حاجزة لكن مهمة):**
- **بوابة a11y-E2E ميتة**: `frontend/vitest.config.ts:24` يستثني `src/test/a11y/e2e/**`، فالـ 8 specs من Playwright+axe **لا تعمل إطلاقًا**؛/workflow الكامل موجود في `frontend/.github/workflows/accessibility.yml` — مسار **لا يقرؤه GitHub Actions أبدًا**.
- `audit:rtl` و`codemod:rtl:check` و`check:tokens` غير مربوطة بأي workflow.
- لا `concurrency`/`cancel-in-progress`؛ كل actions مثبّتة بـ tag لا بـ SHA.
- `audit_postgres_readiness.py || true` معلوماتي لا حاجب (موثّق في الملف).
- `e2e-smoke` يعتمد على `frontend-lint` فقط لا `backend-tests`.
- **لا بوابة coverage**: `backend/pytest.ini:6` بلا `--cov/--fail-under`، و`frontend/vitest.config.ts` بلا `thresholds`.
- **لا job للـ visual regression**: `playwright.visual.config.ts` لا يُستدعى من أي workflow.

### 3.2 مسار الإصدار المكتوب — مكسور (الحاجز الثاني)

**A. الحزمة على CI لا تبني شيئًا:**

```yaml
# .github/workflows/electron-release.yml:27-32
- run: npm ci                       # working-directory: frontend
- run: npx electron-builder --win --dir   # ← لا npm run build ولا PyInstaller
```

- `electron-builder` يحدّد `files: ["dist/**/*", …]` بلا `beforeBuild` hook ⇒ على runner نظيف `frontend/dist` غير موجود ⇒ `resolveIndexHtml()` (`electron-main.cjs:563-574`) لا يجد `index.html` ⇒ **نافذة فارغة**.
- `extraResources` ينسخ **مصدر** `backend/` (لا `backend.exe`) ⇒ `backendExeCandidates()` (`electron-main.cjs:247-255`) لا يجد exe ⇒ يسقط إلى `cmd = 'python'` (`electron-main.cjs:322-327`) ⇒ على جهاز الصالون بلا Python: **لا خادم + انتظار 45 ثانية صامت** (العطل موثّق في تعليق الكود نفسه).
- السكربت الصحيح موجود **ويُترك بلا استخدام**: `npm run electron:pack` = `npm run build && electron-builder --dir`.

**B. لا يوجد أمر بناء واحد، وREADME يشير إلى ملف غير موجود:**
- `README_RUN_PROJECT.md:216-223` يقول «نفّذ `build-windows.bat`» — **غير موجود** (0 نتائج بحث).
- الموجود: `frontend/build-portable.ps1` (يبني يدويًا: ينسخ `dist/` + **مصدر** الباك، ثم يقول في السطر 82-84 «The backend needs to be built separately with PyInstaller … ثم انسخ يدويًا») — أي **مساران مختلفان للتغليف** (`resources/backend` مقابل `resources/app/backend`).
- `backend/backend.spec` موجود (PyInstaller) — لكن **لا سكربت** ينفّذه ضمن CI أو ضمن أمر موحّد.

**C. الحزمة القديمة شُحنت بملف `.env`** — `SalonPro_External/app/resources/app/backend/.env` (587 بايت). الإعداد الحالي يستبعده؛ يلزم بوابة فحص حزمة تمنع عودته.

**D. مفتاح التحقق للتحديث** يُقرأ من مجلد قابل للكتابة قبل المضمّن (`electron-main.cjs:422-434`) ⇒SYS-041 مفتوح.

### 3.3 البيئة والأسرار

- `backend/.env.example` (21 سطرًا) ناقص: `REDIS_URL` (`config.py:138`)، `TOTP_ENFORCEMENT_ENABLED` (`config.py:78`)، `SALON_DATA_DIR` + `SALON_EXTERNAL_DIR` + `EXTERNAL_DATA_DIR` + `UPLOADS_DIR` + `PDF_DIR` + `RECEIPT_DIR` (تقرأها `core/paths.py` مباشرة عبر `os.getenv`).
- `scripts/scan_secrets.py` + `.gitleaks.toml` موجودان، والماسح **مربوط في CI** ✔. ولا `.env` متتبَّع في Git ✔.
- `backend/requirements.txt` مثبّتة بدقة (مع تعليل لكل تثبيت) **عدا 6 نطاقات مفتوحة**: `requests`, `reportlab`, `slowapi`, `pandas`, `openpyxl`, `rapidocr-onnxruntime` ⇒ builds غير قابلة للتكرار.

---

### 3.4 البناء الفعلي (تم تشغيله في هذه الجلسة)

`npx vite build` داخل `frontend/` — **نجح (exit 0)**، مع تحذيرين حقيقيين:

| القياس | القيمة |
|---|---|
| حزمة `frontend/dist` | 128 ملف / **5.98MB** |
| `index.html` | 9.5KB ✔ |
| أكبر chunk | `locales-owner-*.js` = **533KB** (تجاوز حد 500KB ⇒ تحذير البناء) |
| تاليها | `reports-vendor` 412KB (recharts) · `index` 400KB · `jspdf.es.min` 389KB · `radix-vendor` 269KB · `settings` 241KB · `html2canvas` 194KB |

**تحذير 1 — حمولة الترجمة تُحمَّل مع كل مستخدم:** chunk `locales-owner` وحده 533KB، لأن namespace `owner` = 646KB من أصل 903KB، وكل ملفاتي لـ i18next تُستورد **ثابتًا** في `frontend/src/i18n/index.ts:5-28` ⇒ **كل مستخدم — حتى على شاشة الدخول — ينزّل 903KB ترجمة**. (SYS-072 مفتوح؛ القياس الآن رقمي من الحزمة الفعلية لا تقديري.)

**تحذير 2 — تقسيم كسول غير فعّال في feature الصندوق (INEFFECTIVE_DYNAMIC_IMPORT):**
```
src/features/cashbox/components/CashboxLedgerTab.tsx
src/features/cashbox/components/CashboxMonthlyReport.tsx
src/features/cashbox/components/CashboxOverviewTab.tsx
```
كلٌّ منها يُستورد **ديناميكيًا** في `features/cashbox/components/lazyTabs.tsx` **وأيضًا ثابتًا** في `features/cashbox/index.ts` ⇒ Dynamic import لا ينقل الوحدة إلى chunk منفصل،fetcher صفحة الصندوق تحمل التبويبات الثلاثة معًا. ⇒ **تصحيح**: حذف الاستيراد الثابت من `index.ts` (سطر واحد لكل تبويب) — ربح حقيقي في زمن التحميل، بلا تغيير سلوكي.

> ⇒ الخلاصة: **بناء الواجهة سليم**؛ المشكلة ليست في البناء بل في (أ) مسار الإصدار الذي لا يستدعيه، (ب) حمولة الترجمة، (ج) تقسيم feature الصندوق.

### 3.5 ما كشفه وكيل «جاهزية التسليم» (مقايَس فعليًا — Cross-check)

> الوكيل نفّذ البوابات فعليًا. **النتائج المُقاسة:** `tsc --noEmit` = **PASS** (0 أخطاء، 193s) · `npm run lint` = **FAIL** (4 أخطاء، 19 تحذير، 99s) · `pytest --collect-only` = **1743 اختبارًا، 0 أخطاء** (217 ملفًا) · `vitest list` = **180 ملف اختبار** (نُفِّذ منها 4 ملفات = 117 اختبارًا كلها خضراء؛ **176 ملفًا لم تُنفَّذ** ⇒ لا يمكن إعلان المجموعة خضراء).
> ⚠️ آلة مشغولة 100% بـ 15 عملية node لعملك المتزامن (خادم `next dev` لمشروع Leon-Upvc ووكيل آخر) — لم يُقتل أي عمليتك.

**حاجزان جديدان لم يكونا في أي تدقيق سابق:**

| # | البند | الأثر | الدليل |
|---|---|---|---|
| **B1** | **التطبيق المُحزَّم لا يستطيع إقلاع الـ backend**: `SECRET_KEY` و`FIRST_SUPERUSER_PASSWORD` مطلوبان بلا افتراضي، و`env_file=".env"` نسبي لمسار التشغيل، وElectron يمرّر `DATABASE_URL` فقط، وelectron-builder **يستبعد `**/.env`**، و`build-portable.ps1:68` يحذف `.env`، ولا شيء في `backend/app/**` يكتب `.env` وقت التشغيل | `ValidationError` عند الاستيراد ⇒ **لا خادم** ⇒ التطبيق لا يعمل على جهاز الصالون | `backend/app/core/config.py:36,96,202` + `frontend/electron-main.cjs:312-333` + `frontend/package.json:67` |
| **B4** | **`npm run lint` يفشل**: 4 أخطاء — 3 منها `react-hooks/rules-of-hooks` في `useHideSalaries.ts:54,73,74` (استدعاء `useAuth`/`useQuery` بعد return شرطي) وواحد `unused-imports` في `InvoicesDialogs.tsx:47` | **بوابة `frontend-lint` تحجب كل PR من هذا الفرع** — والسبب هو commit الطرف `d823b85` | مخرجات `npm run lint` الفعلية |

**حاجزان أمنيّان جديدان:**

| # | البند | الدليل |
|---|---|---|
| **B6** | **JWT إداري حقيقي في تاريخ Git** (`backend/tok.txt`، commit `97e9b20`، subject=admin) — الملف حُذف من الشجرة لكن القيمة باقية في التاريخ ⇒ **تدوير `SECRET_KEY` إلزامي قبل التسليم** (`scripts/rotate_secret_key.py` موجود لهذا الغرض) | `.gitleaks.toml` (ملاحظة 7) |
| **B7** | `.env.example` يسلّم `SECRET_KEY` تجريبيًا **طوله 50 حرفًا ⇒ يمرّ فحص `weak_defaults`**، مع `SEED_DEMO_DATA=true` وكلمة superuser قوية المظهر ⇒ **كلها مقبولة في الإنتاج** | `backend/.env.example:3,5,14` + `config.py:230-248` |

**حاجزان في التحديث والإصدار:**

| # | البند | الدليل |
|---|---|---|
| **B8** | حزمة التحديث لا تحتوي الـ backend إطلاقًا (تُضغط `resources/app` فقط) ⇒ **لا يمكن تحديث الـ backend على أجهزة الصالون أبدًا** | `electron-release.yml:43-45` + `electron-main.cjs:488` |
| **B9** | المقارنة بين الإصدارات **نصية** ⇒ `1.10.0 < 1.9.0` ⇒ التحديث لا يُعرض أبدًا بعد 1.10 | `electron-main.cjs:460` |
| **B10** | CI يشغّل Python **3.12** بينما بناء سطح المكتب على **3.14** ⇒ حزم مختلفة (`rapidocr-onnxruntime`)، وخطأ `Africa/Cairo` الموثّق في `requirements.txt` لا يُختبر إلا على Linux | كل الـ workflows + `backend/requirements.txt:78-84` |
| **B11** | `fix/financial-rules-ceremony-regressions` متأخر **87,131 سطرًا** (327 ملفًا) ⇒ **الدمج الساذج سيُرجع عملًا حاليًا**؛ تحتاج rebase | `git diff --stat HEAD fix/financial-rules-ceremony-regressions` |
| **B5** | `.gitleaks.toml` **موجود** (تعليق CI الذي ينفي وجوده **خاطئ**)، واستثناؤه `^backend/tests/` يُعفي **شجرة اختبارات الباك كاملة** من فحص الأسرار | `.gitleaks.toml` + `ci.yml:446-448` |

**قياسات إضافية:** `Settings` يقرأ **44** متغيرًا و`.env.example` يوثّق **18** ⇒ **26 متغيرًا غير موثّق** (أهمها `REDIS_URL` و`TRUSTED_PROXY_IPS` و`TOTP_*` و`ARGON2_*`) · لا `concurrency` ولا `timeout-minutes` في أي workflow · لا action مثبّت بـ SHA · `accessibility.yml` خارج سلسلة `needs:` ⇒ انحدار a11y لا يحجب إصدارًا · لا `permissions:` على مستوى الـ workflow · `scan_secrets.py` **ينتهي بعد 120s** (while توثيقه يقول 6 ثوانٍ) لأن `SKIP_DIRS` لا يتخطى `backend/logs` و`backend/backups` · انحراف إصدارات: frontend 1.1.0 / public-site 1.0.0 / root 1.0.0 / **backend بلا إصدار**، و`VITE_APP_VERSION` غير معرّف ⇒ بيانات الإصدار `undefined` في الحزم · `backend.spec:229` `console=True` ⇒ نافذة كونسول عند كل تشغيل على Windows · `electron-csp.cjs:44` يسمح بـ `'unsafe-inline'` بينما CSP الباك لا يسمح.

---


> قاعدة: لا حذف بلا دليل مرجعي واحد على الأقل (grep/import/CI/تتبّع Git). كل «حذف» مُصنّف بدرجة الثقة.

## 4. خطة التنظيف (ملف بملف)

### 4.1 حذف فوري — أدلة قاطعة

| المسار | العدد/الحجم | الدليل |
|---|---|---|
| `backend/test_*.db`, `-shm`, `-wal` | **49 ملف / 36.9MB** | مخلّفات pytest داخل جذر الباك؛ غير متتبَّعة |
| `frontend/tsconfig.tsbuildinfo`, `frontend/tsconfig.node.tsbuildinfo` | 2 ملف | كاش بناء **متتبَّع في Git** |
| `frontend/_oprep_keys.txt` | 1 ملف | كاش تدقيق i18n **متتبَّع** |
| `backend/package.json` + `package-lock.json` | 2 ملف (143KB) | `backend/app/core/db.py:3-4`: «Prisma logic has been removed»؛ ولا `import` لأي من chart.js/puppeteer/stimulsoft/qrcode.react/prisma |
| `backend/probe.py` | 411 بايت | استعلام SQLite مباشر بطباعة نتائج |
| `backend/mktoken.py` | 237 بايت | **يُصدر توكن وصول صالح لأي `subject`** من `.env` — أداة متتبَّعة |
| `backend/app.db`, `db.sqlite3`, `salon_pro.db`, `salon.db`, `salon_pro.db.pre-*.bak` | 5 ملف 0 بايت | قواعد فارغة/نسخ احتياطية فارغة |
| `git rm -r --cached .review/` | **211 ملف / 31.2MB** | متتبَّعة رغم `.gitignore:59` — نقطة حجم كبيرة في المستودع |
| `.git/objects/68/tmp_obj_w004kp` | كائن تالف | `git gc --prune` |
| `DESIGN_AUDIT.md` (جذر) | 15.9KB | **قالب غير مملوء** («الحالة: Template / Not yet audited») — أسوأ بند قيمة/حجم في المجموعة |
| 7 نسخ مكرّرة من `PAGE_AUDITS/*.md` (appointments, approvals, customers, invoices, owner-dashboard, pos, reception-board) | ~120KB | النسخة الغنية في `AUDIT_V3.1/PAGE_AUDITS/` (4–7× أكبر، مبنية على أدلة، وتنتقد النسخة الجذرية) |
| `audit-report.html` (جذر) | 21.2KB | تصيير HTML ثابت لتقرير شُحنت مصدَره — لا يمكن إعادة توليده |

### 4.2 أرشفة — تُنقل ولا تُحذف

| المسار | الحجم | الوجهة | السبب |
|---|---|---|---|
| `.review/` (بقية الملفات) | 30.4MB | `docs/audit/2026-12/review/` | مخرجات مراجعة نقدية |
| `.audit-shots/` | 10.0MB / 76 ملف | `docs/audit/2026-12/shots/` | 24 PNG من 2026-12-14/15 (قبل 24 commit) + JSON يلتقط `cash_balance: 18936.36` لقطة زمنية |
| `.impeccable/` | 6.3MB / 78 ملف | `docs/audit/2026-12/impeccable/` | 6 `.md` critiques تُحفظ؛ **~90% من البايتات PNG قابلة لإعادة التوليد** |
| `AUDIT_V3.1/` + `AUDIT_V3.1_HR_INVENTORY/` + `AUDIT_V3.1_BARBER/` + `AUDIT_V3.1_MANAGER_SETTINGS/` + `PAGE_AUDITS/` | ≈7.6MB / 207 ملف | `docs/audit/2026-12/<area>/` | **سجل الإصلاح** (34 دفعة تنفيذ + 44 تقرير وكيل) — لا بد من إبقائه، لكن **يجب تتبّعه في Git** |
| `PROJECT_DISCOVERY.md` (4 نسخ) | ≈60KB | `docs/audit/2026-12/` | النسخ الجذرية **قديمة**: تدّعي «Vite 5+» بينما المشروع Vite 8 |
| `FINANCE_PAGES_AUDIT_SUMMARY.md` | 10.5KB | `docs/audit/2026-12/` | **قِيم سطرية قديمة**: Cashbox 1,017→748، PayrollArchive 1,112→503 |
| `mockups/*.html` (3 ملفات) | ≈62KB | `docs/audit/2026-12/mockups/` | mockups ثابتة من 2026-12-16 لواجهات أُعيد بناؤها |
| `frontend/scripts/live-*-check.mjs` (8) + `shot-*.mjs` (5) | — | `tools/dev/` | أدوات أحادية الاستخدام |
| `frontend/build-portable.ps1` + `build-external.ps1` + `rebuild.ps1` | — | `tools/release/` | procedures قديمة تتعارض مع electron-builder |

### 4.3 قرار مطلوب منك — مصير التوثيق

| المسار | الحجم | الخيارات |
|---|---|---|
| `docs/reports/*.md` (**100 ملف محذوف، 11.1MB في HEAD**) | 25 تقرير عربي + 7 سكربتات أدلة + 68 لقطة | (أ) استرجاع كما كانت، (ب) أرشفة + `docs/audit-index.md`، (ج) حذف بعد تلخيص — **⇒ نُفِّذ (ب): `docs/audit-index.md` أُنشئ** |
| أدلة التدقيق `AUDIT_V3.1*/` + `PAGE_AUDITS/` (**غير متتبَّعة وقت التدقيق**) | ≈7.6MB / **207 ملف** | **⇒ نُفِّذ: `git add` داخل commit التجميد `cf6449e0`** ⇒ المجموعة الآن **متتبَّعة** |
| `MASTER_PROJECT_AUDIT.md` | 65.5KB | **احتفظ** — السجل الوحيد الكامل بـ 126 مُعرّفًا؛ أضف عمود حالة بتاريخ |
| `root package.json` + lock (132.9MB `node_modules`) | 3 حزم غير مستوردة | حذف كامل، **أو** تحويله إلى `tools/audit/package.json` لإبقاء Lighthouse |

### 4.4 جرد تفصيلي على مستوى الملف (نتائج وكيل الاستيراد)

> الطريقة: بناء **رسم استيراد حقيقي** (AST/Regex) من نقاط الدخول `frontend/src/main.tsx` و`backend/app/main.py` و`public-site/src/main.tsx`، مع تتبّع الحواف الساكنة والديناميكية و`export … from` و`import()`، ثم بحث مرجعي شامل في كل المستودع (بما فيه `backend/scripts` و`alembic` و`tests`).
> **تصحيحان بارزان أجراهما الوكيل أثناء العمل:** (أ) CSS ليست ميتة — `styles/index.css:24-27` يستورد `tokens/base/legacy/data-table`، وبوابة المستودع نفسها `prune-dead-css.mjs --check` ⇒ «would remove 0 rule(s)» ⇒ **لا تنظيف CSS متاح**؛ (ب) `app/models/__init__.py` **حمول** — أي استيراد `app.models.X` ينفّذه، وهو يسجّل `ActivityLogArchive` الذي **لا** يستورده `app/db/base.py` ⇒ حذفه يسمح لـ Alembic أن يقترح `drop_table activity_log_archive`.

**الفرونت — 30 ملفًا ميتًا فعليًا (0 مستورد، 0 مرجع شامل):**

| المجموعة | الملفات | الملاحظة |
|---|---|---|
| براميل (barrels) ميتة | `lib/{access,core,domain,export,format,media,money,print,site,theme}/index.ts` + `types/index.ts` (11) | لا أحد يستورد الـ barrel؛ أعضاؤه يُستوردون بمسار مباشر |
| أعضاء يموتون بسبب barrel ميت | `lib/core/query.ts`, `lib/core/toast.ts`, `lib/domain/bookings.ts` (10KB), `lib/export/{activityLogCsv,activityLogExcel,reportCsv,utils}.ts`, `lib/format/formatters.ts`, `lib/money/finance.ts`, `lib/theme/{tokens,typography}.ts` (11) | المستورد الوحيد هو barrel ميت |
| نسخ مكرّرة من مكوّن حيّ | `components/shared/SkeletonCard.tsx` (الحيّ: `components/shared/PremiumUI.tsx:242` — 20 ملفًا يستورده)، `components/shared/SkeletonBlock.tsx` (الحيّ: `pages/owner/EmployeeReports.tsx:177`)، `hooks/useDebounce.ts` (الحيّ: `pages/cashier/schedule/Toolbar.tsx:40`) | حذف النسخة الميتة لا يمس السلوك |
| أخرى | `features/invoices/constants.ts`, `features/reports-dashboard/components/index.ts` (المتتبَّع الوحيد)، `services/notificationService.ts`, `services/searchService.ts`, `lib/money/expenseCategories.ts` | 4 منها **غير متتبَّعة ⇒ الحذف غير قابل للاسترجاع** |

**الباك — 16 وحدة ميتة (20.1KB):** `api/v1/endpoints/admin.py` (راوتر لا يُضمَّن أصلًا في `api/v1/api.py`) · `core/db.py` (نفسه يقول «deprecated») · **`utils/pdf_generator.py` (مكسور: `@router.get` على `router` غير معرَّف ⇒ `NameError` عند الاستيراد)** · `db/identifiers.py` (`assert_valid_identifier` لا تُستدعى) · `models/user_preference.py` (alias) · `schemas/{user_preference,preference,notification,user,token,barber_presence,service_product,invoice_adjustment,invoice_payment,inventory_service}.py` (10 — منها `schemas/inventory_service.py` **يعيد تعريف** `add_stock/remove_stock/adjust_stock` من الخدمة الحقيقية، و`schemas/notification.py`/`schemas/user.py` تحجبان `notification_simple`/`user_role` الحيّتين ⇒ **أعلى نسبة تضليل لكل بايت في الباك**) · `services/appointments/persistence.py` (6.1KB — **يحتاج قرارك**: قد يكون استخراجًا متروكًا).

**سكربتات الباك — 7 سكربتات أحادية التطبيق مؤرشَّفة:** `backfill_expense_business_date.py`, `backfill_expense_cash_transactions.py`, `backfill_invoice_cash_transactions.py`, `repoint_legacy_barber_fks.py`, `verify_index_migration.py`, `verify_inventory_migration.py`, `audit_ws_broadcasts.py` (مستبدل بـ `audit_sync_broadcasts.py` المربوط في CI) — لكلٍّ منها هجرة Alembic موجودة.
⚠️ **شرط الحذف:** الـ 3 backfills تصلح صفوفًا قديمة؛ تُحذف فقط بعد تشغيلها بدون `--apply` على نسخة الإنتاج ⇒ **0 صفوف**. + `seed_ops_data.py`/`seed_reports_data.py` (49KB، يشيران someهما فقط).

**قيود مهمة — لا تحذف رغم «البدون مراجع»:**
`app/models/__init__.py` (حمول) · `app/db/base.py` · `app/models/activity_log_archive.py` · `app/services/upload_cleanup_service.py` (يستورده سكربت + اختبار) · كل `__init__.py` · `frontend/src/styles/*.css` (مستوردة) · `frontend/src/features/pos/README.md` (**دقيق — كل الـ 22 مسارًا موثّق موجودة**) · `frontend/src/test/a11y/e2e/global-setup.ts` (يستدعيه ملفا Playwright config — رسم الاستيراد لا يراه) · `public-site/src/lib/mockCatalog.ts` (مربوط بـ `isDemoRequested` ومُختبَر في `contracts.test.mjs`).

**الموقع العام — أنظف منطقة:** 0 ملفات يتيمة، كل الأصول الـ 14 مُستخدمة. حذف اختياري: `public/llms.txt` و`public/.well-known/ai-catalog.json` (0 مرجع، 944 بايت).

**تكرار حيّ = أهداف إعادة هيكلة (لا حذف!):** `invoice_totals.recompute_invoice_totals` المعتمد في **2 من 3** مسارات كتابة فقط (و`invoices.py` يحسب inline بحساب مختلف — **انحراف دلالي بسبب VAT**، قرارك) · `_generate_invoice_no` معرَّف مرتين · `_money` معرَّفة في **10 ملفات** بينما `app/core/money.py` مستخدَم في ملفين فقط · `log_activity` في خدمتين حيّتين · `validate_denominations` · `normalize_phone` · `get_upload_path` · `reopen_month` · `get_payroll_period_lock` · `delete_customer` … (15 اسمًا مكررًا، كلها حيّة ⇒ **حذفها يكسر مسارًا**).

**مهمّتان — ليستا ميتة بل عمل حيّ:**
- `scripts/find_bool_defaults.py` (الجذر) ما زال يرصد **13 مخالفة حيّة** في 6 هجرات (`a3d6e8f0b1c2`, `hidesal20261`, `p5c6d7e8f9a0`, `pgsplit20261`, `setsec20261`) ⇒ **حاجز Postgres حقيقي، لا كود ميت** (خادمه `backend/scripts/fix_bool_defaults.py`).
- `scripts/investigate_fk_violations.py` يبلّغ عن **58 مخالفة FK** في قاعدة production-shaped ⇒ قد يكون عمل FK غير مكتمل — يحتاج تشغيلًا read-only على نسخة حالية.

### 4.5 ملفات يجب **عدم** حذفها

- `design-system/salon-management-pro/MASTER.md` → **مرجع حي** (مصدر الحقيقة للـ UI).
- `DESIGN.md`, `PRODUCT.md`, `PRODUCTION_DESIGN_SYSTEM.md` → متتبَّعة وحديثة.
- `.opencode/skills/` (30 مهارة، 486 ملف) → **مكتبة مهارات المشروع** — تُفعَّل (§6) لا تُحذف.
- `backend/scripts/*` (30 سكربت) → **بوابات CI حقيقية** (`audit_authorization.py`, `verify_postgres_schema.py`, `verify_migration_head.py`, `seed_million_rows.py`, `audit_sync_broadcasts.py`…).
- `scripts/scan_secrets.py`, `scripts/rotate_secret_key.py`, `.gitleaks.toml`, `.github/workflows/*`.

**المحصّلة:** ≈**147MB** بصمة حذف/أرشفة بحسب وكيل الاستيراد (132.9MB `node_modules` جذر + ≈13.8MB artifacts تدقيق/لقطات) **+ 36.9MB** قواعد اختبار في جذر الباك ⇒ **≈184MB** قابلة للاسترداد، مقابل أرشفة ≈55MB من artifacts تدقيق إلى مكان واضح. **الكود المصدري الميت نفسه ≈0.2MB عبر ≈90 ملفًا فقط** — أي أن المشكلة الحجمية فيArtifacts لا في الشيفرة.

---

## 5. قابلية التوسع

### 5.1 الحكم

المشروع آمن اليوم كـ **عملية واحدة، فرع واحد، ملف SQLite واحد، صالون واحد ≤10 مستخدمين متزامنين** — وليس أكبر. لكن **المشاكل ليست معمارية**: البنية التي تنهار عادة (pooling، WAL، حدّ معدل، fan-out، قفل الجدولة، N+1، تقسيم الحزمة) **منجزة بشكل ممتاز**. السقف الأول ليس طلب/ثانية — بل **العامل الثاني**.

### 5.2 جدول السقوف

| البُعد | السقف الحالي | الدليل | ما ينكسر أولًا | الإصلاح |
|---|---|---|---|---|
| **العاملون** | README ينصح `--workers 4` بلا Redis | `README_RUN_PROJECT.md:184-189`؛ `main.py:79-82` (المجدول ON افتراضيًا) | 4 مجدولات × 12 مهمة؛ حصة حدّ المعدل ×4؛ realtime مكسور؛ سباق ترحيل رباعي | إما تثبيت `--workers 1`، أو `REDIS_URL` + `SCHEDULER_ENABLED=0` على N−1 — **وتوثيقه في `.env.example`** |
| **حجب حلقة الأحداث** | 10 من 22 handler متزامن تنفّذ DB على الحلقة | `appointments.py:1614,1800,1945`، `barber_queue.py:194`، `employee_documents.py:116`، `imports.py:20,112`، `profile.py:54`، `business_settings.py:1032`، `barbers.py:247` | استعلام بطيء يُجمّد كل الطلبات ونبض WebSocket | تحويلها إلى `def` (threadpool) — لا `run_in_threadpool` في المشروع اليوم |
| **قائمة الفواتير** | فرع offset يحمّل **الكل** ثم يقسّم في Python | `invoices.py:1034-1053` (joinedload ×3 + selectinload) | OOM/بطء عند ~50 ألف فاتورة | توسيع فرع keyset الموجود أصلًا (`:1023-1031`) |
| **حدّ المعدل/قفل الحساب** | Redis؛ وبديل per-process | `limiter.py:61-85,345-357`؛ `account_lockout.py:54-59` | عند N=4: 20 محاولة/60ث بدل 5، والتاريخ يُمحى كل إعادة تشغيل | Redis أو `workers=1` |
| **المجدول** | 12 مهمة، قفل Redis compare-and-delete | `main.py:449-572`؛ `scheduler_lock.py:78-122` | بلا Redis: 4 نسخ من كل مهمة (واتساب مكرر، إغلاق وردية ×4) | `REDIS_URL` أو `SCHEDULER_ENABLED=0` |
| **Fan-out WebSocket** | Redis pub/sub، بديل محلي | `websocket.py:206-229` | كاشير على عامل 2 لا يرى تحديث لوحة POS من عامل 1 | `REDIS_URL` (المنفَّذ أصلًا — يكفي تفعيله) |
| **ذرّية الطلب** | 14 دالة تعمل commit ≥2×؛ `create_public_booking` يعمل **3×** | `booking_public.py:633,661,674` | فشل بين 1 و2 ⇒ حجز مؤكد **وبلا إشعار** للواجهة (أعلى نقطة تعرّض للإنترنت) | معاملة واحدة + الإشعارات داخل نفس الـ commit |
| **نمو الجداول** | `notification_logs`/`user_sessions`/`notifications` بلا تنقية | `models/notification_log.py:11`؛ `models/user_session.py:16-19` | نمو بلا سقف (صف لكل رسالة/دخول) | مهمة تنقية في المجدول (البنية موجودة) |
| **الترحيل** | 164 هجرة، رأس واحد، بلا تصادم | تحليل AST لـ `backend/alembic/versions` | لا شيء اليوم | **نسخة احتياطية قبل `alembic upgrade`** (`migrate_on_startup.py:191-244` لا ينسخ؛ `backend/backups/` فيه 13 نسخة يدوية فقط) |
| **حجم الملفات** | 21 ملف باك >600 سطر، 37 ملف فرونت | `exports.py` **4086** · `pos_shifts.py` 2035 · `invoices.py` 1911 · `appointments.py` 1853 · `payroll.py` 1691 | تعارض دمج + imports من service إلى api | تقسيم `exports.py`؛ قلب الاعتماد `pdf_service` |
| **حدود الطبقات** | 3 استيراد service→api و1 crud→service | `services/payroll_discharge_service.py:329`؛ `services/scheduled_reports.py:125,228`؛ `crud/core_business.py:17` | دورات استيراد | عكس الاعتماد |
| **وصول بيانات الواجهة** | 133 ملف × 500 موضع `api.*` + 189 `queryKey` | لا يوجد Query Key Factory | إبطال يدوي ⇒ لوحات قديمة | مصنع query keys + `invalidateQueries` |
| **الحزمة** | `framer-motion` **استيراد ثابت** في الراوتر المحمّل | `app/router.tsx:18` | حزمة `motion` تصل لشاشة الدخول | تحميل كسول |
| **تبعيات ميتة** | `@fullcalendar/*` معلنة و**صفر استيرادات** | `frontend/package.json` | وزن install/lock فقط | إزالة |

### 5.3 أكبر 8 بنود توسّع (بترتيب الأثر/الجهد)

1. **اجعل النشر متعدد العوامل آمنًا أو امنعه** (M) — `README` ينصح 4 عوامل بلا Redis. **اختبار قبول:** اختبار يفتح التطبيق بـ `REDIS_URL` غير مضبوط و`SCHEDULER_ENABLED=0` ويتأكد أن المجدول معطّل؛ + اختبار توثيق يقرأ `.env.example` ويؤكد وجود المتغيرين.
2. **أصلح فرع offset في `GET /invoices`** (S) — **اختبار قبول:** عدّاد SELECT ثابت (≤5) عند 50 و5000 فاتورة.
3. **وظيفة تنقية لـ `notification_logs` + `user_sessions` + `notifications`** (M) — **اختبار قبول:** زرع 100 صف منتهٍ وتشغيل المهمة ⇒ 0 متبقٍ مع بقاء غير المنتهي.
4. **اقتلع نمط `async def` + SQL متزامن** (M) — قاعدة lint: لا `async def` يحتوي `db.` — **اختبار قبول:** lint + اختبارات السلوك دون تغيير.
5. **اجعل `create_public_booking` معاملة واحدة** (S) — **اختبار قبول:** حقن فشل في إنشاء الإشعار ⇒ لا موعد محفوظ.
6. **سدّ فجوة تسلسل SQLite (CAS + `BEGIN IMMEDIATE`)** (M) — 4 مواقع `.with_for_update()` صامتة بلا أثر على SQLite (`invoice_number_service.py:82`, `appointments/templates.py:73`, `booking_public.py:531,587`, `pos_shifts.py:1878`) — **اختبار قبول:** سحبتان متزامنتان لا تمرّان معًا في فحص السحب.
7. **قسّم `exports.py` (4086 سطر)** (L) — `scheduled_reports.py` يستورد منه ⇒ صار على المسار الحرج. **اختبار قبول:** اختبارات التصدير تمرّ دون تغيير + فحص ساكن «لا service يستورد من api».
8. **مصنع query keys + ترحيل 500 موضع** (L) — **اختبار قبول:** `queryKey: [` خارج المصنع = 0 + اختبار أن mutation يُبطل لوحة.

---

## 6. ديون i18n / RTL / a11n (مقاسة)

### 6.1 i18n — لا مفاتيح ناقصة إطلاقًا

| المقياس | القيمة |
|---|---|
| ملفات اللغة | 24 (12 نطاقًا × ar/en) |
| مفاتيح ar / en | **6,638 / 6,638** |
| مفاتيح ناقصة في en | **0** |
| مفاتيح ناقصة في ar | **0** |
| نطاقات غير متطابقة | **0 من 12** |
| حمولة الترجمة الخام | ar 517KB + en 408KB = **903KB** (`owner.json` وحده 646KB = 70%) |
| استدعاءات `t(` | 7,793 |

> ⇒ **تصحيح مهم:** ادعاء «الإنجليزية جزئية» في التدقيق القديم كان مبنيًا على استنتاج غير محقّق. التوازن ar↔en **كامل**؛ الدين المتبقي = **نصوص مثبَّتة داخل الكود**.

**نصوص عربية مثبَّتة تتجاوز i18next:** **1,159 سطرًا في 108 ملفات** (تنخفض من 1,711؛ تحسّنت من 1:3.7 إلى 1:6.7 مقابل 7,793 استدعاء `t(`).
الأعلى: `app/route-registry.tsx` **151** (عناوين القوائم وفئات الصلاحيات — SYS-099) · `features/hr/utils/constants.ts` 89 · `features/settings/addressSuggestions.ts` 54 · `features/expenses/constants.ts` 52 · `lib/site/content.ts` 52 · `lib/domain/workingHours.ts` 40 · `lib/money/expenseCategories.ts` 38 · `pages/barber/BarberEarnings.tsx` **36** (أسماء وسائل الدفع — SYS-091) · `features/cashbox/utils/cashboxHelpers.ts` 31.
**نصوص المكوّنات المشتركة (SYS-092):** `components/shared/AsyncState.tsx:34,79,82` و`components/shared/EmptyState.tsx:95` — قيم افتراضية عربية داخل مكوّن مشترك.

### 6.2 RTL — الأداة نفسها مضلِّلة

| المقياس | القيمة |
|---|---|
| ما يعلنه `frontend/scripts/audit-rtl.mjs` | 599 صنف في 375 ملفًا |
| **إيجابيات كاذبة** (`border-line` و`border-raised`… تُطابَق مع `border-l`/`border-r`) | **524** |
| **الصنفات الفيزيائية الحقيقية** | **75** (62 منها في كود الإنتاج عبر 42 ملفًا) |
| حارس RTL: قائمة المراقَب | `ml- mr- pl- pr border-l border-r scroll-*` — **`left-`/`right-` غائبة** رغم أن تعليق `:88` يقول إنها مراقَبة |
| خط الأساس المعلن | 145 | 
| العدد الفعلي المراقَب | **16** ⇒ **هامش 129 ⇒ الحارس لا يستطيع أن يفشل** |
| `left-*`/`right-*` غير مراقَب | **61 في 31 ملفًا** (`PermissionsModal` 6، `Login.tsx` 6، `BarberColumn` 5، `cashier/schedule/DayBoard` 5) |
| `dir="ltr"` | 429 موضعًا — **أغلبها صحيح ومقصود** (أرقام/مبالغ/كود). المشكلة الوحيدة: درج الموبايل `router.tsx:331` مثبّت على الحافة اليمنى (SYS-093) |

**الأعلى في القائمة:** `components/ui/sheet.tsx` · `features/schedule/components/DayBoard/SlotDropZone.tsx` · `pages/common/Login.tsx` (SYS-095) · `components/ui/dialog.tsx` (SYS-094) · `components/ui/time-picker.tsx` · `features/bookings/components/BookingCardFull.tsx` · `components/ui/select.tsx` + `dropdown-menu.tsx` (SYS-088).

### 6.3 a11y — الأدوات موجودة، والباب نصف ميت

- **9 ملفات a11y**: 8 specs Playwright+axe في `frontend/src/test/a11y/e2e/` (login, pos, appointments, owner-dashboard, payroll, financial, narrow-viewport, extra-pages) + وحدة Vitest `src/test/a11y/pos.test.tsx` + `jest-axe` في `features/customers/__tests__/`.
- **الباب E2E لا يعمل**: `vitest.config.ts:24` يستثني `src/test/a11y/e2e/**`،/workflow الكامل في `frontend/.github/workflows/accessibility.yml` — **مسار لا يقرؤه GitHub**. النتيجة: **8 مواصفات axe موثوقة لم تُنفَّذ ولا مرة**.
- **التغطية**: 8 صفحات من ≈74؛ غير مغطاة: العملاء، الفواتير، الصندوق، التسوية، المصروفات، الحضور، المخزون، HR، الحلاق، كل الأرشيف، الإعدادات، وكل صفحات الموقع العام.
- **snapshot بصري واحد** فقط: `financial-a11y.spec.ts-snapshots/…win32.png` (win32 فقط).
- أدوات موجودة غير مربوطة: `audit:rtl`, `codemod:rtl:check`, `check:tokens`, `playwright:visual`.

---

## 7. ديون التوثيق (تسليم‑وجهة)

### 7.1 `README_RUN_PROJECT.md` — 20 من 22 عبارة صحيحة

| العبارة | الحكم | الصحيح | الدليل |
|---|---|---|---|
| §7 «نفّذ `build-windows.bat`» | **خطأ** | `frontend/build-portable.ps1` / `rebuild.ps1` + `backend/backend.spec` | 0 نتائج بحث |
| §2 `cd Backend` | **خطأ** | `cd backend` | يكسر على Linux/macOS بينما §6 يستهدف `/opt/salon/backend` |
| §2 متغيرات `REDIS_URL` / `TOTP_ENFORCEMENT_ENABLED` / `SALON_DATA_DIR` | **ناقصة من `.env.example`** | أضِفها | `config.py:138,78`؛ `paths.py:20,84,140,152` |
| §5 ترتيب مسار البيانات (6 خطوات) | **مطابق** مع تحفّظين | الخطوة 4 فرع داخل 3؛ الخطوة 6 عمليًا غير قابلة للوصول (`parents[4]` لا يرمي) | `paths.py:20-72` |
| باقي العبارات (المنافذ، متغيرات البيئة، `/health`، 5173/3000، gunicorn، troubleshooting) | **صحيحة** | — | مطابقة للكود |

### 7.2 مفقود تمامًا

| الملف | الأثر |
|---|---|
| **`README.md` (جذر)** | **لا يوجد مدخل للمشروع إطلاقًا** — `README_RUN_PROJECT.md` دليل تشغيل لا README. أعلى ملف ناقص أثرًا. |
| **`LICENSE`** | لا يوجد ترخيص — شروط نشر غير معرّفة، ويمنع أي استلام مؤسسي. |
| **`CHANGELOG.md`** | لا سرد إصدارات؛ سجل التدقيق (34 دفعة) هو البديل لكنه غير متتبَّع وبمعرّفات داخلية. **دفعة 15 مفقودة من تسلسل 1..35.** |
| `CONTRIBUTING.md` | منخفض الأثر (عمل فردي) لكن 24 commit و3 workflows و34 دفعة غير قابلة للاكتشاف. |
| **توثيق API** | `backend/app/main.py:126-128`: في الإنتاج `docs_url=None`, `redoc_url=None`, **`openapi_url=None`** ⇒ الـ API **غير موثّق إطلاقًا** في الإنتاج رغم 491 مسارًا، ولا يوجد أي مكان يذكر أن `/docs` موجود. |
| **وثائق مخطط القاعدة** | 74 موديل / ~76 جدول / 164 هجرة بلا ER أو مرجع. |
| **Runbook النشر** | `docs/deployment/production.md` = **50 سطرًا / 1,983 بايت**. دقيق، لكنه ينقصه: نسخ احتياطي قبل الترحيل (SYS-034 مفتوح!), الاسترجاع، قائمة provisioning لـ `.env`، إعداد Nginx (موجود في README §6 ⇒ تعارض ملكية بين الوثيقتين)، systemd، وسم الإصدار، وإصدار Electron. |

---

## 8. خريطة مجموعة التدقيق

| العنصر | الغلاف | متتبَّع؟ | دقيق؟ | الإجراء |
|---|---|---|---|---|
| `MASTER_PROJECT_AUDIT.md` (65.5KB) | 126 مُعرّفًا، المشروع كله، 2026-12-15 | **لا** | لقطة قديمة (5 من 8 P1 ما زالت مفتوحة) | **احتفظ** + عمود حالة بتاريخ |
| `AUDIT_V3.1/` (91 ملف, 1.23MB) | 34 دفعة تنفيذ + 44 تقرير وكيل + 7 تدقيقات صفحة + مراجعة معمارية | **لا** | سجل الإصلاح بعد التدقيق الرئيسي | **احتفظ + `git add`** |
| `AUDIT_V3.1_HR_INVENTORY/` (68 ملف, 4.97MB) | HR + مخزون + 6 تدقيقاتDomains | **لا** | مختلط | **احتفظ (أرشفة)**؛ نُقّي الـ binaries |
| `AUDIT_V3.1_BARBER/` + `AUDIT_V3.1_MANAGER_SETTINGS/` (30 ملف) | أسطح الحلاق والإعدادات | **لا** | مختلط | **احتفظ (أرشفة)** |
| `PAGE_AUDITS/` (18 ملف) | 18 تدقيق صفحة | **لا** | 7 منها **نسخ مختصرة** من نسخ `AUDIT_V3.1` | **احذف الـ 7 المكرّرة** واترك مؤشرًا سطرًا واحدًا |
| `.audit-shots/` (76 ملف, 10.0MB) | 24 PNG + 5 سكربتات + JSON أدلة | **لا** | **قديم** (2026-12-14/15) | أرشفة ثم احذف PNGs |
| `.impeccable/` (78 ملف, 6.3MB) | critiques تصميم | **6 من 78** | مختلط | احفظ الـ 6 `.md`؛ احذف PNGs (~6MB) |
| `.review/` (223 ملف, 31.2MB) | لقطات تدقيق الصندوق | **211 متتبَّع رغم التجاهل** | قديم | **`git rm -r --cached`** + أرشفة |
| `docs/reports/` (100 ملف, 11.1MB في HEAD) | 40 تقرير عربي + أدلة + لقطات | **متتبَّع → محذوف في الشجرة** | مُستبدَل بـ `AUDIT_V3.1*` | **احسم بقرار صريح + `docs/audit-index.md`** |
| `PROJECT_DISCOVERY.md` ×4 | نظرة عامة | لا | **قديم** (Vite 5 ≠ Vite 8) | أرشفة |
| `FINANCE_PAGES_AUDIT_SUMMARY.md` | 9 صفحات مالية | لا | **قديم** (أرقام أسطر لا تزال) | أرشفة/تحديث |
| `AUDIT_REPORT_2026-12-15.md`, `CONSOLIDATED_AUDIT_SUMMARY.md` | نطاقات أضيق | لا | مُستبدَل بالتدقيق الرئيسي | أرشفة |
| `DESIGN_AUDIT.md` | **قالب فارغ 15.9KB** | لا | — | **احذف** |
| `audit-report.html` | تصيير HTML ثابت | لا | قديم | **احذف** |
| `DESIGN.md`, `PRODUCT.md`, `PRODUCTION_DESIGN_SYSTEM.md`, `design-system/MASTER.md` | وثائق المنتج والتصميم | **نعم** | حديثة | **احتفظ** |

---

## 9. تفعيل مهارات المشروع (`.opencode/skills` → MCode)

### الوضع الحالي (متحقَّق)

- **30 مهارة** في `.opencode/skills/` (486 ملف متتبَّع)، بصيغة `SKILL.md` **متوافقة حرفيًا** مع صيغة MCode (`name` + `description` في الـ front-matter).
- **لا يوجد** `AGENTS.md` ولا `CLAUDE.md` ولا `opencode.json` في أي مكان بالمستودع ⇒ لا شيء يوجّه الـ agent إلى هذه المهارات.
- في MCode: المهارات المشتركة في `C:\Users\Ahmed\.minimax\skills\` (**المجلد غير موجود**)، ومجلدات لكل Agent في `C:\Users\Ahmed\.minimax\agents\<agent>\skills\` (**موجودة وفارغة**)، والمدمجة في `.builtin-skills`.
- ⇒ **المهارات غير فعّالة اليوم**: لا تُحمَّل تلقائيًا ولا تظهر في `available_skills`.

### خطة التفعيل (طبقتان)

**الطبقة 1 — في المستودع (تبقى مع الكود، تخدم أي Agent):**
1. `AGENTS.md` في الجذر: تعريف المنتج والبنية؛ أوامر البوابات؛ **قاعدة البيانات الخارجية** (`backend/app/core/paths.py` هو المرجع لا README)؛ **قاعدة المسار المالي الواحد**؛ قواعد RTL/i18n؛ و**قائمة المهارات الإلزامية**.
2. ربط `design-system/salon-management-pro/MASTER.md` كمرجع إلزامي (هو أصلًا مرجع `ui-ux-pro-max`).
3. `AGENTS.md` متتبَّع في Git (ليس في `.gitignore`).

**الطبقة 2 — في بيئة MCode (تفعيل فعلي):**
- `New-Item -ItemType Junction -Path "C:\Users\Ahmed\.minimax\skills" -Target "…\Salon-Management-Pro\.opencode\skills"` ⇒ مصدر واحد للحقيقة، وأي تعديل في المستودع يسري فورًا على كل الـ Agents.
- بديل احتياطي: نسخ 30 مهارة (~10MB) — لكن عندها يصبح التحديث اليدوي مسؤوليتك.
- تحقّق بعد التفعيل: ظهور المهارات في `<available_skills>` + نجاح `skill` في التحميل.

### المهارات المستخدمة في هذه العملية (إثبات التفعيل)

| المهارة | الاستخدام |
|---|---|
| `dispatching-parallel-agents` | تفويض 4 وكلاء تدقيق بنطاقات مستقلة في استدعاء واحد متوازٍ |
| `writing-plans` | بنية التقرير + الدفعات بصيغة «مهمة/ملفات/خطوات/معيار قبول» |
| `verification-before-completion` | كل بند يحمل دليله؛ ما لم يُتحقَّق منه مُعلَّم صراحةً |
| `systematic-debugging` | عند تأكيد SYS-039/025/085: البحث في السبب لا في العرض |
| `using-git-worktrees` | (مقترح) عزل كل دفعة في worktree منفصل بدل العمل على الشجرة المتسخة |

---

## 10. دفعات التنفيذ المقترحة (بانتظار موافقتك)

| الدفعة | المحتوى | معيار القبول | الجهد |
|---|---|---|---|
| **D0 — تجميد الحالة** | commit/stash في الأشجار الثلاث؛ فرع `release/1.0.0` من `origin/main`؛ دمج `financial-rules-r4` و`pr3-ci-gates`؛ `git gc` | `git status` نظيف + خريطة فروع موثّقة | S |
| **D1 — إصلاح مسار الإصدار** | `npm run build` + خطوة PyInstaller داخل `electron-release.yml` (أو استدعاء `npm run electron:pack`)؛ سكربت بناء واحد `tools/release/build-release.ps1` يبني: frontend → backend.exe → electron-builder → **فحص الحزمة** (وجود `index.html`, `backend.exe`, غياب `.env`)؛ تصحيح README §7 و`cd Backend` | حزمة تُبنى من runner نظيف وتشغّل الـ backend داخل Electron | M |
| **D2 — التنظيف** | حذف §4.1 (§4.4 للتفصيل: 30 ملف فرونت + 16 وحدة باك + 7 سكربتات مؤرشَّفة)؛ `git rm -r --cached .review`؛ أرشفة §4.2 إلى `docs/audit/2026-12/`؛ `git add` لأدلة التدقيق؛ `.gitignore` لـ `*.tsbuildinfo` و`test_*.db*`؛ **تنفيذ root `npm install` بعد حذف `chrome-launcher`/`lighthouse` لإعادة القفل** | لا ملفات متتبَّعة غير مستخدمة؛ `git ls-files` نظيف؛ `npm ci` في الجذر ينجح | S |
| **D3 — التوثيق والرؤية** | `README.md` جذر؛ `LICENSE`؛ `CHANGELOG.md` (من دفعات التنفيذ)؛ `docs/audit-index.md`؛ توسيع `docs/deployment/production.md` (نسخ/استرجاع/rollback/provisioning/Nginx/Electron)؛ تصحيح README_RUN_PROJECT | كل أمر في README يعمل كما هو مكتوب | M |
| **D4 — بوابات ما قبل الإنتاج** | تثبيت الـ 6 تبعيات ranged؛ إضافة `REDIS_URL`/`SCHEDULER_ENABLED`/`TOTP_ENFORCEMENT_ENABLED`/`SALON_DATA_DIR` إلى `.env.example`؛ نسخ احتياطي قبل `alembic upgrade`؛ حدّ أدنى للتغطية؛ نقل a11y-E2E إلى workflow الجذري؛ إصلاح `audit-rtl.mjs` وخفض خط الأساس إلى 16 | كل البوابات خضراء على runner نظيف | M |
| **D5 — P1 المتبقية** | SYS-113 (داخل D1) · SYS-039 (escape) · SYS-085 (token واحد) · SYS-025 (CAS + `BEGIN IMMEDIATE`) · SYS-001 (مسار ترسيل واحد: VAT + عمولة + حد خصم) · SYS-054 (10 handlers) · SYS-041 (المفتاح المضمّن فقط) | اختبار جديد لكل إصلاح + بوابات CI خضراء | L |
| **D6 — قابلية التوسع** | Query Key Factory · `create_public_booking` معاملة واحدة · فرع offset في الفواتير · تنظيف الجداول · تقسيم `exports.py` · توثيق النشر متعدد العوامل | قياس: زمن استجابة التقارير + تغطية + عدّاد SELECT | L |

**قاعدة التنفيذ:** كل دفعة = commit واحد (أو اثنان) + `verification-before-completion` قبل إعلان النجاح + مراجعة مستقلة (`requesting-code-review`) قبل الدمج. **لا دفعة تُغلق بتقرير فقط.**

---

## 11. القرارات المطلوبة منك

> ✅ **القرارات المتخذة (2026-12-27):**
> 1. **نطاق التسليم: نسخة Windows (Electron) — الإصلاح الكامل** ⇒ دفعة D1 تُبني على هذا الأساس: بناء الواجهة + `backend.exe` + فحص الحزمة + provisioning الأسرار عند أول تشغيل.
> 2. **التوثيق: أرشفة + فهرس + تتبّع في Git** ⇒ `docs/audit/2026-12/<area>/` + `docs/audit-index.md` يربط كل تقرير قديم بخلفه، مع `git add` لمجموعة التدقيق.
> 3. **طريقة التنفيذ: وكلاء مستقلون لكل دفعة (subagent-driven)** ⇒ كل دفعة تُنفَّذ بعامل جديد، ثم مراجعة مستقلة قبل الدفعة التالية.
> **بقي معلّقًا (يُحسم أثناء التنفيذ):** نوع الترخيص، تدوير `SECRET_KEY` (مرتبط بـ B6)، توثيق API في الإنتاج، مصير `mktoken.py`/`probe.py`، وقرار VAT في المسودات (الأساس).

| # | القرار | لماذا يغيّر التنفيذ |
|---|---|---|
| 1 | **هل التسليم يشمل نسخة Windows (Electron) أم Web فقط** على Nginx؟ | D1 تختلف جذريًا: لو Web فقط، تُلغى Electron من النطاق فورًا وتُختصر الخطط. |
| 2 | **مصير الـ 100 تقرير العربي المحذوف** (استرجاع / أرشفة / تلخيص) **وهل نُتتبّع أدلة التدقيق البديلة في Git؟** | يحدد D2/D3؛ بدون التتبّع يصبح الـ commit حذفًا بلا بديل. |
| 3 | **ترخيص المشروع** (MIT / proprietary / none) | لا يوجد `LICENSE` — يمنع التسليم لأي جهة. |
| 4 | **هل تدوير `SECRET_KEY` مطلوب قبل التسليم؟** (`scripts/rotate_secret_key.py` موجود) | يفرض إعادة إعداد أجهزة الصالون. |
| 5 | **طريقة التنفيذ**: وكلاء مستقلون لكل مهمة (subagent-driven) أم تنفيذ مباشر في هذه الجلسة؟ | يحدد من يكتب ومن يراجع. |
| 6 | **`mktoken.py` / `probe.py` / `stub_env.py`**: حذف نهائي أم نقل إلى `tools/dev/`؟ | أداة إصدار توكنات لا مكان لها في مستودع مُسلَّم. |
| 7 | **`root package.json` (Lighthouse)**: حذف أم تحويله إلى أداة قياس أداء داخل `tools/audit/`؟ | 132.9MB + أداة مفيدة. |
| 8 | **هل توثيق API متاح في الإنتاج؟** (`/docs` معطّل الآن) | قرار: واجهة عامة أم توثيق داخلي فقط. |
| 9 | **هل `main` يجب أن تتقدّم 170 commit** أم نطلق من الفرع الحالي بعد الدمج؟ | يحدد D0 بالكامل. |
| 10 | **هل مسودة الفاتورة يجب أن تُحتسب بـ VAT وعمولة الحلاق مثل البيع المباشر؟** (`invoices.py:1939-1940` يقول صراحةً «drafts carry no VAT layer») | **قرار قاعدة عمل لا تقني**: توحيد المسار (SYS-001/SYS-002) يضيف VAT إلى كل مسودة إن كان القرار «نعم». لا يجوز توحيد الكود قبل حسم القاعدة. |

---

## 12. بروتوكول التحقق (ما يثبت أن كل دفعة نجحت)

| الطبقة | الأمر | معيار النجاح |
|---|---|---|
| الباك | `backend\.venv\Scripts\python.exe -m pytest -q` | 0 فشل |
| الباك/Postgres | `pytest tests/test_postgres_migration_chain.py tests/test_postgres_concurrency.py tests/test_index_usage_at_scale.py -q` | 0 فشل على Postgres حقيقي |
| الـ drift | `alembic check` | `No new upgrade operations detected` |
| الفرونت | `npm run lint` • `npm run typecheck` • `npm run test:run` | 0 خطأ / 0 فشل |
| التوكنز | `npm run check:tokens` • `npm run prune:css:check` | نظيف |
| البناء | `npm run build` (frontend + public-site) | ينجح |
| E2E | `npx playwright test --config=playwright.smoke.config.ts` | أخضر |
| a11y | `npm run test:a11y -- --run` + `npx playwright test --config=playwright.a11y.config.ts` (بعد نقله للجذري) | أخضر |
| RTL | `npm run audit:rtl` + `npm run codemod:rtl:check` | خط الأساس 16 ومربوط في CI |
| التقارير | `python backend/scripts/reports_sandbox.py up` ثم Playwright على `:5174` (باك `:18001`) | الأرقام تطابق seed الحتمي |
| الأسرار | `python backend/scripts/scan_secrets.py` + Bandit + Gitleaks | نظيف |
| الحزمة | بناء الإصدار + فحص الحزمة (وجود `index.html`، `backend.exe`، غياب `.env`) | ينجح |
| الصلاحيات | `python backend/scripts/audit_authorization.py` | نظيف |

> قاعدة: **لا يُكتب «تم» إلا بمخرجات فحص حقيقية.** الاختبارات الخضراء وحدها لا تُثبت أن المسارات تعمل — في هذا المستودع تحديدًا، 342 اختبارًا أخضر كانت تخفي عيوبًا في navigation-include وCSV-column وdisposed-stream.

---

## 13. نتائج الموجة 1 والاختبارات الكاملة (2026-12-28)

> **الحالة المرجعية لهذه النتائج:** `chore/freeze-2026-12-27` @ `cf6449e0` + تغييرات الموجة 1 + عمل جلستك المتزامنة (Cashbox/Payroll/FinancialReports/Core business). كل رقم هنا ناتج عن تشغيل فعلي في هذه الجلسة.

### 13.1 الاختبارات الكاملة

| المجموعة | الأمر | النتيجة | الزمن |
|---|---|---|---|
| **الباك (كامل)** | `backend\.venv\Scripts\python.exe -m pytest -q` | **1732 نجحت · 32 مُتخطّاة · 0 فاشلة** (217 ملف اختبار) — **شُغِّل أربع مرات**: قبل الموجة (715s) · بعد `config.py` (1081s) · بعد النسخ الاحتياطي (28:26) · **الشجرة النهائية (800s)** | 715s→800s |
| **الواجهة (كامل)** | `npx vitest run --pool=threads --maxWorkers=2` | **184 ملفًا · 1422 اختبارًا · كلها خضراء** (الموجة 3 قبل إصلاح المراجعة) · ثم **إعادة التشغيل على الشجرة النهائية** بعد إصلاح المراجعة | 802s |
| **الباك (بعد `hide_input_in_errors`)** | `-k "config or settings or secret or env or weak or placeholder or migration or startup"` | **134 نجحت · 17 مُتخطّاة · 0 فاشلة** (شاملة كل اختبارات الإعدادات والهجرات والإقلاع) | 227s |
| **الواجهة (كامل)** | `npx vitest run --pool=threads --maxWorkers=2` | **182 ملفًا · 1374 اختبارًا · كلها خضراء · 0 فاشلة** (المرة الأولى، قبل الموجة 2) | 534s (8:54) |
| **الواجهة (كامل، بعد الموجة 2)** | نفس الأمر | **182 ملفًا · 1401 اختبارًا · كلها خضراء · 0 فاشلة** (الزيادة من اختبارات جلستك المتوازية + اختبار XSS الجديد) | 393s (6:33) |
| **التحقق من الأنواع** | `npx tsc --noEmit --incremental false` | **0 أخطاء** | — |
| **فحص الأسرار** | `python scripts/scan_secrets.py` | **نظيف (exit 0)** — كان **38 إنذارًا كاذبًا** ⇒ حمر قبل الإصلاح. ومع تشديد الاستثناءات: **10/10** في فحص الاستكشاف (سر حقيقي ⇒ يُبلَّغ · بصمة مُعلَنة ⇒ تُعفى) | ~5s |
| **ESLint** | `npm run lint` | **0 أخطاء في ملفات الموجة** · 17 تحذيرًا قديمًا · **2 أخطاء في ملف غير ours** | — |
| **اختبارات a11y** | `npm run test:a11y -- --run` | **17/17 ناجحة** ⇒ بوابة a11y خضراء وليست حصارًا دائمًا | — |

> ⚠️ **العجلتان الحمراوان المتبقيتان — خارج نطاق الموجة:**
> `frontend/src/test/expensesData.test.tsx:6,8` — استيرادان غير مستخدمين (`i18n`, `api`) في ملف أنشأته **جلستك المتزامنة** بعد بداية العمل. الإصلاح سطران في ملفك، و**لم ألمسه** لأنه ملف قيد الكتابة الآن. ⇒ **بوابة `frontend-lint` تبقى حمراء حتى يُحذف الاستيرادان أو يُستخدمان.**
> كما أن `scan_secrets.py` كان يبلّغ عن `backend/.env` (ملفك المحلي، وهو **مفروض** أن يحوي `SECRET_KEY` حقيقيًا) ⇒ القاعدة الجديدة: **الماسح يفحص ما يستطيع Git committingه فقط** (`git ls-files --cached --others --exclude-standard`)، والملفات المُتجاهَلة بـ Git لا يمكن أن تتسرب بالخطأ.

### 13.2 ما أنجزته الموجة 1

| # | البند | الحالة | الدليل |
|---|---|---|---|
| **B4** | فشل ESLint (4 أخطاء) ⇒ كان يحجب كل PR | **مُغلق** | `useHideSalaries.ts`: قارئ العميل عبر `useContext(QueryClientContext)` + `useQuery(options, client)` صريح، وقراءة الدور داخل دالة **بالحرف الكبير** (`AuthViewerRole`) لأن القاعدة ترفض hook داخل `try`. `InvoicesDialogs.tsx`: استيراد ميت حُذف بعد إثبات أنه لم يُستخدم قط (`git log -S`) وأن قيمته معروضة أصلًا عبر `returnCheck.returnable` |
| **B1** | التطبيق المُحزَّم لا يقلع الـ backend (لا `SECRET_KEY`) | **مُغلق** | `frontend/electron-first-run-secrets.cjs` (جديد): يُولّد سرًا بـ `crypto.randomBytes` **مرة واحدة**، يحفظه في `<external>/Data/secrets.json` (خارج الحزمة — لا يُدوَّر أبدًا، وإلا خرج كل مستخدم من جلسته)، ويحقنه في بيئة الـ backend. عند فشل الـ provisioning: **رفض تشغيل الخادم + حوار خطأ عربي واضح** بدل انتظار 45 ثانية صامت |
| **B9** | مقارنة الإصدارات نصية ⇒ `1.10.0` أقدم من `1.9.0` | **مُغلق** | `isNewerVersion()` بمقارنة رقمية + رفض الإصدارات المشوّهة ⇒ «لا تحديث» |
| **B7** | `.env.example` يسلّم أسرارًا **تمرّ** من فحص الإنتاج | **مُغلق** | `config.py`: 4 قيم تجريبية تُحجب **بالاسم** (لا بالطول) — القيم القديمة تُحجب أيضًا لأن نسخها منتشرة. `ValidationError` مُثبَت عند البناء من الملف التجريبي |
| **B5** | استثناء `^backend/tests/` من فحص الأسرار + تعليق CI خاطئ | **مُغلق** | `.gitleaks.toml`: من شجرة الاختبارات كاملة ⇒ **20 مسارًا محددًا** (مشتقة بإعادة إنتاج قواعد gitleaks 8.30.1 على **كل تاريخ** `backend/tests` ⇒ 0 نتائج متبقية). التعليق الخاطئ في `ci.yml` صُحِّح |
| **B6** | JWT إداري حقيقي في تاريخ Git | **موثَّق** (التدوير قرارك) | `docs/security/secret-rotation.md`: خطوة صريحة في مسار الإصدار + الأمر. **لم يُدوَّر أي سر الآن** |
| **فجوة التوثيق** | 26 متغير بيئة غير موثّق | **مُغلق** | `.env.example` أُعيدت كتابتها: **77 متغيرًا** (48 حقل `Settings` + 29 من `os.getenv`) بنوعها وقيمتها الافتراضية ومعناها — **مُتحقَّق آليًا** (لا اسم ولا واحد ناقص). أُنشئ `backend/.env.production.example` |
| **CI hardening** | بلا `permissions`/`concurrency`/`timeout` | **مُغلق** | `ci.yml`: `permissions: contents: read` على مستوى الـ workflow · `concurrency` بإلغاء المتقادم · `timeout-minutes` على **كل الوظائف التسع** · **`needs:` يربط a11y ببوابة الإصدار** (لأن `needs:` لا يعبر ملفات workflows) |
| **الماسح** | 38 إنذارًا كاذبًا تُبقي البوابة حمراء | **مُغلق** | قاعدة «بصمة مُعلَنة» (سياقية ومجاورة، لا استثناء مسار): `sha256:`/مفتاح `sha256`/ملف checksums + `bytes.fromhex` = بيانات ثنائية + **تخطّي ما يتجاهله Git**. **مثبت**: سر حقيقي تحت اسم `API_TOKEN` أو `"token"` **لا يزال يُبلَّغ** |

### 13.3 خطأ حقيقي كان مخفيًا خلف خطأ lint

الـ `try/catch` في `useHideSalaries` لم يكن مشكلة أسلوب: عندما كان `useAuth()` **يرمي**، كانت النتيجة **تخطّي `useQuery()`** ⇒ ذلك العرض يسجّل عدد hooks أقل من العرض التالي ⇒ React يهدم الشجرة بـ *"Rendered fewer hooks than expected"* بمجرد ظهور مزوّد. الفحص كشفه، والإصلاحاه أرخيا أي احتمال لتخطّي hook.

### 13.4 مسار الإصدار (D1) — والعيب P0 الذي لم يره أحد

عامل مسار الإصدار أنتج: `tools/release/build-release.ps1` (ثلاث مراحل: بناء → تجميد بـ PyInstaller → حزم + فحوص) · `tools/release/assert-package.ps1` (10 فحوص مسمّاة) · `tools/release/README.md` · `backend/requirements-build.txt` (PyInstaller مثبّت) · تحديث `electron-release.yml` (Python 3.14 مع **فحص** مطابقة رقم النسخة · بناء قبل الحزم · فحوص بعده · أرشيف التحديث صار يحمل `app/` **و** `backend/`) · `frontend/package.json` (سكربتات `release:*` + إضافة `electron-first-run-secrets.cjs` إلى قائمة `files` + استبعادات `keys/` و`backups/` و`runtime_data/`).

**العيب P0 الذي التقطته المراجعة اليدوية:** أرشيف التحديث الجديد يضع `app/` و`backend/` في جذره، لكن `applyUpdate` كان ينسخ **الشجرة كاملة** فوق `resources/app` ⇒ النتيجة `resources/app/app/...` (تطبيق متداخل درجة) و`resources/app/backend/...` (الـ backend في المكان الخطأ بدل `resources/backend`). الإصلاح: `applyUpdate` صار يفرّق بين التخطيط الجديد (`app/` → `resources/app`، `backend/` → `resources/backend`) والتخطيط القديم (الحمولة في الجذر) فيقبله. **لولا هذا لكان كل تحديث مثبَّت يكسر التطبيق** — وأشهر من ذلك: هو نفس خلل «الحزمة بلا واجهة» الذي وُجد أصلًا.

**مُتحقَّق منه:**
| الفحص | النتيجة |
|---|---|
| مُحلِّل PowerShell على السكربتين | بلا أخطاء صياغة |
| YAML على الـ workflowين | صالحان · `electron-release.yml` وظيفة واحدة بـ `timeout-minutes: 45` · `ci.yml` 9 وظائف كلها بـ timeout |
| `node --check electron-main.cjs` | exit 0 |
| سكربت الفحوص على حزمة وهمية **سليمة** | 10/10 PASS · exit 0 |
| سكربت الفحوص على حزمة وهمية **معطوبة** (بلا وحدة الأسرار، بلا `backend.exe`، بلا alembic، ومع `.env`) | A3,A4,A5,A6,A7,A8 FAIL بالأسماء المتوقعة · exit 1 |
| **لم يُبنَ أي حزمة فعلًا** | PyInstaller غير مثبَّت هنا، وelectron-builder لم يُنفَّذ (يُنزّل Electron)، والـ workflow لم يُشغَّل على GitHub ⇒ المسار **مُتحقَّق بنيويًا لا طرفًا-لطرف** |

### 13.5 مراجعة المسارات: هل تتحقّق فحوص الحزمة على ما يبحث عنه الكود فعلًا؟

> فحوص الحزمة (A1–A9) لا معنى لها إن كانت تبحث في غير المكان الذي يقرؤه التطبيق. هذا جدول مطابقة ثلاثي بين **ما يبحث عنه `electron-main.cjs`** و**ما يقرؤه `electron-builder`** و**ما تتحقق منه `assert-package.ps1`**:

| المورد | ما يبحث/يقرأه الكود | ما ينتجه البناء | ما يتحقق منه `assert-package.ps1` | متطابق |
|---|---|---|---|---|
| واجهة المستخدم | `resolveIndexHtml` ⇒ `resources/app/dist/index.html` (المرشح الرابع) | `files: ["dist/**/*"]` ⇒ `resources/app/dist/**` | A1 `resources/app/dist/index.html` + A1.1 غير فارغ | ✔ |
| الصدفة | `require('./electron-main-secrets…')` من `__dirname` | `files` ⇒ `resources/app/electron-main.cjs` | A2 | ✔ |
| وحدة الأسرار | `require('./electron-first-run-secrets.cjs')` | `files` (أُضيف) ⇒ `resources/app/…` | A3 | ✔ |
| مفتاح التوقيع | `path.join(resourcesPath,'app','update-public-key.pem')` | `files` ⇒ نفسه | A8 (أُضيف في هذه المراجعة) | ✔ |
| الـ backend | `backendExeCandidates()[0]` ⇒ `resources/backend/dist/backend.exe` | `extraResources: ../backend` ⇒ `resources/backend/dist/**` | A4 + A4.1 (>1MB) | ✔ |
| migrations | الـ backend يعمل بـ `cwd = dirname(exe)` = `resources/backend/dist` | `build-release.ps1` ينسخ `alembic.ini` و`alembic/` إلى `backend/dist/` | A5 `alembic.ini` + A6 `alembic/env.py` | ✔ |
| الأسرار | `extraResources` يستبعد `**/.env` | لا `.env` في الحزمة | A7 (لا `.env` في أي مكان) | ✔ |

**نتيجة المطابقة: 7/7.** وهذا هو الفحص الذي كان سيكشف أن `assert-package.ps1` و`electron-main.cjs` يتكلمان عن ملفين مختلفين لو كانت أحداهما مكتوبة قبل الأخرى.

### 13.6 نتيجة المراجعة: العيب P0 وكل ما تغيّر بسببه

| # | العيب | الخطورة | الأثر | المعالجة |
|---|---|---|---|---|
| 1 | أرشيف التحديث الجديد يضع `app/` و`backend/` في جذره، و`applyUpdate` كان ينسخ الشجرة كاملة فوق `resources/app` | **P0** | **كل تحديث مثبَّت يكسر التطبيق**: `resources/app/app/...` (تطبيق متداخل درجة) و`resources/app/backend/...` بدل `resources/backend` | `applyUpdate` صار يفرّق: `app/`→`resources/app`، `backend/`→`resources/backend`، ويقبل التخطيط القديم (الحمولة في الجذر) لأن أرشيفًا قديمًا ما زال على جهاز صالون |
| 2 | `assert-package.ps1` لم تتحقق من وجود `update-public-key.pem` | P1 | حزمة بلا مفتاح ⇒ تُثبَّت بنجاح ثم **لا يمكن تحديثها أبدًا** (`Update signature verification is not configured`) | أُضيف الفحص A8 |
| 3 | `electron-main.cjs` كان يقرأ مفتاح التحقق من مجلد التحديثات القابل للكتابة قبل المضمّن (SYS-041) | P1 | حزمة معدَّلة تجلب مفتاحها | **مؤجَّل** — إصلاحه تغيير في نموذج الثقة، قرارك |
| 4 | بوابة الأسرار في CI كانت **حمراء** بـ 38 إيجابية كاذبة | P1 | بوابة تُطفأ | أُصلحت (قاعدة البصمة المُعلَنة + تخطّي ما يتجاهله Git) — والماسح اليوم نظيف |

**ما لم تغيّره الموجة (مقصود):** `SECRET_KEY` توليدي-لمرة-واحدة ولا يُدوَّر · فرع `security/postgres-hardening` خلف 8 commits و`main` خلف 170 لم يُدمج · لم تُبنَ أي حزمة فعلًا · لم يُشغَّل أي workflow على GitHub.

### 13.7 المراجعة المستقلة (وكيل منفصل، 9 متطلبات R1–R9)

**المنهجية:** وكيل مراجعة مستقل قرا الـ commits الستة وقيّمها على 9 متطلبات acceptance صريحة، مع تنفيذ فحوص فعلية (12 حالة استكشافية للماسح، محاكاة المُحدِّث على ملف تنفيذي **يعمل**، صياغة YAML وPowerShell، `Settings(_env_file=...)`، `vitest`، `npm run test:a11y`). النتيجة التي أعلنها: **FAIL** — لأن R3 لم يتحقق.

| المتطلب | الحكم | الدليل |
|---|---|---|
| R1 الحزمة تحوي واجهة + backend بلا `.env` | **MET** | فحوص A1–A8 على حزمة وهمية سليمة ⇒ 10/10 PASS exit 0؛ ومعطوبة ⇒ A1,A3,A4,A5,A6,A7,A8 FAIL exit 1 |
| R2 الإقلاع بأسرار ثابتة لا تُسجَّل | **MET** (تحفّظان) | `electron-main.cjs:404,424,432` يحقن المتغيّرين آخرًا؛ فرع التطوير `:434-440` بلا `secretEnv` ⇒ لا يزال يستعمل `backend/.env`؛ السجل يكتب **المسار** لا القيمة |
| **R3 المُحدِّث يتعامل مع التخطيط الجديد** | **NOT MET (P0)** | **مُصلَح الآن** — كان ينسخ الـ backend فوق `backend.exe` **العامل** ⇒ EBUSY |
| R4 مقارنة الإصدارات رقمية | **MET** | 1.10.0 > 1.9.0 ✓ · مساوٍ/أقدم ⇒ لا تحديث ✓ · مشوّه ⇒ لا رمي |
| R5 ملفات المثال مرفوضة | **MET** | `Settings(_env_file='.env.example')` ⇒ ValidationError على `SECRET_KEY` **و** `FIRST_SUPERUSER_PASSWORD`؛ و`config.py` لم يتغيّر سوى القاعدة الجديدة |
| R6 الماسح يرصد سرًا حقيقيًا | **MET** (3 ثغرات) | **مُصلَحة الآن** — 10/10 في فحص الاستكشاف بعد الإصلاح |
| R7 YAML صالح + timeout لكل وظيفة + a11y يحجب الإصدار | **MET** (ثغرة واحدة) | **مُصلَحة الآن** — `accessibility.yml` كان بلا timeout؛ و`npm run test:a11y -- --run` ⇒ 17/17 ناجح ⇒ البوابة خضراء وليست حصارًا دائمًا |
| R8 سلوك الـ hook محفوظ | **MET** | eslint exit 0 · 32/32 اختبار · `AuthContext.tsx:406-412` يستهلك `useContext` **قبل** الرمي ⇒ عدّاد الـ hooks لا ينكسر |
| R9 سكربت البناء يبني ثم يتجمّد ثم يحزم ثم يفحص | **MET** (بنيويًا) | `backend.spec` onefile ⇒ `backend/dist/backend.exe` صحيح · PyInstaller 6.22.3 موجود في بيئة 3.14.3 · عقد رمز الخروج مُتحقَّق (exit 1) |

**العيب P0 كما التقطه المراجع (بإعادة إنتاج فعلية):**
```
[1] app payload copied over resources/app
applyUpdate: FAILED -> EBUSY: resource busy or locked,
  copyfile '...extract-1.2.0\backend\dist\backend.exe' -> '...resources\backend\dist\backend.exe'
AFTER: resources/app/dist/index.html = NEW-UI   <-- NEW
       resources/backend/dist/backend.exe = old <-- OLD
extracted tree left on disk : true | update zip still pending : true
```
**الإصلاح (commit `814910cf`):** `stopBackendAndWait()` يقتل الـ backend **وينتظر خروجها فعليًا** (سقف 10 ثوانٍ)، والنسخ صار **للـ backend أولًا** ثم للواجهة — فإذا فشل نسخ الـ backend تبقى الواجهة القديمة والتثبيت **متّسق** بدل أن يكون نصف مُطبَّق ولا يُصلحه أي تشغيل لاحق. ومسار الفشل صار ينظّف الشجرة المستخرجة (مئات الميغابايت كانت تبقى على قرص الصالون) ويخبر المالك صراحةً أن التثبيت لم يكتمل.

**إثبات فرضية الإصلاح (قياس مباشر، لا افتراض):** حُفظ ملف تنفيذي مستقل وبدأ يعمل، ثم حُاول استبداله:
```
while running: copy FAILED -> EBUSY
  => the running exe is locked: true
right after kill() returned (no wait): copy SUCCEEDED
after waiting for the close event:  copy SUCCEEDED
```
⇒ القفل **موجود فعلًا**، وReleaseه يحدث عند **خروج العملية** لا عند رجوع `kill()` — أي أن `kill()` وحده **سباق**، والانتظار على حدث `close` هو ما يجعل النسخ حتميًا. هذا ما يفعله `stopBackendAndWait()` الآن.

**بقية العيوب المُبلَّغة (ومصيرها):**

| # | الوصف | الدرجة | المصير |
|---|---|---|---|
| P1-1 | مسار الفشل لا ينظّف ولا يتراجع | P1 | **مُصلَح** (`814910cf`) |
| P2-1 | مسار ملف السر قد يتغيّر بين إطلاقين ⇒ تدوير | P2 | **مؤجَّل** — نادر (يتطلب ظهور مجلد `Data` بجانب الـ exe)، وقراره تغيير في نموذج الثقة |
| P2-2 | pydantic يطبع كلمة مرور المالك في نص الخطأ | P2 | **مُصلَح** (`fb1e5613`): `hide_input_in_errors=True` — القيم مخفية والأسماء باقية |
| P2-3 | استثناءات البصمة كانت أوسع منlooصفها | P2 | **مُصلَح** (`945f57ec`): صارRecognition بالصف لا بالملف/بـ"يحتوي"، وكل بصمة على السطر تُفحص على حدة ⇒ 10/10 |
| P2-4 | `accessibility.yml` بلا timeout | P2 | **مُصلَح** (`f3213613`) |
| P2-5 | A5/A6 كانا يفترضان ما لا يقرأه الـ backend المُجمَّد | P2 | **مُصلَح** (`3d3798db`): وُصفت حدودهما بدقة، وأُضيف **A9** الذي يثبت أن `backend.exe` حزمة PyInstaller (تضم الـ migrations داخلها) |
| P2-6 | فقد وحدة الأسرار يوقف المُحدِّث بصمت | P2 | **مُصلَح** (`814910cf`): الحزمة بلا الوحدة الآن **تخرج** بدل أن تعمل بنصف 기능 |
| P3 | ملفات قديمة لا تُحذف بعد التحديث · المفتاح بنص صريح · `secrets.json` المعطوب يُستبدل بصمت | P3 | **موثَّق، غير مُنفَّذ** — قرارات تصميم لا عيوب |



---


### 13.8 اكتشاف إضافي: اختبار يفشل كل ليلة بين 22:00 و24:00

التشغيل الأخير للمجموعة الكاملة (22:37 بتوقيت الصالون) أظهر فشلًا واحدًا:
```
tests/test_onboarding_summary.py::test_owner_gets_contract_shape
assert row["hire_date"] == salon_now().date().isoformat()
AssertionError: assert '2026-12-29' == '2026-12-28'
```
المجموعة كانت خضراء عند 21:40 في المساء نفسه ⇒ **الاختبار يعتمد على ساعة الحائط**.

**السبب:** العمود `employees.hire_date` يخزّن **UTC naïf** (اصطلاح المستودع، مطبَّق في كل مستهلك عبر `utc_to_salon_naive`)، لكن الـ fixture كان يكتب ختمًا **محليًا**:
`hire_date=salon_now() - timedelta(days=days_ago)` ⇒ عند 22:37 يصبح الختم 22:37 "UTC"، أي أن يوم الصالون له يصبح 00:37 من الغد ⇒ لوحة «التوظيفات الحديثة» كانت **تُظهر توظيفًا حصل اليوم على أنه غدًا**.

**لم يلتقطه CI أبدًا:** CI يعمل بتوقيت UTC ⇒ نافذة الفشل (ساعتان قبل منتصف الليل بتوقيت الصالون) لا تفتح في CI إطلاقًا ⇒ كل تشغيل كان أخضر.

**المنتج سليم:** الواجهة ترسل **تاريخًا** (`"2024-01-01"`) ⇒ منتصف ليل ⇒ نفس يوم الصالون. الاختبار هو الذي كان خاطئًا — والأخ في `test_barber_earnings_export.py:97-108` يكتبها بالطريقة الصحيحة أصلًا (`salon_to_utc_naive`).

**الإصلاح (`d674848b`):** الـ fixture يكتب بـ `salon_to_utc_naive()` — طريقة المستودع نفسه — والسبب موثّق في تعليق. ⇒ `pytest tests/test_onboarding_summary.py` ⇒ **8/8 ناجحة** عند 22:37 (الساعة التي كانت تفشل فيها).

**الدرس:** اختبار لا يفشل إلا في نافذة ساعتين من اليوم هو اختبار لا يستطيع CI أن يلتقطه أبدًا. الـ fixture يكتب ما تكتبه كود الإنتاج، أو يصبح التأكيد قياسًا لساعة الحائط.

### 13.9 الموجة 2 — إصلاحا P1 المتبقيان + تفعيل المهارات + التنظيف

| # | البند | النتيجة | الدليل |
|---|---|---|---|
| **SYS-039 (XSS)** | طباعة الحجوزات تحقن أسماء العميل/الحلاق/الخدمة خامًا في `document.write` | **مُغلق** (`e13d4bfd`) | كل قيمة ديناميكية تمرّ بـ `escapeHtml` المشترك (`lib/print/a4.ts:35`) — 14 موضعًا. **ضبط سلبي**: أُعيد الترميز فقط فاشل الاختبار وظهرت الحمولة خامًا ⇒ الاختبار يلتقط العيب فعلًا. 3/3 ناجحة · lint 0 · typecheck 0 |
| **SYS-085 (تباين)** | نص أسود على `#4f52e3` في الثيم الداكن = 3.65:1 | **مُغلق** (`bb16d635`) | token واحد: `--action-primary-content: #ffffff` في الكتلة الداكنة فقط ⇒ **5.76:1** (الفاتح 6.29:1). **بوابة جديدة** في `statusSurfaceContrast.test.tsx` تقرأ `tokens.css` من القرص، تحلّ سلسلة `var()`، وتحسب نسبة WCAG ⇒ **الـ P1 لم يعد يستطيع العودة** |
| **تفعيل المهارات** | 30 مهارة في `.opencode/skills` بلا أي ما يوجّه إليها | **مُنجَز** (`a467dbb1`) | `AGENTS.md` في الجذر (276 سطرًا، **58 استشهاد file:line آليًا متحقَّقًا، 0 أخطاء**) + **junction** على `C:\Users\Ahmed\.minimax\skills` ⇒ نفس **File ID** عبر المسارين (مصدر واحد للحقيقة، لا نسخة ثانية) |
| **D2 تنظيف** | 7 ملفات ميتة متتبَّعة + 58 قاعدة اختبار (56.9MB) | **مُنجَز** (`71e7749c`) | `mktoken.py` (أداة إصدار توكنات!) · `probe.py` · `backend/package.json`+lock (era Prisma) · `_oprep_keys.txt` · ملفا `tsbuildinfo` · **4202 سطر محذوف** |

**⚠️ أخطاء جديدة كشفتها الموجة 2 (مفتوحة، ليست مُصلَحة):**

| # | الخطورة | البند | الدليل |
|---|---|---|---|
| XSS من نفس الصنف في **3 وحدات طباعة أخرى** | **P1** | `lib/export/customerPDF.ts` (اسم العميل، الهاتف، اسم الحلاق، اسم الخدمة، اسم الصالون — خام) · `lib/export/utils.ts` (`exportToPDF`: العنوان، رؤوس الأعمدة، الخلايا — بلا أي تهريب، **ولا مستدعٍ تحت `src/`** ⇒ يبدو ميتًا) · `lib/print/receipt.ts` (`invoiceNo`، أول حرف من اسم المحل، `logoUrl` و`qrDataUrl` داخل `src="..."`) | ملف:سطر لكل موضع |
| **ستة أزواج لونية أخرى في الثيم الداكن تحت AA** | P1 | hover للزر الأساسي **2.98:1** · active **1.99:1** · زر الخطر **3.67:1** · hover الخطر **2.69:1** · `--content-on-accent` على accent **3.46:1** (يُستهلك في `features/bookings/**` و`features/expenses/**`) · tertiary على canvas **4.14:1** | `tokens.css:341,345,378,379,385,386` |
| **البوابة الجديدة تقيس الـ accent الافتراضي فقط** | P2 | مع violet 4.23:1 · cyan 2.77:1 · emerald 2.54:1 · gold 2.42:1 ⇒ الأبيض **يفشل** في كل الأطر بدل indigo | `tokens.css:173,188,203,218` |
| **أداة RTL ما زالت تُبالغ** | P2 | 610 utility في 386 ملفًا؛آلية الإيجابيات الكاذبة: `border-l` يطابق `border-line/10` و`border-r` يطابق `border-red-200`، وهي تفحص ملفاتها التجريبية أيضًا | `frontend/scripts/audit-rtl.mjs` |
| **إعادة اختبار الباك أثناء التنظيف** | — | `test_<pid>.db` هو **قاعدة الاختبار الحيّة** (المسماة بـ PID العملية) ⇒ حذفها أثناء تشغيل مجموعة يحذف قاعدة ذلك التشغيل. حدث مرة في هذه الجلسة: فشل `test_phase1_reports_perf` ثم نجح 22/22 بعد إعادة التشغيل | — |

---

### 13.10 تصحيحات التوثيق (الموجة 2) — ما صحّحه كاتب التوثيق بنفسه

كتبت الملفات، ثم **راجعها مقابل المستودع** فوجد في نسخته الأولى أربعة أخطاء — وأصلحها:

| # | ما كان مكتوبًا | الحقيقة |
|---|---|---|
| 1 | «الـ 100 ملف محذوف **من شجرة العمل**» | `git diff --stat -- docs` **فارغ** ⇒ الحذف **مُودَّع** في commit التجميد `cf6449e0`، والمسار القديم يُقرأ عبر `git show cf6449e0^:<path>` |
| 2 | «مجموعة التدقيق **غير متتبَّعة** الآن» | `git ls-files` = **207 ملف** متتبَّعة في ستة مواضع (أضافها commit التجميد) ⇒ كانت غير متتبَّعة وقت كتابة التدقيق، وهي سبب ولادة الفهرس |
| 3 | «35 دفعة تنفيذ» | `IMPLEMENTATION_BATCH_15.md` **غير موجود** ⇒ **34** دفعة، والفجوة موثَّقة في تقرير الجاهزية لا في خارطة الطريق |
| 4 | أعداد متقاربة (206 و44 لقطة) | **207** ملفًا، و**33** لقطة للواجهة (لا 44)، والـ 25 تقريرًا المحذوف كلٌّ منها في **جدول واحد** |

**كما صحّح**: `README.md` (22 فحصًا آليًا: كل إصدار مثبّت، كل منفذ، كل اسم سكربت، كل أمر ⇒ موجود في المصدر) · `CHANGELOG.md` (52 hash مُتحقَّق منها + كل شيء تحت `Unreleased` لأن **لا توجد نسخة مُصدَرة**) · `LICENSE` (نائب صريح لا يمنح أي حق).

**النتيجة العملية:** `docs/audit-index.md` يجيب الآن على سؤال حقيقي: أين ذهبت الـ 100 ملف؟ **24 تقريرًا لها خلف** (و`rollup-equivalence-2026-12-13.md` **بلا خلف مكتوب** — اختباره حيّ ودراسته ضاعت)، و**5 صفحات** (owner/employee-reports · daily-summary · business-settings · security-access · alerts) **بلا تدقيق صفحة اليوم**، و7 ملفات أدلة و68 لقطة بلا بديل ملف-بملف (عدا 12 لقطة HR).

### 13.11 الموجة 3 — XSS المتبقي · التباين · أداة RTL · النسخ الاحتياطي

| # | البند | الحالة | الدليل | commit |
|---|---|---|---|---|
| **SYS-039 (بقية)** | 3 وحدات طباعة تكتب قيمًا خامًا | **مُغلق** | `customerPDF.ts`: **33 استInterpolation** تُهَّرب (منها قيمتان لم يذكرهما Finding: **وقت الموعد** و**حالة الموعد**) · `receipt.ts`: استبدال المساعد المحلي بالمساعد المشترك **بعد إثبات التكافؤ** (3 فروق لا تُبلَغ هنا) · **`export/utils.ts` حُذف** (بلا مستدعٍ — مسح شامل) | `0b5c0f4a` |
| **SYS-085 (بقية)** | 6 أزواج تحت AA + البوابة تقيس accent واحدًا | **مُغلق** | الأزواج الستة: 2.98→**7.90** · 1.99→**9.93** · 3.67→**5.42** · 2.69→**7.39** · 3.46→**5.76** · 4.14→**7.81** · والبوابة صارت تقيس **كل الأطر**: violet 4.70 · cyan 7.18 · emerald 7.84 · gold 8.22 | `ef0f2fcb` |
| **أداة RTL** | 610 utility (524 إيجابية كاذبة) + حارس بلا أساس | **مُغلق** | **66 حالة حقيقية في 31 ملفًا** · **محرّك واحد** يستورده الأداة والحارس ⇒ رقم واحد · خط الأساس 145→**66** (= عدّاد الأداة) · **حارس يستطيع الفشل**: 65⇒فشل، ملف مؤقت⇒67⇒فشل | `70238f3c` |
| **SYS-034** | الترحيل عند الإقلاع بلا نسخ احتياطي | **مُغلق** | **اكتشاف حاسم**: نسخ الملف العادي لقاعدة WAL **يفقد البيانات** (`no such table: t`) ⇒ استُخدمت **واجهة SQLite للنسخ عبر الإنترنت** · الكتابة باسم `.tmp` ثم تسمية · 10 نسخ لكل قاعدة · **الترحيل لا يعمل إذا فشلت النسخة** (fail closed) · **الباك كامل: 1727 ناجح · 32 مُتخطّاة · 0 فاشل (28:26)** | `c2b850f5` |

### 13.12 المراجعة المستقلة للموجة 3: **PARTIAL** ⇒ عيبان P1 في عملي ⇒ أُصلحا

| # | العيب | الدرجة | الأثر | المعالجة |
|---|---|---|---|---|
| **D1** | الإصلاح وقع على **رموز لا يقرأها أحد**: لا عائلة `--action-*` في Tailwind، والزر المُشحون يبقى `bg-danger text-white` (rose-400 ⇒ **2.69:1**) ⇒ والبوابة كانت تُقيس رمزًا ميتًا وتُخبر بالأخضر **بجانب زر مكسور**. ونفس الشكل لزرّي success (1.92:1) وwarning (1.67:1) | **P1** | الأزرار المُشحونة **غير مقروءة في الثيم الداكن** | **مُصلَح** (`999eaf39`): رموز `action-*` لكل من الأزرار الأربعة + عائلة Tailwind + الأزرار ترسم رموزها ⇒ **danger 4.70 · success 5.48 · warning 5.02** في الثيمين. **والبوابة الجديدة تقرأ نصوص `button.tsx` نفسها** ⇒ لا تستطيع إخفاء العيب مجددًا |
| **D2** | `--primary-foreground` صار بالحبر لكل accent ⇒ **غسلات رسم المخزون تختفي** في الثيم الداكن (7.55:1 ⇒ **2.14:1**) لأربعة من خمسة أطر | **P1** | **انحدار مرئي** أدخله إصلاحي | **مُصلَح** (`999eaf39`): حبران منفصلان — سطح accent‑مملوء (per‑accent) وطبقة accent‑داكنة (فاتح دائمًا) |
| D3 | حبر `--action-primary-content` عام ⇒ على درجة 600 يقرأ 1.2–3.8:1 | P2 | فخ كامن | **موثّق** (يُستخدم اليوم على 500/700/800 فقط) |
| D4 | تأكيد بنيوي (`toContain('from "@/lib/print/a4"')`) يمرّ حتى بحذف كل استدعاء `escapeHtml` | P2 | بوابة ضعيفة | **مُصلَح**: حُذف التأكيد البنيوي؛ التغطية السلوكية في ملفَّي الحمولة |
| D5 | لون الشريحة يصل إلى سمة `class=` بلا تهريب | P2 | غير قابل للاستغلال اليوم (`any` + قيم ثابتة) | **مُصلَح**: تهريب |
| D6 | الثيم الفاتح ما زال يفشل لـ cyan/emerald/gold، والبوابة تقيس الثيم الفاتح لـ accent واحد فقط | P2 | انحدار صامت محتمل | **موثّق، غير مُصلَح** (يحتاج حبرًا لكل درجة في السلم الفاتح — قرار تصميم) |
| ملاحظة | PDF يطبع **مفتاح i18n** (`tier.gold`) بدل التسمية | — | عيب سابق | **موثّق** |

**حكم المراجع:** R1/R2/R3/R5/R6/R7 = **MET** · R4 = **PARTIAL** (لأن رموزًا "مُصلَحة" لم يكن لها مستهلك، والعيب الحقيقي باقٍ) ⇒ **الحكم بعد الإصلاح: MET**.

**فتحتان أخريان لم يُصلَحا** (من التقرير، خارج نطاق الموجة): زر الخطر المطبوع كان يتجاوز الرموز (أُصلح الآن) · الثيم الفاتح مع الأطر غير indigo.

---

## 14. حالة بوابة الأسرار الآن (على الشجرة الحالية)

`python scripts/scan_secrets.py` ⇒ **4 إنذارات**، كلها في ملفات أنشأتها **جلسة متوازية** بعد آخر تشغيل للماسح:

```
.opencode/skills/ui-ux-pro-max/scripts/tests/fixtures/relevance-baseline.json:3279
.opencode/skills/ui-ux-pro-max/scripts/tests/fixtures/relevance-baseline.json:3280
.opencode/skills/ui-ux-pro-max/scripts/tests/fixtures/relevance-thresholds.json:5
.opencode/skills/ui-ux-pro-max/scripts/tests/fixtures/relevance-thresholds.json:6
  "oracleFingerprint": "02e7226428c64a995…"
  "runtimeFingerprint": "0d096d52499c2dd84…"
```

**هذا سلوك صحيح للقاعدة بعد تشديدها**: الاستثناء صار للمفتاح **الضبط** (`sha256`، `digest`، `fingerprint`) لا لأي مفتاح **يحتوي** عليه — ولهذا صارت `oracleFingerprint` **غير معفاة**. قبل التشديد كانت ستُعفى (وهو بالضبط ما وجده المراجع المستقل كثغرة: `{"token_digest": …}` كان صامتًا).

**القرار المطلوب من صاحب الملف** (ليس ملفًا لي — لم ألمسه): إمّا بادئة القيم بـ `sha256:`، أو تسمية المفتاح بمفتاح تعترف به القاعدة، أو استثناء موثّق للملف. حتى ذلك الحين، **خطوة «Local secret scan» في CI حمراء**.

---


---

## 15. سجل الـ commits (الموجة 1 كاملة)

| commit | العنوان | ما أغلقه |
|---|---|---|
| `cf6449e0` | chore(freeze): snapshot the in-flight working tree | تجميد 439/120/514 + تتبّع سجل التدقيق |
| `7acf4a45` | fix(hr): stop calling hooks inside try/catch | B4 + خطأ React «Rendered fewer hooks» |
| `94c59fd6` | fix(electron): provision the backend secret on first packaged launch | B1 + B9 |
| `82900d90` | fix(secrets): make the shipped example files unusable as live credentials | B7 + B5 + B6 + 77 متغيرًا موثّقًا |
| `dcb63d3d` | ci: bound every job, scope the token, let a11y block a release | CI hardening |
| `743c4dd5` | fix(tools): stop reporting declared digests and git-ignored files as secrets | البوابة الحمراء ⇒ خضراء |
| `ff7beceb` | fix(release): build the UI and the backend into the desktop package | B2 + B3 + B8 + B10 + 10 فحوص حزمة |
| `2f876ab5` | docs(audit): record the delivery-readiness audit | هذا التقرير |
| `814910cf` | fix(electron): stop the backend before replacing it | **P0** (EBUSY) + P1 + P2-6 |
| `945f57ec` | fix(tools): narrow the digest exemptions to what they claim | P2-3 (3 ثغرات) |
| `fb1e5613` | fix(secrets): keep secret values out of settings validation errors | P2-2 |
| `f3213613` | ci: bound the accessibility job as well | P2-4 |
| `3d3798db` | fix(release): assert what the packaged backend actually reads | P2-5 + فحص A9 |
| `d674848b` | test(hr): write the onboarding hire date the way the column stores it | اختبار يفشل كل ليلة بين 22:00 و24:00 |
| `e13d4bfd` | fix(bookings): escape every dynamic value in the bookings print window | **SYS-039** (XSS) — 14 موضعًا + اختبار يلتقط العيب |
| `bb16d635` | fix(ui): make the dark theme primary action meet WCAG AA | **SYS-085** — 3.65:1 ⇒ 5.76:1 + بوابة token-level |
| `71e7749c` | chore(cleanup): remove the tracked junk and the stray pytest databases | 7 ملفات ميتة + 58 قاعدة (56.9MB) + **4202 سطر** |
| `a467dbb1` | chore(agents): add AGENTS.md and activate the project skills | تفعيل 30 مهارة (junction) + AGENTS.md |
| `99648120` | docs(delivery): README + LICENSE + CHANGELOG + docs/audit-index.md | بوابة التسليم (D3) |
| `999eaf39` | fix(ui): make the shipped buttons pass, and gate what they actually paint | **D1 + D2** من المراجعة المستقلة |
| `380e3d2b` | test(ui): pin the button to the action surface it actually paints | اختبار مقصوص على نصّ الأزرار القديم |
| `fbbb97b1` | test(offline): make the queue vault test independent of the file order | **تسريب حالة عالمي** كان أخفيًا خلف ترتيب التشغيل |

**26 commit** — إصلاح لكل commit. والضبط السالب (إعادة الترميز فقط ⇒ الاختبار يفشل) في إصلاحي XSS والتباين هو ما يثبت أن الاختبار يلتقط العيب لا أنه يمرّ صدفةً.

---

## 16. ما لم يتم التحقق منه

- **زمن التشغيل الحقيقي**: لم يُشغَّل السيرفر، ولم تُفتح قواعد بيانات الإنتاج، ولم تُنفَّذ هجرات، ولم يُقَس أي حمل (لا LCP/INP/CLS ولا requests/sec).
- **سلوك Postgres الحقيقي**: كل ما ورد عن Postgres مصدره الكود وCI؛ لم يُشغَّل خادم Postgres هنا.
- **لم تُبنَ أي حزمة سطح مكتب فعلًا**: PyInstaller غير مثبَّت في هذه البيئة، وelectron-builder لم يُنفَّذ (يُنزّل Electron)، والـ workflow لم يُشغَّل على GitHub ⇒ **مسار الإصدار مُتحقَّق بنيويًا لا طرفًا-لطرف**.-builder build succeeded (5.98MB) — وهذا بناء الواجهة وحدها.
- **المُحدِّث لم يُختبر داخل Electron حقيقي**: العيب P0 أُعيد إنتاجه على ملف تنفيذي **يعمل** (قياس EBUSY مباشر)، لكن التدفّق الكامل (توقيع ⇒ فك ⇒ نسخ ⇒ إعادة تشغيل) غير مُنفَّذ.
- **gitleaks CLI غير مثبَّت**: تضييق الاستثناء مبني على إعادة إنتاج قواعد gitleaks 8.30.1 على كل تاريخ `backend/tests` ⇒ 0 نتائج متبقية — لكن أول تشغيل على CI هو الدليل الحقيقي.
- **لا workflow نُفِّذ على GitHub Actions**: قيم `timeout-minutes` تقديرات لا قياسات.
- **تدقيق التدقيق السابق**: أُعيد التحقق من **8/8 P1** و**30/75 P2** و**3/43 P3** فقط؛ الـ 45 P2 والـ 40 P3 الباقية **غير مفحوصة**.
- **الصفحات**: لم تُفحص الـ 74 صفحة كلها؛ الفحص على العيّنات المذكورة.
- **الصفحات التي تتطلب دخول owner**: لم تُتحقَّق آليًا (المسار البرمجي محجوب) — يلزم تأكيدك من داخل التطبيق.
- **أرقام التقارير**: لم تُقارن بأي seed في هذه الجلسة (يلزم `reports_sandbox.py`).
- **`public-site/`**: فحص خفيف (41 ملف) بلا تدقيق عميق للـ SEO/الأداء/a11y.
- **وكيل `advisor`**: لم يعمل (خطأ مزوّد BYOK: 403) — الاعتماد على المنسق و4 وكلاء تدقيق + وكيل مراجعة مستقل.
- **الـ 70 تغييرًا غير المودَّعة في الشجرة**: كلها من جلسة متوازية (Cashbox/Payroll/FinancialReports/Core business) ولم يُلمس منها شيء.
