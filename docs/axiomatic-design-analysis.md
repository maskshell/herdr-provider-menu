# herdr-provider-menu 的公理设计分析

| 项 | 内容 |
|---|---|
| 对象与版本 | herdr-provider-menu，master `bca5b46`（2026-12-10） |
| 分析层级 | 整个系统：provider-menu 与 agent-menu 两包、六个 mod、安装脚本 |
| 模式 | 现状分析（as-is analysis） |
| 日期 | 2026-12-10 |
| 口径声明 | 本报告只负责过程轴：证据是否充分、推理是否自洽、引用是否准确。设计取舍是否正确由维护者判断。 |

前一版分析（对象 `0bf00f0`，2026-12-04）保全于 `docs/axiomatic-design-analysis-20261204-0bf00f0.md`；本报告在其框架上更新：沿用仍成立的顶层 FR 编号与矩阵骨架，新增 magpie gateway 源、供给链、手风琴与通道统一的分解与矩阵，对旧 16 条发现逐条重验现状，并把 2026-12-04 之后的决策（ADR 14–22）纳入复核。

## 0 范围、模式与证据基础

边界：本仓库两个包的全部 mod 代码、共享的 providers.js/migrate.js、安装脚本与其交付的布局/键位产物。herdr-app 宿主、cc-switch、magpie server、claude/codex CLI 是外部系统，只作为接口对面分析；宿主实现（gpui-kit 渲染原语、exec 通道实现）不在仓库内，相关结论只到接口语义为止。

| 证据类别 | 来源 | 读了什么 | 缺口 |
|---|---|---|---|
| 用户面文档 | README.md、README.zh-CN.md、两份 RECIPE.md | 全文（2026-12-10 按 STE100 重写并逐项对代码核对） | 无 |
| 设计与决策记录 | DESIGN.md（ADR 1–22）、docs/arch-magpie-source.md、arch-carry-path-audit.md、arch-sheet-compat.md、arch-codex-catalog-synthesis.md | §1–§12 全部；五份 arch 设计的裁决节 | ADR 1–10 沿旧报告引用 |
| 接口契约 | api/（herdr.d.ts、gpui-kit.d.ts 为宿主生成物）、magpie 本地仓（~/dev/ws-ai/magpie） | mod API 语义沿 DESIGN.md §11 行号；magpie 侧沿 ADR 16/18 的核对记录 | 本轮未重新取宿主源码 |
| 代码 | providers.js（2172 行，双包字节相同）、provider-menu main.js（1838 行）、migrate.js（678 行）、agent-menu main.js（279 行）、p1-install.sh（680 行） | 关键缝逐行（两路只读取证子代理 + 主代理复核）；其余按上一版骨架抽查 | agent-menu my-tabs/provider-menu-tabs 分叉源码未逐行 |
| 评审与验证日志 | REVIEW.md（Pass 1–89） | 摘要级（各轮结论与 rig 条数）；旧报告的探针（probe）记录 | 未逐条重读 |
| 版本历史 | git log（v0.5.0→v0.7.2 两次 squash 重写史） | 轮次级；事故与返工以 REVIEW/ADR 条目为准 | squash 前的逐提交史已重写，仅按轮追 |
| 实测 | design_matrix.py --selftest；七个矩阵分类；旧发现现状逐条 grep 复核（B1/B2/B3/B8 修复、B6/B7/旧B12 现状、Esc 一层后退、resume 穿线） | 本次运行 | 本轮未起沙盒、未跑 rig（改动为文档与脚本只读） |

## 1 用户域到顶层功能需求

### 1.1 顾客需求（CAs）

| CA | 用户原话或出处 | 归入 |
|---|---|---|
| CA1 | 「一个终端一个身份、并行互不影响、全局配置不动」（README.md:9） | FR1、FR2 |
| CA2 | 「能列出任意机器（含无头机）的供应商并按之启动」（README.md:85） | FR4 |
| CA3 | 「凭据经交接文件送达 CLI，绝不走命令行」（README.md:115） | FR5 |
| CA4 | 「跨机 MCP 与 hooks 携带可控、默认不带走机器本地之物」（README.md:47–48；ADR 14 用户裁定） | FR3、FR5 |
| CA5 | 「会话连同工作区复制到远程机器继续」（README.md:7） | FR6 |
| CA6 | 「不能交付时诚实说明、不静默换身份」（README.md:113；DESIGN.md §4.5） | FR7、FR8 |
| CA7 | 「一条命令安装、幂等、不破坏我的布局」（README.md:28–35、95） | FR9 |
| CA8 | 「面板停靠、可收起可复原」（README.md:44） | FR10 |
| CA9 | 「连接 magpie gateway，以网关自己的目录启动」（README.md:108；ADR 16 用户裁定） | FR11 |
| CA10 | 「未接入的机器从同一次点击接入，先征得同意」（README.md:108；ADR 16 P4→P1→P3→P2） | FR12 |
| CA11 | 「harness 区块单开手风琴：同时只有一份供应商列表」（2026-12-10 用户裁定，会话记录；ADR 22） | FR10 |
| CA12 | 「mod 不配置网络；绝不自行添加参数」（README.md:22、114） | C2、C3（范围限定） |
| CA13 | 「不改 herdr-app 核心，mod 只用公开 API」（仓库 AGENTS.md；DESIGN.md §1） | C1（input constraints） |
| CA14 | 「Windows 暂不支持作为 GUI 机或启动目标」（README.md:112） | C9 |
| CA15 | 「已连接多个 gateway 时 agent 菜单按 gateway 分节」（README.md:108；ADR 16） | FR11（呈现段，落 FR8/DP5） |
| CA16 | 「网关读取的管理面（admin key）与启动面（launch key）分职，绝不用 admin 发 agent」（ADR 16 密钥纪律；README.md:108） | FR11（范围限定，见 C12 说明）；执行面归 FR7 拒绝与 FR5 通道 |

### 1.2 顶层功能需求

| FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR1 | 以选定供应商的身份在一次启动里运行指定 harness（Claude Code 或 Codex）的被跟踪终端；目标机 live 配置留有另一家目录指针时（codex）启动仍能建成；gateway 卡启动以 gateway 自己的模型目录钉模型、按声明窗口与回复上限压缩 | 双 harness；非 Windows；env 形 API 供应商与 gateway 卡；目录合成限 codex responses 路由且钉死模型 | providers.js:2166、1841；README.md:9；ADR 13/16 |
| FR2 | 该次启动只带选定供应商的身份设置，目标机 live 配置里其他身份的残留不进入该会话 | live 可读时挡/中和；不可读时按类提示继续（claude 侧上游同款） | providers.js:288–305、749–810 |
| FR3 | 用户显式记录的每机启动修饰（args、rc profile、MCP 携带、hooks 携带开关）按记录作用于启动，记录跨重启保留 | 每机一条记录；rc/mcp/hooks 默认关；mod 自身不添参数（C3） | providers.js EXTRA/RC/MCP/MCPONLY/HOOKS；main.js argsRow/rcRow/mcpRow/hooksRow |
| FR4 | 面板与菜单能列出任意机器（含无头机）的 cc-switch 供应商卡并按之启动；来源机器可见；读失败按类提示、不静默空列表 | 该机装有 sqlite3（-json 需 ≥3.33） | providers.js:153–167、1048–1065 |
| FR5 | 跨机启动把凭据与（按记录开启时的）来源机 MCP 集送达目标机：凭据走 RAM 交接（0600、读后即删）或按用户临时文件（0600、用后即删），绝不进命令行与被记录命令；机器两通道皆无时诚实拒绝；跨机默认剥离卡自带 hooks，开关打开才照带 | src≠dst；同机从不携带；内联 argv 回退（fallback）已移除（ADR 20） | providers.js:154–201、407–409、428；ADR 14/19/20 |
| FR6 | 把聚焦会话连同工作区作为快照复制到另一台机器目录（首迁全量、再迁增量含删除），目标机以选定供应商身份恢复；可取消、两端清扫临时产物 | 项目级工作区（含 .env 与凭据）；两端 Unix；首迁空目录/再迁含血统标记 | migrate.js 全文；main.js:1103–1173；ADR 12 |
| FR7 | 身份不能交付、目标不合法或平台不能承载时可见拒绝并说明原因；不静默换身份、不落 cc-switch 全局切换 | 全部启动入口与迁移门；两处呈现面与全部弹窗 | providers.js:436–475、1000–1013、1841–1745；migrate.js:191–210；main.js:431–443 |
| FR8 | 每次读取、启动与迁移的结果对用户可见：读失败按类出路句、失败/拒绝/降级（degraded）各有说明、迁移有进度/取消/结果句 | 面板与 + 菜单两处常驻面加弹窗面 | main.js 提示区；agent-menu/main.js:144–159 |
| FR9 | 一个脚本把两包六个 mod 装入 herdr home、按机器形态装对应 tab 栏分叉、停靠面板、一次性生成用户命名布局克隆、绑定开合键；重跑幂等、不覆盖既有绑定、不碰出厂布局与读不了的 keys.json、出厂漂移点名 | GUI 机（Linux/macOS）；0.1.18/0.1.20 双出厂形态 | scripts/p1-install.sh 全文；ADR 15/17 |
| FR10 | 面板可收起可复原，开合状态跨重启保留；harness 区块单开手风琴：恰一个区块展开、跨重启与跨源保留、暂存迁移自动开对应区块 | 停靠的个人布局；无 toggle 面不画 ✕（防呆） | main.js:597–620、22–24、242–243、1001；ADR 22 |
| FR11 | 面板与菜单能从已连接的 magpie gateway 读取供应商与路由组作为启动卡，并按 gateway 自己的模型目录启动（pin、/model 清单、声明上下文窗口与回复上限）；读失败按四态点名；来源选择按机器记录、记录即视图 | 已连接 profile（endpoint+两 key）；Management API 可达；admin `any` key 读取、launch key 启动 | providers.js:1430–1562、1616–1631、1694–1880；ADR 16/18 |
| FR12 | 未接入 gateway 的机器可经同意面接入（官方安装器+join，或本次直连），接入终端先 y/N、收尾即启动 agent；选择按机器×gateway 记忆、可清除；重复 join 读作成功 | magpie client 官方安装器；两端 Unix；加入命令 `magpie provider add remote-magpie … id=<pool>` | providers.js:1909–2023；main.js:1528–1612；ADR 16 |

