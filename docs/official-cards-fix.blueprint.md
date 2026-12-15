# official-cards 修复轮 — Intent Blueprint(frozen 2026-12-15)

- 权威链:docs/official-cards-audit.md(§2-§5 发现、§7 顺序,psv 复核 81/1/3/0)→ 本 blueprint → rig pins(RED)→ 实现(GREEN)。
- 规范约束:docs/guide-harness.md + docs/guide-bus.md(已读;invariant 7 文案单一来源、failure mode 1 禁静默全局回退、seam 纪律、docs 同 commit、no delete-the-error)。
- 环境事实:旁邻 herdr-app checkout 已前进(3b155aa;sheet-tabs 两个 feature commit),fork pin 基线红 → stage 0 re-port。
- 验证面:`node scripts/rig/test.mjs`(唯一测试面)+ `node --check` 五文件 + twin byte-identity(rig 第一 pin)。无 opt-in gate 基建,内环直跑。
- 提交:分支 `fix/official-cards-legs`(master 出枝);docs 与其代码同 commit;不 push。

## Contracts(frozen — RED pins 即其机器形态)

1. `cardNote(card, app)` 新增 reason 词 `not-on-device`(claude):句子对齐上游语义("绑定的账号不在这台电脑上"——加进授权中心或到有它的机器上启动)。两个 UI 面已统一走 cardNote,无需改。
2. `crossSourceClass(card, app)` 新增返回值 `"official"`:official 腿卡(card.official ∈ plain/account-dir/live-home)一律 `"official"`,**先于** codex 分支的 `launchable === false → "manager"` 短路(official 卡零携带,永不 manager-anchored;not-current 的拒绝交还给 launchArgv 的 rotation throw)。
3. 新导出 `officialSessionRoot(card, app, machine)` → 绝对目录 | null(null = 走默认家):claude account-dir → 解析后的账号 config 目录;codex live-home → ccOverrideDir 结果;其余 → null。migrate.js 的落盘根随它走(AC9)。
4. `ccOverrideDir(machine, key, fallbackName)`:读到的 override 值按上游 `resolve_override_path` 语义展开——原样 `"~"` → home;`~/` 前缀 → home 拼接;其余(含相对路径)原样。
5. UNSET 镜像上游 17 名(login.rs:38-58 @3f1e6f309c6e;mod 现有 14 名 + `CLAUDE_SECURESTORAGE_CONFIG_DIR`、`CLAUDECODE`、`CLAUDE_CODE_ENTRYPOINT`)。rig pin 字面列表(注明出处)。
6. `codexLiveLogin(machine)` 读 ccOverrideDir 解析目录下的 auth.json(与该次启动 pin 的 CODEX_HOME 同家);无 override 时行为不变(默认 ~/.codex)。
7. claude official account-dir 腿四形(启动时、启动机上;readProviders/applyOfficial 的 sync 形状不变,只放宽 key 正则):
   - key 段安全:`/^[\w.:-]+$/` 且拒绝 `.` / `..`(单段路径安全);解析出的 local_id 必须过上游 `valid_local_id`(32 位小写 hex)。
   - 解析:`~/.cc-switch/claude_accounts.json`(启动机)→ key → local_id → `<home>/.cc-switch/claude-accounts/<local_id>/config`;表缺/key 缺/local_id 非法/目录缺 → throw `not-on-device` 句(cardNote 同源词)。
   - ① 目录有可检登录(`<dir>/.credentials.json` 存在)→ pin 目录;② 目录无此可检信号但默认槽身份 == key(读 `<home>/.claude/.claude.json`,旧机回退 `.config.json`;oauthAccount.accountUuid + organizationUuid → `${uuid}:${org ?? ""}` 严格相等)→ plain(不 pin);③ 其余 → pin 目录(登录流预期,RECIPE 注明);macOS 钥匙串不可探,①在 macOS 退化为不可检——RECIPE/ADR 记录该降级。
   - cross 机:全部探测在启动机(`machine`)上;read 时(src 机)形状判定不改。

## AC → rig pin 映射(RED 先行)

