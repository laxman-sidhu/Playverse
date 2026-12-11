// Battleship: two players hide their ships, then take turns firing at each other's grid.
// A hit earns another shot; a miss passes the turn. A sunk ship is revealed in its full shape on the grid.
// With more than two players the host chooses:
//   • "all": everyone plays at once, one battle per pair. Pairings change every round so everyone meets everyone;
//     with an odd number of players, one player sits out each round and can watch any battle.
//   • "one": one battle at a time (1 v 2, 2 v 3 …) while everyone else watches.
// Each fleet is handed in as a private guess (only the host's browser and its owner can read it), then kept in
// hostOnly and copied back to the owner's secret/<player>. Shots travel as votes ("f<shot>:<cell>");
// the host's browser checks them (hostTick). Points: each winner gets +3.
import { esc, randInt } from '../js/utils.js';
import { avatarHTML, confetti, toast } from '../js/ui.js';
import { db } from '../js/database.js';

const FLEETS = { 8: [4, 3, 3, 2, 2], 10: [5, 4, 3, 3, 2] };
const NAMES = { 8: ['Battleship', 'Cruiser', 'Submarine', 'Destroyer', 'Patrol boat'], 10: ['Carrier', 'Battleship', 'Cruiser', 'Submarine', 'Destroyer'] };
const LETTERS = 'ABCDEFGHIJ';
const SEA = '#0369a1';
const started = new Set(), applied = new Set(), pending = new Map(), cheered = new Set(), drafts = new Map(), wasMine = new Map();
let timers = [];
let watching = null;
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const listOf = v => (Array.isArray(v) ? v.filter(x => x != null) : Object.keys(v || {}).sort((a, b) => a - b).map(k => v[k]).filter(x => x != null));
const matchesOf = d => (Array.isArray(d.matches) ? d.matches : Object.keys(d.matches || {}).sort((a, b) => a - b).map(k => d.matches[k]));
const sizeOf = d => (Number(d.n) === 10 ? 10 : 8);
const shotsOf = (m, n) => { const s = m.shots || []; return [String(s[0] || '.'.repeat(n * n)), String(s[1] || '.'.repeat(n * n))]; };
const coord = (i, n) => `${LETTERS[i % n]}${Math.floor(i / n) + 1}`;
const parseShot = v => { const m = /^f(\d+):(\d+)$/.exec(String(v || '')); return m ? { n: Number(m[1]), x: Number(m[2]) } : null; };
const setAt = (s, i, ch) => s.slice(0, i) + ch + s.slice(i + 1);

function pairUp(ids, round, mode) {
  const n = ids.length;
  if (n < 2) return [];
  if (n === 2) return [round % 2 ? [ids[0], ids[1]] : [ids[1], ids[0]]];
  if (mode === 'one') return [[ids[(round - 1) % n], ids[round % n]]];
  const list = [...ids];
  if (list.length % 2) list.push(null);
  const m = list.length, k = (round - 1) % (m - 1);
  const rest = list.slice(1), arr = [list[0], ...rest.slice(k), ...rest.slice(0, k)];
  const pairs = [];
  for (let i = 0; i < m / 2; i++) {
    const a = arr[i], b = arr[m - 1 - i];
    if (a && b) pairs.push(round % 2 ? [a, b] : [b, a]);
  }
  return pairs;
}

