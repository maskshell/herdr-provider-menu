---
name: extending-provider-menu
description: Contracts and the pre-coding fit gate for extending herdr-provider-menu — adding an agent harness (a HARNESS strategy leg), session copy/resume for a harness (HARNESS[app].migrate), or a credential source (a bus). Load BEFORE writing any extension code or accepting such a task; the fit gate must run first and the guides' contracts are Blockers.
---

# Extending herdr-provider-menu

This skill routes. The guides are the single source of truth — this file states procedure and pointers only, no contract text.

## When this skill applies

- Adding a new agent harness (Claude Code / Codex / Grok Build / any CLI agent) — a HARNESS strategy leg.
- Adding or changing session copy/resume for a harness (the `HARNESS[app].migrate` contract, `officialSessionRoot`, `APP_OF`, keyed stable session storage).
- Adding a new credential source (a store the cards come from — cc-switch-like SQL, a magpie-like network gateway, a file bus).
- Judging whether some CLI CAN be a launch target (the fit gate) — run it before promising anything.
- Changing launchArgv/launchPool/readCards contracts (both guides cite them; changes are maintainer-discussion territory).

## Read first (normative)

- docs/guide-harness.md — the strategy contract, the eight launch invariants, the session-copy/resume contract, the fit gate with the worked grok-build answers, the traps (auth precedence, backend proxying, sub-agent inheritance, the cursor-agent compat name).
- docs/arch-session-copy-grok-pi.md — the session-copy design (HARNESS[app].migrate, APP_OF, keyed stable session stores, Grok/Pi find/place/resume, failure modes) when touching session copy.
- docs/guide-bus.md — the card contract (the seam), the bus obligations, the SQL and network archetypes.
- docs/guide-harness.research.json — the sourced fact base for every external claim.
- DESIGN.md §12 — every ADR cited (note its §12-item-10 vs §4.3-ADR-10 numbering collision; cite §4.3 for the mode decision).

## The fit gate — run before writing code

A harness leg exists only where the harness takes a per-launch identity. Seven criteria, each needing a documented answer (official source, quoted, dated) or an explicit experiment-open item — never an assumption:

1. per-launch identity surface (env/flags for base URL + key + model, no global writes)
2. custom base URL reaches the AGENT LOOP (not a settings screen; backend proxying defeats any surface)
3. headless AND interactive from argv without browser login
4. model id grammar (namespaced ids)
5. resume by id from argv
6. MCP per-launch (no such surface = the leg ships without MCP carry, stated)
7. platforms (macOS/Linux verified; Windows gated)

Record results in the plan/ODP list; experiment-open items are the first work packages. The worked example with current answers and the open experiments is docs/guide-harness.md § The fit gate (grok-build; cursor-agent = a compat name of Grok Build 2.0 — one leg, two command names; app-side name recognition is a herdr-app ask).

## Hard rules for any extension round

- The guides' launch invariants and bus obligations are Blockers — read them, don't summarize them here.
- Guides anchor logic, not lines: cite the exported symbol, the behavior in words, or the rig group that pins it — a bare `file:line` rots every refactor round (spec-2 convention in guide-bus.md).
- Upstream credential/trust semantics enter validation or user-facing copy only source-verified (file:line quotes into a research doc) — the upstream's own UI omits and simplifies: magpie's loopback UI hides key generation and calls keys arbitrary, while its source says the management API is never keyless (worked example: docs/magpie-loopback-keys.research.md).
- Session copy is part of every harness leg's contract, not a later opt-in: each HARNESS strategy declares required `officialSessionRoot` and `migrate: { label, find, place, resumeArgs }`, registers its OSC 7501 app names in `APP_OF`, uses the leg's keyed/default root vs live home consistently (keyed Grok/Pi sessions live in the mod-owned stable `$HOME/.herdr-provider-menu/<app>` store, never TMPDIR or the real harness home), and ships find/place/resume rig fixtures. The HARNESS-REG meta-tests fail on a missing/ill-typed hook, an `APP_OF` value outside HARNESS, or an `APP_OF` value whose strategy lacks a complete `migrate`; copy-session refusal copy and new tests belong in the same commit (see docs/guide-harness.md § Session copy and resume).
- TDD: rig pins (scripts/rig/test.mjs) go RED before implementation; twin providers.js byte-identity is the rig's first pin — sync it after every providers.js change.
- node --check is not enough (dangling identifiers pass it): renames are token-level, and the rig carries bare-token negative pins.
- Docs ride the same commit: RECIPE.md (both packages), README when user-visible, a DESIGN.md ADR entry. External facts go in the research JSON with sources; undocumented behavior stays experiment-open until measured.
- No delete-the-error: weakening an assertion to pass a gate returns the work for rewrite.
