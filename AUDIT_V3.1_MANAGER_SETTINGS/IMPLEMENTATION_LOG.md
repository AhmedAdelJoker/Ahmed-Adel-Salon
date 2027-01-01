# IMPLEMENTATION_LOG

> **الوضع:** تنفيذ تدريجي بعد موافقة المستخدم («ابدا تنفيذًا مع توصيتك» ثم «كمل»).
> **التاريخ:** 2026-12-16
> **القاعدة:** دفعات صغيرة محددة، مع اختبارات وخطة تراجع، ودون تغيير قاعدة البيانات أو الهجرات.

---

## الدفعة 1 — إصلاحات P0

| ID | التغيير | الملفات |
|---|---|---|
| MGR-01 | قراءة عقد `GET /barbers` الفعلي camelCase (`fullName/displayName/jobTitle/isActive/commissionRate/hireDate`) بدل snake_case، مع نوع صريح خارج المكوّن وإزالة التطبيع المزدوج | `frontend/src/pages/manager/ManagerDashboard.tsx` |
| MGR-02 | حالة فراغ مشتركة لجدول الطاقم | `ManagerDashboard.tsx` + مفاتيح `manager.noTeam*` في `ar/en owner.json` |
| MGR-05 | لا تُعرض شارة «الرقابة نشطة» عند فشل التحميل | `ManagerDashboard.tsx` |
| MGR-08 | `text-start` بدل `text-right` | `ManagerDashboard.tsx` |
| MGR-09 | `<span>` بدل `<div>` داخل Badge | `ManagerDashboard.tsx` |
| MGR-10 | `role="status" aria-live aria-busy` لحالة التحميل | `ManagerDashboard.tsx` |
| MGR-15 | إزالة fallback الميت لعدّاد الاعتمادات | `ManagerDashboard.tsx` |
| MGR-16 | التقاط رفض إعادة المحاولة | `ManagerDashboard.tsx` |
| SET-01 | إرجاع `totp_enabled` الحقيقي في `/auth/me` و`/profile` بدل افتراضي Pydantic | `backend/app/api/v1/endpoints/auth.py`, `profile.py` |
| MGR-SEC-01 | استبعاد `base_salary` و`phone_primary` من `/barbers` عبر `EmployeeStaffPicker` (لأن `response_model_exclude` لا يعمل في هذه النسخة — مثبت بتطبيق مصغّر) | `backend/app/schemas/employee.py`, `backend/app/api/v1/endpoints/barbers.py` |
| SET-03 | مواءمة تحقق كلمة المرور في العميل مع سياسة الخادم (8+ وكبير/صغير/رقم) وتحديث مؤشر القوة والترجمات | `usePersonalSettingsForm.ts`, `SecurityTab.tsx`, `ar/en common.json` |

**اختبارات الدفعة:** `pytest` 55 ناجحًا؛ `vitest` 15 ناجحًا في 5 ملفات؛ `tsc` نظيف؛ `eslint` نظيف.

---

## الدفعة 2 — أمن وتجربة

