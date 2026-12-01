// Study modules: flashcards with spaced repetition (incl. image occlusion), the AI study assistant,
// highlight summary, PDF text selection helpers, note-to-note links, the study timer and reading stats.
// Each module can be switched on per plan (or bought as an add-on) — see account.MODULES.
import * as account from './account.js';
import * as store from './store.js';
import * as io from './io.js';
import * as pdfm from './pdfdoc.js';
import * as ob from './objs.js';
import { $, $$, h, esc, t, lang, bn, icon, toast, custom, ask, sheet } from './ui.js';

const api = (...a) => account.api(...a);
// AI needs the server; the free offline version (no accounts) has no AI.
export const aiPossible = () => account.enabled();
const DAY = 86400000;
const dayKey = (ts = Date.now()) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const MAS = (p) => `<img class="hmas" src="mascot/${p}.webp" alt="">`;
const fmtMin = (sec) => { const m = Math.round(sec / 60); return m < 60 ? t('{0} মিনিট', bn(m)) : t('{0} ঘণ্টা {1} মিনিট', bn(Math.floor(m / 60)), bn(m % 60)); };
function rich(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>'); }
const openNoteAt = (id, page) => window.dispatchEvent(new CustomEvent('cn-open', { detail: { id, page } }));
async function copyText(s) { try { await navigator.clipboard.writeText(s); toast(t('কপি হয়েছে')); } catch (e) { prompt(t('কপি করুন'), s); } }

// =====================================================================
// Text of a PDF page, with each character's position (for text selection and highlight summary)
// =====================================================================
const charCache = new Map(); // `${pdf}:${n}` -> Promise<lines>
let mctx = null;
export function pageChars(note, p) {
  if (!p || p.k !== 'p' || !note.pdf) return Promise.resolve([]);
  const key = note.pdf + ':' + p.n + ':' + p.w;
  if (charCache.has(key)) return charCache.get(key);
  const pr = (async () => {
    const d = await pdfm.doc(note.pdf);
    const L = await pdfm.pdfjs();
    const pg = await d.getPage(p.n + 1);
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    const kx = p.w / vp.width, ky = p.h / vp.height;
    if (!mctx) mctx = document.createElement('canvas').getContext('2d');
    const items = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) { if (it.hasEOL && items.length) items[items.length - 1].eol = true; continue; }
      const m = L.Util.transform(vp.transform, it.transform);
      const fh = Math.hypot(m[2], m[3]);
      if (!fh || Math.abs(m[1]) > Math.abs(m[0]) * 0.2) continue; // skip rotated text
      const x = m[4] * kx, base = m[5] * ky, w = (it.width || 0) * kx, hh = fh * ky;
      // spread the item's width over its characters by their rough relative widths
      mctx.font = `100px ${(tc.styles[it.fontName] && tc.styles[it.fontName].fontFamily) || 'sans-serif'}`;
      const chs = [...it.str];
      const ws = chs.map((c) => Math.max(1, mctx.measureText(c).width));
      const tot = ws.reduce((a, b) => a + b, 0);
      let cx = x;
      const cs = chs.map((c, j) => { const cw = (ws[j] / tot) * w; const o = { ch: c, x0: cx, x1: cx + cw }; cx += cw; return o; });
      items.push({ x0: x, x1: x + w, y0: base - hh * 0.82, y1: base + hh * 0.22, h: hh, cs, eol: !!it.hasEOL });
    }
    // group into lines (similar baseline), in reading order
    items.sort((a, b) => (Math.abs(a.y1 - b.y1) < Math.min(a.h, b.h) * 0.5 ? a.x0 - b.x0 : a.y1 - b.y1));
    const lines = [];
    for (const it of items) {
      const ln = lines[lines.length - 1];
      if (ln && Math.abs(ln.y1 - it.y1) < Math.min(ln.h, it.h) * 0.5 && it.x0 >= ln.x1 - it.h) {
        if (it.x0 - ln.x1 > it.h * 0.15 && ln.cs.length && ln.cs[ln.cs.length - 1].ch !== ' ') ln.cs.push({ ch: ' ', x0: ln.x1, x1: it.x0, gap: true });
        ln.cs.push(...it.cs); ln.x1 = it.x1; ln.y0 = Math.min(ln.y0, it.y0); ln.y1 = Math.max(ln.y1, it.y1); ln.h = Math.max(ln.h, it.h);
      } else lines.push({ ...it, cs: it.cs.slice() });
    }
    return lines;
  })().catch(() => []);
  charCache.set(key, pr);
  if (charCache.size > 60) charCache.delete(charCache.keys().next().value);
  return pr;
}
// Plain text of a page: PDF text plus typed text boxes, in reading order.
export async function pageText(note, p) {
  const lines = await pageChars(note, p);
  let txt = lines.map((l) => l.cs.map((c) => c.ch).join('')).join('\n');
  const typed = (p.objs || []).filter((o) => o.t === 'tx' && o.text.trim()).sort((a, b) => a.y - b.y).map((o) => o.text).join('\n');
  if (typed) txt += (txt ? '\n' : '') + typed;
  return txt.replace(/[ \t]+/g, ' ').trim();
}
// Characters inside a rectangle (page units), as text
export function textInBox(lines, x0, y0, x1, y1) {
  const out = [];
  for (const l of lines) {
    const cy = (l.y0 + l.y1) / 2;
    if (cy < y0 || cy > y1) continue;
    const s = l.cs.filter((c) => (c.x0 + c.x1) / 2 >= x0 && (c.x0 + c.x1) / 2 <= x1).map((c) => c.ch).join('').trim();
    if (s) out.push(s);
  }
  return out.join(' ');
}

