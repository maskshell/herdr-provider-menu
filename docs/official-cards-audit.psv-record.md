# psv coverage-record + doc-findings — docs/official-cards-audit.md

- run: primary-source-verification (single pipeline; extraction → fetch → per-claim verdict → this record)
- artifact: `docs/official-cards-audit.md` (uncommitted at run time)
- oracles (both clean checkouts; working tree == HEAD):
  - MOD `/home/solosus/dev/ws-ai/herdr-provider-menu` @ `f21cf71a8112`
  - CCS `/home/solosus/dev/ws-ai/cc-switch` @ `3f1e6f309c6e` (repo-external checkout — re-fetching its claims requires this checkout at this HEAD)
- date: 2026-12-14
- method: 1 fresh-context claim-extractor (M=85 atomic claims, 10 excluded-interpretive), then 5 fresh-context verifier batches (display/copy 11, mod fork-table 22, misc mod 18, CCS binding/account 15, CCS codex/grok/current/credentials 19). Local git checkouts are durable authorities; "fetch" = reading the cited file regions at the pinned HEADs.
- volatile-authority registry: **empty** — every claim adjudicates against a durable, versioned source. (cc-switch claims are durable-external: pinned above.)
- comparison blind spots (disclosed, not hidden): (1) claims neither author nor extractor saw are absent from M; (2) `verified` means the comparing model found no contradiction in the fetched text, not that none exists.

## Coverage disclosure

**`oracle_verified_under_known_coverage`: 81 verified / 1 refuted / 3 narrowed / 0 unverifiable — of M=85 extracted claims** (10 excluded-interpretive, not adjudicated). K=0: no human escalation required by the K-rule; M≠0. No `correctness_converged` is emitted — this is a coverage record, not a correctness verdict.

## Doc-findings packet (refuted / narrowed)

### R1 — C49 REFUTED (blocker for the claim, feeds audit §3/F8)

- claim: "The mod's UNSET env-name set equals upstream's `CLAUDE_ACCOUNT_UNSET` set."
- adjudicating sources: MOD `provider-menu/mods/provider-menu/providers.js:294-300`; CCS `services/claude_account/login.rs:38-58`
- fetched quotes:
  - CCS (list tail): `"CLAUDE_SECURESTORAGE_CONFIG_DIR", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"` — upstream has **17** names.
  - MOD (list tail): `"CLAUDE_CODE_USE_BEDROCK", …, "CLAUDE_CODE_USE_ANTHROPIC_AWS"` — mod has **14**, stopping at `CLAUDE_CODE_USE_ANTHROPIC_AWS`.
- verdict basis: set comparison over the two fetched lists — three upstream names absent from the mod: `CLAUDE_SECURESTORAGE_CONFIG_DIR`, `CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT`. Impact ranking is interpretive (excluded-interpretive surface): the first plausibly redirects Claude Code's credential storage; the latter two are CLI nesting markers. Disposition: folded into the audit as finding **F8**.

### W1 — C19 NARROWED

- claim: "The only per-row tag on official cards is `current`, sourced from the DB `is_current` column."
- fetched quote (MOD main.js:590): `.child(div().text_size(10).text_color(t.dim).child("cc-switch"))`
- narrowed to: holds for **launchable** official cards; non-launchable official cards wear the "cc-switch" tag. Audit §1 wording tightened accordingly.

### W2 — C20 NARROWED

- claim: "RECIPE.md:18's display contract documents the tag rendering (both package RECIPEs)."
- fetched quotes: provider-menu `RECIPE.md:18` matches (current tag + dim/cc-switch tag + official-leg description); agent-menu's display contract sits at **`agent-menu/RECIPE.md:11`** (its :18 covers digits/Esc).
- disposition: audit now cites provider-menu RECIPE.md:18 (correct as written) and notes the agent-menu counterpart line.

### W3 — C78 NARROWED

- claim: "Login state is not displayed anywhere in the mod UI on the cited surfaces."
- fetched quote (MOD panel main.js:604): `p.kind === "pool-provider" && p.payload?.account … child("login")`
- narrowed to: a "login" tag **does** exist, but only on magpie gateway pool cards; official/cc-switch cards carry no login badge or copy — the claim as scoped to official cards holds. Audit wording made explicitly scoped.

