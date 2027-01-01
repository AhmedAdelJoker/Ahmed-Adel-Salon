# تقرير وكيل: التقريران المعماريان المستقلان (Architecture Review + Design System Proposal)

**المعرّف:** `architecture-design-reports`
**التاريخ:** 2026-12-20
**النوع:** توثيق فقط (READ-ONLY) — لم يُعدَّل أي ملف كود أو إعداد أو اختبار، ولم تُشغَّل خوادم أو اختبارات أو أوامر git.

## 1. السياق

`AUDIT_V3.1/MODERNIZATION_ROADMAP.md:163` يذكر أن التقارير العرضية `ARCHITECTURE_AUDIT` و`UI_UX_AUDIT` و`DESIGN_SYSTEM_PROPOSAL` و`SECURITY_AUDIT` و`DATABASE_AUDIT` و`PERFORMANCE_AUDIT` و`ERP_BUSINESS_LOGIC_AUDIT` لم تُكتب بعد. هذا الوكيل أنتج تقريرين منها، مستقلين وبالعربية:

## 2. المخرجات

| الملف | المحتوى | الملاحظات المرقمة |
|---|---|---|
| `AUDIT_V3.1/ARCHITECTURE_REVIEW.md` | خريطة النظام والطبقات (باك/فرونت/Electron/DB/الترحيلات/الاختبارات/CI)، الوحدات والمسؤوليات، حدود الطبقات، نقاط القوة، المخاطر والدين بأدلة `file:line`، سجل ملاحظات، توصيات P0/P1/P2، خطة دفعات، حدود المراجعة، ملحق قياسات | **ARCH-01 … ARCH-20** (20 ملاحظة: 4 High، 12 Medium، 3 Low، 1 Info) |
| `AUDIT_V3.1/DESIGN_SYSTEM_PROPOSAL.md` | معمارية التوكنات الحالية (5 طبقات + جسران)، جدول التوكنات الدلالية، الفجوات، قواعد الاستخدام، أمثلة Button/Badge/Dialog/Input/Select بعقود مقترحة، قواعد RTL، جدول تباين محسوب، المعمارية v3 المقترحة، خطة تبني D1–D7 | **DS-01 … DS-20** (20 فجوة: 6 High، 10 Medium، 4 Low) |

كل ملاحظة في التقريرين تحمل دليلًا من الكود (`file:line` أو نطاق). الأعداد الإجمالية المذكورة (مثل 499 مسارًا، 694 `db.query` في الـ endpoints، 464 تصريح توكن، 1360 استخدام `accent-*`) محسوبة بعدّ نصي على الشجرة الحالية، وطريقتها موثقة في ملحق كل تقرير.

## 3. ما قرأته

**الخادم:** `main.py` كاملًا، `api/v1/api.py`، `core/{config,rbac,roles,security,csrf,auth_cookies,limiter,rate_limit,account_lockout,scheduler_lock,upload_security,paths,db}`، `api/{deps,deps_auth}.py`، `db/session.py`، `alembic/env.py`، خدمات (`password_service`, `session_service`, `appointments/serialization`, `websocket`)، نماذج (`appointment`, `service_session`)، وعينات endpoints (`appointments`, `customers`, `business_settings`, `financial_rules`, `pos_shifts`, `barber_clients_api`, `employees`, `expenses/categories`, `walk_in_queue`, `admin`).

**الواجهة:** `App.tsx`، `app/router.tsx` كاملًا، `app/route-registry.tsx` (الرأس وعينات)، `context/{AuthContext,AppearanceContext}`، `services/api.ts`، `lib/access/roles.ts`، `lib/core/utils.ts`، `styles/{tokens,index,base}.css`، `tailwind.config.js`، `package.json`، `vite.config.ts`، `electron-main.cjs`، بدائيات `components/ui/{button,badge,dialog,input,select,label,textarea,index}`، وحراسات `test/{design-tokens,rtl-logical-spacing}.test.ts`.

**الإعداد والوثائق:** `requirements.txt`، `pytest.ini`، `.gitignore`، `.env.example`، `README_RUN_PROJECT.md`، `DESIGN.md`، `PRODUCTION_DESIGN_SYSTEM.md`، `AUDIT_V3.1/PROJECT_DISCOVERY.md`، `MODERNIZATION_ROADMAP.md`، وملفات CI الثلاثة.

## 4. أبرز النتائج

1. **الصلاحيات متعددة المصادر ودلالاتها متباعدة** بين الواجهة (`roles.ts:51-66` تمنح صريحًا) والخادم (`deps.py:83-99` لا يمنح)، ومراجعة الصفحات مطبقة في 33 موضعًا فقط من 499 مسارًا.
2. **7 معالجات GET تكتب وتنفذ commit** (ولاء، إصلاح مواعيد، onboarding، تصنيفات مصروفات) بعد استبعاد النتائج الكاذبة من دوال helper.
3. **الخدمات ليست بوابة الكتابة:** 694 استعلامًا و197 commit في الـ endpoints مقابل 312 و37 في الخدمات.
4. **دورتان FK بين `appointments` و`service_sessions`** (لا اعتماد استيراد دائري في Python) — موثقتان `appointment.py:154-161,190-194` و`service_session.py:28,43`.
5. **التباين الداكن يفشل AA:** الزر الأساسي 3.65:1، الخطر 2.69:1، النص الثالثي 3.83:1، والسبب أن لون النص على الـ accent ثابت بينما الـ accent خمسة ألوان (3 من 5 تفشل في الفاتح).
6. **`action-primary` شبه غير مستخدم** (8 مراجع) مقابل 1360 سطر `accent-*`، وزر Button الأساسي مثبت على اسم v1 باختبار حراسة (`design-tokens.test.ts:119-124`).

## 5. الحدود

- مراجعة ساكنة: لم تُشغَّل اختبارات ولا خوادم ولا Playwright؛ لا قياسات أداء حية ولا لقطات بصرية.
- نسب التباين محسوبة رياضيًا من قيم التوكنات (WCAG luminance)، وليست قياسًا حيًا على الشاشة؛ الشفافية المركّبة من `color-mix` قُدّرت حيث ذُكر.
- `backend/.env` لم يُقرأ (أسرار محلية مستثناة من git)؛ كل ما يخص الإعدادات من `config.py` و`.env.example`.
- لم يُستخدم تاريخ git (ممنوع في المهمة)، فالأحكام على الحالة الحالية فقط.
- الموقع العام (`public-site/`) مسح سطحي بوصفه سطح تصميم مستقلًا؛ التركيز على ERP.
- لم تُراجع كل الصفحات الـ81 بصريًا؛ أدلة الفجوات في التصميم من البدائيات المشتركة وعينات الاستخدام.

## 6. الملفات الناتجة

- `AUDIT_V3.1/ARCHITECTURE_REVIEW.md` (جديد)
- `AUDIT_V3.1/DESIGN_SYSTEM_PROPOSAL.md` (جديد)
- `AUDIT_V3.1/AGENT_REPORTS/architecture-design-reports.md` (هذا الملف)
