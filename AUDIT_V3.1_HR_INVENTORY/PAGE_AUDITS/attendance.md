# Page Audit — الحضور والانضباط (`/attendance`) · ID: `ATT-*`

> **READ-ONLY.** لم يُعدَّل أي كود. جميع التوصيات تنتظر موافقتك (`APPROVAL.md`).
> وسوم: ✅ Verified · 🔷 Likely · 🧪 Needs Testing · 💡 Recommendation.

---

## 1) Page Identity

| الحقل | القيمة |
|-------|--------|
| المسار | `/attendance` (+ `?tab=&sub=` للتبويبات، `?employeeId=` للفلترة) |
| الأدوار | `[...ROLES.MANAGEMENT, "ACCOUNTANT"]` = OWNER/ADMIN/MANAGER/ACCOUNTANT |
| المكوّن | `frontend/src/pages/manager/AttendanceManagement.tsx` (594 سطر) + `features/attendance/*` |
| العنوان | `الحضور والانضباط` (h1، ✅ Verified live) |
| الوظيفة | 4 مناطق: اليوم / السجلات (تسجيل·تقويم·أرشيف) / الإجازات / المالية (تحليلات·جزاءات). تسجيل يدوي، بصمة، استيراد، إجازات، جزاءات، PIN لإلغاء الغرامة. |
| الحالة الحية | 0 حاضر/0 متأخر/0%، 2 مجدول pending، 0 أخطاء، axe = 0. مفاتيح خام ظاهرة (ATT-01). |

---

## 2) Dependency Map

```
AttendanceManagement.tsx
├── useAttendanceData({ t }) → React Query (current/employees/working-hours/absence/history/leaves/penalties)
├── features/attendance/components/
│   ├── AttendancePageHeader, AttendanceAreaNav, AttendanceSubNav, AttendanceCommandBar
│   ├── AttendanceStatsCards, AttendanceDashboardView (اليوم)
│   ├── RegisterView, CalendarView, ArchiveView (السجلات)
│   ├── LeavesView, NewLeaveDialog (الإجازات)
│   ├── MonthlyView, PenaltiesView, MonthlyRegister (المالية)
│   ├── AttendanceSettingsDialog, AttendanceDayDetailDialog, PunchCorrectionDialogs
│   └── AttendanceViewSkeleton
├── features/attendance/api/savedViews.ts → /saved-views?kind=attendance
├── useSocket() → attendance_update/attendance_refresh (live refresh)
└── utils/attendance.ts (resolveAttendanceRoute, ATTENDANCE_AREAS/SUB_TABS, exportAttendancePDF, exportPenaltiesCsv)
```

**Backend:** `endpoints/barber_presence*.py` (board/analytics/leaves/penalties/register/imports/common) + `endpoints/attendance.py` (legacy fingerprint) + `services/attendance_service.py` + `services/absence_service.py`.

---

## 3) Current State

- ✅ **يعمل وظيفياً:** لوحة اليوم (حاضر/متأخر/ساعات/معدل)، سجلات (تقويم/أرشيف)، إجازات، جزاءات، تسجيل يدوي، بصمة، استيراد، إعدادات ساعات العمل، PIN.
- ✅ **Live refresh** عبر WebSocket (أحداث البصمة/الإجازات) مع guard ضد الـ storm.
- ✅ **URL routing** (`?tab=&sub=`) مع backwards-compat للتبويبات القديمة (`resolveAttendanceRoute`).
- ✅ **معدل الغرامة** من الـ backend (ليس hardcoded) — يتفق مع payroll.
- 🟠 **ATT-01:** 27 مفتاح `attendance.*` ناقص → نص خام (`tabRecords`, `tabFinancial`, `statusAll`, `yesterdaySummary`, `savedViews`, `exportCsv`, `noRecordsForFilter`…).
- 🟢 **ATT-02:** `month-register` يتطلب year/month (موثّق، الواجهة تمررهما صحيح).

---

## 4) UI/UX

