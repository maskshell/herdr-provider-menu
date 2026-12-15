// herdr-provider-menu — Phase 1 (DESIGN.md §5.2): the cloned new-menu with a
// provider submenu on the Claude Code row. Install over a mod.clone of
// new-menu named agent-menu; providers.js travels unchanged with it.
// Differences from the shipped new-menu: the Claude row grows a ▸ and opens
// an inline submenu (this machine's cc-switch cards — every entry an explicit
// identity; the plain live-slot launch stays on the top-level digit), digits
// scope to the open layer, and Esc tries to retreat one layer (T4).
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, spaces, panes, knownAgents, run, openOverlay, closeOverlay, props, window, keys, shared, setShared } from "herdr";
import { panelRows, panelSource, poolProfiles, visiblePoolProfiles, launchArgv, launchPool, provisionState, handoffAvailable, crossSourceClass, BORROW_OK, readFailureKind, managerRefusalNote, launchAudit, auditNote, HARNESS, HARNESS_AGENTS, harnessAgent, cardNote } from "./providers.js";

// The last agents each machine reported, shown at once while knownAgents() checks again.
const KNOWN = "new-menu.agents";

function shortcut(name) {
  const k = keys().find(b => b.section === "global" && b.action === name);
  if (!k?.keys.trim()) return "";
  const mac = window()?.platform === "macos";
  const names = mac ? { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘", fn: "fn" } : { ctrl: "Ctrl", alt: "Alt", shift: "Shift", cmd: "Super", fn: "Fn" };
  const alias = { secondary: mac ? "cmd" : "ctrl", super: "cmd", win: "cmd" };
  return k.keys.trim().split(/\s+/).map(stroke => {
    const parts = stroke.split("-");
    let key = parts.pop();
    if (key === "") { key = "-"; parts.pop(); }
    const held = new Set(parts.map(m => alias[m.toLowerCase()] ?? m.toLowerCase()));
    if (/^[A-Z]$/.test(key)) held.add("shift");
    const label = key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1).toLowerCase();
    return [...Object.keys(names).filter(m => held.has(m)).map(m => names[m]), label].join(mac ? "" : "+");
  }).join(" ");
}

