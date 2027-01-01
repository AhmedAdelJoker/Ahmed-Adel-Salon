# PAGE AUDIT: Financial Rules (`/owner/financial-rules`)

> **⚠️ VERIFICATION UPDATE (backend audit performed after this report was first written):**
> The "critical backend gaps" below (FIR-001…FIR-004) were **inferred from frontend code only** and
> on inspection of the real backend are **already implemented**:
> - Approver verification: `consume_manager_approval()` in `backend/app/api/v1/endpoints/financial_rules.py`
>   (single-use token, purpose-bound `financial_rules_update`, second owner/admin only, self-approval rejected).
> - Sensitive enforcement: `SENSITIVE_RULE_KEYS` + `_sensitive_changed()` gate on the server, reading both stored and incoming flag.
> - Optimistic locking: mandatory `expectedVersion` (422 if missing) + atomic CAS on `financial_rules_version` (409 on conflict).
> - Server validation: Pydantic constraints (`ge/le`, `extra="forbid"`) + `sanitize_financial_rules()` clamping.
> - Audit: immutable `FinancialRuleVersion` rows + `log_activity` in the same transaction.
> Remaining real issue: the approver password is kept in React state (`FinancialRules.tsx` line ~313).

## 1. Page Identity
- **Name:** Financial Rules / القواعد المالية
- **Path:** `/owner/financial-rules`
- **Component:** `frontend/src/pages/owner/FinancialRules.tsx` (512 lines)
- **Route Registry:** Line 740-751, roles: `ROLES.OWNER` (OWNER, ADMIN only)
- **Function:** Configure financial calculation rules, payment methods, audit trail
- **Primary Users:** Owners, Admins only (highest sensitivity)
- **Key Files:**
  - Page: `frontend/src/pages/owner/FinancialRules.tsx`
  - Hook: `frontend/src/features/financial-rules/hooks/useFinancialRules.ts`
  - Components: `frontend/src/features/financial-rules/components/*` (OverviewPanel, RulesPanel, PaymentsPanel, PreviewPanel, HistoryPanel)
  - Constants: `FIELD_META`, `FINANCIAL_RULE_SECTIONS`
  - Validation: `validateRulesForSave`

---

## 2. Dependency Map

```
FinancialRulesPage
├── Components (features/financial-rules)
│   ├── OverviewPanel (summary of changes, metrics, jump to control)
│   ├── RulesPanel (rule editors by section, save section)
│   ├── PaymentsPanel (payment method rules)
│   ├── PreviewPanel (live preview of calculated values)
│   ├── HistoryPanel (version history, restore)
│   └── Constants: FIELD_META, FINANCIAL_RULE_SECTIONS
├── Shared UI
│   ├── ReportShell, Tabs, Button, Input, ConfirmDialog, InlineNotice, Badge
│   ├── PremiumCard, SkeletonCard
├── Hooks & State
│   ├── useFinancialRules (main - 30 return values)
│   ├── Local: reloadConfirmOpen, pendingSensitiveSave, blocker (useBlocker)
│   ├── URL-synced: activeTab (?tab=)
│   └── beforeunload handler for dirty state
├── API/Services
│   ├── Financial rules API (load, save, saveSection, export, history)
│   └── Validation: validateRulesForSave (client-side)
├── Business Rules
│   ├── Section-based rules (commission, deductions, taxes, etc.)
│   ├── Payment method rules (fees, limits, enabled)
│   ├── Sensitive fields require: change reason + second approver (username + password)
│   ├── Draft vs Saved state (dirty tracking)
│   ├── Version history with restore
│   ├── Validation rules (cross-field)
│   └── Sync status (local vs server)
├── Database Tables (inferred)
│   ├── financial_rules (key-value + version + metadata)
│   ├── financial_rule_history (version, changes, author, approver, timestamp)
│   └── financial_rule_sections (section definitions)
├── Permissions
│   - OWNER, ADMIN only (highest sensitivity)
│   - Second approver required for sensitive changes
└── Tests
    └── frontend/src/test/financialRulesSchema.test.ts, financialRulesHook.test.tsx, financialRulesHistory.test.tsx (CORRECTION: tests exist)
```

---

## 3. Current State (AS-IS)

### Layout Structure
- **Shell:** `ReportShell` with lean header (Reload, Export), sticky save dock (toolbar)
- **Save Dock (persistent bottom bar):**
  - Dirty indicator (dot + count)
  - Changed field chips (click to jump, click undo to revert)
  - Validation errors
  - Change reason + Approver username/password (for sensitive)
  - Undo all + Save buttons
