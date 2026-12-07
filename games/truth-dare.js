// Truth or Dare: the player on the spot picks Truth or Dare, then everyone else votes
// on what they get: one of three random prompts from the sheet, or "write our own".
// If "write our own" wins, every custom prompt is shown and the player answers them all.
import { esc, pick } from '../js/utils.js';
import { countdown } from '../js/ui.js';

const FALLBACK = {
  truth: "What's the most embarrassing thing in your camera roll right now?",
  dare: 'Do your best impression of another player until someone guesses who it is.'
};
let stopVoteTimer = null;
const openCustom = new Set();   // rounds where this tab opened the "write our own" box
const isChoice = v => typeof v === 'string' && (/^o\d$/.test(v) || (v.startsWith('c:') && v.trim().length > 2));
const others = ctx => ctx.players.filter(p => p.id !== ctx.turn);

function fill(ctx, text) {
  const pool = others(ctx);
  return String(text).replace(/\{player\}/gi, () => (pool.length ? pick(pool).nickname : 'someone'));
}

export default {
  id: 'truth-dare',
  title: 'Truth or Dare',
  emoji: '😈',
  short: 'Pick Truth or Dare. Your friends decide what you get.',
  description: 'The player on the spot picks Truth or Dare, then everyone else votes on the question or dare, or writes their own.',
  category: 'Party',
  players: '2+',
  minPlayers: 2,
  duration: '15–40 min',
  accent: '#ec4899',
  featured: false,
  rules: [
    'On your turn, pick Truth, Dare or Surprise me.',
    'Everyone else sees three options from the deck plus "Write our own", and votes. Most votes wins; ties are settled randomly.',
    'Anyone who picks "Write our own" types their own prompt. If that option wins, you answer every custom prompt.',
    'Answer or complete it for +1 (one point in total, however many prompts). Skipping is always allowed, though the host may apply the skip penalty.',
    "Keep it consensual: nothing unsafe, nothing that costs money someone hasn't agreed to, and nothing that embarrasses someone outside the game."
  ],
  content: ['truthDare'],
  categorySheet: 'truthDare',
  defaultRounds: 10,
  progressLabel: 'chosen',
  options: [
    { key: 'intensity', label: 'Max intensity', type: 'select', default: 2, choices: [[1, '🌱 Mild'], [2, '🌶️ Spicy'], [3, '🔥 Wild']] },
    { key: 'voteTimer', label: 'Time to choose the prompt', type: 'select', default: 45, choices: [[0, 'No timer'], [30, '30 seconds'], [45, '45 seconds'], [60, '60 seconds']] },
    { key: 'penalty', label: 'Skip penalty', type: 'select', default: 1, choices: [[0, 'No penalty'], [1, '−1 point'], [2, '−2 points']] }
  ],

  makeRound(ctx) {
    const turn = ctx.turnPlayer();
    return turn ? { turn, data: {} } : null;
  },

  eligible: ctx => [ctx.turn],
  ready: ctx => ctx.votes[ctx.turn] != null,

  renderPlay(ctx) {
    const mine = ctx.turn === ctx.uid;
    if (!mine) return `${ctx.kit.turn(ctx)}${ctx.kit.waiting(`${ctx.name(ctx.turn)} is choosing Truth or Dare…`)}`;
    if (ctx.myVote) return `${ctx.kit.turn(ctx)}${ctx.kit.waiting('Locked in. Your friends are about to decide…')}`;
    return `
      ${ctx.kit.turn(ctx)}
      <h2 class="center">Truth or Dare?</h2>
      ${ctx.kit.choices([
        { value: 'truth', label: 'Truth', emoji: '🤔', cls: 'choice-a' },
        { value: 'dare', label: 'Dare', emoji: '😈', cls: 'choice-b' },
        { value: 'random', label: 'Surprise me', emoji: '🎲' }
      ], ctx.myVote)}`;
  },

  // Step 1: three prompts of the chosen type, then everyone else votes.
  reveal(ctx) {
    const chose = ctx.votes[ctx.turn] || 'host';
    const type = chose === 'truth' || chose === 'dare' ? chose : pick(['truth', 'dare']);
    const picks = [];
    for (let i = 0; i < 3; i++) {
      const row = ctx.draw('truthDare', {
        maxIntensity: Number(ctx.options.intensity) || 2,
        filter: r => (r.type || '').toLowerCase() === type
      });
      if (row) picks.push(row.prompt);
    }
    if (!picks.length) picks.push(FALLBACK[type]);
    const vt = Number(ctx.options.voteTimer) || 0;
    return {
      result: {
        type, chose,
        options: picks.map((t, i) => ({ k: 'o' + i, t: fill(ctx, t) })),
        voteEndsAt: vt && others(ctx).length ? ctx.now() + vt * 1000 : null
      },
      votesCast: 0
    };
  },

  revealStatus(ctx) {
    if (!ctx.result || ctx.result.final) return null;
    return others(ctx).map(p => ({ id: p.id, done: isChoice(ctx.votes[p.id]) }));
  },

  revealReady(ctx) {
    const s = this.revealStatus(ctx);
    return !!s && s.every(x => x.done);
  },

  // Step 2: count the votes and lock in the prompt(s).
  finalize(ctx) {
    const r = ctx.result || {};
    const options = r.options || [];
    const counts = {};
    const customs = [];
    for (const [id, v] of Object.entries(ctx.votes || {})) {
      if (id === ctx.turn || !isChoice(v)) continue;
      if (v.startsWith('c:')) {
        counts.custom = (counts.custom || 0) + 1;
        const t = v.slice(2).trim().slice(0, 200);
        if (t && !customs.some(x => x.toLowerCase() === t.toLowerCase())) customs.push(t);
      } else {
        counts[v] = (counts[v] || 0) + 1;
      }
    }
    const keys = Object.keys(counts);
    let chosen;
    if (!keys.length) chosen = pick(options)?.k || 'o0';
    else {
      const max = Math.max(...Object.values(counts));
      chosen = pick(keys.filter(k => counts[k] === max));
    }
    let prompts;
    if (chosen === 'custom' && customs.length) prompts = customs.map(t => fill(ctx, t));
    else {
      if (chosen === 'custom') chosen = pick(options)?.k || 'o0';
      prompts = [(options.find(o => o.k === chosen) || options[0] || { t: FALLBACK[r.type] }).t];
    }
    return {
      result: { chosen, prompts, counts, voted: keys.length > 0 },
      votesCast: Object.values(counts).reduce((a, b) => a + b, 0),
      history: { emoji: r.type === 'truth' ? '🤔' : '😈', text: `${ctx.name(ctx.turn)}: ${prompts.join(' / ')}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    const label = r.type === 'truth' ? '🤔 TRUTH' : '😈 DARE';
    const what = r.type === 'truth' ? 'question' : 'dare';

    if (!r.final) {
      const head = `${ctx.kit.turn(ctx)}<div class="vote-head"><span class="td-badge">${label}</span>${r.voteEndsAt ? '<span class="timer" data-vote-timer></span>' : ''}</div>`;
      if (ctx.uid === ctx.turn) {
        return `${head}
          <p class="center muted">Your friends are choosing your ${what}… 😬</p>
          <div class="td-options">
            ${(r.options || []).map(o => `<div class="td-option locked"><p>${esc(o.t)}</p></div>`).join('')}
            <div class="td-option locked custom"><p>✍️ Or ones they write themselves</p></div>
          </div>`;
      }
      const mine = ctx.myVote;
      const myCustom = typeof mine === 'string' && mine.startsWith('c:') ? mine.slice(2) : '';
      const key = `${ctx.game.startedAt}:${ctx.round}`;
      const showForm = openCustom.has(key) || !!myCustom;
      return `${head}
        <p class="center muted">Pick what ${esc(ctx.name(ctx.turn))} gets. Most votes wins.</p>
        <div class="td-options">
          ${(r.options || []).map(o => `<button type="button" class="td-option ${mine === o.k ? 'selected' : ''}" data-vote="${esc(o.k)}"><p>${esc(o.t)}</p></button>`).join('')}
          <button type="button" class="td-option custom ${myCustom ? 'selected' : ''}" data-td-custom><p>✍️ Write our own ${what}</p></button>
        </div>
        <form class="guess-form td-custom-form" data-td-form ${showForm ? '' : 'hidden'}>
          <textarea name="answer" maxlength="198" rows="2" required placeholder="${r.type === 'truth' ? 'Your question for them…' : 'Your dare for them…'}" aria-label="Your custom ${what}">${esc(myCustom)}</textarea>
          <button class="btn btn-primary">${myCustom ? 'Update' : 'Submit'}</button>
        </form>
        ${myCustom ? '<p class="tiny muted center">✓ Yours is in. If "write our own" wins, every custom one is asked.</p>' : ''}`;
    }

    const prompts = r.prompts || [];
    const pen = Number(ctx.options.penalty) || 0;
    const how = r.chosen === 'custom' ? '✍️ Written by the group' : r.voted ? '🗳️ Chosen by vote' : '🎲 Picked at random';
    return `
      ${ctx.kit.turn(ctx)}
      <div class="prompt-card ${r.type} pop">
        <span class="td-badge">${label}</span>
        ${prompts.length > 1
          ? `<p class="muted">Answer all ${prompts.length} of these:</p><ol class="td-prompts">${prompts.map(p => `<li>${esc(p)}</li>`).join('')}</ol>`
          : `<h2 class="big-question">${esc(prompts[0] || '')}</h2>`}
        <p class="tiny muted">${how}</p>
      </div>
      ${ctx.kit.awardButtons(ctx, ctx.turn, [[1, '✅ Done (+1)', 'btn-success'], [-pen, `🐔 Skipped (${pen ? '−' + pen : '0'})`, 'btn-ghost']])}
      <p class="tiny muted center">Skipping is always okay. Nobody has to do anything they're not comfortable with.</p>`;
  },

  bindReveal(ctx, el) {
    stopVoteTimer?.();
    stopVoteTimer = null;
    const r = ctx.result || {};
    const t = el.querySelector('[data-vote-timer]');
    if (t && r.voteEndsAt && !r.final) stopVoteTimer = countdown(t, r.voteEndsAt, ctx.now);

    const key = `${ctx.game.startedAt}:${ctx.round}`;
    const form = el.querySelector('[data-td-form]');
    el.querySelector('[data-td-custom]')?.addEventListener('click', () => {
      openCustom.add(key);
      if (form) { form.hidden = false; form.answer.focus(); }
    });
    form?.addEventListener('submit', e => {
      e.preventDefault();
      const text = form.answer.value.trim().slice(0, 198);
      if (!text) return;
      openCustom.add(key);
      ctx.vote('c:' + text);
    });
  }
};