措辞自检：十二条均通过替换实现检验——把「RAM 交接」「目录合成」「手风琴」换为任何等效机制，陈述仍然成立；「gateway」「harness」是被分析系统的命名（功能角色），不是实现模块名。FR11 含读取与目录为准启动两件事，但二者由同一缝（source seam）交付且不可独立成立（没有目录就没有目录为准的启动），按推论（corollary）2 并为一条；其内部分解见 2.11。

### 1.3 约束

| C | 陈述 | 类别 | 来源 |
|---|---|---|---|
| C1 | 不改 herdr-app 核心，mod 只用公开 mod API（exec/readTextFile/writeTextFile/run/shared 等） | input constraints | 仓库 AGENTS.md「Before you grow the app's core」 |
| C2 | cc-switch 是配置唯一真身，mod 只读其数据库 | input constraints | DESIGN.md §3；README.md:22 |
| C3 | mod 自身绝不添加行为性参数；参数进入启动的唯一途径是被记录的 args 行（迁移恢复 argv 例外见 B7） | input constraints | README.md:114；DESIGN.md §4.1 |
| C4 | 启动通道只有 tab.new 的 argv、无 env 通道；argv 持久化进 terminals.json 无自动清理 | system constraints | 宿主行为；REVIEW Pass 4/7 |
| C5 | exec argv 受内核限制：单串 MAX_ARG_STRLEN 131072 字节（4KB 页实测） | system constraints | 内核；旧报告探针二 |
| C6 | 外部 CLI 读取语义既定：claude --settings 逐键合并空串当未设；codex -c 逐键覆盖不删键、model_catalog_json 单次无锁读取缺失即硬错误 | system constraints | 上游源码对照（DESIGN.md §4.6） |
| C7 | writeTextFile 仅本机可用，远端写借 exec | system constraints | herdr.d.ts（DESIGN.md §11） |
| C8 | 机器间无直连无 ssh，全部跨机流量经 A→GUI→B 双跳 exec | system constraints | DESIGN.md §6 |
| C9 | Windows 目标不在 v1 范围（启动命令依赖 env、bash 与 /dev/shm） | input constraints | README.md:112 |
| C10 | 应用 Overlay Esc 绑定先于 mod 键处理器，「必须二选一」模态 mod 层做不到 | system constraints | ADR 12 实测；上游 ask 在册 |
| C11 | 两包 providers.js 保持字节一致 | input constraints | rig 首条断言；两份 RECIPE「kept byte-identical」 |
| C12 | magpie Management API 的列表形状（providers/routing-groups/limit/models）与 admin=any 语义由 server 版本决定，mod 只验证不断言永远兼容 | system constraints | providers.js:1515（unwrapList 双形兼容）；ADR 16/18 核对记录 |

## 2 Z 字形分解

沿用旧报告骨架的支（2.1–2.10）此处只记现状增改；新增支（2.11、2.12）全文写出。子 FR 编号沿用旧报告（保持可对照），新增支从 FR11.1 起。

### 2.1 FR1 支（DP3 启动分派与 argv 构造）

**DP3**：providers.js 的分派与各 harness launch（`launchArgv`:2166 → `claudeHarness.launch`:400 / `codexHarness.launch`:924）；gateway 卡走 `launchPool`:1841（见 2.11 落点）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR1.1 | argv 按供应商策略与模式建成、经 tab.new 打开 | 双 harness、env 形供应商 | providers.js:2166–2170 |
| FR1.2 | codex 指针机上 responses 路由且钉死模型的供应商仍能启动 | 指针机限 codex | providers.js:924–934 |

合成支（DP3.2 目录合成器）沿用旧报告 2.2 的四步分解（FR1.2_probe / FR1.3a_entry / FR1.3b_plant / FR1.4_thread），代码未变（ADR 13 退出条件未触发），锚点同旧报告：providers.js:539–570、603–637、669–725、789–794、864–884。覆盖核对同旧报告：探针、条目、预植、穿线四段合成父 FR1.2 的设计范围（design range）。

### 2.2 FR2 支（DP2 残留中和与合并）

沿用旧报告 2.3：FR2.1_claude（launchSettings 白名单（allowlist）挡键+modelPicker）与 FR2.2_codex（codexOverrides 重建/中和/拒绝，current 同机 plain 豁免）。锚点 providers.js:288–305、749–810、846–858。本轮无结构变化；ADR 21 F3 加入 endpoint 裸 host http 警告（connect 面，不涉本支）。覆盖核对同旧报告。

### 2.3 FR3 支（DP9 持久状态键族）

沿用旧报告 2.4，键族更新：EXTRA/RC/MCP/MCPONLY/HOOKS 之外，视图选择 SOURCE、开区块 `provider-menu.sections.open`（FR10 落点）、池 profile POOLS、供给记忆 MAGPIE_OK/MAGPIE_AUTO 亦驻 shared()（providers.js:1893–1898；main.js:22–29）。FR3 的子 FR 划分不变（记录存取/启动应用/编辑面），后两者是跨支落点（DP3、DP6）。覆盖核对同旧报告。

### 2.4 FR4 支（DP1 机器感知读路径）

沿用旧报告 2.5：FR4.1（按激活 space 机器查询）、FR4.2（按 harness 分类，不可重建带原因）、FR4.3（读失败按类报）。锚点 providers.js:153–167、218–227、436–475、1048–1065；agent-menu/main.js:66–110。本轮新增：读路径上游加了 source seam（2.11 的 DP11），cc-switch 分支经 `readCards`:1461 逐字包装，读行为零变化。覆盖核对同旧报告。

### 2.5 FR5 支（DP4 凭据与携带通道）

**DP4**：plantVia/plantSecret/handoffScript/handoffSourced 通道族（providers.js:154–201）+ hooks 咽喉（claudeHarness.launch:407–409）+ MCP 投影（readMcps/投影于 launch settings）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR5.1 | RAM 通道（/dev/shm）：0600 文件读后即删，MCP 同走赋值表形（$PMS/$PMM，缺变量卫语句（guard clause）拒绝） | 有 /dev/shm 的机器 | providers.js:154–167、177–201 |
| FR5.2 | 无 RAM 通道：按用户临时目录 0600 临时文件（macOS TMPDIR per-user 0700），用后即删；两通道皆无时诚实拒绝（NO_CHANNEL） | macOS 等；ADR 19/20 | providers.js:168–176、142 |
| FR5.3 | MCP 按启用子集投影、跨机携带同名胜出、only-mine 严格清空 | ADR 11 实测语义 | providers.js:414–428、975–996 |
| FR5.4 | 跨机默认剥离卡自带 hooks；开关打开照带；同机不剥 | ADR 14 用户裁定 | providers.js:407–409 |

覆盖核对：FR5.1–FR5.3 接住「送达且不进命令行/记录」，FR5.4 接住 CA4 的剥离语义；通道统一后旧报告 FR5.2（随 argv 传递）退役。通道探测（handoffAvailable:122–132）与建件（plantSecret:168）之间的空档是结果不稳定条件，记 5.1/R11，不设子 FR。

### 2.6 FR6 支（DP7 迁移引擎）

沿用旧报告 2.7 五步分解（find/gate/xfer/place/cancel），本轮增改：B1 修复（findCodexSession 返回 {uuid,dir,side}，migrate.js:62–75）、B2/B3 修复（分块按字节预算 migrate.js:283–311；哈希命令前置 `--`:124–126）、B8 修复（AppleDouble 前缀切除改参数展开 migrate.js:391–412）、ADR 21 F4（tar/pack/writeB64 全 `umask 077`）、F5（mktemp 路径 shellQuote）。锚点与覆盖核对同旧报告，取消旗标唯一写点与运行前重验不变（main.js:1123–1165）。

### 2.7 FR7（横切，不并成单一 DP）

守护检查散布于各入口，按 software-mapping §3.4 第 3 行的记法，每个有检查的入口列上记 X，不把散落的检查并成一个 DP。本轮入口清单更新：平台门现为双层（面板预门 main.js:431–435、:511 + 两分派器 providers.js:2167、:1842）；供应商级拒绝在两分派器内（providers.js:752–799、855–871、1079–1080）；分类拒绝在 DP1（readProviders:436–475）；迁移门双查（main.js:1073–1086 pickTarget、:1127–1128 runCopy 权威重验）；跨机同意弹窗在面板 launch()（main.js:436–443）；gateway 卡拒绝在 DP12（poolLaunchEndpoint 死端点三句式 :1734–1745、provisionState blocked :1909–1934）。入口核对见 4.2。

### 2.8 FR8 支（DP5 面板与菜单呈现）

沿用旧报告 2.9（面板/菜单/弹窗三呈现面），锚点更新：面板读失败提示 hint():551–556（映射正则 :552–553）、launchNote/notice 渲染区 :1826–1831（写点散布 :370–544 等）；agent-menu 读失败映射 :190–196（同一正则 :191–192 又写一份）、launchNote 写点 :45/:124/:144/:217/:251；弹窗八态（2.10 的 DP6 清单）。本轮新增：gateway 四态句经 poolError 逐字进面板提示（providers.js:1562）；agent-menu 按 gateway 分节的节头与 unavailable 行（agent-menu/main.js:87–102）。结果种类无单一事实来源（single source of truth，R10 沿用）——读失败正则即一例：面板 :552–553 与 agent-menu :191–192 各写一份。

