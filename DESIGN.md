# herdr-provider-menu — 设计

> **EN abstract**: a herdr mod that launches Claude Code under cc-switch-managed provider identities — one frozen identity per terminal, read statelessly from each machine's own cc-switch SQLite DB (`sqlite3 -readonly -json` over machine exec), launched as `env -u …×17 claude --settings <json>` with drop-blocking (live-only keys written `""`) and an always-written `modelPicker`. Phase 0 (panel) and Phase 1 (three-layer clone) are sandbox-verified. Reasoning, ADRs and evidence pointers below are in Chinese.

在 herdr 的 "start agent" 菜单里，为每个 harness CLI(先做 Claude Code)挂一个provider 子菜单：身份配置读自 cc-switch 的数据库，以 per-launch 方式在 herdr跟踪的终端里启动。**herdr-app 核心零改动。**

本文件是 2026-11 会话的完整收敛结论。证据索引见 §11，开放验证项见 REVIEW.md。

## 1. 目标与非目标

**目标**

- 在 herdr 里以任意 provider 身份启动 claude，终端是 herdr 跟踪的终端(OSC 7501 状态、agents 列表、通知照常);
- 不同终端不同身份并行，互不影响，不碰任何全局配置；
- 配置的管理、编辑、多机同步全部交由 cc-switch(用户已信任的托管);
- 远程机器上的 space 同样可用(读那台机器自己的 cc-switch 库)。

**非目标**

- 不做配置管理 UI、不做 profile 存储、不做任何同步(§7);
- 不改 herdr-app 核心(不提 PR;CONTRIBUTING.md 的态度明确：mod 能做的不收);
- 不复刻 cc-switch 的全局切换(live 槽位留给 IDE 等场景，本 mod 只做 per-launch);
- 不追求 Windows 首发(Phase 2)。

## 2. 总体架构与分工

```
┌─────────────────────────── herdr(本机窗口)───────────────────────────┐
│  my-tabs(克隆) ──打开──> agent-menu(克隆的 new-menu,含 provider 子菜单) │
│                                        │                               │
│                    exec("sqlite3", …, {on: machine}) ──读──> cc-switch.db │
│                                        │                               │
│                    run("tab.new", {argv: [env -u …, claude, --settings, …]})│
└────────────────────────────────────────│───────────────────────────────┘
                                         ▼
                          该 space 所在机器的被跟踪终端
```

三层各自的责任：

| 层 | 责任 |
|---|---|
| cc-switch(桌面版) | 配置唯一真身：provider 编辑、common config、WebDAV 多机同步、全局 live 槽位(服务 IDE/普通终端) |
| 本 mod(无状态) | 读(每机器自己的 DB)+ 合并 + 启动(per-launch argv) |
| herdr-app | 什么都不加；终端跟踪、失败 toast、agent 识别全是现成能力 |

**live 槽位语义(2026-11-19 核实)**:cc-switch 的"切换"就是把选中 provider写进 live 客户端文件(claude → `~/.claude/settings.json`;`services/provider/ live.rs:1-3` 只分发，写入引擎在 `claude_direct.rs`),DB 的 `is_current` 镜像它。所以**不走本 mod 的默认 claude 启动 = live 槽位的身份**——cc-switch 机器上就是`is_current` 那个 provider；本 mod 的行是"仅此终端"的覆盖，不动 live。独立目录(官方账号)与临时 `--settings` 启动模式不碰 live 文件。

**无头机缺口(2026-11-19 核实)**:cc-switch 是纯 Tauri GUI(`main.rs` 无 CLI子命令；`lightweight.rs` 是托盘模式，仍需图形会话)，无 CLI/无头模式。mod 只需DB **文件**、不需 cc-switch 运行，但无头机上"谁建库/谁改库"没有正主。**边界声明(2026-11-19):DB 的供给与同步归用户自行解决(cc-switch 官方 WebDAV 同步等)，不在本 mod 与 herdr 的业务范畴**;`seed-cc-switch-db.py` 仅为验证工具——按 `database/schema.rs` 的 DDL 从 spec 造单 provider 测试库(含 `id`/`created_at` 等全列；消费者只有 mod 的只读查询,读兼容即全部意义——GUI 打开兼容性 2026-11-20 撤验:seed 仅为验证工具,真库由 GUI/WebDAV 供给,无人会把 seed 库挂到 GUI 下)，不是正式建库方式；GUI 机改完拷库会漂移，同样不算正路。长期正解仍是给上游提 CLI/headless 需求(ccs 的存在即此缺口)。

**为什么核心零改动**(herdr-app AGENTS.md 三问，全否): app 不依它行动(只在启动瞬间机械传参)、不是只有 app 看得见(mod 用`exec`/`run` 即可)、mod 小心就能做对。属于 mods，即使代价是重复。

## 3. 读路径

- **DB**:`~/.cc-switch/cc-switch.db`(SQLite,WAL)。表：`providers(name, settings_config, meta, is_current, app_type, sort_index)`;common config 在 `settings` 表 `key='common_config_claude'` 的 JSON 里。
- **查询**(P0：面板 init + ↻;P1：子菜单展开时):
  ```sql
  SELECT name, settings_config, meta, is_current
  FROM providers WHERE app_type='claude'
  ORDER BY is_current DESC, sort_index ASC, name ASC;
  ```
  ```js
  exec("sqlite3", ["-readonly", "-json", db, sql], { on: machine })
  ```
 `machine` = 当前 space 的 `machine`(本机为 null)。`-json` 需 sqlite3 ≥ 3.33。 **零行时 `-json` 输出空串**，按 `|| "[]"` 处理。
- **缓存**:`shared("provider-menu.claude")` 存上次结果供秒开，照抄 new-menu的 `KNOWN` 模式(new-menu/main.js:27-39，含 `on`)。
- **sqlite3 依赖策略(已决定：方案 2)**：用系统 sqlite3；缺失时菜单显示提示行(macOS 自带；Linux `sudo apt install sqlite3`;Windows `winget install SQLite.SQLite`)。**不自带二进制**——留给真实分发需求出现时再议 (自带涉及 macOS quarantine/arch 矩阵/远程无效，REVIEW.md 记录了完整阶梯)。
- **schema 漂移**:cc-switch 改表结构则本 mod 的 SQL 失效，跟进修复是本 mod的维护职责(这是"配置管理交由 cc-switch"分工的固有代价)。

## 4. 启动路径

### 4.1 Claude(API 卡，本相位)

**启动契约(2026-11-19 用户确认)**：对齐上游 `open_provider_terminal`的 API 卡分支(`terminal_launch.rs:204-229` 的 `None` 路径)——env 清单前缀 + settings 投递(我们内联 JSON，上游临时文件)+ drops 挡键 +必写 `modelPicker` + `extraArgs` 显式追加；`skipPermissions` 仅显式给，绝不默认(严于上游的可选参数)。

```js
run("tab.new", {
  name: `Claude (${p.name})`,
  space: space?.id,
  argv: ["env", "-u", …UNSET, "claude", "--settings", JSON.stringify(settings), …extra]
})
```

- **settings 合并语义**(与 cc-switch 桌面版"打开终端"一致)：以 provider 的`settings_config` 为底，`meta.commonConfigEnabled` 为真且 common config 非空时，common **覆盖** provider 深合并。claude 的 `settings_config` 就是 settings.json 原文(provider env 块可直接承载身份)。
- **UNSET 列表**(env -u 前缀，防 rc 串扰；变量名是事实，清单全量镜像 cc-switch `CLAUDE_ACCOUNT_UNSET`，login.rs:38-58 @3f1e6f309c6e——2026-12-15 审计 F8 补齐后三名):`ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_BASE_URL` / `ANTHROPIC_MODEL` / `ANTHROPIC_CUSTOM_HEADERS` / `CLAUDE_CODE_OAUTH_TOKEN` / `CLAUDE_CODE_OAUTH_REFRESH_TOKEN` / `CLAUDE_CODE_OAUTH_SCOPES` / `CLAUDE_CODE_USE_BEDROCK` / `CLAUDE_CODE_USE_VERTEX` / `CLAUDE_CODE_USE_FOUNDRY` / `CLAUDE_CODE_USE_GATEWAY` / `CLAUDE_CODE_USE_MANTLE` / `CLAUDE_CODE_USE_ANTHROPIC_AWS` / `CLAUDE_SECURESTORAGE_CONFIG_DIR` / `CLAUDECODE` / `CLAUDE_CODE_ENTRYPOINT`。前置在 rc 之后(herdr 的 agent_argv 把 argv 放在交互 shell 的 `"$@"` 位)， 优先级正确。⚠ 优先级实测未做(T2)：若 settings 的 env 块能压过进程 env, UNSET 可简化。
- ⚠ **live settings.json 的逐键合并泄漏(2026-11-19 发现；修法已从上游拿到实测配方，T8 降为复验)**: `--settings`(CLI 档)优先级高于 `~/.claude/settings.json`(用户档)， 但合并是**逐键**的——live 文件里未被本 provider 覆盖的键会存活。上游 `terminal_launch.rs:1088` 注释原话证实前提："这个文件叠在用户级 `settings.json` 上：`env` 按键合并、顶层按键覆盖"。泄漏分两层：env 键 (如 live=GLM 的 `ANTHROPIC_MODEL` 泄进 DeepSeek 启动、auth 键名错位双活) 与**顶层键**(live 的顶层 `model`/`modelPicker` 同样逐键存活)。`env -u` 管不了：settings env 是 claude 进程内读档后自己 set 的。 **上游配方(`write_claude_config`，直接采用)**:
  1. `drops` = 切到这张卡时 live 会清掉的键 = live 有而本卡没有的键(launch 时 `readTextFile` 读 live，与合并后的 provider settings 做 diff， 零状态可算);
  2. drops 的 **env 键置 `""`** 挡住——"Claude Code 把空串当没设(2.1.314 实测：代理的占位凭据不再随请求发出，没配的档位回到内置模型)";
  3. drops 的**顶层键白名单置空**(仅 `model`/`theme`/`attribution`,T8 实测空值安全；2026-11-19 实机修订：枚举校验键写 `""` 会使**整个** settings 文件被弃——`autoUpdatesChannel` 事件，过程见 REVIEW Pass 8；其余 live-only 顶层键**继承**——机器偏好，继承即正确语义，且与上游实测 drops 窄集一致);
  4. **`modelPicker` 必须总是写**(整键按层级胜出，不写则路由/聚合模式的菜单漏进本终端，选了就把别家模型发给这张卡)——由卡的 env + 名称生成。

