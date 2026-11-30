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
export async function put(store, val, key) {
  const d = await open();
  const t = d.transaction(store, 'readwrite');
  key === undefined ? t.objectStore(store).put(val) : t.objectStore(store).put(val, key);
  return done(t);
}
export async function del(store, key) {
  const d = await open();
  const t = d.transaction(store, 'readwrite');
  t.objectStore(store).delete(key);
  return done(t);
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
export async function deleteNoteData(note) {
  const d = await open();
  const t = d.transaction(['notes', 'ink', 'files'], 'readwrite');
  t.objectStore('notes').delete(note.id);
  t.objectStore('ink').delete(range(note.id));
  for (const f of noteFiles(note)) t.objectStore('files').delete(f);
  return done(t);
}
export function noteFiles(note) {
  const s = new Set();
  if (note.pdf) s.add(note.pdf);
  for (const p of note.pages) if (p.f) s.add(p.f);
  return [...s];
}
export async function requestPersist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) {}
  return false;
}
export async function usage() {
  try { if (navigator.storage && navigator.storage.estimate) return await navigator.storage.estimate(); } catch (e) {}
  return null;
}
