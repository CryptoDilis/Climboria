# V4 liquidity provider admission — fail-closed evidence requirements
2026-12-01 PHT. TESTNET_NO_GO / MAINNET_NO_GO. No provider selected, no live verification, no asset authority. The frozen local mock review packet does not qualify any external provider. Do not modify the canonical sealed pool 4.

## Admission record
Create a separately reviewed, immutable release manifest for each proposed chain/pool/locker combination. Obtain independent official documentation and finalized on-chain observations, including chain ID, block number/hash, transaction/receipt, contract address and runtime Keccak, verified source/build provenance, admin/upgrade powers, implementation/beacon identity where applicable, factory, both token addresses and decimals, custody beneficiary, lock position ID and exact release timestamp. Record observer identity, observed block, method and evidence hash. Cross-check observations through two independent RPC sources; reject disagreement, missing finality policy, unknown proxy implementation, or unverifiable admin. The provider's own claims alone are insufficient. Require new approval after any implementation or configuration change.

## Fungible LP versus concentrated-liquidity NFT
| Evidence | Fungible LP | Concentrated liquidity |
|---|---|---|
| Identity | Exact factory-created pair; token0/token1; LP ERC20 address | Exact position manager, pool factory, token0/token1, fee tier and tokenId |
| Ownership | Exact locked LP amount and locker balance; provider's per-lock ledger | ownerOf(tokenId), provider position record, liquidity/range and custody |
| Withdrawal | Exact lock beneficiary, amount and unlock condition | NFT transfer/approval rights, decreaseLiquidity, collect and burn permissions |
| Migration | Prove provider supports restricted atomic migration; otherwise deny | Prove restricted NFT migration, exact destination and uninterrupted lock; otherwise deny |
| Fees | Define whether fees accrue in LP value or separate payout | Separately approve fee collection and destination; deny principal extraction disguised as fees |

A raw balance or NFT ownership assertion alone cannot establish a specific lock entitlement or expiry. Reconcile all outstanding claims against actual custody; verify no duplicate IDs, unlocked delegated rights, admin rescue, unrestricted approvals or hidden early exit. No production support for either model until a provider-specific verifier is independently reviewed.

## Execution boundaries
Initial CLIMB-side ceiling is 177777777600000 raw, not funded liquidity. Quote-side funding source, allowed token and decimals, initial price/range, output floor and slippage, expiry, later-tranche rules, 36-month calendar anchor, post-term renewal and any LP fee destination require approval. No assumption of equal raw units. No external call or allowance merely because a code hash or opaque review hash exists. Restrict exact selectors, spend amounts, beneficiaries and targets; account for fees, donations and malicious tokens; require atomic failure rollback and zero residual allowance. Any migration must satisfy original lock expiry and approved minimum output, public notice evidence and minimum 14-day delay, independent destination evidence and exact post-state proof. If continuity cannot be proved, do not migrate.

## Evidence gate and next runnable work
Provider/chain/asset selection and source evidence are absent; live verification cannot be claimed. Frozen #1314 is a local mock regression baseline only. Preserve it, do not add another mock adapter simply to declare real integration. Continue independent local token bootstrap tests: characterize whether prebinding transfers can strand genesis, then evaluate an atomic construction/binding boundary with exact Safe quorum and code/size gates. Re-open provider integration only once official source evidence and operational decisions exist. No public chain release, funds, merge, or unrelated workstream changes.
