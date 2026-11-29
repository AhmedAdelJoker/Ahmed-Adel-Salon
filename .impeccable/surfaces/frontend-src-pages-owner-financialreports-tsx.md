---
version: 1
slug: "frontend-src-pages-owner-financialreports-tsx"
primary_target: "frontend/src/pages/owner/FinancialReports.tsx"
related_targets: ["frontend/src/features/reports/components/FinancialHero.tsx"]
---

scope: Redesign /owner/financial (Financial Reports) page; Operate mode. Keep every feature and datum; change structure + visual language only.
visitor mode: Operate. Audience: salon Owner / Admin / Accountant on a Windows back-office PC, Arabic RTL default, English LTR supported. Job: read trustworthy money numbers, compare periods, drill in, set target, export/print, schedule reports. Success: scan key totals in seconds, clean hierarchy, no duplication. Constraints: WCAG 2.1 AA, bilingual ar/en, light+dark, logical-property RTL, existing design tokens + components, print support. Must not break useFinancialReports contract or any i18n key.
chosen direction: Clean modern operator dashboard inside existing "Royal OS / Modern Tech" world. Memorable moment: one clear KPI band + primary trend; hero no longer re-duplicates page title; no eyebrow kickers, no gradient text, no forced-dark hero, no glow. Restrained palette, hairline borders, soft elevation, tabular numerals, 150-250ms state motion only.
unresolved: none blocking.

## Direction contract

**THESIS:** The page is a calm operator console, not a marketing hero; it refuses the duplicated title + forced-dark gradient hero-metric template and lets one clean KPI band plus a single primary trend chart lead.

**OWN-WORLD:** Inherits Salon Pro "Royal OS — Modern Tech": IBM Plex Sans Arabic + Alexandria, indigo accent on neutral canvas, semantic tokens (canvas/raised/sunken, content, line, success/danger/warning/info), hairline borders, soft shadows, rounded-2xl panels, tabular figures, logical RTL spacing, light+dark. No new colors, no gradient text, no glass-as-decoration, no eyebrow kicker.

**STORY:** The owner sees the period totals and margin at a glance, filters the range, reads the trend, drills into a day/category/method, checks anomalies and target, sets a monthly target, and exports/schedules/prints — all inside one consistent shell.

**FIRST VIEWPORT:** Page title from shell; then a compact toolbar band (period context + actions: refresh, target, export-all, print); sticky filter bar (presets + date range + auto-refresh); 4-card KPI row + 3-card totals band; collapsible quick-metrics; full-width tab strip; active tab content; drill-down dialog; status footer. Primary action = refresh/export; totals lead. 

**FORM:** Candidate inside established world; no concept tournament (narrow redesign + user pinned "modern global like big sites" + "follow project system"). seed: none (pinned) — user pinned "اعادة تصميم واجهة من اول جديدة يكون مودرن عالمي زي مواقع كبيرة" + "يتمشي مع نظام مشروع"; established Royal OS world kept.

**FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
