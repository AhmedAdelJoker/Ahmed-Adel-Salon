# ARCHITECTURE REVIEW — Salon Management Pro

**التاريخ:** 2026-12-20
**النطاق:** مراجعة معمارية شاملة للمستودع (خادم FastAPI، واجهة React + Vite، غلاف Electron، قاعدة البيانات والترحيلات، الاختبارات وCI، الموقع العام).
**الطبيعة:** READ-ONLY — لم يُعدَّل أي ملف كود أو إعداد أو اختبار، ولم تُشغَّل خوادم ولا اختبارات. كل ملاحظة هنا مبنية على قراءة الكود نفسه لا على تشغيله.
**العلاقة بتقارير الصفحات:** هذا تقرير عرضي مستقل مكمّل لـ `AUDIT_V3.1/PAGE_AUDITS/` و`MODERNIZATION_ROADMAP.md`، ولا يعيد سرد تفاصيل الصفحات السبع؛ الأدلة أدناه من المستودع مباشرة.

---

## 1) الملخص التنفيذي

المشروع **ناضج هيكليًا وأعلى من المتوسط بكثير** في طبقات الأمان وقاعدة البيانات والاختبارات وCI: مصادقة كوكيز httpOnly مع CSRF double-submit، Argon2id مع ترقية تلقائية من bcrypt، denylist لـ JWT + token versioning، TOTP إجباري لأدوار الإدارة، Alembic كمصدر وحيد للمخطط مع بوابة انحراف في CI، اختبارات تزامن على PostgreSQL حقيقي، وقفل موزّع لمهام المجدول. هذه أجزاء مُنفَّذة بعناية موثّقة في تعليقات الكود نفسها، وليست ادعاءات.

في المقابل، أكبر دين معماري ليس في الأمان بل في **حدود الطبقات ومصادر الحقيقة**:

1. **الصلاحيات موزّعة على أربع/خمسة مصادر** لا واحد: تعداد الأدوار، مصفوفة RBAC، بوابات `require_roles`، مراجعات الصفحات لكل مستخدم، وقائمة الأدوار في الواجهة. والدلالات تتباعد فعليًا: الواجهة تسمح بمنح صريح، والخادم لا يمنح أبدًا، ومراجعة الصفحة مطبقة في 33 موضعًا فقط من أصل 499 مسارًا.
2. **طبقة الخدمات لا تحكم الكتابة:** الـ endpoints تحتوي 694 استعلامًا و197 `commit` مقابل 312 و37 في الخدمات. منطق الأعمال المالي موجود جزئيًا داخل الـ routers.
3. **آثار جانبية في GET:** سبعة معالجات GET على الأقل تكتب وتُنفّذ commit (تنظيف نقاط ولاء، إصلاح حالات مواعيد، إنشاء قوائم تهيئة الموظف، زرع تصنيفات).
4. **ملفات ضخمة:** `exports.py` وحده 4086 سطرًا، و`pos_shifts.py` 2035، و`invoices.py` 1837، و`appointments.py` 1807، وأمامها في الواجهة hooks وصفحات بطول 700–1300 سطر.
5. **ازدواج في مسارات التحقق الأمني** داخل `deps_auth.py` (ثلاث نسخ من فك التوكن + فحص jti + جلب المستخدم)، رغم أن نقطة الاختناق الأساسية لفحص نطاق 2FA موجودة ومصممة جيدًا.

**الحكم:** لا حاجة لإعادة كتابة معمارية. المطلوب **توحيد مصدر الحقيقة للصلاحيات**، **إخراج الكتابة من GET**، **تفتيت الـ endpoints المالية الضخمة**، ثم معالجة الدين الهيكلي الأصغر (ملفات ميتة، إعدادات في وقت الاستيراد، ازدواج الواجهة). وهذه كلها مكاسب عالية العائد بتغييرات جراحية.

---

## 2) المنهجية والحدود

**ما قرأته بنفسي (مقتطف):** `backend/app/main.py` كاملًا، `api/v1/api.py`، `core/config.py`، `api/deps.py`، `api/deps_auth.py`، `core/rbac.py`، `core/roles.py`، `core/security.py`، `core/csrf.py`، `core/auth_cookies.py`، `core/limiter.py`، `core/rate_limit.py`، `core/account_lockout.py`، `core/scheduler_lock.py`، `core/upload_security.py`، `core/paths.py`، `db/session.py`، `alembic/env.py`، `services/password_service.py`، `services/session_service.py`، `services/appointments/serialization.py`، `services/websocket.py`، إضافة إلى عينات من الـ endpoints (`appointments.py`، `customers.py`، `business_settings.py`، `financial_rules.py`، `pos_shifts.py`، `barber_clients_api.py`، `employees.py`، `expenses/categories.py`، `admin.py`، `walk_in_queue.py`)، ونماذج `appointment.py` و`service_session.py`.
**الواجهة:** `frontend/src/App.tsx`، `app/router.tsx`، `app/route-registry.tsx` (الرأس + عينات)، `context/AuthContext.tsx`، `context/AppearanceContext.tsx`، `services/api.ts`، `lib/access/roles.ts`، `lib/core/utils.ts`، `styles/tokens.css`، `styles/index.css`، `styles/base.css`، `tailwind.config.js`، `package.json`، `vite.config.ts`، `electron-main.cjs`، و`components/ui/{button,badge,dialog,input,select,label,textarea}.tsx`، وعينات من الاختبارات الحراسة.
**الإعداد والتشغيل:** `.github/workflows/{ci,accessibility}.yml`، `requirements.txt`، `pytest.ini`، `.gitignore`، `.env.example`، `README_RUN_PROJECT.md`، `DESIGN.md`، `PRODUCTION_DESIGN_SYSTEM.md`، `AUDIT_V3.1/PROJECT_DISCOVERY.md`، `AUDIT_V3.1/MODERNIZATION_ROADMAP.md`.

**ما لم أفعله:** لم أشغّل الخادم ولا الاختبارات (مسموح بالقراءة فقط)، لم أقس أداءً حيًا، لم أفتح `backend/.env` (أسرار محلية مستثناة من git)، ولم أستند إلى تاريخ git. كل الأرقام الإجمالية أدناه محسوبة بعدّ نصي/سطري على شجرة الملفات الحالية، والتفاصيل الدقيقة موثقة في ملحق §11.

**حدود الاستدلال:** الاستنتاجات عن السلوك وقت التشغيل (سباقات، تزامن) مبنية على قراءة الشيفرة وعلى ما توثقه تعليقات الكود وCI، ومعلَّمة كـ «مقروء من الكود» لا «مُقاس حيًا».

