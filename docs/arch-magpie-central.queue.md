---
queue_version: v1
frozen_at: 2026-12-07
plan_ref: docs/arch-magpie-central.research.json
authority_chain:
  - docs/arch-magpie-central.research.json
status: frozen
---

# Plan Queue — research

FROZEN plan interpretation emitted by blueprint-crafting `freeze`. Read-only for the executor; revise only via the Revision Channel (`status` -> `revising` -> edit + queue_version bump -> `status: frozen`). See parallel-development `references/plan-driven-mode.md`.

## Summary (checkpoint view)

1 item(s). DoD source: docs/arch-magpie-central.research.json.

## Items

```json
[
  {
    "item_id": "R1",
    "seq": 1,
    "depends_on": [],
    "dod_ref": "docs/arch-magpie-central.research.json#staging",
    "title": "magpie-central research consumed by the source-abstraction design round",
    "scope": "The frozen claims (magpie capabilities incl. Management-API minting constraints, tailnet addressing/join/policy, NAS Docker capability class, mod-side primitives) stage five design decisions: (1) client provisioning flow (install + join via auth key), (2) address plan (MagicDNS name), (3) tailnet policy posture (grants on tcp:3425), (4) key-provisioning channel (shared gateway key vs admin-any minting — note the one-time secret return and the hand-created admin key), (5) NAS capability detection — whose mechanism is explicitly a spike plus a human ruling: the mod's exec channel reaches only herdr-managed machines, not a NAS.",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  }
]
```
