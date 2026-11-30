// PDF.js loading and page rendering (only loaded when a PDF is used).
import * as store from './store.js';
import { t } from './ui.js';

let lib = null;
export async function pdfjs() {
  if (lib) return lib;
  lib = await import('./vendor/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  return lib;
}

const docs = new Map(); // fileId -> Promise<PDFDocumentProxy>
const OPTS = () => ({
  cMapUrl: new URL('./vendor/cmaps/', import.meta.url).href,
  cMapPacked: true,
  standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href,
  isEvalSupported: false,
});

export async function openBytes(bytes) {
  const L = await pdfjs();
  // pdf.js takes ownership of the buffer it is given, so pass a copy
  return L.getDocument({ data: new Uint8Array(bytes.slice(0)), ...OPTS() }).promise;
}

export function doc(fileId) {
  if (!docs.has(fileId)) {
    docs.set(fileId, (async () => {
      const bytes = await store.get('files', fileId);
      if (!bytes) throw new Error(t('PDF ফাইল পাওয়া যায়নি'));
      return openBytes(bytes);
    })());
  }
  return docs.get(fileId);
}

// Close one PDF (when no open note uses it any more)
export function release(fileId) {
  const p = docs.get(fileId);
  if (!p) return;
  docs.delete(fileId);
  p.then((d) => d.destroy()).catch(() => {});
}
export function closeAll() {
  for (const p of docs.values()) p.then((d) => d.destroy()).catch(() => {});
  docs.clear();
}

// Render page n (0-based) of fileId into canvas at a given pixels-per-unit scale.
export async function render(fileId, n, canvas, pxScale, signal) {
  const d = await doc(fileId);
  if (signal && signal.aborted) return false;
  const page = await d.getPage(n + 1);
  if (signal && signal.aborted) return false;
  const vp = page.getViewport({ scale: pxScale });
  const w = Math.max(1, Math.floor(vp.width)), h = Math.max(1, Math.floor(vp.height));
  // render off-screen first so the visible canvas never flashes blank
  const off = document.createElement('canvas');
  off.width = w; off.height = h;
  const ctx = off.getContext('2d', { alpha: false });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  const task = page.render({ canvasContext: ctx, viewport: vp, background: 'white' });
  const onAbort = () => task.cancel();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try { await task.promise; } catch (e) { off.width = off.height = 0; return false; }
  finally { if (signal) signal.removeEventListener('abort', onAbort); }
  if (signal && signal.aborted) { off.width = off.height = 0; return false; }
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d', { alpha: false }).drawImage(off, 0, 0);
  off.width = off.height = 0;
  return true;
}

// Page sizes in PDF points (as seen on screen, rotation applied)
export async function sizes(pdf, onEach) {
  const out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const pg = await pdf.getPage(i);
    const vp = pg.getViewport({ scale: 1 });
    out.push([vp.width, vp.height]);
    if (onEach) onEach(i - 1, vp.width, vp.height);
    pg.cleanup();
  }
  return out;
}
