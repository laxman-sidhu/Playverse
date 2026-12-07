// Room lifecycle: create / join / presence / host transfer / end + photo cleanup.
// All room state lives in the realtime database (see database.js).
//
// Database layout (see database.rules.json):
//   rooms/<CODE>/roomInfo        readable by any signed-in user who knows the code (needed to join)
//   rooms/<CODE>/settings|players|game|votes|scores|history|reactions|cleanup   members only
//   rooms/<CODE>/secret/<uid>    readable only by that player (private roles)
//   rooms/<CODE>/hostOnly        readable only by the host (hidden answers)
import { CONFIG, FEATURES } from './config.js';
import { db } from './database.js';
import { ensureUser, getIdToken } from './auth.js';
import { roomCode, isRoomCode, lsGet, lsSet } from './utils.js';

const L = CONFIG.limits;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(+n || lo)));

export const roomPath = (code, sub = '') => `rooms/${code}${sub ? '/' + sub : ''}`;

export const ROOM_ERRORS = {
  invalid: 'Room codes are 6 letters or numbers, like ABCD12.',
  missing: "We couldn't find that room. Double-check the code with your friend.",
  ended: 'That room has already ended. Ask the host to create a new one.',
  expired: 'That room expired after 24 hours without activity.'
};

export function inviteLink(code) {
  let base = CONFIG.appUrl || location.origin + location.pathname;
  if (!/\/$|\.html$/.test(base)) base += '/';
  return `${base}?room=${encodeURIComponent(code)}`;
}

export async function createRoom(gameId, settings = {}) {
  await db.init();
  const uid = await ensureUser();

  let recent = [];
  try { recent = JSON.parse(lsGet('created', '[]')).filter(t => Date.now() - t < 3600e3); } catch { /* ignore */ }
  if (recent.length >= L.maxRoomsPerHour) {
    throw new Error('You have created a lot of rooms in the last hour. Please wait a little before creating another.');
  }

  const cleanSettings = {
    
    totalRounds: clamp(settings.totalRounds || 10, 1, L.maxRounds),
    categories: settings.categories || [],
    gameOptions: settings.gameOptions || {}
  };

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = roomCode();
    const info = { roomId: code, gameId, hostId: uid, status: 'waiting', createdAt: db.TS(), lastActivityAt: db.TS() };
    const { committed } = await db.tx(roomPath(code, 'roomInfo'), cur => (cur === null ? info : undefined));
    if (!committed) continue;               // code already taken → try another
    await db.set(roomPath(code, 'settings'), cleanSettings);
    recent.push(Date.now());
    lsSet('created', JSON.stringify(recent));
    return code;
  }
  throw new Error("Couldn't find a free room code. Please try again.");
}

// Checks a room before joining (without becoming a member).
export async function peekRoom(code) {
  if (!isRoomCode(code)) return { ok: false, reason: 'invalid' };
  await db.init();
  await ensureUser();
  const info = await db.get(roomPath(code, 'roomInfo'));
  if (!info) return { ok: false, reason: 'missing' };
  if (info.status === 'ended') return { ok: false, reason: 'ended', info };
  if (db.now() - (info.lastActivityAt || 0) > L.roomTTLHours * 3600e3) return { ok: false, reason: 'expired', info };
  return { ok: true, info };
}

// If this browser is already a member (page refresh, reconnect), returns { uid, me }.
export async function existingMembership(code) {
  if (!isRoomCode(code)) return null;
  await db.init();
  const uid = await ensureUser();
  try {
    const me = await db.get(roomPath(code, `players/${uid}`));
    return me ? { uid, me } : null;
  } catch { return null; }
}

export async function joinRoom(code, { nickname, avatar }) {
  await db.init();
  const uid = await ensureUser();
  const p = roomPath(code, `players/${uid}`);
  const existing = await db.get(p).catch(() => null);
  const base = { nickname, avatar, connected: true, lastSeen: db.TS() };
  if (existing) await db.update(p, base);
  else await db.set(p, { ...base, isReady: false, joinedAt: db.TS() });

  
  lsSet('lastRoom', code);
  return new RoomSession(code, uid);
}

export const resumeRoom = (code, uid) => new RoomSession(code, uid);



export class RoomSession {
  constructor(code, uid) {
    this.code = code;
    this.uid = uid;
    this.info = null;
    this.settings = {};
    this.players = {};
    this.connected = true;
    this._subs = [];
    this._timers = [];
    this._handlers = new Set();
    this._alive = false;
    this._left = false;
  }

