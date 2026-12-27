# IMPLEMENTATION BATCH 25 — Customer rate limits & single walk-in entry point

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** حدود معدل على مسارات العملاء، وتوحيد نقطة الدخول للـ walk-in، وإصلاح تعارض موجود مسبقًا في سجل المسارات.

---

## 1) Rate limits على مسارات العملاء (بند CUST-01 المتبقي)

### الأرقام المختارة (لكشك صالون واحد)
| الحصة | الحد | المبرر |
|---|---|---|
| `customers-read` (قائمة/بحث/تفاصيل) | **180/دقيقة** | أعلى بمراتب من الاستخدام الواقعي (كاشير نادرًا ما يتجاوز عشرات الطلبات في الدقيقة) وأقل بكثير من تعداد قاعدة العملاء. |
| `customers-write` (إنشاء/تعديل/حذف) | **60/دقيقة** | الكتابة البشرية أبطأ بطبيعتها؛ الحد يمنع الأتمتة السريعة. |
| `customers-export` (Excel/CSV/أرشيف) | **10/دقيقة** | التصدير الكامل هو أخطر مسار PII خارجي؛ عشر نسخ في الدقيقة سخية. |

### التغييرات
| الملف | التغيير |
|---|---|
| `backend/app/core/rate_limit.py` | ثوابت الحصص الثلاثة (`CUSTOMERS_*_LIMIT`) بتعليق يشرح اختيار الأرقام. |
| `backend/app/api/v1/endpoints/customers.py` | `dependencies=[Depends(...)]` على list/search/get (read) وcreate/update/delete (write). |
| `backend/app/api/v1/endpoints/exports.py` | حصة التصدير على تصدير العملاء Excel/CSV والأرشيف. |
| `backend/tests/test_customer_rate_limits.py` **(جديد)** | اختبار ربط (كل مسار يحمل الحصة الصحيحة) + اختبار آلية (طلب ثالث يتجاوز حصة 2 → 429). يقارن على `router.routes` مباشرة لا على `app.routes` لتفادي حساسية ترتيب الاستيراد. |

> حالة الـ limiter تُصفَّر بين الاختبارات في `conftest.py`، فلا تتأثر باقي السويت.

---

## 2) توحيد نقطتي الدخول (تسجيل سريع vs تذكرة طابور)

**القرار المنفذ:** تذكرة الطابور هي نقطة الدخول الوحيدة للـ walk-in في لوحة الاستقبال (وفق قرار REC-05: `walk_in_queue` مصدر الدخول). زر «تسجيل عميل سريع» وحواره أُزيلا من اللوحة والهيدر؛ الحوار وhook `useFastClientForm` بقيا في الشجرة (غير مستخدمين) لحين حسم مآلهما.

| الملف | التغيير |
|---|---|
| `frontend/src/features/reception/components/ReceptionHeader.tsx` | إزالة زر العميل السريع و`onNewClient`؛ يبقى «تذكرة طابور». |
| `frontend/src/pages/cashier/ReceptionBoard.tsx` | إزالة `useFastClientForm` و`FastClientDialog` وكل استخداماتهما. |

**ملاحظة:** تذكرة الطابور تدعم خدمة واحدة حاليًا بينما الحوار القديم كان يدعم عدة خدمات — توسيع التذكرة لعدة خدمات يحتاج تعديل schema/الخادم ويُطرح كبند مستقل.

---

## 3) إصلاح عابر (مطلوب للاختبارات)

`frontend/src/app/route-registry.tsx` كان يعرّف `const ActivityLogs` مرتين (السطر 182 والسطر 267) — تعارض parse error يعطّل كل الاستيرادات عبر `roles.ts`. أُبقيت نسخة واحدة (267 مع `ActivityLogsV2`).

**ملاحظة tsc:** ما زال يفشل في `CashierDashboardV2.tsx` و`ActivityLogsV2.tsx` (جملة JSX ناقصة) — ملفات خارج نطاق الدفعة، لم تلمسها. سجل المسارات صار نظيفًا.

---

## 4) النتائج

| الفحص | النتيجة |
|---|---|
| `pytest test_customer_rate_limits.py` | **2 passed** |
| `pytest test_customers.py` (مع الدفعة 19) | **21 passed** (من تشغيل سابق لهذه الدفعة) |
| `vitest` على 5 ملفات استقبال | **25 passed** |

## 5) التراجع

```powershell
git checkout -- backend/app/core/rate_limit.py `
  backend/app/api/v1/endpoints/customers.py `
  backend/app/api/v1/endpoints/exports.py `
  frontend/src/features/reception/components/ReceptionHeader.tsx `
  frontend/src/pages/cashier/ReceptionBoard.tsx `
  frontend/src/app/route-registry.tsx
Remove-Item backend/tests/test_customer_rate_limits.py
```
