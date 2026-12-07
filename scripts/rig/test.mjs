// T12 rig — two fake machines (homes A and B), real shells underneath.
// Self-syncing: it copies the LIVE mod sources in before testing, so it can
// never drift from them, and asserts the agent-menu twin of providers.js is
// byte-identical (AC7). Run from anywhere: node scripts/rig/test.mjs
// (no install needed — the herdr shim is vendored under node_modules/).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert";
import { exec, HOMES } from "herdr";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
process.env.PATH = ROOT + "/bin:" + process.env.PATH; // the codex stub

// --- self-sync: test the live mod sources, never stale copies -----------
{
  const MOD = ROOT + "/../../provider-menu/mods/provider-menu";
  const TWIN = ROOT + "/../../agent-menu/mods/agent-menu";
  fs.copyFileSync(MOD + "/providers.js", ROOT + "/providers.js");
  fs.copyFileSync(MOD + "/migrate.js", ROOT + "/migrate.js");
  fs.copyFileSync(TWIN + "/providers.js", ROOT + "/providers.twin.js");
  const twinDiff = fs.readFileSync(ROOT + "/providers.js").equals(fs.readFileSync(ROOT + "/providers.twin.js"));
  fs.rmSync(ROOT + "/providers.twin.js");
  if (!twinDiff) { console.error("FAIL: agent-menu providers.js is not byte-identical to provider-menu's"); process.exit(1); }
}

// The mod sources exist only after the sync above, so their imports are
// dynamic (static imports would resolve before the copies land).
const {
  slugOf, newId, MARKER, findClaudeSession, findCodexSession,
  buildManifest, markerManifest, readMarker, writeMarker, targetGate,
  transferPlan, runTransfer, placeClaudeSession, placeCodexSession,
  recodeCodexMeta, resumeArgs, targetPlatform, excludedPresent, defaultPrompt,
  planWantsPack, verifyCopied, readGitBranch, countDrift, packPath, cleanupPacks, splitText,
} = await import("./migrate.js");

let n = 0;
const ok = (name) => console.log("ok " + ++n + " - " + name);
const A = HOMES.A, B = HOMES.B, L = HOMES[""];
ok("twin: providers.js byte-identical across both packages");

// --- fork pins (sheet-compat T1): the tab-bar forks against their factory bases.
// The factory bases live in the sibling herdr-app checkout; when it is absent the
// pins degrade to a printed note — never a silent green (gate discipline).
{
  const UP = ROOT + "/../../../herdr-app/defaults/mods";
  const forkLine = (file) => String(fs.readFileSync(file)).split("\n").find(l => l.includes('button("tab-new"'));
  const myTabs = ROOT + "/../../agent-menu/mods/my-tabs/main.js";
  const pmt = ROOT + "/../../agent-menu/mods/provider-menu-tabs/main.js";
  const modJson = JSON.parse(fs.readFileSync(ROOT + "/../../agent-menu/mods/provider-menu-tabs/mod.json"));
  assert.deepEqual(modJson, { place: "none", title: "Sheet tabs" }, "provider-menu-tabs mod.json matches the factory's");
  if (fs.existsSync(UP + "/sheet-tabs/main.js")) {
    const a = String(fs.readFileSync(UP + "/sheet-tabs/main.js")).split("\n").find(l => l.includes('button("tab-new"'));
    const b = forkLine(pmt);
    const diff = String(fs.readFileSync(UP + "/sheet-tabs/main.js")).split("\n")
      .filter((l, i) => l !== String(fs.readFileSync(pmt)).split("\n")[i]).length;
    assert.equal(diff, 1, `provider-menu-tabs vs factory sheet-tabs: exactly one differing line (got ${diff})`);
    assert(a.includes('"new-menu"') && b.includes('"agent-menu"'), "the differing line is the tab-new overlay target");
    const strip = l => l.replace(/new-menu|agent-menu/, "MENU").trim();
    assert.equal(strip(a), strip(b), "the differing line differs only in the overlay target (rest of line equal)");
    ok("fork pin: provider-menu-tabs is the factory sheet-tabs with only the overlay target swapped");
  } else {
    console.log("# skip: sibling herdr-app checkout not found — provider-menu-tabs diff pin not runnable here");
  }
  const base = fs.existsSync(UP + "/tabs/main.js")
    ? String(fs.readFileSync(UP + "/tabs/main.js")).split("\n").find(l => l.includes('button("tab-new"'))
    : null;
  const mine = forkLine(myTabs);
  assert(mine.includes('"agent-menu"'), "my-tabs tab-new opens agent-menu");
  if (base) {
    const strip = l => l.replace(/new-menu|agent-menu/, "MENU").trim();
    assert.equal(strip(base), strip(mine), "my-tabs tab-new line differs from the factory's only in the overlay target");
    ok("fork pin: frozen my-tabs differs from factory tabs only in the overlay target (anchor-wise)");
  } else {
    console.log("# skip: sibling herdr-app checkout not found — my-tabs anchor pin partially checked");
  }
}

fs.rmSync(`${ROOT}/homeA`, { recursive: true, force: true });
fs.rmSync(`${ROOT}/homeB`, { recursive: true, force: true });
fs.rmSync(`${ROOT}/homeLocal`, { recursive: true, force: true });

// --- pure functions -------------------------------------------------------
assert.equal(slugOf("/home/a/proj"), "-home-a-proj");
assert.equal(slugOf("/home/a/proj/"), "-home-a-proj");
ok("slugOf");
assert.match(newId(), /^hm-/);
ok("newId shape");
assert.deepEqual(resumeArgs("claude", "U", ""), ["--resume", "U", "continue"]);
assert.deepEqual(resumeArgs("codex", "U", "hi there"), ["resume", "U", "hi there"]);
ok("resumeArgs shapes");

// --- session discovery ----------------------------------------------------
const WS = `${ROOT}/wsA`; // source workspace, absolute, machine A via HOME trick
// findClaudeSession uses $HOME on the machine — point A's home fixtures there.
fs.mkdirSync(A + "/.claude/projects/" + slugOf(WS) + "", { recursive: true });
fs.writeFileSync(A + "/.claude/projects/" + slugOf(WS) + "/old.jsonl", '{"old":1}\n');
fs.writeFileSync(A + "/.claude/projects/" + slugOf(WS) + "/live.jsonl", '{"live":1}\n');
fs.utimesSync(A + "/.claude/projects/" + slugOf(WS) + "/old.jsonl", new Date(0), new Date(0));
{
  const s = await findClaudeSession("A", WS);
  assert.equal(s.uuid, "live");
  assert.equal(s.side, false);
  assert.ok(s.dir.includes(".claude/projects/" + slugOf(WS) + ""));
  ok("findClaudeSession newest jsonl");
}
fs.mkdirSync(A + "/.claude/projects/" + slugOf(WS) + "/live", { recursive: true });
fs.writeFileSync(A + "/.claude/projects/" + slugOf(WS) + "/live/ckpt.json", "{}");
{
  const s = await findClaudeSession("A", WS);
  assert.equal(s.side, true);
  ok("findClaudeSession side dir detected");
}

fs.mkdirSync(A + "/.codex/sessions/2026/11/24", { recursive: true });
const codexMeta = JSON.stringify({ timestamp: "t", type: "session_meta", payload: { session_id: "cx1", cwd: WS, runtime_workspace_roots: [WS] } });
fs.writeFileSync(A + "/.codex/sessions/2026/11/24/rollout-a.jsonl", codexMeta + "\n{}\n");
fs.writeFileSync(A + "/.codex/sessions/2026/11/24/rollout-b.jsonl", JSON.stringify({ payload: { cwd: "/elsewhere" } }) + "\n");
fs.utimesSync(A + "/.codex/sessions/2026/11/24/rollout-b.jsonl", new Date(), new Date());
{
  const s = await findCodexSession("A", WS);
  assert.equal(s.rel, "./2026/11/24/rollout-a.jsonl");
  ok("findCodexSession matches cwd, skips others");
}

// --- manifest -------------------------------------------------------------
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS + "/src/deep", { recursive: true });
fs.writeFileSync(WS + "/src/a.txt", "alpha\n");
fs.writeFileSync(WS + "/src/deep/b.bin", Buffer.from([0, 1, 2, 255, 254, 10, 13]));
fs.writeFileSync(WS + "/run.sh", "#!/bin/sh\n", { mode: 0o755 });
fs.writeFileSync(WS + "/" + MARKER, '{"id":"stale"}');
fs.mkdirSync(WS + "/node_modules/pkg", { recursive: true });
fs.writeFileSync(WS + "/node_modules/pkg/junk.js", "junk");
{
  const m = await buildManifest("A", WS);
  assert.equal(m.count, 3);
  assert.ok(m.files["src/a.txt"].h.length === 64);
  assert.equal(m.files["run.sh"].m, "755");
  assert.ok(!("node_modules/pkg/junk.js" in m.files));
  assert.ok(!(MARKER in m.files));
  ok("buildManifest hashes, modes, exclusions, marker out");
}
const manifest = await buildManifest("A", WS);

// --- gate -----------------------------------------------------------------
fs.mkdirSync(`${ROOT}/emptyB`, { recursive: true });
{
  const g = await targetGate("B", `${ROOT}/emptyB`, null);
  assert.deepEqual([g.ok, g.kind], [true, "fresh"]);
  ok("gate: empty dir = fresh");
}
{
  const g = await targetGate("B", `${ROOT}/does-not-exist`, null);
  assert.equal(g.ok, false);
  ok("gate: missing dir refused");
}
fs.mkdirSync(`${ROOT}/fullB`, { recursive: true });
fs.writeFileSync(`${ROOT}/fullB/someone-elses.txt`, "x");
{
  const g = await targetGate("B", `${ROOT}/fullB`, null);
  assert.equal(g.ok, false);
  assert.match(g.reason, /no copy marker/);
  ok("gate: non-empty no marker refused");
}
{
  const g = await targetGate("B", `${ROOT}/fullB`, "hm-lineage");
  assert.equal(g.ok, false);
  assert.match(g.reason, /no copy marker/);
  ok("gate: marker expected but absent refused");
}

// --- marker + plan + transfer end-to-end (A -> B) -------------------------
const id = newId();
await writeMarker("A", WS, { v: 1, id, manifest: markerManifest(manifest) });
{
  const m = await readMarker("A", WS);
  assert.equal(m.id, id);
  assert.equal(m.manifest["src/a.txt"], manifest.files["src/a.txt"].h);
  ok("marker roundtrip on source");
}
{
  const g = await targetGate("A", WS, id);
  assert.deepEqual([g.ok, g.kind], [true, "resume"]);
  ok("gate: matching marker = resume");
}
{
  const g = await targetGate("A", WS, "hm-other");
  assert.equal(g.ok, false);
  assert.match(g.reason, /different workspace/);
  ok("gate: mismatched id refused");
}
const DST = `${ROOT}/wsB`;
fs.mkdirSync(DST, { recursive: true });
const plan = transferPlan(manifest, null);
assert.equal(plan.copy.length, 3);
ok("plan: first copy copies all");
let progress = 0;
const copied = await runTransfer("A", WS, manifest, "B", DST, plan, (d, t) => { progress = d; });
assert.equal(copied, 3);
assert.equal(progress, 3);
{
  const after = await buildManifest("B", DST);
  for (const rel of ["src/a.txt", "src/deep/b.bin", "run.sh"]) {
    assert.equal(after.files[rel].h, manifest.files[rel].h, rel + " hash");
  }
  assert.equal(after.files["run.sh"].m, "755");
  ok("transfer: content + mode byte-identical");
}

