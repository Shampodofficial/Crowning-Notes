// Local storage on the device (IndexedDB). Everything stays on this iPad.
const DB_NAME = 'crowning-notes';
const DB_VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('notes')) d.createObjectStore('notes', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('folders')) d.createObjectStore('folders', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('ink')) d.createObjectStore('ink');
      if (!d.objectStoreNames.contains('files')) d.createObjectStore('files');
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

const rq = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });

export async function get(store, key) {
  const d = await open();
  return rq(d.transaction(store).objectStore(store).get(key));
}
// Every saved change to a note or folder gets a change stamp (_m) so Drive sync knows what is new.
// raw=true writes exactly what is given (used by sync itself, so a download is not sent back up).
let lastM = 0;
export const stamp = () => (lastM = Math.max(Date.now(), lastM + 1));
const tracked = (s) => s === 'notes' || s === 'folders';
const changed = () => { try { window.dispatchEvent(new Event('cn-local-change')); } catch (e) {} };
export async function put(store, val, key, raw) {
  const d = await open();
  if (tracked(store) && !raw) val = { ...val, _m: stamp() };
  const t = d.transaction(store, 'readwrite');
  key === undefined ? t.objectStore(store).put(val) : t.objectStore(store).put(val, key);
  await done(t);
  if (tracked(store) && !raw) changed();
  return val && val._m;
}
export async function del(store, key, raw) {
  const d = await open();
  const t = d.transaction(store, 'readwrite');
  t.objectStore(store).delete(key);
  await done(t);
  if (tracked(store) && !raw) { await tomb(store, key); changed(); }
}
// Deleted notes/folders are remembered so the deletion reaches the other devices.
async function tomb(store, id) {
  const tb = (await get('kv', 'tomb')) || { notes: {}, folders: {} };
  (tb[store] = tb[store] || {})[id] = stamp();
  await put('kv', tb, 'tomb');
}
export async function all(store) {
  const d = await open();
  return rq(d.transaction(store).objectStore(store).getAll());
}
// Ink is stored per page with keys "noteId|pageId"
const range = (noteId) => IDBKeyRange.bound(noteId + '|', noteId + '|￿');
export async function inkForNote(noteId) {
  const d = await open();
  const s = d.transaction('ink').objectStore('ink');
  const [keys, vals] = await Promise.all([rq(s.getAllKeys(range(noteId))), rq(s.getAll(range(noteId)))]);
  const m = new Map();
  keys.forEach((k, i) => m.set(k.slice(noteId.length + 1), vals[i]));
  return m;
}
export async function putInk(noteId, entries) {
  // entries: [[pageId, strokes]]
  const d = await open();
  const t = d.transaction('ink', 'readwrite');
  const s = t.objectStore('ink');
  for (const [pid, strokes] of entries) {
    if (strokes && strokes.length) s.put(strokes, noteId + '|' + pid);
    else s.delete(noteId + '|' + pid);
  }
  return done(t);
}
// Replace all ink of a note (used when a newer copy arrives from Drive)
export async function replaceInk(noteId, entries) {
  const d = await open();
  const t = d.transaction('ink', 'readwrite');
  const s = t.objectStore('ink');
  s.delete(range(noteId));
  for (const [pid, strokes] of entries) if (strokes && strokes.length) s.put(strokes, noteId + '|' + pid);
  return done(t);
}
export async function deleteNoteData(note, raw) {
  const d = await open();
  const t = d.transaction(['notes', 'ink', 'files'], 'readwrite');
  t.objectStore('notes').delete(note.id);
  t.objectStore('ink').delete(range(note.id));
  for (const f of noteFiles(note)) t.objectStore('files').delete(f);
  await done(t);
  if (!raw) { await tomb('notes', note.id); changed(); }
}
export function noteFiles(note) {
  const s = new Set();
  if (note.pdf) s.add(note.pdf);
  for (const p of note.pages) {
    if (p.f) s.add(p.f);
    for (const o of p.objs || []) if (o.t === 'im' && o.f) s.add(o.f);
  }
  for (const r of note.recs || []) if (r.f) s.add(r.f);
  return [...s];
}
// A copy of a note whose PDF / pictures / recordings point at new file ids (map: old id -> new id)
export function remapFiles(note, map) {
  const m = (f) => map[f] || f;
  return {
    ...note,
    pdf: note.pdf ? m(note.pdf) : note.pdf,
    pages: note.pages.map((p) => ({ ...p, ...(p.f ? { f: m(p.f) } : {}), objs: (p.objs || []).map((o) => (o.t === 'im' && o.f ? { ...o, f: m(o.f) } : o)) })),
    ...(note.recs ? { recs: note.recs.map((r) => ({ ...r, f: m(r.f) })) } : {}),
  };
}
export async function requestPersist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) {}
  return false;
}
export async function usage() {
  try { if (navigator.storage && navigator.storage.estimate) return await navigator.storage.estimate(); } catch (e) {}
  return null;
}