// =====================================================================
// Reading stats (always counted, on this device) + study timer
// =====================================================================
let stats = null, statsT = null;
async function loadStats() { if (!stats) stats = (await store.get('kv', 'stats')) || { days: {} }; return stats; }
function saveStats() { clearTimeout(statsT); statsT = setTimeout(() => store.put('kv', stats, 'stats', true), 1500); }
function today() { const k = dayKey(); stats.days[k] = stats.days[k] || { s: 0, pg: 0, n: {}, seen: {} }; return stats.days[k]; }
function trimStats() { const keys = Object.keys(stats.days).sort(); while (keys.length > 400) delete stats.days[keys.shift()]; }
// Called by the editor while a note is open
export function track(ed) {
  let lastPage = -1;
  const tick = async () => {
    if (ed.closed) return;
    await loadStats();
    const active = document.visibilityState === 'visible' && performance.now() - Math.max(ed.lastInput || 0, ed.lastMove || 0, ed.openedAt || 0) < 3 * 60000;
    if (!active) return;
    const d = today();
    d.s += 15;
    d.n[ed.note.id] = (d.n[ed.note.id] || 0) + 15;
    const i = ed.curPage();
    if (i !== lastPage) {
      lastPage = i;
      const seen = (d.seen[ed.note.id] = d.seen[ed.note.id] || []);
      if (!seen.includes(i) && seen.length < 2000) { seen.push(i); d.pg++; }
    }
    trimStats(); saveStats();
  };
  ed.openedAt = performance.now();
  const iv = setInterval(tick, 15000);
  return () => { clearInterval(iv); tick(); };
}
function streak() {
  let n = 0;
  for (let k = 0; k < 400; k++) {
    const d = stats.days[dayKey(Date.now() - k * DAY)];
    if (d && d.s >= 300) n++;
    else if (k > 0) break;
  }
  return n;
}
export async function statsPage() {
  if (!account.need('timer')) return;
  await loadStats();
  const notes = new Map((await store.all('notes')).map((n) => [n.id, n]));
  const days = [];
  for (let k = 13; k >= 0; k--) { const key = dayKey(Date.now() - k * DAY); const d = stats.days[key] || { s: 0, pg: 0 }; days.push({ key, s: d.s, pg: d.pg, lbl: new Date(Date.now() - k * DAY).toLocaleDateString(lang() === 'bn' ? 'bn-BD' : 'en-GB', { weekday: 'short' }) }); }
  const max = Math.max(600, ...days.map((d) => d.s));
  const td = stats.days[dayKey()] || { s: 0, pg: 0, n: {} };
  const week = {};
  for (let k = 0; k < 7; k++) { const d = stats.days[dayKey(Date.now() - k * DAY)]; if (d) for (const [id, s] of Object.entries(d.n || {})) week[id] = (week[id] || 0) + s; }
  const top = Object.entries(week).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const wk = days.slice(7).reduce((a, d) => a + d.s, 0), wpg = days.slice(7).reduce((a, d) => a + d.pg, 0);
  const box = h(`<div class="stp"><div class="hlph">${MAS('yay')}<div><b>${t('পড়ার হিসাব')}</b><small>${t('এই ডিভাইসে')}</small></div><button class="ib" data-x>${icon('close')}</button></div>
    <div class="stgrid"><div><small>${t('আজ')}</small><b>${fmtMin(td.s)}</b><span>${t('{0} পেজ', bn(td.pg))}</span></div><div><small>${t('এই সপ্তাহে')}</small><b>${fmtMin(wk)}</b><span>${t('{0} পেজ', bn(wpg))}</span></div><div><small>${t('টানা পড়া')}</small><b>${t('{0} দিন', bn(streak()))}</b><span>${t('দিনে ৫ মিনিট+')}</span></div></div>
    <h4>${t('গত ১৪ দিন (মিনিট)')}</h4><div class="stbars">${days.map((d) => `<div title="${esc(d.key)}: ${esc(fmtMin(d.s))}, ${bn(d.pg)}"><i style="height:${Math.round((d.s / max) * 100)}%"></i><small>${esc(d.lbl)}</small></div>`).join('')}</div>
    <h4>${t('এই সপ্তাহে বেশি পড়া নোট')}</h4><div class="sttop">${top.map(([id, s]) => `<button class="li" data-n="${esc(id)}"><span>${esc((notes.get(id) || {}).title || t('মুছে ফেলা নোট'))}</span><small>${esc(fmtMin(s))}</small></button>`).join('') || `<p class="muted">${t('এখনো হিসাব নেই। নোট পড়লে এখানে জমা হবে।')}</p>`}</div>
    <div class="mrow"><button class="btn primary" data-timer>${icon('play')}<span>${t('পড়ার টাইমার')}</span></button></div></div>`);
  const close = custom(box, { cls: 'hlpwrap' });
  box.onclick = (e) => {
    if (e.target.closest('[data-x]')) close();
    const n = e.target.closest('[data-n]'); if (n && notes.has(n.dataset.n)) { close(); openNoteAt(n.dataset.n); }
    if (e.target.closest('[data-timer]')) { close(); timerMenu(); }
  };
}

// ---------- the study timer (Pomodoro) ----------
let tm = null; // { phase: 'focus' | 'break', end, left (when paused), focus, brk, round }
let tmIv = null, chip = null;
function tmSave() { try { localStorage.setItem('cn-timer', JSON.stringify(tm)); } catch (e) {} }
function tmLoad() { try { tm = JSON.parse(localStorage.getItem('cn-timer') || 'null'); } catch (e) { tm = null; } if (tm) paintChip(); }
function beep() {
  try {
    const A = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25, 0.5].forEach((d) => { const o = A.createOscillator(), g = A.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.0001, A.currentTime + d); g.gain.exponentialRampToValueAtTime(0.3, A.currentTime + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, A.currentTime + d + 0.2); o.connect(g).connect(A.destination); o.start(A.currentTime + d); o.stop(A.currentTime + d + 0.22); });
  } catch (e) {}
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
function paintChip() {
  if (!tm) { if (chip) chip.remove(); chip = null; clearInterval(tmIv); tmIv = null; return; }
  if (!chip) {
    chip = h(`<button class="tmchip" aria-label="${t('পড়ার টাইমার')}"><i></i><span></span></button>`);
    chip.onclick = () => timerMenu();
    document.body.append(chip);
  }
  const left = tm.end ? Math.max(0, tm.end - Date.now()) : tm.left;
  const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
  chip.classList.toggle('brk', tm.phase === 'break');
  chip.classList.toggle('paused', !tm.end);
  $('span', chip).textContent = `${tm.phase === 'break' ? t('বিরতি') : t('পড়া')} ${bn(m)}:${bn(String(s).padStart(2, '0'))}`;
  if (tm.end && left <= 0) {
    beep();
    const wasFocus = tm.phase === 'focus';
    if (wasFocus) tm.round++;
    tm.phase = wasFocus ? 'break' : 'focus';
    tm.end = Date.now() + (wasFocus ? (tm.round % 4 === 0 ? tm.brk * 3 : tm.brk) : tm.focus) * 60000;
    tmSave();
    toast(wasFocus ? t('দারুণ! এবার {0} মিনিট বিরতি।', bn(tm.round % 4 === 0 ? tm.brk * 3 : tm.brk)) : t('বিরতি শেষ, আবার পড়া শুরু।'), 5000);
  }
  if (!tmIv) tmIv = setInterval(paintChip, 1000);
}
export function timerMenu() {
  if (!account.need('timer')) return;
  if (tm) {
    sheet(t('পড়ার টাইমার'), [
      tm.end ? { label: t('থামান (পজ)'), icon: 'pause', on: () => { tm.left = Math.max(0, tm.end - Date.now()); tm.end = 0; tmSave(); paintChip(); } }
        : { label: t('আবার চালান'), icon: 'play', on: () => { tm.end = Date.now() + tm.left; tmSave(); paintChip(); } },
      { label: tm.phase === 'focus' ? t('এখনই বিরতি') : t('বিরতি বাদ দিন'), icon: 'fwdarrow', on: () => { tm.end = Date.now(); tmSave(); paintChip(); } },
      { label: t('পড়ার হিসাব দেখুন'), icon: 'list', on: () => statsPage() },
      { label: t('টাইমার বন্ধ করুন'), icon: 'stop', danger: true, on: () => { tm = null; localStorage.removeItem('cn-timer'); paintChip(); } },
    ]);
    return;
  }
  const start = (focus, brk) => { tm = { phase: 'focus', end: Date.now() + focus * 60000, focus, brk, round: 0 }; tmSave(); paintChip(); toast(t('{0} মিনিট মন দিয়ে পড়ুন। শেষ হলে জানাব।', bn(focus))); };
  sheet(t('পড়ার টাইমার'), [
    { label: t('পমোডোরো: ২৫ মিনিট পড়া, ৫ মিনিট বিরতি'), icon: 'play', on: () => start(25, 5) },
    { label: t('লম্বা: ৫০ মিনিট পড়া, ১০ মিনিট বিরতি'), icon: 'play', on: () => start(50, 10) },
    { label: t('ছোট: ১৫ মিনিট পড়া, ৩ মিনিট বিরতি'), icon: 'play', on: () => start(15, 3) },
    { label: t('নিজে ঠিক করুন…'), icon: 'edit', on: async () => { const v = prompt(t('কত মিনিট পড়বেন?'), '40'); const m = Math.max(1, Math.min(240, parseInt(v, 10) || 0)); if (m) start(m, Math.max(2, Math.round(m / 5))); } },
    { label: t('পড়ার হিসাব দেখুন'), icon: 'list', on: () => statsPage() },
  ]);
}