// --- delta: change one file, add one, delete one ---------------------------
fs.writeFileSync(WS + "/src/a.txt", "alpha2\n");
fs.writeFileSync(WS + "/src/new.txt", "new");
fs.rmSync(WS + "/run.sh");
const manifest2 = await buildManifest("A", WS);
const plan2 = transferPlan(manifest2, { manifest: markerManifest(manifest) });
assert.deepEqual(plan2.copy.sort(), ["src/a.txt", "src/new.txt"]);
assert.deepEqual(plan2.del, ["run.sh"]);
assert.equal(plan2.keep, 1);
ok("plan: delta = changed+added, delete vanished, keep same");
await runTransfer("A", WS, manifest2, "B", DST, plan2);
await writeMarker("B", DST, { v: 1, id, manifest: markerManifest(manifest2) });
{
  const after = await buildManifest("B", DST);
  assert.equal(after.files["src/a.txt"].h, manifest2.files["src/a.txt"].h);
  assert.ok(!("run.sh" in after.files));
  assert.ok("src/new.txt" in after.files);
  ok("delta transfer applied (delete included)");
}

// --- big file chunking (>1 chunk) -----------------------------------------
fs.rmSync(WS + "/big.bin", { force: true });
await exec("sh", ["-c", 'head -c 300000 /dev/urandom > "$1"', "sh", WS + "/big.bin"], { on: "A" });
{
  const m3 = await buildManifest("A", WS);
  const p3 = transferPlan(m3, { manifest: markerManifest(manifest2) });
  await runTransfer("A", WS, m3, "B", DST, p3);
  const h = await exec("sh", ["-c", 'sha256sum "$1" "$2"', "sh", WS + "/big.bin", DST + "/big.bin"], { on: "A" });
  const [h1, h2] = h.stdout.split("\n").map(l => l.split(" ")[0]);
  assert.equal(h1, h2);
  ok("300KB file survives multi-chunk transfer");
}

// --- session placement ------------------------------------------------------
{
  await placeClaudeSession("A", await findClaudeSession("A", WS), "B", DST);
  const f = B + "/.claude/projects/" + slugOf(DST) + "/live.jsonl";
  assert.equal(fs.readFileSync(f, "utf8"), '{"live":1}\n');
  assert.equal(fs.readFileSync(B + "/.claude/projects/" + slugOf(DST) + "/live/ckpt.json", "utf8"), "{}");
  ok("claude session + side dir placed under target slug");
}
{
  const id = await placeCodexSession("A", await findCodexSession("A", WS), "B", DST);
  const text = fs.readFileSync(B + "/.codex/sessions/2026/11/24/rollout-a.jsonl", "utf8");
  const head = JSON.parse(text.split("\n")[0]);
  assert.equal(head.payload.cwd, DST);
  assert.deepEqual(head.payload.runtime_workspace_roots, [DST]);
  assert.equal(head.payload.session_id, "cx1");
  assert.ok(text.endsWith("\n{}\n"));
  assert.equal(id, "cx1");
  assert.deepEqual(resumeArgs("codex", id, "continue"), ["resume", "cx1", "continue"]);
  ok("codex rollout recoded (cwd/roots), rest intact; session id threaded to resume argv");
}
{
  const rec = recodeCodexMeta('{"payload":{"cwd":"/a","keep":1}}\nline2\n', "/b");
  const j = JSON.parse(rec.split("\n")[0]);
  assert.equal(j.payload.cwd, "/b");
  assert.equal(j.payload.keep, 1);
  assert.ok(rec.endsWith("\nline2\n"));
  ok("recodeCodexMeta unit");
}
{
  // A rollout whose session_meta carries no session_id: the file is still
  // placed, and the missing id is named honestly — never a broken
  // ["resume", undefined, prompt] argv again.
  fs.mkdirSync(A + "/.codex/sessions/2026/11/24", { recursive: true });
  fs.writeFileSync(A + "/.codex/sessions/2026/11/24/rollout-noid.jsonl",
    JSON.stringify({ payload: { cwd: WS } }) + "\n{}\n");
  let threw = null;
  try { await placeCodexSession("A", { rel: "./2026/11/24/rollout-noid.jsonl" }, "B", DST); }
  catch (e) { threw = e; }
  assert.ok(threw && /no session id/.test(threw.message), "expected the honest no-id throw");
  assert.ok(fs.existsSync(B + "/.codex/sessions/2026/11/24/rollout-noid.jsonl"), "the session file is still placed");
  ok("placeCodexSession: a rollout without a session id is placed and named honestly");
}

console.log("\n" + n + " assertions groups passed");

// --- prompt context (Pass 54 addendum 4) ---------------------------------
const MK = "; .herdr-migrated is this copy's manifest — keep it, later copies delta by it";
assert.equal(defaultPrompt("/home/b/proj", "linux", ["node_modules"]),
  "continue — now at /home/b/proj on linux; node_modules stayed behind — reinstall them there" + MK);
assert.equal(defaultPrompt("/x", "", null), "continue — now at /x" + MK);
ok("defaultPrompt shapes");
fs.mkdirSync(WS + "/node_modules/pkg", { recursive: true });
fs.mkdirSync(WS + "/.venv", { recursive: true });
const ep = await excludedPresent(null, WS);
assert.ok(Array.isArray(ep) && ep.includes("node_modules") && ep.includes(".venv") && ep.length === 2, "found both, nothing else: " + JSON.stringify(ep));
ok("excludedPresent finds what stayed behind");
assert.equal(await targetPlatform(null), "linux");
ok("targetPlatform on this machine");

// --- packed transfer (Pass 54 addendum 5) ---------------------------------
{
  const P = `${ROOT}/wsPack`, D = `${ROOT}/wsPackDst`;
  fs.rmSync(P, { recursive: true, force: true }); fs.rmSync(D, { recursive: true, force: true });
  fs.mkdirSync(P + "/d", { recursive: true });
  for (let i = 0; i < 300; i++) fs.writeFileSync(P + "/d/f" + i, "content " + i + "\n");
  fs.writeFileSync(P + "/run.sh", "#!/bin/sh\n"); fs.chmodSync(P + "/run.sh", 0o755);
  const m = await buildManifest(null, P);
  assert.equal(m.count, 301);
  const plan = transferPlan(m, null);
  assert.ok(planWantsPack(m, plan), "301 files want the packed path");
  fs.mkdirSync(D, { recursive: true });
  let ticks = 0;
  const n = await runTransfer(null, P, m, null, D, plan, () => ticks++);
  assert.equal(n, 301);
  assert.equal(fs.readFileSync(D + "/d/f299", "utf8"), "content 299\n");
  assert.equal((fs.statSync(D + "/run.sh").mode & 0o777).toString(8), "755", "mode rides the tar");
  assert.ok(ticks > 0, "progress ticked");
  assert.ok(!fs.readdirSync("/tmp").some(f => f.startsWith(".herdr-pack-")), "temp packs cleaned");
  ok("packed first copy: 300 files, bytes+mode identical, temps gone");
  await verifyCopied(null, D, m, plan);
  ok("verifyCopied passes after a clean packed copy");
  fs.writeFileSync(D + "/d/f7", "tampered\n");
  await assert.rejects(() => verifyCopied(null, D, m, plan), /1 of 301/);
  fs.writeFileSync(D + "/d/f7", "content 7\n");
  ok("verifyCopied catches a tampered file with a count");

  fs.writeFileSync(P + "/d/f0", "changed\n"); fs.writeFileSync(P + "/new.txt", "n\n");
  const m2 = await buildManifest(null, P);
  const plan2 = transferPlan(m2, { manifest: markerManifest(m) });
  assert.equal(plan2.copy.length, 2);
  assert.ok(!planWantsPack(m2, plan2), "small delta stays per-file");
  await runTransfer(null, P, m2, null, D, plan2, null);
  assert.equal(fs.readFileSync(D + "/d/f0", "utf8"), "changed\n");
  assert.equal(fs.readFileSync(D + "/new.txt", "utf8"), "n\n");
  ok("small delta stays per-file and applies");

  fs.rmSync(P + "/d/f150");
  const m3 = await buildManifest(null, P);
  const plan3 = transferPlan(m3, { manifest: markerManifest(m2) });
  assert.ok(plan3.del.includes("d/f150"));
  await runTransfer(null, P, m3, null, D, plan3, null);
  assert.ok(!fs.existsSync(D + "/d/f150"), "delete applied alongside the packed path");
  ok("packed-path plan applies deletes");
}

// --- drift + branch (Pass 54 addendum 6) ----------------------------------
{
  fs.mkdirSync(WS + "/.git", { recursive: true });
  fs.writeFileSync(WS + "/.git/HEAD", "ref: refs/heads/main\n");
  assert.equal(await readGitBranch(null, WS), "main");
  fs.writeFileSync(WS + "/.git/HEAD", "abcdef1234567890\n");
  assert.equal((await readGitBranch(null, WS)).length, 7, "detached → short sha");
  fs.rmSync(WS + "/.git", { recursive: true, force: true });
  assert.equal(await readGitBranch(null, WS), "", "no .git → empty");
  ok("readGitBranch: branch, detached, absent");
}
{
  const P = `${ROOT}/wsDrift`, D = `${ROOT}/wsDriftDst`;
  fs.rmSync(P, { recursive: true, force: true }); fs.rmSync(D, { recursive: true, force: true });
  fs.mkdirSync(P, { recursive: true });
  for (let i = 0; i < 5; i++) fs.writeFileSync(P + "/f" + i, "v0-" + i + "\n");
  const m = await buildManifest(null, P);
  const marker = { v: 1, id: "x", at: 0, manifest: markerManifest(m) };
  fs.mkdirSync(D, { recursive: true });
  await runTransfer(null, P, m, null, D, transferPlan(m, null), null);
  assert.equal(await countDrift(null, D, marker), 0, "clean copy drifts nothing");
  fs.writeFileSync(D + "/f0", "target-edited\n");
  fs.writeFileSync(D + "/f1", "target-edited\n");
  fs.rmSync(D + "/f2");
  assert.equal(await countDrift(null, D, marker), 3, "2 changed + 1 gone");
  ok("countDrift: clean, then 2 edits + 1 delete");
}
{
  // a lineage of 40,000 paths: one exec carrying them all outran the kernel's
  // argv limit, the probe failed, and the failure read as "nothing drifted"
  const D = `${ROOT}/wsDriftBigDst`;
  fs.rmSync(D, { recursive: true, force: true });
  fs.mkdirSync(D, { recursive: true });
  const fat = {};
  for (let i = 0; i < 40000; i++) fat["services/catalog-service/src/modules/feature-group-12/handler-" + i + ".ts"] = "0".repeat(64);
  assert.ok(Object.keys(fat).reduce((n, r) => n + r.length + 1, 0) > 2097152, "the fixture is past what one exec's argv may carry");
  assert.equal(await countDrift(null, D, { id: "x", manifest: fat }), 40000,
    "a target holding none of 40,000 remembered files drifted in all 40,000");
  // and when the count cannot be made it is null, never 0
  if (process.getuid?.() !== 0) {
    fs.mkdirSync(D + "/a", { recursive: true });
    fs.writeFileSync(D + "/a/secret", "x\n");
    fs.chmodSync(D + "/a/secret", 0o000);
    const blocked = await countDrift(null, D, { id: "x", manifest: { "a/secret": "0".repeat(64) } });
    fs.chmodSync(D + "/a/secret", 0o644);
    assert.equal(blocked, null, "a file that cannot be hashed makes the count unknown (null), not 0");
  }
  fs.rmSync(D, { recursive: true, force: true });
  ok("countDrift: 40,000 missing files are counted; an impossible count is null, not 0");
}

