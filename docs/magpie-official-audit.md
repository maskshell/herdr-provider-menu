# magpie panel 的 provider 列表:official(login-backed)卡的显示与行为 — review

- 日期:2026-12-15
- 对象:magpie/gateway 视图下各 harness 节的 provider 列表(`panelRows` 的 pool 分支),login-backed 卡(本仓语境的 "harness official" 对应物)在同机/跨机的显示与行为。
- oracle:mod 源(provider-menu,双包 providers.js 字节一致)+ magpie checkout `~/dev/ws-ai/magpie` @ `0c7e192902aa` 抽查锚点 + rig 钉(:2899-2938)。
- 相关文档:docs/magpie-auth-kind.research.md(auth-kind 判别的研究与落地方案,F1-F15/plan 1-6)、docs/arch-magpie-source.md(§5 密钥纪律、§7 五状态)、guide-bus.md。

## 0. 概念映射:gateway 面的 "harness official" ≡ login-backed provider

magpie 的 provider 可以是**宿主自身签入的 agent**(宿主的 ChatGPT/Codex/Claude 订阅)或 keyed provider。签入事实由 magpie 派生(`Account *Account json:"-"`,"derived, never stored",provider.go:941-943),管理应答按 `omitempty` 下发 `account` embed(gui/providers.go:680、1459-1470:Agent、Name/Icon、Logins(plan/seen,无密钥——logins.go:45 "remembered subscription account, without its secrets")、WSL,插件 provider 改写 Agent/Builtin 为自己的 id)。mod 侧:

- 读取:`poolCards` 把管理应答条目**原样**作 payload(providers.js:1896-1903)→ `payload.account` 零成本在手(F4)。
- 显示:panel 行 "login" 标签(main.js:614,`p.kind === "pool-provider" && p.payload?.account`);agent-menu 子行 "login"/"gateway" 标签(agent-menu main.js:291-293)。
- 行为:`launchPool` 在 model 已 pin 且 `payload.account != null` 时置 `info.loginBacked`(:2271,模型门保句子不悬空),panel notice 渲染宿主配额句(main.js:562)。
- rig 钉:account+model → true;组卡/keyed/无模型 → 无(:2899-2938,twin 门 :2938);panel 句子源钉(:2937)。

与 cc-switch 面的 official(category=official,CLI 自身登录)同构:**身份是宿主的登录物,卡本身零身份材料**;差异是宿主登录活在网关主机而非启动机,配额永远落在宿主。

## 1. 显示面

- **列表 harness 无关(D3)**:同一份 pool 卡(provider 卡 + 路由组卡)出现在每个 harness 节;点击的 app 决定启动腿(claude env 卡经 harness launch、codex `-c` 覆盖、grok scratch-home BYOK)。current 恒不显示(pool 卡规范化硬编码 `current:false`,网关面无 current 概念,providers.js:2515-2518)。
- **标签不对称(文档化)**:panel 只在 account 卡显示 "login",其余 pool 卡无标签(panel 有 source 选择器,"gateway" 标签是冗余);menu 混合来源语义用 "gateway"/"login"。两处 RECIPE(:18/:11)各自成文。
- **缺席安全**:旧网关(9174a6510,2026-09-23 前部署)、keyed provider、组卡 → 无标签无句子,渲染与 v1 相同(absence-safe,F5/plan 4;rig 钉三方向)。
- **组卡**:永不 login(组无 account);一个组一张卡,回答 auto/<model>。
- **menu 面(popup)**:menu 无 provision 对话——未连机器的点击给转介句("open the Providers panel and click the card to provision it",agent-menu main.js:152),provisioning 是 panel 专属;menu 有**失败** note 面(launchNote,agent-menu main.js:433)而无成功 notice(宿主配额句因此不存在,popup 关闭)——行标签是静态事实,句子是 panel 专属;menu 无 Windows 预门(panel main.js:526-530 在 provisionState 前有 windows 对话框,menu 直接跑 provisionState——Windows 目标上用户看到的是 P4 网络句或裸 exec 错误,非解释对话框)。文档化。

## 2. 同机行为

