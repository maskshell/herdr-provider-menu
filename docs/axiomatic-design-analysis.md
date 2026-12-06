# herdr-provider-menu 的公理设计分析

| 项 | 内容 |
|---|---|
| 对象与版本 | `~/dev/ws-ai/herdr-provider-menu`，分支 `t12`，HEAD `0bf00f0`（fix: count drift in byte-bounded batches and say so when it cannot be counted） |
| 分析层级 | 整个系统：provider-menu 面板包、agent-menu 菜单包（含 my-tabs）、迁移引擎 migrate.js、两包共享的 providers.js、安装脚本 p1-install.sh |
| 模式 | 现状分析（as-is analysis） |
| 日期 | 2026-12-04 |
| 口径声明 | 本报告只负责过程轴：证据是否充分、推理是否自洽、引用是否准确。设计取舍是否正确由维护者判断。 |

本报告用公理设计（Axiomatic Design）的四个域看这个系统：用户域（customer domain）里是顾客需求（customer attributes），功能域（functional domain）里是功能需求（functional requirements）与约束（constraints），物理域（physical domain）里是设计参数（design parameters），过程域（process domain）里是过程变量（process variables）；Z 字形分解（zigzagging）在每层先定设计参数、再回到功能域切子功能，逐层建设计矩阵（design matrix），用独立公理（Independence Axiom）查功能耦合（coupling），用信息公理（Information Axiom）查每条功能满足的把握。

## 0 范围、模式与证据基础

边界是本仓库整体：`provider-menu/mods/provider-menu`（面板）、`agent-menu/mods/agent-menu` 与 `agent-menu/mods/my-tabs`（+ 菜单与接线）、`provider-menu/mods/provider-menu/migrate.js`（迁移引擎）、两包字节一致的 `providers.js`（读与启动）、`scripts/p1-install.sh`（安装）。herdr-app 宿主、cc-switch、外部 CLI（claude、codex）是外部系统：只作为约束与静态假设的对象，不在分析边界内。选整个系统作层级（hierarchy），是因为三个 mod 共享一份 providers.js 与一组 shared 键，读、启动、迁移、安装互相咬合，切子系统会丢掉跨包的依赖。

### 本报告遵循的 skill 版本

分析开始时记录的八个 skill 文件 sha256（`sha256sum` 运行于 `~/.claude/skills/mit-axiomatic-design`）：

| 文件 | sha256 |
|---|---|
| SKILL.md | 4baf970de2b734d922a579d0fda67b9917f50f9a70e57b1d7801b4af9c73fb44 |
| references/theory.md | f2cf7336653c6a5d9af19f32da28b8adc8b30944d9ae9118d4aa8686930afbb2 |
| references/glossary.md | 780ce26c30a4beefd6185e5a3a3ee21f57255c994ac6e72fd9e092e847dd220e |
| references/software-mapping.md | f53f2165a29946ed051de8874be3a0be700acb9f968fbd9dc5ba842a36ebc750 |
| references/report-template.md | e9b5274e23fa395a723d62722311d92354d7377cc40cc4d7b91d9d589306f90f |
| references/worked-example.md | 1476a2acdd74fc9723044366950e5028cab2ef70da804c08ff2f742438d29046 |
| scripts/design_matrix.py | 018d360047e8d98fad1755dce7b1f6e2cb53a66c0cd0684d505e819ec5ed6c65 |
| scripts/first_use_check.py | 90b9b7edc58ecb992cd3af12bec0a05179df33aced76fd1ada9c2efb175081ce |

### 写成后的核对（2026-12-04）

报告由一个独立上下文的分析代理按上面的 skill 版本写成。写成之后，发起它的代理（下称核对者）逐项核对，改了下面这些地方；对系统的判断没有改：

- 五个矩阵贴出的输出与脚本重跑的输出逐字相同。每个矩阵里 `X`、`x` 的格数与证据表的行数一一对应；3.4 节原缺 `FR6.3_xfer × DP7.5_cancel` 一行，按 main.js:746-751 补上。
- 第 4 节三个「计入弱耦合」的耦合行原来只写了来历，按 SKILL.md 第 9 步的自检补上成因一栏该写的那一条（theory.md 第 4 节的第 8 条，转述）。
- 两处证据的第二段行号落错了文件：3.4 节 `X` 表 `FR6.3_xfer × DP7.2` 一行的 737-739 在 main.js，3.6 节 C3 一行的 560-563 在 migrate.js。
- 第 8 节 B8 一行的单元格里写着的竖线会拆开表格，改成文字。供应商的叫法统一为「供应商」，原文有几处沿 RECIPE.md 写作「卡」。有两处术语在正文第一次出现的地方补了英文。
- 「沿自上一次分析」小节与收录测量脚本的那一个附录是核对者加的：前者保住上一次分析里这一次没有重新得出的八条问题，后者收了三段测量脚本与它们的输出，并在一个新目录里按附录写的做法重跑过一遍。

### 证据基础

| 证据类别 | 来源 | 读了什么 | 缺口 |
|---|---|---|---|
| 用户面文档 | README.md、README.zh-CN.md、provider-menu/RECIPE.md、agent-menu/RECIPE.md | 全文 | |
| 设计与决策记录 | DESIGN.md（ADR 1–13，含 ADR 12 会话迁移）、docs/arch-codex-catalog-synthesis.md（v4）、plan-model.json（CS1–CS6 与上游研究档案） | 全文 | |
| 接口契约 | DESIGN.md §11（herdr-app 与 cc-switch 的源码事实清单）、plan-model.json research.sources（S1–S12）、docs/arch-codex-catalog-synthesis.md cross-boundary-contracts（AC1–AC7） | 全文 | herdr.d.ts（820 KB 的宿主 API 声明）只按 DESIGN.md §11 的行号引用，未全文读 |
| 代码 | providers.js（1084 行，两包字节一致已验证）、migrate.js（624 行）、provider-menu/main.js（1248 行）、agent-menu/main.js（228 行）、my-tabs/main.js（相关段）、scripts/p1-install.sh（418 行） | 全文（my-tabs 只读 + 按钮一段与其余骨架） | gpui-kit 渲染原语（div/flex 一族）按用法理解，未读其实现 |
| 评审与验证日志 | REVIEW.md（Pass 1–49 及 Pass 50–54 含增补一至二十八，按标题逐条读；Pass 4/5/6/7/8/33/35/36/37/42/49/51/54 及全部增补读全文） | 全文按节 | |
| 版本历史 | git log（t12 分支全部 28 个提交主题逐条读）；三个 2026-12-04 修复提交（86e808b、f164912、0bf00f0）的 diff 全读 | HEAD 0bf00f0 | 更早的 master 历史只读主题 |
| 实测 | 项目 rig（`node scripts/rig/test.mjs`）：65 条 ok、0 失败、尾行「23 assertions groups passed」；本次自建探针（probe）三组（见第 8 节各行的运行验证栏）；design_matrix.py 分类全部矩阵并 `--selftest` 通过 | | |

三个 2026-12-04 修复按任务要求当作现状证据核对过：`86e808b`（安装器不再改写 herdr 读不了的 keys.json——`scripts/p1-install.sh:248-261` 的守卫与 rig 第 64 条）成立；`f164912`（文本块按引号后字节切——`migrate.js:274-296` 的 splitText 与 rig 第 59–63 条）成立；`0bf00f0`（countDrift 按字节分批、数不出时报 null——`migrate.js:585-624` 与 rig 第 37 条及 40,000 文件批量断言）成立。本仓库根目录存在 `.env.solidforge` 与 `.llm-provider.opendesign-deepseek.json`，`git check-ignore` 确认两者被 git 忽略；按本次分析的禁令，其内容未读。

仓库根的未跟踪文件 `docs/axiomatic-design-analysis.md` 是本报告按指示覆盖写入的落点，写入前未读其旧内容。

## 1 用户域到顶层功能需求

### 1.1 顾客需求（CAs）

| CA | 用户原话或出处 | 归入 |
|---|---|---|
| CA1 | 「Start Claude Code and Codex in Herdr with a provider identity from cc-switch」（README.md:5） | FR1、FR2 |
| CA2 | 「Each terminal uses one provider. Terminals running side by side do not affect each other.」（README.md:5） | FR2 |
| CA3 | 「The global configuration stays untouched.」（README.md:5） | C2（约束） |
| CA4 | 「A session can also be copied to another machine with its workspace (regenerables stay behind) and resumed there under any provider of that harness the mod can launch.」（README.md:5） | FR6 |
| CA5 | 远程/无头机同样可用：「A headless machine runs only core and the CLIs. Install nothing on it.」（README.md:75-79） | FR4、FR5 |
| CA6 | 「The mod itself adds no parameter. The recorded row is the only way one enters a launch.」（README.md:41） | FR3；「唯一途径」的字面与迁移恢复启动的关系见 C3 与 B7 |
| CA7 | 凭据姿态：「Credentials reach the CLI through a RAM-only handoff where the machine allows it…Machines without /dev/shm (macOS) fall back…a first cross-machine launch asks for confirmation per machine pair.」（README.md:104） | FR5 |
| CA8 | 失败诚实可见：「Failures are honest sentences with a way out」（provider-menu/RECIPE.md:29）；「Failures are honest rows, never silence」（agent-menu/RECIPE.md:19） | FR7、FR8 |
| CA9 | 一键安装、更新、卸载（README.md:22-34、81-97） | FR9、FR10 |
| CA10 | 「Windows is not supported yet.」（README.md:7） | C9（约束） |

### 1.2 顶层功能需求

| FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR1 | 以选定供应商的身份在激活 space 所在机器上启动一次指定 harness（Claude Code 或 Codex）的被跟踪终端会话；目标机 live 配置留有另一家的目录指针时（codex），启动仍能建成 | 两个 harness；目标机非 Windows；供应商为 env 形 API 供应商（当前设计能 per-launch 重建的供应商）；指针机情形限 codex responses 路由且钉死模型的供应商 | README.md:5；providers.js:1078-1084、864-884 |
| FR2 | 该次启动只带选定供应商的身份设置：启动目标机 live 配置里属于其他身份的残留不进入该会话 | 两个 harness；live 文件可读时挡/中和，不可读时按外部 CLI 的 warn-and-proceed 语义放行（claude 侧，上游同款） | providers.js:288-305、749-810；DESIGN.md §4.1 |
| FR3 | 用户显式记录的每机启动修饰——附加参数（args）、rc profile 模式、MCP 携带开关——按记录作用于启动，记录跨重启保留 | 每机一条记录（空键=本机）；rc 默认关；mod 自身不添参数（见 C3） | providers.js:18-60、200-202；main.js:447-524 |
| FR4 | 面板与菜单能列出任意机器（含无头机）的 cc-switch 供应商并按之启动；列表的来源机器对用户可见；读失败按类提示、不静默空列表 | 该机装有 sqlite3（-json 需 ≥3.33）；数据库缺失或读坏各有出路句 | providers.js:153-167、1048-1065；main.js:354-360；agent-menu/main.js:144-159；README.md:75-79 |
| FR5 | 跨机启动把会话所需的启动材料——选定供应商的凭据与（按记录开启时的）来源机 MCP 集——送达目标机：目标机有 /dev/shm 时凭据经内存交接（0600 文件、读后即删、不进被记录命令），无 /dev/shm 时随启动命令传递且首次按机器对征得同意 | 跨机启动（src≠dst）；同机启动从不携带 MCP 集（live 已有投影） | providers.js:80-133、929-989；main.js:322-327；DESIGN.md §6；ADR 11 |
| FR6 | 把聚焦的 Claude Code/Codex 会话连同其工作区作为一份快照复制到另一台机器的目录（首迁全量、再迁按标记增量且含删除），并在目标机以选定供应商身份恢复该会话；复制可取消，临时打包产物两端清扫 | 项目级工作区（排除表之外的常规文件全部随行，含 .env 与凭据）；两端 Unix；首迁目标为空目录，再迁目标含血统匹配的标记 | migrate.js:1-18；DESIGN.md ADR 12；README.md:64-73 |
| FR7 | 身份不能按选定方式交付、目标不合法或目标平台不能承载时，可见地拒绝并说明原因；不静默换成别的身份，不落到 cc-switch 的全局切换 | 全部启动入口与迁移门；两处呈现面（面板、+ 菜单）与全部弹窗 | providers.js:436-475、1000-1013、1079-1080；migrate.js:191-210；main.js:269-327 |
| FR8 | 每次读取、启动与迁移的结果对用户可见：读失败按类给出出路句，启动失败、拒绝与降级（degraded）合成各有说明，迁移有阶段进度、取消与结果句 | 面板与 + 菜单两处常驻呈现面，加弹窗面 | main.js:353-360、744-771、12-14；providers.js:12-14；agent-menu/main.js:144-159、221 |
| FR9 | 一个脚本把两个包的三个 mod 装入 herdr home，停靠面板、一次性生成以用户命名的布局克隆、绑定开合键；重跑幂等，不覆盖用户既有绑定，不触碰出厂布局与 herdr 读不了的 keys.json | GUI 机（Linux/macOS）；Windows 不在范围（C9） | scripts/p1-install.sh:1-12、248-291；README.md:22-34、81-97 |
| FR10 | 面板可由用户收起并可复原，开合状态跨重启保留 | 面板所停靠的个人布局；无 toggle 块的布局不画关闭钮（防呆） | README.md:40；main.js:44-80、1166-1188；RECIPE.md:30 |

FR 措辞自检（替换实现检验）：FR1–FR10 均不出现模块或数据结构名（「标记」「内存交接」是被分析系统对机制的命名，出现在陈述里的是其功能角色；换一种实现这些陈述仍然成立——例如内存交接换成上游的 0600 临时文件配方，FR5 的「不落盘、不进被记录命令」仍可满足）。「设计范围（design range）」按输入条件写（平台、输入、状态），不按结果写。

### 1.3 约束

