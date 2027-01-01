/* A saved session, turned into the facts of its mark. Pure: no page, no storage, no clock.

   markOf(entry, plan, join, before)   one session. before (optional) is the entries saved earlier, tests included: with it the mark
                                       knows its records and its test results
   marksFor(entries, plan, join)       every session in its place: [[bell 1], [bell 2], [bell 3]]. Give it store.entries(), so it can
                                       see the tests too. store.sessions() also works, without the tests
   markInWords(mark)                   what each part means, from this session's numbers

   Only what was really saved is used. The engine does not save which timed parts were done, so those are drawn only when the saved
   times prove it. Otherwise the mark counts minutes, which are always true.

   A mark: { id, block, week, day, name, date, effort, seconds, kind, strokes, records, share,
             number: {text, unit}, clock: {from, to} | null, version, early, tests, pulls, also,
             nth: for marks made of minutes, how many of that kind he has done, this one included }
   strokes, in the order he did them. Each is one of
     {as:'set', move, name, reps, kg, load, each, group, record}   {as:'hold', ... seconds}   {as:'pulls', reps, group, record}
     {as:'round'}  {as:'move'}                 rounds of a circuit, and moves done after the last full one
     {as:'bout', seconds, group}               a timed effort
     {as:'minutes', n}                         time, for easy days, classes and anything else */

const LB = 0.45359237;
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const n0 = x => typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0;
const list = x => Array.isArray(x) ? x : [];
const sum = a => a.reduce((x, y) => x + y, 0);
const clamp = (a, b, x) => Math.min(b, Math.max(a, x));
const dayNo = k => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(k || ''); return m ? Math.round(Date.UTC(+m[1], m[2] - 1, +m[3]) / 864e5) : null; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const comma = n => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const one = n => String(+n.toFixed(1));

/* everything in his hands, in kilos: a pair counts twice */
const kgOf = l => !isObj(l) ? 0 : l.kg ? n0(l.kg) + n0(l.kgB) : n0(l.lb) * LB * (l.pair ? 2 : 1);
const loadWords = l => !isObj(l) ? '' : l.kgB ? `${l.kg}kg and ${l.kgB}kg` : l.kg ? `${l.kg}kg` : l.lb ? (l.pair ? `a pair of ${l.lb}lb` : `${l.lb}lb`) : '';

/* ---------- where it goes ---------- */
const allWeeks = plan => list(plan?.blocks).flatMap(b => list(b.weeks));
function placeOf(week, day, plan) {
  const block = list(plan?.blocks).findIndex(b => list(b.weeks).includes(week));
  return block < 0 || block > 2 ? null : { block, week: clamp(0, 3, plan.blocks[block].weeks.indexOf(week)), day };
}
function keyPlace(e, plan) { const m = /^w(\d+)d([1-7])$/.exec(e.key || ''); return m ? placeOf(+m[1], Math.min(5, m[2] - 1), plan) : null; }
/* Sunday has no place of its own, so it looks to Saturday's first. */
function datePlace(e, plan) {
  const a = dayNo(plan?.start), b = dayNo(e.day || e.date); if (a == null || b == null || b < a) return null;
  return placeOf(Math.floor((b - a) / 7) + 1, Math.min(5, (b - a) % 7), plan);
}

/* ---------- what the plan had for it ---------- */
const sessionOf = (e, plan) => plan?.sessions?.[e.key] || null;
const secondsOf = segs => sum(segs.map(s => n0(s.seconds)));
/* The timed parts he certainly did, or null. Certain means: the session was the one the plan holds, and either nothing was missed, or it
   ended early and the time spent agrees with the number of parts finished. */
