# cc-switch official 卡的显示与行为审计(同机/跨机)+ 登录态可判性 — review

- 日期:2026-12-14
- 对象:`provider-menu`(docked panel)与 `agent-menu`(+ 弹窗)共享的 cc-switch provider 读判与启动路径;两包的 `providers.js` 逐字节相同(diff 已验),任一修复必须双侧落盘。
- 依据(oracle):上游源码 `~/dev/ws-ai/cc-switch/src-tauri/src/`(下称 cc-switch)与本仓 `provider-menu/mods/provider-menu/`(下称 mod)。所有行号以当日 checkout 为准。
- 方法:逐腿对照 cc-switch 自己的终端启动器(`commands/terminal_launch.rs`、`services/provider/codex_terminal.rs`、`services/provider/claude_official.rs`、`services/claude_account/*`)与本 mod 的 `applyOfficial` 三腿;DB 形状对 `database/`、绑定形状对 `provider.rs`。
- 复核(psv,2026-12-14):全量 per-claim 源文核验,M=85 → verified 81 / refuted 1 / narrowed 3 / unverifiable 0,见 [official-cards-audit.psv-record.md](official-cards-audit.psv-record.md);refuted 项(UNSET 集差)已并入正文 F8,narrowed 项已收敛措辞,oracle 版本 MOD@`f21cf71a8112`、CCS@`3f1e6f309c6e`。

---

## 0. 结论概览

official 卡(category='official')按隔离判定(docs/codex-grok-config-isolation.research.md)分三条腿:claude `plain`/`account-dir`,codex/grok `live-home`,绑号非 current 拒绝。腿的形状与上游终端启动器对齐;跨机零携带(安全形状正确)。但存在 **一个 Blocker 双缺陷(F1+F2):claude 绑号腿在真实数据上永不触达,且静默降级为默认登录**;另有一个今天就可触达的 copy×pin 错位(C1)、三处跨机文案失真、六个与 cc-switch 自身行为的分歧(F3-F8,含 psv 复核新发现的 UNSET 集差)、以及登录态"现状完全不能判断"的显示面空白。

---

## 1. 数据流与显示面(现状)

读取链:`readProviders`(mod providers.js:2547)按 `app_type IN (claude | codex | grok,grokbuild)` 查 providers 表,`category === "official"` 的行走 `applyOfficial`(providers.js:2530):

| harness | 绑号(meta.authBinding) | 未绑 | 绑号且非 current |
|---|---|---|---|
| claude | `account-dir`(pin `CLAUDE_CONFIG_DIR`) | `plain`(裸 claude + UNSET) | 仍可启 |
| codex | `live-home`(pin `CODEX_HOME`) | `live-home` | 拒绝 `not-current` |
| grok | `live-home`(pin `GROK_HOME`) | `live-home` | 拒绝 `not-current` |

绑定形状:`authBinding { source: "managed_account", authProvider, accountId }`(cc-switch provider.rs:657-661、480-503;DB json_extract 路径见 database/dao/providers.rs:69-72)。空 accountId = 跟随默认账号,cc-switch 与 mod 同样视作未绑(claude_official.rs:35-44 的 `.filter(!is_empty)`)。

显示面(panel main.js:582-604;submenu agent-menu main.js:280-288):

- official 卡**无任何视觉区分**:可启的 official 行与 vendor 行同渲染,仅 `current` 标签(DB `is_current`);不可启的 official 行是该面唯一的 official 特有渲染——dim + "cc-switch" 标签,点击出 rotation 文案(`cardNote`,providers.js:1636)。显示契约成文于 provider-menu `RECIPE.md:18`(agent-menu 对应 `agent-menu/RECIPE.md:11`)——"official 徽标"从设计上不存在。
- 面板上另有一个 "login" 标签,但只属于 magpie gateway 的 pool 卡(main.js:604,`p.kind === "pool-provider" && p.payload?.account`),与 official/cc-switch 卡无关。
- 登录态对 official/cc-switch 卡零显示(见 §6)。