// =====================================================================
// Flashcards with spaced repetition
// card: { id, deck, title, kind: 'img'|'text', note, pid, box, masks, target, front, back,
//         created, due, ivl (days), ef, reps, lapses, step }
// =====================================================================
let cards = null;
async function loadCards() { if (!cards) { const d = (await store.get('kv', 'cards')) || {}; cards = Array.isArray(d.cards) ? d.cards : []; } return cards; }
async function saveCards() { await store.put('kv', { v: 1, cards }, 'cards', true); paintDue(); }
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
export async function dueCount() { await loadCards(); const n = Date.now(); return cards.filter((c) => c.due <= n).length; }
let dueCache = 0;
export function dueBanner() {
  if (!dueCache || !account.can('cards')) return '';
  return `<div class="banner cardb"><div>${icon('tape')}<p><b>${t('আজ {0}টা কার্ড রিভিশন বাকি', bn(dueCache))}</b> ${t('ঠিক দিনে রিভিশন দিলে মনে থাকে অনেক দিন।')}</p></div><button class="btn primary sm" data-a="review">${t('শুরু করুন')}</button></div>`;
}
async function paintDue() { dueCache = await dueCount(); window.dispatchEvent(new Event('cn-due')); }
export async function init() { await loadCards(); dueCache = cards.filter((c) => c.due <= Date.now()).length; tmLoad(); }

function newCard(o) { return { id: uid(), created: Date.now(), due: Date.now(), ivl: 0, ef: 2.5, reps: 0, lapses: 0, step: 0, ...o }; }
// grade: 0 again, 1 hard, 2 good, 3 easy
function schedule(c, g, now = Date.now()) {
  const x = { ...c };
  const learning = x.reps === 0 || x.step < 2 || x.relearn;
  if (learning) {
    if (g === 0) { x.step = 0; x.due = now + 60000; }
    else if (g === 1) { x.due = now + 6 * 60000; }
    else if (g === 2) { x.step = (x.step || 0) + 1; if (x.step >= 2) { x.ivl = x.relearn ? Math.max(1, x.ivl) : 1; x.relearn = false; x.due = now + x.ivl * DAY; } else x.due = now + 10 * 60000; }
    else { x.step = 2; x.relearn = false; x.ivl = Math.max(x.ivl || 0, 4); x.due = now + x.ivl * DAY; }
  } else {
    if (g === 0) { x.lapses++; x.ef = Math.max(1.3, x.ef - 0.2); x.ivl = Math.max(1, Math.round(x.ivl * 0.3)); x.relearn = true; x.step = 0; x.due = now + 10 * 60000; }
    else if (g === 1) { x.ef = Math.max(1.3, x.ef - 0.15); x.ivl = Math.max(x.ivl + 1, Math.round(x.ivl * 1.2)); x.due = now + x.ivl * DAY; }
    else if (g === 2) { x.ivl = Math.max(x.ivl + 1, Math.round(x.ivl * x.ef)); x.due = now + x.ivl * DAY; }
    else { x.ef += 0.15; x.ivl = Math.max(x.ivl + 2, Math.round(x.ivl * x.ef * 1.3)); x.due = now + x.ivl * DAY; }
  }
  x.reps++;
  x.last = now;
  return x;
}
function whenText(ms) {
  if (ms < 3600000) return t('{0} মি.', bn(Math.max(1, Math.round(ms / 60000))));
  const d = Math.round(ms / DAY);
  if (d < 1) return t('{0} ঘ.', bn(Math.round(ms / 3600000)));
  if (d < 31) return t('{0} দিন', bn(d));
  if (d < 365) return t('{0} মাস', bn(Math.round(d / 30)));
  return t('{0} বছর', bn(Math.round(d / 365 * 10) / 10));
}

// ----- making cards from a note -----
function contextBox(p, masks, whole) {
  if (whole) return [0, 0, p.w, p.h];
  const u = masks.reduce((a, m) => [Math.min(a[0], m[0]), Math.min(a[1], m[1]), Math.max(a[2], m[2]), Math.max(a[3], m[3])], [1e9, 1e9, -1e9, -1e9]);
  const H = Math.max(140, (u[3] - u[1]) * 2.2);
  return [0, Math.max(0, u[1] - H), p.w, Math.min(p.h, u[3] + H)];
}
const sameMasks = (a, b) => a.length === b.length && a.every((m, i) => m.every((v, j) => Math.abs(v - b[i][j]) < 1));
async function addImageCards(ed, pid, masks, { each, whole }) {
  await loadCards();
  const p = ed.pageOf(pid);
  const box = contextBox(p, masks, whole);
  const i = ed.byId.get(pid);
  const title = `${ed.note.title} · ${t('পেজ {0}', bn(i + 1))}`;
  const targets = each ? masks.map((_, k) => k) : [-1];
  let added = 0;
  for (const target of targets) {
    if (cards.some((c) => c.note === ed.note.id && c.pid === pid && c.target === target && sameMasks(c.masks, masks))) continue;
    cards.push(newCard({ deck: ed.note.id, title, kind: 'img', note: ed.note.id, pid, box, masks, target }));
    added++;
  }
  await saveCards();
  return added;
}
// From the lasso: the circled part is hidden on the front of the card.
export async function cardFromSelection(ed) {
  if (!account.need('cards') || !ed.sel) return;
  await ed.flush();
  const pid = ed.sel.pid;
  const objs = ed.selObjs();
  const tapes = objs.filter((o) => o.t === 'tp');
  let masks, each = false;
  if (tapes.length && !ed.sel.ids.size && tapes.length === objs.length) { masks = tapes.map((o) => [o.x, o.y, o.x + o.w, o.y + o.h]); each = tapes.length > 1; }
  else { const [x0, y0, x1, y1] = ed.sel.bb; masks = [[x0 - 3, y0 - 3, x1 + 3, y1 + 3]]; }
  const n = await addImageCards(ed, pid, masks, { each, whole: each });
  ed.clearSel();
  toast(n ? t('{0}টা কার্ড বানানো হলো। লাইব্রেরি > ফ্ল্যাশকার্ড এ রিভিশন দিন।', bn(n)) : t('এই কার্ড আগেই আছে'), 4000);
}
// Every study tape on a page becomes a card (image occlusion: the others stay covered).
export async function cardsFromTapes(ed, i) {
  if (!account.need('cards')) return;
  const p = ed.note.pages[i];
  const tapes = (p.objs || []).filter((o) => o.t === 'tp');
  if (!tapes.length) { toast(t('এই পেজে কোনো স্টাডি টেপ নেই। আগে টেপ দিয়ে লেবেল বা উত্তর ঢেকে দিন।'), 4500); return; }
  await ed.flush();
  tapes.sort((a, b) => a.y - b.y || a.x - b.x);
  const n = await addImageCards(ed, p.id, tapes.map((o) => [o.x, o.y, o.x + o.w, o.y + o.h]), { each: true, whole: true });
  toast(n ? t('{0}টা কার্ড বানানো হলো (প্রতিটা টেপ একটা কার্ড)।', bn(n)) : t('এই কার্ডগুলো আগেই আছে'), 4000);
}
export async function addTextCards(list, deck, title) {
  await loadCards();
  let n = 0;
  for (const c of list) {
    if (!c.front || !c.back) continue;
    if (cards.some((x) => x.kind === 'text' && x.front === c.front && x.deck === deck)) continue;
    cards.push(newCard({ deck, title, kind: 'text', front: c.front.slice(0, 600), back: c.back.slice(0, 1200), note: c.note || null, pid: c.pid || null }));
    n++;
  }
  await saveCards();
  return n;
}

