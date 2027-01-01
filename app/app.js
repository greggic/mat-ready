/* The app: check-in, home, what is in it, the workout, the finish, saved, your bells, settings. It decides nothing about training: core/app-bare/join.js
   does the thinking, the engine keeps the clock and the record, and the bell and the figure do the drawing.

     startApp({ root, files, shell })                          the real thing
     now, storage, win, voice, look, still, reduced, demo      given by demo.js and test.html, so they can turn the clock themselves

   TWO THINGS TO KNOW BEFORE CHANGING IT
   1. A finished session goes into the record at once, marked open: true. Save writes the same entry again (same id, so it is replaced, never
      doubled) with the effort and corrections and without the mark. Until then the finished run is kept too, so a reload comes back to the finish.
   2. Only one thing draws at a time: the bell on the pale and dark screens, or the figure, in the workout and when he asks to see a move.
      draw() picks. Everything else is asleep.
   3. The app never talks. core/voice.js can, and is given nothing to talk with: only its bells, its count of three and its knocks are used. */

import { kitFor, focusFor } from './brief.js';
import { createEngine, createStore, attach, dayKey, addDays, daysBetween, shareExport, importFile, readOriginal } from '../core/engine.js';
import { createCoach, viewOf } from '../core/voice.js';
import { CHECKIN, FLAGS } from '../core/coach.js';
import { loadWords, loadOf, kgOf } from '../core/app-bare/join.js';
import { joinFrom } from './begin.js';
import { askAbout, tap, act, okay as feltOkay, inWords as feltWords } from './felt.js';
import { finishWith, reaches, onlyStretch, BLOCK as STRETCH } from './stretch.js';
import { createBell, effortColour } from './bell.js';
import { marksFor, markInWords, COLOUR_WORDS } from './marks.js';
import { createFollow } from './follow.js';
import { fuller, inWords as heartWords } from './pulse.js';
import { sceneFrom, readStep } from './scene.js';
import { createFigure } from './figure.js';
import { PEOPLE, whoFor, picture } from './people.js';
import { worked, inWords } from './muscles.js';
import { anatomy } from './anatomy.js';
import { turnable } from './turn.js';
import { createAway } from './away.js';
import { inChat } from './summary.js';
import { kept as notesKept, keep as keepNote, drop, send } from './tell.js';
import { heatColour, textOn, ROOMS } from './heat.js';
import { lead, lastLike, noteLaps, lapsToSave, timesOf, leastWorked, records, blockSoFar } from './facts.js';

/* ---------- words ---------- */
const clockText = s => s == null ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const at12 = d => new Date(d + 'T12:00:00');
const dateText = d => at12(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), shortDate = d => at12(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const longText = s => s >= 3600 ? hoursText(Math.round(s / 60)) : clockText(s);
const hoursText = m => m < 60 ? `${m} minutes` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
const awayText = s => s < 60 ? some(Math.round(s), 'second') : s < 3600 ? `${some(Math.floor(s / 60), 'minute')}${Math.round(s % 60) ? ` ${some(Math.round(s % 60), 'second')}` : ''}` : hoursText(Math.round(s / 60));
const some = (n, one, many = one + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const VERSION = { full: 'Full session', eased: 'Easier version', min: 'Ten minute version', rest: 'Rest' };
const HARD = ['', 'very easy', 'very easy', 'easy', 'easy enough', 'steady', 'working', 'hard', 'very hard', 'nearly everything', 'everything you had'];
const SOUND = { sounds: 'Sound on', silent: 'Sound off' };
const NOBODY = { ready: false, live: false, voices: [], rate: 1, volume: 0 };      // who does the talking
/** The sounds, and no speech: no voice, and no lines to say */
export const makeSounds = more => createCoach({ lines: {}, speaker: NOBODY, level: 'sounds', ...more });
const READY = 5000;                                             // milliseconds between Start and the first step: time to put the phone down
const POUR = .62, clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/* h('button', { onclick }, 'Words'): text always goes in as text, so nothing from an imported file can run */
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v != null && k.startsWith('aria-')) e.setAttribute(k, v); else if (v == null || v === false) continue; else if (k.startsWith('on')) e[k] = v; else if (k === 'value' || k === 'checked') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  e.append(...kids.flat(9).filter(x => x != null && x !== false).map(x => typeof x === 'object' ? x : String(x)));
  return e;
}
/* A session brought in from a file must have the shape the screens read, or one bad entry would stop Your bells opening. The store checks only the outline. */
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x), num = x => x == null || (typeof x === 'number' && Number.isFinite(x)), text = x => x == null || typeof x === 'string', all = (x, f) => x == null || (Array.isArray(x) && x.every(f)), load = x => x == null || (isObj(x) && num(x.kg) && num(x.kgB) && num(x.lb));
const lapItem = x => isObj(x) && load(x.load);
export function readable(e) {
  if (!isObj(e) || e.gone) return isObj(e);
  if (e.type === 'session' && !all(e.mine, m => isObj(m) && num(m.now) && num(m.plan) && text(m.move) && text(m.block))) return false;
  if (e.type === 'session') return text(e.name) && text(e.version) && num(e.effort) && feltOkay(e.felt) && (e.coach == null || isObj(e.coach)) && (e.planned == null || isObj(e.planned)) && all(e.sets, s => isObj(s) && typeof s.move === 'string' && num(s.did) && num(s.target) && text(s.side) && load(s.load))
    && all(e.circuits, c => isObj(c) && ['rounds', 'items', 'time', 'seconds', 'index', 'target'].every(k => num(c[k])) && text(c.block)) && all(e.laps, l => isObj(l) && Array.isArray(l.items) && l.items.every(lapItem) && Array.isArray(l.splits) && l.splits.every(num) && all(l.before, b => isObj(b) && Array.isArray(b.items) && b.items.every(lapItem)));
  if (e.type === 'setting' && /^checkin:/.test(e.name)) return e.value == null || isObj(e.value);
  return true;
}
const button = (words, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, words);
const put = (e, words) => { if (e.textContent !== words) e.textContent = words; };

export async function loadFiles(base = import.meta.url) {
  const get = async f => { const r = await fetch(new URL(f, base)); if (!r.ok) throw new Error(`${f} did not load (${r.status}).`); return r.json(); };
  const [plan, strength, engineMoves] = await Promise.all(['../plan/plan.json', '../core/moves-strength.json', '../core/moves-engine.json'].map(get));
  return { plan, strength, engineMoves };
}

const REAL = { bell: createBell, wall: createFollow, figure: createFigure };

