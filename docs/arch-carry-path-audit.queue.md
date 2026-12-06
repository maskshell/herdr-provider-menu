---
queue_version: v1
frozen_at: 2026-12-06
plan_ref: docs/arch-carry-path-audit.md
authority_chain:
  - docs/arch-carry-path-audit.md
status: frozen
---

# Plan Queue — arch-design

FROZEN plan interpretation emitted by blueprint-crafting `freeze`. Read-only for the executor; revise only via the Revision Channel (`status` -> `revising` -> edit + queue_version bump -> `status: frozen`). See parallel-development `references/plan-driven-mode.md`.

## Summary (checkpoint view)

7 item(s). DoD source: docs/arch-carry-path-audit.md.

## Items

```json
[
  {
    "item_id": "T1",
    "seq": 0,
    "depends_on": [],
    "dod_ref": "docs/arch-carry-path-audit.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "audit 纯函数族",
    "scope": "providers.js：classifyPath / pathTokens / 槽位 walkers / auditCarry / auditNote + rig 纯函数 pins（分类每类、shell 串 vs argv 元素、env 键不现值断言）；providers.js 每步改动随步同步 agent-menu twin（rig 自同步硬门在测试运行前退出）",
    "source_location": "docs/arch-carry-path-audit.md §3, §4 D4/D5/D9, §5 twin 契约, §10 T1",
    "open_decisions": [
      {
        "id": "odp-entity-carry",
        "kind": "deferred"
      }
    ],
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T2",
    "seq": 1,
    "depends_on": [
      "T1"
    ],
    "dod_ref": "docs/arch-carry-path-audit.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "存在性批检",
    "scope": "checkPaths 双机批 exec + null 语义 + rig（假机器 A/B：src 缺 / dst 缺 / 未知三态）；twin 随步同步",
    "source_location": "docs/arch-carry-path-audit.md §3, §4 D6, §7, §10 T2",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T3",
    "seq": 2,
    "depends_on": [
      "T1",
      "T2"
    ],
    "dod_ref": "docs/arch-carry-path-audit.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "hooks 政策与审计出参",
    "scope": "HOOKS shared 键 + claudeHarness.launch 剥离（声明 src 与 info 形参，调度零改动）+ 双 harness info.audit + rig 剥离组 + vendored shim（scripts/rig/node_modules/herdr/herdr.js）增可注入 shared 存储（off 态走真 launch 路径、on 态经注入 store）+ twin 随步同步",
    "source_location": "docs/arch-carry-path-audit.md §4 D1/D2/D3, §5 契约, §10 T3",
    "open_decisions": [
      {
        "id": "odp-policy-scope",
        "kind": "deferred"
      },
      {
        "id": "odp-windows-audit",
        "kind": "deferred"
      }
    ],
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T4",
    "seq": 3,
    "depends_on": [
      "T3"
    ],
    "dod_ref": "docs/arch-carry-path-audit.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "面板 UI",
    "scope": "mcp 行 hooks 段 + Carry-over 对话框（520×440，预览段）+ borrow 行 + notice 渲染 + 迁移流（main.js:763）接 info、auditNote 入 notice；sandbox 走查 §9 的 sandbox 可观行（argv 级行属 T3 rig；会话级行与迁移流行属 T7 真机——迁移流 T4 做代码级断言：runCopy 传 info、notice 渲染）",
    "source_location": "docs/arch-carry-path-audit.md §4 D8, §9, §10 T4",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T5",
    "seq": 4,
    "depends_on": [
      "T3"
    ],
    "dod_ref": "docs/arch-carry-path-audit.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "twin 验证与注记",
    "scope": "agent-menu RECIPE 注记如实改写（跨机窗口句，不复述旧绝对句）+ twin 断言与 agent-menu check 终验",
    "source_location": "docs/arch-carry-path-audit.md §3, §5 twin 契约, §10 T5",
    "parallel_group": "post-code",
    "open_decisions": [
      {
        "id": "odp-agentmenu-surface",
        "kind": "deferred"
      }
    ],
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T6",
    "seq": 5,
    "depends_on": [
      "T4"
    ],
    "dod_ref": "docs/arch-carry-path-audit.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "文档与预览",
    "scope": "DESIGN.md §4 小节 + ADR 14；两包 RECIPE；preview 重摄（Dark/2×/width 双文件）",
    "source_location": "docs/arch-carry-path-audit.md §6, §9, §10 T6",
    "parallel_group": "post-code",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T7",
    "seq": 6,
    "depends_on": [
      "T5",
      "T6"
    ],
    "dod_ref": "docs/arch-carry-path-audit.md#10-工作包与完成判据iteration-视图dod_ref-由此表兑现",
    "title": "全量验证",
    "scope": "rig 全绿 + sandbox UI 轮 + check 显式查看 + 真双机 E2E（用户轮，坏路径 fixtures，含迁移流跨机形态的剥离与 notice 观察）+ --settings 与目标机 hooks 合并语义的一次性测量（实测后方可把 D8 对话框措辞从软形态写死）",
    "source_location": "docs/arch-carry-path-audit.md §4 D8, §9, §10 T7",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  }
]
```