  path(sub = '') { return roomPath(this.code, sub); }
  get isHost() { return !!this.info && this.info.hostId === this.uid; }
  get me() { return this.players[this.uid] || null; }
  get status() { return this.info?.status || 'waiting'; }
  player(id) { const p = this.players[id]; return p ? { id, ...p } : null; }
  name(id) { return this.players[id]?.nickname || 'Someone'; }
  playerList() {
    return Object.entries(this.players).map(([id, p]) => ({ id, ...p }))
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  }
  activePlayers() { return this.playerList().filter(p => p.connected !== false); }

  // Events: info, settings, players, joined, left, hostChanged, status,
  //         connection, removed, gone, error
  on(fn) { this._handlers.add(fn); return () => this._handlers.delete(fn); }
  emit(type, data) {
    for (const h of [...this._handlers]) {
      try { h(type, data, this); } catch (e) { console.error(e); }
    }
  }

  start() {
    if (this._alive) return;
    this._alive = true;
    db.online();
    const onErr = e => this.emit(/permission/i.test(`${e?.code} ${e?.message}`) ? 'removed' : 'error', e);

    this._subs.push(db.on(this.path('roomInfo'), v => {
      const prev = this.info;
      this.info = v;
      if (!v) { this.emit('gone'); return; }
      if (prev && prev.hostId !== v.hostId) this.emit('hostChanged', { hostId: v.hostId, name: this.name(v.hostId) });
      if (prev && prev.status !== v.status) this.emit('status', v.status);
      this.emit('info', v);
    }, onErr));

    this._subs.push(db.on(this.path('settings'), v => {
      this.settings = v || {};
      this.emit('settings', this.settings);
    }, onErr));

    this._subs.push(db.on(this.path('players'), v => {
      const prev = this.players;
      const hadAny = Object.keys(prev).length > 0;
      this.players = v || {};
      if (prev[this.uid] && !this.players[this.uid] && this.status !== 'ended' && !this._left) this.emit('removed');
      if (hadAny) {
        for (const id of Object.keys(this.players)) if (!prev[id]) this.emit('joined', this.player(id));
        for (const id of Object.keys(prev)) if (!this.players[id]) this.emit('left', { id, ...prev[id] });
      }
      this.emit('players', this.players);
    }, onErr));

    this._subs.push(db.onConnected(c => {
      const was = this.connected;
      this.connected = c;
      if (was !== c) this.emit('connection', c);
      if (c) this.markOnline();
    }));

    this._timers.push(setInterval(() => this.housekeeping(), 10000));
  }

  // Presence: mark online now, and let the server mark us offline if the
  // connection drops (tab closed, phone locked, network lost).
  async markOnline() {
    if (!this._alive || this._left) return;
    const p = this.path(`players/${this.uid}`);
    db.onDisconnectUpdate(p, { connected: false, lastSeen: db.TS() });
    try { await db.update(p, { connected: true, lastSeen: db.TS() }); } catch { /* removed or room ended */ }
  }

  async housekeeping() {
    if (!this._alive || !this.info || !this.connected || this.status === 'ended') return;
    const now = db.now();
    const hostId = this.info.hostId;
    const host = this.players[hostId];
    const hostGone = !host || (host.connected === false && now - (host.lastSeen || 0) > L.hostGraceMs);

    // Host transfer: the longest-connected remaining human claims host, using a transaction.
    if (!this.isHost && hostGone) {
      const next = this.activePlayers().find(p => p.id !== hostId && !p.isBot);
      if (next?.id === this.uid) await this.claimHost(hostId);
    }

    if (this.isHost) {
      if (now - (this.info.lastActivityAt || 0) > L.heartbeatMs) this.touch();
      // Players offline for a long time are removed (short drops are tolerated).
      for (const p of this.playerList()) {
        if (p.id !== this.uid && !p.isBot && p.connected === false && now - (p.lastSeen || 0) > L.playerRemoveMs) {
          db.remove(this.path(`players/${p.id}`)).catch(() => {});
        }
      }
    }
  }

  async claimHost(oldHostId) {
    try {
      const r = await db.tx(this.path('roomInfo/hostId'), cur => (cur === oldHostId ? this.uid : undefined));
      if (r.committed) await this.touch();
    } catch (e) { console.warn('Host claim failed', e?.code || e); }
  }

  touch() { return db.update(this.path('roomInfo'), { lastActivityAt: db.TS() }).catch(() => {}); }