// ----- drawing a picture card -----
const pageCvCache = new Map();
async function pageImage(noteId, pid, W) {
  const key = noteId + ':' + pid + ':' + W;
  if (pageCvCache.has(key)) return pageCvCache.get(key);
  const pr = (async () => {
    const note = await store.get('notes', noteId);
    const p = note && note.pages.find((x) => x.id === pid);
    if (!p) return null;
    const inkMap = await store.inkForNote(noteId);
    const k = Math.min(3, W / p.w);
    const cv = await io.pageCanvas(note, p, inkMap.get(p.id), k, { tapes: false });
    return { cv, k, p };
  })().catch(() => null);
  pageCvCache.set(key, pr);
  if (pageCvCache.size > 4) { const old = pageCvCache.keys().next().value; pageCvCache.get(old).then((r) => { if (r) r.cv.width = r.cv.height = 0; }); pageCvCache.delete(old); }
  return pr;
}
async function drawCard(c, cv, reveal, W) {
  const r = await pageImage(c.note, c.pid, Math.round(W * Math.min(2, window.devicePixelRatio || 1)));
  if (!r) return false;
  const { k } = r;
  const [bx0, by0, bx1, by1] = c.box;
  const sw = (bx1 - bx0) * k, sh = (by1 - by0) * k;
  cv.width = Math.round(sw); cv.height = Math.round(sh);
  const ctx = cv.getContext('2d');
  ctx.drawImage(r.cv, bx0 * k, by0 * k, sw, sh, 0, 0, sw, sh);
  c.masks.forEach((m, i) => {
    const x = (m[0] - bx0) * k, y = (m[1] - by0) * k, w = (m[2] - m[0]) * k, hh = (m[3] - m[1]) * k;
    const isT = c.target === -1 || c.target === i;
    ctx.save();
    if (reveal && isT) { ctx.strokeStyle = '#2e7d32'; ctx.lineWidth = 3; ctx.setLineDash([8, 5]); ctx.strokeRect(x, y, w, hh); }
    else {
      ctx.fillStyle = isT ? '#e4572e' : '#f4a261';
      if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, w, hh, 6); ctx.fill(); } else ctx.fillRect(x, y, w, hh);
      if (isT) { ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.max(14, Math.min(hh * 0.7, 40))}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', x + w / 2, y + hh / 2); }
    }
    ctx.restore();
  });
  return true;
}

