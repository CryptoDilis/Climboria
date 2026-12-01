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
- [ ] Prebinding transfer grief: two actual Safe baseline regressions and isolated one-shot transfer-gated genesis/provenance candidate committed; initial compiler failure repaired, CI re-verification pending, actual Safe integration and atomic deployment still unresolved. Controller initcode headroom 616 bytes including args at #1304.
- [ ] Independently authenticate actual source announcement/cutoff, finalized history, holder entitlement, destination ownership, claims and appeals. No actual holder data or signatures collected.
- [ ] Independent owner/witness custody, signer loss/recovery, conflict/beneficial ownership and journal durability; real approvals not established by distinct fixture keys.
- [ ] Fresh independent adversarial review of exact final candidate; separate testnet/mainnet decision, no bypass.

## C. Liquidity
- [x] Exact 20% genesis allocation (177,777,777.6 CLIMB), canonical reserve 4 sealed.
- [x] Accounting-only model for reviewed lock, 14-day notice, cancellation, replay/expiry and nondecreasing lock; #1306 CI 46583018446, 349 Solidity, 68 compiler entries.
- [x] Actual local Safe with mock pair/receipt custody, separate reviewer, bounded funding, notice, re-lock and rollback; #1308 CI 46584124198, exact SHA ff6715a0c8bf89c98bb9755f89baedbb3e5a28f1, 356 default Solidity + six nested + 48 Python + 49 Node (459 counted cases), 20x256 fuzz, 69 compiler entries.
- [x] Donation-aware principal migration: #1310 failed 366/367; corrected fixture verified in #1312 retry CI 46585078977 and #1314 CI 46585472142.
- [x] Permanent reviewer revocation of exact funding, migration and re-lock digests; fresh delay, old pre-signed transaction denial. #1312 retry and #1314 CI verified.
- [ ] Actual asset custody architecture: reviewed provider/adapter for chosen V2 LP or V3 NFT position, no arbitrary approval or principal exit, independently verified lock and re-lock proof, fees and range policy.
- [ ] Actual quote funding, price/slippage, pool/provider selection, time anchor and later-tranche policy, post-term renewal/DAO re-lock. Local assumptions only: 1080-day term, 14-day notice, 7-day execution window, one-shot equal raw-unit mock pairing, no surplus sweep. No actual LP created.

- [x] Adversarial false/phantom transfer and identical revoked digest tests verified: #1314 CI 46585472142.
- [x] Frozen local liquidity review packet and provider admission requirements prepared in this documentation checkpoint; not an independent audit.

## D. Release gates
- [ ] Production-specific bytecode/manifest, chain configuration, deployment plan and independent review, actual operational custody and monitoring.
- [ ] Owner authorization, verified DEX readiness and production funding; preserve CP-only gameplay and unrelated workstreams.
- [ ] Base Sepolia GO decision and deployment verification.
- [ ] Base Mainnet GO decision and deployment verification.
- [ ] Official token metadata/CA/logo and finalized on-chain transparency after actual release; no current live-token claims.

## Latest checkpoint and exact next tasks
#1316 documentation CI 46586503355 SUCCESS. Last verified code #1314, 486 counted cases, 71 artifacts. Current transfer-gate candidate targets 391 default Solidity + six nested + 48 Python + 49 Node (494 counted cases), 20x256 and 73 compiler entries; fresh CI pending.
1. Verify exact candidate CI, baseline prebinding denial and gate tests; record new provenance hash and size.
2. Pin exact stage runtime and integrate actual Safe bind/enable, preserve witness authority and exact genesis; recheck size limits and end-to-end legacy settlement. Do not describe staged gate as fully atomic deployment.
3. Obtain actual provider evidence, independent custody and approved funding before any real LP work.
4. Resolve all remaining release gates. No deployment, funds, merge or unrelated changes.

### Adversarial transfer regressions and CI recovery — 2026-12-01 PHT
#1312 head `b7c9b75dbd36a17fcc7e31f32701d9bfae395ac2`, [CI 46585078977](https://github.com/CryptoDilis/Climboria/actions/runs/46585078977), initial job 142428875980 FAILED during Foundry v1.5.0 attestation download (HTTP 618); no contract tests executed. Requested retry of failed job without changing version or attestation checks; retry job 142429440441 passed installer and dependency stages, final outcome pending at this checkpoint. Added three actual local Safe regression cases: false-return and true-without-transfer quote funding must roll back balances/allowance/nonce/evidence; phantom second migration transfer must roll back principal, receipt retirement and donations; revoked funding digest cannot be reapproved or rescheduled with identical signed terms. Mocked call responses exercise failure handling, not a real token/provider audit. No new contract or custody changes. Target 383 default Solidity + six nested Forge + 48 Python + 49 Node (486 counted cases), 20x256 fuzz, 71 artifacts; fresh CI required. Revocation is digest-specific, not global evidence invalidation, and remains subject to transaction ordering and reviewer availability. Next: verify retry and new exact-head CI, repair failures (including size constraints), freeze local liquidity review packet, then specify separately reviewed actual LP custody/provider verification and funding. Canonical pool 4 remains sealed; no funds, deployment, merge or unrelated changes. TESTNET_NO_GO / MAINNET_NO_GO.