// --- probe robustness (增补十四): display probes never throw, "" normalizes ---
{
  // The exact armed-click probe set with a LOCAL target (""-coded), as
  // launch() runs it — on the real app this used to reject and kill the
  // dialog silently.
  const [plat, excl, sb, db, dr] = await Promise.all([
    targetPlatform(""), excludedPresent("", WS),
    readGitBranch("", WS), readGitBranch("", WS),
    countDrift("", WS, undefined),
  ]);
  assert.equal(plat, "linux"); // normalized "" probed the local machine
  assert.equal(dr, 0);
  ok("armed probe set survives a local (\"\") target");
  assert.equal(await readGitBranch("X", WS), ""); // unknown machine → caught
  ok("readGitBranch: rejecting exec → \"\"");
  assert.equal(await countDrift("X", WS, { manifest: { "a.txt": "h0" } }), null);
  ok("countDrift: rejecting exec → null (never throws; 0 would read as \"nothing drifted\")");
}

// --- deterministic pack paths + both-ends sweep (addendum 18) ------------
{
  const P2 = `${ROOT}/wsPack2`;
  fs.rmSync(P2, { recursive: true, force: true });
  fs.mkdirSync(P2, { recursive: true });
  fs.writeFileSync(P2 + "/f", "x");
  const key = slugOf(P2);
  const pp = await packPath(null, key);
  assert.ok(pp.startsWith("/tmp/.herdr-pack-"), "deterministic path shape: " + pp);
  fs.writeFileSync(pp, "stale pack");
  await cleanupPacks(null, null, key);
  assert.ok(!fs.existsSync(pp), "sweep removed the artifact");
  ok("packPath deterministic + cleanupPacks sweeps");
}

// --- AppleDouble sweep after a packed copy (addendum 21) -----------------
{
  const P3 = `${ROOT}/wsPack3`, D3 = `${ROOT}/wsPackDst3`;
  fs.rmSync(P3, { recursive: true, force: true }); fs.rmSync(D3, { recursive: true, force: true });
  fs.mkdirSync(P3 + "/d", { recursive: true });
  for (let i = 0; i < 30; i++) fs.writeFileSync(P3 + "/d/f" + i, "v" + i + "\n");
  fs.writeFileSync(P3 + "/._real", "a genuinely-named file\n"); // real source data named ._real
  const m3 = await buildManifest(null, P3);
  fs.mkdirSync(D3, { recursive: true });
  fs.mkdirSync(D3 + "/d", { recursive: true });
  fs.writeFileSync(D3 + "/d/._f0", "dropping");      // pair d/f0 in manifest, d/._f0 not → goes
  fs.writeFileSync(D3 + "/._top", "dropping");        // pair would be "top" — not in manifest → stays
  fs.writeFileSync(D3 + "/._orphan", "dropping");    // pair not in manifest at all → stays (not ours)
  await runTransfer(null, P3, m3, null, D3, transferPlan(m3, null), () => {});
  assert.ok(!fs.existsSync(D3 + "/d/._f0"), "nested dropping d/._f0 removed");
  assert.ok(fs.existsSync(D3 + "/._top"), "root ._top without a manifest pair kept");
  assert.ok(fs.existsSync(D3 + "/._orphan"), "._orphan (no manifest pair) untouched");
  assert.ok(fs.existsSync(D3 + "/._real"), "genuine ._real source file kept");
  ok("AppleDouble sweep: droppings out, real ._ files kept");
}

// --- codex argv: the current provider's plain branch (cc-switch parity) --
{
  const { codexArgv } = await import("./providers.js");
  const CARD = {
    key: "sk-test",
    toml: { model: "'gpt-5.2'" },
    table: { name: "'prov'", base_url: "'https://api.example.com'" },
  };
  const LIVE = [
    "model_provider = 'other'",
    "model = 'other-model'",
    "model_catalog_json = '/Users/x/.codex/cc-switch-model-catalog.json'",
    "profile = 'work'",
    "model_reasoning_effort = 'high'",
    "[model_providers.other]",
    "name = 'other'",
    "base_url = 'https://other.example.com'",
  ].join("\n");
  // non-current: the selected profile / catalog pointer refuse the launch
  assert.throws(() => codexArgv(CARD, LIVE, false), /keeps|profile/);
  ok("codex: a foreign live config refuses a non-current launch");
  // current + same machine: the live file is this provider's own state
  const argv = codexArgv(CARD, LIVE, false, [], null, null, null, true);
  assert(argv.includes("-c") && argv.some(w => w.startsWith("model_provider=")));
  assert(argv.some(w => w === "model='gpt-5.2'"), "the provider's own model rides the overrides");
  ok("codex: the current provider's own live config launches plain");
  // plain keeps the refusal machinery for the cases it must still catch
  assert.throws(() => codexArgv({ ...CARD, toml: {} }, LIVE, false, [], null, null, null, false), /keeps|profile/);
  ok("codex: plain defaults to false — the guard is opt-in from launch");
}

// --- codex catalog synthesis (CS1/CS2, arch-design v4) ---------------------
// RED first: catalogEntry + normalizeBundled are the intended exports.
{
  const prov = await import("./providers.js");
  const CARD = { key: "sk-t", toml: { model: "'gpt-6.2-sol'" }, table: { name: "'p'", base_url: "'https://api.x'" } };
  const OFFICIAL = { models: [{ slug: "gpt-6.2-sol", display_name: "GPT", visibility: "hidden",
    service_tiers: ["priority"], additional_speed_tiers: [{x:1}], availability_nux: {a:1}, upgrade: {b:2},
    use_responses_lite: true, priority: 0, base_instructions: "official preamble",
    supports_reasoning_summaries: true, supports_parallel_tool_calls: true, context_window: 400000, max_context_window: 400000 }] };

  // AC2: official hit = normalized entry + the 9-item mutation list, identical elsewhere
  let e = prov.catalogEntry(CARD, OFFICIAL);
  const row = JSON.parse(e.json).models[0];
  assert.equal(row.slug, "gpt-6.2-sol", "slug <- pinned model (already equal here)");
  assert.equal(row.priority, 1000, "priority <- 1000+0");
  assert.equal(row.visibility, "list");
  assert.deepEqual(row.service_tiers, []);
  assert.deepEqual(row.additional_speed_tiers, []);
  assert.equal(row.availability_nux, null);
  assert.equal(row.upgrade, null);
  assert.equal(row.use_responses_lite, false);
  assert.equal(row.base_instructions, "official preamble", "unmutated field passes through");
  assert.equal(row.context_window, 400000, "no configured window -> official window kept");
  assert.equal(e.degraded, false);
  ok("catalogEntry: official hit applies the mutation list, identical elsewhere");

  // conditional window rewrite: configured window rewrites BOTH window and max
  const CARD2 = { key: "sk-t", toml: { model: "'gpt-6.2-sol'", model_context_window: "1000000" }, table: { name: "'p'", base_url: "'https://x'" } };
  const row2 = JSON.parse(prov.catalogEntry(CARD2, OFFICIAL).json).models[0];
  assert.equal(row2.context_window, 1000000);
  assert.equal(row2.max_context_window, 1000000, "max paired (clamp guard)");
  ok("catalogEntry: configured window rewrites context+max together");

  // AC3: neutral fallback - paired windows from config or 128000, degraded flag
  const e3 = prov.catalogEntry({ ...CARD, toml: { model: "'kimi-k3'" } }, OFFICIAL);
  const r3 = JSON.parse(e3.json).models[0];
  assert.equal(e3.degraded, "model", "a miss with a live probe degrades for the model");
  assert.equal(prov.catalogEntry({ ...CARD, toml: { model: "'kimi-k3'" } }, null).degraded, "probe", "a dead probe degrades for the probe");
  assert.equal(r3.slug, "kimi-k3");
  assert.equal(r3.context_window, 128000);
  assert.equal(r3.max_context_window, 128000, "neutral windows paired");
  assert.equal(r3.use_responses_lite, false);
  assert.ok(!("apply_patch_tool_type" in r3) || r3.apply_patch_tool_type !== "custom", "no freeform apply_patch");
  const e4 = prov.catalogEntry({ ...CARD, toml: { model: "'kimi-k3'", model_context_window: "500000" } }, OFFICIAL);
  const r4 = JSON.parse(e4.json).models[0];
  assert.equal(r4.context_window, 500000); assert.equal(r4.max_context_window, 500000);
  ok("catalogEntry: neutral entry pairs config windows, defaults to 128000");

  // hetero review / alias matching: longest prefix, one namespace level, display_name rule
  const eA = prov.catalogEntry({ ...CARD, toml: { model: "'gpt-6.2-sol-high'" } }, OFFICIAL);
  const rA = JSON.parse(eA.json).models[0];
  assert.equal(rA.slug, "gpt-6.2-sol-high", "prefix alias keeps the pinned slug");
  assert.equal(rA.display_name, "gpt-6.2-sol-high", "alias does not borrow the official display name");
  assert.equal(eA.degraded, false, "a prefix alias is an official hit, not the neutral entry");
  const eN = prov.catalogEntry({ ...CARD, toml: { model: "'openai/gpt-6.2-sol'" } }, OFFICIAL);
  const rN = JSON.parse(eN.json).models[0];
  assert.equal(rN.slug, "openai/gpt-6.2-sol", "one namespace level is stripped for the lookup");
  assert.equal(rN.display_name, "openai/gpt-6.2-sol", "namespace alias does not borrow the display name either");
  assert.equal(prov.catalogEntry({ ...CARD, toml: { model: "'deep/seek/kimi'" } }, OFFICIAL).degraded, "model", "two namespace levels do not resolve");
  ok("catalogEntry: alias matching follows codex's own lookup rule");

  // Pi blocker: with a nested pair, iteration order must not decide —
  // gpt-5-codex-mini resolves to gpt-5-codex (longest), gpt-5-codex to itself.
  {
    const NESTED = { models: [
      { slug: "gpt-5", display_name: "GPT-5", context_window: 272000, base_instructions: "p5" },
      { slug: "gpt-5-codex", display_name: "GPT-5 Codex", context_window: 400000, base_instructions: "p5c" },
    ]};
    const exact = JSON.parse(prov.catalogEntry({ ...CARD, toml: { model: "'gpt-5-codex'" } }, NESTED).json).models[0];
    assert.equal(exact.slug, "gpt-5-codex", "a verbatim nested slug resolves to itself");
    assert.equal(exact.base_instructions, "p5c", "not to the shorter prefix's preamble");
    const mini = JSON.parse(prov.catalogEntry({ ...CARD, toml: { model: "'gpt-5-codex-mini'" } }, NESTED).json).models[0];
    assert.equal(mini.base_instructions, "p5c", "the LONGEST prefix wins, not the first in iteration order");
    assert.equal(mini.context_window, 400000, "and the longest row's window");
  }
  ok("catalogEntry: nested slugs resolve by longest prefix, not order");

  // Pi round: the neutral entry mirrors the reference builder's five inserts;
  // an official row without a numeric context_window floors instead of
  // refusing after the plant.
  {
    const e5 = prov.catalogEntry({ ...CARD, toml: { model: "'kimi-k3'" } }, OFFICIAL);
    const r5 = JSON.parse(e5.json).models[0];
    assert.equal(r5.priority, 1000, "neutral priority mirrors the reference");
    assert.equal(r5.visibility, "list", "neutral visibility mirrors the reference");
    assert.deepEqual(r5.service_tiers, [], "neutral tiers stripped");
    assert.equal(r5.availability_nux, null, "neutral nux stripped");
    const NO_WIN = { models: [{ slug: "gpt-6.2-sol", display_name: "GPT", visibility: "hidden" }] };
    assert.equal(prov.catalogEntry(CARD, NO_WIN).contextWindow, 128000, "a non-numeric official window floors to 128000, never refuses post-plant");
  }
  ok("catalogEntry: neutral five-mutation mirror + official window floor");

  // normalizeBundled: backfill parser-required fields, drop invalid rows, backfillable=hit
  const RAW = { models: [
    { slug: "m1", model_messages: { instructions_template: "own preamble" } }, // required backfilled, instructions from the row's own template
    { slug: "" },                                                               // no slug -> invalid, dropped
    { slug: "m3", supports_reasoning_summaries: true, supports_parallel_tool_calls: false, base_instructions: "y" }, // complete, kept verbatim
    { slug: "m4", base_instructions: "" },                                      // empty string IS a string -> kept as-is (reference copies empty verbatim)
    { slug: "m5" }                                                              // neither instructions form -> dropped, no fabricated preamble
  ]};
  const cat = prov.normalizeBundled(JSON.stringify(RAW));
  assert.equal(cat.models.length, 3, "no-slug and no-instructions rows dropped, the rest kept");
  assert.equal(cat.models[0].supports_parallel_tool_calls, true, "parser-required backfill uses the classic template's TRUE");
  assert.equal(cat.models[0].base_instructions, "own preamble", "instructions come from the row's own template");
  assert.equal(cat.models[2].base_instructions, "", "an empty base_instructions string is kept, not replaced");
  assert.ok(cat.models.every(m => m.slug !== "m5"), "a row with no instructions form is dropped, never given the neutral preamble");
  assert.equal(prov.normalizeBundled("not json"), null);
  assert.equal(prov.normalizeBundled('{"models":[]}'), null, "empty catalog -> null");
  ok("normalizeBundled: classic backfill, own-template instructions, drop invalid, null on garbage/empty");
}

