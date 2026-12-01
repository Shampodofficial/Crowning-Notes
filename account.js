// Accounts: sign in (Google or phone), the signed licence, plans and bKash, devices, the share-sheet inbox.
// The licence is signed by the server; the app checks the signature itself, so it also works offline
// for a few days, and nobody can make a licence by editing the app's storage.
import * as store from './store.js';
import { $, $$, h, esc, bn, t, lang, icon, toast, custom, sheet, ask, settings } from './ui.js';
import { ACCOUNTS } from './config.js';

const API = './api';
let st = null;            // { session, dk, licence, pub, maxSeen, user, plan }
let lic = null;           // verified licence payload
let cfg = null;           // /api/config
let listeners = new Set();
export const enabled = () => !!ACCOUNTS;
export const onChange = (f) => listeners.add(f);
const emit = () => { for (const f of listeners) try { f(); } catch (e) { console.error(e); } };

// ---------- storage ----------
async function save() { await store.put('kv', st, 'acct', true); }
function b64u(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
async function verify(licence, pub) {
  try {
    const [body, sig] = String(licence || '').split('.');
    const key = await crypto.subtle.importKey('jwk', pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64u(sig), new TextEncoder().encode(body));
    if (!ok) return null;
    return JSON.parse(new TextDecoder().decode(b64u(body)));
  } catch (e) { return null; }
}
export async function api(path, body, { auth = true, method } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth && st && st.session) headers.authorization = 'Bearer ' + st.session;
  const r = await fetch(API + path, body === undefined && !method ? { headers, cache: 'no-store' } : { method: method || 'POST', headers, body: JSON.stringify(body || {}), cache: 'no-store' });
  let d = {};
  try { d = await r.json(); } catch (e) {}
  if (!r.ok) { const er = new Error(d.message || d.error || ('HTTP ' + r.status)); er.code = d.error || 'http_' + r.status; er.status = r.status; er.data = d; throw er; }
  return d;
}
export async function getConfig() {
  if (cfg) return cfg;
  try { cfg = await api('/config', undefined, { auth: false }); if (cfg.public_key) { st.pub = cfg.public_key; await save(); } } catch (e) { cfg = null; }
  return cfg;
}
function newDeviceKey() { return Array.from(crypto.getRandomValues(new Uint8Array(18)), (x) => x.toString(16).padStart(2, '0')).join(''); }

// ---------- state ----------
export async function init() {
  if (!enabled()) return;
  st = (await store.get('kv', 'acct')) || {};
  if (!st.dk) { st.dk = newDeviceKey(); await save(); }
  if (st.licence && st.pub) lic = await verify(st.licence, st.pub);
  if (lic && lic.dk !== st.dk) lic = null; // copied from another device
  await handleReturn();
}
const nowMs = () => Date.now();
// 'none' = not signed in, 'full', 'view' (plan ended / blocked / no plan), 'check' (must go online once)
export function mode() {
  if (!enabled()) return 'full';
  if (!st || !st.session) return 'none';
  if (!lic) return st.licence ? 'check' : 'none';
  const n = nowMs();
  if (st.maxSeen && n < st.maxSeen - 10 * 60000) return 'check'; // the clock was moved back
  if (!(lic.exp > n)) return 'view';
  if (n > lic.v) return 'check';
  return 'full';
}
export const features = () => (lic && lic.f) || {};
export function can(f) {
  if (!enabled()) return true;
  if (mode() !== 'full') return false;
  if (f === 'write') return true;
  const x = features()[f];
  if (x === undefined ? true : !!x) return true;
  const until = lic && lic.fx && lic.fx[f]; // a module bought as an add-on
  return !!until && until > nowMs();
}
export const maxNotes = () => (enabled() && lic && lic.f && lic.f.max_notes) || 0;
export const user = () => (st && st.user) || null;
export const licence = () => lic;
export function watermark() {
  if (!enabled() || !lic || !lic.wm) return '';
  return 'Crowning Notes · ' + (lic.n || '');
}
export const daysLeft = () => (lic ? Math.ceil((lic.exp - nowMs()) / 86400000) : 0);
export const lifetime = () => !!lic && lic.exp >= 253402214400000;

