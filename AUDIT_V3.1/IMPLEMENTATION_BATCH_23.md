# IMPLEMENTATION BATCH 23 — Walk-in ticket entry from the UI (REC-05 front door)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** واجهة لوحة الاستقبال — إنشاء تذكرة طابور من الشاشة بدل الاعتماد على الـ API.

---

## 1) السبب الجذري

بعد دفعات REC-05 السابقة أصبح الطابور قابلًا للإدارة، لكنه بلا مصدر في الواجهة: لا شيء ينشئ تذكرة، فيبقى الطابور فارغًا ما لم يُدخل عبر API. «تسجيل عميل سريع» ينشئ موعدًا مباشرًا (`fast-walkin`) وليس تذكرة.

## 2) التغييرات (8 ملفات)

| الملف | التغيير |
|---|---|
| `frontend/src/features/reception/api.ts` | `createWalkInTicket(payload)` + نوع `WalkInTicketPayload`. |
| `frontend/src/features/reception/components/WalkInTicketDialog.tsx` **(جديد)** | حوار: اسم العميل*، الهاتف*، خدمة اختيارية، خبير مطلوب اختياري، ملاحظة. لا يرسل قبل الاسم والهاتف، ويطبع القيم بعد trim. |
| `frontend/src/features/reception/components/ReceptionHeader.tsx` | زر «تذكرة طابور» لأدوار الاستقبال/الإدارة فقط، بجانب «تسجيل عميل سريع». |
| `frontend/src/features/reception/index.ts` | تصدير الحوار. |
| `frontend/src/pages/cashier/ReceptionBoard.tsx` | حالة الحوار + `handleCreateTicket` (توست، تحديث اللوحة) + جلب الخدمات عبر `useServices` + تمرير `onNewTicket` في نمط العرض ونمط الخطأ. |
| `frontend/src/i18n/locales/{ar,en}/reception.json` | مفاتيح `board.walkin_dialog_*` و`board.new_ticket` و`walkin_created`. |
| `frontend/src/test/walkInTicketDialog.test.tsx` **(جديد)** | اختباران: زر الحفظ معطّل بدون بيانات؛ الإرسال يعيد `{customer_first_name, customer_phone, service_id, requested_barber_id, queue_note}` بالقيم المطبَّعة. |

**ملاحظة:** الخادم يشترط وردية مفتوحة لإنشاء التذكرة (`get_current_active_shift`)، فحوار بلا وردية يعرض خطأ الخادم الواضح.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `vitest` على 6 ملفات استقبال (الطابور، الحوار، اللوحة، الأعمدة، الريأكتيف، الحرس) | **27 passed** |
| `eslint` على ملفات الدفعة | بلا أخطاء |

**ملاحظة typecheck:** الخطأ الوحيد المتبقي في `tsc` هو `barber-dashboard/components/QueueTab.tsx:99` (JSX غير مغلق) — ملف خارج نطاق الدفعة.

## 4) المتبقي
- توحيد نقطتي الدخول («تسجيل عميل سريع» و«تذكرة طابور») قرار تدفق: هل تُلغى إحداهما؟
- Rate limits على مسارات العملاء.

## 5) التراجع

```powershell
git checkout -- frontend/src/features/reception/api.ts `
  frontend/src/features/reception/components/ReceptionHeader.tsx `
  frontend/src/features/reception/index.ts `
  frontend/src/pages/cashier/ReceptionBoard.tsx `
  frontend/src/i18n/locales/ar/reception.json `
  frontend/src/i18n/locales/en/reception.json
Remove-Item frontend/src/features/reception/components/WalkInTicketDialog.tsx
Remove-Item frontend/src/test/walkInTicketDialog.test.tsx
```
