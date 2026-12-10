// Code Breaker: everyone cracks the same secret code on their own.
// After every guess you get two clues: 🟢 right digit in the right place, 🟡 right digit in the wrong place.
// Each player has a limited number of wrong guesses. Crack it and you're locked in; run out and you're out for that code.
// Guesses travel as votes ("<attempt>|<digits>"). The host's browser checks them against the code in hostOnly
// and writes each player's clues to secret/<player>, so only that player sees them.
// Points: the first to crack the code gets as many points as there are players, the next one less, and so on.
import { esc, randInt } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';
import { db } from '../js/database.js';

const WAIT_MS = 10000;
const seen = new Map();      // HOST: guesses already checked, per round
const pending = new Map();   // this tab: the guess waiting for its clue
let timers = [];
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const listOf = v => (Array.isArray(v) ? v.filter(Boolean) : Object.keys(v || {}).sort((a, b) => a - b).map(k => v[k]).filter(Boolean));
const parse = s => { const [g = '', x, y] = String(s).split('|'); return { g, green: Number(x) || 0, yellow: Number(y) || 0 }; };
const histOf = v => listOf(v).map(parse);
const progOf = (d, id) => d.prog?.[id] || { n: 0, w: 0 };
const isGuess = (g, len, repeat) => new RegExp(`^\\d{${len}}$`).test(g) && (repeat || new Set(g).size === g.length);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function makeCode(len, repeat) {
  const digits = [];
  while (digits.length < len) {
    const d = randInt(10);
    if (repeat || !digits.includes(d)) digits.push(d);
  }
  return digits.join('');
}

// [green, yellow] for a guess: green = right digit in the right place, yellow = right digit in the wrong place.
export function clues(code, guess) {
  let green = 0;
  const inCode = {}, inGuess = {};
  for (let i = 0; i < code.length; i++) {
    if (guess[i] === code[i]) green++;
    else {
      inCode[code[i]] = (inCode[code[i]] || 0) + 1;
      inGuess[guess[i]] = (inGuess[guess[i]] || 0) + 1;
    }
  }
  let yellow = 0;
  for (const k of Object.keys(inGuess)) yellow += Math.min(inGuess[k], inCode[k] || 0);
  return [green, yellow];
}

function rowsHTML(list, len, small = false) {
  if (!list.length) return '';
  return `<ol class="cb-hist ${small ? 'small' : ''}">${list.map((x, i) => ({ ...x, i })).reverse().map(x => `
    <li class="${x.green === len ? 'win' : ''}">
      <span class="cb-n">${x.i + 1}</span>
      <span class="cb-digits">${[...x.g].map(c => `<span>${esc(c)}</span>`).join('')}</span>
      <span class="cb-clue"><span title="Right digit, right place">🟢 ${x.green}</span><span title="Right digit, wrong place">🟡 ${x.yellow}</span></span>
    </li>`).join('')}</ol>`;
}

