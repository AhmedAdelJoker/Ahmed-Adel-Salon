# IMPLEMENTATION BATCH 8 — Booking source (APPT-01) + repair of a broken schema import

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** كتابة `booking_source` الصحيح من منتِجي الحجز، وإصلاح استيراد مكسور موجود مسبقًا في شجرة العمل كان يمنع تشغيل الخادم.

---

## 1) APPT-01 — `booking_source` لا يُكتب أبدًا `online`/`walk_in`

### السبب الجذري
- الحجز من الموقع العام (`booking_public.py`) كان ينشئ `Appointment` بدون المصدر، فيأخذ الافتراضي `shop` — كل حجوزات أونلاين تبدو مبيعات مباشرة، وتبويب/إحصاء «أونلاين» صفر دائمًا.
- الـ fast walk-in (الاستقبال) كان يمرّر `payload.booking_source` الافتراضي `shop`، رغم أن المسار نفسه مخصص للدخول المباشر، وشارة walk-in تُحسب من نفس الحقل فتبقى خاطئة.

### التغييرات (5 ملفات)
| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/booking_public.py` | الحجز العام يُنشأ بـ `booking_source="online"`. |
| `backend/app/schemas/appointment.py` | افتراضي `AppointmentFastWalkinCreate.booking_source` = `walk_in`. |
| `backend/app/api/v1/endpoints/appointments.py` | مسار `fast-walkin` يستخدم `walk_in` كافتراضي (مع إبقاء تمرير قيمة صريحة إن أُرسلت). |
| `backend/tests/test_fast_walkin.py` | تأكيد أن الاستجابة `booking_source == "walk_in"`. |
| `backend/tests/test_appointments.py` | تأكيد أن حجز `/public/booking` يُخزَّن `online` في قاعدة البيانات. |

**لم يُغيَّر:** تحويل قيد قائمة الانتظار (`waitlist.py:278`) ما زال `shop`: القيد قد يكون هاتفيًا أو حضوريًا، وتصنيفه يحتاج قرارًا؛ لم أدّعِ أنه walk-in.
**قيمة القاعدة:** العمود بقيد `booking_source IN ('shop','online','walk_in')` (أو NULL) — القيم الجديدة داخلة ضمن القيد.

---

## 2) إصلاح عابر (ليس من التدقيق) — استيراد مكسور

`backend/app/schemas/employee.py` في شجرة العمل كان قد فقد `EmployeeArchiveRequest` وأُدخل مكانه `EmployeeStaffPicker`، بينما `employees.py` و`hr/employee_service.py` ما زالا يستوردانه → **الخادم كله لا يعمل** (`ImportError`). أُعيد إعلان الكلاس المفقود فقط أمام docstringه الأصلي، دون تغيير محتوى `EmployeeStaffPicker`. هذا ليس ضمن APPT-01 لكنه كان لازمًا لتشغيل أي اختبار.

---

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_fast_walkin.py test_appointments.py test_appointment_integrity_constraints.py test_frontdesk_wave_fixes.py` | **40 passed** |
| `pytest test_public_member_auth.py` | **6 passed** |

## 4) التراجع

```powershell
git checkout -- backend/app/api/v1/endpoints/booking_public.py `
  backend/app/schemas/appointment.py `
  backend/app/api/v1/endpoints/appointments.py `
  backend/tests/test_fast_walkin.py `
  backend/tests/test_appointments.py
# إصلاح الاستيراد العابر:
git checkout -- backend/app/schemas/employee.py
```

> تنبيه: التراجع عن `schemas/employee.py` يعيد حالة شجرة العمل المكسورة السابقة.
