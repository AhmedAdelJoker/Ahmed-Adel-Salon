# PROJECT_DISCOVERY

> **الوضع:** READ-ONLY. لم يُعدَّل أي ملف مصدر أو إعداد أو بيانات.
> **التاريخ:** 2026-12-16
> **النطاق المطلوب من المستخدم:** الصفحتان `http://localhost:5173/manager` و `http://localhost:5173/settings`.
> **البرومبت المرجعي:** MASTER ERP AUDIT & REDESIGN PROMPT V3.1.
> **ملاحظة سياق مهمة:** البرومبت يصف مصنع UPVC، لكن المشروع الفعلي هو ERP لصالونات التجميل (Salon Management Pro). تم فحص ما هو موجود فعلًا في الكود، لا الافتراض المذكور في البرومبت.

---

## 1. الخلاصة التنفيذية

- تطبيق ERP عربي-أولًا: واجهة React/TypeScript عبر Vite، وخادم Python/FastAPI، وقاعدة بيانات SQLAlchemy (SQLite افتراضيًا أو PostgreSQL اختياريًا).
- سجل المسارات الفعلي يضم **44 مسار صفحة بمكوّن** و**64 مدخل `path`** (يشمل التحويلات) في `frontend/src/app/route-registry.tsx`.
- الخادم منظم في **93 ملف endpoint** تحت `backend/app/api/v1/endpoints`، و**74 ملف model**، بجانب خدمات (services) ومخططات (schemas).
- الاختبارات موجودة بكثافة: **179 ملف اختبار backend** و**130 ملف اختبار frontend**، إضافة إلى Playwright للـ a11y والـ visual.
- الصفحتان المطلوبتان:
  - `/manager` → `frontend/src/pages/manager/ManagerDashboard.tsx` (لوحة المدير).
  - `/settings` → `frontend/src/pages/common/Settings.tsx` (الإعدادات الشخصية لكل الأدوار، مع تبويبات الملف الشخصي/الأمان/المظهر/التفضيلات).
- **النتيجة الأهم حتى الآن:** `/settings` في حالة ناضجة نسبيًا مع اختبارات حقيقية، بينما `/manager` فيه **خلل عقد بيانات مؤكد** بين رد `GET /barbers` (camelCase) وقراءة الصفحة لحقول snake_case، ما يجعل جدول الفريق يعرض "غير محدد/غير متصل/0%/—" رغم وجود موظفين نشطين. هذا مثبت من الكود ومن لقطة متصفح حية.
- توصية الترتيب: البدء بـ `/manager` لأنه لوحة تشغيل يومية وتأثير الخلل مباشر على قرارات المدير، ثم `/settings` لمعالجة النقاط المحدودة (حالة 2FA، تزامن تغيير كلمة المرور، تطابق سياسة كلمة المرور).

---

## 2. التقنيات الفعلية (اكتُشفت من الملفات)

### 2.1 الواجهة

| العنصر | القيمة | الدليل |
|---|---|---|
| React | 18.2 | `frontend/package.json` |
| TypeScript | ~5.5.4 | `frontend/package.json` |
| Vite | ^8.0.12 | `frontend/package.json` |
| React Router | ^7.18.4 | `frontend/package.json` |
| TanStack Query | ^5.100.5 | `frontend/package.json` |
| Tailwind CSS | ^4.2.2 (عبر `@tailwindcss/vite`) | `frontend/package.json` |
| i18next | ^23.4 | `frontend/package.json` |
| Radix UI + shadcn-style UI | حزم radix متعددة | `frontend/package.json`، `frontend/src/components/ui` |
| الرسوم | Recharts | `frontend/package.json` |
| PDF/Excel | jspdf + autotable، exceljs | `frontend/package.json` |
| الاختبارات | Vitest + Testing Library + axe، Playwright (a11y/visual) | `frontend/package.json` |
| Electron | ^44 (نسخة Windows اختيارية) | `frontend/package.json` |

### 2.2 الخادم

| العنصر | القيمة | الدليل |
|---|---|---|
| الإطار | FastAPI | `from fastapi import APIRouter` في `backend/app/api/v1/api.py` |
| ORM | SQLAlchemy 2.x | `backend/app/models/*.py`، `backend/app/db/session.py` |
| التحقق | Pydantic v2 | `ConfigDict`، `field_validator` في `backend/app/schemas` |
| الهجرات | Alembic | `backend/alembic/versions` |
| المصادقة | JWT + Argon2id (bcrypt قديم مقبول ومُعاد كتابته) + TOTP 2FA | `backend/app/core/security.py`، `backend/app/services/password_service.py`، `backend/app/api/v1/endpoints/auth.py` |
| Python | 3.12 (CI) | `README_RUN_PROJECT.md` |
| قاعدة البيانات | SQLite افتراضيًا، PostgreSQL اختياريًا | `README_RUN_PROJECT.md` §1، `backend/.env.example` |

