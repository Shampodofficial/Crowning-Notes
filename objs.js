// Things placed on a page besides ink: typed text boxes and pictures.
// Text: {id, t:'tx', x, y, w, text, font, s (size), c (colour), b (bold)}
// top: 1 = sits above the handwriting (otherwise under it)
// Tape (study tape, covers answers): {id, t:'tp', x, y, w, h, c}
// Picture style: op = see-through (0.1-1), rd = round corners, bd = border width, bc = border colour
// Picture: {id, t:'im', x, y, w, h, f (file id), mime, cr?: [cx, cy, cw, ch] crop of the source, 0..1}
// Link to another note's page: {id, t:'ln', x, y, w, h, to (note id), pg (page index), label, c}
// All sizes are page units (an A4 page is 595 units wide).
import * as store from './store.js';

export const FONTS = {
  sans: ['সাধারণ', '-apple-system, "Helvetica Neue", Arial, "Kohinoor Bangla", "Noto Sans Bengali", sans-serif'],
  serif: ['সেরিফ', 'Georgia, "Times New Roman", "Kohinoor Bangla", "Noto Serif Bengali", serif'],
  hand: ['হাতের লেখা', '"Noteworthy", "Bradley Hand", "Segoe Print", "Comic Sans MS", "Kohinoor Bangla", cursive'],
  chalk: ['চক', '"Chalkboard SE", "Marker Felt", "Comic Sans MS", "Kohinoor Bangla", cursive'],
  type: ['টাইপরাইটার', '"American Typewriter", "Courier New", "Kohinoor Bangla", monospace'],
};
export const fontFamily = (k) => (FONTS[k] || FONTS.sans)[1];
export const fontCss = (o, size = o.s) => `${o.b ? 700 : 400} ${size}px ${fontFamily(o.font)}`;
export const LINE = 1.3;

