/* A made-up record for demo mode. Nobody did these sessions.

     const entries = demoEntries(plan, join, '2027-02-10');        every entry has demo: true

   Nothing here is a typed-in entry. It takes the real plan a day at a time and does each session on core's own engine, coach and record, with a pretend
   clock and a pretend person: some days he is tired, some days he has ten minutes, some days he does not turn up. The same three things in always
   give the same record out. join is only read, for its moves. Its store is never touched.

   TO SHOW IT, give the app a store of its own that lives in memory, and a clock that agrees with the last day:

     const at = () => new Date(2027, 1, 10, 12).getTime();                                       // noon on the last day
     const store = createStore({ storage: pretendStorage(), now: at, key: 'matready-demo' });
     store.importText(demoFile(demoEntries(plan, join, dayKey(at()))));
     const join2 = createJoin({ plan, strength, engineMoves, store });                           // and createEngine({ now: at })

   Put "Demo" on every screen that shows it. Leaving out storage would open the real record, so never do that here. */

import { createEngine, createStore, attach, addDays } from '../core/engine.js';
import { createJoin, kgOf } from '../core/app-bare/join.js';
import { noteLaps, lapsToSave, timesOf } from './facts.js';

/** Somewhere to save that is gone when the page closes. */
export const pretendStorage = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } }; };
/** Entries as a file that store.importText() reads. */
export const demoFile = entries => JSON.stringify({ app: 'mat-ready', v: 1, demo: true, entries });

const seeded = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const STEP = 4000;                                                        // the engine takes a gap of over five seconds for a locked phone

/** upTo is the last day it may train on, '2027-02-10'. That day's session is included. */
export function demoEntries(plan, join, upTo) {
  const last = [upTo, addDays(plan.start, join.weeks * 7 - 1)].sort()[0], random = seeded(20261229), chance = p => random() < p, between = (a, b) => a + random() * (b - a);
  let t = 0; const now = () => t, store = createStore({ storage: pretendStorage(), now, random, key: 'matready-demo' }), engine = createEngine({ now, random });
  const win = { document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }, addEventListener() {}, removeEventListener() {}, setInterval: () => 0, clearInterval() {} };
  const session = attach(engine, store, { win }), him = createJoin({ plan, strength: { moves: [...join.library.values()] }, engineMoves: { moves: [] }, store });
  let laps = []; engine.on('change', () => { laps = noteLaps(laps, engine.state()); });

  for (let date = plan.start, n = 0; date <= last; date = addDays(date, 1), n++) {
    // Drawn every day whether used or not, so one day's luck never changes the next.
    const luck = { off: random(), mood: random(), hour: random(), hard: random(), swap: random() }, fit = n / (join.weeks * 7);      // 0 at the start, 1 at the end
    const [y, m, d] = date.split('-').map(Number); t = new Date(y, m - 1, d, 17, 40 + Math.floor(luck.hour * 100)).getTime();
    if (n > 2 && luck.off < 0.1) continue;                                // he does not turn up
    const tired = luck.mood < 0.09, rushed = luck.mood > 0.94;
    him.saveCheckin(date, { sleep: tired ? 1 : 3, soreness: tired ? 3 : 2, energy: tired ? 2 : 3, flag: 'none', ...(rushed ? { minutes: 10 } : {}) });
    let day = him.day(date); if (!day.segments) continue;
    const up = day.weights.find(w => w.up && kgOf(w.up.load) > kgOf(w.planned)); if (up && luck.swap < 0.5) { him.saveWeight(up.key, up.up.load); day = him.day(date); }

    const pass = seconds => { for (let left = seconds * 1000; left > 0; left -= STEP) { t += Math.min(left, STEP); engine.tick(); } };
    const takes = (x, round) => (x.metres ? x.metres / (3.5 + fit * 0.5) : x.reps ? x.reps * (x.move === 'burpee' ? 4.4 : 2.7) * (x.each ? 2 : 1) : (x.seconds || 30) * (x.sides || 1)) * (1 - fit * 0.15) * (1 + round * 0.05) * between(0.94, 1.08) + 4;
    const cutShort = luck.hard > 0.96;                                    // stops after the main work, before the mat
    laps = []; engine.load({ segments: day.segments }, day.about); engine.start();
    while (engine.state().status === 'running') {
      const s = engine.state(), seg = s.segment, at = s.index;
      if (cutShort && seg.kind === 'cool' && at > 0) { engine.finish(); break; }
      if (s.circuit) { pass(takes(s.circuit.items[s.circuit.item], s.circuit.rounds)); if (engine.state().index === at) engine.next(); }
      else if (seg.kind === 'rest' && seg.seconds >= 60 && chance(0.15)) { pass(seg.seconds * between(0.6, 0.9)); engine.next(); }      // ready early
      else pass(s.leftMs / 1000);
    }

    const result = engine.result(), rows = him.rows(result, engine.state().segments);
    for (const r of rows) if (r.did > 3 && !r.light && chance(0.06)) r.did -= r.unit === 'reps' ? 1 : 5;                                  // a rep or a few seconds short
    const wanted = day.about.planned.effort, effort = Math.max(1, Math.min(10, wanted + (luck.hard < 0.25 ? -1 : luck.hard > 0.8 ? 1 : 0)));
    t += 45000;
    const { saved } = session.log({ ...him.logExtra(day.about, result, rows, { effort }), laps: lapsToSave(laps, result), times: timesOf(result, engine.state().segments, rows) });
    if (!saved) throw new Error(`The demo could not log ${date}.`);
    for (const x of day.tests) {
      if (!result.segments.some((r, i) => day.segments[i].test === x.id && r.seconds >= 10)) continue;
      const timed = result.circuits.find(c => day.segments[c.index].test === x.id), before = store.tests(x.id).pop()?.value, better = x.better === 'lower' ? -1 : 1;
      const lift = x.unit === 'kg' && day.weights.find(w => w.move === x.move), first = x.week1 ? x.week1 + 1 : x.cap ? Math.round(x.cap * 0.45) : { reps: 9, 'beats in 15 sec': 34 }[x.unit];
      const value = timed ? timed.time : lift ? kgOf(lift.load) : before == null ? first : Math.min(x.cap || Infinity, before + better * Math.round(between(0.6, x.unit === 'sec' ? 6 : 2.4)));
      if (value) him.logTest(x.id, value, date);
    }
    him.settle(day.about);
  }
  session.detach();
  return store.entries().map(e => ({ ...e, demo: true }));
}
