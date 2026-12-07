/**
 * Playverse — secure photo cleanup helper (Google Apps Script, V8 runtime)
 *
 * WHAT IT DOES
 *   • doPost            The host of an ENDED room asks for that room's photos to be deleted.
 *   • scheduledCleanup  Time trigger (every 6 h): retries failed deletions, deletes photos of
 *                       ended / abandoned / deleted rooms (target: within 24 h), and — if the
 *                       optional janitor is set up — purges stale room data from Firebase.
 *
 * SECURITY
 *   • The Cloudinary API secret lives ONLY in Script Properties. It is never in code,
 *     never returned to the browser and never logged.
 *   • A request carries only a room code and the caller's Firebase ID token.
 *   • Firebase security rules are the gate: only the HOST of an ENDED room can mark the
 *     room's cleanup as "running". If Firebase refuses that write, nothing is deleted.
 *   • Asset IDs come from the verified room record and must start with
 *     <ROOT_FOLDER>/rooms/<ROOM>/ — a request can never name assets or paths.
 *   • ID tokens, secrets and player details are never logged.
 *
 * SCRIPT PROPERTIES  (Project Settings → Script Properties)
 *   CLOUDINARY_CLOUD_NAME   required
 *   CLOUDINARY_API_KEY      required
 *   CLOUDINARY_API_SECRET   required  (secret — only ever stored here)
 *   FIREBASE_DATABASE_URL   required  e.g. https://your-project-default-rtdb.asia-southeast1.firebasedatabase.app
 *   FIREBASE_API_KEY        recommended — the PUBLIC web API key from config.js. Enables token
 *                           checks, abandoned-room detection and the optional janitor.
 *   ROOT_FOLDER             optional, default "Playverse" (must match config.js → cloudinary.rootFolder)
 */

const ROOM_RE = /^[A-Z0-9]{6}$/;
const MAX_RUN_MS = 270000;          // stop scheduled work after 4.5 min (Apps Script limit: 6 min)
const ABANDON_MS = 18 * 3600000;    // idle 18 h = abandoned; with a 6-hourly trigger ≈ 24 h target
const ENDED_PURGE_MS = 3600000;     // ended rooms' data can be purged after 1 h
const STALE_ROOM_MS = 24 * 3600000; // any room idle 24 h can be purged
const MAX_TRIES = 20;
const PROPS = PropertiesService.getScriptProperties();

// ═════════════ Web app ═════════════

function doGet() {
  return json_({ ok: true, service: 'playverse-cleanup', time: new Date().toISOString() });
}

function doPost(e) {
  let roomId = '';
  let authorized = false;
  try {
    let body;
    try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
    catch (x) { return json_(reject_('Malformed request.')); }

    if (body.action !== 'cleanupRoom') return json_(reject_('Unknown action.'));
    roomId = String(body.roomId || '').trim();
    const idToken = String(body.idToken || '');
    if (!ROOM_RE.test(roomId)) return json_(reject_('Invalid room code.'));
    if (idToken.length < 100 || idToken.length > 5000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(idToken)) {
      return json_(reject_('Invalid sign-in token.'));
    }

    const cache = CacheService.getScriptCache();
    const recent = cache.get('done:' + roomId);
    if (recent) return json_(JSON.parse(recent));

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(25000)) {
      return json_({ ok: false, status: 'pending', message: 'The cleanup service is busy. Scheduled cleanup will retry.' });
    }
    try {
      const result = cleanupRoomForHost_(roomId, idToken, () => { authorized = true; });
      if (result.status === 'done') cache.put('done:' + roomId, JSON.stringify(result), 120);
      return json_(result);
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    log_('error', roomId || '-', safeMsg_(err));
    if (authorized) queueRoom_(roomId);
    return json_({ ok: false, status: 'pending', message: 'Cleanup could not finish right now. Scheduled cleanup will retry.' });
  }
}

