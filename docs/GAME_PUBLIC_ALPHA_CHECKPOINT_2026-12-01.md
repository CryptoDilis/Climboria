# Game Public Alpha integration checkpoint — 2026-12-01 PHT

Scope: Jarrell’s Peak and Game only. Public Alpha readiness is not yet verified. Preserve existing release gates, fixed CP economy and prohibition on automatic CLIMB rewards. Do not activate protected purchases, PvP or financial functions by implication.

## Verified integration

| PR | Exact tested head | Passed workflows returned | Main merge | Evidence |
| --- | --- | --- | --- | --- |
| #1283 Registered Profile mastery/preferences | `8606ce9a0f71825913b4906888886d28e0f3fea0` | 14/14 | `6279a666929fe71e32b3f982c91d1dac8e8fb3b1` | [Gameplay](https://github.com/CryptoDilis/Climboria/actions/runs/46549538999), [Server Authority](https://github.com/CryptoDilis/Climboria/actions/runs/46549539049), [Gateway](https://github.com/CryptoDilis/Climboria/actions/runs/46549539029), [Worker](https://github.com/CryptoDilis/Climboria/actions/runs/46549539158) |
| #1256 Repair workbench condition inspection | `bb4dc68c17f801570e3315a37ae44351123d1b17` | 14/14 | `7be9ad36fed1d055ba99d41fec73d43a5c5f1a67` | [Gameplay](https://github.com/CryptoDilis/Climboria/actions/runs/46550060945), [Validate](https://github.com/CryptoDilis/Climboria/actions/runs/46550060577), [Authority](https://github.com/CryptoDilis/Climboria/actions/runs/46550060655), [Worker](https://github.com/CryptoDilis/Climboria/actions/runs/46550060784) |

#1258 audio preferences and #1217 camp hydration also confirmed merged. #1283 keeps mastery activation gated; #1256 enables inspection, not protected repair settlement. Both merges used expected-head guards. The #1256 delta from its common ancestor with main was only Game play and Game documentation; concurrent main changes were outside those paths.

## Candidate checkpoints (not release acceptance)

- [ ] #1220 body temperature, `0d7070ab28e062579d090c55dfa2f9847307852b`, 8/8 workflows returned successful.
- [ ] #1227 combined temperature/fatigue, `4bd1619863df84df2ea649fab3ad4ef6573c0ac2`, 7/7 successful; GitHub reported non-mergeable after #1256 integration. Recheck fresh mergeability and reconcile if needed; this candidate incorporates #1220, so avoid duplicate integration.
- [ ] #1261 terrain footsteps, `b4b6f1901ad33e3eb6d167bf4da350642c75c372`, 8/8 successful.
- [ ] #1263 integrated footsteps/rain ambience, `c2a57fcbe2e4692807d3c2d1f0220bf5235aaec9`, 7/7 successful; check dependency overlap before merging. Physical-device audio remains unverified.
- [ ] Verify current main combined CI and exact public deployment parity; browser smoke on desktop and landscape touch, guest and registered hero creation, world entry, controls, chat, inventory, fishing, combat/death/respawn and reconnect persistence. Test with separate real accounts and physical mobile where required. Report unavailable tests as blocked, not passed.
- [ ] Implement registered server-ticked fishing from authoritative terrain/grounded state and trusted elapsed time, durable one-time settlement and replay protection, then actual mastery progression and legitimate material acquisition. Do not trust client presence coordinates or client catch claims for protected rewards.
- [ ] Protected repair activation needs approved policy and station authority; do not enable to meet schedule. Defer nonessential features for Public Alpha.

## Record continuity

Canonical record: [GAME_DEVELOPMENT_RECORD.md](GAME_DEVELOPMENT_RECORD.md). Its full-content GitHub connector retrieval returned zero bytes for the verified #1256 merge, so this supplemental checkpoint preserves the actual evidence without overwriting or truncating that record. Append the verified merge information there when complete source is accessible. Prior checkpoint comment: https://github.com/CryptoDilis/Climboria/pull/1259#issuecomment-7301985793. No new runtime build or live deployment verification was performed in this connector session.

