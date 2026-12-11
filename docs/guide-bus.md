# Adding a credential source (bus) — contributor guide

herdr-provider-menu reads provider identities from credential stores and builds per-launch argv from them. A bus is such a store — where the identities live and who manages them. This guide is the manual for that plane; the other plane — how an agent CLI consumes a card — is [guide-harness.md](guide-harness.md). Read [DESIGN.md](../DESIGN.md) first: it is the internal design record and every ADR cited here lives in its §12 — one exception, recorded where it is used: the mode decision cited as ADR-10 lives in §4.3, not §12's numbered item 10 (Key decisions item 6 has the collision note).

spec-version: 1

## Positioning

- The mod is a stateless reader plus launcher: it holds no archive, writes no credentials, syncs nothing (DESIGN.md §6, §7, ADR 2). A bus already exists out there with its own management tooling and its own sync story; the mod reads it per machine and launches from it.
- Two archetypes exist. cc-switch is a local SQL bus: one SQLite database per machine, read read-only over machine exec (DESIGN.md §3). The magpie gateway is a network bus: gateway profiles live in the panel host's `shared()` storage, and reads go over the Management API with the admin key (ADR 16). A new bus copies the discipline of whichever archetype it resembles — or the file bus middle ground (a per-machine JSON/TOML file read via `readTextFile`/exec) when neither fits exactly.
- The seam is the unified card: `{id, name, kind, payload, pool_prefix?}` (readCards, providers.js:1489). Launch knows the card shape, never the source (ADR 16's wording: the seam sits at card reading, the cc-switch branch stays byte-stable, and every other source normalizes into the same shape).

## What it does not do

- No management UI, no profile storage, no sync: whoever owns the store owns editing and multi-machine consistency (DESIGN.md §1 non-goals, §7). For a headless machine where the store's GUI cannot run, the supply boundary is stated, not absorbed: DB supply and sync are the user's to arrange (DESIGN.md §2's boundary declaration — the mod needs only the store FILE, not the store's app running).
- No write access: the bus layer reads read-only (`sqlite3 -readonly -json`; GET-only Management API). A bus integration that must write anything is a design violation, not a feature.
- No credential archival: static storage lives ONLY in the bus's own store; the mod's shared() keys hold choices and profiles (gateway endpoint + keys, which ARE credentials — held because the gateway is a network bus whose store is not machine-local; that exception is ADR 16's, recorded, and its keys ride the handoff channels like every other secret).
- No identity translation (v1): a manager-anchored payload refuses cross-machine carry with the shared sentence (D7 matrix, ADR 16); a new bus does not add translation as a side effect.

## Layering

- Read path: `sourceDetect` (providers.js:1458) decides the incumbent source per machine, `activeSource` (providers.js:1473) resolves the recorded view choice (since ADR 17 the recorded choice is a view selector with honest empty states — recorded cc-switch with no database no longer falls back silently), and `readCards` (providers.js:1489) dispatches to the source branch and normalizes to the card shape. `panelRows` (providers.js:2096) is the render contract the two sources both feed.
- Views are per machine ("" = this machine): the machine each list was last read from is recorded (SRC, providers.js:42) and launches re-derive everything from cards + that machine — the bus layer never leaks a machine's store content into another machine's launch except through the explicit carry gates.
- Caches are per app, last-good read for instant open (CACHE, providers.js:13 — the new-menu KNOWN pattern). A new bus declares its own cache key family, never reuses another source's.
- Gateway profiles (poolProfiles, providers.js:1424) live in panel shared() — they describe NETWORK stores, are per panel host, never synced, and the connect dialog (validPoolProfile, providers.js:2178) validates them at entry (slug id, endpoint rules, both keys present).

## Key decisions and why — the obligations a bus inherits

1. Read-only and stateless (ADR 2, §7): the bus layer reads; the store's own tooling writes. Schema drift of the store is this mod's maintenance duty (DESIGN.md §3 states it for cc-switch; every bus inherits it), and RECIPE.md pins the schema version the read was verified against.
2. Per-machine resolution: each machine reads its OWN store (the remote machine's cc-switch database, the panel host's gateway profiles for network buses — with Management API reads pinned to the panel host machine, ADR 21 F2's correction: the code runs where the RECIPE sentence says it runs, not where an early draft claimed).
3. Failure honesty, enumerated: every distinct failure gets its own sentence, never a silent empty list (DESIGN.md §4.5). The gateway bus sets the bar with five sentences: four protocol states (unreachable / invalid-key 401 / not-admin 403-non-admin / allowed-ips 403, ADR 16) plus curl missing — readMgmtReply classifies all five in its body (providers.js:1567-1586; the docstring above it, :1562-1566, names only the four protocol states and cites arch-magpie-source.md §7) and poolError renders the sentences (:1590); the SQL bus's three kinds are the readFailureKind return strings — "sqlite3", "nodb" (the catch-all for cc-switch.db-prefixed errors that are not the missing-tool case: query throws them prefixed, providers.js:227), and "other". Presentation faces map LOCAL kinds through `readFailureKind` (providers.js:1342) — each classification is single-sourced, the faces render.
4. Current-card semantics are explicit: a store's own current pointer (cc-switch's is_current mirrors its live slot, DESIGN.md §2) and the mod's recorded view choice (SOURCE key) are different things; the fallback chain is declared (no record → incumbent cc-switch D9 → gateway → null with both tabs unactivated, ADR 17), and a recorded-but-empty view shows its honest empty state instead of falling back.
5. Non-rebuildable cards are classified, not hidden: official OAuth, routed contracts (mode/contract payloads), and keyless cards cannot be rebuilt per launch — they render dim with the source tag and a reason from cardNote (RECIPE.md:17, DESIGN.md §4.3's T10 finding: Accounts(Beta) OAuth cards are structurally non-env — the refusal is correct and necessary, not a gap).
6. Portability is judged per card, not per bus (DESIGN.md §4.3): env-form + machine-independent endpoint = fully portable; loopback gateway cards need the service on the target machine (rewrite to a machine-independent address to carry); OAuth and routed/aggregation products are not portable. Mode is device-local and does not travel (DESIGN.md §4.3, recorded there as ADR-10, 2026-11-19 — note DESIGN.md §12's numbered item 10 is the installer decision: the doc's own numbering collides, so cite §4.3, not §12 item 10) — a bus whose "current" encodes proxy routing cannot leak that through the card.
7. Secrets discipline (ADR 19, ADR 20, ADR 21): credentials move through plantSecret (RAM channel, then transient per-user 0600 temp file; NO_CHANNEL refuses honestly, providers.js:142-169) — never inline argv (herdr persists terminal argv in terminals.json forever), never in audit/notes/UI values (key NAMES only, ADR 14), never logs. Admin and launch keys have separate jobs; the admin key never launches an agent (rig exit-99 pin).
8. Network zero-touch (ADR 16, user ruling): the endpoint is the person's assertion, entered through the connect dialog and only verified by the mod (the dead-end refusal names address, machine, and curl's detail, plus the boundary sentence: the mod does not configure networks). A new network bus inherits this stance — no auto-discovery, no silently-added scheme (the bare-host-speaks-http warning, ADR 21 F3).

## Cross-boundary contracts

### The card contract (the seam — normative here, consumed by the harness guide)

- Shape: `{id, name, kind, payload, pool_prefix?}`. readCards normalizes every source into this shape (providers.js:1489); launchPool dispatches on the unified pool card (providers.js:1869) while launchArgv consumes the inner provider object — the vendor payload for cc-switch cards — dispatching by harness (providers.js:2231). Where the `{launchable, reason}` CLASSIFICATION lives is per source, and a new bus states which convention it follows: the cc-switch branch returns the vendor card with the classification inside payload (the strategy's classify result — consumers read it there), the gateway branch's rows are launchable by construction (pool cards re-synthesize at the target, so they classify at launch; panelRows renders them unconditionally, providers.js:2101-2104), and readCards itself does not normalize a top-level launchable flag — inventing one nothing reads is the integration bug to avoid.
- Kinds today (all three): cc-switch cards (kind "vendor" — payload is the WHOLE readProviders card: `{name, current, settings: merged, ...classify}`, the identity form nested in the settings key with the strategy's classify fields spread on it, providers.js:1490-1492 and :2196-2215), gateway provider cards (kind "pool-provider", payload = the gateway's own provider entry, pool_prefix = the gateway id), and gateway routing-group cards (kind "pool-group", pool_prefix set — a found group answers to auto/<model>, not group/<id>). A new bus adds a kind only if its cards are not expressible as an existing kind's payload — and then owns the strategy-side reading of that payload (per the harness guide's strategy contract).
- What launch may assume: the card carries everything needed to rebuild the identity on the target machine, OR the classification says why not (in the payload, for strategy-classified cards). Pool cards are the deliberate exception (D7): they are never carried verbatim — the target machine re-synthesizes them from the gateway's own catalog, so their payload is machine-relative by design.
- The dim rules: cards whose identity cannot be rebuilt per launch (official OAuth, routed contracts, keyless) carry the honest refusal reason in their classification (official / follows-login / builtin / no-table / no-key / router is the codex leg's vocabulary, DESIGN.md §4.6); the faces render them dim with the source tag. A bus that cannot answer "why not" per card has not finished its integration.

### The bus contract (obligations checklist)

- enumerate cards per harness (per gateway, for network buses) on a given machine, read-only;
- resolve the incumbent source and honor the recorded view choice with honest empty states;
- produce one honest sentence per state the bus can actually enter — the SQL archetype's minimum is the three readFailureKind strings ("sqlite3" missing / "nodb" / "other"), the gateway archetype's is five (four protocol states — unreachable / 401 / 403-non-admin / 403-ALLOW_IPS — plus curl missing on the reading machine): readMgmtReply classifies them in its body (providers.js:1567-1586) and poolError renders the sentences (providers.js:1590); local read failures map through readFailureKind (providers.js:1342-1347, three kinds) — two single sources, each for the states it can see; RECIPE.md states the count and agent-menu/RECIPE.md:29 names the local sources;
- declare its current-card semantics and its fallback chain;
- classify non-rebuildable cards with per-card reasons;
- state its secrets-handoff plan (which channel each secret rides; admin vs launch key separation for network buses);
- declare its cache key family and its schema/format drift duty in RECIPE.md.

## The two archetypes

### SQL bus (cc-switch)

- The store: `~/.cc-switch/cc-switch.db` (SQLite, WAL). Table `providers(name, settings_config, meta, is_current, app_type, sort_index)`; common config in the settings table under `common_config_claude`; MCP in `mcp_servers` with per-harness enable flags (enabled_claude / enabled_codex, … — each harness carries its own subset, ADR 11). The read: `exec("sqlite3", ["-readonly", "-json", db, sql], { on: machine })` (DESIGN.md §3); zero rows make `-json` print an empty string — handle as `|| "[]"`.
- The live-slot fact that shapes semantics: cc-switch's "switch" writes the chosen provider into the live client file, and is_current mirrors it — the default (un-modded) launch on that machine IS the live slot's identity, and the mod's rows are per-terminal overrides that never touch live (DESIGN.md §2). A SQL bus integration documents the equivalent fact for its store before any launch work.
- Mode subtlety for router/aggregation stores: direct/routing/aggregation modes may be device-local live-state that does not travel with the store (DESIGN.md §4.3's ADR-10 — see the numbering-collision note in Key decisions item 6) — the card read must materialize the real upstream (both cc-switch and the mod launch the DB's real upstream directly, upstream-endorsed), and structurally non-env cards refuse with the T10 reasoning.
- Tooling posture: system sqlite3, missing-tool gets its own hint line (no bundled binary — the three documented traps: macOS quarantine, arch matrix, remote uselessness, DESIGN.md §3); the seed script is a test fixture built from the schema DDL, never a provisioning path.

### Network bus (magpie gateway)

- Profiles, not discovery: a gateway is connected by hand through the connect dialog (endpoint, admin key, launch key; validPoolProfile refuses uppercase ids — they prefix model ids — missing keys, and endpoints carrying `?k=`, which is the web sign-in secret, not a gateway key). Profiles live in panel shared() (POOLS/SOURCE keys), per panel host, never synced.
- Reads: Management API with the admin `any` key (the API cannot elevate itself — admin is a property of the gateway key, so one manual creation is the whole setup), executed on the panel host machine (F2), through the same handoff channels as everything else secret (curlGet via plantSecret; ADR 19/20). Usage reads honor the gateway's own quotas switch (`/v1/magpie/limit`) and degrade gracefully when quotas are off or the server is unreachable (poolStatus, providers.js:2118-2129 — its own §7 graceful-degradation comment; readMgmtReply's docstring at :1562-1566 cites §7 for the admin-read failures, a different surface).
- The launch-key discipline: the launch key authorizes agents, the admin key reads and provisions — the recorded command line keeps `$s`/`$PMK` references, never values; every secret-bearing exec plants through the handoff and reads late (the join script's `$PMK` pattern).
- Provisioning is consented and remembered per context: install-and-add vs direct-once opens the provision dialog (the consent surface), the choice is remembered per machine×gateway BOUND TO THE CLIENT PRESENCE at record time (MAGPIE_OK records `{choice, client}`; provisionFresh re-asks on a flip — the context-binding ruling), and the master switch MAGPIE_AUTO defaults on. A new network bus with heavy first-time setup inherits this shape: consent before heavy steps, memory with honest semantics, a master switch defaulting to ask.

## Failure modes — what must never happen

- A silent empty list standing in for a read failure (the per-state sentence minimum of the obligations checklist exists precisely against this).
- A secret's value in a note, audit, argv, or rig log (names only; the rig asserts this).
- The admin key used as a launch credential, or a launch key used for management reads.
- A recorded view silently falling back to another source when its store is empty — the honest empty state is the contract (ADR 17).
- Identity translation attempted as a side effect (manager-anchored payloads refuse; pool cards re-synthesize; nothing is rewritten into another manager's shape).
- A bus that writes its store (the read-only line is absolute; provisioning a gateway CLIENT is not writing the bus — the install-and-add path runs the client's own official installer with consent, and that is the only write-shaped action the mod ever triggers).

## Parallel boundaries

- A new bus touches: its detect/activeSource branch, its readCards branch normalizing to the card shape, its failure kinds, its RECIPE section, its rig group. It does not touch strategies (they see cards), the UI structure (the two-tab source selector absorbs it), or the other bus's branch (byte-stable, ADR 16).
- The cc-switch branch is the regression floor: its query, its live-file reads, and its residue handling change only with their own ADR-level reason and their own pins.
- Pool/gateway cards flow through their own path (poolCards → pool rows rendered once per gateway, ADR 22) — a file-based bus does not grow pool semantics, and the gateway bus does not grow file semantics.

## Version strategy

- Additive only: released versions and installed user data keep working; SOURCE/POOLS/MAGPIE_OK/MAGPIE_AUTO key shapes are compatibility surface (MAGPIE_OK's record shape changed once, with legacy bare strings grandfathered at read — the pattern to copy when a bus's stored shape must evolve).
- Store-schema drift is maintenance duty, pinned in RECIPE.md with the version verified against.
- Upstream asks beat local machinery: the mod's upstream asks for cc-switch (API-card account directories, headless CLI, configurable terminal launcher — DESIGN.md §4.3) each retire a piece of this mod when answered; a new bus writes down its equivalent exits.
- Docs ride the same commit: RECIPE.md read-path section (both packages), README bullet when user-visible, DESIGN.md ADR entry; user-visible copy says gateway, never pool (ADR 18).
