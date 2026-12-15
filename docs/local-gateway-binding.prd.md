# PRD — local gateway machine binding & visibility scoping

- date: 2026-12-15 · author: design ruled by the user (binding + auto-hide), refined in review · status: csr SUBSTANTIVE (5 rounds: ISSUES 11/3/3/2/0 → converged, round 5 re-confirm clean) → psv (full coverage record) → **pd-converged** (frozen Intent Blueprint → TDD; rig 159/0; outer review ISSUES(3) fixed in the fix round; closure notes in the psv record)
- downstream authority: this document, once csr/psv-converged, is the sole product reference for the pd blueprint
- related: docs/local-gateway-connect.prd.md (the connect affordance, landed @ `e626764` — this PRD scopes its output), docs/magpie-official-audit.md §5 (F-α machine-naming precedent), the machine-switch smoothening analysis (2026-12-15 — **orchestrator-converged in-conversation, not a workspace file**, csr C1; its pains 1 & 6 motivate this PRD)

## 1. Problem & motivation

A gateway profile whose endpoint addresses a loopback host is **machine-relative**: the same string names a different machine's loopback in every evaluation context. The system evaluates it in two asymmetric places:

- **Read & detect** — always on the panel host (`poolCards` voids machine; `localGatewayProbe` is host-side). `127.0.0.1` cleanly means "the panel host's daemon". Semantics: exact.
- **Provision & launch** — always on the active space's target machine (`provisionState(machine, …)`). `127.0.0.1` drifts to "the target machine's loopback", betraying the profile's intent. Semantics: broken.

Behavior matrix for a local profile clicked on machine B (verified provider-side at `e626764`; MAG-side rows to be psv-verified at `0c7e192902aa` per §11):

| B's state | current behavior | verdict |
|---|---|---|
| no daemon | P4 curl unreachable → blocked, honest copy (providers.js:2222-2226) | correct but confusing (the profile should not be here at all) |
| unrelated daemon (key refused) | P4 401 → blocked invalid-key (:2228, poolError :2016-2017) | same |
| daemon accepting the same launch key (panel host IS the gateway server; B daemon-installed a join — real homelab topology) | namespace check may fail → join dialog → `magpie provider add remote-magpie … url=http://127.0.0.1:3425` on B = **B's daemon adding itself as a remote provider** — meaningless, loop risk (:2194-2200) | **footgun** |

Root cause (smoothening research): cc-switch is smooth because its model is "each machine's own store — the list IS the machine's truth"; magpie's model is "one supply + per-machine readiness", and the UI shows only the former. For the local-profile class, the user's ruling restores machine-scoped truth.

**User ruling (2026-12-15, binding + auto-hide)**: a local gateway profile binds to the machine where the connect ran; when the active machine does not match, the profile **auto-hides** from the magpie face. Non-local gateways: unchanged, cross-machine 恒同 (D3 untouched). This **supersedes** the earlier "cross-machine click → refusal" proposal — hiding removes the click entirely.

## 2. Goals

- G1 — a local profile is invisible and unreachable on any machine other than its bound one; the self-join footgun becomes unreachable by construction.
- G2 — non-local profiles behave byte-identically to today on every machine (D3 preserved).
- G3 — the binding is explicit persisted data (a future remote-connect flow may bind a profile to a remote machine), with the address rule as legacy fallback.
- G4 — every consumer of the profile set respects visibility through ONE single-sourced function, with the intentionally-un-scoped set enumerated (B4.7).
- G5 — the machine-switch experience for the local class matches cc-switch's "list = this machine's truth".

## 3. Non-goals

