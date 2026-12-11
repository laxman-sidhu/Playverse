// ─────────────────────────────────────────────────────────────
// Shared multiplayer game engine: rounds, phases, votes, private guesses,
// synced timers, scores, reactions, history, stats and rematches.
//
// rooms/<CODE>/game.phase:  starting → [setup] → play → reveal → play … → final
// Only the HOST's browser advances phases; everyone renders what Firebase says.
//
// GAME MODULE CONTRACT (games/*.js → export default { … })
//   id, title, emoji, short, description, category, players, minPlayers,
//   duration, accent, featured, rules[]
//   content: [sheet keys]            categorySheet: sheet whose categories the host picks
//   defaultRounds                    options: [{ key, label, type, choices, default, … }]
//   timer(ctx) → seconds             progressLabel: 'voted' | 'answered' …
//   setup?: { make(ctx)→data, render, bind, ready, timer, bot }     (optional pre-game phase)
//   makeRound(ctx)  HOST → { data, turn?, timer?, secret?, hostOnly? } | null (out of content)
//   eligible(ctx) → ids              ready(ctx) → bool (default: every eligible player voted)
//   reveal(ctx)     HOST → { result, scores?, voted?, votesCast?, history?: { text, emoji } }
//   renderPlay / renderReveal(ctx) → html     bindPlay / bindReveal(ctx, el)
//   key(ctx) → extra re-render key    hostTick(ctx) → patch for game.data (HOST, 1×/s in play)

//
// Host-only ctx extras (makeRound / reveal / hostTick / setup.make):
//   ctx.draw(sheetKey, { categories, difficulty, maxIntensity, filter, weight })
//   ctx.turnPlayer(offset)   ctx.rows(sheetKey)
//
// Markup conventions handled here:
//   [data-vote="v"]                → votes/<round>/<uid> = v
//   form[data-guess-form]          → private guess from input[name=answer]
//   form[data-guess-form="vote"]   → same, but stored as a public vote
//   [data-award="uid|points"]      → host awards points once per round
// ─────────────────────────────────────────────────────────────
import { CONFIG } from './config.js';
import { db } from './database.js';
import { loadSheet, filterRows } from './data.js';
import { esc, pick, randInt, weightedPick, rateLimiter, friendlyError } from './utils.js';
import { avatarHTML, countdown, leaderboardHTML, confetti, floatEmoji, toast, confirmDialog, loadingHTML, soundEnabled, setSound } from './ui.js';

import mostLikely from '../games/most-likely.js';
import wheel from '../games/wheel.js';
import movieBattle from '../games/movie-battle.js';
import truthDare from '../games/truth-dare.js';
import guessFriend from '../games/guess-friend.js';
import roastCompliment from '../games/roast-compliment.js';
import thisOrThat from '../games/this-or-that.js';
import impostor from '../games/impostor.js';
import funnyAnswer from '../games/funny-answer.js';
import nameplace from '../games/name-place.js';
import bingo from '../games/bingo.js';
import neverHaveIEver from '../games/never-have-i-ever.js';
import rajaRani from '../games/raja-rani.js';
import captionThis from '../games/caption-this.js';
import drawGuess from '../games/draw-guess.js';
import buildStory from '../games/build-story.js';
import kbc from '../games/kbc.js';
import codeBreaker from '../games/code-breaker.js';
import auction from '../games/auction.js';
import dotsBoxes from '../games/dots-boxes.js';
import connectFour from '../games/connect-four.js';
import battleship from '../games/battleship.js';
import { mountChat } from './chat.js';

const L = CONFIG.limits;

export const GAMES = [mostLikely, funnyAnswer, wheel, movieBattle, truthDare, guessFriend, roastCompliment, thisOrThat, impostor, nameplace, bingo, neverHaveIEver, rajaRani, captionThis, drawGuess, buildStory, kbc, codeBreaker, auction, dotsBoxes, connectFour, battleship];
export const getGame = id => GAMES.find(g => g.id === id) || GAMES[0];

export const GAME_CATEGORIES = [
  { id: 'Voting', emoji: '🗳️', text: 'Vote on your friends' },
  { id: 'Party', emoji: '🎉', text: 'Dares, spins and chaos' },
  { id: 'Trivia', emoji: '🧠', text: 'Prove you know things' },
  { id: 'Deduction', emoji: '🕵️', text: 'Bluff, guess and detect' },
  { id: 'Board', emoji: '🎲', text: 'Classic board games' }
];

export const REACTIONS = ['😂', '❤️', '🔥', '💀', '👀', '🤡'];
const DONE = '✓';   // public marker meaning "this player submitted a private guess"

const clean = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

export const optionDefaults = mod =>
  Object.fromEntries((mod.options || []).map(o => [o.key, o.default]));

