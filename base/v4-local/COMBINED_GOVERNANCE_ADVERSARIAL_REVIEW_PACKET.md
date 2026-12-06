# CLIMB Base V4 — combined governance successor independent review packet

Prepared 2026-12-06 PHT. **TESTNET_NO_GO / MAINNET_NO_GO.** This is a frozen local experiment review request, not a deployment proposal, independent audit, release vote, or canonical admission change.

## 1. Review anchors

- Repository CryptoDilis/Climboria, open PR [#1370](https://github.com/CryptoDilis/Climboria/pull/1370).
- Verified combined execution head [2ef2850cd8c101d780a33100fd2a479e3f243461](https://github.com/CryptoDilis/Climboria/commit/2ef2850cd8c101d780a33100fd2a479e3f243461), CI [47653393811](https://github.com/CryptoDilis/Climboria/actions/runs/47653393811), job 146094262384.
- Verified initial signed V6 head [bc6b0902766eefb4489d6264529faa3ddba146a8](https://github.com/CryptoDilis/Climboria/commit/bc6b0902766eefb4489d6264529faa3ddba146a8), CI [47653852558](https://github.com/CryptoDilis/Climboria/actions/runs/47653852558); recorded merge checkout 5bc1409daeb12cf90fd789e767df61c3ea759b9d. This head is the frozen review baseline.
- Subsequent offline Keccak verification candidate [a6fbbb9f8c37ada7ff0f358dcc69dcf6c17820f6](https://github.com/CryptoDilis/Climboria/commit/a6fbbb9f8c37ada7ff0f358dcc69dcf6c17820f6), CI [47654373259](https://github.com/CryptoDilis/Climboria/actions/runs/47654373259) pending at preparation. Review this delta separately; do not conflate it with the green baseline.
- Download workflow artifacts from the corresponding verified runs: v4-local-successor-provenance-experiment, v4-local-combined-governance-experiment, v4-local-reproducible-artifacts, v4-local-genesis-tests. Review exact source at the recorded checkout; do not substitute branch tip. CI synthetic keys are not independent reviewers.

## 2. Exact review scope

Inspect these paths under base/v4-local:
- src/V4GovernancePaymentLocal.sol, V4MilestoneLocal.sol, V4DaoAuthorizationLocal.sol, V4SharedEvidenceLocal.sol, V4DistributionLocal.sol
- src/V4ModularFactoriesLocal.sol, V4TransferGatedModularGenesisLocal.sol, V4TransferGatedSafeLocal.sol
- test/V4GovernanceSpecializationIsolation.t.sol, test/V4SpecializedGovernanceFactoryExperiment.t.sol
- scripts/fixtures/V4SplitProvenanceExperiment.sol.template
- scripts/successor_combined_governance_experiment.py, successor_split_provenance_experiment.py, successor_local_receipts.py, consent_controller_size_experiment.py
- scripts/successor_signed_evidence.mjs and successor_signed_evidence.test.mjs
- Delta only: scripts/local_evidence_keccak.mjs and associated verifier, runner and tests at the later candidate head.
- .github/workflows/climb-base-v4-local.yml at repository root.

Generate candidate token and split stage only through the documented local runner. Canonical source and pins remain unchanged. No real keys, funds, holder data or public RPC transactions are needed.

## 3. Verified baseline observations

| Metric | Result |
|---|---:|
| Foundry | 473 passed, zero failed/skipped |
| Signed V6 tests | 23 passed |
| Total local receipts across experiments | 72 |
| Combined receipts / expected reverts | 16 / 4 |
| Original construction gas | 17,071,021 |
| Split-only construction gas | 16,515,434 |
| Combined construction gas | 14,743,036 |
| Combined finalization gas | 775,862 |
| Combined construction plus finalization | 15,518,898 |
| Construction gas reduction | 2,327,985 |
| Margin below illustrative target 15,252,014 | 508,978 |

These are local synthetic measurements, not a verified public Base cap, gas forecast, fee estimate or authorization. The full candidate remains unbound and transfers remain gated; actual Safe binding of this alternate stage is deliberately rejected.

Recorded local identities (not public contract addresses):
- alternate factory runtime Keccak: 0x2731239d6b6ed3c0d62c4ea1ae973873f51309a3f35def704e5cc8976f4220e0
- stage runtime Keccak: 0x7e93b1e9ff2224a09db92220d2c8845325d5863a590c8403eea0b47db9fd2e6e
- token runtime Keccak: 0x2a49d2878eddbc4d35fc2da4e5e35d7192d9aac0787f870e61ba73a9d3aa149f
- manifest: 0x86f3b40dd322f45da47262017d160bbea53b9534150bf27ae271d951af347eec
- record: 0xd35750b8e49826280feca8bad5f72e55fee9482fde000c8ea97178276ddb7eab
- combined receipts SHA-256: 66b3e0de40207904802df90d1a1dbb6904922d7dccc68a22577801cbd5a3b92f

## 4. Adversarial review questions

1. Does fixed-role specialization preserve all canonical policy, authorization, state transition, revert, event, replay, balance and reentrancy behavior? Search for behavior outside covered fixtures and for divergence between compile-screen generated sources and test contracts.
2. Can constructor-only delegatecall be used in an unexpected context? Is each factory/reserve identity authenticated independently of caller-selected values and immutable substitution? Inspect metadata and compiler settings, not merely ABI equality.
3. Can permissionless split construction/finalization strand funds or create a preemption, timestamp, replay, partial state or unrecorded provenance path? Check full issuance, 11 reserves and direct marketing allocation, no post-genesis mint, gated transfer/allowance spend, burn and custody invariants.
4. Can an alternate stage/token/factory be admitted by existing guard or accidentally enabled before binding? Reproduce rejection under valid synthetic Safe signatures. A later successor must be designed and reviewed separately, never relax canonical checks.
5. Can policy, controller, token, registry, vote source or evidence identity change after binding? Examine stale epoch/context, reviewer/voter eligibility, bidirectional evidence replay, transfer failure and reentrancy.
6. Can the signed package be forged by re-signing inconsistent receipts, altering runtime identity, swapping file order, changing checkout, mixing fixture observations, or manipulating gas arithmetic? Test exact schemas, externally pinned ID/keys and missing data. Evaluate independent Keccak delta against reference vectors and boundary cases; inspect denial-of-service from oversized input. Synthetic unanimity is not independent approval.
7. Can gas improvements be reproduced with clean builds and a fresh local node? Separate construction, finalization, bootstrap and future binding costs. Identify unknown public network rules and calldata costs without inferring them from local gas.
8. Identify all missing operational custody, independent review, holder/source eligibility, liquidity provider and public-chain prerequisites. Do not recommend public deployment from this packet alone.

## 5. Required reviewer output

For each finding: severity (critical/high/medium/low/informational), exact frozen checkout and file/line, affected invariant, reproducible local test or reasoning, impact, remediation, residual risk. Distinguish confirmed defect, unverified hypothesis and design limitation. Record which artifacts and tests were actually inspected and executed, and any unavailable evidence.

Return separate decisions: local experiment integrity, suitability to begin isolated successor admission design, Base Sepolia readiness, Base Mainnet readiness. Default unresolved decisions to NO-GO; no reviewer may authorize live custody or waive external gates via this packet. Report even if no findings; absence of findings is not proof of safety.

## 6. Admission gate (not implemented by this packet)

Before any alternate stage can bind: separately approved exact successor identity and guard/verifier design; immutable factory/token/reserve identity checks; exact plan, record and state reconstruction; actual Safe owner consent/quorum, witness and policy binding; atomic enable and negative regression suite; clean-build and fresh-node receipt reproduction; independent adversarial review of exact candidate; independently verified chain-specific configuration and gas constraints; actual custody, source, holder, liquidity and owner release approvals. Canonical admission remains fail-closed and reserves sealed.
