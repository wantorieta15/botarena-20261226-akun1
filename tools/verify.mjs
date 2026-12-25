// BotArena verification: determinism, rule invariants, leaderboard consistency.
// Run: node tools/verify.mjs   (outside game/, never shipped in the dossier)
import { runDuel, runRoundRobin, generateOrders, validateBid, DUEL_RULES } from '../game/engine.js';
import { ALL_BOTS } from '../game/bots.js';

let failures = 0;
const check = (ok, label) => {
  if (!ok) { failures += 1; console.error('FAIL', label); }
};

// 1) Determinism: 20 seeds x every ordered pair, run twice, hash + totals identical.
let determinismDuels = 0;
for (const botA of ALL_BOTS) {
  for (const botB of ALL_BOTS) {
    if (botA.id === botB.id) continue;
    for (let seed = 1; seed <= 20; seed += 1) {
      const first = runDuel(botA, botB, seed);
      const second = runDuel(botA, botB, seed);
      determinismDuels += 1;
      check(first.hash === second.hash && first.totalA === second.totalA && first.totalB === second.totalB,
        `determinism ${botA.id} vs ${botB.id} seed ${seed}`);
      check(/^[0-9a-f]{12}$/.test(first.hash), `hash shape ${first.hash}`);
    }
  }
}
console.log(`determinism: ${determinismDuels} duels x2 runs, identical hashes`);

// 2) Rule invariants over 200 duels.
let invariantDuels = 0;
let ties = 0;
let passes = 0;
let noWinner = 0;
for (let i = 0; i < 200; i += 1) {
  const botA = ALL_BOTS[i % ALL_BOTS.length];
  const botB = ALL_BOTS[(i * 3 + 1) % ALL_BOTS.length];
  const seed = 1000 + i;
  const log = runDuel(botA, botB, seed);
  invariantDuels += 1;
  check(log.orders.length === 30, '30 orders');
  check(JSON.stringify(log.orders) === JSON.stringify(generateOrders(seed)), 'orders from seed');
  for (const order of log.orders) {
    check(order.size >= 1 && order.size <= 5, 'size 1-5');
    check(order.ceiling >= 8 && order.ceiling <= 28, 'ceiling 8-28');
    check(order.cost === 3 * order.size, 'cost = 3 x size');
  }
  check(log.legs.length === 2 && log.legs[0].seatA === botA.id && log.legs[1].seatA === botB.id, 'seats swap in leg 2');
  let sumA = 0;
  let sumB = 0;
  for (const leg of log.legs) {
    check(leg.entries.length === 30, '30 entries per leg');
    let capSeatA = DUEL_RULES.startCapacity;
    let capSeatB = DUEL_RULES.startCapacity;
    for (const e of leg.entries) {
      const order = log.orders[e.orderIndex];
      check(e.size === order.size && e.ceiling === order.ceiling, 'same order sequence both legs');
      check(e.validA === validateBid(e.bidA, order, capSeatA).valid, 'validA recomputed');
      check(e.validB === validateBid(e.bidB, order, capSeatB).valid, 'validB recomputed');
      if (e.validA) check(e.bidA > e.cost && e.bidA <= e.ceiling, 'valid bid in (cost, ceiling]');
      if (e.validB) check(e.bidB > e.cost && e.bidB <= e.ceiling, 'valid bid in (cost, ceiling]');
      if (e.bidA === null || e.bidB === null) passes += 1;
      if (e.tieBreak) {
        ties += 1;
        check(e.bidA === e.bidB && e.validA && e.validB && e.winnerSeat === 'A', 'tie goes to Seat A');
      }
      if (e.validA && e.validB && e.bidA !== e.bidB) {
        check(e.winnerSeat === (e.bidA < e.bidB ? 'A' : 'B'), 'lowest valid bid wins');
      }
      if (!e.validA && !e.validB) { check(e.winnerSeat === null && e.margin === 0, 'no valid bid, no winner'); noWinner += 1; }
      if (e.winnerSeat === 'A') { capSeatA -= e.size; check(e.margin === e.bidA - e.cost, 'margin = bid - cost'); }
      if (e.winnerSeat === 'B') { capSeatB -= e.size; check(e.margin === e.bidB - e.cost, 'margin = bid - cost'); }
      check(capSeatA >= 0 && capSeatB >= 0, 'capacity never negative');
      check(e.capacityAfterA === capSeatA && e.capacityAfterB === capSeatB, 'capacity bookkeeping');
      if (e.winnerBot === 'A') sumA += e.margin;
      if (e.winnerBot === 'B') sumB += e.margin;
    }
  }
  check(sumA === log.totalA && sumB === log.totalB, 'totals = sum of won margins');
  check(log.winner === (log.totalA === log.totalB ? 'draw' : log.totalA > log.totalB ? 'A' : 'B'), 'winner from totals');
}
console.log(`invariants: ${invariantDuels} duels, ${ties} tie-breaks to Seat A, ${passes} pass bids, ${noWinner} orders with no valid bid`);

// 3) Leaderboard consistency + strength table (12 seeds per ordered pair).
const board = runRoundRobin(ALL_BOTS, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
for (const row of board) {
  check(row.wins + row.draws + row.losses === row.played, `W+D+L = played for ${row.bot.name}`);
  check(row.leaguePoints === row.wins * 3 + row.draws, `league points for ${row.bot.name}`);
  check(row.wins / row.played <= 0.75, `no bot wins >75% overall (${row.bot.name})`);
}
console.log('\nleaderboard (12 seeds x both seat orders, 168 duels per bot):');
for (const [i, row] of board.entries()) {
  console.log(`${i + 1}. ${row.bot.name.padEnd(12)} ${row.wins}W ${row.draws}D ${row.losses}L  pts ${row.leaguePoints}  avg ${row.avgScore.toFixed(1)}  diff ${row.avgDiff >= 0 ? '+' : ''}${row.avgDiff.toFixed(1)}`);
}

const showcase = runDuel(ALL_BOTS.find((b) => b.id === 'sniper'), ALL_BOTS.find((b) => b.id === 'taktik-v2'), 7);
console.log(`\nshowcase seed 7 Sniper vs Taktik v2: ${showcase.totalA}-${showcase.totalB} (${showcase.winnerName}) hash #${showcase.hash}`);

if (failures > 0) {
  console.error(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log('\nALL CHECKS PASSED');
