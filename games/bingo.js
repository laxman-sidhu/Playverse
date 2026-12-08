// Bingo (also called Housie or Tambola). Every player gets an N × N card of numbers from 1 to 100.
// Players take turns rolling the number ball. When a called number is on your card, tap it to mark it.
// Missed one? Any number that has already been called can still be marked; numbers still to come can't.
// Prizes: First Line +10 · Four Corners +10 · BINGO +25. One round is one complete game of Bingo.
// The host's browser draws every number and checks everyone's marked cards (hostTick).
import { esc, pick, shuffle } from '../js/utils.js';
import { avatarHTML, confetti, toast } from '../js/ui.js';

const MAX = 100;
const GAP = 1800;          // ms between two rolls, so everyone sees the ball land
const OUT_GRACE = 20000;   // time to mark missed numbers after the last number is called
const PRIZES = {
  line: { label: 'First Line', emoji: '➖', pts: 10 },
  corners: { label: 'Four Corners', emoji: '🔲', pts: 10 },
  bingo: { label: 'BINGO', emoji: '🎉', pts: 25 }
};
const animated = new Set();    // rolls whose animation already played in this tab
const announced = new Set();   // prizes already announced in this tab
let timers = [];
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const sizeOf = d => ([3, 4, 5].includes(Number(d?.n)) ? Number(d.n) : 5);
const calledOf = d => (Array.isArray(d?.called) ? d.called.map(Number) : []);
const cardsOf = d => d?.cards || {};
const rollKey = (ctx, d) => `${ctx.game.startedAt}:${ctx.round}:${calledOf(d).length}`;

// A player's vote holds their latest roll request and their marked boxes: "r<turn>.m<bitmask in base 36>".
const parseVote = v => {
  const m = /^r(-?\d+)\.m([0-9a-z]*)$/.exec(String(v || ''));
  return m ? { r: Number(m[1]), mask: m[2] ? parseInt(m[2], 36) || 0 : 0 } : { r: -1, mask: 0 };
};
const encodeVote = (r, mask) => `r${r}.m${(mask >>> 0).toString(36)}`;
const isMarked = (mask, i) => ((mask >>> i) & 1) === 1;
const maskOf = (ctx, id) => parseVote(ctx.votes?.[id]).mask;

// Column c holds numbers from its own slice of 1–100 (B 1–20, I 21–40 … on a 5 × 5 card).
function makeCard(n, free) {
  const cells = new Array(n * n);
  for (let c = 0; c < n; c++) {
    const lo = Math.floor((c * MAX) / n) + 1, hi = Math.floor(((c + 1) * MAX) / n);
    const nums = shuffle(range(lo, hi)).slice(0, n).sort((a, b) => a - b);
    for (let r = 0; r < n; r++) cells[r * n + c] = nums[r];
  }
  if (free && n % 2) cells[(n * n - 1) / 2] = 0;   // 0 = free square
  return cells;
}

const lineCache = {};
function linesOf(n) {
  if (lineCache[n]) return lineCache[n];
  const idx = range(0, n - 1), L = [];
  for (const r of idx) L.push(idx.map(c => r * n + c));
  for (const c of idx) L.push(idx.map(r => r * n + c));
  L.push(idx.map(i => i * n + i));
  L.push(idx.map(i => i * n + (n - 1 - i)));
  return (lineCache[n] = L);
}

// Only boxes the player marked AND whose number has been called count.
function progress(card, mask, called, n) {
  const cells = (card || []).map(Number);
  const hit = i => cells[i] === 0 || (isMarked(mask, i) && called.has(cells[i]));
  let lines = 0, near = n;
  for (const l of linesOf(n)) {
    const miss = l.filter(i => !hit(i)).length;
    if (!miss) lines++;
    else near = Math.min(near, miss);
  }
  const marked = cells.filter((_, i) => hit(i)).length;
  return { lines, near, marked, corners: [0, n - 1, n * (n - 1), n * n - 1].every(hit), full: cells.length > 0 && marked === cells.length };
}

const winsGoal = (goal, n, p) => (goal === 'full' ? p.full : goal === 'quick' ? p.lines >= 1 : p.lines >= n);

function order(ctx) {
  const cards = cardsOf(ctx.data);
  const active = new Set(ctx.players.map(p => p.id));
  return (ctx.data.order || []).filter(id => active.has(id) && cards[id]);
}
function current(ctx) {
  const o = order(ctx);
  return o.length ? o[(ctx.data.turnNo || 0) % o.length] : null;
}

