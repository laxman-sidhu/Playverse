// Auction: a live, open auction. Everyone gets the same purse and bids to build a team of
// real-life stars or heroes (cricketers, actors, singers, footballers, superheroes…). One round is one whole auction.
// Each lot opens at its base price. A bid must beat the current price by at least the bid step (e.g. +20);
// players can also jump straight up (+100, +200, +400) or type any higher amount.
// Everyone sees the current price and who is leading. The host drops the hammer: "Going once… going twice… SOLD!".
// A new bid during the countdown stops it. With no bids, the host marks the person unsold.
// Final score: the total Rating of your team, plus 1 point for every 1% of your purse left unspent.
// People come from the "auctionPeople" sheet tab. The host's browser runs every lot (hostTick).
import { esc } from '../js/utils.js';
import { avatarHTML, confetti, toast } from '../js/ui.js';

const GOING_MS = 4500;    // "going once, going twice, last call" before the hammer falls
const SOLD_MS = 4500;     // how long the "SOLD!" screen stays up
const PENDING_MS = 4000;  // how long this tab shows "Bidding…" while a bid is on its way
const MAX_POOL = 200;     // people loaded into one auction
const JUMPS = [1, 5, 10, 20];   // bid buttons: one step, and jumps of 5, 10 and 20 steps
const closed = new Set(), opened = new Set(), cheered = new Set();
const accepted = new Map();   // HOST: highest bid already taken, per lot
const pending = new Map();    // this tab: my bid waiting to show up
let timers = [];
let pickerOpen = false;
let shownPrice = '';
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };
const roundKey = ctx => `${ctx.game.startedAt}:${ctx.round}`;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function num(v, fallback) {
  const n = Math.round(Number(String(v ?? '').replace(/[^\d.]/g, '')));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
const isURL = u => /^https:\/\/\S+$/i.test(String(u || '').trim());
function imgSrc(u) {
  const s = String(u || '').trim();
  if (!/^https:\/\/images\.unsplash\.com\//i.test(s) || /[?&]w=\d/.test(s)) return s;
  return s + (s.includes('?') ? '&' : '?') + 'auto=format&fit=crop&w=400&h=400&q=70';
}
function toItem(r) {
  return {
    n: String(r.name || '').trim().slice(0, 60),
    img: isURL(r.imageUrl) ? imgSrc(r.imageUrl).slice(0, 600) : '',
    cat: String(r.category || '').trim().slice(0, 40),
    role: String(r.role || '').trim().slice(0, 40),
    r: clamp(num(r.rating, 50), 1, 100),
    b: Math.max(1, num(r.basePrice, 10))
  };
}

const listOf = v => (Array.isArray(v) ? v.filter(Boolean) : Object.keys(v || {}).sort((a, b) => a - b).map(k => v[k]).filter(Boolean));
const poolOf = d => (Array.isArray(d.pool) ? d.pool : Object.keys(d.pool || {}).sort((a, b) => a - b).map(k => d.pool[k]));
const teamOf = (d, id) => listOf(d.teams?.[id]);
const spentOf = (d, id) => Number(d.spent?.[id]) || 0;
const leftOf = (d, id) => (d.purse || 0) - spentOf(d, id);
const isDone = (d, i) => !!(d.sold && d.sold[i]);
const canBuy = (d, id, item) => !!item && teamOf(d, id).length < (d.size || 5) && leftOf(d, id) >= item.b;
const ratingOf = team => team.reduce((s, x) => s + (Number(x.r) || 0), 0);
const stepOf = d => Number(d.step) || 20;

// A bid vote: "b<lot>:<amount>:<time>". Each new bid replaces the player's previous one.
function parseBid(v) {
  const m = /^b(\d+):(\d+):(\d+)$/.exec(String(v || ''));
  return m ? { lot: Number(m[1]), amt: Number(m[2]), t: Number(m[3]) } : null;
}

const hue = s => [...String(s)].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7) % 360;
const initials = s => String(s || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0]).join('').toUpperCase() || '?';
function pic(item, size = '') {
  return `<span class="au-pic ${size}" style="--h:${hue(item.n)}"><b>${esc(initials(item.n))}</b>${item.img
    ? `<img src="${esc(item.img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>`;
}

