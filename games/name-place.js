// Name, Place, Animal, Thing: a letter appears and everyone fills every column in secret.
// Then every player checks one friend's sheet in a circle: A checks B, B checks C … the last player checks A.
// Nothing is judged automatically: the checker ticks ✓ or ✗ for every answer. Blank answers score 0.
// Points per column: accepted and unique 10 · accepted but the same as someone else's 5 · rejected or blank 0.
import { esc, pick, shuffle } from '../js/utils.js';
import { avatarHTML, countdown } from '../js/ui.js';

const COLUMNS = {
  classic: ['Name', 'Place', 'Animal', 'Thing'],
  plus: ['Name', 'Place', 'Animal', 'Thing', 'Food', 'Movie'],
  mega: ['Name', 'Place', 'Animal', 'Thing', 'Food', 'Movie', 'Brand', 'Job']
};
const EASY = 'ABCDEFGHIJKLMNOPRSTW'.split('');   // no Q, U, V, X, Y, Z
const ALL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const MAX = 40;
const UNIQUE = 10;
const SAME = 5;
const NOTE = { blank: 'Left blank', rejected: 'Rejected by the checker', unchecked: 'Not checked, so it counts' };

let timers = [];
const drafts = new Map();   // this tab's marks while checking: '1' correct, '0' wrong, '?' not marked yet, '-' blank
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const colsOf = x => (Array.isArray(x?.cols) && x.cols.length ? x.cols : COLUMNS.classic);
const isReview = v => typeof v === 'string' && v.startsWith('r:');
const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const lettersOnly = s => plain(s).replace(/[^a-z0-9]/g, '');
const noArticle = s => String(s || '').trim().replace(/^(the|a|an)\s+/i, '');
// Answers count as "the same" when only capitals, accents, spaces, "the" or a plural s differ.
const sameKey = s => lettersOnly(noArticle(s)).replace(/(.{3,})s$/, '$1');

function sheetOf(r, id, n) {
  const s = r?.sheets?.[id] || {};
  const a = Array.from({ length: n }, (_, i) => String(s.a?.[i] ?? '').trim());
  return { a, open: a.map(Boolean) };
}

function draftFor(ctx, s) {
  const key = roundKey(ctx);
  let d = drafts.get(key);
  if (!d || d.length !== s.a.length) {
    const sent = isReview(ctx.myVote) ? ctx.myVote.slice(2) : '';
    d = s.open.map((o, i) => (!o ? '-' : sent[i] === '1' || sent[i] === '0' ? sent[i] : '?'));
    drafts.set(key, d);
  }
  return d;
}

const sendLabel = (left, sent) =>
  left ? `Mark every answer (${left} left)` : isReview(sent) ? '✓ Check sent. Tap to update' : 'Send my check ✓';

const letterHTML = (letter, small = false) =>
  `<div class="npat-letter ${small ? 'small' : 'pop'}">${small ? '' : '<span class="tiny muted">Your letter</span>'}<b>${esc(letter || '?')}</b></div>`;

