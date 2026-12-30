/* Offline worker. Knows nothing about the look.

   A worker only controls pages in its own folder and below, so the finished app keeps a
   small sw.js of its own next to its index.html:

     self.SHELL = {
       version: '2027-01-04.1',                // change this every time any file changes
       start: './index.html',                  // the page to open when offline
       files: ['./index.html', './app.js', './core/shell/shell.js', './fonts/x.woff2'],
       fontCss: [],                            // optional Google Fonts stylesheet addresses
       seals: {'./app.js': 'sha-256 in hex'}   // optional: a file that does not match is refused
     };
     importScripts('./core/shell/sw.js');

   Files are saved as one complete set or not at all. A new set waits until shell.js says
   nobody is mid-session. The browser itself brings in a waiting worker when the last window
   closes, even if the phone closed it mid-session, so shell.js leaves a note (the "hold") of
   the set the session began on, and a newer worker keeps handing out that set until the
   session is over, or for a day at most.

   Set `off: true` to remove the worker and its files for good. It waits for a session too.

   Every page in this folder should load shell.js. One that does not cannot say it is idle, so
   an update waits until that page is closed.                                               */

const conf = Object.assign({
  version: 'demo-1',
  start: './demo.html',
  files: ['./demo.html', './shell.js', './manifest.webmanifest', './icons/icon.svg',
    './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'],
  fontCss: [],
  seals: {},
  off: false
}, self.SHELL);

const SCOPE = self.registration.scope;
// Several apps can share one address, so every saved name carries this app's own folder.
const MINE = 'shell:' + new URL(SCOPE).pathname + ':';
const FONTS = MINE + 'fonts';
const HOLD = MINE + 'hold';
const HOLD_FOR = 24 * 36e5;
const abs = u => { const x = new URL(u, SCOPE); x.hash = ''; return x.href; };
const START = abs(conf.start);
const LIST = [...new Set([START, ...conf.files.map(abs)])];
// The name covers the list too, so the set in use is never rewritten underneath a session.
const CACHE = MINE + conf.version + ':' + LIST.join('|').split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
const bare = u => { const x = new URL(u); x.hash = ''; x.search = ''; return x.href; };

/* The older set a session is still using, or null. */
async function held() {
  try {
    if (!await caches.has(HOLD)) return null;
    const h = await (await (await caches.open(HOLD)).match(SCOPE)).json();
    const good = h.name !== CACHE && h.name.startsWith(MINE) && Date.now() - h.at < HOLD_FOR;
    return good && await caches.has(h.name) ? h : null;
  } catch { return null; }
}
const mySets = async () => (await caches.keys()).filter(k => k.startsWith(MINE));

async function clearOld() {
  const h = await held();
  await Promise.all((await mySets()).filter(k => ![CACHE, FONTS, HOLD, h && h.name].includes(k)).map(k => caches.delete(k)));
}

let retired = false;
async function retire() {
  retired = true;
  await Promise.all((await mySets()).map(k => caches.delete(k)));
  await self.registration.unregister();
}

/* Just after a publish the web host can still hand out an old file beside the new list. Saving that mix would last until the next
   version, so each file is checked against its seal. One that does not match fails the whole set, the old set stays, and a later check
   tries again. */
const SEALS = new Map(Object.entries(conf.seals).map(([u, s]) => [abs(u), s]));
async function checkSeal(url, res) {
  if (!SEALS.has(url)) return;
  const sum = await crypto.subtle.digest('SHA-256', await res.arrayBuffer());
  if ([...new Uint8Array(sum)].map(b => b.toString(16).padStart(2, '0')).join('') !== SEALS.get(url)) throw new Error('not this version: ' + url);
}

async function fetchWhole(url) {
  const res = await fetch(url, { cache: 'reload', credentials: 'same-origin' });
  if (!res.ok) throw new Error(res.status + ' ' + url);
  await checkSeal(url, res.clone());
  // Safari refuses a page that arrives through a saved redirect, so keep a clean copy.
  return res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res;
}

let saving = null;
const saveAll = () => saving = saving || saveSet().finally(() => { saving = null; });
async function saveSet() {
  // Same version and same list: already saved, and possibly in use. Leave it alone.
  if (await caches.has(CACHE) && (await (await caches.open(CACHE)).keys()).length >= LIST.length) return;
  // Fetch everything first, write second: one failure leaves nothing behind.
  const got = await Promise.all(LIST.map(async u => [u, await fetchWhole(u)]));
  await caches.delete(CACHE);
  const cache = await caches.open(CACHE);
  try {
    for (const [u, r] of got) await cache.put(u, r);
  } catch (e) {
    await caches.delete(CACHE);           // usually: no room left
    throw e;
  }
}

/* Google Fonts: keep the stylesheet and the font files for plain Latin text. Files kept in the
   app's own `files` list are better: nothing is asked of Google and nothing can go missing. */
