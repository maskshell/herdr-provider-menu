# Intent Blueprint — local gateway binding & visibility scoping

- frozen: 2026-12-15, on master @ `e626764` · authority: docs/local-gateway-binding.prd.md (csr-SUBSTANTIVE 5 rounds; psv record docs/local-gateway-binding.prd.psv-record.md — 36/0/1/0 of 37 now + 16 spec-post-pd deferred to THIS blueprint's rig) · the deferred claims L038-L053 are this blueprint's AC obligations — their GREEN rig run is their psv adjudication event
- anchors @ e626764 (psv-verified, zero drift): poolBase providers.js:1979-1985; sourceDetect :1883-1889; localGatewayDecision :2173-2179 (+ STALE COMMENT :2170-2171 — C5 fixes it); sweepProvisionMemory :1849-1862; forgetPool :1869-1876; panelRows selection :2624-2634 (selection exactly :2624-2625; launchPool's by-id read is card-prefixed :2349 — name it in the defensive pin); poolRow main.js:844-901 (:848 current, :868 arm, :896/:898 forget); poolEmpty :907-918; ""-convention :931-932; refresh :315-345 (:324 noPools, :327 rows read passing raw this.pool, :334-335 status resolution); drift block :1853-1859; sig :1890; render pair :1918-1920; save closure :1698-1734 (write :1724, F-η arm :1709-1724); provisionDialog by-id :1604; agent-menu :113; agent-menu empty copy :275 (untouched)

## Contracts

**C1 — the two exports (providers.js).** `isLocalGateway(profile)`: extract the host from `poolBase(profile?.endpoint)` per PRD §4 — URL parse → hostname → bracket-strip; on parse failure the fallback: scheme-strip + pre-slash token + trailing all-digit `:PORT` strip **guarded by the remainder check** (strip only if what remains contains a non-colon character; csr R4-1) — local iff the host ∈ {`localhost`, `127.0.0.1`, `::1`}. Pure; no shared() reads. `visiblePoolProfiles(machine)`: POOLS entries where `!isLocalGateway(p) || (p.bound ?? "") === (machine ?? "")`. Pure given profiles; reads shared(POOLS) like poolProfiles does.

**C2 — binding (main.js save closure :1698-1734).** The profile literal gains `bound: ""` — stamped unconditionally (the dialog's host), the :1724 write unchanged otherwise; the F-η replace path re-stamps it (the same literal rebuilds). Never a form field (no Input, no hint copy — negative pin).

**C3 — panelRows + refresh resolution.** panelRows (:2624-2634): an explicitly named id that is NOT in `visiblePoolProfiles(machine)` returns `[]`; the unset (null/absent) path falls through to the **first visible** entry. refresh (main.js): resolve `this.pool` through the visible set ONCE, BEFORE the rows reads — the resolved id feeds `panelRows` (:327) and the status fetch (:334) — chip highlight, status row, and list sections agree (csr N1). `this.pool` gains NO fourth writer.

**C4 — the remaining consumers.** agent-menu main.js:113: `Object.entries(visiblePoolProfiles(machine))` (hidden pools get no section — the ONE menu-side edit). poolRow :848/:873-874: chips + `current` from the visible set (forget stays anchored to the resolved current). refresh :324: `noPools` counts VISIBLE profiles. render pair :1918/:1920: both arms key the visible count. poolEmpty :907-918: zero profiles at all → today's copy byte-identical; ≥1 profile but zero visible → the scoped variant whose first line names the bound machine via the `""` convention (`bound === "" ? "this machine (the Herdr host)" : bound`, main.js:932 precedent) — copy: `the recorded gateway belongs to <that> — it shows there, not here`; the Connect CTA unchanged.

**C5 — invariants & comment hygiene.** sourceDetect UNCHANGED (availability stays all-profiles — P7 pins the line). Sig :1890 unchanged. `localGatewayDecision` unchanged; **fix the stale comment :2170-2171** to state the exact-ADDR boundary ("a profile pointing at the probed default address suppresses the hint" — psv L028 enrichment). The defensive reachability pin (B5): a source pin asserting launchPool's by-id read is card-prefixed (`card.pool_prefix`, providers.js:2349) and no list-path caller can pass a hidden id (panelRows' [] arm is the guard — pin the guard, not a grep). No new refresh trigger.

**C6 — docs (same commit).** RECIPE.md :51 gains the binding+visibility sentence (loopback-endpoint profile belongs to the machine where Herdr runs; other machines' magpie views hide it; chips/status/forget follow the active machine) and :50's "no gateway" sentence gains the visible-set reading; DESIGN.md ADR 27 (ruling, ODP-1 model argument, B7 withdrawal rationale, seven consumers + un-scoped inventory, csr revision trail 11/3/3/2/0, psv 36/0/1/0 + 16 deferred); README.md + README.zh-CN.md one sentence in the gateway-connect paragraph; REVIEW.md next pass; the PRD's status line bumps to pd-converged (its convention) and this blueprint + the psv record ride.

**C7 — twin byte-identity.** cp after every providers.js change; the rig's first pin enforces.

## Acceptance criteria (rig; RED before GREEN — appended at suite end)

- AC0 baseline: rig green 150/150 at e626764 before pins land (stage 0).
- AC1 `isLocalGateway` matrix (unit; fixtures PRE-FLIGHTED against poolBase's real output): local — `localhost`, `127.0.0.1`, `http://127.0.0.1`, `[::1]:3425`, bare `::1` (fallback), `::1:3425` (guarded strip), `http://[::1]:3425`; non-local — `nas`, `https://nas.local`, `::1:` (no port suffix → no strip), `:::1`, `::1:3425:9`, `fe80::1`, `fe80::1:3425`. `visiblePoolProfiles` unit: machine "" sees all; machine B sees only non-local + bound==B; legacy (no bound) loopback → bound-derived ""; non-local ignores bound.
- AC2 binding: source pin — the save literal contains `bound: ""`; negative — no `Input`/hint references bound (never a form field); replace-path re-stamp pin.
- AC3 selection: unit — panelRows(machine, app, hiddenId) → []; panelRows(machine, app) unset → first visible's rows; source pins — the resolution expression appears BEFORE the panelRows call in refresh, :334 reuses the resolved pool.
- AC4 consumers: source pins — menu :113 filters via visiblePoolProfiles; poolRow :848 resolves from the visible set; :1918/:1920 pair keys the visible count; :324 noPools counts visible; poolEmpty scoped variant present with the exact `""`-convention copy + zero-profile copy unchanged (negative pin: the original first-line text still present for the zero case).
- AC5 allowlist negative pin (enumerated, over the two product mods): every `poolProfiles()` consumer is either in B4.7's allowlist (sourceDetect :1888, sig :1890, provisionDialog :1604, the five by-id readers incl. launchPool's card-prefix :2349, save, forgetPool, localGatewayDecision) or calls visiblePoolProfiles — implemented as an explicit enumeration check, not a bare scan; PLUS the defensive reachability pin (panelRows' [] guard named for launchPool's card-prefix read).
- AC6 invariants: sourceDetect's availability line pinned verbatim (unchanged); drift block condition pinned; sig line pinned; the :2170-2171 comment fix pinned (new text present, old text gone).
- AC7 twin byte-identity (existing first pin, untouched).
- No pin shrinks; no skip/xfail. Expected final tally: 150 + new groups (RED demonstrates at the first new pin).

## files_touched

- provider-menu/mods/provider-menu/providers.js (+ agent-menu twin) — isLocalGateway, visiblePoolProfiles, panelRows selection, stale-comment fix
- provider-menu/mods/provider-menu/main.js — save bound stamp, refresh pre-read resolution, poolRow, noPools, render pair, poolEmpty scoped variant
- agent-menu/mods/agent-menu/main.js — :113 filter
- scripts/rig/test.mjs — AC1-AC6 groups
- docs (same commit): provider-menu/RECIPE.md, DESIGN.md, README.md, README.zh-CN.md, REVIEW.md, docs/local-gateway-binding.prd.md (status bump), this blueprint, the psv record (already on disk)

## Revision channel

- Deviations land as dated errata here; silent drift is a Blocker.

## Errata (2026-12-15, outer review)

- **The third export (C1's inventory, corrected).** Beyond the two exports C1 names, the binding round also ships `guardedPools()` (providers.js:1838) — the guarded shared(POOLS) read (`{}` when none or misshapen) that `poolProfiles()`, `visiblePoolProfiles()`'s seam, and the panel's `poolEmpty()` all delegate to. The guard exists once; `poolEmpty` reads the TOTAL through it deliberately, which does not inflate AC5's `poolProfiles()` site ledger (it is not a `poolProfiles()` call site). Recorded so the export inventory is complete and future readers do not mistake the delegation for an unenumerated consumer.
- **Alias adjudication (outer review).** The machine-scoped `poolProfiles` shadow alias (`const poolProfiles = () => visiblePoolProfiles(machine);`) in panelRows, refresh and poolRow was reviewed: behaviorally sound — inside each scope every `poolProfiles()` read resolves through the machine's VISIBLE set — declared and commented at each site, and load-bearing for AC5's site-text ledger (the pinned site lines name `poolProfiles()`). KEPT this round; flagged for a future truthfulness rename (the name should say what it resolves to, e.g. a `visiblePools`-shaped spelling, so the source stops reading as the raw map).
