# IMPLEMENTATION BATCH 26 — Approval token bound to its sale (POS-04)

**التاريخ:** 2026-12-16
**الاعتماد:** قرار المستخدم: **ربط بمفتاح Idempotency**.
**النطاق:** توكن اعتماد المدير — الخادم والواجهة.

---

## 1) السبب الجذري

التوكن كان مقيدًا بالغرض والمطالب و«استخدام واحد» فقط. كاشير يطلب اعتمادًا لبيع صغير ثم يستخدمه لبيع آخر أكبر خلال نافذة الخمس دقائق قبل أول استخدام. كما بقي التوكن في حالة POS بعد فشل المحاولة.

## 2) التصميم

- التوكن يحمل claim اختياريًا `binding`.
- عند الاستهلاك: إن وُجد `binding` في التوكن يجب أن يطابق القيمة المرسلة؛ التوكنات القديمة/غير المرتبطة تظل تعمل كما قبل (توافق خلفي).
- في POS: مفتاح Idempotency يُثبَّت خلال محاولة البيع الواحدة (بما فيها إعادة المحاولة بعد الاعتماد) ويُصفَّر بعد نجاح البيع أو حفظه في طابور الأوفلاين. الحارس يرسل هذا المفتاح عند إصدار التوكن، والخادم يتحقق منه عند إنشاء الفاتورة.

## 3) التغييرات (13 ملفًا)

### Backend
| الملف | التغيير |
|---|---|
| `core/security.py` | `create_manager_approval_token(..., binding=None)` يضيف الـ claim. |
| `services/manager_approval_service.py` | `issue(..., binding)` و`consume(..., binding)` مع فحص المطابقة (403 عند الاختلاف). |
| `schemas/auth.py` | `ManagerApprovalRequest.binding` (حتى 128 حرفًا). |
| `api/v1/endpoints/auth.py` | تمرير `binding`. |
| `api/v1/endpoints/invoices.py` | استهلاك التوكن بموجب `idempotency_key` للبيع اليدوي. |
| `api/v1/endpoints/appointments_invoicing.py` | ربط `appointment:{id}` لأن idempotency هذا المسار هو الموعد نفسه. |
| `tests/test_manager_approval_tokens.py` | اختبار: توكن لبيع `sale-key-1` يُرفض على `sale-key-2` (403) ويقبل على الأول. |

### Frontend
| الملف | التغيير |
|---|---|
| `services/managerApprovalService.ts` | معامل `binding` اختياري يُرسل مع الطلب. |
| `features/pos/types.ts` | `approvalBinding` / `setApprovalBinding` في واجهة سياق POS. |
| `features/pos/hooks/usePOSLogic.ts` | حالة `approvalBinding` وتصفيرها ضمن `clearSaleState`. |
| `features/pos/POSContext.tsx` | تمرير الحقل إلى قيمة السياق. |
| `pages/cashier/POS/components/CheckoutBar.tsx` | `saleKeyRef` يثبت مفتاح Idempotency خلال المحاولة الواحدة؛ يُصفَّر بعد النجاح أو الأوفلاين. |
| `pages/cashier/POS/components/ManagerApprovalModal.tsx` | إصدار التوكن مع `binding` الخاص بالبيع الحالي. |

## 4) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_manager_approval_tokens.py test_invoice_create.py test_financial_policy_engine.py` | **50 passed** |
| `vitest` على 7 ملفات POS (كرة، أسعار، دفع، باركود، كتالوج، ساعات، عروض) | **32 passed** |
| `tsc --noEmit` | ناجح |

## 5) ملاحظات
- مسار إغلاق الوردية والمالية يظل بلا binding (توكناتها غير مرتبطة بعد) — يمكن ربطها لاحقًا بنفس الآلية.
- التغيير يستخدم claim اختياريًا، فلا كسر لعملاء قدامى أو لتوكنات قيد الاستخدام.

## 6) التراجع

```powershell
git checkout -- backend/app/core/security.py `
  backend/app/services/manager_approval_service.py `
  backend/app/schemas/auth.py `
  backend/app/api/v1/endpoints/auth.py `
  backend/app/api/v1/endpoints/invoices.py `
  backend/app/api/v1/endpoints/appointments_invoicing.py `
  backend/tests/test_manager_approval_tokens.py `
  frontend/src/services/managerApprovalService.ts `
  frontend/src/features/pos/types.ts `
  frontend/src/features/pos/hooks/usePOSLogic.ts `
  frontend/src/features/pos/POSContext.tsx `
  frontend/src/pages/cashier/POS/components/CheckoutBar.tsx `
  frontend/src/pages/cashier/POS/components/ManagerApprovalModal.tsx
```
