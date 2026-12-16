# herdr-provider-menu — Grok / Pi 会话复制设计（设计 v1）

> Status: converged（process_converged true；rightness human_confirm_required）；实现见 DESIGN.md ADR 31 / REVIEW.md Pass 118。权威链：本文档 = 本特性的权威设计（on conflict, 本文档 wins；仓库级约定仍以 DESIGN.md 为准）。本设计扩展 DESIGN.md ADR 12（T12 会话迁移）与 ADR 30（HARNESS 策略注册表）到 Grok Build 2.0.15 与 Pi coding agent 1.10.0，并同步项目自带 `extending-provider-menu` skill 的会话复制场景。

## 1. 定位（positioning）

ADR 12 已定义会话复制的语义：把聚焦 agent 终端的会话连同工作区快照复制到另一台机器，以选定 provider 身份 resume；会话定位按“当前工作目录下最新会话”，放置目标按目标 harness 的会话根。当前实现只覆盖 Claude Code 与 Codex，且 `main.js` 的 `APP_OF` 只有 `"claude-code"`/`codex` 两个键：聚焦的 Grok/Pi 终端落入通用拒绝句 `not a Claude Code or Codex session`，既不识别它们，也不暴露“该 harness 尚未支持复制”的事实；同时 `migrate.js` 的 find/place/resume 与 `main.js` 的三处 `app === "codex"` 分支仍是 per-app 散落代码。

本设计做四件事：

1. **把会话复制收进策略对象**：`HARNESS[app].migrate` 成为每个 harness 策略对象的必需字段，承载 `find` / `place` / `resumeArgs` / `label`；`migrate.js` 退为无 per-harness 分支的传输/标记/清单层；`main.js` 只按 `HARNESS[app].migrate` 分发。
2. **识别四个 harness 并诚实拒绝其余**：`providers.js` 导出 `APP_OF`（覆盖 `claude-code`、`codex`、`grok-build` 及兼容别名 `grok`、`pi`）与纯决策 helper `copyStartDecision(focusApp)`；`main.js` 按决策结果区分无 app 终端与未映射 agent 终端，未映射句点名该 app 并列出可复制的四个 harness。
3. **给 keyed Grok/Pi 一个稳定会话世界**：keyed Grok/Pi 的配置仍保持每次 launch 的 scratch 隔离（不碰真实身份 home）；但会话存储指向 mod 自有的稳定目录 `$HOME/.herdr-provider-menu/<app>`，使会话跨终端/重启存活并可被“最新会话”发现；official（live-home）Grok/Pi 继续用各自 live home。
4. **实现 Grok/Pi 的 find/place/resume**：Grok 复制 `<session-id>/` 目录（`meta.json` 的 `workspacePaths` 重写为目标根）并用 `--resume <id> <prompt>`；Pi 复制 `.jsonl` 会话（首行 `cwd` 重写为目标根）并用 `--session <path> <prompt>`。两端都能在 keyed 与 official 之间正确放置/恢复。

同时把“新 harness 必须覆盖会话复制”的契约写入 `docs/guide-harness.md` 与 `.claude/skills/extending-provider-menu/SKILL.md`，避免下一条腿重演“UI 不识别 + 迁移分支散落”的漏接。

## 2. 不做什么（what-it-does-not-do）

- **不新增 UI 流程或按钮**：复用现有 `copy session` 聚焦终端 → 暂存卡 → 目标机器选目录 → provider 卡确认的 T12 流程；只改识别、放置、恢复与拒绝文案。
- **不迁移 Grok 的旧 `sessions/<encoded-cwd>/<id>/` 布局**：本机实测的 Grok 2.0.15（unified 2.0.15 / public 1.0.106）把会话写在 `<GROK_HOME>/agent-host/sessions/<session-id>/`（`meta.json` + `session.sqlite` + 附属文件）；旧的 `~/.grok/sessions/<encoded-cwd>/<session-id>/`（`summary.json`/`updates.jsonl` 等）在本机没有样本，无法验证元数据重写与 resume 语义，记为 deferred，不写猜测实现。若某机器只有旧布局会话，源端 find 会返回 “no grok session”，不假装成功。
- **不改写会话正文里的旧路径引用**：与 Claude/Codex 一致，只改会话元数据中的工作目录（Grok `meta.json` 的 `workspacePaths`；Pi 首行 header 的 `cwd`）；对话内容里的文件引用由默认 prompt（T12 的“新绝对根路径 + 平台 + 被排除依赖重装句”）提示 agent 重新定位。
- **不做跨 harness 会话转换**：Grok 会话只放回 Grok，Pi 会话只放回 Pi；不做格式互转。
- **不改 herdr-app / 不新增 mod API**：所有能力由现有 `exec` / `readTextFile` / `writeTextFile` / 文件通道完成。
- **不把 keyed Grok/Pi 的配置写进稳定存储**：`models.json`、`mcp.json`、`config.toml` 等仍留在 per-launch `mktemp` 的 scratch 配置目录（0700，随终端退出/OS 清理），稳定目录只放 Grok/Pi 自己写的会话数据（与 prompt history）。
- **不改变 official（live-home）Grok/Pi 的 launch 语义**：official 仍使用 cc-switch 配置的 live home；stable store 只在 keyed 路径引入。
- **不在 agent-menu 增加复制入口**：会话复制入口目前只在 provider-menu 面板（`startMove`）；本设计保持该范围。

## 3. 分层与架构（layering）

