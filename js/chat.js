// Small in-room chat shown on every game screen.
// Messages live at rooms/<CODE>/chat (members only); only the newest 40 are loaded.
// New messages also float up the screen (like reactions) while the panel is closed.
import { db } from './database.js';
import { esc, rateLimiter, friendlyError } from './utils.js';
import { avatarHTML, toast } from './ui.js';

function floatMessage(session, m) {
  const fx = document.getElementById('fx');
  if (!fx) return;
  const el = document.createElement('div');
  el.className = 'float-chat';
  const text = m.t.length > 80 ? m.t.slice(0, 79) + '…' : m.t;
  el.innerHTML = `${avatarHTML(session.player(m.u), 'sm')}<span><b>${esc(session.name(m.u))}</b> ${esc(text)}</span>`;
  el.style.left = `${12 + Math.random() * Math.max(0, window.innerWidth - 360)}px`;
  fx.append(el);
  setTimeout(() => el.remove(), 5000);
}

export function mountChat(session, host = document.body) {
  const wrap = document.createElement('div');
  wrap.className = 'chat';
  wrap.innerHTML = `
    <section class="chat-panel card" hidden aria-label="Room chat">
      <header class="chat-head"><strong>💬 Chat</strong><button type="button" class="chat-close" data-chat-toggle aria-label="Close chat">✕</button></header>
      <div class="chat-list" data-chat-list></div>
      <form class="chat-form" data-chat-form>
        <input name="msg" maxlength="200" autocomplete="off" placeholder="Type a message…" aria-label="Message">
        <button class="btn btn-primary btn-sm">Send</button>
      </form>
    </section>
    <button type="button" class="chat-fab" data-chat-toggle aria-label="Open chat">💬<span class="chat-badge" hidden>0</span></button>`;
  host.append(wrap);

  const panel = wrap.querySelector('.chat-panel');
  const list = wrap.querySelector('[data-chat-list]');
  const badge = wrap.querySelector('.chat-badge');
  const form = wrap.querySelector('[data-chat-form]');
  const canSend = rateLimiter(1000);
  let msgs = [], lastRead = null, lastFloat = null, ready = false;

  const setBadge = () => {
    const n = msgs.filter(([k, m]) => (!lastRead || k > lastRead) && m.u !== session.uid).length;
    badge.hidden = !n || !panel.hidden;
    badge.textContent = n > 9 ? '9+' : String(n);
  };

  const render = () => {
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    list.innerHTML = msgs.length ? msgs.map(([, m]) => {
      const mine = m.u === session.uid;
      return `<div class="chat-msg ${mine ? 'me' : ''}">
        ${mine ? '' : avatarHTML(session.player(m.u), 'sm')}
        <div class="chat-bubble">${mine ? '' : `<b>${esc(session.name(m.u))}</b>`}<p>${esc(m.t)}</p></div>
      </div>`;
    }).join('') : '<p class="tiny muted center">No messages yet. Say hi 👋</p>';
    if (nearBottom || !ready) list.scrollTop = list.scrollHeight;
  };

  const off = db.onLast(session.path('chat'), 40, v => {
    msgs = Object.entries(v || {})
      .filter(([, m]) => m && typeof m.t === 'string')
      .sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const newest = msgs.length ? msgs[msgs.length - 1][0] : null;
    if (!ready) { lastRead = newest; lastFloat = newest; }   // history isn't "new"
    else {
      const fresh = msgs.filter(([k, m]) => (!lastFloat || k > lastFloat) && m.u !== session.uid);
      if (panel.hidden) fresh.slice(-3).forEach(([, m]) => floatMessage(session, m));
      if (newest) lastFloat = newest;
    }
    if (!panel.hidden) lastRead = newest;
    render();
    ready = true;
    setBadge();
  });

  const toggle = show => {
    panel.hidden = !show;
    wrap.classList.toggle('open', show);
    if (show) {
      if (msgs.length) lastRead = msgs[msgs.length - 1][0];
      list.scrollTop = list.scrollHeight;
      form.msg.focus();
    }
    setBadge();
  };

  wrap.addEventListener('click', e => { if (e.target.closest('[data-chat-toggle]')) toggle(panel.hidden); });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const t = form.msg.value.trim().slice(0, 200);
    if (!t) return;
    if (!canSend()) { toast('Slow down a little 🙂', 'info', 1500); return; }
    form.msg.value = '';
    try { await db.push(session.path('chat'), { u: session.uid, t, at: db.TS() }); }
    catch (err) { form.msg.value = t; toast(friendlyError(err), 'error'); }
  });

  return () => { off(); wrap.remove(); };
}
