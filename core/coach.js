/* coach.js: the part that adapts training. Plain ES module: no libraries, no page, no storage, no network, no clock.
 *
 * How it thinks, in four lines:
 *   1. Every day starts as the full session. Each rule can only take something away, never add.
 *   2. The lowest limit any rule sets is today's version: full > eased > min (10 minutes) > rest.
 *   3. Weights go up only on a full day, after a good check-in, once the log shows it has been earned.
 *   4. Every answer carries one plain sentence saying why, the rule's id, and where the rule comes from.
 *
 * Everything is worked out from the log each time, so correcting an old entry corrects the advice:
 * log the same date and session id again and it replaces the first, or use removeSession.
 * State is plain JSON. Functions never change what you pass in. Dates are 'YYYY-MM-DD'. Monday is day 0.
 *
 *   let s = newState({ start: '2026-12-28' });
 *   s = checkIn(s, '2026-12-28', { sleep: 3, soreness: 2, energy: 3 });
 *   const t = today(s, '2026-12-28');           // t.version, t.why, t.loads, t.pull, t.week ...
 *   s = logSession(s, { ...entryFor(t), effort: 7, moves: { goblet: { kg: 16, v: 0, reps: [8, 8, 8] } } });
 *   afterSession(s, '2026-12-28');              // what each move does next time, and why
 *
 * It does not diagnose, treat or clear anyone for exercise. Evidence and judgement calls: research/coach.md
 */

/* ---------- words the page needs ---------- */

export const CHECKIN = [
  { id: 'sleep', ask: 'Sleep', options: ['6 hours or less', 'Bit short', 'Good'] },
  { id: 'soreness', ask: 'Body', options: ['Hurts to move', 'Bit stiff', 'Fresh'] },
  { id: 'energy', ask: 'Energy', options: ['Flat', 'All right', 'Good'] },
]; // answers are 1, 2, 3 in that order: 1 is always the poor one

export const FLAGS = [
  { id: 'none', label: 'Nothing else' },
  { id: 'pain', label: 'A sharp or joint pain' },
  { id: 'ill', label: 'Ill' },
  { id: 'warning', label: 'Chest pain, dizziness or unusual breathlessness' },
];

export const VERSIONS = {
  full: { rank: 3, label: 'Full session' },
  eased: { rank: 2, label: 'Eased session' },
  min: { rank: 1, label: '10 minute minimum' },
  rest: { rank: 0, label: 'Rest' },
};

/** For the safety section. The first is one quiet note there: it never holds a session back and is never repeated on the day. */
export const SAFETY = [
  'Check with your GP if anything about your health changes, or if you track your blood pressure and it climbs.',
  'Breathe out on the effort. Never hold your breath through a rep.',
  'Stop and get checked for chest pain, dizziness or unusual breathlessness.',
  'New to swings? Deadlift instead until you have been shown how.',
];

/* ---------- where the rules come from (detail in research/coach.md) ---------- */