- **策略注册表层（`providers.js`，两包孪生）**：`HARNESS[claude|codex|grok|pi]` 的每个策略对象新增必需字段 `migrate`：
  - `migrate.label: string` — 无会话提示里的会话名词（`"claude session"` / `"codex rollout"` / `"grok session"` / `"pi session"`）。
  - `migrate.find(machine, root)` — 在源机器按工作目录 `root` 找最新会话，返回该 harness 的会话描述符（细节见 §5）；找不到返回 `null`。
  - `migrate.place(srcMachine, session, dstMachine, dstRoot, sessionRoot)` — 把源会话复制到目标机器并重写目标工作目录；返回可供 `resumeArgs` 使用的 resume token（字符串）；失败抛带原因的 error。
  - `migrate.resumeArgs(token, prompt)` — 返回附加到 provider launch 后的 argv 片段（字符串数组）。
  - `officialSessionRoot(card, machine)`：Grok/Pi 补上 hook — official `live-home` 卡返回其 live home 根；keyed / 非 official 返回 `null`（与 Claude/Codex 同语义；`null` 表示使用该 legs 的 keyed 默认放置根）。
- **传输层（`migrate.js`）**：保留通用工作区快照（manifest/marker/pack/transfer/verify）、`slugOf`、`newId`、平台探测、默认 prompt 等 harness 无关逻辑；把会话查找/放置/恢复参数从 `migrate.js` 移入 `HARNESS[app].migrate`。为保证 providers 的 place 实现复用同一套二进制/文本写入通道，原先 `migrate.js` 内部的低层 helpers（`readB64` / `writeB64` / `writeTextChunked` / `splitText` / `shellQuote` 依赖）移到 `providers.js` 并由 `migrate.js` 从 `providers.js` 导入（依赖方向保持 `migrate.js → providers.js`，无环；两包 `providers.js` 保持字节一致）。
- **UI/编排层（`provider-menu/mods/provider-menu/main.js`）**：`startMove` 用 `copyStartDecision(focus?.app)` 解析聚焦终端的 harness 与拒绝句，再调用 `HARNESS[app].migrate.find`；`runCopy` 调用 `HARNESS[m.app].migrate.place` / `resumeArgs`；`APP_OF` / `copyStartDecision` 与 `officialSessionRoot` 薄封装均由 `providers.js` 导出（twin，rig 可直接调用纯 helper）。
- **会话存储层**：
  - **Keyed Grok / Pi 稳定存储**（mod 自有，0700）：`$HOME/.herdr-provider-menu/grok/`（镜像 `GROK_HOME` 布局：`agent-host/sessions/<id>/`；`sessions/` 放 prompt history）与 `$HOME/.herdr-provider-menu/pi/sessions/`（作为 `PI_CODING_AGENT_SESSION_DIR`）。稳定存储只创建会话/历史数据目录，不存密钥或配置。
  - **Official Grok / Pi**：live home 由 `cc-switch` 的 `grok_config_dir` / `pi_config_dir` → 目标机 env → 默认 `~/.grok` / `~/.pi/agent` 解析（复用现有 `officialLiveHome` / `piLiveHome`）。
  - **Keyed launch 改造**：Grok 的 scratch-home launch 在 `$h` 内创建 `$h/agent-host/sessions` 与 `$h/sessions` 指向稳定目录的符号链接（GROK_HOME 配置隔离不变）；Pi 的 scratch agent dir launch 在 `PI_UNSET_HYGIENE` 后显式设置 `PI_CODING_AGENT_SESSION_DIR="$HOME/.herdr-provider-menu/pi/sessions"`（`PI_CODING_AGENT_DIR="$h"` 不变）。

## 4. 关键决策与理由（key-decisions-rationale）

- **D1 — 用 `HARNESS[app].migrate` 作为唯一 per-harness 会话复制面，而不是继续在 `main.js`/`migrate.js` 分叉。** 理由：ADR 30 已把其它 per-harness 面收进策略对象，会话复制是最后一个 app 分支集中地（`app === "codex"` 三处 + `APP_OF`）；集中后可被 HARNESS-REG 元测试要求存在与类型化。`migrate` 从上一轮评估中的“可选/延后”升为必需字段：四条已存在腿都必须支持会话复制；未来新增腿必须在同一提交里实现或明确拒绝。
- **D2 — Keyed Grok/Pi 会话放到 `$HOME/.herdr-provider-menu/<app>`，而不是写 live `~/.grok` / `~/.pi/agent`，也不是继续放 TMPDIR。** 理由：live home 属于 official 身份世界（Grok 的 `GROK_HOME` 若指 live 会带出 live auth 优先级陷阱；Pi 的 live agent dir 带用户自己的 auth/设置），keyed launch 必须保持“真实 home 不碰”的隔离；TMPDIR 则意味着会话随 OS 清理、不可复制且不可 resume。mod 自有稳定目录只承载会话数据，不放凭据，且 0700 保护。目录路径与 `~/.herdr-provider-menu` 命名在实现与 README/RECIPE 中公开披露。
- **D3 — Grok keyed 稳定存储用 scratch `$h` 内的目录符号链接接入，而不是把整个 `GROK_HOME` 改为稳定目录。** 理由：`GROK_HOME` 同时管 `config.toml`、skills、logs 等；把整个 home 持久化会持久化每次 launch 的临时配置（以及未来可能的敏感状态），也偏离 per-launch scratch 语义。只把 Grok 自己的会话目录 symlink 到稳定 store，实测（§9 E2）2.0.15 会沿符号链接写会话并能从 scratch home 看到/列出。Pi 有官方支持的 `PI_CODING_AGENT_SESSION_DIR`，直接设置该 env 即可。
- **D4 — Grok 的 resume 走 `--resume <id> <prompt>`；Pi 的 resume 走 `--session <absolute-path> <prompt>`。** Grok keyed/official 都以会话 id 在同 `GROK_HOME` 的会话树下检索，故 place 返回 id；Pi 的 `--session` 支持路径，`SessionManager.open` 保留显式路径并把该路径作为后续写回目标，因此 place 返回目标绝对路径（对 keyed 稳定目录和 official live home 统一，不依赖终端 cwd 与 encoded 目录名的匹配）。
- **D5 — Grok 只支持 2.0.15 实测的 `agent-host/sessions/<id>/` 目录布局；Pi 只支持 v1–v3 JSONL 会话文件头重写。** 理由：Grok 旧 `sessions/<encoded>/<id>/` 布局无本地样本，元数据字段未经验证；Pi 的会话格式稳定且文档化（header 第一行 JSON 含 `cwd`，树结构在后续行）。未覆盖布局在失败模式里诚实拒绝，不猜。
- **D6 — 拒绝句按“非 agent 终端 / 未支持 harness”区分，并抽成可测试的纯 helper。** 理由：T12 的 UX 需要可操作信息；把“聚焦在 shell”和“聚焦在尚不支持的 agent（如 OpenCode）”混成一句会误导。Grok/Pi 支持后，`copyStartDecision(focusApp)`（providers.js 导出，own-property 查找防原型键）返回 `{app, note}`：无 `app` 的终端 → `"Copy: the focused terminal is not an agent session."`；未映射的 7501 app → `"Copy: " + app + " sessions are not supported yet — Claude Code, Codex, Grok, and Pi can be copied."`。因为 `migrate` 是每个 `HARNESS` 策略的必需字段（rig 断言），不设“已注册但缺 migrate”的不可达第三分支；`APP_OF` 的值必须属于 `HARNESS` 键。
- **D7 — 会话复制契约写入 `docs/guide-harness.md` 与 `extending-provider-menu` skill，并加入 rig 元测试。** 理由：上一轮评估把“新 harness = 一个 HARNESS 条目”收口到注册表；若 skill 不覆盖会话复制，下一条腿会继续只改 launch/read 面而漏掉迁移。skill 的扩项、指南的策略契约段和 HARNESS-REG 元测试共同形成“写新腿前先看、写完后 rig 挡住”的双保险。

