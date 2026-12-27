# IMPLEMENTATION BATCH 10 — Cancelled-appointments purge (APPT-08)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** تأمين `POST /appointments/cleanup-cancelled`: بوابة Owner، تأكيد صريح، حماية المراجع المالية/التشغيلية، تدقيق، وحذف أبناء الصف في نفس المعاملة.

---

## 1) السبب الجذري

- البوابة كانت `require_cashier_manager_owner` — أي كاشير/مدير يمكنه حذف صفوف حذفًا صلبًا نهائيًا.
- الحذف الجماعي `DELETE FROM appointments WHERE cancelled AND updated_at <= cutoff` كان:
  - يفشل 500 عند وجود فاتورة أو بنود خدمة (FK بلا ondelete)،
  - أو يمحو سجل الحالة (`appointment_status_history` ON DELETE CASCADE) دون أثر تدقيقي للعملية نفسها.
- لا تأكيد ولا سجل نشاط.

## 2) التغييرات (3 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/appointments.py` | البوابة `require_owner` (owner/admin)؛ `confirm=true` إجباري وإلا 400؛ كتابة ActivityLog بالنتيجة؛ الاستجابة تعيد `deleted` و`skipped`. |
| `backend/app/services/cleanup_service.py` | يعيد `{"deleted","skipped"}`؛ يستبعد أي موعد مرتبط بفاتورة أو جلسة خدمة أو قيد قائمة انتظار محوَّل؛ يحذف `appointment_services` و`appointment_status_history` صراحةً ضمن نفس المعاملة (لأن الحذف الجماعي لا يشغّل ORM cascades، وSQLite لا يفرض FKs افتراضيًا)؛ لا commit داخل الخدمة — الـ endpoint يكتب التدقيق ويكمل المعاملة.
| `backend/tests/test_appointment_cleanup.py` **(جديد)** | 3 اختبارات: الكاشير 403، owner بدون تأكيد 400، ودفعة كاملة: يحذف اليتيم وأبناءه فقط، يبقي صاحب الفاتورة والجلسة، ويكتب صف تدقيق واحد. |

**لم يُنفذ:** الأرشفة الناعمة للمواعيد — تتطلب عمودًا/ترحيلًا وتصفيةً في كل استعلامات وتقارير المواعيد؛ الحذف المقيّد بالأيتام هو الحل الآمن دون تغيير schema. تُطرح كبند مستقل عند الحاجة.

**العقد تغيّر:** الـ endpoint كان يعيد `{"message"}` فقط؛ لا يوجد أي مستهلك في الواجهة أو الجدولة (تم البحث)، لذلك التغيير آمن.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_appointment_cleanup.py` | **3 passed** |
| انحدار: `test_appointment_cleanup.py + test_appointments.py` | **17 passed** |

## 4) التراجع

```powershell
git checkout -- backend/app/services/cleanup_service.py `
  backend/app/api/v1/endpoints/appointments.py
Remove-Item backend/tests/test_appointment_cleanup.py
```

لا تغييرات schema ولا بيانات.