async function take(d) {
  // a login or licence answer from the server
  if (d.session) st.session = d.session;
  if (d.user) st.user = d.user;
  if ('plan' in d) st.plan = d.plan;
  if (d.licence) {
    await getConfig();
    const v = st.pub && await verify(d.licence, st.pub);
    if (v && v.dk === st.dk) { st.licence = d.licence; lic = v; }
  }
  st.maxSeen = Math.max(st.maxSeen || 0, nowMs(), d.server_time || 0);
  st.checked = nowMs();
  await save();
  emit();
}
let refreshing = null;
export function refresh(force) {
  if (!enabled() || !st || !st.session || !navigator.onLine) return Promise.resolve(false);
  if (!force && st.checked && nowMs() - st.checked < 6 * 3600000 && mode() === 'full') return Promise.resolve(true);
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try { await take(await api('/licence', { device_key: st.dk })); return true; }
    catch (e) {
      if (e.code === 'device_removed' || e.code === 'no_session') { await signOutLocal(); toast(t('এই ডিভাইস অ্যাকাউন্ট থেকে সরানো হয়েছে। আবার লগইন করুন।'), 5000); }
      else if (e.code === 'blocked') { st.blocked = e.data && e.data.message || ''; lic = lic ? { ...lic, exp: 0 } : null; await save(); emit(); }
      return false;
    } finally { refreshing = null; }
  })();
  return refreshing;
}
async function signOutLocal() {
  const dk = st.dk;
  st = { dk, pub: st.pub };
  lic = null;
  await save();
  emit();
}
export async function signOut() {
  try { await api('/logout', {}); } catch (e) {}
  await signOutLocal();
}

// ---------- bot check (Cloudflare Turnstile), only when it is set up on the server ----------
let tsLoad = null;
async function captcha() {
  const c = await getConfig();
  if (!c || !c.turnstile) return '';
  if (!tsLoad) tsLoad = new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.async = true; sc.onload = res; sc.onerror = rej; document.head.append(sc); });
  try { await tsLoad; } catch (e) { return ''; }
  return new Promise((res) => {
    const box = document.createElement('div');
    box.className = 'tsbox';
    (screen ? $('.acstep:not(.out)', screen) || document.body : document.body).append(box);
    let done = false;
    const fin = (tk) => { if (done) return; done = true; res(tk || ''); setTimeout(() => { try { window.turnstile.remove(id); } catch (e) {} box.remove(); }, 50); };
    const id = window.turnstile.render(box, { sitekey: c.turnstile, appearance: 'interaction-only', callback: fin, 'error-callback': () => fin(''), 'expired-callback': () => fin('') });
    setTimeout(() => fin(''), 30000);
  });
}

// ---------- sign in ----------
async function googleStart() {
  const c = await getConfig();
  if (!c || !c.google_client_id) { toast(t('Google লগইন এখনো চালু হয়নি')); return; }
  const nonce = newDeviceKey(), state = 'cnlogin.' + newDeviceKey();
  try { sessionStorage.setItem('cn-login', JSON.stringify({ nonce, state })); } catch (e) {}
  const p = new URLSearchParams({ client_id: c.google_client_id, redirect_uri: location.origin + location.pathname, response_type: 'id_token', scope: 'openid email profile', nonce, state, prompt: 'select_account' });
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + p;
}
let pendingLogin = null;
async function handleReturn() {
  // back from Google sign-in
  const raw = location.hash.slice(1);
  if (/(^|&)state=cnlogin\./.test(raw)) {
    const p = new URLSearchParams(raw);
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    let saved = {};
    try { saved = JSON.parse(sessionStorage.getItem('cn-login') || '{}'); sessionStorage.removeItem('cn-login'); } catch (e) {}
    if (p.get('id_token') && p.get('state') === saved.state) pendingLogin = { kind: 'google', id_token: p.get('id_token'), nonce: saved.nonce };
    else if (p.get('error')) pendingLogin = { kind: 'error', error: p.get('error') };
  }
  // back from bKash
  const q = new URLSearchParams(location.search);
  if (q.get('pay')) {
    pendingLogin = pendingLogin || { kind: 'pay', result: q.get('pay') };
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
  }
}
const devName = () => {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  const m = ua.match(/Android[^;]*;\s*([^;)]+)/); if (m) return m[1].replace(/Build.*/, '').trim().slice(0, 40) || 'Android';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  return 'Device';
};

