# IMPLEMENTATION BATCH 34 — جولة Low/Medium الشاملة + التخزين الآمن في Electron + التقارير المعمارية

**التاريخ:** 2026-12-20/21
**الاعتماد:** طلب المستخدم «اعملهم مع استخدم وكلاء».
**النطاق:** الصفحات السبع (بقايا Low/Medium)، Electron (تخزين التوكنات)، وثائق معمارية/تصميمية، وثلاثة migrations مؤجلة.

---

## 1) الجرد المرجعي

`AUDIT_V3.1/AGENT_REPORTS/low-medium-inventory.md`:

| الفئة | العدد |
|---|---|
| fix | 66 |
| recommendation | 18 |
| needs-data | 6 |
| refuted | 2 |

## 2) الدفعات المنفّذة (وكلاء متوازون، كل واحد بملفات ميزته)

| الدفعة | النطاق | الحصيلة |
|---|---|---|
| G1a | الاستقبال والمواعيد — خلفي | REC-09/10/11/12/13/17/20*، APPT-10/12/13/14/15/18/20/22/24/26/28/29 — 140+123+45+25+29+18 اختبارًا ناجحًا، وملف جديد `test_reception_appointments_backend_hardening.py` |
| G1b | الاستقبال والمواعيد — واجهي | 17 معرّفًا fixed (REC-08/09/10/14/15/18/19/21/22، APPT-09/16/17/19/21/23/25/26/28)، REC-20 مؤجل (يحتاج توليد مصدر واحد Python/TS) |
| G2 | العملاء | CUST-08/13/14/15/16/17/18/19/20/26/27/28/29/30/32/33 fixed، CUST-31 جزئي، CUST-10/11/12 needs-data |
| G3 | الفواتير + CUST-32 | INV-06/09/11/15/16/17/18/19/22/23 fixed، INV-20/21/24 توصيات، INV-10 (PDF) + INV-12 (كودي) + CUST-32 جزئي — الباقي وثّق كـ migrations |
| G4 | الموافقات | APPR-12/13/16/18 fixed، APPR-10 (حارس ORM) + APPR-11/14/19 توصيات، APPR-20/21 مدحوضان |
| G5 | الـ POS | POS-13 (خزنة AES-GCM بمفتاح غير قابل للتصدير)، POS-16 (حارس كودي)، POS-20 جزئي، POS-22 fixed، POS-14/15/18/21/23 refuted، POS-17 needs-data، POS-24 مؤجل |

## 3) Electron — التخزين الآمن للتوكنات

- `electron-main.cjs`: `safeStorage` (DPAPI على Windows) + معالجات `secure-token-get/set/clear`، التخزين في `userData/auth-session.bin`، تحقق من الحمولة (نص، حد 8192)، و`{ok:false, reason:'unavailable'}` عند غياب التشفير، بدون أي تسجيل للتوكنات.
- `electron-preload.cjs`: `electronAPI.secureTokenStore` عبر contextBridge.
- `src/lib/auth/electronTokenStore.ts` (جديد): ذاكرة متزامنة للـ interceptor + تحميل غير متزامن + ترحيل لمرة واحدة من localStorage + fallback آمن عند غياب الجسر.
- `api.ts`, `AuthContext.tsx`, `TwoFactorPanel.tsx`, `SocketContext.tsx`: وضع `file://` لم يعد يقرأ/يكتب التوكنات في localStorage (وضع الويب بالكوكيز لم يتغير).
- 8 اختبارات وحدية جديدة. لا يمكن تشغيل Electron في هذه البيئة — التحقق بالـ mock و`tsc`.

## 4) المراجعات المؤجلة (Alembic)

السلسلة: `hidesal20261 → invadj20261 → paychk20261 → apponly20261`.

