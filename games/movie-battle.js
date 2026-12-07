// Daily Brain Battle: Movie Edition... emoji clues, progressive clues and rapid fire.
// Answers live in rooms/<CODE>/hostOnly (host-readable only) until the reveal.
import { esc, pick, randInt, splitList, answerMatches } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';
import { db } from '../js/database.js';

const SHEET = { emoji: 'movieEmoji', clues: 'movieClues', rapid: 'movieRapidFire' };
const TIME = { emoji: 30, clues: 30, rapid: 15 };
const MODE_LABEL = { emoji: '😀 Emoji Movie', clues: '🕵️ Progressive Clues', rapid: '⚡ Rapid Fire' };
const answersOf = s => splitList(s, /[|;]/);

function points(mode, stage) {
  if (mode === 'clues') return Math.max(1, 4 - (stage || 1));   // 3 / 2 / 1
  if (mode === 'rapid') return 2;
  return 3;
}

export default {
  id: 'movie-battle',
  title: 'Daily Brain Battle: Movie Edition',
  emoji: '🎬',
  short: 'Guess movies from emoji, sneaky clues and rapid-fire questions.',
  description: 'A movie quiz showdown across Bollywood, Hollywood, South Indian and animated films. Fast fingers and big brains win.',
  category: 'Trivia',
  players: '2+',
  minPlayers: 2,
  duration: '10–20 min',
  accent: '#3b82f6',
  featured: true,
  rules: [
    'Each round is an emoji puzzle, a set of progressive clues, or a rapid-fire question.',
    'Type your answer before the timer ends. Small typos are forgiven.',
    'Emoji: 3 points. Clues: 3, 2 or 1 point depending on how many clues you needed. Rapid fire: 2 points.',
    'The first correct answer each round earns +1 bonus.'
  ],
  content: ['movieEmoji', 'movieClues', 'movieRapidFire'],
  categorySheet: 'movieEmoji',
  defaultRounds: 10,
  progressLabel: 'answered',
  options: [
    { key: 'mode', label: 'Mode', type: 'select', default: 'mix', choices: [['mix', '🎲 Mix it up'], ['emoji', '😀 Emoji Movie Guess'], ['clues', '🕵️ Progressive Clues'], ['rapid', '⚡ Rapid Fire']] },
    { key: 'difficulty', label: 'Difficulty', type: 'select', default: 'any', choices: [['any', 'Any'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']] }
  ],

  makeRound(ctx) {
    const want = ctx.options.mode === 'mix' ? pick(['emoji', 'clues', 'rapid']) : ctx.options.mode;
    const opts = { categories: ctx.categories, difficulty: ctx.options.difficulty };
    for (const mode of [want, 'emoji', 'clues', 'rapid']) {
      const row = ctx.draw(SHEET[mode], opts);
      if (!row) continue;
      const base = { mode, cat: row.category, diff: row.difficulty, stage: 1 };
      if (mode === 'emoji') {
        return { timer: TIME.emoji, data: { ...base, clue: row.emojiClue },
          hostOnly: { title: row.answer, answers: [row.answer, ...answersOf(row.aliases)] } };
      }
      if (mode === 'clues') {
        const clues = [row.clue1, row.clue2, row.clue3].filter(Boolean);
        return { timer: TIME.clues, data: { ...base, clues: clues.slice(0, 1) },
          hostOnly: { title: row.answer, answers: [row.answer, ...answersOf(row.aliases)], clues } };
      }
      const answers = answersOf(row.acceptedAnswers);
      return { timer: TIME.rapid, data: { ...base, q: row.question }, hostOnly: { title: answers[0] || '?', answers } };
    }
    return null;
  },

  // Progressive clues: the host reveals clue 2 at 10 s and clue 3 at 20 s.
  hostTick(ctx) {
    if (ctx.data.mode !== 'clues') return null;
    const all = ctx.hostData?.clues;
    if (!all) return null;
    const stage = Math.min(3, all.length, 1 + Math.floor((ctx.now() - (ctx.game.roundAt || 0)) / 10000));
    if (stage <= (ctx.data.stage || 1)) return null;
    return { stage, clues: all.slice(0, stage) };
  },

  renderPlay(ctx) {
    const d = ctx.data;
    let puzzle = '';
    if (d.mode === 'emoji') puzzle = `<div class="movie-clue emoji-clue" aria-label="Emoji clue">${esc(d.clue)}</div>`;
    else if (d.mode === 'clues') {
      puzzle = `<ol class="clue-list">${(d.clues || []).map((c, i) => `<li class="pop" style="--i:${i}"><span class="tiny muted">Clue ${i + 1}</span> ${esc(c)}</li>`).join('')}</ol>
        <p class="tiny muted center">Answer now for ${points('clues', d.stage)} point${points('clues', d.stage) === 1 ? '' : 's'} · more clues appear every 10 seconds</p>`;
    } else puzzle = `<h2 class="big-question">${esc(d.q)}</h2>`;

    const submitted = ctx.myGuess
      ? (typeof ctx.myGuess.v === 'string' ? ctx.myGuess.v : '')
      : (ctx.myVote ? '' : null);

    return `
      <div class="question-card">
        <div class="tags center"><span class="category-tag">${MODE_LABEL[d.mode]}</span>${d.cat ? `<span class="category-tag">${esc(d.cat)}</span>` : ''}${d.diff ? `<span class="category-tag">${esc(d.diff)}</span>` : ''}</div>
        ${puzzle}
      </div>
      ${ctx.kit.guessForm({ placeholder: d.mode === 'rapid' ? 'Your answer…' : 'Movie title…', submitted, max: 80 })}
      <p class="tiny muted center">First correct answer gets +1 bonus. Your answer stays private until the reveal.</p>`;
  },

  async reveal(ctx) {
    const h = ctx.hostData || (await db.get(ctx.session.path('hostOnly'))) || {};
    const answers = h.answers || [];
    const mode = ctx.data.mode;
    const entries = Object.entries(ctx.guesses || {}).sort((a, b) => (a[1]?.at || 0) - (b[1]?.at || 0));
    const scores = {};
    const correct = [];
    for (const [id, g] of entries) {
      if (typeof g?.v !== 'string' || !answerMatches(g.v, answers)) continue;
      scores[id] = points(mode, g.stage) + (correct.length ? 0 : 1);
      correct.push(id);
    }
    return {
      result: {
        title: h.title || '???',
        mode,
        clues: h.clues || null,
        first: correct[0] || null,
        guesses: entries.map(([id, g]) => ({ id, v: String(g?.v ?? '').slice(0, 60), ok: correct.includes(id), pts: scores[id] || 0 }))
      },
      scores,
      votesCast: 0,
      history: { emoji: '🎬', text: `${h.title || '???'}... ${correct.length ? `${correct.length} got it` : 'nobody got it'}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {};
    const d = ctx.data;
    const guesses = r.guesses || [];
    return `
      <div class="reveal-title pop">
        <p class="muted">${d.mode === 'emoji' ? esc(d.clue) + ' was…' : 'The answer was…'}</p>
        <h2 class="big-answer">🎬 ${esc(r.title)}</h2>
      </div>
      ${r.clues ? `<ol class="clue-list done">${r.clues.map((c, i) => `<li><span class="tiny muted">Clue ${i + 1}</span> ${esc(c)}</li>`).join('')}</ol>` : ''}
      ${r.first ? `<p class="commentary">⚡ ${esc(ctx.name(r.first))} was fastest!</p>` : ''}
      ${guesses.length ? `<ul class="guess-list">${guesses.map(g => `
        <li class="${g.ok ? 'ok' : 'bad'}">
          ${avatarHTML(ctx.player(g.id), 'sm')}
          <strong>${esc(ctx.name(g.id))}</strong>
          <span class="guess-text">${esc(g.v)}</span>
          <span class="guess-pts">${g.ok ? `+${g.pts}` : '✗'}</span>
        </li>`).join('')}</ul>` : '<p class="muted center">Nobody answered in time ⏰</p>'}`;
  }
};