// ── Helpers handed to game modules as ctx.kit (avoids circular imports) ──
export const kit = {
  esc,
  avatarHTML,
  pct: (n, total) => (total ? Math.round((n * 100) / total) : 0),

  tally(votes) {
    const counts = {};
    let total = 0;
    for (const v of Object.values(votes || {})) {
      if (v == null || v === DONE) continue;
      counts[v] = (counts[v] || 0) + 1;
      total++;
    }
    return { counts, total };
  },

  playerTally(ctx, votes = ctx.votes) {
    const { counts, total } = kit.tally(votes);
    const rows = Object.entries(counts)
      .map(([id, count]) => ({ id, count, pct: kit.pct(count, total) }))
      .sort((a, b) => b.count - a.count);
    const max = rows[0]?.count || 0;
    return { rows, total, winners: max ? rows.filter(r => r.count === max).map(r => r.id) : [] };
  },

  names(ctx, ids) {
    const n = ids.map(id => ctx.name(id));
    return n.length <= 1 ? (n[0] || '') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
  },

  waiting(text = 'Waiting for everyone…') {
    return `<div class="waiting"><div class="dots"><i></i><i></i><i></i></div><p>${esc(text)}</p></div>`;
  },

  turn(ctx, id = ctx.turn) {
    const p = ctx.player(id);
    if (!p) return '';
    const mine = id === ctx.uid;
    return `<div class="turn-banner ${mine ? 'is-me' : ''}">${avatarHTML(p, 'sm')}<span>${mine ? "It's your turn!" : `${esc(p.nickname)}'s turn`}</span></div>`;
  },

  playerVote(ctx, { excludeSelf = true, exclude = [] } = {}) {
    const list = ctx.players.filter(p => !(excludeSelf && p.id === ctx.uid) && !exclude.includes(p.id));
    return `<div class="vote-grid">${list.map(p => `
      <button class="vote-card ${ctx.myVote === p.id ? 'selected' : ''}" data-vote="${esc(p.id)}">
        ${avatarHTML(p, 'lg')}<span>${esc(p.nickname)}</span>
      </button>`).join('')}</div>`;
  },

  choices(options, selected) {
    return `<div class="choice-grid">${options.map(o => `
      <button class="choice-card ${o.cls || ''} ${selected === o.value ? 'selected' : ''}" data-vote="${esc(o.value)}">
        ${o.emoji ? `<span class="choice-emoji">${o.emoji}</span>` : ''}<span>${esc(o.label)}</span>
      </button>`).join('')}</div>`;
  },

  guessForm({ placeholder = 'Type your answer…', submitted = null, max = 80, multiline = false, channel = 'guess', button = 'Submit' } = {}) {
    if (submitted != null) {
      return `<div class="locked-in">🔒 Locked in${submitted && submitted !== DONE ? `: <strong>${esc(submitted)}</strong>` : ''}</div>`;
    }
    const field = multiline
      ? `<textarea name="answer" maxlength="${max}" rows="2" required placeholder="${esc(placeholder)}" aria-label="Your answer"></textarea>`
      : `<input name="answer" maxlength="${max}" required autocomplete="off" placeholder="${esc(placeholder)}" aria-label="Your answer">`;
    return `<form class="guess-form" data-guess-form="${channel}">${field}<button class="btn btn-primary">${esc(button)}</button></form>`;
  },

  bars(rows) {
    return `<div class="result-bars">${rows.map((r, i) => `
      <div class="result-row ${r.top ? 'top' : ''}" style="--pct:${r.pct}%;--i:${i}">
        <div class="result-label">${r.html}</div>
        <div class="result-track"><div class="result-fill"></div></div>
        <div class="result-num">${r.count} · ${r.pct}%</div>
      </div>`).join('')}</div>`;
  },

  playerBars(ctx, rows, winners = []) {
    return kit.bars(rows.map(r => ({
      html: `${avatarHTML(ctx.player(r.id), 'sm')}<span>${esc(ctx.name(r.id))}</span>`,
      count: r.count, pct: r.pct, top: winners.includes(r.id)
    })));
  },

  awardButtons(ctx, id, buttons) {
    if (!ctx.isHost) return '';
    if (ctx.result?.awarded) return '<p class="tiny muted center">Points recorded ✔</p>';
    return `<div class="row center wrap">${buttons.map(([pts, label, cls]) =>
      `<button class="btn ${cls || 'btn-ghost'}" data-award="${esc(id)}|${pts}">${esc(label)}</button>`).join('')}</div>`;
  }
};

// ── Session statistics & history (also used by the ended-room screen) ──
export function statsHTML(stats = {}, players = [], scores = {}) {
  const name = id => players.find(p => p.id === id)?.nickname;
  const top = obj => {
    let best = null;
    for (const [id, n] of Object.entries(obj || {})) if (name(id) && n > 0 && (!best || n > best[1])) best = [id, n];
    return best;
  };
  const mv = top(stats.voted), ch = top(stats.chaos), hs = top(scores);
  const items = [
    ['🎮', 'Games played', stats.games || 0],
    ['🔁', 'Rounds completed', stats.rounds || 0],
    ['🗳️', 'Total votes', stats.votes || 0],
    ['🎯', 'Most voted player', mv ? `${name(mv[0])} (${mv[1]})` : 'None yet'],
    ['🏆', 'Highest scorer', hs ? `${name(hs[0])} (${hs[1]})` : 'None yet'],
    ['🌀', 'Most chaotic player', ch ? `${name(ch[0])} (${ch[1]} reactions)` : '...']
  ];
  return `<div class="stats-grid">${items.map(([e, l, v]) =>
    `<div class="stat"><span class="stat-emoji">${e}</span><span class="stat-label">${l}</span><strong>${esc(v)}</strong></div>`).join('')}</div>`;
}

