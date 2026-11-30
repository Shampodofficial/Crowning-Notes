// Things placed on a page besides ink: typed text boxes and pictures.
// Text: {id, t:'tx', x, y, w, text, font, s (size), c (colour), b (bold)}
// Picture: {id, t:'im', x, y, w, h, f (file id), mime}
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
      text: String(o.text || '').slice(0, 20000), font: FONTS[o.font] ? o.font : 'sans', s: num(o.s, 4, 200, 16), c: hex(o.c), b: !!o.b };
  }
  if (o.t === 'im' && sid(o.f)) {
    return { id: sid(o.id), t: 'im', x: num(o.x, -2000, 6000, 0), y: num(o.y, -2000, 12000, 0), w: num(o.w, 5, 6000, 100), h: num(o.h, 5, 12000, 100),
      f: sid(o.f), mime: o.mime === 'image/png' ? 'image/png' : 'image/jpeg' };
  }
  return null;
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
export async function drawObjs(ctx, objs, k) {
  for (const o of objs || []) {
    if (o.t === 'im') {
      const img = await loadObjImage(o);
      if (img) ctx.drawImage(img, o.x * k, o.y * k, o.w * k, o.h * k);
    } else if (o.t === 'tx') drawText(ctx, o, k);
  }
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
