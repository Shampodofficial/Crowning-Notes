// The note editor: smooth writing, tools, pages, zoom and scroll, text boxes and pictures.
import * as store from './store.js';
import * as ink from './ink.js';
import * as pdf from './pdfdoc.js';
import * as io from './io.js';
import * as ob from './objs.js';
import * as paper from './paper.js';
import { $, $$, h, esc, bn, t, lang, lang as lang0, icon, toast, ask, sheet, popover, closePopover, promptText, custom, settings, saveSettings, fingerWrites, toggleFinger } from './ui.js';
import * as look from './look.js';
import * as account from './account.js';
import * as study from './study.js';

// A pen or mouse that moves with nothing pressed has been lifted (a hovering Apple Pencil still
// sends moves). Pens report pressure 0 only in the air, so a light touch is never cut short.
const lifted = (e) => e.buttons === 0 && (e.pointerType === 'mouse' || (e.pointerType === 'pen' && !(e.pressure > 0)));

const PEN_TOOLS = ['pen', 'fpen', 'pencil', 'hl'];
const COLOR_TOOLS = ['pen', 'fpen', 'pencil', 'hl', 'shape', 'text', 'tape', 'laser'];
const MARK_COLORS = ['#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa'];
const ALL_TOOLS = ['pen', 'fpen', 'pencil', 'hl', 'shape', 'text', 'tape', 'laser', 'eraser', 'lasso'];
const TOOL_NAMES = () => ({
  pen: t('বলপেন'), fpen: t('ফাউন্টেন পেন'), pencil: t('পেন্সিল'), hl: t('হাইলাইটার'),
  shape: t('সোজা লাইন ও আকৃতি'), text: t('টেক্সট (টাইপ করা লেখা)'), tape: t('স্টাডি টেপ'), laser: t('লেজার পয়েন্টার'), eraser: t('ইরেজার'), lasso: t('লাসো (সিলেক্ট)'),
});
const TOOL_ICON = { pen: 'pen', fpen: 'fpen', pencil: 'pencil', hl: 'hl', shape: 'line', text: 'text', tape: 'tape', laser: 'laser', eraser: 'eraser', lasso: 'lasso' };
const SHAPES = () => [['line', t('সোজা লাইন'), 'line'], ['arrow', t('তীর'), 'arrow'], ['rect', t('চারকোনা বাক্স'), 'rect'], ['ellipse', t('বৃত্ত / উপবৃত্ত'), 'ellipse'], ['tri', t('ত্রিভুজ'), 'tri']];
export const PALETTE = ['#1b1f24', '#4b5563', '#9ca3af', '#ffffff', '#13315c', '#1f5fbf', '#2b8ae6', '#00a3a3',
  '#1b5e20', '#2e7d32', '#7cb342', '#c0ca33', '#b71c1c', '#d32f2f', '#e64a19', '#f57c00',
  '#5d2a91', '#7b3fb5', '#c2185b', '#8d6e63', '#ffd60a', '#7ee081', '#ff8fab', '#7cc4ff'];
export const PAPERS = [['blank', 'খালি'], ['lined', 'লাইন'], ['grid', 'গ্রিড'], ['dot', 'ডট'], ['cornell', 'কর্নেল নোট'], ['todo', 'টু-ডু লিস্ট'], ['twocol', 'দুই কলাম'], ['staff', 'গানের স্টাফ'], ['week', 'সাপ্তাহিক প্ল্যানার']];
export const PAPER_COLORS = [['#ffffff', 'সাদা'], ['#fdf8e4', 'হালকা হলুদ'], ['#f1f2f4', 'হালকা ধূসর'], ['#eef6ee', 'হালকা সবুজ'], ['#1f2024', 'কালো']];
const ZMIN = 0.5, ZMAX = 5;
const RULER_H = 72;
let clipboard = null;