## 5. 跨边界契约（cross-boundary-contracts）

### 5.1 `HARNESS[app].migrate` 形状（必须，rig 断言）

```js
migrate: {
  label: string, // 无会话提示用词（如 "claude session" / "codex rollout" / "grok session" / "pi session"）
  find(machine, root) -> Promise<SessionDescriptor | null>,
  place(srcMachine, session, dstMachine, dstRoot, sessionRoot) -> Promise<string>, // resume token
  resumeArgs(token, prompt) -> string[],
}
```

- `find` 返回 `null` = 该工作目录下没有会话；不能抛“找不到”异常（异常只留给机器不可达/命令失败等真实错误，由 main 捕获显示）。
- `place` 的目标根规则：`sessionRoot` 非 null（official 卡）= 该值；`sessionRoot == null`（keyed 卡）= 该 harness 的 keyed 默认根。Claude 根不变：keyed `~/.claude`、official 由 `officialSessionRoot` 解析 account-dir/plain；Codex 的 **find/place/launch/officialSessionRoot 共用**新增 helper `codexLiveHome(machine)` = `ccOverrideDir(machine, "codex_config_dir", ".codex")` 去尾斜杠（相对/普通 override 保留既有 verbatim 语义，`~` 已由 `ccOverrideDir` 展开；无 override 即 `~/.codex`；launch 的 file-read 才做相对路径的机器 home absolutize，placement 与 pin 同一字符串；这修正了重构前 `findCodexSession`/`placeCodexSession` 固定 `$HOME/.codex` 与 keyed launch 的 `CODEX_HOME` override 不一致的既有裂缝）；Grok/Pi 用 `$HOME/.herdr-provider-menu/<app>`。
- `resumeArgs` 返回的 argv 片段必须能安全经 `launchArgv` 的 `extra` 通道追加到 provider launch；不含凭据。
- 四个 harness 的 resume 形状（rig 钉）：
  - Claude：`["--resume", uuid, prompt]`
  - Codex：`["resume", id, prompt]`
  - Grok：`["--resume", id, prompt]`
  - Pi：`["--session", absolutePath, prompt]`
  其中 `prompt` 为空时取 `"continue"`（沿用现有 `resumeArgs` 约定）。

### 5.2 会话描述符与 find/place 细节

- **Claude**：保持现有 `findClaudeSession` / `placeClaudeSession` 行为；描述符 `{uuid, dir, side}`；`place` 返回 `uuid`。
- **Codex**：保持现有描述符 `{rel}`、`recodeCodexMeta` 重写语义与 no-id 抛错行为，但 find 搜索 `<codexLiveHome(machine)>/sessions`、place 落 `<codexLiveHome(dstMachine)>/sessions/<rel>`（与 keyed/official launch pin、officialSessionRoot 同一解析；Claude 根不变：keyed `~/.claude`、official account-dir/plain）；`place` 返回 `meta.payload.session_id`。
- **Grok**：
  - 存储根：single helper `grokLiveHome(machine)` = `(await ccOverrideDir(machine, "grok_config_dir", ".grok")).replace(/\/+$/, "")`（与 Grok official launch 当前 `const live` 的解析完全一致；相对 override 保留既有 verbatim 语义）；keyed 稳定根 `$HOME/.herdr-provider-menu/grok`。launch、officialSessionRoot、find 共用 `grokLiveHome`。
  - 会话目录：`<grokRoot>/agent-host/sessions/<session-id>/`，含 `meta.json`（`sessionId`、`workspacePaths`、`updatedAtMs` 等）与 `session.sqlite` 及附属文件。
  - `find(machine, root)`：在 official live 根和 keyed 稳定根的 `agent-host/sessions/*/meta.json` 中查找 `workspacePaths` 包含 `root` 的最新会话（按 `updatedAtMs`，缺失时用文件 mtime），返回 `{id, dir}`（`dir` 为源机上的会话目录绝对路径）；无匹配返回 `null`。不读取旧 `sessions/<encoded>/<id>/` 布局。
  - `place(srcMachine, session, dstMachine, dstRoot, sessionRoot)`：目标会话根 = `sessionRoot ?? $HOME/.herdr-provider-menu/grok` on dst；目标路径 `<root>/agent-host/sessions/<id>/`；递归复制会话目录下全部普通文件（二进制安全）；其中 `meta.json` 解析后把 `workspacePaths` 重写为 `[dstRoot]`（保留其他字段），其余文件原样复制；若源 `meta.json` 缺失/非 JSON 或 `sessionId` 缺失/与目录 id 不一致，抛出明确错误。返回 `id`。目标目录已存在则覆盖同名文件（沿用现有 place 行为）。
  - `resumeArgs(id, prompt)`：`["--resume", id, prompt]`。
