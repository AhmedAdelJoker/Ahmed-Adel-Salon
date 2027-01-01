# PAGE AUDIT — `/barber/requests` (طلباتي)

> **الوضع:** READ-ONLY، تقرير فقط.
> **التاريخ:** 2026-12-16

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | طلباتي (إجازاتي + جزاءاتي) |
| المسار | `/barber/requests` (`route-registry.tsx:553-564`) — `ROLES.BARBER_ONLY` |
| الوظيفة | تقديم ومتابعة طلبات الإجازة (نظام الموافقات) + عرض الجزاءات المسجلة على الحلاق |
| المستخدمون | BARBER |
| الملفات | `pages/barber/BarberRequests.tsx` (364 سطرًا) |

## 2. Dependency Map

```
BarberRequests
├─ GET  /barber-presence/leaves            → barber_presence_leaves.py:24  (ذاتية للحلاق)
├─ POST /barber-presence/leaves            → barber_presence_leaves.py:56  (status=pending + منع التداخل)
├─ GET  /barber-presence/penalties?scope=all&limit=200 → barber_presence_penalties.py:297 (ذاتية)
├─ أنواع: LeaveRow, PenaltyRow (معرّفة — الأفضل في المجموعة)
└─ Tests: backend test_leaves.py؛ الواجهة بلا اختبارات
```

## 3. Current State (AS-IS)

- تبويبان: "الإجازات" (نموذج طلب + قائمة بحالات pending/approved/rejected) و"الجزاءات" (إجمالي نشط + قائمة).
- **أنضف صفحة في مجموعة الحلاق:** أنواع صريحة، `Promise.allSettled` (فشل أحدهما لا يسقط الآخر)، حالة خطأ مع إعادة محاولة، skeleton تحميل، i18n كامل (`owner.barberSelf.*` + `attendance.*`)، `role="status" aria-busy`، تسميات `htmlFor` مرتبطة بالحقول.
- ملاحظة التوثيق في الكود (سطور 45-50): الصفحة "نافذة" على صلاحيات الخادم الذاتية وليست نظام صلاحيات ثانيًا — صحيح ومطابق للكود.

## 4. UI/UX Findings

| ID | الشدة | الدليل | الوصف |
|---|---|---|---|
| BRQ-01 | High (تكرار) | مقابل `BarberAvailability.tsx:263-365` | **نظام إجازتين متنافسين في صفحتين متجاورتين:** هنا `leave_requests` (مدى + نوع + موافقة إدارة) وهناك `/barber/time-off` (يوم واحد، بلا موافقة). الحلاق لا يعرف أيهما "الإجازة الرسمية" — وكلاهما قابل للكتابة. (التفصيل في `PAGE_CONSOLIDATION_ANALYSIS.md` CONS-02.) |
| BRQ-02 | Medium | `BarberRequests.tsx:117-143` | `submitLeave` لا يتحقق من `end_date >= start_date` محليًا (الخادم يرفض 400 — الرسالة الإنجليزية "start_date and end_date must be YYYY-MM-DD dates" في `barber_presence_leaves.py:76` تظهر كما هي؛ توحيد رسائل الأخطاء العربية مطلوب). |
| BRQ-03 | Medium | `BarberRequests.tsx:79` | `penalties?scope=all&limit=200` — بلا pagination في الواجهة؛ أكثر من 200 جزاء (نادر) تُقطع بصمت. الخادم يدعم `page/page_size` (envelope) — غير مستغل. |
| BRQ-04 | Low | `BarberRequests.tsx:55-59` | `employeeId` من `barber_id ?? employee_id` — لو لا يوجد أيٌّ منهما، `submitLeave` يرفض برسالة "noEmployeeRecord" الجيدة، لكن تبويب الجزاءات سيعرض 403 من الخادم كخطأ تحميل عام. |
| BRQ-05 | Low | `BarberRequests.tsx:191, 305` | `{activeTab === "leaves" && …}` بدل `TabsContent` — التبويبات تُبنى من جديد عند التنقل (تفقد حالة النموذج غير المحفوظة عند التنقل بين التبويبَين). |
| BRQ-06 | Low | `BarberRequests.tsx:290` | اتجاه النطاق `{start} ← {end}` بسهم UTF-8 — في RTL قد يقرأه بعض المستخدمين معكوسًا؛ الأفضل "من … إلى …" نصًا. |