function cellsOf(ship, len, n) {
  if (!ship) return null;
  const out = [];
  for (let k = 0; k < len; k++) {
    const r = ship.r + (ship.d === 'v' ? k : 0), c = ship.c + (ship.d === 'h' ? k : 0);
    if (r < 0 || c < 0 || r >= n || c >= n) return null;
    out.push(r * n + c);
  }
  return out;
}
function fits(ships, idx, cand, sizes, n) {
  const cells = cellsOf(cand, sizes[idx], n);
  if (!cells) return false;
  const taken = new Set();
  ships.forEach((s, j) => { if (j !== idx && s) (cellsOf(s, sizes[j], n) || []).forEach(x => taken.add(x)); });
  return cells.every(x => !taken.has(x));
}
const encode = ships => ships.map(s => `${s.r.toString(36)}${s.c.toString(36)}${s.d}`).join(',');
function decode(str, n, sizes) {
  const parts = String(str || '').split(',');
  if (parts.length !== sizes.length) return null;
  const ships = [];
  for (const p of parts) {
    const m = /^([0-9a-z])([0-9a-z])([hv])$/.exec(p);
    if (!m) return null;
    ships.push({ r: parseInt(m[1], 36), c: parseInt(m[2], 36), d: m[3] });
  }
  for (let i = 0; i < ships.length; i++) if (!fits(ships, i, ships[i], sizes, n)) return null;
  return ships;
}
function randomFleet(sizes, n) {
  for (let tries = 0; tries < 200; tries++) {
    const ships = sizes.map(() => null);
    let ok = true;
    for (let i = 0; i < sizes.length && ok; i++) {
      let placed = false;
      for (let k = 0; k < 300 && !placed; k++) {
        const cand = { r: randInt(n), c: randInt(n), d: randInt(2) ? 'h' : 'v' };
        if (fits(ships, i, cand, sizes, n)) { ships[i] = cand; placed = true; }
      }
      ok = placed;
    }
    if (ok) return ships;
  }
  return null;
}

// Cell → "h bow" / "h mid" / "v stern"… so each ship is drawn with a rounded bow and stern.
function shapeMap(list, n) {
  const map = new Map();
  list.forEach(s => {
    const cells = cellsOf(s, s.l, n) || [];
    cells.forEach((x, k) => map.set(x, `${s.d} ${k === 0 ? 'bow' : k === cells.length - 1 ? 'stern' : 'mid'}`));
  });
  return map;
}
const withLen = (ships, sizes) => (ships || []).map((s, j) => (s ? { ...s, l: sizes[j] } : null)).filter(Boolean);

function gridHTML(n, cellFn, attr = 'data-bs-cell') {
  let h = `<div class="bs-grid" style="--n:${n}"><span></span>${[...LETTERS.slice(0, n)].map(c => `<b>${c}</b>`).join('')}`;
  for (let r = 0; r < n; r++) {
    h += `<b>${r + 1}</b>`;
    for (let c = 0; c < n; c++) {
      const i = r * n + c, x = cellFn(i);
      h += x.click
        ? `<button type="button" class="bs-cell ${x.cls || ''}" ${attr}="${i}" aria-label="${coord(i, n)}">${x.txt || ''}</button>`
        : `<span class="bs-cell ${x.cls || ''}">${x.txt || ''}</span>`;
    }
  }
  return h + '</div>';
}
function ownGrid(n, ships, sizes, shots) {
  const shape = shapeMap(withLen(ships, sizes), n);
  return gridHTML(n, i => {
    const ch = shots[i], sh = shape.get(i);
    if (sh) return { cls: `ship ${sh} ${ch === 'x' ? 'hit' : ch === 's' ? 'sunk' : ''}`, txt: ch === 'x' || ch === 's' ? '✕' : '' };
    return { cls: ch === 'o' ? 'miss' : '' };
  });
}
function enemyGrid(n, shots, wrecks, clickable) {
  const shape = shapeMap(listOf(wrecks).map(w => ({ r: w.r, c: w.c, d: w.d, l: w.l })), n);
  return gridHTML(n, i => {
    const ch = shots[i];
    if (ch === 'o') return { cls: 'miss' };
    if (ch === 'x') return { cls: 'hit', txt: '✕' };
    if (ch === 's') { const sh = shape.get(i); return { cls: sh ? `ship sunk ${sh}` : 'sunk', txt: '✕' }; }
    return { cls: 'free', click: clickable };
  });
}
const myFleet = ctx => ctx.secret?.fleet || (typeof ctx.myGuess?.v === 'string' ? ctx.myGuess.v : '');

