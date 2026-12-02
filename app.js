// Library screen, folders, import, backup, language, app start.
import * as store from './store.js';
import * as ink from './ink.js';
import * as io from './io.js';
import { Editor } from './editor.js';
import * as sync from './sync.js';
import * as look from './look.js';
import * as tour from './tour.js';
import * as account from './account.js';
import * as hp from './help.js';
import * as study from './study.js';
import { $, $$, h, esc, bn, t, lang, icon, toast, ask, sheet, promptText, custom, fmtDate, shortDate, ago, fmtSize, settings, saveSettings, fingerWrites, toggleFinger } from './ui.js';

const S = settings();
look.startTheme();
const lib = $('#lib');
const edWrap = $('#editor');
edWrap.innerHTML = '<div class="edpane" id="edA"></div><div class="edpane" id="edB" hidden></div>';
// the editor panes never scroll themselves (a focus jump inside could shift the whole editor sideways)
for (const p of edWrap.querySelectorAll('.edpane')) p.addEventListener('scroll', () => { if (p.scrollLeft || p.scrollTop) { p.scrollLeft = 0; p.scrollTop = 0; } });
const edRoot = $('#edA'), edRootB = $('#edB');
let editor2 = null; // the second note, when two are open side by side
let notes = [], folders = [], trashed = []; // trashed: notes in the Trash (n.trash = when they were moved there)
// days a note stays in the Trash: the person's own choice, else the admin's default (Pro), else 30. 0 = until emptied by hand
const trashDays = () => (S.trashDays !== undefined && S.trashDays !== null ? S.trashDays : S.trashDef !== undefined && S.trashDef !== null ? S.trashDef : 30);
let filter = 'all', query = '';
let searchOpen = false;
let ann = null; // announcement from announce.json
const narrowQ = matchMedia('(max-width: 760px)');
const isNarrow = () => narrowQ.matches;
let lastBackup = 0;
let editor = null;
const TAGS = [['red', '#e5484d', 'লাল'], ['orange', '#f76b15', 'কমলা'], ['yellow', '#e2b000', 'হলুদ'], ['green', '#30a46c', 'সবুজ'], ['blue', '#0090ff', 'নীল'], ['purple', '#8e4ec6', 'বেগুনি']];
const tagName = (id) => (S.tagNames && S.tagNames[id]) || t((TAGS.find((x) => x[0] === id) || [])[2] || '');
const tagColor = (id) => (TAGS.find((x) => x[0] === id) || [])[1] || '#999';
// ---- note lock (a PIN that keeps a note closed for other people using this iPad; it is not encryption) ----
const unlocked = new Set(); // PIN hashes opened in this session
async function pinHash(salt, pin) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const isLocked = (n) => !!(n && n.lock && !unlocked.has(n.lock.h));
async function unlockNote(n) {
  if (!isLocked(n)) return true;
  const pin = await promptText({ title: t('নোটটা লক করা'), message: n.title, placeholder: t('পিন দিন'), ok: t('খুলুন'), pin: true });
  if (!pin) return false;
  if ((await pinHash(n.lock.s, pin)) === n.lock.h) { unlocked.add(n.lock.h); render(); return true; }
  toast(t('পিন মেলেনি'));
  return false;
}
document.documentElement.lang = lang();
const authResult = sync.handleRedirect(); // back from Google sign-in?

// Safari page zoom off (the app does its own zoom)
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

async function load() {
  let all;
  [all, folders, lastBackup] = await Promise.all([store.all('notes'), store.all('folders'), store.get('kv', 'lastBackup')]);
  lastBackup = lastBackup || 0;
  // notes that sat in the Trash for 30 days are deleted for good (on every device, through sync)
  const keep = trashDays();
  const old = keep ? all.filter((n) => n.trash && Date.now() - n.trash > keep * 86400000) : [];
  for (const n of old) await store.deleteNoteData(n);
  if (old.length) all = all.filter((n) => !old.includes(n));
  notes = all.filter((n) => !n.trash);
  trashed = all.filter((n) => n.trash).sort((a, b) => b.trash - a.trash);
}

function sorted(list) {
  const l = list.slice();
  if (S.sort === 'title') l.sort((a, b) => a.title.localeCompare(b.title, lang()));
  else if (S.sort === 'created') l.sort((a, b) => b.created - a.created);
  else l.sort((a, b) => b.updated - a.updated);
  return l;
}

function visible() {
  let l = notes;
  if (filter === 'folders') l = [];
  else if (filter === 'fav') l = l.filter((n) => n.fav);
  else if (filter === 'trash') l = [];
  else if (filter.startsWith('tag:')) l = l.filter((n) => (n.tags || []).includes(filter.slice(4)));
  else if (filter !== 'all') l = l.filter((n) => n.folder === filter);
  if (query) { const q = query.toLowerCase(); l = l.filter((n) => n.title.toLowerCase().includes(q)); }
  return sorted(l);
}

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const sortName = () => (S.sort === 'title' ? t('নাম অনুযায়ী') : S.sort === 'created' ? t('বানানোর তারিখ') : t('সর্বশেষ এডিট'));

function render() {
  const nar = isNarrow();
  if (!nar && filter === 'folders') filter = 'all';
  const isFolder = filter !== 'all' && filter !== 'fav' && filter !== 'folders' && filter !== 'trash' && !filter.startsWith('tag:');
  const fname = filter === 'all' ? t('সব নোট') : filter === 'fav' ? t('প্রিয়') : filter === 'folders' ? t('ফোল্ডার') : filter === 'trash' ? t('ট্র্যাশ') : filter.startsWith('tag:') ? tagName(filter.slice(4)) : (folders.find((f) => f.id === filter) || {}).name || t('ফোল্ডার');
  const list = visible();
  const needBackup = notes.length && !syncFresh() && Date.now() - (lastBackup || 0) > 7 * 86400000;
  const showInstall = isIOS && !standalone && !localStorage.getItem('cn-hide-install');
  const days = lastBackup ? Math.floor((Date.now() - lastBackup) / 86400000) : 0;
  const view = S.libView || (nar ? 'list' : 'grid');
  const ptab = filter === 'fav' ? 'fav' : filter === 'all' ? 'all' : 'folders';
  S.tabs = (S.tabs || []).filter((id) => notes.some((n) => n.id === id));
  lib.classList.toggle('sopen', searchOpen || !!query);
  lib.innerHTML = `
  <header class="ltb">
    <div class="brand"><span class="logo">${icon('fpen')}</span><b>Crowning Notes</b></div>
    <label class="search">${icon('search')}<input id="q" type="search" placeholder="${t('নোট খুঁজুন')}" value="${esc(query)}" autocomplete="off"></label>
    <div class="acts">
      <button class="ib lsrch" data-a="search" aria-label="${t('নোট খুঁজুন')}">${icon('search')}</button>
      <button class="langbtn" data-a="lang" aria-label="${t('ভাষা বদলান')}" title="${t('ভাষা বদলান')}"><span class="${lang() === 'bn' ? 'on' : ''}">বাং</span><span class="${lang() === 'en' ? 'on' : ''}">EN</span></button>
      <button class="btn ghost updbtn ${pendingWorker ? 'has' : ''}" data-a="update" title="${t('নতুন আপডেট আছে কি না দেখুন')}" aria-label="${t('আপডেট')}">${icon('refresh')}<span>${t('আপডেট')}</span></button>
      ${standalone ? '' : `<button class="btn primary dlbtn" data-a="install" aria-label="${t('ডাউনলোড')}">${icon('download')}<span>${t('ডাউনলোড')}</span></button>`}
      <button class="btn ghost" data-a="import">${icon('import')}<span>Import</span></button>
      <button class="btn primary" data-a="new">${icon('plus')}<span>${t('নতুন নোট')}</span></button>
      ${account.enabled() && account.user() ? `<button class="ib helpb" data-a="help" aria-label="${t('সাহায্য')}" title="${t('সাহায্য')}"><img src="mascot/hello.webp" alt=""></button><button class="ib inbb ${hp.hasNew() ? 'dot' : ''}" data-a="inbox" aria-label="${t('বার্তা')}" title="${t('বার্তা')}">${icon('megaphone')}</button>` : ''}
      ${account.enabled() ? `<button class="ib acctb" data-a="account" aria-label="${t('আমার অ্যাকাউন্ট')}" title="${t('আমার অ্যাকাউন্ট')}">${icon('user')}</button>` : ''}
      <button class="ib syb" data-a="sync" aria-label="${t('Google Drive সিঙ্ক')}" title="${t('Google Drive সিঙ্ক')}">${icon('cloud')}</button>
      <button class="ib" data-a="menu" aria-label="${t('আরো')}">${icon('more')}</button>
    </div>
  </header>
  <div class="ptabs"><div class="seg" data-g="ptab">${[['all', 'সব নোট'], ['folders', 'ফোল্ডার'], ['fav', 'প্রিয়']].map(([k, l]) => `<button data-pt="${k}" class="${ptab === k ? 'on' : ''}">${t(l)}</button>`).join('')}</div></div>
  <div class="lbody">
    <nav class="side">
      <button class="fi ${filter === 'all' ? 'on' : ''}" data-f="all">${icon('note')}<span>${t('সব নোট')}</span><small>${bn(notes.length)}</small></button>
      <button class="fi ${filter === 'fav' ? 'on' : ''}" data-f="fav">${icon('star')}<span>${t('প্রিয়')}</span><small>${bn(notes.filter((n) => n.fav).length)}</small></button>
      <div class="fh">${t('ফোল্ডার')}</div>
      ${folderButtons('fi')}
      <button class="fi add" data-a="newfolder">${icon('plus')}<span>${t('নতুন ফোল্ডার')}</span></button>
      ${tagButtons('fi')}
      <button class="fi trf ${filter === 'trash' ? 'on' : ''}" data-f="trash">${icon('trash')}<span>${t('ট্র্যাশ')}</span><small>${trashed.length ? bn(trashed.length) : ''}</small></button>
      <div class="bk ${needBackup ? 'warn' : ''}">
        <div><b>${t('ব্যাকআপ')}</b><span>${t('শেষ: {0}', esc(ago(lastBackup)))}</span></div>
        <button class="btn ${needBackup ? 'primary' : 'ghost'} sm" data-a="backup">${icon('backup')}<span>${t('এখনই নিন')}</span></button>
      </div>
      <button class="sybox" data-a="sync"></button>
    </nav>
    <main class="main">
      ${planBanner()}
      ${study.dueBanner()}
      ${sync.status().state === 'shared' ? `<div class="banner warn sylogin"><div>${icon('cloud')}<p><b>${t('Drive সিঙ্ক থামানো হয়েছে।')}</b> ${t('আপনার Crowning Notes ফোল্ডার অন্য কেউ দেখতে পারছে। নোট এই ডিভাইসে নিরাপদে আছে।')}</p></div><button class="btn primary sm" data-a="sync">${t('ঠিক করুন')}</button></div>` : ''}
      ${syncStopped() ? `<div class="banner warn sylogin"><div>${icon('cloud')}<p><b>${t('Drive সিঙ্ক থেমে আছে।')}</b> ${t('নোট এই ডিভাইসে নিরাপদে আছে। একবার চাপলেই আবার Drive এ যাবে।')}</p></div><button class="btn primary sm" data-a="syncin">${t('আবার যুক্ত করুন')}</button></div>` : ''}
      ${ann && ann.show !== false && ann.id && ann.id !== S.annSeen ? tour.annCard(ann) : ''}
      ${showInstall ? `<div class="banner"><div>${icon('share')}<p><b>${t('অফলাইনে চালাতে Home Screen এ যোগ করুন।')}</b> ${t('Safari এর Share বাটন চাপুন, তারপর Add to Home Screen। সবসময় Home Screen এর আইকন থেকে খুলবেন, তাহলে নোট নিরাপদে থাকবে।')}</p></div><button class="ib" data-a="hideinstall" aria-label="${t('বন্ধ')}">${icon('close')}</button></div>` : ''}
      ${needBackup && notes.length ? `<div class="banner warn"><div>${icon('backup')}<p><b>${lastBackup ? t('{0} দিন ব্যাকআপ নেওয়া হয়নি।', bn(days)) : t('এখনো ব্যাকআপ নেওয়া হয়নি।')}</b> ${t('অ্যাপ মুছে গেলে বা আইপ্যাড হারালে নোট ফেরত পেতে Google Drive এ একটা কপি রাখুন।')}</p></div><button class="btn primary sm" data-a="backup">${t('ব্যাকআপ নিন')}</button></div>` : ''}
      ${filter === 'folders' ? folderList() : filter === 'trash' ? trashView(nar) : `
      ${nar && (isFolder || filter.startsWith('tag:')) ? `<button class="backf" data-f="folders">${icon('back')}<span>${t('ফোল্ডার')}</span></button>` : ''}
      <div class="mh"><h1 translate="no">${esc(fname)}${nar ? ` · ${bn(list.length)}` : ''}</h1>
        <div class="mh-r">${isFolder ? `<button class="btn ghost sm" data-a="folderopts">${icon('more')}<span>${t('ফোল্ডার')}</span></button>` : ''}
        <button class="btn ghost sm" data-a="sort" aria-label="${t('সাজানো')}">${icon('sort')}<span>${sortName()}</span></button>
        <div class="vtog"><button data-v="list" class="${view === 'list' ? 'on' : ''}" aria-label="${t('তালিকা')}">${icon('list')}</button><button data-v="grid" class="${view === 'grid' ? 'on' : ''}" aria-label="${t('গ্রিড')}">${icon('grid')}</button></div></div></div>
      ${list.length ? (view === 'list' ? `<div class="llist">${list.map(row).join('')}</div>` : `<div class="grid">${list.map(card).join('')}</div>`) : (query ? '' : empty())}`}
      ${query ? `<div class="insearch"></div>` : ''}
      ${query && !list.length ? `<div class="nores">${tour.mascot('oops')}<p class="muted">${esc(t('"{0}" নামে কোনো নোট পাওয়া যায়নি।', query))}</p></div>` : ''}
    </main>
  </div>
  <div class="pbar"><button class="btn ghost" data-a="import">${icon('import')}<span>Import</span></button><button class="btn primary" data-a="new">${icon('plus')}<span>${t('নতুন নোট')}</span></button></div>`;
  paintSync();
  const q = $('#q', lib);
  q.addEventListener('input', () => {
    const had = !!query;
    query = q.value;
    const l = visible();
    const g = $('.grid, .llist', lib);
    if (g && had && query && l.length) g.innerHTML = l.map(g.classList.contains('llist') ? row : card).join('');
    else { render(); const nq = $('#q', lib); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); }
    searchInside();
  });
  if (query) searchInside();
}
narrowQ.addEventListener && narrowQ.addEventListener('change', () => { if (!editor) render(); });

