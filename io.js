// Import, export (PDF / PNG / note file), backup & restore, sharing.
import * as store from './store.js';
import * as ink from './ink.js';
import * as pdfm from './pdfdoc.js';
import { h, $, esc, bn, t, icon, toast, custom, fmtSize, settings, shortDate } from './ui.js';
import * as ob from './objs.js';
import * as paper from './paper.js';
import * as account from './account.js';
import { cleanStroke, safeColor, safeId, PAPERS } from './editor.js';

const A4 = [595.28, 841.89];
const now = () => Date.now();
const tick = () => new Promise((r) => setTimeout(r, 0));
export const fileName = (x) => (String(x || t('নোট')).replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 80) || t('নোট'));

export function blankNote(title = t('শিরোনামহীন নোট'), folder = null) {
  const S = settings();
  return {
    id: ink.uid(), title, folder, created: now(), updated: now(), fav: false,
    paper: { style: S.paper.style, color: S.paper.color }, pdf: null,
    pages: [{ id: ink.uid(), k: 'b', w: A4[0], h: A4[1] }], v: 1,
  };
}

// ---------- paper drawing (thumbnails, PNG, PDF) ----------
export function drawPaperCanvas(ctx, w, h, style, color, k) {
  ctx.fillStyle = color; ctx.fillRect(0, 0, w * k, h * k);
  const dark = color === '#1f2024';
  ctx.save();
  ctx.globalAlpha = dark ? 0.35 : 1;
  if (style === 'lined') {
    ctx.strokeStyle = '#c5d3e2'; ctx.lineWidth = 0.6 * k;
    ctx.beginPath(); for (let y = 21.5; y < h; y += 22) { ctx.moveTo(0, y * k); ctx.lineTo(w * k, y * k); } ctx.stroke();
  } else if (style === 'grid') {
    ctx.strokeStyle = '#dbe3ec'; ctx.lineWidth = 0.5 * k;
    ctx.beginPath();
    for (let y = 17; y < h; y += 17) { ctx.moveTo(0, y * k); ctx.lineTo(w * k, y * k); }
    for (let x = 17; x < w; x += 17) { ctx.moveTo(x * k, 0); ctx.lineTo(x * k, h * k); }
    ctx.stroke();
  } else if (paper.isTemplate(style)) paper.drawTemplate(ctx, style, w, h, k);
  else if (style === 'dot') {
    ctx.fillStyle = '#b9c3cf';
    for (let y = 8.5; y < h; y += 17) for (let x = 8.5; x < w; x += 17) { ctx.beginPath(); ctx.arc(x * k, y * k, 0.9 * k, 0, 6.3); ctx.fill(); }
  }
  ctx.restore();
}

function drawStrokes(ctx, strokes, k, dark) {
  const order = strokes.filter((s) => s.t === 'hl').concat(strokes.filter((s) => s.t !== 'hl'));
  for (const s of order) {
    if (s.f) { ctx.save(); ctx.fillStyle = s.c; ctx.globalAlpha = 0.22; ctx.beginPath(); for (let j = 0; j < s.p.length; j += 3) (j ? ctx.lineTo : ctx.moveTo).call(ctx, s.p[j] * k, s.p[j + 1] * k); ctx.closePath(); ctx.fill(); ctx.restore(); }
    ctx.save();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.globalAlpha = ink.TOOLS[s.t].alpha;
    if (s.t === 'hl' && !dark) ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = s.c;
    ctx.fill(new Path2D(ink.strokeD(s)));
    ctx.restore();
  }
}

