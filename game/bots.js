// BotArena bots — eight deterministic bidding strategies behind one tiny interface.
// Every bot is a pure function of the visible state: no clock, no Math.random, no network,
// so the same seed always replays the same duel, bid for bid. The field is tuned by
// round-robin simulation: capacity (24) is scarcer than order volume, so every bot must
// protect capacity for high margin-per-unit orders; they differ in how they trade
// winning an order now against earning more on the orders that remain.

export const BOT_INTERFACE = Object.freeze({
  summary: 'bid(state) -> integer bid | null (pass)',
  stateFields: [
    'orderIndex', 'ordersLeft', 'size', 'ceiling', 'cost', 'maxMargin', 'marginPerUnit',
    'myCapacity', 'seat', 'leg', 'myScore', 'oppScore', 'history',
  ],
  hiddenInformation: 'The opponent bid for the current order is never in the state.',
  validBid: 'integer, cost < bid <= ceiling, size <= myCapacity',
  example: 'export const myBot = { id: "mine", name: "Mine", bid(state) { return state.marginPerUnit >= 2.4 ? state.cost + Math.ceil(state.maxMargin * 0.62) : null; } };',
});

export function makeBot({ id, name, version = '1', style, color, bid }) {
  return Object.freeze({ id, name, version, style, color, bid });
}

function bidAtFraction(state, fraction) {
  if (state.maxMargin <= 0 || state.size > state.myCapacity) return null;
  const margin = Math.max(1, Math.round(state.maxMargin * fraction));
  return Math.min(state.ceiling, state.cost + margin);
}

function opponentCapacityFromHistory(state) {
  // Public history only: capacity the opponent has visibly spent winning past orders this leg.
  let spent = 0;
  for (const entry of state.history) {
    if (entry.winnerSeat && entry.winnerSeat !== state.seat) spent += entry.size;
  }
  return 24 - spent;
}

function stateHash(state, salt) {
  let h = 2166136261 ^ salt;
  const parts = [state.leg, state.orderIndex, state.size, state.ceiling, state.myCapacity,
    state.myScore, state.oppScore, state.seat === 'A' ? 7 : 13];
  for (const part of parts) { h ^= part + 0x9e3779b9; h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

export const sprintBot = makeBot({
  id: 'sprint', name: 'Sprint', style: 'Lowest bids: steals volume, denies juicy orders', color: '#2dd4bf',
  bid(state) {
    const late = state.ordersLeft <= 7;
    if (state.marginPerUnit < (late ? 0.9 : 2.1)) return null;
    return bidAtFraction(state, late ? 0.45 : 0.56);
  },
});

export const margeBot = makeBot({
  id: 'marge', name: 'Marge', style: 'Only fat margin-per-unit orders; protects every point of margin', color: '#f59e0b',
  bid(state) {
    const late = state.orderIndex >= 22 && state.myCapacity >= 10;
    if (state.marginPerUnit < (late ? 1.2 : 3.0)) return null;
    return bidAtFraction(state, late ? 0.58 : 0.58);
  },
});

function taktikBid(state, improved) {
  if (state.maxMargin <= 0 || state.size > state.myCapacity) return null;
  const capacityPerOrder = state.myCapacity / Math.max(1, state.ordersLeft);
  // Endgame (v2 only): leftover capacity is worthless after order 30, so spend it.
  if (improved && state.ordersLeft <= 5 && state.myCapacity >= state.size && state.marginPerUnit >= 0.5) {
    return bidAtFraction(state, 0.4);
  }
  let threshold = (improved ? 2.35 : 2.25) + Math.max(0, 0.8 - capacityPerOrder) * 1.1;
  if (state.orderIndex >= 24) threshold -= improved ? 0.9 : 0.45;
  if (state.marginPerUnit < threshold) return null;
  let fraction = improved
    ? 0.67 - Math.min(0.07, Math.max(0, state.marginPerUnit - 2.5) * 0.014) // shade down on juicy orders to actually win them
    : 0.575;
  if (improved && state.seat === 'B') fraction -= 0.03; // Seat B loses ties, so undercut a little
  if (improved && capacityPerOrder > 1.1) fraction -= 0.05; // plenty of capacity: compete harder
  return bidAtFraction(state, Math.max(0.42, fraction));
}

export const taktikV1Bot = makeBot({
  id: 'taktik-v1', name: 'Taktik v1', version: '1', style: 'Adaptive threshold, flat 67% margin bid', color: '#38bdf8',
  bid: (state) => taktikBid(state, false),
});

export const taktikV2Bot = makeBot({
  id: 'taktik-v2', name: 'Taktik v2', version: '2', style: 'v1 + density shading, Seat-B undercut, endgame spend-down', color: '#818cf8',
  bid: (state) => taktikBid(state, true),
});

export const taktikBot = makeBot({
  id: 'taktik', name: 'Taktik', style: 'Capacity-aware value-density bidder', color: '#38bdf8',
  bid(state) {
    if (state.maxMargin <= 0 || state.size > state.myCapacity) return null;
    const scarcity = state.myCapacity / Math.max(1, state.ordersLeft);
    let threshold = 1.95 + Math.max(0, 0.75 - scarcity) * 1.4;
    if (state.orderIndex >= 25) threshold -= 0.8;
    if (state.marginPerUnit < threshold) return null;
    return bidAtFraction(state, scarcity > 1 ? 0.55 : 0.58);
  },
});

export const zufallBot = makeBot({
  id: 'zufall', name: 'Zufall-fix', style: 'Seeded pseudo-random fraction and threshold', color: '#f472b6',
  bid(state) {
    const threshold = 1.25 + stateHash(state, 0x9c41) * 0.95;
    if (state.marginPerUnit < threshold && state.orderIndex < 25) return null;
    if (state.marginPerUnit < 0.8) return null;
    return bidAtFraction(state, 0.42 + stateHash(state, 0x51ab) * 0.22);
  },
});

export const orakelBot = makeBot({
  id: 'orakel', name: 'Orakel', style: 'Reads opponent capacity from public history', color: '#a3e635',
  bid(state) {
    if (state.maxMargin <= 0 || state.size > state.myCapacity) return null;
    const oppCapacity = opponentCapacityFromHistory(state);
    if (oppCapacity < state.size) {
      return state.marginPerUnit >= 0.7 ? state.ceiling : null; // uncontested: take the whole ceiling
    }
    const oppScarce = oppCapacity <= 7;
    const threshold = oppScarce ? 1.0 : 2.2;
    if (state.marginPerUnit < threshold && state.orderIndex < 25) return null;
    if (state.marginPerUnit < 0.7) return null;
    return bidAtFraction(state, oppScarce ? 0.84 : 0.58);
  },
});

export const sniperBot = makeBot({
  id: 'sniper', name: 'Sniper', style: 'Sleeps early, strikes in the last 12 orders', color: '#fb7185',
  bid(state) {
    if (state.orderIndex < 18) {
      if (state.marginPerUnit < 3.8) return null;
      return bidAtFraction(state, 0.58);
    }
    if (state.marginPerUnit < 0.85) return null;
    return bidAtFraction(state, 0.52);
  },
});

export const ALL_BOTS = Object.freeze([
  sprintBot, margeBot, taktikBot, zufallBot, orakelBot, sniperBot, taktikV1Bot, taktikV2Bot,
]);

export function botById(id) {
  return ALL_BOTS.find((bot) => bot.id === id) || taktikV2Bot;
}