// ---------- the welcome / sign-in screen ----------
const ERR = {
  wrong_code: 'কোডটা মেলেনি। আবার দেখে লিখুন।', code_expired: 'কোডের মেয়াদ শেষ। নতুন কোড নিন।', too_many: 'অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।',
  bad_phone: 'ফোন নম্বরটা ঠিক নেই (01XXXXXXXXX)।', sms_failed: 'SMS পাঠানো যায়নি। একটু পরে চেষ্টা করুন বা Google দিয়ে ঢুকুন।', blocked: 'এই অ্যাকাউন্ট বন্ধ করা হয়েছে। সাপোর্টে যোগাযোগ করুন।',
  signup_closed: 'এখন নতুন অ্যাকাউন্ট খোলা বন্ধ আছে।', no_swaps: 'এই মাসে আর ডিভাইস বদলানো যাবে না। সাপোর্টে যোগাযোগ করুন।', captcha: 'যাচাই হয়নি, আবার চেষ্টা করুন।',
  phone_taken: 'এই নম্বর অন্য একটা অ্যাকাউন্টে আছে।', name_required: 'নাম লিখুন।', bad_token: 'Google লগইন যাচাই হয়নি। আবার চেষ্টা করুন।', email_not_verified: 'Google অ্যাকাউন্টের ইমেইল যাচাই করা নেই।',
  bkash_off: 'bKash এখনো চালু হয়নি।', already_used: 'এই ফ্রি প্ল্যান আগেই নেওয়া হয়েছে।', pending_expired: 'সময় শেষ, আবার লগইন করুন।',
};
const errText = (e) => (!navigator.onLine ? t('ইন্টারনেট নেই। সংযোগ চালু করে আবার চেষ্টা করুন।') : t(ERR[e.code] || 'কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।'));
const taka = (n) => '৳' + (lang() === 'bn' ? bn(Number(n).toLocaleString('en-IN')) : Number(n).toLocaleString('en-IN'));
const daysText = (d) => (!d ? t('লাইফটাইম') : d % 365 === 0 ? t('{0} বছর', bn(d / 365)) : d % 30 === 0 ? t('{0} মাস', bn(d / 30)) : t('{0} দিন', bn(d)));
const FEAT = [['sync', 'Google Drive সিঙ্ক'], ['export', 'PDF Export ও শেয়ার'], ['import', 'PDF, Word, ছবি Import'], ['record', 'লেকচার রেকর্ডিং'], ['ocr', 'হাতের লেখা থেকে টেক্সট']];
// Study modules: part of a plan, or bought as an add-on.
export const MODULES = [['ai', 'AI পড়ার সহকারী'], ['cards', 'ফ্ল্যাশকার্ড ও রিভিশন'], ['hls', 'হাইলাইট সামারি'], ['pdftext', 'PDF এর লেখা বেছে হাইলাইট, অনুবাদ, ডিকশনারি'], ['links', 'নোট থেকে নোটে লিংক'], ['timer', 'পড়ার টাইমার ও হিসাব'], ['outline', 'Export করা PDF এ বুকমার্কের সূচি']];
export const moduleName = (k) => t((MODULES.find((x) => x[0] === k) || [, k])[1]);

let screen = null;
function shell() {
  if (screen) return screen;
  screen = h(`<div id="acct" role="dialog" aria-modal="true"><div class="acbg"></div><div class="accard"><div class="acin"></div></div></div>`);
  document.body.append(screen);
  document.body.classList.add('acopen');
  requestAnimationFrame(() => screen.classList.add('on'));
  return screen;
}
export function closeShell() {
  if (!screen) return;
  const s = screen; screen = null;
  document.body.classList.remove('acopen');
  s.classList.remove('on');
  setTimeout(() => s.remove(), 300);
}
function step(html, back) {
  const box = $('.acin', shell());
  const el = h(`<div class="acstep">${back ? `<button class="acback" data-back>${icon('back')}<span>${t('ফিরে যান')}</span></button>` : ''}${html}</div>`);
  const old = box.firstElementChild;
  if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 260); }
  box.append(el);
  if (back) $('[data-back]', el).onclick = back;
  const f = el.querySelector('input:not([type=hidden])');
  if (f && !matchMedia('(pointer: coarse)').matches) setTimeout(() => f.focus(), 280);
  return el;
}
export const mas = (pose) => `<img class="acmas" src="mascot/${pose}.webp" alt="">`;
function busy(btn, on) { if (!btn) return; btn.disabled = on; btn.classList.toggle('loading', on); }