function folderButtons(cls) {
  return folders.slice().sort((a, b) => a.name.localeCompare(b.name, lang())).map((f) => `<button class="${cls} ${filter === f.id ? 'on' : ''}" data-f="${esc(f.id)}">${icon('folder')}<span translate="no">${esc(f.name)}</span><small>${bn(notes.filter((n) => n.folder === f.id).length)}</small></button>`).join('');
}
function tagButtons(cls) {
  const used = TAGS.filter(([id]) => notes.some((n) => (n.tags || []).includes(id)));
  if (!used.length) return '';
  return `<div class="${cls === 'fi' ? 'fh' : 'fhh'}">${t('ট্যাগ')}</div>` + used.map(([id, c]) => `<button class="${cls} ${filter === 'tag:' + id ? 'on' : ''}" data-f="tag:${id}"><span class="tdot" style="--c:${c}"></span><span translate="no">${esc(tagName(id))}</span><small>${bn(notes.filter((n) => (n.tags || []).includes(id)).length)}</small></button>`).join('');
}
// phone: the "Folders" tab
function folderList() {
  return `<div class="fhh">${t('ফোল্ডার')}</div>${folderButtons('frow')}
    <button class="frow" data-a="newfolder">${icon('plus')}<span>${t('নতুন ফোল্ডার')}</span></button>
    ${tagButtons('frow')}
    <button class="frow" data-f="trash">${icon('trash')}<span>${t('ট্র্যাশ')}</span><small>${trashed.length ? bn(trashed.length) : ''}</small></button>
    <div class="fhh">${t('নিরাপত্তা')}</div>
    <button class="frow" data-a="backup">${icon('backup')}<span>${t('ব্যাকআপ')}</span><small>${t('শেষ: {0}', esc(ago(lastBackup)))}</small></button>
    <button class="frow" data-a="sync">${icon('cloud')}<span>${t('Drive সিঙ্ক')}</span><small>${esc(syncHint())}</small></button>`;
}

// ---------- Trash ----------
function trashView(nar) {
  const keep = trashDays();
  const left = (n) => Math.max(1, keep - Math.floor((Date.now() - n.trash) / 86400000));
  const item = (n) => {
    const thumb = isLocked(n) ? `<div class="ph lockph">${icon('lock')}</div>` : n.thumb ? `<img src="${n.thumb}" alt="" loading="lazy">` : `<div class="ph pat-${esc(n.paper && n.paper.style)}"></div>`;
    return `<div class="lrow trow" data-id="${esc(n.id)}"><div class="lth">${thumb}</div>
      <div class="lmain"><b translate="no">${n.lock ? icon('lock', 'sm') : ''}${esc(n.title)}</b><small>${t('মোছা হয়েছে {0}', fmtDate(n.trash))}${keep ? ' · ' + t('{0} দিন পর চিরতরে মুছে যাবে', bn(left(n))) : ''}</small></div>
      <button class="btn ghost sm" data-restore="${esc(n.id)}">${icon('restore')}<span>${t('ফিরিয়ে আনুন')}</span></button>
      <button class="ib sm danger" data-purge="${esc(n.id)}" aria-label="${t('চিরতরে মুছুন')}" title="${t('চিরতরে মুছুন')}">${icon('trash')}</button></div>`;
  };
  return `${nar ? `<button class="backf" data-f="folders">${icon('back')}<span>${t('ফোল্ডার')}</span></button>` : ''}
    <div class="mh"><h1>${t('ট্র্যাশ')}${nar ? ` · ${bn(trashed.length)}` : ''}</h1>
      <div class="mh-r"><button class="btn ghost sm" data-a="trashdays">${icon('timer')}<span>${keep ? t('{0} দিন রাখা হবে', bn(keep)) : t('নিজে থেকে মুছবে না')}</span></button>${trashed.length ? `<button class="btn ghost sm danger" data-a="emptytrash">${icon('trash')}<span>${t('ট্র্যাশ খালি করুন')}</span></button>` : ''}</div></div>
    <p class="muted sm trinfo">${keep ? t('মুছে ফেলা নোট এখানে {0} দিন থাকে। এর মধ্যে যেকোনো সময় ফিরিয়ে আনা যায়, তারপর নিজে থেকেই চিরতরে মুছে যায়।', bn(keep)) : t('মুছে ফেলা নোট এখানে থাকে, নিজে থেকে মুছবে না। যেকোনো সময় ফিরিয়ে আনা বা চিরতরে মোছা যায়।')}</p>
    ${trashed.length ? `<div class="llist">${trashed.map(item).join('')}</div>`
      : `<div class="empty">${tour.mascot('thumbs', 'emas')}<h2>${t('ট্র্যাশ খালি')}</h2><p>${t('কোনো নোট মুছলে প্রথমে এখানে আসবে।')}</p></div>`}`;
}
function trashDaysMenu() {
  const cur = trashDays(), mine = S.trashDays !== undefined && S.trashDays !== null;
  const def = S.trashDef !== undefined && S.trashDef !== null ? S.trashDef : 30;
  const pick = (v) => { if (v === 'def') delete S.trashDays; else S.trashDays = v; saveSettings(); load().then(render); };
  sheet(t('ট্র্যাশে কত দিন রাখবেন?'), [
    { label: def ? t('ডিফল্ট: {0} দিন', bn(def)) : t('ডিফল্ট: নিজে থেকে মুছবে না'), icon: !mine ? 'check' : 'timer', hint: t('অ্যাপের ঠিক করা সময়'), on: () => pick('def') },
    ...[7, 15, 30, 60, 90, 180, 365].map((d) => ({ label: t('{0} দিন', bn(d)), icon: mine && cur === d ? 'check' : 'timer', on: () => pick(d) })),
    { label: t('নিজে থেকে মুছবে না'), icon: mine && cur === 0 ? 'check' : 'timer', hint: t('নিজে খালি না করা পর্যন্ত থাকবে'), on: () => pick(0) },
  ]);
}
async function trashNote(n) {
  n.trash = Date.now();
  await store.put('notes', n);
  await load(); render();
  toast(t('"{0}" ট্র্যাশে রাখা হয়েছে', n.title), 6000, { label: t('ফিরিয়ে আনুন'), on: () => restoreNote(n.id) });
}
async function restoreNote(id) {
  const n = await store.get('notes', id);
  if (!n || !n.trash) return;
  delete n.trash;
  if (n.folder && !folders.some((f) => f.id === n.folder)) n.folder = null; // its folder was deleted meanwhile
  await store.put('notes', n);
  await load(); render();
  toast(t('"{0}" ফিরিয়ে আনা হয়েছে', n.title));
}
async function purgeNote(id) {
  const n = trashed.find((x) => x.id === id);
  if (!n) return;
  if (!(await ask({ title: t('"{0}" চিরতরে মুছবেন?', n.title), message: t('এটা আর ফেরত আনা যাবে না।'), ok: t('চিরতরে মুছুন'), danger: true }))) return;
  await store.deleteNoteData(n);
  await load(); render(); toast(t('চিরতরে মুছে ফেলা হয়েছে'));
}
async function emptyTrash() {
  if (!trashed.length) return;
  if (!(await ask({ title: t('ট্র্যাশ খালি করবেন?'), message: t('{0}টা নোট চিরতরে মুছে যাবে। আর ফেরত আনা যাবে না।', bn(trashed.length)), ok: t('খালি করুন'), danger: true }))) return;
  for (const n of trashed) await store.deleteNoteData(n);
  await load(); render(); toast(t('ট্র্যাশ খালি করা হয়েছে'));
}