// ----- decks and review -----
export async function cardsHome() {
  if (!account.need('cards')) return;
  await loadCards();
  const now = Date.now();
  const decks = new Map();
  for (const c of cards) {
    const d = decks.get(c.deck) || { id: c.deck, title: c.title ? c.title.split(' · ')[0] : t('কার্ড'), total: 0, due: 0, fresh: 0 };
    d.total++; if (c.due <= now) d.due++; if (!c.reps) d.fresh++;
    decks.set(c.deck, d);
  }
  const notes = new Map((await store.all('notes')).map((n) => [n.id, n]));
  for (const d of decks.values()) if (notes.has(d.id)) d.title = notes.get(d.id).title;
  const all = [...decks.values()].sort((a, b) => b.due - a.due || a.title.localeCompare(b.title));
  const due = cards.filter((c) => c.due <= now).length;
  const box = h(`<div class="stp"><div class="hlph">${MAS('book')}<div><b>${t('ফ্ল্যাশকার্ড')}</b><small>${t('মোট {0}টা কার্ড', bn(cards.length))}</small></div><button class="ib" data-x>${icon('close')}</button></div>
    <div class="cdue"><b>${bn(due)}</b><span>${t('টা কার্ড আজ রিভিশন বাকি')}</span><button class="btn primary" data-all ${due ? '' : 'disabled'}>${icon('play')}<span>${t('রিভিশন শুরু')}</span></button></div>
    <div class="list decks">${all.map((d) => `<div class="deck"><button class="li" data-d="${esc(d.id)}"><span>${esc(d.title)}</span><small>${d.due ? `<em class="dd">${bn(d.due)}</em> ` : ''}${t('{0}টা', bn(d.total))}</small></button><button class="ib sm" data-dm="${esc(d.id)}" aria-label="${t('আরো')}">${icon('more')}</button></div>`).join('') ||
      `<div class="cempty">${MAS('think')}<p>${t('এখনো কোনো কার্ড নেই।')}</p><ul><li>${t('নোটে লাসো দিয়ে কোনো অংশ ঘিরে "কার্ড" চাপুন: ওই অংশ ঢাকা থাকবে, মনে করে বলতে হবে।')}</li><li>${t('অ্যানাটমির ছবিতে লেবেলগুলো স্টাডি টেপ দিয়ে ঢেকে ⋯ মেনু > "টেপ থেকে ফ্ল্যাশকার্ড" চাপুন।')}</li><li>${t('স্টাডি সহকারী দিয়ে PDF পেজ থেকে প্রশ্ন-উত্তর কার্ড বানান।')}</li></ul></div>`}</div>
    <div class="mrow"><button class="btn ghost" data-new>${icon('plus')}<span>${t('নিজে কার্ড লিখুন')}</span></button></div></div>`);
  const close = custom(box, { cls: 'hlpwrap' });
  box.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.x !== undefined) close();
    else if (b.dataset.all !== undefined) { close(); review(null); }
    else if (b.dataset.d) { close(); review(b.dataset.d); }
    else if (b.dataset.new !== undefined) { close(); writeCard(); }
    else if (b.dataset.dm) {
      const id = b.dataset.dm, d = decks.get(id);
      sheet(d.title, [
        { label: t('সব কার্ড এখনই রিভিশন'), icon: 'play', on: () => { close(); review(id, true); } },
        { label: t('কার্ডগুলো দেখুন / মুছুন'), icon: 'list', on: () => { close(); browse(id, d.title); } },
        notes.has(id) ? { label: t('নোটটা খুলুন'), icon: 'note', on: () => { close(); openNoteAt(id); } } : null,
        { label: t('পুরো ডেক মুছুন'), icon: 'trash', danger: true, on: async () => { if (await ask({ title: t('"{0}" এর সব কার্ড মুছবেন?', d.title), ok: t('মুছুন'), danger: true })) { cards = cards.filter((c) => c.deck !== id); await saveCards(); close(); cardsHome(); } } },
      ]);
    }
  };
}
async function writeCard() {
  const box = h(`<form class="hform">${MAS('book')}<h3>${t('নতুন কার্ড')}</h3>
    <div class="hfld"><div class="hfl">${t('প্রশ্ন (সামনে)')}</div><textarea class="inp ta" name="f" rows="3" required></textarea></div>
    <div class="hfld"><div class="hfl">${t('উত্তর (পেছনে)')}</div><textarea class="inp ta" name="b" rows="3" required></textarea></div>
    <div class="mrow"><button type="button" class="btn ghost" data-c>${t('বাতিল')}</button><button class="btn primary">${t('সেভ ও আরেকটা')}</button></div></form>`);
  const close = custom(box);
  $('[data-c]', box).onclick = () => close();
  box.onsubmit = async (e) => {
    e.preventDefault();
    const n = await addTextCards([{ front: box.f.value.trim(), back: box.b.value.trim() }], 'mine', t('আমার কার্ড'));
    toast(n ? t('কার্ড যোগ হয়েছে') : t('এই কার্ড আগেই আছে'));
    box.f.value = ''; box.b.value = ''; box.f.focus();
  };
}
async function browse(deck, title) {
  const list = cards.filter((c) => c.deck === deck);
  const box = h(`<div class="stp"><div class="hlph">${MAS('book')}<div><b>${esc(title)}</b><small>${t('{0}টা কার্ড', bn(list.length))}</small></div><button class="ib" data-x>${icon('close')}</button></div>
    <div class="list">${list.map((c) => `<div class="deck"><div class="li"><span>${c.kind === 'text' ? esc(c.front) : esc(c.title) + (c.target >= 0 ? ' · ' + t('টেপ {0}', bn(c.target + 1)) : '')}</span><small>${c.reps ? t('পরের বার: {0}', esc(new Date(c.due).toLocaleDateString(lang() === 'bn' ? 'bn-BD' : 'en-GB'))) : t('নতুন')}</small></div><button class="ib sm" data-del="${c.id}" aria-label="${t('মুছুন')}">${icon('trash')}</button></div>`).join('')}</div></div>`);
  const close = custom(box, { cls: 'hlpwrap' });
  box.onclick = async (e) => {
    if (e.target.closest('[data-x]')) close();
    const d = e.target.closest('[data-del]');
    if (d) { cards = cards.filter((c) => c.id !== d.dataset.del); await saveCards(); d.closest('.deck').remove(); }
  };
}
export async function review(deck, all) {
  if (!account.need('cards')) return;
  await loadCards();
  const now = Date.now();
  let queue = cards.filter((c) => (!deck || c.deck === deck) && (all || c.due <= now)).sort((a, b) => a.due - b.due).slice(0, 300);
  if (!queue.length) { toast(t('এখন রিভিশনের কিছু নেই। দারুণ!')); return; }
  let done = 0;
  const box = h(`<div class="rv"><div class="rvh"><button class="ib" data-x aria-label="${t('বন্ধ')}">${icon('close')}</button><div class="rvp"><i></i></div><span class="rvn"></span></div>
    <div class="rvc"></div><div class="rvb"></div></div>`);
  const close = custom(box, { cls: 'rvwrap', sticky: true });
  const W = Math.min(900, window.innerWidth - 32);
  const show = async () => {
    const c = queue[0];
    $('.rvn', box).textContent = t('{0}টা বাকি', bn(queue.length));
    $('.rvp i', box).style.width = Math.round((done / (done + queue.length)) * 100) + '%';
    if (!c) {
      $('.rvc', box).innerHTML = `<div class="rvdone">${MAS('yay')}<h3>${t('আজকের রিভিশন শেষ!')}</h3><p class="muted">${t('{0}টা কার্ড দেখেছেন। কাল আবার আসুন।', bn(done))}</p></div>`;
      $('.rvb', box).innerHTML = `<button class="btn primary" data-x>${t('শেষ')}</button>`;
      return;
    }
    const body = $('.rvc', box);
    const face = async (reveal) => {
      if (c.kind === 'text') body.innerHTML = `<div class="rvt"><div class="rvq">${rich(c.front)}</div>${reveal ? `<hr><div class="rva">${rich(c.back)}</div>` : ''}</div>`;
      else {
        body.innerHTML = `<canvas class="rvi"></canvas><small class="muted">${esc(c.title)}</small>`;
        const ok = await drawCard(c, $('canvas', body), reveal, W);
        if (!ok) body.innerHTML = `<p class="muted">${t('এই কার্ডের নোট বা পেজ আর নেই।')}</p>`;
      }
    };
    await face(false);
    $('.rvb', box).innerHTML = `${c.note ? `<button class="btn ghost" data-open>${icon('note')}<span>${t('নোটে দেখুন')}</span></button>` : ''}<button class="btn primary big" data-show>${t('উত্তর দেখুন')}</button>`;
    box._grade = null;
    box._show = async () => {
      await face(true);
      const opts = [[0, t('আবার'), 'again'], [1, t('কঠিন'), 'hard'], [2, t('ভালো'), 'good'], [3, t('সহজ'), 'easy']];
      $('.rvb', box).innerHTML = opts.map(([g, l, cls]) => `<button class="btn rg ${cls}" data-g="${g}"><b>${l}</b><small>${whenText(schedule(c, g).due - Date.now())}</small></button>`).join('');
      box._grade = async (g) => {
        const nc = schedule(c, g);
        const ix = cards.findIndex((x) => x.id === c.id);
        if (ix >= 0) cards[ix] = nc;
        queue.shift();
        if (nc.due - Date.now() < 20 * 60000) queue.splice(Math.min(queue.length, 4), 0, nc); // see it again soon
        else done++;
        await saveCards();
        show();
      };
    };
  };
  box.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.x !== undefined) { close(); return; }
    if (b.dataset.show !== undefined) box._show();
    if (b.dataset.g !== undefined && box._grade) box._grade(+b.dataset.g);
    if (b.dataset.open !== undefined) { const c = queue[0]; close(); store.get('notes', c.note).then((n) => { const i = n ? n.pages.findIndex((p) => p.id === c.pid) : -1; openNoteAt(c.note, Math.max(0, i)); }); }
  };
  const key = (e) => {
    if (!document.body.contains(box)) { document.removeEventListener('keydown', key); return; }
    if (e.key === ' ' && $('[data-show]', box)) { e.preventDefault(); box._show(); }
    else if (/^[1-4]$/.test(e.key) && box._grade) box._grade(+e.key - 1);
  };
  document.addEventListener('keydown', key);
  show();
}

