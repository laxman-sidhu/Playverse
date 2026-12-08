// Raja Rani Chor Police: every round everyone secretly gets a role card.
// The Police is revealed to everyone and has to find the Chor.
// Caught: the Police keeps their points and the Chor gets 0. Wrong arrest: the Chor takes the Police's points and the Police gets 0.
// Everyone else scores their role's points. With more than 4 players the host's extra roles (e.g. Sipahi 500) are dealt too.
import { esc, shuffle } from '../js/utils.js';
import { avatarHTML } from '../js/ui.js';
import { db } from '../js/database.js';

const BASE = [
  { name: 'Raja', pts: 1000 },
  { name: 'Rani', pts: 700 },
  { name: 'Police', pts: 400 },
  { name: 'Chor', pts: 0 }
];
const FILLER = { name: 'Praja', pts: 100 };
const DEFAULT_EXTRA = 'Mantri 800\nSipahi 500\nGhoda 300\nHathi 200';
const EMOJI = {
  raja: '👑', rani: '👸', police: '👮', chor: '🦹', mantri: '🧑‍💼', wazir: '🧑‍💼', sipahi: '💂', sainik: '💂',
  senapati: '⚔️', hathi: '🐘', haathi: '🐘', ghoda: '🐎', praja: '🧑‍🌾', kotwal: '🛡️', dhobi: '🧺', raj: '👑'
};
const emojiOf = name => EMOJI[String(name || '').toLowerCase()] || '🎭';
const revealed = new Set();   // rounds where this tab flipped the role card
const picks = new Map();      // the Police's choice before confirming
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;

// "Sipahi 500", "Hathi: 200", "Ghoda - 300 pts" → { name, pts }. One per line (or separated by commas).
export function parseExtraRoles(text) {
  return String(text || '').split(/\r?\n|,/).map(l => l.trim()).filter(Boolean).map(l => {
    const m = /^(.*?)[\s:=\-–]*(\d+)\s*(?:pts?|points?)?$/i.exec(l);
    const name = (m ? m[1] : l).trim().slice(0, 20);
    const pts = m ? Math.min(5000, Math.max(0, Math.round(Number(m[2])))) : 100;
    return name ? { name, pts } : null;
  }).filter(r => r && !BASE.some(b => b.name.toLowerCase() === r.name.toLowerCase()));
}

const policePts = d => (d.roster || []).find(r => r.name === 'Police')?.pts ?? 400;

function secretCard(ctx) {
  const s = ctx.secret;
  if (!s) return ctx.kit.waiting('Dealing role cards…');
  const shown = revealed.has(roundKey(ctx));
  return `
    <div class="impostor-top">
      <button type="button" class="secret-card ${shown ? 'revealed' : ''}" data-secret aria-pressed="${shown}">
        <span class="secret-front">🤫 Tap to see your role</span>
        <span class="secret-back"><small>You are the</small><strong>${emojiOf(s.role)} ${esc(s.role)}</strong><small>${Number(s.pts) || 0} points</small></span>
      </button>
      <p class="tiny muted center">Keep your role to yourself! Tap the card again to hide it.</p>
    </div>`;
}

