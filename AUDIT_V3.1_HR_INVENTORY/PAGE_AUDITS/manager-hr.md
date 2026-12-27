# Page Audit — الموارد البشرية (`/manager/hr`) · ID: `HR-*`

> **READ-ONLY.** لم يُعدَّل أي كود. جميع التوصيات تنتظر موافقتك (`APPROVAL.md`).
> وسوم: ✅ Verified · 🔷 Likely · 🧪 Needs Testing · 💡 Recommendation.

---

## 1) Page Identity

| الحقل | القيمة |
|-------|--------|
| المسار | `/manager/hr` (+ `/manager/hr/:id` profile، `/manager/hr/archive`) |
| الأدوار | `[...ROLES.OWNER, "MANAGER"]` = OWNER/ADMIN/MANAGER |
| المكوّن | `frontend/src/pages/manager/HRManagement.tsx` (640 سطر) + `features/hr/*` |
| العنوان | `إدارة الموارد البشرية` (h1، ✅ Verified live) |
| الوظيفة | roster الفريق (جدول/كروت)، إضافة/تعديل موظف، إجازة/عودة (suspend)، أرشفة فردي/جماعي، فلاتر، عروض محفوظة، تصدير. |
| الحالة الحية | موظفان، 0 أخطاء، 0 طلبات فاشلة، axe = 0. مفاتيح خام ظاهرة (X-I18N). |

---

## 2) Dependency Map

```
HRManagement.tsx
├── useHrData() → employees/stats/services (React Query)
├── useEmployeeDocuments() → docs + expiring
├── useEmployeeForm() → wizard/create/edit/archive/toggle
├── useSavedViews() → /saved-views?kind=hr_roster (server + localStorage mirror)
├── features/hr/components/
│   ├── HrStatsGrid, HrToolbar, ExpiringDocsAlert
│   ├── EmployeeTable / EmployeeCardGrid
│   ├── EmployeeWizard, ArchiveEmployeeDialog, BulkArchiveDialog
│   └── OnboardingChecklist
├── features/hr/api/employees.ts → /employees (CRUD/archive/restore/export/...)
└── deep links: ?employeeId=, ?edit=, ?q=&status=&job=&dept=&contract=&docs=&view=&page=
```

**Backend:** `endpoints/employees.py` + `services/hr/employee_service.py` + `endpoints/employee_documents.py` + `endpoints/saved_views.py`.

---

## 3) Current State

- ✅ **يعمل وظيفياً:** roster مع فلاتر (حالة/وظيفة/قسم/عقد/مستندات)، جدول/كروت، إضافة/تعديل، suspend/return، أرشفة فردي (مع impact dialog)، أرشفة جماعي تسلسلي، عروض محفوظة، تصدير.
- ✅ **أرشيف ذري:** archive/restore/purge تسجّل audit atomic + تغلق/تعيد فتح login الموظف.
- ✅ **identity uniqueness:** هاتف/رقم وطني فريدان (409).
- 🟠 **X-I18N:** مفاتيح `hr.*` ناقصة → نص خام (`hr.contractsSoonFilter`, `hr.savedViews`, `hr.exportCsv`, `hr.documentState`…).
- 🟡 **HR-01:** نداءات مكررة (StrictMode dev).

---

## 4) UI/UX

**نقاط القوة:**
- ✅ RTL، شريط إحصاءات قابل للنقر (filters)، جدول + كروت.
- ✅ `ArchiveEmployeeDialog` يعرض الأثر **قبل** القرار (حجوزات قادمة، login سيُغلق).
- ✅ فلاتر في URL (refresh/share يعيد الحالة).
- ✅ deep links (`?employeeId=`, `?edit=`).

**نقاط الضعف:**
- 🟠 مفاتيح خام في `HrToolbar` (فلاتر + عروض محفوظة + تصدير).
- 🟡 `EmployeeTable`/`EmployeeCardGrid` يعرضان الراتب — مقبول للمدارة لكن يجب الانتباه (انظر Security).
- 🟢 `ExpiringDocsAlert` + `contracts-expiring` شريطان متقاربان قد يتكرران بصرياً.