function cleanupRoomForHost_(roomId, idToken, onAuthorized) {
  const c = config_();

  // 1. Optional extra check: Google verifies the token and tells us whose it is.
  let uid = null;
  if (c.apiKey) {
    uid = lookupUid_(c, idToken);
    if (!uid) return reject_('Sign-in could not be verified. Please try again.');
  }

  // 2. The room must exist, be ended, and (if we know the uid) belong to this host.
  const info = fb_(c, 'get', 'rooms/' + roomId + '/roomInfo', idToken);
  if (!info.ok) return reject_('Could not read the room.');
  if (!info.data) return reject_('Room not found.');
  if (info.data.status !== 'ended') return reject_('This room has not ended yet.');
  if (uid && info.data.hostId !== uid) return reject_('Only the host can request cleanup.');

  // 3. The decisive check, enforced by Firebase security rules:
  //    only the HOST of an ENDED room may set cleanup.status = "running".
  const claim = fb_(c, 'patch', 'rooms/' + roomId + '/cleanup', idToken, { status: 'running', startedAt: { '.sv': 'timestamp' } });
  if (!claim.ok) return reject_('Firebase did not authorise this cleanup.');
  onAuthorized();

  // 4. Asset IDs come from the verified room record and must sit in this room's folder.
  const prefix = roomPrefix_(c, roomId);
  const playersRes = fb_(c, 'get', 'rooms/' + roomId + '/players', idToken);
  const players = (playersRes.ok && playersRes.data) || {};
  const ids = [];
  Object.keys(players).forEach(id => {
    const a = players[id] && players[id].avatar;
    if (a && a.type === 'photo' && typeof a.publicId === 'string' && a.publicId.indexOf(prefix) === 0) ids.push(a.publicId);
  });

  const res = deleteRoomPhotos_(c, roomId, ids);

  // 5. Record the result. Never mark photos deleted unless Cloudinary confirmed it.
  const prev = fb_(c, 'get', 'rooms/' + roomId + '/cleanup/retryCount', idToken);
  const retryCount = (prev.ok && typeof prev.data === 'number') ? prev.data : 0;
  fb_(c, 'patch', 'rooms/' + roomId + '/cleanup', idToken, {
    status: res.ok ? 'done' : 'failed',
    completedAt: { '.sv': 'timestamp' },
    deleted: res.deleted,
    failed: res.failed,
    retryCount: res.ok ? retryCount : retryCount + 1
  });

  if (res.ok) {
    const upd = {};
    Object.keys(players).forEach(id => {
      const a = players[id] && players[id].avatar;
      if (a && a.type === 'photo') upd[id + '/avatar'] = { type: 'emoji', value: String(a.value || '🙂').slice(0, 16) };
    });
    if (Object.keys(upd).length) fb_(c, 'patch', 'rooms/' + roomId + '/players', idToken, upd);
    unqueue_(roomId);
  } else {
    queueRoom_(roomId);
  }

  log_(res.ok ? 'done' : 'failed', roomId, 'deleted=' + res.deleted + ' failed=' + res.failed);
  return res.ok
    ? { ok: true, status: 'done', deleted: res.deleted }
    : { ok: false, status: 'pending', deleted: res.deleted, message: 'Some photos could not be deleted yet. Scheduled cleanup will retry.' };
}

// ═════════════ Scheduled cleanup ═════════════

function scheduledCleanup() {
  const deadline = Date.now() + MAX_RUN_MS;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    const c = config_();

    // 1. Retry queued rooms. These were verified as ended by their host earlier.
    const queue = getQueue_();
    for (let i = 0; i < queue.length && Date.now() < deadline; i++) {
      const item = queue[i];
      const res = deleteRoomPhotos_(c, item.room, []);
      if (res.ok) {
        unqueue_(item.room);
        log_('retry-done', item.room, 'deleted=' + res.deleted);
      } else {
        item.tries = (item.tries || 0) + 1;
        if (item.tries >= MAX_TRIES) {
          unqueue_(item.room);
          log_('gave-up', item.room, 'after ' + item.tries + ' tries — check Cloudinary manually');
        } else {
          updateQueueItem_(item);
          log_('retry-failed', item.room, 'try ' + item.tries);
        }
      }
    }

    // 2. Sweep the Cloudinary folders for rooms that are ended, abandoned or gone.
    const token = janitorToken_(c);
    if (!token) {
      log_('warn', '-', 'FIREBASE_API_KEY missing or janitor sign-in failed: abandoned-room checks skipped.');
      return;
    }
    const byRoom = listRoomAssets_(c, deadline);
    Object.keys(byRoom).forEach(code => {
      if (Date.now() > deadline) return;
      const state = roomState_(c, code, token);
      if (state === 'active' || state === 'unknown') return;   // never delete photos of an active room
      const res = deleteRoomPhotos_(c, code, byRoom[code]);
      log_(res.ok ? 'swept' : 'sweep-failed', code, state + ' deleted=' + res.deleted + ' failed=' + res.failed);
      if (!res.ok) queueRoom_(code);
    });

    // 3. Optional janitor: purge stale room data (needs the janitor UID in the rules).
    purgeStaleRooms_(c, token, deadline);
  } catch (err) {
    log_(err && err.quota ? 'quota' : 'error', '-', safeMsg_(err));
  } finally {
    lock.releaseLock();
  }
}

