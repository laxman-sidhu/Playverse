// Draw & Guess: the drawer picks one of three secret words and draws it; everyone else races to guess.
// Faster correct guesses earn more: first +3, second +2, then +1 each. The drawer gets +1 for every correct guesser.
// Strokes are stored at rooms/ROOMCODE/canvas/ROUND. Only the current drawer can add them (see the database rules).
import { esc, answerMatches } from '../js/utils.js';
import { avatarHTML, toast } from '../js/ui.js';
import { db } from '../js/database.js';

const CHOOSE_MS = 15000;
const W = 1000, H = 750;   // drawing coordinates (4:3), scaled to any screen size
const COLORS = ['#111827', '#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#92400e', '#ffffff'];
const SIZES = [5, 12, 26];
const GUESS_PTS = [3, 2];
let board = null;          // the live drawing board, kept across screen re-renders
let timers = [];
let warned = false;
const seen = new Map();    // HOST: last guess processed per player, per round
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const isLetter = ch => /[\p{L}\p{N}]/u.test(ch);
const maskOf = (word, shown = []) => [...word].map((ch, i) => (!isLetter(ch) || shown.includes(i) ? ch : '_')).join('');

/* ── drawing board ── */
function parsePts(p) {
  return String(p || '').split(' ').map(s => s.split(',').map(Number)).filter(a => a.length === 2 && a.every(Number.isFinite));
}
function paint(g, s) {
  const pts = parsePts(s.p);
  if (!pts.length) return;
  const w = Number(s.w) || 12;
  g.strokeStyle = g.fillStyle = s.c || '#111827';
  g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
  if (pts.length === 1) { g.beginPath(); g.arc(pts[0][0], pts[0][1], w / 2, 0, Math.PI * 2); g.fill(); return; }
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.stroke();
}
function wipe(b) { b.g.fillStyle = '#ffffff'; b.g.fillRect(0, 0, W, H); }
function redraw(b) {
  let list = [];
  for (const s of b.strokes) {
    if (!s) continue;
    if (s.k === 'clear') list = [];
    else if (s.k === 'undo') { const last = [...list].reverse().find(x => x.s); if (last) list = list.filter(x => x.s !== last.s); }
    else if (s.k === 'line') list.push(s);
  }
  wipe(b);
  list.forEach(s => paint(b.g, s));
}
function sync(b, v) {
  const keys = Object.keys(v).sort();
  const grows = b.keys.length <= keys.length && b.keys.every((k, i) => keys[i] === k);
  const fresh = grows ? keys.slice(b.keys.length) : null;
  b.keys = keys;
  b.strokes = keys.map(k => v[k]);
  if (!fresh || fresh.some(k => v[k]?.k !== 'line')) redraw(b);
  else fresh.forEach(k => paint(b.g, v[k]));
  if (b.cur && b.cur.pts.length) paint(b.g, { p: b.cur.pts.map(q => q.join(',')).join(' '), c: b.cur.c, w: b.cur.w });
}
function send(b, stroke) {
  const p = db.push(b.path, stroke);
  p?.catch?.(() => {
    if (warned) return;
    warned = true;
    toast('Drawing needs the updated Firebase rules. Publish database.rules.json again in the Firebase console.', 'error', 8000);
  });
}
function point(b, e) {
  const r = b.canvas.getBoundingClientRect();
  return [
    Math.round(Math.min(W, Math.max(0, ((e.clientX - r.left) / r.width) * W))),
    Math.round(Math.min(H, Math.max(0, ((e.clientY - r.top) / r.height) * H)))
  ];
}
function flush(b) {
  const cur = b.cur;
  if (!cur || cur.sent >= cur.pts.length) return;
  const pts = cur.pts.slice(Math.max(0, cur.sent - 1));
  cur.sent = cur.pts.length;
  send(b, { k: 'line', c: cur.c, w: cur.w, s: cur.s, p: pts.map(q => q.join(',')).join(' ').slice(0, 4000) });
}
function down(b, e) {
  if (!b.drawer || e.button > 0) return;
  e.preventDefault();
  const c = b.eraser ? '#ffffff' : b.color, w = b.eraser ? 40 : b.size;
  b.cur = { pts: [point(b, e)], sent: 0, c, w, s: Math.random().toString(36).slice(2, 10) };
  paint(b.g, { p: b.cur.pts[0].join(','), c, w });
  clearInterval(b.timer);
  b.timer = setInterval(() => flush(b), 120);
}
function move(b, e) {
  if (!b.cur) return;
  const p = point(b, e), last = b.cur.pts[b.cur.pts.length - 1];
  if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 3) return;
  b.cur.pts.push(p);
  paint(b.g, { p: `${last.join(',')} ${p.join(',')}`, c: b.cur.c, w: b.cur.w });
}
function up(b) {
  if (!b.cur) return;
  clearInterval(b.timer);
  flush(b);
  b.cur = null;
}
let windowBound = false;
function bindWindow() {
  if (windowBound) return;
  windowBound = true;
  window.addEventListener('pointermove', e => { if (board?.cur) move(board, e); });
  window.addEventListener('pointerup', () => { if (board) up(board); });
  window.addEventListener('pointercancel', () => { if (board) up(board); });
}
function ensureBoard(ctx) {
  const key = roundKey(ctx);
  if (board && board.key === key) return board;
  if (board) { try { board.off?.(); } catch { /* ignore */ } clearInterval(board.timer); }
  const wrap = document.createElement('div');
  wrap.className = 'dg-board';
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  wrap.append(canvas);
  const b = { key, wrap, canvas, g: canvas.getContext('2d'), keys: [], strokes: [], drawer: false, color: COLORS[0], size: SIZES[1], eraser: false, cur: null, timer: null, path: ctx.session.path(`canvas/${ctx.round}`) };
  wipe(b);
  canvas.addEventListener('pointerdown', e => down(b, e));
  b.off = db.on(b.path, v => sync(b, v || {}), () => {});
  board = b;
  bindWindow();
  return b;
}
function attach(ctx, el, canDraw) {
  const slot = el.querySelector('[data-dg-slot]');
  if (!slot) return null;
  const b = ensureBoard(ctx);
  b.drawer = canDraw;
  b.wrap.classList.toggle('can-draw', canDraw);
  slot.replaceWith(b.wrap);
  return b;
}
function bindTools(b, el) {
  const mark = () => {
    el.querySelectorAll('[data-dg-color]').forEach(x => x.classList.toggle('on', !b.eraser && x.dataset.dgColor === b.color));
    el.querySelectorAll('[data-dg-size]').forEach(x => x.classList.toggle('on', Number(x.dataset.dgSize) === b.size));
    el.querySelector('[data-dg-eraser]')?.classList.toggle('on', b.eraser);
  };
  el.querySelectorAll('[data-dg-color]').forEach(x => x.addEventListener('click', () => { b.color = x.dataset.dgColor; b.eraser = false; mark(); }));
  el.querySelectorAll('[data-dg-size]').forEach(x => x.addEventListener('click', () => { b.size = Number(x.dataset.dgSize); mark(); }));
  el.querySelector('[data-dg-eraser]')?.addEventListener('click', () => { b.eraser = !b.eraser; mark(); });
  el.querySelector('[data-dg-undo]')?.addEventListener('click', () => send(b, { k: 'undo' }));
  el.querySelector('[data-dg-clear]')?.addEventListener('click', () => send(b, { k: 'clear' }));
  mark();
}