- No per-machine connect flow: the connect dialog runs on the panel host, so **`bound` has exactly one producible value today: `""` (the dialog's host) — stamped unconditionally** (csr F1: stamping the active machine is wrong — the dialog is reachable with a remote space active, and a loopback endpoint addresses the panel host's daemon regardless of which space is open). The active-machine binding is the future flow the field reserves.
- No changes to launch/provision/leg paths (hidden profiles unreachable; one defensive rig assertion pins it).
- No changes to the connect affordance (probe/hint/first-launch copy) — host-side by construction.
- No cross-face changes: cc-switch rows, plain start, carry/borrow flows untouched.
- No new refresh cadence: visibility recomputes at the existing triggers only.
- Mid-dialog machine switch (the provision overlay's machine was captured at card click) is pre-existing for ALL pools and out of scope; recorded here so psv/pd don't rediscover it.

## 4. Definitions

- **panel host**: the machine running the Herdr instance; machine identity `""`. Each Herdr instance has its OWN shared() state — "cross-machine" here always means one panel instance browsing remote spaces.
- **active machine**: `spaces().find(s => s.active)?.machine ?? ""`.
- **local gateway profile**: a POOLS entry whose endpoint's host — extracted from `poolBase(endpoint)`'s result: URL parse → hostname → **bracket-strip**; **if the parse fails (a storable bare `::1` yields `http://::1`, which WHATWG parse rejects — csr N3), the defined fallback is scheme-strip + pre-slash token + a trailing all-digit `:PORT` strip **guarded by a remainder check (csr R4-1: the strip fires only when what remains still contains a non-colon character — bare `::1` ends in all-digit `:1` and would strip to `:` without the guard, exposing the canonical fallback case cross-machine; with the guard: `::1` → remainder `:` → keep → local; `::1:3425` → remainder `::1` → strip → local; degenerate spellings keep → over-hide, the stated safe direction)** — is in the **loopback literal set** {`localhost`, `127.0.0.1`, `::1`}.
- **bound machine**: the entry's `bound` field; **legacy entries without it derive `""` by the address rule** (loopback → `""`), matching the only producible stamp (csr F1).
- **visible (on machine M)**: `!isLocalGateway(p) || (p.bound ?? "") === (M ?? "")`.

## 5. Behavior spec

- **B1 — binding at save (csr F1 fix).** `save()` persists `bound: ""` (the dialog's host) unconditionally with the profile; the F-η replace rewrite re-stamps `bound: ""`. No UI surfaces the field. The active-machine stamp is NOT today's rule (see §3) — it is the future flow G3 reserves.
- **B2 — 判定 (single export).** `isLocalGateway(profile)` in providers.js: extract the host per §4's method; local iff in the loopback set. Pure, rig-drivable; address-based (an endpoint edit from LAN to loopback flips the class on next read — honest semantics).
- **B3 — visibility (single export).** `visiblePoolProfiles(machine)` in providers.js: POOLS entries visible on that machine. Every consumer in B4 reads the set through it; no consumer filters locally (negative-pinned, P2).
- **B4 — consumers (seven scoped + the un-scoped inventory):**
  1. `panelRows`' pool selection (providers.js:2624-2634): **an explicitly named pool id that is hidden returns `[]`** — no cross-reading a hidden pool's management answer under another name (csr F4: the agent-menu's per-pool sections would otherwise render the visible pool's rows under the hidden pool's name). The **unset (null/absent) path** falls through to the **first visible** entry (was `pools[0]` over all); a stale NAMED id never reaches here from the panel — refresh pre-resolves (B4.4) — so the `[]` rule is the defensive arm for other callers (csr N1's wording fix).
  2. the agent-menu's multi-pool sectioning (agent-menu/mods/agent-menu/main.js:113): filters through `visiblePoolProfiles(machine)` — hidden pools get no section (csr F4's other arm; this is ONE menu-side edit, outside the providers twin pin — B4.6 re-worded accordingly).
  3. the chips row (`poolRow`, main.js:844-901): chips from `visiblePoolProfiles(activeMachine)`; `current` resolves at main.js:848 from the visible set (csr F6: today `pools.includes(this.pool) ? this.pool : pools[0]` over ALL). The **forget control** anchors `current` — a hidden local profile on B has no chip and no forget.
  4. the pool resolution in `refresh` (main.js:327/:334, csr N1): the visible-set resolution happens **BEFORE the rows reads** — `this.pool` resolves through the visible set once, the resolved id feeds `panelRows` (:327) AND the status fetch (:334) — so the chip highlight, the status row, and the list sections always agree (the round-1 draft's :334-only resolution left :327 passing the raw stale id, rendering an empty list against S2's claim).
  5. `refresh`'s `noPools` gate (main.js:324): "no pools" = **zero visible** — B with only a local profile gets the empty state, never a read attempt.
  6. the render-side empty/list branch pair (main.js:1918-1920, csr F3): both arms switch to the visible count — the scoped empty state renders when the magpie view is active with zero visible profiles, and the stale-list complement cannot render a blank panel.
  7. the panel empty state (`poolEmpty`, main.js:907-918): zero profiles at all → today's copy byte-identical; ≥1 profile but zero visible → the **scoped variant** whose first line renders the bound machine per the `""` convention (csr F8, main.js:932 precedent): `bound === "" ? "this machine (the Herdr host)" : bound` — e.g. "the recorded gateway belongs to this machine (the Herdr host) — it shows there, not here". The Connect CTA unchanged.
- **B4.7 — the intentionally-un-scoped set (csr F7 + R3-1/R3-2 amendments):** `localGatewayDecision`'s duplicate suppression (host-side dialog; hidden ≡ visible on the host today — and **known boundary**: its suppression compares the exact `http://127.0.0.1:3425` while B2's set is wider, so a `localhost`-spelled profile does not suppress the hint; recorded, not fixed this round); `sourceDetect`'s availability line (providers.js:1888 — **deliberately all-profiles per B7**; csr R3-1: omitting it made P2 and P7 mutually unsatisfiable); the source sig (main.js:1890 — must stay ALL-profiles so a connect on A still cues B's panel); `provisionDialog`'s by-id read (main.js:1604 — card-derived id; mid-dialog machine drift declared out of scope §3; csr R3-2); by-id paths behind B5's defensive assertion (`poolCards`, `launchPool`, `provisionState`, `poolProvisionArgv`, `poolStatus`); write paths (`save`, `forgetPool`). The pin surface for P2 = the two product mods only; `scripts/rig` hits are assert-side harness (csr R3-C1).
- **B5 — invariants.** Non-local: byte-identical everywhere (D3). Probe/hint: untouched. Launch/provision: untouched, with one defensive rig assertion: a hidden profile's id never reaches `launchPool`/`provisionState` from the list path.
- **B6 — machine-switch flow.** No new refresh trigger; visibility recomputes at the existing drift block (main.js:1853-1859) → `refresh()` → `sourceDetect` + `panelRows` with the new active machine. The hide/show transition rides the same render.
- **B7 — sourceDetect: NO change (csr F2 fix, supersedes the round-1 draft's B4.4).** Magpie availability stays `Object.keys(poolProfiles()).length > 0` (all profiles). Rationale: making it machine-scoped REGRESSES the fresh-offline-B case — today availability counts all profiles → source magpie → host-side reads render fine from an offline B; scoped availability would yield source null → fall into `readProviders(B)` → the db query throws → the note branch, not the empty state. With B7 + B4.5/B4.6, every case resolves: fresh offline B lands the magpie view and its visible-count gates show the empty state (scoped or plain) without any read attempt; online B with its own db still falls back cc-switch first (unchanged chain). The visibility gate lives in the noPools/render pair, NOT in availability.

## 6. Scenarios

- **S1 — panel host space** (`machine === ""`): local visible; chips/status/forget/list byte-identical to today.
- **S2 — machine B, mixed** (local bound "" + one remote): B's chips show only the remote; local has no chip/status/forget/section; list renders the remote's cards.
- **S3 — machine B online with its own db, only the local profile**: fallback lands cc-switch (B's db wins the unchanged chain); manually selecting the magpie tab → scoped empty state (B4.6/B4.7); Connect CTA opens the dialog normally.
- **S4 — legacy loopback profile** (no `bound` field): address rule derives `""` → S2/S3 semantics; the field stamps on the next save/replace.
- **S5 — non-local profile anywhere**: byte-identical to today.
- **S6 — selected-local then switch (csr F5 rewrite + N1)**: the redirect is **display-level and reversible, with NO write-back** — `this.pool` keeps the local id; on B, refresh's pre-read resolution (B4.4) routes the rows read AND the status fetch to the first visible (remote), `poolRow` displays the remote as current — **the list sections follow the same resolution, so S2's "list renders the remote's cards" holds** (csr N1); on return to A the local id is visible again and resolves back as current automatically. Rejected (round-1 draft): a write-back of the resolved id — unnecessary state mutation for a reversible display redirect (`this.pool`'s writers stay exactly the three they are today).
- **S7 — fresh offline B (no recorded choice), local-only set**: availability true (B7, all-profiles) → magpie view → visible-count gates → scoped empty state; **no read attempt, no throw** (today's offline render preserved; the round-1 draft's regression eliminated).
- **S8 — forget a local profile**: anchored to `current` (visible by definition); `forgetPool` sweeps profile + provision records, unchanged.
- **S9 — replace a local profile (F-η arm)**: unchanged two-step consent; the rewrite re-stamps `bound: ""`.
- **S10 — two local profiles** ("home", "home2", both `bound: ""`): both visible on the host, both hidden on B; chips render both on the host (csr F11 axis-3 adjudication).
- **S11 — `localhost`/`[::1]`-spelled endpoints**: local by the literal set (host extraction per §4); P6's fixture matrix covers bracketed/portless/schemeless spellings (csr F9).

## 7. Resolved ODPs

- **ODP-1 (binding + hiding, not refusal)** — refusal leaves a dead-looking card answering only on click; hiding restores "list = this machine's truth". Alternatives rejected: refusal (superseded), per-machine POOLS maps (profiles are deliberately panel-global; two machines with local daemons = two Herdr instances with two panel states — no shared-state change needed).
- **ODP-2 (stored `bound` vs pure address rule)** — store `""` unconditionally (csr F1): the address rule answers "is this loopback", the stored field answers "whose loopback"; today they coincide ONLY under the host-stamp — the active-machine stamp would break the coincidence and hide the profile from its own host. The field is the future flow's reservation; legacy derivation keeps it optional.
- **ODP-3 (`::1` in the set)** — yes, with extraction specified (§4, csr F9): an unjudged IPv6 spelling would stay visible cross-machine and re-open the footgun.
- **ODP-4 (sourceDetect — WITHDRAWN, csr F2)** — the round-1 draft scoped availability to visible profiles; that regresses the fresh-offline-B case (S7). Ruling: **no change** (B7); visibility gates live in noPools/render only. The fallback chain and the "magpie tab never hides" invariant (RECIPE :50) are untouched.
- **ODP-5 (scoped empty state)** — needed: the generic copy tells a user who HAS a profile to add one. The variant states the fact; the `""` machine renders per the main.js:932 precedent (csr F8). Zero-profile case byte-identical (P1).
- **ODP-6 (selection redirect — REWRITTEN, csr F5)** — display-level, reversible, no write-back (S6). Rejected: persisting the resolved id (state mutation for a reversible redirect; `this.pool`'s writers stay exactly the three they are today).
- **ODP-7 (forget/status anchoring)** — both anchor the visibility-resolved `current` (B4.3/B4.4); no special casing.
- **ODP-8 (agent-menu — REWRITTEN, csr F4)** — the menu inherits through the shared seam **plus one direct edit**: main.js:113's sectioning joins the filtered set. "Zero menu edits" was false (a direct `poolProfiles()` consumer outside the twin pin).
- **ODP-9 (hint suppression vs the loopback set)** — `localGatewayDecision` keeps its exact-address suppression this round (host-side; hidden ≡ visible on the host); the localhost-spelling non-suppression is a recorded known boundary (B4.7), fixable in a later round if it ever bites.

## 8. Acceptance criteria (product level; seams named for pd)

- **P1** — S1/S5 byte-identity: every existing rig pin stays green; `visiblePoolProfiles("")`/non-local visibility returns the full set (unit-pinned).
- **P2** — S2/S3 hiding: all seven scoped consumers respect the function (unit + source pins, including the :1918/:1920 pair and the pre-read resolution B4.4); the defensive reachability assertion (B5); **negative pin, enumerated form (csr N2 + R3-1/R3-2): every `poolProfiles()` consumer OUTSIDE B4.7's amended allowlist reads the set through `visiblePoolProfiles`** — pinned by the enumerated allowlist over the two product mods (rig hits are assert-side harness), not a bare codebase scan.
- **P3** — S4 legacy: address-rule derivation pinned; **P6's matrix** pins 判定 precision across the loopback set with poolBase pre-flighted fixtures (csr F9: bracketed/portless IPv6, localhost spellings, schemeless hosts; plus non-loopback negatives).
- **P4** — scoped empty state: zero-visible-but-≥1 renders the variant with the `""`-convention machine name; zero-at-all renders today's copy.
- **P5** — binding persistence: save stamps `bound: ""` **unconditionally** (csr F1); replace re-stamps; never a form field (negative pin).
- **P6** — see P3's matrix (merged); fixtures include the **bare-`::1` unparseable case** and the **`::1:3425` port-strip case** exercising §4's fallback arms (csr N3/R3-3).
- **P7** — machine-switch flow: no new refresh trigger; the drift block untouched; sourceDetect untouched (B7 — pin its body's availability line unchanged).
- **P8** — agent-menu sectioning: hidden pools get no section (unit/source pin on the :113 consumer); named-hidden-id `panelRows` returns `[]` (unit pin).

## 9. Risks & mitigations

- **R1 — stale `this.pool` references a hidden id** → panelRows returns `[]` for explicit hidden ids; display resolves through the visible set (B4.1/B4.3/B4.4); reversible on return (S6).
- **R2 — orphaned MAGPIE_OK records on B** → harmless (never consulted while hidden); forgetPool sweeps; no action.
- **R3 — scoped copy misleads when the bound machine is offline** → the copy states belonging, not reachability.
- **R4 — render/refresh drift** → visibility recomputes only at refresh boundaries; no new async surface.
- **R5 — twin drift** → exports live in providers.js; the first rig pin enforces. The ONE menu-side edit (:113) is outside the twin pin — called out for the outer review's attention.
- **R6 — sourceDetect regression (round-1 draft) eliminated by B7** — pinned unchanged (P7).

## 10. Docs surface (rides the pd commit)

- provider-menu/RECIPE.md :51 (connect bullet): the binding + visibility sentence (a loopback-endpoint profile belongs to the machine where Herdr runs; other machines' magpie views hide it; chips/status/forget follow the active machine). RECIPE :50's "the magpie tab with no gateway" sentence gains the visible-set reading (csr F10 note).
- DESIGN.md: ADR 27 (the ruling; ODP-1's model argument; B7's withdrawal rationale; the seven consumers + the un-scoped inventory; superseded-refusal note; the csr round-1 blockers as the revision trail).
- README.md + README.zh-CN.md: one sentence in the gateway-connect paragraph.
- REVIEW.md: next pass entry.

## 11. Pipeline

1. **csr (thick)** — round 1: ISSUES(11) folded (F1-F11). Round 2: ISSUES(3) folded (N1-N3, C1) — all round-1 folds verified closed. Round 3: ISSUES(3) narrow (R3-1 sourceDetect allowlist omission — a P2/P7 pin collision; R3-2 provisionDialog inventory addition; R3-3 `::1:3425` port-strip arm) — folded; N1's fold confirmed closed, all other anchors verified. Round 4: R3-1/R3-2/§11 CONFIRMED (consumer enumeration closed against a re-verified code baseline); R3-3 REFUTED — the plain `:PORT` strip regressed bare `::1` (strips to `:`, non-local, footgun re-exposed) → folded as the remainder-guarded arm (csr R4-1) + header status line fixed (R4-2). Round 5: re-confirm R4-1/R4-2 only (target: SUBSTANTIVE). 异源 leg: `hetero_review.py` not armed in this environment — degradation recorded; breadth compensated by multi-round same-family + orchestrator verification.
2. **psv** — full pipeline → `docs/local-gateway-binding.prd.psv-record.md`; oracles: MOD @ the pd-base HEAD, MAG @ `0c7e192902aa` — **explicitly including the §1 matrix's MAG-side rows** (csr F11: round 1 verified them provider-side only), plus the two prior psv records as durable citations.
3. **pd** — frozen Intent Blueprint (B1-B7 + P1-P8) → RED → GREEN → exclusive rig → outer review (+ the honest 异源 note) → fix round → docs ride the commit.
