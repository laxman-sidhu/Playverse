// Kaun Banega Crorepati? A multiple-choice question appears and everyone races to answer (one try each).
// The fastest correct answer earns as many points as there are players, the next one less, and so on
// (5 players: 5, 4, 3, 2, 1). Wrong answers get 0. Questions come from the "kbcQuestions" sheet tab.
import { esc, shuffle } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';
import { db } from '../js/database.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const short = (t, n = 40) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

function optionsOf(row) {
  return LETTERS.map(L => ({ L, t: String(row['option' + L] || '').trim() })).filter(o => o.t);
}
// The Answer column can be a letter (A–D) or the exact text of the right option.
function answerOf(row, opts) {
  const a = String(row.answer || '').trim();
  if (/^[abcd]$/i.test(a)) return opts.find(o => o.L === a.toUpperCase()) || null;
  return opts.find(o => o.t.toLowerCase() === a.toLowerCase()) || null;
}

export default {
  id: 'kbc',
  title: 'Kaun Banega Crorepati?',
  emoji: '💰',
  short: 'Four options, one right answer. The fastest correct answer wins the most points!',
  description: 'A quiz showdown in the style of the famous TV show. Everyone races to pick the right option: the faster you are, the more you score.',
  category: 'Trivia',
  players: '2+',
  minPlayers: 2,
  duration: '10–20 min',
  accent: '#7e22ce',
  featured: true,
  rules: [
    'A question appears with four options. Only one is right.',
    'Tap your answer. You get one try, so be quick but careful!',
    'The fastest correct answer gets as many points as there are players, the next one less, and so on. With 5 players: 5, 4, 3, 2, 1.',
    'Wrong answers get 0.'
  ],
  content: ['kbcQuestions'],
  categorySheet: 'kbcQuestions',
  defaultRounds: 10,
  progressLabel: 'answered',
  options: [
    { key: 'timer', label: 'Time per question', type: 'select', default: 20, choices: [[0, 'No timer'], [15, '15 seconds'], [20, '20 seconds'], [30, '30 seconds']] },
    { key: 'difficulty', label: 'Difficulty', type: 'select', default: 'any', choices: [['any', 'Any'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const row = ctx.draw('kbcQuestions', {
      difficulty: ctx.options.difficulty,
      filter: r => { const o = optionsOf(r); return !!r.question && o.length >= 2 && !!answerOf(r, o); }
    });
    if (!row) return null;
    const right = answerOf(row, optionsOf(row));
    const opts = shuffle(optionsOf(row));
    return {
      data: { q: row.question, cat: row.category || '', diff: row.difficulty || '', opts: opts.map(o => o.t) },
      hostOnly: { correct: opts.findIndex(o => o.L === right.L) }
    };
  },

  renderPlay(ctx) {
    const d = ctx.data;
    const v = ctx.myGuess && typeof ctx.myGuess.v === 'string' ? ctx.myGuess.v : '';
    const picked = /^o\d$/.test(v) ? Number(v.slice(1)) : null;
    const locked = !!(ctx.myGuess || ctx.myVote);
    return `
      <div class="kbc-stage">
        <div class="tags center">${d.cat ? `<span class="category-tag">${esc(d.cat)}</span>` : ''}${d.diff ? `<span class="category-tag">${esc(d.diff)}</span>` : ''}</div>
        <h2 class="kbc-q">${esc(d.q)}</h2>
        <div class="kbc-opts">${(d.opts || []).map((t, i) => `
          <button type="button" class="kbc-opt ${picked === i ? 'picked' : ''}" data-kbc="${i}" ${locked ? 'disabled' : ''}><b>${LETTERS[i]}</b><span>${esc(t)}</span></button>`).join('')}</div>
      </div>
      <p class="tiny muted center">${locked ? '🔒 Locked in! Waiting for the others…' : 'One try only. The fastest correct answer scores the most!'}</p>`;
  },

  bindPlay(ctx, el) {
    const buttons = [...el.querySelectorAll('[data-kbc]')];
    buttons.forEach(b => b.addEventListener('click', () => {
      if (b.disabled) return;
      buttons.forEach(x => { x.disabled = true; });
      b.classList.add('picked');
      ctx.guess('o' + b.dataset.kbc);
    }));
  },

  async reveal(ctx) {
    const h = ctx.hostData || (await db.get(ctx.session.path('hostOnly'))) || {};
    const correct = Number(h.correct);
    const n = Math.max(1, ctx.players.length);
    const entries = Object.entries(ctx.guesses || {})
      .filter(([, g]) => typeof g?.v === 'string' && /^o\d$/.test(g.v))
      .sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
    const scores = {}, rows = [], counts = [0, 0, 0, 0];
    let rank = 0;
    for (const [id, g] of entries) {
      const pick = Number(g.v.slice(1));
      counts[pick] = (counts[pick] || 0) + 1;
      const ok = pick === correct;
      const pts = ok ? Math.max(1, n - rank++) : 0;
      if (pts) scores[id] = pts;
      rows.push({ id, pick, ok, pts, ms: Math.max(0, (g.at || 0) - (ctx.game.roundAt || 0)) });
    }
    const q = ctx.data.q || '';
    return {
      result: { q, opts: ctx.data.opts || [], correct, rows, counts },
      scores,
      votesCast: 0,
      history: { emoji: '💰', text: `${short(q)}: ${rows.filter(r => r.ok).length} right` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {}, rows = r.rows || [], counts = r.counts || [];
    const mine = rows.find(x => x.id === ctx.uid);
    const right = rows.filter(x => x.ok);
    return `
      <div class="kbc-stage">
        <h2 class="kbc-q">${esc(r.q)}</h2>
        <div class="kbc-opts">${(r.opts || []).map((t, i) => {
          const cls = i === r.correct ? 'correct' : mine && mine.pick === i ? 'wrong' : '';
          const c = Number(counts[i]) || 0;
          return `<div class="kbc-opt ${cls}"><b>${LETTERS[i]}</b><span>${esc(t)}</span><em>${c} pick${c === 1 ? '' : 's'}</em></div>`;
        }).join('')}</div>
      </div>
      <p class="commentary">${right.length ? `✅ ${right.length} got it right!${mine ? (mine.ok ? ` You scored +${mine.pts}.` : ' Not this time for you.') : ''}` : 'Nobody got it right! 😅'}</p>
      ${rows.length ? `<ol class="leaderboard">${rows.map(x => `
        <li class="lb-row ${x.ok && x === right[0] ? 'lb-first' : ''}">
          <span class="lb-rank">${x.ok ? '✅' : '❌'}</span>${avatarHTML(ctx.player(x.id), 'sm')}
          <span class="lb-name">${esc(ctx.name(x.id))} <small class="muted">· ${LETTERS[x.pick] || '?'} · ${(x.ms / 1000).toFixed(1)}s</small></span>
          <span class="lb-score">${x.pts ? '+' + x.pts : '0'}</span>
        </li>`).join('')}</ol>` : '<p class="muted center">Nobody answered in time ⏰</p>'}`;
  }
};
