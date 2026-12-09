# Successor transaction qualification — local evidence, NO-GO

Checkpoint: head d2b6d5e9c3ae6357b709b50c7c989433fb63b1ce, CI merge checkout 524cfd7f676db1d641f6b88d72771ff1e610be38, [CI 47403305769](https://github.com/CryptoDilis/Climboria/actions/runs/47403305769), job 145287200434. All 20 successor Solidity cases and all eight signed evidence Node cases passed. The job failed only after test completion because Node emitted the spec reporter rather than TAP; artifact publication was not reached. Reporter explicitly pinned in b08d4fb5ad59f6aee5b584c1b3f2363691e27562; rerun required.

## Superseding local receipt checkpoint — 2026-12-09 PHT

The opening checkpoint above is historical. The subsequent isolated local experiment has already produced verified receipt evidence; do not interpret the historical reporter failure as the current test outcome or rerun the experiment merely to recover the old pending status.

- Frozen receipt inventory: [D1 local transaction qualification evidence](https://github.com/CryptoDilis/Climboria/pull/1370#issuecomment-7527428865), CI 48107368984, exact code head 6f55fa2b5ca073ebdbcce320077bbe7afe3c7ba5. The recorded archive digest and CRC checks covered archives 16190327133 and 16189483885. The recorded inventory includes 219 receipts (123 successful, 96 expected reverts), excluding four read-only observations.
- Earlier maximum observed receipt gasUsed: 17,071,021; compact maximum: 14,743,048. Earlier and compact maximum archived input sizes: 45,668 and 29,444 bytes respectively. These are different synthetic configurations, not a production gas comparison, transaction gas limit, fee quote or deployment plan.
- Latest verified documentation head e7e2255cebd9bacc18de53a5ef85f42f75fdf657, [CI 48221213232](https://github.com/CryptoDilis/Climboria/actions/runs/48221213232), job 148021605320: 479 Foundry and 64 signed evidence cases, zero failed/skipped in these suites, as recorded in [exact-head evidence verification](https://github.com/CryptoDilis/Climboria/pull/1370#issuecomment-7539940613). This is distinct from the frozen receipt inventory; no new receipt archive inspection is claimed here.

### Outstanding network evidence

| Qualification dimension | Base Sepolia | Base Mainnet |
|---|---|---|
| Effective network upgrade and dated authoritative configuration | OPEN | OPEN |
| Applicable transaction, block, calldata and creation constraints | OPEN | OPEN |
| Applicable execution, L1 data and operator fee rules | OPEN | OPEN |
| RPC limitations, finality and operational monitoring | OPEN | OPEN |
| Exact reviewed network-specific build, manifest and custody | OPEN | OPEN |
| Independent review and explicit network-specific authorization | OPEN | OPEN |

Existing DEX development records cite historical pinned Base source and static fork configuration; these are useful background but do not establish effective current network activation, transaction limits or deployment admissibility. No current external network facts verified in this checkpoint. Do not treat local receipt gasUsed as a required production transaction gas limit, or compare it directly with an unauthenticated cap.

D1 remains OPEN. Grouped checklist 40/52 unchanged, historical 57/89 unreconciled. No production readiness, code/pin modification, funds, merge, deployment or new test execution claimed. TESTNET_NO_GO / MAINNET_NO_GO.

## Measured synthetic London EVM call evidence

| Operation | Nested CALL gas | Calldata bytes | Zero | Nonzero | Historical London intrinsic |
|---|---:|---:|---:|---:|---:|
| Atomic Safe bootstrap | 11281835 | 45668 | 5977 | 39691 | 679964 |
| Staged token/reserve construction | 17029827 | 516 | 248 | 268 | 26280 |
| Three-owner Safe binding | 5640934 | 836 | 517 | 319 | 28172 |

These are separate CALL measurements inside a test, not receipt gasUsed, and do not establish a safe gas limit. Warm state, EIP-150, call overhead, refunds, transaction intrinsic rules and the network execution environment differ. Do not add the columns and present a Base transaction estimate. No L1 data fees, initial dependency creation, funding or public-chain qualification included.

## Required isolated transaction experiment

Use a fresh local Anvil node, bound only to loopback, chain ID 31337, pinned Foundry/Solidity and London settings. No fork URL, public RPC, funded private key, secret, remote broadcast or actual CLIMB release. Use only synthetic ephemeral accounts and a fixed local genesis timestamp. Check chain ID and endpoint identity before every transaction. Preserve distinct actor/role accounts; use the independently derived plan and exact signed calldata, not arbitrary addresses provided by the observed instance.

1. Send distinct transactions for the pinned Safe singleton, witness factory, stateless epoch verifier and bootstrap factory. Capture creation input, constructor args, predicted CREATE addresses, runtime code and receipt.
2. Submit exact five-owner-signed bootstrap calldata as a separate relayer transaction. Verify actual Safe configuration, exact compiler-derived runtime and prebinding manifest.
3. Deploy four factory modules and staged provenance factory as separate transactions. Derive stage/token predictions before submission. Execute staged construction in its own transaction, assert transfers remain disabled, supply conserved and all 11 reserve identities match.
4. Submit the exact three-owner Safe binding transaction. Verify bound manifest, all five ancillary identities and initial state; verify token burn/transfer enablement without moving actual funds.
5. Collect block hashes, parent hashes, block numbers, timestamps, transaction hash, sender, nonce, destination, value, input hash and size, gas limit, receipt gasUsed/status, effective gas price, and runtime snapshots at each receipt block. Check transaction/receipt/block consistency and independent expected plan. Require success and strict ordering; check failed/altered signatures in separate negative fixtures, never omit failed receipts. Reproduce on a second fresh node with the same synthetic plan. Publish both raw receipts and independently derived expectations, with no assertion of public finality.

## Public Base qualification remains blocked

Obtain dated, authoritative Base/OP Stack documentation for active network upgrade, transaction gas caps, per-block constraints, calldata rules, L1 data fee and operator fee rules, RPC limitations and finality. No current network values verified here. Evaluate both Base Sepolia and Mainnet independently, then adapt reviewed contracts to chain-specific configuration and regenerate/review every compiler pin. Check largest individual deployment/operation with isolated receipts and a documented safety margin; fail closed if any operation exceeds an authenticated applicable constraint. Do not bypass limits or split atomic bootstrap without independent review of security invariants.

The current contracts reject public chains by design. Synthetic signatures, local receipts and locally reconstructed code are not independent security approval. No actual Base transactions, custody keys, token deployment, reserve movement, merge or release authorized.

TESTNET_NO_GO / MAINNET_NO_GO.
