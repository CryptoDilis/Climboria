# CLIMB V4 production acceptance index

2026-12-09 PHT. Scope: Base V4 only. TESTNET_NO_GO / MAINNET_NO_GO. This index consolidates existing requirements and records their dependencies; it is not an executable deployment plan, a new policy decision, or a substitute for independent assurance.

## Evidence baseline

Latest verified documentation head ab87ea0ef015d7ac289d3551a42ec2b78df5e291, [CI 48218526025](https://github.com/CryptoDilis/Climboria/actions/runs/48218526025), job 148012427627 SUCCESS. Actual logs confirm 479 Foundry cases across 54 suites and 64 signed evidence cases (28+20+8+8), zero failed/skipped in these suites. New archive metadata: 16244642845 combined governance, 16244572970 successor provenance, 16244033652 genesis tests, 16243709109 reproducible artifacts; not downloaded in this checkpoint.

Retain the separately verified [SR-01 freeze](COMPACT_SUCCESSOR_ADVERSARIAL_REVIEW_PACKET.md), code head 53ede66bfa4197b8242648f53be54a86266a2b9b / CI 48133618668. Its 219 synthetic receipts and archive checks are local evidence. [Separate archive signature check](https://github.com/CryptoDilis/Climboria/pull/1370#issuecomment-7527957398) is implementation-level integrity evidence, not an independent human review. PR #1370 is draft, unmerged, mergeable at inspection; review list empty.

## Open requirements and evidence owners

All twelve rows remain OPEN. Responsible roles are proposed categories, not assigned or verified identities. Dependencies identify related evidence, not authority to proceed. A requirement with pre- and post-release evidence cannot be fully closed by a pre-release decision.

| Existing ID | Acceptance record | Remaining evidence responsibility |
|---|---|---|
| A6 | [Economics](V4_ECONOMICS_PRODUCTION_ACCEPTANCE.md) | Owner decisions on actual terms and beneficiaries; separate review and authenticated production manifest |
| A7 | [Fee burn boundary](V4_ECONOMICS_PRODUCTION_ACCEPTANCE.md) | Explicit owner decision; no automatic marketplace-fee burn in the meantime |
| B29 | [Migration acceptance](https://github.com/CryptoDilis/Climboria/pull/1370#issuecomment-7528002780) | Independently authenticated history and eligibility, approved claims/appeals policy, actual witnesses |
| B30 | [Custody acceptance](https://github.com/CryptoDilis/Climboria/pull/1370#issuecomment-7527359793) | Actual accountable custody roles, control and recovery evidence, independent verification |
| B31 | [Frozen review packet](COMPACT_SUCCESSOR_ADVERSARIAL_REVIEW_PACKET.md) | Independent reviewer findings tied to exact candidate, remediation and re-review |
| C6 | [Liquidity acceptance](V4_LIQUIDITY_PRODUCTION_ACCEPTANCE.md) | Independently verified provider and reviewed custody architecture; actual lock evidence when applicable |
| C7 | [Liquidity acceptance](V4_LIQUIDITY_PRODUCTION_ACCEPTANCE.md) | Owner-approved market/calendar/funding terms and verified funding, no actual LP assumed |
| D1 | [Transaction qualification](SUCCESSOR_TRANSACTION_QUALIFICATION.md), [local gas inventory](https://github.com/CryptoDilis/Climboria/pull/1370#issuecomment-7527428865) | Independently verified network constraints, production-specific manifest/build, monitoring and recovery acceptance |
| D2 | [Consolidated checklist](BASE_V4_DEVELOPMENT_CHECKLIST.md) | Verified DEX readiness, appropriate actual funding and explicit owner authorization |
| D3 | [Consolidated checklist](BASE_V4_DEVELOPMENT_CHECKLIST.md) | Separate Sepolia decision and subsequent verified deployment evidence, if ever authorized |
| D4 | [Consolidated checklist](BASE_V4_DEVELOPMENT_CHECKLIST.md) | Separate Mainnet decision and subsequent verified deployment evidence, if ever authorized |
| D5 | [Consolidated checklist](BASE_V4_DEVELOPMENT_CHECKLIST.md) | Finalized actual contract identity and approved official metadata/transparency after release |

## Acceptance order and stop conditions

1. Gather actual owner-approved policy, independent custody, migration and liquidity evidence in parallel. Preserve local-only restrictions and existing economic decisions.
2. Obtain independently sourced, dated network/provider constraints and reviewed production-specific candidate evidence. Do not infer network limits from local gas measurements. No web verification available in this checkpoint.
3. Independent review must identify exact candidate, scope, findings, unresolved risk and remediation verification. A change to reviewed code, configuration or material trust assumptions requires reassessment. Self-review and CI are not substitutes.
4. Record separate pre-release readiness decisions and explicit authorization for the applicable network only after all applicable preconditions are evidenced. A testnet decision is not a mainnet decision. No authorization is given here.
5. Keep actual deployment verification, actual lock/funding evidence where applicable, and finalized metadata/transparency as subsequent evidence. Do not make future on-chain observations prerequisites for an already completed historical local test, or claim those observations before they exist.

If evidence is missing, contradictory, stale or unverified, keep the applicable requirement OPEN and retain NO-GO. No presumed waiver, no release from a percentage or green CI, no automatic progression between networks.

## Evidence intake record

For each future acceptance decision record existing requirement ID, exact candidate and network scope, dated source references and digests where appropriate, responsible decision maker, independent verifier, decision, exceptions or deviations, and required re-review. Store only approved public or redacted references in GitHub; never record secrets, private keys, seed phrases, backup contents, sensitive personal records or real asset signatures in this index. No actual decision maker assigned by this document.

Current grouped checklist is 40/52 (5/7 A, 28/31 B, 7/9 C, 0/5 D). Historical 57/89 remains unreconciled; do not invent missing historical rows. This index introduces no new completed requirements. No canonical contract/pin changes, funds, merge, public deployment or other workstream changes.