function roomState_(c, code, token) {
  const r = fb_(c, 'get', 'rooms/' + code + '/roomInfo', token);
  if (!r.ok) return 'unknown';
  const info = r.data;
  if (!info) return 'missing';
  if (info.status === 'ended') return 'ended';
  if (Date.now() - (info.lastActivityAt || 0) > ABANDON_MS) return 'abandoned';
  return 'active';
}

function purgeStaleRooms_(c, token, deadline) {
  const list = fb_(c, 'get', 'rooms', token, null, { shallow: 'true' });
  if (!list.ok || !list.data) return;   // janitor UID not in rules → 401, which is fine
  let purged = 0;
  const codes = Object.keys(list.data);
  for (let i = 0; i < codes.length && purged < 100 && Date.now() < deadline; i++) {
    const code = codes[i];
    if (!ROOM_RE.test(code) || isQueued_(code)) continue;
    const r = fb_(c, 'get', 'rooms/' + code + '/roomInfo', token);
    if (!r.ok || !r.data) continue;
    const last = r.data.lastActivityAt || 0;
    const stale = (r.data.status === 'ended' && Date.now() - last > ENDED_PURGE_MS) || Date.now() - last > STALE_ROOM_MS;
    if (!stale) continue;
    if (fb_(c, 'delete', 'rooms/' + code, token).ok) purged++;
  }
  if (purged) log_('purged', '-', purged + ' stale rooms');
}

// ═════════════ Cloudinary ═════════════

function roomPrefix_(c, code) { return c.root + '/rooms/' + code + '/'; }

function deleteRoomPhotos_(c, code, ids) {
  let deleted = 0, failed = 0;
  const prefix = roomPrefix_(c, code);
  const safeIds = (ids || []).filter(id => typeof id === 'string' && id.indexOf(prefix) === 0);

  // a) the exact assets listed in the room record
  for (let i = 0; i < safeIds.length; i += 100) {
    const r = cld_(c, 'delete', '/resources/image/upload', { 'public_ids[]': safeIds.slice(i, i + 100) });
    if (!r.ok) { failed += Math.min(100, safeIds.length - i); continue; }
    const n = countDeleted_(r.data); deleted += n.deleted; failed += n.failed;
  }

  // b) everything else in the room folder (replaced photos, players who left)
  for (let pass = 0; pass < 5; pass++) {
    const r = cld_(c, 'delete', '/resources/image/upload', { prefix: prefix });
    if (!r.ok) { failed++; break; }
    const n = countDeleted_(r.data); deleted += n.deleted; failed += n.failed;
    if (!r.data || !r.data.partial) break;
  }

  // c) best effort: remove the now-empty room folder
  if (!failed) {
    const path = prefix.replace(/\/$/, '').split('/').map(encodeURIComponent).join('/');
    cld_(c, 'delete', '/folders/' + path, null);
  }
  return { ok: failed === 0, deleted: deleted, failed: failed };
}

function countDeleted_(data) {
  let deleted = 0, failed = 0;
  const map = (data && data.deleted) || {};
  Object.keys(map).forEach(k => {
    if (map[k] === 'deleted') deleted++;
    else if (map[k] !== 'not_found') failed++;   // not_found = already gone
  });
  return { deleted: deleted, failed: failed };
}