async function loadImage(buf, mime) {
  const url = URL.createObjectURL(new Blob([buf], { type: mime || 'image/jpeg' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

// Draw one page (background + ink) into a canvas at k pixels per unit
// "Crowning Notes · name" in small grey letters on every exported page (can be turned off in the admin panel)
const WM_H = 9; // height in page units
function wmCanvas(text, scale) {
  const cv = document.createElement('canvas'), c = cv.getContext('2d');
  const fs = Math.round(WM_H * scale * 0.82), font = `600 ${fs}px -apple-system, "Noto Sans Bengali", "Hind Siliguri", sans-serif`;
  c.font = font;
  cv.width = Math.ceil(c.measureText(text).width + fs); cv.height = Math.ceil(WM_H * scale);
  c.font = font; c.textBaseline = 'middle'; c.fillStyle = 'rgba(90,96,110,0.55)';
  c.fillText(text, fs / 2, cv.height / 2);
  return cv;
}
function drawWatermarkCanvas(ctx, p, k) {
  const text = account.watermark();
  if (!text) return;
  const w = wmCanvas(text, k * 2);
  const ww = w.width / 2, hh = w.height / 2;
  ctx.drawImage(w, ctx.canvas.width - ww - 8 * k, ctx.canvas.height - hh - 5 * k, ww, hh);
}
let wmImg = null;
async function drawWatermarkPdf(out, page, p, map) {
  const text = account.watermark();
  if (!text) return;
  if (!wmImg || wmImg.text !== text) {
    const cv = wmCanvas(text, 4);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    wmImg = { text, img: await out.embedPng(await blob.arrayBuffer()), w: cv.width / 4, h: cv.height / 4, out };
  } else if (wmImg.out !== out) { // a new PDF needs its own copy
    const cv = wmCanvas(text, 4);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    wmImg = { text, img: await out.embedPng(await blob.arrayBuffer()), w: cv.width / 4, h: cv.height / 4, out };
  }
  const x = p.w - wmImg.w - 8, y = p.h - wmImg.h - 5;
  const a = map([x, y]), b = map([x + wmImg.w, y + wmImg.h]);
  page.drawImage(wmImg.img, { x: Math.min(a[0], b[0]), y: Math.min(-a[1], -b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]) });
}

export async function pageCanvas(note, p, strokes, k, { tapes = true } = {}) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(p.w * k)); cv.height = Math.max(1, Math.round(p.h * k));
  const ctx = cv.getContext('2d');
  const color = safeColor((note.paper && note.paper.color) || '#ffffff');
  if (p.k === 'p') {
    const tmp = document.createElement('canvas');
    await pdfm.render(note.pdf, p.n, tmp, k);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(tmp, 0, 0, cv.width, cv.height);
    tmp.width = tmp.height = 0;
  } else if (p.k === 'i') {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    const buf = await store.get('files', p.f);
    if (buf) ctx.drawImage(await loadImage(buf, p.mime), 0, 0, cv.width, cv.height);
  } else drawPaperCanvas(ctx, p.w, p.h, p.st || (note.paper && note.paper.style) || 'blank', color, k);
  const dk = p.k === 'b' && color === '#1f2024', all = strokes || [];
  await ob.drawObjs(ctx, p.objs, k);
  drawStrokes(ctx, all.filter((s) => s.lo), k, dk);
  await ob.drawObjs(ctx, p.objs, k, true);
  drawStrokes(ctx, all.filter((s) => !s.lo), k, dk);
  if (tapes) await ob.drawObjs(ctx, p.objs, k, 'tape');
  return cv;
}

export async function makeThumb(note, inkMap) {
  const p = note.pages[0];
  if (!p) return null;
  const k = 300 / p.w;
  const cv = await pageCanvas(note, p, inkMap.get ? inkMap.get(p.id) : inkMap[p.id], k);
  const url = cv.toDataURL('image/jpeg', 0.74);
  cv.width = cv.height = 0;
  return url;
}

// ---------- import ----------
export async function importFiles(files, folder, onProg, signal) {
  const res = { notes: [], restored: 0, failed: [] };
  const images = [];
  const list = [...files];
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    const name = f.name || 'file';
    const lower = name.toLowerCase();
    onProg && onProg(`${bn(i + 1)}/${bn(list.length)}: ${name}`);
    try {
      if (f.type === 'application/pdf' || lower.endsWith('.pdf')) res.notes.push(await importPdf(f, folder, onProg));
      else if ((f.type || '').startsWith('image/') || /\.(jpe?g|png|heic|heif|webp|gif)$/.test(lower)) images.push(f);
      else if (lower.endsWith('.docx') || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') res.notes.push(await importDocx(f, folder, onProg, signal));
      else if (lower.endsWith('.doc')) res.failed.push(name + ': ' + t('পুরোনো .doc ফাইল খোলা যায় না। Word বা Google Docs এ খুলে .docx বা PDF হিসেবে সেভ করে আনুন।'));
      else if (lower.endsWith('.zip') || f.type === 'application/zip' || f.type === 'application/x-zip-compressed') {
        const r = await restoreZip(f, folder);
        res.notes.push(...r.notes); res.restored += r.restored;
      } else res.failed.push(name + ' ' + t('(এই ধরনের ফাইল খোলা যায় না)'));
    } catch (e) {
      if (e && e.name === 'AbortError') { res.cancelled = true; break; }
      res.failed.push(name + ': ' + (e && e.name === 'PasswordException' ? t('পাসওয়ার্ড দেওয়া PDF') : (e && e.message) || t('খোলা যায়নি')));
    }
    await tick();
    if (signal && signal.aborted) { res.cancelled = true; break; }
  }
  if (images.length && !res.cancelled) {
    try { res.notes.push(await importImages(images, folder, onProg)); } catch (e) { res.failed.push(t('ছবি:') + ' ' + (e.message || t('খোলা যায়নি'))); }
  }
  return res;
}

async function importPdf(file, folder, onProg) {
  const buf = await file.arrayBuffer();
  const doc = await pdfm.openBytes(buf);
  try {
    const n = doc.numPages;
    const p1 = await doc.getPage(1);
    const vp = p1.getViewport({ scale: 1 });
    const fid = ink.uid();
    await store.put('files', buf, fid);
    const r2 = (v) => Math.round(v * 100) / 100;
    const pages = [];
    for (let i = 0; i < n; i++) pages.push({ id: ink.uid(), k: 'p', n: i, w: r2(vp.width), h: r2(vp.height) });
    const note = {
      id: ink.uid(), title: fileName(file.name.replace(/\.pdf$/i, '')), folder, created: now(), updated: now(), fav: false,
      paper: { style: 'blank', color: '#ffffff' }, pdf: fid, pages, v: 1,
    };
    // small PDFs: read every page size now; big ones are filled in while you work
    if (n <= 80) {
      for (let i = 1; i < n; i++) {
        const pg = await doc.getPage(i + 1);
        const v = pg.getViewport({ scale: 1 });
        pages[i].w = r2(v.width); pages[i].h = r2(v.height);
        pg.cleanup();
        if (i % 20 === 0) { onProg && onProg(`${file.name}: ` + t('{0}/{1} পেজ', bn(i), bn(n))); await tick(); }
      }
    } else note.pendingSizes = true;
    // thumbnail from page 1
    const tc = document.createElement('canvas');
    const tk = 300 / vp.width;
    const tv = p1.getViewport({ scale: tk });
    tc.width = Math.round(tv.width); tc.height = Math.round(tv.height);
    const tctx = tc.getContext('2d');
    tctx.fillStyle = '#fff'; tctx.fillRect(0, 0, tc.width, tc.height);
    await p1.render({ canvasContext: tctx, viewport: tv }).promise;
    note.thumb = tc.toDataURL('image/jpeg', 0.74);
    tc.width = tc.height = 0;
    await store.put('notes', note);
    return note;
  } finally { doc.destroy(); }
}

async function importImages(files, folder, onProg) {
  const pages = [];
  for (let i = 0; i < files.length; i++) {
    onProg && onProg(t('ছবি {0}/{1}', bn(i + 1), bn(files.length)));
    const buf = await files[i].arrayBuffer();
    const img = await loadImage(buf, files[i].type);
    const max = 2400;
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * s); cv.height = Math.round(img.naturalHeight * s);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.9));
    cv.width = cv.height = 0;
    const fid = ink.uid();
    await store.put('files', await blob.arrayBuffer(), fid);
    const w = A4[0], hh = Math.round((A4[0] * img.naturalHeight) / img.naturalWidth * 100) / 100;
    pages.push({ id: ink.uid(), k: 'i', f: fid, mime: 'image/jpeg', w, h: hh });
  }
  const note = {
    id: ink.uid(), title: fileName(files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : t('ছবির নোট')), folder,
    created: now(), updated: now(), fav: false, paper: { style: 'blank', color: '#ffffff' }, pdf: null, pages, v: 1,
  };
  note.thumb = await makeThumb(note, new Map());
  await store.put('notes', note);
  return note;
}

