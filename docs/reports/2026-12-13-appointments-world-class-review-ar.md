# تقرير خبير قبل التنفيذ
## صفحة المواعيد `/appointments` — UI/UX · التصميم · الـ Backend · قاعدة البيانات · تنظيم الكود

**المشروع:** Salon Pro — نظام تشغيل صالونات (ERP) عربي أولاً
**التاريخ:** 13 ديسمبر 2026
**الهدف:** `http://localhost:5173/appointments`
**المصدر محل المراجعة:** `frontend/src/pages/cashier/Bookings.tsx` + `frontend/src/features/bookings/**` + `backend/app/api/v1/endpoints/appointments.py`
**النوع:** مراجعة خبيرة (Operate surface) قبل التنفيذ — **بدون أي تعديل على الكود**

> **ملاحظة منهجية:** تم فحص الكود المصدري فعلياً، وتشغيل لقطة حيّة للصفحة على المتصفح (سجلت الوصول بنجاح، ثم أصبح جلسة المتصفح غير مستجيبة فلم أستكمل تفاعلات متعمقة أو تشغيل axe كامل). كذلك تم تشغيل كاشف Impeccable على مصادر صفحة الحجوزات فلم يُبدِ أي نتائج (نتيجة فارغة لا تعني "سليمة" — الكاشف لا يحكم على التخطيط). المهارات المفعّلة: `impeccable`, `ui-ux-pro-max`, `design-system`, `ui-styling`.

---

## 1) الملخص التنفيذي

صفحة المواعيد ليست صفحة سيئة. هي في الواقع **صفحة غنية بالمزايا وناضجة تشغيلياً**: تدعم عرض القائمة واللوحة والمخطط الزمني، تحديثاً فورياً عبر WebSocket، تحديثاً تفاؤلياً مع تراجع آمن، طابور حفظ أوفلاين، قفل تفاؤلي بالـ `version`، سجل حالات، صلاحيات، وفهارس قاعدة بيانات جيدة. هذه أشياء تتجاوز كثيراً من أنظمة الـ ERP الصغيرة.

لكنها الآن **صفحة "كل شيء ظاهر في نفس الوقت"**: أربعة صفوف أدوات تصفية، ثلاث طرق مختلفة لتصفية نفس الشيء، حالتان للعرض متداخلتان (قائمة/لوحة + قائمة/مخطط زمني)، شريط كفاءة وإحصاءات وأدوات وشريط اتصال قبل أن يصل المستخدم إلى أول موعد. والمشكلة الأعمق ليست الشكل: **الفلترة تتم على العميل بعد سحب حتى 5000 موعد**، لأن الـ endpoint لا يدعم إلا `today` و`custom` من قيم التاريخ التي يرسلها العميل. أضف إلى ذلك أن أنواع البيانات كلها تقريباً `any`، وأن `appointments.py` ملف واحد فيه 1979 سطراً يجمع الحجز والجدولة والتحقق من التعارض والفاتورة و PDF وواتساب، وأن بعض الحسابات الزمنية تستخدم `UTC` بينما الخادم يستخدم توقيت الصالون.

**النتيجة الحالية: ~6.8/10**
**الهدف الواقعي: 9.2/10** بعد أربع مراحل (تفصيلها في §10) دون إعادة كتابة النظام من الصفر.

**الحكم كخبير أنظمة ERP:** الأساس سليم والبيانات جيدة. المطلوب ليس "إعادة تصميم" فقط، بل **توحيد نموذج التفاعل (Interaction model) وتوحيد العقد بين الواجهة والـ API**، ثم تحسين الشكل. إذا بدأنا بالشكل فقط سنعيد طلاء نفس المشكلة.

---

## 2) بطاقة الأداء

| المحور | التقييم | الهدف | ملاحظة مختصرة |
|---|---:|---:|---|
| تجربة الاستخدام وبنية المعلومات (UX/IA) | 6.0 | 9.0 | تكرار الفلاتر، ازدحام، غياب حالة URL، إجراءات متعددة على البطاقة |
| الحرفة البصرية (Visual craft) | 6.5 | 9.2 | 92 استخداماً لـ `font-black` داخل الميزة — كل شيء يصرخ بنفس الصوت |
| إتاحة الوصول و RTL/i18n | 6.5 | 9.0 | RTL جيد عموماً، لكن تباين ألوان، حركة لا تحترم تقليل الحركة، نصوص عربية صلبة |
| معمارية الواجهة (Frontend) | 7.0 | 9.0 | تنظيم ميزات ممتاز، لكن أنواع `any` وحالة مركزية ضخمة |
| الـ Backend والـ API | 6.5 | 9.0 | منطق قوي داخل ملف عملاق، و`PATCH` يستقبل `dict` خاماً |
| قاعدة البيانات وسلامة البيانات | 8.0 | 9.3 | فهارس وقيود وقفل تفاؤلي جيدة؛ تنقص idempotency وفهرس زمني |
| الالتزام بنظام التصميم | 7.0 | 9.2 | رموز v2 مستخدمة، لكن تتسرب رموز v1 و ramp tokens |
| الاختبارات والرصد | 6.5 | 9.0 | اختبارات جوهرية جيدة للوحة والـ optimistic والـ offline، وتغطية ناقصة للنماذج/الوقت |
| **الإجمالي المرجّح** | **6.8** | **9.2** | |

---

