// Offline support: keeps every app file on the device so it works without internet.
// Updates download only the files that changed (each file has its own fingerprint).
const VERSION = '324266d5f7';
const CACHE = 'crowning-notes-' + VERSION;
const BUILT = '2026-12-01 14:22'; // when this version was made (Dhaka time), shown in the app's menu
const FILES = {
"./account.js": "e54fe0449418",
"./app.js": "760a455f717b",
"./config.js": "bee9a01b1a52",
"./docxconv.js": "7c8034fed85e",
"./editor.js": "f23856ee658d",
"./help.js": "ed6def1d7a8a",
"./i18n.js": "d1c7e87ac056",
"./index.html": "7ddbcfa44051",
"./ink.js": "48a8d97faef5",
"./io.js": "a57a7853aabe",
"./look.js": "1e3ef5bcf31e",
"./manifest.webmanifest": "1d131e8cf8a5",
"./objs.js": "fb4cff59975c",
"./paper.js": "4882ad113af9",
"./pdfdoc.js": "c3d7c3ac9751",
"./privacy.html": "0605d4c0b063",
"./store.js": "5f4fab27c673",
"./study.js": "e429323ba5c2",
"./sync.js": "0471c7e4397e",
"./tour.js": "5e3718f0b20d",
"./ui.js": "69b38663484e",
"./icons/icon-180.png": "3ee5d4100792",
"./icons/icon-192.png": "4a4f228cb8e7",
"./icons/icon-512.png": "3fdb3cd0d763",
"./mascot/book.webp": "f58e1709bb49",
"./mascot/hello.webp": "b9463c46c6d3",
"./mascot/oops.webp": "61c7651b88b9",
"./mascot/think.webp": "15ecbc8ecbd5",
"./mascot/thumbs.webp": "b06d70bd00f8",
"./mascot/wave.webp": "c60764ce9e78",
"./mascot/yay.webp": "49a402c15e80",
"./vendor/LICENSE-pdfjs.txt": "598f87f072f6",
"./vendor/LICENSES.txt": "c539e9654417",
"./vendor/docx-preview.min.js": "00ace6181f28",
"./vendor/fflate.mjs": "a3a0a0275d18",
"./vendor/html2canvas.min.js": "b987dc0cc6cf",
"./vendor/jszip.min.js": "c96375d50e72",
"./vendor/pdf-lib.mjs": "cc150930780d",
"./vendor/pdf.min.mjs": "d37c1dfec267",
"./vendor/pdf.worker.min.mjs": "d09daaeb5115",
"./vendor/perfect-freehand.mjs": "1ad64c922f8d",
"./vendor/cmaps/78-EUC-H.bcmap": "c84a5fe05bb2",
"./vendor/cmaps/78-EUC-V.bcmap": "678dcba87202",
"./vendor/cmaps/78-H.bcmap": "e77449427a5d",
"./vendor/cmaps/78-RKSJ-H.bcmap": "5f0f20293286",
"./vendor/cmaps/78-RKSJ-V.bcmap": "3fa6830e3e5c",
"./vendor/cmaps/78-V.bcmap": "c58a521bdfad",
"./vendor/cmaps/78ms-RKSJ-H.bcmap": "ef37df685e47",
"./vendor/cmaps/78ms-RKSJ-V.bcmap": "27d457084911",
"./vendor/cmaps/83pv-RKSJ-H.bcmap": "c4474f77d94b",
"./vendor/cmaps/90ms-RKSJ-H.bcmap": "994ca6d6232d",
"./vendor/cmaps/90ms-RKSJ-V.bcmap": "c4ed8e0b82fc",
"./vendor/cmaps/90msp-RKSJ-H.bcmap": "d3f02d6724d9",
"./vendor/cmaps/90msp-RKSJ-V.bcmap": "ddfc0fdb3431",
"./vendor/cmaps/90pv-RKSJ-H.bcmap": "76218acded94",
"./vendor/cmaps/90pv-RKSJ-V.bcmap": "7296d339f5c1",
"./vendor/cmaps/Add-H.bcmap": "cd55ec3d5627",
"./vendor/cmaps/Add-RKSJ-H.bcmap": "9a17c268decf",
"./vendor/cmaps/Add-RKSJ-V.bcmap": "0e4ef11ed7f4",
"./vendor/cmaps/Add-V.bcmap": "02ca7b80b507",
"./vendor/cmaps/Adobe-CNS1-0.bcmap": "241cccfc85b5",
"./vendor/cmaps/Adobe-CNS1-1.bcmap": "f37b5b681986",
"./vendor/cmaps/Adobe-CNS1-2.bcmap": "a568bee71b12",
"./vendor/cmaps/Adobe-CNS1-3.bcmap": "ef567b58254e",
"./vendor/cmaps/Adobe-CNS1-4.bcmap": "5f81f4782a5f",
"./vendor/cmaps/Adobe-CNS1-5.bcmap": "b7de7cea4157",
"./vendor/cmaps/Adobe-CNS1-6.bcmap": "4eaa2ec548df",
"./vendor/cmaps/Adobe-CNS1-UCS2.bcmap": "bee971d04cae",
"./vendor/cmaps/Adobe-GB1-0.bcmap": "86edf145080d",
"./vendor/cmaps/Adobe-GB1-1.bcmap": "83cc28efd5e7",
"./vendor/cmaps/Adobe-GB1-2.bcmap": "a3ce0132af54",
"./vendor/cmaps/Adobe-GB1-3.bcmap": "c7b6cfbeac68",
"./vendor/cmaps/Adobe-GB1-4.bcmap": "cee3007bb41e",
"./vendor/cmaps/Adobe-GB1-5.bcmap": "a7d9440784d7",
"./vendor/cmaps/Adobe-GB1-UCS2.bcmap": "23366624efa6",
"./vendor/cmaps/Adobe-Japan1-0.bcmap": "ce5b494e809c",
"./vendor/cmaps/Adobe-Japan1-1.bcmap": "a766b29745a3",
"./vendor/cmaps/Adobe-Japan1-2.bcmap": "78c4e86cff8a",
"./vendor/cmaps/Adobe-Japan1-3.bcmap": "5b520d2cf37e",
"./vendor/cmaps/Adobe-Japan1-4.bcmap": "4136c902f471",
"./vendor/cmaps/Adobe-Japan1-5.bcmap": "38970fd416a1",
"./vendor/cmaps/Adobe-Japan1-6.bcmap": "dfba7ab251b5",
"./vendor/cmaps/Adobe-Japan1-UCS2.bcmap": "d99c0d908b80",
"./vendor/cmaps/Adobe-Korea1-0.bcmap": "ca8e1774cdd2",
"./vendor/cmaps/Adobe-Korea1-1.bcmap": "e9b783963160",
"./vendor/cmaps/Adobe-Korea1-2.bcmap": "0b8d7fd848de",
"./vendor/cmaps/Adobe-Korea1-UCS2.bcmap": "15e4e07c9689",
"./vendor/cmaps/B5-H.bcmap": "771d71153bf6",
"./vendor/cmaps/B5-V.bcmap": "dfc7362c157c",
"./vendor/cmaps/B5pc-H.bcmap": "29d5fd41dc8f",
"./vendor/cmaps/B5pc-V.bcmap": "f12ae6ed2320",
"./vendor/cmaps/CNS-EUC-H.bcmap": "1da78eb52781",
"./vendor/cmaps/CNS-EUC-V.bcmap": "895fe039258d",
"./vendor/cmaps/CNS1-H.bcmap": "07f422b28ca4",
"./vendor/cmaps/CNS1-V.bcmap": "7455bd92e1a1",
"./vendor/cmaps/CNS2-H.bcmap": "0570a8186311",
"./vendor/cmaps/CNS2-V.bcmap": "c0870c3fad83",
"./vendor/cmaps/ETHK-B5-H.bcmap": "225205ad3aad",
"./vendor/cmaps/ETHK-B5-V.bcmap": "03e35e7fc1b7",
"./vendor/cmaps/ETen-B5-H.bcmap": "9c3b70700d7a",
"./vendor/cmaps/ETen-B5-V.bcmap": "5b637fa1b203",
"./vendor/cmaps/ETenms-B5-H.bcmap": "1207c931295a",
"./vendor/cmaps/ETenms-B5-V.bcmap": "631c58a7f7a8",
"./vendor/cmaps/EUC-H.bcmap": "f88729b6a413",
"./vendor/cmaps/EUC-V.bcmap": "c47c42d9099c",
"./vendor/cmaps/Ext-H.bcmap": "4b6a27e1125b",
"./vendor/cmaps/Ext-RKSJ-H.bcmap": "e1c2563a6d78",
"./vendor/cmaps/Ext-RKSJ-V.bcmap": "544359182373",
"./vendor/cmaps/Ext-V.bcmap": "0d88a7517783",
"./vendor/cmaps/GB-EUC-H.bcmap": "4231eab22968",
"./vendor/cmaps/GB-EUC-V.bcmap": "7d268732b300",
"./vendor/cmaps/GB-H.bcmap": "3f1c2a68bdd1",
"./vendor/cmaps/GB-V.bcmap": "b70477a97387",
"./vendor/cmaps/GBK-EUC-H.bcmap": "08986b370ac2",
"./vendor/cmaps/GBK-EUC-V.bcmap": "4f0e0cfffafa",
"./vendor/cmaps/GBK2K-H.bcmap": "a36052b8b5d7",
"./vendor/cmaps/GBK2K-V.bcmap": "d27b6916b7de",
"./vendor/cmaps/GBKp-EUC-H.bcmap": "a8785a44403f",
"./vendor/cmaps/GBKp-EUC-V.bcmap": "717f6d658518",
"./vendor/cmaps/GBT-EUC-H.bcmap": "e2dda44896a4",
"./vendor/cmaps/GBT-EUC-V.bcmap": "9d6ef5fa295e",
"./vendor/cmaps/GBT-H.bcmap": "62508bbc22bc",
"./vendor/cmaps/GBT-V.bcmap": "2f0936e0bd43",
"./vendor/cmaps/GBTpc-EUC-H.bcmap": "388eb76b53b0",
"./vendor/cmaps/GBTpc-EUC-V.bcmap": "ce125f52097c",
"./vendor/cmaps/GBpc-EUC-H.bcmap": "5c34efa7cca4",
"./vendor/cmaps/GBpc-EUC-V.bcmap": "36004a6bedae",
"./vendor/cmaps/H.bcmap": "149c08c0eadc",
"./vendor/cmaps/HKdla-B5-H.bcmap": "57ba02cf438e",
"./vendor/cmaps/HKdla-B5-V.bcmap": "035e4064559d",
"./vendor/cmaps/HKdlb-B5-H.bcmap": "2be77ea4f4cd",
"./vendor/cmaps/HKdlb-B5-V.bcmap": "3dc79100304f",
"./vendor/cmaps/HKgccs-B5-H.bcmap": "dbaa10262223",
"./vendor/cmaps/HKgccs-B5-V.bcmap": "6f22784990eb",
"./vendor/cmaps/HKm314-B5-H.bcmap": "cbfb65ab0cae",
"./vendor/cmaps/HKm314-B5-V.bcmap": "3ef5f7e35ebf",
"./vendor/cmaps/HKm471-B5-H.bcmap": "a75f2e32e549",
"./vendor/cmaps/HKm471-B5-V.bcmap": "2a6f2cc4d105",
"./vendor/cmaps/HKscs-B5-H.bcmap": "45f1793e771d",
"./vendor/cmaps/HKscs-B5-V.bcmap": "fa5b3a1f0b3a",
"./vendor/cmaps/Hankaku.bcmap": "dfc2f635dd66",
"./vendor/cmaps/Hiragana.bcmap": "10e7a0f20cde",
"./vendor/cmaps/KSC-EUC-H.bcmap": "bc349367bb60",
"./vendor/cmaps/KSC-EUC-V.bcmap": "4529ddac78c9",
"./vendor/cmaps/KSC-H.bcmap": "42e15fbce70b",
"./vendor/cmaps/KSC-Johab-H.bcmap": "3585accc6e69",
"./vendor/cmaps/KSC-Johab-V.bcmap": "e68b770b37b5",
"./vendor/cmaps/KSC-V.bcmap": "22b097fd376c",
"./vendor/cmaps/KSCms-UHC-H.bcmap": "4e0ed017a2a4",
"./vendor/cmaps/KSCms-UHC-HW-H.bcmap": "d410341b19a6",
"./vendor/cmaps/KSCms-UHC-HW-V.bcmap": "6cfeb36f4927",
"./vendor/cmaps/KSCms-UHC-V.bcmap": "3de7c5c70cf1",
"./vendor/cmaps/KSCpc-EUC-H.bcmap": "3705fd362111",
"./vendor/cmaps/KSCpc-EUC-V.bcmap": "1d3a11932c44",
"./vendor/cmaps/Katakana.bcmap": "da100ad00f2a",
"./vendor/cmaps/LICENSE": "1afb5991fce0",
"./vendor/cmaps/NWP-H.bcmap": "7d0f51c52d7a",
"./vendor/cmaps/NWP-V.bcmap": "891a866c52b4",
"./vendor/cmaps/RKSJ-H.bcmap": "a4f7d5cdd13d",
"./vendor/cmaps/RKSJ-V.bcmap": "16ae42a46e7e",
"./vendor/cmaps/Roman.bcmap": "5755781c7e9c",
"./vendor/cmaps/UniCNS-UCS2-H.bcmap": "7f289b94c643",
"./vendor/cmaps/UniCNS-UCS2-V.bcmap": "6b19ece5c921",
"./vendor/cmaps/UniCNS-UTF16-H.bcmap": "d73d55388c76",
"./vendor/cmaps/UniCNS-UTF16-V.bcmap": "0f7152f2845c",
"./vendor/cmaps/UniCNS-UTF32-H.bcmap": "a5872864e2b1",
"./vendor/cmaps/UniCNS-UTF32-V.bcmap": "debaa98acaf1",
"./vendor/cmaps/UniCNS-UTF8-H.bcmap": "734ad1a00033",
"./vendor/cmaps/UniCNS-UTF8-V.bcmap": "019bd0716b2a",
"./vendor/cmaps/UniGB-UCS2-H.bcmap": "868238e34cb9",
"./vendor/cmaps/UniGB-UCS2-V.bcmap": "f5853ca83c25",
"./vendor/cmaps/UniGB-UTF16-H.bcmap": "28963866dfb5",
"./vendor/cmaps/UniGB-UTF16-V.bcmap": "1771376eef97",
"./vendor/cmaps/UniGB-UTF32-H.bcmap": "b9ea278eb4c3",
"./vendor/cmaps/UniGB-UTF32-V.bcmap": "8167ba503aa8",
"./vendor/cmaps/UniGB-UTF8-H.bcmap": "09cc7750f69d",
"./vendor/cmaps/UniGB-UTF8-V.bcmap": "e23616fa1213",
"./vendor/cmaps/UniJIS-UCS2-H.bcmap": "caf525125e29",
"./vendor/cmaps/UniJIS-UCS2-HW-H.bcmap": "97cbb8599cf6",
"./vendor/cmaps/UniJIS-UCS2-HW-V.bcmap": "f36bad9c680f",
"./vendor/cmaps/UniJIS-UCS2-V.bcmap": "45396576a6bd",
"./vendor/cmaps/UniJIS-UTF16-H.bcmap": "16499e93f0a4",
"./vendor/cmaps/UniJIS-UTF16-V.bcmap": "44402b8f73e0",
"./vendor/cmaps/UniJIS-UTF32-H.bcmap": "bc482114d214",
"./vendor/cmaps/UniJIS-UTF32-V.bcmap": "2f5ec2584fd7",
"./vendor/cmaps/UniJIS-UTF8-H.bcmap": "f47956c1c7b2",
"./vendor/cmaps/UniJIS-UTF8-V.bcmap": "b3ea8d2172a2",
"./vendor/cmaps/UniJIS2004-UTF16-H.bcmap": "b8b0cc6779d3",
"./vendor/cmaps/UniJIS2004-UTF16-V.bcmap": "2872cb273dab",
"./vendor/cmaps/UniJIS2004-UTF32-H.bcmap": "f48723212d1a",
"./vendor/cmaps/UniJIS2004-UTF32-V.bcmap": "ef16ccb3102f",
"./vendor/cmaps/UniJIS2004-UTF8-H.bcmap": "385ab762d034",
"./vendor/cmaps/UniJIS2004-UTF8-V.bcmap": "565560a59d51",
"./vendor/cmaps/UniJISPro-UCS2-HW-V.bcmap": "3f0a36424671",
"./vendor/cmaps/UniJISPro-UCS2-V.bcmap": "b1a47305fa79",
"./vendor/cmaps/UniJISPro-UTF8-V.bcmap": "ed6b571aeed3",
"./vendor/cmaps/UniJISX0213-UTF32-H.bcmap": "15c953c36436",
"./vendor/cmaps/UniJISX0213-UTF32-V.bcmap": "dfbe3e295505",
"./vendor/cmaps/UniJISX02132004-UTF32-H.bcmap": "c41dd50df01e",
"./vendor/cmaps/UniJISX02132004-UTF32-V.bcmap": "9c48a0c654ac",
"./vendor/cmaps/UniKS-UCS2-H.bcmap": "50fcce1b2e32",
"./vendor/cmaps/UniKS-UCS2-V.bcmap": "6743b3e07370",
"./vendor/cmaps/UniKS-UTF16-H.bcmap": "4f4603408966",
"./vendor/cmaps/UniKS-UTF16-V.bcmap": "cfdbfbf0b0e8",
"./vendor/cmaps/UniKS-UTF32-H.bcmap": "6b0e98e16418",
"./vendor/cmaps/UniKS-UTF32-V.bcmap": "73bd343b188a",
"./vendor/cmaps/UniKS-UTF8-H.bcmap": "8117d31e498a",
"./vendor/cmaps/UniKS-UTF8-V.bcmap": "586c64948a67",
"./vendor/cmaps/V.bcmap": "99790f12ca21",
"./vendor/cmaps/WP-Symbol.bcmap": "3a6417abad46",
"./vendor/standard_fonts/FoxitDingbats.pfb": "b287e74c6f65",
"./vendor/standard_fonts/FoxitFixed.pfb": "4243340cbc64",
"./vendor/standard_fonts/FoxitFixedBold.pfb": "15c97093fbb7",
"./vendor/standard_fonts/FoxitFixedBoldItalic.pfb": "bed3edc39289",
"./vendor/standard_fonts/FoxitFixedItalic.pfb": "b90b3fb18da4",
"./vendor/standard_fonts/FoxitSerif.pfb": "be4ddd22a9ef",
"./vendor/standard_fonts/FoxitSerifBold.pfb": "025fee3fb98e",
"./vendor/standard_fonts/FoxitSerifBoldItalic.pfb": "b402fc7a75ec",
"./vendor/standard_fonts/FoxitSerifItalic.pfb": "707bea637bde",
"./vendor/standard_fonts/FoxitSymbol.pfb": "8dc16c6d3995",
"./vendor/standard_fonts/LICENSE_FOXIT": "689c532308da",
"./vendor/standard_fonts/LICENSE_LIBERATION": "0898cb73de92",
"./vendor/standard_fonts/LiberationSans-Bold.ttf": "39a96b7556af",
"./vendor/standard_fonts/LiberationSans-BoldItalic.ttf": "47bc338b0f43",
"./vendor/standard_fonts/LiberationSans-Italic.ttf": "b48affb96d48",
"./vendor/standard_fonts/LiberationSans-Regular.ttf": "e8b7fa66057a",
"./": "7ddbcfa44051"
};
const MAN = './__manifest__';

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // what the last version already has on this device
    let old = null, oldMan = {};
    for (const k of await caches.keys()) {
      if (!k.startsWith('crowning-notes-') || k === CACHE) continue;
      const oc = await caches.open(k);
      const m = await oc.match(MAN);
      if (!m) continue;
      try { oldMan = await m.json(); old = oc; } catch (err) {}
    }
    // a few files at a time, each tried up to 4 times, so a weak mobile connection does not stop the update
    const get = async (u) => {
      for (let k = 0; ; k++) {
        try {
          const r = await fetch(new Request(u, { cache: 'reload' })); // skip the browser's HTTP cache
          if (r.ok) return r;
          if (k >= 3) throw new Error('download failed: ' + u + ' ' + r.status);
        } catch (err) { if (k >= 3) throw err; }
        await new Promise((res) => setTimeout(res, 800 * (k + 1)));
      }
    };
    const list = Object.entries(FILES);
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const [u, hash] = list[next++];
        if (old && oldMan[u] === hash) {
          const r = await old.match(u);
          if (r) { await c.put(u, r); continue; }
        }
        await c.put(u, await get(u));
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    await c.put(MAN, new Response(JSON.stringify(FILES), { headers: { 'content-type': 'application/json' } }));
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('crowning-notes-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
    // An iPad freezes apps in the background, so a page there can miss its own reload and keep running
    // old code. Reload such hidden windows now; open ones reload themselves (they saved first).
    try {
      for (const c of await self.clients.matchAll({ type: 'window' })) {
        if (c.visibilityState === 'hidden' && c.navigate) c.navigate(c.url).catch(() => {});
      }
    } catch (err) {}
  })());
});
self.addEventListener('message', (e) => {
  if (e.data === 'skip') self.skipWaiting();
  else if (e.data === 'version' && e.ports && e.ports[0]) e.ports[0].postMessage({ v: VERSION, built: BUILT });
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const u = new URL(req.url);
  // Android "Share" -> Crowning Notes: keep the files, then open the app to import them
  if (req.method === 'POST' && u.origin === location.origin && u.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      try {
        const fd = await req.formData();
        const c = await caches.open('cn-shared');
        let i = 0;
        for (const f of fd.getAll('file')) {
          if (!f || typeof f === 'string') continue;
          await c.put('./shared/' + Date.now() + '-' + (i++), new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'file') } }));
        }
      } catch (err) {}
      return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
    })());
    return;
  }
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  // the server and the admin panel always go to the network
  const rel = u.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (/^(api|admin)(\/|$)/.test(rel)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') { const idx = await c.match('./index.html'); if (idx) return idx; }
    try { return await fetch(req); } catch (err) { return new Response('অফলাইন', { status: 503 }); }
  })());
});

// ---------- notifications from the team ----------
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (er) { d = { title: 'Crowning Notes', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Crowning Notes', {
    body: d.body || '', icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: d.tag || 'cn', data: { url: d.url || './?open=messages' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './?open=messages';
  e.waitUntil((async () => {
    if (/^https:\/\//.test(url) && !url.startsWith(self.registration.scope)) return self.clients.openWindow(url);
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = all.find((c) => c.url.startsWith(self.registration.scope));
    if (app) { await app.focus(); app.postMessage({ type: 'open', url }); return; }
    return self.clients.openWindow(new URL(url.replace(/^\//, './'), self.registration.scope).href);
  })());
});
