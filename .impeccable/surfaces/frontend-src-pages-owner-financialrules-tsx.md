---
version: 1
slug: "frontend-src-pages-owner-financialrules-tsx"
primary_target: "frontend/src/pages/owner/FinancialRules.tsx"
related_targets: []
---

scope: single Operate surface, owner financial rules
visitor_mode: Operate
audience: salon owner / manager configuring trustworthy financial policy; Arabic-first RTL, English LTR; Windows back-office PC
job: review today's snapshot + protection status, edit policy toggles & limits, manage payment channels & defaults, inspect the rules change history, then save once (or per section)
action: edit then Save from the sticky dock (Unsaved → Saved), or Save one section; secondary Reload saved / Export / Undo (confirmed); History restore
proof/content: real rule keys, payment methods (cash/card/wallet/instapay/mada), today's revenue/expense/net/discounts (null renders "—"), open shifts, protection checks (saved rules + draft chips), version history rows (actor/reason/diff), live what-if preview
constraints: match Salon Pro "Royal OS / Modern Tech" system; semantic tokens only; logical RTL props; i18n both locales; reuse shared components; WCAG 2.1 AA
chosen_direction: restrained refined settings console — cleaner hierarchy, hairline sections, sticky save dock, segmented tabs; one review ceremony for dock/section/restore saves
memorable_moment: one quiet live "Unsaved changes → Saved" dock with changed-field chips that jump to the exact control
unresolved_decisions: multi-user draft scoping shipped as per-user storage keys; live browser verification pending (browser relay unavailable)

## Direction contract

THESIS: This surface owns *trustworthy policy at a glance*: a calm, dense settings console where every guardrail's state is legible in one scan. Refuses the stock pattern of hero-metric tiles stacked above a wall of identical nested toggle cards.

OWN-WORLD: Established Royal OS / Modern Tech held fixed. Semantic tokens (canvas/card/soft, content-primary/secondary, line, accent + status success/warning/danger), IBM Plex Sans Arabic + Alexandria display, tabular mono numerals, rounded-premium panels, soft elevation. No new palette, face, or material. One signature move: a persistent save-status dock reflecting draft vs saved.

STORY: The owner sees today's snapshot and which protections are on, adjusts policy with instant feedback, manages channels/defaults, checks the audit trail, and commits once with a clear Unsaved→Saved state.

FIRST VIEWPORT: Shell unchanged. PageHeader (title + subtitle + reload/export actions, no kicker); sticky save dock (state, changed chips, reason/approver when gated, Save/Undo); segmented 4-tab bar; Overview = 4 today metrics (capped hint, "—" for failed legs) + protection checklist (open-shifts figure inside); Rules tab opens with the live preview, then hairline-grouped sections with per-section saves; Payments co-locates channels and default; the fourth tab is the rules change history with restore.

FORM: established-world surface round, restrained refined console structure (user-pinned: keep 4 tabs + match project system); code-led Operate. seed:513d5dd5abe3933b. pinned by user words "اعادة تصميم واجهة من اول جديدة يكون مودرن عالمي زي مواقع كبيرة" + "خلي التبويبات الأربعة" + "يتمشي مع نظام مشروع".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