---

## 3) الخريطة المعمارية العامة

### 3.1 نظرة النظام

```text
┌───────────────────────── frontend (React 18 + Vite 8 + TS) ─────────────────────────┐
│ main.tsx → App.tsx → Providers (QueryClient, Appearance, Auth, Socket, Preferences,   │
│ Salon, UI, Tooltip) → app/router.tsx (BrowserRouter / HashRouter في Electron)         │
│ app/route-registry.tsx = مصدر الحقيقة: 63 مسارًا + metadata + roles + nav + search    │
│ pages (81 ملف TSX) ── features (38 مجلدًا) ── components/ui (21) + shared (31)        │
│ services (18) + hooks (6) + context (6) + i18n (12 namespace / 24 ملف) + styles (5)    │
└───────────────┬──────────────────────────────────────────────────────────────────────┘
                │ axios (cookie + CSRF في الويب / Bearer في file://)
                ▼
┌──────────────────────── backend (FastAPI 0.141.1, Python 3.12) ──────────────────────┐
│ main.py: lifespan (Alembic head + seed + WS subscriber + APScheduler)                 │
│ api/v1/api.py: 499 مُعرِّف مسار عبر 99 وحدة endpoints                                  │
│   endpoints ── services (67) ── crud/core_business ── models (75) ── schemas (50)     │
│   core/ (أمان، RBAC، حدود، إعدادات، مسارات بيانات، قفل، ساعة …)                       │
│ db/session.py (SQLite WAL أو PostgreSQL READ COMMITTED) + alembic (160 ترحيل)         │
└───────────────┬──────────────────────────────────────────────────────────────────────┘
                │ SQLAlchemy 2
                ▼
      SQLite (تطوير / Electron المكتبي)  أو  PostgreSQL (النشر الشبكي)
      البيانات والمرفقات والفواتير خارج مجلد المشروع عبر core/paths.py
```

### 3.2 الباك إند — الطبقات فعليًا

| الطبقة | الحجم | المسؤولية | الواقع المقاس |
|---|---|---|---|
| `api/v1/endpoints/` | 99 ملفًا، 499 مسارًا (272 منها GET) | HTTP، تحقق، استدعاء الخدمات | 694 `db.query(` · 197 `db.commit()` · 685 `HTTPException` |
| `services/` | 67 ملفًا | منطق أعمال، تقارير، دفع، ورديات، حضور، PDF | 312 `db.query(` · 37 `db.commit()` |
| `models/` | 75 ملفًا | SQLAlchemy 2 declarative | — |
| `schemas/` | 50 ملفًا | Pydantic v2 | — |
| `core/` | ~30 ملفًا | أمان، RBAC، إعدادات، حدود معدل، أقفال، ساعة الصالون، مسارات، تسجيل | — |
| `crud/` | ملف واحد `core_business.py` (766 سطرًا) | نواة مالية مشتركة: `create_cash_transaction`, `apply_cashbox_delta`, `get_dashboard_core_summary` … | يستدعى من services **و** endpoints |
| `db/` | 5 ملفات | engine وsessionmaker، seed، ترحيل عند الإقلاع، معرفات | — |
| `utils/` | 4 ملفات | PDF عربي، وسائط، تسميات مصروفات | — |

**ملاحظة على الحدود:** الـ schemas تغطي 50 ملفًا لنماذج 75، و`crud` عمليًا نواة مالية واحدة لا طبقة CRUD كاملة. نمط الاستدعاء السائد: endpoint → model/ORM مباشرة، وservice اختياري. وهذا ليس فوضى كاملة — بل حدود طبقات «اختيارية» غير مفروضة.

### 3.3 الواجهة — الخريطة

| المكوّن | الحجم | المسؤولية |
|---|---|---|
| `app/route-registry.tsx` | 1206 سطرًا، 63 مسارًا | مصدر وحيد للمسارات، الأدوار (`ROLES` في 37-58)، التنقل، مجموعات البحث، quick actions |
| `app/router.tsx` | 415 سطرًا | بناء شجرة المسارات، `RequireAuth`، توجيه 2FA، HashRouter في Electron |
| `pages/` | 81 ملف TSX | صفحات حسب الدور والمجال |
| `features/` | 38 مجلدًا | مكوّنات ومقانط وhooks لكل مجال (pos، approvals، hr، cashbox …) |
| `components/ui/` | 21 ملفًا | بدائيات Radix + cva (Button, Badge, Dialog, Input, Select …) |
| `components/shared/` | 31 ملفًا | مكوّنات أعمال مشتركة (Money, StatusBadge, EmptyState, PageShell …) |
| `context/` | 6 ملفات | Auth, Appearance, Preferences, Salon, Socket, UI |
| `services/` | 18 ملفًا | عملاء API لكل مجال + `api.ts` المركزي |
| `hooks/` | 6 ملفات | hooks عامة |
| `i18n/` | 12 namespace × لغتين | ar/en + اختبار تطابق المفاتيح |
| `styles/` | 5 ملفات | tokens.css (735 سطرًا)، base.css (614)، legacy.css، data-table.css، index.css |

### 3.4 Electron والتشغيل المكتبي

- `frontend/electron-main.cjs` (714 سطرًا) يشغّل الباك إند كعملية فرعية على المنفذ **8000** الثابت (`electron-main.cjs:239,287,293`)، ويستخدم `BrowserWindow` بصلاحيات آمنة: `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, `webSecurity: true` (`:542-556`)، ويمنع التنقل غير المتوقع (`:558-569`)، ويخزّن توكنات `file://` عبر `safeStorage` في العملية الرئيسية (`:645-710`).
- قفل نسخة واحدة عبر `requestSingleInstanceLock` (`:41-51`) يعوّض جزئيًا منفذًا ثابتًا.
- التحديث من مجلد خارجي موقّع: تحقق SHA-256 + توقيع RSA للملف `update-public-key.pem` قبل النسخ (`:371-408`, `:437-461`).
- البيانات في مجلد خارجي `SalonPro_External/Data` (`:53-152`)، متوافق مع `core/paths.py` في الباك إند.

### 3.5 قاعدة البيانات والترحيلات

