# تدقيق /reception-board — لوحة الاستقبال (Kanban)

**المشروع:** Salon Management Pro · **التاريخ:** 2026-12-15 · **النطاق:** صفحة واحدة فقط
**المرجع:** `frontend/src/pages/cashier/ReceptionBoard.tsx`
**الطريقة:** مراجعة ساكنة READ-ONLY للكود الحالي (frontend + backend + models + tests). لم يُشغَّل أي اختبار أو سيرفر، ولم تُعدَّل أي قاعدة بيانات.
**حالات الدليل:** `[Verified]` إثبات ساكن من الكود · `[Likely]` استنتاج قوي يحتاج تحققًا وقت التشغيل · `[Needs Testing]` يتطلب متصفحًا/اختبارًا · `[Recommendation]` اقتراح.
**ملاحظة عن تقرير سابق:** `docs/reports/PAGE_AUDIT_RECEPTION_BOARD.md` يحتوي ادعاءات لا يطابقها الكود الحالي (منها اختصارات J/K في هذه الصفحة، و«WebSocket بدل polling»، وأعمدة `salon_id`)؛ تحققت من الكود الحالي ولم أعتمد عليها. دليل الاختلاف: `frontend/src/components/layout/ShortcutsHelp.tsx:98-106` (اختصارات الاستقبال المسجلة هي Enter/Tab فقط)، `frontend/src/features/reception/hooks/useReceptionBoardData.ts:25-50` (WebSocket + polling معًا)، و`backend/app/models/appointment.py:24-84` (لا يوجد `salon_id`).

---

## 1. Page Identity

| الحقل | القيمة |
|---|---|
| الاسم | لوحة الاستقبال / Reception Board |
| المسار | `/reception-board` |
| التسجيل | `frontend/src/app/route-registry.tsx:363-365` (lazy: `:239`) |
| الأدوار في الـUI | `ROLES.OPERATIONS` = OWNER, ADMIN, MANAGER, CASHIER, BARBER (`route-registry.tsx:38-49`)؛ وقائمة nav نفسها في `:372` |
| الوظيفة | متابعة يوم الصالون على شكل Kanban من 4 مراحل: انتظار → قيد الخدمة → مراجعة مالية → كاشير، مع KPIs، وطابور walk-in، وإنشاء عميل سريع، وإعادة إسناد حلاق، وأدوات تفاصيل/سجل حالات. |
| المستخدم الأساسي | موظف الاستقبال/الكاشير، والمدير، والحلاق (مقيّد بكرسيه على الـAPI). |
| الملفات المرتبطة | `frontend/src/features/reception/**` (22 ملفًا)، `frontend/src/pages/cashier/ReceptionBoard.tsx`، `backend/app/api/v1/endpoints/reception_board.py`، `backend/app/schemas/reception.py`، `backend/app/services/appointment_status_history.py`. |

---

## 2. Dependency Map

```text
ReceptionBoard.tsx (page composition only)
├─ useReceptionBoardData ──► GET /api/v1/reception/board?date=
│   ├─ TanStack Query key: [...appointments, "reception-board", date]  (useReceptionBoardData.ts:28)
│   ├─ SocketContext: appointment_* invalidates ["appointments"]        (:34-50)
│   └─ polling: 60s متصل / 15s غير متصل                                  (:25-32)
├─ useReceptionBoard ──► filtering/grouping/KPIs فقط                    (useReceptionBoard.ts:10-116)
├─ useFastClientForm ──► POST /appointments/fast-walkin
│   ├─ GET /customers/search?phone=                                     (api.ts:43-46)
│   ├─ GET /services + GET /service-categories                          (useFastClientForm.ts:55-56)
├─ useEmployees ──► GET /employees/active                               (useAppointments.ts:490-504)
├─ useUpdateAppointmentStatus ──► PATCH /appointments/{id}/status       (useAppointments.ts:299-317)
├─ useAssignBarber ──► PATCH /appointments/{id}/assign-barber           (useAppointments.ts:322-339)
├─ ReceptionKanbanBoard ──► BoardColumn ──► AppointmentCard
│   ├─ @dnd-kit/core: Mouse/Touch/Keyboard sensors                      (ReceptionKanbanBoard.tsx:63-72)
│   └─ @tanstack/react-virtual فوق 100 بطاقة/عمود                        (BoardColumn.tsx:45-61)
├─ DonePanel ──► DoneCard
├─ FastClientDialog / ReceptionActionDialogs
└─ ReceptionDetailsDrawer ──► GET /appointments/{id}/status-history    (ReceptionDetailsDrawer.tsx:89-94)
```

```text
Backend
GET  /reception/board              reception_board.py:108-208 → Appointment + WalkInQueue
                                  → appointment_to_read (serialization.py:41-81)
PATCH /appointments/{id}/status    appointments.py:1663-1745
                                  → booking_status.transition_permission_denied (:48-79)
                                  → appointment_status_history.record_status_change (:17-49)
PATCH /appointments/{id}/assign-barber  appointments.py:1795-1836 → _ensure_available_slot (:545-599)
POST /appointments/fast-walkin     appointments.py:1215-1408 → _ensure_available_slot
GET  /appointments/{id}/status-history   appointments.py:1747-1792
walk-in-queue endpoints           walk_in_queue.py:135-400 (لا يستدعيها أي كود frontend)
waitlist endpoints                waitlist.py:72-309 (خارج مسار الصفحة)
scheduling_service.py             غير مستورد في أي مسار (إشارة تعليقية فقط في booking_scheduler.py:355)
```

| الطبقة | العناصر |
|---|---|
| Tables | `appointments`, `appointment_services`, `customers`, `employees`, `users`, `walk_in_queue`, `walk_in_counters`, `appointment_status_history` |
| Permissions | Frontend `ROLES.OPERATIONS` (`route-registry.tsx:38-49`) · Backend `require_any_staff` للوحة والـstatus (`reception_board.py:112`، `appointments.py:1664`) · `require_cashier_manager_owner` للـfast-walkin/assign/queue (`appointments.py:1216,1800`، `walk_in_queue.py:257`) |
| Tests | FE: `frontend/src/test/receptionBoard.test.ts`، `receptionBoardColumn.test.tsx` · BE: `backend/tests/test_frontdesk_wave_fixes.py:315-458`، `test_fast_walkin.py`، `test_appointment_transition_permissions.py`، `test_barber_dashboard.py` |

---

## 3. Current State (AS-IS)

- الصفحة **تجميعية (composition-only)**: لا منطق بيانات داخلها؛ الحالة المحلية محصورة في `boardDate`, `activeColumn`, `assigningAppt`, `cancelAppt`, `detailsAppt` (`ReceptionBoard.tsx:52-56`).
- **استعلام واحد للوحة**: `GET /reception/board` يعيد `columns` مجمّعة على السيرفر + `counts` + `appointments` مسطّحة + `queue` (`reception_board.py:108-208`؛ العقد في `schemas/reception.py:35-53`).
- **تجميع السيرفر**: التصنيف عبر `_COLUMNS` المشتق من `AppointmentStatus` (`reception_board.py:32-42`)، واستبعاد المحرَّرة `cancelled/auto_cancelled/no_show` (`:43-47`، `:158-160`)، وعدّ `other` للحالات غير المعروفة (`:168-169`)، وإجمالي تقديري للمنجز (`:170-171`).
- **تقييد الحلاق**: إن كان الدور barber تُقيَّد النتائج بـ`barber_id/employee_id`، ويُعاد طابور فارغ إن لم يوجد ربط (`reception_board.py:117-140`، `:148-150`، `:174`).
- **الطابور**: يُقرأ فقط لحالات `waiting/called/in_service` وضمن حدود يوم الصالون UTC (`reception_board.py:173-192`)، ويُعرض كشرائح نصية بلا أي إجراء (`ReceptionBoard.tsx:271-297`).
- **الواجهة**: 4 أعمدة + لوحة Done اليومية، تبويبات مراحل على الموبايل (`ReceptionKanbanBoard.tsx:104-140`)، سحب وإفلات (ماوس/لمس طويل/كيبورد) مع DragOverlay (`:142-194`)، وعرض افتراضي مؤتمت فوق 100 بطاقة بالعمود (`BoardColumn.tsx:45-61,151-173`).
- **الحركة**: سحب البطاقة إلى عمود = تغيير مباشر للحالة (`ReceptionBoard.tsx:160-170` → `handleUpdateStatus` `:127-158`) بلا تأكيد وبلا إرسال `version`.
- **الإجراءات**: أزرار مرحلية على البطاقة (`AppointmentCard.tsx:345-450`)، قائمة Move-to كبديل عن السحب (`:427-449`)، Drawer تفاصيل مع تايم لاين للسجل (`ReceptionDetailsDrawer.tsx:149-372`).
- **الحالات**: Skeletons أثناء التحميل، EmptyState لكل عمود، وشاشة خطأ كاملة عند فشل الاستعلام (`ReceptionBoard.tsx:225-251`).
- **التحديث الحيّ**: WebSocket (invalidation) + polling احتياطي، و`LiveUpdatedBadge` يعرض وقت آخر تحديث (`ReceptionHeader.tsx:33`).
- **الاختبارات**: وحدات للـwait/normalize/columns (`receptionBoard.test.ts:1-111`)، والافتراضي (`receptionBoardColumn.test.tsx:53-91`)، واختبارات backend للتجميع والسجل (`test_frontdesk_wave_fixes.py:315-458`).