---

## 5) Frontend

| البند | الحالة | مرجع |
|-------|--------|------|
| data | React Query (`useHrData`) | `useHrData.ts` L130-175 |
| filters in URL | effect يقرأ/يكتب searchParams | `HRManagement.tsx` L216-256 |
| deep links | `?employeeId` / `?edit` تُستهلك مرة | L185-203 |
| bulk archive | تسلسلي (كل archive معاملة) | L100-126 |
| saved views | server + localStorage fallback | `useSavedViews.ts` |
| i18n | ❌ مفاتيح ناقصة (23) | فحص آلي |
| error handling | ✅ `detail` معروض في الحفظ/الأرشفة | `useEmployeeForm.ts` L432-439, L505-510 |

**🟡 HR-01 — نداءات مكررة:** `/employees/expiring?days=15`، `/employees/departments`، `/employees/contracts-expiring?days=30` كل منها 2× (useEffects بـ `[]` + StrictMode dev). 💡 React Query مع `staleTime`. ✅ Verified (live) / 🔷 Likely (StrictMode).

---

## 6) Backend

| Endpoint | Gate | الملاحظات |
|----------|------|-----------|
| `GET /employees` | `require_view_employees` (admin/owner/manager/accountant) | L110-116 |
| `GET /employees/stats` | `require_view_employees` | L251-254 |
| `GET /employees/departments` | `require_view_employees` | L94-97 |
| `GET /employees/contracts-expiring` | `require_view_employees` | L260-265 |
| `GET /employees/{id}/activity` | `require_view_employees` | L300-305 |
| `GET /employees/export` | `require_manage_employees` | L341-344 |
| `GET /employees/{id}/compensations` | `require_manage_employees` | L455-459 |
| `POST /employees` | `require_manage_employees` | L687-691 |
| `PUT /employees/{id}` | `require_manage_employees` | L779-784 |
| `POST /employees/{id}/archive` | `require_manage_employees` | L959-965 |
| `POST /employees/{id}/restore` | `require_manage_employees` | L971-976 |
| `DELETE /employees/{id}` | `require_manage_employees` | L982-987 |
| `GET /employees/expiring` (docs) | `require_manage_employees` | `employee_documents.py` L73-78 |

**منطق قوي (`employee_service.py`):**
- ✅ `archive_instant` يرفض تاريخ مستقبلي/سابق للتوظيف (L109-131).
- ✅ `set_staff_login_enabled` يغلق login عند الأرشفة (يرفع `token_version`) ويعيد فتحه عند الاستعادة (L89-106).
- ✅ `purge_employee_record` يرفض الحذف إذا توجد payroll/presence/penalty (409) (L248-299).
- ✅ `compute_roster_stats` استعلام واحد لكل العدّ (L481+).
- ✅ `ensure_employee_mutable` يمنع تعديل مستخدم أعلى رتبة (L30-42).

---

## 7) Database

- `employees` (+ uniques على phone/national_id)، `employment_contracts`, `employee_compensations`, `employee_documents`, `employee_onboarding_steps`, `activity_logs`, `audit_log`.
- ✅ فهارس: `(status)`, `(status,is_active)`, `(job_title)`, uniques.
- 🟢 مراجعة: `compute_roster_stats`full scan — مقبول لحجم صالة (🧪).

---

## 8) Security

| البند | الحالة |
|-------|--------|
| Authentication | ✅ |
| Authorization | ✅ متطابق (صفحة = owner/admin/manager؛ API writes = manage_employees) |
| Read vs Write | ✅ accountant يقرأ roster (للمنتجات/الرواتب) لكن لا يكتب |
| Login lifecycle | ✅ إغلاق/إعادة فتح login مع archive/restore |
| Hierarchy | ✅ `ensure_employee_mutable` + `can_access` |
| PII | ✅ `contracts-expiring` لا يرسل رواتب (L271-272) |
| 🟡 Salary exposure | الراتب ظاهر لـ accountant عبر `GET /employees` — **مقصود وموثق** (deps.py comment) لكن يجب مراجعة policy |

