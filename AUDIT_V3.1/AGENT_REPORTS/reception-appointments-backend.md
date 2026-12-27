# تقرير وكيل الواجهة الخلفية — الاستقبال والمواعيد (بنود Low/Medium)

**التاريخ:** 2026-12-20
**النطاق:** الجزء الخلفي فقط من بنود `AUDIT_V3.1/PAGE_AUDITS/reception-board.md` و`appointments.md`، وفق التوزيع في `AUDIT_V3.1/AGENT_REPORTS/low-medium-inventory.md`.
**البيئة:** Windows · Python 3.12.10 (`.venv` الجذر) · pytest على SQLite.
**ما لم يُفعل:** لا migrations، لا git، لا تثبيت حزم، لا dev servers، لا Playwright، ولا تعديل على `deps.py` أو ملفات وكلاء آخرين.

---

## 1. الحصيلة لكل معرّف

| ID | الحالة | ما نُفّذ / الدليل |
|---|---|---|
| REC-09 | `fixed` (خادم) | `AppointmentFastWalkinCreate.phone` يطبّع الآن الرقم عبر `models.customer.normalize_phone` (+20/0020 → 0) ثم يطبّق قاعدة الاتصال المشتركة `employee_rules.phone_error` (8–15 رقمًا). `+201008009000` يُقبل ويُخزَّن `01008009000`. regex الواجهة الضيّق يبقى لوكيل الواجهة. |
| REC-10 | `fixed` (خادم) | `_ensure_existing_barber` يتحقق من الوجود + `is_active` + `job_title` (مقدّم خدمة، أو مساعد عند `allow_assistant`). مطبّق على create/update/patch/assign/fast-walkin، وعلى تعيين موظف في `waitlist` و`walk_in_queue`. فلترة قائمة `/employees/active` في الواجهة تبقى لوكيل الواجهة. |
| REC-11 | `fixed` | كتابات المواعيد/الطابور/قائمة الانتظار/القوالب تستخدم `require_cashier_manager_owner_write` بدل alias القراءة. `PATCH /status` يستخدم بوابة كتابة محلية تُبقي الحلاق وتستبعد المحاسب. `require_owner_or_manager` في `deps.py` لم تُمسّ. |
| APPT-13 | `fixed` | نفس البوابة على create/fast-walkin/PUT/PATCH/status/assign/DELETE/auto-cancel + كتابات waitlist/walk-in/templates، وحارس إضافي في `run_bulk_action` (ملف الراوتر `appointments_bulk.py` خارج نطاق الملفات المسموح). |
| REC-12 | `fixed` | `ensure_page_access(current_user, "/reception-board")` في `GET /reception/board` و`PATCH /appointments/{id}/status`. |
| REC-13 | `fixed` | حدود معدل على كتابات المواعيد (300/دقيقة) والحالة (600/دقيقة) والطابور وقائمة الانتظار (120/دقيقة). |
| APPT-24 | `fixed` | نفس الحدود أعلاه على create/update/patch/status/assign/delete/fast-walkin/auto-cancel وqueue/waitlist writes. |
| REC-17 | `fixed` | fast-walkin يفرض `booking_source="walk_in"` ويكتب صف `CREATE` في `activity_logs` داخل نفس المعاملة، مع `updated_by_user_id`. |
| REC-19 | `deferred-frontend` | الجزء الخلفي سليم أصلًا: `reception_board` و`_validate_future_datetime` و`_next_ticket_no` تستخدم `salon_now`. لا تغيير قسري؛ حساب «اليوم» في المتصفح يبقى للواجهة. |
| APPT-10 | `fixed` (خادم) | مفردة حالة واحدة في `services/appointments/status.py`: `OPEN/CANCELLED/ARCHIVE/LATE/EARLY` + predicates. استُخدمت في `/summary` (توحيد `by_status` وتضمين `no_show` في عائلة الملغاة) و`/by-barber` (إحصاءات) و`analytics` و`reception_board`. مساعدات الواجهة تبقى لوكيلها. |
| APPT-14 | `fixed` | `GET /ready-for-payment` للقراءة فقط (يُخفي غير القابل للفوترة). الإصلاح نُقل إلى `appointment_expiry_service.repair_unpayable_ready_appointments` المنفّذ ضمن كنس الانتهاء المجدول كل 15 دقيقة. |
| APPT-15 | `fixed` | `GET /available-slots` يقبل `duration_minutes` ويمرره إلى `get_available_slots_for_barber`، و`list_available_slots` يتجاهل الأوقات الماضية لليوم. |
| APPT-18 | `fixed` | `booking_source` مُتحقَّق في مخططات create/update/fast-walkin وفي الـPATCH الحرّ، و`IntegrityError` الناتج عن `ck_appointments_status`/`ck_appointments_booking_source` يُترجم إلى 422 منظمة. |
| APPT-20 | `fixed` | نطاق الحلاق في `by-barber`، تصدير PDF، `check-customer-duplicate`، و`bookings/customer/{id}/active` (و`available-slots` احترازيًا). |
| APPT-22 | `fixed` | `cancellation_count` أصبح فرقًا متماثلًا عبر `apply_cancellation_count`: +1 عند الدخول لعائلة الملغاة، −1 عند Undo، 0 داخل العائلة، وأرضية صفر. مطبّق في status/PATCH العام/DELETE/bulk/expiry. عائلة الاحتساب تشمل `no_show`. |
| APPT-26 | `fixed` | `this_week` = أسبوع تقويمي ISO (الاثنين–الأحد) عبر `week_bounds`، في المحلّل المشترك وفي الراوتر (الذي فوّض للمشترك). |
| APPT-28 | `fixed` | `PUT /appointments/templates` يقبل `version` (هاش محتوى من القائمة) ويعيد 409 `TEMPLATE_VERSION_CONFLICT` عند التعارض، مع قفل صف settings. بدون migration؛ `version` اختياري للتوافق. |
| APPT-29 | `fixed` | `record_status_change` يستخدم `utc_now_naive()` بدل `datetime.now(timezone.utc)` لطوابع الوصول/بدء الخدمة. |
| APPT-12 | `fixed` (best-effort) | توحيد `_apply_appointment_date_filter` على الخدمة المشتركة، وتوحيد جدول الانتقالات في الراوتر على `services/appointments/status.py` بدل النسخة المكررة. مسار `issue-invoice` المكرر غير موجود في الشجرة الحالية (مسار واحد في `appointments_invoicing.py`). |
| REC-20 | `deferred-frontend` | الجزء الخلفي أُنجز (مصدر واحد للانتقالات وللتاريخ). خريطة الأعمدة في `frontend/.../reception/constants.ts` تبقى للواجهة. |
| APPT-27 | `deferred-recommendation` | `scheduling_service.py` خارج قائمة الملفات المسموح لهذا الوكيل، و`isBookingLate`/`useAppointmentSummary` واجهة أمامية. |

