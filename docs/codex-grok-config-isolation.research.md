# Can a non-current official (local-authed) Codex/Grok identity be used per-launch? — research

Question: Codex and Grok Build lack Claude Code's per-account config-dir model (claude-accounts/<id>/config + CLAUDE_CONFIG_DIR) in cc-switch's implementation — cc-switch stores their OAuth tokens centrally (codex_oauth_auth.json / xai_oauth_auth.json) and materializes the login into the live CLI home only at switch time. Our launcher rebuilds identities per-launch and launches non-current cards freely; the open question is whether a non-current official Codex/Grok identity can be used per-launch WITHOUT desyncing cc-switch's token lifecycle (the rotation hazard), or whether the current-gate is physically forced.

spec-version: 1

## Verified facts (F-series; cc-switch source ~/dev/ws-ai/cc-switch read 2026-12-14; H1 measurements from this repo's earlier rounds)

- F1: CODEX_HOME is a real config-dir isolation env: cc-switch pins it per terminal launch (codex_terminal.rs:17 "每种启动都把 CODEX_HOME 定到 CC Switch 管的目录"; CODEX_HOME_ENV :104); default ~/.codex, settings.json `codex_config_dir` override (codex_config.rs:306-312).
- F2: GROK_HOME likewise (terminal_launch.rs:662 grok_launch env GROK_HOME, tail :647-651; refusal :635-645; default ~/.grok, `grok_config_dir` override, grok_config.rs:25-28). This repo's H1 spike MEASURED GROK_HOME as a full identity channel (sessions+login+skills move together; priority-trap absent; subagent inheritance holds — REVIEW Pass 98-era records). cc-switch declines per-card redirection not for lack of the var but because the whole-home move semantics don't fit its live-projection model (terminal_launch.rs:624-626: no -c, GROK_CONFIG_PATH dead 1.0.70, GROK_HOME moves sessions+login+skills).
- F3: cc-switch's oauth tokens live centrally: `<data_dir>/codex_oauth_auth.json` (codex_oauth_auth.rs:404, :2091) and `<data_dir>/xai_oauth_auth.json` (xai_oauth_auth.rs:205, :252) — NOT per-account CLI homes.
- F4: materialization happens at SWITCH only: switching to a bound official card writes the CLI's auth.json from the store, refreshing near-expiry tokens first (xai_oauth_auth.rs:462 "切到绑了这个账号的 Grok 官方卡时，要写进 Grok CLI auth.json 的登录（令牌快过期时先刷新）"); grok_direct.prepare_login stashes the CLI's own login on first override (grok_direct.rs:53-67).
- F5: the official cards carry NO identity material: seeded `settings_config = {"auth":{},"config":""}` (providers_seed.rs:71-72, "空 auth + 空 config 让用户走 ChatGPT Plus/Pro OAuth") — nothing on the card to rebuild from.
- F6: claude is the counterexample that works: per-account PERSISTENT dirs (`<data>/claude-accounts/<hex>/config`, layout.rs:1,23,159) + CLAUDE_CONFIG_DIR in the launch env — the CLI refreshes in place, state persists, no copying, no gate.

## Determined in-round (cc-switch source sweep, 2026-12-14)

- F7 (answers Q3, and heavy evidence on Q1): cc-switch treats refresh tokens as ROTATING — the store's refresh token is expected to be invalidated by a refresh that happened elsewhere (the live CLI home), and cc-switch reconciles by ADOPTING the live value: xai_oauth_auth.rs:431-438 (refresh_with_token on the store's token; on failure `.and_then(|live| live.refresh_token).filter(|t| *t != account.refresh_token)`), codex_oauth_auth.rs:2969 (test `adopt_account_refresh_token_syncs_rotated_value`), :820 (`read_managed_live_auth_refresh_for_account`), :1153 (`adopt_account_refresh_token`). Consequence for our launcher: ANY second materialization of an account's tokens (scratch home or our own persistent home) creates a second refresher whose rotation desyncs cc-switch's store↔live reconciliation — the hazard is cc-switch's own architecture, confirmed from its handling, not inferred from spec.
- F8 (answers Q4): no code path anywhere in cc-switch points a codex/grok CLI at a non-live account home (CODEX_HOME/GROK_HOME occurrences are passthrough/WSL-normalization only, tool_process.rs:452-454,639-737). The one multi-account model cc-switch ships is claude-accounts — its own managed persistent dirs with snapshot switching (F6). A codex/grok claude-accounts-style layer would be NEW infrastructure in cc-switch, not a reading of what it ships.

