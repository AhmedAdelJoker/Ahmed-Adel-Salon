# تدقيق صفحة `/appointments` — المواعيد (Unified List / Timeline)

> **النطاق:** صفحة واحدة فقط: `/appointments` بسطحها الموحّد `?view=list|timeline`، مع تتبّع كامل لسلسلتها: components → hooks/state → services → API → backend services → models/tables → permissions → tests. `/bookings` و`/schedule` مجرد redirects.
> **الوضع:** READ-ONLY. لم يُعدَّل أي ملف مصدر، ولم تُشغَّل اختبارات أو سيرفرات أو migrations، ولم تُفتح ملفات `.env`.
> **حالة الدليل:** `Verified` = مقروء من الكود الحالي؛ `Likely` = استنتاج سلوكي قوي من الكود دون تشغيل؛ `Needs Testing` = يحتاج تشغيلًا؛ `Recommendation` = اقتراح.
> **التاريخ:** 2026-12-15. **المراجع:** الكود الحالي هو الحكم؛ تقارير `docs/reports/PAGE_AUDIT_APPOINTMENTS.md` و`2026-12-13-appointments-world-class-review-ar.md` استُخدمت كسياق فقط ولم يُبنَ عليها أي ادعاء.

---

## 1. Page Identity

| الحقل | القيمة |
|---|---|
| الاسم | المواعيد (Appointments / Bookings unified surface) |
| المسار | `/appointments` — `?view=list` (افتراضي، بطاقات/لوحة) أو `?view=timeline` (مخطط يوم/أسبوع/قائمة) |
| Redirects | `/bookings` → `/appointments?view=list`، `/schedule` → `/appointments?view=timeline` — `frontend/src/app/route-registry.tsx:376-408` |
| الوظيفة | إدارة دورة حياة الموعد: إنشاء/تعديل، تفعيل، تغيير حالة، إعادة جدولة، إلغاء، سحب وإفلات بين الخبراء، تحويل إلى POS، إصدار فاتورة، قائمة انتظار، قوالب خدمات، تحليلات، تصدير |
| المستخدمون | `ROLES.OPERATIONS = OWNER/ADMIN/MANAGER/CASHIER/BARBER` — `frontend/src/app/route-registry.tsx:49` |
| ملف الصفحة (host) | `frontend/src/pages/cashier/Bookings.tsx` |
| سطح الـ timeline | `frontend/src/pages/cashier/Schedule.tsx` (مضمّن عبر `SchedulePageSafe embedded`) |
| المكونات الداخلية | `frontend/src/features/bookings/components/*`، `frontend/src/features/appointments/*`، `frontend/src/features/schedule/*` |
| الحالة المشتركة | `BookingsProvider` / `useBookingsData` — `frontend/src/features/bookings/state/BookingsContext.tsx` |
| المتجر (State) | React Context فوق TanStack Query (لا Zustand) — `BookingsContext.tsx:14-23` |

---

## 2. Dependency Map

| الطبقة | العناصر (بالأدلة) |
|---|---|
| **Components** | `Bookings.tsx` → `SalonCapacityBanner`, `BookingsStatsGrid`, `BookingsHeaderActions`, `BookingsToolbar`, `BookingsBoardContent`, `BookingFormDialog`, `CancelBookingDialog` (`Bookings.tsx:8-17`, `116-137`)؛ `BookingsBoardContent` → `BookingCardFull` + `RescheduleBookingDialog` (`BookingsBoardContent.tsx:143-161, 311-318`)؛ `WaitlistPanel` و`AppointmentsAnalyticsDialog` مضمّنان عبر الهيدر/البانر (`BookingsHeaderActions.tsx:51`, `SalonCapacityBanner.tsx:69`)؛ **غير مضمّنين:** `AppointmentDetailDrawer` و`BulkActionBar` (`components/index.ts:11-12` فقط). Timeline: `Schedule.tsx` → `Toolbar, ScheduleStatsBar, DayBoard, WeekBoard, ListView, ScheduleModal, AgendaPanel` (`Schedule.tsx:15-32`). |
| **Hooks/State** | `useBookingsData` يجمع: `useBookingsBoard` (فلاتر + queries + مشتقات) + `useAppointmentOfflineSync` + `useBookingUiState` + `useBookingActions` + `useBookingForm` (`useBookingsData.ts:36-51`)؛ Timeline: `useSchedule` (`features/schedule/hooks/useSchedule.tsx`). |
| **Services (front)** | `services/api` (axios)، `services/apiAdapter` (`adaptList`)، `hooks/useAppointments` (React Query + مفاتيح)، `lib/offline/appointmentQueue`، `services/businessSettingsService`، `scheduleService` (`features/bookings/services/scheduleService.ts`). |
| **API endpoints** | `GET /appointments` (paged)، `GET /appointments/{id}`، `GET /appointments/summary` (غير مستخدم)، `GET /appointments/analytics`، `GET /appointments/check-conflict`، `GET /appointments/check-customer-duplicate`، `GET /appointments/available-slots`، `GET/PUT /appointments/templates`، `POST /appointments`، `PATCH /appointments/{id}`، `PATCH /appointments/{id}/status`، `PATCH /appointments/{id}/assign-barber`، `POST /appointments/bulk-action`، `GET /appointments/{id}/status-history`، `GET /appointments/export/pdf`، `POST /appointments/{id}/issue-invoice`؛ مساندة: `GET /employees/active`، `GET /services`، `GET /service-categories`، `GET /customers/search`، `POST /customers`، `GET/PATCH/DELETE /waitlist*`، `GET /barbers`، `GET /business-settings`. |
| **Backend services** | `app/services/appointments/*` (`slot_rules, persistence, status, serialization, bulk_actions, analytics, date_filters, events, templates`)؛ `booking_scheduler`؛ `scheduling_service` (غير مستخدم)؛ `appointment_expiry_service`؛ `appointment_status_history`؛ `cleanup_service`؛ `pos_checkout_service`؛ `financial_policy`؛ `manager_approval_service`؛ `websocket.manager`. Endpoints: `appointments.py`, `appointments_bulk.py`, `appointments_analytics.py`, `appointments_templates.py`, `appointments_export.py`, `appointments_invoicing.py`, `bookings.py`, `waitlist.py`, `booking_public.py`. |
| **Tables** | `appointments`, `appointment_services`, `appointment_status_history`, `customers`, `employees`, `employee_working_hours`, `employee_time_off`, `services`, `service_categories`, `invoices`, `invoice_items`, `invoice_payments`, `service_sessions`, `waitlist_entries`, `business_settings` (ساعات العمل + القوالب JSON)، `activity_logs`, `customer_cancellation_logs`, `users`, `pos_shifts`. |
| **Permissions** | Frontend: `ROLES.OPERATIONS` على المسار (`route-registry.tsx:49,382`)؛ Backend: `require_any_staff` / `require_cashier_manager_owner(_read/_write)` / `require_manage_appointments` (مستورد وغير مستخدم — `appointments.py:73-78`)؛ مصفوفة الانتقالات `transition_permission_denied` (`backend/app/core/booking_status.py:48-79`)؛ تحديد نطاق الخبير/الحلاق في بعض endpoints فقط. |
| **Tests** | Backend: `test_appointments.py`, `test_appointment_slot_safety.py`, `test_booking_slot_integrity.py`, `test_appointment_versioning.py`, `test_appointment_transition_permissions.py`, `test_appointment_list_contract.py`, `test_appointment_bulk_actions.py`, `test_appointment_analytics.py`, `test_appointment_templates.py`, `test_appointment_export.py`, `test_appointment_invoice_unification.py`, `test_appointment_integrity_constraints.py`, `test_appointments_auto_cancel_access.py`, `test_scheduler_single_flight.py`, `test_bookings.py`. Frontend: `appointmentsBoardCore.test.ts`, `appointmentsOptimistic.test.ts`, `appointmentsPagination.test.ts`, `appointmentOfflineQueue.test.ts`, `appointmentDetailDrawer.test.tsx`, `bulkActionBar.test.tsx`, `waitlistPanel.test.tsx`, `queryKeys.test.ts`, وe2e `appointments-drag.spec.ts`. |

---

## 3. Current State (AS-IS)

**التوجيه والسطح:**
- مسار واحد Host هو `Bookings`، ويقرأ `?view` من `useSearchParams`: `timeline` أو `list` افتراضيًا (`Bookings.tsx:59-66`).
- عند `timeline` تُضمَّن صفحة `Schedule` كاملة داخل الـ Host (`Bookings.tsx:113-114`)، مع بقاء `BookingsProvider` و`useBookingsData` وكل الحوارات مركّبة (`Bookings.tsx:29-35, 134-137`).

**سطح القائمة (`?view=list`) — المركّب فعليًا:**
- Header بعنوان/وصف مترجمين وشارة اتصال، وأزرار: Saved Views، Reception، POS، Waitlist، تبديل Grid/Board، تبديل List/Timeline، و«حجز جديد» (`Bookings.tsx:71-111`؛ `BookingsHeaderActions.tsx:30-109`؛ `BookingsToolbar.tsx`).
- Banner سعة الصالون + شريط KPI + شريط أدوات (بحث/خبير/فترات تاريخ/تبويبات حالة/فلاتر سريعة/حالة الاتصال/تحديث/طابور offline) + محتوى شبكة أو لوحة Kanban + حوار إنشاء/تعديل + حوار إلغاء (`Bookings.tsx:117-137`).
- **غير مركّب:** `AppointmentDetailDrawer` و`BulkActionBar`. زر «التفاصيل» في البطاقة يضبط `detailBooking` لكن لا شيء يعرضه (`BookingsBoardContent.tsx:276, 156`؛ `useBookingUiState.ts:21`)، وتحديد البطاقات يضبط `selectedBookingIds` دون أي شريط إجراءات (`useBookingUiState.ts:22-27`؛ `BookingsBoardContent.tsx:157`).

**سطح الـ Timeline (`?view=timeline`):**
- Schedule بـ Day/Week/List، Agenda Panel، Stats Bar، Toolbar، مودال تفاصيل، DnD عبر `@dnd-kit` مع `KeyboardSensor` (`Schedule.tsx:141-308`؛ `useSchedule.tsx:492-498`).
- Drag يترجم إلى `PATCH /appointments/{id}` عبر `scheduleService.moveAppointment` (`useSchedule.tsx:364-455`؛ `scheduleService.ts:24-27`).
- `Schedule` تعيد رسم `PageShell` خاصة بها داخل `PageShell` الخاصة بالـ Host (`Bookings.tsx:69` + `Schedule.tsx:100`) — تداخل حاويتين.