### 2.9 FR9 支（DP8 安装器，过程侧 {DP}=[B]{PV}）

本轮安装器重写（ADR 15/17），子 DP 更新：DP8.1_mods（三 mod + 双代分叉 my-tabs/provider-menu-tabs 落位，place:none 惰性）、DP8.2_layout（传感器裁决出厂形态 :261–276、sheet 分叉原位 :281–297、tabs 分叉+pill :298–314、walk 按块映射 :382–394、stamp_boundary :150–160、margin 隐藏 :467–484、一次性克隆+出身 :315–323、出厂漂移点名 :325–356）、DP8.3_keys（keys.json 只增、读不了原样保留并点名 :499–552、写后校验 :629–639）、DP8.4_select（仅坐于出厂 main 时切换）、DP8.5_check（键检查报告）。过程侧矩阵见 3.6。

### 2.10 FR10 支（DP10 停靠开关）

沿用旧报告 2.11（hidden 标志、pill/栏钮复原、跨重启保留），锚点更新：hasToggle 认双代栏（RECIPE.md Built from）；本轮新增手风琴语义并入 FR10.1：OPEN 单键（main.js:22–24）、单开逻辑（:606–609，开者不关）、暂存迁移对齐（:1001）、跨源延续（OPEN 与源无关）。foldRow 退役。

### 2.11 FR11 支（DP11 source seam + DP12 pool 启动）

**DP11**：sourceDetect:1430 / activeSource:1445（记录即视图，fallback 链只管无记录）/ readCards:1461（cc-switch 逐字包装、magpie→poolCards）/ poolCards:1476（两 Management API 读、统一卡形、面板机执行）。
**DP12**：poolLaunchEndpoint:1708（loopback ping :1694 → launch key 命名空间核 :1715–1720 → join ledger :1660–1688（ANSI 剥离+整词匹配）→ 直连 :1734–1745）、gatewayModels:1616（claude-cli/herdr UA；ids/windows/outputs/names）、launchPool:1841（claude 腿 env 阀 :1868–1876、settings.model 钉 :1876、src=机器 :1880）、poolCodexArgv:1761（-c 覆盖+MAGPIE_API_KEY 交接）。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR11.1 | 机器的视图源按记录选择；记录即视图（无记录才回退可用性链） | 每机一条记录 | providers.js:1430–1458 |
| FR11.2 | 已连接 gateway 的 providers 与 routing-groups 读成统一卡形（一 provider 一卡、一组一卡） | admin any key；两读皆 200 | providers.js:1461–1514 |
| FR11.3 | 读失败按四态点名：不可达（带边界句）/ key 不被接受 / sharing key / Allowed addresses | Management API 语义 | providers.js:1539–1562 |
| FR11.4 | gateway 卡的启动端点按目标机二象解析：本机 loopback 已 join 本池=loopback 启动；否则直连断言端点（loopback 服务他池时直连并点名两池 id） | 双形态并存（ADR 16 D4） | providers.js:1660–1745 |
| FR11.5 | 启动以目标腿实际应答的目录为准：claude 钉 settings.model + env 阀（声明窗口/回复上限，缺省 1m）；codex 走 -c 覆盖 + 目录指针 + MAGPIE_API_KEY | 目录读以 claude-cli/herdr UA 出示 | providers.js:1616–1631、1761–1775、1841–1880 |

覆盖核对：FR11.1–FR11.3 接住「读得到、读得对、读不了说实话」；FR11.4–FR11.5 接住「按 gateway 目录启动」；凭据通道不在本支（跨支落点 DP4，见 3.2 的落点注）。CA15 的分节呈现落 DP5（agent-menu:87–102），不设子 FR。

### 2.12 FR12 支（DP13 供给链）

**DP13**：provisionState:1909（P4→P1→P3→P2 分类 none/join/install/blocked）、provisionChoice/rememberProvision/autoProvision:1939–1960（机器×池记忆、总开关缺省开）、poolProvisionArgv:1961–2023（join key 晚读 :1966、launch 腿形状门 :1980–1984、trap 先行扫两交接件 :1985–1997、join 命令 :2003、"already added" 措辞臂 :2007–2014、y/N 门 :2021–2023）；同意弹窗与直连闭包在面板 main.js:1528–1612。

| 子 FR | 陈述 | 设计范围 | 证据锚点 |
|---|---|---|---|
| FR12.1 | 点击池卡时按四态分类供给动作（无需/仅 join/需安装/blocked） | 双象端点已解析（DP12 落点） | providers.js:1909–1938 |
| FR12.2 | install-vs-direct 弹窗征得同意；选择按机器×池记忆、卡片芯片可清除；总开关缺省开 | 无记忆=弹窗 | main.js:1528–1612；providers.js:1939–1960 |
| FR12.3 | 接入终端运行官方安装器+join：先打印确切命令、y/N 后执行；key 晚读、trap 全失败路径扫两交接件；收尾即启动 agent | 官方 install.sh；POSIX sh | providers.js:1961–2023 |
| FR12.4 | 重复 join：magpie 答 "already added"（key 匹配）读作成功，终端同样收尾启动 | 措辞臂 keyed on magpie 原文 | providers.js:2007–2014 |

覆盖核对：FR12.1 接「何时弹」、FR12.2 接「同意与记忆」、FR12.3 接「装与接」、FR12.4 接「幂等」；blocked 态的呈现（面板指针句）落 DP5。

## 3 设计矩阵

七个子矩阵（M1–M7）全部经 scripts/design_matrix.py 分类（--selftest 通过为过程前提，不记）。脚本输出按节摘录判定行与排序；完整网格与输出见运行现场（本次全部复跑）。

### 3.1 顶层矩阵（{FRs}=[A]{DPs}，12 FR × 13 DP）

输入：

```text
# FR\DP DP1_read DP2_neutral DP3_argv DP4_channel DP5_ui DP6_dialog DP7_move DP8_install DP9_state DP10_toggle DP11_source DP12_pool DP13_prov
FR1_launch X . X . . . . . . . . x .
FR2_isolate . X . . . . . . . . . . .
FR3_records . . x . . x . . X . . . .
FR4_read X . . . . . . . . . . . .
FR5_carry . . x X . . . . . . . . .
FR6_move . . x . x x X . x . . . .
FR7_guard X . X . . X X . . . . . X
FR8_report x x x . X x x . x . x x x
FR9_install . . . . . . . X . . . . .
FR10_toggle . . . . . . . x X . . . .
FR11_gateway . . . . . . . . . . X X .
FR12_provision . . . . . . . . x . . x X
```

输出（摘录）：

```text
12 FRs x 13 DPs
Theorem 3: more DPs than FRs (redundant or coupled)
strong entries: （12×13 网格略——对角 12 格 + FR7 行 DP1/DP3/DP6/DP7/DP12 五格）
-> coupled: 13 DPs for 12 FRs and yet FR10_toggle, FR11_gateway still share several DPs: Theorem 3 (redundant or coupled), coupled here
（脚本给出重排：DP2,DP9,DP1,DP3,DP4,DP7,DP5,DP8,DP13,DP6,DP10,DP11,DP12；FR7 与 FR10、FR11 追加在末尾——它们没有自己的单一 DP）
with weak (x) entries counted as coupling -> coupled: 13 DPs for 12 FRs and yet FR1_launch, FR3_records, FR5_carry, FR6_move, FR7_guard, FR8_report, FR11_gateway, FR12_provision still share several DPs
```

