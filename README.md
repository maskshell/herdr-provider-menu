# herdr-provider-menu

**English** | [简体中文](README.zh-CN.md)

- [Herdr](https://github.com/herdrdev/herdr-app) integrates with [cc-switch](https://github.com/farion1231/cc-switch).
- Or connect a [magpie](https://github.com/yetone/magpie) gateway. Its providers and routing groups become launch cards.
- Copy a session to a remote machine when it cannot continue locally. The workspace goes with it.

Start Claude Code, Codex, Grok, and Pi in [Herdr](https://github.com/herdrdev/herdr-app). Each start uses one provider identity from [cc-switch](https://github.com/farion1231/cc-switch). Terminals run side by side. They do not affect each other. The global configuration stays untouched. One terminal can run DeepSeek. The terminal next to it can run Kimi. A session can also move to another machine with its workspace and resume there under another provider. You can also take providers from a magpie gateway. A click on a gateway card starts the session against the gateway. The session uses the gateway's own model catalog. Machines that are not on the gateway yet can join from the same click.

Claude Code and Codex are verified in the sandbox and on real machines (macOS and Linux). Grok is verified in the sandbox; its first real-machine launches are the next verification round. Pi is verified in the sandbox rig and against a local HTTP probe with the real Pi 1.10.0 CLI; its first real-machine launches are the next verification round. Cross-machine launches are verified too. The gateway source is verified on real machines, for Claude Code and Codex. Claude Code and Codex session copies are verified end to end on real machines; Grok and Pi session copy is implemented and rig-verified, with their first real-machine confirmation in the next verification round. Windows is not supported yet. [DESIGN.md](DESIGN.md) explains how the mod works, its decisions, and its security posture. [REVIEW.md](REVIEW.md) records the verification.

<p><img src="agent-menu/preview.png" width="640" alt="The + menu with gateway sections"></p>

<p><img src="provider-menu/preview.png" width="640" alt="The docked provider panel on a magpie gateway"></p>

The repo holds two packages. Each is listed on herdr.dev/mods with its own recipe and preview: `agent-menu/` (the `+` popup, two mods) and `provider-menu/` (the docked panel).

## Requirements

- Herdr, the desktop app. This is a Herdr mod, not a standalone app.
- cc-switch with providers in it, or a magpie gateway as the identity source. The two are alternatives. The panel picks one source per machine. cc-switch stays the only place to edit its providers. You set up the magpie server on your side. The mod verifies the endpoint you give it. It never configures networks.
- `sqlite3` on each machine that shows a cc-switch menu. `curl` on the machine that runs the panel (gateway views read through it). macOS ships sqlite3. On Linux, run `sudo apt install sqlite3`.
- The CLIs themselves. Install `claude`, `codex`, `grok`, and `pi` on the machines where they run.

## Install

Run this on the GUI machine — the machine that shows the Herdr window:

```sh
git clone --branch v0.9.0 --depth 1 https://github.com/maskshell/herdr-provider-menu && cd herdr-provider-menu
sh scripts/p1-install.sh    # mods in, a main clone named after you built, the panel docked (idempotent)
```

Then quit Herdr completely and open it again. The tab bar `+` opens the menu. The harness rows (Claude Code, Codex, Grok, Pi) expand into the cc-switch providers of that machine. Each entry is one explicit identity. The digit key on a row still starts the CLI as-is.

Installing from herdr.dev/mods instead of a checkout works too. Copy each package's `mods/*` into `~/.config/herdr-app/mods/`. The recipe files describe the extra steps: the `+` wiring and the panel's layout block.

### The side panel

The panel docks into personal layouts at 280px. It gives:

- The providers of each harness in stacked sections. One section is open at a time. A click on a harness header opens it and closes the others.
- A close ✕ in the header and a "Providers" pill in the tab bar. The panel hides and comes back. The state survives restarts. A key does the same (`alt-p`; `cmd-shift-b` on macOS — `alt` is the option key there and ⌥P types π).
- An `args` row per machine: persistent extra launch parameters, for example `--allow-dangerously-skip-permissions`. The mod adds no permission flag of its own; user flags enter only through this row.
- An `rc profile` row per machine: launches run through the shell profile, so shell aliases and functions apply. Off by default.
- An `mcp` row per machine: cross-machine launches also carry the MCP servers cc-switch has enabled here for that agent. Claude, Codex, and Pi keep their own sets. `only mine` makes the session use just the carried set (for Pi, a trusted project's `.pi/mcp.json` is still Pi's own to load). Same-machine launches never carry. A Pi launch also seeds the target's own live MCP servers into its scratch agent dir, so the target's set survives the scratch world.
- A `hooks` row: by default, a cross-machine launch strips the card's own hooks from the settings blob. Turn it on to carry them as-is.
- A carry path audit on every cross-machine launch. It never blocks a launch. Carried paths are checked on both machines. Missing ones are named before the launch. Env values appear as key names only, never values.
- A `COPY SESSION  STAGE ›` row at the bottom: stage the focused Claude Code, Codex, Grok, or Pi session. Then copy its workspace to another machine and resume there under any provider of that harness. Other agent terminals are refused by name; a non-agent terminal says so.

The panel keeps the machine it last refreshed from. The refresh button shows that machine. It re-reads the active space's machine.

Codex providers also launch on machines whose live config keeps a cc-switch catalog pointer. The launcher builds a small catalog for the provider on the fly and stages it before the terminal starts. Uncertain cases stay refused, with the reason. See [provider-menu/RECIPE.md](provider-menu/RECIPE.md) for the full rules.

`p1-install.sh` installs both packages. It docks a `provider-menu-panel` block into every personal layout. It builds your own clone of Herdr's shipped `main` layout (`main-<username>`). The tab bar becomes the package's fork: `provider-menu-tabs` on the 0.1.20+ shape, `my-tabs` on the older shape. Re-runs treat the clone as yours. Your edits survive. The script names any factory drift it finds. The same toggle is bound to a key (`alt-p`; `cmd-shift-b` on macOS) in every layout that carries the panel. Want the menu only? Delete the block from your layout, or press the key. The full install contract is in [provider-menu/RECIPE.md](provider-menu/RECIPE.md).

The rc mode turns a Claude Code or Codex launch into a command string under `bash -[l]ic`. The profile runs first. Aliases and functions both apply. (Grok and Pi resolve their absolute binary in the pane's own shell and spawn no inner login shell, so rc mode leaves them unchanged.) A plain launch runs the argv directly, without a shell parse. Aliases never expand there. Parameters and dynamic environment variables can live in the profile instead of this mod. Both forms work:

```sh
alias claude='workspaceFolder="$(pwd)" command claude --dangerously-skip-permissions'

claude() {
  workspaceFolder="$(pwd)" command claude --dangerously-skip-permissions "$@"
}
```

(`command` keeps the alias or the function from calling itself.)

### Copying a session to another machine

The row at the panel's bottom stages the focused agent session for a copy. A same-machine copy works the same way.

1. Focus a Claude Code, Codex, Grok, or Pi terminal. Click `STAGE ›`. The card names the source machine and the session's workspace.
2. Switch to a space on the target machine. Open a shell there. `cd` into an empty directory (a first copy) or into the directory of an earlier copy (an update).
3. Pick that directory from the card's list. Arm the checkbox. Click a provider of the same harness. The workspace travels as a verified snapshot. Regenerables stay behind. Other files cross, including `.env` files and credentials. The confirm dialog names what crosses. The transcript lands where the target's CLI looks for it. The session resumes under the clicked provider's identity. You can edit the first message in the confirm dialog.
4. A modal decides the source's fate: keep it, or stop its tab. Esc counts as keep.

Both ends carry a `.herdr-migrated` marker after a copy. Later copies onto the target update by delta, deletions included. The target's own edits are overwritten by the next copy — a target is a parking spot, by design. `Cancel` stops a run and sweeps the temporary pack files off both machines. The card's red `Clear` drops the staging itself.

### Headless machines

A headless machine runs only core and the CLIs. Install nothing on it. The menu reads that machine's own `~/.cc-switch/cc-switch.db` when it opens. Bringing the database to that machine is your job. Use cc-switch's own sync (WebDAV), or configure the providers from a machine with the cc-switch GUI.

A headless machine can also run without its own database. Refresh the panel while the GUI machine's space is active. Switch to the headless space. Click a provider there. The identity travels via the handoff file. The recorded command keeps only the file's path. To use the headless machine's own database, switch to its space and refresh.

## Update

```sh
git fetch --tags
git checkout v0.9.0    # the release tag you are updating to
sh scripts/p1-install.sh
```

After a Herdr update, run the script again. That is enough for the menu, the panel, your clone layout and the toggle key.

## Uninstall

```sh
rm -rf ~/.config/herdr-app/mods/agent-menu ~/.config/herdr-app/mods/my-tabs ~/.config/herdr-app/mods/provider-menu
herdr-app do layout.switch '{"name":"main"}'
```

These commands return to the shipped layout. Delete your personal layout file under `~/.config/herdr-app/layouts/` when it is no longer wanted. The recorded `args` and `rc profile` values stay in Herdr's shared state. They do nothing once the mods are gone. Also remove the `alt-p` binding (`cmd-shift-b` on macOS) from the `layout:<name>` section in `~/.config/herdr-app/keys.json`. A personal layout kept on disk still carries the panel and toggle blocks and its wrapped tab bar. Delete the file, or remove those nodes and unwrap the tab bar, to clean it fully.

## The magpie gateway source

A machine's provider menu can come from a magpie gateway instead of cc-switch. Connect once through the panel's `＋ gateway` chip. You enter the gateway's id, its endpoint, and the keys made on the server: an admin gateway key for reading — a local (loopback) gateway takes it at level `local`, a remote one at `any` — and a regular launch gateway key for starting agents, needed beyond loopback only (a local gateway needs no launch key; an empty field stores `magpie`, the gateway's own placeholder). Saving over a gateway id that already exists asks twice: the first save warns that the profile is replaced and the machines' remembered provision choices for it reset; the second saves. The network route between the machines is your setup (VPN, tunnel, or LAN all work). The mod verifies the endpoint you give it. When the connect dialog opens, the panel probes (keyless) whether a magpie gateway already answers on this machine's default address and offers a one-click fill of `http://127.0.0.1:3425` — only into an empty endpoint field; a daemon on a configured port is not discovered, paste it. A gateway whose endpoint addresses a loopback host (`localhost`, `127.0.0.1`, `::1`) binds to the machine Herdr runs on — other machines' magpie views hide it (chips, status line, cards).

The gateway's providers and routing groups then appear as cards in both panels. A card backed by the gateway host's own sign-in wears a `login` tag, naming the backing agent when it is not the section's own — such a card renders dim and still launches. cc-switch's official cards carry a presence-level login tag from the machine they launch on (the resolved account's email, `auth present`, `no login on device`, `not on device`, or `login unverified`) — a presence fact, never a validity claim. On a machine without a magpie client, a click on a gateway card offers to install the client and add this gateway. Or you launch direct, for this once — the dialog says so: that first launch itself goes direct, and the local gateway serves the launches after it. The choice is remembered per machine. A chip on the card forgets it.

Launches are catalog-true. The session starts pinned to a model from the gateway's own catalog. `/model` lists the gateway's models, the pinned one first. The session compacts at the context window the gateway declares — the windows you set in magpie included. With several gateways connected, the agent menu sections its provider cards by gateway.

Full details: [provider-menu/RECIPE.md](provider-menu/RECIPE.md), the gateway view section.

## Limits

- Windows is not supported as the GUI machine or as a launch target yet. The launch commands use `env`, `bash`, and `/dev/shm`. A launch from a Windows space shows an explanation dialog. A Windows machine works as a cc-switch database source. Reading its cc-switch.db only needs sqlite3 there.
- Router-only formats still work only through cc-switch itself: they appear grey, with the reason, and the mod never launches them. cc-switch's official account cards do launch — a bound card starts on its own account directory where the machine has that account, and refuses with an honest note where it does not.
- The mod never adds a permission flag such as `--dangerously-skip-permissions` by itself; user flags enter a launch only through the recorded `args` row. The argv does carry a few mod-built words: the migration-resume argv, the gateway codex overrides, the codex card's config.toml overrides, and the grok/pi scratch-config and session-store launch words.
- Credentials reach the CLI through a handoff file, never the command line. The file is 0600. It sits under `/dev/shm` where the machine has it, otherwise in a per-user temp directory (macOS). The terminal removes it as soon as it reads it. The recorded command keeps only the file's path. A first cross-machine launch onto a machine without a RAM channel asks for confirmation, per machine pair. DESIGN.md §6 has the details.
- Environment keys that exist only in the live settings file (`~/.claude/settings.json`) are blocked on each launch. Put tuning keys such as `CLAUDE_CODE_*` on each provider in cc-switch, not only in the live file.
- Carried MCP definitions can hold tokens in their env. They travel the same handoff as credentials. For Claude Code and Codex the definitions stay on the launched process's command line for its lifetime, with no record kept; for Pi they sit in the 0600 scratch `mcp.json` inside the scratch agent dir under `$TMPDIR` (until the OS cleans temp). On the target, the carried set merges with the machine's own set. On the same name, the carried one wins for that session.
- Pi launches in a fresh scratch agent directory (`PI_CODING_AGENT_DIR` under `$TMPDIR`): the card's `models.json` provider node lives there with the key as an environment reference, and the live `~/.pi/agent` extensions, skills, prompts, themes, `AGENTS.md`, and settings are not loaded. MCP servers are seeded from the target's live `mcp.json` / carried set. Keyed Pi sessions live in the mod-owned stable store `$HOME/.herdr-provider-menu/pi/sessions` (`PI_CODING_AGENT_SESSION_DIR`, 0700, sessions only), so they survive across launches and can be copied/resumed; Grok keyed sessions likewise live in `$HOME/.herdr-provider-menu/grok` (symlinked from the scratch `GROK_HOME`). Official Grok/Pi launches keep their live homes; the real `~/.grok` and `~/.pi/agent` stay untouched by keyed launches. Grok session copy supports the 2.0.15 `agent-host/sessions` layout; older `sessions/<encoded-cwd>/<id>/` directories are not discovered yet.
- A session copy writes the workspace's files to the target machine's disk, `.env` files and credentials included. The staged pack and the placed transcript are written 0600 (Grok's session directory copy includes any sqlite WAL sidecars present; a live-session snapshot is best-effort, so copy while the session is idle where possible). The confirm dialog names the rest before the run. File contents are briefly visible in the receiving machine's process list while the copy runs. Placed session payloads are size-checked at read and read back after write; a mismatch fails the copy before the session is resumed.
- On a headless machine, the database is your job. `scripts/seed-cc-switch-db.py` is a verification tool, not a provisioning path.

## Further reading

- [README.zh-CN.md](README.zh-CN.md), the same manual in Chinese.
- [agent-menu/RECIPE.md](agent-menu/RECIPE.md) and [provider-menu/RECIPE.md](provider-menu/RECIPE.md): the two packages as they appear on herdr.dev/mods.
- [DESIGN.md](DESIGN.md): architecture, launch recipes, security, tests, and the scripts reference.
- [REVIEW.md](REVIEW.md): the verification log. The evidence sits in `evidence/`.
- [LICENSE](LICENSE), MIT.
