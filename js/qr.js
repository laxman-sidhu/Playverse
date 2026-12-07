// Tiny QR Code generator for invite links: byte mode, error correction L,
// versions 1–6 (up to 134 characters). No external QR service is contacted.

// [error-correction codewords per block, data codewords per block, blocks]
const BLOCKS = [null, [7, 19, 1], [10, 34, 1], [15, 55, 1], [20, 80, 1], [26, 108, 1], [18, 68, 2]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]];

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsGenerator(deg) {
  let g = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= gmul(g[j], EXP[i]); }
    g = next;
  }
  return g;
}

function rsRemainder(data, deg) {
  const gen = rsGenerator(deg);
  const res = new Array(deg).fill(0);
  for (const b of data) {
    const f = b ^ res[0];
    res.shift();
    res.push(0);
    for (let i = 0; i < deg; i++) res[i] ^= gmul(gen[i + 1], f);
  }
  return res;
}

function codewords(bytes, ver) {
  const [ecLen, dataLen, blocks] = BLOCKS[ver];
  const cap = dataLen * blocks;
  const bits = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, 8);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, cap * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    data.push(v);
  }
  for (let pad = 0xec; data.length < cap; pad ^= 0xec ^ 0x11) data.push(pad);
  const ds = [], es = [];
  for (let b = 0; b < blocks; b++) {
    const d = data.slice(b * dataLen, (b + 1) * dataLen);
    ds.push(d);
    es.push(rsRemainder(d, ecLen));
  }
  const out = [];
  for (let i = 0; i < dataLen; i++) for (const d of ds) out.push(d[i]);
  for (let i = 0; i < ecLen; i++) for (const e of es) out.push(e[i]);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
];

function drawFormat(mod, fn, mask) {
  const n = mod.length;
  const data = (1 << 3) | mask;                // error correction level L = 01
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = i => (bits >>> i) & 1;
  const set = (x, y, v) => { mod[y][x] = v; fn[y][x] = true; };
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
  set(8, n - 8, 1);                            // dark module
}

function baseMatrix(ver) {
  const n = 17 + 4 * ver;
  const mod = Array.from({ length: n }, () => new Array(n).fill(0));
  const fn = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x, y, dark) => { mod[y][x] = dark ? 1 : 0; fn[y][x] = true; };

  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }

  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(x, y, d !== 2 && d !== 4);
    }
  }

  const al = ALIGN[ver], last = al[al.length - 1];
  for (const ay of al) for (const ax of al) {
    if ((ax === 6 && ay === 6) || (ax === 6 && ay === last) || (ax === last && ay === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  drawFormat(mod, fn, 0);                       // reserves the format areas
  return { mod, fn };
}

function placeData(mod, fn, cw) {
  const n = mod.length, total = cw.length * 8;
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < n; v++) for (let j = 0; j < 2; j++) {
      const x = right - j;
      const up = ((right + 1) & 2) === 0;
      const y = up ? n - 1 - v : v;
      if (!fn[y][x] && i < total) { mod[y][x] = (cw[i >>> 3] >>> (7 - (i & 7))) & 1; i++; }
    }
  }
}

function penalty(m) {
  const n = m.length;
  let p = 0;
  const line = get => {
    let s = 0, run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && get(i) === get(i - 1)) run++;
      else { if (run >= 5) s += run - 2; run = 1; }
    }
    for (let i = 0; i + 11 <= n; i++) {
      let w = '';
      for (let k = 0; k < 11; k++) w += get(i + k);
      if (w === '10111010000' || w === '00001011101') s += 40;
    }
    return s;
  };
  for (let y = 0; y < n; y++) p += line(i => m[y][i]);
  for (let x = 0; x < n; x++) p += line(i => m[i][x]);
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const c = m[y][x];
    if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
  }
  let dark = 0;
  for (const r of m) for (const c of r) dark += c;
  p += Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
  return p;
}

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let ver = 1;
  while (ver <= 6 && bytes.length > BLOCKS[ver][1] * BLOCKS[ver][2] - 2) ver++;
  if (ver > 6) return null;
  const cw = codewords(bytes, ver);
  const { mod, fn } = baseMatrix(ver);
  placeData(mod, fn, cw);
  let best = null, bestScore = Infinity;
  for (let k = 0; k < 8; k++) {
    const t = mod.map(r => r.slice());
    for (let y = 0; y < t.length; y++) for (let x = 0; x < t.length; x++) {
      if (!fn[y][x] && MASKS[k](x, y)) t[y][x] ^= 1;
    }
    drawFormat(t, fn, k);
    const s = penalty(t);
    if (s < bestScore) { bestScore = s; best = t; }
  }
  return best;
}

// Always black on white (with quiet zone) so phones can scan it in any theme.
export function qrSVG(text, { size = 168 } = {}) {
  const m = qrMatrix(text);
  if (!m) return null;
  const n = m.length, q = 4, dim = n + q * 2;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) d += `M${x + q} ${y + q}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${dim} ${dim}" width="${size}" height="${size}" role="img" aria-label="QR code for the invite link" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#111"/></svg>`;
}