- **Pi**：
  - 存储根：official `piLiveHome(machine)`；keyed 稳定根 `$HOME/.herdr-provider-menu/pi`，其 `sessions/` 作为 `PI_CODING_AGENT_SESSION_DIR`（文件平铺：`<stableRoot>/sessions/<timestamp>_<id>.jsonl`）。Official 的默认目录为 `<liveHome>/sessions/<encoded-cwd>/<timestamp>_<id>.jsonl`，其中 `encoded-cwd = "--" + cwd.replace(/^[/\\]/,"").replace(/[/\\:]/g,"-") + "--"`。
  - 会话文件：JSONL，首行 header `{"type":"session","version":...,"id":...,"timestamp":...,"cwd":...}`；ID 以 header `id` 为准。
  - `find(machine, root)`：在 keyed 稳定根的 `sessions/*.jsonl`（平铺）与 official 的 `<liveHome>/sessions/<encoded(root)>/*.jsonl` 中，按 mtime 最新优先，找到首行 `cwd` 等于 `root` 的会话文件，返回 `{id, file}`（`file` 为源机绝对路径）；无匹配返回 `null`。首行坏 JSON 的候选跳过；稳定目录中属于其他 cwd 的会话跳过。
  - `place(srcMachine, session, dstMachine, dstRoot, sessionRoot)`：读取源 `.jsonl` 全文（base64 传输，避免 `readTextFile` 1 MiB 上限），解析首行 header 并把 `cwd` 重写为 `dstRoot`（保留其余行逐字节）；目标路径：`sessionRoot` 非 null（official）→ `<sessionRoot>/sessions/<encoded(dstRoot)>/<basename>`；否则（keyed）→ `$HOME/.herdr-provider-menu/pi/sessions/<basename>`。首行非 JSON 或缺 `id` 时抛明确错误。返回目标绝对路径字符串作为 resume token。
  - `resumeArgs(path, prompt)`：`["--session", path, prompt]`。
- **officialSessionRoot hooks（新增 Grok/Pi）**：
  - Grok `card.official === "live-home"` → `await grokLiveHome(machine)`；否则 `null`。
  - Pi `card.official === "live-home"` → `await piLiveHome(machine)`（既有 helper，与 Pi official launch 同一解析；实现时修正：相对 `pi_config_dir` override 按 machineHome 绝对化，与 `officialLiveHome` 的绝对化对齐，避免 launch pin/放置路径在相对值下分叉 — 记入 ADR 31/REVIEW；绝对与 `~` 形式不变）；否则 `null`。
- **Keyed launch 会话存储接入**：
  - Grok `grokLaunch`：scratch home 创建后 `(umask 077; mkdir -p "$HOME/.herdr-provider-menu/grok/agent-host/sessions" "$HOME/.herdr-provider-menu/grok/sessions" "$h/agent-host" && ln -s ... "$h/agent-host/sessions" && ln -s ... "$h/sessions") || die`；路径以 `$HOME` 为准，不写 live home。
  - Pi `piLaunch`：scratch agent dir 保持 `PI_CODING_AGENT_DIR="$h"`；在 `PI_UNSET_HYGIENE` 之后追加 `PI_CODING_AGENT_SESSION_DIR="$HOME/.herdr-provider-menu/pi/sessions"`，并先以 `umask 077` 创建该目录（失败即 die）。
  - 稳定目录权限：所有新建目录由 `umask 077` 记为 0700；不写入任何密钥/配置文件。
- **UI 拒绝与映射（`providers.js` 导出 + `main.js` 调用）**：
  - `export const APP_OF = { "claude-code": "claude", codex: "codex", "grok-build": "grok", grok: "grok", pi: "pi" }`（OSC 7501 `app` 名 → harness 键；`grok` 为 `grok-build` 的兼容别名）。`APP_OF` 的每个值必须属于 `HARNESS` 键且对应策略带完整 `migrate`（rig 断言）。
  - `export function copyStartDecision(focusApp)`（own-property 查找，防 `"toString"` 等原型键误命中）返回 `{app, note}`：
    - `focusApp` 为空/非字符串：`{app: null, note: "Copy: the focused terminal is not an agent session."}`；
    - `focusApp` 不在 `APP_OF`：`{app: null, note: "Copy: " + focusApp + " sessions are not supported yet — Claude Code, Codex, Grok, and Pi can be copied."}`；
    - 命中：`{app, note: ""}`。
  - `startMove` 若 `note` 非空直接写入 `launchNote` 并返回；否则用 `app`/`HARNESS[app].migrate.find` staging。
  - 无会话提示：`"Copy: no " + HARNESS[app].migrate.label + " under " + cwd + "."`。
  - 所有检查通过后才进入 staging；`m.app` 保存 harness 键。

### 5.3 模块边界与测试契约

