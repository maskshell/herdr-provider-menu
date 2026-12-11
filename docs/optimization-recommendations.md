# herdr-provider-menu 优化建议（2026-12-10）

| 项 | 内容 |
|---|---|
| 依据 | docs/axiomatic-design-analysis.md（对象 master bca5b46，2026-12-10；本文件比照它写成，但**不当作必然信源**——每条建议的事实基础同时给出代码锚点，review 时逐条对代码复核） |
| 性质 | 建议与方向，不含实现；取舍由维护者裁定 |
| 状态 | 已过 solidforge cross-source-review（2026-12-10，10 轮 20 腿，实质收敛）；取舍见 裁定点 |

## 建议 1（立即）：文档改口 —— 针对 B6′、B7′（旧报告 B6/B7）

**改 RECIPE 句**：provider-menu/RECIPE.md 三处写「every shell on that machine, all its spaces」（:25 移动弹窗目标机清单、:43 复制会话一节「adds every shell on that machine」、:98 Done when「lists every shell on that machine (all its spaces)」），代码实情是目标机当前标签的 shell 全列、该机其余标签的 shell 最多列前 4 个（provider-menu/mods/provider-menu/main.js:1263 `slice(0, 4)`，nowSet 只含当前标签；该渲染是唯一出口；Refresh 按钮重读该机清单，渲染仍截前 4——完整重列并不存在）。**两个方向按修正后的事实裁定**：改文档句如实写「目标机上当前标签之外的 shell 最多列 4 个，Refresh 重读（上限不变）」；或改代码放开截断/加展开（两者择一，不再有「改文档即保留完整列表可用性」的中间选项）。

**改 README 句**：README.md:120「A flag enters a launch only through the recorded `args` row」与其平行中文句 README.zh-CN.md:120「参数只能经用户记录的 `args` 行进入启动」均为全称断言，而 mod 自建、不经 args 行的启动行为改写至少有三处：迁移恢复启动的 `--resume <id> <prompt>`（resumeArgs，migrate.js:614 的返回值经 main.js:1154 直接送进 launchArgv）、网关 codex 启动的目录覆写（poolCodexArgv 自建 `--no-daemon` 与 `-c model_provider=…`/`-c model=…`，providers.js:1763–1769）、cc-switch codex 卡的 config.toml 覆写（codexOverrides，providers.js:831 起）。同族断言还有三处：README.md:45 与 zh 同行的「The mod itself adds no parameter / 本 mod 自身不添加任何参数」、provider-menu/RECIPE.md:36 的「This row is the only place they enter」，三者随所选改法一并 scope（README:45 双语改「本 mod 不自加权限旗标；用户旗标只经 args 行进入」、36 改「用户旗标的唯一入口」）；README:120/zh:120 与 36 的首句全称（「The mod never adds … by itself」族）同样被 mod 自建旗标（--no-daemon、-c 覆写、resume argv）证伪，随同一改法收口。两句的改法二选一：其一，把句子 scope 到「用户旗标只经 args 行」；或其二，保留全称句、mod 自建的各支例外各带半句点名。推荐前者（句子短、语义准；前者的首句改法示例：「本 mod 不自加权限旗标；自建的只有迁移恢复 argv、网关 codex 目录覆写与 codex 卡 config.toml 覆写」）。

八处（RECIPE 四 + README 两句×双语）均是 2026-12-10 文档重写轮沿用下来的陈旧句，修复成本一个 commit。

## 建议 2（高优先；=authority 结论 A1）：跨机同意/审计收进统一出口 —— 针对 B9、B10（旧 B4「同意只在面板入口」已并入 B9）

