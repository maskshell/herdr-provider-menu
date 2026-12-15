# psv coverage-record + doc-findings — docs/magpie-official-audit.md

- run: primary-source-verification (single pipeline; extraction → fetch → per-claim verdict → this record)
- artifact: `docs/magpie-official-audit.md` (uncommitted at run time)
- oracles (clean at the pinned commits; MOD working tree == HEAD):
  - MOD `/home/solosus/dev/ws-ai/herdr-provider-menu` @ `e138a126bd6d` (working tree)
  - MAG `/home/solosus/dev/ws-ai/magpie` @ `0c7e192902aa` (repo-external checkout — re-fetching its claims requires this checkout at this HEAD)
  - durable-repo-doc: `docs/magpie-auth-kind.research.md` (in-repo, versioned)
- date: 2026-12-15
- method: 1 fresh-context claim-extractor (M=74 atomic claims, 13 excluded-interpretive), then 4 fresh-context verifier batches (display/cache/notice/rig 20, launch-legs 13, provision/failure/security 22, magpie-source + research-doc 19). Local checkouts are durable authorities; "fetch" = reading the cited file regions at the pinned HEADs.
- volatile-authority registry: **empty** — every claim adjudicates against a durable, versioned source (repo-external checkouts pinned above; research-doc claims adjudicate against the in-repo doc). One caveat recorded under enrichments: M022's ship-commit/date (9174a6510, 2026-09-23) is doc-recorded (research doc F5) — magpie's git history was not re-fetched at run time.
- comparison blind spots (disclosed, not hidden): (1) claims neither author nor extractor saw are absent from M; (2) `verified` means the comparing model found no contradiction in the fetched text, not that none exists.

## Coverage disclosure

**`oracle_verified_under_known_coverage`: 74 verified / 0 refuted / 0 narrowed / 0 unverifiable — of M=74 extracted claims** (13 excluded-interpretive, not adjudicated: §5 的修法建议与 staging/优先级判断、§0 的跨面对照类比、§6 的 clean-bill 汇总——判断面,非 source-admissible 的代码行为断言)。K=0: no human escalation required by the K-rule; M≠0. No `correctness_converged` is emitted — this is a coverage record, not a correctness verdict.

## Doc-findings packet (refuted / narrowed)

None — every extracted claim verified against fetched text.

## Extraction-stage findings: anchor drifts (transcription, not claim refutation)

The extractor flagged five stale line anchors in the audit; in every case the claim itself holds at the corrected anchor (verifiers pinned the code there). All fixed in the refinement pass:

| where | cited | corrected |
|---|---|---|
| §0 agent-menu tags | main.js:287 | agent-menu/mods/agent-menu/main.js:291-293 |
| §0 host-quota sentence | main.js:552 | provider-menu/mods/provider-menu/main.js:562 |
| §1 `current:false` normalization | panelRows:2410-2413 | providers.js:2515-2518 |
| F-α loopback sentence | main.js:551 | main.js:560-561 |
| F-γ api_backend decision | providers.js:1169 | providers.js:1259 |

Plus two tightening anchors: payload-verbatim 1897-1903 → **1896-1903**; rig pin range 2899-2937 → **2899-2938** (the twin-payload-gate pins sit at :2938).

## Verifier enrichments folded into the audit (all on verified claims)

- M055: logout→nil is **indirectly** supported — no production `Account = nil` clearing site exists; `Account` is set only where a saved sign-in is found (`logins_on.go:194-196`, `q := p; q.Account = &a`), so a gone sign-in yields nil at the next derivation. Audit §4 wording made precise.
- M057: full enumeration of the mod's gateway reads — mgmt providers/routing-groups GETs (admin key, :1888/:1890), `/v1/models` ×4 callers (launch key: :2123/:2145/:2358/:2370), `/v1/magpie/limit` (launch key, :2540) — plus one keyless hit, poolPing's bare `/v1/models` probe (:2104), which carries no credential and cannot probe validity (audit already disclosed it as keyless).
- M006: magpie's `Login` struct carries further fields beyond agent/user/plan/seen (Active/On/…) — the four named fields are present as the audit states; "无密钥" holds (no secret field).
- M071: the research-doc F15 claim's three magpie anchors resolved live at the pinned HEAD — gateway.go:53-55 ("listens on loopback and accepts anything"), trace.go:944-951 (callerKeyOf returns "","" when KeyID empty), middleware.go:237-247 (unkeyed local caller classified "local").
- M026/chain numbering: the audit's "P4→P1→P3→P2" notation is the source comment's own (providers.js:2345-2353); execution order (P4 endpoint → P1 CLI → ping → namespace → localJoined) matches the audit's description order. The numbering ambiguity (P2 = the ping per the comment's parenthetical, while the chain notation lists P3 first) lives in the source comment itself — the audit quotes it verbatim; no change.

## Per-claim verdicts (counted-not-listed contract: verified rows carry no quotes)

| claim | verdict |
|---|---|
| M001 | verified |
| M002 | verified |
| M003 | verified |
| M004 | verified |
| M005 | verified |
| M006 | verified (extra Login fields note) |
| M007 | verified (payload verbatim at 1896-1903) |
| M008 | verified |
| M009 | verified (anchor 291-293) |
| M010 | verified |
| M011 | verified (anchor 562) |
| M012 | verified (twin gates at :2938) |
| M013 | verified |
| M014 | verified |
| M015 | verified |
| M016 | verified |
| M017 | verified (anchor 2515-2518) |
| M018 | verified |
| M019 | verified |
| M020 | verified |
| M021 | verified |
| M022 | verified (commit/date doc-recorded per F5) |
| M023 | verified |
| M024 | verified |
| M025 | verified |
| M026 | verified (chain-notation note) |
| M027 | verified |
| M028 | verified |
| M029 | verified |
| M030 | verified |
| M031 | verified |
| M032 | verified |
| M033 | verified |
| M034 | verified |
| M035 | verified |
| M036 | verified |
| M037 | verified |
| M038 | verified |
| M039 | verified |
| M040 | verified |
| M041 | verified |
| M042 | verified |
| M043 | verified |
| M044 | verified |
| M045 | verified |
| M046 | verified |
| M047 | verified |
| M048 | verified |
| M049 | verified |
| M050 | verified |
| M051 | verified |
| M052 | verified |
| M053 | verified |
| M054 | verified |
| M055 | verified (indirect logout→nil note) |
| M056 | verified |
| M057 | verified (enumeration + keyless poolPing note) |
| M058 | verified (docs quote at reference.md:818) |
| M059 | verified |
| M060 | verified (anchor 560) |
| M061 | verified |
| M062 | verified |
| M063 | verified |
| M064 | verified (UA :2021) |
| M065 | verified (anchors by symbol: gate 2637-2639, cursorUA 160-162, api_types 2064) |
| M066 | verified (decision :1259) |
| M067 | verified (research doc C5) |
| M068 | verified |
| M069 | verified |
| M070 | verified (research doc F3 + plan 6) |
| M071 | verified (F15 + three magpie anchors resolved) |
| M072 | verified (research doc plan 6) |
| M073 | verified |
| M074 | verified |

Counts: verified 74, refuted 0, narrowed 0, unverifiable 0 → M = 74. ✓ (N+R+W+K = M; 13 excluded-interpretive.)