---

## 9) ERP Logic

- ✅ **دورة حياة الموظف:** active → suspended (إجازة/عودة) → resigned (أرشفة) → restore/purge.
- ✅ **archive ≠ delete:** الأرشيف يحتفظ بالسجل (فواتير/حضور/رواتب).
- ✅ **purge محمي:** يرفض إذا توجد تاريخية.
- ✅ **contracts/compensations history** مسجلة عند التغيير (`record_contract_if_changed`, `record_compensation_if_changed`).
- 💡 **ERP:** «عقود تنتهي خلال 30 يوم» موجود لكن يجب ربطه بتنبيهات/تصعيد (موجود جزئياً عبر `ExpiringDocsAlert`).

---

## 10) Redesign Level

**Level 2 — تحسين/ترجمة.** الصفحة ناضجة وظيفياً وأمانياً؛ المطلوب i18n + تنظيف نداءات.

---

## 11) Design A/B + Recommendation

| | **Design A (الحالي)** | **Design B (مقترح)** |
|---|----------------------|----------------------|
| المفاتيح | خام (`hr.savedViews`…) | مترجمة ar/en |
| النداءات | useEffects مكررة (dev) | React Query موحّد |
| الأشرطة | expiring docs + contracts | دمج في «تنبيهات HR» واحدة |
| الراتب | عمود ظاهر | إخفاء اختياري حسب الدور/policy |

**💡 التوصية: Design B** (i18n أولاً).

---

## 12) Features Proposal

1. 💡 **i18n** لمفاتيح HR الناقصة (23 مفتاح).
2. 💡 **تصدير Excel** مع أعمدة مختارة.
3. 💡 **لوحة علىboarding** مرئية (موجود `OnboardingChecklist`).
4. 💡 **تنبيه عقود** قابل للتركيب مع المهام.

---

## 13) Before/After

| الجانب | Before | After (مقترح) |
|-------|--------|---------------|
| المفاتيح | خام | مترجمة |
| النداءات | مكررة (dev) | موحدة |
| الأشرطة | منفصلة | مدمجة |

---

## 14) Scores /10

| البعد | الدرجة | ملاحظة |
|-------|--------|--------|
| الوظيفة | 9/10 | ناضجة |
| UX | 8/10 | جيد |
| الأداء | 7/10 | نداءات مكررة (dev) |
| الأمان | 9/10 | متين |
| i18n | 4/10 | 23 مفتاح ناقص |
| Accessibility | 9/10 | axe 0 |
| **الإجمالي** | **7.5/10** | |

---

## 15) Prioritized Findings

| ID | أولوية | ملخص |
|----|--------|------|
| X-I18N (HR) | 🟠 | 23 مفتاح `hr.*` ناقص → نص خام |
| HR-01 | 🟡 | نداءات مكررة (StrictMode dev) |
| HR-02 | 🟢 | أشرطة تنبيه متقاربة |
| HR-03 | 🟢 | سياسة عرض الراتب لـ accountant |

---

## 16) Implementation Impact

| التغيير | الملفات | الخطورة | التراجع |
|---------|---------|---------|----------|
| X-I18N (HR) | `owner.json` (ar/en) | منخفضة | git revert |
| HR-01 React Query | `HRManagement.tsx`/hooks | متوسطة | git revert |
| HR-02 دمج أشرطة | `HRManagement.tsx` | منخفضة | git revert |

---

## 17) Tests & Rollback

- 🧪 `test_employees_*.py` موجودة (14 ملف) — تغطية جيدة.
- 🧪 اختبار i18n parity يمسك المفاتيح الناقصة.
- 🧪 playwright → لا نص خام في الصفحة.
- **Rollback:** ملفات مصدر → git revert.

---

## 18) Approval Required

> ⛔ **لم يُنفَّذ شيء.** لإصلاح هذه الصفحة وافق على البنود (مثلاً «X-I18N(HR)»).
> نوصي بالأولوية: **X-I18N (HR)** ثم **HR-01**.
