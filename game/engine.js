// BotArena engine — pure, deterministic, no DOM, no network, no clock, no Math.random.
// Exact duel rules: 30 orders (size 1-5, ceiling 8-28), each bot starts a leg with
// 24 capacity units, cost is 3 points per unit, a valid bid is an integer with
// cost < bid <= ceiling and size <= remaining capacity, the lowest valid bid wins,
// a tie goes to Seat A (fixed seat priority), the winner spends the capacity and
// earns bid - cost, and the same 30 orders are replayed in leg 2 with seats swapped.

export const DUEL_RULES = Object.freeze({
  ordersPerLeg: 30,
  legs: 2,
  startCapacity: 24,
  costPerUnit: 3,
  minSize: 1,
  maxSize: 5,
  minCeiling: 8,
  maxCeiling: 28,
  tieBreakSeat: 'A',
});

export function seededRng(seed) {
  // mulberry32: tiny deterministic PRNG; the same seed always yields the same stream.
  let state = (Number(seed) >>> 0) || 0x9e3779b9;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrders(seed) {
  const rng = seededRng(seed);
  const orders = [];
  for (let i = 0; i < DUEL_RULES.ordersPerLeg; i += 1) {
    const size = DUEL_RULES.minSize + Math.floor(rng() * DUEL_RULES.maxSize);
    const ceiling = DUEL_RULES.minCeiling
      + Math.floor(rng() * (DUEL_RULES.maxCeiling - DUEL_RULES.minCeiling + 1));
    orders.push({ index: i, size, ceiling, cost: size * DUEL_RULES.costPerUnit });
  }
  return orders;
}

export function validateBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, pass: true, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, pass: false, reason: 'not an integer' };
  if (bid <= order.cost) return { valid: false, pass: false, reason: `bid ${bid} is not above cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, pass: false, reason: `bid ${bid} exceeds ceiling ${order.ceiling}` };
  if (order.size > capacityLeft) return { valid: false, pass: false, reason: `needs ${order.size} capacity, only ${capacityLeft} left` };
  return { valid: true, pass: false, reason: 'valid' };
}

function visibleStateFor(botSeat, leg, order, own, opp, history) {
  // A bot sees only: this order's size/ceiling/cost, its own remaining capacity,
  // the public scores, its seat and leg, and the revealed history of past orders.
  // It never sees the opponent's hidden bid for the current order.
  return Object.freeze({
    orderIndex: order.index,
    ordersLeft: DUEL_RULES.ordersPerLeg - order.index,
    size: order.size,
    ceiling: order.ceiling,
    cost: order.cost,
    maxMargin: order.ceiling - order.cost,
    marginPerUnit: (order.ceiling - order.cost) / order.size,
    myCapacity: own.capacity,
    seat: botSeat,
    leg,
    myScore: own.score,
    oppScore: opp.score,
    history: Object.freeze(history.slice()),
  });
}

function askBot(bot, state) {
  try {
    return bot.bid(state);
  } catch {
    return null; // a crashing bot passes; the duel stays deterministic and complete
  }
}

export function runLeg(botSeatA, botSeatB, orders, leg, carryScore) {
  const seatA = { bot: botSeatA, capacity: DUEL_RULES.startCapacity, score: carryScore.a };
  const seatB = { bot: botSeatB, capacity: DUEL_RULES.startCapacity, score: carryScore.b };
  const history = [];
  const entries = [];
  for (const order of orders) {
    const bidA = askBot(seatA.bot, visibleStateFor('A', leg, order, seatA, seatB, history));
    const bidB = askBot(seatB.bot, visibleStateFor('B', leg, order, seatB, seatA, history));
    const checkA = validateBid(bidA, order, seatA.capacity);
    const checkB = validateBid(bidB, order, seatB.capacity);
    let winnerSeat = null;
    let tieBreak = false;
    if (checkA.valid && checkB.valid) {
      if (bidA === bidB) { winnerSeat = 'A'; tieBreak = true; }
      else winnerSeat = bidA < bidB ? 'A' : 'B';
    } else if (checkA.valid) winnerSeat = 'A';
    else if (checkB.valid) winnerSeat = 'B';
    let margin = 0;
    if (winnerSeat === 'A') { seatA.capacity -= order.size; margin = bidA - order.cost; seatA.score += margin; }
    if (winnerSeat === 'B') { seatB.capacity -= order.size; margin = bidB - order.cost; seatB.score += margin; }
    const entry = {
      leg, orderIndex: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost,
      bidA: bidA ?? null, bidB: bidB ?? null,
      validA: checkA.valid, validB: checkB.valid,
      reasonA: checkA.reason, reasonB: checkB.reason,
      winnerSeat, tieBreak, margin,
      capacityAfterA: seatA.capacity, capacityAfterB: seatB.capacity,
      scoreAfterA: seatA.score, scoreAfterB: seatB.score,
    };
    entry.explanation = explainOrder(entry, seatA.bot.name, seatB.bot.name);
    entries.push(entry);
    history.push(Object.freeze({ ...entry }));
  }
  return {
    leg,
    seatABotId: seatA.bot.id, seatBBotId: seatB.bot.id,
    entries,
    legScoreA: seatA.score - carryScore.a,
    legScoreB: seatB.score - carryScore.b,
    capacityLeftA: seatA.capacity, capacityLeftB: seatB.capacity,
  };
}

export function runDuel(botA, botB, seed) {
  // Leg 1: botA in Seat A. Leg 2: same 30 orders, seats swapped, capacity reset to 24.
  const orders = generateOrders(seed);
  const leg1 = runLeg(botA, botB, orders, 1, { a: 0, b: 0 });
  const leg2raw = runLeg(botB, botA, orders, 2, { a: leg1.legScoreB, b: leg1.legScoreA });
  // Re-express leg 2 from botA/botB perspective so totals read naturally; seats stay recorded.
  const leg2Entries = leg2raw.entries.map((e) => ({
    ...e,
    botABid: e.bidB, botBBid: e.bidA,
    botAValid: e.validB, botBValid: e.validA,
    winnerBot: e.winnerSeat === null ? null : (e.winnerSeat === 'A' ? 'B' : 'A'),
    botAScoreAfter: e.scoreAfterB, botBScoreAfter: e.scoreAfterA,
    botACapacityAfter: e.capacityAfterB, botBCapacityAfter: e.capacityAfterA,
  }));
  const leg1Entries = leg1.entries.map((e) => ({
    ...e,
    botABid: e.bidA, botBBid: e.bidB,
    botAValid: e.validA, botBValid: e.validB,
    winnerBot: e.winnerSeat,
    botAScoreAfter: e.scoreAfterA, botBScoreAfter: e.scoreAfterB,
    botACapacityAfter: e.capacityAfterA, botBCapacityAfter: e.capacityAfterB,
  }));
  const totalA = leg1.legScoreA + leg2raw.legScoreB;
  const totalB = leg1.legScoreB + leg2raw.legScoreA;
  const log = {
    schema: 'botarena/duel-log/v1',
    seed: Number(seed),
    botA: { id: botA.id, name: botA.name, version: botA.version || '1' },
    botB: { id: botB.id, name: botB.name, version: botB.version || '1' },
    rules: { ...DUEL_RULES },
    orders,
    legs: [
      { leg: 1, seatA: botA.id, seatB: botB.id, entries: leg1Entries, legScoreBotA: leg1.legScoreA, legScoreBotB: leg1.legScoreB },
      { leg: 2, seatA: botB.id, seatB: botA.id, entries: leg2Entries, legScoreBotA: leg2raw.legScoreB, legScoreBotB: leg2raw.legScoreA },
    ],
    totalA, totalB,
    winner: totalA === totalB ? 'draw' : (totalA > totalB ? 'A' : 'B'),
    winnerName: totalA === totalB ? 'Draw' : (totalA > totalB ? botA.name : botB.name),
  };
  log.hash = hashDuelLog(log);
  return log;
}

export function canonicalDuelJson(log) {
  const { hash, ...rest } = log;
  const sortValue = (value) => {
    if (Array.isArray(value)) return value.map(sortValue);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortValue(value[k])]));
    }
    return value;
  };
  return JSON.stringify(sortValue(rest));
}

export function hashDuelLog(log) {
  // cyrb53 over the canonical JSON: short, stable, identical on every machine and replay.
  const text = canonicalDuelJson(log);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, 12);
}

export function explainOrder(entry, nameSeatA = 'Seat A', nameSeatB = 'Seat B') {
  const label = (bid, valid, reason) => (bid === null || bid === undefined
    ? 'passed' : valid ? `bid ${bid}` : `bid ${bid} (invalid: ${reason})`);
  const a = `${nameSeatA} ${label(entry.bidA, entry.validA, entry.reasonA)}`;
  const b = `${nameSeatB} ${label(entry.bidB, entry.validB, entry.reasonB)}`;
  if (!entry.winnerSeat) return `${a}; ${b}. No valid bid, so nobody earns this order.`;
  const winnerName = entry.winnerSeat === 'A' ? nameSeatA : nameSeatB;
  const winBid = entry.winnerSeat === 'A' ? entry.bidA : entry.bidB;
  if (entry.tieBreak) {
    return `${a}; ${b}. Equal valid bids — fixed seat priority gives the order to Seat A (${winnerName}), earning ${winBid} − ${entry.cost} = ${entry.margin}.`;
  }
  const loserValid = entry.winnerSeat === 'A' ? entry.validB : entry.validA;
  const why = loserValid ? 'lowest valid bid wins' : 'only valid bid';
  return `${a}; ${b}. ${winnerName} wins (${why}), spends ${entry.size} capacity, earns ${winBid} − ${entry.cost} = ${entry.margin}.`;
}

export function runRoundRobin(bots, seeds) {
  // Every ordered pair (both seat orders) over the same seed set: seat advantage cancels out.
  const table = new Map(bots.map((bot) => [bot.id, {
    bot, played: 0, wins: 0, draws: 0, losses: 0, leaguePoints: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  for (const botA of bots) {
    for (const botB of bots) {
      if (botA.id === botB.id) continue;
      for (const seed of seeds) {
        const log = runDuel(botA, botB, seed);
        const rowA = table.get(botA.id);
        const rowB = table.get(botB.id);
        rowA.played += 1; rowB.played += 1;
        rowA.scoreFor += log.totalA; rowA.scoreAgainst += log.totalB;
        rowB.scoreFor += log.totalB; rowB.scoreAgainst += log.totalA;
        if (log.winner === 'draw') {
          rowA.draws += 1; rowB.draws += 1; rowA.leaguePoints += 1; rowB.leaguePoints += 1;
        } else if (log.winner === 'A') {
          rowA.wins += 1; rowB.losses += 1; rowA.leaguePoints += 3;
        } else {
          rowB.wins += 1; rowA.losses += 1; rowB.leaguePoints += 3;
        }
      }
    }
  }
  return [...table.values()]
    .map((row) => ({ ...row, avgScore: row.scoreFor / row.played, avgDiff: (row.scoreFor - row.scoreAgainst) / row.played }))
    .sort((x, y) => y.leaguePoints - x.leaguePoints || y.avgDiff - x.avgDiff || y.avgScore - x.avgScore);
}