async function importDocx(file, folder, onProg, signal) {
  const { docxToPages } = await import('./docxconv.js');
  const shots = await docxToPages(file, onProg, signal);
  const pages = [];
  for (const sh of shots) {
    const fid = ink.uid();
    await store.put('files', sh.buf, fid);
    pages.push({ id: ink.uid(), k: 'i', f: fid, mime: 'image/jpeg', w: A4[0], h: Math.round((A4[0] * sh.h) / sh.w * 100) / 100 });
  }
  const note = {
    id: ink.uid(), title: fileName(file.name.replace(/\.docx$/i, '')), folder, created: now(), updated: now(), fav: false,
    paper: { style: 'blank', color: '#ffffff' }, pdf: null, pages, v: 1,
  };
  note.thumb = await makeThumb(note, new Map());
  await store.put('notes', note);
  return note;
}

// ---------- PDF export ----------
const hexRgb = (c, rgb) => { const n = parseInt(safeColor(c).slice(1), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

export async function buildPdf(note, inkMap, indices, onProg) {
  const PL = await import('./vendor/pdf-lib.mjs');
  const { PDFDocument, rgb, BlendMode } = PL;
  const out = await PDFDocument.create();
  out.setTitle(note.title);
  out.setCreator('Crowning Notes');
  const pages = indices.map((i) => note.pages[i]);
  let src = null, pjs = null;
  if (pages.some((p) => p.k === 'p')) {
    const bytes = await store.get('files', note.pdf);
    if (!bytes) throw new Error(t('আসল PDF পাওয়া যায়নি'));
    try { src = await PDFDocument.load(bytes.slice(0), { ignoreEncryption: true, updateMetadata: false }); if (src.isEncrypted) src = null; } catch (e) { src = null; }
    pjs = await pdfm.doc(note.pdf);
  }
  const copied = new Map();
  if (src) {
    const uniq = [...new Set(pages.filter((p) => p.k === 'p').map((p) => p.n))];
    try {
      const cps = await out.copyPages(src, uniq);
      uniq.forEach((n, i) => copied.set(n, cps[i]));
    } catch (e) { src = null; }
  }
  const nstyle = (note.paper && note.paper.style) || 'blank';
  const color = safeColor((note.paper && note.paper.color) || '#ffffff');
  const lineC = rgb(0.773, 0.827, 0.886), gridC = rgb(0.86, 0.89, 0.925), dotC = rgb(0.725, 0.765, 0.81);
  for (let j = 0; j < pages.length; j++) {
    const p = pages[j];
    let page, map;
    if (p.k === 'p') {
      const pj = await pjs.getPage(p.n + 1);
      const vp = pj.getViewport({ scale: 1 });
      const used = copied.get(p.n);
      if (src && used && !used._used) {
        used._used = true;
        page = out.addPage(used);
        const [a, b, c, d, e, f] = vp.transform;
        const det = a * d - b * c;
        // screen units -> PDF user space (handles rotation and offsets)
        const sx = vp.width / p.w, sy = vp.height / p.h;
        map = ([x0, y0]) => { const x = x0 * sx - e, y = y0 * sy - f; return [(d * x - c * y) / det, -((-b * x + a * y) / det)]; };
      } else {
        // fallback for protected PDFs: place a sharp picture of the page
        const cv = document.createElement('canvas');
        await pdfm.render(note.pdf, p.n, cv, 2.2);
        const jpg = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.88));
        cv.width = cv.height = 0;
        const img = await out.embedJpg(await jpg.arrayBuffer());
        page = out.addPage([p.w, p.h]);
        page.drawImage(img, { x: 0, y: 0, width: p.w, height: p.h });
        map = ([x, y]) => [x, y - p.h];
      }
      pj.cleanup();
    } else {
      page = out.addPage([p.w, p.h]);
      map = ([x, y]) => [x, y - p.h];
      if (p.k === 'i') {
        const buf = await store.get('files', p.f);
        if (buf) {
          const img = (p.mime || '').includes('png') ? await out.embedPng(buf) : await out.embedJpg(buf);
          page.drawImage(img, { x: 0, y: 0, width: p.w, height: p.h });
        }
      } else {
        if (color !== '#ffffff') page.drawRectangle({ x: 0, y: 0, width: p.w, height: p.h, color: hexRgb(color, rgb) });
        const op = color === '#1f2024' ? 0.35 : 1;
        const style = p.st || nstyle;
        if (paper.isTemplate(style)) paper.pdfTemplate(page, style, p.w, p.h, (c) => hexRgb(c, rgb), op);
        else if (style === 'lined') for (let y = 21.5; y < p.h; y += 22) page.drawLine({ start: { x: 0, y: p.h - y }, end: { x: p.w, y: p.h - y }, thickness: 0.6, color: lineC, opacity: op });
        else if (style === 'grid') {
          for (let y = 17; y < p.h; y += 17) page.drawLine({ start: { x: 0, y: p.h - y }, end: { x: p.w, y: p.h - y }, thickness: 0.5, color: gridC, opacity: op });
          for (let x = 17; x < p.w; x += 17) page.drawLine({ start: { x, y: 0 }, end: { x, y: p.h }, thickness: 0.5, color: gridC, opacity: op });
        } else if (style === 'dot') for (let y = 8.5; y < p.h; y += 17) for (let x = 8.5; x < p.w; x += 17) page.drawCircle({ x, y: p.h - y, size: 0.9, color: dotC, opacity: op });
      }
    }
    // pictures and text boxes: under the ink, or over it when marked 'top'
    const drawObjsPdf = async (top) => { for (const o of p.objs || []) {
      if (ob.layerOf(o) !== top) continue;
      if (o.t === 'tp') {
        const a = map([o.x, o.y]), b = map([o.x + o.w, o.y + o.h]);
        page.drawRectangle({ x: Math.min(a[0], b[0]), y: Math.min(-a[1], -b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]), color: hexRgb(o.c, rgb) });
        continue;
      }
      try {
        let img, oh;
        if (o.t === 'im') {
          if (ob.needsRaster(o)) {
            const r = await ob.croppedBuf(o);
            if (!r) continue;
            img = r.png ? await out.embedPng(r.buf) : await out.embedJpg(r.buf);
          } else {
            const buf = await store.get('files', o.f);
            if (!buf) continue;
            img = o.mime === 'image/png' ? await out.embedPng(buf) : await out.embedJpg(buf);
          }
          oh = o.h;
        } else if (o.t === 'tx' && o.text.trim()) {
          const r = await ob.textPng(o, 3);
          img = await out.embedPng(r.buf);
          oh = r.h;
        } else continue;
        const a = map([o.x, o.y]), b = map([o.x + o.w, o.y + oh]);
        const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(-a[1], -b[1]), y1 = Math.max(-a[1], -b[1]);
        page.drawImage(img, { x: x0, y: y0, width: x1 - x0, height: y1 - y0, ...(o.op != null ? { opacity: o.op } : {}) });
      } catch (e) { /* skip a picture that cannot be read */ }
    } };
    await drawObjsPdf(false);
    const strokes = (inkMap.get(p.id) || []);
    const darkP = p.k === 'b' && color === '#1f2024';
    const drawInk = (list) => { for (const s of list.filter((x) => x.t === 'hl').concat(list.filter((x) => x.t !== 'hl'))) {
      if (s.f) { const fd = ink.polyToD(ink.fillPoly(s), map); if (fd) page.drawSvgPath(fd, { x: 0, y: 0, color: hexRgb(s.c, rgb), borderWidth: 0, opacity: 0.22 }); }
      const d = ink.polyToD(ink.outline(s), map);
      if (!d) continue;
      const o = { x: 0, y: 0, color: hexRgb(s.c, rgb), borderWidth: 0 };
      const a = ink.TOOLS[s.t].alpha;
      if (a < 1) o.opacity = a;
      if (s.t === 'hl' && !darkP) o.blendMode = BlendMode.Multiply;
      page.drawSvgPath(d, o);
    } };
    drawInk(strokes.filter((s) => s.lo));
    await drawObjsPdf(true);
    drawInk(strokes.filter((s) => !s.lo));
    await drawObjsPdf('tape');
    await drawWatermarkPdf(out, page, p, map);
    if (j % 4 === 3) { onProg && onProg((j + 1) / pages.length); await tick(); }
  }
  onProg && onProg(1);
  // bookmarks become the PDF's own table of contents (outline), with the bookmark names
  if (account.can('outline')) { try { addOutline(PL, out, note, indices); } catch (e) { console.error('outline', e); } }
  const bytes = await out.save({ useObjectStreams: true });
  return new Blob([bytes], { type: 'application/pdf' });
}