function remaining(d) {
  const called = new Set(calledOf(d));
  let nums = range(1, MAX);
  if (d.pool !== 'all') {
    const on = new Set();
    Object.values(cardsOf(d)).forEach(c => (c || []).forEach(x => { if (Number(x)) on.add(Number(x)); }));
    nums = [...on];
  }
  return nums.filter(x => !called.has(x));
}

function cardHTML(card, n, mask, called, clickable) {
  const head = n === 5 ? 'BINGO'.split('').map(ch => `<div class="bingo-head">${ch}</div>`).join('') : '';
  const tag = clickable ? 'button' : 'div';
  return `<div class="bingo-card" style="--n:${n}">${head}${(card || []).map((x, i) => {
    const v = Number(x);
    if (!v) return '<div class="bingo-cell free hit">★<small>FREE</small></div>';
    const hit = isMarked(mask, i) && called.has(v);
    return `<${tag} ${clickable ? 'type="button" ' : ''}class="bingo-cell ${hit ? 'hit' : ''}" data-cell="${i}" data-num="${v}">${v}</${tag}>`;
  }).join('')}</div>`;
}

function announce(ctx) {
  const d = ctx.data, now = ctx.now();
  for (const [k, p] of Object.entries(d.prizes || {})) {
    const key = `${ctx.game.startedAt}:${ctx.round}:${k}`;
    if (announced.has(key)) continue;
    announced.add(key);
    if (!PRIZES[k] || now - Number(p.at || 0) > 8000) continue;   // old news
    const ids = p.ids || [];
    toast(`${PRIZES[k].emoji} ${ctx.kit.names(ctx, ids)} ${ids.length > 1 ? 'share' : 'wins'} ${PRIZES[k].label}! +${PRIZES[k].pts}`, 'success', 4500);
    if (ids.includes(ctx.uid)) confetti(k === 'bingo' ? 120 : 50);
  }
}