/* ── screen pieces ── */
function hintHTML(hint) {
  return `<div class="dg-hint" aria-label="Hint">${[...String(hint || '')].map(ch => (ch === ' ' ? '<i class="gap"></i>' : `<b>${ch === '_' ? '' : esc(ch)}</b>`)).join('')}</div>`;
}
function feedHTML(ctx) {
  const d = ctx.data, f = d.feed || {};
  const items = (Array.isArray(f) ? f : Object.keys(f).sort((a, b) => a - b).map(k => f[k])).filter(Boolean).slice(-14);
  const ok = Object.entries(d.correct || {}).sort((a, b) => a[1] - b[1]).map(([id]) => id);
  return `<div class="dg-side">
    ${ok.length ? `<div class="dg-correct">${ok.map((id, i) => `<span class="status-chip done">${avatarHTML(ctx.player(id), 'sm')}<span>${esc(ctx.name(id))}</span><b>+${GUESS_PTS[i] ?? 1}</b></span>`).join('')}</div>` : ''}
    <ul class="dg-feed" data-dg-feed>${items.map(x => (x.ok
      ? `<li class="ok">✅ <strong>${esc(ctx.name(x.id))}</strong> guessed the word!</li>`
      : `<li><strong>${esc(ctx.name(x.id))}:</strong> ${esc(x.t)}</li>`)).join('') || '<li class="muted">Guesses show up here.</li>'}</ul>
  </div>`;
}
function countdowns(ctx, el) {
  el.querySelectorAll('[data-dg-until]').forEach(t => {
    const at = Number(t.dataset.dgUntil);
    const tick = () => {
      const s = Math.max(0, Math.ceil((at - ctx.now()) / 1000));
      t.textContent = s;
      t.classList.toggle('urgent', s <= 10);
    };
    tick();
    const id = setInterval(tick, 500);
    timers.push(() => clearInterval(id));
  });
}