// The whole first-run flow: sign in, device check, profile, plan.
export async function gate() {
  if (!enabled()) return;
  if (pendingLogin) {
    const p = pendingLogin; pendingLogin = null;
    if (p.kind === 'google') { shell(); step(`${mas('think')}<h2>${t('যাচাই হচ্ছে…')}</h2>`); await loginWith(async () => api('/auth/google', { id_token: p.id_token, nonce: p.nonce, device_key: st.dk, device_name: devName(), turnstile: await captcha() }, { auth: false })); }
    else if (p.kind === 'error' && p.error !== 'access_denied') toast(t('Google লগইন হয়নি, আবার চেষ্টা করুন'));
    else if (p.kind === 'pay') payResult(p.result);
  }
  if (mode() === 'none') { welcome(); return; }
  refresh().then(() => afterLogin(false));
  afterLogin(false);
}
async function afterLogin(fromLogin) {
  if (mode() === 'none') { welcome(); return; }
  const u = user();
  if (u && u.needs_profile) { profileStep(); return; }
  if (mode() === 'view' && fromLogin) { plansStep(true); return; }
  if (fromLogin) {
    step(`${mas('yay')}<h2>${t('সব তৈরি!')}</h2><p class="acsub">${lic && lic.pn ? t('আপনার প্ল্যান: {0}', esc(lic.pn)) : ''}</p><button class="acbtn primary" data-go>${t('শুরু করি')}</button>`).querySelector('[data-go]').onclick = closeShell;
    return;
  }
  closeShell();
}
async function loginWith(fn, btn) {
  busy(btn, true);
  try { await take(await fn()); busy(btn, false); afterLogin(true); return true; }
  catch (e) {
    busy(btn, false);
    if (e.code === 'device_limit') { deviceStep(e.data); return false; }
    if (!screen) welcome();
    toast(errText(e), 4000);
    return false;
  }
}
async function welcome() {
  const c = await getConfig();
  const el = step(`${mas('wave')}<h1>${t('Crowning Notes এ স্বাগতম')}</h1><p class="acsub">${t('হাতে লেখা নোট, PDF এ দাগানো, সব এক জায়গায়।')}</p>
    <button class="acbtn google" data-g><svg viewBox="0 0 48 48" class="gl"><path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-2.8-.4-4H24v7.4h12c-.2 2-1.6 5-4.6 7l7.1 5.5c4.2-3.9 6.6-9.6 6.6-15.9z"/><path fill="#34A853" d="M24 46c6 0 11-2 14.6-5.4l-7.1-5.5c-1.9 1.3-4.4 2.2-7.5 2.2-5.8 0-10.6-3.8-12.4-9.1l-7.3 5.7C7.9 41 15.4 46 24 46z"/><path fill="#FBBC05" d="M11.6 28.2c-.5-1.4-.7-2.8-.7-4.2s.3-2.9.7-4.2l-7.3-5.7C2.8 17.1 2 20.4 2 24s.8 6.9 2.3 9.9l7.3-5.7z"/><path fill="#EA4335" d="M24 10.7c3.3 0 5.6 1.4 6.9 2.6l6.3-6.2C33 3.4 28 2 24 2 15.4 2 7.9 7 4.3 14.1l7.3 5.7c1.8-5.3 6.6-9.1 12.4-9.1z"/></svg><span>${t('Google দিয়ে চালিয়ে যান')}</span></button>
    ${c && c.sms ? `<button class="acbtn" data-p>${icon('phone')}<span>${t('ফোন নম্বর দিয়ে')}</span></button>` : ''}
    ${c && c.dev ? `<button class="acbtn" data-dev>Dev login</button>` : ''}
    <p class="acfine">${t('চালিয়ে গেলে আপনি আমাদের')} <a href="privacy.html" target="_blank">${t('প্রাইভেসি নীতি')}</a> ${t('মেনে নিচ্ছেন। আপনার নোট আপনার ডিভাইস আর আপনার Google Drive এই থাকে।')}</p>
    ${!navigator.onLine ? `<p class="acwarn">${t('প্রথমবার লগইনের জন্য ইন্টারনেট লাগবে।')}</p>` : ''}`);
  $('[data-g]', el).onclick = googleStart;
  const pb = $('[data-p]', el); if (pb) pb.onclick = phoneStep;
  const db = $('[data-dev]', el); if (db) db.onclick = async () => { const em = prompt('email', 'test@test.local'); if (em) loginWith(() => api('/auth/dev', { email: em, device_key: st.dk, device_name: devName() }, { auth: false }), db); };
}
function phoneStep() {
  const el = step(`${mas('hello')}<h2>${t('আপনার ফোন নম্বর')}</h2><p class="acsub">${t('এই নম্বরে ৬ অঙ্কের একটা কোড পাঠাব।')}</p>
    <label class="acfield"><span class="pre">+88</span><input type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="01XXXXXXXXX" maxlength="14"></label>
    <button class="acbtn primary" data-s>${t('কোড পাঠান')}</button>`, welcome);
  const inp = $('input', el), b = $('[data-s]', el);
  const go = async () => {
    busy(b, true);
    try { const r = await api('/auth/otp/send', { phone: inp.value, lang: lang(), turnstile: await captcha() }, { auth: false }); busy(b, false); codeStep(inp.value, r.dev_code); }
    catch (e) { busy(b, false); toast(errText(e), 4000); }
  };
  b.onclick = go;
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
}
function codeStep(phone, dev) {
  const el = step(`${mas('think')}<h2>${t('কোডটা লিখুন')}</h2><p class="acsub">${t('{0} নম্বরে SMS গেছে।', esc(phone))}${dev ? ` (dev: ${dev})` : ''}</p>
    <input class="accode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••">
    <button class="acbtn primary" data-v>${t('যাচাই করুন')}</button><button class="lnk" data-r>${t('নতুন কোড পাঠান')}</button>`, phoneStep);
  const inp = $('input', el), b = $('[data-v]', el);
  const go = () => loginWith(() => api('/auth/otp/verify', { phone, code: inp.value, device_key: st.dk, device_name: devName() }, { auth: false }), b);
  b.onclick = go;
  inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 6); if (inp.value.length === 6) go(); });
  $('[data-r]', el).onclick = async () => { try { await api('/auth/otp/send', { phone, lang: lang(), turnstile: await captcha() }, { auth: false }); toast(t('নতুন কোড পাঠানো হয়েছে')); } catch (e) { toast(errText(e), 4000); } };
}
function deviceStep(d) {
  const list = d.devices || [];
  const el = step(`${mas('oops')}<h2>${t('ডিভাইসের সীমা পূর্ণ')}</h2>
    <p class="acsub">${t('এই অ্যাকাউন্ট সর্বোচ্চ {0}টা ডিভাইসে চলে। এখানে চালাতে একটা পুরোনো ডিভাইস সরান।', bn(d.limit))} ${d.swaps_left > 0 ? t('এই মাসে আরো {0} বার বদলাতে পারবেন।', bn(d.swaps_left)) : ''}</p>
    <div class="acdevs">${list.map((x) => `<button class="acdev" data-id="${esc(x.id)}" ${d.swaps_left > 0 ? '' : 'disabled'}>${icon('tablet')}<span><b>${esc(x.name)}</b><small>${t('শেষ ব্যবহার')}: ${esc(new Date(x.last_seen).toLocaleDateString(lang() === 'bn' ? 'bn-BD' : 'en-GB'))}${x.city ? ' · ' + esc(x.city) : ''}</small></span><em>${t('সরান')}</em></button>`).join('')}</div>
    ${d.swaps_left > 0 ? '' : `<p class="acwarn">${t(ERR.no_swaps)}</p>`}`, welcome);
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    if (!(await ask({ title: t('"{0}" সরিয়ে এই ডিভাইসে চালাবেন? ওই ডিভাইসে অ্যাপ আর চলবে না।', b.querySelector('b').textContent), ok: t('সরান'), danger: true }))) return;
    loginWith(() => api('/auth/replace', { pending: d.pending, remove: b.dataset.id, device_name: devName() }, { auth: false }), b);
  });
}
function profileStep(fromAccount) {
  const u = user() || {};
  const el = step(`${mas('hello')}<h2>${fromAccount ? t('প্রোফাইল') : t('নিজের সম্পর্কে একটু বলুন')}</h2>
    <label class="acf"><span>${t('নাম')} *</span><input name="name" value="${esc(u.name || '')}" autocomplete="name" maxlength="80"></label>
    <label class="acf"><span>${t('ফোন')} *</span><input name="phone" type="tel" inputmode="numeric" value="${esc(u.phone || '')}" ${u.phone_verified ? 'readonly' : ''} placeholder="01XXXXXXXXX" autocomplete="tel-national"></label>
    <label class="acf"><span>${t('প্রতিষ্ঠান')}</span><input name="institution" value="${esc(u.institution || '')}" placeholder="${t('যেমন: Dhaka Medical College')}" maxlength="120"></label>
    <label class="acf"><span>${t('বর্ষ / শ্রেণি')}</span><input name="level" value="${esc(u.level || '')}" placeholder="${t('যেমন: 3rd year MBBS')}" maxlength="60"></label>
    <button class="acbtn primary" data-s>${t('সেভ করুন')}</button>`, fromAccount ? () => closeShell() : null);
  const b = $('[data-s]', el);
  b.onclick = async () => {
    const v = (n) => $(`[name="${n}"]`, el).value.trim();
    busy(b, true);
    try {
      const r = await api('/me', { name: v('name'), institution: v('institution'), level: v('level'), ...(u.phone_verified ? {} : { phone: v('phone') }) });
      st.user = r.user; await save(); busy(b, false);
      if (fromAccount) { closeShell(); toast(t('সেভ হয়েছে')); } else afterLogin(true);
    } catch (e) { busy(b, false); toast(errText(e), 4000); }
  };
}