- المحرك: SQLite افتراضيًا (تطوير + حزمة Electron) أو PostgreSQL عبر `DATABASE_URL` (`backend/app/db/session.py:50-56`؛ `README_RUN_PROJECT.md:40-42`).
- إعدادات مقصودة بعناية: SQLite WAL + `busy_timeout=10000` + `foreign_keys=ON` (`session.py:70-87`)؛ PostgreSQL `READ COMMITTED` و`TimeZone=UTC` لكل اتصال (`session.py:58-65,96-117`)؛ جلسة قراءة متسقة للتقارير (`session.py:138-152`).
- **160 ملف ترحيل** في `backend/alembic/versions/`؛ الترحيل يعمل عند الإقلاع إلى head (`backend/app/main.py:36-41`؛ `db/migrate_on_startup.py`).
- CI يعيد سلسلة الترحيل كاملة على PostgreSQL حقيقي، ويفحص الانحراف (`ci.yml:124-140,376-419`)، ويوثّق أن السلسلة تحتوي DDL خاصًا بـ SQLite بحكم التصميم وأن مخطط PG يُبنى بـ`create_all` ثم يُختم (`ci.yml:75-90`).

### 3.6 الاختبارات وCI

| المخرج | العدد | التغطية |
|---|---|---|
| اختبارات الخادم | 210 ملف `test_*.py` | pytest + httpx، تزامن PostgreSQL، سلاسل الترحيل، صلاحيات |
| اختبارات الواجهة | 188 ملف اختبار | Vitest + Testing Library + axe، بما فيها حراسة التوكنات وRTL وi18n |
| الموقع العام | لا يستخدم Vitest؛ اختباراته عقود `node:test` في `public-site/scripts` | CI يشغّل `test:contracts` |
| CI | 3 ملفات: `ci.yml`, `accessibility.yml`, `electron-release.yml` | 8 وظائف في ci.yml: تدقيق تبعيات، باك إند + PG، فرونت، موقع عام، smoke e2e، SAST/Gitleaks/CodeQL، إقلاع إنتاج |

هذا العمق في CI من أقوى ما رأيته في المشروع.

### 3.7 الموقع العام

`public-site/` تطبيق Vite/React مستقل بتبعياته وتنسيقه الخاص (`public-site/package.json:1-54`؛ ثلاثة ملفات CSS تحت `public-site/src/styles/`)، يُنشر منفصلًا. الواجهة الداخلية لا تشترك معه في مكوّنات، وهذا قرار واعٍ موثّق في `DESIGN.md:537-540`، لكنه يعني **نظامي تصميم** يجب توثيقهما صراحة لا ضمنا.

---

## 4) نقاط القوة (مستندة)

1. **مصادقة كوكيز-أولًا مع CSRF مزدوج وصحيح النطاق:** الكوكيز httpOnly، والـ CSRF قابل للقراءة فقط، و`refresh` محصور في `/api/v1/auth` (`core/auth_cookies.py:33-49,67-116`)؛ الوسيط يتحقق من الـ header للطلبات المغيّرة فقط ويعفى Bearer/تسجيل الدخول (`core/csrf.py:1-28,50-89`). الواجهة تعكس الـ CSRF من الكوكي (`frontend/src/services/api.ts:70-123,200-221`).
2. **نقطة اختناق واحدة لنطاق 2FA:** رفض توكن التسجيل في `authenticate_access_token` يغطي كل المسارات، مع تعليق يشرح لماذا هذا أفضل من فحص لكل endpoint (`api/deps_auth.py:67-84`).
3. **تجزئة كلمات مرور بمعايير OWASP + ترقية بلا reset:** Argon2id مع معاملات مضبوطة، bcrypt للتحقق القديم فقط، و`needs_rehash` + `verify_and_maybe_rehash` (`core/security.py:57-68,188-280`).
4. **إبطال التوكنات:** denylist للـ jti + `token_version` + دوال fail-closed (`core/security.py:433-486`)، وتوكنات موافقة مدير قصيرة العمر ومربوطة بالغرض والطلب (`core/security.py:372-414`).
5. **التحقق من الأسرار عند الإقلاع:** `SECRET_KEY` و`FIRST_SUPERUSER_PASSWORD` لهما validators يرفضان القيم الضعيفة، والإنتاج يرفض سر الاختبار (`core/config.py:217-248`).
6. **أمان الرفع:** تحقق حجم/امتداد/MIME، تطهير اسم الملف، منع الخروج من المجلد (`core/upload_security.py:1-12,44-90`).
7. **المجدول آمن التعدد:** المهام لا تبدأ عند الاستيراد بل في lifespan، وكل مهمة تحت قفل Redis موزّع مع TTL محسوب (`main.py:34-62,85-118,137-162`؛ `core/scheduler_lock.py:1-35`).
8. **WebSocket متعدد النسخ:** نشر متزامن + Redis pub/sub + مسار توصيل واحد موثّق (`services/websocket.py:1-41`).
9. **جلسة قاعدة بيانات مدروسة للمحركين:** WAL/busy_timeout لـ SQLite، وتثبيت UTC وisolation لـ PostgreSQL (`db/session.py:23-152`).
10. **Alembic مصدر المخطط الوحيد + بوابة انحراف:** الترحيل عند الإقلاع إلى head يرمي إن بقي انحراف (`main.py:36-41`)، و`alembic check` في CI (`ci.yml:131-140`)، مع توثيق صريح للدين المقبول في الانعكاس (`alembic/env.py:49-72`).
11. **CI شامل:** pytest + Postgres حقيقي + اختبار تزامن + فحص فهارس على مليون صف + تدقيق صلاحيات router + Bandit/Gitleaks/CodeQL + إقلاع إنتاج يتحقق من إخفاء OpenAPI (`ci.yml:26-140,291-486,491-532,534-601`).
12. **راوتر مركزي واحد في الواجهة:** `route-registry.tsx` يوحّد المسارات والأدوار والتنقل والبحث (`:37-58,275-1010`)، و`router.tsx:380-411` يبني الشجرة منه.
13. **طبقة توكنات تصميم ناضجة مع حراسة آلية:** `tokens.css` (ramps → accent → semantic → depth/density/motion/contrast) و`design-tokens.test.ts` و`rtl-logical-spacing.test.ts`، وتوصيلها بـ Tailwind عبر `@theme` و`@config` (`styles/index.css:1-137`).
14. **الأخطاء والاستمرارية في الواجهة:** RootErrorBoundary خارج كل المزودات (`main.tsx:24-31`)، معالج استثناءات عام في الخادم لا يسرّب الداخل ويعيد رؤوس CORS (`main.py:663-679`).
15. **جودة التوثيق في الكود نفسه:** تعليقات تشرح *لماذا* لا *ماذا* في `limiter.py`، `scheduler_lock.py`، `csrf.py`، `db/session.py`، `deps_auth.py` — نادرة بهذا الاتساق.
16. **الاختبارات والحراس الثقافيون:** 210 + 188 ملف اختبار، اختبارات axe، حراسة RTL، تطابق i18n، وحراسة توكنات التصميم.