- `providers.js`：新增/导出稳定会话存储路径 helper（供 launch 脚本与 hooks 共用）；导出低层文件通道 helpers（`readB64` / `writeB64` / `writeTextChunked` / `splitText`）供 `migrate.js` 使用；导出 `APP_OF` 与 `copyStartDecision(focusApp)`；`HARNESS[app].migrate` 为必需字段。
- `migrate.js`：不再导出 `findClaudeSession` / `findCodexSession` / `placeClaudeSession` / `placeCodexSession` / `recodeCodexMeta` / `resumeArgs` 的 per-harness 分发；保留通用传输与标记 API；`main.js` 不再从 `migrate.js` import 这些会话函数。
- `scripts/rig/test.mjs`：
  - HARNESS-REG 元测试新增 `migrate` 必需字段/类型/label 断言（T1 先钉 Claude/Codex；T3/T4 加入 Grok/Pi；T2 把全 key 循环补齐），精确检查四条腿的 `resumeArgs` 形状；`officialSessionRoot` 对 Grok/Pi official/keyed 的根值；`APP_OF` 映射值与 `copyStartDecision` 的独立期望值用例（含无 app、未映射 agent、原型键）；`APP_OF` 值 ∈ HARNESS key 且其策略有完整 `migrate`。
  - 迁移测试组新增 Grok/Pi find/place/resume 夹具（fake homes A/B，真实 shell）：Grok meta workspacePaths 匹配与 newest 选择、目录二进制复制、meta 重写、source meta 损坏/缺 id 报错；Pi 两种存储布局（stable 平铺 + official encoded）、首行 cwd 匹配、header cwd 重写、session id/路径返回、坏 header 报错；keyed/official 目标根分流；Codex keyed 目标根在 `codex_config_dir` override 下与 launch 解析一致。
  - Launch 脚本 pin：Grok keyed body 包含稳定目录 mkdir/umask/ln -s 且在 `grokLaunch` 路径；Pi keyed body 在 `PI_UNSET_HYGIENE` 后含 `PI_CODING_AGENT_SESSION_DIR="$HOME/.herdr-provider-menu/pi/sessions"`，official Pi/Grok 不含 stable 目录。
  - `HARNESS-REG` 的 dispatch-literal 扫描与豁免账目要随去分支更新：`main.js` 的 `app === "codex"` 与 `migrate.js` 的 `app === "codex"` 消失；保留 `bApp === "pi"`（borrow 对话框）；`providers.js` 的 claude 比较仍精确多重集（applyOfficial 两处）；APP_OF 由 providers.js 导出，账目片段相应更新。
  - TDD：上述夹具与元测试先写并观察 RED，再实现。

## 6. 并行边界（parallel-boundaries）

| 工作面 | files_touched | 说明 |
|---|---|---|
| 策略/传输层 | `provider-menu/mods/provider-menu/providers.js`、`agent-menu/mods/agent-menu/providers.js`（孪生同步）、`provider-menu/mods/provider-menu/migrate.js` | 顺序：helpers 迁移 → Claude/Codex migrate hooks → Grok/Pi hooks/launch → 元测试；两包 `providers.js` 必须字节一致；`migrate.js` 单向依赖 `providers.js` |
| UI 编排层 | `provider-menu/mods/provider-menu/main.js` | 依赖策略层导出（`copyStartDecision`/`HARNESS[app].migrate`）；只做展示与流程编排，不保留 per-app 分支 |
| rig 验证 | `scripts/rig/test.mjs` | 与实现同文件锁步更新；TDD 先写 |
| 文档与 skill | `docs/arch-session-copy-grok-pi.md`（设计输入）、`docs/guide-harness.md`、`provider-menu/RECIPE.md`、`agent-menu/RECIPE.md`、`README.md`、`README.zh-CN.md`、`DESIGN.md`（ADR 31）、`REVIEW.md`（Pass 118）、`.claude/skills/extending-provider-menu/SKILL.md` | 与实现同 commit；指南/skill 更新必须和 `HARNESS[app].migrate` 契约一致；README 双语与 guide 旧“later phase / opt-in”句必须同步改掉 |
| 不动 | `agent-menu/mods/agent-menu/main.js`（无会话复制 UI，除既有 borrow 文案）、`scripts/rig/node_modules/herdr`（测试 shim）、herdr-app 源码 | 不在本特性范围 |

## 7. 失败模式与降级（failure-modes）

