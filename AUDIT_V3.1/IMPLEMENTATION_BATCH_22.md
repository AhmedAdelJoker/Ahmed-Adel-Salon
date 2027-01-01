# IMPLEMENTATION BATCH 22 — Walk-in queue actions on the board (REC-05, UI half)

**التاريخ:** 2026-12-16
**الاعتماد:** قرار المستخدم «ربط التذكرة بالموعد» + استمرار التنفيذ.
**النطاق:** واجهة لوحة الاستقبال — إدارة كاملة لتذاكر الطابور بدل العرض فقط.

---

## 1) السبب الجذري

تذاكر walk-in كانت تُعرض كنصوص فقط: لا نداء، لا تعيين، لا بدء خدمة، لا تحويل، لا إلغاء — رغم وجود كل هذه العمليات في الخادم. عمليًا كان الطابور غير قابل للتشغيل من الواجهة.

## 2) التغييرات (8 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/walk_in_queue.py` | التسلسل يعيد `requested_employee_id` و`assigned_employee_id` (كانا غائبين رغم أن نوع الواجهة يعرّفهما). |
| `frontend/src/features/reception/api.ts` | دوال HTTP الخمس: `callWalkInTicket`، `assignWalkInTicket`، `startWalkInService`، `convertWalkInTicket`، `cancelWalkInTicket`. |
| `frontend/src/features/reception/components/WalkInQueuePanel.tsx` **(جديد)** | بطاقة لكل تذكرة: رقم التذكرة، العميل، الخدمة، حالة، الخبير المعيَّن، وأزرار حسب الحالة: نداء (waiting)، تعيين خبير (dropdown)، بدء الخدمة (called)، تحويل إلى جلسة (called/in_service، معطّل بدون خبير)، إلغاء. الشريط لا يظهر لمن لا يملك صلاحية إدارة الطابور. |
| `frontend/src/features/reception/index.ts` | تصدير المكوّن من الـ barrel. |
| `frontend/src/pages/cashier/ReceptionBoard.tsx` | استبدال القسم النصي بالمكوّن + معالجات تنفيذ/توست/تحديث، وتحويل الطابور بقى يغذي POS عبر الجلسة المرتبطة بالموعد. |
| `frontend/src/i18n/locales/{ar,en}/reception.json` | مفاتيح `board.walkin_*` للإجراءات والرسائل. |
| `frontend/src/test/walkInQueuePanel.test.tsx` **(جديد)** | 5 اختبارات: أزرار الانتظار، النداء/التحويل مع خبير، تعطيل التحويل بلا خبير، إخفاء الإجراءات بلا صلاحية، وعدم رسم المكوّن لطابور فارغ. |

**حارس الصلاحية:** `canAssignBarber` (كاشير/مدير/مالك/أدمن) — نفس بوابة الخادم `require_cashier_manager_owner`. الحلاق يرى الطابور للقراءة فقط.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `vitest walkInQueuePanel + receptionBoard + receptionBoardColumn + receptionBoardRealtime + receptionActionGuard` | **25 passed** |
| `pytest test_walk_in_conversion.py` | **2 passed** |
| `eslint` على ملفات الدفعة | بلا أخطاء |

**ملاحظة typecheck:** `tsc --noEmit` يفشل حاليًا في `frontend/src/features/barber-dashboard/components/QueueTab.tsx:99` (JSX غير مغلق) — ملف خارج نطاق الدفعة، لم يُلمس.

## 4) المتبقي
- إدخال التذاكر من الواجهة: «تسجيل عميل سريع» ما زال ينشئ موعدًا مباشرًا (`fast-walkin`)؛ تحويله إلى إنشاء تذكرة طابور قرار تدفق يحتاج اعتمادًا لأنه يغيّر مسار الاستقبال اليومي.
- Rate limits على مسارات العملاء.

## 5) التراجع

```powershell
git checkout -- backend/app/api/v1/endpoints/walk_in_queue.py `
  frontend/src/features/reception/api.ts `
  frontend/src/features/reception/index.ts `
  frontend/src/pages/cashier/ReceptionBoard.tsx `
  frontend/src/i18n/locales/ar/reception.json `
  frontend/src/i18n/locales/en/reception.json
Remove-Item frontend/src/features/reception/components/WalkInQueuePanel.tsx
Remove-Item frontend/src/test/walkInQueuePanel.test.tsx
```
