// BotArena app — five screens over one real deterministic engine (engine.js + bots.js).
// Arena plays a duel order by order with live momentum analytics, Replay re-opens any
// seed, explains every order and explores what-if bids, Leaderboard is a rated
// round-robin (Elo + form), Compare measures Taktik v1 against v2 on identical seeds,
// and Developer documents the bot interface with log export/import + hash verify.
// Screenshot mode (?shot=arena|replay|leaderboard|compare&seed=7) pins a fixed state.

import {
  runDuel, runRoundRobin, DUEL_RULES, whatIfBid, momentumAnalytics,
  exportDuelLogJson, importDuelLogJson, verifyReplayHash,
} from './engine.js';
import { ALL_BOTS, BOT_INTERFACE, botById } from './bots.js';

export const APP_SCREENS = 'Arena momentum · Replay what-if bid explorer + export/import verify · Leaderboard rated Elo+form · Compare v1→v2 · Developer bid(state)';
export { exportDuelLogJson, importDuelLogJson, verifyReplayHash, whatIfBid };

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) document.body.classList.add('shot');

const state = {
  screen: ['arena', 'replay', 'leaderboard', 'compare', 'developer'].includes(shot) ? shot : 'arena',
  botAId: params.get('a') || 'sniper',
  botBId: params.get('b') || 'taktik-v2',
  seed: Number(params.get('seed') || 7),
  step: 45,
  replayStep: Math.min(60, Math.max(1, Number(params.get('step') || 60))),
  whatIf: { step: 0, value: null },
  replayStatus: '',
  playing: false,
  timer: null,
  importedLog: null,
  devStatus: '',
  devError: false,
  logText: '',
  leaderboard: null,
  compare: null,
};

export function currentDuel() {
  return runDuel(botById(state.botAId), botById(state.botBId), state.seed);
}

let duelCache = null;
function duel() {
  const key = `${state.botAId}|${state.botBId}|${state.seed}`;
  if (!duelCache || duelCache.key !== key) duelCache = { key, log: currentDuel() };
  return duelCache.log;
}

function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function flatEntries(log) {
  return log.legs.flatMap((leg) => leg.entries);
}

function seatOfBotA(step) {
  return step <= 30 ? 'A' : 'B'; // leg 1: botA sits in Seat A; leg 2 seats swap
}