// =====================================================================
// AI study assistant
// =====================================================================
const AIERR = (e) => ({ ai_limit: t('আজকের AI ব্যবহারের সীমা শেষ। কাল আবার চেষ্টা করুন।'), ai_busy: t('এখন অনেক ভিড়, একটু পরে চেষ্টা করুন।'), no_text: t('এই পেজে পড়ার মতো লেখা পাওয়া যায়নি।'), plan_needed: t('প্ল্যানের মেয়াদ শেষ।'), feature_off: t('AI পড়ার সহকারী আপনার প্ল্যানে নেই।'), ai_off: t('AI এখন বন্ধ আছে।') }[e.code] || (navigator.onLine ? t('উত্তর আনা যায়নি। আবার চেষ্টা করুন।') : t('ইন্টারনেট নেই। সংযোগ চালু করে আবার চেষ্টা করুন।')));
export async function assistant(ed, i = ed.curPage(), preset) {
  if (!aiPossible()) { toast(t('AI এখন বন্ধ আছে।')); return; }
  if (!account.need('ai')) return;
  const p = ed.note.pages[i];
  let text = await pageText(ed.note, p);
  // also allow the next page when one page is too short
  const box = h(`<div class="hlp ast"><div class="hlph">${MAS('think')}<div><b>${t('AI পড়ার সহকারী')}</b><small>${esc(ed.note.title)} · ${t('পেজ {0}', bn(i + 1))}</small></div><button class="ib" data-x>${icon('close')}</button></div>
    <div class="hlpm"><div class="astbtns">
      <button class="abtn" data-t="summary">${icon('list')}<b>${t('সারাংশ')}</b><small>${t('পেজের মূল কথা')}</small></button>
      <button class="abtn" data-t="mcq">${icon('check')}<b>${t('MCQ / SBA')}</b><small>${t('নিজেকে পরীক্ষা')}</small></button>
      <button class="abtn" data-t="cards">${icon('tape')}<b>${t('ফ্ল্যাশকার্ড')}</b><small>${t('প্রশ্ন-উত্তর কার্ড')}</small></button>
      <button class="abtn" data-t="define">${icon('search')}<b>${t('টার্মের মানে')}</b><small>${t('কঠিন শব্দ বুঝুন')}</small></button>
    </div>
    ${text.length < 40 ? `<p class="acwarn">${t('এই পেজে পড়ার মতো লেখা পাওয়া যায়নি। হাতের লেখা হলে আগে লাসো দিয়ে ঘিরে "টাইপ করুন" চাপুন। শব্দের মানে আর প্রশ্ন তবু করা যাবে।')}</p>` : ''}
    <div class="astout"></div></div>
    <form class="hlpf"><textarea rows="1" maxlength="1500" placeholder="${t('এই পেজ নিয়ে প্রশ্ন করুন…')}"></textarea><button class="btn primary" aria-label="${t('পাঠান')}">${icon('fwdarrow')}</button></form></div>`);
  const close = custom(box, { cls: 'hlpwrap' });
  const out = $('.astout', box), ta = $('textarea', box);
  const history = [];
  const busy = (on) => { $$('.abtn, .hlpf button', box).forEach((b) => { b.disabled = on; }); if (on) out.insertAdjacentHTML('beforeend', `<div class="hb ai busy">${MAS('think')}<div class="hdots"><i></i><i></i><i></i></div></div>`); else $$('.busy', out).forEach((x) => x.remove()); out.parentElement.scrollTop = out.parentElement.scrollHeight; };
  const left = (r) => (r.left != null ? `<small class="aleft">${t('আজ আর {0} বার', bn(r.left))}</small>` : '');
  const call = async (task, q) => {
    busy(true);
    try { return await api('/ai', { task, q, context: text.slice(0, 15000), lang: lang(), history: task === 'ask' ? history.slice(-6) : undefined }); }
    catch (e) { out.insertAdjacentHTML('beforeend', `<div class="hb ai">${MAS('oops')}<div>${esc(AIERR(e))}</div></div>`); return null; }
    finally { busy(false); }
  };
  const run = async (task, q) => {
    if (task === 'define' && !q) { q = (prompt(t('কোন শব্দ বা টার্ম?')) || '').trim(); if (!q) return; }
    if (task === 'ask' || task === 'define') out.insertAdjacentHTML('beforeend', `<div class="hb me"><div>${esc(q)}</div></div>`);
    const r = await call(task, q);
    if (!r) return;
    if (task === 'mcq') renderMcq(out, r.questions, left(r));
    else if (task === 'cards') renderCards(out, r.cards, ed, i, left(r));
    else {
      if (task === 'ask') history.push({ role: 'user', text: q }, { role: 'model', text: r.text });
      const el = h(`<div class="hb ai">${MAS(task === 'summary' ? 'book' : 'hello')}<div>${rich(r.text)}<div class="aacts"><button class="lnk" data-copy>${icon('copy')}${t('কপি')}</button>${task === 'summary' ? `<button class="lnk" data-tocard>${icon('tape')}${t('কার্ড বানান')}</button>` : ''}${left(r)}</div></div></div>`);
      $('[data-copy]', el).onclick = () => copyText(r.text);
      const tc = $('[data-tocard]', el); if (tc) tc.onclick = () => run('cards');
      out.append(el);
    }
    out.parentElement.scrollTop = out.parentElement.scrollHeight;
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.x !== undefined) close();
    else if (b.dataset.t) run(b.dataset.t);
  });
  $('form', box).onsubmit = (e) => { e.preventDefault(); const q = ta.value.trim(); if (!q) return; ta.value = ''; run('ask', q); };
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('form', box).requestSubmit(); } });
  if (preset) run(preset.task, preset.q);
}
function renderMcq(out, qs, foot) {
  const el = h(`<div class="mcq">${qs.map((q, k) => `<div class="mq" data-k="${k}"><b>${bn(k + 1)}. ${esc(q.q)}</b>${q.options.map((o, j) => `<button class="mo" data-j="${j}"><i>${'ABCDEF'[j]}</i><span>${esc(o)}</span></button>`).join('')}<p class="why" hidden>${esc(q.why)}</p></div>`).join('')}<div class="mscore"></div>${foot}</div>`);
  let right = 0, answered = 0;
  el.onclick = (e) => {
    const b = e.target.closest('.mo');
    if (!b) return;
    const qd = b.closest('.mq');
    if (qd.classList.contains('done')) return;
    const q = qs[+qd.dataset.k], j = +b.dataset.j;
    qd.classList.add('done');
    $$('.mo', qd).forEach((x) => { const jj = +x.dataset.j; if (jj === q.answer) x.classList.add('ok'); else if (jj === j) x.classList.add('bad'); });
    $('.why', qd).hidden = !q.why;
    answered++; if (j === q.answer) right++;
    if (answered === qs.length) $('.mscore', el).innerHTML = `${MAS(right === qs.length ? 'yay' : 'thumbs')}<b>${t('{0}টার মধ্যে {1}টা ঠিক', bn(qs.length), bn(right))}</b>`;
  };
  out.append(el);
}
function renderCards(out, list, ed, i, foot) {
  const el = h(`<div class="aicards">${list.map((c, k) => `<label class="aic"><input type="checkbox" checked data-k="${k}"><div><b>${esc(c.front)}</b><span>${esc(c.back)}</span></div></label>`).join('')}
    <div class="mrow"><button class="btn primary" data-add>${icon('plus')}<span>${t('ডেকে যোগ করুন')}</span></button></div>${foot}</div>`);
  $('[data-add]', el).onclick = async (e) => {
    if (!account.can('cards')) { account.need('cards'); return; }
    const pick = $$('input[data-k]', el).filter((x) => x.checked).map((x) => ({ ...list[+x.dataset.k], note: ed.note.id, pid: ed.note.pages[i].id }));
    const n = await addTextCards(pick, ed.note.id, ed.note.title);
    e.target.closest('button').disabled = true;
    toast(t('{0}টা কার্ড যোগ হয়েছে', bn(n)));
  };
  out.append(el);
}

