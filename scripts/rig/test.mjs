// T12 rig — two fake machines (homes A and B), real shells underneath.
// Self-syncing: it copies the LIVE mod sources in before testing, so it can
// never drift from them, and asserts the agent-menu twin of providers.js is
// byte-identical (AC7). Run from anywhere: node scripts/rig/test.mjs
// (no install needed — the herdr shim is vendored under node_modules/).
import fs from "node:fs";
process.env.HERDR_RIG_STRIP_LOCAL_BIN = "1"; // the dev machine's own magpie must not answer `command -v` inside the tests
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert";
import { exec, HOMES } from "herdr";
import { spawnSync } from "node:child_process";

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
  slugOf, newId, MARKER,
  buildManifest, markerManifest, readMarker, writeMarker, targetGate,
  transferPlan, runTransfer, targetPlatform, excludedPresent, defaultPrompt,
  planWantsPack, verifyCopied, readGitBranch, countDrift, packPath, cleanupPacks, splitText,
} = await import("./migrate.js");
const prov = await import("./providers.js");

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
    assert(a.includes('"new-menu"') && b.includes('"agent-menu"'), "the overlay line is the tab-new target");
    const strip = l => l.replace(/new-menu|agent-menu/, "MENU").trim();
    assert.equal(strip(a), strip(b), "the overlay line differs only in the overlay target (rest of line equal)");
    // The declared delta (2026-12-08): the fork = the factory sheet-tabs +
    // the overlay target swap + the Providers button — these exact added
    // lines and three substituted panelButton lines, nothing else. Any
    // other drift from the factory fails the pin (re-port discipline).
    const DELTA = [
      "// The docked provider panel in the shown layout (ours, not the toggle pill):",
      "// the Providers button shows only when the layout mounts it, active while",
      "// the node is visible — the layout node's own hidden flag is the state, the",
      "// same node the panel's close button hides.",
      "function findPm(n) {",
      "  if (n?.content?.mod === \"provider-menu\" && n.content.props?.role !== \"toggle\") return n;",
      "  for (const c of n?.children ?? []) { const hit = findPm(c); if (hit) return hit; }",
      "  return null;",
      "}",
      "",
      "    const pm = findPm(root);",
      "        .when(Boolean(pm), el => el.child(panelButton(\"providers\", \"Providers\", \"mods/provider-menu-tabs/providers.svg\", pm)))",
    ];
    const SUBS = [
      ["        .child(button(\"tab-new\", svg(\"mods/workspace-chrome/plus.svg\").size(15), \"New tab\", () => openOverlay({ mod: \"new-menu\", kind: \"popup\", width: 250, height: 512 }))))",
       "        .child(button(\"tab-new\", svg(\"mods/workspace-chrome/plus.svg\").size(15), \"New tab\", () => openOverlay({ mod: \"agent-menu\", kind: \"popup\", width: 250, height: 512 }))))"],
      ["    const panelButton = (id, label, icon) => {",
       "    const panelButton = (id, label, icon, pmNode) => {"],
      ["      const on = panel && !panel.hidden && body?.active === id;",
       "      const on = pmNode ? Boolean(!pmNode.hidden) : (panel && !panel.hidden && body?.active === id);"],
      ["        .on_click((_e, cx) => this.choosePanel(space, on ? null : id, cx)).child(svg(icon).size(14)).when(panelLabels, el => el.child(label));",
       "        .on_click((_e, cx) => pmNode ? run(\"layout.toggle\", { id: pmNode.id }) : this.choosePanel(space, on ? null : id, cx)).child(svg(icon).size(14)).when(panelLabels, el => el.child(label));"],
    ];
    const A = String(fs.readFileSync(UP + "/sheet-tabs/main.js")).split("\n");
    const B = String(fs.readFileSync(pmt)).split("\n");
    let i = 0, j = 0;
    const used = new Set(), subs = new Set();
    while (i < A.length && j < B.length) {
      if (A[i] === B[j]) { i++; j++; continue; }
      const di = DELTA.findIndex((d, k) => !used.has(k) && d === B[j]);
      if (di >= 0) { used.add(di); j++; continue; }
      const si = SUBS.findIndex(([f, g], k) => !subs.has(k) && f === A[i] && g === B[j]);
      if (si >= 0) { subs.add(si); i++; j++; continue; }
      break;
    }
    assert.equal(i, A.length, `fork pin: factory line ${i} not matched in the fork: ${JSON.stringify(A[i])}`);
    assert.equal(j, B.length, `fork pin: unexpected fork line ${j}: ${JSON.stringify(B[j])}`);
    assert.equal(used.size, DELTA.length, "fork pin: not every declared delta line was found");
    assert.equal(subs.size, SUBS.length, "fork pin: not every declared substitution was found");
    ok("fork pin: provider-menu-tabs = factory sheet-tabs + overlay target + the Providers button delta (12 added, 4 substituted lines)");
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
assert.deepEqual(prov.HARNESS.claude.migrate.resumeArgs("U", ""), ["--resume", "U", "continue"]);
assert.deepEqual(prov.HARNESS.codex.migrate.resumeArgs("U", "hi there"), ["resume", "U", "hi there"]);
assert.deepEqual(prov.HARNESS.grok.migrate.resumeArgs("U", ""), ["--resume", "U", "continue"]);
assert.deepEqual(prov.HARNESS.pi.migrate.resumeArgs("/tmp/s.jsonl", "hi"), ["--session", "/tmp/s.jsonl", "hi"]);
ok("resumeArgs shapes");

// --- session discovery ----------------------------------------------------
const WS = `${ROOT}/wsA`; // source workspace, absolute, machine A via HOME trick
// findClaudeSession uses $HOME on the machine — point A's home fixtures there.
fs.mkdirSync(A + "/.claude/projects/" + slugOf(WS) + "", { recursive: true });
fs.writeFileSync(A + "/.claude/projects/" + slugOf(WS) + "/old.jsonl", '{"old":1}\n');
fs.writeFileSync(A + "/.claude/projects/" + slugOf(WS) + "/live.jsonl", '{"live":1}\n');
fs.utimesSync(A + "/.claude/projects/" + slugOf(WS) + "/old.jsonl", new Date(0), new Date(0));
{
  const s = await prov.HARNESS.claude.migrate.find("A", WS);
  assert.equal(s.uuid, "live");
  assert.equal(s.side, false);
  assert.ok(s.dir.includes(".claude/projects/" + slugOf(WS) + ""));
  ok("findClaudeSession newest jsonl");
}
fs.mkdirSync(A + "/.claude/projects/" + slugOf(WS) + "/live", { recursive: true });
fs.writeFileSync(A + "/.claude/projects/" + slugOf(WS) + "/live/ckpt.json", "{}");
{
  const s = await prov.HARNESS.claude.migrate.find("A", WS);
  assert.equal(s.side, true);
  ok("findClaudeSession side dir detected");
}

fs.mkdirSync(A + "/.codex/sessions/2026/11/24", { recursive: true });
const codexMeta = JSON.stringify({ timestamp: "t", type: "session_meta", payload: { session_id: "cx1", cwd: WS, runtime_workspace_roots: [WS] } });
fs.writeFileSync(A + "/.codex/sessions/2026/11/24/rollout-a.jsonl", codexMeta + "\n{}\n");
fs.writeFileSync(A + "/.codex/sessions/2026/11/24/rollout-b.jsonl", JSON.stringify({ payload: { cwd: "/elsewhere" } }) + "\n");
fs.utimesSync(A + "/.codex/sessions/2026/11/24/rollout-b.jsonl", new Date(), new Date());
{
  const s = await prov.HARNESS.codex.migrate.find("A", WS);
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
  await prov.HARNESS.claude.migrate.place("A", await prov.HARNESS.claude.migrate.find("A", WS), "B", DST);
  const f = B + "/.claude/projects/" + slugOf(DST) + "/live.jsonl";
  assert.equal(fs.readFileSync(f, "utf8"), '{"live":1}\n');
  assert.equal(fs.readFileSync(B + "/.claude/projects/" + slugOf(DST) + "/live/ckpt.json", "utf8"), "{}");
  ok("claude session + side dir placed under target slug");
}
{
  const id = await prov.HARNESS.codex.migrate.place("A", await prov.HARNESS.codex.migrate.find("A", WS), "B", DST);
  const text = fs.readFileSync(B + "/.codex/sessions/2026/11/24/rollout-a.jsonl", "utf8");
  const head = JSON.parse(text.split("\n")[0]);
  assert.equal(head.payload.cwd, DST);
  assert.deepEqual(head.payload.runtime_workspace_roots, [DST]);
  assert.equal(head.payload.session_id, "cx1");
  assert.ok(text.endsWith("\n{}\n"));
  assert.equal(id, "cx1");
  assert.deepEqual(prov.HARNESS.codex.migrate.resumeArgs(id, "continue"), ["resume", "cx1", "continue"]);
  ok("codex rollout recoded (cwd/roots), rest intact; session id threaded to resume argv");
}
{
  const rec = prov.recodeCodexMeta('{"payload":{"cwd":"/a","keep":1}}\nline2\n', "/b");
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
  try { await prov.HARNESS.codex.migrate.place("A", { rel: "./2026/11/24/rollout-noid.jsonl" }, "B", DST); }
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
  await assert.rejects(() => prov.launchArgv(ROWPTR, [], "B", "codex", "A", {}), /dangle|悬空|cross-machine/);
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
  await prov.HARNESS.codex.migrate.place("A", { rel: "./2026/11/24/rollout-cjk.jsonl" }, "B", DST);
  const landed = fs.readFileSync(B + "/.codex/sessions/2026/11/24/rollout-cjk.jsonl", "utf8");
  assert.equal(landed, prov.recodeCodexMeta(rollout, DST), "the rollout lands byte for byte, recoded as before");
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
    const m = String(argv[argv.length - 1]).match(/cat '([^']+)'/);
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

// --- official-cards launch fixtures (shared by the pre-round account-dir pin
// below and the AC pin section at the end). The account-dir resolution happens
// at LAUNCH time on the launch machine, so the fixture files must exist before
// the first account-dir launch — hoisted here from the AC section, which keeps
// every assertion unchanged. The fixtures ARE the four-shape matrix of
// contract 7 (docs/official-cards-fix.blueprint.md): ① K1 (dir has login),
// ② K5 (dir w/o login, default slot IS the key), ③ K6 (dir w/o login, foreign
// default slot), ④ K2/K3/K4 (account not on the machine, three refusals).
// cc-switch's binding key shape (identity.rs:36-38):
// "<accountUuid>:<organizationUuid>". local_ids are 32 lowercase hex
// (layout.rs:83-93 new_local_id; valid_local_id).
const K1 = "11111111-2222-3333-4444-555555555555:66666666-7777-8888-9999-000000000000"; // AC1 shape ①
const K2 = "22222222-3333-4444-5555-666666666666:77777777-8888-9999-0000-111111111111"; // AC2 key absent from the table
const K3 = "33333333-4444-5555-6666-777777777777:88888888-9999-0000-1111-222222222222"; // AC2 local_id not 32-hex
const K4 = "44444444-5555-6666-7777-888888888888:99999999-0000-1111-2222-333333333333"; // AC2 resolved dir missing
const K5 = "55555555-6666-7777-8888-999999999999:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"; // AC3 shape ②
const K6 = "77777777-8888-9999-0000-111111111111:22222222-3333-4444-5555-666666666666"; // AC4 shape ③
const LID1 = "0123456789abcdef0123456789abcdef";
const LID4 = "fedcba9876543210fedcba9876543210";
const LID5 = "1234567890abcdef1234567890abcdef";
const LID6 = "abcdef0123456789abcdef0123456789";
const LIDOLD = "a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4"; // the pre-round fixture row's bare key, mapped so that row resolves too

// All probing happens on the LAUNCH machine (contract 7): the accounts
// table, the account dir trees and the default-slot identity live in homeA.
fs.mkdirSync(A + "/.cc-switch", { recursive: true });
fs.writeFileSync(A + "/.cc-switch/claude_accounts.json", JSON.stringify({
  [K1]: { local_id: LID1, email: "real@example.com" },
  [K3]: { local_id: "../evil" },
  [K4]: { local_id: LID4 },
  [K5]: { local_id: LID5, email: "slot@example.com" },
  [K6]: { local_id: LID6 },
  ["a1b2c3d4"]: { local_id: LIDOLD },
})); // K2 is deliberately in NO table
// shape ①: the resolved account dir carries a detectable login (Linux FileStore)
fs.mkdirSync(A + "/.cc-switch/claude-accounts/" + LID1 + "/config", { recursive: true });
fs.writeFileSync(A + "/.cc-switch/claude-accounts/" + LID1 + "/config/.credentials.json", "{}");
fs.mkdirSync(A + "/.cc-switch/claude-accounts/" + LIDOLD + "/config", { recursive: true });
fs.writeFileSync(A + "/.cc-switch/claude-accounts/" + LIDOLD + "/config/.credentials.json", "{}");
// shapes ②/③: the dir exists but carries NO detectable login signal
fs.mkdirSync(A + "/.cc-switch/claude-accounts/" + LID5 + "/config", { recursive: true });
fs.mkdirSync(A + "/.cc-switch/claude-accounts/" + LID6 + "/config", { recursive: true });
// the default slot's identity (shape ② reads ~/.claude.json at the HOME
// ROOT — upstream Slot::global_config, store.rs:51-61; a non-empty legacy
// ~/.claude/.config.json wins over it, pinned by the precedence group below),
// oauthAccount.accountUuid + ":" + organizationUuid: K5's account
fs.writeFileSync(A + "/.claude.json", JSON.stringify({ oauthAccount: {
  accountUuid: "55555555-6666-7777-8888-999999999999",
  organizationUuid: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" } }));
// K4 resolves but its dir is NOT on disk (shape ④); K2 is in no table at all.

// --- T4 providers side: carryPreview (dialog projection) + launchAudit (borrow line) ---
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");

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
INSERT INTO providers VALUES ('Grok Official', 'official', '{}', '{}', 0, 0, 'grokbuild');
INSERT INTO providers VALUES ('Rig Grok Keyed', 'custom', '{"api_key": "sk-g"}', '{}', 0, 1, 'grok');
INSERT INTO providers VALUES ('Claude Official', 'official', '{}', '{}', 0, 2, 'claude');
INSERT INTO providers VALUES ('Codex Official Bound', 'official', '{}', '${JSON.stringify({ authBinding: { source: "managed_account", authProvider: "codex_oauth", accountId: "oa1" } })}', 0, 3, 'codex');
INSERT INTO providers VALUES ('Codex Official Current', 'official', '{}', '${JSON.stringify({ authBinding: { source: "managed_account", authProvider: "codex_oauth", accountId: "oa1" } })}', 1, 4, 'codex');
INSERT INTO providers VALUES ('Grok Official Bound', 'official', '{}', '${JSON.stringify({ authBinding: { source: "managed_account", authProvider: "xai_oauth", accountId: "xg1" } })}', 1, 5, 'grokbuild');
INSERT INTO providers VALUES ('Claude Official Bound', 'official', '{}', '${JSON.stringify({ authBinding: { source: "managed_account", authProvider: "claude_official", accountId: "a1b2c3d4" } })}', 0, 6, 'claude');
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
  // cc-switch's device-level config-dir overrides (settings.json, snake_case,
  // no serde rename — settings.rs:700/704): the official legs pin the family
  // env to the SAME live home cc-switch pins every terminal launch to
  fs.writeFileSync(A + "/.cc-switch/settings.json", JSON.stringify({ grok_config_dir: "/rig/grok-live", codex_config_dir: "/rig/codex-live" }));

  // cc-switch's own spelling (mac db, 2026-12-14): the grok family lands as
  // app_type 'grokbuild', and built-in Official cards ride category='official'
  // — the grok query must cover the spelling. The isolation round
  // (docs/codex-grok-config-isolation.research.md) forks the legs: an official
  // row carries no identity material, so the fork rides meta.authBinding +
  // the current flag — unbound cards plain-start, a bound claude card pins
  // CLAUDE_CONFIG_DIR at the account's own persistent dir (the CLI refreshes
  // in place there), codex/grok bound cards ride cc-switch's live home when
  // current and refuse when not (a second materialization would rotate-desync
  // cc-switch's store↔live reconciliation — F7/F9/F10)
  {
    const g = await prov.readProviders("A", "grok");
    const go = g.find(c => c.name === "Grok Official");
    assert(go, "the grokbuild row reads under the grok harness");
    assert(go.launchable === true && go.official === "live-home", "an unbound official card plain-starts on the live-home leg");
    const gb = g.find(c => c.name === "Grok Official Bound");
    assert(gb && gb.launchable === true && gb.official === "live-home" && gb.accountId === "xg1", "a bound current grok card rides the live-home leg and carries its account");
    const cl = await prov.readProviders("A", "claude");
    const co = cl.find(c => c.name === "Claude Official");
    assert(co && co.launchable === true && co.official === "plain", "an unbound claude official card plain-starts");
    const cb = cl.find(c => c.name === "Claude Official Bound");
    assert(cb && cb.launchable === true && cb.official === "account-dir" && cb.accountId === "a1b2c3d4", "a bound claude card rides the account-dir leg");
    const cx = await prov.readProviders("A", "codex");
    const cn = cx.find(c => c.name === "Codex Official Bound");
    assert(cn && cn.launchable === false && cn.reason === "not-current" && cn.official === "not-current", "a bound not-current codex card refuses (the gate narrows to bound-and-not-current)");
    assert(prov.cardNote(cn, "codex").includes("rotation"), "the not-current note names the rotation reason");
    const cc2 = cx.find(c => c.name === "Codex Official Current");
    assert(cc2 && cc2.launchable === true && cc2.official === "live-home", "a bound current codex card launches");
    const srcPv = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
    const srcTw = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/providers.js"), "utf8");
    assert(srcPv.includes('appTypes: ["grok", "grokbuild"]') && srcTw.includes('appTypes: ["grok", "grokbuild"]'), "the grok query covers cc-switch's grokbuild app_type");
    assert(srcPv.includes("authBinding") && srcTw.includes("authBinding"), "the official gate reads cc-switch's meta.authBinding binding");
    // the not-current defense at the launch seam: a direct launchArgv with a
    // refused card dies on the rotation sentence, not on junk key machinery
    const cnInfo = {};
    await assert.rejects(() => prov.launchArgv(cn, [], "A", "codex", "A", cnInfo), /rotation/, "the codex launch seam refuses a not-current card on the rotation sentence");
    // the claude account-dir argv: the account's own config dir pins via env,
    // no settings document, no handoff secret
    const cbInfo = {};
    const cbArgv = await prov.launchArgv(cb, [], "A", "claude", "A", cbInfo);
    assert(cbArgv[2].includes("CLAUDE_CONFIG_DIR=") && cbArgv[2].includes("claude-accounts/a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4/config"), "the account-dir leg pins the account's own config dir");
    assert(!cbArgv[2].includes("--settings") && !cbArgv[2].includes("$s"), "the official claude leg carries no settings document and no handoff");
    const coInfo = {};
    const coArgv = await prov.launchArgv(co, [], "A", "claude", "A", coInfo);
    assert(coArgv[2].includes("-u ") && !coArgv[2].includes("CLAUDE_CONFIG_DIR=") && !coArgv[2].includes("--settings"), "the plain claude official leg is bare claude with the unset hygiene only");
    const goInfo = {};
    const goArgv = await prov.launchArgv(go, [], "A", "grok", "A", goInfo);
    assert(goArgv[2].includes("GROK_HOME=") && goArgv[2].includes("/rig/grok-live"), "the grok official leg pins GROK_HOME to cc-switch's live home (the settings.json override)");
    assert(!goArgv[2].includes("XAI_API_KEY=") && !goArgv[2].includes("mktemp"), "the grok official leg plants no key and builds no scratch home");
    const ccInfo = {};
    const ccArgv = await prov.launchArgv(cc2, [], "A", "codex", "A", ccInfo);
    assert(ccArgv[2].includes("CODEX_HOME=") && ccArgv[2].includes("/rig/codex-live"), "the codex official leg pins CODEX_HOME to cc-switch's live home (the settings.json override)");
    assert(!ccArgv[2].includes(" -c ") && !ccArgv[2].includes("$s"), "the codex official leg carries no overrides and no handoff secret");
    ok("official-card legs: unbound plain-start, claude account-dir, live-home pin, bound-not-current refusal");
  }

  assert.equal(await prov.carryPreview("A", "A", "claude"), null, "same machine: nothing to project");
  const pv = await prov.carryPreview("A", "B", "claude");
  assert.equal(pv.cards, 4, "the launchable cards counted (two key cards + both claude official cards)");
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
  assert.equal(pvCodex.cards, 2, "the codex cards counted (the keyed card + the bound current official; the not-current one refuses)");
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

// --- magpie round T1: source layer — three-state detect, active-source
// fallback chain, unified card wrap (cc-switch branch zero drift) -----------
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");

  // A has the seeded db, B has none, a dead machine is unknown; pool
  // profiles live on the panel host, so magpie availability is identical
  // for every machine — even an unreachable one.
  herdr.setShared(prov.POOLS, {});
  herdr.setShared(prov.SOURCE, {});
  assert.deepEqual(await prov.sourceDetect("A"), { ccswitch: true, magpie: false }, "A: cc-switch db present");
  assert.deepEqual(await prov.sourceDetect("B"), { ccswitch: false, magpie: false }, "B: no db");
  assert.deepEqual(await prov.sourceDetect("no-such-machine"), { ccswitch: null, magpie: false }, "dead machine: ccswitch null, never a throw");
  herdr.setShared(prov.POOLS, { nas: { name: "NAS", endpoint: "http://nas:3425", adminKey: "mk-1", launchKey: "gk-1" } });
  assert.deepEqual(await prov.sourceDetect("B"), { ccswitch: false, magpie: true }, "a recorded pool makes magpie available panel-wide");
  assert.deepEqual(await prov.sourceDetect("no-such-machine"), { ccswitch: null, magpie: true }, "unreachable machine still sees the panel-side pools");
  ok("sourceDetect: three states, panel-side pools, unknown never throws");

  assert.equal(prov.activeSource("B", { ccswitch: false, magpie: false }), null, "nothing anywhere -> null");
  assert.equal(prov.activeSource("A", { ccswitch: true, magpie: true }), "cc-switch", "both -> incumbent cc-switch (D9)");
  assert.equal(prov.activeSource("B", { ccswitch: false, magpie: true }), "magpie", "pool only -> magpie");
  herdr.setShared(prov.SOURCE, { B: "magpie" });
  assert.equal(prov.activeSource("B", { ccswitch: false, magpie: true }), "magpie", "recorded choice respected");
  assert.equal(prov.activeSource("B", { ccswitch: false, magpie: false }), "magpie", "recorded pool view with no pools -> the empty state (a recorded choice IS the view, 2026-12-08)");
  assert.equal(prov.activeSource("B", { ccswitch: true, magpie: false }), "magpie", "recorded pool wins over an incumbent db — the other tab is one click away");
  herdr.setShared(prov.SOURCE, { B: "cc-switch" });
  assert.equal(prov.activeSource("B", { ccswitch: false, magpie: true }), "cc-switch", "recorded cc-switch without a db keeps the tab (its read note shows inside)");
  herdr.setShared(prov.SOURCE, { A: "magpie" });
  assert.equal(prov.activeSource("A", { ccswitch: true, magpie: true }), "magpie", "recorded magpie over a db machine is honored");
  herdr.setShared(prov.SOURCE, {});
  assert.equal(prov.activeSource("A", { ccswitch: true, magpie: true }), "cc-switch", "no record -> incumbent cc-switch (D9)");
  assert.equal(prov.activeSource("B", { ccswitch: false, magpie: true }), "magpie", "no record, pool only -> magpie");
  assert.equal(prov.activeSource("B", { ccswitch: false, magpie: false }), null, "nothing anywhere -> null (neither tab active)");
  ok("activeSource: recorded = view selector (always honored); fallback = incumbent > pool > null");

  // unified cards: the cc-switch branch wraps readProviders VERBATIM
  const raw = await prov.readProviders("A", "claude");
  const wrapped = await prov.readCards("cc-switch", "A", "claude");
  assert.equal(wrapped.length, raw.length, "one card per provider");
  assert.deepEqual(wrapped.map(c => c.payload), raw, "payload IS the existing card (zero drift)");
  assert(wrapped.every(c => c.kind === "vendor" && c.id === c.name && !("pool_prefix" in c)), "vendor shape: kind vendor, id = name, no pool prefix");
  assert.deepEqual(wrapped[0].payload, raw[0], "order preserved (current first)");
  await assert.rejects(() => prov.readCards("magpie", "A", "claude"), /no gateway profile/, "pool branch dispatches (T2): no profile recorded names it");
  await assert.rejects(() => prov.readCards("both", "A"), /unknown provider source/, "an unknown source name throws");
  ok("readCards: unified wrap verbatim, pool branch dispatches through the T2 reader");

  herdr.setShared(prov.POOLS, {});
  herdr.setShared(prov.SOURCE, {});
}

// --- pool profile management (2026-12-08 ruling): the panel's forget
// control drops the profile AND every machine's provision record -----------
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");

  herdr.setShared(prov.POOLS, {
    nas: { name: "NAS", endpoint: "http://nas:3425", adminKey: "mk-1", launchKey: "gk-1" },
    office: { name: "Office", endpoint: "http://office:3425", adminKey: "mk-2", launchKey: "gk-2" },
  });
  herdr.setShared(prov.MAGPIE_OK, { A: { nas: "direct" }, B: { nas: { choice: "provision", client: true }, office: "direct" } });
  prov.forgetPool("nas");
  assert.deepEqual(Object.keys(prov.poolProfiles()), ["office"], "forget drops only the named profile");
  assert.deepEqual(herdr.shared(prov.MAGPIE_OK), { B: { office: "direct" } }, "provision records for the forgotten pool go on every machine; other pools keep");
  prov.forgetPool("not-there");
  assert.deepEqual(herdr.shared(prov.POOLS), { office: herdr.shared(prov.POOLS).office }, "forgetting an unknown id is a no-op, not a clobber");
  herdr.setShared(prov.POOLS, {});
  herdr.setShared(prov.MAGPIE_OK, {});
  ok("forgetPool: profile + all-machine provision records, unknown id no-op");
}

// --- security round F4: pack and transcript writes (base64 >) run under a
// private umask — the pack holds the whole workspace, transcripts hold the
// conversation; both must not be world-readable on shared hosts
{
  const { EXEC_LOG } = await import("herdr");
  const isWrite = t => /printf %s "\$2" \| base64/.test(t) && />/.test(t);
  const writes = EXEC_LOG.filter(e => typeof e.args?.[1] === "string" && isWrite(e.args[1]));
  const texts = EXEC_LOG.filter(e => typeof e.args?.[1] === "string" && /mkdir -p "\$d";/.test(e.args[1]) && /printf %s '/.test(e.args[1]));
  const tars = EXEC_LOG.filter(e => typeof e.args?.[1] === "string" && /COPYFILE_DISABLE=1 tar [cr]f/.test(e.args[1]));
  assert(writes.length > 0 && texts.length > 0 && tars.length > 0, "the rig exercised all three write shapes (base64 " + writes.length + ", text " + texts.length + ", tar " + tars.length + ")");
  assert(writes.every(e => e.args[1].trim().startsWith("umask 077")), "every base64 write runs under umask 077 (" + writes.length + " scripts)");
  assert(texts.every(e => e.args[1].trim().startsWith("umask 077")), "every text-chunk write (codex rollouts) runs under umask 077 (" + texts.length + " scripts)" + (texts.find(e => !e.args[1].trim().startsWith("umask 077")) ? " — offender: " + JSON.stringify(texts.find(e => !e.args[1].trim().startsWith("umask 077"))?.args[1]?.slice(0, 120)) : ""));
  assert(tars.every(e => e.args[1].trim().startsWith("umask 077")), "every tar pack runs under umask 077 (" + tars.length + " scripts)");
  ok("transfer writes: private umask on every pack/transcript script (F4, all three shapes)");
}

// --- magpie round T2: pool read backend — Management API client via the
// curl stub, card casting, four-state read taxonomy -------------------------
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify({
    adminKey: "mk-rig",
    plainKeys: ["gk-share"],
    routes: {
      // the deployed server's shape: each list rides its report object
      // ({providers: [...], presets, …} / {groups: [...], models, …})
      providers: {
        providers: [
          { id: "deepseek", name: "DeepSeek", models: ["deepseek/deepseek-chat", "deepseek/deepseek-reasoner"], account: {agent: "cursor", user: "rig@example.com", plan: "pro"} },
          { id: "relay", name: "My Relay", models: ["relay/gpt-5.5"] },
        ],
        presets: [], excluded: [], plugins: [], movable: [], noNew: [],
      },
      "routing-groups": {
        groups: [
          { id: "office", name: "Office", members: ["deepseek/deepseek-chat", "relay/gpt-5.5"] },
        ],
        models: [], pools: [], deciders: [], drawers: [], gatewayKeys: [],
      },
    },
  }));
  process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture.json";
  delete process.env.MAGPIE_RIG_MODE;
  const nas = key => ({ name: "NAS", endpoint: "pool.rig.invalid", adminKey: key, launchKey: "gk-1" });

  assert.deepEqual(prov.poolBase("nas.example"), "http://nas.example:3425", "bare host: scheme and gateway port are the documented convenience");
  assert.deepEqual(prov.poolBase("https://m.example.com"), "https://m.example.com:3425", "an https host still gets the gateway port");
  assert.deepEqual(prov.poolBase("http://m:4000/"), "http://m:4000", "an asserted port wins, trailing slash trimmed");
  assert.deepEqual(prov.poolBase("http://m/magpie"), "http://m/magpie", "a path means a reverse proxy: no port invented");
  assert.equal(prov.poolBase("  "), null, "an empty endpoint is null");
  ok("poolBase: the user-asserted endpoint + bare-host conveniences");

  herdr.setShared(prov.POOLS, { nas: nas("mk-rig") });
  const shmBefore = fs.readdirSync("/dev/shm").filter(f => f.startsWith("herdr-pm.")).length;
  // security round F2: the admin key is a panel-host asset — gateway reads
  // exec HERE even when a browsed machine is passed in
  process.env.HERDR_RIG_NO_REMOTE = "1";
  const localCards = await prov.readCards("magpie", "A", "claude", "nas");
  assert.deepEqual(localCards.map(c => c.id), ["nas/deepseek", "nas/relay", "nas/group/office"], "gateway reads exec on the panel host — the browsed machine is not transit");
  delete process.env.HERDR_RIG_NO_REMOTE;
  const cards = await prov.readCards("magpie", "A", "claude", "nas");
  assert.deepEqual(cards.map(c => c.id), ["nas/deepseek", "nas/relay", "nas/group/office"], "one card per provider then per group, pool-namespaced ids");
  assert.deepEqual(cards.map(c => c.kind), ["pool-provider", "pool-provider", "pool-group"], "kinds follow each card's origin (D3)");
  assert.deepEqual(cards.map(c => c.name), ["DeepSeek", "My Relay", "Office"], "display names ride the server's");
  assert(cards.every(c => c.pool_prefix === "nas"), "pool_prefix names the pool namespace");
  assert.deepEqual(cards[0].payload, { id: "deepseek", name: "DeepSeek", models: ["deepseek/deepseek-chat", "deepseek/deepseek-reasoner"], account: {agent: "cursor", user: "rig@example.com", plan: "pro"} }, "payload IS the server object, untouched (account rides it verbatim)");
  assert(cards.every(c => c.model === undefined), "cards carry no model — the launch pins from the gateway's catalog");
  ok("poolCards: providers + routing groups cast to the unified shape");

  // unlike the launch path (whose terminal script the rig never runs), the
  // Management-API exec consumes its handoff file itself: zero delta, and
  // old launch-group leftovers must not count against this call
  assert.equal(fs.readdirSync("/dev/shm").filter(f => f.startsWith("herdr-pm.")).length, shmBefore, "the RAM handoff file died with the call (zero delta)");

  // older builds answer with the bare array (no report wrapper) — same cast
  const bare = JSON.parse(fs.readFileSync(ROOT + "/mgmt-fixture.json", "utf8"));
  bare.routes.providers = bare.routes.providers.providers;
  bare.routes["routing-groups"] = bare.routes["routing-groups"].groups;
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify(bare));
  const legacyCards = await prov.readCards("magpie", "A", "claude", "nas");
  assert.deepEqual(legacyCards.map(c => c.id), ["nas/deepseek", "nas/relay", "nas/group/office"], "the bare-array answer casts identically (older builds)");
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify({
    adminKey: "mk-rig", plainKeys: ["gk-share"],
    routes: { providers: { nonsense: true }, "routing-groups": { nonsense: true } },
  }));
  await assert.rejects(() => prov.readCards("magpie", "A", "claude", "nas"), /not the expected list/, "a report with neither shape reads as version mismatch");
  const wrapped = JSON.parse(JSON.stringify(bare));
  wrapped.routes.providers = { providers: bare.routes.providers };
  wrapped.routes["routing-groups"] = { groups: bare.routes["routing-groups"] };
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify(wrapped));

  herdr.setShared(prov.POOLS, { nas: nas("gk-share") });
  // [LB1] D-B′ co-change (honest, reported — not a weakening): the not-admin
  // copy retires the “any”-only spelling (an admin key at level local serves
  // loopback), so the old /admin “any” key/ span would go permanently RED
  // once D-B′ lands. The regex now pins the shared head + tail — "needs an
  // admin … key" + "a plain sharing key gets this refusal", each unique to
  // the not-admin state among poolError's four states — holding across the
  // rewrite at equal-or-stronger discrimination; the NEW copy's exact bytes
  // are pinned verbatim by LB1's poolError pin at the end of this rig.
  await assert.rejects(() => prov.readCards("magpie", "A", "claude", "nas"), /needs an admin .*key.*a plain sharing key gets this refusal/, "a sharing key reads as not-admin (403 gateway_key_not_admin)");
  herdr.setShared(prov.POOLS, { nas: nas("mk-bad") });
  await assert.rejects(() => prov.readCards("magpie", "A", "claude", "nas"), /does not accept this admin key/, "an unknown key reads as invalid (401)");
  process.env.MAGPIE_RIG_MODE = "allowed-ips";
  herdr.setShared(prov.POOLS, { nas: nas("mk-rig") });
  await assert.rejects(() => prov.readCards("magpie", "A", "claude", "nas"), /Allowed addresses/, "an address refusal reads as allowed-ips (403-b)");
  process.env.MAGPIE_RIG_MODE = "unreachable";
  await assert.rejects(() => prov.readCards("magpie", "A", "claude", "nas"), /unreachable.*yours to arrange/, "a dead server reads as unreachable, boundary sentence intact");
  process.env.MAGPIE_RIG_MODE = "no-curl";
  await assert.rejects(() => prov.readCards("magpie", "A", "claude", "nas"), /sqlite3/, "a missing curl names the prerequisite (sqlite3 precedent)");
  delete process.env.MAGPIE_RIG_MODE;
  await assert.rejects(() => prov.readCards("magpie", "A", "claude", "gone"), /no gateway profile "gone"/, "an unknown pool id names itself");
  await assert.rejects(() => prov.readCards("magpie", "A", "claude"), /no gateway profile/, "a missing pool id reads as no profile");
  ok("poolCards: four-state taxonomy + no-curl + unknown profile, §7 copy verbatim");

  herdr.setShared(prov.POOLS, {});
  fs.rmSync(ROOT + "/mgmt-fixture.json", { force: true });
}