// ---------- plans ----------
function planCard(p) {
  const f = p.features || {};
  const addon = p.kind === 'addon';
  const items = addon ? MODULES.filter(([k]) => f[k]).map(([, l]) => t(l)) : FEAT.filter(([k]) => f[k] !== false).map(([, l]) => t(l));
  if (!addon) {
    const mods = MODULES.filter(([k]) => f[k] !== false);
    if (mods.length === MODULES.length) items.push(t('সব স্টাডি মডিউল (AI, ফ্ল্যাশকার্ড, টাইমার…)'));
    else mods.forEach(([, l]) => items.push(t(l)));
    if (f.max_notes) items.unshift(t('সর্বোচ্চ {0}টা নোট', bn(f.max_notes)));
    items.push(t('{0}টা ডিভাইস', bn(p.device_limit)));
  } else if (f.ai && f.ai_daily) items.push(t('দিনে আরো {0} বার AI', bn(f.ai_daily)));
  return `<button class="acplan" data-plan="${esc(p.id)}"><div class="aph"><b>${esc(lang() === 'en' && p.name_en ? p.name_en : p.name)}</b><span class="apr">${p.price ? taka(p.price) : t('ফ্রি')}</span></div>
    <small class="apd">${daysText(p.days)}${(lang() === 'en' ? p.description_en : p.description) ? ' · ' + esc(lang() === 'en' ? p.description_en : p.description) : ''}</small>
    <ul>${items.map((x) => `<li>${icon('check')}${esc(x)}</li>`).join('')}</ul></button>`;
}
export async function plansStep(expired, focus) {
  const c = (cfg = null, await getConfig());
  let plans = (c && c.plans) || [];
  try { plans = (await api('/plans')).plans; } catch (e) {}
  const full = mode() === 'full';
  let base = plans.filter((p) => p.kind !== 'addon');
  let adds = full ? plans.filter((p) => p.kind === 'addon') : [];
  if (focus) { adds = adds.filter((p) => p.features && p.features[focus]); base = base.filter((p) => !p.features || p.features[focus] !== false); }
  const el = step(`${mas(expired ? 'think' : 'book')}<h2>${focus ? esc(moduleName(focus)) : expired ? t('একটা প্ল্যান বেছে নিন') : t('প্ল্যান')}</h2>
    <p class="acsub">${expired ? t('প্ল্যান চালু না থাকলে শুধু আগের নোট দেখা যাবে।') : focus ? t('এই মডিউল আপনার প্ল্যানে নেই। আলাদা করে নিন, অথবা এমন প্ল্যান নিন যাতে এটা আছে।') : ''}</p>
    ${focus && adds.length ? `<h3 class="acsec">${t('শুধু এই মডিউল')}</h3><div class="acplans">${adds.map(planCard).join('')}</div><h3 class="acsec">${t('অথবা পুরো প্ল্যান')}</h3>` : ''}
    <div class="acplans">${base.map(planCard).join('') || `<p class="muted">${t('এখন কোনো প্ল্যান বিক্রি হচ্ছে না।')}</p>`}</div>
    ${!focus && adds.length ? `<h3 class="acsec">${t('এক্সট্রা মডিউল')}</h3><p class="acsub">${t('আপনার প্ল্যানের সাথে আলাদা করে যোগ করুন।')}</p><div class="acplans">${adds.map(planCard).join('')}</div>` : ''}
    ${c && c.manual_pay_text ? `<div class="acmanual">${icon('info')}<p>${esc(lang() === 'en' && c.manual_pay_text_en ? c.manual_pay_text_en : c.manual_pay_text)}${c.support_phone ? ` <a href="https://wa.me/${esc(c.support_phone.replace(/\D/g, '').replace(/^0/, '880'))}" target="_blank" rel="noopener">WhatsApp: ${esc(c.support_phone)}</a>` : ''}</p></div>` : ''}
    <button class="lnk" data-later>${expired ? t('এখন না, শুধু নোট দেখব') : t('বন্ধ করুন')}</button>`, null);
  $('[data-later]', el).onclick = closeShell;
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-plan]');
    if (!b) return;
    const p = plans.find((x) => x.id === b.dataset.plan);
    if (!p) return;
    busy(b, true);
    try {
      if (!p.price) { await take(await api('/plans/claim', { plan_id: p.id })); busy(b, false); payResult('ok'); return; }
      if (!c.bkash) { busy(b, false); toast(t(ERR.bkash_off) + ' ' + ((lang() === 'en' && c.manual_pay_text_en) || c.manual_pay_text || ''), 6000); return; }
      const r = await api('/pay/bkash/create', { plan_id: p.id });
      location.href = r.url; // bKash page, it comes back to /?pay=ok
    } catch (er) { busy(b, false); toast(errText(er), 4000); }
  });
}
async function payResult(r) {
  if (r === 'ok') {
    await refresh(true);
    step(`${mas('yay')}<h2>${t('ধন্যবাদ!')}</h2><p class="acsub">${t('আপনার প্ল্যান চালু হয়েছে।')}${lic ? ' ' + (lifetime() ? t('মেয়াদ: লাইফটাইম') : t('মেয়াদ আছে {0} দিন', bn(daysLeft()))) : ''}</p><button class="acbtn primary" data-go>${t('শুরু করি')}</button>`).querySelector('[data-go]').onclick = closeShell;
  } else if (r === 'cancel') toast(t('পেমেন্ট বাতিল করা হয়েছে'));
  else toast(t('পেমেন্ট হয়নি। টাকা কাটা হলে সাপোর্টে TrxID দিন।'), 6000);
}

