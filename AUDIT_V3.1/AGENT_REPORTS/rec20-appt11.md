# REC-20 + APPT-11 — تقرير تنفيذ

**التاريخ:** 2026-12-21
**المشروع:** Salon Management Pro
**النطاق:** البندان المتبقيان من جرد `AUDIT_V3.1/AGENT_REPORTS/low-medium-inventory.md`: `REC-20` (Low، maintainability) من `reception-board.md`، و`APPT-11` (Medium، contract) من `appointments.md`.
**البيئة:** Windows · Python 3.12 (`.venv` الجذر) · pytest على SQLite · Vitest 4.1.11 + `tsc --noEmit`.
**ما لم يُفعل:** لا migrations، لا git، لا تثبيت حزم، لا dev servers، لا Playwright.

---

## 1. الحصيلة لكل معرّف

| ID | الحالة | ما نُفّذ / الدليل |
|---|---|---|
| **REC-20** | `fixed` | مصدر واحد لخريطة الأعمدة: `BOARD_COLUMNS` في `backend/app/services/appointments/status.py`، و`reception_board.py` يشتق `_COLUMNS` منه، وسكربت توليد `backend/scripts/generate_appointment_status_ts.py` يكتب `frontend/src/features/reception/generated/boardColumns.ts`، و`constants.ts` يقرأ الملف المولّد. جدول الانتقالات كان موحّدًا أصلًا على القرص (`appointments.py` يعرّف aliases إلى `status.py`) فتحققتُ منه وقفلته باختبار تكافؤ. لم تتغيّر أي حالة أو انتقال. |
| **APPT-11** | `fixed` | عقد `/summary` (`envelope` + `capacity`) كان منفّذًا ومختبرًا على الخادم على القرص؛ الجزء الناقص كان استهلاك الصفحة. أُضيف `useAppointmentSummary` + مفتاح `QUERY_KEYS.appointmentSummary`، و`useBookingsBoard` صار يبني شريط KPI والسعة من `/summary` بدل إعادة الحساب من القائمة. |

---

## 2. REC-20 — تفصيل

### المصادر قبل/بعد

| الطبقة | قبل | بعد |
|---|---|---|
| الباك إند (تجميع اللوحة) | `_COLUMNS` مكتوبة يدويًا في `reception_board.py` | مشتقة من `BOARD_COLUMNS` في `status.py` |
| الباك إند (الانتقالات) | `appointments.py` كان يحمل نسخة من الجدول (أُزيلت قبل هذا البند) | aliases إلى `services/appointments/status.py` — تحققتُ وقفلتُ باختبار |
| الفرونت إند | `constants.ts` تحمل نسخة يدوية من الخريطة | تقرأ `BOARD_COLUMNS` من الملف المولّد |

### آلية التوليد

```bash
python backend/scripts/generate_appointment_status_ts.py          # كتابة الملف
python backend/scripts/generate_appointment_status_ts.py --check  # فشل (exit 1) عند الانحراف
```

- السكربت يحلّ المسارات من موقعه (`backend/scripts` → جذر المستودع) فيعمل من جذر المشروع أو من `backend/`.
- التوليد حتمي: نفس الترتيب ونفس الصياغة في كل مرة، والملف المولّد يحمل رأس «AUTO-GENERATED - do not edit by hand».
- الخريطة تشمل الأعمدة الخمسة الخلفية (`waiting`, `in_service`, `review`, `cashier`, `done`)؛ الواجهة تعرض الأربعة الأولى وتترك `done` للوحة Done.

### إثبات التكافؤ (لا تغيير سلوكي)

- `backend/tests/test_reception_board_columns_source.py`:
  - الملف المولّد الملتزم == مخرجات `render()` الحالية (فشل عند الانحراف).
  - `main(["--check"]) == 0`.
  - `_COLUMNS` في الـ endpoint == `{key: set(statuses)}` من `BOARD_COLUMNS`.
  - `BOARD_COLUMNS` == الخريطة القديمة المثبتة حرفيًا في الاختبار (`LEGACY_COLUMNS`).
  - `appointments._allowed_status_transitions(x) == status.allowed_status_transitions(x)` لكل الحالات الممثلة.
  - الخريطة disjoint والقيم canonical.
- `frontend/src/test/receptionBoard.test.ts`: الخريطة القديمة المكتوبة يدويًا تُقارن بـ `COLUMNS` **و** بـ `BOARD_COLUMNS` المولّد في آن واحد.

---

## 3. APPT-11 — تفصيل

### الجزء الخلفي (موجود على القرص، تحققتُ منه فقط)
- `GET /appointments` يدعم `envelope=true` ويعيد `{items,total,page,page_size,total_pages}` مع إبقاء هيدرات `X-Total-Count` للشكل القديم.
- `GET /appointments/summary` يحسب `capacity_minutes/booked_minutes/utilization_percent` ليوم واحد ملموس من ساعات العمل الحقيقية × مزوّدي الخدمة (محدودة بعدد الكراسي)، ويعيد `None` للنطاقات المتعددة/`all` كما ينص المخطط.
- يغطيه `backend/tests/test_appointment_list_contract.py` (`test_envelope_opt_in_keeps_the_legacy_list_shape`، `test_summary_capacity_comes_from_real_working_hours`).

### الجزء الأمامي (نُفّذ هنا)
- `frontend/src/hooks/useAppointments.ts`:
  - `AppointmentSummary` نوع مطابق لمخطط `AppointmentSummary` الخلفي.
  - `QUERY_KEYS.appointmentSummary(params)` تحت البادئة `["appointments"]` فيُبطلّه نفس مسار إبطال الكاش.
  - `useAppointmentSummary({dateFilter,startDate,endDate,barberId})` مع `placeholderData` لتفادي الوميض عند تغيير الفلتر.
