// Connect Four: two players drop discs into a 7 × 6 grid. Four in a row (across, down or diagonal) wins.
// With more than two players in the room, each round is a new match (1 v 2, 2 v 3, 3 v 1…) and the others watch.
// Moves travel as votes ("m<move>:<column>"); the host's browser checks and applies them (hostTick).
// Points: win +3, draw +1 each.
import { esc, randInt } from '../js/utils.js';
import { avatarHTML, confetti } from '../js/ui.js';

const COLS = 7, ROWS = 6, CELLS = COLS * ROWS;
const COLORS = ['#ef4444', '#facc15'];
const NAMES = ['Red', 'Yellow'];
const applied = new Set(), pending = new Map(), dropped = new Set(), cheered = new Set();
let timers = [];
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const listOf = v => (Array.isArray(v) ? v.filter(x => x != null) : Object.keys(v || {}).sort((a, b) => a - b).map(k => v[k]).filter(x => x != null));
const parseMove = v => { const m = /^m(\d+):(\d+)$/.exec(String(v || '')); return m ? { n: Number(m[1]), x: Number(m[2]) } : null; };

function dropRow(board, col) {
  for (let r = ROWS - 1; r >= 0; r--) if (board[r * COLS + col] === '.') return r;
  return -1;
}
function winLine(board, idx) {
  const ch = board[idx];
  if (!ch || ch === '.') return null;
  const r0 = Math.floor(idx / COLS), c0 = idx % COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const cells = [idx];
    for (const s of [1, -1]) {
      let r = r0 + dr * s, c = c0 + dc * s;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r * COLS + c] === ch) { cells.push(r * COLS + c); r += dr * s; c += dc * s; }
    }
    if (cells.length >= 4) return cells;
  }
  return null;
}
const openCols = board => Array.from({ length: COLS }, (_, c) => c).filter(c => board[c] === '.');

function boardHTML(d, clickable, anim) {
  const board = String(d.board || '.'.repeat(CELLS));
  const win = new Set(listOf(d.line).map(Number));
  let html = '<div class="c4-board">';
  for (let c = 0; c < COLS; c++) {
    const full = board[c] !== '.';
    html += `<button type="button" class="c4-col" data-c4-col="${c}" ${clickable && !full ? '' : 'disabled'} aria-label="Column ${c + 1}">`;
    for (let r = 0; r < ROWS; r++) {
      const i = r * COLS + c, ch = board[i];
      html += `<span class="c4-cell ${ch !== '.' ? 'p' + ch : ''} ${i === d.last && anim ? 'drop' : ''} ${i === d.last ? 'last' : ''} ${win.has(i) ? 'win' : ''}"></span>`;
    }
    html += '</button>';
  }
  return html + '</div>';
}

function chipsHTML(ctx, d, active) {
  const p = listOf(d.p);
  return `<div class="c4-players">${p.map((id, i) => `
    <span class="c4-chip ${i === active ? 'on' : ''}"><i class="c4-disc" style="background:${COLORS[i]}"></i>${avatarHTML(ctx.player(id), 'sm')}
      <span>${esc(id === ctx.uid ? 'You' : ctx.name(id))}</span></span>`).join('<span class="bs-vs">VS</span>')}</div>`;
}