**تدفق البيانات:**
- `useAppointments` يجلب نطاق التاريخ على صفحات 500 صفًا حتى `X-Total-Count` بحد أمان 5000 (`useAppointments.ts:53-104`)، ثم تُفلتر النتائج **كلها في المتصفح** (`useBookingsBoard.ts:134-210`).
- React Query مفاتيح تحت `["appointments"]`؛ WebSocket events تبطّل الكاش (`useBookingsData.ts:172-188`؛ `SocketContext.tsx:184-190`؛ `lib/queryKeys.ts:18-26`)؛ تحديث دوري شامل كل 60 ثانية عبر `AutoRefresh` (`App.tsx:18-30,40-48`).

**ما يعمل جيدًا (بالأدلة):** قفل صف الخبير قبل فحص التعارض + فهرس unique جزئي للسلوت + optimistic locking بالإصدار + سجل حالات + Undo + offline queue + optimistic cache rollback + skeleton/error/empty states + Saved Views + i18n/RTL عام.

---

## 4. UI/UX Findings

### قوة
- بنية معلومات واضحة: سطح موحّد list/timeline بدل صفحتين، Saved Views، وتبويبات حالات مع عدادات (`BookingsToolbar.tsx:150-217`).
- حالات تحميل/خطأ/فراغ حقيقية في الشبكة: skeletons (`BookingsBoardContent.tsx:81-106`)، Error + Retry (`63-80`)، Empty بفعلين (`118-141`).
- Timeline أكثر نضجًا تفاعليًا: DnD بمحرك يدعم الماوس واللمس والكيبورد (`useSchedule.tsx:492-498`) + Undo + معاينة سحب + Agenda Panel.
- RTL: التخطيط مبني على logical properties في أغلب المواضع، والاتجاه يُضبط على `<html>` عبر i18n bootstrap (`frontend/index.html`, `i18n/index.ts:161-181`).

### ضعف
- **فعلان أساسيان ميتان:** Eye/details وMulti-select بلا واجهة نتيجة (`APPT-05`, `APPT-09`).
- **مؤشرات مضلّلة:** بطاقة «متأخر» لا تلتقط `waiting` ولا `pending` (`APPT-10`)؛ KPI «القادمون/أونلاين/ملغاة» محسوبة من قائمة العميل لا من `/summary` (`APPT-11`)؛ السعة تُقدَّر بـ `employees × 8` بدل ساعات العمل الحقيقية (`useBookingsBoard.ts:86`).
- **تطابق العقود في الواجهة:** حوار إعادة الجدولة يعرض عناصر السلوت القادمة من الـ API كأنها نصوص (`{slot}` كائن `{time, available}`) → خطأ React عند وجود سلوتات (`APPT-06`)؛ ومودال الـ timeline يقرأ `service_name/price` بينما الـ API يرسل `service_name_snapshot/price_snapshot` فتظهر الخدمات بلا اسم/سعر (`ScheduleModal.tsx:33-46` مقابل `schemas/appointment.py:13-27`؛ `APPT-06`).
- **تعارض الأدوار:** BARBER يرى «حجز جديد/تعديل/تحويل POS/قائمة الانتظار» لكن الـ API يرفضها 403 أو يحوّل المسار (`APPT-19`).
- **Empty state داخل شبكة:** `EmptyState` مباشر داخل `grid` بلا `col-span-full` → يظهر في خلية واحدة بدل عرض الشبكة (`BookingsBoardContent.tsx:117-141`).
- **حالات الحالة:** لا يوجد عرض تفاصيل شامل للموعد (notes/تاريخ الحالات/الفاتورة) في القائمة.

### RTL
- عام سليم؛ لكن مكوّنات bookings تستخدم خصائص فيزيائية في مواضع (`BookingCardFull.tsx:114` `left-0 right-0`، `BookingsBoardContent` يستخدم `start/end` في مواضع أخرى). DESIGN.md يمنع physical utilities (`DESIGN.md:45`). [Verified]

### Accessibility (WCAG 2.2 AA) — فحص كودي
| المعيار | الحالة | الدليل |
|---|---|---|
| 1.3.1 Info & Relationships | ✗ | Labels نموذج الحجز بلا `htmlFor`/`id` وربط برمجي: `BookingFormDialog.tsx:177-191, 311-334, 762-772` |
| 2.4.3 Focus Order | ⚠ | كل خلية سلوت `tabIndex=0` (24+ لكل خبير) في الـ timeline: `SlotDropZone.tsx:54` |
| 4.1.2 Name/Role/Value | ✗ | `role="gridcell"` بلا `grid/row` أب: `SlotDropZone.tsx:51-52` |
| 2.5.7 Dragging Movements | ⚠ | Kanban يعتمد HTML5 drag (ماوس فقط)؛ بديل التعديل موجود لكن غير معلن. Timeline لديه بدائل. `BookingsBoardContent.tsx:236-240` |
| 2.5.8 Target Size | ⚠ | أزرار أيقونات صغيرة `h-6/h-8` في عدة مواضع (`BookingCardFull.tsx:186-193`، `BookingsToolbar.tsx:243-264`) |
| 2.3 / Reduced Motion | ⚠ | `animate-pulse` وframer-motion بلا احترام `prefers-reduced-motion` (`BookingCardFull.tsx:237`، `SalonCapacityBanner.tsx:45`) |
| 1.4.3 Contrast | N/A | يحتاج قياسًا فعليًا؛ لم يُفحص بصريًا |
| 3.3.1 Error Identification | ⚠ | أخطاء التحقق Toast عامة لا مربوطة بالحقل؛ رسالة التعارض inline فقط (`useBookingForm.ts:293-325`) |

### Loading / Empty / Error / Responsive
- Loading: skeleton جيد للشبكة، Skeleton في الـ timeline (`ScheduleLoadingSkeleton`).
- Error: retry موجود في الشبكة؛ toolbar يعرض حالة الاتصال؛ لكن لا `error boundary` حول الحوارات (الـ Host يغلف Schedule فقط: `Schedule.tsx:313-318`).
- Empty: جيد نصًا، مع خلل التموضع داخل grid.
- Responsive: grid 1→4 أعمدة، Kanban أفقي snap، حوار `95vw` و`max-h-90vh`، Toolbar يلتف. Timeline كثيف لكنه قابل للتمرير أفقيًا.

### Keyboard & Drag
- اختصارات: `N` إنشاء، `/` أو `Ctrl+K` بحث، `J/K` تنقل البطاقات، `Enter` تفاصيل، `E` تعديل، `X` تحديد، `F` فلاتر، `Esc` إغلاق (`useBookingsData.ts:84-170`). جيد، لكنها فعالة أيضًا في سطح timeline حيث `useSchedule` يضيف اختصاراته (`useSchedule.tsx:220-252`).
- Kanban drag بلا دعم لمس/كيبورد؛ Timeline drag يدعم الاثنين.

---

## 5. Frontend Findings

### البنية
- فصل سليم: Context رفيع، Hooks متخصصة (`useBookingsBoard`, `useBookingUiState`, `useBookingActions`, `useBookingForm`, `useAppointmentOfflineSync`)، ومكوّنات عرضية تقرأ من الـ Context (`BookingsContext.tsx:1-31`؛ `useBookingsData.ts:15-27`).
- `useAppointmentsBoardData` نواة بيانات واحدة للشبكة والـ timeline (`features/appointments/useAppointmentsBoard.ts:14-30`) — مبدأ جيد.

### الأنواع و`any`
- `BookingRecord = Record<string, any>` (`types.ts:6`) و`noImplicitAny: false` رغم `strict: true` (`frontend/tsconfig.json`).
- إحصاء آلي لمواضع `any` الرئيسية في الميزة: **71** موضعًا تقريبًا (أعلاها `BookingFormDialog` 13، `BookingsBoardContent` 9، `useBookingForm` 9، `useBookingUiState` 5، `useBookingsData` 5، `WaitlistPanel` 5). هذا يفتح باب أخطاء الشكل الحقيقي مثل `APPT-06`.

### التكرار
- منطق التاريخ/الحالة موزّع بين `board.ts`, `status.ts`, `useBookingsBoard.ts`, `BookingCardFull.tsx`, `useBookingActions.ts` — وحسابات «اليوم» تتكرر صيغة UTC في خمسة مواضع.
- `filtering.ts`/`conflicts.ts` مشتركة بشكل جيد بين الشبكة والـ timeline.

### Race conditions
- `checkConflict` و`fetchAvailableSlots` بلا طلب token أو AbortController؛ استجابة قديمة قد تكتب فوق أحدث (`useBookingForm.ts:103-179`). البحث بالهاتف عولج بمقارنة `lastPhoneQueryRef` (`198-233`) لكن التعارض/السلوتات لم تُعالج بالمثل. [Verified]
- تغيير الخدمات لا يعيد تشغيل فحص التعارض أو جلب السلوتات (`BookingFormDialog.tsx:694-735`) → المدة المعروضة/التحقق الاستشاري قديمان.
- `handlePhoneSearch` بـ deps فارغة ويستدعي `selectSuggestedCustomer` المعرّفة لاحقًا → closure من أول render قد يحمل `editingBooking` قديمًا (`useBookingForm.ts:198-233, 268-291`). [Likely]

### إعادة الجلب
- تبطيل WebSocket مكرّر ثلاث مرات لنفس الحدث: `SocketContext` (`queryKeys.ts:18-26` + `SocketContext.tsx:184-190`)، ثم `useBookingsData.ts:172-188`، ثم `useSchedule.tsx:198-211` (الذي يستدعي `refresh()` → `loadData()` → إبطال + إعادة جلب `barbers` و`business-settings`). [Verified]
- في وضع timeline، `useBookingsData` يظل مركّبًا فيجلب قائمة «اليوم» كاملة (حتى 5000) بالتوازي مع استعلام نطاق 7 أيام الخاص بالـ timeline (`Bookings.tsx:29-35` + `useSchedule.tsx:91-100`). استعلامان متقاطعان على نفس البيانات.

### الأداء
- فلترة كل شيء في المتصفح؛ لوحة `all` تجلب الجدول كاملًا حتى الحد 5000 مع تحذير console فقط (`useAppointments.ts:83-103`)؛ الفلاتر/البحث/الترتيب التي يدعمها الخادم (`appointments.py:704-713`) غير مستخدمة.
- `fetchAllAppointments` تسلسلي: 10 طلبات × 500 صف عند الحد الأقصى، وكل طلب يعيد Count query على الخادم.
- `AutoRefresh` يبطل **كل** الاستعلامات كل 60 ثانية (`App.tsx:40-48`) فيتضاعف الجلب الدوري مع أحداث WS.
- لا يوجد virtualization للبطاقات؛ يوجد فقط «Show more» بمقطع 24 (`BookingsBoardContent.tsx:48-52, 166-180`).

