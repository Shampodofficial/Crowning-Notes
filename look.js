// How the app looks: Light / Dark / Auto, Eye Comfort (warm colours), accent colour, button size.
import { $, $$, h, esc, t, bn, lang, icon, custom, settings, saveSettings } from './ui.js';

const ACCENTS = [['', 'নিজস্ব'], ['#2453c7', 'নীল'], ['#0f766e', 'টিল'], ['#7c3aed', 'বেগুনি'], ['#be123c', 'গোলাপি'], ['#c2410c', 'কমলা'], ['#15803d', 'সবুজ'], ['#334155', 'স্লেট']];

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const toHex = (a) => '#' + a.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, f) => { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v * (1 - f) + y[i] * f)); };
const lum = (c) => { const [r, g, b] = hex(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

export function isDark() { const th = document.documentElement.dataset.theme; return th === 'dark' || th === 'darkcomfort'; }
export function comfortNow(S = settings()) { const hr = new Date().getHours(); return !!(S.comfort || (S.comfortNight && (hr >= 19 || hr < 7))); }

export function applyTheme() {
  const S = settings();
  const de = document.documentElement;
  const dark = S.mode === 'dark' || (S.mode !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  const c = comfortNow(S);
  de.dataset.theme = dark ? (c ? 'darkcomfort' : 'dark') : (c ? 'comfort' : 'light');
  de.dataset.btn = ['s', 'm', 'l'].includes(S.btn) ? S.btn : 'm';
  de.style.setProperty('--w', String(Math.max(0, Math.min(100, S.warm ?? 50)) / 100));
  for (const k of ['--acc', '--acc2', '--on-acc']) de.style.removeProperty(k);
  if (/^#[0-9a-f]{6}$/i.test(S.accent || '')) {
    const panel = getComputedStyle(de).getPropertyValue('--panel').trim() || (dark ? '#16181c' : '#ffffff');
    const acc = dark ? mix(S.accent, '#ffffff', 0.32) : S.accent;
    de.style.setProperty('--acc', acc);
    de.style.setProperty('--acc2', mix(acc, panel, dark ? 0.78 : 0.88));
    de.style.setProperty('--on-acc', lum(acc) > 0.45 ? '#111318' : '#ffffff');
  }
  const m = $('meta[name="theme-color"]');
  if (m) m.content = getComputedStyle(de).getPropertyValue('--panel').trim() || '#ffffff';
}

let started = false;
export function startTheme() {
  applyTheme();
  if (started) return;
  started = true;
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const f = () => applyTheme();
  if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f);
  setInterval(() => { if (settings().comfortNight) applyTheme(); }, 60000); // night comfort turns on at 7 pm by itself
  document.addEventListener('visibilitychange', () => { if (!document.hidden) applyTheme(); });
}

// The "Look & toolbar" settings
export function lookDialog({ onChange, onTools } = {}) {
  const S = settings();
  const seg = (name, opts, cur) => `<div class="seg" data-g="${name}">${opts.map(([v, l, ic]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${ic ? icon(ic) : ''}<span>${esc(l)}</span></button>`).join('')}</div>`;
  const box = h(`<div class="help lookdlg"><h3>${t('চেহারা ও টুলবার')}</h3>
    <div class="lsec"><div class="lh">${t('দেখার ধরন')}</div>
      ${seg('mode', [['light', t('লাইট'), 'sun'], ['dark', t('ডার্ক'), 'moon'], ['auto', t('অটো'), 'auto']], S.mode || 'auto')}
      <p class="muted sm">${t('অটো: ফোন বা আইপ্যাড ডার্ক মোডে থাকলে অ্যাপও ডার্ক হবে।')}</p></div>
    <div class="lsec"><label class="swrow"><span>${icon('eye')}<span><b>${t('আই কমফোর্ট')}</b><small>${t('নীল আলো কমিয়ে হালকা উষ্ণ রং, চোখে আরাম। লাইট ও ডার্ক দুটোতেই চলে।')}</small></span></span><input type="checkbox" class="tgl" data-k="comfort" ${S.comfort ? 'checked' : ''}></label>
      <label class="rowl">${t('উষ্ণতা')} <output>${bn(S.warm ?? 50)}%</output></label>
      <input type="range" min="0" max="100" step="5" value="${S.warm ?? 50}" data-r="warm">
      <label class="chk"><input type="checkbox" data-k="comfortNight" ${S.comfortNight ? 'checked' : ''}><span>${t('রাতে নিজে থেকে চালু')}<small>${t('সন্ধ্যা ৭টা থেকে সকাল ৭টা পর্যন্ত')}</small></span></label></div>
    <div class="lsec"><div class="lh">${t('মূল রং')}</div>
      <div class="accs">${ACCENTS.map(([c, l]) => `<button class="acc ${(S.accent || '') === c ? 'on' : ''}" data-acc="${c}" title="${esc(t(l))}" style="--c:${c || 'var(--acc0)'}">${c ? '' : 'A'}</button>`).join('')}
        <label class="acc addc" title="${t('নিজের রং')}">${icon('plus')}<input type="color" value="${/^#[0-9a-f]{6}$/i.test(S.accent || '') ? S.accent : '#2453c7'}"></label></div></div>
    <div class="lsec"><div class="lh">${t('বোতামের মাপ')}</div>
      ${seg('btn', lang() === 'en' ? [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']] : [['s', 'ছোট'], ['m', 'মাঝারি'], ['l', 'বড়']], S.btn || 'm')}</div>
    <div class="lsec"><div class="lh">${t('টুলবার')}</div>
      <label class="chk"><input type="checkbox" data-k="fade" ${S.fade !== false ? 'checked' : ''}><span>${t('লেখার সময় টুলবার হালকা হয়ে যাবে')}<small>${t('পেন তুললেই আবার ফিরে আসে')}</small></span></label>
      <label class="chk"><input type="checkbox" data-k="wheel" ${S.wheel !== false ? 'checked' : ''}><span>${t('আঙুল চেপে ধরলে দ্রুত রং-চাকা')}<small>${t('পেজের খালি জায়গায় আঙুল একটু চেপে রাখুন, রং আর কলম বদলানোর চাকা আসবে')}</small></span></label>
      ${onTools ? `<button class="btn ghost wide" data-x="tools">${icon('sliders')}<span>${t('টুল সাজান (কোনটা থাকবে, কোন ক্রমে)')}</span></button>` : ''}</div>
    <div class="mrow"><button class="btn primary" data-x="done">${t('শেষ')}</button></div></div>`);
  const close = custom(box);
  const changed = () => { saveSettings(); applyTheme(); onChange && onChange(); };
  const syncAcc = () => $$('.acc[data-acc]', box).forEach((x) => x.classList.toggle('on', x.dataset.acc === (S.accent || '')));
  box.addEventListener('click', (e) => {
    const sb = e.target.closest('.seg [data-v]');
    if (sb) {
      const g = sb.closest('.seg').dataset.g;
      S[g] = sb.dataset.v;
      $$('button', sb.parentElement).forEach((x) => x.classList.toggle('on', x === sb));
      changed(); return;
    }
    const a = e.target.closest('[data-acc]');
    if (a) { S.accent = a.dataset.acc; syncAcc(); changed(); return; }
    const x = e.target.closest('[data-x]');
    if (x && x.dataset.x === 'tools') { close(); onTools && onTools(); }
    else if (x) close();
  });
  box.addEventListener('change', (e) => {
    const k = e.target.dataset.k;
    if (k) { S[k] = e.target.checked; changed(); }
    if (e.target.type === 'color') { S.accent = e.target.value; syncAcc(); changed(); }
  });
  box.addEventListener('input', (e) => {
    if (e.target.dataset.r === 'warm') {
      S.warm = +e.target.value; $('output', box).textContent = bn(S.warm) + '%';
      if (!comfortNow(S)) { S.comfort = true; $('[data-k="comfort"]', box).checked = true; }
      changed();
    }
  });
}