**التقييم العام:** البنية نظيفة ومقسمة جيدًا، والعقد الخلفي محكم، لكن **دورة العمل نفسها بها ممرات مسدودة** (انظر REC-01/06) وطابور walk-in معزول تمامًا عن الواجهة (REC-05).

---

## 4. UI/UX Findings

**قوة**
- RTL عبر خصائص منطقية (`ms/me/start/end`) و`dir` من i18n (`router.tsx:271`)، مع `dir="ltr"` موضعي لأرقام الهاتف والتاريخ (`AppointmentCard.tsx:137-145`، `ReceptionToolbar.tsx:87`).
- تلوين مرحلي سطحي `*-bg`/`*-content` بدل تعبئة صلبة، مع تعليق يشرح سبب ذلك لأجل التباين (`constants.ts:35-40`)؛ التباين الفعلي يحتاج قياسًا → **[Needs Testing]**.
- حالات loading/empty/error موجودة (`BoardColumn.tsx:139-176`، `ReceptionBoard.tsx:225-251`).
- أهداف لمس 44px (`h-11`) لأزرار البطاقة والشريط (`AppointmentCard.tsx:356-385`، `ReceptionToolbar.tsx:69`).
- responsive: تبويبات مراحل تحت `lg` وعمود واحد مرئي (`ReceptionKanbanBoard.tsx:107-140,153-160`).

**ضعف**
- **شاشة الخطأ تطمس اللوحة بالكامل** رغم أن React Query يحتفظ ببيانات قديمة صالحة (`ReceptionBoard.tsx:225-251` مقابل `useReceptionBoardData.ts:79-80`) → REC-08.
- **أزرار تنتهي بالفشل**: review→cashier، undo بعد الإكمال، إلغاء من in_progress/كاشير، وأزرار barber غير المصرح بها → REC-01/02/04.
- **الرسائل مضللة**: نجاح تغيير الحالة يظهر بنص «تحديث البيانات» (`ReceptionBoard.tsx:136,147`؛ المفتاح `board.refresh` = «تحديث البيانات» في `i18n/locales/ar/reception.json:9`).
- **الحالات الفارغة واحدة لكل الأعمدة** بنفس النص (`BoardColumn.tsx:145-150`) ولا تقترح إجراءً سياقيًا.
- **بطاقات بارتفاع ثابت 380px** حتى في عمود بعرض ربع الشاشة؛ تخطيط «wide triage» الموصوف لعمود الانتظار يُعرض فعليًا في عمود ضيق (`AppointmentCard.tsx:224`، `ReceptionKanbanBoard.tsx:150-153`) → هدر مساحة وتمرير مبكر.
- **حركة لا تحترم `prefers-reduced-motion`** (`AppointmentCard.tsx:198-227`، `DonePanel.tsx:23-29`)، والبطاقة تستبدل دور dnd-kit `button` بـ`role="group"` (`AppointmentCard.tsx:200-204`)، وتبويبات المراحل بلا `aria-controls`/`tabpanel`/roving tabindex (`ReceptionKanbanBoard.tsx:107-140`) → REC-15.
- **عدادات غير متسقة عند الفلترة**: رؤوس الأعمدة وKPIs من مصادر مختلفة (عميل مقابل سيرفر) (`ReceptionBoard.tsx:106-118`، `BoardColumn.tsx:119-126`) → REC-22.
- ارتفاع اللوحة `lg:h-[calc(100dvh-26rem)]` هشّ على الشاشات القصيرة (`ReceptionKanbanBoard.tsx:104`) → **[Needs Testing]**.
- اختصارات `ShortcutsHelp` تقول «Tab لنقل البطاقة» بينما dnd-kit يعتمد Space للرفع والأسهم للتحريك (`ShortcutsHelp.tsx:98-106` مقابل `ReceptionKanbanBoard.tsx:66-72`).

**إمكانية الوصول (WCAG 2.2 AA):** البنية جيدة (أدوار، labels، أهداف لمس)، والفجوات هي motion، ودلالات tabs/drag، والتباين غير المقاس. الحكم النهائي **[Needs Testing]** عبر axe + كيبورد-فقط.

---

## 5. Frontend Findings

- **بنية جيدة**: فصل feature-based (`features/reception/index.ts`)، صفحة تجميعية، hooks مستقلة للبيانات/الحالة/النموذج (`ReceptionBoard.tsx:42-48`)، و`memo` للبطاقات (`AppointmentCard.tsx:456-459`).
- **الأنواع**: العقد الأساسي مكتوب (`types.ts:1-125`) ويعكس `schemas/reception.py` + `AppointmentRead`، لكن مكوّنات كاملة ما زالت `any`: `ReceptionActionDialogs` (`:12-21`)، `FastClientDialog` (`:35-55`)، `DonePanel` (`:10-18`)، `DoneCard` (`:5`) → REC-21.
- **عواقب `any`**: أخطاء Prop مثل `assigningAppt.id` لا يمسكها TypeScript (`ReceptionActionDialogs.tsx:47`).
- **Race conditions / lost updates**: لا `version` ولا تحديث تفاؤلي ولا تعطيل أثناء `isPending` (`useAppointments.ts:299-339`، `ReceptionBoard.tsx:127-158`) → REC-03.
- **Socket مزدوج**: الـhook يضيف listener عامًا لنفس أحداث appointment_* التي يعالجها `SocketContext` عالميًا (`useReceptionBoardData.ts:34-50` مقابل `SocketContext.tsx:35-44` و`queryKeys.ts:16-26`)؛ invalidation مكرر بلا ضرر وظيفي.
- **أحداث الطابور غير مغطاة**: لا `walkin_updated` في الخريطة (`queryKeys.ts:16-56`) → REC-07.
- **Polling/WebSocket**: كلاهما موجود؛ النمط سليم (staleTime 15s، refetchInterval 60/15) (`useReceptionBoardData.ts:25-32`).
- **الأداء**: المؤشر `now` يتحدث كل 30 ثانية ويمر إلى كل بطاقة → إعادة رسم كل البطاقات كل 30 ثانية رغم memo (`useReceptionBoard.ts:16-21`، `BoardColumn.tsx:63-76`)؛ الافتراضي يبدأ فقط فوق 100 بطاقة (`constants.ts:22`). لا يوجد قياس → **[Needs Testing]**.
- **i18n**: فلتر التصنيف في dialog العميل السريع يخزن **النص المترجم** `t("fast_client.category_all")` في state (`useFastClientForm.ts:51-53,91-98`)؛ تغيير اللغة أثناء فتح الـdialog يجعل المقارنة تفشل → REC-14.
- **تكرار**: خريطة المراحل موجودة في `constants.ts:41-118` وأيضًا في `reception_board.py:32-42` (بدون مصدر مشترك بين اللغتين) → REC-20.

---

## 6. Backend Findings

**قوة**
- Endpoint تجميعي واحد مع `response_model` صارم (`reception_board.py:108`، `schemas/reception.py:48-53`).
- Eager loading مقصود وموثّق: خدمات joined، عميل/حلاق selectin، دون invoices (`reception_board.py:64-74`)، والمسلسل يقرأ العلاقات بدل استعلامات N+1 (`serialization.py:41-81`).
- تقييد الحلاق مطبّق على اللوحة (`reception_board.py:117-140`) وعلى تغيير الحالة (`appointments.py:1669-1671`) وعلى السجل (`:1761-1763`).
- سلامة الفتحة الزمنية: قفل صف الحلاق + فحص الساعات + تداخل الفترات + 409 عربي منظم (`appointments.py:545-599`)، مدعومًا بفهرس unique جزئي (`models/appointment.py:76-83`).
- سجل الحالة والأختام (`checked_in_at`/`started_at`) يُكتبون في نفس معاملة تغيير الحالة (`appointment_status_history.py:17-49`، `appointments.py:1722-1734`).
- النشر الحيّ للأحداث بعد الالتزام مع منع فشل البث من إفشال الكتابة (`appointments.py:250-266`، `walk_in_queue.py:45-66`).

**ضعف**
- **جدول الانتقالات يعارض دلالات اللوحة**: `completed` تُعامَل كحالة منتهية فلا يمكن الانتقال منها إلى `ready_for_payment` (`appointments.py:190,196-211`؛ `services/appointments/status.py:69,75-90`)، بينما اللوحة تعرض هذا الانتقال (`AppointmentCard.tsx:401-408`) وتوثيق السجل يفترضه (`appointment_status_history.py:3-5`) → REC-01.
- **Version اختياري فعليًا**: الواجهة لا ترسله، والـendpoint يتجاوز القفل عند `None` (`appointments.py:367-387`، `schemas/appointment.py:76-80`) → REC-03.
- **بوابة أدوار أوسع من اسمها**: `require_cashier_manager_owner` هو alias لبوابة القراءة التي تشمل accountant (`deps.py:53-55`)، وتُستخدم في كتابات تشغيلية (`appointments.py:1216,1800`، `walk_in_queue.py:257,346,366,386`، `waitlist.py:126-131,181-190,207-212,227-233`) → REC-11.
- **page-level authorization غير مطبّق**: `ensure_page_access` موجود ومستخدم في صفحات أخرى (`deps.py:77-93`، `activity_logs.py:34`) لكن ليس في مسارات الاستقبال → REC-12.
- **لا rate limiting** على مسارات اللوحة رغم توفر البنية (`app/core/rate_limit.py:72`، مثال استخدام `cashbox.py:487`) → REC-13.
- **ازدواج منطق الانتقالات** في `appointments.py:136-247` و`services/appointments/status.py:14-126` (نسختان متطابقتان تقريبًا) → REC-20.
- **`_next_ticket_no` يمسح كل أرقام التذاكر** قبل كل إنشاء (`walk_in_queue.py:187-193`) → كلفة تنمو خطيًا مع عدد التذاكر التاريخية.
- **طابور walk-in لا يملك أي مستهلك في الواجهة** رغم وجود 6 عمليات خلفية (`walk_in_queue.py:320-400`) → REC-05.

