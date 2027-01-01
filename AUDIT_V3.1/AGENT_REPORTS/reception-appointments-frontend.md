# تقرير وكيل الواجهة — الاستقبال والمواعيد (بنود Low/Medium)

**التاريخ:** 2026-12-21
**النطاق:** الجزء الواجهي فقط من `REC-08/09/10/14/15/18/19/20/21/22` و`APPT-09/16/17/19/21/23/25/26/28`، وفق `AUDIT_V3.1/PAGE_AUDITS/reception-board.md` و`appointments.md` وعقد `AUDIT_V3.1/AGENT_REPORTS/reception-appointments-backend.md`.
**البيئة:** Windows · Vite 4.1.11 (Vitest) · TypeScript عبر `tsc --noEmit`.
**ما لم يُفعل:** لا migrations، لا git، لا تثبيت حزم، لا dev servers، لا Playwright، ولا تعديل خارج الملفات المسموحة.

---

## 1. الحصيلة لكل معرّف

| ID | الحالة | ما نُفّذ | الملفات |
|---|---|---|---|
| REC-08 | `fixed` | عند فشل الاستعلام مع وجود بيانات محفوظة تبقى اللوحة على الشاشة ويظهر `InlineNotice` مع «إعادة المحاولة»؛ شاشة الخطأ الكاملة لا تظهر إلا إذا لم يكن هناك أي بيانات قديمة. | `frontend/src/pages/cashier/ReceptionBoard.tsx` · `frontend/src/i18n/locales/{ar,en}/reception.json` |
| REC-09 | `fixed` | تطبيع الهاتف بنفس قاعدة الخادم (`+20`/`0020`/`20…` → `0`) ثم التحقق بقواعد `phone_error` المشتركة (8–15 رقمًا، أرقام متكررة، قاعدة المصري 11 رقمًا)، ويُرسل الرقم المطبَّع. أُعيد استخدام `validatePhone` الموجود بدل نسخة ثالثة. | `frontend/src/features/reception/utils/phone.ts` (جديد) · `frontend/src/features/reception/hooks/useFastClientForm.ts` · `frontend/src/test/receptionPhone.test.ts` (جديد) |
| REC-10 | `fixed` | فلترة `/employees/active` على مزوّدي الخدمات في `useEmployees` (مع إبقاء الصفوف بلا `job_title` احتياطًا)، وفلترة قائمة إعادة الإسناد في لوحة الاستقبال أيضًا، مع قراءة `displayName/jobTitle` إن وصلت camelCase. | `frontend/src/hooks/useAppointments.ts` · `frontend/src/pages/cashier/ReceptionBoard.tsx` · `frontend/src/features/reception/components/ReceptionActionDialogs.tsx` |
| REC-14 | `fixed` | التصنيف المختار صار قيمة ثابتة (`all` أو معرّف التصنيف) بدل النص المترجم؛ الترجمة عند العرض فقط. | `frontend/src/features/reception/utils/services.ts` (جديد) · `frontend/src/features/reception/hooks/useFastClientForm.ts` · `frontend/src/features/reception/components/FastClientDialog.tsx` · `frontend/src/test/receptionServices.test.ts` (جديد) |
| REC-15 | `fixed` | احترام `prefers-reduced-motion` (framer `useReducedMotion` + `motion-safe:`)، إبقاء دور dnd-kit `button` بدل استبداله بـ`group`، إكمال أنماط tabs (`id`/`aria-controls`/`tabpanel`/roving tabindex/الأسهم)، وتوثيق اختصارات السحب داخل الصفحة عبر `accessibility.screenReaderInstructions` وannouncements. صفّ `ShortcutsHelp` نفسه خارج النطاق المسموح فلم يُعدَّل. | `frontend/src/features/reception/components/AppointmentCard.tsx` · `ReceptionKanbanBoard.tsx` · `DonePanel.tsx` · `FastClientDialog.tsx` · `ReceptionBoard.tsx` · locale الاستقبال |
| REC-18 | `fixed` | مفاتيح نجاح مخصّصة («تم تحديث حالة الموعد» / «يمكن التراجع») ومفتاح خطأ للكتابة («تعذر تحديث حالة الموعد») بدل إعادة استخدام «تحديث البيانات». | `frontend/src/pages/cashier/ReceptionBoard.tsx` · locale الاستقبال |
| REC-19 | `fixed` | «اليوم» في اللوحة وشريط التاريخ يُحسب بـ`getToday()` (Africa/Cairo) بدل توقيت المتصفح/UTC. | `frontend/src/pages/cashier/ReceptionBoard.tsx` · `frontend/src/features/reception/components/ReceptionToolbar.tsx` |
| REC-21 | `fixed` | أنواع صريحة بدل `any` لـ`ReceptionActionDialogs/FastClientDialog/DonePanel/DoneCard`، وحارس إرسال مزدوج (`isPending`/`savingRef`) في إعادة الإسناد والإلغاء والعميل السريع. | `ReceptionActionDialogs.tsx` · `FastClientDialog.tsx` · `DonePanel.tsx` · `DoneCard.tsx` · `useFastClientForm.ts` · `ReceptionBoard.tsx` |
| REC-22 | `fixed` (best-effort) | رأس كل عمود يعرض «المعروض / إجمالي اليوم» فقط عند اختلافهما، وإيراد لوحة Done يُحسب من القائمة المعروضة نفسها بدل إجمالي السيرفر غير المفلتر. | `ReceptionBoard.tsx` · `BoardColumn.tsx` · `ReceptionKanbanBoard.tsx` · locale الاستقبال |
| REC-20 | `deferred-recommendation` | خريطة الأعمدة في الواجهة هي أصلًا المصدر الوحيد للواجهة (`MOVE_TARGETS` تُشتق من `COLUMNS`)، وأُضيف توثيق مقابل `_COLUMNS` الخلفي وقفل اختباري يمنع الانحراف. مصدر واحد عبر Python/TS يحتاج توليد كود وقرارًا خارج نطاق هذا الوكيل. | `frontend/src/features/reception/constants.ts` · `frontend/src/test/receptionBoard.test.ts` |
| APPT-09 | `fixed` | `BulkActionBar` مُركَّب فعليًا في سطح القائمة بجانب `BookingsBoardContent` بعد أن كان مكوّنًا معزولًا. | `frontend/src/pages/cashier/Bookings.tsx` |
| APPT-16 | `fixed` | بوابة «أحدث طلب فقط» لفحص التعارض والسلوتات (استجابات قديمة لا تكتب فوق الأحدث)، تمرير `duration_minutes` إلى `available-slots`، وإعادة الفحص/جلب السلوتات تلقائيًا عند تغيير الخدمات. | `frontend/src/features/bookings/hooks/useBookingForm.ts` · `frontend/src/features/bookings/utils/requestGate.ts` (جديد) · `frontend/src/test/requestGate.test.ts` (جديد) |
| APPT-17 | `fixed` | إعادة تشغيل PATCH عند 409 إصدار تُقارن الآن بالصف الحالي على السيرفر ولا تُسقط القيد إلا إذا كانت كل قيم الطلب مطبَّقة فعلًا؛ probe الإنشاء يفحص الصف المشار إليه (`appointment_id`) ويطابق الحلاق والخدمات قبل الحكم بأن الطلب الأصلي وصل. | `frontend/src/lib/offline/appointmentQueue.ts` · `frontend/src/test/appointmentOfflineQueue.test.ts` |
| APPT-19 | `fixed` | إخفاء الإنشاء وPOS وقائمة الانتظار والإجراء الجماعي والسحب-لإسناد عن الأدوار التي يرفضها الخادم (barber/accountant)، مع بوابات لوحة المفاتيح (`N`/`X`) أيضًا. أُبقي سحب الـ timeline لأن `PATCH` مقبول للحلاق على مواعيده هو (تقييد الصف على السيرفر). | `frontend/src/features/bookings/utils/board.ts` · `BookingsHeaderActions.tsx` · `BulkActionBar.tsx` · `BookingsBoardContent.tsx` · `useBookingsData.ts` · `BookingCardFull.tsx` · `frontend/src/features/schedule/components/ScheduleHeaderActions.tsx` · `frontend/src/test/bulkActionBar.test.tsx` |
| APPT-21 | `fixed` | ربط labels/inputs بـ`htmlFor`/`id`/`aria-label` في نموذج الحجز (الهاتف، التاريخ، الوقت، الحلاق، الملاحظات، التصنيفات، التكرار، القوالب)، تصحيح خلية السلوت من `gridcell` يتيمة إلى زر `role="button"` مع `aria-disabled` و`tabIndex=-1` عند الإشغال، واحترام reduced-motion في البطاقة واللوحة والـ skeleton والسلوتات. **مؤجل صراحة:** roving tabindex لكل خلايا السلوتات يحتاج حاوية `DayBoard` وهي خارج الملفات المسموحة. | `BookingFormDialog.tsx` · `frontend/src/features/schedule/components/DayBoard/SlotDropZone.tsx` · `BookingCardFull.tsx` · `SalonCapacityBanner.tsx` · `ScheduleLoadingSkeleton.tsx` · `frontend/src/pages/cashier/Schedule.tsx` |
| APPT-23 | `fixed` | إزالة شارة VIP وتحذير «غير ملتزم» من بطاقة الموعد لأنهما يقرآن `booking.visit_count` و`booking.customer.cancellation_count` غير الموجودين في `AppointmentRead`. | `frontend/src/features/bookings/components/BookingCardFull.tsx` |
| APPT-25 | `fixed` | عند التضمين (`embedded`) لم تعد صفحة `Schedule` تعيد رسم `PageShell`؛ الحاوية تُختار ديناميكيًا (Fragment مضمّنًا، Shell مستقلًا). | `frontend/src/pages/cashier/Schedule.tsx` |
| APPT-26 | `fixed` | فلتر «هذا الأسبوع» في المتصفح صار أسبوع ISO (الاثنين–الأحد) من يوم الصالون، مطابقًا لـ`week_bounds` الخلفي بدل اليوم+7. | `frontend/src/features/bookings/hooks/useBookingsBoard.ts` · `frontend/src/features/bookings/utils/board.ts` · `frontend/src/test/bookingsBoardWindows.test.ts` (جديد) |
| APPT-28 | `fixed` | `version` القوالب يُقرأ من `GET /appointments/templates` ويُرسل في `PUT`، مع رسالة مخصّصة عند `TEMPLATE_VERSION_CONFLICT` وإبطال الكاش بعد الفشل لإعادة الجلب. | `frontend/src/hooks/useAppointments.ts` · `frontend/src/features/bookings/components/BookingFormDialog.tsx` · `frontend/src/i18n/locales/{ar,en}/bookings.json` · `frontend/src/test/appointmentTemplatesVersion.test.tsx` (جديد) |

