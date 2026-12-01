# CLIMB Base V4 — consolidated development checklist
Updated 2026-12-01 PHT. Scope: Base token and associated local security/custody development only. **TESTNET_NO_GO / MAINNET_NO_GO.** This is a living checklist: every subsequent checkpoint must update completed changes, precise commit/PR/CI evidence, unresolved blockers and exact next work. A checkmark means the specified local scope is verified, NOT independently audited, merged, deployed, or production-ready. Pending candidates do not count as verified.

## A. Token genesis and economy
- [x] Owner V4 supply/allocation reconciliation: 888,888,888 CLIMB, six decimals, eight allocation categories, 11 reserves plus direct marketing tranche. #1298, CI 46552954918.
- [x] Exact local modular genesis and pinned constructor provenance; no public mint; burn-aware candidate #1300 CI 46554402109.
- [x] Holder-only burn, cumulative burn accounting, atomic Safe enable and compatible legacy reserve; #1303 CI 46561223408, #1304 CI 46567815564.
- [x] Local closed future community and liquidity reserves; no automatic gameplay CLIMB; CP policy preserved. See V4_POLICY_RECONCILIATION_LOCAL.md.
- [x] Local vesting, canonical staking, bounded community/marketing distributions, milestone and DAO payment paths, integrated regression evidence #1295 and #1304.
- [ ] Production vesting calendar/beneficiaries, program eligibility, marketing exception limits and actual governance/electorate decisions.
- [ ] Fee-based burning policy (not approved; no automatic deduction from marketplace fee split).

## B. Governance, migration and security
- [x] Local actual 3-of-5 Safe, exact selector and runtime checks, module/fallback denial, delayed owner rotation, epoch-bound execution.
- [x] Witness attestation and unanimous signatures, direct witness economic role separation, staking and expense exclusion, replay/expiry protection; #1294 CI 46551999074, #1295 CI 46552369951.
- [x] Burn-aware source/claim composition: synthetic Ed25519 fenced proof and actual local Safe; exact Merkle claims and supply conservation. #1304 CI 46567815564; frozen SHA e5b1fb8804d0eea26a2a3027c5b94b2a86f4d98b.
- [x] Frozen independent-review packet prepared (#1305 CI 46576110620), not independent approval.
- [ ] Resolve prebinding transfer grief and atomic deployment/bootstrap; controller initcode headroom 616 bytes including args at #1304.
- [ ] Independently authenticate actual source announcement/cutoff, finalized history, holder entitlement, destination ownership, claims and appeals. No actual holder data or signatures collected.
- [ ] Independent owner/witness custody, signer loss/recovery, conflict/beneficial ownership and journal durability; real approvals not established by distinct fixture keys.
- [ ] Fresh independent adversarial review of exact final candidate; separate testnet/mainnet decision, no bypass.

## C. Liquidity
- [x] Exact 20% genesis allocation (177,777,777.6 CLIMB), canonical reserve 4 sealed.
- [x] Accounting-only model for reviewed lock, 14-day notice, cancellation, replay/expiry and nondecreasing lock; #1306 CI 46583018446, 349 Solidity, 68 compiler entries.
- [x] Actual local Safe with mock pair/receipt custody, separate reviewer, bounded funding, notice, re-lock and rollback; #1308 CI 46584124198, exact SHA ff6715a0c8bf89c98bb9755f89baedbb3e5a28f1, 356 default Solidity + six nested + 48 Python + 49 Node (459 counted cases), 20x256 fuzz, 69 compiler entries.
- [ ] Donation-aware principal migration (#1310 SHA a5226d2fbfe1639f6f175c8e4f05e081d761c590, CI 46584576528 FAILED: 366/367 passed, donation test used prank before nextPair getter, consuming prank). Corrected in this child branch, not yet verified.
- [ ] Permanent reviewer revocation of funding, migration and re-lock approval digests; fresh delay after cancellation/new terms, old pre-signed Safe action denial. New isolated V4RevocableLiquiditySafeLocal and 13 additional tests committed; fresh CI required.
- [ ] Actual asset custody architecture: reviewed provider/adapter for chosen V2 LP or V3 NFT position, no arbitrary approval or principal exit, independently verified lock and re-lock proof, fees and range policy.
- [ ] Actual quote funding, price/slippage, pool/provider selection, time anchor and later-tranche policy, post-term renewal/DAO re-lock. Local assumptions only: 1080-day term, 14-day notice, 7-day execution window, one-shot equal raw-unit mock pairing, no surplus sweep. No actual LP created.

## D. Release gates
- [ ] Production-specific bytecode/manifest, chain configuration, deployment plan and independent review, actual operational custody and monitoring.
- [ ] Owner authorization, verified DEX readiness and production funding; preserve CP-only gameplay and unrelated workstreams.
- [ ] Base Sepolia GO decision and deployment verification.
- [ ] Base Mainnet GO decision and deployment verification.
- [ ] Official token metadata/CA/logo and finalized on-chain transparency after actual release; no current live-token claims.

## Latest checkpoint and exact next tasks
Last complete verified checkpoint #1308; #1310 failed test above. New branch security/base-v4-liquidity-review-revocation-local fixes both donation test fixtures (cache destination before prank), stages revocation candidate, and updates CI count to 380 default Solidity + six nested, 48 Python, 49 Node (483 counted cases), 20x256, 71 artifacts. These are TARGETS, not passing results.
1. Verify new exact-head CI; inspect failed cases, correct and rerun, confirm 380 Solidity and two identical compiler captures. Record PR/SHA/run/job and measured runtime/initcode size. Do not merge a failed ancestor.
2. Verify review revocation, donation surplus/deficit behavior and replay/epoch rollback; adversarially test remaining mock custody assumptions (reviewer availability, actual backing and malicious/nonstandard token behavior).
3. Freeze local liquidity review packet, map provider-specific real custody requirements, verify independent locker evidence and quote funding without enabling pool 4.
4. Resolve external decisions and security blockers in sections A–D before any public deployment.
No deployment, funds, merge, or changes to Game, DEX, Swap, Launchpad or ClimbX.