- **源端找不到会话**：`find` 返回 `null`，`startMove` 显示 `Copy: no <label> under <cwd>.`，不进入暂存卡。
- **会话放置传输完整性**：源端 `readSessionB64` 读取会话文件后校验 base64 解码后的字节数等于源文件 `wc -c` 大小（截断的 exec stdout 直接报错）；目标端 `writeVerifiedB64` 写入后回读比对 base64；`place` 只在全部文件（含 meta/header 重写结果）校验一致后返回 resume token，否则在 `runCopy` 中显示 `Copy failed: ...`，不发坏 resume argv。覆盖四条腿的 transcript/rollout/Grok 目录（含 sqlite 与侧车）/Pi JSONL。
- **Grok live 会话的 SQLite 一致性**：实测 Grok 2.0.15 的 `session.sqlite` 为 WAL 模式（§9 E6）。`place` 递归复制会话目录全部普通文件，**包括若存在的 `session.sqlite-wal` / `session.sqlite-shm` 侧车**；但这仍是“运行中会话的尽力快照”（与 Claude/Codex 复制活跃 transcript 同一语义）：若源会话正在写入事务中，逐文件复制可能得到 torn 的 SQLite 状态。**限制披露**：建议在源会话当前 turn 空闲时发起复制；若目标端 resume 报 SQLite 错误，重新从空闲源会话复制。v1 不引入 sqlite3 CLI 快照/停源锁（会新增远端依赖与写锁，超出本特性）。
- **源端会话元数据损坏**：Grok `meta.json` 非 JSON/缺 `sessionId`/与目录名不一致；Pi 首行非 JSON/缺 `id` 或 `cwd` → `place` 抛明确错误，`runCopy` 捕获后显示 `Copy failed: ...`，不发出带坏 id 的 resume argv。Grok 会话目录若无 `meta.json` 则 `find` 不选它。
- **稳定目录创建/软链失败**（TMPDIR 满、HOME 不可写、路径冲突）：keyed Grok/Pi launch 脚本在该步 loudly die（明确 relaunch 句子），不回落 live home（避免身份泄露）。
- **Grok 旧 `sessions/<encoded-cwd>/<session-id>/` 布局**：不识别；若只有旧布局，`find` 返回 `null` 并按无会话提示；本项在文档中记为 deferred。
- **Pi `readTextFile` 1 MiB 上限**：会话读写走 base64/分块通道，不经 `readTextFile`；避免大 transcript 截断。
- **复制中途失败**：沿用 T12 的事务外错误处理（`runCopy` catch 清理 pack 文件，保留 staging 卡错误提示）；本设计不改变传输/标记的错误模型。
- **同工作目录多会话（stable 与 live，或同 store 多会话）**：按 updatedAtMs/mtime 取最新（与 Claude/Codex 现有“最新会话”语义一致）；不做额外终端锁定。
- **未映射 agent 或 shell 聚焦**：`startMove` 按 §5.2 的不同拒绝句返回，不落入旧通用句。
- **降级/兼容**：official Grok/Pi 路径不变；keyed Grok/Pi 在旧版会话（TMPDIR scratch 中）无法被发现属于预期（会话世界切换）；运行中旧终端仍可完成当前会话，但不会自动迁移到稳定目录。

## 8. 版本策略（version-strategy）

- 本设计为 additive 演进：新增 `HARNESS[app].migrate` 必需字段、Grok/Pi `officialSessionRoot` hook、稳定会话存储目录；不改已有 provider 卡格式、不改 launch 身份凭据通道、不改工作区迁移格式。
- 稳定会话存储布局按 harness 原生布局镜像（Grok `agent-host/sessions/<id>/`；Pi `<store>/sessions/<file>.jsonl`），不引入自有会话格式；未来 Grok/Pi 原生布局变化由 guide/rig 夹具更新同步，不在运行时猜测旧布局。
- 现有 keyed Grok/Pi 的会话从本次起写入稳定目录；之前的 TMPDIR scratch 会话不迁移（文档披露）。
- `HARNESS-REG` 元测试与豁免账目随契约同步更新；未来第 5 条 harness 必须实现 `migrate`（或本设计后续修订明确拒绝路径），否则 rig 失败。
- 文档/Skill 版本：本设计 `docs/arch-session-copy-grok-pi.md` 为 authority；实现完成后在 `DESIGN.md` 记 ADR 31、`REVIEW.md` 记 Pass 118、`docs/guide-harness.md` 增会话复制契约、`extending-provider-menu` SKILL 增“新腿必须覆盖会话复制”的硬规则。

## 9. 实测证据与已验证事实

在实现环境（2026-12-16，Linux 7.0.0，本机安装 Grok 2.0.15 / Pi 1.10.0）做的本地只读探测与 scratch-dir 探测：

- **E1 Grok agent-host 会话布局**：以 `GROK_HOME=$(mktemp -d) GROK_XAI_API_BASE_URL=http://127.0.0.1:1 XAI_API_KEY=dummy grok -p hi --output-format json` 触发本地初始化后，会话落在 `$GROK_HOME/agent-host/sessions/<uuid>/`，含 `meta.json`（`sessionId`、`workspacePaths: ["<cwd>"]`、`updatedAtMs`）、`session.sqlite`、`usage.json` 等；`grok sessions list --all` 从该 scratch home 列出会话；`$GROK_HOME/sessions/<percent-encoded-cwd>/prompt_history.jsonl` 同时生成。
- **E2 Grok scratch 符号链接可用**：预建 `$h/agent-host/sessions -> <stable store>/agent-host/sessions` 与 `$h/sessions -> <stable store>/sessions` 后再运行 `GROK_HOME=$h ... grok -p hi`，会话目录实际写入 stable store 的 `agent-host/sessions/<uuid>/`、`prompt_history.jsonl` 写入 stable `sessions/<encoded>/`，`grok sessions list --all` 从 `$h` 能看到该会话；`meta.json` 的 `workspacePaths` 用于按目录列表（复制到另一 GROK_HOME 后被 `sessions list` 识别）。
- **E2b Grok resume-by-id 实测（agent-host 布局）**：在含 `agent-host/sessions/2ec38822-b31a-4b1b-bf8d-9035dccf727b/` 的 scratch `GROK_HOME` 下运行 `grok --resume 2ec38822-b31a-4b1b-bf8d-9035dccf727b "resume prompt probe" --debug-file <file> --output-format json`（失败端点模拟，超时终止），debug 日志显示 `load_steps ... open session_id=2ec38822-...`、`resume_spans: the resume succeeded session_id="2ec38822-..."`、`agent-host live turn started session_id=... prompt_id=Some(...)`：即 `--resume <id>` 解析 agent-host 会话、位置参数 prompt 被接受并启动 turn。
- **E6 Grok SQLite journal mode**：对 E1 的 `session.sqlite` 执行 `sqlite3 <file> "pragma journal_mode;"` 返回 `wal`（写入/关闭后目录内通常无残留 `-wal`/`-shm`，活跃会话可能持有；§7 已披露运行中复制的一致性限制）。
- **E3 Pi 会话格式与路径**：`~/.pi/agent/install/releases/1.10.0/node_modules/@earendil-works/pi-coding-agent/docs/sessions.md` / `session-format.md` / `cli.md` 与本地 `dist/core/session-manager.js`、`dist/main.js` 确认：会话 JSONL 首行 header 带 `cwd`；默认 `<agent-dir>/sessions/--<encoded-cwd>--/<timestamp>_<id>.jsonl`；`--session <path|id>` 显式路径走 `SessionManager.open(path, sessionDir)` 并保留 `explicitPath`；`--session-dir` 或 `PI_CODING_AGENT_SESSION_DIR` 覆盖存储目录（custom session dir 下文件平铺）。
- **E4 Herdr OSC 7501 app 名**：`~/dev/ws-ai/herdr-app/defaults/programs.json` 中 `pi` / `grok` 条目与 `src/programs.rs` 测试 `key(Some("grok-build")) == "grok"`、`defaults/herdr.d.ts` 示例确认 `grok-build` 与 `pi` 是 7501 app 名；`claude-code`/`codex` 为现有 APP_OF 已知值。
- **E5 现有行为基线**：`scripts/rig/test.mjs` 当前 183/0；现有 `findClaudeSession`/`findCodexSession`/`placeClaudeSession`/`placeCodexSession`/`resumeArgs` 夹具与 `HARNESS-REG` 元测试给出重构前行为基线（重构必须保持 claude/codex 行为不变）。