| 记号 | 位置 | 含义 | 场景或触发条件 | 证据锚点 |
|---|---|---|---|---|
| X | FR1×DP3 | 强耦合 | 分派器把 env 形供应商改成别的通道形态，FR1 的启动即改变 | providers.js:2166–2170 |
| X | FR2×DP2 | 强耦合 | 中和族改键集，会话隔离范围随之变 | providers.js:288–305 |
| X | FR3×DP9 | 强耦合 | 键族改名/换存储，记录功能失效（fold→sections.open 即实例） | providers.js EXTRA 族；main.js:22–29 |
| X | FR4×DP1 | 强耦合 | 读路径机器感知取消，无头机列表失效 | providers.js:153–167 |
| X | FR5×DP4 | 强耦合 | 通道族撤除且无替代，凭据要么进 argv 要么拒绝 | providers.js:154–201 |
| X | FR6×DP7 | 强耦合 | 迁移引擎撤除，复制功能消失 | migrate.js |
| X | FR7×DP1 | 强耦合 | readProviders 不可重建分类删除，该类卡点击即误启 | providers.js:436–475 |
| X | FR7×DP3 | 强耦合 | 两分派器内平台门/供应商级拒绝删除，Windows 机误启 | providers.js:2167、1842 |
| X | FR7×DP6 | 强耦合 | 同意/供给弹窗删除，跨机凭据无询问落地 | main.js:436–443、1528–1612 |
| X | FR7×DP7 | 强耦合 | 迁移门（pickTarget+runCopy 重验）删除，非法目标被复制 | main.js:1073–1086、1127–1128 |
| X | FR7×DP12 | 强耦合 | poolLaunchEndpoint 死端点拒绝删除，坏端点静默直连 | providers.js:1734–1745 |
| X | FR8×DP5 | 强耦合 | 呈现面删除，一切结果不可见 | main.js 提示区 |
| X | FR9×DP8 | 强耦合 | 安装器删除，交付消失 | p1-install.sh |
| X | FR10×DP10 | 强耦合 | 开合机制删除，面板收起后无路回 | main.js:1166–1188 族 |
| X | FR11×DP11 | 强耦合 | source seam 删除，gateway 视图与记录选择失效 | providers.js:1430–1514 |
| X | FR11×DP12 | 强耦合 | pool 启动路径删除，gateway 卡不可启动 | providers.js:1694–1880 |
| X | FR12×DP13 | 强耦合 | 供给链删除，接入功能消失 | providers.js:1909–2023 |
| x | FR1×DP11 | 条件性耦合 | 仅当视图为 gateway 时：记录源改变读出的卡集，启动对象随之变 | providers.js:2037–2050 |
| x | FR3×DP3 | 弱耦合 | 记录值在启动时应用；键形变了启动侧只需跟着改读法，不必重设计 | providers.js EXTRA 应用点 |
| x | FR3×DP6 | 弱耦合 | args 的编辑面；对话框改版记录语义不变 | main.js argsRow |
| x | FR5×DP3 | 弱耦合 | 携带集穿 argv 构造；argv 形变携带侧调整拼装 | providers.js:414–434 |
| x | FR6×DP3 | 弱耦合 | 恢复启动经 launchArgv；同上 | main.js:1154 |
| x | FR6×DP5 | 弱耦合 | 暂存卡呈现；布局改版迁移流不变 | main.js:1285–1340 |
| x | FR6×DP6 | 弱耦合 | 迁移确认弹窗；对话框改版流程不变 | main.js:1345–1356 |
| x | FR6×DP9 | 弱耦合 | 暂存态驻 shared(MOVE)；存储换位迁移流不变 | main.js:246–259 |
| x | FR8×DP1/DP2/DP3/DP6/DP7/DP9/DP11/DP12/DP13 | 弱耦合（九格） | 反馈的输入是各支的结果种类；各支改了呈现只需补新句（反馈类固有弱耦合） | 各支 throw/返回点与两呈现面 |
| x | FR10×DP8 | 弱耦合 | 键位绑定由安装器写入；安装器改版绑定语义不变 | p1-install.sh:499–552 |
| x | FR12×DP9 | 弱耦合 | 供给记忆键驻 shared 键族；键形变了存取侧跟着改 | providers.js:1893–1898 |
| x | FR12×DP12 | 弱耦合 | 供给分类消费 DP12 的端点探测；探测改版分类跟着调 | providers.js:1909–1934 |

上一层（旧报告顶层矩阵）指向本支 DP 的弱项落点：FR3×DP3/DP6、FR5×DP3、FR6×DP3/DP5/DP6/DP9、FR8×DP1..DP9 各落点不变；新增 FR8×DP11/DP12/DP13 落在 DP11.3、DP12.1、DP13.3；FR12×DP9 落在 DP13.4（其 shared 键形归 DP9 键族）。

### 3.2 gateway 支矩阵（FR11 → DP11/DP12，5×5）

输入：行 FR11.1_view…FR11.5_catalog，列 DP11.1_view、DP11.2_cards、DP11.3_states、DP12.1_endpoint、DP12.2_catalog；X 对角五格，x：FR11.1×DP11.2（仅当记录视图为 gateway）、FR11.3×DP11.2（弱：读形态变分类器跟着调）、FR11.4×DP12.2（弱：命名空间核消费目录读）、FR11.5×DP12.1（弱：目录读走解析端点）。

输出（摘录）：

```text
5 FRs x 5 DPs — strong entries -> uncoupled (R=1.000000 S=1.000000)
with weak counted -> coupled: FR11.4_endpoint, FR11.5_catalog still share several DPs
```

跨支落点：FR11 的凭据通道依赖 DP4（gatewayModels 的 UA、两 key 的 plantSecret——providers.js:1617、1770、1581），在 3.1 的 FR5 行与 FR11 行之间体现为 3.1 无该格、本支不设列（通道是既有机能的复用，落点=DP4 本身）。

### 3.3 供给支矩阵（FR12 → DP13，4×4）

输入：行 FR12.1_state、FR12.2_consent、FR12.3_terminal、FR12.4_rejoin；列 DP13.1_state、DP13.2_dialog、DP13.3_terminal、DP13.4_memory；X：对角 + FR12.2×DP13.4 + FR12.4×DP13.4；x：FR12.1×DP13.4（仅当该机器×池已有记忆时，分类结果被记忆短路——providers.js:1939–1956 + main.js:519）、FR12.2×DP13.1（弱：弹窗预填分类动作）、FR12.3×DP13.2（弱：终端的 install/direct 形由弹窗选择决定）。

输出（摘录）：

```text
4 FRs x 4 DPs — strong entries -> decoupled: triangular in the order: DP13.1_state, DP13.3_terminal, DP13.4_memory, DP13.2_dialog
R = 0.707107 S = 0.707107
with weak counted -> coupled
```

### 3.4 合成支矩阵（FR1 → DP3.2，沿用，4×4）

输入与旧报告一致：X 对角四格，x 下三角三条（entry×probe、plant×entry、thread×stage）。

```text
4 FRs x 4 DPs — strong entries -> uncoupled (R=S=1.000000)
with weak counted -> decoupled: triangular in the order DP3.2a_probe, DP3.2b_entry, DP3.2c_stage, DP3.2d_gate
```

### 3.5 隔离支矩阵（FR2，2×2，沿用）

对角两格，物理集成（推论 3：Pass 8 白名单修订只动 claude 侧，codex 侧不波及）。

```text
2 FRs x 2 DPs — uncoupled (R=S=1.000000）
```

### 3.6 迁移支矩阵（FR6，5×5，沿用+增改）

输入：X 对角五格 + FR6.3×DP7.2；x：FR6.4×DP7.1、FR6.5×DP7.3、FR6.3×DP7.5。本轮 DP7.3 增字节分块与 `--` 前缀（B2/B3 修复），结构不变。

```text
5 FRs x 5 DPs — strong entries -> decoupled: triangular（DP7.1_find, DP7.2_gate, DP7.3_xfer, DP7.4_place, DP7.5_cancel）, R=0.707107 S=0.707107
with weak counted -> coupled: FR6.3_xfer, FR6.5_cancel still share several DPs
```

### 3.7 过程侧矩阵（{DPs}=[B]{PVs}，安装，5×5）

输入：行 DP8.1_mods…DP8.5_check（2.9 的重定义），列 PV_copy、PV_layout、PV_keys、PV_switch、PV_check；X 对角五格；x 八格：DP8.2×PV_switch、DP8.3×PV_layout/PV_check、DP8.4×PV_layout/PV_keys、DP8.5×PV_layout/PV_keys/PV_switch。

输出（摘录）：

```text
5 DPs x 5 PVs — strong entries -> uncoupled (R=S=1.000000)
with weak counted -> coupled: DP8.2_layout, DP8.3_keys, DP8.4_select, DP8.5_check still share several PVs
```

### 3.8 约束核对

| C | 判定 | 证据锚点 | 说明 |
|---|---|---|---|
| C1 | 满足 | providers.js/main.js 全部经 herdr/gpui 公开面 | 沿旧报告 |
| C2 | 满足 | providers.js:153–167 只读 SQL；mcp_servers 只读 | 沿旧报告 |
| C3 | 满足（意图） | providers.js EXTRA 仅用户记录；resumeArgs 例外=B7 | 字面全称句见 B7 |
| C4 | 满足 | launch 全走 tab.new；terminals.json 只留交接件引用（ADR 20 后） |providers.js:424–434 |
| C5 | 满足 | migrate.js:283–311 按字节预算分块（B2 修复后） | 旧判违反已闭合 |
| C6 | 满足 | launchSettings/codexOverrides 按 C6 语义设计；R1/R2 登记 | 沿旧报告 |
| C7 | 满足 | 远端写全走 exec（writeB64） | 沿旧报告 |
| C8 | 满足 | 全部 exec 带 {on: machine}；HERDR_RIG_NO_REMOTE 钉 | rig |
| C9 | 满足（启动面） | 双层平台门+两分派器门；迁移面=U3 | 沿旧报告 |
| C10 | 满足 | 迁移运行移交停靠面板（增补十九/二十）；fork modal Esc=keep | 沿旧报告 |
| C11 | 满足 | rig 首条断言；本轮 diff -q 复验一致 | rig |
| C12 | 满足 | unwrapList 双形兼容 :1515；版本不兼容句 :1505 | ADR 16 披露的边界 |

## 4 独立公理检验

