# PAGE AUDIT — `/barber/clients` (عملائي)

> **الوضع:** READ-ONLY، تقرير فقط.
> **التاريخ:** 2026-12-16

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | عملائي (CRM الحلاق) |
| المسار | `/barber/clients` (`route-registry.tsx:489-502`) — `ROLES.BARBER_ONLY` |
| الوظيفة | عرض العملاء الذين سبق لهم الحضور لهذا الحلاق + إضافة عميل جديد |
| المستخدمون | BARBER |
| الملفات | `pages/barber/BarberClients.tsx` (395 سطرًا، monolith بلا feature hook) |

## 2. Dependency Map

```
BarberClients
├─ GET  /barber/clients          → barber.py:989   (customers ⋈ appointments، is_deleted=False)
├─ POST /barber/clients          → barber.py:1036  (عميل جديد + فحص تعارض الهاتف)
├─ PUT  /barber/clients/{id}     → barber.py:1084  (مشرفون فقط — 403 للحلاق)
├─ حالة محلية: clients, loading, searchTerm, selectedClient, isModalOpen, isEditing, formData
└─ Tests: لا شيء (فجوة)
```

## 3. Current State (AS-IS)

- شبكة بطاقات عملاء (اسم، هاتف، خدمة مفضلة، عدد زيارات، ملاحظات) مع بحث محلي فوري.
- حوار "إضافة عميل جديد" يعمل (اسم/هاتف/إيميل/خدمة مفضلة/موعد مفضل/ميلاد/ملاحظات).
- زر التعديل مخفي عن الحلاق عمدًا (`canEditClients = isManagementLike(user?.role)` `BarberClients.tsx:55`) — توثيق سطر 44-54 يشرح أن `PUT` يرفض الحلاق بـ 403 عمدًا.
- **لكن المسار نفسه `BARBER_ONLY`** — أي أن الحلاق هو المستخدم الوحيد، وزر التعديل **لن يظهر له أبدًا**: كود ميت (انظر BCL-03).

## 4. UI/UX Findings

| ID | الشدة | الدليل | الوصف |
|---|---|---|---|
| BCL-01 | **High** | `BarberClients.tsx:237-241` مقابل `barber.py:1029` | **حقل "عدد الزيارات" لا يظهر أبدًا:** الواجهة تقرأ `client.total_visits`، والـ API يرسل `visits`. الشرط `client.total_visits > 0` خاطئ دائمًا → شارة الزيارات ميتة. |
| BCL-02 | **High** | `BarberClients.tsx:64-72, 305-352` مقابل `barber.py:208-213` | **ثلاثة حقول وهمية في حوار الإضافة:** "الخدمة المفضلة" (قائمة مضمّنة hardcoded: قص شعر/حلاقة ذقن/…) و"الموعد المفضل" و"تاريخ الميلاد" تُرسل في `formData`، لكن `ClientPayload` يقبل `name/phone/email/notes` فقط — والباقي يُسقط بصمت. عند إعادة الفتح (لو ظهر التعديل يومًا) ستجد الحقول فارغة: **فقدان بيانات صامت + قائمة خدمات لا تطابق كتالوج المتجر** (الخدمات تُدار من `/owner/services`). |
| BCL-03 | Medium | `BarberClients.tsx:55, 213-223` | كود التعديل ميت على هذا المسار (BARBER_ONLY + `isManagementLike` أبدًا). إن كان القصد أن المشرفين يديرون العملاء من هنا فهم لا يدخلون الصفحة أصلًا؛ و`/customers` الموجود أصلًا فيه التعديل. |
| BCL-04 | Medium | `BarberClients.tsx:74-84, 106-127` | **لا رسائل خطأ للمستخدم:** فشل الجلب أو الإضافة يُسجَّل في `console.error` فقط — الحلاق يظن أن الإضافة نجحت والحوار يُغلق، والعميل غير موجود. لا حالة loadError في الصفحة إطلاقًا. |
| BCL-05 | Medium | `BarberClients.tsx:106-127` | لا تحقق من صحة الإدخال رغم علامات "الاسم *" و"الهاتف *": يمكن حفظ عميل بلا اسم (الخادم سيجعل "عميل") أو هاتف غير مصري/محلي، وتعارض الهاتف (409 من الخادم) يظهر كـ console فقط (BCL-04). |
| BCL-06 | Low | `BarberClients.tsx:185-253` | لا pagination ولا حد للعرض: `GET /barber/clients` يجلب **كل** عملاء الحلاق بلا limit (barber.py:989 لا يقبل pagination) — حلاق مشهور بسنة عمل = مئات البطاقات + `framer-motion` لكل بطاقة بتأخير `i*0.03` → رسم ثقيل وبحث محلي على الكل. |
| BCL-07 | Low | `BarberClients.tsx:319-323` | قائمة "الخدمة المفضلة" مضمّنة بخمس قيم لا علاقة لها بجدول `services` الحقيقي — انظر BCL-02. |

