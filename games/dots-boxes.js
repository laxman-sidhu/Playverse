// Dots & Boxes: players take turns drawing a line between two neighbouring dots.
// Close the fourth side of a box to claim it and draw again. The player with the most boxes wins.
// The host picks the board size: any number of boxes per side from 2 to 30.
// Each player's boxes show their own emoji (or a unique symbol when emojis clash) in their own colour.
// Moves travel as votes ("m<move>:<line>"); the host's browser checks and applies them (hostTick).
// Points: 1 for every box you claim.
import { esc, randInt, shuffle } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';

const COLORS = ['#7c3aed', '#f97316', '#0ea5e9', '#ec4899', '#16a34a', '#eab308', '#ef4444', '#14b8a6', '#a855f7', '#64748b', '#84cc16', '#f43f5e'];
const SYMBOLS = ['●', '■', '▲', '◆', '★', '♥', '♣', '♠', '✚', '⬟', '⬢', '✱'];
const S = 60, M = 24, MAX = 30;
const applied = new Set(), pending = new Map(), wasMine = new Map();
let timers = [];
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const listOf = v => (Array.isArray(v) ? v.filter(Boolean) : Object.keys(v || {}).sort((a, b) => a - b).map(k => v[k]).filter(Boolean));
const parseMove = v => { const m = /^m(\d+):(\d+)$/.exec(String(v || '')); return m ? { n: Number(m[1]), x: Number(m[2]) } : null; };
const setAt = (s, i, ch) => s.slice(0, i) + ch + s.slice(i + 1);
const hCount = n => (n + 1) * n;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function boxesOf(n, line) {
  const h = hCount(n), out = [];
  if (line < h) {
    const r = Math.floor(line / n), c = line % n;
    if (r > 0) out.push((r - 1) * n + c);
    if (r < n) out.push(r * n + c);
  } else {
    const v = line - h, r = Math.floor(v / (n + 1)), c = v % (n + 1);
    if (c > 0) out.push(r * n + c - 1);
    if (c < n) out.push(r * n + c);
  }
  return out;
}
function sidesOf(n, b) {
  const r = Math.floor(b / n), c = b % n, h = hCount(n);
  return [r * n + c, (r + 1) * n + c, h + r * (n + 1) + c, h + r * (n + 1) + c + 1];
}
const countsOf = (d, order) => order.map((_, i) => [...String(d.boxes || '')].filter(ch => ch === i.toString(36)).length);

// Each player's mark: their emoji when every player has a different one, otherwise a unique symbol.
function marksOf(ctx, order) {
  const emo = order.map(id => {
    const a = ctx.player(id)?.avatar;
    const v = typeof a === 'string' ? a : (a?.emoji || (a?.type === 'emoji' ? a.value : ''));
    return v && !/^https?:/i.test(v) && [...String(v)].length <= 4 ? String(v) : '';
  });
  const unique = emo.every(Boolean) && new Set(emo).size === emo.length;
  return order.map((_, i) => (unique ? emo[i] : SYMBOLS[i % SYMBOLS.length]));
}

function turnBanner(ctx, id, verb, color) {
  const mine = id === ctx.uid;
  return `<div class="turn-live ${mine ? 'me' : ''}" style="--tc:${color}">
    <span class="tl-av">${avatarHTML(ctx.player(id), 'sm')}</span>
    <strong>${mine ? 'Your turn!' : `${esc(ctx.name(id))} is ${verb}`}</strong>
    ${mine ? '<span class="tl-go">👆</span>' : '<span class="tl-dots"><i></i><i></i><i></i></span>'}
  </div>`;
}

function boardSVG(d, order, marks, clickable) {
  const n = d.n, h = hCount(n), lines = String(d.lines || ''), boxes = String(d.boxes || '');
  const size = n * S + 2 * M;
  const big = n > 8;
  let svg = `<svg class="db-board" viewBox="0 0 ${size} ${size}" ${big ? `style="width:${n * 40 + 48}px;max-width:none"` : ''} role="img" aria-label="Dots and boxes board">`;
  for (let b = 0; b < n * n; b++) {
    const ch = boxes[b];
    if (!ch || ch === '.') continue;
    const i = parseInt(ch, 36), r = Math.floor(b / n), c = b % n, col = COLORS[i % COLORS.length];
    svg += `<g class="db-box"><rect x="${M + c * S + 5}" y="${M + r * S + 5}" width="${S - 10}" height="${S - 10}" rx="8" fill="${col}" fill-opacity=".3"/>
      <text x="${M + c * S + S / 2}" y="${M + r * S + S / 2}" fill="${col}">${esc(marks[i] || '?')}</text></g>`;
  }
  for (let i = 0; i < lines.length; i++) {
    let x1, y1, x2, y2;
    if (i < h) { const r = Math.floor(i / n), c = i % n; x1 = M + c * S; y1 = M + r * S; x2 = x1 + S; y2 = y1; }
    else { const v = i - h, r = Math.floor(v / (n + 1)), c = v % (n + 1); x1 = M + c * S; y1 = M + r * S; x2 = x1; y2 = y1 + S; }
    const pos = `x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`;
    if (lines[i] === '1') svg += `<line class="db-line on ${i === d.last ? 'last' : ''}" ${pos}/>`;
    else {
      svg += `<line class="db-line off" ${pos}/>`;
      if (clickable) svg += `<line class="db-hit" data-db-line="${i}" ${pos}/>`;
    }
  }
  for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++) svg += `<circle class="db-dot" cx="${M + c * S}" cy="${M + r * S}" r="6"/>`;
  return `<div class="db-wrap ${big ? 'big' : ''}">${svg}</svg></div>`;
}

