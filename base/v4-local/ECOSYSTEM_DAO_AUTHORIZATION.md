# V4 ecosystem and DAO authorization — local design checkpoint
2026-11-28 UTC. TESTNET_NO_GO / MAINNET_NO_GO.

## Verified predecessor
#1155 exact head ad57d5451157f95de075fb3f7d4360821b416d82; native CI 46151156436 / job 140997881308: 77/77, 8 suites, 9 x 256 fuzz runs, size build passed. Factory runtime/initcode 19588/46752, leaving 4988/2400 bytes. Guard 16791/17650, helper 13983/14015. Avoid embedding new creation bytecode in this factory until a separately reviewed architecture is available.

## Ecosystem / Dev (159999999840000 raw)
Isolated accounting-only milestone primitive: separate synthetic reviewer and controller, exact request digest scoped to chain and contract, 48h from reviewer approval, exclusive deadline, single-use milestone/evidence, terminal exact-approval cancellation and finite allocation. Per-milestone cap is configurable only at construction; 10% in tests is a conservative synthetic fixture, not an approved production cap. No payment, token custody, Safe integration or genesis changes. Controller-provided current epoch/context are NOT independent authentication; eventual guard must validate them against live state and enforce its own signed 48h execution delay. Reviewer address alone does not establish real-world independence or truth of evidence. Shared registry, recipient exclusion, role changes, cancellation ordering, alternate request reapproval, evidence canonicalization and actual payment atomicity must be evaluated before integration. No reserved funds released.

## Treasury / DAO (106666666560000 raw)
Keep sealed; do not substitute an administrator approval or arbitrary vote receipt for governance. Proposed integration requires an independently verified vote source, snapshot-based voting power and defined eligibility, quorum, threshold, delegation and anti-replay. Bind vote to chain, exact governor and token, unique proposal ID, recipient, raw amount, evidence and action digest. Only finalized successful vote plus separate current Safe quorum, signed window, approved delay and recipient context may authorize execution; cancelled/defeated/expired/consumed votes must fail closed. No bootstrap spending bypass. No production parameters inferred. Voting implementation remains pending policy and source selection.

## Next
Inspect exact candidate CI and sizes (expected 86 tests, 10 x 256 fuzz runs); expand lifecycle and fault regressions as needed. Then design actual vote verification, separately staged independently pinned deployment helpers and full role/registry integration. No public deployment, actual funds, merges, V3 or other workstreams changed.