**事实基础（review 逐条复核）**：agent-menu 的 launchProvider（agent-menu/mods/agent-menu/main.js:139）调 launchArgv 不传 info → carryAudit 跳过（providers.js:410 `if (info)` claude 腿、:967 codex 腿）；无 BORROW 键 import（无同意门与 handoffAvailable 询问）；不查 crossSourceClass（manager 拒绝只挂面板 main.js:443、:474）；而 hooks 剥离在 claudeHarness.launch:407–409 与 info 无关照跑——跨机点击被剥 hooks 且零披露。「中」级以上的唯一结构项（顶层守护散布，矩阵判「中」；「高」属 B9 实现缺口本身）；文档面有四处反向失配，兑现点各不相同：README.md:49（zh 同行，原句 "A carry path audit on every cross-machine launch"）与 provider-menu/RECIPE.md:40（原句 "The carry path audit rides every cross-machine launch"）许诺每次跨机启动都带体检——launchArgv 四口的兑现点是 info 被传（providers.js:410 `if (info)` claude 腿、:967 codex 腿）加出口把审计结果落到可见面，落点因口而异：borrow Proceed 口是弹窗自带的 live audit 行（provider-menu/RECIPE.md:64），其余口经 info.audit 的 auditNote；agent-menu 出口今天成功路径即关浮层、无处可落——各口落点与时点并入 (b) 裁定）；但三个 launchPool 出口（池卡、供给两钮、agent-menu 网关卡）不产生跨机审计：info 被传的三处（:536、:130、:1569）claude 腿只以 null payload 空跑同机形状的 carryAudit（providers.js:410→:1239 空形状），:1547 装/接入钮（provision 支）不传 info、codex 腿（poolCodexArgv）无此调用——这三口没有真正的跨机 audit，兑现要另立裁定（改口或补真 audit）；许诺的「Missing ones are named before the launch」分句同随本裁定。README.md:121（zh 同行）与 provider-menu/RECIPE.md:34 许诺无 RAM 通道目标机的首跨启动「asks for confirmation, per machine pair」，其兑现点住在面板 borrow 门（main.js:436–452）；池卡口凭据来自面板自身 profile（provider-menu/mods/provider-menu/main.js:373–375 注释自陈 no borrow），该许诺在池卡口的 scope（收窄到非网关卡，或由 (b) 裁定收门）随裁定。四条许诺在 agent-menu 出口今天都不成立；第五个边缘成员是 agent-menu/RECIPE.md:29 的携带机制句（「path audit …follows the launch's own source threading」——该窗口 audit 实际从不触发，句子自带「no inline surface naming it」的对冲，随同一改法收口或按对冲读法明确豁免）。要么随本建议落地变真，要么先改口。