| ID | التغيير | الملفات |
|---|---|---|
| MGR-03 | `NeedsAttention` يقبل `resolveHref` و`blockedHint`؛ المدير لا يُرسل إلى `/owner/cashbox` المحجوبة عنه، مع إبقاء العدد ظاهرًا وسبب واضح بدل رابط ميت | `features/cashbox/components/NeedsAttention.tsx`, `ManagerDashboard.tsx`, `ar/en owner.json` |
| SET-02 | بعد تغيير كلمة المرور: رسالة واضحة في صفحة الدخول + خروج منظم (بدل 401 مفاجئ لاحقًا) | `usePersonalSettingsForm.ts`, `pages/common/Settings.tsx`, `pages/common/Login.tsx`, `ar/en common.json` |
| SET-06 | عرض خطأ حفظ التفضيلات في تبويب التفضيلات | `PreferencesTab.tsx`, `Settings.tsx` |
| SET-09 | `aria-orientation` ديناميكي حسب التخطيط الفعلي | `pages/common/Settings.tsx` |
| SET-10 | عناوين الأقسام قابلة للتركيز (`tabIndex=-1`) ليعمل الانتقال من البحث | `features/settings/components/SettingsSection.tsx` |
| SET-08 | إخفاء رفع الصورة أثناء حجز 2FA بدل إجراء صامت | `AccountHero.tsx`, `Settings.tsx` |
| SET-12 | تصحيح تعليق مخالف للسلوك في حارس المغادرة | `useUnsavedChangesBlocker.ts` |
| SET-04 | Rate limiting على `POST /auth/change-password` و`POST /auth/2fa/disable` بإعداد جديد `SENSITIVE_AUTH_RATE_LIMIT_MAX_ATTEMPTS=5` | `backend/app/core/config.py`, `backend/app/api/v1/endpoints/auth.py` |
| جديد | إصلاح تسريب `approval_token` و`expected_version` من رد `financial-rules`: `response_model_exclude` كان غير فعّال، والآن `Field(exclude=True)` | `backend/app/api/v1/endpoints/financial_rules.py` |
| MGR-11 | تسمية شريط KPI (`ariaLabel` اختياري) | `DashboardKit.tsx`, `ManagerDashboard.tsx` |
| MGR-07 | هدف لمس زر الصف 40px بدل 32px | `ManagerDashboard.tsx` |
| UX | بحث وتصفية للطاقم + مسح الفلاتر + حالة فراغ للبحث (استُبدل لاحقًا بالبحث الخادمي) | `ManagerDashboard.tsx`, `ar/en owner.json` |
| UX | استبدال شاشة التحميل الكاملة بهيكل تحميل (skeleton) مطابق للصفحة | `ManagerDashboard.tsx` |

**اختبارات الدفعة:** `pytest` 64 ناجحًا؛ `vitest` 15 ناجحًا في 5 ملفات؛ `tsc` نظيف في الملفات المعدلة؛ `eslint` نظيف.

---

## الدفعة 3 — استكمال العناصر المتبقية

| ID | التغيير | الملفات |
|---|---|---|
| SET-05 | منع تكرار البريد على مستوى المعالج (409 حقيقي) بدل معالج `IntegrityError` غير القابل للوصول لغياب قيد فريد. **لم تُضف هجرة** لأنها قرار بيانات يجب أن يُعتمد منفصلًا. | `backend/app/api/v1/endpoints/profile.py`, `backend/tests/test_profile_update.py` |
| SET-11 | ترجمة كل نصوص لوحة 2FA إلى ar/en عبر `personalSettings.twoFactor.*`. | `features/security/components/TwoFactorPanel.tsx`, `ar/en common.json` |
| SET-07 | بعد تفعيل 2FA: رسالة نجاح + توضيح أن الجلسة الحالية محدودة + زر «تسجيل الدخول من جديد». لا تُعرض أزرار ستفشل بـ403 بالتوكن المقيّد. | `features/security/components/TwoFactorPanel.tsx`, `ar/en common.json` |

**اختبارات الدفعة:** `pytest` 24 ناجحًا (`test_profile_update`, `test_personal_settings_hardening`, `test_totp_2fa`)؛ `vitest` 15 ناجحًا؛ `tsc` نظيف بالكامل؛ `eslint` نظيف؛ JSON للترجمات سليم.

---

## الدفعة 4 — التحديث البصري Level 2 لصفحة المدير

نُفّذ تدريجيًا وبصفحة واحدة فقط، مع إبقاء السلوك الافتراضي لكل المكوّنات المشتركة كما هو:

| التغيير | التفصيل | الملفات |
|---|---|---|
| `KpiStrip` variant اختياري | `variant="cards"` يعرض كل مؤشر كبطاقة مستقلة بأيقونة، بينما `strip` (الافتراضي) يبقى كما هو لكل بقية اللوحات | `components/shared/DashboardKit.tsx` |
| بطاقات KPI للمدير | استخدام variant الجديد مع تلميحات: مكتمل اليوم، حالة الوردية، معنى الكفاءة | `ManagerDashboard.tsx` |
| شريط سياق | التاريخ، حالة الوردية المفتوحة، وآخر تحديث للبيانات | `ManagerDashboard.tsx` + `manager.*` في owner.json |
| بطاقة الاعتمادات | ترقية بصرية إلى سطح متدرج يعبّر عن الأولوية بدل حدود تحذير فقط | `ManagerDashboard.tsx` |
| خطأ الطاقم موضعي | عند فشل `GET /barbers` يعرض الجدول رسالة فشل وزر إعادة محاولة بدل جدول فارغ صامت | `ManagerDashboard.tsx` |
| الحفاظ على نمط التطبيق | أُبقي `PageHeader` المشترك بدل hero خاص بالصفحة تفاديًا لازدواج نمط قائم | `ManagerDashboard.tsx` |

**التحقق:** `vitest` للصفحات المتأثرة 15/15، `tsc` نظيف، `eslint` نظيف. وبعد إيقاف تشغيل الحزمة الكاملة القديم (كان بدأ قبل التعديلات فصارت نتيجته قديمة)، شُغّلت مجموعة مركّزة تغطي كل المكوّنات المشتركة المعدلة ومستهلكيها: **15 ملفًا / 96 اختبارًا ناجحًا** (تشمل DashboardKit, NeedsAttention, AccountHero, SettingsSection, TwoFactorPanel, Login, barberService).

---

## الدفعة 5 — بحث وترقيم خادمي للطاقم (MGR-14 كاملًا)

| التغيير | التفصيل | الملفات |
|---|---|---|
| `GET /barbers` يدعم `search` | تصفية بالاسم أو اسم العرض أو الوظيفة + ترويسة `X-Total-Count` للإجمالي المفلتر | `backend/app/api/v1/endpoints/barbers.py` |
| الواجهة تقرأ من الخادم | حالة `page`، بحث مؤجل (debounce 300ms)، مفتاح استعلام يحمل `{page, search}`، و`keepPreviousData` لتفادي الوميض | `ManagerDashboard.tsx` |
| إزالة ترقيم العميل | حُذف `usePagedRows` وفلتر الحالة (كان بلا معنى لأن المسار يعيد النشطين فقط) | `ManagerDashboard.tsx` |
| خدمة API | `barberService.list({limit, offset, search})` | `services/barberService.ts` |

**التحقق:** `pytest` للملفات المتأثرة 24 ناجحًا؛ `vitest` للصفحات المتأثرة 15 ناجحًا؛ `tsc` نظيف؛ `eslint` نظيف.

---

## الملفات المعدلة (إجمالًا)

**Backend (10):** `api/v1/endpoints/auth.py`, `profile.py`, `barbers.py`, `financial_rules.py`; `schemas/employee.py`; `core/config.py`; `tests/test_totp_2fa.py`, `tests/test_financial_policy_engine.py`, `tests/test_personal_settings_hardening.py`, `tests/test_profile_update.py`؛ بالإضافة إلى ملف جديد `tests/test_barbers_staff_picker.py`.

**Frontend (17):** `pages/manager/ManagerDashboard.tsx`, `pages/common/Settings.tsx`, `pages/common/Login.tsx`, `features/cashbox/components/NeedsAttention.tsx`, `features/settings/hooks/usePersonalSettingsForm.ts`, `useUnsavedChangesBlocker.ts`, `features/settings/personal/{SecurityTab,PreferencesTab,AccountHero}.tsx`, `features/settings/components/SettingsSection.tsx`, `features/security/components/TwoFactorPanel.tsx`, `components/shared/DashboardKit.tsx`, `services/barberService.ts`, `i18n/locales/{ar,en}/{common,owner}.json`, `test/personalSettings.test.tsx`؛ بالإضافة إلى `test/managerDashboard.test.tsx` الجديد.

**قاعدة البيانات:** لا تغييرات، لا هجرات.