### ميت/غير مستخدم
- `AppointmentDetailDrawer` و`BulkActionBar` (غير مركّبين)، `isBookingLate` (`useBookingActions.ts:236-250, 443`)، `useAppointmentSummary` (`useAppointments.ts:127-158`).

---

## 6. Backend Findings

### API Contracts
- `GET /appointments` يعيد `list[AppointmentRead]` + `X-Total-Count` (`appointments.py:698-793`)؛ لكن مخطط `AppointmentListEnvelope` يوثّق `envelope=true` (`schemas/appointment.py:190-203`)، والاختبار يطالب به (`test_appointment_list_contract.py:185-216`)، والواجهة ترسله (`useAppointments.ts:74`) — **الـ endpoint لا يطبّقه**. [Verified]
- `GET /appointments/summary` لا يحسب `capacity_minutes/booked_minutes/utilization_percent` رغم وجودها في المخطط والاختبار والواجهة (`appointments.py:842-857`؛ `schemas/appointment.py:182-187`؛ `test_appointment_list_contract.py:219-280`؛ `useAppointments.ts:114-125`). [Verified]
- `GET /appointments/{id}` يعيد كائنًا واحدًا؛ لا توجد endpoint لتفاصيل الـ board غير ذلك.
- أشكال الأخطاء غير موحّدة: `HTTPException(detail=str)` في مسارات و`http_error(code,message)` في أخرى (`appointments.py:130-133` مقابل `591-599`). الواجهة تتعامل مع الاثنين (`board.ts:22-36`) لكن العقد غير ثابت.

### Validation
- إنشاء الموعد: لا تحقق من `booking_source` المسموح (`appointments.py:1175`) رغم `CHECK` في الموديل (`appointment.py:57-60`) → انتهاك القيد = IntegrityError غير مترجم = 500. (قيم `status` تُتحقق داخل الـ handlers قبل الوصول للـ DB: `appointments.py:1537-1538, 1676-1677`.)
- لا تحقق أن الخبير مزوّد خدمة أو نشط (`_ensure_existing_barber` يتحقق من الوجود فقط: `appointments.py:615-621`)، بينما `fast-walkin` يفعل ذلك (`1344-1352`).
- لا تحقق من `Service.is_active` في مسار الإنشاء (`_rebuild_appointment_services`: `appointments.py:420-464`)، بينما `booking_scheduler` يتحقق منها (`booking_scheduler.py:64-73`).
- `available-slots` لا يمرر مدة الخدمة (`appointments.py:1085`) ويعتمد 30 دقيقة دائمًا (`booking_scheduler.py:400-407`).

### Authorization
- غالب قراءات/كتابات المواعيد: `require_any_staff` أو `require_cashier_manager_owner`.
- `require_cashier_manager_owner` هو **بوابة قراءة** تشمل المحاسب (`deps.py:52-55`) لكنها مستخدمة لعمليات كتابة: إنشاء، PUT، assign-barber، DELETE، cleanup (`appointments.py:1136, 1415, 1800, 1842, 1091`). المحاسب ممنوع صراحة فقط داخل generic PATCH (`appointments.py:1507-1508`).
- `PATCH /{id}/status` بـ `require_any_staff` (`appointments.py:1664`) → المحاسب يستطيع تغيير حالات المواعيد.
- تحديد نطاق الحلاق موجود في list/get/status-history/status/check-conflict/analytics/summary، لكنه **غائب** في `by-barber` (`920-1005`)، `export/pdf` (`appointments_export.py:26-42`)، `check-customer-duplicate` (`1048-1072`)، `bookings/customer/{id}/active` (`bookings.py:183-199`).

### Transactions / Locking
- إنشاء الموعد + الخدمات + audit في transaction واحد (`appointments.py:1180-1202`) جيد.
- `_ensure_available_slot` يقفل صف الموظف (`appointments.py:545-599`؛ `slot_rules.py:186-239`)؛ PUT/PATCH/assign/status/تحويل من إلغاء كلها تعيد فحص السلوت (جيد).
- `POST /public/booking`: يقفل فقط عند اختيار خبير صريح (`booking_public.py:515-532`)؛ مسار التوزيع التلقائي لا يقفل (`564-588`) و`db.commit()` غير مغلق بترجمة `IntegrityError` (`614`).
- `waitlist convert` لا يفحص سلوت/ساعات/مدة ولا يعالج قيود الـ DB (`waitlist.py:227-304`).
- `GET /appointments/ready-for-payment` يعدّل حالات ويـ commit داخل GET (`appointments.py:878-918`).

### Idempotency
- لا يوجد `Idempotency-Key` للمواعيد، بينما الفواتير والمصروفات والخزينة والحضور تدعمه (`invoices.py:240-294`؛ `cash_transaction.py:68-69`؛ `expense.py:41-42`؛ `attendance.py:111-131`). Offline queue تعتمد على «duplicate probe» بدلاً منه (`appointmentQueue.ts:9-18`).

### Duplication
- `appointments.py` (2159 سطرًا) يحتوي نسخًا كاملة من منطق موجود أيضًا في `services/appointments/*`: `slot_rules.py` (`155-239` مقابل `appointments.py:514-599`)، `persistence.py` (`17-138` مقابل `appointments.py:367-464, 601-621`)، `status.py` (`14-126` مقابل `appointments.py:136-247`). الـ router لا يستوردها إلا `serialization` (`appointments.py:41-45`).
- مسار `POST /appointments/{id}/issue-invoice` معرّف مرتين: `appointments.py:1917` و`appointments_invoicing.py:89`؛ الأول مسجّل أولًا فيفوز (`api.py:103-105`) والثاني ميت فعليًا.
- `scheduling_service.py` غير مستورد في أي مكان (فقط مذكور في تعليقات: `booking_scheduler.py:355`، `barber.py:525`) ويحمل قائمة حالات قديمة (`scheduling_service.py:30-34`).

---

## 7. Database Findings

### العلاقات والقيود (قوة)
- `appointments` بها `CHECK` للحالة (`appointment.py:42-53`) و`CHECK` لمصدر الحجز (`54-60`), FK للعميل والموظف والجلسة والمستخدمين (`92-140`), `version` للقفل التفاؤلي (`117-120`).
- فهرس unique جزئي `uq_appointments_barber_slot` على `(barber_id, appointment_date, appointment_time)` يستثني `cancelled/auto_cancelled/no_show` (`appointment.py:75-83`؛ migration `c4d9e2f6a8b3_one_barber_one_chair.py:70`).
- فهارس مركبة للقراءة اليومية وتاريخ العميل (`appointment.py:64-74`؛ migrations `c4d7e9f1a3b5`, `d9f1d5e6b7c2`).
- `appointment_services` بها snapshots + `CHECK` للكمية والسعر والمدة (`appointment_service.py:31-48`).
- `appointment_status_history` append-only مع فهرس `(appointment_id, created_at)` (`appointment_status_history.py:18-33`).

### ثغرات
- **الـ unique index يمنع فقط تطابق وقت البداية**، لا تداخل الفواصل الزمنية؛ التداخل يعتمد على القفل في مسارات الكتابة فقط (`appointment.py:38-41` توثّق ذلك). لا يوجد عمود `end_time`/`EXCLUDE` constraint.
- **اختلاط اصطلاحات الوقت:** `appointment_status_history.created_at` يستخدم `datetime.now(timezone.utc)` واعيًا (`appointment_status_history.py:34-38`) بينما المشروع يخزّن naive-UTC في بقية الجداول (`clock.py:66-83`). على PostgreSQL timestamptz، على SQLite نصًا بفارق offset محتمل.
- **حذف صلب خطير:** `cleanup_old_cancelled_appointments` يستخدم `delete(Appointment)` مباشرة (`cleanup_service.py:15-23`) دون فحص الفواتير/الخدمات؛ `appointment_services.appointment_id` FK بلا `ON DELETE CASCADE` (`appointment_service.py:52-54`) و`invoices.appointment_id` FK unique (`invoice.py:73`) → على PostgreSQL: IntegrityError/500؛ على SQLite مع `PRAGMA foreign_keys=ON` (`session.py:77`) نفس النتيجة، أو أيتام إن أُوقف.
- لا يوجد قيد يمنع موعدًا لخبير غير مزوّد خدمة (منطق التطبيق فقط، وغير مطبّق في مسار الإنشاء).
- `cancellation_count` حقل مجمّع قابل للانحراف (يزيد عند الإلغاء/auto-cancel/delete، ولا ينقص عند Undo) — `appointments.py:1700-1717, 1838-1871`؛ `appointment_expiry_service.py:58-66`.

### الاستعلامات
- قائمة المواعيد تستخدم eager loading `selectinload(customer/barber/invoices)` + `joinedload(services)` (`serialization.py:12-38`) وإسقاط `invoices` غير لازم لهذه الصفحة (تكلفة batched query إضافية).
- `by-barber` و`upcoming` و`ready-for-payment` بلا pagination (`appointments.py:860-1005`).
- بحث `q` يستخدم `ilike '%...%'` على `Customer` (`appointments.py:735-746`) → لا يستفيد من فهرس الهاتف إلا جزئيًا.

---

## 8. Security Findings

