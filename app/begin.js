/* The twelve weeks begin on the day he does his first session, whatever day of the week that is, and run in order from there: day two is
   the plan's second day, every seventh day is off, and nothing is skipped. Until he has done one, today is always day one, so nothing can
   be missed before he has begun. Classes still fall on their real days.

   The plan's own start is the earliest he can begin.
   began: a day to use instead, for the tests and the made-up record, which follow the plan as written. */
import * as Coach from '../core/coach.js';
import { createJoin } from '../core/app-bare/join.js';
import { dayKey, addDays, daysBetween } from '../core/engine.js';
import { finishWith } from './stretch.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], later = (a, b) => a > b ? a : b;
const calendarDay = d => ((daysBetween('2024-01-01', d) % 7) + 7) % 7;      // 1 January 2024 was a Monday

export function joinFrom({ files, store, now, began }) {
  const base = files.plan.start;
  const firstDay = () => began || later(base, store.sessions({ done: true }).filter(e => e.day >= base && e.name !== 'Class').reduce((a, e) => !a || e.day < a ? e.day : a, null) || dayKey(now()));
  const plan = Object.defineProperties({ ...files.plan }, { start: { enumerable: true, get: firstDay }, end: { enumerable: true, get: () => addDays(plan.start, 83) } });
  const join = createJoin({ ...files, plan, store, coach: { ...Coach, newState: s => Coach.newState({ ...s, weekStart: calendarDay(s.start) }) } });
  /* The plan is written with Monday as its first day and Saturday as its big one. Its own words are put into his days. The coach's are already in them. */
  const mine = words => { const by = calendarDay(firstDay()); return !by || !words ? words : words.replace(/\b(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day/g, d => DAYS[(DAYS.indexOf(d) + by) % 7]); };
  /* Which muscles a move works, for the stretches at the end. The plan has the last word on the main ones, as it does in facts.js */
  const workOf = id => { const m = join.drawing(id).move, main = plan.moves[id]?.muscles || m?.muscles?.primary || []; return main.length ? { name: join.name(id), main, help: (m?.muscles?.secondary || []).filter(x => !main.includes(x)), strength: m?.type === 'strength' } : null; };
  return { ...join, plan, firstDay, workOf,
    day(date, options) {
      const d = join.day(date, options);
      return { ...d, segments: d.segments && finishWith(d.segments, workOf), why: d.why.replace(/^\w+'s session is still to do, so it comes first\./, mine), notes: d.notes.map(n => /is the hard one\.$/.test(n) ? mine(n) : n), session: d.session && { ...d.session, why: mine(d.session.why) } };
    } };
}
