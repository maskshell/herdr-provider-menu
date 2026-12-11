# Adding a harness — contributor guide

herdr-provider-menu launches agent CLIs under per-launch provider identities. A harness (the agent CLI — Claude Code, Codex, Grok Build) plugs in as one strategy entry. This guide is the manual for that plane; the other plane — the stores the identities come from — is [guide-bus.md](guide-bus.md). Read [DESIGN.md](../DESIGN.md) first: it is the internal design record and every ADR cited here lives in its §12.

spec-version: 1

## Positioning

- A harness leg is one entry in the HARNESS registry (providers.js:1363, `HARNESS = { claude: claudeHarness, codex: codexHarness }`). The file header (providers.js:4-9) states the design contract: one STRATEGY per harness, shared plumbing (the DB query, live-file reads, extras, rc mode) as context, `readProviders`/`launchArgv` as thin dispatchers — a new harness is one new entry, no call-site branching.
- The leg's job is narrow: classify the cards a credential source produced (can this identity be rebuilt per launch — and if not, say why), and build the argv words for one launch on one machine. Storage, sync, management UI, and terminal tracking belong to other layers by design (DESIGN.md §1, §2); the app core takes no changes (herdr-app AGENTS.md three-question rule, all no — DESIGN.md ADR 1).
- Two archetypes exist: Claude launches with a `--settings` JSON document delivered through the planted handoff file — the argv carries the file reference (`$s`/`$PMS`), never the document itself (claudeHarness, providers.js:382, plant at :428-429) — and Codex takes `-c` config.toml overrides with the key in an environment variable (codexHarness, providers.js:903). A new leg copies the shape of whichever archetype its target resembles; it never adds dispatch branching on the launchArgv face (the HARNESS registry dispatches by key) — the two faces that DO branch by app today are named in The strategy contract, and a gateway or MCP-carrying leg extends them.

## What it does not do

- No global mutation: the leg switches identity (a per-launch settings/env surface), never the harness's world (login state, config directories). The identity/world axis is DESIGN.md ADR 3; world-switching stays with the harness's own account tooling (DESIGN.md §4.3).
- No flags of the mod's own: user flags enter a launch only through the recorded args row (EXTRA, providers.js:18; DESIGN.md §4.1). The mod-built argv words are enumerated in RECIPE.md (the migration-resume argv, the gateway codex overrides, the codex card's config.toml overrides) — a new leg extends that enumeration in RECIPE.md in the same commit, never silently.
- No config management: profile editing, sync, and live-slot switching stay with the credential store (DESIGN.md ADR 2); the mod is a stateless reader plus launcher (DESIGN.md §7).
- No core-side work: terminal tracking, agent recognition (`knownAgents`), and launch-failure toasts are app capabilities; adding a new agent NAME to the app's recognition is a herdr-app/herdr-core matter and goes through that repo's maintainer.
- No Windows-first: the existing legs are verified on macOS and Linux; gate a new leg's launch on Windows behind an explicit check until verified (the provision path's Windows gate is the precedent, DESIGN.md ADR 21 F11).

## Layering

- providers.js exists byte-identical in both packages (provider-menu and agent-menu); the rig's first assertion exits on drift, so every strategy change syncs the twin (`cp provider-menu/mods/provider-menu/providers.js agent-menu/mods/agent-menu/providers.js`).
- The panel renders one section per HARNESS key (DESIGN.md §5.1); since ADR 22 they form a single-open accordion, and gateway card lists render once per gateway, not per harness — a gateway's list is a gateway-level fact (D3), so a new leg does not multiply lists. It also needs no menu-side code beyond what HARNESS drives automatically (agent-menu reads the same twin exports).
- Session migration (migrate.js) is a per-harness, later-phase opt-in: session discovery, transcript placement, and the resume argv are separate functions with their own real-machine verification history (DESIGN.md ADR 12 — e.g. a bare `--resume` can refuse on some tail states, so the resume argv carries its prompt). Ship a leg without migration first; add it as its own verified step.

## Key decisions and why — the launch invariants a leg inherits

