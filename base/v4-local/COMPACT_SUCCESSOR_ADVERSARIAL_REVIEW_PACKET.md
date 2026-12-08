# CLIMB Base V4 compact successor — adversarial review packet

**Status: TESTNET_NO_GO / MAINNET_NO_GO.** This packet is a review input, not an audit opinion or deployment approval. All executions below used synthetic fixtures on owned loopback Anvil chain 31337. No public-chain receipts, real funds, human custody evidence, or independent review signatures are available.

## Freeze verified baseline

- PR #1370, branch `security/base-v4-replacement-consent-local`; verified head `b6a54c00b0e3da124bca85b3a414b784a27432be`, CI [47895768943](https://github.com/CryptoDilis/Climboria/actions/runs/47895768943), job 146897779491.
- Compiler: Solidity 0.8.19, London, selected optimizer 200. Compact controller runtime 24,548 bytes; EIP-170 headroom only 28 bytes; creation 27,804 bytes + 448-byte suffix. Bootstrap runtime 10,871 bytes; compact verifier runtime 21,881 bytes.
- Controller creation Keccak: `0xf141f0946b3fd2051d02dff2f3406382c3daeebd033599313beb914200dd4a77`.
- Compact verifier runtime Keccak: `0x6049a875af6b84645ddd409bdc09dfb02b60faae658333704249137bb7870c50`.
- Combined stage runtime Keccak: `0x7e93b1e9ff2224a09db92220d2c8845325d5863a590c8403eea0b47db9fd2e6e`.
- Alternate governance factory runtime Keccak: `0x2731239d6b6ed3c0d62c4ea1ae973873f51309a3f35def704e5cc8976f4220e0`.
- Verified actual bootstrap / construction / finalization / binding gas: 8,317,533 / 14,743,048 / 775,874 / 5,987,300. Gas used is not a safe gas limit; public network limits unverified.
- 479 Foundry tests, 25 V6 signed evidence tests, 72 earlier local receipts and 40 separately verified compact receipts, 22 compact expected reverts.
- Compact binding receipt SHA-256: `76f059dcf68fecf9d919644a7a67da0a9fc82c29e9e125065aef89488a3eb1d6`; holder receipt SHA-256: `9620128ffe35608d3025c8c773a7492981de854b62936e2c2d04a9b04c6eaf74`. 100 base units burned; total supply after test 888888887999900 base units; all eleven reserve balances unchanged.

## Candidate additions not yet verified

The separate signed compact companion, transaction-identity hardening and raw nested trace authentication are newer than the frozen verified baseline. Review as unverified source, not as successful execution. Nine new signed-evidence tests are targeted. CI must reproduce compiler identities, receipts, raw trace and semantic checks at one exact checkout. At preparation, PR #1370 is open/draft and GitHub reports mergeable false; no new runs were returned for recent companion heads. Investigate mergeability before claiming new CI results. No merge or canonical pin change is authorized.

## Required review inputs

Inspect actual generated controller and bootstrap source from CI artifacts, not only templates or this packet. Reproduce the frozen compiler artifacts and compare creation/runtime identities. Review:

- `scripts/consent_controller_size_experiment.py`, `scripts/successor_optimized_controller_screen.py`, generated compact controller/bootstrap.
- `test/V4CombinedCompactConsentVerifierExperiment.sol`, `test/V4CombinedSuccessorBindingVerifierExperiment.sol`, generated combined stage/token and specialized governance factory/pools.
- `scripts/successor_compact_bootstrap_execution.py`, `scripts/successor_compact_genesis_execution.py`, `scripts/successor_compact_binding_execution.py`, `scripts/successor_compact_holder_execution.py`.
- `scripts/successor_compact_signed_evidence.mjs` and tests, V6 verifier, strict input and Keccak helpers; raw receipt groups, report and pinned trust inputs.

## Adversarial questions

