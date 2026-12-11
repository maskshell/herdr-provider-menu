---
queue_version: v1
frozen_at: 2026-12-11
plan_ref: docs/guide-bus.md
authority_chain:
  - docs/guide-bus.md
  - DESIGN.md
  - provider-menu/RECIPE.md
  - provider-menu/mods/provider-menu/providers.js
status: frozen
---

# Plan Queue — arch-design

FROZEN plan interpretation emitted by blueprint-crafting `freeze`. Read-only for the executor; revise only via the Revision Channel (`status` -> `revising` -> edit + queue_version bump -> `status: frozen`). See parallel-development `references/plan-driven-mode.md`.

## Summary (checkpoint view)

1 item(s). DoD source: docs/guide-bus.md.

## Items

```json
[
  {
    "item_id": "B1",
    "seq": 1,
    "depends_on": [],
    "dod_ref": "docs/guide-bus.md#the-card-contract-the-seam-normative-here-consumed-by-the-harness-guide",
    "title": "citation drift duty: keep both guides' line-cites accurate across refactors",
    "scope": "the guides pin providers.js line numbers at spec-version 1; any refactor that moves a cited function updates the cites in the same commit (both guides, both packages' twin included)",
    "parallel_group": "A",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  }
]
```
