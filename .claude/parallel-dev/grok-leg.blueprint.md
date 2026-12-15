# Intent Blueprint — grok harness leg (H2), vendor + pool

Intent: a third HARNESS strategy leg launching Grok Build under per-launch provider identities — cc-switch vendor cards (app_type='grok', hand-supplied rows today) and magpie gateway pool cards (the live supply path). Every external behavior this leg relies on is H1-measured (docs/guide-harness.md § The measured launch surface, commits 0d6f641-family 2026-12-12); nothing undocumented is assumed.

## Core use cases
- UC-1: launch a grok pool card (panel/menu) → Grok terminal under the gateway's launch key + endpoint + catalog-pinned model.
- UC-2: launch a grok vendor card → Grok terminal under the row's identity (api_key required; base_url/model optional).
- UC-3: honesty — keyless grok cards render dim with the no-key sentence; empty grok rows read as an honest empty list.

## ACs (seam = the exports the rig drives)
- AC-1 HARNESS.grok registered, title "Grok"; dispatch `HARNESS[app] ?? claudeHarness` routes "grok".
- AC-2 classify(settings {api_key, base_url?, model?}): key present → {launchable:true, reason:""}; key absent/blank → {launchable:false, reason:"no-key"}.
- AC-3 vendor launch (launchArgv app="grok"): env -u clears the grok identity var set (GROK_UNSET); GROK_HOME pinned to a fresh mktemp -d scratch home (the measured auth-precedence dissolution; the real ~/.grok is never touched); XAI_API_KEY rides "$s" (plantSecret handoff, value never on the recorded line); card base_url → GROK_XAI_API_BASE_URL (absent → no word, api.x.ai default); card model → -m; rc mode wraps the words in bash -[l]ic with the vars riding env assignments; info.audit filled (cross-machine walks, src convention like codex vendor); no permission flags ever added (ADR 5 — no --always-approve).
- AC-4 readMcps(machine,"grok") → {} always (criterion 6: no per-launch MCP surface).
- AC-5 pool launch (launchPool app="grok"): grok pool builder (poolCodexArgv's family): plantSecret(launchKey) → handoffScript; GROK_HOME scratch + XAI_API_KEY="$s" + GROK_XAI_API_BASE_URL=<where.endpoint> + -m <picker.pinned>; no context-window env var (grok reads the gateway row's window natively — H1); src="" audit convention; Windows gate inherited from launchPool's top.
- AC-6 cardNote notes.grok = { "no-key": … }; unknown reasons keep the shared fallback sentence.
- AC-7 empty state: readProviders("grok") with no rows → [] (existing machinery); readFailureKind untouched.
- AC-8 twin byte-identity preserved (the rig's first pin).
- AC-9 docs ride the commit: RECIPE.md ×2 (panel section names Grok; argv-words enumeration gains the grok words; mcp section states grok carries none; supply sentence for hand-made rows), DESIGN.md ADR (GROK_HOME scratch decision citing H1; pool builder; subscription=follows-login world note), README bullet.

## Constraints
ADR 19/20 (handoff-only credentials), ADR 5 (no default permission flags), ADR 14 (names only in audits), ADR 18 (user copy says gateway), invariant 1 (zero global mutation — scratch homes are per-launch ephemeral, never the real home; the scratch dir outlives the process by design and RECIPE says so), invariant 3 (env -u list enumerated from the measured env surface), no-delete-the-error, token-level edits, plain technical English.

## Out of scope
session migration; --always-approve defaults; herdr-app agent-name recognition (other repo); pool MCP carry; Windows recipes (existing gate stands).