---

## 5) المخاطر والديون التقنية (بأدلة)

### 5.1 الصلاحيات والهوية — ARCH-01..04 (High/Medium)

**ARCH-01 (High) — أربعة إلى خمسة مصادر حقيقة للأدوار والصلاحيات.**
- تعداد الأدوار في الخادم: `backend/app/core/roles.py:4-10`.
- مصفوفة صلاحيات منفصلة (PERMISSION_MATRIX) + تسلسل أدوار: `backend/app/core/rbac.py:10-49`.
- بوابات أدوار مكتوبة نصيًا في `require_roles`: `backend/app/api/deps.py:36-72`.
- مراجعات الصفحات لكل مستخدم: `backend/app/api/deps.py:83-99`.
- قائمة الأدوار ومجموعاتها في الواجهة: `frontend/src/app/route-registry.tsx:37-58`، وتطبيع/توجيه الأدوار في `frontend/src/lib/access/roles.ts:3-41`.
- الأثر: تغيير سياسة واحدة يتطلب تعديل 3–5 ملفات؛ والمصفوفة `PERMISSION_MATRIX` شبه ميتة — لا يستخدمها إلا `has_permission` الذي لا يُستدعى من أي endpoint (البحث وجد استخدام `can_access` فقط: `rbac.py:71-72` مستخدم في `users_roles.py:110,154,199…` و`employees.py:71`). أي مصفوفة صلاحيات تُترك دون استخدام هي فخ للأجيال اللاحقة.

**ARCH-02 (High) — دلالات مختلفة بين حارس الواجهة وحارس الخادم.**
- الواجهة: منح صريح يتقدّم على الدور — `permissions[key] === true` يعيد `true` حتى لو الدور غير مسموح (`frontend/src/lib/access/roles.ts:51-66`).
- الخادم: `ensure_page_access` لا يمنح أبدًا، ويرفض فقط `False` الصريح؛ docstring يقول إنها «تطابق» الواجهة بينما النص نفسه يقر بأن True لا يمنح (`backend/app/api/deps.py:83-99`).
- الأثر: مستخدم بـ`permissions["/x"]=true` يرى الواجهة ثم يقابله 403 من الخادم؛ والعكس的危险 أن أي endpoint لا يستدعي `ensure_page_access`.
- وأكثر: الاستدعاء موجود في **33 موضعًا فقط** (بحث `ensure_page_access(` عبر `backend/app`) مقابل 499 مسارًا؛ إذًا مراجعة صفحة لمستخدم لا تُفرض على معظم الـ API.

**ARCH-03 (Medium) — تسمية بوابة لا تطابق نطاقها.**
`require_owner_or_manager = require_roles("admin","owner","manager","accountant")` تشمل المحاسب رغم الاسم (`backend/app/api/deps.py:37`)، ولذلك وُلد حارس يدوي إضافي `ensure_working_hours_editor` يُستدعى من داخل المعالجات لمنع المحاسب من تعديل ساعات العمل (`deps.py:102-113`). كل حارس «يُتذكَّر يدويًا» هو عرضة للنسيان.

**ARCH-04 (Medium) — الوردية النشطة قد تكون لشخص آخر.**
`get_current_active_shift` يرجع وردية المستخدم إن وُجدت، وإلا يرجع **أحدث وردية مفتوحة لأي مستخدم** إذا كان الطالب admin/owner/manager (`deps.py:116-142`). هذا قد يُنسب عمليات إلى وردية زميل دون إشارة صريحة، ويحتاج قرارًا موثقًا أو فحصًا أدق.

### 5.2 الآثار الجانبية في GET — ARCH-05 (High)

HTTP GET المفروض آمن (لا يغيّر الحالة). هنا **7 معالجات GET على الأقل** مكتشفة بمسح بلاكي `@router.get` على كل وحدة endpoints وفحص يدوي لسياق كل نتيجة (استُبعدت false positives من دوال helper بين المسارات):

| # | المعالج | الدليل | ماذا يكتب |
|---|---|---|---|
| 1 | `GET /appointments/ready-for-payment` | `backend/app/api/v1/endpoints/appointments.py:958` → تعديل `row.status="waiting"` ثم `db.commit()` في `:993-996` | إصلاح حالات المواعيد |
| 2 | `GET /customers` | `customers.py:58` → `sweep_expired_points(...)` ثم `db.commit()` في `:121-122` و`:145-146` | انتهاء صلاحية نقاط ولاء |
| 3 | `GET /customers/search` | `customers.py:181` → `:223-224` | نفس الشيء |
| 4 | `GET /customers/{id}` | `customers.py:230` → `:239-240` | نفس الشيء |
| 5 | `GET /clients` (راوتر الحلاق) | `backend/app/api/v1/endpoints/barber_clients_api.py:47` → `:111-112` | نفس الشيء |
| 6 | `GET /employees/{id}/onboarding` | `employees.py:599-611` | إنشاء checklist عند أول قراءة |
| 7 | `GET /expenses/categories` | `backend/app/api/v1/endpoints/expenses/categories.py:18-24` | زرع كتالوج التصنيفات |

- **الأثر:** كتابة تتخفى وراء قراءة — تُعاد تلقائيًا عند retry، تتزامن بشكل غير متوقع، تُكسر في الكاش البروكسي إن أُضيف، ولا يمكن منح صلاحية قراءة بلا صلاحية كتابة ضمنيًا. بعضها (الولاء) مقصود لتجنب مهمة مجدولة، لكن المبدأ يجب أن يكون قرارًا موثقًا وليس استثناءً متكررًا.
- **التوصية:** تحويل هذه الآثار إلى مهام مجدولة أو `POST /.../repair` صريحة، أو على الأقل وسمها وتجميعها في خدمة واحدة مع قفل، لا تكرارها في كل قائمة.

### 5.3 الطبقات والملفات الضخمة — ARCH-06..07 (High/Medium)

