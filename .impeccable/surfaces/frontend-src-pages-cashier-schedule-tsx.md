---
version: 1
slug: "frontend-src-pages-cashier-schedule-tsx"
primary_target: "frontend/src/pages/cashier/Schedule.tsx"
related_targets: []
---

scope: single Operate surface, schedule
visitor_mode: Operate
audience: salon operators (cashier/manager/owner/admin); Arabic-first RTL, English LTR; Windows back-office PC and phone-adjacent use
job: see today's appointments, scan staff, filter/search, switch day/week/list, drag to reschedule, open details, create booking
action: navigate day + view, drag-reschedule, open appointment, new booking
proof/content: appointments, barbers, operating hours, stats (total/confirmed/inProgress/reception/done/cancelled)
constraints: match Salon Pro "Royal OS / Modern Tech"; semantic tokens only; logical RTL props; i18n; reuse shared components; preserve DndContext + views + modal; WCAG 2.1 AA
chosen_direction: cleaner restrained shell; PageHeader (no kicker); stats; toolbar card; day/week/list panel + agenda; direction-agnostic motion
memorable_moment: smooth vertical view cross-fade (RTL-safe), stable layout
unresolved_decisions: none

## Direction contract

THESIS: This surface owns *operating the schedule at a glance* — clean dense calendar + agenda. Refuses the old assembled wrapper: kicker badge, nested ContentPanel padding, horizontal slides that reverse in RTL, scattered motion.

OWN-WORLD: Established Royal OS / Modern Tech fixed. Semantic tokens, IBM Plex Sans Arabic + Alexandria, rounded-premium panels, hairlines, soft elevation. No new palette/face/material. Signature: RTL-safe vertical view cross-fade + stable two-column shell.

STORY: Operator sees snapshot, filters, switches day/week/list, reschedules by drag, reads details, creates booking — same behavior, calmer structure.

FIRST VIEWPORT: Shell unchanged. PageHeader (title+subtitle+actions, no kicker); ScheduleStatsBar; toolbar card; main schedule panel + agenda (xl two-column); DnD + DragOverlay preserved.

FORM: established-world surface redesign inside system; code-led Operate; preserve function; keep day/week/list + agenda + DnD. seed: none (pinned). pinned by user words "متمشي مع نظام مشروع" + "اعادة تصميم واجهة من اول جديدة يكون مودرن عالمي زي مواقع كبيرة" + proceed. Substitution: no structured probe; user instructed to proceed; no full concept-seed page; in-thread direction.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
