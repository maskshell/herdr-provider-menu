# herdr-provider-menu — 跨机携带路径体检与 hooks 携带策略（设计 v1）

> Status: proposal，待外环评审收敛。权威链：本文档 = 本特性的权威设计（on conflict, 本文档 wins；仓库级约定仍以 DESIGN.md 为准）。用户裁定（outcome axis，2026-12-06）：hooks 跨机默认剥离、面板选项决定携带；体检覆盖 claude + codex 两腿。

## 1. 定位（positioning）

跨机携带（ADR 11 的 MCP carry + `--settings` 的身份 blob）传递的是**引用**（config JSON），不是**实体**（脚本文件）。两个后果：

1. hooks 随 cc-switch 卡片的 settings blob 经 `--settings "$PMS"` **静默搭车**（providers.js 的 `launchSettings` 原样 stringify，无人过目）。hooks 的 `command` 是 shell 串，常见 `/home/alice/...`、`$HOME/...` 形态，指向源机上的脚本；目标机上要么绝对路径布局不存在，要么文件根本没被带过去。同类路径还藏在 `statusLine.command`、`apiKeyHelper`、settings 的 `env` 值里。
2. MCP 定义自身同样带路径：`mcpServers`（claude 腿，`--mcp-config` JSON）与 codex 腿 `-c mcp_servers.<name>={…}` 覆盖里的 `command`/`args`/`cwd`/`env`。`npx`/`uvx` 型可移植，脚本路径型不可移植。（codex card toml 里还有 notify 这类路径槽位，但它从不随跨机 launch——见 §4 的清单注。）

失败形态发生在目标机、远离配置现场：坏 hook 每次触发都报错（阻断型还会挡工具调用），坏 MCP server 只是静默少工具——都是「莫名的失败」。本设计做两件事，把失败从「事后莫名」变成「事前有名有姓」：

- **A. 路径体检（carry path audit）**：对实际跨机携带的 payload 做槽位定向扫描，分类路径形态，双机（src/dst）存在性批检，在 carry-over 对话框与 borrow 弹窗呈现，并作为 launch 的副产物落进面板 notice。
- **B. hooks 携带策略（hooks carry policy）**：跨机 launch 默认在 `claudeHarness.launch` 咽喉点剥离 `settings.hooks`；面板 `hooks` 开关（per-TARGET machine，与 `mcp` 行同款）决定照带。同机 launch 永不剥、永不审。

体检是 advisory 面：不改变 launch 成败。真正的修法（把脚本实体随 handoff 携带）是未来方向，本轮不做（见 §2）。

## 2. 不做什么（what-it-does-not-do）

- **不做实体携带**：不把 hook 脚本 / MCP 入口脚本打进 handoff、不在目标机落地改写。未来方向，对齐 ADR 13 的预植模式（mktemp 部分文件 + 原子 mv + 字节分块）；信任级别高于 token（跨机搬可执行代码），需要自己的 consent 行。记为 deferred ODP。
- **不做路径改写**：不把 `/home/alice/` 改写成 `$HOME/`。否决理由：它是猜测，猜错产生「静默的错误行为」，劣于「响亮的文件缺失」。
- **不做目标侧 launch 前置检查**：不在 launch 脚本前挂存在性检查循环。argv 噪音与引号嵌套成本高，而本设计的双机批检已拿到大部分信息。排最后，本轮不做。
- **不动 herdr-app core、不新增 mod API**：全部改动在两个 mod 包内（AGENTS.md 三问全否——mod 能读 payload、能改 JSON、能画 UI）。
- **不管同机**：同机 launch（`(machine ?? "") !== (src ?? "")` 为假）无携带，既不剥也不审，零开销。agent-menu 的展开→点击跨机窗口（§5 twin 契约）属跨机，按同一裁定剥离。
- **不审 prompt 型 hooks 正文**：LLM prompt 里的路径不被执行，不在「会被当命令/路径消费」的槽位清单里。
- **不给 statusLine/apiKeyHelper 上政策**：它们只审不剥（剥离政策本轮只有 hooks，用户裁定的范围）；是否扩展记为 deferred ODP。
- **不改 launchSettings 的既有契约**：剥离发生在 launch 内、`launchSettings` 之后；`launchSettings(provider, liveText)` 签名与纯一用途不变（既有测试面不动）。
- **Windows 腿不新增形态**：T3（Windows recipes）未建，audit 随腿而生、随腿而变；`machinePlatform` 门既有行为不变。