---

## 7. Database Findings

| الجانب | الدليل | التقييم |
|---|---|---|
| فهارس المواعيد المركبة | `ix_appointments_barber_date`، `ix_appointments_barber_date_status`، `ix_appointments_date_status_barber`، `ix_appointments_customer_date` (`models/appointment.py:24-74`) | جيد: استعلام اللوحة يبدأ بـ`appointment_date` (`reception_board.py:145`) فيخدمه الفهرس الثالث؛ وتقييد الحلاق يخدمه الأول. |
| منع الحجز المزدوج لنفس البداية | partial unique `uq_appointments_barber_slot` على `(barber_id, date, time)` مع استبعاد المحرَّرة (`models/appointment.py:76-83`) | جيد. |
| التداخل الزمني | غير قابل للتعبير كـconstraint (موثّق في `models/appointment.py:38-41`)؛ يُغطى بالقفل + فحص التداخل في التطبيق (`appointments.py:556-599`) | مقبول مع تحذير: أي كاتب لا يستخدم `_ensure_available_slot` يمكن أن ينتج تداخلًا. |
| قيود الحالة والـsource | `ck_appointments_status` (`models/appointment.py:48-53`)، `ck_appointments_booking_source` (`:57-60`) | جيد. |
| سجل الحالات | FK `ondelete=CASCADE` + فهرس مركب `(appointment_id, created_at)` (`models/appointment_status_history.py:20-34`) | جيد؛ يوجد فهرس زائد على `appointment_id` منفردًا (`:29-34`). |
| طابور walk-in | `ix_walk_in_status`، `ix_walk_in_status_arrived` (`models/walk_in_queue.py:20-25`) | جيد لاستعلام اللوحة (status + arrived range). |
| عدّادات التذاكر | `walk_in_counters(counter_date)` بـ upsert ذري (`walk_in_queue.py:179-250`) | سليم منطقيًا؛ المسح الكامل لأرقام التذاكر قبل كل upsert هو نقطة كلفة. |
| تجميع العدادات | 100% في Python داخل حلقة اللوحة (`reception_board.py:152-198`) | مقبول لحجم صالون واحد؛ لا يوجد materialized counts. |
| سلامة بيانات | `barber_id` غير قابل للـNULL (`models/appointment.py:93`)، والدورة السريعة تتحقق من الخدمات قبل حساب الإجماليات (`appointments.py:1383-1396`) | جيد. |

---

## 8. Security Findings

| الخطر (OWASP/API) | الأصل المتأثر | سيناريو الضرر | الدليل | الشدة | إصلاح دفاعي |
|---|---|---|---|---|---|
| API5 Function-level authz | عمليات fast-walkin/assign/queue | محاسب أو دور غير تشغيلي يعدّل/ينشئ بيانات تشغيلية | `deps.py:53-55` + `appointments.py:1216,1800` + `walk_in_queue.py:257` | Medium | استخدام `require_cashier_manager_owner_write` (`deps.py:54`) للكتابة |
| API5/A01 page revocation | كل مسارات `/reception-board` و`/appointments/{id}/status` | مستخدم أُزيلت عنه صفحة الاستقبال يستطيع استدعاء الـAPI مباشرة | `deps.py:77-93` موجود، غير مستخدم في `reception_board.py`/`appointments.py` | Medium | `ensure_page_access(current_user, "/reception-board")` في الـdependencies |
| API4 Resource consumption | PATCH status / fast-walkin / queue writes | إغراق متعمد أو أخطاء عميل تولّد كتابات وسجلات متكررة | لا `Depends(rate_limit(...))` في هذه المسارات؛ البنية في `app/core/rate_limit.py:72` | Medium | rate limits لكل مستخدم/IP على الكتابات |
| API6 Business-flow abuse | حالة الموعد | تجاوز المراحل بالسحب/القائمة + عدم إرسال version → كتابة فوق تعديل زميل | `ReceptionBoard.tsx:160-170`، `useAppointments.ts:299-317`، `appointments.py:367-387` | High | إرسال `version` + عرض 409 + allowed transitions من السيرفر |
| A04 Insecure design | طابور walk-in | عملاء في الطابور بلا أي إمكانية نداء/إسناد/تحويل من الواجهة → العملية تعتمد على API يدوي | `ReceptionBoard.tsx:271-297`؛ لا استدعاء frontend لـ`/walk-in-queue` | High | توحيد النموذج أو إضافة إجراءات الطابور |
| A01 Broken access control | أزرار UI | BARBER يرى/يضغط New Client وReassign فيحصل على 403 | `route-registry.tsx:372`، `ReceptionHeader.tsx:47-52`، `AppointmentCard.tsx:419-426` مقابل `appointments.py:1216,1800` | High | إخفاء/تعطيل حسب الدور أو توسيع البوابة بقرار مالك |
| A05 Misconfiguration | رسائل الخطأ | رسالة عامة تخفي السبب الحقيقي (403/409) فيظن الموظف أن النظام عطل | `ReceptionBoard.tsx:150-155`، `:180-182`، `:194-196` | Low | عرض `detail` المنظم وخريطة أخطاء |
| IDOR / BOLA | مواعيد وسجل حالات | حلاق يقرأ/يعدّل مواعيد غيره | تم الفحص: التقييد موجود (`reception_board.py:117-140`، `appointments.py:1669-1671,1761-1763`) | – (لا ثغرة) | الحفاظ على النمط عند أي endpoint جديد |

**Secrets:** لم تُفتح ملفات `.env` ولم يُطبع أي سر. الصفحة والمسارات المفحوصة لا تحتوي أسرارًا مضمّنة.

---

## 9. ERP Logic Findings

### طابور الانتظار وwalk-in
- يوجد **نموذجان متوازيان**: `walk_in_queue` (تذاكر T-NNN مع نداء/إسناد/بدء/تحويل/إلغاء) و«fast walk-in» الذي ينشئ `appointment` بحالة waiting مباشرة (`appointments.py:1215-1408`، `useFastClientForm.ts:146-157`). زر «عميل سريع» في اللوحة يستخدم الثاني فقط، والطابور المعروض من الأول ولا تُنشئه أي واجهة (`ReceptionBoard.tsx:271-297`) → **REC-05**.
- التذكرة الوحيدة المتاحة في الواجهة عرضٌ نصي بلا `estimated_wait_minutes` ولا إجراءات، رغم أن الـAPI يعيد كل شيء (`walk_in_queue.py:69-91`).

### إسناد الحلاق
- إعادة الإسناد لا تتحقق من أن الموظف مقدم خدمة: `_ensure_existing_barber` يتحقق من الوجود فقط (`appointments.py:615-621,1803`)، بينما fast-walkin يتحقق من `job_title` (`:1344-1352`). وواجهة الاختيار تعرض كل الموظفين النشطين (`employees.py:635-648`، `useAppointments.ts:490-504`) → **REC-10**.
- إعادة الإسناد تحترم تعارض الفتحة للمواعيد غير المحرَّرة/المنتهية (`appointments.py:1807-1821`) — قوة.

### تعارض المواعيد
- الحماية جيدة على مسارات الكتابة التي تستدعي `_ensure_available_slot`: قفل صف + ساعات عمل + تداخل + 409 + فهرس unique جزئي (`appointments.py:545-599`، `models/appointment.py:76-83`).
- لكن التغييرات من اللوحة (`status` فقط) لا تعيد فحص الفتحة إلا عند إحياء موعد محرَّر (`appointments.py:1682-1698`)، وهذا منطقي لأنها لا تغيّر الوقت.

### حالات الحجز ودورة اللوحة
- دورة اللوحة المفترضة (سجل الحالات): waiting → in_progress → completed → ready_for_payment → done (`appointment_status_history.py:3-5`).
- جدول الانتقالات يمنع completed → ready_for_payment ويمنع أي خروج من عائلة done إلا داخلها (`appointments.py:196-211`) → **المراجعة المالية طريق مسدود**؛ لا سحب ولا زر ولا Drawer (REC-01)، والـundo بعد الإكمال يفشل (REC-02).
- عمود الكاشير بلا أي إجراء لإتمام الدفع أو إصدار فاتورة أو الانتقال إلى POS (`AppointmentCard.tsx:410-417`، `ReceptionDetailsDrawer.tsx:74-85`) → **REC-06**.
- «Move to» يعرض أهدافًا قد ترفضها الخلفية (مثل review→cashier) دون تعطيلها (`AppointmentCard.tsx:439-449`).

### الأثر التشغيلي
- موظف الاستقبال يرى أزرارًا لا تعمل، فيفقد الثقة ويحوّل العمل إلى POS/شاشات أخرى؛ وتتكدس المواعيد في review/cashier بلا مسار واضح → تأخر الدورة وإرباك في العدّادات.

---

## 10. Redesign Level

**Level 2 — UX Redesign** (وليس Visual Refresh وليس Full Enterprise Redesign).