**ARCH-06 (High) — طبقة الخدمات ليست بوابة الكتابة.**
القياسات أعلاه (§3.2) تُظهر أن الـ endpoints تكتب أكثر من الخدمات. أمثلة نوعية:
- `appointments.py` يستورد مباشرة PDF، عداد الفواتير، المخزون، الولاء، خدمة POS، سياسة مالية، موافقات مدير (`appointments.py:19-108`)، أي أن endpoint واحدًا ينسّق دورة مالية كاملة.
- `create_cash_transaction` (النواة المالية) يُستورد في endpoints مباشرة، مثل `invoices.py:66`، `pos_shifts.py:292`، `payroll.py:1557`، `salary_advances.py:101`، `expenses/shared.py:80`، إضافة إلى الخدمات. المال يُكتب من أماكن كثيرة عبر دالة مشتركة، وهذا أفضل من تكرار النص لكنه يعني أن مسؤولية المعاملة مبعثرة.
- `HTTPException` يُرفع في الـ endpoints 685 مرة، أي أن معالجة الأخطاء التجارية تعيش في طبقة HTTP لا في الخدمات.

**ARCH-07 (Medium) — كتل مسؤولية متضخمة.**

| الملف | الأسطر | الدلالة |
|---|---|---|
| `backend/app/api/v1/endpoints/exports.py` | 4086 | كل صادرات Excel/CSV/PDF/print للخادم في وحدة واحدة |
| `backend/app/api/v1/endpoints/pos_shifts.py` | 2035 | ورديات + تسوية + تقارير يومية + تصدير |
| `backend/app/api/v1/endpoints/invoices.py` | 1837 | فواتير + PDF + أرشيف + مسودات |
| `backend/app/api/v1/endpoints/appointments.py` | 1807 | مواعيد + فواتير + PDF + مخزون + ولاء |
| `backend/app/api/v1/endpoints/payroll.py` | 1691 | رواتب + تقارير + قفل فترات |
| `backend/app/api/v1/endpoints/reports.py` | 1313 | كل التقارير |
| `backend/app/api/v1/endpoints/business_settings.py` | 1017 | إعدادات + وسائط + نشر |
| `frontend/src/pages/owner/WorkingHoursPanel.tsx` | 1307 | صفحة واحدة |
| `frontend/src/pages/owner/PayrollArchive.tsx` | 1303 | صفحة واحدة |
| `frontend/src/features/settings/tabs/shop/ShopTab.tsx` | 1300 | تبويب |
| `frontend/src/features/settings/hooks/useShopSettingsForm.ts` | 979 | hook |
| `frontend/src/features/pos/hooks/usePOSLogic.ts` | 885 | hook |
| `frontend/src/features/invoice-archive/hooks/useInvoiceArchive.ts` | 883 | hook |
| `frontend/src/hooks/useAppointments.ts` | 628 | hook عام |

الملاحظة ليست أن الطول بحد ذاته عيب (الملف الطويل قد يكون نطاقًا متماسكًا)، بل أن هذه الملفات تجمع نطاقات متعددة قابلة للفصل، وتعيق الاختبار والمراجعة والاستيراد.

### 5.4 الأمان — ARCH-08..11 (Medium/Low)

**ARCH-08 (Medium) — منطق تحقق التوكن مكرر ثلاث مرات داخل ملف واحد.**
`authenticate_access_token` (`deps_auth.py:51-94`)، `get_current_enrollment_user` (`:139-171`)، و`get_current_user_or_enrolling` (`:174-209`) تكرر: `decode_token(expected_type="access")` + فحص `jti` في denylist + جلب المستخدم + فحص `is_active` (الأخير يكررها جزئيًا أيضًا `get_current_active_user:128-136`). أي إصلاح أمني في هذا التسلسل يجب أن يُنسخ يدويًا ثلاث مرات.

**ARCH-09 (Medium) — إعدادات إنتاج غير متحفظة افتراضيًا.**
- CSP الافتراضي يحتوي أصول تطوير `http://localhost:8000` و`ws:` و`http://localhost:5173`، ويُستخدم كما هو في الإنتاج (`core/config.py:161-183`؛ `main.py:740`). التعليق نفسه يبرر وجودها للتطوير فقط، لكن لا يوجد تفريع إنتاجي يزيلها.
- CORS الافتراضي في config يشمل `:3000` (`config.py:74-79`) رغم تعليق `main.py:623-627` الذي يقول «no :3000»، و`main.py:628-632` يضيفه فعليًا عند غياب override.
- `.env.example` نفسه يضع `BACKEND_CORS_ORIGINS=http://localhost:5173,http://localhost:3000` (`.env.example:15`).
- هذه ليست ثغرة حرجة (الأصل محلي)، لكنها تخالف مبدأ least privilege وتجعل «الإنتاج» يبدو كبيئة تطوير.

**ARCH-10 (Medium) — بوابات الأدوار مبعثرة في الـ endpoints.**
685 رفعًا لـ`HTTPException` في الـ endpoints يعني أن قرارات الأذونات والأخطاء موزعة على 99 وحدة. مع ARCH-01/02 يصبح الحكم على «هل هذا المسار محمي؟» مهمة تدقيق آلية (وهي موجودة فعلًا: `scripts/audit_authorization.py` في CI `ci.yml:372-374`) بدل أن يكون خاصية بنيوية.

**ARCH-11 (Low) — بقايا أسرار/إعدادات.**
- لا أسرار مضمّنة وجدتها في `backend/app`؛ البحث الوحيد عن كلمات مرور كان قائمة الحظر في `config.py:238`.
- `backend/.env` موجود محليًا ومستثنى من git مع نسخ `.bak` (`backend/.env`, `backend/.env.bak-20261209185425`؛ `.gitignore:1-2`) — لم أقرأ محتواه.
- `SECRET_KEY` و`FIRST_SUPERUSER_PASSWORD` إلزامية بلا defaults (`config.py:24-26,86`)، وهذا جيد.
- لكن بعض knobs تتجاوز `Settings` عبر `os.getenv` مباشرة: `main.py:79,120,192`، `db/session.py:43-46,103-108`، `core/paths.py:21,84,96,140,151` — يضعف مركزية الإعداد.

### 5.5 الاعتماد الدائري appointments ↔ service_sessions — ARCH-12 (Medium)

المطلوب التحقق منه: «الاعتماد الدائري appointments/service_sessions إن وُجد». النتيجة:

- **على مستوى استيراد Python: لا يوجد اعتماد دائري.** `services/session_service.py` يستورد نماذج فقط (`session_service.py:1-15`)، و`endpoints/sessions.py` يستورد الخدمة والنموذج (`sessions.py:7,15-17`)، و`endpoints/appointments.py` لا يستورد `sessions` (قائمة استيراداته في `:1-108` لا تحتويها).
- **على مستوى مخطط قاعدة البيانات: يوجد اعتماد تبادلي فعلي.**
  - `appointments.session_id → service_sessions.id` مع مفتاح أجنبي مسمّى (`backend/app/models/appointment.py:154-161`، والعلاقة موثّقة في `:190-194`).
  - `service_sessions.appointment_id → appointments.id` (`backend/app/models/service_session.py:28`، والعلاقة `:43`).