| C | 陈述 | 类别 | 来源 |
|---|---|---|---|
| C1 | 不改 herdr-app 核心；mod 只用公开 mod API（exec/readTextFile/writeTextFile/run/shared 等） | input constraints | 维护者裁决（DESIGN.md §1、ADR 1；herdr-app AGENTS.md 三问全否） |
| C2 | cc-switch 是配置唯一真身：mod 只读其数据库，不做配置管理、编辑或同步 | input constraints | 维护者裁决（DESIGN.md §1、ADR 2） |
| C3 | mod 自身绝不添加任何行为性参数（如 --dangerously-skip-permissions）；用户面文档写明「参数进入启动的唯一途径是被记录的 args 行」 | input constraints | 维护者裁决（README.md:41、103；DESIGN.md §4.1、ADR 5）；迁移恢复旗标与该字面的关系记为 B7 |
| C4 | herdr 给 mod 的启动通道只有 tab.new 的 argv，没有 env 通道；herdr-core 把该 argv 持久化进 terminals.json 且无自动清理 | system constraints | 宿主事实（DESIGN.md §6 实测；plan-model.json research S10） |
| C5 | exec argv 受内核限制：单串上限 MAX_ARG_STRLEN（131072 字节，4KB 页，实测），整表上限约 2MB | system constraints | 内核；131072 为项目实测（REVIEW.md Pass 54 增补二十八） |
| C6 | 外部 CLI 的读取语义是既定契约：claude 的 --settings 与 live 配置逐键合并、空串当未设；codex 的 -c 逐键覆盖不删键，model_catalog_json 启动期单次无锁读取、文件缺失即硬错误 | system constraints | 上游源码与实测（DESIGN.md §4.1；docs/arch-codex-catalog-synthesis.md failure-modes，openai/codex#38934、cc-switch#6661） |
| C7 | writeTextFile 仅本机可用（无 {on} 参数）；远端写必须借 exec | system constraints | 宿主 API（DESIGN.md §11 引 herdr.d.ts:34-37） |
| C8 | 机器间无直连、无 ssh 假设：全部跨机流量经 herdr 的 A→GUI→B 双跳 exec | system constraints | ADR 12（DESIGN.md） |
| C9 | Windows 目标不在 v1 支持范围：启动命令依赖 env、bash 与 /dev/shm | input constraints | 维护者裁决（README.md:101；DESIGN.md §1 非目标） |
| C10 | 应用的 Overlay Esc 绑定先于 mod 的键盘处理关闭对话框：「必须二选一」的模态在 mod 层做不到 | system constraints | 实测（REVIEW.md Pass 54 增补：沙箱计数探针坐实；main.js:1014-1019 注释） |
| C11 | 两包的 providers.js 保持字节一致（AC7） | input constraints | 维护者裁决（docs/arch-codex-catalog-synthesis.md what-it-does-not-do；rig 第 1 条断言） |
## 2 Z 字形分解

每一支先定设计参数，再写该设计参数必须做到的子功能。物理集成的说明：providers.js 把 claude 与 codex 两个策略装在一个文件里、main.js 把面板与暂存卡装在一个类里，按推论（corollary）3 不必然是耦合；判据是改一个子设计参数的取值时另一个子功能是否仍然独立满足，逐支在覆盖核对里写。

### 2.1 FR1 启动一支

**DP3**：启动分派与 argv 构造——HARNESS 策略注册表、launchArgv 统一入口（平台门、extras、rc 探测、MCP 上下文、degraded 出参）、claudeArgv/codexArgv 两个构造器，及各入口（面板行、+ 菜单行、迁移恢复）对 run("tab.new") 的调用（providers.js:734-741、988-994、1066-1084；main.js:265-351；agent-menu/main.js:84-102）。DP3 内部物理集成了 codex 指针机的目录合成子机制，单列为 DP3.2（见 2.2 支）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR1.1 | 启动 argv 按所选供应商的策略与模式（词向量或 rc 的 bash -[l]ic 命令串）建成，并经 tab.new 在激活 space 打开 | 两 harness；plain/rc 两形态 | providers.js:238-246、734-741；main.js:343；agent-menu/main.js:95 |
| FR1.2 | codex 指针机（live config.toml 留有外来 model_catalog_json 指针）上，responses 路由且钉死模型的供应商仍能启动 | 仅指针机；由 DP3.2 接住（2.2 支） | providers.js:864-884 |

覆盖核对：FR1 的范围按供应商与机器状态分段——非指针机的两 harness 由 FR1.1 接住；指针机的 codex 段由 FR1.2 接住。范围之外的段（Windows 目标、非 env 形供应商）不归本支：前者由 C9 划出、由 FR7 的平台门可见拒绝；后者是 FR7 的分类拒绝。

### 2.2 FR1 的合成支（DP3.2）

**DP3.2**：目录合成器——探针 bundledModels（codex debug models --bundled，按机与解析形态缓存）、条目构造 catalogEntry（官方命中加改写清单，未命中共性中性模板）、预植 stageCatalog（mktemp 半成品文件加原子换名到确定性 $TMPDIR 路径）、门穿线（codexOverrides 的 staged 参数把指针写进 -c）（providers.js:494-725、749-810、861-884）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR1.2_probe | 在启动目标机取回该机将被启动的那个 codex 二进制自带的模型目录，解析失败时如实返回不可用 | 目标机；探针失败返回 null 不抛 | providers.js:539-570、645-667 |
| FR1.3a_entry | 为钉死模型构造单条目目录：官方名命中时镜像探针条目加第三方改写清单，未命中时中性模板配对窗口并记降级原因 | responses 路由且钉死模型的供应商 | providers.js:603-637 |
| FR1.3b_plant | 在终端拉起前把目录字节预植到目标机 $TMPDIR 的确定性路径：写半成品后原子换名；失败在 spawn 前拒绝并清除半成品 | 单条目 ≤ 约 90KB 的真实量级；块按字节切（90000） | providers.js:669-725 |
| FR1.4_thread | 把预植路径以 -c model_catalog_json=<路径> 穿进 argv（JSON 双引号字面量，目录 JSON 不进命令行），并让 context_window 类残留从条目取值；越界情形照拒（选中 profile、auto_compact、跨机行内指针） | 三种 argv 形态（plain/rc/handoff）都只携带路径 | providers.js:789-794、864-884；DESIGN.md ADR 13 |

覆盖核对：父段（FR1.2 的指针机段）按交付链切四步，每步一个可验收结果；官方名与私有名两段由 FR1.3a 的命中/未命中两分支接住。rig 第 43–58 条覆盖这些子功能（测试套件（test suite）的桩（stub）探针与字节断言）。

### 2.3 FR2 隔离一支

**DP2**：残留中和与合并——claude 的 launchSettings（live diff 挡键：env 键置空串、TOP_DROPS 白名单（allowlist/whitelist）置同形空值、必写 modelPicker）与 codex 的 codexOverrides（-c 重建、floor/exclusive 键集、残留中和表、plain 豁免、无中性值的拒绝），加两 harness 的公共配置合并 mergeCommon（providers.js:139-148、248-305、749-810、821-833）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR2.1_claude | claude 启动的最终 settings 只缺 live 里会改身份的键，且 modelPicker 只列本供应商显式配置的档位 | live 文件可读时；不可读时无挡键照启（warn-and-proceed） | providers.js:288-305 |
| FR2.2_codex | codex 启动的 -c 覆盖集把路由表、floor/exclusive 键按本供应商重建，live 残留要么被中和到无效果值、要么可见拒绝；current 供应商同机启动豁免全部 live 检查 | cc-switch 写出的 config.toml 键集（floor.rs 镜像） | providers.js:749-810、846-858 |

覆盖核对：FR2 按两 harness 分两半，FR2.1/FR2.2 各接一半；公共配置合并（commonConfigEnabled 语义）落在 readProviders（DP1）里、作用于两半共同的输入（providers.js:1056-1065），不单独成子功能。

### 2.4 FR3 记录一支

**DP9**：持久状态键族——shared() 键 EXTRA/RC/SRC/MCP/MCPONLY/MOVE/BORROW/FOLD 与每 harness 读缓存，及模块内机器级缓存（shmAvailable/homeCache/bundledCache/tmpdirCache/platformCache/B64D/TMPD/PLAT）（providers.js:12-60、80-81、183-191、645、674、1026-1044；migrate.js:232-243、328-333、512-524；main.js:18-28）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR3.1 | 每机记录按「空键=本机」的键形持久存取，重启后仍在 | 六个记录键加各缓存 | providers.js:18-60 |
| FR3.2 | 记录值在每次启动时被应用：extras 追加、rc 探测后换形态、MCP 开关门控携带 | 落点在 DP3（launchArgv）；跨支依赖，对应顶层矩阵 FR3 × DP3 的弱项 | providers.js:199-202、172-177、978-989 |
| FR3.3 | args 记录可经面板的行与弹窗编辑 | 落点在 DP6；弹窗即关的编辑面 | main.js:447-461、1033-1052 |

覆盖核对：FR3 的三段——存取、应用、编辑——分别由 FR3.1（本支）、FR3.2（落点 DP3）、FR3.3（落点 DP6）接住；FR3.2/FR3.3 是跨支依赖，不占单支分解矩阵的列，其落点写在 3.1 节的矩阵旁边。

### 2.5 FR4 跨机列表一支

**DP1**：机器感知读路径——query（sqlite3 -readonly -json，按机 exec）、dbPath（远端相对路径按该机 home 解析）、machineHome/machinePlatform 探测与缓存、readProviders（查询、公共配置合并、分类）、readMcps（providers.js:153-206、1026-1065、929-942）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR4.1 | 按激活 space 的机器查询 providers 与 settings 表，行序按 cc-switch 语义（current 优先、sort_index、name） | 有 sqlite3 的机器；零行时 -json 输出空串按 [] 处理 | providers.js:153-167、1048-1055 |
| FR4.2 | 每个供应商按 harness 分类（claude：env 形判据；codex：路由分类与可启白名单），不可重建的供应商带原因返回 | 两 harness 的供应商形来自 cc-switch 的存储形 | providers.js:218-227、436-475、1056-1065 |
| FR4.3 | 读失败按类报：sqlite3 缺失、库缺失、读错误，各有出路句，不静默空列表 | 两处呈现面的提示映射 | providers.js:158-159；main.js:354-360；agent-menu/main.js:144-149 |

覆盖核对：FR4 的三段（取到、分对、报错）分别由 FR4.1/FR4.2/FR4.3 接住；无头机借库（README.md:79）不新增子功能——它就是 FR4.1 在空 machine 的 space 上的自然结果加 FR5 的送达。

### 2.6 FR5 送达一支

**DP4**：凭据与携带通道——handoffFile/handoffScript/handoffSourced（RAM 交接单值形与赋值表形）、argv 回退（fallback）形、readMcps/mcpOverrides/mcpContext（MCP 投影与 only-mine 严格形）（providers.js:80-133、918-989）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR5.1 | 有 /dev/shm 时凭据写入 0600 RAM 文件，终端脚本读后即删、文件丢失时响亮拒启；MCP 定义与凭据同走赋值表形（被记录命令只留 $PMS/$PMM 引用） | Linux 全部；macOS 无此形 | providers.js:80-133 |
| FR5.2 | 无 /dev/shm 时凭据与 MCP JSON 随 argv 传递（文档化的回落姿态） | 两 harness 的回退构造形 | providers.js:238-246、334-343、734-741 |
| FR5.3 | MCP 集按「面板刷新源机器的该 harness 启用子集」投影，跨机携带、同名携带定义在该会话胜出，only-mine 以严格形清空目标集 | claude 一个 --mcp-config 字符串；codex 每服务器一条 -c 内联表 | providers.js:918-989；ADR 11 |

覆盖核对：FR5 的两半——凭据姿态与 MCP 携带——由 FR5.1/FR5.2（凭据两形态）与 FR5.3（MCP）接住；同意弹窗不归本支，它是 FR7 的守护（落点 DP6）。

### 2.7 FR6 迁移一支

**DP7**：迁移引擎——会话发现（findClaudeSession/findCodexSession）、目标门与漂移计数（targetGate/countDrift/readMarker/writeMarker）、清单与传输（buildManifest/hashRels/transferPlan/runTransfer/verifyCopied，逐文件与单 tar 包两路）、放置与恢复（placeClaudeSession/placeCodexSession/recodeCodexMeta/resumeArgs）、取消与清扫（cancel 旗标、packPath/cleanupPacks 确定性路径）（migrate.js 全文件）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR6.1_find | 找到聚焦会话：claude 取工作区 slug 目录下最新 jsonl；codex 取首行 session_meta 的 cwd 匹配的最新 rollout | 两 harness；cwd 来自 pane 活值，hc ls 为回退 | migrate.js:60-93；main.js:583-607 |
| FR6.2_gate | 三分支门：空目录=首迁；含血统匹配标记=增量（含删除）；其余拒绝并说明；并按标记基线数出目标漂移（数不出时如实报不可数） | 两端 Unix 目录 | migrate.js:187-222、585-624 |
| FR6.3_xfer | 按清单差分传输：计划超阈值走单 tar 包（COPYFILE_DISABLE、AppleDouble 清扫），否则逐文件 base64 块；目标端全量复哈希并要求一致 | 项目级（约 ≤ 数百文件）；每 argv 串按字节预算 | migrate.js:107-176、224-461 |
| FR6.4_place | 会话落到目标机 CLI 会找到的位置：claude 的 jsonl 与 checkpoint 侧目录进 slug 目录；codex 重写 rollout 首行 cwd 后落同相对路径 | 两 harness 的放置形 | migrate.js:463-507 |
| FR6.5_cancel | 复制可取消（步骤间与进度回调检查），两端确定性打包路径被清扫；重启杀掉的运行转写为说明句 | 运行全程；面板持有运行（进程级单飞） | migrate.js:339-354；main.js:37-41、185-188、713-779 |

覆盖核对：FR6 的范围按流程序列分五段，各由一个子功能接住；「以选定供应商身份恢复」的启动段落在 DP3（runCopy 调 launchArgv，main.js:762）——是跨支依赖，落点见 3.4 节表后。

### 2.8 FR7 守护一支（横切 FR）

守护类 FR，对应横切关注点（cross-cutting concern）。按第 5 步第 4 点的记法：没有把全部守护收进一个设计参数——它在几个入口各有一份，这一行在那些入口的列上都记强项（见 3.1 节矩阵 FR7 行的四个强项）。各入口的落点：平台门与供应商级拒绝落 DP3（providers.js:1079-1080、752-799、855-871）；分类拒绝落 DP1 的 readProviders 分类（providers.js:436-475、1048-1065）；迁移门自成链且运行前重验（migrate.js:191-210；main.js:737）；跨机同意弹窗落 DP6（main.js:322-327、1069-1117）。入口核对在 4.2 节。

### 2.9 FR8 反馈一支

**DP5**：面板与菜单呈现——面板的提示行/启动失败行/降级行/暂存卡状态行与 + 菜单的子菜单提示/启动失败行，加弹窗内错误行（main.js:353-360、744-771、990-994、1233-1241；agent-menu/main.js:144-159、221）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR8.1 | 面板呈现：读失败出路句、启动失败（错误色）、降级说明、迁移进度/取消/结果 | 面板常驻面 | main.js:12-14、353-360、744-771、1236-1241 |
| FR8.2 | + 菜单呈现：子菜单读失败三类句、不可启动供应商的点击说明、启动失败行 | 菜单常驻面 | agent-menu/main.js:144-159、164-172、221 |
| FR8.3 | 弹窗呈现：借用弹窗错误行、迁移弹窗交接前状态行 | 落点在 DP6；跨支依赖 | main.js:990-994、1112 |

覆盖核对：FR8 按「全部结果种类」写（反馈类 FR 的输入是别的支产生的结果种类）；FR8.1/FR8.2 接两处常驻面，FR8.3 接弹窗面。结果种类没有单一事实来源（single source of truth）清单——拒绝句在 providers.js 两处、失败句在各 throw 点、提示映射在两个呈现面各写一份正则——这一固有弱依赖记为 5.1 节 FR8 行的条件与 5.5 节 R10。

### 2.10 FR9 安装一支

**DP8**：安装器——三个 mod 的幂等拷贝与归属检查、出厂 main 的一次性用户命名克隆（PANEL/PILL 块注入）、keys.json 的增量绑定（含不可解析文件的守卫）、布局选择与键检查报告（scripts/p1-install.sh:1-291、293-418）。