function proven(e, s) {
  const segs = list(e.version === 'min' ? s?.short : s?.segments), N = segs.length;
  if (!N || n0(e.planned?.minutes) !== Math.round(secondsOf(segs) / 60)) return null;
  if (list(e.circuits).some(c => segs[c.index]?.block !== c.block)) return null;
  const n = Math.round(clamp(0, 1, e.completed || 0) * N);
  if (n === N) return segs;
  if (!e.early) return null;
  /* getting from one to the next is not in the plan's time */
  const at = secondsOf(segs.slice(0, n)), next = n0(segs[n]?.seconds), spent = e.seconds - sum(moving(e).map(x => n0(x.to - x.from)));
  return spent >= at - 5 && spent <= at + next + 5 ? segs.slice(0, n) : null;
}
const moving = (e, from, to) => list(e.times).slice(from, to).filter(x => x?.change);
/* the plan's own copy of a circuit he did: how many moves are in a round, and how long the limit was */
function circuitOf(c, e, s) {
  const has = l => list(l).filter(x => Array.isArray(x.items)), same = [...has(s?.segments), ...has(s?.short)].find(x => x.block === c.block);
  const near = same || has(e.version === 'min' ? s?.short : s?.segments).find(x => x.id === c.id) || null;
  return { per: near ? near.items.length : 0, limit: same ? n0(same.seconds) : c.capped ? n0(c.seconds) : 0,
    sig: same ? c.block + '|' + same.items.map(i => [i.move, i.reps, i.kg].join(':')).join() : null };
}