// --- magpie round T3: launch synthesis — P2/P4 duality, payload shapes,
// model id pass-through (the curl stub plays loopback client AND pool server)
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify({
    adminKey: "mk-rig",
    plainKeys: ["gk-share"],
    models: {
      pool: [{ id: "deepseek/deepseek-chat", context_window: 131072, max_output_tokens: 16384, display_name: "DeepSeek Chat" }, "deepseek/deepseek-reasoner", "relay/gpt-5.5", "relay/claude-haiku-5.5", { id: "auto/daily", display_name: "Daily" }],
      client: [{ id: "nas/deepseek/deepseek-chat", context_window: 131072, max_output_tokens: 16384, display_name: "DeepSeek Chat" }, "nas/deepseek/deepseek-reasoner", "nas/relay/gpt-5.5", "nas/relay/claude-haiku-5.5", { id: "nas/auto/daily", display_name: "Daily" }],
    },
    routes: {
      providers: { providers: [
        { id: "deepseek", name: "DeepSeek", models: ["deepseek/deepseek-chat", "deepseek/deepseek-reasoner"] },
        { id: "relay", name: "My Relay", models: ["relay/gpt-5.5"] },
      ] },
      "routing-groups": { groups: [{ id: "office", name: "Office", ref: "auto/daily", members: [] }] },
    },
  }));
  process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture.json";
  delete process.env.MAGPIE_RIG_MODE;
  herdr.setShared(prov.POOLS, { nas: { name: "NAS", endpoint: "pool.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" } });
  const poolCard = { id: "nas/deepseek", name: "DeepSeek", kind: "pool-provider", payload: { id: "deepseek", account: {agent: "cursor", user: "rig@example.com", plan: "pro"} }, pool_prefix: "nas" };
  const settingsOf = async argv => { // read-then-rm: the rig never runs the launch (N6)
    const m = String(argv[argv.length - 1]).match(/cat '([^']+)'/);
    assert.ok(m, "the payload rides a RAM file: " + String(argv[argv.length - 1]).slice(0, 120));
    const blob = JSON.parse(await herdr.readTextFile(m[1]));
    fs.rmSync(m[1], { force: true });
    return blob;
  };

  // P2 confirmed: the target runs a client of THIS pool -> loopback launch;
  // the client's catalog is spelled <poolId>/ + the pool's ref
  process.env.MAGPIE_RIG_MODE = "client-catalog";
  const info1 = {};
  const argv1 = await prov.launchPool(poolCard, [], "A", "claude", info1);
  assert.equal(info1.pool.mode, "loopback", "a joined client of this pool -> loopback (D4)");
  assert.equal(info1.pool.endpoint, "http://127.0.0.1:3425");
  const blob1 = await settingsOf(argv1);
  assert.equal(blob1.env.ANTHROPIC_BASE_URL, "http://127.0.0.1:3425", "claude env points at the loopback gateway");
  assert.equal(blob1.env.ANTHROPIC_AUTH_TOKEN, "gk-1", "the LAUNCH key travels, never the admin key");
  assert.equal(blob1.model, "nas/deepseek/deepseek-chat", "the pin rides the blob's model key (env-pinned unknown ids trip Claude's interactive check)");
  assert.equal(blob1.env.ANTHROPIC_MODEL, undefined, "the env channel is gone — it is the warning trigger");
  const lp = blob1.modelPicker;
  assert(lp && lp.replaceBuiltInOptions === true, "the pool lineup replaces the built-ins (their names 404 behind the gateway)");
  assert.deepEqual(lp.options.map(o => o.model), ["nas/deepseek/deepseek-chat", "nas/deepseek/deepseek-reasoner", "nas/relay/gpt-5.5", "nas/relay/claude-haiku-5.5", "nas/auto/daily"], "every pool entry rides the lineup, spelled as that catalog lists it");
  assert.equal(lp.options[0].label, "DeepSeek", "the pinned row carries the clicked card's name");
  assert.equal(lp.options[4].model, "nas/auto/daily", "a found group rides its auto/<model> catalog ref");
  // the unknown-id valves: the client's own remedy for a model id it does
  // not know (⚠ + hard-coded 1m window / assumed reply cap) — with the vars
  // set the id stays unrecognized-but-quiet and the window/output ARE the
  // values. The values are the gateway's declarations for the pinned row
  // (magpie's per-agent/per-provider windows ride the row already)
  assert.equal(blob1.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS, "131072", "the context valve is the pinned row's declared window, not a flat 1m");
  assert.equal(blob1.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, "16384", "the output valve is the pinned row's declared reply cap");
  assert.equal(lp.options[4].label, "Daily", "a row with no mgmt provider name degrades to the catalog's display_name");
  assert(lp.options.every(o => o.behavesAs === undefined), "no behavesAs rewriting: the gateway id's window comes from the valve, not a mapped model's profile");
  assert(!JSON.stringify(argv1).includes("gk-1"), "the launch key stays inside the RAM blob, off the argv");
  assert(!JSON.stringify(argv1).includes("mk-rig"), "the admin key never appears anywhere in the launch");
  // (c) round: the pool exit's audit is real — the credential's source is the
  // panel host (its profile), so a launch onto another machine is labeled
  // cross, never same-machine, and the synthesized blob is what gets walked
  assert.equal(info1.audit.hooks, "absent", "the pool audit labels the panel-host→machine hop honestly (never same-machine)");
  assert.deepEqual(info1.audit.findings, [], "a pool blob carries no path slots — the walk is real and empty");
  // the group card: its catalog ref (a found group's auto/<model>) is the pin
  const groupCard = { id: "nas/group/office", name: "Office", kind: "pool-group", payload: { id: "office", ref: "auto/daily" }, pool_prefix: "nas" };
  const infoG = {};
  const blobG = await settingsOf(await prov.launchPool(groupCard, [], "A", "claude", infoG));
  assert.equal(blobG.model, "nas/auto/daily", "a group card pins the group's catalog ref via the model key");
  assert.equal(blobG.modelPicker.options[0].label, "Office", "the group's pinned row carries the group's name");
  assert.equal(blobG.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS, "1000000", "an undeclared window falls to 1m — the client's own assumption, not invented");
  assert.equal(blobG.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, undefined, "no reply cap is invented when the row declares none");
  assert.equal(infoG.pool.mode, "loopback", "the group card resolves through the same duality");
  // the hunt is closed: the blob dump probe is gone, and the providers.js
  // twins (panel + menu) stay byte-identical
  for (const twin of ["provider-menu/mods/provider-menu/providers.js", "agent-menu/mods/agent-menu/providers.js"]) {
    const src = fs.readFileSync(path.join(ROOT, "..", "..", twin), "utf8");
    assert(!src.includes("pm-blob-debug"), "the launch blob dump is gone (" + twin + ")");
    assert(!src.includes("TEMP DEBUG"), "no TEMP DEBUG markers remain (" + twin + ")");
  }
  assert.equal(
    fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8"),
    fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/providers.js"), "utf8"),
    "the providers.js twins stay byte-identical");
  delete process.env.MAGPIE_RIG_MODE;
  ok("launchPool claude: loopback leg, env shape, launch-key-only discipline, catalog-driven pin + lineup + behavesAs");

  // loopback answers but serves another pool -> direct, with the D4 note
  process.env.MAGPIE_RIG_MODE = "other-pool";
  const info2 = {};
  const argv2 = await prov.launchPool(poolCard, [], "A", "claude", info2);
  assert.equal(info2.pool.mode, "direct", "another pool on loopback -> direct");
  assert.equal(info2.pool.endpoint, "http://pool.rig.invalid:3425");
  assert(info2.pool.note.includes("serves gateway zz, not nas"), "the fall-through names BOTH pool ids (D4)");
  const blob2 = await settingsOf(argv2);
  assert.equal(blob2.env.ANTHROPIC_BASE_URL, "http://pool.rig.invalid:3425", "the direct leg points at the asserted endpoint");
  assert.equal(blob2.model, "deepseek/deepseek-chat", "the direct pin is the provider's first catalog id, in the pool's own spelling");
  assert.equal(blob2.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS, "131072", "the direct leg reads the same declared window off the pool catalog");
  assert(blob2.modelPicker && blob2.modelPicker.options.some(o => o.model === "auto/daily"), "the direct lineup reads the pool's catalog (a found group answers to auto/<model>)");

  // a listener our launch key knows nothing of -> the same fall-through
  process.env.MAGPIE_RIG_MODE = "loopback-401";
  const info3 = {};
  await prov.launchPool(poolCard, [], "A", "claude", info3);
  assert.equal(info3.pool.mode, "direct", "a loopback that does not know our key falls to direct");
  assert(info3.pool.note.includes("did not confirm"), "an unreadable loopback keeps the generic note");

  // nothing anywhere -> P4 failure names address, machine, detail, boundary
  process.env.MAGPIE_RIG_MODE = "unreachable";
  await assert.rejects(() => prov.launchPool(poolCard, [], "A", "claude"),
    /the gateway http:\/\/pool\.rig\.invalid:3425 is unreachable from A \(.+\) — network reachability is yours to arrange/,
    "P4 failure names the address and the machine and keeps the boundary sentence");
  delete process.env.MAGPIE_RIG_MODE;
  ok("launchPool duality: other-pool and stranger-on-port fall to direct, dead endpoint throws D6");

  // codex leg: the wiring table's provider entry as -c overrides, key as a
  // MAGPIE_API_KEY reference, model pass-through, extras ride
  const info4 = {};
  process.env.MAGPIE_RIG_MODE = "client-catalog";
  const argv4 = await prov.launchPool(poolCard, ["--search"], "A", "codex", info4);
  assert.equal(info4.pool.mode, "loopback");
  delete process.env.MAGPIE_RIG_MODE;
  const flat = argv4.join(" ");
  const un = flat.split("'\\''").join("'"); // undo shellQuote's escape to read the words
  assert(un.includes("model_provider='magpie'"), "the codex leg selects the magpie provider");
  assert(un.includes("base_url='http://127.0.0.1:3425/v1'") && un.includes("model_catalog_url='http://127.0.0.1:3425/v1/codex/models'"), "the provider entry points at the gateway per the wiring table");
  assert(un.includes("model='nas/deepseek/deepseek-chat'"), "the codex leg pins the same catalog-driven model (client spelling on loopback)");
  assert(un.includes("supports_websockets=false") && !un.includes("supports_websockets='"), "TOML booleans ride bare — a quoted false is a type error codex refuses (the macOS panel report)");
  assert(flat.includes("--search"), "extra argv rides");
  assert(!flat.includes("gk-1"), "the key is a MAGPIE_API_KEY reference, never a value");
  const m4 = flat.match(/cat '([^']+)'/);
  assert.ok(m4, "the key rides the RAM file");
  assert.equal(await herdr.readTextFile(m4[1]), "gk-1", "the handoff file holds exactly the launch key");
  fs.rmSync(m4[1], { force: true });
  assert.equal(info4.audit.hooks, undefined, "the codex pool leg emits an audit too — hooks-free, per the codex convention");
  assert.deepEqual(info4.audit.findings, [], "the codex pool leg's walk is real: overrides carry no path slots");
  ok("launchPool codex: provider-entry overrides, reference-only key, model pass-through");

  herdr.setShared(prov.POOLS, {});
  fs.rmSync(ROOT + "/mgmt-fixture.json", { force: true });
}

// --- magpie round T4: provision layer — probe chain P4→P1→P3→P2, terminal
// commands with the RAM-handoff key, consent memory + master switch ---------
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify({
    adminKey: "mk-rig",
    plainKeys: ["gk-share"],
    models: { pool: ["nas/deepseek/deepseek-chat"] },
    routes: {
      providers: { providers: [{ id: "deepseek", name: "DeepSeek", models: ["deepseek/deepseek-chat"] }] },
      "routing-groups": { groups: [] },
    },
  }));
  process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture.json";
  delete process.env.MAGPIE_RIG_MODE;
  herdr.setShared(prov.POOLS, { nas: { name: "NAS", endpoint: "pool.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" } });

  // all green: reachable, client present (the rig PATH stub), connected
  let st = await prov.provisionState("A", "nas");
  assert.deepEqual(st, { reachable: true, client: true, connected: true, action: "none" }, "a connected machine: nothing to provision");

  // no client CLI on the target: the stub file itself goes away (trimming
  // PATH would hide the curl stub too — same dir), so `command -v magpie`
  // misses exactly as on a bare machine
  fs.rmSync(ROOT + "/bin/magpie");
  st = await prov.provisionState("A", "nas");
  fs.writeFileSync(ROOT + "/bin/magpie", "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  assert.equal(st.action, "install", "no magpie CLI -> install (P1)");
  assert.equal(st.reachable, true, "P4 passed before the CLI check");

  // client present, loopback serves another pool -> join (P3 miss)
  process.env.MAGPIE_RIG_MODE = "other-pool";
  st = await prov.provisionState("A", "nas");
  delete process.env.MAGPIE_RIG_MODE;
  assert.equal(st.action, "join", "client present but this pool not in its namespace -> join");

  // the join ledger (this round's central fix, pinned): the loopback does
  // NOT serve this pool, but the client's provider table lists it — the
  // machine is joined, the dialog must not re-open, the launch goes direct
  // with the joined-note
  process.env.MAGPIE_RIG_MODE = "other-pool";
  fs.writeFileSync(ROOT + "/bin/magpie", "#!/bin/sh\necho '  Remote magpie  nas  http://pool.rig.invalid:3425  - sk  5 of 5 models'\n", { mode: 0o755 });
  st = await prov.provisionState("A", "nas");
  const joinedWhere = await prov.poolLaunchEndpoint("A", { endpoint: "pool.rig.invalid", launchKey: "gk-1" }, "nas");
  fs.writeFileSync(ROOT + "/bin/magpie", "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  delete process.env.MAGPIE_RIG_MODE;
  assert.deepEqual([st.connected, st.action], [true, "none"], "a provider-table join reads connected even when the loopback serves another pool");
  assert.equal(joinedWhere.mode, "direct", "the joined-but-unconfirmed machine launches direct");
  assert(joinedWhere.note.includes("joined"), "the joined-note says the join was seen: " + joinedWhere.note);

  // endpoint dead from the target -> blocked, D6 copy
  process.env.MAGPIE_RIG_MODE = "unreachable";
  st = await prov.provisionState("A", "nas");
  delete process.env.MAGPIE_RIG_MODE;
  assert.equal(st.action, "blocked");
  assert(st.detail.includes("unreachable from A") && st.detail.includes("yours to arrange"), "blocked names the boundary sentence");
  ok("provisionState: the chain lands none/install/join/blocked");

  // the app's mod sandbox exposes no host env object (a real-machine Mac
  // launch died reading HOME off undefined — the Node rig masked it). The
  // env read must live inside userHome's guarded accessor, nowhere else.
  assert.equal(prov.userHome(null), "", "no env object -> no pinned home (the sandbox shape; null stands in for the sandbox's absent env)");
  assert.equal(prov.userHome({ HOME: "/rig/home" }), "/rig/home", "a real env object pins that home");
  assert.equal(prov.userHome(), process.env.HOME, "the live Node env still pins (the rig shape)");
  const psrc = fs.readFileSync(ROOT + "/providers.js", "utf8");
  const envLines = psrc.split("\n").filter(l => l.includes("process.env"));
  assert.equal(envLines.length, 1, "exactly one env-reading line in the mod");
  assert(envLines[0].includes('typeof process === "undefined" || !process.env'), "that line is userHome's sandbox guard");
  // the local branch end-to-end: the panel host itself (null machine) with
  // a joined table reads joined and launches direct with the joined-note
  process.env.MAGPIE_RIG_MODE = "other-pool";
  fs.writeFileSync(ROOT + "/bin/magpie", "#!/bin/sh\necho '  Remote magpie  nas  http://pool.rig.invalid:3425  - sk  5 of 5 models'\n", { mode: 0o755 });
  const localWhere = await prov.poolLaunchEndpoint(null, { endpoint: "pool.rig.invalid", launchKey: "gk-1" }, "nas");
  fs.writeFileSync(ROOT + "/bin/magpie", "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  delete process.env.MAGPIE_RIG_MODE;
  assert.equal(localWhere.mode, "direct", "a locally joined panel host launches direct");
  assert(localWhere.note.includes("joined"), "the local joined-note says the join was seen");
  ok("localJoined: sandbox-safe env read, the panel host's own table counts");

  // the provision terminal (join-only): key via the RAM handoff, additive
  // spell, the value never on argv
  const shmBefore = fs.readdirSync("/dev/shm").filter(f => f.startsWith("herdr-pm.")).length;
  const joinArgv = await prov.poolProvisionArgv("A", "nas", false);
  const jflat = joinArgv.join(" ");
  assert(jflat.includes('remote-magpie "$PMK"'), "the recorded line keeps the $PMK reference (the additive remote-magpie spell)");
  assert(jflat.includes("http://pool.rig.invalid:3425") && jflat.includes("id='nas'"), "address and pool id ride as spelled args");
  assert(jflat.includes("gateways already on this machine stay"), "the additive wording is in the terminal itself");
  assert(!jflat.includes("gk-1"), "the pool key never rides argv");
  const jm = jflat.match(/f='([^']+)'/);
  assert.ok(jm, "the join reads the key late");
  assert.equal(await herdr.readTextFile(jm[1]), "gk-1", "the handoff file holds exactly the key");
  fs.rmSync(jm[1], { force: true });
  assert.equal(fs.readdirSync("/dev/shm").filter(f => f.startsWith("herdr-pm.")).length, shmBefore, "join handoff swept");

  // install+join compose in one terminal: installer first, join reads late
  const both = (await prov.poolProvisionArgv("A", "nas", true)).join(" ");
  assert(both.includes("usemagpie.ai/install.sh") && both.includes('remote-magpie "$PMK"'), "provision = install then join, one terminal");
  assert(both.includes('case "$out" in *"already added"*'), "a re-run join reads magpie's already-added wording as success");
  // the install gate: the exact command shows and asks y/N before it runs
  assert(/Will run: curl -fsSL https:\/\/usemagpie\.ai\/install\.sh \| sh/.test(both), "the exact install command is printed in the terminal");
  assert(both.indexOf("Run it? [y/N]") !== -1 && both.indexOf("Run it? [y/N]") < both.indexOf("| sh; st="), "the y/N gate precedes the execution");
  const joinOnly = (await prov.poolProvisionArgv("A", "nas", false)).join(" ");
  assert(!joinOnly.includes("install.sh") && joinOnly.includes("Will run: magpie daemon install"), "the join-only terminal's only gate is the resident offer (no installer)");
  const bm = both.match(/f='([^']+)'/);
  assert.ok(bm, "the combined script reads the key after the installer");
  assert.equal(await herdr.readTextFile(bm[1]), "gk-1");
  fs.rmSync(bm[1], { force: true });
  ok("pool provision terminal: official install spell + additive join, key only in RAM");

  // the magpie bin probe (the real-machine round): the GUI app's short PATH
  // misses a user-local install, so the client check and the ledger read
  // both fall back to the installer-known locations
  const msrc = fs.readFileSync(ROOT + "/providers.js", "utf8");
  assert(msrc.includes(".local/bin/magpie") && msrc.includes("/usr/local/bin/magpie"), "the magpie probe falls back to the installer-known locations");
  assert.equal((await exec("sh", ["-c", "b=$(command -v magpie 2>/dev/null) || true; [ -n \"$b\" ] || b=$HOME/.local/bin/magpie; [ -x \"$b\" ] || b=/usr/local/bin/magpie; [ -x \"$b\" ]"]).code === 0), false, "a machine with no magpie anywhere still reads client-less");
  ok("magpie bin probe: command -v plus the installer-known fallbacks");

  // the ledger read survives the client's own ANSI styling (magpie renders
  // the name and id columns through lipgloss; a styled run puts escape
  // bytes between the words and the old single-grep missed the join)
  process.env.MAGPIE_RIG_MODE = "other-pool";
  fs.writeFileSync(ROOT + "/bin/magpie", "#!/bin/sh\nprintf '  \\033[1mRemote magpie\\033[0m  \\033[2mnas\\033[0m  http://pool.rig.invalid:3425  - sk  5 of 5 models\\n'\n", { mode: 0o755 });
  const styledWhere = await prov.poolLaunchEndpoint("A", { endpoint: "pool.rig.invalid", launchKey: "gk-1" }, "nas");
  fs.writeFileSync(ROOT + "/bin/magpie", "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  delete process.env.MAGPIE_RIG_MODE;
  assert(styledWhere.note.includes("joined"), "a styled provider table still reads joined");
  ok("localJoined: ANSI-styled table still counts as joined");

  // the launch leg (this round): the provision terminal ENDS by starting
  // the agent — on a fresh add and on an already-joined one alike; a failed
  // join starts nothing; the head's trap sweeps BOTH handoff files
  const leg = ["bash", "-c", "s=\"$(cat '/rig/launch-file' 2>/dev/null)\"; [ -n \"$s\" ] || exit 1; rm -f '/rig/launch-file'; exec env A=\"$s\" claude"];
  const chained = (await prov.poolProvisionArgv("A", "nas", false, leg, "Claude Code")).join(" ");
  const cIdx = chained.indexOf("exec env A=");
  assert(cIdx > -1, "the launch leg rides the composed script");
  const alreadyIdx = chained.indexOf("already joined");
  assert(alreadyIdx > -1 && chained.indexOf("starting Claude Code…", alreadyIdx) > -1 && chained.indexOf("exec env A=", alreadyIdx) > -1, "the already-joined arm starts the agent");
  const addedIdx = chained.indexOf("added gateway");
  assert(addedIdx > -1 && chained.indexOf("starting Claude Code…", addedIdx) > -1 && chained.indexOf("exec env A=", addedIdx) > -1, "the fresh-add arm starts the agent");
  const failedIdx = chained.indexOf("join failed");
  assert(failedIdx > -1 && chained.indexOf('exit "$st"', failedIdx) > -1 && chained.indexOf('exit "$st"', failedIdx) < chained.indexOf("exec env A=", failedIdx), "the failure arm exits before the launch leg");
  assert(chained.includes("lf='/rig/launch-file'") && chained.includes('trap \'rm -f "$f" "$lf"\' EXIT INT TERM'), "the trap sweeps both handoff files");
  assert(chained.indexOf("lf='") < chained.indexOf("trap '"), "the sweep var arms before the trap");
  await assert.rejects(() => prov.poolProvisionArgv("A", "nas", false, ["claude"]), "a malformed launch leg refuses honestly");
  const plain = (await prov.poolProvisionArgv("A", "nas", false)).join(" ");
  assert(!plain.includes("exec env A="), "no launch leg -> the terminal stays provision-only");
  ok("provision terminal: the launch leg chains, success arms start the agent, failures do not");

  // the resident arm (research v3): after a successful join the terminal
  // offers magpie's own daemon install — the machine's gateway then serves
  // the joined pool from loopback (it accepts any caller there), and the
  // mod's launches take the loopback leg when it answers
  const res = (await prov.poolProvisionArgv("A", "nas", false, leg, "Claude Code")).join(" ");
  assert(/Will run: magpie daemon install/.test(res), "the exact daemon command is printed in the terminal");
  assert(res.includes("magpie daemon install 2>&1"), "the official spell runs verbatim");
  const gates = (str) => str.split("Run it? [y/N]").length - 1;
  assert(gates(res) === 1, "the join-only terminal's single gate is the resident offer");
  const resGate = res.indexOf("Will run: magpie daemon install");
  const joinSpell = res.indexOf("remote-magpie");
  assert(resGate > joinSpell, "the resident offer follows the join (the gateway starts serving the joined config)");
  const startIdx = res.indexOf("starting Claude Code…");
  assert(resGate < startIdx && res.indexOf("magpie daemon install 2>&1") < startIdx, "the launch leg comes after the resident arm");
  assert(res.includes("not resident"), "a failed daemon install says so and never blocks the launch");
  assert(res.includes("Skipped"), "declining the offer skips only the service");
  const failedIdx2 = res.indexOf("join failed");
  assert(failedIdx2 > -1 && res.indexOf('exit "$st"', failedIdx2) > -1 && res.indexOf('exit "$st"', failedIdx2) < res.indexOf("Will run: magpie daemon install"), "a failed join exits before the offer (it offers nothing, starts nothing)");
  assert(res.includes('exit "$st"') && res.indexOf('exit "$st"', failedIdx2) < res.indexOf("exec env A=", failedIdx2), "the failure arm exits before the resident offer");
  const resBoth = (await prov.poolProvisionArgv("A", "nas", true)).join(" ");
  assert(resBoth.indexOf("install.sh | sh") < resBoth.indexOf("remote-magpie") && resBoth.indexOf("remote-magpie") < resBoth.indexOf("Will run: magpie daemon install"), "install, then join, then the resident offer");
  assert(gates(resBoth) === 2, "the install terminal gates both the installer and the resident offer");
  const resBothLeg = (await prov.poolProvisionArgv("A", "nas", true, leg, "Claude Code")).join(" ");
  assert(resBothLeg.indexOf("install.sh | sh") < resBothLeg.indexOf("remote-magpie") && resBothLeg.indexOf("remote-magpie") < resBothLeg.indexOf("Will run: magpie daemon install") && resBothLeg.indexOf("Will run: magpie daemon install") < resBothLeg.indexOf("starting Claude Code…"), "the full order install < join < resident < launch holds end-to-end (outer N3)");
  // the loopback fact (source pins): the twins tell the truth about the
  // gateway's serve — it accepts any caller from loopback, so the join's key
  // lives only upstream and no key registration belongs in the spell
  const pvSrc2 = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  const twinSrc2 = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/providers.js"), "utf8");
  assert(pvSrc2.includes("accepts anything") && twinSrc2.includes("accepts anything"), "the twins state the gateway's real serve (any caller on loopback)");
  assert(!pvSrc2.includes("the loopback would refuse the key") && !twinSrc2.includes("the loopback would refuse the key"), "the D4-era key-refusal claim is gone");
  assert(!pvSrc2.includes("never knows the REMOTE's launch key") && !twinSrc2.includes("never knows the REMOTE's launch key"), "the false provisionState rationale is gone");
  assert(!pvSrc2.includes("never knows the remote's launch key") && !twinSrc2.includes("never knows the remote's launch key"), "the lowercase localJoined twin of the false rationale is gone too (outer W1)");
  assert(!pvSrc2.includes("still gets 401/403") && !twinSrc2.includes("still gets 401/403"), "the poolPing 401/403 claim is gone (loopback serves any token)");
  assert(!pvSrc2.includes("gateway-key add") && !twinSrc2.includes("gateway-key add"), "no key registration in the provision spell");
  ok("resident arm: official daemon install offer, consent-gated, never blocks the launch; the loopback fact told honestly");

  // the runtime leg (outer W3): the composed script under fake binaries —
  // the static pins tell text order, this tells what actually runs. The
  // vacuity class this closes: the pre-round failure pin asserted text
  // order while a failed join still started the agent at runtime (the
  // reviewer's pre-round probe measured exit 0 + a started agent).
  {
      const BIN = ROOT + "/rvbin", LOG = ROOT + "/rv-magpie.log", MARK = ROOT + "/rv-claude.log";
    fs.rmSync(BIN, { recursive: true, force: true }); fs.rmSync(LOG, { force: true }); fs.rmSync(MARK, { force: true });
    fs.mkdirSync(BIN, { recursive: true });
    fs.writeFileSync(BIN + "/curl", "#!/bin/sh\necho 'echo installer-ran'\n", { mode: 0o755 });
    fs.writeFileSync(BIN + "/claude", `#!/bin/sh\necho "CLAUDE-RAN A=$A" >> ${MARK}\n`, { mode: 0o755 });
    const fakeMagpie = (joinFail, daemonFail) => fs.writeFileSync(BIN + "/magpie", `#!/bin/sh
echo "CALL: $*" >> ${LOG}
case "$1 $2" in
  "provider add") ${joinFail ? "echo boom; exit 3" : "echo added; exit 0"} ;;
  "daemon install") ${daemonFail ? "echo refused; exit 7" : "echo installed; exit 0"} ;;
esac
exit 99
`, { mode: 0o755 });
    const runScript = async (install, input) => {
      const argv = await prov.poolProvisionArgv("A", "nas", install, leg, "Claude Code");
      const jm = argv[2].match(/f='([^']+)'/);
      const r = spawnSync("bash", [argv[1], argv[2]], { input, env: { ...process.env, PATH: BIN + path.delimiter + process.env.PATH }, encoding: "utf8" });
      return { r, joinFile: jm ? jm[1] : null };
    };
    // S1: join failure — exits with the join's code, no offer, no start, sweep
    {
      fakeMagpie(true, false);
      const lf = ROOT + "/rv-launch";
      fs.writeFileSync(lf, "LK-1");
      const legRv = ["bash", "-c", `s="$(cat '${lf}')"; [ -n "$s" ] || exit 1; rm -f '${lf}'; exec env A="$s" claude`];
      const argv = await prov.poolProvisionArgv("A", "nas", false, legRv, "Claude Code");
      const jm = argv[2].match(/f='([^']+)'/);
      const r = spawnSync("bash", [argv[1], argv[2]], { input: "y\n", env: { ...process.env, PATH: BIN + path.delimiter + process.env.PATH }, encoding: "utf8" });
      assert.equal(r.status, 3, "the join failure exits with the join's code");
      assert(r.stdout.includes("join failed (exit 3)") && !r.stdout.includes("Will run: magpie daemon install"), "the failure names itself and the offer never prints");
      assert(!fs.existsSync(MARK), "the agent never starts on a failed join (the bug the old pin hid)");
      assert(!fs.existsSync(lf) && (!jm || !fs.existsSync(jm[1])), "both handoffs swept");
      assert(!fs.readFileSync(LOG, "utf8").includes("daemon install"), "the daemon is never consulted after a failed join");
    }
    // S3: daemon install failure — best effort, the launch still runs
    {
      fakeMagpie(false, true);
      const lf3 = ROOT + "/rv-launch";
      fs.writeFileSync(lf3, "LK-1");
      const legRv3 = ["bash", "-c", `s="$(cat '${lf3}')"; [ -n "$s" ] || exit 1; rm -f '${lf3}'; exec env A="$s" claude`];
      const argv3 = await prov.poolProvisionArgv("A", "nas", false, legRv3, "Claude Code");
      const r = spawnSync("bash", [argv3[1], argv3[2]], { input: "y\n", env: { ...process.env, PATH: BIN + path.delimiter + process.env.PATH }, encoding: "utf8" });
      fs.rmSync(lf3, { force: true });
      assert.equal(r.status, 0, "a daemon failure does not fail the provision");
      assert(r.stdout.includes("daemon install failed (exit 7)") && r.stdout.includes("magpie daemon start"), "the failure names the consequence and the manual path");
      assert(fs.existsSync(MARK), "the launch still runs");
    }
    fs.rmSync(BIN, { recursive: true, force: true }); fs.rmSync(LOG, { force: true }); fs.rmSync(MARK, { force: true });
    ok("provision runtime: join failure starts nothing, daemon failure never blocks the launch");
  }

  // consent memory + master switch policy
  herdr.setShared(prov.MAGPIE_OK, {});
  herdr.setShared(prov.MAGPIE_AUTO, {});
  assert.equal(prov.provisionChoice("B", "nas"), null, "no memory yet");
  prov.rememberProvision("B", "nas", "direct", false);
  assert.deepEqual(prov.provisionChoice("B", "nas"), { choice: "direct", client: false }, "remembered per target×pool, carrying the client snapshot it was made under");
  assert.equal(prov.provisionChoice("A", "nas"), null, "another target unaffected");
  // the install exit (this round): clearing the choice re-opens the dialog
  prov.rememberProvision("B", "nas", null);
  assert.equal(prov.provisionChoice("B", "nas"), null, "a cleared choice asks again (the install-client chip's write)");
  assert.equal(prov.autoProvision("B"), true, "the master switch defaults on");
  herdr.setShared(prov.MAGPIE_AUTO, { B: false });
  assert.equal(prov.autoProvision("B"), false, "the switch goes off per machine");
  prov.rememberProvision("B", "nas", null);
  assert.equal(prov.provisionChoice("B", "nas"), null, "null clears the memory");
  ok("provision memory: per target×pool, clearable; master switch defaults on");

  // the panel rows seam: cc-switch verbatim, pool rows normalized
  assert.deepEqual(await prov.panelRows("A", "claude"), await prov.readProviders("A", "claude"), "cc-switch rows verbatim through the seam");
  const poolRows = await prov.panelRows("B", "claude");
  assert.deepEqual(poolRows, [{ name: "DeepSeek", current: false, launchable: true, reason: "", kind: "pool-provider", pool_prefix: "nas", payload: { id: "deepseek", name: "DeepSeek", models: ["deepseek/deepseek-chat"] } }], "pool rows normalized to the render contract");
  assert.deepEqual(await prov.panelRows("B", "codex"), poolRows, "the pool list is harness-independent (D3)");
  ok("panelRows: cc-switch verbatim, pool rows normalized, harness-independent");

  herdr.setShared(prov.POOLS, {});
  herdr.setShared(prov.MAGPIE_OK, {});
  herdr.setShared(prov.MAGPIE_AUTO, {});
  fs.rmSync(ROOT + "/mgmt-fixture.json", { force: true });
}

// --- magpie round T5: panel view — panelSource, poolStatus (usage gate),
// the pool picker's default --------------------------------------------
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify({
    adminKey: "mk-rig",
    plainKeys: ["gk-share"],
    models: { pool: ["nas/deepseek/deepseek-chat"] },
    routes: { providers: { providers: [{ id: "deepseek", name: "DeepSeek" }] }, "routing-groups": { groups: [] } },
  }));
  process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture.json";
  delete process.env.MAGPIE_RIG_MODE;
  herdr.setShared(prov.POOLS, { nas: { name: "NAS", endpoint: "pool.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" } });
  herdr.setShared(prov.SOURCE, {});

  assert.equal(await prov.panelSource("A"), "cc-switch", "a db machine shows the incumbent");
  assert.equal(await prov.panelSource("B"), "magpie", "a pool-only machine shows the pool view");
  herdr.setShared(prov.SOURCE, { A: "magpie" });
  assert.equal(await prov.panelSource("A"), "magpie", "the recorded choice drives the view (D9)");
  herdr.setShared(prov.SOURCE, {});
  herdr.setShared(prov.POOLS, {});
  assert.equal(await prov.panelSource("no-such-machine"), null, "an unreachable machine with nothing recorded: no view");
  herdr.setShared(prov.POOLS, { nas: { name: "NAS", endpoint: "pool.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" } });
  assert.equal(await prov.panelSource("no-such-machine"), "magpie", "pools are panel-side: an unreachable machine still gets the pool view");
  ok("panelSource: the picker's source of truth, recorded choice honored");

  const st = await prov.poolStatus("A", "nas");
  assert.equal(st.usageOn, true, "quotas permitted -> the usage entry shows");
  assert.equal(st.endpoint, "http://pool.rig.invalid:3425");
  assert.equal(st.name, "NAS");
  process.env.MAGPIE_RIG_MODE = "quotas-off";
  assert.equal((await prov.poolStatus("A", "nas")).usageOn, false, "quotas off -> the usage entry hides (§7)");
  process.env.MAGPIE_RIG_MODE = "unreachable";
  const dead = await prov.poolStatus("A", "nas");
  delete process.env.MAGPIE_RIG_MODE;
  assert.equal(dead.usageOn, false, "an unreachable server hides the usage entry");
  assert.equal(dead.endpoint, "http://pool.rig.invalid:3425", "the row's pool facts survive the dead server");
  await assert.rejects(() => prov.poolStatus("A", "gone"), /no gateway profile/, "an unknown pool names itself");
  ok("poolStatus: usage gate per /v1/magpie/limit, degraded rows stay honest");

  // the picker's default: first recorded pool wins when none chosen
  herdr.setShared(prov.POOLS, {
    zeta: { name: "Zeta", endpoint: "zeta.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" },
    nas: { name: "NAS", endpoint: "pool.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" },
  });
  const rows = await prov.panelRows("B", "claude");
  assert.equal(rows[0].pool_prefix, "zeta", "no picker choice -> the first recorded pool");
  herdr.setShared(prov.POOLS, {});

  herdr.setShared(prov.MAGPIE_OK, {});
  fs.rmSync(ROOT + "/mgmt-fixture.json", { force: true });
}

