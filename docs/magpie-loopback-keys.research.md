# Magpie loopback key model — source-grounded research

Question (from the user, 2026-12-15): when magpie's gateway listens on 127.0.0.1, its UI offers
no place to generate gateway keys / admin keys and says keys can be filled arbitrarily; only a
LAN-bound listener exposes key generation. Verify against source and map what this means for
herdr-provider-menu's local-gateway credential requirements.

Method: codebase-only read of the magpie checkout; every claim carries a file:line quote.
No web sources. Runtime rendering of the GUI was NOT exercised — covered only via source +
magpie's own Playwright test (open device-experiment item at the end).

Pinned trees: magpie `main` @ `0c7e192` (`0c7e192902aa08359824a0f5f08e397ac72e2c62`);
herdr-provider-menu @ `672dcc1`.

---

## F1. Auth is enforced per-request by PEER address, not bind address (confirmed, narrowed)

The gate is `lanGuard` in `internal/gateway/lan.go`:

- `lan.go:704` — `remote := !local(r)`; `lan.go:783-792` — the caller-key check
  (`identifyCaller`) runs only for remote peers (or requests already carrying an
  `sk-magpie-`-form key); `lan.go:948` — `if !ok && !local(r)` → 401. A loopback peer with no
  key or a wrong key is not refused there.
- `lan.go:1102-1109` — the peer test:
  `ip := net.ParseIP(host); return ip != nil && ip.IsLoopback() && !proxied(r) && !viaPagePort(r)`
  — Go `IsLoopback()`: the whole `127.0.0.0/8` **and** `::1`. Proxy/tunnel headers or the
  `magpie web` page port on loopback count as remote (`lan.go:1108`, `proxied` :1117-1128;
  `MAGPIE_TRUST_PROXY=1` opts out).
- Package doc `lan.go:29-31`: "The gateway accepts named caller keys locally and, while shared
  or on the network, remotely. Loopback clients may still use any token, including a stale
  named key."

**Narrowing of the user's phrasing**: the bind address does NOT change how a loopback caller is
treated. A loopback-bound and a LAN-bound gateway behave identically toward a `127.0.0.1` peer
(any token, none included). The bind address only decides (a) whether non-loopback callers are
served at all — `lan.go:710-724`: remote && !remoteKeyed() → 403 "magpie isn't shared on the
local network"; `remoteKeyed()` = `settings.Shared().LAN || OnNetwork()` (:182); `OnNetwork()`
(:175-178) = listener host is neither `localhost` nor a loopback IP — and (b) what the UI is
told (`gateway.lan`/`gateway.onNetwork`, F2).

## F2. The UI key-generation surface is gated on sharing/network state (confirmed)

`internal/gui/assets/plugins/gateway/client.js`:

- :99-101 — `function gwKeysShown() { return !!(providers?.gateway.lan || prefs?.corsOrigins?.length); }`
- :82-87 — `$("#gatewayKeysBlock").hidden = !shown;` … `$("#gatewayKeysOff").hidden = shown;`
  with the comment: "with no use for them, the keys are left out; this line says where they
  come from, as a tunnel to loopback is refused until sharing is on".
- :1003 — the shown-when-hidden note: "Gateway keys are for other computers, a tunnel to this
  one such as Cloudflare Tunnel, and web pages: they are added here once Share on local network
  is on, or a web page is listed in Settings. Agents on this computer need none."
- :999 — the `#addGatewayKey` button lives inside that block.
- Server-side fields: `internal/gui/providers.go:2019-2021` — `gatewayJSON{URL, OnNetwork, …}`;
  :969-972 doc: `OnNetwork` = "MAGPIE_ADDR puts it beyond loopback … so every caller is shown a
  gateway key, and LAN is true too".

## F3. The "keys can be arbitrary" copy, verbatim (confirmed)

- `client.js:673` — note per address kind:
  `remote ? "Local network · an enabled gateway key is required" : g.lan && gatewayKeys?.length ? "Use a gateway key to track usage" : "Loopback only · the key can be anything"`.
- zh: `i18n.js:4274` — `"Loopback only · the key can be anything": "仅限本机回环 · 密钥可以随意填"`.
- `client.js:687` — `if (!remote) options.unshift({ v: "", name: "This computer", note: "Any key · no key attribution" });` (zh `任意密钥 · 不归属到具体密钥`, i18n.js:923).
- `client.js:689,694` — on loopback the key field shows the literal placeholder `magpie` with a
  copy button for `"magpie"`.
- `client.js:697-699` — field hint: "Sent as Authorization: Bearer. The gateway trusts
  everything on loopback, so any value works." (zh :4284/:4288 `网关信任本机回环请求，可填任意值`).
- The three-state behavior is pinned by magpie's own Playwright test
  `internal/gui/tests/public-url.test.cjs:19-47` (loopback → any-key note; network → key
  required and the key-less option withdrawn).

## F4. The management API is NEVER keyless — even from loopback (critical for our mod)

`internal/gateway/admin.go:56-58`:

```go
if who.KeyID == "" {
    adminRefuse(w, http.StatusUnauthorized, "admin_key_required",
        "the management API needs a gateway key that may manage magpie, even from this computer: send it as Authorization: Bearer <key>, after `magpie gateway-key admin <id> local`")
```

- `admin.go:65-71` — loopback callers pass with `Admin: "local"` (subject to the `ownHost`
  check, `lan.go:888-909`); non-loopback callers need `Admin: "any"` (:71-74).