/* ---------- one session ---------- */
function setStrokes(e, name) {
  const out = []; let group = -1, seen = [], last = null;
  for (const r of list(e.sets)) {
    if (!isObj(r) || !r.move) continue;
    // a new group: something came between, or the moves changed after going round at least once
    const gap = last != null && Number.isFinite(r.index) && r.index - last - moving(e, last + 1, r.index).length > 1;
    if (group < 0 || gap || (!seen.includes(r.move) && seen.length > new Set(seen).size)) { group++; seen = []; }
    seen.push(r.move); last = r.index ?? last;
    const did = n0(r.did); if (!did) continue;
    if (r.move === 'pull') { out.push({ as: 'pulls', move: 'pull', name: name('pull'), reps: did, kg: 0, load: '', group }); continue; }
    const x = { as: r.unit === 'seconds' ? 'hold' : 'set', move: r.move, name: name(r.move), kg: +kgOf(r.load).toFixed(1), load: loadWords(r.load), each: !!r.each, side: r.side || null, group };
    x[r.unit === 'seconds' ? 'seconds' : 'reps'] = did; out.push(x);
  }
  return out;
}
function facts(e, plan, join) {
  if (!isObj(e) || (e.type && e.type !== 'session') || e.done === false || !e.id) return null;
  const s = sessionOf(e, plan), name = id => join?.name?.(id) || plan?.moves?.[id]?.name || String(id);
  const seconds = n0(e.seconds), mins = Math.round(seconds / 60), kindOfDay = e.coach?.kind;
  const isClass = !e.key && /\bclass\b/i.test(e.name || ''), sets = isClass ? [] : setStrokes(e, name);
  const rounds = [], circuits = isClass ? [] : list(e.circuits).filter(isObj).map(c => ({ ...c, ...circuitOf(c, e, s) })).filter(c => n0(c.rounds) || n0(c.items));
  // the original app kept only a count or a time
  if (!circuits.length && !e.circuits && (n0(e.rounds) || n0(e.time))) circuits.push({ rounds: n0(e.rounds), items: 0, seconds: n0(e.time), time: n0(e.time) || null, per: 0, limit: 0, sig: null, block: '' });
  for (const c of circuits) { for (let i = 0; i < n0(c.rounds); i++) rounds.push({ as: 'round', group: 'finish' }); for (let i = 0; i < n0(c.items); i++) rounds.push({ as: 'move', group: 'finish' }); }
  const main = circuits[0] || null, sure = isClass ? null : proven(e, s);
  const bouts = []; let g = 0, was = false;
  if (sure) for (const x of sure) { const hard = x.kind === 'work' && !x.reps && !x.hold && !x.test && !x.items && x.move; if (hard) bouts.push({ as: 'bout', seconds: n0(x.seconds), block: x.block, name: name(x.move), group: g }); else if (was) g++; was = hard; }

  let kind, strokes, number;
  const minutes = { as: 'minutes', n: +(seconds / 60).toFixed(2) }, minText = { text: String(mins), unit: 'MIN' };
  const circuitNumber = main && (main.time ? { text: mmss(main.time), unit: main.rounds ? plural(main.rounds, 'ROUND').toUpperCase() : 'MIN' }
    : main.rounds ? { text: String(main.rounds), unit: main.rounds === 1 ? 'ROUND' : 'ROUNDS' } : { text: String(main.items), unit: main.items === 1 ? 'MOVE' : 'MOVES' });
  if (isClass) { kind = 'class'; strokes = [minutes]; number = { text: String(mins), unit: 'MIN' }; }
  else if (sets.length) {
    kind = 'strength';
    const kilos = Math.round(sum(sets.map(x => (x.reps || 0) * x.kg * (x.each ? 2 : 1))));
    strokes = [...sets, ...(rounds.length ? rounds : bouts.map(b => ({ ...b, group: 'finish' })))];
    number = kilos ? { text: String(kilos), unit: 'KG' } : { text: String(sets.length), unit: sets.length === 1 ? 'SET' : 'SETS' };
  } else if (rounds.length) { kind = 'circuit'; strokes = rounds; number = circuitNumber; }
  else if (seconds >= 60 && (kindOfDay === 'mobility' || (!kindOfDay && s?.type === 'easy' && s.day === 4))) { kind = 'calm'; strokes = [minutes]; number = minText; }
  else if (seconds >= 60 && s?.type === 'easy') { kind = 'steady'; strokes = [minutes]; number = minText; }
  else if (bouts.length && s?.type === 'hard') {
    kind = 'intervals'; strokes = bouts; const hard = sum(bouts.map(b => b.seconds)) / 60;
    number = { text: one(hard), unit: 'HARD MIN' };
  } else if (seconds >= 60) { kind = 'minutes'; strokes = [minutes]; number = minText; }
  else if (!seconds && !e.runId) { kind = 'plain'; strokes = [{ as: 'done' }]; number = null; }      // logged with no numbers at all
  else return null;                                                                                  // under a minute and nothing done

  const whole = list(s?.segments).length ? secondsOf(s.segments) : 0, had = n0(e.planned?.minutes) * 60;
  const share = isClass || !whole || !seconds ? 1 : clamp(0.02, 1, Math.max(seconds / whole, clamp(0, 1, e.completed || 0) * had / whole));
  let clock = null;
  if (!isClass && seconds && n0(e.at)) { const d = new Date(e.at), from = d.getHours() * 60 + d.getMinutes(); clock = { from, to: Math.min(1440, from + Math.max(1, Math.round(Math.max(seconds, n0(e.endedAt) ? Math.min(6 * 3600, (e.endedAt - e.at) / 1000) : 0) / 60))) }; }
  const p = sets.filter(x => x.as === 'pulls');
  return {
    id: String(e.id), name: String(e.name || s?.name || 'Session'), date: e.day || e.date || null, effort: n0(e.effort) ? clamp(1, 10, Math.round(e.effort)) : null, seconds, kind, strokes, records: [],
    share: +share.toFixed(3), number, clock, version: e.version || (isClass ? 'class' : 'full'), early: !!e.early, tests: [], pulls: Math.max(0, ...p.map(x => x.reps)), also: [],
    circuit: main && { rounds: n0(main.rounds), items: n0(main.items), per: main.per, limit: main.limit, seconds: n0(main.seconds), time: main.time || null, block: String(main.block || ''), sig: main.sig },
  };
}

