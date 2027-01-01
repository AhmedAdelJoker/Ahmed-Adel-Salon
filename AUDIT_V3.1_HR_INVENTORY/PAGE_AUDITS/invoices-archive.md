# Page Audit — أرشيف الفواتير (`/invoices/archive`) · ID: `IA-*`

> **READ-ONLY.** لم يُعدَّل أي كود. جميع التوصيات تنتظر موافقتك (`APPROVAL.md`).
> وسوم: ✅ Verified · 🔷 Likely · 🧪 Needs Testing · 💡 Recommendation.

---

## 1) Page Identity

| الحقل | القيمة |
|-------|--------|
| المسار | `/invoices/archive` (+ alias `/invoice-archive`) |
| الأدوار | `ROLES.FRONT_DESK_ACC = ["OWNER","ADMIN","MANAGER","CASHIER","ACCOUNTANT"]` |
| المكوّن | `frontend/src/pages/cashier/InvoiceArchive.tsx` (290 سطر) + `features/invoice-archive/*` |
| العنوان | `أرشيف الفواتير` (h1، ✅ Verified live) |
| الوظيفة | تجميع الفواتير النهائية حسب الشهر، قفل/إعادة فتح الشهر، عرض المسودات، إكمال/حذف مسودة، تصدير PDF. |
| الحالة الحية | 5 أشهر، 36 فاتورة نهائية، 17,628 ج.م، 2 مسودة، 1 شهر مقفل. axe = **1 violation** (IA-01). |

---

## 2) Dependency Map

```
InvoiceArchive.tsx
├── useAuth() → role → canManageArchive (OWNER/ADMIN/MANAGER), canReopenArchive (OWNER/ADMIN)
├── useSalon() → settings (للطباعة الحرارية)
├── features/invoice-archive/
│   ├── hooks/useInvoiceArchive.ts  (الجلب + الإجراءات)
│   ├── components/ArchiveSummaryCards.tsx
│   ├── components/ArchiveToolbar.tsx
│   ├── components/ArchiveInsights.tsx
│   ├── components/MonthArchiveRow.tsx
│   ├── components/CloseReopenDialogs.tsx
│   └── components/DeleteDraftDialog.tsx
├── features/invoices/InvoiceDetailsDialog + printThermalReceipt
└── services/api → /invoices/archive/monthly, /invoices?..., 
                  /invoices/archive/{ym}/drafts, 
                  POST /invoices/archive/monthly/{ym}/close,
                  POST /invoices/archive/monthly/{ym}/reopen,
                  POST /invoices/drafts/{id}/finalize, DELETE /invoices/drafts/{id}
```

**Backend:** `endpoints/invoices.py` — archive/monthly (L1018), close (L1185), reopen (L1255), drafts (L1280), list (L1339), finalize (L1704), delete-draft (L1909). `services/expense_governance.py` — `ensure_month_ready_to_close` (L279), `reopen_month` (L331).

---

## 3) Current State

- ✅ **يعمل وظيفياً:** أشهر مجمعة، توسيع شهر (lazy load فواتير + مسودات)، قفل/إعادة فتح، إكمال/حذف مسودة، تصدير PDF، مقارنة شهرية.
- ✅ **فصل صحيح** بين قفل الشهر (`month_closures`) والفاتورة الملغاة (`is_voided`) — موثّق في الكود (L1023-1026).
- ✅ **قفل الشهر يمنع** المسودات/المصروفات المعلقة (`ensure_month_ready_to_close`).
- 🟠 **IA-01:** كسر تباين لوني (serious) — شارة/نص تحذيري.
- 🟠 **IA-02:** نصوص عربية hardcoded (لا i18n).
- 🟡 **IA-03:** `/invoices/archive/monthly` يُndعى مرتان.

---

## 4) UI/UX

**نقاط القوة:**
- ✅ RTL، تخطيط عمودين (قائمة أشهر + لوحة洞察 لاصقة على xl).
- ✅ بطاقات ملخص + مقارنة شهرية + رسم بياني (آخر 5 أشهر).
- ✅ حالة الشهر واضحة (مفتوح/جزئي/مقفل) مع مهلة إعادة الفتح.
- ✅ Empty states جيدة (لا أشهر / لا نتائج بحث).