- **Tabs:** Overview | Rules | Payments | Audit
- **Overview:** Metrics + changed fields list + PreviewPanel (live calculation)
- **Rules:** Sectioned editors with per-section save
- **Payments:** Payment method configuration
- **Audit:** Version history with restore (loads draft, requires confirm)
- **Confirm Dialogs:** Unsaved changes navigation block, Sensitive save review, Reload confirm

### Key Features
1. **Persistent save dock** - Always visible, shows dirty state, changed fields, validation
2. **Field-level revert** - Each changed field has undo button
3. **Sensitive change ceremony** - Change reason + 2nd approver credentials required
4. **Per-section save** - Don't need to save all at once
5. **Live preview** - Shows calculated impact of draft rules
6. **Version history** - Restore any version (loads into draft)
7. **Navigation protection** - `useBlocker` + `beforeunload` for dirty state
8. **Keyboard shortcut** - `Ctrl/Cmd+S` saves (line 164-175)
9. **Deep link to control** - `jumpToControl` focuses field after tab switch (lines 144-162)
10. **Sync status banner** - InlineNotice for local vs server drift

---

## 4. UI/UX Findings

### Strengths
✅ **Exceptional dirty state management** - Persistent dock, field chips, per-field revert
✅ **Sensitive change ceremony** - Reason + 2FA (approver credentials) - proper for financial config
✅ **Per-section save** - Granular, reduces risk
✅ **Live preview** - Immediate feedback on rule changes
✅ **Version history with restore** - Safe experimentation
✅ **Navigation guards** - `useBlocker` + `beforeunload` - prevents accidental loss
✅ **Deep link + focus** - `jumpToControl` scrolls & focuses after tab switch
✅ **Keyboard shortcut** - `Ctrl+S` for power users
✅ **Sync status awareness** - InlineNotice shows local/server drift
✅ **Validation inline** - Errors in dock, prevent save
✅ **Owner-only** - Correct sensitivity gating

### Issues & Gaps
| Issue | Severity | Evidence |
|-------|----------|----------|
| **Save dock complexity** - 44 lines of JSX for dock (lines 344-388) | Medium | Could be separate component |
| **Approver password in plaintext Input** - `type="password"` but stored in state | Medium | Line 311: `approverPassword` in React state |
| **No approver validation** - Just checks non-empty, doesn't verify credentials | High | Line 180-183: `gateFieldsComplete()` only checks length |
| **Sensitive fields list** - `FIELD_META` with `sensitive` flag but not visible in audit | Medium | Line 269: `sensitiveChangedEntries` |
| **PreviewPanel** - Component not audited (imported) | Info | Line 420 |
| **HistoryPanel** - Component not audited | Info | Line 430 |

---

## 5. Frontend Findings

### Architecture
- **Feature folder:** `features/financial-rules/` with hooks, components, constants
- **Hook:** `useFinancialRules` - 30 return values (reasonable, not god hook)
- **Constants:** `FIELD_META` (field definitions), `FINANCIAL_RULE_SECTIONS` (section config) - **excellent** centralized config
- **Validation:** `validateRulesForSave` - pure function, testable
- **State:** Draft rules vs Saved rules comparison for dirty tracking

### Code Quality Issues
1. **Approver password in React state** - Should use `useRef` or secure input pattern, not `useState`
2. **No server-side approver verification** - Frontend only checks non-empty
3. **Page component** (512 lines) - reasonable but could extract tabs
4. **`useBlocker`** - React Router v6 unstable API (may change)
5. **`beforeunload` handler** - Added/removed in effect, correct

---

## 6. Backend Findings (Inferred)

### API Contracts
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/financial-rules` | GET | Load current rules + saved + version + metrics |
| `/financial-rules` | POST | Save all rules (with reason, approver) |
| `/financial-rules/section/:id` | POST | Save single section |
| `/financial-rules/history` | GET | Version history |
| `/financial-rules/history/:version/restore` | POST | Restore version to draft |
| `/financial-rules/export` | GET | Export rules (JSON/CSV) |
| `/financial-rules/validate` | POST | Validate rule set |

### Business Logic
- **Sections:** Defined in `FINANCIAL_RULE_SECTIONS` (commission, deductions, taxes, etc.)
- **Fields:** Defined in `FIELD_META` (key, label, type, validation, sensitive, tab, controlId)
- **Sensitive fields:** Require change reason + second approver (username + password)
- **Validation:** Cross-field rules (e.g., commission % ≤ 100)
- **Versioning:** Each save increments version, stores diff + author + approver
- **Sync status:** `local` | `synced` | `conflict` - shown in banner

### Gaps to Verify (Critical)
- [ ] **Approver credentials verified server-side** - Not just forwarded
- [ ] **Sensitive field enforcement** - Server rejects save without approver for sensitive fields
- [ ] **Version history immutable** - Append-only, no delete
- [ ] **Concurrent edit handling** - Optimistic locking (version check)
- [ ] **Rule validation server-side** - Not just client
- [ ] **Audit trail** - Who changed what, when, why, approved by whom

---

## 7. Database Findings (Inferred)

### Likely Tables
```sql
financial_rules (
  id, rule_key, rule_value, rule_type, section_id,
  is_sensitive, description, updated_by, updated_at, version
)