function row(n) {
  const thumb = isLocked(n) ? `<div class="ph lockph">${icon('lock')}</div>` : n.thumb ? `<img src="${n.thumb}" alt="" loading="lazy">` : `<div class="ph pat-${esc(n.paper && n.paper.style)}"></div>`;
  const tags = (n.tags || []).map((id) => `<span class="tdot" style="--c:${tagColor(id)}"></span>`).join('');
  return `<div class="lrow" data-id="${esc(n.id)}">
    <button class="lth" data-open="${esc(n.id)}" aria-label="${esc(t('{0} খুলুন', n.title))}">${thumb}</button>
    <button class="lmain" data-open="${esc(n.id)}"><b translate="no">${n.lock ? icon('lock', 'sm') : ''}${esc(n.title)}</b><small>${tags}${fmtDate(n.updated)} · ${t('{0} পেজ', bn(n.pages.length))}${(n.recs || []).length ? ' · ' + icon('mic', 'sm') : ''}</small></button>
    ${n.pdf ? '<span class="pdfb">PDF</span>' : ''}
    <button class="ib sm ${n.fav ? 'fav' : ''}" data-fav="${esc(n.id)}" aria-label="${t('প্রিয়')}">${icon('star')}</button>
    <button class="ib sm" data-cm="${esc(n.id)}" aria-label="${t('অপশন')}">${icon('more')}</button></div>`;
}

function card(n) {
  const thumb = isLocked(n) ? `<div class="ph lockph">${icon('lock')}</div>` : n.thumb ? `<img src="${n.thumb}" alt="" loading="lazy">` : `<div class="ph pat-${esc(n.paper && n.paper.style)}"></div>`;
  const tags = (n.tags || []).map((id) => `<span class="tdot" style="--c:${tagColor(id)}" title="${esc(tagName(id))}"></span>`).join('');
  return `<div class="card" data-id="${esc(n.id)}">
    <button class="cth" data-open="${esc(n.id)}" aria-label="${esc(t('{0} খুলুন', n.title))}">${thumb}${n.pdf ? '<span class="tag">PDF</span>' : ''}</button>
    <div class="cmeta"><div><b translate="no">${n.lock ? icon('lock', 'sm') : ''}${esc(n.title)}</b><small>${tags}${fmtDate(n.updated)} · ${t('{0} পেজ', bn(n.pages.length))}${(n.recs || []).length ? ' · ' + icon('mic', 'sm') : ''}</small></div>
    <button class="ib sm ${n.fav ? 'fav' : ''}" data-fav="${esc(n.id)}" aria-label="${t('প্রিয়')}">${icon('star')}</button>
    <button class="ib sm" data-cm="${esc(n.id)}" aria-label="${t('অপশন')}">${icon('more')}</button></div></div>`;
}

function empty() {
  if (query) return `<div class="empty"><p>${esc(t('"{0}" নামে কোনো নোট পাওয়া যায়নি।', query))}</p></div>`;
  return `<div class="empty">
    ${tour.mascot(filter === 'all' ? 'wave' : 'think', 'emas')}
    <h2>${filter === 'all' ? t('প্রথম নোটটা শুরু করুন') : t('এখানে এখনো কোনো নোট নেই')}</h2>
    <p>${t('খালি পেজে লিখুন, অথবা Files বা Google Drive থেকে PDF বা Word ফাইল এনে তার ওপর দাগান।')}</p>
    <div class="mrow c"><button class="btn primary" data-a="new">${icon('plus')}<span>${t('নতুন নোট')}</span></button><button class="btn ghost" data-a="import">${icon('import')}<span>${t('PDF / Word / ছবি Import')}</span></button></div>
  </div>`;
}

// ---------- actions ----------
const picker = h('<input type="file" multiple hidden accept="application/pdf,.pdf,image/*,.zip,application/zip,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document">');
document.body.append(picker);
picker.addEventListener('change', () => {
  const files = [...picker.files];
  picker.value = '';
  importList(files);
});

// Drag a PDF / Word / picture from Files, WhatsApp or Telegram (Split View) and drop it on the app.
// Inside an open note, pictures are placed on the page; anything else opens as a new note.
let dragDepth = 0;
const dropHint = h(`<div class="drophint" hidden><div>${icon('import')}<b>${t('এখানে ছেড়ে দিন')}</b><span>${t('PDF, Word (.docx), ছবি বা ব্যাকআপ ফাইল')}</span></div></div>`);
document.body.append(dropHint);
const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; dropHint.hidden = false; });
window.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropHint.hidden = true; });
window.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0; dropHint.hidden = true;
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  if (editor && files.every((f) => (f.type || '').startsWith('image/'))) { editor.insertImages(files); return; }
  if (editor) await editor.close();
  importList(files);
});

// Android: "Share" from WhatsApp/Telegram. The service worker keeps the files and opens ?shared=1.
// Computers: "Open with Crowning Notes" (file handlers).
async function takeShared() {
  if (new URLSearchParams(location.search).get('shared')) {
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    try {
      const c = await caches.open('cn-shared');
      const keys = await c.keys();
      const files = [];
      for (const k of keys) { const r = await c.match(k); const b = await r.blob(); files.push(new File([b], decodeURIComponent(r.headers.get('x-name') || 'file'), { type: b.type })); await c.delete(k); }
      if (files.length) setTimeout(() => importList(files), 400);
    } catch (e) {}
  }
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (p) => {
      if (!p.files || !p.files.length) return;
      const files = [];
      for (const fh of p.files) { try { files.push(await fh.getFile()); } catch (e) {} }
      if (files.length) { if (editor) await editor.close(); importList(files); }
    });
  }
}

async function importList(files) {
  if (!files.length) return false;
  if (!canAdd('import')) return false;
  const ac = new AbortController();
  const box = h(`<div class="work"><h3>${t('Import হচ্ছে')}</h3><div class="bar indet"><i></i></div><p class="muted st">${t('শুরু হচ্ছে…')}</p>
    <div class="mrow"><button class="btn ghost" data-x>${icon('back')}<span>${t('বাতিল করে ফিরে যান')}</span></button></div></div>`);
  const close = custom(box, { onClose: () => ac.abort(), sticky: true });
  const st = $('.st', box), bar = $('.bar', box), bi = $('.bar i', box);
  $('[data-x]', box).onclick = () => { st.textContent = t('বাতিল হচ্ছে…'); ac.abort(); };
  const folder = curFolder();
  const res = await io.importFiles(files, folder, (m, f) => {
    st.textContent = m;
    if (typeof f === 'number') { bar.classList.remove('indet'); bi.style.width = Math.round(f * 100) + '%'; }
  }, ac.signal);
  close();
  import('./docxconv.js').then((m) => m.cleanupLeftovers()).catch(() => {});
  if (res.cancelled) { toast(t('Import বাতিল করা হয়েছে')); await load(); render(); return; }
  await store.requestPersist();
  await load(); render();
  (async () => { for (const n of res.notes) if (n.pdf) { try { await io.indexNote(n); } catch (e) {} } })(); // ready for searching
  if (res.failed.length) await ask({ title: t('কিছু ফাইল আনা যায়নি'), message: res.failed.join('\n'), ok: t('ঠিক আছে'), cancel: t('বন্ধ') });
  if (res.restored) toast(t('{0}টা নোট ব্যাকআপ থেকে ফেরত এসেছে', bn(res.restored)));
  else if (res.notes.length === 1 && !res.failed.length) openNote(res.notes[0].id);
  else if (res.notes.length) toast(t('{0}টা নোট যোগ হয়েছে', bn(res.notes.length)));
}