export const SOURCES = {
  acsm2009: { t: 'ACSM position stand: progression models in resistance training, 2009', u: 'https://pubmed.ncbi.nlm.nih.gov/19204579/' },
  acsm2026: { t: 'ACSM position stand: resistance training prescription, 2026', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823' },
  cmo2019: { t: "UK Chief Medical Officers' physical activity guidelines, 2019", u: 'https://www.gov.uk/government/publications/physical-activity-guidelines-uk-chief-medical-officers-report' },
  saw2016: { t: 'Saw and others: self-reported measures of training response, 2016', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4789708' },
  craven2022: { t: 'Craven and others: acute sleep loss and performance, 2022', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9584849/' },
  cheung2003: { t: 'Cheung and others: delayed onset muscle soreness, 2003', u: 'https://pubmed.ncbi.nlm.nih.gov/12617692/' },
  foster2001: { t: 'Foster and others: session effort as a training measure, 2001 (reviewed 2017)', u: 'https://www.frontiersin.org/articles/10.3389/fnins.2017.00612/full' },
  meeusen2013: { t: 'ECSS and ACSM consensus on overtraining, 2013', u: 'https://pubmed.ncbi.nlm.nih.gov/23247672/' },
  bell2023: { t: 'Bell and others: coaches\' consensus on easy weeks, 2023', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10511399/' },
  spiering2021: { t: 'Spiering and others: least training that keeps performance, 2021', u: 'https://pubmed.ncbi.nlm.nih.gov/33629972' },
  bosquet2013: { t: 'Bosquet and others: stopping training, 2013', u: 'https://doi.org/10.1111/sms.12047' },
  bhf: { t: 'British Heart Foundation: when to stop exercising', u: 'https://www.bhf.org.uk/informationsupport/heart-matters-magazine/activity/exercising-with-a-heart-condition/exercising-with-angina' },
  bpuk: { t: 'Blood Pressure UK: being active', u: 'https://bloodpressureuk.org/BloodPressureandyou/Yourlifestyle/Beingactive' },
  judgement: { t: 'Our own judgement: no study sets this number', u: null },
};

/* ---------- small helpers ---------- */

const TOO_HARD = 9; // 9 or 10 out of 10 is close to the limit
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ms = d => Date.parse(d + 'T00:00:00Z');
export const isDate = d => typeof d === 'string' && ISO.test(d) && !Number.isNaN(ms(d)) && new Date(ms(d)).toISOString().slice(0, 10) === d;
export const addDays = (d, n) => new Date(ms(d) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);
/* His weeks run from the day he began. weekStart is that day of the week, 0 for Monday, and is kept in the state: every state made puts it in force.
   weekday() is then a day's place in his week, and mondayOf() the first day of it. onCalendar() is the real day of the week, Monday 0. */
let weekStart = 0;
const onCalendar = d => (new Date(ms(d)).getUTCDay() + 6) % 7, dayName = i => DAYS[(i + weekStart) % 7];
export const weekday = d => (onCalendar(d) - weekStart + 7) % 7;
export const mondayOf = d => addDays(d, -weekday(d));
/** Today on this phone's own clock: dateOf(new Date()). Don't use toISOString, which is a day out late at night in summer. */
export const dateOf = t => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
const need = d => { if (!isDate(d)) throw new TypeError(`Expected a date like 2026-12-28, got ${JSON.stringify(d)}`); return d; };
const num = (x, lo, hi) => { const n = typeof x === 'string' && x.trim() ? Number(x) : x; return typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const sum = a => a.reduce((x, y) => x + y, 0);
const kgText = k => `${k}kg`;
const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
const least = (a, b) => (VERSIONS[a].rank <= VERSIONS[b].rank ? a : b);

/* ---------- the moves and how each one gets harder ---------- */
/* The last set is open: go past the target if it's there, and stop with the number left that `today` gives as `leave`.
 * lo to hi: the rep range (seconds for the carry; each side for one-arm moves). jump: the biggest step in weight taken
 * directly. 0.16 is what the usual rep estimate allows: 12 reps with 2 left becomes about 8 with 16% more. Squats, swings and
 * deadlifts get 0.34 because the body is most of what moves, so a bigger bell is a small change to the whole load.
 * ladder: harder ways to do the same weight, used when the next bell is too big a step.
 * For body: true moves the ladder IS the progression, and startV says where to begin. */

export const MOVES = {
  goblet: { name: 'Goblet squat', start: 16, sets: 3, lo: 8, hi: 12, jump: 0.34, ladder: ['3 seconds down', '2 second pause at the bottom', 'one and a half reps'] },
  deadlift: { name: 'Kettlebell deadlift', start: 24, sets: 3, lo: 8, hi: 15, jump: 0.34, ladder: ['3 seconds down', 'one foot half a step back', 'one leg, light fingertip support'] },
  swing: { name: 'Kettlebell swing', start: 16, sets: 5, lo: 10, hi: 15, jump: 0.34, ladder: ['one hand, swap halfway'] },
  rowkb: { name: 'One-arm row', start: 12, sets: 3, lo: 8, hi: 12, jump: 0.16, dumbbell: true, ladder: ['2 second hold at the top', '3 seconds down'] },
  tgu: { name: 'Turkish get-up', start: 8, sets: 3, lo: 1, hi: 5, jump: 0.16, over: 1, ladder: ['3 second pause at every stage'] },
  carry: { name: 'One-sided carry', start: 20, sets: 3, lo: 30, hi: 45, unit: 'sec', step: 5, jump: 0.25, ladder: ['slow, short steps'] },
  press: { name: 'Press-up', body: true, startV: 1, sets: 3, lo: 6, hi: 15, ladder: ['with hands on the bench', 'on the floor', 'with 3 seconds down', 'with feet on the bench', 'with feet up and 3 seconds down'] },
};

/* The week the current app already uses. Pass your own `week` to newState: any seven-day plan in this shape works.
 * The same id may appear twice in a week. priority: 1 matters most. Only strength is moved after a missed day; the rest is let go. */
export const DEFAULT_WEEK = [
  { day: 0, id: 'strength-a', name: 'Strength A', kind: 'strength', hard: true, priority: 1, minutes: 45, pull: true, moves: ['goblet', 'swing', 'press', 'carry'] },
  { day: 1, id: 'steady', name: 'Steady engine', kind: 'engine', hard: false, priority: 4, minutes: 30, moves: [] },
  { day: 2, id: 'strength-b', name: 'Strength B', kind: 'strength', hard: true, priority: 2, minutes: 45, pull: true, moves: ['tgu', 'rowkb', 'swing'] },
  { day: 3, id: 'mobility', name: 'Easy spin and mobility', kind: 'mobility', hard: false, priority: 6, minutes: 25, moves: [] },
  { day: 4, id: 'intervals', name: 'Intervals', kind: 'engine', hard: true, priority: 5, minutes: 35, moves: [], rounds: { start: 3, max: 5 } },
  { day: 5, id: 'long-mixed', name: 'Long mixed session', kind: 'engine', hard: true, priority: 3, minutes: 45, moves: [] },
];

/* ---------- state ---------- */

const cleanWeek = w => {
  if (!Array.isArray(w)) return DEFAULT_WEEK;
  const seen = new Set();
  const out = w.filter(x => x && Number.isInteger(x.day) && x.day >= 0 && x.day <= 6 && x.id && !seen.has(x.day) && seen.add(x.day))
    .map(x => {
      const text = (a, b) => (typeof a === 'string' && a ? a : b), from = num(x.rounds?.start, 1, 200), most = num(x.rounds?.max, 1, 200), id = String(x.id);
      return { ...x, id, name: text(x.name, id), kind: text(x.kind, 'engine'), hard: x.hard === true, priority: num(x.priority, 0, 99) ?? 9, minutes: num(x.minutes, 1, 600) ?? 30,
        moves: (Array.isArray(x.moves) ? x.moves : []).filter(m => typeof m === 'string'), rounds: from && most && from <= most ? { start: from, max: most } : null };
    }).sort((a, b) => a.day - b.day);
  return out.length ? out : DEFAULT_WEEK;
};
const sizesOf = a => [...new Set((Array.isArray(a) ? a : []).map(x => num(x, 0.5, 200)).filter(Boolean))].sort((x, y) => x - y);
const cleanCheck = c => {
  if (!c || typeof c !== 'object') return null;
  const o = {};
  for (const q of CHECKIN) { const n = num(c[q.id], 1, 3); if (Number.isInteger(n)) o[q.id] = n; }
  if (FLAGS.some(f => f.id === c.flag)) o.flag = c.flag;
  const m = num(c.minutes, 1, 600); if (m) o.minutes = m;
  if (Array.isArray(c.avoid)) o.avoid = c.avoid.filter(x => typeof x === 'string');
  return Object.keys(o).length ? o : null;
};
const cleanMove = m => { // keep what can be read; a bad field falls back to the usual one
  const o = {};
  for (const [k, x] of Object.entries(m && typeof m === 'object' && !Array.isArray(m) ? m : {})) {
    if (['start', 'sets', 'lo', 'hi', 'jump', 'step', 'over', 'startV'].includes(k)) { const n = num(x, 0, 1000); if (n || (n === 0 && k === 'startV')) o[k] = n; }
    else if (k === 'ladder') { if (Array.isArray(x)) o.ladder = x.filter(y => typeof y === 'string' && y); }
    else if (['name', 'unit'].includes(k)) { if (typeof x === 'string' && x) o[k] = x; }
    else if (['body', 'dumbbell', 'once'].includes(k)) o[k] = x === true;   // once: one good session earns the next step, not two
  }
  return o;
};
const cleanReps = r => (Array.isArray(r) ? r : []).map(x => num(x, 0, 1000)).filter(x => x !== null);
const cleanEntry = e => {
  if (!e || !isDate(e.date)) return null;
  const moves = {};
  for (const [id, m] of Object.entries(e.moves && typeof e.moves === 'object' ? e.moves : {})) {
    const reps = cleanReps(m?.reps); if (!reps.length) continue;
    moves[id] = { kg: num(m.kg, 0, 200), v: Number.isInteger(m.v) && m.v >= 0 ? m.v : 0, reps, ...(num(m.effort, 1, 10) ? { effort: num(m.effort, 1, 10) } : {}) };
  }
  const reps = cleanReps(e.pull?.reps);
  return {
    date: e.date, id: typeof e.id === 'string' ? e.id : 'extra', kind: e.kind || 'engine', hard: !!e.hard,
    version: ['full', 'eased', 'min'].includes(e.version) ? e.version : 'full',
    minutes: num(e.minutes, 1, 600), effort: num(e.effort, 1, 10), rounds: num(e.rounds, 0, 200), back: !!e.back, moves,
    ...(reps.length ? { pull: { reps, target: num(e.pull.target, 0, 200) ?? sum(reps) } } : {}),
  };
};

// One entry for each session on each day. 'extra' covers anything, so only an identical one counts as the same.
const sameEntry = (a, b) => a.date === b.date && a.id === b.id && (a.id !== 'extra' || JSON.stringify(a) === JSON.stringify(b));
const putEntry = (log, e) => { const rest = log.filter(x => !sameEntry(x, e)), i = rest.findIndex(x => x.date > e.date), at = i < 0 ? rest.length : i; return [...rest.slice(0, at), e, ...rest.slice(at)]; };

/** Make a state, or tidy one read back from storage: anything unreadable is dropped, nothing throws. */
export function newState(o = {}) {
  o = o && typeof o === 'object' ? o : {};
  const kb = sizesOf(o.kit?.kettlebells);
  const checkins = {};
  for (const [d, c] of Object.entries(o.checkins && typeof o.checkins === 'object' ? o.checkins : {})) { const k = cleanCheck(c); if (isDate(d) && k) checkins[d] = k; }
  return {
    v: 1,
    weekStart: (weekStart = Number.isInteger(o.weekStart) && o.weekStart > 0 && o.weekStart < 7 ? o.weekStart : 0),
    start: isDate(o.start) ? o.start : '2026-12-28',
    profile: {
      swingShown: o.profile?.swingShown === true,
      pullMax: num(o.profile?.pullMax, 0, 60) ?? 3,
    },
    kit: { kettlebells: kb.length ? kb : [2, 4, 6, 8, 10, 12, 16, 20, 24], dumbbells: sizesOf(o.kit?.dumbbells) }, // dumbbells in kg
    classes: { from: isDate(o.classes?.from) ? o.classes.from : null, days: [...new Set(Array.isArray(o.classes?.days) ? o.classes.days : [])].filter(d => Number.isInteger(d) && d >= 0 && d <= 6) },
    week: cleanWeek(o.week),
    moves: Object.fromEntries(Object.entries(o.moves && typeof o.moves === 'object' ? o.moves : {}).map(([id, m]) => [id, cleanMove(m)])), // extra or changed moves, same shape as MOVES
    checkins,
    log: (Array.isArray(o.log) ? o.log : []).map(cleanEntry).filter(Boolean).reduce(putEntry, []),
    tests: (Array.isArray(o.tests) ? o.tests : []).filter(t => t && isDate(t.date) && num(t.max, 0, 60) !== null).map(t => ({ date: t.date, max: Math.floor(num(t.max, 0, 60)) })).sort((a, b) => (a.date < b.date ? -1 : 1)),
    hold: isDate(o.hold) ? o.hold : null,
    fixed: o.fixed === true, // he has set this week's days himself, so nothing in it is moved for him
  };
}

/** Save today's check-in. Answers left out keep what he said earlier that day, so adding the time he has never wipes a poor answer;
 *  send flag 'none' or minutes null to take those back, or null for the whole check-in to clear it. A warning sign puts training on hold until clearHold is called. */
export function checkIn(state, date, answers) {
  need(date);
  const c = cleanCheck(answers && typeof answers === 'object' ? { ...state.checkins[date], ...answers } : null);
  const { [date]: _, ...others } = state.checkins;
  return { ...state, checkins: c ? { ...others, [date]: c } : others, hold: c?.flag === 'warning' ? date : state.hold };
}
/** Only call this when he has said he has been checked and told he can train. */
export const clearHold = state => ({ ...state, hold: null });
/** Save a session. The same date and id again replaces what was there, so a double tap or a correction never counts twice. */
export const logSession = (state, entry) => { need(entry?.date); return { ...state, log: putEntry(state.log, cleanEntry(entry)) }; };
/** Take a session out of the log. */
export const removeSession = (state, date, id) => { need(date); return { ...state, log: state.log.filter(e => !(e.date === date && e.id === id)) }; };
export const logPullTest = (state, date, max) => { need(date); return newState({ ...state, tests: [...state.tests.filter(t => t.date !== date), { date, max }] }); };

const moveOf = (state, id) => { const m = { ...MOVES[id], ...state.moves?.[id] }; return m.name ? { jump: 0.25, sets: 3, lo: 8, hi: 12, start: 0, ...m, ladder: Array.isArray(m.ladder) ? m.ladder : [] } : null; };
/** Moves named in the week that the coach has no numbers for. Should be empty: pass the missing ones as `moves`. */
export const unknownMoves = state => [...new Set(state.week.flatMap(w => w.moves))].filter(id => !moveOf(state, id));
const before = (state, date) => state.log.filter(e => e.date < date);
const trained = e => e.version !== 'min' && (e.minutes === null || e.minutes >= 15); // ten minutes keeps the habit but is not a training day

/** Coming back: after 14 days without a training day, or 28 without this kind of work, the first two times are lighter and
 *  what was earned before the break no longer counts. `from` is the first day back, `n` how many times it has been done since. */
function comeback(state, date, did) {
  const past = before(state, date).filter(e => e.version !== 'min'), mine = past.filter(did), dates = a => [...new Set(a.map(e => e.date))];
  const latest = (ds, off) => { const all = [...ds, date]; for (let i = all.length - 1; i > 0; i--) if (daysBetween(all[i - 1], all[i]) - 1 >= off) return all[i]; return null; };
  const from = [latest(dates(past.filter(trained)), 14), latest(dates(mine), 28)].filter(Boolean).sort().pop() || null;
  const n = from ? dates(mine).filter(d => d >= from).length : 0;
  return { from, n, active: !!from && n < 2 };
}

/* ---------- readiness: count the poor answers ---------- */

export function readiness(c) {
  const given = CHECKIN.filter(q => c?.[q.id]);
  const poor = given.filter(q => c[q.id] === 1).map(q => q.id);
  return { complete: given.length === 3, poor, level: !given.length ? 'unknown' : poor.length >= 2 ? 'low' : poor.length ? 'mixed' : 'good' };
}
const POOR = { sleep: 'You slept badly', soreness: 'You are sore', energy: 'You are low on energy' };

/* ---------- where he is in the block ---------- */

/** Three weeks that happened, then an easier one. Quiet weeks don't count, and an empty week counts as the easy one. */
export function weekInfo(state, date) {
  need(date);
  const effort = [7, 8, 8];
  let done = 0, lastEasy = false, hot = false;
  const now = mondayOf(date);
  for (let m = mondayOf(state.start); m < now; m = addDays(m, 7)) {
    const wk = state.log.filter(e => e.date >= m && e.date <= addDays(m, 6));
    const n = wk.filter(trained).length, easy = !lastEasy && (done >= 3 || hot);
    hot = wk.filter(e => e.effort >= TOO_HARD).length >= 3;
    if (easy || n === 0) done = 0; else if (n >= 3) done++;
    lastEasy = easy;
  }
  const easy = !lastEasy && (done >= 3 || hot);
  return { type: easy ? 'easy' : 'build', early: easy && done < 3, blockWeek: easy ? 4 : Math.min(done, 2) + 1, effort: easy ? 6 : effort[Math.min(done, 2)] };
}

/* ---------- missed days and class days: rearrange, never pile up ---------- */

const inClasses = (state, d) => !!state.classes.from && d >= state.classes.from && state.classes.days.includes(onCalendar(d));

/** The week around `date`. Missed strength takes the place of something that matters less. Nothing is doubled up. */
export const arrangeWeek = (state, date) => { const w = arrange(state, need(date), {}); return { ...w, days: w.days.map(({ src, ...d }) => d) }; };

/** The coach itself said rest that day, so a session not done then was not missed. */
function toldToRest(state, d) {
  const c = state.checkins[d], past = before(state, d);
  return ['ill', 'warning'].includes(c?.flag) || (!!state.hold && state.hold <= d) || readiness(c).poor.length === 3 || !state.fixed && run(d, q => past.some(e => e.date === q && trained(e))) >= 6;
}

function arrange(state, date, memo) {
  weekStart = state.weekStart || 0;
  const mon = mondayOf(date), changes = [], dropped = [];
  // What the coach was asking for on a day that has gone, worked out from the log as it stood that morning.
  const asOf = d => (memo[d] ||= arrange({ ...state, log: before(state, d) }, d, memo).days[weekday(d)]);
  const days = DAYS.map((_, i) => {
    const name = dayName(i), d = addDays(mon, i), plan = state.week.find(x => x.day === i) || null, logged = state.log.filter(e => e.date === d);
    const cls = inClasses(state, d);
    const status = logged.length ? 'done' : d < date ? (d < state.start || (!plan && !cls) || !['planned', 'class'].includes(asOf(d).status) || toldToRest(state, d) ? 'off' : 'missed') : cls ? 'class' : plan ? 'planned' : 'off';
    return { date: d, day: i, name, status, plan, isClass: cls, session: cls ? { id: 'class', name: 'Jiu-jitsu class', kind: 'class', hard: true, priority: 0, minutes: 60, moves: [] } : plan, src: i, logged };
  });
  // Each logged session ticks off one planned one: its own day first, then the earliest with that id. So an id can repeat.
  const ticked = new Set(), loose = [];
  for (const d of days) for (const e of d.logged) if (d.plan && !d.isClass && e.id === d.plan.id && !ticked.has(d.day)) ticked.add(d.day); else loose.push(e);
  for (const e of loose) { const d = days.find(x => x.plan?.id === e.id && !ticked.has(x.day) && x.date >= state.start); if (d) ticked.add(d.day); }
  // A session already done on another day this week is not asked for twice.
  for (const d of days) if (d.status === 'planned' && ticked.has(d.day)) { d.status = 'off'; d.session = null; }

  if (state.fixed) return { monday: mon, days: days.map(({ logged, plan, ...d }) => ({ ...d, isToday: d.date === date, did: logged.map(e => e.id) })), changes, dropped, why: '' };

  const hardOn = d => (d.logged.length ? d.logged.some(e => e.hard) : ['planned', 'class'].includes(d.status) && !!d.session?.hard);
  const strengthOn = d => (d.logged.length ? d.logged.some(e => e.kind === 'strength') : d.status === 'planned' && d.session?.kind === 'strength');
  const before2 = [-2, -1].map(i => state.log.filter(e => e.date === addDays(mon, i)));
  // Why a planned session has no day: a class has it, the coach cleared it, he was told to rest, or it was missed.
  const reason = d => {
    if (d.date < date) for (const x of [...days].reverse()) if (x.date < date && !x.logged.length && asOf(x.date).status === 'planned' && asOf(x.date).src === d.day) return { name: x.name, because: toldToRest(state, x.date) ? 'rest' : 'missed' };
    return { name: d.name, because: d.isClass ? 'class' : d.plan.kind === 'strength' ? 'crowded' : 'room' };
  };
  const homeless = days.filter(d => d.plan && !ticked.has(d.day) && d.date >= state.start && (d.isClass || (d.date < date && !d.logged.length))).map(d => ({ day: d.day, plan: d.plan, ...reason(d) })).sort((a, b) => a.plan.priority - b.plan.priority);
  // Classes count as hard days, so in a class week the strength still to come may move too, to keep hard days apart.
  const seated = days.some(d => d.isClass) ? days.filter(d => d.status === 'planned' && d.session.kind === 'strength').map(d => ({ day: d.day, name: d.name, plan: d.session, own: d, because: 'crowded' })) : [];
  for (const x of seated) x.own.session = null;
  // Try every way to seat the strength sessions in the days left. Best: most strength kept, then least else lost, then fewest moves.
  const strengthLeft = [...homeless.filter(h => h.plan.kind === 'strength'), ...seated].sort((a, b) => a.plan.priority - b.plan.priority), open = days.filter(d => d.status === 'planned');
  const cost = d => (d.session ? 10 - Math.min(9, d.session.priority) : 0);
  const crowded = days.some(d => d.isClass);
  let best = { kept: -1, lost: 0, seats: [], cut: [] };
  const seat = (k, seats) => {
    if (k === strengthLeft.length) {
      if (!seats.length && !crowded) return; // nothing to move: leave the plan exactly as written
      const at = d => seats.find(x => x.slot === d), hard = d => (at(d) ? at(d).s.hard : hardOn(d));
      const str = [...before2.map(l => l.some(e => e.kind === 'strength')), ...days.map(d => (at(d) ? true : strengthOn(d)))];
      if (seats.some(x => str[x.slot.day + 1] || str[x.slot.day + 3])) return; // strength needs a day between
      const h = [...before2.map(l => l.some(e => e.hard)), ...days.map(hard)], cut = [];
      for (let n = 0; n + 2 < h.length; n++) while (h[n] && h[n + 1] && h[n + 2]) { // never three hard days running: the least important one goes
        const give = [n, n + 1, n + 2].map(q => days[q - 2]).filter(d => d && open.includes(d) && !at(d) && d.session?.hard && h[d.day + 2]).sort((a, b) => b.session.priority - a.session.priority)[0];
        if (!give) { if (seats.some(x => x.slot.day + 2 >= n && x.slot.day + 2 <= n + 2)) return; break; }
        if (give.session.kind === 'strength') return;
        h[give.day + 2] = false; cut.push(give);
      }
      const lost = sum(seats.map(x => cost(x.slot))) + sum(cut.map(cost)) + 0.1 * seats.filter(x => x.h.own !== x.slot).length, kept = sum(seats.map(x => 100 - x.s.priority));
      if (kept > best.kept || (kept === best.kept && lost < best.lost)) best = { kept, lost, seats, cut };
      return;
    }
    const s = strengthLeft[k].plan;
    for (const slot of open) if ((!slot.session || (slot.session.priority > s.priority && slot.session.kind !== 'strength')) && !seats.some(x => x.slot === slot)) seat(k + 1, [...seats, { slot, s, h: strengthLeft[k] }]);
    seat(k + 1, seats);
  };
  seat(0, []);
  for (const { slot, s, h } of best.seats) {
    if (h.own !== slot) { changes.push({ id: s.id, session: s.name, from: h.name, to: slot.name, instead: slot.session?.name || null, because: h.because }); slot.movedFrom = h.name; }
    slot.session = s; slot.src = h.day;
  }
  for (const x of seated) { if (!best.seats.some(y => y.h === x)) dropped.push({ id: x.plan.id, session: x.plan.name, from: x.name, because: 'room' }); if (!x.own.session) x.own.status = 'off'; }
  for (const d of best.cut) { dropped.push({ id: d.session.id, session: d.session.name, from: d.name, because: 'room' }); d.status = 'off'; d.session = null; }
  for (const h of homeless) if (!best.seats.some(x => x.h === h)) dropped.push({ id: h.plan.id, session: h.plan.name, from: h.name, because: h.because });
  const c = changes[0], miss = dropped.filter(x => x.because === 'missed'), bumped = dropped.find(x => x.because === 'class') || (crowded && dropped.find(x => x.because === 'room'));
  const why = c ? `${c.because === 'crowded' ? 'Classes count as hard days' : c.because === 'class' ? `${c.from} is a class day` : c.because === 'rest' ? `You rested on ${c.from}` : `${c.from} didn't happen`}, so ${changes.map((q, i) => `${q.session} ${i ? 'to' : 'moves to'} ${q.to}`).join(' and ')}, and the less important work makes room.`
    : miss.length ? `${miss.length > 1 ? 'Those days are' : `${miss[0].from} is`} gone and nothing is owed, so carry on from here.`
    : bumped ? `Class takes the place of ${lower(bumped.session)} this week, so there is nothing to make up.`
    : dropped.length ? 'Nothing is owed, so carry on from here.' : 'The week is running as planned.';
  return { monday: mon, days: days.map(({ logged, plan, ...d }) => ({ ...d, isToday: d.date === date, did: logged.map(e => e.id) })), changes, dropped, why };
}

/* ---------- today's version: every rule can only lower it ---------- */

function lastGap(state, date) { // the latest run of 7 or more whole days without a training day, and how many since
  const past = before(state, date), ds = [...new Set(past.filter(trained).map(e => e.date))], all = [...ds, date];
  for (let i = all.length - 1; i > 0; i--) {
    const g = daysBetween(all[i - 1], all[i]) - 1;
    if (g >= 7) return { gap: g, since: ds.length - i, short: past.some(e => e.date > all[i - 1] && e.date < all[i]) };
  }
  return { gap: 0, since: ds.length, short: false };
}
const daysOff = g => (g.short ? `It is ${g.gap} days since your last longer session` : `You have had ${g.gap} days off`);
const run = (date, test) => { let n = 0; while (test(addDays(date, -1 - n))) n++; return n; };

/* On a class day the same rules run. `cls` is the reason in words that fit a class: an eased limit means go but keep it light,
 * and a lower one means leave class today. */
const RULE_LIST = [
  { id: 'warning', limit: 'rest', from: ['bhf'], what: 'Chest pain, dizziness or unusual breathlessness: no training until checked.',
    hit: x => x.state.hold && x.state.hold <= x.date, say: () => 'Stop training and get that checked before you do any more.' },
  { id: 'ill', limit: 'rest', from: ['meeusen2013'], what: 'Ill: rest.',
    hit: x => x.c?.flag === 'ill', say: () => 'You are ill, so today is for getting better.' },
  { id: 'trained-today', limit: 'rest', from: ['judgement'], what: 'One session a day.',
    hit: x => x.state.log.some(e => e.date === x.date), say: () => "Today's session is in, so the rest of the day is for recovering." },
  { id: 'not-started', limit: 'rest', from: ['judgement'], what: 'Before the start date there is nothing to do.',
    hit: x => x.date < x.state.start, say: x => `The plan starts on ${dayName(weekday(x.state.start))}, so there is nothing to do yet.` },
  { id: 'class', limit: 'rest', from: ['judgement'], what: 'A class is the session, so nothing is added at home. Every other rule still decides whether to go, go light or leave it.',
    hit: x => x.session?.kind === 'class', say: () => 'BJJ is today\'s session, so there is nothing to add at home.' },
  { id: 'day-off', limit: 'rest', from: ['meeusen2013'], what: 'A planned day off stays off, however good he feels.',
    hit: x => !x.session, say: () => 'Today is a day off, which is when the work turns into strength.' },
  { id: 'six-days', limit: 'rest', from: ['meeusen2013'], what: 'At least one full day off in every seven.',
    hit: x => x.streak >= 6 && !x.state.fixed, cls: () => 'You have trained six days running', say: () => 'You have trained six days running, so today is off.' },
  { id: 'all-poor', limit: 'rest', from: ['saw2016', 'judgement'], what: 'Sleep, body and energy all poor: rest.',
    hit: x => x.r.poor.length === 3, cls: () => 'Sleep, body and energy are all low', say: () => 'Sleep, body and energy are all low, so rest today and pick it up tomorrow.' },
  { id: 'two-poor', limit: 'min', from: ['saw2016', 'judgement'], what: 'Two of the three poor: ten gentle minutes.',
    hit: x => x.r.poor.length === 2, cls: x => `${POOR[x.r.poor[0]]} and ${lower(POOR[x.r.poor[1]])}`, say: x => `${POOR[x.r.poor[0]]} and ${lower(POOR[x.r.poor[1]])}, so ten gentle minutes is enough today.` },
  { id: 'pain', limit: 'min', from: ['judgement'], what: 'A sharp or joint pain: ten gentle minutes, leaving out anything that hurts.',
    hit: x => x.c?.flag === 'pain', cls: () => 'Something hurts', say: () => 'Something hurts, so do ten gentle minutes and leave out any move that sets it off.' },
  { id: 'short-time', limit: 'min', from: ['cmo2019', 'spiering2021'], what: 'Fifteen minutes or less to spare: the ten minute version.',
    hit: x => x.c?.minutes && x.c.minutes <= (x.session?.kind === 'class' ? 30 : 15), say: () => 'You are short of time, and ten minutes still counts.' },
  { id: 'back', limit: 'eased', from: ['bosquet2013', 'cmo2019', 'judgement'], what: 'First session after 7 days off is eased; first two after 14 days off. Each move then starts one step lighter for its first two times.',
    hit: x => x.back, cls: x => (x.gap.since ? 'This is your second session back' : daysOff(x.gap)), say: x => (x.gap.gap < 14 ? `${daysOff(x.gap)}, so ease in today and go again next time.` : x.gap.since ? 'Second session back, so keep it eased once more.' : `${daysOff(x.gap)}, so start lighter and build back up.`) },
  { id: 'after-ill', limit: 'eased', hardOnly: true, from: ['meeusen2013', 'judgement'], what: 'Eased for three days after an ill day.',
    hit: x => [1, 2, 3].some(n => x.state.checkins[addDays(x.date, -n)]?.flag === 'ill'), cls: () => 'You have just been ill', say: () => 'You have just been ill, so keep this one easy.' },
  { id: 'one-poor', limit: 'eased', hardOnly: true, from: ['craven2022', 'cheung2003', 'saw2016'], what: 'One of the three poor: a hard session is eased. An easy one stays as it is.',
    hit: x => x.r.poor.length === 1, cls: x => POOR[x.r.poor[0]], say: x => `${POOR[x.r.poor[0]]}, so do fewer sets today and keep plenty in hand.` },
  { id: 'two-hard', limit: 'eased', hardOnly: true, from: ['meeusen2013', 'foster2001', 'judgement'], what: 'Never three hard days in a row.',
    hit: x => x.hardRun >= 2, cls: () => 'The last two days were both hard', say: () => 'The last two days were both hard, so this one is eased.' },
  { id: 'yesterday-max', limit: 'eased', hardOnly: true, from: ['foster2001', 'judgement'], what: 'Yesterday was 9 or 10 out of 10: ease a hard day.',
    hit: x => x.state.log.some(e => e.date === addDays(x.date, -1) && e.effort >= TOO_HARD), cls: () => 'Yesterday was close to flat out', say: () => 'Yesterday was close to flat out, so today is eased to let it sink in.' },
  { id: 'hot-week', limit: 'eased', hardOnly: true, from: ['meeusen2013', 'acsm2026', 'judgement'], what: 'Three sessions at 9 or 10 in the last seven days: ease until that passes.',
    hit: x => x.hot >= 3, cls: x => `${x.hot} sessions in the last seven days were close to flat out`, say: x => `${x.hot} sessions in the last seven days were close to flat out, so today is eased.` },
  { id: 'easy-week', limit: 'eased', hardOnly: true, from: ['bell2023', 'judgement'], what: 'After three weeks that happened, one easier week. Sooner after a week with three near-maximum sessions.',
    hit: x => x.week.type === 'easy', cls: x => (x.week.early ? 'Last week ran very hot' : 'This is your easier week'), say: x => (x.week.early ? 'Last week ran very hot, so this week is easier.' : 'You have put in three solid weeks, so this one is easier on purpose.') },
  { id: 'less-time', limit: 'eased', from: ['cmo2019', 'spiering2021'], what: 'More than 15 minutes to spare but less than the session needs: fewer sets, cut to the time there is.',
    hit: x => x.session && x.session.kind !== 'class' && x.c?.minutes && x.c.minutes < x.session.minutes, say: x => `You have ${x.c.minutes} minutes, so do the first moves first and stop when the time is up.` },
];
export const RULES = RULE_LIST.map(({ id, limit, hardOnly, from, what }) => ({ id, limit, hardOnly: !!hardOnly, from, what }));

/* ---------- weights and harder versions ---------- */

const sizesFor = (state, m) => (m.dumbbell ? sizesOf([...state.kit.kettlebells, ...state.kit.dumbbells]) : state.kit.kettlebells);
const label = (m, kg, v) => (m.body ? m.ladder[v] || 'bodyweight' : v ? `${kgText(kg)}, ${m.ladder[v - 1]}` : kgText(kg));
const using = (m, kg, v) => (m.body ? `${lower(m.name)}s${m.ladder[v] ? ` ${m.ladder[v]}` : ''}` : label(m, kg, v));
const topV = m => (m.body ? Math.max(0, m.ladder.length - 1) : m.ladder.length);

/** What to use for one move. `mayGoUp` false means it can hold or drop, never climb. Coming back from a break is worked out here, move by move, so every caller gets it. */
export function nextLoad(state, id, date, { mayGoUp = true } = {}) {
  need(date);
  const m = moveOf(state, id); if (!m) return null;
  const back = comeback(state, date, e => e.moves[id]);
  const sizes = m.body ? [] : sizesFor(state, m), unit = m.unit === 'sec' ? 'seconds' : 'reps', one = m.step || 1, over = (m.over || 2) * one;
  // A bell that was a big jump from the one below may start at 5 reps, not the usual bottom of the range.
  const floor = k => { const b = [...sizes].reverse().find(s => s < k); return !m.body && b && (k - b) / b > m.jump + 1e-9 && one === 1 ? Math.min(5, m.lo) : m.lo; };
  const all = before(state, date).filter(e => e.moves[id]);
  const newest = [...all].reverse(), last = newest.find(e => e.version === 'full' || e.back || (back.from && e.date >= back.from && e.version !== 'min')) || newest.find(e => e.version !== 'min');
  const nearest = k => [...sizes].reverse().find(s => s <= k) ?? sizes[0];
  let kg = m.body ? null : nearest(last?.moves[id].kg ?? m.start), v = Math.min(last ? last.moves[id].v : m.startV || 0, topV(m));
  const lo = floor(kg);
  const out = (change, nkg, nv, reps, why, from) => ({ id, name: m.name, kg: nkg, v: nv, label: label(m, nkg, nv), sets: m.sets, reps, unit, change, why, from, back: back.active && !!last });

  if (back.active && last) {
    if (back.n) return out('same', kg, v, m.lo, `Second time back, so stay with ${using(m, kg, v)}.`, ['judgement']);
    const down = m.body ? null : [...sizes].reverse().find(s => s < kg);
    const [k2, v2] = m.body ? [null, Math.max(0, v - 1)] : v ? [kg, 0] : [down ?? kg, 0];
    return out(k2 === kg && v2 === v ? 'same' : 'down', k2, v2, m.lo, `First time back, so start with ${using(m, k2, v2)}.`, ['judgement']);
  }
  if (!last) return out('start', kg, v, m.lo, `Start with ${using(m, kg, v)} and see how ${m.lo} ${unit} feels.`, ['acsm2009']);

  // Only full sessions at this exact weight and version count, newest first. An eased day never counts for or against.
  const runs = [];
  for (const e of all.filter(e => e.version === 'full' && (!back.from || e.date >= back.from)).reverse()) { const x = e.moves[id]; if ((m.body || nearest(x.kg ?? kg) === kg) && x.v === v) runs.push({ low: Math.min(...x.reps), last: x.reps[x.reps.length - 1], sets: x.reps.length, effort: x.effort ?? e.effort }); else break; }
  const [a, b, c] = runs, low = a ? Math.max(1, a.low) : lo;

  const missed = r => r && r.low < Math.ceil(lo * 0.8); // a rep or so short is not a miss
  if (missed(a) && (missed(b) || a.effort === 10)) {
    if (v > 0) return out('down', kg, v - 1, m.lo, `Reps have dropped off, so go back to ${using(m, kg, v - 1)} for now.`, ['acsm2009', 'judgement']);
    const down = m.body ? null : [...sizes].reverse().find(s => s < kg);
    if (down) return out('down', down, 0, m.lo, `Reps have dropped off, so go down to ${kgText(down)} and get them clean.`, ['acsm2009', 'judgement']);
  }
  const top = r => r && r.low >= m.hi && r.sets >= m.sets && r.effort !== null, nailed = r => top(r) && r.effort < TOO_HARD;
  const beaten = nailed(a) && a.last >= m.hi + over;
  // One hard move can make the whole session feel like a 9, so three full marks running count even then. A 10 never does.
  const thrice = [a, b, c].every(r => top(r) && r.effort < 10);
  const once = m.once && nailed(a);
  if (beaten || once || (nailed(a) && nailed(b)) || thrice) {
    if (!mayGoUp) return { ...out('same', kg, v, Math.min(low, m.hi), 'You have earned the next step, but it waits for a day when you feel good.', ['judgement']), earned: true };
    const earned = beaten ? `${m.hi} ${unit} on every set and ${a.last} on the last` : `${m.hi} ${unit} on every set ${nailed(a) && nailed(b) ? 'twice' : once ? 'last time' : 'three times'}`;
    if (!m.body) {
      const near = [...sizes].reverse().find(s => s > kg && (s - kg) / kg <= m.jump + 1e-9);
      if (near) return out('up', near, 0, floor(near), `${earned}, so go up to ${kgText(near)} and drop back to ${floor(near)}.`, ['acsm2009', 'judgement']);
      const next = sizes.find(s => s > kg);
      if (v < topV(m)) return out('harder', kg, v + 1, m.lo, next ? `${kgText(next)} is too big a jump yet, so stay on ${kgText(kg)} and make it harder: ${m.ladder[v]}.` : `${kgText(kg)} is your heaviest, so make it harder: ${m.ladder[v]}.`, ['acsm2009', 'judgement']);
      if (next && ((next - kg) / kg <= 0.5 || next - kg <= 2)) return out('up', next, 0, floor(next), `You have earned it the long way, so go up to ${kgText(next)} for sets of ${floor(next)}.`, ['acsm2009', 'judgement']);
    } else if (v < topV(m)) return out('harder', null, v + 1, m.lo, `${earned}, so make it harder: ${m.ladder[v + 1]}.`, ['acsm2009', 'judgement']);
    return out('same', kg, v, m.hi, 'You have outgrown this one, so hold it here and put the effort into the other moves.', ['acsm2026']);
  }
  const easyEnough = a && a.effort !== null && a.effort < TOO_HARD, spare = a ? Math.max(1, Math.min(3, Math.round((a.last - a.low) / one) - 1)) : 1;
  const aim = Math.min(m.hi, Math.max(lo, low + (mayGoUp && easyEnough ? spare * one : 0)));
  const why = aim > low ? `Same as last time, and aim for ${aim} ${unit}.` : !a ? `Stay with ${using(m, kg, v)} and get every set clean.` : low < lo ? `Stay with ${using(m, kg, v)} until every set is clean.`
    : a.effort !== null && a.effort >= TOO_HARD ? 'The reps are there but last time was close to your limit, so match it before adding.' : `Match last time: ${aim} ${unit}.`;
  return out('same', kg, v, aim, why, ['acsm2009']);
}

/* ---------- pull-ups ---------- */

const split = (total, sets, cap) => Array.from({ length: sets }, (_, i) => Math.min(cap, Math.floor(total / sets) + (i < total % sets ? 1 : 0))).filter(Boolean);

/** Many clean sets, none to the limit. One more rep in total each time it goes well, then a fresh test. */
export function pullPlan(state, date, { version = 'full', mayGoUp = true, gap = 0 } = {}) {
  need(date);
  const tests = state.tests.filter(t => t.date < date), test = tests[tests.length - 1] || { date: state.start, max: state.profile.pullMax };
  const max = test.max, all = before(state, date).filter(e => e.version === 'full' && e.pull), since = all.filter(e => e.date >= test.date);
  const back = comeback(state, date, e => e.pull), fresh = back.from ? all.filter(e => e.date >= back.from) : all; // totals from before a break no longer count
  const out = (o, why) => ({ max, sets: [], total: sum(o.sets || []), lowers: 0, test: false, style: max >= 8 ? '3 seconds down' : 'dead hang to chin over the bar', from: ['acsm2009', 'judgement'], ...o, why });
  const strong = max >= 8, each = Math.max(1, max - 1), cap = strong ? 25 : 5 * each, base = Math.min(cap, 5 * Math.max(1, Math.floor(max / (back.active ? 3 : 2))));
  const hit = e => sum(e.pull.reps) >= e.pull.target, [a, b] = since.filter(e => fresh.includes(e)).reverse();

  const age = daysBetween(test.date, date), testDay = 'Test day: one set of clean pull-ups, stopping when the next one would be a struggle.';
  if (max < 2) { // one rep is already his limit, so slow lowers do the work and the test comes round every four weeks
    if (version !== 'full') return out({ lowers: 5 }, 'Five slow lowers is plenty today.');
    if (mayGoUp && !back.active && age >= 28 && before(state, date).filter(e => e.date >= test.date && e.version === 'full' && e.kind === 'strength').length >= 3) return out({ test: true }, testDay);
    return out({ lowers: 10 }, `Jump up and take 5 seconds to lower, ten times, until the ${max ? 'second' : 'first'} full one comes.`);
  }
  let total = Math.max(base, Math.min(cap, fresh.length ? fresh[fresh.length - 1].pull.target : base)), why = back.active ? 'First days back, so start low and keep every rep clean.' : `Your best is ${max}, so sets of ${split(total, 5, each).join(', ')} keep every rep clean.`;
  if (a && !back.active) {
    if (!hit(a) && b && !hit(b)) { total = Math.max(3, a.pull.target - 2); why = 'The last two came up short, so take two reps off and get them all clean.'; }
    else if (!hit(a)) { total = a.pull.target; why = 'Same again, because last time came up a little short.'; }
    else if (a.effort === null || a.effort >= TOO_HARD) { total = a.pull.target; why = 'Same again until it feels like it has a rep left in it.'; }
    else if (mayGoUp && a.pull.target < cap) { total = a.pull.target + 1; why = `All clean last time, so one more rep in total: ${total}.`; }
    else { total = Math.min(cap, a.pull.target); why = mayGoUp ? `Hold at ${total} until the next test.` : `Same ${total} as last time, no more today.`; }
  }
  if (version !== 'full') { const n = Math.max(1, Math.floor(total / 5)); return out({ sets: version === 'eased' ? [n, n, n] : [1, 1, 1] }, 'Three easy sets, nothing close to your limit.'); }
  if (mayGoUp && !back.active && gap < 14 && since.length >= 3 && ((age >= 14 && a && hit(a) && a.pull.target >= cap) || age >= 28)) return out({ test: true }, testDay);
  const sets = split(total, 5, each);
  const lowers = max <= 2 ? Math.min(5, since.filter(hit).length) : 0;
  return out({ sets, total: sum(sets), lowers }, lowers && a && hit(a) ? `Singles, then ${lowers} slow ${lowers > 1 ? 'lowers' : 'lower'} of 5 seconds each.` : why);
}

/* ---------- rounds ---------- */

export function nextRounds(state, session, date, { version = 'full', mayGoUp = true } = {}) {
  if (!session?.rounds) return null;
  const mine = e => e.id === session.id && e.rounds, back = comeback(state, date, mine);
  const { start, max } = session.rounds, [a, b] = before(state, date).filter(e => mine(e) && e.version === 'full' && (!back.from || e.date >= back.from)).reverse();
  let n = Math.max(1, Math.min(max, a ? a.rounds : start)), why = `${n} rounds, same as last time.`;
  if (!a) why = `Start with ${n} rounds.`;
  else if (a.effort === 10) { n = Math.max(1, n - 1); why = `Last time was flat out, so ${n} ${n > 1 ? 'rounds' : 'round'}.`; }
  else if (mayGoUp && b && a.effort !== null && b.effort !== null && a.effort < TOO_HARD && b.effort < TOO_HARD && b.rounds >= a.rounds && n < max) { n++; why = `${n - 1} rounds went well twice, so try ${n}.`; }
  if (version === 'eased') { n = Math.max(1, Math.round(n * 2 / 3)); why = `${n} ${n > 1 ? 'rounds are' : 'round is'} enough today.`; }
  return { rounds: n, why };
}

/* ---------- the ten minute minimum: exactly 600 seconds, made of moves the app already draws ---------- */

const T = (m, t, d) => ({ m, t, d });
export function minimum(session, gentle = false, avoid = []) {
  let b;
  if (gentle || !session || session.kind === 'mobility') b = [T('breathe', 60, 'Settle your breathing'), T('bridge', 60, 'Slow and full'), T('squat', 60, 'As deep as feels good'), T('bug', 120, 'Opposite arm and leg'), T('side', 60, 'Left leg'), T('side', 60, 'Right leg'), T('twist', 60, 'Sit tall'), T('child', 120, 'Let go')];
  else if (session.kind === 'strength') b = [T('squat', 60, 'Warm up, no weight'), ...[1, 2].flatMap(r => [T('goblet', 60, `Round ${r}, steady reps`), T('press', 60, `Round ${r}, stop before you struggle`), T('rowkb', 60, `Round ${r}, 30 seconds each arm`), T('breathe', 60, 'Rest')]), T('child', 60, 'Let go')];
  else b = [T('bike', 120, 'Easy'), T('bike', 360, 'Steady, able to talk'), T('bike', 120, 'Easy')];
  b = b.map(x => (avoid.includes(x.m) ? { ...x, m: 'breathe', d: 'Rest here instead' } : x));
  return b;
}

/* ---------- today ---------- */

/** The whole answer for one day. `atMost` lets him choose an easier version, never a harder one. */
export function today(state, date, { atMost = 'full' } = {}) {
  need(date);
  const week = weekInfo(state, date), plan = arrangeWeek(state, date), slot = plan.days.find(d => d.isToday), c = state.checkins[date] || null, r = readiness(c);
  const logged = state.log.find(e => e.date === date), session = slot.session, past = before(state, date), gap = lastGap(state, date);
  const on = (d, f) => past.some(e => e.date === d && f(e));
  const x = {
    state, date, c, r, week, session, gap,
    back: gap.gap >= 14 ? gap.since < 2 : gap.gap >= 7 && gap.since < 1,
    streak: run(date, d => on(d, trained)), hardRun: run(date, d => on(d, e => e.hard && e.version === 'full')),
    hot: past.filter(e => e.date >= addDays(date, -7) && e.effort >= TOO_HARD).length,
  };
  const trace = RULE_LIST.map(q => ({ id: q.id, limit: q.limit, from: q.from, hit: !!((!q.hardOnly || session?.hard) && q.hit(x)), q }));
  const hits = trace.filter(t => t.hit), isClass = session?.kind === 'class', lowest = a => a.reduce((v, t) => least(v, t.limit), 'full');
  // On a class day the other rules say whether to go. Going, light or not, means nothing at home.
  const asked = lowest(isClass ? hits.filter(t => t.id !== 'class') : hits), classToday = !isClass || logged || date < state.start ? null : { full: 'go', eased: 'light' }[asked] || 'skip';
  const coach = isClass && VERSIONS[asked].rank >= 2 ? 'rest' : asked;
  const version = VERSIONS[atMost] ? least(coach, atMost) : coach;
  const first = classToday === 'go' ? hits.find(t => t.id === 'class') : hits.find(t => t.id !== 'class' && t.limit === (classToday === 'light' ? 'eased' : version));
  const reason = classToday && first?.q.cls ? `${first.q.cls(x)}, so ${classToday === 'light' ? 'go to BJJ but keep it light' : version === 'min' ? 'leave BJJ today and do ten gentle minutes instead' : 'leave BJJ today and rest'}.` : first?.q.say(x);
  const why = version !== coach ? 'You chose the easier version, and it still counts.' : first ? reason
    : !r.complete ? 'Here is the session as planned, with no increases until you check in.' : slot.movedFrom ? `${session.name} has moved here from ${slot.movedFrom}, so do the full session.`
    : session.hard ? 'You are rested and ready, so do the full session.' : 'An easy day on the plan, so do all of it and keep it easy.';

  const mayGoUp = version === 'full' && r.complete && !r.poor.length && week.type !== 'easy' && c?.flag !== 'pain';
  const working = session && session.kind !== 'class' && (version === 'full' || version === 'eased');
  const gentle = r.poor.length >= 2 || c?.flag === 'pain', avoid = c?.flag === 'pain' ? c.avoid || [] : [];
  let loads = [], unknown = [];
  const share = version === 'eased' ? Math.min(2 / 3, (c?.minutes || 600) / (session?.minutes || 1)) : { full: 1, min: 0, rest: 0 }[version];
  if (working) {
    const ids = [...new Set(session.moves.map(id => (id === 'swing' && !state.profile.swingShown ? 'deadlift' : id)))];
    unknown = ids.filter(id => !moveOf(state, id));
    loads = ids.map(id => nextLoad(state, id, date, { mayGoUp })).filter(Boolean);
    // One thing gets harder at a time: the move that has waited longest since it last changed.
    const ups = loads.filter(l => l.change === 'up' || l.change === 'harder');
    if (ups.length > 1) {
      const waited = l => { let n = 0; const es = past.filter(e => e.moves[l.id] && e.version === 'full').reverse(), t = es[0].moves[l.id]; for (const e of es) { if (e.moves[l.id].kg === t.kg && e.moves[l.id].v === t.v) n++; else break; } return n; };
      const go = [...ups].sort((p, q) => waited(q) - waited(p))[0];
      loads = loads.map(l => (ups.includes(l) && l !== go ? { ...nextLoad(state, l.id, date, { mayGoUp: false }), why: `One step at a time: ${lower(go.name)} goes up today and this is next.` } : l));
    }
    if (version === 'eased') loads = loads.map(l => ({ ...l, why: l.change === 'down' || l.back ? l.why : l.change === 'start' ? 'First time, so do fewer sets and stop well short of your limit.' : `${l.kg ? 'Same weight' : 'Same version'}, fewer sets, and stop well short of your limit.`, sets: Math.max(1, Math.round(l.sets * share)), reps: Math.max(1, Math.min(l.reps, l.unit === 'seconds' ? 30 : Math.max(l.reps - 2, 1))) }));
  }
  const pull = working && session.pull ? pullPlan(state, date, { version, mayGoUp, gap: gap.gap }) : null;
  const effort = !session || version === 'rest' ? null : version === 'min' ? (gentle ? 3 : session.hard ? 6 : 4) : !session.hard ? 4 : version === 'eased' ? 6 : week.effort;

  const notes = [];
  if (state.hold && state.hold <= date) notes.push('If chest pain does not ease when you rest, call 999.');
  if (loads.length || pull) notes.push(SAFETY[1]);
  if (loads.some(l => l.id === 'deadlift') && session.moves.includes('swing')) notes.push(SAFETY[3]);
  if (c?.flag === 'pain') notes.push('If it is severe, or still there in a week or two, see a GP or physio.');
  if (c?.flag === 'ill') notes.push('If you are worried or not getting better, speak to a pharmacist or GP.');
  let low = 0; for (let i = 0; i < 14; i++) if (readiness(state.checkins[addDays(date, -i)]).poor.length) low++;
  if (low >= 7) notes.push('You have had a poor day on half of the last two weeks, so it may be worth mentioning to a GP.');

  return {
    date, version, label: classToday === 'go' || classToday === 'light' ? 'Class day' : VERSIONS[version].label, why, rule: version !== coach ? 'your-choice' : first?.id || 'as-planned', sources: first && version === coach ? first.from : [],
    session: session ? { ...session, movedFrom: slot.movedFrom || null } : null, done: !!logged, readiness: r, effort,
    classToday, // 'go', 'light' or 'skip' on a class day, otherwise null
    minutes: version === 'rest' || !session ? 0 : version === 'min' ? 10 : Math.round(session.minutes * share),
    leave: effort && session.hard && version !== 'min' ? 10 - effort : null, openLastSet: version === 'full' && loads.length > 0,
    setsShare: share, back: x.back, mayGoUp, loads, pull, unknown, // unknown: moves in the session the coach has no numbers for
    rounds: working ? nextRounds(state, session, date, { version, mayGoUp }) : null,
    minimum: version === 'min' ? minimum(session, gentle, avoid).map(b => { const l = MOVES[b.m] && nextLoad(state, b.m, date, { mayGoUp: false }); return l ? { ...b, load: l.label } : b; }) : null,
    block: week, week: plan, notes, trace: trace.map(({ q, ...t }) => t),
  };
}

/** A log entry ready to be filled in with effort, reps and rounds. */
export const entryFor = t => {
  const at = t.classToday === 'skip' && t.version === 'min' ? null : t.session; // ten minutes at home in place of class is not a class
  return { date: t.date, id: at?.id || 'extra', kind: at?.kind || 'engine', hard: !!at?.hard && t.version !== 'min', version: t.version === 'rest' ? (t.classToday === 'light' ? 'eased' : 'full') : t.version,
    minutes: t.minutes || at?.minutes || null, effort: null, back: t.back || t.loads.some(l => l.back), moves: {}, ...(t.pull?.total ? { pull: { target: t.pull.total, reps: [] } } : {}) };
};

/** After logging: what happens next to each move done that day, assuming a good day next time. */
export function afterSession(state, date) {
  need(date);
  const ids = [...new Set(state.log.filter(e => e.date === date).flatMap(e => Object.keys(e.moves)))];
  return ids.map(id => nextLoad(state, id, addDays(date, 1))).filter(Boolean);
}

/** One week in numbers: training load is minutes times effort. Shown for interest; no rule uses a ratio of loads. */
export function weekSummary(state, date) {
  const m = mondayOf(need(date)), wk = state.log.filter(e => e.date >= m && e.date <= addDays(m, 6));
  return { monday: m, sessions: wk.filter(trained).length, short: wk.filter(e => !trained(e)).length, strength: wk.filter(e => e.kind === 'strength').length, minutes: sum(wk.map(e => e.minutes || 0)), load: sum(wk.map(e => (e.minutes || 0) * (e.effort || 0))) };
}
