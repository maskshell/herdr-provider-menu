// Scratch e2e: the hardened read path against the REAL magpie deployment.
// Sanitized output only — counts and booleans, never provider names/keys/URLs.
import fs from "node:fs";
const ROOT = "/home/solosus/dev/ws-ai/herdr-provider-menu/scripts/rig";
fs.copyFileSync("/home/solosus/dev/ws-ai/herdr-provider-menu/provider-menu/mods/provider-menu/providers.js", ROOT + "/providers.js");
const { setShared } = await import("herdr");
const prov = await import(ROOT + "/providers.js");
const admin = JSON.parse(fs.readFileSync("/tmp/mg-admin-secret.json", "utf8")).secret;
const launch = JSON.parse(fs.readFileSync("/tmp/mg-launch-secret.json", "utf8")).secret;
setShared(prov.POOLS, { wg: { name: "wg", endpoint: "http://magpie.wg.cyberiso.com:3425", adminKey: admin, launchKey: launch } });
try {
  const cards = await prov.readCards("magpie", null, "claude", "wg");
  const providers = cards.filter(c => c.kind === "pool-provider");
  const groups = cards.filter(c => c.kind === "pool-group");
  console.log("cards total:", cards.length, "| providers:", providers.length, "| groups:", groups.length);
  console.log("pool_prefix on all:", cards.every(c => c.pool_prefix === "wg"));
  console.log("payload keys (providers route):", Object.keys(providers[0]?.payload ?? {}).join(","));
} catch (e) {
  console.log("read error:", e.message);
  process.exit(1);
}