## 2. Blocker:claude 绑号腿在真实数据上永不触达(F1+F2)

**F1 — accountId 含冒号,mod 的绑定正则永不匹配。**
cc-switch 的绑定存的是账号 key = `<accountUuid>:<organizationUuid>`(services/claude_account/identity.rs:36-38 `format!("{accountUuid}:{}", org.unwrap_or_default())`;claude_official.rs:3-4 "accountId 是账号 key";claude_official 测试用 `"acc:org"`,claude_official.rs:376-380)。mod 判绑定的正则是 `/^[\w.-]+$/`(providers.js:2532)——冒号不匹配 → **每张真实绑号的 claude official 卡被误读为未绑**,走 `plain` 腿:终端启动的是默认槽位 `~/.claude` 里当前的登录,而非卡名宣称的账号。静默身份替换;cc-switch 对同一张卡会 pin 目录或大声拒绝("账号不在这台电脑上",claude_official.rs:336-346)。rig 夹具未抓到:`scripts/rig/test.mjs:1132` 用的是无冒号的 `"a1b2c3d4"`。

**F2 — 即使正则放行,拼出的路径也错(id 空间混淆)。**
账号目录的段名是本机 local_id(32 位小写 hex,layout.rs:83-93 `new_local_id()`),不是绑定里的账号 key。key→local_id 映射只在 `~/.cc-switch/claude_accounts.json`(claude_account/mod.rs:34,57-64;该表"只在本机,不随云同步",mod.rs:11)。`config_dir_on_disk`(mod.rs:185-194)先查表再拼路径并 assert。mod 现拼 `claude-accounts/<accountId>/config`(providers.js:436)——对真实数据该目录必然不存在。RECIPE.md:18 的 "`claude-accounts/<id>/config`" 混淆了两个 id 空间。

**修复方向(两条都要):**正则放宽到允许 `:`(仍拒 `/` 与 `..`,对齐 layout.rs:97-120 的 assert 语义);pin 前在目标机读 `claude_accounts.json` 把 key 解析成 local_id,解析不到诚实拒绝(对齐上游 not_on_device),不静默 plain-start。

## 3. 同机行为(逐腿对 upstream 校验)

- codex `live-home`(providers.js:970-989):`CODEX_HOME` = `ccOverrideDir("codex_config_dir",".codex")`,`env -u CC_SWITCH_CODEX_API_KEY`。对齐上游每次启动都 pin 管的目录(codex_terminal.rs:17、96-99),override 键(settings.rs:700)与默认值(codex_config.rs:306-312)一致。✅
- grok `live-home`(providers.js:1207-1223):`GROK_HOME` = `grok_config_dir` override 否则 `~/.grok`,resolve 链 + Cursor-CLI gate。对齐 terminal_launch.rs:627-661 的 `grok_launch`;`grokbuild` 拼写与 DB 实测、app_config.rs:610 一致。✅
- 绑号非 current 拒绝:上游对 codex official 一律先切(codex_terminal.rs 测试 `official_card_needs_a_switch_first`,codex_terminal.rs:664-669),对 grok 甚至所有卡先切(terminal_launch.rs:635-645)。mod 只对绑号非 current 拒绝、理由(rotation-desync,research doc F7/F9/F10)更精确——有意分歧,成立。未绑非 current 的 official 卡 mod 放行(live-home),上游拒——research doc CORRECTION 已记为有意分歧;诚实边界:未绑卡对账号无宣称,live 登录即其语义。
- **F8 — UNSET 集差不等于上游(psv 复核发现,原审声称"同集"被 refuted)。**mod 的 UNSET 14 个名(providers.js:294-300,止于 `CLAUDE_CODE_USE_ANTHROPIC_AWS`);上游 `CLAUDE_ACCOUNT_UNSET` 17 个名(claude_account/login.rs:38-58),mod 缺 `CLAUDE_SECURESTORAGE_CONFIG_DIR`、`CLAUDECODE`、`CLAUDE_CODE_ENTRYPOINT` 三个。影响分级属解释面,但方向明确:第一个名指向 Claude Code 的凭据存储位置(身份相关面),后两个是 CLI 嵌套标记;official 腿与 keyed 腿的 env 卫生都应镜像上游全列表,尤其 rc 模式下 login shell 会重source profile,卫生名单以齐为准。