function addOutline(PL, out, note, indices) {
  const { PDFName, PDFHexString } = PL;
  const byPid = new Map(note.pages.map((p, i) => [p.id, i]));
  const items = (note.marks || []).map((m) => ({ m, j: indices.indexOf(byPid.get(m.p)) })).filter((x) => x.j >= 0).sort((a, b) => a.j - b.j);
  if (!items.length) return;
  const ctx = out.context;
  const root = ctx.nextRef();
  const refs = items.map(() => ctx.nextRef());
  items.forEach((x, k) => {
    const pageRef = out.getPage(x.j).ref;
    const title = (x.m.n && x.m.n.trim()) || `${t('পেজ')} ${bn(indices[x.j] + 1)}`;
    const d = { Title: PDFHexString.fromText(title), Parent: root, Dest: ctx.obj([pageRef, 'XYZ', null, null, null]) };
    if (k > 0) d.Prev = refs[k - 1];
    if (k < refs.length - 1) d.Next = refs[k + 1];
    ctx.assign(refs[k], ctx.obj(d));
  });
  ctx.assign(root, ctx.obj({ Type: PDFName.of('Outlines'), First: refs[0], Last: refs[refs.length - 1], Count: refs.length }));
  out.catalog.set(PDFName.of('Outlines'), root);
  out.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

export async function buildPng(note, inkMap, i) {
  const p = note.pages[i];
  const k = Math.min(3.2, 1800 / p.w);
  const cv = await pageCanvas(note, p, inkMap.get(p.id), k);
  drawWatermarkCanvas(cv.getContext('2d'), p, k);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  cv.width = cv.height = 0;
  return blob;
}

// ---------- note file / backup (zip) ----------
async function fflate() { return import('./vendor/fflate.mjs'); }

async function packNotes(notes, kind, onProg) {
  const F = await fflate();
  const files = {};
  const inkOut = {};
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const m = await store.inkForNote(n.id);
    inkOut[n.id] = Object.fromEntries([...m].map(([pid, arr]) => [pid, arr]));
    for (const fid of store.noteFiles(n)) {
      if (files['files/' + fid]) continue;
      const buf = await store.get('files', fid);
      if (buf) files['files/' + fid] = [new Uint8Array(buf), { level: 0 }];
    }
    onProg && onProg((i + 1) / notes.length);
    await tick();
  }
  const folders = kind === 'backup' ? await store.all('folders') : [];
  const meta = { app: 'crowning-notes', kind, version: 1, exported: now(), folders, notes: notes.map((n) => ({ ...n })), ink: inkOut };
  files['crowning-notes.json'] = [F.strToU8(JSON.stringify(meta)), { level: 6 }];
  const zipped = F.zipSync(files);
  return new Blob([zipped], { type: 'application/zip' });
}

