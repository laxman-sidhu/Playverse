// This or That... two options, everyone picks one, see how the group splits.
import { esc, pick } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';

function commentary(r) {
  const { a, b } = r;
  const sideA = r.sideA || [], sideB = r.sideB || [];
  const total = sideA.length + sideB.length;
  if (!total) return 'Nobody picked anything… indecisive group! 🤔';
  if (!sideA.length || !sideB.length) return 'Unanimous! This group is of one mind. 🤝';
  if (sideA.length === sideB.length) return 'Perfect split... time to argue it out! 🔥';
  const [win, lose] = sideA.length > sideB.length ? [a, b] : [b, a];
  const share = Math.max(sideA.length, sideB.length) / total;
  return share >= 0.75 ? `Landslide for ${win}!` : `${win} takes it, but ${lose} has its fans.`;
}

export default {
  id: 'this-or-that',
  title: 'This or That',
  emoji: '⚖️',
  short: 'Two options, one choice. See where your friends stand... then argue about it.',
  description: 'Mountains or beaches? Chai or coffee? Everyone picks, the group split is revealed, and the debates begin.',
  category: 'Voting',
  players: '2+',
  minPlayers: 2,
  duration: '5–15 min',
  accent: '#d97706',
  featured: false,
  rules: [
    'Two options appear. Tap the one you prefer.',
    'You can switch until the reveal.',
    'See the group percentages and who picked what... then defend your choice!',
    'Scoring (optional): earn a point for siding with the majority, or with the minority.'
  ],
  content: ['thisOrThat'],
  categorySheet: 'thisOrThat',
  defaultRounds: 12,
  progressLabel: 'picked',
  options: [
    { key: 'scoring', label: 'Points', type: 'select', default: 'majority', choices: [['majority', 'Side with the majority (+1)'], ['minority', 'Think different: minority (+1)'], ['none', 'Just for fun (no points)']] },
    { key: 'timer', label: 'Time per question', type: 'select', default: 0, choices: [[0, 'No timer'], [10, '10 seconds'], [20, '20 seconds']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const r = ctx.draw('thisOrThat');
    if (!r) return null;
    return { data: { a: r.optionA, b: r.optionB, cat: r.category } };
  },

  renderPlay(ctx) {
    const d = ctx.data;
    return `
      <div class="question-card">
        ${d.cat ? `<span class="category-tag">${esc(d.cat)}</span>` : ''}
        <h2 class="big-question">This or that?</h2>
      </div>
      <div class="tot-versus">
        ${ctx.kit.choices([
          { value: 'A', label: d.a, emoji: '🅰️', cls: 'choice-a' },
          { value: 'B', label: d.b, emoji: '🅱️', cls: 'choice-b' }
        ], ctx.myVote)}
        <span class="vs-badge" aria-hidden="true">VS</span>
      </div>
      <p class="tiny muted center">${ctx.myVote ? 'Picked! You can switch until the reveal.' : 'Tap one.'}</p>`;
  },

  reveal(ctx) {
    const sideA = [], sideB = [];
    for (const [id, v] of Object.entries(ctx.votes)) {
      if (v === 'A') sideA.push(id);
      else if (v === 'B') sideB.push(id);
    }
    const scores = {};
    const mode = ctx.options.scoring;
    if (mode !== 'none' && sideA.length !== sideB.length && sideA.length && sideB.length) {
      const bigger = sideA.length > sideB.length ? sideA : sideB;
      const smaller = bigger === sideA ? sideB : sideA;
      (mode === 'minority' ? smaller : bigger).forEach(id => { scores[id] = 1; });
    }
    const d = ctx.data;
    return {
      result: { a: d.a, b: d.b, sideA, sideB },
      scores,
      history: { emoji: '⚖️', text: `${d.a} ${sideA.length} – ${sideB.length} ${d.b}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || { sideA: [], sideB: [] };
    const sideA = r.sideA || [], sideB = r.sideB || [];
    const total = sideA.length + sideB.length;
    const pa = ctx.kit.pct(sideA.length, total), pb = total ? 100 - pa : 0;
    const side = (label, ids, pct, cls, win) => `
      <div class="tot-side ${cls} ${win ? 'win' : ''}">
        <div class="tot-pct">${pct}%</div>
        <h3>${esc(label)}</h3>
        <div class="side-names">${ids.map(id => `<span class="side-player">${avatarHTML(ctx.player(id), 'sm')} ${esc(ctx.name(id))}</span>`).join('') || '<span class="tiny muted">Nobody</span>'}</div>
      </div>`;
    return `
      <div class="tot-split pop" style="--pa:${pa}%">
        ${side(r.a, sideA, pa, 'choice-a', sideA.length > sideB.length)}
        ${side(r.b, sideB, pb, 'choice-b', sideB.length > sideA.length)}
      </div>
      <div class="tot-bar" style="--pa:${pa}%"><span></span></div>
      <p class="commentary">${esc(commentary(r))}</p>
      <p class="tiny muted center">💬 Discuss: who wants to defend their pick?</p>`;
  }
};
