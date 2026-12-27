# PAGE AUDIT — `/barber` (لوحة الحلاق)

> **الوضع:** READ-ONLY، تقرير فقط.
> **التاريخ:** 2026-12-16
> **الدليل:** كود مصدر (لا لقطات حية — لا حساب حلاق في قاعدة التطوير، انظر `PROJECT_DISCOVERY.md` §1).

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | لوحة الحلاق |
| المسار | `/barber` (`route-registry.tsx:461-474`) — `ROLES.BARBER_ONLY` |
| الوظيفة | نظرة اليوم: عمولة اليوم/الأسبوع، الرصيد المستحق، الحضور، طابور الانتظار، الأداء، جدول اليوم |
| المستخدمون | BARBER فقط |
| الملفات | `pages/barber/BarberDashboard.tsx` · `features/barber-dashboard/` (hook + SalaryHighlight, DashboardStats, QueueTab, PerformanceTab, BarberSchedule) |

## 2. Dependency Map

```
BarberDashboard
├─ useBarberDashboard (React Query، staleTime حي، refetch 30s، WebSocket)
│   ├─ GET /barber/stats            → barber.py:245   (appointments, invoices, salary_advances, employee_presence_logs)
│   ├─ GET /barber/queue            → barber.py:373   (appointments + customers + appointment_services)
│   ├─ GET /barber/earnings-summary → barber.py:1343  (invoices, month_closures)
│   ├─ GET /barber/performance      → barber.py:786
│   ├─ GET /payroll/expected-net    → payroll service (catch → null، غير قاتل)
│   └─ POST /barber/update-status/{id} → barber.py:576 (انتقالات محكومة + بث WS)
├─ BarberSchedule → GET /barber/schedule → barber.py:857 (appointments + business_settings.working_hours!)
└─ Tests: لا شيء (فجوة)
```

## 3. Current State (AS-IS)

- الصفحة الأفضل هندسةً بين صفحات الحلاق: React Query مع `refetchInterval` 30s، بث WebSocket(`appointment_status_changed`) مع فلترة `barber_id`، ومقاومة سباق `statusChangeInFlight` بين التحديث والخلفية (`useBarberDashboard.ts:178-225`).
- حالات الخطأ: `ErrorState` مع إعادة محاولة عند فشل التحميل (`BarberDashboard.tsx:39-49`) — عولجت سابقًا ("فشل التحميل لم يعد يبدو طابورًا فارغًا").
- شارة الحضور تعكس آخر بصمة حضور حقيقية (`presence_status`) لا نصًا ثابتًا (`barber.py:333-350`).
- ثلاثة تبويبات: طابور / أداء / جدول.

## 4. UI/UX Findings

| ID | الشدة | الدليل | الوصف |
|---|---|---|---|
| BRD-01 | **High** | `BarberDashboard.tsx:141-149` + `QueueTab.tsx:146-151` | **لا يوجد مسار من الطابور إلى محطة العمل:** صفوف الطابور تعرض أزرار حالة (`AppointmentStatusActions`) فقط، ولا زر "بدء الخدمة" ينقل إلى `/barber/workstation?appointmentId=…`. الحلاق يبدّل الصفحات يدويًا ثم يعيد اختيار العميل من قائمة المحطة — خطوتان زائدتان في أكثر عملية تكرارًا في اليوم. |
| BRD-02 | Medium | `BarberSchedule.tsx:92-107` + `barber.py:913-920` | تبويب "جدولي" يعرض **ساعات عمل المتجر** (`business_settings`) لا ساعات الحلاق نفسه (`employee_working_hours`) — نفس اسم المفهوم في `/barber/availability` بمصدرين مختلفين، فيظن الحلاق أن جدول المتجر هو جدول عمله. |
| BRD-03 | Medium | `BarberDashboard.tsx:160-163` | تكرار مع `/barber/bookings`: تبويب الجدول (يوم واحد) وطبقة قائمة/تقويم كاملة في صفحة الحجوزات. سطحان لنفس البيانات. |
| BRD-04 | Low | `QueueTab.tsx:89-94` | `framer-motion` مع تأخير تراكمي `i * 0.05` لكل صف — مع طابور 50+ صفًا (limit افتراضي 200) يتأخر ظهور البصريات بلا فائدة تشغيلية. |
| BRD-05 | Low | `BarberDashboard.tsx:71-97` | شارة الحضور + زر التحديث يعرضان `flex-1` على الجوال بحجم `h-11` — مقبولان لكن لا يوجد اختصار لوحة مفاتيح أو إجراء سريع "ابدأ الخدمة" في حالة وجود خدمة جارية. |

**نقاط قوة:** هرمية KPI واضحة (SalaryHighlight ثم بطاقات إحصائية ثم تبويبات)؛ RTL سليم (`ms-1.5` منطقية)؛ أزرار `aria-label` للتحديث.

## 5. Frontend Findings

- **نقاط قوة:** فصل hook/عرض كامل؛ لا منطق أعمال في JSX؛ `loadErrorMessage` موحّد؛ إلغاء التحديثات القديمة عبر React Query.
- `PerformanceTab` و`DashboardStats` يستهلكان نفس `performanceData`/`stats` — لا تكرار طلبات.
- لا `any` في هذا المسار (الأنواع `BarberQueueRow` وغيرها معرّفة) — الاستثناء الوحيد `adaptObject` casts المعقولة.
- **عيوب:** لا اختبارات إطلاقًا (لا hook ولا components)؛ `refetchInterval: 30_000` يعمل أيضًا عندما يكون Tab مخفيًا (لا `refetchIntervalInBackground:false` صريح ولا pause عند الإخفاء — افتراضي المتصفح يخفف، لكن يستحق مراجعة).

