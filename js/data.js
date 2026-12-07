// Game content from the published spreadsheet (CSV links in config.js, "sheets").
// Content is cached for the session, so a brief outage doesn't stop a game.
import { CONFIG, isSet } from './config.js';

const mem = new Map();
const inflight = new Map();

// RFC 4180-style parser: quoted fields, escaped quotes, commas/newlines in quotes.
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  text = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

// "Emoji Clue" → emojiClue, "Clue 1" → clue1, "Accepted Answers" → acceptedAnswers
const camel = h => String(h).trim().toLowerCase().replace(/[^a-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''));

export function toObjects(rows) {
  if (!rows.length) return [];
  const keys = rows[0].map(camel);
  return rows.slice(1).map(r => {
    const o = {};
    keys.forEach((k, i) => { if (k) o[k] = (r[i] ?? '').trim(); });
    return o;
  });
}

// A blank "Active" cell counts as active; FALSE / no / 0 disables a row.
const isActive = v => v === undefined || v === '' || /^(true|yes|y|1)$/i.test(v);

async function fetchText(url, ms = 9000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const txt = await r.text();
    if (/^\s*<(!doctype|html)/i.test(txt)) throw new Error('Unexpected response');
    return txt;
  } finally {
    clearTimeout(t);
  }
}

async function loadSheetRaw(key, { refresh = false } = {}) {
  if (!(key in CONFIG.sheets)) throw new Error("This game's content isn't set up yet.");
  if (!refresh && mem.has(key)) return mem.get(key);
  if (inflight.has(key)) return inflight.get(key);

  const p = (async () => {
    const url = CONFIG.sheets[key];
    if (!isSet(url)) throw new Error("This game's content isn't set up yet.");
    let text = null, source = 'live';
    try {
      text = await fetchText(url);
      try { sessionStorage.setItem('sheet:' + key, text); } catch { /* storage full */ }
    } catch {
      try { text = sessionStorage.getItem('sheet:' + key); } catch { /* ignore */ }
      if (!text) throw new Error("Couldn't load the game content. Check your connection and try again.");
      source = 'cache';
    }
    const res = { rows: toObjects(parseCSV(text)).filter(r => r.id && isActive(r.active)), source };
    mem.set(key, res);
    return res;
  })().finally(() => inflight.delete(key));

  inflight.set(key, p);
  return p;
}

export const categoriesOf = rows =>
  [...new Set(rows.map(r => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));

// Intensity can be written as a word (Mild, Spicy, Wild) or a number (1, 2, 3).
// Anything unrecognised counts as Wild, so it only appears when the host allows Wild.
export function intensityLevel(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (!s) return 1;
  const n = parseInt(s, 10);
  if (n >= 1) return Math.min(3, n);
  if (/wild|extreme|crazy|savage/.test(s)) return 3;
  if (/spic|hot|medium/.test(s)) return 2;
  if (/mild|easy|soft|light|clean/.test(s)) return 1;
  return 3;
}

export function filterRows(rows, { categories = [], difficulty, maxIntensity } = {}) {
  const cats = categories.map(c => c.toLowerCase());
  return rows.filter(r =>
    (!cats.length || cats.includes((r.category || '').toLowerCase())) &&
    (!difficulty || difficulty === 'any' || !r.difficulty || r.difficulty.toLowerCase() === String(difficulty).toLowerCase()) &&
    (!maxIntensity || !r.intensity || intensityLevel(r.intensity) <= maxIntensity)
  );
}

export function clearCache() {
  mem.clear();
  try {
    Object.keys(sessionStorage).filter(k => k.startsWith('sheet:')).forEach(k => sessionStorage.removeItem(k));
  } catch { /* ignore */ }
}

// ── Update 7: built-in fallback content ─────────────────────
// A game can register built-in rows for its sheet tab. They are used when the tab isn't set up
// in config.js yet (or can't be loaded and nothing is cached), so the game still works.
const fallbacks = new Map();

export function registerFallback(key, rows) {
  fallbacks.set(key, Array.isArray(rows) ? rows : []);
}

export async function loadSheet(key, opts = {}) {
  try {
    return await loadSheetRaw(key, opts);
  } catch (e) {
    if (!fallbacks.has(key)) throw e;
    return { rows: fallbacks.get(key).filter(r => r.id && isActive(r.active)), source: 'builtin' };
  }
}