// =====================================================================
// Highlight summary: every highlight and bookmark of a note, with page numbers
// =====================================================================
export async function highlightSummary(ed) {
  if (!account.need('hls')) return;
  await ed.flush();
  const note = ed.note;
  const marks = new Map((note.marks || []).map((m) => [m.p, m]));
  const pages = [];
  toast(t('হাইলাইট খোঁজা হচ্ছে…'), 1500);
  for (let i = 0; i < note.pages.length; i++) {
    const p = note.pages[i];
    const hls = ed.inkOf(p.id).filter((s) => s.t === 'hl');
    const m = marks.get(p.id);
    if (!hls.length && !m) continue;
    const items = [];
    if (hls.length) {
      const lines = p.k === 'p' ? await pageChars(note, p) : [];
      // join highlight strokes that sit on the same text line
      const boxes = hls.map((s) => { const b = ink_bbox(s); return { b, c: s.c }; }).sort((a, b) => a.b[1] - b.b[1] || a.b[0] - b.b[0]);
      for (const { b, c } of boxes) {
        const txt = lines.length ? textInBox(lines, b[0] - 2, b[1] - 2, b[2] + 2, b[3] + 2) : '';
        const last = items[items.length - 1];
        if (last && last.c === c && txt && last.text && b[1] - last.y < 40) { last.text += ' ' + txt; last.y = b[3]; continue; }
        items.push({ c, text: txt, y: b[3], hand: !txt });
      }
    }
    pages.push({ i, mark: m, items: items.filter((x) => x.text || x.hand) });
  }
  const hand = pages.reduce((a, p) => a + p.items.filter((x) => x.hand).length, 0);
  const count = pages.reduce((a, p) => a + p.items.filter((x) => !x.hand).length, 0);
  const box = h(`<div class="stp hls"><div class="hlph">${MAS('book')}<div><b>${t('হাইলাইট সামারি')}</b><small>${esc(note.title)} · ${lang() === 'en' ? `${count} highlight${count === 1 ? '' : 's'}, ${marks.size} bookmark${marks.size === 1 ? '' : 's'}` : t('{0}টা হাইলাইট, {1}টা বুকমার্ক', bn(count), bn(marks.size))}</small></div><button class="ib" data-x>${icon('close')}</button></div>
    <div class="hlsl">${pages.map((pg) => `<div class="hlsp"><button class="hlspn" data-go="${pg.i}">${t('পেজ {0}', bn(pg.i + 1))}${pg.mark ? ` <span class="mkc" style="--c:${esc(pg.mark.c)}">${icon('bookmark')}${esc(pg.mark.n || t('বুকমার্ক'))}</span>` : ''}</button>
      ${pg.items.map((x) => (x.hand ? `<p class="hlh muted">${t('(হাতের লেখা বা ছবিতে হাইলাইট)')}</p>` : `<p class="hlq" style="--c:${esc(x.c)}">${esc(x.text)}</p>`)).join('')}</div>`).join('') || `<div class="cempty">${MAS('think')}<p>${t('এই নোটে এখনো কোনো হাইলাইট বা বুকমার্ক নেই।')}</p></div>`}</div>
    ${pages.length ? `<div class="mrow"><button class="btn ghost" data-copy>${icon('copy')}<span>${t('কপি')}</span></button><button class="btn primary" data-pdf>${icon('pdf')}<span>${t('PDF নিন')}</span></button></div>` : ''}
    ${hand ? `<p class="acfine">${t('হাতের লেখার ওপর হাইলাইটের লেখা পড়া যায় না; শুধু পেজ নম্বর দেখানো হয়েছে।')}</p>` : ''}</div>`);
  const close = custom(box, { cls: 'hlpwrap' });
  const asText = () => `${note.title}\n\n` + pages.map((pg) => `${t('পেজ {0}', pg.i + 1)}${pg.mark ? ' · ' + (pg.mark.n || t('বুকমার্ক')) : ''}\n` + pg.items.filter((x) => !x.hand).map((x) => '• ' + x.text).join('\n')).join('\n\n');
  box.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.x !== undefined) close();
    else if (b.dataset.go) { close(); ed.goToPage(+b.dataset.go); }
    else if (b.dataset.copy !== undefined) copyText(asText());
    else if (b.dataset.pdf !== undefined) {
      if (!account.need('export')) return;
      b.disabled = true;
      try { const blob = await summaryPdf(note.title, pages); await io.deliver(blob, io.fileName(note.title + ' - ' + t('হাইলাইট')) + '.pdf', 'application/pdf'); }
      catch (er) { console.error(er); toast(t('PDF বানানো যায়নি')); }
      b.disabled = false;
    }
  };
}
function ink_bbox(s) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let k = 0; k < s.p.length; k += 3) { x0 = Math.min(x0, s.p[k]); x1 = Math.max(x1, s.p[k]); y0 = Math.min(y0, s.p[k + 1]); y1 = Math.max(y1, s.p[k + 1]); } const r = s.w / 2; return [x0 - r, y0 - r, x1 + r, y1 + r]; }
// Text pages drawn by the browser (so Bangla shapes correctly), then put into a PDF.
async function summaryPdf(title, pages) {
  const PL = await import('./vendor/pdf-lib.mjs');
  const doc = await PL.PDFDocument.create();
  doc.setTitle(title + ' - Highlights'); doc.setCreator('Crowning Notes');
  const W = 595, H = 842, K = 2, M = 48;
  const font = '"Kohinoor Bangla", "Noto Sans Bengali", -apple-system, "Segoe UI", Arial, sans-serif';
  let cv, ctx, y;
  const pagesOut = [];
  const newPage = () => { cv = document.createElement('canvas'); cv.width = W * K; cv.height = H * K; ctx = cv.getContext('2d'); ctx.scale(K, K); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); y = M; pagesOut.push(cv); };
  const need = (hh) => { if (y + hh > H - M) newPage(); };
  const para = (text, size, color, bar, bold) => {
    ctx.font = `${bold ? 700 : 400} ${size}px ${font}`;
    const lines = ob.wrapLines(ctx, text, W - M * 2 - (bar ? 14 : 0));
    for (const ln of lines) {
      need(size * 1.5);
      if (bar) { ctx.fillStyle = bar; ctx.globalAlpha = 0.85; ctx.fillRect(M, y + 2, 4, size * 1.3); ctx.globalAlpha = 1; }
      ctx.fillStyle = color; ctx.font = `${bold ? 700 : 400} ${size}px ${font}`; ctx.textBaseline = 'top';
      ctx.fillText(ln, M + (bar ? 14 : 0), y);
      y += size * 1.5;
    }
  };
  newPage();
  para(title, 20, '#13315c', null, true);
  para(t('হাইলাইট ও বুকমার্ক') + ' · Crowning Notes', 11, '#6b7280');
  y += 10;
  for (const pg of pages) {
    need(40); y += 8;
    para(t('পেজ {0}', bn(pg.i + 1)) + (pg.mark ? '  ·  ' + (pg.mark.n || t('বুকমার্ক')) : ''), 13, '#1f5fbf', null, true);
    for (const x of pg.items) para(x.hand ? t('(হাতের লেখায় হাইলাইট)') : x.text, 12, x.hand ? '#9ca3af' : '#1b1f24', x.hand ? null : x.c);
  }
  for (const c of pagesOut) {
    const png = await new Promise((r) => c.toBlob(r, 'image/png'));
    const img = await doc.embedPng(await png.arrayBuffer());
    const pg = doc.addPage([W, H]);
    pg.drawImage(img, { x: 0, y: 0, width: W, height: H });
    c.width = c.height = 0;
  }
  return new Blob([await doc.save()], { type: 'application/pdf' });
}

