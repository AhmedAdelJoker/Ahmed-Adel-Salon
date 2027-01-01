# IMPLEMENTATION BATCH 21 — Ticket → appointment link (REC-05, backend half)

**التاريخ:** 2026-12-16
**الاعتماد:** قرار المستخدم: **ربط التذكرة بالموعد** (walk_in_queue مصدر الدخول، والتحويل يصل الموعد/الجلسة).
**النطاق:** تحويل تذكرة الطابور إلى جلسة POS — بدون migration.

---

## 1) السبب الجذري

`convert_queue_to_session` كان يفتح `ServiceSession` عارية: `appointment_id=None`، بلا بنود خدمة، وبلا ربط بأي موعد. النتيجة أن التذكرة تختفي من الطابور ولا تدخل عالم المواعيد/الفاتورة، والـ POS يحمل عربة فارغة.

## 2) التغييرات (3 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/services/session_service.py` | عند التحويل: إنشاء `Appointment` (العميل + الخبير المعيَّن، تاريخ/وقت بدء الخدمة بتوقيت الصالون، `status=in_progress`، `booking_source=walk_in`)، وبند `AppointmentService` من خدمة التذكرة بسعر ومدة الخدمة، ثم `ServiceSession` مرتبطة بالموعد، وربط عكسي `appointment.session_id`. الروابط: `queue.converted_session_id` ↔ `session.appointment_id` ↔ `appointment.session_id` — لا حاجة لعمود جديد. |
| `backend/app/api/v1/endpoints/walk_in_queue.py` | استجابة التحويل تعيد `appointment_id` أيضًا. |
| `backend/tests/test_walk_in_conversion.py` **(جديد)** | تحويل ناجح: موعد `walk_in` بحالة in_progress، بند خدمة بسعر 80، جلسة مرتبطة بالطرفين، والتذكرة converted. وتعيين غير موجود → 400. |

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_walk_in_conversion.py` | **2 passed** |
| انحدار: `test_appointments.py test_frontdesk_wave_fixes.py test_walk_in_conversion.py` | **31 passed** |
| إعادة إنشاء وتشغيل `test_waitlist_conversion.py` (كان قد رجع/اختفى في البيئة) | **3 passed** |

## 4) ملاحظة بيئية

تكرر رجوع ملفات لحالتها السابقة أثناء الجلسة (آخرها `waitlist.py` و`test_waitlist_conversion.py`). أُعيد تطبيق تعديلات الدفعة 15 والتحقق منها وتشغيل اختباراتها بنجاح قبل تسليم هذه الدفعة. توجد عمليات مزامنة/جلسات خارجية على المجلد.

## 5) المتبقي من REC-05 (نصف الواجهة)

إجراءات الطابور غير موجودة في اللوحة (عرض فقط): نداء، تعيين، بدء خدمة، تحويل، إلغاء. الـ backend جاهز لها كلها. إضافتها دفعة واجهة قادمة.

## 6) التراجع

```powershell
git checkout -- backend/app/services/session_service.py `
  backend/app/api/v1/endpoints/walk_in_queue.py
Remove-Item backend/tests/test_walk_in_conversion.py
```
