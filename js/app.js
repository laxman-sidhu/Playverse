// Playverse app: routes, pages, create/join flows, the room lobby and the
// wiring between rooms (room.js) and the game engine (games.js).
import { CONFIG } from './config.js';
import { db } from './database.js';
import { ensureUser } from './auth.js';
import { route, go, startRouter, onLeave } from './navigation.js';
import { $, esc, copyText, friendlyError, isRoomCode, pick } from './utils.js';
import { initUI, toast, banner, confirmDialog, playerCard, loadingHTML, errorHTML, leaderboardHTML } from './ui.js';
import { mountProfileForm, buildAvatar, CONSENT } from './player.js';
import { createRoom, joinRoom, peekRoom, existingMembership, resumeRoom, inviteLink, ROOM_ERRORS } from './room.js';
import { GAMES, getGame, GAME_CATEGORIES, GameRunner, startGame, statsHTML, optionDefaults } from './games.js';
import { loadSheet, categoriesOf } from './data.js';
import { qrSVG } from './qr.js';

const L = CONFIG.limits;
const main = () => $('#main');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

let session = null;        // current RoomSession
let runner = null;         // current GameRunner
let offRoom = null;        // unsubscribe from session events
let currentView = null;    // 'lobby' | 'game' | 'ended'
let lastCleanup = null;    // result of the host's cleanup request
let carouselStop = null;   // stops the home carousel animation
const lobbyKeys = {};
const catCache = {};
const catError = {};
const catLoading = new Set();

function bindRetry(fn) { main().querySelector('[data-retry]')?.addEventListener('click', fn); }

// ═════════════ Content pages ═════════════