async function saveFonts() {
  if (!conf.fontCss.length) return;
  const cache = await caches.open(FONTS);
  for (const css of conf.fontCss) {
    try {
      if (await cache.match(css)) continue;
      const res = await fetch(css, { mode: 'cors', credentials: 'omit' });
      if (!res.ok) continue;
      const text = await res.clone().text();
      const faces = text.match(/@font-face\s*{[^}]*}/g) || [];
      const urls = faces
        .filter(f => !/unicode-range/.test(f) || /unicode-range:\s*U\+0000-00FF/i.test(f))
        .map(f => (f.match(/url\(["']?(https:[^"')]+)/) || [])[1]).filter(Boolean);
      const files = await Promise.all([...new Set(urls)].map(async u => {
        const r = await fetch(u, { mode: 'cors', credentials: 'omit' });
        if (!r.ok) throw new Error('font ' + r.status);
        return [u, r];
      }));
      for (const [u, r] of files) await cache.put(u, r);
      await cache.put(css, res);          // last, so its presence means the set is complete
    } catch { /* the app still works in the phone's own typeface */ }
  }
}

self.addEventListener('install', e => {
  if (conf.off) { e.waitUntil(whyWait().then(why => { if (!why) self.skipWaiting(); })); return; }
  e.waitUntil(saveAll().then(saveFonts));
});

self.addEventListener('activate', e => e.waitUntil((async () => {
  if (conf.off && !await held()) return retire();
  // A newer set may already be on its way in: leave the clearing up to that one.
  if (!self.registration.installing && !self.registration.waiting) await clearOld();
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (retired || req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) {
    if (conf.fontCss.length && /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname))
      e.respondWith(caches.open(FONTS).then(c => c.match(req.url)).then(hit => hit || fetch(req)));
    return;
  }
  // The page asks for the real file on purpose when it checks for a missed version change.
  if (req.cache === 'no-store') return;

  e.respondWith((async () => {
    const h = await held();
    if (conf.off && !h) {                   // switched off, and the session it waited for is over
      if (req.mode === 'navigate') e.waitUntil(retire());
      return fetch(req);
    }
    const cache = await caches.open(h ? h.name : CACHE), start = h ? h.start : START;
    const here = bare(req.url), look = u => cache.match(u, { ignoreVary: true });
    // The exact address first, so './app.js?v=3' in the list is found; then without its query.
    const hit = here === bare(SCOPE) ? await look(start) : await look(abs(req.url)) || await look(here);
    if (hit) return req.headers.has('range') ? piece(hit, req.headers.get('range')) : hit;
    if (req.mode !== 'navigate') return fetch(req);
    try { return await fetch(req); }
    catch (err) { return (await look(start)) || Promise.reject(err); }
  })());
});

/* Safari asks for sound and video in pieces and will not play a whole-file answer. */
async function piece(hit, range) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range || '');
  if (!m || (!m[1] && !m[2])) return hit;
  const all = await hit.blob(), size = all.size;
  const from = m[1] ? +m[1] : Math.max(0, size - +m[2]);
  const to = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (from >= size || from > to) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  const type = hit.headers.get('Content-Type') || '';
  return new Response(all.slice(from, to + 1, type), { status: 206, headers: {
    'Content-Type': type, 'Content-Length': String(to - from + 1),
    'Content-Range': `bytes ${from}-${to}/${size}`, 'Accept-Ranges': 'bytes' } });
}

/* One window in the middle of a session is enough to hold the update back for all of them.
   Answers 'busy' (a session is on), 'blocked' (a window did not answer) or ''. */
async function whyWait() {
  // A waiting worker controls nobody yet, so ask for every window and keep the ones in this folder.
  const pages = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
    .filter(page => page.url.startsWith(SCOPE));
  const answers = await Promise.all(pages.map(page => new Promise(done => {
    const ch = new MessageChannel();
    const t = setTimeout(() => done('blocked'), 1500);
    ch.port1.onmessage = m => { clearTimeout(t); done(m.data === false ? '' : 'busy'); };
    page.postMessage({ shell: 'busy?' }, [ch.port2]);
  })));
  return answers.includes('busy') ? 'busy' : answers.includes('blocked') ? 'blocked' : '';
}

async function about() {
  const h = await held();
  if (conf.off && !h) return { off: true, version: conf.version };
  const name = h ? h.name : CACHE, count = h ? h.count : LIST.length;
  const list = async n => await caches.has(n) ? (await (await caches.open(n)).keys()).map(r => r.url) : [];
  const files = await list(name), fontFiles = await list(FONTS);
  return {
    version: h ? h.version : conf.version, behind: !!h, name, count, start: h ? h.start : START,
    files: h ? files : LIST, whole: files.length >= count, fontFiles,
    fonts: !conf.fontCss.length ? 'none' : conf.fontCss.every(u => fontFiles.includes(abs(u))) ? 'saved' : 'missing'
  };
}

self.addEventListener('message', e => {
  const port = e.ports[0], say = m => port && port.postMessage(m);
  const kind = e.data && e.data.shell;
  if (kind === 'about') e.waitUntil(about().then(say));
  // Files or fonts have gone missing: fetch them again.
  if (kind === 'mend') e.waitUntil((async () => {
    try { if (!conf.off) { if (!await held()) await saveAll(); await saveFonts(); } } catch { /* another time */ }
    say({ done: true });
  })());
  // 'apply' is sent to a waiting worker, 'release' to a working one that is handing out an older set.
  if (kind === 'apply' || kind === 'release') e.waitUntil((async () => {
    const why = await whyWait();
    if (why) return say({ applied: false, why });
    await caches.delete(HOLD);
    if (kind === 'release') {
      if (conf.off) await retire(); else await clearOld();
      for (const page of await self.clients.matchAll({ type: 'window' })) if (!e.source || page.id !== e.source.id) page.postMessage({ shell: 'moved' });
    }
    say({ applied: true });
    if (kind === 'apply') await self.skipWaiting();
  })());
});
