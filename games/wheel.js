// Wheel of Bad Decisions... the host's browser picks the result once, stores it,
// and every player's wheel animates to that same stored result.
import { esc, shuffle, splitList, randInt, weightedPick } from '../js/utils.js';

const COLORS = ['#7c3aed', '#f97316', '#eab308', '#ec4899', '#3b82f6', '#22c55e', '#14b8a6', '#ef4444'];
const spun = new Set();   // rounds whose spin animation already played in this tab
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const short = (t, n = 18) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
const finalRotation = (n, i, spins) => spins * 360 - (i + 0.5) * (360 / n);

function wheelSVG(segs, rot) {
  const n = Math.max(segs.length, 2), seg = 360 / n, r = 100;
  const pt = a => {
    const rad = ((a - 90) * Math.PI) / 180;
    return `${(r * Math.cos(rad)).toFixed(2)} ${(r * Math.sin(rad)).toFixed(2)}`;
  };
  let shapes = '';
  segs.forEach((s, i) => {
    const a0 = i * seg, a1 = (i + 1) * seg, mid = a0 + seg / 2;
    shapes += `<path d="M0 0 L${pt(a0)} A${r} ${r} 0 ${seg > 180 ? 1 : 0} 1 ${pt(a1)} Z" fill="${COLORS[i % COLORS.length]}"/>`;
    shapes += `<text transform="rotate(${mid - 90}) translate(${r * 0.6} 0)" text-anchor="middle" dominant-baseline="middle">${esc(short(s.t))}</text>`;
  });
  return `
    <div class="wheel-wrap">
      <div class="wheel-pointer" aria-hidden="true">▼</div>
      <svg class="wheel" viewBox="-105 -105 210 210" role="img" aria-label="Wheel with ${segs.length} tasks">
        <g class="wheel-rot" style="transform-origin:0 0;transform:rotate(${rot}deg)">${shapes}</g>
        <circle r="14" class="wheel-hub"/>
      </svg>
    </div>`;
}

export default {
  id: 'wheel',
  title: 'Wheel of Bad Decisions',
  emoji: '🎡',
  short: 'Spin the wheel, accept your fate. Pushups, confessions, chai for everyone.',
  description: 'Take turns spinning a wheel of tasks. Pick categories in the lobby to shape the wheel.',
  category: 'Party',
  players: '2+',
  minPlayers: 2,
  duration: '10–30 min',
  accent: '#f97316',
  featured: true,
  rules: [
    'Players take turns. On your turn, hit SPIN.',
    'The result is picked once and everyone sees the same wheel land on it.',
    'Do the task! The host awards +2 when it is done.',
    'Skipping is allowed, but the host can apply the skip penalty.'
  ],
  content: ['wheelTasks'],
  categorySheet: 'wheelTasks',
  defaultRounds: 8,
  progressLabel: 'spun',
  options: [
    
    
    { key: 'penalty', label: 'Skip penalty', type: 'select', default: 1, choices: [[0, 'No penalty'], [1, '−1 point'], [2, '−2 points']] }
  ],

  makeRound(ctx) {
    const turn = ctx.turnPlayer();
    const segs = [];
    while (segs.length < 8) {
      const row = ctx.draw('wheelTasks', { weight: x => +x.weight || 1 });
      if (!row) break;
      segs.push({ t: row.task, w: Math.max(0.1, +row.weight || 1), c: row.category });
    }
    if (segs.length < 2) return null;
    return { turn, data: { segs: shuffle(segs) } };
  },

  eligible: ctx => [ctx.turn],
  ready: ctx => ctx.votes[ctx.turn] != null,

  renderPlay(ctx) {
    const mine = ctx.turn === ctx.uid;
    const segs = ctx.data.segs || [];
    return `
      ${ctx.kit.turn(ctx)}
      ${wheelSVG(segs, 0)}
      <div class="center">
        ${mine
          ? (ctx.myVote ? ctx.kit.waiting('Spinning…') : '<button class="btn btn-primary btn-xl spin-btn" data-vote="spin">🎡 SPIN!</button>')
          : `<p class="muted">Waiting for ${esc(ctx.name(ctx.turn))} to spin…</p>`}
      </div>
      <details class="wheel-list"><summary>What's on the wheel?</summary>
        <ul>${segs.map(s => `<li>${esc(s.t)}${s.c ? ` <span class="tiny muted">· ${esc(s.c)}</span>` : ''}</li>`).join('')}</ul>
      </details>`;
  },

  reveal(ctx) {
    const segs = ctx.data.segs || [];
    const index = weightedPick(segs, s => s.w || 1);
    const seg = segs[index] || { t: '???' };
    return {
      result: { index, task: seg.t, cat: seg.c || '', spins: 6 + randInt(3) },
      votesCast: 0,
      history: { emoji: '🎡', text: `${ctx.name(ctx.turn)}: ${seg.t}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    const segs = ctx.data.segs || [];
    const key = `${ctx.game.startedAt}:${ctx.round}`;
    const done = spun.has(key) || reduced();
    const pen = Number(ctx.options.penalty) || 0;
    return `
      ${ctx.kit.turn(ctx)}
      ${wheelSVG(segs, done ? finalRotation(segs.length, r.index, r.spins) : 0)}
      <div class="wheel-result ${done ? 'show' : ''}" data-wheel-result>
        <p class="muted">${esc(ctx.name(ctx.turn))} must…</p>
        <h2 class="big-question">${esc(r.task)}</h2>
        ${r.cat ? `<span class="category-tag">${esc(r.cat)}</span>` : ''}
        ${ctx.kit.awardButtons(ctx, ctx.turn, [[2, '✅ Done (+2)', 'btn-success'], [-pen, `🙈 Skipped (${pen ? '−' + pen : '0'})`, 'btn-ghost']])}
      </div>`;
  },

  bindReveal(ctx, el) {
    const key = `${ctx.game.startedAt}:${ctx.round}`;
    if (spun.has(key)) return;
    spun.add(key);
    const res = el.querySelector('[data-wheel-result]');
    const g = el.querySelector('.wheel-rot');
    if (reduced() || !g) { res?.classList.add('show'); return; }
    const r = ctx.result || {};
    const target = finalRotation((ctx.data.segs || []).length, r.index, r.spins);
    g.getBoundingClientRect();   // make sure the start angle is applied before animating
    g.style.transition = 'transform 4.2s cubic-bezier(.17,.67,.21,1)';
    g.style.transform = `rotate(${target}deg)`;
    setTimeout(() => { if (res && res.isConnected) res.classList.add('show'); }, 4300);
  }
};