| ID | الخطر (OWASP) | الأصل المتأثر | سيناريو الضرر | الدليل | الشدة | إصلاح دفاعي |
|---|---|---|---|---|---|---|
| APPT-13 | API1:2023 Broken Object Level Authorization / Business rule | صلاحيات المواعيد | موظف محاسب (أو أي دور داخل البوابة) ينشئ/يعدّل/يحذف/يعيد تعيين مواعيد عبر API رغم أن الواجهة تخفيه وتصفه بأنه read-only | `deps.py:52-55`؛ `appointments.py:1136,1415,1504,1664,1800,1842` | Medium | بوابات كتابة صريحة (`require_cashier_manager_owner_write`) لكل المسارات، وإزالة المحاسب من قراءة-مستخدمة-للكتابة |
| APPT-20 | API1 / PII exposure | بيانات عملاء المواعيد | حلاق يقرأ/يصدّر جميع مواعيد اليوم (أسماء/هواتف) خارج كرسيه عبر endpoints غير مُقيّدة | `appointments.py:920-1005`؛ `appointments_export.py:26-42`؛ `appointments.py:1048-1072`؛ `bookings.py:183-199` | Medium | تطبيق نفس sid-by-barber المستخدم في list/get على كل مسار قراءة؛ تصدير مقيّد بنطاق المستخدم |
| APPT-14 | API6:2023 Unrestricted Business Flows | حالة الموعد | GET يغيّر حالة مواعيد ويـ commit؛ أي موظف (بما فيهم حلاق) يمكنه تحريك قائمة «جاهز للدفع» إلى waiting للجميع | `appointments.py:878-918` | Medium | نقل الإصلاح إلى مهمة scheduler/خدمة صيانة أو أمر إداري، وإبقاء GET للقراءة فقط |
| APPT-08 | Destructive operation / Missing authz | بيانات المواعيد | مشرف تشغيل أو محاسب يشغّل «تنظيف» فيحذف مواعيد ملغاة قديمة وما يرتبط بها | `appointments.py:1088-1095`؛ `cleanup_service.py:15-23` | High | حذف ناعم/أرشفة، فحص المراجع، بوابة Owner فقط + تأكيد + تدقيق |
| APPT-01 | Data integrity (Business logic) | مصدر الحجز | كل حجوزات الموقع العام تُسجّل `shop`، فتبدو كحجوزات مباشرة وتضيع منها المتابعة والتحليلات | `booking_public.py:599-608`؛ `appointments.py:845-848`؛ `barber.py:937` | High | تعيين `booking_source="online"` في المسار العام و`walk_in` في مسار قائمة الانتظار + اختبار |
| APPT-03 | API4/Concurrency | سلامة السلوت | طلبان متزامنان من الموقع العام (توزيع تلقائي) يتجاوزان الفحص؛ التصادم المطابق يظهر 500 بدل 409، والتداخل الزمني يمر | `booking_public.py:564-614`؛ `appointment.py:38-41` | High | قفل صف الخبير حتى في auto-assign + ترجمة IntegrityError إلى 409 + اختبار تزامن |
| APPT-18 | API3/Validation | مدخلات المواعيد | `booking_source` غير مسموح يسبب 500 بدل 422؛ يكشف stack traces في السجلات | `appointments.py:1175,1526-1535,1626-1635`؛ `schemas/appointment.py:30-37` | Medium | Enum/validator على المخطط + معالج `IntegrityError` عام إلى 422 |
| APPT-24 | API4 Resource limit | الخدمات الخاصة بالكتابة | لا حدّ معدل على كتابات المواعيد لأصحاب الحساب؛ إساءة استخدام/حساب مخترق يمكنه حشو التقويم وإرباك الكاش | لا `rate_limit` في `appointments*.py`؛ القيد موجود للحجز العام فقط `booking_public.py:478-486` | Low | إضافة rate_limit لكل مستخدم/الفعل على الإنشاء/الـ bulk |
| APPT-17 | Integrity / Replay | طابور offline | PATCH مؤجل يحمل version قديمًا؛ إن كان الطلب الأصلي قد نجح فالـ replay سيرفض 409 ويبقى «فاشلًا»، وإذا تكرر يجلب إنشاء مزدوج محتمل | `appointmentQueue.ts:9-18,175-203`؛ `useBookingActions.ts:152-155,208-213,409-413` | Medium | Idempotency-Key + server dedupe للـ create + إسقاط الـ replay إذا طابق الهدف الحالة |
| APPT-02 | Business logic / Missing validation | حجز قائمة الانتظار | تحويل قيد انتظار ينشئ موعدًا دون فحص سلوت أو ساعات عمل أو تغيير الحالة، ممكن يحجز كرسيًا مشغولًا أو يفشل 500 عند التصادم | `waitlist.py:227-304` | High | إعادة استخدام `ensure_available_slot` + التحقق من الخبير والعميل + ترجمة 409 |
| APPT-04 | Business logic / Data | تعيين الخبير | يمكن تعيين موعد أو walk-in لموظف ليس مزوّد خدمة (كاشير/محاسب/إداري) من نموذج الحجز أو لوحة Kanban | `appointments.py:1136-1140, 615-621`؛ `useAppointments.ts:490-504`؛ `employees.py:635-648`؛ `BookingsBoardContent.tsx:185-226` | High | فلترة `/employees/active` لمزوّدي الخدمة في سياق المواعيد أو فحص `job_title`/`is_active` مركزيًا |
| APPT-19 | Authentication/Authorization UX | أدوار الواجهة | BARBER يرى أفعالًا سترفض 403 (إنشاء/تعديل/قائمة انتظار) أو مسارًا محميًا (POS)، ويسحب في timeline فيُرفض | `route-registry.tsx:49,380-395`؛ `BookingsHeaderActions.tsx:31-108`؛ `appointments.py:1504`؛ `scheduleService.ts:24-27`؛ `waitlist.py:72-84`؛ `route-registry.tsx:345-360` | Medium | إخفاء/تعطيل حسب role + صلاحية، أو فتح المسارات الخلفية المطلوبة للحلاق في نطاقه فقط |

**ملاحظات إيجابية أمنية:** التحقق من ملكية الكائن موجود لحلاق في list/get/status/analytics/summary؛ optimistic locking يمنع lost updates؛ لا أسرار في كود الصفحة؛ `CORS` يقيّد الهيدرز و`expose_headers` مضبوط (`main.py:604-619`).

---

## 9. ERP Logic Findings

### 9.1 منع Double Booking / overbooking
**ما هو قوي:**
- قفل صف الخبير + فحص تداخل الفواصل قبل أي كتابة (`appointments.py:545-599`).
- فهرس unique جزئي على نفس البداية يحمي من السباق المطابق على المحركين (`appointment.py:75-83` + `_translate_slot_integrity_error`).
- إعادة فحص السلوت عند إعادة جدولة/تعيين خبير/إعادة تفعيل موعد ملغى/إجراء جماعي (`appointments.py:1577-1607, 1686-1698, 1812-1821`؛ `bulk_actions.py:92-116`).
- optimistic locking على كل كتابة من الواجهة تقريبًا (`version`).

**ما ينكسر:**
- **قائمة الانتظار:** لا فحص سلوت إطلاقًا (`waitlist.py:227-304`).
- **الموقع العام:** لا قفل في auto-assign، ولا ترجمة لخطأ القيد، والتداخل غير المطابق يمر (`booking_public.py:564-614`).
- **SQLite:** لا قفل صفوف حقيقي؛ الحماية الوحيدة ضد التداخل المتزامن هي unique index للبداية المطابقة. أي تداخل ببداية مختلفة قد يمر. [Likely]
- **التصدير/الحذف/التحويل:** لا أثر على السلوت.

### 9.2 سباقات الحجز
- طلبان متزامنان على نفس الخبير/الوقت: على PostgreSQL يُسلسل القفل في مسار staff؛ على SQLite قد يمر التداخل ببداية مختلفة.
- الحجز من الموقع العام (auto-assign) ليس محميًا بالقفل أصلًا.
- replay الـ offline قد يكرر إنشاء إن فشل probe أو كان هناك موعد آخر بنفس العميل/الوقت.

### 9.3 إلغاء / No-show
- لا يوجد فعل «لم يحضر» في لوحة المواعيد؛ `no_show` يمكن فقط عبر API أو شاشات أخرى؛ التبويبات لا تعرضه (ولا الأرشيف).
- الإلغاء يزيد `cancellation_count`، والـ auto-cancel كذلك، والحذف كذلك، و**Undo لا ينقصها** (`appointments.py:1700-1717, 1838-1871`؛ `useBookingActions.ts:329-340, 388-399`؛ `appointment_expiry_service.py:58-66`) → مؤشر «معدل عدم الحضور» في صفحة العميل (`useCustomerDetailPage.ts:52-55`) غير صحيح.
- الإلغاء من الإدارة/التأخير يزيد العقوبة على العميل، والعكس لا يحدث عند no-show.

### 9.4 الفوترة من الحجز
- مساران لنفس الـ endpoint؛ المسار الفعّال هو الأول (`appointments.py:1917`) والثاني ميت (`appointments_invoicing.py:89`).
- يمكن إصدار فاتورة لموعد في أي حالة (pending/pending service) ما دامت له خدمات فعالة، فيُغلق الموعد `done` قبل تنفيذ الخدمة (`appointments.py:1946-1960, 2113-2126`). لا يوجد فحص لحالة `ready_for_payment`.
- الحماية من الفاتورة المزدوجة جيدة: pre-check + unique index + 409 من flush (`appointments.py:1949, 2058-2068`).

### 9.5 الأثر التشغيلي
- مواعيد تُعرض كـ «مفتوحة» وهي ملغاة تلقائيًا/لم يحضر → إشغال وهمي في عدادات السعة والـ online.
- «متأخر» لا يُظهر إلا المؤكد → فرص متابعة ضائعة.
- حلاق يمكن حجزه لموعد وهو ليس مزوّد خدمة → كرسي/مدة بلا خدمة.
- `booking_source` خاطئ → لا يمكن التمييز بين أونلاين/مكتبي، ما يفسد تقارير المصدر.

---

## 10. Redesign Level

**Level 2 — UX Redesign** (مع إبقاء الهوية البصرية).

**السبب:** الطبقة البصرية نفسها ناضجة ومبنية على design tokens ونظام RTL (DESIGN.md، `tokens.css`) ولا تحتاج إعادة تنسيق كاملة. المشكلات الجوهرية هي في **بنية التفاعل والاتساق الوظيفي**: واجهة تفاصيل غير مركّبة، تحديد متعدد بلا إجراءات، مؤشرات غير موثوقة، تعارض أدوار، واعتماد على فلترة العميل. Level 3 (Full Enterprise Redesign) سيكون إهدارًا لجهد كبير في طبقة سليمة؛ Level 1 (Visual Refresh) لن يصلح أي شيء مما ورد. إعادة تصميم تدفق (UX) + تقوية عقود الخادم هي الوتر الصحيح.

---

## 11. Design A | Enterprise Professional و Design B | Modern Premium 2026

### Design A | Enterprise Professional

**الوصف:** كونسول عمليات كثيف: جدول بيانات أساسي + لوحة تفاصيل ثابتة (Split View)، فلاتر مُدارَة من الخادم، تحكم كامل بالصباح والـ bulk، مع تبويب Timeline كمنظور ثانٍ داخل نفس الـ shell.

