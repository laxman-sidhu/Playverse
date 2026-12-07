// Who's More Likely To?... a question appears and everyone votes for the friend who fits best.
import { esc, pick } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';

// "Who would get fired first?" + "Rahul" → "Rahul would get fired first"
function statement(name, q) {
  const s = String(q || '').trim().replace(/[?!.]+$/, '');
  const m = s.match(/^who(?:'s|\s+(is|would|will|has|can|could|does|did|was|always|never|secretly))?\s+(.+)$/i);
  if (!m) return null;
  const verb = /^who's/i.test(s) ? 'is' : (m[1] || '').toLowerCase();
  return `${name} ${verb ? verb + ' ' : ''}${m[2]}`;
}

const LINES = [
  s => `Looks like everyone agrees that ${s}.`,
  s => `The people have spoken: ${s}.`,
  s => `No surprises here... ${s}.`,
  s => `It's official: ${s}.`,
  s => `Nobody was shocked to learn that ${s}.`
];

function commentary(ctx, r) {
  const w = r.winners || [];
  if (!w.length) return 'Nobody voted this round 🤷';
  if (w.length > 1) return `It's a tie! ${ctx.kit.names(ctx, w)} are equally guilty.`;
  const s = statement(ctx.name(w[0]), r.q);
  if (!s) return `${ctx.name(w[0])} takes this one!`;
  if (r.rows[0].pct === 100 && r.total > 1) return `Unanimous! Every single vote says ${s}.`;
  return LINES[ctx.round % LINES.length](s);
}

const questionCard = d => `
  <div class="question-card">
    ${d.cat ? `<span class="category-tag">${esc(d.cat)}</span>` : ''}
    <h2 class="big-question">${esc(d.q)}</h2>
  </div>`;

export default {
  id: 'most-likely',
  title: "Who's More Likely To?",
  emoji: '🗳️',
  short: 'A question appears. Everyone votes for the friend who fits it best.',
  description: 'The classic friendship stress-test. Everyone votes at the same time, results are revealed together, and nobody is safe.',
  category: 'Voting',
  players: '2+',
  minPlayers: 2,
  duration: '10–25 min',
  accent: '#7c3aed',
  featured: true,
  rules: [
    'Everyone sees the same question, like "Who would get fired first?"',
    'Tap the friend who fits best. You can change your vote until the reveal.',
    'You can vote for anyone, including yourself.',
    'Results appear for everyone at once. Voting with the crowd earns 1 point.'
  ],
  content: ['mostLikely'],
  categorySheet: 'mostLikely',
  defaultRounds: 10,
  progressLabel: 'voted',
  options: [
    { key: 'timer', label: 'Time per question', type: 'select', default: 0, choices: [[0, 'No timer'], [20, '20 seconds'], [30, '30 seconds'], [45, '45 seconds']] },
    { key: 'allowSelf', label: 'Allow voting for yourself', type: 'toggle', default: true }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const row = ctx.draw('mostLikely');
    if (!row) return null;
    return { data: { q: row.question, cat: row.category } };
  },

  renderPlay(ctx) {
    return `
      ${questionCard(ctx.data)}
      <p class="muted center">${ctx.myVote ? 'Vote locked in... you can change it until the reveal.' : 'Tap the friend who fits best.'}</p>
      ${ctx.kit.playerVote(ctx, { excludeSelf: !ctx.options.allowSelf })}`;
  },

  reveal(ctx) {
    const { rows, total, winners } = ctx.kit.playerTally(ctx);
    const scores = {};
    for (const [voter, v] of Object.entries(ctx.votes)) if (winners.includes(v)) scores[voter] = 1;
    return {
      result: { q: ctx.data.q, cat: ctx.data.cat, rows, total, winners },
      scores,
      voted: Object.fromEntries(rows.map(r => [r.id, r.count])),
      history: { emoji: '🗳️', text: winners.length ? `${ctx.kit.names(ctx, winners)}... ${ctx.data.q}` : `No votes... ${ctx.data.q}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    const w = r.winners || [];
    const top = (r.rows || [])[0];
    let spot = '';
    if (w.length === 1) {
      spot = `<div class="winner-spot pop">${avatarHTML(ctx.player(w[0]), 'xl')}<h2>${esc(ctx.name(w[0]))}</h2>
        <p class="muted">${top.count} vote${top.count === 1 ? '' : 's'} · ${top.pct}%</p></div>`;
    } else if (w.length > 1) {
      spot = `<div class="winner-spot pop"><div class="avatar-row">${w.map(id => avatarHTML(ctx.player(id), 'lg')).join('')}</div><h2>It's a tie!</h2></div>`;
    }
    return `
      ${questionCard({ q: r.q, cat: r.cat })}
      ${spot}
      <p class="commentary">${esc(commentary(ctx, r))}</p>
      ${r.total ? ctx.kit.playerBars(ctx, r.rows, w) : ''}
      <p class="tiny muted center">+1 point for everyone who voted with the crowd.</p>`;
  }
};