- **الأثر:** دورتان FK بين الجدولين. SQLite يتسامح عبر تأجيل الفحص إلى commit، أما PostgreSQL فيرفض الدورات عند `CREATE TABLE`؛ وCI يعرف هذا صراحة ويخصص خطوة للتحقق من أن المخطط يُبنى على PostgreSQL (`ci.yml:83-86`). أي ترتيب إنشاء/حذف للجداول أو بيانات seed يجب أن يحترم هذا. الأفضل معماريًا: إبقاء اتجاه واحد (session → appointment) وحذف `appointments.session_id` أو تحويله إلى علاقة مشتقة.

### 5.6 قاعدة البيانات والترحيلات — ARCH-13 (Medium)

- **160 ترحيلًا** بسلسلة طويلة، وكثير منها `batch_alter_table` لأجل SQLite (مثل `alembic/versions/1e1822cb168f_init_clean.py:29-387`، `0de75d6f3a31_unify_barber_to_employee.py:22-34`). CI يوثّق أن السلسلة تحتوي DDL خاصًا بـ SQLite بحكم التصميم (`ci.yml:75-90`).
- **دين مقبول ومعلن:** انعكاس SQLite لا يمثل بعض القيود، فـ`alembic/env.py:49-72` يفلتر FK drift صراحة ويقول إن «التكامل مفروض في طبقة الخدمة + PRAGMA foreign_keys». هذا قرار هندسي صريح لا خطأ خفي، لكنه يعني أن سلامة المراجع لا تعتمد على قاعدة البيانات وحدها.
- المخطط للإنتاج (Postgres) يُبنى بـ`create_all` ثم يُختم بدل تشغيل السلسلة (`ci.yml:77-90`) — تفصيل يجب أن يعرفه كل من يضيف ترحيلًا.

### 5.7 الواجهة الأمامية — ARCH-14..15 (Medium)

**ARCH-14 (Medium) — طبقة الخدمة تُتجاوز غالبًا.**
- 179 ملفًا يستورد `api` من `@/services/api` مباشرة مقابل 18 ملف خدمة فقط (قياس §11).
- نمطان للجلب متعايشان: TanStack Query في 50 ملفًا (113 موضع `useQuery/useMutation`) مقابل 336 `useEffect` في 169 ملفًا (ليس كلها جلبًا، لكنها تدل على نمط يدوي سائد).
- `App.tsx:20-30` يضبط QueryClient مركزيًا، إذًا البنية موجودة لكن التبني جزئي.
- 305 استخدامات `any` في 103 ملفات.

**ARCH-15 (Medium) — i18n جزئي ونصوص عربية مضمّنة.**
- 12 namespace في `i18n/index.ts:38-51`، لكن قياسي: **1489 سطرًا يحتوي نصًا عربيًا** في **162 من 814** ملف TS/TSX (باستثناء i18n والاختبارات). وهذا يطابق مسودة DESIGN.md:388-390.
- صفحات إعدادات مكررة: `pages/common/Settings.tsx` و`pages/owner/Settings.tsx` (مع `BusinessSettingsPage` منفصلة) — أي ثلاث واجهات لإعدادات متشابهة، وهو ما ذكرته DESIGN.md:393.

**ملاحظة إيجابية معاكسة:** مسار المال موحّد جزئيًا عبر `Money` (`components/shared/Money.tsx:10-35`) و`formatCurrency`/`formatMoneyExact` (`lib/core/utils.ts:68-101`) مع `dir="ltr"` و`tabular-nums` — نمط جيد يجب تعميمه.

### 5.8 الأداء والتشغيل — ARCH-16..18 (Medium/Low)

**ARCH-16 (Medium) — نقاط ساخنة معروفة دون قياس.**
- `GET /pos-shifts/daily-summary-archive` يستدعي `get_daily_summary` في حلقة لكل يوم، حتى 90 يومًا (`pos_shifts.py:930-992`)، أي عشرات الاستعلامات المركبة لطلب واحد.
- `appointment_to_read` كان N+1 لكنه أُصلح بـ eager options (`services/appointments/serialization.py:12-53`) — مثال جيد على المعالجة الصحيحة.
- لا قياسات حية (p50/p95) في هذا التقرير؛ React Query موجود، وRedis اختياري للحدود/الـ WS فقط.

**ARCH-17 (Medium) — وضعان مختلفان للتشغيل تحت اسم «إنتاج»:**
- مكتب سطح المكتب: SQLite، عملية باك إند واحدة، منفذ 8000 ثابت (`electron-main.cjs:239-293`).
- نشر ويب: PostgreSQL، عدة نسخ محتملة مع Redis للأقفال/الحدود/WS.
- نفس الكود يخدم الحالتين، وهذا قوة، لكن معنى «التزامن» مختلف جذريًا بينهما، وأي finding سباقي يجب أن يحدد المحرك.

**ARCH-18 (Low) — آثار استيراد (import-time side effects).**
- `settings = Settings()` عند الاستيراد (`core/config.py:251`).
- `db/session.py:13-20` يعدّل `settings.DATABASE_URL` عبر `object.__setattr__` عند الاستيراد.
- `main.py:575` يسجّل مهام المجدول، و`:588-610` ينشئ مجلدات ويملك `StaticFiles` عند الاستيراد.
- الأثر: اختبار أو سكربت يستورد `app.main` يطلق آثارًا (وهذا موثّق في `scheduler_lock.py:14-16` و`env.py:43-45`)، وصعوبة عزل الوحدات في الاختبارات.

### 5.9 النظافة والكود الميت — ARCH-19 (Low)

- `backend/app/api/v1/endpoints/admin.py` غير موصول بأي راوتر (لا استيراد له في `api.py`، والبحث عن `endpoints.admin` لم يجد شيئًا)، ويحتوي معالجات وهمية: `POST /staff` يعيد `{"status": "staff_created"}` بلا إنشاء (`admin.py:19-29`)، و`GET /approvals` يعيد `[]` (`:55-67`)، و`import CORSMiddleware` غير مستخدم (`:1`).
- `backend/app/core/db.py` ملف مهجور صريح («This file is deprecated… Prisma logic has been removed») يحتفظ باستيرادات غير مستخدمة (`core/db.py:1-7`).
- `core/rbac.py:1-2` يستورد `datetime` و`CORSMiddleware` بلا استخدام.

