# تقرير تدقيق: بنود العملاء ذات حالة Likely / Needs Testing

> **النطاق:** صفحة `/customers` ووحدات العملاء فقط.
> **التاريخ:** 2026-12-19 · **المرجع:** `AUDIT_V3.1/PAGE_AUDITS/customers.md` §8، §15.
> **الطريقة:** قراءة الكود الحالي + قياس تباين WCAG حسابيًا من قيم التوكنز + اختبارات Vitest مستهدفة. لم يُشغَّل dev server ولا axe e2e ولا السويتة الكاملة.

## البنود ذات الحالة Likely / Needs Testing والحكم النهائي

| ID | الحكم | الدليل | الإصلاح | الاختبارات |
|---|---|---|---|---|
| **CUST-09** — سباق جلب القائمة (Stale response) · [Likely] | **[Verified]** | `useCustomersList.ts` (قبل الإصلاح): `fetchCustomers` بلا `AbortController` أو رقم طلب؛ أي استجابة متأخرة تكتب فوق الأحدث وتُطفئ مؤشر التحميل. | `useCustomersList.ts`: رقم طلب (`listRequestSeq`) + `AbortController` لكل جلب، إلغاء الطلب السابق وعند unmount، تجاهل نتيجة الطلب المتجاوَز، وإضافة `t` للتبعيات المفقودة. | اختبار جديد في `customersPage.test.tsx`: طلبان متداخلان يُحسمان بترتيب معكوس → الصفوف الأحدث تبقى. |
| **CUST-23** — تباين/حجم 10-11px · [Needs Testing] | **[Verified]** (التباين في الوضع الفاتح) — أُصلحت شارات الفئة | القياس الحسابي أدناه: شارات الفئة كانت 2.37 / 3.07 / 3.15 : 1 (فشل AA)، ونصوص `content-secondary` بـ 10-11px ناجحة (7.04–7.73). الوضع الداكن كان ناجحًا أصلًا. | `TIER_CONFIG` في `utils/customer.ts`: ألوان نص متوافقة AA مع متغيّر `dark:` — 6.99 / 6.84 / 4.58 فاتح و10.81 / 10.19 / 9.93 داكن. | اختبار حارس في `customerTier.test.ts` يثبّت ألوان الشارات المتوافقة. |
| **WCAG 1.4.3 Contrast** (§4.4، Needs Testing) | **[Verified]** — نفس قياس CUST-23 | جدول القياس أدناه. | مشمول في إصلاح CUST-23؛ بقي خارج النطاق ما في `components/ui`. | — |
| **WCAG 2.5.8 Target Size** (§4.4، Needs Testing) | **[Needs Data/Runtime]** | `CustomerTable.tsx:146-155` يستخدم `<input type="checkbox">` خامًا بحجم المتصفح الافتراضي (~13px)، وهو أصغر من 24px المطلوبة — لكن استثناء التباعد قد ينطبق (خلية بـ `px-4 py-3`، هدف واحد لكل خلية). يلزم قياس هندسة الصفحة الفعلية. | لا شيء (يحتاج متصفحًا). | لا يمكن قياسه بلا تشغيل الصفحة. |
| **WCAG 1.4.10 Reflow** (§4.4، Pass/Needs Testing) | **[Needs Data/Runtime]** | الكود: البطاقات شبكة متجاوبة (`CustomerCards.tsx:44`) والجدول `min-w-[52rem]` داخل `scroll-x` (`CustomerTable.tsx:99-100`) — تمرير أفقي مقبول وفق الاستثناء، لكن إعادة التدفق عند 320px تحتاج تحققًا بصريًا. | لا شيء. | لا يثبت بلا متصفح. |
| **ملاحظة التشفير** (§8، [Likely]) | **[Verified]** (كملاحظة واقعية لا عيبًا) | لا تشفير على مستوى الحقل لبيانات العميل في مسار العملاء؛ التشفير الموجود يخص بذور TOTP فقط (`backend/app/core/totp_crypto.py`، `auth.py:405-434`). | لا شيء (قرار معماري خارج النطاق). | — |

## قياس تباين WCAG 2.x (حسابيًا من قيم التوكنز)

الخلفيات من `frontend/src/styles/tokens.css` (فاتح: `#ffffff`/`#f4f4f7`، داكن: `#131317`/`#0d0d10`)، وألوان Tailwind القياسية للفئات غير المعرّفة في التوكنز، مع دمج الشفافية (10%/14%) فوق سطح البطاقة. الحد المطلوب للنص العادي: **4.5:1 (AA)**، و7:1 (AAA).