## 3) ما يعمل جيداً (لا تكسره أثناء التطوير)

1. **فصل الميزة عن الصفحة:** `BookingsProvider` + `features/bookings/hooks/*` مقسمة إلى board / ui / actions / form، والصفحة مجرد تركيب (composition) بدون تمرير props عبر 22 طبقة كما كان سابقاً. هذا نمط يستحق الاستمرار.
2. **سلامة البيانات على الخادم:** `lock_one` على صف الخبير قبل فحص التعارض، فهرس فريد جزئي على (`barber_id`, `appointment_date`, `appointment_time`) للحالات غير الملغاة، `version` للقفل التفاؤلي، و409 منظمة بكود `APPOINTMENT_VERSION_CONFLICT` / `APPOINTMENT_SLOT_CONFLICT`. هذا مستوى جيد جداً لـ ERP حقيقي.
3. **تدفق مزدوج (Optimistic) مع تراجع دقيق:** applyOptimisticPatch يأخذ snapshot لكل استعلامات `["appointments"]` ويعيدها عند الفشل، والطابور الأوفلاين يعيد التشغيل عند عودة الشبكة مع اجتهاد في كشف إن كان الـ CREATE قد وصل فعلاً.
4. **الفهارس المركبة:** `(barber_id, appointment_date)`, `(barber_id, appointment_date, status)`, `(appointment_date, status, barber_id)`, `(customer_id, appointment_date)` — اختيار واعٍ، وليس عشوائياً.
5. **الدعم العربي/RTL كقرار معماري:** الملفات تستخدم `ms-*`/`pe-*` في معظم الأماكن، والترجمة عبر namespaces، و`salon_now()` على الخادم، والفاتورة PDF العربية.
6. **التحديث الفوري + سجل الحالات + سجل النشاط:** البنية موجودة، وليست واجهة تجميلية فقط.

---

## 4) أبرز 12 مشكلة (P0/P1) مع الدليل والحل

> P0 = يمنع إكمال المهمة أو يسبب فقدان بيانات. P1 = صعوبة/خطأ كبير يجب إصلاحه قبل الإطلاق.

### P0

#### 1. الفلترة على العميل بعد سحب حتى 5000 موعد — الـ API لا يدعم معظم قيم التاريخ
**الدليل:** `backend/app/api/v1/endpoints/appointments.py:725-728` يتعامل فقط مع `date_filter == "today"` أو `custom` مع start/end؛ أما `tomorrow`, `after_tomorrow`, `this_week`, `all` فيعود منها كل شيء. والواجهة `frontend/src/hooks/useAppointments.ts:50-93` تسحب صفحات حتى 5000 موعد ثم `useBookingsBoard.ts:134-210` تفلتر محلياً.
**الأثر:** بطء واضح مع كثرة البيانات، استهلاك ذاكرة، وخطر خفي: إذا تجاوزت البيانات سقف 5000 سيتم اقتطاع القائمة بصمت — وقد تختفي مواعيد "غداً" أو "هذا الأسبوع".
**الحل:** تنفيذ كل قيم `date_filter` على الخادم + فلترة الحالة/الخبير/البحث على الخادم + endpoint تجميع (`/appointments/summary`) للعدادات والكفاءة. الواجهة تحصل على صفحة 50–100 فقط، والـ timeline يأخذ نطاقه الخاص.

#### 2. أنواع البيانات `any` في كل الطبقات
**الدليل:** `features/bookings/types.ts:6` (`BookingRecord = Record<string, any>`)؛ 57 استخداماً لـ `any` داخل الميزة؛ `BookingCardFull.tsx:44-54` props كلها `any`؛ `BookingsContext` يستنتج النوع كاملاً من hook عملاق.
**الأثر:** لا حماية من أخطاء الحقول (`appointment_time` قد يكون string أو null، `barber_id` string أو number)، ولا إكمال تلقائي موثوق، وأي تغيير في الـ API يظهر وقت التشغيل لا وقت البناء.
**الحل:** عقد واحد للأنواع: توليد TypeScript من OpenAPI (FastAPI يوفره) أو Zod schemas مشتركة + `Appointment`, `AppointmentServiceItem`, `BookingFormValues`, `BookingFilters`. تفعيل `no-explicit-any` تدريجياً.

### P1

#### 3. نموذج الفلاتر مكرر ثلاث مرات
**الدليل:** "أونلاين" موجودة كـ stat (`BookingsStatsGrid.tsx:17`)، و tab (`BookingsToolbar.tsx:150-176`)، و chip (`BookingsToolbar.tsx:202-221`). "الكل" موجودة كمرشح تاريخ، و tab، و chip. "ملغي" موجودة كـ tab و chip.
**الأثر:** المستخدم لا يعرف أيهما المصدر الحقيقي، ولا أيها يتفاعل مع الآخر. الشريط يصبح أربعة صفوف قبل المحتوى.
**الحل:** نموذج واحد: `dateRange`, `scope` (queue: waiting / reception / online / archived / cancelled), `quick` (late/pending), `barber`, `search`. كل الآخرين عرض (views) أو عدادات قابلة للنقر تحدّث نفس النموذج.