**السبب:** النظام البصري والبنية المكوّنية ناضجة (tokens، RTL، Skeletons، EmptyStates، virtualization، DnD، Drawer). المشكلة ليست الشكل بل **دورة العمل والمعلومات**: إجراءات مسدودة، طابور بلا تحكم، مراحل بلا مخرج، وعدم اتساق العدادات. إعادة تصميم التدفق والمعلومات مع الحفاظ على الهوية البصرية هي الأنسب؛ إعادة الهيكلة المؤسسية الكاملة ستكلّف أكثر دون عائد مبرر في هذه الصفحة.

---

## 11. Design A | Enterprise Professional و Design B | Modern Premium 2026

### Design A | Enterprise Professional

**وصف:** كونسول تشغيل كثيف لموظف استقبال محترف: كل شيء قابل للتنفيذ في مكانه، الطابور جدول إجراءات، والمراحل أعمدة بمؤشرات SLA، والتفاصيل في درج جانبي دون مغادرة السياق.

**Wireframe نصي**
```text
┌────────────────────────────────────────────────────────────────────────────┐
│ لوحة الاستقبال        [◀ اليوم ▶]   ● متصل   ↻ تحديث   [+ عميل سريع]       │
├────────────────────────────────────────────────────────────────────────────┤
│ [إجمالي 24] [انتظار 8·14د] [خدمة 5·22د] [مراجعة 3] [كاشير 2] [منجز 6·840ج] │
├────────────────────────────────────────────────────────────────────────────┤
│ بحث…            الحلاق ▾           [الطابور] [المنجز] [كثافة: مريحة|مضغوطة] │
├────────────────────────────────────────────────────────────────────────────┤
│ طابور الدخول المباشر (3)                                                    │
│ T-012 · أحمد · حلاقة · مطلوب سامي · 12د · بانتظار  [نداء][إسناد][بدء][تحويل][إلغاء] │
│ T-013 · منى  · صبغة  · أي حلاق    ·  5د · تم النداء [إسناد][بدء][إلغاء]        │
├───────────────┬───────────────┬───────────────┬───────────────┬─────────────┤
│ الانتظار (8)  │ قيد الخدمة (5)│ المراجعة (3)  │ الكاشير (2)   │ التفاصيل    │
│ متوسط 14د ⚠2  │ متوسط 22د     │ متوسط 8د      │ متوسط 5د      │ (Drawer)    │
│ ┌───────────┐ │ ┌───────────┐ │ ┌───────────┐ │ ┌───────────┐ │ منى عبدالله │
│ │10:30 أحمد │ │ │10:00 منى  │ │ │09:45 عمر  │ │ │09:30 ليلى  │ │ سامي        │
│ │0100…      │ │ │سامي       │ │ │120ج       │ │ │80ج        │ │ حلاقة+تنظيف │
│ │حلاقة+تنظيف│ │ │25د ⏱     │ │ │[→ كاشير]  │ │ │[فتح POS]  │ │ 09:00 ▸     │
│ │18د ⚠      │ │ │[إنهاء]    │ │ │[إلغاء]    │ │ │[فاتورة]   │ │ 09:12 ▸     │
│ │[بدء][⋯]   │ │ │[إعادة][⋯] │ │ │           │ │ │           │ │ [سجل كامل] │
│ └───────────┘ │ └───────────┘ │ └───────────┘ │ └───────────┘ │             │
│ …             │ …             │ …             │ …             │             │
└───────────────┴───────────────┴───────────────┴───────────────┴─────────────┘
آخر تحديث 10:42 · تحديث تلقائي 60ث · 2 تنبيهات انتظار >20د
```

**حالات**
- **Loading:** Skeletons داخل كل عمود مع placeholder للعدادات وSLA.
- **Empty:** لكل عمود CTA سياقي: «لا عملاء في الانتظار — [+ عميل سريع]»، و«لا تذاكر في الطابور».
- **Error:** Banner فوق اللوحة القديمة + [إعادة المحاولة]، والبطاقات تبقى قابلة للعمل.
- **Form (عميل سريع):** هاتف → بحث تلقائي → اسم → خدمات → حلاق/تلقائي → وقت → ملاحظات → ملخص → حفظ مع أخطاء حقلية.
- **Table (الطابور):** أعمدة: تذكرة، عميل، خدمة، حلاق مطلوب/مُسند، انتظار، حالة، إجراءات.

**مزايا تشغيلية:** إجراءات كاملة في السياق، طابور مُدار، مؤشرات SLA، سجل تدقيق ظاهر، كثافة عالية، keyboard-first.

### Design B | Modern Premium 2026

**وصف:** تجربة تركيز (Focus Mode) أنيقة: مرحلة واحدة نشطة في المرة، شريط مسار أفقي، بطاقة «التالي» بارزة، وشريط «الآن في الصالون»، مع خطة اليوم والحلاقين المتاحين في مساحة جانبية.

**Wireframe نصي**
```text
┌────────────────────────────────────────────────────────────────────────────┐
│ لوحة الاستقبال          ● مباشر        [اليوم ▾]        [+ عميل]           │
│   [انتظار 8] ── [خدمة 5] ── [مراجعة 3] ── [كاشير 2] ── [منجز 6]            │
├────────────────────────────────────────────────────────────────────────────┤
│ الآن في الصالون:  T-012 أحمد  ·  T-013 منى        [نداء التالي] [كل الطابور] │
├────────────────────────────────────────────────────────────────────────────┤
│  تركيز: قيد الخدمة (5)                                  [عرض الكل | فردي]   │
│  ╭────────────────────────────────────╮   ╭───────────────────────────────╮ │
│  │ منى عبدالله · 0100…               │   │ اليوم                         │ │
│  │ سامي · حلاقة + تنظيف               │   │ 09:00  ▇▇▇                    │ │
│  │ بدأت 10:05 · 25د ⏱ · 120ج          │   │ 10:00  ▇▇▇▇▇                  │ │
│  │ [تمّت الخدمة]  [تفاصيل]  [⋯]        │   │ 11:00  ▇▇                     │ │
│  ╰────────────────────────────────────╯   │ الحلاقون المتاحون: 4/6        │ │
│  ╭────────────────────────────────────╮   ╰───────────────────────────────╯ │
│  │ عمر خالد · …                       │                                     │
│  ╰────────────────────────────────────╯                                     │
├────────────────────────────────────────────────────────────────────────────┤
│ Action Dock: [بدء] [إعادة إسناد] [إلغاء] [فتح POS] [فتح التفاصيل]          │
└────────────────────────────────────────────────────────────────────────────┘
```

**حالات**
- **Loading:** Hero skeleton للبطاقة النشطة + نبض خفيف للمسار.
- **Empty:** «كل شيء هادئ» مع ملخص اليوم وCTA إنشاء موعد.
- **Error:** Toast + شريط «بيانات قديمة منذ دقيقة» والاحتفاظ بالبطاقات.
- **Form:** Sheet من اليمين بخطوات 1-2-3 (عميل → خدمات → إسناد/وقت) مع ملخص لاصق.
- **Table:** تظهر فقط عند فتح «كل الطابور» كـSheet بقائمة قابلة للسحب للتحويل.

**مزايا تشغيلية:** تركيز بصري، أقل حمل إدراكي، مناسب للتابلت/الموظف الذي يخدم عميلًا واحدًا في المرة، وأسهل للعرض على العميل نفسه.

### مقارنة A/B

| المعيار | A | B |
|---|---|---|
| الوضوح | عالٍ: كل المراحل والإجراءات معًا | عالٍ للمرحلة الواحدة، أقل للإلمام الكلي |
| خطوات المهمة | 1-2 نقرات في السياق | 2-3 (اختيار بطاقة → dock → تأكيد) |
| كثافة البيانات | عالية جدًا | منخفضة/متوسطة |
| الأداء المتوقع (تقدير) | جيد مع virtualization؛ DOM أكبر | أفضل: DOM أقل أصلًا |
| قابلية التطوير | عالية: مكوّنات جداول/أعمدة معيارية | متوسطة: تخصيصات بصرية أكثر |
| تكلفة التنفيذ النسبية | متوسطة | متوسطة-عالية (حركة وتفاعل مخصص) |

**التوصية:** **A** كقاعدة لسطح الاستقبال عالي الحجم، مع استعارة تركيز B للشاشات `<lg` فقط. السبب: الاستقبال يحتاج مسحًا لحظيًا لكل المراحل وإدارة طابور، وA يقدّم ذلك بأقل خطوات وأعلى كثافة.

---

## 12. Features Proposal

| # | الميزة | الفائدة | التبعية |
|---|---|---|---|
| F1 | `allowed_actions` من السيرفر لكل موعد | لا أزرار تفشل؛ مصدر واحد لجدول الانتقالات + الصلاحيات | تعديل `AppointmentRead` أو endpoint اللوحة + جدول الانتقالات |
| F2 | إدارة طابور walk-in من اللوحة (نداء/إسناد/بدء/تحويل/إلغاء) | تشغيل الطابور فعليًا وإغلاق فجوة REC-05 | مسارات `walk_in_queue.py` موجودة؛ تحتاج واجهة + اختبارات |
| F3 | توحيد مسار walk-in (تذكرة → موعد/جلسة) | مصدر واحد للحقيقة بدل نموذجين | قرار منتج + migrations |
| F4 | عمود كاشير بفعل: [إصدار فاتورة] / [فتح POS بالحجز] | إغلاق دورة الدفع من اللوحة | `/appointments/{id}/issue-invoice` موجود |
| F5 | تحديث تفاؤلي + `version` + معالجة 409 | منع الكتابة فوق تعديلات زميل وإظهار تعارض واضح | `useAppointments.ts` + backend يدعم version |
| F6 | SLA timers وتنبيهات انتظار (>10/20 دقيقة) مع صوت اختياري | تقليل وقت الانتظار |
| F7 | Barber availability strip + اقتراح الحلاق الأنسب | توزيع حمل أفضل |
| F8 | إجراءات جماعية (نقل، إلغاء، طباعة تذاكر) | سرعة في الذروة |
| F9 | Command palette + اختصارات حقيقية موثّقة | كفاءة موظف الاستقبال |
| F10 | Undo موثوق (يعيد فقط ما يسمح به السيرفر) | تراجع آمن بلا فشل صامت |
| F11 | إشعار العميل WhatsApp/SMS من البطاقة | تقليل غياب العملاء |
| F12 | حفظ فلاتر العرض (كثافة، عمود، حلاق) في URL/localStorage | استمرارية السياق بين الورديات |