function historyHTML(history) {
  const items = Object.values(history || {}).filter(h => h && h.text).sort((a, b) => b.round - a.round).slice(0, 10);
  if (!items.length) return '';
  return `<details class="history card"><summary>📜 Round history</summary><ol>${items.map(h =>
    `<li><span class="muted">R${h.round}</span> ${h.emoji ? esc(h.emoji) + ' ' : ''}${esc(h.text)}</li>`).join('')}</ol></details>`;
}

// ── Host: start (or restart) a game from the lobby / final screen ──
export async function startGame(session) {
  session.requireHost();
  const mod = getGame(session.info?.gameId);
  const players = session.activePlayers();
  if (players.length < mod.minPlayers) throw new Error(`${mod.title} needs at least ${mod.minPlayers} players.`);
  await Promise.all([].concat(mod.content || []).map(k => loadSheet(k)));   // fail early if content is down
  await db.update(session.path(), {
    'roomInfo/status': 'playing',
    'roomInfo/lastActivityAt': db.TS(),
    game: { gameId: mod.id, phase: 'starting', round: 0, startedAt: db.now() },
    scores: Object.fromEntries(players.map(p => [p.id, 0])),
    history: null, votes: null, guesses: null, secret: null, hostOnly: null, reactions: null
  });
}

// ── The runner: one per game screen ─────────────────────────
export class GameRunner {
  constructor(session, mod, el, hooks = {}) {
    this.s = session;
    this.mod = mod;
    this.gameId = mod.id;
    this.el = el;
    this.hooks = hooks;
    this.alive = false;

    this.game = null;
    this.votes = {};
    this.guesses = {};
    this.myGuess = null;
    this.secret = null;
    this.hostData = null;
    this.scores = {};
    this.stats = {};
    this.history = {};

    this.subs = [];
    this.roundSubs = [];
    this.roundKey = null;
    this.rows = {};
    this.viewKey = null;
    this.phaseKey = null;
    this.timerKey = null;
    this.stopTimer = null;

    this.busy = false;
    this.tickBusy = false;
    this.gameKey = null;
    this.startedRound = 0;
    this.revealedRound = 0; this.finalizedRound = 0;
    this.setupStarted = false;
    this.celebrated = false;

    this.reactSeen = {};
    this.reactInit = false;
    this.chaosCounts = {};
    this.botTimers = new Map();
    this.canReact = rateLimiter(L.reactionCooldownMs);
  }

  // ── lifecycle ───────────────────────────────────────────
  start() {
    if (this.alive) return;
    this.alive = true;
    const p = sub => this.s.path(sub);
    this.el.innerHTML = this.shellHTML();
    this.chatOff = mountChat(this.s, document.body);
    this._click = e => this.handleClick(e);
    this._submit = e => this.handleSubmit(e);
    this.el.addEventListener('click', this._click);
    this.el.addEventListener('submit', this._submit);

    this.subs.push(db.on(p('game'), v => { this.game = v; this.onGame(); this.refresh(); }));
    this.subs.push(db.on(p('scores'), v => { this.scores = v || {}; this.refresh(); }));
    this.subs.push(db.on(p('stats'), v => { this.stats = v || {}; }));
    this.subs.push(db.on(p('history'), v => { this.history = v || {}; if (this.game?.phase === 'final') { this.viewKey = null; this.refresh(); } }));
    this.subs.push(db.on(p(`secret/${this.s.uid}`), v => { this.secret = v; this.refresh(); }));
    this.subs.push(db.on(p('reactions'), v => this.onReactions(v || {})));
    this.tick = setInterval(() => this.onTick(), 1000);
  }

  destroy() {
    this.alive = false;
    this.subs.forEach(off => { try { off(); } catch { /* ignore */ } });
    this.roundSubs.forEach(off => { try { off(); } catch { /* ignore */ } });
    this.subs = []; this.roundSubs = [];
    clearInterval(this.tick);
    this.stopTimer?.();
    this.chatOff?.();
    this.chatOff = null;
    for (const t of this.botTimers.values()) clearTimeout(t);
    this.botTimers.clear();
    this.el.removeEventListener('click', this._click);
    this.el.removeEventListener('submit', this._submit);
  }

  onGame() {
    const g = this.game;
    if (g?.startedAt && g.startedAt !== this.gameKey) {
      this.gameKey = g.startedAt;
      this.startedRound = 0;
      this.revealedRound = 0; this.finalizedRound = 0;
      this.setupStarted = false;
      this.celebrated = false;
      this.viewKey = null;
    }
    this.hostCheck();
  }

  syncRoundListeners() {
    const round = this.game?.round ?? 0;
    const host = this.s.isHost;
    const key = `${this.game?.startedAt}|${round}|${host}`;
    if (key === this.roundKey) return;
    this.roundKey = key;
    this.roundSubs.forEach(off => { try { off(); } catch { /* ignore */ } });
    this.roundSubs = [];
    this.votes = {}; this.guesses = {}; this.myGuess = null;
    const p = sub => this.s.path(sub);

    this.roundSubs.push(db.on(p(`votes/${round}`), v => { this.votes = v || {}; this.refresh(); this.hostCheck(); }));
    if (host) {
      this.roundSubs.push(db.on(p('hostOnly'), v => { this.hostData = v; this.refresh(); }));
      this.roundSubs.push(db.on(p(`guesses/${round}`), v => {
        this.guesses = v || {};
        this.myGuess = this.guesses[this.s.uid] || null;
        this.refresh();
        this.hostCheck();
      }));
    } else {
      this.hostData = null;
      this.roundSubs.push(db.on(p(`guesses/${round}/${this.s.uid}`), v => { this.myGuess = v; this.refresh(); }));
    }
  }