### 2.3 التشغيل الحالي

- الواجهة تعمل على `http://localhost:5173` (استجابة 200).
- الخادم يعمل على `http://127.0.0.1:8000` و`/health` يعيد `{"status":"ok","database":"ok"}`.
- تم فحص الصفحتين في متصفح حقيقي موصول (لقطات محفوظة في مجلد الأدلة المؤقت).

---

## 3. هيكل المستودع

```
Salon-Management-Pro/
├── backend/            FastAPI + SQLAlchemy + Alembic + tests
│   ├── app/api/v1/endpoints/     93 ملف endpoint
│   ├── app/models/              74 ملف model
│   ├── app/services/            منطق الأعمال
│   ├── app/schemas/             عقود Pydantic
│   ├── app/core/                الأمان، RBAC، الإعدادات، التسجيل
│   └── tests/                  179 ملف اختبار
├── frontend/           React + Vite + TS
│   ├── src/app/                route-registry + router
│   ├── src/pages/              صفحات حسب الدور
│   ├── src/features/           وحدات وظيفية (settings, pos, bookings, ...)
│   ├── src/components/         shared + ui
│   ├── src/services/           طبقة API
│   └── src/test/               130 ملف اختبار
├── public-site/        موقع عام/حجز (Vite منفصل)
├── docs/               توثيق وتقارير نشر
├── scripts/            أدوات مساعدة
└── *.md                وثائق المنتج والتصميم والتقارير السابقة
```

---

## 4. الوحدات الفعلية (من سجل المسارات و endpoints)

التشغيل: لوحات Owner/Manager/Cashier/Accountant/Barber، الاستقبال، المواعيد والحجوزات، نقطة البيع POS، الفواتير والمدفوعات، الخزينة والورديات، المصروفات، الرواتب والسلف والصرف، الموافقات والخصومات، العملاء والأرشيف والدمج والتكرارات، الخدمات والمنتجات والعروض، المخزون، الحضور والانصراف، الموارد البشرية، التقارير والتقارير المجدولة والتصدير، الإشعارات وWhatsApp، إعدادات المتجر والأمان والصلاحيات والمستخدمين، سجلات النشاط والتدقيق، الموقع العام والحجز العام.

> هذا ERP لصالونات، وليس نظام تصنيع UPVC. لا توجد وحدات إنتاج/جودة/بثق في الكود، ولا ينبغي اختراعها في التقرير.

---

## 5. الصفحتان تحت الفحص

| | `/manager` | `/settings` |
|---|---|---|
| المكوّن | `frontend/src/pages/manager/ManagerDashboard.tsx` (424 سطر) | `frontend/src/pages/common/Settings.tsx` (608 أسطر) |
| الدور الأمامي | `ROLES.MANAGEMENT` = OWNER, ADMIN, MANAGER؛ عنصر القائمة للمدير فقط | `ROLES.EVERYONE` |
| النموذج | لوحة KPI + "يحتاج إجراء" + جدول فريق + إجراءات سريعة + بطاقة اعتمادات | تبويبات ملف/أمان/مظهر/تفضيلات + بحث + حارس تغييرات غير محفوظة |
| الـ API الرئيسي | `GET /dashboard/manager-summary`، `GET /barbers`، `GET /reports/needs-attention` | `GET/PUT /profile`، `POST /profile/avatar`، `POST /auth/change-password`، `GET/PUT /preferences`، endpoints 2FA في `/auth` |
| الجداول | appointments, service_sessions, products, invoices, employees, pos_shifts, discount_approval_requests, invoice_adjustment_requests, notifications | users, preferences, employees (قراءة/كتابة جزئية عبر User properties)، activity_logs |
| الاختبارات | backend: عقود manager-summary وETag وneeds-attention؛ لا يوجد اختبار frontend للصفحة نفسها | frontend: 4 اختبارات صفحة + appearance + search؛ backend: profile/preferences/2FA/hardening |

### خريطة الاعتماد المختصرة

`Page → Components → State → API → Service → Business Rules → DB Tables → Permissions → Tests`

