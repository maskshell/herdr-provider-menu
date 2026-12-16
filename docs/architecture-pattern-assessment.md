# 架构评估：设计模式抽象 vs 过度设计

| 项 | 内容 |
|---|---|
| 对象 | herdr-provider-menu，master `d70b624`（2026-12-15） |
| 日期 | 2026-12-16 |
| 方法 | solidforge:architect 评估 + 仓内证据复核（代码、git 历史、DESIGN.md ADR、CLAUDE.md L1、docs/guide-harness.md、docs/guide-bus.md、docs/axiomatic-design-analysis.md、docs/optimization-recommendations.md、REVIEW.md、scripts/rig/test.mjs）；静态分析，未跑运行时实验 |
| 性质 | 建议与判断；取舍由维护者裁定（outcome-axis 不在本评估内） |
| 实施状态 | 2026-12-16 已按 §5 第 1 条落地（对已登记 harness 无行为变化重构；未知 app 原型键边界有意收敛）：设计记录见 DESIGN.md ADR 30，实施/验证与异源复审记录见 REVIEW.md Pass 117；rig 183/0，孪生 `providers.js` 字节一致。评估正文保持 `d70b624` 快照不回写。过程轴收敛见 `docs/architecture-pattern-assessment.convergence-record.json`（`substantive_converged: true`，`rightness: human_confirm_required`）；结论的 outcome-axis 正确性仍由维护者确认 |

## 结论（一句话）

**以目前规模与增长方式，不需要引入整体性的设计模式/抽象设计改造；现在做会过度设计。** 项目缺的不是模式，而是把已声明的 Strategy + Registry 契约补完整：把散落在外围的 per-harness 分支收进既有 `HARNESS` 策略对象（不另立伴生能力表），加一组（两条）注册表完整性元测试；更重的架构动作应设触发阈值，而非现在落地。

## 1. 现状：已有模式与真实接缝

当前不是“没有抽象”，而是已经在变化点用了轻量模式：

- **Strategy + Registry**：`HARNESS = { claude: claudeHarness, codex: codexHarness, grok: grokHarness, pi: piHarness }`（`provider-menu/mods/provider-menu/providers.js:2023`；四个策略对象分别在 `:512`、`:1069`、`:1321`、`:1606`）。`readProviders`（`:3259`）与 `launchArgv`（`:3313`）是薄分发器；共享管道（`extraArgs`/`rcMode`/`mcpContext`/机器解析）作为上下文。`docs/guide-harness.md` 把这条契约写成硬规则（其 leg 触及面清单仍窄于 §3，见 §5）。
- **统一卡形接缝（Adapter/DTO）**：`readCards`（`:2259`）把 cc-switch 本地 SQL 源与 magpie 网络源归一为 `{id, name, kind, payload, pool_prefix?}`；launch 只认卡形不问源（DESIGN.md ADR 16）。
- **凭据通道适配器**：`plantVia`（`:155`）/`plantSecret`（`:169`）/`handoffScript`（`:178`）/`handoffSourced`（`:193`）把 RAM 通道、无 RAM 的瞬时 0600 文件通道与脚本注入统一在一个抽象后面；ADR 19/20 的“凭据永不上 argv”由它单点承载。
- **强制出参与统一审计**：`INFO_REQUIRED` 哨兵（`:3312`）让 `launchArgv` 的审计出参必传；`launchAudit`（`:1922`）与 `carryAudit` 统一跨机审计；`cardNote`（`:2059`）、`readFailureKind`、`poolError`、`managerRefusalNote`、`poolLaunchNote` 是单一文案源。
- **UI 数据驱动**：面板区块与缓存按 `Object.keys(HARNESS)` 循环生成（`provider-menu/mods/provider-menu/main.js` 中 `sections`/`section()`/refresh 循环）；新增 harness 自动出现区块，无需 UI 结构改造。
- **孪生包纪律**：两份 `providers.js` 当前字节一致（`cmp` 相等；`scripts/rig/test.mjs` 首断言直接比对并在漂移时 exit）；twin 漂移/变异事件仅见 Pass 106 一次故意的变异（已恢复；其余 twin 与“漂移/变异”同现处为变异测试、锚点漂移等异义用法）；未逐提交核验全部 97 个历史树，当前 cmp 一致且 rig 首断言常态守护。
- **已有方法论输入**：`docs/axiomatic-design-analysis.md`（对象 master `bca5b46`，2026-12-10，基线早于 Grok/Pi 两腿；证据基为 ADR 1–22、providers.js 2172 行、REVIEW Pass 1–89）。本评估对其矩阵的概括是：§3/§4 中 3.2–3.7 在强耦合口径下为无耦合或准耦合，3.1 顶层守护散布为耦合；§7.1 原文逐条列出保持独立/准耦合的设计点，并指出残余耦合中唯一的「中」级以上结构项是顶层守护散布（同意/审计出口，FR7 五列 X/agent-menu 口全空）；该支已由 optimization 建议 2 收拢并落地于 `REVIEW.md` Pass 91（agent-menu 同意闸口 + `INFO_REQUIRED` 必传 + 池出口真 audit）；同轮 Pass 91 落地了建议 3 的 `readFailureKind` 单一来源与拒绝句共享（`managerRefusalNote`）。该报告的其余残余项（②反馈弱网 FR8、③gateway 支目录读互为因果等）不在本评估收口范围，本评估只引用其“中危以上唯一结构项”结论与 Pass 91 闭合事实。`docs/optimization-recommendations.md` 的“明确不建议（避免过度工程）”明确反对再造守护框架、运行时探测与无收益清理（未涉及模块拆分或 bundler，那两项的成本判断出自本评估）。