| 矩阵 | 类型 | 成因 | 历史佐证 | 严重性 | 置信度 | 运行验证 | 解耦方向 |
|---|---|---|---|---|---|---|---|
| 3.1 只计强耦合 | 耦合（coupled design） | 定理（theorem）3（DP 13>FR 12，DP11/DP12 为有意的解耦（decoupling）性增设）+ FR7 守护散布五列（software-mapping §3.4 第 3 行）成不了三角 | ADR 21 F1（move 流 armed 分支短路绕过同意门）是该散布的真实事故；B4（agent-menu 入口无门）为其同类 | 中 | 高 | 已验证（rig 121；ADR 21 修复轮沙盒走查；B4 现状为本轮读码+RECIPE/README 文句对照） | 同意收进统一出口（A1）；守护检查随 launchArgv 的 info 参数改为必传（推论 1） |
| 3.1 计入弱耦合 | 耦合 | FR8 反馈固有弱网（九列）计入后不成三角（theory.md 定理 8 转述的容差（tolerance）判据在此不适用——结果种类无界） | 旧报告同判；R10 | 低 | 高 | 已验证（rig） | 结果种类单一事实来源（A4 沿用） |
| 3.2 只计强耦合 | 无耦合（uncoupled design） | 五步各接一子功能（gateway 支） | 无 | 无 | 高 | 已验证（rig 双身份/四态/分流钉） | 无需 |
| 3.2 计入弱耦合 | 耦合 | FR11.4/FR11.5 共享 DP12.2（目录读），且非生产顺序（互为因果：解析需目录核、目录读需解析端点） | 无 | 低 | 高 | 已验证（rig 分流模式钉） | 命名空间核与目录读合一为单次目录读（推论 1 方向） |
| 3.3 只计强耦合 | 准耦合（decoupled design） | 三角：state→terminal→rejoin→dialog（供给支；弹窗最后收各步结果） | 无 | 低 | 高 | 已验证（rig 供给链钉） | 无需，序列见 4.1 |
| 3.3 计入弱耦合 | 耦合 | 记忆键被四支共享（通路不足形状：一个通道承载选择语义） | 供给记忆「past decision silences gate」（本轮读码） | 低 | 中 | 未验证 | 记忆改附时间戳/版本，过期重问（A3 方向） |
| 3.4 只计强耦合 | 无耦合 | 四步各接一子功能（合成支） | 无 | 无 | 高 | 已验证（rig 43–58 沿旧） | 无需 |
| 3.4 计入弱耦合 | 准耦合 | 生产顺序三角（探针→条目→预植→穿线） | 无 | 无 | 高 | 已验证（await 链强制） | 无需，序列见 4.1 |
| 3.5 | 无耦合 | 推论 3 物理集成（隔离支） | Pass 8 修订只动 claude 侧 | 无 | 高 | 已验证（rig 40–42） | 无需 |
| 3.6 只计强耦合 | 准耦合 | FR6.3 差分以门 marker 为基线（迁移支；子 FR 共用上一层 DP，按序调整） | 无 | 低 | 高 | 已验证（rig 5–39） | 无需，序列由 runCopy await 强制 |
| 3.6 计入弱耦合 | 耦合 | 定理 8：取消旗标穿回调使 FR6.3/FR6.5 共享 DP7.3 | 旧报告同判；rig 33–39 | 低 | 高 | 已验证 | 保持单飞与 cancel 唯一写点 |
| 3.7 只计强耦合 | 无耦合 | 五段各交付一行（安装过程侧） | 无 | 无 | 高 | 已验证（rig 64–65 沿旧） | 无需 |
| 3.7 计入弱耦合 | 耦合 | 定理 8：段间弱流八格（managed 清单与 keys 解析共享中间 PV 产物） | 旧报告 3.5 同判（managed→keys 行为 rig 已传递钉住 test.mjs:890–900；段间唯一传递物契约仍无显式断言） | 低 | 中 | 未验证 | managed 清单与 keys 解析提为段间唯一传递物（沿旧 A-建议） |

### 4.1 准耦合设计的调整序列

| 矩阵 | 调整序列 | 是否被强制 | 靠什么强制 |
|---|---|---|---|
| 3.6（只计强耦合） | find→gate→xfer→place；cancel 横切 | 是 | runCopy await 序列（main.js:1103–1173）、门权威重验（:1127–1128）、取消检查点（:1125/:1137/:1141/:1144） |
| 3.3（只计强耦合） | state→terminal→rejoin→dialog | 部分 | provision 闭包顺序（main.js:1539–1558）强制 state→terminal；rejoin 臂在脚本内（providers.js:2007–2014）；记忆短路只靠读序，无卫语句（guard clause） |
| 3.4（计入弱耦合） | probe→entry→plant→thread | 是 | codexHarness.launch await 链（providers.js:871–883），预植失败即抛 |

### 4.2 横切 FR 的入口核对

**FR7（守护）**。全部对外动作入口（本轮逐一枚举，七个启动出口 + 迁移门）：

| 应约束的入口 | 实际经过的入口 | 结论 |
|---|---|---|
| 面板行点击（main.js:582→doLaunch:487） | Windows 预门:431、borrow 门:436–443、manager 拒绝:443、audit（info 必传） | 有检查 |
| borrow 弹窗 Proceed（:1475） | 同上（复用 doLaunch） | 有检查 |
| armed move（:380→moveDialog→runCopy:1154） | 池卡拒绝:385、harness 匹配:389、源机拒绝:393；borrow 门被返回序绕开——由 move 弹窗自带通道披露（:1374）替代（ADR 21 F1 修复形态）；audit 有 | 有检查（同意以披露替代，见 B9 说明） |
| 池卡点击（:377→doPoolLaunch:536） | Windows 门:1842、死端点拒绝:1734–1745；borrow 无（:373–375 注释：池卡凭据来自面板自身 profile，非他机数据库）；manager 拒绝不适用（载荷目标机重合成） | 有检查（豁免有注释与理由） |
| 供给弹窗两钮（:1547/:1569） | 同意=弹窗本身；y/N 在终端内:2021；join key 经 plantSecret | 有检查 |
| **agent-menu 点击（agent-menu/main.js:139）** | 无 borrow 门（无 BORROW import）、无 ask（handoffAvailable 不查）、无 manager 拒绝（crossSourceClass 不查）、无 audit（launchArgv 不传 info → carryAudit 跳过 providers.js:410）；hooks 剥离照跑（:407–409 与 info 无关）；Windows 门只剩分派器层 | **无检查（B9）** |
| **agent-menu 池卡/gateway 卡点击（agent-menu/main.js:130，经 launchPool）** | 经 launchPool：Windows 门:1842、死端点拒绝:1734–1745；provisionState 非 none 时拒绝注记指向面板（agent-menu:124–128）；同意无（launchPool 本体无同意门，池出口的同意在面板弹窗/终端 y/N，agent-menu 均无）；borrow 门不适用（池凭据来自面板自身 profile，同池卡豁免 main.js:373–375）；manager 拒绝不适用（同池卡，载荷目标机重合成）；audit 空跑（info 被传，claude 腿 providers.js:410 以 null payload 空跑同机形状 :1239；codex 腿 poolCodexArgv 无此调用） | **部分检查（同意缺口与池卡族同形，audit 非真跨机审计；本表原漏列此口，补记=XR5）** |
| 迁移门 pickTarget/runCopy | 双查（:1073–1086、:1127–1128） | 有检查 |

结论：**单一入口（single entry point）不存在**。launchArgv 是 argv 构造的唯一咽喉，但同意/审计面挂在可选的 info 参数与调用侧纪律上；七个出口中 agent-menu 菜单点击口全空，agent-menu 池卡口无同意门（XR5 补记）。矩阵上 FR7 的行在 DP3（分派器层守护）与 DP5（agent-menu 属 DP5 但其守护缺失）的关系按 4.2 规则记：FR7×DP3 的 X 覆盖分派器层；agent-menu 入口的缺失不新增列（它不为自己服务），以 B9 记。探测与使用之间的空档：borrow 门读 handoffAvailable（providers.js:122–132 按机缓存）——缓存与实际通道状态之间是结果不稳定条件（R11）；current 旗标读时定、启动时用（读码 #26），由 readMachine 暂存缓解（agent-menu:68–72）。

**FR8（反馈）**。无单一入口：面板提示区与 agent-menu 提示区各自映射结果句（旧报告已记）；本轮新增 gateway 四态句（poolError）单点、经两处呈现面复用——四个读态本身有了单一来源（providers.js:1562），但其余结果种类（throw 文本）仍无清单。结果种类单一事实来源缺失=R10（静态假设）。

**FR5 的通道纪律（凭据不进 argv）**。入口核对：plantSecret/handoffSourced 调用点七处（providers.js:1581、420、428、982、992、1770、1966——两包各一份）；全部经同一通道族（单一入口=通道族本身），NO_CHANNEL 拒绝句六处一致（:142、:429、:993、:1583、:1772、:1968）。内联回退已删（ADR 20）后无绕过形态。结论：单一入口存在且全部经过。

## 5 信息公理分析

### 5.1 成功条件串联表