function turnBanner(ctx, id, verb, color) {
  const mine = id === ctx.uid;
  return `<div class="turn-live ${mine ? 'me' : ''}" style="--tc:${color}">
    <span class="tl-av">${avatarHTML(ctx.player(id), 'sm')}</span>
    <strong>${mine ? 'Your turn! Fire!' : `${esc(ctx.name(id))} is ${verb}`}</strong>
    ${mine ? '<span class="tl-go">🎯</span>' : '<span class="tl-dots"><i></i><i></i><i></i></span>'}
  </div>`;
}

function chipsHTML(ctx, m, n, active) {
  const p = listOf(m.p), total = FLEETS[n].length;
  return `<div class="c4-players">${p.map((id, i) => `
    <span class="c4-chip ${i === active ? 'on' : ''}">${avatarHTML(ctx.player(id), 'sm')}<span>${esc(id === ctx.uid ? 'You' : ctx.name(id))}</span>
      <b>🚢 ${total - (Number(m.sunk?.[i]) || 0)}</b></span>`).join('<span class="bs-vs">VS</span>')}</div>`;
}

function lastHTML(ctx, m, n) {
  const L = m.last;
  if (!L) return '';
  const p = listOf(m.p), who = esc(ctx.name(p[L.by])), at = coord(L.cell, n);
  const again = m.done ? '' : ' Shoots again!';
  const text = L.res === 'miss' ? `🌊 ${who} fired at ${at}: miss.`
    : L.res === 'hit' ? `💥 ${who} hit at ${at}!${again}`
    : `🔥 ${who} sank the ${esc(NAMES[n][L.ship] || 'ship')}!${again}`;
  return `<p class="bs-last pop ${L.res}">${text}</p>`;
}

function placeHTML(n, dr) {
  const sizes = FLEETS[n], names = NAMES[n];
  const occ = new Map();
  dr.ships.forEach((s, j) => (cellsOf(s, sizes[j], n) || []).forEach(x => occ.set(x, j)));
  const shape = shapeMap(withLen(dr.ships, sizes), n);
  const all = dr.ships.every(Boolean);
  return `
    <p class="center muted">Place your ships: pick a ship, then tap the square where it starts. Tap a placed ship to move it.</p>
    <div class="bs-ships">${sizes.map((len, i) => `<button type="button" class="bs-ship ${i === dr.sel ? 'on' : ''} ${dr.ships[i] ? 'done' : ''}" data-bs-ship="${i}">${esc(names[i])} · ${len}${dr.ships[i] ? ' ✓' : ''}</button>`).join('')}</div>
    <div class="bs-tools">
      <button type="button" class="btn btn-ghost btn-sm" data-bs-rotate>↻ ${dr.dir === 'h' ? 'Across →' : 'Down ↓'}</button>
      <button type="button" class="btn btn-ghost btn-sm" data-bs-shuffle>🎲 Shuffle</button>
      <button type="button" class="btn btn-ghost btn-sm" data-bs-clear>Clear</button>
    </div>
    ${gridHTML(n, i => { const s = occ.get(i); return { cls: s == null ? 'free' : `ship ${shape.get(i) || ''} ${s === dr.sel ? 'sel' : ''}`, click: true }; }, 'data-bs-place')}
    <button type="button" class="btn btn-primary btn-lg btn-block" data-bs-ready ${all ? '' : 'disabled'}>✅ Ready for battle</button>`;
}

