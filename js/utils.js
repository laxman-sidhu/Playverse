// Small, dependency-free helpers shared across the app.

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function randInt(n) {
  if (n <= 0) return 0;
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % n;
}
export const pick = arr => (arr && arr.length ? arr[randInt(arr.length)] : undefined);
export const rid = () => Math.random().toString(36).slice(2, 10);

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Returns the index of a weighted random item.
export function weightedPick(items, weightOf = x => x.weight || 1) {
  const w = items.map(x => Math.max(0, +weightOf(x) || 0));
  const total = w.reduce((s, x) => s + x, 0);
  if (!total) return randInt(items.length);
  let r = (randInt(1e9) / 1e9) * total;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; }
  return items.length - 1;
}

// Readable room codes (no 0/O/1/I to avoid confusion).
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function roomCode() {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[randInt(CODE_CHARS.length)];
  return s;
}
export const isRoomCode = s => /^[A-Z0-9]{6}$/.test(String(s || ''));

// ── Answer checking (movie game) ────────────────────────────
export function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^(the|a|an) /, '')
    .trim();
}

export function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

export function answerMatches(guess, answers) {
  const g = normalize(guess);
  if (!g) return false;
  return answers.some(ans => {
    const n = normalize(ans);
    if (!n) return false;
    if (g === n || g.replace(/ /g, '') === n.replace(/ /g, '')) return true;
    const tol = n.length >= 10 ? 2 : n.length >= 5 ? 1 : 0;
    return tol > 0 && Math.abs(g.length - n.length) <= tol && lev(g, n) <= tol;
  });
}

// ── Misc ────────────────────────────────────────────────────
export function debounce(fn, ms = 300) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function rateLimiter(ms) {
  let last = 0;
  return () => {
    const now = Date.now();
    if (now - last < ms) return false;
    last = now;
    return true;
  };
}

export const splitList = (s, sep = /\r?\n/) =>
  String(s || '').split(sep).map(x => x.trim()).filter(Boolean);

export const EMOJIS = ['🐼', '🦊', '🐸', '🐯', '🐙', '🦄', '🐵', '🐧', '🐨', '🦁',
                       '🐢', '🐳', '🦉', '🐲', '🍕', '🌵', '👾', '🤖', '👻', '🎃'];

export function lsGet(key, fallback = null) {
  try { const v = localStorage.getItem('pv:' + key); return v === null ? fallback : v; }
  catch { return fallback; }
}
export function lsSet(key, value) {
  try { localStorage.setItem('pv:' + key, value); } catch { /* private mode */ }
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.setAttribute('readonly', '');
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    t.remove();
    return ok;
  }
}

// Turns SDK / network errors into human messages. Never suggests paying.
export function friendlyError(e) {
  const m = `${e?.code || ''} ${e?.message || e || ''}`;
  if (/admin-restricted|operation-not-allowed/i.test(m))
    return "Sign-in isn't available on this site right now. Please try again later.";
  if (/permission[_ -]?denied/i.test(m))
    return 'The server refused that action. You may not have permission, or the room has changed.';
  if (/quota|resource[_ -]exhausted|too[_ -]many|exceeded/i.test(m))
    return 'Playverse is very busy right now. Please try again in a little while.';
  if (/network|offline|failed to fetch|unavailable|timeout|load failed/i.test(m))
    return 'Connection problem. Check your internet and try again.';
  return (e && e.message) || 'Something went wrong. Please try again.';
}