function listRoomAssets_(c, deadline) {
  const base = c.root + '/rooms/';
  const byRoom = {};
  let cursor = null, pages = 0;
  do {
    const params = { prefix: base, max_results: 500 };
    if (cursor) params.next_cursor = cursor;
    const r = cld_(c, 'get', '/resources/image/upload', params);
    if (!r.ok) throw new Error('Cloudinary list failed (HTTP ' + r.code + ')');
    (r.data.resources || []).forEach(res => {
      const m = String(res.public_id).slice(base.length).match(/^([A-Z0-9]{6})\//);
      if (m) (byRoom[m[1]] = byRoom[m[1]] || []).push(res.public_id);
    });
    cursor = r.data.next_cursor;
    pages++;
  } while (cursor && pages < 10 && Date.now() < deadline);
  return byRoom;
}

function cld_(c, method, path, params) {
  let url = 'https://api.cloudinary.com/v1_1/' + encodeURIComponent(c.cloud) + path;
  const qs = [];
  if (params) {
    Object.keys(params).forEach(k => {
      const v = params[k];
      (Array.isArray(v) ? v : [v]).forEach(x => qs.push(encodeURIComponent(k) + '=' + encodeURIComponent(x)));
    });
  }
  if (qs.length) url += '?' + qs.join('&');
  const res = UrlFetchApp.fetch(url, {
    method: method,
    muteHttpExceptions: true,
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(c.key + ':' + c.secret) }
  });
  const code = res.getResponseCode();
  let data = null;
  try { data = JSON.parse(res.getContentText()); } catch (e) { /* not JSON */ }
  if (code === 420 || code === 429) {
    const err = new Error('Cloudinary rate limit or free quota reached (HTTP ' + code + ')');
    err.quota = true;
    throw err;
  }
  return { ok: code >= 200 && code < 300, code: code, data: data };
}

// ═════════════ Firebase ═════════════

function fb_(c, method, path, token, body, query) {
  const qs = ['auth=' + encodeURIComponent(token)];
  if (query) Object.keys(query).forEach(k => qs.push(encodeURIComponent(k) + '=' + encodeURIComponent(query[k])));
  const opts = { method: method, muteHttpExceptions: true, contentType: 'application/json' };
  if (body !== undefined && body !== null) opts.payload = JSON.stringify(body);
  const res = UrlFetchApp.fetch(c.dbUrl + '/' + path + '.json?' + qs.join('&'), opts);
  const code = res.getResponseCode();
  let data = null;
  try { data = JSON.parse(res.getContentText()); } catch (e) { /* empty */ }
  return { ok: code >= 200 && code < 300, code: code, data: data };
}

function lookupUid_(c, idToken) {
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(c.apiKey), {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) return null;
  const users = JSON.parse(r.getContentText()).users || [];
  return (users[0] && users[0].localId) || null;
}

// The janitor is an anonymous Firebase user owned by this script. It can read
// roomInfo (any signed-in user can), and — only if you paste its UID into the
// rules — list rooms to purge stale data.
function janitorToken_(c) {
  if (!c.apiKey) return null;
  const cache = CacheService.getScriptCache();
  const cached = cache.get('janitor:token');
  if (cached) return cached;

  let idToken = null;
  const refresh = PROPS.getProperty('JANITOR_REFRESH_TOKEN');
  if (refresh) {
    const r = UrlFetchApp.fetch('https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(c.apiKey), {
      method: 'post', payload: { grant_type: 'refresh_token', refresh_token: refresh }, muteHttpExceptions: true
    });
    if (r.getResponseCode() === 200) {
      const d = JSON.parse(r.getContentText());
      idToken = d.id_token;
      if (d.refresh_token) PROPS.setProperty('JANITOR_REFRESH_TOKEN', d.refresh_token);
    }
  }
  if (!idToken) {
    const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + encodeURIComponent(c.apiKey), {
      method: 'post', contentType: 'application/json', payload: JSON.stringify({ returnSecureToken: true }), muteHttpExceptions: true
    });
    if (r.getResponseCode() !== 200) {
      log_('warn', '-', 'Janitor sign-in failed (HTTP ' + r.getResponseCode() + '). Is Anonymous sign-in enabled?');
      return null;
    }
    const d = JSON.parse(r.getContentText());
    idToken = d.idToken;
    PROPS.setProperty('JANITOR_REFRESH_TOKEN', d.refreshToken);
    PROPS.setProperty('JANITOR_UID', d.localId);
  }
  cache.put('janitor:token', idToken, 3000);
  return idToken;
}

// ═════════════ Queue, log, helpers ═════════════

function getQueue_() {
  try { return JSON.parse(PROPS.getProperty('CLEANUP_QUEUE') || '[]'); } catch (e) { return []; }
}
function saveQueue_(q) { PROPS.setProperty('CLEANUP_QUEUE', JSON.stringify(q.slice(-150))); }
function queueRoom_(room) {
  if (!ROOM_RE.test(room)) return;
  const q = getQueue_();
  if (!q.some(x => x.room === room)) { q.push({ room: room, tries: 0, since: Date.now() }); saveQueue_(q); }
}
function unqueue_(room) { saveQueue_(getQueue_().filter(x => x.room !== room)); }
function isQueued_(room) { return getQueue_().some(x => x.room === room); }
function updateQueueItem_(item) { saveQueue_(getQueue_().map(x => (x.room === item.room ? item : x))); }