1. Per-launch only, zero global mutation (ADR 3): identity rides the argv/env of one process. A leg must not write the harness's config, login state, or project files; the only credential file a launch plants is the mod's own handoff secret (invariant 2) — the one other planted file is the codex catalog staging file (ADR 13's synthesis, `$TMPDIR/.herdr-codex-catalog-<slug>.json`, stageCatalog providers.js:766, retired by that ADR's exit condition), never a harness config.
2. Credentials travel through the handoff channels, never on argv (ADR 19, ADR 20): `plantSecret` (providers.js:168) tries the RAM channel (/dev/shm, 0600, millisecond lifetime) then a transient per-user 0600 temp file; both dead is an honest refusal (NO_CHANNEL, providers.js:142). There is no argv-inline exception — since ADR 20 every credential, including the claude settings document, rides plantSecret and the recorded command line keeps only the file reference (`$s`/`$PMS`); DESIGN.md §6's argv-exposure paragraph is the historical record ADR 20 superseded. A new leg that HAS an env channel (the codex env_key pattern) must use it — argv-inline is strictly worse because herdr persists terminal argv in terminals.json with no cleanup (ADR 20's reversal finding).
3. The env -u prefix guards against rc bleed (ADR 6): a settings/env surface can set but not unset, and the interactive shell's rc may export identity variables before the launch. The claude leg's UNSET×14 list (DESIGN.md §4.1) is the pattern — a new leg enumerates the identity variables that must be cleared before its launch, and places the prefix after rc — herdr puts agent argv in the interactive shell's "$@" position, so the env -u words run after the rc's exports and can clear them; the assignment-prefix route (NAME=value … claude) was rejected in DESIGN.md §4.1 because an assignment prefix can only set, never unset. The rc launch mode (RC, providers.js:37) is opt-in per machine; in it the profile IS the trust boundary and the leg's copy must say so.
4. No default permission flags (ADR 5): never a safety-relevant default such as `--dangerously-skip-permissions`; extras are the person's recorded choice, visible in the panel and in the argv.
5. Live-residue policy: what the machine's live config would leak into the launch is neutralized or refused loudly. The claude recipe drops live-only keys (empty-string blocking; the upstream write_claude_config recipe, DESIGN.md §4.1) and always writes modelPicker so routing/aggregation menus cannot leak a foreign model into this identity. The codex recipe neutralizes a known residue table and refuses the rest with "switch to this provider in cc-switch first" (DESIGN.md §4.6). The advanced case — synthesizing a single-model catalog to survive a live catalog pointer — is ADR 13 and carries its own exit condition (retire when cc-switch ships per-provider catalogs).
6. Model selection is pinned, never assumed: a gateway launch pins a model from the target's own catalog (`gatewayModels`, providers.js:1644) because an unpinned launch dies on the first message against a gateway that 404s unknown ids; the claude picker lineup exists so the session's own picker lists what the endpoint actually answers to (built-in names 404 behind a gateway). If the new harness has a session model picker, the leg owes it the same honesty.
7. The audit is truthful and mandatory: `launchArgv`'s info out-param throws when missing (INFO_REQUIRED sentinel, providers.js:2230-2232); cross-machine carries report what they carry via `launchAudit`/`carryAudit` (providers.js:1265/1228); the panel notice renders `auditNote`; read-failure sentences map kinds through `readFailureKind` (providers.js:1342) — never a leg-local regex or a leg-local refusal sentence (`managerRefusalNote`, providers.js:1332, is the shared one).
8. Manager-anchored payloads refuse (D7 cross-source matrix, ADR 16): a card whose payload is anchored to a manager (loopback endpoints, router/official contracts) refuses cross-machine carry with the shared sentence — v1 does no identity translation. Pool cards are never carried verbatim; they are re-synthesized at the target machine.

## Cross-boundary contracts

### The card a strategy receives (the seam — owned by the bus guide)

The bus plane hands over a unified card — `{id, name, kind, payload, pool_prefix?}` — via `readCards` (providers.js:1489); your strategy's own `classify` produces the `{launchable, reason}` verdict from that card, and launch dispatches on the card shape without ever asking which store produced it (ADR 16's seam: launch knows the card shape, not the source). The full card contract and the dim rules for non-rebuildable cards are owned by [guide-bus.md](guide-bus.md) § The card contract; the portability judgment (DESIGN.md §4.3) is owned by that guide's Key decisions item 6 — this guide references, never restates.