const curFolder = () => (folders.some((f) => f.id === filter) ? filter : null);
// ---------- announcements: a message for everyone, from announce.json in the GitHub repo ----------
async function loadAnnounce() {
  if (!navigator.onLine) return;
  try {
    const r = await fetch('announce.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const a = await r.json();
    if (!a || typeof a !== 'object') return;
    const was = ann && ann.id;
    ann = a;
    if (a.id !== was && !editor && document.activeElement?.id !== 'q') render();
  } catch (e) {}
}

// may a new note be added? (plan active, the feature is in the plan, under the note limit)
function canAdd(feature) {
  if (!account.need(feature || 'write')) return false;
  const max = account.maxNotes();
  if (max && notes.length >= max) {
    sheet(t('আপনার প্ল্যানে সর্বোচ্চ {0}টা নোট রাখা যায়', bn(max)), [
      { label: t('প্ল্যান আপগ্রেড করুন'), icon: 'star', on: () => account.plansStep(false) },
      { label: t('এখন না'), icon: 'close', on: () => {} },
    ]);
    return false;
  }
  return true;
}
function planBanner() {
  if (!account.enabled()) return '';
  const m = account.mode();
  if (m === 'view') return `<div class="banner warn plan">${tour.mascot('think', 'bmas')}<p><b>${t('আপনার প্ল্যানের মেয়াদ শেষ।')}</b> ${t('আগের নোটগুলো শুধু দেখা যাবে। নবায়ন করলে সব আবার আগের মতো চলবে।')}</p><button class="btn primary sm" data-a="plans">${t('নবায়ন করুন')}</button></div>`;
  if (m === 'check') return `<div class="banner warn plan">${tour.mascot('oops', 'bmas')}<p><b>${t('একবার ইন্টারনেটে যাচাই করা দরকার।')}</b> ${t('ইন্টারনেট চালু করে নিচের বোতাম চাপুন। ততক্ষণ নোট শুধু দেখা যাবে।')}</p><button class="btn primary sm" data-a="recheck">${t('যাচাই করুন')}</button></div>`;
  if (m === 'full' && !account.lifetime() && account.daysLeft() <= 5) return `<div class="banner plan soft"><p><b>${t('মেয়াদ আর {0} দিন বাকি।', bn(account.daysLeft()))}</b> ${t('এখনই বাড়িয়ে নিন, কাজ থামবে না।')}</p><button class="btn primary sm" data-a="plans">${t('মেয়াদ বাড়ান')}</button></div>`;
  return '';
}
async function newNote() {
  if (!canAdd()) return;
  const folder = curFolder();
  const n = io.blankNote(t('নোট {0}', shortDate(Date.now())), folder);
  await store.put('notes', n);
  store.requestPersist();
  notes.push(n);
  openNote(n.id);
}

// ---------- note tabs (recently opened notes along the top) ----------
let switchTo = null, switchPage;
const tabsApi = {
  list: () => (S.tabs || []).map((id) => notes.find((n) => n.id === id)).filter(Boolean).map((n) => ({ id: n.id, title: n.title })),
  go: (id) => switchNote(id),
  close: (id) => closeTab(id),
};
function pushTab(id) {
  const l = (S.tabs || []).filter((x) => x !== id && notes.some((n) => n.id === x));
  l.push(id);
  while (l.length > 8) l.shift();
  S.tabs = l; saveSettings();
}
async function switchNote(id) {
  if (!editor || editor.note.id === id) return;
  const n = notes.find((x) => x.id === id);
  if (!n || !(await unlockNote(n))) return;
  switchTo = id;
  await editor.close();
}
async function closeTab(id) {
  const l = S.tabs || [];
  const j = l.indexOf(id);
  S.tabs = l.filter((x) => x !== id); saveSettings();
  if (editor && editor.note.id === id) {
    const next = S.tabs[Math.min(j, S.tabs.length - 1)];
    if (next) await switchNote(next); else await editor.close();
  } else if (editor) editor.renderTabs();
}

async function openNote(id, view, page) {
  const n = await store.get('notes', id);
  if (!n) return;
  if (!view && !(await unlockNote(n))) return;
  lib.hidden = true;
  edWrap.hidden = false;
  pushTab(id);
  editor = new Editor(edRoot, n, {
    view, page, onSplit: openSide, tabs: tabsApi,
    onReady: (ed) => { if (!(S.tourDone || {}).ed && !$('.modal')) tour.run('ed', ed.root); },
    onClose: async () => {
      if (switchTo) { const nid = switchTo, pg = switchPage; switchTo = null; switchPage = undefined; editor = null; await load(); await openNote(nid, undefined, pg); return; }
      if (editor2) { const e2 = editor2; await e2.close(); }
      editor = null; edWrap.hidden = true; lib.hidden = false; await load(); render(); applyUpdate(false); sync.kick(300); safeMoment();
    },
  });
  try { await editor.open(); paintSync(); }
  catch (e) { console.error(e); toast(t('নোট খুলতে সমস্যা হয়েছে')); editor.destroy(); editor = null; edWrap.hidden = true; lib.hidden = false; }
}

// ---------- two notes side by side ----------
async function openSide() {
  const cur = editor && editor.note.id;
  const list = notes.filter((n) => n.id !== cur && (!editor2 || n.id !== editor2.note.id)).sort((a, b) => b.updated - a.updated);
  if (!list.length) { toast(t('পাশে খোলার মতো আর কোনো নোট নেই')); return; }
  sheet(t('পাশে কোন নোট খুলবেন?'), list.slice(0, 60).map((n) => ({ label: n.title, icon: n.lock ? 'lock' : n.pdf ? 'pdf' : 'note', hint: t('{0} পেজ', bn(n.pages.length)), on: () => openSecond(n.id) })));
}
async function openSecond(id, view) {
  const n = await store.get('notes', id);
  if (!n || (!view && !(await unlockNote(n)))) return;
  if (editor2) { const old = editor2; editor2 = null; old.onClose = null; await old.close(); }
  edRootB.hidden = false;
  edWrap.classList.add('split');
  window.dispatchEvent(new Event('resize'));
  editor2 = new Editor(edRootB, n, {
    view,
    onClose: () => { editor2 = null; edRootB.hidden = true; edWrap.classList.remove('split'); window.dispatchEvent(new Event('resize')); },
  });
  try { await editor2.open(); } catch (e) { console.error(e); toast(t('নোট খুলতে সমস্যা হয়েছে')); editor2.destroy(); editor2 = null; edRootB.hidden = true; edWrap.classList.remove('split'); window.dispatchEvent(new Event('resize')); }
}

async function backup() {
  if (!notes.length) { toast(t('এখনো কোনো নোট নেই')); return; }
  const d = new Date();
  const name = `Crowning Notes ${t('ব্যাকআপ')} ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`;
  await io.workDialog(t('ব্যাকআপ তৈরি হচ্ছে'), async (prog) => ({ blob: await io.buildBackup(prog), name, mime: 'application/zip' }), async () => {
    lastBackup = Date.now();
    await store.put('kv', lastBackup, 'lastBackup');
    render();
    toast(t('ব্যাকআপ সেভ হয়েছে। Drive এ রাখলে সবচেয়ে নিরাপদ।'));
  });
}

function tagDialog(n) {
  const cur = new Set(n.tags || []);
  const box = h(`<div class="help tagdlg"><h3>${t('ট্যাগ')}</h3><p class="muted sm">${t('রং বেছে নিন। নাম বদলাতে নামের ঘরে লিখুন, সব নোটে সেই নাম দেখাবে।')}</p>
    ${TAGS.map(([id, c]) => `<label class="trow"><input type="checkbox" data-t="${id}" ${cur.has(id) ? 'checked' : ''}><span class="tdot big" style="--c:${c}"></span><input class="inp" data-n="${id}" value="${esc(tagName(id))}" maxlength="30"></label>`).join('')}
    <div class="mrow"><button class="btn primary" data-x>${t('শেষ')}</button></div></div>`);
  const close = custom(box, { onClose: async () => {
    const tags = TAGS.map(([id]) => id).filter((id) => $(`[data-t="${id}"]`, box).checked);
    S.tagNames = S.tagNames || {};
    for (const [id, , def] of TAGS) { const v = $(`[data-n="${id}"]`, box).value.trim(); if (v && v !== t(def)) S.tagNames[id] = v; else delete S.tagNames[id]; }
    saveSettings();
    const same = tags.join() === (n.tags || []).join();
    if (!same) { n.tags = tags; if (!tags.length) delete n.tags; await store.put('notes', n); }
    await load(); render();
  } });
  $('[data-x]', box).onclick = () => close();
}
async function setLock(n) {
  const p1 = await promptText({ title: t('পিন দিয়ে লক করুন'), message: t('৪ বা তার বেশি সংখ্যা দিন। পিন ভুলে গেলে নোট খোলা যাবে না, তাই মনে রাখুন।'), placeholder: t('নতুন পিন'), ok: t('পরের ধাপ'), pin: true });
  if (!p1) return;
  if (!/^\d{4,12}$/.test(p1)) { toast(t('শুধু সংখ্যা দিন, ৪ থেকে ১২টা')); return; }
  const p2 = await promptText({ title: t('আবার একই পিন দিন'), placeholder: t('পিন'), ok: t('লক করুন'), pin: true });
  if (p1 !== p2) { toast(t('দুই পিন মেলেনি')); return; }
  const salt = ink.uid() + ink.uid();
  n.lock = { s: salt, h: await pinHash(salt, p1) };
  unlocked.delete(n.lock.h);
  await store.put('notes', n);
  await load(); render();
  toast(t('নোট লক হয়েছে'));
}
async function removeLock(n) {
  if (!(await unlockNote(n))) return;
  delete n.lock;
  await store.put('notes', n);
  await load(); render();
  toast(t('লক খুলে দেওয়া হয়েছে'));
}

// search the text inside notes (PDF text and typed text) while typing in the search box
let srchT = 0, srchN = 0;
function searchInside() {
  clearTimeout(srchT);
  const box = $('.insearch', lib);
  if (!box || query.trim().length < 2) return;
  srchT = setTimeout(async () => {
    const q = query.trim(), my = ++srchN;
    box.innerHTML = `<h2>${t('নোটের ভেতরে')}</h2><p class="muted sm">${t('খুঁজছি… (PDF প্রথমবার পড়তে একটু সময় লাগে)')}</p>`;
    const rows = [];
    for (const n of sorted(notes)) {
      if (isLocked(n)) continue;
      const hits = await io.searchNoteText(n, q, 3);
      if (my !== srchN) return;
      for (const x of hits) rows.push(`<button class="sitem" data-go="${esc(n.id)}" data-i="${x.i}"><b translate="no">${esc(n.title)} · ${t('পেজ {0}', bn(x.i + 1))}</b><span>${x.snip}</span></button>`);
      if (rows.length >= 40) break;
    }
    if (my !== srchN) return;
    box.innerHTML = rows.length ? `<h2>${t('নোটের ভেতরে')}</h2>${rows.join('')}` : `<p class="muted sm">${t('নোটের ভেতরের লেখায়ও পাওয়া যায়নি। হাতের লেখা খোঁজা যায় না।')}</p>`;
  }, 300);
}

async function noteMenu(id) {
  const n = notes.find((x) => x.id === id);
  if (!n) return;
  if (!account.can('write')) { // plan ended: only reading
    sheet(n.title, [{ label: t('খুলুন'), icon: 'note', on: () => openNote(id) }, { label: t('নবায়ন করুন'), icon: 'star', on: () => account.plansStep(true) }]);
    return;
  }
  sheet(n.title, [
    { label: t('খুলুন'), icon: 'note', on: () => openNote(id) },
    { label: t('শেয়ার / Export'), icon: 'share', on: async () => { if (account.need('export') && await unlockNote(n)) io.exportDialog({ note: n, ink: await store.inkForNote(n.id), page: 0 }); } },
    { label: t('ট্যাগ'), icon: 'tag', hint: (n.tags || []).map(tagName).join(', '), on: () => tagDialog(n) },
    n.lock ? { label: t('লক খুলে দিন'), icon: 'unlock', on: () => removeLock(n) } : { label: t('পিন দিয়ে লক করুন'), icon: 'lock', on: () => setLock(n) },
    { label: t('নাম বদলান'), icon: 'edit', on: async () => { const nt = await promptText({ title: t('নোটের নাম'), value: n.title }); if (nt) { n.title = nt; await store.put('notes', n); render(); } } },
    { label: t('ফোল্ডারে সরান'), icon: 'move', on: () => moveMenu(n) },
    { label: n.fav ? t('প্রিয় থেকে সরান') : t('প্রিয়তে রাখুন'), icon: 'star', on: async () => { n.fav = !n.fav; await store.put('notes', n); render(); } },
    { label: t('কপি বানান'), icon: 'dup', on: () => duplicate(n) },
    '-',
    { label: t('নোট মুছুন'), icon: 'trash', danger: true, hint: trashDays() ? t('ট্র্যাশে যাবে, {0} দিনের মধ্যে ফেরত আনা যাবে', bn(trashDays())) : t('ট্র্যাশে যাবে, সেখান থেকে ফেরত আনা যাবে'), on: () => trashNote(n) },
  ]);
}

function moveMenu(n) {
  sheet(t('কোন ফোল্ডারে?'), [
    { label: t('কোনো ফোল্ডার না'), icon: n.folder ? 'note' : 'check', on: async () => { n.folder = null; await store.put('notes', n); render(); } },
    ...folders.map((f) => ({ label: f.name, icon: n.folder === f.id ? 'check' : 'folder', on: async () => { n.folder = f.id; await store.put('notes', n); render(); } })),
    { label: t('নতুন ফোল্ডার…'), icon: 'plus', on: async () => { const f = await newFolder(); if (f) { n.folder = f.id; await store.put('notes', n); render(); } } },
  ]);
}

async function duplicate(n) {
  const m = await store.inkForNote(n.id);
  const c = { ...structuredClone(n), id: ink.uid(), title: n.title + ' ' + t('(কপি)'), created: Date.now(), updated: Date.now() };
  // files are shared read-only between copies; copy them so deleting one keeps the other safe
  const map = {};
  for (const fid of store.noteFiles(n)) { const b = await store.get('files', fid); if (b) { map[fid] = ink.uid(); await store.put('files', b, map[fid]); } }
  const c2 = store.remapFiles(c, map);
  await store.putInk(c2.id, [...m]);
  await store.put('notes', c2);
  await load(); render(); toast(t('কপি তৈরি হয়েছে'));
}

async function newFolder() {
  const name = await promptText({ title: t('নতুন ফোল্ডার'), placeholder: t('যেমন: BESL 305'), ok: t('বানান') });
  if (!name) return null;
  const f = { id: ink.uid(), name: name.slice(0, 60), created: Date.now() };
  await store.put('folders', f);
  folders.push(f);
  filter = f.id;
  render();
  return f;
}

function folderOpts() {
  const f = folders.find((x) => x.id === filter);
  if (!f) return;
  sheet(f.name, [
    { label: t('নাম বদলান'), icon: 'edit', on: async () => { const nt = await promptText({ title: t('ফোল্ডারের নাম'), value: f.name }); if (nt) { f.name = nt.slice(0, 60); await store.put('folders', f); render(); } } },
    { label: t('ফোল্ডার মুছুন (নোট থাকবে)'), icon: 'trash', danger: true, on: async () => {
      if (!(await ask({ title: t('ফোল্ডার মুছবেন?'), message: t('ভেতরের নোটগুলো মুছবে না, "সব নোট" এ থাকবে।'), ok: t('মুছুন'), danger: true }))) return;
      for (const n of notes.filter((x) => x.folder === f.id)) { n.folder = null; await store.put('notes', n); }
      await store.del('folders', f.id);
      filter = 'all';
      await load(); render();
    } },
  ]);
}

function setLang(l) {
  if (lang() === l) return;
  S.lang = l;
  saveSettings();
  location.reload();
}

async function appMenu() {
  const u = await store.usage();
  sheet('', [
    { label: t('আপডেট'), icon: 'refresh', hint: pendingWorker ? t('নতুন ভার্সন তৈরি, চাপলেই চালু হবে') : verLabel(), on: checkUpdate },
    { label: t('চেহারা ও টুলবার'), icon: 'palette', hint: t('ডার্ক, আই কমফোর্ট, রং, বোতামের মাপ'), on: () => look.lookDialog({ onChange: () => render() }) },
    { label: t('ভাষা: বাংলা / English'), icon: 'globe', hint: lang() === 'en' ? 'English' : 'বাংলা', on: () => setLang(lang() === 'en' ? 'bn' : 'en') },
    { label: t('Google Drive সিঙ্ক'), icon: 'cloud', hint: syncHint(), on: syncDialog },
    { label: S.recDrive ? t('রেকর্ডিং Drive এ রাখা: চালু') : t('রেকর্ডিং Drive এ রাখা: বন্ধ'), icon: 'mic', hint: t('বন্ধ থাকলে শুধু এই ডিভাইসে থাকে'), on: () => { S.recDrive = !S.recDrive; saveSettings(); sync.kick(500); toast(S.recDrive ? t('রেকর্ডিং এখন Drive এও যাবে') : t('রেকর্ডিং এখন শুধু এই ডিভাইসে থাকবে')); } },
    { label: t('ব্যাকআপ নিন'), icon: 'backup', hint: t('শেষ: {0}', ago(lastBackup)), on: backup },
    { label: t('ব্যাকআপ থেকে ফেরত আনুন'), icon: 'restore', hint: t('ব্যাকআপের .zip ফাইল বেছে নিন'), on: () => picker.click() },
    '-',
    { label: fingerWrites(S) ? t('আঙুলে লেখা: চালু') : t('আঙুলে লেখা: বন্ধ'), icon: 'hand', hint: t('রাবার-মাথার পেন হলে চালু করুন'), on: () => { toggleFinger(S); toast(fingerWrites(S) ? t('আঙুল দিয়েও লেখা যাবে') : t('শুধু পেন/স্টাইলাস দিয়ে লেখা যাবে')); } },
    standalone ? null : { label: t('অ্যাপটা ডাউনলোড করুন'), icon: 'download', hint: 'Android · iPad · iPhone · PC', on: installApp },
    { label: t('মাস্কট গাইড আবার দেখুন'), icon: 'help', hint: t('কোথায় কী আছে ঘুরে দেখাবে'), on: () => { tour.reset(); filter = 'all'; render(); setTimeout(() => tour.run('lib', lib, { force: true }), 250); } },
    { label: t('ফ্ল্যাশকার্ড'), icon: 'cards', hint: t('রিভিশন ও ডেক'), on: () => study.cardsHome() },
    { label: t('পড়ার টাইমার'), icon: 'timer', hint: t('পমোডোরো'), on: () => study.timerMenu() },
    { label: t('পড়ার হিসাব'), icon: 'stats', hint: t('দিনে কত মিনিট, কত পেজ'), on: () => study.statsPage() },
    '-',
    account.enabled() && account.user() ? { label: t('মাস্কটকে প্রশ্ন করুন'), icon: 'help', hint: t('কোনো ফিচার না বুঝলে'), on: () => hp.openHelp() } : null,
    account.enabled() && account.user() ? { label: t('টিমকে লিখুন'), icon: 'user', hint: t('সমস্যা বা পেমেন্টের ব্যাপারে'), on: () => hp.openSupport() } : null,
    { label: t('কীভাবে ব্যবহার করবেন'), icon: 'note', on: help },
    { label: t('জায়গা ব্যবহার'), icon: 'folder', hint: u ? t('{0} ব্যবহার হয়েছে', fmtSize(u.usage || 0)) : t('জানা যাচ্ছে না'), on: () => {} },
  ]);
}

function help() {
  const items = [
    ['লেখা:', 'Apple Pencil, Baseus বা যেকোনো স্টাইলাস দিয়ে লিখুন। আঙুল দিয়ে স্ক্রল, দুই আঙুলে জুম।'],
    ['টুলবার সরানো:', 'টুলবারের ⠿ হাতল ধরে টেনে ওপরে, নিচে, বাঁয়ে, ডানে বা যেকোনো জায়গায় রাখুন। হাতলে ট্যাপ করলে ছোট গোল বোতাম বানানো আর টুল সাজানো যায়।'],
    ['রং-চাকা:', 'পেজের খালি জায়গায় আঙুল একটু চেপে ধরুন, বা টুলবারের কলম চেপে ধরুন। চাকা থেকে কলম আর রং বদলান।'],
    ['ফোকাস মোড:', 'ওপরের চারকোনা বোতাম। শুধু পেজ থাকে, বাকি সব লুকায়।'],
    ['ট্যাব:', 'কয়েকটা নোট খুললে ওপরে ট্যাব হয়ে থাকে, এক ট্যাপে এক নোট থেকে আরেক নোটে যান।'],
    ['পেজে দ্রুত যাওয়া:', 'ডান কিনারের দাগটা টানলে পেজ নম্বর আর ছোট ছবি দেখায়।'],
    ['চেহারা:', '⋯ মেনু → চেহারা ও টুলবার: লাইট, ডার্ক, অটো, আই কমফোর্ট, মূল রং, বোতামের মাপ।'],
    ['রাবার-মাথার পেন:', 'টুলবারের হাতের আইকন চালু করুন। তখন দুই আঙুলে স্ক্রল।'],
    ['Undo:', 'দুই আঙুলে একবার ট্যাপ। তিন আঙুলে ট্যাপ করলে Redo।'],
    ['সোজা লাইন ও বাক্স:', 'টুলবারের লাইন টুল দিয়ে টেনে আঁকুন; আবার ট্যাপ করলে তীর, বাক্স, বৃত্ত বাছাই। আঁকাবাঁকা দাগ লাসো দিয়ে ঘিরে "সোজা করুন" চাপলেও সোজা হয়।'],
    ['স্কেল (রুলার):', 'টুলবারের রুলার বোতাম। এক আঙুলে সরান, দুই আঙুলে ঘোরান; কিনারা ঘেঁষে টানলে দাগ সোজা হয়।'],
    ['রং:', 'বাছাই করা রঙে আবার ট্যাপ করুন; + দিয়ে নিজের রং বানালে সেটা ওই কলমে সেভ থাকে।'],
    ['হাইলাইটার:', 'হাইলাইটারে আবার ট্যাপ করে মোটা-চিকন, PDF এর লেখার মাপে অটো, আর সোজা হাইলাইট চালু করা যায়।'],
    ['টাইপ করা লেখা:', 'T টুল বেছে পেজে ট্যাপ করুন, ফন্ট আর রং বেছে লিখুন। Apple Pencil দিয়ে বক্সে ইংরেজিতে লিখলে iPad নিজেই টাইপ করে দেয়।'],
    ['ছবি:', '+ বোতাম থেকে Photos, ক্যামেরা, বা কথা বলে/লিখে Google Images এ খুঁজে কপি করে পেস্ট করুন।'],
    ['ছবি এডিট:', 'লাসো দিয়ে ছবিতে ট্যাপ করুন। কোণার বিন্দু টেনে বড়-ছোট, পাশের দাগ টেনে শুধু চওড়া বা লম্বা; মেনু থেকে ক্রপ, ঘোরান, সামনে বা পেছনে, আর লেখার ওপরে বা নিচে।'],
    ['লেকচার রেকর্ড:', 'নোটে মাইকের বোতাম চাপুন। রেকর্ডের সময় যা লিখবেন, পরে সেই লেখায় ট্যাপ করলে ঠিক ওই সময়ের কথা বাজবে।'],
    ['স্টাডি টেপ:', 'টেপ টুল দিয়ে উত্তরের ওপর টেপ লাগান। টেপে ট্যাপ করলে খোলে, আবার ট্যাপে ঢাকে।'],
    ['খোঁজা:', 'ওপরের সার্চে লিখলে নোটের নাম ছাড়াও PDF আর টাইপ করা লেখার ভেতরে খোঁজে।'],
    ['টেমপ্লেট:', 'নোটে "আরো" → পেজের ধরন ও টেমপ্লেট: কর্নেল, টু-ডু, দুই কলাম, গানের স্টাফ, সাপ্তাহিক প্ল্যানার।'],
    ['প্রিয় কলম:', 'কলমে আবার ট্যাপ করে "এই কলমটা প্রিয়তে রাখুন"। টুলবারে এক ট্যাপে ফিরে আসবে।'],
    ['লক ও ট্যাগ:', 'নোটের ⋯ মেনু থেকে পিন দিয়ে লক আর রঙিন ট্যাগ।'],
    ['জুম বক্স:', 'টুলবারের জুম বক্স বোতাম। নিচের বড় ঘরে লিখলে পেজের নীল বাক্সে ছোট হয়ে বসে।'],
    ['টাইপে বদলানো:', 'লাসো দিয়ে হাতের লেখা সিলেক্ট করে "টাইপ করুন"। রং আর ফন্ট বেছে নিন (ইন্টারনেট লাগে)।'],
    ['পেজ:', 'পেজের তালিকায় ⋯ থেকে উপরে/নিচে সরানো, ডুপ্লিকেট, অন্য নোটে কপি বা সরানো।'],
    ['পাশাপাশি দুই নোট:', 'নোটে "আরো" → পাশে আরেকটা নোট খুলুন।'],
    ['লাসো:', 'লেখা, ছবি বা টেক্সটের চারপাশে দাগ টেনে সিলেক্ট করুন; টেনে সরান, কোণার বিন্দু টেনে বড়-ছোট করুন।'],
    ['WhatsApp/Telegram এর PDF আনা:', 'ফাইলটা Share → Save to Files করুন, তারপর এখানে Import। অথবা Split View তে টেনে এনে ছেড়ে দিন।'],
    ['পাঠানো:', 'নোটের ভেতরে Share বাটন → দাগসহ PDF → WhatsApp, Telegram, Mail বা Save to Files।'],
    ['Drive সিঙ্ক:', 'মেঘের বোতাম → Google Drive এ যুক্ত করুন। iPad আর ফোনে একই Google অ্যাকাউন্ট দিলে নোট নিজে থেকে দুই জায়গায় একই থাকবে।'],
    ['ব্যাকআপ:', 'সপ্তাহে একবার "ব্যাকআপ নিন" → Save to Files → Google Drive।'],
  ];
  const box = h(`<div class="help"><div class="hhead">${tour.mascot('book')}<h3>${t('ছোট্ট গাইড')}</h3></div><ul>${items.map(([a, b]) => `<li><b>${t(a)}</b> ${t(b)}</li>`).join('')}</ul>
    <div class="mrow"><button class="btn primary" data-x>${t('বুঝেছি')}</button></div></div>`);
  const close = custom(box);
  $('[data-x]', box).onclick = () => close();
}

lib.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.open) return openNote(b.dataset.open);
  if (b.dataset.go) return openNote(b.dataset.go, undefined, +b.dataset.i);
  if (b.dataset.cm) return noteMenu(b.dataset.cm);
  if (b.dataset.restore) return restoreNote(b.dataset.restore);
  if (b.dataset.purge) return purgeNote(b.dataset.purge);
  if (b.dataset.fav) { const n = notes.find((x) => x.id === b.dataset.fav); if (n) { n.fav = !n.fav; store.put('notes', n); render(); } return; }
  if (b.dataset.f) { filter = b.dataset.f; render(); return; }
  if (b.dataset.pt) { filter = b.dataset.pt; render(); return; }
  if (b.dataset.v && b.closest('.vtog')) { S.libView = b.dataset.v; saveSettings(); render(); return; }
  const a = b.dataset.a;
  if (a === 'new') newNote();
  else if (a === 'import') { if (canAdd('import')) picker.click(); }
  else if (a === 'menu') appMenu();
  else if (a === 'account') account.accountPage();
  else if (a === 'help') hp.openHelp();
  else if (a === 'review') study.review(null);
  else if (a === 'syncin') sync.signIn(false);
  else if (a === 'inbox') hp.openInbox();
  else if (a === 'plans') account.plansStep(account.mode() !== 'full');
  else if (a === 'recheck') account.refresh(true).then((ok) => { render(); toast(ok ? t('যাচাই হয়েছে') : t('ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন')); });
  else if (a === 'lang') setLang(lang() === 'en' ? 'bn' : 'en');
  else if (a === 'newfolder') newFolder();
  else if (a === 'backup') { if (account.need('export')) backup(); }
  else if (a === 'sync') { if (account.need('sync')) syncDialog(); }
  else if (a === 'install') installApp();
  else if (a === 'update') checkUpdate();
  else if (a === 'folderopts') folderOpts();
  else if (a === 'emptytrash') emptyTrash();
  else if (a === 'trashdays') trashDaysMenu();
  else if (a === 'search') { searchOpen = !searchOpen; if (!searchOpen) query = ''; render(); if (searchOpen) $('#q', lib).focus(); }
  else if (a === 'annclose') { S.annSeen = ann && ann.id; saveSettings(); render(); }
  else if (a === 'hideinstall') { localStorage.setItem('cn-hide-install', '1'); render(); }
  else if (a === 'sort') sheet(t('সাজানো'), [['updated', 'সর্বশেষ এডিট'], ['created', 'বানানোর তারিখ'], ['title', 'নাম অনুযায়ী']].map(([k, l]) => ({ label: t(l), icon: S.sort === k ? 'check' : 'sort', on: () => { S.sort = k; saveSettings(); render(); } })));
});


