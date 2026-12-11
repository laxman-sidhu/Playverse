// Battleship: two players hide their ships, then take turns firing at each other's grid.
// With more than two players in the room, each round is a new match (1 v 2, 2 v 3…) and the others watch.
// Each fleet is handed in as a private guess (only the host's browser and its owner can read it), then kept in
// hostOnly and copied back to the owner's secret/<player>. Shots travel as votes ("f<shot>:<cell>");
// the host's browser checks them (hostTick). Points: the winner gets +3.
import { esc, randInt } from '../js/utils.js';
import { avatarHTML, confetti, toast } from '../js/ui.js';
import { db } from '../js/database.js';

const FLEETS = { 8: [4, 3, 3, 2, 2], 10: [5, 4, 3, 3, 2] };
const NAMES = { 8: ['Battleship', 'Cruiser', 'Submarine', 'Destroyer', 'Patrol boat'], 10: ['Carrier', 'Battleship', 'Cruiser', 'Submarine', 'Destroyer'] };
const LETTERS = 'ABCDEFGHIJ';
const started = new Set(), applied = new Set(), pending = new Map(), cheered = new Set(), drafts = new Map();
let timers = [];
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const listOf = v => (Array.isArray(v) ? v.filter(x => x != null) : Object.keys(v || {}).sort((a, b) => a - b).map(k => v[k]).filter(x => x != null));
const sizeOf = d => (Number(d.n) === 10 ? 10 : 8);
const shotsOf = d => { const s = d.shots || []; const n = sizeOf(d) ** 2; return [String(s[0] || '.'.repeat(n)), String(s[1] || '.'.repeat(n))]; };
const coord = (i, n) => `${LETTERS[i % n]}${Math.floor(i / n) + 1}`;
const parseShot = v => { const m = /^f(\d+):(\d+)$/.exec(String(v || '')); return m ? { n: Number(m[1]), x: Number(m[2]) } : null; };
const setAt = (s, i, ch) => s.slice(0, i) + ch + s.slice(i + 1);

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
function shipCellSet(ships, sizes, n) {
  const set = new Set();
  (ships || []).forEach((s, j) => (cellsOf(s, sizes[j], n) || []).forEach(x => set.add(x)));
  return set;
}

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
const shotCell = ch => (ch === 'o' ? { cls: 'miss' } : ch === 'x' ? { cls: 'hit', txt: '✕' } : ch === 's' ? { cls: 'sunk', txt: '✕' } : null);

function ownGrid(n, ships, sizes, shots) {
  const occ = shipCellSet(ships, sizes, n);
  return gridHTML(n, i => shotCell(shots[i]) || { cls: occ.has(i) ? 'ship' : '' });
}
function enemyGrid(n, shots, clickable) {
  return gridHTML(n, i => shotCell(shots[i]) || { cls: 'free', click: clickable });
}
const myFleet = ctx => ctx.secret?.fleet || (typeof ctx.myGuess?.v === 'string' ? ctx.myGuess.v : '');

function chipsHTML(ctx, d, active) {
  const p = listOf(d.p), total = FLEETS[sizeOf(d)].length;
  return `<div class="c4-players">${p.map((id, i) => `
    <span class="c4-chip ${i === active ? 'on' : ''}">${avatarHTML(ctx.player(id), 'sm')}<span>${esc(id === ctx.uid ? 'You' : ctx.name(id))}</span>
      <b>🚢 ${total - (Number(d.sunk?.[i]) || 0)}</b></span>`).join('<span class="bs-vs">VS</span>')}</div>`;
}

function lastHTML(ctx, d) {
  const L = d.last;
  if (!L) return '';
  const p = listOf(d.p), n = sizeOf(d), who = esc(ctx.name(p[L.by]));
  const at = coord(L.cell, n);
  const text = L.res === 'miss' ? `🌊 ${who} fired at ${at}: miss.`
    : L.res === 'hit' ? `💥 ${who} fired at ${at}: HIT!`
    : `🔥 ${who} sank the ${esc(NAMES[n][L.ship] || 'ship')}!`;
  return `<p class="bs-last pop">${text}</p>`;
}