#### 4. لا توجد حالة URL للفلاتر — لا مشاركة ولا رجوع آمن
**الدليل:** `useBookingsBoard.ts:30-41` كلها `useState`؛ الـ URL يُقرأ مرة واحدة لـ quickFilter، ولا يُكتب؛ `Bookings.tsx:59-66` يتزامن view فقط.
**الأثر:** تحديث الصفحة أو مشاركة رابط "المواعيد المتأخرة اليوم لخبير معين" مستحيل. زر الرجوع لا يعيد الفلترة السابقة. هذا عيب أساسي في ERP.
**الحل:** مزامنة الفلاتر في `searchParams` عبر schema (مثلاً `nuqs` أو hook داخلي)، مع saved views فوقها.

#### 5. الحالة الفارغة غير قابلة للفعل
**الدليل:** `BookingsBoardContent.tsx:112-113` يعرض `EmptyState` بدون action. اللقطة الحيّة تُظهر كل الشاشة بأصفار ("0") ثم رسالة "لم يتم العثور على أي مواعيد بهذه الفلاتر".
**الأثر:** عند أول استخدام أو يوم هادئ، المستخدم يواجه جداراً من الأصفار ولا يعرف هل المسألة فلتر أم لا بيانات، ولا يجد زر إنشاء.
**الحل:** حالة فارغة ذكية: إن كانت هناك فلاتر → «امسح الفلاتر»؛ إن لم توجد مواعيد اليوم → «أنشئ أول موعد» + agent متاح + إحصاء اليوم؛ أخفِ الأدوات غير المفيدة.

#### 6. تكرار الهيكل عند التبديل للمخطط الزمني
**الدليل:** `Bookings.tsx:113-114` يعرض `SchedulePageSafe embedded`، و`Schedule.tsx:100` يلف نفسه بـ `PageShell` أخرى حتى في embedded (padding سفلي مزدوج `pb-28` مرتين)، ويستمر في عرض `ScheduleStatsBar` + `Toolbar` (بها SavedViewsMenu ثانية في `Schedule.tsx:165-193`) بينما الـ PageHeader أعلى الصفحة يعرض SavedViewsMenu الأولى و view toggle أخرى.
**الأثر:** تضاعف أدوات التحكم والمساحات، وأزرار عرض متعارضة (list/board مقابل day/week/list)، وتجربة تبدو "صفحتين ملصوقتين".
**الحل:** `Schedule` في embedded يجب ألا يرسم PageShell، وأن يستقبل الفلاتر من صفحة المواعيد الأم أو يعرض شريطاً موحداً واحداً. عرض واحد للمواعيد، مع تبديل "القائمة / المخطط / لوحة الخبراء" لا "عرض اللوحة" + "قائمة/مخطط" معاً.

#### 7. التحقق في نموذج الحجز عبر toasts فقط، بدون أخطاء inline
**الدليل:** `useBookingForm.ts:258-285` يطلق `toast.error` ويعود؛ الحقول في `BookingFormDialog.tsx` بلا `aria-invalid`/`aria-describedby`، والـ `<label>` بلا `htmlFor`/`id` (مثلاً 114-116، 248-250).
**الأثر:** الخطأ يختفي بعد ثوانٍ، لا يظهر بجانب الحقل، وقارئ الشاشة لا يعرف أي حقل أخطأ. نموذج طويل (595 سطراً) بهذه الطريقة يعني إعادة محاولات متكررة.
**الحل:** `react-hook-form` + `zod` + مكون `FormField` موحد: خطأ أسفل الحقل، تركيز على أول خطأ، ملخص أخطاء، وأخطاء الخادم (409/400) تُربط بالحقول المعنية.

#### 8. حساب التاريخ بتوقيت UTC وثابت زمني على مستوى الوحدة
**الدليل:** `features/bookings/utils/board.ts:5` (`TODAY` يُحسب مرة عند تحميل الوحدة)، و`useBookingsBoard.ts:136-142`, `useBookingActions.ts:212,221` تستخدم `toISOString().slice(0,10)` (UTC) بينما الخادم يستخدم `salon_now()` في `appointments.py:557`.
**الأثر:** في مصر (UTC+2/+3) بين منتصف الليل والثالثة صباحاً تعتبر الواجهة أن "اليوم" هو أمس: فلتر اليوم يفوت مواعيد، والمتأخر لا يظهر متأخراً، وزر التعديل يُمنع/يُسمح خطأً. وإذا بقي التطبيق مفتوحاً عبر منتصف الليل يظل اليوم ثابتاً على أمس.
**الحل:** `salonTime.ts` واحد يستخدم `Intl` مع timezone الصالون + `useSalonClock()` يعيد التحديث كل دقيقة/عند تغيّر اليوم. إزالة `TODAY` الثابت.

#### 9. `cancellation_count` يزداد عند إلغاء الموظف والحذف
**الدليل:** `appointments.py:1741-1744` يزيد العداد عند أي تغيير حالة إلى cancelled (حتى لو الكاشير ألغى)، و`1902-1904` يزيده عند DELETE، ثم `BookingCardFull.tsx:145-151` يستخدمه لتحذير "غير ملتزم" على العميل.
**الأثر:** عميل منتظم يُلغى موعده من الصالون لظرف تشغيلي يُصنَّف "غير ملتزم"، والقرارات المالية/العروض تتأثر ببيانات كاذبة.
**الحل:** فصل `customer_cancelled_count` (من العميل أو no-show) عن `staff_cancelled_count`، ولا تُحتسب إلغاءات الموظف على العميل. تصحيح البيانات التاريخية بمigration.