## 2. 增长事实与轨迹

- 仓库当前 **97 个提交**（`git rev-list --count HEAD` 统计），`providers.js` **3321 行**、面板 `main.js` **1992 行**、agent-menu `main.js` **462 行**、`migrate.js` **688 行**、rig **4460 行 / 182 组**（行数可由当前文件复核；182 组为 `REVIEW.md` Pass 116 记录的 rig 输出；提交数、diffstat 由 git 记录取得）。
- 新增一条 harness 腿的实测成本（git）：
  - Grok（`dc49730`，`git show --numstat`）：`providers.js` +200/-7 行（孪生同），panel main +30/-17，agent main +32/-6，rig +158/-0；全提交 28 文件 +1773/-54（含文档与研究：整提交总数，除上列四个代码文件外含 guides/research/records）。
  - Pi（`d70b624`，`git show --numstat`）：`providers.js` +349/-18 行（孪生同），panel main +5/-3，agent main +2/-0，rig +375/-1；全提交 15 文件 +1527/-102（含研究、指南、RECIPE、README、ADR）。
- 两腿的落地轮次在 DESIGN.md ADR 日期中相隔约 3 天（ADR 23 Grok：2026-12-12；ADR 29 Pi：2026-12-15；提交时间因 rebase/squash 不可用作耗时证据）；单腿 `providers.js` 增量在约 200–350 行插入级别（上方 numstat）。据此**推断**（非分项耗时实测）：注册表形态吸收新 harness 的速度仍然很快，主要成本在外部 CLI 的 fit gate 测量、源证文档与 rig 钉，而非内部抽象阻力。
- 规模判断：4 条 harness、2 个 credential source（cc-switch SQL、magpie 网络；guide-bus 另记 file-bus 中间形态）；扩展面预期为再 +2–3 条 harness、可能 +1 条 file-bus、网关功能继续增长、迁移按 harness 后补。当前体量仍属于小型单仓 JS mod，而不是多团队平台。

## 3. 真正存在的摩擦：散落的 per-app 分派面

“新 harness = 一个 HARNESS 条目”目前只对 classify/launch/UI 区块基本成立；外围仍有约 8–10 个按 app 分派的面：

