// herdr-provider-menu — read cc-switch's provider store, build per-launch argv.
// Idea-level reference only (cc-switch & ccs, both MIT; no code copied): DESIGN.md §8.
//
// Structure: one STRATEGY per harness (claude, codex, …) registered in HARNESS.
// A strategy implements classify(settings, meta, category) — can herdr rebuild
// this card per launch, and why not — and launch(card, machine, extra, rc) —
// the argv for one launch on one machine. Shared plumbing (DB query, live-file
// reads, extras, rc mode) lives here as the context; readProviders/launchArgv
// are thin dispatchers. A new harness is one new entry, no call-site branching.
import { exec, home, readTextFile, shared, setShared, window } from "herdr";

/// shared() key for the last good read (menu opens instantly, then re-checks).
export const CACHE = "provider-menu.claude";

/// shared() key for per-machine persistent extra argv ("" = this machine).
/// Explicit by design — the mod never adds flags itself (DESIGN.md §4.1);
/// this is the person's recorded choice, visible in the panel and in argv.
export const EXTRA = "provider-menu.extraArgs";

/// Shell-lite split for the extras string: whitespace-separated, single or
/// double quotes group (the same shape cc-switch's dialog input parses).
export function splitArgs(text) {
  const out = [];
  for (const m of String(text ?? "").matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g))
    out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/// shared() key for the per-machine "resolve the CLI through the shell
/// profile" mode ("" = this machine). Word-vector launches (herdr runs argv
/// as "$@" words) resolve FUNCTIONS but never ALIASES — aliases expand only
/// while the shell parses a command string, not on expansion results. The rc
/// mode builds that string (bash -[l]ic; -lic when a login rc file exists —
/// the upstream PR farion1231/cc-switch#9015/#9013 trick), so both apply.
/// In rc mode the profile IS the trust boundary: it runs before the CLI and
/// may export over what env -u cleaned.
export const RC = "provider-menu.rcLaunch";

/// shared() key for the machine each harness list was last read from
/// ({app: name | ""} — "" is this computer). The panel writes it; launches
/// read it to know where the shown cards (and the MCP set) came from.
export const SRC = "provider-menu.src";

/// shared() key for the per-machine "carry the MCP set on cross-machine
/// launches" mode ("" = this machine). T11: a launch into ANOTHER machine
/// also takes the cc-switch MCP servers enabled for that harness on the
/// machine the cards came from. The mcp_servers table is one shared pool
/// with per-harness enable flags (enabled_claude / enabled_codex …), so
/// each harness carries its own subset. Same-machine launches never carry:
/// cc-switch has already written that set into the target's live config.
export const MCP = "provider-menu.mcp";

/// shared() key for the per-machine strict form of the carry ("" = this
/// machine): the session uses ONLY the carried set. Claude takes
/// --strict-mcp-config; codex has no flag, an empty-table override
/// (mcp_servers={}) clears the target's own first. Default off: carry is
/// additive — the target keeps its own definitions, and on the same name
/// the carried definition wins for that session (measured, 2026-11-23:
/// --mcp-config > target's user scope > target's project scope).
export const MCPONLY = "provider-menu.mcpOnly";

/// shared() key for the per-machine hooks carry mode ("" = this machine):
/// default OFF = a cross-machine launch strips the card's settings.hooks
/// (they point at the source machine's files; on the target they are noise
/// at best). ON = carry as-is. Same-machine launches never strip. The cross
/// gate is (machine ?? "") !== (src ?? "") — deliberately NOT mcpContext's
/// `src ?? dst` (docs/arch-carry-path-audit.md §4 D2): the MCP carry must
/// read a SET from the source database, so an unknown source cannot carry;
/// hooks ride the card itself, and the move flow's normalized null src
/// (main.js, a local machine onto a remote) is a real cross for the blob.
export const HOOKS = "provider-menu.hooks";

/// shared() key for magpie pool profiles: {[poolId]: {name, endpoint,
/// adminKey, launchKey}}. Profiles live on the PANEL host (the Management
/// API is read from there), so they are not per-machine — one pool serves
/// every machine. Written by the panel's Connect flow; read by the source
/// layer (docs/arch-magpie-source.md §3.1, §5).
/// a loopback-endpoint profile may carry launchKey "magpie", the gateway's published placeholder (no launch key is needed on loopback)
export const POOLS = "provider-menu.pools";

/// shared() key for the per-machine active source ("" = this machine):
/// "cc-switch" | "magpie". Absent reads "cc-switch" — the incumbent view
/// wins so existing setups see no behavior change (D9).
export const SOURCE = "provider-menu.source";

/// The same-machine spelling, shared by every gate site (N2): one formula,
/// one home.
const sameMachine = (machine, src) => (machine ?? "") === (src ?? "");

/// The policy, pure for the rig: "same-machine" | "stripped" | "carried".
/// ("absent" is decided at the audit site against the actual blob.)
export function hooksState(machine, src, flag) {
  if (sameMachine(machine, src)) return "same-machine";
  return flag ? "carried" : "stripped";
}

/// Single-quote wrap with the '\'' escape — safe for arbitrary bytes.
function shellQuote(word) {
  return "'" + String(word).replace(/'/g, "'\\''") + "'";
}

/// ~/.claude/projects encodes the absolute working dir: every "/" becomes
/// "-" (including the leading one). Observed, not documented — a claude
/// upgrade that changes this breaks resume-by-slug, loudly.
export function slugOf(path) {
  return String(path ?? "").replace(/\/+$/, "").replace(/\//g, "-");
}

// ---------------------------------------------------------------------------
// Low-level file transport (shared by session placement and workspace
// transfer in migrate.js). Every payload rides base64 argv chunks; chunk
// sizes are multiples of 4 so decode-appends stay aligned.

/// One argv-safe base64 chunk of raw bytes (multiple of 4; MAX_ARG_STRLEN
/// is 128KB per argument — stay well under with quoting overhead).
export const B64_CHUNK = 96 * 1024;

/// Which base64 decode flag a machine's base64 speaks, probed once per
/// machine and cached: GNU/busybox accept -d, BSD traditionally only -D.
/// Detection is by trying, never by platform name (a brew-installed GNU
/// coreutils on macOS answers -d; stock BSD answers -D).
const B64D = {};
export async function b64dFlag(machine) {
  const key = machine ?? "";
  if (key in B64D) return B64D[key];
  let flag = "-d";
  for (const f of ["-d", "-D"]) {
    const t = await exec("sh", ["-c", 'printf %s aGk= | base64 ' + f + ' >/dev/null 2>&1 && printf ok'], { on: machine });
    if (t.code === 0 && t.stdout.trim() === "ok") { flag = f; break; }
  }
  B64D[key] = flag;
  return flag;
}

/// Read one file on a machine as base64 (null when unreadable). path is
/// absolute on that machine (or $HOME-relative — the shell expands it).
/// Plain `base64 < file` everywhere — no -w0 (GNU only): whatever wrapping
/// the platform inserts is stripped here, so chunk slicing stays aligned.
export async function readB64(machine, path) {
  const r = await exec("sh", ["-c", 'base64 < "$1"', "sh", path], { on: machine });
  return r.code === 0 ? r.stdout.replace(/\s+/g, "") : null;
}

/// Write base64 content to one file on a machine (mkdir -p its dir, restore
/// a non-default mode after).
export async function writeB64(machine, path, b64, mode) {
  const dflag = await b64dFlag(machine);
  for (let i = 0; i === 0 || i < b64.length; i += B64_CHUNK) {
    const chunk = b64.slice(i, i + B64_CHUNK);
    const r = await exec("sh", ["-c",
      'umask 077; d=${1%/*}; [ "$d" = "$1" ] || mkdir -p "$d";'
      + ' printf %s "$2" | base64 ' + dflag + ' ' + (i === 0 ? ">" : ">>") + ' "$1"',
      "sh", path, chunk], { on: machine });
    if (r.code !== 0) throw new Error("write failed: " + path + " (" + (r.stderr || "exit " + r.code) + ")");
  }
  if (mode && mode !== "644")
    await exec("sh", ["-c", 'chmod "$2" "$1"', "sh", path, mode], { on: machine });
}

/// Read a session payload with a source-size completeness check: the base64
/// stdout must decode to exactly the file's on-disk byte count (a truncated
/// exec read fails here instead of silently copying a prefix).
async function readSessionB64(machine, path) {
  const r = await exec("sh", ["-c", 's=$(wc -c < "$1" 2>/dev/null) || exit 1; printf "%s\t" "$s"; base64 < "$1"', "sh", path], { on: machine });
  if (r.code !== 0) return null;
  const i = r.stdout.indexOf("\t");
  if (i < 0) throw new Error("could not verify source file size: " + path);
  const size = Number(r.stdout.slice(0, i));
  const b64 = r.stdout.slice(i + 1).replace(/\s+/g, "");
  if (!Number.isFinite(size) || Buffer.from(b64, "base64").length !== size)
    throw new Error("source read is incomplete: " + path);
  return b64;
}

/// Write base64 content and read it back; a truncated or altered target
/// payload fails loudly before a resume token is returned.
async function writeVerifiedB64(machine, path, b64, mode) {
  await writeB64(machine, path, b64, mode);
  const back = await readB64(machine, path);
  if (back !== b64) throw new Error("copy verification failed: " + path);
}

/// One quoted text chunk, counted in BYTES of its quoted form. The kernel
/// caps a single argv string at MAX_ARG_STRLEN (131,072 on 4KB pages), and
/// the sh -c script is one string: counted in UTF-16 units, 64K of CJK
/// quoted to ~192KB and the write failed (review B1).
const TEXT_CHUNK = 64 * 1024;

/// Cut text into pieces whose shell-quoted form is at most TEXT_CHUNK bytes.
/// Counted per code point, so a surrogate pair is never cut in two (each
/// half would land as U+FFFD). Exported for tests.
export function splitText(text) {
  const pieces = [];
  let start = 0, bytes = 0, i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i);
    // what it costs inside shellQuote: an apostrophe grows to '\'' (4 bytes)
    const cost = cp === 39 ? 4 : cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (2 + bytes + cost > TEXT_CHUNK) {   // the 2: the quotes shellQuote wraps around
      pieces.push(text.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += cost;
    i += cp > 0xFFFF ? 2 : 1;
  }
  pieces.push(text.slice(start));
  return pieces;
}

/// Write text to one file on a machine in quoted chunks (any bytes except
/// NUL; JSON transcripts qualify), each under MAX_ARG_STRLEN once quoted.
export async function writeTextChunked(machine, path, text) {
  const pieces = splitText(text);
  for (let i = 0; i < pieces.length; i++) {
    const r = await exec("sh", ["-c",
      'umask 077; d=${1%/*}; [ "$d" = "$1" ] || mkdir -p "$d";'
      + ' printf %s ' + shellQuote(pieces[i]) + (i === 0 ? ">" : ">>") + ' "$1"',
      "sh", path], { on: machine });
    if (r.code !== 0) throw new Error("write failed: " + path + " (" + (r.stderr || "exit " + r.code) + ")");
  }
}

// ---------------------------------------------------------------------------
// RAM-only credential handoff (Phase 3, Pass 35/37). The launch command is
// the only transport herdr offers (tab.new has no env channel), and the
// target machine's core records that command in terminals.json — forever,
// with no cleanup. So the secret must NOT ride in the terminal argv at all:
// an exec (whose argv is NOT persisted) plants it in a 0600 file under
// /dev/shm (RAM-backed: never on disk, gone on reboot), and the terminal
// script only reads the PATH, deletes itself on exit, and refuses loudly
// when the file is gone (herdr may restart a terminal after its session
// died). Machines without /dev/shm (macOS) have no RAM channel: every
// channel — reads, launches, join — plants a transient 0600 file in the
// machine's temp dir instead (the same never-in-argv discipline; reads
// delete it at once, launches when the terminal reads it) — ADR 19 for
// reads, ADR 20 for launches and join, whose old inline-argv fallback is
// gone. The panel says so in the view, and a CROSS-machine launch onto a
// no-RAM machine asks first (a same-machine launch never asks).

const SHM_DIR = "/dev/shm";
const shmAvailable = new Map();

/// True when the machine can take the RAM-only handoff (probed once).
export async function handoffAvailable(machine = null) {
  const key = machine ?? "";
  if (shmAvailable.has(key)) return shmAvailable.get(key);
  let ok = false;
  try {
    const r = await exec("sh", ["-c", `test -d ${SHM_DIR} && test -w ${SHM_DIR}`], { on: machine });
    ok = r.code === 0;
  } catch { ok = false; }
  shmAvailable.set(key, ok);
  return ok;
}

// ADR 20 removed the inline argv fallback (and handoffFile with it):
// launches and join plant through plantSecret (RAM channel, then the
// transient per-user temp file) and refuse when both channels are dead — a
// credential that rides the command line is recorded in terminals.json
// FOREVER, strictly worse than a 0600 temp file that dies with its reader.

/// Both channels dead — the honest refusal (the old inline fallback is the
/// one exposure that never comes back).
const NO_CHANNEL = "no handoff channel on this machine (neither /dev/shm nor a usable temp dir) — the credential refuses to ride the command line";

/// The planting wire, generalized over the directory (the rig seam): dir
/// set = that directory (the RAM channel); dir null = the machine's temp
/// dir — the no-RAM-channel fallback (macOS has no /dev/shm). A temp file
/// is disk-backed for a millisecond window: deleted by the consumer at
/// once, never in argv, nothing persistent (ADR 19). Returns
/// {file, transient} — transient true means the temp-dir channel was used
/// and the caller may want to say so — or null when nothing could be
/// planted. mktemp names are [A-Za-z0-9./], safe to embed unquoted in the
/// scripts below (a TMPDIR with whitespace fails at plant time and refuses
/// honestly); export also serves as the rig seam.
export async function plantVia(dir, machine, secret) {
  if (!secret) return null;
  const spec = dir ? dir + "/herdr-pm.XXXXXXXXXXXX" : "${TMPDIR:-/tmp}/herdr-pm.XXXXXXXXXXXX";
  let r = null;
  try {
    r = await exec("sh", ["-c",
      "f=$(mktemp " + spec + ") && chmod 600 \"$f\" && printf %s " + shellQuote(secret) + " > \"$f\" && printf %s \"$f\""],
      { on: machine });
  } catch { r = null; }
  return r && r.code === 0 && r.stdout.trim() ? { file: r.stdout.trim(), transient: !dir } : null;
}

/// The read channel: RAM when the machine has it, transient temp file when
/// it doesn't (never argv).
export async function plantSecret(machine, secret) {
  return (await plantVia(SHM_DIR, machine, secret)) ?? (await plantVia(null, machine, secret));
}

/// The terminal script wrapper: read the secret, DELETE the file at once
/// (lifetime ≈ milliseconds — a trap would never fire past exec, and a KILL
/// would leak it; read-then-rm leaks nothing), refuse loudly when the file
/// is already gone (a terminal restarted after its session died), run body
/// with the secret in the shell variable $s.
function handoffScript(file, body) {
  const q = shellQuote(file);
  return ["bash", "-c",
    's="$(cat ' + q + ' 2>/dev/null)"; [ -n "$s" ] || { echo \'provider credential file missing (session ended?) — relaunch from the menu\'; exit 1; }; rm -f ' + q + "; " + body];
}

/// The many-value form of the handoff (T11): the RAM file holds shell
/// assignments NAME='<quoted>', the script sources it, deletes it, guards
/// the required var, then runs body. The body sees the values through
/// $NAME references — the RECORDED command line (terminals.json) keeps the
/// references, never the values, which is the point: MCP server configs
/// carry tokens in their env. Lives in a handoff file — RAM where the
/// machine has it, the transient per-user temp channel otherwise (ADR 20).
/// Exported as the rig seam: the claude/codex MCP-carry legs route through
/// here, so the dead-RAM pin drives both without their db fixtures.
export async function handoffSourced(machine, assignments, required, body) {
  const content = assignments.map(([n, v]) => n + "=" + shellQuote(String(v))).join("\n");
  const planted = await plantSecret(machine, content);
  if (!planted) throw new Error(NO_CHANNEL);
  const file = planted.file;
  const die = "{ echo 'provider credential file missing (session ended?) — relaunch from the menu'; exit 1; }";
  const q = shellQuote(file);
  return ["bash", "-c",
    '[ -f ' + q + ' ] || ' + die + '; . ' + q + '; rm -f ' + q
    + '; [ -n "$' + required + '" ] || ' + die + "; " + body];
}

function parse(text, fallback) {
  try { return JSON.parse(text); } catch { return fallback; }
}

/// `over` wins on conflicts, objects merge recursively, arrays replace.
function deepMerge(base, over) {
  for (const k of Object.keys(over)) {
    const v = over[k];
    if (v && typeof v === "object" && !Array.isArray(v)
      && base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) deepMerge(base[k], v);
    else base[k] = v;
  }
  return base;
}

// ---------------------------------------------------------------------------
// Shared context.

async function query(machine, sql) {
  // sqlite3 -json needs >= 3.33 and prints nothing for zero rows.
  const r = await exec("sqlite3", ["-readonly", "-json", dbPath(machine), sql], { on: machine });
  // A nonzero exit (missing/unreadable db, bad sql) prints nothing on stdout:
  // throw, or empty output would read as "no providers" (wrong hint).
  if (r.code !== 0) throw new Error("cc-switch.db: " + (r.stderr || ("exit " + r.code)).trim());
  return parse(r.stdout.trim() || "[]", []);
}

/// Relative on a remote (exec/readTextFile there resolve against THAT machine's
/// home — herdr.d.ts: "on that machine … its home by default"); absolute via
/// home() locally, where a relative path would land in the app process's cwd.
function dbPath(machine) {
  return machine ? ".cc-switch/cc-switch.db" : home() + "/.cc-switch/cc-switch.db";
}

/// The rc-mode probe result for one machine: {login} when a login rc file
/// exists (macOS keeps aliases in .bash_profile, which plain -ic never
/// reads — upstream issues #9013/#9015).
async function rcMode(machine) {
  if (!(shared(RC) ?? {})[machine ?? ""]) return null;
  let login = false;
  try { await readTextFile(machine ? ".bash_profile" : home() + "/.bash_profile", { on: machine }); login = true; } catch {}
  return { login };
}

/// The machine's home dir, absolute: home() locally; one exec on a remote,
/// memoized (paths must not depend on the app process's cwd or the cwd).
/// Exported for migrate.js: paths built as "$HOME/…" strings do NOT expand
/// when they travel as argv ($1) — callers need the real absolute form.
const homeCache = new Map();
export async function machineHome(machine) {
  if (!machine) return home();
  if (homeCache.has(machine)) return homeCache.get(machine);
  const r = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: machine });
  if (r.code !== 0 || !r.stdout.trim()) throw new Error("could not read $HOME on " + machine);
  homeCache.set(machine, r.stdout.trim());
  return homeCache.get(machine);
}

/// Read one text file on the machine (null when absent/unreadable — each
/// strategy decides whether that blocks the launch or just drops a guard).
async function readText(machine, rel, abs) {
  try { return await readTextFile(machine ? rel : abs, { on: machine }); } catch { return null; }
}

/// cc-switch's device-level config-dir override for one family, read from its
/// settings.json (snake_case keys, no serde rename — settings.rs:700/704;
/// the file lives at ~/.cc-switch/settings.json, settings.rs:526). An
/// unreadable file or an unset key means the family's default home. The
/// official legs pin the family's config-dir env to the SAME live home
/// cc-switch pins every terminal launch to (codex_terminal.rs:17; grok's
/// grok_launch env GROK_HOME) — the CLI must refresh its token where
/// cc-switch's store↔live reconciliation looks. A read override expands the
/// way upstream's resolve_override_path does (settings.rs:1228-1244): a bare
/// "~" is the machine home, a "~/"-prefixed value joins it, anything else
/// (relative or absolute) passes verbatim — the pin must not quote a literal
/// "~/…" that no shell then expands (F4).
async function ccSettingsRaw(machine, key) {
  const text = await readText(machine, ".cc-switch/settings.json", home() + "/.cc-switch/settings.json");
  const v = text ? parse(text, null) : null;
  if (v && typeof v === "object" && typeof v[key] === "string" && v[key].trim() !== "") return v[key].trim();
  return null;
}

async function expandOverridePath(machine, raw) {
  if (raw === "~") return machineHome(machine);
  if (raw.startsWith("~/") || raw.startsWith("~\\"))
    return (await machineHome(machine))
      + raw.slice(2).replace(/^[\\/]+/, "").split(/[\\/]+/).filter(c => c !== "").map(c => "/" + c).join("");
  return raw;
}

async function ccOverrideDir(machine, key, fallbackName) {
  const raw = await ccSettingsRaw(machine, key);
  if (raw !== null) return expandOverridePath(machine, raw);
  return (await machineHome(machine)) + "/" + fallbackName;
}

/// Mod-owned stable session root for a keyed Grok/Pi launch:
/// $HOME/.herdr-provider-menu/<app> (0700, sessions/history only; never
/// credentials or launch config). Official legs keep their live homes.
export async function stableSessionRoot(machine, app) {
  return (await machineHome(machine)).replace(/\/+$/, "") + "/.herdr-provider-menu/" + app;
}

/// The Codex home the launch pins (cc-switch codex_config_dir override,
/// else ~/.codex). Shared by keyed/official launch pins, officialSessionRoot,
/// find and place so a session lands where the resumed launch reads; tilde
/// forms are already expanded by ccOverrideDir, a relative override stays
/// verbatim (the existing AC6 launch contract).
async function codexLiveHome(machine) {
  return (await ccOverrideDir(machine, "codex_config_dir", ".codex")).replace(/\/+$/, "");
}

/// The Grok home the official launch pins (cc-switch grok_config_dir
/// override, else ~/.grok); same resolution shared by officialSessionRoot
/// and find.
async function grokLiveHome(machine) {
  return (await ccOverrideDir(machine, "grok_config_dir", ".grok")).replace(/\/+$/, "");
}

/// Pi's default session-directory slug for a working directory:
/// --<cwd without leading separator, / \ : replaced by ->--. Pi's
/// getDefaultSessionDirPath runs resolvePath(cwd) first (node path.resolve,
/// which strips a trailing slash); the trim here mirrors that normalization.
function piSessionDirName(cwd) {
  const root = String(cwd ?? "").replace(/\/+$/, "");
  return "--" + root.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-") + "--";
}

/// The person's per-machine extra argv, appended after caller-given ones.
function extraArgs(machine, extra) {
  return [...extra, ...splitArgs(String((shared(EXTRA) ?? {})[machine ?? ""] ?? ""))];
}

// ---------------------------------------------------------------------------
// Claude strategy.

/// Env names that would redirect claude to another identity; unset per launch
/// because settings.json's env block can only set, never unset. Names are facts;
/// the list mirrors cc-switch's CLAUDE_ACCOUNT_UNSET in full (login.rs:38-58
/// @3f1e6f309c6e — the securestorage pointer and the two CLI nesting markers
/// complete the mirror; audit F8). DESIGN.md §4.1, test T2.
export const UNSET = [
  "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL",
  "ANTHROPIC_MODEL", "ANTHROPIC_CUSTOM_HEADERS",
  "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_OAUTH_REFRESH_TOKEN", "CLAUDE_CODE_OAUTH_SCOPES",
  "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
  "CLAUDE_CODE_USE_GATEWAY", "CLAUDE_CODE_USE_MANTLE", "CLAUDE_CODE_USE_ANTHROPIC_AWS",
  "CLAUDE_SECURESTORAGE_CONFIG_DIR", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT",
];

/// A card herdr can rebuild per-launch: an env block carrying its own token
/// identity (BASE_URL optional — token-only means the official endpoint).
/// Official-account OAuth cards and routed contracts have no such env form:
/// they only work through cc-switch itself. DESIGN.md §4.3, test T10.
function launchableCard(settings) {
  const env = settings?.env;
  if (!env || typeof env !== "object" || Array.isArray(env)) return false;
  const has = k => typeof env[k] === "string" && env[k].trim() !== "";
  return has("ANTHROPIC_AUTH_TOKEN") || has("ANTHROPIC_API_KEY");
}

/// Per-launch argv for claude (Unix; Windows is Phase 2, DESIGN.md §4.2).
/// Takes the FINAL settings (launchSettings output). Never adds
/// --dangerously-skip-permissions: extra args are the caller's choice.
/// rc = {login} switches to the profile-following form: a shell-quoted
/// command string under bash -[l]ic, so the person's aliases AND functions
/// resolve claude (word vectors carry functions only). env -u still wraps it.
/// mcp = {text, only}: the MCP JSON rides the argv here (tokens included —
/// this builder is no longer a launch fallback; the launch path sources the
/// MCP JSON through the handoff as $PMM).
/// The inline argv shape (the credential rides the command line) — ADR 20
/// removed it as a launch fallback (launches always plant; both channels
/// dead → refusal). Kept as the rig's unit surface over the argv builders
/// and the documented contrast shape.
export function claudeArgv(settings, extra = [], rc = null, mcp = null) {
  const unset = UNSET.flatMap(u => ["-u", u]);
  const mcpWords = mcp ? ["--mcp-config", mcp.text, ...(mcp.only ? ["--strict-mcp-config"] : [])] : [];
  if (rc) {
    const line = ["claude", "--settings", JSON.stringify(settings), ...mcpWords, ...extra].map(shellQuote).join(" ");
    return ["env", ...unset, "bash", rc.login ? "-lic" : "-ic", line];
  }
  return ["env", ...unset, "claude", "--settings", JSON.stringify(settings), ...mcpWords, ...extra];
}

/// Top-level keys blocked with same-shape empties: T8-verified safe as empty
/// values, and identity-relevant (model routing, terminal look, picker note).
const TOP_DROPS = ["model", "theme", "attribution"];