### بنود واجهية لم تُنفَّذ عن قصد
REC-08، REC-14، REC-15، REC-18، REC-21، REC-22، APPT-21، APPT-23، APPT-25، والأنصاف الأمامية من البنود المختلطة أعلاه. OWNER-29 لم يُنفّذ، وAPPR-18 نُفّذ سابقًا.

---

## 2. الملفات المعدّلة

**الخادم**
- `backend/app/api/v1/endpoints/appointments.py`
- `backend/app/api/v1/endpoints/appointments_export.py`
- `backend/app/api/v1/endpoints/appointments_templates.py`
- `backend/app/api/v1/endpoints/reception_board.py`
- `backend/app/api/v1/endpoints/waitlist.py`
- `backend/app/api/v1/endpoints/walk_in_queue.py`
- `backend/app/api/v1/endpoints/bookings.py`
- `backend/app/services/appointments/status.py`
- `backend/app/services/appointments/date_filters.py`
- `backend/app/services/appointments/templates.py`
- `backend/app/services/appointments/analytics.py`
- `backend/app/services/appointments/bulk_actions.py`
- `backend/app/services/appointment_status_history.py`
- `backend/app/services/appointment_expiry_service.py`
- `backend/app/services/booking_scheduler.py`
- `backend/app/schemas/appointment.py`

