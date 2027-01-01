# IMPLEMENTATION BATCH 16 — Cashier column checkout action (REC-06)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** لوحة الاستقبال (واجهة فقط) — فتح نقطة البيع من عمود «صندوق الدفع» مع سياق الموعد.

---

## 1) السبب الجذري

عمود الكاشير كان للعرض فقط (نقطة نابضة + «قيد التحصيل الآن») بلا أي إجراء لإتمام الدفع أو إصدار فاتورة أو الانتقال إلى POS، رغم وجود سطح POS وعقد التسليم `bookingId`.

## 2) القرار التصميمي

**فتح POS** وليس إصدار الفاتورة من اللوحة: إصدار الفاتورة مباشرة يتخطى الدفع والخصومات والوردية والطباعة. اللوحة تسلّم الموعد للكاشير عبر نفس عقد `navigate("/pos", { state: { bookingId, customerId, barberId, services } })` المستخدم في شاشة الجدول والحجوزات.

## 3) التغييرات (9 ملفات)

| الملف | التغيير |
|---|---|
| `frontend/src/features/reception/utils/actionGuard.ts` | `canOpenPOS(role)` — أدوار الكاشير/الاستقبال/الإدارة فقط (الحلاق والمحاسب لا يفتحون الـ POS). |
| `AppointmentCard.tsx` | عمود الكاشير: زر «فتح نقطة البيع» بدل شريط العرض؛ معطّل مع سبب لدور لا يملك الصلاحية. |
| `BoardColumn.tsx` / `ReceptionKanbanBoard.tsx` | تمرير `onOpenPOS` (prop اختياري). |
| `ReceptionDetailsDrawer.tsx` | زر «فتح نقطة البيع» في الدرج عندما تكون الحالة `ready_for_payment` وللدور صلاحية. |
| `pages/cashier/ReceptionBoard.tsx` | `handleOpenPOS` ينتقل إلى `/pos` بحالة الموعد (backgroundId/customer/barber/services). |
| `i18n/locales/{ar,en}/reception.json` | `card.action_open_pos`, `card.pos_forbidden`. |
| `src/test/receptionActionGuard.test.ts` | تأكيد أن فتح POS متاح لأدوار الاستقبال فقط. |

**بعد العودة:** إتمام الدفع في POS يُغلق الموعد (done) فتختفي البطاقة من عمود الكاشير تلقائيًا مع تحديث اللوحة.

## 4) الاختبارات

| الفحص | النتيجة |
|---|---|
| `vitest receptionActionGuard + receptionBoard + receptionBoardColumn` | **18 passed** |
| `npm run typecheck` | ناجح |
| `eslint` على الملفات المتغيرة | ناجح |

**ملاحظة (غير متعلقة):** `i18n.test.ts` يفشل حاليًا بسبب تعديلات غير محفوظة سابقة في `ar/common.json` (نصوص عربية تحتوي TOTP وGoogle Authenticator). لم ألمس تلك الملفات.

## 5) التراجع

```powershell
git checkout -- frontend/src/features/reception/utils/actionGuard.ts `
  frontend/src/features/reception/components/AppointmentCard.tsx `
  frontend/src/features/reception/components/BoardColumn.tsx `
  frontend/src/features/reception/components/ReceptionKanbanBoard.tsx `
  frontend/src/features/reception/components/ReceptionDetailsDrawer.tsx `
  frontend/src/pages/cashier/ReceptionBoard.tsx `
  frontend/src/i18n/locales/ar/reception.json `
  frontend/src/i18n/locales/en/reception.json `
  frontend/src/test/receptionActionGuard.test.ts
```