// Card photos are free to use under the Unsplash License.
const photo = id => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&h=500&q=70`;
const IMAGES = {
  'code-breaker': photo('photo-1682637272584-4367fa649f74'),
  'auction': photo('photo-1773047746914-1ddadcf5e3f8'),
  'dots-boxes': photo('photo-1551198581-aec5c1556d7c'),
  'connect-four': photo('photo-1610232826230-e5e6c6a1efef'),
  'battleship': photo('photo-1717713355296-66797ec58049'),
  'most-likely': photo('photo-1517457373958-b7bdd4587205'),
  'funny-answer': photo('photo-1543807535-eceef0bc6599'),
  'wheel': photo('photo-1741286558037-c45175d5f7d7'),
  'movie-battle': photo('photo-1738708387940-ff9b5f673c29'),
  'truth-dare': photo('flagged/photo-1569660987730-3323d8d01e1b'),
  'guess-friend': photo('photo-1475483768296-6163e08872a1'),
  'roast-compliment': photo('photo-1504846158394-5251e668cc44'),
  'this-or-that': photo('photo-1429743305873-d4065c15f93e'),
  'impostor': photo('photo-1598868116734-e99ebd8fc926'),
  'name-place': photo('photo-1769162019571-8092c59573ca'),
  'bingo': photo('photo-1747623481210-1a8e1a6719d7'),
  'never-have-i-ever': photo('photo-1765991736112-947360518547'),
  'raja-rani': photo('photo-1457694716743-eb419114c894'),
  'caption-this': photo('photo-1466921583968-f07aa80c526e'),
  'draw-guess': photo('photo-1612878010854-1250dfc5000a'),
  'build-story': photo('photo-1560091549-c6c2e6fdce59'),
  'kbc': photo('photo-1665789318391-6057c533005e')
};

const gameCard = g => `
  <article class="game-card" style="--accent:${g.accent}">
    <a class="game-thumb" href="#/create/${g.id}" aria-hidden="true" tabindex="-1">
      <span class="thumb-fallback">${g.emoji}</span>
      ${IMAGES[g.id] ? `<img src="${IMAGES[g.id]}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}
      <span class="thumb-chip">${g.emoji} ${esc(g.category)}</span>
    </a>
    <div class="game-body">
      <h3>${esc(g.title)}</h3>
      <p>${esc(g.short)}</p>
      <div class="game-meta"><span>👥 ${esc(g.players)}</span><span>⏱ ${esc(g.duration)}</span></div>
      <a class="btn btn-primary btn-block" href="#/create/${g.id}">Play</a>
    </div>
  </article>`;

const STEPS = [
  ['🏠', 'Create a room', 'Pick a game and a nickname. You become the host.'],
  ['🔗', 'Invite friends', 'Share the link, the 6-letter code or the QR code.'],
  ['🎮', 'Play together', 'Everyone sees the same screen in real time. Vote, guess and react.'],
  ['🏆', 'Crown a winner', 'See the results, then rematch or switch games.']
];
const stepsHTML = () => `<div class="steps">${STEPS.map(([e, t, d], i) =>
  `<div class="step card"><span class="step-num">${i + 1}</span><span class="step-emoji">${e}</span><h3>${t}</h3><p>${d}</p></div>`).join('')}</div>`;

// A little "live room" scene: a phone with a room in progress, orbiting game emojis
// and pop-up moments. Purely decorative.
const heroArt = () => {
  const orbit = ['🎡', '🗳️', '🎬', '😈', '🕵️', '🔥', '🤣', '🍿', '🔤', '🎱', '🙊', '👑'];
  return `
  <div class="hero-stage">
    <div class="orbit">${orbit.map((e, i) => `<span style="--i:${i};--n:${orbit.length}"><b>${e}</b></span>`).join('')}</div>
    <div class="phone">
      <div class="phone-top"><span class="live-dot"></span><span>Room <b>PLAY42</b></span><span class="phone-count">4 players</span></div>
      <div class="phone-avatars">${[['🦊', 'Laxi'], ['🐼', 'Sidhu'], ['🐸', 'Lucy'], ['🦄', 'Sam']].map(([e, n], i) =>
        `<span class="pa" style="--i:${i}"><span class="avatar avatar-sm">${e}</span><small>${n}</small></span>`).join('')}</div>
      <p class="tiny muted">Round 3 of 10 · Who's More Likely To?</p>
      <h3>Who would accidentally become famous?</h3>
      <div class="result-bars">${[['🦊', 'Laxi', 62], ['🐼', 'Sidhu', 25], ['🐸', 'Lucy', 13]].map(([e, n, p], i) => `
        <div class="result-row ${i === 0 ? 'top' : ''}" style="--pct:${p}%;--i:${i}">
          <div class="result-label"><span class="avatar avatar-sm">${e}</span><span>${n}</span></div>
          <div class="result-track"><div class="result-fill"></div></div>
          <div class="result-num">${p}%</div>
        </div>`).join('')}</div>
      <div class="phone-reacts">${['😂', '🔥', '❤️', '💀', '😂'].map((e, i) => `<span style="--i:${i}">${e}</span>`).join('')}</div>
    </div>
    <div class="hero-pop pop-a">👋 Sam joined</div>
    <div class="hero-pop pop-b">🏆 Laxi takes the round!</div>
  </div>`;
};

// ── Home carousel ───────────────────────────────────────────
function carouselHTML(list) {
  if (!list.length) return '<p class="muted center">No games in this category yet.</p>';
  const loop = list.length >= 3;
  const cards = list.map(gameCard).join('');
  return `
    <div class="carousel ${loop ? 'is-loop' : 'is-static'}" data-carousel>
      <div class="carousel-track">${cards}${loop ? `<div class="carousel-dup" inert aria-hidden="true">${cards}</div>` : ''}</div>
    </div>`;
}

// Continuous right-to-left drift that keeps running on hover.
// Dragging (mouse), swiping (touch), sideways scrolling or tabbing into it
// hands control to the visitor; the drift resumes a moment after they stop.
function startCarousel(el) {
  carouselStop?.();
  carouselStop = null;
  if (!el || !el.classList.contains('is-loop') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const first = el.querySelector('.carousel-track > .game-card');
  const dup = el.querySelector('.carousel-dup > .game-card');
  if (!first || !dup) return;
  const speed = 40; // pixels per second
  const loopAt = () => dup.offsetLeft - first.offsetLeft;
  let pos = el.scrollLeft, paused = false, resumeTimer = null, last = performance.now(), raf = 0;
  let drag = null, moved = false;

  const wrap = v => {
    const L = loopAt();
    if (L <= 0) return v;
    while (v >= L) v -= L;
    while (v < 0) v += L;
    return v;
  };
  const frame = now => {
    const dt = Math.min(64, now - last);
    last = now;
    if (!paused && !document.hidden) {
      pos = wrap(pos + (speed * dt) / 1000);
      el.scrollLeft = pos;
    }
    raf = requestAnimationFrame(frame);
  };
  const pause = () => { paused = true; clearTimeout(resumeTimer); };
  const resume = (ms = 2500) => {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => { pos = wrap(el.scrollLeft); el.scrollLeft = pos; paused = false; }, ms);
  };

  const onDown = e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    pause();
    drag = { x: e.clientX, left: el.scrollLeft };
    moved = false;
  };
  const onMove = e => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!moved && Math.abs(dx) < 6) return;
    moved = true;
    el.classList.add('dragging');
    let next = drag.left - dx;
    const L = loopAt();
    if (L > 0 && next < 0) { next += L; drag.left += L; }
    if (L > 0 && next >= L) { next -= L; drag.left -= L; }
    el.scrollLeft = next;
  };
  const onUp = () => {
    if (!drag) return;
    drag = null;
    el.classList.remove('dragging');
    resume();
  };
  const onClick = e => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } };
  const onWheel = e => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { pause(); resume(); } };

  // [target, event, handler, capture, passive]
  const listeners = [
    [el, 'pointerdown', onDown],
    [window, 'pointermove', onMove],
    [window, 'pointerup', onUp],
    [window, 'pointercancel', onUp],
    [el, 'click', onClick, true],
    [el, 'dragstart', e => e.preventDefault()],
    [el, 'touchstart', pause, false, true],
    [el, 'touchend', () => resume(), false, true],
    [el, 'wheel', onWheel, false, true],
    [el, 'focusin', pause],
    [el, 'focusout', () => resume(300)]
  ];
  listeners.forEach(([t, ev, fn, capture = false, passive = false]) => t.addEventListener(ev, fn, { capture, passive }));
  raf = requestAnimationFrame(frame);
  carouselStop = () => {
    cancelAnimationFrame(raf);
    clearTimeout(resumeTimer);
    listeners.forEach(([t, ev, fn, capture = false]) => t.removeEventListener(ev, fn, { capture }));
  };
}