/// The /model menu for a per-launch terminal: only tiers this card explicitly
/// configured (a leaked picker would offer another provider's models here);
/// no rows → replaceBuiltInOptions=false shows the built-in menu.
const TIERS = [
  ["opus", "Opus", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL_NAME", "ANTHROPIC_DEFAULT_OPUS_MODEL_DESCRIPTION"],
  ["fable", "Fable", "ANTHROPIC_DEFAULT_FABLE_MODEL", "ANTHROPIC_DEFAULT_FABLE_MODEL_NAME", "ANTHROPIC_DEFAULT_FABLE_MODEL_DESCRIPTION"],
  ["sonnet", "Sonnet", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL_NAME", "ANTHROPIC_DEFAULT_SONNET_MODEL_DESCRIPTION"],
  ["haiku", "Haiku", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME", "ANTHROPIC_DEFAULT_HAIKU_MODEL_DESCRIPTION"],
];

function envString(env, key) {
  const v = env[key];
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/// The 1M context marker is case-insensitive `[1m]` at the end of the model id.
function hasOneM(model) { return /\[1m\]\s*$/i.test(model ?? ""); }
function stripOneM(model) { return (model ?? "").replace(/\[1m\]\s*$/i, "").trim(); }

function modelPicker(env, providerName) {
  const rows = [];
  for (const [alias, label, key, nameKey, descKey] of TIERS) {
    const up = envString(env, key);
    if (!up) continue; // only tiers the card explicitly configured
    const name = envString(env, nameKey) || stripOneM(up);
    const fallback = (providerName.trim() ? providerName.trim() + " · " : "") + stripOneM(up) + (hasOneM(up) ? " · 1M" : "");
    rows.push({ model: alias, label: label + " · " + name, description: envString(env, descKey) || fallback });
  }
  return { replaceBuiltInOptions: rows.length > 0, options: rows };
}

/// Final per-launch settings = merged card + leak blocks + modelPicker.
/// Blocks: live-only env keys as "" (empty reads as unset), and live-only
/// TOP_DROPS keys as same-shape empties (verified safe). Every other live-only
/// top-level key inherits — machine preferences, and an unverified empty value
/// could invalidate the whole file (autoUpdatesChannel incident, 2026-11-19).
export function launchSettings(provider, liveText) {
  const ours = JSON.parse(JSON.stringify(provider.settings ?? {}));
  if (!ours.env || typeof ours.env !== "object" || Array.isArray(ours.env)) ours.env = {};
  const live = parse(liveText, null);
  if (live && typeof live === "object" && !Array.isArray(live)) {
    for (const [k, v] of Object.entries(live)) {
      if (k === "env") {
        if (v && typeof v === "object" && !Array.isArray(v))
          for (const name of Object.keys(v)) if (!(name in ours.env)) ours.env[name] = "";
      } else if (TOP_DROPS.includes(k) && !(k in ours)) {
        if (typeof v === "string") ours[k] = "";
        else if (v && typeof v === "object") ours[k] = Array.isArray(v) ? [] : {};
      }
    }
  }
  // a card-supplied lineup wins (a pool launch ships the pool's entries);
  // otherwise the env tiers spell the rows (the cc-switch card path)
  ours.modelPicker = (provider.settings && provider.settings.modelPicker) || modelPicker(ours.env, provider.name);
  return ours;
}

/// The bound-account leg of a claude official card, resolved ON THE LAUNCH
/// MACHINE (upstream claude_official.rs terminal_account:321-348). The
/// binding stores cc-switch's account key "<accountUuid>:<organizationUuid>"
/// (identity.rs:36-38) — never a path segment: the key maps to the account's
/// local_id through that machine's ~/.cc-switch/claude_accounts.json (the
/// table is per-machine and never syncs, claude_account/mod.rs:11/57-64), and
/// the dir is ~/.cc-switch/claude-accounts/<local_id>/config with local_id
/// 32 lowercase hex (upstream valid_local_id). The two id spaces never mix
/// (audit F2): the raw key names no path anywhere. Four shapes:
/// ① the config dir is on disk AND carries a detectable login
///   (.credentials.json — the Linux/Windows FileStore) → { dir }: pin it.
///   On macOS the credentials live in the Keychain, out of probe reach, so
///   ① is file-presence-only there and degrades to ③;
/// ② no detectable login, but the account IS the default slot's identity
///   (the oauthAccount cc-switch writes there on switch; the legacy spelling
///   .config.json answers on old machines — store.rs:52-60) → { plain }:
///   run on the default dir, no pin;
/// ③ the dir is on disk without a login and the default slot is another
///   account → { dir }: still pin it, the CLI runs its login flow there;
/// ④ the account is not on the machine (no table row, invalid local_id,
///   missing dir) → null: the caller refuses with the shared not-on-device
///   sentence — never a silent plain-start on whatever login happens to be
///   live.
/// One resolver, three consumers: the launch leg pins or refuses,
/// officialSessionRoot places copied sessions under the dir the launch would
/// pin (null there too for ② — the plain leg reads the default home), and
/// officialLoginFact maps the same shapes to the §7.5 presence display.
async function claudeAccountLeg(card, machine) {
  const s = await claudeAccountShape(card, machine, null);
  if (!s || s.shape === "off-device") return null;
  if (s.shape === "default-slot") return { plain: true };
  return { dir: s.dir };
}

/// The per-machine claude_accounts.json table (null when absent/unusable).
/// `memo` promise-memoizes the read so one panelRows refresh (one
/// readProviders call) reads the file once for that machine's bound cards;
/// standalone callers pass nothing and read their own.
async function claudeAccountTable(machine, memo) {
  if (memo && memo.table) return memo.table;
  const read = (async () => {
    const tableText = await readText(machine, ".cc-switch/claude_accounts.json", home() + "/.cc-switch/claude_accounts.json");
    const table = parse(tableText ?? "", null);
    return table && typeof table === "object" && !Array.isArray(table) ? table : null;
  })();
  if (memo) memo.table = read;
  return read;
}

/// The default slot's login as upstream Slot::global_config resolves it
/// (store.rs:51-61, Claude Code's own convention): a non-empty legacy
/// ~/.claude/.config.json wins; otherwise the default slot's profile is
/// ~/.claude.json at the HOME ROOT. Returns null when neither names an
/// account, else { key: "<accountUuid>:<organizationUuid>", email } — the
/// identity the bound shape-② test compares, and the email the §7.5
/// plain-card fact labels with.
async function claudeSlotLogin(machine) {
  const legacy = await readText(machine, ".claude/.config.json", home() + "/.claude/.config.json");
  const text = legacy != null && legacy.trim() !== ""
    ? legacy
    : await readText(machine, ".claude.json", home() + "/.claude.json");
  const slot = parse(text ?? "", null);
  const oauth = slot && typeof slot === "object" && !Array.isArray(slot) ? slot.oauthAccount : null;
  const field = v => (typeof v === "string" ? v.trim() : "");
  const account = oauth && typeof oauth === "object" ? field(oauth.accountUuid) : "";
  if (!account) return null;
  return { key: account + ":" + field(oauth.organizationUuid), email: field(oauth.email) };
}

/// The four shapes claudeAccountLeg's docstring spells out, resolved ON THE
/// MACHINE and returned discriminated so the leg decision and the §7.5
/// display map the same facts without re-reading: ① dir-login (dir on disk
/// with a detectable login; email is the table entry's), ② default-slot
/// (the account IS the default slot's identity), ③ dir-bare (dir on disk,
/// no login, a foreign default slot), ④ off-device (no table row, invalid
/// local_id, missing dir). The leg decisions live in claudeAccountLeg, the
/// display map in officialLoginFact — this function decides nothing.
async function claudeAccountShape(card, machine, memo) {
  const key = String(card.accountId ?? "");
  const table = await claudeAccountTable(machine, memo);
  const row = table ? table[key] : null;
  const localId = row && typeof row === "object" && !Array.isArray(row) ? row.local_id : null;
  if (typeof localId !== "string" || !/^[0-9a-f]{32}$/.test(localId)) return { shape: "off-device" };
  const rel = ".cc-switch/claude-accounts/" + localId + "/config";
  const dir = (await machineHome(machine)) + "/" + rel;
  if ((await exec("sh", ["-c", "test -d " + shellQuote(dir)], { on: machine })).code !== 0) return { shape: "off-device" };
  const email = row && typeof row.email === "string" ? row.email.trim() : "";
  if (await readText(machine, rel + "/.credentials.json", home() + "/" + rel) != null)
    return { shape: "dir-login", dir, email };
  if ((await claudeSlotLogin(machine))?.key === key) return { shape: "default-slot", email };
  return { shape: "dir-bare", dir };
}

const claudeHarness = {
  /// Tab/section title for the UIs (panel header, new-tab name).
  title: "Claude",

  /// The cc-switch app_type spellings this harness reads (grok's family
  /// lands as 'grokbuild' in cc-switch's own db, mac 2026-12-14).
  appTypes: ["claude"],

  /// herdr agent-table entries this harness unifies (HARNESS_AGENTS derives
  /// from this field).
  agents: ["claude"],

  /// cc-switch mcp_servers enable column, or null when the leg has no MCP
  /// surface (explicit null, never undefined).
  mcpColumn: "enabled_claude",

  /// launchAudit shape: "codex" = no-hooks/servers shape; "claude" = the
  /// settings/hooks blob walk.
  auditShape: "claude",

  /// cardNote reason -> sentence (the single copy source for both UIs).
  notes: {
    "not-on-device": "binds a Claude account that is not on this machine — add the account in cc-switch's auth center, or launch the card from a machine that has it.",
  },

  /// The common-config merge for claude: JSON objects, deep, common wins.
  mergeCommon(settings, common) { return deepMerge(settings, common); },

  classify(settings, meta, category) {
    // Official rows never reach the blob test: readProviders routes the
    // whole official category through the post-step (the legs fork on the
    // binding + current flag, not on settings this strategy cannot use).
    return { launchable: launchableCard(settings), reason: "" };
  },

  /// Reads the machine's live ~/.claude/settings.json first (unreadable →
  /// no blocks; upstream warns and proceeds the same way). The settings JSON
  /// goes through the handoff — RAM when the machine has /dev/shm, the
  /// transient temp channel otherwise (ADR 20). mcp = {servers, only} (T11): the MCP JSON
  /// rides the same handoff as a second assignment ($PMM → --mcp-config,
  /// --strict-mcp-config when only), so its tokens stay off the recorded
  /// command line too.
  async launch(card, machine, extra, rc, mcp, src, info = null) {
    if (card.official === "plain" || card.official === "account-dir") {
      // Official leg: no settings document, no key handoff — the identity is
      // claude's own login state. Bound: the four shapes claudeAccountLeg
      // resolves on the launch machine (pin the account's own persistent
      // config dir — the CLI refreshes its tokens IN PLACE there, no second
      // refresher domain — the isolation determination; the default-slot
      // shape runs plain, no pin). No MCP carry and no live-settings read:
      // the launch reads the dir claude itself owns. The UNSET hygiene still
      // applies (an env surface can set but never unset). An account that is
      // not on this machine refuses with the shared sentence (cardNote's
      // word) — it never plain-starts on whatever login is live.
      if (info) info.audit = await carryAudit(!sameMachine(machine, src) ? { settings: null, servers: null } : null, machine, src, undefined);
      let pin = "";
      if (card.official === "account-dir") {
        const leg = await claudeAccountLeg(card, machine);
        if (!leg) notOnDevice(card);
        if (leg.dir) pin = "CLAUDE_CONFIG_DIR=" + shellQuote(leg.dir) + " ";
      }
      const unset = UNSET.map(u => "-u " + shellQuote(u)).join(" ");
      const tail = extra.map(shellQuote).join(" ");
      return rc
        ? ["bash", "-c", "exec env " + unset + " bash " + (rc.login ? "-lic" : "-ic") + " " + shellQuote(pin + "claude" + (tail ? " " + tail : ""))]
        : ["bash", "-c", "exec env " + unset + " " + pin + "claude" + (tail ? " " + tail : "")];
    }
    const liveText = await readText(machine, ".claude/settings.json", home() + "/.claude/settings.json");
    const settings = launchSettings(card, liveText);
    // Hooks carry policy (docs/arch-carry-path-audit.md D1/D2): cross-machine
    // default strips the blob's hooks at this choke point — after
    // launchSettings, before anything stringifies. Advisory audit rides out
    // via info.audit for every cross launch (D3); same-machine: zero execs.
    const state = hooksState(machine, src, Boolean((shared(HOOKS) ?? {})[machine ?? ""]));
    const hadHooks = !!(settings.hooks && typeof settings.hooks === "object" && !Array.isArray(settings.hooks) && Object.keys(settings.hooks).length);
    if (state === "stripped") delete settings.hooks;
    if (info)
      info.audit = await carryAudit(state === "same-machine" ? null
        : claudeAuditPayload(settings, mcp),
        machine, src, state === "same-machine" ? "same-machine" : (hadHooks ? state : "absent"));
    const tail = extra.map(shellQuote).join(" ");
    const unset = UNSET.map(u => "-u " + shellQuote(u)).join(" ");
    const mcpLine = mcp
      ? ' --mcp-config "$PMM"' + (mcp.only ? " --strict-mcp-config" : "")
      : "";
    if (mcp) {
      return handoffSourced(machine, [
        ["PMS", JSON.stringify(settings)],
        ["PMM", JSON.stringify({ mcpServers: mcp.servers })],
      ], "PMS", rc
        ? 'export PMS PMM; exec env ' + unset + " bash " + (rc.login ? "-lic" : "-ic") + " "
          + shellQuote('claude --settings "$PMS"' + mcpLine + (tail ? " " + tail : ""))
        : 'exec env ' + unset + ' claude --settings "$PMS"' + mcpLine + (tail ? " " + tail : ""));
    }
    const planted = await plantSecret(machine, JSON.stringify(settings));
    if (!planted) throw new Error(NO_CHANNEL);
    // rc mode exports the JSON for the inner profile shell ($PMS); the
    // plain mode uses "$s" directly — bash never re-evaluates var values.
    return handoffScript(planted.file, rc
      ? 'export PMS="$s"; exec env ' + unset + " bash " + (rc.login ? "-lic" : "-ic") + " " + shellQuote('claude --settings "$PMS"' + (tail ? " " + tail : ""))
      : 'exec env ' + unset + ' claude --settings "$s"' + (tail ? " " + tail : ""));
  },

  /// Per-harness cross-source rule (the wrapper keeps the app-independent
  /// pool/official early returns): claude's payload endpoint slot is the
  /// settings env block.
  crossSourceClass(card) {
    if (typeof card?.settings?.env?.ANTHROPIC_BASE_URL === "string" && urlHostIsLoopback(card.settings.env.ANTHROPIC_BASE_URL))
      return "manager";
    return "vendor";
  },

  /// Official login presence fact (read by the readProviders §7.5 post-step).
  async officialLoginFact(card, machine, memo = null) {
    if (card?.official === "account-dir") {
      const s = await claudeAccountShape(card, machine, memo);
      if (s.shape === "dir-login" || s.shape === "default-slot")
        return { state: "present", label: s.email || "auth present" };
      // shape ③: the account's dir is on the machine but carries no login and
      // the default slot is another account — the CLI would run its login flow
      // there, so the honest presence fact is absence, never a validity claim
      if (s.shape === "dir-bare") return { state: "absent", label: "no login on device" };
      return { state: "off-device", label: "not on device" };
    }
    if (card?.official === "plain") {
      const slot = await claudeSlotLogin(machine);
      return slot ? { state: "present", label: slot.email || "auth present" }
        : { state: "absent", label: "no login on device" };
    }
    return null;
  },

  /// The directory a copied session must land in for an official bound
  /// claude card (account-dir leg; default-slot resolves null = default home).
  async officialSessionRoot(card, machine) {
    if (card.official === "account-dir") {
      const leg = await claudeAccountLeg(card, machine);
      if (!leg) notOnDevice(card);
      return leg.dir ?? null;
    }
    return null;
  },

  /// Session copy strategy (DESIGN.md ADR 12/31): find/place/resumeArgs/label.
  migrate: {
    label: "claude session",

    /// The live claude session for one workspace: the newest *.jsonl under
    /// ~/.claude/projects/<slug>/ (the file being appended now). Returns
    /// {uuid, dir, side} or null when the workspace has no session there.
    async find(machine, root) {
      const slug = slugOf(root);
      const r = await exec("sh", ["-c",
        'd="$HOME/.claude/projects/$1"; f=$(ls -t "$d"/*.jsonl 2>/dev/null | head -1);'
        + ' [ -n "$f" ] || exit 1; b=$(basename "$f" .jsonl);'
        + " printf '%s\\t%s' \"$(basename \"$f\" .jsonl)\" \"$d\";"
        + ' [ -d "$d/$(basename "$f" .jsonl)" ] && printf "\\tside"' + "; exit 0",
        "sh", slug], { on: machine });
      if (r.code !== 0 || !r.stdout.trim()) return null;
      const [uuid, dir, side] = r.stdout.trim().split("\t");
      return uuid ? { uuid, dir, side: side === "side" } : null;
    },

    /// Place the transcript (and its checkpoint side dir, file by file) into
    /// the target's slug dir under sessionRoot (official account-dir) or the
    /// default ~/.claude. Returns the resume uuid.
    async place(srcMachine, session, dstMachine, dstRoot, sessionRoot) {
      const home = sessionRoot ?? (await machineHome(dstMachine)) + "/.claude";
      const dstDir = home + "/projects/" + slugOf(dstRoot);
      await exec("sh", ["-c", 'mkdir -p "$1"', "sh", dstDir], { on: dstMachine });
      const b64 = await readSessionB64(srcMachine, session.dir + "/" + session.uuid + ".jsonl");
      if (b64 === null) throw new Error("read failed: the session transcript");
      await writeVerifiedB64(dstMachine, dstDir + "/" + session.uuid + ".jsonl", b64);
      if (session.side) {
        const list = await exec("sh", ["-c",
          'cd "$1" || exit 1; find . -type f | sed "s|^\./||"', "sh", session.dir + "/" + session.uuid],
          { on: srcMachine });
        for (const rel of list.stdout.split("\n").filter(Boolean)) {
          const data = await readSessionB64(srcMachine, session.dir + "/" + session.uuid + "/" + rel);
          if (data !== null) await writeVerifiedB64(dstMachine, dstDir + "/" + session.uuid + "/" + rel, data);
        }
      }
      return session.uuid;
    },

    /// claude: --resume <uuid> <prompt> (a prompt is required — a bare
    /// --resume can refuse on some tail states, measured 2026-11-24).
    resumeArgs(token, prompt) {
      return ["--resume", token, String(prompt ?? "").trim() || "continue"];
    },
  },
};

// ---------------------------------------------------------------------------
// Codex strategy (Phase 2). cc-switch stores a codex card as settings_config =
// { auth: {OPENAI_API_KEY} | string, config: "<toml text>" } and mirrors the
// card into the live ~/.codex/config.toml on switch. A per-launch terminal
// swaps the provider for ONE process with `codex -c key=value`, which layers
// ON config.toml per key: values change, keys never delete. The recipe
// mirrors cc-switch's terminal launcher (services/provider/codex_terminal.rs):
// the route table is rewritten under model_providers.custom with the key
// passed as env_key (never on the command line), live-only keys are either
// neutralized to no-effect values or the launch refuses ("switch to this
// card in cc-switch first"), matching upstream's uncovered-keys refusals.

/// The env var the rewritten route table reads the key from (upstream name).
export const CODEX_KEY_ENV = "CC_SWITCH_CODEX_API_KEY";
const CODEX_ROUTE = "custom";
const CODEX_BUILTIN = ["amazon-bedrock", "amazon-bedrock-runtime", "openai", "ollama", "lmstudio"];
const CODEX_RESERVED = ["openai", "ollama", "lmstudio"];

/// Floor/exclusive key sets as in cc-switch live/floor.rs — the keys a provider
/// switch writes (and therefore the keys a previous provider may leave behind).
const CODEX_FLOOR_TOP = ["model_provider", "openai_base_url", "model", "review_model", "model_reasoning_effort", "plan_mode_reasoning_effort", "disable_response_storage", "model_catalog_json", "experimental_bearer_token", "base_url", "wire_api"];
const CODEX_FLOOR_NESTED = [["agents", "default_subagent_model"], ["agents", "default_subagent_reasoning_effort"], ["memories", "extract_model"], ["memories", "consolidation_model"]];
const CODEX_EXCLUSIVE_TOP = ["web_search", "model_context_window", "model_auto_compact_token_limit", "model_supports_reasoning_summaries", "model_verbosity",
  // The row's own catalog pointer rides the overrides verbatim (Pi review):
  // same-machine it is honored as this provider's -c value (the spec's
  // "同机行内指针照旧通过"); cross-machine launch() refuses before we get here.
  "model_catalog_json"];
/// Live route-table keys that are client behavior, not credentials: leaving
/// them behind is harmless (upstream PROXY_KEPT_CLIENT_KEYS).
const CODEX_KEPT = ["request_max_retries", "stream_max_retries", "stream_idle_timeout_ms"];

/// Line-oriented TOML subset for cc-switch-written configs: [table] headers,
/// key = value with raw TOML values kept verbatim (strings, numbers, bools,
/// inline tables, flat arrays). Values are stored as their source text so
/// re-rendering needs no quoting round-trip; tomlString() only unwraps
/// quoted strings for comparisons.
function parseToml(text) {
  const out = {};
  let prefix = [];
  for (let line of String(text ?? "").split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith("#")) continue;
    const h = line.match(/^\[\s*(.+?)\s*\]$/);
    if (h) { prefix = h[1].split(".").map(k => tomlString(k) ?? k); continue; }
    const m = line.match(/^([^=]+?)\s*=\s*(.+)$/);
    if (!m) continue;
    const key = tomlString(m[1].trim()) ?? m[1].trim();
    out[[...prefix, key].join(".")] = stripTomlComment(m[2].trim());
  }
  return out;
}

/// Drop a trailing unquoted comment: quoted values keep any '#' inside the
/// quotes (a URL or token may contain one); bare values cut at " #".
function stripTomlComment(val) {
  if (val.startsWith('"')) return (val.match(/^"(?:[^"\\]|\\.)*"/) || [val])[0];
  if (val.startsWith("'")) return (val.match(/^'[^']*'/) || [val])[0];
  const i = val.indexOf(" #");
  return (i >= 0 ? val.slice(0, i) : val).trim();
}

/// The string inside a TOML quoted value, or null when raw is not a string.
function tomlString(raw) {
  if (raw == null) return null;
  const lit = raw.match(/^'([^']*)'$/);
  if (lit) return lit[1];
  const bas = raw.match(/^"((?:[^"\\]|\\.)*)"$/);
  if (bas) return bas[1].replace(/\\(["\\nrt])/g, (_, c) => ({ '"': '"', "\\": "\\", n: "\n", r: "\r", t: "\t" })[c]);
  return null;
}

function tomlKey(key) {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : "'" + key + "'";
}

/// Route classification for one codex card (mirrors live/project/codex.rs
/// third_party_route + the frontend's codexHasOwnRoute whitelist): launchable
/// ONLY when the card carries its own third-party route (a base_url table)
/// and a key. Everything else — router-only formats, built-ins, keyless
/// cards — refuses with a reason; official rows never reach here (the
/// readProviders post-step owns the whole official category — the legs fork
/// on the binding + current flag, not on a route table).
function classifyCodex(settings, meta, category) {
  if (meta?.is_full_url === true) return { launchable: false, reason: "router" };
  if (meta?.api_format === "openai_chat" || meta?.api_format === "anthropic") return { launchable: false, reason: "router" };
  const auth = settings?.auth;
  const key = typeof auth === "string" ? auth.trim()
    : auth && typeof auth === "object" && typeof auth.OPENAI_API_KEY === "string" ? auth.OPENAI_API_KEY.trim() : "";
  const toml = parseToml(settings?.config ?? "");
  const selector = tomlString(toml["model_provider"] ?? "") || null;
  const tablePath = id => "model_providers." + id;
  const tableOf = id => {
    const t = {};
    for (const [path, raw] of Object.entries(toml))
      if (path.startsWith(tablePath(id) + ".")) t[path.slice(tablePath(id).length + 1)] = raw;
    return t;
  };
  let table = null;
  if (!selector || selector === "openai") {
    // No selector (or "openai"): the legacy openai_base_url detour still names
    // a third-party endpoint; anything else follows Codex's own login.
    const detour = tomlString(toml["openai_base_url"] ?? "");
    if (!detour) return { launchable: false, reason: "follows-login" };
    table = { name: "'Custom'", base_url: JSON.stringify(detour), wire_api: "'responses'" };
  }
  else if (CODEX_RESERVED.includes(selector)) {
    // A reserved id with its own table: upstream rewrites those to custom.
    table = tableOf(selector);
    if (Object.keys(table).length === 0) return { launchable: false, reason: "builtin" };
  }
  else if (!CODEX_BUILTIN.includes(selector)) {
    table = tableOf(selector);
    if (Object.keys(table).length === 0) return { launchable: false, reason: "no-table" };
  }
  else return { launchable: false, reason: "builtin" }; // bedrock/ollama/lmstudio without a custom table
  if (!tomlString(table.base_url ?? "")) return { launchable: false, reason: "no-table" };
  if (tomlString(table.wire_api ?? "") === "chat") return { launchable: false, reason: "router" };
  const bearer = tomlString(table.experimental_bearer_token ?? "");
  if (!key && !bearer) return { launchable: false, reason: "no-key" };
  return { launchable: true, reason: "", toml, table, key: key || bearer };
}

// ---------------------------------------------------------------------------
// codex model-catalog synthesis (docs/arch-codex-catalog-synthesis.md).
// When the launch machine's live config.toml keeps a model_catalog_json
// pointer and the provider row sets no key of its own, codex would accept only
// the models that foreign catalog lists (upstream reads it ONCE at startup,
// unlocked, no fallback — a torn or missing file is a hard abort). Instead of
// refusing the launch, we synthesize a single-model catalog for the pinned
// model: an official name mirrors the machine's own `codex debug models
// --bundled` entry (the same binary that will parse it) with cc-switch's
// forced third-party mutations applied; anything else gets the neutral
// vendored entry. The coupling is to codex, not to cc-switch's tuning.

/// Vendored from cc-switch's codex_native_responses_template.json (MIT,
/// Copyright (c) 2025 Jason Young, github.com/farion1231/cc-switch): the
/// neutral third-party entry. Native /responses gateways reject `custom`
/// tools, so edits flow through shell_type="shell_command" with no freeform
/// apply_patch; reasoning keeps the conservative none/high pair.
const CODEX_NEUTRAL_CATALOG_ENTRY = {
  "slug": "native-responses-template",
  "display_name": "native-responses-template",
  "description": "native-responses-template",
  "base_instructions": "You are Codex, a coding agent. You and the user share the same workspace and collaborate to achieve the user's goals.",
  "default_reasoning_level": "high",
  "supported_reasoning_levels": [
    {
      "effort": "none",
      "description": "Disable Thinking"
    },
    {
      "effort": "high",
      "description": "Enabled Thinking"
    }
  ],
  "shell_type": "shell_command",
  "visibility": "list",
  "supported_in_api": true,
  "priority": 0,
  "supports_reasoning_summaries": true,
  "default_reasoning_summary": "none",
  "support_verbosity": false,
  "truncation_policy": {
    "mode": "bytes",
    "limit": 10000
  },
  "supports_parallel_tool_calls": false,
  "supports_image_detail_original": false,
  "context_window": 262144,
  "max_context_window": 262144,
  "effective_context_window_percent": 95,
  "experimental_supported_tools": [],
  "input_modalities": [
    "text",
    "image"
  ],
  "supports_search_tool": false
};

/// Parser-required fields (codex 0.148.0 rejects a catalog whose entries lack
/// supports_parallel_tool_calls — cc-switch#6661, openai/codex#38934) and the
/// preamble: rows missing them are backfilled from the neutral entry before
/// they count as a hit; rows that stay invalid are dropped. Backfillable =
/// hit, garbage or empty = null — the reference's normalize posture.
export function normalizeBundled(text) {
  let d = null;
  try { d = parse(text); } catch { return null; }
  const rows = d && Array.isArray(d.models) ? d.models : null;
  if (!rows || !rows.length) return null;
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== "object" || typeof row.slug !== "string" || !row.slug) continue;
    // Parser-required fields backfill from the CLASSIC template's values
    // (both true — the reference's fill_template_fields_from_static reads
    // gpt5_5_template.json, not the third-party neutral entry; a false
    // parallel flag would silently disable parallel tool calls on every
    // official row — hetero review, reference divergence).
    for (const k of ["supports_reasoning_summaries", "supports_parallel_tool_calls"])
      if (row[k] === undefined) row[k] = true;
    // base_instructions: the row's own model_messages.instructions_template,
    // verbatim (empty included — same as codex-rs's serializer); a row with
    // neither instructions form is invalid and dropped. Never fabricate the
    // neutral preamble onto an official row — that is the exact persona
    // replacement this synthesizer exists to avoid (hetero review).
    if (typeof row.base_instructions !== "string") {
      const t = row.model_messages && row.model_messages.instructions_template;
      if (typeof t !== "string") continue;
      row.base_instructions = t;
    }
    out.push(row);
  }
  // Deviation from the reference, deliberate: cc-switch nulls the WHOLE
  // catalog when any row stays invalid (it must list every model); we look
  // up one pinned model, so an unrelated broken row must not degrade it.
  return out.length ? { models: out } : null;
}

/// Codex's own model lookup (codex-rs construct_model_info_from_candidates,
/// via the reference's find_codex_official_model): longest slug-prefix first,
/// then one namespace level stripped (`openai/gpt-5.5`); case-sensitive. An
/// alias like `gpt-5.5-high` resolves to `gpt-5.5` instead of falling to the
/// neutral entry — the preamble-replacement degradation triggered needlessly
/// (hetero review, alias matching).
function officialHit(models, model) {
  const byPrefix = (m) => {
    let best = null;
    for (const r of models) {
      const slug = r && typeof r.slug === "string" ? r.slug : "";
      if (slug && m.startsWith(slug) && (!best || slug.length > best.slug.length)) best = { slug, row: r };
    }
    return best;
  };
  let hit = byPrefix(model);
  if (!hit && model.includes("/")) {
    const i = model.indexOf("/");
    const ns = model.slice(0, i), suffix = model.slice(i + 1);
    if (ns && !/[^A-Za-z0-9_-]/.test(ns) && !suffix.includes("/")) hit = byPrefix(suffix);
  }
  return hit;
}

/// The single-model catalog for one launch (pure). An official hit applies the
/// reference's forced third-party mutations — slug/priority/visibility, tier
/// and nux stripping, use_responses_lite=false (official-account protocol must
/// not leak to a third-party gateway), and the conditional window rewrite
/// (codex clamps context_window to max_context_window, so a configured window
/// rewrites BOTH or a stale official maximum silently caps it). A miss returns
/// the neutral entry with paired windows (config value or 128000), degraded.
export function catalogEntry(card, official) {
  const toml = card.toml ?? {};
  const model = tomlString(toml["model"] ?? "");
  // tomlString only unwraps quoted literals; a window is usually a bare TOML
  // number, so coerce both shapes (and reject garbage) here.
  const confWin = Number(String(toml["model_context_window"] ?? "").replace(/^['"]/, "").replace(/['"]$/, "")) || null;
  const hit = official && Array.isArray(official.models) ? officialHit(official.models, model) : null;
  if (hit) {
    const row = { ...hit.row };
    row.slug = model;
    row.priority = 1000; // single-model: index 0
    row.visibility = "list";
    row.service_tiers = [];
    row.additional_speed_tiers = [];
    row.availability_nux = null;
    row.upgrade = null;
    row.use_responses_lite = false;
    if (hit.slug !== model) row.display_name = model;
    else if (typeof row.display_name !== "string" || !row.display_name) row.display_name = model;
    if (confWin) { row.context_window = confWin; row.max_context_window = confWin; }
    const win = confWin || (typeof hit.row.context_window === "number" ? hit.row.context_window : null) || 128000;
    return { json: JSON.stringify({ models: [row] }), degraded: false, contextWindow: win };
  }
  const row = { ...CODEX_NEUTRAL_CATALOG_ENTRY,
    slug: model, display_name: model, description: model, use_responses_lite: false,
    // The reference's neutral builder applies the same five inserts on its
    // template (codex_catalog_model_entry) — mirrored so the fallback stays
    // byte-comparable with what cc-switch would emit (Pi review).
    priority: 1000, visibility: "list", service_tiers: [], additional_speed_tiers: [],
    availability_nux: null, upgrade: null };
  const win = confWin || 128000;
  row.context_window = win;
  row.max_context_window = win;
  return { json: JSON.stringify({ models: [row] }), degraded: official ? "model" : "probe", contextWindow: win };
}

/// The launch machine's own bundled catalog, normalized; cached per machine
/// for the session. Resolution parity with the launch (CS2): under rc mode the
/// probe rides the same bash -[l]ic form the launch uses — herdr's exec
/// carries the app process's environment, not a login shell's, so the two
/// would otherwise resolve different codex binaries. Any failure → null
/// (never throws): the neutral entry is the fallback.
const bundledCache = new Map();
export async function bundledModels(machine, rc = null) {
  // Keyed by machine AND resolution form: plain and rc launches resolve
  // codex through different environments (app-process vs login shell), so
  // one form's result must never answer for the other (review B1). Only
  // successful parses cache — a failed probe (absent codex, narrow PATH,
  // unreachable machine) retries next launch instead of degrading the
  // whole session (review W3).
  const key = (machine ?? "") + "\0" + (rc ? (rc.login ? "lic" : "ic") : "plain");
  if (bundledCache.has(key)) return bundledCache.get(key);
  let text = null;
  try {
    // debug models --bundled answers in milliseconds; 8s bounds a hung
    // wrapper script without ever racing a healthy probe (Pi review, N6).
    const r = rc
      ? await exec("bash", [rc.login ? "-lic" : "-ic", "codex debug models --bundled"], { on: machine, timeout: 8000 })
      : await exec("codex", ["debug", "models", "--bundled"], { on: machine, timeout: 8000 });
    if (r && r.code === 0 && typeof r.stdout === "string") text = r.stdout;
  } catch { /* absent codex / narrow PATH / bad output -> neutral fallback */ }
  const out = text ? normalizeBundled(text) : null;
  if (out) bundledCache.set(key, out);
  return out;
}

/// Pre-spawn staging (CS3): plant the catalog at the deterministic $TMPDIR
/// path via write-.part + atomic rename — codex reads the file once, unlocked,
/// at startup, so a plain overwrite could hand a concurrent same-provider
/// launch a torn read; rename is atomic on POSIX. A staging failure throws
/// HERE, before any tab exists. exec takes no stdin, so the body rides argv.
const tmpdirCache = new Map();
async function machineTmpdir(machine) {
  const key = machine ?? "";
  if (!tmpdirCache.has(key)) {
    const r = await exec("sh", ["-c", 'printf %s "${TMPDIR:-/tmp}"'], { on: machine });
    tmpdirCache.set(key, (r && typeof r.stdout === "string" && r.stdout.trim()) || "/tmp");
  }
  return tmpdirCache.get(key);
}

export async function stageCatalog(machine, slug, json) {
  let dest = "";
  let r = null;
  try {
    const dir = (await machineTmpdir(machine)).replace(/\/+$/, "");
    dest = dir + "/.herdr-codex-catalog-" + slug + ".json";
    // mktemp gives the part file a unique unpredictable name: concurrent
    // same-provider launches never share a part (a shared one re-opens the
    // torn-write window the rename exists to close), and a pre-planted
    // symlink at a predictable path cannot redirect the write. The body
    // rides MULTIPLE argv words (~96KB each, migrate.js CHUNK precedent):
    // the kernel caps a single argument at MAX_ARG_STRLEN (131,072 bytes on
    // 4KB pages — measured), and a real official entry already runs ~90KB,
    // so one word is one preamble-growth away from E2BIG (Pi review).
    // POSIX mv moves INTO a directory and reports success (mv -T is not
    // portable), so a directory squatting on the dest is detected upfront
    // and falls back to an unpredictable sibling name; a rename that FAILS
    // (a foreign regular file squatting in a sticky $TMPDIR — EPERM) falls
    // back the same way, keeping availability instead of a permanent
    // honest-looking refusal. stdout carries the path actually planted.
    // Chunk by BYTES (Buffer.byteLength), never by string length: a CJK
    // model name makes 96k characters ≈ 288k bytes and re-opens the cliff
    // (Pi review). Code points are never split, so the file is byte-exact.
    const chunks = [];
    let cur = "", bytes = 0;
    for (const ch of json) {
      const b = Buffer.byteLength(ch);
      if (bytes + b > 90000) { chunks.push(cur); cur = ch; bytes = b; }
      else { cur += ch; bytes += b; }
    }
    if (cur) chunks.push(cur);
    r = await exec("sh",
      ["-c", 'd="$1"; shift; if [ -d "$d" ]; then d="$(mktemp "${d%.json}.blocked.XXXXXX")" || exit 1; fi; p="$(mktemp "$d.XXXXXX")" || exit 1; for c in "$@"; do printf %s "$c" >> "$p" || { rm -f "$p"; exit 1; }; done; if mv "$p" "$d"; then printf %s "$d"; else f="$(mktemp "${d%.json}.blocked.XXXXXX")" && mv "$p" "$f" && printf %s "$f" || { rm -f "$p" "$f"; exit 1; }; fi', "sh", dest, ...chunks],
      { on: machine });
  } catch (e) {
    throw new Error("could not stage the model catalog on " + (machine ?? "this machine") + " (" + dest + "): " + String(e?.message ?? e));
  }
  const planted = r && r.code === 0 && typeof r.stdout === "string" ? r.stdout.trim() : "";
  if (planted.startsWith("/")) return planted;
  const why = r && r.stderr && String(r.stderr).trim() ? ": " + String(r.stderr).trim().slice(0, 160) : "";
  throw new Error("could not stage the model catalog on " + (machine ?? "this machine") + " (" + dest + ")" + why);
}

/// Per-launch argv for codex (Unix). Takes classifyCodex's output plus the
/// machine's live config.toml text. Key travels in the environment (never on
/// the command line — env_key beats a leftover bearer, upstream §codex_terminal);
/// CODEX_HOME is pinned so a shell-exported one cannot redirect the process.
/// rc = {login} switches to the profile-following bash -[l]ic form, same as claude.
/// The inline argv builder — like claudeArgv, no longer a launch fallback
/// (ADR 20); the rig exercises the override/refusal machinery through it.
export function codexArgv(card, liveText, liveLogin, extra = [], rc = null, homeDir = null, mcp = null, plain = false, staged = null) {
  const env = [CODEX_KEY_ENV + "=" + (card.key || "")];
  if (homeDir) env.push("CODEX_HOME=" + homeDir.replace(/\/+$/, "") + "/.codex");
  const mcpWords = mcp ? mcp.overrides.flatMap(o => ["-c", o]) : [];
  const words = ["codex", "--no-daemon", ...codexOverrides(card, liveText, liveLogin, plain, staged), ...mcpWords, ...extra];
  if (rc) return ["env", ...env, "bash", rc.login ? "-lic" : "-ic", words.map(shellQuote).join(" ")];
  return ["env", ...env, ...words];
}

/// The -c overrides: rewritten route table, the provider's own top/nested
/// fields, and neutralization of live-only leftovers (medium efforts, false
/// summaries); leftovers with no neutral form (catalog pointer, context
/// window, uncovered route-table keys, a selected profile) refuse the
/// launch, as upstream does. plain (cc-switch's own terminal's plain path):
/// the live file IS this provider's — every live-dependent check stands down.
function codexOverrides(card, liveText, liveLogin, plain = false, staged = null) {
  const toml = card.toml ?? {};
  const live = parseToml(liveText ?? "");
  const fail = keys => { throw new Error("codex config.toml keeps " + keys + " from the machine's current provider — switch to this provider in cc-switch first"); };
  if (!plain && "profile" in live) fail("a selected profile");

  const ours = {};
  for (const [k, raw] of Object.entries(card.table)) {
    if (k === "experimental_bearer_token") continue; // moved into the env var
    ours[k] = raw;
  }
  ours.env_key = JSON.stringify(CODEX_KEY_ENV);
  ours.requires_openai_auth = liveLogin ? "true" : "false";
  if (!ours.wire_api) ours.wire_api = "'responses'";
  if (!ours.supports_websockets) ours.supports_websockets = "false";
  const liveTablePrefix = "model_providers." + CODEX_ROUTE + ".";
  const uncovered = Object.keys(live).filter(p => p.startsWith(liveTablePrefix))
    .map(p => p.slice(liveTablePrefix.length))
    .filter(k => !(k in ours) && k !== "experimental_bearer_token" && !CODEX_KEPT.includes(k));
  if (!plain && uncovered.length) fail("model_providers.custom." + uncovered.join(", "));

  const out = ["model_provider='" + CODEX_ROUTE + "'",
    "model_providers." + CODEX_ROUTE + "=" + "{" + Object.entries(ours).map(([k, v]) => tomlKey(k) + "=" + v).join(",") + "}"];

  const model = tomlString(toml["model"] ?? "");
  const set = (path, raw) => out.push(path + "=" + raw);
  for (const k of ["model", "review_model", "model_reasoning_effort", "plan_mode_reasoning_effort"])
    if (toml[k] != null) set(k, toml[k]);
  for (const k of CODEX_EXCLUSIVE_TOP)
    if (toml[k] != null) set(k, toml[k]);
  for (const segs of CODEX_FLOOR_NESTED)
    if (toml[segs.join(".")] != null) set(segs.join("."), toml[segs.join(".")]);

  // Neutralize what the previous provider left in live and this provider
  // does not set. Stands down for plain: the live file is this provider's
  // own state — its "leftovers" are values cc-switch wrote for it on the
  // last switch (the catalog pointer, planned windows).
  if (!plain) {
    const written = new Set(out.map(o => o.slice(0, o.indexOf("="))));
    const neutral = { model_reasoning_effort: "'medium'", plan_mode_reasoning_effort: "'medium'", model_supports_reasoning_summaries: "false", model_verbosity: "'medium'" };
    for (const k of [...CODEX_FLOOR_TOP, ...CODEX_EXCLUSIVE_TOP]) {
      if (!(k in live) || written.has(k)) continue;
      if (["model_provider", "openai_base_url", "experimental_bearer_token", "base_url", "wire_api", "disable_response_storage", "web_search"].includes(k)) continue;
      if (k === "model_catalog_json" || k === "model_context_window" || k === "model_auto_compact_token_limit") {
        if (k === "model_catalog_json" && staged) { set(k, JSON.stringify(staged.pointer)); continue; }
        if (k === "model_context_window" && staged && staged.contextWindow) { set(k, String(staged.contextWindow)); continue; }
        fail(k);
      }
      if (k === "model" || k === "review_model") { if (model == null) fail(k); set(k, toml["model"]); continue; }
      if (neutral[k]) { set(k, neutral[k]); continue; }
      fail(k);
    }
    for (const segs of CODEX_FLOOR_NESTED) {
      const path = segs.join(".");
      if (!(path in live) || written.has(path)) continue;
      if (path.endsWith("default_subagent_reasoning_effort")) { set(path, "'medium'"); continue; }
      if (model == null) fail(path);
      set(path, toml["model"]);
    }
  }
  return out.flatMap(o => ["-c", o]);
}

/// Whether the live codex auth.json carries credential material (decides
/// requires_openai_auth, as upstream computes it from the disk login). The
/// caller passes the ONE home the launch resolved (F9: the keyed leg shares
/// its ccOverrideDir resolution — the flag reads the same home the launch
/// reads live config from and pins); with no override that home is still the
/// default ~/.codex, behavior unchanged.
async function codexLiveLogin(machine, liveHome) {
  const text = await readTextFile(liveHome + "/auth.json", { on: machine }).catch(() => null);
  const auth = parse(text, null);
  if (!auth || typeof auth !== "object") return false;
  return (typeof auth.OPENAI_API_KEY === "string" && auth.OPENAI_API_KEY.trim() !== "") || !!auth.tokens;
}

/// The session id a codex rollout's session_meta line carries
/// (payload.session_id; null when absent). The copy keeps the id as-is —
/// the resume argv is what needs it, and find only returns the path, so
/// this is where the id is actually in hand.
function codexSessionIdOf(rolloutText) {
  const nl = rolloutText.indexOf("\n");
  try {
    const meta = JSON.parse(nl === -1 ? rolloutText : rolloutText.slice(0, nl));
    const payload = meta?.payload && typeof meta.payload === "object" ? meta.payload : meta;
    return typeof payload.session_id === "string" && payload.session_id ? payload.session_id : null;
  } catch { return null; }
}

/// Rewrite a codex rollout's first line for the target root: cwd and
/// runtime_workspace_roots move; everything else (id included) stays.
export function recodeCodexMeta(rolloutText, dstRoot) {
  const nl = rolloutText.indexOf("\n");
  const head = nl === -1 ? rolloutText : rolloutText.slice(0, nl);
  const rest = nl === -1 ? "" : rolloutText.slice(nl);
  let meta;
  try { meta = JSON.parse(head); } catch { throw new Error("codex session_meta is not JSON"); }
  const payload = meta?.payload && typeof meta.payload === "object" ? meta.payload : meta;
  payload.cwd = dstRoot;
  if (Array.isArray(payload.runtime_workspace_roots)) payload.runtime_workspace_roots = [dstRoot];
  return JSON.stringify(meta) + rest;
}

const codexHarness = {
  title: "Codex",
  appTypes: ["codex"],

  /// herdr agent-table entries this harness unifies.
  agents: ["codex"],

  /// cc-switch mcp_servers enable column.
  mcpColumn: "enabled_codex",

  /// launchAudit shape: the no-hooks/servers shape.
  auditShape: "codex",

  /// cardNote reason -> sentence.
  notes: {
    "not-current": "binds an account that is not the current one — Codex refreshes its token in cc-switch's own home, and a second copy would rotation-desync it. Switch to it in cc-switch first.",
    router: "needs cc-switch's local router — switch there, not here.",
    "no-key": "has no API key — add one in cc-switch first.",
    "no-table": "has no route table (base_url) — fix the card in cc-switch first.",
    "follows-login": "has no route of its own — switch to it in cc-switch first.",
    builtin: "selects a built-in provider — switch to it in cc-switch first.",
  },

  /// The common-config merge for codex: TOML texts concatenated, the snippet's
  /// keys win (the parser lets later lines override earlier ones).
  mergeCommon(settings, common) {
    if (typeof common !== "string" || common.trim() === "") return settings;
    return { auth: settings.auth, config: String(settings.config ?? "") + "\n" + common };
  },

  classify(settings, meta, category) {
    return classifyCodex(settings, meta, category);
  },

  /// Reads the machine's live ~/.codex/config.toml (unreadable → no
  /// neutralization) and auth.json (login flag), pins CODEX_HOME. The key
  /// goes through the handoff — RAM when the machine has /dev/shm, the
  /// transient temp channel otherwise (ADR 20). mcp = {servers, only} (T11): each
  /// carried server becomes a -c mcp_servers.<name>={…} override; with the
  /// handoff the strings travel as sourced assignments ($PMMn → -c
  /// "$PMMn"), so their env tokens stay off the recorded command line.
  async launch(card, machine, extra, rc, mcp, src, info = null) {
    if (card.official === "not-current" || card.official === "live-home") {
      if (card.official === "not-current")
        throw new Error(card.name + " binds an account that is not the current one — Codex refreshes its token in cc-switch's own home, and a second copy would rotation-desync it. Switch to it in cc-switch first.");
      // Official leg: CODEX_HOME pins to cc-switch's live home — the
      // settings.json override cc-switch itself pins every terminal launch
      // to (codex_terminal.rs:17), else the default ~/.codex. No -c, no key
      // env, no catalog staging: the identity is codex's own login
      // materialized there, and the MCP set cc-switch manages is already in
      // the live config the launch reads. The key-env hygiene: a router key
      // must never ride an official launch (an env surface can set but
      // never unset — the claude UNSET precedent).
      if (info) info.audit = await carryAudit(!sameMachine(machine, src) ? { settings: null, servers: null } : null, machine, src, undefined);
      const live = await codexLiveHome(machine);
      const homeEnv = "export CODEX_HOME=" + shellQuote(live) + "; ";
      const tail = extra.map(shellQuote).join(" ");
      const quoted = "env -u " + shellQuote(CODEX_KEY_ENV) + " codex --no-daemon" + (tail ? " " + tail : "");
      return rc
        ? ["bash", "-c", homeEnv + "exec bash " + (rc.login ? "-lic" : "-ic") + " " + shellQuote(quoted)]
        : ["bash", "-c", homeEnv + "exec " + quoted];
    }
    // F9: one home per keyed launch. cc-switch's codex_config_dir override
    // resolves it (upstream pins the managed dir on every terminal launch,
    // codex_terminal.rs:90-100), and every consumer below shares the
    // resolution: this live-text read, the auth.json login probe
    // (codexLiveLogin) and the CODEX_HOME pin. No override → the default
    // ~/.codex, so existing keyed launches are unchanged. The pin itself
    // stays the verbatim resolved value (the official leg's shape — a
    // relative override passes through, resolve_override_path semantics);
    // the file reads absolutize a relative value against the machine home,
    // the convention codexLiveLogin already established.
    const resolvedHome = await codexLiveHome(machine);
    const liveHome = (resolvedHome.startsWith("/")
      ? resolvedHome
      : (await machineHome(machine)) + "/" + resolvedHome).replace(/\/+$/, "");
    const liveText = await readText(machine, liveHome + "/config.toml", liveHome + "/config.toml");
    // cc-switch's own terminal logic (codex_terminal.rs): a launch on the
    // machine whose database the providers came from, of the provider that
    // database marks current, runs against a live config.toml that IS this
    // provider's own state — catalog pointer included (cc-switch maintains
    // it per switch). Nothing in it is a foreign leftover, so every
    // live-dependent check stands down. Cross-machine never qualifies: the
    // current flag speaks for the source database, the live file lives on
    // the target.
    const plain = (machine ?? "") === (src ?? "") && !!card.current;
    // A row-carried catalog pointer dangles on any other machine — codex reads
    // it once at startup with no fallback, so the launch would abort before
    // the first turn (upstream-evidenced). Refuse before anything is staged.
    const rowCatalog = card.toml && card.toml["model_catalog_json"] != null;
    if (rowCatalog && (machine ?? "") !== (src ?? ""))
      throw new Error("this provider's config points model_catalog_json at its own machine's file — on another machine the path dangles and codex aborts at startup. Launch it on its machine, or clear the key from the provider's config");
    // The synthesis (arch-design layering): a foreign catalog pointer in the
    // live file, no key of our own -> stage a single-model catalog. D4's
    // consume point: responses routes only (exact or defaulted — chat-class
    // cards never get past classify; other spellings keep the old refusal).
    let staged = null;
    if (!plain && !rowCatalog) {
      const liveCatalog = parseToml(liveText ?? "")["model_catalog_json"];
      const wire = tomlString((card.table ?? {}).wire_api ?? "");
      const pinned = tomlString(card.toml?.["model"] ?? "");
      // A model-less row must keep the old refusal: synthesis without a
      // pinned model would write a null-slug entry codex rejects at startup
      // (review W4 — the error direction stays "admit less").
      if (liveCatalog !== undefined && pinned && (wire === null || wire === "responses")) {
        const official = await bundledModels(machine, rc);
        const entry = catalogEntry(card, official);
        // The dest mixes the pinned model into the name: two providers whose
        // names slugify alike must not share one catalog (review N1).
        // The name part folds (display only); the model part keeps case —
        // two providers pinning GPT-5.5 and gpt-5.5 must not share one
        // address while their staged entries differ (Pi review).
        const namePart = String(card.name ?? "x").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        const modelPart = pinned.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        const slug = (namePart + "-" + modelPart).slice(0, 80) || "x";
        staged = { pointer: await stageCatalog(machine, slug, entry.json), contextWindow: entry.contextWindow, degraded: entry.degraded };
      }
    }
    if (info) {
      info.degraded = staged ? staged.degraded : false;
      // Cross-machine advisory audit (docs/arch-carry-path-audit.md): the
      // codex card toml carries no path-consuming slots beyond what the
      // route refusal already guards, so the carried MCP set is the walk.
      info.audit = await carryAudit(!sameMachine(machine, src)
        ? { settings: null, servers: mcp ? mcp.servers : null } : null, machine, src, undefined);
    }
    const login = await codexLiveLogin(machine, liveHome);
    const homeEnv = "export CODEX_HOME=" + shellQuote(resolvedHome.replace(/\/+$/, "")) + "; ";
    if (mcp) {
      const overrides = mcpOverrides(mcp);
      const names = overrides.map((_, i) => "PMM" + i);
      const mcpWords = overrides.map((_, i) => ' -c "$PMM' + i + '"').join("");
      return handoffSourced(machine,
        [[CODEX_KEY_ENV, String(card.key ?? "")], ...overrides.map((o, i) => ["PMM" + i, o])],
        CODEX_KEY_ENV,
        "export " + [CODEX_KEY_ENV, ...names].join(" ") + "; " + homeEnv + (rc
          ? 'exec bash ' + (rc.login ? "-lic" : "-ic") + " "
            + shellQuote(["codex", "--no-daemon", ...codexOverrides(card, liveText, login, plain, staged)].map(shellQuote).join(" ") + mcpWords
              + (extra.length ? " " + extra.map(shellQuote).join(" ") : ""))
          : "exec codex --no-daemon " + codexOverrides(card, liveText, login, plain, staged).map(shellQuote).join(" ") + mcpWords
            + (extra.length ? " " + extra.map(shellQuote).join(" ") : "")));
    }
    const planted = await plantSecret(machine, String(card.key ?? ""));
    if (!planted) throw new Error(NO_CHANNEL);
    const quoted = ["codex", "--no-daemon", ...codexOverrides(card, liveText, login, plain, staged), ...extra].map(shellQuote).join(" ");
    const head = "export " + CODEX_KEY_ENV + '="$s"; ' + homeEnv;
    return handoffScript(planted.file, rc
      ? head + "exec bash " + (rc.login ? "-lic" : "-ic") + " " + shellQuote(quoted)
      : head + "exec " + quoted);
  },

  /// Optional pool leg hook: launchPool dispatches here when present; its
  /// absent default is the claude-shaped pool env path.
  async poolLaunch({ machine, profile, where, model, extra, rc, info }) {
    // the codex pool leg's own audit (the (b) ruling — no exit skips it):
    // the key's source is the panel host's profile, so the honest spelling
    // is src="" — a launch onto another machine audits as cross (the codex
    // convention: no hooks field), the overrides carry no path slots
    if (info) info.audit = await carryAudit(!sameMachine(machine, "") ? { settings: null, servers: null } : null, machine, "", undefined);
    return poolCodexArgv(machine, where.endpoint, profile.launchKey, model, extra, rc);
  },

  /// Per-harness cross-source rule: a non-launchable/router card or a loopback
  /// base_url table is manager-anchored (D7).
  crossSourceClass(card) {
    if (card.launchable === false || card.reason === "router") return "manager";
    for (const [k, v] of Object.entries(card.table ?? {}))
      if ((k === "base_url" || k.endsWith(".base_url")) && urlHostIsLoopback(String(v ?? "").replace(/^["']|["']$/g, "")))
        return "manager";
    return "vendor";
  },

  /// Official login presence fact at the resolved CODEX_HOME.
  async officialLoginFact(card, machine) {
    if (card?.official === "live-home" || card?.official === "not-current") {
      const live = await officialLiveHome(machine, "codex_config_dir", ".codex");
      return (await codexLiveLogin(machine, live))
        ? { state: "present", label: "auth present" }
        : { state: "unverified", label: "login unverified" };
    }
    return null;
  },

  /// Codex live-home session root (cc-switch's CODEX_HOME override or default).
  async officialSessionRoot(card, machine) {
    if (card.official === "live-home")
      return await codexLiveHome(machine);
    return null;
  },

  /// Session copy strategy (DESIGN.md ADR 12/31): find/place/resumeArgs/label.
  migrate: {
    label: "codex rollout",

    /// The live codex session for one workspace: the newest rollout whose
    /// session_meta line carries cwd == root. Returns {rel} (the rollout's
    /// path under <codexLiveHome>/sessions, shell-usable) or null.
    async find(machine, root) {
      const home = await codexLiveHome(machine);
      const r = await exec("sh", ["-c",
        'cd "$1/sessions" 2>/dev/null || exit 1;'
        + " n=$(printf '\"cwd\":\"%s\"' \"$2\");"
        + ' for f in $(find . -name "rollout-*.jsonl" -exec ls -t {} + 2>/dev/null); do'
        + ' head -1 "$f" | grep -qF "$n" && { printf %s "$f"; exit 0; };'
        + ' done; exit 1',
        "sh", home, root], { on: machine });
      if (r.code !== 0 || !r.stdout.trim()) return null;
      return { rel: r.stdout.trim() };
    },

    /// Place a codex session on the target: read the rollout, rewrite its
    /// first line for the target root, write it at the same relative path
    /// under sessionRoot (official) or codexLiveHome (keyed). Returns the
    /// session id the copy carries; a rollout with no usable id throws.
    async place(srcMachine, session, dstMachine, dstRoot, sessionRoot) {
      const srcHome = await codexLiveHome(srcMachine);
      const srcPath = srcHome + "/sessions/" + session.rel.replace(/^\.\//, "");
      const b64 = await readSessionB64(srcMachine, srcPath);
      if (b64 === null) throw new Error("read failed: the session rollout");
      const text = Buffer.from(b64, "base64").toString("utf8");
      const home = sessionRoot ?? await codexLiveHome(dstMachine);
      const abs = home + "/sessions/" + session.rel.replace(/^\.\//, "");
      await writeVerifiedB64(dstMachine, abs, Buffer.from(recodeCodexMeta(text, dstRoot), "utf8").toString("base64"));
      const id = codexSessionIdOf(text);
      if (!id) throw new Error("the copied codex rollout carries no session id — the copy is complete but the resume step cannot be built");
      return id;
    },

    /// codex: the resume subcommand shape, rig-checked.
    resumeArgs(token, prompt) {
      return ["resume", token, String(prompt ?? "").trim() || "continue"];
    },
  },
};

// ---------------------------------------------------------------------------
// Grok strategy (H2). Grok Build's only BYOK surface is a config.toml
// [model."<id>"] table — no -c flag, no per-launch env surface beyond the
// key/base-URL knobs — and its stored session token takes precedence over
// XAI_API_KEY on a default-home launch (H1 measured in the wild: a live
// cursor.com subscription session wins). So the identity channel is the
// measured one: a per-launch GROK_HOME scratch home (mktemp -d) with no
// auth.json in it — the planted key is authoritative, the real ~/.grok is
// never touched, and the scratch home's sessions outlive the terminal by
// design; keyed session data (agent-host/sessions + prompt history) is
// symlinked into the mod-owned stable store $HOME/.herdr-provider-menu/grok,
// so sessions survive across launches and copy/resume works. cc-switch rows for grok are hand-supplied today
// (upstream refuses grok terminals, DESIGN.md §11): settings_config =
// {api_key, base_url?, model?} — the key rides the handoff, the optional
// base_url and model ride the measured env knob and -m.

/// Env names that would redirect grok to another identity; unset per launch
/// before the assignments (the H1 measured surface plus GROK_HOME itself,
/// cleared so the scratch pin cannot race a rc's own export). The claude
/// UNSET precedent (invariant 3): a settings/env surface can set but never
/// unset, so the words run at exec time, after the recorded env is assembled.
export const GROK_UNSET = ["XAI_API_KEY", "GROK_XAI_API_BASE_URL", "GROK_MODELS_BASE_URL",
  "GROK_MODELS_LIST_URL", "GROK_DEFAULT_MODEL", "GROK_CLI_CHAT_PROXY_BASE_URL", "GROK_HOME"];

/// The scratch-home pattern, deliberately unquoted like plantVia's mktemp
/// spec: mktemp names are [A-Za-z0-9./]; a TMPDIR with whitespace makes
/// mktemp fail and the launch die loudly at the grokLaunch guard (never an
/// empty GROK_HOME — that would fall back to the real home).
const GROK_HOME_TMP = '${TMPDIR:-/tmp}/herdr-grok-home.XXXXXXXXXXXX';

function classifyGrok(settings) {
  const has = typeof settings?.api_key === "string" && settings.api_key.trim() !== "";
  return has ? { launchable: true, reason: "" } : { launchable: false, reason: "no-key" };
}

/// The grok launch for one identity — the vendor and pool legs share it: the
/// key plants through the handoff and reads as $s (never a value on the
/// recorded line, ADR 20); the scratch home is fresh per launch; endpoint
/// rides GROK_XAI_API_BASE_URL (omitted → api.x.ai default, measured); the
/// model pins via -m (omitted → the endpoint catalog's own default). No
/// permission flags ever ride the mod-built words (ADR 5 — approval stays
/// interactive; headless Task needs --always-approve and that is the
/// person's own extra args to add, never ours).
/// The grok identity-env hygiene (both legs): GROK_UNSET spelled as env -u
/// words, run at exec time after the assignments are assembled.
const GROK_UNSET_HYGIENE = GROK_UNSET.map(u => "-u " + shellQuote(u)).join(" ");

/// Both grok legs resolve the family command in the pane's own shell — the
/// chain walks the whole grok family — grok, the cursor-agent compat name,
/// then the cursor table entry's `agent` command (herdr's own spelling) —
/// so a cursor-only machine launches `agent`, not a missing `grok`.
const GROK_RESOLVE = 'b=$(command -v grok 2>/dev/null) || true; [ -x "$b" ] || b=$HOME/.local/bin/grok; '
  + '[ -x "$b" ] || b=$(command -v cursor-agent 2>/dev/null) || true; '
  + '[ -x "$b" ] || b=$(command -v agent 2>/dev/null) || true; '
  + '[ -x "$b" ] || b=$HOME/.local/bin/agent; '
  + '[ -x "$b" ] || { echo \'grok is not installed — looked in PATH, ~/.local/bin, and the cursor-agent/agent compat names\'; exit 1; };';

/// Resolving to the compat names is not enough (both legs): an UNMIGRATED
/// machine's agent/cursor-agent is the Cursor CLI — the same binary family
/// name with a different surface (no -m, no XAI_API_KEY, no GROK_HOME
/// config), and a provider launch under it would put the card's identity on
/// the user's cursor.com account instead of refusing. The gate passes the
/// grok install's own layout (the ~/.grok ancestry of its symlinks) or a
/// version line naming grok — measured: the migrated agent prints
/// "grok 2.0.15 ... [unified]" — and dies honestly otherwise.
const GROK_GATE = 'case "$b" in */.grok/*) ;; *) "$b" --version 2>/dev/null | grep -qi grok || { echo \'the agent command here is the Cursor CLI, not Grok Build — run `agent update --channel grok` (or install grok) to launch provider cards\'; exit 1; } ;; esac; ';

async function grokLaunch(machine, key, endpoint, model, extra, rc, catalog) {
  const planted = await plantSecret(machine, String(key ?? ""));
  if (!planted) throw new Error(NO_CHANNEL);
  const unset = GROK_UNSET_HYGIENE;
  // the scratch home is captured then guarded: a failed mktemp (whitespace
  // TMPDIR, full disk) dies loudly HERE — an empty GROK_HOME must never
  // reach grok, whose unset-home fallback (the real ~/.grok and its stored
  // session token) is the exact trap this channel exists to dissolve
  const home = 'h="$(mktemp -d ' + GROK_HOME_TMP
    + ')" || { echo \'grok scratch home failed (TMPDIR?) — relaunch from the menu\'; exit 1; };';
  // Both modes resolve the family command in the pane's own shell (login on
  // macOS/WSL, interactive on Linux — the shell whose rc files hold the
  // person's real PATH; the /bin/sh fallback exports its runtime PATH first).
  // No inner login shell wraps the exec: grok has no alias/function
  // convention (the claude() case), and the resolved "$b" is an absolute
  // path (MAGPIE_BIN's precedent, generalized to the family).
  const resolve = GROK_RESOLVE;
  const tail = [...(model ? ["-m", model] : []), ...extra].map(shellQuote).join(" ");
  // An endpoint defines the gateway model as BYOK in the scratch home's
  // config.toml: env_key keeps the key in the environment (never on disk),
  // api_backend follows the gateway's own per-model advertisement (api_types
  // — responses, grok's native protocol, when the gateway lists it, else the
  // chat-completions default), and the catalog's context/output valves ride
  // along. The env override knob (GROK_XAI_API_BASE_URL) pins the xAI
  // Responses default, which Grok's daemon rejects when the advertisement
  // says chat completions — measured on the real machine (the daemon exits
  // during startup and the TUI shows the mismatch sentence). Quoted TOML
  // keys keep catalog spellings (minimax-cn/MiniMax-M4) legal; -m selects
  // the model by its id.
  // Resolving to the compat names is not enough — the gate (GROK_GATE,
  // shared with the official leg) dies honestly on the Cursor CLI.
  const gate = GROK_GATE;
  let cfg = "";
  if (endpoint && model) {
    const q = v => JSON.stringify(String(v));
    const url = String(endpoint).trim().replace(/\/+$/, "").replace(/\/v1$/, "") + "/v1";
    const backend = (catalog?.backends?.[model] ?? []).includes("responses") ? "responses" : "chat_completions";
    cfg = "[model." + q(model) + "]\n"
      + "base_url = " + q(url) + "\n"
      + "env_key = \"XAI_API_KEY\"\n"
      + "api_backend = " + q(backend) + "\n"
      + (Number(catalog?.windows?.[model]) > 0 ? "context_window = " + Number(catalog.windows[model]) + "\n" : "")
      + (Number(catalog?.outputs?.[model]) > 0 ? "max_completion_tokens = " + Number(catalog.outputs[model]) + "\n" : "");
  }
  const write = cfg
    ? "printf '%s\\n' " + shellQuote(cfg) + " > \"$h/config.toml\" || { echo 'grok config write failed — relaunch from the menu'; exit 1; }; "
    : "";
  // Keyed sessions live in a mod-owned stable store, never in live ~/.grok
  // or the ephemeral TMPDIR scratch dir: the scratch config world stays
  // per-launch, while sessions survive and can be found/copied/resumed.
  const store = '(umask 077; mkdir -p "$HOME/.herdr-provider-menu/grok/agent-host/sessions" "$HOME/.herdr-provider-menu/grok/sessions" "$h/agent-host"'
    + ' && ln -s "$HOME/.herdr-provider-menu/grok/agent-host/sessions" "$h/agent-host/sessions"'
    + ' && ln -s "$HOME/.herdr-provider-menu/grok/sessions" "$h/sessions")'
    + " || { echo 'grok session store failed — relaunch from the menu'; exit 1; }; ";
  const body = home + " " + store + " " + resolve + " " + gate + write + " exec env " + unset + ' GROK_HOME="$h" XAI_API_KEY="$s"'
    + (endpoint && !cfg ? " GROK_XAI_API_BASE_URL=" + shellQuote(String(endpoint).trim()) : "")
    + ' "$b"' + (tail ? " " + tail : "");
  return handoffScript(planted.file, body);
}

const grokHarness = {
  /// Tab/section title for the UIs (panel header, new-tab name).
  title: "Grok",
  appTypes: ["grok", "grokbuild"],

  /// herdr agent-table entries this harness unifies (grok and cursor are two
  /// entries for ONE CLI since the 2.0 unification).
  agents: ["grok", "cursor"],

  /// No per-launch MCP surface (fit gate criterion 6: MCP is config-file
  /// only) — explicit null.
  mcpColumn: null,

  /// launchAudit shape: the no-hooks/servers shape.
  auditShape: "codex",

  /// cardNote reason -> sentence.
  notes: {
    "not-current": "binds an account that is not the current one — Grok refreshes its token in cc-switch's own home, and a second copy would rotation-desync it. Switch to it in cc-switch first.",
    "no-key": "has no API key — add one as the grok row's api_key in cc-switch first.",
  },

  /// The common-config merge for grok: JSON objects, deep, common wins
  /// (the claude shape — grok rows are JSON, not codex's TOML text).
  mergeCommon(settings, common) { return deepMerge(settings, common); },

  classify(settings, meta, category) {
    // Official rows never reach the key test: readProviders routes the
    // whole official category through the post-step.
    return classifyGrok(settings);
  },

  /// The identity rides env only (no settings document, no config file —
  /// the scratch home holds nothing but the sessions grok itself writes).
  /// No MCP carry (fit gate criterion 6: grok's MCP surface is config-file
  /// only, no per-launch flag). mcp/src ride the signature for the registry
  /// contract; the audit names the cross-machine hop when one happens.
  async launch(card, machine, extra, rc, mcp, src, info = null) {
    if (card.official === "not-current" || card.official === "live-home") {
      if (card.official === "not-current")
        throw new Error(card.name + " binds an account that is not the current one — Grok refreshes its token in cc-switch's own home, and a second copy would rotation-desync it. Switch to it in cc-switch first.");
      // Official leg: GROK_HOME pins to cc-switch's live home — the
      // grok_config_dir override cc-switch itself pins every terminal
      // launch to (grok_launch env GROK_HOME), else the default ~/.grok —
      // set AFTER the UNSET list (GROK_HOME rides it: a caller env must
      // not win). No key plant: the identity is grok's own stored login,
      // whose session token outranks XAI_API_KEY anyway (H1). The resolve
      // chain and the Cursor-CLI gate are the keyed leg's own (shared
      // consts) — same family command, same honest gate.
      if (info) info.audit = await carryAudit(!sameMachine(machine, src) ? { settings: null, servers: null } : null, machine, src, undefined);
      const live = await grokLiveHome(machine);
      const tail = extra.map(shellQuote).join(" ");
      return ["bash", "-c", GROK_RESOLVE + " " + GROK_GATE + " exec env " + GROK_UNSET_HYGIENE
        + " GROK_HOME=" + shellQuote(live) + ' "$b"' + (tail ? " " + tail : "")];
    }
    if (info)
      info.audit = await carryAudit(!sameMachine(machine, src)
        ? { settings: null, servers: null } : null, machine, src, undefined);
    const s = card.settings ?? {};
    return grokLaunch(machine, s.api_key,
      typeof s.base_url === "string" ? s.base_url.trim() : "",
      typeof s.model === "string" ? s.model.trim() : "", extra, rc);
  },

  /// Optional pool leg hook (absent default = claude-shaped pool env path).
  async poolLaunch({ machine, profile, where, model, extra, rc, info }) {
    // the grok pool leg: same key discipline and src="" audit convention as
    // the codex one. No context/output valve env here — grok reads the
    // gateway catalog row's own context_window (H1: the gateway's /models
    // row is what its catalog honors; the undeclared-row default is grok's
    // own 256000, not a value this mod invents). grokLaunch plants, pins the
    // scratch home, and carries the pinned catalog id via -m.
    if (info) info.audit = await carryAudit(!sameMachine(machine, "") ? { settings: null, servers: null } : null, machine, "", undefined);
    return grokLaunch(machine, profile.launchKey, where.endpoint, model, extra, rc, where);
  },

  /// Per-harness cross-source rule: grok's top-level base_url slot loopback
  /// is manager-anchored (D7).
  crossSourceClass(card) {
    if (typeof card?.settings?.base_url === "string" && urlHostIsLoopback(card.settings.base_url))
      return "manager";
    return "vendor";
  },

  /// Official login presence fact: auth.json exists at the resolved home.
  async officialLoginFact(card, machine) {
    if (card?.official === "live-home" || card?.official === "not-current") {
      const live = await officialLiveHome(machine, "grok_config_dir", ".grok");
      const present = (await readTextFile(live + "/auth.json", { on: machine }).catch(() => null)) != null;
      return present ? { state: "present", label: "auth present" }
        : { state: "unverified", label: "login unverified" };
    }
    return null;
  },

  /// Live-home session root (cc-switch grok_config_dir override or default).
  async officialSessionRoot(card, machine) {
    if (card.official === "live-home")
      return await grokLiveHome(machine);
    return null;
  },

  /// Session copy strategy (DESIGN.md ADR 12/31): find/place/resumeArgs/label.
  migrate: {
    label: "grok session",

    /// Grok 2.0.15 agent-host store: the newest session whose meta.json
    /// workspacePaths contains root, across the live home and the mod-owned
    /// keyed store. Returns {id, dir} or null. Legacy sessions/<encoded>/<id>/
    /// storage is deferred (no verified fixture).
    async find(machine, root) {
      const live = await grokLiveHome(machine);
      const stable = await stableSessionRoot(machine, "grok");
      const dirs = [live + "/agent-host/sessions", stable + "/agent-host/sessions"];
      const want = String(root ?? "").replace(/\/+$/, "");
      const r = await exec("sh", ["-c",
        'for d in "$@"; do [ -d "$d" ] || continue;'
        + ' for f in "$d"/*/meta.json; do [ -f "$f" ] || continue;'
        + ' m=$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f" 2>/dev/null || echo 0);'
        + ' printf "%s\t%s\t" "$f" "$m"; base64 < "$f" | tr -d "\n"; printf "\n";'
        + ' done; done; exit 0',
        "sh", ...dirs], { on: machine });
      if (r.code !== 0 || !r.stdout.trim()) return null;
      const cands = [];
      for (const line of r.stdout.split("\n")) {
        if (!line) continue;
        const i1 = line.indexOf("\t"), i2 = line.indexOf("\t", i1 + 1);
        if (i1 < 0 || i2 < 0) continue;
        const path = line.slice(0, i1), mtime = Number(line.slice(i1 + 1, i2)) || 0;
        let meta;
        try { meta = JSON.parse(Buffer.from(line.slice(i2 + 1), "base64").toString("utf8")); } catch { continue; }
        if (!meta || typeof meta !== "object") continue;
        const id = typeof meta.sessionId === "string" ? meta.sessionId : "";
        const dir = path.slice(0, path.lastIndexOf("/"));
        const dirId = dir.slice(dir.lastIndexOf("/") + 1);
        if (!id || id !== dirId) continue;
        const ws = Array.isArray(meta.workspacePaths)
          ? meta.workspacePaths.map(p => String(p ?? "").replace(/\/+$/, "")) : [];
        if (!ws.includes(want)) continue;
        const score = Number(meta.updatedAtMs) > 0 ? Number(meta.updatedAtMs) : mtime * 1000;
        cands.push({ id, dir, score });
      }
      cands.sort((a, b) => b.score - a.score);
      return cands.length ? { id: cands[0].id, dir: cands[0].dir } : null;
    },

    /// Copy the whole session dir (binary-safe, including any sqlite WAL
    /// sidecars present) under sessionRoot/agent-host/sessions/<id> or the
    /// mod-owned keyed store; rewrite meta.json workspacePaths to dstRoot.
    async place(srcMachine, session, dstMachine, dstRoot, sessionRoot) {
      const dir = String(session.dir ?? "").replace(/\/+$/, "");
      const metaB64 = await readSessionB64(srcMachine, dir + "/meta.json");
      if (metaB64 === null) throw new Error("read failed: the grok session metadata");
      let meta;
      try { meta = JSON.parse(Buffer.from(metaB64, "base64").toString("utf8")); }
      catch { throw new Error("the grok session metadata is not JSON"); }
      const dirBase = dir.slice(dir.lastIndexOf("/") + 1);
      if (session.id != null && String(session.id) !== dirBase)
        throw new Error("the grok session descriptor id does not match its directory");
      const id = typeof meta?.sessionId === "string" ? meta.sessionId : "";
      if (!id) throw new Error("the grok session carries no session id — cannot build the resume step");
      if (id !== dirBase) throw new Error("the grok session metadata id does not match its directory");
      if (!/^[A-Za-z0-9._-]+$/.test(id) || id === "." || id === "..")
        throw new Error("the grok session id is not path-safe");
      meta.workspacePaths = [dstRoot];
      const root = (sessionRoot ?? await stableSessionRoot(dstMachine, "grok")).replace(/\/+$/, "");
      const dstDir = root + "/agent-host/sessions/" + id;
      const list = await exec("sh", ["-c",
        'cd "$1" || exit 1; find . -type f | sed "s|^\./||"', "sh", dir],
        { on: srcMachine });
      if (list.code !== 0) throw new Error("could not list the grok session files");
      for (const rel of list.stdout.split("\n").filter(Boolean)) {
        if (rel === "meta.json") continue;
        const data = await readSessionB64(srcMachine, dir + "/" + rel);
        if (data === null) throw new Error("read failed: " + rel);
        await writeVerifiedB64(dstMachine, dstDir + "/" + rel, data);
      }
      await writeVerifiedB64(dstMachine, dstDir + "/meta.json", Buffer.from(JSON.stringify(meta), "utf8").toString("base64"));
      return id;
    },

    /// grok: --resume <id> <prompt> (the prompt is a positional message;
    /// measured on 2.0.15 against the agent-host session layout).
    resumeArgs(token, prompt) {
      return ["--resume", token, String(prompt ?? "").trim() || "continue"];
    },
  },
};

// ---------------------------------------------------------------------------
// Pi strategy (H3). Pi's identity surface is the per-launch agent config
// directory (--agent-dir / PI_CODING_AGENT_DIR, docs/pi-coding-agent.research.md):
// a fresh mktemp-dir scratch agent dir gets a generated models.json defining
// one custom provider ("herdr"), so the card's endpoint, wire api and model
// list never touch the real ~/.pi/agent and no stored auth.json can outrank
// the card's key (pi's credential precedence is --api-key > auth.json >
// models.json apiKey > provider env vars; the scratch dir carries no stored
// credential — its auth.json is an empty {} — and the models.json apiKey is
// the env reference "$HERDR_PI_KEY",
// so the planted key wins over every ambient provider key — measured with a
// decoy OPENAI_API_KEY, 2026-12-15). cc-switch stores a Pi card as its
// models.json provider node (settings_config = {name?, baseUrl, apiKey, api,
// models, headers?, compat?, …}, services/provider/pi.rs); the card node is
// copied into the scratch models.json verbatim except a literal apiKey, which
// becomes the "$HERDR_PI_KEY" reference planted through the handoff. A
// reference apiKey ($NAME / ${NAME} / !command) stays verbatim: pi resolves
// it on the target at request time (its documented syntax) and the mod never
// sees a secret to plant.

/// Env names that would redirect pi to another identity; unset per launch
/// before the assignments. PI_CODING_AGENT_DIR is the agent-dir pin itself
/// (the scratch dir overrides any rc export); PI_CODING_AGENT_SESSION_DIR
/// would point sessions outside the scratch world; HERDR_PI_KEY is the
/// mod's own planted-key channel (cleared so an ambient value cannot bleed
/// before the assignment). Provider API-key env vars are NOT cleared: the
/// models.json apiKey sits above them in pi's documented precedence (measured
/// with a decoy OPENAI_API_KEY) and clearing them would break cards whose
/// documented $NAME key reference names one of those variables.
export const PI_UNSET = ["PI_CODING_AGENT_DIR", "PI_CODING_AGENT_SESSION_DIR", "HERDR_PI_KEY"];

/// The scratch-agent-dir pattern, deliberately unquoted like grok's TMPDIR
/// spec: a TMPDIR with whitespace makes mktemp fail and the launch dies
/// loudly at the guard (never an empty PI_CODING_AGENT_DIR — that would fall
/// back to the real ~/.pi/agent and its stored credentials).
const PI_HOME_TMP = '${TMPDIR:-/tmp}/herdr-pi-home.XXXXXXXXXXXX';

/// The provider key the scratch models.json registers the card's node under
/// (a custom id, so no built-in provider env var or catalog entry can claim
/// the selected model; --provider/--model pin it explicitly).
const PI_PROVIDER = "herdr";

/// The scratch provider's apiKey value for a literal card key: pi interpolates
/// $NAME from the process environment at request time (docs/models.md); the
/// planted key reaches the process as HERDR_PI_KEY and never lands in the
/// scratch models.json (the handoff itself is RAM, or the transient 0600 temp
/// file on no-RAM machines — ADR 20).
const PI_KEY_REF = "$HERDR_PI_KEY";

const PI_UNSET_HYGIENE = PI_UNSET.map(u => "-u " + shellQuote(u)).join(" ");

/// Resolve the pi command in the pane's own shell (PATH first, then the
/// installer's ~/.local/bin symlink, then the managed install's
/// ~/.pi/agent/bin launcher) and exec the absolute path — the GUI PATH is
/// short, and the binary's own launcher resolves the managed node runtime.
const PI_RESOLVE = 'b=$(command -v pi 2>/dev/null) || true; [ -x "$b" ] || b=$HOME/.local/bin/pi; '
  + '[ -x "$b" ] || b=$HOME/.pi/agent/bin/pi; '
  + '[ -x "$b" ] || { echo \'pi is not installed — looked in PATH, ~/.local/bin, and ~/.pi/agent/bin\'; exit 1; };';

/// Mirror pi's documented config-value syntax (dist/core/resolve-config-value.js):
/// a leading "!" is a shell command; an unescaped $NAME or ${NAME} is an env
/// template ("$$" and "$!" escape a literal $ and !). Anything else is the
/// credential itself and travels the handoff. Returns "command" | "env" |
/// "literal" | "none".
function piKeyKind(value) {
  const s = typeof value === "string" ? value : "";
  if (!s) return "none";
  if (s.startsWith("!")) return "command";
  let i = 0;
  while (i < s.length) {
    const d = s.indexOf("$", i);
    if (d < 0) break;
    const n = s[d + 1];
    if (n === "$" || n === "!") { i = d + 2; continue; }
    if (n === "{") {
      const end = s.indexOf("}", d + 2);
      if (end >= 0) {
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s.slice(d + 2, end))) return "env";
        i = end + 1; continue;
      }
      i = d + 1; continue;
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*/.test(s.slice(d + 1))) return "env";
    i = d + 1;
  }
  return "literal";
}

/// Decode pi's literal escapes ("$$" → "$", "$!" → "!") for a value already
/// classified literal: pi applies them when resolving models.json, and a
/// planted env value is never re-parsed — the handoff must carry the resolved
/// form.
function piLiteralValue(value) {
  return String(value).replace(/\$([$!])/g, "$1");
}

/// Rewrite literal provider/model header values to env references (pi's
/// models.json resolves header values like apiKey) and return the extra
/// [name, value] handoff assignments; a literal header secret therefore
/// never lands in the persistent scratch models.json. Reference headers
/// ($NAME / !command) stay verbatim for pi to resolve on the target.
function piScrubHeaderSecrets(node) {
  const out = [];
  let n = 0;
  const scrub = headers => {
    if (!headers || typeof headers !== "object" || Array.isArray(headers)) return;
    for (const [k, v] of Object.entries(headers)) {
      if (typeof v !== "string" || v === "" || piKeyKind(v) !== "literal") continue;
      const name = "HERDR_PI_HDR_" + n++;
      headers[k] = "$" + name;
      out.push([name, piLiteralValue(v)]);
    }
  };
  scrub(node.headers);
  if (Array.isArray(node.models))
    for (const m of node.models) if (m && typeof m === "object" && !Array.isArray(m)) scrub(m.headers);
  return out;
}

/// One Pi card's provider-node facts (cc-switch stores the models.json
/// provider node verbatim in settings_config). A custom model needs a baseUrl
/// and an api at provider or model level, and a model list with at least one
/// id (pi's models.json schema; cc-switch's own provider_base_url reads the
/// same slots). Pure — classify and launch share it.
function piCardParts(settings) {
  const s = settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {};
  const rawModels = Array.isArray(s.models) ? s.models : null;
  const modelsOk = Array.isArray(rawModels) && rawModels.length > 0
    && rawModels.every(m => m && typeof m === "object" && !Array.isArray(m)
      && typeof m.id === "string" && m.id.trim() !== "");
  const models = modelsOk ? rawModels : [];
  const key = typeof s.apiKey === "string" ? s.apiKey : "";
  const hasBase = (typeof s.baseUrl === "string" && s.baseUrl.trim() !== "")
    || (modelsOk && models.every(m => typeof m.baseUrl === "string" && m.baseUrl.trim() !== ""));
  const hasApi = (typeof s.api === "string" && s.api.trim() !== "")
    || (modelsOk && models.every(m => typeof m.api === "string" && m.api.trim() !== ""));
  return { s, models, key, hasKey: key.trim() !== "", hasBase, hasApi };
}

function classifyPi(settings) {
  const p = piCardParts(settings);
  if (!p.hasKey) return { launchable: false, reason: "no-key" };
  if (!p.models.length) return { launchable: false, reason: "no-model" };
  if (!p.hasBase) return { launchable: false, reason: "no-table" };
  if (!p.hasApi) return { launchable: false, reason: "no-api" };
  return { launchable: true, reason: "" };
}

/// The target machine's live Pi agent dir (cc-switch's pi_config_dir override
/// when set, else ~/.pi/agent — the same resolution cc-switch's own
/// pi_config::get_pi_agent_dir uses; officialLiveHome absolutizes the
/// override like upstream's resolve_override_path).
async function piLiveHome(machine) {
  // cc-switch's pi_config::get_pi_agent_dir order: settings override
  // (pi_config_dir) → PI_CODING_AGENT_DIR env on the machine → ~/.pi/agent.
  // The env step is read on the target machine itself (a local read would
  // see the panel host's env, not the machine that will run pi).
  const abs = async v => {
    const p = await expandOverridePath(machine, v);
    return (p.startsWith("/") ? p : (await machineHome(machine)) + "/" + p).replace(/\/+$/, "");
  };
  const raw = await ccSettingsRaw(machine, "pi_config_dir");
  if (raw !== null) return abs(raw);
  let envRaw = "";
  try {
    const r = await exec("sh", ["-c", 'printf %s "${PI_CODING_AGENT_DIR:-}"'], { on: machine, timeout: 5000 });
    if (r.code === 0) envRaw = (r.stdout ?? "").trim();
  } catch { envRaw = ""; }
  if (envRaw) return abs(envRaw);
  return (await machineHome(machine)) + "/.pi/agent";
}

/// The launch for one scratch-world identity: a fresh scratch agent dir holds
/// models.json (and mcp.json when the target's own set + the carried set
/// is non-empty); the config documents ride the handoff, never argv. The
/// key (when literal) rides the handoff into $PI_KEY and the env assignment
/// HERDR_PI_KEY="$PI_KEY" — if key is null the node's own apiKey reference
/// ($NAME / !command) is left for pi to resolve on the target.
async function piLaunch(machine, node, key, model, extra, rc, mcp, extraAssignments = []) {
  // The scratch agent dir replaces the live world's mcp.json: seed it with
  // the launch machine's own live servers (read here, ride the handoff) and
  // layer the carried enabled_pi set when mcpContext supplied one (same
  // name → carried wins; only mine drops the target's own set). The result
  // matches the live-config semantics claude/codex get for free.
  const live = await piLiveHome(machine);
  const liveText = await readText(machine, live + "/mcp.json", live + "/mcp.json");
  const liveDoc = liveText ? parse(liveText, null) : null;
  const liveServers = liveDoc && typeof liveDoc === "object" && liveDoc.mcpServers
    && typeof liveDoc.mcpServers === "object" && !Array.isArray(liveDoc.mcpServers) ? liveDoc.mcpServers : {};
  const servers = mcp ? (mcp.only ? { ...mcp.servers } : { ...liveServers, ...mcp.servers }) : liveServers;
  const mcpDoc = Object.keys(servers).length ? JSON.stringify({ mcpServers: servers }) : null;
  const modelsDoc = JSON.stringify({ providers: { [PI_PROVIDER]: node } });
  const assignments = [["PMD", modelsDoc]];
  if (mcpDoc) assignments.push(["PMJ", mcpDoc]);
  if (key) assignments.push(["PI_KEY", String(key)]);
  for (const a of extraAssignments) assignments.push(a);
  const headerEnv = extraAssignments.map(([name]) => ' ' + name + '="$' + name + '"').join("");
  const tail = extra.map(shellQuote).join(" ");
  const writes = 'printf \'%s\' "$PMD" > "$h/models.json" && chmod 600 "$h/models.json" || { echo \'pi models write failed — relaunch from the menu\'; exit 1; }; '
    + (mcpDoc ? 'printf \'%s\' "$PMJ" > "$h/mcp.json" && chmod 600 "$h/mcp.json" || { echo \'pi mcp write failed — relaunch from the menu\'; exit 1; }; ' : "");
  // Sessions live in a mod-owned stable session dir (not the TMPDIR scratch
  // agent dir, and never the live ~/.pi/agent): the config world stays
  // per-launch, while sessions survive and are copyable/resumable.
  const store = '(umask 077; mkdir -p "$HOME/.herdr-provider-menu/pi/sessions")'
    + " || { echo 'pi session store failed — relaunch from the menu'; exit 1; }; ";
  const body = PI_RESOLVE
    + ' h="$(mktemp -d ' + PI_HOME_TMP + ')" || { echo \'pi scratch home failed (TMPDIR?) — relaunch from the menu\'; exit 1; }; '
    + writes
    + store
    + 'exec env ' + PI_UNSET_HYGIENE + ' PI_CODING_AGENT_DIR="$h" PI_CODING_AGENT_SESSION_DIR="$HOME/.herdr-provider-menu/pi/sessions"'
    + (key ? ' HERDR_PI_KEY="$PI_KEY"' : "")
    + headerEnv
    + ' "$b" --provider ' + shellQuote(PI_PROVIDER) + ' --model ' + shellQuote(model)
    + (tail ? " " + tail : "");
  return handoffSourced(machine, assignments, "PMD", body);
}

/// The pool leg's synthetic provider node: the gateway endpoint gains the
/// OpenAI-compatible /v1 suffix; the wire api follows the gateway's own
/// per-model api_types advertisement (chat_completions → pi's
/// openai-completions — the default/most-tested surface — else responses →
/// openai-responses, else anthropic_messages → anthropic-messages; nothing
/// advertised falls to openai-completions, pi's standard compatible default).
/// The catalog row's declared window/output cap ride models.json; undeclared
/// fields are omitted so pi's own model defaults apply (no invented valves).
function piPoolNode(endpoint, model, where) {
  const origin = String(endpoint).trim().replace(/\/+$/, "").replace(/\/v1$/, "");
  const adv = Array.isArray(where?.backends?.[model]) ? where.backends[model] : [];
  const api = adv.includes("chat_completions") ? "openai-completions"
    : adv.includes("responses") ? "openai-responses"
    : adv.includes("anthropic_messages") ? "anthropic-messages"
    : "openai-completions";
  // The OpenAI-compatible wire apis append /chat/completions or /responses to
  // baseUrl, so they need the /v1 suffix; Pi's anthropic client uses the
  // Anthropic SDK, which appends /v1/messages to baseURL itself — a /v1
  // suffix there would double to /v1/v1/messages.
  const baseUrl = api === "anthropic-messages" ? origin : origin + "/v1";
  const m = { id: model };
  const name = where?.names?.[model];
  if (typeof name === "string" && name.trim()) m.name = name.trim();
  const win = Number(where?.windows?.[model]);
  if (Number.isFinite(win) && win > 0) m.contextWindow = win;
  const out = Number(where?.outputs?.[model]);
  if (Number.isFinite(out) && out > 0) m.maxTokens = out;
  return { baseUrl, api, apiKey: PI_KEY_REF, models: [m] };
}

const piHarness = {
  /// Tab/section title for the UIs (panel header, new-tab name).
  title: "Pi",
  appTypes: ["pi"],

  /// herdr agent-table entries this harness unifies.
  agents: ["pi"],

  /// cc-switch mcp_servers enable column (pi's per-launch <agent-dir>/mcp.json
  /// is a real carried set).
  mcpColumn: "enabled_pi",

  /// launchAudit shape: the no-hooks/servers shape.
  auditShape: "codex",

  /// cardNote reason -> sentence.
  notes: {
    "not-current": "binds an account that is not the current one — Pi refreshes its token in cc-switch's own home, and a second copy would rotation-desync it. Switch to it in cc-switch first.",
    "no-key": "has no API key — add one to the Pi provider in cc-switch first.",
    "no-table": "has no base URL — add one to the Pi provider in cc-switch first.",
    "no-model": "has no model list — add models to the Pi provider in cc-switch first.",
    "no-api": "names no wire protocol (api) — add one to the Pi provider in cc-switch first.",
  },

  /// The common-config merge for pi: JSON objects, deep, common wins
  /// (the claude/grok shape — pi rows are models.json JSON nodes).
  mergeCommon(settings, common) { return deepMerge(settings, common); },

  classify(settings, meta, category) {
    // Official rows never reach the key test: readProviders routes the
    // whole official category through the post-step.
    return classifyPi(settings);
  },

  /// The Pi launch leg. Official rows run on the live agent dir (no scratch:
  /// the identity is pi's own stored login); vendor cards launch through a
  /// fresh scratch agent dir with the card's provider node copied into
  /// models.json. No permission flags ever ride the mod-built words (ADR 5);
  /// extras stay the person's own recorded args.
  async launch(card, machine, extra, rc, mcp, src, info = null) {
    if (card.official === "not-current" || card.official === "live-home") {
      if (card.official === "not-current")
        throw new Error(cardNote({ name: card.name, reason: "not-current" }, "pi"));
      if (info) info.audit = await carryAudit(!sameMachine(machine, src) ? { settings: null, servers: null } : null, machine, src, undefined);
      const live = await piLiveHome(machine);
      const tail = extra.map(shellQuote).join(" ");
      return ["bash", "-c", PI_RESOLVE + " exec env " + PI_UNSET_HYGIENE
        + " PI_CODING_AGENT_DIR=" + shellQuote(live) + ' "$b"' + (tail ? " " + tail : "")];
    }
    if (info) info.audit = await carryAudit(!sameMachine(machine, src)
      ? { settings: null, servers: mcp ? mcp.servers : null } : null, machine, src, undefined);
    const s = card.settings ?? {};
    const parts = piCardParts(s);
    const check = classifyPi(s);
    if (!check.launchable) throw new Error(cardNote({ name: card.name, reason: check.reason }, "pi"));
    const kind = piKeyKind(parts.key);
    const node = JSON.parse(JSON.stringify(s));
    if (kind === "literal") node.apiKey = PI_KEY_REF;
    const headerAssignments = piScrubHeaderSecrets(node);
    return piLaunch(machine, node, kind === "literal" ? piLiteralValue(parts.key) : null,
      String(parts.models[0].id), extra, rc, mcp, headerAssignments);
  },

  /// Optional pool leg hook (absent default = claude-shaped pool env path).
  async poolLaunch({ machine, profile, where, model, extra, rc, info }) {
    // the pi pool leg: same key discipline and src="" audit convention as
    // the codex/grok ones. No model pinned → no model can be defined or
    // selected in the scratch models.json (an unpinned pi launch has no
    // provider default to fall back on), so refuse honestly instead of
    // spawning a session that dies on its first message.
    if (info) info.audit = await carryAudit(!sameMachine(machine, "") ? { settings: null, servers: null } : null, machine, "", undefined);
    if (!model)
      throw new Error("could not pin a model from the gateway catalog — the gateway listed no model for this card; check the gateway in the panel and retry");
    return piLaunch(machine, piPoolNode(where.endpoint, model, where), String(profile.launchKey ?? ""), model, extra, rc, null);
  },

  /// Per-harness cross-source rule: provider-level and per-model baseUrl
  /// loopback slots are manager-anchored (D7).
  crossSourceClass(card) {
    const s = card?.settings ?? {};
    const urls = [typeof s.baseUrl === "string" ? s.baseUrl : ""]
      .concat(Array.isArray(s.models) ? s.models.map(m => typeof m?.baseUrl === "string" ? m.baseUrl : "") : []);
    if (urls.some(u => u && urlHostIsLoopback(u))) return "manager";
    return "vendor";
  },

  /// Official login presence fact: auth.json parses to a non-empty object
  /// (pi creates an empty {} on startup).
  async officialLoginFact(card, machine) {
    if (card?.official === "live-home" || card?.official === "not-current") {
      const live = await officialLiveHome(machine, "pi_config_dir", ".pi/agent");
      const text = await readText(machine, live + "/auth.json", live + "/auth.json");
      const auth = text ? parse(text, null) : null;
      const present = !!auth && typeof auth === "object" && !Array.isArray(auth) && Object.keys(auth).length > 0;
      return present ? { state: "present", label: "auth present" }
        : { state: "unverified", label: "login unverified" };
    }
    return null;
  },

  /// Live-home session root (cc-switch pi_config_dir / target env / default).
  async officialSessionRoot(card, machine) {
    if (card.official === "live-home")
      return await piLiveHome(machine);
    return null;
  },

  /// Session copy strategy (DESIGN.md ADR 12/31): find/place/resumeArgs/label.
  migrate: {
    label: "pi session",

    /// Newest Pi session for one workspace across the keyed stable store
    /// (flat custom session dir) and the official live home (encoded-cwd
    /// default dir). Returns {id, file} or null.
    async find(machine, root) {
      const stable = (await stableSessionRoot(machine, "pi")) + "/sessions";
      const live = (await piLiveHome(machine)).replace(/\/+$/, "") + "/sessions/" + piSessionDirName(root);
      const want = String(root ?? "").replace(/\/+$/, "");
      const r = await exec("sh", ["-c",
        'for d in "$@"; do [ -d "$d" ] || continue;'
        + ' for f in "$d"/*.jsonl; do [ -f "$f" ] || continue;'
        + ' m=$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f" 2>/dev/null || echo 0);'
        + ' printf "%s\t%s\t" "$f" "$m"; head -n 1 "$f" | base64 | tr -d "\n"; printf "\n";'
        + ' done; done; exit 0',
        "sh", stable, live], { on: machine });
      if (r.code !== 0 || !r.stdout.trim()) return null;
      const cands = [];
      for (const line of r.stdout.split("\n")) {
        if (!line) continue;
        const i1 = line.indexOf("\t"), i2 = line.indexOf("\t", i1 + 1);
        if (i1 < 0 || i2 < 0) continue;
        const file = line.slice(0, i1), mtime = Number(line.slice(i1 + 1, i2)) || 0;
        let hdr;
        try { hdr = JSON.parse(Buffer.from(line.slice(i2 + 1), "base64").toString("utf8")); } catch { continue; }
        if (!hdr || typeof hdr !== "object" || hdr.type !== "session") continue;
        const id = typeof hdr.id === "string" ? hdr.id : "";
        if (!id || typeof hdr.cwd !== "string") continue;
        if (String(hdr.cwd).replace(/\/+$/, "") !== want) continue;
        cands.push({ id, file, mtime });
      }
      cands.sort((a, b) => b.mtime - a.mtime || b.file.localeCompare(a.file));
      return cands.length ? { id: cands[0].id, file: cands[0].file } : null;
    },

    /// Copy the .jsonl session, rewriting only the first header line's cwd
    /// to dstRoot; official targets place under <root>/sessions/<encoded>/
    /// and keyed targets under the stable sessions dir (flat). Returns the
    /// target absolute path used by resumeArgs.
    async place(srcMachine, session, dstMachine, dstRoot, sessionRoot) {
      const srcFile = String(session.file ?? "");
      const b64 = await readSessionB64(srcMachine, srcFile);
      if (b64 === null) throw new Error("read failed: the pi session file");
      const text = Buffer.from(b64, "base64").toString("utf8");
      const nl = text.indexOf("\n");
      const head = nl === -1 ? text : text.slice(0, nl);
      const rest = nl === -1 ? "" : text.slice(nl);
      let hdr;
      try { hdr = JSON.parse(head); } catch { throw new Error("the pi session header is not JSON"); }
      if (!hdr || typeof hdr !== "object" || typeof hdr.cwd !== "string")
        throw new Error("the pi session header carries no cwd");
      const id = typeof hdr.id === "string" ? hdr.id : "";
      if (!id) throw new Error("the pi session carries no session id — cannot build the resume step");
      hdr.cwd = dstRoot;
      const base = srcFile.split("/").pop();
      if (!base || base === "." || base === "..") throw new Error("the pi session file path is invalid");
      const destDir = sessionRoot
        ? String(sessionRoot).replace(/\/+$/, "") + "/sessions/" + piSessionDirName(dstRoot)
        : (await stableSessionRoot(dstMachine, "pi")) + "/sessions";
      const dest = destDir + "/" + base;
      await writeVerifiedB64(dstMachine, dest, Buffer.from(JSON.stringify(hdr) + rest, "utf8").toString("base64"));
      return dest;
    },

    /// pi: --session <absolute path> <prompt> (explicit path keeps the file
    /// as the session's storage target; measured against Pi 1.10.0 source).
    resumeArgs(token, prompt) {
      return ["--session", token, String(prompt ?? "").trim() || "continue"];
    },
  },
};

// ---------------------------------------------------------------------------
// MCP carry (T11). cc-switch keeps one shared mcp_servers pool with
// per-harness enable flags; the carry projects the same subset cc-switch
// itself writes into the source machine's live config. Claude takes the
// set as a --mcp-config JSON file ({"mcpServers": {…}}, merge semantics:
// the target keeps its own, same name → carried wins). Codex has no flag:
// each server becomes a -c mcp_servers.<name>={<inline table>} override,
// layered on the target's config.toml per whole-server key.

/// The MCP servers enabled for one harness on one machine, {name: config},
/// name order. Empty when the table is missing (a cc-switch old enough not
/// to manage MCPs projects to exactly nothing).
export async function readMcps(machine, app = "claude") {
  // Per-harness column on the strategy object: a string is the cc-switch
  // mcp_servers enable column to read; null is the honest empty set for a leg
  // with no per-launch MCP surface (grok: fit gate criterion 6, config-file
  // only). Unknown app falls back to claudeHarness (the wrapper convention).
  const harness = harnessFor(app);
  const col = harness.mcpColumn;
  if (!col) return {};
  let rows = [];
  try {
    rows = await query(machine,
      "SELECT name, server_config FROM mcp_servers WHERE " + col + "=1 ORDER BY name ASC");
  } catch { return {}; }
  const out = {};
  for (const r of rows) {
    const cfg = parse(r.server_config ?? "{}", null);
    if (cfg && typeof cfg === "object" && !Array.isArray(cfg)) out[String(r.name)] = cfg;
  }
  return out;
}

/// One JSON value as a TOML value: JSON strings are TOML basic strings
/// (same escapes), arrays/objects render inline. null values drop their
/// key — a TOML value cannot be null.
function tomlInline(v) {
  if (v == null || typeof v === "function") return null;
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    const items = v.map(tomlInline).filter(x => x !== null);
    return items.length === v.length ? "[" + items.join(",") + "]" : null;
  }
  const entries = Object.entries(v)
    .map(([k, x]) => [k, tomlInline(x)]).filter(([, x]) => x !== null);
  return "{" + entries.map(([k, x]) => tomlKey(k) + "=" + x).join(",") + "}";
}

/// The -c override strings for one carried set: mcp_servers.<name>={…} per
/// server; strict prepends the empty-table override that clears whatever
/// the target's own config.toml carries under mcp_servers.
function mcpOverrides(mcp) {
  const out = [];
  if (mcp.only) out.push("mcp_servers={}");
  for (const [name, cfg] of Object.entries(mcp.servers)) {
    const t = tomlInline(cfg);
    if (t) out.push("mcp_servers." + tomlKey(name) + "=" + t);
  }
  return out;
}

/// The carry context for one launch, or null when nothing carries: the
/// person's per-TARGET-machine switch gates it, and the set comes from the
/// machine the launched CARDS were read from (src) — a launch never
/// carries a set from a database its cards did not come from, and a
/// same-machine launch never carries at all (the live config already has
/// the set; a carried copy would only shadow it, same name, same content).
async function mcpContext(target, src, app) {
  const dst = target ?? "";
  const from = src ?? dst;
  if (from === dst) return null;
  if (!(shared(MCP) ?? {})[dst]) return null;
  try {
    const servers = await readMcps(from === "" ? null : from, app);
    if (Object.keys(servers).length === 0) return null;
    return { servers, only: Boolean((shared(MCPONLY) ?? {})[dst]) };
  } catch { return null; }
}

// ---------------------------------------------------------------------------
// Carry path audit (docs/arch-carry-path-audit.md). Advisory by design (D7):
// findings never block a launch — they name the paths a cross-machine carry
// takes and whether they resolve on either end. Slot-directed (D4): only
// strings a harness consumes as a command or a path are walked; notify is
// absent on purpose (codexOverrides never transports it).

/// D5 classifier: which path shape a string STARTS with. url and portable
/// never become findings; a bare $HOME/~ without a slash is not path-shaped.
export function classifyPath(s) {
  const v = String(s ?? "");
  if (!v) return "portable";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return "url";
  if (v.startsWith("/")) return "absolute";
  if (/^[A-Za-z]:[\\/]/.test(v) || /^%[^%\s]+%/.test(v)) return "windows";
  if (/^~\//.test(v) || /^\$HOME\//.test(v) || /^\$\{HOME\}\//.test(v)) return "home";
  if (/^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?\//.test(v)) return "var";
  return "portable";
}

/// Shell-string tokenizer (D5): the tokens of a command string that START
/// with a path shape, bounded by whitespace, shell metachars and `=`. Quotes
/// never open — a quoted token containing a space splits (the documented
/// advisory miss: under-report, never over-report). argv-form values are NOT
/// tokenized — the caller classifies the whole value.
const PATH_TOKEN = /(?:^|[\s;|&'"()=])(\/[^\s;|&'"()]*|~\/[^\s;|&'"()]*|\$\{?HOME\}?\/[^\s;|&'"()]*|\$\{?[A-Za-z_][A-Za-z0-9_]*\}\/[^\s;|&'"()]*|\$[A-Za-z_][A-Za-z0-9_]*\/[^\s;|&'"()]*|[A-Za-z]:[\\/][^\s;|&'"()]*|%[^%\s]+%[^\s;|&'"()]*)/g;

export function pathTokens(cmd) {
  const out = [];
  for (const m of String(cmd ?? "").matchAll(PATH_TOKEN)) {
    const kind = classifyPath(m[1]);
    if (kind !== "portable" && kind !== "url") out.push(m[1]);
  }
  return out;
}

const AUDITED_KINDS = { absolute: 1, windows: 1, home: 1, var: 1 };

/// One finding per audited slot value; env-family values are hidden (token
/// null — the value itself still rides `candidates` for the existence batch,
/// where only booleans ever cross back). `hide` marks those slots.
function pushFinding(out, candidates, where, value, hide) {
  const kind = classifyPath(value);
  if (!AUDITED_KINDS[kind]) return;
  candidates.push(String(value));
  out.push({ where, kind, token: hide ? null : String(value), cand: candidates.length - 1 });
}

/// The closed slot walk (D4): claude settings slots (hooks commands,
/// statusLine.command, apiKeyHelper, env values) + the carried MCP set
/// (command/args/cwd/env). settings or servers may be null (codex leg runs
/// servers only). Returns {findings, candidates} — unresolved existence;
/// checkPaths fills it (T2).
export function slotFindings(settings, servers) {
  const findings = [], candidates = [];
  const walkShell = (where, cmd) => {
    const toks = pathTokens(cmd);
    toks.forEach((t, i) => pushFinding(findings, candidates, toks.length > 1 ? where + "#" + (i + 1) : where, t, false));
  };
  if (settings && typeof settings === "object" && !Array.isArray(settings)) {
    const hooks = settings.hooks;
    if (hooks && typeof hooks === "object" && !Array.isArray(hooks))
      for (const [event, rows] of Object.entries(hooks)) {
        if (!Array.isArray(rows)) continue;
        rows.forEach((row, i) => {
          if (!row || !Array.isArray(row.hooks)) return;
          row.hooks.forEach((h, j) => {
            if (h && h.type === "command" && typeof h.command === "string")
              walkShell("hooks." + event + "[" + i + "].hooks[" + j + "].command", h.command);
          });
        });
      }
    if (settings.statusLine && typeof settings.statusLine.command === "string")
      walkShell("statusLine.command", settings.statusLine.command);
    if (typeof settings.apiKeyHelper === "string")
      walkShell("apiKeyHelper", settings.apiKeyHelper);
    if (settings.env && typeof settings.env === "object" && !Array.isArray(settings.env))
      for (const [k, v] of Object.entries(settings.env))
        if (typeof v === "string") pushFinding(findings, candidates, "env." + k, v, true);
  }
  if (servers && typeof servers === "object" && !Array.isArray(servers))
    for (const [name, cfg] of Object.entries(servers)) {
      if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) continue;
      const p = "mcpServers." + name;
      if (typeof cfg.command === "string") pushFinding(findings, candidates, p + ".command", cfg.command, false);
      if (Array.isArray(cfg.args))
        cfg.args.forEach((a, i) => { if (typeof a === "string") pushFinding(findings, candidates, p + ".args[" + i + "]", a, false); });
      if (typeof cfg.cwd === "string") pushFinding(findings, candidates, p + ".cwd", cfg.cwd, false);
      if (cfg.env && typeof cfg.env === "object" && !Array.isArray(cfg.env))
        for (const [k, v] of Object.entries(cfg.env))
          if (typeof v === "string") pushFinding(findings, candidates, p + ".env." + k, v, true);
    }
  return { findings, candidates };
}

/// One sentence for the panel notice (D9): what was checked, what will not
/// resolve on the target, what was already missing at home, what stays
/// unknown. Empty when there is nothing to name. Env values cannot leak —
/// env findings carry no token by construction. `dst` is the target's
/// display name (auditNote never derives it).
export function auditNote(audit, dst) {
  const fs = (audit && audit.findings) ?? [];
  if (!fs.length) return "";
  const cut = s => { s = String(s); return s.length > 40 ? s.slice(0, 39) + "…" : s; };
  const miss = fs.filter(f => f.dstExists === false);
  const home = fs.filter(f => f.srcExists === false);
  const unk = fs.filter(f => f.dstExists !== false && f.srcExists !== false && (f.srcExists === null || f.dstExists === null));
  let out = fs.length + " carried path" + (fs.length === 1 ? "" : "s") + " checked";
  if (miss.length) out += "; " + miss.length + " will not resolve on " + (dst || "the target") + ": "
    + miss.slice(0, 2).map(f => f.where + (f.token ? " " + cut(f.token) : "")).join(", ") + (miss.length > 2 ? ", …" : "");
  if (home.length) out += "; " + home.length + " already missing at home: " + home.slice(0, 2).map(f => f.where).join(", ");
  if (unk.length) out += "; " + unk.length + " unknown (env-dependent or unchecked)";
  return out;
}

/// D6: existence batch for ONE machine — a single exec no matter the count,
/// candidate strings riding argv words (never interpolated into the script).
/// ~/$HOME/${HOME} expand against THAT machine's home (machineHome). var and
/// windows kinds stay null by design (indeterminate — a literal-$ test would
/// answer a question nobody asked). Any failure (absent machine, timeout,
/// odd output) -> null per candidate: "unknown", never a wrong answer and
/// never a throw into the launch path.
export async function checkPaths(machine, candidates) {
  if (machine === "") machine = null; // the panel's local spelling (shared(SRC), space machine) reads like the launch's
  const list = Array.isArray(candidates) ? candidates : [];
  if (!list.length) return [];
  let homeDir = null;
  try { homeDir = (await machineHome(machine)).replace(/\/+$/, ""); } catch { homeDir = null; }
  const real = list.map(p => {
    if (typeof p !== "string" || p === "") return null;
    const kind = classifyPath(p);
    if (kind !== "absolute" && kind !== "home") return null;
    const m = p.match(/^(?:~\/|\$HOME\/|\$\{HOME\}\/)(.*)$/);
    return m ? (homeDir == null ? null : homeDir + "/" + m[1]) : p;
  });
  if (real.every(v => v == null)) return list.map(() => null); // all indeterminate: no exec (N3)
  try {
    const r = await exec("sh",
      ["-c", 'for p do if [ -e "$p" ]; then printf "y\\n"; else printf "n\\n"; fi; done', "sh", ...real.map(v => v ?? "/nonexistent-herdr-pm")],
      { on: machine, timeout: 8000 });
    if (r.code !== 0) return list.map(() => null);
    const flags = r.stdout.split("\n").filter(l => l === "y" || l === "n");
    if (flags.length !== real.length) return list.map(() => null);
    return real.map((v, i) => (v == null ? null : flags[i] === "y"));
  } catch { return list.map(() => null); }
}

/// The info.audit assembly (D3): the slot walk over exactly what travels,
/// then both ends' existence batches. payload null (same-machine) -> zero
/// findings, zero execs. `label` undefined omits the hooks field (the codex
/// leg has no hooks concept); the literal "same-machine" / "stripped" /
/// "carried" / "absent" values come from the caller per the contract.
async function carryAudit(payload, machine, src, label) {
  const shape = (findings, hooks) => ({
    ...(hooks !== undefined ? { hooks } : {}),
    findings,
    counts: {
      total: findings.length,
      missingSrc: findings.filter(f => f.srcExists === false).length,
      missingDst: findings.filter(f => f.dstExists === false).length,
      indeterminate: findings.filter(f => f.srcExists === null || f.dstExists === null).length,
    },
  });
  if (!payload) return shape([], label === undefined ? undefined : "same-machine");
  const { findings, candidates } = slotFindings(payload.settings, payload.servers);
  let srcFlags = [], dstFlags = [];
  if (candidates.length)
    [srcFlags, dstFlags] = await Promise.all([
      checkPaths(src ?? null, candidates), checkPaths(machine ?? null, candidates)]);
  return shape(findings.map(f => ({
    where: f.where, kind: f.kind, token: f.token,
    srcExists: srcFlags[f.cand] ?? null, dstExists: dstFlags[f.cand] ?? null,
  })), label);
}

/// The claude audit payload's server merge (D4): the blob's own embedded
/// mcpServers (hand-written into a provider's settings) plus the carried
/// set — both travel, the carried one wins on the same name (ADR 11's
/// precedence spirit). One spelling for launch and pre-launch alike.
function claudeAuditPayload(settings, mcp) {
  return { settings, servers: {
    ...(settings.mcpServers && typeof settings.mcpServers === "object" && !Array.isArray(settings.mcpServers) ? settings.mcpServers : {}),
    ...(mcp ? mcp.servers : {}) } };
}

/// The per-launch audit without launching (D8's borrow line): exactly what
/// info.audit will say for this provider on this pair, policy included
/// (stripped hooks make no findings here either). null when same-machine.
/// Advisory; throws only on read failures — callers render that honestly.
export async function launchAudit(provider, machine, src, app) {
  if (sameMachine(machine, src)) return null;
  const mcp = await mcpContext(machine, src, app);
  const harness = harnessFor(app);
  if (harness.auditShape === "codex")
    // codex/grok/pi ride the codex shape (no hooks field; grok carries no MCP
    // set, pi carries its enabled_pi subset) so the borrow line matches what
    // the launch will actually say for every leg; claude walks its blob.
    return carryAudit({ settings: null, servers: mcp ? mcp.servers : null }, machine, src, undefined);
  if (harness.auditShape !== "claude")
    throw new Error("harness " + app + " has an invalid auditShape: " + String(harness.auditShape));
  const settings = JSON.parse(JSON.stringify(provider.settings ?? {}));
  const state = hooksState(machine, src, Boolean((shared(HOOKS) ?? {})[machine ?? ""]));
  const had = !!(settings.hooks && typeof settings.hooks === "object" && !Array.isArray(settings.hooks) && Object.keys(settings.hooks).length);
  if (state === "stripped") delete settings.hooks;
  return carryAudit(claudeAuditPayload(settings, mcp), machine, src, state === "same-machine" ? "same-machine" : (had ? state : "absent"));
}

/// Dialog-time projection (D8): what a launch from `src` onto `dst` would
/// carry for one app — every launchable card's path slots (hooks included
/// regardless of the strip switch: the preview is the would-carry picture)
/// plus each blob's embedded mcpServers and the carried MCP set, with both
/// ends' existence batches. `where` labels gain the card name — they are
/// display lines, not the info.audit contract. null when same-machine; the
/// caller renders the nothing-carries sentence. Throws on read failure.
export async function carryPreview(src, dst, app) {
  if (src === "") src = null; // the panel stores local as "" (shared(SRC)); read like the launch path does
  if (sameMachine(src, dst)) return null;
  const cards = (await readProviders(src ?? null, app)).filter(c => c.launchable !== false);
  const mcpSet = await readMcps(src ?? null, app);
  const finds = [], cands = [];
  const add = (r, prefix) => {
    for (const f of r.findings) {
      cands.push(r.candidates[f.cand]);
      finds.push({ ...f, where: prefix + " · " + f.where, cand: cands.length - 1 });
    }
  };
  let withHooks = 0;
  for (const c of cards) {
    const h = c.settings?.hooks;
    if (h && typeof h === "object" && Object.keys(h).length) withHooks++;
    add(slotFindings(c.settings ?? null, null), c.name);
    const embedded = c.settings?.mcpServers;
    if (embedded && typeof embedded === "object" && !Array.isArray(embedded))
      add(slotFindings(null, embedded), c.name);
  }
  const setFinds = finds.length;
  add(slotFindings(null, Object.keys(mcpSet).length ? mcpSet : null), "carried mcp");
  let srcFlags = [], dstFlags = [];
  if (cands.length)
    [srcFlags, dstFlags] = await Promise.all([checkPaths(src ?? null, cands), checkPaths(dst ?? null, cands)]);
  const findings = finds.map(f => ({
    where: f.where, kind: f.kind, token: f.token,
    srcExists: srcFlags[f.cand] ?? null, dstExists: dstFlags[f.cand] ?? null }));
  const counts = {
    total: findings.length,
    missingSrc: findings.filter(f => f.srcExists === false).length,
    missingDst: findings.filter(f => f.dstExists === false).length,
    indeterminate: findings.filter(f => f.srcExists === null || f.dstExists === null).length };
  return { cards: cards.length, withHooks, mcpCount: Object.keys(mcpSet).length, mcpFindings: finds.length - setFinds, findings, counts };
}

/// The cross-machine consent memory key ("src>dst": true): asks once per
/// source→target pair before transporting a credential. One memory across
/// both entries — the panel's borrow dialog and the + menu's own consent
/// dialog read and write the same pairs. Spelled here (in the twin) so the
/// two packages cannot drift; the string is the shipped spelling, so the
/// pairs a user already accepted stay accepted.
export const BORROW_OK = "provider-menu.borrowOk";

/// The manager-anchored cross-source refusal (D7), one sentence for every
/// site that refuses (the panel's gate, the panel's handoff path, the +
/// menu's gate): why it refuses and the way out.
export function managerRefusalNote(src) {
  return "this card points at a manager on " + (src === "" ? "this machine" : src)
    + " (a local gateway or the cc-switch router) — carried to a gateway machine it would hit the wrong endpoint. Launch it from that machine's own view instead.";
}

/// The read-failure classification both presentation faces share (建议 3's
/// single source): "sqlite3" (the CLI is missing), "nodb" (the cc-switch
/// database is not there or unreadable), "other" (anything else). The faces
/// render their own sentence per kind — the regex pair each face used to
/// keep was the drift this closes.
export function readFailureKind(note) {
  const s = String(note ?? "");
  if (/sqlite3|not found|no such file|cannot start/i.test(s)) return "sqlite3";
  if (/cc-switch\.db|unable to open/i.test(s)) return "nodb";
  return "other";
}

/// The mcp clause of the Carry-over preview's summary line (D8): definite
/// counts with the target's mcp switch on, the conditional form with it
/// off (the preview data itself is the same would-carry picture either
/// way — only the words claim carriage). Empty when nothing would carry.
export function mcpPreviewWords(count, finds, on) {
  if (!count) return "";
  const serv = count === 1 ? "server" : "servers";
  return on ? ", " + count + " carried MCP " + serv
    : ", and with mcp on it would carry " + count + " MCP " + serv + ", " + finds + " path " + (finds === 1 ? "finding" : "findings");
}

// ---------------------------------------------------------------------------
// Registry + dispatch.

export const HARNESS = { claude: claudeHarness, codex: codexHarness, grok: grokHarness, pi: piHarness };

/// Own-property registry lookups: an unknown app id (including prototype
/// keys such as "toString") resolves like any ordinary unknown app id —
/// harnessFor falls back to claudeHarness for the strategy lookups;
/// harnessOwn returns null where the explicit branches did. Deliberate fix
/// of the pre-registry `HARNESS[app] ?? claudeHarness` misresolution
/// (inherited prototype members: readProviders once queried app_type
/// 'toString' — an empty list — and launchArgv threw "harness.launch is not
/// a function"); registered-app behavior is unchanged.
function harnessFor(app) {
  return Object.prototype.hasOwnProperty.call(HARNESS, app) ? HARNESS[app] : claudeHarness;
}

function harnessOwn(app) {
  return Object.prototype.hasOwnProperty.call(HARNESS, app) ? HARNESS[app] : null;
}

/// OSC 7501 `app` report names → our harness keys (the focused-agent check).
/// Distinct key space from HARNESS_AGENTS (harness → herdr agent-table keys)
/// and from cc-switch app_type spellings; grok-build is herdr's program match
/// name for Grok, grok kept as the CLI's own spelling alias, pi is Pi's
/// reported app. Every value must be a HARNESS key with a migrate strategy.
export const APP_OF = {
  "claude-code": "claude",
  codex: "codex",
  "grok-build": "grok",
  grok: "grok",
  pi: "pi",
};

/// Pure focus-app decision for the panel's copy-session row: returns the
/// harness key and a refusal note for the focused terminal's app report.
/// Own-property lookup keeps prototype keys ("toString") from misresolving.
export function copyStartDecision(focusApp) {
  const raw = typeof focusApp === "string" ? focusApp.trim() : "";
  if (!raw) return { app: null, note: "Copy: the focused terminal is not an agent session." };
  const app = Object.prototype.hasOwnProperty.call(APP_OF, raw) ? APP_OF[raw] : null;
  if (!app)
    return { app: null, note: "Copy: " + raw + " sessions are not supported yet — Claude Code, Codex, Grok, and Pi can be copied." };
  return { app, note: "" };
}

/// The app agent-table entries each harness unifies. herdr's agent table is
/// the single fact for availability and names — the mod never probes agents
/// itself. grok and cursor are two table entries for ONE CLI (the 2.0
/// unification: cursor-agent is the compat command name and the cursor
/// entry's `agent` word is the same binary family), so the grok harness
/// consumes their union instead of judging the command again.
export const HARNESS_AGENTS = Object.fromEntries(
  Object.entries(HARNESS).map(([app, h]) => [app, h.agents]));

/// The merged view of one harness over the app's knownAgents list: installed
/// when ANY mapped entry is installed; the name is the first INSTALLED mapped
/// entry's (mapping order = harness-first), else the first present entry's;
/// null when the table has none of them (the caller keeps its fallback
/// title). Pure — the rig drives it without fixtures.
export function harnessAgent(app, agents) {
  const keys = HARNESS_AGENTS[app] ?? [app];
  const present = keys.map(k => (agents ?? []).find(a => a?.key === k)).filter(Boolean);
  if (!present.length) return null;
  const installed = present.filter(a => a.installed);
  const pick = (installed.length ? installed : present)[0];
  // pick is the entry a row should wear: the machine's installed entry when
  // one exists (its name, icon and run command are what works there), the
  // first mapped entry otherwise.
  return { installed: installed.length > 0, name: typeof pick.name === "string" ? pick.name : null, pick };
}

/// The refusal sentence for a card herdr cannot launch — the single source
/// for both UIs (the docked panel and the agent-menu submenu show the same
/// words). The official cards launch now (the isolation legs) except the
/// bound refusals: a codex/grok card bound to a non-current account names
/// the rotation-desync reason the determination refused it for, and a claude
/// card whose bound account is not on the launch machine names that (the
/// launch leg throws cardNote's own sentence — notOnDevice below — so the
/// dim note and the refusal share one source). Router-only formats still
/// need cc-switch's local proxy.
export function cardNote(card, app = "claude") {
  const notes = harnessOwn(app)?.notes ?? {};
  return card.name + " " + (notes[card.reason]
    || "is not an env-form API card (official or routed?) — switch to it in cc-switch, not here.");
}

/// The not-on-device refusal, thrown where the account fails to resolve on
/// the launch machine: the card's reason carries the word and the thrown
/// sentence IS cardNote's rendering (invariant 7 — display and refusal from
/// one source; upstream's "isn't on this computer" semantics).
function notOnDevice(card) {
  card.reason = "not-on-device";
  throw new Error(cardNote(card, "claude"));
}

// ---------------------------------------------------------------------------
// Platform gate (until T3, the Windows recipes). The launch argv is Unix-
// shaped (env, bash, sh, /dev/shm); herdr on Windows spawns through a
// PowerShell wrapper where none of those resolve. Rather than spawn a
// terminal that dies with a cryptic toast, callers can ask whether the
// target machine can take provider launches at all. The local machine uses
// the app's own platform; a remote is probed once with uname (MINGW/MSYS/
// CYGWIN report *_NT — Git Bash counts as Windows too: untested there until
// T3). A failed probe is "unknown": never block on a possibly-offline core —
// the launch itself fails honestly then.

const platformCache = new Map();

export async function machinePlatform(machine = null) {
  const key = machine ?? "";
  if (platformCache.has(key)) return platformCache.get(key);
  let plat = "unknown";
  if (!machine) {
    plat = window()?.platform === "windows" ? "windows" : "unix";
  }
  else {
    try {
      const r = await exec("uname", ["-s"], { on: machine });
      const out = (r.stdout ?? "").trim();
      if (r.code === 0 && out) plat = /^(mingw|msys|cygwin)/i.test(out) || /_nt/i.test(out) ? "windows" : "unix";
    } catch { /* offline or no uname: unknown */ }
  }
  platformCache.set(key, plat);
  return plat;
}

// ---------------------------------------------------------------------------
// Source layer (magpie round T1): which identity manager a machine's cards
// come from. cc-switch is per-machine (its sqlite db); magpie is a pool —
// profiles live on the panel host (POOLS) and the read path is the
// Management API from there, so a machine needs no magpie file of its own
// for pool cards to be offered (docs/arch-magpie-source.md §3.1).

/// The guarded shared(POOLS) read ({} when none or misshapen): shared() may
/// hold anything a past version wrote. The guard exists once — poolProfiles,
/// the visibility seam, and the panel's empty view all delegate to it.
export function guardedPools() {
  const p = shared(POOLS);
  return p && typeof p === "object" && !Array.isArray(p) ? p : {};
}

export function poolProfiles() {
  return guardedPools();
}

/// The loopback-literal judge (local-gateway-binding C1): does this profile
/// point at ONE of the host's loopback literals — localhost, 127.0.0.1, ::1?
/// Extraction per PRD §4: poolBase first (the §5 normalization), then a URL
/// parse → hostname → bracket-strip. A spelling too degenerate for the URL
/// parser (bare "::1" spellings) falls to the guarded fallback — scheme
/// strip, pre-slash token, then a trailing all-digit ":PORT" strip ONLY when
/// what remains still holds a non-colon character (bare "::1" keeps —
/// stripping its ":1" would end at ":"; "::1:3425" strips, ":::1" keeps).
/// Pure; no shared() reads. Exported for the rig.
export function isLocalGateway(profile) {
  const base = poolBase(profile?.endpoint);
  if (!base) return false;
  let host;
  try {
    host = new URL(base).hostname; // WHATWG parse keeps IPv6 brackets
  } catch {
    host = base.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[/?#]/)[0];
    const port = host.match(/:(\d+)$/);
    if (port && /[^:]/.test(host.slice(0, host.length - port[0].length)))
      host = host.slice(0, host.length - port[0].length); // guard passed: a port, not a loopback suffix
  }
  host = String(host).toLowerCase().replace(/^\[/, "").replace(/\]$/, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

/// The ONE visibility seam (local-gateway-binding C1): the pool profiles a
/// GIVEN machine may see. A loopback-endpoint profile belongs to the machine
/// where Herdr runs — it shows on its bound machine only (bound "" = the
/// Herdr host; a legacy profile with no bound record derives "" from the
/// address rule). Every other profile is on every machine's view. Pure
/// given the map; reads shared(POOLS) through the same guarded read
/// poolProfiles uses.
export function visiblePoolProfiles(machine) {
  const m = machine ?? "";
  const out = {};
  for (const [id, p] of Object.entries(guardedPools()))
    if (!isLocalGateway(p) || (p?.bound ?? "") === m) out[id] = p;
  return out;
}

/// The all-machine provision-memory sweep for one pool id (F-η, C3): the
/// loop forgetPool owned, extracted so a REPLACED profile (connectDialog
/// save with an existing id) sweeps too — the machines' remembered choices
/// were made under the gateway that answered the id then, and a new gateway
/// behind the same id must not inherit them. Drops the pool's record on
/// every machine, prunes empty per-machine husks, and writes nothing when
/// nothing matched (a no-op, never a clobber).
export function sweepProvisionMemory(poolId) {
  const ok = shared(MAGPIE_OK);
  if (ok && typeof ok === "object" && !Array.isArray(ok)) {
    let touched = false;
    for (const m of Object.keys(ok)) {
      if (ok[m] && typeof ok[m] === "object" && String(poolId) in ok[m]) {
        delete ok[m][String(poolId)];
        if (Object.keys(ok[m]).length === 0) delete ok[m]; // no empty per-machine husks
        touched = true;
      }
    }
    if (touched) setShared(MAGPIE_OK, ok);
  }
}

/// Forget a pool profile (the panel's arm-to-confirm "forget" control): the
/// profile goes, and every machine's provision record for it (MAGPIE_OK)
/// goes with it — a re-connect starts clean instead of skipping straight to
/// "connected" off a stale record. The sweep itself is sweepProvisionMemory
/// (C3: it exists once — the replace path delegates to the same one).
export function forgetPool(poolId) {
  const all = shared(POOLS);
  if (all && typeof all === "object" && !Array.isArray(all)) {
    delete all[String(poolId)];
    setShared(POOLS, all);
  }
  sweepProvisionMemory(poolId);
}

/// What each machine has: {ccswitch, magpie}. ccswitch probes the db FILE
/// on that machine — one exec, a plain shell test (checkPaths precedent),
/// so it works even before sqlite3 is present; magpie is panel-side
/// (profiles recorded), the same for every machine. An unreachable machine
/// reads ccswitch null ("unknown") — never a throw, never a wrong answer.
export async function sourceDetect(machine) {
  let ccswitch = null;
  try {
    ccswitch = (await exec("sh", ["-c", 'test -f "$1"', "sh", dbPath(machine)], { on: machine, timeout: 8000 })).code === 0;
  } catch { /* absent machine */ }
  return { ccswitch, magpie: Object.keys(poolProfiles()).length > 0 };
}

/// The source this machine's panel view shows. With the tabs always visible
/// (2026-12-08), a recorded choice IS the view selector: the magpie tab with
/// no pools shows its empty state, a cc-switch tab without a db shows that
/// machine's read note — each view carries its own unavailable story, and
/// the other tab is one click away. Only the FALLBACK chain (no recorded
/// choice) consults availability: the incumbent cc-switch, then magpie,
/// else null (nothing to show yet).
export function activeSource(machine, avail) {
  const want = (shared(SOURCE) ?? {})[machine ?? ""];
  if (want === "cc-switch" || want === "magpie") return want;
  const a = avail ?? {};
  if (a.ccswitch === true) return "cc-switch";
  if (a.magpie === true) return "magpie";
  return null;
}

/// The unified card seam (docs/arch-magpie-source.md §5): every source
/// renders the same shape {id, name, kind, payload, pool_prefix?} and the
/// launch path only ever sees cards. The cc-switch branch wraps
/// readProviders' output VERBATIM — kind "vendor", payload IS the existing
/// card object, so consumers keep reading exactly what they read before
/// (zero drift). The pool branch (T2) casts Management-API providers and
/// routing groups into the same shape.
export async function readCards(source, machine, app = "claude", poolId = null) {
  if (source === "cc-switch")
    return (await readProviders(machine, app)).map(card =>
      ({ id: card.name, name: card.name, kind: "vendor", payload: card }));
  if (source === "magpie") return poolCards(machine, poolId);
  throw new Error("unknown provider source: " + String(source));
}

/// The pool's cards (magpie round T2): the Management API's Providers list
/// (kind "pool-provider") and Routing groups (kind "pool-group") — a card
/// per provider, a card per group (D3); one list serves every harness. The
/// cards carry no model of their own: the launch pins from the gateway's
/// own catalog (launchModelPicker — the launch key's /v1/models is the one
/// source whose spelling the target gateway actually answers to), and the
/// card picks WHICH entry — a provider's first, or the group's ref.
export async function poolCards(machine, poolId) {
  const profile = poolProfiles()[String(poolId)];
  if (!profile) throw new Error('no gateway profile "' + String(poolId) + '" — reconnect the gateway in the panel');
  // security round: the admin key is a panel-host asset — gateway reads
  // exec HERE, never on the browsed machine (which would become a transit
  // node for pool-management power). machine stays in the signature (the
  // callers pass it) but no longer carries the read.
  void machine;
  const providers = await mgmtGet(null, profile, "providers");
  if (providers.reason) throw new Error(poolError(providers));
  const groups = await mgmtGet(null, profile, "routing-groups");
  if (groups.reason) throw new Error(poolError(groups));
  const plist = unwrapList(providers.json, "providers");
  const glist = unwrapList(groups.json, "groups");
  if (!plist || !glist)
    throw new Error("gateway " + String(poolId) + ": the Management API answer is not the expected list — server version mismatch?");
  return [
    ...plist.map(p => ({
      id: poolId + "/" + String(p.id ?? p.name),
      name: String(p.name ?? p.id),
      kind: "pool-provider",
      payload: p,
      pool_prefix: poolId,
    })),
    ...glist.map(g => ({
      id: poolId + "/group/" + String(g.id ?? g.name),
      name: String(g.name ?? g.id),
      kind: "pool-group",
      payload: g,
      pool_prefix: poolId,
    })),
  ];
}

/// The deployed server wraps each Management-API list in its report object
/// (the providers route answers {providers: [...], presets, …}, the
/// routing-groups route {groups: [...], models, …}) while older builds
/// answer with the bare array — accept both, keyed by the list's own field
/// name; anything else is the version-mismatch error above.
function unwrapList(json, field) {
  if (Array.isArray(json)) return json;
  if (json && typeof json === "object" && Array.isArray(json[field])) return json[field];
  return null;
}

/// The Management API's base URL: the user-asserted endpoint (Connect page /
/// MAGPIE_PUBLIC_URL), plus the documented conveniences — schemeless hosts
/// get http://, portless hosts get the gateway's :3425. A URL with a path
/// means a reverse proxy: no port is invented there. Exported for the rig —
/// the convenience is a §5 contract, worth pinning.
export function poolBase(endpoint) {
  let e = String(endpoint ?? "").trim().replace(/\/+$/, "");
  if (!e) return null;
  if (!/^https?:\/\//i.test(e)) e = "http://" + e;
  if (/^https?:\/\/[^/:]+$/.test(e)) e += ":3425"; // bare host, no port, no path
  return e;
}

/// The reply wire: first line curl's exit code; on success the body then the
/// HTTP status as the last line (-w appends it). Classifies the four read
/// states of docs/arch-magpie-source.md §7: unreachable (curl could not
/// talk), invalid-key (401), not-admin (403 gateway_key_not_admin), and
/// allowed-ips (the other 403 — the refusal that names an address).
function readMgmtReply(out, err) {
  const nl = out.indexOf("\n");
  const rc = (nl < 0 ? out : out.slice(0, nl)).trim();
  if (!/^\d+$/.test(rc)) return { reason: "unreachable", detail: "no answer" };
  const code = Number(rc);
  if (code !== 0) {
    const line = String(err ?? "").trim().split("\n").pop() ?? "";
    if (code === 127) return { reason: "no-curl", detail: line };
    return { reason: "unreachable", detail: line || "curl exit " + code };
  }
  const rest = out.slice(nl + 1);
  const snl = rest.lastIndexOf("\n");
  const status = Number(rest.slice(snl + 1));
  const body = snl >= 0 ? rest.slice(0, snl) : "";
  if (status === 200) return { json: parse(body, null) };
  if (status === 401) return { reason: "invalid-key", detail: body };
  if (status === 403)
    return { reason: body.includes("gateway_key_not_admin") ? "not-admin" : "allowed-ips", detail: body };
  return { reason: "unreachable", detail: "HTTP " + status };
}

/// A read failure as one sentence the panel hint row shows verbatim — the
/// §7 copy, one state each, with the D6 boundary sentence on unreachable.
function poolError(reply) {
  if (reply.reason === "invalid-key")
    return "the gateway does not accept this admin key — check the profile's two keys";
  if (reply.reason === "not-admin")
    return "reading the gateway needs an admin key (magpie gateway-key admin <key-name> local — or any, for other machines) — a plain sharing key gets this refusal";
  if (reply.reason === "allowed-ips")
    return "the gateway's Allowed addresses refused this machine — add the panel host's address to the list";
  if (reply.reason === "no-curl")
    return "curl is missing on this machine — the gateway view needs it the way cc-switch views need sqlite3; install curl and retry";
  return "the gateway is unreachable from this machine (" + (reply.detail || "no answer")
    + ") — network reachability is yours to arrange (VPN, tunnel, LAN); the mod does not configure networks";
}

/// One authenticated GET on the common wire: the key never rides argv
/// (terminals.json keeps argv, ps shows it) — it is planted in a handoff
/// file (RAM, or the transient temp channel) and consumed by curl --header
/// @file, which the script deletes right after (the unified model, §5). curl is the
/// prerequisite (the sqlite3 precedent — RECIPE names it).
async function curlGet(machine, url, key, ua = null) {
  const planted = await plantSecret(machine, "Authorization: Bearer " + key);
  if (!planted)
    throw new Error("no RAM or temp handoff on this machine — the gateway key refuses to ride argv (docs/arch-magpie-source.md §5)");
  // The file path is shell-quoted (a TMPDIR with whitespace must not
  // word-split the rm), and the trap removes it on TERM/INT/EXIT too —
  // a killed or timed-out read must not leave the key behind (a SIGKILL
  // can still, and the OS temp sweep is then the backstop).
  const f = shellQuote(planted.file);
  const r = await exec("sh", ["-c",
    'f=' + f + "; trap 'rm -f \"$f\"' EXIT TERM INT; "
    + 'out=$(curl -sS --max-time 8 --header @"$f" '
    + (ua ? "--header " + shellQuote("User-Agent: " + ua) + " " : "")
    + shellQuote(url)
    + " -w '\\n%{http_code}'); rc=$?; rm -f \"$f\"; printf '%s\\n%s' \"$rc\" \"$out\""],
    { on: machine, timeout: 15000 });
  return readMgmtReply(r.stdout, r.stderr);
}

/// One Management API GET: the admin URL and the admin `any` key on the
/// common wire.
async function mgmtGet(machine, profile, route) {
  return curlGet(machine, poolBase(profile?.endpoint) + "/v1/magpie/admin/" + route, profile.adminKey);
}

/// The gateway's model list as ids, each row's declared context window and
/// output cap, and its display name ({"data":[…]} — anything else reads as
/// a shape mismatch, which is a soft unreachability: the caller falls
/// through instead of trusting a gateway it cannot read). The read presents
/// as Claude Code — the gateway names the calling agent by the User-Agent
/// and stamps that agent's window settings into every row before serving —
/// so what comes back is what a Claude Code session would be told: the
/// per-model, per-provider (<provider>/*) and global (*) context windows
/// set for the claude agent in magpie ride each entry's context_window
/// (CatalogFor -> withAgentWindows), beside the row's own max_output_tokens
/// and display_name.
async function gatewayModels(machine, base, key) {
  const reply = await curlGet(machine, base + "/v1/models", key, "claude-cli/herdr");
  if (reply.reason) return reply;
  const data = Array.isArray(reply.json?.data) ? reply.json.data : null;
  if (!data) return { reason: "unreachable", detail: "the model list came back in an unexpected shape" };
  const ids = data.map(m => m?.id).filter(Boolean).map(String);
  const windows = {}, outputs = {}, names = {}, backends = {};
  for (const m of data) {
    if (!m?.id) continue;
    const id = String(m.id);
    const w = Number(m.context_window), o = Number(m.max_output_tokens);
    if (Number.isFinite(w) && w > 0) windows[id] = w;
    if (Number.isFinite(o) && o > 0) outputs[id] = o;
    if (typeof m.display_name === "string" && m.display_name.trim()) names[id] = m.display_name.trim();
    if (Array.isArray(m.api_types) && m.api_types.length)
      backends[id] = m.api_types.map(String).filter(t => t === "chat_completions" || t === "responses" || t === "anthropic_messages");
  }
  return { ids, windows, outputs, names, backends };
}

/// The local client's own provider table (`magpie providers`) — the reliable
/// joined signal on a real machine: the joined remote is listed there as
/// "Remote magpie <id> <url>". The loopback namespace check confirms a join
/// exactly when the machine's gateway is daemon-resident (it serves any
/// loopback caller), so this read is the not-resident machine's reliable
/// signal — the launch endpoint and the provision state both fall back to it.
/// Resolving magpie's own binary inside one exec: `command -v` alone misses
/// a user-local install under the app's GUI environment — apps launch with
/// the system's short PATH, and the curl installer puts magpie in
/// ~/.local/bin without sudo (the real-machine install probe that kept
/// re-offering the install). The two installer-known locations follow; no
/// hit anywhere exits 1 and the caller reads the client as missing.
const MAGPIE_BIN = "b=$(command -v magpie 2>/dev/null) || true; "
  + "[ -n \"$b\" ] || b=$HOME/.local/bin/magpie; "
  + "[ -x \"$b\" ] || b=/usr/local/bin/magpie; [ -x \"$b\" ]; ";

/// The user's home, guarded: the app's mod sandbox exposes no host env
/// object (a real-machine Mac launch died reading HOME off undefined —
/// the Node rig masked it), while a local exec there already inherits the
/// app's real HOME (spawn.rs's Command inherits the process env). An empty
/// result means "pin nothing — inherit the exec environment".
export function userHome(env) {
  if (env === undefined)
    env = typeof process === "undefined" || !process.env ? undefined : process.env;
  return (env && env.HOME) ?? "";
}

async function localJoined(machine, poolId) {
  // the id is a validated slug (validPoolProfile: lowercase letters,
  // digits, dashes) — safe to embed in the grep pattern bare; quoting it
  // would put literal quote characters INTO the pattern
  const id = String(poolId).replace(/[^a-z0-9-]/g, "");
  // magpie reads its provider table under the USER'S real home. Pin it only
  // when the host exposes an env at all (userHome's guard): the rig's shim
  // re-homes every exec so the pin defeats the re-homing there, while the
  // app's sandbox inherits the real HOME un-pinned; a remote machine's exec
  // already homes to its own user
  const pinned = userHome();
  const home = machine || !pinned ? "" : "HOME=" + shellQuote(pinned) + "; ";
  // the ledger read is two greps, not one: the line must name the remote
  // AND carry the id as a whole word (slug-char bounded). tr strips the
  // client's own ANSI styling first — magpie renders the name and id
  // columns through lipgloss, and a styled run puts escape bytes between
  // the words (the real-machine join the probe missed)
  try {
    const r = await exec("sh", ["-c",
      home + MAGPIE_BIN + "\"$b\" providers 2>/dev/null"
      // full SGR sequences, not bare escape bytes: a leftover [2m would put
      // the letter m right against the id and the slug-boundary grep would
      // miss it (printf injects the ESC byte — portable across BSD/GNU sed)
      + " | sed \"s/$(printf '\\033')\\[[0-9;]*m//g\""
      + " | grep -i \"remote magpie\" | grep -q \"[^a-z0-9-]" + id + "[^a-z0-9-]\""],
      { on: machine, timeout: 8000 });
    return r.code === 0;
  } catch { return false; }
}

/// P2: is anything answering on that base at all? Any HTTP status proves a
/// listener; a curl transport failure does not (what the listener accepts —
/// or refuses — is the namespace check's job, not this ping's). No RAM
/// handoff needed:
/// nothing secret rides this probe.
async function poolPing(machine, base) {
  const r = await exec("sh", ["-c",
    "curl -sS --max-time 3 -o /dev/null " + shellQuote(base + "/v1/models") + " 2>/dev/null; exit $?"],
    { on: machine, timeout: 8000 });
  return r.code === 0;
}

/// The connect affordance's detection pair (docs/local-gateway-connect.blueprint.md C1).
/// The probe asks the PANEL HOST only (machine null): is anything answering on the
/// gateway's default address? Keyless on purpose — the ping primitive carries no
/// credential (the rig's negative pin guards that), the answer says "a listener
/// exists", never "who you are". A transport failure is a non-answer: false, not a
/// thrown surface.
export async function localGatewayProbe() {
  try { return await poolPing(null, "http://127.0.0.1:3425"); }
  catch { return false; }
}

/// The pure seam the dialog renders from: the default address is offered only while
/// it is NOT already recorded — a profile pointing at the probed default address
/// (its poolBase normalization equals the exact ADDR below) suppresses the hint.
/// Not answered → null. Sync and side-effect-free so the rig drives it directly.
export function localGatewayDecision(answered, profiles) {
  const ADDR = "http://127.0.0.1:3425";
  if (!answered) return null;
  for (const p of Object.values(profiles ?? {}))
    if (poolBase(p?.endpoint) === ADDR) return null;
  return ADDR;
}

/// The per-machine launch endpoint, D4's duality: P2 — the target's loopback
/// gateway answers AND, asked with the LAUNCH key, lists models in this
/// pool's namespace (a joined client of THIS pool) → launch loopback (local
/// usage, routing); anything else on loopback (no client, another gateway's
/// client, a stranger on the port) falls to P4 — the asserted endpoint
/// reachable from the target → launch direct, zero install. Never launches
/// with the admin key: only the launch gateway key travels (D4).
export async function poolLaunchEndpoint(machine, profile, poolId) {
  const base = poolBase(profile?.endpoint);
  if (!base) throw new Error("the gateway profile has no endpoint — reconnect the gateway in the panel");
  const id = String(poolId);
  let note = null;
  const LOOP = "http://127.0.0.1:3425";
  if (await poolPing(machine, LOOP)) {
    const v = await gatewayModels(machine, LOOP, profile.launchKey);
    if (!v.reason && v.ids.some(x => x === id || x.startsWith(id + "/")))
      // the catalog rides for the pin and the /model lineup: on loopback it
      // is the CLIENT's spelling (<poolId>/ + the pool's ref — how a joined
      // remote's entries read, wg/zhipu/glm-5.3-flash on the real machine)
      return { mode: "loopback", endpoint: LOOP, ids: v.ids, windows: v.windows, outputs: v.outputs, names: v.names, backends: v.backends };
    // magpie's gateway serves any caller from loopback (its own words:
    // "accepts anything"), so a daemon-resident joined client confirms right
    // here; what falls through is the gateway not running, another gateway's
    // client, or a stranger on the port — the one loopback refusal in
    // magpie's guards (a locally-known expired key) cannot fire, the launch
    // key is never a local key
    // F-α: the client notes name the LAUNCH machine's client — "the
    // machine's" only stays when the launch is this machine's own (machine
    // falsy); the loopback-unconfirmed note names no client, so it stands.
    const whose = machine ? machine + "'s" : "the machine's";
    if (await localJoined(machine, id))
      note = whose + " client has gateway " + id + " joined but its loopback did not confirm this gateway — launching direct against " + base;
    else {
      note = "the machine's loopback gateway did not confirm this gateway — its client may serve another gateway; launching direct against " + base;
      if (!v.reason) {
        const theirs = v.ids.map(x => x.split("/")[0]).find(p => p && p !== id);
        if (theirs) note = whose + " client serves gateway " + theirs + ", not " + id + " — launching direct against " + base;
      }
    }
  }
  const p4 = await gatewayModels(machine, base, profile.launchKey);
  if (p4.reason === "unreachable" || p4.reason === "no-curl") {
    if (p4.reason === "no-curl") throw new Error(poolError(p4));
    throw new Error("the gateway " + base + " is unreachable from " + (machine || "this machine")
      + " (" + (p4.detail || "no answer")
      + ") — network reachability is yours to arrange (VPN, tunnel, LAN); the mod does not configure networks");
  }
  if (p4.reason) throw new Error(poolError(p4)); // server up, key/ACL says no
  // the catalog here is the POOL's own spelling (zhipu/glm-5.3-flash on the
  // real deployment; a found group answers to auto/<model>, group.go:3134)
  return note ? { mode: "direct", endpoint: base, note, ids: p4.ids, windows: p4.windows, outputs: p4.outputs, names: p4.names, backends: p4.backends }
    : { mode: "direct", endpoint: base, ids: p4.ids, windows: p4.windows, outputs: p4.outputs, names: p4.names, backends: p4.backends };
}

/// The pool launch notice body, composed once (F-α, C1): leg sentence + pin
/// segment + loginBacked suffix, so the panel's doPoolLaunch renders one
/// call and keeps only its auditNote suffix. The loopback leg names the
/// LAUNCH machine's own gateway — "<machine>'s" when the launch rides
/// another machine, today's "this machine's" words when machine is falsy;
/// the direct leg keeps today's wording (endpoint + w.note after an em
/// dash). A pinned model rides as " on <model>" in place of the /model
/// hint, and the host-quota sentence appends when info.loginBacked rose.
/// No validity wording anywhere.
export function poolLaunchNote(p, w, info, machine) {
  const pinned = info?.model ? " on " + info.model
    : " — no model pinned: /model <provider>/<model> inside the session (the gateway turns away unknown ids)";
  return (w.mode === "loopback"
    ? p.name + ": launched on " + (machine ? machine + "'s" : "this machine's") + " own magpie gateway"
    : p.name + ": launched direct against " + (w.endpoint ?? "the gateway") + (w.note ? " — " + w.note : "")) + pinned
    + (info?.loginBacked ? " — this model serves the gateway host's own login: its quota is consumed on the gateway host" : "");
}

/// Values that would break the single-quoted TOML spell (or the shell) —
/// endpoints and model ids are server-controlled slugs, so this is a guard,
/// not a parser.
function tomlSafe(value, what) {
  if (String(value).includes("'")) throw new Error("the gateway " + what + " contains a single quote — magpie ids and endpoints are slugs; fix the profile");
  return String(value);
}

/// The codex leg (D4): the magpie wiring table's provider entry as -c
/// overrides — one process, the live config.toml untouched. The launch key
/// rides the handoff as $s (the recorded argv keeps the MAGPIE_API_KEY
/// reference, never the value) — RAM channel, transient temp file otherwise
/// (ADR 20); no inline fallback remains anywhere.
async function poolCodexArgv(machine, endpoint, key, model, extra, rc) {
  const ep = tomlSafe(endpoint, "endpoint");
  const overrides = [
    "model_provider='magpie'",
    "model_providers.magpie={name='magpie',base_url='" + ep + "/v1',model_catalog_url='" + ep + "/v1/codex/models',env_key='MAGPIE_API_KEY',wire_api='responses',supports_websockets=false}",
  ];
  if (model) overrides.push("model='" + tomlSafe(model, "model id") + "'");
  const tail = extra.map(shellQuote).join(" ");
  const words = ["codex", "--no-daemon", ...overrides.flatMap(o => ["-c", shellQuote(o)]), ...(tail ? [tail] : [])].join(" ");
  const planted = await plantSecret(machine, key);
  if (!planted)
    throw new Error("no RAM or temp handoff on this machine — the gateway key refuses to ride argv (docs/arch-magpie-source.md §5)");
  return handoffScript(planted.file, rc
    ? 'export MAGPIE_API_KEY="$s"; exec env MAGPIE_API_KEY="$MAGPIE_API_KEY" bash ' + (rc.login ? "-lic" : "-ic") + " " + shellQuote(words)
    : 'exec env MAGPIE_API_KEY="$s" ' + words);
}

/// The pool's /model lineup (the real-machine round): Claude Code's picker
/// lists built-in names only, its gateway discovery keeps only
/// claude/anthropic ids, and the env pin alone gives one row at most — so a
/// pool launch ships its own lineup, built straight from the target's
/// catalog (where.ids — already spelled the way that gateway answers), the
/// clicked card's target first, built-ins replaced (their names 404 behind
/// the gateway). Labels come from the Management API's display names; a
/// failed mgmt read degrades the labels to bare ids, a missing catalog to
/// no lineup (and then no pin either).
async function poolModelPicker(poolId, card, where) {
  const all = Array.isArray(where.ids) ? where.ids : [];
  if (!all.length) return null;
  // the leg DETERMINES the catalog's spelling (the Pass-74 lesson): on
  // loopback the client's catalog spells every entry <poolId>/ + the pool's
  // ref — narrow to THIS pool's entries and match in the pool spelling,
  // keeping the client-spelled id as the model (it is what that gateway
  // answers to); on direct the catalog is already the pool spelling
  const prefixed = where.mode === "loopback";
  const prefix = String(poolId) + "/";
  const own = prefixed ? all.filter(x => x === poolId || x.startsWith(prefix)) : all;
  const strip = ref => prefixed && ref.startsWith(prefix) ? ref.slice(prefix.length) : ref;
  let cards;
  try { cards = await poolCards(null, poolId); } catch { cards = []; }
  const names = {};
  let groupKey = "";
  for (const c of cards) {
    if (c.kind === "pool-group") groupKey = String(c.payload?.ref || c.payload?.id || "");
    else if (c.payload?.id) names[String(c.payload.id)] = String(c.name ?? c.payload.id);
  }
  const rows = own.map(ref => {
    const head = strip(ref).split("/")[0];
    const known = names[head];
    // no mgmt name for the provider: the catalog row's own display_name
    // (a group answers with its group name) degrades the label to
    // something readable instead of a bare namespaced id
    return { model: ref, label: known ? known + " · " + strip(ref).slice(head.length + 1) : (where.names?.[ref] || ref) };
  });
  // the clicked card's target, found IN the catalog: a provider card leads
  // with that provider's first catalog id; a group card with the group's
  // ref (a found group answers to its auto/<model>), falling to the one
  // group/auto entry when the catalog spells it another way
  const pid = String(card.payload?.id ?? "");
  const target = card.kind === "pool-group"
    ? own.find(x => strip(x) === groupKey || strip(x) === "group/" + groupKey)
      || own.find(x => { const h = strip(x).split("/")[0]; return h === "auto" || h === "group"; })
    : own.find(x => strip(x).split("/")[0] === pid);
  const pinned = rows.filter(r => r.model === target);
  const rest = rows.filter(r => r.model !== target);
  if (pinned.length && card.name) pinned[0].label = String(card.name);
  const options = [...pinned, ...rest];
  return { options, replaceBuiltInOptions: true, pinned: pinned.length ? pinned[0].model : null };
}

/// The launch verb for a pool card (D4): resolve the per-machine endpoint,
/// then synthesize per harness — claude gets a pool env card through the
/// existing harness launch (its leak-blocks, hooks policy, handoff channel
/// and audit all apply unchanged; a pool carries no MCP set), codex gets the
/// provider-entry overrides. Model ids pass through verbatim (the pool
/// namespace spells `<pool>/<provider>/<model>`); no model given, the agent
/// picks natively in its own /model — the pinned id and the /model lineup
/// both come from the target's catalog, so they are always in a namespace
/// that gateway answers to. `info.pool` and `info.model` carry the endpoint
/// and model decisions for the consent dialog and the status line.
export async function launchPool(card, extra = [], machine = null, app = "claude", info = null) {
  if (await machinePlatform(machine) === "windows")
    throw new Error("this machine runs Windows — provider launches need the Windows recipes (not built yet). Plain agent rows still work.");
  const profile = poolProfiles()[String(card.pool_prefix)];
  if (!profile) throw new Error('no gateway profile "' + String(card.pool_prefix) + '" — reconnect the gateway in the panel');
  const where = await poolLaunchEndpoint(machine, profile, card.pool_prefix);
  if (info) info.pool = where;
  // the model comes from the target's own catalog: the clicked card picks
  // WHICH entry (a provider's first, or the group's ref) and the catalog
  // spells it exactly the way that gateway answers — no per-leg translation
  const picker = await poolModelPicker(String(card.pool_prefix), card, where);
  const model = (picker && picker.pinned) || null;
  if (info) info.model = model;
  // the row's identity lands on the gateway host: name the leg. The fact's
  // source is the MANAGEMENT answer's account field (the declaration magpie's
  // own page renders), riding the card payload verbatim — the agent-side
  // catalog carries no marker at all. The shipped model gate stays: without a
  // pinned model the notice says "/model inside the session", and "this
  // model serves…" must not dangle.
  if (info && model && card.payload?.account != null) info.loginBacked = true;
  const rc = await rcMode(machine);
  // Per-harness pool leg via the optional poolLaunch? hook; its documented
  // default (hook absent, e.g. claude) is the claude-shaped pool env path
  // below. Unknown app falls back to claudeHarness like the other wrappers.
  const harness = harnessFor(app);
  if (typeof harness.poolLaunch === "function")
    return harness.poolLaunch({ machine, profile, where, model, extra, rc, info });
  // the unknown-id valves: CLAUDE_CODE_MAX_CONTEXT_TOKENS is the client's
  // own remedy for a model id it does not know (the launch ⚠ + a hard-coded
  // 1m assumption) — with it set, the unknown id stays
  // unrecognized-but-quiet and the auto-compact window is this value; its
  // sibling CLAUDE_CODE_MAX_OUTPUT_TOKENS replaces the assumed reply cap
  // the same way. The values are the gateway's own declarations for the
  // pinned id (context_window / max_output_tokens off the catalog row —
  // the per-model/per-provider/per-agent windows set in magpie ride the
  // row already, the read presenting as Claude Code); undeclared falls to
  // 1m, what the client itself assumes, and no output cap is invented.
  // Known ids never read the context var (their catalog window wins), so
  // it is inert on claude-shaped rows.
  const env = { ANTHROPIC_BASE_URL: where.endpoint, ANTHROPIC_AUTH_TOKEN: profile.launchKey,
    CLAUDE_CODE_MAX_CONTEXT_TOKENS: String((model && where.windows?.[model]) || 1000000) };
  if (model && where.outputs?.[model]) env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(where.outputs[model]);
  // the pin rides the blob's `model` key, NOT env.ANTHROPIC_MODEL: the env
  // var pins the ambient default and competes with the user's own settings
  // env, the key is the user's configured choice — session-scoped either
  // way, /model still overrides within the session.
  const settings = { env };
  if (model) settings.model = String(model);
  if (picker) settings.modelPicker = { options: picker.options, replaceBuiltInOptions: picker.replaceBuiltInOptions };
  // src spells the panel host ("") — a pool card's credential comes from the
  // panel's own gateway profile, so the audit labels the panel
  // host→machine hop honestly (never "same-machine" for a cross hop). The
  // carry policy still has nothing to decide: a pool blob has no hooks and
  // no MCP set, so stripping never fires and the walk finds no path slots.
  return claudeHarness.launch({ name: card.name, settings }, machine, extra, rc, null, "", info);
}

// ---------------------------------------------------------------------------
// Provision layer (magpie round T4): bring a target machine onto the pool —
// install the client (the official installer) and add the pool to it
// (additive Remote magpie) — with consent before every heavy step (D5).

/// shared() key for the per-target×pool provision memory:
/// {[machine ?? ""]: {[poolId]: {choice: "direct" | "provision",
/// client: boolean | null}}} — the choice the provision dialog made, so a
/// settled pair skips the dialog from then on (D4's 选择按目标机记忆).
/// The record is context-bound (建议 5, ruled 2026-12-11): client snapshots
/// whether the machine had a magpie client when the record was made
/// (true = made as a join, false = made as an install), and a record whose
/// snapshot no longer matches a fresh probe re-asks instead of skipping.
/// null client — records written before this shape existed, and legacy bare
/// strings read through — matches any presence. "provision" pairs normally
/// hit the connected fast path; the record is what remains if the client
/// later goes missing.
export const MAGPIE_OK = "provider-menu.magpie.ok";

/// shared() key for the auto-provision master switch (per machine, "" = this
/// machine): absent = on. Off = only already-connected machines launch;
/// anything else gets the dialog again, whatever the memory says (D5).
export const MAGPIE_AUTO = "provider-menu.magpie.auto";

/// The provision state of one target×pool — the probe chain P4→P1→P3→P2
/// (D5), blocking-cheapest first: P4 the gateway endpoint reachable from the
/// target (asked with the launch key — a listener that does not know the
/// key is no good to provision against); P1 the magpie CLI on the target;
/// P3 the loopback gateway listing THIS pool's namespace (D4's pair: P2 the
/// ping, then the namespace check). action: "none" (connected — launch
/// straight away) | "join" (client, other pool) | "install" (no client) |
/// "blocked" (P4 failed — nothing to provision against, and a direct launch
/// would fail too; detail carries the copy).
export async function provisionState(machine, poolId) {
  const profile = poolProfiles()[String(poolId)];
  if (!profile) throw new Error('no gateway profile "' + String(poolId) + '" — reconnect the gateway in the panel');
  const base = poolBase(profile.endpoint);
  const p4 = await gatewayModels(machine, base, profile.launchKey);
  if (p4.reason) {
    if (p4.reason === "no-curl") return { reachable: false, client: false, connected: false, action: "blocked", detail: poolError(p4) };
    return { reachable: false, client: false, connected: false, action: "blocked", detail: p4.reason === "unreachable"
      ? "the gateway " + base + " is unreachable from " + (machine || "this machine")
        + " (" + (p4.detail || "no answer") + ") — network reachability is yours to arrange (VPN, tunnel, LAN); the mod does not configure networks"
      : poolError(p4) };
  }
  let client = false;
  try { client = (await exec("sh", ["-c", MAGPIE_BIN], { on: machine, timeout: 8000 })).code === 0; } catch { client = false; }
  let connected = false;
  if (await poolPing(machine, "http://127.0.0.1:3425")) {
    const v = await gatewayModels(machine, "http://127.0.0.1:3425", profile.launchKey);
    connected = !v.reason && v.ids.some(x => x === String(poolId) || x.startsWith(String(poolId) + "/"));
  }
  // the client's own provider table is the join ledger — it lists the
  // joined remote whether or not the client's gateway is running right
  // now (a headless box between reboots is still joined); the loopback
  // namespace check above already confirms a daemon-resident client (the
  // gateway serves any loopback caller), so this read is the not-resident
  // one's
  if (!connected && client) connected = await localJoined(machine, String(poolId));
  return { reachable: true, client, connected, action: !client ? "install" : connected ? "none" : "join" };
}

/// The consent memory, read and written (choice null clears — un-remember;
/// client snapshots the machine's client presence at record time — the
/// 建议 5 context binding). Pure helpers so the rig can drive the dialog's
/// policy. Reads wrap legacy bare strings as {choice, client: null}.
export function provisionChoice(machine, poolId) {
  const v = ((shared(MAGPIE_OK) ?? {})[machine ?? ""] ?? {})[String(poolId)] ?? null;
  return v == null || typeof v === "object" ? v : { choice: v, client: null };
}

export function rememberProvision(machine, poolId, choice, client = null) {
  const all = shared(MAGPIE_OK) ?? {};
  const row = { ...(all[machine ?? ""] ?? {}) };
  // normalize at the only write path: a truthy non-boolean would never
  // equal the probe's boolean and re-ask forever — the type is the JSDoc's
  if (choice) row[String(poolId)] = { choice, client: client == null ? null : Boolean(client) }; else delete row[String(poolId)];
  setShared(MAGPIE_OK, { ...all, [machine ?? ""]: row });
}

/// Is a provision record still true of the machine as probed now? A record
/// is fresh while its client snapshot matches the fresh probe (action
/// "join" = a client is present, "install" = none) — a flip re-asks the
/// dialog instead of trusting the old answer. A null client (the legacy
/// binding) matches anything; a missing record is not stale.
export function provisionFresh(record, action) {
  if (!record || typeof record !== "object") return true;
  return record.client == null || record.client === (action === "join");
}

/// The master switch read: absent is ON (D5 default).
export function autoProvision(machine) {
  return ((shared(MAGPIE_AUTO) ?? {})[machine ?? ""] ?? true) !== false;
}

/// The provision terminal: install (when asked) then join, ONE terminal the
/// person watches. The launch key is planted now and read LATE — after the
/// installer had its go — so the recorded command line keeps only the
/// "$PMK" reference; nothing secret ever rides argv. The join is magpie's
/// additive spell (`provider add remote-magpie … id=<pool>`): pools already
/// on the machine stay, `id=<pool>` namespaces the new one.
export async function poolProvisionArgv(machine, poolId, install, launchArgv, agentLabel) {
  const profile = poolProfiles()[String(poolId)];
  if (!profile) throw new Error('no gateway profile "' + String(poolId) + '" — reconnect the gateway in the panel');
  const base = poolBase(profile.endpoint);
  if (!base) throw new Error("the gateway profile has no endpoint — reconnect the gateway in the panel");
  const planted = await plantSecret(machine, String(profile.launchKey));
  if (!planted)
    throw new Error("no RAM or temp handoff on this machine — the gateway key refuses to ride argv (docs/arch-magpie-source.md §5)");
  const file = planted.file;
  const die = '{ echo \'provider credential file missing (session ended?) — retry from the menu\'; exit 1; }';
  // the launch leg (the real-machine round): when given, the terminal ENDS
  // by starting the agent — on a fresh add and on an already-joined one
  // alike; a failed join leaves the terminal with magpie's words and starts
  // nothing. The launch argv is the harness's own ["bash","-c", script]
  // composition; its handoff file is swept by the head's trap together with
  // the join key's, so a canceled gate or a failed join leaves nothing
  // behind. (After the launch body's own read removes the file the trap is
  // a no-op — and once exec starts the agent, it never returns to it.)
  let launch = "";
  if (launchArgv) {
    if (!Array.isArray(launchArgv) || launchArgv[0] !== "bash" || launchArgv[1] !== "-c" || typeof launchArgv[2] !== "string")
      throw new Error("the launch leg arrived in an unexpected shape — retry from the menu");
    launch = launchArgv[2];
  }
  let sweep = "";
  if (launch) {
    const lm = launch.match(/^s="\$\(cat '([^']+)'/)
      || launch.match(/^\[ -f '([^']+)' \] \|\|/);
    if (!lm) throw new Error("the launch leg lost its handoff file — retry from the menu");
    sweep = "lf=" + shellQuote(lm[1]) + "; ";
  }
  // the trap opens the SCRIPT, before the installer: an install failure
  // still removes the planted key file (the join-only variant is unchanged
  // in effect — rm -f on an already-removed path is a no-op)
  // the curlGet shape — assign then single-quoted trap body: immune to
  // every metachar the path could carry
  const head = "f=" + shellQuote(file) + "; " + sweep
    + "trap '" + (sweep ? 'rm -f "$f" "$lf"' : 'rm -f "$f"') + "' EXIT INT TERM; ";
  const startLine = launch
    ? "; echo " + shellQuote("starting " + String(agentLabel ?? "the agent") + "…") + "; " + launch
    : "";
  const join = "PMK=\"$(cat \"$f\" 2>/dev/null)\"; [ -n \"$PMK\" ] || " + die + "; rm -f \"$f\""
    + '; echo "adding gateway ' + shellQuote(String(poolId)) + ' (additive — gateways already on this machine stay)…"; '
    + "out=$(magpie provider add remote-magpie \"$PMK\" url=" + shellQuote(base) + " id=" + shellQuote(String(poolId)) + " 2>&1); st=$?; echo; "
    // re-joining an already-joined gateway is SUCCESS when magpie says the
    // key matches (the exact real-machine second-run wording); anything
    // else keeps the honest failure with magpie's own words shown
    + "case \"$out\" in *\"already added\"*) echo \"already joined — the gateway is on this machine's client with this key; nothing to change\" ;; "
    // the arm keys on magpie's own refusal wording — magpie only emits it
    // when the presented key EQUALS the stored one (the sameProvider-gated
    // branch of provider.Add — "<name> is already added with that key (<id>)"), so
    // a key-mismatch re-add cannot read as success today; a magpie wording
    // change would flip this arm
    + "*) [ $st -eq 0 ] && echo \"added gateway " + shellQuote(String(poolId)) + "\""
    + " || { echo \"$out\"; echo \"join failed (exit $st) — check the address and gateway id\"; exit \"$st\"; } ;; esac"
    // the resident arm (research v3): the machine's own gateway, resident as
    // a user service, serves the joined pool from loopback — the gateway
    // accepts any caller there (gateway.go:54, "accepts anything"), so once
    // the daemon answers, launches take the loopback leg on the next click.
    // Consent-gated like the installer, best-effort: magpie's own words on
    // failure, the direct leg unchanged, the launch still runs. A failed join
    // exits above — the offer (and the agent) belong to a joined machine only.
    + "; echo 'Will run: magpie daemon install (the official service install: the gateway runs as a user service — from boot or login, restarted when it stops; an already-installed service is rewritten and restarted; launches here then reach the gateway through this machine)'"
    + "; printf 'Run it? [y/N] '; read -r ans; "
    + "case \"$ans\" in y|Y) out=$(magpie daemon install 2>&1); st=$?; echo \"$out\"; "
    + "[ $st -eq 0 ] && echo 'the magpie gateway now runs as a user service on this machine — launches here reach the gateway through it' "
    + "|| echo \"daemon install failed (exit $st) — the gateway is not resident; launches go straight to the gateway address (start it later with: magpie daemon start)\" "
    + ";; *) echo 'Skipped — no service was installed; launches go straight to the gateway address.' ;; esac" + startLine;
  // the install gate (this round): the exact command prints in the terminal
  // and asks y/N before anything runs — before this, the first thing the
  // person saw was the installer's own sudo password prompt. Canceling
  // exits here and the head's trap removes the planted key: nothing was
  // installed, nothing added. The join-only variant carries one gate of its
  // own — the resident offer below the join.
  const gate = "echo 'Will run: curl -fsSL https://usemagpie.ai/install.sh | sh (the official magpie installer; it may ask for your password)'; "
    + "printf 'Run it? [y/N] '; read -r ans; "
    + "case \"$ans\" in y|Y) ;; *) echo 'Canceled — nothing ran, nothing was installed or added.'; exit 0 ;; esac; ";
  return ["bash", "-c", head + (install
    ? gate + "echo 'installing magpie…'; curl -fsSL https://usemagpie.ai/install.sh | sh; st=$?; [ $st -eq 0 ] || { echo \"install failed (exit $st) — install manually and retry\"; exit $st; }; echo; " + join
    : join)];
}

/// The family-fit display resolution of a pool row (F-β, C5 — pure, for the
/// rig; display-only, it never gates a launch — dim-not-hide, research doc
/// plan 6): "own" when the payload's own account backs THIS harness's
/// family, "other" for a foreign one (vocabulary-free — any agent id the
/// mod has no section for lands here safely), "any" when no account rides
/// the payload or the account is plugin-backed (builtin truthy — the
/// gateway translates, so the card is family-agnostic). WSL on the account
/// is a display suffix (·wsl), never a fit input.
export function poolFamilyFit(payload, app) {
  const account = payload?.account;
  if (!account) return "any";
  if (account.builtin) return "any";
  if (account.agent === app) return "own";
  return "other";
}

/// The panel's rows for one machine+app — the source seam, one call: the
/// incumbent cc-switch rows verbatim (apart from the official rows'
/// loginFact enrichment readProviders' §7.5 post-step applies), or pool
/// rows normalized to the same render
/// contract ({name, current:false, launchable:true} plus the fields the
/// launch branch reads). The pool list is harness-independent (D3): every
/// harness section shows it, the click's app picks the leg. poolId null =
/// the first VISIBLE pool (the picker refines this in T5).
export async function panelRows(machine, app, poolId = null) {
  const source = activeSource(machine, await sourceDetect(machine));
  if (source !== "magpie") return readProviders(machine, app); // cc-switch rows — loginFact rides readProviders' §7.5 post-step
  // Visibility scoping (local-gateway-binding C3/B3): within THIS read, the
  // two selection reads below resolve through the machine's VISIBLE set —
  // the local alias re-points them at visiblePoolProfiles(machine). An
  // explicitly named but hidden id finds no profile (the [] guard below —
  // which is also the reachability guard for launchPool's card-prefixed
  // by-id read: no list-path caller can hand a hidden id onward), and the
  // unset id falls through to the FIRST VISIBLE entry, not the first
  // recorded one.
  const poolProfiles = () => visiblePoolProfiles(machine);
  const pool = String(poolId ?? Object.keys(poolProfiles())[0] ?? "");
  if (!pool || !poolProfiles()[pool]) return [];
  return (await readCards("magpie", machine, app, pool)).map(c => ({
    name: c.name, current: false, launchable: true, reason: "",
    kind: c.kind, pool_prefix: c.pool_prefix, payload: c.payload,
    // F-β: the payload's own account raises the family-fit question; rows
    // without one stay untouched (fit absent == the "any" state — no tag
    // change, no dim), the shape the render-contract rows pin verbatim.
    ...(c.payload?.account ? { fit: poolFamilyFit(c.payload, app) } : {}),
  }));
}

/// The panel's view source for one machine — the picker, the row set and
/// the status row all derive from this one call.
export async function panelSource(machine) {
  return activeSource(machine, await sourceDetect(machine));
}

/// The pool's status-row facts: display name, asserted endpoint, and
/// whether the launch key may see usage (GET /v1/magpie/limit — a key reads
/// only its own status). quotas off, an unreadable answer, or no answer at
/// all all hide the usage entry — the §7 graceful degradation; the rest of
/// the row stays.
export async function poolStatus(machine, poolId) {
  const profile = poolProfiles()[String(poolId)];
  if (!profile) throw new Error('no gateway profile "' + String(poolId) + '" — reconnect the gateway in the panel');
  void machine; // the probe rides the panel host (see poolCards)
  const base = poolBase(profile.endpoint);
  let usageOn = false;
  try {
    // panel-host exec, same reason as poolCards above
    const r = await curlGet(null, base + "/v1/magpie/limit", profile.launchKey);
    usageOn = !r.reason && r.json?.quotas === true;
  } catch { usageOn = false; }
  return { id: String(poolId), name: String(profile.name ?? poolId), endpoint: base, usageOn };
}

// ---------------------------------------------------------------------------
// Cross-source carry classes (magpie round T6, D7): what a cc-switch card
// does when its launch rides onto a machine whose manager is the pool.
// "vendor" — the payload is self-sufficient (a global endpoint + its own
// key): it carries; the advisory says the session pins the carried identity.
// "manager" — the payload points at A manager (a loopback gateway, the
// cc-switch router, an official/router contract): carried verbatim it hits
// the wrong gateway or a 401, and translating needs to read the other
// manager — refused in v1 (the deferred ODP). Pool cards never enter this:
// their payload is re-synthesized at the target (D4), nothing carries.

function hostIsLoopback(host) {
  const h = String(host ?? "").toLowerCase().replace(/\.$/, "");
  return h === "localhost" || h === "::1" || h === "[::1]" || /^127\.(?:\d{1,3})\.(?:\d{1,3})\.(?:\d{1,3})$/.test(h);
}

function urlHostIsLoopback(u) {
  const s = String(u ?? "").trim();
  if (!s) return false;
  let rest = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[/?#]/)[0].replace(/^[^@]*@/, "");
  const host = rest.includes("]:") ? rest.slice(0, rest.indexOf("]:") + 1) : rest.split(":")[0];
  return hostIsLoopback(host);
}

/// The carry class of one card (pure, for the rig): "official" | "vendor" |
/// "manager" | "pool". The official legs carry nothing by construction (the
/// identity is the target machine's own login material), so they are their
/// own class — checked BEFORE the codex launchable short-circuit: a
/// not-current official card belongs to the rotation refusal, not the
/// manager one (D7; audit §4's mis-carried reason). codex table values are
/// TOML raw (JSON-quoted strings) — stripped here before the host test.
export function crossSourceClass(card, app) {
  // App-independent early returns stay in the thin wrapper; the per-harness
  // endpoint/route rule lives on HARNESS[app].crossSourceClass (unknown app
  // falls back to claudeHarness, preserving the prior default slot).
  if (card?.kind === "pool-provider" || card?.kind === "pool-group") return "pool";
  if (card.official === "plain" || card.official === "account-dir"
    || card.official === "live-home" || card.official === "not-current") return "official";
  const harness = harnessFor(app);
  return harness.crossSourceClass(card);
}

/// The directory a copied session must land in so an official leg's launch
/// finds it (the C1 seam: the placement root follows the pin — migrate.js
/// consumes this, null means the default placement). codex live-home → the
/// resolved live home (ccOverrideDir's expansion — sessions land where
/// CODEX_HOME points). claude account-dir → the machine-resolved account
/// config dir, but only where the launch PINS it: the shape-② default-slot
/// card runs plain on the default home, so its root is null like a plain
/// card's. An account that is not on the machine throws the same shared
/// not-on-device sentence the launch throws — migrate refuses the placement
/// instead of dropping a transcript into a directory nothing reads. One
/// resolver (claudeAccountLeg) serves both this and the launch leg — the
/// id-space logic exists once.
export async function officialSessionRoot(card, app, machine) {
  // Per-harness hook (required on every shipped leg); an unknown app (or a
  // leg whose official root is the default placement root) returns null.
  const harness = harnessOwn(app);
  if (harness && typeof harness.officialSessionRoot === "function")
    return harness.officialSessionRoot(card, machine);
  return null;
}

/// The ccOverrideDir-resolved live home of one family, absolutized the way
/// the keyed codex leg reads its files (a relative override joins the
/// machine home; the tilde forms ccOverrideDir already expanded).
async function officialLiveHome(machine, key, fallbackName) {
  const dir = await ccOverrideDir(machine, key, fallbackName);
  return (dir.startsWith("/") ? dir : (await machineHome(machine)) + "/" + dir).replace(/\/+$/, "");
}

/// The §7.5 presence-level login fact of an official card
/// (docs/official-cards-audit.md §6), read ON THE MACHINE — cross-machine
/// rides `machine`, like every other per-machine read. Presence only, never
/// validity: a file on disk is not a working login (tokens expire; macOS
/// keeps claude's credentials in the Keychain, out of probe reach; codex's
/// Keyring store mode DELETES auth.json by design), so a missing file is
/// the honest ceiling "unverified" — and no label here claims validity
/// (the rig pins the vocabulary). Labels: the resolved email or "auth
/// present" (present), "not on device" (the bound account is not on the
/// machine), "no login on device" (this machine carries no login for the
/// card — an empty default slot, or a bound account dir with no login in
/// it and a foreign default slot), "login unverified". The bound claude
/// arm maps the same shapes claudeAccountLeg decides from
/// (claudeAccountShape — one resolver, display decisions live here); the
/// codex arm reuses the leg's own materiality read (codexLiveLogin — the
/// requires_openai_auth predicate); grok's auth.json is read for presence.
/// `memo` (the readProviders refresh passes one) shares the
/// claude_accounts.json read across that machine's bound cards. null for
/// anything that is not an official card shape — callers render nothing.
export async function officialLoginFact(card, app, machine, memo = null) {
  // Per-harness presence fact; unknown app returns null (the prior behavior).
  const harness = harnessOwn(app);
  if (!harness) return null;
  return harness.officialLoginFact(card, machine, memo);
}

/// Validate the Connect-pool form (pure, for the rig): a null return means
/// the profile is writable as-is, a string is the sentence the dialog shows.
/// The pool id becomes the profile key AND the model namespace prefix, so it
/// is a slug. The admin key is always required — a loopback-endpoint profile
/// passes with admin level local, any other endpoint needs “any”. The launch
/// key is required only beyond loopback: magpie trusts loopback peers with
/// any token, so an empty launch key stores the gateway's published
/// placeholder (D2/D4; ADR 28).
export function validPoolProfile(p) {
  if (!p || typeof p !== "object") return "fill in the gateway's details";
  const id = String(p.id ?? "").trim();
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) return "the gateway id must be a short slug (lowercase letters, digits, dashes) — it prefixes every model id, e.g. office";
  const endpoint = String(p.endpoint ?? "").trim();
  if (!endpoint) return "the endpoint is required — copy it from the server's Gateway → Connect page";
  // The web page's sign-in link carries ?k=<web key> — pasting it would glue
  // the query onto every API URL and store the browser secret in the
  // profile. The endpoint is the gateway's own origin, never the link.
  if (endpoint.includes("?")) return "the endpoint is the gateway's own address (scheme, host, port) — not the web page's link: drop the ?k= part, that k is the browser sign-in secret";
  // The admin key is NEVER optional (magpie admin.go: the management API
  // refuses keyless and plain-key callers before the peer test) — but the
  // LEVEL splits by the class the binding feature already names: a
  // loopback-endpoint profile's reads ride loopback peers forever (it is
  // bound to its machine), and loopback peers pass with admin level local.
  if (isLocalGateway(p) && !String(p.adminKey ?? "").trim()) return "the admin key is required even from this machine — an admin gateway key made once via CLI (magpie gateway-key admin <key-name> local — the name you gave the key when minting it)";
  if (!isLocalGateway(p) && !String(p.adminKey ?? "").trim()) return "the admin key is required — an admin “any” gateway key, made once on the server (magpie gateway-key admin <key-name> any)";
  // Beyond loopback a launch key is load-bearing (remote peers need an
  // enabled gateway key); on a loopback-endpoint profile every launch rides
  // a loopback peer — magpie accepts any token — so the save site stores
  // the placeholder and this check steps aside.
  if (!isLocalGateway(p) && !String(p.launchKey ?? "").trim()) return "the launch key is required — a regular enabled gateway key (never reuse the admin key for launches)";
  return null;
}


/// Providers of one machine (null: this one), cc-switch's order, current first.
/// The official-card legs (the isolation determination,
/// docs/codex-grok-config-isolation.research.md). Official rows carry no
/// identity material (cc-switch seeds them with empty auth+config,
/// providers_seed.rs:71-72) — the identity is the family's own login. claude
/// has per-account persistent homes: a bound card launches with
/// CLAUDE_CONFIG_DIR at the account's own dir (cc-switch's managed model —
/// the CLI refreshes in place, no second refresher; claude_official.rs puts
/// the account dir in the terminal env on every platform), an unbound one
/// plain-starts on the current login. The codex/grok CLIs refresh their token
/// in place and the token ROTATES (F9/F10): a BOUND card that is not current
/// refuses — a launch would have to copy tokens and desync cc-switch's
/// store↔live rotation reconciliation (F7; reuse detection can revoke the
/// whole token family) — while unbound and current cards ride the live-home
/// leg. The binding shape is cc-switch's own (its sqlite json_extract paths,
/// providers.rs:69-72): meta.authBinding {source "managed_account",
/// authProvider, accountId} with accountId = the account key
/// "<accountUuid>:<organizationUuid>" (identity.rs:36-38) — the colon is the
/// shape, not corruption; one segment and path-safe still (":" joins the
/// class, "." / ".." as whole ids are rejected — layout.rs:97-120's assert
/// semantics). The launch resolves the key to the account's local_id dir on
/// the launch machine (claudeAccountLeg). A malformed accountId reads as not
/// bound (the plain leg launches whatever login is live — visible, and never
/// a path).
function applyOfficial(card, app, meta) {
  const b = meta && typeof meta === "object" ? meta.authBinding : null;
  const bound = !!(b && b.source === "managed_account" && typeof b.accountId === "string"
    && /^[\w.:-]+$/.test(b.accountId) && b.accountId !== "." && b.accountId !== "..");
  if (app !== "claude" && bound && !card.current) {
    card.launchable = false;
    card.reason = "not-current";
    card.official = "not-current";
    return;
  }
  card.launchable = true;
  card.reason = "";
  card.official = app === "claude" ? (bound ? "account-dir" : "plain") : "live-home";
  if (bound) card.accountId = b.accountId;
}

/// Throws when sqlite3 or the database is missing — callers show a hint row.
export async function readProviders(machine, app = "claude") {
  const harness = harnessFor(app);
  const rows = await query(machine,
    "SELECT name, category, settings_config, meta, is_current FROM providers"
    + " WHERE app_type IN (" + (harness.appTypes ?? [app]).map(t => "'" + t + "'").join(",") + ") ORDER BY is_current DESC, sort_index ASC, name ASC");
  const commonRows = await query(machine, "SELECT value FROM settings WHERE key='common_config_" + app + "'");
  const common = commonRows[0]?.value ? parse(commonRows[0].value, null) : null;
  const commonEmpty = !common || (typeof common === "object" && Object.keys(common).length === 0);
  const out = rows.map(row => {
    const settings = parse(row.settings_config ?? "{}", {});
    const meta = parse(row.meta ?? "{}", {});
    // cc-switch semantics: the common config applies only when this provider
    // opted in (meta.commonConfigEnabled), and it wins over the provider's own.
    const merged = meta.commonConfigEnabled && !commonEmpty ? harness.mergeCommon(settings, common) : settings;
    const card = { name: String(row.name), current: Number(row.is_current) === 1, settings: merged, ...harness.classify(merged, meta, row.category) };
    if (row.category === "official") (harness.applyOfficial ?? applyOfficial)(card, app, meta);
    return card;
  });
  // §7.5 login-state display (docs/official-cards-audit.md §6): official
  // rows carry the machine's presence-level login fact; panelRows'
  // cc-switch branch serves these rows verbatim, so one refresh enriches
  // once, with ONE claude_accounts.json read per machine shared across its
  // bound cards (the memo). The classification is the same one the borrow
  // gate uses. A failed fact probe degrades that row's fact only — this
  // never sinks a read the query already reported honestly (§7 graceful
  // degradation); the row stays byte-identical apart from the added
  // loginFact, and non-official rows gain nothing at all.
  const memo = {};
  for (const card of out) {
    if (crossSourceClass(card, app) !== "official") continue;
    try {
      const fact = await officialLoginFact(card, app, machine, memo);
      if (fact) card.loginFact = fact;
    } catch { /* display fact only — the row stays honest without it */ }
  }
  return out;
}

/// The launch argv for one provider on one machine: the harness strategy
/// builds it; extras (caller + the person's recorded per-machine ones) and
/// the rc mode resolve here, shared. src names the machine the CARDS were
/// read from (the panel's refresh source): when it differs from the launch
/// target and the person's per-target mcp switch is on, the source's MCP
/// set for this harness carries along (mcpContext). Dynamic env
/// conventions live in the rc mode (RC key): the profile is the general
/// mechanism, the mod hardcodes none.
/// info (required out-param): on return info.degraded is false, or the
/// reason the launch ran on the neutral preamble — "model" (the probe ran,
/// the pinned name missed) or "probe" (codex could not be probed at all);
/// and info.audit carries the launch's carry audit. Required since the
/// consent-gate round ((b) 的 audit 支): the audit is what a cross launch
/// discloses, so a caller that skips it is a programmer error, not a
/// silent gap (the agent-menu bypass was exactly that — B9).
const INFO_REQUIRED = Symbol("launchArgv info");
export async function launchArgv(provider, extra = [], machine = null, app = "claude", src, info = INFO_REQUIRED) {
  if (info === INFO_REQUIRED)
    throw new Error("launchArgv requires info — the carry audit rides it; pass an object ({} when you discard it)");
  if (await machinePlatform(machine) === "windows")
    throw new Error("this machine runs Windows — provider launches need the Windows recipes (not built yet). Plain agent rows still work.");
  const harness = harnessFor(app);
  return harness.launch(provider, machine, extraArgs(machine, extra), await rcMode(machine),
    await mcpContext(machine, src, app), src, info);
}