export default class AgentMenu extends View {
  init(_props, cx) {
    // The consent dialog (the (b) ruling, 4.1): the same mod serves the
    // popup and its own borrow dialog — a cross-machine card click from the
    // popup closes the popup and opens this, mirroring the panel's
    // borrowDialog construction (pair ask, live audit line, "Always for
    // this pair" writing the shared BORROW_OK memory).
    if ((_props ?? {}).mode === "borrow") {
      const p = _props ?? {};
      this.dialog = true;
      this.bProvider = p.provider;
      this.bApp = p.app;
      this.bSrc = typeof p.src === "string" ? p.src : "";
      this.bDst = typeof p.dst === "string" ? p.dst : "";
      this.bCross = p.cross === true;
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.bAudit = { loading: true };
      cx.spawn(async cx => {
        try { this.bAudit = { note: auditNote(await launchAudit(p.provider, this.bDst, this.bSrc, this.bApp), this.bDst) }; }
        catch (e) { this.bAudit = { error: "carry audit unavailable: " + String(e?.message ?? e) }; }
        cx.notify();
      });
      return;
    }
    const machine = spaces().find(s => s.active)?.machine;
    const where = machine ?? "";
    this.agents = shared(KNOWN)?.[where] ?? [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.sub = null;        // harness key ("claude"/"codex") while its submenu is open
    this.providers = null;  // null = reading, [] = read done
    this.sections = null;   // gateway sections (>=2 pools): [{name, at}] over this.providers
    this.note = "";         // read-error string (subList hints); refusal notes
                            // come from cardNote() — never name a method `note`
    this.launchNote = "";
    cx.spawn(async cx => {
      try {
        this.agents = await knownAgents({ on: machine });
        setShared(KNOWN, { ...shared(KNOWN), [where]: this.agents });
      }
      catch { this.failed = true; }
      cx.notify();
    });
  }

  row(id, icon, name, action, hint = "", enabled = true) {
    const t = theme();
    return h_flex().id(id).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .text_color(enabled ? t.foreground : t.dim).when(enabled, el => el.hover(s => s.bg(t.selected)))
      .on_click(() => { if (enabled) { closeOverlay(props().overlay); action(); } })
      .child(icon).child(div().flex_1().child(name)).child(div().text_size(11).text_color(t.dim).child(hint));
  }

  /// Submenu open: query THAT machine's cc-switch now (DESIGN.md §3), not at
  /// menu init — machines without cc-switch pay nothing until they ask.
  expand(cx, key) {
    const machine = spaces().find(s => s.active)?.machine ?? null;
    // The cards below come from THIS machine; the click later must source
    // from it even if the active space changed while the submenu was open
    // (Pi review: a launch-time re-read can pair X's current flag with Y's
    // live file and wrongly enable the plain branch).
    this.readMachine = machine;
    this.sub = key;
    this.providers = null;
    this.note = "";
    this.launchNote = "";
    this.src = null;  // "gateway" | "cc-switch" once the read knows its source
    cx.notify();
    cx.spawn(async cx => {
      try {
        // Several gateway pools each get a named section (the same-name
        // provider disambiguation): flat rows from the first pool only
        // would hide the rest. One pool — or a cc-switch source — keeps
        // today's flat shape. A pool that fails to read renders one
        // unavailable row under its own header instead of sinking the menu.
        const src = await panelSource(machine);
        this.src = src === "magpie" ? "gateway" : "cc-switch";
        cx.notify();
        if (src === "magpie") {
          // Hidden pools get no section (local-gateway-binding C4): the
          // machine-scoped seam, not the raw map — a loopback gateway bound
          // to another machine shows there, not here. S-3/S-4: the seam is
          // hoisted once and the filter tests OWN keys only — a user-typed
          // id like "constructor" inherits nothing into the visible set.
          const visible = visiblePoolProfiles(machine);
          const pools = Object.entries(poolProfiles()).filter(([id]) => Object.hasOwn(visible, id)); // visible is the visiblePoolProfiles(machine) read hoisted above
          if (pools.length >= 2) {
            const flat = [];
            const sections = [];
            for (const [id, p] of pools) {
              let rows;
              try { rows = await panelRows(machine, key, id); }
              catch { rows = [{ name: "unavailable", current: false, launchable: false, reason: "" }]; }
              if (!rows.length) continue;
              sections.push({ name: String(p.name ?? id), at: flat.length });
              flat.push(...rows);
            }
            this.providers = flat;
            this.sections = sections.length >= 2 ? sections : null;
            cx.notify();
            return;
          }
        }
        this.providers = await panelRows(machine, key);
        this.sections = null;
      }
      catch (e) { this.note = String(e?.message ?? e); this.sections = null; }
      cx.notify();
    });
  }

  launchProvider(p, cx) {
    const space = spaces().find(s => s.active);
    const app = this.sub;
    cx.spawn(async cx => {
      try {
        // Pool cards (magpie round T5): the same duality as the panel's
        // click, minus the heavy provisioning — a machine not on the pool
        // gets pointed at the Providers panel, where the install/direct
        // dialog lives. A connected machine launches straight away.
        if (p.kind === "pool-provider" || p.kind === "pool-group") {
          const state = await provisionState(space?.machine ?? null, p.pool_prefix);
          if (state.action !== "none") {
            this.launchNote = state.action === "blocked" ? state.detail
              : "this machine is not on gateway " + p.pool_prefix + " yet — open the Providers panel and click the card to provision it (install or direct)";
            cx.notify();
            return;
          }
          const info = {};
          const argv = await launchPool(p, [], space?.machine ?? null, app, info);
          closeOverlay(props().overlay);
          run("tab.new", { name: HARNESS[app].title + " (" + p.name + ")", space: space?.id, argv });
          return;
        }
        // src: the machine the shown cards were READ from (stashed in
        // expand), not a launch-time re-read — same-machine submenu launches
        // stay same-machine, and a space switch mid-menu degrades to the
        // honest cross-machine checks instead of a wrong plain branch.
        const src = this.readMachine ?? space?.machine ?? "";
        const dst = space?.machine ?? "";
        // The same consent gate as the panel's click (the (b) ruling, 4.1 —
        // U2 measured the popup survives the switch, so the ask lives here):
        // a cross launch with no RAM channel asks once per source→target
        // pair (the same BORROW_OK memory the panel writes), and a
        // manager-anchored payload refuses outright (D7). Official legs
        // carry nothing (providers.js's zero-carry audit), so the
        // credential-travel ask is not theirs to answer — they launch
        // straight, and a bound not-current card's rotation sentence fires
        // in launchArgv below, never dialog-blocked. The audit rides
        // info — required now; the skip here was exactly the B9 gap.
        if (src !== null && src !== dst && crossSourceClass(p, app) !== "official"
          && !((shared(BORROW_OK) ?? {})[src + ">" + dst])
          && !(await handoffAvailable(dst === "" ? null : dst))) {
          let cross = false;
          try { cross = await panelSource(dst === "" ? null : dst) === "magpie"; } catch { cross = false; }
          if (cross && crossSourceClass(p, app) === "manager") {
            this.launchNote = managerRefusalNote(src);
            cx.notify();
            return;
          }
          closeOverlay(props().overlay);
          openOverlay({ mod: "agent-menu", kind: "dialog", width: 560, height: 330,
            props: { mode: "borrow", provider: p, app, src, dst, cross } });
          return;
        }
        const info = {};
        const argv = await launchArgv(p, [], space?.machine ?? null, app, src, info);
        closeOverlay(props().overlay);
        run("tab.new", { name: HARNESS[app].title + " (" + p.name + ")", space: space?.id, argv });
      }
      catch (e) {
        this.launchNote = String(e?.message ?? e);
        cx.notify();
      }
    });
  }

  /// A submenu-harness row (Claude, Codex): click toggles the submenu instead
  /// of launching (the top-level digit still launches the plain live slot).
  /// Accordion: one submenu open at a time — clicking another harness swaps
  /// to it in the same click (collapse the open one AND open the new one).
  agentRow(a, i) {
    const t = theme();
    const open = this.sub === a.key;
    const icon = a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14);
    return h_flex().id(a.key).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .text_color(t.foreground).hover(s => s.bg(t.selected))
      .on_click((_e, cx) => {
        if (this.sub === a.key) { this.sub = null; cx.notify(); }
        else this.expand(cx, a.key);
      })
      .child(icon).child(div().flex_1().child(a.name))
      .child(div().text_size(11).text_color(t.dim).child(open ? "▾" : (i < 9 ? String(i + 1) + " ▸" : "▸")));
  }

