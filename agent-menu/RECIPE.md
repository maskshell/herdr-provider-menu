# Agent menu with cc-switch identities

The tab bar's + opens the usual start menu, but the Claude Code and Codex rows each expand into the cc-switch provider cards on this machine. Picking a card starts the agent in a new tab under that identity, with the card's environment applied to that one launch — nothing is switched in cc-switch and nothing on disk changes. The plain launch (top-level digit) still starts the agent exactly as the stock menu does.

<p><img src="preview.png" width="258" alt="Agent menu with cc-switch identities"></p>

## What you see

A 250px popup over a dimmed window, the stock new-menu look: a Terminal row with its shortcut hint, the dim label "Start an agent" (11px), then agent rows 31px tall — icon, name, hint on the right. Plain agents show their digit; the harness rows (Claude Code, Codex) show `1 ▸` / `2 ▸`, which turns to `▾` while expanded. Up to two not-installed agents appear dim with "not installed". A 1px divider, then New space, New worktree…, Open worktree….

Expanding a harness grows the popup and appends indented 27px rows — this machine's provider cards for that agent, from whichever source the machine's view is set to (cc-switch by default, or a magpie gateway — the view is chosen in the panel package's Providers panel): card name, a 10px tag — "current" on cc-switch's current card, "gateway" on a gateway card — and digit hints 1-9. Cards the launcher cannot rebuild per-launch (official OAuth, routed contracts, keyless codex cards) render dim with a "cc-switch" tag instead.

## How it behaves

- Clicking a harness row toggles its submenu; one open at a time — clicking another harness swaps in the same click.
- The card list is read when the submenu opens (not when the popup opens), from the active space's machine — a cc-switch database through `sqlite3`, or the recorded magpie gateway through the Management API over `curl` on the machine running the panel — through the same source seam the panel uses; "Reading cc-switch…" shows meanwhile.
- Click a launchable card: the popup closes and a tab opens named `Claude Code (Work)` — argv built from the card (environment cleaned with `env -u`, the card's `ANTHROPIC_*` applied; codex cards carry auth + config.toml; the credential goes by /dev/shm RAM handoff when the machine has it, otherwise a transient 0600 per-user temp file — never the command line). Click a dim card: the menu stays and a note under the rows says why cc-switch itself must switch that one.
- Digits scope to the open layer: 1-9 at the top level launch the plain agent; with a submenu open they pick that card. Esc retreats one layer (submenu closes; the next Esc dismisses the popup).
- Failures are honest rows, never silence: no `sqlite3` on the machine, no `~/.cc-switch/cc-switch.db`, and a read error each get their own sentence. Gateway reads name their state the same way (unreachable / key not accepted / sharing key / Allowed addresses) with the gateway view's boundary sentence.
- Click a gateway card: a machine whose loopback gateway already serves this gateway — or whose client's provider table lists the join — launches straight away (the same endpoint duality as the panel's click); a machine not yet on the gateway gets a note pointing at the Providers panel, where the install-and-add vs direct dialog lives — the heavy provisioning is a panel surface, not a popup one.

## Built from

Three mods in this package, clones of shipped mods:

- `agent-menu` — a clone of the shipped `new-menu` (`place: "none"`), differing as described above. From `herdr`: `theme, spaces, panes, knownAgents, run, openOverlay, closeOverlay, props, window, keys, shared, setShared`; from gpui: `View, div, svg, image, h_flex, v_flex`. Calls `run("tab.new", { name, space, argv })`, `run("space.new")`, opens the worktree dialogs. Height is computed: `min(491, 167 + rows*31 + submenu*27)`.
- `provider-menu-tabs` — a clone of the shipped `sheet-tabs` (the 0.1.20+ tab bar) with the same `+` wiring as `my-tabs`, plus the panel's reopen button in the bar's right cluster: the factory's own `panelButton` helper (h 28, px 9, rounded 7, 14px icon, `t.hover` hover, `t.selected` when open) with a fifth argument — the docked `provider-menu` panel block found in the shown layout; clicking runs `layout.toggle` on it, the button hides when no panel is mounted, and the icon is this fork's `providers.svg`. The rig's fork pin states the full delta (the overlay target plus these lines); any other drift from the factory fails it. It carries the factory's `sidebar.js` unchanged; layouts built on the sheet shape name it, pre-0.1.20 layouts keep `my-tabs`.
- `my-tabs` — a frozen clone of the shipped `tabs` with one changed line: the + button runs `openOverlay({ mod: "agent-menu", kind: "popup", width: 250, height: 512 })` instead of opening the stock menu. Everything else in the tab bar is stock.
- `agent-menu` carries the same `providers.js` as the panel package (byte-identical to the provider-menu panel package's copy — the rig's first assertion enforces it): reads the machine's cc-switch database read-only via the `sqlite3` CLI or the recorded magpie gateway via the Management API, classifies each card per harness (`HARNESS = { claude, codex }`), and builds launch argv. Exports `readProviders, launchArgv, cardNote, handoffAvailable, readMcps, machineHome` plus the carry-audit family (`classifyPath, pathTokens, slotFindings, checkPaths, auditNote, hooksState, carryPreview, launchAudit, HOOKS`) and the gateway/source layer the panel package's recipe names — shared code, kept identical on purpose. Extra args and rc-profile mode (set through the provider-menu panel package) are honored here too. The carry machinery (MCP carry-over, hooks strip, path audit) exists in the twin and follows the launch's own source threading: this menu launches on the machine it read the list from, so its launches are same-machine and none of it fires — EXCEPT the one real cross window: expand the submenu on one machine, switch to a space on another, then click. There the panel's rules apply unchanged (default hooks strip; MCP carry per its switch) with no inline surface naming it — see the provider-menu panel's Carry-over dialog for the state, and the release notes for the v0.6 behavior.
- Icons: `icons/shell.svg`, `mods/workspace-chrome/branch.svg`, agent icons from `knownAgents()`.

## Watch out

- Install the mods. Without a wired tab bar, the + button opens the stock menu and nothing opens `agent-menu` — no keybinding ships for it. Two tab-bar forks ship and the installer carries both: `my-tabs` (a one-line fork of the shipped `tabs`, frozen — pre-0.1.20 layouts keep using it) and `provider-menu-tabs` (the same one-line fork of the shipped `sheet-tabs`, for layouts built on 0.1.20's factory shape). Both are `place: none` — inert until a layout names them.
- When an app update changes the stock tab bar again, the matching fork keeps the old look until re-cloned and re-patched (`my-tabs`' whole change is the overlay target in the tab-new button's callback; `provider-menu-tabs` adds the Providers button delta on top of the same).
- The installer never converts a layout's shape: a pre-0.1.20 layout keeps its structure and its `my-tabs` wiring on a 0.1.20 machine (the shipped `tabs` mod still ships there). Adopting the new factory look means deleting the layout and re-running the installer — the re-base path; there is no in-place conversion.
- Deleting a fork mod a layout references leaves that layout on Herdr's missing-mods toast; delete the layout or reinstall instead.
- A harness that is not installed renders as a plain dim row and does not expand; install the CLI first.
- Digits cover only the first nine cards; more cards still click.
- The read goes through the active space's machine: a remote space without `sqlite3` or a cc-switch database shows the failure rows, not this machine's cards.
- Cards come from the machine's view source: cc-switch's database (add a provider there, reopen the submenu) or a recorded magpie gateway (connect it in the panel package, then reopen). A gateway card's launch key travels the same handoff as every other credential — RAM where the machine has it, the transient per-user temp file otherwise.
- Codex cards on a machine whose live config keeps a `model_catalog_json` pointer launch without switching cc-switch: the shared providers.js stages a single-model catalog under `$TMPDIR` before the tab spawns and points `-c model_catalog_json` at it (the current provider skips the checks outright — the file is its own state, same as cc-switch's own terminal; a selected profile still refuses).

## Done when

- + opens the popup; the Claude Code row shows `1 ▸`; clicking it lists this machine's cc-switch cards with digits, the current card tagged "current".
- Pressing 2 with Claude Code expanded opens a tab named `Claude Code (<card 2>)` whose process carries that card's `ANTHROPIC_BASE_URL` (a stub CLI dumping argv/env proves it).
- Esc collapses the submenu; the next Esc closes the popup; 1 with no submenu open starts plain Claude Code.
- On a machine with no `~/.cc-switch/cc-switch.db` and no recorded gateway, the submenu says so instead of listing nothing.
- On a gateway-view machine, expanding Claude Code lists the gateway's providers and routing groups with the "gateway" tag, and clicking one on a connected machine opens the tab under that gateway identity (a stub CLI dumping argv proves it; the launch key never appears in the recorded command line).
- The stock rows still work: Terminal, New space, both worktree dialogs, and the tab bar's right-click menu.