| 子 FR（过程侧 {DP} = [B]{PV} 的行） | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| DP8.1_mods | 三个 mod 目录幂等落位；非本仓同名 mod 拒装并提示 | GUI 机 | scripts/p1-install.sh:20-37 |
| DP8.2_layout | 从出厂 main 生成一次 main-<用户名> 克隆（面板+pill 停靠），旧名迁移；其他个人布局 add-only 停靠；win98 系跳过 | 出厂 main 在场的前提 | scripts/p1-install.sh:39-235 |
| DP8.3_keys | keys.json 只增开合键位：用户既有绑定保持；herdr 读不了的文件原样保留并点名 | keys.json 在 app home | scripts/p1-install.sh:237-291 |
| DP8.4_select | 布局选择：只在用户正坐于出厂 main 时切换到克隆；其余布局保留选择 | shared.json 的 layout 键 | scripts/p1-install.sh:293-336 |
| DP8.5_check | 键检查报告：绑定所在段、keys.error、显示中布局逐项核对并点名 | 报告面 | scripts/p1-install.sh:337-418 |

覆盖核对：FR9 的范围按脚本五段切，每段一个可验收结果；过程侧矩阵见 3.5 节。

### 2.11 FR10 停靠开关一支

**DP10**：停靠开关——布局节点发现（findPanel/panelTarget/hasToggle，按 content.mod 自查）、关闭钮（只在存在 toggle 块时画出）、tab 栏 pill（layout.hide/layout.toggle 打布局节点的 hidden 标志）（main.js:43-80、1166-1188）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR10.1 | 收起即隐藏布局节点、pill 复原；状态就是布局节点自己的 hidden 标志，故跨重启保留 | 布局中同时存在面板块与 toggle 块 | main.js:48-80、1166-1188；RECIPE.md:30、35 |
| FR10.2 | 同一开合命令绑在键上（alt-p；macOS cmd-shift-b），由安装器绑进每个带面板的个人布局 | 落点在 DP8.3；跨支依赖 | RECIPE.md:36；scripts/p1-install.sh:237-291 |

覆盖核对：FR10 的两半（点击开合与键位开合）分别由 FR10.1 与 FR10.2 接住；无 toggle 块的布局不画关闭钮（main.js:74-80）是范围声明，不是缺口。
## 3 设计矩阵

全部矩阵由 `scripts/design_matrix.py` 分类（`--selftest` 通过）。记号：`X` 强耦合、`x` 弱耦合或条件性耦合、`.` 无影响。

### 3.1 顶层矩阵（{FRs} = [A]{DPs}）

输入：

```text
# FR\DP DP1_read DP2_neutral DP3_argv DP4_channel DP5_ui DP6_dialog DP7_move DP8_install DP9_state DP10_toggle
FR1_launch     .        .           X       .           .       .       .       .        .           .
FR2_isolate    .        X           .       .           .       .       .       .        .           .
FR3_records    .        .           x       .           .       x       .       .        X           .
FR4_anylist    X        .           .       .           .       .       .       .        .           .
FR5_deliver    .        .           x       X           .       .       .       .        .           .
FR6_move       .        .           x       .           x       x       X       .        x           .
FR7_guard      X        .           X       .           .       X       X       .        .           .
FR8_report     x        x           x       .           X       x       x       .        x           .
FR9_install    .        .           .       .           .       .       .       X        .           .
FR10_toggle    .        .           .       .           .       .       .       x        .           X
```

输出：

```text
10 FRs x 10 DPs
Theorem 4: as many DPs as FRs (necessary, not sufficient, for an ideal design)

strong entries:
          DP1_read  DP2_neutral     DP3_argv  DP4_channel       DP5_ui   DP6_dialog     DP7_move  DP8_install    DP9_state  DP10_toggle
FR1_launch             .            .            X            .            .            .            .            .            .            .
FR2_isolate             .            X            .            .            .            .            .            .            .            .
FR3_records             .            .            .            .            .            .            .            .            X            .
FR4_anylist             X            .            .            .            .            .            .            .            .            .
FR5_deliver             .            .            .            X            .            .            .            .            .            .
FR6_move             .            .            .            .            .            .            X            .            .            .
FR7_guard             X            .            X            .            .            X            X            .            .            .
FR8_report             .            .            .            .            X            .            .            .            .            .
FR9_install             .            .            .            .            .            .            .            X            .            .
FR10_toggle             .            .            .            .            .            .            .            .            .            X
-> decoupled: triangular in the order below: each FR on its own DP plus the DPs before it

reordered:
          DP3_argv  DP2_neutral    DP9_state     DP1_read  DP4_channel     DP7_move   DP6_dialog       DP5_ui  DP8_install  DP10_toggle
FR1_launch             X            .            .            .            .            .            .            .            .            .
FR2_isolate             .            X            .            .            .            .            .            .            .            .
FR3_records             .            .            X            .            .            .            .            .            .            .
FR4_anylist             .            .            .            X            .            .            .            .            .            .
FR5_deliver             .            .            .            .            X            .            .            .            .            .
FR6_move             .            .            .            .            .            X            .            .            .            .
FR7_guard             X            .            .            X            .            X            X            .            .            .
FR8_report             .            .            .            .            .            .            .            X            .            .
FR9_install             .            .            .            .            .            .            .            .            X            .
FR10_toggle             .            .            .            .            .            .            .            .            .            X

reangularity R = 0.229640   semangularity S = 0.353553
note: decoupled, yet R != S — on a 0/1 grid R and S do not separate decoupled from coupled (theory.md, section 7); go by the structure

with weak (x) entries counted as coupling -> coupled: FR3_records, FR6_move, FR7_guard, FR8_report still share several DPs
```

| 项 | 位置 | 含义 | 场景或触发条件 | 证据锚点 |
|---|---|---|---|---|
| X | FR1 × DP3 | 强耦合 | 把 DP3 换成「切 cc-switch 全局槽位再开终端」，每次启动就不再是选定身份的 per-launch 会话，FR1 不成立 | providers.js:1078-1084 |
| X | FR2 × DP2 | 强耦合 | 去掉挡键与中和，live 里上一家的 env/顶层键逐键存活进会话；Pass 8 的实机事件正是这一机制第一版写错枚举键所致 | providers.js:288-305、749-810；REVIEW.md Pass 8 |
| X | FR3 × DP9 | 强耦合 | 把记录键改成内存态，重启后 args/rc/MCP 开关清零，FR3 的「按记录作用于启动」失守 | providers.js:18-60 |
| X | FR4 × DP1 | 强耦合 | 摘掉 query 的 {on: machine}（恒读本机），远程 space 的菜单列出本机供应商，FR4 不成立 | providers.js:153-167 |
| X | FR5 × DP4 | 强耦合 | 去掉 RAM 交接（凭据恒内联 argv），「有 /dev/shm 时凭据不进被记录命令」的姿态不再成立 | providers.js:99-133 |
| X | FR6 × DP7 | 强耦合 | 去掉迁移引擎，会话与工作区无从过境，FR6 不成立 | migrate.js:1-18 |
| X | FR7 × DP1 | 强耦合 | 分类把不可重建的供应商标为可启动，codex follows-login 供应商会被瞎启动——拒绝即失守 | providers.js:436-475、1048-1065 |
| X | FR7 × DP3 | 强耦合 | 摘掉 launchArgv 的 Windows 门与 harness 内的拒绝（profile、未覆盖路由、跨机行内指针），这些启动会带错误状态起飞 | providers.js:855-871、1079-1080 |
| X | FR7 × DP6 | 强耦合 | 去掉跨机同意弹窗，无 /dev/shm 目标机的借道启动不经确认就把凭据持久化进目标机 terminals.json；B4 显示 agent-menu 入口现在就没有这道弹窗 | main.js:322-327；agent-menu/main.js:84-102 |
| X | FR7 × DP7 | 强耦合 | 三分支门放行非空无标记目录，首迁嫁接到陌生树上——ADR 12 明确否决的语义 | migrate.js:191-210；DESIGN.md ADR 12 |
| X | FR8 × DP5 | 强耦合 | 呈现面不渲染任何提示/失败/状态，FR8 全失 | main.js:353-360；agent-menu/main.js:144-159 |
| X | FR9 × DP8 | 强耦合 | 无安装脚本，一键安装不成立 | scripts/p1-install.sh |
| X | FR10 × DP10 | 强耦合 | 布局节点 hidden 标志与 layout.hide/toggle 去掉，收起后无从复原、状态不保 | main.js:48-80、1166-1188 |
| x | FR3 × DP3 | 弱耦合 | 弱在哪里：extras/rc/MCP 的应用发生在 launchArgv；DP3 的 argv 形态变了，DP9 的记录值换一种注入即可，不必重设计记录机制 | providers.js:199-202、1078-1084 |
| x | FR3 × DP6 | 弱耦合 | 弱在哪里：行与弹窗只是记录的编辑面；换一种编辑入口，记录照旧生效 | main.js:447-461、1033-1052 |
| x | FR5 × DP3 | 弱耦合 | 弱在哪里：回落形态的 argv 由 DP3 的构造器承载；通道语义变了构造器跟着调 | providers.js:238-246、334-343、734-741 |
| x | FR6 × DP3 | 弱耦合 | 弱在哪里：恢复启动经 launchArgv（落点：DP3 的策略分派）；启动面变了 runCopy 的调用跟着调 | main.js:762 |
| x | FR6 × DP5 | 弱耦合 | 弱在哪里：暂存卡是迁移的呈现；呈现重排不牵动迁移引擎 | main.js:784-940 |
| x | FR6 × DP6 | 弱耦合 | 弱在哪里：move/moved 弹窗只做确认与分叉裁决；换一种确认面，引擎不变 | main.js:947-999、1005-1031 |
| x | FR6 × DP9 | 弱耦合 | 弱在哪里：MOVE 暂存态靠 shared 键跨 space 与重启存活；换一种持久化，引擎不变 | migrate.js:22-24；main.js:174-188 |
| x | FR8 × DP1 | 弱耦合 | 弱在哪里：读失败的结果种类出自 query 的 throw（反馈类 FR 的固有弱依赖）；新增一种读失败，呈现加一句即可 | providers.js:158-159 |
| x | FR8 × DP2 | 弱耦合 | 弱在哪里：codex 拒绝句是结果种类；新增一种拒绝，呈现跟着加 | providers.js:752-799 |
| x | FR8 × DP3 | 弱耦合 | 弱在哪里：启动 throw 与 degraded 出参是结果种类；同上 | providers.js:1075-1077；main.js:12-14、344-345 |
| x | FR8 × DP6 | 弱耦合 | 弱在哪里：弹窗面承载借用错误与迁移弹窗交接前状态；弹窗面增减一种呈现，呈现族内部调整 | main.js:990-994、1112 |
| x | FR8 × DP7 | 弱耦合 | 弱在哪里：迁移各步的 throw 与进度是结果种类；新增一种迁移失败，暂存卡加一种红句 | migrate.js:117、134、159、264、307；main.js:744-771 |
| x | FR8 × DP9 | 弱耦合 | 弱在哪里：重启打断的 busy 残态转写为说明句；状态键形变，这句跟着调 | main.js:185-188 |
| x | FR10 × DP8 | 弱耦合 | 弱在哪里：键位绑定由安装器落进 keys.json；绑定方式变了，DP10 的节点发现不变 | scripts/p1-install.sh:237-291；RECIPE.md:36 |

3.1 的强读法里 FR7 的四个强项是散落耦合的形状：按 SKILL.md 第 5 步第 4 点，散落的检查不并成一个设计参数，这一行就在每个入口列上记 `X`；入口核对（4.2 节）逐个列出。FR8 的六个弱项是反馈类 FR 的固有弱依赖（它的输入是别的支的结果种类）。

### 3.2 合成支矩阵（FR1 → DP3.2）

输入：

```text
# FR\DP DP3.2a_probe DP3.2b_entry DP3.2c_stage DP3.2d_gate
FR1.2_probe   X           .            .           .
FR1.3a_entry  x           X            .           .
FR1.3b_plant  .           x            X           .
FR1.4_thread  .           .            x           X
```

输出：

```text
4 FRs x 4 DPs
Theorem 4: as many DPs as FRs (necessary, not sufficient, for an ideal design)

strong entries:
      DP3.2a_probe DP3.2b_entry DP3.2c_stage  DP3.2d_gate
FR1.2_probe             X            .            .            .
FR1.3a_entry             .            X            .            .
FR1.3b_plant             .            .            X            .
FR1.4_thread             .            .            .            X
-> uncoupled: every FR on exactly one DP, every DP used

reangularity R = 1.000000   semangularity S = 1.000000

with weak (x) entries counted as coupling -> decoupled: triangular in the order below: each FR on its own DP plus the DPs before it

reordered, weak entries counted:
      DP3.2a_probe DP3.2b_entry DP3.2c_stage  DP3.2d_gate
FR1.2_probe             X            .            .            .
FR1.3a_entry             X            X            .            .
FR1.3b_plant             .            X            X            .
FR1.4_thread             .            .            X            X
```

| 项 | 位置 | 含义 | 场景或触发条件 | 证据锚点 |
|---|---|---|---|---|
| X | FR1.2_probe × DP3.2a | 强耦合 | 去掉探针，「该机自带目录条目」这一段无从取得，FR1.2_probe 不成立（中性回退满足的是 FR1.3a，不是取回官方条目这一件） | providers.js:645-667 |
| X | FR1.3a_entry × DP3.2b | 强耦合 | 换掉条目构造（例如直接 vendor 官方表），改写清单与配对窗口的实现换了，FR1.3a 的「镜像探针条目加改写」不再成立 | providers.js:603-637 |
| X | FR1.3b_plant × DP3.2c | 强耦合 | 去掉预植（JSON 直接上命令行），spawn 前拒绝与「不进 terminals.json」都失守 | providers.js:684-725 |
| X | FR1.4_thread × DP3.2d | 强耦合 | 穿线去掉，codex 收不到 -c 指针，启动回被旧门拒绝 | providers.js:789-794、871-883 |
| x | FR1.3a_entry × DP3.2a | 弱耦合 | 弱在哪里：探针成败只决定条目是官方镜像还是中性模板，两种结果 FR1.3a 都满足（降级有披露） | providers.js:609、636 |
| x | FR1.3b_plant × DP3.2b | 弱耦合 | 弱在哪里：预植的字节来自条目构造；构造器变了预植的输入跟着调 | providers.js:707-716 |
| x | FR1.4_thread × DP3.2c | 弱耦合 | 弱在哪里：指针值来自预植返回的实际路径；路径方案变了穿线跟着调 | providers.js:721-722、793 |

### 3.3 隔离支矩阵（FR2）

输入：

```text
# FR\DP DP2.1_claude DP2.2_codex
FR2.1_claude   X             .
FR2.2_codex    .             X
```

输出：

```text
2 FRs x 2 DPs
Theorem 4: as many DPs as FRs (necessary, not sufficient, for an ideal design)

strong entries:
      DP2.1_claude  DP2.2_codex
FR2.1_claude             X            .
FR2.2_codex             .            X
-> uncoupled: every FR on exactly one DP, every DP used

reangularity R = 1.000000   semangularity S = 1.000000
```