function logHTML(ctx, log, max = 6) {
  const list = listOf(log).slice(-max).reverse();
  if (!list.length) return '';
  return `<ul class="au-log">${list.map(x => `<li>${avatarHTML(ctx.player(x.by), 'sm')}<span class="au-name">${esc(ctx.name(x.by))}</span><em>🪙 ${x.amt}</em></li>`).join('')}</ul>`;
}

function lotHTML(ctx, d, item) {
  const lot = d.lot;
  if (!item || !lot) return '';
  const me = ctx.uid, cur = lot.cur || null, step = stepOf(d);
  const next = cur ? cur.amt + step : item.b;
  const lead = !!cur && cur.by === me;
  const left = leftOf(d, me);
  const p = pending.get(`${roundKey(ctx)}:${d.lotNo}`);
  const sending = !!p && p.amt > (cur ? cur.amt : 0) && Date.now() - p.at < PENDING_MS;

  const price = `
    <div class="au-price" data-au-price="${d.lotNo}:${cur ? cur.amt : 0}">
      <small>${cur ? 'Current bid' : 'Opening bid'}</small>
      <strong>🪙 ${cur ? cur.amt : item.b}</strong>
      <span>${cur ? `${avatarHTML(ctx.player(cur.by), 'sm')} ${esc(cur.by === me ? 'You' : ctx.name(cur.by))}` : 'No bids yet'}</span>
    </div>`;
  const going = lot.going ? `<div class="au-going" data-au-going="${lot.going}" data-au-has="${cur ? 1 : 0}">🔨 Going once…</div>` : '';

  let action;
  if (teamOf(d, me).length >= d.size) action = '<p class="center muted">✅ Your team is full. Enjoy the bidding war!</p>';
  else if (lead) action = '<div class="locked-in">🙋 You\'re the highest bidder!</div>';
  else if (next > left) action = `<p class="center muted">💸 The next bid is ${next}, and you have ${left} coins left.</p>`;
  else if (sending) action = '<button type="button" class="btn btn-primary btn-xl au-raise" disabled>Bidding…</button>';
  else {
    const from = cur ? cur.amt : item.b - step;
    const amounts = [...new Set(JUMPS.map(k => from + k * step))].filter(v => v >= next && v <= left);
    const [first, ...jumps] = amounts;
    action = `
      <button type="button" class="btn btn-primary btn-xl au-raise" data-au-raise="${first}">✋ ${cur ? `+${step} · Bid ${first}` : `Open at ${first}`} 🪙</button>
      ${jumps.length ? `<div class="au-jumps">${jumps.map(v => `<button type="button" class="btn btn-ghost btn-sm" data-au-raise="${v}">🚀 ${cur ? `+${v - cur.amt} → ${v}` : v}</button>`).join('')}</div>` : ''}
      <form class="au-custom" data-au-custom novalidate>
        <input type="number" name="auAmt${d.lotNo}" min="${next}" max="${left}" step="1" inputmode="numeric" placeholder="Or type any bid (${next}–${left})" aria-label="Your bid">
        <button class="btn btn-ghost">Bid</button>
      </form>`;
  }

  const host = ctx.isHost
    ? `<div class="au-host">${cur
        ? `<button type="button" class="btn btn-accent" data-au-hammer ${lot.going ? 'disabled' : ''}>🔨 Going once, twice… SOLD</button>`
        : '<button type="button" class="btn btn-ghost" data-au-unsold>⏭ No bids: unsold</button>'}</div>`
    : '';

  return `
    <div class="au-lot pop">
      ${pic(item, 'xl')}
      <h2>${esc(item.n)}</h2>
      <div class="au-stats">${item.role ? `<span>${esc(item.role)}</span>` : ''}${item.cat ? `<span>${esc(item.cat)}</span>` : ''}<span>⭐ ${item.r}</span><span>Base 🪙 ${item.b}</span></div>
      ${price}
      ${going}
    </div>
    <div class="au-actions">${action}${host}</div>
    ${logHTML(ctx, lot.log)}
    <p class="tiny muted center">Beat the price by at least ${step}, or jump higher. The host drops the hammer when the bidding slows down.</p>`;
}