function chipsHTML(ctx, d, order, marks, active) {
  const counts = countsOf(d, order);
  return `<div class="db-scores">${order.map((id, i) => `
    <span class="db-chip ${i === active ? 'on' : ''}" style="--c:${COLORS[i % COLORS.length]}"><i>${esc(marks[i])}</i>${avatarHTML(ctx.player(id), 'sm')}
      <span>${esc(id === ctx.uid ? 'You' : ctx.name(id))}</span><b>${counts[i]}</b></span>`).join('')}</div>`;
}

export default {
  id: 'dots-boxes',
  title: 'Dots & Boxes',
  emoji: '🔲',
  short: 'Draw lines between dots. Close a box to claim it and go again. Most boxes wins!',
  description: 'The classic pen-and-paper game. Take turns joining two dots; whoever draws the fourth side of a box claims it and gets another turn.',
  category: 'Board',
  players: '2+',
  minPlayers: 2,
  duration: '5–15 min',
  accent: '#4f46e5',
  featured: true,
  rules: [
    'Players take turns drawing one line between two neighbouring dots.',
    'Draw the fourth side of a box and it\'s yours: it fills with your colour and your mark, and you draw again.',
    'When every line is drawn, the player with the most boxes wins.',
    'Every box you claim is worth 1 point.'
  ],
  content: [],
  defaultRounds: 1,
  progressLabel: 'moved',
  options: [
    { key: 'size', label: 'Board size (boxes per side)', type: 'number', default: 4, min: 2, max: MAX, help: '4 makes a 5 × 5 dot grid. Try 10, 15, 20 or even 30 for a marathon. Big boards scroll.' },
    { key: 'turnTime', label: 'Time per turn', type: 'select', default: 30, choices: [[0, 'No limit'], [15, '15 seconds'], [30, '30 seconds'], [60, '60 seconds']], help: 'When time runs out, a random line is drawn for that player.' }
  ],

  makeRound(ctx) {
    const order = shuffle(ctx.players.map(p => p.id));
    if (order.length < 2) return null;
    const n = clamp(Math.round(Number(ctx.options.size) || 4), 2, MAX);
    return { data: { n, order, lines: '0'.repeat(2 * n * (n + 1)), boxes: '.'.repeat(n * n), turn: 0, moveNo: 0, turnAt: ctx.now(), last: -1 } };
  },

  hostTick(ctx) {
    const d = ctx.data, order = listOf(d.order);
    if (!order.length || d.done) return null;
    const now = ctx.now(), here = new Set(ctx.allPlayers.map(p => p.id));
    const t = (d.turn || 0) % order.length, who = order[t];
    if (!here.has(who)) {
      for (let k = 1; k <= order.length; k++) {
        const next = (t + k) % order.length;
        if (here.has(order[next])) return { turn: next, turnAt: now };
      }
      return { done: true, doneAt: now };
    }
    const lines = String(d.lines || '');
    const mv = parseMove(ctx.votes[who]);
    let line = null;
    if (mv && mv.n === d.moveNo && mv.x < lines.length && lines[mv.x] === '0') line = mv.x;
    else {
      const wait = Number(ctx.options.turnTime) || 0;
      if (wait && now - (d.turnAt || 0) > wait * 1000) {
        const free = [...lines].map((ch, i) => (ch === '0' ? i : -1)).filter(i => i >= 0);
        if (free.length) line = free[randInt(free.length)];
      }
    }
    if (line == null) return null;
    const k = `${roundKey(ctx)}:${d.moveNo}`;
    if (applied.has(k)) return null;
    applied.add(k);

    const nl = setAt(lines, line, '1');
    let boxes = String(d.boxes || ''), got = 0;
    for (const b of boxesOf(d.n, line)) {
      if (boxes[b] === '.' && sidesOf(d.n, b).every(s => nl[s] === '1')) { boxes = setAt(boxes, b, t.toString(36)); got++; }
    }
    const patch = { lines: nl, boxes, last: line, moveNo: d.moveNo + 1, turnAt: now };
    if (!got) patch.turn = (t + 1) % order.length;
    if (!nl.includes('0')) { patch.done = true; patch.doneAt = now; }
    return patch;
  },

  eligible: () => [],
  ready: ctx => !!ctx.data.done && ctx.now() - (ctx.data.doneAt || 0) > 2500,

  renderPlay(ctx) {
    const d = ctx.data, order = listOf(d.order);
    if (!order.length) return ctx.kit.waiting('Setting up the board…');
    const marks = marksOf(ctx, order);
    const t = (d.turn || 0) % order.length, who = order[t];
    const p = pending.get(roundKey(ctx));
    const busy = !!p && p.n === d.moveNo && Date.now() - p.at < 5000;
    const mine = who === ctx.uid && !d.done;
    const head = d.done
      ? '<p class="commentary">Every line is drawn! Counting the boxes…</p>'
      : turnBanner(ctx, who, 'drawing a line', COLORS[t % COLORS.length]);
    const hint = mine ? `<p class="tiny muted center">${busy ? 'Drawing…' : 'Tap between two dots to draw a line.'}</p>` : (order.includes(ctx.uid) ? '' : '<p class="tiny muted center">You\'re watching this game.</p>');
    const wait = Number(ctx.options.turnTime) || 0;
    const timer = wait && !d.done ? `<p class="tiny muted center">Auto-move in <span data-db-until="${(d.turnAt || 0) + wait * 1000}"></span>s</p>` : '';
    return `${chipsHTML(ctx, d, order, marks, d.done ? -1 : t)}${head}${hint}${timer}
      ${boardSVG(d, order, marks, mine && !busy)}
      <p class="tiny muted center">Close the fourth side of a box to claim it and go again.</p>`;
  },

  bindPlay(ctx, el) {
    clearTimers();
    const d = ctx.data, order = listOf(d.order);
    el.querySelectorAll('[data-db-until]').forEach(s => {
      const at = Number(s.dataset.dbUntil);
      const tick = () => { s.textContent = Math.max(0, Math.ceil((at - ctx.now()) / 1000)); };
      tick();
      const id = setInterval(tick, 500);
      timers.push(() => clearInterval(id));
    });
    const mine = !d.done && order[(d.turn || 0) % order.length] === ctx.uid;
    const wk = roundKey(ctx);
    if (mine && !wasMine.get(wk)) { try { navigator.vibrate?.(60); } catch { /* not supported */ } }
    wasMine.set(wk, mine);
    const svg = el.querySelector('.db-board');
    svg?.addEventListener('click', e => {
      const hit = e.target.closest('[data-db-line]');
      if (!hit || svg.dataset.sent) return;
      svg.dataset.sent = '1';
      hit.classList.add('pick');
      pending.set(roundKey(ctx), { n: d.moveNo, at: Date.now() });
      ctx.vote(`m${d.moveNo}:${hit.dataset.dbLine}`);
    });
  },

  reveal(ctx) {
    const d = ctx.data, order = listOf(d.order), counts = countsOf(d, order);
    const scores = {};
    order.forEach((id, i) => { if (counts[i]) scores[id] = counts[i]; });
    const max = Math.max(0, ...counts);
    const winners = max ? order.filter((_, i) => counts[i] === max) : [];
    return {
      result: { counts, winners, max },
      scores,
      votesCast: 0,
      history: { emoji: '🔲', text: winners.length ? `${ctx.kit.names(ctx, winners)} won with ${max} box${max === 1 ? '' : 'es'}` : 'No boxes claimed' }
    };
  },

  renderReveal(ctx) {
    const d = ctx.data, order = listOf(d.order), r = ctx.result || {}, w = r.winners || [];
    const marks = marksOf(ctx, order);
    const spot = w.length
      ? `<div class="winner-spot pop"><div class="avatar-row">${w.map(id => avatarHTML(ctx.player(id), w.length > 1 ? 'lg' : 'xl')).join('')}</div>
          <h2>${esc(ctx.kit.names(ctx, w))} ${w.length > 1 ? 'tie' : 'wins'}!</h2><p class="muted">${r.max} box${r.max === 1 ? '' : 'es'}</p></div>`
      : '<p class="commentary">No boxes were claimed this time.</p>';
    return `${spot}${chipsHTML(ctx, d, order, marks, -1)}${boardSVG(d, order, marks, false)}`;
  },

  bindReveal() { clearTimers(); }
};
