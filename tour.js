// The mascot guide: a small cartoon of Shampod walks around the screen and shows where things are.
import { $, h, esc, t, settings, saveSettings, icon } from './ui.js';

export const POSES = ['wave', 'hello', 'book', 'think', 'thumbs', 'oops', 'yay'];
export const mascot = (pose, cls = '') => `<img class="mas ${cls}" src="mascot/${POSES.includes(pose) ? pose : 'wave'}.webp" alt="" draggable="false">`;

const STEPS = {
  lib: () => [
    { pose: 'wave', text: t('হ্যালো! আমি সম্পদ। চলুন এক মিনিটে Crowning Notes টা ঘুরে দেখি।') },
    { pose: 'hello', sel: '[data-a="new"]', text: t('এখানে চাপলে নতুন খাতা খুলবে। Apple Pencil, S Pen বা যেকোনো স্টাইলাস দিয়ে লিখুন।') },
    { pose: 'book', sel: '[data-a="import"]', text: t('PDF, Word বা ছবি আনুন। তার ওপরেই লেখা, হাইলাইট আর দাগানো যায়।') },
    { pose: 'think', sel: '#q, [data-a="search"]', text: t('নোটের নাম ছাড়াও PDF আর টাইপ করা লেখার ভেতরে খুঁজে দেয়।') },
    { pose: 'thumbs', sel: '.ltb [data-a="sync"]', text: t('Google Drive এ যুক্ত করলে আইপ্যাড, ফোন আর ল্যাপটপে একই নোট থাকবে।') },
    { pose: 'hello', sel: '.ltb [data-a="menu"]', text: t('এখানে ডার্ক মোড, আই কমফোর্ট, ব্যাকআপ আর এই গাইড আবার দেখার অপশন।') },
    { pose: 'yay', text: t('ব্যস! একটা নোট খুললে লেখার টুলগুলোও দেখিয়ে দেব।') },
  ],
  ed: () => [
    { pose: 'wave', text: t('এটা আপনার পেজ। চলুন লেখার টুলগুলো দেখি।') },
    { pose: 'hello', sel: '.dtools', text: t('কলম, হাইলাইটার, আকৃতি, টেক্সট, ইরেজার, লাসো। যে টুল বাছা আছে সেটায় আবার ট্যাপ করলে তার সেটিংস।') },
    { pose: 'thumbs', sel: '.dstyle', text: t('রং আর মোটা-চিকন। বাছাই করা রঙে আবার ট্যাপ করলে নিজের রং বানাতে পারবেন।') },
    { pose: 'think', sel: '.dock .grip', text: t('এই হাতল ধরে টুলবারটা ওপরে, নিচে, বাঁয়ে, ডানে, যেখানে খুশি নিন। ট্যাপ করলে আরো অপশন।') },
    { pose: 'book', sel: '.rail', alt: '.eacts', text: t('Undo, রুলার, জুম বক্স আর ছবি বা টেক্সট যোগ করা এখানে।') },
    { pose: 'think', sel: '.sbar:not([hidden]) .sth', text: t('অনেক পেজ? ডান কিনারের এই দাগটা টেনে দ্রুত যেকোনো পেজে যান।') },
    { pose: 'hello', text: t('টিপস: পেজের খালি জায়গায় আঙুল একটু চেপে ধরলে রং-চাকা আসে। দুই আঙুলে ট্যাপ করলে Undo।') },
    { pose: 'yay', sel: '.eacts [data-a="more"]', text: t('আরো সব অপশন এখানে। শুভ লেখালেখি!') },
  ],
};

let running = null;
const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
function find(sel, root) {
  if (!sel) return null;
  for (const el of (root || document).querySelectorAll(sel)) if (visible(el)) return el;
  return null;
}

export function isRunning() { return !!running; }

