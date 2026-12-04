// build-tag C
// Small UI helpers: dialogs, menus, toasts, icons, settings.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- language (Bangla / English) ----------
// Every piece of UI text is written in Bangla and passed through t(); in English mode
// the matching line from i18n.js is shown instead. {0}, {1}… are filled from the arguments.
import { EN } from './i18n.js';
export const lang = () => (settings().lang === 'en' ? 'en' : 'bn');
export function t(s, ...args) {
  let out = lang() === 'en' && EN[s] !== undefined ? EN[s] : s;
  if (args.length) out = out.replace(/\{(\d+)\}/g, (m, i) => (args[i] !== undefined ? args[i] : m));
  return out;
}
const BN = '০১২৩৪৫৬৭৮৯';
export const bn = (n) => (lang() === 'en' ? String(n) : String(n).replace(/[0-9]/g, (d) => BN[d]));
const LOC = () => (lang() === 'en' ? 'en-GB' : 'bn-BD');

export function fmtDate(ts) {
  const d = new Date(ts), now = new Date();
  const day = 86400000;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = d.toLocaleTimeString(LOC(), { hour: 'numeric', minute: '2-digit' });
  if (ts >= start) return t('আজ') + ' ' + time;
  if (ts >= start - day) return t('গতকাল') + ' ' + time;
  return d.toLocaleDateString(LOC(), { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
export function shortDate(ts) { return new Date(ts).toLocaleDateString(LOC(), { day: 'numeric', month: 'short' }); }
export function ago(ts) {
  if (!ts) return t('কখনো নেওয়া হয়নি');
  const days = Math.floor((Date.now() - ts) / 86400000);
  if (days <= 0) return t('আজ');
  if (days === 1) return t('গতকাল');
  return t('{0} দিন আগে', bn(days));
}
export function fmtSize(b) {
  if (b < 1024 * 1024) return bn(Math.max(1, Math.round(b / 1024))) + ' KB';
  return bn((b / 1024 / 1024).toFixed(1)) + ' MB';
}

// ---------- settings ----------
// Does a finger write? Only when the person turned finger writing on (the hand button). Until they choose,
// a finger moves the page, and the first sideways finger drag asks once (see Editor.fingerAsk).
export function fingerWrites(S = settings()) { return S.input === 'finger'; }
export function toggleFinger(S = settings()) { S.input = fingerWrites(S) ? 'pen' : 'finger'; S.inputSet = true; if (S.input === 'finger' && S.penUser) S.fingerKeep = true; saveSettings(); return S.input === 'finger'; } // turned on by hand while using a pen: they mean it
const DEF = {
  lang: 'bn',
  input: 'pen',        // 'pen' = only pencil/stylus writes, fingers scroll; 'finger' = finger also writes
  inputSet: false,     // the person chose pen-only or finger writing (or answered the one-time question)
  pressure: 'auto',    // 'auto' | 'speed'
  shapes: true,        // hold the pen still at the end of a stroke -> shape
  straightChip: false, // no pop-up after strokes: straighten from the lasso selection menu
  smooth: 1,           // 0-3: how much handwriting is smoothed when the pen lifts
  noPressure: false,   // learned: this stylus sends no pressure
  sort: 'updated',
  tools: {
    pen:    { c: '#1b1f24', w: 2.2, sw: ['#1b1f24', '#1f5fbf', '#d32f2f', '#2e7d32', '#7b3fb5'], sz: [1.4, 2.2, 3.6], custom: [] },
    fpen:   { c: '#13315c', w: 2.8, sw: ['#1b1f24', '#13315c', '#b71c1c', '#1b5e20', '#5d2a91'], sz: [1.8, 2.8, 4.4], custom: [] },
    pencil: { c: '#3b3f45', w: 1.8, sw: ['#3b3f45', '#6b7280', '#1f5fbf', '#c62828', '#8d6e63'], sz: [1.2, 1.8, 3], custom: [] },
    hl:     { c: '#ffd60a', w: 14,  sw: ['#ffd60a', '#7ee081', '#ff8fab', '#7cc4ff', '#ffb35c'], sz: [9, 14, 22], custom: [], auto: false, straight: false },
    shape:  { c: '#1b1f24', w: 2.2, sw: ['#1b1f24', '#1f5fbf', '#d32f2f', '#2e7d32', '#f57c00'], sz: [1.4, 2.2, 4], custom: [], kind: 'line' },
    text:   { c: '#1b1f24', w: 16,  sw: ['#1b1f24', '#1f5fbf', '#d32f2f', '#2e7d32', '#7b3fb5'], sz: [12, 16, 24], custom: [], font: 'sans', bold: false },
    tape:   { c: '#f4a261', w: 22,  sw: ['#f4a261', '#e76f51', '#2a9d8f', '#457b9d', '#8d99ae'], sz: [14, 22, 34], custom: [] },
    laser:  { c: '#ff3b30', w: 4,   sw: ['#ff3b30', '#34c759', '#0a84ff', '#ff9f0a', '#bf5af2'], sz: [4], custom: [] },
    eraser: { mode: 'stroke', w: 14, sz: [8, 14, 28] },
  },
  paper: { style: 'lined', color: '#ffffff' },
  favs: [],            // favourite pens [{t, c, w}]
  tagNames: {},        // names for the coloured tags
  mode: 'auto',        // 'light' | 'dark' | 'auto' (follow the device)
  comfort: false,      // Eye Comfort: warm colours
  comfortNight: false, // Eye Comfort on by itself from 7 pm to 7 am
  warm: 50,            // how warm Eye Comfort is, 0-100
  accent: '',          // own accent colour ('' = the theme's)
  btn: 'm',            // button size s / m / l
  fade: true,          // toolbar fades while writing
  wheel: true,         // finger press-and-hold opens the quick colour wheel
  dock: { pos: 'bottom', x: 0.3, y: 0.7, mini: false },
  toolOrder: null, toolHide: [],
  libView: '',         // '' = auto, 'grid' | 'list'
  tabs: [],            // recently opened notes shown as tabs
  tourDone: {},        // mascot guide already shown
  annSeen: '',         // last announcement closed
  // recDrive: undefined until asked; true = recordings also go to Google Drive
};
let S = null;
export function settings() {
  if (S) return S;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('cn-settings') || 'null'); } catch (e) { saved = null; }
  S = Object.assign(structuredClone(DEF), saved || {});
  // merge tool by tool so new options appear for people with older saved settings
  S.tools = {};
  for (const k of Object.keys(DEF.tools)) S.tools[k] = Object.assign(structuredClone(DEF.tools[k]), (saved && saved.tools && saved.tools[k]) || {});
  return S;
}
export function saveSettings() {
  try { localStorage.setItem('cn-settings', JSON.stringify(S)); } catch (e) {}
}

// ---------- toast ----------
let toastT;
export function toast(msg, ms = 2600, act) { // act: { label, on } adds a button, e.g. Undo
  let el = $('#toast');
  if (!el) { el = h('<div id="toast" role="status"></div>'); document.body.append(el); }
  el.textContent = msg;
  el.classList.toggle('act', !!act);
  if (act) { const b = document.createElement('button'); b.className = 'tact'; b.textContent = act.label; b.onclick = () => { el.classList.remove('on'); act.on(); }; el.append(b); }
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('on'), ms);
}