**مناطق الصفحة:**
1. Page header: عنوان + مؤشر مباشر + `[حجز جديد] [قائمة انتظار] [عروض محفوظة] [قائمة|خط زمني]`.
2. Context strip: إشغال اليوم من `/summary` (دقائق محجوزة/السعة الحقيقية)، متأخر، في الخدمة، جاهز للدفع.
3. Filter bar ثابتة: نطاق تاريخ presets/مخصص، حالة متعددة، خبير، خدمة، مصدر، بحث Debounced؛ `[مسح] [كثافة] [تصدير]`.
4. Workspace: Tabs (الكل/انتظار/في الخدمة/جاهز للدفع/ملغاة/أرشيف) + جدول افتراضي Virtualized + لوحة تفاصيل (380px) قابلة للطي.
5. Bulk bar عائم عند التحديد: تفعيل/إلغاء/طباعة/POS (لمحدد واحد).
6. Footer: Pagination من الخادم + عدد النتائج.
7. Dialogs: Create/Edit كـ Side Sheet بعمودين، Cancel، Reschedule، Waitlist، Analytics.

**Wireframe نصي (RTL):**
```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ المواعيد ● مباشر                              [حجز جديد] [قائمة انتظار] [عروض محفوظة] │
│ إدارة الحجوزات والمواعيد في منظور واحد                    [قائمة | خط زمني]           │
├──────────────────────────────────────────────────────────────────────────────────┤
│ إشغال اليوم 62% ▓▓▓▓▓▓░░░░ 310/500 دقيقة · متأخر 4 · في الخدمة 6 · جاهز للدفع 3     │
├──────────────────────────────────────────────────────────────────────────────────┤
│ [اليوم][غداً][الأسبوع][مخصص ▾]  الحالة ▾  الخبير ▾  الخدمة ▾  المصدر ▾  🔍 بحث…    │
│ الكل 24 | انتظار 8 | في الخدمة 6 | جاهز للدفع 3 | ملغاة 2 | أرشيف 5       [مسح]     │
├───────────────────────────────────────────────────────┬──────────────────────────┤
│ ☐ الوقت  العميل         الخدمات    الخبير   الحالة     │ تفاصيل الحجز             │
│ ☐ 10:00  أحمد عادل       قص + ذقن  كريم    في الخدمة  │ أحمد عادل · 0100…        │
│ ☐ 10:30  منى سامي        صبغة      هبة     جاهز للدفع│ الحالة: جاهز للدفع        │
│ ☐ 11:00  …              …         …       مؤكد      │ الخدمات والأسعار          │
│                                                    │ سجل الحالات (Timeline)    │
│                                                    │ ملاحظات الحجز             │
│                                                    │ [نقطة البيع] [تعديل] [إلغاء]│
├───────────────────────────────────────────────────────┴──────────────────────────┤
│ إجمالي 24 · صفحة 1/3                                             [السابق] [التالي] │
└──────────────────────────────────────────────────────────────────────────────────┘
```

**Table states:** loading = 8 صفوف Skeleton مع أعمدة ثابتة و`aria-busy`؛ empty = حالة كاملة العرض مع CTA «حجز جديد» + مسح الفلاتر؛ no-results = حالة مختلفة تعرض chips الفلاتر النشطة؛ error = InlineNotice مع رمز الخطأ وزر إعادة؛ partial = صفوف موجودة مع شريط «تحديث معلّق».

**Form states:** Side sheet، أقسام (العميل/التوقيت/الخدمات/ملاحظات)، تحقق inline لكل حقل، شريط تعارض للسلوت، ملخص سعر/مدة محسوب من الخادم/المحلي، Footer ثابت بحفظ/إلغاء، حفظ مع loading وrecovery عند 409 version.

**Loading/Error/Empty/Offline:** Skeleton للجدول والتفاصيل؛ Retry لكل استعلام على حدة؛ Bam offline chip في الهيدر مع طابور مؤجل؛ optimistic row update مع rollback ورسالة.

**المزايا التشغيلية:** كثافة بيانات عالية، مراجعة/تعديل دون مغادرة السياق، Bulk آمن، يعمل على آلاف المواعيد بسبب Server pagination/filtering، تفاصيل + سجل حالات ظاهران، أوضح رقابة للأدوار.

---

### Design B | Modern Premium 2026

**الوصف:** مركز قيادة بصري: بطاقات/خط زمني أولًا، ملخص سعة دائري، Command Palette، تفاعلات سحب لمسية، وتفاصيل Slide-over. مثالي لكونتر الاستقبال على تابلت ولجلسات سريعة، أقل كثافة للـ back-office.

**مناطق الصفحة:**
1. Hero Header: تحية سياقية + تاريخ + دائرة إشغال + «الموعد القادم» + `⌘K`.
2. Smart chips: اليوم/متأخر/أونلاين/جاهز للدفع + Saved views Pills.
3. Workspace: Kanban حسب الخبير مع Time rail لاصق (يوم) أو بطاقات؛ تبديل Timeline/List؛ سحب DnD مع إعلانات Aria Live.
4. Card: صورة/اسم العميل، الوقت، الخدمات، شارة حالة ملوّنة، إجراءات سريعة تظهر عند Hover/Focus.
5. Detail Slide-over: Customer mini-profile، Status timeline، السعر، إجراءات.
6. Create flow: خطوتان (العميل → الخدمة والوقت) مع Stepper للموبايل وChips للسلوتات تعرض وقت النهاية.
7. Command Palette للبحث والأوامر.

**Wireframe نصي (RTL):**
```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ صباح الخير، سارة!  الثلاثاء 15 ديسمبر            ⌘K بحث أو أمر    [+ حجز سريع]    │
│ ┌─────────────┐  القادم: 10:30 · منى سامي · كريم سامي                            │
│ │ إشغال 62%   │  [اليوم] [متأخر 4] [أونلاين 2] [جاهز للدفع 3] [محفوظ ▾]           │
│ └─────────────┘                                                                  │
├───────────────┬───────────────┬───────────────┬──────────────────────────────────┤
│ كريم 60%      │ هبة 40%       │ خالد 20%      │ + إضافة خبير                     │
│ ┌───────────┐ │ ┌───────────┐ │ ┌───────────┐ │                                  │
│ │ 10:00     │ │ │ 10:30     │ │ │ 11:00     │ │  (اسحب البطاقة إلى عمود)          │
│ │ أحمد عادل │ │ │ منى سامي  │ │ │ …         │ │                                  │
│ │ قص + ذقن  │ │ │ صبغة      │ │ └───────────┘ │                                  │
│ │ [تفعيل]   │ │ │ [جاهز]    │ │               │                                  │
│ └───────────┘ │ └───────────┘ │               │                                  │
├───────────────┴───────────────┴───────────────┴──────────────────────────────────┤
│ ══ شريط زمني اليوم ══                                    [لوحة | خط زمني | قائمة] │
└──────────────────────────────────────────────────────────────────────────────────┘
```

**Card states:** loading = بطاقة Shimmer؛ empty = لكل عمود حالة `board`؛ error = Banner + Retry؛ dragging = DragOverlay + placeholder؛ success = حركة انتقال ثم Toast Undo؛ offline = شارة مؤجلة على البطاقة.

**Form states:** Stepper بخطوتين مع تحقق فوري، اقتراح عميل ذكي، Chips سلوتات تعرض وقت النهاية، ملخص لاصق، شاشة نجاح مع «حجز آخر» أو «تحويل إلى POS».

**المزايا التشغيلية:** إدراك فوري للحمل اليومي، سحب لمسي، أقل عدد نقرات للحجز السريع، ممتاز على التابلت، إحساس منتج حديث.

---

### مقارنة A/B

| المعيار | Design A | Design B |
|---|---|---|
| الوضوح | **أعلى**: جدول + تفاصيل + سجل حالات في شاشة واحدة | جيد للفحص السريع، أقل وضوحًا للتفاصيل المتعددة |
| خطوات المهمة | تعديل/إلغاء/فاتورة: **أقل** (لوحة تفاصيل جانبية ثابتة) | إنشاء/تحريك سريع: **أقل** (بطاقة + سحب) |
| كثافة البيانات | **عالية جدًا** ومناسبة للمكاتب الخلفية والمراجعة | متوسطة، مناسبة للاستقبال والتابلت |
| الأداء المتوقع (تقدير) | أفضل على النطاقات الواسعة: Server pagination/filtering + Virtualization | أخف بصريًا لكن بطاقات كثيرة قد تثقل DOM بلا Virtualization |
| قابلية التطوير | **أعلى**: عقود خادم واضحة + امتداد أعمدة/أفعال | متوسطة: تعتمد على مكونات البطاقة والحركة |
| تكلفة التنفيذ | متوسطة–عالية (جدول، فلاتر خادم، لوحة تفاصيل، Bulk) | متوسطة (إعادة استخدام المكوّنات الحالية + تحسين حركي) |

**التوصية:** **Design A | Enterprise Professional** كأساس افتراضي، مع استعارة عناصر B (Timeline الموجود، Slide-over للتفاصيل، Command Palette، بطاقات الـ Kanban للموبايل). السبب: أهم فجوات الصفحة الحالية تشغيلية (تفاصيل ميتة، Bulk ميت، مؤشرات غير دقيقة، فلترة عميل)، وهي بالضبط ما يعالجه A؛ والهوية البصرية الحالية تغطي ما يقدمه B بصريًا دون الحاجة لإعادة تنسيق.

---

## 12. Features Proposal

| # | الميزة | الفائدة | التبعيات |
|---|---|---|---|
| F1 | Server-driven appointments: بحث/فلاتر/ترتيب/pagination + Envelope فعلي | أداء وتوسّع، بحث صحيح، إلغاء الحد 5000 | إنهاء `envelope` و`/summary` في `appointments.py` + `useAppointments` |
| F2 | تفعيل `AppointmentDetailDrawer` فعليًا | وصول لسجل الحالات/الملاحظات/الفاتورة من القائمة | لا شيء (المكوّن موجود) — فقط تركيبه في `Bookings.tsx` |
| F3 | تفعيل `BulkActionBar` + إدارة التحديد | إجراء جماعي آمن (تفعيل/إلغاء/طباعة/POS) | `bulk-action` endpoint موجود؛ يحتاج عرض وإخفاء حسب الدور |
| F4 | دورة حياة كاملة: Check-in → In service → Completed → Ready for payment → Paid + No-show بسبب | اتساق حالات، معدل no-show حقيقي، KPI موثوق | توحيد `booking_status.py` + `barber.py` + الواجهة |
| F5 | تصحيح مصدر الحجز (`online`/`walk_in`) + مزامنة تقويم ICS | تقارير المصدر، تذكير، تكامل خارجي | `booking_public.py` + `appointments` + endpoint تصدير ICS |
| F6 | إدارة السلسلة المتكررة كسلسلة (تعديل/إلغاء استثناءات) | بدل occurrences مستقلة بلا هوية مجموعة | نموذج `recurrence_rule`/جدول occurrences + audit |
| F7 | Waitlist ذكية: إشعار عند توفر سلوت + تحويل مُتحقَّق | تقليل الفراغ/الازدواج | إصلاح `waitlist convert` + إشعارات WS |
| F8 | Deposits/دفع مسبق للحجز الأونلاين | تقليل no-show | بوابة دفع + فاتورة عربون + سياسات |
| F9 | Buffer time بين المواعيد لكل خدمة/خبير | منع التداخل الواقعي (تنظيف/تحضير) | حقل في `services`/`employees` + إدخاله في حساب التوفر |
| F10 | Role-aware actions في الواجهة | إزالة 403s وإرباك الحلاق | hook صلاحيات موحّد + `ROLES` + بوابات الخادم |