#### 10. نموذج الحالة المركزي يعيد تصيير كل شيء
**الدليل:** `BookingsContext.tsx:14-22` يمرر القيمة كاملة بدون `useMemo`، وكل مستهلك يقرأ كل شيء؛ `useBookingsData.ts:180-192` يعيد كائناً فيه 90+ خاصية تتغير مع أي إدخال (بحث، فتح نافذة، حالة تحميل).
**الأثر:** كتابة حرف في البحث تعيد تصيير الشريط وكل البطاقات والـ dialogs. لا يظهر الآن لأن عدد البطاقات المعروض 24، لكنه يقيد أي توسع مستقبلي (virtualization، board أكبر).
**الحل:** تقسيم السياق: `BookingsDataContext` (بيانات الاستعلام)، `BookingsFiltersContext`، `BookingsUiContext` (dialogs)، أو الانتقال إلى Zustand مع selectors. `memo` للبطاقات مع props مستقرة.

#### 11. تباين الألوان مع `text-white` على ألوان الحالة
**الدليل:** `BookingCardFull.tsx:153-155` (VIP: amber-500 + white)، `343` (accent + white)، `354` (success + white)؛ `SalonCapacityBanner.tsx:40-51` (success/danger + white). الألوان مأخوذة من `tokens.css`: `--amber-500:#f59e0b`, `--emerald-500:#10b981`, و`--accent` قابل للتبديل إلى gold.
**الأثر:** white على amber ≈ 2.2:1 (فشل صارخ لـ AA)، وعلى emerald ≈ 2.5:1، ومع accent gold قد يفشل أيضاً. نصوص صغيرة 11-12px.
**الحل:** إضافة `--accent-foreground` (أسود/أبيض يُحسب حسب الإضاءة لكل accent) واستخدام `text-status-*-content` على `bg-status-*-bg` بدلاً من white على اللون الصلب. فحص آلي للتباين في CI.

#### 12. الحركة لا تحترم `prefers-reduced-motion`
**الدليل:** `BookingCardFull.tsx:86-100` يستخدم framer-motion (`layout`, duration)؛ `SalonCapacityBanner.tsx:44` يستخدم `animate-pulse`؛ بينما `tokens.css` يصفّر متغيرات المدة فقط ولا يوقف animations أو framer-motion.
**الأثر:** مخالفة WCAG 2.3.3 / احتياج حقيقي للمستخدمين الحساسين للحركة، خاصة مع `animate-pulse` على شارة "مشغول" و"متأخر".
**الحل:** استخدام `useReducedMotion` من framer-motion، وتعطيل pulse في CSS عند `prefers-reduced-motion`, وربط مدد الحركة بالـ tokens.

---

## 5) تفصيل UI/UX

### 5.1 بنية المعلومات (IA) الحالية
الصفحة تحتوي الآن على: Header + 5 أزرار فعل + Saved Views + مبدل سطح (قائمة/مخطط) + مبدل طريقة (grid/board) + بانر كفاءة + 5 بطاقات إحصاء + بحث + خبير + 6 فلاتر تاريخ + 6 tabs + 5 chips + شريط اتصال/تحديث + المحتوى.

هذا **قرارات كثيرة قبل أول مهمة** (>4 خيارات مرئية في عدة مناطق). الحل ليس حذف الميزات، بل **الطبقات**:
- الشريط العلوي: عنوان + إجراء أساسي واحد (حجز جديد) + overflow.
- شريط الفلاتر: تاريخ · خبير · بحث · "فلاتر" (يفتح popover).
- صف الحالة: chips مختصرة للفلاتر النشطة فقط، مع "مسح الكل".
- المحتوى: القائمة/المخطط/اللوحة.
- البطاقة: أقل بيانات ظاهرة، والتفاصيل في Drawer.

### 5.2 مشكلات UX إضافية
| # | المشكلة | الدليل | الأثر | الحل |
|---|---|---|---|---|
| UX-07 | لا تحديد متعدد ولا إجراءات جماعية | `BookingsBoardContent.tsx` كله — كل بطاقة مستقلة | في ساعة الذروة، إلغاء/تأجيل 5 حجوزات = 5×4 نقرات | checkbox على البطاقة + Action bar عائمة (تأكيد/نقل/إلغاء/طباعة) |
| UX-08 | السحب فقط لتعيين الخبير، بدون بديل لمس/كيبورد | `BookingsBoardContent.tsx:203-248` | مخالفة WCAG 2.2 (Dragging Movements) على الموبايل | قائمة "نقل إلى خبير" على كل بطاقة، مع دعم الأسهم في البورد |
| UX-09 | الترقيم "عرض المزيد" 24 فقط | `BookingsBoardContent.tsx:43-47,135-149` | لا يعرف المستخدم كم بقي، ويُعاد الترقيم مع أي فلتر | عدّاد + virtualized list + prefetch |
| UX-10 | كثافة الموبايل: 80vw للأعمدة، 90vh للمودال، toolbar طويل | `BookingsBoardContent.tsx:168`; `BookingFormDialog.tsx:88` | تمرير أفقي مزدحم ونموذج طويل | Bottom sheet للفلاتر، stepper للنموذج، swiped actions على البطاقة |
| UX-11 | نصوص غير مترجمة في واجهة إنجليزية | `BookingCardFull.tsx:153-155` (VIP), `211-216` (ONLINE), `BookingFormDialog.tsx:491,532` (`name_ar` دائماً) | تجربة إنجليزية مكسورة | تمرير locale أو `name` حسب اللغة؛ ترجمة الشارات |
| UX-12 | البحث عن العميل بالهاتف فقط + سقف 11 رقماً | `useBookingForm.ts:215-231` | عميل بدون هاتف أو برقم دولي لا يُجد | بحث بالاسم/الهاتف، E.164 مع دولة، إنشاء سريع
| UX-13 | مصطلحات متفاوتة | Route label "المواعيد" vs PageHeader "إدارة الحجوزات" vs "مخطط المواعيد" | تشتيت ذهني | معجم واحد: المواعيد، والمشاهد: القائمة/الجدول الزمني/لوحة الفريق |
| UX-14 | شارة التأخير لا تتحدث مع الوقت | تُحسب عند التصيير فقط في `BookingCardFull.tsx:62-77` | تبقى "متأخر 5 د" بينما هي 40 | مؤقّت دقيقة مشترك أو تحديث من `useSalonClock` |

