# PRD — local magpie gateway connect affordance

- date: 2026-12-15 · status: csr-converged (ISSUES(13) folded) → pd-converged (blueprint frozen @65bd5f0; rig 151/0; outer review CONVERGED + nit-1 coherence pin)
- authority chain (facts verified at the pinned commits; MOD ranges re-pinned at master `65bd5f0` per csr F2):
  - docs/magpie-official-audit.psv-record.md (74/74), docs/official-cards-audit.psv-record.md (general anchor)
  - MAG @ `0c7e192902aa`: internal/gateway/gateway.go:53-55 ("listens on loopback and accepts anything"); **gateway.go:49-51 (DefaultAddr — the port is configurable via Settings/MAGPIE_ADDR, csr F4)**; docs/reference.md:794-818 (key read, `GET /v1/magpie/limit`) + **:761/:1311 (`magpie gateway-key` mint, server-side, csr F8)**; docs/reference.md:605-613 (a joined remote is ONE provider row of kind remote — its pool's providers ride the row's fetched catalog, csr F1); internal/gui/providers.go:1459-1470 (account embed, nil-gated — a remote row carries none, csr F1)
  - MOD @ `65bd5f0`: poolPing providers.js:2146-2156 (keyless probe primitive), poolCards :1922-1961 (management read, panel-host exec :1932-1937), provisionState :2420-2452 (localJoined ledger), poolLaunchEndpoint :2165-2177 (loopback classification = catalog namespace match), poolBase :1979-1985 (normal endpoint form), sourceDetect Windows-read precedent (RECIPE :36/:77)

## Problem

A magpie daemon co-located with the panel host (its own provider inventory — keyed and account-backed entries the user signed into through magpie) has **no display surface in herdr**. The magpie tab lists only explicitly connected profiles; a remote gateway's management answer can never contain the local daemon's entries. The inventory is visible in magpie's own GUI but not where the user launches agents from. (User observation, 2026-12-15, after the audit-debts round.)

## Goal

Surface the local daemon's inventory through the **existing** magpie face — as a normal gateway profile — with a connect affordance that removes only the discovery friction. This feature adds **zero** new display or launch semantics; it adds one probe and one dialog hint.

## Non-goals

- The mod never mints, extracts, or reads key values — keys stay a paste-once user act (ADR 14/19/20; the API cannot mint).
- No silently created profiles: nothing is connected without the user completing the connect flow.
- No third source face; no background polling; no changes to remote-gateway flows or to cc-switch/plain-start faces.
- Not (mod-side) an import of harness-native logins into magpie — that is a magpie-repo ask, stays recorded.

## Scenarios

- S1 — panel host runs a magpie daemon with its own inventory: user sees the connect affordance, pastes the daemon's two keys once, its providers list in the magpie tab with all current tags. **Launches run through the local daemon — classified `direct` against its loopback address (the notice names `http://127.0.0.1:3425`), unless the profile's id happens to match the daemon's catalog namespace, in which case poolLaunchEndpoint classifies `loopback` (csr F3).**
- S2 — panel host joined a REMOTE gateway with `magpie daemon install`: the loopback probe answers too (the daemon fronts the joined pool). **Connected, the profile shows the daemon's OWN management table: the daemon's entries plus ONE untagged card for the joined remote ("Remote magpie …" — a joined remote is one provider row; its pool's providers ride that row's catalog, not separate rows; it carries no account embed, hence no login/family-fit tags, csr F1). This is a different, poorer card set than the remote profile's — not redundancy. To browse the joined pool per-provider, use the remote profile.** The hint still fires (ODP-5): the display is self-explanatory once seen, and suppression would hide real inventory in mixed setups.
- S3 — no daemon on the panel host: UI byte-identical to today (empty state untouched, no hint node, no probe debris).

## Behavior spec

