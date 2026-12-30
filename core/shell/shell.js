/* The part that makes a page behave like an app on an iPhone. No look of its own.

   import { createShell } from './core/shell/shell.js';
   const shell = createShell({ worker: './sw.js' });

   shell.session.begin()            call when a workout starts or is resumed: screen stays on, updates wait
   shell.session.end()              call when it is finished or thrown away
   shell.session.unfinished         {at, version} if the phone closed the app mid-session last time, else null.
                                    Updates wait until you call begin() to carry on or end() to drop it.
                                    Another open window can finish it first: look again on 'change'.
   await shell.session.moved()      true if that session began on a different version of the app. The old
                                    version is normally kept for it, so this is rare, but the phone can clear
                                    files or a day can pass. So save what is needed to resume (the steps
                                    themselves, by name), never just a position in the plan.
   shell.wake.notice(el)            el is shown, with words in it, only when the screen may go dark
   shell.updates.apply()            answers 'reloading', 'busy', 'none', or 'blocked' (another page of the app
                                    is open and not answering: close it). While state.update is 'reloading'
                                    (a blink) switch the start button off.
   shell.install.help()             {needed, can, steps, warn} for the Add to Home Screen helper
   shell.storage.status()           {works, kept, usedBytes, roomBytes}
   shell.fonts(['900 40px Archivo'])  waits for type to be ready, at most 2 seconds
   shell.audit()                    for whoever publishes: what was changed or left off the list
   shell.on('change', s => ...)     fires with the whole state whenever any of it changes
   shell.on('away' | 'back', ...)   the app was covered, or came back after {ms}

   In the page's head:
     <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
     <link rel="manifest" href="./manifest.webmanifest">
     <link rel="apple-touch-icon" href="./core/shell/icons/icon-180.png">
   and keep controls inside env(safe-area-inset-top), -right, -bottom and -left.               */

const HOUR = 36e5;

/* ---------- what are we running on ---------- */
export function readDevice(nav = navigator, win = window) {
  const ua = nav.userAgent || '';
  const iPhone = /iPhone|iPod/.test(ua);
  const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  const ios = iPhone || iPad;
  // Since iOS 26 the "iPhone OS" number is frozen at 18. "Version" carries the real one, but only in
  // Safari: from the icon and in Chrome it is missing, so look for something that arrived in 26.
  const pick = re => { const m = re.exec(ua); return m ? +m[1] + (+m[2] || 0) / 100 : 0; };
  let version = ios ? pick(/Version\/(\d+)\.(\d+)/) : 0, versionExact = version > 0;
  if (ios && !versionExact) {
    version = pick(/OS (\d+)_(\d+)/);
    versionExact = version > 0;
    if ((!version || Math.floor(version) === 18) && win.CSS?.supports?.('animation-timeline: scroll()')) { version = 26; versionExact = false; }
  }
  const onHome = nav.standalone === true || ['standalone', 'fullscreen'].some(m => win.matchMedia?.(`(display-mode: ${m})`).matches);
  let browser = 'other';
  if (onHome) browser = 'none';
  else if (ios) {
    if (/CriOS/.test(ua)) browser = 'chrome';
    else if (/FxiOS/.test(ua)) browser = 'firefox';
    else if (/EdgiOS/.test(ua)) browser = 'edge';
    else if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|GSA\/|LinkedInApp|Snapchat|TikTok|musical_ly/.test(ua) || !/Safari\//.test(ua)) browser = 'inside-another-app';
    else browser = 'safari';
  }
  return { ios, iPhone, iPad, version, versionExact, onHome, browser };   // not exact: 26 means 26 or later, 0 means not told
}

/* ---------- Add to Home Screen ---------- */
export function installSteps(d) {
  if (d.onHome) return [];
  if (!d.ios) return ['Open this page on your iPhone, in Safari.'];
  if (d.browser === 'inside-another-app') return ['This page is open inside another app. Open it in Safari first, then come back to this.'];
  const menu = d.browser === 'safari'
    ? (d.version >= 26 ? 'Tap the page menu button by the address, then tap Share. If you can already see the Share button, a square with an arrow, tap that.'
                       : 'Tap the Share button, a square with an arrow.')
    : 'Tap the Share button, a square with an arrow.';
  const steps = [menu, 'Scroll down the list and tap Add to Home Screen.'];
  if (d.version >= 26) steps.push('Leave Open as Web App switched on.');
  steps.push('Tap Add.', 'Open it from the new icon from now on.');
  return steps;
}