export default {
  id: 'name-place',
  title: 'Name, Place, Animal, Thing',
  emoji: '🔤',
  short: 'One letter, four columns, one race. Matching answers score less!',
  description: 'The classic notebook game on your phones. A letter appears, everyone writes a name, place, animal and thing in secret, then friends check each other\'s answers.',
  category: 'Trivia',
  players: '2+',
  minPlayers: 2,
  duration: '10–25 min',
  accent: '#6366f1',
  featured: true,
  rules: [
    'A random letter appears. Write a Name, Place, Animal and Thing that start with it, in secret.',
    'Enter jumps to the next empty box. When every box is filled, Enter hands in your sheet; otherwise tap Done.',
    'Depending on the settings, the first player to finish starts a short countdown for everyone else.',
    'Then everyone checks one friend\'s answers in a circle (A checks B, B checks C, and the last player checks A) and ticks ✓ or ✗ for each answer.',
    'Accepted and unique: 10 points. Accepted but the same as someone else\'s: 5 points. Rejected or blank: 0.'
  ],
  content: [],
  defaultRounds: 5,
  progressLabel: 'finished',
  options: [
    { key: 'columns', label: 'Columns', type: 'select', default: 'classic', choices: [['classic', 'Name · Place · Animal · Thing'], ['plus', '+ Food & Movie'], ['mega', '+ Food, Movie, Brand & Job']] },
    { key: 'letters', label: 'Letters', type: 'select', default: 'easy', choices: [['easy', 'Friendly letters (no Q, U, V, X, Y, Z)'], ['all', 'All 26 letters']] },
    { key: 'timer', label: 'Writing time', type: 'select', default: 90, choices: [[0, 'No timer'], [60, '60 seconds'], [90, '90 seconds'], [120, '2 minutes'], [180, '3 minutes']] },
    { key: 'stop', label: 'When the first player finishes', type: 'select', default: 15, choices: [[0, 'Everyone keeps the full time'], [10, 'Others get 10 more seconds'], [15, 'Others get 15 more seconds'], [30, 'Others get 30 more seconds']] },
    { key: 'reviewTimer', label: 'Checking time', type: 'select', default: 60, choices: [[0, 'No timer'], [45, '45 seconds'], [60, '60 seconds'], [90, '90 seconds']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const pool = ctx.options.letters === 'all' ? ALL : EASY;
    const used = Array.isArray(ctx.hostData?.letters) ? ctx.hostData.letters : [];
    const fresh = pool.filter(l => !used.includes(l));
    const letter = pick(fresh.length ? fresh : pool);
    const cols = COLUMNS[ctx.options.columns] || COLUMNS.classic;
    return { data: { letter, cols }, hostOnly: { letters: [...used, letter].slice(-26) } };
  },

  // HOST, every second: the first finished sheet starts the "hurry up" countdown.
  hostTick(ctx) {
    const extra = Number(ctx.options.stop) || 0;
    if (!extra || ctx.data.stopAt) return null;
    const first = Object.entries(ctx.guesses || {})
      .filter(([, g]) => g && g.v)
      .sort((a, b) => (a[1].at || 0) - (b[1].at || 0))[0];
    if (!first) return null;
    const stopAt = (first[1].at || ctx.now()) + extra * 1000;
    if (ctx.game.endsAt && stopAt >= ctx.game.endsAt) return null;
    return { stopAt, stopBy: first[0] };
  },

  ready(ctx) {
    const ids = ctx.players.map(p => p.id);
    if (ids.length && ids.every(id => ctx.votes[id] != null)) return true;
    return !!ctx.data.stopAt && ctx.now() >= ctx.data.stopAt;
  },

  renderPlay(ctx) {
    const d = ctx.data, cols = colsOf(d);
    const stop = d.stopAt
      ? `<p class="npat-stop">✋ ${esc(ctx.name(d.stopBy))} is done! Time left: <span class="npat-clock" data-stop-timer></span></p>`
      : '';
    if (ctx.myGuess || ctx.myVote) {
      const v = ctx.myGuess?.v && typeof ctx.myGuess.v === 'object' ? ctx.myGuess.v : null;
      return `${letterHTML(d.letter)}
        <div class="locked-in">🔒 Answers handed in. Waiting for everyone else…</div>
        ${v ? `<ul class="npat-mine">${cols.map((c, i) => {
          const a = String(v['f' + i] || '').trim();
          return `<li><b>${esc(c)}</b><span>${a ? esc(a) : '-'}</span></li>`;
        }).join('')}</ul>` : ''}
        ${stop}`;
    }
    return `${letterHTML(d.letter)}${stop}
      <form class="npat-form" data-npat autocomplete="off" novalidate>
        ${cols.map((c, i) => `<label class="npat-field"><span>${esc(c)}</span><input name="f${i}" maxlength="${MAX}" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="next" placeholder="${esc(d.letter || '')}…"></label>`).join('')}
        <p class="form-error" data-err></p>
        <button type="submit" class="btn btn-primary btn-lg btn-block">✋ Done!</button>
      </form>
      <p class="tiny muted center">Every answer should start with <strong>${esc(d.letter || '')}</strong>. Enter jumps to the next empty box. Your checker decides what counts!</p>`;
  },

  bindPlay(ctx, el) {
    clearTimers();
    const d = ctx.data;
    const clock = el.querySelector('[data-stop-timer]');
    if (clock && d.stopAt) timers.push(countdown(clock, d.stopAt, ctx.now));
    const form = el.querySelector('[data-npat]');
    if (!form) return;
    const inputs = [...form.querySelectorAll('input[name^="f"]')];

    let sent = false;
    const send = auto => {
      if (sent) return;
      const v = {};
      inputs.forEach(i => { v[i.name] = i.value.trim().slice(0, MAX); });
      if (!Object.values(v).some(Boolean)) {
        if (!auto) form.querySelector('[data-err]').textContent = 'Fill in at least one answer first.';
        return;
      }
      sent = true;
      form.querySelector('button').disabled = true;
      ctx.guess(v);
    };
    form.addEventListener('submit', e => { e.preventDefault(); send(false); });

    // Enter: jump to the next empty box. Only when every box is filled does Enter hand in the sheet.
    form.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || !e.target.matches('input[name^="f"]')) return;
      e.preventDefault();
      const at = inputs.indexOf(e.target);
      const next = [...inputs.slice(at + 1), ...inputs.slice(0, at)].find(x => !x.value.trim());
      if (next) next.focus();
      else if (e.target.value.trim()) send(false);
    });

    // Hand in whatever is typed just before time runs out.
    const ends = [ctx.game.endsAt, d.stopAt].filter(Boolean);
    if (ends.length) {
      const id = setTimeout(() => send(true), Math.max(0, Math.min(...ends) - ctx.now() - 1500));
      timers.push(() => clearTimeout(id));
    }
  },

  // Step 1 of the reveal: freeze every sheet and hand out the checking circle.
  reveal(ctx) {
    const d = ctx.data, cols = colsOf(d);
    const active = ctx.players.map(p => p.id);
    const authors = [...new Set([...active, ...Object.keys(ctx.guesses || {}).filter(id => ctx.player(id))])];
    const sheets = {};
    for (const id of authors) {
      const v = ctx.guesses?.[id]?.v;
      sheets[id] = { a: cols.map((_, i) => (v && typeof v === 'object' ? String(v['f' + i] || '') : '').trim().slice(0, MAX)) };
    }
    const ring = shuffle(active);
    const pairs = ring.length > 1 ? ring.map((id, i) => [id, ring[(i + 1) % ring.length]]) : [];
    const vt = Number(ctx.options.reviewTimer) || 0;
    return {
      result: { letter: d.letter, cols, sheets, pairs, voteEndsAt: vt && pairs.length ? ctx.now() + vt * 1000 : null },
      votesCast: 0
    };
  },

  revealStatus(ctx) {
    const r = ctx.result;
    if (!r || r.final) return null;
    const n = colsOf(r).length;
    const active = new Set(ctx.players.map(p => p.id));
    return (r.pairs || [])
      .filter(([rev]) => active.has(rev))
      .map(([rev, author]) => ({ id: rev, done: isReview(ctx.votes[rev]) || !sheetOf(r, author, n).open.some(Boolean) }));
  },

  revealReady(ctx) {
    const s = this.revealStatus(ctx);
    return !!s && s.every(x => x.done);
  },

  // Step 2: apply the checks, then score every column (10 unique · 5 same · 0 rejected or blank).
  finalize(ctx) {
    const r = ctx.result || {};
    const cols = colsOf(r), n = cols.length;
    const ids = Object.keys(r.sheets || {});
    const checkerOf = Object.fromEntries((r.pairs || []).map(([rev, author]) => [author, rev]));
    const verdicts = {}, pts = {}, totals = {}, scores = {};
    let reviews = 0;
    for (const id of ids) {
      const s = sheetOf(r, id, n);
      const v = ctx.votes?.[checkerOf[id]];
      const marks = isReview(v) ? v.slice(2) : '';
      if (marks) reviews++;
      verdicts[id] = s.open.map((o, i) => (!o ? 'blank' : marks[i] === '0' ? 'rejected' : marks[i] === '1' ? 'ok' : 'unchecked'));
      pts[id] = cols.map(() => 0);
    }
    for (let i = 0; i < n; i++) {
      const groups = {};
      for (const id of ids) {
        const v = verdicts[id][i];
        if (v !== 'ok' && v !== 'unchecked') continue;
        const k = sameKey(sheetOf(r, id, n).a[i]);
        (groups[k] = groups[k] || []).push(id);
      }
      for (const list of Object.values(groups)) for (const id of list) pts[id][i] = list.length > 1 ? SAME : UNIQUE;
    }
    for (const id of ids) {
      totals[id] = pts[id].reduce((a, b) => a + b, 0);
      if (totals[id]) scores[id] = totals[id];
    }
    const best = Math.max(0, ...Object.values(totals));
    const top = best ? ids.filter(id => totals[id] === best) : [];
    return {
      result: { verdicts, pts, totals, top },
      scores,
      votesCast: reviews,
      history: { emoji: '🔤', text: `Letter ${r.letter}: ${top.length ? `${ctx.kit.names(ctx, top)} (+${best})` : 'no points'}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    const cols = colsOf(r), n = cols.length;

    if (!r.final) {
      const pairs = r.pairs || [];
      const mine = pairs.find(p => p[0] === ctx.uid);
      const checker = pairs.find(p => p[1] === ctx.uid)?.[0];
      const head = `<div class="vote-head">${letterHTML(r.letter, true)}<h3>Check time ✅</h3>${r.voteEndsAt ? '<span class="timer" data-vote-timer></span>' : ''}</div>`;
      let body;
      if (!mine) body = ctx.kit.waiting('Everyone is checking answers…');
      else {
        const author = mine[1];
        const s = sheetOf(r, author, n);
        if (!s.open.some(Boolean)) {
          body = `<p class="center muted">${esc(ctx.name(author))} left everything blank this round, so there's nothing to check. ✓</p>`;
        } else {
          const draft = draftFor(ctx, s);
          const left = draft.filter(x => x === '?').length;
          body = `<div class="npat-review">
            <div class="target-pill">${avatarHTML(ctx.player(author), 'sm')}<span>Check ${esc(ctx.name(author))}'s answers</span></div>
            ${cols.map((c, i) => s.open[i]
              ? `<div class="npat-row"><b>${esc(c)}</b><span class="ans">${esc(s.a[i])}</span>
                  <span class="npat-marks">
                    <button type="button" class="npat-mark yes ${draft[i] === '1' ? 'on' : ''}" data-npat-mark="${i}|1" aria-label="Correct">✓</button>
                    <button type="button" class="npat-mark no ${draft[i] === '0' ? 'on' : ''}" data-npat-mark="${i}|0" aria-label="Wrong">✗</button>
                  </span></div>`
              : `<div class="npat-row blank"><b>${esc(c)}</b><span class="ans">Left blank</span><span class="npat-auto">0</span></div>`).join('')}
            <button type="button" class="btn btn-primary btn-block" data-npat-send ${left ? 'disabled' : ''}>${sendLabel(left, ctx.myVote)}</button>
            <p class="tiny muted center">Tick ✓ for real answers that start with ${esc(r.letter)}. Tick ✗ for anything made up, too short or with the wrong letter. Small spelling slips are fine.</p>
          </div>`;
        }
      }
      return `${head}${body}${checker ? `<p class="tiny muted center">Your answers are being checked by ${esc(ctx.name(checker))}.</p>` : ''}`;
    }

    const totals = r.totals || {};
    const ids = Object.keys(r.sheets || {}).sort((a, b) => (totals[b] || 0) - (totals[a] || 0));
    const checkerOf = Object.fromEntries((r.pairs || []).map(([rev, author]) => [author, rev]));
    const top = r.top || [];
    const spot = top.length
      ? `<div class="winner-spot pop"><div class="avatar-row">${top.map(id => avatarHTML(ctx.player(id), top.length > 1 ? 'lg' : 'xl')).join('')}</div>
          <h2>${esc(ctx.kit.names(ctx, top))}</h2><p class="muted">Top of letter ${esc(r.letter)} with ${totals[top[0]]} points</p></div>`
      : '<p class="commentary">Nobody scored this round 🤷</p>';
    return `${letterHTML(r.letter, true)}${spot}
      <div class="npat-cards">${ids.map(id => {
        const s = sheetOf(r, id, n), v = r.verdicts?.[id] || [], p = r.pts?.[id] || [];
        return `<article class="npat-card ${id === ctx.uid ? 'me' : ''}">
          <header>${avatarHTML(ctx.player(id), 'sm')}<strong>${esc(ctx.name(id))}</strong><span class="npat-total">+${totals[id] || 0}</span></header>
          <ul>${cols.map((c, i) => {
            const pt = Number(p[i]) || 0;
            const note = pt === SAME ? 'Same as someone else' : v[i] === 'unchecked' ? NOTE.unchecked : pt ? '' : NOTE[v[i]] || '';
            return `<li class="pts-${pt}"><b>${esc(c)}</b><span>${s.a[i] ? esc(s.a[i]) : '-'}</span><em>${pt ? '+' + pt : '0'}</em>${note ? `<small>${esc(note)}</small>` : ''}</li>`;
          }).join('')}</ul>
          ${checkerOf[id] ? `<p class="tiny muted">Checked by ${esc(ctx.name(checkerOf[id]))}</p>` : ''}
        </article>`;
      }).join('')}</div>
      <p class="tiny muted center">10 = accepted and unique · 5 = same answer as someone else · 0 = rejected or blank</p>`;
  },

  bindReveal(ctx, el) {
    clearTimers();
    const r = ctx.result || {};
    const t = el.querySelector('[data-vote-timer]');
    if (t && r.voteEndsAt && !r.final) timers.push(countdown(t, r.voteEndsAt, ctx.now));
    if (r.final) return;
    const mine = (r.pairs || []).find(p => p[0] === ctx.uid);
    if (!mine) return;
    const draft = draftFor(ctx, sheetOf(r, mine[1], colsOf(r).length));
    const send = el.querySelector('[data-npat-send]');
    el.querySelectorAll('[data-npat-mark]').forEach(b => b.addEventListener('click', () => {
      const [i, v] = b.dataset.npatMark.split('|');
      draft[Number(i)] = v;
      b.parentElement.querySelectorAll('.npat-mark').forEach(x => x.classList.toggle('on', x === b));
      if (send) {
        const left = draft.filter(x => x === '?').length;
        send.disabled = left > 0;
        send.textContent = sendLabel(left, ctx.myVote);
      }
    }));
    send?.addEventListener('click', () => {
      if (draft.includes('?')) return;
      send.disabled = true;
      ctx.vote('r:' + draft.join(''));
    });
  }
};