---

## 13. Before / After

| المحور | قبل (الحالي) | بعد (المتوقع) |
|---|---|---|
| نقل موعد من المراجعة إلى الكاشير | زر/سحب يفشل دائمًا 409 | انتقال مسموح مسجّل في السجل، أو الزر غير معروض أصلًا |
| التراجع عن تغيير | Toast undo يفشل بعد الإكمال | Undo يظهر فقط إذا كان معكوسه مسموحًا، وإلا إرشاد بديل |
| الطابور | عرض نصي بلا إجراءات | جدول إجراءات كامل أو إزالة الادعاء وربط النموذجين |
| أزرار الأدوار | BARBER يرى أزرار 403 | الأزرار تتبع الصلاحية الحقيقية |
| تعارض التعديلات | آخر كاتب يفوز بصمت | كشف 409 وإعادة تحميل موجّهة |
| خطأ الشبكة | شاشة خطأ تطمس اللوحة | Banner مع الاحتفاظ بالبيانات القديمة |
| حالة الكاشير | نقطة نهاية مسدودة | [فاتورة]/[POS] ومغادرة واضحة |
| العدادات | KPI من السيرفر والعمود من الفلتر | مصدر واحد أو تمييز واضح «إجمالي» مقابل «معروض» |
| إتاحة الحركة | animation دائم | احترام reduced-motion ووصف drag واضح |

*(لا توجد قياسات مُختلقة؛ هذه فروق سلوكية قابلة للتحقق، والقياس الكمي يتم بعد التنفيذ.)*

---

## 14. Scores /10

| المحور | الدرجة | أساس التقييم |
|---|---|---|
| UI | 7.5 | نظام تصميم ناضج، RTL منطقي، Skeletons/EmptyStates، responsiveness؛ خصم لارتفاع البطاقات الثابت، وعدم احترام reduced-motion، وتباين غير مقاس [Needs Testing]. |
| UX | 5.5 | نموذج مراحل واضح وإجراءات سريعة؛ لكن أزرارًا مسدودة، خطأ يطمس اللوحة، طابور بلا تحكم، وكاشير بلا مخرج. |
| Frontend | 7.0 | فصل feature ممتاز، أنواع للعقد، memo وvirtualization؛ خصم لـ`any` في مكوّنات، وتكرار socket، وغياب version/optimistic. |
| Backend | 6.0 | endpoint تجميعي بعقد صارم وeager loading وتقييد حلاق وسلامة فتحة؛ خصم لتعارض جدول الانتقالات مع اللوحة، وبوابة أدوار واسعة، وغياب rate limit/page-access. |
| Database | 8.0 | فهارس مركبة مناسبة، partial unique، قيود حالة، فهرس سجل حالات؛ خصم لفهرس مكرر وعدم إمكانية قيد التداخل الزمني (موثّق). |
| Security | 6.5 | تقييد object-level سليم وORM آمن؛ خصم لكتابات محاسب، وغياب فرض صلاحية الصفحة/rate limits، واحتمال lost update. (Pen test وقت تشغيل N/A.) |
| Performance | 7.0 | طلب تجميعي واحد، eager batched، virtualization، polling مدروس؛ خصم لإعادة تحميل كامل كل 60ث، تجميع في Python، مسح أرقام التذاكر، وإعادة رسم كل البطاقات كل 30ث (تقديرات ساكنة). |
| Maintainability | 6.5 | تقسيم واضح وتعليقات جيدة وi18n؛ خصم لتكرار جدول الانتقالات وخريطة الأعمدة، و`any` props، و`calc` سحري. |
| ERP Logic | 5.0 | حماية تعارض قوية وسجل حالات؛ لكن المراجعة طريق مسدود، والكاشير نهاية مسدودة، ونموذجا walk-in متوازيان، والإسناد يقبل غير مقدمي الخدمة. |

**الإجمالي (متوسط بسيط): 6.6/10.**

---

## 15. Prioritized Findings

| ID | العنوان | التصنيف | الشدة | الدليل |
|---|---|---|---|---|
| REC-01 | المراجعة المالية طريق مسدود: completed → ready_for_payment مرفوض | ERP Logic / Backend | Critical | Verified |
| REC-02 | Undo بعد الإكمال يفشل | UX / ERP Logic | High | Verified |
| REC-03 | Optimistic locking غير مستخدم: الواجهة لا ترسل version | Frontend / Backend | High | Verified |
| REC-04 | الواجهة تعرض إجراءات تحظرها الأدوار/الانتقالات | UX / Permissions | High | Verified |
| REC-05 | نظاما walk-in متوازيان والطابور للعرض فقط | ERP Logic | High | Verified |
| REC-06 | عمود الكاشير بلا إجراء إتمام دفع/فاتورة/POS | ERP Logic / UX | High | Verified |
| REC-07 | حدث walkin_updated لا يحدّث اللوحة | Frontend / Realtime | Medium | Verified |
| REC-08 | خطأ استعلام يطمس اللوحة رغم وجود بيانات قديمة | UX / Frontend | Medium | Verified |
| REC-09 | Regex الهاتف في العميل السريع أضيق من الخلفية والبيانات | Frontend / Validation | Medium | Verified |
| REC-10 | قوائم الحلاقين تشمل كل الموظفين وإعادة الإسناد لا تتحقق من المهنة | Backend / Data Integrity | Medium | Verified |
| REC-11 | المحاسب يكتب عمليات تشغيلية عبر alias بوابة القراءة | Security / Permissions | Medium | Verified |
| REC-12 | صلاحية الصفحة (per-user) غير مفروضة على الـAPI | Security / Authz | Medium | Verified |
| REC-13 | لا rate limiting على كتابات اللوحة | Security | Medium | Verified |
| REC-14 | فلتر تصنيف الخدمات ينكسر عند تغيير اللغة | Frontend / i18n | Medium | Likely |
| REC-15 | فجوات a11y: reduced-motion، دور البطاقة، دلالات tabs، توثيق اختصارات | Accessibility | Medium | Verified / Needs Testing |
| REC-16 | فجوات اختبارات لمسارات اللوحة الأساسية | Testing | Medium | Verified |
| REC-17 | fast-walkin يُسجَّل كـshop وبلا سجل إنشاء | ERP Logic / Audit | Medium | Verified |
| REC-18 | رسالة نجاح مضللة («تحديث البيانات») | UX / Copy | Low | Verified |
| REC-19 | «اليوم» من توقيت المتصفح بينما الخلفية بساعة الصالون | Frontend / Backend | Low | Likely |
| REC-20 | تكرار جدول الانتقالات وخريطة الأعمدة FE/BE | Maintainability | Low | Verified |
| REC-21 | `any` props في مكوّنات + غياب حارس ضد الإرسال المزدوج | Frontend | Low | Verified |
| REC-22 | اختلاف عدادات KPI/الأعمدة وتقديرية Done عند الفلترة | UI / Frontend | Low | Verified |

### سجل المشكلات

#### REC-01
- **الصفحة:** /reception-board
- **التصنيف:** ERP Logic / Backend
- **الشدة:** Critical
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/features/reception/components/AppointmentCard.tsx:401-408`؛ `frontend/src/features/reception/components/ReceptionDetailsDrawer.tsx:82-83`؛ `frontend/src/features/reception/constants.ts:80-98`؛ `backend/app/api/v1/endpoints/appointments.py:190,196-211,1679`؛ `backend/app/services/appointments/status.py:69,75-90`؛ `backend/app/models/appointment_status_history.py:3-5`
- **السبب الجذري:** `_DONE_STATUSES` يعامل `completed` كحالة نهائية، و`_allowed_status_transitions("completed")` يعيد عائلة done فقط، بينما عمود review يعرض الانتقال إلى `ready_for_payment`، وسجل الحالات يوثّق هذا الانتقال كجزء من الدورة.
- **أثر الأعمال:** كل موعد يصل «المراجعة المالية» لا يمكن تحريكه بأي وسيلة من اللوحة (زر، سحب، قائمة، Drawer)؛ يتكدس العمل ويُضطر الموظف لمغادرة اللوحة.
- **الحل:** إمّا (أ) السماح `completed → ready_for_payment` في جدول الانتقالات المشترك (مع اختبار)، أو (ب) إزالة الإجراء وربط المراجعة بإصدار الفاتورة، أو (ج) إرجاع `allowed_actions` من السيرفر وتعطيل غير المسموح. التوصية: (أ) + (ج) تدريجيًا.
- **الجهد النسبي:** S-M
- **الاعتماديات:** `booking_status.py`، `status.py`، `appointments.py`، اختبارات الانتقالات.
- **التحقق:** اختبار backend: من completed، PATCH ready_for_payment يعيد 200 ويكتب history؛ اختبار واجهة: الزر يظهر ويعمل ويُنقل للكاشير.

#### REC-02
- **الصفحة:** /reception-board
- **التصنيف:** UX / ERP Logic
- **الشدة:** High
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/pages/cashier/ReceptionBoard.tsx:127-158`؛ `backend/app/api/v1/endpoints/appointments.py:196-211`
- **السبب الجذري:** الـundo يرسل الحالة السابقة عبر نفس endpoint بلا التحقق من كونها مسموحة؛ بعد `in_progress → completed` يصبح `completed → in_progress` مرفوضًا.
- **أثر الأعمال:** Toast يعد بالتراجع ثم يفشل برسالة خطأ؛ الموظف يظن أن النظام غير حاسم، وقد يفقد تصحيحًا مهمًا.
- **الحل:** عدم إظهار Undo إلا بعد معرفة أن الانتقال العكسي مسموح (allowed_actions)، أو دعم «إعادة فتح» بصلاحية manager مع تأكيد.
- **الجهد النسبي:** S
- **الاعتماديات:** REC-01، REC-03.
- **التحقق:** اختبار: أكمل موعدًا ثم اضغط Undo → إما ينفذ بنجاح أو لا يظهر الزر أصلًا.

