# herdr-provider-menu

**English** | [简体中文](README.zh-CN.md)

- [Herdr](https://github.com/herdrdev/herdr-app) integrates with [cc-switch](https://github.com/farion1231/cc-switch);
- Or connect a [magpie](https://github.com/yetone/magpie) gateway and its providers and routing groups become launch cards — catalog-true model pins and /model lineups, and machines can be brought onto the gateway from the same click;
- When a session can’t continue locally, copy it to a remote machine to keep going.

Start Claude Code and Codex in [Herdr](https://github.com/herdrdev/herdr-app) with a provider identity from [cc-switch](https://github.com/farion1231/cc-switch). Each terminal uses one provider. Terminals running side by side do not affect each other. The global configuration stays untouched. One terminal can run DeepSeek while the one next to it runs Kimi. A session can also be copied to another machine with its workspace (regenerables stay behind) and resumed there under any provider of that harness the mod can launch. The panel can also take its providers from a magpie gateway: a click on a gateway card starts the session against the gateway with the gateway's own model spelling, the session's /model lists the gateway's real models with the clicked card pinned first, and every model compacts at the context window the gateway declares — the per-provider and per-model windows you set in magpie included. Machines that are not on the gateway yet can be brought on from the same click (the official installer behind an explicit yes/no, or a direct launch for this once); the agent starts as soon as the join lands.

Claude Code and Codex are verified in the sandbox and on real machines (macOS and Linux), including cross-machine launches; the gateway source is verified on real machines, both harnesses. Session copies are verified end to end on real machines for Claude Code; the codex side is rig-verified and its resume argument matches codex 0.172.0's documented form (`resume <id> <prompt>`); a real-codex round is still pending. Windows is not supported yet. [DESIGN.md](DESIGN.md) explains how the mod works, its decisions, and its security posture. [REVIEW.md](REVIEW.md) records the verification.

<p><img src="agent-menu/preview.png" width="258" alt="The + menu with gateway sections"></p>

<p><img src="provider-menu/preview.png" width="403" alt="The docked provider panel on a magpie gateway"></p>

The repo holds two packages, each listed on herdr.dev/mods with its own recipe and preview: `agent-menu/` (the `+` popup, two mods) and `provider-menu/` (the docked panel).

## Requirements

- Herdr, the desktop app. This is a Herdr mod, not a standalone app.
- cc-switch, with providers configured in it — OR a magpie gateway as the identity source (the two are alternatives; the panel picks per machine). cc-switch stays the only place to edit its providers; a magpie server is set up on your side (the mod verifies the endpoint you give it, it never configures networks).
- sqlite3 on each machine that shows a cc-switch menu, and `curl` on the machine running the panel (gateway views read through it — the gateway admin key never transits the browsed machine). macOS ships sqlite3; on Linux run `sudo apt install sqlite3`. On macOS (no `/dev/shm`) every secret — gateway reads, agent launches, joining the gateway — travels via a transient per-user file (0600, removed as soon as it is used) instead of a RAM file; the panel says so, and the panel asks before a cross-machine launch onto such a machine (the agent-menu's direct clicks plant the same file without an ask).
- The CLIs themselves. Install `claude` and `codex` on the machines where they run.

## Install

Run this on the GUI machine, the machine that shows the Herdr window:

```sh
git clone --branch v0.7.0 --depth 1 https://github.com/maskshell/herdr-provider-menu && cd herdr-provider-menu
sh scripts/p1-install.sh    # mods in, a main clone named after you built, the panel docked (idempotent)
```

Then quit Herdr completely and open it again (the script switches you there when Herdr cannot be driven live). The tab-bar `+` opens the menu. The Claude Code and Codex rows expand into the cc-switch providers of that machine. Each entry is one explicit identity. The digit key on a row still starts the CLI as-is.

Installing from herdr.dev/mods instead of a checkout works too: copy each package's `mods/*` into `~/.config/herdr-app/mods/` (the recipe files describe the few extra steps, such as the `+` wiring and the panel's layout block).

### The side panel

The panel docks into personal layouts at 280px and gives:

- The cc-switch providers of each harness, in stacked sections with exactly one open: clicking a harness header opens it and closes the others, so the same list never stacks twice (the gateway view's card list is harness-independent — the headers switch the launch leg).
- A close ✕ in the header and a "Providers" pill in the tab bar: the panel hides and comes back, and the state survives restarts. A key does the same (`alt-p`; `cmd-shift-b` on macOS — `alt` is the option key there and ⌥P types π).
- An `args` row per machine: persistent extra parameters, for example `--allow-dangerously-skip-permissions`. The mod itself adds no parameter. The recorded row is the only way one enters a launch.
- An `rc profile` row per machine: run launches through the shell profile, so shell aliases and functions apply. Off by default.
- An `mcp` row per machine: cross-machine launches also carry the MCP servers cc-switch has enabled here for that agent — Claude and Codex keep their own sets, and `only mine` makes the session use just the carried set. Same-machine launches never carry; the machine's own cc-switch has already written its set into the live config.
- A `hooks` row under the `mcp` one, the same switch at the row's right edge (off by default): a cross-machine launch strips the card's own hooks from the settings blob — they point at this machine's files and would only dangle on the target. Turn it on to carry them as-is.
- Every cross-machine launch runs a carry path audit (advisory, never blocking): carried paths are classified and checked for existence on both ends, and anything missing on the target is named in the panel notice and the borrow dialog — env values only ever appear as key names, never values. The `?` carry-over dialog shows the live preview of what each harness would take.
- A `COPY SESSION  STAGE ›` row at the very bottom: stage the focused Claude Code or Codex session, then copy — or delta-update — the session's workspace to a directory on another machine (regenerables stay behind) and resume it there under any provider of that harness the mod can launch.

The panel keeps the machine it last refreshed from. The refresh button shows the machine the shown lists came from and re-reads the active space's machine.

Codex providers also launch on machines whose live `config.toml` keeps a cc-switch catalog pointer (`model_catalog_json`): the launcher synthesizes a single-model catalog for the provider's pinned model, stages it under `$TMPDIR` before the terminal spawns, and points `-c model_catalog_json` at it. An official model name mirrors the launch machine's own `codex debug models --bundled` entry with the mutations cc-switch applies for third-party endpoints, when that probe succeeds; anything else — an unknown name or a failed probe — gets a neutral vendored entry, and the panel notes when that happened. The current provider of the machine the shown lists came from skips the live-config checks when the launch lands on that same machine — the same pass cc-switch's own terminal gives it. Outside that same-machine pass, still refused — among others — a provider with a selected cc-switch profile, a `model_auto_compact_token_limit` override, and — cross-machine only — a provider whose own config carries a catalog pointer (the path would dangle on the target). (Verified in the sandbox against a real codex 0.172.0; the real-machine round is next.)

`p1-install.sh` installs it together with the menu, docks a `provider-menu-panel` block into every personal layout, and builds a clone of Herdr's shipped `main` — shown as "Herdr" in Settings; the internal name is unchanged — named after you (`main-<username>`). The tab bar becomes the package's fork with the reopen pill beside it: `provider-menu-tabs` on the 0.1.20+ sheet shape, `my-tabs` on the pre-0.1.20 shape; the panel docks alongside (as its own column on the sheet shape). Every run also re-resolves the clone's recorded lineage against what the current Herdr ships — a factory rename or factory-main drift is named with the way out; the clone stays yours either way. No layout file ships in this repo and nothing is copied by hand. The same toggle is bound to a key (`alt-p`; `cmd-shift-b` on macOS) in every layout the panel is docked into; Herdr reloads key bindings live. Want the menu only? Delete the block from your layout, or hide it with the key or `layout.toggle {id: "provider-menu-panel"}`.

The rc mode turns the launch into a command string under `bash -[l]ic`. The profile runs first, so aliases and functions both apply. A plain launch runs the argv directly, without a shell parse; aliases never expand there. Parameters and dynamic environment variables can therefore live in the profile instead of this mod. For example, either form works:

```sh
alias claude='workspaceFolder="$(pwd)" command claude --dangerously-skip-permissions'

claude() {
  workspaceFolder="$(pwd)" command claude --dangerously-skip-permissions "$@"
}
```

(`command` keeps the alias or the function from calling itself.)

### Copying a session to another machine

The row at the panel's bottom stages the focused agent session for a copy (a same-machine copy works the same way):

1. Focus a Claude Code or Codex terminal and click `STAGE ›`. The card names the source machine and the session's workspace.
2. Switch to a space on the target machine, open a shell there, and `cd` into an empty directory (a first copy) or the directory an earlier copy made (an update).
3. Pick that directory from the card's list, arm the checkbox (it reads `Update the session and workspace above` on an update target), and click a provider of the same harness. The workspace travels as a verified snapshot, sized for a project rather than a monorepo — regenerables (`node_modules`, `target`, `.venv`, …) stay behind and reinstall on demand, every other regular file crosses, including `.env` files and credentials (symlinks are skipped in v1; the confirm dialog names what crosses) — the transcript lands where the target's CLI looks for it, and the session resumes under the clicked provider's identity, with a first message you can edit in the confirm dialog.
4. A modal then decides the source's fate: keep it (it may drift from the copy) or stop its tab. Esc counts as keep.

Both ends carry a `.herdr-migrated` marker after a copy — the source workspace gains one too. Later copies onto the target update by delta, deletions included; the target's own edits are overwritten by the next copy (a target is a parking spot, by design), drift is counted and warned about before the run (the dialog says so when it cannot count), and everything is re-hashed on the target after the transfer. `Cancel` stops a run and sweeps the temporary pack files off both machines — a first copy stopped mid-run leaves the target unmarked, so empty it before retrying, while an interrupted update retries as-is; the card's red `Clear` drops the staging itself.

### Headless machines

A headless machine runs only core and the CLIs. Install nothing on it. The menu reads that machine's own `~/.cc-switch/cc-switch.db` when it opens. Bringing the database to that machine is the user's job. Use cc-switch's own sync, WebDAV, or configure the providers from a machine with the cc-switch GUI.

A headless machine can also run without its own database. Refresh the panel while the GUI machine's space is active, switch to the headless space, and click a provider there. The identity travels via the handoff file — the recorded command keeps only its path. The panel keeps the machine it last refreshed from; launches land in the active space. To use the headless machine's own database, switch to its space and refresh.

## Update

```sh
git fetch --tags
git checkout v0.7.0    # the release tag you are updating to
sh scripts/p1-install.sh
```

After a Herdr update this is enough for the menu, the panel, your clone layout and the toggle key: the script creates your clone **once** (`main-<username>`; an earlier `main-providers` is renamed to it, tweaks kept) and from then on treats it as yours — your edits survive re-runs; refresh it by deleting the file and re-running (the same contract as the my-tabs fork). Layouts with their own look (a win98 clone, say) are skipped: the panel targets the main window. It never touches Herdr's own layout files (an edited shipped file is moved aside by the app as `<name>-edited(-N)` copies). In `keys.json` it only ever adds the toggle binding: a binding of yours at that key stays, and a file Herdr cannot load is left as it is and named — fix the error and run the script again. `my-tabs` is a fork of the shipped tab bar, so stock tab-bar changes do not appear in it until the fork is refreshed: re-clone `tabs` as `my-tabs`, re-apply the one-line `+` change (see [agent-menu/RECIPE.md](agent-menu/RECIPE.md)), run the script again, restart Herdr.

## Uninstall

```sh
rm -rf ~/.config/herdr-app/mods/agent-menu ~/.config/herdr-app/mods/my-tabs ~/.config/herdr-app/mods/provider-menu
herdr-app do layout.switch '{"name":"main"}'
```

These commands return to the shipped layout. Delete the personal layout file under `~/.config/herdr-app/layouts/` when it is no longer wanted. The recorded `args` and `rc profile` values stay in Herdr's shared state. They do nothing once the mods are gone. Also remove the `alt-p` binding (`cmd-shift-b` on macOS) the script added under the `layout:<name>` section in `~/.config/herdr-app/keys.json`. A personal layout kept on disk still carries the panel and toggle blocks and its wrapped tab bar; delete the file, or remove those two nodes and unwrap the tab bar, to clean it fully.

## The magpie gateway source

A machine's provider menu can come from a magpie gateway instead of cc-switch. Connect once through the panel's `＋ gateway` chip (the cc-switch/magpie source tabs sit under the header and are always visible — the magpie entry never hides): the gateway's id, its endpoint (copied from the server's Gateway → Connect page — the network route between the machines is your setup; VPN, tunnel or LAN all work, the mod only verifies what you asserted), and two keys made on the server — an admin `any` gateway key for reading the gateway, and a regular launch gateway key for starting agents (never launch with the admin key). The gateway's providers and routing groups then appear as cards in both panels; on a machine without a magpie client, clicking a gateway card offers to install the client and add this gateway (additive — gateways already on the machine stay) or to launch direct for this once. The install-or-direct choice is remembered per machine and a chip on the card forgets it; the install terminal prints the exact command and asks before running anything, joining twice reads as success, and the terminal ends by starting the agent. Launches are catalog-true: the session starts pinned to the card's model spelled the way the targeted leg answers, /model lists the gateway's models with the pin first (the built-in names are replaced — they would 404 behind the gateway), and the launch carries each model's declared context window and reply cap off the gateway's catalog — the per-provider, per-model and per-agent windows you set in magpie ride along — so the client compacts at the declared window instead of assuming one. With several gateways connected, the agent menu sections its provider cards by gateway. Full details: [provider-menu/RECIPE.md](provider-menu/RECIPE.md), the gateway view section.

## Limits

- Windows is not supported as the GUI machine or as a launch target yet: the launch commands use `env`, `bash`, and `/dev/shm` (Windows recipes are pending); launching from a Windows space shows an explanation dialog. A Windows machine works as a cc-switch database source — reading its cc-switch.db only needs sqlite3 there.
- Some providers work only through cc-switch itself: official OAuth accounts, and formats that need the local router. They appear grey, with the reason. The mod never launches them.
- The mod never adds `--dangerously-skip-permissions` or any other flag by itself. A flag enters a launch only through the recorded `args` row.
- Credentials reach the CLI through a handoff file, never the command line: an exec plants the secret in a 0600 file — under `/dev/shm` where the machine has it, otherwise a transient per-user temp file (macOS) that is removed as soon as the terminal reads it — and the recorded command keeps only the file's path. A first cross-machine launch onto a machine without a RAM channel asks for confirmation per machine pair (the copy-session dialog carries the same channel disclosure instead of a second ask). DESIGN.md §6 has the details.
- Environment keys that exist only in the live settings file (`~/.claude/settings.json`) are blocked on each launch. Put tuning keys such as `CLAUDE_CODE_*` on each provider in cc-switch, not only in the live file.
- Carried MCP definitions can hold tokens in their env. They travel the same handoff as credentials — the RAM channel where the machine has one, otherwise the transient per-user file (the cross-machine dialog asks first); the definitions sit on the launched process's command line for as long as it lives. On the target the carried set merges with the machine's own definitions — on the same name, the carried one wins for that session.
- A session copy writes the workspace's files to the target machine's disk — `.env` files and credentials included; the staged pack and the placed transcript are written 0600, and the confirm dialog names the rest before the run. The launch credential channels above do not cover workspace contents, and the transfer's chunks ride exec command lines, so file contents are briefly visible in the receiving machine's process list while the copy runs.
- On a headless machine the database is the user's job. `scripts/seed-cc-switch-db.py` is a verification tool, not a provisioning path.

## Further reading

- [README.zh-CN.md](README.zh-CN.md), the same manual in Chinese.
- [agent-menu/RECIPE.md](agent-menu/RECIPE.md) and [provider-menu/RECIPE.md](provider-menu/RECIPE.md): the two packages as they appear on herdr.dev/mods.
- [DESIGN.md](DESIGN.md): architecture, launch recipes, security, tests, and the scripts reference.
- [REVIEW.md](REVIEW.md): the verification log. The evidence sits in `evidence/`.
- [LICENSE](LICENSE), MIT.
