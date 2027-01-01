# PROJECT DISCOVERY — وحدة الحلاق (Barber Suite) + /settings

> **الوضع:** READ-ONLY، تقرير فقط — لم يُعدَّل أي كود أو قاعدة بيانات.
> **التاريخ:** 2026-12-16
> **النطاق:** `/barber`، `/barber/workstation`، `/barber/clients`، `/barber/earnings`، `/barber/availability`، `/barber/profile`، `/barber/bookings`، `/barber/requests`، `/settings`
> **المرجع:** MASTER ERP AUDIT & REDESIGN PROMPT V3.1 (مُكيَّفًا لهذا المشروع: صالون/حلاقة، ليس مصنع UPVC — الوحدات المذكورة في البروميت لا وجود لها هنا، والفحص مبني على الموجود فعليًا).

---

## 1. البيئة الحية

| البند | الحالة |
|---|---|
| الواجهة `http://localhost:5173` | يعمل (HTTP 200) |
| الخادم `http://localhost:8000` | يعمل (HTTP 200، نسختا uvicorn) |
| قاعدة البيانات | `DATABASE_URL=sqlite:///./salon_pro.db` — ملف `backend/salon_pro.db` **فارغ (0 بايت)** في النسخة الحالية من مجلد العمل؛ نسخة التوزيع المحمولة `backend/dist/SalonProData/data/salon_pro.db` تحتوي مستخدم `admin` فقط. |
| مستخدم حلاق في قاعدة التطوير | **غير موجود** (لا `e2e_barber` في `scripts/seed_e2e_users.py` — الموجود `e2e_cashier` و`e2e_accountant` فقط) |
| لقطات حية لصفحات الحلاق | **غير متاحة** — تتطلب تسجيل دخول بحساب حلاق، وإنشاؤه عملية كتابة على قاعدة البيانات وهي ممنوعة في مرحلة الفحص (البند 3.2 من البروميت). تُعوَّض بمواصفات Wireframe نصية + ملفات HTML للمقترحات في `mockups/`. |

> **ملاحظة تشغيلية (تحتاج قرارًا):** إن أردت لقطات حية لاحقًا، أدر `python scripts/seed_e2e_users.py` بعد إضافة حساب `e2e_barber` — وهذا تنفيذ خارج مرحلة الفحص.

## 2. خريطة الحزمة (Modules Map)

```
frontend/src/pages/barber/            frontend/src/features/               backend/app/api/v1/endpoints/
├── BarberDashboard.tsx      (169 س)  ├── barber-dashboard/ (hook+5 comps)  ├── barber.py            (22 مسارًا، ~1680 سطرًا)
├── BarberWorkStation.tsx    (310 س)  ├── barber-workstation/ (hook+4 comps) ├── barbers.py          (5 مسارات)
├── BarberClients.tsx        (395 س)  ├── barber-bookings/  (hook+4 comps)   ├── barber_presence*.py (حضور/إجازات/جزاءات — facade + 6 وحدات)
├── BarberEarnings.tsx       (655 س)  ├── barber-profile/   (3 tabs+types)   ├── payroll.py          (/payroll/mine)
├── BarberAvailability.tsx   (471 س)  └── (BarberSchedule داخل dashboard)    ├── profile.py / preferences.py / auth.py  (/settings)
├── BarberProfile.tsx        (292 س)
├── BarberBookings.tsx       (123 س)
└── BarberRequests.tsx       (364 س)
```

**الخلاصة:** 8 صفحات حلاق (~2,775 سطرًا) + صفحة إعدادات شخصية مشتركة (~608 سطرًا). الخادم: `barber.py` وحده أكبر ملف في النطاق (~1680 سطرًا، 22 نقطة نهاية) — مرشح للتقسيم كما فُعل مع `barber_presence` سابقًا.

## 3. خريطة Page → API → DB → الصلاحيات

