# V4 liquidity production acceptance worksheet

2026-12-09 PHT. C6/C7 remain OPEN. TESTNET_NO_GO / MAINNET_NO_GO. This is an evidence intake and decision record, not a provider selection, financial recommendation, executable transaction plan, or approval.

## Verified scope

Latest repository head before this documentation: 78edca23c80d7f7fa6ea51cc950483e01c62780e, CI [48136437019](https://github.com/CryptoDilis/Climboria/actions/runs/48136437019) SUCCESS, 479 Foundry and 64 signed evidence tests. Earlier isolated mock liquidity freeze #1314 at 0c60fd9a418f65d3739a70c8a7053b9324434490 / CI 46585472142. See [liquidity review packet](LIQUIDITY_ADVERSARIAL_REVIEW_PACKET.md). The mock tests establish local accounting and lifecycle behaviors only; no real AMM or locker is qualified. Canonical reserve 4 remains sealed.

The [owner policy](../CLIMB_BASE_TOKENOMICS_V4_POLICY.md) reserves 20% = 177,777,777.600000 CLIMB (177777777600000 raw units at six decimals). This is a ceiling, not funded liquidity, a valuation or a committed initial deposit. LP ownership is locked, not burned. Initial term 36 months from TGE/listing; exact anchor and later-tranche treatment undecided. Migration-only exception requires multisig, public notice, at least 14-day delay and preserved restricted custody. After term no automatic team withdrawal. No bridge approved.

## C6: custody architecture acceptance

Every row is OPEN for production. Do not use the local mock result or provider marketing as closure evidence.

| Subgate | Required evidence | Rejection condition |
|---|---|---|
| C6.1 Provider and network | Dated official documentation, actual chain support, exact contract and factory identity, independently reviewed source/build provenance | Unsupported or unverifiable deployment |
| C6.2 Authority and changes | Independently verified admin, upgrade and custody powers, applicable implementation identity and review/change policy | Unresolved control or unreviewed changes |
| C6.3 Ownership and lock | Exact position identity, beneficiary, lock record, custody and expiry observed at a finalized block through independent sources | Missing, inconsistent or nonfinal evidence |
| C6.4 Migration continuity | Reviewed provider capabilities, original term preservation, restricted destination, approved notice and rollback evidence | Provider cannot maintain custody or term; retain existing lock |
| C6.5 Fees and position policy | Approved fee recipient and position-management scope, independent evidence of principal protection | Undefined or unreviewed authority |
| C6.6 Assurance | Exact reviewed adapter and chain-specific candidate; independent findings and remediation; signed acceptance by accountable roles | Mock-only evidence or self-approval |

### V2 versus V3 decision boundary

| Question | V2 fungible LP | V3 concentrated-liquidity NFT |
|---|---|---|
| What is locked? | Exact LP token quantity and individual lock entitlement | Exact NFT position ID and corresponding custody/lock record |
| What must reconcile? | Pair identity, recorded position quantity, actual backing/locker obligations | Position manager, pool identity, fee tier, liquidity and range, custody rights |
| What must be decided? | Fee treatment and lock-compatible migration | Fee collection, range management and position replacement under lock constraints |

Neither option is selected. Do not assume features or costs of any named locker. If an approved provider cannot meet required continuity, no migration exception is permitted. Sources: [provider admission](V4_LIQUIDITY_PROVIDER_ADMISSION_LOCAL.md), [local work package](V4_LIQUIDITY_LOCK_LOCAL_WORK_PACKAGE.md).

## C7: funding and policy acceptance

| Subgate | Required owner-approved evidence |
|---|---|
| C7.1 Initial funding | Actual quote asset identity, decimals, source and budget; approved CLIMB tranche within reserved ceiling |
| C7.2 Market policy | Approved DEX/pool type, initial price or range policy and reviewed slippage/price protection |
| C7.3 Calendar | Exact TGE/listing anchor, actual calendar expiry, later tranche treatment and migration window |
| C7.4 Renewal | Approved post-term auto-renew or DAO re-lock procedure, preserving restricted custody |
| C7.5 Custody and authorization | Accountable independent signers, funding approval, reviewed release manifest, actual DEX readiness and separate network decisions |

All OPEN. The mock equal-raw-unit pairing, 1080-day term, seven-day execution window and one-shot funding are local assumptions, not owner-approved production defaults. Do not assume equal raw units imply equal value. No pricing estimate or funding assertion is made here.

## Evidence recording and decision

For each subgate retain the exact candidate commit, dated evidence reference/digest, provenance, responsible decision maker, independent verification reference, explicit decision and remaining deviations. Retain unresolved items as OPEN. Record public references only; never place private keys, seeds, backup material or sensitive custody records in the repository. Current web verification unavailable, so no provider capability, actual funding or current Base constraints are established.

This worksheet does not close C6/C7 or add new completed checklist rows. No canonical source/pin change, real funds, public deployment, merge or unrelated work. Next obtain independently verified provider and network evidence and approved funding/calendar policy, then separately review any proposed implementation. Preserve the frozen local candidates.
