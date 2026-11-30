// The note editor: smooth writing, tools, pages, zoom and scroll.
import * as store from './store.js';
import * as ink from './ink.js';
import * as pdf from './pdfdoc.js';
import * as io from './io.js';
import { $, $$, h, esc, bn, icon, toast, ask, sheet, popover, closePopover, promptText, settings, saveSettings } from './ui.js';

const PEN_TOOLS = ['pen', 'fpen', 'pencil', 'hl'];
const TOOL_NAMES = { pen: 'বলপেন', fpen: 'ফাউন্টেন পেন', pencil: 'পেন্সিল', hl: 'হাইলাইটার', eraser: 'ইরেজার', lasso: 'লাসো (সিলেক্ট)' };
export const PALETTE = ['#1b1f24', '#4b5563', '#9ca3af', '#ffffff', '#13315c', '#1f5fbf', '#2b8ae6', '#00a3a3',
  '#1b5e20', '#2e7d32', '#7cb342', '#c0ca33', '#b71c1c', '#d32f2f', '#e64a19', '#f57c00',
  '#5d2a91', '#7b3fb5', '#c2185b', '#8d6e63', '#ffd60a', '#7ee081', '#ff8fab', '#7cc4ff'];
export const PAPERS = [['blank', 'খালি'], ['lined', 'লাইন'], ['grid', 'গ্রিড'], ['dot', 'ডট']];
export const PAPER_COLORS = [['#ffffff', 'সাদা'], ['#fdf8e4', 'হালকা হলুদ'], ['#f1f2f4', 'হালকা ধূসর'], ['#eef6ee', 'হালকা সবুজ'], ['#1f2024', 'কালো']];
const ZMIN = 0.5, ZMAX = 5;
let clipboard = null;

export const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#1b1f24');
export const safeId = (s) => String(s).replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || ink.uid();
export function cleanStroke(s) {
  if (!s || !Array.isArray(s.p) || s.p.length < 3 || !ink.TOOLS[s.t]) return null;
  const o = { id: safeId(s.id), t: s.t, c: safeColor(s.c), w: Math.min(80, Math.max(0.2, +s.w || 2)), p: s.p.map((v) => +v || 0) };
  o.p.length -= o.p.length % 3;
  if (s.s) o.s = 1;
  if (s.u) o.u = 1;
  return o;
}

export class Editor {
  constructor(root, note, { onClose }) {
    this.root = root;
    this.note = note;
    this.onClose = onClose;
    this.S = settings();
    this.tool = this.S.lastTool && (PEN_TOOLS.includes(this.S.lastTool) || this.S.lastTool === 'eraser' || this.S.lastTool === 'lasso') ? this.S.lastTool : 'pen';
    this.ink = new Map();
    this.els = [];
    this.byId = new Map();
    this.zoom = 1; this.sx = 0; this.sy = 0;
    this.touches = new Map();
    this.d = null; this.pan = null; this.pinch = null; this.tap = null; this.inert = null;
    this.undoS = []; this.redoS = [];
    this.dirtyP = new Set(); this.metaDirty = false;
    this.sel = null;
    this.rq = new Set(); this.rqBusy = false;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.off = [];
  }

  // ---------- setup ----------
  async open() {
    this.root.innerHTML = '';
    this.root.append(this.dom());
    const raw = await store.inkForNote(this.note.id);
    for (const [pid, arr] of raw) this.ink.set(pid, (arr || []).map(cleanStroke).filter(Boolean));
    this.measure();
    this.makePages();
    this.layout();
    const lp = Math.min(this.note.lastPage || 0, this.note.pages.length - 1);
    this.sy = lp > 0 ? this.tops[lp] - 12 : 0;
    this.applyScroll();
    this.bind();
    this.refreshTools();
    this.refreshUndo();
    this.paperClass();
    if (this.note.pdf && this.note.pendingSizes) this.fixPdfSizes();
  }

  dom() {
    const tb = (a, ic, label) => `<button class="ib" data-a="${a}" title="${label}" aria-label="${label}">${icon(ic)}</button>`;
    const el = h(`<div class="ed">
      <header class="etb">
        <div class="grp gl">${tb('back', 'back', 'লাইব্রেরি')}<button class="ttl" data-a="title"></button></div>
        <div class="grp gt">
          ${['pen', 'fpen', 'pencil', 'hl', 'eraser', 'lasso'].map((t) => `<button class="tl" data-tool="${t}" title="${TOOL_NAMES[t]}" aria-label="${TOOL_NAMES[t]}">${icon(t)}<i></i></button>`).join('')}
          <span class="sep"></span>
          <div class="sws"></div><div class="szs"></div>
        </div>
        <div class="grp gr">
          <button class="ib fm" data-a="finger" title="আঙুল দিয়ে লেখা" aria-label="আঙুল দিয়ে লেখা">${icon('hand')}</button>
          ${tb('undo', 'undo', 'Undo')}${tb('redo', 'redo', 'Redo')}${tb('pages', 'pages', 'পেজগুলো')}${tb('share', 'share', 'শেয়ার / Export')}${tb('more', 'more', 'আরো')}
        </div>
      </header>
      <div class="view">
        <div class="pages"></div>
        <canvas class="live"></canvas>
        <div class="sbar"><div class="sth"></div></div>
        <div class="pgind"></div>
        <button class="pastechip" hidden>${icon('paste')}<span>পেস্ট</span></button>
      </div>
      <div class="selmenu" hidden>
        <button data-s="copy">${icon('copy')}<span>কপি</span></button>
        <button data-s="dup">${icon('dup')}<span>ডুপ্লিকেট</span></button>
        <button data-s="color">${icon('palette')}<span>রং</span></button>
        <button data-s="del" class="danger">${icon('trash')}<span>মুছুন</span></button>
      </div>
      <aside class="pgpanel" aria-label="পেজগুলো">
        <div class="pph"><b>পেজ</b><button class="ib" data-a="pclose" aria-label="বন্ধ">${icon('close')}</button></div>
        <div class="ppl"></div>
        <div class="ppf"><button class="btn ghost wide" data-a="addend">${icon('plus')}<span>শেষে খালি পেজ</span></button></div>
      </aside>
    </div>`);
    this.view = $('.view', el);
    this.pagesEl = $('.pages', el);
    this.live = $('.live', el);
    this.lctx = this.live.getContext('2d');
    this.sbar = $('.sbar', el);
    this.sth = $('.sth', el);
    this.pgind = $('.pgind', el);
    this.selmenu = $('.selmenu', el);
    this.panel = $('.pgpanel', el);
    this.pasteChip = $('.pastechip', el);
    $('.ttl', el).textContent = this.note.title;
    return el;
  }