// ---------- install as an app (Android: one tap; iPad/iPhone: Share → Add to Home Screen) ----------
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
window.addEventListener('appinstalled', () => { installEvt = null; toast(t('অ্যাপ ইনস্টল হয়েছে। এখন হোম স্ক্রিনের আইকন থেকে খুলুন।'), 5000); });
const isAndroid = /Android/i.test(navigator.userAgent);
async function installApp() {
  if (installEvt) {
    const ev = installEvt;
    installEvt = null;
    try { ev.prompt(); const r = await ev.userChoice; if (r && r.outcome === 'accepted') return; } catch (e) {}
  }
  const steps = isIOS
    ? [t('নিচে বা ওপরে Safari এর Share বোতাম (চারকোনা ঘর থেকে ওপরে তীর) চাপুন।'), t('তালিকা থেকে "Add to Home Screen" চাপুন।'), t('ওপরে ডান দিকে "Add" চাপুন।'), t('এখন থেকে হোম স্ক্রিনের Crowning Notes আইকন থেকে খুলবেন।')]
    : isAndroid
      ? [t('Chrome এ ওপরে ডান দিকের ⋮ মেনু চাপুন।'), t('"Install app" অথবা "Add to Home screen" চাপুন।'), t('"Install" চাপুন। কয়েক সেকেন্ডে হোম স্ক্রিনে আইকন আসবে।'), t('Samsung Internet হলে নিচের ≡ মেনু → "Add page to" → "Home screen"।')]
      : [t('Chrome বা Edge এর ঠিকানার ঘরের ডান পাশে ইনস্টল আইকন চাপুন, অথবা ⋮ মেনু → "Install Crowning Notes"।')];
  const box = h(`<div class="help"><h3>${t('অ্যাপটা ডাউনলোড করুন')}</h3>
    <p class="muted sm">${t('এটা আলাদা ফাইল না, এই ব্রাউজার থেকেই অ্যাপ হিসেবে বসে যায়। ইন্টারনেট ছাড়াও চলবে, আপডেট নিজে থেকে আসবে।')}</p>
    <ol class="steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    <div class="mrow"><button class="btn primary" data-x>${t('বুঝেছি')}</button></div></div>`);
  const close = custom(box);
  $('[data-x]', box).onclick = () => close();
}