function mountPlace(ctx, box, n) {
  const sizes = FLEETS[n], k = roundKey(ctx);
  let dr = drafts.get(k);
  if (!dr) { dr = { ships: sizes.map(() => null), sel: 0, dir: 'h' }; drafts.set(k, dr); }
  box.innerHTML = placeHTML(n, dr);
  const again = () => mountPlace(ctx, box, n);
  const occ = new Map();
  dr.ships.forEach((s, j) => (cellsOf(s, sizes[j], n) || []).forEach(x => occ.set(x, j)));
  const nextFree = () => { const i = dr.ships.findIndex(s => !s); if (i >= 0) dr.sel = i; };

  box.querySelectorAll('[data-bs-ship]').forEach(b => b.addEventListener('click', () => {
    dr.sel = Number(b.dataset.bsShip);
    if (dr.ships[dr.sel]) dr.dir = dr.ships[dr.sel].d;
    again();
  }));
  box.querySelector('[data-bs-rotate]').addEventListener('click', () => {
    dr.dir = dr.dir === 'h' ? 'v' : 'h';
    const s = dr.ships[dr.sel];
    if (s) {
      const cand = { ...s, d: dr.dir };
      if (fits(dr.ships, dr.sel, cand, sizes, n)) dr.ships[dr.sel] = cand;
      else toast("That ship can't turn there.", 'warn', 1800);
    }
    again();
  });
  box.querySelector('[data-bs-shuffle]').addEventListener('click', () => {
    const f = randomFleet(sizes, n);
    if (f) { dr.ships = f; dr.sel = 0; dr.dir = f[0].d; }
    again();
  });
  box.querySelector('[data-bs-clear]').addEventListener('click', () => { dr.ships = sizes.map(() => null); dr.sel = 0; again(); });
  box.querySelectorAll('[data-bs-place]').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.bsPlace), s = occ.get(i);
    if (s != null && s !== dr.sel) { dr.sel = s; dr.dir = dr.ships[s].d; again(); return; }
    const cand = { r: Math.floor(i / n), c: i % n, d: dr.dir };
    if (!fits(dr.ships, dr.sel, cand, sizes, n)) { toast("Doesn't fit there. Try another square or rotate.", 'warn', 1800); return; }
    dr.ships[dr.sel] = cand;
    nextFree();
    again();
  }));
  box.querySelector('[data-bs-ready]').addEventListener('click', e => {
    if (!dr.ships.every(Boolean)) return;
    e.currentTarget.disabled = true;
    ctx.guess(encode(dr.ships));
  });
}

function shortStatus(ctx, m) {
  const p = listOf(m.p);
  if (m.done) return m.winner >= 0 ? `${ctx.name(p[m.winner])} won` : 'stopped';
  if (m.stage !== 'fire') return 'placing ships';
  return `${ctx.name(p[m.turn || 0])} to fire`;
}