  measure() {
    const r = this.view.getBoundingClientRect();
    this.vr = r;
    this.vw = Math.max(1, r.width);
    this.vh = Math.max(1, r.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.live.width = Math.round(this.vw * this.dpr);
    this.live.height = Math.round(this.vh * this.dpr);
  }

  makePages() {
    const keep = new Map(this.els.map((e) => [e.dataset.pid, e]));
    this.els = this.note.pages.map((p) => {
      let el = keep.get(p.id);
      if (el) keep.delete(p.id);
      else { el = document.createElement('div'); el.className = 'pg'; el.dataset.pid = p.id; }
      return el;
    });
    for (const el of keep.values()) { this.unbuildEl(el); el.remove(); }
    this.pagesEl.replaceChildren(...this.els);
    this.byId = new Map(this.note.pages.map((p, i) => [p.id, i]));
  }

  layout() {
    const P = this.note.pages;
    const maxW = Math.max(...P.map((p) => p.w));
    const side = this.vw < 700 ? 10 : 24;
    this.base = Math.min((this.vw - side * 2) / maxW, 2.4);
    this.scale = this.base * this.zoom;
    const gap = 14;
    let y = 14;
    this.tops = []; this.lefts = []; this.ws = []; this.hs = [];
    this.cw = Math.max(this.vw, maxW * this.scale + side * 2);
    for (const p of P) {
      const w = p.w * this.scale, hh = p.h * this.scale;
      this.tops.push(y); this.ws.push(w); this.hs.push(hh); this.lefts.push((this.cw - w) / 2);
      y += hh + gap;
    }
    this.ch = y + 60;
    this.els.forEach((el, i) => {
      const st = el.style;
      st.left = this.lefts[i] + 'px'; st.top = this.tops[i] + 'px';
      st.width = this.ws[i] + 'px'; st.height = this.hs[i] + 'px';
    });
    this.pagesEl.style.width = this.cw + 'px';
    this.pagesEl.style.height = this.ch + 'px';
    if (this.sel) this.renderSel();
  }

  // ---------- scrolling & visibility ----------
  clampScroll() {
    this.sx = Math.max(0, Math.min(this.sx, this.cw - this.vw));
    this.sy = Math.max(0, Math.min(this.sy, this.ch - this.vh));
  }
  applyScroll(noInd) {
    this.clampScroll();
    this.pagesEl.style.transform = `translate3d(${-this.sx}px,${-this.sy}px,0)`;
    this.scheduleVis();
    this.updateBar();
    if (!noInd) this.showInd();
    if (this.sel) this.placeSelMenu();
  }
  indexAt(y) {
    const t = this.tops;
    let lo = 0, hi = t.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t[m] <= y) lo = m; else hi = m - 1; }
    return lo;
  }
  curPage() { return this.indexAt(this.sy + this.vh * 0.45); }
  scheduleVis() {
    if (this.visQ) return;
    this.visQ = requestAnimationFrame(() => { this.visQ = 0; this.vis(); });
  }
  vis() {
    const n = this.els.length;
    const a = this.indexAt(this.sy - this.vh), b = this.indexAt(this.sy + this.vh * 2.2);
    for (let i = a; i <= b; i++) this.build(i);
    const ka = this.indexAt(this.sy - this.vh * 3), kb = this.indexAt(this.sy + this.vh * 4);
    const pa = this.indexAt(this.sy - this.vh * 0.3), pb = this.indexAt(this.sy + this.vh * 1.4);
    const ra = this.indexAt(this.sy - this.vh * 1.3), rb = this.indexAt(this.sy + this.vh * 2.4);
    for (let i = 0; i < n; i++) {
      const el = this.els[i];
      if (!el._b) continue;
      if (i < ka || i > kb) { this.unbuildEl(el); continue; }
      const p = this.note.pages[i];
      if (p.k === 'p') {
        if (i >= pa && i <= pb) this.ensurePdf(i);
        else if ((i < ra || i > rb) && el._pdfS) this.releasePdf(el);
      }
    }
  }
  updateBar() {
    const show = this.ch > this.vh * 1.6;
    this.sbar.hidden = !show;
    if (!show) return;
    const th = Math.max(44, (this.vh * this.vh) / this.ch);
    const top = ((this.vh - th) * this.sy) / Math.max(1, this.ch - this.vh);
    this.sth.style.height = th + 'px';
    this.sth.style.transform = `translateY(${top}px)`;
    this.thH = th;
  }
  showInd() {
    const n = this.note.pages.length;
    if (n < 2) return;
    this.pgind.textContent = bn(this.curPage() + 1) + ' / ' + bn(n);
    this.pgind.classList.add('on');
    clearTimeout(this.indT);
    this.indT = setTimeout(() => this.pgind.classList.remove('on'), 900);
  }

  // ---------- page building ----------
  paperStyle() { return (this.note.paper && this.note.paper.style) || 'blank'; }
  paperColor() { return safeColor((this.note.paper && this.note.paper.color) || '#ffffff'); }
  darkPaper() { return this.paperColor() === '#1f2024'; }
  paperClass() {
    this.root.firstElementChild.classList.toggle('darkpaper', this.darkPaper());
    this.pagesEl.style.setProperty('--paper', this.paperColor());
  }
  pathHTML(s) {
    const a = s.t === 'hl' ? ' fill-opacity=".38"' : s.t === 'pencil' ? ' fill-opacity=".82"' : '';
    return `<path data-id="${s.id}" d="${ink.strokeD(s)}" fill="${s.c}"${a}/>`;
  }
  inkOf(pid) { let a = this.ink.get(pid); if (!a) { a = []; this.ink.set(pid, a); } return a; }
  elOf(pid) { const i = this.byId.get(pid); return i === undefined ? null : this.els[i]; }

  build(i) {
    const el = this.els[i];
    if (!el || el._b) return;
    const p = this.note.pages[i];
    el._b = true;
    let hl = '', ik = '';
    for (const s of this.inkOf(p.id)) { if (s.t === 'hl') hl += this.pathHTML(s); else ik += this.pathHTML(s); }
    const st = this.paperStyle();
    const pat = p.k === 'b' && st !== 'blank' ? `<rect class="pat" width="${p.w}" height="${p.h}" fill="url(#pat-${st})"/>` : '';
    const bg = p.k === 'p' ? '<canvas class="pcv"></canvas><div class="pload"></div>' : p.k === 'i' ? '<img class="pimg" alt="" draggable="false">' : '';
    el.classList.toggle('pdfpg', p.k !== 'b');
    const vb = `viewBox="0 0 ${p.w} ${p.h}" preserveAspectRatio="none"`;
    el.innerHTML = `${bg}<svg class="ink hlv" ${vb}>${pat}<g class="hl">${hl}</g></svg><svg class="ink ikv" ${vb}><g class="ik">${ik}</g></svg>`;
    el._hl = $('.hl', el); el._ik = $('.ik', el);
    if (p.k === 'i' && p.f) {
      store.get('files', p.f).then((buf) => {
        if (!el._b || !buf) return;
        el._url = URL.createObjectURL(new Blob([buf], { type: p.mime || 'image/jpeg' }));
        $('.pimg', el).src = el._url;
      });
    }
    if (this.sel && this.sel.pid === p.id) this.renderSel();
  }
  unbuildEl(el) {
    if (!el._b) return;
    if (el._ac) el._ac.abort();
    const cv = $('.pcv', el);
    if (cv) { cv.width = 0; cv.height = 0; }
    if (el._url) URL.revokeObjectURL(el._url);
    el._url = null; el._pdfS = 0; el._want = 0; el._b = false; el._hl = el._ik = null;
    el.innerHTML = '';
  }
  rebuildAll() {
    for (const el of this.els) this.unbuildEl(el);
    this.vis();
  }

  // ---------- PDF rendering ----------
  pdfPx(p) {
    const want = this.scale * this.dpr;
    const maxArea = this.zoom > 1.3 ? 9e6 : 5.5e6;
    const cap = Math.sqrt(maxArea / (p.w * p.h));
    return Math.round(Math.min(want, cap) * 100) / 100;
  }
  ensurePdf(i) {
    const el = this.els[i];
    const p = this.note.pages[i];
    const need = this.pdfPx(p);
    if (el._pdfS && Math.abs(el._pdfS - need) / need < 0.1) return;
    if (el._want === need && this.rq.has(i)) return;
    el._want = need;
    this.rq.add(i);
    this.pumpPdf();
  }
  releasePdf(el) {
    if (el._ac) el._ac.abort();
    const cv = $('.pcv', el);
    if (cv) { cv.width = 0; cv.height = 0; }
    el._pdfS = 0;
    const ld = $('.pload', el); if (ld) ld.hidden = false;
  }
  async pumpPdf() {
    if (this.rqBusy || this.closed) return;
    this.rqBusy = true;
    while (this.rq.size && !this.closed) {
      const mid = this.curPage();
      let best = -1, bd = 1e9;
      for (const i of this.rq) { const dd = Math.abs(i - mid); if (dd < bd) { bd = dd; best = i; } }
      this.rq.delete(best);
      const el = this.els[best];
      if (!el || !el._b) continue;
      const p = this.note.pages[best];
      const cv = $('.pcv', el);
      const want = el._want;
      const ac = new AbortController();
      el._ac = ac;
      let ok = false;
      try { ok = await pdf.render(this.note.pdf, p.n, cv, want, ac.signal); }
      catch (e) { if (!this.pdfErr) { this.pdfErr = true; toast('PDF পেজ দেখাতে সমস্যা হচ্ছে'); } }
      if (ok && el._b) { el._pdfS = want; const ld = $('.pload', el); if (ld) ld.hidden = true; }
    }
    this.rqBusy = false;
  }
  async fixPdfSizes() {
    // Large PDFs open at once using the first page size; exact sizes are filled in quietly.
    try {
      const d = await pdf.doc(this.note.pdf);
      let changed = false;
      for (let i = 0; i < this.note.pages.length && !this.closed; i++) {
        const p = this.note.pages[i];
        if (p.k !== 'p') continue;
        const pg = await d.getPage(p.n + 1);
        const vp = pg.getViewport({ scale: 1 });
        if (Math.abs(vp.width - p.w) > 0.5 || Math.abs(vp.height - p.h) > 0.5) {
          p.w = Math.round(vp.width * 100) / 100; p.h = Math.round(vp.height * 100) / 100;
          changed = true;
          const el = this.els[i]; if (el && el._b) { this.unbuildEl(el); }
        }
        if (i % 25 === 24 && changed) { this.relayoutKeep(); changed = false; }
      }
      if (changed) this.relayoutKeep();
      if (!this.closed) { delete this.note.pendingSizes; this.metaDirty = true; this.saveSoon(); }
    } catch (e) { /* keep first-page sizes */ }
  }

  // keep the same spot on screen while sizes change
  anchor(cx = this.vw / 2, cy = this.vh / 2) {
    const X = this.sx + cx, Y = this.sy + cy;
    const i = this.indexAt(Y);
    return { i, ux: (X - this.lefts[i]) / this.scale, uy: (Y - this.tops[i]) / this.scale, cx, cy };
  }
  restoreAnchor(a) {
    const i = Math.min(a.i, this.tops.length - 1);
    this.sx = this.lefts[i] + a.ux * this.scale - a.cx;
    this.sy = this.tops[i] + a.uy * this.scale - a.cy;
  }
  relayoutKeep() {
    const a = this.anchor();
    this.layout();
    this.restoreAnchor(a);
    this.applyScroll(true);
  }

  // ---------- zoom ----------
  zoomTo(z, cx = this.vw / 2, cy = this.vh / 2) {
    z = Math.max(ZMIN, Math.min(ZMAX, z));
    if (Math.abs(z - this.zoom) < 0.001) return;
    const a = this.anchor(cx, cy);
    this.zoom = z;
    this.layout();
    this.restoreAnchor(a);
    this.applyScroll(true);
    this.showZoom();
  }
  showZoom() {
    this.pgind.textContent = bn(Math.round(this.zoom * 100)) + '%';
    this.pgind.classList.add('on');
    clearTimeout(this.indT);
    this.indT = setTimeout(() => this.pgind.classList.remove('on'), 900);
  }
  startPinch(a, b) {
    this.pan = null;
    const d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    this.pinch = { a: a.id, b: b.id, d0, c0: [(a.x + b.x) / 2, (a.y + b.y) / 2], sx0: this.sx, sy0: this.sy, f: 1, c: [(a.x + b.x) / 2, (a.y + b.y) / 2] };
  }
  movePinch() {
    const P = this.pinch;
    const a = this.touches.get(P.a), b = this.touches.get(P.b);
    if (!a || !b) return;
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const f = Math.max(ZMIN / this.zoom, Math.min(ZMAX / this.zoom, d / P.d0));
    const c = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    P.f = f; P.c = c;
    const X0 = P.sx0 + P.c0[0], Y0 = P.sy0 + P.c0[1];
    P.tx = X0 * f - c[0]; P.ty = Y0 * f - c[1];
    this.pagesEl.style.transform = `translate3d(${-P.tx}px,${-P.ty}px,0) scale(${f})`;
    if (Math.abs(f - 1) > 0.02) { this.pgind.textContent = bn(Math.round(this.zoom * f * 100)) + '%'; this.pgind.classList.add('on'); }
  }
  endPinch() {
    const P = this.pinch;
    this.pinch = null;
    if (!P) return;
    if (P.tx === undefined) { this.applyScroll(true); return; }
    // point under the fingers' centre, in old layout coordinates
    const X = (P.tx + P.c[0]) / P.f, Y = (P.ty + P.c[1]) / P.f;
    const i = this.indexAt(Y);
    const a = { i, ux: (X - this.lefts[i]) / this.scale, uy: (Y - this.tops[i]) / this.scale, cx: P.c[0], cy: P.c[1] };
    let z = this.zoom * P.f;
    if (Math.abs(z - 1) < 0.06) z = 1; // snap to fit width
    this.zoom = Math.max(ZMIN, Math.min(ZMAX, z));
    this.layout();
    this.restoreAnchor(a);
    this.applyScroll(true);
    clearTimeout(this.indT);
    this.indT = setTimeout(() => this.pgind.classList.remove('on'), 700);
  }

  // ---------- inertia ----------
  stopInertia() { if (this.inert) { cancelAnimationFrame(this.inert.raf); this.inert = null; } }
  startInertia(vx, vy) {
    this.stopInertia();
    let last = performance.now();
    const st = { vx, vy, raf: 0 };
    const step = (t) => {
      const dt = Math.min(40, t - last); last = t;
      this.sx -= st.vx * dt; this.sy -= st.vy * dt;
      const k = Math.pow(0.9955, dt);
      st.vx *= k; st.vy *= k;
      const bx = this.sx, by = this.sy;
      this.applyScroll();
      if (bx !== this.sx) st.vx = 0;
      if (by !== this.sy) st.vy = 0;
      if (Math.hypot(st.vx, st.vy) < 0.02) { this.inert = null; return; }
      st.raf = requestAnimationFrame(step);
    };
    st.raf = requestAnimationFrame(step);
    this.inert = st;
  }

  // ---------- input ----------
  bind() {
    const v = this.view;
    const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); this.off.push(() => t.removeEventListener(ev, fn, o)); };
    on(v, 'pointerdown', (e) => this.onDown(e));
    on(v, 'pointermove', (e) => this.onMove(e));
    on(v, 'pointerup', (e) => this.onUp(e, false));
    on(v, 'pointercancel', (e) => this.onUp(e, true));
    on(v, 'lostpointercapture', (e) => { if (this.d && this.d.id === e.pointerId) this.onUp(e, false); });
    // stop iOS loupe / callouts / text selection while writing
    const stop = (e) => { if (e.target.closest && e.target.closest('.pastechip')) return; if (e.cancelable) e.preventDefault(); };
    on(v, 'touchstart', stop, { passive: false });
    on(v, 'touchmove', stop, { passive: false });
    on(v, 'contextmenu', stop);
    on(v, 'wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) this.zoomTo(this.zoom * Math.exp(-e.deltaY * 0.01), e.clientX - this.vr.left, e.clientY - this.vr.top);
      else { this.stopInertia(); this.sx += e.deltaX; this.sy += e.deltaY; this.applyScroll(); }
    }, { passive: false });
    on(window, 'resize', () => { const a = this.anchor(); this.measure(); this.layout(); this.restoreAnchor(a); this.applyScroll(true); });
    on(window, 'keydown', (e) => {
      if (e.target.closest && e.target.closest('input,textarea')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel) { e.preventDefault(); this.selAction('del'); }
    });
    const flush = () => this.flush();
    on(document, 'visibilitychange', () => { if (document.hidden) flush(); });
    on(window, 'pagehide', flush);
    // toolbar
    on(this.root, 'click', (e) => this.onClick(e));
    // scrollbar drag
    on(this.sth, 'pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      this.stopInertia();
      this.sth.setPointerCapture(e.pointerId);
      const y0 = e.clientY, s0 = this.sy;
      const mv = (ev) => {
        const k = (this.ch - this.vh) / Math.max(1, this.vh - this.thH);
        this.sy = s0 + (ev.clientY - y0) * k;
        this.applyScroll();
      };
      const up = () => { this.sth.removeEventListener('pointermove', mv); this.sth.removeEventListener('pointerup', up); this.sth.removeEventListener('pointercancel', up); };
      this.sth.addEventListener('pointermove', mv);
      this.sth.addEventListener('pointerup', up);
      this.sth.addEventListener('pointercancel', up);
    });
  }

  vpt(e) { return { x: e.clientX - this.vr.left, y: e.clientY - this.vr.top }; }
  toPage(i, vx, vy) { return { x: (vx + this.sx - this.lefts[i]) / this.scale, y: (vy + this.sy - this.tops[i]) / this.scale }; }
  pageAt(vx, vy) {
    const X = vx + this.sx, Y = vy + this.sy;
    const i = this.indexAt(Y);
    if (Y < this.tops[i] || Y > this.tops[i] + this.hs[i] || X < this.lefts[i] || X > this.lefts[i] + this.ws[i]) return -1;
    return i;
  }
  liveTouches() { return [...this.touches.values()].filter((t) => !t.dead); }

  onDown(e) {
    if (e.target.closest('.sbar,.pastechip')) return;
    closePopover();
    const now = performance.now();
    const pt = this.vpt(e);
    if (e.pointerType === 'touch') {
      const big = (e.width || 0) > 80 || (e.height || 0) > 80; // a resting palm, not a finger
      const tc = { id: e.pointerId, x: pt.x, y: pt.y, x0: pt.x, y0: pt.y, t0: now, dead: big || (this.d && this.d.ptype !== 'touch') };
      this.touches.set(e.pointerId, tc);
      if (tc.dead) return;
      this.stopInertia();
      const live = this.liveTouches();
      if (live.length === 1) this.tap = { t0: now, max: 1, moved: false };
      else if (this.tap && now - this.tap.t0 < 260) this.tap.max = Math.max(this.tap.max, live.length);
      else this.tap = null;
      if (live.length === 1) {
        if (this.S.input === 'finger' && !this.d) this.begin(e, 'touch');
        else this.pan = { id: e.pointerId, lx: pt.x, ly: pt.y, active: false, sm: [[now, pt.x, pt.y]] };
      } else if (live.length === 2) {
        if (this.d && this.d.ptype === 'touch') {
          if (now - this.d.t0 < 200 || this.d.np < 14) this.cancelDraw();
          else { tc.dead = true; return; }
        }
        this.startPinch(live[0], live[1]);
      }
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) {
      this.view.setPointerCapture(e.pointerId);
      this.pan = { id: e.pointerId, lx: pt.x, ly: pt.y, active: true, sm: [[now, pt.x, pt.y]], mouse: true };
      return;
    }
    // pen or mouse: fingers on the screen now are a resting hand
    for (const t of this.touches.values()) t.dead = true;
    if (this.pinch) this.endPinch();
    this.pan = null; this.tap = null;
    this.stopInertia();
    try { this.view.setPointerCapture(e.pointerId); } catch (er) {}
    this.begin(e, e.pointerType);
  }

  onMove(e) {
    const pt = this.vpt(e);
    if (e.pointerType === 'touch') {
      const tc = this.touches.get(e.pointerId);
      if (!tc || tc.dead) return;
      tc.x = pt.x; tc.y = pt.y;
      if (Math.hypot(tc.x - tc.x0, tc.y - tc.y0) > 12 && this.tap) this.tap.moved = true;
      if (this.pinch) { this.movePinch(); return; }
    }
    if (this.d && this.d.id === e.pointerId) { this.moveTool(e); return; }
    const P = this.pan;
    if (P && P.id === e.pointerId) {
      const dx = pt.x - P.lx, dy = pt.y - P.ly;
      if (!P.active) {
        const tc = this.touches.get(e.pointerId);
        if (tc && Math.hypot(pt.x - tc.x0, pt.y - tc.y0) < 7) return;
        P.active = true;
      }
      P.lx = pt.x; P.ly = pt.y;
      this.sx -= dx; this.sy -= dy;
      const now = performance.now();
      P.sm.push([now, pt.x, pt.y]);
      while (P.sm.length > 2 && now - P.sm[0][0] > 90) P.sm.shift();
      this.applyScroll();
    }
  }

  onUp(e, cancel) {
    if (e.pointerType === 'touch') {
      const tc = this.touches.get(e.pointerId);
      this.touches.delete(e.pointerId);
      if (!tc) return;
      const now = performance.now();
      // two-finger tap = undo, three-finger tap = redo
      if (this.tap && !tc.dead && this.liveTouches().length === 0 && !this.tap.moved && now - this.tap.t0 < 320 && this.tap.max >= 2) {
        const n = this.tap.max;
        this.tap = null;
        if (this.pinch) { this.pinch = null; this.applyScroll(true); }
        n >= 3 ? this.redo() : this.undo();
        return;
      }
      if (this.pinch && (this.pinch.a === e.pointerId || this.pinch.b === e.pointerId)) {
        this.endPinch();
        const rest = this.liveTouches();
        if (rest.length === 1) this.pan = { id: rest[0].id, lx: rest[0].x, ly: rest[0].y, active: true, sm: [[now, rest[0].x, rest[0].y]] };
        return;
      }
    }
    if (this.d && this.d.id === e.pointerId) { this.endTool(cancel); return; }
    const P = this.pan;
    if (P && P.id === e.pointerId) {
      this.pan = null;
      if (P.active && P.sm.length >= 2 && !cancel) {
        const a = P.sm[0], b = P.sm[P.sm.length - 1];
        const dt = b[0] - a[0];
        if (dt > 0 && performance.now() - b[0] < 60) {
          const vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt;
          if (Math.hypot(vx, vy) > 0.25) this.startInertia(vx, vy);
        }
      }
    }
  }

  // ---------- tools ----------
  begin(e, ptype) {
    const pt = this.vpt(e);
    const tool = this.tool;
    const now = performance.now();
    if (tool === 'lasso') {
      if (this.sel) {
        const hit = this.selHit(pt.x, pt.y);
        if (hit) { this.d = { kind: hit, id: e.pointerId, ptype, t0: now, sx: pt.x, sy: pt.y, np: 0 }; this.selmenu.hidden = true; return; }
        this.clearSel();
      }
      const i = this.pageAt(pt.x, pt.y);
      if (i < 0) return;
      const q = this.toPage(i, pt.x, pt.y);
      this.d = { kind: 'lasso', id: e.pointerId, ptype, t0: now, page: i, poly: [[q.x, q.y]], np: 0 };
    } else if (tool === 'eraser') {
      this.clearSel();
      this.d = { kind: 'erase', id: e.pointerId, ptype, t0: now, last: null, ch: new Map(), np: 0, cur: [pt.x, pt.y] };
      this.eraseAt(pt.x, pt.y);
    } else {
      const i = this.pageAt(pt.x, pt.y);
      if (i < 0) return;
      this.clearSel();
      const cfg = this.S.tools[tool];
      const sim = ptype !== 'pen' || this.S.pressure === 'speed' || this.S.noPressure;
      this.d = {
        kind: 'ink', id: e.pointerId, ptype, t0: now, page: i, t: tool, c: safeColor(cfg.c), w: cfg.w,
        pts: [], raw: [], sim, n: 0, pmin: 9, pmax: -9, decided: ptype !== 'pen' || this.S.pressure === 'speed', np: 0,
        hx: pt.x, hy: pt.y, ht: now, shape: null, pred: null,
      };
      this.live.style.mixBlendMode = tool === 'hl' && !this.darkPaper() ? 'multiply' : 'normal';
      this.addPts(e);
    }
    this.loop();
  }

  moveTool(e) {
    const d = this.d;
    d.np++;
    if (d.kind === 'ink') this.addPts(e);
    else if (d.kind === 'erase') {
      const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
      for (const ev of evs.length ? evs : [e]) { const p = this.vpt(ev); this.eraseAt(p.x, p.y); }
    } else if (d.kind === 'lasso') {
      const p = this.vpt(e);
      const q = this.toPage(d.page, p.x, p.y);
      const l = d.poly[d.poly.length - 1];
      if (Math.hypot(q.x - l[0], q.y - l[1]) * this.scale > 2) d.poly.push([q.x, q.y]);
    } else if (d.kind === 'move' || d.kind === 'scale') this.dragSel(e);
  }

  addPts(e) {
    const d = this.d;
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    const list = evs.length ? evs : [e];
    const i = d.page;
    for (const ev of list) {
      const vx = ev.clientX - this.vr.left, vy = ev.clientY - this.vr.top;
      const q = this.toPage(i, vx, vy);
      if (d.shape === 'line') { d.pts = ink.linePts(d.la[0], d.la[1], q.x, q.y); continue; }
      if (d.shape) continue;
      let raw = 0.5;
      if (d.ptype === 'pen') {
        raw = ev.pressure;
        d.n++;
        if (raw < d.pmin) d.pmin = raw;
        if (raw > d.pmax) d.pmax = raw;
      }
      const L = d.pts.length;
      if (L && Math.hypot(q.x - d.pts[L - 3], q.y - d.pts[L - 2]) < 0.12) continue;
      d.pts.push(q.x, q.y, this.pmap(d, raw));
      d.raw.push(raw);
      if (Math.hypot(vx - d.hx, vy - d.hy) > 4) { d.hx = vx; d.hy = vy; d.ht = performance.now(); }
    }
    if (!d.decided && d.n >= 12) {
      d.decided = true;
      const flat = d.pmax - d.pmin < 0.004 || d.pmax <= 0;
      if (flat !== d.sim) {
        d.sim = flat;
        for (let k = 0; k < d.raw.length; k++) d.pts[k * 3 + 2] = this.pmap(d, d.raw[k]);
      }
      if (this.S.noPressure !== flat) { this.S.noPressure = flat; saveSettings(); }
    }
    d.pred = null;
    if (!d.shape && e.getPredictedEvents && d.t !== 'hl') {
      const pe = e.getPredictedEvents();
      if (pe && pe.length) {
        const ev = pe[Math.min(1, pe.length - 1)];
        const q = this.toPage(i, ev.clientX - this.vr.left, ev.clientY - this.vr.top);
        d.pred = [q.x, q.y, d.pts.length ? d.pts[d.pts.length - 1] : 0.5];
      }
    }
  }
  pmap(d, raw) {
    if (d.sim || d.ptype !== 'pen') return 0.5;
    return raw > 0 ? Math.min(1, 0.12 + 0.88 * Math.pow(raw, 0.75)) : 0.5;
  }

  loop() {
    if (this.rafOn) return;
    this.rafOn = true;
    const frame = () => {
      try { this.frame(); } catch (e) { console.error(e); this.rafOn = false; return; }
      if (this.rafOn) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  frame() {
    {
      const ctx = this.lctx, dpr = this.dpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.live.width, this.live.height);
      const d = this.d;
      if (!d) { this.rafOn = false; this.live.style.mixBlendMode = 'normal'; return; }
      if (d.kind === 'ink') {
        if (this.S.shapes && !d.shape && d.pts.length >= 24 && performance.now() - d.ht > 520) {
          const r = ink.recognize(d.pts);
          d.ht = Infinity;
          if (r) { d.shape = r.kind; d.pts = r.p; d.la = r.a; d.pred = null; }
        }
        const i = d.page;
        const ox = (this.lefts[i] - this.sx) * dpr, oy = (this.tops[i] - this.sy) * dpr, k = this.scale * dpr;
        ctx.save();
        ctx.beginPath(); ctx.rect(ox, oy, this.ws[i] * dpr, this.hs[i] * dpr); ctx.clip();
        ctx.setTransform(k, 0, 0, k, ox, oy);
        const s = { t: d.t, c: d.c, w: d.w, p: d.pred ? d.pts.concat(d.pred) : d.pts, s: d.sim ? 1 : 0, u: d.shape ? 1 : 0 };
        if (s.p.length) {
          ctx.fillStyle = d.c;
          ctx.globalAlpha = ink.TOOLS[d.t].alpha;
          ink.drawPoly(ctx, ink.outline(s, false));
        }
        ctx.restore();
      } else if (d.kind === 'lasso') {
        const i = d.page;
        const k = this.scale * dpr, ox = (this.lefts[i] - this.sx) * dpr, oy = (this.tops[i] - this.sy) * dpr;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.beginPath();
        d.poly.forEach(([x, y], j) => (j ? ctx.lineTo : ctx.moveTo).call(ctx, ox + x * k, oy + y * k));
        ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([6 * dpr, 5 * dpr]);
        ctx.strokeStyle = '#1f5fbf'; ctx.stroke();
        ctx.fillStyle = 'rgba(31,95,191,.07)'; ctx.fill();
        ctx.setLineDash([]);
      } else if (d.kind === 'erase' && d.cur) {
        const r = this.S.tools.eraser.w * dpr;
        ctx.beginPath(); ctx.arc(d.cur[0] * dpr, d.cur[1] * dpr, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(120,130,140,.14)'; ctx.fill();
        ctx.lineWidth = 1.2 * dpr; ctx.strokeStyle = 'rgba(80,90,100,.65)'; ctx.stroke();
      }
    }
  }

  cancelDraw() {
    const d = this.d;
    this.d = null;
    if (d && d.kind === 'erase') this.finishErase(d);
  }

  endTool(cancel) {
    const d = this.d;
    this.d = null;
    if (!d) return;
    if (d.kind === 'ink') {
      if (!d.pts.length || (cancel && d.pts.length < 12)) return;
      const p = d.pts.map((v, j) => (j % 3 === 2 ? Math.round(v * 1000) / 1000 : Math.round(v * 100) / 100));
      const s = { id: ink.uid(), t: d.t, c: d.c, w: d.w, p };
      if (d.sim) s.s = 1;
      if (d.shape) s.u = 1;
      const pid = this.note.pages[d.page].id;
      this.add(pid, [s]);
      this.pushOp([{ pid, removed: [], added: [s] }]);
      this.autoPage(d.page);
    } else if (d.kind === 'erase') this.finishErase(d);
    else if (d.kind === 'lasso') this.finishLasso(d);
    else if (d.kind === 'move' || d.kind === 'scale') this.finishDrag(d);
  }

  autoPage(i) {
    const P = this.note.pages;
    if (i !== P.length - 1 || P[i].k !== 'b') return;
    P.push({ id: ink.uid(), k: 'b', w: P[i].w, h: P[i].h });
    this.metaDirty = true;
    this.makePages();
    this.layout();
    this.applyScroll(true);
    this.saveSoon();
  }

  // ----- eraser -----
  eraseAt(vx, vy) {
    const d = this.d;
    d.cur = [vx, vy];
    const i = this.pageAt(vx, vy);
    if (i < 0) { d.last = null; return; }
    const q = this.toPage(i, vx, vy);
    const r = this.S.tools.eraser.w / this.scale;
    const L = d.last && d.last.i === i ? d.last : { i, x: q.x, y: q.y };
    const pid = this.note.pages[i].id;
    if (!d.ch.has(pid)) d.ch.set(pid, { pid, removed: [], added: [] });
    const ch = d.ch.get(pid);
    const rec = (s) => { const j = ch.added.indexOf(s); if (j >= 0) ch.added.splice(j, 1); else ch.removed.push(s); };
    const strokes = this.inkOf(pid);
    if (this.S.tools.eraser.mode === 'stroke') {
      const rm = strokes.filter((s) => ink.hits(s, L.x, L.y, q.x, q.y, r));
      if (rm.length) { rm.forEach(rec); this.remove(pid, rm.map((s) => s.id)); }
    } else {
      for (const s of strokes.slice()) {
        const pieces = ink.cut(s, L.x, L.y, q.x, q.y, r);
        if (!pieces) continue;
        rec(s);
        this.remove(pid, [s.id]);
        if (pieces.length) { this.add(pid, pieces); ch.added.push(...pieces); }
      }
    }
    d.last = { i, x: q.x, y: q.y };
  }
  finishErase(d) {
    const ops = [...d.ch.values()].filter((c) => c.removed.length || c.added.length);
    if (ops.length) this.pushOp(ops);
  }

  // ----- lasso selection -----
  finishLasso(d) {
    if (d.poly.length < 4) return;
    const pid = this.note.pages[d.page].id;
    const ids = [];
    for (const s of this.inkOf(pid)) {
      const n = s.p.length / 3;
      const step = Math.max(1, Math.floor(n / 40));
      let ins = 0, tot = 0;
      for (let k = 0; k < n; k += step) { tot++; if (ink.inPoly(s.p[k * 3], s.p[k * 3 + 1], d.poly)) ins++; }
      if (tot && ins / tot >= 0.55) ids.push(s.id);
    }
    if (!ids.length) return;
    this.setSel(pid, ids);
  }
  setSel(pid, ids) {
    this.sel = { pid, ids: new Set(ids) };
    this.selBB();
    this.renderSel();
    this.refreshPaste();
  }
  selStrokes() { return this.sel ? this.inkOf(this.sel.pid).filter((s) => this.sel.ids.has(s.id)) : []; }
  selBB() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of this.selStrokes()) { const b = ink.bbox(s); x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
    this.sel.bb = [x0 - 3, y0 - 3, x1 + 3, y1 + 3];
  }
  renderSel() {
    $$('.selbox', this.pagesEl).forEach((e) => e.remove());
    if (!this.sel) { this.selmenu.hidden = true; return; }
    const el = this.elOf(this.sel.pid);
    if (!el || !el._b) { this.selmenu.hidden = true; return; }
    const [x0, y0, x1, y1] = this.sel.bb, k = this.scale;
    const box = h(`<div class="selbox"><span class="selh"></span></div>`);
    Object.assign(box.style, { left: x0 * k + 'px', top: y0 * k + 'px', width: (x1 - x0) * k + 'px', height: (y1 - y0) * k + 'px' });
    el.append(box);
    this.selEl = box;
    this.placeSelMenu();
  }
  placeSelMenu() {
    if (!this.sel || (this.d && (this.d.kind === 'move' || this.d.kind === 'scale'))) return;
    const i = this.byId.get(this.sel.pid);
    if (i === undefined) return;
    const [x0, y0, x1] = this.sel.bb, k = this.scale;
    const m = this.selmenu;
    m.hidden = false;
    const left = this.vr.left + this.lefts[i] - this.sx + ((x0 + x1) / 2) * k;
    let top = this.vr.top + this.tops[i] - this.sy + y0 * k - m.offsetHeight - 12;
    if (top < this.vr.top + 6) top = this.vr.top + this.tops[i] - this.sy + this.sel.bb[3] * k + 12;
    m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, left - m.offsetWidth / 2)) + 'px';
    m.style.top = Math.max(this.vr.top + 6, Math.min(window.innerHeight - m.offsetHeight - 8, top)) + 'px';
  }
  clearSel() {
    if (!this.sel) return;
    this.sel = null;
    this.renderSel();
    this.refreshPaste();
  }
  selHit(vx, vy) {
    const i = this.byId.get(this.sel.pid);
    if (i === undefined) return null;
    const q = this.toPage(i, vx, vy);
    const [x0, y0, x1, y1] = this.sel.bb;
    const pad = 10 / this.scale, hp = 26 / this.scale;
    if (Math.abs(q.x - x1) < hp && Math.abs(q.y - y1) < hp) return 'scale';
    if (q.x > x0 - pad && q.x < x1 + pad && q.y > y0 - pad && q.y < y1 + pad) return 'move';
    return null;
  }
  dragSel(e) {
    const d = this.d;
    const p = this.vpt(e);
    const k = this.scale;
    const [x0, y0, x1, y1] = this.sel.bb;
    let tr;
    if (d.kind === 'move') {
      d.dx = (p.x - d.sx) / k; d.dy = (p.y - d.sy) / k;
      tr = `translate(${d.dx} ${d.dy})`;
      this.selEl.style.transform = `translate(${d.dx * k}px,${d.dy * k}px)`;
    } else {
      const i = this.byId.get(this.sel.pid);
      const q = this.toPage(i, p.x, p.y);
      const f0 = Math.hypot(x1 - x0, y1 - y0);
      d.f = Math.max(0.15, Math.min(8, Math.hypot(q.x - x0, q.y - y0) / f0));
      tr = `translate(${x0} ${y0}) scale(${d.f}) translate(${-x0} ${-y0})`;
      this.selEl.style.width = (x1 - x0) * k * d.f + 'px';
      this.selEl.style.height = (y1 - y0) * k * d.f + 'px';
    }
    const el = this.elOf(this.sel.pid);
    for (const id of this.sel.ids) { const pe = el && $(`path[data-id="${id}"]`, el); if (pe) pe.setAttribute('transform', tr); }
  }
  finishDrag(d) {
    const pid = this.sel.pid;
    const olds = this.selStrokes();
    const [x0, y0] = this.sel.bb;
    let news;
    if (d.kind === 'move') {
      if (!d.dx && !d.dy) { this.renderSel(); return; }
      news = olds.map((s) => ink.transform(s, (x, y) => [x + d.dx, y + d.dy]));
    } else {
      if (!d.f) { this.renderSel(); return; }
      news = olds.map((s) => ink.transform(s, (x, y) => [x0 + (x - x0) * d.f, y0 + (y - y0) * d.f], d.f));
    }
    this.replace(pid, olds, news);
    this.selBB();
    this.renderSel();
  }
  replace(pid, olds, news, select = true) {
    this.remove(pid, olds.map((s) => s.id));
    this.add(pid, news);
    this.pushOp([{ pid, removed: olds, added: news }]);
    if (select) { this.sel = { pid, ids: new Set(news.map((s) => s.id)) }; this.selBB(); }
  }
  selAction(a, btn) {
    if (!this.sel) return;
    const pid = this.sel.pid;
    const olds = this.selStrokes();
    if (a === 'del') {
      this.remove(pid, olds.map((s) => s.id));
      this.pushOp([{ pid, removed: olds, added: [] }]);
      this.clearSel();
    } else if (a === 'copy') {
      clipboard = olds.map(ink.strip);
      toast('কপি হয়েছে। অন্য পেজে লাসো বেছে নিয়ে "পেস্ট" চাপুন');
      this.refreshPaste();
    } else if (a === 'dup') {
      const news = olds.map((s) => ({ ...ink.transform(s, (x, y) => [x + 14, y + 14]), id: ink.uid() }));
      this.add(pid, news);
      this.pushOp([{ pid, removed: [], added: news }]);
      this.setSel(pid, news.map((s) => s.id));
    } else if (a === 'color') {
      const box = h(`<div class="pal">${PALETTE.map((c) => `<button class="swc" style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>`);
      const close = popover(btn, box);
      box.onclick = (e) => {
        const b = e.target.closest('[data-c]'); if (!b) return;
        const c = b.dataset.c;
        const news = olds.map((s) => ({ ...ink.strip(s), c }));
        this.replace(pid, olds, news);
        this.renderSel();
        close();
      };
    }
  }
  paste() {
    if (!clipboard || !clipboard.length) return;
    const i = this.curPage();
    const p = this.note.pages[i];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of clipboard) { const b = ink.bbox({ ...s }); x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
    // centre it in the visible part of the page
    const vc = this.toPage(i, this.vw / 2, this.vh / 2);
    const cx = Math.max((x1 - x0) / 2, Math.min(p.w - (x1 - x0) / 2, vc.x)), cy = Math.max((y1 - y0) / 2, Math.min(p.h - (y1 - y0) / 2, vc.y));
    const dx = cx - (x0 + x1) / 2, dy = cy - (y0 + y1) / 2;
    const news = clipboard.map((s) => ({ ...ink.transform(s, (x, y) => [x + dx, y + dy]), id: ink.uid() }));
    this.add(p.id, news);
    this.pushOp([{ pid: p.id, removed: [], added: news }]);
    this.setTool('lasso');
    this.setSel(p.id, news.map((s) => s.id));
  }
  refreshPaste() { this.pasteChip.hidden = !(clipboard && clipboard.length && this.tool === 'lasso' && !this.sel); }

  // ---------- stroke store ----------
  add(pid, arr) {
    if (!arr.length) return;
    this.inkOf(pid).push(...arr);
    const el = this.elOf(pid);
    if (el && el._b) {
      let hl = '', ik = '';
      for (const s of arr) { if (s.t === 'hl') hl += this.pathHTML(s); else ik += this.pathHTML(s); }
      if (hl) el._hl.insertAdjacentHTML('beforeend', hl);
      if (ik) el._ik.insertAdjacentHTML('beforeend', ik);
    }
    this.dirty(pid);
  }
  remove(pid, ids) {
    if (!ids.length) return;
    const set = new Set(ids);
    this.ink.set(pid, this.inkOf(pid).filter((s) => !set.has(s.id)));
    const el = this.elOf(pid);
    if (el && el._b) for (const id of ids) { const pe = $(`path[data-id="${id}"]`, el); if (pe) pe.remove(); }
    this.dirty(pid);
  }
  pushOp(op) {
    this.undoS.push(op);
    if (this.undoS.length > 200) this.undoS.shift();
    this.redoS = [];
    this.refreshUndo();
  }
  undo() {
    const op = this.undoS.pop();
    if (!op) return;
    this.clearSel();
    for (const c of op.slice().reverse()) { if (!this.byId.has(c.pid)) continue; this.remove(c.pid, c.added.map((s) => s.id)); this.add(c.pid, c.removed); }
    this.redoS.push(op);
    this.refreshUndo();
  }
  redo() {
    const op = this.redoS.pop();
    if (!op) return;
    this.clearSel();
    for (const c of op) { if (!this.byId.has(c.pid)) continue; this.remove(c.pid, c.removed.map((s) => s.id)); this.add(c.pid, c.added); }
    this.undoS.push(op);
    this.refreshUndo();
  }
  refreshUndo() {
    $('[data-a="undo"]', this.root).disabled = !this.undoS.length;
    $('[data-a="redo"]', this.root).disabled = !this.redoS.length;
  }

  // ---------- saving ----------
  dirty(pid) { this.dirtyP.add(pid); this.saveSoon(); }
  saveSoon() { clearTimeout(this.saveT); this.saveT = setTimeout(() => this.flush(), 600); }
  async flush() {
    clearTimeout(this.saveT);
    if (!this.dirtyP.size && !this.metaDirty) return;
    const pids = [...this.dirtyP];
    this.dirtyP.clear();
    this.metaDirty = false;
    try {
      await store.putInk(this.note.id, pids.map((pid) => [pid, this.inkOf(pid).map(ink.strip)]));
      this.note.updated = Date.now();
      this.note.lastPage = this.curPage();
      await store.put('notes', this.note);
    } catch (e) {
      pids.forEach((p) => this.dirtyP.add(p));
      this.metaDirty = true;
      toast('সেভ করতে সমস্যা হয়েছে। আইপ্যাডে জায়গা আছে কি না দেখুন।', 5000);
    }
  }

  // ---------- toolbar ----------
  setTool(t) {
    if (this.tool !== t) this.clearSel();
    this.tool = t;
    this.S.lastTool = t;
    saveSettings();
    this.refreshTools();
  }
  refreshTools() {
    $$('.tl', this.root).forEach((b) => {
      const t = b.dataset.tool;
      b.classList.toggle('on', t === this.tool);
      const cfg = this.S.tools[t];
      if (cfg && cfg.c) b.querySelector('i').style.background = safeColor(cfg.c);
    });
    const cfg = this.S.tools[this.tool];
    const sws = $('.sws', this.root), szs = $('.szs', this.root);
    if (PEN_TOOLS.includes(this.tool)) {
      sws.innerHTML = cfg.sw.map((c, j) => `<button class="sw ${c === cfg.c ? 'on' : ''}" style="--c:${safeColor(c)}" data-sw="${j}" aria-label="রং ${j + 1}"></button>`).join('');
    } else sws.innerHTML = '';
    if (this.tool !== 'lasso') {
      const mx = Math.max(...cfg.sz);
      szs.innerHTML = cfg.sz.map((w, j) => `<button class="sz ${Math.abs(w - cfg.w) < 0.01 ? 'on' : ''}" data-sz="${j}" aria-label="সাইজ ${j + 1}"><i style="--d:${(5 + (w / mx) * 13).toFixed(1)}px"></i></button>`).join('');
    } else szs.innerHTML = '';
    $('.fm', this.root).classList.toggle('on', this.S.input === 'finger');
    this.refreshPaste();
  }

  onClick(e) {
    const b = e.target.closest('button');
    if (!b || !this.root.contains(b)) return;
    if (b.dataset.tool) {
      const t = b.dataset.tool;
      if (t === this.tool) this.toolPop(b, t); else this.setTool(t);
      return;
    }
    if (b.dataset.sw !== undefined) {
      const cfg = this.S.tools[this.tool], j = +b.dataset.sw;
      if (cfg.c === cfg.sw[j]) this.colorPop(b, j);
      else { cfg.c = cfg.sw[j]; saveSettings(); this.refreshTools(); }
      return;
    }
    if (b.dataset.sz !== undefined) {
      const cfg = this.S.tools[this.tool], j = +b.dataset.sz;
      if (Math.abs(cfg.w - cfg.sz[j]) < 0.01) this.sizePop(b, j);
      else { cfg.w = cfg.sz[j]; saveSettings(); this.refreshTools(); }
      return;
    }
    if (b.dataset.s) { this.selAction(b.dataset.s, b); return; }
    if (b.classList.contains('pastechip')) { this.paste(); return; }
    const a = b.dataset.a;
    if (a === 'back') this.close();
    else if (a === 'title') this.rename();
    else if (a === 'undo') this.undo();
    else if (a === 'redo') this.redo();
    else if (a === 'pages') this.togglePanel();
    else if (a === 'pclose') this.togglePanel(false);
    else if (a === 'addend') this.addPage(this.note.pages.length - 1, true);
    else if (a === 'share') { this.clearSel(); this.flush().then(() => io.exportDialog(this)); }
    else if (a === 'more') this.moreMenu();
    else if (a === 'finger') {
      this.S.input = this.S.input === 'finger' ? 'pen' : 'finger';
      saveSettings(); this.refreshTools();
      toast(this.S.input === 'finger' ? 'আঙুল দিয়েও লেখা যাবে। স্ক্রল করুন দুই আঙুলে।' : 'শুধু পেন/স্টাইলাস দিয়ে লেখা। আঙুলে স্ক্রল।');
    }
  }

  toolPop(btn, t) {
    if (t === 'eraser') {
      const m = this.S.tools.eraser.mode;
      const box = h(`<div class="popc"><b>ইরেজার</b>
        <div class="seg"><button data-m="stroke" class="${m === 'stroke' ? 'on' : ''}">পুরো দাগ মুছবে</button><button data-m="part" class="${m === 'part' ? 'on' : ''}">যতটুকু ঘষবেন</button></div>
        <button class="btn ghost wide danger" data-x="clear">${icon('trash')}<span>এই পেজ পরিষ্কার করুন</span></button></div>`);
      const close = popover(btn, box);
      box.onclick = async (e) => {
        const mb = e.target.closest('[data-m]');
        if (mb) { this.S.tools.eraser.mode = mb.dataset.m; saveSettings(); close(); return; }
        if (e.target.closest('[data-x]')) {
          close();
          const pid = this.note.pages[this.curPage()].id;
          const olds = this.inkOf(pid).slice();
          if (!olds.length) return;
          this.remove(pid, olds.map((s) => s.id));
          this.pushOp([{ pid, removed: olds, added: [] }]);
          toast('পেজ পরিষ্কার হয়েছে। ফেরত চাইলে Undo চাপুন।');
        }
      };
    }
  }
  colorPop(btn, j) {
    const cfg = this.S.tools[this.tool];
    const box = h(`<div class="popc"><div class="pal">${PALETTE.map((c) => `<button class="swc ${c === cfg.c ? 'on' : ''}" style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>
      <label class="more-c">আরো রং <input type="color" value="${safeColor(cfg.c)}"></label></div>`);
    const close = popover(btn, box);
    const set = (c) => { c = safeColor(c); cfg.sw[j] = c; cfg.c = c; saveSettings(); this.refreshTools(); };
    box.onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) { set(b.dataset.c); close(); } };
    $('input', box).addEventListener('input', (e) => set(e.target.value));
  }
  sizePop(btn, j) {
    const cfg = this.S.tools[this.tool];
    const [mn, mx, st] = this.tool === 'hl' ? [4, 40, 0.5] : this.tool === 'eraser' ? [4, 60, 1] : [0.5, 12, 0.1];
    const box = h(`<div class="popc"><b>সাইজ</b><input type="range" min="${mn}" max="${mx}" step="${st}" value="${cfg.sz[j]}"><output>${bn(cfg.sz[j])}</output></div>`);
    popover(btn, box);
    const r = $('input', box), o = $('output', box);
    r.addEventListener('input', () => { const v = +r.value; cfg.sz[j] = v; cfg.w = v; o.textContent = bn(v); saveSettings(); this.refreshTools(); });
  }

  async rename() {
    const t = await promptText({ title: 'নোটের নাম', value: this.note.title });
    if (!t) return;
    this.note.title = t;
    $('.ttl', this.root).textContent = t;
    this.metaDirty = true;
    this.saveSoon();
  }

  moreMenu() {
    const S = this.S, i = this.curPage();
    sheet('', [
      { label: 'পেজের ধরন', icon: 'paper', hint: PAPERS.find((p) => p[0] === this.paperStyle())[1], on: () => this.paperMenu() },
      { label: 'কাগজের রং', icon: 'palette', hint: (PAPER_COLORS.find((p) => p[0] === this.paperColor()) || ['', ''])[1], on: () => this.paperColorMenu() },
      { label: 'এই পেজের পরে খালি পেজ', icon: 'plus', on: () => this.addPage(i, true) },
      { label: 'এই পেজ মুছুন', icon: 'trash', danger: true, on: () => this.deletePage(this.note.pages[i].id) },
      '-',
      { label: S.input === 'finger' ? 'আঙুলে লেখা: চালু' : 'আঙুলে লেখা: বন্ধ', icon: 'hand', hint: 'রাবার-মাথার পেনের জন্য চালু করুন', on: () => { S.input = S.input === 'finger' ? 'pen' : 'finger'; saveSettings(); this.refreshTools(); } },
      { label: S.shapes ? 'থামিয়ে ধরলে আকৃতি: চালু' : 'থামিয়ে ধরলে আকৃতি: বন্ধ', icon: 'shape', hint: 'দাগ টেনে পেন থামিয়ে রাখলে সোজা লাইন/বৃত্ত', on: () => { S.shapes = !S.shapes; saveSettings(); } },
      { label: S.pressure === 'speed' ? 'মোটা-চিকন: গতি দিয়ে' : 'মোটা-চিকন: অটো', icon: 'pen', hint: 'চাপ না বুঝলে গতি দিয়ে', on: () => { S.pressure = S.pressure === 'speed' ? 'auto' : 'speed'; saveSettings(); toast(S.pressure === 'speed' ? 'এখন লেখার গতি দেখে মোটা-চিকন হবে' : 'পেন চাপ পাঠালে চাপ, না পাঠালে গতি'); } },
      { label: 'জুম আগের মতো (পুরো প্রস্থ)', icon: 'search', on: () => this.zoomTo(1) },
    ]);
  }
  paperMenu() {
    sheet('পেজের ধরন (পুরো নোটে)', PAPERS.map(([k, l]) => ({ label: l, icon: k === this.paperStyle() ? 'check' : 'paper', on: () => {
      this.note.paper = { ...(this.note.paper || {}), style: k };
      this.S.paper.style = k; saveSettings();
      this.metaDirty = true; this.saveSoon(); this.rebuildAll();
    } })));
  }
  paperColorMenu() {
    sheet('কাগজের রং', PAPER_COLORS.map(([c, l]) => ({ label: l, icon: c === this.paperColor() ? 'check' : 'palette', on: () => {
      this.note.paper = { ...(this.note.paper || {}), color: c };
      this.S.paper.color = c; saveSettings();
      this.metaDirty = true; this.saveSoon(); this.paperClass();
    } })));
  }

  addPage(after, jump) {
    const P = this.note.pages;
    const ref = P[Math.max(0, Math.min(after, P.length - 1))];
    const w = ref ? ref.w : 595.28, hh = ref ? ref.h : 841.89;
    const np = { id: ink.uid(), k: 'b', w, h: hh };
    P.splice(after + 1, 0, np);
    this.metaDirty = true;
    this.makePages();
    this.relayoutKeep();
    if (jump) { this.sy = this.tops[after + 1] - 12; this.applyScroll(); }
    this.saveSoon();
    if (this.panel.classList.contains('on')) this.fillPanel();
  }
  async deletePage(pid) {
    if (this.note.pages.length <= 1) { toast('নোটে অন্তত একটা পেজ থাকতে হবে'); return; }
    const ok = await ask({ title: 'পেজটা মুছে ফেলবেন?', message: 'এই পেজের সব লেখা মুছে যাবে।', ok: 'মুছুন', danger: true });
    if (!ok) return;
    this.clearSel();
    const a = this.anchor();
    this.note.pages = this.note.pages.filter((p) => p.id !== pid);
    this.ink.delete(pid);
    this.dirtyP.add(pid);
    this.undoS = this.undoS.filter((op) => !op.some((c) => c.pid === pid));
    this.redoS = this.redoS.filter((op) => !op.some((c) => c.pid === pid));
    this.refreshUndo();
    this.metaDirty = true;
    this.makePages();
    this.layout();
    this.restoreAnchor(a);
    this.applyScroll(true);
    this.saveSoon();
    if (this.panel.classList.contains('on')) this.fillPanel();
  }

  // ---------- pages panel ----------
  togglePanel(on) {
    const want = on === undefined ? !this.panel.classList.contains('on') : on;
    this.panel.classList.toggle('on', want);
    if (want) this.fillPanel();
    else if (this.pio) { this.pio.disconnect(); this.pio = null; $('.ppl', this.panel).innerHTML = ''; }
  }
  fillPanel() {
    const list = $('.ppl', this.panel);
    const cur = this.curPage();
    if (this.pio) this.pio.disconnect();
    list.innerHTML = this.note.pages.map((p, i) => `<div class="ppi ${i === cur ? 'on' : ''}" data-i="${i}">
      <button class="ppt" data-go="${i}" style="aspect-ratio:${p.w}/${p.h};background:${p.k === 'b' ? this.paperColor() : '#fff'}" aria-label="পেজ ${i + 1}"></button>
      <div class="ppn"><span>${bn(i + 1)}</span><button class="ib sm" data-pm="${i}" aria-label="পেজের অপশন">${icon('more')}</button></div></div>`).join('');
    this.pio = new IntersectionObserver((ents) => {
      for (const en of ents) if (en.isIntersecting) { this.pio.unobserve(en.target); this.thumbInto(+en.target.dataset.go, en.target); }
    }, { root: list, rootMargin: '200px' });
    $$('.ppt', list).forEach((t) => this.pio.observe(t));
    list.onclick = (e) => {
      const g = e.target.closest('[data-go]');
      if (g) {
        const i = +g.dataset.go;
        this.sy = this.tops[i] - 12; this.applyScroll();
        $$('.ppi', list).forEach((x) => x.classList.toggle('on', +x.dataset.i === i));
        if (window.innerWidth < 900) this.togglePanel(false);
        return;
      }
      const m = e.target.closest('[data-pm]');
      if (m) {
        const i = +m.dataset.pm;
        sheet('পেজ ' + bn(i + 1), [
          { label: 'এর পরে খালি পেজ', icon: 'plus', on: () => this.addPage(i, false) },
          { label: 'পেজ মুছুন', icon: 'trash', danger: true, on: () => this.deletePage(this.note.pages[i].id) },
        ]);
      }
    };
    const on = list.querySelector('.ppi.on');
    if (on) on.scrollIntoView({ block: 'center' });
  }
  async thumbInto(i, box) {
    const p = this.note.pages[i];
    if (!p) return;
    let bg = '';
    if (p.k === 'p') {
      const cv = document.createElement('canvas');
      cv.className = 'thc';
      box.append(cv);
      pdf.render(this.note.pdf, p.n, cv, Math.min(1, 190 / p.w)).catch(() => {});
    } else if (p.k === 'i') {
      const buf = await store.get('files', p.f);
      if (buf) { const img = new Image(); img.className = 'thc'; img.src = URL.createObjectURL(new Blob([buf], { type: p.mime || 'image/jpeg' })); img.onload = () => URL.revokeObjectURL(img.src); box.append(img); }
    } else if (this.paperStyle() !== 'blank') bg = `<rect class="pat" width="${p.w}" height="${p.h}" fill="url(#pat-${this.paperStyle()})"/>`;
    const strokes = this.inkOf(p.id);
    const hl = strokes.filter((s) => s.t === 'hl').map((s) => this.pathHTML(s)).join('');
    const ik = strokes.filter((s) => s.t !== 'hl').map((s) => this.pathHTML(s)).join('');
    const vb = `viewBox="0 0 ${p.w} ${p.h}" preserveAspectRatio="none"`;
    box.insertAdjacentHTML('beforeend', `<svg class="ink hlv" ${vb}>${bg}<g class="hl">${hl}</g></svg><svg class="ink ikv" ${vb}><g class="ik">${ik}</g></svg>`);
  }

  // ---------- close ----------
  async close() {
    if (this.closing) return;
    this.closing = true;
    closePopover();
    await this.flush();
    try {
      this.note.thumb = await io.makeThumb(this.note, this.ink);
      this.note.lastPage = this.curPage();
      await store.put('notes', this.note);
    } catch (e) {}
    this.destroy();
    this.onClose && this.onClose();
  }
  destroy() {
    this.closed = true;
    this.off.forEach((f) => f());
    this.off = [];
    this.stopInertia();
    if (this.pio) this.pio.disconnect();
    for (const el of this.els) this.unbuildEl(el);
    this.live.width = this.live.height = 0;
    pdf.closeAll();
    this.root.innerHTML = '';
  }
}