/* ---------- records: only against the same thing done before ---------- */
const NAMED = { steady: 'easy session', calm: 'recovery session', class: 'class', minutes: 'one like this' };
const freshBook = () => ({ kg: {}, pulls: 0, time: {}, rounds: {}, tests: {}, kinds: {} });
/* Compares a mark with the book, writes what is new on the mark, then puts it in the book. A first time is a first time, not a record. */
function book(b, m, test) {
  if (NAMED[m.kind]) m.nth = b.kinds[m.kind] = (b.kinds[m.kind] || 0) + 1;
  const heavy = {};
  for (const x of m.strokes) if (x.kg) if (!heavy[x.move] || x.kg > heavy[x.move].kg) heavy[x.move] = x;
  for (const [id, x] of Object.entries(heavy)) {
    const was = b.kg[id]; if (was && x.kg > was.kg + 0.05) { x.record = true; m.records.push({ what: x.name, move: id, now: x.load, was: was.load }); }
    if (!was || x.kg > was.kg) b.kg[id] = { kg: x.kg, load: x.load };
  }
  /* A set only counts as a best if it beats his tests as well, today's among them */
  const most = Math.max(b.pulls, b.tests.pullups || 0), tested = Math.max(0, ...test.filter(x => x.name === 'pullups').map(x => x.value));
  if (most && m.pulls > most && m.pulls >= tested) { m.strokes.find(x => x.as === 'pulls' && x.reps === m.pulls).record = true; m.records.push({ what: 'Pull-ups in one set', move: 'pull', now: String(m.pulls), was: String(most) }); }
  b.pulls = Math.max(b.pulls, m.pulls);
  const c = m.circuit;
  if (c?.sig) {
    const score = c.rounds * (c.per || 1) + c.items, t = b.time[c.sig], r = b.rounds[c.sig];
    if (c.time) { if (t && c.time < t) { c.record = true; m.records.push({ what: c.block, now: mmss(c.time), was: mmss(t) }); } b.time[c.sig] = Math.min(t || Infinity, c.time); }
    else if (!t) { if (r && score > r.score) { c.record = true; m.records.push({ what: c.block, now: roundsText(c), was: roundsText(r) }); } if (!r || score > r.score) b.rounds[c.sig] = { score, rounds: c.rounds, items: c.items }; }
  }
  for (const x of test) {
    const was = b.tests[x.name], up = was != null && (x.lower ? x.value < was : x.value > was), rec = { name: x.name, what: x.what, value: x.value, unit: x.unit, was: was ?? null, record: up };
    m.tests.push(rec); if (up) m.records.push({ what: x.what, test: x.name, now: testValue(rec), was: testValue({ ...rec, value: was }) });
    b.tests[x.name] = was == null ? x.value : x.lower ? Math.min(was, x.value) : Math.max(was, x.value);
  }
  return m;
}
const roundsText = c => plural(c.rounds, 'round') + (c.items ? ` and ${plural(c.items, 'move')}` : '');
const testValue = t => t.unit === 'time' ? mmss(t.value) : t.unit === 'kg' ? `${one(t.value)}kg` : `${one(t.value)} ${t.unit || ''}`.trim();
/* The best of each test on one day. A timed circuit is already the mark itself, so it is left out here. */
function testsOn(day, tests, plan) {
  const out = new Map();
  for (const t of tests) {
    const p = list(plan?.tests?.list).find(x => x.id === t.name); if ((t.on || t.day) !== day || !p || p.unit === 'time' || !Number.isFinite(t.value)) continue;
    const lower = p.better === 'lower', old = out.get(t.name); if (!old || (lower ? t.value < old.value : t.value > old.value)) out.set(t.name, { name: t.name, what: p.name, unit: p.unit, lower, value: t.value });
  }
  return [...out.values()];
}

const byTime = (a, b) => (a.at || 0) - (b.at || 0) || (a.id < b.id ? -1 : 1);
const split = entries => { const all = list(entries).filter(e => isObj(e) && !e.gone); return { sessions: all.filter(e => !e.type || e.type === 'session').sort(byTime), tests: all.filter(e => e.type === 'test').sort(byTime) }; };

/** Every session in its place. Worked through in the order they happened, so a mark never moves once it is there.
    A planned session has its own place whatever day he did it. A class takes the place of the day it was on. If a place is taken the
    session goes to the day it was done, then to the next empty place that week. Only a full week makes two share: see mark.also. */
