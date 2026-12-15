# magpie 源集成设计（源抽象 + 中心网关 + client 供给）

版本：v1 草案（bc 双环收敛中）。权威链见 §12；仓库级约定以 DESIGN.md 为权威，特性级以本文档为权威。研究底座：docs/arch-magpie-central.research.json（37 claims，已收敛）。

## 1. 定位

provider-menu 新增 magpie 作为与 cc-switch **二选一**的 provider 源（用户裁定 2026-12-07：两者无关、互为替代）。magpie（yetone/magpie）是本地 AI 网关：池化订阅/key、路由组 failover、gateway key 对外服务（默认 :3425，Management API `/v1/magpie/admin/` 供脚本化管理）。部署形态：中心 magpie（NAS Docker gateway 或任一常驻机）+ 各机的 magpie client（Remote magpie provider 接入池），全部处于用户自建的可达网络（tailnet / 纯 WG / 隧道 / 局域网——**mod 不涉入网络层**，用户裁定）。面板因此获得第二种卡片视图：池视图（profile 锚定，切 space 不变），与现有 cc-switch 视图（space 锚定）并存互斥。

## 2. 不做什么

- **网络层零触碰**：不安装/配置 tailscale、wg、隧道或任何 VPN 产品；不解析网络拓扑。可达性由用户解决，mod 只做探测（P4）与提示；研究结论中 tailnet/auth-key 细节降级为 RECIPE 示例句，非 provision 步骤
- **不做 cc-switch↔magpie 数据迁移**：两源互不读写对方；卡片供给各归各（DB 供给归用户，沿 Pass 14 裁定）
- **不改现有 cc-switch 行为一字**：cc-switch 源下所有 v0.6/v0.7 行为原样（hooks/mcp/体检/borrow/迁移流）
- **不做模型选择 UI**（v1）：池卡点击 = 钉池身份；模型由 harness 原生选择（`/model`）或 extra args 指定池内 id
- **不碰 Windows 启动面**：既有 gate 照旧
- **不做跨源管理器锚定卡的启动**（v1 拒绝，见 D7）
- magpie **server 的部署与就绪**（安装、sharing、gateway key 建立）归用户；mod 只探测其状态并提示

## 3. 分层

1. **源接口层（providers.js，twin 双包字节同步）**：`sourceDetect(machine)` → `cc-switch | magpie(pool profile) | none`；`readCards(source, machine)` 统一卡形（id/name/kind/payload/池前缀）；cc-switch 路径逐字不变。**twin 契约保持**——全部源逻辑住 providers.js，双包自动同得（rig 既有 twin 断言看住）
2. **magpie 读后端（providers.js）**：Management API 客户端，走 `exec("curl", …, {on: <panel host>})`（无 Origin 头，非浏览器，API 可用）；`GET providers`、`GET routing-groups` 铸卡；鉴权 `Authorization: Bearer <admin key>`（admin key 每端点必配——本机 loopback 网关 `local` 级即够（管理 API 对 loopback 对端放行任意非空 admin 级），其他端点需 `any`；网络可读）。**curl 成为新前置依赖**（sqlite3 先例：RECIPE 前置清单点名）
3. **面板 UI 层（main.js，包内）**：源发现接线；magpie 源的头部行裁剪（mcp/hooks 退场）+ gateway 状态行；池选择器（多 profile）；三态失败提示；provision 同意弹窗
4. **provision 层（providers.js + main.js）**：探测链 P4→P1→P3→P2（exec-on-target，checkPaths 同款）；安装（官方 install.sh 终端版）与接入（`magpie provider add remote-magpie`，key 经 /dev/shm 0600）两段各带同意面
5. **launch 合成层（providers.js）**：magpie 卡 → env 指 launch endpoint（per-machine 二象，见 D4）+ gateway key；codex 腿合成 config.toml provider 条目指向 gateway
6. **文档 + rig**：RECIPE×2、README×2、DESIGN.md §+ADR、rig 新组（curl shim + 本地 HTTP stub 冒充 Management API/gateway）

## 4. 关键决策与理由

**D1 — 源接口缝**：`sourceDetect` 返回机器的身份管理器类别；`readCards` 输出统一卡形，launch 合成按源取 payload。缝选在「读卡」而非「读原始配置」——两源的 payload 语义不同（vendor 端点 vs gateway+模型 id），统一的是**卡的形状与启动动词**，不是配置格式。cc-switch 分支零改动（回归面最小）。