// "This needs a plan": shown when a feature is not in the user's plan, or the plan ended.
export function need(f) {
  if (can(f)) return true;
  const m = mode();
  if (m === 'none') { welcome(); return false; }
  if (m === 'check') { refresh(true).then((ok) => toast(ok ? t('যাচাই হয়েছে, আবার চেষ্টা করুন') : t('একবার ইন্টারনেট চালু করে অ্যাপটা খুলুন, তারপর আবার চালু হবে।'), 4000)); return false; }
  const ended = m === 'view';
  const isModule = MODULES.some(([k]) => k === f);
  sheet(ended ? t('মেয়াদ শেষ') : isModule ? t('"{0}" আপনার প্ল্যানে নেই', moduleName(f)) : t('এই সুবিধা আপনার প্ল্যানে নেই'), [
    { label: ended ? t('নবায়ন করুন') : isModule ? t('মডিউলটা নিন') : t('প্ল্যান আপগ্রেড করুন'), icon: 'star', on: () => plansStep(ended, ended ? null : isModule ? f : null) },
    { label: t('এখন না'), icon: 'close', on: () => {} },
  ]);
  return false;
}

// ---------- account page ----------
export async function accountPage() {
  let me;
  try { me = await api('/me'); st.user = me.user; await save(); }
  catch (e) { if (e.code === 'device_removed' || e.code === 'no_session') { await signOutLocal(); welcome(); return; } me = null; }
  const u = user() || {};
  const m = mode();
  const exp = lic ? (lifetime() ? t('লাইফটাইম') : lic.exp > nowMs() ? t('{0} পর্যন্ত ({1} দিন বাকি)', new Date(lic.exp).toLocaleDateString(lang() === 'bn' ? 'bn-BD' : 'en-GB'), bn(daysLeft())) : t('মেয়াদ শেষ')) : '';
  const el = step(`<div class="achead">${mas('hello')}<div><h2>${esc(u.name || t('আমার অ্যাকাউন্ট'))}</h2><p class="acsub">${esc(u.email || u.phone || '')}</p></div></div>
    <div class="acbox"><div class="acrow"><span>${t('প্ল্যান')}</span><b>${esc((lic && lic.pn) || t('নেই'))}</b></div><div class="acrow"><span>${t('মেয়াদ')}</span><b class="${m === 'full' ? '' : 'bad'}">${esc(exp)}</b></div>
      ${me && me.addons && me.addons.filter((x) => x.expires_at > nowMs()).length ? me.addons.filter((x) => x.expires_at > nowMs()).map((x) => `<div class="acrow"><span>${esc(x.name)}</span><b>${x.expires_at >= 253402214400000 ? t('লাইফটাইম') : t('{0} পর্যন্ত', new Date(x.expires_at).toLocaleDateString(lang() === 'bn' ? 'bn-BD' : 'en-GB'))}</b></div>`).join('') : ''}
      <button class="acbtn primary sm" data-plans>${m === 'full' ? t('মেয়াদ বাড়ান / আপগ্রেড') : t('নবায়ন করুন')}</button></div>
    <div class="acmore" id="acmore"></div>
    ${me ? `<h3>${t('ডিভাইস')} <small>${bn(me.devices.length)}/${bn(me.device_limit)}</small></h3><div class="acdevs">${me.devices.map((x) => `<div class="acdev ${x.current ? 'cur' : ''}">${icon('tablet')}<span><b>${esc(x.name)}${x.current ? ' · ' + t('এটা') : ''}</b><small>${esc(new Date(x.last_seen).toLocaleDateString(lang() === 'bn' ? 'bn-BD' : 'en-GB'))}${x.city ? ' · ' + esc(x.city) : ''}</small></span>${x.current ? '' : `<button class="lnk" data-rm="${esc(x.id)}" ${me.swaps_left > 0 ? '' : 'disabled'}>${t('সরান')}</button>`}</div>`).join('')}</div>
      <p class="acfine">${t('এই মাসে আরো {0} বার ডিভাইস সরাতে পারবেন।', bn(me.swaps_left))}</p>` : `<p class="acwarn">${t('ইন্টারনেট নেই, তাই ডিভাইসের তালিকা দেখানো যাচ্ছে না।')}</p>`}
    ${me && me.inbox ? `<h3>${t('অন্য অ্যাপ থেকে PDF পাঠানো')}</h3><div class="acbox"><p class="acsub">${t('WhatsApp, Telegram, Messenger থেকে Share চাপলেই "Crowning Notes এ পাঠান" আসবে। একবার চালু করে নিন।')}</p><button class="acbtn sm" data-share>${icon('share')}<span>${t('Share বোতাম চালু করুন')}</span></button></div>` : ''}
    <div class="aclinks"><button class="acbtn sm" data-prof>${icon('edit')}<span>${t('প্রোফাইল')}</span></button><button class="acbtn sm danger" data-out>${icon('logout')}<span>${t('লগআউট')}</span></button></div>`, () => closeShell());
  import('./help.js').then((x) => x.accountExtras($('#acmore', el))).catch(() => {});
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.plans !== undefined) plansStep(m !== 'full');
    else if (b.dataset.help !== undefined) { closeShell(); import('./help.js').then((x) => x.openHelp()); }
    else if (b.dataset.prof !== undefined) profileStep(true);
    else if (b.dataset.share !== undefined) shareSetup(me.inbox);
    else if (b.dataset.out !== undefined) {
      if (await ask({ title: t('লগআউট করবেন?'), message: t('এই ডিভাইসের নোট থাকবে, আবার লগইন করলে দেখতে পাবেন।'), ok: t('লগআউট') })) { await signOut(); welcome(); }
    } else if (b.dataset.rm) {
      if (!(await ask({ title: t('এই ডিভাইস সরাবেন?'), message: t('সেখানে অ্যাপ আর চলবে না।'), ok: t('সরান'), danger: true }))) return;
      try { await api('/me/device/remove', { id: b.dataset.rm }); toast(t('ডিভাইস সরানো হয়েছে')); accountPage(); } catch (er) { toast(errText(er), 4000); }
    }
  });
}