### 5.10 الاعتماد على الوثائق القديمة — ARCH-20 (Info)

`PROJECT_DISCOVERY.md` في الجذر يحتوي ادعاءات لم تعد دقيقة مقابل الكود الحالي، مثل «no caching layer (React Query recommended)» بينما TanStack Query مزوّد مركزيًا (`frontend/src/App.tsx:20-30,52`) و«Custom CSS… Tailwind-like utilities» بينما Tailwind 4.2.2 موصول رسميًا (`frontend/package.json:170`، `styles/index.css:1-2`). هذا ليس عيبًا معماريًا بل خطر توثيقي: تقرير قديم يُقرأ كحقيقة حالية. التقرير الحالي يعتمد على الكود لا على تلك الوثيقة.

---

## 6) سجل الملاحظات المرقّم

| ID | الخطورة | الملاحظة | الدليل المختصر |
|---|---|---|---|
| ARCH-01 | High | تعدد مصادر حقيقة الأدوار/الصلاحيات | `roles.py:4-10` · `rbac.py:10-49` · `deps.py:36-72,83-99` · `route-registry.tsx:37-58` |
| ARCH-02 | High | تباين دلالات الصلاحيات واجهة/خادم + تطبيق جزئي | `roles.ts:51-66` · `deps.py:83-99` · 33 استدعاء فقط |
| ARCH-03 | Medium | `require_owner_or_manager` تشمل المحاسب | `deps.py:37,102-113` |
| ARCH-04 | Medium | وردية قد تُنسب لمستخدم آخر | `deps.py:116-142` |
| ARCH-05 | High | 7 معالجات GET تكتب وتعمل commit | جدول §5.2 |
| ARCH-06 | High | الخدمات ليست بوابة الكتابة | 694/197 ضد 312/37 |
| ARCH-07 | Medium | ملفات ضخمة متعددة النطاقات | `exports.py:4086` … جدول §5.3 |
| ARCH-08 | Medium | تحقق توكن مكرر 3 مرات | `deps_auth.py:51-94,139-171,174-209` |
| ARCH-09 | Medium | CSP/CORS تطويرية افتراضية في الإنتاج | `config.py:74-79,161-183` · `main.py:623-632,740` |
| ARCH-10 | Medium | توزع قرارات الأذونات/الأخطاء على 99 وحدة | 685 `HTTPException` |
| ARCH-11 | Low | إعدادات تتجاوز Settings | `main.py:79,120,192` · `session.py:43-46` · `paths.py:21` |
| ARCH-12 | Medium | دورتا FK بين appointments وservice_sessions | `appointment.py:154-161,190-194` · `service_session.py:28,43` · `ci.yml:83-86` |
| ARCH-13 | Medium | سلسلة 160 ترحيلًا + دين انعكاس معلن | `alembic/env.py:49-72` · `ci.yml:75-90` |
| ARCH-14 | Medium | تجاوز طبقة الخدمة ونمطان للجلب | 179 ملفًا مقابل 18 خدمة · 50 ضد 169 ملفًا |
| ARCH-15 | Medium | i18n جزئي ونصوص مضمّنة | 1489 موضعًا عربيًا في 162 ملفًا · `i18n/index.ts:38-51` |
| ARCH-16 | Medium | استعلامات متسلسلة في أرشيف الملخص اليومي | `pos_shifts.py:930-992` |
| ARCH-17 | Medium | معنى التزامن يختلف بين SQLite المكتبي وPostgres الشبكي | `session.py:23-65` · `electron-main.cjs:258-296` |
| ARCH-18 | Low | آثار وقت الاستيراد | `config.py:251` · `session.py:13-20` · `main.py:575,588-610` |
| ARCH-19 | Low | كود ميت/مهجور | `admin.py:1-67` · `core/db.py:1-7` · `rbac.py:1-2` |
| ARCH-20 | Info | وثائق قديمة تناقض الواقع | `PROJECT_DISCOVERY.md` الجذر مقابل `App.tsx:20-30` |

---

## 7) التوصيات مرتبة بالأولوية

### P0 — قبل أي عمل ميزات جديد (أسابيع 1–2)

1. **مصدر حقيقة واحد للصلاحيات (ARCH-01/02/03).**
   - اعتماد مصفوفة capability واحدة في الخادم (مسارات الصفحات + الأفعال) تولّد منها الواجهة قائمة الأدوار (ملف مولّد أو payload من `/auth/me`)، وحذف `PERMISSION_MATRIX` غير المستخدمة أو تفعيلها رسميًا.
   - توحيد دلالة المنح الصريح: إما «True يمنح» في الجهتين أو «True لا يمنح» في الجهتين، مع اختبار تكامل يعبر الحد.
   - تعميم `ensure_page_access` على كل راوتر (dependency عام على `api_router` بدل 33 استدعاء يدويًا) أو إلغاء الميزة إن لم تكن مطلوبة.
   - تصحيح تسمية `require_owner_or_manager` وإزالة الحارس اليدوي.
2. **إخراج الكتابة من GET (ARCH-05).** تحويل كل حالة إلى مهمة مجدولة أو `POST .../repair` صريح، مع اختبار يثبت أن GET لا ينفذ commit. الأولوية للولاء (4 مواضع) والمواعيد.
3. **قرار موثق بشأن الوردية المشتركة (ARCH-04).**

### P1 — الأشهر القادمة

4. **تفكيك الـ endpoints المالية الضخمة (ARCH-06/07).**
   - استخراج خدمة فاتورة موحدة (إنشاء/تعديل/إلغاء/دفع) تُستخدم من `appointments`, `pos_shifts`, `invoices`, `payroll`، ونقل كل كتابة نقدية إليها.
   - نقل منطق PDF/التصدير من `appointments.py` و`invoices.py` و`exports.py` إلى خدمات تصدير حسب النطاق.
   - هدف قابل للقياس: ألا يزيد أي endpoint جديد عن ~500 سطر، وأن ينخفض `db.commit()` في الـ endpoints بنسبة ≥50%.
5. **إزالة تكرار التحقق الأمني (ARCH-08).** دالة واحدة `_resolve_staff_identity(db, token, *, allow_enrollment_scope=False)` تُستدعى من الثلاثة.
6. **ضبط إعدادات الإنتاج (ARCH-09).** CSP إنتاجي بلا أصول localhost، وحذف `:3000` من الافتراضي (أو توثيق قبوله إن كان مقصودًا)، وربط الـ dev origins بـ`ENVIRONMENT`.
7. **حسم العلاقة المزدوجة appointments/service_sessions (ARCH-12).** توثيق الاتجاه المعتمد، ثم حذف FK زائد في ترحيل واحد مع خطة بيانات.
8. **تقليل دين الترحيل (ARCH-13).** تثبيت استراتيجية: إما مسار SQLite-to-Postgres رسمي، أو توثيق أن PG يُبنى بـcreate_all كمسارات إنتاج رسمية وليس التفافًا.

