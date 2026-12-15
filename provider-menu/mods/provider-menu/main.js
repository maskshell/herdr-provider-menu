// herdr-provider-menu — Phase 0 (DESIGN.md §5.1): a docked picker proving
// read → merge → launch. Phase 1 moves this into the cloned new-menu as
// per-agent submenus; providers.js carries over unchanged.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, spaces, run, shared, setShared, window, checking, props, openOverlay, closeOverlay, knownAgents, layout, agents, panes, hc, exec } from "herdr";
import { panelRows, panelSource, poolStatus, launchArgv, launchPool, poolLaunchNote, localGatewayProbe, localGatewayDecision, sweepProvisionMemory, handoffAvailable, machinePlatform, poolProfiles, visiblePoolProfiles, isLocalGateway, guardedPools, sourceDetect, activeSource, forgetPool, provisionState, provisionChoice, provisionFresh, rememberProvision, autoProvision, poolProvisionArgv, crossSourceClass, validPoolProfile, BORROW_OK, readFailureKind, managerRefusalNote, EXTRA, RC, SRC, SOURCE, POOLS, MCP, MCPONLY, HOOKS, HARNESS, HARNESS_AGENTS, harnessAgent, cardNote, officialSessionRoot, carryPreview, mcpPreviewWords, launchAudit, auditNote } from "./providers.js";

/// A degraded synthesis still launches — this names WHY, so the panel note
/// reads as information, not as a failure (Pi review: probe-miss and
/// model-miss are different facts).
const degradedNote = (p, why) =>
  p.name + " launched on a neutral model preamble — " +
  (why === "probe" ? "codex could not be probed on that machine" : "no official catalog entry for it on that machine");

import { MOVE, EXCLUDE, findClaudeSession, findCodexSession, buildManifest, markerManifest, readMarker, writeMarker, targetGate, transferPlan, runTransfer, placeClaudeSession, placeCodexSession, resumeArgs, newId, targetPlatform, excludedPresent, defaultPrompt, verifyCopied, readGitBranch, countDrift, cleanupPacks, slugOf, planWantsPack } from "./migrate.js";

/// shared() key for the last good read of one harness (instant open, re-check).
const cacheKey = app => "provider-menu." + app;
/// shared() key for the OPEN harness section (single-open accordion: the
/// key names the one section whose providers show; persists).
const OPEN = "provider-menu.sections.open";
/// The last agents each machine reported — the same cache the agent-menu
/// clone keeps ("new-menu.agents"); the panel reads icons/tints from it.
const KNOWN = "new-menu.agents";

/// OSC 7501 app names → our harness keys (the focused-agent check).
const APP_OF = { "claude-code": "claude", codex: "codex" };

/// Run fn after this render settles (cx.spawn hands the body a fresh cx, so
/// nothing retains the render's own context beyond its callback).
const later = (cx, fn) => cx.spawn(async (cx) => { await cx.sleep(0); return fn(cx); });

// One copy at a time across EVERY instance of this mod in the process
// (a layout can dock the panel twice; each instance has its own this.xfer,
// so an instance-level guard alone let two owners run the same transfer —
// measured on the user's rig as two resumed agents).
let XFER = false;

/// The panel's own place in the shown layout: the block whose content.mod is
/// this mod and whose role is not "toggle" (the toggle is a separate block).
/// Returns [parent, node], or null when the layout doesn't mount the panel.
/// Discovery instead of a contracted node id, so the close button also works
/// for the app's auto-dock (a fresh random id) and for any hand-added block.
function findPanel(root) {
  const visit = (n, parent) => {
    if (n?.content?.mod === "provider-menu" && n.content.props?.role !== "toggle")
      return [parent, n];
    for (const child of n?.children ?? []) { const hit = visit(child, n); if (hit) return hit; }
    return null;
  };
  return visit(root, null);
}

/// What a close or a toggle aims at: the block itself, or the container that
/// holds nothing but the panel (a hand-added dock column, or the auto-dock
/// wrapper). Hiding only the block inside such a column would leave the
/// column's width on screen as an empty strip.
function panelTarget() {
  const found = findPanel(layout());
  if (!found) return null;
  const [parent, node] = found;
  return parent && (parent.children ?? []).length === 1 ? parent : node;
}

/// Whether the layout offers a visible way back to a hidden panel: either a
/// toggle block (props.role === "toggle", the tabs-era pill) or the sheet-era
/// bar fork (provider-menu-tabs), which draws its own Providers button —
/// the same panelButton as Files/Changes — right in the tab bar. The close
/// button is drawn only then: a hidden panel with no way back anywhere would
/// leave `herdr-app do layout.show` as the only door, so a layout with
/// neither keeps the panel permanently shown instead.
function hasToggle() {
  const visit = (n) => {
    if (n?.content?.mod === "provider-menu" && n.content.props?.role === "toggle") return true;
    if (n?.content?.mod === "provider-menu-tabs") return true;
    return (n?.children ?? []).some(visit);
  };
  return visit(layout());
}

export default class ProviderMenu extends View {
  init(_props, cx) {
    // Toggle mode (props.role === "toggle"): the tab-bar pill that shows or
    // hides the docked panel. It reads nothing and stays cheap; the panel's
    // own init below is skipped entirely.
    if (props()?.role === "toggle") { this.isToggle = true; return; }
    // Dialog mode: the panel opens itself as a small overlay to edit the
    // per-machine extra args (props.mode === "args", the prompt-mod pattern),
    // or to confirm a cross-machine launch (props.mode === "borrow").
    if (props()?.mode === "borrow") {
      const p = props() ?? {};
      this.dialog = true;
      this.bProvider = p.provider;
      this.bApp = p.app;
      this.bSrc = typeof p.src === "string" ? p.src : "";
      this.bDst = typeof p.dst === "string" ? p.dst : "";
      this.bCross = p.cross === true;
      this.handle = cx.focus_handle();
      this.handle.focus();
      // The carry-audit line (ADR 14 D8) on this overlay's own context.
      this.bAudit = { loading: true };
      cx.spawn(async cx => {
        try { this.bAudit = { note: auditNote(await launchAudit(p.provider, this.bDst, this.bSrc, this.bApp), this.bDst) }; }
        catch (e) { this.bAudit = { error: "carry audit unavailable: " + String(e?.message ?? e) }; }
        cx.notify();
      });
      return;
    }
    if (props()?.mode === "windows") {
      this.dialog = true;
      this.wName = typeof (props() ?? {}).machine === "string" ? props().machine : "";
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }
    if (props()?.mode === "connect") {
      this.dialog = true;
      this.cInput = {
        id: InputState.new({ value: "" }),
        name: InputState.new({ value: "" }),
        endpoint: InputState.new({ value: "" }),
        adminKey: InputState.new({ value: "" }),
        launchKey: InputState.new({ value: "" }),
      };
      // security round F9: the two key fields draw masked (screen-share/recording)
      this.cInput.adminKey.set_masked(true);
      this.cInput.launchKey.set_masked(true);
      this.cNote = "";
      // F-η: the replace consent arm — the id the dialog is armed to replace
      // (set by the first save over an existing profile; keyed on the id
      // only, a changed id re-arms). Dies with this dialog instance.
      this.cReplaceId = null;
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.cInput.id.focus();
      cx.timer.after(600, () => this.cInput.id.focus());
      // The local-gateway probe (C2): one fire per dialog open — is anything
      // answering on this machine's default gateway address? Fire-and-store:
      // the dialog is interactive immediately, the hint appears when the
      // answer lands (the notify below); any failure stores false — no hint,
      // never an error surface (C3).
      this.cLocalGateway = false;
      cx.spawn(async cx2 => {
        try { this.cLocalGateway = await localGatewayProbe(); }
        catch { this.cLocalGateway = false; }
        cx2.notify();
      });
      return;
    }
    if (props()?.mode === "provision") {
      const p = props() ?? {};
      this.dialog = true;
      this.pvProvider = p.provider;
      this.pvApp = p.app;
      this.pvMachine = typeof p.machine === "string" ? p.machine : "";
      this.pvAction = p.action === "join" ? "join" : "install";
      this.pvNote = "";
      this.pvBusy = false;
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }
    if (props()?.mode === "args") {
      const p = props() ?? {};
      this.dialog = true;
      this.machine = typeof p.machine === "string" ? p.machine : "";
      this.input = InputState.new({ value: String((shared(EXTRA) ?? {})[this.machine] ?? "") });
      this.input.on("change", (_e, cx2) => cx2.notify());
      this.input.on("submit", () => this.saveArgs());
      this.input.focus();
      cx.timer.after(600, () => this.input.focus());
      this.handle = cx.focus_handle();
      return;
    }
    if (props()?.mode === "mcp") {
      this.dialog = true;
      this.handle = cx.focus_handle();
      this.handle.focus();
      // The live carry preview (ADR 14 D8) runs on THIS overlay's own
      // context — overlay instances share nothing with the panel instance,
      // so the panel cannot fill this state for it (sandbox-pass lesson).
      // The per-harness source comes from shared(SRC), which the panel writes.
      this.preview = { loading: true };
      cx.spawn(async cx => {
        try {
          const dst = spaces().find(s => s.active)?.machine ?? "";
          const out = {};
          let same = true;
          for (const app of Object.keys(HARNESS)) {
            const src = (shared(SRC) ?? {})[app] ?? dst;
            const r = await carryPreview(src, dst, app);
            if (r) { out[app] = r; same = false; }
          }
          this.preview = { ...out, sameMachine: same, loading: false };
        } catch (e) { this.preview = { error: String(e?.message ?? e), loading: false }; }
        cx.notify();
      });
      return;
    }
    // The move confirmation (T12): the staged session + target + provider
    // arrive as props (plain JSON); the dialog runs the transfer itself and
    // stays open while it runs — its context dies with closeOverlay, so
    // nothing may await after it (the Pass-42 lesson, applied from the
    // other side: keep the dialog alive until the last await is done).
    if (props()?.mode === "move") {
      const p = props() ?? {};
      this.dialog = true;
      this.mProvider = p.provider;
      this.mApp = p.app;
      this.mMove = p.move;
      this.mStat = "";
      this.mErr = false;
      this.mBusy = false;
      // security round F1: the copy dialog carries its own credential-channel
      // disclosure (the borrow gate does not run on this path)
      this.mChannel = { loading: true };
      cx.spawn(async cx2 => {
        const tm = p.move?.target?.machine ?? "";
        try { this.mChannel = { ok: await handoffAvailable(tm === "" ? null : tm) }; }
        catch { this.mChannel = { ok: false }; }
        cx2.notify();
      });
      // The default comes from launch()'s probes (props.prompt): the new
      // root, the platform, the regenerables left behind — context the
      // resumed agent can act on, never the herdr machine name.
      this.mInput = InputState.new({ value: p.prompt ?? "continue — now at " + (p.move?.target?.dir ?? "") });
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }
    // The post-move modal (T12 ④): a fork decision the person must make —
    // the source agent keeps running with the whole conversation in
    // memory; continuing it there diverges from the moved copy. No Esc
    // chip and no escape close: one of the two buttons ends it.
    if (props()?.mode === "moved") {
      const p = props() ?? {};
      this.dialog = true;
      this.dAddress = typeof p.address === "string" ? p.address : "";
      this.dName = typeof p.name === "string" ? p.name : "";
      this.dProvider = typeof p.provider === "string" ? p.provider : "";
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }
    // One stacked section per harness: cached rows render at once, the reads
    // re-check below. A new harness in HARNESS appears here by itself.
    this.sections = Object.fromEntries(Object.keys(HARNESS).map(app => [app, shared(cacheKey(app)) ?? []]));
    // Single-open accordion (2026-12-10 ruling): exactly one harness
    // section shows its providers at any time. The stored key wins; the
    // first HARNESS key opens initially — and whenever a stored key stops
    // naming a harness (sections appear and disappear with HARNESS).
    const stored = shared(OPEN);
    this.open = Object.keys(HARNESS).includes(stored) ? stored : Object.keys(HARNESS)[0];
    this.src = shared(SRC) ?? {};
    // section icons paint at once from the current machine's cached check
    // (the real ask rides refresh, asked of the launch target machine)
    this.agents = shared(KNOWN)?.[spaces().find(sp => sp.active)?.machine ?? ""] ?? [];
    this.note = "";
    this.channelNote = "";
    this.launchNote = "";
    this.notice = "";
    // An in-flight session move (T12): staged in shared() so it survives
    // panel restarts — the flow spans space switches and minutes.
    this.move = shared(MOVE) ?? null;
    this.movePrompt = null;
    this.wasHidden = null; // tri-state: null until the first render says shown/hidden
    // The docked panel owns the transfer (T12): dialog surfaces (mode) and
    // toggle blocks (role) must never race it. A busy flag that survives a
    // restart is a run the restart killed — convert it to a note instead of
    // letting the watcher auto-restart the copy unannounced.
    this.owner = !(_props?.mode || _props?.role);
    this.xfer = false;
    this.cancel = false;
    this.xstat = "";
    if (this.owner && this.move?.busy) {
      this.move = { ...this.move, busy: false, note: "Copy interrupted by a restart — start it again from a provider." };
      setShared(MOVE, this.move);
    }
    // check runs init for real but exec would warn: read-only, still skip it.
    if (!checking()) {
      this.autoRefreshing = true;
      this.refresh(cx);
    }
    // A tab switch does not re-render a docked mod by itself, and the move
    // card's "current tab" section must follow the person's tabs live:
    // watch the shown tab of the active space and ping while a move is
    // staged and still waiting for its target (T12).
    cx.spawn(async cx => {
      let last = undefined;
      for (;;) {
        await cx.sleep(300);
        const space = spaces().find(s => s.active);
        const tab = space ? (space.tabs.find(t => t.active)?.id ?? null) : null;
        if (tab !== last) {
          last = tab;
          if (this.move && !this.move.target) cx.notify();
        }
        // Transfer ownership (T12): the dialog's Copy hands off by flipping
        // busy; the owning panel starts the run within one tick. Esc cannot
        // reach it — a docked view has no overlay to close.
        if (this.owner && this.move?.busy && !this.xfer) this.runCopy(cx);
      }
    });
  }