// --- CS3/CS4: pre-spawn staging + gate rewiring + cross-machine refusal ----
{
  const prov = await import("./providers.js");
  const fs2 = await import("node:fs");

  // CS3: stageCatalog plants via .part + rename; content exact; no .part residue
  const body = JSON.stringify({ models: [{ slug: "rig-x", context_window: 1 }] });
  const dest = await prov.stageCatalog("A", "rigtest", body);
  assert.ok(dest.endsWith("/.herdr-codex-catalog-rigtest.json"), dest);
  assert.equal(fs2.readFileSync(dest, "utf8"), body, "staged content exact");
  {
    const tmpD = dest.slice(0, dest.lastIndexOf("/"));
    const base = dest.split("/").pop();
    const residue = fs2.readdirSync(tmpD).filter(f => f.startsWith(base));
    assert.deepEqual(residue, [base], "no part siblings left behind: " + residue);
  }
  ok("stageCatalog: atomic plant, exact content, no .part residue");

  // Pi review: the body rides byte-bounded argv words — a >131KB catalog
  // (past the kernel's per-argument cliff) must still stage byte-exact, and
  // so must a CJK-heavy one whose byte length triples its char length.
  {
    const big = JSON.stringify({ models: [{ slug: "big", base_instructions: "x".repeat(200000) }] });
    const bigDest = await prov.stageCatalog("A", "bigbody", big);
    assert.equal(fs2.readFileSync(bigDest, "utf8"), big, "a 200KB ASCII catalog lands byte-exact via chunked argv");
    fs2.rmSync(bigDest, { force: true });
    const cjk = JSON.stringify({ models: [{ slug: "模型", base_instructions: "长".repeat(60000) }] });
    assert.ok(Buffer.byteLength(cjk) > 131072, "the CJK body really is past the cliff in bytes");
    const cjkDest = await prov.stageCatalog("A", "cjkbody", cjk);
    assert.equal(fs2.readFileSync(cjkDest, "utf8"), cjk, "CJK content lands byte-exact — code points never split");
    fs2.rmSync(cjkDest, { force: true });
  }
  ok("stageCatalog: >131KB ASCII and CJK bodies chunk past the per-argument cliff");

  // hetero review / sticky-TMPDIR DoS: a directory squatting on the dest
  // (POSIX mv would move INTO it and report success) falls back to an
  // unpredictable sibling name — availability instead of an un-removable refusal.
  const tmp0 = (await import("node:child_process")).spawnSync("sh", ["-c", 'printf %s "${TMPDIR:-/tmp}"']).stdout.toString().trim() || "/tmp";
  const squat = tmp0 + "/.herdr-codex-catalog-squat.json";
  fs2.rmSync(squat, { recursive: true, force: true });
  fs2.mkdirSync(squat);
  const plantedSquat = await prov.stageCatalog("A", "squat", body);
  assert.ok(plantedSquat.startsWith(tmp0 + "/.herdr-codex-catalog-squat.blocked."), "falls back to an unpredictable sibling: " + plantedSquat);
  assert.equal(fs2.readFileSync(plantedSquat, "utf8"), body, "content lands at the fallback path");
  assert.ok(fs2.statSync(squat).isDirectory(), "the squatting dir is untouched");
  const litter0 = fs2.readdirSync(tmp0).filter(f => f.startsWith(".herdr-codex-catalog-squat"));
  assert.equal(litter0.length, 2, "exactly the squat dir and the planted file, no part litter: " + litter0);
  fs2.rmSync(squat, { recursive: true });
  fs2.rmSync(plantedSquat, { force: true });
  ok("stageCatalog: occupied dest falls back to an unpredictable sibling, no litter");

  // W6/review N2: an apostrophe in the staged path stays a valid TOML basic string
  const APOS = "/tmp/rig-apos'/.herdr-codex-catalog-x.json";
  const argvA = prov.codexArgv(
    { key: "sk-t", toml: { model: "'m'" }, table: { name: "'p'", base_url: "'https://x'" } },
    "model_catalog_json = '/Users/x/.codex/foreign.json'\n", false, [], null, null, null, false,
    { pointer: APOS, contextWindow: 1 });
  assert(argvA.some(w => w === "model_catalog_json=" + JSON.stringify(APOS)), "JSON-quoted pointer survives an apostrophe");
  ok("N2: apostrophe path rides a TOML basic string, not a broken single-quote literal");

  // CS4: staged pointer overrides the catalog leftover; window rides the entry
  const CARD = { key: "sk-t", toml: { model: "'m'" }, table: { name: "'p'", base_url: "'https://x'" } };
  const LIVE_PTR = "model_catalog_json = '/Users/x/.codex/cc-switch-model-catalog.json'\nmodel_context_window = 900000\n";
  const argv = prov.codexArgv(CARD, LIVE_PTR, false, [], null, null, null, false,
    { pointer: dest, contextWindow: 500000 });
  assert(argv.some(w => w === "model_catalog_json=" + JSON.stringify(dest)), "pointer overrides the leftover");
  assert(argv.some(w => w === "model_context_window=500000"), "window sources from the entry");
  ok("gate: staged catalog + entry window override the leftovers");

  // auto_compact_token_limit keeps refusing even when staged
  const LIVE_AUTO = LIVE_PTR + "model_auto_compact_token_limit = 90000\n";
  assert.throws(() => prov.codexArgv(CARD, LIVE_AUTO, false, [], null, null, null, false,
    { pointer: dest, contextWindow: 500000 }), /keeps/);
  ok("gate: model_auto_compact_token_limit still refuses with a catalog staged");

  // AC5b: a row-carried pointer + cross-machine launch refuses with the dangle sentence
  fs2.mkdirSync(A + "/.codex", { recursive: true });
  fs2.writeFileSync(A + "/.codex/config.toml", "model_provider = 'other'\n");
  const ROWPTR = { current: false, key: "sk-t",
    toml: { model: "'m'", model_catalog_json: "'/home/a/.codex/cat.json'" },
    table: { name: "'p'", base_url: "'https://x'" } };
  await assert.rejects(() => prov.launchArgv(ROWPTR, [], "B", "codex", "A"), /dangle|悬空|cross-machine/);
  ok("launch: row-carried catalog pointer refuses a cross-machine launch");
}

// --- W6/review B1+W3: probe cache keyed by resolution form, no negative caching ---
{
  const prov = await import("./providers.js");
  const realPath = process.env.PATH;
  process.env.PATH = "/nonexistent-rig-path";
  const missPlain = await prov.bundledModels("A", null);            // failure -> null...
  process.env.PATH = realPath;
  const hitPlain = await prov.bundledModels("A", null);             // ...which did NOT cache (W3)
  process.env.PATH = "/nonexistent-rig-path";
  const missRc = await prov.bundledModels("A", { login: true });    // plain hit must not answer for rc (B1)
  process.env.PATH = realPath;
  assert.equal(missPlain, null, "absent codex probes return null");
  assert.ok(hitPlain && hitPlain.models.length > 0, "the failed probe retried and hit the real catalog");
  assert.equal(missRc, null, "the plain-form cache entry does not leak into the rc form");
  ok("bundledModels: no negative caching; plain and rc probes cache independently");
}

