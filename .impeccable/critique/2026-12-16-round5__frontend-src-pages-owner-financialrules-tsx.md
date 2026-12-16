# Critique snapshot - /owner/financial-rules

- Date: 2026-12-16 (Round 5)
- Head reviewed: 7cc8fa2 (source-only; the live dev server served another checkout)
- Score: 30/40 (Good band) - flat vs round 4. Trend 18 -> 24 -> 29 -> 30 -> 30
- Cognitive load: Moderate (2 failures: minimal choices, working memory)
- Design specificity: specific where trust matters; conventional elsewhere

## Round-4 re-check tally
13 fixed - 4 partial - 1 still broken - 0 regressed.

Still broken / partial highlights:
- Dock height when gated: the cap was claimed in 7cc8fa2 but not implemented (fixed in round-5 follow-up 769e6df).
- Restore diff: before-value was live, but the key set came from the target
  version's own diff (under-reported keys changed after the target).
- Clamp reporting rewrote the draft before reporting; the save-error path
  re-clamped silently.
- Backend date filter used UTC midnights, not salon days, and created_at has
  no index.

## P0 (merge blocker, branch-wide, not this page)
Backend cannot import at this HEAD: appointments.py imports
AppointmentListEnvelope, which does not exist in app/schemas/appointment.py
(the fix exists only as an uncommitted change in the main tree).

## P2
- Tab switches blocked while dirty by the raw useBlocker (query-string
  navigation treated as leaving the page).
- Restore dialog under-reports what the restore changes.
- Dock height when gated.

## P3
- Load-more could request limit=120 while the backend caps at 100.
- Legacy shared draft readable forever (cross-user adoption).
- Save-error path re-clamps the whole draft.
- Restore minted a token even when no approver was needed; dialog closed on error.
- One global saving state for all sections; unnamed focus target; diff arrows
  hidden from AT; review list clipping; count badge redundancy; dead
  historyCount; UTC-day filter with no created_at index; payroll as-of loaded
  every row; server-side payment coherence; CSV exports loaded rows only.

## Bottom line
The two P1 ceremony regressions are genuinely fixed and pinned by page-level
tests, and most of the P2/P3 batch shipped. R5 stays at 30/40 because the
dock-height fix was missing, the restore diff was incomplete and the blocker
predicate was too broad - all three addressed in 769e6df, together with the
cheap P3s.
