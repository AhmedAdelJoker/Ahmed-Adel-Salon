# IMPLEMENTATION BATCH 28 — Rollup freshness policy (OWNER-04)

**التاريخ:** 2026-12-16
**الاعتماد:** قرار المستخدم: **تحديث فوري + مصالحة ليلية + إعادة بناء عند الطلب**.
**النطاق:** خدمة الـ rollups وجدولتها. لا schema ولا migration.

---

## 1) السبب الجذري

`list_daily_rollups` كان يخدم الأيام الماضية من الصف المخزّن مهما تغيّر الدفتر بعد كتابته (إلغاء/تعديل/اعتماد خصم/مصروف متأخر)، بينما الـ KPIs في اللوحة تُحسب live → رقمان متناقضان على نفس الشاشة. كما أن مهمة التحديث كانت تغطي أمس واليوم فقط.

## 2) التصميم

- **تحديث فوري (عند القراءة):** قبل خدمة أي نطاق، استعلامان على أعمدة التواريخ فقط:
  - أقصى كتابة لكل يوم صالوني من `invoices` (created/updated_at) و`expenses` (business/expense date + updated_at).
  - أي صف rollup أقدم من آخر كتابة ليومه يُعاد حسابه. اليوم الحالي يُعاد دائمًا كما كان.
- **مصالحة ليلية:** مهمة cron يومية 03:00 تعيد حساب آخر 30 يومًا بقفل توزيعي.
- **إعادة بناء عند الطلب:** موجودة عبر `GET /reports/...?refresh=true` (تستخدم `force_refresh`) — لم يُضف سطح جديد.

## 3) التغييرات (3 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/services/daily_rollup.py` | `_latest_money_write_by_day` + `_is_stale`؛ تطبيقهما في `list_daily_rollups` و`list_financial_rollups`؛ `reconcile_daily_rollups(days=30)`. |
| `backend/app/main.py` | `scheduled_daily_rollup_reconcile` + مهمة `cron hour=3` (`daily_rollup_reconcile`) مع `job_lock`. المهمة الساعية الحالية (أمس/اليوم) بقيت كما هي. |
| `backend/tests/test_rollup_staleness.py` **(جديد)** | 3 اختبارات: صف قديم يُعاد حسابه عند القراءة بعد فاتورة جديدة؛ صف حديث يُخدم كما هو دون إعادة حساب؛ المصالحة تحدّث نافذة الأيام. |

## 4) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_rollup_staleness.py` | **3 passed** |
| انحدار: `test_daily_summary.py test_phase1_reports_perf.py` | **75 passed** |

## 5) التراجع

```powershell
git checkout -- backend/app/services/daily_rollup.py backend/app/main.py
Remove-Item backend/tests/test_rollup_staleness.py
```