function scoreChartSvg(log, upToStep, width = 640, height = 104) {
  const entries = flatEntries(log);
  const revealed = entries.slice(0, upToStep);
  const maxScore = Math.max(40, ...revealed.map((e) => Math.max(e.botAScoreAfter, e.botBScoreAfter))) * 1.12;
  const x = (i) => (i / 60) * (width - 16) + 8;
  const y = (v) => height - 8 - (v / maxScore) * (height - 20);
  const line = (pick) => {
    const pts = [`${x(0)},${y(0)}`];
    for (let i = 0; i < upToStep; i += 1) pts.push(`${x(i + 1)},${y(pick(entries[i]))}`);
    return pts.join(' ');
  };
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Score progression">
    <line x1="${x(30)}" y1="4" x2="${x(30)}" y2="${height - 6}" stroke="#35508a" stroke-dasharray="5 5"/>
    <text x="${x(30) + 6}" y="16" fill="#93a5c4" font-size="13" font-weight="700">LEG 2 · SEATS SWAP</text>
    <polyline points="${line((e) => e.botAScoreAfter)}" fill="none" stroke="#2dd4bf" stroke-width="4" stroke-linejoin="round"/>
    <polyline points="${line((e) => e.botBScoreAfter)}" fill="none" stroke="#fbbf24" stroke-width="4" stroke-linejoin="round"/>
  </svg>`;
}

function historyChips(log, upToStep, clickable = false, limit = 60) {
  const entries = flatEntries(log).slice(0, upToStep).slice(-limit);
  const offset = Math.min(upToStep, 60) - entries.length;
  return entries.map((e, i) => {
    const cls = e.winnerBot === 'A' ? 'win-a' : e.winnerBot === 'B' ? 'win-b' : 'none';
    const label = e.winnerBot ? `+${e.margin}` : '—';
    const title = `Leg ${e.leg} order ${e.orderIndex + 1}: ${e.explanation}`;
    const click = clickable ? ` data-action="replay-jump" data-step="${offset + i + 1}"` : '';
    return `<span class="chip ${cls}${offset + i + 1 === upToStep ? ' current' : ''}" title="${esc(title)}"${click}>${e.leg}.${e.orderIndex + 1} ${label}</span>`;
  }).join('');
}

function botOptions(selectedId) {
  return ALL_BOTS.map((bot) => `<option value="${bot.id}"${bot.id === selectedId ? ' selected' : ''}>${esc(bot.name)}</option>`).join('');
}

function ruleBadges() {
  return `<div class="rules">
    <span><b>30</b> orders × 2 legs</span>
    <span>size <b>1–5</b> · ceiling <b>8–28</b> · cost <b>3</b>/unit</span>
    <span><b>lowest</b> valid bid wins · earns <b>bid − cost</b></span>
    <span class="tie">tie → Seat A</span>
    <span><b>24</b> capacity/leg · leg 2 <b>seats swap</b></span>
  </div>`;
}

function header(log) {
  const tabs = [['arena', 'Arena'], ['replay', 'Replay'], ['leaderboard', 'Leaderboard'], ['compare', 'Compare v1→v2'], ['developer', 'Developer']]
    .map(([id, label]) => `<button data-action="screen" data-screen="${id}" class="${state.screen === id ? 'active' : ''}">${label}</button>`).join('');
  return `<header class="topbar">
    <div class="logo"><span class="bot">BOT</span><span class="arena">ARENA</span></div>
    <div class="tagline">Deterministic delivery-bidding duels. Same seed → same bids → same hash.</div>
    <nav class="tabs">${tabs}</nav>
    <div class="seedchip"><small>SEED · DUEL HASH</small><span class="seednum">${log.seed}</span> <span class="hashnum">#${log.hash}</span></div>
  </header>${ruleBadges()}`;
}

function pips(capacityLeft) {
  // Exactly 24 slots: lit pips are the capacity left, outlined pips are spent.
  return `<div class="pips" role="img" aria-label="capacity ${capacityLeft} of 24" title="capacity ${capacityLeft} of 24">${Array.from({ length: 24 }, (_, i) => `<span class="pip${i < capacityLeft ? ' on' : ' spent'}"></span>`).join('')}</div>`;
}

function sizeBlocks(size) {
  // Five unit slots, filled ones are the order size, so size reads at a glance.
  return `<div class="size-blocks" role="img" aria-label="order size ${size} of 5 capacity units">${Array.from({ length: 5 }, (_, i) => `<i class="${i < size ? 'filled' : 'empty'}"></i>`).join('')}</div><div class="size-label">capacity units</div>`;
}

function momentumStrip({ points, wins, windowMargins, projected, ordersLeft, capacity }) {
  // Last-10-orders momentum: points won, a bar per order, pace projection and
  // the capacity still in hand for the orders that remain.
  const maxMargin = Math.max(1, ...windowMargins);
  const bars = windowMargins.map((m) => `<i style="height:${m === 0 ? 12 : 22 + Math.round((m / maxMargin) * 78)}%" class="${m === 0 ? 'zero' : ''}" title="+${m}"></i>`).join('');
  return `<div class="momentum">
    <div class="momentum-head"><span>MOMENTUM · LAST ${windowMargins.length}</span><b>+${points}</b><span class="momentum-won">${wins} won</span></div>
    <div class="momentum-bars">${bars}</div>
    <div class="momentum-foot">pace proj. <b>${projected}</b> · cap left <b>${capacity}/24</b> · ${ordersLeft} orders left</div>
  </div>`;
}

function botCard({ bot, side, seat, score, capacity, bid, valid, reason, isWinner, margin, tieBreak, momentum }) {
  const bidHtml = bid === null || bid === undefined
    ? '<span class="bid-num pass">PASS</span>'
    : `<span class="bid-num">${bid}</span>`;
  const note = bid === null || bid === undefined ? 'no bid this order'
    : valid ? (isWinner ? `wins · earns +${margin}` : tieBreak ? 'loses tie to Seat A' : 'valid, but not lowest')
      : `invalid: ${esc(reason)}`;
  return `<section class="bot-card side-${side}${isWinner ? ' winner' : ''}">
    <div class="card-top"><div class="seat-tag">SEAT ${seat}${seat === 'A' ? ' · WINS TIES' : ''}</div>${isWinner ? `<div class="win-badge">★ WINS ORDER +${margin}</div>` : ''}</div>
    <div class="bot-name">${esc(bot.name)}</div>
    <div class="bot-style">${esc(bot.style)}</div>
    <div class="score-row"><span class="score-label">SCORE</span><span class="score-num">${score}</span>${isWinner ? `<span class="earned">+${margin}</span>` : ''}</div>
    <div class="cap-row"><span class="cap-label">CAPACITY</span><span class="cap-num">${capacity}</span><span class="cap-label">/ 24</span>${pips(capacity)}</div>
    ${momentumStrip(momentum)}
    <div class="bid-box"><span class="bid-label">SEALED BID</span>${bidHtml}<span class="bid-note">${note}</span></div>
  </section>`;
}

export function renderArena(log) {
  const entries = flatEntries(log);
  const step = Math.min(60, Math.max(0, state.step));
  const entry = step > 0 ? entries[step - 1] : null;
  const nextOrder = step < 60 ? log.orders[step % 30] : null;
  const shownOrder = entry ? { index: entry.orderIndex, size: entry.size, ceiling: entry.ceiling, cost: entry.cost } : nextOrder;
  const leg = entry ? entry.leg : (step < 30 ? 1 : 2);
  const seatA = seatOfBotA(step === 0 ? 1 : step);
  const scoreA = entry ? entry.botAScoreAfter : 0;
  const scoreB = entry ? entry.botBScoreAfter : 0;
  const capA = entry ? entry.botACapacityAfter : 24;
  const capB = entry ? entry.botBCapacityAfter : 24;
  const verdict = !entry ? 'Sealed bids ready — press Play or Step.'
    : entry.tieBreak ? `<span class="tie-note">${entry.bidA} = ${entry.bidB} TIE → SEAT A WINS</span>`
      : entry.winnerBot ? `${esc(entry.winnerBot === 'A' ? log.botA.name : log.botB.name)} takes it · +${entry.margin}`
        : 'No valid bid — nobody earns.';
  const finalNote = step === 60
    ? `<div class="verdict">${log.winner === 'draw' ? `DRAW ${log.totalA}–${log.totalB}` : `${esc(log.winnerName)} WINS ${log.totalA}–${log.totalB}`}</div>` : '';
  const momentum = momentumAnalytics(entries, step);
  const momentumA = {
    points: momentum.pointsA, wins: momentum.winsA, windowMargins: momentum.windowMarginsA,
    projected: momentum.projectedA, ordersLeft: momentum.ordersLeft, capacity: capA,
  };
  const momentumB = {
    points: momentum.pointsB, wins: momentum.winsB, windowMargins: momentum.windowMarginsB,
    projected: momentum.projectedB, ordersLeft: momentum.ordersLeft, capacity: capB,
  };
  return `<main class="screen">
    <div class="controls">
      <label>BOT A</label><select data-field="botAId">${botOptions(state.botAId)}</select>
      <label>BOT B</label><select data-field="botBId">${botOptions(state.botBId)}</select>
      <label>SEED</label><input type="number" data-field="seed" value="${state.seed}" min="0" step="1">
      <button class="btn primary" data-action="play">${state.playing ? '❚❚ Pause' : '▶ Play duel'}</button>
      <button class="btn" data-action="step-back" ${step === 0 ? 'disabled' : ''}>◀ Step</button>
      <button class="btn" data-action="step-fwd" ${step === 60 ? 'disabled' : ''}>Step ▶</button>
      <button class="btn" data-action="reset">↺ Reset</button>
      <div class="step-label"><span class="leg">LEG ${leg}/2</span> · ORDER ${shownOrder ? shownOrder.index + 1 : 30}/30 · ${step}/60 PLAYED</div>
    </div>
    <div class="arena-grid">
      ${botCard({ bot: botById(state.botAId), side: 'a', seat: seatA, score: scoreA, capacity: capA, bid: entry?.botABid ?? null, valid: entry?.botAValid, reason: entry?.leg === 1 ? entry.reasonA : entry?.reasonB, isWinner: entry?.winnerBot === 'A', margin: entry?.margin ?? 0, tieBreak: entry?.tieBreak, momentum: momentumA })}
      <section class="order-card">
        <div class="order-kicker">DELIVERY ORDER · LEG ${leg}</div>
        <div class="order-num">#${shownOrder.index + 1} <span style="color:var(--muted);font-size:30px">/ 30</span></div>
        ${sizeBlocks(shownOrder.size)}
        <div class="order-facts">
          <div class="fact"><small>SIZE</small><b>${shownOrder.size}</b></div>
          <div class="fact"><small>CEILING</small><b>${shownOrder.ceiling}</b></div>
          <div class="fact"><small>COST 3×${shownOrder.size}</small><b>${shownOrder.cost}</b></div>
        </div>
        <div class="verdict">${verdict}</div>
        ${finalNote}
        <p class="explain">${entry ? esc(entry.explanation) : 'Both bots see size, ceiling and their own capacity — never the rival bid. Valid: cost &lt; bid ≤ ceiling.'}</p>
      </section>
      ${botCard({ bot: botById(state.botBId), side: 'b', seat: seatA === 'A' ? 'B' : 'A', score: scoreB, capacity: capB, bid: entry?.botBBid ?? null, valid: entry?.botBValid, reason: entry?.leg === 1 ? entry.reasonB : entry?.reasonA, isWinner: entry?.winnerBot === 'B', margin: entry?.margin ?? 0, tieBreak: entry?.tieBreak, momentum: momentumB })}
    </div>
    <div class="arena-bottom">
      <div class="panel"><h3>SCORE RACE — TEAL ${esc(log.botA.name.toUpperCase())} vs AMBER ${esc(log.botB.name.toUpperCase())} · ${step === 60 ? `FINAL ${log.totalA}–${log.totalB}` : `LIVE ${scoreA}–${scoreB}`}</h3>${scoreChartSvg(log, step)}</div>
      <div class="panel"><h3>ORDER HISTORY (LEG.ORDER +MARGIN)</h3><div class="history-chips">${historyChips(log, step, false, 12) || '<span class="chip none">no orders yet</span>'}</div></div>
    </div>
  </main>`;
}

function whatIfPanel(active, entry, step) {
  // What-if bid explorer: for the bot that lost (or passed) this order, show the
  // exact bid that would have flipped it, and let the reader drag a stepper /
  // slider across every legal bid to see win, tie and lose outcomes live.
  const loserSeat = entry.winnerSeat === 'A' ? 'B' : 'A';
  const loserName = (entry.leg === 1) === (loserSeat === 'A') ? active.botA.name : active.botB.name;
  const probe = whatIfBid(entry, loserSeat, entry.ceiling);
  const fallback = probe.thresholdBid ?? Math.min(entry.ceiling, entry.cost + 1);
  const value = state.whatIf.step === step && state.whatIf.value !== null
    ? Math.min(entry.ceiling, Math.max(entry.cost + 1, state.whatIf.value)) : fallback;
  const result = whatIfBid(entry, loserSeat, value);
  const headline = probe.blockedByCapacity
    ? `no bid could win — needs ${entry.size} capacity, only ${probe.capacityBefore} left`
    : probe.thresholdBid === null
      ? `no valid bid flips it — rival bid ${probe.rivalBid} is already at cost + 1`
      : `bid ≤ ${probe.thresholdBid} would have won · +${probe.thresholdMargin}`;
  return `<div class="panel whatif">
    <h3>WHAT-IF BID EXPLORER — ${esc(loserName.toUpperCase())} (SEAT ${loserSeat}) ${entry.winnerSeat ? 'LOST THIS ORDER' : '— NOBODY WON IT'}</h3>
    <div class="whatif-headline">${headline}</div>
    <div class="whatif-controls">
      <button class="btn step-btn" data-action="whatif-dec" aria-label="Lower hypothetical bid">−</button>
      <input class="range whatif-range" type="range" min="${entry.cost + 1}" max="${entry.ceiling}" value="${value}" data-field="whatIf" aria-label="Hypothetical bid">
      <button class="btn step-btn" data-action="whatif-inc" aria-label="Raise hypothetical bid">+</button>
      <span class="whatif-value">bid ${value}</span>
      <span class="whatif-outcome ${result.wouldWin ? 'win' : 'lose'}">${result.wouldWin ? `✓ wins +${result.marginIfWin}` : `✗ ${esc(result.outcome)}`}</span>
    </div>
  </div>`;
}

export function renderReplay(log) {
  const active = state.importedLog || log;
  const entries = flatEntries(active);
  const step = Math.min(60, Math.max(1, state.replayStep));
  const entry = entries[step - 1];
  const seatA = entry.leg === 1 ? 'A' : 'B';
  const mini = (name, side, seat, bid, valid, score, capacity, isWinner) => `<div class="mini-bot side-${side}${isWinner ? ' winner' : ''}">
      <div class="name">${esc(name)} <span style="color:var(--muted);font-size:16px">SEAT ${seat}</span>${isWinner ? ' ★' : ''}</div>
      <div class="row"><span>bid <b>${bid ?? 'PASS'}</b>${bid !== null && bid !== undefined && !valid ? ' (invalid)' : ''}</span><span>score <b>${score}</b></span><span>capacity <b>${capacity}/24</b></span></div>
    </div>`;
  return `<main class="screen">
    <div class="replay-banner">
      <div><small>REPLAY SEED</small><span class="big-seed">${active.seed}</span></div>
      <div><small>DUEL LOG HASH — RECOMPUTED LIVE</small><span class="big-hash">#${active.hash}</span></div>
      <div class="final-score"><div class="nums"><span class="a">${active.totalA}</span>–<span class="b">${active.totalB}</span></div>
      <div class="who">${active.winner === 'draw' ? '★ DRAW' : `★ ${esc(active.winnerName.toUpperCase())} WINS`} · ${esc(active.botA.name)} vs ${esc(active.botB.name)}</div></div>
    </div>
    <div class="controls">
      <label>BOT A</label><select data-field="botAId">${botOptions(state.botAId)}</select>
      <label>BOT B</label><select data-field="botBId">${botOptions(state.botBId)}</select>
      <label>SEED</label><input type="number" data-field="seed" value="${state.seed}" min="0" step="1">
      <button class="btn" data-action="replay-back">◀ Prev order</button>
      <button class="btn primary" data-action="replay-fwd">Next order ▶</button>
      <div class="step-label"><span class="leg">LEG ${entry.leg}/2</span> · ORDER ${entry.orderIndex + 1}/30 · STEP ${step}/60</div>
    </div>
    <input class="range" type="range" min="1" max="60" value="${step}" data-field="replayStep" aria-label="Replay step">
    <div class="replay-grid">
      <div class="replay-detail">
        <div class="panel">
          <h3>WHY THIS ORDER WENT THAT WAY — SIZE ${entry.size} · CEILING ${entry.ceiling} · COST ${entry.cost}</h3>
          <p class="replay-explain">${entry.tieBreak ? '<span class="tie-note">TIE-BREAK. </span>' : ''}${esc(entry.explanation)}</p>
        </div>
        <div class="mini-bots">
          ${mini(active.botA.name, 'a', seatA, entry.botABid, entry.botAValid, entry.botAScoreAfter, entry.botACapacityAfter, entry.winnerBot === 'A')}
          ${mini(active.botB.name, 'b', seatA === 'A' ? 'B' : 'A', entry.botBBid, entry.botBValid, entry.botBScoreAfter, entry.botBCapacityAfter, entry.winnerBot === 'B')}
        </div>
        ${whatIfPanel(active, entry, step)}
      </div>
      <div class="panel timeline"><h3>ALL 60 ORDERS — CLICK TO JUMP (TEAL = ${esc(active.botA.name.toUpperCase())}, AMBER = ${esc(active.botB.name.toUpperCase())})</h3>
        <div class="history-chips">${historyChips(active, 60, true)}</div>
        <p class="foot-note" style="margin-top:10px">Determinism check: re-running seed ${active.seed} with these bots reproduces hash #${active.hash} exactly — every bid, pass and tie-break.</p>
      </div>
    </div>
    <div class="log-strip">
      <button class="btn primary" data-action="export-log">⬇ Export log JSON</button>
      <label class="btn" style="cursor:pointer">⬆ Import &amp; verify hash<input type="file" accept="application/json,.json" data-field="importFile" hidden></label>
      <span class="verify-badge ${verifyReplayHash(active).ok ? 'ok' : 'bad'}">${verifyReplayHash(active).ok ? `✓ HASH VERIFIED #${active.hash}` : '✗ HASH MISMATCH'}</span>
      <span class="log-strip-note">${esc(state.replayStatus || 'Export the full duel log, change one bid, re-import — verification fails. That is the replay guarantee.')}</span>
    </div>
  </main>`;
}

export function renderLeaderboard() {
  if (!state.leaderboard && !shot && !state.leaderboardPending) {
    // 560 duels take a beat: paint the computing note first, then fill the table.
    state.leaderboardPending = true;
    setTimeout(() => {
      state.leaderboard = runRoundRobin(ALL_BOTS, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      state.leaderboardPending = false;
      if (state.screen === 'leaderboard') render();
    }, 30);
    return `<main class="screen"><div class="title-row"><div class="screen-title">Leaderboard</div>
    <div class="screen-sub">computing 560 duels — every ordered pair, both seat orders, 10 seeds each…</div></div></main>`;
  }
  if (!state.leaderboard) {
    state.leaderboard = runRoundRobin(ALL_BOTS, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  }
  const rows = state.leaderboard;
  const maxPts = rows[0].leaguePoints;
  const formChips = (form) => form.map((r) => `<span class="form-chip form-${r.toLowerCase()}">${r}</span>`).join('');
  return `<main class="screen">
    <div class="title-row"><div class="screen-title">Leaderboard</div>
    <div class="screen-sub">Rated round-robin · 8 bots · both seat orders · <b>10 seeds</b> per pairing · 560 duels · Elo rating (start 1500, K=24) · form = last 5 duels</div></div>
    <table class="board"><thead><tr><th>BOT</th><th>RATING</th><th>FORM</th><th>W</th><th>D</th><th>L</th><th>AVG SCORE</th><th>AVG DIFF</th><th>LEAGUE PTS</th></tr></thead>
    <tbody>${rows.map((row, i) => `<tr class="${i === 0 ? 'top' : ''}">
      <td><span class="rank">${i + 1}</span><span class="bot-dot" style="background:${row.bot.color}"></span>${esc(row.bot.name)}</td>
      <td class="rating-cell">${row.rating}</td>
      <td><span class="form-chips">${formChips(row.form)}</span></td>
      <td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
      <td>${row.avgScore.toFixed(1)}</td><td>${row.avgDiff >= 0 ? '+' : ''}${row.avgDiff.toFixed(1)}</td>
      <td><b>${row.leaguePoints}</b><div class="pts-bar" style="width:${Math.round((row.leaguePoints / maxPts) * 130)}px"></div></td></tr>`).join('')}
    </tbody></table>
    <p class="foot-note">Every bot plays 140 duels. No bot runs away with it: rock-paper-scissors matchups keep the table honest — Sprint steals volume, Marge protects margin, Sniper waits, Orakel reads your remaining capacity from public history. Recompute any duel from its seed in Replay.</p>
  </main>`;
}

function computeCompare() {
  const opponents = ['sprint', 'orakel', 'taktik'];
  const seeds = Array.from({ length: 12 }, (_, i) => i + 1);
  const rows = opponents.map((oppId) => {
    const per = {};
    for (const versionId of ['taktik-v1', 'taktik-v2']) {
      let wins = 0; let draws = 0; let losses = 0; let score = 0; let against = 0;
      for (const seed of seeds) {
        const log = runDuel(botById(versionId), botById(oppId), seed);
        score += log.totalA; against += log.totalB;
        if (log.winner === 'A') wins += 1; else if (log.winner === 'draw') draws += 1; else losses += 1;
      }
      per[versionId] = { wins, draws, losses, avg: score / seeds.length, avgAgainst: against / seeds.length };
    }
    return { opponent: botById(oppId), v1: per['taktik-v1'], v2: per['taktik-v2'] };
  });
  const v1Log = runDuel(botById('taktik-v1'), botById('sprint'), 7);
  const v2Log = runDuel(botById('taktik-v2'), botById('sprint'), 7);
  const changed = [];
  flatEntries(v1Log).forEach((e1, i) => {
    const e2 = flatEntries(v2Log)[i];
    if (e1.winnerBot !== e2.winnerBot || e1.margin !== e2.margin) {
      changed.push({ e1, e2 });
    }
  });
  changed.sort((x, y) => (y.e2.winnerBot === 'A' && y.e1.winnerBot !== 'A') - (x.e2.winnerBot === 'A' && x.e1.winnerBot !== 'A'));
  return { rows, changed, v1Log, v2Log };
}

export function renderCompare() {
  if (!state.compare) state.compare = computeCompare();
  const { rows, changed, v1Log, v2Log } = state.compare;
  const cell = (r) => `${r.wins}W ${r.draws}D ${r.losses}L · avg ${r.avg.toFixed(1)}`;
  return `<main class="screen">
    <div class="title-row"><div class="screen-title">Compare: Taktik v1 → v2</div>
    <div class="screen-sub">Same 3 opponents, same 12 seeds each — only the bot version changes. v2 adds density shading, a Seat-B undercut and endgame spend-down.</div></div>
    <table class="board"><thead><tr><th>OPPONENT</th><th>TAKTIK v1</th><th>TAKTIK v2</th><th>AVG SCORE Δ</th><th>VERDICT</th></tr></thead>
    <tbody>${rows.map((row) => {
    const delta = row.v2.avg - row.v1.avg;
    return `<tr><td><span class="bot-dot" style="background:${row.opponent.color}"></span>${esc(row.opponent.name)}</td>
      <td>${cell(row.v1)}</td><td><b>${cell(row.v2)}</b></td>
      <td class="${delta >= 0 ? 'delta-up' : 'delta-down'}">${delta >= 0 ? '+' : ''}${delta.toFixed(1)}</td>
      <td>${row.v2.wins > row.v1.wins ? 'v2 better ✓' : 'check seeds'}</td></tr>`;
  }).join('')}</tbody></table>
    <div class="panel"><h3>ORDERS WHOSE OUTCOME CHANGED — SEED 7 vs SPRINT (v1 ${v1Log.totalA}–${v1Log.totalB} #${v1Log.hash} → v2 ${v2Log.totalA}–${v2Log.totalB} #${v2Log.hash}) · ${changed.length} OF 60 CHANGED</h3>
      <div class="changed-list">${changed.slice(0, 8).map(({ e1, e2 }) => `<div>Leg ${e1.leg} #${e1.orderIndex + 1} size ${e1.size} ceil ${e1.ceiling}: v1 bid ${e1.botABid ?? 'PASS'} → ${e1.winnerBot === 'A' ? `won +${e1.margin}` : 'lost/pass'} · <b>v2 bid ${e2.botABid ?? 'PASS'} → ${e2.winnerBot === 'A' ? `won +${e2.margin}` : 'lost/pass'}</b></div>`).join('')}</div>
    </div>
    <div class="dev-strip">
      <div class="dev-strip-code">
        <code class="dev-interface">bid(state) → integer | null</code>
        <code>exportDuelLogJson · importDuelLogJson · verifyReplayHash · whatIfBid</code>
        <span>state = size, ceiling, cost, myCapacity, seat, leg, scores, public history — never the rival bid.</span>
      </div>
      <button class="btn primary dev-strip-btn" data-action="screen" data-screen="developer">Developer: interface +<br>export / import JSON →</button>
    </div>
  </main>`;
}

export function renderDeveloper(log) {
  return `<main class="screen">
    <div class="title-row"><div class="screen-title">Developer</div>
    <div class="screen-sub">Write a bot in ten lines, then prove every duel with its seed + hash.</div></div>
    <div class="dev-grid">
      <div class="panel"><h3>BOT INTERFACE</h3>
        <pre class="code">// ${esc(BOT_INTERFACE.summary)}
// Visible state: ${BOT_INTERFACE.stateFields.join(', ')}
// Hidden: ${esc(BOT_INTERFACE.hiddenInformation)}
// Valid bid: ${esc(BOT_INTERFACE.validBid)}
// Invalid bids are recorded with a reason; a crashing bot passes.

${esc(BOT_INTERFACE.example)}

// Register it in bots.js ALL_BOTS and it joins
// Arena, Replay, Leaderboard and Compare at once.
// Engine: generateOrders(seed) · runDuel(a, b, seed)
//         hashDuelLog(log) · explainOrder(entry)
//         whatIfBid(entry, seat, bid) · momentumAnalytics(entries, step)
//         exportDuelLogJson(log) · importDuelLogJson(text)
//         verifyReplayHash(log) · runRoundRobin(bots, seeds) → Elo + form</pre>
        <p class="foot-note" style="margin-top:10px">Rules enforced by the engine, not by trust: ${DUEL_RULES.ordersPerLeg} orders, size ${DUEL_RULES.minSize}–${DUEL_RULES.maxSize}, ceiling ${DUEL_RULES.minCeiling}–${DUEL_RULES.maxCeiling}, cost ${DUEL_RULES.costPerUnit}/unit, ${DUEL_RULES.startCapacity} capacity per leg, lowest valid bid wins, tie → Seat ${DUEL_RULES.tieBreakSeat}, leg 2 seats swap on the same orders.</p>
      </div>
      <div class="panel"><h3>DUEL LOG — EXPORT / IMPORT (SEED ${log.seed} · #${log.hash})</h3>
        <div class="controls" style="margin-bottom:8px">
          <button class="btn primary" data-action="export-log">Export log JSON</button>
          <button class="btn" data-action="download-log">⬇ Download JSON</button>
          <label class="btn" style="cursor:pointer">⬆ Upload JSON<input type="file" accept="application/json,.json" data-field="upload" hidden></label>
          <button class="btn" data-action="import-log">Import &amp; verify hash</button>
        </div>
        <textarea class="logbox" data-field="logText" placeholder="Export fills this box with the full duel log (orders, both legs, every bid, hash). Paste a log here and Import to verify it in Replay.">${esc(state.logText)}</textarea>
        <div class="status-line${state.devError ? ' error' : ''}">${esc(state.devStatus)}</div>
        <p class="foot-note">Import recomputes the cyrb53 hash over the canonical JSON. One changed bid and verification fails — that is the replay guarantee.</p>
      </div>
    </div>
  </main>`;
}

function render() {
  const log = duel();
  const screens = {
    arena: () => renderArena(log),
    replay: () => renderReplay(log),
    leaderboard: () => renderLeaderboard(),
    compare: () => renderCompare(),
    developer: () => renderDeveloper(log),
  };
  document.getElementById('app').innerHTML = header(log) + screens[state.screen]();
}

function stopPlaying() {
  state.playing = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

document.getElementById('app').addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'screen') { stopPlaying(); state.screen = target.dataset.screen; }
  if (action === 'play') {
    if (state.playing) stopPlaying();
    else {
      if (state.step >= 60) state.step = 0;
      state.playing = true;
      state.timer = setInterval(() => {
        state.step += 1;
        if (state.step >= 60) stopPlaying();
        render();
      }, 650);
    }
  }
  if (action === 'step-fwd') { stopPlaying(); state.step = Math.min(60, state.step + 1); }
  if (action === 'step-back') { stopPlaying(); state.step = Math.max(0, state.step - 1); }
  if (action === 'reset') { stopPlaying(); state.step = 0; }
  if (action === 'replay-fwd') state.replayStep = Math.min(60, state.replayStep + 1);
  if (action === 'replay-back') state.replayStep = Math.max(1, state.replayStep - 1);
  if (action === 'replay-jump') state.replayStep = Number(target.dataset.step);
  if (action === 'whatif-inc' || action === 'whatif-dec') {
    const active = state.importedLog || duel();
    const entry = flatEntries(active)[state.replayStep - 1];
    const loserSeat = entry.winnerSeat === 'A' ? 'B' : 'A';
    const probe = whatIfBid(entry, loserSeat, entry.ceiling);
    const current = state.whatIf.step === state.replayStep && state.whatIf.value !== null
      ? state.whatIf.value : (probe.thresholdBid ?? entry.cost + 1);
    const next = current + (action === 'whatif-inc' ? 1 : -1);
    state.whatIf = { step: state.replayStep, value: Math.min(entry.ceiling, Math.max(entry.cost + 1, next)) };
  }
  if (action === 'export-log' && state.screen === 'replay') {
    const active = state.importedLog || duel();
    const blob = new Blob([exportDuelLogJson(active)], { type: 'application/json' });
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `botarena-seed${active.seed}-${active.hash}.json`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
    state.replayStatus = `Exported botarena-seed${active.seed}-${active.hash}.json — import it back to verify the hash.`;
  }
  if (action === 'export-log' && state.screen !== 'replay') {
    state.logText = exportDuelLogJson(duel());
    state.devStatus = `Exported seed ${duel().seed} · #${duel().hash} (${state.logText.length} chars).`;
    state.devError = false;
  }
  if (action === 'download-log') {
    const log = duel();
    const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `botarena-seed${log.seed}-${log.hash}.json`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
    state.devStatus = `Downloaded botarena-seed${log.seed}-${log.hash}.json`;
    state.devError = false;
  }
  if (action === 'import-log') {
    try {
      const parsed = importDuelLogJson(state.logText);
      state.importedLog = parsed;
      state.replayStep = 60;
      state.screen = 'replay';
      state.devStatus = '';
    } catch (error) {
      state.devStatus = `Import failed: ${error.message}`;
      state.devError = true;
    }
  }
  render();
});

