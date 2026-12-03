# Base Builder Grant — Climboria readiness and draft application

**Owner direction:** 2026-11-26. **Status:** preparation only; eligibility, official application channel, deadline, grant amount and eligible expenses have not been independently verified. No submission, award, partnership or live trading claim. Source: owner-provided screenshot of @base announcing grants up to $5,000 for builders, creators and communities. Verify the complete official Builder Grant thread and terms before submitting.

## Scope and positioning
Climboria is an independent multichain Web3 project (https://climboria.fun). Focus the application on the Base DEX and Swap experience: Base wallet connectivity, market/quote discovery, transparent transaction review and security-gated settlement. Owner direction updated 2026-11-26: Base is the planned primary CLIMB and future onchain game-economy network; DEX and Swap remain multichain. Original Solana CLIMB holders and supply require a fair migration plan. No Base mainnet token, active migration or Base-exclusive product claim. CLIMB on Base is a supporting milestone, not a grant prerequisite unless official terms say so. Do not change Game, ClimbX, Launchpad, tokenomics or trading release gates for this grant.

## Evidence checked on 2026-11-26
- Public repository and main branch confirmed. Source files include dex/base-wallet-session.mjs, dex/base-price-preview.mjs, swap/base-workspace.mjs and swap/base-market-preview.mjs. Source presence is not production acceptance.
- [PR #804](https://github.com/CryptoDilis/Climboria/pull/804) merged 55f0acd3c45f586cfb629684327ccbd7ae2c4838: sanitized private quote handoff to reviewed funded preflight; synthetic tests described; production wiring and actual funded quote not proven.
- [PR #805](https://github.com/CryptoDilis/Climboria/pull/805) merged 3a32118421cbc9f84ce2a5ec7a7630c0fca7324f: same-block dual-RPC pool corroboration.
- [PR #806](https://github.com/CryptoDilis/Climboria/pull/806) merged 98bb89dba16b4fdef8d9b77873e271a71f4b1445: optional pool evidence in one authorized quote observation; quote-only default.
- [WETH provenance checkpoint](DEX_BASE_WETH_PROVENANCE_CHECKPOINT_2026-11-26.md): historical dual-RPC evidence [run 45690069609](https://github.com/CryptoDilis/Climboria/actions/runs/45690069609); [PR #808](https://github.com/CryptoDilis/Climboria/pull/808) open/unmerged at 5e3a2f1fdbd01fa6e2b2a10efaeb9a9c7a66cc57; validation run 45757538185 passed per checkpoint, [reproduction run 45757538278](https://github.com/CryptoDilis/Climboria/actions/runs/45757538278) failed on missing compiler metadata. Original build-info requested in [Optimism issue #23086](https://github.com/ethereum-optimism/optimism/issues/23086). Full source parity, actual funded quote and native settlement not verified. Native Base execution remains OFF per checkpoint. Existing quote-only/external handoff unaffected. CI results for #804–806 were not independently rechecked in this grant preparation cycle.
- [CLIMB payer evidence PR #798](https://github.com/CryptoDilis/Climboria/pull/798), closed unmerged: [run 45767443762](https://github.com/CryptoDilis/Climboria/actions/runs/45767443762) reports 0.04 ETH Base Sepolia and estimated test-only creation cost. Not token deployment, signing, or mainnet proof. No funds moved in this grant preparation.

## Draft application (adapt to official form)
Project: Climboria — Base trading workspace.
Website: https://climboria.fun
Code: https://github.com/CryptoDilis/Climboria
Stage: development / quote-preview, native execution gated.
Summary: Climboria is building an accessible multichain Web3 platform. Our Base workstream focuses on a wallet-connected market discovery and swap experience with clear token identities, transparent quotes and transaction review. We are building fail-closed validation and independent onchain evidence before enabling native trading. Funding would accelerate safe Base integration, testing, infrastructure and user education.
Why Base: Give Base users a dedicated trading workspace and a clearer path from token discovery to wallet-controlled swaps, without requiring users to trust an unverified execution path.
Funding requested: up to USD 5,000 only if allowed. Proposed allocation: $1,500 security review/testing; $1,250 infrastructure/RPC/hosting; $1,000 Base product engineering; $750 education/community onboarding; $500 deployment/operations. Revise against official eligible-expense rules. No token price, returns, volume, liquidity incentives or grant award promises.
Impact measurement: track verified successful Base test/mainnet transactions (separately), unique consenting active Base wallets, quote success/error rate and latency, mobile/desktop acceptance and published release evidence. No fabricated metrics; establish baseline before setting numeric targets.

## Milestones and evidence checklist
- [ ] Confirm official grant type, application link, eligibility including multichain policy, stage requirements, deadlines, applicant info, budget rules, and terms. If pre-launch applications accepted, submit honest current-stage application without waiting for full mainnet release.
- [x] Assemble public source and PR evidence, with explicit blockers.
- [ ] Capture current website Base wallet/market/quote demo, no mock data or live execution claims; confirm desktop/mobile.
- [ ] Resolve upstream WETH build-info provenance per checkpoint; no repeated speculative replay.
- [ ] Existing manual one-quote workflow: operator confirms quota, explicitly authorizes exactly one provider request, selects designated public test taker, dispatches main and supplies run URL; observe public pool. Generic grant instruction is not quote/signing authorization.
- [ ] Independently review actual route, fees and state; authorized funded simulation, settlement reconciliation, rollback and separate execution release approval. No customer funds exposure for grant readiness.
- [ ] Record optional CLIMB Base Sepolia deployment only after owner-controlled signing, receipt and code/supply verification; mainnet bridge remains separately reviewed.
- [ ] Prepare short demo, screenshots and truthful application; submit only via verified official channel with required owner-supplied identity/consent if applicable.

## Exact next task
Verify official grant criteria and application URL from the complete official @base thread; web search unavailable in this cycle. In parallel, continue existing Base DEX security/quote milestones under their own records, without duplicate PRs or gate changes. Prepare a current quote-preview demo and evidence packet. Refresh repo/CI evidence before submission.

## Owner priority — grant readiness and feature freeze (2026-11-27 UTC)
Owner reconfirmed intent to participate in the Base Builder Grant program and prioritize completion and verification of existing core product work over adding features. Preserve Base DEX/Swap security gates and current project scope; Base CLIMB and onchain game utility are supporting milestones, not verified eligibility conditions. Governance Forum launch remains on hold until verified live DEX per CLIMB_BASE_CURRENT_RELEASE_HANDOFF.md; no new video/social work. Grant evidence packet should include actual working Base integrations, reproducible CI and transaction evidence where authorized, honest current status, desktop/mobile demo, roadmap and costed use of funds. Do not delay an eligible early-stage application merely to finish optional features; official eligibility, application channel, deadline and funding remain unverified. No submission or award. Exact next: confirm official grant terms when available, continue Base DEX/Swap and CLIMB gated work under their records, then refresh application evidence. No financial or mainnet authorization implied.

## Revised owner-approved draft grant budget — 2026-11-27 UTC
Planning assumption only: full USD 5,000 award and official terms permitting each expense. Security review/testing $1,500 (30%); infrastructure/RPC $1,000 (20%); technical assistance $1,000 (20%); documented founder development labor $750 (15%); marketing/community onboarding $500 (10%); deployment expenses $250 (5%). Total $5,000. This supersedes the earlier draft budget for planning only. Founder labor must be eligible under the actual grant agreement, documented with work deliverables/time records, reasonable and conflict-disclosed, and approved via applicable grant spending controls. No automatic entitlement, salary commitment, token distribution, equity or personal withdrawal. If disallowed, reallocate to eligible project costs only after revised approval. Separate grant accounting and receipts; no liquidity speculation, buybacks or unrelated personal spending. No application submitted, award received or payment authorized.

## Refreshed grant evidence — 2026-11-27 UTC
Official eligibility, application URL, deadline and expense rules remain unverified; no submission or award. Base token direction is now Base-exclusive official CLIMB utility (other chain DEX/Swap services remain multichain), with distinct replacement rather than a permanent bridge; no production token, migration or game payout active. The following evidence was rechecked directly via GitHub, not live website testing.

| Workstream | Verified evidence | Limit |
| --- | --- | --- |
| Base trading workspace | #804 merged 55f0acd3c45f586cfb629684327ccbd7ae2c4838, exact head 52343ee6abcf4d46e3772a23a2de7871653c55cc, all 4 CI success (45704020000, 45704019991, 45704020001, 45704019993); #805 merged 3a32118421cbc9f84ce2a5ec7a7630c0fca7324f, all 6 CI success (45705759268, 45705759186, 45705759804, 45705759306, 45705759156, 45705759024); #806 merged 98bb89dba16b4fdef8d9b77873e271a71f4b1445, all 6 CI success (45752211947, 45752212007, 45752212042, 45752211940, 45752211948, 45752211941) | Source/CI only; no native execution release |
| Receipt validation | #831 merged 326497696e897b8b7ef7355968207bf349e901df, exact head de18825931ff0ba64c6495ab68c58220cd783134, five CI success (45822503681, 45822503698, 45822503720, 45822503747, 45822503653) | Offline receipt corroboration, not settled user transaction |
| Historical Base quote | [Cloud price probe 45517313548](https://github.com/CryptoDilis/Climboria/actions/runs/45517313548) documented buy/sell observations and rollback in DEX_BASE_PUBLIC_PRICE_RELEASE_DEVELOPMENT_RECORD_2026-11-25.md | Historical record, not rechecked live or current public availability |
| CLIMB Base Sepolia | [Run 45912751132](https://github.com/CryptoDilis/Climboria/actions/runs/45912751132), job 140224747240 SUCCESS; log explicitly V3_TEST_ONLY_FINALIZED_CREATION_OBSERVATION_NO_GO, token 0x048361d2344a6b3bbb0aef04508f10038510d237, supplyRaw 888888888000000, artifact 15160129408 | Historical single-source testnet creation; not official Base mainnet CA, not liquidity, payout or independent audit |
| CLIMB reward reservation | #992 merged 7c889500509eec8e22081b3002aca0ba4d4bf95e, V3 46012834497 and Validate 46012834275 SUCCESS | Local database and contract fixtures; no authoritative playable reward event or live payout |
| Game browser | #954 merged e9bea5cedd891c79251bc78acba96ecac4654a98; Game record documents actual GLB browser draw audit run 45961770803 and job 140381014729 | Recorded browser fixture evidence; not independently rechecked this cycle, no physical Android acceptance or live NPC economy |

Current blockers: Optimism #23086 open, zero comments at check; #808 remains open/unmerged at 5e3a2f1fdbd01fa6e2b2a10efaeb9a9c7a66cc57. 0x ticket #10444 acknowledgment recorded, technical reply unavailable. CLIMB #881 open, zero comments/no assignee, candidate retired, independent custody/reproduction and review outstanding. Historical boundary run 46010877342 failed unsupported version; eligibility remains uncertified. Forum remains on hold until verified live DEX. No fabricated volume, wallet metrics, partnerships or production launch claims.

### Application-ready summary (draft; official form not verified)
Climboria is building a wallet-connected Base trading workspace as part of a multichain Web3 platform. We have merged quote-validation and receipt-reconciliation safeguards and observed a fixed-supply token prototype on Base Sepolia. Native trading and token distributions remain disabled until security and operational requirements are satisfied. A grant would support reproducible security testing, infrastructure, engineering and user onboarding, with milestone evidence published in the repository. The proposed $5,000 budget uses the owner-approved conditional revision above; founder compensation remains contingent on actual grant terms. Do not describe the prototype as production-ready or an audited product.

Next: obtain official grant announcement/form and terms from owner or verified official channel; prepare real desktop/mobile demo and exact observed metrics, then submit only if eligible, without waiting on optional features. No new product changes, grant submission, paid request or financial action in this checkpoint.

## Owner-revised grant budget — 2026-12-03
Supersedes the 2026-11-27 budget for planning only. Conditional on a USD 5,000 award and written grant-program eligibility for each expense.

| Proposed use | USD | Share |
| --- | ---: | ---: |
| Security review/testing | 1,500 | 30% |
| Infrastructure/RPC | 1,000 | 20% |
| Technical assistance | 1,000 | 20% |
| Documented founder development labor | 100 | 2% |
| Marketing/community onboarding | 500 | 10% |
| Deployment expenses | 250 | 5% |
| Initial USDC/CLIMB liquidity provision on Base | 650 | 13% |
| **Total** | **5,000** | **100%** |

Owner reduces founder labor from $750 to $100 and reallocates the $650 difference to proposed USDC/CLIMB pairing on Base. This is a conditional grant-budget line, not a grant award or permission to spend, acquire CLIMB, set its price, create a pool or move reserves. No assumption that liquidity provision is an eligible expense: disclose it explicitly to Base and require written approval; if prohibited, obtain owner approval for eligible alternative use or fund liquidity separately. The $650 is proposed grant funding toward liquidity, not a guaranteed total pool TVL; the CLIMB-side contribution, ratio, venue, custody/LP lock and launch price are not decided here. Preserve all token/DEX release and custody gates, including no live token before verified DEX release. No grant submission or financial transaction. Founder labor remains subject to eligibility and documented deliverables. Historical budgets above retained as records, not current allocations.