**D2 — magpie 读路径只走 Management API**（研究 claim 5/6）：不扒 `~/.config/magpie` 配置文件（格式非承诺接口）。前提三件：admin key（**手建一次**——API 不能自升权，研究 claim 6；本机 loopback 网关 `local` 级即够（管理 API 对 loopback 对端放行任意非空 admin 级），其他端点需 `any`）、secret 仅 add-key 应答返回一次（面板配置时用户粘贴一次）、面板宿主机可达 server（自然前提，RECIPE 前置）。管理 API 永不回 provider secrets——mod 天然拿不到也无需拿 vendor key。

**D3 — 卡粒度默认 provider 级，路由组同卡**（odp-card-grain 采纳建议）：`GET providers` 的每个 provider = 一张卡（对齐 cc-switch 的「卡=身份」心智），`GET routing-groups` 的每组 = 一张卡（池定义的聚合身份）。模型由 harness 原生选择（卡内模型集即池目录的该 provider 子集）。拒绝的备选：模型 id 级卡（卡数爆炸、UI 重、且 `office/…` id 由 agent /model 选更自然）；纯路由组卡（丢 provider 级控制）。

**D4 — launch endpoint 的 per-machine 二象**（odp-launch-endpoint 采纳建议）：点池卡后先 P2（目标机 loopback:3425 应答？）→ 有已接入的本地 client = **loopback 启动**（T2 形态，享受本地用量/路由）；无 = P4（目标机 → profile endpoint 可达？）→ **直连池 endpoint 启动**（T1 轻量形态，零安装）。两形态并存合法，provision 是升级路径不是门槛。**池 profile 携带两把钥匙**：admin key（Management API 读池；本机 loopback 网关 `local` 级即够（管理 API 对 loopback 对端放行任意非空 admin 级），其他端点需 `any`）与 **launch gateway key**（普通 enabled key、`quotas` 许可开——直连 env 与 client 接入共用它，绝不用 admin key 发起 agent）；launch key 建服务器时一并手建、粘贴一次入 profile，启动时经 /dev/shm 通道到目标机。**启动时池核验**：P2 应答后以 launch key 询问 loopback gateway 的模型目录、确认本池前缀在场——不匹配则落 P4/直连并提示「本机 client 连的是别的池」。启动同意弹窗给双选：**「安装 client 并接入池（推荐——本地 gateway、用量可见、failover 配置）」/「本次不经 client 直连启动」**，选择按目标机记忆。

**D5 — provision 探测链与同意面**（odp-consent 采纳建议）：链序 P4（可达）→ P1（client 在）→ P3（连的是此池？）→ P2（本地 gateway 活）。重活各带同意面：安装弹窗、接入弹窗（**增量措辞**——client 可挂多池，`provider add remote-magpie id=<pool>` 不动已有池，研究 claim 1/4；弹窗禁用「加入」排他暗示，用「追加池」）。记忆按 目标机×池 粒（`provider-menu.magpie.ok[dst][pool]`），另设总开关「自动供给」默认开、可关（关=只启动已接入机，否则提示）。

**D6 — 网络边界**（用户裁定）：mod 不触网络层。endpoint 是用户断言（server 的 Gateway → Connect 页 / `MAGPIE_PUBLIC_URL` 抄来），裸 host 补默认 :3425 仅为本机探测便利；P4 从目标机视角验证断言，失败提示三点名（地址、目标机、缺什么）+ 边界句（「网络可达性由你解决——VPN/隧道/局域网皆可，mod 不配置网络」）。非默认端口的 client 重寻行为 experiment-open（文档只述地址重寻），RECIPE 指引「非默认端口部署请给稳定地址」。

