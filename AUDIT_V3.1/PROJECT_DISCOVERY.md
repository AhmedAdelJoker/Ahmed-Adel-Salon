# PROJECT DISCOVERY — Salon Management Pro ERP

**التاريخ:** 2026-12-15
**المرجع:** MASTER ERP AUDIT & REDESIGN PROMPT V3.1 (المرحلة 1: Discovery)
**الحالة:** READ-ONLY — لم يُعدَّل أي ملف مصدر أو إعداد أو بيانات أثناء هذا الاكتشاف.

---

## 1) الملخص التنفيذي

Salon Management Pro نظام ERP متكامل لإدارة صالونات الحلاقة: واجهة React عربية RTL، خادم FastAPI، قاعدة بيانات SQLAlchemy 2 افتراضيًا SQLite مع دعم PostgreSQL وترحيلات Alembic. المشروع كبير وناضج هيكليًا: ~170k سطر في الواجهة (492 ملف TSX + TS)، ~62.5k سطر في تطبيق الخادم (330 ملف Python)، و~33.5k سطر اختبارات خادم (181 ملف). يوجد 74 ملف صفحة، وراوتر مركزي واحد (`route-registry.tsx`) يحدد المسارات والأدوار والتنقل والصلاحيات.

المشروع يملك أمانًا أساسيًا فوق المتوسط: Argon2id، JWT مع token versioning، TOTP إجباري لأدوار الإدارة، RBAC + صلاحيات لكل مستخدم، audit logs، rate limiting، وقفل حسابات. ويملك اختبارات خادم واسعة واختبارات واجهة (Vitest + Playwright للوصولية واللقطات البصرية) وCI على GitHub Actions يشمل Postgres حقيقيًا.

**مجال هذه المرحلة:** تدقيق 7 صفحات محددة من المستخدم: `/owner`، `/pos`، `/reception-board`، `/appointments`، `/customers`، `/invoices`، `/approvals` — بالقالب الإلزامي الكامل (18 قسمًا لكل صفحة) في `AUDIT_V3.1/PAGE_AUDITS/`.

---

## 2) التقنيات المكتشفة (من الملفات الفعلية)

### الواجهة (`frontend/package.json`)

| الفئة | التقنية | الإصدار |
|---|---|---|
| الإطار | React | ^18.2.0 |
| اللغة | TypeScript | ^5.5.4 |
| البناء | Vite | ^8.0.12 |
| التنسيق | Tailwind CSS | ^4.2.2 |
| الراوتر | react-router-dom | ^7.18.4 |
| جلب البيانات | TanStack React Query | ^5.100.5 |
| النماذج | react-hook-form + zod | ^7.93 / ^4.6 |
| المكوّنات | Radix UI (dialog, select, tabs, tooltip...) | متنوعة |
| الحركة | framer-motion | ^12.40.0 |
| الترجمة | i18next + react-i18next | ^23 / ^13 |
| الرسوم | recharts | ^2.15.4 |
| التقويم | FullCalendar | ^6.1 |
| الجداول الافتراضية | @tanstack/react-virtual | ^3.14.9 |
| الاختبارات | Vitest + Testing Library + Playwright + axe-core | متنوعة |
| سطح المكتب | Electron | ^44 (حزمة Windows portable) |

### الخادم (`backend/requirements.txt`)

| الفئة | التقنية | الإصدار |
|---|---|---|
| الإطار | FastAPI | 0.141.1 |
| ORM | SQLAlchemy | 2.0.35 |
| Pydantic | pydantic + pydantic-settings | 2.12.5 / 2.5.2 |
| الترحيلات | Alembic | 1.13.3 |
| قاعدة البيانات | SQLite (افتراضي) / PostgreSQL عبر psycopg2 | 2.9.11 |
| المصادقة | PyJWT | 2.15.1 |
| كلمات المرور | Argon2id (argon2-cffi) + bcrypt للقديم فقط | 25.1.0 |
| 2FA | pyotp | 2.10.0 |
| الجدولة | APScheduler | 3.11.2 |
| حدود المعدل | slowapi | >=0.1.9 |
| التقارير/PDF | reportlab + arabic-reshaper + python-bidi | متنوعة |
| الاختبارات | pytest + httpx + locust | 9.1.1 |