export default {
  id: 'connect-four',
  title: 'Connect Four',
  emoji: '🔴',
  short: 'Drop your discs and get four in a row before your friend does!',
  description: 'The classic two-player strategy game. Drop coloured discs into a 7 × 6 grid and be the first to line up four.',
  category: 'Board',
  players: '2',
  minPlayers: 2,
  duration: '5–10 min',
  accent: '#2563eb',
  featured: true,
  rules: [
    'Two players take turns dropping a disc into one of the seven columns. It falls to the lowest free space.',
    'Line up four of your discs across, down or diagonally to win.',
    'If the grid fills up with no four in a row, it\'s a draw.',
    'With more than two players, each round is a new match (1 v 2, 2 v 3…) and everyone else watches.',
    'Win: +3. Draw: +1 each.'
  ],
  content: [],
  defaultRounds: 3,
  progressLabel: 'moved',
  options: [
    { key: 'turnTime', label: 'Time per move', type: 'select', default: 30, choices: [[0, 'No limit'], [15, '15 seconds'], [30, '30 seconds'], [60, '60 seconds']], help: 'When time runs out, a random column is picked for that player.' }
  ],

  makeRound(ctx) {
    const ids = ctx.players.map(p => p.id), n = ids.length;
    if (n < 2) return null;
    const a = ids[(ctx.round - 1) % n], b = ids[ctx.round % n];
    return { data: { p: [a, b], board: '.'.repeat(CELLS), turn: 0, moveNo: 0, turnAt: ctx.now(), last: -1 } };
  },

  // HOST, every second: drop the current player's disc and check for four in a row.
  hostTick(ctx) {
    const d = ctx.data, p = listOf(d.p);
    if (p.length < 2 || d.done) return null;
    const now = ctx.now(), here = new Set(ctx.allPlayers.map(x => x.id));
    if (!here.has(p[0]) || !here.has(p[1])) {
      const w = here.has(p[0]) ? 0 : here.has(p[1]) ? 1 : -1;
      return { done: true, doneAt: now, winner: w, forfeit: true };
    }
    const t = d.turn || 0, board = String(d.board);
    const mv = parseMove(ctx.votes[p[t]]);
    let col = null;
    if (mv && mv.n === d.moveNo && mv.x < COLS && board[mv.x] === '.') col = mv.x;
    else {
      const wait = Number(ctx.options.turnTime) || 0;
      if (wait && now - (d.turnAt || 0) > wait * 1000) { const open = openCols(board); if (open.length) col = open[randInt(open.length)]; }
    }
    if (col == null) return null;
    const k = `${roundKey(ctx)}:${d.moveNo}`;
    if (applied.has(k)) return null;
    applied.add(k);
    const idx = dropRow(board, col) * COLS + col;
    const nb = board.slice(0, idx) + String(t) + board.slice(idx + 1);
    const line = winLine(nb, idx);
    const patch = { board: nb, last: idx, moveNo: d.moveNo + 1, turn: 1 - t, turnAt: now };
    if (line) Object.assign(patch, { done: true, doneAt: now, winner: t, line });
    else if (!nb.includes('.')) Object.assign(patch, { done: true, doneAt: now, winner: -1 });
    return patch;
  },

  eligible: () => [],
  ready: ctx => !!ctx.data.done && ctx.now() - (ctx.data.doneAt || 0) > 2500,

  renderPlay(ctx) {
    const d = ctx.data, p = listOf(d.p);
    if (p.length < 2) return ctx.kit.waiting('Setting up the board…');
    const me = p.indexOf(ctx.uid), t = d.turn || 0;
    const pend = pending.get(roundKey(ctx));
    const busy = !!pend && pend.n === d.moveNo && Date.now() - pend.at < 5000;
    let status;
    if (d.done) status = d.winner >= 0 ? `🎉 ${esc(ctx.name(p[d.winner]))} connects four!` : "🤝 It's a draw!";
    else if (me === t) status = busy ? 'Dropping…' : `Your turn! Tap a column to drop your ${NAMES[t].toLowerCase()} disc.`;
    else status = `${esc(ctx.name(p[t]))} is thinking…${me < 0 ? ' (you\'re watching this match)' : ''}`;
    const wait = Number(ctx.options.turnTime) || 0;
    const timer = wait && !d.done ? `<p class="tiny muted center">Auto-move in <span data-c4-until="${(d.turnAt || 0) + wait * 1000}"></span>s</p>` : '';
    const anim = !dropped.has(`${roundKey(ctx)}:${d.moveNo}`);
    return `${chipsHTML(ctx, d, d.done ? -1 : t)}<p class="commentary">${status}</p>${timer}${boardHTML(d, !d.done && me === t && !busy, anim)}`;
  },

  bindPlay(ctx, el) {
    clearTimers();
    const d = ctx.data;
    dropped.add(`${roundKey(ctx)}:${d.moveNo}`);
    el.querySelectorAll('[data-c4-until]').forEach(s => {
      const at = Number(s.dataset.c4Until);
      const tick = () => { s.textContent = Math.max(0, Math.ceil((at - ctx.now()) / 1000)); };
      tick();
      const id = setInterval(tick, 500);
      timers.push(() => clearInterval(id));
    });
    el.querySelectorAll('[data-c4-col]').forEach(b => b.addEventListener('click', () => {
      if (b.disabled) return;
      el.querySelectorAll('[data-c4-col]').forEach(x => { x.disabled = true; });
      pending.set(roundKey(ctx), { n: d.moveNo, at: Date.now() });
      ctx.vote(`m${d.moveNo}:${b.dataset.c4Col}`);
    }));
  },

  reveal(ctx) {
    const d = ctx.data, p = listOf(d.p), w = typeof d.winner === 'number' ? d.winner : -1;
    const scores = {};
    if (w >= 0 && p[w]) scores[p[w]] = 3;
    else if (d.done) p.forEach(id => { scores[id] = 1; });
    return {
      result: { w, forfeit: !!d.forfeit, draw: !!d.done && w < 0 },
      scores,
      votesCast: 0,
      history: { emoji: '🔴', text: w >= 0 ? `${ctx.name(p[w])} beat ${ctx.name(p[1 - w])}${d.forfeit ? ' (forfeit)' : ''}` : d.done ? `${ctx.kit.names(ctx, p)} drew` : 'Match stopped early' }
    };
  },

  renderReveal(ctx) {
    const d = ctx.data, p = listOf(d.p), r = ctx.result || {};
    const spot = r.w >= 0
      ? `<div class="winner-spot pop">${avatarHTML(ctx.player(p[r.w]), 'xl')}<h2>${esc(ctx.name(p[r.w]))} wins! +3</h2>${r.forfeit ? '<p class="muted">The other player left the room.</p>' : ''}</div>`
      : `<p class="commentary">${r.draw ? "🤝 It's a draw! +1 each" : 'The match was stopped early.'}</p>`;
    return `${spot}${chipsHTML(ctx, d, -1)}${boardHTML(d, false, false)}`;
  },

  bindReveal(ctx) {
    clearTimers();
    const p = listOf(ctx.data.p), r = ctx.result || {};
    const k = roundKey(ctx);
    if (r.w >= 0 && p[r.w] === ctx.uid && !cheered.has(k)) { cheered.add(k); confetti(80); }
  }
};