### 5.3 ملاحظات على نموذج الحجز (أهم شاشة إدخال)
- **حجم:** 595 سطراً، عمودان، بلا stepper. على الموبايل يصبح تمريراً طويلاً.
- **الخدمات:** التاب يعرض السعر فقط لا المدة، والكمية غير قابلة للزيادة رغم دعم الخادم لها (`formData.services` دائماً quantity=1) — والحاسبة `BookingFormDialog.tsx:555-560` تجمع السعر بدون ضرب الكمية، فلا تعكس الحجز المعدّل بكمية >1.
- **بدون حالة تحميل/فراغ للخدمات:** تصنيف فارغ يظهر شبكة فارغة صامتة.
- **العدّاد:** لا عدّاد للمدة ولا مجموع واضح للخدمات المختارة (فقط سعر).
- **الوقت:** شبكة slots ممتازة، لكن إذا وُجدت slots (كلها محجوزة) لا يُعرض إدخال يدوي للوقت، فيُحجز المستخدم في زاوية مسدودة.
- **التحقق:** لا تحقق مسبق من تعارض الوقت عند تغيير الخدمات بعد اختيار الوقت (checkConflict لا يُستدعى عند تغيير الخدمات)، والاعتماد على الخادم في النهاية.
- **a11y:** الحقول بلا `id`/`htmlFor`، والاقتراحات `button` داخل `div` مطلق بلا `role=listbox`/`aria-expanded`. العدّاد `±15` أزرار صغيرة `h-6` (هدف لمس 24px).

---

## 6) التصميم البصري ونظام التصميم

### 6.1 الأرقام الموضوعية (فحص آلي على `frontend/src/features/bookings`)
| المقياس | القيمة | القراءة |
|---|---:|---|
| استخدامات `any` | 57 | مشكلة معمارية (انظر §8) |
| استخدامات `font-black` | 92 | **كل شيء بنفس الوزن 900** — لا هرمية |
| أشكال `rounded-*` مختلفة | 103 استخداماً / 7 قيم+ | هندسة بصرية غير موحدة |
| Utility اتجاه فيزيائي (`right-*`, `left-*`, `text-right`, `pr-*`...) | 8 | يكسر الوضع الإنجليزي LTR |
| أسطر تحتوي نصوصاً عربية صلبة في ملفات غير الترجمة | 25 | i18n ناقص |
| رموز v1 متسربة | `text-primary-foreground`, `border-accent-200`, `bg-warning`, `text-white` | جيلان من الرموز في صفحة واحدة |

### 6.2 المشكلات البصرية
1. **هرمية مطوية:** كل العناوين والشارات والأزرار `font-black` أو `font-bold`. نظام الخطوط في `DESIGN.md` يحدد أوزاناً 600/700 وأحجام display/title/body، لكن الصفحة لا تستخدمه. النتيجة: البطاقة تبدو مزدحمة وصاخبة، والعين لا تعرف أين تبدأ.
2. **التباين (P1):** white على warning/success/accent (تفصيل §4-11).
3. **الجيومترية:** 7 قيم radius في شاشة واحدة (`rounded-md`…`rounded-[2rem]`)؛ ونفس مقياس الرموز غير متسق أصلاً: `--radius-lg:14px` أكبر من `--radius-xl:12px`, و`--radius-3xl:32px`. يجب ضبط المقياس واعتماداً على الدور (control/card/panel/pill).
4. **الاتجاه الفيزيائي:** `BookingsToolbar.tsx:62-80` يضع أيقونة البحث يميناً وزر المسح يساراً. هذا صحيح في RTL فقط؛ في الإنجليزية LTR يصبحان معكوسين. استخدم `start-*`/`end-*`.
5. **الزينة تسبق البيانات:** هالات متدرجة، تدرجات، ظلال premium، حشرات ألوان، وشارات متعددة على كارتين. في سطح Operate يجب أن تقود المعلومة. أوقف الـ glow، وقلّل الشرائح، واعطِ مساحة للوقت/الاسم/الخدمة/الإجراء الأساسي.
6. **رموز الـ ramp بدل semantic:** `border-accent-200` (ramp) بدل `border-line-accent`؛ `bg-danger` بدل `bg-danger-bg` في `BookingFormDialog.tsx:435-439` (خلفية حمراء صلبة بينما المقصود تنبيه هادئ).

