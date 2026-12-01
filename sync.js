// Google Drive sync. Every device signed in to the same Google account keeps the same notes.
// Notes live in a Drive folder called "Crowning Notes Sync": one small zip per note
// (pages + writing) and one file per PDF / picture. Only files this app made are visible to it.
import * as store from './store.js';
import { uid } from './ink.js';
import { t, settings, toast } from './ui.js';
import * as account from './account.js';
import { GOOGLE_CLIENT_ID, PICKER_KEY } from './config.js';

const API = 'https://www.googleapis.com/drive/v3';
const UP = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER = 'Crowning Notes Sync';
const PDF_FOLDER = 'Crowning Notes PDF';
const LS = 'cn-sync';

class AuthErr extends Error {}
// The sync folder can be seen by someone else: stop until the user fixes it
class SharedErr extends Error {}

let st = readState();
function readState() { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } }
function save() { try { localStorage.setItem(LS, JSON.stringify(st)); } catch (e) {} }

export const clientId = () => (localStorage.getItem('cn-gcid') || GOOGLE_CLIENT_ID || '').trim();
export function setClientId(v) { try { v ? localStorage.setItem('cn-gcid', v.trim()) : localStorage.removeItem('cn-gcid'); } catch (e) {} emit(); }
export const redirectUri = () => { const u = new URL('./', location.href); return u.origin + u.pathname; };
const tokenOk = () => !!(st.tok && st.exp > Date.now() + 60000);

// ---------- Pro: the server keeps Drive connected ----------
// The account server holds the long-lived Google permission and hands out one-hour passes,
// so Drive never asks to sign in again. Without the server (free app) the old sign-in is used.
let srvOn = false, srvKnown = false;
export function useServer(on) { srvOn = !!on; srvKnown = true; emit(); }
// Pro, before the account server has said whether it keeps Drive connected: do nothing yet
const waitServer = () => account.enabled() && !srvKnown;
const viaServer = () => srvOn && account.enabled() && !!account.user();
export const serverMode = () => viaServer();
const serverLinked = () => viaServer() && st.srv && !st.needLogin;
let renewing = null;
async function serverPass(renew) {
  if (renewing) return renewing;
  renewing = (async () => {
    try {
      const r = await account.api('/drive/token', renew ? { renew: true } : {});
      st.tok = r.access_token; st.exp = Date.now() + Math.max(60, (Number(r.expires_in) || 3600) - 30) * 1000;
      st.srv = true; st.needLogin = false; save();
      return true;
    } catch (e) {
      if (e.code === 'not_linked') { st.srv = false; st.tok = null; st.exp = 0; if (st.on) st.needLogin = true; save(); emit(); }
      return false; // offline or the server is busy: try again on the next sync
    }
  })();
  try { return await renewing; } finally { renewing = null; }
}
// Signed out of the account on this device: forget the Drive pass that belonged to it
export function dropServerPass() { if (st.srv) { st.tok = null; st.exp = 0; st.srv = false; save(); emit(); } }

// ---------- status ----------
let cur = 'idle', curMsg = '';
const subs = new Set();
export function status() {
  if (!clientId()) return { state: 'setup' };
  if (!st.on) return { state: 'off' };
  if (st.blocked) return { state: 'shared', last: st.last || 0, email: st.email || '', what: st.blocked };
  if (!tokenOk() && cur !== 'syncing' && !serverLinked()) return { state: 'login', last: st.last || 0, email: st.email || '', needLogin: !!st.needLogin };
  return { state: cur, msg: curMsg, last: st.last || 0, email: st.email || '' };
}
function set(s, m = '') { cur = s; curMsg = m; emit(); }
function emit() { const s = status(); for (const f of subs) { try { f(s); } catch (e) {} } }
export function onStatus(f) { subs.add(f); f(status()); return () => subs.delete(f); }
export const isOn = () => !!st.on;