  // ── context for modules ─────────────────────────────────
  ctx() {
    const s = this.s, g = this.game || {};
    return {
      kit, session: s, uid: s.uid, isHost: s.isHost, code: s.code,
      game: g, round: g.round || 0, phase: g.phase, data: g.data || {}, result: g.result || null, turn: g.turn || null,
      isLast: (g.round || 0) >= (g.total || 0),
      settings: s.settings || {},
      options: { ...optionDefaults(this.mod), ...(s.settings?.gameOptions || {}) },
      categories: s.settings?.categories || [],
      players: s.activePlayers(), allPlayers: s.playerList(),
      player: id => s.player(id), name: id => s.name(id),
      votes: this.votes, myVote: this.votes[s.uid] ?? null,
      guesses: this.guesses, myGuess: this.myGuess, secret: this.secret, hostData: this.hostData,
      scores: this.scores, now: () => db.now(),
      vote: v => this.vote(v), guess: v => this.guess(v), patch: o => this.patch(o)
    };
  }

  async loadContent() {
    const keys = [].concat(this.mod.content || []);
    await Promise.all(keys.map(async k => { if (!this.rows[k]) this.rows[k] = (await loadSheet(k)).rows; }));
  }

  async hostCtx(round) {
    await this.loadContent();
    const ctx = this.ctx();
    ctx.round = round;
    const used = new Set(this.game?.used || []);
    const fresh = [];
    ctx.rows = key => this.rows[key] || [];
    ctx.draw = (key, opts = {}) => {
      const rows = this.rows[key] || [];
      const cats = opts.categories ?? (this.mod.categorySheet === key ? ctx.categories : []);
      let pool = filterRows(rows, { categories: cats || [], difficulty: opts.difficulty, maxIntensity: opts.maxIntensity });
      if (opts.filter) pool = pool.filter(opts.filter);
      if (!pool.length) return null;
      const id = r => `${key}:${r.id}`;
      let options = pool.filter(r => !used.has(id(r)) && !fresh.includes(id(r)));
      if (!options.length) options = pool.filter(r => !fresh.includes(id(r)));   // everything used → allow repeats
      if (!options.length) return null;
      const row = opts.weight ? options[weightedPick(options, opts.weight)] : pick(options);
      fresh.push(id(row));
      return row;
    };
    ctx.turnPlayer = (offset = 0) => {
      const list = ctx.players;
      return list.length ? list[(Math.max(0, round - 1) + offset) % list.length].id : null;
    };
    ctx.usedIds = () => [...used, ...fresh].slice(-300);
    ctx.freshCount = () => fresh.length;
    return ctx;
  }

  totalRounds() {
    const n = this.s.settings?.totalRounds || this.mod.defaultRounds || 10;
    return Math.min(L.maxRounds, Math.max(1, Math.round(n)));
  }

  eligibleIds(ctx) {
    if (ctx.phase === 'setup') return ctx.players.map(p => p.id);
    return this.mod.eligible?.(ctx) || ctx.players.map(p => p.id);
  }

  defaultReady(ctx) {
    const ids = this.eligibleIds(ctx);
    return ids.length > 0 && ids.every(id => ctx.votes[id] != null);
  }

  // ── host state machine ──────────────────────────────────
  async hostCheck() {
    if (!this.alive || !this.s.isHost || this.busy || !this.game) return;
    const g = this.game;
    const ctx = this.ctx();
    const timeUp = g.endsAt && db.now() >= g.endsAt;
    let action = null;

    if (g.phase === 'starting' && this.startedRound < 1 && !this.setupStarted) action = this.mod.setup ? 'setup' : 'next';
    else if (g.phase === 'setup' && this.startedRound < 1) {
      const ready = this.mod.setup?.ready ? this.mod.setup.ready(ctx) : this.defaultReady(ctx);
      if (timeUp || ready) action = 'next';
    } else if (g.phase === 'play' && this.revealedRound < g.round) {
      const ready = this.mod.ready ? this.mod.ready(ctx) : this.defaultReady(ctx);
      if (timeUp || ready) action = 'reveal';
    } else if (g.phase === 'reveal' && this.mod.finalize && g.result && !g.result.final && this.finalizedRound < g.round) {
      const voteUp = g.result.voteEndsAt && db.now() >= g.result.voteEndsAt;
      if (voteUp || this.mod.revealReady?.(ctx)) action = 'finalize';
    }
    if (!action) return;

    await this.runHost(async () => {
      if (action === 'setup') await this.startSetup();
      else if (action === 'next') await this.nextRound();
      else if (action === 'finalize') await this.finalize();
      else await this.doReveal();
    });
  }

  async runHost(fn) {
    if (this.busy) return;
    this.busy = true;
    try { await fn(); }
    catch (e) { console.warn(e); toast(friendlyError(e), 'error'); }
    finally { this.busy = false; }
  }

