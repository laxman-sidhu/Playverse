// Reusable UI pieces: theme, toasts, banners, dialogs, avatars, player cards,
// countdowns, leaderboards, confetti and floating reactions.
import { $, $$, esc, lsGet, lsSet } from './utils.js';

// Only Cloudinary delivery URLs (real rooms) or local data URLs (Demo Mode) are shown.
const PHOTO_URL = /^(https:\/\/res\.cloudinary\.com\/|data:image\/(jpeg|png|webp);base64,)/;

export function initUI() {
  applyTheme(lsGet('theme', 'light'));
  document.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });

  document.addEventListener('click', e => {
    if (e.target.closest('[data-theme-toggle]')) toggleTheme();
    const nav = e.target.closest('[data-nav-toggle]');
    if (nav) {
      const open = document.body.classList.toggle('nav-open');
      nav.setAttribute('aria-expanded', String(open));
    }
  });

  // If a profile photo fails to load (deleted, offline, quota) show the emoji instead.
  document.addEventListener('error', e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    const box = img.closest('.avatar');
    if (!box) return;
    box.classList.remove('has-photo');
    box.textContent = box.dataset.emoji || '🙂';
  }, true);
}

export function applyTheme(name) {
  const t = name === 'midnight' ? 'midnight' : 'light';
  document.documentElement.dataset.theme = t;
  lsSet('theme', t);
  $$('[data-theme-toggle]').forEach(b => {
    b.textContent = t === 'midnight' ? '☀️' : '🌙';
    b.title = t === 'midnight' ? 'Switch to light theme' : 'Switch to Midnight Arcade';
  });
}
export const toggleTheme = () =>
  applyTheme(document.documentElement.dataset.theme === 'midnight' ? 'light' : 'midnight');



// ── Messages ────────────────────────────────────────────────
export function toast(message, type = 'info', ms = 3200) {
  const box = $('#toasts');
  if (!box) return;
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.textContent = message;
  box.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

export function banner(message, { type = 'warn', actionLabel, onAction } = {}) {
  const b = $('#banner');
  if (!b) return;
  if (!message) { b.hidden = true; b.innerHTML = ''; return; }
  b.className = `banner banner-${type}`;
  b.innerHTML = `<span>${esc(message)}</span>`;
  if (actionLabel) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-sm';
    btn.textContent = actionLabel;
    btn.onclick = onAction;
    b.append(btn);
  }
  b.hidden = false;
}

export function confirmDialog({ title = 'Are you sure?', body = '', ok = 'Confirm', cancel = 'Cancel', danger = false } = {}) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'modal';
    d.innerHTML = `
      <form method="dialog">
        <h3>${esc(title)}</h3>
        ${body ? `<p>${esc(body)}</p>` : ''}
        <div class="modal-actions">
          <button value="cancel" class="btn btn-ghost">${esc(cancel)}</button>
          <button value="ok" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(ok)}</button>
        </div>
      </form>`;
    document.body.append(d);
    d.addEventListener('close', () => { resolve(d.returnValue === 'ok'); d.remove(); });
    d.showModal();
  });
}

export function setBusy(btn, busy, text) {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.textContent;
    btn.disabled = true;
    if (text) btn.textContent = text;
  } else {
    btn.disabled = false;
    if (btn.dataset.label) btn.textContent = btn.dataset.label;
  }
}

// ── Avatars & players ───────────────────────────────────────
export function avatarHTML(p, size = 'md') {
  const a = p?.avatar || {};
  const emoji = a.value || '🙂';
  const cls = `avatar avatar-${size}`;
  if (a.type === 'photo' && a.url && PHOTO_URL.test(a.url)) {
    return `<span class="${cls} has-photo" data-emoji="${esc(emoji)}"><img src="${esc(a.url)}" alt="" loading="lazy" decoding="async"></span>`;
  }
  return `<span class="${cls}" data-emoji="${esc(emoji)}">${esc(emoji)}</span>`;
}

export function playerCard(p, { hostId, meId, right = '', cls = '' } = {}) {
  const tags = [];
  if (p.id === hostId) tags.push('<span class="tag tag-host">👑 Host</span>');
  if (p.id === meId) tags.push('<span class="tag tag-me">You</span>');
  if (p.isBot) tags.push('<span class="tag">Bot</span>');
  if (p.connected === false) tags.push('<span class="tag tag-off">Reconnecting…</span>');
  else if (p.isReady) tags.push('<span class="tag tag-ready">Ready</span>');
  return `
    <div class="player-card ${p.connected === false ? 'is-offline' : ''} ${cls}" data-player="${esc(p.id)}">
      ${avatarHTML(p)}
      <div class="player-meta"><strong>${esc(p.nickname)}</strong><div class="tags">${tags.join('')}</div></div>
      ${right}
    </div>`;
}