// ---------- Google sign-in (full-page redirect: works inside a Home Screen app) ----------
export function signIn(silent) {
  if (viaServer()) {
    if (silent) { serverPass().then((ok) => ok && kick(0)); return; }
    account.api('/drive/start', { back: location.pathname, email: st.email || '' })
      .then((r) => location.assign(r.url))
      .catch((e) => toast(e.code === 'drive_off' ? t('Drive সিঙ্ক এখনো চালু করা হয়নি। একটু পরে চেষ্টা করুন।') : t('ইন্টারনেট নেই, পরে আবার চেষ্টা করুন')));
    return;
  }
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  st.oauth = state; st.silentAt = Date.now(); save();
  const p = new URLSearchParams({
    client_id: clientId(), redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE,
    include_granted_scopes: 'true', state, prompt: silent ? 'none' : 'select_account',
  });
  if (st.email) p.set('login_hint', st.email);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p);
}
// Called once at start. Returns 'ok', an error code, or null when this was a normal start.
export function handleRedirect() {
  const raw = location.hash.slice(1);
  const dm = raw.match(/(?:^|&)drive=([^&]*)/); // back from Google through the account server (Pro)
  if (dm) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    const r = decodeURIComponent(dm[1]);
    if (r === 'ok') { st.on = true; st.srv = true; st.needLogin = false; st.err = null; st.tok = null; st.exp = 0; save(); return 'ok'; }
    return r.replace(/^err:/, '') || 'error';
  }
  if (!/(^|&)(access_token|error)=/.test(raw)) return null;
  const p = new URLSearchParams(raw);
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  if (!st.oauth || p.get('state') !== st.oauth) return 'bad_state';
  delete st.oauth;
  if (p.get('access_token')) {
    st.tok = p.get('access_token');
    st.exp = Date.now() + (parseInt(p.get('expires_in'), 10) || 3600) * 1000;
    st.on = true; st.needLogin = false; st.err = null;
    save();
    return 'ok';
  }
  const er = p.get('error') || 'error';
  if (st.on) st.needLogin = true; // a quiet re-login did not work: wait for a tap
  save();
  return er;
}
export function turnOff() { if (viaServer()) account.api('/drive/unlink', {}).catch(() => {}); st.on = false; st.srv = false; st.tok = null; st.exp = 0; st.blocked = null; save(); set('idle'); }

// Quiet re-login is only tried at a safe moment, at most every 15 minutes, never in a loop.
// Free app (no server): renew a little BEFORE the hour runs out, on the library screen, so a long
// writing session starts with a full hour. A quiet try that Google refused is tried again after
// 6 hours (it is often a passing problem), and right away once the user taps "connect".
export function canSilentLogin() {
  if (waitServer() || viaServer()) return false; // the server renews the pass itself, no trip to Google
  if (!st.on || !clientId() || !navigator.onLine) return false;
  const soon = !st.tok || st.exp < Date.now() + 15 * 60000;
  if (!soon) return false;
  if (st.needLogin) return Date.now() - (st.silentAt || 0) > 6 * 3600000;
  return Date.now() - (st.silentAt || 0) > 15 * 60000;
}

// ---------- Drive requests ----------
async function api(method, url, body, headers = {}, as = 'json') {
  for (let i = 0; ; i++) {
    if (!tokenOk() && !(viaServer() && !st.needLogin && (await serverPass()))) throw new AuthErr();
    const r = await fetch(url, { method, body, headers: { Authorization: 'Bearer ' + st.tok, ...headers } });
    if (r.status === 401) {
      st.tok = null; save();
      if (i === 0 && viaServer() && (await serverPass(true))) continue; // pass was cut short: get a new one once
      throw new AuthErr();
    }
    if ((r.status === 429 || r.status >= 500 || (r.status === 403 && /rate/i.test(r.statusText))) && i < 3) {
      await new Promise((res) => setTimeout(res, 800 * 2 ** i)); continue;
    }
    if (!r.ok) {
      let m = '';
      try { m = (await r.json()).error.message; } catch (e) {}
      const e = new Error(`Drive ${r.status}${m ? ': ' + m : ''}`); e.status = r.status; throw e;
    }
    if (as === 'raw') return r;
    if (as === 'buf') return r.arrayBuffer();
    return r.status === 204 ? null : r.json();
  }
}
const enc = encodeURIComponent;
const FIELDS = 'id,name,modifiedTime,createdTime,appProperties';