### 6.3 ما يجب توحيده في نظام التصميم (Design System deliverables)
- **مواصفة صفحة Appointments** داخل نظام التصميم: `FilterBar`, `StatusTabs`, `StatStrip`, `AppointmentCard`, `AppointmentRow`, `EmptyState`, `DetailDrawer`, `BookingForm`.
- **مكونات أساسية موحدة:** Button (variants + loading + icon), Field/Label/Error, Badge بالحالات, Surface/Card, Toolbar, DataTable, CommandPalette, Sheet/Drawer.
- **Semantic tokens إضافية:** `accent-foreground`, `status-*-foreground`, `surface-hover`, `focus-ring`, `shadow-e1/e2/e3`.
- **قواعد spacing/radius/typography** مع أمثلة "صح/خطأ" من هذه الصفحة.
- **Storybook + visual regression** لكل مكون.

---

## 7) الـ Backend والـ API

### 7.1 نقاط قوة
- صلاحيات `require_any_staff` / `require_manage_appointments` / `require_cashier_manager_owner_write`.
- قفل الصف + فهرس فريد جزئي + تحويل IntegrityError إلى 409 منظم.
- `version` + `_ensure_appointment_version` على مسارات الكتابة.
- سجل الحالة `AppointmentStatusHistory` + `ActivityLog`.
- تحميل مسبق للعلاقات لتقليل N+1 في القوائم.
- Pagination مع `X-Total-Count`, `X-Page-Size`.