function log_(event, room, detail) {
  const entry = { t: new Date().toISOString(), event: event, room: room, detail: String(detail || '').slice(0, 160) };
  console.log(JSON.stringify(entry));
  try {
    const log = JSON.parse(PROPS.getProperty('CLEANUP_LOG') || '[]');
    log.push(entry);
    PROPS.setProperty('CLEANUP_LOG', JSON.stringify(log.slice(-40)));
  } catch (e) { /* the log is best effort */ }
}

function safeMsg_(err) {
  return String((err && err.message) || err)
    .replace(/auth=[^&\s"]+/g, 'auth=***')
    .replace(/[\w-]{20,}\.[\w-]{20,}\.[\w-]{10,}/g, '***')
    .slice(0, 300);
}

function reject_(message) { return { ok: false, status: 'rejected', message: message }; }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function config_() {
  const p = PROPS.getProperties();
  const need = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET', 'FIREBASE_DATABASE_URL'];
  const missing = need.filter(k => !p[k]);
  if (missing.length) throw new Error('Missing Script Properties: ' + missing.join(', '));
  return {
    cloud: p.CLOUDINARY_CLOUD_NAME.trim(),
    key: p.CLOUDINARY_API_KEY.trim(),
    secret: p.CLOUDINARY_API_SECRET.trim(),
    dbUrl: p.FIREBASE_DATABASE_URL.trim().replace(/\/+$/, ''),
    apiKey: (p.FIREBASE_API_KEY || '').trim(),
    root: (p.ROOT_FOLDER || 'Playverse').trim().replace(/^\/+|\/+$/g, '')
  };
}

// ═════════════ Run these by hand from the editor ═════════════

/** Creates (or replaces) the 6-hourly cleanup trigger. */
function setupTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'scheduledCleanup')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('scheduledCleanup').timeBased().everyHours(6).create();
  console.log('✅ scheduledCleanup will run every 6 hours.');
}

/** Checks your Script Properties and connections. */
function testSetup() {
  const c = config_();
  const ping = cld_(c, 'get', '/ping', null);
  console.log('Cloudinary Admin API: ' + (ping.ok ? '✅ OK' : '❌ FAILED (HTTP ' + ping.code + ') — check cloud name / API key / secret'));
  const r = UrlFetchApp.fetch(c.dbUrl + '/.json?shallow=true', { muteHttpExceptions: true });
  const code = r.getResponseCode();
  console.log('Firebase database: HTTP ' + code + (code === 401 || code === 403 ? ' ✅ reachable and locked by rules (expected)' : code === 404 ? ' ❌ wrong FIREBASE_DATABASE_URL?' : ''));
  if (c.apiKey) {
    const t = janitorToken_(c);
    console.log('Janitor sign-in: ' + (t ? '✅ OK (uid ' + PROPS.getProperty('JANITOR_UID') + ')' : '❌ FAILED — enable Anonymous sign-in and check FIREBASE_API_KEY'));
  } else {
    console.log('⚠️ FIREBASE_API_KEY not set: abandoned-room checks are disabled.');
  }
  console.log('Queued rooms: ' + getQueue_().length);
}

/** Prints the janitor UID to paste into assets/firebase/database.rules.json (optional). */
function setupJanitor() {
  const c = config_();
  if (!janitorToken_(c)) { console.log('❌ Janitor sign-in failed. Set FIREBASE_API_KEY and enable Anonymous sign-in.'); return; }
  console.log('Janitor UID: ' + PROPS.getProperty('JANITOR_UID'));
  console.log("In assets/firebase/database.rules.json replace 'JANITOR_UID_NOT_SET' with this UID and publish the rules.");
}

/** Shows the recent cleanup log and the retry queue. */
function showLog() {
  console.log('Recent log:\n' + JSON.parse(PROPS.getProperty('CLEANUP_LOG') || '[]').map(e => `${e.t}  ${e.event}  ${e.room}  ${e.detail}`).join('\n'));
  console.log('Queue: ' + JSON.stringify(getQueue_()));
}

/** Runs the scheduled cleanup once, right now. */
function runCleanupNow() { scheduledCleanup(); showLog(); }
