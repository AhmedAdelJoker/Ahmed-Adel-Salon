# PAGE AUDIT — `/barber/workstation` (محطة العمل)

> **الوضع:** READ-ONLY، تقرير فقط.
> **التاريخ:** 2026-12-16

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | محطة العمل |
| المسار | `/barber/workstation?appointmentId=…` (`route-registry.tsx:475-488`) — `ROLES.BARBER_ONLY` |
| الوظيفة | تنفيذ الخدمة الحية: اختيار حجز، مؤقّت، ملاحظات، منتجات مستهلكة، إنهاء (مع بقشيش) أو إلغاء |
| المستخدمون | BARBER |
| الملفات | `pages/barber/BarberWorkStation.tsx` · `features/barber-workstation/` (hook + WorkStationHeader, TimerCard, ServiceDetailsPanel, QuickActionsPanel) |

## 2. Dependency Map

```
BarberWorkStation
├─ useBarberWorkStation
│   ├─ GET /barber/queue                       → barber.py:373   (قائمة الاختيار)
│   ├─ GET /barber/appointments/{id}           → barber.py:944   (تفاصيل + started_at)
│   ├─ POST /barber/update-status/{id}         → barber.py:576   (in-service / completed→ready_for_payment / cancelled)
│   └─ POST /barber/appointments/{id}/tip      → barber.py:1666  (يُكتب في appointment.notes نصًا!)
├─ Dialogs: إنهاء (بقشيش + إجمالي) · إلغاء
└─ Tests: لا شيء (فجوة كاملة)
```

## 3. Current State (AS-IS)

- عند عدم وجود `appointmentId`: قائمة اختيار من طابور `/barber/queue`، أو حالة فراغ مع تحديث.
- مع حجز: رأس + بطاقة مؤقّت + لوحة تفاصيل (ملاحظات/منتجات) + إجراءات سريعة، ثم حوارا إنهاء/إلغاء.
- المؤقّت يُستعاد بعد التحديث من `started_at` المخزّن UTC (`useBarberWorkStation.ts:49-65`) — إصلاح موثق سابقًا.
- **المنتجات والملاحظات لا تُرسل إلى الخادم إطلاقًا** (يُفصل في §5/§6).

## 4. UI/UX Findings

| ID | الشدة | الدليل | الوصف |
|---|---|---|---|
| BWS-01 | **Critical** | `BarberWorkStation.tsx:232-254` + `useBarberWorkStation.ts:127-140` | **خطأ إملائي في واجهة المستخدم:** "البشكيرش (اختياري)" — الكلمة الصحيحة "البقشيش". حقل البقشيش هو ما يراه الحلاق كل يوم. |
| BWS-02 | **Critical** | `useBarberWorkStation.ts:152-166` + `BarberWorkStation.tsx:245-253` | **المنتجات تُجمع وتُعرض ولا تُحفَظ أبدًا:** `handleAddProduct` يضيف لstate محلي فقط، و`handleCompleteService` يرسل الحالة والبقشيش فقط. حوار الإنهاء يعرض "الإجمالي = قيمة الحجز + المنتجات + البقشيش" — رقم لا وجود له في السند النهائي. الحلاق يظن أن المنتجات سُجّلت، والفاتورة لا تحتويها. فقدان بيانات + تضليل مالي. |
| BWS-03 | **High** | `useBarberWorkStation.ts:152-155` | إضافة منتج عبر `prompt()` أصلية (اسم/سعر بنصين منفصلين): خارج نظام التصميم، بلا تحقق (سعر غير رقمي → `NaN` ينتشر في المجموع)، ولا ربط بفهرس المخزون/المنتجات الموجود (`/inventory`). |
| BWS-04 | High | `useBarberWorkStation.ts:32, 127-140` | `serviceNotes` likewise: حقل موجود في الواجهة ولا يُرسل ولا يُقرأ عند التحميل — كتابة الحلاق لملاحظات الجلسة تضيع بصمت. |
| BWS-05 | Medium | `useBarberWorkStation.ts:125` | **الإيقاف المؤقت وهمي:** `handlePauseTimer` يوقف العداد المحلي فقط؛ `started_at` على الخادم لا يتغير، وأي تحديث/إعادة دخول يعيد الحساب من `started_at` فيستأنف المؤقّت من وقت الإجمالي — الإيقاف لا معنى له ولا أثر له. |
| BWS-06 | Medium | `useBarberWorkStation.ts:115-123` | `barberService.updateStatus(appointmentId, "in-service")` بدون `await` ولا `catch` (Promise طافي): إن رفض الخادم الانتقال (409 حسب `_BARBER_TRANSITIONS`) يستمر المؤقّت محليًا فيعرض وقتًا لخدمة لم تبدأ فعليًا. |
| BWS-07 | Medium | `useBarberWorkStation.ts:74-90` | `data.inService` مفتاح لا يرسله `GET /barber/queue` أبدًا (يرسل `waiting`/`completed`) — كود ميت؛ الحجوزات "قيد الخدمة" تظهر فعلًا ضمن `waiting` لأن الاستعلام يشمل `in_progress`. لا كسر وظيفي حاليًا لكن الاسم مضلل وصيانةً خطِر. |
| BWS-08 | Medium | `BarberWorkStation.tsx:127` | `appointments.map((apt: any) => …)` و`appointment: any` في الـ hook — لا أنواع؛ الحقول المقروءة (`customer?.name`، `customer_name`، `appointment_time`، `start_time`) مزيج من تسميات الواجهة القديمة و`/queue` الحالي (`customer_name`, `start_time`). `customer?.name` غير موجود في استجابة الطابور أصلًا → يسقط دائمًا على `customer_name`. |
| BWS-09 | Low | `BarberWorkStation.tsx:94-103` | فرع `if (!appointment) { if (loading) … }` ميت: `loading` فُحص قبله في السطر 67 وأُعيد منه — لا يمكن الوصول هنا و`loading` صحيح. |
| BWS-10 | Low | `BarberWorkStation.tsx:67-78` | شاشة تحميل `min-h-screen` داخل مخطط التطبيق (هيدر/سايدبار موجودان) — قفزة ارتفاع وميض. |
| BWS-11 | Low | `useBarberWorkStation.ts:130-134` | البقشيش يُرسل كstring خام (`tipAmount`)؛ `TipPayload.amount: float` يقبله، لكن لا حد أدنى/أقصى ولا رفض لسالب (الخادم يقصّ `max(0.0, …)` `barber.py:1678`) — تجربة "قبلت ولا تدري". |