  /// One indented submenu row (a provider). pl(33) aligns the row's text with
  /// the harness NAME above it: agent rows are px(9) + 14px icon + gap(10).
  /// dim rows explain themselves on click instead of launching. fact (§7.5)
  /// is the machine's presence-level login fact label — an extra dim tag
  /// rendered ahead of the source/current tag, empty on non-official rows.
  subRow(id, name, action, hint, tag = "", dim = false, fact = "") {
    const t = theme();
    return h_flex().id(id).h(27).pl(33).pr(9).gap(8).rounded(7).items_center().flex_none()
      .text_size(12.3).text_color(dim ? t.dim : t.foreground)
      .when(!dim, el => el.hover(s => s.bg(t.selected)))
      .on_click((_e, cx) => action(cx))
      .child(div().flex_1().child(name))
      .when(fact, el => el.child(div().text_size(10).text_color(t.dim).child(fact)))
      .child(div().text_size(10).text_color(t.dim).child(tag))
      .child(div().text_size(11).text_color(t.dim).child(hint));
  }

  /// Rows under a harness row: this machine's cc-switch cards for that app,
  /// explicit identities only — no opaque "default" row (2026-11-19: a pointer
  /// to whatever the live slot happens to be is never as clear as a named
  /// card, and the plain launch already lives on the top-level digit). Never
  /// silently empty: no cards → an honest hint row (DESIGN §4.5).
  subList() {
    const t = theme();
    const rows = [];
    // Source-aware honesty: a gateway read's failure sentence already names
    // the address, machine and detail (poolError) — render it verbatim; the
    // cc-switch kinds keep their mapped hints. User-visible copy says
    // gateway, never pool (ADR 18).
    if (this.note) {
      if (this.src !== "cc-switch") {
        rows.push(h_flex().id("sub-error").h(27).pl(33).pr(9).items_center().flex_none()
          .text_size(12.3).text_color(t.dim).child(this.note));
      }
      else {
        const kind = readFailureKind(this.note);
        const hint = kind === "sqlite3" ? "sqlite3 is missing on this machine"
          : kind === "nodb" ? "no cc-switch.db here (add a provider in cc-switch first)"
          : "could not read cc-switch";
        rows.push(h_flex().id("sub-error").h(27).pl(33).pr(9).items_center().flex_none()
          .text_size(12.3).text_color(t.dim).child(hint));
      }
    }
    else if (this.providers === null) {
      const loading = this.src === "gateway" ? "Reading gateway providers…"
        : this.src === "cc-switch" ? "Reading cc-switch…"
        : "Reading providers…";
      rows.push(h_flex().id("sub-loading").h(27).pl(33).pr(9).items_center().flex_none()
        .text_size(12.3).text_color(t.dim).child(loading));
    }
    else if (this.providers.length === 0) {
      const empty = this.src === "gateway"
        ? "No providers on the gateway yet — add one in the gateway's panel, then reopen"
        : "No providers in cc-switch yet — add one there, then reopen";
      rows.push(h_flex().id("sub-empty").h(27).pl(33).pr(9).items_center().flex_none()
        .text_size(12.3).text_color(t.dim).child(empty));
    }
    else {
      const headAt = {};
      (this.sections ?? []).forEach(sec => { headAt[sec.at] = sec.name; });
      this.providers.forEach((p, i) => {
        if (headAt[i] !== undefined)
          rows.push(h_flex().id("sec-" + i).h(22).pl(33).pr(9).items_center().flex_none()
            .text_size(10.5).text_color(t.dim).child(headAt[i]));
        const n = i < 9 ? String(i + 1) : "";
        if (p.launchable === false) {
          rows.push(this.subRow("sub-" + i, p.name, cx => {
            this.launchNote = cardNote(p, this.sub);
            cx.notify();
          }, n, this.src === "gateway" ? "gateway" : "cc-switch", true, p.loginFact?.label ?? ""));
        }
        // F-β: a foreign family-fit row dims (display only — the row still
        // launches) and its login tag names the agent whose login backs it;
        // an account riding WSL appends ·wsl. §7.5: the loginFact label is
        // the extra dim tag ahead of the source/current tag.
        else rows.push(this.subRow("sub-" + i, p.name, cx => { this.launchProvider(p, cx); }, n,
          p.kind === "pool-provider"
            ? (p.payload?.account
              ? (p.fit === "other" && p.payload?.account?.agent
                ? "login·" + p.payload.account.agent + (p.payload?.account?.WSL ? "·wsl" : "")
                : "login" + (p.payload?.account?.WSL ? "·wsl" : ""))
              : "gateway")
            : p.kind === "pool-group" ? "gateway" : p.current ? "current" : "",
          p.fit === "other",
          p.loginFact?.label ?? ""));
      });
    }
    return v_flex().id("sub").children(rows);
  }

