// Connect Four: two players drop discs into a 7 × 6 grid. Four in a row (across, down or diagonal) wins.
// With more than two players the host chooses:
//   • "all": everyone plays at once, one board per pair. Pairings change every round so everyone meets everyone;
//     with an odd number of players, one player sits out each round and can watch any board.
//   • "one": one board at a time (1 v 2, 2 v 3 …) while everyone else watches.
// Moves travel as votes ("m<move>:<column>"); the host's browser checks and applies them (hostTick).
// Points: win +3, draw +1 each.
import { esc, randInt } from '../js/utils.js';
import { avatarHTML, confetti } from '../js/ui.js';

const COLS = 7, ROWS = 6, CELLS = COLS * ROWS;
const COLORS = ['#ef4444', '#eab308'];
const NAMES = ['Red', 'Yellow'];
const applied = new Set(), pending = new Map(), dropped = new Set(), cheered = new Set(), wasMine = new Map();
let timers = [];
let watching = null;
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const listOf = v => (Array.isArray(v) ? v.filter(x => x != null) : Object.keys(v || {}).sort((a, b) => a - b).map(k => v[k]).filter(x => x != null));
const matchesOf = d => (Array.isArray(d.matches) ? d.matches : Object.keys(d.matches || {}).sort((a, b) => a - b).map(k => d.matches[k]));
const parseMove = v => { const m = /^m(\d+):(\d+)$/.exec(String(v || '')); return m ? { n: Number(m[1]), x: Number(m[2]) } : null; };

export function pairUp(ids, round, mode) {
  const n = ids.length;
  if (n < 2) return [];
  if (n === 2) return [round % 2 ? [ids[0], ids[1]] : [ids[1], ids[0]]];
  if (mode === 'one') return [[ids[(round - 1) % n], ids[round % n]]];
  const list = [...ids];
  if (list.length % 2) list.push(null);
  const m = list.length, k = (round - 1) % (m - 1);
  const rest = list.slice(1), arr = [list[0], ...rest.slice(k), ...rest.slice(0, k)];
  const pairs = [];
  for (let i = 0; i < m / 2; i++) {
    const a = arr[i], b = arr[m - 1 - i];
    if (a && b) pairs.push(round % 2 ? [a, b] : [b, a]);
  }
  return pairs;
}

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

function turnBanner(ctx, id, verb, color) {
  const mine = id === ctx.uid;
  return `<div class="turn-live ${mine ? 'me' : ''}" style="--tc:${color}">
    <span class="tl-av">${avatarHTML(ctx.player(id), 'sm')}</span>
    <strong>${mine ? 'Your turn!' : `${esc(ctx.name(id))} is ${verb}`}</strong>
    ${mine ? '<span class="tl-go">👇</span>' : '<span class="tl-dots"><i></i><i></i><i></i></span>'}
  </div>`;
}

function boardHTML(m, clickable, anim) {
  const board = String(m.board || '.'.repeat(CELLS));
  const win = new Set(listOf(m.line).map(Number));
  let html = `<div class="c4-board ${clickable ? 'my-turn' : ''}">`;
  for (let c = 0; c < COLS; c++) {
    const full = board[c] !== '.';
    html += `<button type="button" class="c4-col" data-c4-col="${c}" ${clickable && !full ? '' : 'disabled'} aria-label="Column ${c + 1}">`;
    for (let r = 0; r < ROWS; r++) {
      const i = r * COLS + c, ch = board[i];
      html += `<span class="c4-cell ${ch !== '.' ? 'p' + ch : ''} ${i === m.last && anim ? 'drop' : ''} ${win.has(i) ? 'win' : ''}"></span>`;
    }
    html += '</button>';
  }
  return html + '</div>';
}