**نقاط قوة:** كل ما سبق في §3 — المرجع الجيد لبقية صفحات الحلاق.

## 5. Frontend Findings

- `getIntlLocale` + `parseServerStamp` + `formatEmployeeMoney` — توحيد صحيح للتنسيق.
- لا optimistic update (يُعاد الجلب كاملًا بعد الإرسال) — مقبول لبند نادر.
- بلا اختبارات واجهة.

## 6. Backend Findings

- `POST /leaves`: تحقق employee_id/start/end + نوع معروف + منع التداخل (409) + `status=pending` + `_require_employee_scope` (لا يمكن طلب إجازة لزميل) — ممتاز.
- `GET /penalties`: scope ذاتي للحلاق مفروض على الخادم (`barber_presence_penalties.py:323-330`) — سليم؛ حتى مع `scope=all` المُرسل من الواجهة لا يرى الحلاق إلا جزاءاته.
- **BRQ-07 (Low):** رسائل 400 في `create_leave` إنجليزية بينما بقية المجموعة عربية — اتساق.

## 7. Database Findings

- `leave_requests` يدعم المدى/النوع/الحالة/التاريخ — الجدول الصحيح للإجازات (عكس `employee_time_off`).
- لا migrations مطلوبة من هذه الصفحة.

## 8. Security Findings

- Scope ذاتي على الخادم للإجازتين والجزاءات — لا IDOR.
- `PATCH /leaves/{id}` (الموافقة) `require_owner_or_manager` + قرار لا يُقلب بعد الحسم + سجل نشاط — ممتاز.

## 9. ERP Logic Findings

- BRQ-01 هو الخطر: ازدواج مصدر الحقيقة للإجازات (أيّهما يُخصم من الرواتب؟ أيهما يحجب الحجوزات؟ حاليًا لا شيء منهما مترابط مع التقويم).

## 10. Redesign Level

**Level 1 (Visual Refresh)** — الصفحة نفسها ممتازة؛ المشكلة في موقعها من النظام (برج الإجازات الموحدة).

## 11. Design A / Design B

انظر `../mockups/barber-designs.html` (نموذج "طلباتي/جدولي الموحد"). التوصية: **A** مع دمج قسم الإجازات من availability هنا.

## 12. Features Proposal

1. أن تصبح "الإجازات" هنا المصدر الوحيد (بعد نقل/هجرة `employee_time_off`).
2. رسائل أخطاء عربية من الخادم (BRQ-07).
3. pagination للجزاءات عند الحاجة.
4. تنبيه عند وجود طلب pending (شارة على الأيقونة/التبويب).

## 13. Before / After (توقع)

- مصدر إجازة واحد بدل اثنين؛ الحلاق يعرف أين يتابع طلبه.

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 8 | نظيفة ومتسقة |
| UX | 7 | BRQ-01/05 |
| Frontend | 8 | أنواع + أنماط صحيحة |
| Backend | 9 | تحقق + scope + سجل |
| Database | 8 | leave_requests سليم |
| Security | 9 | ذاتي بالكامل |
| Performance | 8 | خفيف |
| Maintainability | 7 | i18n كامل، بلا اختبارات واجهة |
| ERP Logic | 5 | ازدواج الإجازتين |

## 15. Prioritized Findings

- **High:** BRQ-01 (ازدواج النظام — يُحل بالدمج لا بهذا الملف).
- **Medium:** BRQ-02، BRQ-03.
- **Low:** BRQ-04..07.

## 16. Implementation Impact

- Frontend: `BarberRequests.tsx` (TabsContent، تحقق تواريخ).
- Backend: تعريب رسائل `barber_presence_leaves.py`.
- ضمن دمج CONS-02: إزالة `/barber/time-off` من availability.

## 17. Tests & Rollback

- اختبارات: إرسال طلب متداخل (409 معروض)، تبديل التبويبات يحفظ النموذج.
- التراجع: revert واجهة.

## 18. Approval Required

1. اعتماد هذه الصفحة كنقطة تقديم الإجازات الوحيدة (بعد دمج CONS-02)؟
2. تعريب رسائل أخطاء الخادم؟