| 分支面 | 位置（providers.js / main.js / migrate.js） | 形态 |
|---|---|---|
| MCP 列选择 | `readMcps`（`providers.js:1663`） | `grok` 早退 + `codex`/`pi`/默认三列 |
| 审计形状 | `launchAudit`（`:1922`） | `codex`/`grok`/`pi` 同形，claude 另一形 |
| 文案表 | `cardNote`（`:2059`） | 已表驱动（按 app 字典，形态最好） |
| 池腿构造 | `launchPool`（`:2691`） | `codex`/`grok`/`pi`/兜底 claude 四支 |
| 跨源分类 | `crossSourceClass`（`:3058`） | pool/official 卡 app 无关提前返回；`codex` 的 `launchable === false || reason === "router"` → manager；`codex`/`grok`/`pi` 各自 loopback 端点槽 + claude `env.ANTHROPIC_BASE_URL` 兜底 |
| 官方会话根 | `officialSessionRoot`（`:3105`） | `codex`/`claude` 两支 |
| 官方登录事实 | `officialLoginFact`（`:3143`） | `claude`/`codex`/`grok`/`pi` 四支 |
| 官方卡后处理 | `applyOfficial`（`:3242`） | claude 与其余分支 |
| agent 表映射 | `HARNESS_AGENTS`（`:2031`） | 与 `HARNESS` 平行的手写表 |
| UI 侧 | `APP_OF`（`provider-menu/.../main.js:28`）、会话迁移（`main.js:1093/:1095/:1261-1266`；`migrate.js` 的 per-harness touch-point 函数 `:65/:81/:507/:547/:624`，app 比较分支在 `:626`）、借用弹窗镜像（`main.js:1577`、`agent-menu/.../main.js:324`）及其 Pi 文案分支（`main.js:1622`、`agent-menu/.../main.js:368`） | 迁移仍只覆盖 claude/codex；`APP_OF` 只有两条腿 |

这些面并非都“错”，但已有真实漏接记录：Grok 的 `crossSourceClass` 漏项（ADR 23 外环 B1）；Pi 的 `poolProvisionArgv` 不认 `handoffSourced`、`anthropic-messages` 池腿双 `/v1`、grok `not-current` 登录事实补齐（ADR 29 外环 / REVIEW Pass 116）；说明靠评审兜底的成本在上升。按第 5 节的可测触发口径：Pi 这一腿在 §3 的 7 个 provider 分派面（`readMcps`、`launchAudit`、`HARNESS_AGENTS`、`cardNote`、`launchPool`、`crossSourceClass`、`officialLoginFact`）上都加了分支/条目，加 UI 侧借用弹窗 Pi 文案分支 1 面共 8 面，已超过“单腿触及 >5 个 app 分派面”的阈值；且连续两条**新增 harness 腿的轮次**（Grok ADR 23、Pi ADR 29；其间 ADR 24–28——24/25 既有腿修整、26–28 本地网关轮——均非新增腿轮次，不计入）都出现需评审兜底的漏接。因此第 5 节把注册表收口从“阈值触发”改判为**触发已满足、建议直接排期**（最迟第 5 条 harness 前落地）。

其他结构性事实：

- **双源分派硬编码**：`sourceDetect`（`:2228`）写死两条源探测（cc-switch db 文件测试 + magpie profiles 计数；返回探测对象，其中 `ccswitch` 为 true/false/null 三态——不可达为 null，`magpie` 为布尔）；`activeSource`（`:2243`）与 `readCards`（`:2259`）按 `"cc-switch"` / `"magpie"` 字面分派；`panelRows`（`:2978`）只测 `"magpie"` 字面，cc-switch 为 fall-through 默认；面板 `sourceTabs()`（`main.js:826`）写死两个 tab。第三条 bus 今天会同时碰 UI、呈现映射、读分派、探测与默认链。
- **`ProviderMenu` View 类面积大**：`borrowDialog` 在面板与 agent-menu 各一份镜像（`main.js:1577` / `agent-menu main.js:324`），无功能缺陷证据，但后续跨机 UI 改动需双写。
- **`providers.js` 分节清晰但为单文件**：孪生复制 + rig 自同步 + 源码文本 pin 都以单文件为前提；当前尚未达到必须拆分的规模。
- **`poolProvisionArgv` 仍以正则重解析 launch 脚本**（`:2872`）：Pi 轮为第二种 handoff 形状打过补丁（`|| launch.match(/^\[ -f '([^']+)' \] \|\|/)`），未做结构化改造（该轮目标是新增腿，未扩契约重构）；属已知的隐式字符串契约（optimization 建议 6 曾有记录）。

