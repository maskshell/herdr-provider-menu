// herdr-provider-menu — T12: move an agent session (and its workspace) to
// another machine. The session's transcript is dense with file-state
// references, so the workspace travels WITH it as one snapshot: the target
// is never a foreign tree. Semantics (DESIGN.md §T12):
//
//   - first move: full copy into an EMPTY dir, both ends stamped with a
//     lineage marker (.herdr-migrated: {id, manifest});
//   - return move: the marker on the target proves lineage → manifest
//     delta (copy changed/added, delete vanished);
//   - anything else (non-empty, no matching marker): refuse — identity
//     unknown, never graft onto a foreign tree.
//
// All file content moves as base64 through exec argv chunks (binary-safe,
// one code path; each argument stays under MAX_ARG_STRLEN). The marker is
// small JSON via writeTextFile. mtime never travels (the channel rewrites
// it); the stored manifest is the target's ground truth, not the clock.
// Machine paths reach shells as sh -c "$1"-style arguments — no quoting
// puzzles, spaces included.
import { exec, readTextFile } from "herdr";
import { readB64, writeB64, writeTextChunked, b64dFlag, slugOf, splitText, B64_CHUNK } from "./providers.js";
export { slugOf, splitText };

/// shared() key for the in-flight move (the panel's staging card): the
/// staged source session plus the chosen target, null-ish fields until set.
export const MOVE = "provider-menu.move";

/// The lineage marker's file name — load-bearing: the exclusion list below
/// must never match it, and both ends of a lineage carry it.
export const MARKER = ".herdr-migrated";

/// Regenerable build output: copied never (the agent reinstalls); listed in
/// the confirm dialog, so the person can see what stays behind.
export const EXCLUDE = ["node_modules", "target", "dist", "build", "out", ".next", ".nuxt",
  ".output", ".svelte-kit", ".venv", "venv", "__pycache__", ".cache", ".mypy_cache",
  ".pytest_cache", ".turbo", "coverage", ".DS_Store"];