- 点击 → `provisionState`(P4→P1→P3→P2 链,blocking-cheapest 先:网关端点可达(以 launch key 问)→ magpie CLI 在 → loopback 网关列本 pool 命名空间 → 连接记账表 `localJoined`(ANSI 剥离 + slug 整词 grep,兜底非 daemon-resident 的 join)→ action `none`(直启)/`join`/`install`/`blocked`(P4 败,detail 带边界句)。
- `launchPool` 腿判定(D4 二元):loopback `127.0.0.1:3425` ping + 以 **launch key** 问 `/v1/models` 且列本 pool 命名空间 → **loopback 腿**(本机网关,本地 usage/路由);其余(loopback 无答/别家网关/陌生人占口)→ **direct 腿**(断言端点,零安装),localJoined 提供诚实的 note("client has X joined but loopback did not confirm")。
- 模型 pin 自**目标目录**(`gatewayModels`,leg 决定拼法:loopback 是 client 拼法 `<poolId>/…`、direct 是 pool 拼法),/model lineup 全目录、点击卡的目标行置顶、built-in 替换(网关后 built-in 名 404)。
- notice:`launched on this machine's own magpie gateway`(loopback)/ `launched direct against <endpoint>`(direct)+ pin 或 "/model … inside the session" + login-backed 句。
- 失败诚实:五状态句(unreachable/invalid-key/not-admin/allowed-ips/no-curl)+ 版本不符句(unwrapList 形状)+ 网络边界句("the mod does not configure networks")+ 每腿守卫句(RAM/temp handoff 缺失:"no RAM or temp handoff on this machine — the gateway key refuses to ride argv",providers.js:1987/:2183/:2429;Windows backstop :2253-2254)——都如实落在 blocked 的 "Launch failed:" 行(main.js:1871-1872)。

## 3. 跨机行为

- 同一 provision 门跑在**目标机**:未连 → provision 对话框(install-and-add vs direct-once,per machine×gateway 记忆 MAGPIE_OK{choice, client 快照},provisionFresh 在 client 出现/消失翻转时重问,建议 5 上下文绑定;master 开关 MAGPIE_AUTO 缺省 on)。
- provision 终端(install + `magpie provider add remote-magpie "$PMK" url=… id=<pool>`):官方 installer、y/N 同意、join key 晚读($PMK,recorded argv 只留引用)、additive(id 命名空间,已有 pool 不动)、join 失败不留字不启动(head's trap 双文件扫尾)、**终端以启动 agent 收尾**——但收尾启动的腿在 join 前**冻结为 direct**("compose the launch leg FIRST",main.js:1586-1589:此刻 provisionState 刚判定 loopback 未确认本 pool → direct 腿烤进 argv;首会话的 usage/归因走 direct,loopback 腿从下一次点击开始,见 F-ζ);成功后追加 consent-gated 的 `magpie daemon install` 提议(751820e,常驻服务,失败不阻断启动)。
- **pool 卡永不携带**(D4/D7 "pool" 类):payload 在目标重合成,target 的 catalog 是唯一事实 → borrow 对话框/凭证携带条款对 pool 卡不适用,provision 对话框是其跨机对应物。audit 约定 src=""(凭据来自面板主机 profile):跨机 → `{settings:null, servers:null}` → findings 空 → auditNote 空(pool 无路径槽可走,如实)。
- claude 腿的 launch key 在 settings blob 走 handoff($s),不在 argv;codex/grok 腿 $s/plantSecret 同纪律。admin key 只在面板主机执行读(`poolCards` void machine,security round)。
- **host-quota 腿机不变**:配额永远消耗在网关宿主——同机(host=本机)与跨机(宿主是别机)同一句、同一事实。跨机时句子仍诚实,但见发现 F-α。

## 4. 登录可判性(gateway 面,对应 cc-switch 审计 §6)

- **presence(有没有宿主登录)**:可判,且是**声明级**——标签来自管理应答的 account 字段,magpie 派生自其当前签入(`Account` 只在找到已存签入时被置,logins_on.go:194-196;签入消失 → 下次派生为 nil,间接支持——无显式登出清位行)。随读新鲜,非 mod 侧缓存判断。**标签消失的节拍(G3)**:magpie 视图无手动刷新(refresh 按钮仅 cc-switch 视图渲染,main.js:1844),重读只发生在 space 换机(main.js:1797-1803)、面板从隐藏显现(:1824)、pool/source 签名变化(:1834-1835)——闲置的 docked panel 上,宿主登出 indefinitely 不可见。
- **validity(登录是否有效)**:不可判——mod 不可判,magpie 自己也只在请求时才知道(派生字段只表示"有签入");过期在 call time 以网关错误显形。
- **usage 端点**(/v1/magpie/limit,launch key,quotas 开时):只给 launch key 自身用量,不反映宿主账号健康(poolStatus:usageOn)。
- **显示契约现状正确**:句子只说"配额消耗在宿主",不宣称有效——与 cc-switch §6 的"presence 级事实 + 不做 validity 宣称"一致。✓

## 5. 发现(按用户可见度排序;无 Blocker)

- **F-α(display,medium)— 跨机 pool 启动的 notice 机器歧义。**`doPoolLaunch` 的 poolNote:loopback 腿说 "launched on **this machine's** own magpie gateway"(main.js:560-561)。跨机点击(面板在 A、活动空间在 B)时该网关是 **B 的**,而句子的 "this machine" 从面板读者的视角指向 A——且 pool 卡的 audit 恒空(findings 零),auditNote 不补机器名,整个 notice 无任何机器命名。direct 腿点名端点尚可,loopback 腿是主动误导方向。建议照 auditNote/官方卡 crossNote 先例:跨机时点名目标机("launched on <dst>'s own magpie gateway")。rig :2937 的句子源钉不受影响(句子本体不变,机器名是宿主词)。
- **F-β(display,medium-low)— family-fit 渲染 staged,login 卡不显示背书族。**`account.agent`/`builtin`/`WSL` 三者已在 payload(研究文档 F2,本仓数据在手)但两 UI 都不渲染(grep 双包渲染代码,WSL 零命中):宿主 codex 登录背书的 provider 在 Claude/Grok 节同样显示 launchable + "login"。行为上可用(网关翻译协议),诚实度上"这张卡背后是谁的登录"未显示——研究文档 plan 6 已 staging("本族正常、他族 dim"),维持挂账,建议下一轮与 §7.5 登录态显示同批。
- **F-ζ(display/copy,medium-low)— provision 对话文案对首会话过度承诺。**install/join 两臂都承诺 "the launch then runs on a local gateway: usage visible, failover configured"(main.js:1639-1640),但终端收尾的启动在 join 前合成腿(main.js:1586-1589),**首会话走 direct**:usage 不在本地网关可见、归因按 direct(恰是 F-α/F-ε 的轴);loopback 腿从下一次点击才开始。修法:文案补"从下次启动起"(或收尾启动前重解析腿)。
- **F-γ(记录确认,low)— grok pool 腿 api_backend 生产恒 chat_completions。**`gatewayModels` 固定 UA `claude-cli/herdr`(:2021),而 api_types 仅对 cursor 类 caller 下发(研究文档 C5 已证)→ backends 映射生产为空 → providers.js:1259 的 responses 判定恒假。机制 fixture 证明、生产空表,研究文档已标注 "production-light"——非新发现,确认其仍未变,与 C5 的修法(网关无条件下发 auth_kind/backends)同解。
- **F-δ(privacy/disclosure,low)— account embed 随行缓存持久化。**payload 原样含 User(email 类)与 Logins(plan/seen),随 panelRows 进入 shared() 行缓存持久(研究文档 F3 现势披露:"ALREADY persists … today");渲染从不输出 user ✓;"user-free storage trim" 在 plan 6 staged。挂账确认。
- **F-ε(disclosure,low)— loopback 归因聚合未披露。**F15:loopback 腿下远端网关把机器的 magpie 凭据当 caller,usage 行按机聚合(本机 usage 行 origin "local"、无 caller 身份)。多机用户在网关看 usage 时"谁耗的"按机聚合这件事没有任何用户可见文案(notice/RECIPE 均未提)。建议 RECIPE 补一句或并进 F-α 的机器命名。
- **F-η(disclosure,low)— pool id 冲突静默重源。**connectDialog 的 save 以 profile.id 为键(main.js:1679),同 id 二次连接**静默替换**——卡与 login 标签重源到第二网关,第一网关从 picker 消失;而 provision 记忆**不清扫**(对比 forgetPool 全机清 MAGPIE_OK,providers.js:1815-1825),旧机器的记忆被绑定到新主机的同一 id 上。唯一披露是字段 hint "reusing an existing id updates that profile"(main.js:1707)。建议:替换时提示 + 随替换清扫 provision 记忆(或至少文档披露)。

## 6. 安全面复核(无发现)

admin key 不出面板主机(poolCards/panel-host exec);launch key 全链 handoff($s/$PMK 晚读,argv 永无值);poolPing 无密钥探测;provision 终端 consent-y/N + head trap 扫尾;失败面五状态齐全、网络边界句在场;旧网关/keyed/组卡缺席安全。

psv 全量枚举补证(M057):mod 对网关的读恰为 mgmt providers/routing-groups(admin key,:1888/:1890)、`/v1/models` ×4 caller(launch key,:2123/:2145/:2358/:2370)、`/v1/magpie/limit`(launch key,:2540),外加 poolPing 的无密钥 `/v1/models` 探测(:2104)——与上文逐项一致,无第五个读面。

## 7. psv 状态(2026-12-15)

psv 单管线(extraction → fetch → per-claim verdict):**M=74 → 74 verified / 0 refuted / 0 narrowed / 0 unverifiable**(13 项解释性剔除:§5 修法建议与优先级排序、§0 跨面对照类比、§6 clean-bill 汇总等判断面)。oracle:MOD @ `e138a126bd6d` + MAG @ `0c7e192902aa` + 研究文档(in-repo)。记录:docs/magpie-official-audit.psv-record.md。

精化轮落笔:五处行号漂移修正(agent-menu 标签 :287→:291-293、宿主配额句 :552→:562、`current:false` 归一 panelRows:2410-2413→providers.js:2515-2518、F-α 句 :551→:560-561、F-γ 判定 :1169→:1259)+ 两处锚点收紧(payload 1896-1903、rig :2899-2938);§4 presence 句按 M055 精化(登出→nil 为间接支持);M057 网关读集合全量枚举并入 §6;M026 链记法即源注释原文(P4→P1→P3→P2,providers.js:2345-2353),编号歧义在源注释自身,文档不改。

审查轮(csr 同源切片,单轮 fresh-context doc-reviewer,2026-12-15):**ISSUES(6)——2 warning + 4 nit,全部为覆盖缺口,无矛盾;§5 排序与"无 Blocker"总判成立;F-α 的 rig 不受影响论断独立复核为真(rig :2937 钉的是宿主配额句子串,无断言覆盖 loopback 字面)。**九个候选面扫空(tray/其他面、死网关陈缓存、刷新/换机竞态、组卡 pin 边界、usageOn 显示、launchPool throw 路径等——详见判定:陈缓存卡可点击且点击得到诚实的 P4 边界句;pool 行机器无关,换机漂移自动重读)。落笔:F-ζ(provision 文案 vs 首会话 direct 腿)、F-η(pool id 冲突静默重源)升格入 §5;menu 面(§1)、失败句清单(§2)、终端腿冻结(§3)、刷新节拍(§4)、F-β 补 WSL 各按 nit 补全。warning 锚点经主控抽查命中(main.js:1586/:1639-1640/:1707/:1844、agent-menu main.js:152、providers.js:1987/:2183/:2429)。

修复落地(2026-12-15,audit-debts 轮):F-α/F-ζ/F-η/F-ε/F-β 已按 docs/audit-debts-fix.blueprint.md(冻结契约@0395a4a)落地——F-α 池句机器命名(poolLaunchNote 单一组合点+两腿注)、F-ζ 首启直连句、F-η 替换同意+provision 记忆清扫(sweepProvisionMemory)、F-ε RECIPE 用量条归因披露、F-β family-fit dim-not-hide(plan 6 落地,词表自由 own/other/any),连同 official-cards 审计 §7.5 的登录态显示同批;TDD rig 147/0(RED 52 钉→GREEN 145→外环 ISSUES(2)+5 nit→修复轮收敛),外环 errata 三条入 blueprint 修订节(enrichment 落点=readProviders 后置步/shape ③ 显示映射/codex materiality 谓词)。F-γ 仍在网关侧(修在 magpie 仓库的 Management 应答——api_types/auth_kind 无条件下发,非本 mod),照录不变;F-δ 的 user-free storage trim 仍随研究文档 plan 6 的存储工作暂存。