### P2 — تحسين مستمر

9. **الواجهة:** فرض طبقة الخدمة عبر ESLint (منع استيراد `services/api` خارج `services/`)، وتوحيد الجلب على TanStack Query للبيانات البعيدة، وتفكيك أكبر 5 hooks (ARCH-14).
10. **i18n:** نقل 162 ملفًا إلى namespaces تدريجيًا مع اختبار التطابق؛ حذف صفحات الإعدادات المكررة (ARCH-15).
11. **النظافة:** حذف `admin.py` و`core/db.py` وتنظيف الاستيرادات؛ توثيق كل ملف ميت (ARCH-19).
12. **الاستيراد والاختبار (ARCH-18):** نقل الآثار إلى `lifespan` أو دوال بدء صريحة.
13. **الأداء (ARCH-16):** قياس p50/p95 لأرشيف الملخص اليومي ولوحة الورديات قبل التحسين، وإضافة مقياس مستندي للنتيجة.
14. **Electron (ARCH-17):** منفذ ديناميكي أو توثيق صريح لافتراض المنفذ الواحد، واختبار تشغيل يثبت أن الحزمة تستخدم SQLite فعليًا.

---

## 8) خطة تنفيذ مقترحة (على دفعات صغيرة، بلا تعديل حتى الاعتماد)

| الدفعة | المضمون | الملفات المتوقعة | معيار الخروج |
|---|---|---|---|
| A1 | حسم دلالة الصلاحيات + اختبار تكامل عبر الحد | `deps.py`, `roles.ts`, اختبار جديد | لا سيناريو يرى فيه المستخدم ما يرفضه الخادم |
| A2 | توحيد بوابة الصفحات | `api.py`/`deps.py` + راوترات | كل مسار له dependency موحد |
| A3 | إزالة الكتابة من GET | 7 معالجات + اختبار | `GET` لا commit في الاختبارات |
| A4 | خدمة الفاتورة الموحدة | `services/invoices/*` + المستدعون | لا استيراد مباشر لـ`invoice_counter` من endpoints |
| A5 | توحيد تحقق التوكن | `deps_auth.py` + اختبارات أمنية | لا تكرار في الملف |
| A6 | CSP/CORS إنتاجي | `config.py` + `.env.example` + اختبار إعدادات | لا أصول localhost في وضع production |
| A7 | حسم FK المزدوج | migration + models | `alembic check` نظيف وPG يبني |
| A8 | تنظيف الكود الميت | `admin.py`, `core/db.py`, `rbac.py` | لا مراجع ولا اختبارات معطلة |

---

## 9) خلاصة الحكم

البنية الأساسية للخادم والواجهة **سليمة وقابلة للنمو**: فصل apps/features واضح، أمان مُنفَّذ بعمق، قاعدة بيانات مهيّأة للمحركين، وCI يحرس أهم العقود. الدين الحقيقي **ليس في اختيار التقنيات** بل في **عدم اكتمال التمركز**: الصلاحيات والمال والكتابة موجودة في أكثر من مكان، والقياسات تكشف ذلك بالأرقام لا بالانطباع. إغلاق ARCH-01/02/05 أولًا يعطي أعلى عائد أمان وصيانة، ثم يأتي تفتيت الملفات الضخمة.

---

## 10) حدود المراجعة (Limitations)

- قراءة ساكنة فقط: لم يُشغَّل أي اختبار أو خادم أو أداة قياس؛ لا أرقام أداء حية.
- التزامن والسباقات المذكورة في التقارير المرجعية لم تُعد اختبارها هنا؛ أحلتُها لتقارير الصفحات ولا أكررها كحقيقة مُقاسة.
- `backend/.env` لم يُقرأ احترامًا للأسرار؛ الاستنتاجات عن الإعدادات من `config.py` و`.env.example`.
- عدد «499 مسارًا» هو عدد مولدات المسارات (`@router.get/post/...`) في وحدات endpoints، وليس عددًا تشغيليًا مضمونًا (قد توجد decorators متعددة على دالة أو راوترات غير موصولة مثل `admin.py`).
- فحص التوكنات السادس اعتمد على تعليمات الكود وقياسي الحسابي لنسب التباين؛ لم تُعاير بأداة خارجية في هذه البيئة.

---

## 11) ملحق: قياسات الأعداد

| المقياس | القيمة | الطريقة |
|---|---|---|
| ملفات Python في `backend/app` | 340 | عد ملفات |
| وحدات endpoints | 99 | عد ملفات |
| مولدات مسارات | 499 (منها 272 GET) | grep `@router.(get|post|put|patch|delete)` |
| خدمات / نماذج / مخططات | 67 / 75 / 50 | عد ملفات |
| ترحيلات Alembic | 160 | عد ملفات |
| ملفات اختبار الخادم | 210 | `test_*.py` |
| ملفات اختبار الواجهة | 188 | `*.test.*`/`*.spec.*` في `frontend/src` |
| ملفات TS/TSX الواجهة | 1007 | عد ملفات |
| صفحات TSX | 81 | عد ملفات |
| مسارات في registry | 63 | grep `path: "` |
| مجلدات features | 38 | عد مجلدات |
| بدائيات ui / مكوّنات shared | 21 / 31 | عد ملفات |
| `db.query(` في endpoints / services | 694 / 312 | grep |
| `db.commit()` في endpoints / services | 197 / 37 | grep |
| `HTTPException(` في endpoints | 685 | grep |
| `useQuery/useMutation` | 113 موضعًا / 50 ملفًا | grep |
| `useEffect(` | 336 موضعًا / 169 ملفًا | grep |
| `any` | 305 / 103 ملفًا | grep `: any`/`<any>`/`as any` |
| استيراد `@/services/api` | 179 ملفًا | grep |
| نص عربي خارج i18n/الاختبارات | 1489 سطرًا / 162 ملفًا | regex النطاق العربي |
| أدوات ألوان خام | 132 سطرًا / 32 ملفًا | regex على أدوات Tailwind |
| hex في TS/TSX | 152 / 17 ملفًا | regex |

> الأرقام النصية أعلاه تخص الشجرة الحالية وقت المراجعة (2026-12-20) وقد تتغير مع أي تعديل لاحق.
