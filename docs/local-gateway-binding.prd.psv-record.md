# psv coverage-record + doc-findings — docs/local-gateway-binding.prd.md

- run: primary-source-verification (single pipeline; extraction → fetch → per-claim verdict → this record)
- artifact: `docs/local-gateway-binding.prd.md` (csr-SUBSTANTIVE, uncommitted at run time)
- oracles (clean at the pinned commits; MOD working tree == HEAD):
  - MOD `/home/solosus/dev/ws-ai/herdr-provider-menu` @ `e626764` (working tree)
  - MAG `/home/solosus/dev/ws-ai/magpie` @ `0c7e192902aa` (READ-ONLY, repo-external — L010/L011 volatile-external, re-fetchable only at this checkout)
  - Node runtime (this environment) — the runtime-executable claims (L014-L018) were executed by the orchestrator, not model-judged
  - official-spec web (RFC 1122/4291/6761 + IANA special-purpose registries, fetched 2026-12-15) — L001
- date: 2026-12-15
- method: 1 fresh-context claim-extractor (M=53 atomic admissible claims, 36 excluded-interpretive, ZERO anchor drifts — every cited anchor resolves exactly at e626764), then 4 fresh-context verifier batches (launch/matrix+MAG 10, extraction/save baseline 10, render/decision inventory 11, web-spec 1) + the orchestrator's runtime execution (5). Deferred claims: L038-L053 (16 spec-pin claims) target post-pd seams that do not exist yet — their named adjudicating source is the pd implementation + scripts/rig pins; they are NOT counted as K (the source is fetchable, later): the record defers them explicitly and pd's GREEN rig run is their adjudication event.
- volatile-authority registry: L010, L011 (MAG-side, durable-external @ 0c7e192902aa, pinned above).
- comparison blind spots (disclosed, not hidden): (1) claims neither author nor extractor saw are absent from M; (2) `verified` means the comparing model found no contradiction in the fetched text, not that none exists; (3) runtime checks ran in this environment's Node — the mod's production runtime is the herdr app's JS engine; both implement WHATWG URL — recorded as the oracle equivalence assumption.

## Coverage disclosure

**`oracle_verified_under_known_coverage`: 36 verified / 0 refuted / 1 narrowed / 0 unverifiable — of M_now=37 adjudicated-now claims** (36 excluded-interpretive design units, not adjudicated; 16 spec-post-pd claims deferred to the pd rig with named verifying mechanisms — see Deferred claims). K=0: no human escalation required by the K-rule; M≠0. No `correctness_converged` is emitted — this is a coverage record, not a correctness verdict.

## Doc-findings packet (refuted / narrowed)

### W1 — L032 NARROWED (warning)