| FR | 条件 | 类别 | 依据 | 未满足时 |
|---|---|---|---|---|
| FR1 | 供应商分类正确（claude 判据段 rig 未单测） | 内部逻辑 | rig 40–42 覆盖 codex 段 | 静默失败（silent failure） |
| FR1 | argv 不越 C5；home/TMPDIR 探测成功 | 运行时探测 | exec 限制探针；migrate.js:283 | 可见失败 |
| FR1 | 被投递 settings 真以选定身份应答 | 静态假设 | R1/R2（真机双 harness 已验证一轮，仍是外部行为赌注） | 静默失败 |
| FR1 | gateway 卡：目标腿目录可读、钉值被接受 | 运行时探测 | gatewayModels 软失败 :1620；Pass 80/81 真机验证 | 可见失败 |
| FR2 | live 文件可读（不可读按类提示继续） | 运行时探测 | 旧 B8 定案「提示后继续」落地情况未核（U12） | 可见失败 |
| FR2 | claude 空串=未设+逐键压过 live（押 2.1.314/2.1.327） | 静态假设 | R1 | 静默失败 |
| FR2 | codex -c 逐键覆盖；floor/exclusive 键集镜像 cc-switch 实写键集 | 静态假设 | R2 | 静默失败 |
| FR4 | 目标机 sqlite3 ≥3.33；机器可达 | 运行时探测 | 出路句 | 可见失败 |
| FR4 | cc-switch DB schema 稳定 | 静态假设 | R3 | 可见失败（诚实句） |
| FR5 | handoffAvailable 缓存与建件时实际通道一致（结果不稳定） | 静态假设 | R11 | 可见失败（回落或拒绝） |
| FR5 | 目标机 POSIX sh/mktemp/chmod 可用 | 静态假设 | Linux 已验、macOS 真机轮佐证 | 可见失败 |
| FR5 | readMcps 查到启用集 | 静态假设 | 静默少服务器 | 静默失败 |
| FR6 | 聚焦识别与 cwd 语义 | 静态假设 | R8 | 暂存错会话（可见） |
| FR6 | slug 规则不变 | 静态假设 | R4 | 可见失败 |
| FR6 | 门三分支+漂移可数或如实报不可数 | 运行时探测 | rig 第 37 条与 4 万文件断言 | 可见失败 |
| FR6 | 每块 exec 成功不越上限 | 运行时探测 | 字节预算（B2 修复）+R9 边界 | 可见失败 |
| FR6 | resume 形态被 codex 接受 | 静态假设 | R7（真机已验） | 可见失败 |
| FR7 | 各入口都执行各自检查 | 内部逻辑 | **B9 证明 agent-menu 口缺失** | 静默失败 |
| FR7 | 拒绝句两处一致 | 内部逻辑 | cardNote 单点 :1000–1013 | 可见失败 |
| FR8 | 每种结果都被呈现面接住 | 静态假设 | R10 | 静默失败 |
| FR9 | herdr home 文件语义稳定 | 静态假设 | R5 | 可见点名 |
| FR9 | python3 可用、USER 可得否则 "mine" | 静态假设 | p1-install.sh 自注 | 可见（克隆名） |
| FR10 | 布局挂面板块+toggle 面（或双代栏） | 内部逻辑 | hasToggle 防呆 | ✕ 不画（防呆可见） |
| FR11 | Management API 形状与 admin 语义稳定 | 静态假设 | R12 | 可见（四态句） |
| FR11 | loopback 探测先鉴权后验应答（共享主机抢占面） | 运行时探测 | R13（ADR 21 F7 已文档化接受） | 可见失败 |
| FR12 | join 脚本形状被 magpie client 接受；"already added" 措辞臂命中 | 静态假设 | R14/R12 | 可见（R12 终端留 magpie 原话；R14 供给弹窗注记行） |
| FR12 | 官方 install.sh 在目标机可用（网络到达） | 静态假设 | 网络零触碰边界（C 承诺） | 可见（终端输出） |

### 5.2 设计范围与系统范围（关键 FR）

| FR | 设计范围 | 系统范围 | 依据 | 置信度 | 不重合处 | 严重性 |
|---|---|---|---|---|---|---|
| FR1 | 双 harness、env 形+gateway 卡、非 Windows | 同左；真机双 harness 验证一轮（Pass 80/81；用户真机轮）；rig 桩（stub）界内 | 测试+实测（REVIEW Pass 80/81；v0.7.0/0.7.2 真机轮） | 高 | 无已知 | 无 |
| FR2 | live 可读时全挡/中和 | claude 段全；codex 段受键集镜像覆盖面限 | 读代码+上游对照 | 中 | 无已知不重合；键集漂移为 R2 的静默段 | 无 |
| FR5 | 跨机送达且不进 argv/记录 | 双通道覆盖 Linux/macOS；缓存窗口内通道翻转时分类可能过期 | 读代码（providers.js:122–132） | 中 | 缓存窗口内通道状态翻转（结果不稳定，非三不重合）→R11 | 无（计入 5.3） |
| FR6 | 项目级工作区、双端 Unix、codex 恢复段 | rig+真机轮界内；codex 恢复段真机已验 | 测试+历史佐证 | 高 | 无已知（B1 闭合后） | 无 |
| FR7 | 全部启动入口可见拒绝 | 面板五口有检查；agent-menu 口无同意/审计/拒绝 | 读代码（agent-menu/main.js:139） | 高 | agent-menu 口的跨机启动：无 ask、无 audit、无 manager 拒绝（实现缺口；README.md:48、121 披露了 hooks 剥离与逐机对确认，未披露 audit 与 manager 拒绝的缺席） | 高（无 /dev/shm 目标机上凭据未经确认落盘——沿旧 B4 定级） |
| FR11 | 已连接 gateway 的读取与目录为准启动 | rig 双身份/四态/分流钉界内+真部署读面 200 | 测试+实测（ADR 18 真部署） | 高 | 无已知 | 无 |
| FR12 | 同意面+接入终端 | rig 供给链钉界内；真 client join 一轮（T4 桩+真部署面） | 测试+实测 | 中 | 真 client join 的端到端（U13 沿旧 U4 残段） | 低 |
| FR9 | 双出厂形态幂等安装 | rig 四场景 fixture 真跑界内 | 测试 | 高 | macOS 分支沿 U9 | 低 |

不做对照的 FR：FR3（条件全为内部逻辑）、FR8（R10 已在册）、FR10（无静态假设）。

### 5.3 有序尺度评估

| FR | 信息量 | 静态假设数 | 其中静默失败 | 结果不稳定 | 主要来源 |
|---|---|---|---|---|---|
| FR1 | 低 | 1 | 1 | 0 | R1/R2 |
| FR2 | 高 | 3 | 3 | 0 | R1、R2 |
| FR3 | 低 | 0 | 0 | 0 | — |
| FR4 | 低 | 1 | 0 | 0 | R3 |
| FR5 | 中 | 2 | 1 | 1 | R11 |
| FR6 | 高 | 3 | 0 | 0 | R4、R8、R9 |
| FR7 | 不适用 | — | — | — | 5.2 的 B9 行（实现缺口不按条数评级） |
| FR8 | 低 | 1 | 1 | 0 | R10 |
| FR9 | 中 | 2 | 0 | 0 | R5 |
| FR10 | 低 | 1 | 0 | 0 | 布局挂载面 |
| FR11 | 中 | 2 | 1 | 0 | R12、R13 |
| FR12 | 中 | 2 | 0 | 0 | R14 |

无比特值：无实测成功概率（probability of success）数据（rig 是通过/失败断言），全为有序尺度评估。

### 5.4 关键决策复核

| 决策 | 内容 | 与信息公理 | 与独立公理 | 失效可见性的变化 | 说明 |
|---|---|---|---|---|---|
| ADR 11 | MCP 跨机携带（表形交接、同名胜出、only-mine） | 一致 | 一致 | 不变 | 沿旧报告 |
| ADR 12 | 快照派迁移语义 | 一致 | 一致 | 改善 | 沿旧报告 |
| ADR 13 | codex 目录合成（探针代 vendored 表） | 一致 | 一致 | 改善 | 沿旧报告；本轮无结构变化 |
| ADR 14 | hooks 默认剥离+审计不阻断 | 一致（把「静默搭车」换成「默认剥+开关」） | 一致（剥离收进 claudeHarness.launch 咽喉=单一入口） | 改善（原先静默搭车换静默剥离——剥离失败即 hooks 缺失，覆盖 FR5.4） | 原先会话静默带机器本地 hooks；换来的失败（该带的被剥）有开关与审计句可见 |
| ADR 15 | sheet 双 id 分叉、形态转换从不发生 | 一致（不做 in-place 换装=少一类赌注） | 一致 | 改善（坏转换不可见→re-base 指引可见） | 旧 B12 的定案机制（只升级未编辑的）未见落地，见 B12 |
| ADR 16 | magpie 池源（readCards 缝、二象端点、供给链） | 一致（四态点名换掉猜测） | 一致（seam 使 cc-switch 分支逐字不变） | 不变 | 引入 FR7×DP12 新守护列 |
| ADR 17 | 恒显 TAB+记录即视图+栏内按钮 | 一致 | 一致（记录语义从回退链升为视图选择器，视图与数据解耦） | 改善（陈旧回退视图→诚实空态） | — |
| ADR 18 | 词汇收敛 gateway（文案层） | 信息不足（纯命名，无备选记录） | 一致 | 不变 | 只限定文案范围 |
| ADR 19/20 | 通道统一（temp 文件等价、内联回退删除） | 一致（删掉「argv 永久留密」这一最差回退=减少静默赌注） | 一致（七处调用点归一通道族） | 改善（argv 残密不可见→无通道时可见拒绝） | 旧 B3 的探测/建件分裂被回退链+诚实拒绝消解大半；缓存窗口=R11 |
| ADR 21 | 安全加固 F1–F8 | 一致 | 一致（F1 恢复同意门；F2 reads 钉回面板机） | 改善（F4 权限、F5 引号） | F7 接受并文档化（R13） |
| ADR 22 | 单开手风琴 | 一致（重复行=信息冗余，折叠即减） | 一致（OPEN 单键替代 FOLD 映射，状态空间缩小） | 不变 | FOLD 旧键残留为死数据（无害，已在 2.3 记） |
| ADR 3（沿旧） | P0 选内联 --settings | 信息不足 | 一致 | 未评估 | 沿旧报告 U6；ADR 20 后内联仅余 settings blob 形态 |

### 5.5 风险登记册（risk register）