export default {
  id: 'bingo',
  title: 'Bingo (Housie)',
  emoji: '🎱',
  short: 'Take turns rolling numbers from 1 to 100. Spot them on your card, fill a line, shout BINGO!',
  description: 'Bingo, also known as Housie or Tambola. Everyone gets a card, players take turns rolling the number ball, and you mark your own card. Don\'t miss a number!',
  category: 'Party',
  players: '2+',
  minPlayers: 2,
  duration: '10–20 min',
  accent: '#e11d48',
  featured: true,
  rules: [
    'Everyone gets their own Bingo card. The host picks a 3 × 3, 4 × 4 or 5 × 5 card.',
    'Players take turns tapping Roll. A random number from 1 to 100 is called for everyone.',
    'If the number is on your card, tap it to mark it. Missed one? Every called number is listed below your card, and you can still mark it later. Numbers that haven\'t been called can\'t be marked.',
    'Prizes go to whoever marks the pattern first: First Line +10, Four Corners +10 and BINGO +25. Ties share the prize.'
  ],
  content: [],
  defaultRounds: 1,
  progressLabel: 'rolled',
  options: [
    { key: 'size', label: 'Card size', type: 'select', default: 5, choices: [[3, '3 × 3 (quick)'], [4, '4 × 4'], [5, '5 × 5 (classic)']] },
    { key: 'goal', label: 'To win', type: 'select', default: 'lines', choices: [['lines', 'B-I-N-G-O: as many full lines as the card is wide'], ['full', 'Full house: mark every number'], ['quick', 'Quick game: first full line wins']] },
    { key: 'pool', label: 'Numbers rolled', type: 'select', default: 'cards', choices: [['cards', '1–100, only numbers on someone\'s card (faster)'], ['all', 'Any number from 1–100 (classic, slower)']] },
    { key: 'free', label: 'Free centre square (3 × 3 and 5 × 5)', type: 'toggle', default: true },
    { key: 'turnTime', label: 'Roll automatically if a player waits', type: 'select', default: 15, choices: [[0, 'Never'], [10, 'After 10 seconds'], [15, 'After 15 seconds'], [30, 'After 30 seconds']] }
  ],

  makeRound(ctx) {
    const n = [3, 4, 5].includes(Number(ctx.options.size)) ? Number(ctx.options.size) : 5;
    const ids = shuffle(ctx.players.map(p => p.id));
    if (!ids.length) return null;
    const free = ctx.options.free !== false;
    return {
      data: {
        n,
        cards: Object.fromEntries(ids.map(id => [id, makeCard(n, free)])),
        order: ids,
        turnNo: 0,
        turnAt: ctx.now(),
        called: [],
        prizes: {},
        goal: ['lines', 'full', 'quick'].includes(ctx.options.goal) ? ctx.options.goal : 'lines',
        pool: ctx.options.pool === 'all' ? 'all' : 'cards'
      }
    };
  },

  eligible: () => [],
  ready(ctx) {
    const d = ctx.data, now = ctx.now();
    if (d.done) return now - (d.doneAt || d.last?.at || 0) > 2600;
    return !!d.outAt && now - d.outAt > OUT_GRACE;
  },

  // HOST, every second: draw a number when the player on turn rolls, and check marked cards for prizes.
  hostTick(ctx) {
    const d = ctx.data;
    if (!d.cards || d.done) return null;
    const now = ctx.now(), n = sizeOf(d), goal = d.goal || 'lines';
    const patch = {};

    const who = current(ctx), turnNo = d.turnNo || 0;
    if (who && !d.outAt && !(d.last && now - (d.last.at || 0) < GAP)) {
      const rolled = parseVote(ctx.votes[who]).r === turnNo;
      const wait = Number(ctx.options.turnTime) || 0;
      const late = wait > 0 && now - (d.turnAt || 0) > wait * 1000;
      if (rolled || late) {
        const left = remaining(d);
        if (!left.length) patch.outAt = now;
        else {
          const num = pick(left);
          Object.assign(patch, { called: [...calledOf(d), num], last: { n: num, by: who, auto: !rolled, at: now }, turnNo: turnNo + 1, turnAt: now });
        }
      }
    }

    const set = new Set(calledOf(d));
    const prog = Object.entries(cardsOf(d)).map(([id, card]) => [id, progress(card, maskOf(ctx, id), set, n)]);
    const prizes = { ...(d.prizes || {}) };
    let changed = false;
    const award = (key, test) => {
      if (prizes[key]) return;
      const ids = prog.filter(([, p]) => test(p)).map(([id]) => id);
      if (ids.length) { prizes[key] = { ids, at: now }; changed = true; }
    };
    if (goal !== 'quick') award('line', p => p.lines >= 1);
    award('corners', p => p.corners);
    award('bingo', p => winsGoal(goal, n, p));
    if (changed) {
      patch.prizes = prizes;
      if (prizes.bingo) { patch.done = true; patch.doneAt = now; }
    }
    return Object.keys(patch).length ? patch : null;
  },

  renderPlay(ctx) {
    const d = ctx.data, n = sizeOf(d), goal = d.goal || 'lines';
    const called = calledOf(d), last = d.last || null;
    const pending = last && !animated.has(rollKey(ctx, d)) && !reduced() ? Number(last.n) : null;
    const seen = new Set(called.filter(x => x !== pending));
    const who = current(ctx), turnNo = d.turnNo || 0;
    const prizes = d.prizes || {};
    const me = parseVote(ctx.myVote);

    const ball = `<div class="bingo-top">
        <div class="bingo-ball ${last ? '' : 'empty'}" data-ball>${pending ? '🎲' : last ? Number(last.n) : '?'}</div>
        <p class="tiny muted">${last ? `Call ${called.length} · ${last.auto ? 'auto-rolled for' : 'rolled by'} ${esc(ctx.name(last.by))}` : 'No numbers yet. First roll coming up!'}</p>
      </div>`;

    let action;
    if (d.done) action = '<p class="commentary">🎉 BINGO! Results coming up…</p>';
    else if (d.outAt) action = `<p class="commentary">Every number has been called! Mark anything you missed. <span data-out-left="${d.outAt + OUT_GRACE}"></span></p>`;
    else if (who && who === ctx.uid) {
      action = me.r === turnNo
        ? ctx.kit.waiting('Rolling…')
        : `<button type="button" class="btn btn-primary btn-xl spin-btn" data-bingo-roll="${turnNo}">🎲 Roll a number!</button>`;
    } else action = `<p class="muted">${who ? `Waiting for ${esc(ctx.name(who))} to roll…` : 'Waiting for players…'}</p>`;
    const wait = Number(ctx.options.turnTime) || 0;
    const auto = wait && who && !d.done && !d.outAt ? `<p class="tiny muted center" data-auto-roll="${(d.turnAt || 0) + wait * 1000}"></p>` : '';

    const keys = goal === 'quick' ? ['corners', 'bingo'] : ['line', 'corners', 'bingo'];
    const chips = keys.map(k => {
      const P = PRIZES[k], won = prizes[k];
      return `<span class="prize-chip ${won ? 'won' : ''}">${P.emoji} ${P.label} +${P.pts}${won ? ` · ${esc(ctx.kit.names(ctx, won.ids || []))}` : ''}</span>`;
    }).join('');

    const card = cardsOf(d)[ctx.uid];
    let mine = '<p class="muted center">You joined mid-game, so there\'s no card for you this time. You\'ll get one in the next game!</p>';
    if (card) {
      const p = progress(card, me.mask, seen, n);
      const track = goal === 'lines'
        ? `<div class="bingo-letters" aria-label="${p.lines} of ${n} lines">${'BINGO'.slice(0, n).split('').map((ch, i) => `<span class="${i < p.lines ? 'on' : ''}">${ch}</span>`).join('')}</div>`
        : `<p class="bingo-me">${goal === 'full' ? `${p.marked}/${n * n} marked` : 'The first full line wins!'}</p>`;
      const hint = !winsGoal(goal, n, p) && p.near === 1 ? '<p class="bingo-me hot">🔥 One box away from a line!</p>' : '';
      mine = `${track}<p class="bingo-tip">Tap a number on your card when it's called.</p>${cardHTML(card, n, me.mask, seen, !d.done)}${hint}`;
    }

    const others = order(ctx).filter(id => id !== ctx.uid).map(id => {
      const p = progress(cardsOf(d)[id], maskOf(ctx, id), seen, n);
      return `<span class="status-chip ${p.near === 1 ? 'waiting' : ''}">${avatarHTML(ctx.player(id), 'sm')}<span>${esc(ctx.name(id))}</span><b>${goal === 'full' ? `${p.marked}/${n * n}` : `${p.lines} line${p.lines === 1 ? '' : 's'}`}</b></span>`;
    }).join('');

    const list = called.filter(x => x !== pending).reverse();
    return `
      ${ctx.kit.turn(ctx, who)}
      ${ball}
      <div class="center">${action}</div>
      ${auto}
      <div class="bingo-prizes">${chips}</div>
      ${mine}
      ${others ? `<div class="bingo-others">${others}</div>` : ''}
      <div class="bingo-called-wrap">
        <h4>Called numbers (${list.length})</h4>
        ${list.length ? `<div class="bingo-called">${list.map(x => `<span>${x}</span>`).join('')}</div>` : '<p class="bingo-tip">None yet</p>'}
      </div>`;
  },

  bindPlay(ctx, el) {
    clearTimers();
    const d = ctx.data, last = d.last;
    const key = rollKey(ctx, d);
    let pending = null;
    const ball = el.querySelector('[data-ball]');
    if (last && ball && !animated.has(key) && !reduced()) {
      animated.add(key);
      pending = Number(last.n);
      ball.classList.add('rolling');
      let i = 0;
      const id = setInterval(() => {
        ball.textContent = 1 + Math.floor(Math.random() * MAX);
        if (++i < 14) return;
        clearInterval(id);
        pending = null;
        ball.textContent = Number(last.n);
        ball.classList.remove('rolling');
        ball.classList.add('landed');
        const row = el.querySelector('.bingo-called');
        if (row) row.insertAdjacentHTML('afterbegin', `<span>${Number(last.n)}</span>`);
      }, 70);
      timers.push(() => clearInterval(id));
    } else animated.add(key);
    announce(ctx);

    const me = parseVote(ctx.myVote);
    let r = me.r, mask = me.mask;
    el.querySelector('[data-bingo-roll]')?.addEventListener('click', e => {
      const b = e.currentTarget;
      b.disabled = true;
      r = Number(b.dataset.bingoRoll);
      ctx.vote(encodeVote(r, mask));
    });

    const calledNow = () => { const s = new Set(calledOf(d)); if (pending != null) s.delete(pending); return s; };
    el.querySelectorAll('button.bingo-cell').forEach(b => b.addEventListener('click', () => {
      const i = Number(b.dataset.cell), num = Number(b.dataset.num);
      const called = calledNow();
      if (!called.has(num)) {
        b.classList.remove('shake');
        void b.offsetWidth;
        b.classList.add('shake');
        toast(`${num} hasn't been called yet`, 'warn', 1800);
        return;
      }
      if (isMarked(mask, i)) return;
      mask = (mask | (1 << i)) >>> 0;
      b.classList.add('hit', 'just');
      ctx.vote(encodeVote(r, mask));
    }));

    const tickText = (sel, attr, text) => {
      const a = el.querySelector(sel);
      if (!a) return;
      const at = Number(a.getAttribute(attr));
      const tick = () => { a.textContent = text(Math.ceil((at - ctx.now()) / 1000)); };
      tick();
      const id = setInterval(tick, 500);
      timers.push(() => clearInterval(id));
    };
    tickText('[data-auto-roll]', 'data-auto-roll', s => (s > 0 ? `Auto-roll in ${s}s` : 'Auto-rolling…'));
    tickText('[data-out-left]', 'data-out-left', s => (s > 0 ? `Results in ${s}s` : 'Results coming up…'));
  },

  reveal(ctx) {
    const d = ctx.data, n = sizeOf(d), set = new Set(calledOf(d)), prizes = d.prizes || {};
    const scores = {};
    for (const [k, p] of Object.entries(prizes)) for (const id of p.ids || []) scores[id] = (scores[id] || 0) + (PRIZES[k]?.pts || 0);
    const marks = Object.fromEntries(Object.keys(cardsOf(d)).map(id => [id, maskOf(ctx, id)]));
    const standings = Object.entries(cardsOf(d))
      .map(([id, card]) => ({ id, ...progress(card, marks[id], set, n) }))
      .sort((a, b) => b.lines - a.lines || b.marked - a.marked)
      .map(s => ({ id: s.id, lines: s.lines, marked: s.marked }));
    const w = prizes.bingo?.ids || [];
    return {
      result: { prizes, standings, marks, calls: set.size, out: !!d.outAt && !w.length },
      scores,
      votesCast: 0,
      history: { emoji: '🎱', text: w.length ? `BINGO for ${ctx.kit.names(ctx, w)} after ${set.size} calls` : `No BINGO after ${set.size} calls` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {}, d = ctx.data, n = sizeOf(d), set = new Set(calledOf(d));
    const prizes = r.prizes || {}, w = prizes.bingo?.ids || [];
    const spot = w.length
      ? `<div class="winner-spot pop"><div class="avatar-row">${w.map(id => avatarHTML(ctx.player(id), w.length > 1 ? 'lg' : 'xl')).join('')}</div>
          <h2>BINGO! ${esc(ctx.kit.names(ctx, w))}</h2><p class="muted">after ${r.calls || set.size} numbers</p></div>`
      : `<p class="commentary">${r.out ? 'Every number has been called!' : 'The game was stopped early.'} No BINGO this time.</p>`;
    const list = Object.keys(PRIZES).filter(k => prizes[k]).map(k =>
      `<li><span>${PRIZES[k].emoji} ${PRIZES[k].label}</span><strong>${esc(ctx.kit.names(ctx, prizes[k].ids || []))}</strong><em>+${PRIZES[k].pts}</em></li>`).join('');
    const card = cardsOf(d)[ctx.uid];
    const myMask = Number(r.marks?.[ctx.uid]) || 0;
    const rows = (r.standings || []).map((s, i) =>
      `<li class="lb-row ${i === 0 ? 'lb-first' : ''}"><span class="lb-rank">${i + 1}</span>${avatarHTML(ctx.player(s.id), 'sm')}<span class="lb-name">${esc(ctx.name(s.id))}</span><span class="tiny muted">${s.lines} line${s.lines === 1 ? '' : 's'} · ${s.marked}/${n * n}</span></li>`).join('');
    return `${spot}
      ${list ? `<ul class="bingo-prize-list">${list}</ul>` : ''}
      ${card ? `<h3 class="center">Your card</h3>${cardHTML(card, n, myMask, set, false)}` : ''}
      ${rows ? `<h3>All cards</h3><ol class="leaderboard">${rows}</ol>` : ''}`;
  },

  bindReveal(ctx) {
    clearTimers();
    const w = ctx.result?.prizes?.bingo?.ids || [];
    const k = `${ctx.game.startedAt}:${ctx.round}:won`;
    if (w.includes(ctx.uid) && !announced.has(k)) { announced.add(k); confetti(120); }
  }
};