| 项 | 位置 | 含义 | 场景或触发条件 | 证据锚点 |
|---|---|---|---|---|
| X | FR2.1_claude × DP2.1 | 强耦合 | 去掉 launchSettings 的 live diff，live 的 ANTHROPIC_* 键原样存活，会话带错身份 | providers.js:288-305 |
| X | FR2.2_codex × DP2.2 | 强耦合 | 去掉 codexOverrides 的重建与中和，live 残留（effort、verbosity、目录指针）原样生效 | providers.js:749-810 |

两策略装在同一文件是物理集成（推论 3）：改 DP2.1 的白名单不动 FR2.2——Pass 8 的白名单修订就只动了 claude 侧。

### 3.4 迁移支矩阵（FR6）

输入：

```text
# FR\DP DP7.1_find DP7.2_gate DP7.3_xfer DP7.4_place DP7.5_cancel
FR6.1_find     X         .          .          .           .
FR6.2_gate     .         X          .          .           .
FR6.3_xfer     .         X          X          .           x
FR6.4_place    x         .          .          X           .
FR6.5_cancel   .         .          x          .           X
```

输出：

```text
5 FRs x 5 DPs
Theorem 4: as many DPs as FRs (necessary, not sufficient, for an ideal design)

strong entries:
        DP7.1_find   DP7.2_gate   DP7.3_xfer  DP7.4_place DP7.5_cancel
FR6.1_find             X            .            .            .            .
FR6.2_gate             .            X            .            .            .
FR6.3_xfer             .            X            X            .            .
FR6.4_place             .            .            .            X            .
FR6.5_cancel             .            .            .            .            X
-> decoupled: triangular in the order below: each FR on its own DP plus the DPs before it

reordered:
        DP7.1_find   DP7.2_gate   DP7.3_xfer  DP7.4_place DP7.5_cancel
FR6.1_find             X            .            .            .            .
FR6.2_gate             .            X            .            .            .
FR6.3_xfer             .            X            X            .            .
FR6.4_place             .            .            .            X            .
FR6.5_cancel             .            .            .            .            X

reangularity R = 0.707107   semangularity S = 0.707107

with weak (x) entries counted as coupling -> coupled: FR6.3_xfer, FR6.5_cancel still share several DPs
```

| 项 | 位置 | 含义 | 场景或触发条件 | 证据锚点 |
|---|---|---|---|---|
| X | FR6.1_find × DP7.1 | 强耦合 | 发现规则换成 hc ls 的 spawn cwd（旧形），cd 过的终端会指向错误项目目录——增补十九正是这一形态的实机事故 | migrate.js:60-93；REVIEW.md Pass 54 增补十九 |
| X | FR6.2_gate × DP7.2 | 强耦合 | 门放行非空无标记目录，首迁嫁接陌生树；放行 id 不匹配目录，两份血统互相覆盖 | migrate.js:191-210 |
| X | FR6.3_xfer × DP7.2 | 强耦合 | 把门改成恒报 fresh，差分失去 marker 基线：增量语义塌成对旧副本的全量覆盖且漂移不可见——改 DP7.2 的判定，FR6.3 的正确性随之改变 | migrate.js:214-222；main.js:737-739 |
| X | FR6.3_xfer × DP7.3 | 强耦合 | 去掉复哈希（verifyCopied），「传输成功」从观测退回假设，坏块静默落盘 | migrate.js:154-160 |
| X | FR6.4_place × DP7.4 | 强耦合 | 放置形写错（例如 claude 的 slug 少个前导横线），恢复段找不到会话 | migrate.js:463-507 |
| X | FR6.5_cancel × DP7.5 | 强耦合 | 去掉清扫与确定性路径，取消后打包残留滞留两端、下次复制从脏地起步 | migrate.js:339-354；main.js:713-779 |
| x | FR6.4_place × DP7.1 | 弱耦合 | 弱在哪里：放置消费发现返回的会话对象；发现规则变了放置的参数跟着调 | migrate.js:469-493 |
| x | FR6.5_cancel × DP7.3 | 弱耦合 | 弱在哪里：取消旗标穿进传输的进度回调；传输步骤增减，检查点跟着调 | main.js:745-754 |
| x | FR6.3_xfer × DP7.5_cancel | 弱耦合 | 弱在哪里：传输的进度回调里嵌着取消检查点，取消在传输中途落地靠它；取消机制变了，回调里的检查点跟着调，传输本身不必重新设计 | main.js:746-751 |

FR6.3 × DP7.2 在下一层的落点：DP7.2 是叶子——marker 基线就是 readMarker/targetGate 返回的 manifest（migrate.js:203-209）。

### 3.5 过程侧矩阵（{DPs} = [B]{PVs}，安装）

输入：

```text
# DP\PV PV_copy PV_layout PV_keys PV_switch PV_check
DP8.1_mods     X       .         .       .        .
DP8.2_layout   .       X         .       x        .
DP8.3_keys     .       x         X       .        x
DP8.4_select   .       x         x       X        .
DP8.5_check    .       x         x       x        X
```

输出：

```text
5 DPs x 5 PVs
Theorem 4: as many PVs as DPs (necessary, not sufficient, for an ideal design)

strong entries:
           PV_copy    PV_layout      PV_keys    PV_switch     PV_check
DP8.1_mods             X            .            .            .            .
DP8.2_layout             .            X            .            .            .
DP8.3_keys             .            .            X            .            .
DP8.4_select             .            .            .            X            .
DP8.5_check             .            .            .            .            X
-> uncoupled: every DP on exactly one PV, every PV used

reangularity R = 1.000000   semangularity S = 1.000000

with weak (x) entries counted as coupling -> coupled: DP8.2_layout, DP8.3_keys, DP8.4_select, DP8.5_check still share several PVs
```

| 项 | 位置 | 含义 | 场景或触发条件 | 证据锚点 |
|---|---|---|---|---|
| X | DP8.1_mods × PV_copy | 强耦合 | 拷贝段去掉（或改写非本仓同名 mod），mod 不落位或覆盖他人 mod | scripts/p1-install.sh:20-37 |
| X | DP8.2_layout × PV_layout | 强耦合 | 布局段改为每次重生成克隆，用户改动被覆盖——create-once 契约失守 | scripts/p1-install.sh:39-235；ADR 10 |
| X | DP8.3_keys × PV_keys | 强耦合 | keys 段改成全量重写，用户既有绑定与不可解析文件被毁（86e808b 之前的形态） | scripts/p1-install.sh:237-291；REVIEW.md Pass 51 |
| X | DP8.4_select × PV_switch | 强耦合 | 选择段改成无条件切换，用户自选的布局被绕过 | scripts/p1-install.sh:293-336 |
| X | DP8.5_check × PV_check | 强耦合 | 检查段去掉，绑定死段（Pass 51 的 layout:main-providers 旧段名）不再被点名 | scripts/p1-install.sh:337-418 |
| x | DP8.2_layout × PV_switch | 弱耦合 | 弱在哪里：克隆建成后的自动切换只发生在用户坐于出厂 main 时；选择策略变了，克隆逻辑不变 | scripts/p1-install.sh:113、309-318 |
| x | DP8.3_keys × PV_layout | 弱耦合 | 弱在哪里：键位绑定的目标段名来自布局段算出的 managed 清单；布局策略变了键段跟着调 | scripts/p1-install.sh:206-234、271-282 |
| x | DP8.3_keys × PV_check | 弱耦合 | 弱在哪里：检查段回读 keys.json 报告绑定；报告面变了绑定逻辑不变 | scripts/p1-install.sh:376-409 |
| x | DP8.4_select × PV_layout | 弱耦合 | 弱在哪里：选择读取的克隆名由布局段约定（main-<用户名>）；命名变了选择跟着调 | scripts/p1-install.sh:55-58、302-304 |
| x | DP8.4_select × PV_keys | 弱耦合 | 弱在哪里：选择不碰 keys.json，但共享 shared.json 的 layout 键；键的写法变了选择跟着调 | scripts/p1-install.sh:96-101、328-331 |
| x | DP8.5_check × PV_layout | 弱耦合 | 弱在哪里：检查段重走布局目录找 provider-menu-panel id；布局形变了检查跟着调 | scripts/p1-install.sh:394-404 |
| x | DP8.5_check × PV_keys | 弱耦合 | 弱在哪里：检查回读 keys.json 与 keys.error；键文件语义变了报告跟着调 | scripts/p1-install.sh:372-383 |
| x | DP8.5_check × PV_switch | 弱耦合 | 弱在哪里：检查调用 herdr-app status 看显示中的布局；status 语义变了报告跟着调 | scripts/p1-install.sh:357-366 |

### 3.6 约束核对

| C | 判定 | 证据锚点 | 说明 |
|---|---|---|---|
| C1 不改核心 | 满足 | providers.js:10；main.js:4-6；p1-install.sh 只写 app home | 三个 mod 只 import herdr 与 gpui-kit 的公开原语；安装器只写 `~/.config/herdr-app` 下的文件 |
| C2 只读 cc-switch | 满足 | providers.js:153-160 | 查询用 -readonly；仓库无任何写 ~/.cc-switch 的路径 |
| C3 不自行添参数 | 满足（按维护者意图） | providers.js:199-202；migrate.js:560-563；README.md:41、103 | resumeArgs 注入 --resume/resume 旗标不在 args 行——它是用户请求的迁移的一部分，但 README「唯一途径」的字面被它越过；记为 B7（文档措辞），不是能力放大的违反 |
| C4 只有 argv 通道、terminals.json 持久化 | 满足 | main.js:343、763、1081；agent-menu/main.js:95 | 全部启动走 tab.new 的 argv；内存交接配方正是为绕开这条持久化而设（providers.js:67-78） |
| C5 argv 上限 | 违反（部分路径） | migrate.js:107-124（hashRels 计数预算）、445-459（del 词表） | countDrift/stageCatalog/splitText/runPacked/writeB64 已按字节预算；hashRels 的 200 路径批内嵌进单条 sh -c 串、按计数不按字节，长路径工作区越界——第 8 节 B2；同文件 0bf00f0 的修复注释「Paths per exec are bounded by bytes, not by count」正是本约束 |
| C6 外部 CLI 读取语义 | 满足 | providers.js:248-305、749-810；DESIGN.md §4.1 | 挡键/中和/合成按该语义构建；语义本身是静态假设，见 5.5 节 R1/R2 |
| C7 writeTextFile 仅本机 | 满足 | migrate.js:183-185、300-309 | 远端写全部走 exec 的 printf/base64 |
| C8 双跳无直连 | 满足 | migrate.js 全文件的 exec {on}；providers.js:165-191 | 无 ssh/rsync 假设；rsync 不可用是 ADR 12 的记录前提 |
| C9 Windows 不在范围 | 满足（启动面） | providers.js:1026-1044、1079-1080；main.js:317-320 | 平台门拒绝并说明；迁移到 Windows 目标的行为未核实（第 9 节 U3） |
| C10 Overlay Esc 先于 mod | 满足 | main.js:1014-1019、947-961 | 设计顺应约束：迁移运行移到停靠面板，分叉模态接受 Esc 为保守分支 |
| C11 双包字节一致 | 满足 | cmp 全等（本次实测）；rig 第 1 条 | rig 每次运行自同步并断言 twin 一致 |

判为违反的约束 C5 是一条发现，在第 8 节记为 B2。
## 4 独立公理检验

| 矩阵 | 类型 | 成因 | 历史佐证 | 严重性 | 置信度 | 运行验证 | 解耦方向 |
|---|---|---|---|---|---|---|---|
| 3.1 顶层（只计强耦合） | 准耦合（decoupled design） | 来历：各支自成一对角元，FR7 的守护行以四个入口列构成三角的最后一级（theory.md 第 3 节的三角定义） | FR7 的散落有实证：agent-menu 入口缺跨机同意（第 8 节 B4）；Pass 42 的弹窗语境死亡是呈现面分权的另一面 | 中 | 高 | 已验证（rig 65 条全绿覆盖各支内部；B4 为读代码加作者注释佐证） | 把跨机同意收进 launchArgv 层的统一出口（返回「需同意」出参），或至少让两个入口共用一个同意助手（推论 1） |
| 3.1 顶层（计入弱耦合） | 耦合（coupled design） | 定理（theorem）8（转述）：计入的全是 `x`，只计强耦合时排得出三角阵；这些非对角项能不能忽略由容差（tolerance）决定。DP 与 FR 数量相等，不是定理 1 或定理 3 的情形。来历：FR8 反馈行对六支结果种类的固有弱依赖与 FR3/FR5/FR6/FR10 的应用点弱依赖计入后不再成三角（SKILL.md 第 4 步的两种读法） | 反馈支的历史事故：增补十六（go() 缺 cx.notify() 致弹窗死）、增补二十（进度行入暂存卡）都是「新增一种结果、呈现面要跟着改」的实例 | 低 | 高 | 已验证（rig 全绿；两处呈现面的重复正则为读代码事实） | 把结果种类收进单一事实来源清单，两处呈现面与测试从清单枚举（software-mapping.md 第 3.1 节） |
| 3.2 合成支（只计强耦合） | 无耦合（uncoupled design） | 来历：交付链按四步各接一个子功能（theory.md 第 3 节对角定义） | 增补二十六至二十八的三轮评审（normalize 回填、agent-menu 传 src、最长前缀比较、CJK 字节分块）都是本支内部的修正，未产生跨支波及 | 无 | 高 | 已验证（rig 第 43–58 条） | 无需解耦（decoupling） |
| 3.2 合成支（计入弱耦合） | 准耦合 | 来历：探针→条目→预植→穿线的生产顺序（theory.md 第 3 节三角） | 同上 | 无 | 高 | 已验证（rig） | 无需解耦；调整序列见 4.1 |
| 3.3 隔离支 | 无耦合 | 来历：两 harness 各一策略，物理集成但改动互不波及（推论 3） | Pass 8：白名单修订只动 claude 侧、codex 侧不受影响，正是这一独立性的实机演示 | 无 | 高 | 已验证（rig 第 40–42 条与 T2/T8 记录） | 无需解耦 |
| 3.4 迁移支（只计强耦合） | 准耦合 | 来历：门→差分→传输→放置的生产顺序，FR6.3 的差分以门的 marker 为基线（theory.md 第 3 节三角） | FR6.3 × DP7.2 的依赖有历史面：增补六（漂移警示）、0bf00f0（漂移计数）都是门/基线一侧的返工 | 低 | 高 | 已验证（rig 第 5–39 条含双机传输、门三分支、取消清扫） | 无需解耦；调整序列由 runCopy 的 await 链强制 |
| 3.4 迁移支（计入弱耦合） | 耦合 | 定理 8（转述）：计入的全是 `x`，只计强耦合时排得出三角阵；这些非对角项能不能忽略由容差决定。DP 与 FR 数量相等，不是定理 1 或定理 3 的情形。来历：取消旗标穿进传输回调后，FR6.3 与 FR6.5 共享 DP7.3（SKILL.md 第 4 步读法二） | 增补十八/十九：Esc 搁浅事故与「要可捕获的事件」裁决是该弱依赖的返工记录 | 低 | 高 | 已验证（rig 第 33–39 条） | 保持单飞与取消旗标的唯一写点（面板实例），勿让弹窗侧再写 cancel |
| 3.5 过程侧（只计强耦合） | 无耦合 | 来历：脚本五段各交付一行（theory.md 第 3 节对角） | Pass 51（键形态从未随脚本安装、模板段名死段）与 86e808b（keys.json 守卫）是 PV_keys 段的两次返工 | 无 | 高 | 已验证（rig 第 64–65 条为安装器 python 段的夹具测试） | 无需解耦 |
| 3.5 过程侧（计入弱耦合） | 耦合 | 定理 8（转述）：计入的全是 `x`，只计强耦合时是对角阵；这些非对角项能不能忽略由容差决定。PV 与 DP 数量相等，不是定理 1 或定理 3 的情形。来历：四行共享 PV_layout 算出的 managed 清单与 keys 内容（SKILL.md 第 4 步读法二） | 无对应事故；仅由读代码推断 | 低 | 中 | 未验证（弱项为段间数据流，rig 未覆盖） | 把 managed 清单与 keys 解析结果提为段间唯一传递物并加断言（现已是同一 python 进程内变量，风险是重构时拆段） |