#### REC-03
- **الصفحة:** /reception-board
- **التصنيف:** Frontend / Backend
- **الشدة:** High
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/hooks/useAppointments.ts:299-317,322-339`؛ `frontend/src/pages/cashier/ReceptionBoard.tsx:127-183`؛ `backend/app/schemas/appointment.py:76-80,99-102`؛ `backend/app/api/v1/endpoints/appointments.py:367-387`؛ `backend/app/models/appointment.py:117-120`
- **السبب الجذري:** الـbackend يدعم optimistic locking اختياريًا، لكن الواجهة لا ترسل `version`؛ و`_ensure_appointment_version` يعود فورًا عند `None`، والتعليق في `appointments.py:382-386` يفترض خلاف ذلك.
- **أثر الأعمال:** موظفان يعدّلان نفس الموعد → آخر كتابة تمحو الأولى بصمت (مثل إعادة إسناد أو إلغاء).
- **الحل:** تمرير `version` من البطاقة في كل mutation، تعطيل الأزرار أثناء `isPending`، وعرض 409 مع إعادة تحميل.
- **الجهد النسبي:** M
- **الاعتماديات:** REC-01، `useAppointments.ts`.
- **التحقق:** اختبار عميلين بنفس النسخة: الثاني يحصل على 409 `APPOINTMENT_VERSION_CONFLICT`.

#### REC-04
- **الصفحة:** /reception-board
- **التصنيف:** UX / Permissions
- **الشدة:** High
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/app/route-registry.tsx:363-374`؛ `frontend/src/features/reception/components/ReceptionHeader.tsx:47-52`؛ `frontend/src/features/reception/components/AppointmentCard.tsx:379-387,419-426`؛ `frontend/src/features/reception/components/ReceptionDetailsDrawer.tsx:354-365`؛ `backend/app/api/deps.py:53-55`؛ `backend/app/api/v1/endpoints/appointments.py:1216,1800`؛ `backend/app/core/booking_status.py:73-79`
- **السبب الجذري:** الصفحة تعرض إجراءات بلا تمرير الدور/الصلاحية: BARBER مسموح للصفحة لكنه ممنوع من fast-walkin وassign-barber؛ إلغاء in_progress/ready_for_payment ممنوع على cashier/barber؛ وإلغاء completed مرفوض بجدول الانتقالات.
- **أثر الأعمال:** 403/409 متكرر أثناء الذروة، إرباك وفقدان ثقة.
- **الحل:** إخفاء/تعطيل حسب الدور والانتقال المسموح، أو تغيير المصفوفة بقرار مالك؛ عرض سبب منع واضح.
- **الجهد النسبي:** M
- **الاعتماديات:** REC-01، F1.
- **التحقق:** اختبار لكل دور: الأزرار المعروضة = ما يقبله الـAPI.

#### REC-05
- **الصفحة:** /reception-board
- **التصنيف:** ERP Logic
- **الشدة:** High
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/pages/cashier/ReceptionBoard.tsx:271-297`؛ `frontend/src/features/reception/hooks/useFastClientForm.ts:146-157`؛ `frontend/src/features/reception/api.ts:30-33`؛ `backend/app/api/v1/endpoints/walk_in_queue.py:253-280,320-400`؛ `backend/app/api/v1/endpoints/appointments.py:1215-1408`
- **السبب الجذري:** مساران مختلفان لنفس مفهوم walk-in: `walk_in_queue` (tickets) و`appointments` (fast walk-in)؛ الواجهة تنشئ الثاني وتعرض الأول فقط.
- **أثر الأعمال:** تذاكر الطابور بلا مصدر أو إدارة من الواجهة؛ العملاء المنتظرون قد لا يُخدمون، وأرقام الطابور لا تعكس العمل الفعلي.
- **الحل:** توحيد النموذج (تذكرة → موعد/جلسة) أو إضافة إجراءات الطابور كاملة إلى اللوحة وربط التذكرة بالموعد.
- **الجهد النسبي:** L
- **الاعتماديات:** قرار منتج، migrations إن تم التوحيد.
- **التحقق:** سيناريو end-to-end: إنشاء تذكرة → نداء → إسناد → بدء → تحويل → ظهورها كموعد/جلسة.

#### REC-06
- **الصفحة:** /reception-board
- **التصنيف:** ERP Logic / UX
- **الشدة:** High
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/features/reception/components/AppointmentCard.tsx:410-417`؛ `frontend/src/features/reception/components/ReceptionDetailsDrawer.tsx:74-85`؛ `backend/app/api/v1/endpoints/appointments.py:1917-1919`
- **السبب الجذري:** عمود الكاشير للعرض فقط (نقطة نابضة + نص «جارٍ التحصيل»)، ولا رابط لـPOS أو إصدار فاتورة، رغم وجود endpoint إصدار الفاتورة وسطح POS.
- **أثر الأعمال:** المواعيد تتكدس في الكاشير، والدورة لا تُغلق من اللوحة.
- **الحل:** زر [إصدار فاتورة] أو [فتح POS] مع `appointment_id`، وعرض حالة الدفع بعد العودة.
- **الجهد النسبي:** M
- **الاعتماديات:** REC-01، POS routing.
- **التحقق:** من ready_for_payment: إصدار فاتورة → done → اختفاء من الكاشير وظهور في Done.

#### REC-07
- **الصفحة:** /reception-board
- **التصنيف:** Frontend / Realtime
- **الشدة:** Medium
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/features/reception/hooks/useReceptionBoardData.ts:34-50`؛ `frontend/src/lib/queryKeys.ts:16-56`؛ `backend/app/api/v1/endpoints/walk_in_queue.py:45-66`
- **السبب الجذري:** الـhook يستمع لأحداث `appointment_*` فقط، وخريطة socket لا تعرف `walkin_updated`، والـpayload (ticket_no/status/action) لا يطابق أي keyword fallback.
- **أثر الأعمال:** تغييرات الطابور لا تظهر إلا بعد polling (حتى 60 ثانية).
- **الحل:** إضافة alias `walkin_updated → [["appointments"], ["reception"]]` أو إضافة listener صريح في hook اللوحة.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** اختبار unit لـ`keysForSocketEvent` + سيناريو يدوي: نداء تذكرة يظهر فورًا.

#### REC-08
- **الصفحة:** /reception-board
- **التصنيف:** UX / Frontend
- **الشدة:** Medium
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/pages/cashier/ReceptionBoard.tsx:225-251`؛ `frontend/src/features/reception/hooks/useReceptionBoardData.ts:79-80`
- **السبب الجذري:** إرجاع مبكر عند `errorMessage` بدل عرض Banner فوق بيانات React Query المحفوظة.
- **أثر الأعمال:** انقطاع شبكة عابر يمسح سياق موظف الاستقبال بالكامل.
- **الحل:** عرض Banner «تعذر التحديث، تُعرض بيانات آخر تحديث» مع إبقاء اللوحة والسماح بالكتابة إن أمكن.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** اختبار واجهة: استعلام يفشل مع وجود cache → البطاقات تبقى.