## 4. 跨机行为

官方腿全部零携带:`info.audit = carryAudit({settings:null, servers:null}, …)`(providers.js:431,981,1218)——argv 只含 env 卫生 + home pin。安全形状正确;行为语义:**身份 = 目标机自己的登录物**。

- claude plain / codex / grok → 目标机默认或 override 家;目标机没登录 → CLI 自己出登录流;目标机登录是别的账号 → 跑目标机的账号。面板对这一事实零披露(borrow 对话框只谈卡片来源与目标机,agent-menu main.js:340)。
- 绑号非 current 拒绝跨机同样生效——语义正确:卡名宣称账号 X,唯一安全的启动跑目标机 live 登录,拒得诚实。
- (F1/F2 修复后新增跨机面)claude account-dir pin 的是**目标机**的 `claude_accounts.json`/目录(providers.js:436 用 `machineHome(machine)`):账号未同步到目标机 → 登录流;F3 修复应带上此 case 的提示。

**跨机文案失真(三处):**

1. borrow 对话框(agent-menu main.js:342,panel 同构):"the credential (and any carried MCP definitions) travels via a transient per-user file" —— 对官方卡不实(零携带)。对话框按"跨机 ∧ 无 RAM 通道 ∧ 该 source>dst 对未记忆(BORROW_OK)"触发,不按卡的携带内容分形。
2. D7 vendor advisory(panel main.js:486-488):official 卡被 `crossSourceClass` 归 "vendor"(providers.js:2468-2489:official settings 为空,loopback 检查全空过)→ 跨到 gateway 机显示 "the carried vendor identity pins this session…"。官方卡什么都没携带,整句不成立。
3. magpie 目标上的 not-current 官方卡:`crossSourceClass` 对 `launchable === false` 返回 "manager"(providers.js:2471)→ 显示 manager 拒绝句(providers.js:1572-1575)——对 rotation 拒绝的 official 卡,理由完全错位。应先查 `card.reason === "not-current"` 给 rotation 文案。

**C1 — session copy × official pin 错位(今天就可触达)。**
`placeClaudeSession`/`placeCodexSession` 落盘到目标机**默认**家(migrate.js:503 `~/.claude/projects/…`;migrate.js:541 `~/.codex/sessions/…`),而 official 腿 pin override 家。copy + codex official 卡(目标机设了 `codex_config_dir` override)→ rollout 在 `~/.codex`,启动读 `<override>/sessions` → resume 找不到会话,静默降级为"带 prompt 的新会话"。claude 侧今天被 F1 掩盖(绑号卡走 plain 恰好同家),修 F1 后暴露;修 F1 时必须一起处理(copy 按卡腿选落盘家,或该组合拒绝)。

## 5. 行为分歧清单(vs cc-switch 自身,按严重度)

