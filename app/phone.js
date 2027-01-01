/* Mat ready inside its own iPhone app (../iphone). The app opens these same pages and lends them what a web page cannot have: the Fitbit's live
   heart rate, a screen that stays on, and a copy of the record in a file of its own after every save. On the web there is no one to talk to, so
   none of this is loaded. */
import { createStore } from '../core/engine.js';
import { createPulse } from './pulse.js';

export const host = (win = window) => win.webkit?.messageHandlers?.matready ?? null;

export async function openPhone({ win = window, storage, now = () => Date.now() } = {}) {
  const box = host(win), ask = async (what, more = {}) => { try { return await box.postMessage({ what, ...more }); } catch (e) { console.warn('The iPhone app did not answer', what, e); return null; } };
  const pulse = createPulse({ now, tell: ask }), watch = new Set(); let copies = { folder: '', at: null, failed: false };
  /* The iPhone app speaks through this one door */
  win.matPhone = x => { if (x?.readings) pulse.add(x.readings); if (x?.heart) pulse.hear(x.heart); if (x?.copies) { copies = { ...x.copies, stuck: copies.stuck }; for (const f of watch) f(); } return true; };

  /* The phone can clear what a page has saved. Anything in the app's own file that is not here is put back before the app opens. Each entry
     keeps the newer of the two, and one he deleted stays deleted. */
  const hello = await ask('hello') || {}; win.matPhone(hello);
  let back = null; if (hello.record) { const store = createStore({ storage, now }); back = store.importText(hello.record); }

  const state = { update: 'none', busy: false, offline: 'ready', version: hello.version || '', device: { ios: true }, screen: 'off', app: true }, awake = on => { state.busy = on; ask('awake', { on }); };
  const shell = { state, on: () => () => {}, session: { unfinished: null, begin() { awake(true); }, end() { awake(false); } }, wake: { notice(e) { e.hidden = true; } }, updates: { apply() {}, check() {} }, install: { help: () => ({ needed: false, steps: [] }), later() {}, prompt() {} } };

  let sent = null, later = 0, retry = 0;
  const small = store => { const { exportedAt, ...x } = JSON.parse(store.exportText()); return JSON.stringify(x); };
  const keep = store => { clearTimeout(later); clearTimeout(retry); later = 0; const text = small(store); if (text === sent) return; sent = text; ask('keep', { text }).then(ok => { if (!ok) { sent = null; clearTimeout(retry); retry = setTimeout(() => keep(store), 10000); } if (!ok !== !!copies.stuck) { copies = { ...copies, stuck: !ok }; for (const f of watch) f(); } }); };      // a phone with no room left: tried again, and he is told
  return {
    shell, pulse, ask, back,
    share: async store => await ask('share', { name: store.exportName(), text: store.exportText() }) || 'cancelled',
    nav: { share: async ({ text }) => { if (await ask('share', { text }) !== 'shared') throw Object.assign(new Error('Closed'), { name: 'AbortError' }); } },
    copies: { get is() { return copies; }, pick: () => ask('folder'), on(f) { watch.add(f); return () => watch.delete(f); } },
    /** Keeps the app's file the same as the record, from now on */
    follow(store) { store.onStatus(() => { later ||= setTimeout(() => keep(store), 300); }); win.document.addEventListener('visibilitychange', () => keep(store)); keep(store); },
  };
}