  /// The cross-machine launch confirmation — the panel's borrowDialog
  /// construction mirrored (Pass 35/36 wording, the live audit line, the
  /// shared pair memory). The launch happens BEFORE this overlay closes:
  /// spawning on a closed overlay's context would be torn down with it
  /// (first await never resumes — Pass 42).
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
          run("tab.new", { name: HARNESS[this.bApp].title + " (" + this.bProvider.name + ")", space: space?.id, argv });
          // No note write after the close (the panel's D8-amended decision):
          // the dialog's own audit line disclosed the carry before the
          // confirm, which is the better point anyway.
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
    return v_flex().id("menu-borrow-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).gap(2).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Cross-machine launch"))
        .child(div().text_size(11).text_color(t.dim).cursor_pointer().hover(s => s.bg(t.raised))
          .on_click(() => closeOverlay(p.overlay)).child("Esc")))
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
        .child(btn("mbd-cancel", "Cancel", false, cx => closeOverlay(p.overlay)))
        .child(btn("mbd-always", "Always for this pair", false, always))
        .child(btn("mbd-proceed", "Proceed", true, go)));
  }

  render() {
    if (this.dialog) return this.borrowDialog();
    const t = theme();
    const space = spaces().find(s => s.active);
    // One CLI, one row: a harness's SECONDARY agent-table entries (cursor is
    // the compat entry of the grok family) hide only while the family's
    // merged view is actually installed — the surviving row then wears the
    // pick entry's face (the name, icon and run command of the entry this
    // machine really has) and carries the providers submenu. When nothing in
    // the family is installed, the app's own rows render as shipped: honest
    // "not installed" hints, and a working direct launch for any entry the
    // machine does have.
    const secondaryOf = key => Object.entries(HARNESS_AGENTS).find(([, keys]) => keys.includes(key) && keys[0] !== key);
    const hidden = a => {
      const m = secondaryOf(a.key);
      return m ? harnessAgent(m[0], this.agents)?.installed === true : false;
    };
    // A row is usable when its own entry is installed OR the family's merged
    // view is (a cursor-only machine's grok row launches through the cursor
    // entry) — the digit list and the not-installed tail split on the same
    // predicate, so the on-screen digit hints and the keydown lookup agree.
    const usable = a => {
      const m = a.key in HARNESS ? harnessAgent(a.key, this.agents) : null;
      return m ? m.installed : a.installed;
    };
    const installed = this.agents.filter(a => usable(a) && !hidden(a));
    const choices = this.failed ? installed : [...installed, ...this.agents.filter(a => !usable(a) && !hidden(a)).slice(0, 2)];
    const subRows = this.note || this.providers === null || (this.providers?.length ?? 0) === 0 ? 1 : this.providers.length + (this.sections?.length ?? 0);
    const extra = this.sub ? 27 * subRows + (this.launchNote ? 44 : 0) : 0;
    return v_flex().min_h(0).w_full().h(Math.min(491, 167 + Math.max(1, choices.length + (this.failed ? 1 : 0)) * 31 + extra)).bg(t.popover).p(5).text_size(12.8)
      .id("agent-menu").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        if (e.key === "escape") {
          // T4: try to retreat one layer only; closed state falls through to
          // the app's Esc (overlay.close) and dismisses the menu.
          if (this.sub) { this.sub = null; this.launchNote = ""; cx.notify(); cx.stop_propagation(); }
          return;
        }
        if (!/^[1-9]$/.test(e.key)) return;
        const n = Number(e.key);
        if (this.sub) {
          // Digits scope to the open submenu: 1.. = providers.
          const pick = (this.providers ?? [])[n - 1];
          if (!pick) return;
          if (pick.launchable === false) {
            this.launchNote = cardNote(pick, this.sub);
            cx.notify();
          }
          else this.launchProvider(pick, cx);
          return;
        }
        const agent = installed[n - 1];
        if (!agent) return;
        // The family row launches the pick entry's command (a cursor-only
        // machine starts `agent`, not the missing `grok`) under its name.
        const m = agent.key in HARNESS ? harnessAgent(agent.key, this.agents) : null;
        const launch = m?.pick ?? agent;
        closeOverlay(props().overlay);
        run("tab.new", { name: launch.name, space: space?.id, argv: launch.run });
      })
      .child(this.row("terminal", svg("icons/shell.svg").size(14), "Terminal", () => run("tab.new", { space: space?.id }), shortcut("tab.new")))
      .child(div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child("Start an agent"))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .children(choices.flatMap((a, i) => {
          const m = a.key in HARNESS ? harnessAgent(a.key, this.agents) : null;
          if (!m?.installed)
            return [this.row(a.key, a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14), a.name,
              () => run("tab.new", { name: a.name, space: space?.id, argv: a.run }), a.installed ? (i < 9 ? String(i + 1) : "") : "not installed", a.installed)];
          return [this.agentRow({ ...(m.pick ?? a), key: a.key }, i), ...(this.sub === a.key ? [this.subList()] : [])];
        }))
        .when(this.launchNote, el => el.child(div().id("launch-note").px(9).py(4).text_size(11.5).text_color(t.blocked).child(this.launchNote)))
        .when(this.failed || this.agents.length === 0, el => el.child(div().px(9).py(6).text_color(t.dim).child(this.failed ? "Could not check installed agents" : "Checking installed agents…"))))
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(this.row("space", div().w(14).child("+"), "New space", () => run("space.new"), shortcut("space.new")))
      .child(this.row("worktree", svg("mods/workspace-chrome/branch.svg").size(14), "New worktree…", () => openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "new" } }), "", Boolean(space)))
      .child(this.row("worktree-open", svg("mods/workspace-chrome/branch.svg").size(14), "Open worktree…", () => openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "open" } }), "", Boolean(space)));
  }
}
