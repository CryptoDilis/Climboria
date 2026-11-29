# Climboria — Game Mechanics Reference

**Status:** Design draft; latest owner economy decisions supersede older wording. See [modern economy specification](GAME_MODERN_ECONOMY_DECISIONS_2026-11-28.md). CP is the gameplay currency; no automatic CLIMB or Treasury-funded rewards.
**Launch scope:** Jarrell’s Peak only. The ten previously proposed normal expeditions are deferred until after token launch and a budget review.
**Important:** This file distinguishes design rules from implementation. A written rule does not prove the feature is live, persistent, secure, or production-ready.

## Fishing contact

Cast from solid ground within five metres of a fishing spot. Jumping, swimming or leaving the spot cancels the cast. Return to the bank or dock and cast again to resume fishing.

## 1. Future regular expeditions (deferred): death and respawn

The following are design rules for any future regular expeditions, not current launch promises:

- The first death/respawn has no penalty.
- After the first death, subsequent deaths may progressively cause random items to fall out of the player's Bag.
- Respawn at the player's last checkpoint.
- The progression/rate of item loss and any cap must be finalized before those expeditions launch.

## 2. Jarrell’s Peak death and loot

Sanctuary is the current respawn point. It is the only approved combat-safe area for the future authoritative room. Public PvP damage remains disabled.

The playable local loop selects one carried stack at random for the loot bag at the death location. The remaining stacks stay in the player’s backpack. Fresh bags expire after 90 seconds. Already issued legacy deadlines remain intact. The player can recover within four metres if the backpack can hold the recovered stacks. The bag is scoped to the local inventory account.

Server-authoritative randomized loss, other-player claims, and persistent history are separate release gates. The private death-loot and storage protections need protected gameplay binding before they can enforce those rules for registered players.

## 3. Vengeance

The approved Vengeance Stone and Vengeance Pact Stone grant lifetime revenge eligibility. A successful activation consumes one stone and uses the closest collision-safe adjacent position for the initiating player and eligible consenting allies. There is no cooldown or expiration. Sanctuary, offline or dead targets, and invalid landings block activation.

Private Vengeance history and atomic landing selection are merged. Vendor purchases, protected party activation and authoritative movement are required for the playable feature. See the [verified Game checkpoint](GAME_DEVELOPMENT_RECORD.md#verified-game-integration-checkpoint--2026-11-29-pht).

## 4. Current verified scope vs. production gates

Automated desktop/mobile browser smoke tests check that Jarrell’s Peak initializes, the riverside spawn and cache HUD appear, streamed cache/forest hooks initialize, tree collision is exercised, water-state entry/exit works, fishing can be used, inventory slots populate from local test loot, and mobile controls initialize. The test also guards against the retired teleport UI returning. This is browser automation, not a physical-device test or proof of multiplayer production readiness.

Still separate release gates:
- Persistent inventory and dropped-item recovery.
- Server-authoritative multiplayer, inventory, rewards, and anti-cheat.
- Published loot odds, authoritative CP conservation and nonfinancial loot rules; no automatic CLIMB rewards.
- Physical-device audio, touch controls, camera, and performance checks.
- Authenticated Vengeance vendor, party and movement integration.

## 5. Change log

- **2026-11-29 — Verified launch behavior:** Recorded Sanctuary respawn, local 90-second recovery and private Vengeance release status after #1163 and #1173.

- **2026-10-27 — Launch scope aligned:** Jarrell’s Peak is the only planned launch mountain; the ten normal expeditions and their death rules are deferred.
- **2026-10-28 — Teleport feature deferred:** Removed the premature teleport-item design from the current gameplay reference. Hero quality, terrain, collision, and swimming take priority.
- **2026-10-28 — Browser QA updated:** Desktop/mobile smoke coverage includes Jarrell’s Peak collision, swimming, fishing, treasure caches, inventory preview, and controls; regular-expedition music is kept separate from Jarrell’s Peak’s atmospheric score.

---
*Living reference: update the status when code and validation actually change.*