// --- magpie round T6: cross-source carry classes (D7) -----------------------
{
  const prov = await import("./providers.js");
  assert.equal(prov.crossSourceClass({ settings: { env: { ANTHROPIC_BASE_URL: "https://api.example.com", ANTHROPIC_AUTH_TOKEN: "sk" } } }, "claude"), "vendor", "a global endpoint carries");
  assert.equal(prov.crossSourceClass({ settings: { env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:8731/v1", ANTHROPIC_AUTH_TOKEN: "sk" } } }, "claude"), "manager", "a loopback endpoint is manager-bound");
  assert.equal(prov.crossSourceClass({ settings: { env: { ANTHROPIC_BASE_URL: "http://localhost:3425" } } }, "claude"), "manager", "localhost names the manager too");
  assert.equal(prov.crossSourceClass({ settings: { env: { ANTHROPIC_BASE_URL: "http://[::1]:3425/v1" } } }, "claude"), "manager", "an IPv6 loopback too");
  assert.equal(prov.crossSourceClass({ settings: { env: { ANTHROPIC_BASE_URL: "http://127.0.0.1.example.com/v1" } } }, "claude"), "vendor", "a dotted name starting 127. is NOT loopback");
  assert.equal(prov.crossSourceClass({ name: "x", kind: "pool-provider", payload: {} }, "claude"), "pool", "pool cards never carry — re-synthesized at the target (D7)");
  assert.equal(prov.crossSourceClass({ launchable: true, table: { base_url: '"https://relay.example/v1"' } }, "codex"), "vendor", "codex TOML-quoted global base_url carries");
  assert.equal(prov.crossSourceClass({ launchable: true, table: { base_url: '"http://127.0.0.1:8731/v1"' } }, "codex"), "manager", "codex loopback base_url refuses");
  assert.equal(prov.crossSourceClass({ launchable: false, reason: "router" }, "codex"), "manager", "router cards are manager-bound");
  assert.equal(prov.crossSourceClass({ launchable: false, reason: "official" }, "codex"), "manager", "official cards never carry");
  ok("crossSourceClass: vendor/manager/pool per D7, dotted-name trap pinned");
}

// --- magpie round T7: the Connect-pool form validator -----------------------
{
  const prov = await import("./providers.js");
  assert.equal(prov.validPoolProfile({ id: "office", name: "Office", endpoint: "http://nas:3425", adminKey: "mk", launchKey: "gk" }), null, "a full profile validates");
  assert.match(String(prov.validPoolProfile({ id: "Office", endpoint: "x", adminKey: "m", launchKey: "g" })), /slug/, "an uppercase id refuses (it prefixes model ids)");
  assert.match(String(prov.validPoolProfile({ id: "", endpoint: "x", adminKey: "m", launchKey: "g" })), /slug/, "an empty id refuses");
  assert.match(String(prov.validPoolProfile({ id: "office", endpoint: "", adminKey: "m", launchKey: "g" })), /endpoint is required/, "a missing endpoint refuses");
  assert.match(String(prov.validPoolProfile({ id: "office", endpoint: "http://nas:3430/?k=abc", adminKey: "m", launchKey: "g" })), /\?k=.*sign-in secret/, "the web page's sign-in link refuses (?k= is a browser secret, never a profile field)");
  assert.match(String(prov.validPoolProfile({ id: "office", endpoint: "x", adminKey: "", launchKey: "g" })), /admin key is required/, "a missing admin key refuses");
  assert.match(String(prov.validPoolProfile({ id: "office", endpoint: "x", adminKey: "m", launchKey: "" })), /launch key is required/, "a missing launch key refuses");
  assert.match(String(prov.validPoolProfile(null)), /fill in/, "null is just empty form");
  ok("validPoolProfile: slug id, endpoint, both keys, D2/D4 copy in the refusals");
}

// --- gateway vocabulary (ADR 18): the user never reads the word "pool" ------
// The ruling (2026-12-08, user): user-facing copy says gateway, magpie's own
// word (README:271-272, providers_cli.go:211) — pool stays an internal
// profile noun (storage keys, function names, element ids). This scans the
// three user-facing sources for the old rendered strings; element ids and
// code identifiers don't render and are fair to keep.
{
  const fs2 = await import("node:fs");
  const src = (p) => fs2.readFileSync(ROOT + "/../.." + p, "utf8").split("\n").filter(l => !/^\s*\/\//.test(l)).join("\n");
  const panel = src("/provider-menu/mods/provider-menu/main.js");
  const twin = src("/provider-menu/mods/provider-menu/providers.js");
  const menu = src("/agent-menu/mods/agent-menu/main.js");
  const oldFragments = [
    ["panel", '"＋ pool"'], ["panel", '"No pool connected."'], ["panel", '"Connect a pool"'],
    ["panel", '"Connect a magpie pool"'], ["panel", '"pool id"'], ["panel", '"pool " +'],
    ["panel", "usage on the pool"], ["panel", "This pool"], ["panel", '" is pool "'],
    ["panel", "another pool"], ["panel", "magpie pool. The carried"],
    ["providers", "the pool server"], ["providers", "the pool id must be"],
    ["providers", "the pool profile has no endpoint"],
    ["providers", "the pool endpoint"], ["providers", '("pool " +'],
    ["providers", "reading the pool needs an admin"], ["providers", "the pool view needs it"],
    ["menu", "not on pool "],
    ["panel", '"Install & add pool"'], ["panel", '"Add pool"'],
    ["panel", "then add this pool to it"], ["panel", "The pool id prefixes"],
    ["panel", "pool card is a different identity"], ["panel", "carried to a pool machine"],
        ["providers", 'serves pool "'], ["providers", "adding pool "], ["providers", "added pool "],
    ["providers", "check the address and pool id"], ["providers", "the pool key refuses"],
    ["providers", "fill in the pool's details"], ["providers", "no pool profile"],
        ["menu", '? "pool" :'],
    [panel, "travels in the launch command"], [panel, "ride the launch command itself"],
    [panel, "no RAM channel — gateway reads"], ["providers", "remains the fallback"],
    [panel, "never lands on disk"],
  ];
  for (const [where, frag] of oldFragments)
    assert(!src(where === "menu" ? "/agent-menu/mods/agent-menu/main.js" : where === "providers" ? "/provider-menu/mods/provider-menu/providers.js" : "/provider-menu/mods/provider-menu/main.js").includes(frag),
      `no user-facing ${JSON.stringify(frag)} in ${where} (ADR 18: the copy says gateway)`);
  const newFragments = [
    [panel, '"＋ gateway"'], [panel, '"No gateway connected."'], [panel, '"Connect a gateway"'],
    [panel, '"Connect a magpie gateway"'], [panel, '"gateway id"'], [panel, 'usage on the gateway'],
    [panel, "no RAM channel — credentials and gateway keys"], [panel, "transient per-user file on "],
    [panel, "no RAM channel — the provider credential travels"], [panel, "Consented cross-machine pairs"],
    [panel, '"install client"'], [panel, "asks y/N before anything runs"],
    [panel, "speaks http://"],
    [twin, "the gateway does not accept"], [twin, "the gateway id must be"],
    [menu, "not on gateway "],
  ];
  for (const [text, frag] of newFragments)
    assert(text.includes(frag), `the gateway copy carries ${JSON.stringify(frag)} (ADR 18)`);
  ok("gateway vocabulary: no user-facing pool strings; the gateway copy is in place (ADR 18)");
}

// --- ADR 19: the no-RAM-channel read path (macOS) ---------------------------
{
  const prov = await import("./providers.js");
  const fs2 = await import("node:fs");
  try {
    const tmp = await prov.plantVia(null, null, "sk-verify-tmp");
    assert(tmp && tmp.transient === true, "the temp-dir channel reports transient");
    assert(tmp && fs2.readFileSync(tmp.file, "utf8") === "sk-verify-tmp", "the temp file carries the secret whole");
    assert(tmp && (fs2.statSync(tmp.file).mode & 0o777) === 0o600, "the temp file is 0600");
    if (tmp) fs2.unlinkSync(tmp.file);
    // The RAM-channel assertions only hold on a machine that has /dev/shm
    // (the rig runs on Linux today; this keeps the group portable to a Mac).
    if (await prov.handoffAvailable(null)) {
      const shm = await prov.plantSecret(null, "sk-verify-shm");
      assert(shm && shm.transient === false, "a /dev/shm machine takes the RAM channel");
      assert(shm && (fs2.statSync(shm.file).mode & 0o777) === 0o600, "the RAM file is 0600 too");
      if (shm) fs2.unlinkSync(shm.file);
    }
    const none = await prov.plantVia("/nonexistent-herdr-rig-dir", null, "sk-verify-no");
    assert(none === null, "an unusable directory plants nothing (null, not a wrong file)");
    // security round F5: a metachar TMPDIR must reach the composed script
    // QUOTED (a raw path would let the metachars run as commands) — needs
    // the dead-RAM posture or the plant never reaches the temp dir
    await withDeadShm(ROOT + "/x;y-meta", async () => {
      const planted = await prov.plantVia(null, null, "sk-meta");
      assert(planted && planted.file.includes("x;y-meta"), "a metachar TMPDIR still plants");
      const hs = await prov.handoffSourced(null, [["K", "v-meta"]], "K", "echo ok");
      assert(/'[^']*x;y-meta[^']*'/.test(hs[2]), "the metachar path is quoted in the composed script");
      if (planted) fs2.unlinkSync(planted.file);
    });
    ok("plantVia/plantSecret: RAM channel, transient channel, 0600 both, null on unusable dir (ADR 19)");
  } finally {
    for (const f of fs2.readdirSync("/tmp").filter(n => n.startsWith("herdr-pm."))) try { fs2.unlinkSync("/tmp/" + f); } catch {}
  }
}

// A fakebin whose mktemp refuses /dev/shm templates (the RAM channel is
// dead) and passes everything else through to the real mktemp — the
// deterministic macOS posture on the Linux rig. Everything the run plants
// under tmpdir dies with the helper (launches plant for their terminal to
// read; the rig never runs that terminal, so the sweep is the cleanup).
async function withDeadShm(tmpdir, run) {
  const { execSync } = await import("node:child_process");
  const fakebin = ROOT + "/fakebin-mktemp";
  fs.mkdirSync(fakebin, { recursive: true });
  fs.mkdirSync(tmpdir, { recursive: true });
  const real = execSync("command -v mktemp", { shell: "/bin/sh" }).toString().trim();
  fs.writeFileSync(fakebin + "/mktemp", "#!/bin/sh\n# rig: the RAM channel is dead — refuse /dev/shm templates, pass the rest through\ncase \"$1\" in /dev/shm/*) exit 1 ;; esac\nexec \"" + real + "\" \"$@\"\n");
  fs.chmodSync(fakebin + "/mktemp", 0o755);
  const oldPath = process.env.PATH, oldTmp = process.env.TMPDIR;
  process.env.PATH = fakebin + ":" + oldPath;
  process.env.TMPDIR = tmpdir;
  try { return await run(); }
  finally {
    process.env.PATH = oldPath;
    if (oldTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = oldTmp;
    fs.rmSync(fakebin, { recursive: true, force: true });
    fs.rmSync(tmpdir, { recursive: true, force: true });
  }
}

// --- ADR 19 seam: the temp leg end-to-end. The Linux rig always has
// /dev/shm, so the fake mktemp kills exactly the RAM channel and a gateway
// read must fall through to the per-user temp file — the macOS path,
// driven deterministically.
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify({
    adminKey: "mk-rig", plainKeys: [], models: { pool: [] },
    routes: { providers: { providers: [{ id: "deepseek", name: "DeepSeek" }] }, "routing-groups": { groups: [] } },
  }));
  process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture.json";
  delete process.env.MAGPIE_RIG_MODE;
  herdr.setShared(prov.POOLS, { nas: { name: "NAS", endpoint: "pool.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" } });
  const shmBefore = fs.readdirSync("/dev/shm").filter(f => f.startsWith("herdr-pm.")).length;
  try {
    await withDeadShm(ROOT + "/tmpdir-temp-leg", async () => {
      const cards = await prov.readCards("magpie", null, "claude", "nas");
      assert.deepEqual(cards.map(c => c.id), ["nas/deepseek"], "a gateway read survives a dead RAM channel via the temp leg");
      assert.equal(fs.readdirSync("/dev/shm").filter(f => f.startsWith("herdr-pm.")).length, shmBefore, "nothing landed in /dev/shm (the RAM leg is the refused one)");
      assert.deepEqual(fs.readdirSync(ROOT + "/tmpdir-temp-leg").filter(f => f.startsWith("herdr-pm.")), [], "the temp handoff files died with the read (trap)");
    });
  } finally {
    fs.rmSync(ROOT + "/mgmt-fixture.json", { force: true });
    delete process.env.MAGPIE_RIG_FIXTURE;
    herdr.setShared(prov.POOLS, {});
  }
  ok("ADR 19 seam: dead RAM channel → temp-file read end-to-end, trap cleans up");
}

// --- launch/join channel unification: the same dead-RAM posture must carry
// launches and join via the temp file too — the credential never rides
// argv (today's inline fallback puts it in terminals.json forever), the
// recorded command keeps only the file path, and join is un-blocked.
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify({
    adminKey: "mk-rig", plainKeys: [], models: { pool: [] },
    routes: { providers: { providers: [{ id: "deepseek", name: "DeepSeek" }] }, "routing-groups": { groups: [] } },
  }));
  process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture.json";
  delete process.env.MAGPIE_RIG_MODE;
  herdr.setShared(prov.POOLS, { nas: { name: "NAS", endpoint: "pool.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" } });
  const shmBefore = fs.readdirSync("/dev/shm").filter(f => f.startsWith("herdr-pm.")).length;
  const claudeCard = { name: "Rig Temp", current: true, settings: { env: { ANTHROPIC_AUTH_TOKEN: "sk-rig-temp" } } };
  const poolCard = { id: "nas/deepseek", name: "DeepSeek", kind: "pool-provider", payload: { id: "deepseek" }, pool_prefix: "nas" };
  try {
    await withDeadShm(ROOT + "/tmpdir-launch-leg", async () => {
      const tmp = ROOT + "/tmpdir-launch-leg";
      // claude launch: the settings blob plants into the temp dir; the secret
      // appears nowhere in the recorded argv
      const argv = await prov.launchArgv(claudeCard, [], null, "claude", null, {});
      assert(!JSON.stringify(argv).includes("sk-rig-temp"), "claude launch: the token never rides argv");
      assert(JSON.stringify(argv).includes(tmp) && JSON.stringify(argv).includes("herdr-pm."), "claude launch: the recorded command carries the temp file path");
      // the MCP-carry legs (handoffSourced — where the removed inline
      // fallbacks lived): sourced assignments ride the temp file too
      const hs = await prov.handoffSourced(null, [["PMX", "sk-hs-secret"]], "PMX", "echo ok");
      assert(!JSON.stringify(hs).includes("sk-hs-secret"), "mcp-carry leg: sourced secrets never ride argv");
      assert(JSON.stringify(hs).includes(tmp), "mcp-carry leg: the assignments ride the temp file path");
      // pool codex launch: MAGPIE_API_KEY via the temp handoff, not env argv
      const poolArgv = await prov.launchPool(poolCard, [], null, "codex");
      assert(!JSON.stringify(poolArgv).includes("gk-1"), "pool codex launch: the launch key never rides argv");
      assert(JSON.stringify(poolArgv).includes(tmp), "pool codex launch: the launch key rides the temp file path");
      // join: un-blocked on a no-RAM machine — the key rides the temp file
      const join = await prov.poolProvisionArgv(null, "nas", false);
      assert(!join.join("").includes("gk-1"), "join: the gateway key never rides argv");
      assert(join.join("").includes(tmp) && /f='[^']*herdr-pm\./.test(join.join("")), "join: the key is read from the temp file via the f= assignment");
      assert(/^f='[^']*herdr-pm\.[A-Za-z0-9.\/]*'; trap 'rm -f "\$f"' EXIT INT TERM; /.test(join[2]), "join: the key file's trap opens the script (curlGet shape) — it fires even when the installer fails first");
      assert.equal(fs.readdirSync("/dev/shm").filter(f => f.startsWith("herdr-pm.")).length, shmBefore, "nothing landed in /dev/shm anywhere (the RAM leg is dead)");
    });
  } finally {
    fs.rmSync(ROOT + "/mgmt-fixture.json", { force: true });
    delete process.env.MAGPIE_RIG_FIXTURE;
    herdr.setShared(prov.POOLS, {});
  }
  ok("launch/join channel: dead RAM → temp-file handoff, secrets never in argv");
}

// --- installer (sheet-compat T2): p1-install.sh against both factory shapes ---
{
  const REPO = ROOT + "/../..";
  const FACTORY = {
    sheet: {
     "id": "root",
     "type": "row",
     "children": [
      {
       "id": "sidebar",
       "type": "column",
       "children": [
        {
         "id": "sidebar-top",
         "type": "block",
         "size": {
          "px": 46
         },
         "content": {
          "mod": "sheet-side"
         }
        },
        {
         "id": "spaces",
         "type": "block",
         "size": {
          "weight": 1
         },
         "content": {
          "mod": "sheet-side"
         }
        },
        {
         "id": "sidebar-footer",
         "type": "block",
         "size": {
          "px": 32
         },
         "content": {
          "mod": "sheet-side"
         }
        }
       ]
      },
      {
       "id": "work",
       "type": "column",
       "children": [
        {
         "id": "tabs",
         "type": "block",
         "size": {
          "px": 46
         },
         "content": {
          "mod": "sheet-tabs"
         }
        },
        {
         "id": "work-body",
         "type": "row",
         "resizable": false,
         "children": [
          {
           "id": "sheet-left-margin",
           "type": "row",
           "size": {
            "px": 8
           },
           "hidden": true,
           "children": []
          },
          {
           "id": "sheet",
           "type": "row",
           "children": [
            {
             "id": "main",
             "type": "block",
             "content": {
              "tab": "active"
             }
            },
            {
             "id": "panel",
             "type": "column",
             "children": [
              {
               "id": "panel-body",
               "type": "stack",
               "children": [
                {
                 "id": "files",
                 "type": "block",
                 "content": {
                  "mod": "files"
                 }
                }
               ]
              }
             ]
            }
           ]
          },
          {
           "id": "sheet-right-margin",
           "type": "row",
           "size": {
            "px": 8
           },
           "hidden": true,
           "children": []
          }
         ]
        }
       ]
      }
     ]
    },
    tabs: {
     "id": "root",
     "type": "row",
     "children": [
      {
       "id": "work",
       "type": "column",
       "children": [
        {
         "id": "tabs",
         "type": "block",
         "size": {
          "px": 42
         },
         "content": {
          "mod": "tabs"
         }
        },
        {
         "id": "inner",
         "type": "row",
         "padding": 10,
         "gap": 6,
         "children": [
          {
           "id": "main",
           "type": "block",
           "content": {
            "tab": "active"
           }
          }
         ]
        }
       ]
      }
     ]
    },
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

  // sheet shape: the bar fork replaces the sheet-tabs block in place (its own
  // Providers button — no pill row), the panel docks into work-body under the
  // bar, which spans it again (2026-12-08 ruling)
  const homeS = seedHome("sheet", FACTORY.sheet);
  const runS = install(homeS);
  assert.equal(runS.status, 0, "installer exits 0 on a sheet factory: " + ((runS.stderr || "") + (runS.stdout || "")).slice(-200));
  const cloneS = JSON.parse(fs.readFileSync(homeS + "/layouts/main-rigger.json"));
  const work = cloneS.children.find(c => c.id === "work");
  const bar = work.children[0];
  assert.equal(bar.id, "tabs", "the bar block keeps its factory id");
  assert.equal(bar.content.mod, "provider-menu-tabs", "the bar is the sheet fork");
  assert.deepEqual(bar.size, { px: 46 }, "the bar keeps the factory's px height (no pill row beside it)");
  const body = work.children[1];
  assert.equal(body.id, "work-body", "work-body follows the bar");
  const docked = body.children.find(c => c.content?.mod === "provider-menu");
  assert(docked, "the panel sits inside work-body (under the spanning bar)");
  assert.deepEqual(body.divider, { width: 1, color: "border", hover: "accent", active: "accent" }, "the panel boundary carries the drag divider");
  assert.equal(body.resizable, true, "the docked row is resizable (the factory ships work-body resizable:false — without the flip the handle never renders)");
  assert.equal(docked.size.px, 280, "panel keeps its width spec");
  // the trailing 8px margin hides: the row's resizable flag makes every
  // adjacent-pair divider a drag handle, and panel|margin put one on the
  // panel's RIGHT edge — against the window edge, nothing useful to drag
  const dockedAt = body.children.indexOf(docked);
  const trailing = body.children[dockedAt + 1];
  assert(trailing && String(trailing.id).endsWith("-margin") && trailing.hidden === true, "the trailing margin hides — no drag handle on the panel's right edge");
  assert.equal(cloneS.children.length, 2, "no third root column");
  assert.equal(cloneS.cloned_from.name, "main");
  assert.equal(cloneS.cloned_from.base_fp, "fp-sheet");
  assert(fs.existsSync(homeS + "/mods/provider-menu-tabs/main.js"), "sheet fork copied");
  assert(fs.existsSync(homeS + "/mods/my-tabs/main.js"), "tabs fork copied too — both install unconditionally");
  ok("installer (sheet factory): in-place bar fork, work-body dock, lineage stamped, both forks carried");

  // upgrade: a clone docked by the pre-2026-12-08 installer carries the divider
  // but not the resizable flip — the re-run turns the flag on and says so
  body.resizable = false;
  fs.writeFileSync(homeS + "/layouts/main-rigger.json", JSON.stringify(cloneS));
  const runU = install(homeS);
  assert.equal(runU.status, 0, "upgrade run exits 0");
  assert(((runU.stdout || "")).includes("became draggable"), "the resizable flip prints what it did");
  assert.equal(JSON.parse(fs.readFileSync(homeS + "/layouts/main-rigger.json")).children.find(c => c.id === "work").children[1].resizable, true, "the upgrade turn the flag on");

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
  // sheet bar becomes provider-menu-tabs (no pill: the fork carries its own
  // button), panel docks at the root (this hand-made layout has no work-body)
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
  assert.equal(side.children[0].id, "bar", "the walked sheet fork keeps its place (no pill row)");
  assert.equal(side.children[0].content.mod, "provider-menu-tabs", "sheet bar walked to the sheet fork");
  assert.deepEqual(side.children[0].size, { px: 46 }, "the walked bar keeps its own size");
  assert.equal(side.children[1].id, "m", "the layout's own blocks stay put");
  assert.equal(side.children[2].content.mod, "provider-menu", "panel docked into the hand-made sheet layout");
  const runW2 = install(homeT);
  assert.equal(runW2.status, 0, "tabs re-run exits 0");
  const plain = JSON.parse(fs.readFileSync(homeT + "/layouts/plain.json"));
  assert.equal(plain.children[0].id, "tabs-row", "plain tabs bar pill-wrapped");
  assert.equal(plain.children[0].children[0].content.mod, "my-tabs", "plain tabs bar walked to the tabs fork (D5, existing mechanic)");
  ok("installer (walk): per-block wiring on hand-made layouts of both generations");

  // migration: a clone in the FIRST sheet shape (pill row beside the fork,
  // panel as a root-level third column — what this installer shipped before
  // 2026-12-08) moves under the bar and loses the pill on the next run
  const oldShape = { id: "root", type: "row", children: [
      { id: "work", type: "column", children: [
        { id: "tabs-row", type: "row", size: { px: 46 }, children: [
          { id: "tabs", type: "block", size: { weight: 1 }, content: { mod: "provider-menu-tabs" } },
          { id: "provider-toggle", type: "block", size: { px: 104 }, content: { mod: "provider-menu", props: { role: "toggle" } } } ] },
        { id: "work-body", type: "row", resizable: false, children: [
          { id: "sheet-left-margin", type: "row", size: { px: 8 }, hidden: true, children: [] },
          { id: "sheet", type: "row", children: [ { id: "main", type: "block", content: { tab: "active" } } ] },
          { id: "sheet-right-margin", type: "row", size: { px: 8 }, hidden: true, children: [] } ] } ] },
      { id: "provider-menu-panel", type: "block", size: { px: 280 }, min: 200, content: { mod: "provider-menu" } } ],
    cloned_from: { name: "main", version: "0.6.0", base_fp: "fp-sheet" } };
  const homeM = seedHome("migrate", FACTORY.sheet);
  fs.writeFileSync(homeM + "/layouts/main-rigger.json", JSON.stringify(oldShape));
  fs.writeFileSync(homeM + "/shared.json", JSON.stringify({ layout: "main-rigger" }));
  const runM = install(homeM);
  assert.equal(runM.status, 0, "migration run exits 0");
  const migrated = JSON.parse(fs.readFileSync(homeM + "/layouts/main-rigger.json"));
  const mWork = migrated.children.find(c => c.id === "work");
  assert.equal(mWork.children[0].id, "tabs", "the pill row unwraps back to the bare fork block");
  assert.deepEqual(mWork.children[0].size, { px: 46 }, "the fork regains the bar's px height");
  const mBody = mWork.children.find(c => c.id === "work-body");
  const mSpot = mBody.children.findIndex(c => c.content?.mod === "provider-menu");
  assert.notEqual(mSpot, -1, "the panel now sits inside work-body");
  assert.equal(mBody.children[mBody.children.length - 1].id, "sheet-right-margin", "the panel slid in before the trailing margin");
  assert.deepEqual(mBody.divider, { width: 1, color: "border", hover: "accent", active: "accent" }, "the migrated boundary gets the drag divider");
  assert.equal(mBody.resizable, true, "the migrated row flips resizable on (the flag ships false in the factory)");
  assert.equal(migrated.children.length, 1, "no third root column any more");
  assert(((runM.stdout || "")).includes("moved under the tab bar"), "the migration prints what it did");
  assert(((runM.stdout || "")).includes("pill came out"), "the unwrap prints what it did");
  // a hand-placed panel (no installer id) never moves
  const homeK = seedHome("keep", FACTORY.sheet);
  const handMade = { id: "root", type: "row", children: [
    { id: "my-own-panel", type: "block", size: { px: 280 }, content: { mod: "provider-menu" } },
    { id: "work", type: "column", children: [
      { id: "tabs", type: "block", size: { px: 46 }, content: { mod: "sheet-tabs" } },
      { id: "work-body", type: "row", children: [ { id: "sheet", type: "row", children: [ { id: "main", type: "block" } ] } ] } ] } ] };
  fs.writeFileSync(homeK + "/layouts/keep.json", JSON.stringify(handMade));
  const runK = install(homeK);
  assert.equal(runK.status, 0, "keep run exits 0");
  const kept = JSON.parse(fs.readFileSync(homeK + "/layouts/keep.json"));
  assert.equal(kept.children[0].id, "my-own-panel", "a hand-placed panel block never moves");

  // a clone from BEFORE the margin fix (panel docked, margin visible) loses
  // the right-edge handle on the next run: the margin flips to hidden
  const homeR = seedHome("rerun", FACTORY.sheet);
  fs.mkdirSync(homeR + "/layouts", { recursive: true });
  const preFix = JSON.parse(fs.readFileSync(homeS + "/layouts/main-rigger.json"));
  const preBody = preFix.children.find(c => c.id === "work").children.find(c => c.id === "work-body");
  preBody.children[preBody.children.indexOf(preBody.children.find(c => c.id === "provider-menu-panel")) + 1].hidden = false;
  fs.writeFileSync(homeR + "/layouts/main-rigger.json", JSON.stringify(preFix));
  fs.writeFileSync(homeR + "/shared.json", JSON.stringify({ layout: "main-rigger" }));
  const runR = install(homeR);
  assert.equal(runR.status, 0, "re-run exits 0");
  const rerun = JSON.parse(fs.readFileSync(homeR + "/layouts/main-rigger.json"));
  const rBody = rerun.children.find(c => c.id === "work").children.find(c => c.id === "work-body");
  const rPanel = rBody.children.findIndex(c => c.id === "provider-menu-panel");
  assert.notEqual(rPanel, -1, "the re-run keeps the panel");
  const rAfter = rBody.children[rPanel + 1];
  assert(rAfter && String(rAfter.id).endsWith("-margin") && rAfter.hidden === true, "a pre-fix clone's visible margin flips to hidden on the next run");
  assert(((runR.stdout || "")).includes("margin hides"), "the margin flip prints what it did");
  ok("installer (migration): first-sheet-shape clones move under the bar + lose the pill; hand-placed panels keep; the right-edge margin hides");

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

  // --- (d) round (建议 4+7): the installer re-wires only layouts it last
  // wrote — a baseline copy per layout, byte-compared; an edited layout keeps
  // its wiring and the summary says so; no baseline = first-install behavior
  // and the baseline lands (裁定 5). The managed manifest is the sole handoff
  // to the key section; exclusivity: a skipped (own-look) layout is neither
  // managed nor bound.
  {
    const homeD = seedHome("base", FACTORY.sheet);
    fs.writeFileSync(homeD + "/layouts/plain.json", JSON.stringify({ id: "root", type: "row", children: [
      { id: "bar", type: "block", size: { px: 42 }, content: { mod: "tabs" } },
      { id: "m", type: "block" } ] }));
    fs.writeFileSync(homeD + "/shared.json", JSON.stringify({ layout: "main" }));
    const runD = install(homeD);
    assert.equal(runD.status, 0, "baseline round exits 0");
    const plainD = JSON.parse(fs.readFileSync(homeD + "/layouts/plain.json"));
    assert.equal(plainD.children[0].children[0].content.mod, "my-tabs", "no baseline = walked (first-install case, 裁定 5)");
    const blPath = homeD + "/layouts/.state/installer/baseline-plain.json";
    assert(fs.existsSync(blPath), "the baseline copy lands on the first install");
    assert(fs.readFileSync(blPath).equals(fs.readFileSync(homeD + "/layouts/plain.json")), "the baseline is the installer's own output, byte for byte");
    const manPath = homeD + "/layouts/.state/installer/managed.json";
    assert(fs.existsSync(manPath), "the managed manifest lands (建议 7's sole handoff)");
    const manifest = JSON.parse(fs.readFileSync(manPath));
    assert(Array.isArray(manifest), "the manifest is a JSON array");
    assert(manifest.includes("plain") && manifest.includes("main-rigger"), "the manifest names the panel-carrying layouts (walked + clone)");

    // the B12 scenario: the user un-forks the bar — the wiring is NOT
    // re-applied, the summary names the kept edits, the baseline stays frozen
    const edited = JSON.parse(fs.readFileSync(homeD + "/layouts/plain.json"));
    edited.children[0].children[0].content.mod = "tabs";
    edited.custom = "mine";
    fs.writeFileSync(homeD + "/layouts/plain.json", JSON.stringify(edited));
    const runE = install(homeD);
    assert.equal(runE.status, 0, "edited-layout run exits 0");
    const afterE = JSON.parse(fs.readFileSync(homeD + "/layouts/plain.json"));
    assert.equal(afterE.children[0].children[0].content.mod, "tabs", "the user's un-fork survives — the wiring is not re-applied");
    assert.equal(afterE.custom, "mine", "the user's edit survives verbatim");
    assert(/your edits/.test(runE.stdout), "the summary names the kept edits");
    assert(fs.readFileSync(blPath).equals(fs.readFileSync(homeD + "/layouts/.state/installer/baseline-plain.json")), "the baseline stays frozen while the layout is edited");

    // restoring the baseline bytes re-arms the wiring
    fs.copyFileSync(blPath, homeD + "/layouts/plain.json");
    const runF = install(homeD);
    assert.equal(runF.status, 0, "restored-layout run exits 0");
    assert.equal(JSON.parse(fs.readFileSync(homeD + "/layouts/plain.json")).children[0].children[0].content.mod, "my-tabs", "restoring the baseline bytes re-arms the wiring");

    // the legacy rename (pre-baseline upgrade): a main-providers home
    // renames cleanly — layout, app click state and baseline carry over,
    // the walk runs, and the script exits 0 (the outer review's B1: the
    // state-dir constant used to be referenced before definition here)
    const homeL = seedHome("legacy", FACTORY.sheet);
    const legacyClone = { id: "root", type: "row", custom: "legacy-marker",
      cloned_from: { name: "main", version: "0.6.0", base_fp: "fp-sheet" }, children: [
        { id: "work", type: "column", children: [
          { id: "tabs", type: "block", size: { px: 46 }, content: { mod: "sheet-tabs" } },
          { id: "work-body", type: "row", children: [ { id: "sheet", type: "row", children: [ { id: "main", type: "block" } ] } ] } ] } ] };
    fs.writeFileSync(homeL + "/layouts/main-providers.json", JSON.stringify(legacyClone));
    fs.mkdirSync(homeL + "/layouts/.state", { recursive: true });
    fs.writeFileSync(homeL + "/layouts/.state/main-providers.json", JSON.stringify({ clicks: 1 }));
    fs.writeFileSync(homeL + "/shared.json", JSON.stringify({ layout: "main-providers" }));
    const runL = install(homeL);
    assert.equal(runL.status, 0, "the legacy upgrade run exits 0: " + ((runL.stderr || "") + (runL.stdout || "")).slice(-200));
    assert(fs.existsSync(homeL + "/layouts/main-rigger.json"), "the legacy layout is renamed to the user clone");
    assert(JSON.parse(fs.readFileSync(homeL + "/layouts/main-rigger.json")).custom === "legacy-marker", "the legacy clone's content carries over");
    assert(fs.existsSync(homeL + "/layouts/.state/installer/baseline-main-rigger.json"), "the new name lands with its own baseline (carried if one existed, laid fresh here — this fixture seeds none)");
    assert(fs.existsSync(homeL + "/layouts/.state/main-rigger.json") && !fs.existsSync(homeL + "/layouts/.state/main-providers.json"), "the app's own click state is renamed too, never stranded");
    assert(fs.readFileSync(homeL + "/layouts/.state/installer/baseline-main-rigger.json").equals(fs.readFileSync(homeL + "/layouts/main-rigger.json")), "the carried baseline is byte-current after the upgrade run re-wires");
    fs.rmSync(homeL, { recursive: true, force: true });

    // exclusivity (建议 7): a skipped own-look layout is neither managed nor bound
    fs.writeFileSync(homeD + "/layouts/w98skin.json", JSON.stringify({ id: "root", type: "row",
      cloned_from: { name: "win98" }, children: [ { id: "x", type: "block" } ] }));
    const runG = install(homeD);
    assert.equal(runG.status, 0, "exclusivity run exits 0");
    const man2 = JSON.parse(fs.readFileSync(manPath));
    assert(!man2.includes("w98skin"), "a skipped own-look layout is not in the manifest");
    const keysD = JSON.parse(fs.readFileSync(homeD + "/keys.json"));
    assert.equal((keysD["layout:w98skin"] ?? {})["alt-p"], undefined, "no binding lands on a skipped layout");
    assert.equal((keysD["layout:plain"] ?? {})["alt-p"], "layout.toggle:provider-menu-panel", "the managed layout keeps its binding");
    fs.rmSync(homeD, { recursive: true, force: true });
    ok("installer (baseline): edited layouts keep their wiring and say so, restored bytes re-arm, no-baseline walks and lays the copy; the manifest handoff is exclusive");
  }

  for (const h of ["sheet", "tabs", "migrate", "keep", "rerun"])
    fs.rmSync(`${ROOT}/homeInst-${h}`, { recursive: true, force: true });
}

// --- (c) round (optimization recommendations 2+3): consent gate
// single-sourcing, info-mandatory launchArgv, shared read-failure kinds ------
{
  const prov = await import("./providers.js");
  // launchArgv's info is required (the (b) ruling): the carry audit rides it,
  // and a caller-side bypass was exactly the agent-menu gap (B9) — a missing
  // info is now a loud programmer error, never a silent audit skip
  await assert.rejects(() => prov.launchArgv({ name: "x", settings: {} }, [], "A", "claude", "A"),
    /info/, "launchArgv without info throws — the audit out-param is mandatory");
  const infoReq = {};
  await prov.launchArgv({ name: "x", settings: {} }, [], "A", "claude", "A", infoReq);
  assert(infoReq.audit, "an empty info object still receives the audit");
  // one consent memory across both entries: the key is spelled once, in the
  // shared twin, keeping the shipped string (existing user memories stay valid)
  assert.equal(prov.BORROW_OK, "provider-menu.borrowOk", "the borrow memory key keeps its shipped spelling");
  // 建议 3: the read-failure classification is single-sourced — the two
  // presentation faces map kinds, never their own regexes
  assert.equal(prov.readFailureKind("command not found: sqlite3"), "sqlite3", "kind: sqlite3 missing");
  assert.equal(prov.readFailureKind("Unable to open the database file: /h/.cc-switch/cc-switch.db"), "nodb", "kind: database not found");
  assert.equal(prov.readFailureKind("no such table: providers"), "other", "kind: anything else");
  assert.equal(prov.readFailureKind(""), "other", "an empty note classifies as other");
  // the menu's gate is built from the shared pieces — source pins (the
  // dialog flow itself is UI; the panel's borrowDialog construction is the
  // battle-tested precedent it mirrors)
  const menu = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/main.js"), "utf8");
  assert(menu.includes("BORROW_OK"), "the menu reads the shared pair memory");
  assert(menu.includes("handoffAvailable"), "the menu asks only when the target has no RAM channel");
  assert(menu.includes("crossSourceClass"), "the menu refuses manager-anchored payloads like the panel");
  assert(/launchArgv\([^()]*?,\s*info\s*\)/.test(menu), "the menu passes info to launchArgv — the audit rides");
  assert(menu.includes('mode: "borrow"'), "the menu opens its own borrow dialog (U2 = survives, so 4.1)");
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  assert(panel.includes("readFailureKind"), "the panel's hint takes the shared classification");
  assert(panel.includes("BORROW_OK"), "the panel reads the shared pair-memory constant");
  assert(!panel.includes('"provider-menu.borrowOk"'), "the key string is spelled once (providers.js exports it)");
  // no dangling local spelling: after stripping the shared name, a bare
  // BORROW token is a runtime ReferenceError node --check cannot see (the
  // outer review's B1) — pin it on both mains
  for (const [label, text] of [["panel", panel], ["menu", menu]])
    assert(!/\bBORROW\b/.test(text.replace(/BORROW_OK/g, "")), "no bare BORROW token left in the " + label + " (dangling local spelling)");
  assert(!/\/sqlite3\|/.test(panel), "the panel writes no read-failure regex of its own");
  assert(!/\/sqlite3\|/.test(menu), "the menu writes no read-failure regex of its own");
  ok("consent gate single-sourcing: info mandatory, one pair memory, shared hint kinds, menu gate pins");
}

// --- (e) round (建议 5, ruled 2026-12-11): the provision memory is
// context-bound --------------------------------------------------------------
// A remembered "direct" carries the client presence it was made under; when
// the machine's client presence has flipped since (a client appeared or went
// missing), the record is stale and the dialog asks again instead of
// trusting the old answer. Legacy bare strings (records written before the
// shape) read as client null — matching any presence, grandfathered.
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  herdr.setShared(prov.MAGPIE_OK, {});
  herdr.setShared(prov.MAGPIE_AUTO, {});
  assert.equal(prov.provisionFresh(null, "install"), true, "a missing record is not stale");
  // legacy bare strings read through, bound to nothing
  herdr.setShared(prov.MAGPIE_OK, { A: { nas: "direct" } });
  assert.deepEqual(prov.provisionChoice("A", "nas"), { choice: "direct", client: null }, "a legacy bare string reads as {choice, client: null}");
  assert.equal(prov.provisionFresh(prov.provisionChoice("A", "nas"), "install"), true, "a legacy record is fresh against an install probe");
  assert.equal(prov.provisionFresh(prov.provisionChoice("A", "nas"), "join"), true, "a legacy record is fresh against a join probe too");
  // made as an install (no client) -> stale when a client appears
  prov.rememberProvision("A", "nas", "direct", false);
  assert.deepEqual(prov.provisionChoice("A", "nas"), { choice: "direct", client: false }, "the record keeps its client snapshot");
  assert.equal(prov.provisionFresh(prov.provisionChoice("A", "nas"), "install"), true, "no client then, no client now -> fresh");
  assert.equal(prov.provisionFresh(prov.provisionChoice("A", "nas"), "join"), false, "a client appeared -> stale, the dialog asks again");
  // made as a join (client present) -> stale when it goes missing
  prov.rememberProvision("A", "nas", "direct", true);
  assert.equal(prov.provisionFresh(prov.provisionChoice("A", "nas"), "join"), true, "client then, client now -> fresh");
  assert.equal(prov.provisionFresh(prov.provisionChoice("A", "nas"), "install"), false, "the client went missing -> stale");
  prov.rememberProvision("A", "nas", "provision", true);
  assert.deepEqual(prov.provisionChoice("A", "nas"), { choice: "provision", client: true }, "provision records carry the snapshot too");
  prov.rememberProvision("A", "nas", null);
  assert.equal(prov.provisionChoice("A", "nas"), null, "null still clears (the chip's write)");
  assert.equal(prov.autoProvision("A"), true, "the master switch is untouched by the shape");
  // panel wiring: the skip consults freshness, the dialog records snapshots
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  assert(panel.includes("provisionFresh(mem, state.action)"), "the skip condition asks whether the record is still true of the machine as probed now");
  assert(panel.includes('rememberProvision(this.pvMachine, poolId, "provision", this.pvAction === "join")'), "the provision leg records its client snapshot");
  assert(panel.includes('rememberProvision(this.pvMachine, poolId, "direct", this.pvAction === "join")'), "the direct leg records its client snapshot");
  assert(panel.includes('.choice === "direct"'), "the chip reads the wrapped shape");
  const menu = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/main.js"), "utf8");
  assert(!menu.includes("provisionChoice") && !menu.includes("provisionFresh") && !menu.includes("MAGPIE_OK") && !menu.includes("provider-menu.magpie.ok"), "agent-menu never reads the provision memory, by any of its names (its targets are already connected)");
  ok("provision memory is context-bound: client snapshot recorded, a flip re-asks, legacy strings grandfathered");
  herdr.setShared(prov.MAGPIE_OK, {});
}

// --- grok harness leg (H2): registry, classify, vendor launch shape, MCP-none,
// pool launch shape, cardNote, honest empty state. Every shape pins an
// H1-measured fact (docs/guide-harness.md § The measured launch surface).
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");

  // AC-1: the registry carries the third leg
  assert.equal(prov.HARNESS.grok?.title, "Grok", "the HARNESS registry carries grok");

  // the app agent-table unification: grok and cursor entries are ONE CLI
  // (the 2.0 compat name); availability and names ride herdr's table —
  // the mod never probes agents itself
  assert.deepEqual(prov.HARNESS_AGENTS, { claude: ["claude"], codex: ["codex"], grok: ["grok", "cursor"], pi: ["pi"] }, "each harness names the app agent entries it unifies");
  const A = (key, installed, name) => ({ key, installed, name, run: [key], icon: "i", tint: true });
  const gT = A("grok", true, "Grok"), gF = A("grok", false, "Grok"), cT = A("cursor", true, "Cursor"), cF = A("cursor", false, "Cursor");
  assert.deepEqual(prov.harnessAgent("grok", [gT, cT]), { installed: true, name: "Grok", pick: gT }, "both entries installed → the harness-first name and entry");
  assert.deepEqual(prov.harnessAgent("grok", [gF, cT]), { installed: true, name: "Cursor", pick: cT }, "only the cursor entry installed → installed under its app name and entry (its run command works there)");
  assert.deepEqual(prov.harnessAgent("grok", [gT, cF]), { installed: true, name: "Grok", pick: gT }, "only the grok entry installed → its own name and entry");
  assert.deepEqual(prov.harnessAgent("grok", [gF, cF]), { installed: false, name: "Grok", pick: gF }, "entries present, none installed → not installed, first mapped entry as pick");
  assert.equal(prov.harnessAgent("grok", []), null, "no mapped entries → null (caller keeps its fallback title)");
  const cl = A("claude", true, "Claude Code");
  assert.deepEqual(prov.harnessAgent("claude", [cl]), { installed: true, name: "Claude Code", pick: cl }, "single-entry harnesses carry the app's name and entry (Claude Code, not Claude)");

  // AC-2: classify verdicts
  const cls = s => prov.HARNESS.grok.classify(s, {}, null);
  assert.deepEqual(cls({ api_key: "k" }), { launchable: true, reason: "" }, "a keyed grok card launches");
  assert.deepEqual(cls({}), { launchable: false, reason: "no-key" }, "a keyless grok card dims with no-key");
  assert.deepEqual(cls({ api_key: "   " }), { launchable: false, reason: "no-key" }, "a blank key is no key");
  assert.equal(prov.crossSourceClass({ kind: "vendor", launchable: true, settings: { api_key: "k", base_url: "http://127.0.0.1:3425" } }, "grok"), "manager", "a loopback-anchored grok row classifies manager (invariant 8, D7)");
  assert.equal(prov.crossSourceClass({ kind: "vendor", launchable: true, settings: { api_key: "k", base_url: "https://api.example.invalid/v1" } }, "grok"), "vendor", "a public-endpoint grok row stays vendor");
  assert.equal(prov.crossSourceClass({ kind: "vendor", launchable: true, settings: { api_key: "k" } }, "grok"), "vendor", "no base_url → vendor");

  // AC-3: vendor launch shape
  const info = {};
  const card = { name: "Rig Grok", settings: { api_key: "sk-rig-grok", base_url: "http://127.0.0.1:3999", model: "grok-4.7" } };
  const argv = await prov.launchArgv(card, [], "A", "grok", "A", info);
  const script = String(argv[argv.length - 1]);
  assert(script.includes('XAI_API_KEY="$s"'), "the key rides the handoff $s, never a value");
  assert(!JSON.stringify(argv).includes("sk-rig-grok"), "the key value never appears in the recorded argv");
  assert(script.includes('h="$(mktemp -d') && script.includes('GROK_HOME="$h"') && script.includes("herdr-grok-home"), "GROK_HOME pins a fresh per-launch scratch home (the measured auth-precedence dissolution)");
  assert(script.includes("scratch home failed"), "a failed mktemp dies loudly — no empty GROK_HOME ever reaches grok");
  assert(!script.includes("$HOME/.grok") && !script.includes("~/.grok"), "the launch never points at the real ~/.grok (path values only — the ancestry glob */.grok/* is a pattern, not a path)");
  assert(!script.includes("GROK_XAI_API_BASE_URL="), "a card base_url defines the model in the config, not the env knob");
  assert(script.includes("'-m' 'grok-4.7'"), "the card's model pins via -m");
  assert(script.includes('"$b"') && script.includes("command -v grok") && script.includes(".local/bin/grok") && script.includes("cursor-agent") && script.includes("command -v agent") && script.includes(".local/bin/agent"), "the launch resolves the whole family itself (PATH, ~/.local/bin, cursor-agent, then the cursor entry's agent — the GUI PATH is short)");
  assert(script.includes("grok is not installed") && script.includes("compat names"), "the resolution dies loudly when nothing resolves");
  assert(script.includes("--version 2>/dev/null") && script.includes("grep -qi grok") && script.includes("*/.grok/*"), "the resolved binary passes a surface gate — the grok install's ~/.grok ancestry or a version line naming grok (an unmigrated agent is the Cursor CLI: same name, wrong surface)");
  assert(script.includes("Cursor CLI, not Grok Build"), "the unmigrated surface dies honestly with the migration sentence — never a launch onto the user's cursor.com identity");
  assert(script.includes('[model."grok-4.7"]') && script.includes('base_url = "http://127.0.0.1:3999/v1"'), "an endpoint defines the model as BYOK in the scratch home's config.toml (the URL gains its /v1)");
  assert(script.includes('env_key = "XAI_API_KEY"'), "the config reads the key from the environment — no secret ever lands on disk");
  assert(script.includes('api_backend = "chat_completions"'), "no advertisement → the chat-completions default (the env override pins Responses, which the daemon rejects)");
  assert(script.includes('> "$h/config.toml"'), "the config lands in the scratch home");
  assert(!script.includes("GROK_XAI_API_BASE_URL="), "the config path drops the env override (the -u guard word carries no =)");
  const rcProbe = await (async () => { herdr.setShared(prov.RC, { A: true }); const a = await prov.launchArgv(card, [], "A", "grok", "A", {}); herdr.setShared(prov.RC, {}); return String(a[a.length - 1]); })();
  assert(rcProbe.includes('"$b"') && rcProbe.includes("command -v agent"), "rc mode resolves in the pane's shell too — a cursor-only machine launches the compat command, not a missing grok");
  assert(!rcProbe.includes("bash -lic") && !rcProbe.includes("bash -ic"), "grok never spawns an inner login shell — the resolved path is absolute and grok has no alias convention");
  assert(script.indexOf("-u 'XAI_API_KEY'") < script.indexOf('XAI_API_KEY="$s"'), "unsets precede the key assignment (env(1) processes its arguments in order)");
  for (const u of prov.GROK_UNSET) {
    assert(script.includes("-u '" + u + "'"), "env -u clears " + u + " (the exported guard list, walked in full)");
  }
  assert(info.audit, "the vendor launch fills the audit");
  const laudit = await prov.launchAudit(card, "B", "A", "grok");
  assert(laudit && Array.isArray(laudit.findings) && laudit.findings.length === 0 && !("hooks" in laudit), "the grok borrow line rides the codex audit shape (no hooks field, no path slots)");
  // bare card: no endpoint word, no model word
  const bare = await prov.launchArgv({ name: "Bare Grok", settings: { api_key: "k" } }, [], "A", "grok", "A", {});
  const bareScript = String(bare[bare.length - 1]);
  assert(!bareScript.includes("GROK_XAI_API_BASE_URL="), "no base_url → no endpoint assignment (api.x.ai default; the -u guard word is always there)");
  assert(!bareScript.includes("'-m'"), "no model → no -m word");
  // rc mode keeps every pin
  herdr.setShared(prov.RC, { A: true });
  const rcArgv = await prov.launchArgv(card, [], "A", "grok", "A", {});
  const rcScript = String(rcArgv[rcArgv.length - 1]);
  assert(!/bash -l?ic /.test(rcScript), "grok never spawns an inner login shell — the pane's own shell resolves the family command and execs the absolute path");
  assert(rcScript.includes('XAI_API_KEY="$s"'), "the rc handoff still carries the key as $s");
  assert(rcScript.includes('GROK_HOME="$h"') && rcScript.includes("mktemp -d"), "rc mode keeps the scratch-home pin");
  assert(rcScript.includes("grok-4.7") && rcScript.includes("-m"), "rc mode keeps the model pin (the words ride the outer quoting, escapes and all)");
  herdr.setShared(prov.RC, {});

  // AC-4: grok has no per-launch MCP surface (fit gate criterion 6)
  assert.deepEqual(await prov.readMcps("A", "grok"), {}, "grok never carries MCP");

  // AC-6: cardNote words
  assert(prov.cardNote({ name: "Nokey", reason: "no-key" }, "grok").includes("no API key"), "the no-key sentence renders for grok");
  assert(prov.cardNote({ name: "Odd", reason: "mystery" }, "grok").includes("not an env-form API card"), "unknown reasons keep the shared fallback sentence");

  // AC-7: honest empty state (a machine whose db holds no grok-family row;
  // A now carries cc-switch's built-in official card under grokbuild)
  fs.mkdirSync(B + "/.cc-switch", { recursive: true });
  fs.rmSync(B + "/.cc-switch/cc-switch.db", { force: true });
  const seedB = spawnSync("sqlite3", [B + "/.cc-switch/cc-switch.db", "CREATE TABLE providers (name TEXT, category TEXT, settings_config TEXT, meta TEXT, is_current INTEGER, sort_index INTEGER, app_type TEXT);\nCREATE TABLE settings (key TEXT, value TEXT);"]);
  assert.equal(seedB.status, 0, "seed B db: " + seedB.stderr);
  assert.deepEqual(await prov.readProviders("B", "grok"), [], "no grok-family rows read as an honest empty list");
  const gA = await prov.readProviders("A", "grok");
  assert.equal(gA.length, 3, "the spellings coexist: the official cards (grokbuild, unbound + bound) and the keyed row (grok)");
  assert(gA.some(c => c.name === "Rig Grok Keyed" && c.launchable === true), "a plain app_type='grok' keyed row reads launchable beside the official card (outer N1)");
  ok("grok leg vendor: registry, classify, scratch-home launch shape, unset guard, MCP none, cardNote, honest empty state");

  // 3b: the availability signal follows the launch target, not the panel host
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  assert(panel.includes("knownAgents({ on: machine })"), "the panel asks availability on the launch target machine");
  assert(panel.includes('[machine ?? ""]: this.agents'), "the per-machine cache is keyed by the target machine");
  assert(!panel.includes('setShared(KNOWN, { ...shared(KNOWN), "": this.agents })'), "the local-only KNOWN write is gone");
  assert(panel.includes("harnessAgent(app, this.agents)"), "the panel section merges the harness's app-table entries");
  assert(panel.includes("?.name ?? HARNESS[app].title"), "tab names carry the app's agent name (Claude Code, not Claude)");
  const menuSrc = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/main.js"), "utf8");
  assert(menuSrc.includes("!m?.installed"), "the menu's providers attach rides the merged view (a cursor-only machine attaches the grok submenu)");
  // one CLI, one row: the compat entry (cursor) hides while the family's merged view is actually installed
  assert(menuSrc.includes("keys.includes(key) && keys[0] !== key"), "the menu detects secondary agent-table entries (cursor is grok's compat name)");
  assert(menuSrc.includes("usable(a) && !hidden(a))"), "the digit list rides the merged usability view (a cursor-only machine's digit reaches the family row)");
  assert(menuSrc.includes("!usable(a) && !hidden(a)).slice(0, 2)"), "the not-installed tail drops the hidden secondary entry too");
  assert(menuSrc.includes("harnessAgent(m[0], this.agents)?.installed === true"), "a secondary entry hides only while the family row is attached — with nothing installed the app's own rows render (honest not-installed, working direct launch)");
  assert(menuSrc.includes("{ ...(m.pick ?? a), key: a.key }"), "the family row wears the pick entry's face — the name, icon and run command of the entry the machine actually has (Cursor on a cursor-only machine)");
  assert(menuSrc.includes("const launch = m?.pick ?? agent;"), "the digit launches the pick entry's command (agent, not a missing grok)");
  assert(!menuSrc.includes("x.key === m[1][0]"), "the entry-presence suppression is gone (it hid a working cursor row on machines the probe misses)");
  // source-aware submenu honesty: the panel's source choice names the loading, failure and empty faces
  assert(menuSrc.includes('this.src = src === "magpie" ? "gateway" : "cc-switch"'), "the submenu knows which source it is reading before the first row renders");
  assert(menuSrc.includes('"Reading gateway providers…"') && menuSrc.includes('"Reading providers…"'), "the loading line names the gateway when reading one, and stays neutral until the source resolves");
  assert(menuSrc.includes("text_size(12.3).text_color(t.dim).child(this.note)"), "a gateway read failure renders its own sentence verbatim (it already names address, machine and detail)");
  assert(menuSrc.includes("No providers on the gateway yet"), "the gateway empty state points at the gateway's panel, not cc-switch");
  assert(menuSrc.includes('this.src === "gateway" ? "gateway" : "cc-switch", true'), "even a dim row's tag rides the source");

  // AC-5: pool launch (the magpie fixture from the claude pool pins, app="grok")
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify({
    adminKey: "mk-rig",
    plainKeys: ["gk-share"],
    models: {
      pool: [{ id: "deepseek/deepseek-chat", context_window: 131072, max_output_tokens: 16384, display_name: "DeepSeek Chat" }, "deepseek/deepseek-reasoner"],
      client: [{ id: "nas/deepseek/deepseek-chat", context_window: 131072, max_output_tokens: 16384, display_name: "DeepSeek Chat", api_types: ["responses", "chat_completions"] }, "nas/deepseek/deepseek-reasoner", { id: "nas/auto/daily", display_name: "Daily" }],
    },
    routes: {
      providers: { providers: [{ id: "deepseek", name: "DeepSeek", models: ["deepseek/deepseek-chat", "deepseek/deepseek-reasoner"], account: {agent: "cursor", user: "rig@example.com", plan: "pro"} }] },
      "routing-groups": { groups: [{ id: "office", name: "Office", ref: "auto/daily", members: [] }] },
    },
  }));
  process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture.json";
  delete process.env.MAGPIE_RIG_MODE;
  herdr.setShared(prov.POOLS, { nas: { name: "NAS", endpoint: "pool.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" } });
  const poolCard = { id: "nas/deepseek", name: "DeepSeek", kind: "pool-provider", payload: { id: "deepseek", account: {agent: "cursor", user: "rig@example.com", plan: "pro"} }, pool_prefix: "nas" };
  const infoP = {};
  process.env.MAGPIE_RIG_MODE = "client-catalog";
  const poolArgv = await prov.launchPool(poolCard, [], "A", "grok", infoP);
  const poolScript = String(poolArgv[poolArgv.length - 1]);
  assert.equal(infoP.pool.mode, "loopback", "the grok pool leg resolves the same P2/P4 duality");
  assert.equal(infoP.pool.endpoint, "http://127.0.0.1:3425");
  assert(poolScript.includes('XAI_API_KEY="$s"'), "the launch key rides the handoff $s");
  assert(poolScript.includes('[model."nas/deepseek/deepseek-chat"]'), "the pool model is defined in the scratch home's config.toml under its quoted catalog id");
  assert(poolScript.includes('base_url = "http://127.0.0.1:3425/v1"'), "the pool endpoint gains its /v1 for the chat-completions surface");
  assert(poolScript.includes('api_backend = "responses"'), "the advertisement leads: api_types listing responses pins grok's native protocol");
  assert(poolScript.includes("context_window = 131072") && poolScript.includes("max_completion_tokens = 16384"), "the catalog's context and output valves ride the config");
  assert(!poolScript.includes("GROK_XAI_API_BASE_URL="), "the config path drops the env override");
  // auth-kind A2 round: the launch names the host-quota leg from the MANAGEMENT
  // answer's account field (the declaration magpie's own UI renders) — the card
  // payload already carries it; the agent-catalog never carries a marker at all
  assert.equal(infoP.loginBacked, true, "a pool-provider card whose management entry carries account raises info.loginBacked (behind the shipped model gate)");
  {
    // absence-safe: a routing-group card carries no account — no flag
    const groupCard = { id: "nas/group/office", name: "Office", kind: "pool-group", payload: { id: "office" }, pool_prefix: "nas" };
    const infoG = {};
    await prov.launchPool(groupCard, [], "A", "grok", infoG);
    assert.equal(infoG.loginBacked, undefined, "a routing-group card carries no account → no loginBacked (groups are untagged, staged)");
  }
  {
    // absence-safe: a keyed pool-provider row (payload without account) — no flag
    const keyedCard = { ...poolCard, payload: { id: "deepseek" } };
    const infoK = {};
    await prov.launchPool(keyedCard, [], "A", "grok", infoK);
    assert.equal(infoK.loginBacked, undefined, "a pool-provider card whose management entry carries no account raises no loginBacked");
  }
  {
    // the model gate: with the catalog carrying none of the card's models the
    // picker pins nothing — the flag must NOT rise (the notice would dangle on
    // "this model serves…" with no model to name)
    fs.writeFileSync(ROOT + "/mgmt-fixture-nomodel.json", JSON.stringify({
      adminKey: "mk-rig",
      plainKeys: ["gk-share"],
      models: { pool: [], client: [] },
      routes: {
        providers: { providers: [{ id: "deepseek", name: "DeepSeek", models: ["deepseek/deepseek-chat", "deepseek/deepseek-reasoner"], account: {agent: "cursor", user: "rig@example.com", plan: "pro"} }] },
        "routing-groups": { groups: [] },
      },
    }));
    process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture-nomodel.json";
    const infoM = {};
    await prov.launchPool(poolCard, [], "A", "grok", infoM);
    assert.equal(infoM.model, null, "an empty catalog pins no model");
    assert.equal(infoM.loginBacked, undefined, "without a pinned model the account field raises no loginBacked (the model gate holds)");
    process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture.json";
  }
  const pmSrc = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const pvSrc = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  const twinSrc = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/providers.js"), "utf8");
  assert(pmSrc.includes("its quota is consumed on the gateway host"), "the panel's pool notice renders the host-quota sentence for a login-backed row");
  assert(pmSrc.includes("poolLaunchNote(p, w, info"),
    "doPoolLaunch composes the pool notice through poolLaunchNote (the call-site linkage behind the sentence pin above)");
  ok("doPoolLaunch → poolLaunchNote: the panel composes the pool notice through the exported body, not an inline copy");
  assert(pvSrc.includes("card.payload?.account != null") && twinSrc.includes("card.payload?.account != null"), "both twins read the management entry's account field behind the model gate");
  assert(!pvSrc.includes("auth_kind") && !twinSrc.includes("auth_kind") && !pvSrc.includes("logins") && !twinSrc.includes("logins"), "the v1 catalog path is gone from both twins (the agent-catalog never carries a marker)");
  assert(menuSrc.includes("payload?.account") && pmSrc.includes("payload?.account"), "both faces read the payload's account for the login tag");
  assert(!pmSrc.includes("account.user") && !menuSrc.includes("account.user"), "the identity material (account.user) never enters a render path");
  assert(poolScript.includes("'-m' 'nas/deepseek/deepseek-chat'"), "the pin is the catalog-spelled id (admission validates against it)");
  assert(!poolScript.includes("gk-1"), "the launch key value never appears in the argv");
  assert(!JSON.stringify(poolArgv).includes("mk-rig"), "the admin key never appears anywhere in the launch");
  assert(!poolScript.includes("CLAUDE_CODE_MAX_CONTEXT_TOKENS"), "no claude context valve — grok reads the gateway row's window natively");
  assert(infoP.audit, "the pool leg fills the audit (src=panel host convention)");
  // the planted file holds the launch key, read-then-rm (the rig never runs the launch)
  const m = poolScript.match(/cat '([^']+)'/);
  assert.ok(m, "the key rides a planted file");
  const plantedKey = await herdr.readTextFile(m[1]);
  fs.rmSync(m[1], { force: true });
  assert.equal(plantedKey, "gk-1", "the planted secret is exactly the launch key");
  // the group card pins its auto/<model> ref
  const groupCard = { id: "nas/group/office", name: "Office", kind: "pool-group", payload: { id: "office", ref: "auto/daily" }, pool_prefix: "nas" };
  const groupArgv = await prov.launchPool(groupCard, [], "A", "grok", {});
  assert(String(groupArgv[groupArgv.length - 1]).includes("'-m' 'nas/auto/daily'"), "a group card pins its catalog ref via -m");
  herdr.setShared(prov.POOLS, {});
  fs.rmSync(ROOT + "/mgmt-fixture.json", { force: true });
  delete process.env.MAGPIE_RIG_MODE;
  ok("grok leg pool: same duality, launch-key-only handoff, catalog pin, no claude valves, src audit");
}