// ---------- Google Drive sync ----------
// Drive is on but Google wants a tap (the quiet renewal did not work)
function syncStopped() { const s = sync.status(); return sync.isOn() && s.state === 'login' && !!s.needLogin; }
function syncFresh() { const s = sync.status(); return sync.isOn() && s.last && Date.now() - s.last < 3 * 86400000; }
function syncHint() {
  const s = sync.status();
  if (s.state === 'shared') return t('ফোল্ডার শেয়ার করা, সিঙ্ক থামানো');
  return s.state === 'setup' ? t('চালু করা হয়নি') : s.state === 'off' ? t('বন্ধ') : s.state === 'login' ? t('আবার Google এ ঢুকতে হবে')
    : s.state === 'syncing' ? t('সিঙ্ক হচ্ছে…') : s.state === 'offline' ? t('ইন্টারনেট নেই') : s.state === 'error' ? t('সমস্যা হয়েছে') : t('শেষ সিঙ্ক: {0}', agoShort(s.last));
}
function agoShort(ts) {
  if (!ts) return t('এখনো হয়নি');
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return t('এইমাত্র');
  if (m < 60) return t('{0} মিনিট আগে', bn(m));
  return ago(ts);
}
function paintSync() {
  const s = sync.status();
  const cls = 'sy-' + s.state;
  for (const el of $$('.syb, .sydot')) { el.className = el.className.replace(/\bsy-\w+/g, '').trim() + ' ' + cls; }
  const tx = s.state === 'idle' ? t('Drive এ সেভ হয়েছে') : s.state === 'syncing' ? t('সিঙ্ক হচ্ছে…') : s.state === 'offline' ? t('অফলাইন, পরে সিঙ্ক হবে') : s.state === 'error' ? t('সিঙ্কে সমস্যা') : s.state === 'login' ? t('Drive এ আবার ঢুকতে হবে') : s.state === 'shared' ? t('সিঙ্ক থামানো') : t('এই ডিভাইসে সেভ হয়');
  for (const el of $$('.sytx')) if (el.textContent !== tx) el.textContent = tx;
  const box = $('.sybox', lib);
  if (box) {
    box.className = 'sybox ' + cls;
    box.innerHTML = `${icon('cloud')}<div><b>${t('Drive সিঙ্ক')}</b><span>${esc(syncHint())}</span></div>`;
  }
}
sync.onStatus(paintSync);
setInterval(paintSync, 30000);