### Verified liquidity review freeze — 2026-12-01 PHT
#1312 head `b7c9b75dbd36a17fcc7e31f32701d9bfae395ac2` retry [46585078977](https://github.com/CryptoDilis/Climboria/actions/runs/46585078977), job 142429440441 SUCCESS (380 Solidity, 71 artifacts). #1314 frozen head `0c60fd9a418f65d3739a70c8a7053b9324434490`, [46585472142](https://github.com/CryptoDilis/Climboria/actions/runs/46585472142), job 142430183032 SUCCESS; 383 default Solidity + six nested, 48 Python, 49 Node (486 counted cases), twenty x256 and 71 compiler entries reproduced twice. Artifacts 15455664718 / 15456398017. Both donation tests, three revocation tests and three adversarial tests passed. V4RevocableLiquiditySafeLocal runtime 23569 bytes; creation 34475 + 192 args = 34667 bytes. [Frozen liquidity review](LIQUIDITY_ADVERSARIAL_REVIEW_PACKET.md) and [provider admission requirements](V4_LIQUIDITY_PROVIDER_ADMISSION_LOCAL.md) added. No independent audit or provider verification. Next independent local task: characterize canonical genesis prebinding transfer grief and atomic bootstrap. Provider selection, actual quote funding, operational custody and independent review remain externally blocked; pool 4 stays sealed. No real funds, deployment, merge or unrelated work. TESTNET_NO_GO / MAINNET_NO_GO.

### Genesis prebinding transfer gate candidate — 2026-12-01 PHT
#1316 documentation head `1c241b0a5dde287d6ebe4e1ed7262469c9c56ba7` [CI 46586503355](https://github.com/CryptoDilis/Climboria/actions/runs/46586503355) SUCCESS; #1314 remains last verified code baseline. Source inspection shows exact marketing and reserve balance binding checks with unrestricted prebinding ERC20 transfer in the prior token. Two baseline actual local Safe regressions characterize temporary marketing balance disturbance and donation into sealed pool 4, which has no withdrawal route. New isolated V4TransferGatedModularGenesisLocal and V4TransferGatedModularProvenanceLocal preserve exact issuance, reserve factories and legacy terms domain, and gate all non-mint movements until one-shot controller enable (same flag as burn), with no subsequent pause or privileged transfer bypass. Six synthetic-controller tests cover genesis, holder burns, legacy settlement, public chain rejection, prebinding transfer/transferFrom/zero transfer rollback and post-enable allowance compatibility. Prebinding approvals themselves remain permitted, spending denied until enable. Target 391 default Solidity + six nested + 48 Python + 49 Node (494 counted cases), twenty x256, 73 artifacts. CI and new exact provenance hash pending. This is a staged mitigation, not yet integrated with actual Safe and not proof of fully atomic deployment. Next: verify CI, pin exact new provenance runtime in isolated verifier, integrate actual Safe bind/enable and recheck constructor-inclusive size, then retest witness/legacy end-to-end and prebinding denial. Preserve previous frozen candidates and sealed pool 4. No real funds, deployment, merge or unrelated changes. TESTNET_NO_GO / MAINNET_NO_GO.

### #1320 compile repair — 2026-12-01 PHT
Initial head `5f9daefc4a264a857713aecf9f25a8a232e3919a`, [CI 46586965521](https://github.com/CryptoDilis/Climboria/actions/runs/46586965521), job 142435109512 FAILED before Solidity tests: missing witnessKeys/witnessContext helper declarations in new baseline fixture. Restored both exact helpers from V4BurnAwareSafeLocal.t.sol in commit `5ace35573be81dd84810c42370577d458dd249ea`. No contract, policy or security gate changes. Target still 391 Solidity, six nested, 48 Python, 49 Node (494 counted), 20x256 and 73 compiler entries. Re-run exact-head CI, obtain reproduced stage runtime hash, then pin and integrate actual Safe. Last verified code remains #1314. TESTNET_NO_GO / MAINNET_NO_GO.
