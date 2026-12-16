---
queue_version: v1
frozen_at: 2026-12-16
plan_ref: docs/arch-session-copy-grok-pi.md
authority_chain:
  - docs/arch-session-copy-grok-pi.md
  - DESIGN.md
  - docs/architecture-pattern-assessment.md
  - docs/pi-coding-agent.research.md
  - docs/guide-harness.md
status: frozen
---

# Plan Queue — arch-design

FROZEN plan interpretation emitted by blueprint-crafting `freeze`. Read-only for the executor; revise only via the Revision Channel (`status` -> `revising` -> edit + queue_version bump -> `status: frozen`). See parallel-development `references/plan-driven-mode.md`.

## Summary (checkpoint view)

6 item(s). DoD source: docs/arch-session-copy-grok-pi.md.

## Items

```json
[
  {
    "item_id": "T1",
    "seq": 0,
    "depends_on": [],
    "dod_ref": "docs/arch-session-copy-grok-pi.md#10-工作包与完成判据dod",
    "title": "HARNESS[app].migrate 策略化与传输 helper 重构",
    "scope": "providers.js 双胞胎定义 HARNESS[app].migrate 契约并把 Claude/Codex 现有 find/place/resume 实现迁入 HARNESS.claude.migrate / HARNESS.codex.migrate；低层 readB64/writeB64/writeTextChunked/splitText 从 migrate.js 移至 providers.js 并导出（migrate.js 单向导入 providers，保持无环）；migrate.js 移除 per-harness 会话分发；main.js 对 Claude/Codex 改走 HARNESS[app].migrate；新增共用 codexLiveHome(machine)（= ccOverrideDir(\"codex_config_dir\", \".codex\") 去尾斜杠，与 launch pin 同一字符串，保留相对 verbatim，~ 已展开），Codex 的 find/place/launch/officialSessionRoot 共用（Claude 根不变：~/.claude / account-dir）；Codex find 搜索 <codexLiveHome>/sessions、place 落 <codexLiveHome>/sessions/...（不再固定 $HOME/.codex）；HARNESS-REG 更新 dispatch 账目并断言 claude/codex 的 migrate 字段/类型/resumeArgs 形状（Grok/Pi 由 T3/T4 加入；全 key 循环由 T2 补齐）；TDD RED-first",
    "source_location": "docs/arch-session-copy-grok-pi.md §3, §5.1, §5.3, §10 T1",
    "open_decisions": [
      {
        "id": "ODP-sc-store-path",
        "kind": "resolve-now",
        "resolution": "keyed 稳定根采用 $HOME/.herdr-provider-menu/<app>（0700，仅会话/历史）— 依据 §4 D2 与 §9 E1/E2；不用 live home 或 TMPDIR"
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
      "T1",
      "T3",
      "T4"
    ],
    "dod_ref": "docs/arch-session-copy-grok-pi.md#10-工作包与完成判据dod",
    "title": "main.js 会话复制识别、拒绝句与分发",
    "scope": "providers.js 导出 APP_OF = { claude-code:claude, codex:codex, grok-build:grok, grok:grok, pi:pi } 与纯 helper copyStartDecision(focusApp)（own-property 查找；无 app 与未映射 app 两句拒绝，不设不可达第三分支）；main.js 导入 copyStartDecision 并在 startMove/runCopy 走 HARNESS[app].migrate；无会话句使用 migrate.label；HARNESS-REG 增加全 Object.keys(HARNESS) 的 migrate {label,find,place,resumeArgs} 循环断言、APP_OF 值 ∈ HARNESS key 且策略带完整 migrate、copyStartDecision 独立期望值用例、无会话/拒绝句与 dispatch 扫描账目",
    "source_location": "docs/arch-session-copy-grok-pi.md §4 D6, §5.2, §5.3, §10 T2",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T3",
    "seq": 2,
    "depends_on": [
      "T1"
    ],
    "dod_ref": "docs/arch-session-copy-grok-pi.md#10-工作包与完成判据dod",
    "title": "Grok 会话 find/place/resume 与 keyed 稳定会话存储",
    "scope": "新增共用 grokLiveHome(machine)（= ccOverrideDir(\"grok_config_dir\", \".grok\") 去尾斜杠，与 Grok official launch pin 同一解析/相对 verbatim），launch/officialSessionRoot/find 共用；grokHarness 增加 officialSessionRoot(live-home) 与 migrate{label,find,place,resumeArgs}：扫描 live/stable agent-host/sessions/<id>/meta.json 按 workspacePaths+updatedAt 找最新，递归 base64 复制会话目录全部普通文件（含若存在的 session.sqlite-wal/-shm 侧车）并重写 meta.workspacePaths=[dstRoot]，返回 id，resumeArgs=[--resume,id,prompt]；grokLaunch keyed 分支以 umask 077 mkdir 稳定 $HOME/.herdr-provider-menu/grok/{agent-host/sessions,sessions} 并把 $h/agent-host/sessions 与 $h/sessions symlink 进去；official 不变；rig 夹具覆盖匹配/newest/多文件二进制/损坏/缺 id/keyed vs official root/launch 脚本 pin",
    "source_location": "docs/arch-session-copy-grok-pi.md §4 D3/D4/D5, §5.2, §5.3, §9 E1/E2/E2b/E6, §10 T3",
    "open_decisions": [
      {
        "id": "ODP-sc-grok-transport",
        "kind": "resolve-now",
        "resolution": "Grok keyed 用 $h/agent-host/sessions（及 $h/sessions）符号链接接入稳定 store — 依据 §9 E2 本机 2.0.15 scratch 探测写入与 sessions list 均成功"
      },
      {
        "id": "ODP-sc-grok-legacy",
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
      "T1"
    ],
    "dod_ref": "docs/arch-session-copy-grok-pi.md#10-工作包与完成判据dod",
    "title": "Pi 会话 find/place/resume 与 keyed 稳定会话目录",
    "scope": "piHarness 增加 officialSessionRoot(piLiveHome) 与 migrate{label,find,place,resumeArgs}：在 stable 平铺 sessions/*.jsonl 与 official <liveHome>/sessions/<encoded-cwd>/*.jsonl 按 mtime+header cwd 找最新，base64 读写整文件仅重写首行 cwd（保留其余行），keyed 目标落 $HOME/.herdr-provider-menu/pi/sessions/<basename>，official 落 <root>/sessions/<encoded(dstRoot)>/<basename>，返回目标绝对路径，resumeArgs=[--session,path,prompt]；piLaunch keyed 在 PI_UNSET_HYGIENE 后设置 PI_CODING_AGENT_SESSION_DIR 并 umask 077 创建稳定目录；official 不变；rig 夹具覆盖两种布局/匹配/重写/坏 header/目标路径/launch 脚本 pin",
    "source_location": "docs/arch-session-copy-grok-pi.md §4 D2/D4/D5, §5.2, §5.3, §9 E3, §10 T4",
    "open_decisions": [
      {
        "id": "ODP-sc-pi-resume",
        "kind": "resolve-now",
        "resolution": "Pi place 返回目标绝对路径，resumeArgs=[--session,path,prompt] — 依据 §9 E3 dist SessionManager.open 保留 explicitPath 且 cli.md 支持 --session <path|id>"
      }
    ],
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T5",
    "seq": 4,
    "depends_on": [
      "T1",
      "T2",
      "T3",
      "T4"
    ],
    "dod_ref": "docs/arch-session-copy-grok-pi.md#10-工作包与完成判据dod",
    "title": "文档、指南、RECIPE、README、ADR/REVIEW 与 extending-provider-menu skill 同步",
    "scope": "docs/guide-harness.md 增加 session-copy contract（HARNESS[app].migrate/APP_OF/稳定存储/resume 形状），并把现有 'Session migration is a per-harness, later-phase opt-in … Ship a leg without migration first' 规则替换为必需契约、把 migrate 加入 strategy contract 必需字段列表；同步改写指南旧迁移句：Pi fit-gate 第 5 行 'fresh scratch dirs are ephemeral worlds (a stable per-identity dir is the migration leg's)'、Grok world-axis 段 'a FRESH scratch home per launch mints a new sessions world each time ... requires a stable per-identity scratch home'、'sessions land in the scratch dir under $TMPDIR and are not visible to the next launch (stable per-identity home owed to the migration leg)'、'(the exemption ledger records the residual UI/session-copy branches until their migration triggers)'，并全文扫掉残留 'later phase / migration leg / owed to the migration leg / ephemeral worlds / opt-in' 迁移措辞；provider-menu/RECIPE.md 与 agent-menu/RECIPE.md 更新文案/会话存储披露；README.md 与 README.zh-CN.md 更新用户可见说明（旧 'Focus a Claude Code or Codex terminal'/'stage the focused Claude Code or Codex session'/'A stable per-identity directory is a later phase.' 及中文对应句全部替换）；DESIGN.md ADR 31；REVIEW.md Pass 118；.claude/skills/extending-provider-menu/SKILL.md 覆盖会话复制场景（新腿必须实现 migrate/APP_OF/officialSessionRoot/稳定会话存储与 rig 元测试）；文档以符号/行为/rig 组为锚点，不写易腐行号",
    "source_location": "docs/arch-session-copy-grok-pi.md §4 D7, §6, §8, §10 T5",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  },
  {
    "item_id": "T6",
    "seq": 5,
    "depends_on": [
      "T1",
      "T2",
      "T3",
      "T4",
      "T5"
    ],
    "dod_ref": "docs/arch-session-copy-grok-pi.md#10-工作包与完成判据dod",
    "title": "全量验证与双环审查折入",
    "scope": "运行 node scripts/rig/test.mjs、node --check、twin cmp、git diff --check；按 parallel-development 外环运行 solidforge:code-reviewer，并按高 stakes 触发异源 adversarial 复核；所有 findings 修复并记录 REVIEW Pass 118；必要文档同步；最终报告",
    "source_location": "docs/arch-session-copy-grok-pi.md §10 T6",
    "blueprint_subset": [],
    "producer": "blueprint-crafting",
    "plan_model_version": "v1"
  }
]
```