document.getElementById('app').addEventListener('change', (event) => {
  const field = event.target.dataset?.field;
  if (!field) return;
  if (field === 'botAId' || field === 'botBId') {
    state[field] = event.target.value;
    state.importedLog = null;
    stopPlaying();
  }
  if (field === 'seed') {
    state.seed = Math.max(0, Math.floor(Number(event.target.value) || 0));
    state.importedLog = null;
    stopPlaying();
  }
  if (field === 'importFile') {
    const file = event.target.files?.[0];
    if (file) {
      file.text().then((text) => {
        try {
          const parsed = importDuelLogJson(text);
          state.importedLog = parsed;
          state.replayStep = 60;
          state.replayStatus = `Imported ${file.name}: hash #${parsed.hash} verified ✓`;
        } catch (error) {
          state.replayStatus = `Import failed: ${error.message}`;
        }
        render();
      });
      return;
    }
  }
  if (field === 'upload') {
    const file = event.target.files?.[0];
    if (file) {
      file.text().then((text) => {
        state.logText = text;
        state.devStatus = `Loaded ${file.name} — press Import + verify hash.`;
        state.devError = false;
        render();
      });
      return;
    }
  }
  render();
});

document.getElementById('app').addEventListener('input', (event) => {
  const field = event.target.dataset?.field;
  if (field === 'replayStep') { state.replayStep = Number(event.target.value); render(); }
  if (field === 'whatIf') { state.whatIf = { step: state.replayStep, value: Number(event.target.value) }; render(); }
  if (field === 'logText') state.logText = event.target.value;
});

render();
