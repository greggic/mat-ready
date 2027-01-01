/* The twelve weeks begin on the day he does his first session, whatever day of the week that is, and run in order from there: day two is
   the plan's second day, every seventh day is off, and nothing is skipped. Until he has done one, today is always day one, so nothing can
   be missed before he has begun. Classes still fall on their real days.

   The plan's own start is the earliest he can begin.
   began: a day to use instead, for the tests and the made-up record, which follow the plan as written. */
import * as Coach from '../core/coach.js';
import { createJoin } from '../core/app-bare/join.js';
import { dayKey, addDays, daysBetween } from '../core/engine.js';
import { finishWith, HOLD, HOLDS } from './stretch.js';
import { withGaps, total } from './change.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], later = (a, b) => a > b ? a : b;
const calendarDay = d => ((daysBetween('2024-01-01', d) % 7) + 7) % 7;      // 1 January 2024 was a Monday

export function joinFrom({ files, store, now, began }) {
  const base = files.plan.start;
  const firstDay = () => began || later(base, store.sessions({ done: true }).filter(e => e.day >= base && e.coach?.id !== 'class').reduce((a, e) => !a || e.day < a ? e.day : a, null) || dayKey(now()));
  const plan = Object.defineProperties({ ...files.plan }, { start: { enumerable: true, get: firstDay }, end: { enumerable: true, get: () => addDays(plan.start, 83) } });
  const join = createJoin({ ...files, plan, store, coach: { ...Coach, newState: s => Coach.newState({ ...s, weekStart: calendarDay(s.start) }) } });
  /* The plan is written with Monday as its first day and Saturday as its big one. Its own words are put into his days. The coach's are already in them. */
  const mine = words => { const by = calendarDay(firstDay()); return !by || !words ? words : words.replace(/\b(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day/g, d => DAYS[(DAYS.indexOf(d) + by) % 7]); };
  /* Which muscles a move works, for the stretches at the end. The plan has the last word on the main ones, as it does in facts.js */
  const workOf = id => { const m = join.drawing(id).move, main = plan.moves[id]?.muscles || m?.muscles?.primary || []; return main.length ? { name: join.name(id), main, help: (m?.muscles?.secondary || []).filter(x => !main.includes(x)), strength: m?.type === 'strength' } : null; };
  /* How long he likes a stretch held, once he has said one was too long or too short */
  const holdFor = id => { const s = store.get('holds', {})?.[id]; return HOLDS.includes(s) ? s : HOLD; };
  /** The steps he is really given: time to move between them, and stretches for what they work. limit: the most seconds he has, if there is a most */
  function ready(segs, limit = Infinity) {
    const at = segs.findIndex(s => s.kind === 'cool'), mat = at < 1 ? [] : segs.slice(at), plain = at < 1 ? segs : segs.slice(0, at);
    const made = inside => { const work = withGaps(mat.length ? [...plain, mat[0]] : plain, { inside }); if (mat.length) work.pop(); const all = [...work, ...mat], out = finishWith(all, workOf, { holdFor, spare: total(work) - total(plain) }); return out === all ? [...work, ...withGaps(mat, { inside })] : out; };
    const out = made(false); return total(out) <= Math.max(limit, 0) ? out : made(true);
  }
  const timed = d => { const minutes = Math.round(total(d.segments) / 60); return { ...d, minutes }; };      // about.planned keeps the plan's own minutes: the marks go by them
  const said = s => s && { ...s, why: mine(s.why) };
  return { ...join, plan, firstDay, workOf, holdFor,
    day(date, options) {
      const d = join.day(date, options), mins = d.state.checkins[date]?.minutes, out = { ...d, why: d.why.replace(/^\w+'s session is still to do, so it comes first\./, mine), notes: d.notes.map(n => /is the hard one\.$/.test(n) ? mine(n) : n), session: said(d.session) };
      return d.segments ? timed({ ...out, segments: ready(d.segments, d.version === 'min' ? total(d.segments) : mins ? mins * 60 : Infinity) }) : out;
    },
    /** A day still to come, as it stands now: x is one of join.week(date).days. null if there is nothing to do at home. anyway: what the plan had under a day of BJJ */
    preview(x, date, anyway = false) { const d = x.session && x.session.type !== 'off' && (x.status !== 'class' || anyway) ? join.preview(x.session, date) : null; return d && timed({ ...d, date: x.date, session: said(d.session), segments: ready(d.segments) }); },
  };
}