export function marksFor(entries, plan, join) {
  const { sessions, tests } = split(entries), out = [[], [], []], taken = new Map(), b = freshBook(), tested = new Set();
  const at = p => `${p.block}/${p.week}/${p.day}`;
  for (const e of sessions) {
    let m = null; try { m = facts(e, plan, join); } catch (err) { console.warn('One session could not be read:', e.id, err.message); } if (!m) continue;      // one bad entry never takes the rest with it
    const own = keyPlace(e, plan), date = datePlace(e, plan), first = own || date; if (!first) continue;
    const ring = d => [1, 2, 3, 4, 5].flatMap(i => [d + i, d - i]).filter(x => x >= 0 && x < 6);
    const home = own && date && (own.block !== date.block || own.week !== date.week) ? own : date || own;
    const place = [own, date, ...ring(home.day).map(day => ({ ...home, day }))].find(p => p && !taken.has(at(p)));
    book(b, m, tested.has(e.day) ? [] : testsOn(e.day, tests, plan)); if (m.tests.length) tested.add(e.day);
    if (!place) { const host = taken.get(at(first)); host.also.push(m.name); host.records.push(...m.records); continue; }
    Object.assign(m, place); taken.set(at(place), m); out[place.block].push(m);
  }
  for (const l of out) l.sort((x, y) => x.week - y.week || x.day - y.day);
  return out;
}

/** One session, in the place it would have if nothing else were there. */
export function markOf(entry, plan, join, before = []) {
  const m = facts(entry, plan, join), p = m && (keyPlace(entry, plan) || datePlace(entry, plan)); if (!p) return null;
  const { sessions, tests } = split(before), b = freshBook(), tested = new Set();
  for (const e of sessions) if (e.id !== entry.id && (e.at || 0) <= (entry.at || Infinity)) { const x = facts(e, plan, join); if (x) { book(b, x, tested.has(e.day) ? [] : testsOn(e.day, tests, plan)); tested.add(e.day); } }
  return Object.assign(book(b, m, tested.has(entry.day) ? [] : testsOn(entry.day, tests, plan)), p);
}

/* ---------- in words ---------- */
export const COLOUR_WORDS = ['', 'grey', 'pale gold', 'gold', 'gold', 'dark gold', 'bronze', 'plum', 'purple', 'deep blue', 'pale blue'];
const PARTS = [[0.97, null], [0.85, 'nearly all'], [0.7, 'about three quarters'], [0.58, 'about two thirds'], [0.42, 'about half'], [0.28, 'about a third'], [0.18, 'about a quarter'], [0, 'the first part']];
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const range = a => { const lo = Math.min(...a), hi = Math.max(...a); return lo === hi ? String(lo) : `${lo} to ${hi}`; };
const lower = s => s.charAt(0).toLowerCase() + s.slice(1);