// --- pi harness leg (H3): registry, classify, scratch agent-dir launch
// shape, handoff models.json, live MCP seed + cross-machine enabled_pi carry,
// pool launch, official live-home leg, cardNote, honest empty state. Every
// shape pins a 1.10.0-verified fact (docs/pi-coding-agent.research.md).
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  const readPlanted = async (script) => {
    const m = String(script).match(/\. '([^']+)'/);
    assert.ok(m, "the launch carries a planted handoff file");
    const text = await herdr.readTextFile(m[1]);
    fs.rmSync(m[1], { force: true });
    return text;
  };

  // AC-1: the registry carries the fourth leg; the app-table mapping names pi
  assert.equal(prov.HARNESS.pi?.title, "Pi", "the HARNESS registry carries pi");

  // AC-2: classify verdicts — the Pi provider node is cc-switch's models.json node
  const cls = s => prov.HARNESS.pi.classify(s, {}, null);
  const node = { baseUrl: "https://pi.example/v1", api: "openai-completions", apiKey: "sk-pi", models: [{ id: "m1" }, { id: "m2" }] };
  assert.deepEqual(cls(node), { launchable: true, reason: "" }, "a keyed Pi provider node launches");
  assert.deepEqual(cls({ ...node, baseUrl: "", api: "", models: [{ id: "m1", baseUrl: "https://m.example/v1", api: "openai-responses" }] }),
    { launchable: true, reason: "" }, "model-level baseUrl and api satisfy the provider node");
  assert.deepEqual(cls({}), { launchable: false, reason: "no-key" }, "a keyless Pi card dims with no-key");
  assert.deepEqual(cls({ ...node, apiKey: "   " }), { launchable: false, reason: "no-key" }, "a blank key is no key");
  assert.deepEqual(cls({ ...node, baseUrl: "" }), { launchable: false, reason: "no-table" }, "no baseUrl anywhere dims with no-table");
  assert.deepEqual(cls({ ...node, models: [] }), { launchable: false, reason: "no-model" }, "no models dims with no-model");
  assert.deepEqual(cls({ ...node, api: "" }), { launchable: false, reason: "no-api" }, "no wire protocol dims with no-api");
  assert.deepEqual(cls({ ...node, apiKey: "$MY_PI_KEY" }), { launchable: true, reason: "" }, "a $ENV key reference launches (pi resolves it at request time)");
  assert.deepEqual(cls({ ...node, apiKey: "!pass show pi" }), { launchable: true, reason: "" }, "a !command key reference launches (pi runs it at request time)");

  // AC-3: cross-source class — a loopback endpoint is manager-anchored
  assert.equal(prov.crossSourceClass({ kind: "vendor", launchable: true, settings: { ...node, baseUrl: "http://127.0.0.1:3425/v1" } }, "pi"), "manager", "a loopback-baseUrl Pi row classifies manager (invariant 8, D7)");
  assert.equal(prov.crossSourceClass({ kind: "vendor", launchable: true, settings: { ...node, baseUrl: "https://pi.example/v1", models: [{ id: "m1", baseUrl: "http://localhost:3425/v1" }] } }, "pi"), "manager", "a loopback model-level baseUrl classifies manager");
  assert.equal(prov.crossSourceClass({ kind: "vendor", launchable: true, settings: node }, "pi"), "vendor", "a public-endpoint Pi row stays vendor");

  // AC-4: vendor launch shape — fresh scratch agent dir, handoff models.json,
  // env-interpolated key, resolved absolute binary, PATTERN env -u hygiene
  const card = {
    name: "Rig Pi",
    settings: {
      name: "Rig Pi",
      baseUrl: "http://127.0.0.1:3999/v1",
      api: "openai-completions",
      apiKey: "sk-rig-pi",
      headers: { "X-Custom": "1" },
      compat: { supportsUsageInStreaming: false },
      models: [
        { id: "nas/deepseek/deepseek-chat", name: "DeepSeek Chat", contextWindow: 131072, maxTokens: 16384 },
        { id: "plain-model" },
      ],
    },
  };
  const info = {};
  const argv = await prov.launchArgv(card, [], "A", "pi", "A", info);
  const script = String(argv[argv.length - 1]);
  assert.equal(argv[0], "bash"); assert.equal(argv[1], "-c");
  assert(!JSON.stringify(argv).includes("sk-rig-pi"), "the key value never appears in the recorded argv");
  assert(script.includes("command -v pi") && script.includes("$HOME/.local/bin/pi") && script.includes("$HOME/.pi/agent/bin/pi"),
    "the launch resolves pi itself (PATH, ~/.local/bin, then the managed-install ~/.pi/agent/bin)");
  assert(script.includes("pi is not installed"), "the resolution dies loudly when no pi resolves");
  assert(script.includes('h="$(mktemp -d') && script.includes("herdr-pi-home") && script.includes("scratch home failed"),
    "the launch pins a fresh per-launch scratch agent dir (mktemp fail dies loudly)");
  assert(script.includes('printf \'%s\' "$PMD" > "$h/models.json"') && script.includes('chmod 600 "$h/models.json"') && script.includes("pi models write failed"),
    "models.json lands in the scratch agent dir from the handoff variable (0600)");
  assert(script.includes('PI_CODING_AGENT_DIR="$h"'), "PI_CODING_AGENT_DIR pins the scratch agent dir (the real ~/.pi/agent is never touched)");
  assert(!script.includes("PI_CODING_AGENT_DIR='" + A + "/.pi/agent'"), "the scratch launch never points PI_CODING_AGENT_DIR at the live agent dir");
  assert(script.includes("HERDR_PI_KEY=\"$PI_KEY\""), "the planted key rides the handoff variable into HERDR_PI_KEY (never a value on the recorded line)");
  assert(script.includes("--provider 'herdr' --model 'nas/deepseek/deepseek-chat'"),
    "the scratch provider pins the first card model through --provider/--model");
  assert.deepEqual(prov.PI_UNSET, ["PI_CODING_AGENT_DIR", "PI_CODING_AGENT_SESSION_DIR", "HERDR_PI_KEY"],
    "PI_UNSET is the exact identity-variable list (agent/session dir + the mod's own key channel)");
  for (const u of prov.PI_UNSET) {
    assert(script.includes("-u '" + u + "'"), "env -u clears " + u + " (the exported guard list, walked in full)");
  }
  assert(!script.includes("-u 'OPENAI_API_KEY'") && !script.includes("-u 'ANTHROPIC_API_KEY'"),
    "provider credential env vars are NOT unset (models.json apiKey wins above them; clearing them breaks $NAME reference cards)");
  assert(script.indexOf("-u 'PI_CODING_AGENT_DIR'") > -1 && script.indexOf("-u 'PI_CODING_AGENT_DIR'") < script.indexOf('PI_CODING_AGENT_DIR="$h"'),
    "unsets precede the scratch-dir assignment (both tokens must exist for the order to mean anything)");
  assert(info.audit, "the vendor launch fills the audit");
  const laudit = await prov.launchAudit(card, "B", "A", "pi");
  assert(laudit && Array.isArray(laudit.findings) && !("hooks" in laudit), "the pi borrow line rides the codex audit shape (no hooks field)");
  const planted = await readPlanted(script);
  assert(planted.includes("PI_KEY='sk-rig-pi'"), "the planted handoff holds the literal key assignment");
  const pmd = planted.split("\n").find(l => l.startsWith("PMD=")) ?? "";
  assert(pmd.includes('"apiKey":"$HERDR_PI_KEY"'), "models.json holds the env reference, never the literal key");
  assert(!pmd.includes("sk-rig-pi"), "no literal key value lands in the models.json assignment");
  assert(pmd.includes('"baseUrl":"http://127.0.0.1:3999/v1"') && pmd.includes('"api":"openai-completions"')
    && pmd.includes('"id":"nas/deepseek/deepseek-chat"') && pmd.includes('"id":"plain-model"')
    && pmd.includes('"contextWindow":131072') && pmd.includes('"maxTokens":16384')
    && pmd.includes('"X-Custom":"$HERDR_PI_HDR_0"') && pmd.includes('"compat":{"supportsUsageInStreaming":false}'),
    "the scratch provider node keeps the card's endpoint, api, models and compat; literal header values are scrubbed to env references");
  assert(planted.includes("HERDR_PI_HDR_0='1'") && script.includes('HERDR_PI_HDR_0="$HERDR_PI_HDR_0"'),
    "literal header values ride the handoff into the process env (never literal in scratch models.json)");
  assert(!pmd.includes('"X-Custom":"1"'), "a literal header value never lands in the scratch models.json");
  // reference keys: pi's documented $NAME / !command forms stay verbatim, no plant
  {
    const refCard = { name: "Rig Pi Ref", settings: { baseUrl: "https://ref.example/v1", api: "openai-completions", apiKey: "$MY_PI_KEY", models: [{ id: "m1" }] } };
    const refArgv = await prov.launchArgv(refCard, [], "A", "pi", "A", {});
    const refScript = String(refArgv[refArgv.length - 1]);
    const refPlanted = await readPlanted(refScript);
    assert(refPlanted.includes('"apiKey":"$MY_PI_KEY"'), "a $ENV key reference rides the models.json verbatim (pi resolves it at request time)");
    assert(!refPlanted.includes("PI_KEY='") && !refScript.includes('HERDR_PI_KEY="$PI_KEY"'), "a reference key plants no secret");
    assert(refScript.includes("-u 'HERDR_PI_KEY'"), "the hygiene still clears an ambient HERDR_PI_KEY");
    const cmdCard = { name: "Rig Pi Cmd", settings: { ...refCard.settings, apiKey: "!echo secret-from-cmd" } };
    const cmdArgv = await prov.launchArgv(cmdCard, [], "A", "pi", "A", {});
    const cmdPlanted = await readPlanted(String(cmdArgv[cmdArgv.length - 1]));
    assert(cmdPlanted.includes('"apiKey":"!echo secret-from-cmd"'), "a !command key reference rides the models.json verbatim (pi runs it at request time)");
    const openRefCard = { name: "Rig Pi OpenRef", settings: { ...refCard.settings, apiKey: "$OPENAI_API_KEY" } };
    const openRefArgv = await prov.launchArgv(openRefCard, [], "A", "pi", "A", {});
    const openRefScript = String(openRefArgv[openRefArgv.length - 1]);
    const openRefPlanted = await readPlanted(openRefScript);
    assert(openRefPlanted.includes('"apiKey":"$OPENAI_API_KEY"') && !openRefScript.includes("-u 'OPENAI_API_KEY'"),
      "a $OPENAI_API_KEY reference card stays launchable: the provider env var is not unset and the reference rides verbatim");
    const escCard = { name: "Rig Pi Esc", settings: { ...refCard.settings, apiKey: "sk-$$x$!y" } };
    const escArgv = await prov.launchArgv(escCard, [], "A", "pi", "A", {});
    const escPlanted = await readPlanted(String(escArgv[escArgv.length - 1]));
    assert(escPlanted.includes("PI_KEY='sk-$x!y'"), "pi's literal escapes ($$ / $!) are decoded before planting (the env value is not re-parsed by pi)");
    const hdrCard = { name: "Rig Pi Hdr", settings: {
      baseUrl: "https://hdr.example/v1", api: "openai-completions", apiKey: "sk-hdr-key",
      headers: { "X-Api-Key": "hdr-provider-secret" },
      models: [{ id: "hm", headers: { Authorization: "Bearer model-hdr-secret" } }],
    } };
    const hdrArgv = await prov.launchArgv(hdrCard, [], "A", "pi", "A", {});
    const hdrScript = String(hdrArgv[hdrArgv.length - 1]);
    const hdrPlanted = await readPlanted(hdrScript);
    const hdrPmd = hdrPlanted.split("\n").find(l => l.startsWith("PMD=")) ?? "";
    assert(hdrPmd.includes('"X-Api-Key":"$HERDR_PI_HDR_0"') && hdrPmd.includes('"Authorization":"$HERDR_PI_HDR_1"'),
      "provider and model literal headers become env references in the scratch models.json");
    assert(!hdrPmd.includes("hdr-provider-secret") && !hdrPmd.includes("model-hdr-secret"),
      "no literal header secret lands in the scratch models.json");
    assert(hdrPlanted.includes("HERDR_PI_HDR_0='hdr-provider-secret'") && hdrPlanted.includes("HERDR_PI_HDR_1='Bearer model-hdr-secret'"),
      "both header secret values ride the handoff");
    assert(hdrScript.includes('HERDR_PI_HDR_0="$HERDR_PI_HDR_0"') && hdrScript.includes('HERDR_PI_HDR_1="$HERDR_PI_HDR_1"'),
      "the exec env passes both header values by variable reference");
  }
  // rc mode never wraps pi in an inner login shell (the resolved path is absolute)
  herdr.setShared(prov.RC, { A: true });
  const rcArgv = await prov.launchArgv(card, [], "A", "pi", "A", {});
  const rcScript = String(rcArgv[rcArgv.length - 1]);
  assert(!/bash -l?ic /.test(rcScript) && rcScript.includes('PI_CODING_AGENT_DIR="$h"'), "rc mode keeps the scratch-home pin and spawns no inner login shell");
  herdr.setShared(prov.RC, {});
  // extras still append after the pinned model
  const extraArgv = await prov.launchArgv(card, ["--thinking", "high"], "A", "pi", "A", {});
  const extraScript = String(extraArgv[extraArgv.length - 1]);
  assert(extraScript.includes("'--thinking' 'high'") && extraScript.indexOf("'--thinking'") > extraScript.indexOf("--model 'nas/deepseek/deepseek-chat'"),
    "recorded extra args append after the model pin");

  // AC-5: cardNote words
  assert(prov.cardNote({ name: "Nokey", reason: "no-key" }, "pi").includes("no API key"), "the no-key sentence renders for pi");
  assert(prov.cardNote({ name: "Notable", reason: "no-table" }, "pi").includes("base URL"), "the no-table sentence renders for pi");
  assert(prov.cardNote({ name: "Nomodel", reason: "no-model" }, "pi").includes("model list"), "the no-model sentence renders for pi");
  assert(prov.cardNote({ name: "Noapi", reason: "no-api" }, "pi").includes("wire protocol"), "the no-api sentence renders for pi");
  assert(prov.cardNote({ name: "Bound", reason: "not-current" }, "pi").includes("rotation"), "the not-current sentence names the rotation reason");
  assert(prov.cardNote({ name: "Odd", reason: "mystery" }, "pi").includes("not an env-form API card"), "unknown reasons keep the shared fallback sentence");

  // AC-6: official leg — live-home pins cc-switch's live agent dir (its
  // override expands like resolve_override_path), not-current refuses loudly
  {
    const offInfo = {};
    const offArgv = await prov.launchArgv({ name: "Pi Official", official: "live-home", settings: {} }, [], "A", "pi", "A", offInfo);
    const offScript = String(offArgv[offArgv.length - 1]);
    assert(!offScript.includes("mktemp") && !offScript.includes("$PMD"), "the official leg builds no scratch home and plants no config");
    assert(offScript.includes("PI_CODING_AGENT_DIR='" + A + "/.pi/agent'"), "the official leg pins the default live agent dir");
    assert(offScript.includes("command -v pi") && offScript.includes('"$b"'), "the official leg resolves the binary the same way");
    assert(offScript.includes('exec env') && offScript.includes("-u 'PI_CODING_AGENT_DIR'"), "the official leg clears the identity vars before pinning the live dir");
    assert(offInfo.audit, "the official launch fills the audit");
    await assert.rejects(() => prov.launchArgv({ name: "Pi Bound", official: "not-current", settings: {} }, [], "A", "pi", "A", {}), /rotation/, "the launch seam refuses a not-current official card on the rotation sentence");

    const settingsPath = A + "/.cc-switch/settings.json";
    const oldSettings = fs.readFileSync(settingsPath, "utf8");
    fs.writeFileSync(settingsPath, JSON.stringify({ ...JSON.parse(oldSettings), pi_config_dir: "/rig/pi-live" }));
    const overrideArgv = await prov.launchArgv({ name: "Pi Official", official: "live-home", settings: {} }, [], "A", "pi", "A", {});
    assert(String(overrideArgv[2]).includes("PI_CODING_AGENT_DIR='/rig/pi-live'"), "cc-switch's pi_config_dir override pins the live agent dir");
    fs.writeFileSync(settingsPath, oldSettings);
    {
      const oldEnv = process.env.PI_CODING_AGENT_DIR;
      process.env.PI_CODING_AGENT_DIR = "/rig/pi-env-live";
      const envArgv = await prov.launchArgv({ name: "Pi Official", official: "live-home", settings: {} }, [], "A", "pi", "A", {});
      assert(String(envArgv[2]).includes("PI_CODING_AGENT_DIR='/rig/pi-env-live'"),
        "with no settings override, PI_CODING_AGENT_DIR on the target resolves the live agent dir (cc-switch's second step)");
      if (oldEnv === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = oldEnv;
    }

    fs.mkdirSync(A + "/.pi/agent", { recursive: true });
    fs.writeFileSync(A + "/.pi/agent/auth.json", "{}");
    assert.equal((await prov.officialLoginFact({ official: "live-home" }, "pi", "A")).state, "unverified", "an empty auth.json reads login unverified");
    fs.writeFileSync(A + "/.pi/agent/auth.json", JSON.stringify({ deepseek: { type: "api_key", key: "k" } }));
    const fact = await prov.officialLoginFact({ official: "live-home" }, "pi", "A");
    assert.equal(fact.state, "present"); assert.equal(fact.label, "auth present");
  }

  // AC-7: readProviders reads app_type pi rows through the generic path;
  // classify reasons go dim; a machine with no pi rows reads an honest empty list
  {
    const seedSql = [
      "INSERT INTO providers (name, category, settings_config, meta, is_current, sort_index, app_type) VALUES ('Rig Pi Card', 'custom', '" + JSON.stringify({ ...node, apiKey: "sk-pi-rig" }).replace(/'/g, "''") + "', '{}', 0, 20, 'pi');",
      "INSERT INTO providers (name, category, settings_config, meta, is_current, sort_index, app_type) VALUES ('Rig Pi Keyless', 'custom', '{\"baseUrl\":\"https://x.example/v1\",\"api\":\"openai-completions\",\"models\":[{\"id\":\"m\"}]}', '{}', 0, 21, 'pi');",
    ].join("\n");
    const r = spawnSync("sqlite3", [A + "/.cc-switch/cc-switch.db", seedSql]);
    assert.equal(r.status, 0, "pi rows seed: " + r.stderr);
    const rows = await prov.readProviders("A", "pi");
    const good = rows.find(c => c.name === "Rig Pi Card");
    const bad = rows.find(c => c.name === "Rig Pi Keyless");
    assert(good && good.launchable === true && good.settings.models.length === 2, "a keyed app_type='pi' row reads launchable with its provider node intact");
    assert(bad && bad.launchable === false && bad.reason === "no-key", "a keyless pi row dims with no-key");
    const none = await prov.readProviders("B", "pi");
    assert.deepEqual(none, [], "a machine with no pi rows reads an honest empty list");
  }

  // AC-8: MCP per-launch — readMcps reads cc-switch's enabled_pi column; the
  // scratch world is seeded with the target's live mcp.json; a cross-machine
  // carry merges the enabled_pi set (carried wins) and `only mine` drops the
  // target's own set; definitions ride the handoff, never argv
  {
    const alter = spawnSync("sqlite3", [A + "/.cc-switch/cc-switch.db", "ALTER TABLE mcp_servers ADD COLUMN enabled_pi INTEGER NOT NULL DEFAULT 0;"]);
    assert.equal(alter.status, 0, "mcp_servers gains the enabled_pi fixture column: " + alter.stderr);
    const piMcpCfg = { command: "node", args: ["~/servers/pi-fs.js"], env: { TOKEN: "tok-rig-pi-mcp" } };
    const ins = spawnSync("sqlite3", [A + "/.cc-switch/cc-switch.db",
      "INSERT INTO mcp_servers (name, server_config, enabled_pi) VALUES ('pi-fs', '" + JSON.stringify(piMcpCfg).replace(/'/g, "''") + "', 1);"]);
    assert.equal(ins.status, 0, "pi mcp row seeds: " + ins.stderr);
    const mcpA = await prov.readMcps("A", "pi");
    assert.deepEqual(Object.keys(mcpA), ["pi-fs"], "readMcps('pi') reads only the enabled_pi subset");
    assert.equal(mcpA["pi-fs"].env.TOKEN, "tok-rig-pi-mcp", "the server config rides verbatim");

    fs.mkdirSync(B + "/.pi/agent", { recursive: true });
    fs.writeFileSync(B + "/.pi/agent/mcp.json", JSON.stringify({ mcpServers: { "pi-fs": { command: "old-pi-fs" }, "target-own": { command: "t" } } }));
    const pubCard = { name: "Rig Pi Pub", settings: { ...card.settings, baseUrl: "https://pi.example/v1" } };
    const sameArgv = await prov.launchArgv(pubCard, [], "B", "pi", "B", {});
    const sameScript = String(sameArgv[sameArgv.length - 1]);
    assert(sameScript.includes('"$PMJ" > "$h/mcp.json"') && sameScript.includes('chmod 600 "$h/mcp.json"'), "the scratch world writes mcp.json from the handoff variable");
    const samePlanted = await readPlanted(sameScript);
    assert(samePlanted.includes('"old-pi-fs"') && samePlanted.includes('"target-own"'), "a same-machine launch seeds the scratch world with the target's live mcp.json");
    assert(!JSON.stringify(sameArgv).includes("tok-rig-pi-mcp"), "no MCP definition secret rides argv");

    herdr.setShared(prov.MCP, { B: true });
    const crossInfo = {};
    const crossArgv = await prov.launchArgv(pubCard, [], "B", "pi", "A", crossInfo);
    const crossScript = String(crossArgv[crossArgv.length - 1]);
    assert(!JSON.stringify(crossArgv).includes("tok-rig-pi-mcp"), "a carried MCP secret never rides the recorded argv");
    const crossPlanted = await readPlanted(crossScript);
    assert(crossPlanted.includes('"TOKEN":"tok-rig-pi-mcp"') && crossPlanted.includes("pi-fs.js"), "the carried enabled_pi server rides the handoff into the scratch mcp.json");
    assert(crossPlanted.includes('"target-own"'), "the target's own live servers stay beside the carried set (merge, same name → carried wins)");
    assert(!crossPlanted.includes('"old-pi-fs"'), "the carried definition wins over the target's same-name live server");
    assert(crossInfo.audit && Array.isArray(crossInfo.audit.findings)
      && crossInfo.audit.findings.some(f => String(f.where).includes("pi-fs")),
      "the cross launch audits the carried set (the carried server's path slot is walked, not an empty findings list)");

    herdr.setShared(prov.MCPONLY, { B: true });
    const onlyArgv = await prov.launchArgv(pubCard, [], "B", "pi", "A", {});
    const onlyPlanted = await readPlanted(String(onlyArgv[onlyArgv.length - 1]));
    assert(onlyPlanted.includes('"TOKEN":"tok-rig-pi-mcp"') && !onlyPlanted.includes('"target-own"'), "only mine narrows the scratch mcp.json to the carried set");
    herdr.setShared(prov.MCPONLY, {});
    herdr.setShared(prov.MCP, {});
  }

  // AC-9: pool launch — the PI pool leg defines the pinned catalog id in the
  // scratch models.json; api follows the gateway's api_types advertisement
  {
    const fxPath = ROOT + "/mgmt-fixture-pi.json";
    const fx = {
      adminKey: "mk-rig",
      plainKeys: ["gk-share"],
      models: {
        pool: [],
        client: [
          { id: "nas/deepseek/deepseek-chat", context_window: 131072, max_output_tokens: 16384, display_name: "DeepSeek Chat", api_types: ["responses", "chat_completions"] },
          { id: "nas/only-responses", context_window: 65536, max_output_tokens: 8192, display_name: "Only Responses", api_types: ["responses"] },
          { id: "nas/only-anthropic", context_window: 64000, max_output_tokens: 4096, display_name: "Only Anthropic", api_types: ["anthropic_messages"] },
          { id: "nas/auto/daily", display_name: "Daily" },
        ],
      },
      routes: {
        providers: { providers: [{ id: "deepseek", name: "DeepSeek", models: ["deepseek/deepseek-chat"] }] },
        "routing-groups": { groups: [{ id: "office", name: "Office", ref: "auto/daily", members: [] }] },
      },
    };
    fs.writeFileSync(fxPath, JSON.stringify(fx));
    process.env.MAGPIE_RIG_FIXTURE = fxPath;
    process.env.MAGPIE_RIG_MODE = "client-catalog";
    herdr.setShared(prov.POOLS, { nas: { name: "NAS", endpoint: "pool.rig.invalid", adminKey: "mk-rig", launchKey: "gk-1" } });
    const poolCard = { id: "nas/deepseek", name: "DeepSeek", kind: "pool-provider", payload: { id: "deepseek" }, pool_prefix: "nas" };
    const infoP = {};
    const poolArgv = await prov.launchPool(poolCard, [], "A", "pi", infoP);
    const poolScript = String(poolArgv[poolArgv.length - 1]);
    assert.equal(infoP.pool.mode, "loopback", "the pi pool leg resolves the P2/P4 duality");
    assert.equal(infoP.pool.endpoint, "http://127.0.0.1:3425");
    assert.equal(infoP.model, "nas/deepseek/deepseek-chat", "the pi pool leg pins the catalog-spelled id");
    assert(poolScript.includes("--provider 'herdr' --model 'nas/deepseek/deepseek-chat'"), "the pinned model rides --provider/--model");
    assert(poolScript.includes('HERDR_PI_KEY="$PI_KEY"'), "the gateway launch key rides the handoff");
    assert(!poolScript.includes("gk-1"), "the launch key value never appears in the argv");
    assert(!JSON.stringify(poolArgv).includes("mk-rig"), "the admin key never appears anywhere in the launch");
    const poolPlanted = await readPlanted(poolScript);
    assert(poolPlanted.includes("PI_KEY='gk-1'"), "the planted handoff holds the launch key");
    const poolPmd = poolPlanted.split("\n").find(l => l.startsWith("PMD=")) ?? "";
    assert(poolPmd.includes('"baseUrl":"http://127.0.0.1:3425/v1"'), "the pool endpoint gains its /v1 for the OpenAI-compatible surface");
    assert(poolPmd.includes('"api":"openai-completions"'), "chat_completions advertised → pi's openai-completions api");
    assert(poolPmd.includes('"apiKey":"$HERDR_PI_KEY"'), "the launch key stays an env reference in models.json");
    assert(poolPmd.includes('"id":"nas/deepseek/deepseek-chat"') && poolPmd.includes('"name":"DeepSeek Chat"')
      && poolPmd.includes('"contextWindow":131072') && poolPmd.includes('"maxTokens":16384'), "the catalog row's id, name, window and output cap ride models.json");
    assert(infoP.audit, "the pi pool leg fills the audit (src=panel host convention)");

    const onlyCard = { id: "nas/only-responses", name: "Only Responses", kind: "pool-provider", payload: { id: "only-responses" }, pool_prefix: "nas" };
    const onlyInfo = {};
    const onlyArgv = await prov.launchPool(onlyCard, [], "A", "pi", onlyInfo);
    const onlyPoolPlanted = await readPlanted(String(onlyArgv[onlyArgv.length - 1]));
    const onlyPmd = onlyPoolPlanted.split("\n").find(l => l.startsWith("PMD=")) ?? "";
    assert(onlyInfo.model === "nas/only-responses" && onlyPmd.includes('"api":"openai-responses"')
      && onlyPmd.includes('"baseUrl":"http://127.0.0.1:3425/v1"'), "responses-only advertisement → pi's openai-responses api with /v1 base");

    const anthCard = { id: "nas/only-anthropic", name: "Only Anthropic", kind: "pool-provider", payload: { id: "only-anthropic" }, pool_prefix: "nas" };
    const anthInfo = {};
    const anthArgv = await prov.launchPool(anthCard, [], "A", "pi", anthInfo);
    const anthPlanted = await readPlanted(String(anthArgv[anthArgv.length - 1]));
    const anthPmd = anthPlanted.split("\n").find(l => l.startsWith("PMD=")) ?? "";
    assert(anthInfo.model === "nas/only-anthropic" && anthPmd.includes('"api":"anthropic-messages"'),
      "anthropic_messages-only advertisement → pi's anthropic-messages api");
    assert(anthPmd.includes('"baseUrl":"http://127.0.0.1:3425"') && !anthPmd.includes('"baseUrl":"http://127.0.0.1:3425/v1"'),
      "anthropic-messages baseUrl has no /v1 suffix (Pi's Anthropic SDK appends /v1/messages itself — a double /v1 404s)");

    const groupCard = { id: "nas/group/office", name: "Office", kind: "pool-group", payload: { id: "office", ref: "auto/daily" }, pool_prefix: "nas" };
    const groupInfo = {};
    const groupArgv = await prov.launchPool(groupCard, [], "A", "pi", groupInfo);
    assert.equal(groupInfo.model, "nas/auto/daily", "a group card pins its catalog ref");
    const groupPlanted = await readPlanted(String(groupArgv[groupArgv.length - 1]));
    const groupPmd = groupPlanted.split("\n").find(l => l.startsWith("PMD=")) ?? "";
    assert(groupPmd.includes('"id":"nas/auto/daily"'), "the group ref is defined in the scratch models.json");
    assert(!groupPmd.includes("contextWindow") && !groupPmd.includes("maxTokens"),
      "undeclared catalog fields are omitted from models.json (pi's own model defaults apply — no invented valves)");

    // the provisioning terminal chains a Pi pool launch (handoffSourced shape)
    {
      const chainLaunch = await prov.launchPool(poolCard, [], "A", "pi", {});
      const chained = (await prov.poolProvisionArgv("A", "nas", false, chainLaunch, "Pi")).join(" ");
      assert(chained.includes("starting Pi…") && chained.includes("--provider 'herdr' --model 'nas/deepseek/deepseek-chat'"),
        "poolProvisionArgv chains the Pi pool launch leg");
      const lm = String(chainLaunch[2]).match(/^\[ -f '([^']+)' \] \|\|/);
      assert(lm && chained.includes("lf='" + lm[1] + "'") && chained.includes('trap \'rm -f "$f" "$lf"\' EXIT INT TERM'),
        "poolProvisionArgv extracts Pi's handoffSourced file path for the shared trap sweep");
      fs.rmSync(lm[1], { force: true });
      const fm = chained.match(/f='([^']+)'/);
      assert.ok(fm, "the provision join key handoff exists");
      fs.rmSync(fm[1], { force: true });
    }

    fs.writeFileSync(fxPath, JSON.stringify({ ...fx, models: { pool: [], client: [] } }));
    await assert.rejects(() => prov.launchPool(poolCard, [], "A", "pi", {}), /no model/i, "an empty gateway catalog refuses honestly — no model to pin");
    herdr.setShared(prov.POOLS, {});
    fs.rmSync(fxPath, { force: true });
    delete process.env.MAGPIE_RIG_MODE;
    delete process.env.MAGPIE_RIG_FIXTURE;
  }

  // the cross-machine consent/help copy discloses Pi's scratch-file lifetime
  {
    const panelSrc = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
    const menuSrc = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/main.js"), "utf8");
    assert(panelSrc.includes('this.bApp === "pi"') && menuSrc.includes('this.bApp === "pi"'),
      "both borrow dialogs carry the Pi scratch-file disclosure branch");
    assert(panelSrc.includes("For Pi, the credential and carried MCP definitions are written into 0600 files")
      && menuSrc.includes("For Pi, the credential and carried MCP definitions are written into 0600 files"),
      "the borrow dialogs say Pi's scratch files outlive the terminal");
    assert(panelSrc.includes("Claude, Codex, and Pi keep separate sets")
      && panelSrc.includes("For Pi, the credential and carried MCP definitions are read into 0600 files"),
      "the carry-over help names Pi's separate set and scratch-file lifetime");
  }

  // cleanup fixture files this block created in the fake homes
  fs.rmSync(A + "/.pi/agent", { recursive: true, force: true });
  fs.rmSync(B + "/.pi/agent", { recursive: true, force: true });
  ok("pi leg: registry, classify, scratch agent-dir launch shape, handoff models.json, env-ref key forms, live MCP seed + enabled_pi carry, pool leg, official live-home, cardNote, honest empty state");
}

// --- official-cards fix round (RED pins — docs/official-cards-fix.blueprint.md,
// frozen contracts AC1-AC9). Each failing assertion names the behavior it
// demands. The fixture files (the K/LID keys, the account trees and the
// default-slot identity on homeA) are seeded ABOVE the pre-round pins — the
// launch-time account-dir resolution reads them there first; they are the
// four-shape matrix of contract 7. The DB rows seed here (that table only
// exists from the T4 block onward).
{
  const prov = await import("./providers.js");

  const binding = id => JSON.stringify({ authBinding: { source: "managed_account", authProvider: "claude_official", accountId: id } }).replace(/'/g, "''");
  const seedRows = spawnSync("sqlite3", [A + "/.cc-switch/cc-switch.db", [
    "INSERT INTO providers VALUES ('Rig Claude Official Real', 'official', '{}', '" + binding(K1) + "', 0, 10, 'claude');",
    "INSERT INTO providers VALUES ('Rig Claude Off Machine Absent', 'official', '{}', '" + binding(K2) + "', 0, 11, 'claude');",
    "INSERT INTO providers VALUES ('Rig Claude Off Machine Badid', 'official', '{}', '" + binding(K3) + "', 0, 12, 'claude');",
    "INSERT INTO providers VALUES ('Rig Claude Off Machine Nodir', 'official', '{}', '" + binding(K4) + "', 0, 13, 'claude');",
    "INSERT INTO providers VALUES ('Rig Claude Official Slot Self', 'official', '{}', '" + binding(K5) + "', 0, 14, 'claude');",
    "INSERT INTO providers VALUES ('Rig Claude Official Pin Empty', 'official', '{}', '" + binding(K6) + "', 0, 15, 'claude');",
  ].join("\n")]);
  assert.equal(seedRows.status, 0, "official-cards fixtures: seed rows: " + seedRows.stderr);
  const clCards = await prov.readProviders("A", "claude");

  // [AC1]
  {
    const real = clCards.find(c => c.name === "Rig Claude Official Real");
    assert(real && real.launchable === true && real.official === "account-dir" && real.accountId === K1,
      "AC1: a real-shape binding (<uuid>:<org>) must read as the account-dir leg carrying the binding key — the relaxed key shape, never the silent unbound fallthrough");
    const info1 = {};
    const argv1 = await prov.launchArgv(real, [], "A", "claude", "A", info1);
    const script1 = String(argv1[2]);
    assert(script1.includes("CLAUDE_CONFIG_DIR=") && script1.includes(A + "/.cc-switch/claude-accounts/" + LID1 + "/config"),
      "AC1: the official claude argv pins the machine-RESOLVED account config dir (key → local_id via claude_accounts.json), got: " + script1.slice(0, 200));
    assert(!script1.includes(K1) && !script1.includes("11111111-2222-3333-4444-555555555555"),
      "AC1: the raw binding key never appears anywhere in the launch argv — the path segment is the local_id (F2's id-space separation)");
  }
  ok("official-cards AC1: real-shape binding pins the machine-resolved account dir, never the raw key");

  // [AC2]
  {
    let refusal = null;
    for (const [name, why] of [
      ["Rig Claude Off Machine Absent", "the key is absent from claude_accounts.json"],
      ["Rig Claude Off Machine Badid", "the table's local_id is not 32-hex (\"../evil\")"],
      ["Rig Claude Off Machine Nodir", "the resolved account dir is missing on the launch machine"],
    ]) {
      const card = clCards.find(c => c.name === name);
      assert(card && card.official === "account-dir",
        "AC2 fixture (" + why + "): the real-shape binding must read as the account-dir leg, never silently unbound");
      let threw = null;
      try { await prov.launchArgv(card, [], "A", "claude", "A", {}); }
      catch (e) { threw = e; }
      assert(threw, "AC2 (" + why + "): the launch must refuse — the bound account is not on this machine; it must not plain-start");
      if (!refusal) refusal = threw.message;
    }
    const note = prov.cardNote({ name: "Rig Off Machine", reason: "not-on-device" }, "claude");
    assert(!note.includes("is not an env-form API card"),
      "AC2: cardNote knows the claude not-on-device word — it must not fall through to the shared fallback sentence");
    // The single-source property, pinned without guessing wording: take the
    // sentence cardNote renders (its format name + " " + word is the pinned
    // shape) and require the launch refusal to carry that same sentence.
    const sentence = note.slice(note.indexOf("Rig Off Machine") + "Rig Off Machine".length).trim();
    assert(sentence.length > 10, "AC2: cardNote renders name + sentence for not-on-device, got: " + JSON.stringify(note));
    assert(refusal.includes(sentence),
      "AC2: single source — the launch refusal must carry cardNote's not-on-device sentence verbatim (upstream \"not on this computer\" semantics; refusal was: " + JSON.stringify(refusal) + ")");
  }
  ok("official-cards AC2: not-on-device refusal — three off-machine variants throw and cardNote renders the same sentence");

  // [AC3]
  {
    const self = clCards.find(c => c.name === "Rig Claude Official Slot Self");
    assert(self && self.official === "account-dir" && self.accountId === K5,
      "AC3: the colon-key binding must read as the account-dir leg (the read shape is unchanged; the leg resolves per launch machine)");
    const argv3 = await prov.launchArgv(self, [], "A", "claude", "A", {});
    assert(!String(argv3[2]).includes("CLAUDE_CONFIG_DIR"),
      "AC3: shape ② — the account dir has no detectable login but the default slot identity IS the bound key: the plain leg runs, no CLAUDE_CONFIG_DIR pin");
  }
  ok("official-cards AC3: shape ② — default-slot identity == key launches plain (no CLAUDE_CONFIG_DIR)");

  // [AC4]
  {
    const empty = clCards.find(c => c.name === "Rig Claude Official Pin Empty");
    assert(empty && empty.official === "account-dir" && empty.accountId === K6,
      "AC4: the binding must read as the account-dir leg, never silently unbound");
    const argv4 = await prov.launchArgv(empty, [], "A", "claude", "A", {});
    const script4 = String(argv4[2]);
    assert(script4.includes("CLAUDE_CONFIG_DIR=") && script4.includes(A + "/.cc-switch/claude-accounts/" + LID6 + "/config"),
      "AC4: shape ③ — the account dir exists without a detectable login and the default slot is another account: still pin the dir (the CLI runs its login flow there)");
  }
  ok("official-cards AC4: shape ③ — dir without login and a foreign default slot still pins the dir");

  // [shape-② precedence — the outer review's Finding 1 ride-along]
  {
    // Upstream Slot::global_config (store.rs:51-61): a non-empty legacy
    // ~/.claude/.config.json WINS over ~/.claude.json. Prove both halves:
    // a legacy file naming K6 flips K5 out of shape ② (it pins instead) and
    // puts K6 into shape ② (plain). State restored afterwards.
    fs.writeFileSync(A + "/.claude/.config.json", JSON.stringify({ oauthAccount: {
      accountUuid: "77777777-8888-9999-0000-111111111111",
      organizationUuid: "22222222-3333-4444-5555-666666666666" } }));
    const selfCard = clCards.find(c => c.name === "Rig Claude Official Slot Self");
    const emptyCard = clCards.find(c => c.name === "Rig Claude Official Pin Empty");
    const argvP5 = await prov.launchArgv(selfCard, [], "A", "claude", "A", {});
    assert(String(argvP5[2]).includes("CLAUDE_CONFIG_DIR="),
      "shape-② precedence: a non-empty legacy .config.json naming another account wins over ~/.claude.json — K5 must pin (shape ③), not plain-start");
    const argvP6 = await prov.launchArgv(emptyCard, [], "A", "claude", "A", {});
    assert(!String(argvP6[2]).includes("CLAUDE_CONFIG_DIR"),
      "shape-② precedence: K6, named by the winning legacy file, must take the plain leg (shape ②), not pin");
    fs.rmSync(A + "/.claude/.config.json", { force: true });
  }
  ok("official-cards shape-② precedence: a non-empty legacy .config.json wins over ~/.claude.json (store.rs:51-61)");

  // [AC5]
  {
    // cc-switch's CLAUDE_ACCOUNT_UNSET, login.rs:38-58 @3f1e6f309c6e — the
    // env hygiene mirrors the upstream list IN FULL (audit F8: the mod's 14
    // missed the securestorage pointer and the two CLI nesting markers).
    const UPSTREAM_UNSET = [
      "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL",
      "ANTHROPIC_MODEL", "ANTHROPIC_CUSTOM_HEADERS",
      "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_OAUTH_REFRESH_TOKEN", "CLAUDE_CODE_OAUTH_SCOPES",
      "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
      "CLAUDE_CODE_USE_GATEWAY", "CLAUDE_CODE_USE_MANTLE", "CLAUDE_CODE_USE_ANTHROPIC_AWS",
      "CLAUDE_SECURESTORAGE_CONFIG_DIR", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT",
    ];
    assert.deepEqual(prov.UNSET, UPSTREAM_UNSET,
      "AC5: UNSET must mirror cc-switch's 17-name CLAUDE_ACCOUNT_UNSET in full (login.rs:38-58 @3f1e6f309c6e; the mod's 14 missed CLAUDE_SECURESTORAGE_CONFIG_DIR, CLAUDECODE, CLAUDE_CODE_ENTRYPOINT)");
  }
  ok("official-cards AC5: UNSET mirrors the upstream 17-name hygiene list");

  // [AC6]
  {
    const codexOfficial = { name: "Rig Codex Official", official: "live-home", current: true };
    fs.mkdirSync(B + "/.cc-switch", { recursive: true });
    fs.writeFileSync(B + "/.cc-switch/settings.json", JSON.stringify({ codex_config_dir: "~/codex-home" }));
    const argv6 = await prov.launchArgv({ ...codexOfficial }, [], "B", "codex", "B", {});
    const un6 = String(argv6[2]).split("'\\''").join("'");
    assert(un6.includes("CODEX_HOME=") && un6.includes("'" + B + "/codex-home'"),
      "AC6: a ~/-spelled codex_config_dir override must expand against the machine home — CODEX_HOME pins the expanded dir, not the literal '~' (F4), got: " + un6.slice(0, 160));
    fs.writeFileSync(B + "/.cc-switch/settings.json", JSON.stringify({ codex_config_dir: "~" }));
    const argv6b = await prov.launchArgv({ ...codexOfficial }, [], "B", "codex", "B", {});
    const un6b = String(argv6b[2]).split("'\\''").join("'");
    assert(un6b.includes("CODEX_HOME='" + B + "'"),
      "AC6: a bare \"~\" override expands to the machine home itself, got: " + un6b.slice(0, 160));
    fs.writeFileSync(B + "/.cc-switch/settings.json", JSON.stringify({ codex_config_dir: "rig-relative-home" }));
    const argv6c = await prov.launchArgv({ ...codexOfficial }, [], "B", "codex", "B", {});
    const un6c = String(argv6c[2]).split("'\\''").join("'");
    assert(un6c.includes("CODEX_HOME='rig-relative-home'"),
      "AC6: a relative (non-tilde) override passes through verbatim — resolve_override_path leaves it alone, got: " + un6c.slice(0, 160));
  }
  ok("official-cards AC6: tilde override expansion (~ and ~/x join the machine home; the rest verbatim)");

  // [AC7]
  {
    const OVERRIDE7 = B + "/codex-live-auth";
    fs.rmSync(OVERRIDE7, { recursive: true, force: true });
    fs.mkdirSync(OVERRIDE7, { recursive: true });
    fs.writeFileSync(OVERRIDE7 + "/auth.json", JSON.stringify({ tokens: { access_token: "at", account_id: "rig" } }));
    fs.rmSync(B + "/.codex/auth.json", { force: true });
    fs.writeFileSync(B + "/.cc-switch/settings.json", JSON.stringify({ codex_config_dir: OVERRIDE7 }));
    const keyed7 = { name: "Rig Cx Auth", current: false, key: "sk-t", toml: { model: "'m'" }, table: { name: "'p'", base_url: "'https://x'" } };
    const argv7 = await prov.launchArgv(keyed7, [], "B", "codex", "B", {});
    const un7 = String(argv7[2]).split("'\\''").join("'");
    assert(un7.includes("requires_openai_auth=true"),
      "AC7: the login flag must read the OVERRIDE home's auth.json (tokens shape there) — requires_openai_auth=true (F6: it read the default home), got: " + un7.slice(un7.indexOf("requires_openai_auth") - 40, un7.indexOf("requires_openai_auth") + 40));
    fs.mkdirSync(B + "/.codex", { recursive: true });
    fs.writeFileSync(B + "/.codex/auth.json", JSON.stringify({ tokens: { access_token: "at", account_id: "rig" } }));
    fs.rmSync(OVERRIDE7 + "/auth.json", { force: true });
    const argv7b = await prov.launchArgv(keyed7, [], "B", "codex", "B", {});
    const un7b = String(argv7b[2]).split("'\\''").join("'");
    assert(un7b.includes("requires_openai_auth=false"),
      "AC7: with the login material only in the default home and an override pinned, the flag must read false — the launch reads the home it pins (F6), got: " + un7b.slice(un7b.indexOf("requires_openai_auth") - 40, un7b.indexOf("requires_openai_auth") + 40));
  }
  ok("official-cards AC7: codexLiveLogin reads the override home's auth.json");

  // [AC8]
  {
    assert.equal(prov.crossSourceClass({ official: "live-home", current: true, launchable: true }, "codex"), "official",
      "AC8: a bound current codex official card classifies official — official legs carry nothing (D7), they are not vendor");
    assert.equal(prov.crossSourceClass({ official: "live-home", launchable: true }, "grok"), "official",
      "AC8: an unbound grok official card classifies official");
    assert.equal(prov.crossSourceClass({ official: "account-dir", launchable: true, accountId: K1 }, "claude"), "official",
      "AC8: a bound claude official card classifies official (the account-dir leg carries nothing)");
    assert.equal(prov.crossSourceClass({ official: "not-current", launchable: false, reason: "not-current" }, "codex"), "official",
      "AC8: a bound not-current codex official card is official, NOT manager — the official check must precede the launchable===false short-circuit (the refusal belongs to the rotation sentence, audit §4.3)");
  }
  ok("official-cards AC8: crossSourceClass returns official for the official legs, before the manager short-circuit");

  // [AC9]
  {
    assert.equal(typeof prov.officialSessionRoot, "function",
      "AC9: officialSessionRoot(card, app, machine) must be exported — the migrate placement root rides it (contract 3)");
    fs.writeFileSync(B + "/.cc-switch/settings.json", JSON.stringify({ codex_config_dir: "~/codex-live" }));
    assert.equal(await prov.officialSessionRoot({ official: "live-home", current: true }, "codex", "B"), B + "/codex-live",
      "AC9: codex official + tilde override → the expanded absolute live home (the session copy root follows the launch pin)");
    fs.writeFileSync(B + "/.cc-switch/settings.json", JSON.stringify({}));
    assert.equal(await prov.officialSessionRoot({ official: "live-home", current: true }, "codex", "B"), B + "/.codex",
      "AC9: codex official with no override → the ccOverrideDir result, still an absolute default home");
    assert.equal(await prov.officialSessionRoot({ name: "x", key: "sk-t", toml: {}, table: {} }, "codex", "B"), null,
      "AC9: a keyed codex card has no official root — null (the default placement, unchanged)");
    assert.equal(await prov.officialSessionRoot({ official: "plain" }, "claude", "A"), null,
      "AC9: the claude plain official leg has no root — null (the default home)");
    assert.equal(await prov.officialSessionRoot({ official: "account-dir", accountId: K1 }, "claude", "A"),
      A + "/.cc-switch/claude-accounts/" + LID1 + "/config",
      "AC9: claude account-dir → the machine-resolved account config dir (sessions land under <dir>/projects/<slug>)");
    // The migrate consequence (AC9, blueprint): placeCodexSession/placeClaudeSession
    // take their placement HOME from this helper for official-leg cards — the
    // composition above pins the roots; the placement parameter itself is T3's
    // seam (the existing end-to-end placement pins keep exercising the default).
  }
  ok("official-cards AC9: officialSessionRoot roots for every leg (codex expanded/default, keyed null, claude resolved/plain null)");
}

// --- official-cards AC11 (blueprint revision; audit F9): the KEYED codex leg
// resolves ONE home per launch — cc-switch's codex_config_dir override drives
// the live-text read, the auth.json login probe and the CODEX_HOME pin alike
// (upstream pins the managed dir on every terminal launch,
// codex_terminal.rs:90-100). With no override the resolved home IS the
// default ~/.codex, so existing keyed launches stay byte-identical
// (ccOverrideDir's fallback). The fixture rides the same settings.json style
// the AC6/AC7/AC9 pins used above (each sub-block overwrites it; ours is the
// last writer in the run).
{
  const prov = await import("./providers.js");
  // The keyed card shape the AC7 pin uses (current:false keeps the live
  // residue machinery armed on a same-machine launch; the pinned model keeps
  // the pre-fix default-home catalog pointer on its staged path instead of
  // refusing for an unrelated reason).
  const keyedF9 = { name: "Rig Cx F9", current: false, key: "sk-f9", toml: { model: "'m'" }, table: { name: "'p'", base_url: "'https://x'" } };
  fs.writeFileSync(B + "/.cc-switch/settings.json", JSON.stringify({ codex_config_dir: "~/codex-live" }));
  // The live-file read honors the override: a residue key in the OVERRIDE
  // home's config.toml must refuse the launch. The default home's own
  // config.toml (seeded by the AC1 block above) does NOT carry this key, so
  // pre-fix the launch sails through — the pin fails because no rejection
  // happened, which is the F9 read half.
  fs.mkdirSync(B + "/codex-live", { recursive: true });
  fs.writeFileSync(B + "/codex-live/config.toml", "model_auto_compact_token_limit = 90000\n");
  await assert.rejects(() => prov.launchArgv({ ...keyedF9 }, [], "B", "codex", "B", {}),
    /keeps model_auto_compact_token_limit/,
    "AC11: the keyed leg's live-text read must follow the override-resolved home — the residue key in <override>/config.toml refuses the launch (F9: it read the default home's file, which lacks the key, and sailed through)");
  // The pin half: with a clean override home, the argv's CODEX_HOME is the
  // EXPANDED override (<machineHome>/codex-live), never the literal '~' and
  // never the default ~/.codex.
  fs.rmSync(B + "/codex-live/config.toml");
  const argvF9 = await prov.launchArgv({ ...keyedF9 }, [], "B", "codex", "B", {});
  const unF9 = String(argvF9[2]).split("'\\''").join("'");
  assert(unF9.includes("CODEX_HOME='" + B + "/codex-live'"),
    "AC11: the keyed leg must pin CODEX_HOME to the EXPANDED codex_config_dir override (~/codex-live → <machineHome>/codex-live), not the default ~/.codex — upstream pins the managed dir on every terminal launch (codex_terminal.rs:90-100), got: "
      + unF9.slice(Math.max(0, unF9.indexOf("CODEX_HOME") - 20), unF9.indexOf("CODEX_HOME") + 60));
  assert(!unF9.includes("CODEX_HOME='" + B + "/.codex'"),
    "AC11: the default-home CODEX_HOME pin must not ride along next to the override pin (one home per launch)");
  ok("official-cards AC11: the keyed codex leg reads and pins the override-resolved home (live-text refusal + expanded CODEX_HOME)");
}

// --- audit-debts round (RED pins — docs/audit-debts-fix.blueprint.md, frozen
// contracts AC1/AC2/AC3/AC5/AC6; AC4 is docs-only and AC7 is the twin byte
// pin that opens this file). The exports these groups drive — poolLaunchNote,
// sweepProvisionMemory, poolFamilyFit, officialLoginFact — do not exist yet:
// that IS the RED. Every group sits at the END of the suite, so the
// pre-existing pins above run first and the run stops at the first new pin.
// The AC1 unit drives the notice composition the panel's doPoolLaunch
// inlines today (main.js:556-562) — the words below are today's exact
// strings except where C1's machine rule replaces them.

// [AC1] (C1) poolLaunchNote(p, w, info, machine): the pool notice body,
// composed once in providers.js — leg sentence + pin segment + loginBacked
// suffix; the loopback leg names the launch MACHINE's own gateway.
{
  const prov = await import("./providers.js");
  const P = { name: "DeepSeek" };
  const NO_MODEL = " — no model pinned: /model <provider>/<model> inside the session (the gateway turns away unknown ids)";
  const LOGIN_BACKED = " — this model serves the gateway host's own login: its quota is consumed on the gateway host";
  assert.equal(typeof prov.poolLaunchNote, "function",
    "AC1: poolLaunchNote(p, w, info, machine) must be exported from providers.js — doPoolLaunch composes the pool notice body through it (C1)");
  assert.equal(prov.poolLaunchNote(P, { mode: "loopback", endpoint: "http://127.0.0.1:3425" }, {}, ""),
    "DeepSeek: launched on this machine's own magpie gateway" + NO_MODEL,
    "AC1: loopback with machine falsy keeps today's this-machine words");
  assert.equal(prov.poolLaunchNote(P, { mode: "loopback", endpoint: "http://127.0.0.1:3425" }, {}, "B"),
    "DeepSeek: launched on B's own magpie gateway" + NO_MODEL,
    "AC1: loopback with machine truthy names THAT machine's own magpie gateway (F-α)");
  assert(!prov.poolLaunchNote(P, { mode: "loopback" }, {}, "B").includes("this machine"),
    "AC1: the named-machine loopback note carries no this-machine residue");
  assert.equal(prov.poolLaunchNote(P, { mode: "direct", endpoint: "http://pool.rig.invalid:3425" }, {}, "B"),
    "DeepSeek: launched direct against http://pool.rig.invalid:3425" + NO_MODEL,
    "AC1: the direct leg's plain wording is unchanged");
  assert.equal(prov.poolLaunchNote(P, { mode: "direct", endpoint: "http://pool.rig.invalid:3425", note: "the machine's client serves gateway zz, not nas" }, {}, "B"),
    "DeepSeek: launched direct against http://pool.rig.invalid:3425 — the machine's client serves gateway zz, not nas" + NO_MODEL,
    "AC1: the direct leg appends w.note after an em dash, unchanged");
  assert.equal(prov.poolLaunchNote(P, { mode: "loopback" }, { model: "nas/deepseek/deepseek-chat" }, "B"),
    "DeepSeek: launched on B's own magpie gateway on nas/deepseek/deepseek-chat",
    "AC1: a pinned model rides as ' on <model>' in place of the /model hint");
  {
    const directPinned = prov.poolLaunchNote(P, { mode: "direct", endpoint: "http://pool.rig.invalid:3425" }, { model: "nas/deepseek/deepseek-chat" }, "B");
    assert(directPinned.includes("launched direct against ") && directPinned.includes(" on nas/deepseek/deepseek-chat"),
      "AC1: the direct leg composes a pinned model too — 'launched direct against ' plus ' on <model>' (the pin segment is leg-independent)");
    ok("AC1 (C1) direct+pin variant: the direct leg rides ' on <model>' — pin-present is no longer loopback-only");
  }
  assert.equal(prov.poolLaunchNote(P, { mode: "loopback" }, { model: "nas/deepseek/deepseek-chat", loginBacked: true }, "B"),
    "DeepSeek: launched on B's own magpie gateway on nas/deepseek/deepseek-chat" + LOGIN_BACKED,
    "AC1: the loginBacked suffix rides the composed note (the host-quota sentence)");
  ok("AC1 (C1): poolLaunchNote composes the pool notice — machine-named loopback, unchanged direct, pin/hint, loginBacked suffix");
}

// [AC2] (C2) F-ζ first-launch honesty: BOTH provision-dialog arms carry the
// first-launch clause; the old unqualified sentence is gone from the file.
// Leg re-resolution inside the terminal was rejected by C2 — the copy is the
// honest surface.
{
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const NEW = "the launch after this one runs on a local gateway: usage visible, failover configured — this first launch goes direct";
  assert(panel.split(NEW).length - 1 === 2,
    "AC2: both provision arms (install + join) must carry the first-launch clause, found " + (panel.split(NEW).length - 1));
  assert(!panel.includes("the launch then runs on a local gateway"),
    "AC2: the old unqualified 'the launch then runs on a local gateway' is gone — the first launch goes direct and the copy says so (F-ζ)");
  ok("AC2 (C2): both provision arms carry the first-launch clause; the old unqualified sentence is gone");
}

// [AC3] (C3) F-η replace consent + memory sweep: forgetPool's MAGPIE_OK loop
// extracted into sweepProvisionMemory(poolId) — unit-driven over a shared()
// fixture exactly the way the forgetPool/provision-memory groups above drive
// shared state — and connectDialog's save() sweeps the replaced id.
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  assert.equal(typeof prov.sweepProvisionMemory, "function",
    "AC3: sweepProvisionMemory(poolId) must be exported from providers.js — forgetPool's MAGPIE_OK loop extracted (C3)");
  const START = {
    A: { nas: { choice: "provision", client: true }, office: "direct" },
    B: { nas: "direct" },
    hub: { office: { choice: "direct", client: false } },
  };
  const AFTER = { A: { office: "direct" }, hub: { office: { choice: "direct", client: false } } };
  herdr.setShared(prov.MAGPIE_OK, JSON.parse(JSON.stringify(START)));
  prov.sweepProvisionMemory("nas");
  assert.deepEqual(herdr.shared(prov.MAGPIE_OK), AFTER,
    "AC3: the sweep drops the pool's record on EVERY machine and prunes B's empty husk");
  prov.sweepProvisionMemory("not-there");
  assert.deepEqual(herdr.shared(prov.MAGPIE_OK), AFTER,
    "AC3: sweeping an unknown id is a no-op, not a clobber");
  // forgetPool lands the same all-machine sweep (the delegation, behaviorally)
  herdr.setShared(prov.POOLS, {
    nas: { name: "NAS", endpoint: "http://nas:3425", adminKey: "mk-1", launchKey: "gk-1" },
    office: { name: "Office", endpoint: "http://office:3425", adminKey: "mk-2", launchKey: "gk-2" },
  });
  herdr.setShared(prov.MAGPIE_OK, JSON.parse(JSON.stringify(START)));
  prov.forgetPool("nas");
  assert.deepEqual(herdr.shared(prov.MAGPIE_OK), AFTER,
    "AC3: forgetPool lands the same all-machine sweep (it delegates to sweepProvisionMemory)");
  assert.deepEqual(Object.keys(herdr.shared(prov.POOLS)), ["office"],
    "AC3: forgetPool still drops only the named profile");
  herdr.setShared(prov.POOLS, {});
  herdr.setShared(prov.MAGPIE_OK, {});
  // source pins: the sweep call lives inside forgetPool and inside
  // connectDialog's save; the MAGPIE_OK loop is gone from forgetPool's body.
  const pvSrc = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  const fp = pvSrc.match(/export function forgetPool\([^)]*\) \{[\s\S]*?\n\}/);
  assert.ok(fp, "AC3: forgetPool found in providers.js");
  assert(fp[0].includes("sweepProvisionMemory(poolId)"),
    "AC3: forgetPool delegates — the sweep call is in its body");
  assert(!fp[0].includes("MAGPIE_OK") && !fp[0].includes("for (const m of"),
    "AC3: forgetPool no longer inlines the MAGPIE_OK loop (C3: the sweep exists once)");
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const save = panel.match(/const save = cx => \{[\s\S]*?\n    \};/);
  assert.ok(save, "AC3: connectDialog's save found in the panel source");
  assert(save[0].includes("sweepProvisionMemory(profile.id)"),
    "AC3: the save arms the replace and sweeps the replaced profile's provision memory (F-η)");
  assert(panel.includes("resets every machine's provision memory"),
    "AC3: the arm sentence is present in the dialog copy");
  ok("AC3 (C3): sweepProvisionMemory sweeps machines + prunes husks, forgetPool delegates, save() sweeps the replaced id");
}

