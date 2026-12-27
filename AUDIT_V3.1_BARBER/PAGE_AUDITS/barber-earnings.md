# PAGE AUDIT — `/barber/earnings` (أرباحي)

> **الوضع:** READ-ONLY، تقرير فقط.
> **التاريخ:** 2026-12-16

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | الأرباح والعمولات |
| المسار | `/barber/earnings` (`route-registry.tsx:503-516`) — `ROLES.BARBER_ONLY` |
| الوظيفة | دخل الحلاق: يومي/أسبوعي/شهري/سنوي، عمولات مفصلة، رسوم بيانية، كشوف المرتبات |
| المستخدمون | BARBER |
| الملفات | `pages/barber/BarberEarnings.tsx` (655 سطرًا) |

## 2. Dependency Map

```
BarberEarnings
├─ GET /barber/earnings-summary → barber.py:1343 (today/week/month/pending + cash/card/transfer/other + total_sales + commission_rate)
├─ GET /barber/commissions?period → barber.py:1474 (سطور عمولة لكل فاتورة)
├─ GET /barber/earnings-chart?period → barber.py:1537 (سلسلة يومية)
├─ GET /payroll/mine?limit=100 → payroll.py:386 (كشوف المرتبات، lazy عند فتح التبويب)
├─ GET /exports/payroll/{id}/pdf → exportService.downloadPdf
├─ حالة: earnings, commissions, chartData, payslips, selectedPeriod, activeTab, pagination
└─ Tests: لا شيء (فجوة)
```

## 3. Current State (AS-IS)

- أربع بطاقات KPI (اليوم/الأسبوع/الشهر/المستحق) + محدد فترة (اليوم/الأسبوع/الشهر/السنة) + أربعة تبويبات (نظرة عامة/العمولات/الرسوم/كشوف المرتبات).
- الخلفية المالية للـ API قوية (إصلاحات `_period_bounds` وDecimal والـ buckets موثقة في `barber.py:44-136, 1343-1471`).
- **لكن الواجهة تناقض الخادم في نقطة جوهرية:** معدل العمولة معروض "15%" ثابتًا (BER-01).

## 4. UI/UX Findings

| ID | الشدة | الدليل | الوصف |
|---|---|---|---|
| BER-01 | **High** | `BarberEarnings.tsx:391-396` | **معدل العمولة مكتوب "15%" يدويًا** في بطاقة "معدل العمولة"، بينما `earnings-summary` يرجع `commission_rate` حقيقيًا (string مثل "15%" أو "0%") ولا يُستهلك. حلاق بمعدل مختلف (20% أو 0%) يرى رقمًا كاذبًا في صفحة مخصصة لماله. |
| BER-02 | **High** | `BarberEarnings.tsx:158-161` | زر "تصدير" **ميت**: `<Button>` بلا `onClick` — نقر بلا فعل (و`exportService` مستورد أصلًا ويستخدم في تبويب الكشوف). |
| BER-03 | Medium | `BarberEarnings.tsx:503-559` مقابل `290-416` | تبويب "الرسوم البيانية" يعيد نفس بيانات تبويب "نظرة عامة" (نفس `chartData`) برسومات أخرى — تبويب كامل مكرر؛ و"نظرة عامة" أصلًا فيها اتجاه + دائرة طرق الدفع + معدل العمولة. كثافة بلا قيمة إضافية. |
| BER-04 | Medium | `BarberEarnings.tsx:96-114` | **لا حالة خطأ:** فشل أي من الطلبات الثلاثة → `console.error` والأرقام تبقى أصفارًا/قديمة. الحلاق يرى "دخل اليوم 0" ويظن أنه لم يكسب. (اللوحة عندها ErrorState، هذه لا.) |
| BER-05 | Medium | `BarberEarnings.tsx:336-362` | دائرة طرق الدفع بلا legend نصية — الألوان فقط، والوصولية (عمى الألوان) لا تميز نقدي/بطاقة/تحويل. Tooltip عند hovering وحده. |
| BER-06 | Medium | `BarberEarnings.tsx:489-493` | حالة سطر العمولة ثنائية فقط ("ملغاة"/"مدفوع") بينما `paid` موجود في الاستجابة والحقل `pending` (عمولة شهر غير مسوى) مفهوم قائم في الـ API — سطر "مرحّل للشهر المغلق" لا يميز. |
| BER-07 | Low | `BarberEarnings.tsx:650-653` | **استيراد في آخر الملف بعد المكوّن** (`api`, `exportService`, `Badge`, `useAppLocale`) — يعمل (hoisting) لكنه يكسر إيقاعًا مقروءًا ويشجع على تكرار هذا النمط. |
| BER-08 | Low | `BarberEarnings.tsx:61-66` | `useAppLocale()` و`useAuth()` يُستدعيان قبل تعريف الحالة، و`compactTick` يُعاد إنشاؤه كل render (بلا `useMemo`) — تحقير بسيط. |
| BER-09 | Low | `BarberEarnings.tsx:67` | `activeTab` و`selectedPeriod` غير محفوظين في URL — تحديث الصفحة يعيد كل شيء للوضع الافتراضي. |

