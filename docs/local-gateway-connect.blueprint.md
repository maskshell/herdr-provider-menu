# Intent Blueprint — local-gateway connect affordance

- frozen: 2026-12-15, on master @ `65bd5f0` · authority: docs/local-gateway-connect.prd.md (csr-converged; its B1-B4/P1-P5/ODP rulings are binding here)
- anchors @ `65bd5f0`: poolPing providers.js:2146-2156; poolBase :1979-1985; poolProfiles/shared POOLS; connectDialog provider-menu/mods/provider-menu/main.js (mode "connect" — fields via this.cInput, save() with the F-η replace arm); Input values this.cInput.<key>.value()

## Contracts

**C1 — detection helpers (providers.js).** Export `localGatewayProbe()` — async, panel host: `poolPing(null, "http://127.0.0.1:3425")`, returns boolean; keyless (the primitive carries no credential — negative pin guards the call site). Export `localGatewayDecision(answered, profiles)` — pure: returns `"http://127.0.0.1:3425"` when `answered` is truthy AND no entry of `profiles` (the POOLS map) has `poolBase(endpoint)` equal to it; else `null`. (Pure seam per AC1; the exec wrapper stays unpinned-thin.)

**C2 — dialog affordance (provider-menu main.js connect dialog).** On dialog open, one `cx.spawn` probe: store `this.cLocalGateway = await localGatewayProbe()` (boolean — never a thrown surface; catch → false). Render: when `this.cLocalGateway && localGatewayDecision(true, shared(POOLS) ?? {})`, one dim hint line — `a magpie gateway is answering on this machine — http://127.0.0.1:3425` — clickable: fills `this.cInput.endpoint` **only when its current value is empty** (half-typed input never overwritten; the hint remains as a reminder). No hint node exists outside that condition (P1/P2). The empty state, the dialog's other fields, validation, and the F-η replace arm are byte-unchanged.

**C3 — failure + debris honesty.** Probe failure, non-answer, and duplicate-profile all yield NO hint node (P2's named failure-path pin). The probe never blocks dialog interactivity (fire-and-store; the hint appears when the answer lands).

**C4 — docs (same commit).** provider-menu/RECIPE.md gateway-view connect bullet (:51 area) gains: the hint + default-address-only probe + S2 semantics (a connected loopback profile lists the daemon's own table — a joined remote is one untagged card; browse the joined pool per-provider via the remote profile). DESIGN.md ADR 26 (probe-in-dialog, ODP-5 rejection rationale, S1 classification truth: direct unless namespace match). README.md + README.zh-CN.md gateway-connect paragraph: the hint sentence. agent-menu RECIPE: unchanged.

**C5 — twin byte-identity.** After every providers.js change: cp → agent-menu twin; the rig's first pin enforces.

## Acceptance criteria (rig; RED before GREEN)

- AC1 `localGatewayDecision` unit group: hit+no-profiles → address; hit+unrelated profile (bare-host spelling, https URL, other port) → address; hit+profile whose poolBase equals the address → null; not-answered → null. (Pure function — drive directly.)
- AC2 source pins: `localGatewayProbe` body calls `poolPing(null, "http://127.0.0.1:3425")`; negative pin: no key/header/credential token in that function's body; dialog: the probe fires on open (source pin on the `cx.spawn` + `localGatewayProbe()` call), the hint renders only under the decision condition, and the click-to-fill guard checks the empty endpoint value (pin the guard's literal shape).
- AC3 P1 proxy: the hint node is inside a `.when(...)` (never unconditionally rendered) + AC2's failure-path shape; existing pins staying green is the byte-identity proxy (asserted by the suite itself).
- AC4 twin byte-identity (existing first pin, untouched).
- Test-set does not shrink; no skip/xfail.

## files_touched

- provider-menu/mods/provider-menu/providers.js (+ agent-menu twin) — localGatewayProbe, localGatewayDecision
- provider-menu/mods/provider-menu/main.js — connect dialog probe + hint + click-to-fill
- scripts/rig/test.mjs — AC1-AC3 pin groups (appended at suite end)
- docs (same commit): provider-menu/RECIPE.md, DESIGN.md, README.md, README.zh-CN.md (+ this blueprint + the PRD's pd-status line)

## Revision channel

- Deviations land as dated errata here; silent drift is a Blocker.
