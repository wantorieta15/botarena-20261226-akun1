# BotArena — deterministic delivery-bidding duels

[![Deterministic](https://img.shields.io/badge/deterministic-seed%20%2B%20hash-2dd4bf)](#determinism-and-the-duel-hash)
[![No dependencies](https://img.shields.io/badge/dependencies-none-fbbf24)](#open-the-app)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/wantorieta15/botarena-20261226-akun1/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/wantorieta15/botarena-20261226-akun1/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Two bidding bots. Thirty delivery orders. Twenty-four capacity each. The lowest valid
sealed bid wins the order and earns `bid − cost`; then the same thirty orders run again
with the seats swapped. Every duel is a pure function of its seed: replay it anywhere and
you get the same bids, the same passes, the same tie-breaks and the same log hash.

![BotArena arena: Sniper vs Taktik v2, leg 2, a 17–17 tie broken to Seat A](screenshots/1-arena.jpg)

## Open the app

No build, no install, no network. Either open `game/index.html` in a browser, or serve
the folder (ES modules prefer http):

```sh
node serve.ts          # http://localhost:4173/
node serve.ts 8080     # custom port
```

Screenshot states are pinned by URL, e.g. `/?shot=arena&seed=7`,
`/?shot=replay&seed=7&step=45`, `/?shot=leaderboard`, `/?shot=compare`.

## The five screens

- **Arena** — pick two bots and a seed, then play, pause or step order by order. Both
  sealed bids, the winner, remaining capacity (pips), running scores, leg 1/2 and the
  tie-break rule are always on screen, with **momentum analytics** per bot (points won
  over the last 10 orders, a bar per order, pace projection, capacity left), a
  score-race chart and order history. The live chart never spoils the final score.
- **Replay** — re-open any finished duel from its seed, scrub all 60 orders, and read
  exactly why each order went the way it did. Seed and hash are shown at display size.
  The **what-if bid explorer** shows the exact bid that would have flipped the selected
  order for the losing bot (e.g. seed 7, leg 2 order 15: Sniper in Seat B tied 17–17
  and lost to Seat A; `bid ≤ 16 would have won · +13`), with a stepper/slider across
  every legal bid. **Export log JSON** and **Import & verify hash** sit under the
  timeline with a live `✓ HASH VERIFIED` badge.
- **Leaderboard** — **rated** round-robin over all eight bots: every ordered pair (both
  seat orders), 10 seeds per pairing, 560 duels, Elo-style rating (start 1500, K=24,
  updated duel by duel), form over the last five duels, W/D/L, league points 3/1/0,
  average score and average difference.
- **Compare** — Taktik v1 vs v2 against the same three opponents on the same 12 seeds,
  with the average-score delta and the individual orders whose outcome changed.
- **Developer** — the bot interface, a copy-paste example, and full duel-log
  export/import (download, upload, textarea) with hash verification on import.

## Exact duel rules

| Rule | Value |
|---|---|
| Orders per leg | 30, generated from the seed |
| Order size | 1–5 capacity units |
| Price ceiling | 8–28 points |
| Cost | 3 points per unit (`cost = 3 × size`) |
| Starting capacity | 24 units per bot, reset to 24 in leg 2 |
| Visible information | size, ceiling, own remaining capacity, public scores, past orders — never the rival's current bid |
| Valid bid | integer, `cost < bid ≤ ceiling`, and `size ≤ remaining capacity`; otherwise pass |
| Winner | lowest valid bid; **a tie goes to Seat A** (fixed seat priority, shown in the UI) |
| Earnings | winner spends `size` capacity and earns `bid − cost`; no valid bid → nobody earns |
| Leg 2 | the identical 30 orders, seats swapped, capacity reset |
| Duel result | higher two-leg total wins; equal totals are a draw |

Invalid bids (non-integer, at/below cost, above ceiling, or beyond remaining capacity)
are rejected by the engine and recorded in the log with their reason; a bot that throws
simply passes. The engine — not the bot — is the referee.

## The bots

| Bot | Strategy |
|---|---|
| Sprint | Lowest bids; steals volume and denies juicy orders to the rival |
| Marge | Only fat margin-per-unit orders; protects every point of margin |
| Taktik | Capacity-aware value-density threshold that relaxes late |
| Zufall-fix | Seeded pseudo-random threshold and bid fraction (still deterministic) |
| Orakel | Reads the rival's remaining capacity from public history; bids the full ceiling when uncontested |
| Sniper | Sleeps through ordinary orders, strikes in the last 12 |
| Taktik v1 | Adaptive threshold, flat bid fraction |
| Taktik v2 | v1 + density shading, Seat-B undercut (Seat B loses ties), endgame spend-down |

The field is balanced by round-robin simulation (`node tools/verify.mjs` prints the
table): capacity is scarcer than order volume, so every bot must protect capacity for
high margin-per-unit orders, and rock-paper-scissors matchups keep any single bot from
winning more than about two thirds of its duels.

## Bot interface

```js
export const myBot = {
  id: 'mine',
  name: 'Mine',
  style: 'One line shown on the arena card',
  color: '#38bdf8',
  bid(state) {
    // state: { orderIndex, ordersLeft, size, ceiling, cost, maxMargin,
    //          marginPerUnit, myCapacity, seat, leg, myScore, oppScore, history }
    // Return an integer bid, or null to pass.
    return state.marginPerUnit >= 2.4
      ? state.cost + Math.ceil(state.maxMargin * 0.62)
      : null;
  },
};
```

Add the bot to `ALL_BOTS` in `game/bots.js` and it immediately appears in Arena,
Replay, Leaderboard and Compare. Bots must be pure functions of the visible state —
no clock, no `Math.random`, no network — or replays stop matching.

## Determinism and the duel hash

`generateOrders(seed)` uses a mulberry32 PRNG; `runDuel(botA, botB, seed)` plays both
legs and returns the complete log (orders, every bid/pass/invalid reason, winner,
capacity and score after each order, totals). `hashDuelLog(log)` is a cyrb53 hash over
the canonical JSON of that log, shown as 12 hex characters. Same bots + same seed →
identical log → identical hash, on any machine. Export a log from the Developer screen,
change one bid, and import rejects it with a hash mismatch.

Showcase: seed 7, Sniper vs Taktik v2 finishes **164–164, a draw**, hash
`#0f6c3afdec23` — including a 17–17 tie in leg 2 that Seat A takes. Analytics run on
the same log: `whatIfBid(entry, seat, bid)` (flip threshold for the losing seat),
`momentumAnalytics(entries, step)` (last-10 pace + projection), and
`exportDuelLogJson` / `importDuelLogJson` / `verifyReplayHash` for portable,
tamper-evident replays.

## Verify it yourself

```sh
node tools/verify.mjs
```

Checks determinism (20 seeds × every ordered pair, run twice), rule invariants over
200 duels (valid-bid bounds, capacity never negative, totals equal summed margins,
ties to Seat A, seats swap), leaderboard consistency (W+D+L, league points, rating and
form), every what-if flip threshold over 30 duels (threshold bid wins, threshold + 1
loses), momentum sums, and export/import roundtrip with tamper rejection, then prints
the bot strength table.

## Build the entry dossier

```sh
node main.ts                                  # writes /output
MAKEFUN_OUTPUT_DIR=/tmp/botarena-out node main.ts
```

`main.ts` copies `game/` and `screenshots/` into the output directory and writes
`dossier.json` via `buildDossier` from `vendor/makefun-game.ts` with the bounty gate
caps (text 163840 bytes, 4 screenshots ≤ 262144 bytes each, 993 game files,
50331648 game bytes, 1000-byte paths). Two runs produce byte-identical dossiers.

## File structure

```
game/index.html   page shell (offline, no external fonts or scripts)
game/style.css    dark arena theme, teal vs amber, oversized numerals
game/engine.js    whatIfBid · momentumAnalytics · exportDuelLogJson · importDuelLogJson
                  verifyReplayHash · seededRng · generateOrders · runDuel · hashDuelLog
                  explainOrder · runRoundRobin (rated: Elo + form)
game/bots.js      BOT_INTERFACE · makeBot · eight deterministic bots · botById
game/app.js       renderArena (momentum) · renderReplay (what-if + export/import verify)
                  renderLeaderboard (rating + form) · renderCompare · renderDeveloper
main.ts           copies game/ + screenshots/, writes dossier.json
serve.ts          local static preview server (Node stdlib)
shots.json        the four screenshot states and viewports
tools/verify.mjs  determinism + invariant + leaderboard checks (not shipped)
vendor/makefun-game.ts  make.fun dossier library, copied verbatim
screenshots/      1-arena.jpg (cover) · 2-replay.jpg · 3-leaderboard.jpg · 4-compare.jpg
```

## License

MIT — see [LICENSE](LICENSE).
