# V4 local candidate versus owner-directed tokenomics — reconciliation checkpoint
2026-12-01 PHT. Read-only policy comparison; no change to supply, approved economics, contracts or release flags. TESTNET_NO_GO / MAINNET_NO_GO.

Source target: [#1295 exact tree](https://github.com/CryptoDilis/Climboria/tree/79964b59ff869309c807d8171a9d437d804cdcbd). [CI 46552369951](https://github.com/CryptoDilis/Climboria/actions/runs/46552369951) SUCCESS. Owner policy references checked at main snapshot ebdaaadbd214d0ca076329626fcfcf156a438bb1: [V4 allocation policy](https://github.com/CryptoDilis/Climboria/blob/ebdaaadbd214d0ca076329626fcfcf156a438bb1/base/CLIMB_BASE_TOKENOMICS_V4_POLICY.md), [latest Game economy correction](https://github.com/CryptoDilis/Climboria/blob/ebdaaadbd214d0ca076329626fcfcf156a438bb1/docs/GAME_MODERN_ECONOMY_DECISIONS_2026-11-28.md), [retirement decision](https://github.com/CryptoDilis/Climboria/blob/ebdaaadbd214d0ca076329626fcfcf156a438bb1/docs/CLIMB_BASE_EXCLUSIVE_RETIREMENT_DECISION.md), [burn design](https://github.com/CryptoDilis/Climboria/blob/ebdaaadbd214d0ca076329626fcfcf156a438bb1/base/CLIMB_TOKENOMICS.md). Read these source documents, not earlier V3 or conversational estimates.

## Exact candidate genesis amounts
Source: src/V4GovernedModularGenesisLocal.sol, src/V4ModularFactoriesLocal.sol, src/V4ModularGovernedLegacyFactoryLocal.sol. Six decimals. Allocation matching is arithmetic only.

| ID | Allocation | Share of supply | Raw units | Current local implementation |
|---|---|---:|---:|---|
| 0 | Staking | 12% | 106666666560000 | Canonical principal/rewards, bounded batches |
| 1 | Tournaments/competitive | 8% | 71111111040000 | Delayed distribution |
| 2 | Community incentives | 6% | 53333333280000 | Delayed distribution, no automatic gameplay |
| 3 | Future community programs | 4% | 35555555520000 | Closed reserve |
| 4 | Liquidity | 20% | 177777777600000 | Closed reserve; no funded LP |
| 5 | Ecosystem/dev | 18% | 159999999840000 | Milestone approval and Safe payment |
| 6 | Treasury/DAO | 12% | 106666666560000 | Synthetic electorate and Safe payment |
| 7 | Team/founder | 10% | 88888888800000 | Bound vesting |
| 8 | Marketing restricted | 6.65% | 59111111052000 | Delayed bounded distribution |
| 9 | Advisors/partners | 2% | 17777777760000 | Bound vesting |
| 10 | Legacy migration | 1% | 8888888880000 | Epoch-bound witness activation and finite Merkle claims |
| Direct | TGE marketing unlock | 0.35% | 3111111108000 | Separate genesis mint, no duplicate month-zero credit |
| Total | | 100% | 888888888000000 | 888888888 CLIMB synthetic genesis |

## Policy status and unresolved decisions
- Supply/allocation: matches exact owner V4 table including marketing tranche. Candidate token metadata remains synthetic. The selected governed modular ERC20 has no exposed holder burn function; historical separate burn fixture does not establish this candidate's burn capability. Owner requested holder burning; implement/review a separate integrated burn-compatible candidate only after determining whether fixed totalSupply assertions (including legacy activation) should instead authenticate immutable initial issuance and current supply bounds. Do not change genesis allocations, add minting, or permit privileged burns.
- CP economy: no automatic official CLIMB payout for ordinary gameplay, no Treasury-funded gameplay rewards. Pool 2 label cannot authorize automatic quest rewards; community campaigns must be distinct manual, evidence-backed approvals and reviewed policy. CP max 1B remains separate; CLIMB marketplace settlement and player-funded KOS distinct from community reserve. The newer 2% marketplace fee is split 1% Reward Vault and 1% Treasury Vault; the earlier illustrative fee burn share is NOT approved and must not be deducted from this split. No changes to Game or marketplace.
- Community: 48 fixed 30-day periods and pro-rata monthly cap are local interpretations; no fixed yield, no ordinary-game automatic crypto issuance, no direct future-program reserve release. Actual participation, eligible programs, anti-abuse, reviewed evidence, funding and governance approvals pending.
- Marketing: approved TGE 3111111108000 raw counts against first month; current plus two prior periods and oldest credit first is a provisional local interpretation. Exceptions not implemented: hard ceiling, evidence, frequency and 7-day delay require decision. Actual dedicated recipient and independent custody not supplied; unlocked tranche remains freely transferable.
- Liquidity: reserve closed intentionally. Required 36-month LP lock, approved quote-side funding, verified locker/provider and chain/pool support, fee/position control, migration-only 14-day delay and re-lock continuity, post-term custody policy all pending. No live funds or provider capability claimed.
- Treasury/milestones: local electorate, reviewer and per-action caps are synthetic, not a production DAO or independently reviewed recipient policy. Need actual voting governance, minority/custody/recovery and evidence rules.
- Vesting: local V4BoundVestingLocal uses 360-day cliff and 1080-day subsequent linear vest (zero at exact cliff). Actual calendar/TGE anchor, beneficiary custody and vesting policy confirmation outstanding; no unilateral changes.
- Legacy: 1% allocation matches; actual ratio, earliest public announcement authentication, finalized source cutoff, independent archival evidence, entitlement and appeals, signer operation and claim window remain unapproved. Owner-provided X post ID timestamp 2026-11-27T07:52:22.702Z is only a publication candidate, not an authenticated cutoff. No collection of tokens or holder signatures.
- Direct witness economic exclusions passed in local tests; operational beneficial ownership, hidden/indirect transfers, witness compensation and legitimate legacy claimant conflicts still require independent policy and review. No confiscation of circulating tokens or principal.
- Production readiness: no public-chain deployment, no funds, no approved production bytecode or release. All previously frozen review targets remain historical.

## Next priority
Integrate holder-only burn with explicit issuance-vs-circulating supply semantics in a new isolated candidate, after tests characterize current absence and exact legacy activation coupling; preserve no-mint, reserve balances, claim limits and standard ERC20 compatibility. Then refresh exact review evidence. Actual fee-based burn rate remains unapproved. Obtain owner decisions and independent review for remaining policy choices, custody, eligibility and liquidity before any release.

## Superseding burn-aware checkpoint — 2026-12-01 PHT
Frozen candidate [#1304](https://github.com/CryptoDilis/Climboria/pull/1304), exact SHA `e5b1fb8804d0eea26a2a3027c5b94b2a86f4d98b`, [CI 46567815564](https://github.com/CryptoDilis/Climboria/actions/runs/46567815564) SUCCESS. The original non-burn observations above remain historical. V4BurnAwareModularGenesisLocal, V4BurnAwareModularProvenanceLocal and V4ModularBurnAwareLegacyFactoryLocal preserve all table allocations. Holder-only burn is enabled once by the actual local Safe controller after authenticated binding and witness admission; totalSupply + totalBurned equals immutable initialSupply. No mint, allowance burn, transfer fee or automatic fee burn added. Legacy activation and claim checks now reconcile cumulative burns; composed fixture verifies 63 raw units burned, 100 raw units claimed and unchanged sibling reserves. Current total supply is not the same as circulating float. Controller initcode including constructor arguments is 48,536 bytes, 616 below limit. See [frozen review](BURN_AWARE_ADVERSARIAL_REVIEW_PACKET.md). Independent audit, prebinding transfer grief, deployment atomicity, actual custody, eligibility and fee policy remain unresolved. Next local-only work package: [liquidity lock lifecycle](V4_LIQUIDITY_LOCK_LOCAL_WORK_PACKAGE.md), without activating pool 4 or modifying Game/DEX/Swap. Both NO-GO gates remain closed.