**نقاط قوة:** حوارا الإنهاء/الإلغاء يستخدمان `ConfirmDialog`-style components سليمة؛ رسالة الإلغاء تحذّر "لا يمكن التراجع"؛ حالة فراغ واضحة مع زر تحديث.

## 5. Frontend Findings

- hook واحد يجمع التحميل+المؤقّت+الإجراءات — مقبول الحجم، لكن `any` في كل مكان (BWS-08) ويخالف نمط `BarberQueueRow` الموجود في اللوحة.
- لا cleanup لـ `toast`/مؤقّت عند فك التركيب في `handleStartTimer` (الطافي في BWS-06).
- `audioEnabled` state موجود ولا شيء يستخدمه (لا صوت تنبيه أصلًا) — ميزة معلنة معطلة.
- لا اختبارات (لا hook، لا dialogs).

## 6. Backend Findings

- **BWS-12 (High):** `POST /barber/appointments/{id}/tip` (`barber.py:1666-1682`) **يسجّل البقشيش كسطر نصي في `appointment.notes`**: `tip_line = f"بقشيش: {amount} (تاريخ)"` ثم يُلحق بالملاحظات. النتيجة:
  1. لا سجل مالي للبقشيش (لا عمولة، لا تقرير، لا ربط بفاتورة) — المال المسجل نظريًا لا يُتابع.
  2. تضخيم `notes` بلا حد (كل إنهاء يضيف سطرًا)، والملاحظات تُعرض في عدة شاشات (الطابور، الجدول، الكاشير) فتتلوث.
  3. لا idempotency: نقرتان متتاليتان (أو إعادة محاولة بعد timeout) = سطران.
  4. `_assert_appointment_access` موجود — الصلاحية سليمة.
- `update-status` محكوم (انتقالات/ملكية/بصمة `started_at`/بث WS) — جيد.
- **BWS-13 (Medium):** لا نقطة نهاية لحفظ ملاحظات الجلسة أو المنتجات المستهلكة (لا `PUT /barber/appointments/{id}` ولا ربط appointment_services بالمنتجات). القرار مطلوب: بناء الحفظ (يرتبط بالمخزون) أم حذف الواجهة (BWS-02/03/04).

## 7. Database Findings

- `appointments.notes` عمود نص حر — استخدام BWS-12 يحوله إلى مخزن بيانات زبائني. إن استمر، يلزم جدول `appointment_tips` (مبلغ، وقت، مسجِّل، مرتبط بفاتورة إن وُجدت) مع فهرس.
- `started_at` UTC naive — القراءة صحيحة في الواجهة (التحويل موثق).