export default {
  id: 'code-breaker',
  title: 'Code Breaker',
  emoji: '🔐',
  short: 'Crack the secret code with clues after every guess. The first to crack it scores the most!',
  description: 'Everyone gets the same secret code and cracks it on their own. After each guess you learn how many digits are right and in the right place, and how many are right but in the wrong place.',
  category: 'Deduction',
  players: '2+',
  minPlayers: 2,
  duration: '5–20 min',
  accent: '#0891b2',
  featured: true,
  rules: [
    'The game picks a secret code of 3, 4 or 5 digits. Everyone cracks the same code, on their own.',
    'Type a guess. You get two clues: 🟢 digits that are right and in the right place, and 🟡 digits that are in the code but in the wrong place.',
    'Your guesses and clues are private. Others only see how many tries you have used.',
    'Each player has a limited number of wrong guesses. Run out and you\'re out for that code. Crack it and you\'re locked in until everyone is done.',
    'The first to crack the code gets as many points as there are players, the next one less, and so on. Not cracked: 0.'
  ],
  content: [],
  defaultRounds: 3,
  progressLabel: 'cracked',
  options: [
    { key: 'digits', label: 'Code length', type: 'select', default: 4, choices: [[3, '3 digits (easy)'], [4, '4 digits (classic)'], [5, '5 digits (hard)']] },
    { key: 'tries', label: 'Wrong guesses allowed', type: 'select', default: 10, choices: [[6, '6'], [8, '8'], [10, '10'], [12, '12'], [15, '15'], [20, '20']] },
    { key: 'repeat', label: 'Digits can repeat (harder)', type: 'toggle', default: false },
    { key: 'timer', label: 'Time per code', type: 'select', default: 300, choices: [[0, 'No limit'], [180, '3 minutes'], [300, '5 minutes'], [600, '10 minutes']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const len = [3, 4, 5].includes(Number(ctx.options.digits)) ? Number(ctx.options.digits) : 4;
    const max = Math.min(30, Math.max(1, Number(ctx.options.tries) || 10));
    const repeat = !!ctx.options.repeat;
    return {
      data: { len, max, repeat },
      secret: null,
      hostOnly: { round: ctx.round, code: makeCode(len, repeat) }
    };
  },

  // HOST, every second: check new guesses and send each player their own clues.
  async hostTick(ctx) {
    const d = ctx.data, h = ctx.hostData || {};
    if (!h.code || h.round !== ctx.round) return null;
    const code = String(h.code), len = code.length, max = d.max || 10;
    const key = roundKey(ctx);
    let mem = seen.get(key);
    if (!mem) { mem = { raw: {}, list: {} }; seen.set(key, mem); }
    const now = ctx.now(), upd = {};
    for (const pl of ctx.players) {
      const id = pl.id, raw = ctx.votes[id];
      if (typeof raw !== 'string' || raw === mem.raw[id]) continue;
      mem.raw[id] = raw;
      const saved = listOf(h.hist?.[id]);
      const base = (mem.list[id] || []).length >= saved.length ? (mem.list[id] || []) : saved;
      const done = base.map(parse);
      if (done.some(x => x.green === len) || done.filter(x => x.green !== len).length >= max) continue;
      const m = /^(\d+)\|(\d+)$/.exec(raw);
      if (!m || Number(m[1]) !== base.length + 1 || !isGuess(m[2], len, d.repeat)) continue;
      const [green, yellow] = clues(code, m[2]);
      const list = [...base, `${m[2]}|${green}|${yellow}`];
      mem.list[id] = list;
      const wrong = list.map(parse).filter(x => x.green !== len).length;
      const prog = { n: list.length, w: wrong };
      if (green === len) prog.s = now;
      else if (wrong >= max) prog.o = true;
      upd[`hostOnly/hist/${id}`] = list;
      upd[`secret/${id}`] = { hist: list };
      upd[`game/data/prog/${id}`] = prog;
    }
    if (Object.keys(upd).length) await db.update(ctx.session.path(), upd);
    return null;
  },

  eligible: () => [],
  ready(ctx) {
    const d = ctx.data;
    return ctx.players.length > 0 && ctx.players.every(p => { const pr = progOf(d, p.id); return pr.s || pr.o; });
  },

  renderPlay(ctx) {
    const d = ctx.data, len = d.len || 4, max = d.max || 10;
    const hist = histOf(ctx.secret?.hist);
    const won = hist.some(x => x.green === len);
    const wrong = hist.filter(x => x.green !== len).length;
    const left = Math.max(0, max - wrong);
    const p = pending.get(roundKey(ctx));
    const waiting = !!p && p.n > hist.length && Date.now() - p.at < WAIT_MS;
    const slots = `<div class="cb-slots" aria-label="Secret code">${Array.from({ length: len }, () => '<b>?</b>').join('')}</div>`;

    let action;
    if (won) action = `<div class="locked-in">🔓 You cracked it in ${plural(hist.length, 'guess', 'guesses')}! Waiting for the others…</div>`;
    else if (left <= 0) action = '<p class="commentary">🔒 Out of guesses! The code is revealed at the end of the round.</p>';
    else {
      action = `
        <form class="cb-form" data-cb-form autocomplete="off" novalidate>
          <input name="cbGuess" inputmode="numeric" pattern="[0-9]*" maxlength="${len}" placeholder="${'•'.repeat(len)}" aria-label="Your guess" ${waiting ? 'disabled' : ''}>
          <button class="btn btn-primary" ${waiting ? 'disabled' : ''}>${waiting ? 'Checking…' : 'Try 🔑'}</button>
        </form>
        <p class="form-error center" data-cb-err></p>`;
    }

    const solvers = ctx.players.filter(pl => progOf(d, pl.id).s)
      .sort((a, b) => progOf(d, a.id).s - progOf(d, b.id).s).map(pl => pl.id);
    const board = ctx.players.map(pl => {
      const pr = progOf(d, pl.id), rank = solvers.indexOf(pl.id) + 1;
      const st = pr.s ? `🔓 #${rank}` : pr.o ? '🔒 out' : `🔐 ${pr.n || 0}`;
      return `<span class="status-chip ${pr.s ? 'done' : pr.o ? '' : 'waiting'}" title="${plural(pr.n || 0, 'guess', 'guesses')}">${avatarHTML(pl, 'sm')}<span>${esc(pl.id === ctx.uid ? 'You' : pl.nickname)}</span><b>${st}</b></span>`;
    }).join('');

    return `
      <div class="cb-head">${slots}
        <p class="muted">${len} digits · ${d.repeat ? 'digits can repeat' : 'every digit is different'} · <strong>${plural(left, 'wrong guess', 'wrong guesses')} left</strong></p>
      </div>
      ${action}
      <p class="tiny muted center cb-legend">🟢 right digit, right place · 🟡 right digit, wrong place</p>
      ${rowsHTML(hist, len)}
      ${hist.length ? '' : '<p class="tiny muted center">Example: if the code were 1234, guessing 1325 gives 🟢 1 (the 1) and 🟡 2 (the 3 and the 2).</p>'}
      <div class="status-strip cb-board">${board}</div>`;
  },

  bindPlay(ctx, el) {
    clearTimers();
    const form = el.querySelector('[data-cb-form]');
    if (!form) return;
    const d = ctx.data, len = d.len || 4;
    const hist = histOf(ctx.secret?.hist);
    const input = form.elements.cbGuess, btn = form.querySelector('button'), err = el.querySelector('[data-cb-err]');
    const p = pending.get(roundKey(ctx));
    if (input.disabled && p) {
      const id = setTimeout(() => { input.disabled = false; btn.disabled = false; btn.textContent = 'Try 🔑'; }, Math.max(0, WAIT_MS - (Date.now() - p.at)));
      timers.push(() => clearTimeout(id));
    }
    input.addEventListener('input', () => {
      const v = input.value.replace(/\D/g, '').slice(0, len);
      if (v !== input.value) input.value = v;
      if (err) err.textContent = '';
    });
    if (!input.disabled && matchMedia('(hover: hover)').matches) input.focus();
    form.addEventListener('submit', e => {
      e.preventDefault();
      const g = input.value.trim();
      const fail = m => { if (err) err.textContent = m; };
      if (!new RegExp(`^\\d{${len}}$`).test(g)) return fail(`Type exactly ${len} digits.`);
      if (!d.repeat && new Set(g).size !== g.length) return fail('Every digit in this code is different, so no repeats!');
      if (hist.some(x => x.g === g)) return fail('You already tried that one.');
      const n = hist.length + 1;
      pending.set(roundKey(ctx), { n, at: Date.now() });
      input.value = '';
      input.disabled = true;
      btn.disabled = true;
      btn.textContent = 'Checking…';
      ctx.vote(`${n}|${g}`);
    });
  },

  async reveal(ctx) {
    const d = ctx.data;
    const h = ctx.hostData?.round === ctx.round ? ctx.hostData : ((await db.get(ctx.session.path('hostOnly'))) || {});
    const code = String(h.code || '');
    const len = code.length || d.len || 4;
    const ids = [...new Set([...ctx.players.map(p => p.id), ...Object.keys(d.prog || {}), ...Object.keys(h.hist || {})])];
    const rows = ids.map(id => {
      const list = histOf(h.hist?.[id]);
      const pr = progOf(d, id);
      const ok = list.some(x => x.green === len);
      return { id, tries: list.length, ok, at: ok ? (pr.s || Number.MAX_SAFE_INTEGER) : 0, hist: list.map(x => `${x.g}|${x.green}|${x.yellow}`) };
    });
    const solved = rows.filter(r => r.ok).sort((a, b) => a.at - b.at || a.tries - b.tries);
    const n = Math.max(1, ctx.players.length);
    const scores = {};
    solved.forEach((r, i) => { r.rank = i + 1; r.pts = Math.max(1, n - i); scores[r.id] = r.pts; });
    const start = ctx.game.roundAt || 0;
    const out = rows.map(r => ({
      id: r.id, tries: r.tries, ok: r.ok, rank: r.rank || 0, pts: r.pts || 0, hist: r.hist,
      secs: r.ok && r.at < Number.MAX_SAFE_INTEGER && start ? Math.max(0, Math.round((r.at - start) / 1000)) : -1
    })).sort((a, b) => (b.ok - a.ok) || ((a.rank || 99) - (b.rank || 99)) || (b.tries - a.tries));
    return {
      result: { code, rows: out },
      scores,
      votesCast: 0,
      history: { emoji: '🔐', text: `Code ${code}: ${solved.length ? `${ctx.name(solved[0].id)} cracked it first` : 'nobody cracked it'}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {}, rows = r.rows || [], len = String(r.code || '').length;
    const first = rows.find(x => x.rank === 1);
    const line = first
      ? `🔓 ${esc(ctx.name(first.id))} cracked it first${first.secs >= 0 ? ` in ${clock(first.secs)}` : ''} with ${plural(first.tries, 'guess', 'guesses')}!`
      : 'Nobody cracked it this time! 🔒';
    return `
      <div class="reveal-title pop"><p class="muted">The secret code was…</p>
        <div class="cb-slots big">${[...String(r.code || '')].map(c => `<b>${esc(c)}</b>`).join('')}</div></div>
      <p class="commentary">${line}</p>
      <ol class="leaderboard">${rows.map(x => `
        <li class="lb-row ${x.rank === 1 ? 'lb-first' : ''}">
          <span class="lb-rank">${x.ok ? (x.rank === 1 ? '🏆' : x.rank) : '🔒'}</span>${avatarHTML(ctx.player(x.id), 'sm')}
          <span class="lb-name">${esc(ctx.name(x.id))} <small class="muted">· ${x.ok ? `${plural(x.tries, 'guess', 'guesses')}${x.secs >= 0 ? ` · ${clock(x.secs)}` : ''}` : `not cracked (${plural(x.tries, 'guess', 'guesses')})`}</small></span>
          <span class="lb-score">${x.pts ? '+' + x.pts : '0'}</span>
        </li>`).join('')}</ol>
      <details class="cb-all"><summary>👀 See everyone's guesses</summary>
        <div class="cb-all-grid">${rows.map(x => `<div><strong>${esc(ctx.name(x.id))}</strong>${rowsHTML(histOf(x.hist), len, true) || '<p class="tiny muted">No guesses</p>'}</div>`).join('')}</div>
      </details>`;
  },

  bindReveal() { clearTimers(); }
};