## Web-grounded facts (Q1/Q2 leg, 2026-12-14)

- F9 (OpenAI/Codex — vendor-grade; store-mode-qualified, outer W2): refresh tokens ROTATE, and the CLI writes the refreshed set back into its own home — in FILE store mode (cc-switch documents CodexAuthStoreMode File/Keyring/Auto, codex_config.rs:1272-1306: Keyring = auth.json never read and deleted after a save; Auto = keyring first). The determination rests on rotation domains (F7), not storage location — cc-switch itself carries keyring-mode handling (CodexKeychainLogin, mode_tests.rs:2200), so the committed live-home design survives keyring installs. — learn.chatgpt.com/docs/auth/ci-cd-auth: "after a successful refresh, Codex writes the new tokens and a new `last_refresh` back to `auth.json`"; "another machine or concurrent job rotated the token first" is a named reseed trigger; "Use one `auth.json` per runner" / "Do not share the same file across concurrent jobs or multiple machines". Storage: `CODEX_HOME/auth.json` (Q2-codex: write-back in place, YES).
- F10 (xAI/Grok — engineering-grade, two independent implementations): refresh tokens are single-use and rotate — docs.rs/ryu-usage: "single-use refresh tokens rotate; refreshing would log the real CLI out" / the real CLI's next refresh fails `refresh_token_reused`; pi.dev pi-xai-oauth: "stored and rotated automatically before expiry". The official grok-build auth doc confirms the frame around it: "Tokens auto-refresh silently via the stored `refresh_token`" from `~/.grok/auth.json` (Q2-grok: write-back in place, YES), silent on rotation itself.
- F11 (baseline): RFC 6749 §6/§10.4 — rotation is the server's MAY; both providers here chose it. Provider-specific, hence the empirical legs above.
- Vendors' own alternative for automation: API keys or a separate OAuth grant per home — never a shared refresh-token set.

## Determination (2026-12-14, F7–F11 together)

- Examined-and-closed third mechanism (outer W3): cc-switch's local router CAN serve any bound account's tokens without materializing them into a CLI home (managed_auth.rs:75-115 → get_valid_token_for_account) — but routing selection is current-card-driven and account boundaries are explicit (provider_router.rs:21-22), so a non-current bound card cannot be served without a switch. The router CONFIRMS the gate rather than escaping it.
- Per-launch token copying: REJECTED (F9/F10 vendor + engineering grounding; F7 shows cc-switch's whole architecture reconciles against exactly this desync). Severity note (outer N4): on reuse detection providers may revoke the whole token family — the race can kill the winner's session too, not merely the loser's copy.
- Our own per-account persistent homes for codex/grok: REJECTED for BOUND accounts — mechanically sound in isolation (both CLIs refresh in place, F9/F10), but the account's tokens would live in TWO refresher domains (cc-switch's live home + ours) whose rotations race; reuse detection can revoke the whole token family, killing the winner's session too, not just the loser's copy (outer N4). F7/F8 show cc-switch reconciles store↔live as its core architecture; a second domain outside it re-creates the hazard it exists to resolve. For an UNBOUND account the two-domain rationale does not apply (cc-switch holds no tokens for it anywhere, F3) — a home of ours would be the single domain — but the edge carries its own lifecycle trap: cc-switch's absorb reads only the live CLI home (xai_oauth_auth.rs:435, absorb_grok_cli_login), a login taken inside our home stays invisible to it, and a later cc-switch bind of the same account reintroduces the second domain; declined (unbound cards plain-start regardless, per the CORRECTION).
- The launch design therefore lands as committed in the CORRECTION (28d8dd5): UNBOUND official cards — plain-start leg, always launchable; CLAUDE official (bound/unbound) — always launchable (CLAUDE_CONFIG_DIR / default home; per-account dirs are cc-switch's own persistent model, no second refresher); BOUND codex/grok official when not current — gated, the refusal sentence names the reason (the login follows cc-switch's switch; copying would rotate-desync).