1. Can any 3-of-5 quorum bind without all five current owners' valid separate consent, or replay consent across wallet/controller/verifier/runtime/epoch/nonce/window/stage identities?
2. Can pending owner rotation, owner overlap, an EIP-1271/approved-hash mode, unexpected calldata length, a direct call, or reentrant call circumvent the compact guard? Review post-rotation and cancellation behavior in the actual composed controller, not merely standalone consent fixtures.
3. Can an adversarial stage, token, factory, reserve, registry, policy or constructor suffix pass the fixed runtime and provenance checks with different configuration or allocations? Are CREATE predictions and immutable templates independently reconstructed?
4. Can a late binding failure leave a child contract, registry state, Safe nonce, reserve balance, or enabled token behind? Verify raw nested CREATE frames and revert path; fault injection is deliberate synthetic state mutation, not untouched network evidence.
5. Can either specialized governance pool call the other's payment path, reuse cross-pool evidence, weaken caps, or change roles? Validate actual bound controller integration and payment/rotation regressions beyond construction.
6. Can holder transfer, allowance or burn change reserve allocation or mint beyond the fixed supply? Is any unauthorized burn, reserve sweep, recovery, re-lock or enable replay available?
7. Can the evidence verifier accept re-signed fabricated receipts, mismatched checkout, altered calldata, runtime snapshots, fake trace ancestry or supply accounting? Distinguish package consistency from independently verified transaction inclusion and independently trusted review identities.
8. Does the 28-byte runtime headroom survive exact compiler settings? Identify any dependency on local-only assumptions, chain ID 31337, London rules, gas cap, or synthetic keys that prevents Base deployment.

## Required reviewer response

For each finding: severity, exact file/function and frozen commit, affected invariant, reproducible local counterexample or test, recommended fix, and whether remediation changes compiler pins or requires re-review. Explicitly state GO or NO-GO for **local candidate qualification only**, and separately identify unresolved public-network, custody, governance and independent review gates. A positive local review cannot authorize Base Sepolia or Mainnet.

## Release blockers

Fresh exact-head signed companion CI, PR mergeability reconciliation without unintended changes, actual compact postbinding policy/rotation qualification, independent adversarial review and remediation, authenticated human owner/reviewer custody and final network-specific release design remain outstanding. Production reserves remain sealed. No canonical source or pin promotion, public deployment, real funds, or merge authorized.


## Updated review freeze — 2026-12-08 PHT

This section supersedes the earlier pending-CI/mergeability and postbinding coverage status above; retain the original freeze for historical comparison. PR #1370 remains open, not merged, and mergeable at inspection. Review exact verified head `c16f6980f39a49a6333883303847840543948cf8`, [CI 47996674674](https://github.com/CryptoDilis/Climboria/actions/runs/47996674674), job 147241617629. Obtain the recorded CI checkout and artifacts; do not substitute branch tip. Verified: 479 Foundry across 54 suites; 25 V6, 19 compact V3 and seven distribution signed tests (51); 72 earlier +107 compact linear +21 separate distribution branch receipts (200). The compact runtime limit, compiler settings and local gas measurements in the historical freeze remain candidate-specific, not public network qualifications.

Actual postbinding qualification now includes owner replacement/epoch 2, milestone and DAO payment, cross-pool shared evidence rollback, principal deposit and return, capped staking rewards, fixed-beneficiary vesting and separate distribution pools 1/2/8. Distribution receipt SHA-256 `c05aa8f13abef81d341c149ee3810c129cefaa81f51bf432aa9a85e112620434`. Distribution branches from poststaking state and is restored before vesting; do not interpret it as a single continuous chain. Inspect corresponding successor_compact_* execution scripts, successor_compact_policy_evidence.mjs and successor_compact_distribution_evidence.mjs with their tests. CI synthetic Ed25519 keys, synthetic owner/reviewer/voter accounts and local receipt projections do not establish independent reviewer identity, production custody or public inclusion.

Pending delta (not a verified freeze): legacy execution head `32627acf7b54eccd86183bc356cf878e47add79b` CI 47998212827, signed legacy head `38a59901840f6894ed40de22e95553cf7341203f` CI 47999155595, both in progress at inspection. Subsequent commits 2cb5dae, 5922396, 7f2ad50, 1481f80 add four isolated read-only claim-window observations on valid unspent claim state, signed report semantic checks and eighth legacy evidence test. Earlier closed-window mined rejection followed exhausted budget, so did not isolate time. Review these changes only as unqualified source until exact CI passes. Inspect successor_compact_legacy_execution.py, successor_compact_legacy_evidence.mjs and its tests, and the existing burn-aware reserve, witness policy, attestation and epoch verifier. Confirm all four read-only observations use identical valid unspent claim and state at opens-1, opens, closes-1 and closes; snapshots restored before subsequent mined receipts. Independently reproduce reported observations; signed metadata alone is not state execution proof. Verify actual source/holder/destination authentication separately; no real Solana history is asserted.

Remaining blockers: independent adversarial review/remediation of exact final candidate; approved production economic terms, owner consent policy, signer/witness custody and recovery; independently authenticated holder/source/destination eligibility and appeals; network configuration/gas rules, production bytecode and deployment plan, reviewed liquidity provider, actual DEX readiness and explicit owner authorization. Master remains 57/89. Review artifact names: v4-local-successor-provenance-experiment, v4-local-combined-governance-experiment, v4-local-reproducible-artifacts, v4-local-genesis-tests. Record unavailable artifacts and actual reproduction. No public deployment, real funds, canonical source/pin changes or merge authorized. TESTNET_NO_GO / MAINNET_NO_GO.


