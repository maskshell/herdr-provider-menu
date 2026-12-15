---
queue_version: v1
frozen_at: 2026-12-11
plan_ref: docs/guide-harness.md
authority_chain:
  - docs/guide-harness.md
  - docs/guide-harness.research.json
  - DESIGN.md
  - provider-menu/RECIPE.md
  - provider-menu/mods/provider-menu/providers.js
status: frozen
---

# Plan Queue — arch-design

FROZEN plan interpretation emitted by blueprint-crafting `freeze`. Read-only for the executor; revise only via the Revision Channel (`status` -> `revising` -> edit + queue_version bump -> `status: frozen`). See parallel-development `references/plan-driven-mode.md`.

## Summary (checkpoint view)

2 item(s). DoD source: docs/guide-harness.md.

## Items

```json
[
  {
    "item_id": "H1",
    "seq": 1,
    "depends_on": [],
    "dod_ref": "docs/guide-harness.md#the-fit-gate-run-before-writing-code",
    "title": "grok leg fit-gate spike: the experiment-open items on a real machine",
    "scope": "loopback http scheme acceptance; pool/model id grammar through -m; TUI-with-API-key-only behavior; subscription-vs-API-key gating at runtime; whether the unified 2.0 CLI proxies custom providers the way the Cursor-era backend did (the real criterion 2); sub-agent inheritance of custom providers on the unified 2.0 CLI; GROK_HOME scratch-home identity channel (world-axis caveat written down)",
    "parallel_group": "A",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  },
  {
    "item_id": "H2",
    "seq": 2,
    "depends_on": [
      "H1"
    ],
    "dod_ref": "docs/guide-harness.md#the-strategy-contract",
    "title": "grok harness leg (gated on H1's measured answers)",
    "scope": "HARNESS entry + classify/launch per the invariants (env identity, handoff secrets, no argv key, UNSET list, extras discipline), cardNote reasons including the auth-precedence dim rule, command-name detection accepting grok and cursor-agent, RECIPE/README/DESIGN ADR in the same commit, rig pins per the guide",
    "parallel_group": "A",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  }
]
```
