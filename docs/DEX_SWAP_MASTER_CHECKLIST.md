# DEX & Swap — master development checklist
Last verified: 2026-12-01 UTC. Snapshot main: `d4c21c47e432d9443acdc7a43af1853baabc68e4`.
Scope: DEX and Swap only. Base-first UX, multichain capability, premium navy/gold design, no changes to Game, Launchpad, ClimbX or CLIMB contracts. Historical detail remains in [development record](DEX_SWAP_LAUNCHPAD_DEVELOPMENT_RECORD.md).

Status legend: **MERGED** = implementation in main and cited PR CI successful; **CANDIDATE** = committed branch, not released; **NEXT** = autonomous actionable task; **PARKED** = owner/provider/independent evidence dependency, not a request for action now. A merge, mocked browser test, or HTTP health check is not production trading certification.

## A. Implemented and verified repository milestones
- [x] Base-first DEX and Swap defaults, explicit Solana secondary route and Ethereum/BNB research-only capability. Preserve chain-specific identities and disabled unsupported trading paths. [Direction](CLIMBORIA_BASE_FIRST_ECOSYSTEM_DIRECTION.md).
- [x] Premium DEX/Swap UI and mobile ergonomics (#1287, nine CI checks, merged `989ef98f7d559e7950c8cfe4937aa8e25a9e802d`). [PR](https://github.com/CryptoDilis/Climboria/pull/1287).
- [x] Read-only Base market discovery, exact contract crosslinks and clearly external Uniswap handoff. [Market preview record](DEX_SWAP_BASE_READ_ONLY_MARKET_PREVIEW_2026-11-21.md).
- [x] Base read-only wallet session and indicative-price availability gate, no signing or chain switching; Base workspace network isolation (#1292, 4/4 CI). [PR](https://github.com/CryptoDilis/Climboria/pull/1292).
- [x] Delayed availability isolation in desktop/mobile Chromium (#1293, 2/2 CI). [PR](https://github.com/CryptoDilis/Climboria/pull/1293).
- [x] Base pricing module cache revision v3 (#1296, 9/9 CI). [PR](https://github.com/CryptoDilis/Climboria/pull/1296). Published asset delivery not yet independently verified.
- [x] Multichain research transport bounds, schema checks, request cancellation, stale result protection and shared module identity (#1307, 6/6 CI). [PR](https://github.com/CryptoDilis/Climboria/pull/1307), [merge](https://github.com/CryptoDilis/Climboria/commit/d4c21c47e432d9443acdc7a43af1853baabc68e4).
- [x] Existing native Swap fail-closed foundation: bounded order/quote path, replay/expiry handling and independent execution gates. Base offline quote, route, simulation and receipt correlation foundations exist; actual execution remains prohibited. [Execution readiness](../dex/EXECUTION_READINESS.md), [Base allowance record](DEX_BASE_ALLOWANCE_OBSERVATION_2026-11-25.md).

## B. Active autonomous queue (no owner action required)
- [ ] A1 — Finish [#1309 Base DEX filter integrity](https://github.com/CryptoDilis/Climboria/pull/1309), exact head `75153c9d2f3e89b7ce758bd7d07aaadcf9cd596b`: true positive/negative movers, exact base-token/pool search, valid pool identities and bounded provider labels. At snapshot 6/8 CI successful; browser and quote regression running. Verify all eight before merge and record actual merge SHA.
- [ ] A2 — Inspect DEX Base refresh path for partial-outage data loss, truthful loading/empty/stale states, request budget and visible-tab refresh. Implement only confirmed gaps and regression tests; no paid provider requests.
- [ ] A3 — Review watchlist identity and persistence across networks, exact token/pool navigation and duplicate prevention. Preserve existing users' data; do not imply trade support for research-only chains.
- [ ] A4 — Review Base market profile/chart and pool selection: exact chain/address, source/freshness label, unavailable metrics and loading/error handling. Never substitute another asset's chart or fabricated values.
- [ ] A5 — Review responsive DEX/Swap layout, keyboard focus, accessible feedback, mobile touch targets and network-selection state. Preserve approved design, official logos and white text.
- [ ] A6 — Review wallet read-only lifecycle (account/network changes, disconnect, stale pending UI); no authorization, signing or network switch unless explicitly approved and existing gates permit.
- [ ] A7 — Review client request lifecycle, bounded parsing, cancellation, retry/rate-limit behavior and avoid duplicate provider traffic. Verify desktop/mobile and exact-head safety CI for each change.
- [ ] A8 — Reconcile existing [#1301](https://github.com/CryptoDilis/Climboria/pull/1301) read-only quote cancellation candidate onto current main without deleting history. Prior head `c459a065e501ad79da16d07d172985c1fcca556a` 5/5 CI passed, but now merge-conflicted; no live firm quote requested. Reverify exact reconciled head, preserve gates and merge only when appropriate.
- [ ] A9 — Keep consolidated checklist and append-only development record current after every meaningful change. Document PR/SHA, exact CI links, failure/retry, merge, deployment evidence separately, next task and blockers.

## C. Parked production dependencies — no owner action requested in current scope
- [ ] P1 — Worker deployment and independent DEX status route: [#1297](https://github.com/CryptoDilis/Climboria/pull/1297) remains open, latest head `f4f7572b1279da80d3f41bc426df92462b2686c7`, merge-conflicted after subsequent main changes. Last real [GET-only status run](https://github.com/CryptoDilis/Climboria/actions/runs/46552856464), job 142398183803 at 04:27:55 UTC: Swap health HTTP 200, managed Swap runtime enabled, DEX route HTTP 404, Base price health HTTP 503. Native execution disabled. Separate exact-current-main owner-approved deployment required. No automatic dispatch.
- [ ] P2 — Reconcile production probe branch and validate public DEX/Swap pages and exact v3 module asset. A GET-only asset probe is committed in #1297 but not accepted/deployed. Do not weaken failed status acceptance.
- [ ] P3 — Base indicative 0x service reactivation: separately authorized capped, expiring lease, quota confirmation and production smoke; no automatic renewal.
- [ ] P4 — Actual authorized Base firm quote, deployed AllowanceHolder/Settler and full action argument verification, token semantics, independent preflight and wallet consent, receipt/finality and transaction-local balance/fee reconciliation.
- [ ] P5 — Solana Jupiter native execution: independent CPI/account/vault semantics and deployed provenance, controlled wallet lifecycle, verified finality/settlement, explicit release authorization. Managed external/provider path is separate from native execution.
- [ ] P6 — Full production DEX/Swap release acceptance, monitoring, rollback, abuse controls and explicit fee approval. Keep native/signable gates false, independent DEX managed trading disabled and fee collection off until authorized.

## Continuation rules
Pick the first actionable autonomous item, finish it end-to-end, test, record and merge only after appropriate checks. If a task depends on owner action, park it and continue independent work. Never report candidate/CI as a production deployment, or a provider runtime flag as a settled trade. Do not request keys, funded wallets, approvals or manual tests during the autonomous phase. Update this file and the development record with the next specific task after each checkpoint. 