function matchHTML(ctx, d, m, i, live) {
  const n = sizeOf(d), sizes = FLEETS[n], p = listOf(m.p), me = p.indexOf(ctx.uid), shots = shotsOf(m, n);
  const wrecks = k => m.wrecks?.[k];

  if (!live) {
    const fleets = listOf(ctx.result?.fleets?.[i]);
    const w = typeof m.winner === 'number' ? m.winner : -1;
    const head = w >= 0 ? `<p class="commentary">🏆 ${esc(ctx.name(p[w]))} wins${m.forfeit ? ' (the other player left)' : ''}! +3</p>` : '<p class="commentary">This battle was stopped early.</p>';
    return `${chipsHTML(ctx, m, n, -1)}${head}
      <div class="bs-boards">${p.map((id, k) => `<div class="bs-board"><h4>${esc(ctx.name(id))}'s fleet</h4>${ownGrid(n, decode(fleets[k], n, sizes), sizes, shots[k])}</div>`).join('')}</div>`;
  }

  if (m.stage !== 'fire') {
    const placed = listOf(m.placed);
    const status = `<p class="tiny muted center">${p.map((id, k) => `${esc(ctx.name(id))}: ${placed[k] ? '✅ ready' : '⏳ placing'}`).join(' · ')}</p>`;
    const clock = d.placeEndsAt ? `<p class="tiny muted center">Fleets still unplaced are placed at random in <span data-bs-until="${d.placeEndsAt}"></span>s</p>` : '';
    if (me < 0) return `${chipsHTML(ctx, m, n, -1)}${ctx.kit.waiting(`${ctx.kit.names(ctx, p)} are hiding their ships…`)}${status}${clock}`;
    const fleet = myFleet(ctx);
    if (fleet) {
      return `${chipsHTML(ctx, m, n, -1)}<div class="locked-in">⚓ Fleet ready! Waiting for ${esc(ctx.name(p[1 - me]))}…</div>
        <div class="bs-board"><h4>⚓ Your fleet</h4>${ownGrid(n, decode(fleet, n, sizes), sizes, '.'.repeat(n * n))}</div>${status}${clock}`;
    }
    return `${chipsHTML(ctx, m, n, -1)}<div data-bs-place-box></div>${status}${clock}`;
  }

  const t = m.turn || 0;
  const pend = pending.get(`${roundKey(ctx)}:${i}`);
  const busy = !!pend && pend.n === m.shotNo && Date.now() - pend.at < 5000;
  const wait = Number(ctx.options.turnTime) || 0;
  const timer = wait && !m.done ? `<p class="tiny muted center">Auto-fire in <span data-bs-until="${(m.turnAt || 0) + wait * 1000}"></span>s</p>` : '';
  const banner = m.done
    ? `<p class="commentary">${m.winner === me ? '🏆 You sank their whole fleet!' : `🏆 ${esc(ctx.name(p[m.winner]))} won this battle.`}</p>`
    : turnBanner(ctx, p[t], 'taking aim', SEA);
  const head = `${chipsHTML(ctx, m, n, m.done ? -1 : t)}${banner}${lastHTML(ctx, m, n)}`;

  if (me >= 0) {
    const myTurn = t === me && !m.done && !busy;
    const hint = !m.done && t === me ? `<p class="tiny muted center">${busy ? 'Firing…' : 'Tap a square in the enemy waters. Hit something and you go again!'}</p>` : '';
    return `${head}${hint}${timer}
      <div class="bs-boards">
        <div class="bs-board ${myTurn ? 'aiming' : ''}"><h4>🎯 ${esc(ctx.name(p[1 - me]))}'s waters</h4>${enemyGrid(n, shots[1 - me], wrecks(1 - me), myTurn)}</div>
        <div class="bs-board"><h4>⚓ Your fleet</h4>${ownGrid(n, decode(myFleet(ctx), n, sizes), sizes, shots[me])}</div>
      </div>`;
  }
  return `${head}${timer}
    <div class="bs-boards">${p.map((id, k) => `<div class="bs-board"><h4>${esc(ctx.name(id))}'s waters</h4>${enemyGrid(n, shots[k], wrecks(k), false)}</div>`).join('')}</div>`;
}

function viewOf(ctx, ms, mine) {
  if (watching && watching.key === roundKey(ctx) && ms[watching.i]) return watching.i;
  if (mine >= 0) return mine;
  return Math.max(0, ms.findIndex(m => !m.done));
}

function viewHTML(ctx, d, live) {
  const ms = matchesOf(d);
  const mine = ms.findIndex(m => listOf(m.p).includes(ctx.uid));
  const view = viewOf(ctx, ms, mine);
  const tabs = ms.length > 1 ? `<div class="mb-tabs">${ms.map((m, i) => `
    <button type="button" class="mb-tab ${i === view ? 'on' : ''}" data-mb-watch="${i}">${i === mine ? '⭐ ' : ''}Battle ${i + 1}
      <small>${esc(listOf(m.p).map(id => (id === ctx.uid ? 'You' : ctx.name(id))).join(' v '))} · ${esc(shortStatus(ctx, m))}</small></button>`).join('')}</div>` : '';
  const note = live && mine < 0
    ? `<p class="tiny muted center">${ms.length > 1 ? "You're sitting out this round. Tap a battle to watch it." : "You're watching this battle."}</p>` : '';
  return `${tabs}${note}${ms.map((m, i) => `<section data-mb-view="${i}" ${i === view ? '' : 'hidden'}>${matchHTML(ctx, d, m, i, live)}</section>`).join('')}`;
}

