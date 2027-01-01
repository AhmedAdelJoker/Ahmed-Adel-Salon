# DESIGN_AUDIT.md | Salon Pro

> **نوع المستند:** قالب تدقيق تنفيذي قابل للتعبئة  
> **الحالة:** Template / Not yet audited  
> **الإصدار:** 1.0  
> **المرجع:** `DESIGN.md` (الوضع الحالي) + `PRODUCT.md` (المستهدف)  
> **قاعدة التنفيذ:** لا يزيد عدد الملفات المعدلة عن **3 ملفات في كل خطوة**. التدقيق لا يعني تعديل الكود.

## 0. بيانات المراجعة

| الحقل               | القيمة                             |
| ------------------- | ---------------------------------- |
| المشروع             | Salon Pro                          |
| تاريخ التدقيق       | يُملأ عند التنفيذ                  |
| المدقق              | يُملأ عند التنفيذ                  |
| Git branch / commit | يُملأ عند التنفيذ                  |
| نطاق التدقيق        | Frontend / Backend / Database / UX |
| بيئة الاختبار       | Browser + viewport + OS + locale   |
| الحالة              | لم يبدأ                            |
| الروابط الداعمة     | PR / screenshots / test logs       |

## 1. ملخص تنفيذي

- **الحالة العامة:** لم يتم التحقق من الكود في هذا القالب.
- **أعلى 3 مخاطر مؤكدة بعد الفحص:**
  1. [يُملأ بالدليل]
  2. [يُملأ بالدليل]
  3. [يُملأ بالدليل]
- **قرار الجاهزية:** ☐ جاهز ☐ جاهز بشروط ☐ غير جاهز ☐ لم يُقيّم
- **نطاق الإصدار المستهدف:** [اسم الصفحة/الميزة]

### لوحة المؤشرات

| المؤشر                          | الحالي   | المستهدف              | مصدر القياس             |
| ------------------------------- | -------- | --------------------- | ----------------------- |
| P0 مفتوحة                       | غير مقاس | 0 قبل الإصدار         | سجل الملاحظات           |
| أخطاء WCAG 2.2 AA الحرجة        | غير مقاس | 0                     | axe-core + مراجعة يدوية |
| تغطية الحالات الأساسية للمكونات | غير مقاس | 100% للمكونات المعدلة | Storybook / Tests       |
| أخطاء RTL الحرجة                | غير مقاس | 0                     | AR/EN screenshots       |
| LCP p75                         | غير مقاس | ≤ 2.5s                | Field RUM               |
| INP p75                         | غير مقاس | ≤ 200ms               | Field RUM               |
| CLS p75                         | غير مقاس | ≤ 0.1                 | Field RUM               |

## 2. منهجية الفحص

1. **Inventory:** تحديد الملفات والمكونات والصفحات والعقود ذات الصلة دون تعديل.
2. **Evidence:** تسجيل المسار والسطر/المكون ولقطة الشاشة أو الاختبار الفاشل.
3. **Severity:** تصنيف الخطر والتأثير والتكرار.
4. **Root cause:** تحديد السبب الجذري لا العرض فقط.
5. **Remediation:** اقتراح حل صغير قابل للاختبار مع تأثيره على بقية الصفحات.
6. **Verification:** إعادة الاختبار قبل إغلاق الملاحظة.

**مقياس الأولوية:**

- **P0 حرج:** خطأ مالي/تسريب بيانات/صلاحيات/تكرار معاملة/تعطل مهمة أساسية؛ يمنع الإصدار.
- **P1 عالٍ:** عائق وصول أو استخدام كبير، كسر RTL أو مكون مشترك يؤثر على عدة صفحات.
- **P2 متوسط:** عدم اتساق بصري أو سلوك مزعج مع حل بديل.
- **P3 منخفض:** تحسينات تجميلية أو توثيقية لا تعطل المستخدم.

**حالة الملاحظة:** `New → Triaged → Planned → In Progress → In Review → Verified → Closed` أو `Deferred` مع سبب وموعد مراجعة.

## 3. سجل المشكلات (المصدر الأساسي للمتابعة)

> لا تُحوّل أي ملاحظة من ملف التصميم إلى حقيقة مؤكدة عن الكود قبل التحقق منها.

