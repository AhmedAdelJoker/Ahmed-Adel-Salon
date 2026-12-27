# UI/UX AUDIT — عرضي عبر الصفحات الست

> READ-ONLY. التفاصيل لكل صفحة في `PAGE_AUDITS/*.md` (قسم UI/UX).

---

## 1) الحالة العامة (Live Evidence)

| الصفحة | h1 | RTL | المحمول | axe violations | مفاتيح خام |
|--------|-----|-----|---------|----------------|------------|
| Customers Archive | ✅ `أرشيف العملاء` | ✅ | ✅ لا فيض | 0 | لا |
| Invoices Archive | ✅ `أرشيف الفواتير` | ✅ | ✅ | **1 (serious)** | لا (لكن hardcoded AR) |
| Manager HR | ✅ `إدارة الموارد البشرية` | ✅ | ✅ | 0 | **نعم** |
| HR Archive | ✅ `أرشيف الموظفين` | ✅ | ✅ | 0 | لا |
| Attendance | ✅ `الحضور والانضباط` | ✅ | ✅ | 0 | **نعم** |
| Inventory | ✅ `المخزون` | ✅ | ✅ | 0 | لا (fallback) |

**المصدر:** `evidence/live/live-audit-summary.json` + لقطات `*-desktop.png` / `*-mobile.png`. ✅ Verified.

---

## 2) نقاط القوة المشتركة

- ✅ **RTL متسق** (`dir="rtl"`، `ms-`/`me-`/`ps-`/`pe-` logical properties).
- ✅ **ثابت فاتح** (`documentElement.className = light`) مع دعم داكن (زر تبديل).
- ✅ **تجاوب محمول** جيد — لا فيض أفقي في أي صفحة (390×844).
- ✅ **aria-labels** واسعة الاستخدام (أزرار أيقونية، مناطق busy/live).
- ✅ **Empty states** تعليمية في أغلب الصفحات.
- ✅ **ConfirmDialog** لكل إجراء خطير.
- ✅ **تصميم متسق** (PremiumCard/PageHeader/PageShell/Badge).

---

## 3) المشاكل (مرتبة)

### 🟠 مفاتيح i18n خام (HR + Attendance)
- `hr.contractsSoonFilter`, `hr.savedViews`, `hr.exportCsv`, `hr.documentState`…
- `attendance.tabRecords`, `attendance.tabFinancial`, `attendance.statusAll`, `attendance.yesterdaySummary`, `attendance.savedViews`, `attendance.exportCsv`, `attendance.noRecordsForFilter`…
- **الأثر:** واجهة مكسورة لغوياً. (X-I18N / ATT-01)
- ✅ Verified (live).

### 🟠 كسر تباين لوني (Invoices Archive)
- `.bg-warning-bg` + `span[dir="ltr"]` — axe: **serious**. (IA-01)
- ✅ Verified (axe).

### 🟠 نصوص عربية hardcoded (Invoices Archive)
- كل مكونات أرشيف الفواتير بلا i18n → English mode يبقى عربية. (IA-02)
- ✅ Verified (كود).

### 🟡 تكرار بطاقات إحصائية (Customers Archive)
- «إجمالي الأرشيف» = «نتائج البحث» (نفس `totalCount`). (CA-04)
- ✅ Verified.

### 🟡 رسالة خطأ تفقد التفاصيل (Customers Archive)
- الاستعادة تعرض رسالة عامة بدل `detail`. (CA-05)
- ✅ Verified.

### 🟢 كثافة معلوماتية (Attendance)
- 4 مناطق + تبويبات فرعية — تحتاج onboarding. (ATT-03)
- 🔷 Likely.

### 🟢 «الكل» chip لا يساوي النتائج (Inventory)
- chip «الكل» = 5 (مصنف) بينما النتائج = 7. (INV-05)
- 🧪 Needs Testing.

---

## 4) إمكانية الوصول (Accessibility)

| البعد | الحالة |
|-------|--------|
| axe violations | 5/6 صفحات = 0؛ Invoices = 1 (serious) |
| aria-labels | ✅ واسعة |
| keyboard nav | ✅ (أزرار، dialog، tablist) |
| focus rings | ✅ (`FOCUS_RING` متسق) |
| color contrast | 🟠 IA-01 (warning-bg) |
| RTL a11y | ✅ |
| `aria-busy`/`aria-live` | ✅ في المخزون/الحضور |

---

## 5) التجاوب (Responsive)

- ✅ جميع الصفحات بلا فيض أفقي على 390×844.
- ✅ جداول → كروت على المحمول (Inventory/HR).
- ✅ شريط أوامر/فلترة يلتف (`flex-wrap`).
- 🟢 بعض الجداول كثيفة الأعمدة على المحمول (HR/Inventory) — قابل للتحسين (🟡).

---

## 6) التوصيات (💡)

1. **X-I18N** (مفاتيح HR + Attendance) — الأعلى قيمة.
2. **IA-01** تباين + **IA-02** ترجمة أرشيف الفواتير.
3. **CA-04/CA-05** بطاقات + رسائل خطأ.
4. **ATT-03** onboarding للحضور.
5. **INV-05** «الكل» chip.
6. 🟢 مراجعة كثافة جداول المحمول.

---

## 7) ملخص الدرجات (UX)

| الصفحة | UX /10 |
|--------|--------|
| Customers Archive | 7 |
| Invoices Archive | 8 (يُخفّض بسبب i18n/تباين) |
| Manager HR | 8 |
| HR Archive | 8 |
| Attendance | 7 |
| Inventory | 8 |

> التفاصيل في `PAGE_AUDITS/*.md` (Scores + Design A/B).