  saveArgs() {
    const all = shared(EXTRA) ?? {};
    all[this.machine] = this.input.value();
    setShared(EXTRA, all);
    closeOverlay(props().overlay);
  }

  refresh(cx) {
    cx.spawn(async cx => {
      const machine = spaces().find(s => s.active)?.machine ?? null;
      this.refreshedMachine = machine ?? "";
      try {
        this.avail = await sourceDetect(machine);
        this.source = activeSource(machine, this.avail);
        // Visibility scoping (local-gateway-binding C3): this read resolves
        // through the machine's VISIBLE set — the local alias re-points the
        // pool resolution below at visiblePoolProfiles(machine) — and the
        // resolved id feeds BOTH the rows reads and the status fetch, so
        // chip highlight, status row and list sections agree (csr N1).
        // this.pool keeps its three writers; the resolution is local.
        const poolProfiles = () => visiblePoolProfiles(machine);
        // The gate names the empty view's two stories — nothing recorded
        // anywhere, or nothing visible on this machine — and under the alias
        // above the count resolves through the visible set (B4.5: a machine
        // with only a hidden local gateway gets the empty state, never a
        // read attempt that would throw the no-profile sentence). S-2: the
        // gate's two disjuncts were literally identical under the alias —
        // one count survives.
        const noPools = this.source === "magpie" && Object.keys(poolProfiles()).length === 0; // the alias here is visiblePoolProfiles(machine)
        // Membership resolution (local-gateway-binding C-1): this.pool only
        // survives when the VISIBLE set contains it — a stale id naming a
        // hidden profile falls to the first visible one, so the status fetch
        // never probes a pool this machine cannot see (PRD S2/S6).
        const pool = (Object.keys(poolProfiles()).includes(this.pool) ? this.pool : Object.keys(poolProfiles())[0]) ?? null;
        const reads = noPools ? Object.keys(HARNESS).map(app => [app, []])
          : await Promise.all(Object.keys(HARNESS).map(async app => {
            const rows = await panelRows(machine, app, pool);
            setShared(cacheKey(app), rows);
            return [app, rows];
          }));
        this.sections = Object.fromEntries(reads);
        this.src = Object.fromEntries(Object.keys(HARNESS).map(app => [app, machine ?? ""]));
        setShared(SRC, this.src);
        this.poolStatusRow = this.source === "magpie" && pool ? await poolStatus(machine, pool) : null;
        // ADR 19/20: no /dev/shm on macOS — every secret (reads, launches,
        // join) travels via a transient per-user 0600 file instead of the
        // RAM channel; say so instead of silently differing.
        this.channelNote = !(await handoffAvailable(machine))
          ? "this machine has no RAM channel — credentials and gateway keys travel via a transient per-user file, removed when used" : "";
        this.note = "";
      } catch (e) {
        this.note = String(e?.message ?? e);
      } finally {
        this.autoRefreshing = false;
      }
      // The availability signal follows the LAUNCH TARGET (the active
      // space's machine), not this panel's host: a "not installed" header
      // dimmed by the host's own check while the pool list expands either
      // way was the contradiction — the header must say what a click would
      // find where the click lands (agent-menu asks per machine the same
      // way). Cached per machine so section icons paint before the check.
      // Its own spawn, off the reads' critical path: a slow target's 30s
      // check bound must not delay the lists' paint, and failures are not
      // cached app-side — the next refresh re-asks.
      cx.spawn(async cx => {
        try {
          this.agents = await knownAgents({ on: machine });
          setShared(KNOWN, { ...shared(KNOWN), [machine ?? ""]: this.agents });
        } catch { /* section headers fall back to text-only */ }
        cx.notify();
      });
      cx.notify();
    });
  }

  /// The refresh button's label = the machine the shown lists came from
  /// (space.machine is the hc machine name; "" is this computer) — the
  /// cross-machine borrow pattern (REVIEW Pass 33) makes the source visible.
  srcLabel() {
    // the magpie list is the gateway's own — reads exec on the panel host
    // (security round F2), so no machine name belongs on the chip there
    if (this.source === "magpie") return "gateway";
    const src = this.src[Object.keys(HARNESS)[0]];
    if (src === undefined) return "refresh";
    const name = src === "" ? "this machine" : src;
    return name.length > 12 ? name.slice(0, 11) + "…" : name;
  }

  /// A cross-machine launch (the shown list came from another machine than
  /// the active space — REVIEW Pass 33) asks on the first launch per
  /// source>target pair when the target has no RAM channel: there the
  /// credential travels via a transient per-user file that touches the
  /// target's disk until its terminal reads it (RAM machines land nothing,
  /// so they never ask — Pass 36/37; ADR 20 removed the old inline-argv
  /// fallback that used to make this dialog about the command line).
  launch(p, cx, app) {
    // T12: an armed move reroutes the provider click — same harness, other
    // machine, and the confirm dialog runs the transfer. While a transfer
    // runs, the card owns the click: one copy at a time.
    if (this.move?.busy) {
      this.launchNote = "Copy: a transfer is running — cancel it or let it finish first.";
      cx.notify(); return;
    }
    // Pool cards (magpie round): their own path — the provision gate, no
    // move flow (a pool card stages nothing), no borrow (the launch key
    // comes from the panel's own profile, not another machine's database).
    if (p.kind === "pool-provider" || p.kind === "pool-group") {
      this.launchPoolCard(p, cx, app);
      return;
    }
    if (this.move?.armed && this.move?.target?.gate?.ok) {
      const dst = spaces().find(s => s.active)?.machine ?? "";
      // The staged card is a cc-switch identity; a pool card is a different
      // one that only shares a name. Refuse before the move flow reads the
      // (absent) settings (D7's staged guard).
      if (p.kind === "pool-provider" || p.kind === "pool-group") {
        this.launchNote = "Copy: the staged session belongs to a cc-switch card — this gateway card is a different identity. Cancel the copy or switch the view back first.";
        cx.notify(); return;
      }
      if (app !== this.move.app) {
        this.launchNote = "Copy: the staged session is " + HARNESS[this.move.app].title + " — pick a " + HARNESS[this.move.app].title + " provider.";
        cx.notify(); return;
      }
      if (dst === this.move.src) {
        this.launchNote = "Copy: still on the source machine — switch spaces first.";
        cx.notify(); return;
      }
      cx.spawn(async cx => {
        const m = this.move;
        try {
          // The copy's two ends come from the staged state, not from the
          // space the panel happens to sit in now (arming survives a space
          // switch); "" is this machine and exec wants null for it.
          const src = m.src === "" ? null : m.src;
          const dstT = m.target.machine === "" ? null : m.target.machine;
          const [platform, excluded, srcBranch, dstBranch, drift] = await Promise.all([
            targetPlatform(dstT), excludedPresent(src, m.root),
            readGitBranch(src, m.root), readGitBranch(dstT, m.target.dir),
            countDrift(dstT, m.target.dir, m.target.gate?.marker),
            // A previous run canceled mid-transfer leaves pack artifacts at
            // deterministic paths on both machines — this is the first
            // re-entry point, so sweep them before the dialog even opens.
            cleanupPacks(src, dstT, slugOf(m.root)),
          ]);
          openOverlay({ mod: "provider-menu", kind: "dialog", width: 560, height: 340,
            props: { mode: "move", provider: p, app, move: { ...m, address: m.address ?? "" },
              prompt: defaultPrompt(m.target.dir, platform, excluded),
              drift, srcBranch, dstBranch } });
        } catch (e) {
          // A dead probe must not kill the click silently — the dialog's go()
          // re-runs the gate authoritatively, these only dress it up.
          this.launchNote = "Copy: could not prepare the dialog (" + String(e?.message ?? e) + ") — try again.";
        }
        cx.notify();
      });
      return;
    }
    const src = this.src[app] ?? null;
    const dst = spaces().find(s => s.active)?.machine ?? "";
    cx.spawn(async cx => {
      // T3 gate first: a Windows target cannot take provider launches at all.
      if (await machinePlatform(dst === "" ? null : dst) === "windows") {
        openOverlay({ mod: "provider-menu", kind: "dialog", width: 520, height: 250, props: { mode: "windows", machine: dst } });
        cx.notify();
        return;
      }
      if (src !== null && src !== dst && crossSourceClass(p, app) !== "official"
        && !((shared(BORROW_OK) ?? {})[src + ">" + dst])
        && !(await handoffAvailable(dst === "" ? null : dst))) {
        // Cross-source carry (D7): onto a machine whose manager is the pool,
        // a manager-anchored payload refuses (it would hit the wrong
        // gateway); a vendor payload goes through with the advisory line.
        // Official legs never reach the ask — they carry nothing; doLaunch
        // names the target's own login instead.
        let cross = false;
        try { cross = await panelSource(dst === "" ? null : dst) === "magpie"; } catch { cross = false; }
        if (cross && crossSourceClass(p, app) === "manager") {
          this.launchNote = managerRefusalNote(src);
          cx.notify();
          return;
        }
        openOverlay({ mod: "provider-menu", kind: "dialog", width: 560, height: 330, props: { mode: "borrow", provider: p, app, src, dst, cross } });
        cx.notify();
        return;
      }
      this.doLaunch(p, cx, app);
    });
  }