**نقاط القوة:**
- ✅ RTL، 4 مناطق + تبويبات فرعية، شريط أوامر (بحث/تواريخ/تصدير/تحديث/إعدادات).
- ✅ لوحة اليوم مع «أمس» و«غياب اليوم» وtimeline.
- ✅ تقويم شهري + سجل شهر + جزاءات + إجازات.
- ✅ Settings dialog لساعات العمل لكل يوم + PIN.

**نقاط الضعف:**
- 🟠 مفاتيح خام في `AttendanceAreaNav`/`AttendanceDashboardView`/`AttendanceHeader`.
- 🟢 كثافة معلوماتية عالية (كثير من التبويبات) — يحتاج onboarding.
- 🟢 `AttendanceStatsCards` معدل الحضور يعرض «؟» عند غياب بيانات (جيد، لكن قد يربك).

---

## 5) Frontend

| البند | الحالة | مرجع |
|-------|--------|------|
| data | React Query (7 استعلامات) | `useAttendanceData.ts` L76-177 |
| stable empties | `EMPTY_*` لتجنب update-depth loop | L30-33 |
| URL routing | `resolveAttendanceRoute` + effect | `AttendanceManagement.tsx` L73-110 |
| live refresh | socket notifications + 2s guard | L137-151 |
| permissions UI | `canApproveLeaves` = OWNER/ADMIN/MANAGER/ACCOUNTANT | L153-155 |
| i18n | ❌ 27 مفتاح ناقص | فحص آلي |
| error handling | ✅ `loadError` + `secondaryError` (degradation) | `useAttendanceData.ts` L248-261 |

---

## 6) Backend

| Endpoint | Gate | الملاحظات |
|----------|------|-----------|
| `GET /barber-presence/current` | `require_any_staff` | board L233-234 |
| `GET /barber-presence/absence-today` | `require_any_staff` | L36-37 |
| `GET /barber-presence/working-hours` | `require_any_staff` | analytics L146-147 |
| `GET /barber-presence/history` | `require_cashier_manager_owner` | L305-312 |
| `GET /barber-presence/month-register` | `require_cashier_manager_owner` | L47-52 (يتطلب year/month) |
| `GET /barber-presence/leaves` | `require_any_staff` (barber→own، غير manager→403) | leaves L24-36 |
| `POST /barber-presence/leaves` | `require_any_staff` + `_require_employee_scope` | L56-68 |
| `PATCH /barber-presence/leaves/{id}` | `require_owner_or_manager` | L129-134 |
| `GET /barber-presence/penalties` | `require_any_staff` (barber→own، غير management→403) | L297-310 |
| `PATCH /barber-presence/penalties/{id}` | `require_owner_or_manager` + PIN + rate limit | L81-89 |
| `POST /barber-presence/penalties/compute-absence` | `require_owner_or_manager` + rate limit | L230-237 |
| `POST /barber-presence/register` | `require_cashier_manager_owner` | register L26-33 |
| `PATCH /barber-presence/logs/{id}/correct` | `require_owner_or_manager` + rate limit | L98-108 |
| `DELETE /barber-presence/logs/{id}` | `require_owner_or_manager` + rate limit | L150-160 |
| `POST /attendance/fingerprint` | `require_owner_or_manager` + rate limit + idempotency | attendance.py L104-114 |

**منطق قوي:**
- ✅ كل الكتابة عبر `apply_punch` (state machine + late policy + penalties) — لا ازدواج.
- ✅ PIN إلغاء الغرامة مع brute-force lockout (5 failures → 15min) + rate limit.
- ✅ `month_is_locked` يمنع تعديل الأشهر المقفلة.
- ✅ audit log لكل تسجيل يدوي/تصحيح/حذف/بصمة.
- ✅ idempotency key للبصمة (يمنع الازدواج).
- ✅ salon-local day bounds (لا انزلاق UTC).

---

## 7) Database

- `employee_presence_logs`, `attendance_penalties`, `leave_requests`, `employee_time_off`, `employee_working_hours`, `business_settings` (working_hours, penalty PIN hash), `month_closures`.
- ✅ PIN مخزّن hash (`penalty_cancel_pin_hash`).
- 🟢 مراجعة: فهرسة `(employee_id, created_at)` للـ presence (🧪).

---

## 8) Security