## 4. 候选动作逐项裁决

| 候选动作 | 判定 | 理由与风险 |
|---|---|---|
| 全插件架构 / DI 容器 | **过度设计** | harness/source 集合封闭且强审计；运行时组装遮蔽凭据/argv 静态审阅与 rig 文本/argv 断言（admin key 不得现于 launch argv），易制造 emergent coupling（L1 红线） |
| harness 抽象基类 / 工厂 / Builder | **过度设计** | 四条腿机制差异本质（settings JSON、TOML `-c`+目录合成、scratch home、scratch agent dir+`models.json`）；共性是上下文而非继承，强行合并会把差异压回调用点 |
| classify/launch capability DSL 元数据化 | **过度设计** | 把目录合成、秘密洗白、shell 脚本塞进配置 DSL 只是换皮编程语言，不可审计、rig 难钉 |
| 把外围 per-app 面收进 `HARNESS` 策略对象（字段/钩子，不另立伴生表）+ 两条注册表元测试 | **值得做（触发已满足，建议直接排期）** | 中低成本、无行为变化；让“一个策略条目”回到事实；消除平行的 `HARNESS_AGENTS` 表（`applyOfficial` 可保留模块逻辑或入策略；`APP_OF`/session-move/borrowDialog 文案分支归豁免账目，不在本轮消除）；需同步修订指南（见 §5）/RECIPE 与 rig 文本 pin |
| Card 类层级 / 领域模型 | **过度设计** | 纯对象卡形是 ADR 16 刻意的解耦缝；类继承会把源语义带进启动端，威胁 cc-switch 分支 byte-stable 回归面 |
| Repository 模式包装 bus | **过度设计**（第三条 bus 只需小源注册表） | 两类 bus 的失败句、密钥分职、视图选择与绑定可见性差异本质；仓接口会藏住这些差异 |
| 事件总线 / Observer | **过度设计** | 无领域事件；UI 是单 View + `cx.notify()`，跨 overlay 靠 `shared()` 重读；事件系统制造隐式时序耦合 |
| MVVM / UI 状态 store | **过度设计** | 单面板少量字段直接重绘；真实问题是类膨胀与镜像，应按阈值抽纯构造/文案 |
| 立刻拆 `providers.js` 多模块 | **阈值触发** | 当前分节清楚且导出边界稳定；拆分成本在孪生复制、rig 自同步与源文本 pin，收益仅为可读性 |
| 双包共享构建步骤 / bundler | **过度设计** | 纯复制 + rig 首断言字节比对零漂移；只有两包功能性分叉时才需要重新讨论 |
| 再造统一守护框架 | **过度设计** | `readFailureKind` 单源与 `INFO_REQUIRED` 哨兵已覆盖主要缺口；optimization 明确不建议反对再造守护框架。结果种类单一来源（建议 3）本身已被采纳并落地于 Pass 91（`readFailureKind`），不是被否决项 |

## 5. 建议：触发式轻量路线

**现在**：不做结构性重写；保持现有 Strategy/Registry/Seam/handoff 通道。**建议直接排期一个无行为变化的小收紧（最迟第 5 条 harness 进入 fit gate 之前落地，不单独开大架构轮；§3 的 >5 分派点触发已由 Pi 轮满足）**：