  async startSetup() {
    const ctx = await this.hostCtx(0);
    const data = (await this.mod.setup.make?.(ctx)) || {};
    const t = this.mod.setup.timer?.(ctx) || 0;
    await db.update(this.s.path(), {
      'game/phase': 'setup',
      'game/round': 0,
      'game/data': clean(data),
      'game/endsAt': t ? db.now() + t * 1000 : null,
      'game/used': clean(ctx.usedIds()),
      'roomInfo/lastActivityAt': db.TS()
    });
    this.setupStarted = true;
  }

  async nextRound() {
    const g = this.game || {};
    const round = g.phase === 'starting' || g.phase === 'setup' ? 1 : (g.round || 0) + 1;
    if (round <= this.startedRound) return;
    const total = this.totalRounds();
    if (round > total) return this.finish();

    const ctx = await this.hostCtx(round);
    const r = await this.mod.makeRound(ctx);
    if (!r) return this.finish('We ran out of content for these settings. Try picking more categories next time!');

    const timer = r.timer ?? (this.mod.timer?.(ctx) || 0);
    const upd = {
      game: clean({
        gameId: this.mod.id,
        startedAt: g.startedAt || db.now(),
        round, total,
        phase: 'play',
        roundAt: db.now(),
        endsAt: timer ? db.now() + timer * 1000 : null,
        turn: r.turn || null,
        data: r.data || {},
        used: ctx.usedIds()
      }),
      votes: null,
      guesses: null,
      'roomInfo/lastActivityAt': db.TS()
    };
    if (r.secret !== undefined) upd.secret = clean(r.secret);
    if (r.hostOnly !== undefined) upd.hostOnly = clean(r.hostOnly);
    await db.update(this.s.path(), upd);
    this.startedRound = round;
  }

  async doReveal() {
    const g = this.game;
    const ctx = await this.hostCtx(g.round);
    const res = (await this.mod.reveal(ctx)) || {};
    let deltas = res.scores || {};
    let chaos = false;
    if (this.s.settings?.modes?.chaos && Object.values(deltas).some(Boolean) && randInt(3) === 0) {
      chaos = true;
      deltas = Object.fromEntries(Object.entries(deltas).map(([k, v]) => [k, v * 2]));
    }
    const st = this.stats || {};
    const votesCast = res.votesCast ?? Object.values(this.votes).filter(v => v != null && v !== DONE).length;
    const upd = {
      'game/phase': 'reveal',
      'game/endsAt': null,
      'game/result': clean({ ...(res.result || {}), chaos, deltas }),
      'roomInfo/lastActivityAt': db.TS(),
      'stats/rounds': (st.rounds || 0) + 1,
      'stats/votes': (st.votes || 0) + votesCast
    };
    if (ctx.freshCount()) upd['game/used'] = clean(ctx.usedIds());
    if (res.hostOnly !== undefined) upd.hostOnly = clean(res.hostOnly);
    if (res.secret !== undefined) upd.secret = clean(res.secret);
    for (const [id, d] of Object.entries(deltas)) if (d) upd[`scores/${id}`] = (this.scores[id] || 0) + d;
    for (const [id, n] of Object.entries(res.voted || {})) upd[`stats/voted/${id}`] = (st.voted?.[id] || 0) + n;
    for (const [id, n] of Object.entries(this.chaosCounts)) upd[`stats/chaos/${id}`] = (st.chaos?.[id] || 0) + n;
    if (res.history) {
      upd[`history/r${g.round}`] = clean({ round: g.round, game: this.mod.id, ...res.history });
      if (g.round > L.maxHistory) upd[`history/r${g.round - L.maxHistory}`] = null;
    }
    await db.update(this.s.path(), upd);
    this.chaosCounts = {};
    this.revealedRound = g.round;
  }

  // Second step of the reveal for games with a voting stage (e.g. Funniest Answer).
  async finalize() {
    const g = this.game;
    const ctx = await this.hostCtx(g.round);
    const res = (await this.mod.finalize(ctx)) || {};
    const st = this.stats || {};
    const upd = { 'game/result/final': true, 'game/result/voteEndsAt': null, 'roomInfo/lastActivityAt': db.TS() };
    for (const [k, v] of Object.entries(res.result || {})) upd[`game/result/${k}`] = clean(v);
    for (const [id, d] of Object.entries(res.scores || {})) if (d) upd[`scores/${id}`] = (this.scores[id] || 0) + d;
    if (res.votesCast) upd['stats/votes'] = (st.votes || 0) + res.votesCast;
    for (const [id, n] of Object.entries(res.voted || {})) upd[`stats/voted/${id}`] = (st.voted?.[id] || 0) + n;
    if (res.history) upd[`history/r${g.round}`] = clean({ round: g.round, game: this.mod.id, ...res.history });
    await db.update(this.s.path(), upd);
    this.finalizedRound = g.round;
  }

  async finish(note = null) {
    const st = this.stats || {};
    await db.update(this.s.path(), {
      'game/phase': 'final',
      'game/note': note,
      'game/endsAt': null,
      'roomInfo/status': 'finished',
      'roomInfo/lastActivityAt': db.TS(),
      'stats/games': (st.games || 0) + 1,
      votes: null, guesses: null, secret: null, hostOnly: null
    });
  }

  async toLobby() {
    await db.update(this.s.path(), {
      'roomInfo/status': 'waiting',
      'roomInfo/lastActivityAt': db.TS(),
      game: null, votes: null, guesses: null, secret: null, hostOnly: null, scores: null, history: null
    });
  }