| AC | 行为 | rig pin |
|---|---|---|
| AC0 | provider-menu-tabs = 新 factory + 声明 delta(语义不变:overlay target 换 agent-menu + findPm/Providers 按钮 + pmNode 三替换);my-tabs 锚 pin 绿;rig 全绿基线恢复 | 既有 fork pins(DELTA/SUBS 更新为新 factory 拼写,语义条数不变) |
| AC1 | 真形 key `<uuid>:<org>` 的绑号 claude 卡 pin 到 `<home>/.cc-switch/claude-accounts/<local_id>/config`(local_id 来自 claude_accounts.json,绝不出现裸 key 进路径) | fixture:colon-key 行 + accounts.json + 账号目录树;argv 断言含 local_id 路径、不含裸 key |
| AC2 | key 不在 accounts.json / local_id 非法 / 目录缺 → launch throw not-on-device;cardNote(claude) 渲染同句 | fixture 三变体;argv 构建 throw 断言;cardNote 断言 |
| AC3 | 默认槽身份 == key 且无可检目录登录 → plain 腿(argv 无 CLAUDE_CONFIG_DIR) | fixture `.claude.json` oauthAccount 匹配;argv 断言无 pin |
| AC4 | 目录 `.credentials.json` 在 → pin;目录在、无登录信号、默认槽非它 → pin(③) | fixture 两变体 argv 断言 |
| AC5 | UNSET == 上游 17 名集 | 字面列表 deepEqual pin |
| AC6 | ccOverrideDir tilde 展开:`~`/`~/x` → home 拼;其余原样 | 纯函数三变体 |
| AC7 | codexLiveLogin 读 override 家的 auth.json | fixture override 目录 auth.json;默认家-only 时 false |
| AC8 | crossSourceClass:official 三 app → "official";not-current official codex ≠ "manager" | 纯函数断言 |
| AC9 | migrate 落盘根随卡腿:codex official+override → `<override>/sessions/…`;claude account-dir → `<dir>/projects/<slug>`;keyed 卡不变(default) | officialSessionRoot 纯函数断言 + 既有 recodeCodexMeta pins 保持绿 |
| AC10 | 回归地板:既有全部 pins 不删不弱化;twins 一致;五文件 node --check | rig 全绿 + 既有 ok 行逐条在 |

## files_touched

- stage0(port):agent-menu/mods/provider-menu-tabs/main.js、scripts/rig/test.mjs(DELTA/SUBS)、(必要时 my-tabs)
- RED:scripts/rig/test.mjs(追加 AC1-AC9 pins,先红)
- T1(GREEN,providers.js 唯一写者):providers.js ×2(cp 同步)、RECIPE.md ×2(官方腿段)、DESIGN.md ADR、README 官方卡 bullet
- T2:UI 门与文案:agent-menu main.js、provider-menu main.js(borrow 对话框 official 分支 + 门跳过 + advisory 抑制)、RECIPE.md ×2(跨机携带段)
- T3:C1:migrate.js(落盘根随 officialSessionRoot)、RECIPE.md ×2(session copy 段)
- T4:REVIEW.md 轮次行、docs/official-cards-audit.md 状态注记

## 调度(同文件互斥)

stage0 → RED → T1 → (T2 ∥ T3) → 聚合(全 rig + 语法 + twin)→ 外环 code-reviewer(blueprint diff 双线)→ T4 → 分支提交。

## 修订(blueprint revision channel)

- 2026-12-15 AC11(T1 披露,经维护者流程并入):**F9 — keyed codex 腿读死默认家。**keyed codex 腿的 liveText 读(`.codex/config.toml`)与 `CODEX_HOME` pin 硬编码默认 `~/.codex`,无视 `codex_config_dir` override;上游对每次启动 pin 管的目录(codex_terminal.rs:90-100)。无 override 时行为不变(ccOverrideDir 回退默认,既有 keyed pins 全不受影响)。pin:override 设置下 keyed argv 的 `CODEX_HOME` = 展开后的 override。文件:providers.js ×2 + rig。RECIPE 未钉默认家拼写,无需改。
- 2026-12-15 **契约 7 勘误(外环评审 Finding 1,已修)**:本 blueprint 把默认槽 profile 误写为 `~/.claude/.claude.json`——上游 `Slot::global_config`(store.rs:51-61)读**家根 `~/.claude.json`**,且 `~/.claude/.config.json` 非空时**优先**;实现、夹具、ADR 曾照抄 blueprint 成自证绿。已改探测顺序 + 夹具迁家根 + 先例钉(legacy 非空命名他号→③/被命名者→②)。教训入账:夹具编码实现的假设时,pin 不再对 oracle 负责——跨树 claim(此处 C80 只核了 legacy 路径、未核 modern 路径)必须在 blueprint 冻结前对源文逐字核。