---

## 13. Before / After

| البعد | Before (الحالي) | After (المتوقع بعد المعالجة) |
|---|---|---|
| صحة اليوم/التاريخ | «اليوم» بصيغة UTC في الواجهة مقابل توقيت الصالون في الخادم → يوم خاطئ 00:00–03:00 | مصدر واحد `getToday()` بتوقيت Africa/Cairo في كل الواجهة |
| مؤشر «متأخر» | يعتمد على قيمة `WAITING` التي لا تُعاد من الـ projection؛ pending لا يظهر | فحص موحّد من حالة الـ timeline أو من `/summary.late` |
| KPI السعة والإشغال | تقدير `employees × 8` من قائمة العميل | دقائق حقيقية من ساعات العمل × مزوّدي الخدمة عبر `/summary` |
| تفاصيل الموعد | زر Eye لا يفتح شيئًا؛ سجل الحالات غير متاح من القائمة | Drawer فعلي يعرض الخدمات/الملاحظات/السجل/الفاتورة |
| إجراء جماعي | تحديد بلا أي شريط إجراءات | Bulk bar يظهر عند التحديد مع صلاحيات وأثر واضح |
| أونلاين | كل الحجوزات `shop` → التبويب والكارت صفر دائمًا | مصدر حجز صحيح وأرقام أونلاين حقيقية |
| قائمة الانتظار | تحويل قد يزدوج الحجز أو يفشل 500 | تحويل يمر بنفس قواعد السلوت ويعيد 409 مفهومًا |
| تعيين الخبير | يمكن تعيين موظف ليس مزوّد خدمة | قائمة الخبراء تعرض مزوّدي الخدمة النشطين فقط، والخادم يتحقق |
| إعادة الجدولة | حوار قد ينهار عند سلوتات موجودة | عرض `slot.time` كزر توقيت صالح مع وقت النهاية |
| الإلغاء/No-show | `cancellation_count` يتضخم بالـ Undo ولا يحسب no-show | عدّاد مشتقّ من سجل الحالات النهائي أو محسوب في المعاملة |
| الأداء عند «كل المواعيد» | جلب حتى 5000 صف وفلترة عميل، كل 60 ثانية | فلاتر وصفحات من الخادم، إعادة جلب موجّهة |

*(هذه أوصاف تحسين متوقعة، وليست قياسات.)*

---

## 14. Scores / 10

| المحور | الدرجة | أساس التقييم |
|---|---|---|
| **UI** | 7.5 | نظام تصميم متّسق + RTL + Responsive + حالات؛ خصم بسبب EmptyState داخل grid، أفعال بلا نتيجة، وغياب سطح التفاصيل |
| **UX** | 6.0 | IA جيدة (سطح موحّد، Saved Views، اختصارات، فلاتر سريعة) لكن مسارات ميتة ومؤشرات مضلّلة وتعارض أدوار وغياب Bulk/تفاصيل |
| **Frontend** | 6.5 | تفكيك Hooks ممتاز، Optimistic updates، Offline queue، اختبارات وحدات؛ خصم بسبب `any` الثقيل، سباقات الطلبات، تواريخ UTC، تبطيل WS المكرر، مكونات غير مركّبة |
| **Backend** | 6.5 | قفل صفوف، versioning، transactions، أخطاء منظمة، pagination، فهارس؛ خصم بسبب كود/مسارات مكررة، عقد envelope/summary ناقص، authz غير متسق، ثغرة waitlist والموقع العام |
| **Database** | 7.5 | قيود، Unique جزئي، snapshots، فهارس، سجل حالات؛ خصم بسبب عدم القدرة على منع التداخل، اختلاط اصطلاح الوقت، مسار حذف صلب |
| **Security** | 6.5 | بوابات أدوار جيدة، نطاق حلاق في المسارات الأساسية، قفل تفاؤلي؛ خصم بسبب كتابة المحاسب، فجوات نطاق PII، غياب rate limit للكتابات، بوابة الحذف |
| **Performance** | 6.5 | Server paging، eager loading، فهارس؛ خصم بسبب فلترة 5000 صف في العميل، جلب «كل المواعيد»، تجديد شامل كل 60ث، تبطيل WS ثلاثي، endpoints بلا حدود، استعلامان في timeline |
| **Maintainability** | 5.5 | بنية feature-modular وخدمات مستخرجة، لكن Router 2159 سطرًا بمنطق مكرر، Router مظلّل، مكونات/Hooks ميتة، اختبارات عقود قديمة، 71 `any`، مفردات حالتين |
| **ERP Logic** | 6.5 | جوهر قوي: قفل + Unique جزئي + version + سجل حالات + مصفوفة انتقالات؛ فجوات: waitlist، مصدر الحجز، سباق الموقع العام، تعيين غير المزوّد، عدّاد الإلغاء، دورة no-show، السلوتات بلا مدة |
| **Runtime performance / contrast** | N/A | لم يُقس؛ READ-ONLY بلا تشغيل سيرفر أو أدوات بصرية |

---

## 15. Prioritized Findings

> الحالة: `V` = Verified من الكود، `L` = Likely، `NT` = Needs Testing، `R` = Recommendation. الجهد: S/M/L.

### High

| ID | التصنيف | المشكلة | الدليل | الحالة | السبب الجذري | أثر الأعمال | الحل | الجهد | الاعتماديات | التحقق |
|---|---|---|---|---|---|---|---|---|---|---|
| APPT-01 | ERP/Data | `booking_source` لا يُكتب أبدًا `online`/`walk_in` | `booking_public.py:599-608`؛ `appointments.py:845-848`؛ `barber.py:937` | V | المسار العام لا يمرر المصدر، والافتراضي `shop` | تبويب/إحصاء أونلاين صفر دائمًا؛ تقارير مصدر خاطئة | تعيين المصدر في كل منتِج + اختبار عقد | S | لا | اختبار إنشاء من `/public/booking` ثم قراءة `booking_source` |
| APPT-02 | ERP/Backend | تحويل waitlist ينشئ موعدًا دون فحص سلوت/ساعات/خبير | `waitlist.py:227-304` | V | مسار كتابة منفصل لم يعِد استخدام قواعد المواعيد | Overbooking/500 عند التصادم | استخدام `ensure_available_slot` + validation + 409 | M | APPT-12 | اختبار تصادم وتحويل ناجح |
| APPT-03 | ERP/Concurrency | الموقع العام: auto-assign بلا قفل، commit بلا ترجمة IntegrityError | `booking_public.py:564-614`؛ `appointment.py:38-41` | V/L | مسار عام لا يشارك قواعد مسار الموظفين | 500 للعميل عند السباق، وتداخل زمني ممكن | Lock حتى auto-assign + ترجمة 409 + اختبار تزامن | M | APPT-01 | اختبار طلبين متزامنين على SQLite/PG |
| APPT-04 | ERP/Data | تعيين موظف غير مزوّد خدمة كخبير | `appointments.py:1136-1140, 615-621`؛ `useAppointments.ts:490-504`؛ `BookingsBoardContent.tsx:185-226` | V | `/employees/active` يعيد كل الموظفين، والإنشاء لا يتحقق من `job_title` | مواعيد بلا مزوّد خدمة، كراسي وهمية | فلترة القائمة + تحقق مركزي في `_ensure_existing_barber` | S | لا | اختبار إنشاء بموظف غير barber → 400 |
| APPT-05 | UX/Frontend | Drawer التفاصيل غير مركّب: زر Eye/تفاصيل ميت وسجل الحالات غير متاح | `AppointmentDetailDrawer.tsx:46`؛ `Bookings.tsx:134-137`؛ `BookingsBoardContent.tsx:276` | V | المكوّن بُني واختُبر لكن لم يُضمَّن في شجرة الصفحة | فقدان وظيفة أساسية للمراجعة والتصعيد | تركيبه في `Bookings.tsx` داخل الـ Provider | S | لا | اختبار صفحة يفتح Eye ويظهر السجل |
| APPT-06 | Frontend | عدم تطابق أشكال الاستجابة: سلوتات إعادة الجدولة تُعرض ككائنات → خطأ React؛ ومودال الـ timeline يقرأ حقول خدمة غير موجودة | `RescheduleBookingDialog.tsx:79-83, 200-213`؛ `appointments.py:1085-1086`؛ `ScheduleModal.tsx:33-46`؛ `schemas/appointment.py:13-27` | V | الواجهة تفترض `string[]` وحقول `service_name/price` بدل `{time,available}` و`*_snapshot` | انهيار الحوار عند وجود سلوتات، وعرض خدمات بلا اسم/سعر | map إلى `slot.time` و`service_name_snapshot/price_snapshot` + أنواع مشتركة | S | لا | Vitest: mock array of objects وخدمات snapshot ويُرسم |
| APPT-07 | Frontend/Logic | «اليوم» UTC في الواجهة مقابل توقيت الصالون في الخادم | `board.ts:7`؛ `useBookingsBoard.ts:136-143`؛ `useBookingActions.ts:229,238`؛ `BookingCardFull.tsx:68` | V | استخدام `toISOString` بدل مساعد التوقيت المحلي الموجود | يوم خاطئ/فارغ بين 00:00 و03:00، ومنع تعديل/إظهار خلاف المراد |
| APPT-08 | Database/Destructive | `cleanup-cancelled` يحذف صلبًا بلا أمان مرجعي | `appointments.py:1088-1095`؛ `cleanup_service.py:15-23`؛ `appointment_service.py:52-54`؛ `invoice.py:73` | V | Bulk DELETE يتجاهل FKs/التدقيق | فشل 500 أو أيتام بيانات؛ فقدان سجل حجز | أرشفة/حذف ناعم + فحص مراجع + Owner فقط + تأكيد | M | لا | اختبار حجز ملغى له خدمة/فاتورة → لا حذف |

### Medium

