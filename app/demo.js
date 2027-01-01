/* The app on a made-up record, held in memory and gone when the page closes. Nothing here can reach the real one: the store is given its own
   pretend storage and its own name. Every screen carries a 'Demo data' label.

     ?demo=1  &day=w3d1  &screen=home|checkin|session|ready|live|rest|circuit|paused|cut|finish|saved|bells|week|settings|tell  &speed=20  &mute=1  &still=1
     &less=1  as if the phone asked for less movement        &mark=1  (with bells) opens the newest mark
     &who=mack|vega|martillo|kev|nan|burpee  who shows the moves. Left out, whoever fits the day
     &from=2026-12-30  the day he began. Left out, it is the Monday the plan was written for

   still=1 stops the clock. window.__app.step(ms) then moves it, and draws, by hand: the only way to see movement while the page is hidden. */
import { startApp, loadFiles, makeSounds } from './app.js';
import { createStore, addDays } from '../core/engine.js';
import { joinFrom } from './begin.js';
import { demoEntries, demoFile, pretendStorage } from './demo-data.js';

export const pretendShell = () => { const s = { update: 'none', busy: false, offline: 'off', version: '', device: { ios: false }, screen: 'off' }; return { state: s, on: () => () => {}, session: { unfinished: null, begin() { s.busy = true; }, end() { s.busy = false; } }, wake: { notice(e) { e.hidden = true; } }, updates: { apply() {}, check() {} }, install: { help: () => ({ needed: false, steps: [] }), later() {}, prompt() {} } }; };

export async function startDemo(root, q) {
  const files = await loadFiles(), { plan } = files, day = /^w([1-9]|1[0-2])d[1-7]$/.test(q.get('day')) ? q.get('day') : 'w3d1', [, w, d] = day.match(/w(\d+)d(\d)/).map(Number);
  const first = /^\d{4}-\d\d-\d\d$/.test(q.get('from')) ? q.get('from') : plan.start, date = addDays(first, (w - 1) * 7 + d - 1), still = q.get('still') === '1', speed = Math.min(200, Math.max(.1, +q.get('speed') || 1)), want = q.get('screen') || 'home';
  let T = new Date(date + 'T17:30:00').getTime(), F = 1000, n = 0; const now = () => T, storage = pretendStorage(), timers = new Map();
  { const store = createStore({ storage, now, key: 'matready-demo' }), join = joinFrom({ files, store, now, began: first }); if (date > first) store.importText(demoFile(demoEntries(join.plan, join, addDays(date, -1)))); if (want !== 'checkin') join.saveCheckin(date, { sleep: 3, soreness: 2, energy: 3, flag: 'none' }); if (q.get('who')) store.set('who', q.get('who')); }
  const win = {
    document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }, addEventListener: (k, f) => { if (k === 'resize') window.addEventListener(k, f); }, removeEventListener: (k, f) => window.removeEventListener(k, f), scrollTo() {},
    setInterval: (fn, every) => { timers.set(++n, { fn, every, at: T + every }); return n; }, clearInterval: i => { timers.delete(i); }, requestAnimationFrame: f => window.requestAnimationFrame(f), cancelAnimationFrame: i => window.cancelAnimationFrame(i),
    get innerWidth() { return window.innerWidth; }, get innerHeight() { return window.innerHeight; } };
  const voice = await makeSounds({ storage: null, key: 'matready-demo.voice', level: q.get('mute') === '1' || speed > 1 ? 'silent' : 'sounds' });
  const pass = ms => { for (let left = ms; left > 0; left -= 50) { T += Math.min(50, left); for (const x of [...timers.values()]) if (T >= x.at) { x.at = T + x.every; x.fn(); } } };
  const app = await startApp({ root, files, shell: pretendShell(), now, storage, win, voice, demo: true, still, began: first, ...(q.get('less') === '1' ? { reduced: true } : {}) }), e = app.engine;
  if (still || want !== 'home') await app.getFigure()?.then(f => f?.ready).catch(() => null);
  const step = (ms = 34) => { for (let left = ms; left > 0; left -= 34) { const k = Math.min(34, left); F += k; pass(k); app.draw(F); } return app.screen(); };
  /** Runs the engine on with nothing drawn, doing the moves of a circuit every 25 seconds, until it is told to stop */
  const run = until => { let tap = T; while (e.state().status === 'running' && !until(e.state())) { T += 500; e.tick(); if (e.state().circuit && T - tap > 25000) { tap = T; e.next(); } else if (!e.state().circuit) tap = T; } app.frame(); };
  const click = words => [...root.querySelectorAll('button')].find(b => !b.hidden && b.textContent.trim() === words)?.click();
  const press = name => { app.start(app.day()); step(3000); if (name === 'ready') return; while (app.screen() !== 'live') step(500); const c = s => !!s.circuit;
    if (name === 'live' || name === 'paused') run(s => s.segment.kind === 'work' && !s.circuit && s.index > 2 && s.segment.reps); else if (name === 'rest') run(s => s.segment.kind === 'rest'); else if (name === 'circuit') { run(c); let i = 4; while (i-- && e.state().circuit) { run(((t0) => () => T - t0 > 21000)(T)); e.next(); T += 400; } }
    else { run(() => false); if (name !== 'cut') { step(200); app.settle(); } if (name === 'saved') { const s = root.querySelector('input[name=effort]'); s.value = 7; s.dispatchEvent(new Event('input', { bubbles: true })); click('Save'); } return; }
    if (name === 'paused') e.pause(); app.frame(); step(1500); };
  if (app.day().segments && ['ready', 'live', 'rest', 'circuit', 'paused', 'cut', 'finish', 'saved'].includes(want)) press(want); else if (['session', 'week', 'bells', 'settings', 'tell'].includes(want)) app.go(want);
  if (want === 'bells' && q.get('mark') === '1') app.pick(app.store.sessions({ done: true }).pop()?.id);
  if (still && want !== 'cut') step(1400);
  if (still) window.addEventListener('resize', () => step(34));
  if (!still) { let was = performance.now(); setInterval(() => { const t = performance.now(), d = Math.min(1000, t - was) * speed; was = t; pass(d); }, 50); }
  return { ...app, step, run, press: click, now };
}