### The strategy contract

- `classify(settings, meta, category)` — why this card can or cannot be rebuilt per launch. The refusal vocabulary is fixed per leg (codex's set: official / follows-login / builtin / no-table / no-key / router, DESIGN.md §4.6); a new leg extends `cardNote` (providers.js:1369) so both faces (panel and menu) render the same copy from one source.
- `launch(card, machine, extra, rc, …, info)` — the argv words. `machine` is the target (null/"" = this machine); `extra` is the user's recorded words; `rc` switches to the shell-string launch mode (aliases and functions resolve; the profile is the trust boundary); `info` receives `{audit, degraded}` and is mandatory (the sentinel throws).
- The gateway leg is the second launch face: pool cards reach `launchPool` (providers.js:1869), which resolves the endpoint per target machine (a loopback joined client of THIS gateway vs a direct launch, `poolLaunchEndpoint` providers.js:1736), pins the model from the catalog, plants the launch key through the handoff, and threads info through. A harness with gateway support adds its own pool argument builder (the codex pool leg pattern: `base_url`, `model_catalog_url`, `env_key` overrides) — and extends the two existing app branches: launchPool selects the pool builder by app (providers.js:1883, codex else claude) and readMcps maps every non-codex app onto the claude MCP column (providers.js:1015). The registry rule covers the launch face; these two are the named exceptions a third leg edits. The gateway admin key NEVER appears in any launch argv — the rig pins this with an exit-99 assertion — because the launch key and the admin key have separate jobs (ADR 16's key discipline: the admin key reads, the launch key authorizes an agent).

## The fit gate (run before writing code)

A harness leg exists only where the harness can take a per-launch identity. Seven criteria, each needing a documented answer (official source, quoted, dated) or an explicit experiment-open item — an undocumented behavior is never assumed:

| # | criterion | pass looks like | grok-build answer (2026-12-11) |
|---|---|---|---|
| 1 | per-launch identity surface | env/flags set (base URL, key, model) for one invocation, no global writes | yes: XAI_API_KEY, GROK_XAI_API_BASE_URL, GROK_MODELS_BASE_URL, GROK_DEFAULT_MODEL, -m, --api-key/--auth-token (2.0.9) |
| 2 | custom base URL reaches the agent loop | arbitrary OpenAI/Anthropic-compatible endpoint (relay, loopback gateway) drives inference | documented at four points; plain-http loopback acceptance undocumented → experiment |
| 3 | headless AND interactive from argv, no browser login in the loop | both modes start in a plain terminal with a key env set | yes: -p/--single + --output-format, and the TUI; "Run `grok login` first, or set XAI_API_KEY" is the fallback; TUI-with-key-only undocumented → experiment |
| 4 | model id grammar | -m accepts namespaced ids such as pool/model | undocumented ([model.<id>] has "no naming rules" in docs) → experiment |
| 5 | resume | argv resume of a session id (the migration leg's prerequisite) | yes: --resume <id>, --resume=-N |
| 6 | MCP per-launch | only if present does the MCP carry feature exist for this leg | NOT FOUND (config-file only; ACP embedder is the one per-session path) → the leg ships without MCP carry and RECIPE says so |
| 7 | platforms | macOS/Linux verified (this mod's surface); Windows gated | macOS/Linux glibc 2.28+ (no musl); Windows WSL/PowerShell installer |

Evidence lives in [guide-harness.research.json](guide-harness.research.json) (two researcher legs, merged; every claim carries source refs). The experiment-open items are the leg's first work packages, not decoration: loopback scheme, id grammar, TUI-with-key, the runtime effect of the subscription-vs-API-key gating ambiguity (announcement says subscribers; docs say "or an API key"), whether the unified CLI proxies custom providers the way the Cursor-era backend did, sub-agent inheritance of custom providers, and the GROK_HOME scratch-home channel — every one declared below with its evidence state.

### Traps the research surfaced, as standing rules

- Auth precedence can silently defeat the env key: grok's stored session token (from an interactive login) takes precedence over XAI_API_KEY until logout or auth.json removal (the shipped auth chapter) — with the research-recorded exception that a per-model env_key declared under [model.<id>] wins over BOTH the session token and XAI_API_KEY (declaring it means a config surface, which the GROK_HOME experiment covers). On such a machine a plain XAI_API_KEY launch is NOT this card's identity. The honest treatment is the dim treatment: classify non-rebuildable with a reason naming the stored login, or refuse with the sentence — never launch and hope. (cc-switch upstream refuses grok terminals outright for lacking a process-level escape hatch, DESIGN.md §11; that refusal ages into a leg exactly where this gate passes, and stays a refusal where it does not.)
- Backend routing is the real criterion 2: the Cursor-era data-use page states requests go through the vendor backend "even if you use your API key". A harness that proxies cannot carry third-party identities no matter what base-URL surface it exposes — the gate asks about the agent loop, not a settings screen.
- Sub-agent inheritance is a separate launch: custom base URLs were not inherited by sub-agents in the Cursor-era harness (staff reply, 2026-04-03); the unified 2.0 CLI is unstated. A leg measured only on the main loop may still send sub-agent traffic elsewhere — experiment-open before claiming carry correctness.
- One leg, two command names: cursor-agent is a compat command name of Grok Build 2.0 (2.0.9 creates it when free; cursor.com/cli says "Cursor is now Grok Build"). The leg's own command detection accepts either name, and there is no second leg to write — but app-side agent recognition (the terminal's known-agents list) is the herdr-app layer: adding the names there is the herdr-app ask (see What it does not do), and until it lands a launched terminal reports a generic program name.
- GROK_HOME is a candidate identity channel, not a free one: pointing it at a scratch home with a generated config.toml would deliver full [model.<id>] BYOK per launch without touching the user's config — but it moves sessions and auth too (the world axis), so it interacts with invariant 1. It is identity delivery for a harness whose only BYOK surface is a config file; treat it as an experiment-open mechanism with the world-axis caveat written down, not as a settled pattern.

## Failure modes — what must never happen

- Silent fallback to the machine's global identity when the per-launch surface fails: refuse with the reason (DESIGN.md §4.2's stance — "no escape hatch" ages into a leg only through this guide's gate, never into a hopeful launch).
- A secret's VALUE in any note, audit, notice, or rig log: audits report key NAMES, never values (ADR 14's env discipline).
- The admin key in a launch argv (rig exit-99 pin) or a credential in argv where an env channel exists (ADR 20).
- An undocumented behavior shipped as documented: experiment items stay marked until measured on a real machine.
- A leg-local copy of shared sentences (refusals, read-failure kinds, carry previews): the single sources are managerRefusalNote / readFailureKind / cardNote / carryPreview.
- A deleted or weakened rig assertion to make a pin pass (the repo L1 "no delete the error" line — a violation returns the work for rewrite).

## Parallel boundaries

- A new leg touches: its HARNESS entry, its classify/launch, cardNote reasons, an optional pool argument builder, and the docs. It does not touch the other strategy, the bus layer, or the UI structure — the accordion and the dispatcher absorb it.
- The cc-switch read branch is byte-stable regression territory (ADR 16's seam discipline): a harness leg never reshapes the card read, and a bus change never reshapes a strategy.
- Gateway lists and the accordion already handle a harness with no pool support: card-level availability is the form (dim + name it), never a forked list (ADR 22's future seam, stated not implemented).

## Version strategy

- Additive only: released versions and installed user data keep working; existing shared keys (per-app CACHE, EXTRA/RC/SRC/MCP/MCPONLY, MAGPIE_OK/MAGPIE_AUTO) keep their meanings. The compatibility floor is the released mod set — discuss breaking changes with the maintainer before changing documented behavior.
- A harness's config-format drift is this mod's maintenance duty (the cc-switch analogue, DESIGN.md §3): RECIPE.md pins the version the leg was verified against (the codex leg cites codex 0.172.0's documented resume form as its precedent).
- Upstream asks beat local machinery: the catalog synthesizer retires when cc-switch ships per-provider catalogs (ADR 13's exit condition); write the leg's own exit conditions down the same way.
- Docs ride the same commit: RECIPE.md (both packages — exports list, launch contract sentences, the mod-built argv words), README bullets when user-visible, and a DESIGN.md ADR entry. User-visible copy says gateway, never pool (ADR 18), and follows the repo's plain technical English.
