# Intent Blueprint — audit-debts round (F-α / F-ζ / F-η / F-ε / F-β / §7.5)

- frozen: 2026-12-15, on master @ `0395a4a` (branch `fix/audit-debts`)
- inputs: docs/magpie-official-audit.md §5 (F-α/F-ζ/F-η/F-ε/F-β, psv+review converged), docs/official-cards-audit.md §6.3/§7.5, docs/magpie-auth-kind.research.md plan 6 (family-fit: 本族 tagged、他族 dim-with-reason, dim 不隐藏)
- anchors: poolNote main.js:556-562; leg notes providers.js:2136/:2141; dialog copy main.js:1639-1640; provision closure main.js:1585-1589; connect save main.js:1667-1689; forgetPool providers.js:1809-1827; panelRows map providers.js:2515-2518; panel row main.js:587-615; menu subrow agent-menu main.js:280-294 (menu rows come from the SAME `panelRows` — agent-menu main.js:11,119,131)
- rig baseline must be GREEN before any RED pin (stage 0 checks it)

## Contracts

**C1 — F-α machine naming (pool sentences).** New export `poolLaunchNote(p, w, info, machine)` in providers.js composing the full pool notice body (leg sentence + pin segment + loginBacked suffix) — main.js doPoolLaunch calls it and keeps only the auditNote suffix composition. Rules: loopback + machine truthy → `launched on <machine>'s own magpie gateway`; loopback + machine falsy → `this machine's` (today's words); direct unchanged (`launched direct against <endpoint>` + note). The two leg notes in launchPool (providers.js:2136 `the machine's client has gateway X joined…`, :2141 `the machine's client serves gateway X`) get the same rule: machine truthy → `<machine>'s client …`, else today's words. No validity wording anywhere. Rig pins poolLaunchNote as a unit (all six variants).

**C2 — F-ζ first-launch honesty (provision copy).** Both arms of the provision dialog copy (main.js:1639 install, :1640 join) replace the trailing `the launch then runs on a local gateway: usage visible, failover configured.` with `the launch after this one runs on a local gateway: usage visible, failover configured — this first launch goes direct.` Leg re-resolution inside the terminal is REJECTED (shell-side leg logic re-implements launchPool's determination; complexity/risk not justified by the audit's medium-low). Rig text-pins both arms carry the clause.

**C3 — F-η replace consent + memory sweep.** providers.js extracts forgetPool's MAGPIE_OK loop into `export function sweepProvisionMemory(poolId)`; forgetPool delegates to it (behavior byte-identical — existing pins must stay green). connectDialog save(): when `profile.id` already exists in POOLS and `this.cReplaceId !== profile.id` → arm (set `this.cReplaceId = profile.id`, show in cNote: `gateway id "<id>" already exists — saving replaces that profile and resets every machine's provision memory for it. Save again to replace.`), no write; when armed for the same id → `sweepProvisionMemory(profile.id)` then write (today's write lines unchanged), clear the arm. The arm keys on the id only: a changed id re-arms for the new id. Field hint (:1707) stays true. Rig unit-drives sweepProvisionMemory + forgetPool; text-pins the arm sentence and the sweep call in save().

**C4 — F-ε attribution disclosure (docs).** provider-menu RECIPE.md gateway-view usage-entry bullet gains one sentence: on a loopback launch the gateway sees the machine's own magpie credential as the caller, so usage aggregates per machine (local rows carry origin "local" with no caller identity). No code change.

**C5 — F-β family-fit rendering (display-only; behavior unchanged).** New export `poolFamilyFit(payload, app)` in providers.js → `"own" | "other" | "any"`: `payload?.account` absent → `"any"` (non-login cards untouched); `account.builtin` truthy → `"any"` (plugin-backed is family-agnostic — the gateway translates); `account.agent === app` → `"own"`; else → `"other"` (vocabulary-free: any agent id the mod has no section for — copilot, gemini, cursor, future — lands here safely). panelRows' pool map (providers.js:2515-2518) gains `fit: poolFamilyFit(c.payload, app)` (cc-switch branch untouched). Panel row (main.js:587-615): a pool-provider row with `fit === "other"` renders the whole row `t.dim` (same affordance as the move-lock) and its tag becomes `login·<agent>` (+`·wsl` when `payload.account.WSL` truthy); `"own"`/`"any"` render today's words (`login`, +`·wsl` when WSL). Menu subrow: same tag rule from `p.fit`/`p.payload`, same dim via its 6th argument. Cards stay launchable everywhere — dim is display, never a click-behavior change (dim-not-hide, research doc plan 6). RECIPE :52 wording updated. Rig unit-drives poolFamilyFit (own/other/any/builtin/wsl/unknown-agent) + text-pins both render surfaces.