## Full compact local qualification freeze — 2026-12-08 PHT

Supersedes the pending legacy status above. Exact PR head [6d00914bc315753305193d49c67c883936da2abc](https://github.com/CryptoDilis/Climboria/commit/6d00914bc315753305193d49c67c883936da2abc), CI [47999855202](https://github.com/CryptoDilis/Climboria/actions/runs/47999855202), job 147252066930 SUCCESS; actual CI checkout `5eeeae3dcd9c10a77c92954c1b0c8b490ea5e696`. Earlier legacy runs 47998212827 and 47999155595 cancelled, superseded by this run. 479 Foundry across 54 suites, zero failed/skipped; 25 V6 +19 compact V3 +7 distribution +8 legacy signed tests =59. 72 earlier +107 compact linear +21 distribution snapshot +19 legacy snapshot =219 authenticated local receipts; the two snapshot branches are separate, not canonical continuations. Four additional read-only unspent-claim observations are not mined receipts.

Legacy receipt SHA-256 `77b13a113f7904744e771be3743d3bdde45a4d5d2f530dc8167e639ab8767c6b`: 19 receipts/16 expected reverts, 100 base units synthetic claim, branch final Safe nonce 12, restoration true. Exact same valid unspent claim accepted at opening and closing minus one second, rejected at opening minus one second and exact closing (Denied() selector 0xe3372e2d). Identical state root across clock-only observations, restored activation anchor before mined sequence. No real migration, source-history authentication, independent witness custody or production approval. New distribution receipt SHA-256 `fbf173e574f429e9dd249eb5b27ac04d874e897ade1d4b2809be98dcfc5cc079`. Compact guard runtime Keccak unchanged `0xb512c72f24d9f39312165d7759c25abd12a28afab556e3654771dcf9296439ee`. Comparison from prior verified c16f698 to 6d00914: 13 commits ahead, seven changed files (workflow, two records, bootstrap execution hook and three legacy scripts), no canonical Solidity source changes.

### Exact CI archive inventory

GitHub artifact metadata retrieved for run 47999855202; archives listed unexpired at inspection. Expiration reported 2027-03-08T06:09:13Z. Digests below are GitHub-reported archive digests, not independently downloaded and hashed by this handoff author. Verify archive and internal evidence before review; reproduce from recorded checkout if unavailable.

| Archive | Artifact ID | SHA-256 |
|---|---:|---|
| v4-local-reproducible-artifacts | 16141392668 | e0daf812f0823ee1b0e615bd2ce9a53cbf97a4300084cd5689971b0c4451bb41 |
| v4-local-successor-provenance-experiment | 16140997325 | 9b88ca6e75cdc83900c1d3ab7b8635497d511f18bda97ad7e0d0958097a44d2f |
| v4-local-genesis-tests | 16140348868 | 8bcf33c375a89ed0de594275117034d12e3fc868164a112f2c69e7c31663a290 |
| v4-local-combined-governance-experiment | 16140189607 | 2272af59b939fc5a4ba473b668d5ffaa6c24264b768c6558245f08dc72b38d29 |

**Review decision remains pending.** Reviewer must independently reproduce and assess the exact frozen candidate and both snapshot branches. Prior compact local execution tests do not establish production readiness. Remaining release blockers listed above remain in force; no authorization to deploy or move real assets.

## Hardened local evidence freeze — 2026-12-09 PHT

Supersedes earlier qualification counts and archive inventory, not production release blockers. Exact verified PR head `6f55fa2b5ca073ebdbcce320077bbe7afe3c7ba5`, [CI 48107368984](https://github.com/CryptoDilis/Climboria/actions/runs/48107368984), job 147622662954 SUCCESS; actual checkout `9364d6fffcb5067730da15d61130cf3a1447bbe2` confirmed from all four archived evidence documents. Actual job logs show 479 Foundry tests across 54 suites and 27 V6 +20 V3 +8 distribution +8 legacy signed evidence cases =63, zero failures/skips in those suites. All 219 local transaction receipts counted (72 V6/107 V3/19 legacy/21 distribution; 96 expected reverts in total). The two snapshot branches remain separate. Four legacy read-only observations remain excluded from mined receipts. Latest identity and calldata recomputation gates now passed. Increasing the local CI timeout to 20 minutes permitted full qualification; no test requirements changed in the timeout fix.

### Downloaded archive integrity

All four archives were actually downloaded, SHA-256 recomputed over ZIP bytes and matched GitHub metadata; ZIP CRC checks passed. Review these exact archives rather than the current branch tip.

| Archive | ID | Entries | SHA-256 |
|---|---:|---:|---|
| Successor provenance | 16190327133 | 26 | 57b594defe2bd45054e0304fc520bd070f38be36aa8fe30a8f0fd2b8e0618599 |
| Combined governance | 16189483885 | 43 | 2d11a3d4670b30776188432f0352321448316f8ccb71ed8dab92762e3882d19a |
| Reproducible artifacts | 16189303434 | 6 | 49b08a6273d33c4fbbd3d23be7b200a6d949059a9df6f87a4b85b2f26e61a946 |
| Genesis tests | 16189259574 | 1 | 52f0c7325b3987f3e15f9756371cf342649f845134ffbb3277d245b34e791329 |

Separate Python inspection reconstructed the four signed messages and matched the bundled expected evidence IDs, verified all 29 referenced file digests and 12 Ed25519 signatures against three distinct bundled synthetic keys per package. Evidence IDs: V6 `df7693d926ec705a82eafa87b52d7ec6ab1c015108431d100fe7c568986febfb`; V3 `16d3ec3ccbbb62a2f1ab28f9e0dc3781f2056ca6902fa24652593919f8ee3b58`; legacy `6179d1a256060dcaedd79819486dbf31efb4169f343a6fb342e0822a59298d05`; distribution `a2312a6a906398765aebd2123e13ce21398deb994813bd97a24ee9e6a61b3b1a`. This separate inspection verified bytes/signatures, not a rerun of semantic execution or public chain inclusion. Synthetic keys and bundled trust IDs do not constitute independent reviewer approval. All four results explicitly deny authorization.

Review exact verifier changes since the previous freeze: per-history transaction/block uniqueness, singleton membership, zero indices, continuous per-sender nonces including mined reverts, snapshot anchors and recomputed Ethereum Keccak over V6 exact inputs. Challenge metadata and signature trust assumptions independently. Actual independent adversarial review, production custody/economics, real source/destination eligibility, network constraints, DEX/provider/funding and release authorization remain open. TESTNET_NO_GO / MAINNET_NO_GO.


## SR-01 verified evidence freeze — 2026-12-09 PHT

Supersedes earlier freeze counts, not historical records or release blockers. Exact verified code head `53ede66bfa4197b8242648f53be54a86266a2b9b`, [CI 48133618668](https://github.com/CryptoDilis/Climboria/actions/runs/48133618668), job 147716103336 SUCCESS; actual checkout `8814aab36e1aef02f6b51d2e1cb59aa8d88da4a4` from job logs. 479 Foundry across 54 suites; 28 V6 +20 V3 +8 distribution +8 legacy =64 signed evidence cases, zero failures/skips in these suites. SR-01 regression passed; local ancillary runtime identity remediation verified. Maintainer review is not independent assurance.

All four ZIP archives downloaded, SHA-256 matched GitHub metadata and CRC checks passed:

| Archive | ID | Entries | SHA-256 |
|---|---:|---:|---|
| Successor provenance | 16202645261 | 26 | d9bf8c869301924e23b409558b6671ce59dd3ba2628832327cae010206810926 |
| Reproducible artifacts | 16202545895 | 6 | f1c9f2939942f13191fb4d35578d1798c6db607b92942239a6792d390fdd8b00 |
| Combined governance | 16202031428 | 43 | 41fccbdfbe3fe08a5efbc1c440b1e89d8e321f6e16c78b50dafcede4950d906e |
| Genesis tests | 16199784988 | 1 | 800f309a61d2526024985d9ac2d510562e7002b89c994e100613b81a3d9c05bd |

Parsed 219 receipts (123 successes /96 expected reverts) across 72 earlier, 107 compact linear, 19 legacy snapshot and 21 distribution snapshot records. Duplicate combined-governance export counted once; four read-only observations excluded. Archived verification result IDs: V6 `7468773681b02b1413dbf185fd692a9aaf3f06edddeb8577794343c3a9ce6018`, V3 `b2c97e0aa75c4318d2936dafc053988d855cbe5a24ce06161b8b758e33a9d794`, legacy `51e69632149f472166e17b62816e4f1f32f5e7c5e20be7e0e0b36a0fa8ec4b0a`, distribution `4d97b0388c2e641d20dde01ba35f98001dc68e65e133d99c6b29779e137a6888`. All report authorization false. Archive inspection is not a separate signature verification or semantic replay of these new packages; CI used synthetic review keys only. Require independent review, actual custody, production terms, network, provider, eligibility and authorization evidence. No public release or asset movement. TESTNET_NO_GO / MAINNET_NO_GO.