So: adminKey required always; level `local` suffices for a loopback-only caller, `any` is only
distinguishable while magpie is shared (`gateway_keys_cli.go:1212` — `any` = "from this
computer and, while magpie is shared, from other machines").

## F5. CLI minting works for a loopback-only gateway (confirmed)

- `internal/cli/main.go:804-805` dispatch; usage :184 "magpie gateway-key admin <id>
  [off|local|any]".
- `internal/cli/gateway_keys_cli.go:201-207` — minting goes through `access.Update`; empty
  `Secret` → magpie generates `sk-magpie-key-` + 24 random bytes (`access.go:652-657`).
- **No server round-trip**: every CLI key command edits the store file directly —
  `access.go:440` `caller-keys.json` under `settings.Dir()`, written 0600 atomically
  (:1141-1160). Magpie's own test (`gateway_key_admin_test.go:16-26`) runs with a temp HOME and
  no HTTP server.
- Admin level set via `access.Update("admin-key", …)` (`gateway_keys_cli.go:1185-1197`).

## F6. What counts as "loopback" in magpie's own logic

- Peer test (`local`, lan.go:1102-1109): peer IP ∈ `127.0.0.0/8` ∪ `::1` (Go IsLoopback).
- Bind test (`OnNetwork`, lan.go:177): literal hostname `localhost` **and** any loopback IP.
- Host allowlist (`ownHost`, lan.go:888-909): any parseable IP, `localhost`,
  container host names (`host.docker.internal`…), `MAGPIE_PUBLIC_URL`/`MAGPIE_ADDR` hosts,
  `os.Hostname`.
- WSL: `lan.go:696-698` — a WSL distro's agent is treated as from loopback.
- Defaults: port `3425` (`settings.go:2874`), default address `127.0.0.1:3425` (`lan.go:549`).

## Truth table

| Listener / sharing (`gateway.lan`, `onNetwork`) | Model calls (`/v1/*`) | `/v1/magpie/admin/` | UI key-gen | UI copy |
|---|---|---|---|---|
| Loopback bind, not shared, no CORS (`lan:false, onNetwork:false`) | **no key needed** — any token incl. none, for loopback peers | **admin key required** (`local` suffices) | **hidden** (`gwKeysShown()` false; `#gatewayKeysOff` note) | "Loopback only · the key can be anything" / 仅限本机回环 · 密钥可以随意填; placeholder `magpie`; "any value works" |
| Beyond loopback (`onNetwork:true`) or shared (`settings.LAN`) | loopback peers: still any-token (per-peer test); other peers: **enabled gateway key required**, and only while shared/OnNetwork | non-loopback callers need `Admin: "any"` | **shown** (`#gatewayKeysBlock` + `#addGatewayKey`) | "Local network · an enabled gateway key is required"; key-less option withdrawn for remote addresses |

## Implications for herdr-provider-menu (HEAD 672dcc1)

1. **adminKey requirement is CORRECT** — `providers.js:2867` (validPoolProfile) and
   `mgmtGet` :2099-2100 (`/v1/magpie/admin/…` carries `profile.adminKey`): magpie demands an
   admin key for management reads even from loopback (F4). The CLI recipe in the message works
   for a loopback-only gateway (F5). **Narrowed**: level `local` suffices for a never-shared
   gateway; our message prescribes `any` — stricter than needed, harmless, and required the
   moment the gateway is shared or LAN-bound.
2. **launchKey requirement is a POLICY choice, not a magpie constraint** —
   `providers.js:2868` requires it; magpie's loopback model needs no key for model calls (F1)
   and its own UI defaults the field to `magpie` (F3). A real key buys per-key usage
   attribution (`client.js:673`). Since the binding feature (672dcc1) confines loopback-endpoint
   profiles to their own machine, their launches ALWAYS ride a loopback peer — the requirement
   is genuinely load-bearing only for non-loopback endpoints (cross-machine).
3. **Wording divergences** — `main.js:1796` "admin “any” gateway key, made once on the server":
   on a loopbound gateway there is no server UI for it (F2) — the CLI (F5) is the only path;
   "made once on the server" reads oddly there. `main.js:1797` "a regular enabled gateway key"
   implies a minted key must exist even for a loopback profile, where magpie itself says any
   value works. "Never reuse the admin key for launches" matches magpie's model (an admin key
   would work but needlessly grants management scope) — keep.
4. **Endpoint default matches** — `main.js:1806` fills `http://127.0.0.1:3425` = magpie's
   default (F6); our keyless loopback probe aligns with the per-peer trust model (F1).
5. **Consumer flows consistent** — launch paths send `profile.launchKey`
   (`providers.js:2240, 2266, 2418, 2428, 2442, 2497, 2509, 2566`; limit probe :2709). No flow
   contradicts the table.

## Open decisions (for the user)

- **D-A (wording)**: update the connect-dialog hints / validPoolProfile messages to the loopback
  truth: admin key always required (`local` suffices until shared, `any` future-proofs);
  launch key load-bearing only for non-loopback endpoints.
- **D-B (behavior)**: relax `validPoolProfile` for loopback-endpoint profiles — launchKey
  optional, defaulting to `magpie` (magpie's own placeholder); keep required for non-loopback.
  Exactly our existing loopback-endpoint (`bound`) criterion, so no new detection.
- **D-C**: research only;挂账 both.

## Coverage / honesty note

The rendered GUI on a loopback-only gateway was verified through source + magpie's Playwright
test, not a running instance — reproducing the three connect-note states live is a device
experiment if ever load-bearing. All other claims are direct file:line reads.