- `frontend/src/features/bookings/utils/board.ts`:
  - `statsFromSummary` — تحويل 1:1 إلى بطاقات KPI الخمس.
  - `capacityFromSummary` — يستخدم `utilization_percent` الحقيقي و`activeCount = total − cancelled − done`، ويعيد `null` إن لم يقدّم الخادم سعة.
- `frontend/src/features/bookings/hooks/useBookingsBoard.ts`:
  - استعلام `/summary` بنفس `dateFilter/startDate/endDate` و`selectedEmployeeId`.
  - `stats` من الخادم فقط (حُذف إعادة العدّ من القائمة).
  - `salonCapacity` من الخادم لليوم الملموس. النطاقات المتعددة تُبقي التقدير الخشن القديم لأن العقد يعيد `null` صراحةً هناك (خيار منتج اختياري: إخفاء المؤشر بدل التقدير — لم أفرضه).

### ملاحظات متبقية (ليست needs-data)
- عدّادات التبويبات في `BookingsToolbar` ما زالت محسوبة من القائمة المعروضة؛ توحيدها مع `/summary` يخص APPT-10 وليس هذا البند. أرقام KPI الآن من الخادم، والتبويبات تعكس المعروض.
- لغة capacity للنطاقات المتعددة محددة بالعقد (`None`) وليست غامضة؛ ما تبقى قرار عرض اختياري.

---

## 4. الملفات

**معدّلة**
- `backend/app/services/appointments/status.py` (`BOARD_COLUMNS`)
- `backend/app/api/v1/endpoints/reception_board.py` (`_COLUMNS` مشتقة)
- `frontend/src/features/reception/constants.ts` (تقرأ المولّد)
- `frontend/src/hooks/useAppointments.ts` (نوع/مفتاح/خطاف summary)
- `frontend/src/features/bookings/utils/board.ts` (مساعدا KPI والسعة)
- `frontend/src/features/bookings/hooks/useBookingsBoard.ts` (استهلاك `/summary`)
- `frontend/src/test/receptionBoard.test.ts` (إثبات التكافؤ)

**جديدة**
- `backend/scripts/generate_appointment_status_ts.py`
- `backend/tests/test_reception_board_columns_source.py`
- `frontend/src/features/reception/generated/boardColumns.ts` (مولّد)
- `frontend/src/test/bookingsSummary.test.tsx`

---

## 5. الاختبارات

### Backend
```bash
cd backend
..\.venv\Scripts\python.exe -m pytest tests/test_appointments.py \
  tests/test_appointment_transition_permissions.py tests/test_appointment_list_contract.py \
  tests/test_appointment_analytics.py tests/test_bookings.py \
  tests/test_frontdesk_wave_fixes.py tests/test_reception_board_columns_source.py -q
```
- **النتيجة: 58 passed** (يشمل 6 اختبارات جديدة).
- `python scripts/generate_appointment_status_ts.py --check` → `Up to date`.

### Frontend
```bash
cd frontend
npx vitest run receptionBoard.test.ts --reporter=dot                     # 11 passed
npx vitest run bookingsSummary.test.tsx --reporter=dot                   # 7 passed
npx vitest run bookingsBoardWindows.test.ts receptionBoardColumn.test.tsx \
  queryKeys.test.ts --no-file-parallelism --reporter=dot                 # 16 passed
npx vitest run receptionBoardRealtime.test.tsx appointmentsBoardCore.test.ts \
  bulkActionBar.test.tsx --no-file-parallelism --reporter=dot            # 14 passed
```
- ملاحظة بيئية: تشغيل عدة ملفات بالتوازي على Windows قد ينتهي بمهلة بدء workers؛ الحل المستخدم `--no-file-parallelism`.
- `npx eslint` على كل الملفات المعدّلة/الجديدة → نظيف.

### Typecheck
```bash
cd frontend && npx tsc --noEmit
```
- **لا أخطاء في أي ملف من هذا التقرير.** الأمر يفشل حاليًا فقط في ملفات خارج النطاق تعمل عليها دفعة أخرى:
  - `src/features/invoices/hooks/useInvoicesData.ts` (3 أخطاء `return_quantities` مفقود في `AdjustmentDialogState`)
  - `src/test/invoicesA11y.test.tsx` (خطأ مماثل)

---

## 6. التراجع (Rollback)

لا تغييرات قاعدة بيانات ولا migrations — تراجع كودي بحت:

1. **REC-20:** احذف `frontend/src/features/reception/generated/boardColumns.ts` و`backend/scripts/generate_appointment_status_ts.py` و`backend/tests/test_reception_board_columns_source.py`؛ أعد `_COLUMNS` اليدوية في `reception_board.py`، و`statuses` المكتوبة في `constants.ts`، والاختبار القديم في `receptionBoard.test.ts`. `BOARD_COLUMNS` في `status.py` يمكن إبقاؤه (بيانات وصفية غير مستهلكة) أو حذفه.
2. **APPT-11:** احذف `useAppointmentSummary`/`AppointmentSummary`/`appointmentSummary` من `useAppointments.ts`، ومساعدي `board.ts`، و`bookingsSummary.test.tsx`؛ وأعد `stats` و`salonCapacity` المحليين في `useBookingsBoard.ts`. الـ endpoint الخلفي لا يتأثر.
3. بعد أي تراجع أعد تشغيل المجموعتين أعلاه؛ `test_reception_board_columns_source.py` و`bookingsSummary.test.tsx` هما شبكة الأمان.
