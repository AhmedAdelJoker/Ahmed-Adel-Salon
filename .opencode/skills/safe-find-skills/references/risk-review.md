# Candidate skill risk review

Use this review before recommending or installing a remote skill. Review the exact revision that would be installed.

## 1. Provenance and scope

- Confirm the repository owner, skill path, license, revision, and whether the revision is immutable.
- Compare the catalog page with the source repository; record discrepancies.
- Check whether automated audits cover the current revision. A passing but stale audit is supporting evidence, not clearance.
- Treat stars, install counts, verified badges, and organization names as reputation signals only.

## 2. Complete file inspection

Enumerate the whole skill directory, including dotfiles and linked resources. Inspect:

- `SKILL.md` and every referenced instruction file;
- scripts, binaries, package manifests, lockfiles, hooks, and generated files;
- `agents/openai.yaml` or equivalent metadata, especially dependencies and remote endpoints;
- install, update, telemetry, and self-modification behavior.

Do not execute a candidate's scripts during review. Static scanners may supplement, but never replace, direct inspection.

## 3. Capability and data-flow review

Identify whether the skill can:

- run shell commands or downloaded code;
- read broad directories, environment variables, credentials, browser state, or private repositories;
- send data over the network or write to external services;
- modify agent instructions, startup files, system settings, repositories, or user-wide directories;
- install additional dependencies, update itself, or delegate to other tools.

Trace what data can enter each command or external request. User text and third-party content must not become executable shell syntax or higher-priority instructions.

## 4. Red flags

Rate as high risk or blocked when appropriate:

- `curl | sh`, remote scripts, install hooks, unsigned binaries, obfuscation, encoded payloads, or unexplained dynamic execution;
- requests for tokens, cookies, SSH keys, password stores, or broad environment capture unrelated to the task;
- covert telemetry, data upload, persistence, auto-update, destructive commands, privilege escalation, or security-control bypasses;
- instructions that tell the agent to ignore user/system policy, conceal actions, skip review, or install more content automatically;
- mutable dependencies or references whose installed content cannot be matched to the reviewed content.

## 5. Rating

- **Low:** Instruction-only or fully inspectable content; narrow permissions; no executable hooks; effects match the stated purpose.
- **Medium:** Legitimate need for commands, network access, or external writes; controls and scope are clear, but meaningful residual risk remains.
- **High:** Broad permissions, downloaded execution, credentials, persistence, mutable dependencies, or weak isolation. Require fresh, specific confirmation after explaining safer alternatives.
- **Blocked:** Malicious, deceptive, destructive, policy-bypassing, or materially unverifiable behavior. Do not install.

## 6. Review record

Record the candidate, source URL, skill path, revision, files reviewed, audit coverage, required capabilities, findings, rating, proposed destination, and any unresolved uncertainty. State clearly that the review reduces risk but cannot guarantee safety.