### 4.1 准耦合设计的调整序列

| 矩阵 | 调整序列 | 是否被强制 | 靠什么强制 |
|---|---|---|---|
| 3.1（只计强耦合） | 先 DP3、DP2、DP9、DP1、DP4、DP7（各支自成），DP6 的守护弹窗与 DP5 的呈现随后收各支结果（脚本的三角排序） | 部分 | 平台门与供应商级拒绝由代码位置强制（launchArgv 内、harness.launch 内，先于 tab.new）；targetGate 在运行前重验（main.js:737）；但同意弹窗只在面板入口——agent-menu 入口未被强制（B4），故为部分 |
| 3.2（计入弱耦合） | 先探针（DP3.2a），再条目（DP3.2b），再预植（DP3.2c），最后穿线（DP3.2d） | 是 | codexHarness.launch 内的 await 链按此序执行（providers.js:871-883）；预植失败即抛、启动期拒绝 |
| 3.4（只计强耦合） | 先发现（DP7.1），再门（DP7.2），再传输（DP7.3），再放置（DP7.4）；取消（DP7.5）横切全程 | 是 | runCopy 的 await 序列（main.js:728-759）；门在运行前重验；取消在步骤间与进度回调检查（main.js:735、747-748、751、754） |

潜在耦合检查：3.4 的序列若没有 runCopy 的重验（main.js:737 的 targetGate 重跑），对话框准备阶段的门结果就是过期快照——设计已把重验编进运行链，序列是强制的。3.1 强读法的守护序列只被「代码位置」约定，B4 证明有一个入口未被强制。

### 4.2 横切 FR 的入口核对

| 横切 FR | 应约束的入口 | 实际经过的入口 | 结论 |
|---|---|---|---|
| FR7 守护 | 全部对外动作：面板行启动（main.js:265）、+ 菜单行/数字键启动（agent-menu/main.js:84、196-205）、迁移恢复启动（main.js:762）、借用 Proceed/Always（main.js:1073-1094）、迁移目标拾取（main.js:683-696） | 平台门+供应商级拒绝：launchArgv 单一入口（single entry point），四个启动调用点全部经过（providers.js:1078-1084）；分类拒绝：readProviders 单点分类，两处呈现面用同一批供应商（providers.js:1048-1065）；迁移门：pickTarget 与 runCopy 双查（main.js:691、737）；跨机同意：只在面板 launch()（main.js:322-327）——agent-menu launchProvider（agent-menu/main.js:84-102）与迁移恢复启动（main.js:762）不经过 | 单一入口部分存在，有入口绕过：同意检查两处绕过（B4、B5）。探测与使用之间的空档：同意探测（handoffAvailable）结果按机缓存（providers.js:80-94），目标机 shm 状态变化后缓存不失效——变化需重启才会发生，空档记为已知边界 |
| FR8 反馈 | 全部结果种类的呈现：读失败、启动失败、拒绝、降级、迁移各态 | 面板：hint()/launchNote/notice/暂存卡（main.js:353-360、744-771、1233-1241）；+ 菜单：subList 提示与 launchNote（agent-menu/main.js:144-159、221）；弹窗：bNote/mStat（main.js:990-994、1112）。提示映射正则在面板与菜单各写一份（main.js:354-360 与 agent-menu/main.js:145-149） | 无单一入口（两处常驻面+弹窗）；结果种类清单不存在单一事实来源——拒绝句在 providers.js 两处策略内、失败句在各 throw 点、提示映射两份正则。降级这一种结果只穿到面板（info 出参，providers.js:885、1075-1077），agent-menu 无此通道——RECIPE 已如实不再主张（agent-menu/RECIPE.md 无 degraded 句）；探测与使用之间的空档：无（呈现即使用） |

## 5 信息公理分析

### 5.1 成功条件串联表

| FR | 条件 | 类别 | 依据 | 未满足时 |
|---|---|---|---|---|
| FR1 | 激活的供应商分类正确（env 形判据把住） | 内部逻辑 | 读代码 launchableCard/classifyCodex；rig 第 40–42 条覆盖 codex 分类段，claude 判据 rig 未单测 | 静默失败（silent failure）：错的供应商被启动，实际身份与所选不同 |
| FR1 | 目标机非 Windows 且平台门放行 | 运行时探测 | machinePlatform：本机读 window().platform，远端 uname 一次（providers.js:1028-1044） | 可见失败：windows 弹窗或拒绝句 |
| FR1 | argv 不越 C5 上限、home/TMPDIR 探测成功 | 运行时探测 | machineHome/stageCatalog/machineTmpdir 的 exec 探测与字节分块（providers.js:184-191、674-725） | 可见失败：throw 进 launchNote |
| FR1 | 宿主接受该 argv 形态并拉起终端 | 内部逻辑 | sandbox stub 实测记录（REVIEW.md Pass 4/7，当时版本）；本次未复跑 | 可见失败：herdr 的 launch_failure toast（DESIGN.md §4.5） |
| FR1 | 指针机上：探针成功或中性回退其一成立，且降级如实披露 | 运行时探测 | bundledModels 只缓存成功解析（providers.js:645-667）；degraded 经 info 出参到面板（providers.js:885；main.js:344-345） | 可见失败（拒绝）或可见降级说明 |
| FR1 | 被投递的 settings 确实以选定身份应答（R1：claude 读档语义；R2：codex 覆盖语义） | 静态假设 | 外部 CLI 行为，实测押版本（见 5.5 R1/R2） | 静默失败：可能以默认身份启动 |
| FR2 | claude：live 文件可读（不可读→无挡键照启，warn-and-proceed） | 运行时探测 | readText 失败返回 null，挡键跳过（providers.js:195-197、288-305） | 静默失败：残留按 R1 语义存活 |
| FR2 | claude 空串=未设、settings 逐键压过 live（R1） | 静态假设 | 外部 CLI 行为：实测押版本（T2/T8，claude 2.1.314/2.1.327），见 5.5 R1 | 静默失败：泄漏的身份不报错 |
| FR2 | codex：-c 逐键覆盖语义成立（R2） | 静态假设 | 上游源码对照（DESIGN.md §4.6） | 静默失败：残留值以错身份数值生效（部分情形触发拒绝句，可见） |
| FR2 | codex：残留键集（floor/exclusive 镜像，providers.js:374-385）覆盖 cc-switch 实写键集 | 静态假设 | 读代码：键集是 cc-switch floor.rs 的镜像；cc-switch 改键集则漏中和 | 静默失败：漏掉的键既不中和也不拒绝，静默泄漏 |
| FR4 | 目标机装有 sqlite3（≥3.33） | 运行时探测 | query 的 exec 即探测：缺失/读坏时抛错并按类给出路句（providers.js:153-160；main.js:354-360） | 可见失败：出路句 |
| FR4 | cc-switch DB schema 稳定（R3） | 静态假设 | 读 providers.js 的 SQL 与 DESIGN.md §3；cc-switch 升级改表则查询失效 | 可见失败：query 抛错、诚实句（DESIGN.md §3 自注「维护职责」） |
| FR4 | herdr 机器链接可达（exec/readTextFile 按机解析） | 运行时探测 | exec 抛错进 note（main.js:242-244）；API 语义见 R6 | 可见失败 |
| FR5 | /dev/shm 探测为真（或如实回落） | 运行时探测 | handoffAvailable 按机探测缓存（providers.js:84-94） | 可见失败：回落形态跨机弹窗先问 |
| FR5 | 目标机 POSIX sh/mktemp/chmod 可用（rig 在 Linux 已验；macOS 历史轮佐证） | 静态假设 | rig 全部条目与本报告探针（Linux）；macOS 行为的佐证是 REVIEW 真机轮记录 | 可见失败：交接失败走回退，回退跨机有弹窗 |
| FR5 | handoffAvailable 的按机缓存与实际回落选择之间，目标机 /dev/shm 状态保持不变（缓存命中后挂载状态改变，则同一次点击时对时错）（结果不稳定） | 静态假设 | 读代码：shmAvailable 按机缓存、进程内不失效（providers.js:80-94）；状态变化通常需重启，触发面小 | 可见失败：回落形态跨机弹窗先问（若经 B4 入口则静默，见 B4） |
| FR5 | MCP 集：readMcps 查到启用集（表缺失→空集不阻断，R3） | 静态假设 | providers.js:929-942；依据读代码 | 静默失败：带不出集合（会话少服务器，无报错） |
| FR6 | 聚焦识别与 cwd 语义正确（R8） | 静态假设 | panes() 活 cwd 为增补十九的实测结论（main.js:583-597 注释）；见 5.5 R8 | 可见失败：暂存错会话（曾被用户抓到并返工） |
| FR6 | slug 规则不变（R4） | 静态假设 | migrate.js:46-47 自注「Observed, not documented」 | 可见失败：放置位置错、--resume 报错 |
| FR6 | 目标空或含匹配标记（门）；漂移可数或如实报不可数 | 运行时探测 | targetGate/countDrift（migrate.js:191-229、593-624）；rig 第 37 条与 40,000 文件断言 | 可见失败：拒绝句或「不可数」句 |
| FR6 | 每文件/每块 exec 读写成功且不越上限（hashRels 批按计数——B2；readB64 单文件整读——R9） | 运行时探测 | exec 返回码逐批检查（migrate.js:117、264-268）；B2/R9 是其中不成立或有界的段 | 可见失败：throw 进暂存卡红句 |
| FR6 | codex 恢复段：会话 id 存在于发现结果（当前不成立——B1）；resume 形态如 R7 所押 | 静态假设 | 读代码 main.js:762 与 findCodexSession 返回形（migrate.js:81-93）；本次探针复现 | 静默失败：argv 带空 id，恢复段对 codex 无效（B1） |
| FR7 | 各入口都执行各自的检查（B4 证明 agent-menu 入口的同意检查缺失） | 内部逻辑 | 读代码两处入口对照（main.js:322-327 vs agent-menu/main.js:84-102） | 静默失败：凭据未经同意持久化（B4） |
| FR7 | 拒绝句对用户可见且两处呈现面一致 | 内部逻辑 | cardNote 单一来源（providers.js:1000-1013）；两处呈现面的提示正则各写一份 | 可见失败（漏一种提示=静默，归 R10） |
| FR8 | 产生结果的支报出的每种结果都被呈现面接住（R10） | 静态假设 | 读代码：结果种类无单一事实来源清单（4.2 节结论）；测试只管 rig 断言过的种类 | 静默失败：新增一种结果而呈现未跟，报不出来 |
| FR8 | 迁移阶段进度与取消对用户可见 | 内部逻辑 | rig 全绿；进度/取消由暂存卡承载（main.js:930-937）；本报告未跑 UI | 可见失败 |
| FR9 | herdr home 文件语义稳定（keys.error、cloned_from 标记、出厂 main 的刷新，R5） | 静态假设 | Pass 51 与 86e808b 的实测记录；herdr 自身行为 | 可见失败：脚本点名 |
| FR9 | python3 可用、USER 可得（否则 "mine"） | 静态假设 | p1-install.sh:4、55-58 自注 | 可见失败 |
| FR10 | 布局同时挂面板块与 toggle 块（否则不画关闭钮） | 内部逻辑 | hasToggle 防呆（main.js:74-80）；rig 未覆盖（渲染逻辑） | 可见失败：面板保留常显（设计声明的保守行为） |
| FR10 | layout.hide/toggle 的命令语义稳定 | 静态假设 | Pass 49 的实测裁决（走 herdr 原生 layout.toggle） | 可见失败：开关失效 |

### 5.2 设计范围与系统范围

关键 FR 判据（software-mapping.md 第 4.4 节）：成功条件里有静态假设或有历史佐证的顶层 FR。FR1、FR2、FR4、FR5、FR6、FR7、FR8、FR9、FR10 入表；FR3 的条件只有内部逻辑与运行时探测、无静态假设与历史佐证，不做对照，在此说明。

| FR | 设计范围 | 系统范围 | 依据 | 置信度 | 不重合处 | 严重性 |
|---|---|---|---|---|---|---|
| FR1 | 两 harness、非 Windows、env 形供应商；指针机限 codex responses+钉死模型 | 同左；指针机合成段经沙箱对真 codex 0.172.0 验证过一轮（evidence/t12-codex-synthesis-real-codex.png；REVIEW.md 增补二十八），真机 provider 轮待跑 | 测试（rig 第 43–58 条）+历史佐证（REVIEW.md 增补二十五至二十八） | 高 | 无已知不重合；真机轮未跑的部分记 U4 | 无 |
| FR2 | 两 harness；live 可读时挡/中和 | 同左，押 R1/R2 语义与 floor 键集镜像；T8/T2 实测押 claude 2.1.314/2.1.327 版本 | 读代码（providers.js:248-305、749-810）+历史佐证（REVIEW.md Pass 5/8） | 高 | 无已知不重合；语义漂移的风险在 R1/R2，不在范围差 | 无 |
| FR4 | 任意机器（含无头机）、sqlite3 在场 | 同左；借库模式有跨机双向实证（REVIEW.md Pass 33/44） | 历史佐证+读代码 | 高 | 无已知不重合 | 无 |
| FR5 | 跨机启动的材料送达，内存交接优先 | 同左；RAM 配方四形态实测（REVIEW.md Pass 37）；同意弹窗只在面板入口（B4/B5 两处绕过） | 历史佐证（Pass 37/42）+读代码 | 高 | 第一种不重合：agent-menu 入口与迁移恢复启动的同意检查缺失——实现缺口，见 B4/B5 | 高：无 /dev/shm 目标机上凭据未经确认持久化（B4 的后果） |
| FR6 | 项目级工作区、两端 Unix、两 harness 的复制与恢复 | claude 侧：真机 mac↔Linux 往返一轮已过（ADR 12）；codex 侧：恢复段的 id 条件当前不成立（B1），真机回合待跑 | 读代码（main.js:762）+实测（本报告探针一） | 高 | 第一种不重合：codex 恢复段——实现缺口，见 B1 | 中：codex 复制可完成、恢复段无效（可见失败、可恢复） |
| FR7 | 全部启动入口与迁移门 | 平台门、供应商级拒绝、迁移门全覆盖；同意检查两处绕过（B4/B5） | 读代码+作者注释（agent-menu/main.js:66-70 的空间切换前提） | 中 | 第一种不重合：同意缺口——实现缺口，同 FR5 行的 B4/B5 | 高（同 B4） |
| FR8 | 全部结果种类 | rig 断言过的种类与已见面的呈现；清单无强制机制（R10） | 读代码+测试 | 中 | 无已知范围差；收不全是概率问题，记 R10 不记范围差 | 无 |
| FR9 | GUI 机（Linux/macOS） | Linux 安装路径经 rig 与实际使用验证；keys.json 守卫经 rig 第 64 条；macOS 分支（Darwin 键名）未经本次运行验证 | 测试（rig 第 64–65 条）+历史佐证（Pass 51） | 高 | 无已知不重合；macOS 侧记 U9 | 无 |
| FR10 | 面板停靠的个人布局 | 同左；按 content 发现对自动停靠与手改块成立（ADR 9 的论证）；本次未跑 UI | 历史佐证（Pass 49）+读代码 | 中 | 无已知不重合 | 无 |