**الاختبارات**
- `backend/tests/test_reception_appointments_backend_hardening.py` (جديد — 15 اختبارًا)
- `backend/tests/test_appointment_list_contract.py` (تحديث `this_week` + اختبار حدود الأسبوع)
- `backend/tests/test_barber_dashboard.py` (GET جاهز للدفع صار للقراءة فقط + اختبار خدمة الإصلاح)

---

## 3. الاختبارات (pytest على SQLite فقط)

| المجموعة | النتيجة |
|---|---|
| `test_reception_appointments_backend_hardening.py` | 15 passed |
| `test_appointment_list_contract.py` · `test_barber_dashboard.py` | 45 passed |
| `test_appointment_slot_safety.py` · `test_appointment_versioning.py` · `test_appointment_bulk_actions.py` · `test_appointment_analytics.py` · `test_appointment_export.py` · `test_appointment_invoice_unification.py` · `test_appointment_integrity_constraints.py` · `test_appointments_auto_cancel_access.py` · `test_scheduler_single_flight.py` · `test_booking_slot_integrity.py` · `test_public_booking_race.py` · `test_appointment_cleanup.py` · hardening · list-contract · barber-dashboard · fast-walkin · waitlist-conversion · walk-in-conversion · n-plus-one-remaining | 140 passed |
| `test_barber_dashboard.py` · `test_n_plus_one_queries.py` · `test_employee_booking_flag.py` · `test_employee_history.py` · `test_public_catalog.py` · `test_onboarding.py` · `test_dashboard_phase0_contracts.py` · `test_working_hours.py` · `test_pos_security_hardening.py` | 123 passed |
| `test_phase3_security.py` · `test_p0_security_regressions.py` | 25 passed |
| `test_rate_limit_shared_state.py` · `test_pagination_count.py` | 29 passed |

**الإجمالي:** لا فشل في أي مجموعة بعد التعديلات (الاختبارات القديمة التي كانت تفترض سلوك GET المتغيّر أو نطاق الأسبوع القديم حُدِّثت مع توثيق السبب).

---

## 4. التراجع (Rollback)

- **لا تغييرات قاعدة بيانات:** لا migrations ولا أعمدة؛ `version` القوالب هاش محتوى، و`cancellation_count` عمود موجود.
- **التراجع كودي بحت:** عكس التعديلات في الملفات المذكورة أعلاه. كل الإضافات قابلة للفصل:
  - بوابات الأدوار/حدود المعدل: حذف `Depends(...)` أو إعادة البوابة القديمة.
  - `ensure_page_access`: حذف الاستدعاءين.
  - مفردة الحالة/عدّاد الإلغاء: تعود الدوال القديمة عند عكس `status.py` ومواضع استدعائها.
- **بعد أي تراجع** أعد تشغيل مجموعة الاختبارات أعلاه؛ اختبارات `test_reception_appointments_backend_hardening.py` هي شبكة الأمان للسلوك الجديد.

---

## 5. ملاحظات ومخاطر متبقية

- **حدود المعدل لكل عنوان عميل** (بنية `app/core/rate_limit.py` الحالية) وليست لكل مستخدم. الحدود سخية (300/600/120 في الدقيقة) فلا تعطّل موظفًا، لكنها لا تميّز مستخدمين خلف نفس الـIP.
- **`this_week` مؤقتًا غير متسق مع الواجهة:** الخادم الآن أسبوع ISO بينما الواجهة ما زالت تحسب اليوم+7 حتى يعدّلها وكيل الواجهة.
- **`cancellation_count` تاريخيًا غير مُعاد احتسابه:** لا backfill (لا migration)؛ العدّاد يصبح متماثلًا من الآن فصاعدًا.
- **إصلاح `ready_for_payment`** قد يتأخر حتى 15 دقيقة (كنس المجدول) بدل الفورية السابقة؛ الصف يبقى مخفيًا من قائمة الدفع في هذه الأثناء.
- **`run_bulk_action`** حوصر في الخدمة لأن راوتره `appointments_bulk.py` ليس ضمن ملفات هذا الوكيل.
- **REC-09** يبقى regex الواجهة ضيقًا حتى وكيل الواجهة؛ الخادم الآن يقبل ويطبّع `+20…`.
