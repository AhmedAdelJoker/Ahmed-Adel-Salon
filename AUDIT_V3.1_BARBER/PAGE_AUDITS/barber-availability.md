# PAGE AUDIT — `/barber/availability` (جدولي)

> **الوضع:** READ-ONLY، تقرير فقط.
> **التاريخ:** 2026-12-16

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | ساعات العمل والإجازات |
| المسار | `/barber/availability` (`route-registry.tsx:517-528`) — `ROLES.BARBER_ONLY` |
| الوظيفة | ضبط ساعات عمل الحلاق الأسبوعية + إضافة/تعديل/حذف أيام الإجازة والراحات |
| المستخدمون | BARBER |
| الملفات | `pages/barber/BarberAvailability.tsx` (471 سطرًا) |

## 2. Dependency Map

```
BarberAvailability
├─ GET  /barber/working-hours  → barber.py:1174 (employee_working_hours، مفاتيح أيام إنجليزية)
├─ POST /barber/working-hours  → barber.py:1203 (حذف+إعادة إدراج، الأيام المغلقة تُهمل)
├─ GET  /barber/time-off       → barber.py:1245 (employee_time_off — أيام مفردة!)
├─ POST /barber/time-off       → barber.py:1267
├─ PUT  /barber/time-off/{id}  → barber.py:1293
├─ DELETE /barber/time-off/{id}→ barber.py:1324
├─ حالة: workingHours, timeOff, loading, saving, showTimeOffModal, editingTimeOff, timeOffForm
└─ Tests: backend test_working_hours.py موجود؛ الواجهة بلا اختبارات
```

## 3. Current State (AS-IS)

- قسمان: "ساعات العمل الأسبوعية" (7 صفوف، مفتاح فتح/إغلاق + من/إلى) وزر حفظ عام، و"الإجازات والراحات" (قائمة + حوار إضافة/تعديل).
- **تعطل جوهري مثبت:** زر الحفظ يحفظ، لكن مفتاح "مفتوح" لا يمكن إعادة تشغيله بعد إطفاء اليوم (BAV-01)، وأنواع الإجازات ونطاق التواريخ لا تُخزَّن (BAV-02).

## 4. UI/UX Findings