### 7.2 المشكلات
| # | الشدة | المشكلة | الدليل | الحل |
|---|---|---|---|---|
| BE-01 | P0 | ملف واحد 1979 سطراً يجمع: CRUD، جدولة، تعارضات، PDF، واتساب، فواتير، POS، تحولات حالة | `appointments.py` كامل | تقسيم إلى `api/v1/endpoints/appointments/` + `services/booking/` (availability, lifecycle, checkout, notifications, export) |
| BE-02 | P1 | `PATCH /{id}` يستقبل `dict` خاماً ويدوياً يعالج camelCase/snake_case؛ `AppointmentUpdate` الموجود غير مستخدم | `appointments.py:1540-1676`; `schemas/appointment.py:47-66` | استخدام schema موحد (alias generator) + `extra="forbid"` + OpenAPI دقيق |
| BE-03 | P1 | `date_filter` غير مكتمل (same as #1) | `appointments.py:725-728` | تنفيذ جميع القيم + فلترة خادم كاملة |
| BE-04 | P1 | معجم الحالة مكرر في 5 أماكن | CheckConstraint في `models/appointment.py:48-53`; `APPOINTMENT_STATUSES` و`STATUS_CANONICAL` في `appointments.py:126-167`; `app/core/booking_enums.py`; خرائط الواجهة | Enum واحد في الـ domain + توليد القيد والأنواع والخرائط منه |
| BE-05 | P1 | لا `Idempotency-Key` على الإنشاء | `POST /appointments` | مفتاح idempotency (header + جدول/Redis) للـ create والـ offline replay |
| BE-06 | P1 | لا endpoint تجميع؛ الواجهة تحسب stats/capacity من كل الصفوف | `useBookingsBoard.ts:79-131` | `GET /appointments/summary?date_range=...` من SQL (count by status, capacity, late) |
| BE-07 | P2 | فحص التداخل يقرأ كل مواعيد الخبير في اليوم ويحسبها في بايثون | `appointments.py:585-613` | شرط SQL للتداخل + exclusion constraint على Postgres |
| BE-08 | P2 | `joinedload(Appointment.services)` للعلاقة one-to-many في قوائم كبيرة | `appointments.py:442-447` | `selectinload` للخدمات أيضاً أو تحميل خفيف للقائمة |
| BE-09 | P2 | `PATCH` يعيد استعلام الخدمة لكل عنصر عند إعادة الحساب | `appointments.py:1604-1610` | إعادة استخدام `_rebuild_appointment_services` |
| BE-10 | P2 | نموذج الوقت: `Date` + `Time` محليان، بدون عقد timezone واضح | `models/appointment.py:95-96` | توثيق `salon_timezone` كعقد + تحويل عند الحدود إن لزم |
| BE-11 | P2 | `DELETE` يلغي لكن لا يكتب status history، ويضع سبباً إنجليزياً "Deleted via API/UI" | `appointments.py:1895-1905` | استدعاء `record_status_change` + سبب مترجم |
| BE-12 | P2 | قيود الخبير مكررة في كل endpoint (status, history, …) | `appointments.py:1710-1712, 1802-1804` | dependency/policy واحدة (`ensure_can_manage_appointment`) |

---

## 8) قاعدة البيانات

### ما هو جيد
- مفاتيح أجنبية صحيحة، قيود الحالة والمصدر، فهرس فريد جزئي للمواعيد الفعالة، فهارس مركبة لكل مسارات الاستعلام المعروفة، و`version` للقفل التفاؤلي.
- سجل الحالات والـ activity log كسجلات append-only.

### ما ينقص
| # | الشدة | النقطة | التوصية |
|---|---|---|---|
| DB-01 | P1 | قيد الحالة مكتوب يدوياً في الموديل (وقد يتباعد عن Enum بايثون) | مصدر واحد (Enum) → migration تولد القيد؛ اختبار يمنع الاختلاف |
| DB-02 | P1 | لا جدول لمفاتيح idempotency | `idempotency_keys(key, user_id, endpoint, request_hash, response, created_at)` أو Redis |
| DB-03 | P2 | لا فهرس يخدم مسح المتأخرات/الانتهاء بالوقت | فهرس جزئي على `(appointment_date, appointment_time)` للحالات المفتوحة |
| DB-04 | P2 | لا outbox للإشعارات (واتساب) — قد تضيع رسالة بعد commit | `notification_outbox` + worker |
| DB-05 | P2 | تمت إزالة تعدد الفروع (`nobranch20261`) | قرار صريح: صالون واحد أم تعدد فروع مستقبلاً؟ إن كان مستقبلاً، صمم المفاتيح الآن |
| DB-06 | P2 | سجل `AppointmentStatusHistory` موجود لكن DELETE لا يمر به | توحيد كل تغييرات الحالة في مسار واحد |
| DB-07 | P3 | لا soft delete/archived_at للمواعيد | الحالة cancelled كافية إذا كُتبت بطريقة صحيحة، وإلا أضف `archived_at` |

---

## 9) تنظيم الكود وقابلية التعديل

### التشخيص
الهيكل الحالي **جيد على مستوى المجلدات**:
```
features/bookings/
  components/  hooks/  services/  state/  utils/  index.ts  types.ts
```
لكن **الطبقات الداخلية مختلطة**:
- `hooks` تتحدث HTTP مباشرة (`api.get/patch` في useBookingActions/useBookingForm) بدلاً من service/API layer.
- `utils/board.ts` يجمع منطق أعمال (status mapping, late logic?) + نصوص UI + localStorage + واتساب في ملف واحد.
- `index.ts` barrel يصدّر الـ hooks والـ utils معاً، والـ hooks تستورد من الـ barrel → دائرة استيراد محتملة.
- النوع الوحيد هو `any`، فلا عقد للـ domain.

### الهيكل المقترح
```
features/bookings/
  domain/
    types.ts          # Appointment, ServiceItem, Status enum
    status.ts         # projector واحد لكل statuses
    time.ts           # salon-timezone helpers
    pricing.ts        # sum, duration, end time
  api/
    appointments.api.ts   # كل HTTP calls
    queries.ts            # useAppointmentsQuery, useSummary
    mutations.ts          # useCreate, useUpdateStatus, useReschedule (optimistic)
  state/
    filters.ts            # URL state schema + defaults
    bookingsUiStore.ts    # dialogs only (Zustand)
  components/
    page/ (Header, FilterBar, ActiveFilters, SurfaceTabs)
    card/ (AppointmentCard, CardHeader, CardTimeline, CardServices, CardActions)
    board/ (BarberColumn, BoardDnd, MoveMenu)
    form/ (BookingForm, CustomerStep, TimeStep, ServicesStep, NotesStep)
    detail/ (AppointmentDrawer, StatusTimeline, PaymentSummary)
```
القاعدة: **component لا يعرف HTTP**، و**domain لا يعرف React**، و**API layer لا يعرف UI**.

### قواعد للحفاظ على الجودة مستقبلاً
- `no-explicit-any` = error للميزة (تدريجياً).
- ممنوع استيراد من barrel داخل نفس الميزة؛ subpath imports.
- كل ثابت زمني/نصي في مكانه الصحيح (i18n / time util).
- اختبار لكل domain function + component test للـ filter bar + e2e للحجز والتأجيل والإلغاء.
- Storybook + Chromatic/Playwright screenshots لكل حالة (فارغ/تحميل/خطأ/مزدحم/RTL/LTR/dark).

---

## 10) خطة الطريق المقترحة (قبل التنفيذ)

> التقديرات لفريق واحد صغير؛ تُراجع بعد تقدير العمل الفعلي.

### المرحلة 0 — إسعاف سريع (1–2 يوم)
- إصلاح التباين الحرِج (VIP, success, accent) عبر tokens foreground.
- `bg-danger` → `bg-danger-bg` في SelectTrigger.
- إزالة النصوص الصلبة من `board.ts` ووضعها في i18n؛ تصحيح "Salon Pro Pro".
- إضافة CTA للحالة الفارغة.
- `aria-pressed` للـ tabs/chips/stats.
- `useReducedMotion` + تعطيل pulse.
- إزالة `TODAY` الثابت واستخدام `salonNow` موحّد في الواجهة.
- إزالة `PageShell` المزدوج في embedded.

### المرحلة 1 — الأساس التقني والعقد (1–2 أسبوع)
- توليد الأنواع من OpenAPI واستبدال `any` تدريجياً.
- تقسيم السياق (data/filters/ui) + memo + selectors.
- `api/` layer و`domain/` layer.
- URL state لكل الفلاتر + saved views فوقها.
- إكمال `date_filter` في الخادم + `summary` endpoint + فلترة server-side.
- Idempotency-Key للإنشاء.
- تقسيم `appointments.py` إلى router + services (بدون تغيير سلوك).
- توحيد Enum الحالة في مصدر واحد.

### المرحلة 2 — إعادة تصميم التفاعل (2–3 أسابيع)
- شريط واحد للفلاتر + active filter chips + overflow.
- بطاقة موعد جديدة: 3 أولويات بصرية فقط + قائمة إجراءات.
- Drawer تفاصيل/سجل/دفع.
- تحديد متعدد + إجراءات جماعية.
- نموذج حجز stepper (العميل → الوقت → الخدمات → تأكيد) مع RHF+Zod وأخطاء inline.
- توحيد "القائمة / المخطط الزمني / لوحة الفريق" في مبدل واحد.
- حالة فارغة/تحميل/خطأ مصممة لكل سياق.
- مواصفة الصفحة في نظام التصميم.

### المرحلة 3 — الأداء والإتاحة والموبايل (1–2 أسبوع)
- Virtualization + prefetch + server pagination.
- تدقيق axe كامل + إصلاحات keyboard/focus/contrast/reduced-motion.
- Bottom sheet للفلاتر، swipe actions، sticky CTA.
- اختبارات 375/768/1024/1440 + dark/light + ar/en.

### المرحلة 4 — الصقل والرصد (أسبوع)
- Visual regression + Storybook.
- Error boundary على مستوى المسار + Sentry + Web Vitals.
- Docs: DESIGN.md محدث، ADR لقرارات الـ API والوقت.
- قياس KPIs قبل/بعد.

---

## 11) مؤشرات النجاح (KPIs)

| المؤشر | اليوم (تقديري) | الهدف |
|---|---:|---:|
| زمن فتح الصفحة حتى أول موعد مرئي | يعتمد على عدد المواعيد (حتى 5000) | < 1.5s لأول 50 موعداً |
| حجم البيانات المسحوبة لليوم | كل مواعيد النطاق المحدد | صفحة 50–100 فقط |
| عدد الخطوات لإنشاء حجز | ~8–12 تفاعلاً | ≤ 5 خطوات أساسية |
| نقرات للوصول إلى "تعديل موعد" | 2–3 | 1 (من قائمة البطاقة) |
| Lighthouse a11y | غير مقاس | ≥ 95 |
| axe violations (critical/serious) | غير مقاس | 0 |
| تغطية اختبارات domain + المكونات الحرجة | جزئية | ≥ 80% للـ domain و e2e للتدفقات الأساسية |
| مدة إنشاء حجز على الخادم p95 | غير مقاس | < 300ms |

---

## 12) قرارات مطلوبة منك قبل التنفيذ

1. **النطاق:** هل نبدأ بالمرحلة 0 فقط (إسعاف)، أم 0+1 (الأساس التقني)، أم إعادة تصميم كاملة حتى 2؟
2. **الاتجاه البصري:** هل نُبقي الهوية الحالية (Royal OS، كثافة ERP) وننظفها، أم تريد اتجاهاً "أهدأ وأكثر حداثة عالمية" (مثل Linear/Stripe Dashboard) مع الاحتفاظ بالطابع العربي؟
3. **نموذج الصفحة:** هل تريد الصفحة الواحدة بثلاثة مشاهد (قائمة/مخطط/لوحة) كما هي، أم تفضّل نموذج Command Center بشريط فلاتر واحد + Drawer للتفاصيل + لوحة فريق جانبية؟
4. **العمل على الخادم:** هل نسمح بتعديل `appointments.py` وتقسيمه وإضافة endpoints الآن، أم نلتزم بالواجهة أولاً؟
5. **تعدد الفروع:** صالون واحد نهائياً أم تخطيط لتعدد الفروع لاحقاً؟ القرار يؤثر في المفاتيح والـ scoping.
6. **اللغة:** العربية الافتراضية مع إنجليزية كاملة، أم العربية فقط لبعض رسائل النظام؟

---

## 13) ملحق: الأدلة

- `frontend/src/pages/cashier/Bookings.tsx:68-138` — تركيب الصفحة وثلاثة مستويات من أدوات التحكم.
- `frontend/src/features/bookings/hooks/useBookingsData.ts:180-192` — كائن السياق المسطح.
- `frontend/src/features/bookings/hooks/useBookingsBoard.ts:30-41, 134-210` — الحالة المحلية والفلترة.
- `frontend/src/features/bookings/utils/board.ts:5, 120-139, 182-201` — الثوابت والنصوص وحساب الوقت.
- `frontend/src/features/bookings/components/BookingCardFull.tsx` — كثافة البطاقة والإجراءات.
- `frontend/src/features/bookings/components/BookingFormDialog.tsx` — النموذج.
- `backend/app/api/v1/endpoints/appointments.py:699-790` (list), `1048-1128` (conflict/slots), `1540-1702` (patch), `1704-1786` (status), `1879-1913` (delete) — المنطق الخادم.
- `backend/app/models/appointment.py:22-170` — الموديل والفهارس والقيود.
- `frontend/src/hooks/useAppointments.ts:50-112` — سحب الصفحات.
- `frontend/src/styles/tokens.css` — الرموز، التباين، reduced motion، radius.
- لقطة حيّة لصفحة `/appointments` (Desk: 0 مواعيد، الحالة الفارغة، كل عناصر التحكم).

---

### الخلاصة بجملة واحدة
**الصفحة أقوى من شكلها وأضعف من عقدها:** لديها بيانات وسلامة وذكاء تشغيلي جيدون، لكنها تحتاج عقد أنواع واحداً، وفلترة على الخادم، ونموذج تفاعل موحّداً، ونظام تصميم مطبّقاً فعلياً — وبعد ذلك ستكون فعلاً في مصاف الأنظمة العالمية.
