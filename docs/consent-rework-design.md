# 跨机同意收拢：第二批设计稿（draft，前置 U2 实测）

状态：draft——U2 已实测（2026-12-11：弹窗跨 space/跨 tab 存活，REVIEW Pass 90），按 4.1 走；实施定案见 docs/optimization-recommendations.md「建议 2 (b) 定案」（§2 改判为维持披露形态、§3/§5 已闭合、出口签名按七口补定），本稿锚点先于当前树，以定案为准。

## 1 出口签名（A1 的核心）

`launchArgv(machine, argv, dst?, app?, src?)` 保持纯参数构造不动（它是纯函数，测试面不碰）；跨机同意收进新的单一闸口：

```
// main.js
async function launchWithConsent(cx, provider, argv, dstMachine, app, srcMachine) {
  if (srcMachine === "" || dstMachine === "" || dstMachine === srcMachine) 
    return launchDirect(provider, argv, dstMachine, app);          // 本机：原路径
  const ok = await borrowConsent(cx, srcMachine, dstMachine, provider);  // 现有弹窗逻辑搬进来
  if (!ok) throw new ConsentDeclined();
  return launchDirect(provider, argv, dstMachine, app);
}
```

面板入口（main.js:322-327 现有的 src≠dst/borrowOk/handoffAvailable 检查）与 agent-menu 入口（agent-menu/main.js:84-102 直接调 launchArgv）都改走 `launchWithConsent`；检查从「点击前」挪到「argv 算出后」，重复点击时弹窗只出一次（borrowOk 已有记忆位，沿用）。

## 2 迁移尾步（B5）

`runCopy` 的最后一步 `launchArgv(dst, …)`（main.js:762 一带，第一批改为 resumeId 之后）改走同一闸口。迁移场景的同意弹窗文案与面板启动共用一个构造器，另加一句凭据披露（B5 的文案半句）：「目标机没有 /dev/shm 时，供应商凭据会随启动参数持久化在目标机 terminals.json」。moveDialog 的说明句同步补这半句。

## 3 旧 B3（同意信赖探测、建件失败静默回落）

借用确认的时点保持「探测通过后弹」，但建件（handoff）失败时不再静默回落：失败要冒泡为一条可见错误（复用 runCopy catch 的反馈区通路），写明「借用建件失败，未启动；凭据未离开来源机」。回落为内联参数的旧路径删除（删除失败路径而不是吞掉——仓库宪法红线）。

## 4 agent-menu 的承接（U2 分叉）

### 4.1 若 U2 成立（弹窗跨 space 存活）
agent-menu 入口直接调 `launchWithConsent`（经共享的 providers.js 双胞胎通道），同意弹窗浮在当前 space 上，用户确认后启动。改动最小。

### 4.2 若 U2 不成立（弹窗被 space 切换杀掉）
agent-menu 入口在 src≠dst 时**不弹窗、拒绝启动**，反馈区写明「跨机启动请在面板里完成（需要借用确认）」——把跨机启动收回面板单入口。代价：agent-menu 失去跨机直启能力（这正是它「随点随用」卖点的一部分）；若不可接受，退路是 agent-menu 自己内嵌一个极简确认（两个按钮的浮层，不依赖面板），实现成本中等。

## 5 旧 B9（身份来源机）

`findClaudeSession/findCodexSession` 的返回补 `srcMachine` 字段（调用处已持有，纯透传）；runCopy 暂存时记 `m.session.srcMachine`；恢复启动时身份库、MCP 携带集与目录指针的判断全部用它，不再用会话所在机推断。与 B1 的 resumeId 穿线同一片尾部，一次改完。

## 6 验证面

- rig：launchWithConsent 的本机直通、跨机拒绝（ConsentDeclined）、建件失败冒泡三条断言（垫片机上 src≠dst 的路径用假机器名走闸口逻辑，不真跨机）；
- 沙箱：U2 实测本身 + 修复后的 agent-menu 跨机启动走查（4.1 或 4.2 的落地形态）；
- 探针：moveDialog 文案含凭据披露半句的字符串断言。