## Subsequent branch reconciliation — 2026-12-01 PHT

- #1227 reconciled current main `99760f5a46d3504ab4e5875d2a892e67217ffe55` with prior tested head `4bd1619863df84df2ea649fab3ad4ef6573c0ac2`. The three affected blobs matched the common ancestor on main; exact candidate blobs were transplanted onto the current main tree. Verified comparison shows only `.github/scripts/game-smoke.mjs`, `docs/GAME_DEVELOPMENT_RECORD.md`, and `game/play.html` changed. Non-force branch update succeeded at `c4120995aaf61df51d281e81cf5ed06ad5e1776a`. GitHub reports mergeable. Fresh CI: [Gameplay](https://github.com/CryptoDilis/Climboria/actions/runs/46585147673) in progress; [Authority](https://github.com/CryptoDilis/Climboria/actions/runs/46585147734) and [Validate](https://github.com/CryptoDilis/Climboria/actions/runs/46585147705) successful. At observation 4 of 10 returned workflows passed, 6 running. Do not merge until fresh required checks pass and main compatibility is rechecked.
- #1263 combined audio candidate reconciled on top of the refreshed #1227 head. The two affected blobs matched their common ancestor on the refreshed survival branch. Exact previously tested audio blobs applied; verified comparison against refreshed #1227 shows only `docs/GAME_DEVELOPMENT_RECORD.md` and `game/play.html` changed. Non-force update succeeded at `5a12627343eb802136f60e2159b4c2c0fc5f18bf`. No fresh runs were returned at first lookup. Merge only after #1227 and fresh exact-head acceptance; verify physical-device audio separately. Avoid duplicate standalone #1220/#1261 integration.
- No unrelated source edits, no release flag changes, no production verification. Next: finish fresh CI, recheck and merge survival then audio, append exact merge evidence into canonical record, continue server-authoritative fishing, durable mastery activity and material acquisition.

## Server fishing cast foundation — 2026-12-01 PHT

#1227 and #1263 each reported 8/10 successful workflows, with Gameplay Smoke and NPC Focused Browser still running; neither merged. Latest main `9f88e56f6f234884e9283e661cd2ecd3415400a4` advanced only unrelated DEX paths relative to the reconciled base. Canonical record full source is retrievable via Git blob SHA `8c19a6c3d97ed65217978b4b24922b1cfaa7b500` (1,070,433 characters); defer append until overlapping survival/audio record changes merge.