// ---------- modal / sheet ----------
function modal(inner, { onClose, cls = '', sticky = false } = {}) {
  const wrap = h(`<div class="modal ${cls}"><div class="mbox" role="dialog" aria-modal="true"></div></div>`);
  wrap.firstElementChild.append(inner);
  const close = (v) => { wrap.classList.remove('on'); setTimeout(() => wrap.remove(), 180); onClose && onClose(v); };
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap && !sticky) close(null); });
  document.body.append(wrap);
  requestAnimationFrame(() => wrap.classList.add('on'));
  return close;
}

export function ask({ title, message = '', ok = t('ঠিক আছে'), cancel = t('বাতিল'), danger = false }) {
  return new Promise((res) => {
    const box = h(`<div><h3>${esc(title)}</h3>${message ? `<p class="muted">${esc(message)}</p>` : ''}
      <div class="mrow"><button class="btn ghost" data-v="0">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(ok)}</button></div></div>`);
    let v = false;
    const close = modal(box, { onClose: () => res(v) });
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { v = b.dataset.v === '1'; close(); } });
  });
}

export function promptText({ title, value = '', placeholder = '', ok = t('সেভ'), pin = false, message = '' }) {
  return new Promise((res) => {
    const box = h(`<form><h3>${esc(title)}</h3>${message ? `<p class="muted">${esc(message)}</p>` : ''}<input class="inp" maxlength="120" placeholder="${esc(placeholder)}" value="${esc(value)}" ${pin ? 'type="password" inputmode="numeric" autocomplete="off"' : ''}>
      <div class="mrow"><button type="button" class="btn ghost" data-v="0">${t('বাতিল')}</button><button class="btn primary">${esc(ok)}</button></div></form>`);
    let v = null;
    const close = modal(box, { onClose: () => res(v) });
    const inp = $('input', box);
    setTimeout(() => { inp.focus(); inp.select(); }, 60);
    box.addEventListener('submit', (e) => { e.preventDefault(); v = inp.value.trim() || null; close(); });
    $('[data-v="0"]', box).onclick = () => close();
  });
}