export async function startApp({ root, files, shell, now = () => Date.now(), storage, win = window, voice: givenVoice, look = REAL, still = false, mute = false, demo = false, reduced, began, share = shareExport, pulse = null, copies = null, nav, away: givenAway } = {}) {
  const store = createStore({ storage, now, ...(demo ? { key: 'matready-demo' } : {}) }), engine = createEngine({ now }), join = joinFrom({ files, store, now, began }), plan = join.plan;
  /* When each move of a circuit was finished. Kept inside the session's own notes, so it is saved with the run and is still there after a reload.
     Asked for before attach(), or the copy kept on every change would be one move behind. */
  engine.on('change', () => { const s = engine.state(); if (s.circuit && (s.status === 'running' || s.status === 'paused')) s.meta.laps = noteLaps(s.meta.laps, s); });
  const voice = givenVoice || await makeSounds(mute ? { storage: null, level: 'silent' } : {}), session = attach(engine, store, { win });
  const page0 = win.document ?? document, away = () => page0.visibilityState === 'hidden';
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), less = () => reduced ?? calm.matches, today = () => dayKey(now());
  let screen = 'home', date = today(), atMost = 'full', skipped = null, begun = false, form = null, last = null, live = null, wall = null, after = [], ours = false;
  let expired = null, confirmId = null, message = '', rested = null, readyAt = 0, moment = null, over = null, figure = null, showing = null, picked = null, onBell = null, likeKey = null, like = null, stage = null;
  const sender = givenAway || (demo || win !== window ? null : createAway({ store, now })), send2 = () => { sender?.soon(); };      // never from the demo or the checks
  let extra = null, ending = null, tell = '', leaving = null, changedAt = 0, edit = null, fixOpen = false, deleted = [], stuck = false;

  /* ---------- the page, once ---------- */
  let canvas = h('canvas', { class: 'bell', role: 'img', 'aria-label': 'A kettlebell with a mark cut in it for every session you have done' });
  const dark = h('p', { hidden: true }), darkBox = h('div', { class: 'banner', hidden: true }, dark, button('OK', () => { darkBox.dataset.shut = '1'; darkBox.hidden = true; resized(); })), saving = h('p', { class: 'banner', role: 'status', hidden: true }), main = h('main', { tabindex: '-1' });
  root.replaceChildren(canvas, h('div', { class: 'app' }, darkBox, saving, main)); root.className = 'ready';
  shell.wake.notice(dark); const seeDark = new MutationObserver(() => { const hide = dark.hidden || !!darkBox.dataset.shut; if (darkBox.hidden !== hide) { darkBox.hidden = hide; resized(); } }); seeDark.observe(dark, { attributes: true });
  const warnSaving = () => {
    const s = store.status(), words = { full: 'The phone is out of room, so this is not saved yet. Send yourself a copy.', 'no-storage': 'This browser will not save anything. Private browsing does that.', newer: 'Your record is from a newer version of the app, so nothing you do in this one can be saved. Close the app and open it again before you start.', corrupt: 'The saved record was damaged and could not be read.', damaged: 'Part of the saved record was damaged. The rest is here.', recovered: 'The saved record was damaged, so this is the copy before it.' };
    const hide = !s.problem && s.saved; saving.textContent = words[s.problem] || (s.saved ? '' : 'Not saved yet.'); if (saving.hidden !== hide) { saving.hidden = hide; resized(); }
  };
  let cached = null; store.onStatus(() => { cached = null; warnSaving(); });
  if (voice.level !== 'silent') voice.setLevel('sounds');      // a phone that still has the talking voice saved
  const themeTag = document.querySelector('meta[name=theme-color]'), theme = c => { if (themeTag && themeTag.content !== c) themeTag.content = c; };
  const tag = () => demo && h('span', { class: 'demo' }, 'Demo data');

  /* ---------- sound: what kind it is, and getting it back after a call ---------- */
  function soundKind() { try { if (navigator.audioSession) navigator.audioSession.type = store.get('soundKind', 'over') === 'silent' ? 'playback' : 'ambient'; } catch { /* only some phones offer it */ } }
  const wakeSound = () => { if (begun && voice.sounds?.c && voice.sounds.c.state !== 'running' && voice.level !== 'silent') { soundKind(); voice.unlock(); } };
  for (const k of ['pointerdown', 'click']) document.addEventListener(k, wakeSound, { passive: true }); soundKind();
  const openSound = () => { soundKind(); voice.unlock(); };          // always inside a tap, or an iPhone stays silent

  /* ---------- the bell ---------- */
  const names = plan.blocks.map(b => b.name), blockOf = d => { const w = join.day(d).pos.week + 1; return Math.max(0, plan.blocks.findIndex(b => b.weeks.includes(w))); };
  const marks = () => cached ||= marksFor(store.entries(), plan, join), markFor = id => marks().flat().find(m => m.id === id) || null;
  let bell = null, raf = 0;
  const loop = t => { raf = 0; if (draw(t)) poke(); }, poke = () => { if (!still && !raf) raf = win.requestAnimationFrame(loop); };
  if (look?.bell) bell = look.bell(canvas, { reduced: less(), titles: names, onWake: poke, onCanvas: c => { canvas = c; hands(c); } });
  /** One picture of whatever is in front. true: there is more to come */
  function draw(t) {
    if (showing) return !!figure?.frame(t);
    if (wall) return !!wall.frame(t) || screen === 'ready';
    return stage ? !!bell?.frame(t) : false;
  }
  const upright = () => win.innerHeight >= (win.innerWidth || 0), box = e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
  /** Shows the bell in the space the screen has left for it, or puts it to sleep when the screen has none. */
  function placeBell({ room = 'day', block, without = null, closeUp = null, face = null, instant = false, full = false } = {}) {
    const el = main.querySelector('.stage'); stage = el && bell ? { room, block, without, closeUp, full } : null; canvas.style.visibility = stage ? 'visible' : 'hidden'; if (!bell) return;
    if (!stage) { bell.sleep(); return; }
    bell.wake(); if (!full && screen !== 'pour') bell.clear(); bell.resize(); bell.room(room);
    const all = marks(); bell.set({ block, marks: all[block].filter(m => m.id !== without), older: all.slice(0, block) }); if (face != null) bell.face(face, { instant });
    bell.place(full ? { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight } : box(el), { closeUp, instant }); poke();
  }

  /* ---------- going from screen to screen ---------- */
  /* Done, Finish and Save all sit in the same place. The second half of a double tap must not press what has just appeared there. */
  main.addEventListener('click', e => { if (e.detail && ['finish', 'saved'].includes(screen) && now() - changedAt < 500 && e.target.closest('.foot')) { e.stopPropagation(); e.preventDefault(); } }, true);
  const ROOM = { finish: 'forge', ended: 'forge', pour: 'day' };
  function go(to) {
    if (to !== 'session') extra = null;
    const status = engine.state().status;
    if (to === 'today' || to === 'home') { to = status === 'running' || status === 'paused' ? 'live' : status === 'finished' ? 'finish' : status === 'ended' ? 'ended' : 'home'; if (to === 'home') { date = today(); if (!join.checkin(date) && skipped !== date && join.day(date).session) to = 'checkin'; } }
    if (to === 'home') send2(); screen = to; message = ''; stuck = false; deleted = []; confirmId = null; picked = null; onBell = null; show(); main.focus({ preventScroll: true }); win.scrollTo?.(0, 0);
  }
  function show() {
    /* counted: so the first GO follows the first count */
    pulse?.need(['session', 'pour', 'ready', 'live', 'settings'].includes(screen)); heartIn = null;
    closeMove(); counted = screen === 'live' && main.dataset.screen === 'ready' ? live?.scene ?? null : null; if (wall) { wall.destroy(); wall = null; } live = null; if (screen !== 'finish') over = null;
    const forge = ROOM[screen] === 'forge'; document.body.dataset.room = forge ? 'forge' : 'day'; theme(forge ? ROOMS.forge.field : ROOMS.day.field);
    const was = main.dataset.screen, scrolled = was === screen ? main.querySelector('.body')?.scrollTop || 0 : 0; main.dataset.screen = screen; if (was !== screen) { changedAt = now(); edit = null; fixOpen = false; }
    main.replaceChildren(({ checkin, home, session: sessionScreen, pour: pourScreen, ready: liveScreen, live: liveScreen, week: weekScreen, day: dayScreen, finish: finishScreen, ended: endedScreen, saved: savedScreen, bells: bellsScreen, settings: settingsScreen, tell: tellScreen }[screen])()); if (screen !== 'live') dress();
    if (screen === 'live' || screen === 'ready') { canvas.style.visibility = 'hidden'; stage = null; bell?.sleep(); paint(); poke(); return; }
    const b = main.querySelector('.body'); if (b && scrolled) b.scrollTop = scrolled;
    const inst = was !== screen, day = join.day(date).pos.day;
    if (screen === 'home' || screen === 'pour') placeBell({ block: blockOf(date), face: Math.min(5, day), instant: inst && was !== 'home' });
    else if (screen === 'finish') { const m = markFor(form?.runId); placeBell({ room: 'forge', block: m?.block ?? blockOf(date), face: m?.day, closeUp: m?.id, instant: inst }); if (over !== 'waiting') warmMark(); }
    else if (screen === 'saved') { const m = markFor(last.entry.id); placeBell({ block: m?.block ?? blockOf(date), face: m?.day, closeUp: m?.id, instant: false }); }
    else if (screen === 'bells') placeBell({ block: onBell ?? blockOf(date), closeUp: picked, instant: inst && was !== 'home' });
    else { placeBell({ room: forge ? 'forge' : 'day', block: blockOf(date), instant: inst }); if (screen === 'ended') warmMark(); }
  }
  /* One frame for every screen that is not the workout: a bar, a space for the bell, words that scroll, buttons that never move. */
  const page = (kind, { top = [], bellSpace = true, body, foot }) => h('section', { class: `scr ${kind}${bellSpace ? '' : ' plain'}` }, h('header', { class: 'top' }, top), bellSpace && h('div', { class: 'stage' }), h('div', { class: 'body' }, body), foot && h('footer', { class: 'foot' }, foot));
  const backTo = (to = 'home', words = 'Back') => button(words, () => go(to), { class: 'quiet' });
  const title = (words, props = {}) => h('h1', props, words);

  /* ---------- check-in: three taps and it goes by itself ---------- */
  function checkin() {
    const had = join.checkin(date), old = had || {}; let more = !!(old.minutes || (old.flag && old.flag !== 'none'));
    const pick = (name, legend, options, value) => h('fieldset', { class: 'pick' }, h('legend', {}, legend), h('div', { class: `opts n${options.length}` }, options.map(([v, words]) => h('label', {}, h('input', { type: 'radio', name, value: v, checked: String(value ?? '') === String(v) }), h('span', {}, words)))));
    const keep = () => { const d = new FormData(f), a = { flag: d.get('flag') || 'none', minutes: +d.get('minutes') || null }; for (const q of CHECKIN) if (d.get(q.id)) a[q.id] = +d.get(q.id); join.saveCheckin(date, a); go('home'); };
    const extra = h('details', { open: more, ontoggle: () => { more = extra.open; save.hidden = !(more || had); } }, h('summary', {}, 'Something hurts, or short of time'), pick('flag', 'Anything else?', FLAGS.map(x => [x.id, x.label]), old.flag || 'none'), pick('minutes', 'Time you have', [['', 'Enough'], [45, '45 min'], [30, '30 min'], [20, '20 min'], [10, '10 min']], old.minutes ?? ''));
    const f = h('form', { onsubmit: e => { e.preventDefault(); keep(); }, onchange: () => { const d = new FormData(f); if (!had && !more && CHECKIN.every(q => d.get(q.id))) keep(); } }, CHECKIN.map(q => pick(q.id, q.ask, q.options.map((o, i) => [i + 1, o]), old[q.id])), extra);
    const save = button('Save', () => f.requestSubmit(), { class: 'main', hidden: !(more || had) });
    return page('checkin', { bellSpace: false, top: [tag()], body: [h('p', { class: 'when' }, dateText(date)), title('How are you today?'), f], foot: [button(had ? 'Leave it' : 'Skip', () => { skipped = date; go('home'); }, { class: 'side' }), save] });
  }

  /* ---------- home ---------- */
  function start(day) {
    openSound(); voice.begin(); begun = true; rested = null; likeKey = null;
    engine.load({ segments: day.segments }, day.about); shell.session.begin();
    const ready = () => { moment = null; readyAt = now() + READY; go('ready'); };
    if (!bell || away()) return ready();
    screen = 'pour'; show(); moment = { at: now() + 2500, go: ready }; bell.pourOut(ready, { heat: POUR });
  }
  function launch() { if (screen !== 'ready') return; engine.start(); shell.session.begin(); go('live'); }
  function notReady() { engine.unload(); shell.session.end(); voice.quiet?.(); begun = false; go('home'); }
  const pourScreen = () => page('pour', { body: [], top: [tag()] });
  const canStart = () => !(shell.state.update === 'reloading' || expired);
  const startButton = d => button('Start', () => start(d), { class: 'main', disabled: !canStart(), onpointerdown: () => bell?.heat(.55), onpointerleave: () => { if (screen === 'home') bell?.heat(0); } });

  function notices(d) {
    const out = [];
    if (expired) out.push(h('section', { class: 'box' }, h('p', {}, `You left ${expired.meta?.name || 'a session'} part way through on ${dateText(dayKey(expired.savedAt))}.`), h('div', { class: 'row' }, button('Carry on with it', () => { if (session.resumeSaved({ maxAge: Infinity }).ok) { expired = null; go('home'); } }), button('Drop it', () => { store.clearRun(); shell.session.end(); expired = null; show(); }))));
    if (!expired && store.loadEnded()) out.push(h('section', { class: 'box' }, h('p', {}, 'You ended a session without saving it.'), h('div', { class: 'row' }, button('Bring it back', undoEnd), button('Forget it', () => { store.keepEnded(null); show(); }))));
    if (shell.state.update === 'ready') out.push(h('section', { class: 'box' }, h('p', {}, 'There is a new version of the app.'), h('div', { class: 'row' }, button('Use it', () => shell.updates.apply()))));
    const help = shell.install.help();
    if (help.needed && !help.snoozed && shell.state.device?.ios) out.push(h('details', { class: 'box' }, h('summary', {}, 'Put it on your Home Screen'), installHelp(help), h('div', { class: 'row' }, button('Not now', () => { shell.install.later(); show(); }))));
    if (shell.state.app && !demo && !store.sessions().length) out.push(h('section', { class: 'box' }, h('p', {}, message || 'Trained with the web version already? Open it, go to Your bells, tap Save a copy, then bring that file in here.'), h('label', { class: 'file' }, 'Bring your record in', h('input', { type: 'file', accept: 'application/json,.json', onchange: async e => { await bringIn(e.target.files[0]); if (!store.sessions().length) return; const words = message; go('bells'); message = words; show(); } }))));
    if (d.state.hold) out.push(h('div', { class: 'row' }, button('I have been checked and told I can train', () => { join.clearHold(); show(); })));
    return out;
  }
  const doneOn = day => store.sessions({ done: true }).filter(e => e.day === day);
  /* On a lifting day effort is counted in reps left: 8 is two, 7 three, 6 four. "Very hard" would send him to his last rep. */
  const effortWords = (n, type) => !n ? '' : type === 'strength' && n >= 6 && n <= 8 ? `Effort ${n} of 10: stop with ${10 - n} good reps left.` : `Effort ${n} of 10, ${HARD[n]}.`;
  const isPlain = d => d.version === 'full' && !/still to do|easier week/i.test(d.why);      // an ordinary day: the coach has nothing particular to say
  function home() {
    const d = join.day(date, { atMost, extra }), w = join.week(date), logged = doneOn(date), can = !!d.segments, s = d.session;
    const lowDay = !can && !logged.length && !d.over && s && !d.state.hold && join.checkin(date)?.flag === 'none';
    const name = logged.length ? 'Done for today' : can ? s.name : d.over ? 'All twelve weeks done' : d.classToday ? 'BJJ today' : d.state.hold || lowDay ? 'Rest today' : 'Day off';
    /* The plan's own line about the day, unless the coach has something particular to say */
    const plain = isPlain(d), why = logged.length ? `${logged.map(e => e.name).join(' and ')}. ${d.why}` : plain ? s.why : d.why;
    const small = [];
    if (!logged.length && !d.over) {
      if (d.version === 'full') small.push(button('Easier version', () => { atMost = 'eased'; show(); }));
      if (d.version === 'full' || d.version === 'eased') small.push(button('Ten minutes', () => { atMost = 'min'; show(); }));
      if (atMost !== 'full') small.push(button('Full session', () => { atMost = 'full'; show(); }));
      if (lowDay) small.push(button('Train anyway', () => { store.set('checkin:' + date, null); skipped = date; atMost = 'eased'; show(); }));
      if (s) small.push(button(join.checkin(date) ? 'Check-in' : 'Check in', () => { screen = 'checkin'; show(); }));
    }
    const mine = logged.map(e => markFor(e.id)).find(Boolean);
    return page('home', {
      top: [tag() || h('span', { class: 'word' }, 'Mat ready'), h('nav', { 'aria-label': 'Screens' }, !d.over && button('Your week', () => { weekOn = 0; go('week'); }), button('Your bells', () => go('bells')), button('Settings', () => go('settings')))],
      body: [notices(d), h('p', { class: 'when' }, d.over ? dateText(date) : `${dateText(date)}. Week ${d.pos.week + 1} of ${join.weeks}`), title(name, { class: name.length > 20 ? 'long' : null }),
        can && h('p', { id: 'version', class: 'meta' }, d.version !== 'full' && !d.planEasy && `${VERSION[d.version]}. `, h('b', {}, `${d.minutes} minutes`), `. ${effortWords(d.effort, d.session?.type)}`),
        h('p', { id: 'why' }, d.over && !logged.length ? 'You have done the plan. Every mark is on your bells.' : why, moved(w) && !w.own && !d.over && [' ', button('Why the week moved', () => { const p = root.querySelector('.dayline'); p.classList.remove('auto'); p.scrollIntoView({ block: 'nearest' }); }, { class: 'move why' })]), !can && d.notes.map(n => h('p', {}, n)), d.classToday && !logged.length && [classForm(), h('div', { class: 'small' }, button('See what the plan had', () => { peek = w.days.find(x => x.isToday); peekFrom = 'home'; go('day'); }), button('No BJJ today', () => { join.setBjj(date, date, false); show(); }))], !d.over && week(w), can && picker(), small.length > 0 && h('div', { class: 'small' }, small)],
      foot: can ? [button('Get ready', () => go('session'), { class: 'main', disabled: !canStart(), onpointerdown: () => bell?.heat(.55), onpointerleave: () => { if (screen === 'home') bell?.heat(0); } })] : [button(mine ? 'See your mark' : 'Your bells', () => { go('bells'); if (mine) pick(mine.id); }, { class: 'side wide' })],
    });
  }
  /* The coach's line and the week shown can disagree. What is shown is what he will be given, so then the line is left out */
  const moved = w => /running as planned/.test(w.why) || [...w.why.matchAll(/(?:\bso |\band )([^,]+?) (?:moves )?to (\w+day)\b/g)].some(([, name, to]) => w.days.some(x => x.name === to && x.title !== name)) ? '' : w.why;
  /* ---------- the week, and any day in it ---------- */
  let weekOn = 0, peek = null, peekFrom = 'home';
  const weekAt = n => { if (!n) return join.week(date); const first = addDays(plan.start, (join.day(date).pos.week + n) * 7); const w = join.week(first); return { ...w, days: w.days.map(x => ({ ...x, isToday: x.date === date })) }; };
  /* One word for the kind of day it is */
  const KIND = { strength: 'Lift', easy: 'Easy', hard: 'Hard' }, kindOf = x => x.bjj ? 'BJJ' : !x.session ? 'Off' : x.session.day === 4 ? 'Loosen' : KIND[x.session.type] || '';
  const DID = { done: ', done', missed: ', not done' }, titleOf = x => x.title || 'Day off', markOn = x => doneOn(x.date).map(e => markFor(e.id)).find(Boolean);
  /** A day he has tapped: his mark if he has done it, today's own page if it is today, and what is coming if it is not here yet */
  function openDay(x, from) { picking = false; const got = markOn(x); if (got) { go('bells'); return pick(got.id); } if (x.isToday && join.day(date, { atMost, extra }).segments) return go('session'); peek = x; peekFrom = from; go('day'); }
  /* Seven days, each a block with the kind of day in it, that fills with the colour of its mark once it is done. Tap one to see what is in it. */
  function week(w) {
    const line = h('p', { class: 'dayline auto' }); put(line, moved(w));
    const days = w.days.map(x => { const got = markOn(x), c = x.status === 'done' ? effortColour(got?.effort) : null; return h('button', { type: 'button', onclick: () => openDay(x, 'home'), class: x.status, 'aria-label': `${x.name}: ${titleOf(x)}${DID[x.status] || ''}.`, 'aria-current': x.isToday ? 'date' : null, style: c ? `--mark:${c};--on:${textOn(c)}` : null }, h('span', {}, x.name.slice(0, 3)), h('i', {}, kindOf(x))); });
    return [h('div', { class: 'week', role: 'group', 'aria-label': 'This week. Tap a day to see what is in it' }, days), line];
  }
  function weekScreen() {
    const w = weekAt(weekOn), n = join.day(date).pos.week + weekOn + 1, why = weekOn ? '' : moved(w), block = plan.blocks.find(b => b.weeks.includes(n));
    return page('weeks', { bellSpace: false, top: [backTo(), tag()],
      body: [h('p', { class: 'when' }, `Week ${n} of ${join.weeks}. ${block.name}`), title(weekOn === 0 ? 'Your week' : weekOn === 1 ? 'Next week' : `Week ${n}`), why && h('p', {}, why), h('p', {}, 'Tap a day to see it, move it or change it.'), message && h('p', { role: 'status', class: 'box' }, message), w.own && h('p', {}, 'You have changed this week. ', button('Put the plan’s order back', () => { join.planOrder(w.days[0].date); message = ''; show(); }, { class: 'quiet' })),
        h('ol', { class: 'days' }, w.days.map(x => {
          const now1 = x.isToday && join.day(date, { atMost, extra }), d = x.status === 'done' ? null : now1?.segments ? now1 : join.preview(x, date), got = markOn(x), log = doneOn(x.date), about = d ? focusFor(d).what : x.status === 'class' ? x.session && x.session.type !== 'off' ? `Instead of ${x.session.name}` : 'Jiu-jitsu' : log.length ? facts(log[0]) : 'Walk, eat, sleep';
          return h('li', {}, h('button', { type: 'button', class: x.status, 'aria-current': x.isToday ? 'date' : null, onclick: () => openDay(x, 'week') },
            h('span', { class: 'on' }, h('b', {}, x.name.slice(0, 3)), shortDate(x.date)), h('span', { class: 'do' }, h('b', {}, titleOf(x)), h('span', {}, about)),
            h('span', { class: 'much' }, x.isToday && h('em', {}, 'Today'), x.status === 'done' ? h('em', { style: `background:${effortColour(got?.effort)};color:${textOn(effortColour(got?.effort))}` }, 'Done') : x.status === 'missed' ? 'Not done' : d && `${d.minutes} min`)));
        }))],
      foot: [button(weekOn > 1 ? 'Week before' : 'This week', () => { weekOn--; show(); }, { class: 'side', disabled: !weekOn }), button(weekOn ? 'Week after' : 'Next week', () => { weekOn++; show(); }, { class: 'side', disabled: n >= join.weeks })] });
  }
  /* ---------- moving a day, and BJJ. All of it only ever changes the one week ---------- */
  const realDay = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long' });
  const weekOf = d => { const n = Math.floor(daysBetween(plan.start, d) / 7) - join.day(date).pos.week; return n < 0 ? null : weekAt(n); }, dayAt = d => weekOf(d)?.days.find(x => x.date === d) || null;
  let picking = false;
  function swapped(a, b, to = 'week') { if (!join.swapDays(date, a, b)) return; picking = false; atMost = 'full'; const say = d => { const x = dayAt(d); return `${realDay(d)}: ${titleOf(x)}`; }, on = [a, b].sort(); weekOn = Math.floor(daysBetween(plan.start, a) / 7) - join.day(date).pos.week; go(to); message = `Done. ${on.map(say).join('. ')}.`; show(); }
  function arrangeBox(x) {
    if (!x || x.status === 'done') return null; const w = weekOf(x.date), now1 = w?.days.find(y => y.isToday), has = x.bjj || x.session, others = (w?.days || []).filter(y => y.date !== x.date && y.date >= date && y.status !== 'done');
    const early = now1 && !x.isToday && has && !x.bjj;
    return h('section', { class: 'arrange' }, h('div', { class: 'small' },
      early && (now1.status !== 'done' ? button('Do it today', () => swapped(x.date, date)) : button('Do it today as well', () => { extra = x.session.day; go('session'); })),
      others.length > 0 && button(has ? 'Move it to another day' : 'Put a workout here', () => { picking = !picking; show(); }, { 'aria-expanded': String(picking) }),
      x.status !== 'missed' && button(x.bjj ? 'No BJJ, give me the workout' : 'Mark it as BJJ', () => { join.setBjj(date, x.date, !x.bjj); picking = false; peek = dayAt(x.date); if (screen === 'session') { peekFrom = 'home'; go('day'); } else show(); })),
      picking && h('div', { class: 'swap' }, h('p', {}, has ? 'Swap it with which day?' : 'Which one goes here?'), h('ul', {}, others.filter(y => has || y.session || y.bjj).map(y => h('li', {}, button([h('b', {}, realDay(y.date)), h('span', {}, titleOf(y))], () => swapped(x.date, y.date)))))));
  }
  function dayScreen() {
    const x = peek && (peek = dayAt(peek.date) || peek), bjj = x?.status === 'class', d = x && join.preview(x, date, true), to = button(peekFrom === 'week' ? 'Back to the week' : 'Back', () => go(peekFrom), { class: 'side' }); if (!x) { screen = 'home'; return home(); }
    const when = `${dateText(x.date)}${x.status === 'missed' ? '. Not done' : x.isToday ? '. Today' : ''}`, top = [backTo(peekFrom), tag()];
    if (!d || bjj) return page('day', { bellSpace: false, top, body: [h('p', { class: 'when' }, when), title(titleOf(x)), h('p', { id: 'why' }, bjj ? 'BJJ is your session that day.' : 'Nothing to do. Walk, eat, sleep.'), arrangeBox(x), d && [h('h2', {}, `The plan had: ${d.session.name}`), h('p', { class: 'meta' }, h('b', {}, `${d.minutes} minutes`), `. ${effortWords(d.effort, d.session.type)}`), stepsOfDay(d)]], foot: [to] });
    return page('day', { bellSpace: false, top,
      body: [h('p', { class: 'when' }, when), title(d.session.name, { class: d.session.name.length > 18 ? 'long' : null }), h('p', { class: 'meta' }, h('b', {}, `${d.minutes} minutes`), `. ${effortWords(d.effort, d.session.type)}`), arrangeBox(x), briefOf(d), focusFor(d).think !== d.session.why && h('p', {}, d.session.why),
        setBox(d), d.tests.length > 0 && testsOfDay(d), stepsOfDay(d), x.status !== 'missed' && h('p', { class: 'hint' }, 'This is how it stands now. How you feel on the day can change it.')], foot: [to] });
  }
  function classForm() {
    const f = h('form', { class: 'class', onsubmit: e => { e.preventDefault(); const d = new FormData(f); join.logClass(date, { minutes: +d.get('minutes') || 60, effort: +d.get('effort') || null }); send2(); show(); } },
      stepper('Minutes', 60, () => {}, { name: 'minutes', min: 5, max: 240, step: 5 }), stepper('Effort out of 10', null, () => {}, { name: 'effort', min: 1, max: 10 }), h('button', { type: 'submit' }, 'I did BJJ'));
    return f;
  }

  /* ---------- what is in it ---------- */
  /* The figure has a kickstand deadlift of its own, which the move files do not */
  const drawing = id => { const d = join.drawing(id), own = d.standIn && figure?.move && !figure.borrowed(id) ? figure.move(id) : null; return own ? { move: own, standIn: false } : d; };
  const moveButton = (id, words, stretch) => join.drawing(id).move ? button(words ?? join.name(id), () => openMove(id, stretch), { class: 'move' }) : h('span', { class: 'move' }, words ?? join.name(id));
  const briefOf = (d, words = 'The focus') => { const focus = focusFor(d); return h('div', { class: 'brief' }, h('section', { class: 'focus' }, h('h2', {}, words), h('b', {}, focus.what), h('p', {}, focus.think)), h('section', {}, h('h2', {}, 'What you need'), h('ul', { class: 'kit' }, kitFor(d.segments, plan.moves).map(k => h('li', {}, k))))); };
  const testsOfDay = (d, words = 'Tests') => [h('h2', {}, words), h('ul', { class: 'plainlist' }, d.tests.map(t => h('li', {}, h('b', {}, t.name), '. ' + t.how)))];
  function stepsOfDay(d) {
    const groups = []; for (const s of d.segments) { if (s.change) continue; const g = groups[groups.length - 1]; g && g.name === s.block && !s.items ? g.list.push(s) : groups.push({ name: s.block, list: [s] }); }
    const step = s => h('li', {}, h('span', { class: 'time' }, clockText(s.seconds)), h('div', {}, s.move ? moveButton(s.move, undefined, s.block === STRETCH || undefined) : h('span', { class: 'move' }, s.kind === 'rest' ? 'Rest' : s.block), s.text && h('p', {}, s.text)));
    return [h('h2', {}, 'Every step'), h('p', {}, `Tap a move to see it done.${d.segments.some(s => s.change) ? ' You also get 5 or 10 seconds to move from one to the next.' : ''}`),
      groups.map(g => h('section', { class: 'block' }, h('h3', {}, g.name), g.list[0].items ? [h('p', {}, `${clockText(g.list[0].seconds)}${g.list[0].rounds ? `, ${some(g.list[0].rounds, 'round')}` : ', as many rounds as you can'}`), h('ol', {}, g.list[0].items.map(i => h('li', {}, h('div', {}, moveButton(i.move), h('p', {}, i.text)))))] : h('ol', {}, g.list.map(step))))];
  }
  function sessionScreen() {
    const d = join.day(date, { atMost, extra }); if (!d.segments) { screen = 'home'; return home(); }
    return page('session', {
      bellSpace: false, top: [backTo(), tag()],
      body: [h('p', { class: 'when' }, `${VERSION[d.version]}, ${d.minutes} minutes. ${effortWords(d.effort, d.session?.type)}`), title(d.session.name), briefOf(d, 'Today’s focus'),
        h('p', { class: 'folkline' }, `${PEOPLE[whoNow()].name} is showing you the moves today. `, button('Change', openPeople, { class: 'quiet', 'aria-label': 'Change who shows you the moves' })),
        extra ? h('p', { id: 'why' }, 'Your second one today. Stop early if you have had enough.') : arrangeBox(join.week(date).days.find(x => x.isToday)), !extra && !isPlain(d) && h('p', { id: 'why' }, d.why), d.notes.map(n => h('p', {}, n)),
        heartBox(),
        setBox(d),
        d.alt && [h('h2', {}, 'Machine'), h('div', { class: 'opts n3 alone' }, d.alt.slice().sort().map(a => h('label', {}, h('input', { type: 'radio', name: 'machine', value: a, checked: a === d.alt[0], onchange: () => { store.set('machine', a); show(); } }), h('span', {}, join.name(a)))))],
        d.tests.length > 0 && testsOfDay(d, 'Tests today'),
        stepsOfDay(d),
        h('details', {}, h('summary', {}, 'Keep yourself safe'), safety())],
      foot: [startButton(d)],
    });
  }
  /* Weights, reps, seconds and rounds, one line for each move. Every tap is kept, for this time and the next */
  const dial = (now1, name, [less, more], down, up) => h('div', { class: 'dial' }, button('−', down, { 'aria-label': `${less} ${name}`, disabled: !down }), h('b', {}, now1), button('+', up, { 'aria-label': `${more} ${name}`, disabled: !up }));
  function setBox(d) {
    const rows = [], row = (block, key, name) => { let r = rows.find(x => x.key === key); if (!r) rows.push(r = { block, key, name }); return r; }, clock = s => s.items ? ', against the clock' : '';
    for (const k of d.knobs || []) if (k.kind === 'rounds') row(k.block, k.key, 'Rounds').k = k;
    const order = d.segments.flatMap(s => s.change || s.kind === 'cool' ? [] : (s.items || [s]).filter(x => x.move).map(x => ({ key: join.weightKey(x, !!s.items), block: s.block, move: x.move, name: join.name(x.move) + clock(s) })));
    for (const o of order) { const w = d.weights.find(x => x.key === o.key), k = (d.knobs || []).find(x => x.kind !== 'rounds' && x.key === `${x.kind}:${o.key}`); if (w || k) Object.assign(row(o.block, o.key, o.name), { w, k }); }
    if (!rows.length) return null; const blocks = [...new Set(d.segments.map(s => s.block))].filter(b => rows.some(r => r.block === b));
    const number = k => { const to = n => () => { join.setNumber(k.key, n, k.plan, d.session.week); show(); }, unit = k.kind === 'hold' ? 'sec' : k.kind === 'rounds' ? 'round' : 'rep', name = k.kind === 'rounds' ? k.block : join.name(k.move); return dial(k.kind === 'hold' ? `${k.now} sec` : some(k.now, unit), name, k.kind === 'hold' ? ['Shorter', 'Longer'] : [`Fewer ${unit}s,`, `More ${unit}s,`], k.now > k.min && to(k.now - k.step), k.now < k.max && to(k.now + k.step)); };
    const weight = w => { const all = join.steps(w.move), i = all.findIndex(l => kgOf(l) === kgOf(w.load)), to = l => l && (() => { join.saveWeight(w.key, l); show(); }); return dial(loadWords(w.load), w.name, ['Lighter', 'Heavier'], to(all[i - 1]), to(all[i + 1])); };
    const line = ({ name, w, k }) => { const other = [w && w.from !== 'plan' && kgOf(w.load) !== kgOf(w.planned) && loadWords(w.planned), k && k.now !== k.plan && (k.kind === 'hold' ? `${k.plan} sec` : some(k.plan, k.kind === 'rounds' ? 'round' : 'rep'))].filter(Boolean);
      return h('li', {}, h('span', { class: 'name' }, name), w && weight(w), k && number(k), other.length > 0 && h('p', {}, `The plan has ${other.join(' and ')}.`), w?.why && h('p', {}, w.why), w?.up && h('p', { class: 'up' }, `${w.up.why} `, button(`Use ${loadWords(w.up.load)}`, () => { join.saveWeight(w.key, w.up.load); show(); }))); };
    return h('section', { class: 'setbox' }, h('h2', {}, d.knobs?.length ? 'Weights, reps and rounds' : 'Your weights'), h('p', {}, 'Change anything. It is remembered for next time.'), blocks.map(b => [h('h3', {}, b), h('ul', {}, rows.filter(r => r.block === b).map(line))]));
  }
  /* ---------- his heart rate. Only the iPhone app can hear it, so on the web none of this is ever on the page ---------- */
  const heartLine = e => heartWords(e?.heart) && h('p', { class: 'heart' }, `Heart rate: ${heartWords(e.heart).toLowerCase()}.`);
  const HOW = 'In the Google Health app: Connections, Fitbit, Share heart rate, Get started.';
  let heartIn = null, heartSaid = '';
  function heartBox(all = false) { if (!pulse) return null; heartIn = h('section', { class: 'heartbox' }); heartIn._all = all; heartSaid = ''; fillHeart(); return heartIn; }
  function fillHeart() {
    const e = heartIn; if (!e || !pulse) return; const { state, name, found, wanted } = pulse, n = pulse.latest(), k = JSON.stringify([state, name, found, wanted, n != null]);
    if (k !== heartSaid) {
      heartSaid = k; const words = { refused: 'Mat ready may not use Bluetooth. On the phone: Settings, Apps, Mat ready, then switch Bluetooth on.', off: 'Bluetooth is off. Switch it on in Control Centre.', none: 'This phone cannot do this.', lost: `Lost ${name || 'it'}. Looking again.`, on: `Connected to ${name || 'your Fitbit'}. Waiting for the first beat.` };
      e.replaceChildren(...[h('h2', {}, 'Heart rate'),
        !wanted ? h('p', {}, 'See it live from your Fitbit as you train, and keep it with every workout.')
          : n != null ? h('p', { class: 'now' }, h('b', {}, n), ` from ${name || 'your Fitbit'}`)
          : state === 'choose' ? h('p', {}, found.length > 1 ? 'Which one is yours?' : 'Is this one yours?')
          : h('p', {}, words[state] || `Looking for ${name || 'your Fitbit'}. ${HOW}`), wanted && state === 'lost' && n == null && h('p', {}, HOW),
        (!wanted || e._all || state === 'choose') && h('div', { class: 'row' }, !wanted ? button('Use my Fitbit', () => pulse.turnOn()) : state === 'choose' ? found.map(f => button(f.name, () => pulse.use(f.id))) : [name && button('Use another one', () => pulse.use(null)), button('Stop using it', () => pulse.turnOff())])].flat().filter(Boolean));
    }
    const b = e.querySelector('.now b'); if (b && n != null) put(b, String(n));
  }
  const offPulse = pulse?.on(() => { fillHeart(); if (live && !over) paint(); }), offCopies = copies?.on(() => { if (['saved', 'bells'].includes(screen) && !picked) show(); });
  const safety = () => h('ul', { class: 'plainlist' }, plan.safety.map(s => h('li', {}, s)));

  /* ---------- who shows him the moves ---------- */
  /** The one he has chosen, or whoever fits today: how he feels and how hard the session is */
  const forToday = () => { const d = join.day(date, { atMost, extra }); return whoFor({ effort: d.effort, version: d.version, type: d.session?.type, turn: daysBetween(plan.start, date) }); };
  const whoNow = () => { const w = store.get('who', 'auto'); return PEOPLE[w] ? w : forToday(); };
  const dress = () => { figure?.who?.(whoNow())?.catch?.(() => {}); };
  /** Everyone in a row of little pictures. big: the page of its own, where they fill the width instead of sliding */
  function cast(after, big = false) {
    const w = store.get('who', 'auto'), chosen = PEOPLE[w] ? w : 'auto', today1 = whoNow();
    const one = (v, label, inside) => h('label', { class: v === today1 ? 'on' : null, 'data-who': v }, h('input', { type: 'radio', name: 'who', value: v, checked: v === chosen, 'aria-label': label, onchange: () => { store.set('who', v); dress(); const now1 = whoNow(); for (const l of row.children) l.classList.toggle('on', l.dataset.who === now1); after(); } }), h('span', {}, inside));
    const row = h('div', { class: `cast${big ? ' big' : ''}`, role: 'radiogroup', 'aria-label': 'Who shows you the moves' }, one('auto', `Match the day. Today that is ${PEOPLE[forToday()].name}`, h('b', {}, 'Match the day')), Object.entries(PEOPLE).map(([k, p]) => one(k, p.name, [h('img', { src: picture(k), alt: '', width: 88, height: 88, decoding: 'async' }), h('b', {}, p.name)])));
    return row;
  }
  /** On the start screen: tap a face and that is who shows you today */
  const picker = () => { const line = h('p', { class: 'castline', role: 'status' }), row = cast(() => fill()), fill = () => { const p = PEOPLE[whoNow()]; line.replaceChildren(h('b', {}, p.name + '. '), h('span', {}, p.about)); }; fill(); requestAnimationFrame(() => { const on = row.querySelector('input:checked')?.parentNode; if (on && on !== row.firstChild) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2; }); return h('section', { class: 'fighters' }, row, line); };
  function openPeople() {
    const about = h('p', { id: 'folk-about', role: 'status' }), tell = () => { const w = store.get('who', 'auto'), p = PEOPLE[whoNow()]; about.replaceChildren(PEOPLE[w] ? '' : 'Someone loud on a hard day, someone gentle on an easy one. Today: ', h('b', {}, p.name + '. '), p.about); };
    tell();
    openPicture('goblet', 'Who shows you the moves', 'folk', [h('h2', {}, 'Who shows you the moves?'), about, cast(tell, true)], () => show());
  }

  /* ---------- how to do a move ---------- */
  /** The muscles: a picture of them, and the same in words. What a move works, or what a stretch stretches */
  const works = (m, stretch) => { const w = stretch ? reaches(m.id) : worked(m), line = (cls, t, l) => l.length > 0 && h('li', { class: cls }, h('i', { 'aria-hidden': 'true' }), h('span', {}, h('b', {}, t + ' '), inWords(l).join(', ').toLowerCase().replace(/^./, c => c.toUpperCase()))); return w.main.length + w.help.length > 0 && [anatomy(w, stretch ? 'Stretches' : 'Works'), h('ul', { class: 'works', role: 'list' }, line('main-m', stretch ? 'Stretches:' : 'Working:', w.main), line('help', stretch ? 'And a little:' : 'Helping:', w.help))]; };
  /** Form and posture, breathing, what goes wrong and when to stop: the same words in the workout and out of it */
  function formTips(id, stretch = onlyStretch(id)) {
    const d = drawing(id), m = d.move, line = (t, x) => x && h('p', {}, h('b', {}, t + ' '), x); if (!m) return [];
    return [h('h2', {}, join.name(id)), d.standIn && h('p', {}, `Nearest drawing we have: ${m.name.toLowerCase()}.`), works(m, stretch && !!reaches(m.id)),
      h('ol', {}, (plan.moves[id]?.cues || m.cues || []).map(c => h('li', {}, c))), line('Breathe:', m.breathe), m.hard && h('p', {}, plan.safety[0]), line('Watch for:', m.mistake), line('Stop if:', m.stop && m.stop.replace(/^stop if (.)/i, (_, c) => c.toUpperCase())), line('Easier:', m.easier)];
  }
  function openMove(id, stretch) {
    if (!drawing(id).move) return; openPicture(id, join.name(id), '', formTips(id, stretch));
  }
  /** The figure doing a move, big, to turn round by hand, with words under it */
  function openPicture(id, label, kind, words, after = null) {
    closeMove(); dress();
    const back = heatColour(POUR), pic = h('div', { class: 'pic', style: `background:${back};color:${textOn(back)}` }, h('div', { class: 'turner' }), h('span', { class: 'how' }, 'Drag to turn'), h('div', { class: 'ways', role: 'group', 'aria-label': 'Which side to see' }, ['Front', 'Side', 'Back'].map(w => button(w, () => figure?.face(w.toLowerCase()))))), from = document.activeElement;
    turnable(pic.firstChild, () => figure);
    showing = h('div', { class: `show ${kind}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': label, onkeydown: e => { if (e.key === 'Escape') closeMove(); } }, pic, h('div', { class: 'words' }, tag(), words), h('div', { class: 'foot' }, button(after ? 'Done' : 'Close', () => { closeMove(); after?.(); }, { class: 'main' })));
    showing.from = from; showing.behind = main.firstChild; showing.behind.inert = true; main.append(showing); bell?.sleep(); if (figure) { figure.mount(pic); figure.show(id, { back, effort: .5 }); } showing.querySelector('.main').focus({ preventScroll: true }); poke();
  }
  function closeMove() { if (!showing) return; const from = showing.from; showing.behind.inert = false; showing.remove(); showing = null; figure?.hide(); if (stage) bell?.wake(); if (from?.isConnected) from.focus({ preventScroll: true }); poke(); }

  /* ---------- the workout ---------- */
  /* In the workout the tips come in under him while he carries on, and so does the clock. They go when a different move comes up. */
  let tipsFor = null, tipsNote = '', counted = null;
  const noteNow = () => { const s = live?.scene?.was || live?.scene; return s && !s.figure?.ahead ? s.note || '' : ''; };      // what today's plan says about the step he is on
  function fillTips(same) { tipsNote = tipsFor ? noteNow() : ''; wall?.tips(tipsFor ? h('div', {}, formTips(tipsFor, engine.state().segment?.block === STRETCH || undefined), tipsNote && h('p', {}, h('b', {}, 'Today: '), tipsNote)) : null, { same }); }
  function tips(id = tipsFor ? null : live?.scene?.figure?.id) { tipsFor = id || null; fillTips(false); if (live && !over && id !== null) paint(); poke(); }
  function liveScreen() {
    tipsFor = null; const l = live = { wall: h('div', { class: 'wall' }), left: h('span', { class: 'left' }), bar: h('i'), note: h('p', { role: 'status' }), step: h('p', { class: 'step' }), weight: h('div', { class: 'weight' }) };
    l.main = button('', mainTap, { class: 'main' });
    l.pause = button('', () => {
      if (screen === 'ready') return notReady();
      if (engine.state().status === 'paused') { openSound(); if (!begun) { voice.begin(); begun = true; } if (engine.resume()) shell.session.begin(); } else engine.pause();
      frame();
    }, { class: 'pause' });
    l.tips = button('Form tips', () => tips(), { class: 'tips' }); l.back = button('Back', goBack, { class: 'back' }); l.skip = button('Skip this part', () => { engine.skip(); frame(); });
    l.rewind = button('Go back to where I was', rewind, { hidden: true }); l.all = button('I did it all', didAll, { hidden: true }); l.seen = button('OK, got it', putAway, { class: 'seen' }); l.toast = h('div', { class: 'toast', hidden: true }, l.note, l.rewind, l.all, l.seen);
    l.ask = h('div', { class: 'toast ask', hidden: true, role: 'group', 'aria-label': 'How many more could you have done?' }, l.asks = h('p', {}, ''), h('div', { class: 'three' }, [['0 to 2', -1], ['3 or 4', 0], ['5 or more', 1]].map(([t, by]) => button(t, () => answer(by)))));
    l.end = button('End', () => { if (screen === 'ready') return notReady(); if (engine.askEnd() === 'armed') { l.armed = now() + 4000; paint(); } }, { class: 'end' });
    l.sound = button(SOUND[voice.level], () => { voice.setLevel(voice.level === 'silent' ? 'sounds' : 'silent'); put(l.sound, SOUND[voice.level]); }, { class: 'sound' });
    l.top = h('header', { class: 'chrome' }, l.end, l.left, l.sound); l.more = h('div', { class: 'more', hidden: true }, l.step, l.weight, h('div', { class: 'row' }, l.back2 = button('Back', () => l.back.click()), l.skip, l.tips2 = button('Form tips', () => tips())));
    put(l.note, message);
    l.foot = h('footer', { class: 'keys' }, l.toast, l.ask, h('div', { class: 'place', 'aria-hidden': 'true' }, l.bar), l.more, l.keys = h('div', { class: 'grid' }, l.main, l.pause, l.tips, l.back));
    l.el = h('section', { class: 'scr live' }, l.wall, l.top, l.foot, demo && h('div', { class: 'overtag' }, tag())); return l.el;
  }
  /* The big button. In a set with rest in it, the first tap says the reps are done, so the screen can turn to rest. The clock runs on either way. */
  function mainTap() {
    if (screen === 'ready') return launch();
    const s = engine.state(); if (setWithRest(s) && rested !== s.index) { rested = s.index; s.meta.repsDone = [...(s.meta.repsDone || []).filter(i => i !== s.index), s.index]; s.meta.tapped = { ...s.meta.tapped, [s.index]: now() }; voice.play('rest'); frame(); return; }
    engine.next(); frame();
  }
  /* Going back from the first move of a circuit leaves it, and its clock starts again. So that takes a second tap. */
  function goBack() {
    const s = engine.state(), c = s.circuit;
    if (c && !c.rounds && !c.item && s.elapsed > 3 && !(leaving?.index === s.index && now() - leaving.at < 4000)) { leaving = { index: s.index, at: now() }; message = leaving.words = 'Nothing to undo yet. Tap Back again to leave these rounds. Their clock then starts again.'; return frame(); }
    leaving = null; rested = null; engine.back(); frame();
  }
  /* Week 1 finds his weights. Some sets ask how many more he could have done, and the plan's own rule answers: 0 to 2, down one. 3 or 4, that is
     the weight. 5 or more, up one, and no more than two steps up in a session. Asked while he rests, or as the next step begins. */
  function asked(s) {
    if (s.status !== 'running' || s.circuit) return null;
    const prev = s.segments[s.index - 1]?.change ? s.index - 2 : s.index - 1, i = rested === s.index ? s.index : s.segment.kind === 'rest' || s.elapsed < 20 ? prev : -1, x = s.segments[i];
    return x?.reps && /how many more could you do/i.test(x.text) && join.weighed(x) && s.meta.left?.[i] == null ? { i, x } : null;
  }
  function answer(by) {
    const s = engine.state(), q = asked(s); if (!q) return;
    const key = join.weightKey(q.x, false), steps = join.steps(q.x.move), at = steps.findIndex(l => kgOf(l) === kgOf(loadOf(q.x))), ups = s.meta.ups?.[key] || 0, to = by > 0 && ups >= 2 ? at : clamp(at + by, 0, steps.length - 1); if (at < 0) return;
    s.meta.left = { ...s.meta.left, [q.i]: by }; if (to > at) s.meta.ups = { ...s.meta.ups, [key]: ups + 1 };
    const next = s.segments.findIndex((x, i) => i > q.i && !x.light && x.move === q.x.move && join.weighed(x) && join.weightKey(x, false) === key);
    if (to !== at && next >= 0) reweigh(key, s.segments[next], steps[to], next); else join.saveWeight(key, steps[to]);
    message = to === at ? `${loadWords(steps[at])} is your weight. Saved.${by > 0 && ups >= 2 ? ' Two steps up is enough for one day.' : ''}` : `${next >= 0 ? 'Next ' + join.name(q.x.move).toLowerCase() : join.name(q.x.move) + ' next time'}: ${loadWords(steps[to])}.`; frame();
  }
  const setWithRest = s => s.status === 'running' && !s.circuit && s.segment?.kind === 'work' && !!s.segment.reps && readStep(s.segment).thenRest;
  function edges() { const c = getComputedStyle(root), n = k => parseFloat(c.getPropertyValue(k)) || 0; return { t: n('padding-top'), r: n('padding-right'), b: n('padding-bottom'), l: n('padding-left') }; }      // #app carries the phone's own edges as padding, only to be read here
  function sizeWall() {
    if (!live) return; const e = edges(), top = Math.max(0, e.t - live.el.getBoundingClientRect().top), bar = over ? 0 : 48;
    live.top.style.paddingTop = top + 'px'; const inset = { top: top + bar, right: e.r, left: e.l, bottom: over ? e.b : 0 };
    if (!look?.wall) return; if (!wall) { wall = look.wall(live.wall, { reduced: less(), figure: () => figure, inset, onTips: () => tips(), after: counted, hint: !store.get('turned', false), onTurn: () => store.set('turned', true) }); counted = null; } else wall.resize(inset);
  }
  function sceneNow(s) {
    let ahead = null;
    if (s.circuit) { const k = `${s.meta.date}|${s.index}|${s.segments.length}`; if (likeKey !== k) { likeKey = k; like = lastLike(store.sessions(), s); } ahead = like && lead(s, like, s.meta.laps); }
    const scene = sceneFrom(s, { name: join.name, plan, draw: drawing, lead: ahead, rested: rested === s.index && s.status !== 'ready', reduced: less() });
    if (scene && s.status === 'ready') { const left = Math.max(0, readyAt - now()), p = 1 - left / READY; scene.clock = String(Math.ceil(left / 1000)); scene.clockTag = 'Starting in'; scene.p = p; scene.heat = less() ? .06 : POUR + (.06 - POUR) * clamp(p * 1.15 - .1, 0, 1); scene.note = plan.safety[0]; }
    if (tipsFor && scene?.figure?.id !== tipsFor) tips(null);
    return scene;
  }
  /* Shows this instant. Called several times a second, so it only touches what has changed. */
  function paint() {
    const l = live, s = engine.state(); if (!l || !s.segment) return;
    const ready = s.status === 'ready', paused = s.status === 'paused', c = s.circuit, one = c ? c.items[c.item] : s.segment, resting = s.segment.kind === 'rest' || rested === s.index;
    if (rested != null && rested !== s.index) rested = null;
    const armed = l.armed > now(); put(l.end, armed ? 'Tap again to end' : ready ? 'Cancel' : 'End'); l.end.classList.toggle('armed', armed);
    put(l.pause, ready ? 'Not yet' : paused ? 'Carry on' : 'Pause'); put(l.main, ready ? 'Go now' : c ? 'Done' : setWithRest(s) && rested !== s.index ? 'Done, rest' : s.segment.change ? 'I’m ready' : s.next ? resting ? 'Skip the rest' : 'Next' : 'Finish');
    l.main.disabled = !(s.status === 'running' || ready); l.main.hidden = paused; l.back.hidden = paused || ready;
    if (message && message === leaving?.words && now() - leaving.at >= 4000) message = ''; l.skip.hidden = !c; l.rewind.hidden = !s.canRewind; l.all.hidden = !(paused && s.meta.ranOn); l.seen.hidden = !l.all.hidden; const q0 = asked(s); l.ask.hidden = !q0; if (q0) put(l.asks, q0.i === s.index ? 'How many more could you have done?' : `${join.name(q0.x.move)}: how many more could you have done?`); put(l.note, message); l.toast.hidden = !message && !s.canRewind && l.all.hidden; l.more.hidden = !paused;
    const mins = Math.ceil(s.sessionLeft / 60); l.left.replaceChildren(ready ? `${mins} min` : `${mins} min to go`, ...(demo ? [' ', tag()] : [])); l.bar.style.transform = `scaleX(${(s.progress || 0).toFixed(4)})`;
    const real = s.segments.filter(x => !x.change), on = s.segment.change ? s.next : s.segment; put(l.step, `Step ${real.indexOf(on) + 1} of ${real.length}. ${s.segment.block}${c ? `. ${some(c.rounds, 'round')} done${c.target ? ` of ${c.target}` : ''}` : ''}.`);
    /* Resting, the weight on offer is the next set's. The one he has done keeps what he did it with */
    const from = resting && !c ? s.index + 1 : s.index, set = from > s.index ? s.segments[from] || {} : one, k = [from, set.move, set.text, paused].join('|'); if (k !== l.key) {
      l.key = k; const key = join.weightKey(set, !!c), all = !set.items && join.weighed(set) ? join.steps(set.move) : [], load = set.kg || kgOf({ lb: set.lb }), i = all.findIndex(x => kgOf(x) === load); l.weight.hidden = !all.length;
      if (all.length) l.weight.replaceChildren(h('span', {}, `${from > s.index ? 'Next, ' + join.name(set.move).toLowerCase() : join.name(set.move)}: `, h('b', {}, loadWords(all[i] || set))), h('div', { class: 'pair' }, button('Lighter', () => reweigh(key, set, all[i - 1], from), { disabled: i <= 0 }), button('Heavier', () => reweigh(key, set, all[i + 1], from), { disabled: i >= all.length - 1 })));
    }
    const shape = [l.toast.hidden, l.more.hidden, l.weight.hidden, l.note.textContent.length > 30, l.rewind.hidden, l.all.hidden, l.ask.hidden, win.innerWidth, win.innerHeight].join(); if (shape !== l.shape || (look?.wall && !wall)) { l.shape = shape; sizeWall(); }
    l.scene = sceneNow(s); if (pulse?.wanted && l.scene) l.scene.beat = pulse.latest(); const words = tipsFor ? 'Close tips' : 'Form tips', none = !l.scene.figure || s.status === 'finished'; for (const b of [l.tips, l.tips2]) { put(b, words); b.setAttribute('aria-expanded', String(!!tipsFor)); b.hidden = none; } if (paused) l.tips.hidden = true;
    if (!wall) return; if (tipsFor && noteNow() !== tipsNote) fillTips(true); wall.show(l.scene); const q = wall.colours(); l.top.style.color = q.ink; l.sound.style.color = q.inkRight; l.end.style.setProperty('--on', q.ink); l.end.style.setProperty('--off', q.bar); l.left.style.right = q.split ? `${win.innerWidth - q.split + 14}px` : ''; l.left.classList.toggle('split', !!q.split); theme(q.bar); poke();
  }
  /* A new weight from here on. The engine has no call for changing a session under way, so it is handed back to it changed. */
  function reweigh(key, one, load, from) {
    const snap = engine.snapshot(), diff = kgOf(load) - (one.kg || kgOf({ lb: one.lb }));
    if (!snap || snap.status === 'finished') return;
    // The tap is about the set in front of him, or the next one if he is resting. The working weight moves with it.
    const here = snap.segments.slice(from), work = [...here.flatMap(x => x.items || [x])].filter(x => x.move === one.move && join.weighed(x)), top = Math.max(...work.map(x => x.kg || kgOf({ lb: x.lb }))), all = join.steps(one.move);
    const now1 = one.light ? all[Math.min(all.length - 1, all.findIndex(x => kgOf(x) === top) + Math.sign(diff))] : load;
    join.setWeight(snap.segments, key, now1, from);
    ours = true; const ok = engine.restore(snap, { go: snap.status === 'running', maxAge: Infinity }).ok; ours = false;
    if (ok) { join.saveWeight(key, now1); frame(); }
  }
  /* The phone was locked and the workout ran out without him. He is put back where he left it, and what the clock made of the rest is kept, in case he
     did it all with the phone in his pocket. It is kept with the run, so it is there after a reload, and goes when he carries on. */
  function ranOut() {
    const all = engine.snapshot(); engine.state().meta.ranOn = all.run; if (!engine.rewind()) { delete engine.state().meta.ranOn; return false; }
    if (voice.over) voice.undoFinish(); shell.session.begin(); go('home'); tell = 'The clock ran to the end while the phone was away. This is where you left it.'; return true;      // said once the engine has finished putting him back
  }
  function didAll() {
    const snap = engine.snapshot(), run = snap?.meta.ranOn; if (!run) return; delete snap.meta.ranOn;
    ours = true; const ok = engine.restore({ ...snap, status: 'finished', run }, { maxAge: Infinity }).ok; ours = false; if (ok) { if (begun) voice.finish(); shell.session.end(); go('home'); }
  }
  /* He has read it. That also settles where he is: the offer to go back goes with it */
  function putAway() { message = ''; leaving = null; engine.stay(); frame(); }
  function rewind() { if (engine.rewind()) { if (voice.over) voice.undoFinish(); shell.session.begin(); go('home'); message = 'Back to where you were. Tap Carry on.'; frame(); } }

  /* ---------- the finish ---------- */
  /* Writes the session into the record. open: he has not pressed Save, so it is still his to put right. false if the phone would not take it. */
  function keep(open = true) {
    const s = engine.state(), r = engine.result(); if (!r || s.status !== 'finished') return null;
    store.refresh(); const had = store.find(r.runId); if (had && !had.open && (had.seconds ?? 0) >= r.seconds) return { entry: had, already: true, saved: store.retry() };      // another tab has saved it
    if (form?.runId !== r.runId) {
      form = { runId: r.runId, effort: had?.effort ?? null, rows: join.rows(r, s.segments), tests: { ...had?.testing }, felt: { ...had?.felt } };
      for (const x of form.rows) if (!x.did && s.meta.repsDone?.includes(x.index)) x.did = x.target;      // he said the reps were done, however quick he was
      if (had?.sets?.length === form.rows.length) form.rows.forEach((x, i) => { x.did = had.sets[i].did; x.load = had.sets[i].load; });      // back after a reload: what he had already put right
      form.groups = groupsOf(form.rows);
    }
    const extra = { ...join.logExtra(s.meta, r, form.rows, { effort: form.effort }), felt: Object.keys(form.felt).length ? form.felt : undefined, laps: lapsToSave(s.meta.laps, r), times: timesOf(r, s.segments, form.rows, s.meta.tapped), tapped: undefined, ...(pulse ? { heart: fuller(pulse.between(r.startedAt, r.endedAt), had?.heart) } : {}), ranOn: undefined, left: undefined, ups: undefined, repsDone: undefined, ...(open ? { open: true, testing: form.tests } : {}) };
    const entry = store.addSession(r, extra); return { entry, saved: store.retry() };
  }
  /* The screen says DONE, its heat gathers into the bell, and his mark is cut. A tap goes straight to the form. */
  function finished() {
    const first = keep(); if (screen !== 'live' || !live || !wall || !bell || less() || away() || !first) return go('home');
    tips(null); over = true; live.el.classList.add('over'); sizeWall(); wall.show(sceneFrom(engine.state(), {})); theme(heatColour(1)); poke();
    moment = { at: now() + 1200, go: gather }; live.el.addEventListener('pointerdown', () => { if (moment?.go === gather && over) settle(); }, { once: true });
  }
  function gather() {
    const m = markFor(form?.runId); screen = 'finish'; over = 'waiting'; show();
    if (!m) return settle();
    moment = { at: now() + 9000, go: settle }; placeBell({ room: 'forge', block: m.block, without: m.id, face: m.day, instant: true, full: true });
    main.firstChild.addEventListener('pointerdown', () => { if (over === 'waiting') settle(); }, { once: true });
    bell.gatherIn(() => { if (over !== 'waiting') return; bell.cut({ ...m, effort: null }, { onHit: (i, n, x) => { if (over === 'waiting') voice.play(x.last ? 'clapper' : x.big ? 'clack' : 'tap', { gain: x.last ? 1 : .6 }); }, onDone: settle }); }, { heat: 1 });
  }
  function settle() { if (!over) return; over = null; moment = null; if (screen !== 'finish') return go('home'); main.firstChild.classList.remove('waiting'); const m = markFor(form?.runId); placeBell({ room: 'forge', block: m?.block ?? blockOf(date), face: m?.day, closeUp: m?.id }); if (form?.effort) bell?.colour(m?.id, form.effort); warmMark(); }
  const warmMark = () => bell?.heat(.32);          // the metal is still warm while he fills in the form, or a dark bell in a dark room shows nothing

  /* A number with a minus and a plus, big enough for tired hands. The box still takes typing. */
  function stepper(words, value, set, { max = 999, min = 0, step = 1, name = null } = {}) {
    const input = h('input', { type: 'number', inputmode: 'decimal', min, max, step: 'any', value: value ?? '', name, 'aria-label': words, oninput: e => set(e.target.value === '' ? null : clamp(+e.target.value, min, max)) });
    const by = n => { input.value = clamp((input.value === '' ? (n > 0 ? min - n : min) : +input.value) + n, min, max); set(+input.value); keepSoon(); };
    return h('div', { class: 'stepper' }, h('span', {}, words), button('−', () => by(-step), { 'aria-label': `Fewer: ${words}` }), input, button('+', () => by(step), { 'aria-label': `More: ${words}` }));
  }
  const keepSoon = () => { if (screen === 'finish' && engine.state().status === 'finished') keep(); else if (screen === 'bells' && edit) rewrite(); };
  /* His sets, alike ones together, each with its weight and what he did. Used on the finish and on a saved session. */
  const groupsOf = rows => rows.reduce((a, x) => { const k = x.move + x.key + loadWords(x.load) + x.light, g = a.find(y => y.k === k); g ? g.rows.push(x) : a.push({ k, rows: [x] }); return a; }, []);
  const setFields = groups => groups.map(({ rows }) => {
    const x = rows[0], all = kgOf(x.load) && !x.load.kgB ? join.steps(x.move) : [], i = all.findIndex(l => kgOf(l) === kgOf(x.load)), what = join.name(x.move), to = l => { for (const r of rows) r.load = l; keepSoon(); show(); };
    return h('fieldset', {}, h('legend', {}, `${what}${kgOf(x.load) ? ', ' + loadWords(x.load) : ''}${x.light ? ', light' : ''}, ${x.unit}${x.each ? ' each side' : ''}`),
      i >= 0 && h('div', { class: 'pair' }, button('Lighter', () => to(all[i - 1]), { disabled: i <= 0, 'aria-label': `It was lighter: ${what}` }), button('Heavier', () => to(all[i + 1]), { disabled: i >= all.length - 1, 'aria-label': `It was heavier: ${what}` })),
      rows.map((r, n) => stepper(r.side ? r.side[0].toUpperCase() + r.side.slice(1) : `Set ${n + 1}`, r.did, v => { r.did = v || 0; }, { max: 999, step: r.unit === 'seconds' ? 5 : 1 })));
  });
  function effortSlider(value, asked, set) {
    const out = h('output', {}), input = h('input', { type: 'range', name: 'effort', min: .5, max: 10.5, step: .5, value: value ?? 5, 'aria-label': 'How hard was it, from 1 to 10', class: value ? null : 'unset', style: `--steps:linear-gradient(90deg,${Array.from({ length: 10 }, (_, i) => `${effortColour(i + 1)} ${i * 10}% ${i * 10 + 10}%`).join(',')})` });
    const say = n => { out.replaceChildren(...(n ? [h('b', {}, n), ` ${HARD[n]}`] : ['Slide to say'])); input.setAttribute('aria-valuetext', n ? `${n}, ${HARD[n]}` : 'Not said yet'); };
    const to = (n, snap) => { n = clamp(Math.round(n), 1, 10); input.classList.remove('unset'); if (snap) input.value = n; say(n); set(n); };
    input.oninput = () => to(+input.value); input.onchange = () => { to(+input.value, true); keepSoon(); }; input.onclick = () => { if (input.classList.contains('unset')) { to(+input.value, true); keepSoon(); } };
    input.onkeydown = e => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!by) return; e.preventDefault(); to((input.classList.contains('unset') ? 5 : Math.round(+input.value)) + by, true); keepSoon(); };
    say(value); return h('div', { class: 'effort' }, h('h2', {}, 'How hard was it?'), out, input, h('div', { class: 'ends', 'aria-hidden': 'true' }, h('span', {}, '1'), asked && h('span', {}, `The plan asked for ${asked}`), h('span', {}, '10')));
  }
  /* How each move felt. Only what was off needs a tap, so most days it is none */
  const WAYS = [['easy', 'Too easy'], ['hard', 'Too hard'], ['long', 'Too long'], ['short', 'Too short']];
  function feltBox(result, segments) {
    const list = askAbout(result, segments), row = (key, name, ways) => { const b = ways.map(([w, words]) => button(words, () => { form.felt = tap(form.felt, key, w); mark(); keepSoon(); }, { 'aria-label': `${name}: ${words.toLowerCase()}` })), mark = () => b.forEach((e, i) => e.setAttribute('aria-pressed', String(!!form.felt[key]?.includes(ways[i][0])))); mark(); return h('li', {}, h('b', {}, name), h('div', { class: `ways4 n${ways.length}` }, b)); };
    const work = list.filter(x => !x.stretch), mat = list.filter(x => x.stretch);
    return h('section', { class: 'felt' }, h('h2', {}, 'How was each part?'), h('p', {}, 'Tap anything that was off. Leave the rest.'), h('ul', {}, row('all', 'The whole workout', WAYS), work.map(x => row(x.key, join.name(x.move), WAYS))), mat.length > 0 && [h('h3', {}, 'Stretches'), h('ul', {}, mat.map(x => row(x.key, join.name(x.move), WAYS.slice(2))))]);
  }
  function finishScreen() {
    const s = engine.state(), r = engine.result(); if (!r) { screen = 'home'; return home(); }
    if (form?.runId !== r.runId || !store.find(r.runId)) keep();
    const mine = s.segments.filter((x, i) => x.test && r.segments[i]).map(x => plan.tests.list.find(t => t.id === x.test)).filter(t => t && t.unit !== 'time'), m = markFor(r.runId);
    const missed = fixOpen || r.early || r.awaySeconds > 60 || form.rows.some(x => x.did < x.target) || r.circuits.some(c => c.capped && c.target);
    const circuits = r.circuits.map(c => h('fieldset', {}, h('legend', {}, c.block), stepper('Rounds', c.rounds, v => correct(c, { rounds: v || 0, items: c.target && v >= c.target ? 0 : c.items }), { max: c.target || 999 }), stepper('and moves', c.items, v => correct(c, { rounds: c.rounds, items: v || 0 }), { max: s.segments[c.index].items.length - 1 }), c.time != null && h('p', {}, `Time: ${clockText(c.time)}`)));
    const sets = setFields(form.groups);
    const el = page('finish', {
      top: [tag()],
      body: [title(s.meta.name || 'Session', { class: (s.meta.name || '').length > 18 ? 'long' : null }), h('p', { id: 'took' }, `${r.early ? 'Finished early. ' : ''}${clockText(r.seconds)} of training${r.pausedSeconds > 5 && r.pausedSeconds < 3600 ? `, ${clockText(r.pausedSeconds)} paused` : ''}. It is in your record.`), heartLine(store.find(r.runId)),
        r.awaySeconds > 60 && h('div', { class: 'box' }, h('p', {}, `The clock ran on for ${awayText(r.awaySeconds)} while the phone was away.`), s.canRewind && h('div', { class: 'row' }, button('Go back to where I was', rewind))),
        effortSlider(form.effort, s.meta.planned?.effort, n => { form.effort = n; if (m) bell?.colour(m.id, n); }),
        mine.length > 0 && h('section', { class: 'tests' }, h('h2', {}, mine.length > 1 ? 'Your tests' : 'Your test'), mine.map(t => { const was = store.tests(t.id).pop(); return h('div', {}, stepper(`${t.name}, ${t.unit}`, form.tests[t.id], v => { form.tests[t.id] = v; }, { step: 1 }), was && h('p', {}, `Last time: ${was.value}.`)); })),
        feltBox(r, s.segments),
        (circuits.length > 0 || sets.length > 0) && h('details', { open: missed, class: 'fix', ontoggle: e => { fixOpen = e.target.open; } }, h('summary', {}, 'Anything different?'), h('p', {}, sets.length ? 'Filled in with what was asked for. Change what was not.' : 'Change it if you missed a tap.'), circuits, sets),
        h('p', {}, button('Not finished, go back', () => { if (engine.back()) { voice.undoFinish(); shell.session.begin(); go('home'); } }, { class: 'quiet' }))],
      foot: [message && h('p', { role: 'alert' }, message), stuck && button('Send a copy', () => share(store), { class: 'side' }), button('Save', log, { class: 'main' })],
    });
    if (over === 'waiting') el.classList.add('waiting'); el.addEventListener('change', keepSoon); return el;
  }
  function correct(c, score) { if (engine.correct(c.index, score)) { c.rounds = score.rounds; c.items = score.items; } }
  const engineTest = (about, c) => plan.sessions[about.key]?.segments.some(s => s.test === 'grinder3' && s.rounds === c.target);
  const logTest = (id, value, date, run, more = {}) => store.addTest(id, value, { ...more, on: date, run });       // run: the session it belongs to, so the two are put right, and deleted, together
  const testsOf = e => store.tests().filter(t => t.run ? t.run === e.id : (t.on || t.day) === e.day && store.sessions().filter(x => x.day === e.day).length === 1);
  function log() {
    const about = engine.state().meta, r = engine.result(), got = keep(false); let changed = []; if (!got) return;
    if (!got.saved) { stuck = true; message = store.status().problem === 'newer' ? 'Not saved. Your record is from a newer version of the app. Send yourself a copy, then close the app and open it again.' : store.status().problem === 'no-storage' ? 'This browser would not save it. Send yourself a copy.' : 'The phone would not save it. It is still here, so make some room and tap Save again, or send yourself a copy.'; return show(); }
    if (!got.already) {
      for (const [id, v] of Object.entries(form.tests)) if (v != null) logTest(id, v, about.date, r.runId);
      const timed = r.circuits.find(c => c.time != null && engineTest(about, c)); if (timed) logTest('grinder3', timed.time, about.date, r.runId);
      join.settle(about);
      changed = act(form.felt, { join, store, segments: engine.state().segments, rows: form.rows, version: about.version, circuits: r.circuits, knobs: about.knobs, week: +/^w(\d+)/.exec(about.key)?.[1] }); const words = feltWords(form.felt, join.name);
      if (words.length) keepNote(store, { at: now(), day: today(), words: words.join('\n'), after: `after ${about.name}${form.effort ? `, effort ${form.effort}` : ''}` });      // it goes with whatever he sends next
    }
    engine.unload(); shell.session.end(); send2(); last = { entry: got.entry, changed, next: join.nextTime(got.entry.coach?.date || got.entry.day).filter(n => !changed.some(c => c.move === n.id)) }; form = null; begun = false; atMost = 'full'; screen = 'saved'; show(); main.focus({ preventScroll: true });
  }
  /* What he did, in words, for the chat that looks after his plan. Everything since the last time he copied it, this one included */
  let copySaid = '';
  const forChat = () => { const from = store.get('chatted') ?? 0, l = store.sessions({ done: true }).filter(e => e.updated > from || e.id === last?.entry.id).sort((a, b) => a.at - b.at).slice(-14); return { upTo: Math.max(from, ...l.map(e => e.updated)), text: [`Mat ready${shell.state.version ? `, version ${shell.state.version}` : ''}`, ...l.map(e => inChat(e, { name: join.name, checkin: join.checkin(e.day), said: notesKept(store).filter(n => n.day === e.day && !/: too /.test(n.words)).map(n => n.words.trim()), tests: testsOf(e).map(t => ({ name: plan.tests.list.find(x => x.id === t.name)?.name || t.name, value: t.value })) }))].join('\n\n') }; };
  async function copyForChat() { const { text, upTo } = forChat(); try { await (nav || navigator).clipboard.writeText(text); store.set('chatted', upTo); copySaid = 'Copied. Paste it into our chat.'; } catch { copySaid = 'This phone would not copy it.'; } if (screen === 'saved') show(); copySaid = ''; }
  function learnBox() {
    const a = sender?.is;
    return h('section', { class: 'copy' }, h('h2', {}, 'Help the plan learn'), a?.on ? h('p', { role: 'status' }, a.busy ? 'Sending this workout to your private store.' : a.behind ? a.wrong || 'Not sent yet. It goes by itself when there is a signal.' : 'This workout is in your private store. Nothing to copy.') : h('p', {}, 'Copy what you did, and paste it into our chat.'),
      (!a?.on || (a.behind && !a.busy)) && h('div', { class: 'row' }, button('Copy for our chat', copyForChat)), copySaid && h('p', { role: 'status' }, h('b', {}, copySaid)));
  }
  /* A copy of the whole record, kept off the phone. copied: { upTo: the newest session in it, on: the day }. */
  const notCopied = () => { const upTo = store.get('copied')?.upTo ?? 0; return store.sessions().filter(e => e.updated > upTo).length; };
  async function saveCopy() {
    const upTo = Math.max(0, ...store.sessions().map(e => e.updated)), how = await share(store); if (how === 'cancelled') return;
    store.set('copied', { upTo, on: dayKey(now()) }); if (['saved', 'bells'].includes(screen)) show();
  }
  function copyBox() {
    if (copies) {
      const c = copies.is, at = c.at && new Date(c.at);
      return h('section', { class: 'copy' }, h('h2', {}, 'Your copies'), c.stuck && h('p', { role: 'alert' }, 'This phone could not save your record as a file. It may be full. It is being tried again.'),
        h('p', { role: 'status' }, !c.folder ? 'Your record is also kept as a file on this phone: Files, On My iPhone, Mat ready. Pick a folder in iCloud Drive and a copy goes there by itself after every workout, so a lost phone loses nothing.' : c.failed ? `The last copy to “${c.folder}” did not go through. It will be tried again. If this stays, pick the folder again.` : `A copy goes to “${c.folder}” by itself after every workout.${at ? ` Last one: ${dateText(dayKey(at))}, ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.` : ''}`),
        h('div', { class: 'row' }, button(c.folder ? 'Change the folder' : 'Pick a folder', () => copies.pick()), button('Send a copy', () => share(store))));
    }
    const n = notCopied(), was = store.get('copied');
    return h('section', { class: 'copy' }, h('h2', {}, 'Keep a copy'),
      h('p', { role: 'status' }, n ? `${n === 1 ? 'One workout is' : `${n} workouts are`} only on this phone.${was ? ` Last copy: ${dateText(was.on)}.` : ''}` : was ? `Every workout is in your last copy, ${dateText(was.on)}.` : 'Nothing to copy yet.'),
      (n > 0 || screen === 'bells') && [h('div', { class: 'row' }, button('Save a copy', saveCopy)), h('p', { class: 'hint' }, 'Pick Save to Files, then iCloud Drive. The newest copy has every workout in it, so you can delete older ones.')]);
  }
  function savedScreen() {
    const e = last.entry, m = markFor(e.id), words = m ? markInWords(m) : [], same = last.next.filter(n => n.change === 'same' && n.load), moved = last.next.filter(n => !same.includes(n));
    return page('saved', {
      top: [tag()],
      body: [title('Saved'), h('p', { id: 'saved' }, `${e.name}, ${clockText(e.seconds)}${e.effort ? `, effort ${e.effort}` : ''}.`), heartLine(e),
        learnBox(), !demo && copyBox(),
        (last.next.length > 0 || last.changed.length > 0) && [h('h2', {}, 'Next time'), h('ul', { class: 'plainlist next' }, last.changed.map(n => h('li', {}, h('b', {}, n.name), ': ' + n.why)), moved.map(n => h('li', {}, h('b', {}, n.name), ': ' + n.why)), same.length > 0 && h('li', {}, h('b', {}, 'Same weight again'), `: ${same.map(n => `${n.name} ${loadWords(n.load)}`).join(', ')}. The plan sets the reps.`))],
        e.felt && [h('h2', {}, 'What you said'), h('ul', { class: 'plainlist' }, feltWords(e.felt, join.name).map(t => h('li', {}, t))), h('p', { class: 'hint' }, 'It is kept with this workout. Tap Tell us how it went to send it.')],
        words.length > 0 && [h('h2', {}, 'What your mark says'), h('div', { class: 'says' }, words.map(t => h('p', {}, t)))]],
      foot: [button('Tell us how it went', () => go('tell'), { class: 'side' }), button('Done', () => go('home'), { class: 'main' })],
    });
  }

  /* ---------- ended by mistake, or on purpose ---------- */
  function endedScreen() {
    const r = engine.result();
    return page('ended', { top: [tag()], body: [title('Stopped'), h('p', {}, `${clockText(r?.seconds || 0)} done. Nothing is saved yet.`), h('div', { class: 'row apart' }, button('Save what I did', () => { if (session.undoEnd()) { engine.finish(); go('home'); } }), button(confirmId === 'throw' ? 'Tap again to throw it away' : 'Throw it away', () => { if (confirmId !== 'throw') { confirmId = 'throw'; return show(); } store.keepEnded(null); engine.unload(); shell.session.end(); begun = false; go('home'); }, { class: confirmId === 'throw' ? 'quiet sure' : 'quiet' }))], foot: [button('Undo, carry on', undoEnd, { class: 'main' })] });
  }
  function undoEnd() {
    let ok = session.undoEnd();
    if (!ok && ['idle', 'ready'].includes(engine.state().status)) { const snap = store.loadEnded(); ok = !!snap && !store.find(snap.run?.id) && engine.restore(snap, { maxAge: Infinity }).ok; if (ok) store.keepEnded(null); }      // the offer has no time limit, so nor does this
    if (ok) { if (voice.over) voice.undoFinish(); shell.session.begin(); go('home'); frame(); } else show();
  }

  /* ---------- your bells ---------- */
  /* Puts a saved session right: the same entry, written again under the same id, with the coach's part worked out afresh. */
  function rewrite() {
    const e = store.find(edit.id); if (!e) return;
    const extra = !e.coach ? { effort: edit.effort, ...(edit.rows ? { sets: edit.rows.map(({ index, name, ...x }) => x) } : {}) } : edit.rows ? join.logExtra({ base: (({ pull, ...b }) => b)(e.coach) }, e, edit.rows, { effort: edit.effort }) : { effort: edit.effort, coach: { ...e.coach, effort: edit.effort } };
    for (const x of edit.tests) if (x.value !== x.was.value) { store.remove(x.was.id); if (x.value != null) { x.was = logTest(x.was.name, x.value, x.was.on || x.was.day, e.id, { at: x.was.at }); } else x.was = { ...x.was, value: null }; }
    store.addSession({ ...e, runId: e.id, startedAt: e.at }, extra);
    const m = markFor(e.id), says = main.querySelector('.says'); if (m && says) says.replaceChildren(...markInWords(m).map(t => h('p', {}, t)));
  }
  function removeSession(e) { for (const t of testsOf(e)) store.remove(t.id); store.remove(e.id); }
  function pick(id) { const m = markFor(id); if (!m) return; if (picked !== id) { edit = null; fixOpen = false; } picked = id; onBell = m.block; confirmId = null; show(); const b = main.querySelector('.body'); if (b) b.scrollTop = 0; }
  const setText = e => (e.sets || []).filter(x => x.did).reduce((a, x) => { const k = join.name(x.move) + (kgOf(x.load) ? ' ' + loadWords(x.load) : ''), g = a.find(y => y.k === k); g ? g.n.push(x.did) : a.push({ k, n: [x.did], u: x.unit === 'seconds' ? 'sec' : 'reps' }); return a; }, []).map(g => `${g.k}: ${g.n.join(', ')} ${g.u}`).join('. ');
  const score = e => (e.circuits || []).map(c => c.time != null ? `${c.block}: ${clockText(c.time)}` : `${c.block}: ${some(c.rounds, 'round')}${c.items ? ` and ${some(c.items, 'move')}` : ''}`).join('. ');
  const deleteButton = (e, then) => button(confirmId === e.id ? testsOf(e).length ? 'Tap again to delete it and its tests' : 'Tap again to delete' : 'Delete', () => { if (confirmId === e.id) { removeSession(e); confirmId = null; then?.(); } else confirmId = e.id; show(); }, { class: confirmId === e.id ? 'quiet sure' : 'quiet', 'aria-label': `${confirmId === e.id ? 'Tap again to delete' : 'Delete'} ${e.name || 'session'}, ${dateText(e.day)}` });
  const facts = e => [e.version && VERSION[e.version], e.seconds && clockText(e.seconds), e.effort && `effort ${e.effort}`].filter(Boolean).join(', ');
  function bellsScreen() {
    const all = marks(), b = onBell ?? blockOf(date), m = picked && markFor(picked);
    const tabs = h('div', { class: 'tabs', role: 'group', 'aria-label': 'Which bell' }, names.map((n, i) => button(n, () => { onBell = i; picked = null; show(); }, { 'aria-pressed': i === b })));
    if (m) {
      const e = store.find(m.id), row = all[m.block], i = row.findIndex(x => x.id === m.id);
      if (e && edit?.id !== e.id) { const rows = e.sets?.length ? e.sets.map((x, index) => ({ index, name: join.name(x.move), ...x })) : null; edit = { id: e.id, effort: e.effort ?? null, rows, groups: rows ? groupsOf(rows) : [], tests: testsOf(e).filter(t => plan.tests.list.find(x => x.id === t.name && x.unit !== 'time')).map(t => ({ was: t, value: t.value })) }; }
      const wrong = e && h('details', { class: 'fix', open: fixOpen, onchange: keepSoon, ontoggle: x => { fixOpen = x.target.open; } }, h('summary', {}, 'Put something right'), effortSlider(edit.effort, null, n => { edit.effort = n; bell?.colour(m.id, n); }), edit.tests.map(x => { const t = plan.tests.list.find(q => q.id === x.was.name); return stepper(`${t.name}, ${t.unit}`, x.value, v => { x.value = v; }); }), setFields(edit.groups));
      return page('bells one', { top: [button('Whole bell', () => { picked = null; show(); }, { class: 'quiet' }), tag()], body: [h('p', { class: 'when' }, dateText(m.date)), title(m.name, { class: m.name.length > 18 ? 'long' : null }), h('div', { class: 'says' }, markInWords(m).map(t => h('p', {}, t))), e && heartLine(e), e?.felt && h('p', {}, `You said: ${feltWords(e.felt, join.name).map((t, i) => i ? t.replace(/^./, c => c.toLowerCase()) : t).join(', ')}.`), e && score(e) && h('p', {}, score(e) + '.'), e && setText(e) && h('p', {}, setText(e) + '.'), wrong, e && h('p', {}, deleteButton(e, () => { picked = null; }))],
        foot: [button('Earlier', () => pick(row[i - 1].id), { class: 'side', disabled: i <= 0 }), button('Later', () => pick(row[i + 1].id), { class: 'side', disabled: i >= row.length - 1 })] });
    }
    const list = store.sessions().reverse(), old = demo ? null : readOriginal(storage), bl = plan.blocks[b], days = bl.weeks.length * 7, from = addDays(plan.start, (bl.weeks[0] - 1) * 7), f = blockSoFar(store.entries(), plan, [addDays(from, days - 1), date < from ? from : date].sort()[0]);
    const bests = records(store.entries(), store.tests(), plan), tests = plan.tests.list.map(t => ({ t, all: store.tests(t.id) })).filter(x => x.all.length), least = leastWorked(store.entries(), plan, { strength: files.strength, engineMoves: files.engineMoves }, date, join.week(date));
    const file = h('input', { type: 'file', accept: 'application/json,.json', onchange: e => bringIn(e.target.files[0]) });
    return page('bells', {
      top: [backTo(), tag()],
      body: [message && h('div', { class: 'box' }, h('p', { role: 'status' }, message), deleted.length > 0 && h('div', { class: 'row' }, button(`Bring back ${some(deleted.length, 'one', 'ones')} you deleted`, bringBack))), tabs, h('p', { class: 'hint' }, date < from ? `This one starts on ${dateText(from)}.` : f.done ? 'Drag to turn it. Tap a mark to read it.' : 'No marks on this one yet. Your first session cuts the first.'),
        f.done > 0 && h('dl', { class: 'sum' }, h('div', {}, h('dt', {}, 'Sessions'), h('dd', {}, h('b', {}, f.done), ` of ${f.of}`)), h('div', {}, h('dt', {}, 'Lifted'), h('dd', {}, h('b', {}, f.kilos.toLocaleString('en-GB')), f.sure ? ' kg' : ' kg, about')), h('div', {}, h('dt', {}, 'Time'), h('dd', {}, h('b', {}, hoursText(f.minutes))))),
        least.length > 0 && [h('h2', {}, 'Least work lately'), h('ul', { class: 'plainlist' }, least.map(x => h('li', {}, x.line)))],
        bests.length > 0 && [h('h2', {}, 'Your bests'), h('ul', { class: 'bests' }, bests.map(x => h('li', {}, h('span', {}, x.what), h('b', {}, x.now), h('small', {}, `${x.was ? `Was ${x.was}. ` : 'First time. '}${shortDate(x.date)}`))))],
        tests.length > 0 && h('details', {}, h('summary', {}, 'Every test'), h('ul', { class: 'plainlist' }, tests.map(({ t, all: a }) => h('li', {}, `${t.name}: ${a.map(x => t.unit === 'time' ? clockText(x.value) : x.value).join(', ')}${t.unit === 'time' ? '' : ' ' + t.unit}`)))),
        h('details', { class: 'logs', open: !!confirmId || logOpen, ontoggle: e => { logOpen = e.target.open; } }, h('summary', {}, `Every session (${list.length})`), list.length ? h('ol', { class: 'log' }, list.map(e => h('li', {}, markFor(e.id) ? button(`${dateText(e.day)}: ${e.name || 'From the old app'}`, () => pick(e.id), { class: 'move' }) : h('b', {}, `${dateText(e.day)}: ${e.name || 'From the old app'}`), h('p', {}, facts(e)), score(e) && h('p', {}, score(e)), setText(e) && h('p', {}, setText(e)), deleteButton(e)))) : h('p', {}, 'Nothing saved yet.')),
        !demo && [copyBox(), h('label', { class: 'file' }, 'Bring a copy back in', file)],
        old && h('div', { class: 'row' }, button('Bring in the old app’s record', () => { const r = store.importText(JSON.stringify(old)); message = r.ok ? `Added ${r.added}.` : 'There was nothing to bring in.'; show(); }))],
    });
  }
  /* A copy brought back in. The demo's made-up sessions are refused, anything the screens could not read is counted and left out, and the ones he once
     deleted are not slipped back without asking. */
  async function bringIn(file) {
    let o = null; try { if (file && file.size <= 5e7) o = JSON.parse((await file.text()).replace(/^\uFEFF/, '')); } catch { /* said below */ }
    deleted = []; const list = Array.isArray(o?.entries) ? o.entries : null; let r;
    if (o?.demo || list?.some(e => e?.demo)) message = 'That copy came from the demo. Nobody did those sessions, so nothing was added.';
    else {
      const good = list?.filter(readable), gone = new Map(store.entries().filter(e => e.gone).map(e => [e.id, e.updated]));
      r = !list ? await importFile(store, file) : good.length || !list.length ? store.importText(JSON.stringify({ ...o, entries: good })) : { ok: false };
      if (r.ok && good) deleted = good.filter(e => !e.gone && gone.has(e.id) && store.entries().find(x => x.id === e.id)?.gone).map(e => ({ ...e, updated: Math.max(now(), gone.get(e.id) + 1) }));
      const bad = (r.bad || 0) + (list ? list.length - good.length : 0); message = r.ok ? `Added ${r.added}, updated ${r.updated}, already here ${r.same - deleted.length}${deleted.length ? `, deleted by you before ${deleted.length}` : ''}${bad ? `, could not read ${bad}` : ''}.` : r.reason === 'newer' || r.reason === 'newer-on-phone' ? 'That needs a newer version of the app, so nothing has changed.' : 'That file could not be used, so nothing has changed.';
    }
    show();
  }
  function bringBack() { const r = store.importText(JSON.stringify({ app: 'mat-ready', v: 1, entries: deleted })); message = r.ok ? `Brought back ${r.updated + r.added}.` : 'That did not work, so nothing has changed.'; deleted = []; show(); }
  let logOpen = false, drag = null;
  function hands(canvas) {
  canvas.onpointerdown = e => { if (!['home', 'bells'].includes(screen)) return; drag = { x: e.clientX, y: e.clientY, far: 0 }; try { canvas.setPointerCapture(e.pointerId); } catch { /* a pretend tap */ } };
  canvas.onpointermove = e => { if (!drag || picked) return; const d = e.clientX - drag.x; drag.far += Math.abs(d); drag.x = e.clientX; bell?.turn(d); };
  canvas.onpointercancel = () => { drag = null; };
  canvas.onpointerup = e => { const q = drag; drag = null; if (!q || q.far > 8) return; if (picked) { picked = null; return show(); } const r = canvas.getBoundingClientRect(), id = bell?.at(e.clientX - r.left, e.clientY - r.top); if (!id) return; if (screen === 'home') go('bells'); pick(id); };
  }
  hands(canvas);

  /* ---------- settings ---------- */
  /* ---------- what he thinks of it ---------- */
  let draft = '', told = '';
  function tellScreen() {
    const notes = notesKept(store), v = shell.state.version, e = store.sessions({ done: true }).filter(x => x.day === today()).pop();
    const box = h('textarea', { id: 'tell', 'aria-label': 'What you think of it', placeholder: 'What was good? What was not? What is missing?', oninput: () => { draft = box.value; } }); box.value = draft;
    const add = () => { if (!draft.trim()) return false; keepNote(store, { at: now(), day: today(), words: draft.trim(), after: e ? `after ${e.name}${e.effort ? `, effort ${e.effort}` : ''}` : '' }); draft = ''; return true; };
    const go2 = async () => { add(); const l = notesKept(store).filter(n => !n.sent); if (!l.length) { told = 'Write something first.'; return show(); } const how = await send(store, l, v, nav); told = { shared: 'Sent.', copied: 'Copied. Now paste it into a message.', stopped: 'Not sent. It is kept here until you send it.', failed: 'It could not be sent or copied. It is kept here.' }[how]; if (screen === 'tell') show(); };
    const words = told; told = '';
    return page('tell', { bellSpace: false, top: [backTo(), tag()],
      body: [title('Tell us'), h('p', {}, 'Say it how you like. Send opens your phone’s Share list, so you choose who gets it.'), box, words && h('p', { role: 'status' }, h('b', {}, words)),
        notes.length > 0 && [h('h2', {}, 'What you have written'), h('ul', { class: 'notes' }, notes.slice().reverse().map(n => h('li', {}, h('p', { class: 'when' }, `${dateText(n.day)}${n.after ? `, ${n.after}` : ''}. ${n.sent ? 'Sent' : 'Not sent yet'}`), h('p', {}, n.words), button('Delete', () => { drop(store, n.at); show(); }, { class: 'quiet', 'aria-label': `Delete the note from ${dateText(n.day)}` }))))]],
      foot: [button('Keep for later', () => { told = add() ? 'Kept on this phone.' : 'Write something first.'; show(); }, { class: 'side' }), button('Send', go2, { class: 'main' })] });
  }
  function settingsScreen() {
    const help = shell.install.help();
    const box = (words, on, set) => h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: on, onchange: e => { set(e.target.checked); show(); } }), h('span', {}, words));
    const choose = (name, value, options, set) => h('div', { class: 'opts stack' }, options.map(([v, t, about]) => h('label', {}, h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => { set(v); show(); } }), h('span', {}, h('b', {}, t), about && h('small', {}, about)))));
    const v = shell.state;
    return page('settings', {
      bellSpace: false, top: [backTo(), tag()],
      body: [title('Settings'),
        h('h2', {}, 'Sound'), choose('sound', voice.level, [['sounds', SOUND.sounds, 'A knock with ten seconds to go, a count of three, then a bell'], ['silent', SOUND.silent, 'Nothing at all. The screen still counts you in']], l => voice.setLevel(l)),
        h('div', { class: 'row' }, button('Hear the count', () => { openSound(); Promise.resolve(voice.sounds?.unlock?.()).then(() => { ['clack', 'clack', 'clacklast', 'bell'].forEach((n, i) => voice.play(n, { wait: i + .05 })); }); }, { disabled: voice.level === 'silent' })),
        h('h2', {}, 'Your music'), choose('kind', store.get('soundKind', 'over'), [['over', 'Beep over my music', 'Your music keeps playing. No beeps if the phone is on silent'], ['silent', 'Beep even on silent', 'You always hear it, but your music stops']], x => { store.set('soundKind', x); soundKind(); }),
        !navigator.audioSession && h('p', {}, 'This browser does not offer the choice, so it decides for itself.'),
        heartBox(true),
        sender?.can && awayBox(),
        h('h2', {}, 'Swings'), box('Someone has shown me how to swing a kettlebell', store.get('swingShown', false), x => store.set('swingShown', x)), h('p', {}, plan.safety[2]),
        h('h2', {}, 'Keep yourself safe'), safety(),
        h('h2', {}, 'Who shows you the moves'), h('p', {}, PEOPLE[store.get('who', 'auto')] ? `${PEOPLE[store.get('who')].name}, every time.` : `Someone who fits the day. Today, ${PEOPLE[whoNow()].name}.`), h('div', { class: 'row' }, button('Choose', openPeople)),
        h('h2', {}, 'Tell us what you think'), h('p', {}, 'What is good, what is not, what is missing.'), h('div', { class: 'row' }, button('Write it down', () => go('tell'))),
        help.needed && [h('h2', {}, 'Put it on your Home Screen'), installHelp(help)],
        h('h2', {}, 'The muscle pictures'), h('p', {}, 'Made for this app from the 3D models of Z-Anatomy and BodyParts3D, © The Database Center for Life Science. We coloured the muscles and left the rest see-through. You may share and change the pictures under the same licence, CC BY-SA 4.0: creativecommons.org/licenses/by-sa/4.0'),
        h('h2', {}, 'This app'), h('p', {}, `${{ ready: 'Works with no signal.', starting: 'Getting ready to work with no signal.', failed: 'Not saved for no signal yet. It keeps trying.', unsupported: 'This browser cannot save it for no signal.', off: 'Working copy: always needs the computer it runs on.' }[v.offline] || ''}${v.version ? ` Version ${v.version}.` : ''}`), !v.app && h('div', { class: 'row' }, button('Look for a new version', async e => { const b = e.target; await shell.updates.check?.(); if (screen === 'settings') put(b, shell.state.update === 'ready' ? 'There is one. Use it from home' : 'You have the newest'); }))],
    });
  }
  let awaySaid = '';
  function awayBox() {
    const a = sender.is, at = a.at && new Date(a.at), key = h('input', { type: 'password', id: 'awaykey', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'The key to your private store', placeholder: 'Paste the key here' }), said = awaySaid; awaySaid = '';
    return h('section', {}, h('h2', {}, 'Your private store'), h('p', {}, 'After each workout your whole record goes to a private place on your own GitHub: workouts, check-ins and notes. Only you, and what you let in, can read it.'),
      a.on ? [h('p', { role: 'status' }, a.busy ? 'Sending now.' : a.behind ? a.wrong || 'Something is waiting to go.' : `Up to date.${at ? ` Last sent ${dateText(dayKey(a.at))}, ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.` : ''}`), h('div', { class: 'row' }, a.behind && !a.busy && button('Send it now', () => { send2(); show(); }), button('Stop sending', () => { sender.stop(); show(); }))]
        : h('form', { class: 'away', onsubmit: async e => { e.preventDefault(); const b = e.target.querySelector('button'), v = key.value; b.disabled = true; put(b, 'Trying it'); awaySaid = await sender.start(v) || 'It works. Your record is there now.'; if (screen === 'settings') show(); } }, key, h('button', { type: 'submit' }, 'Connect')), said && h('p', { role: 'status' }, h('b', {}, said)));
  }
  const offAway = sender?.on(() => { if (['saved', 'settings'].includes(screen) && !document.activeElement?.matches?.('input')) show(); });
  const installHelp = help => [help.warn && h('p', {}, help.warn), h('ol', { class: 'steps' }, help.steps.map(s => h('li', {}, s))), help.can && h('div', { class: 'row' }, button('Add it', () => shell.install.prompt()))];

  /* ---------- the engine speaks, the rest follows ---------- */
  engine.on('*', e => {
    if (ours) return;
    if (['segment', 'item', 'rewind'].includes(e.type)) hold = null;
    if (e.type === 'segment' || e.type === 'back') rested = null;
    if (e.type === 'segment') onMat = e.segment?.block === STRETCH && !e.segment.change;
    if (e.type === 'cue' && e.scope === 'segment' && !e.segment.hold) after.push(() => voice.play('mark'));
    if (e.type === 'back' || e.type === 'rewind') { const had = form && store.find(form.runId); if (had?.open) store.remove(had.id); if (had) form = null; over = null; moment = null; if (e.type === 'back') { const m = engine.state().meta; if (m.repsDone) m.repsDone = m.repsDone.filter(i => i !== e.index); if (m.tapped) delete m.tapped[e.index]; } }      // not finished after all
    if (e.type === 'finish') ending = { late: e.late, ran: 0 };      // settled on 'change', which comes last, once it is known whether he was there
    if (e.type === 'resume') delete engine.state().meta.ranOn;
    if (e.type === 'end') { voice.finish(); shell.session.end(); go('home'); }
    if (e.type === 'catchup') { if (ending) ending.ran = e.away - ending.late; else if (!e.again) message = `Welcome back. The clock kept going for ${awayText(e.away / 1000)}.`; }
    if (e.type === 'change' && tell) { message = tell; tell = ''; frame(); }
    if (e.type === 'change' && ending) { const { ran } = ending; ending = null; if (ran > 120000 && engine.canRewind() && ranOut()) return; voice.finish(); shell.session.end(); finished(); }
    if (['segment', 'item', 'resume', 'back'].includes(e.type) || (e.type === 'pause' && message === leaving?.words)) message = '';
  });
  /* Hangs, planks and carries: they are counted down, but only when told to, and only after it has met the segment. Worked out from
     where the clock is, so it still holds after a reload or a rewind. The second side waits two seconds, or it would sound on top of the swap. */
  let hold = null;
  function holds(s) {
    const c = s.circuit, x = c ? c.items[c.item] : s.segment; if (s.status !== 'running' || !x.cues?.length || !(c || x.hold)) return;
    const ran = (s.segment.seconds * 1000 - s.leftMs) / 1000; if (!hold) hold = { from: c ? ran - c.itemElapsed : 0, told: null };
    const at = ran - hold.from, next = x.cues.find(n => n > at + 0.05), before = x.cues.filter(n => n <= at + 0.05).pop();
    if (next == null || next === hold.told || (before != null && at < before + 2)) return;
    hold.told = next; if (next - at > 3.5) voice.hold(next - at, { swap: next !== x.cues[x.cues.length - 1] });
  }
  /* Getting to the mat, the stretches are chosen again from what he really did: a part he skipped is not stretched for. It waits while he can
     still go back to where he was, as going back would undo it. */
  let onMat = false;
  function stretchFor(s) {
    if (!onMat || engine.canRewind() || !['running', 'paused'].includes(s.status)) return; onMat = false;
    const snap = engine.snapshot(); if (!snap || snap.segments[snap.run.i]?.block !== STRETCH || (x => x?.block === STRETCH && !x.change)(snap.segments[snap.run.i - 1])) return;
    const did = snap.run.rec.map((r, i) => { const x = snap.segments[i]; return x.items ? (r.rounds || r.item ? r.el / 1000 : 0) : r.why === 'skip' && r.el < 10000 ? 0 : x.reps && r.why === 'skip' ? x.seconds : r.el / 1000; });
    const segments = finishWith(snap.segments, join.workOf, { did, from: snap.run.i, holdFor: join.holdFor }), same = x => JSON.stringify(x.map(y => [y.move, y.seconds, y.text])); if (same(segments) === same(snap.segments)) return;
    ours = true; engine.restore({ ...snap, segments }, { go: snap.status === 'running', maxAge: Infinity }); ours = false;
  }
  function frame() {
    stretchFor(engine.state()); const s = engine.state();
    if (moment && now() >= moment.at) { const m = moment; moment = null; m.go(); return; }
    if (screen === 'ready') { const left = readyAt - now(), v = viewOf(s, plan.moves); if (left <= 0) return launch(); if (begun && v) voice.follow({ id: 'ready', kind: 'prep', total: READY / 1000, leftMs: left, running: true, next: { kind: v.kind, move: v.move } }); }
    else if (begun && (s.status === 'running' || s.status === 'paused')) { voice.follow(viewOf(s, plan.moves)); for (const f of after.splice(0)) f(); holds(s); } else after.length = 0;
    if (screen === 'live' || screen === 'ready') { if (!over) paint(); }
    else if (date !== today() && !['finish', 'saved', 'ended', 'pour'].includes(screen)) { atMost = 'full'; if (['home', 'checkin', 'session', 'week', 'day'].includes(screen)) go('home'); else date = today(); }      // midnight, with the page left open
  }
  function resized() {
    if (live) { live.shape = null; if (over) sizeWall(); else paint(); }
    else if (stage && bell) { const el = main.querySelector('.stage'); bell.resize(); if (el) bell.place(stage.full ? { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight } : box(el), { closeUp: stage.closeUp, instant: true }); }
    if (showing) figure?.resize?.(); poke();
  }
  const timer = win.setInterval(frame, 200), seen = () => { if (!away()) { frame(); if (stage) bell?.wake(); poke(); } };
  win.addEventListener('resize', resized); page0.addEventListener('visibilitychange', seen);
  const offShell = shell.on('change', () => { if (screen === 'home') show(); });
  /* The figure takes most of a second to sculpt, so it begins once the first screen is up. Until it is ready the flat drawing stands in. */
  const getFigure = async () => { if (look?.figure && !figure && !gone) { const f = await look.figure({ files: { strength: files.strength, engineMoves: files.engineMoves }, reduced: less(), onWake: poke, who: whoNow() }); if (gone) f.destroy(); else { figure = f; if (live) { poke(); if (engine.state().segment) paint(); } } } return figure; };
  let gone = false; const later = look?.figure && setTimeout(() => getFigure().catch(e => console.warn('No figure', e)), still ? 0 : 900);

  /* ---------- opening: a session the phone closed comes first ---------- */
  const run = store.loadRun(), kept = run?.status === 'finished' && store.find(run.run?.id), back = kept?.open ? engine.restore(run, { maxAge: Infinity }) : session.resumeSaved();      // finished, kept, and still to be saved with its effort
  if (back.reason === 'expired') expired = store.loadRun();
  else if (!back.ok && shell.session.unfinished) shell.session.end();
  warnSaving(); go('home'); if (back.ok && screen === 'live') { message = 'You were part way through this. Tap Carry on when you are ready.'; paint(); }

  return { store, engine, session, voice, shell, join, plan, frame, draw, go, start, pick, openMove, settle, getFigure, marks, markFor, bell, screen: () => screen, scene: () => live?.scene ?? null, wall: () => wall, over: () => over, day: () => join.day(date, { atMost, extra }),
    stop() { gone = true; clearTimeout(later); win.clearInterval(timer); if (raf) win.cancelAnimationFrame(raf); raf = 0; offShell(); offPulse?.(); offCopies?.(); offAway?.(); seeDark.disconnect(); for (const k of ['pointerdown', 'click']) document.removeEventListener(k, wakeSound); page0.removeEventListener('visibilitychange', seen); win.removeEventListener?.('resize', resized); session.detach(); wall?.destroy(); wall = null; bell?.destroy(); figure?.destroy(); voice.destroy?.(); root.replaceChildren(); } };
}
export { COLOUR_WORDS };