## 10. 工作包与完成判据（DoD）

| 工作包 | 内容 | 完成判据（可客观检查） |
|---|---|---|
| T1 策略与传输重构（Claude/Codex 迁移面） | `providers.js`（twin）定义 `HARNESS[app].migrate` 契约并把 Claude/Codex 现有 find/place/resume 实现迁入 `HARNESS.claude.migrate` / `HARNESS.codex.migrate`；低层 base64/text helpers 从 `migrate.js` 移到 `providers.js`，`migrate.js` 从 providers 导入并保留通用传输/marker API；`main.js` 对 Claude/Codex 改走 `HARNESS[app].migrate`；新增共用 `codexLiveHome(machine)`（= `ccOverrideDir("codex_config_dir", ".codex")` 去尾斜杠，与 launch pin 同一字符串，保留相对 verbatim），Codex 的 find/place/launch/officialSessionRoot 共用（Claude 根不变：`~/.claude` / account-dir）；Codex find 搜索 `<codexLiveHome>/sessions`、place 落 `<codexLiveHome>/sessions/...`（不再固定 `$HOME/.codex`）；Codex keyed 放置默认根改用该 helper（不再固定 `~/.codex`）；`HARNESS-REG` 更新 dispatch 账目并断言 Claude/Codex 的 `migrate` 字段/类型/resumeArgs 形状（Grok/Pi 由 T3/T4 加入；全 key 循环由 T2 补齐）；TDD 先红后绿 | rig 既有 Claude/Codex 会话夹具全绿；`HARNESS-REG` 断言 `claude`/`codex` 的 `migrate` 字段与 resumeArgs 形状；新增 codex keyed override 放置根断言（含相对 override 与 launch pin 同值）；twin cmp 通过；`migrate.js`/`main.js` 无 `app === "codex"` 分派残留（扫描账目更新） |
| T2 UI 识别/拒绝/分发（依赖 T1/T3/T4） | `providers.js` 导出 `APP_OF = { "claude-code":"claude", codex:"codex", "grok-build":"grok", grok:"grok", pi:"pi" }` 与 `copyStartDecision(focusApp)`（own-property 查找；无 app 与未映射 app 两句拒绝；不设不可达第三分支）；`main.js` 导入并在 `startMove`/`runCopy` 走 `HARNESS[app].migrate`，无会话句用 `migrate.label`；HARNESS-REG 增加全 `Object.keys(HARNESS)` 的 `migrate {label,find,place,resumeArgs}` 循环断言、`APP_OF` 值 ∈ HARNESS key 且策略带完整 migrate、`copyStartDecision` 独立期望值用例、无会话/拒绝句与 dispatch 扫描账目 | rig 行为断言：`copyStartDecision` 对空/未映射/原型键/claude-code/codex/grok-build/grok/pi 的 `{app,note}` 精确期望；HARNESS-REG 全 key `migrate` 断言；无 `app === "codex"` 分派残留；`main.js` 源码调用 `copyStartDecision`/`HARNESS[app].migrate` 且不含旧通用拒绝句 |
| T3 Grok 会话复制与稳定存储（依赖 T1） | `providers.js`：Grok `officialSessionRoot`、`migrate.find/place/resumeArgs/label`（agent-host 布局，meta workspacePaths 匹配/newest、递归 base64 复制含 `-wal`/`-shm` 侧车、meta 重写、损坏/缺 id 抛错、`--resume id prompt`）、keyed launch 稳定 store 符号链接（`$h/agent-host/sessions` 与 `$h/sessions` → `$HOME/.herdr-provider-menu/grok/...`，umask 077）、live root 复用；rig 夹具（mock HOME A/B，Grok meta/sqlite/侧车多文件 + newest/损坏/缺 id + 官方/keyed root + launch 脚本文本 pin） | rig 新 Grok find/place/resume 断言全绿（含二进制文件逐字节与 meta 重写、源 meta 坏/缺 id 抛错）；Grok keyed launch 脚本包含 `umask 077`、稳定目录 mkdir、两个 `ln -s` 且 official launch 不含稳定目录；`node --check`、twin cmp |
| T4 Pi 会话复制与稳定存储（依赖 T1） | `providers.js`：Pi `officialSessionRoot(piLiveHome)`、`migrate.find/place/resumeArgs/label`（stable 平铺 + official encoded、header cwd 匹配/重写、base64 读写避免 1 MiB 限制、`--session absolutePath prompt`）、keyed launch 设置 `PI_CODING_AGENT_SESSION_DIR="$HOME/.herdr-provider-menu/pi/sessions"` + umask 077 创建、official 不含稳定环境；rig 夹具（两种布局、cwd 匹配/重写、坏 header、目标路径/token、launch 脚本 pin） | rig 新 Pi find/place/resume 断言全绿（含 stable/official 目标路径、header 重写保留其余行、坏 header 抛错）；Pi keyed launch 在 `PI_UNSET_HYGIENE` 后含稳定 session-dir env 且 official 不含；`node --check`、twin cmp |
| T5 文档与项目 skill（依赖 T1–T4） | `docs/guide-harness.md`：增加 session-copy contract（`HARNESS[app].migrate`/`APP_OF`/稳定存储/resume 形状），把现有 “Session migration is a per-harness, later-phase opt-in … Ship a leg without migration first” 规则替换为必需契约、把 `migrate` 加入 strategy contract 必需字段列表；同步改写该指南里旧迁移待办句子（Pi fit-gate 第 5 行的 `fresh scratch dirs are ephemeral worlds (a stable per-identity dir is the migration leg's)`、Grok world-axis 段的 `a FRESH scratch home per launch mints a new sessions world each time ... requires a stable per-identity scratch home`、`sessions land in the scratch dir under $TMPDIR and are not visible to the next launch (stable per-identity home owed to the migration leg)`、`(the exemption ledger records the residual UI/session-copy branches until their migration triggers)`），并全文扫掉残留 `later phase / migration leg / owed to the migration leg / ephemeral worlds / opt-in` 迁移措辞；`provider-menu/RECIPE.md`（Grok/Pi 条目含 `stable per-identity home ... migration leg` 句）与 `agent-menu/RECIPE.md` 更新会话存储/复制行为与声明；`README.md` **与 `README.zh-CN.md`** 更新用户可见说明（旧 “Focus a Claude Code or Codex terminal” / “stage the focused Claude Code or Codex session” / “A stable per-identity directory is a later phase.” 及其中文对应句全部替换）；`DESIGN.md` ADR 31；`REVIEW.md` Pass 118；`.claude/skills/extending-provider-menu/SKILL.md` 覆盖会话复制场景（新增腿必须实现 `HARNESS[app].migrate`/`APP_OF`/`officialSessionRoot`/稳定会话存储与 rig 元测试） | 文档引用符号/行为而非易腐行号；`docs/guide-harness.md` 中旧 opt-in/later-phase/scratch-owed/exemption-ledger 迁移句已删除且 `migrate` 在必需字段列表；双语 README 无 “Claude Code or Codex” 复制限定与 “stable per-identity directory is a later phase” 旧句残留；`extending-provider-menu` SKILL 有明确会话复制检查项；`git diff --check` |
| T6 验证与复审（依赖 T1–T5） | 全量 `node scripts/rig/test.mjs`、`node --check`、twin cmp、`git diff --check`；同源 code-reviewer +（高 stakes）异源 adversarial review 按 PD 外环运行并折入 | rig 断言数增加且 0 失败；code-reviewer 无 Critical/Important 未解决；所有 review findings 处置记录在 REVIEW Pass 118 |

