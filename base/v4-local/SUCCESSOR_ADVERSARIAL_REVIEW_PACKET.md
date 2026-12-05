# CLIMB Base V4 — frozen mandatory replacement-consent successor adversarial review packet

Status: LOCAL EVIDENCE ONLY / TESTNET_NO_GO / MAINNET_NO_GO.
Prepared 2026-12-04 PHT. This packet requests independent adversarial review; it is not an audit, approval, deployment authorization, or evidence of real-world custody. Do not merge or broadcast transactions.

## 1. Exact review boundary

Repository CryptoDilis/Climboria, draft PR #1370, frozen code head `4122e4641a3c1a752c5952beef5a2b2637ad402b`, CI merge checkout `429906091b9cdf0e3b73ecf27134589aa1874347`.
[Successful CI 47202128539](https://github.com/CryptoDilis/Climboria/actions/runs/47202128539), job 144596329168.
- [Successor provenance/source and bootstrap log artifact](https://github.com/CryptoDilis/Climboria/actions/runs/47202128539/artifacts/15772178300)
- [Canonical reproducible artifacts](https://github.com/CryptoDilis/Climboria/actions/runs/47202128539/artifacts/15773622327)
- [Canonical genesis test log](https://github.com/CryptoDilis/Climboria/actions/runs/47202128539/artifacts/15774220354)

The separate generated successor sources, not the canonical guard alone, are the review target. The current canonical guard does not require replacement-owner consent. Do not review a different commit as though it were the frozen target. Reviewers without artifact access should reproduce from the frozen source and report inability to reproduce rather than infer a pass. No private keys or real holder evidence are included; all fixture identities are synthetic.

The GitHub Actions artifact listing independently confirms all three artifact IDs, run ID, frozen head SHA and non-expired status at inspection. Download the original ZIPs with the names in [SUCCESSOR_REVIEW_ARTIFACTS_SHA256SUMS](SUCCESSOR_REVIEW_ARTIFACTS_SHA256SUMS), then run `sha256sum -c SUCCESSOR_REVIEW_ARTIFACTS_SHA256SUMS` before extraction. The pinned hashes are GitHub-reported archive digests, not a signature by an independent reviewer; archive bytes were not independently downloaded and hashed in this checkpoint. If an artifact expires, reproduce the source/build identities rather than silently substituting a different archive.

## 2. Reproduction and identity

Use the exact frozen head or exact CI merge checkout above and workflow .github/workflows/climb-base-v4-local.yml. Review pinned dependency fetches, compiler settings, and all workflow steps. The compiler is solc 0.8.19+commit.7dd6d404, optimizer enabled 200 runs, London EVM; Foundry v1.5.0. Use the pinned Safe and OpenZeppelin commits in that workflow. No public RPC, broadcast, or secret is required.

Run the canonical workflow and scripts/consent_controller_size_experiment.py from base/v4-local after canonical compilation; it creates temporary sources under test/, runs isolated tests, rebuilds controller and bootstrap independently twice, and removes the generated files. The CI artifact preserves the exact generated source and provenance.json. Compare against these observed identities:

| Item | Frozen observation |
|---|---|
| Controller creation Keccak | 0x9a213e20105a1e57d2c593bcf1577312e613f39e5261f795caac752dfcf730b9 |
| Controller creation SHA256 | 98aed865a61286ffd4c96bc683bdc719b50b87e454de2d786516b4e7f51aeb9b |
| Controller runtime template SHA256 | a41bc6b893e16f0097674eb7500edffb909e4dd8d9c11e890194da46fefb37db |
| Controller source SHA256 | 6c3a9efde5f733fee9ffc0768aaac140936a3fd611c05dae9454e242e84acbde |
| Compact base source SHA256 | 88fbc1aeec2d0f401b835a8eed17daefa21c75c7e4aff1197b9f6104418f0b47 |
| Bootstrap creation Keccak | 0xf8bad64b1a27d19d934f6b5a2a541cdfabb9dd6ea17a85b0c6770e1050a1d77d |
| Bootstrap creation SHA256 | 08133ef355d02fa45e41ddfde418341d3ca960fffaa1d13b614e13b48b96df5d |
| Bootstrap runtime template SHA256 | af2f89be801d855da93990bc9130ed24848e44a9a6090e0f12fcae45112c9b89 |
| Bootstrap source SHA256 | ded7962a1dba22cb280c7c4f539133d3fd5a141b7002188974d5eef88e8f02e0 |
| Prebuilt stateless witness verifier runtime Keccak | 0x595c141337215bc8aba077ffc1d904e91269a927f9d160022ef951f48064cc97 |

Runtime template hashes are NOT actual deployed instance code hashes where immutables are present. Independently reconstruct immutable-filled runtime and authenticate each value against the intended plan, deployed dependencies and observed instance. Do not normalize away unknown bytes or accept a caller-selected trust hash.

| Size | Measured | Limit | Headroom |
|---|---:|---:|---:|
| Controller runtime | 24419 | 24576 | 157 |
| Controller initcode incl. 416 args | 44468 | 49152 | 4684 |
| Bootstrap runtime | 10392 | 24576 | 14184 |
| Bootstrap max initcode incl. 64-voter args | 19242 | 49152 | 29910 |

Static size feasibility is not gas qualification. Full fixture gas totals include multiple operations and are not single-transaction Base estimates. Local chain 31337 is intentional; actual Base Sepolia 84532 and mainnet 8453 are not admitted by the frozen local contracts. No production chain-specific build has been approved.

## 3. Source map

Frozen repository paths under base/v4-local:
- scripts/consent_controller_size_experiment.py: generator, compile identities, isolated tests.
- test/V4RotationConsentExperiment.t.sol: source for compact guard generation, original rotation fixture.
- scripts/fixtures/V4ModularConsentConstructor.t.sol.template: modular controller and bound token fixture.
- scripts/fixtures/V4SuccessorOwnerConsentBootstrap.t.sol.template: unanimous bootstrap and recovery composition.
- src/V4LocalEpochGuard.sol and src/V4TransferGatedSafeLocal.sol: canonical controls and economic hooks.
- src/V4OwnerConsentBootstrapLocal.sol: canonical bootstrap baseline.
- src/V4BurnAwareEpochWitnessVerifierLocal.sol: stateless prebuilt helper.
- src/V4TransferGatedModularGenesisLocal.sol, src/V4TransferGatedModularProvenanceLocal.sol, src/V4TransferGatedModularBindingVerifierLocal.sol: staged genesis and binding.
- src/V4ReplacementConsentLocal.sol: separate read-only inspector; not mandatory enforcement.

Review transitive dependencies and all affected reserve, witness, governance, staking, vesting, legacy and Safe callback paths; the source map is an entry point, not an exhaustive dependency list.

## 4. Proposed policy and critical invariants

Five distinct initial EOA keys consent to exact owner/bootstrap plan; three existing owner signatures are required for normal Safe execution. Replacement proof is additional consent, never a quorum vote. Only an eligible replacement may sign for itself. Nomination requires existing quorum, two-day delay, expiry at nine days from nomination, serial and epoch fencing; no below-quorum or emergency bypass. The 261-byte swap payload contains canonical 132-byte prefix including serial, two 32-byte window fields and 65-byte ECDSA proof. Guard rejects legacy 132-byte rotation; Safe quorum signs the entire extended calldata. Consent binds domain, chain, guard, wallet, epoch, prefix hash, pre-execution Safe nonce and time window. The Safe callback observes incremented nonce. Verify exact parser offsets, memory safety, low-s checks, canonical v, current nonce subtraction, and boundary behavior. A successful rotation increments epoch, preserves threshold and owner count and clears pending rotation. Failed operations must roll back all state. No unrestricted delegatecall, module, fallback, guard change or asset transfer escape.

The prebuilt epoch verifier is exact runtime-pinned, not caller-selected code; constructor admission and later use must fail closed on wrong runtime. Investigate verifier reuse, caller binding, state assumptions and role conflicts. Bootstrap is atomic for Safe initialization, not the entire token lifecycle. Staged genesis transfers remain disabled until exact binding. Supply 888888888000000 raw units, six decimals, 11 reserve identities and balances, holder burn accounting, sealed pool 4, no automatic gameplay CLIMB. Verify reviewer, witness, voter, owner, recipient, marketing and vesting role exclusions, expense-context invalidation, and witness epoch fencing before and after rotation. No real legacy holder entitlement established by synthetic fixtures.

## 5. Verified local regression evidence

616 counted cases: 466 default Solidity + 9 nested Forge + 48 Python + 67 Node + 7 isolated compact + 6 isolated modular + 13 isolated successor bootstrap/composition. Zero failed/skipped default and isolated Solidity cases in frozen CI; canonical compiler evidence 81 entries. Counts include separate suites and are not 616 unique vulnerabilities or proof of security.

The three latest composition cases passed:
- testSuccessorAtomicBindingAndTwoUnavailableOwnerRecovery
- testSuccessorAtomicBindingRecoveryAndFreshLegacySettlement
- testSuccessorBoundCompactProofMalformedAndWindowBoundaries

Tests exercised unanimous initialization, rejected incomplete/swapped/expired/cross-domain signatures, tampered creation prefix, substituted electorate/verifier, failed constructor rollback, local binding, economic role rejection, compact proof validation, recovery with surviving quorum, reserve conservation, and synthetic legacy settlement. Reviewers should independently challenge the tests, not assume coverage from names.

## 6. Adversarial review instructions

Return independent findings with severity (critical/high/medium/low/informational), confidence, precise source/function, prerequisite, attack or failure mechanism, local reproducible proof or minimal regression, impact, mitigation, and residual risk. Distinguish demonstrated failures from hypotheses. Specifically test:
1. Unauthorized quorum bypass, callback reentrancy, nonce/order discrepancies, signer modes, calldata ambiguity, high-s, cross-domain replay, cancellation/expiry, and state rollback.
2. Bootstrap plan commitment, signed constructor suffix, predicted CREATE addresses, initializer capture, duplicate deployment, independently authenticated singleton/proxy/installer and verifier, role conflicts and constructor failure.
3. Immutable-filled runtime identity and dependency provenance; adversarial substitution at each dependency boundary, generated source drift and compiler artifact tampering.
4. Prebinding griefing, staged preemption, supply invariants, reserve balance/identity, staking/vesting/distributions, expense replay, witness/legacy settlement and claim duplication after recovery.
5. Liveness under loss of one/two/three owner keys, refusal or loss of replacement consent, reviewer/witness unavailability, rotation timing and cancellation. Below quorum must remain unable to recover or move funds; document operational consequences.
6. Actual Base execution assumptions: chain gating, current transaction/calldata/gas constraints, deployment order, state observation and finality. Do not claim verified network limits without dated authoritative evidence and actual chain-specific qualification.
7. Identify whether new mandatory consent policy introduces unacceptable recovery tradeoffs. No policy approval inferred from local CI.

Provide separate verdicts: LOCAL CANDIDATE REVIEW (pass with limitations or no-go), BASE SEPOLIA (go/no-go with concrete gates), BASE MAINNET (go/no-go with concrete gates). Do not grant production GO from synthetic evidence. Report exact reviewed commit, artifact identities, reproduced tests and any inaccessible inputs.

## 7. Remaining gates and ownership

Development: immutable-filled runtime reconstruction and adversarial verification, independently reviewable successor manifest and production-specific build, current Base constraints and local transaction measurements, actual reviewed liquidity adapter and custody evidence, remediation of review findings. Founder/external: actual distinct independent owners and witnesses, governance and vesting beneficiaries, approved consent/recovery policy, verified holder snapshot/cutoff/claims, provider/funding, operational monitoring, DEX readiness and separate testnet/mainnet authorization. No production keys, contract addresses, token release, liquidity movement, or public chain deployment is approved. Preserve CP-only gameplay policy and all unrelated workstreams.

End of packet. TESTNET_NO_GO / MAINNET_NO_GO.