// --- AC1 end-to-end: launch() synthesizes + stages + threads the pointer ---
{
  const prov = await import("./providers.js");
  const fs2 = await import("node:fs");
  fs2.mkdirSync(B + "/.codex", { recursive: true });
  fs2.writeFileSync(B + "/.codex/config.toml",
    "model_provider = 'other'\nmodel_catalog_json = '/home/b/.codex/cc-switch-model-catalog.json'\n");
  const CARD = { current: false, name: "Rig Third", key: "sk-t", toml: { model: "'rig-private-model'" },
    table: { name: "'p'", base_url: "'https://x'" } };
  const info = {};
  const argv = await prov.launchArgv(CARD, [], "B", "codex", "B", info);
  assert.equal(info.degraded, "model", "the neutral fallback is reported to the caller with its reason (AC3)");
  const anyOfficial = (await prov.bundledModels("B", null)).models[0].slug;
  const info2 = {};
  await prov.launchArgv({ ...CARD, name: "Rig Official", toml: { model: "'" + anyOfficial + "'" } }, [], "B", "codex", "B", info2);
  assert.equal(info2.degraded, false, "an official hit is not degraded");
  // the nested pair end to end: gpt-5-codex must stage ITS OWN preamble
  {
    const infoN = {};
    const argvN = await prov.launchArgv({ ...CARD, name: "Rig Nested", toml: { model: "'gpt-5-codex'" } }, [], "B", "codex", "B", infoN);
    const flatN = argvN.join(" ");
    const segN = flatN.slice(flatN.indexOf("model_catalog_json=")).split(/\s+/)[0];
    const pathN = segN.replace(/^model_catalog_json=/, "").replace(/["'\\]/g, "");
    assert.equal(JSON.parse(fs2.readFileSync(pathN, "utf8")).models[0].base_instructions, "preamble gpt-5-codex",
      "the verbatim nested slug stages its own entry, not the shorter prefix's");
    assert.equal(infoN.degraded, false);
  }
  const flat = argv.join(" ");
  // the pointer rides a shell-quoted -c word (POSIX '\'' escapes inside the
  // handoff script) — take the word after model_catalog_json= and strip quotes
  const seg = flat.slice(flat.indexOf("model_catalog_json=")).split(/\s+/)[0];
  const stagedPath = seg.replace(/^model_catalog_json=/, "").replace(/["'\\]/g, "");
  assert.ok(stagedPath.startsWith("/"), "argv carries the staged pointer: " + flat.slice(0, 160));
  assert.ok(fs2.existsSync(stagedPath), "the staged catalog file exists at " + stagedPath);
  const staged = JSON.parse(fs2.readFileSync(stagedPath, "utf8"));
  assert.equal(staged.models[0].slug, "rig-private-model", "single-model entry for the pinned model");
  assert.equal(staged.models[0].use_responses_lite, false);
  assert.ok(!flat.includes('"models"'), "catalog JSON never rides the command line");
  ok("AC1: launch synthesizes, stages pre-spawn, threads the pointer end to end");
}

// --- text chunks: counted in quoted bytes, cut at code points ---------------
{
  // The kernel caps one argv string at 131,072 bytes. Counted in UTF-16 units,
  // 64K of a CJK-dense transcript quoted to ~192KB: the write failed after the
  // workspace had already been copied.
  const CAP = 131072, UNIT = 64 * 1024;
  const quotedBytes = (s) => Buffer.byteLength("'" + s.replace(/'/g, "'\\''") + "'");
  const whole = (text, pieces) => {
    assert.equal(pieces.join(""), text, "the pieces put the text back together");
    for (const p of pieces) {
      assert.ok(quotedBytes(p) <= UNIT, "a piece quotes to at most 64KB, got " + quotedBytes(p));
      assert.ok(Buffer.byteLength(p) < CAP, "a piece is one argv string's worth");
      assert.ok(p.isWellFormed(), "no piece holds half a code point");
    }
  };
  const cjk = "公理设计".repeat(40000);                              // 160K chars, 480KB
  const cjkPieces = splitText(cjk);
  whole(cjk, cjkPieces);
  assert.ok(cjkPieces.length >= 8 && cjkPieces[0].length * 3 <= UNIT, "CJK pieces are cut by bytes, ~21K chars each");
  ok("splitText: CJK text is cut by quoted bytes, not by string length");

  // an astral character straddles unit 65536, where a count of units made its cut
  const edge = "a".repeat(UNIT - 1) + "😀" + "b".repeat(UNIT - 2) + "𝔘" + "c".repeat(10);
  const edgePieces = splitText(edge);
  whole(edge, edgePieces);
  assert.ok(edgePieces.length >= 2 && edgePieces.filter(p => p.includes("😀")).length === 1,
    "the astral character rides in one piece (a count of units split it at 65536)");
  ok("splitText: a surrogate pair is never cut in two");

  const quotes = "'".repeat(UNIT + 10);                             // each one grows to 4 bytes in quotes
  whole(quotes, splitText(quotes));
  assert.deepEqual(splitText(""), [""]);
  assert.deepEqual(splitText("x"), ["x"]);
  ok("splitText: quoting overhead is counted; empty and tiny texts are one piece");

  // through the real shell: a CJK-dense codex rollout lands whole
  const cjkLine = JSON.stringify({ t: "公理设计分析报告的功能需求与设计矩阵".repeat(6) + " plain ascii " + "中文会话记录的内容".repeat(2) });
  const rollout = JSON.stringify({ payload: { cwd: WS, session_id: "cjk", runtime_workspace_roots: [WS] } })
    + "\n" + (cjkLine + "\n").repeat(1400);
  assert.ok(rollout.length > 65536 && Buffer.byteLength(rollout.slice(0, 65536)) > CAP,
    "the fixture is one the unit-counted cut could not write");
  fs.mkdirSync(A + "/.codex/sessions/2026/11/24/", { recursive: true });
  fs.writeFileSync(A + "/.codex/sessions/2026/11/24/rollout-cjk.jsonl", rollout);
  await placeCodexSession("A", { rel: "./2026/11/24/rollout-cjk.jsonl" }, "B", DST);
  const landed = fs.readFileSync(B + "/.codex/sessions/2026/11/24/rollout-cjk.jsonl", "utf8");
  assert.equal(landed, recodeCodexMeta(rollout, DST), "the rollout lands byte for byte, recoded as before");
  assert.equal(JSON.parse(landed.split("\n")[0]).payload.cwd, DST);
  ok("placeCodexSession: a CJK-dense rollout is placed whole (was: write failed)");

  // and a lineage marker whose manifest is CJK paths
  const fat = {};
  for (let i = 0; i < 600; i++) fat["项目目录/模块名称/子模块/源代码文件/".repeat(10) + i + ".ts"] = "0".repeat(64);
  const bigMarker = { id: newId(), manifest: fat };
  assert.ok(Buffer.byteLength(JSON.stringify(bigMarker).slice(0, 65536)) > CAP, "the marker's first 64K units outrun one argv string");
  await writeMarker("B", DST + "/cjk-marker", bigMarker);
  assert.deepEqual(await readMarker("B", DST + "/cjk-marker"), bigMarker);
  ok("writeMarker: a marker of CJK paths is written and reads back equal (was: write failed)");
}

// --- installer: keys.json is only ever added to -----------------------------
{
  const cp = await import("node:child_process");
  // Section 2 of the installer runs alone against a scratch app home, on a
  // PATH that holds python3 only: no herdr-app, so the test needs no install.
  const section = fs.readFileSync(ROOT + "/../p1-install.sh", "utf8")
    .match(/python3 - "\$CFG\/layouts" <<'EOF'\n([\s\S]*?)\nEOF\n/);
  assert.ok(section, "the installer's layout section is found");
  const py3 = cp.spawnSync("python3", ["-c", "import sys; print(sys.executable)"]).stdout.toString().trim();
  assert.ok(py3, "python3 is needed to test the installer");
  const BIN = ROOT + "/installBin", CFG = ROOT + "/cfgInstall";
  const KEY = process.platform === "darwin" ? "cmd-shift-b" : "alt-p";
  const VAL = "layout.toggle:provider-menu-panel";
  // one personal layout that carries the panel, and the app showing it
  const run = (keysText, before) => {
    fs.rmSync(CFG, { recursive: true, force: true });
    fs.mkdirSync(BIN, { recursive: true });
    fs.rmSync(BIN + "/python3", { force: true });
    fs.symlinkSync(py3, BIN + "/python3");
    fs.mkdirSync(CFG + "/layouts", { recursive: true });
    fs.writeFileSync(CFG + "/layouts/personal.json", JSON.stringify({ children: [
      { id: "provider-menu-panel", type: "block", content: { mod: "provider-menu" } }] }));
    fs.writeFileSync(CFG + "/shared.json", '{"layout": "personal"}');
    if (keysText !== null) fs.writeFileSync(CFG + "/keys.json", keysText);
    if (before) before();
    const r = cp.spawnSync(py3, ["-", CFG + "/layouts"], { input: section[1] + "\n", encoding: "utf8",
      env: { PATH: BIN, HOME: CFG, USER: "rig" } });
    assert.equal(r.status, 0, "the layout section exits 0\n" + r.stderr);
    return r.stdout;
  };
  const keys = () => fs.existsSync(CFG + "/keys.json") ? fs.readFileSync(CFG + "/keys.json", "utf8") : null;

  // a keys.json with a syntax error: the app rejects it (keys.error); the
  // person's bindings are all still in the file
  const broken = '{"cmd-t": "tabs.new",\n "cmd-w": "tabs.close",\n "ctrl-shift-x": "workspace.close",}';
  let out = run(broken, () => fs.writeFileSync(CFG + "/keys.error", "trailing comma"));
  assert.equal(keys(), broken, "a keys.json that does not parse is left byte for byte");
  assert.ok(fs.existsSync(CFG + "/keys.error"), "the app's keys.error is not removed while the file still fails");
  assert.match(out, /keys\.json[^\n]*left untouched/, "the run says the file was left untouched:\n" + out);
  assert.ok(!/rewritten|bound in/.test(out), "nothing is claimed rewritten or bound:\n" + out);

  // a keys.json that parses but is not an object: the person's file all the same
  const odd = "[1, 2]";
  out = run(odd);
  assert.equal(keys(), odd, "a keys.json that is not a JSON object is left byte for byte");
  assert.match(out, /left untouched/);
  ok("installer: a keys.json the app cannot load is left untouched and said so");

  // a readable keys.json: the binding is added next to the person's own
  const plain = JSON.stringify({ "cmd-t": "tabs.new", "layout:personal": { "cmd-w": "tabs.close" } });
  out = run(plain);
  assert.deepEqual(JSON.parse(keys()), { "cmd-t": "tabs.new", "layout:personal": { "cmd-w": "tabs.close", [KEY]: VAL } },
    "the toggle binding is added and the other bindings stay");
  const mine = JSON.stringify({ "cmd-t": "tabs.new", "layout:personal": { [KEY]: "workspace.toggle" } });
  out = run(mine);
  assert.deepEqual(keys() && JSON.parse(keys()), JSON.parse(mine), "a binding of the person's own at the key is kept");
  assert.match(out, /kept an existing binding of yours in 1/, out);
  out = run(null);
  assert.deepEqual(keys() && JSON.parse(keys()), { "layout:personal": { [KEY]: VAL } }, "a missing keys.json gets only the toggle binding");
  ok("installer: a readable keys.json gains the toggle binding and loses nothing");

  fs.rmSync(BIN, { recursive: true, force: true });
  fs.rmSync(CFG, { recursive: true, force: true });
}

// --- carry path audit: pure functions (ADR 14, docs/arch-carry-path-audit.md D4/D5/D9) ---
{
  const { classifyPath, pathTokens, slotFindings, auditNote } = await import("./providers.js");

  // classifyPath: every kind, per design D5
  assert.equal(classifyPath("/usr/local/bin/node"), "absolute");
  assert.equal(classifyPath("/home/a/hooks/lint.sh"), "absolute");
  assert.equal(classifyPath("C:\\Users\\a\\hook.py"), "windows");
  assert.equal(classifyPath("C:/Users/a/hook.py"), "windows");
  assert.equal(classifyPath("%USERPROFILE%\\hook.cmd"), "windows");
  assert.equal(classifyPath("~/hooks/lint.sh"), "home");
  assert.equal(classifyPath("$HOME/hooks/lint.sh"), "home");
  assert.equal(classifyPath("${HOME}/hooks/lint.sh"), "home");
  assert.equal(classifyPath("$CLAUDE_PROJECT_DIR/hooks/x.sh"), "var");
  assert.equal(classifyPath("${CLAUDE_PROJECT_DIR}/hooks/x.sh"), "var");
  assert.equal(classifyPath("https://example.com/x.js"), "url");
  assert.equal(classifyPath("node"), "portable");
  assert.equal(classifyPath("npx some-server"), "portable");
  assert.equal(classifyPath("$FOO"), "portable", "a var with no slash is not path-shaped");
  assert.equal(classifyPath(""), "portable");
  ok("classifyPath: absolute/windows/home/var/url/portable pinned");

  // pathTokens: shell-string tokenizer (D5) — whitespace + shell metachars bound tokens
  assert.deepEqual(pathTokens("bash /home/a/hooks/l.sh"), ["/home/a/hooks/l.sh"]);
  assert.deepEqual(pathTokens("bash ~/hooks/l.sh --verbose"), ["~/hooks/l.sh"]);
  assert.deepEqual(pathTokens("sh '$HOME/has space.sh'"), ["$HOME/has"],
    "quotes and spaces are both delimiters — the documented advisory miss (never over-report)");
  assert.deepEqual(pathTokens("node /a/x.js; rm -rf /b/y.js"), ["/a/x.js", "/b/y.js"], "shell metachars bound tokens");
  assert.deepEqual(pathTokens("claude-hook --config=$HOME/c.json"), ["$HOME/c.json"], "= bounds a token");
  assert.deepEqual(pathTokens("echo hello"), [], "portable strings yield nothing");
  assert.deepEqual(pathTokens("see https://x/y and /real/path"), ["/real/path"], "urls are excluded");
  assert.deepEqual(pathTokens("pre /a/one.sh && post /b/two.sh"), ["/a/one.sh", "/b/two.sh"], "two path tokens in one command");
  ok("pathTokens: whitespace + shell metachar bounds, quote-safe, url-excluded");

  // slotFindings: the closed slot list (D4) + env key-not-value discipline (D5)
  const settings = {
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "bash /home/a/hooks/a.sh" }, { type: "command", command: "bash $HOME/hooks/b.sh" }] }],
             PostToolUse: [{ hooks: [{ type: "prompt", prompt: "review /home/a/this-is-prose" }] }] },
    statusLine: { type: "command", command: "fish /home/a/status.fish" },
    apiKeyHelper: "/home/a/bin/key.sh",
    env: { CLAUDE_CONFIG: "/home/a/.claude-extra", ANTHROPIC_AUTH_TOKEN: "sk-secret" },
    modelPicker: { replaceBuiltInOptions: false, options: [] },
  };
  const sl = slotFindings(settings, null);
  const where = sl.findings.map(f => f.where);
  assert(where.includes("hooks.PreToolUse[0].hooks[0].command"), where.join());
  assert(where.includes("hooks.PreToolUse[0].hooks[1].command"), where.join());
  assert(where.includes("statusLine.command"), where.join());
  assert(where.includes("apiKeyHelper"), where.join());
  assert(where.includes("env.CLAUDE_CONFIG"), where.join());
  assert(!where.some(w => w.startsWith("hooks.PostToolUse")), "prompt-type hooks are not audited");
  assert.equal(sl.findings.find(f => f.where === "env.CLAUDE_CONFIG").token, null, "env findings never carry the value");
  assert(!JSON.stringify(sl.findings).includes("sk-secret"), "no secret value anywhere in findings");
  assert(!JSON.stringify(sl.findings).includes("/home/a/this-is-prose"), "prompt prose never audited");
  assert(sl.candidates.includes("/home/a/.claude-extra"), "env values still existence-check (bool only)");
  assert.equal(sl.findings.find(f => f.where === "apiKeyHelper").token, "/home/a/bin/key.sh", "non-env findings carry the token");
  ok("slotFindings: closed slot list, prompt prose skipped, env key-not-value discipline");

  // slotFindings: mcpServers slots — argv-form values, whole element is the token
  const servers = { fs: { command: "node", args: ["/home/a/servers/fs.js", "--fast"], cwd: "/home/a/work", env: { ROOT: "/home/a/root" } },
                    remote: { command: "npx", args: ["-y", "@x/remote"], type: "stdio" } };
  const m = slotFindings(null, servers);
  const mw = m.findings.map(f => f.where);
  assert(mw.includes("mcpServers.fs.args[0]"), mw.join());
  assert(mw.includes("mcpServers.fs.cwd"), mw.join());
  assert(mw.includes("mcpServers.fs.env.ROOT"), mw.join());
  assert(!mw.includes("mcpServers.fs.command"), "portable command yields nothing");
  assert(!mw.some(w => w.startsWith("mcpServers.remote")), "portable server yields nothing");
  assert.equal(m.findings.find(f => f.where === "mcpServers.fs.args[0]").token, "/home/a/servers/fs.js");
  assert.equal(m.findings.find(f => f.where === "mcpServers.fs.env.ROOT").token, null, "mcp env obeys the same discipline");
  ok("slotFindings: mcpServers command/args/cwd/env, argv-form whole-element tokens");

  // auditNote: one sentence, names the missing on the target, empty when clean
  const audit = { hooks: "stripped", findings: [
    { where: "hooks.PreToolUse[0].hooks[0].command", kind: "absolute", token: "/home/a/hooks/a.sh", srcExists: true, dstExists: false },
    { where: "env.CLAUDE_CONFIG", kind: "absolute", token: null, srcExists: false, dstExists: null },
    { where: "mcpServers.fs.args[0]", kind: "home", token: "~/servers/fs.js", srcExists: true, dstExists: null } ] };
  const note = auditNote(audit, "hub");
  assert(note.includes("hub"), note);
  assert(note.includes("/home/a/hooks/a.sh"), "names a missing path: " + note);
  assert(note.includes("env.CLAUDE_CONFIG"), "names the env key without its value: " + note);
  assert(!note.includes("sk-secret"), "note never shows env values");
  assert.equal(auditNote({ hooks: "stripped", findings: [] }, "hub"), "", "no findings -> empty note");
  const unkOnly = auditNote({ hooks: "carried", findings: [{ where: "env.FOO", kind: "var", token: null, srcExists: null, dstExists: null }] }, "hub");
  assert(unkOnly.includes("1 carried path") && unkOnly.includes("unknown"), "unknown-only findings still get a sentence: " + unkOnly);
  const two = auditNote({ hooks: "carried", findings: [
    { where: "hooks.X[0].hooks[0].command#2", kind: "absolute", token: "/b/t", srcExists: true, dstExists: false },
    { where: "hooks.X[0].hooks[0].command", kind: "absolute", token: "/a/o", srcExists: true, dstExists: false }] }, "hub");
  assert(two.includes("2 will not resolve on hub"), "multi-token labels ride the where: " + two);
  ok("auditNote: one sentence, target-named, env-safe, empty when clean");
}

// --- T2: existence batch (checkPaths) — three states, zero-exec on empty ---
{
  const prov = await import("./providers.js");
  fs.mkdirSync(A + "/real", { recursive: true });
  fs.writeFileSync(A + "/real/x.sh", "#!/bin/sh\n");
  const r = await prov.checkPaths("A", ["~/real/x.sh", "~/gone/y.sh"]);
  assert.deepEqual(r, [true, false], "~ expands against THAT machine's home: " + JSON.stringify(r));
  assert.deepEqual(await prov.checkPaths("A", []), [], "no candidates -> no exec at all");
  const unk = await prov.checkPaths("no-such-machine", ["/x"]);
  assert.deepEqual(unk, [null], "unreachable machine -> null (unknown), never a throw");
  const mix = await prov.checkPaths("A", ["$CLAUDE_PROJECT_DIR/x.sh", A + "/real/x.sh"]);
  assert.deepEqual(mix, [null, true], "var-kind stays indeterminate (never a literal-$ test); absolute checks literally");
  ok("checkPaths: batched per machine, three states, ~ expansion, var stays null");
}

// --- T3: hooks carry policy — gate, strip, audit out-param, injectable store ---
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  fs.mkdirSync(A + "/.claude", { recursive: true });
  fs.mkdirSync(A + "/hooks", { recursive: true });
  fs.writeFileSync(A + "/hooks/x.sh", "#!/bin/sh\n");

  // the pure gate (D2): deliberately NOT mcpContext's src ?? dst — null src
  // (the move flow's local normalization) onto a remote IS cross
  assert.equal(prov.hooksState("B", "A", false), "stripped");
  assert.equal(prov.hooksState("B", "A", true), "carried");
  assert.equal(prov.hooksState("A", "A", true), "same-machine");
  assert.equal(prov.hooksState("B", null, true), "carried");
  assert.equal(prov.hooksState("B", null, false), "stripped");
  ok("hooksState: cross gate + per-target flag, null src onto remote is cross");

  const card = { name: "Rig Hooks", current: true, settings: {
    env: { ANTHROPIC_AUTH_TOKEN: "sk-rig", CLAUDE_CONFIG: A + "/extra" },
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "bash ~/hooks/x.sh" }] }] },
    statusLine: { type: "command", command: A + "/hooks/x.sh" },
  } };
  const settingsOf = async argv => {
    const m = String(argv[argv.length - 1]).match(/cat (\S+)/);
    assert.ok(m, "handoff form carries a RAM file: " + argv[argv.length - 1].slice(0, 120));
    const blob = JSON.parse(await herdr.readTextFile(m[1]));
    fs.rmSync(m[1], { force: true }); // read-then-rm: the rig never runs the script, so sweep the 0600 file itself (N6)
    return blob;
  };

  // cross, default off: the launched blob has NO hooks; stripped hooks do not
  // travel, so per "audit what travels" they make no findings here — the
  // dialog preview (carryPreview) is where hook paths get named pre-toggle
  fs.rmSync(A + "/.claude/settings.json", { force: true });
  const infoOff = {};
  const argvOff = await prov.launchArgv(card, [], "B", "claude", "A", infoOff);
  const offBlob = await settingsOf(argvOff);
  assert.equal(offBlob.hooks, undefined, "default strip: no hooks key rides the launch");
  assert.equal(offBlob.statusLine.command, A + "/hooks/x.sh", "non-hook slots still travel (audit-only by ruling)");
  assert.equal(infoOff.audit.hooks, "stripped");
  const offFinds = infoOff.audit.findings;
  assert(!offFinds.some(f => f.where.startsWith("hooks.")), "stripped hooks make no findings: " + JSON.stringify(offFinds));
  assert(offFinds.some(f => f.where === "statusLine.command" && f.srcExists === true));
  assert(offFinds.some(f => f.where === "env.CLAUDE_CONFIG" && f.token === null), "env: key named, value withheld");
  assert(!JSON.stringify(infoOff.audit).includes("sk-rig"), "the token never lands in the audit");
  assert.equal(infoOff.audit.counts.total, 2, "statusLine + env only — stripped hooks name nothing (W-cover, real count)");
  ok("launch audit (off): hooks stripped and unnamed, travel slots named, env discipline holds");

  // cross, switch on: hooks ride again — and now the ~ finding names both ends
  herdr.setShared("provider-menu.hooks", { B: true });
  const infoOn = {};
  const argvOn = await prov.launchArgv(card, [], "B", "claude", "A", infoOn);
  const onBlob = await settingsOf(argvOn);
  assert.ok(onBlob.hooks && onBlob.hooks.PreToolUse, "opt-in carry: hooks ride the launch");
  assert.equal(infoOn.audit.hooks, "carried");
  const hookFind = infoOn.audit.findings.find(f => f.where.startsWith("hooks.PreToolUse"));
  assert(hookFind, "carried hooks are audited: " + JSON.stringify(infoOn.audit));
  assert.equal(hookFind.srcExists, true, "~/hooks/x.sh exists in homeA");
  assert.equal(hookFind.dstExists, false, "and not in homeB — the load-bearing fact");
  herdr.setShared("provider-menu.hooks", {});

  // same-machine: never stripped, never audited
  const infoSame = {};
  const argvSame = await prov.launchArgv(card, [], "A", "claude", "A", infoSame);
  const sameBlob = await settingsOf(argvSame);
  assert.ok(sameBlob.hooks && sameBlob.hooks.PreToolUse, "same machine keeps hooks");
  assert.equal(infoSame.audit.hooks, "same-machine");
  assert.deepEqual(infoSame.audit.findings, [], "same machine: zero findings, zero execs");
  ok("launch audit (on/same): opt-in carries, same-machine untouched");

  // codex leg: cross audit exists, no hooks key (no such concept), mcp findings only
  const infoCx = {};
  const codexCard = { name: "Rig Cx", current: false, key: "sk-t", toml: { model: "'m'" }, table: { name: "'p'", base_url: "'https://x'" } };
  await prov.launchArgv(codexCard, [], "B", "codex", "A", infoCx);
  assert(infoCx.audit, "codex cross launch emits an audit");
  assert.equal(infoCx.audit.hooks, undefined, "codex has no hooks field");
  assert.deepEqual(infoCx.audit.findings, [], "no MCP switch on -> nothing carries -> nothing to name");
  ok("codex cross audit: emitted, hooks-free, empty without a carry");

  // W1: a hooks-less card cross launch labels the audit "absent", not "stripped"
  const bare = { name: "Rig Bare", current: true, settings: { env: { ANTHROPIC_AUTH_TOKEN: "sk-rig2" } } };
  const infoBare = {};
  const argvBare = await prov.launchArgv(bare, [], "B", "claude", "A", infoBare);
  await settingsOf(argvBare);
  assert.equal(infoBare.audit.hooks, "absent", "no hooks in the blob -> absent, no false strip credit");
  assert.deepEqual(infoBare.audit.findings, []);
  assert.equal(prov.auditNote(infoBare.audit, "B"), "", "absent + no findings -> empty note");
  ok("audit (absent): a hooks-less cross launch says absent, strip says nothing");

  // W2: launchSettings itself is untouched by the policy — the strip lives only in launch (D2 seam)
  const ls = prov.launchSettings(card, null);
  assert.ok(ls.hooks && ls.hooks.PreToolUse, "launchSettings output keeps hooks; the delete happens in launch only");
  ok("launchSettings: pure of the policy (D2 seam pinned directly)");
}

