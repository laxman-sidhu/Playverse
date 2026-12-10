// Auction: everyone gets the same purse and bids in secret to build a team of real-life stars or heroes
// (cricketers, actors, singers, footballers, superheroes…). One round is one complete auction.
// Each lot: everyone who can still buy places one secret bid. The highest bid wins and is paid from that
// player's purse; if two bids match, the earlier one wins. No bids means unsold.
// Final score: the total Rating of your team, plus 1 point for every 1% of your purse left unspent.
// People come from the "auctionPeople" sheet tab. The host's browser runs every lot (hostTick).
import { esc } from '../js/utils.js';
import { avatarHTML, confetti, toast } from '../js/ui.js';

const SOLD_MS = 4500;     // how long the "SOLD!" screen stays up
const MAX_POOL = 200;     // people loaded into one auction
const closed = new Set(), opened = new Set(), cheered = new Set();   // HOST guards / this tab's celebrations
let timers = [];
let pickerOpen = false;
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

// A bid vote: "b<lot>:<amount>:<time>" or "p<lot>:0:<time>" for a pass.
function parseBid(v) {
  const m = /^([bp])(\d+):(\d+):(\d+)$/.exec(String(v || ''));
  return m ? { pass: m[1] === 'p', lot: Number(m[2]), amt: m[1] === 'p' ? 0 : Number(m[3]), t: Number(m[4]) } : null;
}

const hue = s => [...String(s)].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7) % 360;
const initials = s => String(s || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0]).join('').toUpperCase() || '?';
function pic(item, size = '') {
  return `<span class="au-pic ${size}" style="--h:${hue(item.n)}"><b>${esc(initials(item.n))}</b>${item.img
    ? `<img src="${esc(item.img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>`;
}

function lotHTML(ctx, d, item) {
  if (!item || !d.lot) return '';
  const me = ctx.uid;
  const mine = parseBid(ctx.myVote);
  const myAct = mine && mine.lot === d.lotNo ? mine : null;
  const eligibleN = ctx.players.filter(p => canBuy(d, p.id, item)).length;
  const inN = listOf(d.lot.in).length;
  let action;
  if (myAct) {
    action = `<div class="locked-in">${myAct.pass ? '🙅 You passed on this one.' : `🔒 Your secret bid: <strong>${myAct.amt} 🪙</strong>`}</div>`;
  } else if (teamOf(d, me).length >= d.size) {
    action = '<p class="center muted">✅ Your team is full. Sit back and enjoy the bidding war!</p>';
  } else if (leftOf(d, me) < item.b) {
    action = `<p class="center muted">💸 Not enough coins for this one (base price ${item.b}).</p>`;
  } else {
    const max = leftOf(d, me), base = item.b;
    const quick = [...new Set([base, base + Math.max(5, Math.round(base * 0.25)), base * 2, max])]
      .filter(v => v >= base && v <= max).sort((a, b) => a - b);
    action = `
      <form class="au-bid" data-au-bid novalidate>
        <div class="au-bid-row">
          <input type="number" name="bid${d.lotNo}" min="${base}" max="${max}" step="1" inputmode="numeric" placeholder="Your bid (${base}–${max})" aria-label="Your bid">
          <button class="btn btn-primary">🔨 Bid</button>
        </div>
        <div class="au-quick">${quick.map(v => `<button type="button" class="btn btn-ghost btn-sm" data-au-amt="${v}">${v === max ? `All in · ${v}` : v}</button>`).join('')}
          <button type="button" class="btn btn-ghost btn-sm" data-au-pass>🙅 Pass</button></div>
        <p class="form-error center" data-au-err></p>
        <p class="tiny muted center">One secret bid per lot. The highest bid wins; if two bids match, the earlier one wins.</p>
      </form>`;
  }
  return `
    <div class="au-lot pop">
      ${pic(item, 'xl')}
      <h2>${esc(item.n)}</h2>
      <div class="au-stats">${item.role ? `<span>${esc(item.role)}</span>` : ''}${item.cat ? `<span>${esc(item.cat)}</span>` : ''}<span>⭐ ${item.r}</span><span>Base 🪙 ${item.b}</span></div>
      <p class="au-clock">⏱ <b data-au-until="${d.lot.endsAt}"></b>s · ${inN}/${eligibleN} in</p>
    </div>
    ${action}`;
}

