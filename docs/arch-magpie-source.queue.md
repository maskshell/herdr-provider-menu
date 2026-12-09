---
queue_version: v1
frozen_at: 2026-12-07
plan_ref: docs/arch-magpie-source.md
authority_chain:
  - docs/arch-magpie-source.md
  - docs/arch-magpie-central.research.json
  - DESIGN.md
status: frozen
---

# Plan Queue — arch-design

FROZEN plan interpretation emitted by blueprint-crafting `freeze`. Read-only for the executor; revise only via the Revision Channel (`status` -> `revising` -> edit + queue_version bump -> `status: frozen`). See parallel-development `references/plan-driven-mode.md`.

## Summary (checkpoint view)

7 item(s). DoD source: docs/arch-magpie-source.md.

## Items

```json
[
  {
    "item_id": "T1",
    "seq": 1,
    "depends_on": [],
    "dod_ref": "docs/arch-magpie-source.md#10-工作包与完成判据",
    "title": "源接口层（sourceDetect/profile/readCards，twin）",
    "scope": "providers.js 源抽象：三态探测、profile shared 键族、统一卡形；cc-switch 分支零差",
    "parallel_group": "A",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  },
  {
    "item_id": "T2",
    "seq": 2,
    "depends_on": [
      "T1"
    ],
    "dod_ref": "docs/arch-magpie-source.md#10-工作包与完成判据",
    "title": "magpie 读后端（Management API 客户端 + 卡铸形 + 三态分类）",
    "scope": "exec curl 客户端、providers/routing-groups 铸卡、401/403/不可达分类",
    "parallel_group": "A",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  },
  {
    "item_id": "T3",
    "seq": 3,
    "depends_on": [
      "T2"
    ],
    "dod_ref": "docs/arch-magpie-source.md#10-工作包与完成判据",
    "title": "launch 合成（池卡 payload + P2/P4 二象分流）",
    "scope": "env/codex 条目指 gateway、loopback/直连分流、模型 id 透传",
    "parallel_group": "A",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  },
  {
    "item_id": "T4",
    "seq": 4,
    "depends_on": [
      "T3"
    ],
    "dod_ref": "docs/arch-magpie-source.md#10-工作包与完成判据",
    "title": "provision 层（探测链 + 同意弹窗 + key 通道）",
    "scope": "P1/P3 探测、安装/接入弹窗（增量措辞）、/dev/shm 通道、记忆键、总开关",
    "parallel_group": "B",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  },
  {
    "item_id": "T5",
    "seq": 5,
    "depends_on": [
      "T4"
    ],
    "dod_ref": "docs/arch-magpie-source.md#10-工作包与完成判据",
    "title": "面板 UI（行裁剪 + 池选择器 + 卡渲染 + 三态提示 + agent-menu 同层）",
    "scope": "main.js 双包 UI",
    "parallel_group": "B",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  },
  {
    "item_id": "T6",
    "seq": 6,
    "depends_on": [
      "T3"
    ],
    "dod_ref": "docs/arch-magpie-source.md#10-工作包与完成判据",
    "title": "跨源守卫（vendor 放行/管理器锚定拒绝 + borrow 提示行 + staged 守卫）",
    "scope": "D7 矩阵落地",
    "parallel_group": "B",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  },
  {
    "item_id": "T7",
    "seq": 7,
    "depends_on": [
      "T4",
      "T5",
      "T6"
    ],
    "dod_ref": "docs/arch-magpie-source.md#10-工作包与完成判据",
    "title": "文档与全量验证",
    "scope": "RECIPE×2、README×2、DESIGN §+ADR、rig 全量、check、沙箱全链、真机轮标记",
    "parallel_group": "C",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v0"
  }
]
```