| ID      | المجال     | الصفحة/المكون          | وصف المشكلة                                                   | الدليل (path:line / screenshot / test) | P   | الأثر | السبب الجذري | الحل المقترح                    | المسؤول | الحالة | خطوة التنفيذ | إعادة الاختبار |
| ------- | ---------- | ---------------------- | ------------------------------------------------------------- | -------------------------------------- | --- | ----- | ------------ | ------------------------------- | ------- | ------ | ------------ | -------------- |
| AUD-001 | Tokens     | V1/V2                  | تحقق من وجود ازدواجية الأسماء واستخداماتها                    | مطلوب فحص                              | TBD | TBD   | TBD          | خريطة ترحيل وتوافق              | TBD     | New    | D1           | Pending        |
| AUD-002 | RTL        | CSS logical properties | تحقق من استخدام `left/right/margin-left` في السياقات المتأثرة | مطلوب فحص                              | TBD | TBD   | TBD          | تحويل انتقائي مع اختبار RTL/LTR | TBD     | New    | D2           | Pending        |
| AUD-003 | Typography | Badge / forms          | تحقق من النصوص الأصغر من 12px وصعوبة قراءتها                  | مطلوب فحص                              | TBD | TBD   | TBD          | ضبط type tokens                 | TBD     | New    | D2           | Pending        |
| AUD-004 | UX         | Cashbox                | تحقق من حالات التحميل/الخطأ/تكرار الإرسال                     | مطلوب فحص                              | TBD | TBD   | TBD          | حالات UX + تحقق Backend         | TBD     | New    | D5-D6        | Pending        |
| AUD-005 | QA         | Shared components      | تحقق من غياب visual regression gate                           | مطلوب فحص                              | TBD | TBD   | TBD          | Playwright screenshots          | TBD     | New    | D3-D4        | Pending        |
| AUD-006 | IA         | Settings               | تحقق من تداخل مسؤوليات صفحات الإعدادات                        | مطلوب فحص                              | TBD | TBD   | TBD          | خريطة صلاحيات ومسارات           | TBD     | New    | D9           | Pending        |

## 4. قائمة تدقيق حسب المجال

### 4.1 Design Tokens / Themes

- [ ] جرد Primitive / Semantic / Component tokens.
- [ ] تحديد استخدامات V1 وV2 بالأرقام الفعلية.
- [ ] فحص الألوان/المسافات/الظلال hardcoded في صفحات المزايا.
- [ ] اختبار Light/Dark وجميع Accent Themes المفعلة.
- [ ] اختبار contrast للنصوص وعناصر التحكم.
- [ ] توثيق fallback وخطة deprecation دون كسر الصفحات.

### 4.2 Typography / Layout / Responsive

- [ ] Body 15–16px مبدئيًا؛ Badge لا يقل عن 12px كقاعدة منتج.
- [ ] Input 40px desktop و44–48px touch كأهداف تصميم.
- [ ] اختبار zoom 200% و320/375/768/1024/1440 CSS px.
- [ ] لا تختفي أرقام الأموال أو الإجراءات الأساسية بسبب truncation.
- [ ] لا يوجد overflow غير مقصود أو CLS مؤثر.

### 4.3 RTL / i18n

- [ ] `lang` و`dir` صحيحان في العربية والإنجليزية.
- [ ] CSS logical properties بدل الاتجاهات الصلبة حيث يلزم.
- [ ] ترتيب الأرقام/العملات/الهواتف/IDs المختلطة واضح.
- [ ] لا توجد نصوص ثابتة غير مترجمة في المسارات المستهدفة.
- [ ] الأيقونات الاتجاهية، الـdrawers، الـdialogs والـtables صحيحة.
- [ ] تنسيق الوقت والتاريخ والعملة حسب إعدادات النشاط لا لغة الواجهة وحدها.

### 4.4 Components / UX

- [ ] المكونات المشتركة لها variants وstates واضحة.
- [ ] Loading / Empty / Filtered-empty / Error / Success / Forbidden / Conflict / Offline.
- [ ] النماذج تحفظ المدخلات بعد فشل قابل للاسترداد.
- [ ] الجداول تدعم sorting/filtering/pagination وفق حجم البيانات.
- [ ] Dialog focus trap وfocus restoration؛ لا توجد keyboard traps.
- [ ] رسائل الخطأ تشرح السبب والحل بالعربية والإنجليزية.

### 4.5 Cashbox / POS / Data integrity

- [ ] الأرصدة والمجاميع من مصدر Backend موثوق.
- [ ] Idempotency لمنع المعاملات المكررة عند الضغط أو timeout.
- [ ] الصلاحيات على API لكل read/write/export/reverse.
- [ ] التسوية والعكس بسجل تدقيق؛ لا حذف صامت لحركة مالية معتمدة.
- [ ] اختبارات 401/403/409/422/5xx وoffline.
- [ ] التصدير والطباعة يراعيان الصلاحيات والفلاتر واللغة.

### 4.6 Security / Privacy / Architecture

- [ ] لا يعتمد الأمان على إخفاء زر في الواجهة.
- [ ] فصل feature logic عن shared UI.
- [ ] عقود API واضحة مع correlation ID وfield errors.
- [ ] سجل AuditLog للعمليات الحساسة دون تسجيل أسرار.
- [ ] بيانات العملاء والرواتب محمية حسب الدور.
- [ ] رفع الشعار/الصور يتحقق من النوع والحجم على الخادم.

### 4.7 Quality / Performance