1. **选型：不另立伴生能力表**（会造第二事实源），直接把能力字段挂到既有 `HARNESS[app]` 策略对象上。**必需字段全集（元测试 (a) 断言存在且类型正确）**：`title`、`appTypes`、`mergeCommon`、`classify`、`launch`、`agents`（替代平行的 `HARNESS_AGENTS` 表，`HARNESS_AGENTS` 变为由策略对象派生的导出视图）、`mcpColumn`、`auditShape`（`launchAudit` 的 codex/grok/pi 同形 vs claude 形）、`notes`（`cardNote` 的按 app 文案表迁入为字段或由 `cardNote` 读 `HARNESS[app].notes`）、`crossSourceClass`、`officialLoginFact`（后二者按上文漏接史升为必需，避免可选钩子盲区）。**字段类型/取值域（使 (a) 可写）**：`agents: string[]`（herdr agent key 列表）；`notes: Record<string,string>`（reason key→句子）；`auditShape: "codex" | "claude"`（`"codex"` = codex/grok/pi 同形，`"claude"` = claude 形，`launchAudit` 只按该字段分派，不再有隐式 fallback）；`mcpColumn: string | null`（`enabled_claude`/`enabled_codex`/`enabled_pi`，`null` = 该腿无 MCP 面，grok 的早退即 `null`；`undefined` 判失败）。**可选钩子与缺省语义**：`poolLaunch?`（缺省沿用当前 claude 形池 env 兜底并显式注释）、`officialSessionRoot?`（缺省 `null` = 沿用默认落盘根，与当前 `officialSessionRoot` 的 `null` 语义一致，不是“不放置”）、`applyOfficial?`（缺省沿用当前模块级 `applyOfficial` 行为）；可选钩子缺省不得静默改走另一腿的审计形状（`auditShape` 是必需字段）。**模块级导出/薄分发保留**：`crossSourceClass` 与 `officialSessionRoot` 保留为按 `HARNESS[app]` 分发的模块级导出薄封装（两 UI 的调用点不改——panel `crossSourceClass` 三处与 `officialSessionRoot` 一处、agent-menu `crossSourceClass` 两处）；`officialLoginFact` 仅由 providers.js 内部（readProviders 的 §7.5 post-step）调用，保留模块函数/从策略字段读取；`applyOfficial` 是模块内非导出函数（唯一调用点 readProviders），可保留模块逻辑或读策略字段；`poolLaunch` 钩子经既有 `launchPool` 导出分派，不新增同名导出；`HARNESS_AGENTS` 为策略对象派生视图。薄封装对未登记 id 保留现行 `HARNESS[app] ?? claudeHarness` 兜底（行为不变，兼容默认；不鼓励新调用点依赖）；(b) 的“未登记 app id 失败”仅覆盖被扫描的分派比较字面量。`crossSourceClass` 的两个 app 无关早退（pool 卡、official 卡）留在模块级薄封装内，策略字段负责 per-harness 规则（`codex` 的 `launchable === false || reason === "router"` → manager、`grok`/`pi` loopback 端点槽、`claude` `env.ANTHROPIC_BASE_URL` 兜底）。`migrate?` **不在本轮字段清单**，归迁移触发行。`APP_OF` **不在此轮抽取**：它是聚焦 agent 的 OSC 7501 上报 `app` 标识→harness key 的映射（`"claude-code"→"claude"`、`codex→codex`；来源 gpui-kit `AgentInfo.app`，另一类型 `PaneInfo.app` 不是消费源），键空间与 `HARNESS_AGENTS`（harness→herdr agent key，当前值 `claude:["claude"]`、`codex:["codex"]`、`grok:["grok","cursor"]`、`pi:["pi"]`）不同；另外 `appTypes: ["grok","grokbuild"]` 是 grokHarness 策略对象上的独立字段（cc-switch DB 的 `app_type` 拼写），三者不应混为同一键空间。`APP_OF` 归迁移触发行处理。rig 元测试两条：(a) 遍历 `Object.keys(HARNESS)` 断言必需字段存在且类型正确，可选钩子缺失不在 (a)/(b) 覆盖内；(b) 源码扫描 `providers.js`、`provider-menu/mods/provider-menu/main.js`、`agent-menu/mods/agent-menu/main.js`、`migrate.js` 中的**分派比较字面量**（`app === "…"` / `app !== "…"` / `bApp === "…"`，不做全文件任意字符串扫描，故 `appTypes` 的 `"grokbuild"` 与 `HARNESS_AGENTS` 的 `"cursor"` 不在扫描词汇内），比较字面量中的未登记 app id 即失败（传递型/`switch`/`.includes` 的未登记 id 不在 (b) 覆盖内，仍靠薄封装兜底与评审）；显式豁免清单（与文档同步：**是 per-app 分支账目，不是扫描跳过**——扫描仍对以下站点的比较字面量断言必须属于 `HARNESS` 键；它们当前都是已登记键，账目记录“迁移前允许留在原地的分支”，将来若出现未登记 id 仍失败，且账目随迁移逐项减少）：`APP_OF` 表声明（`main.js:28`，非比较字面量）、session-move 的 `app === "codex"` 分支及其提示词（`main.js:1093/:1095/:1261-1266`、`migrate.js:626`）、borrowDialog 的 `bApp === "pi"` 文案分支（panel `main.js:1622`、agent-menu `main.js:368`）。**证据到机制的映射**：`crossSourceClass` 漏项——已列为必需字段，(a) 抓“缺字段”，但“字段存在但漏写某 per-harness 规则”（codex router、grok/pi loopback 槽、claude env 兜底）仍需 rig fixture；app 无关的 pool/official 早退留在薄封装，不属策略字段缺省面；`poolProvisionArgv` 的 handoff 形兼容属脚本契约，归「Pi 轮之后下一次再动 poolProvisionArgv」触发行（见阈值表）；`not-current` 登录事实由必需字段 `officialLoginFact` 的存在性 (a) + 每腿登录事实 fixture 捕获。**明确：可选钩子（`poolLaunch?`/`officialSessionRoot?`/`applyOfficial?`）缺失时有上述显式缺省，不静默借用他腿的审计形状；其“实现是否正确”仍依赖 fixture。** 收口轮同时修订 `docs/guide-harness.md`：其 The strategy contract 点名 classify/cardNote/launch/launchPool/readMcps，Parallel boundaries 只点名 HARNESS entry/classify-launch/cardNote/可选 pool builder/docs（未列 readMcps/launchAudit/crossSourceClass/officialLoginFact/HARNESS_AGENTS），两者合起来仍窄于 §3 实际面，需与实际能力表对齐并更新 RECIPE/rig 文本 pin；其 line 48 的 exit-99 pin 化石（rig 现为 argv 文本断言）一并修。