| المراجعة | المحتوى |
|---|---|
| `invadj20261_pending_adjustment_unique` | فهرس فريد جزئي `uq_invoice_adjustment_pending` حيث `status='pending'` (SQLite/Postgres where) + إيقاف واضح عند وجود تكرارات |
| `paychk20261_invoice_payments_check` | `CHECK (amount >= 0)` و`shift_id` FK باسم ثابت `ondelete=SET NULL` عبر batch mode |
| `apponly20261_approval_events_append_only` | triggers تمنع UPDATE/DELETE على `approval_events` (Postgres + SQLite) |

التحقق: نسخة SQLite مؤقتة (upgrade → downgrade → upgrade)، و`alembic check` بلا drift، وعنقود Postgres مؤقت: `test_postgres_migration_chain.py` **11 passed** + إثبات سلوكي للـ trigger والـ CHECK و`SET NULL`، و49 اختبار pytest مستهدف. القاعدة الأصلية لم تُلمس.

## 5) التقارير المعمارية المستقلة

- `AUDIT_V3.1/ARCHITECTURE_REVIEW.md` — 417 سطرًا، 20 ملاحظة ARCH-01..20 بأدلة `file:line` وخريطة الطبقات والتوصيات.
- `AUDIT_V3.1/DESIGN_SYSTEM_PROPOSAL.md` — 366 سطرًا، 20 فجوة DS-01..20، جدول التوكنات، عقود المكونات، RTL، التباين المحسوب، وخطة تبني D1–D7.

## 6) إصلاحات جانبية خارج الدفعات

- `PremiumHome.tsx` (ملف جديد غير متتبَّع): `UserRound` غير موجود في lucide-react 0.292 → استُبدل بـ `User`.
- `ArchiveFilterPanel.tsx`: نوع `ArchiveFilters` يُستورد من مصدره (`archiveFilters`) بدل hook لا يعيد تصديره.
- `lib/print/receipt.ts`: نافذة الطباعة تُفتح قبل أي `await` (INV-10 المتبقي للطباعة الحرارية) مع إغلاقها لو فشل QR.
- `DashboardKit.escapeCsvCell`: حماية CSV formula injection (OWNER-28) + `dashboardCsv.test.ts`.
- `test_expense_edit_approval.py`: مسح كوكي الجلسة قبل فحص «بدون اعتماد» (403→401).

## 7) التحقق النهائي (بنفسي)

| الفحص | النتيجة |
|---|---|
| pytest (17 ملفًا لدفعات اليوم) | **167 passed** |
| vitest (31 ملفًا لدفعات اليوم) | **259 passed** |
| `npx tsc --noEmit` | نظيف (exit 0) |
| axe حي: extra-pages + owner (3 مقاسات) + narrow (2 مقاسين) | **9 passed**، صفر مخالفات، صفر تمرير أفقي |

## 8) المتبقي بصدق

- **needs-data (6):** POS-17 (قرار بيئة SQLite)، APPT-11، CUST-10/11/12، INV-14.
- **توصيات مؤجلة:** REC-20 (مصدر واحد لتوليد انتقالات Python/TS)، INV-13 (إرجاع جزئي — يعتمد على قرار منتج).
- **مكتمل في جولة لاحقة من نفس الدفعة:** APPT-27، CUST-31 (أقسام 360°)، POS-20، POS-24، OWNER-24، OWNER-29 — عبر وكلاء مع تقارير `AGENT_REPORTS/{dead-code-naming-cleanup,customer-360-details,pos-maintainability-cleanup}.md`، والتحقق: `tsc` نظيف، 0 `any` في نطاق POS، و51 اختبارًا مستهدفًا ناجحًا.
- **Electron runtime:** لم يُشغَّل هنا؛ يحتاج تحققًا يدويًا على سطح مكتب Windows.
- `member_public` (موقع العملاء) خارج نطاق الصفحات السبع ولم يتغير.

## 9) التراجع

كل وكيل دوّن تراجعه في تقريره (`AGENT_REPORTS/*.md`). المراجعات تُراجع بـ `alembic downgrade hidesal20261` (مختبَر على SQLite وPostgres). لا تغييرات حزم.