#### REC-09
- **الصفحة:** /reception-board
- **التصنيف:** Frontend / Validation
- **الشدة:** Medium
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/features/reception/hooks/useFastClientForm.ts:138-142`؛ `backend/app/schemas/appointment.py:105-116`؛ `backend/app/api/v1/endpoints/appointments.py:1231-1244`
- **السبب الجذري:** الواجهة تفرض `^01[0125]\d{8}$` بينما الخلفية تقبل 5-30 حرفًا وتطبع +20/0020، والبحث عن العميل يعمل بصيغ متعددة.
- **أثر الأعمال:** هاتف مخزّن بصيغة `+20…` يُبحث عنه بنجاح لكن لا يمكن إرساله → منع إنشاء موعد صالح.
- **الحل:** استخدام نفس تطبيع الخلفية أو regex أوسع مع رسالة واضحة.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** إدخال +201012345678 → ينجح ويُخزَّن مطبَّعًا.

#### REC-10
- **الصفحة:** /reception-board
- **التصنيف:** Backend / Data Integrity
- **الشدة:** Medium
- **حالة الدليل:** Verified
- **الموضع:** `backend/app/api/v1/endpoints/appointments.py:615-621,1344-1352,1795-1821`؛ `backend/app/api/v1/endpoints/employees.py:635-648`؛ `frontend/src/hooks/useAppointments.ts:490-504`؛ `frontend/src/pages/cashier/ReceptionBoard.tsx:72-81`
- **السبب الجذري:** `/employees/active` يعيد كل الموظفين النشطين، و`assign-barber` يتحقق من الوجود فقط، بينما fast-walkin يتحقق من `job_title`.
- **أثر الأعمال:** إسناد خدمة لموظف لا يقدمها → أعمدة وأجور وتقارير غير صحيحة.
- **الحل:** فلترة pickers على مقدمي الخدمات (أو وسم واضح)، وإضافة تحقق `job_title` في assign-barber.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** محاولة إسناد موعد لموظف استقبال → 400.

#### REC-11
- **الصفحة:** /reception-board (وما تستدعيه من مسارات)
- **التصنيف:** Security / Permissions
- **الشدة:** Medium
- **حالة الدليل:** Verified
- **الموضع:** `backend/app/api/deps.py:47-55`؛ `backend/app/api/v1/endpoints/appointments.py:1216,1800`؛ `backend/app/api/v1/endpoints/walk_in_queue.py:257,346,366,386`؛ `backend/app/api/v1/endpoints/waitlist.py:126-131,181-190,207-212,227-233`
- **السبب الجذري:** `require_cashier_manager_owner` هو alias لبوابة القراءة التي تشمل accountant، فتُستخدم في كتابات تشغيلية.
- **أثر الأعمال:** دور محاسبي للقراءة/التدقيق يستطيع إنشاء walk-in وإعادة إسناد وإدارة الطابور وقائمة الانتظار.
- **الحل:** استخدام `require_cashier_manager_owner_write` للكتابات، أو توثيق السماح بقرار مالك.
- **الجهد النسبي:** S
- **الاعتماديات:** مصفوفة أدوار معتمدة.
- **التحقق:** `test_accountant_cannot_write_operational` لكل مسار.

#### REC-12
- **الصفحة:** /reception-board
- **التصنيف:** Security / Authz
- **الشدة:** Medium
- **حالة الدليل:** Verified
- **الموضع:** `backend/app/api/deps.py:77-93`؛ `backend/app/api/v1/endpoints/activity_logs.py:34`؛ `backend/app/api/v1/endpoints/reception_board.py:108-113`؛ `backend/app/api/v1/endpoints/appointments.py:1663-1664`
- **السبب الجذري:** `ensure_page_access` يُطبَّق في صفحات أخرى لكن ليس في مسارات الاستقبال.
- **أثر الأعمال:** إلغاء صلاحية الصفحة لمستخدم من الـUI لا يمنع استدعاء الـAPI.
- **الحل:** إضافته إلى dependencies الخاصة بمسارات اللوحة والـstatus.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** اختبار مستخدم `permissions["/reception-board"]=False` → 403.

#### REC-13
- **الصفحة:** /reception-board
- **التصنيف:** Security
- **الشدة:** Medium
- **حالة الدليل:** Verified
- **الموضع:** `backend/app/core/rate_limit.py:72`؛ مثال استخدام `backend/app/api/v1/endpoints/cashbox.py:487`؛ لا `rate_limit` في `reception_board.py`/`appointments.py`/`walk_in_queue.py`
- **السبب الجذري:** لا rate limiting على كتابات اللوحة.
- **أثر الأعمال:** إغراق متعمد أو حلقة عميل معطوبة تولّد آلاف تغييرات الحالة وسجلات.
- **الحل:** حدود لكل مستخدم/IP على PATCH status/assign وPOST fast-walkin وqueue writes.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** اختبار بعدد طلبات زائد → 429.

#### REC-14
- **الصفحة:** /reception-board
- **التصنيف:** Frontend / i18n
- **الشدة:** Medium
- **حالة الدليل:** Likely
- **الموضع:** `frontend/src/features/reception/hooks/useFastClientForm.ts:51-53,91-98`
- **السبب الجذري:** `activeCategory` يخزّن النص المترجم بدل مفتاح/sentinel مستقل.
- **أثر الأعمال:** تغيير اللغة أثناء فتح النموذج → قائمة خدمات فارغة أو خاطئة.
- **الحل:** استخدام `"all"` كقيمة ثابتة والترجمة عند العرض فقط.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** اختبار واجهة: بدّل اللغة والديلوج مفتوح → «الكل» يعرض كل الخدمات.

#### REC-15
- **الصفحة:** /reception-board
- **التصنيف:** Accessibility
- **الشدة:** Medium
- **حالة الدليل:** Verified (بنية) / Needs Testing (أثر WCAG)
- **الموضع:** `frontend/src/features/reception/components/AppointmentCard.tsx:198-227`؛ `frontend/src/features/reception/components/DonePanel.tsx:23-29`؛ `frontend/src/features/reception/components/ReceptionKanbanBoard.tsx:107-140`؛ `frontend/src/components/layout/ShortcutsHelp.tsx:98-106`
- **السبب الجذري:** لا `useReducedMotion`، وتجاوز `role` من dnd-kit، وtablist بلا `aria-controls`/`tabpanel`/roving tabindex، وتوثيق اختصار غير مطابق.
- **أثر الأعمال:** مستخدمو reduced-motion والكيبورد/قارئ الشاشة قد يواجهون حركة قسرية ودلالات ناقصة.
- **الحل:** احترام `prefers-reduced-motion`، إبقاء دلالات dnd-kit أو إضافة وصف، إكمال نمط tabs، تصحيح الاختصارات.
- **الجهد النسبي:** M
- **الاعتماديات:** لا شيء.
- **التحقق:** axe + قائمة كيبورد كاملة + تشغيل بـreduced-motion.

#### REC-16
- **الصفحة:** /reception-board
- **التصنيف:** Testing
- **الشدة:** Medium
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/test/receptionBoard.test.ts:1-111`؛ `frontend/src/test/receptionBoardColumn.test.tsx:53-91`؛ `backend/tests/test_frontdesk_wave_fixes.py:315-458`
- **السبب الجذري:** الاختبارات تغطي الوحدات والافتراضي والتجميع والسجل فقط؛ لا اختبارات لـ: مراجعة→كاشير، undo، drag/drop، role-gated actions، version conflict، queue actions، walkin realtime.
- **أثر الأعمال:** انحدارات دورة العمل لا تكتشفها CI.
- **الحل:** إضافة الاختبارات المذكورة في القسم 17.
- **الجهد النسبي:** M
- **الاعتماديات:** الإصلاحات REC-01..07.
- **التحقق:** تشغيل suite بعد الإضافات.

#### REC-17
- **الصفحة:** /reception-board
- **التصنيف:** ERP Logic / Audit
- **الشدة:** Medium
- **حالة الدليل:** Verified
- **الموضع:** `backend/app/api/v1/endpoints/appointments.py:1215-1408` (لا `log_booking_change`/`record_status_change`) مقابل المسار العادي `:1184-1203`؛ `frontend/src/features/reception/hooks/useFastClientForm.ts:155`
- **السبب الجذري:** الدورة السريعة لا تكتب سجل إنشاء، وتُخزَّن `booking_source="shop"` رغم وجود `walk_in` في العقد (`models/appointment.py:54-60`).
- **أثر الأعمال:** لا أثر تدقيقي لمصدر الحجز، والتقارير لا تفرّق walk-in عن حجز مكتب.
- **الحل:** كتابة سجل CREATE في نفس المعاملة، وإرسال/ضبط `booking_source="walk_in"`.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** اختبار: إنشاء walk-in → صف history + source صحيح.

#### REC-18
- **الصفحة:** /reception-board
- **التصنيف:** UX / Copy
- **الشدة:** Low
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/pages/cashier/ReceptionBoard.tsx:136,147`؛ `frontend/src/i18n/locales/ar/reception.json:9`
- **السبب الجذري:** إعادة استخدام مفتاح «تحديث البيانات» كرسالة نجاح.
- **أثر الأعمال:** الموظف لا يعرف إن كان التغيير نجح أم أن الصفحة حدّثت فقط.
- **الحل:** مفاتيح نجاح مخصصة لكل إجراء.
- **الجهد النسبي:** XS
- **الاعتماديات:** لا شيء.
- **التحقق:** مراجعة نصوص + اختبار لقطة.

#### REC-19
- **الصفحة:** /reception-board
- **التصنيف:** Frontend / Backend
- **الشدة:** Low
- **حالة الدليل:** Likely
- **الموضع:** `frontend/src/pages/cashier/ReceptionBoard.tsx:34-40`؛ `frontend/src/features/reception/components/ReceptionToolbar.tsx:51-56`؛ `backend/app/api/v1/endpoints/reception_board.py:115`
- **السبب الجذري:** «اليوم» يُحسب بتوقيت المتصفح، والخلفية تستخدم `salon_now`.
- **أثر الأعمال:** جهاز بتوقيت مختلف قد يفتح يومًا خاطئًا عند أول تحميل.
- **الحل:** استلام تاريخ اليوم من السيرفر أو ضبط تاريخ الصالون على العميل.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** اختبار بمحاكاة timezone مختلف.

#### REC-20
- **الصفحة:** /reception-board
- **التصنيف:** Maintainability
- **الشدة:** Low
- **حالة الدليل:** Verified
- **الموضع:** `backend/app/api/v1/endpoints/appointments.py:136-247` مقابل `backend/app/services/appointments/status.py:14-126`؛ `frontend/src/features/reception/constants.ts:41-118` مقابل `backend/app/api/v1/endpoints/reception_board.py:32-42`
- **السبب الجذري:** نسخ متوازية بدل مصدر واحد مشترك عبر الطبقات/اللغات.
- **أثر الأعمال:** أي تعديل في أحدهما يخالف الآخر (وهو تحديدًا ما سبب REC-01).
- **الحل:** إزالة النسخة المكررة في appointments.py والاستيراد من status.py؛ وتوليد/توثيق خريطة الأعمدة من مصدر واحد.
- **الجهد النسبي:** S-M
- **الاعتماديات:** REC-01.
- **التحقق:** لا تغيّر سلوكي + اختبارات الانتقالات.

#### REC-21
- **الصفحة:** /reception-board
- **التصنيف:** Frontend
- **الشدة:** Low
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/features/reception/components/ReceptionActionDialogs.tsx:12-21`؛ `FastClientDialog.tsx:35-55`؛ `DonePanel.tsx:10-18`؛ `DoneCard.tsx:5`؛ `ReceptionActionDialogs.tsx:47,80-93`
- **السبب الجذري:** props غير مهيكلة `any`، ولا `isPending` يمنع النقر المزدوج.
- **أثر الأعمال:** أخطاء prop تمر من TypeScript، وطلبات متكررة عند النقر السريع.
- **الحل:** أنواع صريحة + تعطيل أثناء الطفرة.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** typecheck + اختبار نقر مزدوج = طلب واحد.

