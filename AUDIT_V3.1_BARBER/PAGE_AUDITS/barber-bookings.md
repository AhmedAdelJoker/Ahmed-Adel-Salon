# PAGE AUDIT — `/barber/bookings` (حجوزاتي)

> **الوضع:** READ-ONLY، تقرير فقط.
> **التاريخ:** 2026-12-16

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | حجوزاتي |
| المسار | `/barber/bookings` (`route-registry.tsx:541-552`) — `ROLES.BARBER_ONLY` |
| الوظيفة | عرض مواعيد الحلاق (قائمة مجمّعة بالتاريخ + تقويم شهري) مع فلاتر وتغيير حالة |
| المستخدمون | BARBER |
| الملفات | `pages/barber/BarberBookings.tsx` (123 سطرًا) · `features/barber-bookings/` (hook + QuickStats, BookingsFilters, AppointmentsList, CalendarView) |

## 2. Dependency Map

```
BarberBookings
├─ useBarberBookings
│   ├─ GET /barber/calendar?month=YYYY-MM → barber.py:709 (appointments الشهر كامل)
│   └─ POST /barber/update-status/{id}    → barber.py:576
├─ فلترة محلية: بحث/حالة/تاريخ + تجميع بالتاريخ + أيام التقويم
├─ Auto-refresh كل 30s (useAutoRefresh، silent)
└─ Tests: لا شيء (فجوة)
```

## 3. Current State (AS-IS)

- تبويبان: "قائمة المواعيد" (فلاتر + بطاقات مجمّعة بيومًا) و"التقويم" (شبكة شهرية بعدّادات).
- الكارت مشترك مع بقية التطبيق (`AppointmentCardKit`, `AppointmentStatusBadge`, `AppointmentStatusActions`) — أفضل صفات صفحة بين صفحات الحلاق.
- hook نظيف: أنواع (`BarberAppointment`, `CalendarDay`)، `statusChangeInFlight`، `loadError` معروض عبر `InlineNotice`.

## 4. UI/UX Findings

| ID | الشدة | الدليل | الوصف |
|---|---|---|---|
| BBK-01 | Medium | `route-registry.tsx:380-396` + `route-registry.tsx:541-552` | **ثالث سطح مواعيد للحلاق:** `/appointments` الموحّد مسموح له (`nav.roles` يتضمن BARBER) + هذه الصفحة + تبويب "جدولي" في اللوحة. النطاق على الخادم سليم (الحلاق يرى حجوزاته)، لكن ثلاث واجهات لنفس البيانات تربك المستخدم وتضاعف الصيانة. |
| BBK-02 | Medium | `useBarberBookings.ts:67-89` | جلب **الشهر كامل** ثم فلترة محلية كاملة (بحث/حالة/تاريخ) — مع تقويم شهري هذا مقبول، لكن `GET /barber/calendar` بلا pagination؛ شهر مزدحم = استجابة كبيرة. **Needs Testing** لحجم الاستجابة العملي. |
| BBK-03 | Medium | `useBarberBookings.ts:163, 57-59` | `new Date().toISOString().split("T")[0]` — "اليوم" بتوقيت UTC لا بتوقيت الصالون: بعد منتصف الليل المحلي قد يصنف اليوم خاطئًا (نمط موجود في `BarberSchedule` و`BarberAvailability` أيضًا — يجب استخدام `salon_day` موحد). |
| BBK-04 | Low | `BarberBookings.tsx:49-54` | `PageHeader` مع `className={undefined}` و`badge="الحجوزات"` — عنوان مكرر عن هيدر التطبيق (نمط متبع في صفحات الحلاق كلها). |
| BBK-05 | Low | `useBarberBookings.ts:145-174` | `getCalendarDays` تُعاد كل render بلا memo — مع 31 يومًا × فلترة شهر كامل، تحقير غير مؤثر لكنه قابل للتفادي. |
| BBK-06 | Low | `BarberBookings.tsx` | لا i18n (نصوص عربية hardcoded) — ازدواج السياسة المعروفة. |

**نقاط قوة:** حالات loading/empty/error موجودة؛ الأزرار موحّدة مع لوحة الكاشير؛ refresh صامت لا يمسح القائمة.

## 5. Frontend Findings

- أفضل فصل hook/عرض بعد اللوحة. `statusLabels/statusColors` معاد استخدامها من `lib/barberStatus` (إصلاح موثق).
- `appointments` بلا ترميز optimistic أثناء تغيير الحالة — انتظار إعادة الجلب الكاملة.

## 6. Backend Findings

- `GET /barber/calendar` (لم يُقرأ بالكامل هذه الجولة؛ **Needs Testing**): يلزم التأكد من النطاق (barber_id) ومن شكل الاستجابة `{appointments: [...]}` المطابق لـ `useBarberBookings`.
- `update-status` محكوم الانتقالات — جيد.

## 7. Database Findings

- لا ملاحظات؛ فهارس `barber_id + appointment_date` تكفي حجم الصالون.

## 8. Security Findings

- النطاق self-only عبر `_get_barber`/`barber_id` في `/calendar` — يلزم التأكيد (Needs Testing).
- لا ثغرات واجهة.

## 9. ERP Logic Findings

- لا منطق مالي هنا. التغييرات تمر بمصفوفة الانتقالات نفسها.

## 10. Redesign Level

**Level 1 (Visual Refresh)** — الصفحة سليمة نسبيًا؛ القرار الأهم إداري: إبقاؤها أم دمجها مع `/appointments` (انظر تحليل الدمج).

## 11. Design A / Design B

انظر `../mockups/barber-designs.html`. التوصية: **A** — قائمة كثيفة + تقويم مصغّر جانبي بدل تبويبين.

## 12. Features Proposal

1. توحيد "اليوم" على ساعة الصالون (BBK-03).
2. قرار الدمج مع `/appointments` أو إبقاء صفحة حلاق مخصصة (انظر `PAGE_CONSOLIDATION_ANALYSIS.md`).
3. optimistic update لتغيير الحالة.

## 13. Before / After (توقع)

- مستوى الفوضى: 3 أسطح مواعيد → سطح أو اثنان بقرار واضح.

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 7 | مكونات مشتركة نظيفة |
| UX | 6 | تكرار أسطح |
| Frontend | 7 | hook نظيف، بلا اختبارات |
| Backend | 7 | /calendar غير مفحوص كاملًا |
| Database | 8 | سليم |
| Security | 8 | نطاق ذاتي (يُأكد) |
| Performance | 6 | شهر كامل بلا pagination |
| Maintainability | 6 | بلا i18n/اختبارات |
| ERP Logic | 8 | سليم |

## 15. Prioritized Findings

- **Medium:** BBK-01، BBK-02، BBK-03.
- **Low:** BBK-04..06.

## 16. Implementation Impact

- Frontend: `useBarberBookings.ts`، `BarberBookings.tsx`.
- Backend: تأكيد `/calendar` (قد لا يتغير).

## 17. Tests & Rollback

- اختبارات: تجميع بالتاريخ، فلاتر، "اليوم" بصالون.
- التراجع: revert واجهة.

## 18. Approval Required

1. إبقاء `/barber/bookings` مستقلًا أم الدمج في `/appointments` مع منظور حلاق؟
2. إصلاح BBK-03 (ساعة الصالون)؟