export function createShell(options = {}) {
  const { worker = './sw.js', autoApply = true, checkEvery = HOUR / 2, longestAwake = 3 * HOUR } = options;
  const workerUrl = new URL(worker, document.baseURI).href;
  const folder = new URL('./', workerUrl).pathname;
  const KEY = options.key || 'shell:' + folder;
  const device = readDevice();
  const bus = new EventTarget();
  const state = {
    device,
    offline: 'starting',        // starting | ready | failed (it keeps trying) | unsupported | off
    fonts: 'none',              // none (no fontCss) | saved | missing (it keeps trying)
    version: null,
    update: 'none',             // none | ready | held (ready, but a session is on) | reloading
    screen: 'off',              // off | asking | on | paused (app covered) | may-sleep
    busy: false,
    online: navigator.onLine
  };
  const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
  const set = patch => {
    let changed = false;
    for (const k in patch) if (state[k] !== patch[k]) { state[k] = patch[k]; changed = true; }
    if (changed) emit('change', { ...state });
  };
  const on = (name, fn) => { const h = e => fn(e.detail); bus.addEventListener(name, h); return () => bus.removeEventListener(name, h); };
  const read = (k, or = null) => { try { return JSON.parse(localStorage.getItem(KEY + k)) ?? or; } catch { return or; } };
  const write = (k, v) => { try { v === null ? localStorage.removeItem(KEY + k) : localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch { return false; } };

  /* ---------- keeping the screen on ---------- */
  const wake = (() => {
    let wanted = false, lock = null, asking = false, turn = 0, tries = 0, timer = 0, cap = 0;
    const notices = new Set();
    const words = 'Your screen may go dark. Tap it now and then, or set a longer Auto-Lock in Settings, Display & Brightness.';
    // Before iOS 18.4 a Home Screen app is told yes and the screen sleeps anyway.
    const honest = !(device.ios && device.onHome && device.version && device.version < 18.04);
    const paint = () => notices.forEach(({ el, text }) => {
      const show = state.screen === 'may-sleep';
      if (show && el.textContent !== text) el.textContent = text;
      el.hidden = !show;
    });
    const say = screen => { set({ screen }); paint(); };
    const live = () => lock && !lock.released;

    async function ask() {
      clearTimeout(timer);
      if (!wanted || asking || live()) return;
      if (document.hidden) return say('paused');
      if (!navigator.wakeLock || !honest) return say('may-sleep');
      asking = true;
      const mine = ++turn;
      if (state.screen !== 'may-sleep') say('asking');
      // No answer at all counts as a no, until one turns up.
      const slow = setTimeout(() => { if (turn === mine) { asking = false; if (wanted) document.hidden ? say('paused') : again(); } }, 4000);
      try {
        const got = await navigator.wakeLock.request('screen');
        clearTimeout(slow);
        if (turn === mine) asking = false;
        if (!wanted || live()) { got.release().catch(() => {}); return; }
        clearTimeout(timer);
        lock = got; tries = 0;
        got.addEventListener('release', () => {
          if (lock !== got) return;
          lock = null;
          if (!wanted) return;
          if (document.hidden) say('paused'); else again();
        });
        if (got.released) { lock = null; again(); } else say('on');
      } catch {
        clearTimeout(slow);
        if (turn !== mine) return;
        asking = false;
        if (wanted) document.hidden ? say('paused') : again();
      }
    }
    // Lost while the app is in front: say so at once, and keep asking, more slowly each time.
    function again() {
      say('may-sleep');
      clearTimeout(timer);
      timer = setTimeout(ask, Math.min(30000, 500 * 2 ** tries++));
    }
    // Coming back, or a touch, is the best moment to ask again.
    const nudge = () => { if (wanted && !live()) { tries = 0; arm(); ask(); } };
    const drop = () => { const l = lock; lock = null; l?.release?.().catch(() => {}); };
    // A forgotten session must not flatten the phone: after hours with no touch, let go, say so, and
    // take it back at the next touch.
    const arm = () => { clearTimeout(cap); cap = setTimeout(() => { clearTimeout(timer); drop(); say(document.hidden ? 'paused' : 'may-sleep'); }, longestAwake); };
    document.addEventListener('visibilitychange', () => { if (wanted && document.hidden && !live()) say('paused'); else nudge(); });
    window.addEventListener('pageshow', nudge);
    window.addEventListener('focus', nudge);
    document.addEventListener('pointerdown', () => { if (wanted && live()) arm(); else nudge(); }, { passive: true });

    return {
      on() {
        wanted = true; tries = 0;
        arm();
        return ask();
      },
      off() {
        wanted = false; clearTimeout(timer); clearTimeout(cap);
        drop();
        say('off');
      },
      notice(el, text = words) {
        el.setAttribute('role', 'status');
        const n = { el, text }; notices.add(n); paint();
        return () => notices.delete(n);
      }
    };
  })();

  /* ---------- a session in progress ---------- */
  const old = read(':session');
  let mine = null;                     // the session running in this window
  const heldToReady = () => ({ update: state.update === 'held' ? 'ready' : state.update });
  const mark = () => { write(':session', mine); updates.hold(); };
  const session = {
    unfinished: old && Date.now() - old.at < 12 * HOUR ? old : null,
    begin() {
      const from = session.unfinished || mine;
      mine = { at: from?.at || Date.now(), id: from?.id || Date.now().toString(36) + Math.random().toString(36).slice(2), version: state.version };
      session.unfinished = null;
      set({ busy: true, update: state.update === 'ready' ? 'held' : state.update });
      mark();
      return wake.on();
    },
    end() {
      if (mine || session.unfinished) write(':session', null);
      mine = session.unfinished = null;
      wake.off();
      set({ busy: false, ...heldToReady() });
      updates.unhold();
    },
    async moved() {
      const u = session.unfinished;
      await updates.known;
      return !!(u?.version && state.version && u.version !== state.version);
    }
  };
  if (old && !session.unfinished) write(':session', null);
  const busy = () => state.busy || !!session.unfinished;
  // Another window finished or dropped the session both of them know about.
  addEventListener('storage', e => {
    if (e.key !== KEY + ':session' && e.key !== null) return;
    const now = read(':session');
    if (mine) { if (!now) mark(); return; }              // still running here: put the note back
    if (!session.unfinished || now?.id === session.unfinished.id) return;
    session.unfinished = null;
    updates.unhold();
    Object.assign(state, heldToReady());
    emit('change', { ...state });
  });

  /* ---------- offline, and updates that wait their turn ---------- */
  const updates = (() => {
    let reg = null, hadWorker = false, swapped = false, touched = false, checked = 0;
    let info = null, behind = false;             // the saved set this page came from; a newer one is in charge
    let joining = null, retry = 0, tries = 0, know;
    const known = new Promise(r => { know = r; });
    const sw = navigator.serviceWorker;
    const HOLD = 'shell:' + folder + ':hold';    // the same name sw.js uses

    /* The note that keeps this session on the files it began with, even if the phone closes the app and
       the browser brings the new worker in. One step at a time, so a quick begin and end stay in order. */
    let line = known;
    const next = job => { line = line.then(job).catch(() => {}); return line; };
    const hold = () => next(async () => {
      if (!info || swapped || !busy()) return;
      if (mine && !mine.version) { mine.version = info.version; write(':session', mine); }
      const { name, version, start, count } = info;
      await (await caches.open(HOLD)).put(new URL('./', workerUrl).href, new Response(JSON.stringify({ name, version, start, count, at: Date.now() })));
    });
    // While behind, the note stays until apply(): dropping it would mix old files with new ones.
    const unhold = () => next(async () => { if (!behind && !busy()) await caches.delete(HOLD); });

    const ask = (to, msg, wait = 4000) => new Promise(done => {
      const ch = new MessageChannel();
      const t = setTimeout(() => done(null), wait);
      ch.port1.onmessage = m => { clearTimeout(t); done(m.data); };
      to.postMessage(msg, [ch.port2]);
    });
    const ready = () => set({ update: busy() ? 'held' : 'ready' });
    const about = async () => {
      const a = reg?.active && await ask(reg.active, { shell: 'about' });
      if (!a) return null;
      if (a.off) { set({ offline: 'off', fonts: 'none' }); return a; }
      if (!swapped) {                            // once swapped, the worker speaks for files this page is not using
        info = a; behind = a.behind;
        set({ version: a.version });
        if (behind && state.update === 'none') ready();
        if (busy()) hold();
      }
      set({ offline: a.whole ? 'ready' : 'failed', fonts: a.fonts });
      return a;
    };
    // Missing files or fonts: have them fetched again, unless a new set is about to replace them anyway.
    async function mend() {
      const a = await about();
      if (!a || a.off || busy() || reg.waiting || reg.installing || (a.fonts !== 'missing' && (a.whole || a.behind))) return;
      await ask(reg.active, { shell: 'mend' }, 60000);
      await about();
    }
    /* Get a worker in place, now or later. The first save fails if one file drops, and the browser then
       forgets the worker altogether, so ask afresh. */
    const alive = () => !!(reg && (reg.active || reg.waiting || reg.installing));
    function failed() {
      set({ offline: sw.controller ? 'ready' : 'failed' });
      clearTimeout(retry);
      know();
      retry = setTimeout(join, Math.min(HOUR / 6, 15000 * 2 ** tries++));
    }
    const heard = new WeakSet();
    function join() {
      if (alive()) return Promise.resolve(true);
      return joining = joining || (async () => {
        clearTimeout(retry);
        try { reg = await sw.register(workerUrl, { updateViaCache: 'none' }); }
        catch { reg = await sw.getRegistration?.(workerUrl).catch(() => null) || null; }
        if (!alive()) { failed(); return false; }
        if (!heard.has(reg)) { heard.add(reg); const r = reg; r.addEventListener('updatefound', () => watch(r.installing)); }
        // A page loaded without its worker (a hard reload) still has one to be swapped.
        if (reg.active?.state === 'activated') hadWorker = true;
        watch(reg.installing);
        return true;
      })().finally(() => { joining = null; });
    }
    function reload() {
      if (busy()) return ready();
      // Never go round in circles, whatever the worker does.
      let last = 0; try { last = +sessionStorage.getItem(KEY + ':reload') || 0; sessionStorage.setItem(KEY + ':reload', Date.now()); } catch {}
      if (Date.now() - last < 10000) return ready();
      set({ update: 'reloading' });
      location.reload();
    }
    async function apply() {
      if (busy()) return 'busy';
      if (swapped) { reload(); return 'reloading'; }
      const waiting = reg?.waiting;
      if (!waiting && !behind) return 'none';
      set({ update: 'reloading' });
      const a = await ask(waiting || reg.active, { shell: waiting ? 'apply' : 'release' });
      if (!a?.applied) { ready(); return a ? a.why : 'none'; }
      if (!waiting) { swapped = true; reload(); }
      else setTimeout(() => {                    // normally the change of worker below has reloaded by now
        if (swapped || state.update !== 'reloading') return;
        if (reg.waiting) return ready();
        swapped = true; reload();
      }, 5000);
      return 'reloading';
    }
    async function check(force) {
      if (!sw || !window.isSecureContext || !navigator.onLine) return;
      const broken = state.offline === 'failed' || state.fonts === 'missing';
      if (!alive()) { await join(); return; }    // a first save interrupts nobody, so a session does not stop it
      if (busy() || state.offline === 'off' || (!force && !broken && Date.now() - checked < checkEvery)) return;
      checked = Date.now();
      try { await reg.update(); } catch { /* no signal: try again another time */ }
      await mend();
    }
    function watch(w) {
      if (!w) return;
      const look = () => {
        if (w.state === 'installed' && reg.active) ready();
        if (w.state === 'activated') { tries = 0; about().then(know); }
        if (w.state === 'redundant' && !alive()) failed();
      };
      w.addEventListener('statechange', look); look();
    }
    async function start() {
      if (!sw || !window.isSecureContext) { set({ offline: 'unsupported' }); return know(); }
      sw.addEventListener('message', e => {
        if (e.data?.shell === 'busy?') e.ports[0]?.postMessage(busy());
        if (e.data?.shell === 'moved' && !swapped) { swapped = true; reload(); }
      });
      hadWorker = !!sw.controller;
      sw.addEventListener('controllerchange', () => {
        if (!hadWorker) { hadWorker = true; about(); return; }   // very first visit: nothing to swap
        swapped = true;
        reload();
      });
      sw.startMessages?.();
      for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { touched = true; }, { once: true, capture: true });
      if (!await join()) return know();
      checked = Date.now();
      if (reg.active) { await about(); know(); }
      if (reg.active && (reg.waiting || behind)) {
        ready();
        // Just opened, nothing touched yet, no session to come back to: swap now, unseen.
        if (autoApply && !touched && !busy()) apply();
      } else if (state.offline === 'failed' || state.fonts === 'missing') check(true);
    }
    return { start, apply, about, hold, unhold, known, check: () => check(true), signal: () => check(),
      back(ms) { if (autoApply && ms > HOUR / 2 && !busy() && (swapped || behind || reg?.waiting)) apply(); else check(); } };
  })();

  /* ---------- away and back ---------- */
  let left = document.hidden ? Date.now() : 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { left = Date.now(); emit('away', {}); }
    else { const ms = left ? Date.now() - left : 0; left = 0; emit('back', { ms }); updates.back(ms); }
  });
  for (const t of ['online', 'offline']) addEventListener(t, () => { set({ online: navigator.onLine }); if (t === 'online') updates.signal(); });

  /* ---------- keeping his record safe ---------- */
  const storage = {
    async protect() { try { return !!(await navigator.storage?.persist?.()); } catch { return false; } },
    async status() {
      const works = write(':test', 1) && read(':test') === 1; write(':test', null);
      let kept = null, usedBytes = null, roomBytes = null;
      try { kept = await navigator.storage.persisted(); } catch {}
      try { const e = await navigator.storage.estimate(); usedBytes = e.usage; roomBytes = e.quota - e.usage; } catch {}
      return { works, kept, usedBytes, roomBytes };
    }
  };

  /* ---------- the Add to Home Screen helper ---------- */
  let offer = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; emit('change', { ...state }); });
  const install = {
    help() {
      return {
        needed: !device.onHome,
        can: !!offer,                        // never on iPhone: only he can add it
        snoozed: Date.now() < read(':later', 0),
        steps: installSteps(device),
        warn: device.ios && !device.onHome
          ? 'Do this before you log anything. The icon keeps its own record, separate from this browser.' : ''
      };
    },
    later(days = 7) { write(':later', Date.now() + days * 24 * HOUR); },
    async prompt() { if (!offer) return 'unavailable'; const o = offer; offer = null; o.prompt(); return (await o.userChoice).outcome; }
  };

  const fonts = (list, ms = 2000) => Promise.race([
    Promise.all(list.map(f => document.fonts.load(f).then(got => got.length > 0, () => false))),
    new Promise(r => setTimeout(() => r(list.map(() => false)), ms))
  ]);

  async function audit() {
    const a = await updates.about();
    if (!a || a.off) return null;
    const cache = await caches.open(a.name), changed = [], missing = [];
    const sum = async r => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()))).join();
    for (const u of a.files) {
      const saved = await cache.match(u, { ignoreVary: true });
      const real = await fetch(u, { cache: 'no-store' }).catch(() => null);
      if (!saved || !real?.ok) missing.push(u);
      else if (await sum(saved) !== await sum(real)) changed.push(u);
    }
    const strip = u => u.split(/[?#]/)[0];
    const ours = new Set([...a.files, ...a.fontFiles, workerUrl].map(strip));
    const used = performance.getEntriesByType('resource').map(e => strip(e.name));
    const notListed = [...new Set(used)].filter(u => !ours.has(u));
    return { version: a.version, behind: a.behind, changed, missing, notListed };
  }

  updates.start();
  storage.protect();
  const { apply, check, about } = updates;
  return { state, on, session, wake, updates: { apply, check, about }, storage, install, fonts, audit };
}