function soldHTML(ctx, d, item) {
  const L = d.last || {};
  if (!item) return '';
  const head = L.w
    ? `<div class="au-lot sold pop">${pic(item, 'xl')}<h2>SOLD! 🔨</h2>
         <p><strong>${esc(item.n)}</strong> goes to <strong>${esc(ctx.name(L.w))}</strong> for <strong>${L.amt} 🪙</strong></p></div>`
    : `<div class="au-lot unsold pop">${pic(item, 'xl')}<h2>Unsold</h2><p class="muted">Nobody bid on ${esc(item.n)}.</p></div>`;
  return head + logHTML(ctx, L.log, 8);
}

function pickerHTML(d, pool) {
  const busy = d.stage === 'bid' && d.lot ? d.lot.i : -1;
  const avail = pool.map((x, i) => [x, i]).filter(([, i]) => !isDone(d, i) && i !== busy);
  if (!avail.length) return '';
  const queued = d.nextPick != null ? Number(d.nextPick) : -1;
  const open = pickerOpen || d.stage === 'wait';
  return `
    <details class="au-picker" data-au-picker ${open ? 'open' : ''}>
      <summary>👑 ${d.stage === 'wait' ? 'Pick who comes up next' : 'Queue someone to come up next'} <span class="tiny muted">(${avail.length} left)</span></summary>
      <input name="auFilter" placeholder="Search by name, role or category…" autocomplete="off" aria-label="Search people">
      <div class="au-pick-list">${avail.map(([x, i]) => `
        <button type="button" class="au-pick ${queued === i ? 'on' : ''}" data-au-pick="${i}" data-text="${esc(`${x.n} ${x.role} ${x.cat}`.toLowerCase())}">
          ${pic(x, 'sm')}<span class="au-pick-text">${esc(x.n)}<small>${esc([x.role, x.cat].filter(Boolean).join(' · '))}</small></span><em>⭐ ${x.r} · 🪙 ${x.b}</em>
        </button>`).join('')}</div>
      ${d.stage === 'wait' ? '<button type="button" class="btn btn-ghost btn-sm" data-au-random>🎲 Surprise me</button>' : ''}
    </details>`;
}

function teamsHTML(ctx, d) {
  const ids = [...new Set([...ctx.players.map(p => p.id), ...Object.keys(d.teams || {})])];
  return `<h3 class="center">Teams</h3><div class="au-teams">${ids.map(id => {
    const team = teamOf(d, id);
    return `
      <article class="au-team ${id === ctx.uid ? 'me' : ''}">
        <header>${avatarHTML(ctx.player(id), 'sm')}<strong>${esc(id === ctx.uid ? 'You' : ctx.name(id))}</strong><span class="tiny muted">🪙 ${leftOf(d, id)}</span></header>
        <p class="tiny muted">${team.length}/${d.size} bought · ⭐ ${ratingOf(team)}</p>
        ${team.length ? `<ul>${team.map(x => `<li>${pic(x, 'sm')}<span class="au-name">${esc(x.n)}</span><em>${x.p} 🪙</em></li>`).join('')}</ul>` : '<p class="tiny muted">Nobody yet</p>'}
      </article>`;
  }).join('')}</div>`;
}