| ID | التصنيف | المشكلة | الدليل | الحالة | السبب الجذري | أثر الأعمال | الحل | الجهد | الاعتماديات | التحقق |
|---|---|---|---|---|---|---|---|---|---|---|
| APPT-09 | UX/Frontend | تحديد متعدد بلا `BulkActionBar` → إجراء ميت | `BulkActionBar.tsx:26`؛ `useBookingUiState.ts:22-27`؛ `BookingsBoardContent.tsx:157` | V | شريط الإجراءات لم يُضمَّن في الصفحة | المستخدم يحدد ولا يرى نتيجة | تركيبه مع صلاحيات | S | APPT-19 | اختبار صفحة: تحديد → ظهور الشريط |
| APPT-10 | Frontend/ERP | إسقاطات الحالة متضاربة: late لا يلتقط WAITING/PENDING؛ `isOpenBooking` يعدّ الملغى تلقائيًا/no-show مفتوحًا؛ تبويبات تختلف عن summary/analytics/barber | `board.ts:145-171`؛ `status.ts:43-54`؛ `BookingCardFull.tsx:75-79`؛ `useBookingsBoard.ts:80-119,168-176`؛ `appointments.py:830-856`؛ `analytics.py:48-50`؛ `barber.py:528-551` | V | ثلاث مفردات حالة منفصلة، ومقارنة normalizeStatus مقابل قيمة لا تنتج أبدًا | متابعة متأخرين مفقودة، KPI منفوخة، مواعيد لا تظهر في الأرشيف/الملغاة | مفردة حالة واحدة مشتركة + helper واحد لـ late/open/archive | M | F4 | اختبارات وحدات لكل projection + مطابقة summary |
| APPT-11 | Backend/Contract | Envelope وcapacity في `/summary` موثّقان ومختبران لكن غير منفّذين؛ الصفحة تتجاهل `/summary` أصلًا | `appointments.py:698-793, 796-857`؛ `schemas/appointment.py:182-203`؛ `useAppointments.ts:74,114-158`؛ `BookingsStatsGrid.tsx:14-22` | V | هجرة واجهة/خادم غير مكتملة | عقود اختبار فاشلة، KPI قد تختلف عن الخادم | تنفيذ العقد كاملًا أو حذف التوثيق/الاختبار؛ ربط KPI بالخادم | M | APPT-10 | تشغيل اختبارات العقد (Needs Testing) |
| APPT-12 | Maintainability/Backend | تكرار منطق ومسار: helpers مكررة في الـ router، وissue-invoice معرّف مرتين | `appointments.py:282-626, 1917`؛ `slot_rules.py:155-239`؛ `persistence.py:17-138`؛ `status.py:14-126`؛ `appointments_invoicing.py:89`؛ `api.py:103-105` | V | Split ناقص: الخدمات استُخرجت لكن الـ router لم يُحوَّل إليها؛ Router الجديد سُجّل بعد القديم | إصلاح في مكان قد لا يصل للآخر؛ مسار ميت يفقد توجهات الأمان | تحويل الـ router للخدمات المشتركة، وحذف/توحيد المسار المكرر | M | لا | تشغيل اختبارات المواعيد بعد التوحيد |
| APPT-13 | Security/Authz | المحاسب يكتب على المواعيد عبر بوابة قراءة | `deps.py:52-55`؛ `appointments.py:1136,1415,1504,1664,1800,1842` | V | إعادة استخدام `require_cashier_manager_owner` (read) لعمليات كتابة | مخالفة سياسة read-only للمحاسب | بوابات كتابة صريحة + اختبارات أدوار | S | APPT-10 | اختبار كل دور × كل endpoint |
| APPT-14 | Backend/HTTP | GET `/ready-for-payment` يغيّر حالات ويـ commit | `appointments.py:878-918` | V | إصلاح بيانات داخل مسار قراءة | أي موظف/حلاق يمكنه تغيير الحالة بالتصفح | نقل الإصلاح لمهمة/خدمة صيانة، أو إبقاء القراءة فقط | S | لا | اختبار GET لا يغيّر row |
| APPT-15 | ERP/Slots | `available-slots` يتجاهل مدة الحجز ويعرض أوقاتًا ماضية لليوم | `appointments.py:1074-1086`؛ `booking_scheduler.py:356-373,400-407` | V | لم تُمرر المدة، ولا قصّ على «الآن» | اقتراح سلوتات ترفض عند الحفظ (409/400) | تمرير المدة + استبعاد <now + إعادة استخدامه في إعادة الجدولة | M | لا | اختبار سلوت لمدة 90 دقيقة |
| APPT-16 | Frontend/Race | فحص التعارض/السلوتات بلا إلغاء طلب قديم؛ تغيير الخدمات لا يعيد الفحص | `useBookingForm.ts:103-179`؛ `BookingFormDialog.tsx:694-735` | V | لا request token/Abort، والخدمات خارج مشغّلات الفحص | رسائل تعارض قديمة/غائبة، تجربة حفظ غير متسقة | AbortController/رقم تسلسلي + إعادة الفحص عند الخدمات | M | لا | اختبار وحدات لترتيب الاستجابات |
| APPT-17 | Offline/Idempotency | إعادة تشغيل PATCH بـ version قديم؛ probe إنشاء قد يخطئ إيجابًا | `appointmentQueue.ts:9-18,175-203`؛ `useBookingActions.ts:152-155,409-413` | V/L | لا Idempotency-Key، والـ probe مطابقة عميل+تاريخ+وقت. | تغييرات مؤجلة تُصبح «فاشلة»، أو إسقاط إنشاء لم يصل | Idempotency-Key مواعيد + dedupe خادم + قواعد probe أدق | M | APPT-11 | اختبار replay بعد نجاح أصلي |
| APPT-18 | Backend/Validation | `booking_source` غير محقق على المخطط → 500 من CHECK | `appointments.py:1175,1526-1535,1626-1635`؛ `schemas/appointment.py:30-37`؛ `appointment.py:57-60` | V | الاعتماد على قيود DB دون معالجة IntegrityError | أخطاء 500 غامضة لمتصل خارجي/قديم | Enum/Literal + تحويل IntegrityError إلى 422 | S | لا | اختبار POST بمصدر غير صالح → 422 |
| APPT-19 | UX/Permissions | BARBER يرى أفعالًا مرفوضة/محوّلة (إنشاء، تعديل، POS، waitlist، سحب timeline) | `route-registry.tsx:49,345-395`؛ `BookingsHeaderActions.tsx:31-108`؛ `appointments.py:1504`؛ `scheduleService.ts:24-27`؛ `waitlist.py:72-84` | V | الواجهة لا تعرف الدور، والخادم بواباته مختلفة | 403/تحويل مربك؛ تجربة حلاق سيئة | Hook صلاحيات + إخفاء/تعطيل + فتح مسار الحلاق في نطاقه | M | F10 | اختبار دور حلاق (Playwright) |
| APPT-20 | Security/PII | نطاق الحلاق غائب في by-barber/تصدير PDF/duplicate probe/active bookings | `appointments.py:920-1005,1048-1072`؛ `appointments_export.py:26-42`؛ `bookings.py:183-199` | V | بعض endpoints لم تعِد استخدام sid-by-barber | حلاق يرى/يصدّر بيانات عملاء آخرين | نفس فحص النطاق على كل قراءة | S | APPT-13 | اختبار حلاق آخر → 403/نطاقه فقط |
| APPT-21 | A11y | Labels بلا ربط، gridcell بلا grid، تبويب كل سلوت، حركة بلا reduced-motion | `BookingFormDialog.tsx:176-191,311-334,762-772`؛ `SlotDropZone.tsx:51-60`؛ `BookingCardFull.tsx:237` | V | ARIA/semantics غير مكتملة | فشل WCAG 2.2 AA لعناصر أساسية، صعوبة لقارئ الشاشة | ids/htmlFor، بنية grid صحيحة، roving tabindex، احترام prefers-reduced-motion | M | لا | Axe + مراجعة يدوية (Needs Testing) |
| APPT-22 | Data semantics | `cancellation_count` يتضخم بالـ Undo/auto-cancel/delete ولا يحسب no_show | `appointments.py:1700-1717,1838-1871`؛ `appointment_expiry_service.py:58-66`؛ `useBookingActions.ts:329-340,388-399`؛ `useCustomerDetailPage.ts:52-55` | V | عدّاد مجمّع يُحدَّث يدويًا بدون عكس/مصدر حقيقة | «معدل عدم الحضور» وجودة العميل غير صحيحين | احتسابه من سجل الحالات أو معاملة عكسية عند Undo | M | APPT-10 | اختبار إلغاء→undo لا يغيّر العدّاد |
| APPT-23 | Frontend/Data | شارات VIP و«غير ملتزم» تقرأ حقولًا غير موجودة في `AppointmentRead` | `BookingCardFull.tsx:163-174`؛ `schemas/appointment.py:118-147` | V | الواجهة تفترض كائن customer/visit_count لا يرسله الـ API | مؤشرات مخاطر العميل لا تظهر أبدًا في القائمة | تضمين الحقول في الـ schema أو قراءتها من endpoint العميل | S | لا | اختبار serialization |

### Low

| ID | التصنيف | المشكلة | الدليل | الحالة | السبب الجذري | أثر الأعمال | الحل | الجهد | الاعتماديات | التحقق |
|---|---|---|---|---|---|---|---|---|---|---|
| APPT-24 | Security/Rate | لا rate limiting على كتابات المواعيد للموظفين | `appointments*.py` (لا `rate_limit`؛ المقارنة `booking_public.py:478-486`) | V | الثقة في المصادقة فقط | إساءة استخدام/حشو تقويم عند سرقة جلسة | `Depends(rate_limit(...))` per actor/action | S | لا | اختبار 429 |
| APPT-25 | UI | `PageShell` متداخل في وضع timeline | `Bookings.tsx:69,113-114`؛ `Schedule.tsx:100` | V | تضمين صفحة كاملة داخل صفحة | حشو/حدود مزدوجة، مسافات سفلية مكررة | جعل Schedule محتوى بلا shell عند `embedded` | S | لا | Snapshot بصري يدوي |
| APPT-26 | Logic | `this_week` = 8 أيام وليس أسبوعًا تقويميًا | `appointments.py:669-673`؛ `useBookingsBoard.ts:154-158` | V | `today + 7` شاملًا اليوم | مواعيد مستقبلية تظهر في «هذا الأسبوع» | نطاق تقويمي محدّد أو تسمية «التالي 7 أيام» | S | لا | اختبار حدود النطاق |
| APPT-27 | Maintainability | كود ميت/قديم: `scheduling_service` غير مستخدم بقائمة حالات قديمة؛ `isBookingLate` غير مستخدم؛ `useAppointmentSummary` غير مستخدم | `scheduling_service.py:9-71`؛ `useBookingActions.ts:236-250,443`؛ `useAppointments.ts:127-158` | V | هجرات غير مكتملة | ارتباك المطوّر ومخاطر استخدام الكود القديم | حذف أو توحيد مع المصدر الجديد | S | APPT-10 | Grep + اختبارات |
| APPT-28 | Backend/Concurrency | قوالب المواعيد PUT = read-modify-write بلا version | `templates.py:29-54`؛ `BookingFormDialog.tsx:99-132` | V | لا optimistic locking/atomic merge | فقدان تعديل قالب عند عمل متزامن | version أو عملية عنصرية (add/delete) | S | لا | اختبار تعديلين متزامنين |
| APPT-29 | Database/Time | اختلاط aware/naive UTC في سجل الحالات مقابل بقية الجداول | `appointment_status_history.py:34-38`؛ `clock.py:66-83` | V | استخدام `datetime.now(timezone.utc)` في مكان و`utc_now_naive` في آخر | مقارنات/تقارير زمنية قد تنحرف على SQLite/PG | استخدام `utc_now_naive` أو عمود timestamptz متسق | S | لا | اختبار تخزين/قراءة على المحركين |