export async function buildNoteFile(note) { return packNotes([note], 'note'); }
export async function buildBackup(onProg) {
  const notes = await store.all('notes');
  return packNotes(notes, 'backup', onProg);
}

const TAG_IDS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
function cleanNote(n) {
  if (!n || !Array.isArray(n.pages)) return null;
  const pages = n.pages.map((p) => {
    const k = ['b', 'p', 'i'].includes(p.k) ? p.k : 'b';
    const o = { id: safeId(p.id), k, w: Math.min(5000, Math.max(50, +p.w || A4[0])), h: Math.min(10000, Math.max(50, +p.h || A4[1])) };
    if (k === 'p') o.n = Math.max(0, Math.floor(+p.n || 0));
    if (k === 'i') { o.f = safeId(p.f); o.mime = p.mime === 'image/png' ? 'image/png' : 'image/jpeg'; }
    o.objs = (Array.isArray(p.objs) ? p.objs : []).map(ob.cleanObj).filter(Boolean);
    if (PAPERS.some((x) => x[0] === p.st)) o.st = p.st;
    return o;
  });
  if (!pages.length) return null;
  const style = PAPERS.some((x) => x[0] === (n.paper && n.paper.style)) ? n.paper.style : 'blank';
  const o = {
    id: safeId(n.id), title: String(n.title || t('নোট')).slice(0, 120), folder: n.folder ? safeId(n.folder) : null,
    created: +n.created || now(), updated: +n.updated || now(), fav: !!n.fav,
    paper: { style, color: safeColor(n.paper && n.paper.color) }, pdf: n.pdf ? safeId(n.pdf) : null, pages, v: 1,
  };
  if (n.pendingSizes) o.pendingSizes = true;
  if (Array.isArray(n.recs)) o.recs = n.recs.filter((r) => r && r.f).slice(0, 200).map((r) => ({ id: safeId(r.id), f: safeId(r.f), mime: /^audio\/[a-z0-9.+-]+$/i.test(r.mime) ? r.mime : 'audio/mp4', dur: Math.max(0, +r.dur || 0), at: +r.at || now(), name: String(r.name || '').slice(0, 80) }));
  if (Array.isArray(n.tags)) o.tags = n.tags.filter((x) => TAG_IDS.includes(x));
  if (Array.isArray(n.marks)) o.marks = n.marks.filter((m) => m && m.p).slice(0, 2000).map((m) => ({ p: safeId(m.p), n: String(m.n || '').slice(0, 80), c: safeColor(m.c || '#e53935'), t: +m.t || now() }));
  if (n.lock && /^[a-f0-9]{64}$/.test(n.lock.h) && /^[a-z0-9]{6,40}$/i.test(n.lock.s)) o.lock = { s: n.lock.s, h: n.lock.h };
  if (typeof n.thumb === 'string' && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(n.thumb) && n.thumb.length < 400000) o.thumb = n.thumb;
  return o;
}

