# IMPLEMENTATION BATCH 9 — Public booking race (APPT-03)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** إغلاق نافذة السباق في الحجز العام + ترجمة تعارض السلوت إلى 409 على SQLite وPostgreSQL.

---

## 1) السبب الجذري

1. **auto-assign بلا قفل:** مسار الحجز العام دون اختيار حلاق كان يقرأ إشغال الكراسي (استعلام قراءة فقط) ثم يُدرج — طلبان متزامنان يختاران نفس الكرسي. مسار الحلاق المحدد كان يقفل صفه بالفعل، أما التوزيع التلقائي فلا.
2. **`commit` بلا ترجمة:** عند تصادم فريد على `uq_appointments_barber_slot` كان `IntegrityError` يخرج 500 للعميل بدل 409.
3. **اكتشاف ناقص على SQLite:** `is_slot_unique_violation` كان يبحث عن اسم الفهرس `uq_appointments_barber_slot`، وSQLite لا يذكر الاسم بل الأعمدة (`UNIQUE constraint failed: appointments.barber_id, ...`) → حتى مسار الموظفين على SQLite كان يمكن أن يرى 500 بدل 409.

## 2) التغييرات (3 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/booking_public.py` | قبل `auto_assign_barber`: قفل صفوف كل الكراسي المرشحة بترتيب `id` تصاعدي (منع deadlocks) — نفس قفل مسار الحلاق المحدد. وحول `flush/commit` للحجز: تحويل `IntegrityError` عبر `translate_slot_integrity_error` بدل 500. |
| `backend/app/services/appointments/slot_rules.py` | `is_slot_unique_violation` يطابق اسم الفهرس (Postgres) **أو** قائمة الأعمدة (SQLite). |
| `backend/tests/test_public_booking_race.py` **(جديد)** | يحاكي القراءة القديمة (probe يقول «متاح» والكرسي محجوز) ويتأكد من: استجابة 409 بكود `APPOINTMENT_SLOT_CONFLICT`، وعدم إنشاء أي موعد ثانٍ. |

**ملاحظة:** على SQLite لا توجد أقفال صفوف؛ الفهرس الفريد + الترجمة هو الحاجز الفعلي، والاختبار يثبته. على PostgreSQL القفل يمنع التصادم قبل الإدراج.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_public_booking_race.py` | **1 passed** |
| انحدار: `test_appointments.py test_appointment_slot_safety.py test_frontdesk_wave_fixes.py test_appointment_transition_permissions.py` | **49 passed** |

## 4) التراجع

```powershell
git checkout -- backend/app/api/v1/endpoints/booking_public.py `
  backend/app/services/appointments/slot_rules.py
Remove-Item backend/tests/test_public_booking_race.py
```

لا تغييرات schema ولا بيانات.

## 5) ملاحظة بيئية

تكرر رجوع ملفات للحالة السابقة أثناء العمل (`slot_rules.py` هذه المرة، وسابقًا `customers.py` وملفات ترجمة/اختبارات و`BATCH_6.md`). أُعيد التطبيق وتأكدت من المحتوى على القرص قبل الاختبار الناجح. توجد عمليات OpenCode/node متعددة على الجهاز قد تكون مصدر استعادة الملفات.