// --- T4 providers side: carryPreview (dialog projection) + launchAudit (borrow line) ---
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  const { spawnSync } = await import("node:child_process");

  // seed a minimal cc-switch db on A (the mod's readonly queries are the contract:
  // providers(name, category, settings_config, meta, is_current, sort_index, app_type),
  // settings(key, value), mcp_servers(name, server_config, enabled_claude, enabled_codex))
  fs.mkdirSync(A + "/.cc-switch", { recursive: true });
  const DB = A + "/.cc-switch/cc-switch.db";
  fs.rmSync(DB, { force: true });
  const sql = `CREATE TABLE providers (name TEXT, category TEXT, settings_config TEXT, meta TEXT, is_current INTEGER, sort_index INTEGER, app_type TEXT);
CREATE TABLE settings (key TEXT, value TEXT);
CREATE TABLE mcp_servers (name TEXT, server_config TEXT, enabled_claude INTEGER, enabled_codex INTEGER);
INSERT INTO providers VALUES ('Rig A', 'custom', '${JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: "sk-a", CLAUDE_CONFIG: "~/extra-a" }, hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "bash ~/hooks/x.sh" }] }] } }).replace(/'/g, "''")}', '{}', 1, 0, 'claude');
INSERT INTO providers VALUES ('Rig B', 'custom', '${JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: "sk-b" } }).replace(/'/g, "''")}', '{}', 0, 1, 'claude');
INSERT INTO providers VALUES ('Rig C', 'custom', '${JSON.stringify({ auth: { OPENAI_API_KEY: "sk-c" }, config: "model_provider = \"rig\"\n[model_providers.rig]\nbase_url = \"https://rig.example/v1\"\nwire_api = \"responses\"\n" }).replace(/'/g, "''")}', '{}', 1, 0, 'codex');
INSERT INTO mcp_servers VALUES ('fs', '${JSON.stringify({ command: "node", args: ["~/servers/fs.js"] }).replace(/'/g, "''")}', 1, 0);
INSERT INTO mcp_servers VALUES ('chat', '${JSON.stringify({ command: "python", args: ["~/servers/chat.py"] }).replace(/'/g, "''")}', 0, 1);`;
  const seed = spawnSync("sqlite3", [DB, sql]);
  assert.equal(seed.status, 0, "seed db: " + seed.stderr);
  // the preview's hooks fixture lives here (round-1 review N4: not an earlier group's residue)
  fs.mkdirSync(A + "/hooks", { recursive: true });
  fs.writeFileSync(A + "/hooks/x.sh", "exit 0\n");
  fs.mkdirSync(L + "/hooks", { recursive: true });
  fs.writeFileSync(L + "/hooks/x.sh", "exit 0\n");
  // the same db on the local home — the ""-spelled source (shared(SRC)'s local
  // spelling, round-1 review W2) must read it through the same queries
  fs.mkdirSync(L + "/.cc-switch", { recursive: true });
  fs.rmSync(L + "/.cc-switch/cc-switch.db", { force: true });
  const seedLocal = spawnSync("sqlite3", [L + "/.cc-switch/cc-switch.db", sql]);
  assert.equal(seedLocal.status, 0, "seed local db: " + seedLocal.stderr);

  assert.equal(await prov.carryPreview("A", "A", "claude"), null, "same machine: nothing to project");
  const pv = await prov.carryPreview("A", "B", "claude");
  assert.equal(pv.cards, 2, "both launchable cards counted");
  assert.equal(pv.withHooks, 1, "one card carries hooks");
  assert.equal(pv.mcpCount, 1, "the enabled carried server counted");
  assert.equal(pv.mcpFindings, 1, "the carried set's own findings counted (the conditional clause's J)");
  const ws = pv.findings.map(f => f.where);
  assert(ws.some(w => w.startsWith("Rig A · hooks.PreToolUse")), ws.join(" | "));
  assert(ws.some(w => w === "Rig A · env.CLAUDE_CONFIG"), "blob env slot rides the preview");
  assert(ws.some(w => w === "carried mcp · mcpServers.fs.args[0]"), ws.join(" | "));
  const hookPv = pv.findings.find(f => f.where.startsWith("Rig A · hooks"));
  assert.equal(hookPv.srcExists, true, "~/hooks/x.sh exists in homeA");
  assert.equal(hookPv.dstExists, false, "and not in homeB — the preview names it pre-toggle");
  assert(!JSON.stringify(pv).includes("sk-a") && !JSON.stringify(pv).includes("sk-b"), "no tokens in the projection");
  ok("carryPreview: cards+hooks+mcp aggregate, both ends checked, display labels, env-safe");

  // D8: the summary line's mcp clause words itself by the target's switch state
  assert.equal(prov.mcpPreviewWords(0, 0, true), "", "nothing would carry: empty clause");
  assert.equal(prov.mcpPreviewWords(1, 2, true), ", 1 carried MCP server", "definite when on, singular");
  assert.equal(prov.mcpPreviewWords(2, 3, false), ", and with mcp on it would carry 2 MCP servers, 3 path findings", "conditional when off");
  assert.equal(prov.mcpPreviewWords(1, 1, false), ", and with mcp on it would carry 1 MCP server, 1 path finding", "singular finding");
  ok("mcpPreviewWords: switch-state wording per D8");

  // the panel stores the local machine as "" in shared(SRC) — the preview must
  // read it the way the launch does (round-1 review W2), not fail the exec contract
  const pvLocal = await prov.carryPreview("", "B", "claude");
  assert.equal(JSON.stringify(pvLocal.findings), JSON.stringify(pv.findings), 'src "" reads the local machine like the launch path');
  ok("carryPreview: local-spelled source normalizes");

  // codex leg across (round-1 review: only the same-machine null had been observed)
  const pvCodex = await prov.carryPreview("A", "B", "codex");
  assert.equal(pvCodex.cards, 1, "the codex card counted");
  assert.equal(pvCodex.withHooks, 0, "codex cards carry no hook slots");
  assert.equal(pvCodex.mcpCount, 1, "the codex-enabled carried server counted");
  assert(pvCodex.findings.every(f => f.where.startsWith("carried mcp · ")), "codex findings come from the carried set alone");
  assert(!JSON.stringify(pvCodex).includes("sk-c"), "no codex tokens in the projection");
  ok("carryPreview: codex leg across (carried set only)");

  // a dead source machine throws — the dialog renders that honestly (never silence)
  await assert.rejects(() => prov.carryPreview("nope", "B", "claude"), /unknown machine nope/, "read failure throws, dialog renders it");
  ok("carryPreview: read failure is a throw, not a silent empty");

  // the dst leg spells local as "" too (space machine) — existence must resolve, not degrade (round-2 W2)
  const pvDstLocal = await prov.carryPreview("A", "", "claude");
  const hookLocal = pvDstLocal.findings.find(f => f.where.startsWith("Rig A · hooks"));
  assert.equal(hookLocal.dstExists, true, "~/hooks/x.sh exists locally: dst '' resolves like the launch's null");
  assert(pvDstLocal.findings.every(f => f.dstExists !== null), "no dst unknowns left in the local-spelled preview");
  const cpSpell = await prov.checkPaths("", ["/etc/hosts", "/nonexistent-herdr-x"]);
  assert.deepEqual(cpSpell, await prov.checkPaths(null, ["/etc/hosts", "/nonexistent-herdr-x"]), 'checkPaths: "" and null are the same machine');
  ok("checkPaths/carryPreview: local-spelled target resolves");

  // launchAudit's codex branch mirrors the codex launch payload (round-2 nit)
  const codexCard = (await prov.readProviders("A", "codex")).find(c => c.name === "Rig C");
  const laCodex = await prov.launchAudit(codexCard, "B", "A", "codex");
  assert.equal("hooks" in laCodex, false, "codex audit carries no hooks field");
  assert(laCodex.findings.every(f => f.where.startsWith("mcpServers.")), "codex borrow line names the carried set alone");
  assert.equal(await prov.launchAudit(codexCard, "A", "A", "codex"), null, "codex same machine: null");
  ok("launchAudit: codex branch pinned");

  // launchAudit mirrors the launch's info.audit for the same pair (borrow line)
  const cards = await prov.readProviders("A", "claude");
  const hooked = cards.find(c => c.name === "Rig A");
  herdr.setShared("provider-menu.hooks", {});
  const laOff = await prov.launchAudit(hooked, "B", "A", "claude");
  assert.equal(laOff.hooks, "stripped");
  assert(!laOff.findings.some(f => f.where.startsWith("hooks.")), "stripped hooks make no borrow-line findings");
  assert.equal(laOff.findings.some(f => f.where === "env.CLAUDE_CONFIG"), true);
  herdr.setShared("provider-menu.hooks", { B: true });
  const laOn = await prov.launchAudit(hooked, "B", "A", "claude");
  assert.equal(laOn.hooks, "carried");
  assert(laOn.findings.some(f => f.where.startsWith("hooks.")), "carried hooks are named pre-launch");
  herdr.setShared("provider-menu.hooks", {});
  assert.equal(await prov.launchAudit(hooked, "A", "A", "claude"), null, "same machine: null (no line to render)");
  ok("launchAudit: policy-aware per-provider audit, null on same machine");
}