| # | 静态假设 | 依赖的对象 | 依据 | 失效可见性 | 关联 FR |
|---|---|---|---|---|---|
| R1 | claude 按约定键名与优先级读 settings、空串=未设（押 2.1.314/2.1.327） | 外部：claude CLI | 文档+真机二轮（REVIEW T2/T8：真 claude 2.1.327 逐键复验） | 静默 | FR1、FR2 |
| R2 | codex -c 逐键覆盖、目录单次读取；floor/exclusive 键集镜像 cc-switch 实写键集 | 外部：codex CLI 与 cc-switch | 上游对照+真 codex 0.172.0+用户真机轮 | 静默（键集漂移部分静默） | FR1、FR2 |
| R3 | cc-switch DB schema 稳定 | 外部：cc-switch | 读代码；DESIGN.md §3 自注 | 可见 | FR4 |
| R4 | ~/.claude/projects slug 规则不变 | 外部：claude CLI | 读代码（migrate.js:46–47 自注） | 可见 | FR6 |
| R5 | herdr home 文件语义稳定 | 外部：herdr-app | 实测（Pass 51 等）+DESIGN §11 | 可见点名 | FR9、FR10 |
| R6 | mod API 语义（相对路径、{on}、writeTextFile 本机） | 外部：herdr-app | herdr.d.ts+事故实测 | 可见 | FR4–FR6 |
| R7 | codex resume 形态 `resume <id> <prompt>` | 外部：codex CLI | 文档+真机（2026-12-10 用户确认 codex 已过真机验证） | 可见 | FR6 |
| R8 | panes()/hc ls 的 cwd 语义 | 外部：herdr-app | 实测（增补十九） | 可见 | FR6 |
| R9 | exec 输出能装下单文件 base64 分块 | 外部：herdr exec 实现 | 读代码；上限未核实（U7） | 可见 | FR6 |
| R10 | 产生的每种结果都被呈现面接住（结果种类无强制清单） | 本项目别处的代码 | 读代码 | 静默 | FR8 |
| R11 | handoffAvailable 按机缓存与建件时实际通道一致 | 本项目别处的代码（providers.js:122–132 缓存） | 读代码 | 可见（回落/拒绝）（结果不稳定） | FR5 |
| R12 | magpie Management API 形状与措辞（"already added" 臂）稳定 | 外部：magpie server | 读代码+真部署一轮（ADR 18） | 可见（四态句/终端原话） | FR11、FR12 |
| R13 | loopback 127.0.0.1:3425 先鉴权后验应答（共享主机抢占面：配额权泄露） | 外部：部署环境 | 读代码；ADR 21 F7 文档化接受 | 可见（401 拒绝） | FR11 |
| R14 | provision 脚本对 launch 腿 argv 的正则重解析形状（providers.js:1980–1990、1987） | 本项目别处的代码（两构造器与正则的隐式契约） | 读代码 | 可见（供给弹窗注记行报错 pvNote，main.js:1552–1555） | FR12 |

## 6 reangularity 与 semangularity

| 矩阵 | R | S | 与结构分类是否一致 |
|---|---|---|---|
| 3.1 | 未计算（非方阵） | 未计算 | 不裁决 |
| 3.2 | 1.000000 | 1.000000 | 一致（强读法）；计弱后不裁决 |
| 3.3 | 0.707107 | 0.707107 | 不裁决（定性矩阵上 R、S 分不开准耦合与耦合，以结构为准） |
| 3.4 | 1.000000 | 1.000000 | 一致（强读法） |
| 3.5 | 1.000000 | 1.000000 | 一致 |
| 3.6 | 0.707107 | 0.707107 | 不裁决 |
| 3.7 | 1.000000 | 1.000000 | 一致（强读法）；计弱后耦合、不裁决 |

## 7 结论

### 7.1 独立性

保持独立的设计点（逐条带证据）：cc-switch 分支经 source seam 逐字包装、零漂移（providers.js:1461；rig 回归钉）；隔离支双 harness 物理集成互不波及（3.5；Pass 8 先例）；迁移支强读法准耦合且序列由 await 强制（3.6、4.1）；供给支序列大部分强制（4.1）；通道族七处调用点归一、无内联绕过（4.2 FR5 核对）；codex 合成支生产链 await 强制（3.4/4.1）。

残余耦合，按严重性（severity）排序：①顶层守护散布（FR7 五列 X，agent-menu 口全空）——唯一的「中」级以上结构项，历史佐证 ADR 21 F1 与旧 B4 同族；②反馈弱网（FR8 九列弱，R10 无强制清单）；③gateway 支 FR11.4/FR11.5 的目录读互为因果（计弱耦合）；④供给支记忆键被四支共享（计弱耦合，无过期语义）；⑤安装过程段间弱流（3.7 计弱耦合；managed→keys 行为 rig 已传递钉住 test.mjs:890–900，缺的是段间唯一传递物的显式断言）。

### 7.2 信息

信息量（information content）集中在：FR2 的三条外部行为赌注（R1/R2——已被真机二轮压低但仍是赌注）；FR6 的三条（slug/cwd/exec 上限）；FR7 的实现缺口（B9，不按条数评级）；gateway/供给两支的新赌注（R12/R13/R14）全部有可见失败面（四态句/终端原话/供给弹窗注记行），静默失败集中在 FR1/FR2/FR5（readMcps）/FR8（R10）。值得换成探测的假设：R10（结果种类清单可由测试枚举强制）、R14（正则缝可改结构化传递）、R11（缓存可改为建件前实时探测）。

### 7.3 建议

| # | 建议 | 针对的发现 | 代价与风险 | 优先级 |
|---|---|---|---|---|
| A1 | 同意/审计收进统一出口：launchArgv 的 info 改必传；agent-menu 入口接 borrow 门与 manager 拒绝（弹窗或降级为即关浮层前的最小询问） | B9、B10、FR7 入口核对 | agent-menu 的交互时点要一次小设计（弹窗能否跨 space 存活=U2，沿旧第二批） | 高 |
| A2 | 两句文档改口：RECIPE「every shell」句按 slice(0,4) 实情改写；README「only through the recorded args row」加迁移恢复例外 | B6、B7 | 无 | 高 |
| A3 | 供给记忆加时效语义（过期重问或 forget-all 面板入口）——**已闭合 2026-12-11**：裁定取上下文绑定失效（记录携 client 快照，翻转重问；REVIEW Pass 93、建议 5 定案），遗忘入口维持既有逐池芯片+forget 芯片不变 | FR12×DP13.4 弱耦合 | 记忆语义变更需用户裁定 | 低 |
| A4 | 结果种类单一事实来源（沿用旧 A4）：throw/返回句集中登记一处，两呈现面与测试同源取 | R10、FR8 弱网 | 改动面广，随下一功能轮搭车 | 中 |
| A5 | provision-launch 正则缝改结构化（join 脚本读环境变量或参数文件而非重解析 argv） | R14、B11 | 触 join 脚本契约，需 rig 重钉 | 低 |
| A6 | 安装器「只升级未曾编辑的」定案机制落地（旧 B12 定案 2026-12-06 记录在案，未实现） | B12 | 安装逻辑变更，单独一轮 | 中 |

## 8 顺带发现的实现问题

旧 16 条发现逐条重验现状（修复轮：第一批 c151e19/5fd51a2/85e46d6 经 v0.6.0/v0.7.0 squash 入 master；本轮 grep+读码复核）：

