---
queue_version: v1
frozen_at: 2026-12-07
plan_ref: docs/arch-sheet-compat.md
authority_chain:
  - docs/arch-sheet-compat.md
status: frozen
---

# Plan Queue — arch-design

FROZEN plan interpretation emitted by blueprint-crafting `freeze`. Read-only for the executor; revise only via the Revision Channel (`status` -> `revising` -> edit + queue_version bump -> `status: frozen`). See parallel-development `references/plan-driven-mode.md`.

## Summary (checkpoint view)

6 item(s). DoD source: docs/arch-sheet-compat.md.

## Items

```json
[
  {
    "item_id": "T1",
    "seq": 1,
    "depends_on": [],
    "dod_ref": "docs/arch-sheet-compat.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "sheet 分叉 provider-menu-tabs",
    "scope": "agent-menu/mods/provider-menu-tabs/：出厂 sheet-tabs 整文件夹克隆 + main.js tab-new 回调 openOverlay mod \"new-menu\"→\"agent-menu\" 一行 diff + mod.json {place:none,title:Sheet tabs}；rig pin：provider-menu-tabs 对出厂 sheet-tabs 恰一行 diff；my-tabs（冻结）按锚点语义 pin（tab-new 行仅 overlay 目标不同）",
    "source_location": "docs/arch-sheet-compat.md §10 T1",
    "parallel_group": "code",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T2",
    "seq": 2,
    "depends_on": [
      "T1"
    ],
    "dod_ref": "docs/arch-sheet-compat.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "传感器 + create 双形态",
    "scope": "p1-install.sh 形态判定只裁决 create 路径（读 $CFG/layouts/main.json 含 sheet-tabs=新形态；读不到=老形态+诚实句）；两分叉无条件随包安装（place:none 惰性）；create 路径 sheet wrap（work 列 tabs 块原位换 tabs-row[provider-menu-tabs+PILL]，size 继承 px46）；老路径不动；cloned_from 照旧带 base_fp",
    "source_location": "docs/arch-sheet-compat.md §10 T2",
    "parallel_group": "code",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T3",
    "seq": 3,
    "depends_on": [
      "T2"
    ],
    "dod_ref": "docs/arch-sheet-compat.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "walk 双形态 + dock spike",
    "scope": "接线按块自身 mod 名映射（tabs→my-tabs、sheet-tabs→provider-menu-tabs），与机器形态无关；wrap/pill 按块形态；新形态面板 dock 位置 sandbox spike（根级第三列 vs sheet 行内），测得回填 §4/D3 与 §9；0.1.20 全链走查（克隆/接线/dock/+ 开弹窗）",
    "source_location": "docs/arch-sheet-compat.md §10 T3",
    "parallel_group": "code",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T4",
    "seq": 4,
    "depends_on": [
      "T3"
    ],
    "dod_ref": "docs/arch-sheet-compat.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "升级路径如实化",
    "scope": "重跑安装器在形态变更时的两句引导（never converts a layout's shape + re-base 指引；接线 walk 照常——D5 是接线机制本身）；RECIPE Watch out：老克隆不动/回退场景不支持/删除 provider-menu-tabs 的后果/re-base 是换新观感唯一路径；rig：两 fixture 分立——克隆断言字节不变，手造 plain-tabs 断言按 D5 接线且打印句如实",
    "source_location": "docs/arch-sheet-compat.md §10 T4",
    "parallel_group": "code",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T5",
    "seq": 5,
    "depends_on": [
      "T3"
    ],
    "dod_ref": "docs/arch-sheet-compat.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "文档与预览",
    "scope": "RECIPE×2（两代分叉如实描述+provider-menu-tabs 条目）、README×2（显示名句：出厂 main 在设置里显示为 Herdr）、DESIGN.md 新节+ADR 15；panel 预览按 0.1.20 形态重摄（Dark/2×/双文件/假身份）",
    "source_location": "docs/arch-sheet-compat.md §10 T5",
    "parallel_group": "post-code",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T6",
    "seq": 6,
    "depends_on": [
      "T4",
      "T5"
    ],
    "dod_ref": "docs/arch-sheet-compat.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "全量验证",
    "scope": "rig 全绿 + herdr-app check 双包显式查看 + sandbox 双形态走查（0.1.18 路径回归 + 0.1.20 全链）+ 真机轮标记待办（用户轮，沿 ADR 13 先例）",
    "source_location": "docs/arch-sheet-compat.md §10 T6",
    "parallel_group": "post-code",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  }
]
```