// items: [{label, icon, danger, on}] or '-' for a divider
export function sheet(title, items) {
  const box = h(`<div class="sheet">${title ? `<h3>${esc(title)}</h3>` : ''}<div class="list"></div></div>`);
  const list = $('.list', box);
  let close;
  items.forEach((it) => {
    if (!it) return;
    if (it === '-') { list.append(h('<hr>')); return; }
    const b = h(`<button class="li ${it.danger ? 'danger' : ''}">${it.icon ? icon(it.icon) : ''}<span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</button>`);
    b.onclick = () => { close(); setTimeout(() => it.on && it.on(), 30); };
    list.append(b);
  });
  close = modal(box, { cls: 'sheetwrap' });
  return close;
}

export function custom(el, opts) { return modal(el, opts); }

// Small popover next to an anchor
export function popover(anchor, el, { onClose } = {}) {
  closePopover();
  const wrap = h('<div class="pop-wrap"><div class="pop"></div></div>');
  wrap.firstElementChild.append(el);
  document.body.append(wrap);
  const r = anchor.getBoundingClientRect();
  const pop = wrap.firstElementChild;
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let x = Math.min(window.innerWidth - pw - 8, Math.max(8, r.left + r.width / 2 - pw / 2));
  let y = r.bottom + 8;
  if (y + ph > window.innerHeight - 8) y = Math.max(8, r.top - ph - 8);
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); curPop = null; onClose && onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) { e.preventDefault(); close(); } });
  curPop = close;
  return close;
}
let curPop = null;
export function closePopover() { if (curPop) curPop(); }