**تحديد قاعدة البيانات:** لم يُفترض نوعها؛ المشروع يدعم SQLite وPostgreSQL عبر `DATABASE_URL` (وثيقة ترحيل: `docs/POSTGRES_MIGRATION_RUNBOOK.md`)، والترحيلات موحدة عبر Alembic (`backend/alembic`).

---

## 3) خريطة المستودع

```
Salon-Management-Pro/
├── frontend/                  # واجهة الإدارة (React + Vite)
│   └── src/
│       ├── app/               # router.tsx + route-registry.tsx (مصدر الحقيقة للمسارات)
│       ├── pages/             # 74 صفحة (owner/cashier/barber/manager/...)
│       ├── features/          # 38 مجلد ميزة (pos, bookings, customers, invoices, approvals...)
│       ├── components/        # مكوّنات مشتركة (layout, ui, shared)
│       ├── services/          # API clients (invoiceService, customerService...)
│       ├── hooks/  context/  lib/  i18n/  types/  styles/
│       └── test/              # Vitest + e2e + a11y
├── backend/
│   ├── app/
│   │   ├── api/v1/endpoints/   # 80+ وحدة endpoints
│   │   ├── services/          # 56 خدمة أعمال
│   │   ├── models/            # 70+ نموذج SQLAlchemy
│   │   ├── schemas/  crud/  core/  db/  utils/
│   ├── alembic/               # ترحيلات قاعدة البيانات
│   └── tests/                 # 181 ملف اختبار pytest
├── public-site/               # الموقع العام
├── docs/                      # تقارير سابقة (reports/, security/)
└── AUDIT_V3.1/                # مخرجات هذا التدقيق (جديد)
```

---

## 4) الوحدات الفعلية (من نماذج قاعدة البيانات)

مجموعات النماذج في `backend/app/models/` تشير إلى الوحدات التالية:

- **الهوية والصلاحيات:** `user`, `user_session`, `revoked_token`, `preference`, `user_preference`, `activity_log`.
- **العملاء والولاء:** `customer`, `member_account`, `loyalty_ledger`, `customer_cancellation_log`.
- **المواعيد والاستقبال:** `appointment`, `appointment_service`, `appointment_status_history`, `waitlist_entry`, `walk_in_queue`, `walk_in_counter`.
- **المبيعات والفواتير:** `invoice`, `invoice_item`, `invoice_payment`, `invoice_counter`, `invoice_adjustment_request`.
- **النقدية والورديات:** `cash_transaction`, `cashbox_account`, `pos_shift`, `cash_settlement_audit`, `cashbox_daily_aggregate`, `cashbox_month_closure`, `month_closure`.
- **الكاشير/الكتالوج:** `service`, `service_category`, `service_session`, `product`, `offer`, `offer_product`, `offer_service`.
- **الموظفون والرواتب:** `employee`, `employee_working_hour`, `employee_presence_log`, `payroll_record`, `salary_advance`, `salary_discharge`, `leave_request`, `attendance`-related models.
- **المصروفات:** `expense`, `expense_category`, `expense_budget`, `expense_edit_request`, `expense_recurring_template`.
- **الموافقات:** `discount_approval_request`, `invoice_adjustment_request`, `expense_edit_request`, `approval_event`.
- **الإعدادات:** `business_settings`, `settings_revision`, `settings_section`, `financial_rule_version`, `runtime_setting`.
- **التقارير والإشعارات:** `daily_rollup`, `report_schedule`, `notification`, `notification_log`, `alert_acknowledgement`.