**نقاط الضعف:**
- 🟠 **IA-01:** تباين لوني منخفض على `.bg-warning-bg` (شارة «مقفل»/مهلة إعادة الفتح) — axe: serious.
- 🟠 **IA-02:** كل النصوص عربية ثابتة → English mode يبقى عربية.
- 🟡 **IA-03:** نداء مكرر للتحميل الأولي.

---

## 5) Frontend

| البند | الحالة | مرجع |
|-------|--------|------|
| data | `useState` + `api.get` (ليس React Query) | `useInvoiceArchive.ts` L58-116 |
| race guard | `archiveRequest` ref (يتجاهل الاستجابات القديمة) | L86, L97, L102 |
| lazy expand | `toggleExpand` يجلب فواتير الشهر عند التوسيع فقط | L154-178 |
| pagination | `loadMoreInvoices` (skip/limit) | L180-201 |
| permissions UI | `canManageArchive`, `canReopenArchive` | `InvoiceArchive.tsx` L73-78 |
| i18n | ❌ **لا يوجد** — نصوص عربية ثابتة | كل المكونات |
| error handling | ✅ `getApiErrorMessage` + toast + InlineNotice | L104-111 |

**🟡 IA-03:** `loadArchive` في `useEffect` بـ deps مستقرة → StrictMode يضاعفه في dev. 💡 React Query. ✅ Verified (live: 2×) / 🔷 Likely (StrictMode).

---

## 6) Backend

| Endpoint | Gate | الملاحظات |
|----------|------|-----------|
| `GET /invoices/archive/monthly` | `require_cashier_manager_owner_read` | L1018-1021 |
| `POST .../close` | `require_archive_manager` (admin/owner/manager) | L1185-1189 |
| `POST .../reopen` | `require_owner_or_admin` (admin/owner) | L1255-1261 |
| `GET .../drafts` | `require_cashier_manager_owner_read` | L1280-1284 |
| `POST /drafts/{id}/finalize` | `require_cashier_manager_owner_write` | L1704-1710 |
| `DELETE /drafts/{id}` | `require_cashier_manager_owner_write` | L1909-1914 |

**منطق قوي:**
- ✅ `ensure_month_ready_to_close` يمنع القفل إذا توجد مسودات/مصروفات معلقة (L279-328).
- ✅ `reopen_month` مقيد بـ owner/admin + نافذة 30 يوم (`REOPEN_WINDOW`) + سبب ≥3 أحرف + audit atomic (L331-379).
- ✅ `finalize` يستخدم `with_for_update` (PostgreSQL) + idempotency + فحص قفل الشهر + فحص الوردية.
- ✅ bucketing شهري salon-local (L1031-1035) — يحل انزلاق UTC.

**🟢 ملاحظة:** `close` يجمع `total_amount` من كل الفواتير غير المسودة **بما فيها الملغاة** (`is_voided`) — قد يبالغ في إجمالي الشهر المقفل. 🧪 Needs Testing (هل هذا مقصود؟).

---

## 7) Database

- `invoices` (`is_draft`, `is_voided`, `created_at` UTC) + `month_closures` (year, month, closed_at, closed_by, invoice_count, total_amount) + `expense_edit_requests`.
- ✅ فصل واضح بين قفل الشهر وإلغاء الفاتورة.
- 🟢 مراجعة: فهرسة `(is_draft, created_at)` للتجميع الشهري (🧪).

---

## 8) Security

| البند | الحالة |
|-------|--------|
| Authentication | ✅ |
| Authorization | ✅ متطابق UI/API (close=archive_manager، reopen=owner/admin) |
| Month lock | ✅ `month_is_locked` في finalize/waive |
| Idempotency | ✅ في finalize (يمنع الازدواج) |
| Rate limiting | 🟢 غير مطبّق هنا (🧪) |
| Audit | ✅ `log_activity` + `audit_log_atomic` في reopen |

---

## 9) ERP Logic