// [AC5] (C5) F-β family-fit rendering: poolFamilyFit(payload, app) unit +
// the fit riding the panelRows map and both render surfaces (dim + login·
// tag; display-only — dim never hides, cards stay launchable everywhere).
{
  const prov = await import("./providers.js");
  assert.equal(typeof prov.poolFamilyFit, "function",
    "AC5: poolFamilyFit(payload, app) must be exported from providers.js — the family-fit display resolution (C5)");
  assert.equal(prov.poolFamilyFit({}, "claude"), "any", "AC5: no account → any (non-login cards untouched)");
  assert.equal(prov.poolFamilyFit({ id: "deepseek" }, "claude"), "any", "AC5: an account-less payload → any");
  assert.equal(prov.poolFamilyFit(null, "claude"), "any", "AC5: a null payload → any");
  assert.equal(prov.poolFamilyFit({ account: { agent: "cursor", builtin: true } }, "claude"), "any",
    "AC5: builtin truthy → any (plugin-backed is family-agnostic — the gateway translates)");
  assert.equal(prov.poolFamilyFit({ account: { agent: "claude" } }, "claude"), "own", "AC5: agent === app → own");
  assert.equal(prov.poolFamilyFit({ account: { agent: "copilot" } }, "claude"), "other",
    "AC5: a foreign agent id (copilot) → other — vocabulary-free, any unknown id lands safely");
  assert.equal(prov.poolFamilyFit({ account: { agent: "cursor", WSL: true } }, "claude"), "other",
    "AC5: WSL does not bend the fit — a foreign agent stays other");
  assert.equal(prov.poolFamilyFit({ account: { agent: "cursor", WSL: true } }, "cursor"), "own",
    "AC5: WSL does not bend the fit — the matching agent stays own");
  const pvSrc5 = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  assert(pvSrc5.includes("fit: poolFamilyFit(c.payload, app)"),
    "AC5: the panelRows pool map carries fit: poolFamilyFit(c.payload, app)");
  const panel5 = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  assert(panel5.includes("login·"), "AC5: the panel row's tag renders login·<agent>");
  assert(panel5.includes("·wsl"), "AC5: the panel tag carries the ·wsl suffix when the account rides WSL");
  assert(panel5.includes('fit === "other"'), "AC5: the panel row dims the whole row on fit other (the move-lock affordance)");
  const menu5 = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/main.js"), "utf8");
  assert(menu5.includes("login·") && menu5.includes("·wsl"), "AC5: the menu subrow renders the same login· tag");
  assert(menu5.includes('p.fit === "other"'), "AC5: the menu subrow passes the dim argument for fit other");
  ok("AC5 (C5): poolFamilyFit own/other/any pinned; panelRows carries fit; both surfaces dim + retag login·");
}