覆盖集读法下的三种不重合中，本系统有两处第一种（实现缺口）：FR5/FR7 行的同意缺口（B4/B5）与 FR6 行的 codex 恢复段（B1）。没有发现第二种（设计范围窄于用户真实需要）的证据；第三种（系统范围（system range）超出设计范围）有一处：DP3.2 的合成器也服务指针机之外的探针成功场景（degraded=false 的官方镜像条目对非指针机无副作用（side effect），因为合成分支只在 live 有外来指针时进入，providers.js:864-871）——确认后不写入 FR。结果不稳定的条件见 5.1 节 FR5 行（缓存与回落之间的时序）与 5.3 节的计数说明；它们不是不重合。

### 5.3 有序尺度评估

| FR | 信息量 | 静态假设数 | 其中静默失败 | 结果不稳定 | 主要来源 |
|---|---|---|---|---|---|
| FR1 | 中 | 2 | 2 | 0 | R1、R2（同一条压在 FR1/FR2 上，两处各算） |
| FR2 | 高 | 3 | 3 | 0 | R1、R2、floor 键集镜像（5.1 FR2 行第二、三条） |
| FR3 | 低 | 0 | 0 | 0 | 条件全为内部逻辑与探测 |
| FR4 | 低 | 1 | 0 | 0 | R3（失效可见：诚实句） |
| FR5 | 低 | 1 | 0 | 1 | POSIX 前提（R 系列，失效可见） |
| FR6 | 不适用 | — | — | — | 恢复段的 id 条件当前对 codex 根本不成立（B1），不按条数评级；指向 5.2 节 FR6 行 |
| FR7 | 不适用 | — | — | — | 「各入口都检查」条件当前对 agent-menu 入口不成立（B4），不按条数评级；指向 5.2 节 FR7 行 |
| FR8 | 低 | 1 | 1 | 0 | R10 |
| FR9 | 中 | 2 | 0 | 0 | R5 与安装前提两条（失效均可见） |
| FR10 | 低 | 1 | 0 | 0 | layout 命令语义（R 系列，Pass 49 实测押注） |

FR1 与 FR2 差一级的理由：FR2 多一条静态假设（floor 键集镜像）。FR9 两条静态假设但失效都可见（静默失败不计级别，可见性不改变信息量（information content）——software-mapping.md 第 4.3 节）。FR5 的结果不稳定一条：同意探测的按机缓存与实际回落之间，同一次点击的结果取决于两个动作的先后（4.2 节的探测与使用空档），按 5.1 节的记法计入本栏。没有实测数据，全部为有序尺度（ordinal scale）评估；无比特值（示意或实测均无——rig 是通过/失败断言，不产生成功概率（probability of success））。

### 5.4 关键决策复核

| 决策 | 内容 | 与信息公理 | 与独立公理 | 失效可见性的变化 | 说明 |
|---|---|---|---|---|---|
| ADR 3（原选择） | P0 选内联 --settings 而非账号目录（DESIGN.md §4.3、ADR 3） | 信息不足 | 一致 | 未评估 | DESIGN.md §4.3 自注「此决策从未正式做过——P0 选 --settings 是沿用机制分类，不是评估后的结论」；记录里没有备选评估，两条公理的复核依据不足。T8 泄漏与 Pass 8 事件是它的后验代价；失效可见性按决策记录不足以判断，填未评估并在第 9 节列 U6 |
| Pass 8 修订 | 顶层挡键从全枚举改 TOP_DROPS 白名单（REVIEW.md Pass 8；providers.js:250、288-305） | 一致 | 一致 | 改善 | 把「哪些空值安全」从赌注换成实测清单；换来的失败（枚举键写 "" 使整个 settings 被弃、静默回落 live 身份）被白名单消除，覆盖它的正是 FR2/FR7 |
| ADR 12 | 快照派语义：工作区随行、目标=停车位、manifest 差分、mtime 不用（DESIGN.md ADR 12） | 一致 | 一致 | 改善 | mtime 不可信→清单为真，去掉一条对通道行为的赌注；verifyCopied 做完再验；漂移计数与「数不出来」明说（0bf00f0 后） |
| ADR 13 | codex 目录合成：探针代替 vendored 官方表、spawn 前预植、降级披露（DESIGN.md ADR 13；arch-codex-catalog-synthesis.md D1–D5） | 一致 | 一致 | 改善 | 探针输出与被启动二进制同版本，比 vendored 表少一类赌注；degraded 原因穿到面板（增补二十七③）；合成保持为条件分支，未让其他 FR 依赖它 |
| 增补十九/二十 | 迁移运行从弹窗移交停靠面板持有；Cancel 为唯一出口 | 一致 | 一致 | 改善 | Esc 搁浅（弹窗语境死亡）换为可捕获按钮；单飞 XFER 消除双实例竞争 |
| 增补二十五 | current 供应商同机 plain 直启，豁免 live 检查（providers.js:846-858） | 一致 | 一致 | 不变 | 去掉一类假阳性拒绝；拒绝方向收窄有记录（rig 第 40–42 条守卫 plain 默认 false）；失败可见性不变（拒绝句仍在，触发面缩小） |
| 86e808b | keys.json 不可解析时原样保留并点名（p1-install.sh:248-261） | 一致 | 一致 | 改善 | 换来的失败（静默丢全部用户绑定）被守卫消除；修复后的失败（键位没绑上）由检查段点名，覆盖它的是 FR9/FR10 |
| f164912 | 文本块按引号后字节切（migrate.js:274-296） | 一致 | 一致 | 不变 | 消除 CJK transcript 越界这一实现缺口；此前失败可见（write failed），可见性不变 |
| 0bf00f0 | 漂移计数按字节分批、数不出报 null（migrate.js:585-624；main.js:983） | 一致 | 一致 | 改善 | 「数不出=0」是对用户的谎（读作没有覆盖）；null 加说明句后不可数这一态可见 |

### 5.5 风险登记册（risk register）

| # | 静态假设 | 依赖的对象（外部系统，或本项目别处的代码） | 依据 | 失效可见性 | 关联 FR |
|---|---|---|---|---|---|
| R1 | claude 按约定键名与优先级读 settings，空串=未设（实测押 2.1.314/2.1.327 版本） | 外部：claude CLI | 文档+实测（DESIGN.md §4.1；REVIEW.md Pass 5/6） | 静默：泄漏的身份不报错 | FR1、FR2 |
| R2 | codex -c 逐键覆盖、目录单次读取语义；floor/exclusive 键集镜像 cc-switch 的实写键集 | 外部：codex CLI 与 cc-switch（键集清单是后者 floor.rs 的镜像） | 上游源码对照（DESIGN.md §4.6）+沙箱真 codex 0.172.0 一轮 | 静默（残留值生效不报错）；键集漂移的那部分静默 | FR1、FR2 |
| R3 | cc-switch DB schema（providers/meta/settings/mcp_servers 列）稳定 | 外部：cc-switch | 读代码（providers.js 的 SQL）；DESIGN.md §3 自注为维护职责 | 可见：query 抛错、诚实句 | FR4、FR5 |
| R4 | ~/.claude/projects 的 slug 规则（全 /→-）不变 | 外部：claude CLI | 读代码；migrate.js:46-47 自注「Observed, not documented」 | 可见：放置错位、恢复段报错 | FR6 |
| R5 | herdr home 的文件语义（keys.error、cloned_from、出厂 main 刷新与 <name>-edited 搬移）稳定 | 外部：herdr-app | 实测（Pass 51；86e808b）+DESIGN.md §11 | 可见：脚本点名 | FR9、FR10 |
| R6 | herdr mod API 语义：相对路径按目标机 home 解析、{on:""} 拒绝、writeTextFile 仅本机 | 外部：herdr-app | herdr.d.ts 引文（DESIGN.md §11）+事故实测（增补十四的 {on:""}） | 可见：exec 拒绝/异常进提示 | FR4、FR5、FR6 |
| R7 | codex resume 子命令形态 `resume <id> <prompt>`（0.172.0 --help 文档核对；真机回合未跑） | 外部：codex CLI | 文档（RECIPE.md:54）；另 B1 使 id 当前缺位 | 可见：codex 拒绝恢复 | FR6 |
| R8 | panes()/agents()/hc ls 的 cwd 语义（pane 活 cwd、spawn cwd 陷阱） | 外部：herdr-app | 实测（增补十九的用户实测与返工） | 可见：暂存错会话（曾被用户抓到） | FR6 |
| R9 | exec 输出能装下单文件的 base64（readB64 单文件整读；rig shim 上限 64MB） | 本项目别处的代码与外部：herdr exec 的实现上限 | 读代码（migrate.js:249-252）；herdr-app exec 的输出上限本次未核实（U7） | 可见：read failed 进红句 | FR6 |
| R10 | 产生结果的支报出的每种结果都被呈现面接住（结果种类无强制清单） | 本项目别处的代码（providers.js/migrate.js 的 throw 点与两处呈现面） | 读代码（4.2 节入口核对） | 静默：新增一种结果而呈现未跟，报不出来 | FR8 |
## 6 reangularity 与 semangularity

这两个词没有通行的中文译名，照写英文；R、S 只作辅助读数，结论以矩阵结构为准。

| 矩阵 | R | S | 与结构分类是否一致 |
|---|---|---|---|
| 3.1 顶层 | 0.229640 | 0.353553 | 不裁决：脚本注明 decoupled 却 R≠S——定性矩阵上 R、S 分不开准耦合与耦合（本 skill 的观察，由脚本的 --selftest 算例验证），以矩阵结构为准 |
| 3.2 合成支 | 1.000000 | 1.000000 | 一致（强读法无耦合，R=S=1） |
| 3.3 隔离支 | 1.000000 | 1.000000 | 一致 |
| 3.4 迁移支 | 0.707107 | 0.707107 | 不裁决（强读法准耦合；R=S 只在二阶被论文断言，本例为五阶，照贴读数） |
| 3.5 过程侧 | 1.000000 | 1.000000 | 一致（强读法无耦合） |

## 7 结论

### 7.1 独立性

保持独立的设计点（逐条带证据）：顶层十个功能各有一个自有设计参数，强读法排得出三角阵（3.1 节脚本输出）；隔离支两策略物理集成却互不波及，Pass 8 的白名单修订只动了 claude 侧即为演示；合成支四步链各接一个子功能、链序由 await 强制（3.2 节、4.1 节）；迁移支的五段链与取消清扫准耦合且序列由 runCopy 强制，门的运行前重验把快照过期堵死（3.4 节）；过程侧五段无耦合，keys.json 守卫（86e808b 后）补掉了最后一次静默覆盖用户文件的路径。三个 2026-12-04 修复在 HEAD 上核对成立（第 0 节实测行），其中 0bf00f0 与 f164912 正是把 C5 约束（argv 上限）的两个历史越界点改成字节预算。

残余耦合（按严重性（severity）排序，引用第 4 节的行）：第一，FR7 守护的散落——同意检查只在面板入口，agent-menu 入口与迁移恢复启动绕过（3.1 节 X 表 FR7 × DP6 行、4.2 节入口核对、第 8 节 B4/B5），这是本分析定位到的最重要的独立性缺口；第二，计入弱耦合后顶层为耦合（4 节第二行），来源是反馈行对六支结果种类的固有弱依赖，缓解方向是结果种类清单的单一事实来源（R10）；第三，迁移支计入取消穿线后 FR6.3/FR6.5 共享 DP7.3（4 节第七行），单飞与旗标唯一写点已把后果压住。

### 7.2 信息

信息量集中在两处外部 CLI 语义赌注：R1（claude 读取语义，实测押版本）与 R2（codex 读取语义加 floor 键集镜像），它们同时压在 FR1/FR2 上且静默失败；设计已经用「做完再验」（verifyCopied）和「探测而非假设」（bundledModels 探针、handoffAvailable、machinePlatform）把一批赌注换成了观测，但 CLI 语义本身没有探针面——上游 asks 清单里的「API 供应商走账号目录」若被 cc-switch 采纳，整段挡键机制可退役（DESIGN.md §4.3 上游 asks）。设计范围与系统范围的差有两处，都是实现缺口而非语义分歧：同意缺口（B4/B5）与 codex 恢复段（B1）。R10（结果种类无强制清单）是反馈面唯一静默失败类假设，值得换成清单加测试枚举。

### 7.3 建议

| # | 建议 | 针对的发现 | 代价与风险 | 优先级 |
|---|---|---|---|---|
| A1 | 把跨机同意收进单一出口：launchArgv 返回「需同意」出参，或两处启动入口共用一个同意助手，agent-menu 的即关弹窗如何承接要想清楚 | B4、B5；3.1 节 FR7 × DP6 | 改动两处入口的调用序；弹窗时机会从「点击前」挪到「argv 算出后」 | 高 |
| A2 | codex 恢复段补 id 穿线：findCodexSession 或 placeCodexSession 从 rollout 首行 session_meta 提取 session_id，runCopy 消费它 | B1 | 小；顺手补一条 rig 端到端断言 | 高 |
| A3 | hashRels 批改按字节预算（与 countDrift 同款 ARGV_BYTES），哈希命令前置 `--`；顺带给 runTransfer 的 del 词表加总量断言 | B2、B3；C5 | 小；同文件已有两处同类修复可循 | 中 |
| A4 | 结果种类清单的单一事实来源：拒绝与失败句登记一处，两处呈现面与测试从清单枚举 | R10；4.2 节 FR8 行 | 中；触及两处呈现面的映射逻辑 | 低 |
| A5 | sweepAppleDouble 的行前缀切除改不依赖路径内容的实现（awk 或按字符截断） | B8 | 小 | 低 |

建议只写方向，取舍由维护者决定。

## 8 顺带发现的实现问题