> التفاصيل العلائقية والفهارس لكل صفحة تُوثَّق داخل تقرير الصفحة نفسها.

---

## 5) الأدوار والصلاحيات

الأدوار المعتمدة (`backend/app/core/roles.py` + `frontend/src/lib/access/roles.ts`):

| الدور | الصفحة الافتراضية |
|---|---|
| OWNER | `/owner` |
| ADMIN | `/owner` |
| MANAGER | `/manager` |
| CASHIER | `/cashier` |
| BARBER | `/barber` |
| ACCOUNTANT | `/accountant` |

الصلاحيات: دور + استثناءات/منح لكل مستخدم عبر `permissions` map (مفتاح الصفحة أو نمطها مثل `/customers/:id`)، تُطبَّق في الواجهة (`hasRoleAccess`) وفي الخادم عبر RBAC dependencies. الواجهة ليست الحارس الوحيد؛ كل endpoint له dependency صلاحيات.

---

## 6) المصادقة والأمان الأساسي

- كلمات مرور Argon2id مع ترقية تلقائية من bcrypt عند أول دخول ناجح.
- JWT قصير العمر (60 دقيقة افتراضيًا) + token versioning + JTI denylist (`revoked_token`).
- TOTP إجباري لأدوار owner/admin/manager بعد فترة سماح 7 أيام.
- Manager approval tokens قصيرة العمر (5 دقائق) للعمليات الحساسة.
- Rate limiting + account lockout (Redis اختياري، وإلا ذاكرة محلية).
- Audit logging عبر `activity_logs` و`approval_events`.
- إعدادات إنتاج صارمة ترفض `SECRET_KEY` ضعيفًا وseed في الإنتاج (`config.py`).

---

## 7) خريطة الصفحات السبع → API → قاعدة بيانات (مستوى الوحدات)

| الصفحة | ملف الصفحة | Feature folder | وحدات API رئيسية (backend) | نماذج/جداول رئيسية | الأدوار |
|---|---|---|---|---|---|
| `/owner` | `pages/owner/ReportsDashboard.tsx` | `features/reports-dashboard` | `owner.py`, `dashboard.py`, `dashboard_core.py`, `reports.py`, `owner_operating.py` | invoices, cash_transactions, appointments, daily_rollup | OWNER |
| `/pos` | `pages/cashier/POS/index.tsx` | `features/pos` | `invoices.py`, `pos_shifts.py`, `sessions.py`, `booking_pos_bridge.py`, `products.py` | invoice, invoice_item, invoice_payment, pos_shift, cash_transaction | CASHIER/MANAGER/OWNER/ADMIN |
| `/reception-board` | `pages/cashier/ReceptionBoard.tsx` | `features/reception` | `reception_board.py`, `walk_in_queue.py`, `waitlist.py`, `appointments.py` | appointment, waitlist_entry, walk_in_queue | CASHIER/MANAGER/OWNER/ADMIN/BARBER |
| `/appointments` | `pages/cashier/Bookings.tsx` | `features/bookings`, `features/appointments`, `features/schedule` | `appointments*.py`, `bookings.py` | appointment, appointment_service, appointment_status_history | CASHIER/MANAGER/OWNER/ADMIN/BARBER |
| `/customers` | `pages/cashier/Customers.tsx` | `features/customers` | `customers*.py` (5 وحدات) | customer, member_account, loyalty_ledger | CASHIER/MANAGER/OWNER/ADMIN/ACCOUNTANT |
| `/invoices` | `pages/cashier/Invoices.tsx` | `features/invoices`, `features/invoice-archive` | `invoices.py`, `invoice_adjustment_requests.py` | invoice, invoice_item, invoice_payment, invoice_adjustment_request | CASHIER/MANAGER/OWNER/ADMIN/ACCOUNTANT |
| `/approvals` | `pages/owner/ApprovalsPage.tsx` | `features/approvals` | `approvals.py`, `discount_approvals.py`, `invoice_adjustment_requests.py`, `expense_edit_requests.py`, `payroll.py` | discount_approval_request, invoice_adjustment_request, expense_edit_request, payroll_record, approval_event | OWNER/ADMIN/MANAGER/ACCOUNTANT |