export default {
  id: 'draw-guess',
  title: 'Draw & Guess',
  emoji: '🎨',
  short: 'One player draws a secret word, everyone else races to guess it.',
  description: 'Pick a word, grab the brush and draw while your friends shout (type) their guesses. The faster you guess, the more you score.',
  category: 'Party',
  players: '2+',
  minPlayers: 2,
  duration: '10–25 min',
  accent: '#10b981',
  featured: true,
  rules: [
    'Each round one player is the drawer. They get three secret words and pick one (if time runs out, one is picked for them).',
    'The drawer draws the word. No letters or numbers! Everyone else types guesses.',
    'Wrong guesses appear in the guess list. Correct guesses stay hidden, so others can\'t copy them. Small typos still count.',
    'First correct guess +3, second +2, everyone after +1. The drawer gets +1 for every player who guesses it.'
  ],
  content: ['drawWords'],
  categorySheet: 'drawWords',
  defaultRounds: 6,
  progressLabel: 'guessed',
  options: [
    { key: 'drawTime', label: 'Drawing time', type: 'select', default: 80, choices: [[60, '60 seconds'], [80, '80 seconds'], [100, '100 seconds'], [120, '2 minutes']] },
    { key: 'difficulty', label: 'Word difficulty', type: 'select', default: 'any', choices: [['any', 'Any'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']] }
  ],

  async makeRound(ctx) {
    const drawer = ctx.turnPlayer();
    if (!drawer) return null;
    const words = [];
    for (let i = 0; i < 3; i++) {
      const r = ctx.draw('drawWords', { difficulty: ctx.options.difficulty });
      if (r?.word) words.push(String(r.word).trim().slice(0, 40));
    }
    if (!words.length) return null;
    try { await db.remove(ctx.session.path('canvas')); } catch { /* rules not published yet */ }
    return {
      turn: drawer,
      data: { drawer, stage: 'choose', chooseEndsAt: ctx.now() + CHOOSE_MS, hint: '', len: 0, feedN: 0 },
      secret: { [drawer]: { choices: words } },
      hostOnly: { choices: words }
    };
  },

  // HOST, every second: lock in the chosen word, check guesses and reveal letters as hints.
  async hostTick(ctx) {
    const d = ctx.data, now = ctx.now();
    if (d.stage === 'choose') {
      const choices = ctx.hostData?.choices || [];
      if (!choices.length) return null;
      const m = /^pick:(\d)$/.exec(String(ctx.votes[d.drawer] || ''));
      const present = ctx.players.some(p => p.id === d.drawer);
      if (!m && now < d.chooseEndsAt && present) return null;
      const word = choices[m ? Math.min(Number(m[1]), choices.length - 1) : Math.floor(Math.random() * choices.length)];
      await db.update(ctx.session.path(), { 'hostOnly/word': word, [`secret/${d.drawer}/word`]: word });
      const drawTime = Number(ctx.options.drawTime) || 80;
      return { stage: 'draw', drawAt: now, drawEndsAt: now + drawTime * 1000, hint: maskOf(word), len: [...word].filter(isLetter).length };
    }
    if (d.stage !== 'draw') return null;
    const word = ctx.hostData?.word;
    if (!word) return null;
    const patch = {};
    const key = roundKey(ctx);
    let last = seen.get(key);
    if (!last) { last = {}; seen.set(key, last); }
    let feedN = d.feedN || 0;
    const correct = { ...(d.correct || {}) };
    for (const p of ctx.players) {
      if (p.id === d.drawer || correct[p.id]) continue;
      const raw = ctx.votes[p.id];
      if (typeof raw !== 'string' || raw === last[p.id]) continue;
      last[p.id] = raw;
      const text = raw.replace(/^\d+\|/, '').trim().slice(0, 60);
      if (!text) continue;
      if (answerMatches(text, [word])) {
        correct[p.id] = now;
        patch[`correct/${p.id}`] = now;
        patch[`feed/${feedN++}`] = { id: p.id, ok: true };
      } else {
        patch[`feed/${feedN++}`] = { id: p.id, t: text };
      }
    }
    if (feedN !== (d.feedN || 0)) patch.feedN = feedN;

    // Hints: reveal a letter at half time and another at three quarters (never more than a third of the word).
    const letters = [...word].map((ch, i) => (isLetter(ch) ? i : -1)).filter(i => i >= 0);
    const hint = [...String(d.hint || maskOf(word))];
    const shown = letters.filter(i => hint[i] && hint[i] !== '_');
    const frac = (now - (d.drawAt || now)) / Math.max(1, (d.drawEndsAt || now) - (d.drawAt || now));
    const want = Math.min(frac >= 0.75 ? 2 : frac >= 0.5 ? 1 : 0, Math.floor(letters.length / 3));
    if (shown.length < want) {
      const hidden = letters.filter(i => !shown.includes(i));
      const pickI = hidden[Math.floor(Math.random() * hidden.length)];
      patch.hint = maskOf(word, [...shown, pickI]);
    }
    return Object.keys(patch).length ? patch : null;
  },

  eligible: () => [],
  ready(ctx) {
    const d = ctx.data;
    if (!ctx.players.some(p => p.id === d.drawer)) return true;
    if (d.stage !== 'draw') return false;
    const guessers = ctx.players.filter(p => p.id !== d.drawer);
    const allIn = guessers.length > 0 && guessers.every(p => d.correct?.[p.id]);
    return allIn || ctx.now() >= d.drawEndsAt;
  },

  renderPlay(ctx) {
    const d = ctx.data, drawing = ctx.uid === d.drawer;
    const banner = ctx.kit.turn(ctx, d.drawer);
    if (d.stage !== 'draw') {
      if (!drawing) return `${banner}${ctx.kit.waiting(`${ctx.name(d.drawer)} is choosing a word…`)}`;
      const words = ctx.secret?.choices || [];
      if (!words.length) return `${banner}${ctx.kit.waiting('Getting your words…')}`;
      return `${banner}
        <h3 class="center">Pick a word to draw</h3>
        <div class="dg-choices">${words.map((w, i) => `<button type="button" class="btn btn-ghost btn-lg" data-dg-pick="${i}">${esc(w)}</button>`).join('')}</div>
        <p class="tiny muted center">One is picked at random in <span data-dg-until="${d.chooseEndsAt}"></span>s</p>`;
    }
    const myOk = !!d.correct?.[ctx.uid];
    const top = `<div class="dg-top">
        ${drawing
          ? `<p class="dg-word">✏️ Draw: <strong>${esc(ctx.secret?.word || '…')}</strong></p>`
          : `${hintHTML(d.hint)}<span class="tiny muted">${d.len || 0} letters</span>`}
        <span class="timer" data-dg-until="${d.drawEndsAt}"></span>
      </div>`;
    const tools = drawing ? `<div class="dg-tools">
        ${COLORS.map(c => `<button type="button" class="dg-color" data-dg-color="${c}" style="--c:${c}" aria-label="Colour ${c}"></button>`).join('')}
        <span class="dg-sep"></span>
        ${SIZES.map((s, i) => `<button type="button" class="dg-size" data-dg-size="${s}" aria-label="Brush size ${i + 1}"><i style="--s:${5 + i * 6}px"></i></button>`).join('')}
        <span class="dg-sep"></span>
        <button type="button" class="dg-btn" data-dg-eraser title="Eraser" aria-label="Eraser">🧽</button>
        <button type="button" class="dg-btn" data-dg-undo title="Undo" aria-label="Undo">↩️</button>
        <button type="button" class="dg-btn" data-dg-clear title="Clear" aria-label="Clear">🗑️</button>
      </div>` : '';
    const guess = drawing ? '<p class="tiny muted center">No letters or numbers in your drawing!</p>'
      : myOk
        ? `<div class="locked-in">✅ You got it${typeof ctx.myVote === 'string' ? `: <strong>${esc(ctx.myVote.replace(/^\d+\|/, ''))}</strong>` : ''}! Watch the others try.</div>`
        : `<form class="guess-form" data-dg-guess><input name="answer" maxlength="60" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type your guess…" aria-label="Your guess"><button class="btn btn-primary">Guess</button></form>`;
    return `${banner}${top}${tools}<div data-dg-slot></div>${guess}${feedHTML(ctx)}`;
  },

  bindPlay(ctx, el) {
    clearTimers();
    countdowns(ctx, el);
    const d = ctx.data;
    el.querySelectorAll('[data-dg-pick]').forEach(b => b.addEventListener('click', () => {
      el.querySelectorAll('[data-dg-pick]').forEach(x => { x.disabled = true; });
      ctx.vote('pick:' + b.dataset.dgPick);
    }));
    if (d.stage !== 'draw') return;
    const drawing = ctx.uid === d.drawer;
    const b = attach(ctx, el, drawing);
    if (b && drawing) bindTools(b, el);
    const feed = el.querySelector('[data-dg-feed]');
    if (feed) feed.scrollTop = feed.scrollHeight;
    const form = el.querySelector('[data-dg-guess]');
    form?.addEventListener('submit', e => {
      e.preventDefault();
      const input = form.elements.answer;
      const text = input.value.trim().slice(0, 60);
      if (!text) return;
      input.value = '';
      ctx.vote(`${Date.now() % 100000}|${text}`);
      input.focus();
    });
  },

  async reveal(ctx) {
    const d = ctx.data;
    const h = ctx.hostData || (await db.get(ctx.session.path('hostOnly'))) || {};
    const word = h.word || (h.choices || [])[0] || '?';
    const order = Object.entries(d.correct || {}).sort((a, b) => a[1] - b[1]).map(([id]) => id);
    const scores = {}, rows = [];
    order.forEach((id, i) => {
      const pts = GUESS_PTS[i] ?? 1;
      scores[id] = pts;
      rows.push({ id, pts, ms: Math.max(0, d.correct[id] - (d.drawAt || 0)) });
    });
    if (order.length && d.drawer) scores[d.drawer] = (scores[d.drawer] || 0) + order.length;
    return {
      result: { word, rows, drawer: d.drawer, drawerPts: order.length },
      scores,
      votesCast: 0,
      history: { emoji: '🎨', text: `${ctx.name(d.drawer)} drew "${word}": ${order.length} guessed it` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {}, rows = r.rows || [];
    return `
      <div class="reveal-title pop"><p class="muted">The word was…</p><h2 class="big-answer">🎨 ${esc(r.word || '?')}</h2></div>
      <div data-dg-slot></div>
      <p class="commentary">${rows.length ? `${rows.length} player${rows.length === 1 ? '' : 's'} guessed it. ${esc(ctx.name(r.drawer))} gets +${r.drawerPts}.` : 'Nobody guessed it! 😅'}</p>
      ${rows.length ? `<ol class="leaderboard">${rows.map((x, i) => `
        <li class="lb-row ${i === 0 ? 'lb-first' : ''}"><span class="lb-rank">${i + 1}</span>${avatarHTML(ctx.player(x.id), 'sm')}
          <span class="lb-name">${esc(ctx.name(x.id))} <small class="muted">· ${(x.ms / 1000).toFixed(1)}s</small></span><span class="lb-score">+${x.pts}</span></li>`).join('')}</ol>` : ''}`;
  },

  bindReveal(ctx, el) {
    clearTimers();
    attach(ctx, el, false);
  }
};