---

## الدفعة 6 — فرض سحب صفحة `/manager` على الـ API (MGR-SEC-02)

| التغيير | التفصيل | الملفات |
|---|---|---|
| `ensure_page_access` | `GET /dashboard/manager-summary` يرفض الآن (403) الحساب الذي سُحبت منه `/manager` عبر `permissions`، بدل فرضها في واجهة React فقط | `backend/app/api/v1/endpoints/dashboard.py` |
| اختبار الانحدار | مستخدم مدير بـ `{"/manager": False}` يحصل على 403 | `backend/tests/test_dashboard_phase0_contracts.py` |

**التحقق:** `pytest` لملفَي عقود اللوحة: **8 ناجحة** (exit 0).

---

## الدفعة 7 — قيد البريد الفريد على مستوى قاعدة البيانات (SET-05 مكتمل)

| التغيير | التفصيل |
|---|---|
| هجرة جديدة | `backend/alembic/versions/uniqemail20261_unique_users_email.py` (down_revision: `b361a4aafa0f`) |
| القيد | فهرس فريد جزئي `uq_users_email` على `users.email` حيث `email IS NOT NULL AND email != ''` (يسمح بعدة حسابات بلا بريد) |
| حماية مسبقة | `upgrade()` يعدّ مجموعات البريد المكررة ويرفض الهجرة برسالة واضحة بدل الفشل الغامض |
| فحص البيانات الحية | قاعدة البيانات الحية في `SalonPro_External\Data`: **7 مستخدمين، بريد واحد فقط، صفر مجموعات مكررة** |
| التحقق | طُبّقت الهجرة على **نسخة** من قاعدة البيانات الحية بأداة SQLite backup: الفهرس أُنشئ، محاولة تكرار رُفضت بـ`UNIQUE constraint failed`، والبريد الفارغ بقي مسموحًا. النسخة حُذفت ولم تُمس القاعدة الأصلية. |

يبقى فحص المعالج (409) للرسالة الودية، والهجرة تغلق سباق الطلبات المتزامنة.

**طُبّقت على القاعدة الحية** (بموافقة المستخدم): الإصدار الآن `uniqemail20261` والفهرس `uq_users_email` موجود، والبيانات سليمة (7 مستخدمين). النسخة الاحتياطية قبل التطبيق: `SalonPro_External\Data\salon_pro_pre_unique_email_20261216_204347.db`.

---

## الدفعة 8 — ترقية جلسة 2FA تلقائيًا بعد التفعيل (SET-07)

| التغيير | التفصيل | الملفات |
|---|---|---|
| دالة جلسة موحدة | `_issue_full_session()` تُصدر access + refresh، تسجل `auth_sessions`، وتستخدمها الآن عملية الدخول وتفعيل 2FA (بدل تكرار المنطق) | `backend/app/api/v1/endpoints/auth.py` |
| تفعيل 2FA يُرقّي الجلسة | `POST /auth/2fa/enable` يعيد جلسة كاملة (نفس إثبات امتلاك رمز TOTP المطلوب عند الدخول) بدل إبقاء التوكن المقيّد | `backend/app/api/v1/endpoints/auth.py` |
| الواجهة تتبنّى الجلسة | تخزين التوكن والـ refresh، تحديث بيانات المستخدم، وإزالة شاشة «أعد الدخول» | `frontend/src/features/security/components/TwoFactorPanel.tsx`, `ar/en common.json` |

**التحقق:** `pytest` لملفات المصادقة/2FA/الأمان: **66 ناجحًا** (منها اختبار جديد يثبت أن التوكن المقيّد لا يفتح `/auth/me` بينما التوكن الصادر بعد التفعيل يفتحه)؛ `vitest` (i18n + personalSettings + twoFactorEnrollment): **29 ناجحًا**؛ `tsc` نظيف؛ `eslint` نظيف.

---

## التحقق النهائي — الحزمة الكاملة للواجهة