## 8. Security Findings

- البوابة والملكية (`_assert_appointment_access`) سليمتان؛ لا IDOR في إنهاء/إلغاء حجز حلاق آخر (403).
- لا rate limiting على tip/update-status — **Low** (عملية داخلية مصادَقة).

## 9. ERP Logic Findings

- BWS-02/BWS-12 هو خطر ERP الحقيقي: **سلسلة المال (منتجات + بقشيش) تنقطع عند الحلاق** — ما يُسلَّم للعميل ولا يُحصَّل في POS لا أثر له في الإيراد. إن كانت السياسة أن البقشيش يُحصّل في POS فلا مكان له في حوار إنهاء الخدمة؛ وإن كان يُسجَّل هنا فلا بد أن يصبح قيدًا/سجلًا حقيقيًا.

## 10. Redesign Level

**Level 2 (UX Redesign)** — الوظائف سليمة contractualًا، لكن التدفق (منتجات/ملاحظات/بقشيش/مؤقّت) يحتاج إعادة ترتيب حول "ما يُحفظ فعلًا" وحول الربط باللوحة (BRD-01).

## 11. Design A / Design B

انظر `../mockups/barber-designs.html` (نموذج المحطة). التوصية: **Design A** — بطاقة خدمة كبيرة + أزرار حاسمة (بدء/إيقاف حقيقي/إنهاء) + قائمة منتجات من المخزون، لأن الشاشة تُستعمل واقفًا وبلمسة واحدة.

## 12. Features Proposal

1. حفظ الملاحظات والمنتجات مع الإنهاء (أو حذف الواجهة — قرار المستخدم).
2. منتجات من كتالوج المخزون (`/inventory` موجود) بدل `prompt()`.
3. جدول `appointment_tips` حقيقي (إن اختارت الإدارة تتبّع البقشيش).
4. إيقاف مؤقّت حقيقي (حفظ `paused_at`/استئناف) أو إزالة زر الإيقاف.
5. زر "ابدأ الخدمة" من طابور اللوحة (BRD-01) يفتح هذه الصفحة مباشرة.

## 13. Before / After (توقع)

- المنتجات/الملاحظات: من تضيع بصمت إلى إما محفوظة أو غير موجودة أصلًا (لا حالة ثالثة غامضة).
- الإجمالي المعروض في حوار الإنهاء: من رقم يتضمن مبالغ لا تُرحَّل إلى مطابق لما يُرحَّل فعلًا.

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 6 | بطاقات جيدة، خطأ إملائي ظاهر يوميًا |
| UX | 4 | BWS-02..06 |
| Frontend | 5 | `any`، promise طافي، كود ميت |
| Backend | 6 | update-status ممتاز، tip نصي في notes |
| Database | 6 | notes كمخزن بيانات |
| Security | 8 | ملكية صحيحة |
| Performance | 8 | خفيف |
| Maintainability | 4 | بلا اختبارات + any |
| ERP Logic | 3 | انقطاع سلسلة المال |

## 15. Prioritized Findings

- **Critical:** BWS-01 (خطأ إملائي)، BWS-02 (منتجات لا تُحفظ + إجمالي مضلل).
- **High:** BWS-03، BWS-04، BWS-12 (tip في notes).
- **Medium:** BWS-05..08، BWS-13.
- **Low:** BWS-09..11.

## 16. Implementation Impact

- Frontend: `BarberWorkStation.tsx`، `useBarberWorkStation.ts`، `ServiceDetailsPanel.tsx`، `QuickActionsPanel.tsx`.
- Backend: `barber.py` (tip + نقطة حفظ ملاحظات/منتجات إن اعتُمدت) — عقدة API جديدة أو تعديل.
- DB: جدول `appointment_tips` إن اعتُمد التتبع المالي.

## 17. Tests & Rollback

- اختبارات: حفظ/فشل الإنهاء مع بقشيش، استعادة المؤقّت من `started_at`، رفض انتقال غير مصرح، (إن بُني) حفظ منتجات.
- التراجع: تغييرات واجهة + endpoint جديد اختياري — قابل للrollback دفعة واحدة.

## 18. Approval Required

1. **قرار مالي/تشغيلي:** هل يُتتبع البقشيش ماليًا (جدول جديد) أم يُحذف من المحطة ويُحصّل في POS؟
2. **قرار:** المنتجات المستهلكة — ربط بالمخزون، أم حذف الحقل؟
3. اعتماد Level 2 + إصلاح BWS-01 فورًا (كلمة واحدة).