- **F3 — claude official 腿缺上游的分支判定。**上游 terminal_account(claude_official.rs:321-348)是四形:①账号目录在盘且有登录(`dir_has_login`)→ pin 目录;②目录无可用登录但账号在默认槽位(`is_live`,切卡时移进去的)→ 不 pin,用默认目录;③目录在盘、无登录、也不在默认槽位 → 仍 pin 该目录(Claude Code 会在里面出登录流);④账号不在本机(`config_dir_on_disk` 为 None)→ 拒绝(not_on_device,claude_official.rs:334-347)。mod 无条件 pin:恰好与③一致,但②与④行为不同——在 cc-switch 切到绑号卡(登录进默认槽)后,herdr 点同一张卡 → pin 到可能无登录的目录 → 登录提示,上游同点击直接进已登录会话;账号不在本机时 mod 静默 plain-start(F1 现状)或 pin 空目录(修 F1 后),上游拒绝。
- **F4 — `~/` 形式的 override 不展开。**cc-switch 读 override 经 `resolve_override_path` 展开 `~` 与 `~/…`(settings.rs:1228-1244);mod 把原始字符串 single-quote 进 `export CODEX_HOME='~/…'`(providers.js:982-983,1219;shellQuote :97-99,文件内无 tilde 展开代码)→ tilde 不展开,pin 静默失效指向字面 `~/…` 新目录。需用 `machineHome` 展开。
- **F5 — `claude_config_dir` override 未读。**cc-switch 也有 claude 家 override(settings.rs:695-696 字段;:1429-1432 match 臂),且设了它官方卡**不切默认槽**——这条是代码强制的:`snapshot::blocked_reason` 返回 `"overrideDir"`、`active()`=false、`switch_login` 早退(claude_account/mod.rs:102-107;claude_official.rs:8、97-99)。mod 的 claude plain 腿不读它 → 设了 override 的机器上裸 `claude` 读 `~/.claude`,非 cc-switch 管的家。
- **F6 — `codexLiveLogin` 读错家(keyed 腿)。**`requires_openai_auth = liveLogin ? "true":"false"`(providers.js:887)的 login 旗读**默认** `~/.codex/auth.json`(providers.js:941),同一次启动 pin 的 `CODEX_HOME` 却是 override 目录 → 设了 override 的机器上该对齐键(上游 live/project/codex.rs 的 requires_openai_auth 从磁盘登录算)用错输入。应读 ccOverrideDir 下的 auth.json。
- **F7 — "current" 只认 DB `is_current`。**cc-switch 的"当前"两层:settings 层 direct pointer 优先于 DB(settings.rs:1600-1623);router/proxy 模式下 InUse 另有 proxy route(mode/current.rs:16-24,56-64;上游 grok 终端门用 `Purpose::InUse`,terminal_launch.rs:631-646)。mod 的 SQL 只读 `is_current` 列(providers.js:2550-2551)→ router 模式下 "current" 标签与绑号非 current 门都可能和 cc-switch UI 的当前卡不一致。低频(纯直连无感),记为已知边界。

(F8 — UNSET 集差 — 见 §3,psv 复核发现。)

## 6. 官方卡"是否真实已登录"能否判断

**现状:完全不能。**mod 只读 DB 三样(category、meta.authBinding、is_current),不读任何登录物;"current" 是切换指针不是登录;UI 无登录徽标或文案。上游登录态的文件侧证据:

| harness | 证据 | mod 可达性 |
|---|---|---|
| claude 绑号 | `~/.cc-switch/claude_accounts.json`:key→{local_id,email,org,plan,rate_limit_tier,added_at}(明文 JSON,claude_account/mod.rs:40-64);账号目录 `.claude.json` 的 `oauthAccount`(上游认人就只读它,"不读凭据",snapshot/mod.rs:119-123;identity.rs:46-63;profile 读取在旧版机器上可回退 `<home>/.claude/.config.json`,同形、同样不读凭据,store.rs:52-60) | ✅ 全可读;正是 F2 修复要读的表 |
| claude 凭据本体 | Linux/Windows `.credentials.json`(FileStore);**macOS 在 Keychain**(snapshot/store.rs:123-135,service 名 = `Claude Code-credentials-` + CLAUDE_CONFIG_DIR 原串 NFC sha256 前 8 位,layout.rs:14-15、store.rs:69-73;macOS 上 FileStore 只是钥匙串失败的后备) | Linux ✅;macOS ❌(mod 侧探测需钥匙串授权弹窗,不现实) |
| codex | `<CODEX_HOME>/auth.json`(`get_codex_auth_path()` = 管的目录 + auth.json,codex_config.rs:314-317;tokens/OPENAI_API_KEY/last_refresh 形) | ✅;Keyring store 模式 auth.json 被删(codex_config.rs:1275-1286 "auth.json is never read and is deleted after a save";上游枚举另含 Ephemeral/Unknown,research doc F9 的 File/Keyring/Auto 是子集拼法、语义一致)→ 必须能输出"未知"而非"未登录" |
| grok | `<GROK_HOME>/auth.json`(grok_auth.rs:1,42;get_grok_config_dir 默认 `~/.grok`;refresh_token 存取与写回在 grok_auth.rs 内可见) | ✅ |

