# CLIMB V4 — local custody recovery drill and release blockers
2026-12-02 PHT. TESTNET_NO_GO / MAINNET_NO_GO.

## Verified baseline
#1360 exact head 14a63457736edc72dcd981c0e83589e6e2d6cad4, CI 46798975563 job 143180196253 SUCCESS: 443 default Solidity + nine nested Forge + 48 Python + 67 Node (567 counted cases), 20x256 fuzz, 80 reproducible compiler entries. Artifacts 15565646231 (test log) / 15564583850 (compiler and manifest evidence). Standalone historical review CLI and all seven positive/tamper tests passed. Synthetic reviewer trust is not human identity or external approval.

## Recovery drill scope
Three new tests in test/V4OwnerConsentBootstrapLocal.t.sol exercise actual canonical owner-consent Safe before genesis binding. All five fixture owners initially consent. Subsequently only three surviving owner keys sign two sequential delayed replacement schedules and exact serial-bound execution payloads; neither unavailable key is used in recovery. Each rotation consumes a separate scheduling and execution nonce, advances epoch, and preserves 3-of-5. Former owner cannot authorize even a fresh nonce; restored quorum includes both replacement keys. Negative tests deny two signatures for rotation/invalidation and expired rotation execution even with three signatures; fresh nomination/delay and new serial required. No new contract or emergency authority. Expected 446 default Solidity + nine nested + 48 Python + 67 Node (570 counted), 20x256 and 80 entries; CI pending. This is a prebinding synthetic recovery drill, not actual key loss, postbinding treasury recovery or production custody proof.

## Operational recovery policy proposal (not approved)
- Five independently controlled owner keys with tested offline backups, separate device access, documented replacement approval, no shared seed, no private-key transfer. Verify each owner can sign independently. Initial consent remains five signatures; ordinary authorization remains 3-of-5.
- One or two unavailable owners: surviving quorum verifies incident, invalidates exposed signed nonce if appropriate (ordering race remains), nominates eligible independent replacements, observes two-day delay, uses fresh quorum execution before seven-day execution window expires, verifies exact epoch/membership and rechecks outstanding actions. Repeat sequentially if necessary. Do not use suspected compromised key. Replacing a key does not undo executed transactions. Three colluding owners can defeat ordinary quorum trust assumptions.
- Three or more unavailable owners: no authorized below-quorum recovery in this architecture. Do not pretend founder, reviewer, module, alternate contract or new Safe can seize existing reserves. Stop release activity and seek independent review and explicit approval before any separately audited recovery architecture change.
- Missing initial consent, missing immutable witness key or lost external signer journals: no automatic substitution or bypass. Verify recovery procedure and independent backups before public deployment.
- Never send actual private keys or backups to AI, repository or reviewers.

## Release blockers requiring external evidence
| Gate | Required evidence | Status |
|---|---|---|
| Custody and incident recovery | Real independent owners/witnesses, tested backups, approved recovery and witness-loss policy | NO-GO |
| Actual Base gas feasibility | Independently verified chain-specific transaction/block limits, hardfork and exact candidate gas; local construction delta 17084871 is not actual receipt | NO-GO |
| Legacy eligibility | Authenticated finalized history, cutoff, actual holders, proofs and appeals | NO-GO |
| Liquidity | Approved provider and locker, quote funding, lock evidence; pool 4 sealed | NO-GO |
| Production tokenomics/governance | Approved calendar, eligibility, limits and real electorate | NO-GO |
| Independent review | Exact final production candidate and separate TESTNET/MAINNET decisions | NO-GO |
| Release authorization | Verified DEX readiness, explicit owner authorization and production manifest | NO-GO |

No live web verification available in this checkpoint; no claim of current Base gas limits. Next verify recovery CI, compose recovery with bound token and stale authorization, then freeze exact review target. No funding, public deployment, merge or unrelated changes.