## 3. 分层（layering）

依赖单向向下；`providers.js` 双包 byte-identical（rig AC7 twin 契约），所以体检族全部放 providers.js：

1. **纯函数层（providers.js，可 rig 直测）**：`classifyPath(s)`（形态分类）、`pathTokens(cmd)`（token 提取；shell 串 vs argv 元素两种形态由 walker 分开喂）、槽位 walker（实现为单一 `slotFindings(settings, servers)`；toml 无 walker——codex 卡目录按 D4 拒先，清单见 D4）、`carryAudit(payload, machine, src, label)`（私有 async：汇 findings 并跑双机批检 I/O）、`auditNote(audit)`（单句渲染）。设计时名（auditSettings/auditMcp/auditCarry）按实现改名，此为 2026-12-06 实现后对表。全部 walker 无 I/O、可序列化输出。
2. **I/O 层（providers.js）**：`checkPaths(machine, tokens)`——一台机器一条 `sh -c` 批检（`for p … [ -e ]`），返回 per-token `true|false|null`；src/dst 各一条，无候选零 exec。失败/超时/离线 → `null`（未知），绝不 throw 进 launch 路径。
3. **策略层（providers.js）**：`HOOKS` shared 键 + `claudeHarness.launch` 的剥离（`delete settings.hooks`，跨机且开关 off 时）+ 两条 harness 的 `info.audit` 出参（沿 `info.degraded` 先例）。launch 输入即审计输入：剥离后的 settings / `mcp.servers` / codex card toml + 携带 MCP 集——**审计所见即所携**。
4. **UI 层（provider-menu/main.js）**：`mcp` 行加 `hooks` 段；`?` 对话框更名 "Carry-over" 并加 live 预览段（`carryPreview(src, dst, app)`，复用同一纯函数族）；borrow 弹窗加一行审计句；doLaunch/迁移流之后 notice 渲染 `auditNote`（borrow-go 不写 notice，D8 修订）。migrate.js、keys.json、mod.json 不动。

agent-menu 包：providers.js twin 同步（自动获得导出），其 main.js 不改。其子菜单存在真实的展开→点击跨机窗口（展开时记活动机、点击时按当时活动机启动——agent-menu main.js:63-93 的既定行为）：该窗口与面板受同一裁定，默认剥离同样生效；agent-menu 无 inline 审计面（无 notice/对话框），此窗口的剥离由发布说明与 RECIPE 注记点名（§5、§11）。

## 4. 关键决策与理由（key-decisions-rationale）

**D1 — hooks 跨机默认剥离，per-TARGET 开关决定携带**（用户裁定 2026-12-06）。新 shared 键 `provider-menu.hooks`，键法与 `MCP` 完全同款（`{dst: bool}`，`""` = 本机；缺省 = 剥离）。语义与 `mcp` 开关对齐：**开关 on = 照带**（mcp off = 不携带，hooks off = 不携带 hooks），无第三态。兼容注记：这是对 v0.5 行为的变更，变更面是「跨机 + claude + settings 里有 hooks」的组合——含 agent-menu 的展开→点击跨机窗口（§5）；同机不受影响。依赖 hooks 跨机随行的用户开一次开关即回到原行为；开关住在 provider-menu 的面板（agent-menu 无 inline 面——odp-agentmenu-surface；两包同装是发布形态，agent-menu-only 安装无开关 UI，由发布说明点名）。发布说明明写以上各点。

**D2 — 剥离点在 `claudeHarness.launch` 内、`launchSettings` 之后**。`delete settings.hooks`（值形态坏也容错——`delete` 对任意形态安全）。`claudeHarness.launch` 声明 `src` 与 `info` 形参：dispatcher `launchArgv` 已经向两条 harness 位置传参 `(card, machine, extra, rc, mcp, src, info)`（providers.js:1082，设计时行号；实现后行号已漂移，以符号名为准），claude 侧今日两者都未声明——**调度零改动**。跨机门取 `(machine ?? "") !== (src ?? "")`，与 `mcpContext` 的门（`src ?? dst`，providers.js:980-982；设计时行号，实现后 1019 起）**不同、且故意不同**：MCP 携带要从来源数据库现读集合，src 未知（null）→ 无从读起，保守不携带；hooks 不读任何集合——它们就在卡片自身，卡片来自哪台机的库，settings 就来自哪台机。src=null 只由迁移流产生（main.js:728 把本机会话来源规格化为 null；实现后在 793）：此时卡片真身来自本机库、目标为远端，是真跨机 → 剥离（裁定本意：本机路径不应落远端）。迁移流 launch（main.js:763）今日不传 info——T4 接上，auditNote 汇入面板 notice（迁移弹窗一闪即关，notice 是它的常驻面）。