**نقاط قوة:** `Money` و`StatusBadge` و`TableCard`+`Pagination` موحّدة؛ تبويب الكشوف lazy مع `alive` flag ضد setState بعد فك التركيب؛ بطاقات KPI مقروءة.

## 5. Frontend Findings

- `commissions/chartData/payslips: any[]` — لا أنواع (بينما `BarberAppointment` في الحجوزات نموذج جيد قابل للتعميم هنا).
- `setEarnings(earningsRes.data || {})` يستبدل الحالة الافتراضية كاملة — لو نقص حقل من الاستجابة يومًا اختفت بطاقات بلا أثر.
- لا i18n (عربي hardcoded) — نفس ازدواج السياسة في BCL.
- لا اختبارات.

## 6. Backend Findings

- `earnings-summary`: periods مغلقة، Decimal، `other` bucket، `pending` مربوط بـ `month_closures` — ممتاز وموثق.
- `commissions`: يستثني المسودات، العمولة صفر للفواتير الملغاة، `limit ≤ 500` — جيد. **BER-10 (Low):** لا pagination offset (limit فقط) — أكثر من 500 سطر شهريًا تُقطع بصمت (نادر في صالون، لكن موثق).
- `earnings-chart`: `period=year` → 365 نقطة في مرة واحدة — مقبول للرسوم. أما **BER-11 (High):** فرغم أن `_period_bounds("today")` يرجع نفس اليوم فعلًا (`barber.py:123-124`)، فإن `earnings-chart` يحسب الأيام بـ `days = 7 if period == "week" else 30 if period == "month" else 365` — أي أن `period=today` يسقط على الفرع الأخير ويرسم **365 يومًا كاملة** بينما الواجهة تعرضه باسم "اليوم" عند اختيار الحلاق ليوم اليوم.
- `/payroll/mine`: `require_any_staff` + ذاتي — سليم.

## 7. Database Findings

- لا migrations. الفهارس على `invoices.barber_id + created_at` تكفي حجم الصالون.

## 8. Security Findings

- كل الطلبات self-scoped (`_get_barber`)؛ `/payroll/mine` ذاتي؛ لا تسريب.
- لا ملاحظات إضافية.

## 9. ERP Logic Findings

- BER-01 + BER-11: صفحة الدخل تعرض رقمين لا يوطآن الحساب (معدل ثابت + رسم "اليوم" سنة) — ثقة الحلاق في صفحه المالية تتآكل. الأرقام الإجمالية نفسها (اليوم/الأسبوع/الشهر/المستحق) صحيحة.

## 10. Redesign Level

**Level 1 (Visual Refresh) + تصحيحات** — البنية صحيحة؛ حذف التبويب المكرر وإصلاح BER-01/02/11.

## 11. Design A / Design B

انظر `../mockups/barber-designs.html`. التوصية: **A** — بطاقة معدل عمولة من الـ API + تبويب واحد للبيانات + جدول عمولات كثيف.

## 12. Features Proposal

1. معدل العمولة من `earnings.commission_rate` (يأتي فعلًا) بدل الثابت.
2. إصلاح `earnings-chart` لـ period=today (أو إزالته من الواجهة).
3. تفعيل زر التصدير (CSV/PDF عبر `exportService` الموجود) أو حذفه.
4. دمج تبويب الرسوم في النظرة العامة (3 تبويبات بدل 4).
5. legend للدائرة + حالة "مرحّل" لسطور العمولة.
6. ErrorState عند فشل التحميل (نمط اللوحة).

## 13. Before / After (توقع)

- معدل العمولة: من ثابت كاذب إلى حقيقي.
- رسم "اليوم": من سنة كاملة إلى اليوم (أو يُحذف التبويب).

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 6 | بطاقات جيدة، تبويب مكرر |
| UX | 5 | BER-02/03/04/09 |
| Frontend | 5 | any، imports آخر الملف |
| Backend | 7 | ممتاز عدا BER-10/11 |
| Database | 8 | سليم |
| Security | 9 | ذاتي بالكامل |
| Performance | 7 | 365 نقطة سنة |
| Maintainability | 4 | بلا اختبارات/i18n، نمط استيراد مكسور |
| ERP Logic | 5 | BER-01/11 |

## 15. Prioritized Findings

- **High:** BER-01، BER-02، BER-11 (رسم اليوم = سنة).
- **Medium:** BER-03..06.
- **Low:** BER-07..10.

## 16. Implementation Impact

- Frontend: `BarberEarnings.tsx` (حذف تبويب، تصحيحات، toast).
- Backend: `barber.py` فرع `earnings-chart` لـ today.
- لا عقود تنكسر.

## 17. Tests & Rollback

- اختبارات: معدل عمولة 20% يظهر 20%، رسم today نقطة/قليل، زر التصدير ينفذ.
- التراجع: revert دفعة واجهة + دالة chart.

## 18. Approval Required

1. حذف تبويب "الرسوم البيانية" أم إبقاؤه بعد الإصلاح؟
2. التصدير: CSV أم PDF أم حذف الزر؟
