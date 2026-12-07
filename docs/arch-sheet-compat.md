# Sheet 改版兼容轮设计（tabs → sheet-tabs）

版本：v1 草案（bc 双环收敛中）。权威链见 §12；仓库级约定以 DESIGN.md 为权威，特性级以本文档为权威。

## 1. 定位

herdr-app 0.1.20（4db83ff，2026-12-06 前后发布）替换了出厂 main 布局：tab 栏从 `tabs` mod 换为 `sheet-tabs`（配套 `sheet-side` 侧栏），出厂 mods 同时保留 `tabs`/`new-menu`（旧 mod 不删）。这使 provider-menu 当前 master（95dca6d）在 **0.1.20 新装**上破损：

- p1-install.sh 创建克隆路径 locate 只认 `content.mod == "tabs"`，找不到即响亮拒绝（既有行为）——0.1.20 上克隆永不生成；
- 个人布局接线 walk 只做 `tabs → my-tabs` 替换——sheet 形态下 `+` 按钮接线无处可打（`+` 仍开出厂菜单）；
- my-tabs 是出厂 `tabs` 的分叉——一行语义 diff（main.js 的 tab-new 回调 `openOverlay({mod:"new-menu"…})` → `"agent-menu"`，另有两行出处头注释），没有 sheet 版本。

**不受影响的面**（研究钉死，见 §4/D4）：已装用户（0.1.18 时代克隆）在机器升级到 0.1.20 后照常工作——`tabs` mod 仍在厂，克隆布局（非出厂名）不被 sync_layouts 触碰，`+` 接线保持。Pass 56 的出厂体检会在升级后正确报「factory gained: sheet-side, sheet-tabs…」。

## 2. 不做什么

- **不动 herdr-app**：全部 provider-menu 侧（安装器 + mod 包）。sheet-tabs 的 sidebar 耦合、gpui-base 依赖是上游的事。
- **不迁移老克隆的布局结构**：0.1.18 时代的克隆布局保持 tabs 形态照常工作；不主动把老布局改造成 sheet 形态（收益为零——`tabs` 在厂即无限期可用；风险为正——sheet-tabs 自带 sidebar 模块，塞进老结构的行为未核）。
- **不改 provider-menu 面板与 agent-menu 菜单本体**：两者不依赖 tab 栏形态（`run("tab.new")` 是 App API；cc-switch 读取走 sqlite3）。本轮只动 tab 栏分叉、安装器、文档。
- **不重摄 agent-menu 预览**（弹窗形态不变）；panel 预览随形态重摄（§9）。
- 显示层事实（设置页把出厂 main 显示为 "Herdr"，`frame/settings/main.js:18` LOOKS 表）只进文档说明，不做代码适配。

## 3. 分层

1. **分叉层（agent-menu 包）**：`provider-menu-tabs` = 出厂 `sheet-tabs` 的克隆，唯一差异 main.js:272 `openOverlay({mod:"new-menu"…})` → `"agent-menu"`（行号随上游漂移，以 `button("tab-new"` 锚点定位）；整文件夹拷贝含 `sidebar.js`（sheet-tabs 相对引入它）。现有 `my-tabs`（tabs 分叉）**原样保留、冻结**——它是 0.1.18 形态的兼容件，老克隆继续用它。
2. **安装器层（scripts/p1-install.sh）**：形态传感器（出厂 main.json 是否含 `sheet-tabs`）→ 分叉投放（新形态布局引用 `provider-menu-tabs`，老形态布局维持 `my-tabs`）→ create 路径双形态 locate/wrap → walk 双形态接线。
3. **文档层**：两包 RECIPE、双 README、DESIGN.md 新节 + ADR 15。
4. rig（scripts/rig）：双形态 fixtures + 分叉 diff pin。

## 4. 关键决策与理由

**D1 — 双形态支持：两分叉无条件随包安装，传感器只裁决 create 路径**。安装器把 `my-tabs`（tabs 分叉）与 `provider-menu-tabs`（sheet 分叉）都装入 `$MODS`——两者都是 `place: none` 惰性件，只有被布局显式引用才出现，同装零冲突。形态传感器读 `$CFG/layouts/main.json`（App 每次启动按出厂字节刷新的副本，Pass 56 体检同源）：含 `content.mod == "sheet-tabs"` = 新形态（create 走 sheet wrap）；否则 = 老形态（create 走现行 wrap）；读不到 = 老形态 + 诚实句。installed.json 的指纹只用于体检（Pass 56），不做形态判定（避免依赖指纹格式）。

