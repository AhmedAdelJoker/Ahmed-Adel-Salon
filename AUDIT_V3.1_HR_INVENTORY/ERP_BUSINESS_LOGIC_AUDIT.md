# ERP BUSINESS LOGIC AUDIT — عرضي

> READ-ONLY. التفاصيل لكل صفحة في `PAGE_AUDITS/*.md` (قسم ERP Logic).

---

## 1) دورة حياة الموظف (HR)

```
active ──(suspend/return)──> suspended
   │                              │
   └──(archive)──> resigned ──────┘
                      │
            (restore)→ active   (purge)→ حذف (فقط بلا تاريخية)
```

- ✅ archive يسجّل `archived_at/reason/by` + يغلق login + audit atomic.
- ✅ purge يرفض إذا توجد payroll/presence/penalty (409).
- ✅ restore يعيد المفاتيح (show_in_pos/booking) كما كانت.
- 🔷 **ملاحظة:** restore يعيد إلى `active` دائماً (قد يتجاهل «موقوف سابقاً») — HRA-03.

---

## 2) دورة حياة الفاتورة/الشهر (Invoices Archive)

```
draft ──(finalize)──> final ──(month close)──> [month locked]
                                              │
                              (reopen ≤30d, owner/admin, reason)──> [month open]
```

- ✅ قفل الشهر يمنع: المسودات، المصروفات المعلقة، طلبات التعديل.
- ✅ `month_closures` منفصل عن `is_voided` (فاتورة ملغاة ≠ شهر مقفل).
- ✅ إعادة فتح مقيدة (owner/admin + 30 يوم + سبب ≥3 + audit atomic).
- 🟢 **ملاحظة:** إجمالي الشهر المقفل قد يشمل الملغاة — IA-04.

---

## 3) دورة الحضور/الجزاءات (Attendance)

```
punch ──> apply_punch (state machine + late policy) ──> presence_log
                                  │
                                  └──> attendance_penalty (auto) ──> payroll deduction
                                        │
                              (waive PIN / edit) ──> month lock يجمّد
```

- ✅ كل الكتابة عبر `apply_punch` (يدوي/بصمة/استيراد) — لا ازدواج.
- ✅ PIN إلغاء الغرامة: hash + lockout + rate limit.
- ✅ `month_is_locked` يمنع تعديل الأشهر المقفلة.
- ✅ معدل الحضور يحسب على المجدولين (لا المتواجدين) — صحيح.
- ✅ الغرامة من الـ backend (يتفق مع payroll).

---

## 4) دورة المخزون (Inventory)

```
create (qty 0) ──> add-stock (توريد) ──> on shelf (active)
                        │
            sessions/remove-stock ──> استهلاك
                        │
            adjust-stock (تسوية) ──> _sync_shelf_state
                        │
            qty == 0 ──> archived (تلقائي)
```

- ✅ `_sync_shelf_state` يوازن `is_archived`/`is_active` مع المخزون الفعلي.
- ✅ optimistic locking (version) + SKU 409.
- ✅ `_unit_cost_of` يحسب بالعبر pack weights (يتجنب قسمة SQLite).
- ✅ `_require_management` على الحساس (توريد/أسعار/أرشفة/تسوية).
- 🟢 **ملاحظة:** إنشاء منتج بلا `_require_management` — INV-03 (سياسة).

---

## 5) دورة العميل (Customers Archive)

```
active ──(soft delete)──> archived (is_deleted=True)
                              │
                    (restore)→ active   (purge)→ حذف نهائي
```

- ✅ bulk purge يتحقق من السجلات المرتبطة (207).
- 🔴 **CA-02:** purge الفردي لا يفحص `is_deleted` (يثقب الضمان).
- 🔴 **CA-01:** PII في السجلات.

---

## 6) الربط المالي (Cross-ERP)

- ✅ جزاءات الحضور → خصم في payroll.
- ✅ رواتب الموظفين → `GET /employees` (view_employees، مقصد للمحاسب).
- ✅ `/payroll/expected-net` → ملف الموظف (لكن EMP-01 سلوك صامت).
- ✅ قيمة المخزون/التكلفة → insights + طلبات شراء.

---

## 7) المشاكل المنطقية

| ID | أولوية | ملخص |
|----|--------|------|
| CA-02 | 🔴 | purge بدون فحص is_deleted |
| HRA-03 | 🟢 | restore → active دائماً |
| IA-04 | 🟢 | إجمالي الشهر المقفل قد يشمل الملغاة |
| INV-03 | 🟢 | إنشاء منتج بلا _require_management |
| EMP-01 | 🟡 | expected-net إعادة توجيه صامت |

---

## 8) الحكم

> المنطق ERP **ناضج ومترابط** (cycles صحيحة + audit + locks). المشاكل مركزة في ثغرة CA-02 + ملاحظات سلوكية صغيرة.
