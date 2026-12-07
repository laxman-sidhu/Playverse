// Impostor: Word Edition. Everyone gets the secret word except the impostor.
// Players type one clue each, in order; then everyone votes for the impostor.
// Each player's card is at rooms/<CODE>/secret/<uid> (only they can read it);
// who the impostor is lives in hostOnly (only the host's device can read it).
import { esc, pick, shuffle } from '../js/utils.js';
import { avatarHTML, countdown } from '../js/ui.js';
import { db } from '../js/database.js';

const revealed = new Set();   // rounds where this tab flipped the secret card
let stopVoteTimer = null;
const isClue = v => typeof v === 'string' && v.startsWith('clue:');
const clueText = v => (isClue(v) ? v.slice(5) : '');
const order = ctx => (ctx.data.order || []).filter(id => ctx.players.some(p => p.id === id));
const currentSpeaker = ctx => order(ctx).find(id => !isClue(ctx.votes[id])) || null;
const isVoteFor = (ctx, v) => typeof v === 'string' && !isClue(v) && !!ctx.player(v);

function secretCard(ctx) {
  const s = ctx.secret;
  const k = `${ctx.game.startedAt}:${ctx.round}`;
  const shown = revealed.has(k);
  if (!s) return ctx.kit.waiting('Dealing secret cards…');
  return `
    <div class="impostor-top">
      <button class="secret-card ${shown ? 'revealed' : ''}" data-secret aria-pressed="${shown}">
        <span class="secret-front">🤫 Tap to see your secret</span>
        <span class="secret-back">${s.role === 'impostor'
          ? `<strong>You're the IMPOSTOR!</strong><small>Category: ${esc(s.category)}. Blend in and work out the word.</small>`
          : `<small>Your secret word</small><strong>${esc(s.word)}</strong><small>Category: ${esc(s.category)}</small>`}</span>
      </button>
      <p class="tiny muted center">Hide your screen! Tap the card again to cover it.</p>
    </div>`;
}

function cluesHTML(ctx, list, cur) {
  return `
    <div class="clue-board">
      <h3>Clues</h3>
      <ol>${list.map(c => `
        <li class="${c.id === cur ? 'current' : ''} ${c.t ? 'given' : ''}">
          ${avatarHTML(ctx.player(c.id), 'sm')}
          <span class="clue-name">${esc(c.id === ctx.uid ? 'You' : ctx.name(c.id))}</span>
          <span class="clue-text">${c.t ? `“${esc(c.t)}”` : c.id === cur ? 'thinking…' : '…'}</span>
        </li>`).join('')}</ol>
      <p class="tiny muted">${ctx.data.mode === 'decoy'
        ? 'Careful: the impostor got a similar word and might not know it!'
        : "Don't say the word itself. The impostor only knows the category."}${ctx.data.count > 1 ? ` There are ${ctx.data.count} impostors this round.` : ''}</p>
    </div>`;
}

function bindSecret(ctx, el) {
  const k = `${ctx.game.startedAt}:${ctx.round}`;
  el.querySelector('[data-secret]')?.addEventListener('click', e => {
    const b = e.currentTarget;
    const on = !b.classList.contains('revealed');
    b.classList.toggle('revealed', on);
    b.setAttribute('aria-pressed', String(on));
    if (on) revealed.add(k); else revealed.delete(k);
  });
}

export default {
  id: 'impostor',
  title: 'Impostor: Word Edition',
  emoji: '🤫',
  short: 'Everyone knows the secret word… except the impostor. Find them!',
  description: 'Everyone gets the same secret word except the impostor. Type one clue each, then vote out the faker before they blend in.',
  category: 'Deduction',
  players: '3+',
  minPlayers: 3,
  duration: '10–30 min',
  accent: '#16a34a',
  featured: true,
  rules: [
    'Tap your card to see your secret word. Hide your screen!',
    'Players take turns typing one short clue about the word, in the order shown. Never type the word itself.',
    'The impostor only knows the category (or, in Decoy mode, secretly has a different word) and has to bluff.',
    'When everyone has given a clue, vote for the impostor. Catch them: +1 for each correct voter. Impostor escapes: +3.',
    "It's a party, not a tournament, so no peeking at other screens!"
  ],
  content: ['impostorWords'],
  categorySheet: 'impostorWords',
  defaultRounds: 5,
  progressLabel: 'clues given',
  options: [
    { key: 'mode', label: 'Impostor gets', type: 'select', default: 'blank', choices: [['blank', 'Only the category (knows they are the impostor)'], ['decoy', 'A similar decoy word (may not realise!)']] },
    { key: 'impostors', label: 'Impostors', type: 'select', default: 1, choices: [[1, '1 impostor'], [2, '2 impostors (5+ players)']] },
    { key: 'difficulty', label: 'Word difficulty', type: 'select', default: 'any', choices: [['any', 'Any'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']] },
    { key: 'timer', label: 'Time for all clues', type: 'select', default: 0, choices: [[0, 'No timer'], [120, '2 minutes'], [180, '3 minutes'], [300, '5 minutes']] },
    { key: 'voteTimer', label: 'Discussion & voting time', type: 'select', default: 90, choices: [[0, 'No timer'], [60, '1 minute'], [90, '1½ minutes'], [120, '2 minutes']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const row = ctx.draw('impostorWords', { difficulty: ctx.options.difficulty });
    if (!row) return null;
    const ids = shuffle(ctx.players.map(p => p.id));
    const count = Math.min(Number(ctx.options.impostors) || 1, Math.max(1, Math.floor((ids.length - 1) / 2)));
    const imps = ids.slice(0, count);

    let decoy = null;
    if (ctx.options.mode === 'decoy') {
      const d = ctx.draw('impostorWords', {
        categories: [],
        filter: r => (r.category || '') === (row.category || '') && r.word.toLowerCase() !== row.word.toLowerCase()
      });
      decoy = d?.word || null;
    }

    const secret = {};
    for (const id of ids) {
      if (!imps.includes(id)) secret[id] = { role: 'crew', word: row.word, category: row.category || '' };
      else if (decoy) secret[id] = { role: 'crew', word: decoy, category: row.category || '' };   // decoy doesn't know
      else secret[id] = { role: 'impostor', category: row.category || '' };
    }
    return {
      data: { category: row.category || '', order: shuffle(ctx.players.map(p => p.id)), mode: decoy ? 'decoy' : 'blank', count: imps.length },
      secret,
      hostOnly: { impostors: imps, word: row.word, decoy }
    };
  },

  // Clue stage: every player gives one clue, in order.
  eligible: ctx => order(ctx),
  ready(ctx) {
    const o = order(ctx);
    return o.length > 0 && o.every(id => isClue(ctx.votes[id]));
  },
  key: ctx => order(ctx).map(id => clueText(ctx.votes[id])).join('|'),

  renderPlay(ctx) {
    const cur = currentSpeaker(ctx);
    const list = order(ctx).map(id => ({ id, t: clueText(ctx.votes[id]) }));
    let action;
    if (clueText(ctx.myVote)) {
      action = `<p class="center muted">Your clue is in. ${cur ? `Waiting for ${esc(ctx.name(cur))}…` : 'Voting starts in a moment…'}</p>`;
    } else if (cur === ctx.uid) {
      action = `
        <form class="guess-form" data-clue-form>
          <input name="answer" maxlength="60" required autocomplete="off" placeholder="One short clue (not the word!)" aria-label="Your clue">
          <button class="btn btn-primary">Give clue</button>
        </form>
        <p class="tiny muted center">It's your turn. Everyone will see your clue.</p>`;
    } else {
      action = `<p class="center muted">${cur ? `${esc(ctx.name(cur))} is thinking of a clue…` : ''}</p>`;
    }
    return `${secretCard(ctx)}${cluesHTML(ctx, list, cur)}${action}`;
  },

  bindPlay(ctx, el) {
    bindSecret(ctx, el);
    const form = el.querySelector('[data-clue-form]');
    form?.addEventListener('submit', e => {
      e.preventDefault();
      const text = form.answer.value.trim().slice(0, 60);
      if (!text) return;
      form.querySelector('button').disabled = true;
      ctx.vote('clue:' + text);
    });
  },

  // Step 1 of the reveal: freeze the clues and open voting.
  reveal(ctx) {
    const vt = Number(ctx.options.voteTimer) || 0;
    return {
      result: {
        clues: order(ctx).map(id => ({ id, t: clueText(ctx.votes[id]) })),
        voteEndsAt: vt ? ctx.now() + vt * 1000 : null
      },
      votesCast: 0
    };
  },

  revealStatus(ctx) {
    if (!ctx.result || ctx.result.final) return null;
    return ctx.players.map(p => ({ id: p.id, done: isVoteFor(ctx, ctx.votes[p.id]) }));
  },

  revealReady(ctx) {
    const s = this.revealStatus(ctx);
    return !!s && s.length > 0 && s.every(x => x.done);
  },

  // Step 2: count the votes and reveal the impostor.
  async finalize(ctx) {
    const h = ctx.hostData || (await db.get(ctx.session.path('hostOnly'))) || {};
    const imps = h.impostors || [];
    const votes = Object.fromEntries(Object.entries(ctx.votes || {}).filter(([, v]) => isVoteFor(ctx, v)));
    const { rows, total, winners } = ctx.kit.playerTally(ctx, votes);
    const caught = winners.length === 1 && imps.includes(winners[0]);   // a tie lets the impostor escape
    const scores = {};
    for (const [voter, v] of Object.entries(votes)) {
      if (imps.includes(v) && !imps.includes(voter)) scores[voter] = 1;
    }
    if (!caught) imps.forEach(id => { scores[id] = (scores[id] || 0) + 3; });
    return {
      result: { imps, word: h.word || '?', decoy: h.decoy || null, rows, total, winners, caught },
      scores,
      voted: Object.fromEntries(rows.map(r => [r.id, r.count])),
      votesCast: total,
      history: { emoji: '🤫', text: `${ctx.kit.names(ctx, imps)} ${caught ? 'got caught' : 'escaped'}, word: ${h.word || '?'}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    const clues = r.clues || [];
    if (!r.final) {
      return `
        ${secretCard(ctx)}
        ${cluesHTML(ctx, clues, null)}
        <div class="vote-head"><h3>Who's the impostor?</h3>${r.voteEndsAt ? '<span class="timer" data-vote-timer></span>' : ''}</div>
        <p class="tiny muted center">Talk it over in the chat, then vote. You can change your vote until voting ends.</p>
        ${ctx.kit.playerVote(ctx)}`;
    }
    const imps = r.imps || [];
    const plural = imps.length > 1;
    return `
      <div class="winner-spot pop">
        <p class="muted">The impostor${plural ? 's were' : ' was'}…</p>
        <div class="avatar-row">${imps.map(id => avatarHTML(ctx.player(id), 'xl')).join('')}</div>
        <h2>${esc(ctx.kit.names(ctx, imps))}!</h2>
      </div>
      <p class="commentary">${r.caught ? '🎯 Caught red-handed! Crew members who voted correctly get +1.' : `😎 ${plural ? 'They' : 'The impostor'} escaped! +3 for blending in.`}</p>
      <div class="word-reveal">
        <span>Secret word: <strong>${esc(r.word)}</strong></span>
        ${r.decoy ? `<span>Impostor's decoy: <strong>${esc(r.decoy)}</strong></span>` : ''}
      </div>
      ${cluesHTML(ctx, clues, null)}
      ${r.total ? ctx.kit.playerBars(ctx, r.rows || [], r.winners || []) : '<p class="muted center">No votes this round.</p>'}`;
  },

  bindReveal(ctx, el) {
    bindSecret(ctx, el);
    stopVoteTimer?.();
    stopVoteTimer = null;
    const t = el.querySelector('[data-vote-timer]');
    if (t && ctx.result?.voteEndsAt && !ctx.result.final) stopVoteTimer = countdown(t, ctx.result.voteEndsAt, ctx.now);
  }
};