**D2 — 新分叉 `provider-menu-tabs`，老分叉 `my-tabs` 冻结保留**（双 id 双形态，替代「单 id 换内容」方案）。理由：(a) 零迁移——老装机继续用 my-tabs，其布局引用永不悬空；新装机直接用 provider-menu-tabs；(b) sheet-tabs 自带 sidebar.js 与结构耦合（侧栏折叠/宽度状态存在自己的 store），把 sheet 分叉内容塞进老 id 下老结构里的行为未核且不可控；(c) 两个分叉各是一行 diff，维护成本接近零；(d) 上游若再改 tab 栏，重复此模式即可（分叉族：tabs→my-tabs，sheet-tabs→provider-menu-tabs）。**用户已裁（2026-12-07）**：采纳双 id 方案，新名 `provider-menu-tabs`（§11 odp-rename resolved）。

**D3 — create 路径双形态 wrap**。老形态：现行为不变（work_col 摘 tabs_node → tabs-row[tabs→fork, PILL] → shell 包裹）。新形态：work 列的 `tabs` 块（px 46）原位换成 row[id=tabs-row]{children:[fork 块（mod=provider-menu-tabs，size 继承 px 46→块内 weight 1), PILL]}，其后的 work-body 等兄弟不动；克隆文件的 cloned_from 照旧 {name:"main", version, base_fp}。**面板 dock 位置（已定，2026-12-07 spike）**：新出厂 main 自带 `panel` 列（files/changes 栈，在 `sheet` 行内、随 space 走）——我们的 provider-menu 面板 **dock 根级第三列**（create 即用，与个人布局 walk 的既有机制同款）。spike 结论：面板跨 space 常驻在 work 区外侧比塞进 space 级 sheet 行更合理；0.1.20 全链走查通过（克隆渲染、sheet 栏真实 tab 与 `+` 共存、`+` 开 agent-menu 弹窗、面板第三列稳定、status 零错误）。

**D4 — 升级路径如实**。0.1.18 装 → 机器升 0.1.20：克隆布局照常工作（`tabs` mod 在厂；sync_layouts 不碰非出厂名——`default-layout-upgrade.ts` 的断言全部围着 shipped main 转，个人布局不被升级机制触碰）；Pass 56 体检报出厂漂移。安装器重跑时**从不做形态转换**：分叉接线 walk 照常适用于所有个人布局（D5——这是接线机制本身，自 v0.1 起如此：手造布局里的 stock `tabs` 块被接上 `+`，出厂 sheet 块被接上 provider-menu-tabs），但任何布局的形态、结构、血统都不被改动。形态变更时打印两句——「your layouts keep working — the installer never converts a layout's shape」与「to adopt the new factory look, delete `<layout>.json` and re-run this script（从新出厂 main 重建）」。老布局采用新观感的唯一路径是**删掉重跑的 re-base 流**（既有文档语义），不存在 in-place 的 tabs 块→provider-menu-tabs 换装（sheet-tabs 自带 sidebar.js 与结构耦合，塞进老结构的行为未核——§2 明确不迁移）。

**D5 — walk 按块映射，与机器形态无关**。接线替换表按**块自身的 mod 名**查：`tabs → my-tabs`、`sheet-tabs → provider-menu-tabs`——同一布局里混见两代块也各自正确替换；pill 包装同样按块的形态包各自的块。两分叉无条件在装（D1），故任何布局在任何机器上引用都可解析。

**D6 — 兼容矩阵**。安装器在四象限下行为全部定义：{0.1.18, 0.1.20+} × {无克隆, 有老克隆, 有新克隆}。0.1.18 新装 = 老路径（tabs 分叉）；0.1.20+ 新装 = 新路径（provider-menu-tabs）；0.1.18 克隆 + 0.1.20 App = 不动（D4）；0.1.20 克隆 + 回退 0.1.18 App = provider-menu-tabs 无 sheet 基座（gpui-base 引入是否 0.1.18 可用未核）——回退场景 RECIPE 写明「回退请同时删除 provider-menu-tabs 块或整布局重建」，不做工程支持（回退 App 是异常路径）。

**D7 — 文档与预览**。RECIPE×2（my-tabs 句改写为「两代分叉」的如实描述 + provider-menu-tabs 条目）；README×2 安装段各加一句显示名说明（"the shipped main shows as \"Herdr\" in Settings — the internal name is still main"）；DESIGN.md 新 § 小节 + ADR 15；panel 预览按 0.1.20 形态重摄（Dark/2×/双文件，rig 复用 /tmp/rig2x.sh 配方）。agent-menu 预览不重摄。

## 5. 跨边界契约