sync.init({
  // never swap a note that is being written in
  canReplace: (id) => (!editor || editor.note.id !== id || !editor.busy()) && (!editor2 || editor2.note.id !== id || !editor2.busy()),
  changed: async (res) => {
    if (editor && res.notes.has(editor.note.id)) {
      const id = editor.note.id;
      const n = await store.get('notes', id);
      const view = editor.viewState();
      editor.destroy(); editor = null;
      if (n) { await openNote(id, view); }
      else { edWrap.hidden = true; lib.hidden = false; toast(t('এই নোটটা অন্য ডিভাইসে মুছে ফেলা হয়েছে')); }
    }
    if (editor2 && res.notes.has(editor2.note.id)) {
      const id = editor2.note.id, view = editor2.viewState();
      const e2 = editor2; editor2 = null; e2.onClose = null; e2.destroy();
      if (await store.get('notes', id)) await openSecond(id, view);
      else { edRootB.hidden = true; edWrap.classList.remove('split'); window.dispatchEvent(new Event('resize')); }
    }
    if (!editor) {
      await load();
      if (document.activeElement && document.activeElement.id === 'q') return;
      render();
    }
  },
  needAuth: () => safeMoment(),
});

// Quiet re-login with Google (once an hour) only on the library screen, never while writing.
function safeMoment() {
  if (editor || document.visibilityState !== 'visible' || $('.modal')) return;
  if (sync.canSilentLogin()) sync.signIn(true);
}

function syncDialog() {
  const s = sync.status();
  let body = '';
  if (s.state === 'setup') {
    body = `<p>${t('Drive সিঙ্ক চালু করতে একবার Google Client ID বসাতে হবে। এটা না থাকলে নোট শুধু এই ডিভাইসেই থাকবে।')}</p>
      <label class="fld"><span>Google Client ID</span><input class="inp" data-cid placeholder="xxxx.apps.googleusercontent.com" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <p class="muted sm">${t('Redirect URI:')} <code translate="no">${esc(sync.redirectUri())}</code></p>
      <div class="mrow"><button class="btn ghost" data-x="close">${t('বন্ধ')}</button><button class="btn primary" data-x="savecid">${t('সেভ')}</button></div>`;
  } else if (s.state === 'off') {
    body = `<p>${t('Google Drive এ যুক্ত করলে নোট নিজে থেকে Drive এ সেভ হবে, আর একই Google অ্যাকাউন্ট দিয়ে iPad, ফোন বা অন্য ডিভাইসে খুললে সব নোট একই থাকবে।')}</p>
      <p class="muted sm">${t('অ্যাপটা শুধু নিজের বানানো "Crowning Notes Sync" ফোল্ডারটা দেখতে পায়, আপনার Drive এর বাকি ফাইল না।')}${sync.canChoose() ? ' ' + t('যুক্ত করার পর চাইলে Drive এর কোন ফোল্ডারে থাকবে সেটাও বেছে নিতে পারবেন।') : ''}</p>
      <div class="mrow"><button class="btn ghost" data-x="close">${t('বন্ধ')}</button><button class="btn primary" data-x="connect">${icon('cloud')}<span>${t('Google Drive এ যুক্ত করুন')}</span></button></div>`;
  } else if (s.state === 'shared') {
    const why = s.what === 'owner' ? t('ফোল্ডারটা আপনার নিজের Drive এর না।') : s.what === 'drive' ? t('ফোল্ডারটা একটা Shared drive এ আছে, যেটা অনেকে দেখতে পারে।') : t('আপনার Crowning Notes ফোল্ডার অন্য কারো সাথে শেয়ার করা আছে।');
    body = `<div class="syst sy-error">${icon('cloud')}<div><b>${t('নিরাপত্তার জন্য সিঙ্ক থামানো হয়েছে')}</b><span>${why} ${t('আপনার নোট যেন অন্য কেউ না দেখে, তাই নতুন কিছু Drive এ পাঠানো বন্ধ। নোট এই ডিভাইসে নিরাপদে আছে।')}</span></div></div>
      <p class="sm">${s.what === 'shared' ? t('"শেয়ার বন্ধ করুন" চাপলে অ্যাপ নিজের ফোল্ডার থেকে অন্যদের সরিয়ে দেবে। অথবা Drive এ খুলে নিজে Share থেকে সরিয়ে "আবার দেখুন" চাপুন।') : t('নিজের My Drive এর একটা ফোল্ডার বাছুন, অথবা সিঙ্ক বন্ধ করুন।')}</p>
      <div class="mrow wrap">
        <button class="btn ghost danger" data-x="off">${t('সিঙ্ক বন্ধ করুন')}</button>
        <button class="btn ghost" data-x="openf">${icon('cloud')}<span>${t('Drive এ খুলুন')}</span></button>
        ${sync.canChoose() ? `<button class="btn ghost" data-x="choose">${icon('folder')}<span>${t('অন্য ফোল্ডার বাছুন')}</span></button>` : ''}
        ${s.what === 'shared' ? `<button class="btn primary" data-x="unshare">${t('শেয়ার বন্ধ করুন')}</button>` : `<button class="btn primary" data-x="recheck">${t('আবার দেখুন')}</button>`}
      </div>`;
  } else {
    const home = sync.homeName();
    const where = `<div class="syloc">${icon('folder')}<div><b>${t('Drive এ কোথায় আছে')}</b><span>${home ? t('"{0}" ফোল্ডারের ভেতরে', esc(home)) : t('My Drive এ, "Crowning Notes Sync" ফোল্ডারে')}</span></div></div>
      <div class="mrow wrap sylocb"><button class="btn ghost sm" data-x="openf">${icon('cloud')}<span>${t('Drive এ খুলুন')}</span></button>
        ${sync.canChoose() ? `<button class="btn ghost sm" data-x="choose">${icon('folder')}<span>${home ? t('ফোল্ডার বদলান') : t('ফোল্ডার বেছে নিন')}</span></button>` : ''}
        ${home ? `<button class="btn ghost sm" data-x="unhome">${t('My Drive এ ফেরত')}</button>` : ''}</div>
      <p class="muted sm">${t('নিরাপত্তা: ফোল্ডারটা কারো সাথে শেয়ার করলে সিঙ্ক নিজে থেকে থেমে যাবে, যাতে আপনার নোট অন্য কেউ না দেখে।')}</p>`;
    const line = s.state === 'login' ? (sync.serverMode() ? t('Drive একবার যুক্ত করে দিন। এরপর আর বারবার Google এ ঢুকতে হবে না, নোট সব ঠিক থাকবে।') : t('Google এর অনুমতির মেয়াদ শেষ। একবার ট্যাপ করে আবার ঢুকুন, নোট সব ঠিক থাকবে।')) : esc(syncHint());
    body = `<div class="syst ${'sy-' + s.state}">${icon('cloud')}<div><b>${s.email ? esc(s.email) : 'Google Drive'}</b><span>${line}</span>${s.state === 'error' && s.msg ? `<small>${esc(s.msg)}</small>` : ''}</div></div>
      ${s.state === 'login' ? '' : where}
      <label class="chk"><input type="checkbox" data-pdfcopy ${S.drivePdf !== false ? 'checked' : ''}><span>${t('Drive এ প্রতিটা নোটের PDF কপি')}<small>${t('"Crowning Notes PDF" ফোল্ডারে দাগসহ PDF থাকবে, ল্যাপটপ বা ফোন থেকে সরাসরি খোলা যাবে। লক করা নোটের PDF যায় না।')}</small></span></label>
      <p class="muted sm">${t('নোট লেখার কয়েক সেকেন্ডের মধ্যে Drive এ চলে যায়। অন্য ডিভাইস খোলা থাকলে সেখানেও নিজে থেকে চলে আসে। ইন্টারনেট না থাকলে পরে নিজেই সিঙ্ক হবে।')}</p>
      <div class="mrow">
        <button class="btn ghost danger" data-x="off">${t('সিঙ্ক বন্ধ করুন')}</button>
        ${s.state === 'login' ? `<button class="btn primary" data-x="connect">${t('আবার Google এ ঢুকুন')}</button>` : `<button class="btn primary" data-x="now">${icon('restore')}<span>${t('এখনই সিঙ্ক')}</span></button>`}
      </div>`;
  }
  const box = h(`<div class="help sydlg"><h3>${t('Google Drive সিঙ্ক')}</h3>${body}</div>`);
  const close = custom(box);
  box.addEventListener('change', (e) => { if (e.target.dataset.pdfcopy !== undefined) { S.drivePdf = e.target.checked; saveSettings(); sync.kick(500); } });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-x]');
    if (!b) return;
    const x = b.dataset.x;
    if (x === 'close') close();
    else if (x === 'savecid') { const v = $('[data-cid]', box).value.trim(); if (!/\.apps\.googleusercontent\.com$/.test(v)) { toast(t('Client ID টা ঠিক মনে হচ্ছে না')); return; } sync.setClientId(v); close(); syncDialog(); }
    else if (x === 'connect') { if (editor) { try { sessionStorage.setItem('cn-reopen', editor.note.id); } catch (er) {} await editor.flush(); } sync.signIn(false); }
    else if (x === 'now') { close(); toast(t('সিঙ্ক হচ্ছে…')); await sync.run(); const st = sync.status(); toast(st.state === 'error' ? t('সিঙ্ক হয়নি: {0}', st.msg || '') : t('সিঙ্ক শেষ')); }
    else if (x === 'off') { sync.turnOff(); close(); toast(t('সিঙ্ক বন্ধ। নোট এই ডিভাইসে থাকবে, Drive এর কপিও থাকবে।')); }
    else if (x === 'openf') window.open(sync.folderUrl(), '_blank', 'noopener');
    else if (x === 'choose') {
      if (editor) await editor.flush();
      close();
      const r = await sync.chooseFolder();
      if (r.cancel) return;
      if (r.ok) { toast(t('এখন থেকে নোট "{0}" ফোল্ডারের ভেতরে থাকবে। অন্য ডিভাইসেও নিজে থেকে চলবে।', r.name), 5000); return; }
      const M = { shared: t('এই ফোল্ডারটা অন্য কারো সাথে শেয়ার করা। নোট নিরাপদ রাখতে শুধু নিজের, শেয়ার না করা ফোল্ডার বাছুন।'), owner: t('এই ফোল্ডারটা আপনার নিজের না। নিজের Drive এর একটা ফোল্ডার বাছুন।'),
        drive: t('Shared drive এর ফোল্ডার নেওয়া যাবে না। My Drive এর একটা ফোল্ডার বাছুন।'), inside: t('Crowning Notes এর নিজের ফোল্ডার বা তার ভেতরের ফোল্ডার বাছা যাবে না।'),
        gone: t('ফোল্ডারটা Trash এ আছে। অন্য একটা বাছুন।'), offline: t('ইন্টারনেট নেই, পরে আবার চেষ্টা করুন'), login: t('আগে আবার Google এ ঢুকুন, তারপর ফোল্ডার বাছুন।'), nokey: t('ফোল্ডার বাছার সুবিধা এখনো চালু হয়নি।') };
      toast(M[r.error] || t('ফোল্ডার বাছা যায়নি। একটু পরে আবার চেষ্টা করুন।'), 6000);
      if (r.error === 'login') syncDialog();
    }
    else if (x === 'unhome') { close(); toast(t('সরানো হচ্ছে…')); toast((await sync.resetHome()) ? t('নোট আবার My Drive এ') : t('সরানো যায়নি। একটু পরে আবার চেষ্টা করুন।')); }
    else if (x === 'recheck') { close(); toast(t('দেখা হচ্ছে…')); await sync.recheck(); toast(sync.status().state === 'shared' ? t('এখনো শেয়ার করা আছে।') : t('ঠিক আছে, সিঙ্ক আবার চালু।'), 4000); }
    else if (x === 'unshare') {
      close(); toast(t('শেয়ার বন্ধ করা হচ্ছে…'));
      const r = await sync.unshare();
      toast(r === 'ok' ? t('শেয়ার বন্ধ হয়েছে, সিঙ্ক আবার চালু।') : r === 'inherited' ? t('উপরের একটা ফোল্ডার শেয়ার করা, তাই এখান থেকে বন্ধ করা গেল না। নিজের আরেকটা ফোল্ডার বাছুন বা উপরের ফোল্ডারের শেয়ার বন্ধ করুন।') : r === 'login' ? t('আগে আবার Google এ ঢুকুন।') : t('শেয়ার বন্ধ করা যায়নি। Drive এ খুলে নিজে বন্ধ করুন।'), 7000);
    }
  });
}