// =====================================================================
// PDF text selection: exact highlight, copy, meaning, translate
// =====================================================================
// Called by the editor with page-space points; returns the selected characters per line.
export function selectRange(lines, a, b) {
  const pos = (pt) => {
    let bi = -1, bd = 1e9;
    lines.forEach((l, i) => { const d = pt.y < l.y0 ? l.y0 - pt.y : pt.y > l.y1 ? pt.y - l.y1 : 0; if (d < bd) { bd = d; bi = i; } });
    if (bi < 0) return null;
    const l = lines[bi];
    let ci = l.cs.findIndex((c) => pt.x < (c.x0 + c.x1) / 2);
    if (ci < 0) ci = l.cs.length;
    return { li: bi, ci };
  };
  let A = pos(a), B = pos(b);
  if (!A || !B) return [];
  if (B.li < A.li || (B.li === A.li && B.ci < A.ci)) [A, B] = [B, A];
  const segs = [];
  for (let li = A.li; li <= B.li; li++) {
    const l = lines[li];
    const from = li === A.li ? A.ci : 0, to = li === B.li ? B.ci : l.cs.length;
    const cs = l.cs.slice(from, Math.max(from, to));
    while (cs.length && cs[0].ch === ' ') cs.shift();
    while (cs.length && cs[cs.length - 1].ch === ' ') cs.pop();
    if (!cs.length) continue;
    segs.push({ x0: cs[0].x0, x1: cs[cs.length - 1].x1, y0: l.y0, y1: l.y1, text: cs.map((c) => c.ch).join('') });
  }
  return segs;
}
export function selText(segs) { return segs.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim(); }
// One straight highlighter stroke per line, sized to the text
export function hlStrokes(segs, color, mkId) {
  return segs.map((s) => {
    const hgt = (s.y1 - s.y0) * 1.04, cy = (s.y0 + s.y1) / 2, pad = hgt * 0.42;
    let x0 = s.x0 + pad, x1 = s.x1 - pad;
    if (x1 < x0) { x0 = x1 = (s.x0 + s.x1) / 2; }
    return { id: mkId(), t: 'hl', c: color, w: Math.round(hgt * 100) / 100, p: [x0, cy, 0.5, (x0 + x1) / 2, cy, 0.5, x1, cy, 0.5].map((v) => Math.round(v * 100) / 100), u: 1 };
  });
}
export async function lookUp(word, context) {
  word = word.trim();
  if (aiPossible() && account.can('ai')) {
    const box = h(`<div class="hlp ast"><div class="hlph">${MAS('think')}<div><b>${esc(word.slice(0, 60))}</b><small>${t('মানে ও ব্যাখ্যা')}</small></div><button class="ib" data-x>${icon('close')}</button></div><div class="hlpm"><div class="hb ai">${MAS('think')}<div class="hdots"><i></i><i></i><i></i></div></div></div></div>`);
    const close = custom(box, { cls: 'hlpwrap small' });
    $('[data-x]', box).onclick = () => close();
    try {
      const r = await api('/ai', { task: 'define', q: word.slice(0, 300), context: (context || '').slice(0, 3000), lang: lang() });
      $('.hlpm', box).innerHTML = `<div class="hb ai">${MAS('hello')}<div>${rich(r.text)}<div class="aacts"><button class="lnk" data-tr>${icon('globe')}Google ${t('অনুবাদ')}</button><button class="lnk" data-cp>${icon('copy')}${t('কপি')}</button></div></div></div>`;
      $('[data-tr]', box).onclick = () => translate(word);
      $('[data-cp]', box).onclick = () => copyText(r.text);
    } catch (e) { $('.hlpm', box).innerHTML = `<div class="hb ai">${MAS('oops')}<div>${esc(AIERR(e))}</div></div>`; }
    return;
  }
  // without the AI module: a free English dictionary, then Google
  if (/^[A-Za-z-]{2,40}$/.test(word) && navigator.onLine) {
    try {
      const r = await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(word.toLowerCase()));
      if (r.ok) {
        const d = (await r.json())[0];
        const defs = (d.meanings || []).slice(0, 3).map((m) => `<p><i>${esc(m.partOfSpeech)}</i> ${esc((m.definitions[0] || {}).definition || '')}</p>`).join('');
        const box = h(`<div><h3>${esc(d.word)} <small class="muted">${esc(d.phonetic || '')}</small></h3>${defs}<div class="mrow"><button class="btn ghost" data-tr>${t('বাংলায় অনুবাদ')}</button><button class="btn primary" data-x>${t('ঠিক আছে')}</button></div></div>`);
        const close = custom(box);
        $('[data-x]', box).onclick = () => close();
        $('[data-tr]', box).onclick = () => translate(word);
        return;
      }
    } catch (e) {}
  }
  translate(word);
}
export function translate(text) { window.open('https://translate.google.com/?sl=auto&tl=' + (lang() === 'en' ? 'en' : 'bn') + '&op=translate&text=' + encodeURIComponent(text.slice(0, 1500)), '_blank', 'noopener'); }

// =====================================================================
// Links to other notes
// =====================================================================
export async function linkPicker(ed) {
  if (!account.need('links')) return;
  const all = (await store.all('notes')).filter((n) => !n.trash).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const box = h(`<div class="stp"><div class="hlph">${icon('note')}<div><b>${t('অন্য নোটের লিংক')}</b><small>${t('কোন নোটের কোন পেজে যাবে')}</small></div><button class="ib" data-x>${icon('close')}</button></div>
    <input class="inp" type="search" placeholder="${t('নোট খুঁজুন…')}"><div class="list lnl"></div></div>`);
  const close = custom(box, { cls: 'hlpwrap' });
  const list = $('.lnl', box), q = $('input', box);
  const paint = () => {
    const s = q.value.trim().toLowerCase();
    list.innerHTML = all.filter((n) => !s || n.title.toLowerCase().includes(s)).slice(0, 80).map((n) => `<button class="li" data-n="${esc(n.id)}">${icon(n.pdf ? 'pdf' : 'note')}<span>${esc(n.title)}${n.id === ed.note.id ? ' · ' + t('এই নোট') : ''}</span><small>${t('{0} পেজ', bn(n.pages.length))}</small></button>`).join('');
  };
  q.oninput = paint; paint();
  box.onclick = async (e) => {
    if (e.target.closest('[data-x]')) { close(); return; }
    const b = e.target.closest('[data-n]');
    if (!b) return;
    const n = all.find((x) => x.id === b.dataset.n);
    const v = prompt(t('"{0}" এর কোন পেজে যাবে? (১ থেকে {1})', n.title, bn(n.pages.length)), '1');
    if (v === null) return;
    const pg = Math.max(1, Math.min(n.pages.length, parseInt(String(v).replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)), 10) || 1));
    close();
    ed.addLink(n, pg - 1);
  };
}