## Coverage disclosure (outer round)

- Outer round (plan-reviewer, verdict clean: 0 blockers, 2 warnings, 4 nits — all applied above): verified every F1-F8 citation line-by-line against the cc-switch tree; F8's no-code-path claim survived a tree-wide grep; INDEPENDENTLY corroborated the web rotation claims inside the audited authority — codex_oauth_auth.rs:942 (the refresh_token_reused response string), :2153/:3523-3546 (error-code matching), xai_oauth_auth.rs:434,484-490,545-546, grok_auth.rs:6,304 (refuses to overwrite the CLI's rotated token), agy_account/mod.rs:19 ("Google 不轮换 refresh token" — provider-specificity directly evidenced). The reviewer's own fetch tools were unavailable; the web quotes stand on this session's fetches (s5-s9) plus the reviewer's in-tree corroboration.

## Open questions (the determination hinges on these)

- Q1 (rotation semantics): are OpenAI/ChatGPT (Codex) and xAI (Grok) OAuth refresh tokens single-use/rotating (copy-then-refresh-elsewhere kills the store's copy) or reusable-until-revoked (copy is safe)? Needs primary sources (vendor docs / cc-switch's own handling comments / OAuth spec defaults — RFC 6749 §6 leaves it to the server; providers differ).
- Q2 (CLI refresh write-back): does the Codex CLI refresh and rewrite CODEX_HOME/auth.json in place; does the Grok CLI do the same under GROK_HOME? (If yes, a per-account persistent home — seeded once from the store, then CLI-owned — is structurally identical to claude-accounts and refresh-desync-free WITHIN our home.)
- Q3 (multi-writer exposure): does cc-switch refresh tokens outside the switch flow (usage polling, quota checks, check-ins)? Every independent refresher of the same account widens the rotation-conflict surface. (xai_oauth_auth.rs refresh call sites; codex_oauth_auth.rs likewise.)
- Q4 (precedent): does cc-switch itself ever point a CLI at a non-live account home (any code path like claude's)? If not, is that a cc-switch product choice or evidence the vendors' flows prevent it?

## Staging (decided after the determination)

- The launch design forks on the answer: per-account persistent homes (our launcher seeds from the store once, then the CLI owns the home — the claude-accounts pattern generalized) → no current-gate for bound cards either; token-copy-per-launch → rejected (rotation hazard); live-home-only → current-gate stays for bound cards (unbound cards plain-start regardless — decided in the CORRECTION, 28d8dd5).

## Sources

- s1 codebase-read (2026-12-14): cc-switch codex_terminal.rs:17,104; codex_config.rs:306-312; terminal_launch.rs:624-662; grok_config.rs:25-28
- s2 codebase-read: cc-switch codex_oauth_auth.rs:404,2091; xai_oauth_auth.rs:205,252,462,488,546; grok_direct.rs:53-67; providers_seed.rs:71-72
- s3 codebase-read: claude_account/layout.rs:1,23,159; snapshot/store.rs:3; claude_official.rs:5-13; claude_account/login.rs:38-46
- s4 measured-in-session: this repo's H1 spike GROK_HOME identity-channel measurements (Pass 98-era); the pane launch env list == CLAUDE_ACCOUNT_UNSET (ps inspection)
- s5 web (2026-12-14): learn.chatgpt.com/docs/auth/ci-cd-auth — OpenAI rotation named, one auth.json per runner, write-back to CODEX_HOME/auth.json
- s6 web: docs.rs/ryu-usage — xAI refresh tokens single-use/rotating; refreshing logs the real CLI out
- s7 web: pi.dev/packages/pi-xai-oauth — refresh tokens stored and rotated automatically before expiry
- s8 web: github.com/xai-org/grok-build user-guide 02-authentication.md — silent auto-refresh from ~/.grok/auth.json
- s9 web: rfc-editor.org/rfc/rfc6749 — §6/§10.4, rotation is a server MAY