// ---------- the share-sheet button (Apple Shortcuts) ----------
async function shareSetup(link) {
  const c = await getConfig();
  const sc = (c && c.shortcut_url) || '';
  const isApple = /iPad|iPhone|Macintosh/.test(navigator.userAgent);
  const el = step(`${mas('book')}<h2>${t('Share বোতাম চালু করুন')}</h2>
    ${isApple ? `<ol class="acsteps"><li>${t('নিচের "লিংক কপি করুন" চাপুন।')}</li><li>${t('"Shortcut যোগ করুন" চাপুন, Shortcuts অ্যাপ খুলবে।')}</li><li>${t('"Add Shortcut" চাপুন, লিংক চাইলে পেস্ট করুন।')}</li><li>${t('এখন যেকোনো অ্যাপে PDF এর Share চাপুন, নিচে "Crowning Notes এ পাঠান" পাবেন। পাঠানোর পর Crowning Notes খুললেই ফাইল হাজির।')}</li></ol>
      <button class="acbtn primary" data-copy>${icon('copy')}<span>${t('লিংক কপি করুন')}</span></button>
      ${sc ? `<a class="acbtn" href="${esc(sc)}" target="_blank" rel="noopener">${icon('plus')}<span>${t('Shortcut যোগ করুন')}</span></a>` : `<p class="acwarn">${t('Shortcut এর লিংক এখনো যোগ করা হয়নি।')}</p>`}`
    : `<p class="acsub">${t('Android এ অ্যাপটা ইনস্টল করা থাকলে Share চাপলে Crowning Notes সরাসরি তালিকায় আসে, আলাদা কিছু লাগে না।')}</p><button class="acbtn" data-copy>${icon('copy')}<span>${t('তবু লিংক কপি করুন')}</span></button>`}
    <p class="acfine">${t('এই লিংক শুধু আপনার। কাউকে দেবেন না। কেউ পেয়ে গেলে নতুন লিংক বানান।')} <button class="lnk" data-new>${t('নতুন লিংক')}</button></p>`, () => accountPage());
  const copy = async (l) => { try { await navigator.clipboard.writeText(l); toast(t('লিংক কপি হয়েছে')); } catch (e) { prompt(t('এই লিংকটা কপি করুন'), l); } };
  $('[data-copy]', el).onclick = () => copy(link);
  $('[data-new]', el).onclick = async () => { try { const r = await api('/inbox/link', { renew: true }); link = r.url; copy(link); } catch (e) { toast(errText(e)); } };
}