async function listFolder() {
  const out = [];
  let next = '';
  do {
    const j = await api('GET', `${API}/files?q=${enc(`'${st.folder}' in parents and trashed=false`)}&fields=${enc('nextPageToken,files(' + FIELDS + ')')}&pageSize=1000&spaces=drive${next ? '&pageToken=' + enc(next) : ''}`);
    out.push(...(j.files || []));
    next = j.nextPageToken;
  } while (next);
  return out;
}
function multipart(meta, data, mime) {
  const b = 'cn' + Math.random().toString(36).slice(2);
  const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n`, data, `\r\n--${b}--`]);
  return { body, type: `multipart/related; boundary=${b}` };
}
async function upload(id, meta, data, mime) {
  const size = data.byteLength != null ? data.byteLength : data.size;
  const qs = `fields=${enc(FIELDS)}`;
  if (size > 4.5e6) {
    // big PDFs: resumable upload
    const r = await api(id ? 'PATCH' : 'POST', `${UP}/files${id ? '/' + id : ''}?uploadType=resumable&${qs}`, JSON.stringify(meta),
      { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime }, 'raw');
    const loc = r.headers.get('Location');
    if (loc) {
      const r2 = await fetch(loc, { method: 'PUT', body: data, headers: { 'Content-Type': mime } });
      if (!r2.ok) { const e = new Error('Drive upload ' + r2.status); e.status = r2.status; throw e; }
      return r2.json();
    }
  }
  const m = multipart(meta, data, mime);
  return api(id ? 'PATCH' : 'POST', `${UP}/files${id ? '/' + id : ''}?uploadType=multipart&${qs}`, m.body, { 'Content-Type': m.type });
}
const download = (fileId) => api('GET', `${API}/files/${fileId}?alt=media`, undefined, {}, 'buf');
async function remove(fileId) { try { await api('DELETE', `${API}/files/${fileId}`); } catch (e) { if (e.status !== 404) throw e; } }

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const JSONH = { 'Content-Type': 'application/json; charset=UTF-8' };
// Our own folder, found by the hidden mark the app put on it, so it is still found after the user
// renames or moves it. Older folders without the mark are found by name.
async function findOwn(mark, name) {
  const q = (cond) => api('GET', `${API}/files?q=${enc(`${cond} and mimeType='${FOLDER_MIME}' and trashed=false`)}&fields=files(id,createdTime)&orderBy=createdTime&spaces=drive`);
  let j = await q(`appProperties has { key='cn' and value='${mark}' }`);
  if (!(j.files && j.files.length)) j = await q(`name='${name}'`);
  return (j.files && j.files[0] && j.files[0].id) || null;
}
async function makeOwn(mark, name) {
  const meta = { name, mimeType: FOLDER_MIME, appProperties: { cn: mark } };
  if (st.home && st.home.id) meta.parents = [st.home.id];
  try { return (await api('POST', `${API}/files?fields=id`, JSON.stringify(meta), JSONH)).id; }
  catch (e) {
    if (e instanceof AuthErr || !meta.parents) throw e;
    st.home = null; save(); // the chosen folder is gone: back to My Drive
    delete meta.parents;
    return (await api('POST', `${API}/files?fields=id`, JSON.stringify(meta), JSONH)).id;
  }
}
// Who else can open this folder? Anyone besides the owner means notes could be seen by others.
async function sharedWith(id) {
  const f = await api('GET', `${API}/files/${id}?fields=id,trashed,ownedByMe,shared,driveId`);
  if (f.trashed) return { trashed: true };
  if (f.driveId) return { why: 'drive' };      // a shared drive (team drive) belongs to many people
  if (f.ownedByMe === false) return { why: 'owner' };
  if (f.shared) return { why: 'shared' };
  try {
    const p = await api('GET', `${API}/files/${id}/permissions?fields=permissions(role,type)`);
    if ((p.permissions || []).some((x) => x.role !== 'owner')) return { why: 'shared' };
  } catch (e) { if (e instanceof AuthErr) throw e; } // not allowed to read the list: the flags above decide
  return {};
}
async function guard(id) {
  const g = await sharedWith(id);
  if (g.why) { st.blocked = g.why; save(); throw new SharedErr(g.why); }
  return g;
}
async function ensureFolder() {
  if (st.folder && !st.blocked && Date.now() - (st.folderAt || 0) < 10 * 60000) return;
  if (st.blocked && Date.now() - (st.folderAt || 0) < 60000) throw new SharedErr(st.blocked); // still shared: look again once a minute
  st.folderAt = Date.now();
  if (st.folder) {
    try {
      const g = await guard(st.folder);
      if (!g.trashed) { st.folderAt = Date.now(); st.blocked = null; save(); return; }
    } catch (e) { if (e instanceof AuthErr || e instanceof SharedErr || (e.status && e.status !== 404)) throw e; }
  }
  let id = await findOwn('root', FOLDER);
  if (id) await guard(id);
  else id = await makeOwn('root', FOLDER);
  if (st.folder !== id) { st.known = {}; st.fdm = null; st.fdc = null; }
  st.folder = id; st.folderAt = Date.now(); st.blocked = null;
  save();
}

// ---------- choose where the folders live in Drive ----------
// Google's own file chooser: the user picks one of his folders, and the app gets permission for
// that folder only (no link, nothing else in his Drive). The app's two folders move inside it,
// keeping their IDs, so every other device carries on without noticing.
// The Google project number is the first part of the OAuth client ID ("123456-abc.apps.googleusercontent.com")
let pickerKey = '', pickerCid = '';
export const appId = () => ((pickerCid || clientId()).match(/^(\d+)-/) || [])[1] || '';
// Pro: the key and the client the server's Drive passes come from
export function setPickerKey(k, cid) { pickerKey = (k || '').trim(); pickerCid = (cid || '').trim(); emit(); }
const pkey = () => pickerKey || (localStorage.getItem('cn-pkey') || '').trim() || PICKER_KEY || '';
export const canChoose = () => !!(pkey() && appId());
export const homeName = () => (st.home && st.home.name) || '';
export const folderUrl = (pdf) => { const id = pdf ? st.pdfFolder : st.folder; return id ? 'https://drive.google.com/drive/folders/' + id : 'https://drive.google.com/drive/my-drive'; };

let pickerLib = null;
function loadPicker() {
  if (window.google && google.picker) return Promise.resolve();
  if (pickerLib) return pickerLib;
  pickerLib = new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = 'https://apis.google.com/js/api.js'; sc.async = true;
    sc.onload = () => window.gapi.load('picker', { callback: res, onerror: rej, timeout: 15000, ontimeout: rej });
    sc.onerror = rej;
    document.head.append(sc);
  }).catch((e) => { pickerLib = null; throw e; });
  return pickerLib;
}
function openPicker() {
  return new Promise((res) => {
    const P = google.picker;
    const view = new P.DocsView(P.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes(FOLDER_MIME).setOwnedByMe(true);
    const narrow = innerWidth < 720;
    const b = new P.PickerBuilder().addView(view).setOAuthToken(st.tok).setDeveloperKey(pkey()).setAppId(appId())
      .setTitle(t('Crowning Notes কোন ফোল্ডারে থাকবে?')).setLocale(document.documentElement.lang === 'en' ? 'en' : 'bn').setOrigin(location.origin)
      .setCallback((d) => {
        if (d.action === P.Action.PICKED) res((d.docs || [])[0] || null);
        else if (d.action === P.Action.CANCEL) res(null);
      });
    if (narrow) b.setSize(innerWidth - 16, innerHeight - 40);
    b.build().setVisible(true);
  });
}
// Returns { ok, name } or { error: 'shared' | 'owner' | 'drive' | 'inside' | 'gone' | 'offline' | 'login' | 'nokey' | 'error' }
export async function chooseFolder() {
  if (!canChoose()) return { error: 'nokey' };
  if (!navigator.onLine) return { error: 'offline' };
  try {
    if (!tokenOk() && !(viaServer() && !st.needLogin && (await serverPass()))) return { error: 'login' };
    await loadPicker();
    const doc = await openPicker();
    if (!doc) return { cancel: true };
    const id = doc.id;
    if (id === st.folder || id === st.pdfFolder) return { error: 'inside' };
    const f = await api('GET', `${API}/files/${id}?fields=id,name,parents,trashed,ownedByMe,shared,driveId,capabilities(canAddChildren)`);
    if (f.trashed) return { error: 'gone' };
    if ((f.parents || []).some((x) => x === st.folder || x === st.pdfFolder)) return { error: 'inside' };
    const g = await sharedWith(id);
    if (g.why) return { error: g.why };
    if (f.capabilities && f.capabilities.canAddChildren === false) return { error: 'owner' };
    st.home = { id, name: f.name }; save();
    // move our folders in (they keep their IDs); a folder not made yet will be made there
    const moveIn = async (fid) => {
      if (!fid) return;
      const cur = await api('GET', `${API}/files/${fid}?fields=parents`);
      const from = (cur.parents || []).filter((x) => x !== id).join(',');
      if ((cur.parents || []).includes(id) && !from) return;
      await api('PATCH', `${API}/files/${fid}?addParents=${enc(id)}${from ? '&removeParents=' + enc(from) : ''}&fields=id`, '{}', JSONH);
    };
    if (!st.folder) { const own = await findOwn('root', FOLDER); if (own) st.folder = own; }
    if (!st.pdfFolder) { const own = await findOwn('pdfroot', PDF_FOLDER); if (own) st.pdfFolder = own; }
    await moveIn(st.folder);
    await moveIn(st.pdfFolder);
    st.folderAt = 0; st.blocked = null; save(); emit();
    kick(300);
    return { ok: true, name: f.name };
  } catch (e) {
    if (e instanceof AuthErr) return { error: 'login' };
    console.warn('choose folder', e);
    return { error: navigator.onLine ? 'error' : 'offline' };
  }
}
// Put the folders back in My Drive
export async function resetHome() {
  st.home = null; save();
  try {
    for (const fid of [st.folder, st.pdfFolder]) {
      if (!fid) continue;
      const cur = await api('GET', `${API}/files/${fid}?fields=parents`);
      const from = (cur.parents || []).join(',');
      await api('PATCH', `${API}/files/${fid}?addParents=root${from ? '&removeParents=' + enc(from) : ''}&fields=id`, '{}', JSONH);
    }
    emit(); return true;
  } catch (e) { console.warn('reset home', e); emit(); return false; }
}
// One tap: take everyone else off the app's own two folders (only when the user asks).
// Sharing that comes from a folder above ours cannot be removed here; then 'inherited' is returned.
export async function unshare() {
  try {
    let inherited = false;
    for (const fid of [st.folder, st.pdfFolder]) {
      if (!fid) continue;
      const p = await api('GET', `${API}/files/${fid}/permissions?fields=${enc('permissions(id,role,permissionDetails(inherited))')}`);
      for (const x of p.permissions || []) {
        if (x.role === 'owner') continue;
        if ((x.permissionDetails || []).some((d) => d.inherited)) { inherited = true; continue; }
        await api('DELETE', `${API}/files/${fid}/permissions/${x.id}`);
      }
    }
    await recheck();
    return st.blocked ? (inherited ? 'inherited' : 'still') : 'ok';
  } catch (e) { console.warn('unshare', e); return e instanceof AuthErr ? 'login' : 'error'; }
}
// The user fixed the sharing: look again now
export function recheck() { st.folderAt = 0; st.blocked = null; save(); emit(); return run(); }

// ---------- sync ----------
let hooks = { canReplace: () => true, changed: () => {}, needAuth: () => {} };
let running = null, again = false, kT = 0;
export function init(h) { hooks = { ...hooks, ...h }; }
export function kick(delay = 3000) {
  if (!st.on) return;
  clearTimeout(kT);
  kT = setTimeout(run, delay);
}
export async function run() {
  if (running) { again = true; return running; }
  if (!st.on || !clientId()) return;
  if (waitServer()) return; // useServer() starts it
  if (!account.can('sync')) return; // not in this plan, or the plan ended
  if (!navigator.onLine) { set('offline'); return; }
  if (!tokenOk() && viaServer() && !st.needLogin) await serverPass();
  if (!tokenOk()) { emit(); hooks.needAuth(); return; }
  running = (async () => {
    set('syncing');
    let res = null;
    try {
      res = await syncOnce();
      st.last = Date.now(); st.err = null; save();
      set('idle');
    } catch (e) {
      if (e instanceof AuthErr) { set('idle'); hooks.needAuth(); }
      else if (e instanceof SharedErr) { set('shared'); }
      else { console.warn('sync', e); st.err = String((e && e.message) || e); save(); set(navigator.onLine ? 'error' : 'offline', st.err); }
    }
    running = null;
    if (res && (res.notes.size || res.lib)) { try { await hooks.changed(res); } catch (e) { console.warn(e); } }
    if (again || (res && res.waiting)) { again = false; kick(res && res.waiting ? 3000 : 800); }
  })();
  return running;
}

async function syncOnce() {
  const F = await import('./vendor/fflate.mjs');
  if (!st.email) { try { const a = await api('GET', `${API}/about?fields=user(emailAddress)`); st.email = a.user.emailAddress; save(); } catch (e) { if (e instanceof AuthErr) throw e; } }
  await ensureFolder();
  const files = await listFolder();
  const R = new Map(), B = new Map();
  let FD = null;
  for (const f of files.sort((a, b) => (a.modifiedTime < b.modifiedTime ? 1 : -1))) {
    const a = f.appProperties || {};
    if (a.cn === 'note' && a.nid) { if (!R.has(a.nid)) R.set(a.nid, f); }
    else if (a.cn === 'file' && a.fid) { if (!B.has(a.fid)) B.set(a.fid, f); }
    else if (a.cn === 'folders' && !FD) FD = f;
  }
  const K = (st.known = st.known || {});
  const out = { notes: new Set(), lib: false, waiting: false };
  const tb = (await store.get('kv', 'tomb')) || { notes: {}, folders: {} };
  tb.notes = tb.notes || {}; tb.folders = tb.folders || {};
  let tbDirty = false;

  // --- folders: one small list for all ---
  {
    const local = await store.all('folders');
    let remote = { folders: [], del: {} };
    if (FD) {
      if (FD.modifiedTime === st.fdm && st.fdc) remote = st.fdc;
      else { try { remote = JSON.parse(new TextDecoder().decode(await download(FD.id))); } catch (e) { if (e instanceof AuthErr) throw e; } }
    }
    const del = { ...(remote.del || {}) };
    for (const [id, ts] of Object.entries(tb.folders)) del[id] = Math.max(del[id] || 0, ts);
    const old = Date.now() - 90 * 86400000;
    for (const id of Object.keys(del)) if (del[id] < old) delete del[id];
    const by = new Map();
    for (const f of remote.folders || []) if (f && f.id) by.set(f.id, f);
    for (const f of local) { const o = by.get(f.id); if (!o || (f._m || 0) > (o._m || 0)) by.set(f.id, f); }
    for (const [id, ts] of Object.entries(del)) { const f = by.get(id); if (f && (f._m || 0) <= ts) by.delete(id); }
    const merged = [...by.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    const lmap = new Map(local.map((f) => [f.id, f]));
    for (const f of merged) { const l = lmap.get(f.id); if (!l || l._m !== f._m || l.name !== f.name) { await store.put('folders', f, undefined, true); out.lib = true; } }
    for (const l of local) if (!by.has(l.id)) { await store.del('folders', l.id, true); out.lib = true; }
    const body = { folders: merged, del };
    const sig = JSON.stringify(body);
    if (!FD || JSON.stringify({ folders: (remote.folders || []).slice().sort((a, b) => (a.id < b.id ? -1 : 1)), del: remote.del || {} }) !== sig) {
      const f = await upload(FD && FD.id, FD ? { name: 'folders.json', appProperties: { cn: 'folders' } } : { name: 'folders.json', parents: [st.folder], appProperties: { cn: 'folders' }, mimeType: 'application/json' }, new Blob([sig]), 'application/json');
      st.fdm = f.modifiedTime; st.fdc = body;
    } else { st.fdm = FD.modifiedTime; st.fdc = remote; }
    if (Object.keys(tb.folders).length) { tb.folders = {}; tbDirty = true; }
    save();
  }

  // --- notes ---
  const local = await store.all('notes');
  const L = new Map(local.map((n) => [n.id, n]));
  // Safety: if Drive suddenly shows no notes at all, never delete anything here; upload instead.
  if (R.size === 0 && Object.keys(K).length > 2) for (const k of Object.keys(K)) delete K[k];

  const fileMime = (n, fid) => {
    if (fid === n.pdf) return 'application/pdf';
    for (const r of n.recs || []) if (r.f === fid) return r.mime || 'audio/mp4';
    for (const p of n.pages) {
      if (p.f === fid) return p.mime || 'image/jpeg';
      for (const o of p.objs || []) if (o.f === fid) return o.mime || 'image/jpeg';
    }
    return 'application/octet-stream';
  };
  const push = async (id) => {
    const n = await store.get('notes', id);
    if (!n) return;
    const recFiles = new Set((n.recs || []).map((r) => r.f));
    for (const fid of store.noteFiles(n)) { // PDF and pictures first, so a note never arrives without them
      if (B.has(fid)) continue;
      if (recFiles.has(fid) && settings().recDrive !== true) continue; // recordings go to Drive only if the user said yes
      const buf = await store.get('files', fid);
      if (!buf) continue;
      const mime = fileMime(n, fid);
      const f = await upload(null, { name: 'file-' + fid, parents: [st.folder], appProperties: { cn: 'file', fid }, mimeType: mime }, buf, mime);
      B.set(fid, f);
    }
    const inkMap = await store.inkForNote(n.id);
    const meta = { ...n };
    delete meta._m;
    const zip = F.zipSync({ 'note.json': [F.strToU8(JSON.stringify({ v: 1, note: meta, ink: Object.fromEntries(inkMap) })), { level: 6 }] });
    const m = n._m || n.updated || 1;
    const props = { cn: 'note', nid: n.id, m: String(m) };
    const name = 'note-' + n.id + '.zip';
    const fileId = (R.get(n.id) || {}).id || (K[n.id] || {}).d;
    let f;
    try { f = await upload(fileId, fileId ? { name, appProperties: props } : { name, parents: [st.folder], appProperties: props, mimeType: 'application/zip' }, zip, 'application/zip'); }
    catch (e) {
      if (!fileId || e.status !== 404) throw e;
      f = await upload(null, { name, parents: [st.folder], appProperties: props, mimeType: 'application/zip' }, zip, 'application/zip');
    }
    K[n.id] = { m, d: f.id };
    save();
  };
  const fetchNote = async (r) => {
    const u = F.unzipSync(new Uint8Array(await download(r.id)));
    const j = JSON.parse(F.strFromU8(u['note.json']));
    if (!j || !j.note || !j.note.id || !Array.isArray(j.note.pages)) throw new Error('bad note file');
    for (const fid of store.noteFiles(j.note)) {
      if (await store.get('files', fid)) continue;
      const bf = B.get(fid);
      if (bf) await store.put('files', await download(bf.id), fid);
    }
    return j;
  };
  const pull = async (r) => {
    const j = await fetchNote(r);
    const n = j.note, m = Number((r.appProperties || {}).m) || Date.now();
    await store.replaceInk(n.id, Object.entries(j.ink || {}));
    n._m = m;
    await store.put('notes', n, undefined, true);
    K[n.id] = { m, d: r.id };
    out.notes.add(n.id); out.lib = true;
    save();
  };
  // Keep both versions when the same note was changed on two devices before they could sync.
  const keepCopy = async (n, inkEntries, tag) => {
    const c = structuredClone(n);
    delete c._m;
    c.id = uid(); c.title = n.title + ' ' + tag; c.created = Date.now();
    const map = {};
    for (const fid of store.noteFiles(n)) { const b = await store.get('files', fid); if (b) { map[fid] = uid(); await store.put('files', b, map[fid]); } }
    const c2 = store.remapFiles(c, map);
    await store.putInk(c2.id, inkEntries);
    await store.put('notes', c2);
    out.lib = true;
  };

  const ids = new Set([...L.keys(), ...R.keys(), ...Object.keys(tb.notes)]);
  for (const id of ids) {
    const l = L.get(id), r = R.get(id), k = K[id];
    if (!l && tb.notes[id]) { // deleted here
      if (r) await remove(r.id);
      delete K[id]; delete tb.notes[id]; tbDirty = true;
      continue;
    }
    if (l && tb.notes[id]) { delete tb.notes[id]; tbDirty = true; }
    const lm = l ? l._m || l.updated || 1 : 0;
    const rm = r ? Number((r.appProperties || {}).m) || 0 : 0;
    const free = hooks.canReplace(id);
    if (l && !r) {
      if (k && lm === k.m) { // deleted on another device
        if (!free) { out.waiting = true; continue; }
        await store.deleteNoteData(l, true); delete K[id];
        out.notes.add(id); out.lib = true;
      } else await push(id);
      continue;
    }
    if (!l && r) { await pull(r); continue; }
    const lc = !k || lm !== k.m, rc = !k || rm !== k.m;
    if (!k && lm === rm) { K[id] = { m: lm, d: r.id }; continue; }
    if (!lc && !rc) continue;
    if (lc && !rc) { await push(id); continue; }
    if (!free) { out.waiting = true; continue; } // wait until the pen is lifted
    if (!lc && rc) { await pull(r); continue; }
    // changed on both devices
    if (!k) { if (rm > lm) await pull(r); else await push(id); continue; }
    if (rm > lm) {
      await keepCopy(l, [...(await store.inkForNote(id))], t('(এই ডিভাইসের কপি)'));
      await pull(r);
    } else {
      const j = await fetchNote(r);
      await keepCopy(j.note, Object.entries(j.ink || {}), t('(অন্য ডিভাইসের কপি)'));
      await push(id);
    }
  }
  if (tbDirty) await store.put('kv', tb, 'tomb');

  // recordings made before the user allowed Drive: send them up now
  if (settings().recDrive === true) {
    for (const n of await store.all('notes')) for (const r of n.recs || []) {
      if (B.has(r.f) || !K[n.id]) continue;
      const buf = await store.get('files', r.f);
      if (!buf) continue;
      const f = await upload(null, { name: 'file-' + r.f, parents: [st.folder], appProperties: { cn: 'file', fid: r.f }, mimeType: r.mime || 'audio/mp4' }, buf, r.mime || 'audio/mp4');
      B.set(r.f, f);
    }
  }

  // fetch files that reached Drive after their note did (e.g. a recording shared later)
  for (const n of await store.all('notes')) for (const fid of store.noteFiles(n)) {
    if (!B.has(fid) || (await store.get('files', fid))) continue;
    await store.put('files', await download(B.get(fid).id), fid);
    out.lib = true;
  }

  // A ready-to-open PDF (with all writing) of each note in "Crowning Notes PDF", made a minute after the last change
  if (settings().drivePdf !== false && !out.waiting) {
    try { await pdfCopies(out, tb); } catch (e) { if (e instanceof AuthErr) throw e; console.warn('pdf copy', e); }
  }

  // Remove PDFs / pictures on Drive that no note uses any more (only old ones, to be safe).
  if (!out.waiting) {
    const used = new Set();
    for (const n of await store.all('notes')) for (const fid of store.noteFiles(n)) used.add(fid);
    const old = Date.now() - 2 * 86400000;
    for (const [fid, f] of B) if (!used.has(fid) && Date.parse(f.createdTime) < old) await remove(f.id);
  }
  save();
  return out;
}

async function ensurePdfFolder() {
  if (st.pdfFolder && Date.now() - (st.pdfAt || 0) < 10 * 60000) return st.pdfFolder;
  if (st.pdfFolder) {
    try { const g = await guard(st.pdfFolder); if (!g.trashed) { st.pdfAt = Date.now(); save(); return st.pdfFolder; } }
    catch (e) { if (e instanceof AuthErr || e instanceof SharedErr || (e.status && e.status !== 404)) throw e; }
  }
  let id = await findOwn('pdfroot', PDF_FOLDER);
  if (id) await guard(id);
  else id = await makeOwn('pdfroot', PDF_FOLDER);
  if (id !== st.pdfFolder) { for (const k of Object.keys(st.pdfs || {})) delete st.pdfs[k]; pdfList = null; } // new folder: make the copies again
  st.pdfFolder = id; st.pdfAt = Date.now(); save();
  return id;
}
let lastPdfList = 0, pdfList = null;
async function pdfCopies(out, tb) {
  const notes = await store.all('notes');
  const done = (st.pdfs = st.pdfs || {});
  // notes deleted here: remove their PDF copy too
  for (const id of Object.keys(done)) if (!notes.some((n) => n.id === id)) { try { await remove(done[id].d); } catch (e) { if (e instanceof AuthErr) throw e; } delete done[id]; save(); }
  const quiet = Date.now() - 60000;
  const mOf = (n) => n._m || n.updated || 1;
  const todo = notes.filter((n) => !n.lock && mOf(n) < quiet && (!done[n.id] || done[n.id].m !== mOf(n)) && hooks.canReplace(n.id));
  if (!todo.length) return;
  const folder = await ensurePdfFolder();
  if (!pdfList || Date.now() - lastPdfList > 120000) {
    pdfList = new Map();
    let next = '';
    do {
      const j = await api('GET', `${API}/files?q=${enc(`'${folder}' in parents and trashed=false`)}&fields=${enc('nextPageToken,files(id,appProperties)')}&pageSize=1000&spaces=drive${next ? '&pageToken=' + enc(next) : ''}`);
      for (const f of j.files || []) if (f.appProperties && f.appProperties.nid) pdfList.set(f.appProperties.nid, f);
      next = j.nextPageToken;
    } while (next);
    lastPdfList = Date.now();
  }
  const n = todo.sort((a, b) => mOf(a) - mOf(b))[0]; // one per round, so the app stays smooth
  const ex = pdfList.get(n.id);
  if (ex && Number(ex.appProperties.m) === mOf(n)) { done[n.id] = { d: ex.id, m: mOf(n) }; save(); return; } // another device already made it
  const io = await import('./io.js');
  const blob = await io.buildPdf(n, await store.inkForNote(n.id), n.pages.map((_, i) => i));
  const name = io.fileName(n.title) + '.pdf';
  const props = { cn: 'pdf', nid: n.id, m: String(mOf(n)) };
  let f;
  try { f = await upload(ex && ex.id, ex ? { name, appProperties: props } : { name, parents: [folder], appProperties: props, mimeType: 'application/pdf' }, blob, 'application/pdf'); }
  catch (e) { if (!ex || e.status !== 404) throw e; f = await upload(null, { name, parents: [folder], appProperties: props, mimeType: 'application/pdf' }, blob, 'application/pdf'); }
  pdfList.set(n.id, { id: f.id, appProperties: props });
  done[n.id] = { d: f.id, m: mOf(n) };
  save();
  if (todo.length > 1) out.waiting = true; // come back soon for the next one
}
export const pdfFolderId = () => st.pdfFolder || null;

// Debug / tests
export const _state = () => st;
