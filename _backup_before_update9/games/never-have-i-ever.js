// Never Have I Ever: a statement appears and everyone secretly taps "I have" or "Never".
// All answers are revealed together. Optional bonus: guess how many of the group have done it.
// Statements come from the "neverHaveIEver" sheet tab; the built-in deck below is used until it is set up.
import { esc, pick, splitList } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';
import * as data from '../js/data.js';

const BUILTIN = [
  {"id":"NHI001","prompt":"eaten food that fell on the floor","category":"Food","intensity":"Mild","active":"TRUE"},
  {"id":"NHI002","prompt":"eaten a whole pizza by myself","category":"Food","intensity":"Mild","active":"TRUE"},
  {"id":"NHI003","prompt":"put ketchup on something that really didn't need it","category":"Food","intensity":"Mild","active":"TRUE"},
  {"id":"NHI004","prompt":"eaten from a friend's plate without asking","category":"Food","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI005","prompt":"drunk milk straight from the carton","category":"Food","intensity":"Mild","active":"TRUE"},
  {"id":"NHI006","prompt":"pretended to love a dish someone cooked for me","category":"Food","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI007","prompt":"missed a flight, train or bus","category":"Travel","intensity":"Mild","active":"TRUE"},
  {"id":"NHI008","prompt":"got lost in a place I know well","category":"Travel","intensity":"Mild","active":"TRUE"},
  {"id":"NHI009","prompt":"fallen asleep on a stranger's shoulder","category":"Travel","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI010","prompt":"been to more than five countries","category":"Travel","intensity":"Mild","active":"TRUE"},
  {"id":"NHI011","prompt":"packed for a trip on the morning I left","category":"Travel","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI012","prompt":"sent a message to the wrong person","category":"Tech","intensity":"Mild","active":"TRUE"},
  {"id":"NHI013","prompt":"liked a very old photo by accident while scrolling someone's profile","category":"Tech","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI014","prompt":"pretended my phone was dying to end a call","category":"Tech","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI015","prompt":"stayed up all night watching a series","category":"Tech","intensity":"Mild","active":"TRUE"},
  {"id":"NHI016","prompt":"googled myself","category":"Tech","intensity":"Mild","active":"TRUE"},
  {"id":"NHI017","prompt":"read someone's messages over their shoulder","category":"Tech","intensity":"Wild","active":"TRUE"},
  {"id":"NHI018","prompt":"fallen asleep in class or in a meeting","category":"School & Work","intensity":"Mild","active":"TRUE"},
  {"id":"NHI019","prompt":"copied someone's homework","category":"School & Work","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI020","prompt":"called a teacher \"mum\" or \"dad\" by accident","category":"School & Work","intensity":"Mild","active":"TRUE"},
  {"id":"NHI021","prompt":"replied all to an email I shouldn't have","category":"School & Work","intensity":"Mild","active":"TRUE"},
  {"id":"NHI022","prompt":"called in sick when I wasn't sick","category":"School & Work","intensity":"Wild","active":"TRUE"},
  {"id":"NHI023","prompt":"looked busy while doing absolutely nothing","category":"School & Work","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI024","prompt":"waved back at someone who wasn't waving at me","category":"Social","intensity":"Mild","active":"TRUE"},
  {"id":"NHI025","prompt":"forgotten someone's name right after they told me","category":"Social","intensity":"Mild","active":"TRUE"},
  {"id":"NHI026","prompt":"pretended not to see someone to avoid talking to them","category":"Social","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI027","prompt":"laughed so hard a drink came out of my nose","category":"Social","intensity":"Mild","active":"TRUE"},
  {"id":"NHI028","prompt":"ghosted someone","category":"Social","intensity":"Wild","active":"TRUE"},
  {"id":"NHI029","prompt":"lied about my age","category":"Social","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI030","prompt":"checked an ex's social media late at night","category":"Social","intensity":"Wild","active":"TRUE"},
  {"id":"NHI031","prompt":"had a crush on a friend's partner","category":"Social","intensity":"Wild","active":"TRUE"},
  {"id":"NHI032","prompt":"tripped over nothing in public","category":"Embarrassing","intensity":"Mild","active":"TRUE"},
  {"id":"NHI033","prompt":"sung loudly in the car and been seen","category":"Embarrassing","intensity":"Mild","active":"TRUE"},
  {"id":"NHI034","prompt":"walked into a glass door","category":"Embarrassing","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI035","prompt":"worn the same clothes two days in a row","category":"Embarrassing","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI036","prompt":"cried at a cartoon or an advert","category":"Embarrassing","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI037","prompt":"been caught talking to myself","category":"Embarrassing","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI038","prompt":"said \"you too\" when a waiter told me to enjoy my meal","category":"Embarrassing","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI039","prompt":"broken a bone","category":"Everyday","intensity":"Mild","active":"TRUE"},
  {"id":"NHI040","prompt":"cut my own hair","category":"Everyday","intensity":"Mild","active":"TRUE"},
  {"id":"NHI041","prompt":"forgotten a close friend's birthday","category":"Everyday","intensity":"Mild","active":"TRUE"},
  {"id":"NHI042","prompt":"blamed a smell on someone else","category":"Everyday","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI043","prompt":"re-gifted a present","category":"Everyday","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI044","prompt":"snooped through someone's drawers","category":"Everyday","intensity":"Wild","active":"TRUE"},
  {"id":"NHI045","prompt":"made up an excuse to get out of plans","category":"Everyday","intensity":"Wild","active":"TRUE"},
  {"id":"NHI046","prompt":"binge-watched a whole season in one day","category":"Everyday","intensity":"Mild","active":"TRUE"},
  {"id":"NHI047","prompt":"talked my way out of a fine","category":"Everyday","intensity":"Spicy","active":"TRUE"},
  {"id":"NHI048","prompt":"won a prize in a competition","category":"Everyday","intensity":"Mild","active":"TRUE"},
  {"id":"NHI049","prompt":"kept a library book for more than a year","category":"Everyday","intensity":"Mild","active":"TRUE"}
];
data.registerFallback?.('neverHaveIEver', BUILTIN);