// [AC6] (C6) §7.5 login-state display: officialLoginFact(card, app, machine)
// over the fixture homes — presence-level only. The claude bound drives ride
// the K1/K5/K4/K2/K3 fixtures seeded above (claude_accounts.json already
// carries the emails C6 labels with); the non-bound drive re-dresses A's
// default-slot identity with its oauthAccount email (the seeded write above
// re-lands fresh every run, so the extra field cannot leak into the earlier
// pins).
{
  const prov = await import("./providers.js");
  assert.equal(typeof prov.officialLoginFact, "function",
    "AC6: officialLoginFact(card, app, machine) must be exported from providers.js — presence-level login display for official cards (C6)");
  const labels = [];
  const fact = async (card, app, machine) => {
    const f = await prov.officialLoginFact(card, app, machine);
    labels.push(f.label);
    return f;
  };
  // claude bound, shape ① (the dir carries the FileStore login) → present
  assert.deepEqual(await fact({ name: "Rig LF Real", official: "account-dir", accountId: K1 }, "claude", "A"),
    { state: "present", label: "real@example.com" },
    "AC6: claude bound, dir login → present, label = the table entry's email");
  // claude bound, shape ② (the default slot IS the bound account) → present
  assert.deepEqual(await fact({ name: "Rig LF Slot", official: "account-dir", accountId: K5 }, "claude", "A"),
    { state: "present", label: "slot@example.com" },
    "AC6: claude bound, default-slot identity → present with the table email");
  // claude bound, the off-device family (missing dir / no table row / invalid key)
  assert.deepEqual(await fact({ name: "Rig LF Nodir", official: "account-dir", accountId: K4 }, "claude", "A"),
    { state: "off-device", label: "not on device" }, "AC6: claude bound, dir missing on the machine → off-device");
  assert.deepEqual(await fact({ name: "Rig LF NoRow", official: "account-dir", accountId: K2 }, "claude", "A"),
    { state: "off-device", label: "not on device" }, "AC6: claude bound, no table row → off-device");
  assert.deepEqual(await fact({ name: "Rig LF Badid", official: "account-dir", accountId: K3 }, "claude", "A"),
    { state: "off-device", label: "not on device" }, "AC6: claude bound, invalid local_id → off-device");
  // claude non-bound: the machine's default-slot login (home-root + legacy precedence)
  fs.writeFileSync(A + "/.claude.json", JSON.stringify({ oauthAccount: {
    accountUuid: "55555555-6666-7777-8888-999999999999",
    organizationUuid: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    email: "slot@example.com" } }));
  assert.deepEqual(await fact({ name: "Rig LF Plain", official: "plain" }, "claude", "A"),
    { state: "present", label: "slot@example.com" },
    "AC6: claude non-bound, a default-slot login → present with its oauthAccount email");
  assert.deepEqual(await fact({ name: "Rig LF Plain", official: "plain" }, "claude", "B"),
    { state: "absent", label: "no login on device" },
    "AC6: claude non-bound, no login on the machine → absent");
  // codex official: auth.json at the ccOverrideDir-resolved home
  fs.mkdirSync(B + "/.codex", { recursive: true });
  fs.writeFileSync(B + "/.codex/auth.json", JSON.stringify({ tokens: { access_token: "at", account_id: "rig" } }));
  fs.writeFileSync(B + "/.cc-switch/settings.json", "{}");
  assert.deepEqual(await fact({ name: "Rig LF Cx", official: "live-home", current: true }, "codex", "B"),
    { state: "present", label: "auth present" },
    "AC6: codex official, auth.json at the resolved home → present (presence, never validity)");
  const CXEMPTY = B + "/codex-lf-empty";
  fs.rmSync(CXEMPTY, { recursive: true, force: true });
  fs.mkdirSync(CXEMPTY, { recursive: true });
  fs.writeFileSync(B + "/.cc-switch/settings.json", JSON.stringify({ codex_config_dir: CXEMPTY }));
  assert.deepEqual(await fact({ name: "Rig LF Cx", official: "live-home", current: true }, "codex", "B"),
    { state: "unverified", label: "login unverified" },
    "AC6: codex official, no auth.json → unverified (the Keyring store deletes it by design — absence never reads as logged out)");
  // grok official: the same presence read at its resolved home
  const GKP = A + "/grok-lf-live", GKE = A + "/grok-lf-empty";
  fs.rmSync(GKP, { recursive: true, force: true }); fs.rmSync(GKE, { recursive: true, force: true });
  fs.mkdirSync(GKP, { recursive: true });
  fs.writeFileSync(GKP + "/auth.json", "{}");
  fs.writeFileSync(A + "/.cc-switch/settings.json", JSON.stringify({ grok_config_dir: GKP, codex_config_dir: "/rig/codex-live" }));
  assert.deepEqual(await fact({ name: "Rig LF Gk", official: "live-home", current: true }, "grok", "A"),
    { state: "present", label: "auth present" }, "AC6: grok official, auth.json at the resolved home → present");
  fs.writeFileSync(A + "/.cc-switch/settings.json", JSON.stringify({ grok_config_dir: GKE, codex_config_dir: "/rig/codex-live" }));
  assert.deepEqual(await fact({ name: "Rig LF Gk", official: "live-home", current: true }, "grok", "A"),
    { state: "unverified", label: "login unverified" }, "AC6: grok official, no auth.json → unverified");
  // restore the fixture homes this group re-dressed
  fs.rmSync(CXEMPTY, { recursive: true, force: true });
  fs.rmSync(GKP, { recursive: true, force: true }); fs.rmSync(GKE, { recursive: true, force: true });
  fs.writeFileSync(A + "/.cc-switch/settings.json", JSON.stringify({ grok_config_dir: "/rig/grok-live", codex_config_dir: "/rig/codex-live" }));
  fs.writeFileSync(B + "/.cc-switch/settings.json", JSON.stringify({ codex_config_dir: "~/codex-live" }));
  // negative pins (audit §6.3): the label family claims PRESENCE only —
  // no validity wording anywhere in what the fact renders. The scan reads
  // each label's FIXED part only: the email surface is a fixture identity,
  // stripped first, so a future fixture email containing "valid" cannot
  // false-positive the fixed-vocabulary scan (the constants — auth present /
  // not on device / no login on device / login unverified — still scan whole)
  for (const l of labels)
    assert(!/valid|verified login|已登录/.test(l.replace(/\S+@\S+/g, "")),
      "AC6: no label may claim validity — offending label: " + JSON.stringify(l));
  // source pins: the enrichment rides readProviders' §7.5 post-step (whose
  // rows panelRows' cc-switch branch serves verbatim) and both render
  // surfaces wear it (the twins' byte-identity is AC7's first pin)
  const pvSrc6 = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  assert(pvSrc6.includes("card.loginFact = fact"),
    "AC6: readProviders' §7.5 post-step enriches official rows — the assignment literal 'card.loginFact = fact' rides the official-row loop (not merely officialLoginFact's own body)");
  const panel6 = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  assert(panel6.includes("loginFact"), "AC6: the panel row renders loginFact's label as the extra dim tag");
  const menu6 = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/main.js"), "utf8");
  assert(menu6.includes("loginFact"), "AC6: the menu subrow renders loginFact's label too");
  ok("AC6 (C6): officialLoginFact presence matrix over the fixture homes; labels carry no validity claims; enrichment + render pins");
}

// [AC1] (C1) local-gateway connect — the pure seam: localGatewayDecision(
// answered, profiles) driven directly (the exec wrapper stays unpinned-thin).
// Fixtures are pre-flighted against poolBase's actual normalization so the
// duplicate-suppression arm is genuinely exercised, not assumed.
{
  const prov = await import("./providers.js");
  const ADDR = "http://127.0.0.1:3425";
  assert.equal(typeof prov.localGatewayDecision, "function",
    "AC1: localGatewayDecision(answered, profiles) must be exported from providers.js — the pure detect seam (C1)");
  const DUPES = ["http://127.0.0.1:3425", "http://127.0.0.1:3425/", "127.0.0.1", "127.0.0.1:3425", "http://127.0.0.1"];
  for (const e of DUPES)
    assert.equal(prov.poolBase(e), ADDR,
      "AC1 fixture: poolBase(" + JSON.stringify(e) + ") must normalize to the probed address — the fixture only exercises the suppression arm if it does");
  const FOREIGN = ["nas", "https://gw.corp.example", "http://nas:9000"];
  for (const e of FOREIGN)
    assert.notEqual(prov.poolBase(e), ADDR,
      "AC1 fixture: poolBase(" + JSON.stringify(e) + ") must NOT normalize to the probed address — the fixture only exercises the pass-through arm if it does not");
  assert.equal(prov.localGatewayDecision(true, {}), ADDR,
    "AC1: answered + empty POOLS → the address");
  assert.equal(prov.localGatewayDecision(true, {
    nas: { name: "NAS", endpoint: "nas", adminKey: "mk", launchKey: "gk" },
  }), ADDR, "AC1: answered + a bare-host-spelled profile → the address");
  assert.equal(prov.localGatewayDecision(true, {
    tls: { name: "TLS", endpoint: "https://gw.corp.example", adminKey: "mk", launchKey: "gk" },
  }), ADDR, "AC1: answered + an https-URL profile → the address");
  assert.equal(prov.localGatewayDecision(true, {
    office: { name: "Office", endpoint: "http://nas:9000", adminKey: "mk", launchKey: "gk" },
  }), ADDR, "AC1: answered + an other-port profile → the address");
  for (const e of DUPES)
    assert.equal(prov.localGatewayDecision(true, {
      dup: { name: "Dup", endpoint: e, adminKey: "mk", launchKey: "gk" },
    }), null,
    "AC1: answered + a profile whose poolBase normalizes to the address (" + JSON.stringify(e) + ") → null (duplicate suppression, csr F5)");
  assert.equal(prov.localGatewayDecision(true, { ghost: { name: "no endpoint" } }), ADDR,
    "AC1: an entry with no endpoint normalizes to null — it cannot suppress the hint");
  assert.equal(prov.localGatewayDecision(false, {}), null,
    "AC1: not answered → null");
  // the real call shape (C2): fed straight from shared(POOLS), restored after
  const herdr = await import("herdr");
  herdr.setShared(prov.POOLS, { remote: { name: "Remote", endpoint: "http://nas:9000", adminKey: "mk", launchKey: "gk" } });
  assert.equal(prov.localGatewayDecision(true, herdr.shared(prov.POOLS)), ADDR,
    "AC1: fed the live shared(POOLS) map (a foreign profile) → the address");
  herdr.setShared(prov.POOLS, { local: { name: "Local", endpoint: "127.0.0.1", adminKey: "mk", launchKey: "gk" } });
  assert.equal(prov.localGatewayDecision(true, herdr.shared(prov.POOLS)), null,
    "AC1: fed the live shared(POOLS) map (a loopback profile) → null");
  herdr.setShared(prov.POOLS, {});
  ok("AC1 (C1): localGatewayDecision — address over empty/foreign profiles, null on every poolBase-normalizing duplicate + not-answered");
}

// [AC2] (C1/C2) source pins: the keyless probe + the dialog affordance.
// Extractions follow the suite's function-body discipline (non-greedy to the
// closing brace at the block's own indent), validated against the current
// sources' shapes.
{
  const pvSrc = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  const probe = pvSrc.match(/export async function localGatewayProbe\([^)]*\) \{[\s\S]*?\n\}/);
  assert.ok(probe, "AC2: localGatewayProbe() must be exported from providers.js as an async function (C1)");
  assert(probe[0].includes("poolPing(null, \"http://127.0.0.1:3425\")"),
    "AC2: the probe pings the default address on the panel host — poolPing(null, \"http://127.0.0.1:3425\") in its body");
  assert(!/adminKey|launchKey|--header|plantSecret/.test(probe[0]),
    "AC2: negative pin — the probe body carries no credential token (keyless: no admin/launch key, no --header, no plantSecret)");
  const decision = pvSrc.match(/export function localGatewayDecision\([^)]*\) \{[\s\S]*?\n\}/);
  assert.ok(decision, "AC2: localGatewayDecision() must be exported from providers.js as a sync (pure) function (C1)");
  assert(decision[0].includes("poolBase"),
    "AC2: the decision suppresses via poolBase's normalization, not a raw endpoint compare");
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const cblock = panel.match(/if \(props\(\)\?\.mode === "connect"\) \{[\s\S]*?\n    \}/);
  assert.ok(cblock, "AC2: the connect-open branch found in the panel source");
  assert(cblock[0].includes("cx.spawn"),
    "AC2: the probe fires on dialog open — a cx.spawn rides the connect-open branch (one fire per open, ODP-2)");
  assert(cblock[0].includes("localGatewayProbe()"), "AC2: the spawn's call site is localGatewayProbe()");
  assert(cblock[0].includes("this.cLocalGateway"),
    "AC2: the probe's answer is stored as this.cLocalGateway (fire-and-store, C3)");
  const cdBody = panel.match(/connectDialog\(\) \{[\s\S]*?\n  \}/);
  assert.ok(cdBody, "AC2: connectDialog found in the panel source");
  const lines = cdBody[0].split("\n");
  const condLine = lines.find(l => l.includes("localGatewayDecision"));
  assert.ok(Boolean(condLine) && condLine.includes(".when("),
    "AC2: the hint renders only under the decision condition — localGatewayDecision appears in the render (.when) condition");
  assert(condLine.includes("this.cLocalGateway"),
    "AC2: the render condition includes the probe's stored answer (detection hits)");
  assert(condLine.includes("POOLS"),
    "AC2: the decision is fed the recorded POOLS map, not a hardcoded list (duplicate suppression over real profiles)");
  // the click-to-fill guard: extract the whole .when( link (its head line up
  // to the next 6-space chain link) and pin the emptiness guard's shape —
  // this.cInput values are read through .value() (the save arm's precedent)
  const headIdx = lines.findIndex(l => l.includes("localGatewayDecision") && l.includes(".when("));
  let endIdx = lines.length;
  for (let k = headIdx + 1; k < lines.length; k++)
    if (/^ {6}\.\w+\(/.test(lines[k])) { endIdx = k; break; }
  const hintBlock = lines.slice(headIdx, endIdx).join("\n");
  assert(hintBlock.includes("this.cInput.endpoint"), "AC2: the hint's click targets the endpoint field");
  assert(hintBlock.includes("on_click"), "AC2: the fill rides the hint's click handler");
  assert(/!\s*this\.cInput\.endpoint\.value\(\)(?:\.trim\(\))?/.test(hintBlock)
    || /this\.cInput\.endpoint\.value\(\)(?:\.trim\(\))?\s*===\s*""/.test(hintBlock),
    "AC2: the click-to-fill guard checks the endpoint field's emptiness via its .value() read — a half-typed endpoint is never overwritten (csr F9)");
  ok("AC2 (C1/C2): keyless default-address probe pinned (no credential tokens); the dialog spawns it on open; the hint renders only under the decision condition; click fills only an empty endpoint");
}

// [AC3] (C3/P1-P2) failure + debris honesty: the hint node exists only inside
// a .when( conditional, and the probe's storage is wrapped in a catch →
// false — never a thrown surface.
{
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const cblock = panel.match(/if \(props\(\)\?\.mode === "connect"\) \{[\s\S]*?\n    \}/);
  assert.ok(cblock, "AC3: the connect-open branch found in the panel source");
  const spawns = cblock[0].match(/cx\.spawn\(async\s*(?:\(\w+\)|\w+)\s*=>\s*\{[\s\S]*?\n      \}\);/g) ?? [];
  const probeSpawn = spawns.find(s => s.includes("localGatewayProbe"));
  assert.ok(probeSpawn, "AC3: the probe rides exactly one spawn in the connect-open branch (extracted probe block)");
  assert(/catch\s*(?:\([^)]*\))?\s*\{[^}]*=\s*false/.test(probeSpawn),
    "AC3: the probe result storage is wrapped in a catch → false (probe failure degrades to no hint, never an error surface)");
  const cdBody = panel.match(/connectDialog\(\) \{[\s\S]*?\n  \}/);
  assert.ok(cdBody, "AC3: connectDialog found in the panel source");
  const HINT = "a magpie gateway is answering on this machine — http://127.0.0.1:3425";
  const lines = cdBody[0].split("\n");
  const hits = [];
  lines.forEach((l, i) => { if (l.includes(HINT)) hits.push(i); });
  assert.equal(hits.length, 1, "AC3: the hint copy renders exactly once in connectDialog (one dim hint line, C2)");
  for (const i of hits) {
    let j = i;
    while (j >= 0 && !/^ {6}\.\w+\(/.test(lines[j])) j--;
    assert.ok(j >= 0, "AC3: the hint copy sits under a chain link in connectDialog");
    assert(lines[j].startsWith("      .when("),
      "AC3: the hint node lives inside a .when( conditional — never rendered unconditionally (P1: no hint node outside the condition) — head: " + JSON.stringify(lines[j].trim()));
  }
  ok("AC3 (C3/P1-P2): the hint node rides a .when( conditional only; the probe stores catch → false (failure renders nothing)");
}

// [AC5] (outer-review nit 1) constant-address coherence: the fill literal and
// the decision's comparison must stay in lockstep with the probed default — a
// future port change cannot update the probe and strand the others silently.
{
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const prov = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  const ADDR = "http://127.0.0.1:3425";
  assert(panel.includes(`set_value("${ADDR}")`),
    "AC5: the hint's click fills exactly the probed default address (the fill literal stays in lockstep with the probe)");
  const dec = prov.match(/export function localGatewayDecision\([^)]*\) \{[\s\S]*?\n\}/);
  assert.ok(dec, "AC5: localGatewayDecision found in providers.js");
  assert(dec[0].includes(`"${ADDR}"`),
    "AC5: localGatewayDecision compares against the same default address literal the probe asks");
  ok("AC5: default-address coherence — probe, decision, and fill all spell one constant address");
}

// ===========================================================================
// local gateway binding & visibility scoping (docs/local-gateway-binding.
// blueprint.md, AC1-AC6). RED phase: the C1 exports do not exist yet, so the
// first pin below fails as an assertion — every pre-existing pin above has
// already run green by the time it fires. Anchors are psv-verified at
// e626764 (the blueprint's anchor list); extraction regexes follow the
// suite's function-body discipline (non-greedy to the closing brace at the
// block's own indent), validated against the current sources.
// ===========================================================================

// [AC1] (binding C1) isLocalGateway's fixture matrix — every fixture
// PRE-FLIGHTED against poolBase's real normalization before the judged arm
// relies on the derivation — and visiblePoolProfiles' machine scoping over
// fixture POOLS (restored after).
{
  const prov = await import("./providers.js");
  assert.equal(typeof prov.isLocalGateway, "function",
    "AC1: isLocalGateway(profile) must be exported from providers.js — the loopback-literal judge (C1/B2)");
  const MATRIX = [
    // locals — the loopback literal set {localhost, 127.0.0.1, ::1} across
    // its storable spellings (csr F9/P6; the bare-::1 and ::1:3425 arms
    // exercise §4's fallback + its remainder guard, csr N3/R4-1)
    ["localhost", "http://localhost:3425", true],
    ["127.0.0.1", "http://127.0.0.1:3425", true],
    ["http://127.0.0.1", "http://127.0.0.1:3425", true],
    ["[::1]:3425", "http://[::1]:3425", true],
    ["::1", "http://::1", true], // bare: http://::1 rejects WHATWG parse → the guarded fallback keeps it (stripping would end at ":")
    ["::1:3425", "http://::1:3425", true], // the guard permits this strip (remainder "::1" has a non-colon char)
    ["http://[::1]:3425", "http://[::1]:3425", true],
    // non-locals — over-hide is the safe direction, false-local is not
    ["nas", "http://nas:3425", false],
    ["https://nas.local", "https://nas.local:3425", false],
    ["::1:", "http://::1:", false], // no port suffix → no strip (csr F9)
    [":::1", "http://:::1", false],
    ["::1:3425:9", "http://::1:3425:9", false], // degenerate spelling keeps (over-hide)
    ["fe80::1", "http://fe80::1", false],
    ["fe80::1:3425", "http://fe80::1:3425", false],
  ];
  for (const [endpoint, base, local] of MATRIX) {
    assert.equal(prov.poolBase(endpoint), base,
      "AC1 fixture pre-flight: poolBase(" + JSON.stringify(endpoint) + ") must normalize to " + JSON.stringify(base) + " — the fixture only exercises the judged arm if it does");
    assert.equal(prov.isLocalGateway({ endpoint }), local,
      "AC1: isLocalGateway({endpoint: " + JSON.stringify(endpoint) + "}) must be " + local + " — host " + JSON.stringify(base) + (local ? " is in" : " is not in") + " the loopback literal set {localhost, 127.0.0.1, ::1}");
  }
  assert.equal(typeof prov.visiblePoolProfiles, "function",
    "AC1: visiblePoolProfiles(machine) must be exported from providers.js — the ONE visibility seam every scoped consumer reads (C1/B3)");
  const herdr = await import("herdr");
  const localA = { name: "LocalA", endpoint: "http://127.0.0.1:3425", adminKey: "mk", launchKey: "gk", bound: "" };
  const remoteB = { name: "RemoteB", endpoint: "http://nas.lan:3425", adminKey: "mk", launchKey: "gk" };
  const localLegacy = { name: "Legacy", endpoint: "127.0.0.1", adminKey: "mk", launchKey: "gk" };
  herdr.setShared(prov.POOLS, { localA, remoteB, localLegacy });
  assert.deepEqual(Object.keys(prov.visiblePoolProfiles("")).sort(), ["localA", "localLegacy", "remoteB"],
    "AC1: machine \"\" sees all three fixtures (the host's bound-\"\" profile, the un-filterable LAN profile, the legacy loopback deriving \"\" by the address rule)");
  assert.deepEqual(Object.keys(prov.visiblePoolProfiles("B")), ["remoteB"],
    "AC1: machine \"B\" sees only the LAN profile (localA bound \"\" ≠ B; localLegacy derives \"\")");
  herdr.setShared(prov.POOLS, {
    remoteB,
    boundElsewhere: { name: "Elsewhere", endpoint: "http://nas2.lan:3425", adminKey: "mk", launchKey: "gk", bound: "B" },
  });
  assert.deepEqual(Object.keys(prov.visiblePoolProfiles("")).sort(), ["boundElsewhere", "remoteB"],
    "AC1: a non-local profile ignores bound — visible on every machine (D3 untouched)");
  herdr.setShared(prov.POOLS, { localB: { name: "LocalB", endpoint: "http://[::1]:3425", adminKey: "mk", launchKey: "gk", bound: "B" } });
  assert.deepEqual(Object.keys(prov.visiblePoolProfiles("")), [],
    "AC1: machine \"\" with a bound:\"B\" profile → hidden on \"\"");
  assert.deepEqual(Object.keys(prov.visiblePoolProfiles("B")), ["localB"],
    "AC1: that bound:\"B\" profile shows on its own machine B");
  herdr.setShared(prov.POOLS, {});
  ok("AC1 (C1): isLocalGateway matrix (7 local / 7 non-local spellings, poolBase pre-flighted) + visiblePoolProfiles scoping (all/only-remote/ignores-bound/bound-B arms)");
}

// [AC2] (binding C2) source pins: the save literal stamps bound: "" (the
// F-η replace path re-stamps the same literal region — pinned once), and
// bound is never a form field. The negative pin scans the KEY SOURCES (the
// cInput construction, the cInput.<key> reads, the field() call sites), not
// the whole dialog text — the save stamp legitimately lives inside it.
{
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const save = panel.match(/const save = cx => \{[\s\S]*?\n    \};/);
  assert.ok(save, "AC2: the save closure found in the panel source (main.js:1698-1734, the profile-write region)");
  assert(save[0].includes("bound: \"\""),
    "AC2: the save literal stamps bound: \"\" unconditionally (the dialog's host, csr F1) — the same literal region the F-η replace path re-stamps (pin once; the :1724 write is unchanged otherwise)");
  const cdBody = panel.match(/connectDialog\(\) \{[\s\S]*?\n  \}/);
  assert.ok(cdBody, "AC2: connectDialog found in the panel source");
  const cblock = panel.match(/if \(props\(\)\?\.mode === "connect"\) \{[\s\S]*?\n    \}/);
  assert.ok(cblock, "AC2: the connect-open branch found in the panel source");
  const ciBlock = cblock[0].match(/this\.cInput = \{[\s\S]*?\n      \};/);
  assert.ok(ciBlock, "AC2: the cInput construction found in the connect-open branch");
  const keys = new Set();
  for (const m of ciBlock[0].matchAll(/^ {8}(\w+):/gm)) keys.add(m[1]);
  for (const m of panel.matchAll(/this\.cInput\.(\w+)/g)) keys.add(m[1]);
  for (const m of cdBody[0].matchAll(/field\("(\w+)"/g)) keys.add(m[1]);
  assert.deepEqual([...keys].sort(), ["adminKey", "endpoint", "id", "launchKey", "name"],
    "AC2: the connect dialog's input keys are exactly the five of today — bound is never among them (negative pin)");
  assert(!/cInput\.bound|cInput\["bound"\]|field\("bound"/.test(panel),
    "AC2: negative pin — no Input/field construction mentions bound anywhere in the panel source (no UI surfaces the field, C2)");
  ok("AC2 (C2): the save literal stamps bound: \"\" (replace path re-stamps the same region); bound is never a form field");
}

// [AC3] (binding C3) panelRows' selection unit over fixture POOLS {hidden
// local + visible remote} (driven through the rig's Management-API fixture,
// restored after), then source pins: refresh resolves this.pool through the
// visible set ONCE, BEFORE the rows read, and the status fetch reuses the
// same resolved pool.
{
  const prov = await import("./providers.js");
  const herdr = await import("herdr");
  fs.writeFileSync(ROOT + "/mgmt-fixture.json", JSON.stringify({
    adminKey: "mk-rig",
    plainKeys: ["gk-share"],
    models: { pool: ["remote/deepseek/deepseek-chat"] },
    routes: { providers: { providers: [{ id: "deepseek", name: "DeepSeek", models: ["remote/deepseek/deepseek-chat"] }] }, "routing-groups": { groups: [] } },
  }));
  process.env.MAGPIE_RIG_FIXTURE = ROOT + "/mgmt-fixture.json";
  delete process.env.MAGPIE_RIG_MODE;
  herdr.setShared(prov.POOLS, {
    localhidden: { name: "Hidden Local", endpoint: "http://127.0.0.1:3425", adminKey: "mk-rig", launchKey: "gk-1" },
    remote: { name: "Remote", endpoint: "http://nas.lan:3425", adminKey: "mk-rig", launchKey: "gk-1" },
  });
  herdr.setShared(prov.SOURCE, { B: "magpie" }); // recorded choice: the view must not ride the db fallback chain
  assert.deepEqual(await prov.panelRows("B", "claude", "localhidden"), [],
    "AC3: panelRows with an explicitly named id that is NOT in visiblePoolProfiles(machine) returns [] — no cross-reading a hidden pool's management answer under another name (csr F4)");
  const rows = await prov.panelRows("B", "claude");
  assert.equal(rows[0]?.pool_prefix, "remote",
    "AC3: the unset poolId path falls through to the FIRST VISIBLE entry — the hidden local ahead in insertion order must not win it (B4.1)");
  assert(rows.length > 0, "AC3: the unset path still renders rows (the visible remote's cards — S2's list renders the remote)");
  herdr.setShared(prov.POOLS, {});
  herdr.setShared(prov.SOURCE, {});
  fs.rmSync(ROOT + "/mgmt-fixture.json", { force: true });
  delete process.env.MAGPIE_RIG_FIXTURE;
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const refresh = panel.match(/^  refresh\(cx\) \{[\s\S]*?\n  \}/m);
  assert.ok(refresh, "AC3: refresh found in the panel source");
  const rLines = refresh[0].split("\n");
  const resIdx = rLines.findIndex(l => l.includes("visiblePoolProfiles"));
  const prIdx = rLines.findIndex(l => l.includes("panelRows("));
  assert.ok(prIdx > -1, "AC3: the panelRows call found in refresh's body");
  assert(resIdx > -1,
    "AC3: refresh must resolve this.pool through the visible set — visiblePoolProfiles must appear in refresh's body (B4.4)");
  assert(resIdx < prIdx,
    "AC3: the visible-set resolution appears BEFORE the panelRows call in refresh — the resolved id feeds the rows read (:327), not the raw stale id (csr N1)");
  const prArg = (refresh[0].match(/panelRows\(machine, app, ([^)]+)\)/) || [])[1];
  const stArg = (refresh[0].match(/poolStatus\(machine, ([^)]+)\)/) || [])[1];
  assert.ok(prArg && stArg && prArg.trim() === stArg.trim(),
    "AC3: the status fetch (:334) reuses the SAME resolved pool the panelRows call gets (" + JSON.stringify(prArg) + " vs " + JSON.stringify(stArg) + ") — chip highlight, status row, and list sections agree (csr N1)");
  ok("AC3 (C3): named-hidden panelRows → [], unset → first visible; refresh resolves through the visible set before the rows read and the status fetch reuses it");
  // Fix-round strengthen (outer review C-1): the resolution is MEMBERSHIP over
  // the visible set — null-coalescing over ALL profiles let a stale this.pool
  // naming a hidden profile pass through and probe on the machine it is
  // hidden from (PRD S2/S6).
  assert(refresh[0].includes("(Object.keys(poolProfiles()).includes(this.pool) ? this.pool : Object.keys(poolProfiles())[0]) ?? null"),
    "AC3 strengthen (C-1): refresh's pool resolution is the membership guard — includes(this.pool) over the VISIBLE set, so a stale this.pool naming a hidden profile falls to the first visible instead of probing it; chip highlight, status row and list sections agree through membership resolution (csr N1/B4.4)");
  ok("AC3 strengthen (C-1): refresh resolves this.pool by membership over the visible set (includes(this.pool) ternary, not null-coalescing over all profiles)");
  // L052 closure (S6's "exactly three writers"), fix round: an enumerated
  // census of the assignment writers, and refresh's extracted body carries
  // no write-back — the membership resolution is a local const.
  const writers = panel.split("\n").filter(l => l.includes("this.pool ="));
  assert.equal(writers.length, 3,
    "L052 closure: this.pool has exactly three assignment writers in main.js (the source-tab pick, the poolRow chip click, the poolRow forget) — found " + writers.length);
  assert(!refresh[0].includes("this.pool ="),
    "L052 closure: refresh's extracted body contains no this.pool = assignment — the membership resolution is a local const, no write-back");
  ok("L052 closure: this.pool keeps exactly three writers (source-tab pick, chip click, forget) and refresh's body never writes it back — adjudicated by the fix round's writers/no-write-back pin");
}