  doLaunch(p, cx, app) {
    this.launchNote = "";
    this.notice = "";
    cx.spawn(async cx => {
      const space = spaces().find(s => s.active);
      try {
        // src = the machine the shown cards came from: the MCP set (when the
        // per-machine switch carries it) must come from the same database.
        const src = this.src[app] ?? space?.machine ?? "";
        const dst = space?.machine ?? "";
        // Cross-source carry on the handoff path too (D7): no dialog shows
        // here, so the refusal and the advisory land in the panel's lines.
        // Official legs carry nothing on ANY cross launch (audit §4's
        // mis-carried advisory) — the notice names the target's own login
        // instead, and the gateway probe is not theirs to pay for.
        let crossNote = "";
        if (src !== null && src !== dst) {
          const klass = crossSourceClass(p, app);
          if (klass === "official")
            crossNote = "nothing carries — this session runs on " + (dst === "" ? "this machine's" : dst + "'s") + " own login";
          else {
            let cross = false;
            try { cross = await panelSource(dst === "" ? null : dst) === "magpie"; } catch { cross = false; }
            if (cross) {
              if (klass === "manager") {
                this.launchNote = managerRefusalNote(src);
                cx.notify();
                return;
              }
              if (klass === "vendor")
                crossNote = "the carried vendor identity pins this session on " + (dst === "" ? "this machine" : dst)
                  + " — the gateway's routing and usage do not apply";
            }
          }
        }
        const info = {};
        const argv = await launchArgv(p, [], space?.machine ?? null, app, src, info);
        run("tab.new", { name: (harnessAgent(app, this.agents)?.name ?? HARNESS[app].title) + " (" + p.name + ")", space: space?.id, argv });
        const notes = [info.degraded ? degradedNote(p, info.degraded) : "", auditNote(info.audit, space?.machine ?? ""), crossNote].filter(Boolean).join(" — ");
        if (notes)
          this.notice = notes;
      } catch (e) {
        this.launchNote = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  /// A pool card's click (D4/D5): a connected machine launches at once; a
  /// machine missing the client (or serving another gateway) gets the
  /// provision dialog — unless the master switch AND the memory both
  /// settled this pair. A dead pool endpoint blocks with the copy, never a
  /// silent click.
  launchPoolCard(p, cx, app) {
    this.launchNote = "";
    const dst = spaces().find(s => s.active)?.machine ?? "";
    cx.spawn(async cx => {
      try {
        // security round F11: the provision path composes bash/sh scripts —
        // a Windows target gets the same honest gate as launches
        if (await machinePlatform(dst === "" ? null : dst) === "windows") {
          openOverlay({ mod: "provider-menu", kind: "dialog", width: 520, height: 250, props: { mode: "windows", machine: dst } });
          cx.notify();
          return;
        }
        const state = await provisionState(dst === "" ? null : dst, p.pool_prefix);
        if (state.action === "none") return this.doPoolLaunch(p, cx, app);
        if (state.action === "blocked") { this.launchNote = state.detail; cx.notify(); return; }
        // a remembered "direct" skips the dialog only while it is still true
        // of the machine as probed now (建议 5): the record binds to the
        // client presence it was made under, a flip re-asks
        const mem = provisionChoice(dst, p.pool_prefix);
        if (autoProvision(dst) && mem?.choice === "direct" && provisionFresh(mem, state.action))
          return this.doPoolLaunch(p, cx, app);
        openOverlay({ mod: "provider-menu", kind: "dialog", width: 560, height: 330,
          props: { mode: "provision", provider: p, app, machine: dst, action: state.action } });
      } catch (e) {
        this.launchNote = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  doPoolLaunch(p, cx, app) {
    this.launchNote = "";
    cx.spawn(async cx => {
      const space = spaces().find(s => s.active);
      try {
        const info = {};
        const argv = await launchPool(p, [], space?.machine ?? null, app, info);
        run("tab.new", { name: (harnessAgent(app, this.agents)?.name ?? HARNESS[app].title) + " (" + p.name + ")", space: space?.id, argv });
        const w = info.pool ?? {};
        // The notice body composes ONCE in providers.js (poolLaunchNote, F-α):
        // the leg sentence names the launch MACHINE's own gateway, the pinned
        // model rides as " on <model>", and the loginBacked suffix — " — this
        // model serves the gateway host's own login: its quota is consumed on the gateway host"
        // — appends for a host-login-backed row. This site renders the
        // composed line and nothing else.
        const poolNote = poolLaunchNote(p, w, info, space?.machine ?? "");
        // the pool exit's audit rides the same notice line (the (b) ruling's
        // surface): auditNote names only what will not resolve, so a pool
        // launch (no path slots) adds nothing — the line exists for honesty
        const an = auditNote(info.audit, space?.machine ?? "");
        this.notice = an ? poolNote + " — " + an : poolNote;
      } catch (e) {
        this.launchNote = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  /// One honest hint per failure mode; never a silently empty list (DESIGN.md §4.5).
  hint() {
    const kind = readFailureKind(this.note);
    if (kind === "sqlite3")
      return "sqlite3 is missing — macOS has it built in; Linux: sudo apt install sqlite3; Windows: winget install SQLite.SQLite. Then ↻";
    if (kind === "nodb")
      return "cc-switch's database was not found (~/.cc-switch/cc-switch.db). Add a provider in cc-switch first, then ↻";
    return "Could not read providers: " + this.note;
  }

  /// One provider card. pl(24) aligns the card's text with its section
  /// TITLE above it: section headers are px(6) + 12px icon + gap(6).
  row(p, i, app) {
    const t = theme();
    // A card herdr cannot rebuild per-launch (claude: official OAuth, routed
    // contract; codex: official, router-only, keyless — see providers.js
    // classify): cc-switch switches it, we don't; the note says why.
    if (p.launchable === false) {
      return h_flex().id("provider-" + app + "-" + i).h(30).pl(24).pr(9).gap(8).items_center().rounded(6)
        .text_color(t.dim)
        .on_click((_e, cx) => {
          this.launchNote = cardNote(p, app);
          cx.notify();
        })
        .child(div().flex_1().child(p.name))
        // §7.5: the machine's presence-level login fact rides official rows
        // — ahead of the source tag, absent on non-official rows
        .when(p.loginFact, el => el.child(div().text_size(10).text_color(t.dim).child(p.loginFact.label)))
        .child(div().text_size(10).text_color(t.dim).child("cc-switch"));
    }
    // Inert while a transfer runs (the launch guard answers the click
    // with a sentence): dimmed, no hover — one copy at a time. A foreign
    // family-fit row (F-β) wears the same dim affordance — display only,
    // still launchable: the gateway translates for its own login-backed
    // cards, the tag names whose login backs it.
    const lock = !!this.move?.busy;
    const foreign = p.fit === "other";
    return h_flex().id("provider-" + app + "-" + i).h(30).pl(24).pr(9).gap(8).items_center().rounded(6)
      .text_color(lock || foreign ? t.dim : t.foreground)
      .when(!lock && !foreign, el => el.hover(s => s.bg(t.selected)))
      .on_click((_e, cx) => this.launch(p, cx, app))
      .child(div().flex_1().child(p.name))
      // §7.5: the machine's presence-level login fact rides official rows —
      // ahead of the current tag, absent on non-official rows
      .when(p.loginFact, el => el.child(div().text_size(10).text_color(t.dim).child(p.loginFact.label)))
      .when(p.current, el => el.child(div().text_size(10).text_color(t.dim).child("current")))
      // the management answer's account field names the host-quota leg on the
      // card face too — the same fact the launch notice renders (a row the
      // gateway serves through its own login shows the tag); a foreign-fit
      // row names the agent behind it, and an account riding WSL says so
      .when(p.kind === "pool-provider" && p.payload?.account, el => el.child(div().text_size(10).text_color(t.dim)
        .child(p.fit === "other" && p.payload?.account?.agent
          ? "login·" + p.payload.account.agent + (p.payload?.account?.WSL ? "·wsl" : "")
          : "login" + (p.payload?.account?.WSL ? "·wsl" : ""))));
  }

  /// One harness section: a clickable header (icon + title, count and a ▾/▸
  /// on the right — same arrow semantics as the agent-menu submenus — and
  /// "not installed" when knownAgents says so). The sections are a
  /// single-open accordion (2026-12-10 ruling): clicking a closed header
  /// opens it and closes the others — the open one never closes, so
  /// exactly one section is open at any time and the duplicate row lists
  /// (the pool's list is harness-independent, D3) never stack on screen.
  /// The open key persists via OPEN; cards indent under the title. The
  /// chevron stays on the right so the title's x-position (and the cards'
  /// pl(24) alignment with it) never moves.
  section(app) {
    const t = theme();
    const rows = this.sections[app] ?? [];
    const folded = app !== this.open;
    const raw = this.agents.find(x => x.key === app);
    const a = harnessAgent(app, this.agents);
    const title = a?.name ?? HARNESS[app].title;
    const icon = raw?.tint ? svg(raw.icon).size(12).text_color(t.dim) : raw ? image(raw.icon).size(12) : null;
    return v_flex().id("section-" + app).pt(4)
      .child(h_flex().id("section-" + app + "-head").h(20).px(6).gap(6).items_center()
        .rounded(6).cursor_pointer().hover(s => s.bg(t.raised))
        .on_click((_e, cx) => {
          if (app === this.open) return; // the open section never closes — the invariant holds by construction
          this.open = app; setShared(OPEN, app); cx.notify();
        })
        .when(icon, el => el.child(icon))
        .child(div().font_semibold().text_color(a && a.installed === false ? t.dim : t.foreground).child(title))
        .when(a && a.installed === false, el => el.child(div().text_size(10).text_color(t.dim).child("not installed")))
        .child(div().flex_1())
        .child(div().text_size(10).text_color(t.dim).child(rows.length ? String(rows.length) : ""))
        .child(div().text_size(10).text_color(t.dim).child(folded ? "▸" : "▾")))
      .when(!folded, el => el.children(rows.length === 0
        ? [div().id("empty-" + app).pl(24).py(5).text_size(11).text_color(t.dim)
          .child("No " + (a?.name ?? HARNESS[app].title) + " providers yet — add some in cc-switch.")]
        : rows.map((p, i) => this.row(p, i, app))));
  }

  /// The person's recorded extra args for this machine — always visible in
  /// the panel, one click to edit. The mod itself never adds flags (§4.1);
  /// this row is the one honest place a flag can enter a launch. The Edit
  /// chip carries the affordance: no native Button exists in the mod SDK —
  /// shipped mods hand-roll controls from flex + border + hover (platform
  /// idiom, e.g. tabs' panelButton); this follows it.
  argsRow() {
    const t = theme();
    const machine = spaces().find(s => s.active)?.machine ?? "";
    const cur = String((shared(EXTRA) ?? {})[machine] ?? "");
    return h_flex().id("args").h(26).px(6).mt(2).gap(8).items_center().rounded(6)
      .hover(s => s.bg(t.raised)).cursor_pointer()
      .on_click(() => openOverlay({ mod: "provider-menu", kind: "dialog", width: 520, height: 236, props: { mode: "args", machine } }))
      .child(div().text_size(10.5).text_color(t.dim).child("args"))
      .child(div().flex_1().text_size(10.5).text_color(t.dim)
        .child(cur ? (cur.length > 34 ? cur.slice(0, 33) + "…" : cur) : "none"))
      .child(h_flex().id("args-edit").h(18).px(7).gap(3).items_center().rounded(6)
        .border_1().border_color(t.input).bg(t.raised)
        .child(div().text_size(10).child("Edit"))
        .child(div().text_size(10).child("›")));
  }

  /// Opt-in per-machine "resolve the CLI through the shell profile" mode:
  /// the launch becomes a bash -[l]ic command string, so aliases AND
  /// functions apply (word vectors carry functions only — aliases expand
  /// just while the shell parses a string). In rc mode the profile is the
  /// trust boundary: it runs before the CLI and may export over what
  /// env -u cleaned. Off by default; DESIGN.md §4.1. The switch pill is the
  /// affordance (no native Switch in the SDK — same hand-rolled idiom):
  /// accent track with the knob right when on, bordered track left when off.
  rcRow() {
    const t = theme();
    const machine = spaces().find(s => s.active)?.machine ?? "";
    const on = Boolean((shared(RC) ?? {})[machine]);
    return h_flex().id("rc").h(26).px(6).gap(8).items_center().rounded(6)
      .hover(s => s.bg(t.raised)).cursor_pointer()
      .on_click((_e, cx) => { const all = shared(RC) ?? {}; all[machine] = !all[machine]; setShared(RC, all); cx.notify(); })
      .child(div().text_size(10.5).text_color(on ? t.foreground : t.dim).child("rc profile"))
      .child(div().flex_1())
      .child(h_flex().id("rc-track").w(26).h(15).rounded(7).items_center().px(1)
        .when(on, el => el.bg(t.accent).justify_end())
        .when(!on, el => el.border_1().border_color(t.input))
        .child(div().w(11).h(11).rounded(5)
          .when(on, el => el.bg(t.surface))
          .when(!on, el => el.bg(t.dim))));
  }

  /// The 26×15 carry switch pill shared by the mcp and hooks controls: off =
  /// bordered track with the knob left, on = accent track, knob right. The
  /// click handler flips one key of one shared() map (per-TARGET machine).
  carryTrack(id, on, flip) {
    const t = theme();
    return h_flex().id(id).w(26).h(15).rounded(7).items_center().px(1).cursor_pointer()
      .when(on, el => el.bg(t.accent).justify_end())
      .when(!on, el => el.border_1().border_color(t.input))
      .on_click((_e, cx) => flip(cx))
      .child(div().w(11).h(11).rounded(5)
        .when(on, el => el.bg(t.surface))
        .when(!on, el => el.bg(t.dim)));
  }

  /// The mcp carry row: the pill toggles the MCP carry, "only mine" narrows
  /// to the strict form. Same-machine launches never carry. "?" opens the
  /// long-form Carry-over help (no tooltips in the SDK; the dialog is the
  /// established surface) — it also names the hooks switch, which has its
  /// own row below (same geometry as this row and the rc profile row).
  mcpRow() {
    const t = theme();
    const machine = spaces().find(s => s.active)?.machine ?? "";
    const on = Boolean((shared(MCP) ?? {})[machine]);
    const only = Boolean((shared(MCPONLY) ?? {})[machine]);
    return h_flex().id("mcp").h(26).px(6).gap(8).items_center().rounded(6)
      .hover(s => s.bg(t.raised))
      .child(div().text_size(10.5).text_color(on ? t.foreground : t.dim).child("mcp"))
      .when(on, el => el.child(h_flex().id("mcp-only").h(20).px(3).gap(5).items_center().rounded(6)
        .cursor_pointer().hover(s => s.bg(t.selected))
        .on_click((_e, cx) => { const all = shared(MCPONLY) ?? {}; all[machine] = !all[machine]; setShared(MCPONLY, all); cx.notify(); })
        .child(h_flex().id("mcp-only-box").size(13).flex_none().rounded(3).items_center().justify_center()
          .when(only, s => s.bg(t.accent))
          .when(!only, s => s.border_1().border_color(t.input))
          .when(only, s => s.child(div().text_size(9.5).text_color(t.surface).child("✓"))))
        .child(div().text_size(10.5).text_color(only ? t.foreground : t.dim).child("only mine"))))
      .child(div().flex_1())
      .child(h_flex().id("mcp-help").h(18).px(6).items_center().rounded(6).cursor_pointer()
        .hover(s => s.bg(t.selected))
        .on_click(() => openOverlay({ mod: "provider-menu", kind: "dialog", width: 520, height: 440, props: { mode: "mcp" } }))
        .child(div().text_size(10).text_color(t.dim).child("?")))
      .child(this.carryTrack("mcp-track", on, cx => { const all = shared(MCP) ?? {}; all[machine] = !all[machine]; setShared(MCP, all); cx.notify(); }));
  }

  /// The hooks carry row: whether the card's own hooks ride a cross-machine
  /// launch (default OFF — the card's hooks point at the source machine's
  /// files). Same-machine launches never strip. Same geometry as the rc
  /// profile row: label, spacer, switch at the far right, the whole row the
  /// hit target. The mcp row's "?" above opens the Carry-over help naming
  /// this switch.
  hooksRow() {
    const t = theme();
    const machine = spaces().find(s => s.active)?.machine ?? "";
    const on = Boolean((shared(HOOKS) ?? {})[machine]);
    return h_flex().id("hooks").h(26).px(6).gap(8).items_center().rounded(6)
      .hover(s => s.bg(t.raised)).cursor_pointer()
      .on_click((_e, cx) => { const all = shared(HOOKS) ?? {}; all[machine] = !all[machine]; setShared(HOOKS, all); cx.notify(); })
      .child(div().text_size(10.5).text_color(on ? t.foreground : t.dim).child("hooks"))
      .child(div().flex_1())
      .child(h_flex().id("hooks-track").w(26).h(15).rounded(7).items_center().px(1)
        .when(on, el => el.bg(t.accent).justify_end())
        .when(!on, el => el.border_1().border_color(t.input))
        .child(div().w(11).h(11).rounded(5)
          .when(on, el => el.bg(t.surface))
          .when(!on, el => el.bg(t.dim))));
  }

  /// The source tabs (2026-12-08 ruling: always shown). Both entries render
  /// on every machine — the magpie tab never hides, so the gateway entry and
  /// its controls are one click away whatever this machine has. The tabs
  /// name the SOURCES (cc-switch, magpie — the same words the docs use and
  /// the recorded choice stores); the copy says gateway, magpie's own word
  /// (ADR 18) — pool survives only inside code identifiers. Tab-shaped: rounded top, an accent underline
  /// on the active one. A machine without a cc-switch database dims its tab
  /// but keeps it clickable — selecting it shows that machine's honest read
  /// note in the list. The "＋ gateway" chip opens the Connect dialog (the
  /// header carries no source wording at all). The choice is remembered per
  /// machine (SOURCE) and defaults to the incumbent cc-switch (D9); the
  /// tabs show the EFFECTIVE source, so a stale record that fell back reads
  /// as the fallback.
  sourceTabs() {
    const t = theme();
    const machine = spaces().find(s => s.active)?.machine ?? "";
    const pick = (choice, cx) => {
      const all = shared(SOURCE) ?? {};
      all[machine] = choice;
      setShared(SOURCE, all);
      this.pool = null;
      this.forgetArm = null;
      this.refresh(cx);
    };
    const tab = (id, label, on, dim, act) => h_flex().id(id).h(24).px(10).gap(5).items_center()
      .rounded_t(6).border_b(2).border_color(on ? t.accent : "#00000000")
      .when(on, el => el.bg(t.raised))
      .text_color(on ? t.foreground : dim ? t.dim : t.muted)
      .cursor_pointer().hover(s => s.bg(on ? t.raised : t.hover))
      .on_click((_e, cx) => act(cx))
      .child(div().text_size(11).child(label));
    return h_flex().id("source-tabs").h(26).px(6).gap(2).items_end()
      .child(tab("src-ccswitch", "cc-switch", this.source === "cc-switch", this.avail?.ccswitch !== true, cx => pick("cc-switch", cx)))
      .child(tab("src-magpie", "magpie", this.source === "magpie", false, cx => pick("magpie", cx)))
      // The add affordance wears the tabs' own chrome — same height,
      // padding, top rounding and label size — and reads as an action only
      // by its dim color. A smaller pill rode here before and sat visibly
      // off the tabs' rhythm (the user's word: 难过).
      .child(tab("add-pool", "＋ gateway", false, true,
        () => openOverlay({ mod: "provider-menu", kind: "dialog", width: 560, height: 560, props: { mode: "connect" } })));
  }

  /// The pool area (T5): one chip per recorded pool (the picker, when there
  /// are several) and the status line — pool id · asserted endpoint · the
  /// usage entry, which hides itself when the launch key may not see usage
  /// or the server is unreadable (the §7 graceful degradation).
  poolRow() {
    const t = theme();
    // Visibility scoping (local-gateway-binding C4): "the profiles" of this
    // row are the machine-VISIBLE ones — the local alias re-points the chip
    // set (and with it `current`) at visiblePoolProfiles(machine); the
    // status endpoint and chip names read BY the visible current; forget
    // stays anchored to the resolved current.
    const machine = spaces().find(s2 => s2.active)?.machine ?? "";
    const poolProfiles = () => visiblePoolProfiles(machine);
    const pools = Object.keys(poolProfiles());
    if (!pools.length) return div();
    const current = pools.includes(this.pool) ? this.pool : pools[0];
    const chip = (id, label, on) => h_flex().id("pool-" + id).h(20).px(7).items_center().rounded(6)
      .border_1().border_color(on ? t.solid : t.input)
      .when(on, el => el.bg(t.solid).text_color(t.solid_foreground))
      .cursor_pointer().hover(s => s.bg(on ? t.solid : t.raised))
      .on_click((_e, cx) => { if (!on) { this.pool = id; cx.notify(); this.refresh(cx); } })
      .child(div().text_size(10).child(label));
    // RF1: the row must name the SELECTED pool — poolStatusRow belongs to
    // the last successfully refreshed pool, so an unscoped read shows the
    // previous gateway's id·endpoint during the newly selected gateway's
    // in-flight read and forever after a failed one (its id !== current).
    const s = this.poolStatusRow?.id === current ? this.poolStatusRow : null;
    // the 280px row truncates; hover carries the whole line
    const full = "gateway " + current + " · " + (s?.endpoint ?? poolProfiles()[current]?.endpoint ?? "");
    // The install exit: a remembered "direct" choice silences the provision
    // dialog while it still matches the machine (the client snapshot rides
    // the record, 建议 5) — the chip re-opens the door by clearing the
    // choice, so the next card click asks install vs direct again.
    const directRemembered = provisionChoice(machine, current)?.choice === "direct";
    // The forget control arms on the first click (the move-flow pattern):
    // "forget" becomes "forget <id>?" in the blocked color; a second click
    // drops the profile and every machine's provision record for it. Any
    // other interaction (switching pool, source or space → refresh) disarms.
    const arm = this.forgetArm === current;
    return v_flex().id("pool-row").px(6).py(2).gap(2)
      // children(), not child(): an array is not an element — the multi-
      // gateway chip row crashed the whole view render (child(value)
      // expects an element) the moment a second gateway was connected
      .when(pools.length > 1, el => el.child(h_flex().gap(4).children(pools.map(id =>
        chip(id, poolProfiles()[id]?.name ?? id, id === current)))))
      .child(h_flex().gap(4).items_center().min_w(0)
        .child(div().text_size(10.5).text_color(t.dim).truncate().tooltip(full)
          .child(full))
        .when(s?.usageOn, el => el.child(div().text_size(10.5).text_color(t.dim).truncate()
          .child("· usage on the gateway's /me page")))
        .child(div().flex_1())
        .when(directRemembered, el => el.child(h_flex().id("pool-install").h(16).px(6).items_center().rounded(4)
          .border_1().border_color(t.input).text_color(t.dim)
          .cursor_pointer().hover(s2 => s2.bg(t.raised))
          .on_click((_e, cx2) => {
            this.forgetArm = null;
            rememberProvision(machine, current, null);
            this.refresh(cx2);
          })
          .child(div().text_size(9.5).child("install client"))))
        .child(h_flex().id("pool-forget").h(16).px(6).items_center().rounded(4)
          .border_1().border_color(arm ? t.blocked : t.input)
          .text_color(arm ? t.blocked : t.dim)
          .cursor_pointer().hover(s => s.bg(t.raised))
          .on_click((_e, cx) => {
            if (!arm) { this.forgetArm = current; cx.notify(); return; }
            forgetPool(current);
            this.forgetArm = null;
            this.pool = null;
            this.refresh(cx);
          })
          .child(div().text_size(9.5).child(arm ? "forget " + current + "?" : "forget"))));
  }

  /// The pool view with nothing to show (the always-present pool tab needs a
  /// real view here): what a pool is, one sentence, and the connect CTA — the
  /// header's old "connect pool" entry lives here now. Two honest stories
  /// (local-gateway-binding C4): nothing recorded anywhere keeps today's
  /// copy; a recorded gateway THIS MACHINE cannot see (a loopback-endpoint
  /// profile belongs to the machine where Herdr runs, per its bound record)
  /// says whose machine it shows on instead. The connect CTA is the same
  /// door either way.
  poolEmpty() {
    const t = theme();
    const machine = spaces().find(s => s.active)?.machine ?? "";
    const all = Object.entries(guardedPools());
    const visible = visiblePoolProfiles(machine);
    // S-4: own keys only — a user-typed id like "constructor" inherits
    // nothing through the prototype, so it cannot dodge the hidden check
    // and mis-name the machine.
    const bound = (all.find(([id, p]) => isLocalGateway(p) && !Object.hasOwn(visible, id))?.[1] ?? {}).bound ?? "";
    const who = bound === "" ? "this machine (the Herdr host)" : bound;
    return v_flex().id("pool-empty").flex_1().px(6).py(10).gap(6)
      .child(div().text_size(12).text_color(t.muted)
        .child(all.length === 0
          ? "No gateway connected."
          : "The recorded gateway belongs to " + who + " — it shows there, not here."))
      .child(div().text_size(11.5).text_color(t.dim)
        .child("A gateway is another computer's magpie, shared on its network: its providers and routing groups show up here as launchable entries. The endpoint and keys stay in this panel's profile, on this machine only."))
      .child(h_flex().id("pool-empty-cta").h(24).px(10).mt(2).items_center().self_start().rounded(6)
        .border_1().border_color(t.solid).bg(t.solid).text_color(t.solid_foreground)
        .cursor_pointer().hover(s => s.bg(t.solid))
        .on_click((_e, cx) => openOverlay({ mod: "provider-menu", kind: "dialog", width: 560, height: 560, props: { mode: "connect" } }))
        .child(div().text_size(11).child("Connect a gateway")));
  }

  /// The "?" help for the carry row: what carries, what stays, what "only
  /// mine" and the hooks switch mean, where the tokens go, and the live
  /// path preview (computed by this overlay instance itself — its
  /// constructor spawns it; the same facts DESIGN.md §T11 + ADR 14 record,
  /// in panel-sized sentences).
  /// "Always for this pair" consents (security round F8): the map was
  /// write-only — a pair agreed to years ago kept planting credentials with
  /// no way back. Listed here with a per-pair forget.
  borrowPairsBlock(t, p) {
    const pairs = Object.keys(shared(BORROW_OK) ?? {});
    if (!pairs.length) return div();
    const rows = pairs.map(key => h_flex().pt(4).gap(6).items_center()
      .child(div().flex_1().text_size(11).text_color(t.dim).child(key.split(">").map(m => m === "" ? "this machine" : m).join(" → ")))
      .child(h_flex().id("bp-forget-" + key.replace(/[^a-zA-Z0-9]/g, "-")).h(22).px(8).items_center().rounded(6)
        .border_1().border_color(t.input).cursor_pointer().hover(s => s.bg(t.raised))
        .on_click((_e, cx2) => {
          const all = shared(BORROW_OK) ?? {};
          delete all[key];
          setShared(BORROW_OK, all);
          cx2.notify();
        })
        .child(div().text_size(10.5).text_color(t.dim).child("forget"))));
    // the fixed-height Carry-over dialog: many pairs must not push the OK
    // row past the overlay's clip line — the rows scroll, the footer stays
    return v_flex().pt(10).flex_none().max_h(132).overflow_y_scrollbar()
      .child(div().text_size(11.5).text_color(t.foreground).child("Consented cross-machine pairs"))
      .child(div().text_size(10.5).text_color(t.dim).child("These pairs launch without the cross-machine ask. Forget one to be asked again."))
      .children(rows);
  }

  mcpDialog() {
    const t = theme();
    const p = props() ?? {};
    const line = (text, pt) => div().pt(pt).text_size(11.5).text_color(t.dim).child(text);
    const pv = this.preview;
    const cut = s => String(s).length > 40 ? String(s).slice(0, 39) + "…" : s;
    const previewBlock = () => {
      if (!pv || pv.loading) return line("Reading the shown lists…", 10);
      if (pv.error) return div().pt(10).text_size(11.5).text_color(t.blocked).child("Could not compute the path preview: " + pv.error);
      if (pv.sameMachine) return line("Launches from this list stay on this machine — nothing carries.", 10);
      // D8: the mcp half words itself by the target's switch state (definite
      // when on, conditional when off); the hooks half is the would-carry
      // picture either way, by design.
      const mcpOn = Boolean((shared(MCP) ?? {})[spaces().find(s => s.active)?.machine ?? ""]);
      const out = [];
      for (const app of Object.keys(HARNESS)) {
        const a = pv[app];
        if (!a) continue;
        out.push(line(HARNESS[app].title + ": " + a.cards + " launchable " + (a.cards === 1 ? "card" : "cards") + ", " + a.withHooks + " with hooks"
          + mcpPreviewWords(a.mcpCount, a.mcpFindings, mcpOn)
          + ". " + a.counts.total + " path " + (a.counts.total === 1 ? "finding" : "findings") + (a.counts.missingDst ? ", " + a.counts.missingDst + " missing on the target" : "")
          + (a.counts.missingSrc ? ", " + a.counts.missingSrc + " already missing at home" : "") + (a.counts.indeterminate ? ", " + a.counts.indeterminate + " unknown" : "") + ".", 6));
        for (const f of a.findings.slice(0, 8))
          out.push(line("  " + f.where + (f.token ? " — " + cut(f.token) : "")
            + (f.dstExists === false ? " (missing on the target)" : f.srcExists === false ? " (missing at home)" : (f.dstExists === null || f.srcExists === null) ? " (unknown)" : ""), 4));
        if (a.findings.length > 8) out.push(line("  and " + (a.findings.length - 8) + " more…", 4));
      }
      return v_flex().pt(10).gap(1).children(out);
    };
    return v_flex().id("provider-mcp").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).gap(2).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Carry-over"))
        .child(this.escChip(p)))
      .child(div().pt(8).text_size(12.3)
        .child("When mcp is on, a launch into another machine also carries the MCP servers cc-switch has enabled here for that agent. Claude, Codex, and Pi keep separate sets."))
      .child(line("Launches on this machine never carry: its own cc-switch has already written them into the live config.", 8))
      .child(line("The target keeps its own MCP definitions; carried ones are added, and on the same name the carried definition wins for that session.", 8))
      .child(line("Only mine: that session uses just the carried set — the target's own MCP servers stay off for it (for Pi, a trusted project's .pi/mcp.json is still Pi's own to load).", 8))
      .child(line("hooks: off by default for cross-machine launches — the card's hooks point at this machine's files. The hooks switch carries them as-is, riding the session's settings.", 8))
      .child(line("MCP definitions and settings blobs can hold tokens in their env. They travel the same handoff as credentials: the machine's RAM channel where it has one, otherwise a transient per-user file removed when the terminal reads it — and the cross-machine dialog asks first. For Pi, the credential and carried MCP definitions are read into 0600 files in its per-launch scratch agent directory under $TMPDIR, which outlives the terminal with its sessions until the OS cleans temp. The path audit names env keys, never values.", 8))
      .child(previewBlock())
      .child(this.borrowPairsBlock(t, p))
      .child(h_flex().pt(14).gap(8).justify_end()
        .child(h_flex().id("pm-ok").h(28).px(12).items_center().rounded(8)
          .border_1().border_color(t.solid).bg(t.solid).text_color(t.solid_foreground).cursor_pointer()
          .on_click(() => closeOverlay(p.overlay)).child(div().text_size(11.5).child("OK"))));
  }

  // -------------------------------------------------------------------------
  // Session move (T12). Flow: stage the focused agent's session → switch to
  // a space on another machine, list its shells, pick one's cwd as the
  // target (gate: empty, or our lineage marker) → arm with the checkbox →
  // a provider click moves workspace + session and resumes under that
  // identity. The staging card docks to the panel bottom; only the provider
  // list scrolls (the layout rule for this feature).

  /// "prepare to move the active session": refresh to the current machine,
  /// find the focused agent terminal, resolve its cwd, find its session,
  /// stage it. Honest sentences for every way this can come up empty.
  startMove(cx) {
    this.launchNote = "";
    this.notice = "";
    this.refresh(cx);
    cx.spawn(async cx => {
      if (this.move?.busy) {
        this.launchNote = "Copy: a transfer is running — cancel it or let it finish first.";
        cx.notify(); return;
      }
      let focus = null;
      try { focus = (await agents()).find(a => a.focused) ?? null; } catch { focus = null; }
      const app = focus ? APP_OF[focus.app] : null;
      if (!app) {
        this.launchNote = "Copy: the focused terminal is not a Claude Code or Codex session.";
        cx.notify(); return;
      }
      const space = spaces().find(s => s.id === focus.space);
      const machine = space?.machine ?? null;
      // The session's folder: the core that runs it lists the terminal's
      // cwd; the space's folder is the fallback (a remote core that cannot
      // be queried still stages, with the folder it starts terminals in).
      // The session's folder: the pane list's cwd is the shell's LIVE
      // folder. A terminal spawned elsewhere and cd'd into the project must
      // stage from where the session really is — hc ls reports the SPAWN
      // folder, which pointed discovery at the wrong project dir (measured
      // on the user's rig: the wrong session, after it had worked while
      // terminals happened to spawn in-project). hc ls stays as the
      // fallback, then the space's folder.
      let cwd = panes().find(p => p.terminal === focus.address)?.cwd ?? null;
      if (!cwd) {
        try {
          const r = machine ? await exec("hc", ["ls", "--json"], { on: machine }) : await hc(["ls", "--json"]);
          const t = (JSON.parse(r.stdout ?? "{}").terminals ?? []).find(t => t.address === focus.address);
          if (t?.cwd) cwd = t.cwd;
        } catch { /* folder fallback */ }
      }
      if (!cwd) cwd = space?.folder ?? null;
      if (!cwd) {
        this.launchNote = "Copy: could not read the session's folder.";
        cx.notify(); return;
      }
      const session = app === "codex" ? await findCodexSession(machine, cwd) : await findClaudeSession(machine, cwd);
      if (!session) {
        this.launchNote = "Copy: no " + (app === "codex" ? "codex rollout" : "claude session") + " under " + cwd + ".";
        cx.notify(); return;
      }
      const marker = await readMarker(machine, cwd);
      this.move = { src: machine ?? "", app, root: cwd, session, id: marker?.id ?? null, address: focus.address ?? "", target: null, armed: false, note: "" };
      this.movePrompt = null;
      setShared(MOVE, this.move);
      // The staged move's next required click is a provider card of ITS
      // harness — the accordion opens that section with the move instead
      // of letting the click land on the wrong one ("pick a Claude Code
      // provider").
      if (Object.keys(HARNESS).includes(app) && this.open !== app) { this.open = app; setShared(OPEN, app); }
      cx.notify();
    });
  }

  /// Every live shell on the machine of the active space (the target
  /// candidates the "list shells" chip offers). panes() walks EVERY pane
  /// of EVERY tab of EVERY space — machines included — so it must be
  /// scoped by machine: the tabs of every space of THAT machine, or the
  /// source machine's shells leak into the list (measured on the rig:
  /// they did). A pane's cwd is where its shell really is now (hc ls's
  /// cwd is the spawn folder, so a shell that cd'd since would list the
  /// wrong directory). Panes running an agent (status reported) never
  /// qualify.
  shellTargets(cx) {
    const cur = spaces().find(s => s.active)?.machine ?? "";
    const curName = cur === "" ? "this machine" : cur;
    if (cur === this.move.src) {
      this.move = { ...this.move, shells: null, note: "This is the source machine — switch to a space on another machine" };
      setShared(MOVE, this.move); cx.notify(); return;
    }
    const tabs = new Set(spaces()
      .filter(s => (s.machine ?? "") === cur)
      .flatMap(s => s.tabs.map(t => t.id)));
    const shells = [...new Set(panes()
      .filter(p => p.terminal && p.cwd && !p.status && tabs.has(p.tab))
      .map(p => String(p.cwd)))];
    this.move = { ...this.move, shells, note: shells.length ? "" : "No shells on " + curName + " — open one and cd to a directory" };
    setShared(MOVE, this.move);
    cx.notify();
  }

  /// The way back from a picked target: the promoted line leads with an ✕
  /// — clicking it clears the pick (the candidate rows return, the shell
  /// list survives, nothing is re-staged), disarms, and works for a
  /// refused pick too, which otherwise dead-ends the card.
  repickX() {
    const t = theme();
    // The boxed ✕: the same 13px box shape as the arm checkbox so the lead
    // column's controls read as one family, red because it drops the picked
    // target. The 16px cell stays the hit area.
    const lock = !!this.move?.busy;
    return h_flex().id("move-repick").size(16).flex_none().items_start().justify_center()
      .rounded(5)
      .when(!lock, el => el.cursor_pointer().hover(s => s.bg(t.selected)))
      .on_click((_e, cx) => {
          if (this.move?.busy) return; // a run owns the pick until it ends
          this.move = { ...this.move, target: null, armed: false, note: "", err: "" }; setShared(MOVE, this.move); cx.notify();
        })
      .child(h_flex().size(13).mt(2).rounded(3).items_center().justify_center()
        .border_1().border_color(t.blocked).text_size(9.5).text_color(t.blocked).child("✕"));
  }

  /// One candidate row: a radio dot (the candidates — current tab and
  /// listed shells — are one single-choice group; a plain "›" row reads
  /// as text until hovered) and the cwd, truncated from the left.
  shellRow(id, dir) {
    const t = theme();
    const sel = this.move?.target?.dir === dir;
    return h_flex().id(id).pt(2).pl(8).pr(3).h(20).items_center().gap(5).rounded(6)
      .cursor_pointer().hover(s => s.bg(t.selected))
      .on_click((_e, cx) => this.pickTarget(cx, dir))
      .child(h_flex().size(16).flex_none().items_center().justify_center()
        .child(h_flex().size(11).items_center().justify_center()
          .rounded_full().border_1().border_color(sel ? t.accent : t.input)
          .when(sel, s => s.child(div().size(5).rounded_full().bg(t.accent)))))
      .child(div().flex_1().min_w(0).whitespace_nowrap().text_size(12.5).text_color(sel ? t.foreground : t.dim)
        .child(dir.length > 32 ? "…" + dir.slice(-31) : dir));
  }

  /// Pick one shell's cwd as the target: the gate runs now (empty, lineage
  /// marker, or refused with the reason).
  pickTarget(cx, dir) {
    if (this.move?.busy) return;
    cx.spawn(async cx => {
      const machine = spaces().find(s => s.active)?.machine ?? null;
      if ((machine ?? "") === this.move.src) {
        this.move = { ...this.move, target: null, note: "This is the source machine — switch to another machine's space" };
        setShared(MOVE, this.move); cx.notify(); return;
      }
      const gate = await targetGate(machine, dir, this.move.id);
      this.move = { ...this.move, target: { machine: machine ?? "", dir, gate }, note: "" };
      setShared(MOVE, this.move);
      cx.notify();
    });
  }

  clearMove() {
    if (this.move?.busy) return; // a run owns the card until it ends
    this.move = null;
    this.movePrompt = null;
    setShared(MOVE, null);
  }

  /// The transfer itself (T12), owned by the PANEL instance: a docked view
  /// survives what an overlay does not — the app's Esc closes dialogs
  /// before a mod can see the key, and a task tied to the dialog's view is
  /// stranded mid-await with nothing of ours left running. Here the run has
  /// exactly one exit, the card's Cancel button. Cancellation is
  /// cooperative: the flag is checked between steps and from inside the
  /// transfer's progress callback, and because the task stays alive the
  /// abort path sweeps the pack artifacts off both machines AT ONCE.
  runCopy(cx) {
    if (XFER) return; // another instance already owns the run
    XFER = true;
    this.xfer = true;
    this.cancel = false;
    // The transfer owns the panel now — a launch error (or notice) from a
    // card click before it is stale and must not ride along through the
    // whole copy/update.
    this.launchNote = "";
    this.notice = "";
    this.xstat = "listing the workspace…";
    const m = { ...this.move };
    cx.notify();
    cx.spawn(async cx => {
      try {
        const src = m.src === "" ? null : m.src;
        const dst = m.target.machine === "" ? null : m.target.machine;
        // C1: the session lands where the chosen card's launch reads — an
        // official leg resolves its own root here (null for every keyed
        // card, and no probe then). A bound account missing on the TARGET
        // throws the card's own not-on-device sentence at THIS point,
        // before any copy work: the catch below lands it in the staged
        // card's error note with nothing copied.
        const sessionRoot = await officialSessionRoot(m.provider, m.app, dst);
        // Any pack artifacts a strand-era run left behind: both ends,
        // deterministic paths, best effort — then this run's own packing
        // starts from clean ground.
        await cleanupPacks(src, dst, slugOf(m.root));
        const manifest = await buildManifest(src, m.root);
        if (this.cancel) throw new Error("canceled");
        const id = m.id ?? newId();
        const gate = await targetGate(dst, m.target.dir, m.id ? id : null);
        if (!gate.ok) throw new Error(gate.reason);
        const plan = transferPlan(manifest, gate.marker);
        // The plan's shape names the phase: one tarball (chunks of it) or
        // file by file — the status must say which, or a chunk count reads
        // as "still copying one file at a time".
        const packed = planWantsPack(manifest, plan);
        this.xstat = packed ? "packing the workspace…" : "copying…"; cx.notify();
        await runTransfer(src, m.root, manifest, dst, m.target.dir, plan,
          (d, n) => {
            if (this.cancel) throw new Error("canceled");
            this.xstat = packed ? "sending the pack " + d + "/" + n : "copying file " + d + "/" + n;
            cx.notify();
          });
        if (this.cancel) throw new Error("canceled");
        this.xstat = "verifying…"; cx.notify();
        await verifyCopied(dst, m.target.dir, manifest, plan);
        if (this.cancel) throw new Error("canceled");
        await writeMarker(src, m.root, { v: 1, id, at: Date.now(), manifest: markerManifest(manifest) });
        await writeMarker(dst, m.target.dir, { v: 1, id, at: Date.now(), manifest: markerManifest(manifest) });
        this.xstat = "placing the session…"; cx.notify();
        let resumeId = m.session.uuid ?? m.session.id;
        if (m.app === "codex") resumeId = await placeCodexSession(src, m.session, dst, m.target.dir, sessionRoot);
        else await placeClaudeSession(src, m.session, dst, m.target.dir, sessionRoot);
        const space = spaces().find(s => s.active);
        const prompt = (m.prompt ?? "").trim() || "continue";
        const info = {};
        const argv = await launchArgv(m.provider, resumeArgs(m.app, resumeId, prompt), dst, m.app, src, info);
        run("tab.new", { name: (harnessAgent(m.app, this.agents)?.name ?? HARNESS[m.app].title) + " (" + m.provider.name + ")", space: space?.id, argv });
        const mvNote = auditNote(info.audit, dst || "this machine");
        if (mvNote) this.notice = mvNote;
        setShared(MOVE, null);
        openOverlay({ mod: "provider-menu", kind: "dialog", width: 520, height: 250, props: { mode: "moved", address: m.address ?? "", name: m.src === "" ? "this machine" : m.src, provider: m.provider.name } });
      } catch (e) {
        const msg = String(e?.message ?? e);
        try { await cleanupPacks(m.src === "" ? null : m.src, m.target.machine === "" ? null : m.target.machine, slugOf(m.root)); } catch { /* best effort */ }
        setShared(MOVE, msg === "canceled"
          ? { ...m, busy: false, err: "", note: "Copy canceled — pack files were removed on both machines." }
          : { ...m, busy: false, err: "Copy failed: " + msg });
        cx.notify();
      } finally {
        XFER = false;
        this.xfer = false;
        this.xstat = "";
      }
    });
  }

  /// The docked staging card: session line, target lines (or the shell
  /// list), the arming checkbox and the prompt once a target passed the
  /// gate. Kept compact — it docks, the provider list scrolls (T12's rule).
  moveCard() {
    const t = theme();
    const m = this.move;
    if (!m) return null;
    const cur = spaces().find(s => s.active)?.machine ?? "";
    // Machine names cap at 12 chars with an ellipsis — the header chip's
    // convention — so a long name cannot narrow the path column into a
    // tall stack of wrapped slivers.
    const nm = s => s.length > 12 ? s.slice(0, 11) + "…" : s;
    const srcName = nm(m.src === "" ? "this machine" : m.src);
    const line = (id, text, pt) => div().id(id).pt(pt).text_size(12.5).text_color(t.dim).child(text);
  /// Every guidance line in the card follows one rule — a hairline above,
  /// then the gold tips color. The armed "pick a provider" line set the
  /// precedent; the first-step hint and the card's notes follow it, and any
  /// future tips must too (never a bare dim line).
  const tips = (id, text) => [
    div().id(id + "-rule").mt(5).h(1).bg(t.input),
    div().id(id).pt(4).text_size(12.5).text_color("#a16207").child(text),
  ];
    // A group label: one step under its rows, sitting at the margin while
    // the rows indent under it — the card's hierarchy cue.
    const label = (id, text, pt = 0) => div().id(id).pt(pt).text_size(11).text_color(t.dim).child(text);
    return v_flex().id("move-card").flex_none().mt(2).px(6).py(6).gap(2).rounded(6).bg(t.raised)
      .child(h_flex().items_center().gap(6)
        .child(div().text_size(12.5).font_semibold()
          .child((m.target?.gate?.kind === "resume" ? "Update" : "Copy") + " " + HARNESS[m.app].title + " session"))
        .child(div().flex_1())
        // Clear, not Cancel: the card's two Cancels (the run row, the
        // dialog) stop a run and KEEP the staging — this is the one control
        // that drops the whole staged card, so it gets its own word, red
        // for the warning. Hidden while a transfer runs: the run's Cancel
        // is then the only live one.
        .when(!m.busy, el => el
          .child(h_flex().id("move-cancel").h(18).px(7).items_center().rounded(6)
            .border_1().border_color(t.blocked)
            .cursor_pointer().hover(s => s.bg(t.selected))
            .on_click(() => this.clearMove())
            .child(div().text_size(11).text_color(t.blocked).child("Clear")))))
      // The staged path is the card's subject — foreground, not dim. The
      // source line carries a selected radio (its own one-item group,
      // locked: the source is fixed until the card is cleared — decorative,
      // it says "chosen") in the same lead column as the pick rows' radios,
      // and the path sits on its own line indented under the label,
      // wrapping at the panel's edge with every line at that indent.
      .child(h_flex().id("move-src").pt(2).pl(8).pr(3).min_h(20).items_start().gap(5)
        .child(h_flex().size(16).flex_none().items_start().justify_center()
          .child(h_flex().size(11).mt(2).items_center().justify_center()
            .rounded_full().border_1().border_color("#15803d")
            .child(div().size(5).rounded_full().bg("#15803d"))))
        .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.dim).child("from " + srcName + ":")))
      .child(div().id("move-src-path").pl(29).pr(3).text_size(12.5).text_color(t.foreground)
        .child(m.root))
      // !m.note: the source-machine note repeats this advice — one tips
      // zone shows at a time, never two stacked.
      .when(!m.target && cur === m.src && !m.note, el => el.children(tips("move-hint-src",
        "Switch to a space on another machine, open a shell there, cd to an empty directory")))
      .when(!m.target && cur !== m.src, el => {
        // The current tab leads: its shells are what the person is looking
        // at right now, so they show without a click (init's watcher pings
        // on tab switches — a docked mod is not re-rendered by the switch
        // itself). The "list shells" chip below is the wider choice: every
        // shell on this machine, not just this tab.
        const tabId = spaces().find(s => s.active)?.tabs.find(t => t.active)?.id ?? null;
        const now = tabId === null ? [] : [...new Set(panes()
          .filter(p => p.terminal && p.cwd && !p.status && p.tab === tabId)
          .map(p => String(p.cwd)))];
        const nowSet = new Set(now);
        return el
          .when(now.length, e => e.children([
            label("move-cur", "current tab", 4),
            ...now.map((dir, i) => this.shellRow("move-cur-" + i, dir)),
          ]))
          .when(!m.shells, e => e.child(h_flex().id("move-list").pt(2).px(7).h(18).items_center().rounded(6)
            .border_1().border_color(t.input).cursor_pointer().hover(s => s.bg(t.selected))
            .on_click((_e, cx) => this.shellTargets(cx))
            .child(div().text_size(11).child("List shells on " + (cur === "" ? "this machine" : cur)))))
          .when(m.shells, e => e.children([
            h_flex().pt(4).items_center().gap(6)
              .child(label("move-shells-label", "shells on " + (cur === "" ? "this machine" : cur)))
              .child(div().flex_1())
              .child(h_flex().id("move-relist").h(18).px(7).items_center().rounded(6)
                .border_1().border_color(t.input).bg(t.raised).cursor_pointer()
                .hover(s => s.bg(t.selected))
                .on_click((_e, cx) => this.shellTargets(cx))
                .child(div().text_size(11).child("Refresh"))),
            ...m.shells.filter(d => !nowSet.has(d)).slice(0, 4).map((dir, i) => this.shellRow("move-shell-" + i, dir)),
          ]));
      })
      .when(m.note && !m.target, el => el.children(tips("move-note", m.note)))
      .when(m.err && !m.target, el => el.child(div().id("move-err").pt(2).text_size(12.5).text_color(t.blocked).child(m.err)))

      // The refused reason and the promoted line can outrun the 280px panel:
      // min_w(0) lets flex_1 actually bound the text (a flex item's
      // min-content width otherwise stretches it past the edge), the row
      // grows with the wrap instead of a fixed h(20) clipping it.
      .when(m.target && !m.target.gate.ok, el => el.child(h_flex().pt(2).pl(8).pr(3).min_h(20).items_start().gap(5)
        .child(this.repickX())
        .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.blocked)
          .child(m.target.dir + " — " + m.target.gate.reason + ". Pick another."))))
      .when(m.target && m.target.gate.ok, el => el
        // Mirrors the from-line one-for-one: label line with the boxed ✕
        // lead, then the target directory on its own line indented under
        // the label (it is where everything lands). The (first copy |
        // update) tag rides the path string — one string is what wraps
        // as a unit here.
        .child(h_flex().pt(2).pl(8).pr(3).min_h(20).items_start().gap(5)
          .child(this.repickX())
          .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.dim)
            .child("to " + nm(m.target.machine === "" ? "this machine" : m.target.machine) + ":")))
        .child(div().pl(29).pr(3).min_w(0).text_size(12.5).text_color(t.foreground)
          .child(m.target.dir + " (" + (m.target.gate.kind === "fresh" ? "first copy" : "update") + ")"))
        // The arm checkbox joins the pick column: radio dot → ✕ → box all
        // sit in the same 16px lead, so the promoted line and this label
        // start at the same x and the hover block matches a candidate row.
        .child(h_flex().id("move-arm").pt(3).pl(8).pr(3).min_h(20).items_start().gap(5).rounded(6)
          .when(!m.busy, e1 => e1.cursor_pointer().hover(s => s.bg(t.selected)))
          .on_click((_e, cx) => {
            if (this.move?.busy) return;
            this.move = { ...this.move, armed: !this.move.armed }; setShared(MOVE, this.move); cx.notify();
          })
          .child(h_flex().size(16).flex_none().items_start().justify_center()
            .child(h_flex().size(13).mt(2).rounded(3).items_center().justify_center()
              .when(m.armed, s => s.bg(t.accent))
              .when(!m.armed, s => s.border_1().border_color(t.input))
              .when(m.armed, s => s.child(div().text_size(9.5).text_color(t.surface).child("✓")))))
          // The verb names what clicking a provider will do: a first copy
          // copies, a marker'd target updates (the gate's own word — the
          // to-line tag says update, the sentence above the button must
          // not promise the other thing).
          .child(div().flex_1().min_w(0).text_size(12.5).text_color(m.armed ? t.foreground : t.dim)
            .child((m.target?.gate?.kind === "resume" ? "Update" : "Copy") + " the session and workspace above")))
        // A note with a pick in hand (a canceled run, a "back on the source
        // machine" ping) belongs HERE — beside the action it talks about —
        // not up in the card's pre-pick zone above the to-line. A FAILED
        // run's error line joins it, red and first (severity before
        // guidance) — the retry sentence it carries talks about this zone's
        // own pick.
        .when(m.err, e => e.child(div().id("move-err").pt(4).text_size(12.5).text_color(t.blocked).child(m.err)))
        .when(m.note, e => e.child(div().id("move-note").pt(4).text_size(12.5).text_color("#a16207").child(m.note)))
        // The guidance zone: a hairline, then EITHER the run row or the
        // tips — the pick is done once a transfer runs, so the status and
        // its Cancel chip take the tips' place exactly (the card docks at
        // the panel's bottom; appending would push past the edge —
        // measured: clipped). The tips returns when the card is free.
        .when(m.armed, e2 => e2
          .child(div().id("move-pick-rule").mt(5).h(1).bg(t.input))
          .when(m.busy, e3 => e3.child(h_flex().pt(4).pl(0).pr(3).items_center().gap(6)
            .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.accent)
              .child(this.xstat || "copying…"))
            .child(h_flex().id("move-cancel-run").h(18).px(7).flex_none().items_center().rounded(6)
              .border_1().border_color(t.input).bg(t.raised).cursor_pointer()
              .hover(s => s.bg(t.selected))
              .on_click((_e, cx) => { this.cancel = true; this.xstat = "canceling…"; cx.notify(); })
              .child(div().text_size(11).child("Cancel")))))
          .when(!m.busy, e3 => e3.child(div().id("move-pick").pt(4).text_size(12.5)
            .text_color("#a16207").child("Pick a " + HARNESS[m.app].title + " provider above to " + (m.target?.gate?.kind === "resume" ? "update" : "copy") + " and resume")))));
  }

  /// The move confirmation + transfer progress (T12). Runs the whole move:
  /// manifest → gate → transfer (both ends stamped) → session placed → the
  /// resumed launch under the picked identity → the fork modal. The dialog
  /// STAYS OPEN through the transfer (context lifetime); the launch happens
  /// after closeOverlay with no await in between.
  moveDialog() {
    const t = theme();
    const p = props() ?? {};
    const m = this.mMove ?? {};
    const go = cx => {
      // The handoff, not the run: the transfer lives in the PANEL instance
      // — a docked view Esc cannot kill (the app closes overlays before a
      // mod sees the key, and a task tied to the dialog's view dies with
      // it, mid-await, leaving none of our code running). The dialog hands
      // the run over by flipping busy and closes itself; the panel's
      // watcher starts the copy within 300ms. Cancel is therefore a real
      // button on the card, a capturable on_click — the only exit.
      const prompt = (this.mInput ? this.mInput.value() : "").trim();
      setShared(MOVE, { ...m, busy: true, prompt, provider: this.mProvider });
      closeOverlay(p.overlay);
    };
    const btn = (id, label, solid, act) => h_flex().id(id).h(28).px(12).items_center().rounded(8)
      .border_1().border_color(solid ? t.solid : t.input)
      .when(solid, el => el.bg(t.solid).text_color(t.solid_foreground))
      .cursor_pointer().hover(s => s.bg(solid ? t.solid : t.raised))
      .on_click((_e, cx) => act(cx)).child(div().text_size(11.5).child(label));
    const line = (text, pt) => div().pt(pt).text_size(11.5).text_color(t.dim).child(text);
    return v_flex().id("move-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape" && !this.mBusy) { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).gap(2).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child(m.target?.gate?.kind === "resume" ? "Update session" : "Copy session"))
        .when(!this.mBusy, el => el.child(this.escChip(p))))
      .child(div().pt(8).text_size(12.3)
        .child((this.mProvider?.name ?? "This provider") + " resumes the staged " + HARNESS[m.app]?.title + " session on " + (m.target?.machine === "" ? "this machine" : m.target?.machine) + "."))
      .child(line("Workspace " + m.root + " copies to " + m.target?.dir + " — every file, including any .env or credentials it holds. The transcript lands in that machine's home.", 8))
      .child(line("Regenerables stay behind and are reinstalled there: " + EXCLUDE.slice(0, 6).join(", ") + ", …", 8))
      .when(this.mChannel?.loading, el => el.child(line("Reading the target's channel…", 8)))
      .when(this.mChannel && this.mChannel.ok === false, el => el.child(line("The target has no RAM channel — the provider credential travels via a transient per-user 0600 file there, removed when its terminal reads it.", 8)))
      .when(p.drift > 0, el => el.child(line("The target drifted since the last copy: " + p.drift + " file" + (p.drift === 1 ? "" : "s") + " differ"
        + (p.srcBranch && p.dstBranch && p.srcBranch !== p.dstBranch
          ? " (source on " + p.srcBranch + ", target on " + p.dstBranch + ")" : "")
        + " — copying overwrites the target's versions.", 8)))
      .when(p.drift == null, el => el.child(line("Could not count how far the target drifted since the last copy — copying overwrites the target's versions all the same.", 8)))
      .when(!this.mBusy && this.mInput, el => el.child(div().pt(10)
        .child(Input.new(this.mInput).h(32).px(10).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12))))
      .when(!this.mBusy && this.mInput, el => el.child(line("First message to the resumed session — its history mentions the old machine, a note helps.", 4)))
      // Progress and errors share a field-style box (the input row's own
      // look): while busy the line carries the accent color — activity,
      // not prose; a failure turns both the border and the text blocked.
      .when(this.mStat, el => el.child(div().pt(10).px(10).py(7).rounded(9)
        .border_1().border_color(this.mErr ? t.blocked : t.input).bg(t.background)
        .child(div().text_size(11.5)
          .text_color(this.mErr ? t.blocked : (this.mBusy ? t.accent : t.dim))
          .child(this.mStat))))
      .child(h_flex().pt(16).gap(8).justify_end()
        .when(!this.mBusy, el => el
          .child(btn("md-cancel", "Cancel", false, cx => closeOverlay(p.overlay)))
          .child(btn("md-go", m.target?.gate?.kind === "resume" ? "Update" : "Copy", true, go))));
  }

  /// The fork decision (T12 ④): the source agent still holds the whole
  /// conversation. Keeping it risks divergence; stopping it ends it. The
  /// two buttons are the honest choices; Esc lands on the conservative one
  /// (keep) — see the note at the render below.
  movedDialog() {
    const t = theme();
    const p = props() ?? {};
    const done = () => { closeOverlay(p.overlay); };
    const btn = (id, label, solid, act) => h_flex().id(id).h(28).px(12).items_center().rounded(8)
      .border_1().border_color(solid ? t.solid : t.input)
      .when(solid, el => el.bg(t.solid).text_color(t.solid_foreground))
      .cursor_pointer().hover(s => s.bg(solid ? t.solid : t.raised))
      .on_click((_e, _cx) => act()).child(div().text_size(11.5).child(label));
    // Esc: the app's built-in Overlay binding closes any dialog before a
    // mod's key handler can see the key (measured in the sandbox: the
    // handler never fires). The fork modal therefore accepts Esc as an
    // implicit "Keep it (may diverge)" — the conservative choice: stopping
    // the source agent is the destructive one. Upstream ask: an overlay
    // option that makes a required-choice dialog undismissable.
    return v_flex().id("moved-dialog").track_focus(this.handle)
      .w_full().min_h(0).p(18).gap(2).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Session copied")))
      .child(div().pt(8).text_size(12.3)
        .child("The session now runs on its new machine under " + this.dProvider + "."))
      .child(div().pt(8).text_size(12.3)
        .child("The source agent on " + this.dName + " is still live with the same conversation. Continuing it there will diverge from the new copy."))
      .child(h_flex().pt(16).gap(8).justify_end()
        .child(btn("dd-stop", "Stop the source agent", true, () => { if (this.dAddress) run("terminal.kill", { terminal: this.dAddress }); done(); }))
        .child(btn("dd-keep", "Keep it (may diverge)", false, done)));
  }

  argsDialog() {
    const t = theme();
    const p = props() ?? {};
    return v_flex().id("provider-args").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Extra launch args"))
        .child(this.escChip(p)))
      .child(div().pt(4).text_size(11.5).text_color(t.dim)
        .child(this.machine ? "appended to every launch on machine " + this.machine : "appended to every launch on this machine"))
      .child(div().pt(12).child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.8)))
      .child(div().pt(6).text_size(11.5).text_color(t.dim)
        .child("Shell-style words; quotes group. Example: --allow-dangerously-skip-permissions. Empty means none. Recorded by the user; visible in the panel and in the launch argv."))
      .child(h_flex().pt(16).gap(8).justify_end()
        .child(h_flex().id("pa-cancel").h(28).px(12).items_center().rounded(8).border_1().border_color(t.input).bg(t.raised).cursor_pointer()
          .on_click(() => closeOverlay(p.overlay)).child(div().text_size(11.5).child("Cancel")))
        .child(h_flex().id("pa-save").h(28).px(12).items_center().rounded(8).border_1().border_color(t.solid).bg(t.solid).text_color(t.solid_foreground).cursor_pointer()
          .on_click(() => this.saveArgs()).child(div().text_size(11.5).child("Save"))));
  }

  /// A clickable Esc chip for dialog title rows (the key handler stays for
  /// keyboards; the chip is the visible, clickable affordance).
  escChip(p) {
    const t = theme();
    return h_flex().id("esc").h(18).px(6).items_center().rounded(5)
      .text_size(11).text_color(t.dim).cursor_pointer()
      .hover(s => s.bg(t.raised))
      .on_click(() => closeOverlay(p.overlay)).child("Esc");
  }

  /// The cross-machine launch confirmation (Pass 35/36): what lands where,
  /// and the way out (launch from the target's own database). The launch
  /// happens BEFORE the overlay closes — spawning on this dialog's context
  /// after close would be torn down with it (first await never resumes;
  /// the bug behind a dead Proceed button, Pass 42).
  borrowDialog() {
    const t = theme();
    const p = props() ?? {};
    const name = m => m === "" ? "this machine" : m;
    const go = cx => {
      this.bNote = "";
      cx.spawn(async cx => {
        const space = spaces().find(s => s.active);
        try {
          const info = {};
          const argv = await launchArgv(this.bProvider, [], space?.machine ?? null, this.bApp, this.bSrc, info);
          closeOverlay(p.overlay);
          run("tab.new", { name: (harnessAgent(this.bApp, this.agents)?.name ?? HARNESS[this.bApp].title) + " (" + this.bProvider.name + ")", space: space?.id, argv });
          // No notice write here: this closure runs on the closing borrow
          // overlay, whose render never shows the panel's notice line — a
          // write lands nowhere (D8 amended; outer review round 1, W3).
          // The dialog's own audit line made the same disclosure before
          // the user confirmed, which is the better point anyway.
        } catch (e) {
          this.bNote = String(e?.message ?? e);
          cx.notify();
        }
      });
    };
    const always = cx => {
      const all = shared(BORROW_OK) ?? {};
      all[this.bSrc + ">" + this.bDst] = true;
      setShared(BORROW_OK, all);
      go(cx);
    };
    const btn = (id, label, solid, act) => h_flex().id(id).h(28).px(12).items_center().rounded(8)
      .border_1().border_color(solid ? t.solid : t.input)
      .when(solid, el => el.bg(t.solid).text_color(t.solid_foreground))
      .cursor_pointer().hover(s => s.bg(solid ? t.solid : t.raised))
      .on_click((_e, cx) => act(cx)).child(div().text_size(11.5).child(label));
    return v_flex().id("borrow-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).gap(2).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Cross-machine launch"))
        .child(this.escChip(p)))
      .child(div().pt(8).text_size(12.3)
        .child((this.bProvider?.name ?? "This provider") + " comes from " + name(this.bSrc) + "'s database. The launch runs on " + name(this.bDst) + "."))
      .child(div().pt(8).text_size(12.3)
        .child("The target machine has no RAM channel, so the credential (and any carried MCP definitions) travels via a transient per-user file on " + name(this.bDst) + ": the file is 0600 and is removed as soon as the terminal reads it. The recorded command keeps only the file's path — but until the read, the credential briefly sits in that machine's temp directory."))
      .when(this.bApp === "pi", el => el.child(div().pt(6).text_size(11.5).text_color(t.dim)
        .child("For Pi, the credential and carried MCP definitions are written into 0600 files in its per-launch scratch agent directory under $TMPDIR; that directory outlives the terminal with its sessions until the OS cleans temp.")))
      .child(div().pt(8).text_size(11.5).text_color(t.dim)
        .child("To keep a credential off a machine, launch from that machine's own database instead."))
      .when(this.bCross, el => el.child(div().pt(8).text_size(12.3).text_color(t.foreground)
        .child("That machine's sessions run on a magpie gateway. The carried vendor identity pins this session to it — the gateway's routing and usage do not apply to this launch.")))
      .when(this.bAudit?.loading, el => el.child(div().pt(6).text_size(11.5).text_color(t.dim).child("Reading the carry audit…")))
      .when(this.bAudit?.note, el => el.child(div().pt(6).text_size(11.5).text_color(t.foreground).child(this.bAudit.note)))
      .when(this.bAudit?.error, el => el.child(div().pt(6).text_size(11.5).text_color(t.dim).child(this.bAudit.error)))
      .when(this.bNote, el => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.bNote)))
      .child(h_flex().pt(16).gap(8).justify_end()
        .child(btn("bd-cancel", "Cancel", false, cx => closeOverlay(p.overlay)))
        .child(btn("bd-always", "Always for this pair", false, always))
        .child(btn("bd-proceed", "Proceed", true, go)));
  }

  /// The provision dialog (D4/D5): the dual consent for bringing a machine
  /// onto the pool — install-and-add (recommended, additive) or direct once.
  /// The wording never implies exclusivity: pools already on the machine
  /// stay. The choice is remembered per target×pool, bound to the client
  /// presence this probe saw (建议 5): a later flip re-asks.
  provisionDialog() {
    const t = theme();
    const p = props() ?? {};
    const poolId = this.pvProvider?.pool_prefix ?? "";
    const profile = poolProfiles()[poolId] ?? {};
    const begin = () => {
      if (this.pvBusy) return false;
      this.pvBusy = true;
      this.pvNote = "";
      return true;
    };
    const provision = cx => {
      if (!begin()) return;
      cx.spawn(async cx => {
        try {
          const space = spaces().find(s => s.active);
          // the terminal ends by starting the agent when the join lands —
          // compose the launch leg FIRST: this closure rides the dialog's
          // own context, which dies at closeOverlay (the W3 discipline)
          const launchArgv = await launchPool(this.pvProvider, [], space?.machine ?? null, this.pvApp, {});
          const argv = await poolProvisionArgv(this.pvMachine === "" ? null : this.pvMachine, poolId, this.pvAction === "install", launchArgv, HARNESS[this.pvApp].title);
          rememberProvision(this.pvMachine, poolId, "provision", this.pvAction === "join");
          closeOverlay(p.overlay);
          run("tab.new", { name: HARNESS[this.pvApp].title + " (" + this.pvProvider.name + ")", space: space?.id, argv });
        } catch (e) {
          this.pvBusy = false;
          this.pvNote = String(e?.message ?? e);
          cx.notify();
        }
      });
    };
    const direct = cx => {
      if (!begin()) return;
      cx.spawn(async cx => {
        try {
          const space = spaces().find(s => s.active);
          const info = {};
          // launch FIRST, close LAST: this closure rides the dialog's own
          // context, which dies at closeOverlay — an await after it never
          // resumes (the W3 discipline the provision branch next door
          // already follows; the first-click silence was exactly that).
          const argv = await launchPool(this.pvProvider, [], space?.machine ?? null, this.pvApp, info);
          rememberProvision(this.pvMachine, poolId, "direct", this.pvAction === "join");
          closeOverlay(p.overlay);
          run("tab.new", { name: HARNESS[this.pvApp].title + " (" + this.pvProvider.name + ")", space: space?.id, argv });
        } catch (e) {
          this.pvBusy = false;
          this.pvNote = String(e?.message ?? e);
          cx.notify();
        }
      });
    };
    const btn = (id, label, solid, act) => h_flex().id(id).h(28).px(12).items_center().rounded(8)
      .border_1().border_color(solid ? t.solid : t.input)
      .when(solid, el => el.bg(t.solid).text_color(t.solid_foreground))
      .cursor_pointer().hover(s => s.bg(solid ? t.solid : t.raised))
      .on_click((_e, cx) => act(cx)).child(div().text_size(11.5).child(label));
    // S1: the launch now lives as long as the dialog — hide both buttons
    // while one is in flight (a double click would run two launches)
    const footBtn = (id, label, solid, act) => this.pvBusy ? div() : btn(id, label, solid, act);
    return v_flex().id("provision-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).gap(2).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child(this.pvAction === "install" ? "No magpie client on this machine" : "This machine's client serves another gateway"))
        .child(this.escChip(p)))
      .child(div().pt(8).text_size(12.3)
        .child((this.pvProvider?.name ?? "This gateway") + " is gateway " + poolId + " at " + (profile.endpoint ?? "(no endpoint)") + "."))
      .child(div().pt(8).text_size(12.3)
        .child(this.pvAction === "install"
          ? "Install the magpie client with its official installer, then add this gateway to it. Additive by design: gateways already on a machine stay, this one just joins them. Recommended — the launch after this one runs on a local gateway: usage visible, failover configured — this first launch goes direct."
          : "Adding this gateway is additive — nothing on the machine changes except that this gateway joins the client's others. Recommended — the launch after this one runs on a local gateway: usage visible, failover configured — this first launch goes direct."))
      .when(this.pvAction === "install", el => el.child(div().pt(8).text_size(11.5).text_color(t.dim)
        .child("The terminal shows the exact command — curl -fsSL https://usemagpie.ai/install.sh | sh — and asks y/N before anything runs; canceling there installs nothing.")))
      .child(div().pt(8).text_size(11.5).text_color(t.dim)
        .child("When the terminal succeeds — installed or already joined — it starts " + HARNESS[this.pvApp].title + " in that same tab; a failed join leaves the reason on screen and starts nothing."))
      .child(div().pt(8).text_size(12.3)
        .child("Or launch direct: the session talks to the gateway over the network, nothing installs. The launch key travels via the handoff channel — RAM where the machine has it, a transient 0600 temp file otherwise — never the command line."))
      .when(this.pvNote, el => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.pvNote)))
      .when(this.pvBusy && !this.pvNote, el => el.child(div().pt(8).text_size(11.5).text_color(t.dim).child("Working — the terminal opens when the gateway answers…")))
      .child(h_flex().pt(16).gap(8).justify_end()
        .child(btn("pv-cancel", "Cancel", false, cx => closeOverlay(p.overlay)))
        .child(footBtn("pv-direct", "Direct-launch this once", false, direct))
        .child(footBtn("pv-provision", this.pvAction === "install" ? "Install & add gateway" : "Add gateway", true, provision)));
  }

  /// The Connect-pool dialog (T7, closing the gap D2 assumed): record a pool
  /// profile — id, display name, the user-asserted endpoint, and the two
  /// keys (admin “any” for reading, launch gateway key for launching), each
  /// pasted once. Writes POOLS on the panel host; the pool view picks it up
  /// at the next refresh.
  connectDialog() {
    const t = theme();
    const p = props() ?? {};
    const field = (key, label, hint) => v_flex().pt(7).gap(2)
      .child(div().text_size(11).text_color(t.dim).child(label))
      .child(Input.new(this.cInput[key]).h(28).px(9).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.3))
      .when(hint, el => el.child(div().text_size(10.5).text_color(t.dim).child(hint)));
    const save = cx => {
      const profile = {
        id: this.cInput.id.value().trim(),
        name: this.cInput.name.value().trim(),
        endpoint: this.cInput.endpoint.value().trim(),
        adminKey: this.cInput.adminKey.value().trim(),
        launchKey: this.cInput.launchKey.value().trim(),
      };
      const bad = validPoolProfile(profile);
      if (bad) { this.cNote = bad; cx.notify(); return; }
      const all = shared(POOLS) ?? {};
      // F-η: replacing a profile is consented, not silent. The first save
      // over an existing id arms (no write); the second save — same id —
      // sweeps the replaced profile's provision memory on every machine
      // (their remembered choices were made under the gateway that answered
      // the id then) and then writes. A changed id re-arms for the new id.
      const replaces = Object.prototype.hasOwnProperty.call(all, profile.id);
      if (replaces && this.cReplaceId !== profile.id) {
        this.cReplaceId = profile.id;
        this.cNote = "gateway id \"" + profile.id + "\" already exists — saving replaces that profile and resets every machine's provision memory for it. Save again to replace.";
        cx.notify();
        return;
      }
      if (replaces) sweepProvisionMemory(profile.id);
      this.cReplaceId = null;
      const first = Object.keys(all).length === 0;
      // bound is stamped, never asked (local-gateway-binding C2): the dialog
      // runs on the panel host, so a saved profile starts bound to "" (the
      // Herdr host); the F-η replace path re-stamps it through this same
      // literal. Never a form field.
      // An empty launch key on a loopback-endpoint profile stores "magpie" —
      // the gateway's own PUBLISHED placeholder (its Connect page shows it
      // and says any value works), not a minted or invented credential
      // (ADR 26 P5 stays honest). Beyond loopback validation already
      // refused the empty field.
      all[profile.id] = { name: profile.name || profile.id, endpoint: profile.endpoint, adminKey: profile.adminKey, launchKey: profile.launchKey || (isLocalGateway(profile) ? "magpie" : ""), bound: "" };
      setShared(POOLS, all);
      // The first pool flips the panel's view to it (machines with no
      // recorded choice only — a deliberate cc-switch record stands).
      if (first) {
        const rec = shared(SOURCE) ?? {};
        const m = spaces().find(s => s.active)?.machine ?? "";
        if (!rec[m]) { rec[m] = "magpie"; setShared(SOURCE, rec); }
      }
      closeOverlay(p.overlay);
    };
    return v_flex().id("connect-pool-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      // h_full takes the overlay's definite height — without it the root is
      // content-sized and any growth (the refusal note, tall fonts) pushes
      // the footer past the overlay's clip line, where the buttons vanish.
      .w_full().h_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Connect a magpie gateway"))
        .child(this.escChip(p)))
      .child(div().pt(4).text_size(11.5).text_color(t.dim)
        .child("Recorded on this machine only. The gateway id prefixes every model id; the endpoint is yours to assert — copy it from the server's Gateway → Connect page (a bare host gets the gateway's :3425)."))
      // The fields scroll when they don't fit (zoom, long hints); the
      // footer stays pinned — a dialog whose buttons clip is a dialog you
      // cannot dismiss. The refusal note sits OUTSIDE the scroll region:
      // the region shrinks to make room, so the error is always readable
      // and never scrolled out of sight.
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .child(field("id", "gateway id", "a short slug — lowercase letters, digits, dashes; reusing an existing id updates that profile"))
        .child(field("name", "display name (optional)", ""))
        .child(field("endpoint", "endpoint", "a bare host speaks http:// — prefix https:// (or run a tunnel) when this crosses an untrusted network"))
        .child(field("adminKey", "admin key", "an admin gateway key — loopback endpoints pass with level local (magpie gateway-key admin <key-name> local), other machines need any — <key-name> is the name you gave the key when minting it; reads the gateway only"))
        .child(field("launchKey", "launch key", "a regular enabled gateway key — launches use this, never the admin key; on a loopback endpoint (this machine) no launch key is needed — leave empty and “magpie”, the gateway's own placeholder, is stored")))
      // The local-gateway hint (C2): shown only while a gateway answers on
      // this machine's default address AND no recorded profile already speaks
      // it (the decision suppresses every loopback spelling of the address).
      // Clicking fills an EMPTY endpoint only — a half-typed one is never
      // overwritten; the hint stays as a reminder either way.
      .when(this.cLocalGateway && localGatewayDecision(true, shared(POOLS) ?? {}), el => el.child(
        div().flex_none().pt(6).text_size(11.5).text_color(t.dim).cursor_pointer()
          .on_click(() => {
            if (!this.cInput.endpoint.value().trim()) this.cInput.endpoint.set_value("http://127.0.0.1:3425");
          })
          .child("a magpie gateway is answering on this machine — http://127.0.0.1:3425")))
      .when(this.cNote, el => el.child(div().flex_none().pt(6).text_size(11.5).text_color(t.blocked).child(this.cNote)))
      .child(h_flex().pt(10).flex_none().gap(8).justify_end()
        .child(h_flex().id("pc-cancel").h(28).px(12).items_center().rounded(8).border_1().border_color(t.input).bg(t.raised).cursor_pointer()
          .on_click(() => closeOverlay(p.overlay)).child(div().text_size(11.5).child("Cancel")))
        .child(h_flex().id("pc-save").h(28).px(12).items_center().rounded(8).border_1().border_color(t.solid).bg(t.solid).text_color(t.solid_foreground).cursor_pointer()
          .on_click((_e, cx) => save(cx)).child(div().text_size(11.5).child("Save"))));
  }

  /// The T3 gate dialog: this space's machine runs Windows; provider launches
  /// need the not-yet-built Windows recipes. Plain agent rows still work.
  windowsDialog() {
    const t = theme();
    const p = props() ?? {};
    const name = this.wName === "" ? "this machine" : this.wName;
    return v_flex().id("windows-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).gap(2).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Windows machine"))
        .child(this.escChip(p)))
      .child(div().pt(8).text_size(12.3)
        .child("This space runs on " + name + ". Provider launches use env, bash and /dev/shm — the Windows recipes are not built yet."))
      .child(div().pt(8).text_size(11.5).text_color(t.dim)
        .child("Plain agent rows still work. Reading this machine's database works too — launch from another machine's space to use its providers."))
      .child(h_flex().pt(16).gap(8).justify_end()
        .child(h_flex().id("wd-ok").h(28).px(12).items_center().rounded(8)
          .border_1().border_color(t.solid).bg(t.solid).text_color(t.solid_foreground).cursor_pointer()
          .on_click(() => closeOverlay(p.overlay)).child(div().text_size(11.5).child("OK"))));
  }

  /// The stage button row (T12): one click stages the focused session.
  /// Always available — restaging just picks the session now in focus.
  moveRow() {
    const t = theme();
    // While a transfer runs the row is inert: one copy at a time, and the
    // card below is the run's whole UI.
    const lock = !!this.move?.busy;
    return h_flex().id("moverow").h(26).px(6).gap(8).items_center().rounded(6)
      .when(!lock, el => el.hover(s => s.bg(t.raised)).cursor_pointer())
      .on_click((_e, cx) => this.startMove(cx))
      // The feature's entry point: the header's own size and color, caps,
      // and a solid green Stage chip (the from-radio's green) — a meta-row
      // at 10.5 dim measured as too easy to miss.
      .child(div().text_size(12.5).child("COPY SESSION"))
      .child(div().flex_1())
      .child(h_flex().id("move-stage").h(18).px(7).items_center().rounded(6)
        .bg("#15803d")
        .child(div().text_size(11).text_color("#ffffff").child("STAGE ›")));
  }

  /// The tab-bar toggle pill: one click shows or hides the docked panel. The
  /// layout node's own hidden flag is the state — the same node the panel's
  /// close button hides — so the two controls always agree and open/closed
  /// survives restarts (the skillshare pattern; our node is discovered rather
  /// than contracted by id). Inert when the layout doesn't mount the panel.
  toggleBar() {
    const t = theme();
    const target = panelTarget();
    const on = Boolean(target && !target.hidden);
    return h_flex().size_full().pl(6).pr(10).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("panel-toggle").h(26).px(9).items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).cursor_pointer()
        .on_click(() => { if (target) run("layout.toggle", { id: target.id }); })
        .child("Providers"));
  }

  /// The header's close ×: hides the panel's layout node. Drawn only when a
  /// toggle block exists to bring the panel back (closable above): a layout
  /// without the pill keeps the panel permanently shown rather than closable
  /// with no visible way back.
  closeChip(t, target) {
    return h_flex().id("close").size(20).flex_none().items_center().justify_center().rounded(6)
      .text_size(11).text_color(t.dim).cursor_pointer()
      .hover(s => s.bg(t.selected))
      .on_click(() => run("layout.hide", { id: target.id }))
      .child("✕");
  }

  render(cx) {
    // the gateway view follows the space: its data is machine-independent
    // (reads exec on the panel host), so a machine drift re-reads on its own
    // — which is also what shows and clears the channel note. The cc-switch
    // view keeps the manual refresh (Pass 33: the shown list stays from its
    // source machine so carries and borrows stay possible).
    if (!this.isToggle && !this.dialog && this.source === "magpie" && !this.autoRefreshing
      && (spaces().find(s => s.active)?.machine ?? "") !== this.refreshedMachine) {
      this.autoRefreshing = true;
      cx.spawn(async cx2 => {
        try { this.refresh(cx2); } finally { this.autoRefreshing = false; cx2.notify(); }
      });
    }
    if (this.isToggle) return this.toggleBar();
    if (this.dialog) return props()?.mode === "windows" ? this.windowsDialog()
      : props()?.mode === "borrow" ? this.borrowDialog()
      : props()?.mode === "provision" ? this.provisionDialog()
      : props()?.mode === "connect" ? this.connectDialog()
      : props()?.mode === "mcp" ? this.mcpDialog()
      : props()?.mode === "move" ? this.moveDialog()
      : props()?.mode === "moved" ? this.movedDialog()
      : this.argsDialog();
    const t = theme();
    const unix = window()?.platform !== "windows";
    // Re-read when the panel comes back from hidden (the toggle reopened it):
    // cached rows render at once either way; the reveal is the one moment a
    // stale cache would otherwise sit on screen unchallenged.
    const target = panelTarget();
    // The ✕ needs its way back: draw it only when a toggle block exists in
    // the layout to reopen the panel (see hasToggle). Target null → nothing
    // to close anyway.
    const closable = Boolean(target && hasToggle());
    const shownNow = Boolean(target && !target.hidden);
    if (shownNow && this.wasHidden === true && !checking()) later(cx, cx2 => this.refresh(cx2));
    this.wasHidden = !shownNow;
    // The copy dialog is another mod instance: when it clears the staged
    // move via setShared, only a re-read here retires this panel's card —
    // init alone would leave it armed on screen until a restart.
    this.move = shared(MOVE);
    // A connect (or forget) from any instance lands in shared state; the
    // pool set or this machine's source record changing shape is this
    // panel's cue to re-read — init alone would leave a stale view on
    // screen (the staged-move pattern, T12).
    const machine = spaces().find(s => s.active)?.machine ?? "";
    const sig = JSON.stringify([Object.keys(poolProfiles()).sort(), (shared(SOURCE) ?? {})[spaces().find(s => s.active)?.machine ?? ""] ?? null]);
    if (this.srcSig !== undefined && this.srcSig !== sig && !checking()) later(cx, cx2 => this.refresh(cx2));
    this.srcSig = sig;
    return v_flex().id("provider-menu").size_full().bg(t.surface).p(6).gap(2).text_size(12.5)
      // Two header rows (2026-12-08 ruling): the title row carries no source
      // wording at all — the source tabs below own it. At the panel's 280px
      // the single-row header overflowed once the pool chip joined it.
      .child(h_flex().id("header").px(6).py(4).gap(6).items_center()
        .child(div().font_semibold().child("Providers"))
        .child(div().flex_1())
        .when(this.source !== "magpie", el => el.child(h_flex().id("refresh").h(20).px(7).gap(4).items_center().rounded(6)
          .border_1().border_color(t.input).bg(t.raised).cursor_pointer()
          .hover(s => s.bg(t.selected))
          .on_click((_e, cx) => this.refresh(cx))
          .child(div().text_size(11).child("↻"))
          .child(div().text_size(10).text_color(t.dim).child(this.srcLabel()))))
        .when(closable, el => el.child(this.closeChip(t, target))))
      .child(this.sourceTabs())
      .child(this.argsRow())
      .child(this.rcRow())
      .when(this.source !== "magpie", el => el.child(this.mcpRow()))
      .when(this.source !== "magpie", el => el.child(this.hooksRow()))
      .when(this.source === "magpie", el => el.child(this.poolRow()))
      .when(!this.note && this.channelNote,
        el => el.child(div().px(6).text_size(10.5).text_color(t.dim).child(this.channelNote)))
      .when(!unix, el => el.child(div().flex_1().px(6).py(8).text_color(t.dim)
        .child("Windows lands in Phase 2 (test T3).")))
      .when(unix && this.note, el => el.child(div().flex_1().px(6).py(8).text_color(t.dim).child(this.hint())))
      // The empty view covers C4's two stories: nothing recorded anywhere,
      // or recorded but not visible on THIS machine (poolEmpty tells the two
      // apart); the list complement keys the same visible count, so a
      // machine with only a hidden local gateway never renders a blank list.
      .when(unix && !this.note && this.source === "magpie" && Object.keys(visiblePoolProfiles(machine)).length === 0,
        el => el.child(this.poolEmpty()))
      .when(unix && !this.note && !(this.source === "magpie" && Object.keys(visiblePoolProfiles(machine)).length === 0),
        el => el.child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar()
          .children(Object.keys(HARNESS).map(app => this.section(app)))))
      .when(this.notice, el => el.child(div().px(6).py(6).text_color(t.dim)
        .child(this.notice)))
      // A launch failure is an error — the blocked color, not the dim gray
      // a success notice uses (the two were indistinguishable before).
      .when(this.launchNote, el => el.child(div().px(6).py(6).text_color(t.blocked)
        .child("Launch failed: " + this.launchNote)))
      // The move entry rides the panel's bottom edge — it has nothing to do
      // with the args/rc/mcp rows above. A staged move's card docks below
      // it at the very bottom, pushing the row up when it appears.
      .child(this.moveRow())
      .when(this.move, el => el.child(this.moveCard()));
  }
}