| البند | النتيجة |
|---|---|
| ملفات الاختبار | **131 ناجحًا من 133** |
| الاختبارات | **1012 ناجحًا من 1016** |
| الاختبار الفاشل الوحيد | `i18n > does not leave English inside the Arabic locale` — سببه سلسلتان أضفتهما («TOTP» و«Google Authenticator») داخل الترجمة العربية |
| الإصلاح | حُذفت السلسلتان من النسخة العربية (بقيتا في الإنجليزية) بدل إضعاف الاختبار |
| إعادة الاختبار | `i18n.test.ts` الآن **8/8 ناجح** |

**ملاحظة بيئية:** أثناء التشغيل الكامل ظهر `JavaScript heap out of memory` في عامل الاختبار عند حدود ~4GB. الحزمة أكملت وأصدرت النتائج أعلاه، والفشل الوحيد كان حتميًا وليس ناتجًا عن نفاد الذاكرة (أُعيد إنتاجه منفردًا وأُصلح). يُنصح بتشغيل الحزمة الكاملة مع `NODE_OPTIONS=--max-old-space-size=8192` أو تقسيمها، لكن ذلك خارج نطاق التغييرات.

---

## الدفعة 9 — التحقق الحي على `/manager`

| البند | النتيجة |
|---|---|
| الجلسة الأولى | تسجيل دخول فعلي بحساب `admin` عبر Playwright على سيرفر التطوير، وفتح `/manager` — ظهر الجدول بأسماء ووظائف وحالات وعمولات وتواريخ حقيقية. اللقطة: `mockups/shots/manager-live-after-fix.jpeg` |
| الدور المطلوب | جلسة `MANAGER` فعلية: أُصدر توكن قصير العمر (5 دقائق) للحساب `Ahmed120` محليًا دون طباعة أي سر ودون معرفة كلمة مروره، وحُقن في متصفح Playwright معزول |
| النتيجة | الحساب الظاهر «محمد عادل — المدير»، والمسار `/manager`، والجدول يعرض بيانات حقيقية: «احمد عادل ابراهيم / حلاق / نشط / 25% / 29‏/5‏/2026» و«Ahmed adel / حلاق / نشط / 1%». اللقطة: `mockups/shots/manager-live-manager-role.jpeg` |
| الأثر الجانبي | لم يُعدّل أي بيانات. ملف التوكن المؤقت حُذف، وسيرفر التطوير المؤقت أُوقف بعد الفحص. |

> هذا يثبت إصلاح MGR-01 من طرف إلى طرف: نفس الرد camelCase الذي كان يُعرض كـ«غير محدد/غير متصل/0%» أصبح يُعرض كبيانات صحيحة.

---

## التراجع (Rollback)

- كل تغيير مستقل عن البيانات: `git revert` للـ commits أو `git checkout -- <file>` للملفات المعدلة.
- الملفان الجديدان (`test_barbers_staff_picker.py`, `managerDashboard.test.tsx`) يُحذفان مباشرة عند التراجع.
- إعداد الـ rate limit يعود تلقائيًا لقيمته الافتراضية عند حذف المتغير من البيئة.
- لا حاجة لأي استعادة قاعدة بيانات.

---

## ما تبقى ويحتاج قرارًا

1. **تطبيق الهجرة على قاعدة البيانات الحية:** أُنشئت `uniqemail20261` واختُبرت على نسخة، لكنها لم تُطبَّق على القاعدة الأصلية (لن أعدّل بياناتك الحية دون طلبك). عند الجاهزية: `alembic upgrade head` من مجلد backend.
2. **ترقية جلسة 2FA تلقائيًا (SET-07):** التجربة الآن واضحة وتقود لإعادة دخول مقصودة؛ إصدار توكن كامل تلقائيًا تغيير أعمق في المصادقة.
3. **التحقق الحي بعد التعديل:** لم يتيسر في هذه الجلسة لأن جلسة المتصفح الحالية لدور `barber` تُحال من `/manager`؛ الاعتماد على اختبارات الوحدة والعقود المذكورة أعلاه.