**D3 — 审计是 launch 的副产物，经 `info.audit` 出参**。沿 `info.degraded` 先例（`launchArgv` 的可选出参对象），launch 完成时 `info.audit` 已就位，UI 只渲染、不再算。对话框预览（launch 前）走 `carryPreview(src, dst, app)`，复用同一纯函数族，输入是「当前开关状态下会携带的 payload 的**同类投影**」——对话框看得到的是投影，launch 看到的是实货，两者共享同一套分类/walk 代码，不会分叉。成本：跨机 launch 多两条批检 exec（本机毫秒级、远端一次 RTT；launch 本就有多次 exec——sqlite 读、shm 探测、catalog 探测）；同机零新增。

**D4 — 槽位定向 walk，不做盲目全树**。原则：只扫「会被 harness 当命令或路径消费」的槽位。清单（封闭、可增）：

| 腿 | 槽位 | 形态 |
| --- | --- | --- |
| claude settings | `hooks.<event>[i].hooks[j].command` | shell 串 |
| claude settings | `statusLine.command` | shell 串 |
| claude settings | `apiKeyHelper` | shell 串 |
| claude settings | `env` 的值 | 单值（只报键不报值，见 D5） |
| 两腿 MCP | `mcpServers.<name>.command` / `.args[i]` / `.cwd` / `.env` 的值 | argv 元素 / 单值 |
| codex card toml | `model_catalog_json` | 单值——但跨机悬空已在 launch 前拒绝（providers.js rowCatalog 门），体检不再报，避免双报 |

`notify` 不在清单：`codexOverrides` 只外发路由表与枚举键（providers.js:770-807，设计时行号；实现后在 782 起），notify 从不随跨机 launch——审它是假阳性，违反 §3「审计所见即所携」；未来 codex 携带面纳入它时 additive 进清单。

否决盲目全树的理由：hooks 的 prompt 正文、`modelPicker` 描述句（mod 自己加的英文句子）等 prose 会产生假阳性噪音；「未知的路径消费键」等真实出现再进清单——清单演进是 additive 的，本文档 §4 是唯一清单（clean-cut：不在他处复述）。

**D5 — 分类器与 token 提取**（确定性规则，rig pin 死）：

- 分类：起首 `/` → `absolute`；起首 `X:\`/`X:/` 或 `%…%` → `windows`；起首 `~/`、`$HOME/`、`${HOME}/` → `home`；起首其它 `$VAR`/`${VAR}` 的路径形态 → `var`（不可判定，不检存在）；`scheme://` → `url`（排除不报）；其余 → `portable`（不报）。只有 `absolute`/`windows`/`home`/`var` 进 findings。
- token 提取：shell 串按「起首匹配 + 空白与 shell 元字符（`;|&'"()` 与 `=`）为界」取 token（`=` 是实账边界——`--config=$HOME/x` 形态）；argv 元素（mcpServers args 等）整个元素即一个 token，不拆。引号内嵌路径不跨引号追——漏报属 advisory 边界，文档明示（宁少报不假报：警告面的假阳性消耗信任，漏报的代价是「这条没被点名」，而文件缺失在目标机本就是响亮的）。
- **env 只报键不报值**：`env` 槽位 findings 的 `token` 恒为 `null`，`where` 只到键名（`env.FOO`）。沿用 ADR 11 的机密纪律（记录面留引用不留值）；`info.audit` 不进 shared()/terminals.json，但 UI 会渲染它，纪律不因通道而放宽。存在性批检可以对 env 值做（返回 bool，不落值）。

**D6 — 双机存在性批检**。候选 token 按机器分组：src 一条、dst 一条 `sh -c` 批检。两个语义都报：src 缺 = 配方在家已陈旧（坏与携带无关）；dst 缺 = 同字面路径在目标机不存在（布局镜像问题的直接答案，跨机 launch 时是主判定）。`var` 类不检（呈现「取决于会话 env」）。`null` = 未知（远端离线/检查失败），UI 呈现「unknown」，不猜。

