// Never Have I Ever: a statement appears and everyone secretly taps "I have" or "Never".
// All answers are revealed together.
// Statements come from the "neverHaveIEver" sheet tab.
import { esc } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';

const statement = s => String(s || '').trim()
  .replace(/^never\s+have\s+i\s+ever[\s,:.…-]*/i, '')
  .replace(/[.!?…]+$/, '')
  .trim();

export default {
  id: 'never-have-i-ever',
  title: 'Never Have I Ever',
  emoji: '🙊',
  short: 'Confess (or don\'t). Everyone taps "I have" or "Never" and the answers drop together.',
  description: 'The classic confession game. A statement appears, everyone answers in secret, and the whole room finds out who has, and who hasn\'t, at the same moment.',
  category: 'Party',
  players: '2+',
  minPlayers: 2,
  duration: '10–25 min',
  accent: '#06b6d4',
  featured: false,
  rules: [
    'A "Never have I ever…" statement appears.',
    'Tap 🙋 I have if you have done it, or 😇 Never if you haven\'t. Nobody sees your answer until everyone is in.',
    'You can change your answer until everyone is done.',
    'Depending on the settings, earn +1 for every "I have", +1 for every "Never", or play just for fun.',
    'Be honest and kind. Nobody has to explain anything they don\'t want to.'
  ],
  content: ['neverHaveIEver'],
  categorySheet: 'neverHaveIEver',
  defaultRounds: 12,
  progressLabel: 'answered',
  options: [
    { key: 'intensity', label: 'Max intensity', type: 'select', default: 1, choices: [[1, '🌱 Mild'], [2, '🌶️ Spicy'], [3, '🔥 Wild']] },
    { key: 'scoring', label: 'Points', type: 'select', default: 'bold', choices: [['bold', '+1 for every "I have" (most adventurous wins)'], ['saint', '+1 for every "Never" (the saint wins)'], ['none', 'Just for fun (no points)']] },
    { key: 'timer', label: 'Time per statement', type: 'select', default: 0, choices: [[0, 'No timer'], [15, '15 seconds'], [20, '20 seconds'], [30, '30 seconds']] }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const row = ctx.draw('neverHaveIEver', { maxIntensity: Number(ctx.options.intensity) || 1 });
    if (!row) return null;
    return { data: { text: statement(row.prompt), cat: row.category || '' } };
  },

  renderPlay(ctx) {
    const d = ctx.data;
    const mine = String(ctx.myVote || '')[0] || null;
    return `
      <div class="nh-card">
        <p class="nh-lead">Never have I ever…</p>
        <h2 class="big-question">${esc(d.text)}</h2>
        ${d.cat ? `<div class="tags center"><span class="category-tag">${esc(d.cat)}</span></div>` : ''}
      </div>
      ${ctx.kit.choices([
        { value: 'h', label: 'I have', emoji: '🙋', cls: 'choice-b' },
        { value: 'n', label: 'Never', emoji: '😇', cls: 'choice-a' }
      ], mine)}
      <p class="tiny muted center">${ctx.myVote ? 'Locked in. You can change it until everyone is done.' : 'Be honest… 👀'}</p>`;
  },

  reveal(ctx) {
    const have = [], never = [];
    for (const [id, raw] of Object.entries(ctx.votes || {})) {
      const c = String(raw || '')[0];
      if (!ctx.player(id) || (c !== 'h' && c !== 'n')) continue;
      (c === 'h' ? have : never).push(id);
    }
    const scores = {};
    if (ctx.options.scoring === 'bold') have.forEach(id => { scores[id] = 1; });
    if (ctx.options.scoring === 'saint') never.forEach(id => { scores[id] = 1; });
    const t = ctx.data.text || '';
    return {
      result: { text: t, have, never },
      scores,
      history: { emoji: '🙊', text: `${t.length > 40 ? t.slice(0, 39) + '…' : t}: ${have.length}/${have.length + never.length} have` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {}, have = r.have || [], never = r.never || [];
    const total = have.length + never.length;
    const side = (label, ids, cls, emoji) => `
      <div class="tot-side ${cls}">
        <div class="tot-pct">${emoji} ${ids.length}</div>
        <h3>${label}</h3>
        <div class="side-names">${ids.map(id => `<span class="side-player">${avatarHTML(ctx.player(id), 'sm')} ${esc(ctx.name(id))}</span>`).join('') || '<span class="tiny muted">Nobody</span>'}</div>
      </div>`;
    const line = !total ? 'Nobody answered this one 🤐'
      : !have.length ? 'A room full of angels 😇'
      : !never.length ? 'Everyone has! No secrets here 😂'
      : have.length === 1 ? `Only ${ctx.name(have[0])} has… tell us everything! 👀`
      : `${ctx.kit.pct(have.length, total)}% of the room has done it.`;
    return `
      <div class="nh-card small"><p class="nh-lead">Never have I ever…</p><h2 class="big-question">${esc(r.text || ctx.data.text)}</h2></div>
      ${total ? `<p class="nh-count pop">${have.length} of ${total} ${have.length === 1 ? 'has' : 'have'}!</p>` : ''}
      <div class="tot-split">${side('I have', have, 'choice-b', '🙋')}${side('Never', never, 'choice-a', '😇')}</div>
      <p class="commentary">${esc(line)}</p>`;
  }
};