**D7 — 跨源启动矩阵**（odp-cross-source 采纳建议）：源与跨机正交（用户裁定）。cc-switch 面板（A 机）→ 目标机 B 为 magpie 机：**vendor 锚定卡放行**（载荷自足：全局端点+全局 key，B 的管理器无关），borrow 行加提示「此启动将 B 的会话钉在携带的 vendor 身份上（绕过 B 的池）」防惊愕（B 的 magpie 改写过 agent 配置，env 会话级压过是特性不是 bug）；**管理器锚定卡（loopback/gateway-key 端点）拒绝**跨管理器启动——逐字搬运会命中错 gateway/被 401，翻译需读对端管理器，v1 不做（deferred ODP）。拒绝类仅指 cc-switch 侧管理器锚定载荷的逐字搬运；**池卡永不逐字搬运**（payload 由 D4 的 P2/P4 在目标机现场重合成），不在拒绝类内。staged COPY SESSION 卡不受面板切换影响，切换时 armed 卡给防误提示。

**D8 — 面板 UI 按源裁剪**（odp-ui-rows 采纳建议）：magpie 源下 `mcp`/`hooks` 行退场（cc-switch 卡 blob 概念，对 magpie 卡 moot；MCP 是 gateway 自己的 `/mcp/...` 机制）；新增 gateway 状态行（池 id、gateway 应答态、用量入口——读路径走 launch key 的 `quotas` 许可，研究 claim 14/34）。四态失败分开点名：不可达（网络）/ 401（key 无效）/ 403-非 admin key（错误体 `gateway_key_not_admin`）/ 403-ALLOW_IPS——不混为「连不上」（§7）。agent-menu 弹窗经同一源层自动获得池卡（case 15，编号见 §4 场景矩阵）。

**D9 — 双源并存**（odp-dual-source 采纳建议）：机器两管理器都在时，面板给源选择器（cc-switch 视图 / 池视图并列），选择按机器记忆（`provider-menu.source[machine]`）。默认显示 cc-switch 视图（现状优先，防行为惊变）。

### 场景矩阵（case 编号权威源）

| # | 面板源 | server 位置 | space 在 | 目标机状态 | 行为 |
|---|---|---|---|---|---|
| 1 | magpie | 本机 | 本机 | — | loopback 直启 |
| 2 | magpie | 远程 | 本机 | 有 client→loopback；无→直连池 endpoint（T1/T2 二象并存） | D4 分流 |
| 3 | magpie | 任意 | 远端 B | 无 magpie | provision：P4→安装同意→装→接入→验证→启动 |
| 4 | magpie | 任意 | 远端 B | 有 client 连**别的池** | 「追加池」增量接入（不排他）；池前缀自区分 |
| 5 | magpie | 任意 | 远端 B | 已连此池 | 轻量验证→直接启动（稳态主路径） |
| 6 | magpie | 任意 | 远端 B | P4 不通 | D6 提示句；多候选端点 deferred |
| 7 | magpie | 任意 | 任意 | server 未就绪 | 四态提示（§7） |
| 8 | cc-switch | — | 本机 | — | 现状 |
| 9 | cc-switch | — | 远端 B（有 cc-switch） | — | 现状跨机机制 |
| 10 | cc-switch | — | 远端 B（只有 magpie） | — | vendor 卡放行 + borrow 提示行；管理器锚定卡拒绝（D7） |
| 11 | 切面板 | 任意 | 任意 | armed COPY SESSION 卡 | 暂存不受切换影响 + 防误提示 |
| 12 | 多池 | office+home | 任意 | — | 池选择器；client 多池并存 |
| 13 | 迁移流 | magpie | A→B | B 任意 | resume 身份=所点池卡；provision 检查照走 |
| 14 | agent-menu | 双源 | 任意 | — | 同一源层，池卡自动出现 |
| 15 | 池核验 | 任意 | 远端 B | client 连别的池 | 落直连 + 点名两池 id（D4 启动时池核验） |

## 5. 跨边界契约