export async function restoreZip(file, folder) {
  const F = await fflate();
  const u8 = new Uint8Array(await file.arrayBuffer());
  let z;
  try { z = F.unzipSync(u8); } catch (e) { throw new Error(t('ফাইলটা নষ্ট বা অন্য ধরনের zip')); }
  const mj = z['crowning-notes.json'];
  if (!mj) throw new Error(t('এটা এই অ্যাপের নোট/ব্যাকআপ ফাইল না'));
  const meta = JSON.parse(F.strFromU8(mj));
  if (meta.app !== 'crowning-notes') throw new Error(t('এটা এই অ্যাপের ফাইল না'));
  const out = { notes: [], restored: 0 };
  const getFile = (fid) => { const b = z['files/' + fid]; return b ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : null; };
  if (meta.kind === 'backup') {
    for (const f of meta.folders || []) {
      if (!f || !f.id) continue;
      const fo = { id: safeId(f.id), name: String(f.name || t('ফোল্ডার')).slice(0, 60), created: +f.created || now() };
      if (!(await store.get('folders', fo.id))) await store.put('folders', fo);
    }
  }
  for (const raw of meta.notes || []) {
    let n = cleanNote(raw);
    if (!n) continue;
    const inkRaw = (meta.ink && meta.ink[raw.id]) || {};
    if (meta.kind === 'note') {
      // a note from a friend: always add as a new copy
      const fileMap = {};
      for (const fid of store.noteFiles(n)) fileMap[fid] = ink.uid();
      const oldFiles = Object.keys(fileMap);
      n = { ...n, id: ink.uid(), folder, created: now(), updated: now() };
      n = store.remapFiles(n, fileMap);
      for (const fid of oldFiles) { const b = getFile(fid); if (b) await store.put('files', b, fileMap[fid]); }
    } else {
      const ex = await store.get('notes', n.id);
      if (ex && ex.updated >= n.updated) continue;
      for (const fid of store.noteFiles(n)) { const b = getFile(fid); if (b) await store.put('files', b, fid); }
      out.restored++;
    }
    const entries = [];
    for (const p of n.pages) {
      const arr = (inkRaw[p.id] || []).map(cleanStroke).filter(Boolean);
      entries.push([p.id, arr]);
    }
    await store.putInk(n.id, entries);
    await store.put('notes', n);
    out.notes.push(n);
    await tick();
  }
  return out;
}