---

## 2. تفاصيل مهمة

- **REC-08/19:** مصدر «اليوم» هو `getToday()` من `lib/format/date` (dayjs + Africa/Cairo) الموجود أصلًا، لا دالة جديدة. شاشة الخطأ الكاملة محصورة بحالة «لا بيانات محفوظة».
- **REC-10:** الفلترة داخل `useEmployees` تخدم كل مستهلكيها الأربعة (اللوحة، قائمة المواعيد، شريط الانتظار، بيانات الحجز)، وكلها أسطح إسناد. الصفوف بلا `job_title` تبقى حتى لا تُفرغ القائمة على عقد قديم.
- **REC-15/APPT-21:** لم يعد `AppointmentCard` يستبدل `role` الذي يضعه dnd-kit؛ تعليمات لوحة المفاتيح (مسافة للرفع، أسهم للتحريك، مسافة للإفلات، هروب للإلغاء) صارت نصًا مترجمًا يقرأه قارئ الشاشة من `DndContext`.
- **APPT-17:** القيد يُسقط فقط عند تطابق كل الحقول القابلة للمقارنة في جسم الطلب (status/barber/date/time/customer/notes/services). أي تعارض آخر يبقى في الطابور مع رسالة الخادم للمراجعة.
- **APPT-28:** `version` اختياري في العقد؛ إرساله لا يكسر خادمًا قديمًا، لكنه يفعّل كشف التعارض على الخادم الجديد.