T8 剩余工作：在当前 claude 版本复验空串语义；T6 未暴露的原因：sandbox fresh home 无 live 文件。
- **明确不继承 ccs 的默认**:**绝不默认 `--dangerously-skip-permissions`**。extra 参数由用户显式给。
- **rc 遵从路线(2026-11-19 记录，考虑过、暂不取，有复评条件)**：让启动走 shell 函数/alias(如用户 `claude()` 内带 `--allow-dangerously-skip-permissions`)在 herdr 里机械可行——包装 shell 本就 source rc(`window.rs:114-118` "after their rc files")，挡路的只是我们自己的 `env -u` 前缀把 `claude` 放进了参数位。上游参考实现 = farion1231/cc-switch PR #9015(本仓作者提，open 待审)：**赋值前缀(`NAME=value … claude`)保持程序在命令位**使 alias/函数展开 + macOS 按 `.bash_profile` 存在与否选 `-lic`/`-ic`(修 #9013)；上游同期的产品答案是开终端弹窗的勾选框+参数框，launch-args 需求另见其 #2508/#9008。**不取的原因**：本 mod 的 UNSET×17 是 unset 型需求，赋值前缀只能 set——去掉 env 前缀则 `USE_BEDROCK/VERTEX/GATEWAY` 等认证路径开关(settings 挡不到)从导出环境漏入；字符串化 argv 则引号/注入面 + 逐词审计性全失。**复评触发**：若 claude 演进使 settings env `""` 可证覆盖这些路由键，env 前缀可退役，rc 遵从随之免费获得。
- **extra-args(2026-11-19 定；同日修订)**：静态参数(`--allow-…` 等)= **per-machine 持久 extras**:`shared("provider-menu.extraArgs")["<machine>|"""]`，面板 footer `args` 行常显 + 一键自绘 dialog 编辑(InputState/Input,shipped prompt mod 范式),shell-lite 引号分词(splitArgs)，面板与子菜单统一经 `launchArgv` 追加。曾同时引入 `env.workspaceFolder = SpaceInfo.folder` 注入，**同日撤除**——workspaceFolder 是用户的举例而非 mod 需求，动态 env 的通用机制是 rc 遵从模式；公开参考 mod 不携带未被要求的 env 注入，与"砍 Default 行/白名单挡键"同一原则(显式 > 环境暗示)。三种路线各有所长：上游 dialog = 每 session 自由(每次重打、装不下动态 env);shell rc 遵从 = 动态 env(藏 rc、要拆 env 前缀)；本设计 = 持久免打(不 per-session——dialog 架构留 `props.mode="launch"` 一态可补)。ADR"绝不默认"不变：extras 是用户的显式记录，面板与 argv 双可见。
- **rc 遵从启动模式(2026-11-19,opt-in)**：面板 `rc` 行每机开关。开启后 argv 变为 `env -u …×17 bash -[l]ic '<shellQuote 包裹的 claude --settings …>'`——命令串经 interactive shell 解析，**alias 与 function 都生效**(词向量只能带函数：alias 仅在解析期展开，参数展开产物不重扫——用户当年 alias→function 迁移的同因)。`-lic` 当且仅当该机存在 `.bash_profile`(PR #9015/#9013 的文件探测智慧);shellQuote = 单引号包裹 + `'\''` 转义，任意字节安全。**信任边界照实声明**:rc 模式下 profile 即信任边界——它先于 claude 运行，可重新 export 被 env -u 清掉的变量；rc 双 source(herdr 包装 + 内层 bash)通常无害。用户实形(两种等价，`command` 防递归，`$(pwd)` 在解析期求值——rc 模式下两者皆通):
  ```
  alias claude='workspaceFolder="$(pwd)" CLAUDE_CODE_ATTRIBUTION_HEADER=0 command claude --allow-dangerously-skip-permissions'
  claude() { workspaceFolder="$(pwd)" CLAUDE_CODE_ATTRIBUTION_HEADER=0 command claude --allow-dangerously-skip-permissions "$@"; }
  ```
  `CLAUDE_CODE_ATTRIBUTION_HEADER` 不在 UNSET×17，无冲突；本设计曾同日注入 `env.workspaceFolder`(SpaceInfo.folder)，后撤除——个例不应成为公开 mod 的静默行为，动态 env 的通用机制即本模式。默认关：公开参考形态保持词向量纯度，rc 遵从是显式选择。
- **token 暴露面(已接受)**:settings JSON 内联在 argv,`/proc/PID/cmdline`可见；静态存储始终只有 cc-switch DB 一份。本地可选后续(2026-11-19 升级为已验证配方):settings 临时文件 + 0600 + 退出即删——上游隔离终端即此做法(`terminal_launch.rs:342` 临时文件 0600 读完即删、`:1086` 含凭据文件 0600)，移植路径 = `writeTextFile` + `exec chmod 0600` + 包装 argv 在 claude 退出后自删(Phase 3，想收就收)。

### 4.2 后续相位

- **codex(Phase 2)**：已落地 → §4.6(2026-11-19，配方镜像上游 `codex_terminal`，纯 argv)。Windows 的 pwsh 验证仍在后续(T3)。
- **官方账号(Phase 3，可选)**:`CLAUDE_CONFIG_DIR` 指向 per-account 目录；仅本机(目录需存在于目标机)。隔离轴：API 卡只切**身份**(临时 settings， 世界共享)，官方账号才切**世界**(登录/钥匙串本来就该分)。
- **无逃生门的 CLI(grok 类)**：菜单显式拒绝行，绝不静默落到全局切换

### 4.3 开放决策(ADR-9 候选):identity(--settings)vs world(CLAUDE_CONFIG_DIR)

**此决策从未正式做过**:P0 选 `--settings` 是沿用 cc-switch 对 API 卡的机制分类，不是评估后的结论；T8 的逐键合并泄漏是让它重新开门的新证据。且先前"world 轴 = 会话/历史全分家"的描述**有误**——cc-switch 的账号目录(`claude_account/shared.rs`)实际做法：

| 内容 | cc-switch 做法 |
|---|---|
| skills/ commands/ agents/ output-styles/ plugins/ rules/ workflows/ | **目录符号链接**到默认 `~/.claude` 下同名目录 |
| projects/ file-history/ todos/ plans/(**会话历史**) | 同样**链接共享**("换账号后会话历史照样看得到") |
| settings.json | **镜像而非链接**：剥掉身份/重定向键(`CLAUDE_CONFIG_DIR` 等)，顶层三方合并(`.mirror-state.json` 记账号自己改过什么),`cleanupPeriodDays` 强制随默认 |
| .claude.json | 只镜像 `mcpServers`，补 `hasCompletedOnboarding`/`theme`(免重走引导) |
| CLAUDE.md | 一行 `@<默认 CLAUDE.md>` 导入 |
| 安全不变量 | 只链接**空**目录；绝不复制、绝不删用户文件 |

即真实语义是：**world 只分离 settings 权威 + 凭据，历史与全部用户定制经布线共享**。`CLAUDE_CONFIG_DIR` 本身只搬"配置根"(含 projects/plugins/ skills/CLAUDE.md…)，项目级(.claude/、CLAUDE.md、.mcp.json)与二进制不动； macOS 钥匙串按目录串哈希分槽。

**2026-11-19 二次核实(用户推测验证)**：「以此供应商打开终端」确实存在(`OpenTerminalDialog` → `commands/terminal_launch.rs:167` `open_provider_terminal`)，且 world 是**点击时运行时装配**：账号卡分支在启动路径里调 `sync_shared(&config_dir)` 接共享层。但**API 卡今天不走world**——分派为 `None` 分支：临时 settings 文件 + `--settings` + drops挡键，与我们 P0 同机制；官方账号卡才走 `CLAUDE_CONFIG_DIR`(且放**进程env** 而非 settings:macOS 钥匙串预取在进程启动即读，写 settings 的话前30 秒会用默认登录的令牌)。即上游的"隔离终端"是双轨：账号卡=world, API 卡=identity;T8 已有实测配方后，world 路线的紧迫性进一步下降。

**连接模式(直连 / 路由 / 聚合)对读与启动的影响**:`mode/` 为设备本地live-state + 直连/代理两模式；代理模式下 live 客户端文件写的是"契约" (`mode/contract.rs`：由路由供应商 + 本地代理地址决定；代理内切换只换上游，客户端文件不动)，真 token 只在 DB，经本地代理注入。对 mod:
- **直连**：无影响；我们即上游终端启动的语义。
- **路由/聚合**：我们读 DB `settings_config` 拿到的是**真实上游** → 绕过代理直连。对"终端绑死一个身份"语义上正确(不该跟着代理热切换走)，但失掉 failover、代理侧模型别名与用量统计；且**路由型 provider 的 settings_config 可能不是 env 形态** → 面板须识别并给提示行，不能瞎启动(REVIEW T10；判据硬化 2026-11-19:Accounts(Beta) OAuth 卡被上游限定非官方客户端必须走路由——结构性无 env 形态，拒启与灰显正确且必然)。无头机上代理模式整体不可用(代理活在 GUI 进程里),DB 直连路线反而更契合。

**同步场景的模式问题(2026-11-19 定，ADR-10)**：模式**不随同步走**——`live-state.json` 是"设备本地的(0600，不同步)"(`mode/state.rs`),WebDAV只传 DB 的 SQL 快照 + skills 包；DB 的 `is_current` 是**直连指针**，代理路由在 live-state(`mode/current.rs`:"两个当前，互相独立")。因此不存在"db 记着非直连模式"：同步机读不到模式，也无须读。**决策：面板恒为直连语义**——不是折中，而是 per-launch 固定身份的正确语义(代理热切换与单终端无关；failover 与固定身份矛盾；模型别名按上游配方写进卡自身env/modelPicker)。提示只留一处：settings_config 非 env 形态的行 → T10 阻断(mode=代理非阻断注记已砍——上游同场景无提示，对齐优先)。注：同步机上 `is_current` 徽标跟随源机器的直连指针，无害，文档记一句。**上游背书(2026-11-19 二次核实，本地 clone `~/dev/ws-ai/cc-switch` @ `6da70837`)**:v4 直连/路由/聚合三模式下「以此供应商打开终端」全部物化 DB 真实上游直连(`terminal_launch.rs:167/217/596-597/1089`;live 的 `PROXY_MANAGED` 被 drops 写 `""` 挡住，与本 mod T8 挡键同构)——ADR-10 与上游同构，非权宜，封板不再动。

**卡的可携性判据(2026-11-19 补)**：身份库 vs 路由表管"能不能当源";env 形与否管"能不能启动";**端点是否机器无关管"能不能跟着同步走"**——env 形+公网端点的卡完全可携；localhost 网关卡(magpie/litellm 类)需目标机有同服务，端点改写机器无关地址(局域网 IP/Tailscale 主机名)即可携；OAuth 账号卡与路由/聚合产物不可携(T10)。源机模式与可携性无关(mode 不同步、DB 无模式)。

**上游 asks 清单(2026-11-19 定，共三条，提 issue 时引本地 clone 源码行号)**:① API 卡走账号目录(= §4.3 选项 C；成了可删整个 T8 挡键机制);② headless/CLI(cc-switch 无 CLI，无头机的建库/同步缺官方通道，DB 供给现归用户自行解决，§2 已记);③ **可配置终端启动器**——上游「以此供应商打开终端」是固定终端清单、无自定义命令模板(`terminal_launch.rs:1142-1146` macOS / `:1499-1506` Linux)；成了 → cc-switch 可把隔离终端直接开进 herdr(`herdr-app do tab.new` 即现成落点)，本 mod 三层克隆可退位。

**选项**:
- **A(现状，已按此实现)**:`--settings` 身份启动 + drops 挡键/必写modelPicker(上游 `write_claude_config` 配方，见 §4.1)。mod 保持读+ 启动零状态。
- **B**:API 卡也走 per-provider world。结构性消灭 T8 与 auth 键名错位，且每 provider 可有自己的调优(超时/模型映射随端点走)。代价：mod 需建/维目录(writeTextFile + exec ln)，实质重造 shared.rs 的镜像状态机——违背"配置管理归 cc-switch"的分工。
- **C(推荐)**:A 先行；把 B 作为**上游需求**提给 cc-switch——账号目录的全套机制(layout/shared/identity)已存在，推广到 API 卡 provider 即可， 我们的 argv 退化为读 meta 里的目录路径 + `CLAUDE_CONFIG_DIR` 前缀，mod 仍零状态。若 T8 补丁失败/难看，再评估本地 B。


### 4.4 plugin / skills / MCP：遵从 cc-switch 的继承行为(2026-11-19 定)

上游对三者的管理与「打开终端」的继承行为，经代码核实：

| 项 | cc-switch 管理 | 存放 | WebDAV 同步 | 隔离终端里的行为 |
|---|---|---|---|---|
| **MCP** | `mcp_servers` 表，**按 harness 启用**(`enabled_claude`/`enabled_codex`/…每应用一旗，"复制到具体 harness"即此);McpService「重新同步到各应用」部署进各 harness 配置(claude → 用户域 `.claude.json` 的 `mcpServers`) | DB | ✅ 随 DB 快照 | 继承本机 `.claude.json` 现状(= cc-switch 部署结果) |
| **skills** | v3.10+ SSOT `~/.cc-switch/skills/`，安装记录与启用态在 DB,"按需同步到各应用目录"(部署进 `~/.claude/skills` 等) | SSOT 目录 + DB 记录 | ✅ skills zip 随同步 | 继承本机 `~/.claude/skills`(部署是 GUI 侧动作) |
| **plugins** | 直接管理 harness 自己的目录(`claude_plugin.rs` 写 `~/.claude/config.json`，支持 override 目录) | harness 本地文件 | ❌ 不在 DB，不同步 | 继承本机 `~/.claude/plugins` 等 |

**两条隔离终端轨道都不做 per-provider 选择**:API 卡轨道用默认配置目录 →整套 `~/.claude` 状态原样继承；账号目录轨道 mirror `mcpServers` + symlink skills/plugins 等目录(`shared.rs`)。即 cc-switch 语义里MCP/skills/plugins 是**机器级(按 harness)**的，不是 provider 级的。

**对 mod 的结论**：我们的启动与 API 卡轨道同构(从不碰`CLAUDE_CONFIG_DIR`,per-launch settings 只写 env/modelPicker/挡键)→ **遵从是自动获得的**——GUI 机器上，cc-switch 部署过什么，面板终端就继承什么。mod 不做任何部署(那是配置管理，归 cc-switch)；无头同步机的缺口(MCP 定义随 DB 到了、但没人把它部署进 `~/.claude.json`)与 live 槽位同属一个缺口(DESIGN §2 无头机缺口)，不由 mod 接管。

**实现状态**:`launchSettings`(live diff 挡键 + modelPicker)与`launchArgv`(live 读取，读不到→无挡键照启，同上游 warn-and-proceed)已实现于 `providers.js`,`check` 通过；E2E sandbox 实测见 REVIEW Pass 5。

### 4.5 失败面与 agent 识别

- sqlite3 缺失 / DB 缺失 / 解析失败：exec reject 或非零退出 → 菜单提示行(区分"装 sqlite3"与"先在 cc-switch 里加 provider")，不静默空列表。
- 启动后 2 秒内非零退出：herdr 现成的 launch_failure toast 兜底(window.rs:138),mod 不用自己报。
- argv[0] 是 `env`:7501 上报前终端显示 "program"+哈希色(programs.rs 的resolve 不认识 env),claude 起来后 `app` 报告优先，自动纠正。可接受， 无需 programs.json 条目。

### 4.6 Codex(API 卡，2026-11-19 Phase 2 落地)

cc-switch 存 codex 卡为 `settings_config = { auth: {OPENAI_API_KEY} | string, config: TOML 文本 }`，切换时把卡投影写进 live `~/.codex/config.toml`(键集 = floor.rs 的 FLOOR/EXCLUSIVE);`-c key=value` 与 config.toml **逐键合并、只改值不删键**，这是整个配方的约束源。代码组织：providers.js 以 HARNESS 注册表分派(claude/codex 各一个策略：classify/mergeCommon/launch)，共享管道(query/rcMode/extras/machineHome)作上下文，新 harness = 新增一个条目。

**配方**(镜像 `services/provider/codex_terminal.rs`):`env CC_SWITCH_CODEX_API_KEY=… CODEX_HOME=$HOME/.codex codex --no-daemon -c …`。路由表重写为 `model_providers.custom={…}` 且 `env_key=CC_SWITCH_CODEX_API_KEY`——**key 走环境变量不上命令行**(上游同款；`env_key` 还压得住 live 残留 bearer，且 codex 进程的 /proc/PID/cmdline 不含 key，比 claude 侧 argv 内联 token 更优，姿态见 §6)。`requires_openai_auth` 按 live auth.json 有无登录态现算(上游 `requires_openai_auth(auth, login)` 语义);`wire_api` 缺省 `'responses'`、`supports_websockets` 缺省 `false`。`--no-daemon` 来自 herdr programs.json 的 codex run 约定。CODEX_HOME 显式钉住，防 shell 导出改道；cc-switch 设置里的 override 目录不读，恒用 `~/.codex`(限制，本节已记)。卡的 TOML 用行级子集解析(表头/键值/行内表，值保留原文重渲染，免引号往返)。

**可启判定(白名单 = 上游 `codexHasOwnRoute` + key)**：非 official、带 key(auth 或表内 bearer)、自带路由表(base_url)、非 router-only(meta.is_full_url / api_format ∈ {openai_chat, anthropic} / wire_api=chat)。拒启原因入 UI 提示：official(跟 Codex 自身登录走，`-c` 换不动登录——用户实机观察到"official 无终端图标"即此因，非凭据缺失；上游 App.tsx:1643 只给 {claude, codex, agy, grokbuild, copilot} 五家注入终端按钮，pi/dsh 等无此按钮)/follows-login/builtin/no-table/no-key/router。

**live 残留中和**(镜像上游 Neutral 表):effort 两键→`'medium'`、verbosity→`'medium'`、supports_reasoning_summaries→`false`、review_model/subagent/memories 模型→卡 model；中和不了的一律拒启并提示"先在 cc-switch 切到这张卡"(model 缺、model_context_window、model_auto_compact_token_limit、model_catalog_json、路由表未覆盖键如 http_headers、live 选了 profile)。`experimental_bearer_token`(env_key 压制)与 PROXY_KEPT_CLIENT_KEYS(重试/超时三键)豁免。

**与上游的有意分歧**:① live 残留 `model_catalog_json`——曾为拒启分歧，2026-11-25 起按 [docs/arch-codex-catalog-synthesis.md](docs/arch-codex-catalog-synthesis.md) 合成单模型目录盖过(responses 路由含缺省、钉死 model、路由表覆盖齐全者；官方名且探针成功时镜像目标机 `codex debug models --bundled` 条目+第三方改写，其余回退中性模板；仍拒：selected profile、`model_auto_compact_token_limit`、跨机行内指针)；② BuiltIn 路由(裸选 ollama/lmstudio/bedrock)上游可直启 `model_provider=<id>`,mod 拒(本地 provider 场景罕见，拒绝语义诚实)。rc 模式与 extra args 通用机制对 codex 同样生效(launchArgv 统一分派)。

**验证**：上游 codex_terminal.rs 的测试夹具作 oracle 的纯函数冒烟(KIMI 卡 × PROXY_MANAGED live、http_headers 残留、keyless、context_window、subagent 跟随、profile 六场景全对齐，分歧②按上记落拒启；分歧①已改为目录合成，见 ADR 13);`herdr-app check` mod/agent-menu 双过。mac 实机 E2E 已过(2026-11-20 轮：子菜单/手风琴/official 灰显/DeepSeek 真应答/argv 回落形态复核)；T5 远端半场以跨机借库双向实证关账(Pass 44)。余：sandbox UI 半场(T6 惯例项)。

### 4.7 跨机携带的路径体检与 hooks 政策(2026-12-06,设计 docs/arch-carry-path-audit.md 经 bc 双环收敛)

跨机携带传的是**引用**不是实体:hooks 随卡的 settings blob 经 `--settings` 静默搭车,`hooks command`/`statusLine.command`/`apiKeyHelper`/`env` 值与 MCP 定义的 `command`/`args`/`cwd`/`env` 里的路径在目标机断裂,表现为目标机侧莫名的 hook 报错与静默缺工具。两项对策(全部 mod 侧,advisory 不阻断):

**hooks 携带政策**:跨机 launch 默认在 `claudeHarness.launch` 咽喉点(`launchSettings` 之后、一切 stringify 之前)`delete settings.hooks`;`provider-menu.hooks` 键(per-TARGET machine,与 mcp 同款)决定照带。跨机门取 `(machine ?? "") !== (src ?? "")`——**与 mcpContext 的 `src ?? dst` 故意不同**:MCP 要从来源库现读集合,null 来源无从读起;hooks 就在卡身上,null(迁移流的本机规格化,main.js) onto 远端 = 真跨机。同机与 agent-menu 常规窗口不触发;agent-menu 的展开→点击异机窗口同样生效(twin 保证),其无 inline 面(odp-agentmenu-surface deferred)。

**路径体检**:槽位定向 walk(封闭清单:hooks 各级 command、statusLine.command、apiKeyHelper、env 值、mcpServers 的 command/args/cwd/env;codex 侧仅携带的 mcp_servers——`notify` 从不随 launch 故不审,`model_catalog_json` 跨机已被拒不双报),分类器(absolute/windows/home/var/url/portable,起首匹配,shell 串按空白+`;|&'"()=` 界取 token,argv 元素整值),双机存在性批检(每机一条 `sh -c`,候选走 argv 词不进脚本文本,~/$HOME 按该机 home 展开,var/windows 恒 null,**失败恒 null 不 throw 进 launch**)。出参 `info.audit = {hooks: same-machine|stripped|carried|absent, findings[{where,kind,token,srcExists,dstExists}], counts}`;**剥离的 hooks 不产 findings(审计所见即所携)**,hooks 路径的点名在 Carry-over 对话框预览(carryPreview,所有可启卡的 would-carry 投影,无论开关)。env 纪律:findings 只报键名,值永不出现在 audit/note/UI。UI:mcp 行加 `hooks` 段;`?` 对话框更名 Carry-over(520×440)带 live 预览与政策句(合并语义 experiment-open,T7 实测前措辞从软);borrow 弹窗一行 launchAudit 投影句;两处 launch(doLaunch、迁移流)把 auditNote 汇入面板 notice——borrow-go 不写(borrow 的 go 闭包跑在随 closeOverlay 死亡的 overlay 实例上,写入不可达,旧 degraded 写入同命;披露在对话框内 audit 行、先于确认,D8 修订)。**工程事实**:mod overlay 是 ProviderMenu 的**新实例**(构造器按 mode 分支早退),面板实例的状态对它不可见——对话框的预览/审计行必须在自己的构造器里用自己的 cx spawn(src 读 shared(SRC));面板侧 openOverlay 之后挂 spawn 永不渲染(沙箱坐实)。

**验证**:rig 86 组(分类器逐类、token 边界、槽位清单+env 键不现值、checkPaths 三态、hooksState 门含 null-src、剥离三态走真 launch 路径(shim 可注入 shared 存储,缺省行为字节等同)、absent 分支、launchSettings 纯度(D2 缝)、carryPreview/launchAudit 对最小种库、twin 字节等同);`herdr-app check` 双包;沙箱走查(hooks 开关渲染/翻转/重启持久,Carry-over 对话框全句+预览落 same-machine 诚实句)。余:真双机 E2E(坏路径 fixtures)与 `--settings` hooks 合并语义的一次性测量(T7 用户轮,沿 ADR 13 先例标记待办)。

### 4.8 Sheet 改版兼容(2026-12-07,设计 docs/arch-sheet-compat.md 经 bc 双环收敛)

herdr-app 0.1.20 替换出厂 main 的 tab 栏(tabs → sheet-tabs,配套 sheet-side;出厂 mods 两代并存)。破损面只在 0.1.20 新装(创建克隆 locate 不到 tabs 块即拒;接线 walk 只认 tabs→my-tabs);已装老克隆不受影响(tabs mod 在厂,sync_layouts 不碰非出厂名,升级机制只管出厂名用户——default-layout-upgrade.ts 断言全部围着 shipped main 转)。**双 id 双形态**(odp-rename 用户裁定):新增 `provider-menu-tabs`(出厂 sheet-tabs 的一行语义分叉:tab-new 回调 openOverlay new-menu→agent-menu;整文件夹含 sidebar.js),`my-tabs` 冻结保留(老装机零迁移);两分叉无条件随包安装(place:none 惰性,同装零冲突)。**传感器只裁决 create**:读出厂 main.json(App 每次启动刷新的副本)含 sheet-tabs=新形态(work 列 tabs 块原位换 tabs-row[fork+pill],面板 dock 根级第三列——T3 spike 已定案(2026-12-07,跨 space 常驻在 work 区外侧));否则现行 wrap。**walk 按块映射,与机器形态无关**:tabs→my-tabs、sheet-tabs→provider-menu-tabs(D5——接线机制本身自 v0.1 如此);**形态转换从不发生**,换新观感唯一路径=re-base(删克隆重跑,安装器只打印指引);体检 drift 句即 D4 引导句(Pass 56 既有)。出厂 main 在设置里显示为 "Herdr"(frame/settings LOOKS 表)——显示层事实,内部名不变。

**验证**:rig 92 组(双分叉 diff pin——menu-tabs 对出厂恰一行/my-tabs 锚点语义;安装器双形态 fixture 真跑 sh;walk 双代手造布局;drift fold 点名 gain+引导句+克隆字节不变);`herdr-app check` 三 mod;沙箱 spike(T3:dock 位置与 + 全链)。余真机轮标记待办(用户轮)。

## 5. UI

### 5.1 Phase 0(本仓库的骨架)：独立 docked 面板

`mod.json` `{"place":"right","size":280}`：装进 herdr home 后停靠为面板，列表 + 点击启动 + ↻ 刷新 + 提示行。目的：先验证读→合并→启动全链路，不碰任何出厂 mod。2026-11-20 定稿(同日两轮：先按钮切换、后按用户意见改为堆叠——横排 tab 在 harness 增多后难操作，面板下方空白才是可用空间)：**顶部一行总标题说明侧栏性质**(Providers · cc-switch，右端 ↻)，**其下每 harness 一个纵向堆叠区块**——小节头 = 图标(knownAgents，共用 "new-menu.agents" 缓存)+ 名称 + 卡数 + 未安装标注，卡列表 `pl(24)` 缩进对齐小节头标题(与菜单子菜单同款层级几何)；区块由 `Object.keys(HARNESS)` 驱动，新 harness 自动出现；每 harness 各自缓存(`provider-menu.<app>`,↻ 并行重读)；拒启文案与子菜单同源(providers.js `cardNote`，单一事实源);args/rc 两行作用于该机全部 harness 启动(经 launchArgv 统一追加)。

**前提(2026-11-19 实测确认)**:shipped 布局不接受停靠 mod (`src/window.rs:4492`:`shipped && place!="none"` → 跳过)。用户需先有个人布局(`do layout.clone {"name":"main"}`),mod 才会在下次扫描时 dock到根 children 末尾。README 安装节已写明。

### 5.2 Phase 1：三层克隆，子菜单进 "start agent" 组

```sh
herdr-app do mod.clone '{"name":"new-menu","as":"agent-menu"}'
herdr-app do mod.clone '{"name":"tabs",     "as":"my-tabs"}'
herdr-app do layout.clone '{"name":"main",  "as":"my-main"}'
```

- `agent-menu/main.js`：加入 §5.3 的子菜单(克隆后用本仓库的源覆盖， `providers.js` 原样随行——读写启动逻辑两处共用一份);
- `my-tabs/main.js:150`:`openOverlay({mod:"new-menu"…})` → `"agent-menu"` (克隆不改别的 mod 里的引用，所以 tabs 必须一起克隆);
- `my-main`:tabs 块 `content.mod` → `"my-tabs"`(layout.clone 文档语义)。
- 每个克隆过 `herdr-app check`。三份克隆归个人，不再随出厂更新(文档明示)。

**打包(2026-11-20)**:仓库改为 herdr.dev/mods 包结构——`provider-menu/` 与 `agent-menu/` 两个包根，各含 `RECIPE.md` + `preview.png` + `mods/<mod>/`;`agent-menu` 包连 `my-tabs` 一起发(没有它 `+` 打不开弹窗)。克隆前提取消：官方安装流程就是普通复制，包里已是完整源(纯复制在 sandbox 全程验证过)。`my-tabs` 仍是出厂 tabs 的分叉，升级后需重克隆重打那一行；两包的 `providers.js` 字节一致。开发套件(`gpui-kit.d.ts`、`jsconfig.json`)上移到仓库根，不进包。

**子菜单形态：行内展开**(agent 行尾 `▸`,hover/点击切 `this.sub`，子行缩进，现有 `overflow_y_scrollbar` 消化变长)。**不做 flyout**:openOverlay 的`kind:"popup"` 虽有 `at` 坐标，但元素不暴露自身绝对位置，锚不到父行。

**键盘**：顶层 1-9 保持直启默认 agent；子菜单行可点击，数字/Enter 作用域随层级；Esc 拦截能否做到"只退一层"未验证(T4)，先给显式返回(再点父项)。

**远程 space**:new-menu 已把 machine 传 `knownAgents({on})`；子菜单的sqlite 读同样带 `on` —— 已天然覆盖。

### 5.3 更轻的退路(不需要克隆)

providers 平铺为顶层条目(programs.json 每个 provider 一行 `run`，指向一个薄 wrapper)——零代码但非嵌套；或独立 picker 挂自己的键。仅当三层克隆的维护成本被证明过高时降级。

## 6. 安全与凭据姿态

- 凭据静态存储：**仅** cc-switch DB。本 mod 无档案、无凭据落盘、无网络(fetch 不用)。
- 启动瞬间：settings JSON 经 argv 到目标机(远程时 token 出现在远端 argv，同一信任域，会话中已接受的框架：本地与远程无信任级别差异，只有运维纪律差异——聚合点与静态持久性，而本 mod 两者都不新增)。
- mod 是 herdr 信任模型内的受信 JS(可 exec、可读文件)；将来若分享到herdr.dev/mods,RECIPE.md 必须披露 exec 与读取自己目录外的文件。

**落盘审计(2026-11-20，用户问询触发，本机实测)**:① herdr-core 把终端 argv 持久化在 `~/.local/state/herdr-core/<会话>/terminals.json`——实测 16 条(7 live + 9 finished),**finished 条目含凭据仍留盘，无会话结束清理**；文件 mode 664，其上两层目录 700，实际仅 owner+root 可达，但凭据文件 664 原则错误。② exec 命令不持久化(state 目录 grep 无 sqlite3 记录)——DB 读取路径无泄漏，只有 tab.new 的 argv 落盘。③ `writeTextFile` 仅本机(无 `{on}` 参数)，远程写须借 exec。④ /proc 无 hidepid：活会话 wrapper 链 cmdline 含 key。⑤ 对照：`~/.cc-switch` 目录 755 + `cc-switch.db` 644 = **其他本地用户可读**(上游 cc-switch 姿势)；本仓 seed 脚本已修建库即 0600。**缓解分层**：本机启动 = key 本就在该机 DB,argv 落盘只是多一份副本；跨机借用(Pass 33)= key 落到原本没有它的机器。

**缓解落地(Phase 3,2026-11-20 完成)**:① **RAM 交接配方**(/dev/shm 可用的机器，即全部 Linux):exec 把凭据写入 `mktemp /dev/shm/herdr-pm.*`(0600;exec argv 不持久化)，终端 argv = `bash -c 's="$(cat F)"; [ -n "$s" ] || 拒启; rm -f F; <body>'`——**读完即删，文件寿命毫秒级**；实测教训：trap … EXIT 与 exec 不兼容(exec 替换进程，trap 永不触发，首版泄漏文件)，故不用 trap;KILL 无残留(文件早已删除)；终端死后被 restart 时 cat 落空 → 守卫拒启并提示从菜单重新启动；claude 侧 body 用 `--settings "$s"`(rc 模式经导出变量 PMS 过内层 bash),codex 侧 export CC_SWITCH_CODEX_API_KEY="$s" + CODEX_HOME;terminals.json 只记脚本(路径无 key),cmdline 无 key。② macOS(无 /dev/shm)= transient per-user 0600 临时文件通道(2026-12-09 ADR 20:launch/join 与读取同走双通道,**内联 argv 回退移除**——argv 凭据永久进 terminals.json 且无清理,严格劣于读后即删的临时文件;同用户攻击者本可读 cc-switch.db/shared() 存储,残留边际≈0)；跨机借用确认弹窗在**目标机无 RAM 通道**时出现(每 src>dst 机对一次，Always 记入 shared `provider-menu.borrowOk`;handoffAvailable 按机探测缓存)。③ mod 永不碰 core 状态文件(写写竞争 + restart 语义)。实测：claude/codex/rc-claude/守卫四形态全过(rc 形态顺带真实验证了用户 .bashrc 的 claude() 函数前置参数行为)。**上游 asks(经 Can)**:herdr-core——state 文件 600、finished 终端 argv 脱敏或不持久化、tab.new 增与 argv 分离的 env 通道；cc-switch——DB 建库即 600。

## 7. 同步模型

**无。** 启动配置随 argv 旅行(这是选内联路线的第二个理由)；各机器的cc-switch 库各自管理；多机一致是 cc-switch WebDAV 的事；远程机器经`exec {on}` 现场读。本 mod 无任何同步职责。

## 8. License 立场

自写实现。仅借用 cc-switch / ccs 的**想法、机制、事实**(per-CLI 逃生门、合并语义、UNSET 变量名、DB schema)——想法与事实不受版权保护，无 MIT继承义务。不复制代码、注释、命名结构。SQLite 公有领域(且方案 2 连分发都不涉及)。

## 9. 测试计划

| # | 项 | 方法 |
|---|---|---|
| T0 | mod 语法/初始渲染 | `herdr-app check <folder>`(本机无 Rust 工具链，装后首验) |
| T1 | WAL 库 `-readonly` 读(cc-switch 桌面版运行中) | `sqlite3 -readonly -json` 对照 `better-sqlite3` 结果 |
| T2 | 进程 env vs settings env 块优先级 | 导出 `ANTHROPIC_BASE_URL` 后启动，看生效者；决定 UNSET 是否可简化 |
| T3 | Windows pwsh 内联 JSON 投递 | Phase 2，真机 |
| T4 | 子菜单 Esc 拦截(只退一层) | sandbox 里改 agent-menu 试 |
| T5 | 远程 space:on 读 + 启动 | sandbox + 第二个 core，或真远程机 |
| T6 | 全链路 UI | `scripts/sandbox up` → `do`/`shot`;**绝不**在无 `HERDR_APP_HOME` 的真实环境跑裸 app |

sandbox 是 herdr-app 仓库自带的(`scripts/sandbox`，独立 core/home/显示), UI 变更按其 AGENTS.md 要求一律在 sandbox 验证。

### 9.1 scripts/ 一览(2026-11-20 自 README 迁入)

| 脚本 | 用途 |
|---|---|
| `t1-wal-test.sh` | WAL 活跃库 `sqlite3 -readonly` 读取正确性(5 案例) |
| `t2-precedence-probe.sh` + `t2-server.py` | 真 claude 优先级/泄漏探针(localhost 回显服务器、假 token;PROBE_USER/CLAUDE_BIN 可参数化) |
| `seed-cc-switch-db.py` | 验证工具：从 spec 造单 provider 测试库(全量 DDL + user_version；消费者只有 mod 的只读查询)，非正式建库方式 |
| `t5-remote-prepare.sh` + `t5-remote-e2e.md` | 远端机准备 + T5 E2E 清单 |
| `p1-install.sh` | GUI 机安装的自检+修复(幂等；普通复制三个 mod、个人布局补 tabs→my-tabs 并停靠 providers 块、重名非本仓 mod 时拒装并提示改名) |

### 9.2 开发与验证(2026-11-20 自 README 迁入)

```sh
cd ../herdr-app && just build                     # Rust 1.95 + zig 0.16
./target/debug/herdr-app check ../herdr-provider-menu/provider-menu/mods/provider-menu
./target/debug/herdr-app check ../herdr-provider-menu/agent-menu/mods/agent-menu
./target/debug/herdr-app check ../herdr-provider-menu/agent-menu/mods/my-tabs
scripts/sandbox up                                # UI testing lives in the sandbox, never on a real setup
scripts/sandbox do layout.clone '{"name":"main"}'
scripts/sandbox do space.new '{}'
scripts/sandbox shot
```

check 的输出必须显式查看——2026-11-20 曾因 `2>/dev/null` 吞掉失败，把语法错误推进了提交(Pass 21 教训)。绝不在无 `HERDR_APP_HOME` 指向 scratch home 的真实环境跑裸 `herdr-app`;sandbox 备忘见 REVIEW Pass 5。

## 10. Phase 划分与完成判据

| Phase | 内容 | 完成判据 |
|---|---|---|
| P0(本仓库骨架) | docked 面板：读→合并→启动 + 提示行 | T0/T1 过；sandbox 里以两个 provider 各启一个终端，并行不串扰，7501 正常 |
| P1 | 三层克隆 + 行内展开子菜单 | T4 结论落地；`check` ×3 过；数字键/返回可用 |
| P2 | codex `-c` 路线(对齐上游 `codex_terminal` 纯 argv)——**已落地(§4.6,2026-11-19)**，实机 E2E 待验；Windows(T3)；附带上游 issue 三条：①API 卡走账号目录(ADR-C，成则 T8 挡键机制可删)②headless/CLI 支持 ③可配置终端启动器(成则 cc-switch 可直开进 herdr，本 mod 退位)——写时引本地源码行号 | T3 过；codex 两 provider 并行。注：AppType 已 14+ CLI(含 OpenClaw/Pi/Kimi)——cc-switch 是整个 harness 动物园的身份库，codex 配方是「第 N 个实例」而非第二个 |
| P3(可选) | 本地 settings 文件路由(0600+惰性清理)、官方账号 CLAUDE_CONFIG_DIR | 按需 |

## 11. 证据索引(本会话核实)

**herdr-app**(`~/dev/ws-ai/herdr-app`):
- `defaults/mods/tabs/main.js:150` — + 按钮打开 `new-menu`(popup 250×512);
- `defaults/mods/new-menu/main.js:27-39` — `KNOWN` shared 缓存 + `knownAgents({on})`;
- `defaults/herdr.d.ts:14,29-32,34-37` — `exec(cmd,args,{cwd,on,timeout})` / `readTextFile(path,{on})` / `writeTextFile`(**仅本机**)/ `knownAgents`;
- `src/programs.rs:310` — 7501 `app` 报告优先于 argv 识别；
- `src/window.rs:115` — agent argv 经交互 shell(UNSET 前缀落在 rc 后);
- `src/window.rs:138` — launch_failure:2s 内非零退出 → 错误 toast;
- `src/window.rs:4492` — shipped 布局拒绝停靠 place≠none 的 mod(§5.1 前提);
- `src/core_bin.rs:155` — app 在 `$HOME/.local/bin` 等处找 herdr-core(sandbox 供 core 依据);
- `src/hc.rs:467` — app 给 core 的 env 仅 TERM/COLORTERM/TERM_PROGRAM(+HERDR_LAUNCH);
- AGENTS.md(defaults)— 克隆规则(layout.clone/mod.clone、克隆不改他 mod 引用)、`herdr-app check`、mod 信任模型、sandbox 要求、CONTRIBUTING 的"mod 能做的不收"。

**cc-switch**(farion1231,MIT,main @ 2026-11):
- `terminal_launch.rs` — claude：临时 settings 文件 + `--settings`;codex: `-c` 覆盖 + env；官方账号：`CLAUDE_CONFIG_DIR` + unset 重定向变量；grok： 无进程级逃生门 → 报错拒绝；env 经 0600 临时文件(读完即删);
- (2026-11-19 二次核实 @ `6da70837`,clone 在 `~/dev/ws-ai/cc-switch`)`database/mod.rs:54` SCHEMA_VERSION=27——master 未动，T9 seed 无漂移；`terminal_launch.rs:167/217/596-597/1089` 三模式「以此供应商打开终端」均物化 DB 真实上游直连，live 的 `PROXY_MANAGED` 由 drops 写 `""` 挡住；`:342/1086` settings 0600 临时文件 + 退出即删(argv 暴露收口的上游先例，P3 配方参照);AppType 枚举 14+ CLI——cc-switch 定位是整个 harness 动物园的身份库；
- `login.rs:38` — `CLAUDE_ACCOUNT_UNSET` 变量清单；
- SQLite 存贮(`database/dao/`),WAL。

**运行验证(2026-11-19，本仓库 `evidence/`)**:
- `check passed: mod/`(T0，含 sqlite 非零退出吞错修复后复跑);
- `t6-panel-rendered.png` — main-copy 布局 dock 后面板：标题/cc-switch/↻
  + Work(current)+ DeepSeek，无错误行；
- `t6-launch-dump.txt` — 点击 Work 后 stub `claude` 收到的 argv：恰好 `--settings {"env":{…Work 的 BASE_URL/AUTH_TOKEN…}}`;
- env 清洗实证：app 带 `ANTHROPIC_API_KEY`/`CLAUDE_CODE_OAUTH_TOKEN`毒化重启再点击，claude 环境中两者皆无(`env -u` 前缀生效)。

**ccs**(luckybilly/cc-switch-helper,MIT):
- `db.js` — DB 路径/SQL/WAL 注释(本设计 §3 的直接来源);
- `launcher.js:71-79` — `buildSettings`:common 覆盖 provider 的深合并、`commonConfigEnabled` opt-in;
- `launcher.js:275,343-378` — spawn stdio inherit；内联 `--settings` JSON; **默认 `--dangerously-skip-permissions`(:347，本设计明确不继承)**。

## 12. 决策记录(ADR 摘要)

1. **核心零改动** — 三问全否；CONTRIBUTING 明确 mod 能做的不收 PR。
2. **cc-switch 为唯一真身，mod 无状态** — 管理与同步是 cc-switch 的存量能力； mod 只读+启动，schema 漂移是可接受的跟进成本。
3. **内联 `--settings` 而非配置目录** — 身份/世界两隔离轴：API 卡只需切身份；目录路线留给官方账号(P3)。
4. **sqlite3 方案 2(系统 + 提示行)** — 自带二进制的三坑(macOS quarantine、arch 矩阵、远程无效)大于收益；真实分发需求出现再议。
5. **不默认 skip-permissions** — ccs 的默认是安全相关默认，不继承。
6. **UNSET 前缀** — settings 的 env 块只能设置不能取消；rc 串扰是 cc-switch桌面版已证实的问题(T2 可能简化)。
7. **行内展开子菜单，不做 flyout** — 元素无绝对位置，锚定做不到。
8. **P0 先独立面板，再三层克隆集成** — 先证链路，再动 UI；克隆是不可逆地脱离出厂更新的，值得推迟到链路已证。
9. **面板开合按 content 发现，不约定 id**(2026-11-22，Pass 49)——✕/pill 以 `content.mod === "provider-menu"` 自查节点，对自动停靠(随机 id)/手改块/约定块一律成立；与 skillshare(约定 id)同装不冲突。防呆守卫：布局无 toggle 块则不画 ✕(可关必有可见回路)；键路径(alt-p / mac cmd-shift-b)以键为双向回路，同样无陷阱。
10. **安装器不拥有布局，create-once 克隆**(2026-11-22，Pass 49)——仓库不带布局文件；脚本从 app 维护的出厂 `main` 生成一次 `main-<用户名>`(带 cloned_from 标记)，此后视为用户的(add-only 幂等维护，刷新=删文件重跑，与 my-tabs 同契约)。绝不改出厂布局(app 会搬成 `<name>-edited(-N)`)；血统检测(cloned_from)跳过 win98/terminals 系(自带外观)；仅当前在出厂 main 上才自动切换，其余保留用户选择。

**ADR 11 — MCP 跨机携带（T11，2026-11-23）**：cc-switch 的 MCP 存于 `mcp_servers` 表——全局定义 + 按 harness 启用位（enabled_claude/codex/…，非 per-provider），供应商 apply 联动投影进 live；携带集 = 来源机（面板刷新源）上该 harness 的启用子集，与 cc-switch 自身投影同源。**通道**：claude `--mcp-config` 以 JSON 字符串形态接收（"files or strings"；sourced 赋值先读后删，故字符串形态是唯一能保住即删语义的形态）；codex 每 server 一条 `-c mcp_servers.<name>={…}` 内联表覆盖，strict 用 `-c mcp_servers={}` 整表清空先行（codex 无 strict 旗标，-c 整键覆盖即等效）。**合并语义（实测 2.1.330）**：默认并集——目标机 user 域/project 域全保留，同名不并存、携带定义胜（优先级携带 > 目标 user > 目标 project）；`only mine`（strict）= 该会话只用携带集。**门控**：仅 src≠dst（同机 live 已有投影，携带只会在同名上自我遮蔽）；per-TARGET-machine 开关（MCP/MCPONLY 键，与 args/rc 同款）；集合来自所启动卡片的同一数据库（launchArgv 第五参 src；agent-menu 子菜单恒本机读故恒不携带）。**威胁模型**：MCP env 可含 token；RAM 交接的 sourced 赋值形式使记录面（terminals.json）只留 $PMM 引用——活动进程 cmdline 展开后含定义（claude 旗标/codex -c），与凭据 env 在 /proc 的会话期暴露同级，不新增水位；无 shm 回落 argv 内联（借用弹窗先确认，弹窗文案含 MCP 从句）。**明确不做**：skills/prompts 携带（无原生会话通道，物种否决，见 2026-11-23 评估）；写 .mcp.json（团队共享域错配+机密姿态+写入姿态三重否决）；项目级需求走零代码配方（仓库 `${VAR}` 占位 + 既有 env 通道）。

**ADR 13 — codex 目录合成（T12，2026-11-25，设计 docs/arch-codex-catalog-synthesis.md v4 经 bc 双环收敛）**：指针机(live config.toml 带 cc-switch 的 `model_catalog_json`)上非 current codex 供应商不一概拒启——responses 路由(含缺省)、钉死 model、路由表覆盖齐全者走现场合成单模型目录，其余照拒(D4/W4 边界)：官方名命中=目标机自身 `codex debug models --bundled` 探针条目(规范化回填+9 项第三方强制改写；别名列按 codex 自身最长前缀+一层命名空间规则命中，不冒用官方 display_name)；未命中=vendor 中性模板(MIT 署名，配对窗口；degraded 原因 "probe"/"model" 经 launchArgv 出参入面板 notice)。投递=spawn 前 exec 预植(mktemp 唯一部分文件+原子 mv；按字节有界分块防 MAX_ARG_STRLEN；目录/文件抢占回退不可预测同胞名)；argv 只携带路径，目录 JSON 不进 terminals.json。残留边界：`model_context_window` 从条目取值；`model_auto_compact_token_limit`、selected profile 照拒；行自带目录指针跨机照拒(悬空=硬错误，上游实证)，同机作为行键 `-c` 直传。current 供应商同机 plain 直启(cc-switch 自家终端同款)。**退出条件**：cc-switch 发布每 provider 目录文件(上游提请，独立主张域)后合成器整体退役——模板常量、探针、预植投递一并删除。**验证**：rig 57 组(scripts/rig——嵌套 slug 命中、CJK 字节分块、占用回退等回归)；沙箱对真 codex 0.172.0 全链路(合成→预植→模型行解析 rig-private-model，evidence/t12-codex-synthesis-real-codex.png)；三轮评审(同源+deepseek 异源+Pi 跨 harness)；真机 provider 轮待跑。

**ADR 14 — 跨机携带路径体检 + hooks 携带政策（2026-12-06，设计 docs/arch-carry-path-audit.md 经 bc 双环收敛，v0.6.0）**：跨机携带传引用不传实体——hooks 随 settings blob 经 `--settings` 静默搭车，坏路径在目标机表现为莫名的 hook 报错与静默缺工具。**hooks 政策**（用户裁定 2026-12-06）：跨机默认剥离（`claudeHarness.launch` 咽喉点 delete，launchSettings 契约不动、调度零改动），`provider-menu.hooks` per-TARGET 开关决定照带；跨机门 `(machine ?? "") !== (src ?? "")` 与 mcpContext 的 `src ?? dst` **故意不同**（MCP 需来源库现读集合，hooks 在卡自身；迁移流 null src onto 远端 = 真跨机）——变更面仅「跨机+claude+settings 带 hooks」（含 agent-menu 展开→点击异机窗口），同机不受影响，用户开一次开关即回旧行为。**路径体检**：advisory 不阻断；槽位定向 walk（封闭清单，notify 不审——codexOverrides 从不外发它；审计所见即所携——剥离的 hooks 不产 findings）；分类器起首匹配宁少报不假报（引号内路径是文档化漏报）；双机存在性批检失败恒 null 永不 throw 进 launch；env 只报键不报值（沿 ADR 11 机密纪律）；`info.audit` 出参沿 info.degraded 先例，`launchAudit`/`carryPreview` 同族复用。**明确不做**：实体携带（脚本随 handoff，对齐 ADR 13 预植模式——未来特性，需自己的 consent 行，odp-entity-carry）；路径改写（静默错行为劣于响亮缺失，否决）；目标侧 launch 前置检查（argv 噪音成本高，排最后）；statusLine/apiKeyHelper 政策化（只审不剥，odp-policy-scope）；agent-menu 跨机窗口 inline 面（odp-agentmenu-surface）。**工程事实**：mod overlay = ProviderMenu 新实例（构造器按 mode 分支早退），面板实例状态对它不可见——对话框自算预览/审计行（src 读 shared(SRC)），openOverlay 后挂 spawn 永不渲染（沙箱坐实）。**验证**：rig 86 组；check 双包；沙箱走查（开关持久、对话框、same-machine 诚实句）；bc 外环三轮收敛（3 blocker → 1 → 0）；余真双机 E2E 与 hooks 合并语义测量（T7 用户轮）。

**ADR 17 — 面板 chrome 轮：恒显源 TAB + 栏内按钮 + dock 翻案（2026-12-08，用户四点裁定+「其他按你的建议」，v0.7.0）**：①**表头两行制**（用户：280px 单行溢出 + 源控件下放为 TAB）——行 1 只留 Providers+↻机器+✕，行 2 = 恒显源 TAB（rounded_t+accent 底线 tab 形；**recorded 选择=视图选择器**——activeSource 语义变更：recorded cc-switch 无库/recorded magpie 无池不再回退，视图自带诚实呈现（cc-switch 读注记/池空态），可用性只约束 fallback 链（无记录→incumbent cc-switch D9→池→null 双 tab 不激活））；magpie 入口永不隐藏（用户「恒显为 magpie」），跨机状态全部进 tab/视图状态机。②**连接面内聚**（用户「add connect pool 等行为触发完全可以在 panel 内使用控件来触发」）——header 的 connect-pool 芯片退场；触发=「＋ pool」chip（TAB 行）+池空态 CTA；首池落盘自动翻视图（仅无记录机器；save 内写 SOURCE）+ render 对 POOLS/SOURCE 签名（staged-move 模式）变化即重读——跨实例 connect 不再滞留陈旧视图。③**栏内嵌 Providers 按钮**（用户「与 Files/Changes 完全一致就最好」）——provider-menu-tabs 分叉复用出厂 panelButton helper（第五参 pmNode：findPm 找面板块、active=node 非 hidden、click=layout.toggle、无面板即隐藏、panelLabels 同款）；rig fork pin 从「位置 diff=1」改**声明式 delta 对齐**（13 增 4 替逐字枚举，任何其他漂移 fail）；sheet 形 PILL 退场（wrap_tabs 只裹 my-tabs；安装器 unwrap_pill 摘自己裹过的精确 tabs-row 形，hand-made 不动）；my-tabs legacy 保留；面板 hasToggle 扩展认 provider-menu-tabs 栏（✕ 显隐）。④**dock 翻案**（用户：顶栏应横跨终端+面板，Pass 57 spike 根级第三列终案退役）——面板改 dock 进 work-body 行（files/changes 列侧、右 margin 前），栏恢复横跨；migrate_root_panel 只搬安装器自建块（root 直挂 provider-menu-panel id）入 work-body，hand-placed 不动；安装器头注与打印如实。⑤**池管理**：forget 臂式确认（move 模式）连 MAGPIE_OK 全机清+空机器壳清；状态行 truncate（文本挤飞 forget 芯片修复）。**验证**：rig 112/112（forgetPool、activeSource 新语义、installer 真 p1-install 四场景 sheet/tabs/walk/migration+app-shape fixture——**app 事实：row 必带 children、block 必带 content（tab:"active"），margin 行 hidden**）；check 双包；沙箱全链（新克隆栏横跨+按钮同款、两行表头、TAB 切换、空态 CTA→弹窗、五字段重连→auto-flip 实时、forget 臂式→空态、旧形状迁移打印+渲染栏横跨零错误、栏按钮开合往返、cc-switch 无库 dim+诚实注记）。**挂起**：跨机状态真机轮（沿 Pass 58 挂起合并）。⑥**分界线可拖终判（用户真机确认不可拖后）**——出厂 main.json 对 chrome 容器显式 `resizable:false`（sidebar/work/work-body），app 对不可 resize 容器不渲染拖拽 handle（线照画、handle 无——hover/cursor/drag 三灭）；安装器 stamp_boundary（dock/migrate/存量三处）除 divider 外强制 `resizable:true`（出厂显式键须赋值覆盖，setdefault 不达），存量升级打印 "became draggable"。app 侧零改动。
**ADR 16 — magpie 池源（二选一源 + 供给链）（2026-12-07，设计 docs/arch-magpie-source.md 经 bc 双环收敛，10 ODP 全按研究建议采纳，pd T1–T7）**：身份管理器从 cc-switch 独占扩为二选一源——缝在「读卡」（readCards 统一卡形 {id,name,kind,payload,pool_prefix?}，launch 只认卡形不问源），cc-switch 分支逐字不变（回归面最小）。**读路径只走 Management API**（exec curl；curl 与 sqlite3 同为前置），admin `any` key 读池（API 不能自升权，手建一次）；profile（endpoint+两 key）驻面板宿主 shared()，录入走 connect 弹窗（T7 对表时发现冻结设计 D2 的「粘贴一次」从未落到任何工作包——补最小录入面闭合）。**launch endpoint per-machine 二象**（D4）：目标机 loopback gateway 以 launch key 列出本池命名空间=loopback 启动（本地用量/路由）；否则直连 profile endpoint（零安装）——两形态并存，provision 是升级路径不是门槛；loopback 服务他池时落直连并点名两池 id。**供给链** P4→P1→P3→P2 各带同意面：connect 后点池卡→provision 弹窗（安装官方 install.sh+追加池 `provider add remote-magpie id=<pool>` 一终端、key 经 /dev/shm 晚读，$PMK 引用入记录行）vs 本次直连双选，选择按 目标机×池 记忆，总开关默认开。**网络零触碰**（用户裁定）：endpoint 用户断言（Connect 页抄写，裸 host 补 :3425 仅探测便利），mod 只验证（失败句三点名+边界句）；四态读失败分开点名（不可达/401/403-非admin/403-ALLOW_IPS）。**跨源矩阵**（D7）：vendor 载荷自足放行+提示行（钉在携带身份上，绕过 B 的池），管理器锚定载荷拒绝（loopback/路由器/官方契约——v1 不做身份翻译，deferred ODP），池卡永不逐字搬运（目标机现场重合成），staged copy 与池卡互斥。**密钥纪律**：launch key 与 admin key 分职（绝不用 admin 发起 agent），一切带密 exec 统一 /dev/shm --header @file/--header 传递、记录行只留引用；用量入口按 `/v1/magpie/limit` 的 quotas 许可优雅降级。**验证**：rig 110 组（curl 桩双身份+四态+分流模式+argv 契约：admin key 入 argv 即 exit 99）；沙箱全链三 Walkthrough（T4 假 gateway 全链：池视图→安装（桩替身）→追加桩 join→loopback 真启动→dead endpoint 阻断句；T5 双源选择器/行裁剪/状态行/agent-menu 同层；T6 回归+connect 弹窗表单校验与落盘）；T6 跨机视觉走查与 T7 真机轮（真 magpie server 读写、真 client join、quotas 状态行、非默认端口）标记用户轮。
**ADR 15 — sheet 改版兼容：双 id 分叉与形态策略（2026-12-07，设计 docs/arch-sheet-compat.md 经 bc 双环收敛，v0.7.0）**：0.1.20 的出厂布局改版（tabs→sheet-tabs）使本仓在 0.1.20 新装上破损——裁决**双 id 双形态**（用户裁定 odp-rename）：新增 `provider-menu-tabs`（出厂 sheet-tabs 的一行语义分叉，tab-new 回调换 overlay 目标；整文件夹含 sidebar.js），`my-tabs` 冻结保留（老装机零迁移，引用永不悬空）；两分叉无条件随包安装（place:none 惰性件）。传感器只裁决 create 路径（读出厂 main.json——App 每次启动刷新的副本；含 sheet-tabs=新形态）；**walk 按块映射与机器形态无关**（tabs→my-tabs、sheet-tabs→provider-menu-tabs——接线机制本身自 v0.1 如此）；**形态转换从不发生**——换新观感唯一路径 = re-base（删克隆重跑），安装器只打印指引；drift 体检（ADR 14 轮的 Pass 56 机制）在升级后点名出厂 gain。**明确不做**：in-place 形态换装（sheet-tabs 自带 sidebar.js 与结构耦合，塞老结构行为未核）；老布局主动升级观感（odp-old-shape-look 已决不动）；0.1.20 克隆回退 0.1.18 的支持（异常路径，RECIPE 写明，odp-gpui-base-backcompat deferred）。**命名**：provider-menu-tabs（用户定名，复数对齐出厂命名族）。**验证**：rig 92 组（双分叉 diff pin、安装器双形态 fixture 真跑、walk 双代手造布局、drift fold+引导句+克隆字节不变）；check 三 mod；沙箱 spike 余项见 §4.8。

**ADR 12 — 会话迁移（T12，2026-11-24 裁决定稿，同日实现+沙箱验证）**：把活动窗口的 agent 会话连同工作区复制到另一台机器、以选定供应商身份 resume。**语义（快照派）**：transcript 密集引用文件状态，工作区是会话上下文的组成部分，必须随行——一体化快照拷贝是唯一 v1 语义，「迁会话不迁工作区」撤回；目标永不是陌生树。**三分支门**：目标目录空=首次全量；含血统标记 `.herdr-migrated` 且 id 匹配=增量（拷变更/新增、删消失，标记门控=--delete 语义）；非空无标记或 id 不匹配=拒绝（身份不明）。标记={v,id,manifest(rel→sha256)} 双端落章，id 首迁分配、方向无关（A→B 晨、B→A 晚同一血统）；源侧每次现算 manifest（find -prune 排除表+sha256sum 批量），目标侧以标记内存的 manifest 为基准做差分——mtime 不可信（通道重写），存储清单不依赖时钟。「目标位=停车位」：目标期间的手工改动在下轮快照中被静默覆盖，v1 明示语义（git 血统检查被否：非前代快照一律全量覆盖，血统不提供正确性增量）。**通道**：herdr 拓扑 A→GUI→B 双跳、无机器直连/ssh 假设，rsync 二进制不可用——manifest 差分是 rsync 思想的编排层实现；全部文件内容走 exec argv 的 base64 分块（96KB/参数，4 的倍数保 decode-append 对齐，MAX_ARG_STRLEN 128KB 下留余量；二进制安全单一代码路径），文本走 64KB 引号 printf 追加（writeTextFile 无 {on}，远端写不可能）。**会话放置**：claude=jsonl 拷入目标机 slug 目录 `~/.claude/projects/<cwd 的 / 全换 ->/>/`+checkpoint 侧目录逐文件；codex=rollout 首行 session_meta 重写（cwd+runtime_workspace_roots 指向目标根，id 不动），同相对路径落 `~/.codex/sessions/`。**resume 参数**：`claude --resume <uuid> <prompt>`（prompt 必带——裸 --resume 在某些 tail 态报 "No deferred tool marker…Provide a prompt"，2026-11-24 实测）；codex `resume <id> <prompt>`（argv 序 rig 待验）。经 launchArgv 的 extras 通道注入，providers.js 启动路径零改动。**UX**：面板 `copy session` 行 stage › → 刷新为当前机+找聚焦 agent（OSC 7501 app 判 harness；shell 态=诚实句子）→ 暂存卡（shared `provider-menu.move`，跨 space 切换与分钟级跨度存活）→ 切目标机 space、开 shell、cd 到位 → 「list shells」（panes() 活 cwd——hc ls 的 cwd 是 spawn 值，cd 过的 shell 会列错目录；远端终端同样显示在本窗，一个原语双机通吃；候选必须上屏，流程本就要求它是活动窗口）→ 点行过门（fresh/前代/拒绝+原因）→ 「copy the session and workspace above」勾选 arm → 点对应 harness 的 provider 卡=确认弹窗（密件警示句、排除清单、带语境默认 prompt=可转换语境三件套（新绝对根路径+目标平台 uname+被排除依赖重装句，如 "continue — now at /home/b/proj on linux; node_modules stayed behind — reinstall them there"；**不用 herdr 机器名**——可重命名且目标 agent 无法解析，2026-11-25 用户裁决））→ Move=清单→门→传输（双端落章）→会话放置→resume 启动→分叉模态。**停靠规则**：sections 行及以上固定；列表 flex_1+min_h(0) 滚动；暂存卡 flex_none 尾部停靠——卡的下沿顶到面板底后唯一滚动区=列表。**分叉模态的 Esc 偏差（实测）**：app 内建 Overlay 域 escape→overlay.close 绑定先于 mod 的 on_key_down（handler 根本收不到键，沙箱以计数探针坐实），「强制二选一」无法在 mod 层实现——Esc=隐式「保留（可能分叉）」，保守侧（杀源端才是破坏性动作）；已入上游 ask：不可关闭 overlay 选项。**开放项**：codex resume 子命令 argv 序（`codex -c … resume <id> <prompt>` rig 核）、双跳吞吐实测、`--resume` 对 claude 各 tail 态的容忍面、真双机 E2E（用户已实测 mac↔Linux 往返一轮）。

**ADR 18 — 词汇裁定：用户可见文案说 gateway（2026-12-08，用户问「pool 是否 magpie pool 的正确使用姿势/该不该做一等公民」后拍板「按建议走」）**：**姿势判定=正确**——mod 建模的正是 magpie 官方两形态：Remote magpie（magpie README:272「uses the providers, accounts and groups of the magpie on your desktop, and still wires its own agents」=本 mod 的 loopback 二象+直连）与 Share on local network 的 per-client named gateway key（README:271=launch key 纪律）；join 命令 `magpie provider add remote-magpie … id=office` 逐字在册（providers_cli.go:211-213：「another computer's magpie, shared on its network: its models and routing groups as office/…」——gateway id 的 slug 前缀语义是 magpie 原生）。**但「pool」名词是自造**：magpie 一等词=gateway/gateway key/Remote magpie；按用户术语规则（不自造、以英文原文为基准）**用户可见文案层收敛为 gateway**——「＋ gateway」chip、「Connect a gateway」CTA、「Connect a magpie gateway」弹窗题、「No gateway connected.」空态、状态行「gateway <id> · <endpoint>」、字段「gateway id」、全部拒绝句/供给句/借卡句；**pool 保留为内部名词**（存储键 provider-menu.pools、函数名 poolProfiles/poolCards、元素 id add-pool/pool-row、magpie 命令字面量 id=<pool>、注释按需）——零迁移成本，改动只在文案与文档。rig 新增「gateway vocabulary」源扫描组（19 条旧渲染串缺席+9 条新串在场；宽片段 ["providers","the pool "] 因误伤内部注释收窄为具体用户句）。**文档四件套同步**（README 双语/RECIPE 双包），RECIPE:40 旧句「pool stays the noun」删除；历史 ADR/REVIEW 记录不改写。真机部署（GUI 3430/gateway 3425 分端口）同轮验证：?k= 是 web 签到密钥（web.go:310-327）非 gateway key → validPoolProfile 拒绝带 ? 的 endpoint；admin=网关 key 属性（API 永不能自授，admin.go:19）；配置经 WebUI /api 面（app 页面同权）完成——复用现存 launch key「herdr」+新建「herdr-admin」（admin=any），脚本面 Management API 读真部署 200（providers 3/routing-groups 1）、curlGet 同款线格式 rc=0、/v1/magpie/limit 200 {"full":true,"limited":false}。

**ADR 19 — 无 RAM 通道机器的读路径：transient per-user 临时文件（2026-12-08，用户真机 Mac 报「no RAM handoff」后问「是否有 /dev/shm 相似安全级别的实现，不一定 RAM」，裁定「按建议推进」+ 从第一性原理复核）**：**第一性原理**：/dev/shm 给的不是 RAM 材质，是三属性——0600 用户隔离×毫秒生命周期×不进 argv；RAM 只是属性 2 的最强形式（无取证残留）。**macOS 查证**：无 /dev/shm 等价物；`mount_tmpfs`（Big Sur+）与 `hdiutil ram://` RAM 盘**均需 root**（mod exec 无 root）；POSIX `shm_open` 无 shell 可见路径；curl `--header @-` stdin 方案被 exec 无 stdin 能力否决（喂 stdin 须把 key 放 printf 参数=回 argv）。**实现**：`plantVia(dir, machine, secret)` 泛化 planting（dir=RAM 通道；dir null=`${TMPDIR:-/tmp}` 的 transient 0600 临时文件——macOS TMPDIR 是 per-user 0700 穿越,目录级隔离拓扑**强于** /dev/shm 的 1777 共享目录）；`plantSecret` = shm → temp 依次尝试;**curlGet（读）走 plantSecret**（双通道,均失败才拒）,**launch 的 handoffFile 保持 shm-only 原语义**（launch 姿态/跨机 borrow 确认流零改动——同机启动不弹确认是 v0.6 设计,跨机无 RAM 通道才弹）。**面板明示**：无 RAM 通道机器的 magpie 视图加一行 dim「this machine has no RAM channel — gateway reads use a transient per-user file, removed when the read finishes」（refresh 探 handoffAvailable）。rig 新组：RAM 通道 transient=false、temp 通道 transient=true、两者 0600、坏目录 null。**验证**：rig 114/114；真机 Mac 轮待用户。

**ADR 20 — 通道统一：launch/join 同走双通道，inline argv 回退移除（2026-12-09，用户问「cc-switch 部分是否也应用 ADR 19 的第一性原理等价」，裁定「按建议推进」）**：**翻转性事实**（ADR 19 轮未摆上台面）：launch 的 inline 回退不是次优而是最差——argv 被 herdr 永久记进 terminals.json（重启不清、无清扫），密钥得一份磁盘外永久副本；RAM 交接的全部意义（记录只存引用不存值）被回退整个丢掉。**属性对比**：temp 文件对 inline 每行 ≥（0600 隔离、不进 argv、不进 terminals.json、落盘有界 vs 永久）；对 /dev/shm 只输两项（崩溃残留至清扫、macOS /tmp 跨重启），而同用户威胁模型塌缩（攻击者本可读 cc-switch.db/shared() 存储，残留边际≈0；跨用户被 0700 目录挡住）。**实现**：五处 handoff 调用点（claude settings/mcp、codex settings/mcp、pool codex、join）全走 plantSecret；handoffFile 删除；双通道皆死 = 诚实拒绝（NO_CHANNEL 句）；claudeArgv/codexArgv 保留为 rig 单元面与对照形状（不再是回退）。**join 放开**：Mac 不再硬拒（唯一曾被 block 的 feature 解除），与 D1 同一原则。**文案**：channelNote 通用化（两种视图都显示）、borrow 弹窗披露段改为 temp 文件语义（保留跨机询问——理由=credential 短暂触及目标机磁盘）、MCP 帮助行同步。rig 新组：dead-RAM 姿态下 claude/pool-codex launch 与 join 全走 temp 文件、secret 绝不进 argv、/dev/shm 零落（withDeadShm helper 复用）。**验证**：rig 116/116；真机 Mac 轮待用户。

**ADR 21 — 整体安全评审与加固（2026-12-09，用户裁定「按建议、solidforge 流程推进」；security-specialist 外环一轮 + pd 修复轮）**：**威胁模型**：九对手位置（同用户=全得、设计接受；跨用户=0600/shared() 挡住但四条漏点；网络观察者；被污染网关；供应链 installer；herdr core=信任根）。**四中危全修**：F1 move 流绕过 borrow gate（armed 分支短路）→ move 弹窗自带目标机通道披露（borrow 双询问不重复）；F2 **admin/launch key transit 被浏览机器**（arch 声称面板主机而代码跑在浏览机上，文档互相矛盾）→ **reads 与 usage 探测钉回面板机**（mgmtGet/curlGet 传 null，RECIPE 原句才是对的，arch 现在为真）；F3 无 scheme endpoint 静默变 http:// → connect 弹窗 endpoint 字段警告「bare host speaks http://」；F4 迁移 pack 与落盘 transcript 0644（工作区含 .env/凭据，多用户主机可读）→ tar/pack redirect/writeB64 全部 `umask 077`。**四低危**：F5 mktemp 路径三处未引号插值 → handoffScript/handoffSourced/join 全 shellQuote（join trap 体改双引号包容引号路径）；F6 provision 直连句「never lands on disk」在无 RAM 机为假 → 通道感知措辞；F7 P2 loopback 探测先鉴权后验应答（固有，接受+文档化）；F8 borrowOk 只写不清 → Carry-over 弹窗列出已同意机对、逐对 forget。**三信息**：F9 key 输入框 set_masked(true)（gpui 密码绘制）；F10 SQL 插值仅注释（内部值+readonly）；F11 provision 路径补 Windows gate。**rig 盲区补钉**：stub 加 EXEC_LOG（脚本形状断言）与 HERDR_RIG_NO_REMOTE（证明路径不离开面板机）；umask 钉（27 个写脚本全 `umask 077` 开头）、reads-面板机钉、metachar 引号钉（dead-RAM 下 temp 腿路径带引号进脚本）、move 通道句/forget 列表/http 警告词汇钉；117/117。**验证**：rig 117/117、twin cmp、node --check ×4；安全评审员复验待回。

**ADR 22 — 手风琴 harness 区块：单开去重（2026-12-10，用户对池视图 N×H 重复行的裁定：借用顶部 ＋ 菜单的分节逻辑，总形状不变）**：**问题**——池卡列表是网关级单一事实（D3，poolCards 读一次、panelRows 对 magpie 忽略 app），渲染层却按 HARNESS 堆 H 份 section，同 N 卡重复 H 遍；harness 增长时冗余线性放大。曾议方案：A 腿选择行（foldRow 位换 harness chips，池源退 sections）、B 行内腿图标、C 相同列表自动合并（隐藏启发式否决）、E 点击时选腿（多一次点击否决）——**用户裁定单开手风琴**：两个源同形，任意时刻恰一个 harness 区块展开，初始开 HARNESS 首键；点收起的头=换开（其余收起），点已开的头=no-op（不变式由构造保持）。**实现**——main.js 单文件（providers.js twin 零动）：FOLD {app:true} 映射退役 → OPEN 单键（`provider-menu.sections.open` 存开的 harness 键；存键不再是 harness 时回退首键——区块随 HARNESS 生灭）；foldRow（Fold all/Expand all）整体删除（与单开不变式矛盾，池源/cc-switch 源都退场）；move 暂存一次锋对齐（staged move 的下一必需点击是它自己 harness 的卡，暂存时开对应区块——构造期不持续盯，流程中浏览其他区块仍自由）；计数徽标/chevron/not-installed 变暗全保留，刷新仍读全部 harness（徽标需要）。**语义细节**——OPEN 跨源延续（harness 维度与源无关，沙盒实测：cc-switch 侧点的 codex 在池视图仍开）；重启持久；折算行数 N×H→N+(H−1) 头。**未来缝**——若某腿对某类卡不可用，正形是卡级可用性（换腿 dim+点名），非列表分叉（D3 延伸，本轮只留结构不实现）。**验证**——rig 121/121（fold 无 rig 钉、drift fold 无涉）、node --check、twin cmp；沙盒全链（假网关 T4 + connect 弹窗全字段）：默认 claude 开、点 codex 换开、点已开头字节级不变（raw cmp）、重启后 codex 仍开、OPEN 跨源延续、池视图（nas：DeepSeek/My Relay/Office 3 卡单份）点 Claude 换开；README 双语 bullet 同步。**沙盒工程坑（复发两次）**——Welcome 引导浮层吃全窗点击（CTA/字段点击全落空：先点 Next 走完引导再交互）；点击坐标必须从当场全帧放大量取（估读 crop 偏移连歪两次：Save 点进 Cancel/Save 间隙、Claude 头点到行间空隙）。**挂起**——move 暂存对齐为代码级审查未沙盒走查（需暂存会话）；agent-menu 顶层 harness 行的池子菜单重复（瞬态表面、其顶层即 harness 行）留作独立议题。

**ADR 23 — grok 腿：GROK_HOME scratch 身份通道 + 池腿并入 v1（2026-12-12，H1 spike 七测量在案，用户裁定 vendor+pool 同轮）**：**门通过**——H1 零配额批+一轮最小真会话把 fit gate 七判据全部测毕（指南 § The measured launch surface，commits 0d6f943/defb808/c96dba8）：env 通道（XAI_API_KEY+GROK_XAI_API_BASE_URL）驱动全 loop、线协议=OpenAI Responses API SSE、id=目录成员准入（网关目录必须列出卡片服务的每个 id）、子代理继承成立、订阅会话=follows-login WORLD、auth 优先级陷阱在野确证（真 ~/.grok 的 cursor.com 订阅 session 在 default-home 启动压过 XAI_API_KEY）。**身份通道=GROK_HOME scratch home（mktemp -d 每发新）**——§11 的 cc-switch 拒绝句在此门通过处老化为腿；scratch 通道是优先级陷阱的测量溶解（不是处理：env-key 模式连 auth.json 都不写，无存储凭据可压过植入键），真 home 逐字节不动；会话=每发临时世界（scratch 随 TMPDIR 存活，RECIPE 明示），迁移腿欠按身份稳定 home（guide Layering：先出腿后补迁移）。**vendor 行形**——cc-switch 无 grok 供给（上游拒绝 grok 终端），行=手工供给：settings_config JSON {api_key, base_url?, model?}，classify 只要求 key（no-key dim 词入 cardNote grok 表）。**池腿**——magpie 网关自身路由已服务 grok 全部所需（gateway.go 路由表：POST /v1/responses+POST /responses、GET /v1/models+GET /models 双拼；/api-key 探测 404 被 grok 容忍——H1 实测），池 builder=poolCodexArgv 家族（XAI_API_KEY=$s + GROK_XAI_API_BASE_URL=池口 + -m 目录 id），无 claude 阀门 env（grok 原生读目录行 context_window，未声明行的 256000 缺省是 grok 自己的假设非本 mod 发明）。**MCP 零携带**（判据 6：MCP 面 config-file only）——readMcps 对 grok 早退空集，非 claude 列误读。**ADR 5 保持**——无 --always-approve 默认（headless Task 审批是本人 extra args 的事）；**ADR 18** 文案说 gateway。**GROK_UNSET 七变量** env -u 守卫（测量面六变量+GROK_HOME 本身；外环 N 补 GROK_MODELS_LIST_URL）。**实现**——providers.js 单文件：grokHarness（classify/launch，grokLaunch vendor+pool 共享）、launchPool 第三分支（src="" 审计惯例同 codex）、readMcps 早退、cardNote grok 表、HARNESS 注册；双包 twin 字节一致；RECIPE ×2/README 双语/本 ADR 同 commit。**验证**——rig 126/126（RED→GREEN 先行：125/126 两条 grok 组；引号 pin 三修对齐 shellQuote 全量加引号约定与 rc 外层转义形）、node --check、twin cmp。**外环一轮（needs-work→修复）**——B1 crossSourceClass 从未查 grok 的端点槽（loopback base_url 的手工行跨源启动而非拒绝，invariant 8/D7 违反——修=grok 分支 loopback 即 manager+rig 钉）；W1 mktemp 失败经命令替换吞错、空 GROK_HOME 仍 exec grok（未测的 unset-home 回退正是本通道要溶解的陷阱——修=捕获+守卫响亮死）；W2 pin 缺顺序断言且守卫名只循环四个——修=indexOf 顺序钉+GROK_UNSET 全量循环；N launchAudit("grok") 误走 claude 形（borrow 行与真 audit 分叉——修=并 codex 形 servers:null）、GROK_MODELS_LIST_URL 入守卫、zh README CLIs 行镜像、指南 strategy-contract 措辞随第三腿更新（两分支面+grok MCP-none 早退为第三例）。真机轮待用户（grok TUI 屏绘确认随既有真机走查）。 — **real-machine addendum (2026-12-12, Pass 99)**: the env override path (GROK_XAI_API_BASE_URL at a non-xAI host) pins api_backend="responses" and Grok's daemon validates it against the gateway's per-model api_types advertisement, exiting at startup on a mismatch (the TUI's "Session creation failed" banner). Gateway launches now define the model as BYOK in the scratch home's config.toml — env_key (key stays in the environment), api_backend following the advertisement (responses when listed — grok's native protocol, the only backend with reasoning_summary — else chat_completions), the catalog's context/output valves, -m by id; the launch resolves the grok-family command in the pane's own shell (grok → ~/.local/bin/grok → cursor-agent → the cursor entry's agent) and execs the absolute path, no inner login shell.

**ADR 24 — official 卡对齐轮：绑号 claude 腿按启动机账号表解析（2026-12-15；审计 docs/official-cards-audit.md（psv 81/1/3/0）为本轮动 cc-switch 分支 official post-step 的 ADR 级理由：F1 绑定键形漏冒号使真实绑号卡永不触达该腿、静默降级默认登录，F2 id 空间混淆使拼出的目录必不在盘）**：**seam 纪律保持**——SQL/card-read 面（readProviders 的查询、card 形状、read 时形状判定）零改动，只放宽 key 正则到真形 `<accountUuid>:<organizationUuid>`（`/^[\w.:-]+$/` 且整段拒 `.`/`..`，layout.rs assert 语义）；解析在启动时、启动机上：claudeAccountLeg 读该机 `~/.cc-switch/claude_accounts.json` 把 key 映射为 32-hex local_id（上游 valid_local_id），目录 `claude-accounts/<local_id>/config`——裸 key 绝不进路径（rig 钉）。**四形对齐上游 terminal_account**（claude_official.rs:321-348）：①目录有可检登录（`.credentials.json`，Linux/Windows FileStore）→ pin；②默认槽身份==key（家根 `~/.claude.json` 的 oauthAccount；`~/.claude/.config.json` 非空时反而优先——上游 store.rs:51-61 与 Claude Code 同约定；identity.rs 的 trim/空串过滤照抄）→ plain 不 pin；③目录在盘无登录、默认槽是他号 → 仍 pin（登录流预期）；④不在本机（表缺/local_id 非法/目录缺）→ 拒绝。**macOS 钥匙串不可探**（snapshot/store.rs:123-135），①在 macOS 退化为文件存在性检查、降级为③——RECIPE 与本 ADR 照实记录。**拒绝句单一来源**（invariant 7）——`not-on-device` 词入 cardNote claude 表，launch throw 即 cardNote 的返回（notOnDevice 同置 card.reason），officialSessionRoot 同源同句；**crossSourceClass 先判 official 四腿再进 codex 的 launchable 短路**（official 卡零携带，永不 manager-anchored；not-current 的拒绝交还 rotation 句）。**F4/F6/F8 小改**——ccOverrideDir 按上游 resolve_override_path 展开 `~`/`~/…`（machineHome 拼，其余原样）；codexLiveLogin 读 ccOverrideDir 解析家（与该次启动同家；无 override 行为不变）；UNSET 全量镜像上游 17 名（钉版 @3f1e6f309c6e；注：当前上游 checkout 已见第 18 名 `CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD`——协议选择器同族，清单以钉版为准，重对随上游轮）。**新导出 officialSessionRoot(card, app, machine)**（C1 seam）——migrate 落盘根随卡腿：codex live-home → 展开/默认家；claude account-dir → 启动会 pin 的目录（②plain 与 plain 卡同 null=默认落盘）；不在本机 → 同句 throw（migrate 拒绝落盘，不把 transcript 落进无人读的目录）；与 launch 共享同一 resolver（一个 resolver 两个消费者，id 空间逻辑只此一份）。**rig**——AC1-AC9 RED→GREEN；launch 夹具（账号表/目录树/默认槽身份）上移到 pre-round 钉之前（启动时解析在彼处先读；断言零改动，唯一 pre-round 字面改动 = account-dir argv 钉的字面随 local_id 解析翻转，audit §7.1 认可）。**退出条件**——cc-switch 上游 ask #1（API 卡也落账号目录）落地即取代本轮 key→local_id 表解析，届时 claudeAccountLeg 收敛为直读目录。**验证**——rig 140/140、twin 字节一致、node --check；外环评审 Finding 1（shape-② 误读 `.claude/.claude.json`，夹具照抄成自证）已修：探测改家根 `~/.claude.json` + legacy 优先，rig 增先例钉（legacy 非空命名他号 → K5 转③、K6 转②）。已知边界：`~\\` 形式不展开（上游认，Windows 非启动目标，契约记录）。

**ADR 25 — audit-debts 轮：池句机器命名（F-α）、首启直连诚实（F-ζ）、替换同意与记忆清扫（F-η）、family-fit 只显示灰显（F-β）、§7.5 官方卡登录态显示（2026-12-15；magpie 官方审计 §5（psv 74/74）+ official-cards 审计 §6.3/§7.5 为蓝图，docs/audit-debts-fix.blueprint.md 冻结契约@0395a4a，TDD 先红后绿）**：**F-α 单一组合点**——poolLaunchNote(p, w, info, machine) 新导出，池 notice 正文（腿句+钉模型段+loginBacked 后缀）只在 providers.js 组合一次，doPoolLaunch 只渲染组合行、只留 auditNote 后缀（内联续拼否决：双面漂移）；loopback 腿 machine 真值 → `launched on <machine>'s own magpie gateway`，falsy → 今日 "this machine's" 原词，direct 腿不变；poolLaunchEndpoint 两腿注（joined-unconfirmed / serves-other）同规则机器命名（"the machine's" 仅本机启动保留）。**F-ζ 文案诚实**——provision 两臂尾句改「the launch after this one runs on a local gateway … — this first launch goes direct」；**拒绝案记录**：终端收尾启动前重解析腿——shell 侧重实现 launchPool 的腿判定，复杂度/风险不值审计的 medium-low，copy 诚实优于终端侧腿重解析。**F-η 替换同意**——sweepProvisionMemory(poolId) 自 forgetPool 提取（全机 MAGPIE_OK 清扫、空壳修剪、无命中不写），forgetPool 委托之（行为字节不变，既有钉照绿）；connect save() 对已存在 id 两段式：首存 arm（cNote 警示「替换该 profile 且重置每台机器对该 id 的 provision 记忆」）不写，二存先清扫后写；arm 只认 id，换 id 重 arm——替换凭同意进行，被替换网关的机器记忆不得被新主机继承。**F-β dim-not-hide**——poolFamilyFit(payload, app) → own/other/any：payload 无 account → any（非 login 卡零动）、builtin 真值 → any（插件背书家族无关——网关翻译）、account.agent === app → own、其余 → other（**词表自由**：mod 无分节的任何 agent id——copilot/gemini/cursor/未来——安全落此）；panelRows 池行携 fit，panel 行与 agent-menu subrow 对 other 整行 dim（移锁同款可供性）+ tag 改 `login·<agent>`（account.WSL 真值加 `·wsl`）——**dim 只显示、绝不变行为**：他族卡处处可点（网关翻译协议），研究文档 plan 6 的 staged 判定就此落地。**§7.5 登录态显示**——officialLoginFact(card, app, machine, memo) presence 级四态：present（绑号 claude 的表 email / 非 claude 的 `auth present`）、absent（`no login on device`）、off-device（`not on device`）、unverified（`login unverified`——**诚实天花板**：codex Keyring 存储模式按设计删 auth.json、macOS 凭据在 Keychain 不可探，缺席绝不读作「未登录」）；**任何 label 不得做 validity 宣称**（rig 负钉禁 `valid`/`verified login`/`已登录`，audit §6.3 立场：只陈在场事实）；绑号 claude 臂映射 claudeAccountShape 的同四形（一个 resolver，腿判定与显示判读分居两处）；memo 每机每次刷新共享一次 claude_accounts.json 读。**errata 三条入 blueprint 修订节（dated，外环）**——(i) enrichment 落点 = readProviders 后置步（providers.js:2855-2870）而非契约字面的 panelRows cc-switch 分支：冻结的 deepEquals seam 钉（test.mjs:1924）要求 panelRows 逐字等 readProviders，而该分支本就 `return readProviders(...)`（providers.js:2599），后置步是冻结契约唯一容许的落点（一读一富，非每 seam 调用一富）；(ii) shape ③（目录在盘无登录、默认槽他号）显示映射 absent/`no login on device`（providers.js:2748-2751）：该形下 CLI 会在机上跑登录流，`not on device` 为假、validity 措辞被天花板禁——诚实的在场事实是「在机、无登录」；(iii) codex presence 读 = codexLiveLogin 的 materiality 谓词（非空 OPENAI_API_KEY 或 tokens，providers.js:1054-1059）：present-but-empty 的 auth.json 无凭据材料，读 present 即过称；落点谓词下此类文件读 unverified，只会降显示置信、从不过称。**验证**——rig 147/0（RED 52 新钉 → GREEN 145 → 外环 ISSUES(2)+5 nit → 修复轮 → 收敛）；twin 字节一致、node --check；docs 同 commit（RECIPE ×2、本 ADR、README ×2、magpie 审计 §7 状态注、official-cards 审计 §8 一句）。

**ADR 26 — 本地网关连接便利项(2026-12-15;PRD docs/local-gateway-connect.prd.md 为上游(csr 一轮 ISSUES(13) 折叠,含 blocker 级 S2 纠错),docs/local-gateway-connect.blueprint.md 冻结契约@65bd5f0,TDD 先红后绿)**:**问题**——与面板主机共置的 magpie daemon(自身 provider 收录,含 account-backed)在 herdr 无展示面:remote gateway 的 management 应答永不包含本机 daemon 条目(用户观察,audit-debts 轮后);**裁决**——只除发现摩擦,零新显示/启动语义:localGatewayProbe 复用 poolPing 无密钥原语(panel host、默认地址 `http://127.0.0.1:3425`、catch→false) + localGatewayDecision 纯缝(answered ∧ 无 profile 的 poolBase 归一等于该地址 → 地址,否则 null——重复抑制即 csr F5 裁决) + connect 对话框 open 单次 spawn(cLocalGateway 复位再发,按实例隔离无跨开污染;hint `.when` 内联条件,失败/重复/未答三路都无 hint 节点;点击只填空 endpoint 字段——InputState.set_value 对 herdr-app vendor state.rs:1339 核实,半打的输入绝不覆盖)。**拒绝案(ODP-5)**——ledger 探测抑制 hint:混合部署(自有 providers + 已 join 的 remote)会藏真库存、每开多一次 exec,而连接后的显示自解释(S2 一张未标记 remote 卡)——RECIPE 如实记 S2 语义。**S1 分类真相(csr F3)**——自连 profile 的启动物理走本机 daemon,但 poolLaunchEndpoint 按目录命名空间分类 `direct`(除非 profile id 恰配 daemon 目录前缀),钉钉真分类、不假设 loopback。**默认地址限制如实(csr F4)**——MAGPIE_ADDR/docker publish 的非默认端口不发现,手工粘贴。密钥纪律不变:粘贴一次,mod 不铸造不提取(P5)。**验证**——rig 151/0(RED 3 组 → GREEN 150 → 外环 CONVERGED + nit-1 常量地址一致性钉:probe/decision/fill 同拼一个常量);twin 字节一致;docs 同 commit(RECIPE :51、本 ADR、README ×2、PRD 状态行、REVIEW Pass 109)。

**ADR 27 — 本地网关机器绑定与可见性收敛(2026-12-15;用户裁定「绑定+自动隐藏」;PRD docs/local-gateway-binding.prd.md 为上游——csr 五轮 ISSUES 11/3/3/2/0 → SUBSTANTIVE,psv docs/local-gateway-binding.prd.psv-record.md 36/0/1/0 of 37 now + 16 项 spec-post-pd 延迟至本蓝图 rig;docs/local-gateway-binding.blueprint.md 冻结契约,TDD 先红后绿)**:**问题**——loopback endpoint 的 profile 是机器相对物:读取/判定恒在面板宿主上评估(`poolCards` void 掉 machine、probe 是宿主侧),`127.0.0.1` 语义精确;供给/启动恒在活动空间的目标机上评估(`provisionState(machine,…)`),`127.0.0.1` 漂移成目标机 loopback——B 上点本地 profile 的脚枪实形是 B 的 daemon 把自己 `magpie provider add remote-magpie url=http://127.0.0.1:3425` 加成 remote(§1 三行矩阵)。**裁决(用户 2026-12-15)**——binding+auto-hide:loopback 网关绑定连接发生机、活动机不匹配即从 magpie 面自动隐藏,**取代**第一轮草案的「跨机点击→拒绝」;ODP-1 的模型论证:cc-switch 顺在「每机自己的库=列表即该机真相」,hiding 恢复该真相,refusal 只留一张点击才说话的死卡;per-machine POOLS maps 否决(profiles 刻意面板全局,两台各跑本地 daemon = 两个 Herdr 实例两个面板态,无需 shared-state 改动)。**绑定**——save 无条件 `bound: ""`(对话框宿主;csr F1:对话框可在远程 space 活动时打开,而 loopback endpoint 无论哪个 space 开着都指宿主 daemon),F-η replace 臂经同一字面重盖,永不表单字段(负钉);活动机 stamp 是 G3 保留的未来流;legacy 无 `bound` 的 profile 按地址规则派生 `""`。**判定**——isLocalGateway:poolBase 归一 → URL parse → hostname → bracket-strip;裸 `::1` 的 `http://::1` WHATWG 拒析(csr N3),回退=scheme 剥 + pre-slash token + 末尾全数字 `:PORT` 剥,**remainder 守卫**(剥后须仍含非冒号字符——csr R4-1:无守卫的朴素 `:PORT` 剥把裸 `::1` 剥成 `:` → 非本地 → 脚枪重开;守卫下 `::1` 保、`::1:3425` 剥、`:::`/`::1:`/`::1:3425:9` 保——degenerate 拼写过藏是声明的安全方向)+ visiblePoolProfiles(machine) 唯一可见性缝。**七个 scoped 消费者**——①panelRows 选池:显式命名的隐藏 id → `[]`(csr F4:agent-menu 的 per-pool 分节否则会在隐藏池名下渲染可见池的行)、未命名落首个可见;②agent-menu main.js:113 分节过滤(ONE menu-side edit,twin pin 之外,ODP-8 修正「零 menu 改动」为假);③poolRow chips+current+forget(:867 从可见集解析,forget 锚定 resolved current,csr F6);④refresh 在 rows 读之前一次解析,resolved id 同喂 panelRows 与 status fetch(chip 高亮/状态行/列表一致,csr N1);⑤noPools 计可见(只有隐藏 profile 的机器得空态、永不发读);⑥渲染空/列双臂计可见(csr F3);⑦poolEmpty scoped 空态(零 profile 原文案字节不动;≥1 profile 但零可见 → 「the recorded gateway belongs to <machine> — it shows there, not here」,`""` 惯例 main.js:935 先例,csr F8)。**故意不 scoped 名单(B4.7)**——localGatewayDecision 重复抑制(宿主侧,hidden≡visible;已知边界:抑制比较精确 `http://127.0.0.1:3425` 而 B2 的集合更宽,localhost 拼写的 profile 不抑制 hint——记录不修,ODP-9)、sourceDetect 可用性行(**B7 撤案**:第一轮草案把 availability scoped 到可见集使 fresh-offline-B 回归——availability 全 profile → source magpie → 宿主侧读照常;scoped 后 source null → 落 `readProviders(B)` → db 查询 throw 进 note 分支而非空态;可见性门只住 noPools/渲染对,P7 钉其原文)、source sig(全 profile,connect on A 仍 cue B 的面板)、provisionDialog by-id(:1637;弹窗内机器漂移 §3 声明出界)、五个 by-id 读(poolCards/launchPool/provisionState/poolProvisionArgv/poolStatus——launchPool 是 card-prefixed `card.pool_prefix` 读,psv W1 narrowed;防可达性以 panelRows 的 [] 臂为守卫,钉守卫不钉 grep)、写路径(save/forgetPool)。**L028 陈旧注释**——providers.js :2214-2216 旧注释「in any loopback spelling, suppresses the hint」过称(代码本就精确 ADDR 比较——claim 对、注释错),改写为 exact-ADDR 边界句,负钉旧文本退场。**shadow-alias 裁定(外环 errata)**——panelRows/refresh/poolRow 内的局部 `const poolProfiles = () => visiblePoolProfiles(machine)`:行为健全(scope 内每次 poolProfiles() 读都经可见集)、逐址声明注释,且 AC5 站点账本被钉的站点行拼写依赖它——**本轮保留**、flag 未来 truthfulness 重命名(visiblePools 形,源码不再读作原始 map)。**guardedPools errata**——护栏守卫单一化(poolProfiles/可见性缝/poolEmpty 都委托);poolEmpty 经它读 TOTAL 是刻意判据(零 profile 原文案),不是 poolProfiles() 调用点、不进 AC5 的站点账本。**验证**——rig:RED → GREEN 157 → 外环 ISSUES(3)(C-1/I-1/I-2)→ 修复轮 **159/0**:**C-1(本轮唯一 Critical)=membership 解析**——refresh 的池解析原是空合并 over ALL profiles,stale `this.pool` 命名隐藏 profile 时 membership 不成立仍被选中 → 在隐藏它的机器上探测并渲染该隐藏 profile 的 id/endpoint(S2/S6 违反)→ 修=可见集上的 includes 三元(`Object.keys(poolProfiles()).includes(this.pool) ? this.pool : …[0] ?? null`;`this.pool` 三写入者不变——L052 闭合=三写入者普查+refresh 体无写回钉;L045 的 ok-154 顺位钉只钉了 ordering,由 membership 表达式+强化 AC3 钉真正闭合);修复轮随折:S-2(别名下 noPools 门两析取项逐字相同 → 归一计数)、S-3/S-4(菜单缝上提一次+poolEmpty 只测自有键——`constructor` 形 id 不能经原型躲过隐藏检查)。psv 的 16 项延迟 claims(L038-L053)以 GREEN/修复轮 rig 钉为裁定事件闭合;twin 字节一致;docs 同 commit(RECIPE :50/:51/:53、本 ADR、README ×2、PRD 状态行 pd-converged、REVIEW Pass 110)。

**ADR 28 — loopback 凭据真相：最小特权 admin 级，launch key 于 loopback 退役（2026-12-15；事实基础 docs/magpie-loopback-keys.research.md（codebase-only 读证，magpie main @ 0c7e192，file:line 引证），用户裁决 D-B′，蓝图字符串级冻结，TDD RED→GREEN）**：**裁决**——admin key 仍处处必填，但级按绑定类分极：loopbound profile 的 admin key 以 `local` 级铸造（`magpie gateway-key admin <key-name> local`），其余 endpoint 恒 `any`——magpie 管理面对无 key/普通 key 调用方一律在 peer 测试之前先拒（admin.go:55-75，keyless → 401 admin_key_required，拒绝文案自身即开方 `local`；loopback 对端 `Admin: "local"` 放行、非 loopback 需 `any`），而 ADR 27 的绑定已使 loopbound profile 的读永远骑 loopback 对端（绑定连接发生机、异机视图全隐），`any` 属超授；launch key 仅 loopback 之外必填——magpie 信任 loopback 对端任意 token（lan.go:1102-1109 IsLoopback 对端测试，包文档 :29-31「Loopback clients may still use any token」），故 save 位点对 loopbound 空 launchKey 存 `magpie`——网关自己公布的占位符（其 Connect 页 key 字段 placeholder 即 `magpie` 并注 any value works，client.js:689-699），非铸造凭据（ADR 26 P5「mod 不铸造不提取」保持诚实：占位符是网关公开发布的字面量，不是本 mod 发明的秘密）；九个 launchKey 消费点（八处启动路径 + limit 探测）经 save 时默认化零改动；validPoolProfile 按 isLocalGateway 分流（ADR 27 已单一来源的判定，零新增检测），hint/poolError/字段文案与双 doc 注释对齐。**拒绝案**——①探测门控放宽（daemon 应答才放松）：分叉 ADR 27 的单一来源判定（isLocalGateway 地址规则），两套判据必漂移；②消费侧 resolver 缝（空 key 启动时解析）：穿九个消费点，每点一处分支；③仅改文案 D-A（行为维持双 key 必填）：发送一个已知不需要的必填要求——magpie 自己的 UI 即写 any value works；④维持现状 D-C（挂账）：文案已被核证源反驳，且 binding 特性（672dcc1）改变了该要求的承重条件——绑定前 loopback endpoint 的 profile 可被任意机直连启动，launch key 对跨机真承重；绑定后其启动恒骑本机 loopback 对端，要求不再承重。**验证**——rig 181/0（RED-first LB1 组 14 钉 → GREEN；一处诚实 co-change 如实入 REVIEW：test.mjs:1501 旧 `/admin “any” key/` 跨头尾重指——共享头「needs an admin … key」+ 尾「a plain sharing key gets this refusal」，判别力只增，新文案逐字钉由 LB1 poolError 组承载；双胞胎 cmp 一致、orchestrator-exclusive rig、外环 approve 三 intent 全满足；F1=ADR 28 随本提交落盘，F2=行为组合钉折入（GREEN-on-arrival））；docs 同 commit（RECIPE :51/:85、本 ADR、README ×2、REVIEW Pass 112）。

**ADR 29 — Pi 腿：scratch agent-dir 身份通道 + models.json 环境引用键 + 逐发 MCP 携带（2026-12-15；fit gate 七判据与 H-pi 零配额 spike 在案，docs/pi-coding-agent.research.md 逐条 file:line 引证 Pi 1.10.0 包文档/发行源码、cc-switch @ 3f1e6f309c6e 的 Pi 适配源码与本地 HTTP 探针实测）**：**判据**——Pi（`@earendil-works/pi-coding-agent` 1.10.0）七判据全过：`--agent-dir`/`PI_CODING_AGENT_DIR` 是整目录身份面（settings/auth/models/resources/默认会话存储一 invocation 隔离）；`models.json` 自定义 provider（`baseUrl`/`api`/`apiKey`（`$NAME`/`${NAME}` 环境插值或 `!command`）/`models[]`）驱动 agent loop（探针物理收到 `POST /v1/chat/completions`，SSE、Authorization 携植入键、斜杠命名空间 id 原样）；headless `-p` 与 pty 下 TUI 仅凭键环境启动（TUI 屏绘仍待真机轮确认）；`--provider`/`--model` 钉 provider+model，斜杠 id 实测原样发送且 `--list-models` 列出声明窗口；resume 的 `--session`/`--resume`/`--session-id`/`--continue`/`--fork` 在 argv 面存在；MCP 全局文件即 `<agent-dir>/mcp.json`（`mcpServers` 形，Claude 同形），故逐发携带存在（实测 scratch `mcp.json` 被 `pi --agent-dir … mcp list --json` 读出）；macOS/Linux/Windows 安装器、Node ≥22.19。**身份通道 = 逐发 mktemp scratch agent dir**——`PI_CODING_AGENT_DIR` 指向 `mktemp -d ${TMPDIR:-/tmp}/herdr-pi-home.XXXXXXXXXXXX`（mktemp 失败响亮死，空值绝不回退真 home）；真 `~/.pi/agent` 逐字节不动（spike 前后 sha256 一致）。**键的优先序与溶解**——Pi 文档优先序 `--api-key` > 存储 `auth.json` > `models.json` `apiKey` > provider 环境变量；scratch 目录无存储凭据（pi 首启写空 `{}` auth.json），且卡节点复制进 scratch `models.json` 时字面 `apiKey` 改写为环境引用 `"$HERDR_PI_KEY"`、值经 `handoffSourced`（PMD/PMJ/PI_KEY 赋值，0600 scratch 文件）入进程环境 `HERDR_PI_KEY="$PI_KEY"`——永不入 argv、不写入 scratch `models.json`（无 /dev/shm 机交接通道自身是瞬时 0600 临时文件，ADR 20）；provider/model 级字面 `headers` 值一并洗为 `$HERDR_PI_HDR_<n>` 环境引用并同走 handoff（字面头秘密不落持久 scratch `models.json`；`$NAME`/`!command` 引用原样），字面键的 pi 转义（`$$`/`$!`）植前解码（env 值不再被 pi 解析）；诱饵 `OPENAI_API_KEY` 实测压不过它（请求仍携植入键）。因此 `PI_UNSET` 只清 `PI_CODING_AGENT_DIR`/`PI_CODING_AGENT_SESSION_DIR`/`HERDR_PI_KEY`，不清 provider 环境变量（清了会打断文档化的 `$NAME` 键引用卡）。`$NAME`/`${NAME}`/`!command` 引用键原样保留在 scratch `models.json`（pi 在目标机请求时解析，无可植秘密）；`--api-key` flag 存在但 ADR 20 禁用。**卡形与 classify**——cc-switch Pi 是 additive、无本地代理/路由的 app（app_config.rs:428-434），只适配原生 models.json 显式 provider（pi_config/mod.rs:1-4），行 `settings_config` 即 models.json provider 节点（services/provider/pi.rs:226-261），`provider_base_url` 读 provider `baseUrl` 或首模型 `baseUrl`；mod 把节点复制进 scratch `models.json` 的固定自定义 provider 键 `herdr`（内置 provider id 不会被误占），钉首模型 `--provider herdr --model <id>`，整张模型清单同留供 `/model` 如实列阵；classify 拒 `no-key`/`no-model`（无 models 或任一条目缺字符串 id）/`no-table`（provider 与各模型级皆无 baseUrl）/`no-api`（同形 api），`cardNote` 出 Pi 文案；loopback 端点（provider 级与 model 级 `baseUrl`）跨源判 `manager`（D7）。**MCP 逐发携带**——`readMcps` 读 cc-switch `enabled_pi` 列；launch 读目标机 live `<pi agent dir>/mcp.json` 作基底种入 scratch 世界（路径按 cc-switch `get_pi_agent_dir` 三步解析：`pi_config_dir` settings override → 目标机 `PI_CODING_AGENT_DIR` → `~/.pi/agent`，override 展开同 resolve_override_path），跨机携带集并入其上（同名携带胜；`only mine` 只留携带集；Pi 仍按自身项目信任加载已信任项目的 `.pi/mcp.json`，mod 不压制）——与 claude/codex 读 live 配置的语义对齐；定义与键同走 handoff，argv 零秘密；scratch `mcp.json`（0700 目录内 0600）在 `$TMPDIR` 随 scratch 目录与 session 同寿，携带/种入的 MCP env token 因此不在终端退出即灭（与交接文件读即删不同），此生命周期如实写入 RECIPE/README/借用弹窗。**池腿**——合成 provider 节点：`apiKey` 环境引用、网关目录钉单模型（`baseUrl` 随线协议：OpenAI 兼容 api 用 `<endpoint>/v1`；`anthropic-messages` 用裸 `<endpoint>`，因 Pi 的 Anthropic SDK 自拼 `/v1/messages`，再带 `/v1` 即 `/v1/v1/messages` 404——`@anthropic-ai/sdk/resources/messages/messages.js:36` 与 `pi-ai/dist/providers/anthropic.js:66` 源证）、目录行 `context_window`/`max_output_tokens`/`display_name` → `contextWindow`/`maxTokens`/`name`；未声明字段省略用 pi 自己的模型默认，不发明阀门）；wire `api` 随网关逐模型 `api_types`：`chat_completions`→`openai-completions`（优先），否则 `responses`→`openai-responses`，否则 `anthropic_messages`→`anthropic-messages`，无声明落 `openai-completions`；空目录无模型可钉 → 启动前诚实拒绝；审计同 codex/grok 的 `src=""` 惯例与无 hooks 形。**官方腿**——cc-switch 当前不产 Pi 官方卡，但通用官方通道补全：`PI_CODING_AGENT_DIR` 钉 cc-switch 的 live agent dir（`pi_config_dir` settings override → 目标机 `PI_CODING_AGENT_DIR` → `~/.pi/agent`，三步同 cc-switch `get_pi_agent_dir`），不建 scratch、不植键；登录存在性事实读 live `auth.json`，仅解析为非空对象才 `auth present`（空 `{}` 读 `login unverified`）；绑定非当前卡经 `cardNote` 抛 rotation 拒绝句。**世界轴边界（如实写入 RECIPE）**——scratch agent dir 是新鲜世界：真 agent dir 的 extensions/skills/prompts/themes/`AGENTS.md`/`SYSTEM.md`/settings 不加载；会话落在 scratch 目录（`$TMPDIR`）且下一发不可见（按身份稳定 home 欠迁移腿）；例外是 MCP（如上基底/携带）；项目 `.pi` 资源仍归 Pi 自己的 project trust（默认 `ask`，print/JSON/RPC 跳过，交互询问），mod 不加 `--approve`/`--no-approve`（ADR 5）。**命令解析**——pane 自己的 shell 里解析绝对路径：`command -v pi` → `$HOME/.local/bin/pi` → 管理安装 launcher `$HOME/.pi/agent/bin/pi`，皆无则响亮死；不套内层 login shell（rc 模式同绝对路径解析）。**拒绝案**——①在真 ~/.pi/agent 上直接改 live models.json（违反 ADR 1/3 零全局写入）；②临时写 live models.json 后还原（并发/崩溃即污染用户世界）；③argv 传 `--api-key`（ADR 20 明确禁止，herdr terminals.json 永存）；④只支持自定义 provider 的 `apiKey` 字面量而拒绝 `$NAME`/`!command`（原生 models.json 导入的常见形，pi 自己文档化解析，拒绝即无谓损失且清空 provider 环境变量会破坏它）——采用原样保留引用 + 不清 provider 环境变量（models.json apiKey 优先序经文档与诱饵实测双证）。**验证**——rig 182/0（RED-first：新 Pi 组先写钉跑红 → 实现后绿；含 twin 字节一致首钉、HARNESS_AGENTS 诚实 co-change、classify/crossSourceClass 语义钉、vendor 脚本形/手递文件 PMD-PI_KEY/引用键无形、PI_UNSET 精确表+provider env 不清负钉、字面 header 洗为环境引用与秘值不入 scratch 钉、pi 字面转义解码钉、official live-home 与 settings-env 两步 override/登录事实、readProviders 真行与空态、`enabled_pi` 读取 + live 基底 + 跨机合并/only-mine 语义 + 审计 findings 实走、池腿 loopback/api_types 映射（含 anthropic_messages 裸 baseUrl 钉）/未声明字段省略/空目录拒绝、poolProvisionArgv 链 Pi handoffSourced 发射形钉、借用/帮助文案 Pi 披露钉）；另以本地 HTTP 探针端到端执行 `launchArgv` 产出的 `bash -c` 脚本（真实 pi 1.10.0，exit 0、探针收到正确 key/model、scratch models.json 为 0600 且持 `$HERDR_PI_KEY`）；`node --check` 双向；外环 solidforge doc-reviewer + code-reviewer 两轮 findings 全折（poolProvisionArgv 不认 Pi handoffSourced 形 → 两种 handoff 提取形都认并钉链；anthropic-messages baseUrl 双 /v1；字面 header 秘密落 scratch；借用弹窗/帮助文案对 Pi scratch 文件寿命失实；piLiveHome 漏目标机 env 步；only-mine 对项目 `.pi/mcp.json` 的边界；grok officialLoginFact not-current 补齐；旧双/三 harness 枚举与行号锚去 stale）；docs 同 commit（docs/pi-coding-agent.research.md、guide-harness.md 七判据表+测量面+不变量/策略契约去行号化、guide-bus.md dim 词表、guide-harness.research.json claims/sources s15-s18、RECIPE ×2、README ×2、main.js 文案、本 ADR）。


**ADR 30 — HARNESS 能力注册表收口：策略对象承载 per-harness 面 + 两条注册表元测试（2026-12-16；依据 docs/architecture-pattern-assessment.md（csr 7 轮实质收敛，7/7 claims）与 docs/architecture-pattern-assessment.convergence-record.json；对已登记 harness 无行为变化重构（未知 app 原型键边界有意收敛），TDD RED-first）**：**动因**——架构评估判定不做整体设计模式改造（过度设计），但“新 harness = 一个 HARNESS 条目”的契约在外围 8 个分派面（readMcps/launchAudit/launchPool/crossSourceClass/officialSessionRoot/officialLoginFact/applyOfficial/HARNESS_AGENTS + cardNote）上仍散落 `if (app===…)`，Pi 轮触及 8 面触发 >5 阈值，且 Grok/Pi 两轮均有需评审兜底的漏接（ADR 23 B1、ADR 29 外环）。**实现**（providers.js 双胞胎）——必需字段 `title`/`appTypes`/`mergeCommon`/`classify`/`launch` + 能力字段 `agents: string[]`、`mcpColumn: string|null`（grok = 显式 null）、`auditShape: 'codex'|'claude'`（codex/grok/pi = codex 形；claude = claude 形；launchAudit 对未知值响亮 throw）、`notes: Record<string,string>`（cardNote 文案表迁入，逐句保留）、`crossSourceClass(card)`、`officialLoginFact(card, machine, memo)` 挂到每个策略对象；可选钩子 `poolLaunch?`（缺省 = 现行 claude 形池 env 兜底）、`officialSessionRoot?`（缺省 null = 默认落盘根）、`applyOfficial?`（缺省 = 模块级 applyOfficial 行为）；`readProviders` 的 official post-step 走 `(harness.applyOfficial ?? applyOfficial)`；模块级导出保留为薄封装，`HARNESS_AGENTS` 由 `HARNESS[app].agents` 派生；未知 app 用 `Object.prototype.hasOwnProperty` 守卫（`harnessFor` 保持 claude 兜底供 readProviders/launchArgv/readMcps/launchAudit/launchPool/crossSourceClass；`harnessOwn` 供 officialLoginFact/officialSessionRoot 返回 null；cardNote 返回共享句）；`"toString"` 等原型键按普通未知 app 走兜底——已登记 app 行为不变，这是对旧 `HARNESS[app] ?? claudeHarness` 误命中继承成员的有意修正（旧 readProviders 会查 app_type 'toString' 返回空、旧 launchArgv 会抛 `harness.launch is not a function`），rig 已钉 readProviders/launchArgv 的兜底语义；crossSourceClass 的 pool/official app 无关早退留在薄封装内。**TDD/回归**——rig 新增 `HARNESS-REG` 组（RED-first）：(a) 遍历 `Object.keys(HARNESS)` 断言必需字段存在与类型、逐项期望 title/agents/mcpColumn/auditShape、逐句期望全部 14 条 notes 文案并循环断言 cardNote 渲染，HARNESS_AGENTS 派生一致；(b) 四源文件（providers.js/panel main.js/agent-menu main.js/migrate.js）注释剥离后的 `app ===/!==`、`bApp ===` 分派比较字面量必须属于 HARNESS 键（负向自测未登记 id 必失败），豁免账目（APP_OF/session-move/borrowDialog bApp 文案）逐条存在且扫描字面量集合与账目精确相等（新增分支必须同步账目），providers.js 仅余 applyOfficial 默认的 claude 比较；原型键未知 app 行为回归与非法 auditShape 拒绝钉。rig 183/0（182 既有行为钉全部保持 + 1 新组）；`node --check`、twin cmp、git diff --check 通过。**外环**——solidforge:code-reviewer 审核（Approved with suggestions，无 Critical/Important）：折入 own-property 守卫、launchAudit 未知 auditShape 响亮拒绝、guide-harness 语义精确化（未知 app 各 wrapper 的真实语义、required 字段列全、applyOfficial 残留默认）、notes 精确回归钉、注释剥离扫描与账目精确集合钉。**异源外环**——solidforge:parallel-development `hetero_review.py` 异 family（minimax-m4 两次 substrate malformation `hetero-cc-error:success` 未产出 findings；改用 bigmodel / GLM-5.3-Flash 跑成）verdict passed=true、3 条 warning 全部折入：(1) 原型键未知 app 在 readProviders/launchArgv 的行为差异已修正记录并加 rig 钉（见上）；(2) providers.js 的 claude 分派比较改为精确多重集断言（恰为 applyOfficial 两处）；(3) `stripJsComments` 加引号 EOF 状态与长度保持 tripwire（负向自测奇数引号正则抛错），扫描不再可能静默吞掉后续字面量。**docs 同 commit**——docs/guide-harness.md（strategy contract/Parallel boundaries 对齐能力字段与 meta-test；exit-99 化石改 argv 文本断言）、provider-menu/RECIPE.md、agent-menu/RECIPE.md（能力字段/HARNESS_AGENTS 派生/meta-test 句）、本 ADR、REVIEW Pass 117。