Opened [#1317](https://github.com/CryptoDilis/Climboria/pull/1317) at `1e7256ab2077e8f8d2b30645645c118482fd014b`: isolated server-owned cast, tick and reel using trusted ground movement and registered contact/owner authority; seven unit tests and CI path filters, plus [fishing checkpoint](GAME_FISHING_AUTHORITY_CHECKPOINT.md) on that branch. No CI result yet, no production wiring, durable award or mastery credit. Next: verify CI, reviewed terrain/contact binding, authenticated scheduler, durable replay-safe inventory settlement, then mastery; keep all release gates. No unrelated edits.

## Private catch settlement — 2026-12-01 PHT

#1317 reported 3/5 successful workflows, including [Server Authority](https://github.com/CryptoDilis/Climboria/actions/runs/46586567332), with gameplay and Worker runtime in progress. #1227/#1263 remained 8/10, with browser tests in progress. [#1319](https://github.com/CryptoDilis/Climboria/pull/1319) at `d1dac10c9c7fadf29e74e050c6d190492feecf82` extends existing private personal storage with atomic one-item fishing settlement, durable replay receipt, capacity and ownership checks and six tests. Fresh CI and prerequisite #1317 merge pending. No public Worker completion provider, production fish catalog, mastery credit, or financial activation. Next: durable server completion provider, real terrain/contact binding, atomic mastery credit and public acceptance. Preserve gates and Game-only scope.

## Durable server completion bridge — 2026-12-01 PHT

[PR #1322](https://github.com/CryptoDilis/Climboria/pull/1322) at `1b48e9820c6d196fce7932ebf86d167761178447` owns server cast engine and persists one pending catch per registered account, uses server-issued unique IDs and atomically consumes pending proof with existing backpack settlement. Six integrated tests cover reconnect, capacity, rollback, wrong account and ID reuse. No fresh CI yet; production terrain/contact binding, fish catalog and public Worker route remain gated. #1227 last verified 9/10, #1263 8/10, #1317 4/5, #1319 5/6; pending browser checks, no reported failures. Next: verify and integrate prerequisites, implement mastery credit atomic with accepted catch, reviewed server movement/terrain contact binding and Public Alpha release acceptance. No financial activation or unrelated edits.

## Verified Public Alpha integration — 2026-12-01 PHT

- #1283 registered profile: exact head `8606ce9a0f71825913b4906888886d28e0f3fea0`, 14/14 returned workflows passed, merged `6279a666929fe71e32b3f982c91d1dac8e8fb3b1` ([Gameplay](https://github.com/CryptoDilis/Climboria/actions/runs/46549538999)).
- #1256 repair inspection: exact head `bb4dc68c17f801570e3315a37ae44351123d1b17`, 14/14 returned workflows passed, merged `7be9ad36fed1d055ba99d41fec73d43a5c5f1a67` ([Gameplay](https://github.com/CryptoDilis/Climboria/actions/runs/46550060945)).
- #1227 combined body temperature and fatigue: exact head `c4120995aaf61df51d281e81cf5ed06ad5e1776a`, 10/10 returned workflows passed, head-guarded merge `481c7cbc68c7d3d09a4fa32a5c76dc75fef21662` ([Gameplay](https://github.com/CryptoDilis/Climboria/actions/runs/46585147673), [NPC browser](https://github.com/CryptoDilis/Climboria/actions/runs/46585147843)). Includes #1220's temperature implementation.
- #1263 combined terrain footsteps and shelter rain ambience: exact head `5a12627343eb802136f60e2159b4c2c0fc5f18bf`, 10/10 returned workflows passed, head-guarded merge `d7d635edfe74d4efcdb6f2527d40ad04eb31bb2b` ([Gameplay](https://github.com/CryptoDilis/Climboria/actions/runs/46585279390), [NPC browser](https://github.com/CryptoDilis/Climboria/actions/runs/46585279530)). Includes #1261's footsteps implementation.
- Fishing candidates: #1317 server cast `1e7256ab2077e8f8d2b30645645c118482fd014b` 4/5, #1319 private inventory settlement `d1dac10c9c7fadf29e74e050c6d190492feecf82` 5/6, #1322 durable completion `1b48e9820c6d196fce7932ebf86d167761178447` 5/6. Gameplay Smoke still running on each at last observation. They remain unmerged, private candidates; no live registered fishing settlement or mastery activation.
- Next: verify final fishing CI and merge prerequisite chain after checking current main compatibility, couple accepted catch and mastery atomically, review terrain/contact and fish catalog, then registered server gameplay integration and Public Alpha acceptance. Physical-device audio, real-account tests and public deployment remain unverified. Preserve existing release gates, fixed CP economy and no automatic CLIMB. No unrelated source changes. Detailed supplement: [GAME_PUBLIC_ALPHA_CHECKPOINT_2026-12-01.md](GAME_PUBLIC_ALPHA_CHECKPOINT_2026-12-01.md).

## Atomic fishing mastery — 2026-12-01 PHT

[PR #1327](https://github.com/CryptoDilis/Climboria/pull/1327) head `7e1a5f14a555f99279f4d22bf5e0d9d49f2844da` implements optional verified catch mastery credit in the existing registered skill ledger, atomically with inventory receipt and durable completion consumption. Five new integration tests. Default disabled; no approved rank thresholds, live scheduler, terrain/contact or catalog binding. #1317 4/5, #1319 5/6 and #1322 5/6 returned workflows passed, gameplay still running at last check. Next: verify exact-head CI, integrate prerequisite chain and bind reviewed terrain, authenticated gameplay and item catalog; keep financial and production gates. No unrelated edits.