**方向**：launchArgv 的 info 改必传（推论 1，或出参化）；同意收进统一出口；manager 拒绝同源接进 agent-menu。**执行路径三步不省**：(a) 先沙盒实测 U2——弹窗能否跨 space 存活，决定 B9 真实严重性（前提不成立则收缩为「入口不对称的潜在缺口」）与 agent-menu 承接方案（按设计稿：4.1 弹窗存活则走弹窗；4.2 不存活则拒绝并收回面板单入口，agent-menu 内嵌极简确认仅为其退路）；(b) 设计稿过目——落点已在仓内：docs/consent-rework-design.md（f51a31b，draft，前置 U2；含出口签名与 4.1/4.2 两案），过目后按 U2 结果在其两案间裁定并补定出口签名。注意四件：其一，该稿的行号锚点先于当前树（borrow 门现居 main.js:436–452、launchArgv 现为六参 providers.js:2166——info 是第六参、runCopy 注入点现居 main.js:1154），过目时出口签名按当前形状补定；其二，出口全集按七口算——authority §4.2 表六出口加 agent-menu 池卡口（该表自己漏列第七口）；该稿只写了面板、agent-menu、迁移尾步三口，且该稿对迁移尾步的裁定（§2：runCopy 最后一步改走同一闸口，附凭据披露半句）与现行「move 弹窗自带通道披露」是两个方向——哪个胜出是 (b) 的裁定，本建议不预判；其三，该稿只写同意一支——方向里的 info 必传（audit）与 manager 拒绝两支不在稿内，(b) 需把三支一并裁定后再进 (c)；其四，该稿内容层面亦过时，三处需在 (b) 重推导而非仅重锚：§2 的凭据披露句写的是 ADR 20 之前已删除的内联 argv 通道（现走 plantSecret/handoffScript，被记录命令只含文件路径）；§3（旧 B3）所提的内联回退删除已由 ADR 20 做掉、handoff 建件失败已冒泡为可见错误（providers.js:1772–1773）；§5（旧 B9）所提工作已闭合（src 穿线已修，main.js:1154）；(c) 按 (b) 的定案实施：出口全集按七口做——authority §4.2 表六出口（launchArgv 四口：面板行点击 main.js:487、borrow Proceed :1475、迁移尾步 runCopy:1154、agent-menu :139；池卡点击口 doPoolLaunch→launchPool；供给弹窗两钮口 :1547/:1569）**加 agent-menu 池卡口（agent-menu/mods/agent-menu/main.js:130，经 launchPool）**——该口今天的实情：provisionState 非 none 时直接给拒绝注记指向面板（无弹窗、无 y/N），info 照传；authority §4.2 表漏列此口（XR5，见收敛记录；2026-12-11 已落实，报告表现在已列此口），裁定按七口覆盖。各口同意形态一律以裁定为准落码与落 rig 钉。今天的实情供裁定参考：池卡出口的同意在 launchPool 之外（provision 弹窗与终端 y/N；providers.js:1841 的 launchPool 本体只有 Windows 门、profile 查找与端点探测，无同意门），是否给它收门由 (b) 裁。沙盒走查六场景：面板跨机点击（RAM 交接）、面板跨机点击（无 RAM 通道的逐机对确认）、agent-menu 跨机点击（U2 两分支各走一）、池卡路径（面板：provision 弹窗一支 + state none 直连 :517 与 remembered-direct :519 两条无弹窗支）、agent-menu 网关卡点击（含未接入机的拒绝注记路径）、armed move 跨机复制（弹窗裁定 + runCopy:1154 尾步启动——恰是 (b) 待裁的那口）。随批搭载：decision brief :58 定案的旧 B8 修法（live 配置「读不到」→可见警告后继续）标注「随第二批实施」，随本建议的轮次落地。brief 同节还授权第四批搭车（旧 B5 底栏会话时间/大小、旧 B7 两阶段分开报告，时点随第二批之后）——默认保持 parked，维护者可并入。

**代价与风险**：一轮 UI+安全轮；agent-menu 交互时点是一次真设计（它的 popup 生命周期与面板不同）。**不建议的替代**：只在 README 把披露写全——披露不恢复同意，B9 严重性不降。

## 建议 3（中优先，随建议 2 搭车）：结果种类单一事实来源 —— 针对 R10、FR8 弱网

providers.js/migrate.js 的 throw/返回句无登记清单，两处呈现面各自映射：同一条读失败正则 `/sqlite3|not found|no such file|cannot start/i` 在面板 main.js:552–553 与 agent-menu/main.js:191–192 各写一份（gateway 四态句已有 poolError 单点，登记清单应从这对 hint 正则与散落的 throw 句起步）。「新增一种结果而呈现未跟」是静默假设（风险登记册 R10）。**方向**：集中登记一处（结果种类清单），两呈现面与 rig 同源取。改动面广但机械；与建议 2 同做仍最划算（A1 碰的是 launchArgv 各出口与其呈现面；池卡路径的 throw 句不在 A1 路径上，随本建议单独清点）。

## 建议 4（中优先，单独一轮）：安装器「只升级未曾编辑的」定案落地 —— 针对 B12（=旧 B12）