**C6 — §7.5 login-state display (cc-switch official cards; presence-level only).** New export `officialLoginFact(card, app, machine)` in providers.js → `{ state: "present" | "absent" | "unverified" | "off-device", label }`:
- claude bound (meta.authBinding): reuse the shape-①/②/④ resolution claudeAccountLeg performs — extract the shared internal resolver so both map it (leg decisions unchanged; display maps: dir login / default-slot identity → `present`, label = the table entry's email; no table row / invalid key / missing dir → `off-device`, label `not on device`).
- claude official non-bound: the machine's default-slot login (same `~/.claude.json` home-root + legacy precedence read) → `present` (label = its oauthAccount email) / `absent` (label `no login on device`).
- codex official: auth.json at the ccOverrideDir-resolved home → `present` (label `auth present`); missing → `unverified` (label `login unverified` — the Keyring store-mode deletes auth.json by design, so absence must never read as "not logged in").
- grok official: auth.json at the resolved home → `present` (`auth present`) / missing → `unverified` (`login unverified`).
- NO label may claim validity — negative rig pins forbid `valid`/`verified login`/`已登录` in the new string family; `unverified` is the honest ceiling (audit §6.3).
panelRows' cc-switch branch enriches official rows (classified via the same `crossSourceClass(row, app) === "official"` the borrow gate uses) with `loginFact: {state, label}` — one claude_accounts.json read per machine per refresh, shared across that machine's bound cards. Panel row + menu subrow render `loginFact.label` as an extra dim 10px tag (before `current`/`cc-switch`); absent loginFact renders nothing (non-official rows byte-identical). Cross-machine rides `machine` — facts are the target machine's, like every other panelRows read. RECIPE :18 gains the presence-display sentence; both RECIPEs' tag lists updated.

**C7 — twin byte-identity.** After every providers.js change: `cp provider-menu/mods/provider-menu/providers.js agent-menu/mods/agent-menu/providers.js`; the rig's first pin enforces it.

## Acceptance criteria (rig, RED before GREEN)

- AC0 baseline: rig green on master @ 0395a4a before pins land.
- AC1 (C1) poolLaunchNote unit group: six variants (loopback this-machine / loopback `<m>'s` / direct plain / direct with note / pin present / pin absent) + loginBacked suffix + no `this machine` residue when machine truthy.
- AC2 (C2) both provision arms carry the first-launch clause (source includes, ×2) + negative: the old unqualified `the launch then runs on a local gateway` gone.
- AC3 (C3) sweepProvisionMemory unit (sweeps across machines, prunes empty husks); forgetPool delegation keeps today's behavior (existing pins stay green); arm sentence + sweep call present in main.js (source includes).
- AC4 (C4) is docs-only — no rig pin (docs ride the commit; outer review checks).
- AC5 (C5) poolFamilyFit unit group (own / other / any / builtin-overrides / wsl-suffix logic exercised through payload shapes); panelRows map carries `fit` (source pin); panel dim + `login·` tag (source pins); menu dim arg + `login·` tag (source pins).
- AC6 (C6) officialLoginFact unit group over the fixture homes (bound present→email / off-device; non-bound present/absent; codex present/unverified; grok present/unverified); panelRows enrichment pin; render tag pins (panel + menu); negative pins: no validity claims in the label family.
- AC7 twin byte-identity pin (existing, stays first).
- Test-set must not shrink; no skip/xfail.

## files_touched

- provider-menu/mods/provider-menu/providers.js (+ agent-menu twin) — poolLaunchNote, leg-note naming, sweepProvisionMemory, poolFamilyFit, panelRows fit + loginFact, officialLoginFact, shared internal claude resolver
- provider-menu/mods/provider-menu/main.js — doPoolLaunch call, provision copy ×2, connect save arm+sweep, row render (dim + login· tag + loginFact tag)
- agent-menu/mods/agent-menu/main.js — subrow tag + dim + loginFact tag
- scripts/rig/test.mjs — AC pin groups (+ fixture claude_accounts.json email field if absent)
- docs (same commit): provider-menu/RECIPE.md, agent-menu/RECIPE.md, DESIGN.md (ADR 25), README.md + README.zh-CN.md (display descriptions), both audit docs' status notes

## Revision channel

- Blueprint corrections land here as dated errata; silent drift is a Blocker.

## Errata (2026-12-15, outer review)

Three deviations between C6's letter and the landed code, recorded per the revision channel above — each with where it landed and the reason that forced it.

- **(i) The §7.5 enrichment site.** Deviation: the loginFact enrichment lives in readProviders' post-step (provider-menu providers.js:2855-2870), not C6's literal "panelRows' cc-switch branch". Forcing reason: the frozen rig deepEquals pin (test.mjs:1924) demands `panelRows("A")` deep-equal `readProviders("A")` verbatim — panelRows' cc-switch branch *is* `return readProviders(machine, app)` (providers.js:2599), so enriching inside panelRows would break the frozen seam pin; the post-step is the only site the frozen contract admits, and it enriches once per read rather than once per seam call. The guide-bus floor is respected: this blueprint carries the ADR-level reason (official rows carry the machine's presence-level login fact), AC6 carries the pins; the branch naming was implementation detail, and the landed site is the one the frozen pin forces.
- **(ii) Shape ③'s display mapping.** Deviation: shape ③ — a bound card whose account dir exists on disk but carries no login while the default slot is a foreign account — maps to `absent` / `no login on device` (providers.js:2748-2751, the dir-bare arm), which sits outside C6's bound-arm enumeration (dir-login / default-slot identity → `present`; no-row / invalid-key / missing-dir → `off-device`). Forcing reason: honesty — on that shape the CLI runs its login flow on the device, so `not on device` would be false and any validity wording is forbidden by the C6 ceiling; the honest presence fact is "on the device, no login".
- **(iii) The codex presence read.** Deviation: the codex presence fact is codexLiveLogin's materiality predicate (providers.js:1054-1059 — a non-empty `OPENAI_API_KEY` or `tokens`), stricter than C6's literal "auth.json → present". Forcing reason: a present-but-empty auth.json carries no credential material, so reading it `present` would overclaim; under the landed predicate such a file reads `unverified`, which can only downgrade a row's displayed confidence, never overclaim it (§6.3's honesty ceiling holds).