| ID | الشدة | الدليل | الوصف |
|---|---|---|---|
| BAV-01 | **Critical** | `BarberAvailability.tsx:211-217` | **اليوم الذي يُغلق لا يمكن إعادة فتحه أبدًا:** `Switch disabled={!hours.is_open}` — بمجرد `is_open=false` يصبح المفتاح معطلًا فلا `onCheckedChange` ممكن. وGET يرجع الأيام غير المضبوطة `is_open:false` أصلًا (`barber.py:1190-1192`)، فحلاق جديد يرى **كل الأيام مقفلة ومعطلة ولا يستطيع فتح أي يوم** لبدء ضبط جدول عمله. عطل كامل لوظيفة الصفحة الأساسية. |
| BAV-02 | **Critical** | `BarberAvailability.tsx:64-69, 110-129` + `barber.py:1245-1290` | **نطاق الإجازة والنوع لا يُخزَنان:** الحوار يجمع `start_date`+`end_date`+`type`، لكن `employee_time_off` عمود `off_date` مفرد واحد: `create_my_time_off` يحفظ `payload.start_date` فقط ويتجاهل `end_date` و`type` (يرجع `"type": payload.type or "vacation"` كصدى فقط). إجازة 3 أيام تُسجَّل يومًا واحدًا، ونوع "إجازة مرضية" يعود "إجازة" عند كل تحديث. **فقدان بيانات صامت.** |
| BAV-03 | High | `BarberAvailability.tsx:131-139` | حذف الإجازة عبر `confirm()` أصلية (`هل أنت متأكد من الحذف؟`) — خارج نظام التصميم (`ConfirmDialog` موجود ومستخدَم في `/settings`)، ونص عام بلا اسم اليوم/الإجازة. |
| BAV-04 | High | `BarberAvailability.tsx:98-108` | حفظ الساعات بلا feedback: نجاح أو فشل → `console.error` فقط، لا toast ولا رسالة. الحلاق لا يدري إن حُفظ جدولته فعلًا (وزر `loading` يوجد لكنه يخفي الفشل). |
| BAV-05 | Medium | `BarberAvailability.tsx:153, 404-429` | لا تحقق من تسلسل التواريخ في الحوار: `min` على حقل end يعتمد على `start_date` الحالي، لكن لو غيّر الحلاق start بعد ملء end لا يُصحَّح end تلقائيًا (الخادم لا يتحقق أيضًا — BAV-06). |
| BAV-06 | Medium | `barber.py:1267-1290` | `POST /time-off` لا يتحقق أن `end_date >= start_date` (لأنه لا يخزّن end أصلًا)، ولا يمنع تكرار نفس اليوم، ولا يتحقق أن التاريخ مستقبلي. |
| BAV-07 | Medium | `BarberAvailability.tsx:53` | `const { user } = useAuth();` **غير مستخدم إطلاقًا** في الملف — استيراد/استدعاء ميت. |
| BAV-08 | Medium | `BarberAvailability.tsx:186-260` | صفوف الأيام كلها تُعاد رسمها مع `framer-motion` وتأخير `DAYS_AR.indexOf(day)*0.03` داخل map — `indexOf` بحث خطي (7 عناصر، تحقير) والأنيميشن لا قيمة تشغيلية له في نموذج ضبط. |
| BAV-09 | Low | `BarberAvailability.tsx:41-49` | `DAYS_AR` يبدأ بالأحد بينما الـ backend يخزّن بترتيب Python (الاثنين=0) — التحويل صحيح (`barber.py:1189`) لكن اختلاف الترتيب بين الطبقتين مصدر أخطاء تاريخي (موثق في تعليقات `barber.py:1185-1188` أنه Cause عطل سابق). |
| BAV-10 | Low | `BarberAvailability.tsx:286-295` | حالة فراغ الإجازات بأيقونة `Star` — دلالية مضللة (النجوم ≠ إجازات). |

**نقاط قوة:** تسمية واضحة "يتكرر أسبوعيًا"؛ شارة "عطلة" عند الإغلاق؛ `min` على حقول التاريخ؛ فصل حوار الإضافة/التعديل (`editingTimeOff`).

## 5. Frontend Findings

- `workingHours: Record<string, any>` و`timeOff: any[]` — لا أنواع؛ نموذج اليوم `{is_open, open_time, close_time}` مكرر ضمنيًا.
- لا i18n (عربي hardcoded).
- `handleSaveHours` يرسل كل الأيام (بما المطفأة) — الخادم يتجاهل المطفأة (`barber.py:1231-1233`) فالسلوك سليم رغم أن الواجهة ترسلها.
- لا اختبارات للواجهة (عطل BAV-01 كان سيلتقطه اختبار واحد).

## 6. Backend Findings

- `GET /working-hours`: إرجاع كل الأيام السبعة بقيم افتراضية (مغلقة) — يسهّل الواجهة لكنه سبب ظهور BAV-01 بهذه الحدّة (الافتراضي "مغلق" + تعطيل المفتاح = قفل).
- `POST /working-hours`: حذف+إدراج في transaction واحدة (commit واحد) — جيد؛ **لكن** يوم غير معروف يسقط على `day_of_week=0` (الاثنين) بصمت (`barber.py:1225`) ووقت غير صالح يسقط على 09:00 (`_parse_t`) — لا 422 (BAV-11، Low).
- **BAV-12 (High):** `/time-off` نظام متوازٍ لـ `/barber-presence/leaves` (انظر `PAGE_CONSOLIDATION_ANALYSIS.md`) — جدولان، واجهتان، وسياسة إجازتان للحلاق نفسه.

## 7. Database Findings