| البند | الحالة |
|-------|--------|
| Authentication | ✅ |
| Authorization | ✅ متطابق (صفحة = management+accountant؛ writes = owner_or_manager) |
| Scoping | ✅ barber يرى جزاءاته/إجازاته فقط |
| PIN | ✅ hash + lockout + rate limit |
| Idempotency | ✅ بصمة |
| Audit | ✅ شامل |
| Rate limiting | ✅ على PIN/correct/remove/fingerprint/compute |

**🟢 ملاحظة:** `POST /barber-presence/register` gate = `require_cashier_manager_owner` (يشمل accountant) — الواجهة allows management+accountant فقط. متسق تقريباً.

---

## 9) ERP Logic

- ✅ **دورة الحضور:** punch → state machine → late policy → penalty → payroll.
- ✅ **الإجازات:** request → approve/reject (owner/manager) → absence detection.
- ✅ **الجزاءات:** auto (من التأخر/الغياب) + manual + waive (PIN) → payroll deduction.
- ✅ **قفل الشهر** يجمّد الجزاءات.
- 💡 **ERP:** «معدل الحضور» يحسب على المجدولين (لا المتواجدين) — صحيح وموثق (L96-99).

---

## 10) Redesign Level

**Level 2 — ترجمة/تنظيف.** منطقياً وأمانياً متقدم؛ المطلوب i18n + تبسيط onboarding.

---

## 11) Design A/B + Recommendation

| | **Design A (الحالي)** | **Design B (مقترح)** |
|---|----------------------|----------------------|
| المفاتيح | خام (27) | مترجمة ar/en |
| التبويبات | 4 مناطق + فرعية | + onboarding/tour |
| الإحصاءات | 4 بطاقات | + tooltip شرح «معدل الحضور» |

**💡 التوصية: Design B** (i18n أولاً).

---

## 12) Features Proposal

1. 💡 **i18n** لمفاتيح attendance الناقصة (27 مفتاح).
2. 💡 **Onboarding/tour** للتبويبات الأربعة.
3. 💡 **تصدير Excel** للجزاءات (حالياً PDF/CSV).
4. 💡 **تنبيه عقود/إجازات** مدمج.

---

## 13) Before/After

| الجانب | Before | After (مقترح) |
|-------|--------|---------------|
| المفاتيح | خام | مترجمة |
| Onboarding | لا | tour |

---

## 14) Scores /10

| البعد | الدرجة | ملاحظة |
|-------|--------|--------|
| الوظيفة | 9/10 | شاملة |
| UX | 7/10 | كثيفة + مفاتيح خام |
| الأداء | 8/10 | React Query |
| الأمان | 10/10 | متين جداً |
| i18n | 3/10 | 27 مفتاح ناقص |
| Accessibility | 9/10 | axe 0 |
| **الإجمالي** | **7.8/10** | |

---

## 15) Prioritized Findings

| ID | أولوية | ملخص |
|----|--------|------|
| ATT-01 | 🟠 | 27 مفتاح `attendance.*` ناقص → نص خام |
| ATT-02 | 🟢 | month-register يتطلب year/month (موثق) |
| ATT-03 | 🟢 | كثافة تبويبات تحتاج onboarding |
| ATT-04 | 🟢 | register gate يشمل accountant (متسق) |

---

## 16) Implementation Impact

| التغيير | الملفات | الخطورة | التراجع |
|---------|---------|---------|----------|
| ATT-01 i18n | `owner.json` (ar/en) | منخفضة | git revert |
| ATT-03 onboarding | `AttendanceManagement.tsx` + component | متوسطة | git revert |

---

## 17) Tests & Rollback

- 🧪 `test_attendance*.py` / `test_barber_presence*.py` (موجودة).
- 🧪 اختبار i18n parity.
- 🧪 playwright → لا نص خام.
- **Rollback:** git revert.

---

## 18) Approval Required

> ⛔ **لم يُنفَّذ شيء.** لإصلاح هذه الصفحة وافق على البنود (مثلاً «ATT-01»).
> نوصي بالأولوية: **ATT-01 (i18n)** ثم **ATT-03**.
