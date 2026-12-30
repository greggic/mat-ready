/* The twelve weeks begin on the day he does his first session, not on a date in a file. Until then today is always the first day, so
   nothing can be missed before he has begun. The days keep their names (Saturday is the big one, Sunday is off, classes fall on their
   own days), so a first week begun part way through is a short one, and its first lifting day is the plan's first.

   The plan's own start is the earliest he can begin. If he waits a week or more the whole plan moves on with him, a week at a time.
   began: a day to use instead, for the tests and the made-up record, which follow the plan as written. */
import * as Coach from '../core/coach.js';
import { createJoin } from '../core/app-bare/join.js';
import { dayKey, addDays } from '../core/engine.js';

const later = (a, b) => a > b ? a : b;

export function joinFrom({ files, store, now, began }) {
  const base = files.plan.start;
  const firstDay = () => began || later(base, store.sessions({ done: true }).filter(e => e.day >= base && e.name !== 'Class').reduce((a, e) => !a || e.day < a ? e.day : a, null) || dayKey(now()));
  const plan = Object.defineProperties({ ...files.plan }, { start: { enumerable: true, get: () => later(base, Coach.mondayOf(firstDay())) }, end: { enumerable: true, get: () => addDays(plan.start, 83) } });
  const join = createJoin({ ...files, plan, store, coach: { ...Coach, newState: s => Coach.newState({ ...s, start: firstDay() }) } });
  /* In a first week begun late the lifting is a day or two on from where the plan has it. That is where he started, not something he owes. */
  const settling = week => { const from = firstDay(); return week.days[0].date < from && from <= week.days[6].date && !week.days.some(d => d.status === 'missed'); };
  return { ...join, plan, firstDay,
    week(date) { const w = join.week(date), from = firstDay(), late = settling(w); return { ...w, days: w.days.filter(d => d.date >= from || d.status === 'done'), why: late && /has not been done yet/.test(w.why) ? 'The week is running as planned.' : w.why }; },
    day(date, options) { const d = join.day(date, options); return /session is still to do/.test(d.why) && settling(join.week(date)) ? { ...d, why: d.why.replace(/^\w+'s session is still to do, so it comes first\. /, '') } : d; } };
}