- `employee_time_off`: عمود `off_date` مفرد + `reason` — لا يدعم مدى أو نوعًا أو حالة موافقة. أي توحيد نحو `leave_requests` سيهجر هذا الجدول (يحتاج migration نقل بيانات، قرار).

## 8. Security Findings

- كل النقاط self-scoped (`_get_barber`) — لا IDOR.
- لا rate limiting على time-off — Low (داخلي مصادَق).

## 9. ERP Logic Findings

- BAV-02 يجعل ساعات الإجازة غير دقيقة في الحضور/الرواتب التي لا يقرأها هذا المسار حاليًا (محرك الحضور يقرأ `employee_working_hours`) — لكن إن كانت الإدارة تخطط لخصم الإجازات من الرواتب فبيانات BAV-02 المهلوكة ستفسد الحساب.
- BAV-01 يمنع الحلاق من ضبط جدولته أصلًا → محرك الحضور/الانضباط سيعده "غائبًا" عن أيام لا يعملها.

## 10. Redesign Level

**Level 2 (UX Redesign)** — الصفحة معطولة وظيفيًا (BAV-01) ومقسّمة البيانات (BAV-02)؛ تحتاج إصلاح المفتاح + دمج الإجازات في `/barber/requests` (نظام leaves المعتمد).

## 11. Design A / Design B

انظر `../mockups/barber-designs.html` (نموذج "جدولي الموحد"). التوصية: **A** — مفاتيح أيام فعّالة + قسم إجازات محوَّل إلى طلبات (pending/approved) + تأكيد حذف حقيقي.

## 12. Features Proposal

1. إصلاح BAV-01: `disabled` لا يعتمد على `is_open` (المفتاح هو أداة التغيير).
2. نقل الإجازات إلى `/barber-presence/leaves` (نطاق + نوع + موافقة) وإزالة `/barber/time-off` من الواجهة (قرار المستخدم).
3. `ConfirmDialog` بدل `confirm()`.
4. toast نجاح/فشل الحفظ.
5. تحقق تواريخ (end ≥ start) في الواجهة والخادم.
6. حذف `user` غير المستخدم.

## 13. Before / After (توقع)

- ضبط الجدول: من مستحيل (كل الأيام معطلة) إلى يعمل من أول زيارة.
- الإجازة: من يوم واحد مفروض إلى مدى موافَق عليه.

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 5 | تخطيط نظيف، مفاتيح معطلة |
| UX | 2 | BAV-01/02/03/04 |
| Frontend | 4 | any، بلا اختبارات، متغير ميت |
| Backend | 5 | time-off منقوص، fallbacks صامتة |
| Database | 4 | جدول لا يدعم المدى/النوع/الحالة |
| Security | 8 | ذاتي سليم |
| Performance | 8 | خفيف |
| Maintainability | 4 | بلا i18n/اختبارات |
| ERP Logic | 3 | إجازات مهلوكة |

## 15. Prioritized Findings

- **Critical:** BAV-01، BAV-02.
- **High:** BAV-03، BAV-04، BAV-12.
- **Medium:** BAV-05..08.
- **Low:** BAV-09..11.

## 16. Implementation Impact

- Frontend: `BarberAvailability.tsx` (مفتاح + confirm + toast).
- Backend: `barber.py` (تحقق تواريخ) أو إزالة `/time-off` بعد التحويل.
- DB: هجرة نقل `employee_time_off → leave_requests` إن اعتُمد التوحيد.

## 17. Tests & Rollback

- اختبارات: فتح/إغلاق يوم وإعادة فتحه، حفظ واسترجاع، حذف بتأكيد، إجازة بمدى.
- التراجع: revert واجهة + إبقاء `/time-off` API يعمل حتى استقرار التحويل.

## 18. Approval Required

1. إصلاح BAV-01 فورًا (مستقل ولا يحتاج قرارًا) — اعتماد؟
2. توحيد الإجازات في `/barber/requests` (leaves) وهل نهجر `employee_time_off`؟
3. تفعيل `ConfirmDialog` وtoast الحفظ؟