// Files sent with "Crowning Notes এ পাঠান": fetch and import them.
let inboxBusy = false;
export async function pullInbox(importFiles) {
  if (!enabled() || inboxBusy || mode() !== 'full' || !navigator.onLine) return;
  inboxBusy = true;
  try {
    const r = await api('/inbox');
    if (!r.items || !r.items.length) return;
    const files = [];
    for (const it of r.items) {
      const res = await fetch(API + '/inbox/file/' + encodeURIComponent(it.id), { headers: { authorization: 'Bearer ' + st.session }, cache: 'no-store' });
      if (!res.ok) continue;
      const blob = await res.blob();
      let name = it.name || 'file';
      if (!/\.[a-z0-9]{2,5}$/i.test(name)) name += (blob.type || it.type) === 'application/pdf' ? '.pdf' : '';
      files.push({ file: new File([blob], name, { type: blob.type || it.type }), id: it.id });
    }
    if (!files.length) return;
    toast(t('পাঠানো {0}টা ফাইল আসছে…', bn(files.length)));
    const ok = await importFiles(files.map((x) => x.file));
    if (ok !== false) for (const x of files) await api('/inbox/done', { id: x.id }).catch(() => {});
  } catch (e) { /* try again next time */ }
  finally { inboxBusy = false; }
}
export const setShortcutUrl = (u) => { if (cfg) cfg.shortcut_url = u; };