**触发阈值路线**：

| 触发条件 | 动作 |
|---|---|
| 单腿触及 >5 个 §3 中的 app 分派面（定义：分支点或 per-app 表项均计——Pi 轮 provider 行 7 面 = 5 处分支 `readMcps`/`launchAudit`/`launchPool`/`crossSourceClass`/`officialLoginFact` + 2 个表项 `HARNESS_AGENTS`/`cardNote`；UI 侧借用弹窗 Pi 文案分支另计 1 面，共 8 面），或第 5 条 harness 进入 fit gate | **已满足**（8 面 > 5）；本评估建议直接排期落地 §5 第 1 条收口 + rig 元测试（最迟第 5 条腿前） |
| 连续两条**新增 harness 腿的轮次**均出现需评审兜底的漏接 | **已满足**：Grok 腿轮（ADR 23）`crossSourceClass`，Pi 腿轮（ADR 29）`poolProvisionArgv` 不认 `handoffSourced`/双 `/v1`/`not-current`（§3；其间 ADR 24–28 均非新增腿轮次，不计入）——与上行合并为排期理由 |
| 第三条 credential source（如 file-bus）进入实施 | 小源注册表：`sourceDetect`/`activeSource`/`readCards`/`panelRows`/panel `sourceTabs` 由源表派生；同时覆盖两 UI 文件中全部 source 字面比较/呈现分支（锚点及同文件其余 source 字面站点：agent-menu `main.js:110` 的 `src === "magpie" ? "gateway" : "cc-switch"`、`:112/:188/:259/:273-274/:280/:298/:310-311`；panel `main.js:335/:350/:388/:482/:518/:635/:845-846/:1783/:1905/:1953/:1963-1965/:1975/:1977`；任何 `: "cc-switch"` fall-through 都会把第三源误标成 cc-switch）；新增源显示词按 ADR 18 的“可见层 gateway / 内部 source key”规则映射；不引入 Repository |
| `providers.js` >4500 行，或单次功能需跨 `providers.js` 与 `main.js` 改 >6 个不同顶层函数/方法（计数口径：按 `function`/`export function` 与 UI 类方法名去重计，不按语义判“相关”；排除纯文案/注释同步；同一调用链多个顶层函数仍分别计） | 按平面拆 `providers.js`（handoff/bus/harness/copy 文本表；session-copy 的 migrate.js/main.js 不在 providers.js 拆分范围），同步孪生复制与 rig 自同步 |
| `main.js` >2500 行，或第三处对话框镜像 | 抽纯构造/文案共享模块，加字节一致钉；不强行合并 panel 与 overlay 生命周期 |
| 首次出现 grok/pi 会话复制需求 | 把 `migrate.js` 的 find/place/resume 与 `APP_OF`（聚焦 agent 的 OSC 7501 app 标识→harness key，不同键空间）数据化到 `HARNESS[app].migrate` 策略钩子，并把 `main.js:1065` 的现行通用拒绝句（“not a Claude Code or Codex session”）换成按 harness 识别的拒绝句——当前 `APP_OF` 无 grok/pi 键时 `focus.app` 直接落入 app=null，无法到达 `HARNESS[app].migrate`；现有句把不支持迁移与未识别终端混为一谈，也不提示该 harness 尚未支持会话复制，故识别与拒绝句必须与本触发行同做 |
| 两包 `providers.js` 出现功能性分叉需求 | 才讨论共享构建/发布机制 |
| **Pi 轮之后**下一次再动 `poolProvisionArgv` 的 launch 脚本形状契约 | 用结构化传递（环境变量/参数文件）替代正则重解析，同时更新 rig pin；Pi 轮已为第二种 handoff 形打过补丁，作为该触发事件的分界（该轮目标是新增腿，结构化改造未做）。注：optimization 建议 6 的解挂条件是“动供给脚本”，Pi 轮已触及；本评估把触发重锚到“下一次再动”是本评估自己的收窄判断 |
| harness 达到 6 条或 credential source 达到 4 个 | 触发一次架构复评（ADR 级复核模块拆分、能力表形态与是否需要更重抽象；不自动引入框架，任何更重抽象须给出 L1/rig 合规论证） |
| 任何框架级提案（DI/插件/store/事件总线） | 默认拒绝，理由见 §6（L1 尺度无关）；例外须在复评轮以 ADR 论证 L1 与安全/rig 约束均满足 |