- **卡形缝**：`readCards` 输出 `{id, name, kind: vendor|pool-provider|pool-group, payload, pool_prefix?}`；launch 合成只认卡形，不问源
- **源面元数据缝**：`sourceRows(source)` 由 providers.js 导出（哪些头部行存在、四态提示文案、状态行字段）——两包 main.js 是**通用渲染器**，per-source 的 UI 决策全部住 twin 侧，杜绝双包漂移
- **端点断言契约**：endpoint 用户断言（Connect 页/MAGPIE_PUBLIC_URL 抄写），mod 只验证（P4/P2），裸 host 缺省补 :3425 仅为本机便利
- **secret 通道契约**：一切带 secret 的 exec（Management API 调用、join 命令）argv 只携带文件路径，secret 经 `$(cat …)`/`curl --header @file` 消费后即删——有 /dev/shm 的机器走 RAM 0600 文件；无 RAM 通道的机器（macOS）的 **一切 secret 通道（读取、launch、join）**走 per-user TMPDIR 的 transient 0600 临时文件（2026-12-08 ADR 19 读路径先行,2026-12-09 ADR 20 扩及 launch/join：不进 argv、用后即移除——读取是毫秒窗口,launch 到终端读到为止,join 到 installer 完成为止（消费者带 trap,TERM/INT/EXIT 兜底;SIGKILL 残留由系统 temp 清扫兜底）——属性等价:0600 用户隔离×毫秒寿命×不进 argv,RAM 只是「无取证残留」的实现而非属性本身;面板在无 RAM 通道机器上如实明示）;**2026-12-09 真机接入回环两笔**:幂等 re-join——`provider add` 对已接入且 key 相同的回应「already added」读作成功(key 等价由 magpie 自家 sameProvider 把关,provider.go:1864-1868);**join 台账判定**——connected 兜底查目标机 `magpie providers` 表(「Remote magpie <id> <url>」行),本地网关永不认识远端 launch key 故命名空间检查读所有已接入机为未接入;本地 exec 钉回 app 自身 HOME(rig shim 重定位 exec 家目录),id 清洗为 slug 类且刻意不加引号(引号会进正则)。install 终端开 y/N 门:打印确切 curl 命令、取消即撤植 key。**2026-12-09 安全轮(ADR 21)两笔**:reads(与 usage 探测)钉回面板机——admin/launch key 是面板侧资产,被浏览机器不再是 transit 节点(`mgmtGet(null,…)`);P2 loopback 探测的固有暴露如实记录(向 127.0.0.1:3425 先鉴权后验应答,多用户主机抢注者每次尝试可收割一把 launch key=配额权力非 admin,共享主机须可信)。**2026-12-09 ADR 20 通道统一:join/launch 同走双通道、inline argv 回退整体移除**——launch 的 inline 回退把 secret 永久写进 terminals.json(重启不清、无清扫),严格劣于 0600 临时文件(读后即删;同用户攻击者本可读 cc-switch.db/shared() 存储,残留边际≈0;跨用户被 0700 目录挡住,与 /dev/shm 0600 同级);双通道皆死=诚实拒绝(credential refuses to ride the command line);跨机 borrow 弹窗保留,理由改为「credential 短暂触及目标机磁盘」(RAM 机零落盘不询问,同机静默)
- **at-rest 姿态**：池 profile（endpoint + admin key + launch key）驻面板宿主机的 shared() 持久存储（`~/.config/herdr-app` 用户私有目录）。威胁陈述：面板宿主机被攻破即暴露池管理权。接受此 trade：(a) 该机 at-rest 本就持有 cc-switch db 与全部 agent 凭据（等密或更密）；(b) key 池域 scoped、可服务端独立 rotate/吊销（rotate → 面板重贴一次）；(c) 最小权限切分——admin 仅读池，agent 发起走 launch key
- **Management API 契约**：Bearer admin key（每端点必配——本机 loopback 网关 `local` 级即够（管理 API 对 loopback 对端放行任意非空 admin 级），其他端点需 `any`）；永不回 provider secrets；API 不能自升权（admin key 手建一次）；浏览器拒绝逻辑与 mod 无关（curl 无 Origin）
- **增量接入契约**：`provider add remote-magpie id=<pool>` 只增不改；多池 id 前缀自区分
- **模型 id 命名空间契约**：`<pool>/<provider>/<model>` 跨池成员同名（研究 claim 2），迁移流 resume 可靠
- **twin 契约**：providers.js 字节同步双包（rig 首断言看住）——源层必须住 providers.js

## 6. 并行边界（files_touched）

