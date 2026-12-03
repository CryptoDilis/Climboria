# Protected Material Acquisition Checkpoint

2026-12-02 PHT. Game only; private authority candidate. #1362 exact head `71bc986045474b75da39c376483b06cc433d80c9` passed all 4 returned workflows ([local runtime](https://github.com/CryptoDilis/Climboria/actions/runs/46800442915)), merged `b948d06564b4c8cfb9974e33855ac3659227478e`. Fishing preview stays disabled.

## Implementation

Existing resource ledger has synthetic stock; optional protected mode now shares the exact world transaction with personal storage material settlement. Registered owner, verified server action proof, expected world revision, node regrowth/plot ownership and growth, global action receipt, inventory ownership, slots and weight are checked before committing. Gather produces one recipe-compatible wood unit; harvest one fiber unit. No synthetic stock credit in protected mode, no silent conversion of legacy resource state, no CP/CLIMB or token distribution. A failed backpack settlement leaves the resource available. Revocation rolls back the transaction. Existing legacy fixture preserved. Five integrated tests added, exact-head CI required.

## Next

Bind actual server-owned resource activity/contact proofs to authored terrain, implement trusted tick lifecycle, review material catalog and crafting integration, then protected equipment repair. The callback proofs are still private fixture boundaries, not proof of real-world gathering or production readiness. Do not enable public reward routes. Verify fresh CI, record merged evidence and maintain existing security gates.

## CI regression follow-up — 2026-12-02 PHT

[#1366](https://github.com/CryptoDilis/Climboria/pull/1366) at `8efcbc782fb72d0a7941702eb5871902d938c74a` passed Server Authority but the [real Workerd smoke](https://github.com/CryptoDilis/Climboria/actions/runs/46828300644) observed an idle cast before the bite. The private fishing scheduler now runs every 50 ms, leaving headroom before the unchanged 100 ms authoritative observation limit. Local cast, socket and material tests passed (16 total), real Workerd WebSocket and SQLite smoke passed on repeated runs, and the pinned runtime dependency audit found zero vulnerabilities. Fresh hosted checks and merge are pending. Public Alpha and protected activation remain gated.

## Authored forest gathering — 2026-12-02 PHT

The protected server runtime in `game/multiplayer/private-forest-gathering-runtime.mjs` uses the authored fallen-log collider at (0, 697) and the existing dry terrain movement simulator. A registered session must stay within reach across consecutive server ticks. Completion flows into the same atomic backpack/depletion path from #1366. The same persisted world state controls regeneration after restart; timer intervals are explicitly configured by the private host. Tests cover a successful award and restart, regrowth, leaving range, stale scheduler ticks and owner revocation. This branch supplies server gameplay logic. An authenticated gameplay transport, browser interaction and reviewed production parameters are still required. Next bind that transport and extend the same authority to an authored crop plot.

### Rice Terraces crop activity

[#1369](https://github.com/CryptoDilis/Climboria/pull/1369) extends the same server authority to the Rice Terraces plot at (552, 322). An admitted plot session can plant, harvest or clear after remaining within reach across server ticks. The forest and terraces share a persisted world clock and a single owner-scoped backpack authority. The protected test covers planting, premature harvest denial, timed ripening and one fiber award when harvesting the ripe crop. Forest-only hosts can omit the terrace spawn. Production recipe review and authenticated gameplay controls remain pending. The forest-only predecessor `ac5c75e26e66cf23add855f2c986d53bf1dbbff2` passed [Server Authority](https://github.com/CryptoDilis/Climboria/actions/runs/46830013748) and 612 local Game and Worker tests.

### Protected settlement merged — 2026-12-03 PHT

[#1366](https://github.com/CryptoDilis/Climboria/pull/1366) passed all eight checks at `5c7353e3732afa142be8003d09d60ef84bab0452` and merged at `14f58a43142dbcfb2f4e1a88bad86aace11f460c`. [Gameplay Smoke](https://github.com/CryptoDilis/Climboria/actions/runs/46829690811) and [Workerd](https://github.com/CryptoDilis/Climboria/actions/runs/46829690763) both passed. [#1369](https://github.com/CryptoDilis/Climboria/pull/1369) now targets main for fresh integration checks. Protected route activation and deployment remain unverified.

### Protected resource session commands — 2026-12-03 PHT

The resource runtime now exposes a per-session command capability for an authenticated host. The host selects the site and drives ticks. Bounded packets can send movement input, begin a site action, or read the admitted player's status and backpack. A pending activity stays reserved through settlement, and closing a session invalidates its command capability. Local integration covers the full admit, gather, settle, inspect, close, and reconnect sequence plus malformed packets and revoked ownership. A protected Worker WebSocket binding, rate limits and browser controls are the next integration steps. No production route or activation.

### Protected resource socket adapter

The adapter in `game/multiplayer/private-resource-socket.mjs` connects an admitted host session to socket messages and owner-scoped replies, caps messages at 24 per second, and releases admission on close or revocation. Tests cover response delivery, denied registration, flood closure and suppression of an outstanding reply after close. The authenticated Worker upgrade route and browser controls remain open. No public route or deployment.

### Browser transport

Added `game/multiplayer/private-resource-client-transport.mjs`. The transport requires a server admission, permits one outstanding command, and closes on disconnected, malformed, or timed-out responses. Node integration tests pair it with the resource socket adapter. The next player-facing step is the authenticated Worker upgrade followed by wiring protected movement and interaction controls into the browser. Production remains disabled.