## 6. 明确“过度设计”清单与 L1 红线

- 插件架构/DI 容器、事件总线、响应式 store：引入运行时隐式接线与时序耦合，直接冲突 L1「无 emergent coupling」「抽象层级适当」，并削弱凭据/argv 纪律的静态可审阅性与 rig 文本 pin。
- harness 基类/工厂/Builder、capability DSL：把外部 CLI 的偶发差异硬套统一接口，要么把域逻辑漏进基类/通用工具，要么在调用点重新分叉；违反 L1 抽象层级与命名意图。
- Card 类层级/Repository/领域模型：把已刻意保持“朴素数据形状”的卡缝复杂化，威胁 cc-switch 分支回归地板（ADR 16）。
- 现在拆模块/引入 bundler：成本（孪生同步、rig 路径假设、构建链维护）高于当前收益——这是本评估的成本判断，现有 `docs/optimization-recommendations.md` 的“明确不建议”只同判“再造守护框架”一项，未提及拆模块或 bundler。结果种类单一来源（该文档建议 3）已由 `readFailureKind` 落地，不属过度设计。

## 7. 边界与待实测项

- 本评估为静态证据 + 仓内既有分析；未运行性能/并发/真实机器实验。
- 真实增长中的“再 +2–3 条 harness / 第三条 bus”尚未发生，这些阈值是预先约定的触发条件，不是既成事实；已被满足的阈值有两项：①单腿触及 >5 个 app 分派面（Pi 轮按上表定义 8 面：provider 7 + UI 文案 1）；②连续两条新增 harness 腿的轮次均有需评审兜底的漏接（Grok ADR 23、Pi ADR 29）。其余触发条件（第三条 bus、providers.js >4500 行/单次功能跨两文件改 >6 个不同顶层函数或方法、main.js >2500 行/第三处对话框镜像、首次 grok/pi 会话复制、Pi 轮后下一次 poolProvisionArgv 契约改动、双包功能分叉、harness 达 6 条或源达 4 个时触发一次架构复评、以及框架级提案默认拒绝条件）仍是预期。
- `providers.js:2259` 等行号锚点为 `d70b624` 时刻；行号随重构漂移时以符号/行为为准。