const drafts = new Map();   // this tab's pick while choosing a guess, per round
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const statement = s => String(s || '').trim()
  .replace(/^never\s+have\s+i\s+ever[\s,:.…-]*/i, '')
  .replace(/[.!?…]+$/, '')
  .trim();
// Votes: "h" / "n", or "h:3" / "n:0" when guessing is on.
const parse = v => {
  const m = /^([hn])(?::(\d+))?$/.exec(String(v || ''));
  return m ? { c: m[1], g: m[2] === undefined ? null : Number(m[2]) } : null;
};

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
    'With guessing on, also guess how many players (you included) have done it: exactly right +2, one off +1.',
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
    { key: 'predict', label: 'Also guess how many have done it (+2 exact, +1 one off)', type: 'toggle', default: true },
    { key: 'timer', label: 'Time per statement', type: 'select', default: 0, choices: [[0, 'No timer'], [15, '15 seconds'], [20, '20 seconds'], [30, '30 seconds']] },
    { key: 'custom', label: 'Your own statements', type: 'textarea', default: '', placeholder: 'One per line, e.g. eaten pizza for breakfast', help: 'Mixed into the deck. Keep it kind.' }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const used = Array.isArray(ctx.hostData?.custom) ? ctx.hostData.custom : [];
    const customs = splitList(ctx.options.custom).map(t => t.slice(0, 160)).filter(t => !used.includes(t));
    const row = ctx.draw('neverHaveIEver', { maxIntensity: Number(ctx.options.intensity) || 1 });
    let text, cat = '', custom = false;
    if (customs.length && (!row || ctx.round % 2 === 1)) { text = pick(customs); custom = true; }
    else if (row) { text = row.prompt; cat = row.category || ''; }
    else return null;
    return { data: { text: statement(text), cat, custom }, hostOnly: { custom: custom ? [...used, text] : used } };
  },

  ready(ctx) {
    const want = ctx.options.predict ? /^[hn]:\d+$/ : /^[hn]/;
    return ctx.players.length > 0 && ctx.players.every(p => want.test(String(ctx.votes[p.id] || '')));
  },

  renderPlay(ctx) {
    const d = ctx.data, predict = !!ctx.options.predict, n = ctx.players.length;
    const v = parse(ctx.myVote);
    const choice = drafts.get(roundKey(ctx)) || v?.c || null;
    const btn = (c, label, emoji, cls) =>
      `<button type="button" class="choice-card ${cls} ${choice === c ? 'selected' : ''}" data-nh="${c}"><span class="choice-emoji">${emoji}</span><span>${label}</span></button>`;
    return `
      <div class="nh-card">
        <p class="nh-lead">Never have I ever…</p>
        <h2 class="big-question">${esc(d.text)}</h2>
        <div class="tags center">${d.cat ? `<span class="category-tag">${esc(d.cat)}</span>` : ''}${d.custom ? '<span class="category-tag">✍️ From the host</span>' : ''}</div>
      </div>
      <div class="choice-grid">${btn('h', 'I have', '🙋', 'choice-b')}${btn('n', 'Never', '😇', 'choice-a')}</div>
      ${predict ? `<div class="nh-predict" data-nh-predict ${choice ? '' : 'hidden'}>
        <p class="center"><strong>How many of the ${n} players have done it?</strong> <span class="tiny muted">(count yourself too)</span></p>
        <div class="nh-guess">${Array.from({ length: n + 1 }, (_, k) => `<button type="button" class="${v?.g === k ? 'selected' : ''}" data-nh-guess="${k}">${k}</button>`).join('')}</div>
      </div>` : ''}
      <p class="tiny muted center">${ctx.myVote ? 'Locked in. You can change it until everyone is done.' : predict ? 'Pick your answer, then make your guess.' : 'Be honest… 👀'}</p>`;
  },

  bindPlay(ctx, el) {
    const key = roundKey(ctx), predict = !!ctx.options.predict;
    el.querySelectorAll('[data-nh]').forEach(b => b.addEventListener('click', () => {
      const c = b.dataset.nh;
      if (!predict) { ctx.vote(c); return; }
      drafts.set(key, c);
      const g = parse(ctx.myVote)?.g;
      if (g != null) { ctx.vote(`${c}:${g}`); return; }
      el.querySelectorAll('[data-nh]').forEach(x => x.classList.toggle('selected', x === b));
      const box = el.querySelector('[data-nh-predict]');
      if (box) box.hidden = false;
    }));
    el.querySelectorAll('[data-nh-guess]').forEach(b => b.addEventListener('click', () => {
      const c = drafts.get(key) || parse(ctx.myVote)?.c;
      if (c) ctx.vote(`${c}:${b.dataset.nhGuess}`);
    }));
  },

  reveal(ctx) {
    const have = [], never = [], guesses = {};
    for (const [id, raw] of Object.entries(ctx.votes || {})) {
      const v = parse(raw);
      if (!v || !ctx.player(id)) continue;
      (v.c === 'h' ? have : never).push(id);
      if (v.g != null) guesses[id] = v.g;
    }
    const scores = {};
    if (ctx.options.scoring === 'bold') have.forEach(id => { scores[id] = 1; });
    if (ctx.options.scoring === 'saint') never.forEach(id => { scores[id] = 1; });
    const exact = [], close = [];
    if (ctx.options.predict) {
      for (const [id, g] of Object.entries(guesses)) {
        if (g === have.length) { exact.push(id); scores[id] = (scores[id] || 0) + 2; }
        else if (Math.abs(g - have.length) === 1) { close.push(id); scores[id] = (scores[id] || 0) + 1; }
      }
    }
    const t = ctx.data.text || '';
    return {
      result: { text: t, have, never, guesses, exact, close },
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
    const anyGuess = Object.keys(r.guesses || {}).length > 0;
    const guessLine = !anyGuess ? '' : `<p class="nh-results">🎯 ${(r.exact || []).length ? `Spot on: ${esc(ctx.kit.names(ctx, r.exact))} (+2)` : 'Nobody guessed exactly'}${(r.close || []).length ? ` · So close: ${esc(ctx.kit.names(ctx, r.close))} (+1)` : ''}</p>`;
    return `
      <div class="nh-card small"><p class="nh-lead">Never have I ever…</p><h2 class="big-question">${esc(r.text || ctx.data.text)}</h2></div>
      ${total ? `<p class="nh-count pop">${have.length} of ${total} ${have.length === 1 ? 'has' : 'have'}!</p>` : ''}
      <div class="tot-split">${side('I have', have, 'choice-b', '🙋')}${side('Never', never, 'choice-a', '😇')}</div>
      <p class="commentary">${esc(line)}</p>
      ${guessLine}`;
  }
};