**D7 — advisory，不阻断**。findings 不改 launch 成败、不进错误路径。理由：路径坏 ≠ 启动坏（坏 hook 吵但能跑；要不要因此不启动是目标机用户的事，本轮无此裁定）。体检只负责「点名」。

**D8 — UI 归属与形态**：

- `mcp` 行 → 加 `hooks` 段（label + track，无 only-mine）；行语义不变（仍非整行可点）。track off（默认）= 跨机剥离；on = 照带。持久化即 `HOOKS` 键，重启保持。
- `?` 对话框标题 "MCP carry-over" → "Carry-over"，尺寸 520×380 → 520×440，加三块：hooks 政策句（默认剥离、开关在哪；剥离的保证只说实测过的事——该会话不带来源卡的 hooks。`--settings` hooks 与目标机自身 hooks 的合并语义是 experiment-open：文案先用软形态（「随该会话的 settings 随行」），T7 真机轮做一次性测量（沿 2026-11-23 MCP 合并语义的量法），测得后才可写死叠加/替换措辞）；live 体检预览段（per-app：MCP 集审计 + hooks 聚合——「N 张卡带 hooks、M 条路径发现、至多 8 条示例行，余者 `and N more`」）；机密纪律句（env 只报键）。预览语义按段各自诚实：hooks 段无论开关都报「若携带会发现什么」；mcp 段开关 off 时报「若打开会携带 K 个 server、J 条发现」，on 时报定数。src === dst 时整段一句「launches from this list stay on this machine — nothing carries」。
- borrow 弹窗加一行 `auditNote` 句（该 provider 的投影审计）。
- doLaunch / 迁移流之后 notice 渲染 `auditNote(info.audit)`；与 `degradedNote` 并存时拼接（「 — 」相连，两者都低频）。无 findings 时 notice 不动。
  - **修订（2026-12-06，T4 外环评审 W3/N1 落地）**：borrow-go 不写面板 notice——`go` 闭包跑在随 `closeOverlay` 死亡的 overlay 实例上，写入不可达（旧 degraded 写入同命，皆死代码）；borrow 的披露在对话框内 audit 行，先于用户确认，是更好的时点。notice 汇入为两处（doLaunch、迁移流）。拼接符按实现定为「 — 」而非分号（面板既有句式）。
  - **修订（2026-12-11，同意收拢轮）**：`info` 改 launchArgv 必传（缺省=响亮 programmer error，不再可能静默跳过审计——agent-menu 不传 info 正是 B9 的缺口形态）；launchPool 双腿的 audit 改真——claude 腿 src 如实拼面板宿主（跨机 hop 不再标 same-machine；池 blob 无 hooks 无 MCP，剥离不触发、走查零路径槽，行为零漂移），codex 腿补 carryAudit（codex 惯例无 hooks 字段）；池出口的 audit 面板 notice 同位呈现（auditNote 零 findings 时自然为空句）。panel+menu 的读失败正则对收进共享 `readFailureKind`（建议 3），拒绝句收进共享 `managerRefusalNote`，成对记忆键收进共享 `BORROW_OK` 常量（字符串=出厂拼写，既有记忆有效）。
- 预览计算成本：对话框打开时 `readProviders(src, app)` + `readMcps(src, app)`（既有查询）+ 批检；远端一次 RTT 量级，可接受；失败 → 诚实一句「could not compute (原因)」，不阻塞对话框其余文本。

**D9 — 命名与截断**。findings 的 `where` 用数据直寻路径（`hooks.PreToolUse[0].hooks[1].command`、`mcpServers.foo.args[1]`、`env.FOO`、`statusLine.command`、`apiKeyHelper`）；UI 里 token 显示截 40 字符加 `…`（机器名 12 字符截断是既有惯例，token 放宽到 40）。`auditNote` 单句、无 findings 返回空串。

## 5. 跨边界契约（cross-boundary-contracts）

**`info.audit` 形状**（纯数据、可序列化；codex 腿无 `hooks` 字段）：

```json
{
  "hooks": "same-machine" | "stripped" | "carried" | "absent",
  "findings": [
    { "where": "mcpServers.foo.args[1]", "kind": "absolute|windows|home|var",
      "token": "/home/alice/servers/x.js | null", "srcExists": true, "dstExists": null }
  ],
  "counts": { "total": 3, "missingSrc": 1, "missingDst": 0, "indeterminate": 1 }
}
```

