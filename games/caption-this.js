// Caption This: everyone sees the same funny picture and writes a caption in secret.
// Captions are shown without names and everyone votes for the funniest one (not their own).
// The best caption gets +3. Pictures come from the "captionThis" sheet tab.
import { esc, shuffle } from '../js/utils.js';
import { avatarHTML, countdown } from '../js/ui.js';
import { db } from '../js/database.js';

const BEST = 3;
let stopVoteTimer = null;
const hasVoted = v => typeof v === 'string' && /^a\d+$/.test(v);
const isImage = u => /^https:\/\/\S+$/i.test(String(u || '').trim());
const typeOf = r => (String(r.type || '').toLowerCase().startsWith('situ') ? 'situation' : 'meme');

// Unsplash links get a sensible size so pictures load quickly on phones.
function imgSrc(u) {
  const s = String(u || '').trim();
  if (!/^https:\/\/images\.unsplash\.com\//i.test(s) || /[?&]w=\d/.test(s)) return s;
  return s + (s.includes('?') ? '&' : '?') + 'auto=format&fit=crop&w=900&q=70';
}

const picture = (src, small = false) => `
  <figure class="cap-figure ${small ? 'small' : ''}">
    <img src="${esc(src)}" alt="Picture to caption" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('broken')">
  </figure>`;

export default {
  id: 'caption-this',
  title: 'Caption This',
  emoji: '😂',
  short: 'One funny picture, everyone writes a caption, the room votes for the funniest.',
  description: 'A meme-worthy picture or an unusual situation appears. Everyone writes a caption in secret, then votes for the best one. No names until the results!',
  category: 'Party',
  players: '3+',
  minPlayers: 3,
  duration: '10–25 min',
  accent: '#f59e0b',
  featured: true,
  rules: [
    'Everyone sees the same picture: a meme-worthy face or an unusual situation.',
    'Write the funniest caption you can, in secret.',
    'All captions appear without names. Vote for the funniest one. You can\'t vote for your own.',
    'The caption with the most votes gets +3. Ties share the prize.'
  ],
  content: ['captionThis'],
  categorySheet: 'captionThis',
  defaultRounds: 8,
  progressLabel: 'written',
  options: [
    { key: 'kind', label: 'Pictures', type: 'select', default: 'mix', choices: [['mix', 'Take turns: memes and unusual situations'], ['meme', 'Memes only'], ['situation', 'Unusual situations only']] },
    { key: 'timer', label: 'Writing time', type: 'select', default: 75, choices: [[0, 'No timer'], [45, '45 seconds'], [75, '75 seconds'], [120, '2 minutes']] },
    { key: 'voteTimer', label: 'Voting time', type: 'select', default: 45, choices: [[0, 'No timer'], [30, '30 seconds'], [45, '45 seconds'], [60, '60 seconds']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const kind = ctx.options.kind || 'mix';
    const want = kind === 'mix' ? (ctx.round % 2 ? 'meme' : 'situation') : kind;
    const row = ctx.draw('captionThis', { filter: r => isImage(r.imageUrl) && typeOf(r) === want })
      || ctx.draw('captionThis', { filter: r => isImage(r.imageUrl) });
    if (!row) return null;
    return { data: { img: imgSrc(row.imageUrl), kind: typeOf(row), cat: row.category || '' }, secret: null };
  },

  renderPlay(ctx) {
    const d = ctx.data;
    const submitted = ctx.myGuess ? (typeof ctx.myGuess.v === 'string' ? ctx.myGuess.v : '') : (ctx.myVote ? '' : null);
    return `
      <div class="tags center"><span class="category-tag">${d.kind === 'situation' ? '🤔 Unusual situation' : '😂 Meme'}</span>${d.cat ? `<span class="category-tag">${esc(d.cat)}</span>` : ''}</div>
      ${picture(d.img)}
      ${ctx.kit.guessForm({ multiline: true, max: 120, button: 'Send caption', submitted, placeholder: 'Your funniest caption…' })}
      <p class="tiny muted center">Captions stay anonymous until the results.</p>`;
  },

  // Step 1 of the reveal: show every caption without names and open voting.
  reveal(ctx) {
    const list = shuffle(Object.entries(ctx.guesses || {})
      .filter(([, g]) => typeof g?.v === 'string' && g.v.trim())
      .map(([id, g]) => ({ id, t: g.v.trim().slice(0, 120) })));
    const answers = list.map((a, i) => ({ k: 'a' + i, t: a.t }));
    const authors = Object.fromEntries(list.map((a, i) => ['a' + i, a.id]));
    if (answers.length < 2) {
      return {
        result: { img: ctx.data.img, answers, authors, final: true, few: true, tally: {}, winners: [] },
        votesCast: 0,
        history: { emoji: '😂', text: 'Not enough captions this round' }
      };
    }
    const vt = Number(ctx.options.voteTimer) || 0;
    return {
      result: { img: ctx.data.img, answers, voteEndsAt: vt ? ctx.now() + vt * 1000 : null },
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

  // Step 2: count the votes (your own caption doesn't count) and give the best caption +3.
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
    const scores = {};
    winners.forEach(k => { scores[authors[k]] = (scores[authors[k]] || 0) + BEST; });
    const best = (ctx.result?.answers || []).find(a => a.k === winners[0]);
    return {
      result: { tally, authors, winners },
      scores,
      votesCast: cast,
      voted: Object.fromEntries(Object.entries(tally).map(([k, n]) => [authors[k], n])),
      history: { emoji: '😂', text: winners.length ? `${ctx.name(authors[winners[0]])}: "${best?.t || ''}"` : 'No votes this round' }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    const answers = r.answers || [];
    const pic = picture(r.img || ctx.data.img, true);

    if (!r.final) {
      const mine = ctx.secret?.mine;
      const voted = hasVoted(ctx.myVote);
      return `${pic}
        <div class="vote-head">
          <p class="muted">${voted ? 'Vote locked in. You can change it until voting ends.' : 'Tap the funniest caption.'}</p>
          ${r.voteEndsAt ? '<span class="timer" data-vote-timer></span>' : ''}
        </div>
        <div class="answer-list">${answers.map(a => {
          const own = a.k === mine;
          return `<button class="answer-card answer-vote ${ctx.myVote === a.k ? 'selected' : ''} ${own ? 'own' : ''}" ${own ? 'disabled' : `data-vote="${esc(a.k)}"`}>
            <p>“${esc(a.t)}”</p>${own ? '<span class="tiny muted">Your caption</span>' : ''}
          </button>`;
        }).join('')}</div>`;
    }

    if (r.few) return `${pic}<p class="muted center">Not enough captions to vote on this round.</p>`;

    const tally = r.tally || {}, authors = r.authors || {}, winners = r.winners || [];
    const sorted = [...answers].sort((a, b) => (tally[b.k] || 0) - (tally[a.k] || 0));
    const winnerIds = winners.map(k => authors[k]);
    return `${pic}
      ${winnerIds.length
        ? `<div class="winner-spot pop">${avatarHTML(ctx.player(winnerIds[0]), 'xl')}<h2>${esc(ctx.kit.names(ctx, winnerIds))}</h2><p class="muted">${winnerIds.length > 1 ? 'Tied for the best caption!' : 'Best caption! +3'}</p></div>`
        : '<p class="commentary">No votes this round 🤷</p>'}
      <div class="answer-list">${sorted.map(a => {
        const id = authors[a.k], n = tally[a.k] || 0, win = winners.includes(a.k);
        return `<div class="answer-card ${win ? 'best' : ''}">
          <p>“${esc(a.t)}”</p>
          <div class="answer-by">${avatarHTML(ctx.player(id), 'sm')} ${esc(ctx.name(id))}<span class="vote-count">${n} vote${n === 1 ? '' : 's'}${win ? ' · +3' : ''}</span></div>
        </div>`;
      }).join('')}</div>`;
  },

  bindReveal(ctx, el) {
    stopVoteTimer?.();
    stopVoteTimer = null;
    const t = el.querySelector('[data-vote-timer]');
    if (t && ctx.result?.voteEndsAt && !ctx.result.final) stopVoteTimer = countdown(t, ctx.result.voteEndsAt, ctx.now);
  }
};