  patch(obj) {
    if (!this.s.isHost) return Promise.resolve();
    return db.update(this.s.path('game/data'), clean(obj)).catch(e => console.warn(e));
  }

  async award(spec) {
    if (!this.s.isHost) return;
    const g = this.game;
    if (!g || g.result?.awarded) return;
    const [id, pts] = spec.split('|');
    const n = Number(pts) || 0;
    await this.runHost(() => db.update(this.s.path(), {
      [`scores/${id}`]: (this.scores[id] || 0) + n,
      'game/result/awarded': `${id}|${n}`
    }));
  }

  async hostAction(a) {
    if (a === 'end-room') return this.hooks.onEndRoom?.();
    if (!this.s.isHost) return;
    if (['reveal', 'skip', 'start-now', 'finalize'].includes(a)) {
      const waiting = this.pendingNames(this.ctx());
      if (waiting.length && !(await confirmDialog({ title: 'Not everyone is done', body: `Still waiting for: ${waiting.join(', ')}. Continue anyway?`, ok: 'Continue' }))) return;
    }
    if (a === 'end-game' && !(await confirmDialog({ title: 'End this game?', body: 'Everyone will jump to the final results.', ok: 'End game' }))) return;
    await this.runHost(async () => {
      const g = this.game || {};
      if (a === 'reveal' && g.phase === 'play' && this.revealedRound < g.round) await this.doReveal();
      else if ((a === 'next' && g.phase === 'reveal') || (a === 'skip' && g.phase === 'play') || (a === 'start-now' && g.phase === 'setup')) await this.nextRound();
      else if (a === 'finalize' && g.phase === 'reveal' && this.finalizedRound < g.round) await this.finalize();
      else if (a === 'end-game') await this.finish();
      else if (a === 'rematch') await startGame(this.s);
      else if (a === 'lobby') await this.toLobby();
    });
  }

  // ── player actions ──────────────────────────────────────
  async vote(value) {
    const g = this.game;
    if (!g || !['setup', 'play', 'reveal'].includes(g.phase)) return;
    try { await db.set(this.s.path(`votes/${g.round}/${this.s.uid}`), String(value).slice(0, 200)); }
    catch (e) { toast(friendlyError(e), 'error'); }
  }

  async guess(value) {
    const g = this.game;
    if (!g || this.myGuess || !['setup', 'play'].includes(g.phase)) return;
    const v = typeof value === 'string' ? value.trim().slice(0, 200) : value;
    if (v === '' || v == null) return;
    try {
      await db.set(this.s.path(`guesses/${g.round}/${this.s.uid}`), { v, at: db.TS(), stage: g.data?.stage || 0 });
      await db.set(this.s.path(`votes/${g.round}/${this.s.uid}`), DONE);
    } catch (e) { toast(friendlyError(e), 'error'); }
  }

  async kick(id) {
    if (!this.s.isHost || id === this.s.uid) return;
    const name = this.s.name(id);
    const ok = await confirmDialog({ title: `Remove ${name}?`, body: `${name} will be removed from the room and can rejoin with the code.`, ok: 'Remove', danger: true });
    if (!ok) return;
    try { await db.remove(this.s.path(`players/${id}`)); toast(`${name} was removed.`); }
    catch (e) { toast(friendlyError(e), 'error'); }
  }

  async react(e) {
    if (!REACTIONS.includes(e)) return;
    if (!this.canReact()) { toast('Easy there! One reaction at a time.', 'info', 1500); return; }
    try { await db.set(this.s.path(`reactions/${this.s.uid}`), { e, t: db.TS() }); }
    catch (err) { toast(friendlyError(err), 'error'); }
  }

  onReactions(all) {
    for (const [uid, r] of Object.entries(all)) {
      if (!r || !r.t) continue;
      const seen = this.reactSeen[uid];
      this.reactSeen[uid] = r.t;
      if (!this.reactInit || (seen && r.t <= seen)) continue;
      floatEmoji(r.e, this.s.name(uid));
      if (this.s.isHost) this.chaosCounts[uid] = (this.chaosCounts[uid] || 0) + 1;
    }
    this.reactInit = true;
  }

  handleClick(e) {
    const t = e.target.closest('[data-vote],[data-react],[data-award],[data-host],[data-sound],[data-kick]');
    if (!t || !this.el.contains(t) || t.disabled) return;
    if (t.dataset.sound !== undefined) {
      setSound(!soundEnabled());
      t.textContent = soundEnabled() ? '🔊' : '🔇';
      return;
    }
    if (t.dataset.kick) return this.kick(t.dataset.kick);
    if (t.dataset.react) return this.react(t.dataset.react);
    if (t.dataset.vote !== undefined) return this.vote(t.dataset.vote);
    if (t.dataset.award) return this.award(t.dataset.award);
    if (t.dataset.host) return this.hostAction(t.dataset.host);
  }

  handleSubmit(e) {
    const form = e.target.closest('form[data-guess-form]');
    if (!form) return;
    e.preventDefault();
    const value = (form.elements.answer?.value || '').trim();
    if (!value) return;
    form.querySelector('button')?.setAttribute('disabled', '');
    if (form.dataset.guessForm === 'vote') this.vote(value);
    else this.guess(value);
  }

