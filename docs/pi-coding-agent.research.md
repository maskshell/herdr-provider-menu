# Pi coding agent — fit-gate research

Question (2026-12-15): can herdr-provider-menu carry Pi (the `pi` coding agent CLI, package
`@earendil-works/pi-coding-agent`) as a harness leg — per-launch identity without touching the
user's live `~/.pi/agent`, plus the gateway pool leg and per-launch MCP carry?

Method: source/doc read of the installed Pi 1.10.0 release package (every claim carries a
package file:line quote), cc-switch source read for the card shape (the bus that supplies Pi
rows), and a zero-quota local-HTTP-probe spike (no real provider quota; dummy keys only). No
web sources. The installed package path abbreviates the release root
`~/.pi/agent/install/releases/1.10.0/node_modules/@earendil-works/pi-coding-agent/` as `<pkg>/`.

Pinned trees: Pi `@earendil-works/pi-coding-agent` **1.10.0** (managed install under
`~/.pi/agent/install/releases/1.10.0`, `package.json` version 1.10.0; launcher
`~/.pi/agent/bin/pi` → release `node_modules/.bin/pi`); cc-switch `3f1e6f309c6e`;
herdr-provider-menu @ `504e21e`. Spike date 2026-12-15, Linux x86_64, Node v26.14.0 (the Pi
managed install's node runtime, `~/.local/share/pi-node/current/bin`).

---

## Fit gate — seven criteria (answers)

| # | criterion | Pi 1.10.0 answer |
|---|---|---|
| 1 | per-launch identity surface | **yes**: `--agent-dir <dir>` / `PI_CODING_AGENT_DIR` moves the whole config directory (settings, auth, models, resources, default session storage) for one invocation (`<pkg>/docs/cli.md:100-101`, `docs/environment-variables.md:81`, `docs/configuration.md:9`); `models.json` defines custom providers with `baseUrl`, `api`, `apiKey` (`$NAME` env interpolation or `!command`), `models[]` (`docs/models.md:49-65`, `docs/models-configuration.md:11-22,29-57`); `--provider <name> --model <pattern>` pins provider+model (`docs/cli.md:65-68`); `--api-key` exists (`docs/cli.md:69-70`) but the mod does not use it (argv secret rule, ADR 20) — `models.json`'s env-interpolated `apiKey` is the env channel. Measured: a scratch `PI_CODING_AGENT_DIR` with a generated `models.json` and `apiKey: "$HERDR_PI_KEY"` drove a headless turn; the real `~/.pi/agent` files hashed identically before/after. |
| 2 | custom base URL reaches the agent loop | **yes** (MEASURED 2026-12-15, H-pi spike): custom provider `baseUrl` = `http://127.0.0.1:<probe>/v1`, `api: "openai-completions"` — the probe physically received `POST /v1/chat/completions` with the planted key in `Authorization: Bearer`, the exact model id, `stream: true`, and Pi printed the probe's reply. Pi is a local CLI with no vendor backend proxy in the loop for custom providers (source: `provider-composer.js:84-112` builds a model with the configured `baseUrl`; the API implementation streams OpenAI-compatible requests to it). |
| 3 | headless AND interactive from argv, no browser login in the loop | **yes** (MEASURED 2026-12-15): headless `pi --provider herdr --model <id> --no-session -p "Say hi"` succeeded with only the key env set; the interactive TUI under a pty (`script -qec … /dev/null`) reached its terminal control-sequence startup and stayed running until timeout — no browser login, no auth prompt. (`docs/cli.md:32,47-50`: terminal stdin/stdout opens the TUI unless `--print`, `--mode json`, or `--mode rpc`.) Spike note: with stdin a non-TTY pipe and no `-p`, Pi may read piped stdin; `-p` with `/dev/null` or a TTY completes cleanly — not a fit issue (herdr tabs have a TTY). |
| 4 | model id grammar | **yes**: a model id is an arbitrary string in the custom provider's `models[].id` (`docs/models-configuration.md:32`); `--model` accepts exact IDs, `provider/id`, and `:<thinking>` (`docs/cli.md:67-68`), and the resolver checks the raw exact id before splitting (`dist/core/model-resolver.js:155-180`, `splitProviderPrefix` :61-75). Measured with slash-namespaced id `nas/deepseek/deepseek-chat`: `--provider herdr --model nas/deepseek/deepseek-chat` sent `model: "nas/deepseek/deepseek-chat"` verbatim; `pi --list-models` listed both scratch models with their declared context/output. The mod pins `--provider herdr --model <id>` so the provider prefix is unambiguous. |
| 5 | resume by id from argv | **yes**: `-r/--resume` picker, `--session` (path or id) resumes by file path or full/partial ID, `--session-id <id>` creates-or-opens by ID, `--continue`, `--fork` (`docs/cli.md:89-111`; `docs/sessions.md:66` — sessions under `<agent-dir>/sessions/`, overridable by `--session-dir`/`PI_CODING_AGENT_SESSION_DIR`). The mod's fresh scratch agent dir is a per-launch ephemeral world: sessions outlive the terminal in `$TMPDIR` and do not survive into the next launch — resume across launches needs a stable per-identity agent dir (migration leg, later phase, like grok). |
| 6 | MCP per-launch | **yes**: global MCP servers live in `<agent-dir>/mcp.json` (`docs/configuration.md:15`; loader `dist/extensions/mcp/config.js:104-107` — `readConfigFile(join(options.agentDir, "mcp.json"), "global", state)`; source header :4-6), shape `{"mcpServers": {…}}` same as Claude Code (`docs/mcp.md:119-123`). The per-launch scratch agent dir is the per-launch surface: MEASURED `pi --agent-dir <scratch> mcp list --json` listed a server whose `source` was `<scratch>/mcp.json`. `--no-mcp` disables MCP (`docs/cli.md:202-203`). cc-switch keeps the per-harness enable flag `enabled_pi` in `mcp_servers` (`src-tauri/src/database/schema.rs:109`, `src-tauri/src/database/dao/mcp.rs:79`) and syncs Pi's `mcp.json` (`src-tauri/src/mcp/pi.rs:54-55,160`). → the leg ships MCP carry. |
| 7 | platforms | **yes** macOS/Linux verified surface (installer for macOS/Linux/Windows, `docs/quickstart.md:9,19`; Node ≥22.19, `README.md:43`; this Linux x64 machine ran the spike). Windows stays gated by the mod's existing platform gate (launches refuse on Windows targets). |

---

## Source-verified claims (quotes)

### C1 — the config directory is the per-launch identity channel

- `<pkg>/docs/configuration.md:3`: "User-level configuration lives in the agent directory,
  which defaults to `~/.pi/agent`."
- `<pkg>/docs/configuration.md:9`: "Set its location with the `PI_CODING_AGENT_DIR`
  environment variable or the SDK's `agentDir` option."
- `<pkg>/docs/cli.md:100-101`: "`--agent-dir <dir>` — Uses `<dir>` as the config directory
  (settings, auth, models, resources, and the default session storage) instead of
  `~/.pi/agent`. It takes precedence over `PI_CODING_AGENT_DIR` and is passed on to processes
  Pi starts."
- `<pkg>/dist/cli/agent-dir-arg.js:15`: `process.env[ENV_AGENT_DIR] = resolve(expandTildePath(result.agentDir));`
  (the flag sets `PI_CODING_AGENT_DIR` for the process and children).
- `<pkg>/docs/environment-variables.md:81-82`: `PI_CODING_AGENT_DIR` — "Override the config
  directory; default is `~/.pi/agent`; overridden by `--agent-dir`"; `PI_CODING_AGENT_SESSION_DIR`
  — "Override session storage; overridden by `--session-dir`".
- The agent directory owns `settings.json`, `mcp.json`, `models.json`, `auth.json`,
  `AGENTS*.md`, `SYSTEM.md`, `extensions/`, `skills/`, `prompts/`, `themes/`
  (`<pkg>/docs/configuration.md:13-26`).
- cc-switch reads the same environment: `pi_config::get_pi_agent_dir` resolves the
  `pi_config_dir` override, then `PI_CODING_AGENT_DIR`, then `~/.pi/agent`
  (`cc-switch src-tauri/src/pi_config/mod.rs:34-40`).

### C2 — custom providers in `models.json` carry base URL, wire api, key, model list

- `<pkg>/docs/models.md:45-65`: "Use `models.json` when an endpoint speaks an API Pi already
  supports. This includes most Ollama, LM Studio, vLLM, SGLang, and proxy deployments." Example:
  ```json
  { "providers": { "ollama": { "baseUrl": "http://localhost:11434/v1",
    "api": "openai-completions", "apiKey": "ollama", "models": [ { "id": "qwen2.5-coder:7b" } ] } } }
  ```
- `<pkg>/docs/models.md:65`: "For an authenticated endpoint, `apiKey` and header values can use
  `$NAME` or `${NAME}` environment interpolation, a literal value, or a leading `!command`.
  `$$` and `$!` produce a literal `$` and `!`. Commands in `models.json` run at request time
  and are not cached by Pi."
- `<pkg>/docs/models-configuration.md:11`: "Each key under `providers` is a provider ID. A
  built-in provider ID changes that provider. Any other ID adds a provider, which needs
  `baseUrl` and an `api` at provider or model level."
  Fields: `baseUrl` (:16), `apiKey` ("Literal key, "$NAME" environment interpolation, or
  "!command" output", :17), `api` (:18), `authHeader` (:22); model `baseUrl` override (:35),
  `contextWindow` default `128000` (:53), `maxTokens` default `16384` (:54).
- `<pkg>/dist/core/provider-composer.js:84-112` (`modelFromJson`): builds each model with
  `api = definition.api ?? providerConfig.api`, `baseUrl = definition.baseUrl ??
  providerConfig.baseUrl`, `contextWindow: definition.contextWindow ?? 128000`,
  `maxTokens: definition.maxTokens ?? 16384`.
- `<pkg>/dist/core/resolve-config-value.js:113-128`: resolve rules — leading `!` executes the
  rest as a shell command; `$ENV_VAR`/`${ENV_VAR}` interpolate; `$$`/`$!` escape literals;
  otherwise literal. :174-194 (`executeCommand`) caches command output per process; :194-201
  `resolveConfigValueUncached` re-resolves.
- Measured: `apiKey: "$HERDR_PI_KEY"` resolved from the launch env and the Authorization header
  carried that value; a decoy `OPENAI_API_KEY=sk-decoy-xxxx` in the same environment did not
  change the request (the request still carried the `HERDR_PI_KEY` value).

### C3 — credential precedence (the trap and its dissolution)

- `<pkg>/docs/models.md:23`: "When several credential sources are configured, Pi uses a runtime
  `--api-key` first, then a stored `auth.json` credential, an `apiKey` from `models.json`, and
  finally the provider's environment variables or ambient cloud credentials."
- The scratch agent dir carries **no stored credential** — its `auth.json` is an empty `{}`
  (pi initializes it on first run; measured) — and the scratch `models.json` defines a custom
  provider (`herdr`) whose `apiKey` is the `$HERDR_PI_KEY` env reference — so the card key sits above ambient provider env vars
  by documented precedence and by measurement (C2 decoy test). A default-home launch would
  instead let a stored `auth.json` credential outrank an env key; the scratch dir dissolves
  that trap exactly like grok's `GROK_HOME` scratch home.

### C4 — model selection and id grammar

- `<pkg>/docs/cli.md:65-70`: "`--provider <name>` Restricts `--model` lookup to one provider.
  It requires `--model`." / "`--model <pattern>` Selects by exact ID or fuzzy ID/name match. It
  accepts `provider/id` and an optional `:<thinking>` suffix." / "`--api-key <key>` Uses a
  non-persistent API-key override."
- `<pkg>/dist/core/model-resolver.js:155-180` (`selectReference`): raw exact-id match and
  `provider/id` split both supported; `splitProviderPrefix` (:61-75) matches known provider
  ids longest-first. Measured: slash-namespaced id `nas/deepseek/deepseek-chat` passed via
  `--provider herdr --model nas/deepseek/deepseek-chat` arrived verbatim in the request body;
  `--list-models` printed both scratch models under provider `herdr`.

### C5 — headless, interactive, resume

- `<pkg>/docs/cli.md:32`: "With terminal stdin and stdout, Pi opens the terminal UI unless
  `--print`, `--mode json`, or `--mode rpc` selects another interface. When either stream is
  redirected and neither JSON nor RPC mode is selected, Pi uses print mode."
- `<pkg>/docs/cli.md:47`: "`-p`, `--print` — Run the supplied prompts, write the final
  assistant text to stdout, then exit"; :48-50 list `--mode text|json|rpc`.
- `<pkg>/docs/cli.md:89-101`: `-c/--continue`, `-r/--resume`, `--session <path|id>`,
  `--session-id <id>`, `--fork <path|id>`, `--session-dir <dir>`, `--agent-dir <dir>`,
  `--no-session`.
- `<pkg>/docs/sessions.md:66`: "By default, Pi stores sessions under `~/.pi/agent/sessions/`,
  grouped by working directory. Use `--session-dir`, `PI_CODING_AGENT_SESSION_DIR`, or the
  `sessionDir` setting to choose another location."
- Measured: headless `-p` (with `/dev/null` stdin) returned "PI probe response" and exit 0;
  TUI under a pty started with key env only (output begins with terminal control sequences,
  process alive until timeout 6 s).

### C6 — MCP per-launch

- `<pkg>/docs/configuration.md:15`: `| <agent-dir>/mcp.json | MCP servers available in every
  project. |`
- `<pkg>/dist/extensions/mcp/config.js:4-6` (shipped source header): "Servers are read from
  `mcp.json` in the agent directory and, for trusted projects, from
  `<project>/.pi/mcp.json`. Both use the `mcpServers` shape shared by other MCP clients, so
  existing configurations can be copied over."
- `<pkg>/docs/mcp.md:119-123`: migration table — "Claude Desktop, Claude Code, or Cursor | Copy
  the existing `mcpServers` entry"; "Codex | Convert `[mcp_servers.<name>]` TOML fields such as
  `command`, `args`, `env`, `url` … to JSON."
- `<pkg>/dist/extensions/mcp/config.js:104-107`: `loadMcpConfig` reads
  `join(options.agentDir, "mcp.json")` as global scope; project `.pi/mcp.json` only when
  `projectTrusted`.
- Measured: `pi --agent-dir <scratch> mcp list --json` returned the server entry from
  `<scratch>/mcp.json` with `"source": "<scratch>/mcp.json"` (the dummy server exited
  immediately, so its state was `failed` — the config read is what the probe proves).
- cc-switch: `enabled_pi` column (`src-tauri/src/database/schema.rs:109`; DAO mapping
  `src-tauri/src/database/dao/mcp.rs:79`); Pi's native MCP sync writes user-level
  `<pi agent dir>/mcp.json` (`src-tauri/src/mcp/pi.rs:54-55,160`), format same as Claude
  (`mcp/pi.rs:1-9`: top-level `mcpServers`, no SSE, server names letters/digits/`_`/`-`,
  `enabled`/`exposure`/`timeout`/`description`/`oauth`/`auth` are Pi's own fields).

### C7 — project trust and safety-relevant defaults

- `<pkg>/docs/security.md:27-82`: project resources (`.pi/settings.json`, `.pi/mcp.json`,
  `.pi/extensions|skills|prompts|themes`, `.pi/SYSTEM.md`, project `.agents/skills`) require a
  project-trust decision; `defaultProjectTrust` defaults to `"ask"`; interactive asks, while
  "Print, JSON, and RPC modes cannot show the built-in trust prompt" and with `"ask"` skip the
  protected resources; `--approve`/`--no-approve` override. The mod passes no approval flag
  (ADR 5: no safety-relevant defaults); a normal interactive TUI launch keeps Pi's own prompt.
- `<pkg>/docs/security.md:7`: Pi has no built-in sandbox; tool calls run with the user's OS
  permissions.

### C8 — platforms and runtime

- `<pkg>/docs/quickstart.md:9,19`: "Install Pi with the installer on macOS, Linux, or Windows";
  npm install "requires Node.js 22.19 or newer".
- `<pkg>/README.md:43`: "Pi requires Node.js 22.19 or newer. The macOS, Linux, and Windows
  installers can install it if needed."
- Managed install layout measured: `~/.pi/agent/bin/pi` is a shell launcher that reads
  `~/.pi/agent/install/current-version` and execs
  `~/.pi/agent/install/releases/<v>/node_modules/.bin/pi`, prepending the installer's
  `~/.local/share/pi-node/current/bin` to PATH; the `~/.local/bin/pi` symlink points at that
  launcher. Hence the launch's resolve chain: PATH → `~/.local/bin/pi` → `~/.pi/agent/bin/pi`.

### C9 — cc-switch's Pi card shape (the bus side, source-verified)

- `cc-switch src-tauri/src/app_config.rs:428-434`: `AppType::Pi` spec `{ id: "pi", additive:
  true, local_proxy: false, route_mode: false, stack: false }` — additive app, no local proxy.
- `src-tauri/src/pi_config/mod.rs:1-4`: "Thin adapter for Pi's native files. Pi owns account
  login and the active provider/model in `settings.json`. CC Switch only manages explicit
  provider entries in `models.json`."
- `services/provider/pi.rs:226-261`: native sync imports each `models.json.providers.<id>`
  node as a provider row; `settings_config = config` (the native provider node verbatim);
  `validate_provider_node` requires a non-empty provider key and an object config
  (`pi_config/mod.rs:248-258`); `provider_base_url` reads provider `baseUrl` or the first
  model's `baseUrl` (`pi_config/mod.rs:260-280`).
- Therefore the mod's Pi `settings` is the models.json provider node:
  `{ name?, baseUrl?, api?, apiKey?, headers?, compat?, authHeader?, models: [...] }`.
  The row's provider key (cc-switch row id) is not selected by the mod's provider query, so
  the scratch `models.json` registers the node under the mod's fixed custom provider key
  `herdr`; `--provider herdr --model <first model id>` pins it.

## H-pi spike — measured (2026-12-15, zero real quota)

Probe: a local Python HTTP server (`workspace/pi-spike/probe.py`, not committed) logging method,
path, auth last-4, model, stream and body size, answering `GET /v1/models` and streaming
`POST /v1/chat/completions` SSE.

Scratch agent dir: `models.json` =
`{"providers":{"herdr":{"baseUrl":"http://127.0.0.1:<port>/v1","api":"openai-completions","apiKey":"$HERDR_PI_KEY","models":[{"id":"nas/deepseek/deepseek-chat","name":"DeepSeek Chat","contextWindow":131072,"maxTokens":16384},{"id":"plain-model","name":"Plain"}]}}}`.

Results:

1. Headless `pi --agent-dir <scratch> --provider herdr --model nas/deepseek/deepseek-chat
   --no-session -p "Say hi"` with `HERDR_PI_KEY=…` and stdin `/dev/null`: exit 0, stdout
   `PI probe response`; probe log:
   `POST /v1/chat/completions auth=Authorization-…<last4-of-planted-key>
   model='nas/deepseek/deepseek-chat' stream=True ... ua=pi/1.10.0 (linux; node/v26.14.0; x64)`.
2. Same run with `PI_CODING_AGENT_DIR=<scratch>` env instead of `--agent-dir`: identical
   request and exit 0.
3. Real-home integrity: `sha256sum ~/.pi/agent/{auth.json,settings.json,models-store.json}`
   identical before/after; the scratch dir contained only pi's own `auth.json` (`{}`),
   `models-store.json`, `models.json` and `sessions/` after the run.
4. Credential precedence decoy: with `OPENAI_API_KEY=sk-decoy-xxxx` in the env plus
   `HERDR_PI_KEY`, the request's Authorization still carried the `HERDR_PI_KEY` value (last 4
   matched), not the decoy.
5. `pi --list-models` under the scratch dir listed both models (`herdr nas/deepseek/deepseek-chat
   131.1K 16.4K` and `herdr plain-model 128K 16.4K`).
6. TUI under a pty (`script -qec "env HERDR_PI_KEY=… PI_CODING_AGENT_DIR=<scratch> pi
   --provider herdr --model nas/deepseek/deepseek-chat --no-session" /dev/null`): process
   stayed alive producing terminal control sequences until `timeout 6` (exit 124); no browser
   login or auth prompt appeared.
7. MCP per-launch: a scratch `mcp.json` with `{"mcpServers":{"rig-probe":{"command":"sh",
   "args":["-c","echo hi"]}}}`; `pi --agent-dir <scratch> mcp list --json` listed `rig-probe`
   with `"source": "<scratch>/mcp.json"`, `"scope": "global"`, `"enabled": true`.
8. Generated mod script executed end-to-end: `launchArgv` for a Pi card with extras
   `["-p", "Say hi"]`, run through `bash -c`, exited 0, stdout `PI probe response`; the probe
   received `Authorization` carrying the planted card key and `model='nas/deepseek/deepseek-chat'`;
   the scratch dir's `models.json` held `"apiKey":"$HERDR_PI_KEY"` and was mode 0600.

## Consequences for the mod (design inputs, mapped to the ADR)

- **Identity channel**: per-launch fresh `mktemp -d ${TMPDIR:-/tmp}/herdr-pi-home.XXXXXXXXXXXX`
  as `PI_CODING_AGENT_DIR`, with a generated `models.json` defining the card's provider node
  under custom key `herdr`; the card's literal `apiKey` becomes `$HERDR_PI_KEY` and the value
  rides the existing handoff channels (`handoffSourced` assignments PMD/PMJ/PI_KEY) — never
  argv and never written into the scratch `models.json` (the handoff itself is RAM on
  `/dev/shm` machines, else a transient 0600 temp file per ADR 20). Literal provider/model
  `headers` values are scrubbed the same way to `$HERDR_PI_HDR_<n>` env references (with their
  values planted via the handoff) so no literal header secret lands in the scratch
  `models.json`; `$NAME`/`${NAME}`/`!command` values stay verbatim (pi's documented syntax; no
  secret for the mod to plant).
- **Fake-home/identity hygiene**: `env -u` clears `PI_CODING_AGENT_DIR`,
  `PI_CODING_AGENT_SESSION_DIR`, and `HERDR_PI_KEY` before the assignment; provider key env
  vars are intentionally NOT cleared (documented precedence C2/C3 + decoy measurement; clearing
  them would break reference-key cards).
- **MCP carry**: `readMcps` reads `enabled_pi`; launch writes the scratch `mcp.json` through
  the handoff (0600 inside the 0700 scratch agent dir), seeded from the target machine's own
  live `<pi agent dir>/mcp.json` (read on
  the launch machine, `pi_config_dir` override else `~/.pi/agent`) and merged with the carried
  set on cross-machine launches (`only mine` drops the target's own set) — same-name carried
  wins, matching claude/codex semantics. The scratch `mcp.json` temporarily holds any MCP env
  tokens (carried or seeded from the live file) for the life of the scratch dir under `$TMPDIR`
  — it is not removed when pi exits (the scratch dir also keeps the session), unlike the
  claude/codex handoff file; this lifetime is stated in RECIPE/README.
- **Pool leg**: gateway endpoint, custom provider `herdr`, `apiKey: "$HERDR_PI_KEY"`, single
  pinned model from the gateway catalog with its declared `contextWindow`/`maxTokens` and
  `display_name`; `api` follows the gateway's `api_types` (`chat_completions` →
  `openai-completions` preferred, else `responses` → `openai-responses`, else
  `anthropic_messages` → `anthropic-messages`). `baseUrl` is `<endpoint>/v1` for the
  OpenAI-compatible apis, but `<endpoint>` (no `/v1`) for `anthropic-messages` — Pi's Anthropic
  SDK posts `<baseURL>/v1/messages` (`@anthropic-ai/sdk/resources/messages/messages.js:36`)
  and Pi's built-in Anthropic base URL is `https://api.anthropic.com`
  (`pi-ai/dist/providers/anthropic.js:66`), so a `/v1` suffix doubles to `/v1/v1/messages`.
  Empty catalog → honest refusal.
- **World-axis boundary**: the scratch agent dir is a fresh world — the live agent dir's
  extensions, skills, prompts, themes, AGENTS.md/SYSTEM.md and settings are NOT loaded, and
  sessions land in the scratch dir in `$TMPDIR` (gone from the next launch's view; stable
  per-identity home owed to the migration leg). MCP servers are the exception carried
  per-launch (C6). `defaultProjectTrust` stays pi's own; the mod adds no approval flags.
- **Official leg**: cc-switch seeds no Pi official cards today, but the generic official path
  exists: pin `PI_CODING_AGENT_DIR` to cc-switch's live agent dir (`pi_config::get_pi_agent_dir`
  order: `pi_config_dir` settings override → `PI_CODING_AGENT_DIR` on the target → `~/.pi/agent`),
  no scratch/no key; login fact = live `auth.json` parses to a non-empty object (pi creates `{}`
  on startup). The same resolution seeds the live MCP file read at launch.
