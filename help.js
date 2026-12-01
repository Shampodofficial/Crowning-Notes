// Help inside the app: the mascot answers questions (AI), talking to the team (support),
// news from the team (messages), short forms from the team, and push notifications.
import * as account from './account.js';
import * as store from './store.js';
import { $, $$, h, esc, t, lang, icon, toast, custom, bn, ago } from './ui.js';

const api = (...a) => account.api(...a);
let notices = { support_unread: 0, latest_message: 0, form: null };
let local = null;       // { msgSeen, snooze: { formId: until }, pushAt }
let lastPoll = 0;
async function loc() { if (!local) local = (await store.get('kv', 'help')) || { msgSeen: 0, snooze: {} }; return local; }
async function saveLoc() { await store.put('kv', local, 'help', true); }
const ready = () => account.enabled() && account.user() && account.mode() !== 'none';

// ---------- notices: unread replies, news, forms ----------
export function hasNew() { return !!local && (notices.support_unread > 0 || notices.latest_message > (local.msgSeen || 0)); }
export function paintDot() { $$('[data-a="inbox"]').forEach((b) => b.classList.toggle('dot', hasNew())); }
export async function poll(force) {
  if (!ready() || !navigator.onLine) return;
  if (!force && Date.now() - lastPoll < 10 * 60000) return;
  lastPoll = Date.now();
  await loc();
  try { notices = await api('/notices'); } catch (e) { return; }
  paintDot();
  maybeForm();
  keepPush();
}

// ---------- the mascot chat ----------
const MAS = (p) => `<img class="hmas" src="mascot/${p}.webp" alt="">`;
function rich(s) {
  // safe, small formatting for answers: **bold**, line breaks, bullets
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^(\d+)\. /gm, '<span class="hn">$1.</span> ').replace(/^[•*-] /gm, '• ').replace(/\n/g, '<br>');
}
const QUICK = () => [t('নতুন নোট কীভাবে খুলব?'), t('PDF Import কীভাবে করব?'), t('নতুন ডিভাইসে কীভাবে চালাব?'), t('মেয়াদ বাড়াব কীভাবে?'), t('নোট যেন না হারায় কী করব?'), t('WhatsApp থেকে PDF কীভাবে আনব?')];
let chat = [];
export async function openHelp(q) {
  if (!ready()) { toast(t('আগে লগইন করুন')); return; }
  const cfg = await account.getConfig();
  const box = h(`<div class="hlp">
    <div class="hlph">${MAS('hello')}<div><b>${t('সাহায্য')}</b><small>${t('অ্যাপ নিয়ে যেকোনো প্রশ্ন করুন')}</small></div><button class="ib" data-x aria-label="${t('বন্ধ')}">${icon('close')}</button></div>
    <div class="hlpm" aria-live="polite"></div>
    <div class="hlpq"></div>
    <form class="hlpf"><textarea rows="1" maxlength="1500" placeholder="${t('প্রশ্ন লিখুন…')}"></textarea><button class="btn primary" aria-label="${t('পাঠান')}">${icon('fwdarrow')}</button></form>
    <div class="hlpfoot"><button class="lnk" data-sup>${icon('user')}<span>${t('টিমকে লিখুন')}</span></button><button class="lnk" data-inbox>${icon('megaphone')}<span>${t('বার্তা ও আগের কথা')}</span></button></div>
  </div>`);
  const close = custom(box, { cls: 'hlpwrap' });
  const list = $('.hlpm', box), ta = $('textarea', box), form = $('form', box);
  const paint = () => {
    list.innerHTML = (chat.length ? '' : `<div class="hb ai">${MAS('wave')}<div>${t('হ্যালো! আমি Crowning Notes এর গাইড। কোনো বোতাম বা ফিচার না বুঝলে জিজ্ঞেস করুন।')}</div></div>`) +
      chat.map((m) => m.role === 'user' ? `<div class="hb me"><div>${esc(m.text)}</div></div>` :
        `<div class="hb ai">${MAS(m.err ? 'oops' : 'think')}<div>${rich(m.text)}${m.support ? `<button class="btn sm primary hsb" data-sup>${t('টিমকে লিখুন')}</button>` : ''}</div></div>`).join('') +
      (busy ? `<div class="hb ai">${MAS('think')}<div class="hdots"><i></i><i></i><i></i></div></div>` : '');
    list.scrollTop = list.scrollHeight;
    $('.hlpq', box).innerHTML = chat.length ? '' : QUICK().map((x) => `<button class="chip" data-q="${esc(x)}">${esc(x)}</button>`).join('');
  };
  let busy = false;
  const send = async (text) => {
    text = String(text || '').trim();
    if (!text || busy) return;
    if (!navigator.onLine) { toast(t('ইন্টারনেট নেই। সংযোগ চালু করে আবার চেষ্টা করুন।')); return; }
    if (!cfg || !cfg.ai) { chat.push({ role: 'user', text }, { role: 'model', text: t('এখন স্বয়ংক্রিয় উত্তর বন্ধ আছে। টিমকে লিখলে মানুষ উত্তর দেবে।'), support: true }); paint(); return; }
    chat.push({ role: 'user', text }); busy = true; paint();
    try {
      const r = await api('/ai', { task: 'help', q: text, lang: lang(), history: chat.slice(-7, -1).filter((m) => !m.err).map((m) => ({ role: m.role, text: m.text })) });
      chat.push({ role: 'model', text: r.text, support: r.support });
    } catch (e) {
      const msg = e.code === 'ai_limit' ? t('আজকের প্রশ্নের সীমা শেষ। কাল আবার জিজ্ঞেস করুন, অথবা টিমকে লিখুন।') : e.code === 'ai_busy' ? t('এখন অনেক ভিড়। একটু পরে চেষ্টা করুন বা টিমকে লিখুন।') : t('উত্তর আনা যায়নি। আবার চেষ্টা করুন বা টিমকে লিখুন।');
      chat.push({ role: 'model', text: msg, support: true, err: true });
    }
    busy = false; paint();
  };
  form.onsubmit = (e) => { e.preventDefault(); const v = ta.value; ta.value = ''; ta.style.height = ''; send(v); };
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  ta.addEventListener('input', () => { ta.style.height = ''; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.x !== undefined) close();
    else if (b.dataset.q) send(b.dataset.q);
    else if (b.dataset.sup !== undefined) { close(); openSupport(chat.filter((m) => m.role === 'user').slice(-1).map((m) => m.text)[0] || ''); }
    else if (b.dataset.inbox !== undefined) { close(); openInbox(); }
  });
  paint();
  if (q) send(q); else setTimeout(() => ta.focus(), 250);
}

