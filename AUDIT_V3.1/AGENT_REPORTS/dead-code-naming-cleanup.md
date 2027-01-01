# تنظيف الكود الميت وتصحيح التسمية — APPT-27 · OWNER-24 · OWNER-29

**التاريخ:** 2026-12-21 · **النطاق:** `appointments.md` (APPT-27)، `owner-dashboard.md` (OWNER-24، OWNER-29).
**القواعد المُتبعة:** لا migrations، لا git، لا تثبيت حزم، لا dev servers، لا Playwright. كل الادعاءات تحققت من القرص بعد التعديل.

## الحصيلة

| المعرّف | الحالة | ما تم |
|---|---|---|
| APPT-27 | **fixed** | حُذف `scheduling_service.py` بعد تأكيد عدم وجود أي مستورد إنتاجي (بما في ذلك الاستيراد الديناميكي). المستورد الوحيد كان اختبارًا مخصّصًا للدالة نفسها، فحُذف معها. حُذف `isBookingLate` و`useAppointmentSummary` بعد تأكيد عدم استخدامهما. |
| OWNER-24 | **fixed** | صُحّح تعليق `report_cache.py:15-18` ليطابق التنفيذ الفعلي (TTL + إبطال write-through عند commit). |
| OWNER-29 | **fixed** | أُعيدت تسمية `require_owner_or_manager` إلى `require_owner_manager_or_accountant` في 30 ملفًا (28 تطبيقيًا + اختبارَين) بلا أي تغيير في الأدوار أو الدلالة. الجزء النوعي (`Employee` → `User`) كان مصححًا سابقًا ولم يُعَد. |

## APPT-27 — الكود الميت

### التحقق على القرص

- `backend/app/services/scheduling_service.py` ليس مستوردًا في أي كود إنتاجي: `grep` شامل في `backend/` (و`importlib`/`__import__`/`import_module` فُحصت أيضًا) لم يجد سوى تعليقين وإشارة واحدة في اختبار.
- المستورد الوحيد: `backend/tests/test_working_hours.py:24` + الاختبار `test_get_available_time_slots_returns_empty_for_closed_day` (السطور 448-456) الذي يختبر الدالة نفسها فقط. لا اختبار آخر يعتمد عليها.
- `isBookingLate`: معرّفة ومُعادة في `useBookingActions.ts:236-250,443` فقط — لا مستهلك في أي مكوّن أو اختبار.
- `useAppointmentSummary` (+ `AppointmentSummary` + مفتاح `QUERY_KEYS.appointmentSummary`): لا مستهلك في `frontend/src` كله. (واجهة `AppointmentSummary` المتبقية في `operational-reports` نوع مختلف ومستخدم.)

### التغييرات

| الملف | التغيير |
|---|---|
| `backend/app/services/scheduling_service.py` | **حُذف** (71 سطرًا). |
| `backend/tests/test_working_hours.py` | حُذف الاستيراد والاختبار المخصّصان للدالة المحذوفة. |
| `backend/app/services/booking_scheduler.py` | حُدّث تعليق يشير إلى `scheduling_service.get_available_time_slots` (الالتفاف `{time, available}` يتم الآن في endpoint المواعيد). |
| `backend/app/api/v1/endpoints/barber_common.py` | حُدّث تعليق مصدر الحالات لئلا يشير إلى وحدة محذوفة. |
| `frontend/src/features/bookings/hooks/useBookingActions.ts` | حُذف `isBookingLate` ومدخلها في return. |
| `frontend/src/hooks/useAppointments.ts` | حُذف `useAppointmentSummary` و`AppointmentSummary` ومفتاح `appointmentSummary`. |

## OWNER-24 — توثيق `report_cache`

السلوك الفعلي (`report_cache.py:81-149`): مستمعو SQLAlchemy على الجلسة يضعون علمًا عند flush يمسّ جدولًا ماليًا، ثم `after_commit` ينفّذ `clear()`؛ `after_rollback` يزيل العلم. التعديل على السطور 15-19:

> **TTL plus write-through invalidation.** Entries expire after their TTL, and any commit that touched a money table clears the whole cache (see the ORM session listeners below), so a sale shows up in the next report instead of waiting out the TTL. Read-only requests never clear anything, and `clear()` stays available for tests and manual invalidation.

## OWNER-29 — إعادة التسمية

`backend/app/api/deps.py:37`:

```python
require_owner_manager_or_accountant = require_roles("admin", "owner", "manager", "accountant")
```

- الأدوار لم تتغير: `admin, owner, manager, accountant` (وكذلك alias القراءة `require_cashier_manager_owner` بقي كما هو).
- حُدّثت كل الاستيرادات والاستخدامات والتعليقات في `backend/app` و`backend/tests`: 131 موضعًا في 30 ملفًا، والتحقق بعد التعديل: **لا وجود للاسم القديم**.
- الملفات: `deps.py`، `approvals.py`، `attendance.py`، `barber_availability.py`، `barber_presence_common.py`، `barber_presence_leaves.py`، `barber_presence_penalties.py`، `barber_presence_register.py`، `business_settings.py`، `customers_archive.py`، `dashboard.py`، `employee_reports.py`، `expenses/ledger.py`، `expenses/recurring.py`، `expenses/shared.py`، `exports.py`، `financial_rules.py`، `imports.py`، `member_public.py`، `owner.py`، `owner_operating.py`، `payroll.py`، `pos_shifts.py`، `reminders.py`، `report_schedules.py`، `salary_advances.py`، `salary_discharge.py`، `shop_settings.py`، `tests/test_attendance_engine.py`، `tests/test_working_hours.py`.

## الاختبارات

| الأمر | النتيجة |
|---|---|
| `pytest` لـ 17 ملفًا: كل `test_appointment*`، `test_bookings`، `test_booking_slot_integrity`، `test_scheduler_single_flight`، `test_authorization_audit`، `test_working_hours` | **145 passed** (44.8s) |
| `npx vitest run` لـ 9 ملفات: `appointmentsBoardCore`، `appointmentsOptimistic`، `appointmentsPagination`، `appointmentOfflineQueue`، `appointmentDetailDrawer`، `bulkActionBar`، `waitlistPanel`، `queryKeys`، `appointmentTemplatesVersion` | **46 passed / 9 ملفات** |
| `npx tsc --noEmit` | **نجح، exit 0** |

## التراجع (Rollback)

لا migrations ولا تغييرات مخطط، فالتراجع بإعادة الملفات من git:

1. `git checkout -- backend/app/services/scheduling_service.py` (أو إعادة الملف من النسخة الأصلية) + إعادة الاستيراد والاختبار في `test_working_hours.py`.
2. إعادة الاسم القديم: استبدال `require_owner_manager_or_accountant` بـ `require_owner_or_manager` في الملفات الثلاثين نفسها (تحويل نصي عكسي فقط؛ لا تغيير سلوكي).
3. `git checkout -- backend/app/services/report_cache.py` لإعادة التوثيق القديم.
4. الواجهة: `git checkout -- frontend/src/features/bookings/hooks/useBookingActions.ts frontend/src/hooks/useAppointments.ts`.

معيار إعادة النشر: نجاح الاختبارات أعلاه + `tsc` بعد أي تراجع.
