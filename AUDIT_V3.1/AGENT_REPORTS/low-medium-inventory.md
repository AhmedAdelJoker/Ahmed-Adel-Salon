# جرد بنود Low/Medium غير المنفَّذة — V3.1

**التاريخ:** 2026-12-20
**المنهجية:** قراءة التقارير السبعة + `MODERNIZATION_ROADMAP.md` + الدفعات `IMPLEMENTATION_BATCH_*.md` + تقارير الوكلاء. البند يُعدّ منفَّذًا فقط عند إشارة صريحة. لا تعديل أي كود في هذا الجرد.

## العدّ

| الفئة | العدد |
|---|---|
| fix | 66 |
| recommendation | 18 |
| needs-data | 6 |
| refuted | 2 |
| **الإجمالي** | **92** |

## البنود حسب الصفحة

### reception-board (15)
- **fix:** REC-08 (Medium، خطأ استعلام يطمس اللوحة)، REC-09 (Medium، regex هاتف أضيق من الخادم)، REC-10 (Medium، قوائم الحلاقين/إعادة الإسناد)، REC-11 (Medium، المحاسب يكتب عبر بوابة قراءة)، REC-12 (Medium، صلاحية الصفحة غير مفروضة على API)، REC-13 (Medium، لا rate limit على كتابات اللوحة)، REC-14 (Medium، فلتر تصنيف الخدمات عند تغيير اللغة)، REC-15 (Medium، فجوات a11y)، REC-17 (Medium، fast-walkin كـ shop وبلا سجل إنشاء)، REC-18 (Low، رسالة نجاح مضللة)، REC-19 (Low، «اليوم» من توقيت المتصفح)، REC-21 (Low، `any` + حارس إرسال مزدوج).
- **recommendation:** REC-16 (فجوات اختبارات)، REC-20 (تكرار جدول الانتقالات FE/BE)، REC-22 (اختلاف عدادات KPI/الأعمدة).

### pos (6)
- **fix:** POS-13 (Low، تشفير/مسح مخزون الفواتير عند الخروج — أُزيل التوكن فقط)، POS-16 (Low، CHECK على `amount >= 0` وondelete يحتاج migration).
- **needs-data:** POS-17 (SQLite synchronous=NORMAL — قرار بيئة).
- **recommendation:** POS-20 (عقد `POSRecord = any`)، POS-22 (نصوص عربية مضمّنة)، POS-24 (خدمات ميتة/فحص أرقام اليوم).

### appointments (21)
- **fix:** APPT-09، APPT-10، APPT-13، APPT-14، APPT-15، APPT-16، APPT-17، APPT-18، APPT-19، APPT-20، APPT-21، APPT-22، APPT-23، APPT-24، APPT-25، APPT-26، APPT-28، APPT-29 (كلها Medium/Low).
- **needs-data:** APPT-11 (envelope/capacity في `/summary`).
- **recommendation:** APPT-12 (تكرار منطق)، APPT-27 (كود ميت).

### customers (20)
- **fix:** CUST-08، CUST-13، CUST-14، CUST-15، CUST-16، CUST-17، CUST-18، CUST-19، CUST-20، CUST-26، CUST-27، CUST-28، CUST-29، CUST-30، CUST-32، CUST-33.
- **needs-data:** CUST-10، CUST-11، CUST-12.
- **recommendation:** CUST-31.

### invoices (17)
- **fix:** INV-06، INV-09، INV-10، INV-11، INV-12 (يحتاج migration قيد فريد جزئي)، INV-15، INV-16، INV-17، INV-18، INV-19، INV-22، INV-23.
- **recommendation:** INV-13، INV-20، INV-21، INV-24.
- **needs-data:** INV-14 (Decimal→float).

### approvals (10)
- **fix:** APPR-10 (append-only على مستوى DB — migration)، APPR-12، APPR-13، APPR-16، APPR-18.
- **recommendation:** APPR-11، APPR-14، APPR-19.
- **refuted:** APPR-20، APPR-21.

### owner-dashboard (3)
- **fix:** OWNER-28 (CSV formula injection في `DashboardKit.escapeCell`).
- **recommendation:** OWNER-24 (توثيق report_cache)، OWNER-29 (إعادة تسمية البوابة — النوع صُحّح).

## مجموعات التنفيذ المقترحة (بلا تعارض ملفات)

| الدفعة | النطاق | العدد |
|---|---|---|
| G1 | REC المتبقية + APPT + APPR-18 + OWNER-29 (تملك `appointments.py`، `deps.py`، `reception_board.py`) — تُقسَّم خلفية/واجهة | 38 |
| G2 | كل CUST المتبقية | 20 |
| G3 | كل INV المتبقية + CUST-32 (تملك `invoices.py`، `invoiceService.ts`) | 18 |
| G4 | APPR-10/11/12/13/14/16/19 | 7 |
| G5 | POS-13/16/17/20/22 | 5 |
| G6 | OWNER-24/28 | 2 |
| G7 | POS-24 بعد G3 | 1 |

الملفات المتقاطعة التي يجب أن يملكها وكيل واحد: `appointments.py`، `deps.py`، `reception_board.py`، `useAppointments.ts`، `invoices.py`، `invoiceService.ts`، `ApprovalsPage.tsx`، `ar/owner.json`.

## أهم 5 بنود fix
1. **APPT-20** — نطاق الحلاق غائب في مسارات قراءة/تصدير PII.
2. **APPT-13** — المحاسب يكتب على المواعيد عبر بوابة قراءة.
3. **INV-12** — طلبان معلقان لنفس الفاتورة قد يسببان إرجاعًا زائدًا.
4. **CUST-19** — دمج العملاء قد يترك دمجًا جزئيًا.
5. **REC-08** — خطأ استعلام عابر يطمس لوحة الاستقبال كاملة.