- 分叉 diff 契约：`provider-menu-tabs/main.js` 与出厂 `sheet-tabs/main.js` 唯一差异 = tab-new 按钮回调里 `"new-menu"` → `"agent-menu"`（rig pin：两文件 diff 恰一行且命中该替换；锚点 `button("tab-new"`，不依行号）。`my-tabs` 是冻结件，按**锚点语义** pin：tab-new 行仅 overlay 目标不同（它的 3 行总 diff——两行出处头 + 一行替换——不要求收敛为一行）。
- 布局引用契约：老形态布局 `content.mod ∈ {tabs, my-tabs}`，新形态布局 `content.mod ∈ {sheet-tabs, provider-menu-tabs}`，**按块各自成立、不随机器形态变**；两分叉无条件在装（D1），安装器写入的引用永远指向本机存在的 mod 文件夹。老布局换用新观感只有 re-base 一条路（D4），故不存在「老布局文件引用 provider-menu-tabs」的混合态。
- 传感器契约：形态判定只读 `$CFG/layouts/main.json`（App 维护的出厂副本）；读不到 = 老形态路径 + 诚实提示（同 Pass 56 的降级）。
- mod.json 契约：provider-menu-tabs 的 mod.json = `{ "place": "none", "title": "Sheet tabs" }`（与出厂一致——观感一致原则，id 才是身份）。

## 6. 并行边界（files_touched）

- `agent-menu/mods/provider-menu-tabs/`（新增：sheet-tabs 克隆 + 一行 diff + mod.json）
- `scripts/p1-install.sh`（传感器、create 双形态、walk 双形态、双分叉投放）
- `scripts/rig/test.mjs`（+ 双形态组：传感器、两 diff pin、wrap/walk 双形态、克隆内容断言）
- `agent-menu/RECIPE.md`、`provider-menu/RECIPE.md`、`README.md`、`README.zh-CN.md`、`DESIGN.md`（新节 + ADR 15）
- `provider-menu/preview.png` + `preview@2x.png`（sheet 形态重摄）
- 不动：providers.js×2（twin 契约不变）、migrate.js、两个面板/菜单 mod 本体、keys.json 逻辑。

## 7. 失败模式与降级

- 出厂 main.json 读不到/不合法 → 老形态路径 + 安装器打印「cannot read the shipped main; assuming the pre-0.1.20 shape」诚实句（对齐 Pass 56 降级纪律）。
- 新形态 wrap 后克隆在 0.1.20 上渲染异常（sheet-tabs 对宿主结构的隐藏假设）→ T3 sandbox spike 先证；spike 失败则回退为「根级第三列 dock + 不 wrap」最小集成并如实记录（面板可用性优先于 `+` 接线）。
- 用户在 0.1.20 上删掉 provider-menu-tabs 文件夹 → 布局引用悬空 → App 自带 toast（window.rs:728）如实显示；RECIPE Watch out 写明删除后果。
- sheet-tabs 上游再变（行号漂移）→ diff pin 以 `button("tab-new"` 锚点断言而非行号；锚点失配 = rig 红，重对锚点。

## 8. 版本策略

v0.7.0。发布前 `herdr-app check` 双包 + rig 全绿 + sandbox 双形态走查；0.1.18 真机轮与 0.1.20 真机轮标记为用户轮（沿 ADR 13 先例）。CHANGELOG 条目：出厂布局改版适配（0.1.20 sheet 形态支持 + 新增 provider-menu-tabs 分叉；老安装不受影响）。

## 9. 验收观察表（surface completeness）

| 面 | 观察 |
| --- | --- |
| 安装器 × 0.1.20 新装 | 克隆生成（新形态 wrap），个人布局 sheet-tabs→provider-menu-tabs 接线，`+` 打开 agent-menu 弹窗 |
| 安装器 × 0.1.18 新装 | 行为与 v0.6 无差异（tabs 分叉、老 wrap） |
| 老克隆 × 0.1.20 | 布局照常渲染、`+` 照常开 agent-menu（tabs mod 在厂）；体检报出厂漂移 |
| provider-menu-tabs 分叉 | 与出厂 sheet-tabs 恰一行 diff（rig）；mod.json title 同出厂 |
| 悬空引用 | 删 provider-menu-tabs 后布局显示 App 自带缺 mod 提示，不崩 |
| 文档 | RECIPE 双包如实两代分叉；README 显示名句；DESIGN §+ADR 15 |
| 预览 | panel 预览为 0.1.20 形态、Dark、2× 双文件、假身份 fixtures |
| 面板 dock（新形态） | 根级第三列（spike 定案）：沙箱 0.1.20 全链走查通过——面板渲染、真实 tab 与 `+` 共存、`+` 开 agent-menu 弹窗 |

## 10. 工作包与完成判据（iteration 视图，dod_ref 由此表兑现）

