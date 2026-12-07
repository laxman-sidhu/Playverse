// Guess the Friend... everyone secretly answers prompts, then guesses who wrote each answer.
// Answers are private guesses (host-readable only) and move to hostOnly once the game starts.
import { esc, pick, randInt, shuffle } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';
import { db } from '../js/database.js';


const short = (t, n = 40) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

export default {
  id: 'guess-friend',
  title: 'Guess the Friend',
  emoji: '🕵️',
  short: 'Everyone shares secret facts. Then you guess who wrote each one.',
  description: 'How well do you really know each other? Answer a few prompts in secret, then try to match every answer to the right friend.',
  category: 'Deduction',
  players: '3+',
  minPlayers: 3,
  duration: '10–25 min',
  accent: '#14b8a6',
  featured: false,
  rules: [
    'First, everyone answers a few prompts in secret. Keep it fun... nothing too private.',
    'Each round shows one anonymous answer. Vote for the friend you think wrote it.',
    'Guess right: +2 points. Wrote the answer? +1 for every friend you fooled.',
    'The game ends when the rounds or the answers run out.'
  ],
  content: ['guessFriend'],
  categorySheet: 'guessFriend',
  defaultRounds: 10,
  progressLabel: 'guessed',
  options: [
    { key: 'perPlayer', label: 'Prompts per player', type: 'select', default: 2, choices: [[1, '1'], [2, '2'], [3, '3']] },
    { key: 'timer', label: 'Time per guess', type: 'select', default: 0, choices: [[0, 'No timer'], [20, '20 seconds'], [30, '30 seconds']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  setup: {
    make(ctx) {
      const n = Number(ctx.options.perPlayer) || 2;
      const prompts = [];
      for (let i = 0; i < n; i++) {
        const r = ctx.draw('guessFriend');
        if (r) prompts.push(r.fact);
      }
      if (!prompts.length) prompts.push("Something most people here don't know about me…");
      return { prompts };
    },
    render(ctx) {
      if (ctx.myGuess || ctx.myVote) return ctx.kit.waiting('Your answers are locked in 🔒 Waiting for everyone else…');
      const prompts = ctx.data.prompts || [];
      return `
        <form class="facts-form" data-facts>
          <h2>Tell us something about you 🤫</h2>
          <p class="muted">Your answers stay hidden. Later, everyone guesses which friend wrote each one.</p>
          ${prompts.map((p, i) => `<label class="field"><span>${esc(p)}</span>
            <textarea name="f${i}" maxlength="120" rows="2" placeholder="Keep it fun... nothing too private."></textarea></label>`).join('')}
          <p class="form-error" data-err></p>
          <button class="btn btn-primary btn-block">Lock in my answers</button>
        </form>`;
    },
    bind(ctx, el) {
      const f = el.querySelector('[data-facts]');
      if (!f) return;
      f.addEventListener('submit', e => {
        e.preventDefault();
        const v = {};
        f.querySelectorAll('textarea').forEach(t => { const x = t.value.trim().slice(0, 120); if (x) v[t.name] = x; });
        if (!Object.keys(v).length) { f.querySelector('[data-err]').textContent = 'Answer at least one prompt.'; return; }
        f.querySelector('button').disabled = true;
        ctx.guess(v);
      });
    }
  },

  makeRound(ctx) {
    let pool = ctx.hostData?.facts;
    let next = ctx.hostData?.next || 0;
    if (!pool) {
      const prompts = ctx.data.prompts || [];
      pool = [];
      for (const [uid, g] of Object.entries(ctx.guesses || {})) {
        for (const [k, text] of Object.entries(g?.v || {})) {
          if (typeof text === 'string' && text.trim()) pool.push({ o: uid, p: prompts[+k.slice(1)] || '', t: text.trim() });
        }
      }
      pool = shuffle(pool);
      next = 0;
    }
    if (next >= pool.length) return null;
    const f = pool[next];
    return { data: { prompt: f.p, text: f.t }, hostOnly: { facts: pool, next: next + 1, owner: f.o } };
  },

  renderPlay(ctx) {
    return `
      <div class="question-card">
        ${ctx.data.prompt ? `<span class="category-tag">${esc(ctx.data.prompt)}</span>` : ''}
        <h2 class="big-question">"${esc(ctx.data.text)}"</h2>
      </div>
      <p class="muted center">${ctx.myVote ? 'Guess locked in... change it until the reveal.' : 'Who wrote this? (If it was you… act natural.)'}</p>
      ${ctx.kit.playerVote(ctx)}`;
  },

  async reveal(ctx) {
    const h = ctx.hostData || (await db.get(ctx.session.path('hostOnly'))) || {};
    const owner = h.owner;
    const votes = { ...ctx.votes };
    if (owner) delete votes[owner];
    const { rows, total } = ctx.kit.playerTally(ctx, votes);
    const correct = Object.entries(votes).filter(([, v]) => v === owner).map(([id]) => id);
    const fooled = Object.keys(votes).length - correct.length;
    const scores = {};
    correct.forEach(id => { scores[id] = 2; });
    if (owner && fooled > 0) scores[owner] = fooled;
    return {
      result: { owner, rows, total, correct, fooled, prompt: ctx.data.prompt, text: ctx.data.text },
      scores,
      voted: Object.fromEntries(rows.map(r => [r.id, r.count])),
      history: { emoji: '🕵️', text: `"${short(ctx.data.text)}"... ${owner ? ctx.name(owner) : '?'}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    return `
      <div class="question-card"><h2 class="big-question">"${esc(r.text)}"</h2></div>
      <div class="winner-spot pop">
        <p class="muted">It was…</p>
        ${avatarHTML(ctx.player(r.owner), 'xl')}
        <h2>${esc(ctx.name(r.owner))}!</h2>
      </div>
      <p class="commentary">${r.correct?.length
        ? `${esc(ctx.kit.names(ctx, r.correct))} guessed it (+2).`
        : 'Nobody guessed it! 😱'}${r.fooled ? ` ${esc(ctx.name(r.owner))} fooled ${r.fooled} (+${r.fooled}).` : ''}</p>
      ${r.total ? ctx.kit.playerBars(ctx, r.rows, [r.owner]) : ''}`;
  }
};