const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#1b1f24');
const sid = (s) => String(s || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
const num = (v, lo, hi, d) => { v = +v; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

export function cleanObj(o) {
  if (!o || !sid(o.id)) return null;
  if (o.t === 'tx') {
    return { id: sid(o.id), t: 'tx', x: num(o.x, -2000, 6000, 0), y: num(o.y, -2000, 12000, 0), w: num(o.w, 20, 6000, 200),
      text: String(o.text || '').slice(0, 20000), font: FONTS[o.font] ? o.font : 'sans', s: num(o.s, 4, 200, 16), c: hex(o.c), b: !!o.b, ...(o.top ? { top: 1 } : {}) };
  }
  if (o.t === 'ln' && sid(o.to)) return { id: sid(o.id), t: 'ln', x: num(o.x, -2000, 6000, 0), y: num(o.y, -2000, 12000, 0), w: num(o.w, 30, 2000, 180), h: num(o.h, 14, 400, 30),
    to: sid(o.to), pg: Math.round(num(o.pg, 0, 100000, 0)), label: String(o.label || '').slice(0, 80), c: hex(o.c || '#1f5fbf') };
  if (o.t === 'tp') return { id: sid(o.id), t: 'tp', x: num(o.x, -2000, 6000, 0), y: num(o.y, -2000, 12000, 0), w: num(o.w, 4, 6000, 100), h: num(o.h, 4, 12000, 20), c: hex(o.c) };
  if (o.t === 'im' && sid(o.f)) {
    const st = {};
    if (o.op != null && +o.op < 0.999) st.op = num(o.op, 0.1, 1, 1);
    if (+o.rd > 0) st.rd = num(o.rd, 0, 400, 0);
    if (+o.bd > 0) { st.bd = num(o.bd, 0, 40, 0); st.bc = hex(o.bc); }
    return { id: sid(o.id), t: 'im', x: num(o.x, -2000, 6000, 0), y: num(o.y, -2000, 12000, 0), w: num(o.w, 5, 6000, 100), h: num(o.h, 5, 12000, 100),
      f: sid(o.f), mime: o.mime === 'image/png' ? 'image/png' : 'image/jpeg', ...cleanCrop(o.cr), ...st, ...(o.top ? { top: 1 } : {}) };
  }
  return null;
}

function cleanCrop(cr) {
  if (!Array.isArray(cr) || cr.length !== 4) return {};
  let [x, y, w, h] = cr.map((v) => num(v, 0, 1, 0));
  w = Math.max(0.02, Math.min(1 - x, w)); h = Math.max(0.02, Math.min(1 - y, h));
  if (x < 0.001 && y < 0.001 && w > 0.999 && h > 0.999) return {};
  return { cr: [x, y, w, h].map((v) => Math.round(v * 1e5) / 1e5) };
}
// Where the whole (uncropped) picture sits, in page units
export function imFull(o) {
  const [cx, cy, cw, ch] = o.cr || [0, 0, 1, 1];
  const W = o.w / cw, H = o.h / ch;
  return { x: o.x - cx * W, y: o.y - cy * H, w: W, h: H };
}
// Lay out a picture element: an outer box (the visible part, with corners, border, see-through)
// and the whole picture inside it, shifted so only the cropped part shows.
export function layoutIm(el, o) {
  const f = imFull(o);
  Object.assign(el.style, { left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', height: o.h + 'px',
    opacity: o.op != null ? String(o.op) : '', borderRadius: o.rd ? o.rd + 'px' : '' });
  el.style.setProperty('--bw', (o.bd || 0) + 'px');
  el.style.setProperty('--bc', o.bc || '#1b1f24');
  const img = el.firstElementChild;
  if (img) Object.assign(img.style, { left: f.x - o.x + 'px', top: f.y - o.y + 'px', width: f.w + 'px', height: f.h + 'px' });
}
export function imStyle(o) {
  const f = imFull(o);
  const [cx, cy, cw, ch] = o.cr || [0, 0, 1, 1];
  const pc = (v) => (Math.max(0, v) * 100).toFixed(3) + '%';
  return { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.h + 'px',
    clipPath: o.cr ? `inset(${pc(cy)} ${pc(1 - cx - cw)} ${pc(1 - cy - ch)} ${pc(cx)})` : '' };
}

// Break text into lines that fit width w (page units). ctx.font must already be set.
export function wrapLines(ctx, text, w) {
  const out = [];
  for (const para of String(text).split('\n')) {
    if (!para) { out.push(''); continue; }
    const words = para.split(/(\s+)/);
    let line = '';
    for (const piece of words) {
      const test = line + piece;
      if (ctx.measureText(test).width <= w || !line.trim()) {
        if (ctx.measureText(test).width > w && !line.trim()) {
          // one very long word: break it by letters
          let chunk = '';
          for (const ch of [...piece]) {
            if (ctx.measureText(line + chunk + ch).width > w && (line + chunk)) { out.push(line + chunk); line = ''; chunk = ch; }
            else chunk += ch;
          }
          line += chunk;
        } else line = test;
      } else { out.push(line.replace(/\s+$/, '')); line = piece.trimStart(); }
    }
    out.push(line.replace(/\s+$/, ''));
  }
  return out;
}

let measureCtx = null;
export function textHeight(o) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = fontCss(o);
  return Math.max(1, wrapLines(measureCtx, o.text, o.w).length) * o.s * LINE;
}

export function drawText(ctx, o, k) {
  ctx.save();
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.font = fontCss(o);
  ctx.fillStyle = hex(o.c);
  ctx.textBaseline = 'alphabetic';
  const lines = wrapLines(ctx, o.text, o.w);
  lines.forEach((ln, i) => ctx.fillText(ln, o.x, o.y + i * o.s * LINE + o.s * 1.02));
  ctx.restore();
  return lines.length * o.s * LINE;
}

const imgCache = new Map();
export async function loadObjImage(o) {
  if (imgCache.has(o.f)) return imgCache.get(o.f);
  const p = (async () => {
    const buf = await store.get('files', o.f);
    if (!buf) return null;
    const url = URL.createObjectURL(new Blob([buf], { type: o.mime }));
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch (e) { return null; }
    return img;
  })();
  imgCache.set(o.f, p);
  return p;
}

// Draw a page's pictures and text boxes onto a canvas (thumbnails, PNG export)
// layer: false = under the writing, true = over it, 'tape' = study tapes on top of everything
export const layerOf = (o) => (o.t === 'tp' ? 'tape' : o.t === 'ln' ? true : !!o.top);
export async function drawObjs(ctx, objs, k, top = false) {
  for (const o of objs || []) {
    if (layerOf(o) !== top) continue;
    if (o.t === 'tp') { drawTape(ctx, o, k); continue; }
    if (o.t === 'ln') { drawLink(ctx, o, k); continue; }
    if (o.t === 'im') {
      const img = await loadObjImage(o);
      if (!img) continue;
      const [cx, cy, cw, ch] = o.cr || [0, 0, 1, 1];
      const nw = img.naturalWidth, nh = img.naturalHeight;
      ctx.save();
      if (o.op != null) ctx.globalAlpha = o.op;
      const r = Math.min(o.rd || 0, o.w / 2, o.h / 2) * k;
      ctx.beginPath();
      if (r && ctx.roundRect) ctx.roundRect(o.x * k, o.y * k, o.w * k, o.h * k, r); else ctx.rect(o.x * k, o.y * k, o.w * k, o.h * k);
      ctx.clip();
      ctx.drawImage(img, cx * nw, cy * nh, cw * nw, ch * nh, o.x * k, o.y * k, o.w * k, o.h * k);
      if (o.bd) {
        const b = o.bd * k;
        ctx.lineWidth = b * 2; ctx.strokeStyle = o.bc || '#1b1f24';
        ctx.stroke();
      }
      ctx.restore();
    } else if (o.t === 'tx') drawText(ctx, o, k);
  }
}

export function drawLink(ctx, o, k) {
  ctx.save();
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.fillStyle = o.c + '22'; ctx.strokeStyle = o.c; ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(o.x, o.y, o.w, o.h, o.h / 2); else ctx.rect(o.x, o.y, o.w, o.h);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = o.c; ctx.font = `600 ${Math.round(o.h * 0.48)}px ${fontFamily('sans')}`; ctx.textBaseline = 'middle';
  ctx.fillText('↗ ' + o.label, o.x + o.h * 0.4, o.y + o.h / 2, o.w - o.h * 0.6);
  ctx.restore();
}
export function drawTape(ctx, o, k) {
  ctx.save();
  ctx.fillStyle = o.c;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(o.x * k, o.y * k, o.w * k, o.h * k, 3 * k); else ctx.rect(o.x * k, o.y * k, o.w * k, o.h * k);
  ctx.fill();
  ctx.restore();
}

// A text box as a transparent PNG (for the PDF, where Bangla needs the browser's text shaping)
export async function textPng(o, k = 3) {
  const hgt = textHeight(o);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.ceil(o.w * k)); cv.height = Math.max(1, Math.ceil(hgt * k));
  const ctx = cv.getContext('2d');
  drawText(ctx, { ...o, x: 0, y: 0 }, k);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  cv.width = cv.height = 0;
  return { buf: await blob.arrayBuffer(), h: hgt };
}