2026-12-06 定案记录在 docs/findings-decision-brief.md「缓项定案」（:59，维护者授权裁定），机制从未实现：walk 仍无条件按块映射改写（scripts/p1-install.sh:383–394），无「上次安装后布局副本」比对。场景：用户编辑过个人布局 tab 节点后重跑安装器，编辑被覆盖。缓解现状：ADR 15 已删形态转换、克隆契约+漂移点名缩小了爆炸半径，但改写本身仍在。**方向**：安装器记录上次安装后副本，布局与该副本逐字节一致才重做 WIRE 改写（tabs→my-tabs 与 sheet-tabs→provider-menu-tabs 两映射；brief :59 原文只写 tabs→my-tabs，扩到两映射随实施定）、不一致跳过改写并在摘要写明。无基线的情形（首次安装、手写布局、无记录副本）按现行为改写并在改写时落副本基线——此默认待维护者确认（decision brief :59 对此未裁定）。代价：安装逻辑一轮 + rig 安装器块重钉（现有钉按新语义过一遍：keys.json 钉 scripts/rig/test.mjs:841–900、克隆钉 :2169、安装器漂移钉 :2310–2324——注意 :391–458 是迁移 delta 复制的 countDrift 块，不属安装器；:2229–2243 手写布局 walk、:2348 无出厂 main 时的首装 walk 兜底、:2197–2202 升级重跑，亦在重钉面内；另加「编辑过的布局不被改写」与「无基线首装落基线」两新场景）。

## 建议 5（低优先，待语义裁定；authority A3 定低）：供给记忆时效 —— 针对 FR12×DP13.4 弱耦合

MAGPIE_OK 记忆无过期/版本语义（provisionChoice providers.js:1939–1941 返回裸选择串，rememberProvision :1943–1948 不写时间），读点 main.js:519、poolRow:799，键 providers.js:1893。今天的压闸只有两把：MAGPIE_AUTO 总闸（providers.js:1896–1897「whatever the memory says」，经 autoProvision 在 main.js:519 一起查），与两个既有的逐池控件——「install client」芯片（面板 main.js:817–825，rememberProvision(machine, current, null) 清本机选择）与臂式确认的「forget」芯片（:826–837，forgetPool providers.js:1405 丢该池 profile 与全机记录）——「过期重问」这件事没有。场景按真实分支写：已连接机器在记忆读点之前就走 connected 快路直连（main.js:517），记忆管的是 client 后来掉了的机器（providers.js:1892 注释自陈「the record is what remains if the client later goes missing」）——数月前选过「direct」，如今该机 client 掉了（state 回到 join/install），点池卡仍据旧记忆直连不再问，直到用户手动清该池芯片。**方向（需先裁语义）**：记忆附时间戳/版本、过期重问；或在既有逐池芯片之外加全局 all-pools 清除。这是决策包不是纯工程。

## 建议 6（低优先，挂起）：provision-launch 正则缝改结构化 —— 针对 R14、B11

poolProvisionArgv 以正则重解析 launch 腿 argv（providers.js:1980–1990，:1987），构造器与脚本之间是隐式字符串契约；失配时 provision 弹窗的注记行报错（catch 落 this.pvNote，main.js:1552–1555——弹窗关闭与终端拉起都在成功路径之后，可见性成立，但失败面是弹窗注记行而非供给终端）。方向：环境变量或参数文件传递。触 join 脚本契约，需 rig 重钉；除非近期动供给脚本，否则挂起。

## 建议 7（低优先，随建议 4 顺手）：过程侧段间数据流收紧 —— 针对 3.7 计弱耦合

managed 清单与 keys 解析提为段间唯一传递物加断言（旧报告同建议；锚点：清单收集 p1-install.sh:437 起、:496 收录，keys.json 解析与只增策略 :502–546）。rig 钉了 managed→keys 的 add-only 行为（scripts/rig/test.mjs:896–899：已有绑定不动、缺 keys.json 只加 toggle 绑定），但夹具只有一块 managed 布局——「绑定只落 managed 收录的布局」的排他性是从 p1-install.sh:534（唯一消费口 `for name in managed`）读出的代码行为，rig 未钉——这恰恰加强「managed 清单提为段间唯一传递物加显式断言」的必要；仅在动安装器（建议 4）时顺手做。