  // ── timers & ticks ───────────────────────────
  async onTick() {
    if (!this.alive) return;
    const g = this.game;
    if (this.s.isHost && g?.phase === 'play' && this.mod.hostTick && !this.tickBusy) {
      this.tickBusy = true;
      try {
        const ctx = await this.hostCtx(g.round);
        const patch = await this.mod.hostTick(ctx);
        if (patch) await this.patch(patch);
      } catch (e) { console.warn(e); }
      finally { this.tickBusy = false; }
    }
    this.hostCheck();
  }



  // ── rendering ───────────────────────────────────────────
  shellHTML() {
    const m = this.mod;
    return `
      <section class="game-screen" style="--accent:${m.accent || '#7c3aed'}">
        <div class="game-top">
          <div class="game-title">
            <span class="game-emoji">${m.emoji}</span>
            <div><h2>${esc(m.title)}</h2><p class="tiny muted" data-round></p></div>
          </div>
          <div class="game-status">
            <span class="pill" data-progress hidden></span>
            <span class="timer" data-timer hidden></span>
            <button class="sound-btn" data-sound aria-label="Sound on or off" title="Sound on/off">${soundEnabled() ? '🔊' : '🔇'}</button>
          </div>
        </div>
        <div class="chaos-banner" data-chaos hidden>🌀 Chaos round... points doubled!</div>
        <div class="rivalry" data-rivalry hidden></div>
        <div class="status-strip" data-status hidden></div>
        <div class="game-stage card" data-stage></div>
        <div class="reaction-bar" role="group" aria-label="Reactions">${REACTIONS.map(e =>
          `<button class="react-btn" data-react="${e}" aria-label="React ${e}">${e}</button>`).join('')}</div>
        <div class="host-bar" data-hostbar></div>
        <details class="card scoreboard"><summary>🏆 Scoreboard</summary><div data-scores></div></details>
      </section>`;
  }

  refresh() {
    if (!this.alive) return;
    this.syncRoundListeners();
    const ctx = this.ctx();
    this.renderStage(ctx);
    this.updateShell(ctx);
    
  }

  key(ctx) {
    const g = ctx.game || {};
    return [
      g.startedAt, g.round, g.phase, ctx.myVote ?? '', this.myGuess ? 1 : 0, ctx.isHost,
      JSON.stringify(this.secret || ''), JSON.stringify(g.data || {}), JSON.stringify(g.result || {}),
      ctx.players.map(p => p.id).join(','), this.mod.key?.(ctx) ?? ''
    ].join('|');
  }

  stageHTML(ctx) {
    const g = ctx.game;
    if (!g) return loadingHTML('Loading game…');
    switch (g.phase) {
      case 'starting': return loadingHTML('Shuffling the deck…');
      case 'setup': return this.mod.setup?.render(ctx) || loadingHTML('Getting ready…');
      case 'play': return this.mod.renderPlay(ctx);
      case 'reveal': return this.mod.renderReveal(ctx);
      case 'final': return this.finalHTML(ctx);
      default: return loadingHTML();
    }
  }

  renderStage(ctx) {
    const k = this.key(ctx);
    if (k === this.viewKey) return;
    this.viewKey = k;
    const stage = this.el.querySelector('[data-stage]');
    const g = ctx.game || {};
    const pk = `${g.startedAt}|${g.round}|${g.phase}`;
    const samePhase = pk === this.phaseKey;
    this.phaseKey = pk;

    // keep half-typed answers when the screen re-renders within the same phase
    const saved = {};
    let focus = null;
    if (samePhase) {
      stage.querySelectorAll('input[name], textarea[name]').forEach(i => { if (i.type !== 'checkbox') saved[i.name] = i.value; });
      if (stage.contains(document.activeElement) && document.activeElement.name) focus = document.activeElement.name;
    }

    let html;
    try { html = this.stageHTML(ctx); }
    catch (e) { console.error(e); html = `<p class="form-error">This screen hit a problem: ${esc(e.message)}</p>`; }
    stage.innerHTML = html;

    for (const [n, v] of Object.entries(saved)) {
      const i = stage.querySelector(`[name="${n}"]`);
      if (i && !i.value) i.value = v;
    }
    if (focus) stage.querySelector(`[name="${focus}"]`)?.focus();

    try {
      if (g.phase === 'setup') this.mod.setup?.bind?.(ctx, stage);
      else if (g.phase === 'play') this.mod.bindPlay?.(ctx, stage);
      else if (g.phase === 'reveal') this.mod.bindReveal?.(ctx, stage);
    } catch (e) { console.error(e); }

    if (!samePhase) {
      stage.classList.remove('enter');
      void stage.offsetWidth;
      stage.classList.add('enter');
    }
  }

  updateShell(ctx) {
    const g = ctx.game || {};
    const q = s => this.el.querySelector(s);
    const setHTML = (el, html) => { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } };

    q('[data-round]').textContent =
      g.phase === 'final' ? 'Final results'
      : g.phase === 'setup' ? 'Getting ready'
      : g.round ? `Round ${g.round} of ${g.total}` : 'Starting…';

