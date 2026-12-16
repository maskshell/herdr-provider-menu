# herdr-provider-menu

[English](README.md) | **简体中文**

- [Herdr](https://github.com/herdrdev/herdr-app) 集成 [cc-switch](https://github.com/farion1231/cc-switch)。
- 也可以连接 [magpie](https://github.com/yetone/magpie) 网关。其供应商与路由组化作启动卡。
- 会话在本机无法继续时，复制到远程机器继续。工作区随行。

在 [Herdr](https://github.com/herdrdev/herdr-app) 里启动 Claude Code、Codex、Grok 与 Pi。每次启动使用 [cc-switch](https://github.com/farion1231/cc-switch) 里的一个供应商身份。终端并行运行，互不影响。全局配置保持不变。一个终端跑 DeepSeek，旁边的终端跑 Kimi，都可以。会话也可以连同工作区移到另一台机器，以另一个供应商身份恢复。面板也可以从 magpie 网关取供应商。点一张网关卡，会话即对网关启动，使用网关自己的模型目录。尚未接入网关的机器从同一次点击接入。

Claude Code 与 Codex 已在 sandbox 与真机（macOS、Linux）验证；Grok 已在 sandbox 验证，首次真机启动在下一轮验证；Pi 已在 sandbox rig 与真实 Pi 1.10.0 CLI 的本地 HTTP 探针上验证，首次真机启动在下一轮验证。跨机启动一并验证。网关源已在真机（Claude Code 与 Codex）验证。Claude Code 与 Codex 的会话复制已在真机端到端验证；Grok 与 Pi 的会话复制已实现并在 rig 验证，首次真机确认安排在下一轮验证。Windows 暂不支持。[DESIGN.md](DESIGN.md) 说明工作原理、设计决策与安全姿态。[REVIEW.md](REVIEW.md) 记录验证过程。

<p><img src="agent-menu/preview.png" width="640" alt="带网关分节的 + 菜单"></p>

<p><img src="provider-menu/preview.png" width="640" alt="magpie 网关上的停靠供应商面板"></p>

仓库含两个包，各自以独立条目（附配方与预览图）列于 herdr.dev/mods：`agent-menu/`（+ 弹窗，两个 mod）与 `provider-menu/`（停靠面板）。

## 依赖

- Herdr 桌面应用。这是一个 Herdr mod，不是独立应用。
- cc-switch（在其中配好供应商），或 magpie 网关作身份源。两者二选一，面板按机器选一个源。cc-switch 仍是编辑其供应商的唯一入口。magpie server 由你自行架设。mod 只验证你给出的 endpoint，从不配置网络。
- 每台显示 cc-switch 菜单的机器装有 `sqlite3`；运行面板的机器装有 `curl`（网关视图经它读取）。macOS 自带 sqlite3。Linux 上执行 `sudo apt install sqlite3`。
- CLI 本体。`claude`、`codex`、`grok` 与 `pi` 装在它们运行的机器上。

## 安装

在 GUI 机上执行，即显示 Herdr 窗口的机器：

```sh
git clone --branch v0.9.0 --depth 1 https://github.com/maskshell/herdr-provider-menu && cd herdr-provider-menu
sh scripts/p1-install.sh    # 装入 mod、生成以你命名的 main 克隆、停靠面板(幂等)
```

然后完全退出 Herdr 并重开。标签栏 `+` 打开菜单。各 harness 行（Claude Code、Codex、Grok、Pi）各自展开该机的 cc-switch 供应商。每一条是一个显式身份。行上的数字键仍按原样启动 CLI。

不经 checkout、直接从 herdr.dev/mods 安装也可以。把各包的 `mods/*` 复制进 `~/.config/herdr-app/mods/`。配方文件说明了额外步骤：`+` 按钮的接线和面板的布局块。

### 侧栏面板

面板以 280px 停靠进个人布局，提供：

- 各 harness 的供应商列表，按堆叠区块分组。同时只展开一个区块。点击某 harness 的区块头，它展开，其余收起。
- 头部的关闭 ✕ 与 tab 栏的 “Providers” 重开钮。面板可收起、可复原，状态重启后保留。键位同样可开合（`alt-p`；macOS 为 `cmd-shift-b`——那里的 alt 是 option 键，⌥P 会打出 π）。
- 每机一个 `args` 行：持久附加启动参数，例如 `--allow-dangerously-skip-permissions`。本 mod 不自加权限旗标；用户旗标只经这一行进入。
- 每机一个 `rc profile` 行：启动经 shell profile 运行，shell 的 alias 与 function 因此生效。默认关闭。
- 每机一个 `mcp` 行：跨机启动时把本机为该 agent 勾选的 cc-switch MCP 一并带去。Claude、Codex 与 Pi 各自一个集合。`only mine` 让该会话只用携带集（对 Pi 而言，已信任项目的 `.pi/mcp.json` 仍由 Pi 自己加载）。同机启动不带。Pi 启动还会把目标机自己的 live MCP 服务器种进其 scratch agent dir，使目标机自有集合在 scratch 世界中继续生效。
- `hooks` 行：默认，跨机启动会把卡片自带的 hooks 从 settings blob 里剥掉。打开则照带。
- 每次跨机启动都带一次携带路径体检。体检不阻断启动。携带的路径在两台机器上做检查。目标机缺失的会在启动前点名。env 只报键名，永不显示值。
- 面板最底一行 `COPY SESSION  STAGE ›`：暂存聚焦中的 Claude Code、Codex、Grok 或 Pi 会话。然后把工作区复制到另一台机器，以该 harness 中任意供应商身份恢复。其他 agent 终端会按名字拒绝；非 agent 终端则明说不是 agent 会话。

面板记住上次刷新所用的机器。刷新按钮显示该机，并按当前 space 的机器重读。

Codex 供应商也能在 live 配置带有 cc-switch 目录指针的机器上启动。启动器现场为该供应商合成一份小目录，在终端拉起前就位。不确定的情形照旧拒绝，并说明原因。完整规则见 [provider-menu/RECIPE.md](provider-menu/RECIPE.md)。

`p1-install.sh` 一并安装两个包。它在每个个人布局里停靠一个 `provider-menu-panel` 块，并克隆 Herdr 自带的 `main` 布局（`main-<用户名>`）。tab 栏换成包内分叉：0.1.20+ 的 sheet 形态用 `provider-menu-tabs`，更早形态用 `my-tabs`。重跑把克隆视为你的文件，改动保留。出厂漂移会被点名。同一个开合命令绑在键位上（`alt-p`；macOS 为 `cmd-shift-b`），绑进面板停靠的每个布局。只想要菜单？从布局里删掉该块，或按该键。完整安装契约见 [provider-menu/RECIPE.md](provider-menu/RECIPE.md)。

rc 模式把 Claude Code 或 Codex 的启动改为经 `bash -[l]ic` 执行的命令串。profile 先运行，alias 与 function 都会生效。（Grok 与 Pi 在 pane 自己的 shell 中解析绝对路径二进制、不套内层 login shell，故 rc 模式对它们不改变启动。）普通启动不经 shell 解析，alias 从不展开。参数与动态环境变量因此可以放进 profile，而不必依赖本 mod。两种写法都可以：

```sh
alias claude='workspaceFolder="$(pwd)" command claude --allow-dangerously-skip-permissions'

claude() {
  workspaceFolder="$(pwd)" command claude --allow-dangerously-skip-permissions "$@"
}
```

（`command` 防止 alias 或函数递归调用自身。）

### 复制会话到另一台机器

面板底部的这一行把聚焦中的 agent 会话送上复制之路。同机复制同样可行。

1. 聚焦一个 Claude Code、Codex、Grok 或 Pi 终端，点 `STAGE ›`。卡片标出来源机器与会话的工作区。
2. 切到目标机器的 space，在那里开一个 shell，`cd` 进一个空目录（首次复制）或上次复制得到的目录（增量更新）。
3. 在卡片的列表里选中该目录，勾上复选框，点同一 harness 的一个供应商。工作区作为经校验的快照过境。可再生目录留下。其余文件随行，含 `.env` 与凭据。确认弹窗写明随行内容。transcript 落在目标机的 CLI 会找到的位置。会话以所点供应商的身份恢复。首条消息可在确认弹窗里编辑。
4. 随后的模态窗裁决源端去向：保留，或停掉它的标签。按 Esc 视同保留。

一次复制后两端各带一个 `.herdr-migrated` 标记。此后向目标端的复制走增量，含删除。目标端自己的改动会在下一次复制中被覆盖——目标位即停车位，设计如此。`Cancel` 中止运行并清扫两端临时打包文件。卡片的红色 `Clear` 丢弃暂存本身。

### 无头机

无头机只运行 core 与 CLI，不需要安装。菜单打开时读取该机自己的 `~/.cc-switch/cc-switch.db`。把数据库带到该机由你自行解决：用 cc-switch 自带的同步（WebDAV），或在装有 cc-switch GUI 的机器上配置。

无头机也可以没有自己的数据库。在 GUI 机的 space 里刷新面板，切到无头机的 space，在那里点击供应商。身份经交接文件传递，被记录的命令只含文件路径。要用无头机自己的数据库，切到它的 space 再刷新。

## 更新

```sh
git fetch --tags
git checkout v0.9.0    # 要更新到的 release tag
sh scripts/p1-install.sh
```

Herdr 升级后，重跑一次脚本即可。菜单、面板、克隆布局与开合键位由此全部就位。

## 卸载

```sh
rm -rf ~/.config/herdr-app/mods/agent-menu ~/.config/herdr-app/mods/my-tabs ~/.config/herdr-app/mods/provider-menu
herdr-app do layout.switch '{"name":"main"}'
```

以上命令回到出厂布局。不需要的个人布局文件（`~/.config/herdr-app/layouts/` 下）可以删除。记录过的 `args` 与 `rc profile` 值留在 Herdr 共享状态里，mod 移除后不再起作用。`~/.config/herdr-app/keys.json` 的 `layout:<名字>` 段里，脚本加的 `alt-p` 绑定（macOS 为 `cmd-shift-b`）也一并移除。保留在磁盘上的个人布局仍带面板块、重开钮块与包过的 tab 栏。删掉该文件，或移除这些节点并把 tab 栏解包，才算清理干净。

## magpie 网关源

一台机器的供应商菜单可以来自 magpie 网关而非 cc-switch。通过面板 `＋ gateway` 录入一次。你填三项：gateway id、endpoint、server 上手建的 key——读网关用的 admin gateway key（本机 loopback 网关 `local` 级即够，远程网关需 `any` 级），与发起 agent 用的普通 launch gateway key（仅 loopback 之外必填：本机网关不需要，字段留空即存 `magpie`——网关自己公布的占位符）。保存覆盖已存在的 gateway id 时会问两次：第一次保存给出警示（该 profile 将被替换、各机器对该 id 记住的 provision 选择将被重置），第二次才落盘。机器间的网络通路由你解决（VPN、隧道、局域网皆可），mod 只验证你给出的 endpoint。打开连接对话框时，面板会（无密钥地）探测本机默认地址上是否已有 magpie gateway 在应答，并一键填入 `http://127.0.0.1:3425`——只填空字段，绝不覆盖输入；配置了其他端口的 daemon 不在发现范围，请手工粘贴。endpoint 指向 loopback 主机（`localhost`、`127.0.0.1`、`::1`）的网关绑定到 Herdr 运行的那台机器——其他机器的 magpie 视图将其隐藏（chips、状态行、卡片）。

网关的 providers 与 routing groups 随即以卡的形式出现在两个面板。宿主自身登录背书的卡带 `login` 标签，背书家族与本节不同时标签点名该 agent——这样的卡整行灰显但仍可点击。cc-switch 官方卡携带启动机的 presence 级登录态标签（解析到的账号 email、`auth present`、`no login on device`、`not on device` 或 `login unverified`）——只陈述在场事实，绝不做有效性宣称。在没有 magpie client 的机器上点网关卡，可选「安装 client 并追加网关」，或「本次直连启动」——弹窗如实说明：首次启动本身走直连，本地网关从下一次启动开始服务。选择按机器记忆，卡片上的芯片可清除。

启动以目录为准。会话钉在网关自己目录里的一个模型上。`/model` 列出网关的模型，钉值在首位。会话按网关声明的上下文窗口压缩——你在 magpie 里设置的窗口原样生效。连接多个网关时，agent 菜单按网关分节。

详见 [provider-menu/RECIPE.md](provider-menu/RECIPE.md) 的 gateway view 一节。

## 制约

- Windows 暂不支持作为 GUI 机或启动目标。启动命令使用 `env`、`bash` 与 `/dev/shm`。从 Windows space 启动会显示解释弹窗。Windows 机器可以作为数据库源，读取它的 cc-switch.db 只需要 sqlite3。
- 需要本地路由的格式仍只能经 cc-switch 本身运行：它们灰显并注明原因，本 mod 不启动它们。cc-switch 的官方账号卡可以启动——机器上有该账号时，绑定的卡以它自己的账号目录启动；机器上没有时，以一句如实的提示拒绝。
- 本 mod 不自加 `--dangerously-skip-permissions` 等权限旗标；用户旗标只经记录的 `args` 行进入启动。mod 自建的 argv 词有：迁移恢复 argv、网关 codex 目录覆写、codex 卡 config.toml 覆写，以及 grok/pi 的 scratch 配置与会话存储启动词。
- 凭据经交接文件送达 CLI，绝不走命令行。文件为 0600。有 `/dev/shm` 的机器在 `/dev/shm` 下；没有的（macOS）用按用户的临时目录，终端一读即删。被记录的启动命令只含文件路径。向无 RAM 通道机器的跨机首次启动会按机器对弹窗确认。细节见 DESIGN.md §6。
- 仅存在于 live 设置文件（`~/.claude/settings.json`）里的环境变量键会被逐次启动挡掉。`CLAUDE_CODE_*` 等调优键应配在各供应商上（cc-switch 里），而不是只写在 live 文件里。
- 携带的 MCP 定义 env 里可含 token。它们与凭据走同一交接。Claude Code 与 Codex 的定义在启动进程存活期间停留在其命令行上，不留记录；Pi 的定义则落在 `$TMPDIR` 下 scratch agent dir 内 0600 的 `mcp.json` 中（留存到系统清理临时目录）。在目标机上，携带集与该机自有定义合并；同名时携带的定义在该会话胜出。
- Pi 在每发新建的 scratch agent 目录（`$TMPDIR` 下的 `PI_CODING_AGENT_DIR`）中启动：卡片的 `models.json` provider 节点写在那里，key 以环境引用形式出现，live `~/.pi/agent` 的 extensions、skills、prompts、themes、`AGENTS.md` 与 settings 不加载。MCP 服务器经目标机 live `mcp.json` 种子/携带集进入。keyed Pi 的会话住在 mod 自有的稳定目录 `$HOME/.herdr-provider-menu/pi/sessions`（`PI_CODING_AGENT_SESSION_DIR`，0700，仅会话），跨启动存活并可复制/恢复；keyed Grok 的会话同样住在 `$HOME/.herdr-provider-menu/grok`（由 scratch `GROK_HOME` 符号链接接入）。official Grok/Pi 仍用各自 live home；keyed 启动不触碰真实 `~/.grok` 与 `~/.pi/agent`。Grok 会话复制支持 2.0.15 的 `agent-host/sessions` 布局；更旧的 `sessions/<encoded-cwd>/<id>/` 目录尚未被发现。
- 会话复制把工作区文件写到目标机磁盘，含 `.env` 与凭据。暂存包与落盘的会话记录按 0600 写入（Grok 会话目录复制会带上若存在的 sqlite WAL 侧车；运行中会话是尽力快照，条件允许时请在会话空闲时复制）。其余由确认弹窗在运行前写明。复制运行期间，文件内容会短暂出现在接收机的进程列表里。放置的会话载荷在读取时校验字节数、写入后回读比对；不一致会在恢复会话前使复制失败。
- 无头机上，数据库由你自行解决。`scripts/seed-cc-switch-db.py` 是验证工具，不是建库方式。

## 延伸阅读

- [README.md](README.md)，英文主版本。
- [agent-menu/RECIPE.md](agent-menu/RECIPE.md) 与 [provider-menu/RECIPE.md](provider-menu/RECIPE.md)：两个包在 herdr.dev/mods 上的条目内容。
- [DESIGN.md](DESIGN.md)：架构、启动配方、安全、测试与 scripts 说明。
- [REVIEW.md](REVIEW.md)：验证记录。证据在 `evidence/`。
- [LICENSE](LICENSE)，MIT。