| # | 问题 | 场景 | 证据锚点 | 严重性 | 置信度 | 运行验证 | 现状/建议 |
|---|---|---|---|---|---|---|---|
| 旧B1 | codex 恢复段拿不到会话 id | 复制 codex 会话→恢复 argv 带 undefined | 旧报告锚点 | 中 | 高 | 已验证（旧探针一） | **已闭合**：findCodexSession 返回 {uuid,dir,side}（migrate.js:62–75），resumeArgs 经 resumeId 穿线（main.js:1154）；rig 断言在册 |
| 旧B2 | hashRels 按计数不按字节预算 | 长路径工作区 buildManifest 整体失败 | 旧报告锚点 | 中 | 高 | 已验证（旧探针二） | **已闭合**：字节预算分块（migrate.js:283–311） |
| 旧B3 | sha256sum 无 `--`，连字符开头文件名被当选项 | 以 `-` 开头的文件名哈希失败 | 旧报告锚点 | 中 | 高 | 已验证（旧探针二） | **已闭合**：三哈希器全前置 `--`（migrate.js:124–126） |
| 旧B8' | sweepAppleDouble 的 sed 由路径拼出 | 根路径含元字符→清扫静默失败 | 旧报告锚点 | 低 | 高 | 已验证（旧探针三） | **已闭合**：参数展开+引号模式（migrate.js:396–412，注释在码） |
| 旧B3（通道） | 探测与建件两条命令，建件失败静默回落 | /dev/shm 探测真、建件败 | providers.js:122–132、168 | 中 | 高 | 未验证 | **部分消解**：ADR 19/20 回退链（RAM→temp）+NO_CHANNEL 诚实拒绝使后果可见；缓存窗口保留为 R11 |
| 旧B4 | 跨机同意检查只在面板入口 | 菜单开着切 space 后点击=跨机启动无询问 | agent-menu/main.js:139；main.js:436 | 高 | 中 | 未验证（U2 押弹窗跨 space 存活） | **仍在**（见 B9，并入） |
| 旧B5 | 会话发现取最新而非聚焦的较早会话，底栏看不出选错 | 聚焦较早会话→暂存另一个 | migrate.js:65–75；main.js:947–1004 | 中 | 中 | 未验证 | **仍在**（搭车准许未执行：无时间/大小显示） |
| 旧B6 | tab.new 三处未检查，宿主无活动 space 只记 WARN | 宿主异常态点击按成功显示 | main.js doLaunch 等 | 中 | 高 | 未验证 | **仍在**（上游事项，REVIEW.md:453 已披露；本轮未复核调用点） |
| 旧B7 | 复制成功而恢复被拒显示 Copy failed | codex 恢复拒绝时误读为复制失败 | main.js:1154 附近 | 低 | 高 | 未验证 | **仍在**（本轮未复核失败分支措辞） |
| 旧B8 | live「读不到」与「不存在」不分 | 目标机 live 读取失败时不挡键无提示 | providers.js launchSettings 段 | 中 | 低 | 未验证 | **定案在案、落地未核**（2026-12-06 裁定「提示后继续」；U12） |
| 旧B9 | 迁移恢复把会话所在机当身份来源机 | MCP 携带集与目录指针判断用错机器 | 旧报告锚点 | 中 | 中 | 未验证 | **已闭合**：main.js:1154 现按 m.src 穿线 |
| 旧B11 | 子菜单 Esc 逐层后退与实测不符 | Esc 一次全关 | agent-menu/RECIPE.md:18 | 低 | 高 | 上次已验证 | **已闭合（码）**：T4 一层后退+stop_propagation（agent-menu/main.js:239–244）；本轮 RECIPE 改写与码一致，未复跑实测 |
| 旧B12 | 安装器无条件改写个人布局 tabs 节点 | 「只增不改」在此处不成立 | scripts/p1-install.sh:383–394 | 中 | 高 | 上次已验证 | **部分仍在**：ADR 15 已删形态转换、克隆契约+漂移点名缓解；「只升级未曾编辑的」定案机制未落地（A6/B12） |
| B6' | RECIPE「every shell on that machine, all its spaces」与 slice(0,4) 不符 | 非当前标签 shell 多于 4 个时第 5 个起不出现；2026-12-10 RECIPE 改写沿用旧句，未查出 | main.js:1263；provider-menu/RECIPE.md「On the target machine」条 | 低 | 高 | 不适用（文本直读+码对照） | 改 RECIPE 句或放开截断（取舍归维护者） |
| B7' | README「A flag enters a launch only through the recorded args row」与迁移恢复 argv 不符 | 迁移恢复的 --resume/<id>/<prompt> 不经 args 行；2026-12-10 README 重写沿用全称句 | README.md:120；migrate.js:614；main.js:1154 | 低 | 高 | 不适用 | README 句 scope 到「用户旗标只经 args 行」（推荐写法），例外两支点名：迁移恢复 argv（migrate.js:614 经 main.js:1154）与网关 codex 目录覆写（providers.js:1763–1769，--no-daemon 与 -c 覆写）；codex 卡 config.toml 覆写（providers.js:831 起）属同类 |
| B9 | agent-menu 跨机点击口全空：无 borrow 门、无 ask、无 audit（launchArgv 不传 info→carryAudit 跳过 providers.js:410）、无 manager 拒绝；hooks 剥离照跑而无披露 | 菜单开着切到无 /dev/shm 目标机 space 点卡：凭据 0600 临时文件落目标机盘，无询问、无审计行、无披露 | agent-menu/main.js:139；providers.js:410、407–409；README.md:48、121 | 高 | 高 | 未验证（读码直取；触发前提=弹窗跨 space 存活，沿 U2；README:48、121 披露了 hooks 剥离与逐机对确认，audit 与 manager 拒绝的缺席未披露） | A1 |
| B10 | crossSourceClass manager 拒绝只挂在面板口（main.js:443、:474）；agent-menu 可把 manager 锚定载荷带上 gateway 机 | 菜单点击 loopback 形 cc-switch 卡、目标机是 gateway 机：载荷照带、对错网关 401，agent 内可见失败 | providers.js:2099；agent-menu/main.js:139 | 中 | 高 | 未验证 | A1 |
| B11 | provision 脚本以正则重解析 launch 腿 argv（形状契约靠字符串匹配） | launch argv 形态演化时正则失配，供给弹窗注记行报错（catch 落 this.pvNote，main.js:1552–1555；await 在关弹窗/拉终端之前） | providers.js:1980–1990、1987 | 低 | 高 | 不适用（读码） | A5；rig 现钉住此契约 |
| B12 | 安装器「只升级未曾编辑的」定案（2026-12-06）未落地：walk 仍无条件改写 tabs 节点 | 用户编辑过个人布局 tab 节点后重跑安装器，编辑被覆盖 | scripts/p1-install.sh:383–394；adr 15 缓解=形态转换已删 | 中 | 高 | 未验证（本轮未跑安装器） | A6 |

## 9 未核实项

| # | 事项 | 为什么没核实 | 影响 |
|---|---|---|---|
| U1 | app 侧 tab.new 对 argv 词的序列化 | 旧 U1 沿留；B1 修复后 rig 有 argv 断言，组合层闭合 | FR6 codex 段置信度（confidence）止于组合层 |
| U2 | + 菜单弹窗能否跨 space 存活 | **已核实（2026-12-11 沙盒实测，REVIEW Pass 90）：跨 space（两跳）与跨 tab 均存活、Esc 仍可关** | 触发前提成立，B9 维持原定级；A1 承接按 4.1（弹窗）走 |
| U3 | Windows 目标机迁移门行为 | 无 Windows 环境 | C9 判定只覆盖启动面 |
| U5 | 双跳通道吞吐 | 需真双机 | FR6 量级边界 |
| U6 | --resume 对 claude 各 tail 态容忍面 | 需真 claude 多形态实验 | ADR 3 行「未评估」留表 |
| U7 | herdr exec 输出上限与超时语义 | 宿主源码未读（820KB d.ts 按行号核对） | R9 停留读码级 |
| U8 | 真库与凭据文件内容 | 任务禁令（长期有效） | 不变 |
| U9 | macOS 专属分支本轮运行验证 | 本机 Linux | FR9/FR6 macOS 结论依据历史真机轮 |
| U11 | gpui-kit 渲染原语实现 | 不在被分析仓库内 | FR8/FR10 呈现结论只到接口 |
| U12 | 旧 B8 定案（live 读取失败提示后继续）是否落地 | 未对 launchSettings 失败分支逐行复核 | FR2 的「可见失败」一行存疑 |
| U13 | 真 client join 端到端（真 magpie client 在目标机 join 后 loopback 启动全链） | 单机沙盒造不出第二台真机（T4 桩替代） | FR12 系统范围（system range）以 rig+真部署读面为界 |
| U14 | 本轮未跑 rig/沙盒（分析为只读+文档产物） | 分析不修改代码 | 各「已验证」均引历史轮次记录 |

## 附录 实测与复核（2026-12-10）

本轮实测限于只读取证与旧发现复核：两路只读子代理（旧报告摘要、新子系统锚点）；主代理逐条 grep 复核（B1/B2/B3/B8 修复在位、B6 slice(0,4) 现值、B7 README 现句、旧 B11 Esc 处理器、旧 B9 resume 穿线、旧 B12 安装器无定案机制、sha256 前置 `--`）；design_matrix.py --selftest 通过、七矩阵复跑。探针类运行验证引旧报告附录（探针一至三）。

## 附录 术语对照表

### 公理设计与软件工程术语

| English | 中文 | 说明 |
|---|---|---|
| axiomatic design | 公理设计 | 并存写法「公理化设计」不入正文 |
| independence axiom | 独立公理 | 并存「独立性公理」不入正文 |
| information axiom | 信息公理 | — |
| customer attributes (CAs) | 顾客需求 | 并存「用户需求」不入正文 |
| functional requirements (FRs) | 功能需求 | 并存「功能要求」不入正文 |
| constraints | 约束 | input constraints、system constraints 照写英文 |
| design parameters (DPs) | 设计参数 | — |
| process variables (PVs) | 过程变量 | 并存「工艺参数」不入正文 |
| zigzagging | Z 字形分解 | 并存「之字形」不入正文 |
| uncoupled design | 无耦合设计 | 并存「非耦合设计」不入正文 |
| decoupled design (quasi-coupled) | 准耦合设计 | 并存「退耦/解耦设计」不入正文（「解耦」作动作用词照用） |
| coupled design | 耦合设计 | — |
| redundant design | 冗余设计 | — |
| information content | 信息量 | 并存「信息含量」不入正文 |
| design range / system range | 设计范围 / 系统范围 | 系统范围按覆盖集读法（本 skill 的映射，非原文） |
| reangularity R / semangularity S | 不译 | 照写英文 |
| cross-cutting concern | 横切关注点 | 审定公布术语 |
| single entry point | 单一入口 | — |
| single source of truth | 单一事实来源 | — |
| graceful degradation | 优雅降级 | GB/T「劣化平滑」系跨域记载，不入正文 |
| silent failure | 静默失败 | — |
| severity / confidence | 严重性 / 置信度 | 三级评法是本 skill 的用法 |
| as-is analysis | 现状分析 | — |
| guard clause | 卫语句 | — |
| risk register | 风险登记册 | — |

### 被分析系统的术语

| 中文 | 对应的英文（项目文档写法） | 出处 |
|---|---|---|
| 网关 / 池（内部名） | gateway / pool | README.md:108；ADR 18（用户可见文案说 gateway，pool 只留内部） |
| 网关钥匙（admin/launch 两职） | gateway key（admin `any` / launch） | RECIPE.md Gateway view 节 |
| 接入（供给链） | provision / join | ADR 16；RECIPE.md |
| 交接（RAM/临时文件通道） | handoff（RAM handoff / transient per-user temp file） | README.md:115；ADR 19/20 |
| 借用询问 | borrow consent | RECIPE.md How it behaves |
| 携带路径体检 | carry path audit | README.md:49 |
| 暂存 / 武装（迁移） | stage / arm | RECIPE.md Copying a session 节 |
| 区块（单开手风琴） | sections（single-open accordion） | ADR 22；RECIPE.md What you see |
| args 行 / rc profile | args row / rc profile | README.md:45–46 |

### 本报告的合称与自定义说法

| 说法 | 含义 |
|---|---|
| 七个启动出口 | 面板行点击、borrow Proceed、armed move、池卡点击、供给弹窗两钮、agent-menu 菜单点击、agent-menu 池卡口（§4.2 的枚举） |
| source seam / 通道族 | readCards 统一卡形缝（providers.js:1461）；plantSecret/handoffScript/handoffSourced 通道族（providers.js:154–201） |
| 强读法 / 计弱读法 | 只计强耦合 / 计入弱耦合两种矩阵读法 |