// kind: 'lib' | 'ed'. root: where to look for the parts it points at.
export function run(kind, root, { force = false } = {}) {
  const S = settings();
  if (running || (!force && S.tourDone && S.tourDone[kind])) return;
  const steps = STEPS[kind]().filter((s) => !s.sel || find(s.sel, root) || (s.alt && find(s.alt, root)));
  if (!steps.length) return;
  const wrap = h(`<div class="tour" role="dialog" aria-live="polite"><div class="tspot"></div>
    <div class="tguide"><div class="tmw">${mascot('wave', 'tmas')}</div><div class="tbub"><p></p>
      <div class="tbr"><span class="tdots"></span><button class="lnk" data-t="skip">${t('বাদ দিন')}</button><button class="btn primary sm" data-t="next"></button></div></div></div></div>`);
  document.body.append(wrap);
  const spot = $('.tspot', wrap), guide = $('.tguide', wrap), img = $('.tmas', wrap), p = $('.tbub p', wrap), nx = $('[data-t="next"]', wrap), dots = $('.tdots', wrap);
  let i = -1;
  const finish = () => {
    S.tourDone = { ...(S.tourDone || {}), [kind]: true };
    saveSettings();
    wrap.classList.remove('on');
    setTimeout(() => wrap.remove(), 250);
    removeEventListener('resize', place);
    running = null;
  };
  function place() {
    const st = steps[i];
    const el = find(st.sel, root) || find(st.alt, root);
    const W = innerWidth, H = innerHeight, gw = Math.min(400, W - 20);
    guide.style.width = gw + 'px';
    const gh = guide.offsetHeight;
    let x, y;
    if (el) {
      const r = el.getBoundingClientRect(), pad = 6;
      Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px', borderRadius: '16px' });
      spot.classList.add('ring');
      x = r.left + r.width / 2 - gw / 2;
      if (r.bottom + 14 + gh < H - 8) y = r.bottom + 14;
      else if (r.top - 14 - gh > 8) y = r.top - 14 - gh;
      else { y = (H - gh) / 2; x = r.left > W / 2 ? r.left - gw - 14 : r.right + 14; }
    } else {
      Object.assign(spot.style, { left: W / 2 + 'px', top: H / 2 + 'px', width: '0px', height: '0px', borderRadius: '50%' });
      spot.classList.remove('ring');
      x = (W - gw) / 2; y = (H - gh) / 2;
    }
    guide.style.left = Math.max(10, Math.min(W - gw - 10, x)) + 'px';
    guide.style.top = Math.max(10, Math.min(H - gh - 10, y)) + 'px';
  }
  function go(n) {
    i = n;
    if (i >= steps.length) { finish(); return; }
    const st = steps[i];
    p.textContent = st.text;
    nx.textContent = i === steps.length - 1 ? t('শুরু করি!') : t('পরের');
    dots.innerHTML = steps.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('');
    img.classList.remove('mjump'); void img.offsetWidth;
    img.src = `mascot/${st.pose}.webp`;
    img.classList.add('mjump');
    place();
  }
  running = { finish };
  addEventListener('resize', place);
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    if (b.dataset.t === 'skip') finish(); else go(i + 1);
  });
  requestAnimationFrame(() => { wrap.classList.add('on'); go(0); });
}

export function reset() { const S = settings(); S.tourDone = {}; saveSettings(); }

// a friendly little card used for announcements
export function annCard(a) {
  const L = settings().lang === 'en';
  const title = (L && a.title_en) || a.title || '', text = (L && a.text_en) || a.text || '';
  const link = /^https:\/\//.test(a.link || '') ? a.link : '';
  return `<div class="ann">${mascot(a.pose || 'yay', 'annm')}<div class="annb"><b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}${a.update ? `<button class="btn primary sm annup" data-a="update">${icon('refresh')}<span>${t('এখনই আপডেট করুন')}</span></button>` : ''}${link ? `<a class="btn primary sm" href="${esc(link)}" target="_blank" rel="noopener">${esc((L && a.button_en) || a.button || t('দেখুন'))}</a>` : ''}</div>
    <button class="ib sm" data-a="annclose" aria-label="${t('বন্ধ')}"><svg class="ic" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
}