- `provider-menu/mods/provider-menu/providers.js` + twin（源接口层、magpie 读、launch 合成、探测链——全部 twin 侧）
- `provider-menu/mods/provider-menu/main.js` + `agent-menu/mods/agent-menu/main.js`（行裁剪/池选择器/卡渲染/provision 弹窗/gateway 状态行——T5 的「main.js×2」即此两文件；agent-menu 包内 my-tabs/provider-menu-tabs 的 main.js 不动）
- `scripts/rig/test.mjs`（+curl shim、+本地 HTTP stub 池、+源探测/卡形/launch 合成/provision 探测组）
- `agent-menu/RECIPE.md`、`provider-menu/RECIPE.md`、`README.md`、`README.zh-CN.md`、`DESIGN.md`（§+ADR）
- 不动：migrate.js 的搬运机制本体、keys.json 逻辑、既有 cc-switch 行为路径

## 7. 失败模式与降级

- Management API 401（key 无效）→ 池视图空态 + 提示「粘贴的 key 不被接受——核对 profile 两把 key」
- 403-a（错误体 `gateway_key_not_admin`）→ 提示「读池需 admin key——管理 API 永不 keyless 放行（本机 loopback 也不豁免），普通分享 key 同得此错；loopback endpoint 铸 `local` 级、其余 endpoint 铸 `any`（`magpie gateway-key admin <key-name> local`——或 `any`，其他机器；`<key-name>` 即铸 key 时起的名字）」
- 403-b（ALLOW_IPS 地址拒绝）→ 提示「server 的 Allowed addresses 拒绝了本机——把面板宿主机地址加白」
- 不可达（面板宿主机 → server）→ 提示「面板机器需可达 server（你的网络解决）」
- launch key 无 `quotas` 许可 → 状态行优雅降级隐藏用量入口，RECIPE 写明 `magpie gateway-key quotas <key-name> on` 开启
- 启动时 P2 应答但池核验失败 → 落直连 + 提示点名两池 id
- P4 目标机不可达 → D6 提示句
- 安装失败（目标机无 curl/网络不通 usemagpie.ai/平台不支持）→ 如实点名，建议手动安装后重试（安装永远可跳过，走直连）
- join 后 P3 仍不匹配 → 提示重查 endpoint/pool id 拼写
- 非默认端口重寻未知 → RECIPE 指引稳定地址
- twin 漂移 → rig 首断言红，阻断
- curl 缺失（面板宿主机）→ 源探测降级 + 前置提示（sqlite3 同款句式）

## 8. 版本策略

v0.7.0（v0.6.0 已发）。发布前 rig 全绿（含新组）+ `herdr-app check` 双包 + 沙箱走查（真 magpie Docker gateway + 假 client 供给全链）。真机轮标记用户轮（沿 ADR 13）。CHANGELOG 条目：magpie 源（二选一）+ 池视图 + client 供给。

## 9. 验收观察表（surface completeness）

| 面 | 观察 |
| --- | --- |
| cc-switch 机面板 | 与 v0.7 前（即当前 master）行为逐项无差 |
| magpie 机面板（池视图） | 头部无 mcp/hooks 行、有 gateway 状态行；卡 = 池 providers+路由组；池选择器切池 |
| 本机池卡点击 | env 指 loopback（有 client）或 profile endpoint（无 client），二象分流正确 |
| 跨机池卡点击（B 无 client） | 弹窗（安装/直连双选）；选安装则装+追加池+验证后启动；全链 secret 走 /dev/shm 文件不落 argv |
| 启动时池核验 | 本机 client 连别的池 → 落直连 + 提示点名两池 id |
| 用量入口降级 | launch key 无 quotas 许可 → 状态行隐藏用量入口，其余照常 |
| B 已连他池 | 「追加池」弹窗措辞；已有池不受影响 |
| server 四态 | 不可达/401/403-非admin/403-ALLOW_IPS 四种提示各自点名 |
| cc-switch 卡 → magpie 机 | vendor 卡放行 + borrow 提示行；管理器锚定卡拒绝并点名 |
| agent-menu 弹窗 | magpie 机的 space 中弹窗 submenu 出现池卡 |
| 文档 | RECIPE 双包源章节、README 双语、DESIGN §+ADR；curl/admin-key 前置清单 |

## 10. 工作包与完成判据