- `hooks` 取值：`same-machine`（同机，未剥未审）；`stripped`（跨机默认）；`carried`（开关 on）；`absent`（settings 本无 hooks——与 stripped 区分，避免「剥了」的空报功）。
- `srcExists`/`dstExists`：`true|false|null`；`null` = 未检（`var` 类）或检不出（离线/失败）。同机时两者皆 `null` 且 findings 恒空。
- **handshake**：`auditNote`、`launchAudit`（borrow 行的投影审计）、`carryPreview`、`mcpPreviewWords`（预览摘要的 mcp 措辞）是 UI 的全部入口；UI 不自行 walk。两包 twin 保证 codex/claude 两处 UI 同词。

**`HOOKS` shared 键**：`provider-menu.hooks`，`{dst: bool}`，`""` = 本机；缺省 = 剥离。与 `MCP`/`MCPONLY`/`EXTRA`/`RC` 同族同键法；`shared()` 持久，重启保持。无 migrate 需要（缺省即语义）。

**twin 契约**：providers.js 的每一步改动必须同步 `agent-menu/mods/agent-menu/providers.js` byte-identical（rig 首断言在测试运行前硬退出——T1–T3 各步随改随同步，T5 只做验证与注记）。agent-menu 存在真实跨机窗口：子菜单展开时记下活动机、点击时按当时活动机启动（agent-menu main.js:63-93 的既定行为），展开与点击之间切换 space 即成 src≠dst。该窗口与面板同裁定：默认剥离同样生效（twin 保证行为一致，这正是 byte-identical 的价值）；agent-menu 无 inline 审计/notice 面，此窗口的剥离靠发布说明与 RECIPE 注记点名（§11 odp-agentmenu-surface 记 inline 面为 deferred）。agent-menu/RECIPE.md 的「this menu always reads the machine it launches on, so there is nothing to carry across」句在跨机窗口本就不严格成立（mcpContext 同样收到 readMachine 作 src）——T5 的注记如实改写，不复述旧绝对句。

**与 consent-rework-design（pending，docs/consent-rework-design.md）的接缝**：本设计的审计是纯函数 + 出参，不依赖同意闸口的位置；borrow 弹窗那一行审计句在 consent rework 落地时随文案迁移到统一闸口，`auditNote`/`carryPreview` 无需改动。两设计无耦合，落地顺序无关。残留耦合一处：rework 若改变迁移尾段（its §5）的 src 归属，会改变该路径上 §4 D2 剥离门的输入——rework 落地时按 D2 的门复核迁移路径语义。

**与 ADR 11 的关系**：MCP 携带的门控/合并/strict 语义全部不变；体检只观察 `mcpContext` 产出的集合，不改它。与 ADR 13 的关系：预植模式是实体携带（§2 第一条）未来落地时的参照，本轮不引用其代码。

## 6. 并行边界（parallel-boundaries）

files_touched（单包内串行为主；providers.js 是唯一双包文件）：

| 文件 | 改动 |
| --- | --- |
| `provider-menu/mods/provider-menu/providers.js` | 纯函数族 + checkPaths + HOOKS + 剥离 + info.audit（两 harness） |
| `agent-menu/mods/agent-menu/providers.js` | byte-identical twin 同步（T1–T3 随改随同步——rig 自同步硬门；T5 验证） |
| `provider-menu/mods/provider-menu/main.js` | mcp 行 hooks 段 + Carry-over 对话框 + borrow 行 + notice 渲染（含迁移流接 info） |
| `scripts/rig/test.mjs` | 新测试组（T1/T2/T3 各一组） |
| `scripts/rig/node_modules/herdr/herdr.js`（vendored、已入库） | shared() 增可注入存储（现硬线 `shared=()=>undefined`、无 setShared）——T3 剥离 on 态唯一可驱动的真 launch 通道；存储缺省为空，注入前行为与现状一致 |
| `DESIGN.md` | §4 新小节 + ADR 14 |
| `provider-menu/RECIPE.md`、`agent-menu/RECIPE.md` | 行为句 + twin 注记 + 对话框尺寸/模式表 |
| `provider-menu/preview.png`、`preview@2x.png` | 对话框变化后重摄（预览截图规则：Dark、2× 像素 + width 双文件） |
| 不动 | migrate.js、keys.json、mod.json、两包 main.js 的 twin 面、herdr-app |

## 7. 失败模式与降级（failure-modes）