function chipsHTML(ctx, p, active) {
  return `<div class="c4-players">${p.map((id, i) => `
    <span class="c4-chip ${i === active ? 'on' : ''}"><i class="c4-disc" style="background:${COLORS[i]}"></i>${avatarHTML(ctx.player(id), 'sm')}
      <span>${esc(id === ctx.uid ? 'You' : ctx.name(id))}</span></span>`).join('<span class="bs-vs">VS</span>')}</div>`;
}

function shortStatus(ctx, m) {
  const p = listOf(m.p);
  if (m.done) return m.winner >= 0 ? `${ctx.name(p[m.winner])} won` : 'draw';
  return `${ctx.name(p[m.turn || 0])}'s turn`;
}

function matchHTML(ctx, m, i, live) {
  const p = listOf(m.p), me = p.indexOf(ctx.uid), t = m.turn || 0;
  const pend = pending.get(`${roundKey(ctx)}:${i}`);
  const busy = !!pend && pend.n === m.moveNo && Date.now() - pend.at < 5000;
  let head;
  if (m.done) head = `<p class="commentary">${m.winner >= 0 ? `🎉 ${esc(ctx.name(p[m.winner]))} wins!${m.forfeit ? ' (the other player left)' : ''}` : "🤝 It's a draw!"}</p>`;
  else if (!live) head = '<p class="commentary">This match was stopped early.</p>';
  else head = turnBanner(ctx, p[t], 'choosing a column', COLORS[t]) +
    (me === t ? `<p class="tiny muted center">${busy ? 'Dropping…' : `Tap a column to drop your ${NAMES[t].toLowerCase()} disc.`}</p>` : '');
  const wait = Number(ctx.options.turnTime) || 0;
  const timer = live && wait && !m.done ? `<p class="tiny muted center">Auto-move in <span data-c4-until="${(m.turnAt || 0) + wait * 1000}"></span>s</p>` : '';
  const anim = live && !dropped.has(`${roundKey(ctx)}:${i}:${m.moveNo}`);
  return `${chipsHTML(ctx, p, m.done || !live ? -1 : t)}${head}${timer}${boardHTML(m, live && !m.done && me === t && !busy, anim)}`;
}

function viewOf(ctx, ms, mine) {
  if (watching && watching.key === roundKey(ctx) && ms[watching.i]) return watching.i;
  if (mine >= 0) return mine;
  return Math.max(0, ms.findIndex(m => !m.done));
}

function viewHTML(ctx, ms, live) {
  const mine = ms.findIndex(m => listOf(m.p).includes(ctx.uid));
  const view = viewOf(ctx, ms, mine);
  const tabs = ms.length > 1 ? `<div class="mb-tabs">${ms.map((m, i) => `
    <button type="button" class="mb-tab ${i === view ? 'on' : ''}" data-mb-watch="${i}">${i === mine ? '⭐ ' : ''}Board ${i + 1}
      <small>${esc(listOf(m.p).map(id => (id === ctx.uid ? 'You' : ctx.name(id))).join(' v '))} · ${esc(shortStatus(ctx, m))}</small></button>`).join('')}</div>` : '';
  const note = live && mine < 0
    ? `<p class="tiny muted center">${ms.length > 1 ? "You're sitting out this round. Tap a board to watch it." : "You're watching this match."}</p>` : '';
  return `${tabs}${note}${ms.map((m, i) => `<section data-mb-view="${i}" ${i === view ? '' : 'hidden'}>${matchHTML(ctx, m, i, live)}</section>`).join('')}`;
}

function bindWatch(ctx, el) {
  el.querySelectorAll('[data-mb-watch]').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.mbWatch);
    watching = { key: roundKey(ctx), i };
    el.querySelectorAll('[data-mb-watch]').forEach(x => x.classList.toggle('on', x === b));
    el.querySelectorAll('[data-mb-view]').forEach(s => { s.hidden = Number(s.dataset.mbView) !== i; });
  }));
}