export default {
  id: 'raja-rani',
  title: 'Raja Rani Chor Police',
  emoji: '👑',
  short: 'Secret roles every round. The Police must catch the Chor... or lose their points to them!',
  description: 'The classic chit game. Everyone secretly gets a role: Raja, Rani, Police or Chor (and more for bigger groups). The Police steps forward and has to find the Chor.',
  category: 'Deduction',
  players: '4+',
  minPlayers: 4,
  duration: '10–25 min',
  accent: '#ca8a04',
  featured: true,
  rules: [
    'Every round, everyone secretly gets a role: Raja 1000, Rani 700, Police 400 and Chor 0.',
    'With more than 4 players, the host\'s extra roles are dealt too (like Mantri 800, Sipahi 500). Anyone left over becomes Praja (100).',
    'The Police is revealed to everyone and must arrest the Chor.',
    'Caught: the Police keeps 400 and the Chor gets 0. Wrong arrest: the Chor gets the Police\'s 400 and the Police gets 0.',
    'Everyone else scores their own role\'s points. Highest total after all rounds wins.'
  ],
  content: [],
  defaultRounds: 8,
  progressLabel: 'arrested',
  options: [
    { key: 'timer', label: 'Time for the Police', type: 'select', default: 60, choices: [[0, 'No timer'], [30, '30 seconds'], [60, '60 seconds'], [90, '90 seconds']] },
    { key: 'extraRoles', label: 'Extra roles for 5+ players', type: 'textarea', default: DEFAULT_EXTRA, placeholder: 'One per line: name and points, e.g. Sipahi 500', help: 'Dealt in this order when more than 4 play. Anyone left over becomes Praja (100).' }
  ],
  timer: ctx => Number(ctx.options.timer) || 0,

  makeRound(ctx) {
    const ids = shuffle(ctx.players.map(p => p.id));
    if (ids.length < 4) return null;
    const roles = [...BASE, ...parseExtraRoles(ctx.options.extraRoles).slice(0, ids.length - 4)];
    while (roles.length < ids.length) roles.push({ ...FILLER });
    const deal = shuffle(roles.map(r => ({ name: r.name, pts: r.pts })));
    const secret = {}, assigned = {};
    ids.forEach((id, i) => { secret[id] = { role: deal[i].name, pts: deal[i].pts }; assigned[id] = deal[i]; });
    return {
      data: {
        police: ids.find(id => assigned[id].name === 'Police'),
        roster: [...roles].sort((a, b) => b.pts - a.pts).map(r => ({ name: r.name, pts: r.pts }))
      },
      secret,
      hostOnly: { roles: assigned }
    };
  },

  eligible: ctx => (ctx.data.police ? [ctx.data.police] : []),
  ready(ctx) {
    const p = ctx.data.police;
    return !p || !ctx.players.some(x => x.id === p) || ctx.votes[p] != null;
  },

  renderPlay(ctx) {
    const d = ctx.data, police = d.police;
    const banner = `<div class="rr-police pop">${avatarHTML(ctx.player(police), 'lg')}<div><p class="tiny muted">The Police is</p><h2>👮 ${esc(ctx.name(police))}</h2></div></div>`;
    const roster = `<div class="rr-roster">${(d.roster || []).map(r => `<span>${emojiOf(r.name)} ${esc(r.name)} · ${r.pts}</span>`).join('')}</div>`;
    let action;
    if (ctx.uid === police) {
      const pick = picks.get(roundKey(ctx)) || null;
      action = `<div class="rr-arrest">
        <h3 class="center">Who is the Chor? 🕵️</h3>
        <div class="vote-grid">${ctx.players.filter(p => p.id !== ctx.uid).map(p =>
          `<button type="button" class="vote-card ${pick === p.id ? 'selected' : ''}" data-rr-pick="${esc(p.id)}">${avatarHTML(p, 'lg')}<span>${esc(p.nickname)}</span></button>`).join('')}</div>
        <button type="button" class="btn btn-primary btn-lg" data-rr-arrest ${pick ? '' : 'disabled'}>🚓 ${pick ? `Arrest ${esc(ctx.name(pick))}` : 'Pick a suspect'}</button>
        <p class="tiny muted center">Catch the Chor to keep your ${policePts(d)} points. Get it wrong and the Chor takes them!</p>
      </div>`;
    } else {
      action = `<p class="center muted">${esc(ctx.name(police))} is looking for the Chor… ${ctx.secret?.role === 'Chor' ? 'Stay cool! 😬' : 'Act natural 😇'}</p>`;
    }
    return `${banner}${secretCard(ctx)}${action}<p class="tiny muted center">Roles this round</p>${roster}`;
  },

  bindPlay(ctx, el) {
    const key = roundKey(ctx);
    el.querySelector('[data-secret]')?.addEventListener('click', e => {
      const b = e.currentTarget;
      const on = !b.classList.contains('revealed');
      b.classList.toggle('revealed', on);
      b.setAttribute('aria-pressed', String(on));
      if (on) revealed.add(key); else revealed.delete(key);
    });
    const arrest = el.querySelector('[data-rr-arrest]');
    el.querySelectorAll('[data-rr-pick]').forEach(b => b.addEventListener('click', () => {
      picks.set(key, b.dataset.rrPick);
      el.querySelectorAll('[data-rr-pick]').forEach(x => x.classList.toggle('selected', x === b));
      if (arrest) { arrest.disabled = false; arrest.textContent = `🚓 Arrest ${ctx.name(b.dataset.rrPick)}`; }
    }));
    arrest?.addEventListener('click', () => {
      const pick = picks.get(key);
      if (!pick) return;
      arrest.disabled = true;
      ctx.vote(pick);
    });
  },

  async reveal(ctx) {
    const h = ctx.hostData || (await db.get(ctx.session.path('hostOnly'))) || {};
    const roles = h.roles || {};
    const police = ctx.data.police;
    const chor = Object.keys(roles).find(id => roles[id]?.name === 'Chor') || null;
    const guess = police ? ctx.votes[police] || null : null;
    const caught = !!guess && guess === chor;
    const pp = roles[police]?.pts ?? policePts(ctx.data);
    const scores = {}, rows = [];
    for (const [id, r] of Object.entries(roles)) {
      let pts = Number(r.pts) || 0;
      if (r.name === 'Police') pts = caught ? pp : 0;
      else if (r.name === 'Chor') pts = caught ? 0 : pp;
      if (pts) scores[id] = pts;
      rows.push({ id, role: r.name, pts });
    }
    rows.sort((a, b) => b.pts - a.pts);
    return {
      result: { rows, police, chor, guess, caught, policePts: pp },
      scores,
      votesCast: guess ? 1 : 0,
      history: { emoji: '👑', text: caught ? `${ctx.name(police)} caught ${ctx.name(chor)}` : `${ctx.name(chor)} got away${guess ? ` (${ctx.name(police)} arrested ${ctx.name(guess)})` : ''}` }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {}, rows = r.rows || [];
    const roleOf = id => rows.find(x => x.id === id)?.role || '?';
    const head = r.caught
      ? `<div class="winner-spot pop">${avatarHTML(ctx.player(r.police), 'xl')}<h2>🚓 Caught!</h2><p class="muted">${esc(ctx.name(r.police))} found the Chor: ${esc(ctx.name(r.chor))}</p></div>`
      : `<div class="winner-spot pop">${avatarHTML(ctx.player(r.chor), 'xl')}<h2>🏃 The Chor got away!</h2><p class="muted">${esc(ctx.name(r.chor))} was the Chor${r.guess ? `. ${esc(ctx.name(r.police))} arrested ${esc(ctx.name(r.guess))} (${esc(roleOf(r.guess))}).` : '.'}</p></div>`;
    const list = `<ul class="rr-results">${rows.map(x => `
      <li class="${x.role === 'Chor' ? 'chor' : x.role === 'Police' ? 'police' : ''}">
        ${avatarHTML(ctx.player(x.id), 'sm')}
        <span class="rr-name">${esc(ctx.name(x.id))}</span>
        <span class="rr-role">${emojiOf(x.role)} ${esc(x.role)}</span>
        <span class="rr-pts ${x.pts ? '' : 'zero'}">+${x.pts}</span>
      </li>`).join('')}</ul>`;
    return `${head}
      <p class="commentary">${r.caught ? `The Police keeps ${r.policePts} and the Chor gets 0.` : `The Chor takes the Police's ${r.policePts} points!`}</p>
      ${list}`;
  }
};