与设计结论分开。只报告，不在分析中修改。严重性口径：高=撤不回的损害（凭据去了用户没有选择的地方等）；中=功能在特定输入/平台/状态下不成立且可见可恢复；低=呈现、文案或已有他处挡住。置信度（confidence）口径：高=代码直读且有运行验证或历史佐证；中=代码直读未运行；低=由结构推断。运行验证的载体：项目 rig（`node scripts/rig/test.mjs`，2026-12-04 于 HEAD 0bf00f0 跑，65 条 ok、0 失败）与本报告在 `/tmp/mit-ad-followup/pm-analysis/` 的探针（拷贝 migrate.js/providers.js 与 rig 的 herdr 垫片（shim），按 test.mjs 同样方式调用导出函数，垫片的 exec 以真实 shell 运行、HOME 指向伪造机器 home）。三个探针的脚本与输出收在「实测探针」附录。

| # | 问题 | 场景 | 证据锚点 | 严重性 | 置信度 | 运行验证 | 建议 |
|---|---|---|---|---|---|---|---|
| B1 | codex 会话的恢复段拿不到会话 id：main.js:762 用 m.session.uuid ?? m.session.id 取 id，而 findCodexSession 只返回 {rel}（migrate.js:81-93），两个键都不存在，resumeArgs 得到的 id 是 undefined | 操作序列：聚焦一个 codex 终端点 STAGE ›，切到另一台机器的 space 选目标并 arm，点一个 codex 供应商，确认——迁移与放置全部成功，但最后一步构造的恢复 argv 是 ["resume", undefined, prompt]；被复制的 rollout 里明明有 session_id（rig 第 7 条与 recodeCodexMeta 保留它），没有任何代码把它取出来穿进启动。结果：codex 复制的恢复段无效 | main.js:762；migrate.js:81-93、560-563；rig 第 7/52/216-223 条断言只证明放置与纯函数形 | 中 | 高 | 已验证（探针一：在 rig 垫片上按 main.js:762 的原表达式对真实找到的 codex 会话求值，得 ["resume",null,"continue"]；undefined 在 JSON 序列化下显 null。app 侧 run 对 undefined 词的最终序列化未验证，见 U1） | 从 rollout 首行 session_meta 提取 session_id 并穿线（A2） |
| B2 | hashRels 的 200 路径批按计数不按字节预算，且引号路径内嵌进单条 sh -c 脚本串：路径偏长的工作区使该串超过 MAX_ARG_STRLEN（131072），整次 buildManifest 失败；同文件 countDrift 在 0bf00f0 已改按字节预算，hashRels（与消费它的 verifyCopied）没有 | 操作序列：一个含 200 个路径、每条约 880 字节的文件的工作区（深嵌套长名目录）上发起复制——buildManifest 抛「could not hash the workspace (exit 1)」，复制失败。同类的 runTransfer del 词表（migrate.js:458-459）按词传递，受的是整表 2MB 上限，约两万删除路径的极端增量才可能触及 | migrate.js:107-124（batch 计数切批、110 内嵌）；对照 migrate.js:585-614（countDrift 的 ARGV_BYTES 修复）；C5 判违反（3.6 节） | 中 | 高 | 已验证（探针二：200 路径批串 174,689 字节 > 131072，buildManifest 在 rig 垫片上抛错；错误句与 B2 描述一致） | 批按字节预算、哈希命令前置 --（A3） |
| B3 | hashRels 构造的 sha256sum 命令行没有 -- 分隔：工作区根下一个以 - 开头的文件名被哈希器当作选项，buildManifest 失败 | 操作序列：工作区根有一个名为 -weird.txt 的常规文件（合法文件名），发起复制——sha256sum 把 "-weird.txt" 解析成选项，哈希失败，buildManifest 抛「could not hash the workspace」，复制失败 | migrate.js:110-116（batch 无 --） | 中 | 高 | 已验证（探针二第二段：含 -weird.txt 的工作区，buildManifest 在 rig 垫片上抛「unexpected argument ... found」，哈希器给出 use '-- -e' 提示） | 哈希与 rm 命令前置 --（A3；rm 侧已带 --，migrate.js:459） |
| B4 | 跨机同意检查只在面板入口：main.js 的 launch() 检查 src≠dst、borrowOk 与 handoffAvailable（main.js:322-327），agent-menu 的 launchProvider 直接调 launchArgv（agent-menu/main.js:84-102），没有这两道检查；其 src 取自 expand() 时捕获的 readMachine（agent-menu/main.js:66-71），菜单开着期间激活 space 切换后即成跨机启动 | 操作序列：在机器 X 的 space 展开 + 菜单的供应商子菜单；激活 space 切到无 /dev/shm 的机器 Y 的 space（作者注释把「菜单开着切空间」当作真实前提，agent-menu/main.js:66-70）；点 X 的一个供应商——启动落到 Y，无 /dev/shm 时凭据内联进 argv，Y 的 herdr-core 把含凭据的命令持久化进 terminals.json，全程没有 borrow 弹窗。面板入口做同一件事会先弹窗 | agent-menu/main.js:84-102（无 BORROW/handoff 检查）；main.js:322-327（面板入口的检查）；providers.js:1078-1084（平台门在 launchArgv 内，两处都过；同意门不在其中） | 高 | 中 | 未验证（可达性押在「弹窗跨 space 存活」上，作者注释与增补二十七②的修复都以此为前提；本分析不能运行 app，见 U2） | 同意收进单一出口（A1） |
| B5 | 迁移的恢复启动不经过跨机同意，确认弹窗也不披露凭据持久化：runCopy 的最后一步 launchArgv(dst, …)（main.js:762）是 src≠dst 的跨机启动，若目标机无 /dev/shm，凭据内联进 argv 并被目标 core 持久化；moveDialog 的说明句只写工作区文件（含 .env）随行（main.js:977），不写「供应商凭据会持久化在目标机 terminals.json」——面板普通启动在同一情形会弹 borrow 弹窗（main.js:322-327） | 操作序列：从 Linux 借 macOS 库的会话迁回 macOS（目标无 /dev/shm），确认迁移——迁移弹窗说明了工作区文件与 .env 随行，未说明所选供应商的凭据将以回落形态持久化进目标机 terminals.json；该次恢复启动也未弹 borrow 弹窗 | main.js:762（无同意）、977（弹窗文案）、322-327（面板同情形的检查）；README.md:104（回落持久化是文档化的姿态） | 中 | 中 | 未验证（依赖 U2 同款运行前提：目标机无 /dev/shm 的真实回落路径本次未跑） | 同意助手覆盖恢复启动，弹窗文案补一句凭据去向（A1） |
| B6 | RECIPE 与代码不一致：provider-menu/RECIPE.md:19 写目标机 shell 组「under it every shell on that machine, all its spaces, as radio rows」，代码把非当前标签的 shell 截到前 4 行（main.js:869 的 slice(0, 4)） | 操作序列：目标机开 5 个以上 cwd 各异的 shell，点 List shells——只有 4 行可选，其余不出现且无「还有更多」的说明；RECIPE 承诺的是全部 | provider-menu/RECIPE.md:19、31（「adds every shell on that machine」）；main.js:869 | 低 | 高 | 不适用（没有运行面的发现；两处文本均直读） | 改文档为「至多 4 行」或放开截断 |
| B7 | README 的「the recorded row is the only way one enters a launch」与迁移恢复启动不符：resumeArgs 把 --resume/<id>/<prompt>（codex: resume/<id>/<prompt>）注入启动 argv（migrate.js:560-563；main.js:762），不经 args 行。约束 C3 的安全意图（不添行为性参数）未被违反——resume 旗标是用户请求的迁移的一部分——但 README 的字面是全称断言 | 操作序列：读 README.md:41/103 的读者会推断任何旗标都来自 args 行；一次会话复制后的恢复 tab 却带着 mod 注入的 resume 旗标 | README.md:41、103；migrate.js:560-563；main.js:762 | 低 | 高 | 不适用（没有运行面的发现） | README 加半句例外（「迁移的恢复启动带 resume 旗标」） |
| B8 | sweepAppleDouble 的 sed 替换表达式由根路径拼出（migrate.js:382）：根路径含 sed 元字符（如竖线）时表达式坏掉，exec 以非零退出、空 stdout 返回，整段在 best-effort 的 catch 里静默吞掉，AppleDouble 残留不被清扫并会污染下一次漂移计数 | 操作序列：目标目录路径含竖线（或路径里出现 sed 特殊字符）的一次 mac→linux 打包复制后，target 上留有 ._X 文件；下一次复制的 countDrift 把它们数进漂移，弹窗报出不存在的「漂移」 | migrate.js:379-395（catch 包裹）；382（sed 行） | 低 | 高 | 已验证（探针三：按 migrate.js:382 的原 exec 行在含竖线的根上运行，sed 报「unknown option to 's'」、stdout 为空——清扫名单为空、无报错上浮；整函数的端到端后果未跑，见 U10） | 行前缀切除改不依赖路径内容的实现（A5） |

### 沿自上一次分析、这一次没有重新得出的问题

下表八条来自上一次分析（2026-11-26，在提交 6a5e1eb 上做，已被本报告取代）。这一次按定稿的 skill 从头重做，没有再把它们列为问题：三条的内容落进了本报告的别处（「本次落在哪」一栏），五条没有出现。对应的代码自 6a5e1eb 起没有改动（`git diff 6a5e1eb..0bf00f0`：main.js 多了一行提示，migrate.js 改了分块写入与漂移计数，安装器改了 keys.json 一节，都没有碰到下面锚点的位置），锚点已按 HEAD 的行号重读核对；问题、场景、严重性、建议照上一次分析的原文。编号沿用上一次分析的编号（写作「旧 B」），与前表的 B1–B8 不是同一套。

| 编号 | 问题 | 场景 | 证据锚点 | 严重性 | 置信度 | 运行验证 | 建议 | 本次落在哪 |
|---|---|---|---|---|---|---|---|---|
| 旧 B3 | 交接件的可用性探测与实际建件是两条命令，借用确认信赖的是探测结果 | 探测通过、随后的建件却失败时，启动静默回落到内联参数；来源机与落点不同的话，凭据就这样离开来源机器，而借用确认因为探测通过而没有弹出 | providers.js:84-94、99-107、344-352；main.js:322-323 | 中 | 高 | 未验证（触发条件少见） | 建件失败且来源机与落点不同时，按没有交接件处理 | 5.1 节 FR5 行与 5.3 节把它记成押在时序上的静态假设，没有列为问题 |
| 旧 B5 | 会话发现取「该目录下最新的记录」 | 同一目录里先后开过两个会话、聚焦的是较早的那个时，暂存的是另一个；面板底部那一栏只显示工作区路径，用户在复制前看不出选错了 | migrate.js:60-93；main.js:603-609、828-835 | 中 | 中 | 未验证（读代码） | 面板底部那一栏显示会话的时间与大小 | 2.7 节 FR6.1 一行照实写了这个取法，没有列为问题；风险登记册（risk register）R8 记的是 cwd 一侧的假设，不是这一条 |
| 旧 B6 | `tab.new` 的结果在三处没有检查 | 宿主没有活动的 space 时，`tab.new` 记一条 WARN，不抛给 mod：恢复终端没有开出来，界面却按成功显示（REVIEW.md:453 记录的沙箱一例） | main.js:343、763、1081 | 中 | 高 | 未验证 | 已在 REVIEW.md:453 披露为上游事项，记此备查 | 没有出现 |
| 旧 B7 | 复制成功而恢复被拒时，显示成 `Copy failed: …` | 复制、校验、落章都已完成，所选供应商在目标机被守卫拒绝时，提示是 `Copy failed: <拒绝原因>`，用户以为要重新复制 | main.js:753-771 | 低 | 高 | 未验证（读代码） | 两个阶段分开报告 | 没有出现 |
| 旧 B8 | live 配置「读不到」与「不存在」不分 | 目标机的 live 配置存在而读取失败时（远端读取瞬时失败，或 core 解析出的 home 与终端 shell 的不一致），不挡键、不中和，也没有提示，会话带着残留启动；注释说上游会告警并继续，本 mod 只是继续 | providers.js:195-197、318-319、326-327、835-836、843 | 中 | 低 | 未验证（触发条件未验证：远端读取瞬时失败，或 core 的 home 与终端的不一致） | 读不到时给出降级说明或拒绝 | 没有出现 |
| 旧 B9 | 复制后的恢复把会话所在机当作身份来源机传入 | 面板刷新时读的是机器 A 的身份库，被复制的会话在机器 B；复制完成后点恢复，判断 MCP 携带集与目录指针时用的是机器 B，而所选的身份来自机器 A | main.js:239、609、762；providers.js:857、979-989 | 中 | 中 | 未验证（读代码） | 暂存时记下身份的来源机 | 前表 B5 只取了跨机同意的那一半；身份来源机传错的那一半没有出现 |
| 旧 B11 | 子菜单的配方写 Esc 逐层后退，评审日志两次实测的结论却是一次全关 | 子菜单展开两层后按一次 Esc：app 的 Esc 绑定先于 mod 生效，整个浮层关闭，代码里逐层后退的处理走不到 | agent-menu/RECIPE.md:18、44；agent-menu/main.js:186-193；REVIEW.md:117-119、343、347 | 低 | 高 | 未验证（上一次依据的是日志里的两次实测，这一次也没有复验） | 改配方与验收条目，或删掉不再生效的处理 | 没有出现 |
| 旧 B12 | 安装器的布局步骤每次运行都把个人布局里的 `tabs` 节点改写成 `my-tabs`，「个人布局只增不改」在这一处不成立 | 用户在自己的布局里放回一个 `tabs` 节点，下次安装或更新时它又被改写成 `my-tabs`，并再次被包进带开关 pill 的 `tabs-row` | scripts/p1-install.sh:158-166（`walk`）、222-230 | 中 | 高 | 上一次已验证（安装器第 2 节的内嵌脚本在临时配置目录上连跑两遍）；这一次没有重跑，依据是这一段代码没有改动 | 只在生成个人克隆时做这一替换，或只在首次停靠时做一次 | 3.5 节把布局段的 create-once 契约记为成立，这一条是它的例外 |

## 9 未核实项