function placeHTML(d, dr) {
  const n = sizeOf(d), sizes = FLEETS[n], names = NAMES[n];
  const occ = new Map();
  dr.ships.forEach((s, j) => (cellsOf(s, sizes[j], n) || []).forEach(x => occ.set(x, j)));
  const all = dr.ships.every(Boolean);
  return `
    <p class="center muted">Place your ships: pick a ship, then tap the square where it starts. Tap a placed ship to move it.</p>
    <div class="bs-ships">${sizes.map((len, i) => `<button type="button" class="bs-ship ${i === dr.sel ? 'on' : ''} ${dr.ships[i] ? 'done' : ''}" data-bs-ship="${i}">${esc(names[i])} · ${len}${dr.ships[i] ? ' ✓' : ''}</button>`).join('')}</div>
    <div class="bs-tools">
      <button type="button" class="btn btn-ghost btn-sm" data-bs-rotate>↻ ${dr.dir === 'h' ? 'Across →' : 'Down ↓'}</button>
      <button type="button" class="btn btn-ghost btn-sm" data-bs-shuffle>🎲 Shuffle</button>
      <button type="button" class="btn btn-ghost btn-sm" data-bs-clear>Clear</button>
    </div>
    ${gridHTML(n, i => { const s = occ.get(i); return { cls: s == null ? 'free' : `ship ${s === dr.sel ? 'sel' : ''}`, click: true }; }, 'data-bs-place')}
    <button type="button" class="btn btn-primary btn-lg btn-block" data-bs-ready ${all ? '' : 'disabled'}>✅ Ready for battle</button>`;
}