// Read a picture file, shrink it if huge, and keep it as JPEG (or PNG when it has see-through parts)
export async function prepareImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const max = 2000;
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.naturalWidth * s)); cv.height = Math.max(1, Math.round(img.naturalHeight * s));
    const ctx = cv.getContext('2d');
    const png = blob.type === 'image/png' || blob.type === 'image/gif' || blob.type === 'image/webp';
    if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); }
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const mime = png ? 'image/png' : 'image/jpeg';
    const out = await new Promise((r) => cv.toBlob(r, mime, 0.9));
    const res = { buf: await out.arrayBuffer(), mime, w: cv.width, h: cv.height };
    cv.width = cv.height = 0;
    return res;
  } finally { URL.revokeObjectURL(url); }
}

// The visible part of a picture (crop, round corners, border) as its own file, for the PDF
export async function croppedBuf(o) {
  const img = await loadObjImage(o);
  if (!img) return null;
  const [, , cw] = o.cr || [0, 0, 1, 1];
  const k = Math.max(0.5, (cw * img.naturalWidth) / o.w);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(o.w * k)); cv.height = Math.max(1, Math.round(o.h * k));
  await drawObjs(cv.getContext('2d'), [{ ...o, x: 0, y: 0, op: undefined, top: undefined }], k, false);
  const png = o.mime === 'image/png' || o.rd > 0;
  const blob = await new Promise((r) => cv.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.92));
  cv.width = cv.height = 0;
  return blob ? { buf: await blob.arrayBuffer(), png } : null;
}
export const needsRaster = (o) => !!(o.cr || o.rd || o.bd);

// The picture turned a quarter to the right, as a new file
export async function rotatedImage(o) {
  const img = await loadObjImage(o);
  if (!img) return null;
  const cv = document.createElement('canvas');
  cv.width = img.naturalHeight; cv.height = img.naturalWidth;
  const ctx = cv.getContext('2d');
  ctx.translate(cv.width, 0); ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise((r) => cv.toBlob(r, o.mime, 0.92));
  cv.width = cv.height = 0;
  return blob ? blob.arrayBuffer() : null;
}