export default {
  id: 'connect-four',
  title: 'Connect Four',
  emoji: '🔴',
  short: 'Drop your discs and get four in a row before your friend does!',
  description: 'The classic two-player strategy game. Drop coloured discs into a 7 × 6 grid and be the first to line up four.',
  category: 'Board',
  players: '2+',
  minPlayers: 2,
  duration: '5–10 min',
  accent: '#2563eb',
  featured: true,
  rules: [
    'Two players take turns dropping a disc into one of the seven columns. It falls to the lowest free space.',
    'Line up four of your discs across, down or diagonally to win.',
    'If the grid fills up with no four in a row, it\'s a draw.',
    'With more than two players, everyone plays at once on their own board (pairs change every round), or one board plays while the rest watch. The host chooses.',
    'Win: +3. Draw: +1 each.'
  ],
  content: [],
  defaultRounds: 3,
  progressLabel: 'moved',
  options: [
    { key: 'boards', label: 'With more than two players', type: 'select', default: 'all', choices: [['all', 'Everyone plays at once (one board per pair)'], ['one', 'One board at a time, the rest watch']], help: 'Everyone plays at once: pairs change every round, so everyone meets everyone. With an odd number of players, one player sits out each round.' },
    { key: 'turnTime', label: 'Time per move', type: 'select', default: 30, choices: [[0, 'No limit'], [15, '15 seconds'], [30, '30 seconds'], [60, '60 seconds']], help: 'When time runs out, a random column is picked for that player.' }
  ],

  makeRound(ctx) {
    const pairs = pairUp(ctx.players.map(p => p.id), ctx.round, ctx.options.boards === 'one' ? 'one' : 'all');
    if (!pairs.length) return null;
    const now = ctx.now();
    return { data: { matches: pairs.map(p => ({ p, board: '.'.repeat(CELLS), turn: 0, moveNo: 0, turnAt: now, last: -1 })) } };
  },

  hostTick(ctx) {
    const ms = matchesOf(ctx.data);
    if (!ms.length) return null;
    const now = ctx.now(), key = roundKey(ctx), wait = Number(ctx.options.turnTime) || 0;
    const here = new Set(ctx.allPlayers.map(x => x.id));
    const patch = {};
    ms.forEach((m, i) => {
      if (!m || m.done) return;
      const p = listOf(m.p);
      if (p.length < 2) return;
      const set = o => Object.entries(o).forEach(([k, v]) => { patch[`matches/${i}/${k}`] = v; });
      if (!here.has(p[0]) || !here.has(p[1])) {
        set({ done: true, doneAt: now, winner: here.has(p[0]) ? 0 : here.has(p[1]) ? 1 : -1, forfeit: true });
        return;
      }
      const t = m.turn || 0, board = String(m.board);
      const mv = parseMove(ctx.votes[p[t]]);
      let col = null;
      if (mv && mv.n === m.moveNo && mv.x < COLS && board[mv.x] === '.') col = mv.x;
      else if (wait && now - (m.turnAt || 0) > wait * 1000) { const open = openCols(board); if (open.length) col = open[randInt(open.length)]; }
      if (col == null) return;
      const k = `${key}:${i}:${m.moveNo}`;
      if (applied.has(k)) return;
      applied.add(k);
      const idx = dropRow(board, col) * COLS + col;
      const nb = board.slice(0, idx) + String(t) + board.slice(idx + 1);
      const line = winLine(nb, idx);
      const out = { board: nb, last: idx, moveNo: m.moveNo + 1, turn: 1 - t, turnAt: now };
      if (line) Object.assign(out, { done: true, doneAt: now, winner: t, line });
      else if (!nb.includes('.')) Object.assign(out, { done: true, doneAt: now, winner: -1 });
      set(out);
    });
    return Object.keys(patch).length ? patch : null;
  },

  eligible: () => [],
  ready(ctx) {
    const ms = matchesOf(ctx.data);
    if (!ms.length || !ms.every(m => m && m.done)) return false;
    return ctx.now() - Math.max(...ms.map(m => m.doneAt || 0)) > 2500;
  },

  renderPlay(ctx) {
    const ms = matchesOf(ctx.data);
    if (!ms.length) return ctx.kit.waiting('Setting up the boards…');
    return viewHTML(ctx, ms, true);
  },

  bindPlay(ctx, el) {
    clearTimers();
    const ms = matchesOf(ctx.data);
    ms.forEach((m, i) => {
      dropped.add(`${roundKey(ctx)}:${i}:${m.moveNo}`);
      const p = listOf(m.p), mine = !m.done && p[m.turn || 0] === ctx.uid, wk = `${roundKey(ctx)}:${i}`;
      if (mine && !wasMine.get(wk)) { try { navigator.vibrate?.(60); } catch { /* not supported */ } }
      if (p.includes(ctx.uid)) wasMine.set(wk, mine);
    });
    bindWatch(ctx, el);
    el.querySelectorAll('[data-c4-until]').forEach(s => {
      const at = Number(s.dataset.c4Until);
      const tick = () => { s.textContent = Math.max(0, Math.ceil((at - ctx.now()) / 1000)); };
      tick();
      const id = setInterval(tick, 500);
      timers.push(() => clearInterval(id));
    });
    el.querySelectorAll('[data-c4-col]').forEach(b => b.addEventListener('click', () => {
      if (b.disabled) return;
      const sec = b.closest('[data-mb-view]');
      const i = Number(sec?.dataset.mbView || 0), m = ms[i];
      if (!m) return;
      sec.querySelectorAll('[data-c4-col]').forEach(x => { x.disabled = true; });
      pending.set(`${roundKey(ctx)}:${i}`, { n: m.moveNo, at: Date.now() });
      ctx.vote(`m${m.moveNo}:${b.dataset.c4Col}`);
    }));
  },

  reveal(ctx) {
    const ms = matchesOf(ctx.data), scores = {}, lines = [];
    ms.forEach(m => {
      const p = listOf(m.p), w = typeof m.winner === 'number' ? m.winner : -1;
      if (w >= 0 && p[w]) { scores[p[w]] = (scores[p[w]] || 0) + 3; lines.push(`${ctx.name(p[w])} beat ${ctx.name(p[1 - w])}`); }
      else if (m.done) { p.forEach(id => { scores[id] = (scores[id] || 0) + 1; }); lines.push(`${ctx.kit.names(ctx, p)} drew`); }
      else lines.push(`${ctx.kit.names(ctx, p)}: stopped early`);
    });
    return { result: { boards: ms.length }, scores, votesCast: 0, history: { emoji: '🔴', text: lines.join(' · ') } };
  },

  renderReveal(ctx) {
    const ms = matchesOf(ctx.data);
    const results = `<ul class="mb-results">${ms.map((m, i) => {
      const p = listOf(m.p), w = typeof m.winner === 'number' ? m.winner : -1;
      const text = w >= 0 ? `🏆 ${esc(ctx.name(p[w]))} beat ${esc(ctx.name(p[1 - w]))} <b>+3</b>` : m.done ? `🤝 ${esc(ctx.kit.names(ctx, p))} drew <b>+1 each</b>` : `${esc(ctx.kit.names(ctx, p))}: stopped early`;
      return `<li>${ms.length > 1 ? `<span class="tiny muted">Board ${i + 1}</span>` : ''}<span>${text}</span></li>`;
    }).join('')}</ul>`;
    return `${results}${viewHTML(ctx, ms, false)}`;
  },

  bindReveal(ctx, el) {
    clearTimers();
    bindWatch(ctx, el);
    const won = matchesOf(ctx.data).some(m => { const p = listOf(m.p); return m.winner >= 0 && p[m.winner] === ctx.uid; });
    const k = roundKey(ctx);
    if (won && !cheered.has(k)) { cheered.add(k); confetti(80); }
  }
};