// ---------- icons (24x24, stroke) ----------
const P = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  undo: '<path d="M9 7L4.5 11.5 9 16"/><path d="M5 11.5h9a5 5 0 010 10h-2"/>',
  redo: '<path d="M15 7l4.5 4.5L15 16"/><path d="M19 11.5h-9a5 5 0 000 10h2"/>',
  pen: '<path d="M4 20l1.2-4.4L15.8 5a2.1 2.1 0 013 3L8.4 18.6z"/><path d="M13.8 7l3 3"/>',
  fpen: '<path d="M12 3c3 3.5 5 6.5 5 9.2L14.5 17h-5L7 12.2C7 9.5 9 6.5 12 3z"/><path d="M12 3v8"/><circle cx="12" cy="12.2" r="1.2"/><path d="M9.5 17v3.5h5V17"/>',
  pencil: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/><path d="M4 20l1.6-.4"/>',
  hl: '<path d="M8.5 14.5l6.8-9.6a2 2 0 012.8-.4l.9.6a2 2 0 01.4 2.8L12.6 17.5z"/><path d="M8.5 14.5L7 18l2 1.4 3.6-1.9"/><path d="M4 21h8"/>',
  eraser: '<path d="M8.8 19.5L3.9 14.6a1.8 1.8 0 010-2.5l7.8-7.8a1.8 1.8 0 012.5 0l5.2 5.2a1.8 1.8 0 010 2.5l-7.5 7.5z"/><path d="M8 9.6l6.5 6.5"/><path d="M9 19.5h11"/>',
  lasso: '<path d="M7.4 15.6C4.8 14.4 3 12.4 3 10c0-3.9 4-7 9-7s9 3.1 9 7-4 7-9 7c-.8 0-1.6-.1-2.4-.2" stroke-dasharray="2.6 2.6"/><path d="M9.6 16.8c0 1.6-1.1 3.2-3.1 4.2"/><circle cx="8.3" cy="16.2" r="1.6"/>',
  pages: '<rect x="4" y="3.5" width="7" height="8" rx="1.5"/><rect x="13" y="3.5" width="7" height="8" rx="1.5"/><rect x="4" y="13.5" width="7" height="7" rx="1.5"/><rect x="13" y="13.5" width="7" height="7" rx="1.5"/>',
  share: '<path d="M12 15V3.5"/><path d="M7.5 7.5L12 3l4.5 4.5"/><path d="M7 11H5.5A1.5 1.5 0 004 12.5v7A1.5 1.5 0 005.5 21h13a1.5 1.5 0 001.5-1.5v-7a1.5 1.5 0 00-1.5-1.5H17"/>',
  more: '<circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  import: '<path d="M12 3.5V15"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M4 15.5v3A2.5 2.5 0 006.5 21h11a2.5 2.5 0 002.5-2.5v-3"/>',
  folder: '<path d="M3.5 7.5A2 2 0 015.5 5.5H10l2 2.2h6.5a2 2 0 012 2V18a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/>',
  star: '<path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.7l-5.1 2.7 1-5.6-4.1-4 5.7-.8z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  trash: '<path d="M4.5 7h15"/><path d="M9.5 7V4.8h5V7"/><path d="M6.5 7l1 13h9l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8"/>',
  dup: '<rect x="4" y="4" width="11" height="11" rx="2"/><rect x="9" y="9" width="11" height="11" rx="2"/>',
  paste: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 4.5V3h6v1.5"/><path d="M9 11h6M9 15h4"/>',
  palette: '<path d="M12 3a9 9 0 100 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.1-1.6-1.1-2.8 0-1 .8-1.6 1.8-1.6H17a4 4 0 004-4C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11.5" r="1.2"/><circle cx="10" cy="7.5" r="1.2"/><circle cx="14.5" cy="7.5" r="1.2"/>',
  paper: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 013 0V11"/><path d="M11 10V4.5a1.5 1.5 0 013 0V11"/><path d="M14 10.5V6a1.5 1.5 0 013 0v7.5c0 4-2.5 7-6.3 7-2.7 0-4.2-1.2-5.6-3.4L3.6 14a1.5 1.5 0 012.5-1.6L8 15"/>',
  shape: '<circle cx="8" cy="8" r="4.5"/><rect x="12" y="12" width="8" height="8" rx="1"/>',
  backup: '<path d="M7 18.5a4.5 4.5 0 01-.6-9 6 6 0 0111.4 1.5 3.8 3.8 0 01-.8 7.5z"/><path d="M12 16v-5.5M9.5 13L12 10.5 14.5 13"/>',
  cloud: '<path d="M7 18.5a4.5 4.5 0 01-.6-9 6 6 0 0111.4 1.5 3.8 3.8 0 01-.8 7.5z"/>',
  crop: '<path d="M7 3v14h14"/><path d="M3 7h14v14"/>',
  rotate: '<path d="M20 12a8 8 0 11-2.4-5.7L20 8.6"/><path d="M20 4v4.6h-4.6"/>',
  front: '<rect x="9" y="9" width="11" height="11" rx="1.5" fill="currentColor" fill-opacity=".25"/><path d="M15 9V5.5A1.5 1.5 0 0013.5 4h-8A1.5 1.5 0 004 5.5v8A1.5 1.5 0 005.5 15H9"/>',
  backl: '<rect x="4" y="4" width="11" height="11" rx="1.5" fill="currentColor" fill-opacity=".25"/><path d="M9 15v3.5A1.5 1.5 0 0010.5 20h8a1.5 1.5 0 001.5-1.5v-8A1.5 1.5 0 0018.5 9H15"/>',
  layers: '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5"/><path d="M3.5 16.5L12 21l8.5-4.5"/>',
  tape: '<rect x="3" y="8" width="18" height="8" rx="1.5" transform="rotate(-12 12 12)"/><path d="M7 9.5l1.5 6M11 8.7l1.5 6M15 7.9l1.5 6" opacity=".5"/>',
  laser: '<circle cx="17.5" cy="6.5" r="2.5"/><path d="M4 20l11.5-11.5"/><path d="M20.5 2.5l-1 1M22 6.5h-1.5M17.5 1v1.5"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  pause: '<rect x="7" y="5.5" width="3.5" height="13" rx="1" fill="currentColor"/><rect x="13.5" y="5.5" width="3.5" height="13" rx="1" fill="currentColor"/>',
  back10: '<path d="M5 12a7 7 0 107-7H9"/><path d="M11 2.5L8.5 5 11 7.5"/><text x="12" y="15.5" font-size="6.5" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui">10</text>',
  fwd10: '<path d="M19 12a7 7 0 11-7-7h3"/><path d="M13 2.5L15.5 5 13 7.5"/><text x="12" y="15.5" font-size="6.5" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui">10</text>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  tpl: '<rect x="4.5" y="3" width="15" height="18" rx="2"/><path d="M9.5 3v18M4.5 16h15M12 7h5M12 10h5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 018 0v3"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 017.6-1.7"/>',
  tag: '<path d="M3.5 12.2V4.5a1 1 0 011-1h7.7l8.3 8.3a1 1 0 010 1.4l-7.3 7.3a1 1 0 01-1.4 0z"/><circle cx="8" cy="8" r="1.5"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  zoombox: '<rect x="3.5" y="13" width="17" height="7.5" rx="1.5"/><rect x="8" y="4" width="7" height="4.5" rx="1"/><path d="M11.5 8.5V13"/>',
  split: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M12 4.5v15"/>',
  typeit: '<path d="M3 15c2-4 3 2 5-2s2 1 3-1"/><path d="M14 6.5h7M17.5 6.5V17"/><path d="M12.5 11.5l1.5 1.5-1.5 1.5"/>',
  fwdarrow: '<path d="M9 5l7 7-7 7"/>',
  enter: '<path d="M19 5v7a3 3 0 01-3 3H6"/><path d="M9.5 11.5L6 15l3.5 3.5"/>',
  download: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M12 7v7.5M9.3 11.8L12 14.5l2.7-2.7"/><path d="M10.5 18.5h3"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 11-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  restore: '<path d="M4 12a8 8 0 102.4-5.7L4 8.6"/><path d="M4 4v4.6h4.6"/><path d="M12 8v4.5l3 2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  move: '<path d="M3.5 7.5A2 2 0 015.5 5.5H10l2 2.2h6.5a2 2 0 012 2V18a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/><path d="M10 13.5h5M13 11l2.5 2.5L13 16"/>',
  pdf: '<path d="M6.5 3h7.5l4.5 4.5V19a2 2 0 01-2 2h-10a2 2 0 01-2-2V5a2 2 0 012-2z"/><path d="M14 3v4.5h4.5"/><path d="M8 13h1.5a1.3 1.3 0 010 2.6H8V18M12.5 18v-5h1a2.5 2.5 0 010 5z"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-9 8.5"/>',
  note: '<path d="M6.5 3h11a2 2 0 012 2v14a2 2 0 01-2 2h-11a2 2 0 01-2-2V5a2 2 0 012-2z"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/>',
  sort: '<path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5"/>',
  ruler: '<rect x="2.5" y="7.5" width="19" height="9" rx="1.5" transform="rotate(-30 12 12)"/><path d="M7.6 14.8l-1-1.7M10.2 13.3l-1.5-2.6M12.8 11.8l-1-1.7M15.4 10.3l-1.5-2.6M18 8.8l-1-1.7"/>',
  text: '<path d="M5 6.5V5h14v1.5"/><path d="M12 5v14"/><path d="M9 19h6"/>',
  line: '<path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.3"/><circle cx="19" cy="5" r="1.3"/>',
  arrow: '<path d="M5 19L19 5"/><path d="M11 5h8v8"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
  tri: '<path d="M12 4.5L20.5 19h-17z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0"/><path d="M12 17.5V21"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 015.5 7h2.3l1.5-2h5.4l1.5 2h2.3A1.5 1.5 0 0120 8.5v9a1.5 1.5 0 01-1.5 1.5h-13A1.5 1.5 0 014 17.5z"/><circle cx="12" cy="13" r="3.5"/>',
  straight: '<path d="M4 16c3-6 5 2 8-3s5 1 8-5" stroke-dasharray="2 2.4"/><path d="M4 20L20 12"/>',
  bold: '<path d="M7 5h6a3.5 3.5 0 010 7H7z"/><path d="M7 12h7a3.5 3.5 0 010 7H7z"/>',
  minus: '<path d="M5 12h14"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5S9.5 6.1 12 3.5z"/>',
  insert: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M12 8v8M8 12h8"/>',
  smooth: '<path d="M3 15c3 0 4-6 7-6s4 6 7 6 3-2 4-3"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  tablet: '<rect x="4.5" y="2.5" width="15" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".9" fill="currentColor"/>',
  logout: '<path d="M14 4.5H6.5a1.5 1.5 0 00-1.5 1.5v12a1.5 1.5 0 001.5 1.5H14"/><path d="M10 12h10M17 8.5l3.5 3.5-3.5 3.5"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.8-3.8 3.9-6 7.5-6s6.7 2.2 7.5 6"/>',
  bookmark: '<path d="M7 3.5h10a1 1 0 011 1V21l-6-4-6 4V4.5a1 1 0 011-1z"/>',
  spark: '<path d="M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.8z"/><path d="M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  timer: '<circle cx="12" cy="13.5" r="7"/><path d="M12 9.5v4l2.5 2M10 3h4M18.5 6.5l1.5-1.5"/>',
  textsel: '<path d="M5 6.5V5h7M12 5h7v1.5M12 5v14M9.5 19h5"/><path d="M3.5 21h17" stroke-dasharray="2 2"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  cards: '<rect x="3.5" y="6.5" width="13" height="13" rx="2"/><path d="M7.5 3.5h11a2 2 0 012 2v11"/><path d="M8 13h4M10 11v4"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  grip: '<circle cx="9" cy="6" r="1.3" fill="currentColor"/><circle cx="15" cy="6" r="1.3" fill="currentColor"/><circle cx="9" cy="12" r="1.3" fill="currentColor"/><circle cx="15" cy="12" r="1.3" fill="currentColor"/><circle cx="9" cy="18" r="1.3" fill="currentColor"/><circle cx="15" cy="18" r="1.3" fill="currentColor"/>',
  shrink: '<path d="M4 14h6v6M20 10h-6V4M14 10l6-6M4 20l6-6"/>',
  focus: '<path d="M4 9V5.5A1.5 1.5 0 015.5 4H9M15 4h3.5A1.5 1.5 0 0120 5.5V9M20 15v3.5a1.5 1.5 0 01-1.5 1.5H15M9 20H5.5A1.5 1.5 0 014 18.5V15"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6L6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>',
  auto: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 000-17z" fill="currentColor"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.5" cy="6.5" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="17.5" r="1" fill="currentColor"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  megaphone: '<path d="M4 10v4a1 1 0 001 1h2l7 4V5L7 9H5a1 1 0 00-1 1z"/><path d="M17.5 9a4 4 0 010 6"/><path d="M7 15l1.5 5"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.2"/><circle cx="12" cy="17" r=".9" fill="currentColor"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 13.5l1.6 1-1.8 3.1-1.8-.6a7.5 7.5 0 01-2.2 1.3L14.8 20h-3.6l-.4-1.7a7.5 7.5 0 01-2.2-1.3l-1.8.6L5 14.5l1.6-1a7.6 7.6 0 010-3L5 9.5l1.8-3.1 1.8.6a7.5 7.5 0 012.2-1.3L11.2 4h3.6l.4 1.7a7.5 7.5 0 012.2 1.3l1.8-.6L21 9.5l-1.6 1a7.6 7.6 0 010 3z"/>',
};
export function icon(name, cls = '') {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
}