// [AC4] (binding C4) the remaining consumers: the agent-menu's ONE sectioning
// edit, poolRow's chips + current, the render-side pair, refresh's noPools
// gate, and poolEmpty's scoped variant (the zero-profile copy untouched).
{
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const menu = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/main.js"), "utf8");
  const secLines = menu.split("\n").filter(l => l.trim().startsWith("const pools = Object.entries("));
  assert.equal(secLines.length, 1, "AC4: the agent-menu's pool sectioning line found (main.js:113)");
  assert(secLines[0].includes("visiblePoolProfiles"),
    "AC4: the agent-menu's multi-pool sectioning filters through visiblePoolProfiles(machine) — hidden pools get no section (csr F4's other arm; the ONE menu-side edit, ODP-8)");
  const poolRow = panel.match(/^  poolRow\(\) \{[\s\S]*?\n  \}/m);
  assert.ok(poolRow, "AC4: poolRow found in the panel source");
  const curLine = poolRow[0].split("\n").find(l => l.includes("const current = "));
  assert.ok(curLine, "AC4: poolRow's current-resolution line found (:848)");
  assert(curLine.includes("visiblePoolProfiles") || (poolRow[0].includes("visiblePoolProfiles") && !curLine.includes("poolProfiles()")),
    "AC4: poolRow's current resolution keys the visible set (csr F6 — today pools.includes(this.pool) ? this.pool : pools[0] reads ALL profiles); forget stays anchored to the resolved current");
  const emptyLine = panel.split("\n").find(l => l.includes(".when(unix && !this.note && this.source === \"magpie\" &&"));
  const listLine = panel.split("\n").find(l => l.includes(".when(unix && !this.note && !(this.source === \"magpie\" &&"));
  assert.ok(emptyLine && listLine, "AC4: the render-side empty/list branch pair found (main.js:1918/:1920)");
  assert(emptyLine.includes("visiblePoolProfiles") && listLine.includes("visiblePoolProfiles"),
    "AC4: BOTH arms of the render pair key the visible count — the scoped empty state renders at zero visible and the stale-list complement cannot render a blank panel (csr F3)");
  const refresh = panel.match(/^  refresh\(cx\) \{[\s\S]*?\n  \}/m);
  assert.ok(refresh, "AC4: refresh found in the panel source");
  const noPoolsLine = refresh[0].split("\n").find(l => l.includes("const noPools = "));
  assert.ok(noPoolsLine, "AC4: refresh's noPools line found (:324)");
  assert(noPoolsLine.includes("visiblePoolProfiles") || (refresh[0].includes("visiblePoolProfiles") && !noPoolsLine.includes("poolProfiles()")),
    "AC4: noPools counts VISIBLE profiles — a machine with only a hidden local pool gets the empty state, never a read attempt (B4.5)");
  const poolEmpty = panel.match(/^  poolEmpty\(\) \{[\s\S]*?\n  \}/m);
  assert.ok(poolEmpty, "AC4: poolEmpty found in the panel source");
  assert(poolEmpty[0].includes("belongs to"),
    "AC4: poolEmpty carries the scoped variant — the first line states belonging: \"the recorded gateway belongs to <machine> — it shows there, not here\" (csr F8/ODP-5)");
  assert(poolEmpty[0].includes("=== \"\" ? \"this machine (the Herdr host)\""),
    "AC4: the scoped variant renders the bound machine per the \"\" convention (the main.js:932 precedent shape: <bound> === \"\" ? \"this machine (the Herdr host)\" : bound)");
  assert(poolEmpty[0].includes("No gateway connected."),
    "AC4: negative-style pin — the zero-profile original copy (\"No gateway connected.\") is still present for the zero-at-all case (byte-identical, P1)");
  ok("AC4 (C4): menu :113 filters, poolRow keys the visible set, both render arms count visible, noPools counts visible, poolEmpty scoped variant + untouched zero-profile copy");
}

// [AC5] (binding B4.7/B5) the enumerated allowlist negative pin: over the two
// product mods, every poolProfiles() call site is either in B4.7's allowlist
// (asserted by name + exact line) or its consumer resolves through
// visiblePoolProfiles (asserted by mechanism) — an explicit ledger, not a
// bare scan: the counts must sum to the scanned site total, so any NEW
// un-enumerated consumer fails. Plus the defensive reachability pin (B5).
{
  const pvSrc = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const menu = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/main.js"), "utf8");
  const bodyOf = (src, f) => (src.match(new RegExp("export (async )?function " + f + "\\([^)]*\\) \\{[\\s\\S]*?\\n\\}")) || [""])[0];
  const siteLines = src => src.split("\n").filter(l => l.includes("poolProfiles()") && !l.includes("export function poolProfiles()"));
  const count = (arr, pred) => arr.filter(pred).length;
  // --- providers.js: 8 sites ---
  const pvBody = {};
  for (const f of ["sourceDetect", "poolCards", "launchPool", "provisionState", "poolProvisionArgv", "poolStatus", "panelRows"]) {
    pvBody[f] = bodyOf(pvSrc, f);
    assert(pvBody[f], "AC5: the " + f + " function not found in providers.js");
  }
  const pvSites = siteLines(pvSrc);
  const pvLedger = {
    avail: count(pvSites, l => l.includes("return { ccswitch, magpie: Object.keys(poolProfiles()).length > 0 };")),
    byid: count(pvSites, l => l.trim() === "const profile = poolProfiles()[String(poolId)];"),
    card: count(pvSites, l => l.includes("poolProfiles()[String(card.pool_prefix)]")),
    sel: count(pvSites, l => l.includes("String(poolId ?? Object.keys(poolProfiles())[0]") || l.includes("!pool || !poolProfiles()[pool]")),
  };
  assert.deepEqual(pvLedger, { avail: 1, byid: 4, card: 1, sel: 2 },
    "AC5 enumeration (providers.js): the 8 sites ledger — sourceDetect availability ×1, the four by-id readers ×1 each, launchPool's card-prefix ×1, panelRows' selection ×2");
  assert.equal(pvLedger.avail + pvLedger.byid + pvLedger.card + pvLedger.sel, pvSites.length,
    "AC5 enumeration (providers.js): every one of the " + pvSites.length + " scanned sites is accounted for — an unlisted consumer fails here");
  assert((pvBody.sourceDetect.match(/return \{ ccswitch, magpie: Object\.keys\(poolProfiles\(\)\)\.length > 0 \};/g) || []).length === 1,
    "AC5 allowlist: sourceDetect's availability line is the deliberately-all-profiles one (B7, csr R3-1) — inside sourceDetect, exactly once");
  for (const f of ["poolCards", "provisionState", "poolProvisionArgv", "poolStatus"])
    assert((pvBody[f].match(/const profile = poolProfiles\(\)\[String\(poolId\)\];/g) || []).length === 1,
      "AC5 allowlist: " + f + "'s by-id reader is inside " + f + ", exactly once (B4.7: by-id paths behind B5's defensive assertion)");
  assert((pvBody.launchPool.match(/const profile = poolProfiles\(\)\[String\(card\.pool_prefix\)\];/g) || []).length === 1,
    "AC5 allowlist: launchPool's by-id read is the card-prefixed one (providers.js:2349, `card.pool_prefix`), inside launchPool exactly once");
  assert(pvBody.panelRows.includes("visiblePoolProfiles"),
    "AC5: panelRows' two selection sites (:2624/:2625) are visible-scope — the named-hidden [] arm and the first-visible fall-through resolve through visiblePoolProfiles (B3/B4.1)");
  // --- main.js: 7 sites (fix-round S-2 correction: the render pair collapsed
  // to single visible-count disjuncts — they call visiblePoolProfiles(machine)
  // directly now and are no longer poolProfiles() sites; the pair stays pinned
  // line-level by the emptyLine5/listLine5 assertions below) ---
  const pmSites = siteLines(panel);
  const pmLedger = {
    sig: count(pmSites, l => l.includes("const sig = JSON.stringify([Object.keys(poolProfiles()).sort()")),
    provision: count(pmSites, l => l.includes("const profile = poolProfiles()[poolId] ?? {};")),
    noPools: count(pmSites, l => l.includes("const noPools = this.source === \"magpie\"")),
    resolv: count(pmSites, l => l.includes("const pool = (Object.keys(poolProfiles()).includes(this.pool) ? this.pool : Object.keys(poolProfiles())[0]) ?? null;")),
    chips: count(pmSites, l => l.includes("const pools = Object.keys(poolProfiles());")),
    status: count(pmSites, l => l.includes("poolProfiles()[current]?.endpoint")),
    chipName: count(pmSites, l => l.includes("poolProfiles()[id]?.name")),
  };
  assert.deepEqual(pmLedger, { sig: 1, provision: 1, noPools: 1, resolv: 1, chips: 1, status: 1, chipName: 1 },
    "AC5 enumeration (main.js): the 7 sites ledger — sig ×1, provisionDialog ×1 (allowlist), noPools ×1, membership resolution ×1 (C-1), chips ×1, status endpoint ×1, chip name ×1 (the render pair left the poolProfiles() census at the fix round's S-2 collapse: visiblePoolProfiles() calls, not poolProfiles() sites)");
  assert.equal(Object.values(pmLedger).reduce((a, b) => a + b, 0), pmSites.length,
    "AC5 enumeration (main.js): every one of the " + pmSites.length + " scanned sites is accounted for — an unlisted consumer fails here");
  const refresh5 = panel.match(/^  refresh\(cx\) \{[\s\S]*?\n  \}/m);
  const poolRow5 = panel.match(/^  poolRow\(\) \{[\s\S]*?\n  \}/m);
  assert.ok(refresh5 && poolRow5, "AC5: refresh and poolRow found in the panel source");
  assert(refresh5[0].includes("visiblePoolProfiles"),
    "AC5: refresh's two sites (noPools :324 + the resolution :334) are visible-scope — refresh resolves through visiblePoolProfiles (B4.4/B4.5)");
  assert(poolRow5[0].includes("visiblePoolProfiles"),
    "AC5: poolRow's three sites (chips :846, status endpoint :857, chip name :874) are visible-scope — chips + current resolve through the visible set (B4.3)");
  const emptyLine5 = panel.split("\n").find(l => l.includes(".when(unix && !this.note && this.source === \"magpie\" &&"));
  const listLine5 = panel.split("\n").find(l => l.includes(".when(unix && !this.note && !(this.source === \"magpie\" &&"));
  assert(Boolean(emptyLine5) && emptyLine5.includes("visiblePoolProfiles") && Boolean(listLine5) && listLine5.includes("visiblePoolProfiles"),
    "AC5: the render pair (:1918/:1920) keys the visible count line-level (B4.6)");
  // --- agent-menu: 1 site ---
  const amSites = siteLines(menu);
  assert.equal(amSites.length, 1, "AC5 enumeration (agent-menu): exactly 1 poolProfiles() site expected, found " + amSites.length);
  assert(amSites[0].includes("visiblePoolProfiles"),
    "AC5: the agent-menu's only site (main.js:113, the sectioning) filters through visiblePoolProfiles (the ONE menu-side edit, ODP-8)");
  // --- the defensive reachability pin (B5): pin the guard, not a grep ---
  assert(pvBody.panelRows.includes("return []"),
    "AC5 defensive reachability (B5): panelRows' hidden-[] guard covers launchPool's card-prefix read — launchPool keys its by-id read on `card.pool_prefix` (providers.js:2349: poolProfiles()[String(card.pool_prefix)]), and every card's pool_prefix enters through panelRows' [] arm, so no list-path caller can pass a hidden id");
  assert(pvBody.launchPool.includes("poolProfiles()[String(card.pool_prefix)]"),
    "AC5 defensive reachability (B5): launchPool's by-id read is card-prefixed (`String(card.pool_prefix)`, providers.js:2349) — the read the [] arm guards");
  ok("AC5 (B4.7/B5): the enumerated allowlist over 16 poolProfiles() sites (8 allowlist by name, 8 visible-scope by mechanism; the render pair keys visiblePoolProfiles directly after the fix round's S-2 collapse, pinned line-level above) + the launchPool card-prefix reachability guard");
}

// [AC6] (binding C5) invariants: sourceDetect's availability line verbatim,
// the drift block condition verbatim, the sig line verbatim, and the stale
// :2170-2171 comment fixed to the exact-ADDR boundary.
{
  const pvSrc = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const sd = pvSrc.match(/export async function sourceDetect\([^)]*\) \{[\s\S]*?\n\}/);
  assert.ok(sd, "AC6: sourceDetect found in providers.js");
  assert(sd[0].includes("return { ccswitch, magpie: Object.keys(poolProfiles()).length > 0 };"),
    "AC6: sourceDetect's availability line pinned VERBATIM — magpie availability stays ALL-profiles (B7/P7, csr R3-1)");
  assert(panel.includes("if (!this.isToggle && !this.dialog && this.source === \"magpie\" && !this.autoRefreshing")
    && panel.includes("&& (spaces().find(s => s.active)?.machine ?? \"\") !== this.refreshedMachine) {"),
    "AC6: the drift block condition pinned verbatim (main.js:1853-1854) — visibility recomputes at the existing trigger only, no new refresh trigger (B6)");
  assert(panel.includes("const sig = JSON.stringify([Object.keys(poolProfiles()).sort(), (shared(SOURCE) ?? {})[spaces().find(s => s.active)?.machine ?? \"\"] ?? null]);"),
    "AC6: the source sig line pinned verbatim (main.js:1890) — ALL-profiles so a connect on A still cues B's panel (B4.7)");
  assert(pvSrc.includes("pointing at the probed default address"),
    "AC6: the :2170-2171 comment fix — the boundary states the exact-ADDR comparison (\"a profile pointing at the probed default address suppresses the hint\", psv L028)");
  assert(!pvSrc.includes("in any loopback spelling"),
    "AC6: the stale comment text (\"in any loopback spelling\") is gone — the comment no longer over-claims the suppression set (B4.7's recorded boundary)");
  ok("AC6 (C5): sourceDetect availability verbatim, drift block + sig verbatim, the stale loopback-spelling comment fixed to the exact-ADDR boundary");
}

// [AC8] (re-review I-1) the shadow alias is the C-1 closure's load-bearing
// seam — its declaration is code-pinned as a census, because every prior
// alias-presence check is body-level includes() that adjacent comment prose
// also satisfies: deleting the alias line would silently revert noPools /
// the membership guard / chips to ALL-profiles while those pins stay green.
{
  const pvSrc = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const DECL = "const poolProfiles = () => visiblePoolProfiles(machine);";
  const aliases = [...pvSrc.split("\n"), ...panel.split("\n")].filter(l => l.trim() === DECL);
  assert.equal(aliases.length, 3,
    "AC8: the machine-scoped poolProfiles shadow alias is declared exactly three times by code — panelRows, refresh, poolRow (the C-1 membership closure rides this seam; its silent removal would revert visibility to ALL-profiles)");
  ok("AC8: shadow-alias census — the visible-scoped seam is declared exactly three times by code, not comment prose");
}

// [RF1] (chip-follow fix) the gateway status line follows chip selection:
// poolRow's status row is read scoped to the SELECTED pool — `s` is trusted
// only when s.id === current (a stale row left by the last-successfully-
// refreshed pool must never name the line under a different gateway, nor
// feed its usage note), the line is built from `current` (never s?.id), and
// the chip click notifies before refreshing so selection re-renders
// immediately. RED phase (at authoring time, against the pre-fix source —
// green since the fix landed): `const s = this.poolStatusRow;` (main.js:877
// then) trusted the last-refreshed
// pool's row unconditionally and the chip click (main.js:875) refreshed
// without notifying; the old `"gateway " + (s?.id ?? current)` construction
// (main.js:879 then) was the cross-pool-trusting shape the negative pin
// retires.
{
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const SCOPED = "const s = this.poolStatusRow?.id === current ? this.poolStatusRow : null;";
  const CHIP_CLICK = ".on_click((_e, cx) => { if (!on) { this.pool = id; cx.notify(); this.refresh(cx); } })";
  const FULL_LINE = "const full = \"gateway \" + current + \" · \" + (s?.endpoint ?? poolProfiles()[current]?.endpoint ?? \"\");";
  const USAGE_NOTE = ".when(s?.usageOn, el => el.child(div().text_size(10.5).text_color(t.dim).truncate()";
  assert.ok(panel.split("\n").find(l => l.trim() === SCOPED),
    "RF1: poolRow's status-row read must be scoped to the selected pool — a line trimmed to exactly the s.id === current guard must exist (main.js:881); the unscoped `const s = this.poolStatusRow;` shows the last-refreshed pool's row during an in-flight read of the newly selected gateway, and permanently when that gateway's read fails");
  assert(!panel.includes('"gateway " + (s?.id ?? current)'),
    "RF1: negative pin — the old cross-pool-trusting status line (\"gateway \" + (s?.id ?? current) ...) must be gone from main.js: the line is built from `current`, never from the stale row's id");
  assert.ok(panel.split("\n").find(l => l.trim() === CHIP_CLICK),
    "RF1: the pool chip click must notify before refreshing — cx.notify() between the pool pick and this.refresh(cx) (main.js:875); without it selection does not re-render until the refresh lands, so the highlighted chip and the status line disagree in the meantime");

  // [RF1] post-review hardening (outer findings 1-2) — GREEN pins on the
  // already-landed fix, not a new RED cycle: the two consumers of the
  // scoped `s` are pinned separately so that re-pointing either one at the
  // unscoped this.poolStatusRow fails its own ok line, and the
  // `current`-built line gains a positive half alongside the negative pin.
  {
    assert.ok(panel.split("\n").find(l => l.trim() === USAGE_NOTE),
      "RF1: the usage note must consume the SCOPED s — a line trimmed to exactly the .when(s?.usageOn, ...) opener must exist (main.js:903); re-pointing the note at the unscoped this.poolStatusRow?.usageOn would resurrect the stale-note bug, rendering a previous pool's usage flag under the newly selected gateway");
    ok("RF1 hardening (finding 1): the usage-note consumer is pinned to the scoped s (main.js:903) — the note is the second protected consumer of the s.id === current guard");
    assert.ok(panel.split("\n").find(l => l.trim() === FULL_LINE),
      "RF1: the status line must be built verbatim from `current` — a line trimmed to exactly the const full = \"gateway \" + current + ... construction must exist (main.js:883); defense-in-depth alongside the negative pin above");
    ok("RF1 hardening (finding 2): the `current`-built status line is pinned positively (main.js:883) — the exact construction must exist, not merely the absence of the old literal");
  }
  ok("RF1: gateway status line follows chip selection (chip-follow fix) — the status-row read is scoped by s.id === current (protecting both consumers, the line and the usage note), the line spells `current` (never s?.id), and the chip click notifies before refreshing");
}

// [LB1] (loopback credential truth — D-B′): the Connect dialog's credential
// rules drop to the binding feature's own least-privilege class — an admin
// key stays required on EVERY endpoint (the gateway's admin API is never
// keyless, not even from this machine), but on a loopback endpoint it is
// minted at level local, because magpie trusts loopback peers with any
// token (magpie admin.go:55-75 + research doc
// docs/magpie-loopback-keys.research.md F1/F4). The launch key therefore
// retires on loopback — the stored "magpie" is the gateway's published
// placeholder, not a minted credential — while other machines still need
// the admin “any” key and a regular enabled launch key, unchanged. RED
// phase (at authoring time, against the pre-D-B′ source): validPoolProfile
// required both keys unconditionally (providers.js:2867-2868), the save
// literal stored launchKey verbatim (main.js:1769), the field hints and
// poolError's not-admin sentence spoke “any”-only copy (main.js:1800-1801,
// providers.js:2064) — every positive pin below is absent and every
// negative pin's old shape is present. Twin note: the SAME edits land
// byte-identically in agent-menu's providers.js — the rig's FIRST pin (the
// self-sync byte-identity check at the top of this file) enforces that
// identity, so the positive pins read provider-menu's canonical file while
// the negative pins sweep BOTH twins (defense-in-depth against any future
// restructuring of the sync block). The readCards not-admin pin above rode
// this round as its one honest co-change (re-pointed to the shared head +
// tail of the rewritten sentence); the new copy's exact bytes are pinned
// here.
{
  const pvSrc = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/providers.js"), "utf8");
  const twinSrc = fs.readFileSync(path.join(ROOT, "..", "..", "agent-menu/mods/agent-menu/providers.js"), "utf8");
  const panel = fs.readFileSync(path.join(ROOT, "..", "..", "provider-menu/mods/provider-menu/main.js"), "utf8");
  const pvLines = pvSrc.split("\n");
  // [LB1-KN] co-change (outer round): the CLI recipe placeholder <id> renamed <key-name> — it names the key minted earlier, not the connect dialog's gateway id; strings below are the new copy (RED until the copy lands).
  const LOCAL_ADMIN = "if (isLocalGateway(p) && !String(p.adminKey ?? \"\").trim()) return \"the admin key is required even from this machine — an admin gateway key made once via CLI (magpie gateway-key admin <key-name> local — the name you gave the key when minting it)\";";
  const REMOTE_ADMIN = "if (!isLocalGateway(p) && !String(p.adminKey ?? \"\").trim()) return \"the admin key is required — an admin “any” gateway key, made once on the server (magpie gateway-key admin <key-name> any)\";";
  const REMOTE_LAUNCH = "if (!isLocalGateway(p) && !String(p.launchKey ?? \"\").trim()) return \"the launch key is required — a regular enabled gateway key (never reuse the admin key for launches)\";";
  const SAVE_LINE = "all[profile.id] = { name: profile.name || profile.id, endpoint: profile.endpoint, adminKey: profile.adminKey, launchKey: profile.launchKey || (isLocalGateway(profile) ? \"magpie\" : \"\"), bound: \"\" };";
  const HINT_ADMIN = ".child(field(\"adminKey\", \"admin key\", \"an admin gateway key — loopback endpoints pass with level local (magpie gateway-key admin <key-name> local), other machines need any — <key-name> is the name you gave the key when minting it; reads the gateway only\"))";
  const HINT_LAUNCH = ".child(field(\"launchKey\", \"launch key\", \"a regular enabled gateway key — launches use this, never the admin key; on a loopback endpoint (this machine) no launch key is needed — leave empty and “magpie”, the gateway's own placeholder, is stored\")))";
  const POOLERROR_NOT_ADMIN = "return \"reading the gateway needs an admin key (magpie gateway-key admin <key-name> local — or any, for other machines) — a plain sharing key gets this refusal\";";
  const OLD_UNGUARDED_ADMIN = "if (!String(p.adminKey ?? \"\").trim()) return \"the admin key is required — an admin “any” gateway key, made once on the server (magpie gateway-key admin <id> any)\";";
  const OLD_UNGUARDED_LAUNCH = "if (!String(p.launchKey ?? \"\").trim()) return \"the launch key is required — a regular enabled gateway key (never reuse the admin key for launches)\";";
  const OLD_SAVE_LINE = "all[profile.id] = { name: profile.name || profile.id, endpoint: profile.endpoint, adminKey: profile.adminKey, launchKey: profile.launchKey, bound: \"\" };";
  const OLD_HINT_ADMIN = ".child(field(\"adminKey\", \"admin key\", \"admin “any” gateway key, made once on the server — reads the gateway only\"))";
  const OLD_POOLERROR_NOT_ADMIN = "return \"reading the gateway needs an admin “any” key (magpie gateway-key admin <id> any, made once) — a plain sharing key gets this refusal\";";
  assert.ok(pvLines.find(l => l.trim() === LOCAL_ADMIN),
    "LB1 P2: the loopback admin refusal must exist as its own guarded line — a line trimmed to exactly the isLocalGateway(p) && adminKey guard (providers.js:2867 then); loopback is NOT a keyless pass — the admin API is never keyless (magpie admin.go:55-75) — but this machine's key is minted at level local via CLI (magpie gateway-key admin <key-name> local), so the “any”-only refusal no longer speaks for it");
  ok("LB1 P2 (a): the loopback admin refusal is its own isLocalGateway-guarded line (level-local CLI copy, providers.js:2867)");
  assert.ok(pvLines.find(l => l.trim() === REMOTE_ADMIN),
    "LB1 P2: the OTHER-machines admin refusal must keep its own guarded line — a line trimmed to exactly the !isLocalGateway(p) && adminKey guard (providers.js:2867 then); a remote machine has no loopback trust, so the admin “any” requirement and its made-once-on-the-server copy survive verbatim there");
  ok("LB1 P2 (b): the other-machines admin refusal keeps the !isLocalGateway-guarded line (“any” copy verbatim, providers.js:2867)");
  assert.ok(pvLines.find(l => l.trim() === REMOTE_LAUNCH),
    "LB1 P2: the launch-key refusal must be loopback-guarded — a line trimmed to exactly the !isLocalGateway(p) && launchKey guard (providers.js:2868 then); on a loopback endpoint the gateway serves any token from a loopback peer (magpie admin.go:55-75), so requiring a launch key there would demand a credential the gateway does not need");
  ok("LB1 P2 (c): the launch-key refusal is loopback-guarded — optional on this machine's own endpoint, required elsewhere (providers.js:2868)");
  assert.ok(panel.split("\n").find(l => l.trim() === SAVE_LINE),
    "LB1 P3: the save literal must stamp the placeholder for a loopback profile's empty launch key — a line trimmed to exactly the launchKey || (isLocalGateway(profile) ? \"magpie\" : \"\") construction (main.js:1769); the stored \"magpie\" is the gateway's own published placeholder (never a minted credential), and the empty string keeps remote profiles' stored shape honest");
  ok("LB1 P3: the save literal stamps launchKey || \"magpie\" on loopback, \"\" elsewhere (main.js:1769) — the placeholder, not a credential");
  assert.ok(panel.split("\n").find(l => l.trim() === HINT_ADMIN),
    "LB1 P4: the admin-key field hint must state the two-level truth — a line trimmed to exactly the new adminKey hint (main.js:1800): loopback endpoints pass with level local (magpie gateway-key admin <key-name> local), other machines need any; the old “any”-only copy over-asked this machine's operator");
  ok("LB1 P4 (a): the admin-key hint speaks level-local-for-loopback / any-elsewhere (main.js:1800)");
  assert.ok(panel.split("\n").find(l => l.trim() === HINT_LAUNCH),
    "LB1 P4: the launch-key field hint must state the loopback exemption and the stored placeholder — a line trimmed to exactly the new launchKey hint (main.js:1801): no launch key is needed on this machine's own endpoint, and an empty field saves as \"magpie\", the gateway's published placeholder");
  ok("LB1 P4 (b): the launch-key hint states the loopback exemption and the \"magpie\" placeholder (main.js:1801)");
  assert.ok(pvLines.find(l => l.trim() === POOLERROR_NOT_ADMIN),
    "LB1 P5: poolError's not-admin sentence must name the level-local mint and the any-for-other-machines fallback — a line trimmed to exactly the new return (providers.js:2064); the old “any”-only sentence sent a loopback operator to a server-side any-key mint they do not need");
  ok("LB1 P5: poolError's not-admin sentence names gateway-key admin <key-name> local — or any, for other machines (providers.js:2064)");
  assert(pvSrc.includes("admin level local, any other endpoint needs “any”"),
    "LB1 P1: validPoolProfile's doc comment must state the truth table — the comment must contain \"admin level local, any other endpoint needs “any”\" (providers.js:2852-2856 then said both keys unconditional); the comment is the reader's map to the guarded-refusal shape the P2 pins above enforce");
  ok("LB1 P1: validPoolProfile's doc comment states admin level local, any other endpoint needs “any” (providers.js:2852-2856)");
  assert(pvSrc.includes("published placeholder"),
    "LB1 P6: the /// POOLS shape doc must disclose the placeholder — the block (providers.js:73-78 then) must contain \"published placeholder\", so a reader of the stored shape knows a \"magpie\" launchKey is the gateway's published marker, not a minted secret");
  ok("LB1 P6: the /// POOLS doc discloses the published placeholder (providers.js:73-78)");
  assert(!pvSrc.includes(OLD_UNGUARDED_ADMIN) && !twinSrc.includes(OLD_UNGUARDED_ADMIN),
    "LB1 negative: the old unguarded admin refusal — the unconditional !String(p.adminKey ?? \"\").trim() line (providers.js:2867 then) — must be gone from BOTH providers.js twins; its survival anywhere would keep demanding an any-key mint from this machine's own operator");
  ok("LB1 negative (admin): the old unguarded admin refusal line is gone from both providers.js twins");
  assert(!pvSrc.includes(OLD_UNGUARDED_LAUNCH) && !twinSrc.includes(OLD_UNGUARDED_LAUNCH),
    "LB1 negative: the old unguarded launch refusal — the unconditional !String(p.launchKey ?? \"\").trim() line (providers.js:2868 then) — must be gone from BOTH providers.js twins; its survival would re-require a launch key the loopback gateway does not need");
  ok("LB1 negative (launch): the old unguarded launch refusal line is gone from both providers.js twins");
  assert(!panel.includes(OLD_SAVE_LINE),
    "LB1 negative: the old save literal — launchKey: profile.launchKey with no placeholder fallback (main.js:1769) — must be gone from main.js; a stored empty-string launch key on a loopback profile would then read as an unfilled form forever");
  ok("LB1 negative (save): the old verbatim-launchKey save literal is gone from main.js");
  assert(!pvSrc.includes(OLD_POOLERROR_NOT_ADMIN) && !twinSrc.includes(OLD_POOLERROR_NOT_ADMIN),
    "LB1 negative: the old not-admin sentence — the “any”-only poolError line (providers.js:2064) — must be gone from BOTH providers.js twins; the panel hint row shows poolError verbatim, so the stale sentence would keep misdirecting loopback operators");
  ok("LB1 negative (poolError): the old “any”-only not-admin sentence is gone from both providers.js twins");
  assert(!panel.includes(OLD_HINT_ADMIN),
    "LB1 negative: the old admin-key field hint — the “any”-only, made-once-on-the-server copy (main.js:1800) — must be gone from main.js; the dialog is the operator's first instruction surface and must not teach the over-asked shape");
  ok("LB1 negative (hint): the old “any”-only admin-key hint is gone from main.js");
  // [LB1 behavioral] — outer-review Finding 2: the pins above are all
  // source-literal pins; the composition "pure validator × loopback form" is
  // never executed, so a text-preserving regression (reverting the D-B′
  // guards while keeping every literal above byte-identical) would pass all
  // 14 literal pins. These three execute validPoolProfile against the loopback
  // form, importing the LIVE canonical source the way the T7 block above does
  // (the self-sync block at the top copies provider-menu's providers.js here
  // before any dynamic import). Honest green: the working tree already
  // carries the converged D-B′ implementation (rig 178/0 before this
  // sub-block), so these are GREEN-on-arrival post-review hardening pins,
  // not a new RED cycle. No try/catch: validPoolProfile is pure and never
  // throws for object input — every field read is String(x ?? ""), and
  // isLocalGateway guards its own URL parse (providers.js:2861-2884,
  // 1857-1871; read and confirmed before wiring).
  const prov = await import("./providers.js");
  const loopForm = { id: "loop", name: "", endpoint: "http://127.0.0.1:3425", adminKey: "k", launchKey: "" };
  assert.equal(prov.validPoolProfile(loopForm), null,
    "a loopback form with an empty launch key must validate — validPoolProfile's launch-key refusal is guarded by !isLocalGateway, so the pure validator × loopback form composition passes (the D-B′ relaxation); a reversion to the unconditional launch check would return the refusal string here");
  ok("LB1 behavioral (relaxation): the loopback form with an empty launch key validates — the !isLocalGateway-guarded launch refusal steps aside (providers.js:2882)");
  assert.match(String(prov.validPoolProfile({ ...loopForm, adminKey: "" })), /even from this machine/,
    "the same loopback form with an empty admin key must still refuse — the admin key stays required on loopback (the admin API is never keyless), refused with the local-level sentence (admin level local); the !isLocalGateway-guarded admin line is the loopback side of the pair, not an exemption");
  ok("LB1 behavioral (admin level local): the admin key stays required on loopback — refused with the level-local sentence (providers.js:2876)");
  assert.match(String(prov.validPoolProfile({ ...loopForm, endpoint: "http://nas:3425" })), /the launch key is required/,
    "the same form off loopback must still refuse without a launch key — the !isLocalGateway guard's negative side: the non-loopback launch-key requirement survives D-B′ unchanged, so the relaxation never leaks past this machine");
  ok("LB1 behavioral (negative side): the same form off loopback still refuses without a launch key — the non-loopback requirement survives (providers.js:2882)");
  ok("LB1: loopback credential truth (D-B′) — the admin key is required everywhere but minted at level local on loopback (magpie trusts loopback peers with any token, admin.go:55-75), the launch key retires there and the save stamps the gateway's published placeholder \"magpie\", other machines keep “any” + a regular launch key, and both doc comments state the truths; the readCards not-admin pin above rode this round as its one honest co-change");
}