---

## 3. الاختبارات

### Typecheck
```
cd frontend && npx tsc --noEmit
```
- **النتيجة:** لا أخطاء في أي ملف من ملفات هذا التقرير.
- **ملاحظة بيئية:** الأمر يفشل حاليًا على `src/pages/owner/PayrollArchive.tsx` (`ArchiveDeleteDialogs` و`ArchiveBulkBar` غير معرّفين) — ملف يعمل عليه وكيل آخر وخارج نطاقي، ولم يُلمس.

### Vitest
```
npx vitest run reception walkIn receptionActionGuard bulkActionBar appointmentOfflineQueue \
  appointmentDetailDrawer queryKeys keyboardNav rtl-logical-spacing requestGate \
  bookingsBoardWindows appointmentsBoardCore appointmentsOptimistic i18n
```
- **النتيجة:** 19 ملفًا · 95 اختبارًا ناجحًا · ملف واحد (`rtl-logical-spacing`) انتهى بمهلة 10 ثوانٍ الافتراضية (المسح بطيء على Windows) وليس بفشل تأكيد.
- إعادة تشغيله منفردًا بمهلة أطول: `npx vitest run rtl-logical-spacing --testTimeout=120000` → **2 passed**.
- `npx vitest run waitlistPanel` → **1 passed** (المستهلك الآخر لـ`useEmployees`).
- `npx vitest run page-shell statusSurfaceContrast receptionBoard receptionBoardColumn receptionBoardRealtime walkInQueuePanel walkInTicketDialog` → **7 ملفات · 34 passed**.
- `npx vitest run appointmentTemplatesVersion` → **2 passed** (إرسال `version` في PUT القوالب وعدم إرساله عند غيابه).
- `npx vitest run i18n` بعد تعديل نص عربي يحتوي «Escape» لاتينيًا → **8 passed**.