| # | 事项 | 为什么没核实 | 影响 |
|---|---|---|---|
| U1 | app 侧 run("tab.new") 对 argv 中 undefined 词的最终序列化（B1 的最后一跳） | 本分析不得运行 herdr app 或沙箱 | B1 的置信度停在「组合层已验证」：argv 里确是 undefined，terminal 最终收到什么词未验 |
| U2 | + 菜单弹窗能否跨 space 切换存活（B4 的触发前提） | 同上；作者代码注释与增补二十七②的修复把该前提当作真实，但本分析未见其被单独实测的记录 | B4 的严重性以该前提成立为条件；前提不成立则 B4 收缩为「入口不对称的潜在缺口」 |
| U3 | Windows 目标机上的迁移门行为（targetGate 的 sh 探针在 PowerShell 包装下的真实失败形） | 无 Windows 环境；C9 已把 Windows 划出范围 | C9 的判定只覆盖启动面；迁移面的「诚实拒绝」是推断 |
| U4 | 真 codex 的复制恢复回合（README.md:7 自述 pending；rig 只有桩） | 任务禁令禁止运行 app/沙箱；真机轮在项目自己的待办里 | FR6 的 codex 恢复段系统范围以 rig+探针为界 |
| U5 | 双跳通道的吞吐（ADR 12 的开放项） | 需要真双机与真实工作区 | 「项目级而非 monorepo」的量级断言只能引 RECIPE 与 ADR |
| U6 | --resume 对 claude 各 tail 态的容忍面（ADR 12 开放项）；ADR 3 原选择的失效可见性 | 需要真 claude 多形态实验 | 5.4 节首行「失效可见性：未评估」因此留在表里 |
| U7 | herdr exec 的输出上限与超时语义（readB64 大单文件；rig 垫片自设 64MB） | 未读 herdr-app 源码（不在本仓库，宿主 820KB API 声明只按 DESIGN.md §11 引用行号核对） | R9 停留为读代码级假设；超大单文件的复制失败形是推断 |
| U8 | ~/.cc-switch 真库、仓库根的 .env.solidforge 与 .llm-provider.opendesign-deepseek.json 内容 | 任务禁令（真库含用户身份与密钥；env 文件含 token）；两者存在性已确认且已确认被 git 忽略 | 涉及真实数据的判断（库行数、token 面）全部依赖文档与 rig 夹具 |
| U9 | macOS 专属分支的本次运行验证（stat -f %Lp、shasum、base64 -D、bsdtar 的 AppleDouble 面） | 本机是 Linux；rig 在 Linux 跑 | FR9/FR6 的 macOS 结论依据是 REVIEW 真机轮记录（Pass 44、增补二）而非本次运行 |
| U10 | sweepAppleDouble 整函数的端到端行为（B8 的 catch 吞错后静默不清扫的完整链） | 探针三只验证了 migrate.js:382 的原 exec 行 | B8 的置信度按「exec 行已验证、函数后果读代码」计高，但端到端漂移污染未跑 |
| U11 | gpui-kit 渲染原语的实现（div/flex/hover 一族） | 不在被分析仓库内；按用法与项目文档理解 | 涉及渲染的结论（FR8/FR10 的呈现行为）只到「代码写出了什么」为止 |

## 附录 实测探针（2026-12-04）

第 8 节里运行验证一栏写着探针一、二、三的发现，各有一个脚本。做法：把仓库 HEAD（0bf00f0）的 `provider-menu/mods/provider-menu/migrate.js`、`providers.js` 和 rig 的宿主垫片 `scripts/rig/node_modules/herdr/` 拷进一个空目录，放入下面的脚本，在该目录里运行 `node <脚本名>`。垫片的 `exec` 用真实 shell 运行，HOME 指向垫片目录上两级的伪造机器 home（`homeA` 等），与 `scripts/rig/test.mjs` 是同一种调用方式。脚本原样收录。探针一与探针二的 `ROOT` 写死了当时的临时目录，探针一的 claude 对照组还写死了按它算出的项目目录名（`-tmp-mit-ad-followup-pm-analysis-wsProbe`），换地方运行先把这两处改掉（两个脚本会先清掉 `ROOT` 下自己的子目录）。输出是 2026-12-04 重跑一次的实际输出。


### 探针一：恢复段拿到的会话 id（B1）

按 main.js:762 的写法组合 codex 的恢复参数：会话由 `findCodexSession` 找到，形状就是暂存时带走的 `{rel}`；对照组是 claude 的会话（带 `uuid`）。

```js
// Probe 1 — reproduce the resume-argv composition exactly as
// provider-menu/mods/provider-menu/main.js:762 builds it, for a codex session
// found by findCodexSession (the shape the staged move carries).
import { exec, HOMES } from "herdr";
import fs from "node:fs";
import { findCodexSession, findClaudeSession, resumeArgs } from "./migrate.js";

const ROOT = "/tmp/mit-ad-followup/pm-analysis";
const WS = ROOT + "/wsProbe";
const A = HOMES.A;
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });
fs.writeFileSync(WS + "/f.txt", "x");

// a codex rollout whose first line carries session_id cx1, cwd == WS
fs.mkdirSync(A + "/.codex/sessions/2026/11/24", { recursive: true });
const meta = JSON.stringify({ timestamp: "t", type: "session_meta", payload: { session_id: "cx1", cwd: WS, runtime_workspace_roots: [WS] } });
fs.writeFileSync(A + "/.codex/sessions/2026/11/24/rollout-probe.jsonl", meta + "\n{}\n");

const codexSession = await findCodexSession("A", WS);
console.log("findCodexSession ->", JSON.stringify(codexSession));
const prompt = "continue";
const codexResume = resumeArgs("codex", codexSession.uuid ?? codexSession.id, prompt);
console.log("codex resume argv (main.js:762 composition) ->", JSON.stringify(codexResume));

// contrast: claude session carries uuid
fs.mkdirSync(A + "/.claude/projects/" + "-tmp-mit-ad-followup-pm-analysis-wsProbe", { recursive: true });
fs.writeFileSync(A + "/.claude/projects/-tmp-mit-ad-followup-pm-analysis-wsProbe/uu1.jsonl", "{}\n");
const claudeSession = await findClaudeSession("A", WS);
console.log("findClaudeSession ->", JSON.stringify(claudeSession));
console.log("claude resume argv ->", JSON.stringify(resumeArgs("claude", claudeSession.uuid ?? claudeSession.id, prompt)));
```

输出：

```text
findCodexSession -> {"rel":"./2026/11/24/rollout-probe.jsonl"}
codex resume argv (main.js:762 composition) -> ["resume",null,"continue"]
findClaudeSession -> {"uuid":"uu1","dir":"/tmp/mit-ad-followup/pm-analysis/homeA/.claude/projects/-tmp-mit-ad-followup-pm-analysis-wsProbe","side":false}
claude resume argv -> ["--resume","uu1","continue"]
```


### 探针二：长路径的清单哈希与以连字符开头的文件名（B2、B3）

在伪造机器 A 上直接调用 `buildManifest`：先是一个 200 个文件、相对路径各约 880 字节的工作区，再是一个根下有 `-weird.txt` 的工作区。

```js
// Probe 2 — buildManifest's hashRels batches by COUNT (200 paths) and embeds
// the quoted paths INSIDE the one sh -c script string; the kernel caps each
// argv string at MAX_ARG_STRLEN (131072 on 4KB pages). Long-path workspaces
// should make the batch string overflow and the hash fail.
// Probe 3 — a root file whose name starts with "-" makes sha256sum parse the
// path as an option (no "--" before the batch).
import { exec, HOMES } from "herdr";
import fs from "node:fs";
import path from "node:path";
import { buildManifest } from "./migrate.js";

const ROOT = "/tmp/mit-ad-followup/pm-analysis";
const WS = ROOT + "/wsLong";
fs.rmSync(WS, { recursive: true, force: true });

// 200 files, each path ~880 bytes: 4 nested dirs of 200 bytes + a 60-byte name.
const seg = "d".repeat(200);
let deep = WS;
for (let i = 0; i < 4; i++) deep = path.join(deep, seg + i);
fs.mkdirSync(deep, { recursive: true });
const rels = [];
for (let i = 0; i < 200; i++) {
  const name = "f".repeat(60) + i;
  fs.writeFileSync(path.join(deep, name), "x" + i);
  rels.push(path.relative(WS, path.join(deep, name)));
}
const batch = rels.slice(0, 200).map(w => "'" + w + "'").join(" ");
console.log("200-path batch string bytes:", Buffer.byteLength(batch), "(MAX_ARG_STRLEN = 131072)");
try {
  const m = await buildManifest("A", WS);
  console.log("buildManifest OK, count =", m.count);
} catch (e) {
  console.log("buildManifest THREW:", String(e?.message ?? e).slice(0, 200));
}

// Probe 3: a file named "-weird.txt" at the root.
const WS3 = ROOT + "/wsDash";
fs.rmSync(WS3, { recursive: true, force: true });
fs.mkdirSync(WS3, { recursive: true });
fs.writeFileSync(WS3 + "/-weird.txt", "x");
try {
  const m = await buildManifest("A", WS3);
  console.log("dash-file manifest OK, count =", m.count, "entries:", Object.keys(m.files));
} catch (e) {
  console.log("dash-file buildManifest THREW:", String(e?.message ?? e).slice(0, 200));
}
```

输出：

```text
200-path batch string bytes: 174689 (MAX_ARG_STRLEN = 131072)
buildManifest THREW: could not hash the workspace (exit 1)
dash-file buildManifest THREW: could not hash the workspace (error: unexpected argument '-e' found

  tip: to pass '-e' as a value, use '-- -e'

Usage: sha256sum [OPTIONS] [FILE]...

For more information, try '--help'.
)
```


### 探针三：根路径含竖线时的 sed 表达式（B8）

按 migrate.js:382 的原样运行那一行 `exec`，根目录名里带一个竖线。

```js
// Probe — sweepAppleDouble builds `sed "s|^$1/||"` from the root path
// (migrate.js:382). A root containing a sed metachar breaks the pattern.
import { exec, HOMES } from "herdr";
import fs from "node:fs";
const A = HOMES.A;
const WS = A + "/ws|pipe";
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS + "/d", { recursive: true });
fs.writeFileSync(WS + "/d/f0", "x");
fs.writeFileSync(WS + "/d/._f0", "junk"); // an AppleDouble dropping
const r = await exec("sh", ["-c", 'find "$1" -name "._*" -type f | sed "s|^$1/||"', "sh", WS]);
console.log("code:", r.code);
console.log("stdout:", JSON.stringify(r.stdout));
console.log("stderr:", JSON.stringify(r.stderr.slice(0, 200)));
fs.rmSync(WS, { recursive: true, force: true });
```

输出：

```text
code: 1
stdout: ""
stderr: "sed: -e expression #1, char 52: unknown option to `s'\n"
```

## 附录 术语对照表

只列本报告用到的词。

### 公理设计与软件工程术语

| English | 中文 | 说明 |
|---|---|---|
| Axiomatic Design | 公理设计 | 通行写法；并存「公理化设计」 |
| Independence Axiom | 独立公理 | 全国科学技术名词审定委员会公布术语；并存「独立性公理」 |
| Information Axiom | 信息公理 | 通行写法 |
| customer domain / functional domain / physical domain / process domain | 用户域 / 功能域 / 物理域 / 过程域 | 通行写法；用户域并存「顾客域、需求域」 |
| customer attributes（CAs） | 顾客需求 | 通行写法 |
| functional requirements（FRs） | 功能需求 | 已公布术语；并存「功能要求」 |
| constraints（Cs） | 约束 | 通行写法 |
| input constraints、system constraints | 照写英文 | glossary 定为不译（无中文来源；术语在线的「系统约束」是另一个概念） |
| design parameters（DPs） | 设计参数 | 通行写法 |
| process variables（PVs） | 过程变量 | 已公布术语（GB/T 32310—2015） |
| zigzagging | Z 字形分解 | 并存「Z形分解、之字形」，选定 Z 字形 |
| design matrix | 设计矩阵 | 通行写法 |
| uncoupled design | 无耦合（设计） | 并存「非耦合设计」 |
| decoupled design（quasi-coupled） | 准耦合（设计） | 并存「退耦设计」 |
| coupled design / coupling / decoupling | 耦合 / 解耦 | 已公布术语 |
| redundant design | 冗余设计 | 已公布术语（GB/T 39035—2020） |
| information content（I） | 信息量 | 已公布术语 |
| probability of success | 成功概率 | 通行写法 |
| design range / system range | 设计范围 / 系统范围 | 通行写法 |
| reangularity R、semangularity S | 照写英文 | 中文文献不给中文名 |
| tolerance | 容差 | 并存「公差」，选定容差 |
| theorem / corollary | 定理 / 推论 | 已公布术语 |
| cross-cutting concern | 横切关注点 | 已公布术语 |
| single entry point | 单一入口 | 通行写法；并存「单一入口点」 |
| single source of truth | 单一事实来源 | 通行写法 |
| degraded | 降级 | 已公布术语 |
| allowlist / whitelist | 白名单 | 已公布术语；并存「允许列表」 |
| probe | 探针 | 通行写法；指动作时作「探测」 |
| stub | 桩 | 已公布术语 |
| test rig | rig | glossary 定为不译（软件语境无定译）；本报告指被分析项目自带的测试台 |
| risk register | 风险登记册 | 通行写法 |
| architecture decision record（ADR） | 架构决策记录 | 通行写法 |
| as-is analysis | 现状分析 | 通行写法 |
| silent failure | 静默失败 | 通行写法（摘要级来源） |
| acceptance criteria | 验收标准 | 通行写法；并存「验收准则」 |
| severity | 严重性 | 通行写法；并存「严重度」 |
| confidence | 置信度 | 通行写法；并存「可信度」 |
| guard clause | 卫语句 | 通行写法（摘要级来源） |
| ordinal scale | 有序尺度 | GB/T 3358.2—2009；并存「定序尺度、顺序尺度」 |

### 被分析系统的术语

| 中文 | 对应的英文（项目文档里的写法） | 出处 |
|---|---|---|
| 供应商 | provider（provider-menu/RECIPE.md 里写作 card；本报告一律写供应商） | README.md:5；provider-menu/RECIPE.md:16 |
| harness | harness | providers.js:4 |
| 面板 | panel | README.md:35 |
| 借用（跨机借库） | borrow | REVIEW.md Pass 33；main.js:28（BORROW） |
| 无头机 | headless machine | README.md:75 |
| 可再生目录 | regenerables | README.md:70 |
| 门 | gate | provider-menu/RECIPE.md:19（the gate） |
| 标记（血统标记） | marker（.herdr-migrated） | migrate.js:28 |
| 暂存 | stage | provider-menu/RECIPE.md:18（STAGE ›） |
| 暂存卡 | the card（README.zh-CN.md 写作卡片） | README.md:68；README.zh-CN.md:68 |
| 回落形态 | fallback（fall back） | README.md:104；README.zh-CN.md:104 |
| 停车位（目标位语义） | parking spot | README.md:73（a target is a parking spot, by design） |
| 挡键 | drops | DESIGN.md §4.1（drops 挡键）；providers.js:250（TOP_DROPS） |
| 目录合成（合成器） | catalog synthesis | docs/arch-codex-catalog-synthesis.md positioning |
| live 配置 | live config | provider-menu/RECIPE.md:53（live config.toml） |
| 双跳 | A→GUI→B 两跳 | DESIGN.md ADR 12（「herdr 拓扑 A→GUI→B 双跳」） |
| 降级合成 | degraded | providers.js:12-14（degradedNote） |
| 单飞 | single-flight | provider-menu/RECIPE.md:31（process-wide single-flight） |
| 开合键 | toggle key（alt-p / cmd-shift-b） | README.md:40 |

### 本报告的合称与自定义说法

| 说法 | 含义 |
|---|---|
| argv 通道 | herdr 给 mod 的唯一启动通道（tab.new 的 argv）：承载启动命令、settings JSON、base64 块与文本块的同一运输面，受 C5 上限约束 |
| 指针机 | live config.toml 留有 cc-switch 的 model_catalog_json 指针的机器（照 arch-codex-catalog-synthesis.md 的用法） |
| 合成支 | FR1 在指针机情形下的 DP3.2 四步交付链（探针→条目→预植→穿线） |
| 恢复段 | 迁移五段链的最后一跳：在目标机以选定供应商身份带 resume 旗标启动（main.js:762） |
| 同意缺口 | B4/B5 的合称：跨机同意检查只在面板入口存在的状态 |