## 6. Backend Findings

- `GET /stats`: مبني على Decimal بشكل صحيح، يستثني `is_draft/is_voided`، ويحسب السلف المتبقية فعليًا (`barber.py:317-331`) — إصلاحات موثقة سابقًا.
- **BRD-06 (Low — اتساق API):** `barber.py:355` — `"commission_rate": f"{_dec(barber.commission_rate or 15):.0f}%"` يستخدم `or 15` بينما `_rate_decimal` في نفس الملف يحترم 0% (`barber.py:87-99`). **لم يُتحقق من عرضه في أي واجهة حالية** (لوحة الحلاق لا تعرضه — `DashboardStats.tsx`)، فهو تناقض كامن في الاستجابة لا عطل مرئي؛ يُصحَّح مع BER-01 لأن المصدر نفسه. (اختبار `test_zero_commission_rate_is_respected_not_defaulted` يثبت أن الحساب محترم — أي أن الاستجابة هي الخاطئة فقط.)
- `GET /queue`: pagination + X-Total-Count + allowlist فرز (`_SORTABLE_QUEUE_COLUMNS`) — جيد.
- `POST /update-status`: مصفوفة انتقالات + معروفة الحالات + بصمة `started_at` مرة واحدة + بث WS — جيد جدًا.
- **BRD-07 (Low):** `/queue` يُستدعى مرتين في نفس اللحظة عند فتح اللوحة ثم المحطة (كل صفحة تجلب الطابور كاملًا) — لا cache مشترك بين الصفحتين (React Query key خاص باللوحة فقط).

## 7. Database Findings

- استعلامات الطابور/الإحصاءات مفهرسة على `barber_id + appointment_date + status` ضمنًا عبر أعمدة الفلترة؛ `joinedload/selectinload` منعًا لـ N+1 (موثق في الكود).
- لا migrations مطلوبة من هذه الصفحة.

## 8. Security Findings

- البوابة `require_barber_or_manager` + `_assert_appointment_access` في update-status — صحيح.
- **BRD-08 (Low):** `GET /barber/performance?days=` — يلزم التحقق من سقف `days` (لم يُفحص السطر 786 بالكامل في هذه الجولة؛ **Needs Testing**).

## 9. ERP Logic Findings

- الأرقام المالية (عمولة/سلف/معلق) متسقة مع `earnings-summary` بعد إصلاحات `_period_bounds` — لا تضخم "المستحق" بعد خصم السلف (`net_due`).
- BRD-06 (عرض 15% الخاطئ) هو الخطر ERP الوحيد: حلاق براتب ثابت (0% عمولة) قد يطالب بحقوق لا يملكها بناءً على شاشة اللوحة.

## 10. Redesign Level

**Level 1 (Visual Refresh) + إصلاح تدفق** — البنية والمعلومات سليمة؛ المطلوب ربط الطابور بالمحطة وتوحيد مصادر الجدول.

## 11. Design A / Design B

انظر `../mockups/barber-designs.html` — التصميمان يعيدان ترتيب اللوحة حول "الخدمة الجارية الآن" (بطاقة رئيسية + بدء/إنهاء) بدل التبويبات الثلاث المتساوية. التوصية: **Design A** لكثافة التشغيل.

## 12. Features Proposal

1. زر "ابدأ الخدمة" في صف الطابور → `/barber/workstation?appointmentId=…` (يغني عن اختيار مزدوج).
2. بطاقة "الخدمة الجارية الآن" أعلى اللوحة إن وُجدت (حالة in-service اليوم).
3. توحيد تبويب الجدول مع `/barber/bookings` (إزالة أو تحويل إلى رابط).
4. عرض ساعات الحلاق الشخصية (وليس المتجر) في تبويب الجدول مع تسمية صريحة.

## 13. Before / After (توقع، لا قياس)

- بدء خدمة: من 3 نقرات/صفحتين إلى نقرة واحدة من الطابور.
- دقة رقم العمولة المعروض لحلاق 0%: من خاطئ (15%) إلى مطابق للحساب.

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 7 | هرمية جيدة، تبويبات متساوية لا تعكس الأولوية |
| UX | 5 | BRD-01/02/03 |
| Frontend | 8 | hook نظيف، لا اختبارات |
| Backend | 8 | إصلاحات موثقة، BRD-06 استثناء |
| Database | 8 | استعلامات مضبوطة |
| Security | 9 | صلاحيات وسليمة |
| Performance | 7 | طابور مزدوج الطلب، بلا virtualization |
| Maintainability | 7 | فصل جيد، بلا اختبارات |
| ERP Logic | 7 | BRD-06 |

## 15. Prioritized Findings

- **High:** BRD-01 (لا ربط بالطابور→المحطة).
- **Medium:** BRD-02، BRD-03.
- **Low:** BRD-04، BRD-05، BRD-07، BRD-08 (وBRD-06 اتساق API كامن — مع BER-01).

## 16. Implementation Impact

- Frontend: `QueueTab.tsx`، `BarberDashboard.tsx`، `BarberSchedule.tsx`.
- Backend: سطر `barber.py:355` فقط (اتساق `_rate_decimal`).
- لا جداول ولا عقود API تنكسر (إضافة query/route فقط).

## 17. Tests & Rollback

- اختبارات مقترحة: `useBarberDashboard` (تحليل queue/stats)، اختبار عرض معدل 0%، اختبار زر "ابدأ الخدمة" (تنقل صحيح).
- التراجع: revert دفعة واحدة (تغييرات واجهة + سطر backend).

## 18. Approval Required

- اعتماد Level 1 + ربط الطابور بالمحطة؟
- هل يُحذف تبويب "جدولي" من اللوحة أم يُبقى مع تصحيح المصدر؟