// --- HARNESS capability registry + meta-tests [HARNESS-REG] (architecture
// assessment docs/architecture-pattern-assessment.md): every per-harness
// capability lives on the strategy object; HARNESS_AGENTS is derived; the
// remaining dispatch comparison literals are registered keys and the residual
// branch ledger is truthful.
{
  const prov = await import("./providers.js");
  const keys = Object.keys(prov.HARNESS);
  assert.deepEqual(keys, ["claude", "codex", "grok", "pi"], "HARNESS keys stay claude/codex/grok/pi in order");
  const expected = {
    claude: { title: "Claude", agents: ["claude"], mcpColumn: "enabled_claude", auditShape: "claude" },
    codex: { title: "Codex", agents: ["codex"], mcpColumn: "enabled_codex", auditShape: "codex" },
    grok: { title: "Grok", agents: ["grok", "cursor"], mcpColumn: null, auditShape: "codex" },
    pi: { title: "Pi", agents: ["pi"], mcpColumn: "enabled_pi", auditShape: "codex" },
  };
  const expectedNotes = {
    claude: {
      "not-on-device": "binds a Claude account that is not on this machine — add the account in cc-switch's auth center, or launch the card from a machine that has it.",
    },
    codex: {
      "not-current": "binds an account that is not the current one — Codex refreshes its token in cc-switch's own home, and a second copy would rotation-desync it. Switch to it in cc-switch first.",
      router: "needs cc-switch's local router — switch there, not here.",
      "no-key": "has no API key — add one in cc-switch first.",
      "no-table": "has no route table (base_url) — fix the card in cc-switch first.",
      "follows-login": "has no route of its own — switch to it in cc-switch first.",
      builtin: "selects a built-in provider — switch to it in cc-switch first.",
    },
    grok: {
      "not-current": "binds an account that is not the current one — Grok refreshes its token in cc-switch's own home, and a second copy would rotation-desync it. Switch to it in cc-switch first.",
      "no-key": "has no API key — add one as the grok row's api_key in cc-switch first.",
    },
    pi: {
      "not-current": "binds an account that is not the current one — Pi refreshes its token in cc-switch's own home, and a second copy would rotation-desync it. Switch to it in cc-switch first.",
      "no-key": "has no API key — add one to the Pi provider in cc-switch first.",
      "no-table": "has no base URL — add one to the Pi provider in cc-switch first.",
      "no-model": "has no model list — add models to the Pi provider in cc-switch first.",
      "no-api": "names no wire protocol (api) — add one to the Pi provider in cc-switch first.",
    },
  };
  const expectedLabels = { claude: "claude session", codex: "codex rollout", grok: "grok session", pi: "pi session" };
  for (const app of keys) {
    const h = prov.HARNESS[app];
    assert.equal(typeof h.title, "string", app + ".title is a string");
    assert(h.title.length > 0, app + ".title is non-empty");
    assert(Array.isArray(h.appTypes) && h.appTypes.length > 0 && h.appTypes.every(t => typeof t === "string" && t), app + ".appTypes is a non-empty string array");
    assert.equal(typeof h.mergeCommon, "function", app + ".mergeCommon is a function");
    assert.equal(typeof h.classify, "function", app + ".classify is a function");
    assert.equal(typeof h.launch, "function", app + ".launch is a function");
    assert(Array.isArray(h.agents) && h.agents.length > 0 && h.agents.every(a => typeof a === "string" && a), app + ".agents is a non-empty string array");
    assert(h.mcpColumn === null || (typeof h.mcpColumn === "string" && /^enabled_[a-z0-9_]+$/.test(h.mcpColumn)), app + ".mcpColumn is a column name or explicit null");
    assert(h.auditShape === "codex" || h.auditShape === "claude", app + ".auditShape is 'codex' or 'claude'");
    assert(h.notes && typeof h.notes === "object" && !Array.isArray(h.notes) && Object.entries(h.notes).every(([k, v]) => typeof k === "string" && typeof v === "string"), app + ".notes is Record<string,string>");
    assert.equal(typeof h.crossSourceClass, "function", app + ".crossSourceClass is a function");
    assert.equal(typeof h.officialLoginFact, "function", app + ".officialLoginFact is a function");
    assert(h.migrate && typeof h.migrate === "object" && !Array.isArray(h.migrate), app + ".migrate is an object");
    assert.equal(typeof h.migrate.label, "string", app + ".migrate.label is a string");
    assert(h.migrate.label.length > 0, app + ".migrate.label is non-empty");
    assert.equal(h.migrate.label, expectedLabels[app], app + ".migrate.label matches the contract");
    for (const fn of ["find", "place", "resumeArgs"])
      assert.equal(typeof h.migrate[fn], "function", app + ".migrate." + fn + " is a function");
    assert.equal(typeof h.officialSessionRoot, "function", app + ".officialSessionRoot is a function");
    for (const hook of ["poolLaunch", "applyOfficial"]) {
      if (hook in h) assert.equal(typeof h[hook], "function", app + "." + hook + " optional hook is a function when present");
    }
    assert.equal(h.title, expected[app].title, app + ".title matches the contract");
    assert.deepEqual({ agents: h.agents, mcpColumn: h.mcpColumn, auditShape: h.auditShape },
      { agents: expected[app].agents, mcpColumn: expected[app].mcpColumn, auditShape: expected[app].auditShape }, app + " capability values match the contract");
    assert.deepEqual(h.notes, expectedNotes[app], app + ".notes preserves every migrated reason→sentence verbatim");
    for (const [reason, sentence] of Object.entries(expectedNotes[app]))
      assert.equal(prov.cardNote({ name: "X", reason }, app), "X " + sentence, app + " cardNote renders " + reason + " verbatim");
  }
  // Exact resume argv shapes for all four harnesses (prompt defaults to
  // "continue"; each returns an argv fragment appended via launchArgv extra).
  assert.deepEqual(prov.HARNESS.claude.migrate.resumeArgs("U", ""), ["--resume", "U", "continue"], "claude resume argv shape");
  assert.deepEqual(prov.HARNESS.codex.migrate.resumeArgs("U", "hi there"), ["resume", "U", "hi there"], "codex resume argv shape");
  assert.deepEqual(prov.HARNESS.grok.migrate.resumeArgs("G", ""), ["--resume", "G", "continue"], "grok resume argv shape");
  assert.deepEqual(prov.HARNESS.pi.migrate.resumeArgs("/tmp/s.jsonl", "hi"), ["--session", "/tmp/s.jsonl", "hi"], "pi resume argv shape");
  // HARNESS_AGENTS is a derived view of HARNESS[app].agents (single source).
  assert.deepEqual(prov.HARNESS_AGENTS, Object.fromEntries(keys.map(app => [app, prov.HARNESS[app].agents])), "HARNESS_AGENTS derives from HARNESS[app].agents");
  // OSC 7501 app mapping and the pure copy-start decision helper: every value
  // is a registered HARNESS key with a migrate strategy; unknown/prototype
  // app names refuse honestly without touching HARNESS prototype members.
  assert.deepEqual(prov.APP_OF, { "claude-code": "claude", codex: "codex", "grok-build": "grok", grok: "grok", pi: "pi" }, "APP_OF is the exact OSC 7501 app → harness map");
  for (const [raw, app] of Object.entries(prov.APP_OF)) {
    assert(keys.includes(app), "APP_OF[" + raw + "] belongs to HARNESS keys");
    assert(prov.HARNESS[app].migrate && typeof prov.HARNESS[app].migrate.find === "function", "APP_OF[" + raw + "] resolves a harness with a complete migrate strategy");
  }
  assert.deepEqual(prov.copyStartDecision("claude-code"), { app: "claude", note: "" }, "copyStartDecision maps claude-code");
  assert.deepEqual(prov.copyStartDecision("codex"), { app: "codex", note: "" }, "copyStartDecision maps codex");
  assert.deepEqual(prov.copyStartDecision("grok-build"), { app: "grok", note: "" }, "copyStartDecision maps grok-build");
  assert.deepEqual(prov.copyStartDecision("grok"), { app: "grok", note: "" }, "copyStartDecision maps grok");
  assert.deepEqual(prov.copyStartDecision("pi"), { app: "pi", note: "" }, "copyStartDecision maps pi");
  assert.deepEqual(prov.copyStartDecision(undefined), { app: null, note: "Copy: the focused terminal is not an agent session." }, "copyStartDecision refuses a non-agent terminal");
  assert.deepEqual(prov.copyStartDecision("  "), { app: null, note: "Copy: the focused terminal is not an agent session." }, "copyStartDecision treats a blank app report as non-agent");
  const unsupported = prov.copyStartDecision("opencode");
  assert.equal(unsupported.app, null, "copyStartDecision refuses an unsupported agent");
  assert.equal(unsupported.note, "Copy: opencode sessions are not supported yet — Claude Code, Codex, Grok, and Pi can be copied.", "copyStartDecision names the unsupported agent honestly");
  const proto = prov.copyStartDecision("toString");
  assert.equal(proto.app, null, "copyStartDecision treats a prototype key as unsupported, not a harness");
  assert(proto.note.includes("toString") && proto.note.includes("not supported yet"), "copyStartDecision names prototype-key unknown apps too");
  // cardNote renders every strategy note verbatim above; unknown apps/reasons
  // keep the shared fallback sentence.
  assert(prov.cardNote({ name: "X", reason: "mystery" }, "mystery-app").includes("not an env-form API card"), "unknown app/reason keeps the shared fallback sentence");

  // Meta-test (b): dispatch comparison literals in the four source files must
  // all be registered HARNESS keys; the exemption ledger is a branch ledger
  // (not a scan skip) and its entries are present and registered.
  const ROOT2 = path.join(ROOT, "..", "..");
  const scanFiles = [
    "provider-menu/mods/provider-menu/providers.js",
    "provider-menu/mods/provider-menu/main.js",
    "agent-menu/mods/agent-menu/main.js",
    "provider-menu/mods/provider-menu/migrate.js",
  ];
  // Strip JS comments so documentation comments cannot satisfy or trip the
  // dispatch-literal scan; strings are preserved because the literal values
  // being checked live inside strings. Comment characters become spaces
  // (newlines kept) so the stripped source has the same length; an unterminated
  // quote (e.g. a regex literal with an odd quote count) throws instead of
  // silently swallowing later dispatch literals.
  const stripJsComments = src => {
    let out = "", i = 0, q = null;
    const s = String(src);
    while (i < s.length) {
      const c = s[i], n = s[i + 1];
      if (q) {
        out += c;
        if (c === "\\") { out += n ?? ""; i += 2; continue; }
        if (c === q) q = null;
        i++; continue;
      }
      if (c === "/" && n === "/") { while (i < s.length && s[i] !== "\n") { out += " "; i++; } continue; }
      if (c === "/" && n === "*") {
        out += "  "; i += 2;
        while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) { out += s[i] === "\n" ? "\n" : " "; i++; }
        if (i < s.length) { out += "  "; i += 2; }
        continue;
      }
      if (c === '"' || c === "'" || c === "`") { q = c; out += c; i++; continue; }
      out += c; i++;
    }
    if (q) throw new Error("stripJsComments: unterminated string/regex literal — quote-state desync at EOF");
    assert.equal(out.length, s.length, "stripJsComments preserves source length (desync tripwire)");
    return out;
  };
  const scanDispatchLiterals = src => [...stripJsComments(src).matchAll(/\b(?:app|bApp)\s*(?:===|!==)\s*["']([^"']+)["']/g)].map(m => m[1]);
  assert.throws(() => {
    const lits = scanDispatchLiterals('if (app === "unregistered-agent") {}');
    for (const l of lits) assert(keys.includes(l), "unregistered-agent is not a HARNESS key");
  }, /unregistered-agent/, "the scanner fails on an unregistered dispatch literal (negative self-test)");
  assert.throws(() => stripJsComments(`const re = /["']/;`), /unterminated string\/regex/,
    "the scanner quote-state tripwire fires on an odd-quote regex literal instead of swallowing later code");
  const found = {};
  for (const rel of scanFiles) {
    const src = fs.readFileSync(path.join(ROOT2, rel), "utf8");
    const lits = scanDispatchLiterals(src);
    found[rel] = lits;
    for (const lit of lits) assert(keys.includes(lit), rel + ": dispatch comparison literal " + JSON.stringify(lit) + " must belong to HARNESS keys");
  }
  // providers.js keeps only the applyOfficial default's two claude
  // comparisons (exact multiset: a new per-app branch anywhere in the
  // registry file must update this pin); every per-harness branch otherwise
  // lives on its HARNESS strategy object.
  const pvLits = found["provider-menu/mods/provider-menu/providers.js"];
  assert.deepEqual([...pvLits].sort(), ["claude", "claude"],
    "providers.js dispatch comparisons are exactly the applyOfficial default's two claude comparisons");
  const EXEMPT_BRANCH_LEDGER = {
    "provider-menu/mods/provider-menu/main.js": { snippets: ['bApp === "pi"'], literals: ["pi"] },
    "agent-menu/mods/agent-menu/main.js": { snippets: ['bApp === "pi"'], literals: ["pi"] },
    "provider-menu/mods/provider-menu/migrate.js": { snippets: [], literals: [] },
  };
  for (const [rel, e] of Object.entries(EXEMPT_BRANCH_LEDGER)) {
    const src = fs.readFileSync(path.join(ROOT2, rel), "utf8");
    for (const snip of e.snippets) {
      assert(src.includes(snip), "exemption ledger entry still present in " + rel + ": " + snip);
      for (const lit of scanDispatchLiterals(snip)) assert(keys.includes(lit), "exemption ledger literal " + lit + " is a registered HARNESS key");
    }
    assert.deepEqual([...found[rel]].sort(), [...e.literals].sort(),
      rel + " scanned dispatch literals match the exemption ledger exactly (a new per-app branch must update the ledger)");
  }
  assert(scanDispatchLiterals('// app === "unregistered-in-comment"\n').length === 0,
    "the scanner ignores commented dispatch examples (no false positive from documentation)");
  const panelSrc = fs.readFileSync(path.join(ROOT2, "provider-menu/mods/provider-menu/main.js"), "utf8");
  assert(panelSrc.includes("copyStartDecision(focus?.app)"), "main.js maps the focused app through the exported copyStartDecision helper");
  assert(panelSrc.includes("HARNESS[app].migrate.find") && panelSrc.includes("HARNESS[m.app].migrate"),
    "main.js dispatches session find/place/resume through HARNESS[app].migrate");
  assert(panelSrc.includes('"Copy: no " + HARNESS[app].migrate.label'), "main.js builds the no-session sentence from the strategy label");
  assert(!panelSrc.includes("not a Claude Code or Codex session"), "the old generic Claude/Codex-only refusal sentence is gone");
  // Grok/Pi officialSessionRoot: live-home resolves the leg home, keyed null.
  {
    const settingsFile = B + "/.cc-switch/settings.json";
    fs.mkdirSync(B + "/.cc-switch", { recursive: true });
    const old = fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile, "utf8") : null;
    fs.writeFileSync(settingsFile, JSON.stringify({ grok_config_dir: "~/grok-live", pi_config_dir: "/rig/pi-live" }));
    assert.equal(await prov.officialSessionRoot({ official: "live-home" }, "grok", "B"), B + "/grok-live",
      "grok officialSessionRoot uses the cc-switch override expansion");
    assert.equal(await prov.officialSessionRoot({ official: "live-home" }, "pi", "B"), "/rig/pi-live",
      "pi officialSessionRoot uses piLiveHome's cc-switch override");
    assert.equal(await prov.officialSessionRoot({ settings: { api_key: "k" } }, "grok", "B"), null,
      "grok keyed card officialSessionRoot is null (keyed default store)");
    assert.equal(await prov.officialSessionRoot({ settings: {} }, "pi", "B"), null,
      "pi keyed card officialSessionRoot is null (keyed default store)");
    fs.writeFileSync(settingsFile, JSON.stringify({ pi_config_dir: "rel-pi" }));
    assert.equal(await prov.officialSessionRoot({ official: "live-home" }, "pi", "B"), B + "/rel-pi",
      "pi officialSessionRoot absolutizes a relative pi_config_dir override against the machine home (launch/pin agree)");
    if (old === null) fs.rmSync(settingsFile, { force: true }); else fs.writeFileSync(settingsFile, old);
  }
  // The thin module wrappers stay: crossSourceClass dispatches per strategy
  // after the app-independent pool/official early returns; unknown app falls
  // back to claudeHarness for readProviders/launchArgv/launchPool (behavior kept).
  assert.equal(prov.crossSourceClass({ kind: "pool-provider" }, "anything"), "pool", "crossSourceClass keeps the pool early return");
  assert.equal(prov.crossSourceClass({ official: "live-home" }, "anything"), "official", "crossSourceClass keeps the official early return");
  // Prototype-key unknown app ids behave like ordinary unknowns (own-property lookups).
  for (const odd of ["toString", "constructor", "__proto__", "valueOf"]) {
    assert.equal(prov.crossSourceClass({}, odd), "vendor", "crossSourceClass(" + odd + ") falls back to claude's rule");
    assert.equal(prov.crossSourceClass({ settings: { env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:3425/v1" } } }, odd), "manager", "crossSourceClass(" + odd + ") claude fallback still detects loopback");
    assert.equal(await prov.officialLoginFact({ official: "plain" }, odd, "A"), null, "officialLoginFact(" + odd + ") returns null");
    assert.equal(await prov.officialSessionRoot({ official: "live-home" }, odd, "A"), null, "officialSessionRoot(" + odd + ") returns null");
    assert(prov.cardNote({ name: "X", reason: "no-key" }, odd).includes("not an env-form API card"), "cardNote(" + odd + ") keeps the shared fallback");
  }
  const protoCards = await prov.readProviders("A", "toString");
  assert.deepEqual(protoCards, await prov.readProviders("A", "rig-unknown-app"),
    "readProviders(prototype key) behaves like an ordinary unknown app id (pre-registry HARNESS['toString'] queried app_type 'toString' -> empty)");
  assert(protoCards.some(c => c.name === "Rig A"),
    "readProviders(prototype key) still reads the claude app_type rows via the harness fallback");
  const protoArgv = await prov.launchArgv({ name: "X", settings: { env: { ANTHROPIC_AUTH_TOKEN: "sk-x" } } }, [], "A", "toString", "A", {});
  assert(Array.isArray(protoArgv) && protoArgv.join(" ").includes("claude --settings"),
    "launchArgv(prototype key) gets the claude fallback argv (pre-registry HARNESS['toString'] threw 'harness.launch is not a function')");
  assert.deepEqual(await prov.readMcps("A", "toString"), await prov.readMcps("A", "claude"), "readMcps(prototype key) keeps the claude-column fallback");
  // Invalid auditShape fails loudly rather than silently borrowing claude's shape.
  prov.HARNESS.__rig_bad_audit__ = { ...prov.HARNESS.claude, auditShape: "bogus" };
  await assert.rejects(() => prov.launchAudit({ settings: {} }, "B", "A", "__rig_bad_audit__"), /invalid auditShape/, "launchAudit rejects an unknown auditShape loudly");
  delete prov.HARNESS.__rig_bad_audit__;
  ok("HARNESS-REG: strategy capability fields complete + typed with exact notes/titles, HARNESS_AGENTS derived, dispatch-literal scan (comment-stripped) + exact exemption ledger, prototype-key fallback, invalid auditShape rejection");
}

// --- Grok / Pi session copy (DESIGN.md ADR 31) -----------------------------
// Every per-harness find/place/resume lives on HARNESS[app].migrate; keyed
// Grok/Pi sessions use the mod-owned stable store while official legs keep
// their live homes. Fixtures are fake homes A/B with real shell execution.
{
  const settingsFor = (home, extra) => {
    fs.mkdirSync(home + "/.cc-switch", { recursive: true });
    fs.writeFileSync(home + "/.cc-switch/settings.json", JSON.stringify(extra));
  };
  settingsFor(A, { grok_config_dir: A + "/grok-live", pi_config_dir: A + "/pi-live", codex_config_dir: A + "/codex-live" });
  settingsFor(B, { grok_config_dir: B + "/grok-live", pi_config_dir: B + "/pi-live", codex_config_dir: B + "/codex-live" });

  // --- Grok: agent-host sessions/<id>/ with meta.json + binary sqlite ---
  const GWS = ROOT + "/grok-ws", GDST = ROOT + "/grok-dst", GDST2 = ROOT + "/grok-dst2";
  const gLive = A + "/grok-live/agent-host/sessions";
  const gStable = A + "/.herdr-provider-menu/grok/agent-host/sessions";
  const mkGrok = (base, id, ws, updated) => {
    const d = base + "/" + id;
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(d + "/meta.json", JSON.stringify({ schemaVersion: 1, sessionId: id, workspacePaths: [ws], updatedAtMs: updated, title: id }));
    fs.writeFileSync(d + "/session.sqlite", Buffer.from([0, 1, 2, 3, 255, 254, 10, 13, 0]));
    fs.writeFileSync(d + "/session.sqlite-wal", Buffer.from([9, 8, 7, 0, 255, 1]));
    fs.writeFileSync(d + "/session.sqlite-shm", Buffer.from([4, 5, 6, 0, 254, 2]));
    fs.writeFileSync(d + "/usage.json", JSON.stringify({ id }));
    return d;
  };
  mkGrok(gLive, "g-old", GWS, 100);
  mkGrok(gLive, "g-live", GWS, 200);
  const gStableDir = mkGrok(gStable, "g-stable", GWS, 300);
  mkGrok(gLive, "g-other", "/elsewhere", 999);
  // corrupt and id-less meta must be skipped by find
  fs.mkdirSync(gStable + "/g-corrupt", { recursive: true });
  fs.writeFileSync(gStable + "/g-corrupt/meta.json", "{not json");
  fs.mkdirSync(gStable + "/g-noid", { recursive: true });
  fs.writeFileSync(gStable + "/g-noid/meta.json", JSON.stringify({ workspacePaths: [GWS], updatedAtMs: 999 }));
  {
    const found = await prov.HARNESS.grok.migrate.find("A", GWS);
    assert.equal(found?.id, "g-stable", "grok find picks the newest matching session across live + stable stores, skipping other cwds/corrupt meta");
    assert.equal(found?.dir, gStableDir, "grok find returns the source session dir");
    assert.equal(await prov.HARNESS.grok.migrate.find("A", "/no-such-workspace"), null, "grok find returns null when no workspace matches");
  }
  {
    const id = await prov.HARNESS.grok.migrate.place("A", await prov.HARNESS.grok.migrate.find("A", GWS), "B", GDST, null);
    const dstDir = B + "/.herdr-provider-menu/grok/agent-host/sessions/g-stable";
    const meta = JSON.parse(fs.readFileSync(dstDir + "/meta.json", "utf8"));
    assert.equal(id, "g-stable", "grok place returns the session id");
    assert.deepEqual(meta.workspacePaths, [GDST], "grok place rewrites meta.json workspacePaths to the target root");
    assert.equal(meta.sessionId, "g-stable", "grok place keeps the session id");
    assert.deepEqual([...fs.readFileSync(dstDir + "/session.sqlite")], [...fs.readFileSync(gStableDir + "/session.sqlite")],
      "grok place copies the binary sqlite file byte-exactly");
    assert.deepEqual([...fs.readFileSync(dstDir + "/session.sqlite-wal")], [...fs.readFileSync(gStableDir + "/session.sqlite-wal")],
      "grok place copies a present sqlite WAL sidecar byte-exactly");
    assert.deepEqual([...fs.readFileSync(dstDir + "/session.sqlite-shm")], [...fs.readFileSync(gStableDir + "/session.sqlite-shm")],
      "grok place copies a present sqlite SHM sidecar byte-exactly");
    assert.equal(fs.readFileSync(dstDir + "/usage.json", "utf8"), JSON.stringify({ id: "g-stable" }), "grok place copies sidecar files");
    ok("grok session copy: keyed placement lands in the stable store with meta rewritten and binary files intact");
  }
  {
    const id = await prov.HARNESS.grok.migrate.place("A", await prov.HARNESS.grok.migrate.find("A", GWS), "B", GDST2, B + "/grok-live");
    const dstDir = B + "/grok-live/agent-host/sessions/g-stable";
    const meta = JSON.parse(fs.readFileSync(dstDir + "/meta.json", "utf8"));
    assert.equal(id, "g-stable", "grok official placement returns the session id");
    assert.deepEqual(meta.workspacePaths, [GDST2], "grok official placement rewrites workspacePaths");
    ok("grok session copy: official placement lands under the live home root");
  }
  {
    // mismatch: meta id differs from directory id; descriptor id must also
    // match the real directory basename; meta id must be path-safe.
    fs.mkdirSync(gStable + "/g-mismatch", { recursive: true });
    fs.writeFileSync(gStable + "/g-mismatch/meta.json", JSON.stringify({ sessionId: "other", workspacePaths: [GWS] }));
    await assert.rejects(() => prov.HARNESS.grok.migrate.place("A", { id: "g-mismatch", dir: gStable + "/g-mismatch" }, "B", GDST, null),
      /does not match/, "grok place refuses metadata whose sessionId differs from the directory id");
    fs.mkdirSync(gStable + "/g-descmeta", { recursive: true });
    fs.writeFileSync(gStable + "/g-descmeta/meta.json", JSON.stringify({ sessionId: "g-descmeta", workspacePaths: [GWS] }));
    await assert.rejects(() => prov.HARNESS.grok.migrate.place("A", { id: "other", dir: gStable + "/g-descmeta" }, "B", GDST, null),
      /descriptor id does not match its directory/, "grok place refuses a caller-supplied id that disagrees with the session directory basename");
    fs.mkdirSync(gStable + "/bad id", { recursive: true });
    fs.writeFileSync(gStable + "/bad id/meta.json", JSON.stringify({ sessionId: "bad id", workspacePaths: [GWS] }));
    await assert.rejects(() => prov.HARNESS.grok.migrate.place("A", { dir: gStable + "/bad id" }, "B", GDST, null),
      /not path-safe/, "grok place rejects an unsafe session id before building the destination path");
    await assert.rejects(() => prov.HARNESS.grok.migrate.place("A", { id: "g-nometa", dir: gStable + "/g-nometa" }, "B", GDST, null),
      /read failed/, "grok place refuses a session dir with no meta.json");
    await assert.rejects(() => prov.HARNESS.grok.migrate.place("A", { id: "g-corrupt", dir: gStable + "/g-corrupt" }, "B", GDST, null),
      /not JSON/, "grok place refuses malformed meta.json");
    await assert.rejects(() => prov.HARNESS.grok.migrate.place("A", { id: "g-noid", dir: gStable + "/g-noid" }, "B", GDST, null),
      /no session id/, "grok place refuses meta.json without a sessionId");
    ok("grok session copy: corrupt/mismatched/unsafe metadata fails loudly");
  }
  {
    // mtime fallback when a meta has no updatedAtMs: newest mtime wins among
    // sessions of the same workspace.
    const GWSM = ROOT + "/grok-ws-mtime";
    const mOld = mkGrok(gStable, "g-m-old", GWSM, 0);
    const mNew = mkGrok(gStable, "g-m-new", GWSM, 0);
    for (const f of ["meta.json", "session.sqlite"]) {
      fs.utimesSync(mOld + "/" + f, new Date(1000 * 1000), new Date(1000 * 1000));
      fs.utimesSync(mNew + "/" + f, new Date(5000 * 1000), new Date(5000 * 1000));
    }
    // remove updatedAtMs from both meta files so the mtime fallback is used
    for (const d of [mOld, mNew]) {
      const m = JSON.parse(fs.readFileSync(d + "/meta.json", "utf8"));
      delete m.updatedAtMs;
      fs.writeFileSync(d + "/meta.json", JSON.stringify(m));
      fs.utimesSync(d + "/meta.json", new Date((d === mOld ? 1000 : 5000) * 1000), new Date((d === mOld ? 1000 : 5000) * 1000));
    }
    const fallback = await prov.HARNESS.grok.migrate.find("A", GWSM);
    assert.equal(fallback?.id, "g-m-new", "grok find falls back to meta.json mtime when updatedAtMs is absent");
  }
  {
    const card = { name: "Rig Grok Copy", settings: { api_key: "sk-rig-grok", base_url: "http://127.0.0.1:3999", model: "grok-4.7" } };
    const argv = await prov.launchArgv(card, [], "A", "grok", "A", {});
    const script = String(argv[argv.length - 1]);
    assert(script.includes('umask 077; mkdir -p "$HOME/.herdr-provider-menu/grok/agent-host/sessions" "$HOME/.herdr-provider-menu/grok/sessions"'),
      "grok keyed launch creates the mod-owned stable session store with umask 077");
    assert(script.includes('ln -s "$HOME/.herdr-provider-menu/grok/agent-host/sessions" "$h/agent-host/sessions"')
      && script.includes('ln -s "$HOME/.herdr-provider-menu/grok/sessions" "$h/sessions"'),
    "grok keyed launch links the scratch session dirs to the stable store");
    assert(script.includes("grok session store failed"), "grok keyed launch dies loudly when the stable store cannot be prepared");
    assert(!script.includes('$HOME/.grok/agent-host/sessions'), "the keyed launch never writes sessions into the live ~/.grok home");
    const off = await prov.launchArgv({ name: "Rig Grok Official", official: "live-home", settings: {} }, [], "A", "grok", "A", {});
    const offScript = String(off[off.length - 1]);
    assert(!offScript.includes(".herdr-provider-menu"), "official grok launch does not touch the keyed stable store");
    assert(offScript.includes("GROK_HOME='" + A + "/grok-live'"), "official grok launch pins the live home override");
    ok("grok session copy: keyed launch wires scratch dirs to the stable session store; official launch stays live-home");
  }

  // --- Pi: JSONL header rewrite, stable flat store + official encoded dir ---
  const PWS = ROOT + "/pi-ws", PDST = ROOT + "/pi-dst", PDST2 = ROOT + "/pi-dst2";
  const piSlug = p => "--" + String(p).replace(/\/+$/, "").replace(/^[/\\]/, "").replace(/[/\\:]/g, "-") + "--";
  const pStable = A + "/.herdr-provider-menu/pi/sessions";
  const pLiveDir = A + "/pi-live/sessions/" + piSlug(PWS);
  fs.mkdirSync(pStable, { recursive: true });
  fs.mkdirSync(pLiveDir, { recursive: true });
  const piFile = (dir, name, hdr, body) => {
    const f = dir + "/" + name;
    fs.writeFileSync(f, JSON.stringify(hdr) + "\n" + (body ?? "").join("\n") + (body?.length ? "\n" : ""));
    return f;
  };
  const piOld = piFile(pStable, "2026-01-01T00-00-00-000Z_pi-old.jsonl",
    { type: "session", version: 3, id: "pi-old-id", timestamp: "2026-01-01T00:00:00.000Z", cwd: PWS }, ['{"role":"user","content":"old"}']);
  fs.utimesSync(piOld, new Date(1000 * 1000), new Date(1000 * 1000));
  const piOther = piFile(pStable, "2026-01-01T00-00-00-001Z_pi-other.jsonl",
    { type: "session", version: 3, id: "pi-other-id", timestamp: "2026-01-01T00:00:00.000Z", cwd: "/other" }, []);
  fs.utimesSync(piOther, new Date(9999 * 1000), new Date(9999 * 1000));
  const piStableFile = piFile(pStable, "2026-12-16T00-00-00-000Z_pi-stable.jsonl",
    { type: "session", version: 3, id: "pi-stable-id", timestamp: "2026-12-16T00:00:00.000Z", cwd: PWS },
    ['{"role":"user","content":"stable"}', '{"role":"assistant","content":"ok"}']);
  fs.utimesSync(piStableFile, new Date(3000 * 1000), new Date(3000 * 1000));
  const piLiveFile = piFile(pLiveDir, "2026-12-15T00-00-00-000Z_pi-live.jsonl",
    { type: "session", version: 3, id: "pi-live-id", timestamp: "2026-12-15T00:00:00.000Z", cwd: PWS },
    ['{"role":"user","content":"live"}']);
  fs.utimesSync(piLiveFile, new Date(2000 * 1000), new Date(2000 * 1000));
  fs.writeFileSync(pStable + "/broken.jsonl", "not json\n{}\n");
  {
    const found = await prov.HARNESS.pi.migrate.find("A", PWS);
    assert.equal(found?.id, "pi-stable-id", "pi find picks the newest matching session across stable flat + official encoded dirs");
    assert.equal(found?.file, piStableFile, "pi find returns the source session file path");
    fs.utimesSync(piLiveFile, new Date(5000 * 1000), new Date(5000 * 1000));
    const newest = await prov.HARNESS.pi.migrate.find("A", PWS);
    assert.equal(newest?.id, "pi-live-id", "pi find also finds sessions in the official encoded-cwd dir");
    fs.utimesSync(piLiveFile, new Date(2000 * 1000), new Date(2000 * 1000));
    assert.equal(await prov.HARNESS.pi.migrate.find("A", "/no-such-pi-workspace"), null, "pi find returns null when no workspace matches");
  }
  {
    const dest = await prov.HARNESS.pi.migrate.place("A", { id: "pi-stable-id", file: piStableFile }, "B", PDST, null);
    assert.equal(dest, B + "/.herdr-provider-menu/pi/sessions/2026-12-16T00-00-00-000Z_pi-stable.jsonl",
      "pi keyed placement lands flat in the stable session dir and returns the absolute path");
    const lines = fs.readFileSync(dest, "utf8").split("\n");
    const hdr = JSON.parse(lines[0]);
    assert.equal(hdr.cwd, PDST, "pi place rewrites the header cwd to the target root");
    assert.equal(hdr.id, "pi-stable-id", "pi place keeps the header id");
    assert.equal(lines[1], '{"role":"user","content":"stable"}', "pi place preserves the transcript body");
    assert.equal(lines[2], '{"role":"assistant","content":"ok"}', "pi place preserves trailing transcript lines");
  }
  {
    const dest = await prov.HARNESS.pi.migrate.place("A", { id: "pi-live-id", file: piLiveFile }, "B", PDST2, B + "/pi-live");
    assert.equal(dest, B + "/pi-live/sessions/" + piSlug(PDST2) + "/2026-12-15T00-00-00-000Z_pi-live.jsonl",
      "pi official placement uses <live>/sessions/<encoded-cwd>/<basename>");
    const hdr = JSON.parse(fs.readFileSync(dest, "utf8").split("\n")[0]);
    assert.equal(hdr.cwd, PDST2, "pi official placement rewrites the header cwd too");
  }
  {
    // >1 MiB transcript: base64 chunk path handles it (readTextFile would cap at 1 MiB)
    const bigBody = "x".repeat(1200 * 1024) + "\n" + "中文尾行\n";
    const bigText = JSON.stringify({ type: "session", version: 3, id: "pi-big-id", timestamp: "2026-12-16T00:00:00.000Z", cwd: PWS }) + "\n" + bigBody;
    const bigFile = pStable + "/big.jsonl";
    fs.writeFileSync(bigFile, bigText);
    const bigDest = await prov.HARNESS.pi.migrate.place("A", { id: "pi-big-id", file: bigFile }, "B", PDST, null);
    const bigOut = fs.readFileSync(bigDest, "utf8");
    assert.equal(JSON.parse(bigOut.split("\n")[0]).cwd, PDST, "pi place rewrites the header of a >1 MiB session");
    assert(bigOut.endsWith("中文尾行\n") && bigOut.length > 1024 * 1024, "pi place preserves a >1 MiB transcript whole (base64 path, no 1 MiB readTextFile cap)");
  }
  {
    const bad = piFile(pStable, "bad-header.jsonl", {}, []);
    fs.writeFileSync(bad, "not json\n{}\n");
    await assert.rejects(() => prov.HARNESS.pi.migrate.place("A", { file: bad }, "B", PDST, null),
      /header is not JSON/, "pi place refuses a malformed header");
    const nocwd = piFile(pStable, "no-cwd.jsonl", { type: "session", id: "x" }, []);
    await assert.rejects(() => prov.HARNESS.pi.migrate.place("A", { file: nocwd }, "B", PDST, null),
      /carries no cwd/, "pi place refuses a header without cwd");
    const noid = piFile(pStable, "no-id.jsonl", { type: "session", cwd: PWS }, []);
    await assert.rejects(() => prov.HARNESS.pi.migrate.place("A", { file: noid }, "B", PDST, null),
      /no session id/, "pi place refuses a header without an id");
  }
  {
    const card = { name: "Rig Pi Copy", settings: { name: "Rig Pi Copy", baseUrl: "http://127.0.0.1:3999/v1", api: "openai-completions", apiKey: "sk-rig-pi", models: [{ id: "m1" }] } };
    const argv = await prov.launchArgv(card, [], "A", "pi", "A", {});
    const script = String(argv[argv.length - 1]);
    assert(script.includes('(umask 077; mkdir -p "$HOME/.herdr-provider-menu/pi/sessions")'), "pi keyed launch creates the stable session dir with umask 077");
    assert(script.includes('PI_CODING_AGENT_SESSION_DIR="$HOME/.herdr-provider-menu/pi/sessions"'), "pi keyed launch points session storage at the stable dir");
    assert(script.includes("-u 'PI_CODING_AGENT_SESSION_DIR'") && script.indexOf("-u 'PI_CODING_AGENT_SESSION_DIR'") < script.indexOf('PI_CODING_AGENT_SESSION_DIR="$HOME/.herdr-provider-menu/pi/sessions"'),
      "pi keyed launch clears ambient session dir before pinning the stable one");
    assert(script.includes("pi session store failed"), "pi keyed launch dies loudly when the stable dir cannot be created");
    const off = await prov.launchArgv({ name: "Rig Pi Official", official: "live-home", settings: {} }, [], "A", "pi", "A", {});
    const offScript = String(off[off.length - 1]);
    assert(!offScript.includes(".herdr-provider-menu"), "official pi launch does not touch the keyed stable store");
    ok("pi session copy: keyed launch uses the stable session dir; official launch stays live-home");
  }

  // --- Codex keyed placement follows codex_config_dir (find + place) ------
  {
    const CWS = ROOT + "/codex-ws";
    const ovA = A + "/codex-override";
    fs.mkdirSync(ovA + "/sessions/2026/11/24", { recursive: true });
    const rollout = JSON.stringify({ payload: { cwd: CWS, session_id: "cx-ov", runtime_workspace_roots: [CWS] } }) + "\n{}\n";
    fs.writeFileSync(ovA + "/sessions/2026/11/24/rollout-ov.jsonl", rollout);
    settingsFor(A, { grok_config_dir: A + "/grok-live", pi_config_dir: A + "/pi-live", codex_config_dir: ovA });
    settingsFor(B, { grok_config_dir: B + "/grok-live", pi_config_dir: B + "/pi-live", codex_config_dir: "rel-codex" });
    const found = await prov.HARNESS.codex.migrate.find("A", CWS);
    assert.equal(found?.rel, "./2026/11/24/rollout-ov.jsonl", "codex find searches the codexLiveHome override sessions dir");
    const id = await prov.HARNESS.codex.migrate.place("A", found, "B", PDST, null);
    assert.equal(id, "cx-ov", "codex keyed place returns the rollout session id");
    const landed = B + "/rel-codex/sessions/2026/11/24/rollout-ov.jsonl";
    assert.equal(fs.readFileSync(landed, "utf8"), prov.recodeCodexMeta(rollout, PDST),
      "codex keyed place writes under codexLiveHome's resolved override home (relative override path resolves from the machine home; AC6 pins the verbatim launch CODEX_HOME string)");
    ok("codex session copy: find/place resolve through codexLiveHome (override + relative override)");
  }
  ok("session-copy: Grok/Pi find/place/resume, stable stores, metadata rewriting, failures, and launch wiring");
}