// ---------- talking to the team ----------
function deviceNote() {
  const ua = navigator.userAgent;
  const dev = /iPad|Macintosh.*Mobile|Macintosh(?=.*Safari)(?!.*Chrome)/.test(ua) && navigator.maxTouchPoints > 1 ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Other';
  const app = matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'app' : 'browser';
  return `${dev}, ${app}, ${screen.width}×${screen.height}`;
}
export async function openSupport(prefill = '') {
  if (!ready()) return;
  let d = { tickets: [], on: true };
  try { d = await api('/support'); notices.support_unread = 0; paintDot(); } catch (e) { if (!navigator.onLine) { toast(t('ইন্টারনেট নেই। সংযোগ চালু করে আবার চেষ্টা করুন।')); return; } }
  const cur = d.tickets.find((x) => x.status !== 'closed');
  const box = h(`<div class="hlp sup">
    <div class="hlph">${MAS('book')}<div><b>${t('টিমকে লিখুন')}</b><small>${t('সাধারণত ২৪ ঘণ্টার মধ্যে উত্তর আসে')}</small></div><button class="ib" data-x aria-label="${t('বন্ধ')}">${icon('close')}</button></div>
    <div class="hlpm">${cur ? cur.msgs.map((m) => `<div class="hb ${m.from_admin ? 'ai' : 'me'}">${m.from_admin ? MAS('hello') : ''}<div>${rich(m.body)}<small>${esc(ago(m.at))}</small></div></div>`).join('') : `<div class="hb ai">${MAS('hello')}<div>${t('সমস্যাটা খুলে বলুন। পেমেন্টের ব্যাপার হলে TrxID দিন। স্ক্রিনশট লাগলে WhatsApp এ পাঠাতে পারেন।')}</div></div>`}</div>
    ${d.on ? `<form class="hlpf"><textarea rows="2" maxlength="3000" placeholder="${t('আপনার কথা লিখুন…')}">${esc(prefill)}</textarea><button class="btn primary" aria-label="${t('পাঠান')}">${icon('fwdarrow')}</button></form>` : `<p class="muted hpad">${t('এখন অ্যাপ থেকে লেখা বন্ধ আছে।')}</p>`}
    ${d.tickets.filter((x) => x !== cur).length ? `<details class="hold"><summary>${t('আগের কথোপকথন')}</summary>${d.tickets.filter((x) => x !== cur).map((x) => `<div class="hot"><b>${esc(x.subject)}</b><small>${esc(ago(x.updated_at))}</small></div>`).join('')}</details>` : ''}
  </div>`);
  const close = custom(box, { cls: 'hlpwrap' });
  $('[data-x]', box).onclick = () => close();
  const list = $('.hlpm', box);
  list.scrollTop = list.scrollHeight;
  const form = $('form', box);
  if (!form) return;
  const ta = $('textarea', form);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = ta.value.trim();
    if (v.length < 2) return;
    const btn = $('button', form); btn.disabled = true;
    try {
      await api('/support', { body: v, ticket_id: cur ? cur.id : undefined, context: deviceNote() });
      list.insertAdjacentHTML('beforeend', `<div class="hb me"><div>${rich(v)}<small>${t('এইমাত্র')}</small></div></div>`);
      ta.value = '';
      list.scrollTop = list.scrollHeight;
      toast(t('পাঠানো হয়েছে। উত্তর এলে জানানো হবে।'), 3500);
    } catch (er) { toast(er.code === 'too_many' || er.code === 'too_many_tickets' ? t('অনেক বার্তা পাঠানো হয়েছে। একটু পরে চেষ্টা করুন।') : t('পাঠানো যায়নি। আবার চেষ্টা করুন।'), 3500); }
    btn.disabled = false;
  };
  if (!prefill) setTimeout(() => ta.focus(), 250);
}