// Live sync: changes go up a few seconds after you stop writing; others' changes come in on their own.
window.addEventListener('cn-local-change', () => sync.kick(3500));
window.addEventListener('online', () => sync.kick(500));
setInterval(() => { if (document.visibilityState === 'visible') sync.kick(0); }, 20000);
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible') { sync.kick(300); setTimeout(safeMoment, 800); }
  else { if (editor) await editor.flush(); sync.run(); }
});

// ---------- offline + automatic updates (service worker) ----------
// A new version downloads quietly in the background. It is switched on by itself
// at a safe moment: on the library screen, or when the app goes to the background
// (the open note is saved first and reopened after the update).
let swReg = null, pendingWorker = null, updating = false;
// Which version made this page, and which one is installed now. They differ when an update was
// switched on while the app was frozen in the background (iPad) and the page missed its reload.
let pageVer = null, liveVer = null;
function swVersion() {
  return new Promise((res) => {
    const c = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!c || typeof MessageChannel === 'undefined') return res(null);
    const ch = new MessageChannel();
    const to = setTimeout(() => res(null), 1500);
    ch.port1.onmessage = (e) => { clearTimeout(to); res(e.data && e.data.v ? e.data : null); };
    try { c.postMessage('version', [ch.port2]); } catch (er) { clearTimeout(to); res(null); }
  });
}
async function reloadIfStale() {
  if (!pageVer || updating) return false;
  const v = await swVersion();
  if (!v) return false;
  liveVer = v;
  if (v.v === pageVer.v) return false;
  updating = true; // the new version is already installed: just load it (the note is saved and reopened)
  if (editor) { try { sessionStorage.setItem('cn-reopen', editor.note.id); } catch (e) {} await editor.flush(); }
  try { sessionStorage.setItem('cn-updated', '1'); } catch (e) {}
  location.reload();
  return true;
}
const verLabel = () => (liveVer || pageVer) ? t('এখনকার ভার্সন: {0}', bn((liveVer || pageVer).built || (liveVer || pageVer).v)) : t('নতুন আপডেট আছে কি না দেখুন');
function applyUpdate(force) {
  if (!pendingWorker || updating) return;
  if (editor && !force) return; // never interrupt writing
  updating = true;
  pendingWorker.postMessage('skip');
}
function setPending(w) {
  pendingWorker = w;
  const b = $('.updbtn', lib);
  if (b) b.classList.add('has');
  applyUpdate(false);
}
// The "Update" button: look for a new version now and switch to it
async function checkUpdate() {
  if (!('serviceWorker' in navigator) || !swReg) { location.reload(); return; }
  if (pendingWorker) { if (editor) await editor.flush(); applyUpdate(true); return; }
  if (await reloadIfStale()) return;
  const b = $('.updbtn', lib), b2 = $('.annup', lib);
  if (b) b.classList.add('busy');
  if (b2) b2.classList.add('busy');
  toast(t('নতুন আপডেট খোঁজা হচ্ছে…'), 1500);
  try { await swReg.update(); } catch (e) {}
  // a new version downloads in the background; wait a little for it
  for (let i = 0; i < 480 && !pendingWorker; i++) { // up to 2 minutes on a slow connection
    if (swReg.waiting && navigator.serviceWorker.controller) { setPending(swReg.waiting); break; }
    if (!swReg.installing && i > 8) break;
    if (i === 24) toast(t('নতুন ভার্সন নামছে, একটু অপেক্ষা করুন…'), 120000);
    await new Promise((r) => setTimeout(r, 250));
  }
  if (b) b.classList.remove('busy');
  if (b2) b2.classList.remove('busy');
  if (pendingWorker) { toast(t('নতুন আপডেট পাওয়া গেছে, চালু হচ্ছে…'), 2000); if (editor) await editor.flush(); applyUpdate(true); }
  else {
    if (await reloadIfStale()) return;
    toast(navigator.onLine ? t('আপনি সর্বশেষ ভার্সনেই আছেন') + ((liveVer || pageVer) && (liveVer || pageVer).built ? ' (' + bn((liveVer || pageVer).built) + ')' : '') : t('ইন্টারনেট নেই, পরে আবার চেষ্টা করুন'));
    if (navigator.onLine && b2 && ann && ann.update) { S.annSeen = ann.id; saveSettings(); render(); }
  }
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    swReg = reg;
    swVersion().then((v) => { pageVer = v; liveVer = v; });
    if (reg.waiting && navigator.serviceWorker.controller) setPending(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) setPending(w);
      });
    });
    setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (!hadController && !updating) { if (!pageVer) swVersion().then((v) => { pageVer = v; liveVer = v; }); return; } // first install: this page already has the newest code
    if (editor) {
      try { sessionStorage.setItem('cn-reopen', editor.note.id); } catch (e) {}
      await editor.flush();
    }
    try { sessionStorage.setItem('cn-updated', '1'); } catch (e) {}
    location.reload();
  });
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') { if (await reloadIfStale()) return; if (swReg) swReg.update().catch(() => {}); }
    else if (pendingWorker) { if (editor) await editor.flush(); applyUpdate(true); }
  });
}

(async () => {
  await account.init();
  await study.init().catch(() => {});
  window.addEventListener('cn-due', () => { if (!editor) render(); });
  // a note link, a flashcard or the stats page asks to open a note (at a page)
  window.addEventListener('cn-open', async (e) => {
    const { id, page } = e.detail || {};
    if (!id) return;
    if (editor && editor.note.id === id) { if (page != null) editor.goToPage(page); return; }
    if (editor) { switchTo = id; switchPage = page; await editor.close(); }
    else openNote(id, undefined, page);
  });
  account.onChange(() => { if (!editor) render(); });
  account.onChange(() => hp.poll()); // just signed in: fetch replies, news and forms now
  // show / hide the "Drive sync has stopped" strip when that changes (after the first screen is drawn)
  let wasStopped = syncStopped();
  sync.onStatus(() => { const n = syncStopped() + '|' + (sync.status().state === 'shared'); if (n !== wasStopped) { wasStopped = n; if (!editor && !lib.hidden) render(); } });
  // Pro: the account server keeps Drive connected (no sign-in every hour)
  const driveMode = () => account.getConfig().then((c) => { if (c) { if (c.trash_days !== undefined && S.trashDef !== c.trash_days) { S.trashDef = c.trash_days; saveSettings(); } sync.setPickerKey(c.picker_key, c.google_client_id); sync.useServer(!!c.drive); sync.kick(0); } else setTimeout(driveMode, 60000); });
  if (account.enabled()) driveMode();
  account.onChange(() => { if (!account.user()) sync.dropServerPass(); });
  await load();
  render();
  account.gate();
  const pull = () => account.pullInbox(async (files) => { if (editor) return false; await importList(files); return true; });
  setTimeout(pull, 1500);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { account.refresh(); setTimeout(pull, 600); setTimeout(() => hp.poll(), 1500); } });
  setTimeout(() => hp.poll(true), 2500);
  // opened from a notification or a link: ?open=messages / support / plans / help
  try {
    const op = new URLSearchParams(location.search).get('open');
    if (op) { history.replaceState(null, '', location.pathname); setTimeout(() => hp.route(op), 1200); }
  } catch (e) {}
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'open') hp.openLink(e.data.url || ''); });
  takeShared();
  document.documentElement.classList.add('ready');
  let reopen = null, updated = null;
  try { reopen = sessionStorage.getItem('cn-reopen'); updated = sessionStorage.getItem('cn-updated'); sessionStorage.removeItem('cn-reopen'); sessionStorage.removeItem('cn-updated'); } catch (e) {}
  if (updated) toast(t('অ্যাপ নতুন ভার্সনে আপডেট হয়েছে'));
  if (authResult === 'ok') toast(t('Google Drive যুক্ত হয়েছে। সিঙ্ক হচ্ছে…'));
  else if (authResult === 'access_denied') toast(t('Google এ অনুমতি দেওয়া হয়নি'));
  else if (authResult === 'scope') toast(t('Drive এর ঘরে টিক দেওয়া হয়নি। আবার চেষ্টা করে "See, edit, create… Google Drive files" এ টিক দিন।'), 7000);
  else if (authResult === 'expired' || authResult === 'google' || authResult === 'setup') toast(t('Google Drive যুক্ত হয়নি। আবার চেষ্টা করুন।'));
  if (reopen && notes.some((n) => n.id === reopen)) openNote(reopen);
  else if (!(S.tourDone || {}).lib) setTimeout(function go() { if (document.getElementById('acct')) { setTimeout(go, 1500); return; } if (!editor && !$('.modal')) tour.run('lib', lib); }, 900);
  loadAnnounce();
  setInterval(loadAnnounce, 3 * 3600 * 1000);
  sync.kick(authResult === 'ok' ? 0 : 600);
  setTimeout(safeMoment, 1500);
})();