// ---------- sharing ----------
export async function deliver(blob, name, mime) {
  const file = new File([blob], name, { type: mime });
  if (navigator.canShare && navigator.share) {
    try {
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return 'shared'; }
    } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  return 'downloaded';
}

// Progress -> ready -> share. Sharing needs its own tap on iPad, so it is a second button.
export function workDialog(title, work, after) {
  return new Promise((resolve) => {
    const box = h(`<div class="work"><h3>${esc(title)}</h3>
      <div class="bar"><i></i></div><p class="muted st">${t('তৈরি হচ্ছে…')}</p>
      <div class="mrow"><button class="btn ghost" data-x="close">${t('বাতিল')}</button><button class="btn primary" data-x="go" hidden>${icon('share')}<span>${t('শেয়ার / সেভ')}</span></button></div>
      <p class="muted small hint" hidden>${t('Share মেনুতে WhatsApp, Telegram, Mail বা "Save to Files" (Google Drive / On My iPad) বেছে নিন।')}</p></div>`);
    let result = null, cancelled = false;
    const close = custom(box, { onClose: () => { cancelled = true; resolve(); } });
    const bar = $('.bar i', box), st = $('.st', box);
    const prog = (f) => { bar.style.width = Math.round(Math.min(1, f) * 100) + '%'; };
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-x]'); if (!b) return;
      if (b.dataset.x === 'close') { close(); return; }
      if (b.dataset.x === 'go' && result) {
        const r = await deliver(result.blob, result.name, result.mime);
        if (r !== 'cancel') { after && after(r); close(); }
      }
    });
    work(prog).then((r) => {
      if (cancelled) return;
      result = r;
      prog(1);
      $('h3', box).textContent = t('তৈরি হয়েছে');
      st.innerHTML = `<b>${esc(r.name)}</b> · ${fmtSize(r.blob.size)}`;
      $('[data-x="go"]', box).hidden = false;
      $('[data-x="close"]', box).textContent = t('বন্ধ');
      $('.hint', box).hidden = false;
    }).catch((e) => {
      if (cancelled) return;
      st.textContent = t('সমস্যা হয়েছে:') + ' ' + ((e && e.message) || t('আবার চেষ্টা করুন'));
      st.classList.add('err');
    });
  });
}