| id | 包 | 内容 | DoD | 依赖 | 复杂度 |
| --- | --- | --- | --- | --- | --- |
| T1 | sheet 分叉 | `provider-menu-tabs` 克隆（整文件夹 + main.js 一行 diff + mod.json）；rig pin：provider-menu-tabs 对出厂 sheet-tabs 恰一行 diff；my-tabs（冻结）按锚点语义 pin（tab-new 行仅 overlay 目标不同） | rig 双 diff pin 绿；`herdr-app check` agent-menu 过 | — | S |
| T2 | 传感器 + create 双形态 | p1-install 形态判定（读出厂 main）；create 的 sheet wrap（work 列 tabs 块 → tabs-row[fork+pill]）；老路径不动 | rig：新形态 fixture 克隆生成且结构断言（tabs-row + provider-menu-tabs + pill 位置）；老形态 fixture 行为与 v0.6 等同 | T1 | M |
| T3 | walk 双形态 + dock spike | 接线替换表双形态；新形态面板 dock 位置 sandbox spike（根级列 vs sheet 行内），测得后回填 §4/D3 与 §9 | rig walk 双形态断言；sandbox 走查：0.1.20 新装全链（克隆/接线/dock/`+` 开弹窗），dock 位置定案落文档 | T2 | M |
| T4 | 升级路径如实化 | 重跑安装器在形态变更时的引导句（「never converts a layout's shape」+「re-base 指引」两句；接线 walk 照常——D5 是接线机制本身）；RECIPE Watch out（回退场景、删除后果、老克隆不动、re-base 是换新观感唯一路径） | rig：两 fixture 分立——克隆（my-tabs 引用）断言字节不变，手造 plain-tabs 布局断言按 D5 被接线（既有机制）且打印句如实；RECIPE 文字与实现对表 | T3 | S |
| T5 | 文档与预览 | RECIPE×2、README×2（含显示名句）、DESIGN.md § + ADR 15；panel 预览 0.1.20 形态重摄 | 文档与实现对表无漂移；预览双文件齐（Dark/2×/假身份） | T3 | S |
| T6 | 全量验证 | rig 全绿 + `herdr-app check` 双包显式查看 + sandbox 双形态走查（0.1.18 路径回归 + 0.1.20 全链）+ 真双机/真机轮标记待办（用户轮，沿 ADR 13） | 全绿；用户轮项明确标记 | T4, T5 | M |

## 11. 决策点（ODP）

| id | 问题 | 状态 |
| --- | --- | --- |
| odp-rename | **用户拍板点（本轮 checkpoint）**。分叉命名方案：**推荐 D2 双 id 方案**——新增 `provider-menu-tabs`（sheet 分叉），`my-tabs` 冻结保留（老装机零迁移）；备选：单 id 迁移方案（my-tabs 改名 + 安装器扫布局迁移，成本一个迁移工作包，收益命名族干净）。推荐案已采纳，用户定名 **`provider-menu-tabs`**（2026-12-07 checkpoint；复数——渲染整条 tab 栏且对齐出厂命名族 tabs / sheet-tabs）。备选（单 id 改名+迁移）未采纳 | resolved（2026-12-07 用户裁定） |
| odp-sheet-dock | 新形态下面板 dock 位置 | T3 sandbox spike（ADR #21 实验类，测得回填） |
| odp-old-shape-look | 老克隆布局在 0.1.20 的观感是否「陈旧但可用」的定位确认 | 已决随 D4：不动；换新观感唯一路径 = re-base 重跑（安装器只打印指引）。若未来要做主动升级老布局观感，另立轮（需先核 sheet-tabs 塞进老结构的行为——未核） |
| odp-gpui-base-backcompat | provider-menu-tabs 在 0.1.18 引擎上是否可加载（gpui-base 可用性） | deferred——0.1.20 克隆回退 0.1.18 是异常路径（D6 不支持，RECIPE 写明）；若真实需求出现再核 |

已决（记录于 §4）：双形态支持（D1）、双 id 分叉（D2，待 checkpoint 确认）、wrap 语义（D3）、升级路径（D4）、walk 表（D5）、兼容矩阵（D6）。

## 12. 权威链（authority-chain）

本文档 = 本特性唯一权威；工作包 dod_ref 全部指向本文 §10。仓库级约定（启动路径总体结构、安全姿态、ADR 编号）以 DESIGN.md 为权威；两者冲突时，仓库级以 DESIGN.md、特性级以本文档。对端事实（出厂结构、mod 清单、升级机制）以 herdr-app 仓库 master（a5b0c75）与 0.1.20 release（4db83ff）树为引用基准，实现时如上游再变以当期树为准并回读本文修订。**覆盖披露（外环 r1 novel-4）**：逐条核于 master 树；release 树核过的点是 mods 清单（4db83ff 的 defaults/mods 含 tabs 与 sheet-tabs 两代）与出厂 main.json 的 sheet 形态（mods = sheet-tabs/sheet-side）；两树在这些点上无分歧，其余细节以锚点 pin 免疫行号漂移。