**实现期修正记录**：Pi `piLiveHome` 对相对 `pi_config_dir` override 做 machineHome 绝对化（原计划文字写 verbatim；修正后 official launch 的 `PI_CODING_AGENT_DIR` 与 `officialSessionRoot`/放置路径一致，绝对路径与 `~` 形式不变）；`piSessionDirName` 的尾斜杠规范化与 Pi `getDefaultSessionDirPath` 的 `resolvePath` 对齐（核对 Pi 1.10.0 dist `utils/paths.js` 的 `resolvePath`→`node:path.resolve`）；会话放置增加源字节数校验+目标回读校验；其余契约按本表落地。

**验收边界（AC seams）**：T1 的公共边界是 `HARNESS.claude.migrate` / `HARNESS.codex.migrate` 与 `migrate.js` 导出的通用传输 API（rig 直接调用）；T2 的公共边界是 `providers.js` 导出的 `APP_OF` / `copyStartDecision`（rig 独立期望值）与 `HARNESS[app].migrate` 全 key 元测试、`main.js` 源码调用点断言（UI 不 import 进 rig，故不声明行为模拟 seam）；T3/T4 的公共边界是 `HARNESS[app].migrate.find/place/resumeArgs` 与 launch 脚本文本（rig 通过 fake homes 与脚本断言），而非内部 helper 名称；T5 的边界是 `extending-provider-menu` SKILL 文本、双语 README 与 `docs/guide-harness.md` 的契约段。

## 11. Open Decision Points（全部 resolve-now 已决）

- **ODP-sc-store-path（resolve-now，已决）**：keyed 稳定根采用 `$HOME/.herdr-provider-menu/<app>`（0700，仅会话/历史）— 依据 §4 D2、§9 E1/E2；不使用 live home 或 TMPDIR。
- **ODP-sc-grok-transport（resolve-now，已决）**：Grok keyed 用 `$h/agent-host/sessions`（及 `$h/sessions`）符号链接接入稳定 store — 依据 §9 E2 实测 `sessions list` 与写入均成功。
- **ODP-sc-pi-resume（resolve-now，已决）**：Pi place 返回目标绝对路径，resume 用 `--session <path> <prompt>` — 依据 §9 E3（`SessionManager.open` 保留 explicit path；`--session <path|id>` 文档支持）。
- **ODP-sc-grok-legacy（deferred）**：Grok 旧 `sessions/<encoded-cwd>/<id>/` 布局的迁移兼容；触发条件 = 发现/收到旧布局样本并能验证其 meta 重写与 resume 行为，届时按 §7 记录补充设计。