  // ── Own player record ─────────────────────────────────────
  setReady(isReady) { return db.update(this.path(`players/${this.uid}`), { isReady: !!isReady }); }
  setProfile({ nickname, avatar }) { return db.update(this.path(`players/${this.uid}`), { nickname, avatar }); }

  // ── Host actions ──────────────────────────────────────────
  requireHost() { if (!this.isHost) throw new Error('Only the host can do that.'); }

  async updateSettings(patch) {
    this.requireHost();
    await db.update(this.path('settings'), patch);
  }

  async setGame(gameId) {
    this.requireHost();
    await db.update(this.path(), {
      'roomInfo/gameId': gameId,
      'roomInfo/lastActivityAt': db.TS(),
      'settings/categories': null,
      'settings/gameOptions': null
    });
  }

  async setStatus(status) {
    this.requireHost();
    await db.update(this.path('roomInfo'), { status, lastActivityAt: db.TS() });
  }

  async transferHost(toId) {
    this.requireHost();
    if (!this.players[toId]) throw new Error('That player is no longer in the room.');
    await db.update(this.path('roomInfo'), { hostId: toId, lastActivityAt: db.TS() });
  }

  // Ends the room for everyone, clears temporary state and requests photo cleanup.
  // Returns { status: 'done'|'pending'|'none'|'skipped', message }.
  async endRoom() {
    this.requireHost();
    await db.update(this.path(), {
      'roomInfo/status': 'ended',
      'roomInfo/endedAt': db.TS(),
      'roomInfo/lastActivityAt': db.TS(),
      'cleanup/status': 'pending',
      'cleanup/requestedAt': db.TS(),
      game: null, votes: null, reactions: null, secret: null, hostOnly: null, guesses: null, chat: null
    });
    return this.requestCleanup();
  }

  async requestCleanup() {
    
    if (!FEATURES.cloudinary) {
      await db.update(this.path('cleanup'), { status: 'none' }).catch(() => {});
      return { status: 'none', message: 'Photo uploads are not enabled on this site, so there is nothing to delete.' };
    }
    if (!FEATURES.cleanup) {
      return { status: 'pending', message: "Photo cleanup isn't configured on this site, so photos could not be deleted automatically." };
    }
    try {
      const idToken = await getIdToken();
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 25000);
      let res;
      try {
        res = await fetch(CONFIG.appsScript.cleanupEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // simple request: no CORS preflight
          body: JSON.stringify({ action: 'cleanupRoom', roomId: this.code, idToken }),
          redirect: 'follow',
          signal: ctl.signal
        });
      } finally { clearTimeout(timer); }
      const data = await res.json();
      if (data.status === 'done') {
        return {
          status: 'done',
          message: data.deleted ? `Deletion of ${data.deleted} photo(s) was confirmed.` : 'No photos needed deleting.'
        };
      }
      return { status: 'pending', message: data.message || 'Some photos could not be deleted yet. Scheduled cleanup will retry.' };
    } catch {
      return { status: 'pending', message: "Couldn't reach the cleanup service. Scheduled cleanup will retry (target: within 24 hours)." };
    }
  }

  // Leaving: hand host to someone else first; the last human out ends the room.
  async leave() {
    const others = this.activePlayers().filter(p => p.id !== this.uid && !p.isBot);
    let cleanup = null;
    try {
      if (this.status !== 'ended') {
        if (this.isHost && others.length) await this.transferHost(others[0].id);
        else if (this.isHost) cleanup = await this.endRoom();
        if (this.status !== 'ended' && !cleanup) {
          this._left = true;
          await db.cancelDisconnect(this.path(`players/${this.uid}`));
          await db.remove(this.path(`players/${this.uid}`));
        }
      }
    } catch (e) { console.warn(e); }
    await this.detach();
    return cleanup;
  }

  // Stop listening (navigating away, switching rooms). Does not remove the player.
  async detach() {
    if (!this._alive) return;
    this._alive = false;
    this._subs.forEach(off => { try { off(); } catch { /* ignore */ } });
    this._subs = [];
    this._timers.forEach(clearInterval);
    this._timers = [];
    const p = this.path(`players/${this.uid}`);
    await db.cancelDisconnect(p);
    if (!this._left && this.status !== 'ended' && this.players[this.uid]) {
      await db.update(p, { connected: false, lastSeen: db.TS() }).catch(() => {});
    }
    this._handlers.clear();
    db.offline();
  }
}