function shellQuote(word) {
  return "'" + String(word).replace(/'/g, "'\\''") + "'";
}

/// A fresh lineage id for a first move (both ends get stamped with it).
export function newId() {
  return "hm-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

// ---------------------------------------------------------------------------
// Manifest + marker.

/// The workspace's file manifest on one machine: {files: {rel: {h, s, m}}}
/// (sha256, bytes, mode) plus count/bytes totals. Excludes regenerables and
/// the marker; symlinks are skipped (v1: none outside excluded dirs in
/// practice). The shell side is POSIX all the way: no find -printf (GNU
/// only), size from wc, mode from whichever stat speaks (GNU -c %a, BSD
/// -f %Lp — tried in that order, empty when neither, files then land 644).
/// sha256 of the given files under root on one machine, as {rel: hash}
/// (the hasher chain is tried per command, never per platform — see the
/// header comment). Paths ride as exec arguments, batched by bytes like
/// countDrift below: the kernel caps each argv string at 1MB and the whole
/// argv at 2MB, so neither a giant quoted script nor a huge word list can
/// work — and `--` keeps a leading-dash file name out of the hasher's
/// option parsing.
async function hashRels(machine, root, rels) {
  const out = {};
  for (let i = 0; i < rels.length;) {
    const batch = [root];
    let bytes = Buffer.byteLength(root) + 1;
    while (i < rels.length) {
      const b = Buffer.byteLength(rels[i]) + 1;
      if (batch.length > 1 && bytes + b > ARGV_BYTES) break;
      batch.push(rels[i]);
      bytes += b;
      i++;
    }
    const h = await exec("sh", ["-c",
      'cd "$1" && shift; if command -v sha256sum >/dev/null 2>&1; then sha256sum -- "$@";'
      + ' elif command -v gsha256sum >/dev/null 2>&1; then gsha256sum -- "$@";'
      + ' elif command -v shasum >/dev/null 2>&1; then shasum -a 256 -- "$@";'
      + ' else echo "no sha256 hasher found" >&2; exit 127; fi',
      "sh", ...batch], { on: machine });
    if (h.code !== 0) throw new Error("could not hash the workspace (" + (h.stderr || "exit " + h.code) + ")");
    for (const line of h.stdout.split("\n")) {
      const m = line.match(/^([0-9a-f]{64})\s+(?:\.\/)?(.+)$/);
      if (m) out[m[2]] = m[1];
    }
  }
  return out;
}

export async function buildManifest(machine, root) {
  const names = [MARKER].concat(EXCLUDE).map(n => "-name " + shellQuote(n)).join(" -o ");
  const list = 'for f do printf "%s\\t%s\\t%s\\n" "${f#./}" "$(wc -c < "$f")"'
    + ' "$(stat -c %a "$f" 2>/dev/null || stat -f %Lp "$f" 2>/dev/null)"; done';
  const r = await exec("sh", ["-c",
    'cd "$1" && find . \\( ' + names + ' \\) -prune -o -type f'
    + ' -exec sh -c ' + shellQuote(list) + ' sh {} + | sort',
    "sh", root], { on: machine });
  if (r.code !== 0) throw new Error("could not list the workspace (" + (r.stderr || "exit " + r.code) + ")");
  const files = {};
  let bytes = 0;
  for (const line of r.stdout.split("\n")) {
    if (!line) continue;
    const [rel, size, mode] = line.split("\t");
    if (!rel || size === undefined) continue;
    files[rel] = { s: Number(size) || 0, m: mode ?? "" };
    bytes += Number(size) || 0;
  }
  const rels = Object.keys(files);
  const hashes = await hashRels(machine, root, rels);
  for (const rel of rels) files[rel].h = hashes[rel];
  return { files, count: rels.length, bytes };
}

/// Determinism the model should not own: after a transfer, re-hash the
/// copied files ON THE TARGET and compare with the source manifest — the
/// resumed agent then finds an integrity that was checked by the tool, not
/// one it has to establish itself against the marker.
export async function verifyCopied(machine, root, manifest, plan) {
  const got = await hashRels(machine, root, plan.copy);
  let bad = 0;
  for (const rel of plan.copy)
    if (got[rel] !== manifest.files[rel]?.h) bad++;
  if (bad) throw new Error(bad + " of " + plan.copy.length + " copied files fail their sha256 on the target");
}

/// The manifest shape stored in a marker: rel → hash only.
export function markerManifest(manifest) {
  const out = {};
  for (const [rel, meta] of Object.entries(manifest.files)) out[rel] = meta.h;
  return out;
}

/// Read the lineage marker in a dir on one machine (null when absent/bad).
/// dir is absolute on that machine.
export async function readMarker(machine, dir) {
  let text = null;
  try { text = await readTextFile(dir + "/" + MARKER, { on: machine }); } catch { return null; }
  try {
    const m = JSON.parse(text ?? "");
    return m && typeof m === "object" && typeof m.id === "string" ? m : null;
  } catch { return null; }
}

/// Stamp the marker (create or update). Text rides chunked printf appends —
/// writeTextFile is local-only (no {on} in the API) and a big lineage's
/// manifest outgrows one argv anyway.
export async function writeMarker(machine, dir, marker) {
  await writeTextChunked(machine, dir + "/" + MARKER, JSON.stringify(marker));
}

/// The three-branch gate for one candidate target dir on one machine:
/// {ok: true, kind: "fresh" | "resume", marker?} or {ok: false, reason}.
/// expectId: the lineage id when this continues an established lineage
/// (null on a first move — only an empty dir is acceptable then).
export async function targetGate(machine, dir, expectId) {
  const probe = await exec("sh", ["-c",
    '[ -d "$1" ] || { echo nofile; exit 0; };'
    + ' [ -w "$1" ] || { echo nowrite; exit 0; };'
    + ' [ -z "$(ls -A "$1")" ] && { echo empty; exit 0; };'
    + ' echo full',
    "sh", dir], { on: machine });
  const state = probe.stdout.trim();
  if (state === "nofile") return { ok: false, reason: "no such directory" };
  if (state === "nowrite") return { ok: false, reason: "not writable" };
  if (state === "empty") return { ok: true, kind: "fresh" };
  if (probe.code !== 0) return { ok: false, reason: "could not inspect (" + (probe.stderr || "exit " + probe.code) + ")" };
  const marker = await readMarker(machine, dir);
  if (!marker) return { ok: false, reason: "not empty and no copy marker" };
  if (expectId && marker.id !== expectId)
    return { ok: false, reason: "holds a different workspace's marker" };
  if (!expectId)
    return { ok: false, reason: "not empty — a first copy needs an empty directory" };
  return { ok: true, kind: "resume", marker };
}

/// What a transfer must do: copy (changed + added), delete (vanished, gated
/// by the target's stored manifest), keep (identical).
export function transferPlan(srcManifest, targetMarker) {
  const copy = [], del = [];
  let keep = 0;
  const old = targetMarker?.manifest ?? {};
  for (const [rel, meta] of Object.entries(srcManifest.files))
    if (old[rel] === meta.h) keep++; else copy.push(rel);
  for (const rel of Object.keys(old)) if (!(rel in srcManifest.files)) del.push(rel);
  return { copy, del, keep };
}

// ---------------------------------------------------------------------------
// Transfer. Every payload rides base64 argv chunks; decode-appends stay
// aligned because chunk sizes are multiples of 4.

/// Round trips cost far more than bytes on this channel — each file pays a
/// read exec plus write execs — so a plan past either threshold travels as
/// ONE tarball: tar on the source (argv-safe batches, appended), raw dd
/// chunk reads, the same base64 argv chunks, untar on the target (tar
/// carries the modes). Small deltas stay per-file: two changed files beat
/// tar+untar setup. Either way onProgress(done, total) ticks.
const PACK_FILES = 16;
const PACK_BYTES = 512 * 1024;
const RAW = 96 * 1024;

/// Whether a plan wants the packed path (a policy seam, exported for tests).
export function planWantsPack(manifest, plan) {
  let bytes = 0;
  for (const rel of plan.copy) bytes += manifest.files[rel]?.s ?? 0;
  return plan.copy.length > PACK_FILES || bytes > PACK_BYTES;
}

const TMPD = {};
async function tmpdir(machine) {
  if (!(machine in TMPD))
    TMPD[machine] = (await exec("sh", ["-c", 'printf %s "${TMPDIR:-/tmp}"'], { on: machine })).stdout.trim() || "/tmp";
  return TMPD[machine];
}

/// The pack artifact's path on one machine: deterministic, keyed by the
/// source root's slug — stable across runs and recoverable from the staged
/// state alone (no in-memory id), which is what makes a canceled run's
/// leftovers findable.
export async function packPath(machine, key) {
  return (await tmpdir(machine)) + "/.herdr-pack-" + key;
}

/// Remove pack artifacts on BOTH ends (best effort, never throws). Called
/// at the re-entry points after a possible strand — the armed click that
/// opens the dialog and the start of go() — and by runPacked's own finally
/// while the run is still alive. Both names are swept on both machines:
/// which end a machine played is not recoverable after the fact.
export async function cleanupPacks(srcMachine, dstMachine, key) {
  for (const m of [srcMachine, dstMachine])
    try {
      const dir = await tmpdir(m);
      await exec("sh", ["-c", 'rm -f "$1" "$2"', "sh", dir + "/.herdr-pack-" + key, dir + "/.herdr-pack-" + key + ".in"], { on: m });
    } catch { /* best effort */ }
}

async function packFrom(machine, tmp, root, rels) {
  const batch = 500;
  for (let i = 0; i < rels.length; i += batch) {
    // $@ spans every positional arg, $1/$2 included — lift them out first
    // or tar packs the pack file and the root by full path (measured: it
    // did; the same trap as excludedPresent's loop).
    // COPYFILE_DISABLE: a macOS source's bsdtar smuggles extended
    // attributes into the tarball as AppleDouble ._* members, which GNU
    // tar on the target materializes as real files the manifest never
    // knew (they then pollute the next drift count). GNU tar ignores the
    // variable — tool-try, not platform-naming.
    const r = await exec("sh", ["-c",
      'umask 077; p1=$1; p2=$2; shift 2; COPYFILE_DISABLE=1 tar ' + (i === 0 ? "c" : "r") + 'f "$p1" -C "$p2" "$@" && echo ok',
      "sh", tmp, root, ...rels.slice(i, i + batch)], { on: machine });
    if (r.code !== 0 || r.stdout.trim() !== "ok")
      throw new Error("could not pack the workspace (" + (r.stderr || "exit " + r.code) + ")");
  }
}

/// Remove AppleDouble droppings a macOS source's tar may have left:
/// ._X goes only when X is in this manifest and ._X itself is not — a
/// source file genuinely named ._X (SMB/exFAT carry-overs) is real data
/// and stays. Best effort, never throws.
async function sweepAppleDouble(machine, root, manifest) {
  try {
    // The prefix strip is a parameter expansion with the root QUOTED inside
    // the pattern ("${f#"$1"/}"), not a sed expression built from the path:
    // a root containing | or other metacharacters used to break the sed
    // script, and the failure vanished into this function's best-effort
    // catch, leaving droppings that polluted the next drift count.
    const list = await exec("sh", ["-c",
      'find "$1" -name "._*" -type f | while IFS= read -r f; do printf "%s\\n" "${f#"$1"/}"; done',
      "sh", root], { on: machine });
    // The prefix lives on the BASENAME (droppings nest: d/._f0), and the
    // pair key keeps its directory: d/._f0 pairs with d/f0.
    const bad = list.stdout.split("\n").filter(rel => {
      const cut = rel.lastIndexOf("/") + 1;
      const base = rel.slice(cut);
      return base.startsWith("._") && base.length > 2
        && manifest.files[rel.slice(0, cut) + base.slice(2)] !== undefined
        && manifest.files[rel] === undefined;
    });
    for (let i = 0; i < bad.length; i += 500)
      await exec("sh", ["-c", 'cd "$1" && shift && rm -f -- "$@"', "sh", root, ...bad.slice(i, i + 500)], { on: machine });
  } catch { /* best effort */ }
}

async function runPacked(srcMachine, srcRoot, dstMachine, dstRoot, plan, onProgress, manifest) {
  // Deterministic per workspace (the source root's slug), not mktemp-random:
  // a canceled run strands its whole task — nothing of ours executes after —
  // so the cleanup at the re-entry points must be able to find the file by
  // construction, on both machines. tar 'c' on the first batch recreates it,
  // so reuse across runs is safe. The destination end carries an ".in"
  // suffix: the same machine can host both ends of a copy (the local→local
  // test rig), and one shared path would have chunk 0's truncating write
  // destroy the tar chunks 1+ still have to read (measured).
  const key = slugOf(srcRoot);
  const srcTmp = await packPath(srcMachine, key);
  const dstTmp = await packPath(dstMachine, key + ".in");
  if (!srcTmp || !dstTmp) throw new Error("could not create a pack file");
  try {
    await packFrom(srcMachine, srcTmp, srcRoot, plan.copy);
    const size = Number((await exec("sh", ["-c", 'wc -c < "$1"', "sh", srcTmp], { on: srcMachine })).stdout.trim()) || 0;
    const total = Math.max(1, Math.ceil(size / RAW));
    const dflag = await b64dFlag(dstMachine);
    for (let i = 0; i < total; i++) {
      const r = await exec("sh", ["-c",
        'dd if="$1" bs=' + RAW + ' skip="$2" count=1 2>/dev/null | base64',
        "sh", srcTmp, String(i)], { on: srcMachine });
      if (r.code !== 0 || !r.stdout) throw new Error("pack read failed at chunk " + (i + 1));
      // Not writeB64: it truncates on its first slice (one file per call);
      // here only the very first append of the very first chunk may create.
      const b64 = r.stdout.replace(/\s+/g, "");
      for (let j = 0; j === 0 || j < b64.length; j += B64_CHUNK) {
        const w = await exec("sh", ["-c",
          'umask 077; printf %s "$2" | base64 ' + dflag + ((i === 0 && j === 0) ? " > " : " >> ") + '"$1"',
          "sh", dstTmp, b64.slice(j, j + B64_CHUNK)], { on: dstMachine });
        if (w.code !== 0) throw new Error("pack write failed at chunk " + (i + 1));
      }
      if (onProgress) onProgress(i + 1, total);
    }
    const x = await exec("sh", ["-c", 'tar xf "$1" -C "$2" && echo ok', "sh", dstTmp, dstRoot], { on: dstMachine });
    if (x.code !== 0 || x.stdout.trim() !== "ok")
      throw new Error("could not unpack on the target (" + (x.stderr || "exit " + x.code) + ")");
    await sweepAppleDouble(dstMachine, dstRoot, manifest);
    return plan.copy.length;
  } finally {
    for (const [m, p] of [[srcMachine, srcTmp], [dstMachine, dstTmp]])
      if (p) try { await exec("sh", ["-c", 'rm -f "$1"', "sh", p], { on: m }); } catch { /* best effort */ }
  }
}

/// Run one plan between machines (either may be null = this machine; paths
/// absolute on their side). onProgress(done, total) lets the panel show
/// movement. Returns the number of files copied.
export async function runTransfer(srcMachine, srcRoot, manifest, dstMachine, dstRoot, plan, onProgress) {
  let done = 0;
  if (plan.copy.length && planWantsPack(manifest, plan)) {
    done = await runPacked(srcMachine, srcRoot, dstMachine, dstRoot, plan, onProgress, manifest);
  } else {
    for (const rel of plan.copy) {
      const b64 = await readB64(srcMachine, srcRoot + "/" + rel);
      if (b64 === null) throw new Error("read failed: " + rel);
      await writeB64(dstMachine, dstRoot + "/" + rel, b64, manifest.files[rel]?.m);
      done++;
      if (onProgress) onProgress(done, plan.copy.length);
    }
  }
  if (plan.del.length)
    // Deletion paths ride as exec arguments, batched by bytes like
    // countDrift: the whole argv caps at 2MB, and an extreme increment
    // (~20k paths) used to be able to hit that ceiling and fail the
    // transfer outright.
    for (let i = 0; i < plan.del.length;) {
      const batch = [dstRoot];
      let bytes = Buffer.byteLength(dstRoot) + 1;
      while (i < plan.del.length) {
        const b = Buffer.byteLength(plan.del[i]) + 1;
        if (batch.length > 1 && bytes + b > ARGV_BYTES) break;
        batch.push(plan.del[i]);
        bytes += b;
        i++;
      }
      await exec("sh", ["-c", 'cd "$1" && shift && rm -f -- "$@"', "sh", ...batch], { on: dstMachine });
    }
  return done;
}

/// The target machine's platform word for the resume prompt ("linux",
/// "macOS", or the raw uname when unexpected; "" when unprobed). Cached
/// per machine.
const PLAT = {};
export async function targetPlatform(machine) {
  const key = machine ?? "";
  if (key in PLAT) return PLAT[key];
  let word = "";
  try {
    const r = await exec("sh", ["-c", "uname -s 2>/dev/null"], { on: machine === "" ? null : machine });
    const u = r.stdout.trim();
    word = u === "Linux" ? "linux" : u === "Darwin" ? "macOS" : u;
  } catch { word = ""; }
  PLAT[key] = word;
  return word;
}

/// Which excluded regenerables actually exist at the workspace root on the
/// source machine — they stay behind, so the resumed agent should
/// reinstall them. Empty when none, null when the probe failed.
export async function excludedPresent(machine, root) {
  try {
    const r = await exec("sh", ["-c",
      'cd "$1" 2>/dev/null || exit 1; shift;'
      + ' for d do [ -d "$d" ] && printf "%s\\n" "$d"; done; exit 0',
      "sh", root, ...EXCLUDE], { on: machine === "" ? null : machine });
    if (r.code !== 0) return null;
    return r.stdout.split("\n").filter(Boolean);
  } catch { return null; }
}

/// The default first message for the resumed session: convertible context
/// only — the new absolute root (the transcript is dense with old-machine
/// paths), the platform (the command surface changes), the regenerables
/// that stayed behind. Never the herdr machine name: it is renameable and
/// the target agent cannot resolve it to anything.
export function defaultPrompt(dir, platform, excluded) {
  let s = "continue — now at " + dir;
  if (platform) s += " on " + platform;
  if (excluded && excluded.length)
    s += "; " + excluded.join(", ") + " stayed behind — reinstall them there";
  // Name the marker so the resumed agent treats it as expected furniture,
  // not an unknown dotfile to clean: it is load-bearing for later copies.
  s += "; " + MARKER + " is this copy's manifest — keep it, later copies delta by it";
  return s;
}

/// The branch name (or short sha when detached) of a workspace on one
/// machine — shell-only, no git binary needed; "" when there is no .git.
/// Deliberately uncached: branches switch between copies, and a stale
/// name in the drift sentence would be worse than the exec it saves.
export async function readGitBranch(machine, root) {
  // A display probe (the dialog's drift sentence): any failure degrades to
  // "unknown branch" — never throws. exec also rejects an {on: ""} machine
  // name, so "" (this machine) is normalized to null before anything runs.
  try {
    const r = await exec("sh", ["-c",
      'h=$(sed -n "s|^ref: refs/heads/||p" "$1/.git/HEAD" 2>/dev/null);'
      + ' [ -n "$h" ] || h=$(cut -c1-7 "$1/.git/HEAD" 2>/dev/null); printf %s "$h"',
      "sh", root], { on: machine === "" ? null : machine });
    return r.code === 0 ? r.stdout.trim() : "";
  } catch { return ""; }
}

/// Paths per exec are bounded by bytes, not by count: the kernel caps the
/// whole argv (its strings and pointers) at 2MB, and 40k paths in one exec
/// fail outright.
const ARGV_BYTES = 256 * 1024;

/// How far the target drifted from the last copy's baseline: files whose
/// hash no longer matches the marker plus files the marker remembers that
/// are gone. Feeds the confirm dialog's honest sentence — the copy then
/// overwrites them (the parking-spot rule, now said out loud with a count).
/// Null when the count cannot be made, and the dialog says that instead:
/// a failure that reads as 0 tells the person nothing will be overwritten.
export async function countDrift(machine, root, marker) {
  // Same deal as readGitBranch: a number for the drift sentence — here null
  // when it cannot be told — never throws.
  try {
    const on = machine === "" ? null : machine;
    const rels = Object.keys(marker?.manifest ?? {});
    if (!rels.length) return 0;
    const gone = new Set();
    for (let i = 0; i < rels.length;) {
      const batch = [root];
      let bytes = Buffer.byteLength(root) + 1;
      while (i < rels.length) {
        const b = Buffer.byteLength(rels[i]) + 1;
        if (batch.length > 1 && bytes + b > ARGV_BYTES) break;
        batch.push(rels[i]);
        bytes += b;
        i++;
      }
      const r = await exec("sh", ["-c",
        'cd "$1" 2>/dev/null || exit 0; shift;'
        + ' for f do [ -e "$f" ] || printf "%s\\n" "$f"; done; exit 0',
        "sh", ...batch], { on });
      if (r.code !== 0) return null;
      for (const rel of r.stdout.split("\n").filter(Boolean)) gone.add(rel);
    }
    const here = rels.filter(rel => !gone.has(rel));
    const hashes = here.length ? await hashRels(on, root, here) : {};
    let drift = gone.size;
    for (const rel of here) if (hashes[rel] !== marker.manifest[rel]) drift++;
    return drift;
  } catch { return null; }
}