### الوضع الفاتح

| الموضع | النسبة | الحكم |
|---|---|---|
| شارة silver قبل الإصلاح: `slate-400` على `slate-400/10` | **2.37:1** | فشل AA |
| شارة silver بعد الإصلاح: `slate-600` على نفسه | **6.99:1** | AA |
| شارة gold قبل الإصلاح: `amber-600` على `amber-50` | **3.07:1** | فشل AA |
| شارة gold بعد الإصلاح: `amber-800` على نفسه | **6.84:1** | AA |
| شارة bronze قبل الإصلاح: `orange-600` على `orange-600/10` | **3.15:1** | فشل AA |
| شارة bronze بعد الإصلاح: `orange-700` على نفسه | **4.58:1** | AA |
| شارة الزيارات `warning` (Badge مشترك) | **3.07:1** | فشل AA — خارج النطاق |
| شارة الزيارات `info` (Badge مشترك) | **3.84:1** | فشل AA — خارج النطاق |
| شارة الزيارات `outline` | **7.73:1** | AAA |
| رأس الجدول 10-11px: `content-secondary` على `sunken` | **7.04:1** | AAA |
| نص ثانوي 11px على البطاقة | **7.73:1** | AAA |
| أيقونة إغلاق الحوار (`dialog.tsx` مشترك): `slate-400` على أبيض | **2.56:1** | فشل AA — خارج النطاق |

### الوضع الداكن

| الموضع | النسبة | الحكم |
|---|---|---|
| silver (الحالي) | 6.26:1 | AA |
| silver (بعد الإصلاح: `slate-300`) | 10.81:1 | AAA |
| gold (بعد الإصلاح: `warning-content` = amber-300) | 10.19:1 | AAA |
| bronze (بعد الإصلاح: `orange-300`) | 9.93:1 | AAA |
| `content-secondary` (zinc-400) على `sunken` / `raised` | 7.57 / 7.23:1 | AAA |

**الخلاصة:** فشل AA كان في الوضع الفاتح فقط لشارات الفئة. حجوم 10-11px نفسها ليست مخالفة WCAG (لا حد أدنى لحجم الخط) لكنها تبقى ملاحظة قراءة، وتحسينها قرار تصميم.

## الملفات المعدلة

- `frontend/src/features/customers/hooks/useCustomersList.ts` (CUST-09)
- `frontend/src/features/customers/utils/customer.ts` (CUST-23)
- `frontend/src/test/customersPage.test.tsx` (اختبار CUST-09)
- `frontend/src/test/customerTier.test.ts` (حارس CUST-23)

## الاختبارات المنفذة والنتائج

```
frontend> node_modules\.bin\vitest.cmd run src/test/customersPage.test.tsx src/test/customerTier.test.ts
  → 2 ملفات، 20 اختبارًا ناجحًا

frontend> node_modules\.bin\vitest.cmd run src/test/customerArchive.test.tsx src/test/customerInvoiceDetails.test.tsx src/test/mergeCustomersDialog.test.tsx src/test/duplicatesAlert.test.tsx
  → 4 ملفات، 11 اختبارًا ناجحًا
```

لم يُشغَّل pytest لأن كل التغييرات أمامية فقط، ولم تُشغَّل أي سويتة كاملة.

## ملاحظات خارج نطاق الملفات المسموح

- شارات `Badge` المشتركة (`warning` 3.07:1 و`info` 3.84:1) وأيقونة إغلاق الحوار (2.56:1) ما زالت دون AA في الوضع الفاتح — إصلاحها في `components/ui/` خارج نطاق العملاء.
- `border-warning-line` في `TIER_CONFIG` فئة بلا توكن معرّف (ملاحظة سابقة، غير متعلقة بالتباين النصي).

## التراجع

- إعادة `fetchCustomers` السابقة وحذف الاختبار المضاف؛ إعادة ألوان `TIER_CONFIG` القديمة وحذف اختبار الحارس.

## التحقق من بقاء التعديلات على القرص

فُحصت العلامات في الملفات الأربعة بعد التنفيذ (`listRequestSeq`/`listAbortRef`/`signal`، والألوان الجديدة، والاختباران) وكلها موجودة على القرص.