| الصفحة | المسارات الأساسية | الجداول | بوابة الخادم |
|---|---|---|---|
| `/barber` | `GET /barber/stats` · `GET /barber/queue` · `GET /barber/earnings-summary` · `GET /barber/performance` · `GET /barber/schedule` · `POST /barber/update-status/{id}` · `GET /payroll/expected-net` | appointments, invoices, employee_presence_logs, salary_advances, business_settings | `require_barber_or_manager` |
| `/barber/workstation` | `GET /barber/queue` · `GET /barber/appointments/{id}` · `POST /barber/update-status/{id}` · `POST /barber/appointments/{id}/tip` | appointments, appointment_services | `require_barber_or_manager` + `_assert_appointment_access` |
| `/barber/clients` | `GET/POST /barber/clients` · `PUT /barber/clients/{id}` | customers, appointments | `require_barber_or_manager` (PUT: مشرفون فقط `_SUPERVISOR_ROLES`) |
| `/barber/earnings` | `GET /barber/earnings-summary` · `GET /barber/commissions` · `GET /barber/earnings-chart` · `GET /payroll/mine` · `GET /exports/payroll/{id}/pdf` | invoices, month_closures, payroll_records | `require_barber_or_manager` / `require_any_staff` |
| `/barber/availability` | `GET/POST /barber/working-hours` · `GET/POST/PUT/DELETE /barber/time-off` | employee_working_hours, **employee_time_off** | `require_barber_or_manager` |
| `/barber/profile` | `GET/PUT /barbers/{id}` · `POST /barbers/upload-image` · `GET/PUT /barber/notification-settings` · `POST /auth/change-password` | employees, users, preferences | `require_any_staff` (قراءة) / `require_barber_or_manager` (كتابة) |
| `/barber/bookings` | `GET /barber/calendar` · `POST /barber/update-status/{id}` | appointments | `require_barber_or_manager` |
| `/barber/requests` | `GET/POST /barber-presence/leaves` · `GET /barber-presence/penalties` | **leave_requests**, attendance_penalties | `require_any_staff` + scope ذاتي للحلاق |
| `/settings` | `GET/PUT /profile` · `POST /profile/avatar` · `POST /auth/change-password` · `GET/PUT /preferences` · 2FA | users, preferences, employees | `get_current_active_user` |

## 4. الأنظمة المتوازية المكتشفة (جذر مشكلة الدمج)

1. **نظاما إجازتان متنافسان:**
   - `employee_time_off` (أيام مفردة، بلا موافقة، بلا نوع حقيقي) عبر `/barber/time-off` → صفحة **جدولي**.
   - `leave_requests` (مدى تواريخ + نوع + حالة pending/approved/rejected + منع التداخل + سجل نشاط) عبر `/barber-presence/leaves` → صفحة **طلباتي**.
2. **سطحان للإعدادات الشخصية:** `/barber/profile` (بروفايل + كلمة مرور + مظهر + إشعارات) و`/settings` (نفس الأربعة تقريبًا + بحث + حماية تعديلات + 2FA). صفحة `/settings` أصلًا تدعم `isBarber`.
3. **ثلاثة أسطح مواعيد للحلاق:** `/barber` (تبويب طابور + تبويب جدول يوم واحد)، `/barber/bookings` (قائمة + تقويم)، و`/appointments` الموحّد (مسموح للحلاق في `route-registry.tsx:391` — والنطاق على الخادم صحيح: حلاق يرى حجوزاته فقط `appointments.py:756`).
4. **مفهوما "ساعات عمل" متشابهان:** ساعات المتجر (`business_settings.working_hours` يعرضها تبويب "جدولي" في اللوحة) مقابل ساعات الحلاق نفسه (`employee_working_hours` يحررها `/barber/availability`).
5. **نظاما عملاء:** `GET /barber/clients` (عملاء الحلاق من حجوزاته) مقابل `/customers` (دفتر المتجر) — القراءة متقاطعة (نفس جدول `customers`) لكن `POST /barber/clients` ينشئ السجل بلا ربط بالحلاق، فلا يظهر في قائمته حتى يحدث له موعد.

## 5. الاختبارات الموجودة (للسياق)

- Backend: `test_barber_dashboard.py` (شامل: معدل عمولة 0، صلاحيات "ملكي"، انتقالات حالة)، `test_barbers_staff_picker.py`، `test_barber_commission_status.py`، `test_leaves.py`، `test_working_hours.py`، `test_profile_update.py`، `test_personal_settings_hardening.py`.
- Frontend: `barberProfileI18n.test.tsx`، `barberStatus.test.ts` (مرآة جدول الانتقالات)، اختبارات settings (11 اختبارًا حسب `AUDIT_V3.1_MANAGER_SETTINGS/PAGE_AUDITS/settings.md`).
- **فجوة:** لا اختبارات لـ `BarberWorkStation`، `BarberAvailability`، `BarberClients`، `BarberEarnings`، `BarberBookings`، `BarberRequests` (لا وحدة ولا E2E).

## 6. أول صفحة يُنصح بفحصها ولماذا

**`/barber/workstation`** — قلب التشغيل اليومي (بدء/إنهاء/إلغاء الخدمة + مؤقّت + بقشيش)، وفيها أكثر مخاطر فقدان البيانات (منتجات وملاحظات لا تُحفظ) وأكبر ثغرة تدفق (المجموع المعروض لا يطابق المُرسل). تليها مباشرة `/barber/profile` لثغرة عمولة الحلاق (الحرجة ماليًا).

## 7. مخرجات الفحص

- `PAGE_AUDITS/` — تقرير مستقل لكل صفحة (9 ملفات) بقالب البروميت البند 17.
- `PAGE_CONSOLIDATION_ANALYSIS.md` — الدمج/الحذف المطلوب من المستخدم.
- `MODERNIZATION_ROADMAP.md` — الأولويات والدفعات وبوابات الموافقة.
- `mockups/barber-designs.html` — تصوران A/B للسطح الموحد المقترح.

**بوابة الموافقة:** لا تنفيذ قبل اعتماد المستخدم (البند 5.8).
