// Player profile: nickname, emoji avatar (pick one or type any emoji) and an optional photo.
import { esc, EMOJIS, pick, lsGet, lsSet, friendlyError } from './utils.js';
import { avatarHTML, toast } from './ui.js';
import { photoStatus, validatePhoto, processPhoto, uploadPhoto, blobToDataURL } from './storage.js';

export const CONSENT = 'Your photo is optional and will only be used in this room. It is intended to be deleted when the room ends or during automatic cleanup. Temporary copies may remain until deletion succeeds.';

export function cleanNickname(s) {
  return String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
}

// Returns the first emoji in a string (skin tones, flags and combined emoji included), or null.
export function firstEmoji(s) {
  const str = String(s || '').trim();
  if (!str) return null;
  const parts = typeof Intl !== 'undefined' && Intl.Segmenter
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(str)].map(x => x.segment)
    : Array.from(str);
  const found = parts.find(x => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(x));
  return found && found.length <= 16 ? found : null;
}

export function savedProfile() {
  return { nickname: lsGet('nickname', ''), emoji: firstEmoji(lsGet('emoji')) || pick(EMOJIS) };
}

// initial: { nickname, avatar } when editing an existing profile in the lobby.
// onSubmit receives { nickname, emoji, photoBlob, keepPhoto }.
export function mountProfileForm(root, { title = 'How should your friends recognize you?', submitLabel = 'Join room', roomCode = '', initial = null, onSubmit }) {
  const saved = savedProfile();
  const photo = photoStatus();
  const state = {
    emoji: firstEmoji(initial?.avatar?.value) || saved.emoji,
    blob: null,
    preview: initial?.avatar?.type === 'photo' ? initial.avatar.url : null,
    keep: initial?.avatar?.type === 'photo' ? initial.avatar : null
  };
  const isPreset = e => EMOJIS.includes(e);

  root.innerHTML = `
    <form class="card profile-form" novalidate>
      <h2>${esc(title)}</h2>
      ${roomCode ? `<p class="muted center">Room <strong class="code">${esc(roomCode)}</strong></p>` : ''}
      <div class="profile-preview" data-preview></div>
      <label class="field"><span>Nickname</span>
        <input name="nickname" maxlength="20" required autocomplete="nickname" placeholder="e.g. Lax" value="${esc(initial?.nickname || saved.nickname)}">
      </label>
      <fieldset class="field"><legend>Emoji avatar</legend>
        <div class="emoji-grid">${EMOJIS.map(e =>
          `<button type="button" class="emoji-btn" data-emoji="${e}" aria-pressed="${e === state.emoji}">${e}</button>`).join('')}</div>
        <label class="emoji-custom">
          <span>Or use any emoji</span>
          <input data-custom-emoji autocomplete="off" maxlength="16" placeholder="Type or paste one 😎" aria-label="Custom emoji" value="${isPreset(state.emoji) ? '' : esc(state.emoji)}">
        </label>
        <p class="tiny form-hint" data-emoji-msg></p>
      </fieldset>
      <fieldset class="field photo-field"><legend>Profile photo <span class="muted">(optional)</span></legend>
        ${photo.enabled ? `
          <p class="consent tiny">${esc(CONSENT)}</p>
          <div class="photo-actions">
            <label class="btn btn-ghost btn-sm">🖼️ <span data-pick-label>Choose photo</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" data-file hidden>
            </label>
            <button type="button" class="btn btn-ghost btn-sm" data-camera>📸 Take photo</button>
            <button type="button" class="btn btn-ghost btn-sm" data-remove hidden>Remove photo</button>
          </div>
          <p class="tiny muted" data-photo-msg></p>`
        : `<p class="tiny muted">${esc(photo.reason)}</p>`}
      </fieldset>
      <p class="form-error" role="alert" data-error></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">${esc(submitLabel)}</button>
    </form>`;

  const form = root.querySelector('form');
  const q = s => form.querySelector(s);
  const fileInput = q('[data-file]');
  const custom = q('[data-custom-emoji]');
  const submitBtn = q('button[type=submit]');

  const setMsg = (m, bad = false) => { const el = q('[data-photo-msg]'); if (el) { el.textContent = m; el.classList.toggle('bad', bad); } };
  const showErr = m => { q('[data-error]').textContent = m || ''; };
  const emojiMsg = (m, bad = false) => { const el = q('[data-emoji-msg]'); el.textContent = m; el.classList.toggle('bad', bad); };

  function refresh() {
    const avatar = state.preview ? { type: 'photo', url: state.preview, value: state.emoji } : { type: 'emoji', value: state.emoji };
    q('[data-preview]').innerHTML = avatarHTML({ avatar }, 'xl');
    const has = !!state.preview;
    const rm = q('[data-remove]'); if (rm) rm.hidden = !has;
    const lbl = q('[data-pick-label]'); if (lbl) lbl.textContent = has ? 'Upload another' : 'Upload photo';
  }

  form.addEventListener('click', e => {
    const b = e.target.closest('.emoji-btn');
    if (b) {
      state.emoji = b.dataset.emoji;
      custom.value = '';
      emojiMsg('');
      form.querySelectorAll('.emoji-btn').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      refresh();
    }
    if (e.target.closest('[data-remove]')) {
      state.blob = null; state.preview = null; state.keep = null;
      setMsg('Photo removed. Your emoji will be used.');
      refresh();
    }
  });

  custom.addEventListener('input', () => {
    const val = custom.value.trim();
    if (!val) { emojiMsg(''); return; }
    const e = firstEmoji(val);
    if (!e) { emojiMsg("That doesn't look like an emoji.", true); return; }
    emojiMsg('');
    state.emoji = e;
    form.querySelectorAll('.emoji-btn').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.emoji === e)));
    refresh();
  });

  q('[data-camera]')?.addEventListener('click', async () => {
    const shot = await takePhoto();
    if (!shot) return;
    setMsg('Preparing photo…');
    try {
      state.blob = await processPhoto(shot);
      state.preview = await blobToDataURL(state.blob);
      state.keep = null;
      setMsg(`Ready · ${Math.round(state.blob.size / 1024)} KB, cropped to 400×400. Uploaded when you continue.`);
    } catch (e) {
      setMsg(e.message, true);
    }
    refresh();
  });

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    const err = validatePhoto(file);
    if (err) { setMsg(err, true); return; }
    setMsg('Preparing photo…');
    try {
      state.blob = await processPhoto(file);
      state.preview = await blobToDataURL(state.blob);
      state.keep = null;
      setMsg(`Ready · ${Math.round(state.blob.size / 1024)} KB, cropped to 400×400. Uploaded when you continue.`);
    } catch (e) {
      state.blob = null; state.preview = state.keep?.url || null;
      setMsg(e.message, true);
    }
    refresh();
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    showErr('');
    const nickname = cleanNickname(form.nickname.value);
    if (!nickname) return showErr('Please enter a nickname.');
    lsSet('nickname', nickname);
    lsSet('emoji', state.emoji);
    submitBtn.disabled = true;
    const label = submitBtn.textContent;
    submitBtn.textContent = state.blob ? 'Uploading photo…' : 'One moment…';
    try {
      await onSubmit({ nickname, emoji: state.emoji, photoBlob: state.blob, keepPhoto: state.keep });
    } catch (err) {
      showErr(friendlyError(err));
    } finally {
      if (submitBtn.isConnected) { submitBtn.disabled = false; submitBtn.textContent = label; }
    }
  });

  refresh();
  return { form };
}