| id | 包 | 内容 | DoD | 依赖 | 复杂度 |
| --- | --- | --- | --- | --- | --- |
| T1 | 源接口层 | sourceDetect + profile 存储（shared 键族）+ readCards 统一卡形（providers.js，twin） | rig：探测三态、卡形、cc-switch 分支零差（现有组全绿不漂） | — | M |
| T2 | magpie 读后端 | Management API 客户端（exec curl）+ 卡铸形 + 四态错误分类（providers.js，twin） | rig：curl shim + HTTP stub 池，401/403-not-admin/403-ALLOW_IPS/不可达分类断言 | T1 | M |
| T3 | launch 合成 | magpie 卡 payload（env/codex 条目）+ P2/P4 二象分流（providers.js，twin） | rig：loopback/直连分流、payload 形状、模型 id 透传 | T2 | M |
| T4 | provision 层 | P1/P3 探测 + 安装/接入同意弹窗 + /dev/shm key 通道 + 追加措辞 + 记忆键 + 总开关（providers.js+main.js） | rig：探测链 fixture；沙箱：假 gateway 全链（装 stub 版 client 脚本替代真 install.sh） | T3 | L |
| T5 | 面板 UI | 行裁剪、池选择器、池卡渲染、三态提示、agent-menu 同层（main.js×2） | 沙箱目验：双源机器、池视图、弹窗；check 双包 | T4 | M |
| T6 | 跨源守卫 | vendor 放行/管理器锚定拒绝 + borrow 提示行 + staged 守卫（providers.js+main.js） | rig：拒绝分类断言；沙箱：case 10 走查 | T3 | S |
| T7 | 文档与验证 | RECIPE×2、README×2、DESIGN §+ADR；rig 全量、check 双包、沙箱全链走查、真机轮标记 | 全绿 + 文档对表无漂移 | T5, T6 | M |

## 11. 决策点（ODP）——已按研究给出建议并采纳

| id | 问题 | 采纳的建议（证据→建议→接受） |
| --- | --- | --- |
| odp-card-grain | 池卡粒度 | 证据：Management API `GET providers`/`GET routing-groups` 两清单现成、模型 id 命名空间跨成员稳定（研究 claim 2/5）。建议：provider 级卡+路由组卡，模型走 harness 原生选择。接受。备选拒因：模型 id 级卡数爆炸且 UI 重；纯路由组丢 provider 控制 |
| odp-launch-endpoint | 启动端点 | 证据：client 本地 gateway 与直连池皆官方形态（研究 claim 1/34）。建议：P2 分流二象（D4），弹窗双选。接受 |
| odp-ui-rows | 行处置 | 证据：mcp/hooks 语义绑 cc-switch blob（研究 claim 17）；gateway 状态可由 API 读（claim 5/14）。建议：退场+状态行（D8）。接受 |
| odp-consent | 同意粒度 | 证据：mod 先例（borrow/move/Windows gate，claim 18）。建议：首启 per-目标机×池弹窗+记忆+总开关（D5）。接受 |
| odp-dual-source | 双源并存 UI | 证据：二选一裁定 + space 锚定/池锚定不对称。建议：源选择器按机记忆，默认 cc-switch（D9）。接受 |
| odp-cross-source | 异源跨机 | 证据：vendor 载荷自足 vs 管理器锚定分析（本会话 case 10/矩阵）。建议：vendor 放行+提示行；管理器锚定拒绝（D7）；身份翻译 deferred。接受 |
| odp-magpie-read | 读路径 | 证据：研究 claim 5/6 + 铸钥三约束（claim 6）。建议：Management API only + admin-any 手建一次。接受 |
| odp-multi-endpoint | 多候选端点 | 建议：deferred——单端点+失败提示够 v1；多候选按序试探列 v2。接受（deferred） |
| odp-rediscovery-port | 非默认端口重寻 | 证据：文档只述地址重寻未提端口。建议：experiment-open 记录 + RECIPE 稳定地址指引。接受（记录） |
| odp-provision-scope | provision 边界 | 证据：用户两裁定（magpie client 安装接入归 mod；网络层绝不）。建议：探测四步+安装接入=mod；网络=用户。接受（裁定固化） |

## 12. 权威链（authority-chain）

本文档 = 本特性唯一权威；工作包 dod_ref 全部指向本文 §10。研究底座 docs/arch-magpie-central.research.json（已收敛）为事实来源；仓库级约定以 DESIGN.md 为权威；对端事实以 magpie 本地仓库（~/dev/ws-ai/magpie，docs/reference.md）与 cc-switch 仓库 master 树为引用基准，上游再变以当期树为准并回读修订。