function soldHTML(ctx, d, item) {
  const L = d.last || {};
  if (!item) return '';
  const bids = Object.entries(L.bids || {}).sort((a, b) => b[1] - a[1]);
  const head = L.w
    ? `<div class="au-lot sold pop">${pic(item, 'xl')}<h2>SOLD! 🔨</h2>
         <p><strong>${esc(item.n)}</strong> goes to <strong>${esc(ctx.name(L.w))}</strong> for <strong>${L.amt} 🪙</strong></p></div>`
    : `<div class="au-lot unsold pop">${pic(item, 'xl')}<h2>Unsold</h2><p class="muted">Nobody bid on ${esc(item.n)}.</p></div>`;
  const list = bids.length
    ? `<ul class="au-bids">${bids.map(([id, a]) => `<li class="${id === L.w ? 'win' : ''}">${avatarHTML(ctx.player(id), 'sm')}<span class="au-name">${esc(ctx.name(id))}</span><em>${a < 0 ? 'passed' : `${a} 🪙`}</em></li>`).join('')}</ul>`
    : '';
  return head + list;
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
  short: 'Same purse, secret bids. Build the best team of cricketers, film stars or superheroes!',
  description: 'Everyone gets the same purse of coins. Stars and heroes come up one at a time and everyone bids in secret. Spend wisely: the strongest team wins.',
  category: 'Party',
  players: '2+',
  minPlayers: 2,
  duration: '15–40 min',
  accent: '#c2410c',
  featured: true,
  rules: [
    'Everyone starts with the same purse of coins. The host picks the purse, the team size and the categories (only Cricketers makes it a cricket auction).',
    'One person comes up at a time, with their picture, role, rating and base price. Everyone who can still buy places one secret bid, at least the base price.',
    'The highest bid wins and pays from their purse. If two bids match, the earlier one wins. If nobody bids, the person goes unsold.',
    'Every team is shown to everyone as the auction goes on. People come up at random, but the host can queue anyone to come up next.',
    'Final score: the total Rating of your team, plus 1 point for every 1% of your purse you didn\'t spend.'
  ],
  content: ['auctionPeople'],
  categorySheet: 'auctionPeople',
  defaultRounds: 1,
  progressLabel: 'bid',
  options: [
    { key: 'teamSize', label: 'People per team', type: 'number', default: 5, min: 1, max: 25, help: 'For example 11 for a cricket team.' },
    { key: 'purse', label: 'Purse (coins each)', type: 'number', default: 1000, min: 100, max: 100000 },
    { key: 'bidTime', label: 'Time to bid', type: 'select', default: 20, choices: [[15, '15 seconds'], [20, '20 seconds'], [30, '30 seconds'], [45, '45 seconds']] },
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
        bidTime: [15, 20, 30, 45].includes(Number(ctx.options.bidTime)) ? Number(ctx.options.bidTime) : 20,
        order: ctx.options.order === 'host' ? 'host' : 'random',
        lotNo: 0,
        stage: 'next',
        stageAt: ctx.now()
      }
    };
  },

  // HOST, every second: open the next lot, collect the secret bids and close the lot.
  hostTick(ctx) {
    const d = ctx.data, pool = poolOf(d);
    if (!pool.length || d.done) return null;
    const now = ctx.now(), key = roundKey(ctx);
    const ids = ctx.players.map(p => p.id);

    if (d.stage === 'bid' && d.lot) {
      const item = pool[d.lot.i];
      const eligible = ids.filter(id => canBuy(d, id, item));
      const acts = {};
      for (const id of eligible) {
        const b = parseBid(ctx.votes[id]);
        if (b && b.lot === d.lotNo) acts[id] = b;
      }
      const everyone = eligible.every(id => acts[id]);
      if (eligible.length && !everyone && now < d.lot.endsAt) {
        const acted = Object.keys(acts).sort().join(',');
        return acted !== listOf(d.lot.in).slice().sort().join(',') ? { 'lot/in': Object.keys(acts) } : null;
      }
      const ck = `${key}:${d.lotNo}`;
      if (closed.has(ck)) return null;
      closed.add(ck);
      const bids = Object.entries(acts)
        .filter(([id, b]) => !b.pass && b.amt >= item.b && b.amt <= leftOf(d, id))
        .sort((a, b) => b[1].amt - a[1].amt || a[1].t - b[1].t);
      const last = { i: d.lot.i, lot: d.lotNo, bids: Object.fromEntries(Object.entries(acts).map(([id, b]) => [id, b.pass ? -1 : b.amt])) };
      const patch = { stage: 'sold', stageAt: now, lot: null, [`sold/${d.lot.i}`]: bids.length ? 1 : 2 };
      if (bids.length) {
        const [id, b] = bids[0];
        last.w = id;
        last.amt = b.amt;
        patch[`teams/${id}`] = [...teamOf(d, id), { ...item, p: b.amt }];
        patch[`spent/${id}`] = spentOf(d, id) + b.amt;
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
    return { lotNo, lot: { i, at: now, endsAt: now + (d.bidTime || 20) * 1000 }, stage: 'bid', stageAt: now, nextPick: null };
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

    el.querySelectorAll('[data-au-until]').forEach(t => {
      const at = Number(t.dataset.auUntil);
      const tick = () => {
        const s = Math.max(0, Math.ceil((at - ctx.now()) / 1000));
        t.textContent = s;
        t.parentElement?.classList.toggle('urgent', s <= 5);
      };
      tick();
      const id = setInterval(tick, 250);
      timers.push(() => clearInterval(id));
    });

    if (d.stage === 'sold' && d.last?.w === ctx.uid) {
      const k = `${roundKey(ctx)}:${d.last.lot}`;
      if (!cheered.has(k)) { cheered.add(k); confetti(40); }
    }

    const form = el.querySelector('[data-au-bid]');
    if (form && d.lot) {
      const item = pool[d.lot.i];
      const input = form.querySelector('input[type=number]');
      const err = form.querySelector('[data-au-err]');
      const max = leftOf(d, ctx.uid);
      const send = (amt, pass) => {
        form.querySelectorAll('button, input').forEach(x => { x.disabled = true; });
        ctx.vote(`${pass ? 'p' : 'b'}${d.lotNo}:${pass ? 0 : amt}:${Math.round(ctx.now())}`);
      };
      form.addEventListener('submit', e => {
        e.preventDefault();
        const v = Math.round(Number(input.value));
        if (!Number.isFinite(v) || v < item.b) { err.textContent = `Bid at least ${item.b}.`; return; }
        if (v > max) { err.textContent = `You only have ${max} coins.`; return; }
        send(v, false);
      });
      input.addEventListener('input', () => { err.textContent = ''; });
      form.querySelectorAll('[data-au-amt]').forEach(b => b.addEventListener('click', () => { input.value = b.dataset.auAmt; input.focus(); }));
      form.querySelector('[data-au-pass]')?.addEventListener('click', () => send(0, true));
    }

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