// ---------- news from the team ----------
export async function openInbox() {
  if (!ready()) return;
  await loc();
  let msgs = [];
  try { msgs = (await api('/messages')).messages; } catch (e) { toast(t('ইন্টারনেট নেই। সংযোগ চালু করে আবার চেষ্টা করুন।')); return; }
  const seen = local.msgSeen || 0;
  const box = h(`<div class="hlp inbox">
    <div class="hlph">${MAS('yay')}<div><b>${t('বার্তা')}</b><small>${t('টিমের খবর আর অফার')}</small></div><button class="ib" data-x aria-label="${t('বন্ধ')}">${icon('close')}</button></div>
    <div class="hlpm">${msgs.length ? msgs.map((m) => `<div class="hmsg ${m.created_at > seen ? 'new' : ''}"><b>${esc(m.title)}</b>${m.body ? `<p>${rich(m.body)}</p>` : ''}<small>${esc(ago(m.created_at))}</small>${m.url ? `<button class="btn sm" data-url="${esc(m.url)}">${t('দেখুন')}</button>` : ''}</div>`).join('') : `<p class="muted hpad">${t('এখনো কোনো বার্তা নেই।')}</p>`}</div>
    <div class="hlpfoot"><button class="lnk" data-help>${icon('help')}<span>${t('সাহায্য')}</span></button><button class="lnk" data-sup>${icon('user')}<span>${t('টিমকে লিখুন')}</span>${notices.support_unread ? '<i class="ndot"></i>' : ''}</button></div>
  </div>`);
  const close = custom(box, { cls: 'hlpwrap' });
  if (msgs.length) { local.msgSeen = Math.max(seen, msgs[0].created_at); await saveLoc(); paintDot(); }
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.x !== undefined) close();
    else if (b.dataset.help !== undefined) { close(); openHelp(); }
    else if (b.dataset.sup !== undefined) { close(); openSupport(); }
    else if (b.dataset.url) { close(); openLink(b.dataset.url); }
  });
}
// Links in messages and notifications: inside the app (?open=...) or a web page.
export function openLink(u) {
  if (/^https:\/\//.test(u)) { window.open(u, '_blank', 'noopener'); return; }
  const q = new URLSearchParams(u.replace(/^.*\?/, ''));
  route(q.get('open'));
}
export function route(what) {
  if (!what || !account.user() || account.mode() === 'none') return false; // not signed in yet: the sign-in screen comes first
  if (what === 'messages') openInbox();
  else if (what === 'support') openSupport();
  else if (what === 'help') openHelp();
  else if (what === 'plans') account.plansStep(account.mode() !== 'full');
  else if (what === 'account') account.accountPage();
  else return false;
  return true;
}

// ---------- forms from the team ----------
let formOpen = false;
async function maybeForm() {
  const f = notices.form;
  if (!f || formOpen) return;
  if (document.querySelector('#acct, .tour, .modal')) { clearTimeout(maybeForm._t); maybeForm._t = setTimeout(maybeForm, 8000); return; } // try again when the screen is free
  await loc();
  if (!f.required && (local.snooze[f.id] || 0) > Date.now()) return;
  showForm(f);
}
function fieldHtml(f) {
  const req = f.required ? ' <i class="req">*</i>' : '';
  const name = `name="${esc(f.id)}"`;
  let input;
  if (f.type === 'long') input = `<textarea class="inp ta" ${name} rows="3" maxlength="3000"></textarea>`;
  else if (f.type === 'choice') input = `<div class="hopts">${f.options.map((o) => `<label class="hopt"><input type="radio" ${name} value="${esc(o)}"><span>${esc(o)}</span></label>`).join('')}</div>`;
  else if (f.type === 'multi') input = `<div class="hopts">${f.options.map((o) => `<label class="hopt"><input type="checkbox" ${name} value="${esc(o)}"><span>${esc(o)}</span></label>`).join('')}</div>`;
  else if (f.type === 'scale') input = `<div class="hscale">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" ${name} value="${n}"><span>${bn(n)}</span></label>`).join('')}</div>`;
  else input = `<input class="inp" ${name} type="${{ number: 'number', phone: 'tel', email: 'email', date: 'date' }[f.type] || 'text'}" ${f.type === 'number' || f.type === 'phone' ? 'inputmode="numeric"' : ''} maxlength="300">`;
  return `<div class="hfld" data-f="${esc(f.id)}"><div class="hfl">${esc(f.label)}${req}</div>${input}</div>`;
}
export function showForm(f) {
  formOpen = true;
  const box = h(`<form class="hform">${MAS('book')}<h3>${esc(f.title)}</h3>${f.description ? `<p class="muted">${esc(f.description)}</p>` : ''}
    ${f.fields.map(fieldHtml).join('')}
    <div class="mrow">${f.required ? '' : `<button type="button" class="btn ghost" data-later>${t('পরে')}</button>`}<button class="btn primary">${t('জমা দিন')}</button></div></form>`);
  const close = custom(box, { sticky: !!f.required, onClose: () => { formOpen = false; } });
  const later = $('[data-later]', box);
  if (later) later.onclick = async () => { await loc(); local.snooze[f.id] = Date.now() + 24 * 3600000; await saveLoc(); close(); };
  box.onsubmit = async (e) => {
    e.preventDefault();
    const answers = {};
    let missing = null;
    for (const fd of f.fields) {
      const els = $$(`[name="${CSS.escape(fd.id)}"]`, box);
      let v;
      if (fd.type === 'multi') v = els.filter((x) => x.checked).map((x) => x.value);
      else if (fd.type === 'choice' || fd.type === 'scale') v = (els.find((x) => x.checked) || {}).value || '';
      else v = els[0].value.trim();
      answers[fd.id] = v;
      $(`[data-f="${CSS.escape(fd.id)}"]`, box).classList.remove('bad');
      if (fd.required && (Array.isArray(v) ? !v.length : !v) && !missing) missing = fd;
    }
    if (missing) { const el = $(`[data-f="${CSS.escape(missing.id)}"]`, box); el.classList.add('bad'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); toast(t('"{0}" পূরণ করুন', missing.label)); return; }
    const btn = $('button.primary', box); btn.disabled = true;
    try { await api('/forms/answer', { form_id: f.id, answers }); notices.form = null; close(); toast(t('ধন্যবাদ! জমা হয়েছে।')); }
    catch (er) { btn.disabled = false; toast(er.code === 'form_required' ? t('"{0}" পূরণ করুন', er.message) : t('জমা দেওয়া যায়নি। আবার চেষ্টা করুন।'), 3500); }
  };
}

// ---------- push notifications ----------
function b64uToBytes(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
const isApple = () => /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export async function pushState() {
  const cfg = await account.getConfig();
  if (!cfg || !cfg.push_key) return 'off-server';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return isApple() && !standalone() ? 'need-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}
async function postSub(sub) {
  const j = sub.toJSON();
  await api('/push/sub', { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
  await loc(); local.pushAt = Date.now(); await saveLoc();
}
export async function enablePush() {
  const cfg = await account.getConfig();
  if (!cfg || !cfg.push_key) return false;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast(t('নোটিফিকেশনের অনুমতি দেওয়া হয়নি।'), 3500); return false; }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(cfg.push_key) });
  await postSub(sub);
  return true;
}
export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { try { await api('/push/unsub', { endpoint: sub.endpoint }); } catch (e) {} await sub.unsubscribe(); }
}
// Re-send the subscription now and then (after a new login the device changes).
async function keepPush() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return;
    await loc();
    if (local.pushAt && Date.now() - local.pushAt < 7 * 86400000 && local.pushUser === (account.user() || {}).id) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) { await postSub(sub); local.pushUser = (account.user() || {}).id; await saveLoc(); }
  } catch (e) {}
}

// ---------- on the account page ----------
export async function accountExtras(el) {
  if (!el) return;
  const st = await pushState();
  const txt = {
    on: t('চালু আছে'), off: t('বন্ধ'), denied: t('অনুমতি বন্ধ: সেটিংস থেকে চালু করুন'), unsupported: t('এই ব্রাউজারে হয় না'),
    'need-install': t('আগে Home Screen এ যোগ করুন, তারপর সেখান থেকে খুলে চালু করুন'), 'off-server': '',
  }[st];
  el.innerHTML = `<h3>${t('সাহায্য ও খবর')}</h3><div class="acbox">
    ${st === 'off-server' ? '' : `<div class="acrow"><span>${t('নোটিফিকেশন')}</span><b>${esc(txt)}</b></div>${st === 'on' || st === 'off' ? `<button class="acbtn sm ${st === 'on' ? '' : 'primary'}" data-push>${icon(st === 'on' ? 'close' : 'check')}<span>${st === 'on' ? t('নোটিফিকেশন বন্ধ করুন') : t('নোটিফিকেশন চালু করুন')}</span></button>` : ''}`}
    <div class="aclinks"><button class="acbtn sm" data-hh>${icon('help')}<span>${t('সাহায্য')}</span></button><button class="acbtn sm" data-hs>${icon('user')}<span>${t('টিমকে লিখুন')}</span></button><button class="acbtn sm" data-hm>${icon('megaphone')}<span>${t('বার্তা')}</span></button></div></div>`;
  el.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    e.stopPropagation();
    if (b.dataset.push !== undefined) {
      b.disabled = true;
      try { if (st === 'on') { await disablePush(); toast(t('নোটিফিকেশন বন্ধ')); } else if (await enablePush()) toast(t('নোটিফিকেশন চালু হয়েছে')); }
      catch (er) { toast(t('চালু করা যায়নি। আবার চেষ্টা করুন।')); }
      accountExtras(el);
    } else {
      const go = b.dataset.hh !== undefined ? openHelp : b.dataset.hs !== undefined ? openSupport : b.dataset.hm !== undefined ? openInbox : null;
      if (go) { account.closeShell(); go(); }
    }
  };
}