分三层回答:

1. **presence(有没有登录物)**:文件侧可判。绑号卡还能显示 email/plan(`claude_accounts.json` 现成)——比一个徽标更有用。
2. **validity(登录是否有效)**:文件在 ≠ 有效(token 过期/吊销;刷新在 CLI 进程里);macOS claude 凭据在 Keychain、codex 可能 Keyring,探测不可达。**"已验证已登录"在 mod 的进程模型里做不到;能做的是 presence 级事实。**
3. **显示契约**:未验证即说未验证——official 卡显示解析到的账号(email)或 `login unverified`,不发明绿色"已登录"。与失败面立场(DESIGN.md §4.5 honest hints)一致;目前 official 卡是显示面最沉默的一类:不标 official、不标绑号账号、不标登录未知。

## 7. 建议修复顺序

1. **F1+F2+F3 一起修**(同函数族):读 `claude_accounts.json` 解析 key→local_id;正则放宽(仍拒 `/`、`..`);按上游四形分支(pin 目录 / 默认槽位 → 默认 / 目录在盘无登录 → pin + 登录提示预期 / 账号不在本机 → 拒绝);rig 夹具改真实形状 `"<uuid>:<org-uuid>"`,补"账号不在表里"的拒绝测试。
2. C1:session-copy 落盘家随卡腿走(F1 修复解锁的 claude 组合 + 今天就存在的 codex override 组合)。
3. 跨机文案三处对齐官方腿真实携带(borrow 段、D7 advisory、not-current 在 magpie 目标的理由句)。
4. F4(tilde)、F6(读对家)、**F8(UNSET 镜像上游 17 名全列表)**小改;F5、F7 记为已知边界或跟进。
5. 登录态显示按 §6 第 3 条落:presence 级事实 + "unverified",不做 validity 宣称。

## 8. 状态(2026-12-15 修复轮)

§7 项 1-4 已实现(分支 `fix/official-cards-legs`;blueprint docs/official-cards-fix.blueprint.md,TDD:rig AC1-AC9 先红后绿,另有 stage0 fork re-port 与 AC11/F9 修订)。落地形态与本文的差异(经外环评审):F3 的 shape-② 探测按上游 `store.rs:51-61` 读**家根 `~/.claude.json`**(legacy `.config.json` 非空优先)——本文 §5 F3 沿用上游三分支/四形的表述不变,但 blueprint 契约 7 初稿曾误写 `.claude/.claude.json`,已勘误(blueprint 修订节);顺带证实 §6 表中"上游认人只读 .claude.json 资料"的 profile 路径即家根形态。§7 项 5(登录态显示)未在本轮,留作下一轮。real-machine 半场(Keychain/FileStore 变体、四形实机行为)未验证,RECIPE 照实标注。§7 项 5(登录态显示,§6.3 的 presence 级 + "unverified" 立场)已在同日 audit-debts 轮落地(docs/audit-debts-fix.blueprint.md;official 行携启动机登录态标签——解析 email / `auth present` / `no login on device` / `not on device` / `login unverified`,无 validity 宣称,rig 负钉护词汇),上文「未在本轮,留作下一轮」就此闭账。