export default {
  id: 'auction',
  title: 'Auction',
  emoji: '🔨',
  short: 'A live auction for cricketers, film stars and superheroes. Raise the bid, beat your friends, build the best team!',
  description: 'Everyone gets the same purse. Stars and heroes go under the hammer one at a time and everyone bids live. Spend wisely: the strongest team wins.',
  category: 'Party',
  players: '2+',
  minPlayers: 2,
  duration: '15–40 min',
  accent: '#c2410c',
  featured: true,
  rules: [
    'Everyone starts with the same purse. The host picks the purse, the team size, the bid step and the categories (only Cricketers makes it a cricket auction).',
    'One person comes up at a time, with their picture, role, rating and base price. The first bid is at least the base price.',
    'Each bid must beat the current price by at least the bid step (for example +20). You can also jump straight up, like +200 or +400, or type any higher amount.',
    'The host drops the hammer: "Going once… going twice… SOLD!". A new bid stops the countdown. If nobody bids, the person goes unsold.',
    'Final score: the total Rating of your team, plus 1 point for every 1% of your purse you didn\'t spend.'
  ],
  content: ['auctionPeople'],
  categorySheet: 'auctionPeople',
  defaultRounds: 1,
  progressLabel: 'bid',
  options: [
    { key: 'teamSize', label: 'People per team', type: 'number', default: 5, min: 1, max: 25, help: 'For example 11 for a cricket team.' },
    { key: 'purse', label: 'Purse (coins each)', type: 'number', default: 1000, min: 100, max: 100000 },
    { key: 'step', label: 'Smallest raise (bid step)', type: 'select', default: 20, choices: [[5, '+5'], [10, '+10'], [20, '+20'], [50, '+50'], [100, '+100']] },
    { key: 'order', label: 'Who comes up next', type: 'select', default: 'random', choices: [['random', 'Random (the host can still queue someone)'], ['host', 'The host picks every lot']] }
  ],

  makeRound(ctx) {
    if (ctx.players.length < 2) return null;
    const pool = [];
    let row;
    while (pool.length < MAX_POOL && (row = ctx.draw('auctionPeople', { filter: r => String(r.name || '').trim() }))) pool.push(toItem(row));
    if (!pool.length) return null;
    return {
      data: {
        pool,
        size: clamp(num(ctx.options.teamSize, 5), 1, 25),
        purse: clamp(num(ctx.options.purse, 1000), 100, 100000),
        step: [5, 10, 20, 50, 100].includes(Number(ctx.options.step)) ? Number(ctx.options.step) : 20,
        order: ctx.options.order === 'host' ? 'host' : 'random',
        lotNo: 0,
        stage: 'next',
        stageAt: ctx.now()
      }
    };
  },

  // HOST, every second: take the highest new bid, run the hammer countdown and open the next lot.
  hostTick(ctx) {
    const d = ctx.data, pool = poolOf(d);
    if (!pool.length || d.done) return null;
    const now = ctx.now(), key = roundKey(ctx);
    const ids = ctx.players.map(p => p.id);

    if (d.stage === 'bid' && d.lot) {
      const lot = d.lot, item = pool[lot.i], step = stepOf(d);
      const lk = `${key}:${d.lotNo}`;
      const taken = accepted.get(lk);
      const cur = lot.cur && (!taken || lot.cur.amt >= taken.amt) ? lot.cur : (taken || lot.cur || null);

      let best = null;
      for (const id of ids) {
        if (teamOf(d, id).length >= d.size) continue;
        const b = parseBid(ctx.votes[id]);
        if (!b || b.lot !== d.lotNo || b.amt > leftOf(d, id)) continue;
        if (cur ? b.amt < cur.amt + step : b.amt < item.b) continue;
        if (!best || b.amt > best.amt || (b.amt === best.amt && b.t < best.t)) best = { by: id, amt: b.amt, t: b.t };
      }
      if (best) {
        accepted.set(lk, best);
        const log = listOf(lot.log);
        if (!log.length || log[log.length - 1].amt !== best.amt) log.push({ by: best.by, amt: best.amt });
        return { 'lot/cur': best, 'lot/log': log.slice(-12), 'lot/going': null };
      }

      const closeNow = (lot.close === 'unsold' && !cur) || (lot.going && now >= lot.going);
      if (!closeNow || closed.has(lk)) return null;
      closed.add(lk);
      const patch = { stage: 'sold', stageAt: now, lot: null, [`sold/${lot.i}`]: cur ? 1 : 2 };
      const last = { i: lot.i, lot: d.lotNo, log: listOf(lot.log) };
      if (cur) {
        last.w = cur.by;
        last.amt = cur.amt;
        patch[`teams/${cur.by}`] = [...teamOf(d, cur.by), { ...item, p: cur.amt }];
        patch[`spent/${cur.by}`] = spentOf(d, cur.by) + cur.amt;
      }
      patch.last = last;
      return patch;
    }

    if (d.stage === 'sold' && now - (d.stageAt || 0) < SOLD_MS) return null;
    const avail = pool.map((_, i) => i).filter(i => !isDone(d, i) && ids.some(id => canBuy(d, id, pool[i])));
    if (!avail.length) return d.stage === 'done' ? null : { done: true, doneAt: now, stage: 'done', nextPick: null };
    let i = d.nextPick != null && avail.includes(Number(d.nextPick)) ? Number(d.nextPick) : null;
    if (i == null) {
      if (d.order === 'host') return d.stage === 'wait' ? null : { stage: 'wait', stageAt: now, nextPick: null };
      i = avail[0];
    }
    const lotNo = (d.lotNo || 0) + 1, ok = `${key}:${lotNo}`;
    if (opened.has(ok)) return null;
    opened.add(ok);
    return { lotNo, lot: { i, at: now }, stage: 'bid', stageAt: now, nextPick: null };
  },

  eligible: () => [],
  ready: ctx => !!ctx.data.done && ctx.now() - (ctx.data.doneAt || 0) > 2500,

  renderPlay(ctx) {
    const d = ctx.data, pool = poolOf(d);
    if (!pool.length) return ctx.kit.waiting('Setting up the auction…');
    const myTeam = teamOf(d, ctx.uid);
    const leftN = pool.filter((_, i) => !isDone(d, i)).length;
    const head = `<div class="au-purse"><span class="pill">🪙 ${leftOf(d, ctx.uid)} coins left</span><span class="pill">👥 ${myTeam.length}/${d.size} bought</span><span class="pill">🔨 Lot ${d.lotNo || 0} · ${leftN} still to go</span></div>`;
    let body;
    if (d.stage === 'bid' && d.lot) body = lotHTML(ctx, d, pool[d.lot.i]);
    else if (d.stage === 'sold' && d.last) body = soldHTML(ctx, d, pool[d.last.i]);
    else if (d.stage === 'wait') body = ctx.isHost ? '<p class="commentary">👇 Pick who goes under the hammer next.</p>' : ctx.kit.waiting('The host is choosing who comes up next…');
    else if (d.stage === 'done') body = '<p class="commentary">🔨 The auction is over! Counting up the teams…</p>';
    else body = ctx.kit.waiting('First lot coming up…');
    const q = d.nextPick != null ? pool[Number(d.nextPick)] : null;
    const next = q && !isDone(d, Number(d.nextPick)) ? `<p class="tiny muted center">⏭ Up next: <strong>${esc(q.n)}</strong></p>` : '';
    return `${head}${body}${next}${ctx.isHost && d.stage !== 'done' ? pickerHTML(d, pool) : ''}${teamsHTML(ctx, d)}`;
  },

  bindPlay(ctx, el) {
    clearTimers();
    const d = ctx.data, pool = poolOf(d);

    // Little bump when the price changes.
    const price = el.querySelector('[data-au-price]');
    if (price) {
      const k = `${roundKey(ctx)}:${price.dataset.auPrice}`;
      if (shownPrice && shownPrice !== k && shownPrice.startsWith(`${roundKey(ctx)}:${d.lotNo}:`)) price.classList.add('bump');
      shownPrice = k;
    }

    // Going once… going twice… last call.
    const going = el.querySelector('[data-au-going]');
    if (going) {
      const at = Number(going.dataset.auGoing), has = going.dataset.auHas === '1';
      const tick = () => {
        const r = at - ctx.now();
        going.textContent = r > GOING_MS * 2 / 3 ? '🔨 Going once…' : r > GOING_MS / 3 ? '🔨 Going twice…' : r > 0 ? '🔨 Last call…' : (has ? '🔨 SOLD!' : '🔨 Unsold');
      };
      tick();
      const id = setInterval(tick, 200);
      timers.push(() => clearInterval(id));
    }

    if (d.stage === 'sold' && d.last?.w === ctx.uid) {
      const k = `${roundKey(ctx)}:${d.last.lot}`;
      if (!cheered.has(k)) { cheered.add(k); confetti(40); }
    }

    // Bidding: one step, a jump, or any typed amount.
    if (d.stage === 'bid' && d.lot) {
      const item = pool[d.lot.i], cur = d.lot.cur || null;
      const min = cur ? cur.amt + stepOf(d) : (item ? item.b : 0), max = leftOf(d, ctx.uid);
      const controls = () => el.querySelectorAll('[data-au-raise], [data-au-custom] button, [data-au-custom] input');
      const main = el.querySelector('.au-raise[data-au-raise]');
      const bid = amt => {
        controls().forEach(x => { x.disabled = true; });
        if (main) main.textContent = 'Bidding…';
        pending.set(`${roundKey(ctx)}:${d.lotNo}`, { amt, at: Date.now() });
        ctx.vote(`b${d.lotNo}:${amt}:${Math.round(ctx.now())}`);
        const id = setTimeout(() => {
          if (!main || !main.isConnected || main.textContent !== 'Bidding…') return;
          controls().forEach(x => { x.disabled = false; });
          main.textContent = `✋ Bid ${main.dataset.auRaise} 🪙`;
        }, PENDING_MS);
        timers.push(() => clearTimeout(id));
      };
      el.querySelectorAll('[data-au-raise]').forEach(b => b.addEventListener('click', () => bid(Number(b.dataset.auRaise))));
      const form = el.querySelector('[data-au-custom]');
      form?.addEventListener('submit', e => {
        e.preventDefault();
        const v = Math.round(Number(form.querySelector('input').value));
        if (!Number.isFinite(v) || v < min) { toast(`Bid at least ${min}.`, 'warn', 2000); return; }
        if (v > max) { toast(`You only have ${max} coins.`, 'warn', 2000); return; }
        bid(v);
      });
    }

    el.querySelector('[data-au-hammer]')?.addEventListener('click', e => {
      e.currentTarget.disabled = true;
      ctx.patch({ 'lot/going': ctx.now() + GOING_MS });
    });
    el.querySelector('[data-au-unsold]')?.addEventListener('click', e => {
      e.currentTarget.disabled = true;
      ctx.patch({ 'lot/close': 'unsold' });
    });

    const picker = el.querySelector('[data-au-picker]');
    if (picker) {
      picker.addEventListener('toggle', () => { pickerOpen = picker.open; });
      const f = picker.querySelector('input[name=auFilter]');
      const apply = () => {
        const q = f.value.trim().toLowerCase();
        picker.querySelectorAll('[data-au-pick]').forEach(b => { b.hidden = !!q && !b.dataset.text.includes(q); });
      };
      f.addEventListener('input', apply);
      apply();
      const queue = i => {
        ctx.patch({ nextPick: i });
        toast(`⏭ ${pool[i]?.n || 'They'} will come up next`, 'success', 2200);
      };
      picker.querySelectorAll('[data-au-pick]').forEach(b => b.addEventListener('click', () => queue(Number(b.dataset.auPick))));
      picker.querySelector('[data-au-random]')?.addEventListener('click', () => {
        const opts = [...picker.querySelectorAll('[data-au-pick]')];
        const b = opts[Math.floor(Math.random() * opts.length)];
        if (b) queue(Number(b.dataset.auPick));
      });
    }
  },

  reveal(ctx) {
    const d = ctx.data, purse = d.purse || 1000;
    const ids = [...new Set([...ctx.players.map(p => p.id), ...Object.keys(d.teams || {})])];
    const rows = ids.map(id => {
      const team = teamOf(d, id);
      const rating = ratingOf(team);
      const left = Math.max(0, leftOf(d, id));
      const bonus = Math.floor((left * 100) / purse);
      return { id, rating, left, bonus, pts: rating + bonus, n: team.length };
    }).sort((a, b) => b.pts - a.pts);
    const scores = Object.fromEntries(rows.filter(r => r.pts).map(r => [r.id, r.pts]));
    const top = rows[0];
    return {
      result: { rows, size: d.size, purse },
      scores,
      votesCast: 0,
      history: { emoji: '🔨', text: top?.pts ? `${ctx.name(top.id)}'s team won with ${top.pts} points` : 'Auction finished' }
    };
  },

  renderReveal(ctx) {
    const r = ctx.result || {}, d = ctx.data, rows = r.rows || [];
    const top = rows[0];
    const spot = top && top.pts
      ? `<div class="winner-spot pop">${avatarHTML(ctx.player(top.id), 'xl')}<h2>${esc(ctx.name(top.id))}'s team wins!</h2>
           <p class="muted">⭐ ${top.rating} rating + 🪙 ${top.bonus} for coins left = ${top.pts} points</p></div>`
      : '<p class="commentary">The auction is over.</p>';
    const list = `<ol class="leaderboard">${rows.map((x, i) => `
      <li class="lb-row ${i === 0 ? 'lb-first' : ''}"><span class="lb-rank">${i === 0 ? '🏆' : i + 1}</span>${avatarHTML(ctx.player(x.id), 'sm')}
        <span class="lb-name">${esc(ctx.name(x.id))} <small class="muted">· ${x.n}/${r.size} · ⭐ ${x.rating} + 🪙 ${x.bonus}</small></span>
        <span class="lb-score">+${x.pts}</span></li>`).join('')}</ol>`;
    return `${spot}${list}${teamsHTML(ctx, d)}
      <p class="tiny muted center">Score = the total Rating of your team + 1 point for every 1% of your purse left unspent.</p>`;
  },

  bindReveal() { clearTimers(); }
};