// Turns the form result into the avatar stored in the room.
// A failed upload never blocks joining: the emoji is used instead.
export async function buildAvatar({ emoji, photoBlob, keepPhoto }, roomCode, uid) {
  if (!photoBlob) {
    if (keepPhoto) return { ...keepPhoto, value: emoji };
    return { type: 'emoji', value: emoji };
  }
  try {
    const ph = await uploadPhoto(photoBlob, roomCode, uid);
    return { ...ph, value: emoji };
  } catch (e) {
    toast(`${e.message} Using your emoji instead.`, 'warn', 5000);
    return { type: 'emoji', value: emoji };
  }
}

// Opens a live camera preview and resolves with a JPEG Blob, or null if cancelled.
// Falls back to the phone's own camera picker when live camera access isn't available.
export function takePhoto() {
  return new Promise(resolve => {
    if (!navigator.mediaDevices?.getUserMedia) { pickFromCamera().then(resolve); return; }

    const d = document.createElement('dialog');
    d.className = 'modal camera-modal';
    d.innerHTML = `
      <h3>Take a photo</h3>
      <div class="camera-view">
        <video playsinline autoplay muted></video>
        <canvas hidden></canvas>
        <p class="tiny" data-cam-msg>Starting camera…</p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-cam-cancel>Cancel</button>
        <button type="button" class="btn btn-ghost" data-cam-flip hidden>🔄 Switch</button>
        <button type="button" class="btn btn-ghost" data-cam-retake hidden>Retake</button>
        <button type="button" class="btn btn-primary" data-cam-shoot disabled>📸 Capture</button>
        <button type="button" class="btn btn-primary" data-cam-use hidden>Use photo</button>
      </div>`;
    document.body.append(d);

    const video = d.querySelector('video');
    const canvas = d.querySelector('canvas');
    const msg = d.querySelector('[data-cam-msg]');
    const btn = s => d.querySelector(`[data-cam-${s}]`);
    let stream = null, facing = 'user', shot = null, done = false, multiCam = false;

    const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
    const finish = val => {
      if (done) return;
      done = true;
      stop();
      if (d.open) d.close();
      d.remove();
      resolve(val);
    };
    const start = async () => {
      stop();
      btn('shoot').disabled = true;
      msg.hidden = false;
      msg.textContent = 'Starting camera…';
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
        video.srcObject = stream;
        video.classList.toggle('mirror', facing === 'user');
        msg.hidden = true;
        btn('shoot').disabled = false;
      } catch (e) {
        msg.textContent = e.name === 'NotAllowedError'
          ? 'Camera access was blocked. Allow it in your browser settings, or upload a photo instead.'
          : "Couldn't start the camera. You can upload a photo instead.";
      }
    };

    navigator.mediaDevices.enumerateDevices?.()
      .then(list => { multiCam = list.filter(x => x.kind === 'videoinput').length > 1; btn('flip').hidden = !multiCam; })
      .catch(() => {});

    btn('cancel').onclick = () => finish(null);
    btn('flip').onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; start(); };
    btn('shoot').onclick = () => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) return;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (facing === 'user') { ctx.translate(w, 0); ctx.scale(-1, 1); }   // keep the mirrored selfie view people expect
      ctx.drawImage(video, 0, 0, w, h);
      btn('use').disabled = true;
      canvas.toBlob(b => { shot = b; btn('use').disabled = false; }, 'image/jpeg', 0.9);
      video.hidden = true;
      canvas.hidden = false;
      btn('shoot').hidden = true;
      btn('flip').hidden = true;
      btn('retake').hidden = false;
      btn('use').hidden = false;
    };
    btn('retake').onclick = () => {
      shot = null;
      video.hidden = false;
      canvas.hidden = true;
      btn('retake').hidden = true;
      btn('use').hidden = true;
      btn('shoot').hidden = false;
      btn('flip').hidden = !multiCam;
    };
    btn('use').onclick = () => { if (shot) finish(shot); };
    d.addEventListener('cancel', e => { e.preventDefault(); finish(null); });

    d.showModal();
    start();
  });
}

function pickFromCamera() {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'user');
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}