> الخريطة الكاملة التفصيلية (Component → Hook → API → Service → Table → Permission → Test) لكل صفحة تُبنى داخل تقرير الصفحة.

---

## 8) الاختبارات وCI

- **الخادم:** pytest مع `conftest.py`، 181 ملف اختبار، اختبارات concurrency وSQLite/Postgres، ملف `locustfile.py` للتحميل.
- **الواجهة:** Vitest (`vitest.config.ts`)، Playwright للوصولية (`playwright.a11y.config.ts`) واللقطات البصرية (`playwright.visual.config.ts`) والـ smoke.
- **CI:** `.github/workflows/ci.yml` (+ `accessibility.yml`, `electron-release.yml`) على GitHub Actions.
- **الحالة الفعلية لكل صفحة** (أي الاختبارات تغطي مكوناتها) تُذكر في تقريرها ولا تُفترض.

---

## 9) ملاحظات الاكتشاف

1. **راوتر مركزي واحد:** كل المسارات والأدوار والتنقل وقائمة البحث في `route-registry.tsx`، والـ `router.tsx` يبني الشجرة منها. هذا يقلل الانحراف بين الحراسة والقوائم، لكنه يحوّل أي خطأ في السجل إلى خطأ عابر لكل التطبيق.
2. **حارسان للصلاحيات:** الواجهة (`RequireAuth` + `hasRoleAccess`) والخادم (RBAC dependencies). أي finding أمني يجب إثباته في الخادم لا في الواجهة فقط.
3. **نمطا جلب بيانات متوازيان:** TanStack Query في بعض الصفحات مقابل `useState/useEffect` يدوي في أخرى. أثر ذلك على الكاش وإعادة الجلب يُقاس لكل صفحة.
4. **الواجهة عربية RTL مع i18n إنجليزي:** أي نص عربي hardcoded في منطق غير ملفات الترجمة مخالفة لـ i18n وتُسجل في تقرير صفحتها.
5. **قاعدة البيانات:** SQLite للتشغيل الفردي وPostgreSQL للإنتاج. أي finding يتعلق بالتزامن (سباقات، أقفال، lost updates) يجب أن يميز أي محرك يتأثر به.
6. **بيانات خارج المشروع:** قاعدة البيانات والمرفقات والفواتير تُخزَّن خارج مجلد المشروع عبر `core/paths.py` (نسخ احتياطي = نسخ هذا المجلد).

---

## 10) خطة التدقيق المقترحة (7 صفحات)

**الترتيب المقترح:**

1. `/approvals` — أعلى مخاطر الحوكمة المالية (قرارات خصم/تعديل/راتب).
2. `/invoices` — المستند المالي الرسمي (ترقيم، تعديل، طباعة).
3. `/pos` — تدفق مبيعات مباشر + نقدية وردية + idempotency.
4. `/customers` — بيانات PII وتكرار/دمج/أرشفة.
5. `/appointments` — سباقات الحجز وتعارض المواعيد.
6. `/reception-board` — طابور تشغيلي لحظي.
7. `/owner` — قراءة فقط مجمعة؛ الأقل خطرًا مباشرًا لكنه يكشف أخطاء التجميع.

**المخرجات:** `AUDIT_V3.1/PAGE_AUDITS/<page>.md` لكل صفحة بالقالب الـ18 قسمًا، ثم تقرير موحّد `MODERNIZATION_ROADMAP.md` يجمع الأولويات والجهد والاعتماديات.

**بوابة الموافقة:** لا تنفيذ لإعادة تصميم أو إصلاح قبل اعتماد المستخدم. التقارير فقط حتى إشعار آخر.