function bindWatch(ctx, el) {
  el.querySelectorAll('[data-mb-watch]').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.mbWatch);
    watching = { key: roundKey(ctx), i };
    el.querySelectorAll('[data-mb-watch]').forEach(x => x.classList.toggle('on', x === b));
    el.querySelectorAll('[data-mb-view]').forEach(s => { s.hidden = Number(s.dataset.mbView) !== i; });
  }));
}

export default {
  id: 'battleship',
  title: 'Battleship',
  emoji: '🚢',
  short: 'Hide your fleet, then hunt down your friend\'s ships one shot at a time.',
  description: 'The classic naval battle. Secretly place your ships, then take turns firing at your opponent\'s grid. Sink their whole fleet to win.',
  category: 'Board',
  players: '2+',
  minPlayers: 2,
  duration: '10–20 min',
  accent: '#0369a1',
  featured: true,
  rules: [
    'Each player secretly places five ships on their own grid. Pick a ship, tap where it starts, rotate it, or tap Shuffle.',
    'Take turns firing at the other player\'s grid. 💥 A hit gives you another shot; 🌊 a miss passes the turn.',
    'Hit every square of a ship to sink it 🔥. The sunk ship appears on the grid in its full shape.',
    'Sink the whole enemy fleet to win (+3).',
    'With more than two players, everyone battles at once in pairs (pairs change every round), or one battle plays while the rest watch. The host chooses.'
  ],
  content: [],
  defaultRounds: 2,
  progressLabel: 'fired',
  options: [
    { key: 'boards', label: 'With more than two players', type: 'select', default: 'all', choices: [['all', 'Everyone battles at once (one battle per pair)'], ['one', 'One battle at a time, the rest watch']], help: 'Everyone battles at once: pairs change every round, so everyone meets everyone. With an odd number of players, one player sits out each round.' },
    { key: 'grid', label: 'Grid', type: 'select', default: 8, choices: [[8, '8 × 8 (quick)'], [10, '10 × 10 (classic)']] },
    { key: 'placeTime', label: 'Time to place ships', type: 'select', default: 120, choices: [[0, 'No limit'], [60, '1 minute'], [120, '2 minutes'], [180, '3 minutes']] },
    { key: 'turnTime', label: 'Time per shot', type: 'select', default: 30, choices: [[0, 'No limit'], [15, '15 seconds'], [30, '30 seconds'], [60, '60 seconds']] }
  ],

  makeRound(ctx) {
    const pairs = pairUp(ctx.players.map(p => p.id), ctx.round, ctx.options.boards === 'one' ? 'one' : 'all');
    if (!pairs.length) return null;
    const n = Number(ctx.options.grid) === 10 ? 10 : 8;
    const pt = Number(ctx.options.placeTime) || 0;
    const now = ctx.now();
    return {
      data: {
        n,
        placeEndsAt: pt ? now + pt * 1000 : 0,
        matches: pairs.map(p => ({
          p, stage: 'place', placed: [false, false], turn: 0, shotNo: 0, turnAt: now,
          shots: ['.'.repeat(n * n), '.'.repeat(n * n)], sunk: [0, 0]
        }))
      },
      secret: null,
      hostOnly: { round: ctx.round }
    };
  },

  async hostTick(ctx) {
    const d = ctx.data, ms = matchesOf(d);
    if (!ms.length) return null;
    const h = ctx.hostData || {};
    if (h.round !== ctx.round) return null;
    const now = ctx.now(), key = roundKey(ctx), n = sizeOf(d), sizes = FLEETS[n];
    const wait = Number(ctx.options.turnTime) || 0;
    const here = new Set(ctx.allPlayers.map(x => x.id));
    const upd = {};
    const set = (i, o) => Object.entries(o).forEach(([k, v]) => { upd[`game/data/matches/${i}/${k}`] = v; });

    ms.forEach((m, i) => {
      if (!m || m.done) return;
      const p = listOf(m.p);
      if (p.length < 2) return;
      if (!here.has(p[0]) || !here.has(p[1])) {
        set(i, { done: true, doneAt: now, winner: here.has(p[0]) ? 0 : here.has(p[1]) ? 1 : -1, forfeit: true });
        return;
      }

      if (m.stage !== 'fire') {
        const fleets = p.map(id => { const g = ctx.guesses?.[id]?.v; return typeof g === 'string' ? decode(g, n, sizes) : null; });
        const placed = fleets.map(Boolean);
        const timeUp = d.placeEndsAt && now >= d.placeEndsAt;
        if (!(placed[0] && placed[1]) && !timeUp) {
          const was = listOf(m.placed);
          if (placed[0] !== !!was[0] || placed[1] !== !!was[1]) set(i, { placed });
          return;
        }
        const sk = `${key}:${i}`;
        if (started.has(sk)) return;
        started.add(sk);
        const enc = fleets.map(f => encode(f || randomFleet(sizes, n)));
        upd[`hostOnly/fleets/${i}`] = enc;
        upd[`secret/${p[0]}`] = { fleet: enc[0] };
        upd[`secret/${p[1]}`] = { fleet: enc[1] };
        set(i, { stage: 'fire', placed: [true, true], turnAt: now });
        return;
      }

      const fleets = listOf(h.fleets?.[i]);
      if (fleets.length < 2) return;
      const t = m.turn || 0, def = 1 - t;
      const board = shotsOf(m, n)[def];
      const mv = parseShot(ctx.votes[p[t]]);
      let cell = null;
      if (mv && mv.n === m.shotNo && mv.x < n * n && board[mv.x] === '.') cell = mv.x;
      else if (wait && now - (m.turnAt || 0) > wait * 1000) {
        const free = [...board].map((ch, x) => (ch === '.' ? x : -1)).filter(x => x >= 0);
        if (free.length) cell = free[randInt(free.length)];
      }
      if (cell == null) return;
      const k = `${key}:${i}:${m.shotNo}`;
      if (applied.has(k)) return;
      applied.add(k);

      const ships = decode(fleets[def], n, sizes) || [];
      const shipCells = ships.map((s, j) => cellsOf(s, sizes[j], n) || []);
      const hit = shipCells.findIndex(cs => cs.includes(cell));
      let nb = board, res = 'miss';
      if (hit < 0) nb = setAt(nb, cell, 'o');
      else {
        nb = setAt(nb, cell, 'x');
        res = 'hit';
        if (shipCells[hit].every(x => nb[x] === 'x' || nb[x] === 's')) {
          shipCells[hit].forEach(x => { nb = setAt(nb, x, 's'); });
          res = 'sunk';
        }
      }
      const left = shipCells.flat().filter(x => nb[x] !== 'x' && nb[x] !== 's').length;
      // A hit (or a sinking) keeps the turn; a miss passes it.
      const out = { [`shots/${def}`]: nb, shotNo: m.shotNo + 1, last: { by: t, cell, res, ship: hit }, turn: res === 'miss' ? def : t, turnAt: now };
      if (res === 'sunk') {
        out[`sunk/${def}`] = (Number(m.sunk?.[def]) || 0) + 1;
        out[`wrecks/${def}`] = [...listOf(m.wrecks?.[def]), { r: ships[hit].r, c: ships[hit].c, d: ships[hit].d, l: sizes[hit], s: hit }];
      }
      if (!left) Object.assign(out, { done: true, doneAt: now, winner: t });
      set(i, out);
    });

    if (Object.keys(upd).length) await db.update(ctx.session.path(), upd);
    return null;
  },

  eligible: () => [],
  ready(ctx) {
    const ms = matchesOf(ctx.data);
    if (!ms.length || !ms.every(m => m && m.done)) return false;
    return ctx.now() - Math.max(...ms.map(m => m.doneAt || 0)) > 3000;
  },

  renderPlay(ctx) {
    if (!matchesOf(ctx.data).length) return ctx.kit.waiting('Setting up the battles…');
    return viewHTML(ctx, ctx.data, true);
  },

  bindPlay(ctx, el) {
    clearTimers();
    const d = ctx.data, ms = matchesOf(d);
    ms.forEach((m, i) => {
      const p = listOf(m.p), mine = m.stage === 'fire' && !m.done && p[m.turn || 0] === ctx.uid, wk = `${roundKey(ctx)}:${i}`;
      if (mine && !wasMine.get(wk)) { try { navigator.vibrate?.(60); } catch { /* not supported */ } }
      if (p.includes(ctx.uid)) wasMine.set(wk, mine);
    });
    bindWatch(ctx, el);
    el.querySelectorAll('[data-bs-until]').forEach(s => {
      const at = Number(s.dataset.bsUntil);
      const tick = () => { s.textContent = Math.max(0, Math.ceil((at - ctx.now()) / 1000)); };
      tick();
      const id = setInterval(tick, 500);
      timers.push(() => clearInterval(id));
    });
    const box = el.querySelector('[data-bs-place-box]');
    if (box) mountPlace(ctx, box, sizeOf(d));
    el.querySelectorAll('[data-bs-cell]').forEach(b => b.addEventListener('click', () => {
      const sec = b.closest('[data-mb-view]');
      const i = Number(sec?.dataset.mbView || 0), m = ms[i];
      if (!m) return;
      sec.querySelectorAll('[data-bs-cell]').forEach(x => { x.disabled = true; });
      b.classList.add('aim');
      pending.set(`${roundKey(ctx)}:${i}`, { n: m.shotNo, at: Date.now() });
      ctx.vote(`f${m.shotNo}:${b.dataset.bsCell}`);
    }));
  },

  async reveal(ctx) {
    const ms = matchesOf(ctx.data);
    const h = ctx.hostData?.round === ctx.round ? ctx.hostData : ((await db.get(ctx.session.path('hostOnly'))) || {});
    const scores = {}, lines = [], fleets = [];
    ms.forEach((m, i) => {
      const p = listOf(m.p), w = typeof m.winner === 'number' ? m.winner : -1;
      fleets.push(listOf(h.fleets?.[i]));
      if (w >= 0 && p[w]) { scores[p[w]] = (scores[p[w]] || 0) + 3; lines.push(`${ctx.name(p[w])} sank ${ctx.name(p[1 - w])}'s fleet`); }
      else lines.push(`${ctx.kit.names(ctx, p)}: stopped early`);
    });
    return { result: { fleets }, scores, votesCast: 0, history: { emoji: '🚢', text: lines.join(' · ') } };
  },

  renderReveal(ctx) {
    const ms = matchesOf(ctx.data);
    const results = `<ul class="mb-results">${ms.map((m, i) => {
      const p = listOf(m.p), w = typeof m.winner === 'number' ? m.winner : -1;
      const text = w >= 0 ? `🏆 ${esc(ctx.name(p[w]))} sank ${esc(ctx.name(p[1 - w]))}'s fleet <b>+3</b>` : `${esc(ctx.kit.names(ctx, p))}: stopped early`;
      return `<li>${ms.length > 1 ? `<span class="tiny muted">Battle ${i + 1}</span>` : ''}<span>${text}</span></li>`;
    }).join('')}</ul>`;
    return `${results}${viewHTML(ctx, ctx.data, false)}`;
  },

  bindReveal(ctx, el) {
    clearTimers();
    bindWatch(ctx, el);
    const won = matchesOf(ctx.data).some(m => { const p = listOf(m.p); return m.winner >= 0 && p[m.winner] === ctx.uid; });
    const k = roundKey(ctx);
    if (won && !cheered.has(k)) { cheered.add(k); confetti(80); }
  }
};
