---
version: 1
slug: "frontend-src-pages-owner-cashbox-tsx"
primary_target: "frontend/src/pages/owner/Cashbox.tsx"
related_targets: ["frontend/src/features/cashbox/components/CashboxMonthlyReport.tsx"]
---

## Direction contract

**THESIS:** The vault is not a stack of cards; it is a shade card — a neutral zone ramp with one translucent comparison sheet. Refuse the hero-metric-plus-tiles arrangement and make the frozen month a physical layer over the live one.

**OWN-WORLD:** A neutral eleven-step ramp from canvas to content, hairline rules, one workhorse sans and tabular mono for every figure. One accent marks the active month; success/danger/warning carry state only. The comparison sheet is translucent by function, never as decoration. With copy removed, the stepped shade rail and the lifted sheet still say "approved vs live".

**STORY:** The owner sees where the month sits on the ramp, lifts the approved sheet to compare against live movement, and reads the cross-hatched variance before approving or correcting anything.

**FIRST VIEWPORT:** Shell unchanged. Filter toolbar; vault console as a zone ramp with opening/in/out/closing marked on one baseline; monthly statement led by the stepped shade rail with the current shade extended and the translucent approved sheet over the live figures; daily swatch strip and type/method legend tables below. The ledger is entered through one FULL-WIDTH filter toolbar placed directly above the table — period, direction, payment method, type, search and result count in a single row that spans the page; the narrow side filter panel is removed. Primary action is the sheet-lift comparison beside the month selector.

**FORM:** Candidate 6 of 7, grounded in the salon's colour-swatch tradition. seed:05c62b7e83e334b3.

**FINISH:** rebuilt on the shade-card contract (zone ramp hero, stepped month shade rail, translucent approved-vs-live sheet, daily swatch/legends, full-width ledger toolbar). Real viewport rasters captured via `impeccable shot` at `.impeccable/review/desktop.png` (1440x900) and `.impeccable/review/mobile.png` (390x844). Finish reviewer returned PASS WITH NOTES; actionable notes addressed (scroll-region a11y, filter aria labels, variance/PDF i18n, comparison role/contrast muting, unused prop cleanup, unified filter toolbar component/style).