// --- installer (sheet-compat T2): p1-install.sh against both factory shapes ---
{
  const { spawnSync } = await import("node:child_process");
  const REPO = ROOT + "/../..";
  const FACTORY = {
    sheet: { id: "root", type: "row", children: [
      { id: "sidebar", type: "column", children: [
        { id: "sidebar-top", type: "block", size: { px: 46 }, content: { mod: "sheet-side" } },
        { id: "spaces", type: "block", size: { weight: 1 }, content: { mod: "sheet-side" } },
        { id: "sidebar-footer", type: "block", size: { px: 32 }, content: { mod: "sheet-side" } } ] },
      { id: "work", type: "column", children: [
        { id: "tabs", type: "block", size: { px: 46 }, content: { mod: "sheet-tabs" } },
        { id: "work-body", type: "row", children: [
          { id: "sheet", type: "row", children: [
            { id: "main", type: "block" },
            { id: "panel", type: "column", children: [
              { id: "panel-body", type: "stack", children: [ { id: "files", type: "block", content: { mod: "files" } } ] } ] } ] } ] } ] } ] },
    tabs: { id: "root", type: "row", children: [
      { id: "work", type: "column", children: [
        { id: "tabs", type: "block", size: { px: 42 }, content: { mod: "tabs" } },
        { id: "inner", type: "row", padding: 10, gap: 6, children: [ { id: "main", type: "block" } ] } ] } ] },
  };
  const seedHome = (name, factory) => {
    const home = ROOT + "/homeInst-" + name;
    fs.rmSync(home, { recursive: true, force: true });
    fs.mkdirSync(home + "/layouts", { recursive: true });
    fs.writeFileSync(home + "/layouts/main.json", JSON.stringify(factory));
    fs.writeFileSync(home + "/installed.json", JSON.stringify({ "layout:main": { json: "fp-" + name, json_ordered: "x" } }));
    fs.writeFileSync(home + "/shared.json", JSON.stringify({ layout: "main" }));
    fs.writeFileSync(home + "/keys.json", JSON.stringify({}));
    return home;
  };
  const install = (home) => spawnSync("sh", [REPO + "/scripts/p1-install.sh"], {
    env: { ...process.env, HERDR_APP_HOME: home, USER: "rigger" }, encoding: "utf8" });

  // sheet shape: the bar wraps in place, the panel docks at the root (T3 spike decision)
  const homeS = seedHome("sheet", FACTORY.sheet);
  const runS = install(homeS);
  assert.equal(runS.status, 0, "installer exits 0 on a sheet factory: " + ((runS.stderr || "") + (runS.stdout || "")).slice(-200));
  const cloneS = JSON.parse(fs.readFileSync(homeS + "/layouts/main-rigger.json"));
  const work = cloneS.children.find(c => c.id === "work");
  const row = work.children[0];
  assert.equal(row.id, "tabs-row");
  assert.equal(row.size.px, 46);
  assert.equal(row.children[0].content.mod, "provider-menu-tabs");
  assert.deepEqual(row.children[0].size, { weight: 1 });
  assert.equal(row.children[1].content.props.role, "toggle");
  assert.equal(work.children[1].id, "work-body", "work-body untouched after the bar");
  assert.equal(cloneS.children.length, 3, "panel docked as a third root column");
  assert.equal(cloneS.children[2].content.mod, "provider-menu");
  assert.equal(cloneS.cloned_from.name, "main");
  assert.equal(cloneS.cloned_from.base_fp, "fp-sheet");
  assert(fs.existsSync(homeS + "/mods/provider-menu-tabs/main.js"), "sheet fork copied");
  assert(fs.existsSync(homeS + "/mods/my-tabs/main.js"), "tabs fork copied too — both install unconditionally");
  ok("installer (sheet factory): in-place bar wrap, root dock, lineage stamped, both forks carried");

  // tabs shape: the v0.6 behavior unchanged
  const homeT = seedHome("tabs", FACTORY.tabs);
  const runT = install(homeT);
  assert.equal(runT.status, 0, "installer exits 0 on a tabs factory");
  const cloneT = JSON.parse(fs.readFileSync(homeT + "/layouts/main-rigger.json"));
  const shell = cloneT.children.find(c => c.id === "shell");
  assert(shell, "tabs factory clone keeps the shell wrapper");
  assert.equal(shell.children[0].children[0].content.mod, "my-tabs");
  assert.equal(shell.children[1].children[1].content.mod, "provider-menu");
  assert.equal(shell.children[1].padding, 10, "the inner row's padding is carried onto the body");
  assert.equal(shell.children[1].gap, 6, "the inner row's gap is carried onto the body");
  assert.equal(cloneT.cloned_from.base_fp, "fp-tabs");
  ok("installer (tabs factory): v0.6 shell-wrap behavior unchanged, padding/gap carried");

  // hand-made sheet-shape personal layout: walked per-block (D5) — the stock
  // sheet bar becomes provider-menu-tabs, panel docks, pill wraps
  fs.writeFileSync(homeS + "/layouts/side.json", JSON.stringify({ id: "root", type: "row", children: [
    { id: "bar", type: "block", size: { px: 46 }, content: { mod: "sheet-tabs" } },
    { id: "m", type: "block" } ] }));
  // hand-made plain-tabs personal layout: walked per-block (D5) — stock tabs becomes my-tabs
  fs.writeFileSync(homeT + "/layouts/plain.json", JSON.stringify({ id: "root", type: "row", children: [
    { id: "bar", type: "block", size: { px: 42 }, content: { mod: "tabs" } },
    { id: "m", type: "block" } ] }));

  // wire the hand-made layouts (re-run walks every personal layout)
  const runW = install(homeS);
  assert.equal(runW.status, 0, "sheet re-run exits 0");
  const side = JSON.parse(fs.readFileSync(homeS + "/layouts/side.json"));
  assert.equal(side.children[0].id, "tabs-row", "the walked sheet fork is pill-wrapped in place");
  assert.equal(side.children[0].children[0].content.mod, "provider-menu-tabs", "sheet bar walked to the sheet fork");
  assert.equal(side.children[0].children[1].content.props.role, "toggle");
  assert.equal(side.children[1].id, "m", "the layout's own blocks stay put");
  assert.equal(side.children[2].content.mod, "provider-menu", "panel docked into the hand-made sheet layout");
  const runW2 = install(homeT);
  assert.equal(runW2.status, 0, "tabs re-run exits 0");
  const plain = JSON.parse(fs.readFileSync(homeT + "/layouts/plain.json"));
  assert.equal(plain.children[0].id, "tabs-row", "plain tabs bar pill-wrapped");
  assert.equal(plain.children[0].children[0].content.mod, "my-tabs", "plain tabs bar walked to the tabs fork (D5, existing mechanic)");
  ok("installer (walk): per-block wiring on hand-made layouts of both generations");

  // drift detail: bump the factory fp and add a mod — the fold must name the gain,
  // the guidance sentences must print, and the clone file must stay byte-identical
  const cloneBytesBefore = fs.readFileSync(homeS + "/layouts/main-rigger.json");
  fs.writeFileSync(homeS + "/installed.json", JSON.stringify({ "layout:main": { json: "fp-changed", json_ordered: "x" } }));
  const grown = JSON.parse(fs.readFileSync(homeS + "/layouts/main.json"));
  grown.children[1].children[1].children[0].children.push({ id: "toast", type: "block", content: { mod: "toast" } });
  fs.writeFileSync(homeS + "/layouts/main.json", JSON.stringify(grown));
  const runS2 = install(homeS);
  assert.equal(runS2.status, 0, "drift re-run exits 0");
  assert(/factory gained: toast/.test(runS2.stdout), "fp mismatch names the gained mod via the fold");
  assert(/changed since your clone was built/.test(runS2.stdout), "drift sentence present");
  assert(/yours keeps working/.test(runS2.stdout), "guidance sentence one: keeps working");
  assert(/to adopt the new factory shape: delete .* and run this script again/.test(runS2.stdout), "guidance sentence two: the re-base path");
  assert(fs.readFileSync(homeS + "/layouts/main-rigger.json").equals(cloneBytesBefore), "the clone file is byte-identical after a drift re-run — no shape conversion, ever");
  ok("installer (drift): fold names the gain, guidance sentences print, clone untouched");

  // unreadable factory main: the honest downgrade (§7/§5 sensor contract) —
  // the sentence prints, no clone is created, and the walk still wires the
  // personal layouts (old shape assumed)
  const seedBare = (name, mainContent) => {
    const home = ROOT + "/homeInst-" + name;
    fs.rmSync(home, { recursive: true, force: true });
    fs.mkdirSync(home + "/layouts", { recursive: true });
    if (mainContent !== null) fs.writeFileSync(home + "/layouts/main.json", mainContent);
    fs.writeFileSync(home + "/shared.json", JSON.stringify({ layout: "main" }));
    fs.writeFileSync(home + "/keys.json", JSON.stringify({}));
    fs.writeFileSync(home + "/layouts/plain.json", JSON.stringify({ id: "root", type: "row", children: [
      { id: "bar", type: "block", size: { px: 42 }, content: { mod: "tabs" } },
      { id: "m", type: "block" } ] }));
    return home;
  };
  for (const [name, content] of [["nomain", null], ["badmain", "{ not json"]]) {
    const homeX = seedBare(name, content);
    const runX = install(homeX);
    assert.equal(runX.status, 0, `installer exits 0 without a readable factory main (${name}): ` + ((runX.stderr || "") + (runX.stdout || "")).slice(-200));
    assert(/cannot read the shipped main; assuming the pre-0\.1\.20 shape/.test(runX.stdout), "the honest downgrade sentence prints");
    assert(!fs.existsSync(homeX + "/layouts/main-rigger.json"), "no clone is created from an unreadable factory main");
    const walked = JSON.parse(fs.readFileSync(homeX + "/layouts/plain.json"));
    assert.equal(walked.children[0].children[0].content.mod, "my-tabs", "the personal layout is still walked (old shape assumed)");
    fs.rmSync(homeX, { recursive: true, force: true });
  }
  ok("installer (unreadable factory main): honest sentence, no clone, walk still runs — missing and invalid both");

  fs.rmSync(homeS, { recursive: true, force: true });
  fs.rmSync(homeT, { recursive: true, force: true });
}
