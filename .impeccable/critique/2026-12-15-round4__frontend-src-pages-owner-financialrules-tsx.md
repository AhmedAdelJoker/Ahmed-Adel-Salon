# Critique snapshot - /owner/financial-rules

- Date: 2026-12-15 (Round 4)
- Head reviewed: 8575070 (before the ceremony-restore commits)
- Score: 30/40 (Good band) - trend 18 -> 24 -> 29 -> 30
- Cognitive load: Moderate (2 failures: minimal choices, working memory)
- Design specificity: specific where trust matters, conventional elsewhere

## Round-3 re-check tally
8 fixed - 5 partial - 4 still broken (three of them regressions introduced by the
final commit 8575070, where an external rewrite reverted earlier fixes).

## P1 issues
1. Sensitive-save review lost the saved -> draft values (labels only).
2. Undo discarded the whole draft without confirmation (Reload asked, Undo did not).

## P2 issues
- Draft storage no longer user-scoped (storageUserId wiring lost).
- Section saves had no in-flight state (saving prop not passed), double-submit races.
- Reload saved enabled during a save.
- Restore dialog diffed the target version's own old_values, not live current -> target.
- Silent clamping across unrelated drafts before every save.
- Dock can grow tall when gated (uncapped chips, full-width gate fields on mobile).
- Approver password autocomplete inconsistent (current-password vs off).

## P3 issues
- History badge aria label repeated the count ("2 2 versions").
- History filter inputs 40px tall.
- Preview duplicated on Overview and Rules.
- No tests covered the regressed behaviors (33-test suite stayed green).
- History CSV lacked a formula-injection guard.
- Arabic plural coverage only had _one forms.
- Default-payment chip had no focus target.
- Dead undoConfirm i18n keys after the undo dialog was removed.
- Backend history date filter used func.date(created_at), defeating the index.
- ?tab=overview written into the URL on first load.

## Bottom line
Genuine +1 from breadth of polish and honest copy, but the final commit regressed
the two P1-sensitive pieces of the approval ceremony and three P2 safeguards.
Highest-value next step: restore the 1d62edc/766e65b behaviors and add tests
that would have caught their removal.

## Follow-up (this branch)
- 203023e restored all six regressed behaviors + page-level regression tests.
- 7cc8fa2 closed the remaining P2/P3 batch.