- **B1 detection**: keyless probe (the poolPing primitive) against `http://127.0.0.1:3425` on the **panel host only** (the list is read there anyway — ODP-3). Fired **only when the connect dialog opens** (the empty state's button opens the same dialog — one mechanism, one fire; ODP-2, csr F10). **Covers the default address only** — a daemon on a configured port (Settings/MAGPIE_ADDR, docker publishes) answers but is not discovered; paste manually (csr F4). Any failure degrades to "no hint", never an error surface.
- **B2 affordance**: inside the connect dialog: when detection hits AND no recorded profile's poolBase already equals the probed address (duplicate suppression, csr F5), a dim hint line — "a magpie gateway is answering on this machine — http://127.0.0.1:3425" — click fills the endpoint field **only when that field is empty** (csr F9; a half-typed endpoint is never overwritten — the hint stays as a reminder). Neutral copy (ODP-1/S2): it does not claim "your local inventory" vs "a joined pool". Everything else in the dialog (keys, id, validation, the F-η replace arm) unchanged.
- **B3 after connect**: a normal profile. Chips/picker coexistence with the remote profile; downstream display byte-identical to any connected gateway; launch classification per S1's rule (not assumed loopback).
- **B4 windows**: the probe rides the panel host exactly like every gateway read — the same exec shape sourceDetect already runs on Windows machines (RECIPE :36/:77, csr F11); no new Windows surface, no gate changes.

## Resolved ODPs

- ODP-1 (joined-daemon ambiguity) → neutral copy + truthful S2 display semantics; no suppression (ODP-5).
- ODP-2 (where the affordance lives) → in-dialog hint only; empty state untouched; one probe per dialog open.
- ODP-3 (detection scope) → panel host only; the browsed-space machine is irrelevant (B1).
- ODP-4 (probe cadence) → dialog-open only; no polling — a daemon appearing later is picked up on the next dialog open (same re-read philosophy as the gateway view, RECIPE **:51**).
- ODP-5 (S2 suppression?) → **hint always fires** (subject to F5's duplicate suppression): a ledger-based join check would hide real inventory in mixed setups (own providers + a joined remote), adds a second exec per open, and the connected S2 display is self-explanatory (one card named "Remote magpie …"); RECIPE documents the S2 semantics.

## Acceptance criteria (product level; seams named per csr F6)

- P1 — no daemon: the dialog's props carry no hint field; **every existing rig pin stays green** (the byte-identity proxy) and the S3 empty state is untouched.
- P2 — daemon answering: the hint renders exactly when (probe hit ∧ no duplicate profile); the failure path renders nothing (named pin: probe-reason → no hint node); click fills only an empty endpoint field.
- P3 — connected: indistinguishable downstream from any other profile (chips, tags, usage); **launch classification pins assert the S1 rule (direct unless namespace match), not assumed loopback**.
- P4 — no code path creates a profile without the connect flow's Save completing (including the F-η replace arm).
- P5 — key values appear only in the paste fields; the probe and the hint carry no credential material.

## Docs surface (rides the pd commit; csr F7)

- provider-menu/RECIPE.md gateway-view connect bullet (:51 area): one sentence on the hint + the default-address probe + the S2 semantics (a connected loopback profile lists the daemon's own table; a joined remote is one untagged card).
- agent-menu/RECIPE.md: no change (the menu has no connect dialog).
- DESIGN.md: ADR 26 (probe-in-dialog ruling, ODP-5 rejection rationale, S1 classification truth).
- README.md + README.zh-CN.md: the gateway-connect paragraph gains the hint sentence.

## Pipeline

1. ~~csr — done: ISSUES(13) folded (F1-F12; F13 no-action).~~
2. psv — incremental only: new load-bearing facts (probe feasibility, classification rule) verify in-repo against the rig during pd.
3. pd — frozen Intent Blueprint (contracts/ACs from B1-B4 + P1-P5) → RED rig pins → GREEN → aggregation → outer review → docs ride the commit.