---

## 16. Implementation Impact

| المجال | الملفات/الوحدات | طبيعة التأثر | المخاطر |
|---|---|---|---|
| Frontend – الصفحة والتكوين | `frontend/src/pages/cashier/Bookings.tsx`؛ `features/bookings/components/BookingsBoardContent.tsx`؛ `BookingCardFull.tsx`؛ `BookingFormDialog.tsx`؛ `RescheduleBookingDialog.tsx`؛ `BookingsHeaderActions.tsx` | تركيب Drawer/Bulk، إصلاح السلوتات، إخفاء أفعال حسب الدور، إصلاح Empty grid | تغيير تخطيط الصفحة الرئيسي؛ يحتاج اختبارات بصرية |
| Frontend – الحالة والبيانات | `useBookingsData.ts`؛ `useBookingsBoard.ts`؛ `useBookingForm.ts`؛ `useBookingActions.ts`؛ `board.ts`؛ `hooks/useAppointments.ts`؛ `lib/offline/appointmentQueue.ts` | توقيت موحّد، فلاتر خادم، إلغاء الطلبات، idempotency، summary KPIs | إعادة كتابة جزء من طبقة البيانات؛ حاجة لاختبارات دقيقة |
| Frontend – Timeline | `pages/cashier/Schedule.tsx`؛ `features/schedule/hooks/useSchedule.tsx`؛ `scheduleService.ts` | إزالة shell متداخل، تقييد drag حسب الدور، تمرير المدة للسلوتات | سلوك DnD حساس؛ اختبار e2e `appointments-drag.spec.ts` |
| Backend – Endpoints | `appointments.py`؛ `appointments_invoicing.py`؛ `appointments_export.py`؛ `waitlist.py`؛ `booking_public.py`؛ `bookings.py` | توحيد المسار المكرر، envelope/summary، authz، GET mutation، تحقق المدخلات، waitlist/public booking | صفحات أخرى تستخدم نفس الـ endpoints (POS/reception/barber) — يجب اختبارها كلها |
| Backend – Services | `services/appointments/*`؛ `booking_scheduler.py`؛ `appointment_expiry_service.py`؛ `cleanup_service.py`؛ `appointment_status_history.py` | تحويل الـ router للخدمات المشتركة، إصلاح العدّادات/التاريخ | ازدواج المنطق الحالي يجعل التعديل في مكان واحد غير كافٍ |
| Database | `appointments`؛ `appointment_services`؛ `appointment_status_history`؛ `waitlist_entries`؛ `business_settings.appointment_templates`؛ `customers.cancellation_count` | فهارس/قيود محتملة، (اختياري) `end_time`/EXCLUDE على PG، تصحيح بيانات مصدر الحجز | Migration يحتاج مراجعة بيانات تاريخية؛ لا حذف تلقائي |
| Contracts | `GET /appointments` (envelope)، `GET /appointments/summary` (capacity)، `PATCH .../status` (صلاحيات/version)، `POST /public/booking` (409)، `POST /waitlist/{id}/convert` (409)، `POST /appointments/{id}/issue-invoice` (unique route) | تغيير عقود مستهلكة من POS/Reception/Barber | أي تغيير في الشكل يجب أن يحافظ على التوافق الخلفي لفترة |
| Permissions | `app/api/deps.py`؛ المصفوفة في `core/booking_status.py`؛ `frontend/src/app/route-registry.tsx` | توحيد بوابات القراءة/الكتابة والأدوار | اختبارات الأدوار في الخلف والواجهة ضرورية |

---

## 17. Tests & Rollback

### Acceptance tests (مقترحة، بالثبات على الـ IDs)
- **APPT-01:** إنشاء حجز عبر `/public/booking` ثم `GET /appointments` يعيد `booking_source == "online"`.
- **APPT-02:** تحويل waitlist لسلوت مشغول → 409، ولا صف جديد؛ لسلوت حر → 201/200 مع مدة صحيحة.
- **APPT-03:** طلبان متزامنان (thread/async) لنفس الخبير/الوقت عبر المسار العام → واحد ينجح والآخر 409، لا 500.
- **APPT-04:** `POST /appointments` بموظف ليس مزوّد خدمة → 400؛ الواجهة لا تعرضه أصلًا.
- **APPT-05/09:** اختبار صفحة: النقر على Eye يفتح الـ Drawer ويظهر سجل الحالات؛ التحديد يُظهر Bulk bar.
- **APPT-06:** Vitest لحوار إعادة الجدولة مع `[{time:"10:00",available:true}]` → يظهر زر "10:00".
- **APPT-07:** ثابت `vi.setSystemTime` على 00:30 Africa/Cairo → فلتر اليوم يعرض مواعيد Salon-today لا UTC-yesterday.
- **APPT-08:** حجز ملغى قديم مع AppointmentService → لا 500، ولا Lost rows.
- **APPT-10:** جدول حالات مشترك: `late`, `open`, `archive`, `cancelled` لكل statuses بما فيها `no_show`/`auto_cancelled`.
- **APPT-11:** `envelope=true` يعيد `items/total/page/page_size/total_pages`؛ `/summary` يعيد capacity/booked/utilization ويطابق اختبار السعة.
- **APPT-13/20:** matrix role × endpoint (owner/manager/cashier/barber/accountant) → 200/403 المتوقعة والنطاق.
- **APPT-14:** GET `/ready-for-payment` لا يغيّر أي row.
- **APPT-15:** سلوتات لخدمة 90 دقيقة لا تعرض تداخلًا مع موعد 30 دقيقة؛ لا سلوتات ماضية.
- **APPT-17:** replay PATCH بعد نجاح الطلب الأصلي لا يترك سجلًا «فاشلًا» ولا يكرر.

### Regression suites
- Backend: `pytest backend/tests/test_appointments.py test_appointment_slot_safety.py test_booking_slot_integrity.py test_appointment_versioning.py test_appointment_transition_permissions.py test_appointment_list_contract.py test_appointment_bulk_actions.py test_appointment_analytics.py test_appointment_templates.py test_appointment_export.py test_appointment_invoice_unification.py test_appointment_integrity_constraints.py test_appointments_auto_cancel_access.py test_scheduler_single_flight.py test_bookings.py`
- Frontend: `npx vitest run appointmentsBoardCore appointmentsOptimistic appointmentsPagination appointmentOfflineQueue appointmentDetailDrawer bulkActionBar waitlistPanel queryKeys` + Playwright `appointments-drag.spec.ts` و`smoke.spec.ts`.
- مراجعة يدوية: RTL/LTR، تابلت، قارئ شاشة، وحالات offline.

### Rollback plan
1. لا تغييرات DB مُدمِّرة: أي migration جديد يكون إضافيًا (index/column nullable) وقابلًا للـ downgrade، مع نسخة احتياطية قبل التنفيذ.
2. تقسيم التنفيذ إلى حزم (Data layer → UI mount → backend contracts → permissions) كل واحدة قابلة للـ revert مستقلة.
3. Keep backward-compatible responses: Envelope opt-in فقط، وcapacities حقول إضافية؛ الواجهة تقرأ الشكلين (موجود `fetchAllAppointments`).
4. Rollback تشغيلي: إعادة المكونات القديمة للصفحة من commit سابق؛ لا حاجة لعكس بيانات إلا إذا نُفّذ correction script (يُعاد من backup).
5. مراقبة: أخطاء 5xx على `/appointments*`، زمن الاستجابة p95، وعدد طلبات القائمة، ومقارنة KPIs بعد النشر.

---

## 18. Approval Required

لا يبدأ أي تنفيذ قبل قرار المستخدم في هذه النقاط:

1. **D1 – مستوى إعادة التصميم:** اعتماد Level 2 وتوجيه A كأساس مع عناصر B؟ أم B كواجهة رئيسية للاستقبال؟
2. **D2 – الكثافة الافتراضية:** جدول (A) أم بطاقات/خط زمني (B) كافتراضي لـ CASHIER وBARBER؟
3. **D3 – مصدر الحقيقة للـ KPI:** ربط شريط الإحصاءات بـ `/summary` (يتطلب تنفيذ capacity) أم إبقاء الحساب المحلي مع إخفاء ما لا يمكن حسابه؟
4. **D4 – العقد الخلفي:** تنفيذ `envelope` و`capacity` كما الاختبارات، أم إزالة التوثيق/الاختبارات غير المنفذة؟
5. **D5 – صلاحيات المحاسب:** هل يبقى المحاسب قادرًا على كتابة المواعيد، أم يُقفل على القراءة كما توحي السياسة؟
6. **D6 – تنظيف المواعيد الملغاة:** أرشفة/حذف ناعم أم إيقاف الـ endpoint نهائيًا؟
7. **D7 – دورة no-show:** إضافة فعل «لم يحضر» في الواجهة ومنع التبويب؟ وكيف يُحسب cancellation_count؟
8. **D8 – السلوتات:** اعتماد مدة الحجز في `available-slots` (تغيير سلوك API) واستبعاد الماضي؟
9. **D9 – إصلاحات البيانات التاريخية:** هل يُسمح بسكربت تصحيح `booking_source` للحجوزات القديمة؟ (يتطلب backup وموافقة Owner).
10. **D10 – التنظيف التقني:** حذف/توحيد الوحدات الميتة (`appointments_invoicing`, `scheduling_service`, `isBookingLate`, `useAppointmentSummary`)؟

**التوقف هنا: هذا التقرير READ-ONLY، ولم يُعدَّل أي ملف مصدر أو إعداد أو قاعدة بيانات.**