    const prog = q('[data-progress]');
    const strip = q('[data-status]');
    const status = this.statusList(ctx);
    if (status && status.length) {
      const done = status.filter(x => x.done).length;
      prog.hidden = false;
      prog.textContent = `${done}/${status.length} ${g.phase === 'reveal' ? 'voted' : (this.mod.progressLabel || 'answered')}`;
      strip.hidden = false;
      setHTML(strip, status.map(x => {
        const me = x.id === ctx.uid;
        const kick = ctx.isHost && !x.done && !me
          ? `<button class="kick-btn" data-kick="${esc(x.id)}" title="Remove from room" aria-label="Remove ${esc(ctx.name(x.id))}">✕</button>` : '';
        return `<span class="status-chip ${x.done ? 'done' : 'waiting'}">${avatarHTML(ctx.player(x.id), 'sm')}<span>${esc(me ? 'You' : ctx.name(x.id))}</span><b>${x.done ? '✓' : '…'}</b>${kick}</span>`;
      }).join(''));
    } else {
      prog.hidden = true;
      strip.hidden = true;
    }

    const tk = (g.phase === 'play' || g.phase === 'setup') && g.endsAt ? `${g.startedAt}:${g.round}:${g.phase}:${g.endsAt}` : null;
    if (tk !== this.timerKey) {
      this.timerKey = tk;
      this.stopTimer?.();
      this.stopTimer = null;
      const t = q('[data-timer]');
      t.hidden = !tk;
      if (tk) this.stopTimer = countdown(t, g.endsAt, () => db.now(), () => this.hostCheck());
    }

    q('[data-chaos]').hidden = !(g.phase === 'reveal' && g.result?.chaos);

    const riv = q('[data-rivalry]');
    if (ctx.settings.modes?.rivalry && g.phase !== 'final') {
      const r = this.ranking(ctx).slice(0, 2);
      riv.hidden = r.length < 2;
      if (r.length === 2) setHTML(riv, `🥊 <strong>${esc(r[0].player.nickname)}</strong> ${r[0].score}... ${r[1].score} <strong>${esc(r[1].player.nickname)}</strong>`);
    } else riv.hidden = true;

    setHTML(q('[data-hostbar]'), this.hostBarHTML(ctx));
    setHTML(q('[data-scores]'), leaderboardHTML(this.ranking(ctx)));
  }

  // Who still needs to answer or vote right now (null when nobody is waited on).
  statusList(ctx) {
    const g = ctx.game || {};
    if (g.phase === 'play' || g.phase === 'setup') return this.eligibleIds(ctx).map(id => ({ id, done: ctx.votes[id] != null }));
    if (g.phase === 'reveal' && this.mod.revealStatus) return this.mod.revealStatus(ctx);
    return null;
  }

  pendingNames(ctx) {
    return (this.statusList(ctx) || []).filter(x => !x.done).map(x => ctx.name(x.id));
  }

  hostBarHTML(ctx) {
    const g = ctx.game || {};
    if (!ctx.isHost) {
      return g.phase === 'reveal' && (!this.mod.finalize || g.result?.final) ? '<p class="muted tiny center">Waiting for the host to continue…</p>' : '';
    }
    const b = (act, label, cls = 'btn-ghost') => `<button class="btn ${cls}" data-host="${act}">${label}</button>`;
    switch (g.phase) {
      case 'setup': return b('start-now', 'Start now ▶', 'btn-primary') + b('end-game', 'End game');
      case 'play': return b('reveal', 'Reveal now 👀') + b('skip', 'Skip ⏭') + b('end-game', 'End game');
      case 'reveal':
        if (this.mod.finalize && !g.result?.final) return b('finalize', 'Show results 🏁', 'btn-primary') + b('end-game', 'End game');
        return b('next', g.round >= g.total ? 'See final results 🏁' : 'Next round ▶', 'btn-primary') + b('end-game', 'End game');
      default: return '';
    }
  }

  ranking(ctx) {
    return ctx.allPlayers
      .map(p => ({ player: p, score: this.scores[p.id] || 0 }))
      .sort((a, b) => b.score - a.score);
  }

  finalHTML(ctx) {
    const rows = this.ranking(ctx);
    const top = rows[0];
    const scored = top && top.score > 0;
    const tie = scored && rows[1] && rows[1].score === top.score;
    if (!this.celebrated) { this.celebrated = true; setTimeout(() => confetti(), 200); }
    const heading = !scored ? "That's a wrap! 🎬" : tie ? "It's a tie at the top!" : `${esc(top.player.nickname)} wins!`;
    return `
      <div class="final">
        ${ctx.game.note ? `<p class="note">${esc(ctx.game.note)}</p>` : ''}
        ${this.mod.finalExtra ? this.mod.finalExtra(ctx) : ''}
        <div class="winner">
          ${scored && !tie ? avatarHTML(top.player, 'xl') : '<span class="state-emoji">🏁</span>'}
          <h2>${heading}</h2>
          ${scored ? `<p class="muted">${top.score} point${top.score === 1 ? '' : 's'}</p>` : ''}
        </div>
        ${scored ? leaderboardHTML(rows) : ''}
        <h3>Session stats</h3>
        ${statsHTML(this.stats, ctx.allPlayers, this.scores)}
        ${historyHTML(this.history)}
        ${ctx.isHost ? `
          <div class="row center wrap final-actions">
            <button class="btn btn-primary" data-host="rematch">🔁 Rematch</button>
            <button class="btn btn-ghost" data-host="lobby">🎮 Pick another game</button>
            <button class="btn btn-danger" data-host="end-room">End room</button>
          </div>`
        : '<p class="muted center">The host can start a rematch or pick another game.</p>'}
      </div>`;
  }
}