// ── States ──────────────────────────────────────────────────
export const loadingHTML = (text = 'Loading…') =>
  `<div class="loading"><div class="spinner"></div><p>${esc(text)}</p></div>`;

export function errorHTML(message, { title = "Hmm, that didn't work", retryLabel = 'Try again', homeLink = true } = {}) {
  return `
    <div class="card state-card">
      <div class="state-emoji">😵</div>
      <h2>${esc(title)}</h2>
      <p>${esc(message)}</p>
      <div class="row center">
        ${retryLabel ? `<button class="btn btn-primary" data-retry>${esc(retryLabel)}</button>` : ''}
        ${homeLink ? '<a class="btn btn-ghost" href="#/">Back to home</a>' : ''}
      </div>
    </div>`;
}

// ── Timers & scores ─────────────────────────────────────────
// endsAt is a server-time timestamp; nowFn should be db.now so every player sees the same clock.
export function countdown(el, endsAt, nowFn, onDone) {
  let done = false;
  let lastS = null;
  const tick = () => {
    const first = lastS === null;
    const left = Math.max(0, endsAt - nowFn());
    const s = Math.ceil(left / 1000);
    el.textContent = s;
    el.classList.toggle('urgent', s <= 5);
    if (!first && s !== lastS && s > 0 && s <= 5) tickSound();
    lastS = s;
    if (left <= 0 && !done) {
      done = true;
      clearInterval(id);
      if (!first) timeUpSound();
      onDone?.();
    }
  };
  const id = setInterval(tick, 250);
  tick();
  return () => { done = true; clearInterval(id); };
}

// rows: [{ player, score, note? }] already sorted
export function leaderboardHTML(rows) {
  if (!rows.length) return '<p class="muted">No scores yet.</p>';
  return `<ol class="leaderboard">${rows.map((r, i) => `
    <li class="lb-row ${i === 0 ? 'lb-first' : ''}">
      <span class="lb-rank">${i === 0 ? '🏆' : i + 1}</span>
      ${avatarHTML(r.player, 'sm')}
      <span class="lb-name">${esc(r.player.nickname)}${r.note ? `<small class="muted"> · ${esc(r.note)}</small>` : ''}</span>
      <span class="lb-score">${esc(r.score)}</span>
    </li>`).join('')}</ol>`;
}

// ── Effects ─────────────────────────────────────────────────
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function confetti(n = 70) {
  const fx = $('#fx');
  if (!fx || reducedMotion()) return;
  const colors = ['#7c3aed', '#f97316', '#facc15', '#ec4899', '#3b82f6', '#22c55e'];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    s.className = 'confetti';
    s.style.left = Math.random() * 100 + 'vw';
    s.style.background = colors[i % colors.length];
    s.style.animationDelay = Math.random() * 0.6 + 's';
    s.style.animationDuration = 2 + Math.random() * 1.5 + 's';
    s.style.setProperty('--drift', (Math.random() * 2 - 1) * 120 + 'px');
    fx.append(s);
    setTimeout(() => s.remove(), 4500);
  }
}

export function floatEmoji(emoji, label = '') {
  const fx = $('#fx');
  if (!fx) return;
  const s = document.createElement('span');
  s.className = 'float-emoji';
  s.textContent = emoji;
  s.style.left = 8 + Math.random() * 84 + 'vw';
  if (label) s.dataset.label = label;
  fx.append(s);
  setTimeout(() => s.remove(), 2600);
}

// ── Sound: short tones generated in the browser (no audio files) ──
let audioCtx = null;
let soundOn = lsGet('sound', 'on') !== 'off';

export const soundEnabled = () => soundOn;

export function setSound(on) {
  soundOn = !!on;
  lsSet('sound', soundOn ? 'on' : 'off');
  if (soundOn) unlockAudio();
}

// Browsers only allow audio after the first tap or click.
function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* audio not available */ }
}

function tone(freq, ms, vol) {
  if (!soundOn || !audioCtx || audioCtx.state !== 'running') return;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + ms / 1000 + 0.02);
}

export const tickSound = () => tone(1046, 70, 0.05);
export const timeUpSound = () => { tone(660, 160, 0.08); setTimeout(() => tone(440, 260, 0.08), 170); };