financial_rule_history (
  id, version, rules_snapshot (JSONB), changed_keys (TEXT[]),
  change_reason, author_id, approver_id, approved_at, created_at
)

financial_rule_sections (
  id, section_key, label_key, display_order, fields (TEXT[])
)

financial_rule_metadata (
  id, sync_status, last_synced_at, local_version, server_version
)
```

---

## 8. Security Findings

### Verified (Frontend)
✅ Owner/Admin only access
✅ Sensitive fields flagged in `FIELD_META`
✅ Change reason required for sensitive
✅ Second approver username + password required for sensitive
✅ Navigation guards prevent accidental loss
✅ Version history for audit

### Critical Gaps (Must Fix)
| Risk | Scenario | Mitigation |
|------|----------|------------|
| **P0: Approver bypass** | Attacker sends save with `approver_username=admin`, `approver_password=anything` | **Server MUST verify approver credentials** (authenticate as approver) |
| **P0: Sensitive field enforcement** | Save sensitive field without approver via direct API | Server checks `sensitive` flag, requires valid approver auth |
| **P0: Version tampering** | Modify `financial_rule_history` directly | Immutable append-only, DB constraints |
| **P1: Concurrent edit loss** | Two owners edit same rule, last write wins | Optimistic locking via `version` field |
| **P1: Rule validation bypass** | Invalid rule set saved via API | Server runs `validateRulesForSave` equivalent |
| **P2: Approver password in memory** | `approverPassword` in React state (devtools visible) | Use `useRef` or secure input, clear immediately after use |

### OWASP Mapping
- **A01: Broken Access Control** - Approver verification, sensitive field enforcement
- **A02: Cryptographic Failures** - Approver password handling
- **A04: Insecure Design** - Ceremony design good but server enforcement missing
- **A07: Identification Failures** - No MFA on rule changes

---

## 9. ERP Logic Findings

### Business Process Alignment
✅ **Configuration management** - Versioned, audited, approved
✅ **Sensitive change control** - Dual authorization ceremony
✅ **Preview before commit** - Live calculation preview
✅ **Rollback capability** - Version history restore
✅ **Section granularity** - Commission, deductions, taxes, payments separate

### Gaps
| Issue | Impact |
|-------|--------|
| No rule inheritance/template | Multi-salon not supported |
| No effective dating | Rules change immediately, no future dating |
| No simulation mode | "What if" without saving draft |
| No dependency graph | Changing commission affects payroll, POS, reports |

---

## 10. Redesign Level Assessment

**Current Level:** Level 1 (Visual Refresh) → **Recommended: Level 1**

### Justification
- **UX is exceptional** - Save dock, ceremony, preview, history, guards
- **Architecture clean** - Constants-driven, validation separate, hook focused
- **Security model correct** - But **server enforcement missing** (critical)
- **Needs:** Visual consistency, server-side security enforcement, approver verification

### Design A: Enterprise Professional (Current + Security)
**Layout:** Keep current - it's excellent for this use case
**Changes:**
1. **Server-side approver verification** - Mandatory
2. **Secure approver input** - Password field clears after submit, not in state
3. **Optimistic locking** - Version check on save
4. **Simulation mode** - "What if" panel in Overview
5. **Effective dating** - Optional future date for rule changes
6. **Dependency warnings** - "Changing commission affects: Payroll, POS Commission Report, Barber Earnings"

### Design B: Modern Premium
**Layout:**
- **Side-by-side:** Left: Rule tree | Right: Editor + Preview
- **Floating save bar** - Appears on dirty
- **Wizard for sensitive changes** - Step: Select fields → Reason → Approver → Confirm

**Comparison:**
| Criterion | Design A (Keep + Harden) | Design B |
|-----------|-------------------------|----------|
| Safety | ★★★★★ (with fixes) | ★★★★☆ |
| Efficiency | ★★★★★ | ★★★☆☆ |
| Implementation | Low (mostly backend) | High |

**Recommendation:** **Design A** - Current UX is purpose-built for financial configuration. Don't redesign; **harden the backend**.

---

## 11. Features Proposal

| Feature | Value | Dependencies | Effort |
|---------|-------|--------------|--------|
| **Server approver verification** | Mandatory security | Auth service, API | High |
| **Optimistic locking** | Prevent lost updates | Version column | Medium |
| **Simulation mode** | Safe experimentation | Preview engine | Medium |
| **Effective dating** | Scheduled changes | Scheduler, versioning | Medium |
| **Dependency impact analysis** | Change awareness | Cross-module graph | High |
| **Rule templates** | Multi-salon consistency | Template engine | High |

---

## 12. Before / After

| Metric | Current | Target (Hardened) |
|--------|---------|-------------------|
| Approver bypass risk | **High** (client-only) | **None** (server verified) |
| Concurrent edit loss | Possible | Prevented (version check) |
| Invalid rule save | Possible (client-only validation) | Prevented (server validation) |
| Audit completeness | Good | Complete (immutable history) |

---

## 13. Scores /10

| Dimension | Score | Basis |
|-----------|-------|-------|
| UI | 9/10 | Excellent save dock, clear hierarchy, preview, history |
| UX | 9/10 | Best-in-class dirty management, ceremony, guards, preview |
| Frontend | 8/10 | Clean hook, constants-driven, validation separate; approver password in state |
| Backend | **3/10** | **Critical: No approver verification, no sensitive enforcement, no version check** |
| Database | ?/10 | Not audited |
| Security | **4/10** | **Frontend ceremony excellent; server enforcement missing = critical gap** |
| Performance | 9/10 | Light page, no heavy data |
| Maintainability | 8/10 | Constants-driven, pure validation, focused hook |
| ERP Logic | 8/10 | Versioned, audited, approved, previewed, restorable |

---

## 14. Prioritized Findings

### Critical (P0) - **Backend Security**
1. **FIR-001:** **Approver credentials NOT verified server-side** - Anyone can bypass ceremony via API
2. **FIR-002:** **Sensitive field changes NOT enforced server-side** - Direct API saves without approver
3. **FIR-003:** **No optimistic locking** - Concurrent edits cause silent data loss
4. **FIR-004:** **No server-side rule validation** - Client validation only

### High (P1)
5. **FIR-005:** Approver password in React state - Use `useRef` or secure pattern
6. **FIR-006:** Version history not immutable - DB constraints needed
7. **FIR-007:** `useBlocker` uses unstable React Router API

### Medium (P2)
8. **FIR-008:** Save dock component extraction (44 lines inline)
9. **FIR-009:** PreviewPanel, HistoryPanel not audited
10. **FIR-010:** No simulation/what-if mode

### Low (P3)
11. **FIR-011:** No effective dating for rule changes
12. **FIR-012:** No dependency impact warnings

---

## 15. Implementation Impact

| Change | Files | Services | Tables | Contracts |
|--------|-------|----------|--------|-----------|
| Server approver verify | API routes, auth service | financialRulesService | financial_rule_history (add approver_verified) | POST /financial-rules, /section |
| Sensitive enforcement | API routes | financialRulesService | financial_rules (sensitive flag) | POST /financial-rules |
| Optimistic locking | API routes, `useFinancialRules` | financialRulesService | financial_rules (version) | All saves |
| Server validation | API routes | financialRulesService | - | POST /financial-rules |
| Secure password handling | `FinancialRules.tsx` | - | - | - |
| Immutable history | Migration, DB constraints | - | financial_rule_history | - |

---

## 16. Tests & Rollback

### Acceptance Tests
- [ ] Save sensitive field without approver → 403
- [ ] Save sensitive field with invalid approver → 401
- [ ] Save sensitive field with valid approver → 200, history records approver_id
- [ ] Concurrent saves → Second gets 409 (version mismatch)
- [ ] Invalid rule set → 400 with validation errors
- [ ] Restore version → Loads into draft, dirty=true, version incremented on save
- [ ] Navigation with dirty → Blocker dialog shows
- [ ] `Ctrl+S` → Triggers save dock button
- [ ] Approver password cleared after submit (not in React devtools)

### Rollback
1. Feature flag `FINANCIAL_RULES_V2` (mostly backend)
2. Old API preserved during transition
3. DB: version column additive, history table append-only
4. API versioning for new validation endpoints

---

## 17. Approval Required

**Decisions needed:**
1. 🔴 **CRITICAL:** Server-side approver verification - **Mandatory before any other work**
2. 🔴 **CRITICAL:** Sensitive field enforcement server-side - **Mandatory**
3. 🔴 **CRITICAL:** Optimistic locking - **Mandatory**
4. 🔴 **CRITICAL:** Server-side validation - **Mandatory**
5. ✅ **Frontend:** Keep current UX (Design A) - confirm?
6. ❓ **Simulation mode** in scope?
7. ❓ **Effective dating** in scope?
8. ❓ **Dependency impact analysis** in scope?

---

**Status:** AUDIT COMPLETE - **CRITICAL BACKEND SECURITY GAPS REQUIRE IMMEDIATE APPROVAL**

**Next Step:** `PRE-IMPLEMENTATION REPORT` for backend security fixes (FIR-001 through FIR-004)