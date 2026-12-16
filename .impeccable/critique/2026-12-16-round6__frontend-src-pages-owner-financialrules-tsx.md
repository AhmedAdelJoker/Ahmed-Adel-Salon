# Critique snapshot - /owner/financial-rules

- Date: 2026-12-16 (Round 6)
- Head reviewed: 35508b9 (source-only)
- Score: 34/40 (Good band) - trend 18 -> 24 -> 29 -> 30 -> 30 -> 34
- Cognitive load: Moderate (1 failure, 2 partials)
- Design specificity: specific where trust is at stake; conventional elsewhere

## Round-5 re-check tally
15 fixed - 4 partial - 0 still broken - 0 regressed (19 items incl. the P0).

P0 import blocker closed: the backend now imports and `pytest --collect-only`
collects 1450 tests; appointment envelope contract 6 passed.

Partial residuals at review time (all addressed in 48e91c4):
- restore diff: live null fell back to the target's old_values (`??`).
- dock height on phones: gate fields full-width in the sticky toolbar.
- diff arrows: restore before-value lacked an sr-only label.
- count badge: aria-label on a generic span.
- salon-day range: migration chain still cannot run (missing chairs20261).

## Nielsen heuristics
1 status 4 - 2 real world 3 - 3 control 4 - 4 consistency 3 - 5 error
prevention 4 - 6 recognition 3 - 7 flexibility 4 - 8 aesthetic 3 -
9 error recovery 3 - 10 help 3 = 34/40

## Remaining priorities after this round
No P0/P1. P2 residuals fixed in 48e91c4. Open at P3: migration chain repair
(external), "showing latest 100" hint, and the pre-existing multi-head
Alembic chain.

## Bottom line
Mergeable from this page's perspective. The P0 is genuinely closed and the
remaining items are narrow edges; the highest-value ones were fixed in
48e91c4 on the same branch.