export const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#1b1f24');
export const safeId = (s) => String(s).replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || ink.uid();
export function cleanStroke(s) {
  if (!s || !Array.isArray(s.p) || s.p.length < 3 || !ink.TOOLS[s.t]) return null;
  const o = { id: safeId(s.id), t: s.t, c: safeColor(s.c), w: Math.min(120, Math.max(0.2, +s.w || 2)), p: s.p.map((v) => +v || 0) };
  o.p.length -= o.p.length % 3;
  if (s.s) o.s = 1;
  if (s.u) o.u = 1;
  if (s.lo) o.lo = 1;
  if (s.f) o.f = 1;
  if (Array.isArray(s.a) && s.a.length === 2) o.a = [safeId(s.a[0]), Math.max(0, Math.round(+s.a[1] || 0))];
  return o;
}
const fmtDur = (ms) => { const s = Math.max(0, Math.round((ms || 0) / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return bn((h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0')); };
const shortDateTime = (ts) => { try { return new Date(ts).toLocaleString(lang() === 'en' ? 'en-GB' : 'bn-BD', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Editor {
  static all = new Set();
  static active = null;
  constructor(root, note, { onClose, view, page, onSplit, tabs, onReady }) {
    this.root = root;
    this.onSplit = onSplit;
    this.tabs = tabs || null;
    this.ro = !account.can('write'); // plan ended: the note can only be read
    this.onReady = onReady || null;
    Editor.all.add(this);
    Editor.active = this;
    this.startPage = page;
    this.keepView = view || null;
    this.note = note;
    this.onClose = onClose;
    this.S = settings();
    this.tool = ALL_TOOLS.includes(this.S.lastTool) ? this.S.lastTool : 'pen';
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
    this.urls = new Map();
    this.txc = new Map();
    this.ruler = null; this.rg = null;
    this.lastMove = 0;
    this.revealed = new Set(); // study tapes opened in this session
    this.lasers = [];
    this.fut = new Set(); // strokes not yet reached while a recording plays
  }

  // ---------- setup ----------
  async open() {
    this.root.innerHTML = '';
    this.root.append(this.dom());
    this.setNarrow();
    this.renderDock();
    for (const p of this.note.pages) p.objs = (p.objs || []).map(ob.cleanObj).filter(Boolean);
    const raw = await store.inkForNote(this.note.id);
    for (const [pid, arr] of raw) this.ink.set(pid, (arr || []).map(cleanStroke).filter(Boolean));
    this.measure();
    this.makePages();
    this.layout();
    if (this.keepView) {
      this.zoom = this.keepView.zoom || 1;
      this.layout();
      this.sx = this.keepView.sx || 0; this.sy = this.keepView.sy || 0;
      if (this.keepView.tool && ALL_TOOLS.includes(this.keepView.tool)) this.tool = this.keepView.tool;
    } else {
      const lp = Math.min(this.startPage != null ? this.startPage : this.note.lastPage || 0, this.note.pages.length - 1);
      this.sy = lp > 0 ? this.tops[lp] - 12 : 0;
    }
    this.applyScroll(!!this.keepView);
    this.bind();
    this.refreshTools();
    this.refreshUndo();
    this.renderTabs();
    this.fitDock();
    this.onReady && setTimeout(() => !this.closed && this.onReady(this), 400);
    this.untrack = study.track(this);
    // measure again once the note's opening animation has finished
    const edEl = this.root.firstElementChild;
    if (edEl) edEl.addEventListener('animationend', (ev) => { if (ev.target === edEl && !this.closed) this.reMeasure(); }, { once: true });
    setTimeout(() => { if (!this.closed) { const r = this.view.getBoundingClientRect(); if (Math.abs(r.top - this.vr.top) > 0.5 || Math.abs(r.left - this.vr.left) > 0.5 || Math.abs(this.view.clientWidth - this.vw) > 0.5) this.reMeasure(); } }, 600);
    this.paperClass();
    if (this.note.pdf && this.note.pendingSizes) this.fixPdfSizes();
  }

  dom() {
    const tb = (a, ic, label, cls = '') => `<button class="ib ${cls}" data-a="${a}" title="${esc(label)}" aria-label="${esc(label)}">${icon(ic)}</button>`;
    const names = TOOL_NAMES();
    const el = h(`<div class="ed">
      <header class="etb">
        ${tb('back', 'back', t('লাইব্রেরি'))}
        <div class="ttlw"><button class="ttl" data-a="title" translate="no"></button><div class="esub"><span class="sydot" aria-hidden="true"></span><span class="pgtx"></span><span class="sytx"></span></div></div>
        <div class="etabs wid"></div>
        <div class="eacts">
          ${tb('undo', 'undo', 'Undo', 'nar')}${tb('redo', 'redo', 'Redo', 'nar')}${tb('insert', 'insert', t('ছবি / টেক্সট যোগ করুন'), 'nar')}
          ${this.note.pdf ? tb('tsel', 'textsel', t('PDF এর লেখা বেছে নিন'), 'tselb wid') : ''}${tb('study', 'spark', t('স্টাডি টুল'), 'wid')}${tb('mark', 'bookmark', t('এই পেজ বুকমার্ক'), 'bmb wid')}${tb('find', 'search', t('এই নোটে খুঁজুন'), 'wid')}${tb('rec', 'mic', t('লেকচার রেকর্ড'), 'recb wid')}${tb('pages', 'pages', t('পেজগুলো'), 'wid')}${tb('share', 'share', t('শেয়ার / Export'), 'wid')}${tb('focus', 'focus', t('ফোকাস মোড'), 'wid')}${tb('more', 'more', t('আরো'))}
        </div>
      </header>
      <div class="vrow">
      <div class="view">
        <div class="pages"></div>
        <canvas class="live"></canvas>
        <div class="ruler" hidden><div class="rticks"></div><span class="rang"></span></div>
        <div class="sbar"><div class="sth"></div></div>
        <div class="pgind"></div>
      </div>
      <div class="rail">
        <button class="rgrip" data-a="railgrip" aria-label="${t('বোতামগুলো সরান')}" title="${t('টেনে সরান, ট্যাপ করলে অপশন')}">${icon('grip')}</button>
        ${tb('undo', 'undo', 'Undo')}${tb('redo', 'redo', 'Redo')}<span class="rgap"></span>
        ${tb('ruler', 'ruler', t('স্কেল (রুলার)'), 'rl')}${tb('zoombox', 'zoombox', t('লেখার জুম বক্স'), 'zbb')}${tb('finger', 'hand', t('আঙুল দিয়ে লেখা'), 'fm')}${tb('insert', 'insert', t('ছবি / টেক্সট যোগ করুন'))}
      </div>
      </div>
      <div class="dock" data-pos="bottom">
        <button class="grip" data-a="grip" aria-label="${t('টুলবার সরান')}" title="${t('টেনে সরান, ট্যাপ করলে অপশন')}">${icon('grip')}</button>
        <div class="dbody"><div class="dtools"></div><div class="dstyle"><div class="sws"></div><div class="szs"></div><div class="favs"></div></div></div>
        <button class="dmin" data-a="dockmin" aria-label="${t('টুলবার ছোট করুন')}" title="${t('টুলবার ছোট করুন')}">${icon('shrink')}</button>
      </div>
      <button class="dball" data-a="dockmax" hidden aria-label="${t('টুলবার খুলুন')}"></button>
      <button class="focusx" data-a="focus" hidden>${icon('shrink')}<span>${t('ফোকাস শেষ')}</span></button>
      <div class="zpane" hidden>
        <div class="zarea"><canvas class="zbg"></canvas><svg class="zsvg" preserveAspectRatio="none"><g class="zhl"></g><g class="zik"></g></svg><canvas class="zlive"></canvas><div class="zadv"></div></div>
        <div class="zctl">
          <button class="ib sm" data-z="left" aria-label="${t('বাঁয়ে')}">${icon('back')}</button>
          <button class="ib sm" data-z="right" aria-label="${t('ডানে')}">${icon('fwdarrow')}</button>
          <button class="ib sm" data-z="nl" aria-label="${t('নতুন লাইন')}">${icon('enter')}</button>
          <button class="ib sm" data-z="out" aria-label="${t('ছোট')}">${icon('minus')}</button>
          <button class="ib sm" data-z="in" aria-label="${t('বড়')}">${icon('plus')}</button>
          <button class="ib sm" data-z="close" aria-label="${t('বন্ধ')}">${icon('close')}</button>
        </div>
      </div>
      <div class="recbar" hidden><i></i><span class="rtm">0:00</span><button class="btn sm" data-r="stop">${icon('stop')}<span>${t('থামান')}</span></button></div>
      <div class="player" hidden>
        <button class="ib" data-p="play" aria-label="${t('চালান')}">${icon('play')}</button>
        <button class="ib sm" data-p="back" aria-label="-10">${icon('back10')}</button>
        <input type="range" min="0" max="1000" value="0" aria-label="${t('সময়')}">
        <button class="ib sm" data-p="fwd" aria-label="+10">${icon('fwd10')}</button>
        <span class="ptm">0:00</span>
        <button class="btn ghost sm" data-p="speed">1×</button>
        <button class="ib sm" data-p="more" aria-label="${t('আরো')}">${icon('more')}</button>
        <button class="ib sm" data-p="close" aria-label="${t('বন্ধ')}">${icon('close')}</button>
      </div>
      <button class="pastechip" hidden>${icon('paste')}<span>${t('পেস্ট')}</span></button>
      <button class="stchip" hidden>${icon('straight')}<span>${t('সোজা করুন')}</span></button>
      <div class="selmenu" hidden></div>
      <div class="txedit" hidden>
        <div class="txbar">
          <select class="txfont" aria-label="${t('ফন্ট')}">${Object.entries(ob.FONTS).map(([k, v]) => `<option value="${k}">${esc(t(v[0]))}</option>`).join('')}</select>
          <button class="ib sm" data-x="smaller" aria-label="${t('ছোট')}">${icon('minus')}</button><span class="txsz"></span>
          <button class="ib sm" data-x="bigger" aria-label="${t('বড়')}">${icon('plus')}</button>
          <button class="ib sm txb" data-x="bold" aria-label="${t('মোটা অক্ষর')}">${icon('bold')}</button>
          <span class="txsw"></span>
          <button class="ib sm danger" data-x="del" aria-label="${t('মুছুন')}">${icon('trash')}</button>
          <button class="btn primary sm" data-x="done">${t('শেষ')}</button>
        </div>
        <textarea class="txarea" spellcheck="true" autocapitalize="sentences"></textarea>
      </div>
      <aside class="pgpanel" aria-label="${t('পেজগুলো')}">
        <div class="pph"><div class="seg ptab"><button data-pt="pages" class="on">${t('পেজ')}</button><button data-pt="marks">${t('বুকমার্ক')}</button><button data-pt="toc" hidden>${t('সূচিপত্র')}</button></div><button class="ib" data-a="pclose" aria-label="${t('বন্ধ')}">${icon('close')}</button></div>
        <div class="ppl"></div>
        <div class="ppf"><button class="btn ghost wide" data-a="addend">${icon('plus')}<span>${t('শেষে নতুন পেজ')}</span></button></div>
      </aside>
      <input type="file" class="pick-img" accept="image/*" multiple hidden>
      <input type="file" class="pick-cam" accept="image/*" capture="environment" hidden>
      <input type="file" class="pick-pages" accept="application/pdf,.pdf,image/*" multiple hidden>
      <input type="file" class="pick-pagecam" accept="image/*" capture="environment" hidden>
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
    this.stChip = $('.stchip', el);
    this.rulerEl = $('.ruler', el);
    this.txEl = $('.txedit', el);
    this.txArea = $('.txarea', el);
    this.dock = $('.dock', el);
    this.dball = $('.dball', el);
    this.rail = $('.rail', el);
    this.applySides(el);
    if (this.ro) { el.classList.add('ro'); $('.eacts', el).insertAdjacentHTML('afterbegin', `<button class="ropill" data-a="renew">${icon('lock')}<span>${t('শুধু দেখা যাবে')}</span></button>`); }
    $('.ttl', el).textContent = this.note.title;
    return el;
  }

  measure() {
    // Size from layout (an animation that scales the editor does not change it); position from the screen.
    // Measuring while the note's opening animation runs used to save every stroke about 1 cm too high.
    const r = this.view.getBoundingClientRect();
    this.vr = r;
    this.vw = Math.max(1, this.view.clientWidth || r.width);
    this.vh = Math.max(1, this.view.clientHeight || r.height);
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
    this.paintMarks(true);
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
      if (el._ob) el._ob.style.transform = el._ot.style.transform = el._tp.style.transform = `scale(${this.scale})`;
    });
    this.pagesEl.style.width = this.cw + 'px';
    this.pagesEl.style.height = this.ch + 'px';
    if (this.sbar) this.updateBar();
    if (this.sel) this.renderSel();
    if (this.tedit) this.placeTextEditor();
    if (this.crop) this.placeCrop();
    if (this.zb) this.zPlace();
  }

  // ---------- scrolling & visibility ----------
  clampScroll() {
    this.sx = Math.max(0, Math.min(this.sx, this.cw - this.vw));
    this.sy = Math.max(0, Math.min(this.sy, this.ch - this.vh));
  }
  applyScroll(noInd) {
    this.clampScroll();
    this.pagesEl.style.transform = `translate3d(${-this.sx}px,${-this.sy}px,0)`;
    this.lastMove = performance.now();
    this.scheduleVis();
    this.updateBar();
    if (!noInd) this.showInd();
    if (this.sel) this.placeSelMenu();
    if (this.tedit) this.placeTextEditor();
    if (!this.stChip.hidden) this.hideStraightChip();
  }
  indexAt(y) {
    const tp = this.tops;
    let lo = 0, hi = tp.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tp[m] <= y) lo = m; else hi = m - 1; }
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
    const hlAuto = this.tool === 'hl' && this.S.tools.hl.auto;
    for (let i = 0; i < n; i++) {
      const el = this.els[i];
      if (!el._b) continue;
      if (i < ka || i > kb) { this.unbuildEl(el); continue; }
      const p = this.note.pages[i];
      if (p.k === 'p') {
        if (i >= pa && i <= pb) { this.ensurePdf(i); if (hlAuto) this.textItems(i); }
        else if ((i < ra || i > rb) && el._pdfS) this.releasePdf(el);
      }
    }
  }
  updateBar() {
    const n = this.note.pages.length, cp = this.curPage();
    if (cp !== this._pgShown || n !== this._pgN) {
      this._pgShown = cp; this._pgN = n;
      const el = $('.pgtx', this.root);
      if (el) el.textContent = t('পেজ {0}/{1}', bn(cp + 1), bn(n));
      if (this.note.marks && this.note.marks.length) this.paintMarks(); else $$('.bmb.on', this.root).forEach((b) => b.classList.remove('on'));
    }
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
    const txt = bn(this.curPage() + 1) + ' / ' + bn(n);
    if (this.pgind.textContent !== txt) this.pgind.textContent = txt;
    if (!this.pgind.classList.contains('on')) this.pgind.classList.add('on');
    clearTimeout(this.indT);
    this.indT = setTimeout(() => this.pgind.classList.remove('on'), 900);
  }

  // ---------- page building ----------
  paperStyle() { return (this.note.paper && this.note.paper.style) || 'blank'; }
  pageStyle(p) { return (p && p.st) || this.paperStyle(); }
  paperColor() { return safeColor((this.note.paper && this.note.paper.color) || '#ffffff'); }
  darkPaper() { return this.paperColor() === '#1f2024'; }
  paperClass() {
    this.root.firstElementChild.classList.toggle('darkpaper', this.darkPaper());
    this.pagesEl.style.setProperty('--paper', this.paperColor());
  }
  pathHTML(s) {
    const a = s.t === 'hl' ? ' fill-opacity=".38"' : s.t === 'pencil' ? ' fill-opacity=".82"' : '';
    const fut = this.fut.has(s.id) ? ' class="fut"' : '';
    // a filled shape (box, circle, triangle): light colour inside, then the outline
    const fill = s.f ? `<path data-id="${s.id}" d="${ink.fillD(s)}" fill="${s.c}" fill-opacity=".22"${fut}/>` : '';
    return `${fill}<path data-id="${s.id}" d="${ink.strokeD(s)}" fill="${s.c}"${a}${fut}/>`;
  }
  inkOf(pid) { let a = this.ink.get(pid); if (!a) { a = []; this.ink.set(pid, a); } return a; }
  elOf(pid) { const i = this.byId.get(pid); return i === undefined ? null : this.els[i]; }
  pageOf(pid) { const i = this.byId.get(pid); return i === undefined ? null : this.note.pages[i]; }
  objsOf(pid) { const p = this.pageOf(pid); return (p && p.objs) || []; }

  build(i) {
    const el = this.els[i];
    if (!el || el._b) return;
    const p = this.note.pages[i];
    el._b = true;
    // writing covered by an 'over' picture sits under it (hl0/ik0); everything else on top (hl/ik)
    let hl = '', ik = '', hl0 = '', ik0 = '';
    for (const s of this.inkOf(p.id)) {
      if (s.t === 'hl') { if (s.lo) hl0 += this.pathHTML(s); else hl += this.pathHTML(s); }
      else if (s.lo) ik0 += this.pathHTML(s); else ik += this.pathHTML(s);
    }
    const st = this.pageStyle(p);
    const vb = `viewBox="0 0 ${p.w} ${p.h}" preserveAspectRatio="none"`;
    const pat = p.k !== 'b' || st === 'blank' ? '' : paper.isTemplate(st) ? `<svg class="ink ppr tpl" ${vb}>${paper.templateSVG(st, p.w, p.h)}</svg>`
      : `<svg class="ink ppr" ${vb}><rect class="pat" width="${p.w}" height="${p.h}" fill="url(#pat-${st})"/></svg>`;
    const bg = p.k === 'p' ? '<canvas class="pcv"></canvas><div class="pload"></div>' : p.k === 'i' ? '<img class="pimg" alt="" draggable="false">' : '';
    el.classList.toggle('pdfpg', p.k !== 'b');
const rb = el.querySelector(':scope > .bmk');
        el.innerHTML = `${bg}${pat}<div class="objs" translate="no"></div><svg class="ink hlv" ${vb}><g class="hl0">${hl0}</g></svg><svg class="ink ikv" ${vb}><g class="ik0">${ik0}</g></svg><div class="objs otop" translate="no"></div><svg class="ink hlv" ${vb}><g class="hl">${hl}</g></svg><svg class="ink ikv" ${vb}><g class="ik">${ik}</g></svg><div class="objs otape"></div>`;
    if (rb) el.append(rb);
    el._hl = $('.hl', el); el._ik = $('.ik', el); el._ob = $('.objs', el); el._ot = $('.otop', el); el._tp = $('.otape', el);
    for (const L of [el._ob, el._ot, el._tp]) Object.assign(L.style, { width: p.w + 'px', height: p.h + 'px', transform: `scale(${this.scale})` });
    this.renderObjs(p, el);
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
    el._url = null; el._pdfS = 0; el._want = 0; el._b = false; el._hl = el._ik = el._ob = el._ot = el._tp = null;
    const r = el.querySelector(':scope > .bmk');
    el.innerHTML = '';
    if (r) el.append(r); // keep the bookmark ribbon
  }
  rebuildAll() {
    for (const el of this.els) this.unbuildEl(el);
    this.vis();
  }

  // ----- text boxes & pictures on a page -----
  async fileUrl(f, mime) {
    if (this.urls.has(f)) return this.urls.get(f);
    const buf = await store.get('files', f);
    if (!buf) return '';
    const u = URL.createObjectURL(new Blob([buf], { type: mime }));
    this.urls.set(f, u);
    return u;
  }
  objEl(o) {
    let e;
    if (o.t === 'im') {
      e = document.createElement('div');
      e.className = 'ob im';
      const img = document.createElement('img');
      img.alt = ''; img.draggable = false;
      e.append(img);
      ob.layoutIm(e, o);
      if (this.crop && this.crop.oid === o.id) e.style.visibility = 'hidden';
      this.fileUrl(o.f, o.mime).then((u) => { if (u) img.src = u; });
    } else if (o.t === 'ln') {
      e = document.createElement('div');
      e.className = 'ob ln';
      Object.assign(e.style, { left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', height: o.h + 'px', '--c': o.c, fontSize: Math.round(o.h * 0.46) + 'px' });
      e.style.setProperty('--c', o.c);
      e.innerHTML = `${icon('link')}<span></span>`;
      e.lastChild.textContent = o.label;
    } else if (o.t === 'tp') {
      e = document.createElement('div');
      e.className = 'ob tp' + (this.revealed.has(o.id) ? ' rev' : '');
      Object.assign(e.style, { left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', height: o.h + 'px', background: o.c });
    } else {
      e = document.createElement('div');
      e.className = 'ob tx';
      Object.assign(e.style, { left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', font: ob.fontCss(o), lineHeight: String(ob.LINE), color: o.c });
      e.textContent = o.text;
    }
    e.dataset.oid = o.id;
    return e;
  }
  renderObjs(p, el = this.elOf(p.id)) {
    if (!el || !el._b || !el._ob) return;
    const L = p.objs || [];
    el._ob.replaceChildren(...L.filter((o) => ob.layerOf(o) === false).map((o) => this.objEl(o)));
    el._ot.replaceChildren(...L.filter((o) => ob.layerOf(o) === true).map((o) => this.objEl(o)));
    el._tp.replaceChildren(...L.filter((o) => o.t === 'tp').map((o) => this.objEl(o)));
    for (const o of L) if (o.t === 'tx') { const e = this.oEl(el, o.id); if (e) o._h = e.offsetHeight || ob.textHeight(o); }
  }
  oEl(el, id) { return el && el._b ? el.querySelector(`.objs [data-oid="${id}"]`) : null; }
  objBox(o) { return [o.x, o.y, o.x + o.w, o.y + (o.t === 'tx' ? (o._h || ob.textHeight(o)) : o.h)]; }
  objAt(pid, x, y, kind) {
    const all = this.objsOf(pid);
    const list = all.filter((o) => ob.layerOf(o) === false).concat(all.filter((o) => ob.layerOf(o) === true), all.filter((o) => o.t === 'tp')); // top-most are hit first
    for (let k = list.length - 1; k >= 0; k--) {
      const o = list[k];
      if (kind && o.t !== kind) continue;
      const [x0, y0, x1, y1] = this.objBox(o);
      const pad = 6 / this.scale;
      if (x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad) return o;
    }
    return null;
  }
  setObjs(pid, arr) {
    const p = this.pageOf(pid);
    if (!p) return;
    p.objs = arr;
    this.renderObjs(p);
    this.metaDirty = true;
    this.saveSoon();
  }
  changeObjs(pid, arr, extra = []) {
    const before = this.objsOf(pid).slice();
    this.setObjs(pid, arr);
    this.pushOp([...extra, { pid, ob: before, oa: arr.slice() }]);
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
  moving() { return !!(this.pinch || this.inert || (this.pan && this.pan.active) || performance.now() - this.lastMove < 140); }
  async pumpPdf() {
    if (this.rqBusy || this.closed) return;
    this.rqBusy = true;
    while (this.rq.size && !this.closed) {
      // drawing a PDF page blocks the screen for a moment, so wait until scrolling/zooming pauses
      // (a page that shows nothing yet still gets a quick low-resolution picture)
      const mid = this.curPage();
      let best = -1, bd = 1e9;
      for (const i of this.rq) { const dd = Math.abs(i - mid); if (dd < bd) { bd = dd; best = i; } }
      const el = this.els[best];
      if (!el || !el._b) { this.rq.delete(best); continue; }
      let want = el._want;
      if (this.moving()) {
        if (el._pdfS) { await sleep(70); continue; }
        want = Math.min(want, 0.9);
      } else this.rq.delete(best);
      const p = this.note.pages[best];
      const cv = $('.pcv', el);
      const ac = new AbortController();
      el._ac = ac;
      let ok = false;
      try { ok = await pdf.render(this.note.pdf, p.n, cv, want, ac.signal); }
      catch (e) { if (!this.pdfErr) { this.pdfErr = true; toast(t('PDF পেজ দেখাতে সমস্যা হচ্ছে')); } }
      if (ok && el._b) { el._pdfS = want; const ld = $('.pload', el); if (ld) ld.hidden = true; }
      if (want !== el._want) this.rq.add(best);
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
  // Lines of text in a PDF page (for the highlighter's automatic size)
  textItems(i) {
    const p = this.note.pages[i];
    if (!p || p.k !== 'p') return Promise.resolve([]);
    if (!this.txc.has(p.n)) {
      this.txc.set(p.n, (async () => {
        const d = await pdf.doc(this.note.pdf);
        const L = await pdf.pdfjs();
        const pg = await d.getPage(p.n + 1);
        const vp = pg.getViewport({ scale: 1 });
        const tc = await pg.getTextContent();
        const kx = p.w / vp.width, ky = p.h / vp.height;
        const out = [];
        for (const it of tc.items) {
          if (!it.str || !it.str.trim()) continue;
          const m = L.Util.transform(vp.transform, it.transform);
          const fh = Math.hypot(m[2], m[3]);
          if (!fh) continue;
          const x = m[4], y = m[5];
          out.push({ x0: x * kx, x1: (x + (it.width || 0)) * kx, y0: (y - fh * 0.82) * ky, y1: (y + fh * 0.24) * ky, h: fh * ky });
        }
        return out;
      })().catch(() => []));
    }
    return this.txc.get(p.n);
  }
  hlLine(items, x, y) {
    let best = null, bd = 1e9;
    for (const it of items) {
      if (x < it.x0 - 8 || x > it.x1 + 8) continue;
      const cy = (it.y0 + it.y1) / 2;
      const dd = Math.abs(y - cy);
      if (dd < it.h * 1.1 && dd < bd) { bd = dd; best = it; }
    }
    return best;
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
    this.stopInertia();
    const d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const c = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    this.pinch = { a: a.id, b: b.id, d0, c0: c, sx0: this.sx, sy0: this.sy, f: 1, c, sm: [[performance.now(), c[0], c[1]]], zoomed: false };
  }
  movePinch() {
    const P = this.pinch;
    const a = this.touches.get(P.a), b = this.touches.get(P.b);
    if (!a || !b) return;
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    let f = Math.max(ZMIN / this.zoom, Math.min(ZMAX / this.zoom, d / P.d0));
    // small finger-spread changes while scrolling with two fingers are not a zoom
    if (!P.zoomed && Math.abs(f - 1) < 0.06) f = 1; else P.zoomed = true;
    const c = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    P.f = f; P.c = c;
    const now = performance.now();
    P.sm.push([now, c[0], c[1]]);
    while (P.sm.length > 2 && now - P.sm[0][0] > 90) P.sm.shift();
    const X0 = P.sx0 + P.c0[0], Y0 = P.sy0 + P.c0[1];
    P.tx = X0 * f - c[0]; P.ty = Y0 * f - c[1];
    this.lastMove = now;
    if (!P.raf) P.raf = requestAnimationFrame(() => {
      P.raf = 0;
      if (this.pinch !== P) return;
      if (P.f === 1) { this.sx = P.tx; this.sy = P.ty; this.applyScroll(true); }
      else {
        this.pagesEl.style.transform = `translate3d(${-P.tx}px,${-P.ty}px,0) scale(${P.f})`;
        this.pgind.textContent = bn(Math.round(this.zoom * P.f * 100)) + '%'; this.pgind.classList.add('on');
      }
    });
  }
  endPinch() {
    const P = this.pinch;
    this.pinch = null;
    if (!P) return;
    if (P.raf) cancelAnimationFrame(P.raf);
    if (P.tx === undefined) { this.applyScroll(true); return; }
    if (P.f === 1) {
      // it was a two-finger scroll: no re-layout, keep the glide going
      this.sx = P.tx; this.sy = P.ty; this.applyScroll(true);
      const s0 = P.sm[0], s1 = P.sm[P.sm.length - 1];
      const dt = s1[0] - s0[0];
      if (dt > 0 && performance.now() - s1[0] < 60) {
        const vx = (s1[1] - s0[1]) / dt, vy = (s1[2] - s0[2]) / dt;
        if (Math.hypot(vx, vy) > 0.25) this.startInertia(vx, vy);
      }
      return;
    }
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
    const step = (tm) => {
      const dt = Math.min(40, tm - last); last = tm;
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
    const on = (tg, ev, fn, o) => { tg.addEventListener(ev, fn, o); this.off.push(() => tg.removeEventListener(ev, fn, o)); };
    on(v, 'pointerdown', (e) => this.onDown(e));
    on(v, 'pointermove', (e) => this.onMove(e));
    on(v, 'pointerup', (e) => { if (e.pointerId === this.penLive) this.penLive = null; this.onUp(e, false); if (e.pointerType === 'pen') this.penFingerAsk(); });
    // Safari sometimes cancels the pencil mid-line: what the pen already wrote is real, keep it (a cancelled finger stroke is dropped)
    on(v, 'pointercancel', (e) => { if (e.pointerId === this.penLive) this.penLive = null; this.onUp(e, e.pointerType !== 'pen'); });
    on(v, 'lostpointercapture', (e) => { if (this.d && this.d.id === e.pointerId) this.onUp(e, false); });
    // stop iOS loupe / callouts / text selection while writing
    const stop = (e) => { if (e.cancelable) e.preventDefault(); };
    on(v, 'touchstart', stop, { passive: false });
    on(v, 'touchmove', stop, { passive: false });
    on(v, 'contextmenu', stop);
    on(v, 'wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) this.zoomTo(this.zoom * Math.exp(-e.deltaY * 0.01), e.clientX - this.vr.left, e.clientY - this.vr.top);
      else { this.stopInertia(); this.sx += e.deltaX; this.sy += e.deltaY; this.applyScroll(); }
    }, { passive: false });
    on(window, 'resize', () => { this.setNarrow(); this.relayout(); this.fitDock(); });
    if (window.ResizeObserver) {
      let lw = 0, lh = 0;
      const ro = new ResizeObserver(() => {
        this.setNarrow(); this.fitDock();
        const r = this.view.getBoundingClientRect();
        if (Math.abs(r.width - lw) > 0.5 || Math.abs(r.height - lh) > 0.5) { lw = r.width; lh = r.height; if (this.vw && (Math.abs(r.width - this.vw) > 0.5 || Math.abs(r.height - this.vh) > 0.5)) this.relayout(); }
      });
      ro.observe(this.root); ro.observe(this.view);
      this.off.push(() => ro.disconnect());
    }
    this.bindDock(on);
    this.bindRail(on);
    on(window, 'keydown', (e) => {
      if (e.target.closest && e.target.closest('input,textarea,select')) return;
      if (Editor.active !== this) return;
      const mod = e.metaKey || e.ctrlKey;
      if (this.ro) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel) { e.preventDefault(); this.selAction('del'); }
    });
    on(document, 'paste', (e) => this.onPaste(e));
    const flush = () => { if (this.tedit) this.commitText(); if (this.rec) this.saveRec(this.rec); this.flush(); };
    on(document, 'visibilitychange', () => {
      if (document.hidden) flush();
      else if (this.rec && this.rec.stream.getAudioTracks().every((tr) => tr.readyState === 'ended')) this.stopRec(); // iPad stopped the mic in the background
    });
    on(window, 'pagehide', flush);
    on(this.root, 'click', (e) => this.onClick(e));
    on($('.pick-img', this.root), 'change', (e) => { const f = [...e.target.files]; e.target.value = ''; this.insertImages(f); });
    on($('.pick-cam', this.root), 'change', (e) => { const f = [...e.target.files]; e.target.value = ''; this.insertImages(f); });
    for (const c of ['.pick-pages', '.pick-pagecam']) on($(c, this.root), 'change', (e) => { const f = [...e.target.files]; e.target.value = ''; this.insertFilePages(f, this.pagesAfter != null ? this.pagesAfter : this.curPage()); });
    // text editor
    on(this.txArea, 'input', () => this.fitTextArea());
    on($('.txfont', this.root), 'change', (e) => this.textStyle({ font: e.target.value }));
    // page scrubber: drag the bar on the right (or tap the track) to jump through pages
    on(this.sbar, 'pointerdown', (e) => this.scrubStart(e));
  }

  vpt(e) { return { x: e.clientX - this.vr.left, y: e.clientY - this.vr.top }; }
  toPage(i, vx, vy) { return { x: (vx + this.sx - this.lefts[i]) / this.scale, y: (vy + this.sy - this.tops[i]) / this.scale }; }
  toView(i, x, y) { return { x: this.lefts[i] - this.sx + x * this.scale, y: this.tops[i] - this.sy + y * this.scale }; }
  pageAt(vx, vy) {
    const X = vx + this.sx, Y = vy + this.sy;
    const i = this.indexAt(Y);
    if (Y < this.tops[i] || Y > this.tops[i] + this.hs[i] || X < this.lefts[i] || X > this.lefts[i] + this.ws[i]) return -1;
    return i;
  }
  liveTouches() { return [...this.touches.values()].filter((x) => !x.dead && !x.ruler); }

  onDown(e) {
    this.lastInput = performance.now();
    Editor.active = this;
    // where the writing area really is right now (it can move without changing size)
    const vr = this.view.getBoundingClientRect();
    if (Math.abs(vr.top - this.vr.top) > 0.5 || Math.abs(vr.left - this.vr.left) > 0.5) this.vr = vr;
    if (e.target.closest('.sbar')) return;
    closePopover();
    if (this.ts && this.ts.done) this.clearTs();
    if (this.tsDown(e)) return;
    this.hideStraightChip();
    if (this.tedit && e.pointerType !== 'touch') this.commitText();
    const now = performance.now();
    const pt = this.vpt(e);
    const onRuler = this.ruler && e.target.closest('.ruler');
    if (e.pointerType === 'touch') {
      // A resting palm, not a finger: a wide contact, or a hand that lands just before or after the
      // pen writes (the side of the hand touches the glass a moment before the pencil does).
      // A finger's contact can be 60-75 px wide on some tablets, so only a really wide one is a palm
      // (a tighter limit stopped pinch zoom and finger scrolling). Without a pencil there is no
      // resting hand to worry about, so only a whole palm is ignored then.
      const lim = this.penSeen || this.S.penUser ? 80 : 120;
      const big = (e.width || 0) > lim || (e.height || 0) > lim;
      const nearPen = now - (this.penAt || -1e9) < 700;
      const tc = { id: e.pointerId, x: pt.x, y: pt.y, x0: pt.x, y0: pt.y, t0: now, w: Math.max(e.width || 0, e.height || 0), dead: big || nearPen || (this.d && this.d.ptype !== 'touch') };
      tc.sz = big && !nearPen && !(this.d && this.d.ptype !== 'touch'); // ignored only for being wide
      this.touches.set(e.pointerId, tc);
      if (tc.dead) return;
      // two fingers landing together for a pinch: a wide thumb that came first is a finger too
      if (now - (this.penAt || -1e9) > 2500) {
        for (const o of this.touches.values()) if (o !== tc && o.dead && o.sz && now - o.t0 < 350) { o.dead = false; o.sz = false; }
      }
      if (onRuler) { tc.ruler = true; this.rulerTouch(); return; }
      if (this.tedit) this.commitText();
      this.stopInertia();
      const live = this.liveTouches();
      if (live.length === 1) this.tap = { t0: now, max: 1, moved: false };
      else if (this.tap && now - this.tap.t0 < 260) this.tap.max = Math.max(this.tap.max, live.length);
      else this.tap = null;
      clearTimeout(this.lpT);
      if (live.length === 1) {
        // a finger on the selected picture / text / tape moves it
        if (this.sel && !this.d) {
          const hit = this.selHit(pt.x, pt.y);
          if (hit) { this.d = { kind: hit, id: e.pointerId, ptype: 'touch', t0: now, sx: pt.x, sy: pt.y, np: 0 }; this.selmenu.hidden = true; this.tap = null; return; }
        }
        if (fingerWrites(this.S) && !this.d && !this.ro) { this.begin(e, 'touch'); if (this.d) this.writing(true); }
        else {
          this.pan = { id: e.pointerId, lx: pt.x, ly: pt.y, active: false, sm: [[now, pt.x, pt.y]] };
          // press and hold a picture, text box or tape with a finger to pick it up
          this.lpT = setTimeout(() => this.longPress(e.pointerId), 450);
        }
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
    if (e.pointerType === 'mouse' && onRuler && !e.shiftKey) {
      // computer mouse: drag the ruler
      this.view.setPointerCapture(e.pointerId);
      this.d = { kind: 'rmove', id: e.pointerId, ptype: 'mouse', sx: pt.x, sy: pt.y, r0: { ...this.ruler }, np: 0, t0: now };
      return;
    }
    if (this.ro) { // read only: the pen just scrolls
      try { this.view.setPointerCapture(e.pointerId); } catch (er) {}
      this.pan = { id: e.pointerId, lx: pt.x, ly: pt.y, active: true, sm: [[now, pt.x, pt.y]], mouse: true };
      return;
    }
    // pen or mouse: fingers on the screen now are a resting hand
    if (e.pointerType === 'pen') {
      this.penAt = now; this.penSeen = true; this.penLive = e.pointerId; clearTimeout(this.lpT);
      if (!this.S.penUser) { this.S.penUser = true; saveSettings(); }
    }
    // a stroke still open from another pointer: Safari sometimes never sends its pointerup. Keep a pen
    // stroke (it is real writing); a finger stroke started by the resting hand is thrown away.
    if (this.d && this.d.id !== e.pointerId) { if (this.d.ptype === 'touch') this.cancelDraw(); else this.endTool(false); }
    for (const tt of this.touches.values()) if (!tt.ruler) tt.dead = true;
    if (this.pinch) this.endPinch();
    this.pan = null; this.tap = null;
    this.stopInertia();
    try { this.view.setPointerCapture(e.pointerId); } catch (er) {}
    this.begin(e, e.pointerType);
    if (this.d) this.writing(true);
  }

  // Without a pen a finger only moves the page, so someone with no stylus (most Android phones and
  // tablets, rubber-tip pens) could not write at all. Ask them once, the first time they drag sideways.
  fingerAsk() {
    const S = this.S;
    if (this.fAsked || this.ro || S.inputSet || S.penUser || this.penSeen || fingerWrites(S)) return;
    this.fAsked = true;
    ask({ title: t('আঙুল দিয়ে লিখতে চান?'), message: t('এখন আঙুলে পেজ সরে, লেখা হয় পেন বা স্টাইলাস দিয়ে। আঙুলে লেখা চালু করলে এক আঙুলে লেখা যাবে, পেজ সরবে দুই আঙুলে। পরে পাশের হাত বোতাম দিয়ে বদলানো যায়।'), ok: t('আঙুলে লেখা চালু'), cancel: t('না, এভাবেই থাকুক') }).then((yes) => {
      S.input = yes ? 'finger' : 'pen'; S.inputSet = true; saveSettings(); this.refreshTools();
      if (yes) toast(t('আঙুল দিয়েও লেখা যাবে। স্ক্রল করুন দুই আঙুলে।'));
    });
  }

  // Writing with a pen while finger writing is on: a resting palm can leave marks. Ask once.
  penFingerAsk() {
    const S = this.S;
    if (this.pfAsked || this.ro || !fingerWrites(S) || S.fingerKeep) return;
    this.pfAsked = true;
    setTimeout(() => ask({ title: t('আঙুলে লেখা বন্ধ করবেন?'), message: t('আপনি পেন দিয়ে লিখছেন, কিন্তু আঙুলে লেখাও চালু আছে। তাই লেখার সময় হাতের তালু বা আঙুল স্ক্রিনে লাগলে ছোট দাগ পড়তে পারে। বন্ধ করলে শুধু পেনে লেখা হবে, আঙুলে পেজ সরবে।'), ok: t('বন্ধ করুন'), cancel: t('চালুই থাকুক') }).then((yes) => {
      if (yes) S.input = 'pen'; else S.fingerKeep = true;
      S.inputSet = true; saveSettings(); this.refreshTools();
    }), 400);
  }

  resumePen(e) {
    this.penAt = performance.now();
    this.begin(e, 'pen');
    if (this.d) { this.d.resumed = true; this.d.pressed = true; this.writing(true); }
  }

  // An Apple Pencil touching the screen always has some pressure; one hovering above it has none.
  // Safari sometimes sends the "lifted" signal late and keeps reporting the hovering pen as pressed,
  // so two moves in a row with no pressure, after the stroke had pressure, mean the pen is up.
  inAir(e) {
    const d = this.d;
    if (!d || e.pointerType !== 'pen') return false;
    if (e.pressure > 0) { d.pressed = true; d.air = 0; return false; }
    if (!d.pressed) return false; // some pens report no pressure at all: never cut those
    d.air = (d.air || 0) + 1;
    return d.air >= 2;
  }
  onMove(e) {
    if (this.ts && this.ts.id === e.pointerId && !this.ts.done) { this.tsMove(e); return; }
    const pt = this.vpt(e);
    if (e.pointerType === 'touch') {
      const tc = this.touches.get(e.pointerId);
      if (!tc || tc.dead) return;
      tc.x = pt.x; tc.y = pt.y;
      if (tc.ruler) { this.rulerTouch(); return; }
      if (Math.hypot(tc.x - tc.x0, tc.y - tc.y0) > 12 && this.tap) this.tap.moved = true;
      if (Math.hypot(tc.x - tc.x0, tc.y - tc.y0) > 8) clearTimeout(this.lpT);
      if (this.pinch) { this.movePinch(); return; }
    }
    if (this.d && this.d.id === e.pointerId) {
      // The pen (or mouse) is no longer pressing: it was lifted and is only hovering. Some
      // tablets (an Apple Pencil that can hover) send its pointerup late, so end the stroke now
      // instead of letting the line follow the pen through the air.
      if (e.pointerType === 'pen') this.penAt = performance.now();
      if (lifted(e)) { this.endTool(false); return; }
      const d = this.d;
      if (this.inAir(e)) {
        // no pressure for a few moves: the pen is in the air. A stroke just pauses (nothing is drawn
        // through the air); other tools stop.
        if (d.kind === 'ink') { if (!d.gap) { d.gap = true; d.gapT = performance.now(); } return; }
        this.endTool(false); return;
      }
      if (d.gap && e.pointerType === 'pen' && e.pressure > 0) {
        // pressure is back without a new pointerdown (Safari). A blink of no pressure close to where the
        // line was is the pen still on the glass: carry the same line on, with no break. Otherwise the pen
        // really went up and came down somewhere else: finish the first part, start a new stroke here.
        const p = this.vpt(e);
        if (performance.now() - d.gapT < 150 && Math.hypot(p.x - d.hx, p.y - d.hy) < 45) { d.gap = false; this.moveTool(e); return; }
        this.endTool(false); this.resumePen(e); return;
      }
      if (d.gap) return;
      this.moveTool(e);
      return;
    }
    // the pen touches the glass again but Safari sent no pointerdown: start writing anyway
    if (!this.d && e.pointerType === 'pen' && this.penLive === e.pointerId && e.buttons && e.pressure > 0 && !this.ro && !this.pan && PEN_TOOLS.includes(this.tool)) { this.resumePen(e); return; }
    const P = this.pan;
    if (P && P.id === e.pointerId) {
      const dx = pt.x - P.lx, dy = pt.y - P.ly;
      if (!P.active) {
        const tc = this.touches.get(e.pointerId);
        if (tc && Math.hypot(pt.x - tc.x0, pt.y - tc.y0) < 7) return;
        P.active = true;
      }
      P.lx = pt.x; P.ly = pt.y;
      P.hx = (P.hx || 0) + Math.abs(dx); P.vy = (P.vy || 0) + Math.abs(dy);
      this.sx -= dx; this.sy -= dy;
      const now = performance.now();
      P.sm.push([now, pt.x, pt.y]);
      while (P.sm.length > 2 && now - P.sm[0][0] > 90) P.sm.shift();
      if (!P.raf) P.raf = requestAnimationFrame(() => { P.raf = 0; this.applyScroll(); });
    }
  }

  onUp(e, cancel) {
    if (this.ts && this.ts.id === e.pointerId && !this.ts.done) { this.tsUp(); return; }
    if (e.pointerType === 'touch') {
      const tc = this.touches.get(e.pointerId);
      this.touches.delete(e.pointerId);
      if (!tc) return;
      if (tc.ruler) { this.rg = null; this.rulerTouch(); return; }
      clearTimeout(this.lpT);
      const now = performance.now();
      // one-finger tap: open/close a study tape, or (while listening) jump to that moment
      if (this.tap && !tc.dead && !this.tap.moved && this.tap.max === 1 && now - this.tap.t0 < 300 && !this.d && this.liveTouches().length === 0) {
        const hit = this.tapeAtView(tc.x, tc.y);
        if (hit) { this.toggleTape(hit.pid, hit.o.id); this.pan = null; this.tap = null; return; }
        const lk = this.linkAtView(tc.x, tc.y);
        if (lk && !this.sel) { this.followLink(lk); this.pan = null; this.tap = null; return; }
        if (this.player) { const i = this.pageAt(tc.x, tc.y); if (i >= 0) { const q = this.toPage(i, tc.x, tc.y); this.seekAtPage(i, q.x, q.y); } }
      }
      // two-finger tap = undo, three-finger tap = redo
      if (this.tap && !tc.dead && this.liveTouches().length === 0 && !this.tap.moved && now - this.tap.t0 < 320 && this.tap.max >= 2 && now - (this.penAt || -1e9) > 900) {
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
      if (P.raf) { cancelAnimationFrame(P.raf); this.applyScroll(); }
      // a finger dragged sideways as if writing, on a device that has never used a pen: offer finger writing once
      if (e.pointerType === 'touch' && !P.mouse && P.active && !cancel && (P.hx || 0) > 60 && P.hx > (P.vy || 0) * 0.7) this.fingerAsk();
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

  // ---------- ruler (scale) ----------
  toggleRuler(on) {
    const want = on === undefined ? !this.ruler : on;
    if (want && !this.ruler) this.ruler = { cx: this.vw / 2, cy: this.vh * 0.42, ang: 0, len: Math.max(this.vw, this.vh) * 1.15 };
    if (!want) this.ruler = null;
    this.rulerEl.hidden = !this.ruler;
    $('.rl', this.root).classList.toggle('on', !!this.ruler);
    if (this.ruler) this.placeRuler();
  }
  placeRuler() {
    const R = this.ruler, e = this.rulerEl;
    Object.assign(e.style, { width: R.len + 'px', height: RULER_H + 'px', left: R.cx - R.len / 2 + 'px', top: R.cy - RULER_H / 2 + 'px', transform: `rotate(${R.ang}rad)` });
    let deg = Math.round((-R.ang * 180) / Math.PI) % 360;
    if (deg < 0) deg += 360;
    $('.rang', e).textContent = bn(deg) + '°';
  }
  rulerTouch() {
    const ts = [...this.touches.values()].filter((x) => x.ruler && !x.dead);
    if (!this.ruler) return;
    if (!ts.length) { this.rg = null; return; }
    const key = ts.map((x) => x.id).join(',');
    if (!this.rg || this.rg.key !== key) {
      // a finger joined or left: start measuring again from here
      const c = ts.length > 1 ? [(ts[0].x + ts[1].x) / 2, (ts[0].y + ts[1].y) / 2] : [ts[0].x, ts[0].y];
      const a = ts.length > 1 ? Math.atan2(ts[1].y - ts[0].y, ts[1].x - ts[0].x) : 0;
      this.rg = { key, c0: c, a0: a, r0: { ...this.ruler }, two: ts.length > 1 };
      return;
    }
    const G = this.rg;
    const c = G.two ? [(ts[0].x + ts[1].x) / 2, (ts[0].y + ts[1].y) / 2] : [ts[0].x, ts[0].y];
    this.ruler.cx = G.r0.cx + c[0] - G.c0[0];
    this.ruler.cy = G.r0.cy + c[1] - G.c0[1];
    if (G.two) {
      let ang = G.r0.ang + Math.atan2(ts[1].y - ts[0].y, ts[1].x - ts[0].x) - G.a0;
      const step = Math.PI / 12; // snap to every 15 degrees when close
      const sn = Math.round(ang / step) * step;
      if (Math.abs(ang - sn) < 0.035) ang = sn;
      this.ruler.ang = ang;
    }
    this.placeRuler();
  }
  // If a stroke starts next to a ruler edge, return the line to draw along (view coordinates)
  rulerSnap(vx, vy, halfW) {
    const R = this.ruler;
    if (!R) return null;
    const u = [Math.cos(R.ang), Math.sin(R.ang)], n = [-u[1], u[0]];
    const rel = [vx - R.cx, vy - R.cy];
    const along = rel[0] * u[0] + rel[1] * u[1];
    if (Math.abs(along) > R.len / 2) return null;
    const off = rel[0] * n[0] + rel[1] * n[1];
    const edge = off < 0 ? -RULER_H / 2 : RULER_H / 2;
    if (Math.abs(off - edge) > 30) return null;
    const sideOut = off < 0 ? -1 : 1;
    const d = edge + sideOut * (halfW + 1);
    return { p0: [R.cx + n[0] * d, R.cy + n[1] * d], u };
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
    } else if (tool === 'text') {
      const i = this.pageAt(pt.x, pt.y);
      if (i < 0) return;
      this.clearSel();
      const q = this.toPage(i, pt.x, pt.y);
      const pid = this.note.pages[i].id;
      const hit = this.objAt(pid, q.x, q.y, 'tx');
      this.d = hit ? { kind: 'tmove', id: e.pointerId, ptype, t0: now, page: i, oid: hit.id, q0: q, dx: 0, dy: 0, moved: false, np: 0 }
        : { kind: 'tnew', id: e.pointerId, ptype, t0: now, page: i, q, np: 0 };
      return;
    } else if (tool === 'tape') {
      const i = this.pageAt(pt.x, pt.y);
      if (i < 0) return;
      this.clearSel();
      const q = this.toPage(i, pt.x, pt.y);
      const cfg = this.S.tools.tape;
      this.d = { kind: 'tape', id: e.pointerId, ptype, t0: now, page: i, a: [q.x, q.y], b: [q.x, q.y], c: safeColor(cfg.c), w: cfg.w, np: 0 };
    } else if (tool === 'laser') {
      this.clearSel();
      this.d = { kind: 'laser', id: e.pointerId, ptype, t0: now, pts: [[pt.x + this.sx, pt.y + this.sy]], c: safeColor(this.S.tools.laser.c), np: 0 };
    } else if (tool === 'shape') {
      const i = this.pageAt(pt.x, pt.y);
      if (i < 0) return;
      this.clearSel();
      const q = this.toPage(i, pt.x, pt.y);
      const cfg = this.S.tools.shape;
      this.d = { kind: 'shape', id: e.pointerId, ptype, t0: now, page: i, a: [q.x, q.y], b: [q.x, q.y], sk: cfg.kind || 'line', c: safeColor(cfg.c), w: cfg.w, np: 0 };
    } else {
      const i = this.pageAt(pt.x, pt.y);
      if (i < 0) return;
      this.clearSel();
      const cfg = this.S.tools[tool];
      const sim = ptype !== 'pen' || this.S.pressure === 'speed' || this.S.noPressure;
      const d = this.d = {
        kind: 'ink', id: e.pointerId, ptype, t0: now, page: i, t: tool, c: safeColor(cfg.c), w: cfg.w,
        pts: [], raw: [], sim, n: 0, pmin: 9, pmax: -9, decided: ptype !== 'pen' || this.S.pressure === 'speed', np: 0,
        hx: pt.x, hy: pt.y, ht: now, shape: null, pred: null,
      };
      d.rs = this.rulerSnap(pt.x, pt.y, (cfg.w * this.scale) / 2);
      if (tool === 'hl') {
        const q = this.toPage(i, pt.x, pt.y);
        if (cfg.straight) d.lineY = q.y;
        if (cfg.auto && this.note.pages[i].k === 'p') {
          this.textItems(i).then((items) => {
            if (this.d !== d) return;
            const ln = this.hlLine(items, q.x, q.y);
            if (!ln) return;
            d.w = Math.max(3, Math.round(ln.h * 1.2 * 10) / 10);
            if (cfg.straight) { d.lineY = (ln.y0 + ln.y1) / 2; for (let k = 1; k < d.pts.length; k += 3) d.pts[k] = d.lineY; }
          });
        }
      }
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
    } else if (d.kind === 'tape') {
      const p = this.vpt(e);
      const q = this.toPage(d.page, p.x, p.y);
      d.b = [q.x, q.y];
    } else if (d.kind === 'laser') {
      const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
      for (const ev of evs.length ? evs : [e]) { const p = this.vpt(ev); d.pts.push([p.x + this.sx, p.y + this.sy]); }
    } else if (d.kind === 'shape') {
      const p = this.vpt(e);
      const q = this.toPage(d.page, p.x, p.y);
      d.b = (d.sk === 'line' || d.sk === 'arrow') ? ink.snapAngle(d.a[0], d.a[1], q.x, q.y) : [q.x, q.y];
    } else if (['move', 'scale', 'sw', 'sh'].includes(d.kind)) this.dragSel(e);
    else if (d.kind === 'rmove') {
      const p = this.vpt(e);
      this.ruler.cx = d.r0.cx + p.x - d.sx; this.ruler.cy = d.r0.cy + p.y - d.sy;
      this.placeRuler();
    } else if (d.kind === 'tmove') {
      const p = this.vpt(e);
      const q = this.toPage(d.page, p.x, p.y);
      d.dx = q.x - d.q0.x; d.dy = q.y - d.q0.y;
      if (!d.moved && Math.hypot(d.dx, d.dy) * this.scale > 6) d.moved = true;
      if (d.moved) {
        const el = this.elOf(this.note.pages[d.page].id);
        const o = this.objsOf(this.note.pages[d.page].id).find((x) => x.id === d.oid);
        const oe = this.oEl(el, d.oid);
        if (oe && o) { oe.style.left = o.x + d.dx + 'px'; oe.style.top = o.y + d.dy + 'px'; }
      }
    }
  }

  addPts(e) {
    const d = this.d;
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    const list = evs.length ? evs : [e];
    const i = d.page;
    for (const ev of list) {
      if (lifted(ev)) break; // points after the pen left the screen
      if (d.ptype === 'pen' && d.pressed && ev.pointerType === 'pen' && !(ev.pressure > 0)) continue; // a blink of no pressure: skip just that point
      if (ev.pointerType === 'pen' && ev.pressure > 0) d.pressed = true;
      let vx = ev.clientX - this.vr.left, vy = ev.clientY - this.vr.top;
      if (d.rs) {
        // along the ruler edge
        const { p0, u } = d.rs;
        const k = (vx - p0[0]) * u[0] + (vy - p0[1]) * u[1];
        vx = p0[0] + u[0] * k; vy = p0[1] + u[1] * k;
      }
      const q = d.zb ? this.zmap(ev) : this.toPage(i, vx, vy);
      if (d.lineY !== undefined) q.y = d.lineY;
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
    if (!d.zb && !d.shape && !d.rs && d.lineY === undefined && e.getPredictedEvents && d.t !== 'hl') {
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
    const ctx = this.lctx, dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.live.width, this.live.height);
    const d = this.d;
    this.drawLasers(ctx, dpr);
    if (!d) { if (!this.lasers.length) { this.rafOn = false; this.live.style.mixBlendMode = 'normal'; } return; }
    const pageXf = (i) => {
      const k = this.scale * dpr, ox = (this.lefts[i] - this.sx) * dpr, oy = (this.tops[i] - this.sy) * dpr;
      ctx.save();
      ctx.beginPath(); ctx.rect(ox, oy, this.ws[i] * dpr, this.hs[i] * dpr); ctx.clip();
      ctx.setTransform(k, 0, 0, k, ox, oy);
    };
    if (d.kind === 'ink') {
      if (this.S.shapes && !d.shape && !d.rs && d.pts.length >= 24 && performance.now() - d.ht > 700) {
        const r = ink.recognize(d.pts);
        d.ht = Infinity;
        if (r) { d.shape = r.kind; d.pts = r.p; d.la = r.a; d.pred = null; }
      }
      pageXf(d.page);
      const s = { t: d.t, c: d.c, w: d.w, p: d.pred ? d.pts.concat(d.pred) : d.pts, s: d.sim ? 1 : 0, u: d.shape ? 1 : 0 };
      const poly = s.p.length ? ink.outline(s, false) : null;
      if (poly) {
        ctx.fillStyle = d.c;
        ctx.globalAlpha = ink.TOOLS[d.t].alpha;
        ink.drawPoly(ctx, poly);
      }
      ctx.restore();
      if (d.zb && this.zb) {
        const Z = this.zb, zc = Z.lctx, zd = this.dpr;
        zc.setTransform(1, 0, 0, 1, 0, 0);
        zc.clearRect(0, 0, Z.live.width, Z.live.height);
        if (poly) {
          zc.setTransform(Z.mag * zd, 0, 0, Z.mag * zd, -Z.x * Z.mag * zd, -Z.y * Z.mag * zd);
          zc.fillStyle = d.c; zc.globalAlpha = ink.TOOLS[d.t].alpha;
          ink.drawPoly(zc, poly);
          zc.globalAlpha = 1;
        }
      }
    } else if (d.kind === 'tape') {
      pageXf(d.page);
      const r = this.tapeRect(d);
      if (r) { ctx.fillStyle = d.c; ctx.globalAlpha = 0.85; ctx.fillRect(r.x, r.y, r.w, r.h); }
      ctx.restore();
    } else if (d.kind === 'laser') {
      this.drawLaserPath(ctx, dpr, d.pts, d.c, 1);
    } else if (d.kind === 'shape') {
      pageXf(d.page);
      const p = ink.shapePts(d.sk, d.a[0], d.a[1], d.b[0], d.b[1]);
      if (p.length >= 3) {
        ctx.fillStyle = d.c;
        if (this.S.tools.shape.fill && ['rect', 'ellipse', 'tri'].includes(d.sk)) { ctx.globalAlpha = 0.22; ctx.beginPath(); for (let k = 0; k < p.length; k += 3) (k ? ctx.lineTo : ctx.moveTo).call(ctx, p[k], p[k + 1]); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; }
        ink.drawPoly(ctx, ink.outline({ t: 'pen', c: d.c, w: d.w, p, u: 1 }, false));
      }
      ctx.restore();
    } else if (d.kind === 'lasso') {
      const i = d.page;
      const k = this.scale * dpr, ox = (this.lefts[i] - this.sx) * dpr, oy = (this.tops[i] - this.sy) * dpr;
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

  cancelDraw() {
    const d = this.d;
    this.d = null;
    this.writing(false);
    if (d && d.kind === 'erase') this.finishErase(d);
    if (d && ['move', 'scale', 'sw', 'sh'].includes(d.kind) && this.sel) this.finishDrag(d);
  }
  longPress(pointerId) {
    if (this.ro) return;
    const tc = this.touches.get(pointerId);
    if (!tc || tc.dead || this.d || this.pinch || (this.pan && this.pan.active) || this.liveTouches().length !== 1) return;
    // a hand resting while writing must never pick things up or open the colour wheel
    if (performance.now() - (this.penAt || -1e9) < 2500 || tc.w > 44) return;
    const i = this.pageAt(tc.x, tc.y);
    if (i < 0) return;
    const q = this.toPage(i, tc.x, tc.y);
    const pid = this.note.pages[i].id;
    const o = this.objAt(pid, q.x, q.y);
    if (!o) {
      if (this.S.wheel === false || fingerWrites(this.S) || this.penSeen || this.S.penUser) return; // pencil users have a resting hand: no surprise wheel
      this.pan = null; this.tap = null;
      const tcd = this.touches.get(pointerId); if (tcd) tcd.dead = true;
      this.quickWheel(tc.x + this.vr.left, tc.y + this.vr.top);
      return;
    }
    this.setSel(pid, [], [o.id]);
    this.pan = null; this.tap = null;
    this.d = { kind: 'move', id: pointerId, ptype: 'touch', t0: performance.now(), sx: tc.x, sy: tc.y, np: 0 };
    this.selmenu.hidden = true;
  }

  endTool(cancel) {
    const d = this.d;
    this.d = null;
    if (d && d.ptype === 'pen') this.penAt = performance.now();
    this.writing(false);
    if (!d) return;
    if (d.kind === 'ink') {
      if (!d.pts.length || (cancel && d.pts.length < 12)) return;
      if (d.resumed && ink.strokeLen(d.pts) * this.scale < 3) return; // a speck from the pen brushing the glass again
      // a quick pen tap on a link opens it instead of leaving a dot
      if (ink.strokeLen(d.pts) * this.scale < 6 && performance.now() - d.t0 < 350) {
        const lo = this.objAt(this.note.pages[d.page].id, d.pts[0], d.pts[1], 'ln');
        if (lo) { this.followLink(lo); return; }
      }
      // listening to a recording: a quick tap on the writing jumps to that moment instead of leaving a dot
      if (this.player && ink.strokeLen(d.pts) * this.scale < 6 && performance.now() - d.t0 < 350) {
        this.seekAtPage(d.page, d.pts[0], d.pts[1]);
        return;
      }
      let p = d.pts;
      if (!d.shape && !d.rs && d.lineY === undefined && d.t !== 'hl') p = ink.smoothPts(p, this.S.smooth);
      p = p.map((v, j) => (j % 3 === 2 ? Math.round(v * 1000) / 1000 : Math.round(v * 100) / 100));
      const s = { id: ink.uid(), t: d.t, c: d.c, w: d.w, p };
      if (d.sim) s.s = 1;
      if (this.rec) s.a = [this.rec.id, Math.max(0, Math.round(d.t0 - this.rec.t0 + this.rec.base))];
      if (d.shape || d.rs || d.lineY !== undefined) s.u = 1;
      const pid = this.note.pages[d.page].id;
      this.add(pid, [s]);
      this.pushOp([{ pid, removed: [], added: [s] }]);
      if (d.zb) { this.zAfterStroke(s); return; }
      this.autoPage(d.page);
    } else if (d.kind === 'shape') {
      if (Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) * this.scale < 4) return;
      const p = ink.shapePts(d.sk, d.a[0], d.a[1], d.b[0], d.b[1]).map((v, j) => (j % 3 === 2 ? v : Math.round(v * 100) / 100));
      const s = { id: ink.uid(), t: 'pen', c: d.c, w: d.w, p, u: 1 };
      if (this.S.tools.shape.fill && ['rect', 'ellipse', 'tri'].includes(d.sk)) s.f = 1;
      const pid = this.note.pages[d.page].id;
      this.add(pid, [s]);
      this.pushOp([{ pid, removed: [], added: [s] }]);
      this.autoPage(d.page);
    } else if (d.kind === 'tape') {
      const pid = this.note.pages[d.page].id;
      const moved = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) * this.scale;
      if (moved < 6) { // a tap on a tape opens or closes it
        const o = this.objAt(pid, d.a[0], d.a[1], 'tp');
        if (o) this.toggleTape(pid, o.id);
        return;
      }
      const r = this.tapeRect(d);
      if (!r) return;
      const o = { id: ink.uid(), t: 'tp', ...r, c: d.c };
      this.changeObjs(pid, this.objsOf(pid).concat([o]));
      if (!this.tapeTip) { this.tapeTip = true; toast(t('টেপ বসেছে। সব লেবেল ঢাকা হলে উপরের ✨ বোতাম, তারপর "টেপ থেকে ফ্ল্যাশকার্ড" চাপুন।'), 5500); }
    } else if (d.kind === 'laser') {
      this.lasers.push({ pts: d.pts, c: d.c, end: performance.now() });
      this.loop();
    } else if (d.kind === 'erase') this.finishErase(d);
    else if (d.kind === 'lasso') this.finishLasso(d);
    else if (['move', 'scale', 'sw', 'sh'].includes(d.kind)) this.finishDrag(d);
    else if (d.kind === 'tnew') this.newText(d.page, d.q);
    else if (d.kind === 'tmove') {
      const pid = this.note.pages[d.page].id;
      if (d.moved) {
        const arr = this.objsOf(pid).map((o) => (o.id === d.oid ? { ...o, x: o.x + d.dx, y: o.y + d.dy } : o));
        this.changeObjs(pid, arr);
      } else this.openTextEditor(pid, d.oid);
    }
  }

  // ---------- study tape ----------
  tapeRect(d) {
    const dx = d.b[0] - d.a[0], dy = d.b[1] - d.a[1];
    if (Math.hypot(dx, dy) * this.scale < 6) return null;
    const w = d.w;
    if (Math.abs(dx) >= Math.abs(dy)) return { x: Math.round(Math.min(d.a[0], d.b[0]) * 100) / 100, y: Math.round((d.a[1] - w / 2) * 100) / 100, w: Math.round(Math.abs(dx) * 100) / 100, h: w };
    return { x: Math.round((d.a[0] - w / 2) * 100) / 100, y: Math.round(Math.min(d.a[1], d.b[1]) * 100) / 100, w, h: Math.round(Math.abs(dy) * 100) / 100 };
  }
  toggleTape(pid, id, force) {
    const open = force !== undefined ? force : !this.revealed.has(id);
    if (open) this.revealed.add(id); else this.revealed.delete(id);
    const oe = this.oEl(this.elOf(pid), id);
    if (oe) oe.classList.toggle('rev', open);
  }
  allTapes(open) {
    for (const p of this.note.pages) for (const o of p.objs || []) if (o.t === 'tp') this.toggleTape(p.id, o.id, open);
  }
  linkAtView(vx, vy) {
    const i = this.pageAt(vx, vy);
    if (i < 0) return null;
    const q = this.toPage(i, vx, vy);
    return this.objAt(this.note.pages[i].id, q.x, q.y, 'ln');
  }
  followLink(o) {
    if (o.to === this.note.id) { this.goToPage(o.pg); toast(t('পেজ {0}', bn(o.pg + 1)), 1200); return; }
    store.get('notes', o.to).then((n) => {
      if (!n) { toast(t('যে নোটে লিংক ছিল সেটা আর নেই')); return; }
      window.dispatchEvent(new CustomEvent('cn-open', { detail: { id: o.to, page: o.pg } }));
    });
  }
  addLink(n, pg) {
    const i = this.curPage(), p = this.note.pages[i];
    const label = `${n.title} · ${t('পেজ {0}', bn(pg + 1))}`;
    const hh = 30, w = Math.max(120, Math.min(p.w * 0.7, 40 + [...label].length * 7.2));
    const c = this.toPage(i, this.vw / 2, this.vh / 2);
    const o = { id: ink.uid(), t: 'ln', x: Math.max(10, Math.min(p.w - w - 10, c.x - w / 2)), y: Math.max(10, Math.min(p.h - hh - 10, c.y - hh / 2)), w, h: hh, to: n.id, pg, label, c: '#1f5fbf' };
    this.changeObjs(p.id, this.objsOf(p.id).concat(ob.cleanObj(o)));
    this.setTool('lasso');
    this.setSel(p.id, [], [o.id]);
    toast(t('লিংক বসানো হলো। টেনে জায়গামতো রাখুন; ট্যাপ করলে খুলবে।'), 4000);
  }

  // ---------- study tools ----------
  studyMenu() {
    const i = this.curPage(), p = this.note.pages[i];
    const lock = (f) => (account.can(f) ? '' : ' 🔒');
    const tapes = (p.objs || []).filter((o) => o.t === 'tp').length;
    sheet(t('স্টাডি টুল'), [
      study.aiPossible() ? { label: t('AI পড়ার সহকারী') + lock('ai'), icon: 'spark', hint: t('সারাংশ, MCQ, টার্মের মানে'), on: () => study.assistant(this) } : null,
      { label: t('স্টাডি টেপ দিয়ে ঢাকুন'), icon: 'tape', hint: t('ছবির লেবেল বা উত্তর লুকাতে'), on: () => this.useTape() },
      { label: t('টেপ থেকে ফ্ল্যাশকার্ড') + lock('cards'), icon: 'cards', hint: tapes ? t('এই পেজের {0}টা টেপ', bn(tapes)) : t('আগে টেপ দিয়ে লেবেল ঢাকুন'), on: () => (tapes ? study.cardsFromTapes(this, i) : (account.need('cards') && this.useTape())) },
      { label: t('লাসো দিয়ে কার্ড') + lock('cards'), icon: 'lasso', hint: t('ঘেরা অংশ ঢাকা থাকবে'), on: () => { this.setTool('lasso'); toast(t('যে অংশ মুখস্থ করবেন সেটা লাসো দিয়ে ঘিরে "কার্ড" চাপুন'), 4000); } },
      { label: t('ফ্ল্যাশকার্ড রিভিশন') + lock('cards'), icon: 'play', on: () => study.review(this.note.id) },
      this.note.pdf ? { label: (this.tsel ? t('লেখা বাছাই বন্ধ করুন') : t('PDF এর লেখা বেছে নিন')) + lock('pdftext'), icon: 'textsel', hint: t('নিখুঁত হাইলাইট, কপি, মানে, অনুবাদ'), on: () => this.toggleTsel() } : null,
      { label: t('হাইলাইট সামারি') + lock('hls'), icon: 'hl', hint: t('সব হাইলাইট ও বুকমার্ক এক পাতায়'), on: () => study.highlightSummary(this) },
      { label: t('অন্য নোটের লিংক') + lock('links'), icon: 'link', on: () => study.linkPicker(this) },
      { label: t('পড়ার টাইমার') + lock('timer'), icon: 'timer', hint: t('পমোডোরো'), on: () => study.timerMenu() },
      { label: t('পড়ার হিসাব') + lock('timer'), icon: 'stats', on: () => study.statsPage() },
    ]);
  }
  // ----- choosing PDF text (exact highlight, copy, meaning, translate) -----
  toggleTsel(on) {
    const want = on === undefined ? !this.tsel : on;
    if (want && !account.need('pdftext')) return;
    this.tsel = want;
    this.clearTs();
    this.root.classList.toggle('tselon', !!want);
    $$('.tselb', this.root).forEach((b) => b.classList.toggle('on', !!want));
    if (want) { this.clearSel(); toast(this.penSeen ? t('পেন দিয়ে লেখার ওপর টানুন। আঙুলে স্ক্রল হবে।') : t('লেখার ওপর আঙুল টেনে বেছে নিন। বন্ধ করতে আবার বোতাম চাপুন।'), 4000); }
  }
  tsDown(e) {
    if (e.pointerType === 'pen') this.penSeen = true;
    if (!this.tsel || (e.pointerType === 'mouse' && e.button !== 0)) return false;
    if (e.pointerType === 'touch' && (this.penSeen || this.touches.size)) return false;
    const pt = this.vpt(e);
    const i = this.pageAt(pt.x, pt.y);
    if (i < 0 || this.note.pages[i].k !== 'p') return false;
    try { this.view.setPointerCapture(e.pointerId); } catch (er) {}
    const q = this.toPage(i, pt.x, pt.y);
    this.clearTs();
    this.ts = { id: e.pointerId, i, a: q, b: q, lines: null, segs: [] };
    study.pageChars(this.note, this.note.pages[i]).then((l) => { if (this.ts && this.ts.i === i) { this.ts.lines = l; this.paintTs(); } });
    return true;
  }
  tsMove(e) {
    const pt = this.vpt(e);
    this.ts.b = this.toPage(this.ts.i, pt.x, pt.y);
    if (!this.ts.raf) this.ts.raf = requestAnimationFrame(() => { if (this.ts) { this.ts.raf = 0; this.paintTs(); } });
  }
  paintTs() {
    const T = this.ts;
    if (!T) return;
    const el = this.els[T.i];
    $$('.tsbox', this.pagesEl).forEach((x) => x.remove());
    if (!T.lines || !el || !el._b) return;
    T.segs = study.selectRange(T.lines, T.a, T.b);
    const k = this.scale;
    for (const s of T.segs) {
      const d = document.createElement('div');
      d.className = 'tsbox';
      Object.assign(d.style, { left: s.x0 * k + 'px', top: s.y0 * k + 'px', width: (s.x1 - s.x0) * k + 'px', height: (s.y1 - s.y0) * k + 'px' });
      el.append(d);
    }
  }
  async tsUp() {
    const T = this.ts;
    if (T && !T.lines) T.lines = await study.pageChars(this.note, this.note.pages[T.i]);
    this.paintTs();
    if (!T || !T.segs.length) { this.clearTs(); return; }
    T.done = true;
    const hlc = (this.S.tools.hl.sw || ['#ffd60a', '#7ee081', '#ff8fab', '#7cc4ff']).slice(0, 4);
    this.selmenu.innerHTML = hlc.map((c) => `<button data-ts="hl:${c}" class="tsc" aria-label="${t('হাইলাইট')}"><i style="background:${c}"></i></button>`).join('') +
      `<button data-ts="copy">${icon('copy')}<span>${t('কপি')}</span></button><button data-ts="def">${icon('search')}<span>${t('মানে')}</span></button><button data-ts="tr">${icon('globe')}<span>${t('অনুবাদ')}</span></button>${study.aiPossible() ? `<button data-ts="ask">${icon('spark')}<span>${t('AI কে জিজ্ঞেস')}</span></button>` : ''}`;
    const s0 = T.segs[0], k = this.scale, m = this.selmenu;
    m.hidden = false;
    const left = this.vr.left + this.lefts[T.i] - this.sx + ((s0.x0 + s0.x1) / 2) * k;
    let top = this.vr.top + this.tops[T.i] - this.sy + s0.y0 * k - m.offsetHeight - 12;
    if (top < this.vr.top + 6) top = this.vr.top + this.tops[T.i] - this.sy + T.segs[T.segs.length - 1].y1 * k + 12;
    m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, left - m.offsetWidth / 2)) + 'px';
    m.style.top = Math.max(this.vr.top + 6, Math.min(window.innerHeight - m.offsetHeight - 8, top)) + 'px';
  }
  clearTs() {
    if (this.ts && this.ts.raf) cancelAnimationFrame(this.ts.raf);
    this.ts = null;
    $$('.tsbox', this.pagesEl).forEach((x) => x.remove());
    if (!this.sel) this.selmenu.hidden = true;
  }
  tsAction(a, btn) {
    const T = this.ts;
    if (!T) return;
    const text = study.selText(T.segs);
    const pid = this.note.pages[T.i].id;
    if (a.startsWith('hl:')) {
      if (this.ro) { account.need('write'); return; }
      const news = study.hlStrokes(T.segs, safeColor(a.slice(3)), ink.uid);
      this.add(pid, news);
      this.pushOp([{ pid, removed: [], added: news }]);
      this.clearTs();
    } else if (a === 'copy') { navigator.clipboard.writeText(text).then(() => toast(t('কপি হয়েছে')), () => prompt(t('কপি করুন'), text)); this.clearTs(); }
    else if (a === 'def') { const ctx = T.lines.map((l) => l.cs.map((c) => c.ch).join('')).join('\n'); this.clearTs(); study.lookUp(text, ctx); }
    else if (a === 'tr') { this.clearTs(); study.translate(text); }
    else if (a === 'ask') { const i = T.i; this.clearTs(); study.assistant(this, i, { task: 'ask', q: t('এই অংশটা সহজ করে বুঝিয়ে দিন: "{0}"', text.slice(0, 600)) }); }
  }

  tapeAtView(vx, vy) {
    const i = this.pageAt(vx, vy);
    if (i < 0) return null;
    const q = this.toPage(i, vx, vy);
    const pid = this.note.pages[i].id;
    const o = this.objAt(pid, q.x, q.y, 'tp');
    return o ? { pid, o } : null;
  }

  // ---------- laser pointer (fades away by itself) ----------
  drawLaserPath(ctx, dpr, pts, c, alpha) {
    if (pts.length < 1) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach(([x, y], j) => { const X = (x - this.sx) * dpr, Y = (y - this.sy) * dpr; j ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
    if (pts.length === 1) ctx.lineTo((pts[0][0] - this.sx) * dpr + 0.1, (pts[0][1] - this.sy) * dpr);
    ctx.shadowColor = c; ctx.shadowBlur = 14 * dpr;
    ctx.strokeStyle = c; ctx.lineWidth = 6 * dpr; ctx.stroke();
    ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2 * dpr; ctx.stroke();
    ctx.restore();
  }
  drawLasers(ctx, dpr) {
    if (!this.lasers.length) return;
    const now = performance.now();
    this.lasers = this.lasers.filter((l) => now - l.end < 1300);
    for (const l of this.lasers) this.drawLaserPath(ctx, dpr, l.pts, l.c, Math.max(0, Math.min(1, 1 - (now - l.end - 500) / 800)));
  }

  autoPage(i) {
    const P = this.note.pages;
    if (i !== P.length - 1 || P[i].k !== 'b') return;
    P.push({ id: ink.uid(), k: 'b', w: P[i].w, h: P[i].h, objs: [] });
    this.metaDirty = true;
    this.makePages();
    this.layout();
    this.applyScroll(true);
    this.saveSoon();
  }

  // ----- "make it straight" button after drawing -----
  showStraightChip(pid, s) {
    const i = this.byId.get(pid);
    const L = s.p.length;
    const v = this.toView(i, s.p[L - 3], s.p[L - 2]);
    const c = this.stChip;
    c.hidden = false;
    const x = Math.min(this.vw - 150, Math.max(8, v.x + 14)), y = Math.min(this.vh - 52, Math.max(8, v.y + 14));
    c.style.left = this.vr.left + x + 'px'; c.style.top = this.vr.top + y + 'px';
    c._t = { pid, id: s.id };
    clearTimeout(this.stT);
    this.stT = setTimeout(() => this.hideStraightChip(), 3500);
  }
  hideStraightChip() { clearTimeout(this.stT); this.stChip.hidden = true; this.stChip._t = null; }
  straightenIds(pid, ids) {
    const olds = this.inkOf(pid).filter((s) => ids.has(s.id));
    if (!olds.length) return [];
    const news = olds.map((s) => ink.straighten(s));
    this.remove(pid, olds.map((s) => s.id));
    this.add(pid, news);
    this.pushOp([{ pid, removed: olds, added: news }]);
    return news;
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
    // study tapes: removed only when the erase starts on a tape (rubbing out a tape on purpose),
    // so erasing writing around a covered diagram never wipes the flashcard tapes by accident
    const onTape = (o) => o.t === 'tp' && q.x > o.x - r && q.x < o.x + o.w + r && q.y > o.y - r && q.y < o.y + o.h + r;
    if (d.tapes === undefined) d.tapes = this.objsOf(pid).some(onTape);
    const tp = d.tapes ? this.objsOf(pid).filter(onTape) : [];
    if (tp.length) { const ids = new Set(tp.map((o) => o.id)); this.changeObjs(pid, this.objsOf(pid).filter((o) => !ids.has(o.id))); }
    d.last = { i, x: q.x, y: q.y };
  }
  finishErase(d) {
    const ops = [...d.ch.values()].filter((c) => c.removed.length || c.added.length);
    if (ops.length) this.pushOp(ops);
  }

  // ----- lasso selection (strokes, text boxes and pictures) -----
  finishLasso(d) {
    const pid = this.note.pages[d.page].id;
    if (d.poly.length < 4) {
      // a tap: pick the text box or picture under the pen
      const [x, y] = d.poly[0];
      const o = this.objAt(pid, x, y);
      if (o) this.setSel(pid, [], [o.id]);
      return;
    }
    const ids = [], oids = [];
    for (const s of this.inkOf(pid)) {
      const n = s.p.length / 3;
      const step = Math.max(1, Math.floor(n / 40));
      let ins = 0, tot = 0;
      for (let k = 0; k < n; k += step) { tot++; if (ink.inPoly(s.p[k * 3], s.p[k * 3 + 1], d.poly)) ins++; }
      if (tot && ins / tot >= 0.55) ids.push(s.id);
    }
    for (const o of this.objsOf(pid)) {
      const [x0, y0, x1, y1] = this.objBox(o);
      if (ink.inPoly((x0 + x1) / 2, (y0 + y1) / 2, d.poly)) oids.push(o.id);
    }
    if (!ids.length && !oids.length) return;
    this.setSel(pid, ids, oids);
  }
  setSel(pid, ids, oids = []) {
    this.sel = { pid, ids: new Set(ids), oids: new Set(oids) };
    this.selBB();
    this.renderSel();
    this.refreshPaste();
  }
  selStrokes() { return this.sel ? this.inkOf(this.sel.pid).filter((s) => this.sel.ids.has(s.id)) : []; }
  selObjs() { return this.sel ? this.objsOf(this.sel.pid).filter((o) => this.sel.oids.has(o.id)) : []; }
  selBB() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (b) => { x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); };
    for (const s of this.selStrokes()) grow(ink.bbox(s));
    for (const o of this.selObjs()) grow(this.objBox(o));
    this.sel.bb = [x0 - 3, y0 - 3, x1 + 3, y1 + 3];
  }
  renderSel() {
    $$('.selbox', this.pagesEl).forEach((e) => e.remove());
    if (!this.sel) { this.selmenu.hidden = true; return; }
    const el = this.elOf(this.sel.pid);
    if (!el || !el._b) { this.selmenu.hidden = true; return; }
    const [x0, y0, x1, y1] = this.sel.bb, k = this.scale;
    const one = this.oneImage();
    const box = h(`<div class="selbox"><span class="selh"></span>${one ? '<span class="selh e"></span><span class="selh s"></span>' : ''}</div>`);
    Object.assign(box.style, { left: x0 * k + 'px', top: y0 * k + 'px', width: (x1 - x0) * k + 'px', height: (y1 - y0) * k + 'px' });
    el.append(box);
    this.selEl = box;
    const hasInk = this.sel.ids.size > 0;
    const oneText = !hasInk && this.sel.oids.size === 1 && this.selObjs()[0] && this.selObjs()[0].t === 'tx';
    const objsOnly = !hasInk && this.sel.oids.size > 0;
    this.selmenu.innerHTML = [
      oneText ? `<button data-s="edit">${icon('edit')}<span>${t('এডিট')}</span></button>` : '',
      one ? `<button data-s="crop">${icon('crop')}<span>${t('ক্রপ')}</span></button>` : '',
      one ? `<button data-s="rot">${icon('rotate')}<span>${t('ঘোরান')}</span></button>` : '',
      one ? `<button data-s="style">${icon('sliders')}<span>${t('স্টাইল')}</span></button>` : '',
      objsOnly ? `<button data-s="front">${icon('front')}<span>${t('সামনে')}</span></button>` : '',
      objsOnly ? `<button data-s="back">${icon('backl')}<span>${t('পেছনে')}</span></button>` : '',
      objsOnly ? (this.selObjs().every((o) => o.top) ? `<button data-s="under">${icon('layers')}<span>${t('লেখার নিচে')}</span></button>` : `<button data-s="over">${icon('layers')}<span>${t('লেখার ওপরে')}</span></button>`) : '',
      hasInk ? `<button data-s="straight">${icon('straight')}<span>${t('সোজা করুন')}</span></button>` : '',
      `<button data-s="copy">${icon('copy')}<span>${t('কপি')}</span></button>`,
      `<button data-s="dup">${icon('dup')}<span>${t('ডুপ্লিকেট')}</span></button>`,
      one ? '' : `<button data-s="color">${icon('palette')}<span>${t('রং')}</span></button>`,
      hasInk ? `<button data-s="typeit">${icon('typeit')}<span>${t('টাইপ করুন')}</span></button>` : '',
      `<button data-s="card">${icon('cards')}<span>${t('কার্ড')}</span></button>`,
      `<button data-s="del" class="danger">${icon('trash')}<span>${t('মুছুন')}</span></button>`,
    ].join('');
    this.placeSelMenu();
  }
  placeSelMenu() {
    if (!this.sel || (this.d && ['move', 'scale', 'sw', 'sh'].includes(this.d.kind))) return;
    const i = this.byId.get(this.sel.pid);
    if (i === undefined) return;
    const [x0, y0, x1] = this.sel.bb, k = this.scale;
    const m = this.selmenu;
    m.hidden = false;
    const left = this.vr.left + this.lefts[i] - this.sx + ((x0 + x1) / 2) * k;
    // keep a clear gap so the menu never covers the selected writing (thin lines included)
    const gap = 14;
    const r = this.selEl && this.selEl.isConnected ? this.selEl.getBoundingClientRect() : null; // where the box really is on screen
    const boxTop = r ? r.top : this.vr.top + this.tops[i] - this.sy + y0 * k;
    const boxBottom = r ? r.bottom : this.vr.top + this.tops[i] - this.sy + this.sel.bb[3] * k;
    let top = boxTop - m.offsetHeight - gap;
    if (top < this.vr.top + 6) top = boxBottom + gap;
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
    if (this.oneImage()) {
      if (Math.abs(q.x - x1) < hp && Math.abs(q.y - (y0 + y1) / 2) < hp) return 'sw';
      if (Math.abs(q.y - y1) < hp && Math.abs(q.x - (x0 + x1) / 2) < hp) return 'sh';
    }
    if (q.x > x0 - pad && q.x < x1 + pad && q.y > y0 - pad && q.y < y1 + pad) return 'move';
    return null;
  }
  xfObj(o, fn, f) {
    const [x, y] = fn(o.x, o.y);
    const r = { ...o, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, w: Math.round(o.w * f * 100) / 100 };
    if (o.t !== 'tx') r.h = Math.round(o.h * f * 100) / 100;
    else r.s = Math.round(o.s * f * 100) / 100;
    delete r._h;
    return r;
  }
  oneImage() {
    if (!this.sel || this.sel.ids.size || this.sel.oids.size !== 1) return null;
    const o = this.selObjs()[0];
    return o && o.t === 'im' ? o : null;
  }
  dragSel(e) {
    const d = this.d;
    const p = this.vpt(e);
    const k = this.scale;
    const [x0, y0, x1, y1] = this.sel.bb;
    if (d.kind === 'sw' || d.kind === 'sh') { // stretch a picture in one direction
      const o = this.oneImage();
      if (!o) return;
      const q = this.toPage(this.byId.get(this.sel.pid), p.x, p.y);
      d.n = d.kind === 'sw' ? { ...o, w: Math.max(12, Math.round((q.x - o.x) * 100) / 100) } : { ...o, h: Math.max(12, Math.round((q.y - o.y) * 100) / 100) };
      const el = this.elOf(this.sel.pid);
      const oe = this.oEl(el, o.id);
      if (oe) ob.layoutIm(oe, d.n);
      this.selEl.style.width = (d.n.w + 6) * k + 'px';
      this.selEl.style.height = (d.n.h + 6) * k + 'px';
      return;
    }
    let tr, fn, f = 1;
    if (d.kind === 'move') {
      d.dx = (p.x - d.sx) / k; d.dy = (p.y - d.sy) / k;
      tr = `translate(${d.dx} ${d.dy})`;
      fn = (x, y) => [x + d.dx, y + d.dy];
      this.selEl.style.transform = `translate(${d.dx * k}px,${d.dy * k}px)`;
    } else {
      const i = this.byId.get(this.sel.pid);
      const q = this.toPage(i, p.x, p.y);
      const f0 = Math.hypot(x1 - x0, y1 - y0);
      f = d.f = Math.max(0.15, Math.min(8, Math.hypot(q.x - x0, q.y - y0) / f0));
      tr = `translate(${x0} ${y0}) scale(${d.f}) translate(${-x0} ${-y0})`;
      fn = (x, y) => [x0 + (x - x0) * f, y0 + (y - y0) * f];
      this.selEl.style.width = (x1 - x0) * k * d.f + 'px';
      this.selEl.style.height = (y1 - y0) * k * d.f + 'px';
    }
    const el = this.elOf(this.sel.pid);
    for (const id of this.sel.ids) if (el) $$(`path[data-id="${id}"]`, el).forEach((pe) => pe.setAttribute('transform', tr));
    for (const o of this.selObjs()) {
      const oe = this.oEl(el, o.id);
      if (!oe) continue;
      const n = this.xfObj(o, fn, f);
      if (n.t === 'im') ob.layoutIm(oe, n);
      else if (n.t === 'tp') Object.assign(oe.style, { left: n.x + 'px', top: n.y + 'px', width: n.w + 'px', height: n.h + 'px' });
      else Object.assign(oe.style, { left: n.x + 'px', top: n.y + 'px', width: n.w + 'px', font: ob.fontCss(n) });
    }
  }
  finishDrag(d) {
    const pid = this.sel.pid;
    if (d.kind === 'sw' || d.kind === 'sh') {
      if (d.n) this.changeObjs(pid, this.objsOf(pid).map((o) => (o.id === d.n.id ? d.n : o)));
      this.selBB(); this.renderSel();
      return;
    }
    const olds = this.selStrokes();
    const [x0, y0] = this.sel.bb;
    let fn, f = 1;
    if (d.kind === 'move') {
      if (!d.dx && !d.dy) { this.renderSel(); return; }
      fn = (x, y) => [x + d.dx, y + d.dy];
    } else {
      if (!d.f) { this.renderSel(); return; }
      f = d.f;
      fn = (x, y) => [x0 + (x - x0) * f, y0 + (y - y0) * f];
    }
    const news = olds.map((s) => ink.transform(s, fn, f));
    this.remove(pid, olds.map((s) => s.id));
    this.add(pid, news);
    const extra = olds.length ? [{ pid, removed: olds, added: news }] : [];
    if (this.sel.oids.size) {
      const arr = this.objsOf(pid).map((o) => (this.sel.oids.has(o.id) ? this.xfObj(o, fn, f) : o));
      this.changeObjs(pid, arr, extra);
    } else if (extra.length) this.pushOp(extra);
    this.selBB();
    this.renderSel();
  }
  selAction(a, btn) {
    if (!this.sel) return;
    const pid = this.sel.pid;
    const olds = this.selStrokes();
    const oobs = this.selObjs();
    const strokeOp = (removed, added) => (removed.length || added.length ? [{ pid, removed, added }] : []);
    if (a === 'del') {
      this.remove(pid, olds.map((s) => s.id));
      if (oobs.length) this.changeObjs(pid, this.objsOf(pid).filter((o) => !this.sel.oids.has(o.id)), strokeOp(olds, []));
      else this.pushOp(strokeOp(olds, []));
      this.clearSel();
    } else if (a === 'copy') {
      clipboard = { strokes: olds.map(ink.strip), objs: oobs.map((o) => ({ ...o })), note: this.note.id };
      toast(t('কপি হয়েছে। অন্য পেজে লাসো বেছে নিয়ে "পেস্ট" চাপুন'));
      this.refreshPaste();
    } else if (a === 'dup') {
      const fn = (x, y) => [x + 14, y + 14];
      const news = olds.map((s) => ({ ...ink.transform(s, fn), id: ink.uid() }));
      const nobs = oobs.map((o) => ({ ...this.xfObj(o, fn, 1), id: ink.uid() }));
      this.add(pid, news);
      if (nobs.length) this.changeObjs(pid, this.objsOf(pid).concat(nobs), strokeOp([], news));
      else this.pushOp(strokeOp([], news));
      this.setSel(pid, news.map((s) => s.id), nobs.map((o) => o.id));
    } else if (a === 'front' || a === 'back') {
      const rest = this.objsOf(pid).filter((o) => !this.sel.oids.has(o.id));
      this.changeObjs(pid, a === 'front' ? rest.concat(oobs) : oobs.concat(rest));
      this.renderSel();
      toast(a === 'front' ? t('সামনে আনা হয়েছে') : t('পেছনে পাঠানো হয়েছে'), 1500);
    } else if (a === 'over' || a === 'under') {
      const top = a === 'over';
      if (top) { // writing already under these pictures stays under; anything written later shows on top
        let n = 0;
        for (const o of oobs) {
          const [x0, y0, x1, y1] = this.objBox(o);
          const el = this.elOf(pid);
          for (const s of this.inkOf(pid)) {
            if (s.lo) continue;
            const b = ink.bbox(s);
            if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
            s.lo = 1; n++;
            if (el && el._b) $$(`path[data-id="${s.id}"]`, el).forEach((pe) => $(s.t === 'hl' ? '.hl0' : '.ik0', el).append(pe));
          }
        }
        if (n) this.dirty(pid);
      }
      this.changeObjs(pid, this.objsOf(pid).map((o) => (this.sel.oids.has(o.id) ? (top ? { ...o, top: 1 } : (({ top: _t, ...r }) => r)(o)) : o)));
      this.renderSel();
      toast(top ? t('এখন লেখার ওপরে আছে') : t('এখন লেখার নিচে আছে'), 1500);
    } else if (a === 'card') {
      study.cardFromSelection(this);
    } else if (a === 'typeit') {
      this.convertInk(pid, olds.filter((x) => x.t !== 'hl'));
    } else if (a === 'style') {
      if (oobs[0]) this.imageStyle(btn, pid, oobs[0]);
    } else if (a === 'crop') {
      if (oobs[0]) this.startCrop(pid, oobs[0]);
    } else if (a === 'rot') {
      this.rotateImage(pid, oobs[0]);
    } else if (a === 'straight') {
      const news = this.straightenIds(pid, this.sel.ids);
      this.setSel(pid, news.map((s) => s.id), [...this.sel.oids]);
    } else if (a === 'edit') {
      const o = oobs[0];
      this.clearSel();
      if (o) this.openTextEditor(pid, o.id);
    } else if (a === 'color') {
      this.colorPick(btn, safeColor((olds[0] && olds[0].c) || (oobs.find((o) => o.t === 'tx' || o.t === 'tp') || {}).c || '#1b1f24'), (c) => {
        const news = olds.map((s) => ({ ...ink.strip(s), c }));
        this.remove(pid, olds.map((s) => s.id));
        this.add(pid, news);
        const extra = strokeOp(olds, news);
        if (oobs.some((o) => o.t === 'tx' || o.t === 'tp')) this.changeObjs(pid, this.objsOf(pid).map((o) => (this.sel.oids.has(o.id) && (o.t === 'tx' || o.t === 'tp') ? { ...o, c } : o)), extra);
        else this.pushOp(extra);
        this.setSel(pid, news.map((s) => s.id), [...this.sel.oids]);
      });
    }
  }
  async paste() {
    if (!clipboard) return;
    const i = this.curPage();
    const p = this.note.pages[i];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (b) => { x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); };
    for (const s of clipboard.strokes) grow(ink.bbox({ ...s }));
    for (const o of clipboard.objs) grow(this.objBox(o));
    if (!Number.isFinite(x0)) return;
    // centre it in the visible part of the page
    const vc = this.toPage(i, this.vw / 2, this.vh / 2);
    const cx = Math.max((x1 - x0) / 2, Math.min(p.w - (x1 - x0) / 2, vc.x)), cy = Math.max((y1 - y0) / 2, Math.min(p.h - (y1 - y0) / 2, vc.y));
    const dx = cx - (x0 + x1) / 2, dy = cy - (y0 + y1) / 2;
    const fn = (x, y) => [x + dx, y + dy];
    const news = clipboard.strokes.map((s) => ({ ...ink.transform(s, fn), id: ink.uid() }));
    const nobs = [];
    for (const o of clipboard.objs) {
      const n = { ...this.xfObj(o, fn, 1), id: ink.uid() };
      if (n.t === 'im' && clipboard.note !== this.note.id) {
        // a picture from another note gets its own copy of the file
        const buf = await store.get('files', o.f);
        if (!buf) continue;
        n.f = ink.uid();
        await store.put('files', buf, n.f);
      }
      nobs.push(n);
    }
    this.add(p.id, news);
    const extra = news.length ? [{ pid: p.id, removed: [], added: news }] : [];
    if (nobs.length) this.changeObjs(p.id, this.objsOf(p.id).concat(nobs), extra); else this.pushOp(extra);
    this.setTool('lasso');
    this.setSel(p.id, news.map((s) => s.id), nobs.map((o) => o.id));
  }
  refreshPaste() { this.pasteChip.hidden = !(clipboard && this.tool === 'lasso' && !this.sel); }

  // ---------- handwriting -> typed text ----------
  // Lines are found by height, each line is read by Google's handwriting recognition (needs internet).
  inkLines(strokes) {
    const items = strokes.map((st) => ({ st, b: ink.bbox(st) })).sort((a, b) => (a.b[1] + a.b[3]) - (b.b[1] + b.b[3]));
    const lines = [];
    for (const it of items) {
      const h0 = Math.max(4, it.b[3] - it.b[1]);
      let best = null, bo = 0;
      for (const L of lines) {
        const ov = Math.min(L.y1, it.b[3]) - Math.max(L.y0, it.b[1]);
        const f = ov / Math.min(h0, L.y1 - L.y0 || 1);
        if (f > bo) { bo = f; best = L; }
      }
      if (best && bo > 0.35) { best.items.push(it); best.y0 = Math.min(best.y0, it.b[1]); best.y1 = Math.max(best.y1, it.b[3]); }
      else lines.push({ items: [it], y0: it.b[1], y1: it.b[3] });
    }
    lines.sort((a, b) => a.y0 - b.y0);
    for (const L of lines) L.items.sort((a, b) => a.b[0] - b.b[0]);
    return lines;
  }
  async recognize(lines, lang) {
    let tt = 0;
    const reqs = lines.map((L) => {
      const x0 = Math.min(...L.items.map((i) => i.b[0])), y0 = L.y0;
      const inkArr = L.items.map(({ st }) => {
        const xs = [], ys = [], ts = [];
        for (let k = 0; k < st.p.length; k += 3) { xs.push(Math.round((st.p[k] - x0) * 4)); ys.push(Math.round((st.p[k + 1] - y0) * 4)); ts.push(tt += 12); }
        tt += 120;
        return [xs, ys, ts];
      });
      const w = (Math.max(...L.items.map((i) => i.b[2])) - x0) * 4, hh = (L.y1 - L.y0) * 4;
      return { writing_guide: { writing_area_width: Math.round(Math.max(w, 50)), writing_area_height: Math.round(Math.max(hh, 50)) }, ink: inkArr, language: lang, max_num_results: 1, max_completions: 0 };
    });
    const r = await fetch('https://inputtools.google.com/request?ime=handwriting&app=mobilesearch&cs=1&oe=UTF-8', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ options: 'enable_pre_space', requests: reqs }),
    });
    const j = await r.json();
    if (!Array.isArray(j) || j[0] !== 'SUCCESS') throw new Error('not recognised');
    return (j[1] || []).map((x) => (x && x[1] && x[1][0]) || '').join('\n').trim();
  }
  async convertInk(pid, strokes) {
    if (!account.need('ocr')) return;
    if (!strokes.length) return;
    if (!navigator.onLine) { toast(t('হাতের লেখা চিনতে ইন্টারনেট লাগবে')); return; }
    const lines = this.inkLines(strokes);
    const colors = {};
    for (const st of strokes) colors[st.c] = (colors[st.c] || 0) + st.p.length;
    const inkColor = safeColor(Object.entries(colors).sort((a, b) => b[1] - a[1])[0][0]);
    const lh = lines.reduce((a, L) => a + (L.y1 - L.y0), 0) / lines.length;
    const cfg = this.S.tools.text;
    let lang = this.S.hwLang || (lang0() === 'en' ? 'en' : 'bn');
    let color = inkColor, font = cfg.font || 'sans';
    const SW = [inkColor, ...['#1b1f24', '#1f5fbf', '#d32f2f', '#2e7d32', '#7b3fb5', '#f57c00'].filter((c) => c !== inkColor)].slice(0, 7);
    const box = h(`<div class="help hwdlg"><h3>${t('হাতের লেখা থেকে টাইপ')}</h3>
      ${this.seg('lang', [['en', 'English'], ['bn', 'বাংলা']], lang)}
      <textarea class="inp hwout" rows="4" placeholder="${t('পড়ছি…')}"></textarea>
      <div class="rowl"><b>${t('রং')}</b><span class="muted sm">${t('প্রথমটা আপনার লেখার রং')}</span></div>
      <div class="pal hwc">${SW.map((c) => `<button class="swc ${c === color ? 'on' : ''}" style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>
      <div class="rowl"><b>${t('ফন্ট')}</b></div>
      <select class="inp hwf">${Object.entries(ob.FONTS).map(([k, v]) => `<option value="${k}" ${k === font ? 'selected' : ''}>${esc(t(v[0]))}</option>`).join('')}</select>
      <label class="chk"><input type="checkbox" class="hwkeep"><span>${t('হাতের লেখাটাও রেখে দিন')}</span></label>
      <p class="muted sm">${t('লেখা চেনার জন্য Google এর সার্ভিস ব্যবহার হয়, তাই ইন্টারনেট লাগে। ভুল থাকলে ওপরের ঘরে ঠিক করে নিন।')}</p>
      <div class="mrow"><button class="btn ghost" data-x="cancel">${t('বাতিল')}</button><button class="btn primary" data-x="ok" disabled>${t('বসান')}</button></div></div>`);
    const close = custom(box);
    const out = $('.hwout', box), okB = $('[data-x="ok"]', box);
    const read = async () => {
      out.value = ''; out.placeholder = t('পড়ছি…'); okB.disabled = true;
      try { out.value = await this.recognize(lines, lang); okB.disabled = !out.value; if (!out.value) out.placeholder = t('কিছু চেনা যায়নি'); }
      catch (e) { out.placeholder = t('চেনা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন, অথবা নিজে টাইপ করুন।'); okB.disabled = false; }
    };
    out.addEventListener('input', () => { okB.disabled = !out.value.trim(); });
    box.addEventListener('click', (e) => {
      const lb = e.target.closest('[data-g="lang"] [data-v]');
      if (lb) { lang = lb.dataset.v; this.S.hwLang = lang; saveSettings(); $$('[data-g="lang"] button', box).forEach((x) => x.classList.toggle('on', x === lb)); read(); return; }
      const cb = e.target.closest('[data-c]');
      if (cb) { color = cb.dataset.c; $$('.hwc .swc', box).forEach((x) => x.classList.toggle('on', x === cb)); return; }
      const x = e.target.closest('[data-x]');
      if (!x) return;
      if (x.dataset.x === 'cancel') { close(); return; }
      const text = out.value.trim();
      if (!text) return;
      font = $('.hwf', box).value;
      const keep = $('.hwkeep', box).checked;
      close();
      const xs = strokes.map((st) => ink.bbox(st));
      const x0 = Math.min(...xs.map((b) => b[0])), y0 = Math.min(...xs.map((b) => b[1])), x1 = Math.max(...xs.map((b) => b[2]));
      const o = { id: ink.uid(), t: 'tx', x: x0, y: y0, w: Math.max(120, x1 - x0 + 20), text, font, s: Math.max(10, Math.min(60, Math.round(lh * 0.62))), c: safeColor(color), b: false };
      const extra = keep ? [] : [{ pid, removed: strokes, added: [] }];
      if (!keep) this.remove(pid, strokes.map((st) => st.id));
      this.changeObjs(pid, this.objsOf(pid).concat([o]), extra);
      this.setSel(pid, [], [o.id]);
    });
    read();
  }

  // ---------- pictures: turn and crop ----------
  async rotateImage(pid, o) {
    if (!o || this.busyRot) return;
    this.busyRot = true;
    try {
      const buf = await ob.rotatedImage(o);
      if (!buf) { toast(t('ছবিটা খোলা যায়নি')); return; }
      const f = ink.uid();
      await store.put('files', buf, f);
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      const n = { ...o, f, w: o.h, h: o.w, x: cx - o.h / 2, y: cy - o.w / 2 };
      if (o.cr) { const [a, b, c, d] = o.cr; n.cr = [1 - (b + d), a, d, c]; }
      this.changeObjs(pid, this.objsOf(pid).map((x) => (x.id === o.id ? n : x)));
      this.setSel(pid, [], [n.id]);
    } finally { this.busyRot = false; }
  }
  // see-through, round corners and a border for one picture
  imageStyle(btn, pid, o0) {
    let o = { ...o0 };
    const BC = ['#1b1f24', '#ffffff', '#1f5fbf', '#d32f2f', '#2e7d32', '#f57c00', '#7b3fb5', '#ffd60a'];
    const box = h(`<div class="popc imst"><b>${t('ছবির স্টাইল')}</b>
      <label class="rowl">${t('স্বচ্ছতা')} <output data-o="op"></output></label><input type="range" data-k="op" min="10" max="100" step="5">
      <label class="rowl">${t('গোল কোণা')} <output data-o="rd"></output></label><input type="range" data-k="rd" min="0" max="60" step="1">
      <label class="rowl">${t('বর্ডার')} <output data-o="bd"></output></label><input type="range" data-k="bd" min="0" max="12" step="0.5">
      <div class="pal bcs">${BC.map((c) => `<button class="swc" style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>
      <button class="btn ghost wide" data-x="reset">${t('স্টাইল তুলে দিন')}</button></div>`);
    const show = () => {
      $('[data-k="op"]', box).value = Math.round((o.op != null ? o.op : 1) * 100);
      $('[data-k="rd"]', box).value = o.rd || 0;
      $('[data-k="bd"]', box).value = o.bd || 0;
      $('[data-o="op"]', box).textContent = bn(Math.round((o.op != null ? o.op : 1) * 100)) + '%';
      $('[data-o="rd"]', box).textContent = bn(o.rd || 0);
      $('[data-o="bd"]', box).textContent = bn(o.bd || 0);
      $$('.bcs .swc', box).forEach((b) => b.classList.toggle('on', b.dataset.c === (o.bc || '#1b1f24')));
    };
    const live = () => { const oe = this.oEl(this.elOf(pid), o.id); if (oe) ob.layoutIm(oe, o); };
    const commit = () => {
      const n = ob.cleanObj(o);
      if (!n) return;
      o = n;
      this.changeObjs(pid, this.objsOf(pid).map((x) => (x.id === n.id ? n : x)));
      this.selBB(); this.renderSel();
    };
    popover(btn, box);
    show();
    box.addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      const v = +e.target.value;
      if (k === 'op') o.op = v >= 100 ? undefined : v / 100;
      else o[k] = v || undefined;
      if (k === 'bd' && v && !o.bc) o.bc = '#1b1f24';
      show(); live();
    });
    box.addEventListener('change', (e) => { if (e.target.dataset.k) commit(); });
    box.addEventListener('click', (e) => {
      const c = e.target.closest('[data-c]');
      if (c) { o.bc = c.dataset.c; if (!o.bd) o.bd = 2; show(); live(); commit(); return; }
      if (e.target.closest('[data-x="reset"]')) { delete o.op; delete o.rd; delete o.bd; delete o.bc; show(); live(); commit(); }
    });
  }
  startCrop(pid, o) {
    this.clearSel();
    const full = ob.imFull(o);
    this.crop = { pid, oid: o.id, o, full, cr: (o.cr || [0, 0, 1, 1]).slice() };
    const el = this.elOf(pid);
    const oe = this.oEl(el, o.id);
    if (oe) oe.style.visibility = 'hidden';
    const box = h(`<div class="cropov"><img alt="" draggable="false"><div class="cwin">${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((k) => `<i data-h="${k}" class="ch ${k}"></i>`).join('')}</div></div>`);
    this.fileUrl(o.f, o.mime).then((u) => { if (u) $('img', box).src = u; });
    const bar = h(`<div class="cropbar"><button class="btn ghost sm" data-c="reset">${t('আগের মতো')}</button><button class="btn ghost sm" data-c="cancel">${t('বাতিল')}</button><button class="btn primary sm" data-c="done">${t('শেষ')}</button></div>`);
    this.crop.box = box; this.crop.bar = bar;
    this.root.querySelector('.ed').append(bar);
    bar.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) this.endCrop(b.dataset.c); });
    box.addEventListener('pointerdown', (e) => this.cropDown(e));
    this.placeCrop();
  }
  placeCrop() {
    const C = this.crop;
    if (!C) return;
    const el = this.elOf(C.pid);
    if (!el || !el._b) return;
    if (C.box.parentNode !== el) el.append(C.box);
    const k = this.scale, f = C.full, [cx, cy, cw, ch] = C.cr;
    Object.assign(C.box.style, { left: f.x * k + 'px', top: f.y * k + 'px', width: f.w * k + 'px', height: f.h * k + 'px' });
    Object.assign($('.cwin', C.box).style, { left: cx * 100 + '%', top: cy * 100 + '%', width: cw * 100 + '%', height: ch * 100 + '%' });
  }
  cropDown(e) {
    e.preventDefault(); e.stopPropagation();
    const C = this.crop;
    if (!C || C.drag) return;
    const hd = e.target.closest('[data-h]');
    const inWin = e.target.closest('.cwin');
    if (!hd && !inWin) return;
    const k = this.scale;
    C.drag = { id: e.pointerId, h: hd ? hd.dataset.h : 'move', x: e.clientX, y: e.clientY, cr: C.cr.slice(), W: C.full.w * k, H: C.full.h * k };
    const move = (ev) => {
      if (ev.pointerId !== C.drag.id) return;
      ev.preventDefault();
      const D = C.drag, dx = (ev.clientX - D.x) / D.W, dy = (ev.clientY - D.y) / D.H;
      let [x0, y0, w, hh] = D.cr;
      let x1 = x0 + w, y1 = y0 + hh;
      const MIN = 0.04;
      if (D.h === 'move') {
        const nx = Math.max(0, Math.min(1 - w, x0 + dx)), ny = Math.max(0, Math.min(1 - hh, y0 + dy));
        C.cr = [nx, ny, w, hh];
      } else {
        if (D.h.includes('w')) x0 = Math.max(0, Math.min(x1 - MIN, x0 + dx));
        if (D.h.includes('e')) x1 = Math.min(1, Math.max(x0 + MIN, x1 + dx));
        if (D.h.includes('n')) y0 = Math.max(0, Math.min(y1 - MIN, y0 + dy));
        if (D.h.includes('s')) y1 = Math.min(1, Math.max(y0 + MIN, y1 + dy));
        C.cr = [x0, y0, x1 - x0, y1 - y0];
      }
      this.placeCrop();
    };
    const up = (ev) => {
      if (ev.pointerId !== C.drag.id) return;
      C.drag = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  endCrop(how) {
    const C = this.crop;
    if (!C) return;
    if (how === 'reset') { C.cr = [0, 0, 1, 1]; this.placeCrop(); return; }
    this.crop = null;
    C.box.remove(); C.bar.remove();
    const el = this.elOf(C.pid);
    const oe = this.oEl(el, C.oid);
    if (oe) oe.style.visibility = '';
    if (how !== 'done') { this.setSel(C.pid, [], [C.oid]); return; }
    const [cx, cy, cw, ch] = C.cr, f = C.full;
    const n = ob.cleanObj({ ...C.o, x: f.x + cx * f.w, y: f.y + cy * f.h, w: cw * f.w, h: ch * f.h, cr: C.cr });
    delete C.o._h;
    this.changeObjs(C.pid, this.objsOf(C.pid).map((x) => (x.id === C.oid ? n : x)));
    this.setSel(C.pid, [], [n.id]);
  }

  // ---------- text boxes ----------
  newText(i, q) {
    const p = this.note.pages[i];
    const cfg = this.S.tools.text;
    const w = Math.max(90, Math.min(p.w - q.x - 16, p.w * 0.62));
    const o = { id: ink.uid(), t: 'tx', x: Math.max(4, q.x), y: Math.max(4, q.y - cfg.w * 0.7), w, text: '', font: cfg.font, s: cfg.w, c: safeColor(cfg.c), b: !!cfg.bold };
    this.tedit = { pid: p.id, o, isNew: true, before: this.objsOf(p.id).slice() };
    this.showTextEditor();
  }
  openTextEditor(pid, oid) {
    const o = this.objsOf(pid).find((x) => x.id === oid);
    if (!o) return;
    this.tedit = { pid, o: { ...o }, isNew: false, before: this.objsOf(pid).slice() };
    const el = this.elOf(pid);
    const oe = this.oEl(el, oid);
    if (oe) oe.style.visibility = 'hidden';
    this.showTextEditor();
  }
  showTextEditor() {
    const E = this.tedit;
    this.txEl.hidden = false;
    this.txArea.value = E.o.text;
    $('.txfont', this.root).value = E.o.font;
    this.refreshTextBar();
    this.placeTextEditor();
    setTimeout(() => { this.txArea.focus({ preventScroll: true }); const n = this.txArea.value.length; this.txArea.setSelectionRange(n, n); }, 30);
  }
  refreshTextBar() {
    const E = this.tedit;
    if (!E) return;
    $('.txsz', this.root).textContent = bn(Math.round(E.o.s));
    $('.txb', this.root).classList.toggle('on', !!E.o.b);
    const cfg = this.S.tools.text;
    $('.txsw', this.root).innerHTML = cfg.sw.map((c) => `<button class="sw ${c === E.o.c ? 'on' : ''}" style="--c:${safeColor(c)}" data-x="c" data-c="${safeColor(c)}" aria-label="${c}"></button>`).join('')
      + `<button class="ib sm" data-x="morec" aria-label="${t('আরো রং')}">${icon('palette')}</button>`;
  }
  placeTextEditor() {
    const E = this.tedit;
    if (!E) return;
    const i = this.byId.get(E.pid);
    if (i === undefined) return;
    const k = this.scale;
    const v = this.toView(i, E.o.x, E.o.y);
    const ta = this.txArea;
    Object.assign(ta.style, {
      left: this.vr.left + v.x - 4 + 'px', top: this.vr.top + v.y - 4 + 'px', width: E.o.w * k + 8 + 'px',
      font: ob.fontCss(E.o, E.o.s * k), lineHeight: String(ob.LINE), color: E.o.c,
    });
    this.fitTextArea();
    const bar = $('.txbar', this.root);
    const bh = bar.offsetHeight || 52;
    let top = this.vr.top + v.y - bh - 12;
    if (top < this.vr.top + 4) top = this.vr.top + v.y + ta.offsetHeight + 8;
    bar.style.top = Math.max(4, top) + 'px';
    bar.style.left = Math.max(6, Math.min(window.innerWidth - bar.offsetWidth - 6, this.vr.left + v.x)) + 'px';
  }
  fitTextArea() {
    const ta = this.txArea;
    ta.style.height = 'auto';
    ta.style.height = Math.max(ta.scrollHeight, (this.tedit ? this.tedit.o.s * this.scale * ob.LINE : 20) + 8) + 'px';
  }
  textStyle(ch) {
    const E = this.tedit;
    if (!E) return;
    Object.assign(E.o, ch);
    const cfg = this.S.tools.text;
    if (ch.font) cfg.font = ch.font;
    if (ch.b !== undefined) cfg.bold = ch.b;
    if (ch.c) cfg.c = ch.c;
    if (ch.s) cfg.w = ch.s;
    saveSettings();
    this.refreshTextBar();
    this.placeTextEditor();
    this.refreshTools();
  }
  commitText(remove = false) {
    const E = this.tedit;
    if (!E) return;
    this.tedit = null;
    this.txEl.hidden = true;
    this.txArea.blur();
    const text = this.txArea.value.replace(/\s+$/, '');
    const list = this.objsOf(E.pid);
    let arr;
    if (remove || !text.trim()) arr = list.filter((o) => o.id !== E.o.id);
    else {
      const o = { ...E.o, text };
      delete o._h;
      arr = E.isNew ? list.concat([o]) : list.map((x) => (x.id === o.id ? o : x));
    }
    const changed = JSON.stringify(arr.map(({ _h, ...r }) => r)) !== JSON.stringify(E.before.map(({ _h, ...r }) => r));
    if (changed) { this.setObjs(E.pid, arr); this.pushOp([{ pid: E.pid, ob: E.before, oa: arr.slice() }]); }
    else this.renderObjs(this.pageOf(E.pid));
  }
  onTextBar(b) {
    const E = this.tedit;
    if (!E) return;
    const x = b.dataset.x;
    if (x === 'done') this.commitText();
    else if (x === 'del') this.commitText(true);
    else if (x === 'bold') this.textStyle({ b: !E.o.b });
    else if (x === 'bigger') this.textStyle({ s: Math.min(120, Math.round(E.o.s * 1.15 + 0.5)) });
    else if (x === 'smaller') this.textStyle({ s: Math.max(6, Math.round(E.o.s / 1.15)) });
    else if (x === 'c') this.textStyle({ c: b.dataset.c });
    else if (x === 'morec') this.colorPick(b, E.o.c, (c) => this.textStyle({ c }), 'text');
    if (this.tedit) setTimeout(() => this.txArea.focus({ preventScroll: true }), 0);
  }

  // ---------- pictures ----------
  async insertImages(files) {
    const imgs = [...files].filter((f) => f && (!f.type || f.type.startsWith('image/')));
    if (!imgs.length) return;
    const i = this.curPage();
    const p = this.note.pages[i];
    const vc = this.toPage(i, this.vw / 2, this.vh / 2);
    const nobs = [];
    let off = 0;
    for (const f of imgs) {
      try {
        const r = await ob.prepareImage(f);
        const fid = ink.uid();
        await store.put('files', r.buf, fid);
        const w = Math.min(p.w * 0.6, r.w * 0.75, (p.h * 0.45 * r.w) / r.h), hh = (w * r.h) / r.w;
        const x = Math.max(6, Math.min(p.w - w - 6, vc.x - w / 2 + off)), y = Math.max(6, Math.min(p.h - hh - 6, vc.y - hh / 2 + off));
        nobs.push({ id: ink.uid(), t: 'im', x, y, w, h: hh, f: fid, mime: r.mime });
        off += 18;
      } catch (e) { toast(t('ছবিটা খোলা যায়নি')); }
    }
    if (!nobs.length) return;
    this.changeObjs(p.id, this.objsOf(p.id).concat(nobs));
    this.setTool('lasso');
    this.setSel(p.id, [], nobs.map((o) => o.id));
    toast(t('ছবি যোগ হয়েছে। টেনে সরান, কোণার বিন্দু টেনে বড়-ছোট করুন।'));
  }
  async pasteFromClipboard() {
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('no');
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find((ty) => ty.startsWith('image/'));
        if (type) { const blob = await it.getType(type); await this.insertImages([new File([blob], 'image', { type })]); return; }
      }
      for (const it of items) {
        if (it.types.includes('text/plain')) {
          const txt = await (await it.getType('text/plain')).text();
          if (txt.trim()) { this.addTextAtCenter(txt); return; }
        }
      }
      toast(t('ক্লিপবোর্ডে কোনো ছবি নেই। ছবিতে চেপে ধরে Copy করে আবার চেষ্টা করুন।'), 4000);
    } catch (e) {
      toast(t('পেস্ট করা গেল না। ছবিটা টেনে এনে এখানে ছেড়ে দিন, অথবা Photos এ সেভ করে "ছবি" থেকে আনুন।'), 5000);
    }
  }
  addTextAtCenter(text) {
    const i = this.curPage();
    const p = this.note.pages[i];
    const vc = this.toPage(i, this.vw / 2, this.vh / 2);
    const cfg = this.S.tools.text;
    const w = p.w * 0.6;
    const o = { id: ink.uid(), t: 'tx', x: Math.max(6, vc.x - w / 2), y: Math.max(6, vc.y), w, text: text.slice(0, 20000), font: cfg.font, s: cfg.w, c: safeColor(cfg.c), b: !!cfg.bold };
    this.changeObjs(p.id, this.objsOf(p.id).concat([o]));
  }
  onPaste(e) {
    if (this.ro) return;
    if (Editor.active !== this) return; // with two notes open, paste goes to the one last touched
    if (e.target && e.target.closest && e.target.closest('input,textarea')) return;
    const files = [...((e.clipboardData && e.clipboardData.files) || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); this.insertImages(files); return; }
    const txt = e.clipboardData && e.clipboardData.getData('text/plain');
    if (txt && txt.trim()) { e.preventDefault(); this.addTextAtCenter(txt); }
  }
  webImageDialog(listen) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const box = h(`<form class="websrch"><h3>${t('ছবি খুঁজুন')}</h3>
      <p class="muted small">${t('কী ছবি লাগবে লিখুন বা বলুন। Google Images খুলবে; পছন্দের ছবিতে চেপে ধরে "Copy" দিন, তারপর এখানে ফিরে "পেস্ট" চাপুন। অথবা Split View তে ছবিটা টেনে এনে নোটে ছেড়ে দিন।')}</p>
      <div class="srow"><input class="inp" name="q" placeholder="${t('যেমন: heart diagram')}" autocomplete="off">
      ${SR ? `<button type="button" class="ib mic" aria-label="${t('কথা বলে খুঁজুন')}">${icon('mic')}</button>` : ''}</div>
      <p class="muted small vstat" hidden></p>
      <div class="mrow"><button type="button" class="btn ghost" data-v="paste">${icon('paste')}<span>${t('কপি করা ছবি পেস্ট')}</span></button><button class="btn primary">${icon('globe')}<span>${t('Google Images এ খুঁজুন')}</span></button></div></form>`);
    const close = custom(box);
    const inp = $('input', box), vstat = $('.vstat', box);
    const go = () => {
      const q = inp.value.trim();
      if (!q) { inp.focus(); return; }
      window.open('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q), '_blank', 'noopener');
    };
    box.addEventListener('submit', (e) => { e.preventDefault(); go(); });
    $('[data-v="paste"]', box).onclick = () => { close(); this.pasteFromClipboard(); };
    const listenNow = () => {
      try {
        const rec = new SR();
        rec.lang = lang() === 'en' ? 'en-US' : 'bn-BD';
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        vstat.hidden = false; vstat.textContent = t('শুনছি… বলুন কী ছবি লাগবে');
        rec.onresult = (ev) => { inp.value = [...ev.results].map((r) => r[0].transcript).join(' '); };
        rec.onerror = () => { vstat.textContent = t('ভয়েস চালু হয়নি। কিবোর্ডের মাইক বোতাম চেপে বলুন।'); };
        rec.onend = () => { if (inp.value.trim()) { vstat.textContent = t('খুঁজছি: {0}', inp.value.trim()); go(); } };
        rec.start();
      } catch (e) { vstat.hidden = false; vstat.textContent = t('ভয়েস চালু হয়নি। কিবোর্ডের মাইক বোতাম চেপে বলুন।'); }
    };
    const mic = $('.mic', box);
    if (mic) mic.onclick = listenNow;
    if (listen && SR) setTimeout(listenNow, 250); else setTimeout(() => inp.focus(), 80);
  }
  insertMenu(btn) {
    sheet(t('যোগ করুন'), [
      { label: t('ছবি (Photos / Files)'), icon: 'image', on: () => $('.pick-img', this.root).click() },
      { label: t('ক্যামেরা দিয়ে ছবি'), icon: 'camera', on: () => $('.pick-cam', this.root).click() },
      { label: t('কথা বলে ছবি খুঁজুন'), icon: 'mic', hint: t('ব্রাউজারে Google Images খুলবে'), on: () => this.webImageDialog(true) },
      { label: t('লিখে ছবি খুঁজুন'), icon: 'globe', on: () => this.webImageDialog(false) },
      { label: t('কপি করা ছবি পেস্ট'), icon: 'paste', on: () => this.pasteFromClipboard() },
      { label: t('নতুন পেজ (এই পেজের পরে)'), icon: 'paper', hint: t('খালি, লাইন, গ্রিড, টেমপ্লেট, PDF বা ছবি'), on: () => this.newPageMenu() },
      { label: t('টেক্সট বক্স'), icon: 'text', hint: t('পেজে ট্যাপ করে টাইপ করুন'), on: () => { this.setTool('text'); toast(t('পেজের যেখানে লেখা চান সেখানে ট্যাপ করুন')); } },
      { label: t('অন্য নোটের লিংক'), icon: 'link', hint: t('ট্যাপ করলে ওই নোটের পেজে যাবে'), on: () => study.linkPicker(this) },
    ]);
  }

  // ---------- writing zoom box: write big at the bottom, it lands small on the page ----------
  toggleZoom(force) {
    const want = force === undefined ? !this.zb : force;
    const pane = $('.zpane', this.root);
    if (!want) {
      if (!this.zb) return;
      if (this.zb.tg) this.zb.tg.remove();
      this.zb.offs.forEach((f) => f());
      this.zb = null;
      pane.hidden = true;
      $('.zbb', this.root).classList.remove('on'); this.root.firstElementChild.classList.remove('zon');
      this.reMeasure();
      return;
    }
    if (this.zb) return;
    pane.hidden = false;
    this.reMeasure();
    const i = this.curPage(), p = this.note.pages[i];
    const area = $('.zarea', pane);
    const Z = this.zb = { i, x: 0, y: 0, w: Math.min(p.w * 0.42, 240), area, live: $('.zlive', pane), bg: $('.zbg', pane), svg: $('.zsvg', pane), offs: [] };
    Z.lctx = Z.live.getContext('2d');
    // start at the left margin, at the height now in the middle of the screen
    const q = this.toPage(i, this.vw / 2, this.vh * 0.45);
    Z.x = Math.max(8, p.w * 0.06);
    Z.y = Math.max(8, Math.min(p.h - 40, q.y));
    this.zSize();
    Z.tg = h(`<div class="ztarget"></div>`);
    Z.tg.addEventListener('pointerdown', (e) => this.zDragTarget(e));
    const on = (ev, fn) => { area.addEventListener(ev, fn); Z.offs.push(() => area.removeEventListener(ev, fn)); };
    on('pointerdown', (e) => this.zDown(e));
    on('pointermove', (e) => { if (this.d && this.d.zb && this.d.id === e.pointerId) { if (lifted(e) || this.inAir(e)) { this.endTool(false); this.zClearLive(); } else this.moveTool(e); } });
    on('pointerup', (e) => { if (this.d && this.d.zb && this.d.id === e.pointerId) { this.endTool(false); this.zClearLive(); } });
    on('pointercancel', (e) => { if (this.d && this.d.zb && this.d.id === e.pointerId) { this.endTool(true); this.zClearLive(); } });
    const stop = (e) => { if (e.cancelable) e.preventDefault(); };
    on('touchstart', stop); on('touchmove', stop);
    $('.zbb', this.root).classList.add('on'); this.root.firstElementChild.classList.add('zon');
    this.zPlace();
    toast(t('নিচের বড় ঘরে লিখুন, লেখা পেজের নীল বাক্সে ছোট হয়ে বসবে। ডান দিকের দাগে পৌঁছালে বাক্স নিজে সরে যাবে।'), 4500);
  }
  reMeasure() { const a = this.anchor(); this.measure(); this.layout(); this.restoreAnchor(a); this.applyScroll(true); }
  zSize() {
    const Z = this.zb, r = Z.area.getBoundingClientRect(), p = this.note.pages[Z.i];
    Z.aw = Math.max(1, r.width); Z.ah = Math.max(1, r.height);
    Z.w = Math.max(60, Math.min(p.w - 8, Z.w));
    Z.mag = Z.aw / Z.w;
    Z.h = Z.ah / Z.mag;
    Z.x = Math.max(0, Math.min(p.w - Z.w, Z.x));
    Z.y = Math.max(0, Math.min(p.h - Z.h, Z.y));
    for (const cv of [Z.live, Z.bg]) { cv.width = Math.round(Z.aw * this.dpr); cv.height = Math.round(Z.ah * this.dpr); }
  }
  zmap(ev) {
    const Z = this.zb, r = Z.area.getBoundingClientRect();
    return { x: Z.x + (ev.clientX - r.left) / Z.mag, y: Z.y + (ev.clientY - r.top) / Z.mag };
  }
  zPlace() {
    const Z = this.zb;
    if (!Z) return;
    const el = this.els[Z.i];
    if (el && el._b && Z.tg.parentNode !== el) el.append(Z.tg);
    const k = this.scale;
    Object.assign(Z.tg.style, { left: Z.x * k + 'px', top: Z.y * k + 'px', width: Z.w * k + 'px', height: Z.h * k + 'px' });
    this.zRender();
  }
  zRender() {
    const Z = this.zb, p = this.note.pages[Z.i];
    if (!p) return;
    Z.svg.setAttribute('viewBox', `${Z.x} ${Z.y} ${Z.w} ${Z.h}`);
    let hl = '', ik = '';
    for (const s of this.inkOf(p.id)) { const b = ink.bbox(s); if (b[2] < Z.x || b[0] > Z.x + Z.w || b[3] < Z.y || b[1] > Z.y + Z.h) continue; if (s.t === 'hl') hl += this.pathHTML(s); else ik += this.pathHTML(s); }
    $('.zhl', Z.svg).innerHTML = hl; $('.zik', Z.svg).innerHTML = ik;
    // background: the PDF page or the paper, so you see where you write
    const c = Z.bg.getContext('2d'), dk = this.dpr * Z.mag;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = p.k === 'b' ? this.paperColor() : '#fff';
    c.fillRect(0, 0, Z.bg.width, Z.bg.height);
    const el = this.els[Z.i];
    const src = el && el._b && (p.k === 'p' ? $('.pcv', el) : p.k === 'i' ? $('.pimg', el) : null);
    if (src && (src.width || src.naturalWidth)) {
      const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight, kx = sw / p.w, ky = sh / p.h;
      try { c.drawImage(src, Z.x * kx, Z.y * ky, Z.w * kx, Z.h * ky, 0, 0, Z.bg.width, Z.bg.height); } catch (e) {}
    } else if (p.k === 'b') {
      c.setTransform(dk, 0, 0, dk, -Z.x * dk, -Z.y * dk);
      const st = this.pageStyle(p);
      if (paper.isTemplate(st)) paper.drawTemplate(c, st, p.w, p.h, 1);
      else if (st !== 'blank') io.drawPaperCanvas(c, p.w, p.h, st, this.paperColor(), 1);
    }
  }
  zClearLive() { const Z = this.zb; if (Z) { Z.lctx.setTransform(1, 0, 0, 1, 0, 0); Z.lctx.clearRect(0, 0, Z.live.width, Z.live.height); } }
  zDown(e) {
    e.preventDefault();
    const Z = this.zb;
    if (!Z || this.d) return;
    if (e.pointerType === 'touch' && !fingerWrites(this.S)) return; // fingers rest; the pen writes
    if (!PEN_TOOLS.includes(this.tool)) this.setTool('pen');
    try { Z.area.setPointerCapture(e.pointerId); } catch (er) {}
    this.lastInput = performance.now();
    const cfg = this.S.tools[this.tool];
    const ptype = e.pointerType;
    const now = performance.now();
    this.d = {
      kind: 'ink', zb: true, id: e.pointerId, ptype, t0: now, page: Z.i, t: this.tool, c: safeColor(cfg.c), w: cfg.w,
      pts: [], raw: [], sim: ptype !== 'pen' || this.S.pressure === 'speed' || this.S.noPressure, n: 0, pmin: 9, pmax: -9,
      decided: ptype !== 'pen' || this.S.pressure === 'speed', np: 0, hx: e.clientX, hy: e.clientY, ht: now, shape: null, pred: null, rs: null,
    };
    this.addPts(e);
    this.loop();
  }
  zAfterStroke(s) {
    const Z = this.zb;
    if (!Z) return;
    const b = ink.bbox(s);
    if (b[2] - Z.x > Z.w * 0.8) this.zoomAction('right'); // reached the right edge: move on
    else this.zRender();
  }
  zoomAction(a) {
    const Z = this.zb;
    if (!Z) return;
    const p = this.note.pages[Z.i];
    if (a === 'close') { this.toggleZoom(false); return; }
    if (a === 'right') {
      if (Z.x + Z.w >= p.w - 4) { this.zoomAction('nl'); return; }
      Z.x = Math.min(p.w - Z.w, Z.x + Z.w * 0.6);
    } else if (a === 'left') Z.x = Math.max(0, Z.x - Z.w * 0.6);
    else if (a === 'nl') {
      Z.x = Math.max(8, p.w * 0.06);
      Z.y += Z.h * 0.9;
      if (Z.y + Z.h > p.h) {
        if (Z.i < this.note.pages.length - 1) { Z.i++; Z.y = 30; if (Z.tg) Z.tg.remove(); }
        else Z.y = p.h - Z.h;
      }
    } else if (a === 'in') Z.w = Z.w / 1.25;
    else if (a === 'out') Z.w = Z.w * 1.25;
    this.zSize();
    this.zPlace();
    // keep the blue box in sight
    const top = this.tops[Z.i] + Z.y * this.scale, bot = top + Z.h * this.scale;
    if (top < this.sy + 20 || bot > this.sy + this.vh - 20) { this.sy = top - this.vh * 0.35; this.applyScroll(); }
  }
  zDragTarget(e) {
    e.preventDefault(); e.stopPropagation();
    const Z = this.zb, x0 = e.clientX, y0 = e.clientY, sx = Z.x, sy = Z.y, k = this.scale;
    const mv = (ev) => {
      const p = this.note.pages[Z.i];
      Z.x = Math.max(0, Math.min(p.w - Z.w, sx + (ev.clientX - x0) / k));
      Z.y = Math.max(0, Math.min(p.h - Z.h, sy + (ev.clientY - y0) / k));
      this.zPlace();
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }

  // ---------- favourite pens ----------
  isFav(f) { const c = this.S.tools[f.t]; return this.tool === f.t && c && c.c === f.c && Math.abs(c.w - f.w) < 0.01; }
  addFav() {
    const c = this.S.tools[this.tool];
    if (!c) return;
    const f = { t: this.tool, c: c.c, w: c.w };
    this.S.favs = [f, ...(this.S.favs || []).filter((x) => !(x.t === f.t && x.c === f.c && Math.abs(x.w - f.w) < 0.01))].slice(0, 8);
    saveSettings(); this.refreshTools();
    toast(t('প্রিয় কলমে রাখা হয়েছে। টুলবারে এক ট্যাপে বেছে নিন।'));
  }
  useFav(j, btn) {
    const f = (this.S.favs || [])[j];
    if (!f) return;
    if (this.isFav(f)) {
      const box = h(`<div class="popc"><button class="btn ghost wide danger" data-x>${icon('trash')}<span>${t('প্রিয় থেকে সরান')}</span></button></div>`);
      const close = popover(btn, box);
      $('[data-x]', box).onclick = () => { this.S.favs.splice(j, 1); saveSettings(); this.refreshTools(); close(); };
      return;
    }
    const c = this.S.tools[f.t];
    if (!c) return;
    c.c = f.c; c.w = f.w;
    saveSettings();
    this.setTool(f.t);
  }

  // ---------- lecture recording ----------
  async recMenu(btn) {
    if (this.rec) { this.stopRec(); return; }
    const recs = this.note.recs || [];
    if (!recs.length) { this.startRec(); return; }
    sheet(t('লেকচার রেকর্ড'), [
      { label: t('নতুন রেকর্ডিং শুরু'), icon: 'mic', on: () => this.startRec() },
      '-',
      ...recs.map((r) => ({ label: r.name || t('রেকর্ডিং'), icon: 'play', hint: fmtDur(r.dur) + ' · ' + shortDateTime(r.at), on: () => this.openPlayer(r) })),
    ]);
  }
  async startRec() {
    if (this.rec) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { toast(t('এই ডিভাইসে রেকর্ড করা যাচ্ছে না')); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { toast(t('মাইক্রোফোনের অনুমতি পাওয়া যায়নি। অনুমতি দিয়ে আবার চেষ্টা করুন।'), 5000); return; }
    if (this.player) this.closePlayer();
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
    let mr;
    try { mr = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 }); }
    catch (e) { mr = new MediaRecorder(stream); }
    const n = (this.note.recs || []).length + 1;
    const R = this.rec = { id: ink.uid(), fid: ink.uid(), t0: performance.now(), base: 0, mr, stream, chunks: [], mime: (mr.mimeType || mime || 'audio/mp4').split(';')[0], name: t('রেকর্ডিং {0}', bn(n)), at: Date.now() };
    mr.ondataavailable = (e) => { if (e.data && e.data.size) R.chunks.push(e.data); };
    mr.start(1000);
    R.saveI = setInterval(() => this.saveRec(R), 30000); // keep what is recorded so far, in case the app is closed
    try { if (navigator.wakeLock) R.wake = await navigator.wakeLock.request('screen'); } catch (e) {}
    const bar = $('.recbar', this.root);
    bar.hidden = false;
    R.tick = setInterval(() => { $('.rtm', bar).textContent = fmtDur(performance.now() - R.t0); }, 500);
    this.refreshTools();
    toast(t('রেকর্ড হচ্ছে। এখন যা লিখবেন, পরে সেই লেখায় ট্যাপ করলে ওই সময়ের কথা শোনা যাবে।'), 4000);
  }
  async saveRec(R) {
    if (!R.chunks.length) return;
    const blob = new Blob(R.chunks, { type: R.mime });
    await store.put('files', await blob.arrayBuffer(), R.fid);
    const entry = { id: R.id, f: R.fid, mime: R.mime, dur: Math.round(performance.now() - R.t0), at: R.at, name: R.name };
    const recs = (this.note.recs || []).filter((r) => r.id !== R.id);
    this.note.recs = [...recs, entry];
    this.metaDirty = true;
    await this.flush();
  }
  async stopRec() {
    const R = this.rec;
    if (!R) return;
    this.rec = null;
    clearInterval(R.saveI); clearInterval(R.tick);
    await new Promise((res) => { R.mr.onstop = res; try { R.mr.stop(); } catch (e) { res(); } setTimeout(res, 3000); });
    R.stream.getTracks().forEach((tr) => tr.stop());
    try { if (R.wake) R.wake.release(); } catch (e) {}
    $('.recbar', this.root).hidden = true;
    this.refreshTools();
    await this.saveRec(R);
    if (this.closed) return;
    toast(t('রেকর্ডিং সেভ হয়েছে ({0})', fmtDur(performance.now() - R.t0)));
    if (this.S.recDrive === undefined) {
      const yes = await ask({ title: t('রেকর্ডিং কোথায় রাখবেন?'), message: t('Google Drive এ রাখলে অন্য ডিভাইস থেকেও শোনা যাবে, তবে আপনার Drive এর জায়গা লাগবে (প্রতি ঘণ্টায় প্রায় ৩০ MB)। না চাইলে রেকর্ডিং শুধু এই ডিভাইসে থাকবে। পরে "আরো" মেনু থেকে বদলাতে পারবেন।'), ok: t('Drive এ রাখুন'), cancel: t('শুধু এই ডিভাইসে') });
      this.S.recDrive = !!yes; saveSettings();
      window.dispatchEvent(new Event('cn-local-change'));
    }
  }
  async openPlayer(r) {
    if (this.player) this.closePlayer();
    const buf = await store.get('files', r.f);
    if (!buf) { toast(t('এই রেকর্ডিংটা এই ডিভাইসে নেই। যে ডিভাইসে রেকর্ড করা হয়েছে সেখানে আছে।'), 5000); return; }
    const url = URL.createObjectURL(new Blob([buf], { type: r.mime }));
    const audio = new Audio(url);
    audio.preload = 'auto';
    const el = $('.player', this.root);
    const P = this.player = { r, audio, url, el, rate: 1 };
    el.hidden = false;
    const rng = $('input', el);
    const upd = () => {
      const dur = (isFinite(audio.duration) && audio.duration) || r.dur / 1000 || 1;
      rng.value = Math.round((audio.currentTime / dur) * 1000);
      $('.ptm', el).textContent = fmtDur(audio.currentTime * 1000) + ' / ' + fmtDur(dur * 1000);
      $('[data-p="play"]', el).innerHTML = icon(audio.paused ? 'play' : 'pause');
      this.markFuture(audio.currentTime * 1000);
    };
    P.upd = upd;
    for (const ev of ['timeupdate', 'play', 'pause', 'loadedmetadata', 'ended']) audio.addEventListener(ev, upd);
    rng.oninput = () => { const dur = (isFinite(audio.duration) && audio.duration) || r.dur / 1000; audio.currentTime = (rng.value / 1000) * dur; upd(); };
    upd();
    try { await audio.play(); } catch (e) {}
    toast(t('লেখায় ট্যাপ করলে ওই সময়ের অডিও বাজবে। হালকা লেখাগুলো এখনো আসেনি।'), 3500);
  }
  closePlayer() {
    const P = this.player;
    if (!P) return;
    this.player = null;
    P.audio.pause();
    URL.revokeObjectURL(P.url);
    P.el.hidden = true;
    this.markFuture(null);
  }
  // fade the writing that comes later in the recording than the current moment
  markFuture(ms) {
    const next = new Set();
    if (ms !== null && this.player) {
      const id = this.player.r.id;
      for (const arr of this.ink.values()) for (const s of arr) if (s.a && s.a[0] === id && s.a[1] > ms) next.add(s.id);
    }
    const changed = [];
    for (const x of this.fut) if (!next.has(x)) changed.push([x, false]);
    for (const x of next) if (!this.fut.has(x)) changed.push([x, true]);
    this.fut = next;
    if (!changed.length) return;
    for (const [id, on] of changed) this.pagesEl.querySelectorAll(`path[data-id="${id}"]`).forEach((pe) => pe.classList.toggle('fut', on));
  }
  seekAtPage(i, x, y) {
    const pid = this.note.pages[i].id;
    const recs = this.note.recs || [];
    let best = null, bd = 28 / this.scale;
    for (const s of this.inkOf(pid)) {
      if (!s.a || !recs.some((r) => r.id === s.a[0])) continue;
      const b = ink.bbox(s);
      const dx = Math.max(b[0] - x, 0, x - b[2]), dy = Math.max(b[1] - y, 0, y - b[3]);
      const dd = Math.hypot(dx, dy);
      if (dd < bd) { bd = dd; best = s; }
    }
    if (!best) return;
    const go = () => { const P = this.player; P.audio.currentTime = Math.max(0, (best.a[1] - 2000) / 1000); P.audio.play().catch(() => {}); P.upd(); };
    if (!this.player || this.player.r.id !== best.a[0]) this.openPlayer(recs.find((r) => r.id === best.a[0])).then(() => this.player && go());
    else go();
  }
  playerAction(a, btn) {
    const P = this.player;
    if (!P) return;
    const au = P.audio;
    if (a === 'play') au.paused ? au.play().catch(() => {}) : au.pause();
    else if (a === 'back') au.currentTime = Math.max(0, au.currentTime - 10);
    else if (a === 'fwd') au.currentTime = au.currentTime + 10;
    else if (a === 'speed') { P.rate = P.rate >= 2 ? 1 : P.rate + 0.25; au.playbackRate = P.rate; btn.textContent = bn(P.rate) + '×'; }
    else if (a === 'close') this.closePlayer();
    else if (a === 'more') {
      const r = P.r;
      sheet(r.name || t('রেকর্ডিং'), [
        { label: t('অডিও শেয়ার / সেভ'), icon: 'share', on: async () => { const b = await store.get('files', r.f); if (b) io.deliver(new Blob([b], { type: r.mime }), io.fileName(this.note.title + ' - ' + (r.name || 'audio')) + (r.mime.includes('webm') ? '.webm' : '.m4a'), r.mime); } },
        { label: t('নাম বদলান'), icon: 'edit', on: async () => { const nt = await promptText({ title: t('রেকর্ডিংয়ের নাম'), value: r.name || '' }); if (nt) { r.name = nt.slice(0, 80); this.metaDirty = true; this.saveSoon(); } } },
        { label: this.S.recDrive ? t('রেকর্ডিং Drive এ রাখা: চালু') : t('রেকর্ডিং Drive এ রাখা: বন্ধ'), icon: 'cloud', hint: t('বন্ধ থাকলে শুধু এই ডিভাইসে থাকে'), on: () => { this.S.recDrive = !this.S.recDrive; saveSettings(); window.dispatchEvent(new Event('cn-local-change')); toast(this.S.recDrive ? t('রেকর্ডিং এখন Drive এও যাবে') : t('রেকর্ডিং এখন শুধু এই ডিভাইসে থাকবে')); } },
        '-',
        { label: t('রেকর্ডিং মুছুন'), icon: 'trash', danger: true, on: async () => {
          if (!(await ask({ title: t('রেকর্ডিংটা মুছবেন?'), message: t('লেখা থাকবে, শুধু অডিও মুছে যাবে।'), ok: t('মুছুন'), danger: true }))) return;
          this.closePlayer();
          this.note.recs = (this.note.recs || []).filter((x) => x.id !== r.id);
          await store.del('files', r.f);
          this.metaDirty = true; this.saveSoon();
        } },
      ]);
    }
  }

  // ---------- stroke store ----------
  add(pid, arr) {
    if (!arr.length) return;
    this.inkOf(pid).push(...arr);
    const el = this.elOf(pid);
    if (el && el._b) {
      for (const s of arr) {
        const g = s.lo ? $(s.t === 'hl' ? '.hl0' : '.ik0', el) : s.t === 'hl' ? el._hl : el._ik;
        g.insertAdjacentHTML('beforeend', this.pathHTML(s));
      }
    }
    this.dirty(pid);
  }
  remove(pid, ids) {
    if (!ids.length) return;
    const set = new Set(ids);
    this.ink.set(pid, this.inkOf(pid).filter((s) => !set.has(s.id)));
    const el = this.elOf(pid);
    if (el && el._b) for (const id of ids) $$(`path[data-id="${id}"]`, el).forEach((pe) => pe.remove());
    this.dirty(pid);
  }
  pushOp(op) {
    if (!op || !op.length) return;
    this.undoS.push(op);
    if (this.undoS.length > 200) this.undoS.shift();
    this.redoS = [];
    this.refreshUndo();
  }
  undo() {
    if (this.ro) return;
    if (this.tedit) this.commitText();
    const op = this.undoS.pop();
    if (!op) return;
    this.clearSel();
    for (const c of op.slice().reverse()) {
      if (!this.byId.has(c.pid)) continue;
      if (c.ob) { this.setObjs(c.pid, c.ob.slice()); continue; }
      this.remove(c.pid, c.added.map((s) => s.id)); this.add(c.pid, c.removed);
    }
    this.redoS.push(op);
    this.refreshUndo();
  }
  redo() {
    if (this.ro) return;
    if (this.tedit) this.commitText();
    const op = this.redoS.pop();
    if (!op) return;
    this.clearSel();
    for (const c of op) {
      if (!this.byId.has(c.pid)) continue;
      if (c.oa) { this.setObjs(c.pid, c.oa.slice()); continue; }
      this.remove(c.pid, c.removed.map((s) => s.id)); this.add(c.pid, c.added);
    }
    this.undoS.push(op);
    this.refreshUndo();
  }
  refreshUndo() {
    $$('[data-a="undo"]', this.root).forEach((b) => { b.disabled = !this.undoS.length; });
    $$('[data-a="redo"]', this.root).forEach((b) => { b.disabled = !this.redoS.length; });
  }

  // ---------- saving ----------
  dirty(pid) { this.dirtyP.add(pid); this.saveSoon(); }
  // Save 0.6 s after the pen pauses, and never later than 3 s after the first unsaved stroke,
  // so even non-stop writing is on the device within a few seconds.
  saveSoon() {
    const now = performance.now();
    if (!this.dirtySince) this.dirtySince = now;
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => this.flush(), Math.max(0, Math.min(600, this.dirtySince + 3000 - now)));
  }
  async flush() {
    clearTimeout(this.saveT);
    this.dirtySince = 0;
    if (!this.dirtyP.size && !this.metaDirty) return;
    const pids = [...this.dirtyP];
    this.dirtyP.clear();
    this.metaDirty = false;
    try {
      await store.putInk(this.note.id, pids.map((pid) => [pid, this.inkOf(pid).map(ink.strip)]));
      this.note.updated = Date.now();
      this.note.lastPage = this.curPage();
      this.note._m = await store.put('notes', this.cleanNoteForSave());
      this.savedAny = true;
      this.saveFails = 0;
    } catch (e) {
      pids.forEach((p) => this.dirtyP.add(p));
      this.metaDirty = true;
      // try again by itself (storage can be busy for a moment); tell the user only if it keeps failing
      this.saveFails = (this.saveFails || 0) + 1;
      if (this.saveFails >= 2) toast(t('সেভ করতে সমস্যা হয়েছে। আইপ্যাডে জায়গা আছে কি না দেখুন।'), 5000);
      if (!this.closed) { clearTimeout(this.saveT); this.saveT = setTimeout(() => this.flush(), Math.min(15000, 2000 * this.saveFails)); }
    }
  }
  cleanNoteForSave() {
    return { ...this.note, pages: this.note.pages.map((p) => (p.objs && p.objs.length ? { ...p, objs: p.objs.map(({ _h, ...r }) => r) } : { ...p, objs: [] })) };
  }

  // ---------- toolbar ----------
  setTool(k) {
    if (this.tool !== k) this.clearSel();
    if (this.tedit && k !== 'text') this.commitText();
    this.tool = k;
    this.S.lastTool = k;
    if (COLOR_TOOLS.includes(k)) this.S.lastPen = k;
    saveSettings();
    this.refreshTools();
    if (k === 'hl' && this.S.tools.hl.auto) this.vis();
  }
  useTape() {
    const hide = this.S.toolHide || [];
    if (hide.includes('tape')) { this.S.toolHide = hide.filter((k) => k !== 'tape'); saveSettings(); this.renderDock(); }
    if (this.dock && this.dock.hidden) this.dock.hidden = false;
    this.setTool('tape');
    const b = $('.tl[data-tool="tape"]', this.root);
    if (b) { b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); setTimeout(() => b.classList.remove('pulse'), 4200); }
    toast(t('স্টাডি টেপ চালু হলো (টুলবারে জ্বলজ্বল করা চিহ্নটা)। যে লেবেল বা উত্তর লুকাবেন, তার ওপর কলম বা আঙুল টেনে দিন।'), 6000);
  }
  refreshTools() {
    $$('.tl', this.root).forEach((b) => {
      const k = b.dataset.tool;
      b.classList.toggle('on', k === this.tool);
      const cfg = this.S.tools[k];
      if (cfg && cfg.c) b.querySelector('i').style.background = safeColor(cfg.c);
    });
    const shp = this.S.tools.shape.kind || 'line';
    const sb = $('.tl[data-tool="shape"]', this.root);
    if (sb) sb.firstElementChild.outerHTML = icon(shp);
    const cfg = this.S.tools[this.tool];
    const sws = $('.sws', this.root), szs = $('.szs', this.root);
    if (COLOR_TOOLS.includes(this.tool)) {
      sws.innerHTML = cfg.sw.map((c, j) => `<button class="sw ${c === cfg.c ? 'on' : ''}" style="--c:${safeColor(c)}" data-sw="${j}" aria-label="${t('রং')} ${j + 1}"></button>`).join('');
    } else sws.innerHTML = '';
    if (this.tool !== 'lasso' && this.tool !== 'laser') {
      const mx = Math.max(...cfg.sz);
      szs.innerHTML = cfg.sz.map((w, j) => `<button class="sz ${Math.abs(w - cfg.w) < 0.01 ? 'on' : ''}" data-sz="${j}" aria-label="${t('সাইজ')} ${j + 1}"><i style="--d:${(5 + (w / mx) * 13).toFixed(1)}px"></i></button>`).join('');
    } else szs.innerHTML = '';
    $('.fm', this.root).classList.toggle('on', fingerWrites(this.S));
    const favs = this.S.favs || [];
    $('.favs', this.root).innerHTML = favs.map((f, j) => `<button class="fv ${this.isFav(f) ? 'on' : ''}" data-fv="${j}" style="--c:${safeColor(f.c)}" title="${esc(TOOL_NAMES()[f.t] || '')}">${icon(TOOL_ICON[f.t] || 'pen')}<i style="--d:${Math.min(12, 4 + f.w * (f.t === 'hl' ? 0.4 : 1.6)).toFixed(1)}px"></i></button>`).join('');
    $$('.recb', this.root).forEach((x) => x.classList.toggle('on', !!this.rec));
    const tc = this.S.tools[this.tool];
    this.dball.innerHTML = icon(this.tool === 'shape' ? shp : TOOL_ICON[this.tool]);
    this.dball.style.setProperty('--c', tc && tc.c ? safeColor(tc.c) : 'var(--acc)');
    this.refreshPaste();
    this.fitDock();
  }

  onClick(e) {
    const b = e.target.closest('button');
    if (!b || !this.root.contains(b)) return;
    if (b.closest('.txbar')) { this.onTextBar(b); return; }
    if (b._lp) { b._lp = false; return; }
    if (b.dataset.tool) {
      const k = b.dataset.tool;
      if (k === this.tool) this.toolPop(b, k); else this.setTool(k);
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
    if (b.dataset.r === 'stop') { this.stopRec(); return; }
    if (b.dataset.p) { this.playerAction(b.dataset.p, b); return; }
    if (b.dataset.z) { this.zoomAction(b.dataset.z); return; }
    if (b.dataset.fv !== undefined) { this.useFav(+b.dataset.fv, b); return; }
    if (b.classList.contains('pastechip')) { this.paste(); return; }
    if (b.classList.contains('stchip')) {
      const tg = this.stChip._t;
      this.hideStraightChip();
      if (tg) this.straightenIds(tg.pid, new Set([tg.id]));
      return;
    }
    const a = b.dataset.a;
    if (b.dataset.ts) { this.tsAction(b.dataset.ts, b); return; }
    if (this.ro && !['back', 'pages', 'pclose', 'find', 'focus', 'renew', 'study', 'tsel'].includes(a) && !b.dataset.go && !b.dataset.pt) { account.need('write'); return; }
    if (a === 'renew') { account.plansStep(true); return; }
    if (a === 'back') this.close();
    else if (a === 'title') this.rename();
    else if (a === 'undo') this.undo();
    else if (a === 'redo') this.redo();
    else if (a === 'pages') this.togglePanel();
    else if (a === 'pclose') this.togglePanel(false);
    else if (a === 'addend') this.newPageMenu(this.note.pages.length - 1);
    else if (a === 'share') { if (!account.need('export')) return; this.clearSel(); if (this.tedit) this.commitText(); this.flush().then(() => io.exportDialog(this)); }
    else if (a === 'more') this.moreMenu();
    else if (a === 'ruler') this.toggleRuler();
    else if (a === 'rec') { if (this.rec || account.need('record')) this.recMenu(b); }
    else if (a === 'zoombox') this.toggleZoom();
    else if (a === 'find') this.searchNote();
    else if (a === 'mark') this.toggleMark(this.curPage(), b);
    else if (a === 'focus') this.toggleFocus();
    else if (a === 'dockmin') this.setMini(true);
    else if (a === 'dockmax') this.setMini(false);
    else if (a === 'insert') this.insertMenu(b);
    else if (a === 'study') this.studyMenu();
    else if (a === 'tsel') this.toggleTsel();
    else if (a === 'finger') {
      toggleFinger(this.S); this.refreshTools();
      toast(fingerWrites(this.S) ? t('আঙুল দিয়েও লেখা যাবে। স্ক্রল করুন দুই আঙুলে।') : t('শুধু পেন/স্টাইলাস দিয়ে লেখা। আঙুলে স্ক্রল।'));
    }
  }

  seg(name, opts, cur) {
    return `<div class="seg" data-g="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
  }
  toolPop(btn, k) {
    const S = this.S;
    if (k === 'eraser') {
      const box = h(`<div class="popc"><b>${t('ইরেজার')}</b>
        ${this.seg('mode', [['stroke', t('পুরো দাগ মুছবে')], ['part', t('যতটুকু ঘষবেন')]], S.tools.eraser.mode)}
        <button class="btn ghost wide danger" data-x="clear">${icon('trash')}<span>${t('এই পেজ পরিষ্কার করুন')}</span></button></div>`);
      const close = popover(btn, box);
      box.onclick = (e) => {
        const mb = e.target.closest('[data-v]');
        if (mb) { S.tools.eraser.mode = mb.dataset.v; saveSettings(); close(); return; }
        if (e.target.closest('[data-x]')) {
          close();
          const pid = this.note.pages[this.curPage()].id;
          const olds = this.inkOf(pid).slice();
          if (!olds.length) return;
          this.remove(pid, olds.map((s) => s.id));
          this.pushOp([{ pid, removed: olds, added: [] }]);
          toast(t('পেজ পরিষ্কার হয়েছে। ফেরত চাইলে Undo চাপুন।'));
        }
      };
    } else if (k === 'hl') {
      const cfg = S.tools.hl;
      const box = h(`<div class="popc"><b>${t('হাইলাইটার')}</b>
        <label class="rowl">${t('মোটা-চিকন')} <output>${bn(cfg.w)}</output></label>
        <input type="range" min="3" max="48" step="0.5" value="${cfg.w}">
        <div class="hlprev"><i></i></div>
        <label class="chk"><input type="checkbox" data-k="auto" ${cfg.auto ? 'checked' : ''}><span>${t('PDF এর লেখার মাপে অটো')}<small>${t('যে লাইনে দাগাবেন, সেই লেখার উচ্চতা অনুযায়ী মোটা হবে')}</small></span></label>
        <label class="chk"><input type="checkbox" data-k="straight" ${cfg.straight ? 'checked' : ''}><span>${t('সোজা হাইলাইট')}<small>${t('হাত কাঁপলেও দাগ সোজা থাকবে')}</small></span></label></div>`);
      popover(btn, box);
      const r = $('input[type=range]', box), o = $('output', box), pv = $('.hlprev i', box);
      const upd = () => { pv.style.height = Math.max(3, cfg.w * 0.9) + 'px'; pv.style.background = cfg.c; };
      upd();
      r.addEventListener('input', () => {
        cfg.w = +r.value; o.textContent = bn(cfg.w);
        const j = cfg.sz.reduce((bi, v, ix) => (Math.abs(v - cfg.w) < Math.abs(cfg.sz[bi] - cfg.w) ? ix : bi), 0);
        cfg.sz[j] = cfg.w; saveSettings(); upd(); this.refreshTools();
      });
      box.addEventListener('change', (e) => { const c = e.target.closest('[data-k]'); if (c) { cfg[c.dataset.k] = c.checked; saveSettings(); if (cfg.auto) this.vis(); } });
    } else if (k === 'tape') {
      const box = h(`<div class="popc"><b>${t('স্টাডি টেপ')}</b>
        <p class="muted small">${t('উত্তর বা গুরুত্বপূর্ণ লেখার ওপর টেনে টেপ লাগান। পড়ার সময় টেপে ট্যাপ করলে খুলবে, আবার ট্যাপ করলে ঢাকবে (আঙুল দিয়েও)।')}</p>
        <div class="mrow"><button class="btn ghost sm" data-x="open">${t('সব খুলুন')}</button><button class="btn ghost sm" data-x="hide">${t('সব ঢেকে দিন')}</button></div></div>`);
      const close = popover(btn, box);
      box.onclick = (e) => { const b = e.target.closest('[data-x]'); if (b) { this.allTapes(b.dataset.x === 'open'); close(); } };
    } else if (k === 'laser') {
      const box = h(`<div class="popc"><b>${t('লেজার পয়েন্টার')}</b><p class="muted small">${t('দেখানোর জন্য দাগ দিন, এক সেকেন্ড পর নিজে মুছে যাবে। নোটে কিছু সেভ হয় না।')}</p></div>`);
      popover(btn, box);
    } else if (k === 'shape') {
      const cur = S.tools.shape.kind || 'line';
      const box = h(`<div class="popc"><b>${t('কী আঁকবেন?')}</b><div class="shgrid">${SHAPES().map(([v, l, ic]) => `<button data-v="${v}" class="${v === cur ? 'on' : ''}">${icon(ic)}<span>${esc(l)}</span></button>`).join('')}</div>
        <label class="chk"><input type="checkbox" data-k="fill" ${S.tools.shape.fill ? 'checked' : ''}><span>${t('ভেতরে হালকা রং')}<small>${t('বাক্স, বৃত্ত আর ত্রিভুজের ভেতর একই রঙে হালকা ভরে যাবে')}</small></span></label>
        <p class="muted small">${t('পেজে টেনে আঁকুন। সোজা লাইন ০°, ৪৫°, ৯০° এ নিজে থেকে সোজা হয়ে বসে।')}</p></div>`);
      const close = popover(btn, box);
      box.onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { S.tools.shape.kind = b.dataset.v; saveSettings(); this.refreshTools(); close(); } };
      box.addEventListener('change', (e) => { if (e.target.dataset.k === 'fill') { S.tools.shape.fill = e.target.checked; saveSettings(); } });
    } else if (k === 'text') {
      const cfg = S.tools.text;
      const box = h(`<div class="popc"><b>${t('টেক্সট')}</b>
        <div class="fontlist">${Object.entries(ob.FONTS).map(([fk, v]) => `<button data-v="${fk}" class="${fk === cfg.font ? 'on' : ''}" style="font-family:${esc(v[1]).replace(/&quot;/g, "'")}">${esc(t(v[0]))} · Aa</button>`).join('')}</div>
        <label class="chk"><input type="checkbox" data-k="bold" ${cfg.bold ? 'checked' : ''}><span>${t('মোটা অক্ষর')}</span></label>
        <p class="muted small">${t('পেজে ট্যাপ করে টাইপ করুন। Apple Pencil বা Baseus দিয়ে বক্সের ভেতরে ইংরেজিতে লিখলে iPad নিজেই টাইপ করা লেখায় বদলে দেয় (Scribble)।')}</p></div>`);
      popover(btn, box);
      box.onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { cfg.font = b.dataset.v; saveSettings(); $$('.fontlist button', box).forEach((x) => x.classList.toggle('on', x === b)); } };
      box.addEventListener('change', (e) => { if (e.target.dataset.k === 'bold') { cfg.bold = e.target.checked; saveSettings(); } });
    } else if (PEN_TOOLS.includes(k)) {
      const box = h(`<div class="popc"><b>${TOOL_NAMES()[k]}</b>
        <label class="rowl">${t('লেখা মসৃণ করা')}</label>
        ${this.seg('smooth', [[0, t('বন্ধ')], [1, t('কম')], [2, t('মাঝারি')], [3, t('বেশি')]], S.smooth)}
        <label class="chk"><input type="checkbox" data-k="shapes" ${S.shapes ? 'checked' : ''}><span>${t('দাগের শেষে পেন থামিয়ে রাখলে আকৃতি হবে')}</span></label>
        <button class="btn ghost wide" data-fav>${icon('star')}<span>${t('এই কলমটা প্রিয়তে রাখুন')}</span></button></div>`);
      const closeP = popover(btn, box);
      $('[data-fav]', box).addEventListener('click', () => { closeP(); this.addFav(); });
      box.onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { S.smooth = +b.dataset.v; saveSettings(); $$('.seg button', box).forEach((x) => x.classList.toggle('on', x === b)); } };
      box.addEventListener('change', (e) => { const c = e.target.closest('[data-k]'); if (c) { S[c.dataset.k] = c.checked; saveSettings(); } });
    }
  }

  // colour picker with the tool's own saved colours on top
  colorPick(btn, cur, onPick, toolKey = this.tool) {
    const cfg = this.S.tools[toolKey] || this.S.tools.pen;
    if (!cfg.custom) cfg.custom = [];
    const render = (edit) => `<div class="popc colpop">
      <div class="rowl"><b>${t('আমার রং')}</b><button class="lnk" data-x="edit">${edit ? t('শেষ') : t('মুছতে চাই')}</button></div>
      <div class="pal mine">${cfg.custom.map((c) => `<button class="swc ${c === cur ? 'on' : ''} ${edit ? 'del' : ''}" style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}
        <label class="swc addc" aria-label="${t('নতুন রং বানান')}">${icon('plus')}<input type="color" value="${safeColor(cur)}"></label></div>
      <b>${t('সব রং')}</b>
      <div class="pal">${PALETTE.map((c) => `<button class="swc ${c === cur ? 'on' : ''}" style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>
      <p class="muted small">${t('+ চেপে নিজের মতো রং বানান; সেটা এই কলমের "আমার রং" এ সেভ থাকবে।')}</p></div>`;
    let editing = false;
    const box = h(render(false));
    const close = popover(btn, box);
    const wire = () => {
      const inp = $('input[type=color]', box);
      inp.addEventListener('input', () => onPick(safeColor(inp.value)));
      inp.addEventListener('change', () => {
        const c = safeColor(inp.value);
        cfg.custom = [c, ...cfg.custom.filter((x) => x !== c)].slice(0, 24);
        saveSettings(); onPick(c); cur = c;
        box.innerHTML = h(render(editing)).innerHTML; wire();
      });
    };
    wire();
    box.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x="edit"]');
      if (x) { editing = !editing; box.innerHTML = h(render(editing)).innerHTML; wire(); return; }
      const b = e.target.closest('[data-c]');
      if (!b) return;
      const c = b.dataset.c;
      if (editing && b.closest('.mine')) {
        cfg.custom = cfg.custom.filter((y) => y !== c); saveSettings();
        box.innerHTML = h(render(editing)).innerHTML; wire(); return;
      }
      onPick(c); close();
    });
  }
  colorPop(btn, j) {
    const cfg = this.S.tools[this.tool];
    this.colorPick(btn, cfg.c, (c) => { cfg.sw[j] = c; cfg.c = c; saveSettings(); this.refreshTools(); });
  }
  sizePop(btn, j) {
    const cfg = this.S.tools[this.tool];
    const [mn, mx, st] = this.tool === 'hl' ? [3, 48, 0.5] : this.tool === 'eraser' ? [4, 60, 1] : this.tool === 'text' ? [6, 72, 1] : [0.5, 12, 0.1];
    const box = h(`<div class="popc"><b>${t('সাইজ')}</b><input type="range" min="${mn}" max="${mx}" step="${st}" value="${cfg.sz[j]}"><output>${bn(cfg.sz[j])}</output></div>`);
    popover(btn, box);
    const r = $('input', box), o = $('output', box);
    r.addEventListener('input', () => { const v = +r.value; cfg.sz[j] = v; cfg.w = v; o.textContent = bn(v); saveSettings(); this.refreshTools(); });
  }

  async rename() {
    const nt = await promptText({ title: t('নোটের নাম'), value: this.note.title });
    if (!nt) return;
    this.note.title = nt;
    $('.ttl', this.root).textContent = nt;
    this.metaDirty = true;
    this.saveSoon();
  }

  moreMenu() {
    const S = this.S, i = this.curPage();
    const nar = this.narrow();
    sheet('', [
      { label: t('স্টাডি টুল'), icon: 'spark', hint: study.aiPossible() ? t('AI, ফ্ল্যাশকার্ড, হাইলাইট, টাইমার') : t('ফ্ল্যাশকার্ড, হাইলাইট, টাইমার'), on: () => this.studyMenu() },
      nar ? { label: this.markOf(this.curPage()) ? t('বুকমার্ক সরান') : t('এই পেজ বুকমার্ক'), icon: 'bookmark', on: () => this.toggleMark(this.curPage()) } : null,
      nar ? { label: t('পেজগুলো'), icon: 'pages', hint: t('{0} পেজ', bn(this.note.pages.length)), on: () => this.togglePanel(true) } : null,
      { label: t('বুকমার্ক ও সূচিপত্র'), icon: 'bookmark', hint: t('{0}টা বুকমার্ক', bn(this.marks().length)), on: () => this.togglePanel(true, 'marks') },
      nar ? { label: t('শেয়ার / Export'), icon: 'share', on: () => { this.clearSel(); if (this.tedit) this.commitText(); this.flush().then(() => io.exportDialog(this)); } } : null,
      nar ? { label: this.rec ? t('রেকর্ডিং থামান') : t('লেকচার রেকর্ড'), icon: 'mic', on: () => (this.rec ? this.stopRec() : this.recMenu($('.eacts [data-a="more"]', this.root))) } : null,
      nar ? { label: this.zb ? t('জুম বক্স বন্ধ করুন') : t('লেখার জুম বক্স'), icon: 'zoombox', on: () => this.toggleZoom() } : null,
      { label: t('ফোকাস মোড'), icon: 'focus', hint: t('শুধু পেজ, বাকি সব লুকানো'), on: () => this.toggleFocus(true) },
      { label: t('চেহারা ও টুলবার'), icon: 'palette', hint: t('ডার্ক, আই কমফোর্ট, টুল সাজানো'), on: () => this.openLook() },
      nar ? '-' : null,
      { label: t('এই নোটে খুঁজুন'), icon: 'search', on: () => this.searchNote() },
      this.onSplit ? { label: t('পাশে আরেকটা নোট খুলুন'), icon: 'split', on: () => this.onSplit() } : null,
      { label: t('এই পেজের অপশন'), icon: 'pages', hint: t('সরানো, ডুপ্লিকেট, অন্য নোটে'), on: () => this.pageMenu(i) },
      { label: t('পেজের ধরন ও টেমপ্লেট'), icon: 'tpl', hint: t((PAPERS.find((p) => p[0] === this.pageStyle(this.note.pages[i])) || PAPERS[0])[1]), on: () => this.paperMenu() },
      this.hasTapes() ? { label: t('সব টেপ খুলুন'), icon: 'tape', on: () => this.allTapes(true) } : null,
      this.hasTapes() ? { label: t('সব টেপ ঢেকে দিন'), icon: 'tape', on: () => this.allTapes(false) } : null,
      { label: t('কাগজের রং'), icon: 'palette', hint: t((PAPER_COLORS.find((p) => p[0] === this.paperColor()) || ['', ''])[1]), on: () => this.paperColorMenu() },
      { label: t('এই পেজের পরে নতুন পেজ'), icon: 'plus', hint: t('খালি, লাইন, টেমপ্লেট, PDF বা ছবি'), on: () => this.newPageMenu(i) },
      { label: t('এই পেজ মুছুন'), icon: 'trash', danger: true, on: () => this.deletePage(this.note.pages[i].id) },
      '-',
      { label: fingerWrites(S) ? t('আঙুলে লেখা: চালু') : t('আঙুলে লেখা: বন্ধ'), icon: 'hand', hint: t('রাবার-মাথার পেনের জন্য চালু করুন'), on: () => { toggleFinger(S); this.refreshTools(); } },
      { label: this.ruler ? t('স্কেল (রুলার): চালু') : t('স্কেল (রুলার): বন্ধ'), icon: 'ruler', hint: t('এক আঙুলে সরান, দুই আঙুলে ঘোরান'), on: () => this.toggleRuler() },
      { label: S.pressure === 'speed' ? t('মোটা-চিকন: গতি দিয়ে') : t('মোটা-চিকন: অটো'), icon: 'pen', hint: t('চাপ না বুঝলে গতি দিয়ে'), on: () => { S.pressure = S.pressure === 'speed' ? 'auto' : 'speed'; saveSettings(); toast(S.pressure === 'speed' ? t('এখন লেখার গতি দেখে মোটা-চিকন হবে') : t('পেন চাপ পাঠালে চাপ, না পাঠালে গতি')); } },
      { label: t('জুম আগের মতো (পুরো প্রস্থ)'), icon: 'search', on: () => this.zoomTo(1) },
    ]);
  }
  paperMenu() {
    const p = this.note.pages[this.curPage()];
    const cur = this.pageStyle(p);
    sheet(t('পেজের ধরন'), PAPERS.map(([k, l]) => ({ label: t(l), icon: k === cur ? 'check' : paper.isTemplate(k) ? 'tpl' : 'paper', on: () => {
      sheet(t(l), [
        { label: t('শুধু এই পেজে'), icon: 'paper', on: () => { p.st = k; this.metaDirty = true; this.saveSoon(); this.rebuildAll(); } },
        { label: t('পুরো নোটে'), icon: 'pages', on: () => {
          this.note.paper = { ...(this.note.paper || {}), style: k };
          for (const x of this.note.pages) delete x.st;
          this.S.paper.style = k; saveSettings();
          this.metaDirty = true; this.saveSoon(); this.rebuildAll();
        } },
      ]);
    } })));
  }
  // search the PDF text and typed text of this note, then jump to the page
  async searchNote() {
    const box = h(`<div class="help nsearch"><h3>${t('এই নোটে খুঁজুন')}</h3>
      <input class="inp" type="search" placeholder="${t('কী খুঁজবেন?')}" autocomplete="off"><div class="sres"></div>
      <div class="mrow"><button class="btn ghost" data-x>${t('বন্ধ')}</button></div></div>`);
    const close = custom(box);
    $('[data-x]', box).onclick = () => close();
    const inp = $('input', box), res = $('.sres', box);
    let T = 0;
    const run = async () => {
      const q = inp.value.trim();
      if (q.length < 2) { res.innerHTML = ''; return; }
      res.innerHTML = `<p class="muted sm">${t('খুঁজছি…')}</p>`;
      const hits = await io.searchNoteText(this.note, q, 60);
      if (inp.value.trim() !== q) return;
      res.innerHTML = hits.length ? hits.map((x) => `<button class="sitem" data-i="${x.i}"><b>${t('পেজ {0}', bn(x.i + 1))}</b><span>${x.snip}</span></button>`).join('')
        : `<p class="muted sm">${t('কিছু পাওয়া যায়নি। হাতের লেখা খোঁজা যায় না, শুধু PDF আর টাইপ করা লেখা।')}</p>`;
    };
    inp.addEventListener('input', () => { clearTimeout(T); T = setTimeout(run, 250); });
    res.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { close(); this.goToPage(+b.dataset.i); } });
    setTimeout(() => inp.focus(), 50);
  }
  hasTapes() { return this.note.pages.some((p) => (p.objs || []).some((o) => o.t === 'tp')); }
  goToPage(i) {
    i = Math.max(0, Math.min(this.note.pages.length - 1, i));
    this.sy = this.tops[i] - 12;
    this.applyScroll();
  }
  paperColorMenu() {
    sheet(t('কাগজের রং'), PAPER_COLORS.map(([c, l]) => ({ label: t(l), icon: c === this.paperColor() ? 'check' : 'palette', on: () => {
      this.note.paper = { ...(this.note.paper || {}), color: c };
      this.S.paper.color = c; saveSettings();
      this.metaDirty = true; this.saveSoon(); this.paperClass();
    } })));
  }

  addPage(after, jump, style) {
    const P = this.note.pages;
    const ref = P[Math.max(0, Math.min(after, P.length - 1))];
    let w = ref ? ref.w : 595.28, hh = ref ? ref.h : 841.89;
    if (w > hh * 1.15 && style) { w = 595.28; hh = 841.89; } // a sideways PDF slide: new writing pages stay portrait
    const np = { id: ink.uid(), k: 'b', w, h: hh, objs: [] };
    if (style && style !== this.paperStyle()) np.st = style;
    P.splice(after + 1, 0, np);
    this.metaDirty = true;
    this.makePages();
    this.relayoutKeep();
    if (jump) { this.sy = this.tops[after + 1] - 12; this.applyScroll(); }
    this.saveSoon();
    if (this.panel.classList.contains('on')) this.fillPanel();
  }
  async deletePage(pid) {
    if (this.note.pages.length <= 1) { toast(t('নোটে অন্তত একটা পেজ থাকতে হবে')); return; }
    const ok = await ask({ title: t('পেজটা মুছে ফেলবেন?'), message: t('এই পেজের সব লেখা মুছে যাবে।'), ok: t('মুছুন'), danger: true });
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

  // ---------- adding pages (also between the pages of a PDF) ----------
  newPageMenu(after = this.curPage()) {
    const opts = PAPERS.filter(([k]) => k !== 'blank');
    sheet(after < 0 ? t('নতুন পেজ: সবার শুরুতে') : t('নতুন পেজ: পেজ {0} এর পরে', bn(after + 1)), [
      { label: t('সাদা পেজ'), icon: 'paper', on: () => this.addPage(after, true, 'blank') },
      ...opts.map(([k, l]) => ({ label: t(l), icon: paper.isTemplate(k) ? 'tpl' : 'paper', on: () => this.addPage(after, true, k) })),
      '-',
      { label: t('PDF বা ছবি থেকে পেজ'), icon: 'pdf', hint: t('অন্য PDF এর পেজ বা ফটো এখানে বসবে'), on: () => { this.pagesAfter = after; $('.pick-pages', this.root).click(); } },
      { label: t('ক্যামেরা দিয়ে পেজ'), icon: 'camera', on: () => { this.pagesAfter = after; $('.pick-pagecam', this.root).click(); } },
    ]);
  }
  async insertFilePages(files, after) {
    files = files.filter((f) => /pdf$/i.test(f.type || f.name) || (f.type || '').startsWith('image/'));
    if (!files.length) return;
    const box = h(`<div class="work"><h3>${t('পেজ যোগ হচ্ছে')}</h3><div class="bar"><i></i></div><p class="muted st"></p></div>`);
    const close = custom(box, { sticky: true });
    const st = $('.st', box), bi = $('.bar i', box);
    let pos = after, added = 0;
    try {
      for (const f of files) {
        const pages = await io.filePages(f, (m, fr) => { st.textContent = m; if (fr != null) bi.style.width = Math.round(fr * 100) + '%'; });
        for (const np of pages) { this.note.pages.splice(++pos, 0, np); added++; }
      }
    } catch (e) { console.error(e); toast(t('কিছু পেজ আনা যায়নি')); }
    close();
    if (!added) return;
    this.metaDirty = true;
    this.makePages();
    this.layout();
    this.goToPage(after + 1);
    this.saveSoon();
    if (this.panel.classList.contains('on')) this.fillPanel();
    toast(t('{0}টা পেজ যোগ হয়েছে', bn(added)));
  }

  // ---------- page tools: order, duplicate, copy / move to another note ----------
  pageMenu(i) {
    const n = this.note.pages.length;
    sheet(t('পেজ') + ' ' + bn(i + 1), [
      { label: this.markOf(i) ? t('বুকমার্ক সরান') : t('বুকমার্ক করুন'), icon: 'bookmark', on: () => this.toggleMark(i) },
      { label: t('এর পরে নতুন পেজ'), icon: 'plus', on: () => this.newPageMenu(i) },
      { label: t('এর আগে নতুন পেজ'), icon: 'up', on: () => this.newPageMenu(i - 1) },
      { label: t('ডুপ্লিকেট পেজ'), icon: 'dup', on: () => this.dupPage(i) },
      i > 0 ? { label: t('উপরে সরান'), icon: 'up', on: () => this.movePage(i, i - 1) } : null,
      i < n - 1 ? { label: t('নিচে সরান'), icon: 'down', on: () => this.movePage(i, i + 1) } : null,
      n > 2 ? { label: t('পেজ নম্বরে সরান…'), icon: 'sort', on: async () => {
        const v = await promptText({ title: t('কত নম্বর পেজে যাবে?'), placeholder: '1 - ' + n });
        const j = parseInt(String(v || '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)), 10);
        if (j >= 1 && j <= n) this.movePage(i, j - 1);
      } } : null,
      '-',
      { label: t('অন্য নোটে কপি'), icon: 'copy', on: () => this.pageToNote(i, false) },
      n > 1 ? { label: t('অন্য নোটে সরান'), icon: 'move', on: () => this.pageToNote(i, true) } : null,
      '-',
      { label: t('পেজ মুছুন'), icon: 'trash', danger: true, on: () => this.deletePage(this.note.pages[i].id) },
    ]);
  }
  movePage(i, j) {
    const P = this.note.pages;
    if (i === j || i < 0 || j < 0 || i >= P.length || j >= P.length) return;
    this.clearSel();
    const [pg] = P.splice(i, 1);
    P.splice(j, 0, pg);
    this.metaDirty = true;
    this.makePages();
    this.layout();
    this.goToPage(j);
    this.saveSoon();
    if (this.panel.classList.contains('on')) this.fillPanel();
    toast(t('পেজ {0} নম্বরে সরানো হয়েছে', bn(j + 1)), 1500);
  }
  dupPage(i) {
    const src = this.note.pages[i];
    const np = { ...structuredClone(src), id: ink.uid(), objs: (src.objs || []).map((o) => ({ ...o, id: ink.uid() })) };
    this.note.pages.splice(i + 1, 0, np);
    this.ink.set(np.id, this.inkOf(src.id).map((st) => ({ ...st, id: ink.uid() })));
    this.dirtyP.add(np.id);
    this.metaDirty = true;
    this.makePages();
    this.layout();
    this.goToPage(i + 1);
    this.saveSoon();
    if (this.panel.classList.contains('on')) this.fillPanel();
  }
  // A stand-alone copy of a page for another note: PDF pages become pictures, files get their own copies
  async portablePage(i) {
    const p = this.note.pages[i];
    const np = { id: ink.uid(), k: p.k, w: p.w, h: p.h };
    if (p.k === 'p') {
      const cv = document.createElement('canvas');
      await pdf.render(this.note.pdf, p.n, cv, Math.min(2.2, 2200 / p.w));
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.9));
      cv.width = cv.height = 0;
      np.k = 'i'; np.f = ink.uid(); np.mime = 'image/jpeg';
      await store.put('files', await blob.arrayBuffer(), np.f);
    } else if (p.k === 'i') {
      const b = await store.get('files', p.f);
      np.f = ink.uid(); np.mime = p.mime;
      if (b) await store.put('files', b, np.f);
    } else np.st = this.pageStyle(p);
    np.objs = [];
    for (const o of p.objs || []) {
      const c = { ...o, id: ink.uid() };
      delete c._h;
      if (o.t === 'im') { const b = await store.get('files', o.f); if (b) { c.f = ink.uid(); await store.put('files', b, c.f); } }
      np.objs.push(c);
    }
    return { page: np, strokes: this.inkOf(p.id).map((st) => ink.strip(st)).map((st) => { const x = { ...st }; delete x.a; return x; }) };
  }
  async pageToNote(i, move) {
    const all = (await store.all('notes')).filter((n) => n.id !== this.note.id && !n.lock && !n.trash).sort((a, b) => b.updated - a.updated);
    const go = async (target) => {
      const pageId = this.note.pages[i].id;
      const { page, strokes } = await this.portablePage(i);
      let n = target;
      if (!n) n = { ...io.blankNote(this.note.title + ' ' + t('(পেজ)'), this.note.folder || null), pages: [] };
      n.pages = [...n.pages, page];
      await store.putInk(n.id, [[page.id, strokes]]);
      await store.put('notes', n);
      if (move) {
        this.clearSel();
        const a = this.anchor();
        this.note.pages = this.note.pages.filter((x) => x.id !== pageId);
        this.ink.delete(pageId); this.dirtyP.add(pageId);
        this.undoS = this.undoS.filter((op) => !op.some((c) => c.pid === pageId));
        this.redoS = this.redoS.filter((op) => !op.some((c) => c.pid === pageId));
        this.refreshUndo();
        this.metaDirty = true;
        this.makePages(); this.layout(); this.restoreAnchor(a); this.applyScroll(true);
        this.saveSoon();
        if (this.panel.classList.contains('on')) this.fillPanel();
      }
      toast((move ? t('পেজ সরানো হয়েছে: {0}', n.title) : t('পেজ কপি হয়েছে: {0}', n.title)), 2500);
    };
    sheet(move ? t('কোন নোটে সরাবেন?') : t('কোন নোটে কপি করবেন?'), [
      { label: t('নতুন নোট বানিয়ে'), icon: 'plus', on: () => go(null) },
      '-',
      ...all.slice(0, 40).map((n) => ({ label: n.title, icon: 'note', hint: t('{0} পেজ', bn(n.pages.length)), on: () => go(n) })),
    ]);
  }


  // ---------- layout helpers ----------
  setNarrow() {
    const ed = this.root.firstElementChild;
    if (!ed) return;
    const w = this.root.clientWidth || window.innerWidth;
    ed.classList.toggle('narrow', w < 700);
  }
  narrow() { const ed = this.root.firstElementChild; return !!(ed && ed.classList.contains('narrow')); }
  relayout() {
    if (this.closed) return;
    const a = this.anchor(); this.measure(); if (this.zb) this.zSize(); this.layout(); this.restoreAnchor(a); this.applyScroll(true); if (this.ruler) this.placeRuler();
  }
  writing(on) {
    const ed = this.root.firstElementChild;
    if (!ed) return;
    clearTimeout(this.wrT);
    if (on) { if (this.S.fade !== false && this.tool !== 'lasso' && this.tool !== 'text') ed.classList.add('writing'); }
    else this.wrT = setTimeout(() => ed.classList.remove('writing'), 650);
  }

  // ---------- the tool dock ----------
  toolList() {
    const ord = (this.S.toolOrder || []).filter((k) => ALL_TOOLS.includes(k));
    for (const k of ALL_TOOLS) if (!ord.includes(k)) ord.push(k);
    const hide = new Set(this.S.toolHide || []);
    const list = ord.filter((k) => !hide.has(k));
    return list.length ? list : ['pen', 'eraser'];
  }
  renderDock() {
    const names = TOOL_NAMES();
    const list = this.toolList();
    if (!list.includes(this.tool)) { this.tool = list[0]; }
    $('.dtools', this.root).innerHTML = list.map((k) => `<button class="tl" data-tool="${k}" title="${esc(names[k])}" aria-label="${esc(names[k])}">${icon(TOOL_ICON[k])}<i></i></button>`).join('');
    const D = this.S.dock || {};
    this.dock.dataset.pos = ['bottom', 'top', 'left', 'right', 'float'].includes(D.pos) ? D.pos : 'bottom';
    this.applyMini();
    if (this.view) this.refreshTools();
  }
  fitDock() {
    if (this.rail && this.railPos() === 'float') this.placeRail();
    const d = this.dock;
    if (!d || d.hidden || !this.root.clientWidth) return;
    const pos = d.dataset.pos;
    const vert = pos === 'left' || pos === 'right';
    d.classList.toggle('vert', vert);
    d.classList.remove('stack');
    if (!vert) {
      d.style.maxWidth = 'none';
      const need = d.offsetWidth;
      d.style.maxWidth = '';
      if (this.narrow() || need > this.root.clientWidth - 24) d.classList.add('stack');
    }
    if (pos === 'float') this.placeFloat();
  }
  placeFloat() {
    const D = this.S.dock || {}, d = this.dock;
    const W = this.root.clientWidth, H = this.root.clientHeight;
    const x = Math.max(8, Math.min(W - d.offsetWidth - 8, (D.x || 0.3) * W));
    const y = Math.max(8, Math.min(H - d.offsetHeight - 8, (D.y || 0.7) * H));
    d.style.setProperty('--dx', x + 'px'); d.style.setProperty('--dy', y + 'px');
  }
  applyMini() {
    const mini = this.focusOn ? !this.focusPeek : !!(this.S.dock && this.S.dock.mini);
    this.dock.hidden = mini;
    this.dball.hidden = !mini;
  }
  setMini(m) {
    if (this.focusOn) { this.focusPeek = !m; this.applyMini(); this.fitDock(); return; } // in focus mode the toolbar only peeks out
    this.S.dock = { ...(this.S.dock || {}), mini: m };
    saveSettings();
    for (const e of Editor.all) { e.applyMini(); e.fitDock(); }
  }
  toggleFocus(force) {
    this.focusOn = force === undefined ? !this.focusOn : force;
    this.focusPeek = false;
    const ed = this.root.firstElementChild;
    ed.classList.toggle('focus', this.focusOn);
    $('.focusx', this.root).hidden = !this.focusOn;
    closePopover();
    this.applyMini();
    this.fitDock();
    if (this.focusOn) toast(t('ফোকাস মোড: শুধু পেজ। গোল বোতামে ট্যাপ করলে টুলবার, চেপে ধরলে রং-চাকা।'), 3000);
  }
  setDockPos(pos, x, y) {
    this.S.dock = { ...(this.S.dock || {}), pos, mini: false };
    if (x != null) { this.S.dock.x = x; this.S.dock.y = y; }
    saveSettings();
    for (const e of Editor.all) { e.dock.dataset.pos = pos; e.applyMini(); e.fitDock(); }
  }
  bindDock(on) {
    // drag the grip to move the toolbar; a short tap opens its options
    on(this.dock, 'pointerdown', (e) => {
      const g = e.target.closest('.grip');
      const tl = e.target.closest('.tl');
      if (tl) {
        clearTimeout(this.tlT);
        this.tlT = setTimeout(() => { tl._lp = true; const r = tl.getBoundingClientRect(); if (tl.dataset.tool !== this.tool) this.setTool(tl.dataset.tool); this.quickWheel(r.left + r.width / 2, r.top + r.height / 2); }, 480);
        const cancel = () => { clearTimeout(this.tlT); tl.removeEventListener('pointerup', cancel); tl.removeEventListener('pointerleave', cancel); };
        tl.addEventListener('pointerup', cancel); tl.addEventListener('pointerleave', cancel);
        return;
      }
      if (!g) return;
      e.preventDefault();
      const d = this.dock, er = this.root.getBoundingClientRect(), dr = d.getBoundingClientRect();
      const ox = e.clientX - dr.left, oy = e.clientY - dr.top, x0 = e.clientX, y0 = e.clientY;
      let moved = false, target = null;
      const snap = h('<div class="dsnap" hidden></div>');
      this.root.firstElementChild.append(snap);
      try { g.setPointerCapture(e.pointerId); } catch (er2) {}
      const W = er.width, H = er.height, top = $('.etb', this.root).offsetHeight, rw = this.narrow() ? 0 : 60;
      const mv = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        if (!moved) { moved = true; d.classList.add('drag'); d.classList.remove('vert', 'stack'); d.dataset.pos = 'float'; }
        const x = ev.clientX - er.left, y = ev.clientY - er.top;
        d.style.setProperty('--dx', Math.max(4, Math.min(W - d.offsetWidth - 4, x - ox)) + 'px');
        d.style.setProperty('--dy', Math.max(4, Math.min(H - d.offsetHeight - 4, y - oy)) + 'px');
        target = y > H - 110 ? 'bottom' : y < top + 90 ? 'top' : x < 90 ? 'left' : x > W - rw - 90 ? 'right' : null;
        const zs = { bottom: [W * 0.15, H - 90, W * 0.7, 76], top: [W * 0.15, top + 6, W * 0.7, 76], left: [6, top + 40, 76, H - top - 80], right: [W - rw - 82, top + 40, 76, H - top - 80] }[target];
        snap.hidden = !zs;
        if (zs) Object.assign(snap.style, { left: zs[0] + 'px', top: zs[1] + 'px', width: zs[2] + 'px', height: zs[3] + 'px' });
      };
      const up = () => {
        g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
        snap.remove(); d.classList.remove('drag');
        if (!moved) { this.fitDock(); this.dockMenu(g); return; }
        if (target) this.setDockPos(target);
        else { const r = d.getBoundingClientRect(); this.setDockPos('float', (r.left - er.left) / W, (r.top - er.top) / H); }
      };
      g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
    // the round button: tap = open the toolbar, hold = quick colours
    on(this.dball, 'pointerdown', () => {
      clearTimeout(this.tlT);
      this.tlT = setTimeout(() => { this.dball._lp = true; const r = this.dball.getBoundingClientRect(); this.quickWheel(r.left + r.width / 2, r.top + r.height / 2); }, 480);
    });
    on(this.dball, 'pointerup', () => clearTimeout(this.tlT));
  }
  dockMenu(btn) {
    const pos = this.dock.dataset.pos;
    const P = [['top', t('ওপরে'), 'up'], ['bottom', t('নিচে'), 'down'], ['left', t('বাঁয়ে'), 'back'], ['right', t('ডানে'), 'fwdarrow']];
    const box = h(`<div class="popc"><b>${t('টুলবার')}</b>
      <div class="shgrid dpos">${P.map(([k, l, ic]) => `<button data-p="${k}" class="${k === pos ? 'on' : ''}">${icon(ic)}<span>${esc(l)}</span></button>`).join('')}</div>
      <p class="muted small">${t('হাতল ⠿ ধরে টেনে যেকোনো জায়গায় রাখতে পারেন।')}</p>
      <button class="btn ghost wide" data-x="mini">${icon('shrink')}<span>${t('ছোট করে গোল বোতাম')}</span></button>
      <button class="btn ghost wide" data-x="tools">${icon('sliders')}<span>${t('টুল সাজান')}</span></button>
      <button class="btn ghost wide" data-x="look">${icon('palette')}<span>${t('চেহারা ও সেটিংস')}</span></button></div>`);
    const close = popover(btn, box);
    box.onclick = (e) => {
      const p = e.target.closest('[data-p]');
      if (p) { close(); this.setDockPos(p.dataset.p); return; }
      const x = e.target.closest('[data-x]');
      if (!x) return;
      close();
      if (x.dataset.x === 'mini') this.setMini(true);
      else if (x.dataset.x === 'tools') this.customizeTools();
      else this.openLook();
    };
  }
  // ---------- side buttons and the scroll bar: each user puts them where the hand doesn't rest ----------
  railPos() { const p = (this.S.rail || {}).pos; return ['left', 'right', 'float'].includes(p) ? p : 'right'; }
  sbarSide() { return this.S.sbar === 'right' ? 'right' : 'left'; }
  applySides(el = this.root.firstElementChild) {
    if (!el) return;
    const pos = this.railPos();
    el.classList.toggle('raill', pos === 'left');
    el.classList.toggle('railf', pos === 'float');
    el.classList.toggle('sbl', this.sbarSide() === 'left');
    if (pos === 'float') this.placeRail();
  }
  placeRail() {
    const R = this.S.rail || {}, r = this.rail, box = r && r.parentElement;
    if (!r || !box || !box.clientWidth) return;
    const W = box.clientWidth, H = box.clientHeight;
    const x = Math.max(6, Math.min(W - r.offsetWidth - 6, (R.x != null ? R.x : 0.9) * W));
    const y = Math.max(6, Math.min(H - r.offsetHeight - 6, (R.y != null ? R.y : 0.2) * H));
    r.style.setProperty('--rx', x + 'px'); r.style.setProperty('--ry', y + 'px');
  }
  sidesChanged() {
    saveSettings();
    for (const e of Editor.all) { e.applySides(); e.fitDock(); requestAnimationFrame(() => { if (!e.closed) { e.reMeasure(); e.updateBar(); } }); }
  }
  setRail(pos, x, y) {
    this.S.rail = { pos };
    if (x != null) { this.S.rail.x = x; this.S.rail.y = y; }
    this.sidesChanged();
  }
  setSbar(side) { this.S.sbar = side; this.sidesChanged(); }
  bindRail(on) {
    // drag the ⠿ handle to move the side buttons anywhere; a short tap opens the options
    on(this.rail, 'pointerdown', (e) => {
      const g = e.target.closest('.rgrip');
      if (!g) return;
      e.preventDefault(); e.stopPropagation();
      const r = this.rail, box = r.parentElement, er = this.root.firstElementChild;
      const br = box.getBoundingClientRect(), rr = r.getBoundingClientRect();
      const ox = e.clientX - rr.left, oy = e.clientY - rr.top, x0 = e.clientX, y0 = e.clientY;
      let moved = false, target = null;
      const snap = h('<div class="dsnap" hidden></div>');
      er.append(snap);
      try { g.setPointerCapture(e.pointerId); } catch (er2) {}
      const W = br.width, H = br.height, top = br.top - er.getBoundingClientRect().top;
      const mv = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        if (!moved) { moved = true; er.classList.remove('raill'); er.classList.add('railf', 'raildrag'); }
        const x = ev.clientX - br.left, y = ev.clientY - br.top;
        r.style.setProperty('--rx', Math.max(4, Math.min(W - r.offsetWidth - 4, x - ox)) + 'px');
        r.style.setProperty('--ry', Math.max(4, Math.min(H - r.offsetHeight - 4, y - oy)) + 'px');
        target = x < 70 ? 'left' : x > W - 70 ? 'right' : null;
        snap.hidden = !target;
        if (target) Object.assign(snap.style, { left: (target === 'left' ? 6 : W - 70) + 'px', top: (top + 12) + 'px', width: '64px', height: (H - 24) + 'px' });
      };
      const up = () => {
        g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
        snap.remove(); er.classList.remove('raildrag');
        if (!moved) { this.applySides(); this.sidesMenu(g); return; }
        if (target) this.setRail(target);
        else { const q = r.getBoundingClientRect(); this.setRail('float', (q.left - br.left) / W, (q.top - br.top) / H); }
      };
      g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
  }
  sidesMenu(btn) {
    const rp = this.railPos(), sp = this.sbarSide();
    const box = h(`<div class="popc"><b>${t('পাশের বোতাম')}</b>
      <div class="shgrid dpos">${[['left', t('বাঁয়ে'), 'back'], ['right', t('ডানে'), 'fwdarrow']].map(([k, l, ic]) => `<button data-rail="${k}" class="${k === rp ? 'on' : ''}">${icon(ic)}<span>${esc(l)}</span></button>`).join('')}</div>
      <p class="muted small">${t('হাতল ⠿ ধরে টেনে যেকোনো জায়গায় রাখতে পারেন।')}</p>
      <b>${t('স্ক্রল বার')}</b>
      <div class="shgrid dpos">${[['left', t('বাঁয়ে'), 'back'], ['right', t('ডানে'), 'fwdarrow']].map(([k, l, ic]) => `<button data-sb="${k}" class="${k === sp ? 'on' : ''}">${icon(ic)}<span>${esc(l)}</span></button>`).join('')}</div>
      <p class="muted small">${t('স্ক্রল বার ধরে পাশে টেনে নিলেও অন্য দিকে চলে যায়।')}</p></div>`);
    const close = popover(btn, box);
    box.onclick = (e) => {
      const a = e.target.closest('[data-rail]'), b = e.target.closest('[data-sb]');
      if (a) { close(); this.setRail(a.dataset.rail); }
      else if (b) { close(); this.setSbar(b.dataset.sb); }
    };
  }
  openLook() { look.lookDialog({ onChange: () => { for (const e of Editor.all) { e.renderDock(); e.fitDock(); } }, onTools: () => this.customizeTools() }); }
  customizeTools() {
    const names = TOOL_NAMES();
    let ord = this.toolList().concat(ALL_TOOLS.filter((k) => !this.toolList().includes(k)));
    const hide = new Set(this.S.toolHide || []);
    const box = h(`<div class="help tooldlg"><h3>${t('টুল সাজান')}</h3><p class="muted sm">${t('যে টুল লাগে না সেটার টিক তুলে দিন। তীর দিয়ে আগে-পরে সাজান।')}</p><div class="trows"></div>
      <div class="mrow"><button class="btn ghost" data-x="reset">${t('আগের মতো')}</button><button class="btn primary" data-x="done">${t('শেষ')}</button></div></div>`);
    const rows = $('.trows', box);
    const paint = () => {
      rows.innerHTML = ord.map((k, j) => `<div class="trow2"><label class="chk"><input type="checkbox" data-k="${k}" ${hide.has(k) ? '' : 'checked'}><span class="tic">${icon(TOOL_ICON[k])}</span><span>${esc(names[k])}</span></label>
        <button class="ib sm" data-up="${j}" ${j ? '' : 'disabled'} aria-label="${t('ওপরে')}">${icon('up')}</button><button class="ib sm" data-dn="${j}" ${j < ord.length - 1 ? '' : 'disabled'} aria-label="${t('নিচে')}">${icon('down')}</button></div>`).join('');
    };
    paint();
    const save = () => {
      this.S.toolOrder = ord.slice();
      this.S.toolHide = [...hide];
      saveSettings();
      for (const e of Editor.all) { e.renderDock(); e.fitDock(); }
    };
    const close = custom(box, { onClose: save });
    box.addEventListener('change', (e) => {
      const k = e.target.dataset.k; if (!k) return;
      if (e.target.checked) hide.delete(k); else hide.add(k);
      if (hide.size >= ALL_TOOLS.length) { hide.delete(k); e.target.checked = true; toast(t('অন্তত একটা টুল রাখতে হবে')); }
    });
    box.addEventListener('click', (e) => {
      const u = e.target.closest('[data-up]'), dn = e.target.closest('[data-dn]'), x = e.target.closest('[data-x]');
      if (u) { const j = +u.dataset.up; [ord[j - 1], ord[j]] = [ord[j], ord[j - 1]]; paint(); }
      else if (dn) { const j = +dn.dataset.dn; [ord[j + 1], ord[j]] = [ord[j], ord[j + 1]]; paint(); }
      else if (x && x.dataset.x === 'reset') { ord = ALL_TOOLS.slice(); hide.clear(); paint(); }
      else if (x) close();
    });
  }

  // ---------- quick colour wheel (press and hold) ----------
  quickWheel(cx, cy) {
    closePopover();
    const old = $('.qwrap'); if (old) old.remove();
    const wrap = h('<div class="qwrap"><div class="qw"></div></div>');
    const qw = wrap.firstElementChild;
    const R = 118;
    cx = Math.max(R + 6, Math.min(window.innerWidth - R - 6, cx));
    cy = Math.max(R + 6, Math.min(window.innerHeight - R - 6, cy));
    Object.assign(qw.style, { left: cx + 'px', top: cy + 'px' });
    const QT = ['pen', 'pencil', 'hl', 'eraser', 'lasso'].filter((k) => this.toolList().includes(k) || k === this.tool);
    const paint = () => {
      const ck = COLOR_TOOLS.includes(this.tool) ? this.tool : (this.S.lastPen || 'pen');
      const cfg = this.S.tools[ck];
      const cols = [...new Set([...(cfg.sw || []), ...(cfg.custom || [])])].slice(0, 12);
      const pt = (r, j, n) => { const a = -Math.PI / 2 + (j * 2 * Math.PI) / n; return `left:${R + r * Math.cos(a)}px;top:${R + r * Math.sin(a)}px`; };
      qw.innerHTML = QT.map((k, j) => `<button class="qt ${k === this.tool ? 'on' : ''}" data-qt="${k}" style="${pt(50, j, QT.length)}" aria-label="${esc(TOOL_NAMES()[k])}">${icon(TOOL_ICON[k])}</button>`).join('')
        + cols.map((c, j) => `<button class="qc ${c === cfg.c && ck === this.tool ? 'on' : ''}" data-qc="${c}" style="--c:${safeColor(c)};${pt(93, j, cols.length)}" aria-label="${c}"></button>`).join('')
        + `<button class="qmid" data-qx aria-label="${t('বন্ধ')}">${icon('close')}</button>`;
    };
    paint();
    document.body.append(wrap);
    const close = () => wrap.remove();
    wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) { e.preventDefault(); close(); } });
    qw.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.qt) { this.setTool(b.dataset.qt); paint(); return; }
      if (b.dataset.qc) {
        if (!COLOR_TOOLS.includes(this.tool)) this.setTool(this.S.lastPen || 'pen');
        const cfg = this.S.tools[this.tool];
        cfg.c = safeColor(b.dataset.qc);
        if (!cfg.sw.includes(cfg.c)) cfg.sw[Math.max(0, cfg.sw.length - 1)] = cfg.c;
        saveSettings(); this.refreshTools();
      }
      close();
    });
  }

  // ---------- note tabs ----------
  renderTabs() {
    const el = $('.etabs', this.root);
    if (!el) return;
    const list = this.tabs ? this.tabs.list() : [];
    if (list.length < 2) { el.innerHTML = ''; return; }
    el.innerHTML = list.map((x) => `<div class="etab ${x.id === this.note.id ? 'on' : ''}" data-tab="${esc(x.id)}"><span translate="no">${esc(x.title)}</span><button class="x" data-tabx="${esc(x.id)}" aria-label="${t('বন্ধ')}">${icon('close')}</button></div>`).join('');
    el.onclick = (e) => {
      const x = e.target.closest('[data-tabx]');
      if (x) { e.stopPropagation(); this.tabs.close(x.dataset.tabx); return; }
      const g = e.target.closest('[data-tab]');
      if (g && g.dataset.tab !== this.note.id) this.tabs.go(g.dataset.tab);
    };
    const on = $('.etab.on', el); if (on) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  // ---------- page scrubber ----------
  scrubStart(e) {
    e.preventDefault(); e.stopPropagation();
    this.stopInertia();
    const bar = this.sbar;
    try { bar.setPointerCapture(e.pointerId); } catch (er) {}
    const br = bar.getBoundingClientRect();
    const k = () => (this.ch - this.vh) / Math.max(1, this.vh - this.thH);
    if (e.target !== this.sth) { // tap on the track: jump there
      const f = (e.clientY - br.top - this.thH / 2) / Math.max(1, br.height - this.thH);
      this.sy = f * (this.ch - this.vh); this.applyScroll(true);
    }
    const y0 = e.clientY, s0 = this.sy;
    bar.classList.add('on');
    const bub = h(`<div class="scrub"><div class="sthumb"></div><div><b></b><small></small></div></div>`);
    this.view.append(bub);
    let shown = -1, thT = 0;
    const show = () => {
      const i = this.curPage(), n = this.note.pages.length;
      const thTop = parseFloat(this.sth.style.transform.replace(/[^0-9.-]/g, '')) || 0;
      bub.style.top = (thTop + this.thH / 2 + 10) + 'px';
      if (i === shown) return;
      shown = i;
      $('b', bub).textContent = t('পেজ {0}', bn(i + 1));
      $('small', bub).textContent = t('{0} পেজের মধ্যে', bn(n));
      clearTimeout(thT);
      thT = setTimeout(() => {
        const box = $('.sthumb', bub), p = this.note.pages[i];
        if (!p || shown !== i) return;
        box.innerHTML = ''; box.style.aspectRatio = p.w + '/' + p.h;
        box.style.background = p.k === 'b' ? this.paperColor() : '#fff';
        this.thumbInto(i, box);
      }, 90);
    };
    show();
    // pulled sideways across the page instead: move the bar to the other side
    const x0 = e.clientX, vr = this.view.getBoundingClientRect(), side = this.sbarSide();
    let flip = false, snap = null;
    const mv = (ev) => {
      const dx = ev.clientX - x0;
      const want = side === 'left' ? dx > 120 && ev.clientX > vr.left + vr.width * 0.6 : dx < -120 && ev.clientX < vr.left + vr.width * 0.4;
      if (want !== flip) {
        flip = want;
        bub.hidden = flip;
        if (flip && !snap) { snap = h('<div class="dsnap"></div>'); this.view.append(snap); Object.assign(snap.style, { top: '10px', bottom: '10px', width: '30px', [side === 'left' ? 'right' : 'left']: '2px' }); }
        if (snap) snap.hidden = !flip;
        if (flip) { this.sy = s0; this.applyScroll(true); }
      }
      if (flip) return;
      this.sy = s0 + (ev.clientY - y0) * k(); this.applyScroll(true); show();
    };
    const up = () => {
      bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
      bar.classList.remove('on'); clearTimeout(thT); bub.remove(); if (snap) snap.remove();
      if (flip) { this.setSbar(side === 'left' ? 'right' : 'left'); toast(t('স্ক্রল বার সরানো হয়েছে।'), 1800); }
    };
    bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  }


  // ---------- bookmarks ----------
  marks() {
    const ids = this.byId || new Map(this.note.pages.map((p, i) => [p.id, i]));
    return (this.note.marks || []).filter((m) => ids.has(m.p)).sort((a, b) => ids.get(a.p) - ids.get(b.p));
  }
  markOf(i) { const p = this.note.pages[i]; return p ? (this.note.marks || []).find((m) => m.p === p.id) : null; }
  async toggleMark(i, btn) {
    const p = this.note.pages[i];
    if (!p) return;
    const m = this.markOf(i);
    if (m) { this.editMark(m, btn); return; }
    this.note.marks = (this.note.marks || []).concat({ p: p.id, n: '', c: MARK_COLORS[0], t: Date.now() });
    this.markChanged();
    toast(t('পেজ {0} বুকমার্ক হলো', bn(i + 1)));
  }
  editMark(m, btn) {
    const i = this.byId.get(m.p);
    const box = h(`<div class="popc mkpop"><b>${t('বুকমার্ক')} · ${t('পেজ')} ${bn(i + 1)}</b>
      <input class="inp" maxlength="80" placeholder="${t('নাম দিন (যেমন: Cardiac cycle)')}" value="${esc(m.n || '')}">
      <div class="mkcs">${MARK_COLORS.map((c) => `<button class="sw ${c === m.c ? 'on' : ''}" data-c="${c}" style="--c:${c}" aria-label="${c}"></button>`).join('')}</div>
      <div class="mrow"><button class="btn ghost sm danger" data-x="del">${icon('trash')}<span>${t('সরান')}</span></button><button class="btn primary sm" data-x="ok">${t('ঠিক আছে')}</button></div></div>`);
    const inp = $('input', box);
    const close = btn ? popover(btn, box) : custom(box);
    const save = () => { m.n = inp.value.trim().slice(0, 80); this.markChanged(); };
    box.onclick = (e) => {
      const c = e.target.closest('[data-c]');
      if (c) { m.c = c.dataset.c; $$('[data-c]', box).forEach((x) => x.classList.toggle('on', x === c)); this.markChanged(); return; }
      const x = e.target.closest('[data-x]');
      if (!x) return;
      if (x.dataset.x === 'del') { this.note.marks = (this.note.marks || []).filter((k) => k !== m); this.markChanged(); toast(t('বুকমার্ক সরানো হলো')); }
      else save();
      close();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { save(); close(); } });
    setTimeout(() => inp.focus(), 60);
  }
  markChanged() {
    this.metaDirty = true;
    this.saveSoon();
    this.paintMarks();
    if (this.panel.classList.contains('on')) this.fillPanel();
  }
  // a small coloured ribbon on the corner of each bookmarked page, and the top-bar button state
  paintMarks(ribbonsOnly) {
    const by = new Map((this.note.marks || []).map((m) => [m.p, m]));
    this.els.forEach((el) => {
      const m = by.get(el.dataset.pid);
      let r = el.querySelector(':scope > .bmk');
      if (!m) { if (r) r.remove(); return; }
      if (!r) { r = document.createElement('i'); r.className = 'bmk'; el.append(r); }
      r.style.setProperty('--c', safeColor(m.c));
      r.title = m.n || '';
    });
    if (ribbonsOnly) return;
    const cur = this.markOf(this.curPage());
    $$('.bmb', this.root).forEach((b) => { b.classList.toggle('on', !!cur); if (cur) b.style.setProperty('--c', safeColor(cur.c)); });
  }
  fillMarks(list) {
    const ms = this.marks();
    list.innerHTML = ms.length ? ms.map((m) => { const i = this.byId.get(m.p); return `<div class="mkrow"><button class="mkgo" data-go="${i}"><i class="bmdot" style="--c:${safeColor(m.c)}"></i><span><b translate="no">${esc(m.n || t('পেজ {0}', bn(i + 1)))}</b><small>${t('পেজ {0}', bn(i + 1))}</small></span></button><button class="ib sm" data-mk="${esc(m.p)}" aria-label="${t('বদলান')}">${icon('edit')}</button></div>`; }).join('')
      : `<div class="mkempty">${icon('bookmark')}<p>${t('এখনো কোনো বুকমার্ক নেই। ওপরের ফিতা বোতাম বা পেজের ⋯ মেনু থেকে যেকোনো পেজ বুকমার্ক করুন।')}</p></div>`;
    list.onclick = (e) => {
      const g = e.target.closest('[data-go]');
      if (g) { this.goToPage(+g.dataset.go); if (window.innerWidth < 900) this.togglePanel(false); return; }
      const k = e.target.closest('[data-mk]');
      if (k) { const m = (this.note.marks || []).find((x) => x.p === k.dataset.mk); if (m) this.editMark(m, k); }
    };
  }
  // the PDF's own table of contents (chapters), if the book has one
  async pdfOutline() {
    if (this._outline !== undefined) return this._outline;
    this._outline = null;
    if (!this.note.pdf) return null;
    try {
      const d = await pdf.doc(this.note.pdf);
      const raw = await d.getOutline();
      if (!raw || !raw.length) return null;
      const where = new Map();
      this.note.pages.forEach((p, i) => { if (p.k === 'p' && !where.has(p.n)) where.set(p.n, i); });
      const out = [];
      let count = 0;
      const walk = async (items, depth) => {
        for (const it of items) {
          if (++count > 1500) return;
          let i = -1;
          try {
            let dest = it.dest;
            if (typeof dest === 'string') dest = await d.getDestination(dest);
            if (Array.isArray(dest) && dest[0]) {
              const n = typeof dest[0] === 'number' ? dest[0] : await d.getPageIndex(dest[0]);
              i = where.has(n) ? where.get(n) : -1;
            }
          } catch (e) {}
          out.push({ title: String(it.title || '').slice(0, 160), depth, i });
          if (it.items && it.items.length && depth < 4) await walk(it.items, depth + 1);
        }
      };
      await walk(raw, 0);
      this._outline = out;
    } catch (e) { this._outline = null; }
    return this._outline;
  }
  async fillToc(list) {
    list.innerHTML = `<p class="muted sm">${t('লোড হচ্ছে…')}</p>`;
    const o = await this.pdfOutline();
    if (this.ptab !== 'toc') return;
    list.innerHTML = (o || []).map((x) => `<button class="tocrow" data-go="${x.i}" ${x.i < 0 ? 'disabled' : ''} style="padding-left:${12 + x.depth * 16}px"><span translate="no">${esc(x.title)}</span>${x.i >= 0 ? `<small>${bn(x.i + 1)}</small>` : ''}</button>`).join('');
    list.onclick = (e) => {
      const g = e.target.closest('[data-go]');
      if (g && +g.dataset.go >= 0) { this.goToPage(+g.dataset.go); if (window.innerWidth < 900) this.togglePanel(false); }
    };
  }

  // ---------- pages panel ----------
  togglePanel(on, tab) {
    const want = on === undefined ? !this.panel.classList.contains('on') : on;
    this.panel.classList.toggle('on', want);
    if (tab) this.ptab = tab;
    if (want) { this.paintPtab(); this.fillPanel(); }
    else if (this.pio) { this.pio.disconnect(); this.pio = null; $('.ppl', this.panel).innerHTML = ''; }
  }
  paintPtab() {
    const tab = this.ptab || 'pages';
    $$('.ptab [data-pt]', this.panel).forEach((b) => b.classList.toggle('on', b.dataset.pt === tab));
    $('.ppf', this.panel).hidden = tab !== 'pages';
    $('.ppl', this.panel).classList.toggle('lst', tab !== 'pages');
    if (!this.ptabBound) {
      this.ptabBound = true;
      $('.ptab', this.panel).onclick = (e) => { const b = e.target.closest('[data-pt]'); if (!b) return; this.ptab = b.dataset.pt; this.paintPtab(); this.fillPanel(); };
      this.pdfOutline().then((o) => { const tb = $('.ptab [data-pt="toc"]', this.panel); if (tb) tb.hidden = !(o && o.length); });
    }
  }
  fillPanel() {
    const list = $('.ppl', this.panel);
    if ((this.ptab || 'pages') === 'marks') { if (this.pio) { this.pio.disconnect(); this.pio = null; } this.fillMarks(list); return; }
    if (this.ptab === 'toc') { if (this.pio) { this.pio.disconnect(); this.pio = null; } this.fillToc(list); return; }
    const cur = this.curPage();
    if (this.pio) this.pio.disconnect();
    list.innerHTML = this.note.pages.map((p, i) => `<div class="ppi ${i === cur ? 'on' : ''}" data-i="${i}">
      <button class="ppt" data-go="${i}" style="aspect-ratio:${p.w}/${p.h};background:${p.k === 'b' ? this.paperColor() : '#fff'}" aria-label="${t('পেজ')} ${i + 1}"></button>
      <div class="ppn"><span>${this.markOf(i) ? `<i class="bmdot" style="--c:${safeColor(this.markOf(i).c)}"></i>` : ''}${bn(i + 1)}</span><button class="ib sm" data-pm="${i}" aria-label="${t('পেজের অপশন')}">${icon('more')}</button></div></div>`).join('');
    this.pio = new IntersectionObserver((ents) => {
      for (const en of ents) if (en.isIntersecting) { this.pio.unobserve(en.target); this.thumbInto(+en.target.dataset.go, en.target); }
    }, { root: list, rootMargin: '200px' });
    $$('.ppt', list).forEach((x) => this.pio.observe(x));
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
      if (m) this.pageMenu(+m.dataset.pm);
    };
    const on = list.querySelector('.ppi.on');
    if (on) on.scrollIntoView({ block: 'center' });
  }
  async thumbInto(i, box) {
    const p = this.note.pages[i];
    if (!p) return;
    const vb = `viewBox="0 0 ${p.w} ${p.h}" preserveAspectRatio="none"`;
    if (p.k === 'p') {
      const cv = document.createElement('canvas');
      cv.className = 'thc';
      box.append(cv);
      pdf.render(this.note.pdf, p.n, cv, Math.min(1, 190 / p.w)).catch(() => {});
    } else if (p.k === 'i') {
      const buf = await store.get('files', p.f);
      if (buf) { const img = new Image(); img.className = 'thc'; img.src = URL.createObjectURL(new Blob([buf], { type: p.mime || 'image/jpeg' })); img.onload = () => URL.revokeObjectURL(img.src); box.append(img); }
    } else if (this.paperStyle() !== 'blank') box.insertAdjacentHTML('beforeend', `<svg class="ink" ${vb}><rect class="pat" width="${p.w}" height="${p.h}" fill="url(#pat-${this.paperStyle()})"/></svg>`);
    if (p.objs && p.objs.length) {
      const layer = document.createElement('div');
      layer.className = 'objs';
      const k = box.clientWidth / p.w || 0.3;
      Object.assign(layer.style, { width: p.w + 'px', height: p.h + 'px', transform: `scale(${k})` });
      layer.append(...p.objs.map((o) => this.objEl(o)));
      box.append(layer);
    }
    const strokes = this.inkOf(p.id);
    const hl = strokes.filter((s) => s.t === 'hl').map((s) => this.pathHTML(s)).join('');
    const ik = strokes.filter((s) => s.t !== 'hl').map((s) => this.pathHTML(s)).join('');
    box.insertAdjacentHTML('beforeend', `<svg class="ink hlv" ${vb}><g class="hl">${hl}</g></svg><svg class="ink ikv" ${vb}><g class="ik">${ik}</g></svg>`);
  }

  // Is it safe to swap this note for a newer copy from another device right now?
  busy() {
    return !!(this.dirtyP.size || this.metaDirty || this.tedit || this.d || this.sel || this.crop || this.rec || this.player || this.closing || this.pinch || this.pan
      || performance.now() - (this.lastInput || 0) < 2500);
  }
  viewState() { return { zoom: this.zoom, sx: this.sx, sy: this.sy, tool: this.tool }; }

  // ---------- close ----------
  async close() {
    if (this.closing) return;
    this.closing = true;
    closePopover();
    if (this.rec) await this.stopRec();
    this.closePlayer();
    if (this.crop) this.endCrop('cancel');
    if (this.tedit) this.commitText();
    await this.flush();
    try {
      // only a real edit counts as a change for sync; just reading a note does not
      if (this.savedAny || !this.note.thumb) this.note.thumb = await io.makeThumb(this.note, this.ink);
      this.note.lastPage = this.curPage();
      await store.put('notes', this.cleanNoteForSave(), undefined, !this.savedAny);
    } catch (e) {}
    if (this.untrack) this.untrack();
    this.destroy();
    this.onClose && this.onClose();
  }
  destroy() {
    this.closed = true;
    if (this.rec) { clearInterval(this.rec.saveI); clearInterval(this.rec.tick); try { this.rec.mr.stop(); } catch (e) {} this.rec.stream.getTracks().forEach((tr) => tr.stop()); this.rec = null; }
    this.closePlayer();
    this.off.forEach((f) => f());
    this.off = [];
    this.stopInertia();
    if (this.pio) this.pio.disconnect();
    for (const el of this.els) this.unbuildEl(el);
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.live.width = this.live.height = 0;
    Editor.all.delete(this);
    if (Editor.active === this) Editor.active = [...Editor.all][0] || null;
    if (this.note.pdf && ![...Editor.all].some((x) => x.note.pdf === this.note.pdf)) pdf.release(this.note.pdf);
    this.root.innerHTML = '';
  }
}