const nthOf = n => n + ([, 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');

export function markInWords(m) {
  if (!m) return [];
  const out = [], say = x => out.push(x), S = m.strokes, mins = Math.round(m.seconds / 60), c = m.circuit;
  if (m.version === 'min') say('This was the ten minute version, and it counts.');
  else if (m.version === 'eased') say(m.share >= 0.97 ? 'This was an easier week, done as planned.' : 'This was the easier version of the day.');
  if (m.kind === 'strength') {
    const kilos = m.number.unit === 'KG'; say(kilos ? `${comma(m.number.text)}kg is everything you lifted in your sets, added up.${c && (c.rounds || c.items) ? ' The timed rounds are not in it.' : ''}` : `The number is your sets: ${m.number.text}.`);
    const pulls = S.filter(x => x.as === 'pulls'), lifts = S.filter(x => x.as === 'set'), holds = S.filter(x => x.as === 'hold');
    if (pulls.length) say(`Each dot is a pull-up: ${sum(pulls.map(x => x.reps))} in ${plural(pulls.length, 'set')}.`);
    if (lifts.length) say(`Each cut is a set.${lifts.length > 1 ? ' Taller means more reps, wider means more weight.' : ''}`);
    for (const id of new Set(lifts.map(x => x.move))) { const a = lifts.filter(x => x.move === id), top = a.reduce((p, q) => q.kg > p.kg ? q : p); say(`${a[0].name}: ${plural(a.length, 'set')}, ${range(a.map(x => x.reps))} ${a.every(x => x.reps === 1) ? 'rep' : 'reps'}${a.some(x => x.each) ? ' each side' : ''}${top.load ? `, ${a.some(x => x.kg !== top.kg) ? 'up to ' : ''}${top.load}` : ''}.`); }
    if (holds.length) say(`Cuts with a bar across the top are holds: ${[...new Set(holds.map(x => x.move))].map(id => { const a = holds.filter(x => x.move === id); return `${lower(a[0].name)}, ${range(a.map(x => x.seconds))} seconds${a[0].load ? ` with ${a[0].load}` : ''}`; }).join('; ')}.`);
    const bouts = S.filter(x => x.as === 'bout');
    if (c && (c.rounds || c.items)) say(`The arrows at the end are rounds of the last part: ${roundsText(c)}.${c.items ? ' The dots above them are the extra moves.' : ''}`);
    else if (bouts.length) say(`The ${bouts.length === 1 ? 'bar' : 'bars'} at the end: ${lower(bouts[0].block || bouts[0].name)}, ${plural(bouts.length, 'time')}, ${bouts[0].seconds < 90 ? `${bouts[0].seconds} seconds` : `${one(bouts[0].seconds / 60)} minutes`}${bouts.length > 1 ? ' each' : ''}.`);
  } else if (m.kind === 'circuit') {
    if (c.time) say(`${mmss(c.time)} is how long your ${c.rounds ? plural(c.rounds, 'round') : 'rounds'} took.`); else say(`You did ${roundsText(c)}${c.seconds ? ` in ${mmss(c.seconds)}` : ''}.`);
    if (c.rounds) say(`Each long line is a finished round.${c.per > 1 ? ' Each short one is a move.' : ''}`); else say('Each short line is a move.');
    if (c.time && c.limit) say(`The full half circle is the ${Math.round(c.limit / 60)} minute limit. The less it opens, the quicker you were.`);
  } else if (m.kind === 'intervals') { say(`Each arrow is a hard minute: ${m.number.text} in all.`); const g = new Set(S.map(x => x.group)).size; if (g > 1) say(`They are in ${g} groups, with a rest between each.`); }
  else if (m.kind === 'steady') say(`${plural(mins, 'minute')}. Each line across is ten minutes, and each wave on it is one.`);
  else if (m.kind === 'calm') say(`${plural(mins, 'minute')}. Each ripple is five of them.`);
  else if (m.kind === 'class') say(`A ${mins} minute class. Each link in the chain is ten minutes.`);
  else if (m.kind === 'minutes') say(`${plural(mins, 'minute')}. Each small cut is one, in bundles of five.`);
  else say('You did it. No numbers were saved with this one.');
  if (m.nth) say(`${nthOf(m.nth).toUpperCase()} means it is your ${nthOf(m.nth)} ${NAMED[m.kind]}.`);
  for (const t of m.tests) say(`${t.record ? 'The bright ring' : 'The ring'} is a test: ${lower(t.what)}, ${testValue(t)}.${t.record ? ` It was ${testValue({ ...t, value: t.was })}.` : ''}`);
  for (const r of m.records.filter(r => !r.test)) say(`The brass is a best: ${lower(r.what)}, ${r.now}. It was ${r.was}.`);
  for (const a of m.also) say(`The extra dot is something else you did that week: ${a}.`);
  if (m.clock) say(`The line along the bottom is the day, midnight to midnight. The deep part is when you trained: ${hhmm(m.clock.from)} to ${hhmm(m.clock.to)}.`);
  const part = PARTS.find(p => m.share >= p[0])[1]; if (part) say(`The smooth metal shows how much of the full session you did: ${part}.`);
  say(m.effort ? `The colour is how hard it felt: ${COLOUR_WORDS[m.effort]}, ${m.effort} out of 10.` : 'It stays plain steel until you say how hard it felt.');
  return out;
}

/** Rings on the handle: the most pull-ups in one set so far, tests included. Give it every mark up to now. */
export const ringsOf = marks => clamp(0, 12, Math.max(0, ...list(marks).flat().flatMap(m => [m.pulls || 0, ...list(m.tests).filter(t => t.name === 'pullups').map(t => t.value)])));