// ctx: { note, ink: Map, page: currentIndex }
export function exportDialog(ctx) {
  const { note } = ctx;
  const inkMap = ctx.ink;
  const page = ctx.curPage ? ctx.curPage() : ctx.page || 0;
  const all = note.pages.map((_, i) => i);
  const base = fileName(note.title);
  const box = h(`<div class="sheet"><h3>${t('শেয়ার বা সেভ')}</h3><div class="list">
    <button class="li" data-e="pdf">${icon('pdf')}<span>${t('দাগসহ PDF (পুরো নোট)')}</span><small>${t('{0} পেজ', bn(note.pages.length))}</small></button>
    <button class="li" data-e="pdf1">${icon('pdf')}<span>${t('শুধু এই পেজের PDF')}</span><small>${t('পেজ')} ${bn(page + 1)}</small></button>
    <button class="li" data-e="png">${icon('image')}<span>${t('এই পেজের ছবি (PNG)')}</span></button>
    <button class="li" data-e="note">${icon('note')}<span>${t('নোট ফাইল (বন্ধুও এডিট করতে পারবে)')}</span><small>.zip</small></button>
  </div></div>`);
  const close = custom(box, { cls: 'sheetwrap' });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-e]'); if (!b) return;
    close();
    const k = b.dataset.e;
    setTimeout(() => {
      if (k === 'pdf') workDialog(t('PDF তৈরি হচ্ছে'), async (prog) => ({ blob: await buildPdf(note, inkMap, all, prog), name: base + '.pdf', mime: 'application/pdf' }));
      else if (k === 'pdf1') workDialog(t('PDF তৈরি হচ্ছে'), async (prog) => ({ blob: await buildPdf(note, inkMap, [page], prog), name: `${base} - ${t('পেজ')} ${page + 1}.pdf`, mime: 'application/pdf' }));
      else if (k === 'png') workDialog(t('ছবি তৈরি হচ্ছে'), async () => ({ blob: await buildPng(note, inkMap, page), name: `${base} - ${t('পেজ')} ${page + 1}.png`, mime: 'image/png' }));
      else if (k === 'note') workDialog(t('নোট ফাইল তৈরি হচ্ছে'), async () => ({ blob: await buildNoteFile(note), name: base + ' (Crowning Note).zip', mime: 'application/zip' }));
    }, 200);
  });
}

// ---------- search inside notes (PDF text + typed text) ----------
// The PDF text is read once per note and kept, so later searches are instant.
export async function indexNote(note) {
  if (!note.pdf) return null;
  const key = 'txt|' + note.id;
  const ex = await store.get('kv', key);
  if (ex && ex.f === note.pdf) return ex;
  const d = await pdfm.doc(note.pdf);
  const want = [...new Set(note.pages.filter((p) => p.k === 'p').map((p) => p.n))];
  const pages = {};
  for (const n of want) {
    try {
      const pg = await d.getPage(n + 1);
      const tc = await pg.getTextContent();
      pages[n] = tc.items.map((it) => it.str + (it.hasEOL ? '\n' : '')).join(' ').replace(/[ \t]+/g, ' ').slice(0, 20000);
      pg.cleanup();
    } catch (e) { pages[n] = ''; }
    await tick();
  }
  const idx = { f: note.pdf, pages };
  await store.put('kv', idx, key);
  return idx;
}
const norm = (x) => x.toLocaleLowerCase();
function snippet(text, q) {
  const i = norm(text).indexOf(norm(q));
  if (i < 0) return null;
  const a = Math.max(0, i - 40), b = Math.min(text.length, i + q.length + 60);
  return (a ? '…' : '') + esc(text.slice(a, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length, b)) + (b < text.length ? '…' : '');
}
export async function searchNoteText(note, q, limit = 30) {
  const out = [];
  let idx = null;
  try { idx = await indexNote(note); } catch (e) {}
  note.pages.forEach((p, i) => {
    if (out.length >= limit) return;
    const texts = (p.objs || []).filter((o) => o.t === 'tx' && o.text).map((o) => o.text);
    if (p.k === 'p' && idx && idx.pages[p.n]) texts.push(idx.pages[p.n]);
    for (const tx of texts) { const sn = snippet(tx, q); if (sn) { out.push({ i, snip: sn }); break; } }
  });
  return out;
}

// Pages from a file, to put inside a note: every PDF page or photo becomes a picture page
export async function filePages(file, onProg) {
  const out = [];
  const W = A4[0];
  if (/pdf$/i.test(file.type || file.name)) {
    const doc = await pdfm.openBytes(await file.arrayBuffer());
    for (let n = 1; n <= doc.numPages; n++) {
      onProg && onProg(t('{0}/{1} পেজ', bn(n), bn(doc.numPages)), (n - 1) / doc.numPages);
      const pg = await doc.getPage(n);
      const vp1 = pg.getViewport({ scale: 1 });
      const sc = Math.min(2.4, 2000 / vp1.width);
      const vp = pg.getViewport({ scale: sc });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const ctx = cv.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.88));
      cv.width = cv.height = 0;
      pg.cleanup();
      const f = ink.uid();
      await store.put('files', await blob.arrayBuffer(), f);
      out.push({ id: ink.uid(), k: 'i', f, mime: 'image/jpeg', w: W, h: Math.round(W * (vp1.height / vp1.width) * 100) / 100, objs: [] });
      await tick();
    }
    doc.destroy();
  } else {
    onProg && onProg(t('ছবি সাজানো হচ্ছে…'));
    const r = await ob.prepareImage(file);
    const f = ink.uid();
    await store.put('files', r.buf, f);
    out.push({ id: ink.uid(), k: 'i', f, mime: r.mime, w: W, h: Math.round(W * (r.h / r.w) * 100) / 100, objs: [] });
  }
  return out;
}