function mountPlace(ctx, box, d) {
  const n = sizeOf(d), sizes = FLEETS[n];
  const k = roundKey(ctx);
  let dr = drafts.get(k);
  if (!dr) { dr = { ships: sizes.map(() => null), sel: 0, dir: 'h' }; drafts.set(k, dr); }
  box.innerHTML = placeHTML(d, dr);
  const again = () => mountPlace(ctx, box, d);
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

export default {
  id: 'battleship',
  title: 'Battleship',
  emoji: '🚢',
  short: 'Hide your fleet, then hunt down your friend\'s ships one shot at a time.',
  description: 'The classic naval battle. Secretly place your ships, then take turns firing at your opponent\'s grid. Sink their whole fleet to win.',
  category: 'Board',
  players: '2',
  minPlayers: 2,
  duration: '10–20 min',
  accent: '#0369a1',
  featured: true,
  rules: [
    'Each player secretly places five ships on their own grid. Pick a ship, tap where it starts, rotate it, or tap Shuffle.',
    'Players take turns firing at a square on the other player\'s grid: 🌊 miss, 💥 hit, 🔥 sunk.',
    'Sink every ship in the enemy fleet to win (+3).',
    'With more than two players, each round is a new match (1 v 2, 2 v 3…) and everyone else watches.',
    'Ships not placed in time are placed at random. A player who runs out of time to fire gets a random shot.'
  ],
  content: [],
  defaultRounds: 2,
  progressLabel: 'fired',
  options: [
    { key: 'grid', label: 'Grid', type: 'select', default: 8, choices: [[8, '8 × 8 (quick)'], [10, '10 × 10 (classic)']] },
    { key: 'placeTime', label: 'Time to place ships', type: 'select', default: 120, choices: [[0, 'No limit'], [60, '1 minute'], [120, '2 minutes'], [180, '3 minutes']] },
    { key: 'turnTime', label: 'Time per shot', type: 'select', default: 30, choices: [[0, 'No limit'], [15, '15 seconds'], [30, '30 seconds'], [60, '60 seconds']] }
  ],

  makeRound(ctx) {
    const ids = ctx.players.map(p => p.id), cnt = ids.length;
    if (cnt < 2) return null;
    const n = Number(ctx.options.grid) === 10 ? 10 : 8;
    const pt = Number(ctx.options.placeTime) || 0;
    const now = ctx.now();
    return {
      data: {
        p: [ids[(ctx.round - 1) % cnt], ids[ctx.round % cnt]], n, stage: 'place', placed: [false, false],
        placeEndsAt: pt ? now + pt * 1000 : 0, turn: 0, shotNo: 0, turnAt: now,
        shots: ['.'.repeat(n * n), '.'.repeat(n * n)], sunk: [0, 0]
      },
      secret: null,
      hostOnly: { round: ctx.round }
    };
  },

  // HOST, every second: collect both fleets, then apply shots and check for sunk ships.
  async hostTick(ctx) {
    const d = ctx.data, p = listOf(d.p);
    if (p.length < 2 || d.done) return null;
    const now = ctx.now(), key = roundKey(ctx), n = sizeOf(d), sizes = FLEETS[n];
    const here = new Set(ctx.allPlayers.map(x => x.id));
    if (!here.has(p[0]) || !here.has(p[1])) {
      const w = here.has(p[0]) ? 0 : here.has(p[1]) ? 1 : -1;
      return { done: true, doneAt: now, winner: w, forfeit: true };
    }
    const h = ctx.hostData || {};
    if (h.round !== ctx.round) return null;

    if (d.stage === 'place') {
      const fleets = p.map(id => { const g = ctx.guesses?.[id]?.v; return typeof g === 'string' ? decode(g, n, sizes) : null; });
      const placed = fleets.map(Boolean);
      const timeUp = d.placeEndsAt && now >= d.placeEndsAt;
      if (!(placed[0] && placed[1]) && !timeUp) {
        const was = listOf(d.placed);
        return placed[0] !== !!was[0] || placed[1] !== !!was[1] ? { placed } : null;
      }
      if (started.has(key)) return null;
      started.add(key);
      const enc = fleets.map(f => encode(f || randomFleet(sizes, n)));
      await db.update(ctx.session.path(), {
        'hostOnly/fleets': enc,
        [`secret/${p[0]}`]: { fleet: enc[0] },
        [`secret/${p[1]}`]: { fleet: enc[1] },
        'game/data/stage': 'fire',
        'game/data/placed': [true, true],
        'game/data/turnAt': now
      });
      return null;
    }

    if (d.stage !== 'fire') return null;
    const fleets = listOf(h.fleets);
    if (fleets.length < 2) return null;
    const t = d.turn || 0, def = 1 - t;
    const shots = shotsOf(d), board = shots[def];
    const mv = parseShot(ctx.votes[p[t]]);
    let cell = null;
    if (mv && mv.n === d.shotNo && mv.x < n * n && board[mv.x] === '.') cell = mv.x;
    else {
      const wait = Number(ctx.options.turnTime) || 0;
      if (wait && now - (d.turnAt || 0) > wait * 1000) {
        const free = [...board].map((ch, i) => (ch === '.' ? i : -1)).filter(i => i >= 0);
        if (free.length) cell = free[randInt(free.length)];
      }
    }
    if (cell == null) return null;
    const k = `${key}:${d.shotNo}`;
    if (applied.has(k)) return null;
    applied.add(k);

    const ships = decode(fleets[def], n, sizes) || [];
    const shipCells = ships.map((s, j) => cellsOf(s, sizes[j], n) || []);
    const hit = shipCells.findIndex(cs => cs.includes(cell));
    let nb = board, res = 'miss';
    if (hit < 0) nb = setAt(nb, cell, 'o');
    else {
      nb = setAt(nb, cell, 'x');
      res = 'hit';
      if (shipCells[hit].every(i => nb[i] === 'x' || nb[i] === 's')) {
        shipCells[hit].forEach(i => { nb = setAt(nb, i, 's'); });
        res = 'sunk';
      }
    }
    const left = shipCells.flat().filter(i => nb[i] !== 'x' && nb[i] !== 's').length;
    const patch = { [`shots/${def}`]: nb, shotNo: d.shotNo + 1, last: { by: t, cell, res, ship: hit }, turn: def, turnAt: now };
    if (res === 'sunk') patch[`sunk/${def}`] = (Number(d.sunk?.[def]) || 0) + 1;
    if (!left) Object.assign(patch, { done: true, doneAt: now, winner: t });
    return patch;
  },

  eligible: () => [],
  ready: ctx => !!ctx.data.done && ctx.now() - (ctx.data.doneAt || 0) > 3000,

  renderPlay(ctx) {
    const d = ctx.data, p = listOf(d.p);
    if (p.length < 2) return ctx.kit.waiting('Setting up the battle…');
    const n = sizeOf(d), sizes = FLEETS[n], me = p.indexOf(ctx.uid);

    if (d.stage !== 'fire') {
      const placed = listOf(d.placed);
      const status = `<p class="tiny muted center">${p.map((id, i) => `${esc(ctx.name(id))}: ${placed[i] ? '✅ ready' : '⏳ placing'}`).join(' · ')}</p>`;
      const clock = d.placeEndsAt ? `<p class="tiny muted center">Fleets still unplaced are placed at random in <span data-bs-until="${d.placeEndsAt}"></span>s</p>` : '';
      if (me < 0) return `${chipsHTML(ctx, d, -1)}${ctx.kit.waiting(`${ctx.kit.names(ctx, p)} are hiding their ships…`)}${status}${clock}`;
      const fleet = myFleet(ctx);
      if (fleet) {
        return `${chipsHTML(ctx, d, -1)}<div class="locked-in">⚓ Fleet ready! Waiting for ${esc(ctx.name(p[1 - me]))}…</div>
          <div class="bs-board"><h4>⚓ Your fleet</h4>${ownGrid(n, decode(fleet, n, sizes), sizes, '.'.repeat(n * n))}</div>${status}${clock}`;
      }
      return `${chipsHTML(ctx, d, -1)}<div data-bs-place-box></div>${status}${clock}`;
    }

    const t = d.turn || 0, shots = shotsOf(d);
    const pend = pending.get(roundKey(ctx));
    const busy = !!pend && pend.n === d.shotNo && Date.now() - pend.at < 5000;
    const wait = Number(ctx.options.turnTime) || 0;
    const timer = wait && !d.done ? `<p class="tiny muted center">Auto-fire in <span data-bs-until="${(d.turnAt || 0) + wait * 1000}"></span>s</p>` : '';
    const head = `${chipsHTML(ctx, d, d.done ? -1 : t)}${lastHTML(ctx, d)}`;

    if (me >= 0) {
      const myTurn = t === me && !d.done && !busy;
      const status = d.done ? 'The battle is over!' : t === me ? (busy ? 'Firing…' : '🎯 Your turn! Tap a square in the enemy waters.') : `${esc(ctx.name(p[t]))} is taking aim…`;
      return `${head}<p class="commentary">${status}</p>${timer}
        <div class="bs-boards">
          <div class="bs-board"><h4>🎯 ${esc(ctx.name(p[1 - me]))}'s waters</h4>${enemyGrid(n, shots[1 - me], myTurn)}</div>
          <div class="bs-board"><h4>⚓ Your fleet</h4>${ownGrid(n, decode(myFleet(ctx), n, sizes), sizes, shots[me])}</div>
        </div>`;
    }
    return `${head}<p class="commentary">${esc(ctx.name(p[t]))} is taking aim… (you're watching this match)</p>${timer}
      <div class="bs-boards">${p.map((id, i) => `<div class="bs-board"><h4>${esc(ctx.name(id))}'s waters</h4>${enemyGrid(n, shots[i], false)}</div>`).join('')}</div>`;
  },

  bindPlay(ctx, el) {
    clearTimers();
    const d = ctx.data;
    el.querySelectorAll('[data-bs-until]').forEach(s => {
      const at = Number(s.dataset.bsUntil);
      const tick = () => { s.textContent = Math.max(0, Math.ceil((at - ctx.now()) / 1000)); };
      tick();
      const id = setInterval(tick, 500);
      timers.push(() => clearInterval(id));
    });
    const box = el.querySelector('[data-bs-place-box]');
    if (box) mountPlace(ctx, box, d);
    el.querySelectorAll('[data-bs-cell]').forEach(b => b.addEventListener('click', () => {
      el.querySelectorAll('[data-bs-cell]').forEach(x => { x.disabled = true; });
      b.classList.add('aim');
      pending.set(roundKey(ctx), { n: d.shotNo, at: Date.now() });
      ctx.vote(`f${d.shotNo}:${b.dataset.bsCell}`);
    }));
  },

  async reveal(ctx) {
    const d = ctx.data, p = listOf(d.p), w = typeof d.winner === 'number' ? d.winner : -1;
    const h = ctx.hostData?.round === ctx.round ? ctx.hostData : ((await db.get(ctx.session.path('hostOnly'))) || {});
    const scores = {};
    if (w >= 0 && p[w]) scores[p[w]] = 3;
    return {
      result: { w, forfeit: !!d.forfeit, fleets: listOf(h.fleets) },
      scores,
      votesCast: 0,
      history: { emoji: '🚢', text: w >= 0 ? `${ctx.name(p[w])} sank ${ctx.name(p[1 - w])}'s fleet${d.forfeit ? ' (forfeit)' : ''}` : 'The battle was stopped early' }
    };
  },

  renderReveal(ctx) {
    const d = ctx.data, p = listOf(d.p), r = ctx.result || {}, n = sizeOf(d), sizes = FLEETS[n], shots = shotsOf(d);
    const spot = r.w >= 0
      ? `<div class="winner-spot pop">${avatarHTML(ctx.player(p[r.w]), 'xl')}<h2>${esc(ctx.name(p[r.w]))} wins the battle! +3</h2>${r.forfeit ? '<p class="muted">The other player left the room.</p>' : ''}</div>`
      : '<p class="commentary">The battle was stopped early.</p>';
    const fleets = r.fleets || [];
    return `${spot}${chipsHTML(ctx, d, -1)}
      <div class="bs-boards">${p.map((id, i) => `<div class="bs-board"><h4>${esc(ctx.name(id))}'s fleet</h4>${ownGrid(n, decode(fleets[i], n, sizes), sizes, shots[i])}</div>`).join('')}</div>`;
  },

  bindReveal(ctx) {
    clearTimers();
    const p = listOf(ctx.data.p), r = ctx.result || {}, k = roundKey(ctx);
    if (r.w >= 0 && p[r.w] === ctx.uid && !cheered.has(k)) { cheered.add(k); confetti(80); }
  }
};
