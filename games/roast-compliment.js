// Roast or Compliment... one player takes the hot seat; everyone else writes a
// roast or compliment. The hot-seat player can always skip their turn.
import { esc, pick, randInt, shuffle, splitList } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';

const FALLBACK = {
  roast: 'If {player} were a kitchen appliance, which one would they be... and why?',
  compliment: "What's something {player} is secretly amazing at?"
};

const others = ctx => ctx.players.filter(p => p.id !== ctx.turn).map(p => p.id);

export default {
  id: 'roast-compliment',
  title: 'Roast or Compliment',
  emoji: '🔥',
  short: 'One friend in the hot seat. Everyone else writes a playful roast... or a compliment.',
  description: 'Take turns in the hot seat while friends write roasts or compliments. Playful, never cruel... and anyone can skip the hot seat.',
  category: 'Party',
  players: '3+',
  minPlayers: 3,
  duration: '10–25 min',
  accent: '#ef4444',
  featured: false,
  rules: [
    'Each round, one player takes the hot seat and gets a roast or compliment prompt.',
    'Everyone else writes a short answer. Answers are shown together at the reveal.',
    'The hot-seat player can tap ❤️ on a favourite. The host can award ⭐ Best (+2).',
    'Roast the vibe, not the person. No looks, identity, trauma or anything someone would not laugh at. The hot-seat player can skip anytime.'
  ],
  content: ['roastCompliment'],
  categorySheet: 'roastCompliment',
  defaultRounds: 8,
  progressLabel: 'written',
  options: [
    { key: 'mode', label: 'Type', type: 'select', default: 'mix', choices: [['mix', '🎲 Mix'], ['roast', '🔥 Roasts only'], ['compliment', '💖 Compliments only']] },
    
    { key: 'timer', label: 'Writing time', type: 'select', default: 60, choices: [[0, 'No timer'], [45, '45 seconds'], [60, '60 seconds'], [90, '90 seconds']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const target = ctx.turnPlayer();
    if (!target) return null;
    const type = ctx.options.mode === 'mix' ? pick(['roast', 'compliment']) : ctx.options.mode;
    const r = ctx.draw('roastCompliment', { filter: x => (x.type || '').toLowerCase() === type });
    const prompt = r?.prompt || FALLBACK[type];
    return { turn: target, data: { type, prompt: prompt.replace(/\{player\}/gi, ctx.name(target)) } };
  },

  eligible: others,
  ready(ctx) {
    if (ctx.votes[ctx.turn] === 'pass') return true;
    const ids = others(ctx);
    return ids.length > 0 && ids.every(id => ctx.votes[id] != null);
  },
  key: ctx => String(ctx.votes[ctx.turn] || ''),

  renderPlay(ctx) {
    const d = ctx.data;
    const label = d.type === 'roast' ? '🔥 Roast' : '💖 Compliment';
    const card = `<div class="prompt-card ${d.type}"><span class="td-badge">${label}</span><h2 class="big-question">${esc(d.prompt)}</h2></div>`;
    const passed = ctx.votes[ctx.turn] === 'pass';

    if (ctx.uid === ctx.turn) {
      return `
        <div class="hot-seat">${avatarHTML(ctx.player(ctx.uid), 'xl')}<h2>You're in the hot seat! 🪑</h2></div>
        ${card}
        ${passed ? '<p class="center muted">You skipped this round. No worries! 🙌</p>'
          : `<p class="center muted">Your friends are writing… brace yourself.</p>
             <div class="center"><button class="btn btn-ghost" data-vote="pass">🙅 Skip me this round</button></div>`}`;
    }
    if (passed) return ctx.kit.waiting(`${ctx.name(ctx.turn)} skipped the hot seat this round.`);
    return `
      ${ctx.kit.turn(ctx)}
      ${card}
      ${ctx.kit.guessForm({
        channel: 'vote', multiline: true, max: 120, button: 'Send',
        submitted: ctx.myVote,
        placeholder: d.type === 'roast' ? 'Keep it playful... roast the vibe, not the person.' : 'Make their day…'
      })}`;
  },

  reveal(ctx) {
    const passed = ctx.votes[ctx.turn] === 'pass';
    const answers = passed ? [] : shuffle(
      Object.entries(ctx.votes)
        .filter(([id, v]) => id !== ctx.turn && typeof v === 'string' && v.trim())
        .map(([id, v]) => ({ id, t: v.slice(0, 120) }))
    );
    return {
      result: { passed, answers, type: ctx.data.type, prompt: ctx.data.prompt },
      votesCast: answers.length,
      history: { emoji: ctx.data.type === 'roast' ? '🔥' : '💖', text: `${ctx.name(ctx.turn)}... ${passed ? 'skipped' : `${answers.length} ${ctx.data.type}s`}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    if (r.passed) return ctx.kit.waiting(`${ctx.name(ctx.turn)} skipped the hot seat... totally fine! 🙌`);
    const fv = ctx.votes[ctx.turn];
    const fav = typeof fv === 'string' && fv.startsWith('fav:') ? fv.slice(4) : null;
    const best = r.awarded ? String(r.awarded).split('|')[0] : null;
    const isTarget = ctx.uid === ctx.turn;
    return `
      <div class="hot-seat small">${avatarHTML(ctx.player(ctx.turn), 'lg')}
        <h2>${esc(ctx.name(ctx.turn))}'s ${r.type === 'roast' ? 'roasts 🔥' : 'compliments 💖'}</h2>
        <p class="muted">${esc(r.prompt)}</p>
      </div>
      ${(r.answers || []).length ? `<div class="answer-list">${r.answers.map((a, i) => `
        <div class="answer-card ${fav === a.id ? 'fav' : ''} ${best === a.id ? 'best' : ''}" style="--i:${i}">
          <p>“${esc(a.t)}”</p>
          <div class="answer-by">${avatarHTML(ctx.player(a.id), 'sm')} ${esc(ctx.name(a.id))}
            ${fav === a.id ? '<span title="Hot-seat favourite">❤️</span>' : ''}${best === a.id ? '<span>⭐ +2</span>' : ''}</div>
          <div class="row wrap">
            ${isTarget && !fav ? `<button class="btn btn-ghost btn-sm" data-vote="fav:${esc(a.id)}">❤️ Favourite</button>` : ''}
            ${ctx.isHost && !r.awarded ? `<button class="btn btn-ghost btn-sm" data-award="${esc(a.id)}|2">⭐ Best (+2)</button>` : ''}
          </div>
        </div>`).join('')}</div>`
        : '<p class="muted center">Nobody wrote anything this time 🦗</p>'}`;
  }
};