## Verifier enrichments folded into the audit (all on verified claims)

- C64: upstream `terminal_account` is a **four**-shape function: dir+login → pin dir; no-dir-login + `is_live` → default; dir exists, no login, not live → pin dir (login prompt); dir absent → `not_on_device` refusal (claude_official.rs:328-347).
- C69: the override no-switch rule is **code-enforced**, not just documented — `snapshot::blocked_reason` returns `"overrideDir"` when `claude_config_dir` is set, `active()`=false, `switch_login` early-returns (claude_account/mod.rs:102-107; claude_official.rs:97-99).
- C80: the identity profile read falls back to legacy `<home>/.claude/.config.json` when present (store.rs:52-60) — same profile shape, credentials still unread.
- C84: upstream's store-mode enum also carries `Ephemeral`/`Unknown` variants; the audit's File/Keyring/Auto naming (via research doc F9) is a subset, semantics correct (codex_config.rs:1275-1286: Keyring = "auth.json is never read and is deleted after a save").
- C44: `grok_launch` spans terminal_launch.rs:627-**667** (audit's :661 anchor corrected).
- C57: vendor advisory sentence sits at main.js:**486-488** (audit's :487-489 anchor corrected).
- C55: the borrow-dialog trigger also short-circuits on the `BORROW_OK` pair memory — trigger = cross ∧ no-RAM ∧ pair-not-remembered.
- C01: byte-identity of the two providers.js was confirmed by the orchestrator's `diff` (output "IDENTICAL") in addition to the verifier's segment-by-segment read.

## Per-claim verdicts (counted-not-listed contract: verified rows carry no quotes)

| claim | verdict |
|---|---|
| C01 | verified (diff + segment read) |
| C02 | verified |
| C03 | verified |
| C04 | verified |
| C05 | verified |
| C06 | verified |
| C07 | verified |
| C08 | verified |
| C09 | verified |
| C10 | verified |
| C11 | verified |
| C12 | verified |
| C13 | verified |
| C14 | verified |
| C15 | verified |
| C16 | verified |
| C17 | verified |
| C18 | verified |
| C19 | **narrowed** (W1) |
| C20 | **narrowed** (W2) |
| C21 | verified |
| C22 | verified |
| C23 | verified |
| C24 | verified |
| C25 | verified |
| C26 | verified |
| C27 | verified |
| C28 | verified |
| C29 | verified |
| C30 | verified |
| C31 | verified |
| C32 | verified |
| C33 | verified |
| C34 | verified |
| C35 | verified |
| C36 | verified |
| C37 | verified |
| C38 | verified |
| C39 | verified |
| C40 | verified |
| C41 | verified |
| C42 | verified |
| C43 | verified |
| C44 | verified (anchor 627-667) |
| C45 | verified |
| C46 | verified |
| C47 | verified |
| C48 | verified |
| C49 | **refuted** (R1) |
| C50 | verified |
| C51 | verified |
| C52 | verified |
| C53 | verified |
| C54 | verified |
| C55 | verified (+BORROW_OK skip noted) |
| C56 | verified |
| C57 | verified (anchor 486-488) |
| C58 | verified |
| C59 | verified |
| C60 | verified |
| C61 | verified |
| C62 | verified |
| C63 | verified |
| C64 | verified (four-shape note) |
| C65 | verified |
| C66 | verified |
| C67 | verified |
| C68 | verified |
| C69 | verified (code-enforced note) |
| C70 | verified |
| C71 | verified |
| C72 | verified |
| C73 | verified (`requires_openai_auth(auth, login_on_disk)` at live/project/codex.rs:88-90) |
| C74 | verified |
| C75 | verified |
| C76 | verified |
| C77 | verified |
| C78 | **narrowed** (W3) |
| C79 | verified |
| C80 | verified (legacy fallback note) |
| C81 | verified |
| C82 | verified |
| C83 | verified (`get_codex_auth_path()` = managed config dir + auth.json, codex_config.rs:314-317) |
| C84 | verified (subset-spelling note) |
| C85 | verified (grok_auth.rs:1,42; ~/.grok/auth.json; refresh_token stored/written-back) |

Counts: verified 81, refuted 1, narrowed 3, unverifiable 0 → M = 85. ✓ (N+R+W+K = M)
