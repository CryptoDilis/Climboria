# V4 economics production acceptance — A6/A7

2026-12-09 PHT. Both grouped requirements remain OPEN. TESTNET_NO_GO / MAINNET_NO_GO. This is a policy reconciliation and acceptance record, not new owner approval or deployment authority.

## Verified arithmetic and policy sources

Exact previous head da55a61064c9805549c8844ab44f83e2c8b2e8ca, CI [48138927128](https://github.com/CryptoDilis/Climboria/actions/runs/48138927128), job 147734879913 SUCCESS. Actual logs: 479 Foundry tests across 54 suites and 28+20+8+8 =64 signed evidence tests, zero failed/skipped in these suites. Independently summed the eight raw allocation rows in [owner policy](../CLIMB_BASE_TOKENOMICS_V4_POLICY.md) with exact integer arithmetic: 888888888000000 raw, six decimals. Community sub-pools sum to 266666666400000 raw; marketing direct 3111111108000 plus restricted 59111111052000 equals 62222222160000 raw. These arithmetic checks do not authenticate production beneficiaries or economic feasibility.

| Allocation | Raw units | Recorded policy |
|---|---:|---|
| Community/rewards | 266666666400000 | 48 months, no automatic gameplay CLIMB |
| Liquidity | 177777777600000 | Restricted ceiling, 36-month LP lock policy |
| Ecosystem/dev | 159999999840000 | Milestone-based releases |
| Treasury/DAO | 106666666560000 | Vote and multisig before spending |
| Team/founder | 88888888800000 | 12-month cliff then 36-month linear vest |
| Marketing | 62222222160000 | Regular 5% monthly cap; direct TGE tranche counted in first month |
| Advisors/partners | 17777777760000 | 12-month cliff then 36-month linear vest |
| Legacy | 8888888880000 | Verified eligible prior holders only |

## A6 production settings and evidence

All rows below OPEN. No synthetic defaults promoted to production policy.

| Subgate | Existing direction/local interpretation | Required owner-approved and reviewed evidence |
|---|---|---|
| A6.1 Calendar | Community 48 months; team/advisors cliff then linear; local 30-day periods and 360/1080-day vesting | Actual TGE anchor, calendar convention, exact boundary treatment and release schedule |
| A6.2 Beneficiaries | Local fixed nonredirectable beneficiaries | Actual addresses/splits, custody, role conflicts, recovery/revocability/transferability decision |
| A6.3 Community | Staking 12%, tournaments 8%, incentives 6%, future programs 4%; no automatic gameplay payouts | Eligibility, finite reward formula, claim windows, anti-abuse, review and program approval; future reserve remains closed |
| A6.4 Marketing | 3111111108000 raw regular cap; direct initial tranche counts once; up to two months rollover; exceptions need multisig, public justification and at least seven-day delay | Exact rollover/expiry convention, exception ceiling/frequency, approved destination/evidence rules and validated dedicated marketing address |
| A6.5 Milestones | No lump sum; local caps and reviewer are synthetic | Actual milestone criteria, per-action limits, independent evidence and approved recipient policy |
| A6.6 DAO | Vote and multisig; immutable 40/35/25 fixture electorate and fixture thresholds are not production policy | Actual voting source, eligibility, delegation, quorum, threshold, timelock, lifecycle and execution binding |
| A6.7 Release manifest | Local conservation, burn-aware and policy regressions | Exact production terms, independently authenticated roles, approved manifest, review and chain-specific qualification |

Sources: [policy reconciliation](V4_POLICY_RECONCILIATION_LOCAL.md), [vesting](INTEGRATED_VESTING_LOCAL.md), [staking](CANONICAL_STAKING_LOCAL.md), [DAO](DAO_VOTE_LOCAL.md), [milestone and DAO authorization](ECOSYSTEM_DAO_AUTHORIZATION.md), [compact review freeze](COMPACT_SUCCESSOR_ADVERSARIAL_REVIEW_PACKET.md). These older records describe specific historical candidates, not a single interchangeable implementation. Latest compact local review evidence supersedes earlier pending local test status only.

## A7 fee-burning decision boundary

Holder-only burn is locally tested; automatic marketplace-fee burn is not approved. Preserve the recorded marketplace split of 1% Reward Vault and 1% Treasury Vault, CP-only ordinary gameplay, player-funded CLIMB KOS and no new mint. An additional fee-burning mechanism requires explicit separate owner policy, economic and accounting review and exact implementation qualification. Until then A7 remains OPEN; no fee deduction or unrelated workstream change is authorized.

## Closure and next action

For each open item retain dated owner decision, exact policy terms, independently checked evidence reference and reviewed implementation/manifest identity. Do not infer actual beneficiaries, signer keys, prices, funds or public network readiness from fixture records. No live funds, canonical changes, merge, deployment or other workstreams. Historical 57/89 remains unreconciled; grouped 40/52 unchanged. Next obtain actual policy decisions and independent assurance; retain all release gates.
