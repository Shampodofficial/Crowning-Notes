// Small UI helpers: dialogs, menus, toasts, icons, settings.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BN = '০১২৩৪৫৬৭৮৯';
export const bn = (n) => String(n).replace(/[0-9]/g, (d) => BN[d]);

export function fmtDate(t) {
  const d = new Date(t), now = new Date();
  const day = 86400000;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = d.toLocaleTimeString('bn-BD', { hour: 'numeric', minute: '2-digit' });
  if (t >= start) return 'আজ ' + time;
  if (t >= start - day) return 'গতকাল ' + time;
  return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
export function ago(t) {
  if (!t) return 'কখনো নেওয়া হয়নি';
  const days = Math.floor((Date.now() - t) / 86400000);
  if (days <= 0) return 'আজ';
  if (days === 1) return 'গতকাল';
  return bn(days) + ' দিন আগে';
}
export function fmtSize(b) {
  if (b < 1024 * 1024) return bn(Math.max(1, Math.round(b / 1024))) + ' KB';
  return bn((b / 1024 / 1024).toFixed(1)) + ' MB';
}

// ---------- settings ----------
const DEF = {
  input: 'pen',        // 'pen' = only pencil/stylus writes, fingers scroll; 'finger' = finger also writes
  pressure: 'auto',    // 'auto' | 'speed'
  shapes: true,
  noPressure: false,   // learned: this stylus sends no pressure
  sort: 'updated',
  tools: {
    pen:    { c: '#1b1f24', w: 2.2, sw: ['#1b1f24', '#1f5fbf', '#d32f2f', '#2e7d32', '#7b3fb5'], sz: [1.4, 2.2, 3.6] },
    fpen:   { c: '#13315c', w: 2.8, sw: ['#1b1f24', '#13315c', '#b71c1c', '#1b5e20', '#5d2a91'], sz: [1.8, 2.8, 4.4] },
    pencil: { c: '#3b3f45', w: 1.8, sw: ['#3b3f45', '#6b7280', '#1f5fbf', '#c62828', '#8d6e63'], sz: [1.2, 1.8, 3] },
    hl:     { c: '#ffd60a', w: 14,  sw: ['#ffd60a', '#7ee081', '#ff8fab', '#7cc4ff', '#ffb35c'], sz: [9, 14, 22] },
    eraser: { mode: 'stroke', w: 14, sz: [8, 14, 28] },
  },
  paper: { style: 'lined', color: '#ffffff' },
};
let S = null;
export function settings() {
  if (S) return S;
  try { S = JSON.parse(localStorage.getItem('cn-settings') || 'null'); } catch (e) { S = null; }
  S = Object.assign(structuredClone(DEF), S || {});
  S.tools = Object.assign(structuredClone(DEF.tools), S.tools || {});
  return S;
}
export function saveSettings() {
  try { localStorage.setItem('cn-settings', JSON.stringify(S)); } catch (e) {}
}

// ---------- toast ----------
let toastT;
export function toast(msg, ms = 2600) {
  let el = $('#toast');
  if (!el) { el = h('<div id="toast" role="status"></div>'); document.body.append(el); }
  el.textContent = msg;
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

export function ask({ title, message = '', ok = 'ঠিক আছে', cancel = 'বাতিল', danger = false }) {
  return new Promise((res) => {
    const box = h(`<div><h3>${esc(title)}</h3>${message ? `<p class="muted">${esc(message)}</p>` : ''}
      <div class="mrow"><button class="btn ghost" data-v="0">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(ok)}</button></div></div>`);
    let v = false;
    const close = modal(box, { onClose: () => res(v) });
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { v = b.dataset.v === '1'; close(); } });
  });
}

export function promptText({ title, value = '', placeholder = '', ok = 'সেভ' }) {
  return new Promise((res) => {
    const box = h(`<form><h3>${esc(title)}</h3><input class="inp" maxlength="120" placeholder="${esc(placeholder)}" value="${esc(value)}">
      <div class="mrow"><button type="button" class="btn ghost" data-v="0">বাতিল</button><button class="btn primary">${esc(ok)}</button></div></form>`);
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
  restore: '<path d="M4 12a8 8 0 102.4-5.7L4 8.6"/><path d="M4 4v4.6h4.6"/><path d="M12 8v4.5l3 2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  move: '<path d="M3.5 7.5A2 2 0 015.5 5.5H10l2 2.2h6.5a2 2 0 012 2V18a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/><path d="M10 13.5h5M13 11l2.5 2.5L13 16"/>',
  pdf: '<path d="M6.5 3h7.5l4.5 4.5V19a2 2 0 01-2 2h-10a2 2 0 01-2-2V5a2 2 0 012-2z"/><path d="M14 3v4.5h4.5"/><path d="M8 13h1.5a1.3 1.3 0 010 2.6H8V18M12.5 18v-5h1a2.5 2.5 0 010 5z"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-9 8.5"/>',
  note: '<path d="M6.5 3h11a2 2 0 012 2v14a2 2 0 01-2 2h-11a2 2 0 01-2-2V5a2 2 0 012-2z"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/>',
  sort: '<path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 13.5l1.6 1-1.8 3.1-1.8-.6a7.5 7.5 0 01-2.2 1.3L14.8 20h-3.6l-.4-1.7a7.5 7.5 0 01-2.2-1.3l-1.8.6L5 14.5l1.6-1a7.6 7.6 0 010-3L5 9.5l1.8-3.1 1.8.6a7.5 7.5 0 012.2-1.3L11.2 4h3.6l.4 1.7a7.5 7.5 0 012.2 1.3l1.8-.6L21 9.5l-1.6 1a7.6 7.6 0 010 3z"/>',
};
export function icon(name, cls = '') {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
}
