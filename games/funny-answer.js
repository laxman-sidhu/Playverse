// Funniest Answer: everyone answers the same question about one of the players,
// then votes for the funniest answer. You can't vote for your own answer.
// Answers stay private until everyone is done; authors stay hidden until the results.
import { esc, shuffle } from '../js/utils.js';
import { avatarHTML, countdown } from '../js/ui.js';
import { db } from '../js/database.js';

const DONE = '✓';
let stopVoteTimer = null;
const hasVoted = v => typeof v === 'string' && v !== DONE && /^a\d+$/.test(v);

export default {
  id: 'funny-answer',
  title: 'Funniest Answer',
  emoji: '🤣',
  short: 'Everyone answers the same question about a friend, then votes for the funniest answer.',
  description: 'A question about one of your friends appears. Everyone writes an answer in secret, then the group votes for the funniest one. Most votes wins.',
  category: 'Party',
  players: '3+',
  minPlayers: 3,
  duration: '15–30 min',
  accent: '#0ea5e9',
  featured: true,
  rules: [
    'A question about one of the players appears, like "What would you see first in a museum about Bob?"',
    'Everyone writes a funny answer in secret, including the player in the question.',
    "When everyone is done, all answers appear without names. Vote for the funniest one. You can't vote for your own.",
    'Every vote you get is 1 point, and the funniest answer of the round earns a bonus point.'
  ],
  content: ['funnyPrompts'],
  categorySheet: 'funnyPrompts',
  defaultRounds: 8,
  progressLabel: 'answered',
  options: [
    { key: 'timer', label: 'Writing time', type: 'select', default: 90, choices: [[0, 'No timer'], [60, '60 seconds'], [90, '90 seconds'], [120, '2 minutes']] },
    { key: 'voteTimer', label: 'Voting time', type: 'select', default: 45, choices: [[0, 'No timer'], [30, '30 seconds'], [45, '45 seconds'], [60, '60 seconds']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const row = ctx.draw('funnyPrompts');
    if (!row) return null;
    const target = ctx.turnPlayer();
    return {
      data: { prompt: String(row.prompt || '').replace(/\{player\}/gi, ctx.name(target)), cat: row.category || '', target },
      secret: null   // clear last round's "your answer" markers
    };
  },

  renderPlay(ctx) {
    const d = ctx.data;
    const t = ctx.player(d.target);
    const submitted = ctx.myGuess
      ? (typeof ctx.myGuess.v === 'string' ? ctx.myGuess.v : '')
      : (ctx.myVote ? '' : null);
    return `
      <div class="question-card">
        ${t ? `<div class="target-pill">${avatarHTML(t, 'sm')}<span>${esc(t.nickname)}</span></div>` : ''}
        ${d.cat ? `<span class="category-tag">${esc(d.cat)}</span>` : ''}
        <h2 class="big-question">${esc(d.prompt)}</h2>
      </div>
      ${ctx.kit.guessForm({ multiline: true, max: 120, button: 'Send', submitted, placeholder: 'Your funniest answer…' })}
      <p class="tiny muted center">Answers stay hidden until everyone is done.</p>`;
  },

  // Step 1 of the reveal: show all answers without names and open voting.
  reveal(ctx) {
    const list = shuffle(Object.entries(ctx.guesses || {})
      .filter(([, g]) => typeof g?.v === 'string' && g.v.trim())
      .map(([id, g]) => ({ id, t: g.v.trim().slice(0, 120) })));
    const answers = list.map((a, i) => ({ k: 'a' + i, t: a.t }));
    const authors = Object.fromEntries(list.map((a, i) => ['a' + i, a.id]));
    if (answers.length < 2) {
      return {
        result: { prompt: ctx.data.prompt, answers, authors, final: true, few: true, tally: {}, winners: [] },
        votesCast: 0,
        history: { emoji: '🤣', text: `${ctx.data.prompt} (not enough answers)` }
      };
    }
    const vt = Number(ctx.options.voteTimer) || 0;
    return {
      result: { prompt: ctx.data.prompt, answers, voteEndsAt: vt ? ctx.now() + vt * 1000 : null },
      hostOnly: { authors },
      secret: Object.fromEntries(list.map((a, i) => [a.id, { mine: 'a' + i }])),
      votesCast: 0
    };
  },

  revealStatus(ctx) {
    if (!ctx.result || ctx.result.final) return null;
    return ctx.players.map(p => ({ id: p.id, done: hasVoted(ctx.votes[p.id]) }));
  },

  revealReady(ctx) {
    const s = this.revealStatus(ctx);
    return !!s && s.length > 0 && s.every(x => x.done);
  },

  // Step 2: count votes (self-votes ignored), give points, reveal authors.
  async finalize(ctx) {
    const h = ctx.hostData || (await db.get(ctx.session.path('hostOnly'))) || {};
    const authors = h.authors || {};
    const tally = {};
    let cast = 0;
    for (const [voter, k] of Object.entries(ctx.votes || {})) {
      if (!authors[k] || authors[k] === voter) continue;
      tally[k] = (tally[k] || 0) + 1;
      cast++;
    }
    const max = Math.max(0, ...Object.values(tally));
    const winners = max ? Object.keys(tally).filter(k => tally[k] === max) : [];
    const scores = {}, voted = {};
    for (const [k, n] of Object.entries(tally)) {
      const id = authors[k];
      scores[id] = (scores[id] || 0) + n;
      voted[id] = n;
    }
    winners.forEach(k => { scores[authors[k]] = (scores[authors[k]] || 0) + 1; });
    const best = (ctx.result?.answers || []).find(a => a.k === winners[0]);
    return {
      result: { tally, authors, winners },
      scores, voted, votesCast: cast,
      history: { emoji: '🤣', text: winners.length ? `${ctx.name(authors[winners[0]])}: "${best?.t || ''}"` : `${ctx.data.prompt} (no votes)` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    const answers = r.answers || [];
    const head = `<div class="question-card"><h2 class="big-question">${esc(r.prompt || ctx.data.prompt)}</h2></div>`;

    if (!r.final) {
      const mine = ctx.secret?.mine;
      const voted = hasVoted(ctx.myVote);
      return `${head}
        <div class="vote-head">
          <p class="muted">${voted ? 'Vote locked in. You can change it until voting ends.' : 'Tap the funniest answer.'}</p>
          ${r.voteEndsAt ? '<span class="timer" data-vote-timer></span>' : ''}
        </div>
        <div class="answer-list">${answers.map(a => {
          const own = a.k === mine;
          return `<button class="answer-card answer-vote ${ctx.myVote === a.k ? 'selected' : ''} ${own ? 'own' : ''}" ${own ? 'disabled' : `data-vote="${esc(a.k)}"`}>
            <p>“${esc(a.t)}”</p>${own ? '<span class="tiny muted">Your answer</span>' : ''}
          </button>`;
        }).join('')}</div>`;
    }

    if (r.few) return `${head}<p class="muted center">Not enough answers to vote on this round.</p>`;

    const tally = r.tally || {}, authors = r.authors || {}, winners = r.winners || [];
    const sorted = [...answers].sort((a, b) => (tally[b.k] || 0) - (tally[a.k] || 0));
    const winnerIds = winners.map(k => authors[k]);
    return `${head}
      ${winnerIds.length
        ? `<div class="winner-spot pop">${avatarHTML(ctx.player(winnerIds[0]), 'xl')}<h2>${esc(ctx.kit.names(ctx, winnerIds))}</h2><p class="muted">${winnerIds.length > 1 ? 'Tied for funniest!' : 'Funniest answer!'}</p></div>`
        : '<p class="commentary">No votes this round 🤷</p>'}
      <div class="answer-list">${sorted.map(a => {
        const id = authors[a.k];
        const n = tally[a.k] || 0;
        const win = winners.includes(a.k);
        return `<div class="answer-card ${win ? 'best' : ''}">
          <p>“${esc(a.t)}”</p>
          <div class="answer-by">${avatarHTML(ctx.player(id), 'sm')} ${esc(ctx.name(id))}<span class="vote-count">${n} vote${n === 1 ? '' : 's'}${win ? ' · +1 bonus' : ''}</span></div>
        </div>`;
      }).join('')}</div>`;
  },

  bindReveal(ctx, el) {
    stopVoteTimer?.();
    stopVoteTimer = null;
    const t = el.querySelector('[data-vote-timer]');
    if (t && ctx.result?.voteEndsAt) stopVoteTimer = countdown(t, ctx.result.voteEndsAt, ctx.now);
  }
};