- [ ] Typecheck + lint + build.
- [ ] Unit / integration tests للمكونات المتأثرة.
- [ ] Playwright E2E للمسارات الحرجة.
- [ ] axe-core + keyboard + screen-reader manual QA.
- [ ] Visual regression snapshots AR/EN × Light/Dark.
- [ ] LCP/INP/CLS من قياسات فعلية؛ لا تُسجل أهداف كأنها نتائج.

## 5. مصفوفة الصفحات

| الصفحة              | UI  | UX states | RTL/LTR | Mobile | Accessibility | API/Permissions | Tests | أولوية |
| ------------------- | --- | --------- | ------- | ------ | ------------- | --------------- | ----- | ------ |
| Cashbox             | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | P0/P1  |
| POS                 | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | TBD    |
| Bookings            | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | TBD    |
| Customers           | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | TBD    |
| Inventory           | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | TBD    |
| Expenses            | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | TBD    |
| Reports             | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | TBD    |
| Employees / Payroll | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | TBD    |
| Settings            | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | TBD    |
| Public Booking      | TBD | TBD       | TBD     | TBD    | TBD           | TBD             | TBD   | TBD    |

**قيم الخلايا:** `Pass / Partial / Fail / N/A / TBD` مع رابط الدليل عند الفحص.

## 6. خطة الإصلاح على دفعات ≤3 ملفات

| الدفعة | الهدف                 | ملفات مقترحة (تُستبدل بالمسارات الفعلية بعد الفحص) | المخاطر              | اختبارات القبول              | الحالة  |
| ------ | --------------------- | -------------------------------------------------- | -------------------- | ---------------------------- | ------- |
| D0.1   | جرد التصميم والمكونات | `DESIGN_AUDIT.md` فقط                              | لا يوجد تعديل تطبيقي | تقرير مدعوم بمسارات وأرقام   | Pending |
| D1.1   | Semantic token bridge | Tokens + theme + test                              | كسر الثيمات          | AR/EN, Light/Dark snapshots  | Pending |
| D2.1   | RTL/typography        | CSS + shell + test                                 | تغيّر التخطيط        | Mobile + zoom + RTL          | Pending |
| D3.1   | Shared button/input   | 2 components + test                                | Regression           | States + a11y                | Pending |
| D4.1   | Dialog/toast          | 2 components + test                                | Focus/feedback       | Keyboard + screen reader     | Pending |
| D5.1   | Cashbox view/table    | Page + table + test                                | عرض بيانات خاطئة     | Amounts + states             | Pending |
| D6.1   | Financial submission  | Form + API adapter + test                          | Duplicate write      | Idempotency + conflict tests | Pending |

**ملاحظة:** عند احتياج تغيير Backend/DB، يُنشأ تقسيم مستقل لا يتجاوز 3 ملفات لكل دفعة؛ لا يُفترض أن تعديل الواجهة وحده يكفي.

### بطاقة تنفيذ دفعة واحدة (تُنسخ لكل PR)

- **Batch ID:** [D1.1]
- **Issue IDs:** [AUD-001]
- **الهدف القابل للقياس:** [مثال: إزالة استخدام مباشر لـV1 من مكونين دون تغيّر بصري]
- **قبل التعديل:** [السبب + baseline + screenshots]
- **الملفات (≤3):**
  1. `[path]`
  2. `[path]`
  3. `[path]`
- **خارج النطاق:** [ما لن يتغير]
- **مخاطر واعتماديات:** [API / shared components / migration]
- **اختبارات القبول:** [أوامر + نتائج + لقطات]
- **خطة التراجع:** [revert commit / feature flag إن وجد]
- **نتيجة التنفيذ:** ☐ Pass ☐ Fail ☐ Blocked
- **مراجعة واعتماد:** [اسم/تاريخ]

## 7. سجل التحقق والقرارات

| التاريخ | القرار/التغيير | الدليل | المسؤول | النتيجة |
| ------- | -------------- | ------ | ------- | ------- |
| TBD     | بدء D0.1       | TBD    | TBD     | Pending |

## 8. Definition of Done

- [ ] لكل مشكلة مغلقة دليل واضح قبل/بعد.
- [ ] لا يوجد P0 مفتوح في نطاق الإصدار.
- [ ] تم اختبار AR/EN وRTL/LTR وLight/Dark وmobile.
- [ ] تم التحقق من الصلاحيات على الخادم عند وجود بيانات حساسة.
- [ ] لا توجد أخطاء مالية أو عمليات مكررة في المسارات المعدلة.
- [ ] كل دفعة عدلت 3 ملفات أو أقل.
- [ ] جميع اختبارات البناء والجودة ذات الصلة ناجحة.
- [ ] تم تحديث سجل القرارات والاستثناءات وخطة التراجع.

---

**تنبيه:** الملاحظات الأولية في `AUD-001` إلى `AUD-006` هي **فرضيات تدقيق** مستمدة من وثائق التصميم، وليست نتائج فحص مثبتة للكود. تُملأ الأولويات والأرقام والأدلة بعد إتاحة مستودع المشروع.