function renderHome() {
  const cats = [{ id: '', emoji: '✨', text: 'Every game' }, ...GAME_CATEGORIES];
  
  main().innerHTML = `
    <section class="hero-full" data-hero>
      <div class="hero-bg" aria-hidden="true"><i class="hero-grid"></i><i class="blob b1"></i><i class="blob b2"></i><i class="blob b3"></i><i class="hero-spot"></i></div>
      <div class="hero-inner">
        <div class="hero-text">
          <span class="eyebrow"><span class="live-dot"></span> Free party games for your group</span>
          <h1>
            <span class="h-line" style="--d:0">Your friends.</span>
            <span class="h-line" style="--d:1"><span class="grad-wrap"><span class="grad">Your chaos.</span></span></span>
            <span class="h-line" style="--d:2">Your game.</span>
          </h1>
          <p class="lead">Bring your friends together for ridiculous questions, unexpected challenges, and unforgettable game nights.</p>
          <div class="hero-cta">
            <button type="button" class="btn btn-primary btn-lg" data-scroll-games>Explore Games</button>
            <a class="btn btn-accent btn-lg" href="#/create">Create Room</a>
            <a class="btn btn-ghost btn-lg" href="#/join">Join Room</a>
          </div>
          <ul class="hero-facts"><li>🎮 ${GAMES.length} games</li><li>🙅 No sign-up</li><li>📱 Works on phones</li></ul>
        </div>
        <div class="hero-art" aria-hidden="true">${heroArt()}</div>
      </div>
      
    </section>

    <section class="section home-games" data-home-games>
      <div class="section-head"><h2>Game categories</h2><a href="#/games">See all →</a></div>
      <div class="cat-grid home-cats" role="group" aria-label="Filter games by category">
        ${cats.map(c => `
          <button type="button" class="cat-card" data-filter="${c.id}" aria-pressed="${c.id === ''}">
            <span>${c.emoji}</span><strong>${c.id || 'All'}</strong><small>${c.text}</small>
          </button>`).join('')}
      </div>
      <div data-carousel-box></div>
    </section>

    <section class="section">
      <div class="section-head"><h2>How to play</h2><a href="#/how">Game rules →</a></div>
      ${stepsHTML()}
    </section>

    <section class="section about-strip card">
      <h2>About Playverse</h2>
      <p>Playverse is a free party-game website for friends, whether you're on a couch together or on a video call. No accounts, no ads and no downloads. Just a room code and a lot of chaos.</p>
      <a class="btn btn-ghost" href="#/about">Privacy and how it works</a>
    </section>`;

  const box = $('[data-carousel-box]');
  const show = cat => {
    box.innerHTML = carouselHTML(cat ? GAMES.filter(g => g.category === cat) : GAMES);
    startCarousel(box.querySelector('[data-carousel]'));
  };
  show('');

  main().querySelector('.home-cats').addEventListener('click', e => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    main().querySelectorAll('.home-cats [data-filter]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    show(b.dataset.filter);
  });
  main().querySelectorAll('[data-scroll-games]').forEach(b =>
    b.addEventListener('click', () => $('[data-home-games]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })));

  // Soft spotlight that follows the mouse across the hero.
  const hero = main().querySelector('[data-hero]');
  let spotRaf = 0;
  hero.addEventListener('pointermove', e => {
    if (spotRaf || e.pointerType !== 'mouse') return;
    spotRaf = requestAnimationFrame(() => {
      spotRaf = 0;
      const r = hero.getBoundingClientRect();
      hero.style.setProperty('--mx', `${e.clientX - r.left}px`);
      hero.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  });

  onLeave(() => { carouselStop?.(); carouselStop = null; });
}

function renderGames(cat) {
  const valid = GAME_CATEGORIES.some(c => c.id === cat) ? cat : '';
  const list = valid ? GAMES.filter(g => g.category === valid) : GAMES;
  main().innerHTML = `
    <section class="section page-head">
      <h1>Games</h1>
      <p class="lead">Pick a game, create a room and send the code to your friends.</p>
      <div class="chip-row filter-row">
        <a class="chip-toggle" aria-pressed="${!valid}" href="#/games">All</a>
        ${GAME_CATEGORIES.map(c => `<a class="chip-toggle" aria-pressed="${valid === c.id}" href="#/games/${c.id}">${c.emoji} ${c.id}</a>`).join('')}
      </div>
      <div class="game-grid">${list.map(gameCard).join('') || '<p class="muted">No games in this category yet.</p>'}</div>
    </section>`;
}

function renderHow() {
  main().innerHTML = `
    <section class="section page-head">
      <h1>How to Play</h1>
      <p class="lead lead-full">Every game works the same way: one person hosts, everyone else joins with a code.</p>
      ${stepsHTML()}
    </section>
    <section class="section">
      <h2>Good to know</h2>
      <ul class="tips card">
        <li>👑 Only the host can change settings, start the game, move to the next round or end the room.</li>
        <li>⏩ Each round moves on by itself as soon as the last player answers. You can see who's done and who's still thinking.</li>
        <li>🚪 If someone is taking too long or lost their connection, the host can remove them. They can rejoin with the code.</li>
        <li>📶 Lost connection? Just reopen the link and you'll slot back in. If the host disappears for a while, another player becomes host automatically.</li>
        <li>📷 Photos are optional. Emoji avatars work everywhere, and you can use any emoji you like.</li>
        <li>🔊 Timed rounds tick during the last five seconds. Tap the speaker button in a game to mute.</li>
        <li>😂 Tap the reaction buttons any time. Keep it playful and kind, so everyone is in on the joke.</li>
      </ul>
    </section>
    <section class="section">
      <h2>Game rules</h2>
      <div class="rules-grid">${GAMES.map(g => `
        <article class="card rule-card" style="--accent:${g.accent}">
          <h3><span>${g.emoji}</span> ${esc(g.title)}</h3>
          <p class="muted">${esc(g.description)}</p>
          <ol>${(g.rules || []).map(r => `<li>${esc(r)}</li>`).join('')}</ol>
          <p class="tiny muted rule-meta">👥 ${esc(g.players)} · ⏱ ${esc(g.duration)}</p>
          <a class="btn btn-primary btn-sm" href="#/create/${g.id}">Play ${esc(g.title)}</a>
        </article>`).join('')}</div>
    </section>`;
}

function renderAbout() {
  main().innerHTML = `
    <section class="section page-head about-page">
      <h1>About Playverse</h1>
      <p class="lead">Playverse is a free party-game website. Create a room, invite your friends with a code, and play together in real time, whether you're on the same couch or on a video call.</p>

      <h2>No accounts</h2>
      <p>You don't need to sign up. When you play, your browser gets a temporary player ID. There's no email, password or phone number involved, and clearing your browser data simply gives you a new ID.</p>

      <h2>Photos and privacy</h2>
      <p>${esc(CONSENT)}</p>
      <p>Photos are resized to 400 × 400 in your browser before they're uploaded, and they're stored in a folder for your room only. When the host ends the room, Playverse asks for them to be deleted, and abandoned rooms are cleaned up automatically with a 24-hour target. Deletion can occasionally be delayed, and it's retried until it succeeds. Playverse never builds a photo gallery, never reuses photos in other rooms and never uses them for advertising.</p>

      <h2>Fair play</h2>
      <p>Each game is run by the host's device. It's a party, not a tournament, so please play fair and don't cheat. 😉</p>
    </section>`;
}

function renderNotFound() {
  main().innerHTML = errorHTML("That page doesn't exist.", { title: 'Lost in the Playverse 🙃', retryLabel: '' });
}

// ═════════════ Create & join ═════════════

function renderCreate(gameId) {
  let chosen = GAMES.find(g => g.id === gameId) || getGame('most-likely');
  main().innerHTML = `
    <section class="narrow">
      <div class="join-head" data-head></div>
      <label class="field"><span>Game</span>
        <select data-pick-game>${GAMES.map(g => `<option value="${g.id}" ${g.id === chosen.id ? 'selected' : ''}>${g.emoji} ${esc(g.title)}</option>`).join('')}</select>
      </label>
      <div data-form></div>
    </section>`;
  const head = () => {
    $('[data-head]').innerHTML = `<span class="game-emoji big">${chosen.emoji}</span><div><p class="muted tiny">Create a room for</p><h1>${esc(chosen.title)}</h1><p class="muted">${esc(chosen.short)}</p></div>`;
  };
  head();
  $('[data-pick-game]').addEventListener('change', e => {
    chosen = getGame(e.target.value);
    history.replaceState(null, '', `#/create/${chosen.id}`);
    head();
  });

  mountProfileForm($('[data-form]'), {
    submitLabel: 'Create room',
    onSubmit: async f => {
      const code = await createRoom(chosen.id, { totalRounds: chosen.defaultRounds });
      const uid = await ensureUser();
      const avatar = await buildAvatar(f, code, uid);
      await teardownRoom();
      session = await joinRoom(code, { nickname: f.nickname, avatar });
      go(`/room/${code}`);
    }
  });
}

async function renderJoin(rawCode) {
  const code = String(rawCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (!code) {
    main().innerHTML = `
      <section class="narrow">
        <form class="card join-code" data-code-form>
          <h1>Join a room</h1>
          <p class="muted">Enter the 6-character code your friend shared.</p>
          <input class="code-input" name="code" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD12" aria-label="Room code" required>
          <p class="form-error" data-error></p>
          <button class="btn btn-primary btn-lg btn-block">Continue</button>
          <p class="tiny muted center">Hosting instead? <a href="#/create">Create a room</a></p>
        </form>
      </section>`;
    const form = $('[data-code-form]');
    form.code.addEventListener('input', () => { form.code.value = form.code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    form.code.focus();
    form.addEventListener('submit', e => {
      e.preventDefault();
      const c = form.code.value;
      if (!isRoomCode(c)) { $('[data-error]').textContent = ROOM_ERRORS.invalid; return; }
      go(`/join/${c}`);
    });
    return;
  }

  main().innerHTML = loadingHTML('Finding room…');
  try {
    if (!isRoomCode(code)) throw new Error(ROOM_ERRORS.invalid);
    const m = await existingMembership(code);
    if (m) return go(`/room/${code}`);

    const peek = await peekRoom(code);
    if (!peek.ok) {
      main().innerHTML = errorHTML(ROOM_ERRORS[peek.reason], { title: 'Room not available', retryLabel: 'Try another code' });
      bindRetry(() => go('/join'));
      return;
    }

    const mod = getGame(peek.info.gameId);
    main().innerHTML = `
      <section class="narrow">
        <div class="join-head"><span class="game-emoji big">${mod.emoji}</span><div><p class="muted tiny">You're invited to play</p><h1>${esc(mod.title)}</h1></div></div>
        <div data-form></div>
      </section>`;
    mountProfileForm($('[data-form]'), {
      roomCode: code,
      submitLabel: 'Join room',
      onSubmit: async f => {
        const uid = await ensureUser();
        const avatar = await buildAvatar(f, code, uid);
        await teardownRoom();
        session = await joinRoom(code, { nickname: f.nickname, avatar });
        go(`/room/${code}`);
      }
    });
  } catch (e) {
    main().innerHTML = errorHTML(friendlyError(e));
    bindRetry(() => renderJoin(code));
  }
}

// ═════════════ Room ═════════════

async function teardownRoom() {
  runner?.destroy();
  runner = null;
  currentView = null;
  offRoom?.();
  offRoom = null;
  const s = session;
  session = null;
  lastCleanup = null;
  banner(null);
  if (s) await s.detach();
}

async function renderRoom(rawCode) {
  const code = String(rawCode || '').toUpperCase();
  if (!isRoomCode(code)) return go('/join');
  main().innerHTML = loadingHTML('Entering room…');

  try {
    if (!session || session.code !== code) {
      await teardownRoom();
      const m = await existingMembership(code);
      if (!m) return go(`/join/${code}`);
      session = resumeRoom(code, m.uid);
    }
  } catch (e) {
    main().innerHTML = errorHTML(friendlyError(e));
    bindRetry(() => renderRoom(code));
    return;
  }

  const s = session;
  runner?.destroy();
  runner = null;
  currentView = null;

  main().innerHTML = `
    <section class="room">
      <div class="room-header">
        <button class="room-code" data-copy-link title="Copy invite link"><span class="tiny muted">Room</span><strong>${esc(code)}</strong><span aria-hidden="true">📋</span></button>
        <span class="room-game" data-room-game></span>
        <span class="conn-dot" data-conn title="Connected"></span>
        <button class="btn btn-ghost btn-sm" data-leave>Leave</button>
      </div>
      <div data-room-body>${loadingHTML('Syncing with friends…')}</div>
    </section>`;
  bindRoom(main().querySelector('.room'));

  offRoom?.();
  offRoom = s.on(onRoomEvent);
  s.start();
  renderRoomState();

  onLeave(async next => {
    if (next.name === 'room' && String(next.params[0] || '').toUpperCase() === code) return;
    await teardownRoom();
  });
}

function onRoomEvent(type, data, s) {
  if (s !== session) return;
  switch (type) {
    case 'info':
    case 'settings':
    case 'players':
      renderRoomState();
      break;
    case 'joined':
      if (data && data.id !== s.uid) toast(`👋 ${data.nickname} joined`);
      break;
    case 'left':
      toast(`${data.nickname} left the room`);
      break;
    case 'hostChanged':
      toast(data.hostId === s.uid ? '👑 You are now the host.' : `👑 ${data.name} is now the host.`, 'info', 4500);
      break;
    case 'connection':
      banner(data ? null : "Connection lost. Reconnecting… Your actions will sync when you're back online.", { type: 'warn' });
      updateRoomHeader();
      break;
    case 'removed':
      handleRemoved(s.code);
      break;
    case 'gone':
      teardownRoom().then(() => {
        main().innerHTML = errorHTML('This room no longer exists.', { title: 'Room closed', retryLabel: 'Create a new room' });
        bindRetry(() => go('/create'));
      });
      break;
    case 'error':
      banner(friendlyError(data), { type: 'error', actionLabel: 'Reload', onAction: () => location.reload() });
      break;
  }
}

async function handleRemoved(code) {
  await teardownRoom();
  main().innerHTML = errorHTML('The host removed you from this room, or you were offline for a while. You can rejoin with the same code.', {
    title: 'You left the room', retryLabel: 'Rejoin'
  });
  bindRetry(() => go(`/join/${code}`));
}

function updateRoomHeader() {
  const s = session;
  if (!s?.info) return;
  const g = getGame(s.info.gameId);
  const el = $('[data-room-game]');
  if (el) el.textContent = `${g.emoji} ${g.title}`;
  const dot = $('[data-conn]');
  if (dot) {
    dot.classList.toggle('off', !s.connected);
    dot.title = s.connected ? 'Connected' : 'Reconnecting…';
  }
}

function renderRoomState() {
  const s = session;
  if (!s || !s.info) return;
  const body = $('[data-room-body]');
  if (!body) return;
  updateRoomHeader();

  const st = s.status;
  if (st === 'ended') {
    if (currentView !== 'ended') {
      runner?.destroy();
      runner = null;
      renderEnded();
    }
    return;
  }
  if (!s.me) return;   // our player record hasn't synced yet

  if (st === 'waiting') {
    if (runner) { runner.destroy(); runner = null; }
    renderLobby();
    return;
  }

  // playing / finished
  const gid = s.info.gameId;
  if (currentView !== 'game' || !runner || runner.gameId !== gid) {
    runner?.destroy();
    currentView = 'game';
    body.innerHTML = '<div data-game></div>';
    runner = new GameRunner(s, getGame(gid), body.firstElementChild, { onEndRoom: endRoomFlow });
    runner.start();
  } else {
    runner.refresh();
  }
}

// ── Lobby ───────────────────────────────────────────────────
function setPart(sel, key, html) {
  const el = $(sel);
  if (!el || lobbyKeys[sel] === key) return;
  lobbyKeys[sel] = key;
  el.innerHTML = html;
}

function renderLobby() {
  const s = session;
  const body = $('[data-room-body]');
  if (currentView !== 'lobby') {
    currentView = 'lobby';
    for (const k of Object.keys(lobbyKeys)) delete lobbyKeys[k];
    body.innerHTML = `
      <div class="lobby">
        <div class="lobby-main">
          <div class="card invite-card" data-invite-box></div>
          <div class="card">
            <div class="row between wrap"><h3 data-pcount>Players</h3><div class="row" data-me-box></div></div>
            <div class="player-list" data-players-box></div>
          </div>
        </div>
        <aside class="lobby-side">
          <div class="card" data-settings-box></div>
          <div class="card start-card" data-start-box></div>
        </aside>
      </div>`;
  }

  const mod = getGame(s.info.gameId);
  const max = s.settings.maxPlayers || L.maxPlayers;
  const list = s.playerList();
  const active = s.activePlayers();
  const sheet = mod.categorySheet;
  if (sheet && !catCache[sheet] && !catError[sheet] && !catLoading.has(sheet)) loadCategories(sheet);

  setPart('[data-invite-box]', s.code, inviteHTML(s.code));
  setPart('[data-pcount]', String(active.length), `Players <span class="muted">(${active.length})</span>`);
  setPart('[data-players-box]',
    JSON.stringify([s.info.hostId, s.uid, list.map(p => [p.id, p.nickname, p.avatar, p.isReady, p.connected])]),
    list.map(p => playerCard(p, {
      hostId: s.info.hostId,
      meId: s.uid,
      right: s.isHost && p.id !== s.uid
        ? `<button class="kick-btn" data-kick="${esc(p.id)}" title="Remove from room" aria-label="Remove ${esc(p.nickname)}">✕</button>` : ''
    })).join(''));
  setPart('[data-me-box]', `${s.isHost}|${!!s.me?.isReady}`, meActionsHTML(s));
  setPart('[data-settings-box]',
    JSON.stringify([s.info.gameId, s.isHost, s.settings, sheet ? catCache[sheet] || null : null, sheet ? catError[sheet] || null : null]),
    settingsHTML(s, mod));
  setPart('[data-start-box]', JSON.stringify([s.isHost, s.info.gameId, active.map(p => [p.id, p.isReady])]), startHTML(s, mod));
}

async function loadCategories(sheet, refresh = false) {
  catLoading.add(sheet);
  delete catError[sheet];
  try { catCache[sheet] = categoriesOf((await loadSheet(sheet, { refresh })).rows); }
  catch (e) { delete catCache[sheet]; catError[sheet] = friendlyError(e); }
  catLoading.delete(sheet);
  if (currentView === 'lobby' && session) renderLobby();
}

function inviteHTML(code) {
  const link = inviteLink(code);
  const qr = qrSVG(link);
  return `
    <div class="invite">
      <div>
        <p class="muted tiny">Room code</p>
        <div class="big-code">${esc(code)}</div>
        <p class="tiny muted">Friends open the link or enter the code on <strong>Join Room</strong>.</p>
        <div class="row wrap">
          <button class="btn btn-primary btn-sm" data-copy-link>🔗 Copy invite link</button>
          <button class="btn btn-ghost btn-sm" data-copy-code>Copy code</button>
          ${navigator.share ? '<button class="btn btn-ghost btn-sm" data-share>📤 Share</button>' : ''}
        </div>
      </div>
      ${qr ? `<div class="qr-box">${qr}<span class="tiny muted">Scan to join</span></div>` : ''}
    </div>`;
}

const meActionsHTML = s => `
  ${s.isHost ? '' : `<button class="btn btn-sm ${s.me?.isReady ? 'btn-success' : 'btn-ghost'}" data-ready>${s.me?.isReady ? '✅ Ready' : "I'm ready"}</button>`}
  <button class="btn btn-ghost btn-sm" data-edit-profile>✏️ Edit me</button>`;

function optionField(o, v) {
  const help = o.help ? `<small class="tiny muted">${esc(o.help)}</small>` : '';
  switch (o.type) {
    case 'toggle':
      return `<label class="check"><input type="checkbox" data-opt="${o.key}" ${v ? 'checked' : ''}> ${esc(o.label)}</label>${help}`;
    case 'number':
      return `<label class="field"><span>${esc(o.label)}</span><input type="number" data-opt="${o.key}" min="${o.min ?? 0}" max="${o.max ?? 999}" value="${esc(v)}">${help}</label>`;
    case 'textarea':
      return `<label class="field"><span>${esc(o.label)}</span><textarea data-opt="${o.key}" rows="4" maxlength="1500" placeholder="${esc(o.placeholder || '')}">${esc(v || '')}</textarea>${help}</label>`;
    default:
      return `<label class="field"><span>${esc(o.label)}</span><select data-opt="${o.key}">${(o.choices || []).map(([val, lab]) =>
        `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>${help}</label>`;
  }
}

function optionText(o, v) {
  if (o.type === 'toggle') return v ? 'On' : 'Off';
  if (o.type === 'textarea') { const n = String(v || '').split(/\r?\n/).filter(x => x.trim()).length; return n ? `${n} custom` : 'None'; }
  if (o.type === 'number') return String(v);
  return (o.choices || []).find(([val]) => String(val) === String(v))?.[1] ?? String(v);
}

let catOpen = false;   // keeps the dropdown open while the host ticks several categories

function categoriesField(mod, selected) {
  const sheet = mod.categorySheet;
  const cats = catCache[sheet];
  const err = catError[sheet];
  let inner;
  if (err) inner = `<p class="tiny muted">Couldn't load categories: ${esc(err)} <button type="button" class="btn btn-ghost btn-sm" data-cat-retry>Retry</button></p>`;
  else if (!cats) inner = '<p class="tiny muted">Loading categories…</p>';
  else if (!cats.length) inner = "<p class=\"tiny muted\">This game's sheet tab has no values in its Category column, so every question is used.</p>";
  else {
    const chosen = selected.filter(c => cats.includes(c));
    const label = !chosen.length ? 'All categories'
      : chosen.length <= 2 ? chosen.join(', ')
      : `${chosen.slice(0, 2).join(', ')} +${chosen.length - 2}`;
    inner = `
      <details class="multi-select" ${catOpen ? 'open' : ''}>
        <summary><span class="ms-label">${esc(label)}</span><span class="ms-caret" aria-hidden="true">▾</span></summary>
        <div class="ms-panel" role="group" aria-label="Categories">
          <label class="ms-option ms-all"><input type="checkbox" data-cat-all ${chosen.length ? '' : 'checked'}> All categories</label>
          ${cats.map(c => `<label class="ms-option"><input type="checkbox" data-cat-check value="${esc(c)}" ${chosen.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
        </div>
      </details>`;
  }
  return `<div class="field"><span>Categories</span>${inner}</div>`;
}

function settingsHTML(s, mod) {
  const set = s.settings || {};
  const opts = { ...optionDefaults(mod), ...(set.gameOptions || {}) };
  const rounds = set.totalRounds || mod.defaultRounds || 10;
  const selected = set.categories || [];

  if (!s.isHost) {
    return `
      <h3>${mod.emoji} ${esc(mod.title)}</h3>
      <p class="muted">${esc(mod.short)}</p>
      <ul class="settings-summary">
        <li><span>Rounds</span><strong>${rounds}</strong></li>
        ${mod.categorySheet ? `<li><span>Categories</span><strong>${selected.length ? esc(selected.join(', ')) : 'All'}</strong></li>` : ''}
        ${(mod.options || []).map(o => `<li><span>${esc(o.label)}</span><strong>${esc(optionText(o, opts[o.key]))}</strong></li>`).join('')}
        ${set.modes?.chaos ? '<li><span>🌀 Chaos Mode</span><strong>On</strong></li>' : ''}
        ${set.modes?.rivalry ? '<li><span>🥊 Rivalry Mode</span><strong>On</strong></li>' : ''}
      </ul>
      <p class="tiny muted">Only the host can change settings.</p>`;
  }

  return `
    <h3>Game settings</h3>
    <div class="row">
      <select data-set="game" aria-label="Game">${GAMES.map(g => `<option value="${g.id}" ${g.id === mod.id ? 'selected' : ''}>${g.emoji} ${esc(g.title)}</option>`).join('')}</select>
      <button class="btn btn-ghost btn-sm" data-set="random" title="Random game">🎲</button>
    </div>
    <p class="tiny muted">${esc(mod.short)}</p>
    <label class="field"><span>Rounds</span><input type="number" min="1" max="${L.maxRounds}" value="${rounds}" data-set="rounds"></label>
    ${mod.categorySheet ? categoriesField(mod, selected) : ''}
    ${(mod.options || []).map(o => optionField(o, opts[o.key])).join('')}
    <fieldset class="field"><legend>Modes</legend>
      <label class="check"><input type="checkbox" data-mode="chaos" ${set.modes?.chaos ? 'checked' : ''}> 🌀 Chaos Mode <span class="tiny muted">surprise double-point rounds</span></label>
      <label class="check"><input type="checkbox" data-mode="rivalry" ${set.modes?.rivalry ? 'checked' : ''}> 🥊 Rivalry Mode <span class="tiny muted">top-two battle bar</span></label>
    </fieldset>`;
}

function startHTML(s, mod) {
  const active = s.activePlayers();
  const need = Math.max(0, mod.minPlayers - active.length);
  const ready = active.filter(p => p.isReady || p.id === s.info.hostId).length;
  if (s.isHost) {
    return `
      <button class="btn btn-primary btn-lg btn-block" data-start ${need ? 'disabled' : ''}>▶ Start ${esc(mod.title)}</button>
      <p class="tiny muted center">${need ? `Need ${need} more player${need > 1 ? 's' : ''} to start.` : `${ready}/${active.length} ready. You can start anytime.`}</p>
      <button class="btn btn-ghost btn-sm btn-block" data-end-room>End room</button>`;
  }
  return `
    <p class="center"><strong>Waiting for the host to start…</strong></p>
    <p class="tiny muted center">${ready}/${active.length} ready</p>`;
}

function bindRoom(el) {
  el.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b || !session || b.closest('[data-game]')) return;   // game screen buttons are handled by the game engine
    const s = session;
    try {
      if (b.matches('[data-copy-link]')) {
        const ok = await copyText(inviteLink(s.code));
        toast(ok ? 'Invite link copied!' : 'Copy failed. Share the code instead.', ok ? 'success' : 'warn');
      } else if (b.matches('[data-copy-code]')) {
        await copyText(s.code);
        toast('Room code copied!', 'success');
      } else if (b.matches('[data-share]')) {
        await navigator.share({ title: 'Join my Playverse', text: `Join my ${getGame(s.info?.gameId).title} room! Code: ${s.code}`, url: inviteLink(s.code) }).catch(() => {});
      } else if (b.matches('[data-leave]')) {
        await leaveFlow();
      } else if (b.matches('[data-ready]')) {
        await s.setReady(!s.me?.isReady);
      } else if (b.matches('[data-edit-profile]')) {
        editProfile();
      } else if (b.matches('[data-kick]')) {
        const id = b.dataset.kick;
        const name = s.name(id);
        const ok = await confirmDialog({ title: `Remove ${name}?`, body: `${name} will be removed from the room and can rejoin with the code.`, ok: 'Remove', danger: true });
        if (ok) { await db.remove(s.path(`players/${id}`)); toast(`${name} was removed.`); }
      } else if (b.matches('[data-start]')) {
        b.disabled = true;
        b.textContent = 'Starting…';
        await startGame(s);
      } else if (b.matches('[data-end-room]')) {
        await endRoomFlow();
      } else if (b.matches('[data-cat-retry]')) {
        const sheet = getGame(s.info.gameId).categorySheet;
        if (sheet) loadCategories(sheet, true);
      } else if (b.matches('[data-set="random"]')) {
        const g = pick(GAMES.filter(x => x.id !== s.info.gameId));
        await s.setGame(g.id);
        toast(`🎲 Random pick: ${g.title}!`);
      } else if (b.matches('[data-cat]')) {
        const cur = s.settings.categories || [];
        const c = b.dataset.cat;
        const next = cur.includes(c) ? cur.filter(x => x !== c) : [...cur, c];
        await s.updateSettings({ categories: next.length ? next : null });
      }
    } catch (err) {
      toast(friendlyError(err), 'error');
      if (currentView === 'lobby') { delete lobbyKeys['[data-start-box]']; renderLobby(); }
    }
  });

  el.addEventListener('change', async e => {
    const t = e.target;
    if (!session || t.closest('[data-game]')) return;
    const s = session;
    try {
      if (t.matches('[data-cat-check]')) {
        const panel = t.closest('.ms-panel');
        const next = [...panel.querySelectorAll('[data-cat-check]:checked')].map(x => x.value);
        await s.updateSettings({ categories: next.length ? next : null });
      } else if (t.matches('[data-cat-all]')) {
        if (t.checked) await s.updateSettings({ categories: null });
        else t.checked = true;   // pick a category instead of unticking "All"
      } else if (t.matches('[data-set="game"]')) {
        await s.setGame(t.value);
      } else if (t.matches('[data-set="rounds"]')) {
        await s.updateSettings({ totalRounds: clamp(Math.round(+t.value || 1), 1, L.maxRounds) });
      } else if (t.matches('[data-opt]')) {
        const o = (getGame(s.info.gameId).options || []).find(x => x.key === t.dataset.opt);
        if (!o) return;
        let v = t.type === 'checkbox' ? t.checked : t.value;
        if (o.type === 'number') v = clamp(Number(v) || 0, o.min ?? 0, o.max ?? 999);
        else if (typeof o.default === 'number') v = Number(v);
        if (typeof v === 'string') v = v.slice(0, 1500);
        await s.updateSettings({ [`gameOptions/${o.key}`]: v });
      } else if (t.matches('[data-mode]')) {
        await s.updateSettings({ [`modes/${t.dataset.mode}`]: t.checked });
      }
    } catch (err) { toast(friendlyError(err), 'error'); }
  });
}

function editProfile() {
  const s = session;
  if (!s?.me) return;
  const d = document.createElement('dialog');
  d.className = 'modal modal-wide';
  d.innerHTML = '<div data-pf></div><button class="btn btn-ghost btn-block" data-close>Cancel</button>';
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.querySelector('[data-close]').addEventListener('click', () => d.close());
  mountProfileForm(d.querySelector('[data-pf]'), {
    title: 'Edit your profile',
    submitLabel: 'Save',
    roomCode: s.code,
    initial: s.me,
    onSubmit: async f => {
      const avatar = await buildAvatar(f, s.code, s.uid);
      await s.setProfile({ nickname: f.nickname, avatar });
      toast('Profile updated', 'success');
      d.close();
    }
  });
  d.showModal();
}

async function leaveFlow() {
  const s = session;
  if (!s) return go('/');
  const others = s.activePlayers().filter(p => p.id !== s.uid).length;
  const body = s.isHost && s.status !== 'ended'
    ? (others ? 'Hosting will pass to another player.' : "You're the last player, so the room will end.")
    : '';
  if (!(await confirmDialog({ title: 'Leave this room?', body, ok: 'Leave', danger: true }))) return;
  runner?.destroy();
  runner = null;
  offRoom?.();
  offRoom = null;
  session = null;
  currentView = null;
  banner(null);
  const res = await s.leave();
  if (res?.message) toast(res.message, res.status === 'done' ? 'success' : 'info', 6000);
  go('/');
}

async function endRoomFlow() {
  const s = session;
  if (!s?.isHost) return;
  const ok = await confirmDialog({
    title: 'End this room for everyone?',
    body: 'Everyone will see the final screen and any photos will be queued for deletion.',
    ok: 'End room',
    danger: true
  });
  if (!ok) return;
  try {
    toast('Ending room…');
    lastCleanup = await s.endRoom();
    if (currentView === 'ended') renderEnded();
  } catch (e) { toast(friendlyError(e), 'error'); }
}

const CLEANUP_TEXT = {
  pending: "Photo deletion has been requested. If it can't finish right away, it's retried automatically (target: within 24 hours).",
  done: 'Photo deletion was confirmed.',
  failed: 'Photo deletion is being retried automatically.',
  none: ''
};

async function renderEnded() {
  const s = session;
  const body = $('[data-room-body]');
  if (!s || !body) return;
  currentView = 'ended';
  body.innerHTML = loadingHTML('Wrapping up…');
  let scores = {}, stats = {}, cleanup = null;
  try {
    [scores, stats, cleanup] = await Promise.all(['scores', 'stats', 'cleanup'].map(k => db.get(s.path(k))));
  } catch { /* show what we can */ }
  if (currentView !== 'ended' || session !== s) return;

  const players = s.playerList();
  const rows = players.map(p => ({ player: p, score: (scores || {})[p.id] || 0 })).sort((a, b) => b.score - a.score);
  const cleanText = lastCleanup?.message || CLEANUP_TEXT[cleanup?.status] || '';
  body.innerHTML = `
    <div class="card ended">
      <div class="state-emoji">🎉</div>
      <h2>Thanks for playing!</h2>
      <p class="muted">This room has ended.</p>
      ${rows.some(r => r.score) ? leaderboardHTML(rows) : ''}
      <h3>Session stats</h3>
      ${statsHTML(stats || {}, players, scores || {})}
      ${cleanText ? `<p class="cleanup-note tiny">📷 ${esc(cleanText)}</p>` : ''}
      <div class="row center wrap">
        <a class="btn btn-primary" href="#/create">Create another room</a>
        <a class="btn btn-ghost" href="#/">Home</a>
      </div>
    </div>`;
}

// ═════════════ Boot ═════════════

function boot() {
  initUI();

  // Invite links look like ?room=ABCD12, which opens the join screen for that code.
  const params = new URLSearchParams(location.search);
  const code = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code) {
    params.delete('room');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + '#/join/' + code);
  }

  document.addEventListener('toggle', e => {
    if (e.target.matches?.('details.multi-select')) catOpen = e.target.open;
  }, true);
  document.addEventListener('click', e => {
    document.querySelectorAll('details.multi-select[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
  });

  window.addEventListener('offline', () => banner("You're offline. Playverse will reconnect when your internet is back.", { type: 'warn' }));
  window.addEventListener('online', () => { if (!session || session.connected) banner(null); });

  route('home', renderHome);
  route('games', renderGames);
  route('how', renderHow);
  route('about', renderAbout);
  route('create', renderCreate);
  route('join', renderJoin);
  route('room', renderRoom);
  route('notfound', renderNotFound);
  startRouter();
}

boot();
