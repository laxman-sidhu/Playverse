// Optional player photos: validate → square-crop & compress in the browser
// (Canvas API) → unsigned upload to Cloudinary under Playverse/rooms/<ROOM>/.
// No API secret here: deletion is done by Google Apps Script only.

import { CONFIG, FEATURES } from './config.js';


const L = CONFIG.limits;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
let disabledReason = null;
try { disabledReason = sessionStorage.getItem('pv:photosOff'); } catch { /* ignore */ }

function disable(reason) {
  disabledReason = reason;
  try { sessionStorage.setItem('pv:photosOff', reason); } catch { /* ignore */ }
}

export function photoStatus() {
  
  if (!FEATURES.cloudinary) return { enabled: false, reason: 'Photo uploads are not set up on this site. Emoji avatars work great!' };
  if (disabledReason) return { enabled: false, reason: disabledReason };
  return { enabled: true };
}

export function validatePhoto(file) {
  if (!file) return 'No file selected.';
  if (!TYPES.includes(file.type)) return 'Please choose a JPG, PNG or WebP image.';
  if (file.size > L.photoMaxBytes) return 'That image is larger than 2 MB. Please choose a smaller one.';
  return null;
}

async function decode(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file couldn't be read as an image.")); };
    img.src = url;
  });
}

// Centre-crop to a square, resize to ~400×400, compress to JPEG.
export async function processPhoto(file) {
  const img = await decode(file);
  const w = img.width, h = img.height, side = Math.min(w, h), size = L.photoSize;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';                     // transparent PNGs → white background
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  img.close?.();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  if (!blob) throw new Error("Couldn't process that image.");
  return blob;
}

export const blobToDataURL = blob => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(new Error("Couldn't read the image."));
  r.readAsDataURL(blob);
});

// Returns { type:'photo', url, publicId } (or a local data URL in Demo Mode).
export async function uploadPhoto(blob, roomCode, uid) {
  const st = photoStatus();
  if (!st.enabled) throw new Error(st.reason);
  

  const folder = `${CONFIG.cloudinary.rootFolder}/rooms/${roomCode}`;
  const fd = new FormData();
  fd.append('file', blob, 'avatar.jpg');
  fd.append('upload_preset', CONFIG.cloudinary.uploadPreset);
  // Unique id per upload (unsigned uploads cannot overwrite). The full path in the
  // public ID lets cleanup delete everything under Playverse/rooms/<ROOM>/ by prefix.
  fd.append('public_id', `${folder}/player_${uid}_${Date.now().toString(36)}`);
  fd.append('asset_folder', folder);
  fd.append('tags', `playverse,room_${roomCode}`);

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  let res, data;
  try {
    res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(CONFIG.cloudinary.cloudName)}/image/upload`,
      { method: 'POST', body: fd, signal: ctl.signal });
    data = await res.json().catch(() => ({}));
  } catch {
    throw new Error('Photo upload failed (connection problem).');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok || !data.secure_url) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    if (res.status === 420 || res.status === 429 || /limit|quota|credit|exceed/i.test(msg)) {
      disable('Photo uploads are paused right now. Emoji avatars still work!');
    } else if (res.status === 401 || /preset/i.test(msg)) {
      disable('Photo uploads are temporarily unavailable on this site. Emoji avatars still work!');
    }
    throw new Error('Photo upload failed: ' + msg);
  }
  // The image is already 400×400, so the original URL is used (no paid-credit transformations).
  return { type: 'photo', url: data.secure_url, publicId: data.public_id };
}