- **/manager:** `ManagerDashboard` → `PremiumUI / DashboardKit / TableCard / NeedsAttention / Pagination` → TanStack Query (`dashboardQueryKeys`) → `dashboardService` و`barberService` → `app/api/v1/endpoints/{dashboard,barbers,reports}.py` → `app/services` (تقارير/خزينة) → الجداول أعلاه → `require_owner_or_manager` و`require_any_staff` و role gate في reports → عقود backend + route-registry tests.
- **/settings:** `Settings` → `AccountHero / ProfileTab / SecurityTab / AppearanceTab / PreferencesTab / SettingsSearch / ConfirmDialog` → `usePersonalSettingsForm` + `PreferencesContext` + `useUnsavedChangesBlocker` → `api` axios → `{profile,preferences,auth}.py` → `password_service`, 2FA في auth → `users`, `preferences`, `employees` → `get_current_active_user` (كل الأدوار) → personalSettings/appearance/search tests + backend profile/preferences/2FA tests.

---

## 6. الصلاحيات

- الواجهة: `hasRoleAccess` في `frontend/src/lib/access/roles.ts` يحترم الدور + تجاوزات `permissions` لكل مستخدم، ويُطبَّق عبر `RequireAuth` في `frontend/src/app/router.tsx`.
- الخادم: أدوار عبر `require_roles` في `backend/app/api/deps.py`، إضافة إلى `ensure_page_access` لبعض المسارات فقط. ملاحظة مثبتة: `dashboard.py` و`barbers.py` لا تستدعيان `ensure_page_access`، فسحب صفحة من مستخدم في الواجهة لا يمنع استدعاء الـ API مباشرة.
- `manager-summary` يقبل accountant أيضًا (`require_owner_or_manager = admin, owner, manager, accountant`) بينما صفحة `/manager` في الواجهة لا تعرضها للحسابات المحاسبية.

---

## 7. الاختبارات والأدلة التشغيلية

- عدّ الملفات: 179 اختبار backend، 130 اختبار frontend (ملفات).
- شُغّلت في هذه الجلسة (قراءة فقط):
  - `npx vitest run src/test/personalSettings.test.tsx src/test/settingsSearch.test.tsx src/test/settingsRedesign.test.tsx` → **11 اختبارًا في 3 ملفات ناجحة**.
  - `python -m pytest tests/test_dashboard_phase0_contracts.py tests/test_dashboard_phase1_contracts.py` → **7 اختبارات ناجحة**.
- لقطات متصفح حية على 1440px و390px، ومقاييس أداء dev:
  - `/manager`: domInteractive ≈ 102ms، load ≈ 1.5s، 217 موردًا، ≈70KB transferred، heap ≈ 55MB.
  - `/settings`: domInteractive ≈ 95ms، load ≈ 1.4s، 243 موردًا، ≈76KB transferred، heap ≈ 59MB.
  - هذه أرقام بيئة تطوير Vite (وحدات غير محزومة)، وليست أرقام الإنتاج.

---

## 8. ملاحظات على حالة المستودع

- شجرة العمل فيها تعديلات وملفات غير متتبعة كثيرة (عمل جارٍ للمستخدم)، بما فيها ملفات إعدادات ومكوّنات. لم ألمس شيئًا منها.
- توجد تقارير تدقيق سابقة (`AUDIT_V3.1/`, `PAGE_AUDITS/`, `MASTER_PROJECT_AUDIT.md`، ...). عوملت كأدلة مساعدة فقط، وكل استنتاج في هذا التقرير أُعيد التحقق منه من الكود الحالي.

---

## 9. الحدود وما لم يُفحص

- لم يُنفَّذ أي اختبار اختراق هجومي أو ضغط، ولا أي كتابة على قاعدة البيانات.
- لم تُفحص قاعدة بيانات إنتاج حقيقية، ولا خطة تنفيذ استعلامات (EXPLAIN) على بيانات كبيرة.
- قياسات الأداء في وضع التطوير فقط.
- بصمات الملفات وأرقام الأسطر قد تتغير مع تعديلات المستخدم الجارية.

---

## 10. التوصية الأولى

**ابدأ بـ `/manager`**، لأنه:
1. فيه خلل عقد بيانات مؤكد يُفقد جدول الفريق كل معلوماته (الاسم، الوظيفة، الحالة، العمولة، تاريخ القيد).
2. فيه مسارات تنقل ميتة من "يحتاج إجراء" إلى `/owner/cashbox` غير المتاحة للمدير.
3. لا توجد أي اختبارات frontend تحمي الصفحة من هذا النوع من الانحدار.

ثم `/settings` لمعالجة: حالة 2FA غير المعروضة، تجربة تغيير كلمة المرور، تفاوت سياسة كلمة المرور بين الواجهة والخادم، وغياب تفعيل 2FA الفوري في الجلسة.