- ✅ **دورة حياة الشهر:** مفتوح → (لا مسودات/مصروفات معلقة) → مقفل → (owner/admin + ≤30 يوم + سبب) → إعادة فتح.
- ✅ **المسودات:** تُسحب من الشهر المقفل ولا تُقفل مع الأشهر المغلقة.
- 🟢 **ERP:** إجمالي الشهر المقفل يجب أن يستثني الملغاة (أو يوضحهما) — ملاحظة CA/IA.
- ✅ **المقارنة الشهرية** تحسب نسبة التغير عن الشهر السابق.

---

## 10) Redesign Level

**Level 2 — تحسين/ترجمة.** البنية الوظيفية والصلاحيات قوية؛ المطلوب i18n + إصلاح تباين + تنظيف نداءات.

---

## 11) Design A/B + Recommendation

| | **Design A (الحالي)** | **Design B (مقترح)** |
|---|----------------------|----------------------|
| اللغة | عربية ثابتة | i18n كامل (ar/en) |
| التباين | `.bg-warning-bg` منخفض | ضبط ألوان الشارات |
| الجلب | api مباشر (2× dev) | React Query |
| إجمالي الشهر | يشمل الملغاة | يوضح «نهائي/ملغي» منفصلين |

**💡 التوصية: Design B** (ترجمة + تباين + توضيح الإجمالي).

---

## 12) Features Proposal

1. 💡 **i18n** لأرشيف الفواتير (ar/en).
2. 💡 **تصدير Excel** للأرشيف الشهري (حالياً PDF فقط).
3. 💡 **فلترة متقدمة** (نطاق تاريخ/عميل/حالة).
4. 💡 **عرض الفاتورة الملغاة** بوضوح داخل الشهر.

---

## 13) Before/After

| الجانب | Before | After (مقترح) |
|-------|--------|---------------|
| اللغة | عربية ثابتة | ar/en |
| تباين الشارات | serious violation | يحقق 4.5:1 |
| نداء التحميل | 2× (dev) | 1× |
| إجمالي الشهر | نهائي+ملغي | منفصلان/موضح |

---

## 14) Scores /10

| البعد | الدرجة | ملاحظة |
|-------|--------|--------|
| الوظيفة | 9/10 | قوي |
| UX | 8/10 | جيد، تباين |
| الأداء | 7/10 | نداء مكرر |
| الأمان | 9/10 | متين |
| i18n | 2/10 | ❌ hardcoded |
| Accessibility | 6/10 | 1 violation serious |
| **الإجمالي** | **7.0/10** | |

---

## 15) Prioritized Findings

| ID | أولوية | ملخص |
|----|--------|------|
| IA-01 | 🟠 | كسر تباين لوني (serious) |
| IA-02 | 🟠 | نصوص عربية hardcoded |
| IA-03 | 🟡 | نداء `/archive/monthly` مكرر |
| IA-04 | 🟢 | إجمالي الشهر المقفل قد يشمل الملغاة |

---

## 16) Implementation Impact

| التغيير | الملفات | الخطورة | التراجع |
|---------|---------|---------|----------|
| IA-01 تباين | `ArchiveSummaryCards.tsx`/`MonthArchiveRow.tsx` (classes) | منخفضة | git revert |
| IA-02 i18n | كل مكونات `invoice-archive` + `owner.json` | متوسطة | git revert |
| IA-03 React Query | `useInvoiceArchive.ts` | متوسطة | git revert |
| IA-04 إجمالي | `invoices.py` close (L1218-1221) | منخفضة | git revert |

---

## 17) Tests & Rollback

- 🧪 `test_invoice_archive.py` موجود — إضافة: (أ) close يستثني/يشمل الملغاة حسب القصد، (ب) reopen بعد 30 يوم يُرفض.
- 🧪 axe re-run → 0 violations بعد IA-01.
- 🧪 اختبار لغة: تحويل English → لا نصوص عربية في الأرشيف.
- **Rollback:** ملفات مصدر → git revert؛ لا migration.

---

## 18) Approval Required

> ⛔ **لم يُنفَّذ شيء.** لإصلاح هذه الصفحة وافق على البنود (مثلاً «IA-01 + IA-02»).
> نوصي بالأولوية: **IA-01** (a11y) ثم **IA-02** (i18n) ثم **IA-03/IA-04**.