**نقاط قوة:** بحث فوري بالاسم/الهاتف؛ حالات skeleton للفراغ/التحميل؛ بطاقات مقروءة RTL؛ قرار إخفاء التعديل عن الحلاق موثق ومبرر (سلامة دفتر المتجر).

## 5. Frontend Findings

- الصفحة الوحيدة بين صفحات الحلاق (عدا Availability) التي لا تستخدم feature hook — منطق fetch/save داخل المكوّن.
- `clients: any[]` و`selectedClient: any` — لا أنواع.
- `fetchClients` بلا إلغاء (abort) عند فك التركيب.
- لا i18n: نصوص عربية hardcoded (بينما `/barber/requests` مترجم بالكامل) — ازدواج في سياسة الترجمة داخل نفس المجموعة.

## 6. Backend Findings

- `GET /barber/clients`: join صحيح، استبعاد المؤرشفين (إصلاح موثق)، `sweep_expired_points` — جيد. ** ينقصه limit/pagination (BCL-06).
- `POST /barber/clients`: فحص تعارض الهاتف المُطبَّع (`find_active_phone_conflict`) و409 برسالة عربية واضحة — جيد. ملاحظة: العميل الجديد لا يرتبط بالحلاق (لا appointment بعد) فلا يظهر في قائمته حتى أول موعد — سلوك مقبول لكنه غير موثق للمستخدم.
- `PUT /barber/clients/{id}`: بوابته `_SUPERVISOR_ROLES` — صحيح ولا يمكن للحلاق الوصول إليه من أي واجهة حالية.

## 7. Database Findings

- لا migrations. `customers.phone_norm` فريد (ذُكر في تعليقات barber.py) — التعارض معالجات في POST/PUT.

## 8. Security Findings

- لا ثغرات جديدة: القراءة محصورة بعملاء حلاق هذا الحلاق (`Appointment.barber_id == barber_id`)، والكتابة للعرض فقط + إضافة.
- **BCL-08 (Low):** `POST /barber/clients` يسمح لأي حلاق بإنشاء سجلات `customers` بلا حد معدل (rate limit) — إغراق دفتر المتجر بسجلات بلا استخدام ممكن نظريًا (مستخدم مصادَق).

## 9. ERP Logic Findings

- BCL-01/BCL-02 يجعلانهما "CRM" حقيقيًا أقل: لا زيارات معروضة، لا تفضيلات محفوظة. القيمة المتبقية = قائمة اتصال + إضافة سريعة.

## 10. Redesign Level

**Level 1 (Visual Refresh) + تصحيحات بيانات** — لا حاجة لإعادة هندسة؛ الصفحة صغيرة والوظيفة واضحة.

## 11. Design A / Design B

انظر `../mockups/barber-designs.html` (نموذج "عملائي" الموحد). التوصية: **A** — جدول/قائمة كثيفة بدل بطاقات متحركة، مع شارة ولاء ونقاط من `loyalty_points` (موجود في الاستجابة ولا يُعرض!).

## 12. Features Proposal

1. إصلاح `visits` + عرض `loyalty_points` (موجود في الـ API: `barber.py:1030`).
2. حذف الحقول الوهمية (خدمة/موعد/ميلاد مفضلة) أو ربطها بجدول حقيقي (يحتاج migration — قرار).
3. خدمة مفضلة من كتالوج `/owner/services` بدل القائمة المضمّنة (إن أبقيت الحقل).
4. رسائل خطأ/نجاح (toast) + عرض 409 تعارض الهاتف.
5. pagination/limit للـ API والواجهة.

## 13. Before / After (توقع)

- شارة الزيارات: من ميتة إلى تعرض رقمًا صحيحًا.
- الإضافة: من "نجاح وهمي" عند الفشل إلى رسالة خطأ واضحة.

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 6 | بطاقات نظيفة، حقول وهمية |
| UX | 4 | BCL-01..05 |
| Frontend | 5 | any، بلا hook، بلا abort |
| Backend | 7 | جيد، ينقصه pagination |
| Database | 8 | سليم |
| Security | 8 | BCL-08 بسيط |
| Performance | 5 | بلا حد + أنيميشن لكل بطاقة |
| Maintainability | 5 | monolith، بلا اختبارات، بلا i18n |
| ERP Logic | 5 | CRM منقوص |

## 15. Prioritized Findings

- **High:** BCL-01، BCL-02.
- **Medium:** BCL-03..06.
- **Low:** BCL-07، BCL-08.

## 16. Implementation Impact

- Frontend: `BarberClients.tsx` (+ استخراج hook إن اعتُمد).
- Backend: `barber.py` (limit/pagination اختيارية).
- لا عقود تنكسر؛ إصلاح `visits` تعديل واجهة فقط.

## 17. Tests & Rollback

- اختبارات: عرض الزيارات/نقاط الولاء، رسالة فشل الإضافة، رفض إضافة بلا اسم.
- التراجع: revert واجهة.

## 18. Approval Required

1. حذف الحقول الوهمية أم بناء تخزينها (migration)؟
2. إبقاء التعديل محذوفًا (يُدار من `/customers`)؟
