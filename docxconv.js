import { t } from './ui.js';
// Word (.docx) -> page pictures, entirely on the iPad (no internet needed).
// docx-preview lays the document out as HTML; html2canvas turns it into page images.
// The laid-out document is kept invisible on screen (clip-path), and is drawn several
// pages at a time so long files convert quickly.

let libsP = null;
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error(t('Word খোলার অংশটা লোড হয়নি। একবার ইন্টারনেট চালু রেখে অ্যাপ খুলুন।')));
    document.head.append(s);
  });
}
function libs() {
  if (!libsP) {
    libsP = (async () => {
      const u = (f) => new URL('./vendor/' + f, import.meta.url).href;
      if (!window.JSZip) await loadScript(u('jszip.min.js'));
      if (!window.docx) await loadScript(u('docx-preview.min.js'));
      if (!window.html2canvas) await loadScript(u('html2canvas.min.js'));
    })().catch((e) => { libsP = null; throw e; });
  }
  return libsP;
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const HIDE = 'position:fixed;left:0;top:0;pointer-events:none;background:#fff;color:#000;clip-path:inset(0 100% 100% 0);-webkit-clip-path:inset(0 100% 100% 0)';
const MAX_SHOT_PX = 9.5e6; // stay well under the iPad's canvas size limit

export function cleanupLeftovers() {
  document.querySelectorAll('.cnx-store,.cnx-work,.cnx-styles').forEach((e) => e.remove());
}

function check(signal) {
  if (signal && signal.aborted) throw new DOMException('বাতিল', 'AbortError');
}

async function imagesReady(root) {
  const imgs = [...root.querySelectorAll('img')];
  await Promise.all(imgs.map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r; }))));
}

// Where a long section can be cut without slicing through a line of text
function breakPoints(sec) {
  const top = sec.getBoundingClientRect().top;
  const pts = new Set();
  sec.querySelectorAll('p, li, tr, h1, h2, h3, h4, h5, h6, img, table, hr').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.height > 0) { pts.add(Math.round(r.bottom - top)); pts.add(Math.round(r.top - top)); }
  });
  return [...pts].sort((a, b) => a - b);
}

function pageSlices(sec) {
  const cs = getComputedStyle(sec);
  const W = sec.offsetWidth, H = sec.offsetHeight;
  let pageH = parseFloat(cs.minHeight) || 0;
  if (!pageH || pageH < W * 0.5) pageH = Math.round(W * 1.4142);
  const padT = parseFloat(cs.paddingTop) || 0, padB = parseFloat(cs.paddingBottom) || 0;
  if (H <= pageH * 1.03) return { W, pageH, padT, jobs: [{ start: 0, end: H, first: true }] };
  const pts = breakPoints(sec);
  const jobs = [];
  let start = 0, first = true;
  while (start < H - 2) {
    const room = pageH - (first ? 0 : padT) - padB;
    const limit = start + room;
    let cut = limit;
    if (limit < H) {
      const ok = pts.filter((p) => p > start + room * 0.4 && p <= limit);
      if (ok.length) cut = ok[ok.length - 1];
    } else cut = H;
    jobs.push({ start, end: cut, first });
    start = cut; first = false;
  }
  return { W, pageH, padT, jobs };
}

// Returns [{buf: ArrayBuffer (jpeg), w, h}] — w/h in CSS pixels of the laid-out page
export async function docxToPages(file, onProg, signal) {
  await libs();
  check(signal);
  cleanupLeftovers();
  const buf = await file.arrayBuffer();
  const store = document.createElement('div');
  const styles = document.createElement('div');
  store.className = 'cnx-store';
  store.style.cssText = HIDE;
  styles.className = 'cnx-styles';
  styles.style.display = 'none';
  document.body.append(styles, store);
  const out = [];
  const skip = (el) => el.id === 'lib' || el.id === 'editor' || el.id === 'toast' ||
    (el.classList && (el.classList.contains('modal') || el.classList.contains('cnx-store') || el.classList.contains('drophint')));
  try {
    onProg && onProg(t('Word ফাইল সাজানো হচ্ছে…'), 0);
    await window.docx.renderAsync(buf, store, styles, {
      className: 'cnx', inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false,
      ignoreWidth: false, ignoreHeight: false, renderHeaders: true, renderFooters: true,
      renderFootnotes: true, renderEndnotes: true, useBase64URL: true, experimental: true,
    });
    check(signal);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await imagesReady(store);
    const secs = [...store.querySelectorAll('section.cnx')];
    if (!secs.length) throw new Error(t('Word ফাইলের ভেতরে কিছু পাওয়া যায়নি'));
    // count pages first so progress can show "x of y"
    const plans = secs.map((sec) => ({ sec, ...pageSlices(sec) }));
    const total = plans.reduce((a, p) => a + p.jobs.length, 0);
    let done = 0;
    for (const plan of plans) {
      // work on one section at a time, alone at the top of the (invisible) layer
      const work = document.createElement('div');
      work.className = 'cnx-work';
      work.style.cssText = HIDE + `;width:${plan.W}px`;
      work.append(plan.sec);
      document.body.append(work);
      try {
        const sec = plan.sec;
        const scale = Math.min(1.75, 1500 / plan.W);
        const maxH = Math.floor(MAX_SHOT_PX / (plan.W * scale * scale));
        // group pages so each drawing covers several pages
        const batches = [];
        let cur = [];
        for (const j of plan.jobs) {
          if (cur.length && j.end - cur[0].start > maxH) { batches.push(cur); cur = []; }
          cur.push(j);
        }
        if (cur.length) batches.push(cur);
        for (const batch of batches) {
          check(signal);
          const r = sec.getBoundingClientRect();
          const y0 = batch[0].start, y1 = batch[batch.length - 1].end;
          const shot = await window.html2canvas(sec, {
            scale, backgroundColor: '#ffffff', logging: false, useCORS: true, ignoreElements: skip,
            x: r.left + window.scrollX, y: r.top + window.scrollY + y0, width: plan.W, height: Math.max(1, y1 - y0),
            windowWidth: Math.max(plan.W, window.innerWidth), windowHeight: Math.max(window.innerHeight, Math.ceil(r.bottom) + 10),
          });
          for (const j of batch) {
            const cv = document.createElement('canvas');
            cv.width = Math.round(plan.W * scale); cv.height = Math.round(plan.pageH * scale);
            const ctx = cv.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
            const sy = Math.round((j.start - y0) * scale);
            const sh = Math.max(1, Math.min(Math.round((j.end - j.start) * scale), shot.height - sy));
            const dy = Math.round((j.first ? 0 : plan.padT) * scale);
            ctx.drawImage(shot, 0, sy, shot.width, sh, 0, dy, cv.width, sh);
            const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.86));
            cv.width = cv.height = 0;
            out.push({ buf: await blob.arrayBuffer(), w: plan.W, h: plan.pageH });
            done++;
            onProg && onProg(t('Word থেকে পেজ বানানো হচ্ছে: {0}/{1}', done, total), done / total);
          }
          shot.width = shot.height = 0;
          await tick();
        }
      } finally { work.remove(); }
    }
  } finally {
    store.remove();
    styles.remove();
  }
  return out;
}