| 失败 | 降级 |
| --- | --- |
| 批检 exec 失败/超时/远端离线 | per-token `null`，UI 呈「unknown」；launch 照常（try/catch 出参化，绝不 throw 进 launch） |
| `readProviders`/`readMcps` 在对话框预览失败 | 预览段一句「could not compute (原因)」；对话框其余照常；launch 路径不受影响（mcpContext 已有 catch→null 语义） |
| settings.hooks 形态坏（字符串/数组/null） | `delete` 容错；audit 0 findings；不发警告 |
| 分类器漏报（引号内嵌路径、间接 cd） | advisory 边界，文档明示；接受（宁少报不假报，D5） |
| 分类器多报（罕见 prose 起首为 `/`） | 报告面即可见可忽略；清单演进 additive |
| cc-switch 库过老（无 mcp_servers 表） | readMcps 投影为空（既有语义），mcp 段报 0，无妨 |
| 携带 payload 极大（几百 server） | 批检一次成形（一条 sh 循环），findings 数组直上；预览显示 cap 8 + 计数 |
| auditNote 为空但 hooks 被剥 | notice 不动（剥离不是发现，是对话框与开关的事）；对话框里 `hooks: stripped` 有明示 |

## 8. 版本策略（version-strategy）

- 版本：两包 mod 走 v0.6.0（新行为 + 新 UI；无 API 变更——mod 不占 api/ 契约面）。
- 行为变更面：仅「跨机 + claude + settings 带 hooks」默认从照带变剥离（含 agent-menu 的展开→点击跨机窗口，§5）；同机不受影响。发布说明一句写明 + 一句「开关在哪」+ agent-menu 跨机窗口点名。审计纯增量，无变更面。
- 回滚：用户侧=开 `hooks` 开关即回旧行为；代码侧=单 PR revert。
- 演进：槽位清单 additive（新路径消费键进 §4 清单）；实体携带是独立未来特性（deferred ODP），落地时另起设计、不本文档扩展。

## 9. 验收观察表（surface completeness）

每个用户可见面至少一条可观察验收（名称 + 期望观察）：

| 面 | 观察 |
| --- | --- |
| 面板 `mcp` 行 | `hooks` 段可见，默认 off；点击翻转并跨重启保持（shared 持久） |
| Carry-over 对话框 | 标题 "Carry-over"；hooks 政策句、体检预览段、机密句齐备；src==dst 时整段诚实句 |
| borrow 弹窗 | 跨机 + 无 shm 时多一行审计句 |
| launch notice | 有 findings 的跨机 launch 后，面板底部出现 auditNote 句；同机 launch 不出现 |
| hooks 剥离实效（argv 级） | 跨机 launch（开关 off）实际投递的 settings JSON 无 `hooks` 键；开关 on 时有——rig 断言（T3） |
| hooks 剥离实效（会话级） | 真机会话里 `/hooks` 不见来源卡 hooks；`--settings` 与目标机自身 hooks 的合并语义一次性测量同轮做——T7 真机轮 |
| agent-menu | 本机窗口行为与 UI 与 v0.5 无差异；跨机窗口默认剥离生效（无 inline 面，§5）——行为级 pin 在 T3 rig 的跨机 A→B launch（twin 同码），UI 路径由 T7 真双机轮覆盖；RECIPE 注记如实 |
| 迁移流（move dialog） | 本机→远端的 resume launch 同样剥离；auditNote 汇入面板 notice——E2E 观察属 T7 真机轮，sandbox 内仅代码级断言（T4：runCopy 传 info、notice 渲染；跨形态在单机 sandbox 不可达——假目标在 targetGate 即拒） |
| 目标机 MCP 坏路径 | 跨机携带含坏路径 server 时，notice 点名 `mcpServers.<name>.<slot>` 与 missing 事实 |

## 10. 工作包与完成判据（iteration 视图，dod_ref 由此表兑现）