## 明确不建议（避免过度工程）

- **不把顶层矩阵强推成对角**：FR7/FR8 散布是横切 FR 固有形态；A1 收拢同意入口后剩余的 X 是「检查住在各入口自己代码里」的合理形态（software-mapping §3.4 第 3 行判散落检查为耦合、方向是收拢到单一入口；本条的立场是：A1 已把同意这支收拢，剩余 X 是否再造守护框架属维护者取舍，不是方法论结论）。再造守护框架是负收益。
- **不给 R1/R2 加运行时探测**：CLI 语义已被真机背书（R1→REVIEW T2/T8：真 claude 2.1.327 逐键复验；R2→codex 真机轮；Pass 80/81 的二进制取证对象是 ⚠ 机制与目录窗口，不直接背书 R1/R2），探测复杂度高于剩余风险。
- **不清 FOLD 死键**：旧 shared 键 provider-menu.fold 无害（main.js 已不读），迁移成本大于收益。
- **两项残余按挂起处理，未列即未裁**：authority 残余耦合 ③（gateway 支 FR11.4/FR11.5 目录读互为因果，计弱耦合）随 gateway 功能轮；R11（handoffAvailable 机缓存对实际通道状态结果不稳定）随建议 2 的出口签名重推导一并处理。

## 执行顺序

1（现在）→ 2（U2 实测 → 设计稿过目 → 实施）→ 3 与 2 同轮 → 4 单独一轮（7 随做）→ 5 待语义裁定 → 6 挂起。

## 裁定点

1. 建议 1 现在做吗？B6′ 走改文档（如实写截断）还是放开截断/加展开？
2. 建议 2 批准按「U2 实测 → 设计稿 → 实施」推进吗？
3. 建议 5 的记忆语义怎么定（或先挂起）？
4. 其余按挂车顺序走？
5. 建议 4 的无基线默认（首装按现行为改写并落基线副本）确认吗？
6. README.md:49（audit 许诺）与 README.md:121（逐机对确认许诺，均 zh 同行 + provider-menu/RECIPE.md:40/:34 孪生句）随建议 2 落地变真，还是先改口？launchPool 三口的 audit 缺口另裁：改口还是补真 audit？agent-menu/RECIPE.md:29 的携带机制句（收口或按对冲读法豁免）同裁；

## 裁定（2026-12-11，维护者授权按建议推进）

六项均按建议落定：

1. 建议 1 现在做，走**改文档**（如实写截断，不放开 slice(0,4)）；README 族用 scope 改法（推荐的前者：「用户旗标只经 args 行」，点名 mod 自建支）。
2. 建议 2 按「U2 实测 → 设计稿过目 → 实施」推进；(b) 在 4.1/4.2 两案间按 U2 结果裁定并按七口补定出口签名。
3. 建议 5 **先挂起**：记忆时效是决策包，语义（时间戳/过期重问 vs all-pools 清除）待专门裁定，本轮不动。
4. 其余按挂车顺序：建议 3 随建议 2 同轮；建议 4 单独一轮（建议 7 随做）；建议 6 挂起。
5. 建议 4 的无基线默认**确认**：首次安装、手写布局、无记录副本时按现行为改写，并在改写时落副本基线。
6. 四句许诺（README.md:49/:121 + zh 同行 + RECIPE.md:40/:34）**随建议 2 落地变真**，本轮不预改口；launchPool 三口的 audit 缺口方向按**补真 audit**，最终出口签名在 (b) 按七口定；agent-menu/RECIPE.md:29 句随同一轮收口变真。

随裁定同步落实：authority 变更请求 XR1–XR8 已按收敛记录落进 docs/axiomatic-design-analysis.md（运行中按 ADR #29 未动，运行后经维护者放行统一修；各条的核验依据见收敛记录同名条目）。