- claim: "The five by-id consumers exist as poolProfiles()[String(poolId)] readers: poolCards, launchPool, provisionState, poolProvisionArgv, poolStatus."
- fetched quotes: four literal `poolProfiles()[String(poolId)]` readers (:1930, :2449, :2517, :2648); launchPool has no poolId param — its by-id read at :2349 keys on `String(card.pool_prefix)`.
- narrowed to: by-id semantics hold for all five; the exact accessor spelling diverges for one (card-prefixed). Disposition: no PRD change required (the PRD's B5/B4.7 text says "by-id paths", not accessor spelling); pd's blueprint should name `launchPool`'s read as card-prefixed when writing the defensive reachability assertion.

## Verifier enrichments folded into the record (all on verified claims)

- L028: the code comment at providers.js:2170-2171 ("in any loopback spelling, suppresses the hint") is **stale relative to the code** — the actual comparison is the exact ADDR string (the claim, not the comment, matches). Disposition: the pd round folds a one-line comment fix (aligning the comment to the exact-ADDR boundary the PRD records), flagged for the outer review.
- L030: the source signature is a stringify-compared signature (`this.srcSig`), not a cryptographic hash — the claim's intent matches.
- L020 precision (extractor remark a): `save()` is a closure local to connectDialog (main.js:1698-1734, write at :1724). L022 precision (remark b): the panelRows selection is exactly :2624-2625.
- Runtime batch (orchestrator-executed, Node): L014 `new URL('http://::1')` throws ✓; L015 `new URL('http://::1:3425')` throws ✓; L016 `new URL('http://[::1]:3425').hostname === '[::1]'` ✓; L017 bare `::1` → guard-blocked strip → local ✓; L018 `::1:3425` → guard-permitted strip → local ✓; degenerates (`::1:`, `:::1`, `::1:3425:9`, `fe80::1`, `fe80::1:3425`) all non-local ✓; positives (`[::1]:3425`, `localhost`, `127.0.0.1`, `http://127.0.0.1`) local ✓, `nas`/`https://nas.local` non-local ✓ — the §4 algorithm is total and false-local-free over the probed space.
- L001: verified at official-spec tier — RFC 1122 §3.2.1.3 ("Addresses of this form MUST NOT appear outside a host"), RFC 4291 §2.5.3 (::1 "must never be sent outside of a single node"), RFC 6761 §6.3 (localhost resolves to loopback, never to caching DNS); terminological caveat recorded ("resolve" is a resolution-API property — mild stretch for the 127.0.0.1/::1 literals).

## Deferred claims (adjudicated by the pd rig at GREEN — named mechanisms)

L038-L053 (16 spec-post-pd claims): B1's unconditional `bound: ""` stamp + re-stamp + never-a-form-field (L038); B2's isLocalGateway export + address-based class (L039); §4 legacy derivation (L040); B3/P2's visiblePoolProfiles + enumerated-allowlist negative pin (L041); B4.1's named-hidden → [] + unset → first visible (L042); B4.2's menu sectioning filter (L043); B4.3 chips/current/forget (L044); B4.4 pre-read resolution (L045); B4.5 noPools visible gate (L046); B4.6 render pair (L047); B4.7-poolEmpty scoped variant + P4 (L048); B4.7 un-scoped inventory preserved (L049); B5 byte-identity + defensive reachability (L050); B6/B7 no-new-trigger + sourceDetect unchanged (L051); S6 display-level redirect with exactly three writers (L052); S7 offline-B chain (L053). Each carries its named seam + rig pin in the extractor's list; the pd blueprint derives its ACs from these.

**Closure note (2026-12-15, fix round).** L052's adjudication ("S6 display-level redirect with exactly three writers") arrives via the fix round's rig pin: an enumerated census asserting exactly three `this.pool =` assignment writers in main.js (the source-tab pick, the poolRow chip click, the poolRow forget) plus a no-write-back assertion on refresh's extracted body. L045 (B4.4 pre-read resolution): the ok-154 closure was ordering-only — it pinned resolution-before-read and status-fetch reuse, but the resolution itself remained null-coalescing over ALL profiles until the fix round's C-1 membership expression (`Object.keys(poolProfiles()).includes(this.pool) ? ... :` over the visible set) landed; the strengthened AC3 pin closes it for real. The final rig tally after this fix round is the closure tally.

## Per-claim verdicts (counted-not-listed contract: verified rows carry no quotes)

| claim | verdict |
|---|---|
| L001 | verified (web, official-spec) |
| L002 | verified |
| L003 | verified |
| L004 | verified |
| L005 | verified |
| L006 | verified |
| L007 | verified |
| L008 | verified |
| L009 | verified (bounded interpretive composition noted) |
| L010 | verified (volatile-external) |
| L011 | verified (volatile-external) |
| L012 | verified |
| L013 | verified |
| L014 | verified (runtime) |
| L015 | verified (runtime) |
| L016 | verified (runtime) |
| L017 | verified (runtime) |
| L018 | verified (runtime) |
| L019 | verified |
| L020 | verified (closure precision note) |
| L021 | verified |
| L022 | verified (range precision note) |
| L023 | verified |
| L024 | verified |
| L025 | verified |
| L026 | verified |
| L027 | verified |
| L028 | verified (stale-comment enrichment) |
| L029 | verified |
| L030 | verified (stringify note) |
| L031 | verified |
| L032 | **narrowed** (W1) |
| L033 | verified |
| L034 | verified |
| L035 | verified |
| L036 | verified |
| L037 | verified |
| L038-L053 | deferred (spec-post-pd → pd rig) |

Counts: verified 36, refuted 0, narrowed 1, unverifiable 0 → M_now = 37. ✓ (N+R+W+K = M_now; 36 excluded-interpretive; 16 deferred with named mechanisms.)
