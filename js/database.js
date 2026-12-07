// Thin wrapper over the realtime database used by the rest of the app.
import { loadFirebase, getFB } from './firebase.js';

let offset = 0;            // estimated server clock offset (ms)
let initPromise = null;

const fb = () => getFB();
const ref = p => fb().dbMod.ref(fb().db, p);

export const db = {
  // Loads the SDK once, and reconnects if a previous room closed the connection.
  async init() {
    if (!initPromise) {
      initPromise = loadFirebase()
        .then(f => {
          f.dbMod.onValue(f.dbMod.ref(f.db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
        })
        .catch(e => { initPromise = null; throw e; });
    }
    await initPromise;
    db.online();
  },

  TS: () => fb().dbMod.serverTimestamp(),
  now: () => Date.now() + offset,

  on(p, cb, onError) {
    return fb().dbMod.onValue(
      ref(p),
      s => cb(s.val()),
      e => { console.warn('Listener error', p, e?.code); onError?.(e); }
    );
  },

  async get(p) { return (await fb().dbMod.get(ref(p))).val(); },
  async set(p, v) { return fb().dbMod.set(ref(p), v); },

  // Multi-path update relative to p (keys may contain "/").
  async update(p, obj) { return fb().dbMod.update(ref(p), obj); },

  async remove(p) { return db.set(p, null); },

  // fn(current) returns the new value, or undefined to abort.
  async tx(p, fn) {
    const r = await fb().dbMod.runTransaction(ref(p), fn);
    return { committed: r.committed };
  },

  onDisconnectUpdate(p, obj) {
    fb().dbMod.onDisconnect(ref(p)).update(obj).catch(() => {});
  },

  async cancelDisconnect(p) {
    try { await fb().dbMod.onDisconnect(ref(p)).cancel(); } catch { /* ignore */ }
  },

  // Listen to the newest n children only (used by chat).
  onLast(p, n, cb) {
    const { query, orderByKey, limitToLast, onValue } = fb().dbMod;
    return onValue(query(ref(p), orderByKey(), limitToLast(n)), s => cb(s.val()), e => console.warn('Listener error', p, e?.code));
  },

  async push(p, v) { return fb().dbMod.push(ref(p), v); },

  onConnected(cb) {
    return fb().dbMod.onValue(ref('.info/connected'), s => cb(s.val() === true));
  },

  // Close the connection when not in a room, to keep simultaneous connections low.
  offline() { if (fb()) fb().dbMod.goOffline(fb().db); },
  online() { if (fb()) fb().dbMod.goOnline(fb().db); }
};