#### REC-22
- **الصفحة:** /reception-board
- **التصنيف:** UI / Frontend
- **الشدة:** Low
- **حالة الدليل:** Verified
- **الموضع:** `frontend/src/pages/cashier/ReceptionBoard.tsx:106-118`؛ `frontend/src/features/reception/components/BoardColumn.tsx:119-126`؛ `frontend/src/features/reception/components/DonePanel.tsx:44-46`
- **السبب الجذري:** KPI من عدادات السيرفر غير المفلوترة، ورؤوس الأعمدة من القوائم المفلوترة، وإيراد Done من السيرفر بينما القائمة مفلوترة.
- **أثر الأعمال:** أرقام متضاربة عند البحث/الفلترة تضعف الثقة.
- **الحل:** إمّا عرض «إجمالي اليوم» و«المعروض» بوضوح، أو فلترة العدادات على السيرفر، أو حذف الإيراد من لوحة Done عند الفلترة.
- **الجهد النسبي:** S
- **الاعتماديات:** لا شيء.
- **التحقق:** اختبار: فلترة حلاق → الأرقام متسقة أو مُعنونة.

---

## 16. Implementation Impact

| المجال | الملفات/المكونات | الجداول/العقود | ملاحظات |
|---|---|---|---|
| Transition policy | `backend/app/api/v1/endpoints/appointments.py`، `backend/app/services/appointments/status.py`، `backend/app/core/booking_status.py` | PATCH `/appointments/{id}/status` | إزالة النسخة المكررة + تعديل مسموح |
| Allowed actions | `backend/app/schemas/appointment.py` أو `schemas/reception.py`، `frontend/src/features/reception/types.ts`، `AppointmentCard.tsx`، `ReceptionDetailsDrawer.tsx` | `AppointmentRead` (حقل جديد اختياري) | backward compatible |
| Versioning | `frontend/src/hooks/useAppointments.ts`، `ReceptionBoard.tsx`، `ReceptionActionDialogs.tsx` | status/assign payloads | `version` موجود في الـschema |
| Queue integration | `frontend/src/features/reception/**`، `backend/app/api/v1/endpoints/walk_in_queue.py`، `walk_in_queue` schema | GET `/walk-in-queue`، PATCH call/assign/cancel، POST start/convert | قد يتطلب قرار توحيد + migration |
| Cashier exit | `AppointmentCard.tsx`، `ReceptionDetailsDrawer.tsx`، routing إلى POS | POST `/appointments/{id}/issue-invoice` أو فتح POS | لا تغيير جدولي |
| Permissions | `backend/app/api/deps.py`، `reception_board.py`، `appointments.py`، `walk_in_queue.py`، `waitlist.py`، `frontend/src/app/route-registry.tsx` | role gates | قرار مالك مطلوب |
| Realtime | `frontend/src/lib/queryKeys.ts`، `useReceptionBoardData.ts` | socket event `walkin_updated` | لا تغيير خلفي |
| Fast client | `useFastClientForm.ts`، `FastClientDialog.tsx`، `appointments.py:1215-1408` | POST `/appointments/fast-walkin` | validation + audit + source |
| A11y/UI | `AppointmentCard.tsx`، `ReceptionKanbanBoard.tsx`، `DonePanel.tsx`، `ShortcutsHelp.tsx` | – | لا عقود |
| Tests | `frontend/src/test/**`، `backend/tests/**` | – | انظر القسم 17 |

**لا حاجة إلى migrations هدمية** لأي من REC-01..REC-04 أو REC-07..REC-22. توحيد walk-in (REC-05) هو الوحيد الذي قد يحتاج migration إضافية/نقل بيانات.

---

## 17. Tests & Rollback

### Acceptance tests
| # | الاختبار | النتيجة المتوقعة |
|---|---|---|
| A1 | PATCH status من completed إلى ready_for_payment | 200 + history row + البطاقة تنتقل للكاشير |
| A2 | Undo بعد in_progress→completed | إما يُنفَّذ أو لا يظهر الزر |
| A3 | عميلان بنفس version | الثاني 409 `APPOINTMENT_VERSION_CONFLICT` + رسالة إعادة تحميل |
| A4 | BARBER على الصفحة | لا New Client/Reassign أو 403 واضح |
| A5 | cashier إلغاء in_progress | الزر مخفي أو 403 مفسّرة |
| A6 | إنشاء تذكرة طابور من الواجهة ثم نداء/إسناد/بدء/تحويل | تنجح وتحدّث اللوحة فورًا |
| A7 | فشل استعلام مع cache | اللوحة تبقى + Banner + إعادة محاولة |
| A8 | هاتف +20… في العميل السريع | ينجح ويُطبَّع |
| A9 | إسناد موعد لموظف استقبال | 400 |
| A10 | accountant على fast-walkin | 403 (إن اعتُمد التشديد) |
| A11 | مستخدم بـ`/reception-board=false` | 403 من الـAPI |
| A12 | أكثر من حد الطلبات | 429 |
| A13 | تبديل اللغة والنموذج مفتوح | فلتر «الكل» يعمل |
| A14 | `prefers-reduced-motion` | لا حركة غير ضرورية |
| A15 | كيبورد فقط: Tab إلى بطاقة، Space رفع، أسهم نقل، Space إفلات | انتقال يعمل مع إعلان الحالة |
| A16 | walk-in جديد | history CREATE + `booking_source=walk_in` |

### Regression tests
- `backend/tests/test_frontdesk_wave_fixes.py` (تجميع اللوحة، السجل، stamps، 404).
- `backend/tests/test_fast_walkin.py` (إعادة استخدام العميل، التطبيع، الأخطاء).
- `backend/tests/test_appointment_transition_permissions.py` + `test_barber_dashboard.py` (مصفوفة الانتقالات).
- `frontend/src/test/receptionBoard.test.ts` + `receptionBoardColumn.test.tsx` + `queryKeys.test.ts` + `rtl-logical-spacing.test.ts`.
- typecheck + build.

### Rollback plan
1. كل التغييرات على شكل commits صغيرة مرتبطة بـID (REC-xx) لتسهيل revert منفرد.
2. لا migrations هدمية؛ إن أُضيفت migration لتوحيد walk-in تكون data-copy مع backup قبلها وخطة رجوع تحفظ الجداول القديمة.
3. تغيير جدول الانتقالات قابل للـrevert بسطر واحد؛ لا يغيّر قيم الحالة المخزنة.
4. `version` يبقى اختياريًا في العقد → الرجوع الواجهة لا يكسر الـAPI.
5. حقل `allowed_actions` الإضافي اختياري → الرجوع لا يكسر العملاء.
6. بعد الرجوع: تشغيل regression suite والتأكد من `GET /reception/board` و`PATCH status` وسلامة الفتحات.

---

## 18. Approval Required

لا يبدأ التنفيذ قبل قرار في النقاط التالية:

1. **REC-01:** هل نسمح `completed → ready_for_payment` (وأي مسار عكسي للـundo)؟ أم نزيل الإجراء ونعتمد إصدار الفاتورة؟ هذه تغيّر سلوك كل الأسطح لا اللوحة فقط.
2. **REC-05:** توحيد نموذجي walk-in (تغيير منتج/بيانات) أم إدارة الطابور الحالي من اللوحة؟
3. **REC-06:** هل إتمام الدفع من اللوحة عبر إصدار الفاتورة، أم عبر فتح POS فقط؟
4. **REC-04/REC-11:** هل نضيّق صلاحيات cashier/barber/accountant أم نوسّع ما يُعرض في الواجهة؟ (مصفوفة الأدوار قرار مالك).
5. **REC-03:** إلزام `version` في الواجهة (وقد يظهر 409 للمستخدمين عند التعارض) — موافق؟
6. **REC-12/REC-13:** إضافة فرض صلاحية الصفحة وحدود المعدل (قد تكسر سيناريوهات آلية/اختبارات).
7. **التصميم:** اعتماد Level 2، واختيار Design A كقاعدة مع B في `<lg`؟
8. **REC-17:** اعتماد `booking_source=walk_in` (قد يغيّر تقارير موجودة).
