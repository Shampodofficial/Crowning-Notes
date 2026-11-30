// Word (.docx) -> page pictures, entirely on the iPad (no internet needed).
// docx-preview lays the document out as HTML; html2canvas turns each page into an image.

let libsP = null;
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error('Word খোলার অংশটা লোড হয়নি। একবার ইন্টারনেট চালু রেখে অ্যাপ খুলুন।'));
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

// Returns [{buf: ArrayBuffer (jpeg), w, h}] — w/h in CSS pixels of the laid-out page
export async function docxToPages(file, onProg) {
  await libs();
  const buf = await file.arrayBuffer();
  const host = document.createElement('div');
  const styles = document.createElement('div');
  host.style.cssText = 'position:fixed;left:0;top:0;z-index:-5;pointer-events:none;background:#fff;color:#000';
  styles.style.display = 'none';
  document.body.append(styles, host);
  const out = [];
  try {
    await window.docx.renderAsync(buf, host, styles, {
      className: 'cnx', inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false,
      ignoreWidth: false, ignoreHeight: false, renderHeaders: true, renderFooters: true,
      renderFootnotes: true, renderEndnotes: true, useBase64URL: true, experimental: true,
    });
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await imagesReady(host);
    const secs = [...host.querySelectorAll('section.cnx')];
    if (!secs.length) throw new Error('Word ফাইলের ভেতরে কিছু পাওয়া যায়নি');
    // work out every page slice first, so progress can show "page x of y"
    const jobs = [];
    for (const sec of secs) {
      const cs = getComputedStyle(sec);
      const W = sec.offsetWidth;
      const H = sec.offsetHeight;
      let pageH = parseFloat(cs.minHeight) || 0;
      if (!pageH || pageH < W * 0.5) pageH = Math.round(W * 1.4142);
      const padT = parseFloat(cs.paddingTop) || 0, padB = parseFloat(cs.paddingBottom) || 0;
      if (H <= pageH * 1.03) { jobs.push({ sec, W, pageH, start: 0, end: H, first: true }); continue; }
      // too long for one page (no page breaks saved in the file): cut at line gaps
      const pts = breakPoints(sec);
      let start = 0, first = true;
      while (start < H - 2) {
        const room = pageH - (first ? 0 : padT) - padB;
        const limit = start + room;
        let cut = limit;
        if (limit < H) {
          const ok = pts.filter((p) => p > start + room * 0.4 && p <= limit);
          if (ok.length) cut = ok[ok.length - 1];
        } else cut = H;
        jobs.push({ sec, W, pageH, start, end: cut, first, padT });
        start = cut; first = false;
      }
    }
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      onProg && onProg(`Word থেকে পেজ বানানো হচ্ছে: ${i + 1}/${jobs.length}`);
      // render just this slice of the laid-out section, then place it on a page-sized canvas
      // bring this section to the top of the screen so the crop maths is the same for every section
      host.style.top = '0px';
      host.style.top = -Math.round(j.sec.getBoundingClientRect().top) + 'px';
      const r = j.sec.getBoundingClientRect();
      const scale = Math.min(2, 1600 / j.W);
      const sliceH = Math.max(1, j.end - j.start);
      const shot = await window.html2canvas(j.sec, {
        scale, backgroundColor: '#ffffff', logging: false, useCORS: true,
        x: r.left + window.scrollX, y: r.top + window.scrollY + j.start, width: j.W, height: sliceH,
        windowWidth: Math.max(j.W, window.innerWidth), windowHeight: Math.max(window.innerHeight, Math.ceil(r.bottom) + 10),
      });
      const cv = document.createElement('canvas');
      cv.width = Math.round(j.W * scale); cv.height = Math.round(j.pageH * scale);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(shot, 0, Math.round((j.first ? 0 : j.padT) * scale));
      shot.width = shot.height = 0;
      const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.9));
      cv.width = cv.height = 0;
      out.push({ buf: await blob.arrayBuffer(), w: j.W, h: j.pageH });
      await tick();
    }
  } finally {
    host.remove();
    styles.remove();
  }
  return out;
}