### RTL/i18n
- فحص تطابق المفاتيح ar/en لملفَي `reception.json` و`bookings.json` بالسكربت: **0 مفاتيح مفقودة في أي اتجاه**.
- كل النصوص الجديدة مضافة في اللغتين، والتنسيق يستخدم خصائص منطقية (`ms/me/ps/pe/start/end`).

---

## 4. التراجع (Rollback)

لا تغييرات قاعدة بيانات ولا migrations — التراجع كودي بحت، ويمكن عكسه بندًا بندًا:

1. **الاستقبال:** عكس الملفات في `frontend/src/features/reception/**` و`frontend/src/pages/cashier/ReceptionBoard.tsx` و`ReceptionToolbar.tsx` و`hooks/useAppointments.ts` (جزء `useEmployees`) ومفاتيح `reception.json`.
2. **المواعيد:** عكس `features/bookings/**` و`pages/cashier/Bookings.tsx` و`Schedule.tsx` و`features/schedule/**` و`hooks/useAppointments.ts` (جزء القوالب) و`lib/offline/appointmentQueue.ts` ومفاتيح `bookings.json`.
3. **ملفات جديدة قابلة للحذف:** `reception/utils/phone.ts` · `reception/utils/services.ts` · `bookings/utils/requestGate.ts` + اختباراتها.
4. **الاختبارات:** استعادة `receptionBoard.test.ts` و`appointmentOfflineQueue.test.ts` و`bulkActionBar.test.tsx` لحالتها السابقة إن لزم.
5. بعد أي تراجع أعد تشغيل مجموعة Vitest أعلاه؛ `bookingsBoardWindows` و`receptionPhone` و`receptionServices` و`requestGate` هي شبكة الأمان للإضافات الجديدة.