| id | 包 | 内容 | DoD | 依赖 | 复杂度 |
| --- | --- | --- | --- | --- | --- |
| T1 | audit 纯函数族 | `classifyPath`/`pathTokens`/槽位 walkers/`auditCarry`/`auditNote` + rig 纯函数 pins（分类每类≥1、shell 串 vs argv 元素、env 键不现值断言）；providers.js 每步改动随步同步 agent-menu twin（rig 自同步硬门在测试运行前退出） | rig 新组全绿（含 twin 断言）；twin 已同步 | — | M |
| T2 | 存在性批检 | `checkPaths` 双机批 exec + null 语义 + rig（假机器 A/B，src 缺/dst 缺/未知三态）；twin 随步同步 | rig 三态断言绿；twin 已同步 | T1 | S |
| T3 | 策略与出参 | `HOOKS` 键 + claude 剥离（声明 `src` 与 `info` 形参）+ 双 harness `info.audit` + rig 剥离组 + vendored shim（`scripts/rig/node_modules/herdr/herdr.js`）增可注入 shared 存储（off 态走真 launch 路径，on 态经注入 store）；twin 随步同步 | rig 剥离组（跨机 off→无 hooks 键；on→有；同机→有；`launchSettings` 对象不受影响断言）+ info.audit 形状断言绿；twin 已同步 | T1, T2 | M |
| T4 | 面板 UI | mcp 行 hooks 段 + Carry-over 对话框（520×440，预览段）+ borrow 行 + notice 渲染（D8 全部语义）+ 迁移流（main.js:763）接 info、auditNote 入 notice | `herdr-app check` 两包显式查看通过；sandbox `do`/`shot` 走查 §9 的 sandbox 可观行（argv 级行属 T3 rig；会话级行与迁移流行属 T7 真机——迁移流跨形态在单机 sandbox 不可达；T4 对迁移流做代码级断言：runCopy 传 info、notice 渲染 auditNote） | T3 | M |
| T5 | twin 验证与注记 | agent-menu RECIPE 注记如实改写（跨机窗口句，不复述旧绝对句）+ twin 断言与 agent-menu check 终验 | rig 首断言绿；`herdr-app check` agent-menu 过；RECIPE 措辞与 §5 一致 | T3 | S |
| T6 | 文档与预览 | DESIGN.md §4 小节 + ADR 14；两包 RECIPE；preview 重摄（Dark/2×/width 双文件） | 文档与实现对表无漂移（§9 全表复核）；预览双文件齐 | T4 | S |
| T7 | 全量验证 | rig 全绿 + sandbox UI 轮 + check 显式查看 + 真双机 E2E（用户轮：坏路径 fixtures 跨机一轮，含迁移流跨机形态的剥离与 notice 观察）+ `--settings` 与目标机 hooks 合并语义的一次性测量（实测后方可把 D8 对话框措辞从软形态写死） | 全部绿；真机轮或测量若未跑，明确标记待办（沿 ADR 13 先例） | T5, T6 | M |

## 11. 决策点（ODP）

| id | 问题 | 状态 |
| --- | --- | --- |
| odp-entity-carry | 实体携带（脚本随 handoff、目标落地改写，对齐 ADR 13 预植模式） | deferred——未来特性，需自己的 consent 行；触发条件：用户实测痛点或hooks/脚本携带需求成规模 |
| odp-policy-scope | 剥离政策是否扩展到 statusLine.command/apiKeyHelper | deferred——本轮只审不剥；触发条件：实测中它们成为主要破面 |
| odp-windows-audit | Windows 腿（T3 recipes）落地时体检形态（路径分类的 Win 语义、批检通道） | deferred——随 T3 设计 |
| odp-agentmenu-surface | agent-menu 跨机窗口（展开→点击异机）剥离的 inline 提示面 | **resolved（2026-12-11，同意收拢轮）**——agent-menu 有了自己的同意对话框（kind: dialog 的自身 overlay，镜像面板 borrowDialog 构造）：跨机无 RAM 通道先逐机对询问（共享 BORROW_OK 记忆）、对话框内 audit 行先于确认、manager 锚定载荷拒绝句同面板；U2 实测（REVIEW Pass 90）证实弹窗跨 space 存活，4.1 分支落地 |

已决（记录于 §4，不另立 ODP）：默认值（用户裁定）、剥离点（D2）、审计通道（D3）、槽位清单（D4）、分类器规则（D5）、UI 归属与形态（D8）、预览语义与显示 cap=8（D8）、env 纪律（D5）。

## 12. 权威链（authority-chain）

本文档 = 本特性唯一权威；工作包 dod_ref 全部指向本文 §10。仓库级约定（启动路径总体结构、安全姿态、ADR 编号）以 DESIGN.md 为权威；两者冲突时，仓库级以 DESIGN.md、特性级以本文档。实现（parallel-development）以冻结后的 plan-model 队列为准入。
