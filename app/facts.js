/* Plain facts worked out from the saved record. All pure: nothing here saves, draws, listens or keeps a clock.

     lead(engine.state(), lastEntry, laps)        during a circuit: { seconds, words: '0:21 ahead of last week' } or null
     leastWorked(entries, plan, moves, today, join.week(today))
                                                  [{ muscle, words, sets, days, planned, next: 'Friday', nextDate, line }], three at most, often none
     records(entries, tests, plan)                [{ kind, what, detail, now, was, date, value }]. was is null the first time: that is a first, not a record
     blockSoFar(entries, plan, today)             { block, name, done, of, kilos, minutes, sure }

   entries is store.sessions(), or better store.entries(), which also has the weights he chose and when. tests is store.tests().
   moves is { strength, engineMoves }, the two JSON files, as given to createJoin().

   THE ENGINE DOES NOT SAVE SPLIT TIMES. Its record of a circuit is the rounds, the moves over, and the time if he finished. It does not
   save which moves or weights were in it either, nor the list of parts. So lead() can say nothing until the app keeps them, which takes three lines:

     let laps = [];                                                       // [] again at each new session
     engine.on('change', () => { laps = noteLaps(laps, engine.state()); });
     session.log({ ...join.logExtra(about, result, rows, { effort }), laps: lapsToSave(laps, result) });

   and on the wall: lead(engine.state(), lastLike(store.sessions(), engine.state()), laps).

   WHAT COUNTS AS A SET: one go at a move done for reps or a hold. Light warm-up sets do not count, nor do minutes on a machine, metres on the
   rower, or the mat work at the end. Left and right count as one set between them. A best-effort test counts as one, if entries is
   store.entries(), because the session itself does not say it was done. */

import { addDays, daysBetween } from '../core/engine.js';
import { kgOf, loadOf, loadWords } from '../core/app-bare/join.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WINDOW = 14, MOST = 3, SHORT_BY = 2, SHARE = 0.75;      // a muscle is only named if it is two sets short and under three quarters of the plan
const A_MONDAY = '2024-01-01', weekNumber = day => Math.floor(daysBetween(A_MONDAY, day) / 7), weekday = day => ((daysBetween(A_MONDAY, day) % 7) + 7) % 7;
const clock = s => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const some = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const sessionsIn = entries => (entries || []).filter(e => e?.type === 'session' && e.done && !e.gone).sort((a, b) => a.at - b.at);
const kindOf = (id, name) => id ?? name ?? null;

/* ---------- laps: when each move of a circuit was finished ---------- */

const face = x => ({ move: x.move, reps: x.reps ?? null, metres: x.metres ?? null, seconds: x.seconds ?? null, each: !!(x.each || x.sides === 2), load: loadOf(x) });
const alike = (a, b, slack) => a.length === b.length && a.every((x, i) => {
  const y = b[i], p = kgOf(x.load), q = kgOf(y.load);
  return x.move === y.move && x.reps === y.reps && x.metres === y.metres && x.seconds === y.seconds && x.each === y.each && Math.abs(p - q) <= slack * Math.max(p, q);
});
const ran = s => s.leftMs == null ? s.elapsed : s.segment.seconds - s.leftMs / 1000;
const doneIn = c => c.rounds * c.items.length + c.item;

/** Call on every 'change' the engine sends. Gives back a new list. Times it could not see (a reload, taps put right) are null, never guessed. */
export function noteLaps(laps, s) {
  const list = laps || [], c = s?.circuit;
  if (!c || !['running', 'paused'].includes(s.status)) return list;
  const n = doneIn(c), items = c.items.map(face), old = list.find(l => l.index === s.index);
  const lap = { index: s.index, target: c.target, seconds: s.segment.seconds, ...old, items };
  if (old && n > 0 && !alike(old.items, items, 0)) lap.before = [...(old.before || []), { upTo: n, items: old.items }];      // a new weight part way through
  const was = old?.splits || [];
  lap.splits = n < was.length ? was.slice(0, n) : n === was.length ? was : n === was.length + 1 && old ? [...was, Math.round((ran(s) - c.itemElapsed) * 10) / 10] : Array(n).fill(null);
  return [...list.filter(l => l !== old), lap].sort((a, b) => a.index - b.index);
}
/** What to save. If he put the score right by hand, taps were missed, so the times no longer belong to the moves and are left out. */
export function lapsToSave(laps, result) {
  return (laps || []).flatMap(l => {
    const c = result?.circuits?.find(x => x.index === l.index); if (!c) return [];
    const n = c.rounds * l.items.length + c.items, splits = c.time != null && l.splits.length === n - 1 ? [...l.splits, c.time] : l.splits;
    return [{ ...l, splits: splits.length === n ? splits : [] }];
  });
}

/** When everything happened, to keep with the session: every step in order, in seconds after Start (the entry's own at), pauses and all.
     [{ block, kind, move, from, to, set, done }]      set: which of the entry's sets it was. done: when he said the reps were over and the rest began.
    Circuits are one step here, and what he did inside them is in laps, whose splits do not count pauses. A step from before times were kept is left out. */
export function timesOf(result, segments, rows = [], tapped = {}) {
  return (result?.segments || []).flatMap((r, i) => {
    const s = segments[i]; if (!s || r.from == null) return [];
    const to = Math.max(r.from, r.to ?? r.from), n = rows.findIndex(x => x.index === i), done = tapped[i] == null ? null : Math.round((tapped[i] - result.startedAt) / 1000);
    return [{ block: s.block, kind: s.kind || s.type || 'work', move: s.move ?? null, from: r.from, to, ...(s.change ? { change: true } : {}), ...(n < 0 ? {} : { set: n }), ...(done != null && done >= r.from && done <= to ? { done } : {}) }];
  });
}

const sameKind = (s, e) => { const k = kindOf(s.meta?.base?.id, s.meta?.name); return k != null && k === kindOf(e.coach?.id, e.name); };
const lapLike = (s, e) => {
  const items = s.circuit.items.map(face);
  return (e.laps || []).find(l => !l.before?.length && l.target === s.circuit.target && l.seconds === s.segment.seconds && alike(l.items, items, 0.1));
};
/** The last time he did the circuit now on the screen, or null. It stops at one it cannot read, rather than call an older one "last time". */
export function lastLike(entries, s) {
  if (!s?.circuit) return null;
  for (const e of sessionsIn(entries).reverse()) {
    if (!sameKind(s, e) || !e.circuits?.length) continue;
    if (lapLike(s, e)) return e;
    if (!e.circuits.every(c => e.laps?.some(l => l.index === c.index))) return null;
  }
  return null;
}
/** How the last finished move compares with the same move last time: same session, moves, reps, rounds and time limit, weights within a tenth.
    It goes quiet once the clock has overtaken it, so it is never out of date. Without laps it can be a second out either way. */
export function lead(s, last, laps) {
  const c = s?.circuit, n = c ? doneIn(c) : 0;
  if (!n || !['running', 'paused'].includes(s.status) || !sessionsIn([last]).length || !sameKind(s, last)) return null;
  const then = lapLike(s, last)?.splits, mine = laps?.find(l => l.index === s.index);
  if (then?.[n - 1] == null || mine?.before?.length) return null;
  const at = mine?.splits.length === n ? mine.splits[n - 1] : ran(s) - c.itemElapsed;
  if (at == null) return null;
  const gap = then[n - 1] - at, seconds = Math.round(gap);
  if (then[n] != null && ran(s) > then[n] + Math.max(0, -gap)) return null;
  const today = s.meta?.date, when = today && weekNumber(today) - weekNumber(last.day) === 1 ? 'last week' : 'last time';
  return { seconds, words: seconds ? `${clock(Math.abs(seconds))} ${seconds > 0 ? 'ahead of' : 'behind'} ${when}` : `Level with ${when}` };
}

/* ---------- reading a saved session ---------- */

const weeksOf = plan => Math.max(...plan.blocks.flatMap(b => b.weeks));
const calendar = (plan, start = plan.start) => Array.from({ length: weeksOf(plan) * 7 }, (_, i) => ({ date: addDays(start, i), week: Math.floor(i / 7), session: plan.sessions[`w${Math.floor(i / 7) + 1}d${i % 7 + 1}`] })).filter(x => x.session);
/* The app keeps his sets, and a class keeps none because it has none. A session from the old app says only that it was done. */
const readable = e => Array.isArray(e.circuits) ? Array.isArray(e.sets) : !!e.coach;
const planSegment = (e, plan, id) => { const s = plan.sessions[e.key]; return s && [...s.segments, ...(s.short || [])].find(x => x.id === id); };

/* A circuit's moves: from the laps if they were saved. If not, the plan's moves with the weight he had chosen by then, and sure is false. */
function circuitsOf(e, plan, entries) {
  const chosen = key => entries.filter(x => x?.type === 'weight' && !x.gone && x.move === key && x.at <= (e.endedAt ?? e.at)).sort((a, b) => a.updated - b.updated).pop();
  const swung = when => entries.some(x => x?.type === 'setting' && !x.gone && x.name === when && x.value === true && x.updated <= e.at);
  return (e.circuits || []).flatMap(c => {
    const lap = e.laps?.find(l => l.index === c.index), seg = planSegment(e, plan, c.id);
    if (!lap && !seg?.items) return [];
    const items = lap ? lap.items : seg.items.map(x => { const y = x.swap && swung(x.swap.when) ? x.swap : x, f = face(y), w = kgOf(f.load) ? chosen(y.track || 'circuit:' + y.move) : null; return w ? { ...f, load: loadOf(w) } : f; });
    const done = c.rounds * items.length + (c.items || 0), gone = Array.from({ length: done }, (_, k) => (lap?.before?.find(b => k < b.upTo)?.items || items)[k % items.length]);
    return [{ c, seg, items, done, gone, sure: !!lap, mixed: !!lap?.before?.length }];
  });
}

/* ---------- least worked ---------- */

function musclesBy(plan, moves) {
  const library = new Map([...moves.strength.moves, ...moves.engineMoves.moves].map(m => [m.id, m])), drawn = id => library.get(plan.moves[id]?.drawing || plan.moves[id]?.standIn || id);
  return {
    names: { ...moves.strength.muscles, ...moves.engineMoves.muscles }, lift: id => drawn(id)?.type === 'strength', main: id => plan.moves[id]?.muscles || drawn(id)?.muscles?.primary || [],
    share(id) { const lib = drawn(id)?.muscles || {}, first = this.main(id); return new Map([...(lib.secondary || []).map(m => [m, 0.5]), ...first.map(m => [m, 1])]); },
  };
}
/** The sets in a planned session: [[move, how many]]. Left out: as many rounds as you can, because the plan does not say how many, and tests, because
    an eased day drops them. So extra work can hide a small gap, and nothing here can invent one. */
const plannedSets = (session, by) => session.segments.flatMap(s =>
  s.items ? (s.rounds ? s.items.filter(x => x.reps || x.seconds).map(x => [x.move, s.rounds]) : [])
    : s.kind === 'work' && !s.test && (s.reps || s.hold) && !s.light ? [[s.move, /^\s*(left|right)\b/i.test(s.text) ? 0.5 : 1]] : []);
const doneSets = (e, plan, entries, by) => [
  ...(e.sets || []).filter(r => r.did > 0 && !r.light).map(r => [r.move, r.side ? 0.5 : 1]),
  ...circuitsOf(e, plan, entries).flatMap(x => x.gone.filter(i => i.reps || i.seconds).map(i => [i.move, 1])),
];
const testSets = (entries, plan, by, from, to) => entries.filter(e => e?.type === 'test' && !e.gone && e.value > 0 && (e.on || e.day) >= from && (e.on || e.day) <= to)
  .flatMap(e => { const t = plan.tests.list.find(x => x.id === e.name); return t && t.unit !== 'time' && by.lift(t.move) ? [[t.move, 1]] : []; });
const tally = (sets, by) => { const t = new Map(); for (const [move, n] of sets) for (const [m, part] of by.share(move)) t.set(m, (t.get(m) || 0) + n * part); return t; };

/** Muscles that have had the least of what the plan meant for them in the last 14 days. An empty list is normal: nothing is far behind, or there is
    not enough to go on (his first week, nothing done lately, or a session from the old app, which does not say what was in it). Only a muscle that
    was the main one in something planned is named. The plan never sets out to work the ones that only help, such as the side ribs.
    week is join.week(today). Leave it out and a missed lifting day that has moved is not known about, so the next day named can be wrong. */
export function leastWorked(entries, plan, moves, today, week) {
  const start = plan.start, all = sessionsIn(entries).filter(e => e.day >= start && e.day <= today), days = calendar(plan), end = days[days.length - 1].date;
  if (!all.length || today > end) return [];
  const began = all[0].day; if (daysBetween(began, today) < 7) return [];
  const from = [addDays(today, 1 - WINDOW), began].sort().pop(), mine = all.filter(e => e.day >= from), here = mine.some(e => e.day === today);
  if (!mine.length || !mine.every(readable)) return [];
  const by = musclesBy(plan, moves), thisWeek = days.find(d => d.date === today).week, did = tally([...mine.flatMap(e => doneSets(e, plan, entries, by)), ...testSets(entries, plan, by, from, today)], by);
  const asked = days.filter(d => d.date >= from && (d.date < today || (here && d.date === today))).flatMap(d => plannedSets(d.session, by));
  const meant = tally(asked, by), main = new Set(asked.flatMap(([move]) => by.main(move)));

  // The days ahead. This week as join.week() has rearranged it, if it was given. After that, and without it, as the plan is written.
  const moved = new Map((week?.days || []).map(d => [d.date, d.status === 'planned' && days.find(x => x.week === thisWeek && x.session.name === d.title)?.session]));
  const ahead = days.filter(d => here ? d.date > today : d.date >= today).map(d => ({ date: d.date, session: moved.has(d.date) ? moved.get(d.date) : d.session })).filter(d => d.session).map(d => ({ date: d.date, moves: plannedSets(d.session, by).map(([move]) => move) }));
  const nextFor = m => (ahead.find(d => d.moves.some(x => by.main(x).includes(m))) || ahead.find(d => d.moves.some(x => by.share(x).has(m))))?.date ?? null;
  const dayWords = d => daysBetween(today, d) < 7 ? DAYS[weekday(d)] : `${DAYS[weekday(d)]} ${+d.slice(8)} ${MONTHS[d.slice(5, 7) - 1]}`;

  return [...meant].filter(([m]) => main.has(m)).map(([muscle, planned]) => ({ muscle, planned, sets: did.get(muscle) || 0 })).filter(x => x.planned - x.sets >= SHORT_BY && x.sets < x.planned * SHARE)
    .sort((a, b) => a.sets / a.planned - b.sets / b.planned || b.planned - a.planned || (a.muscle < b.muscle ? -1 : 1)).slice(0, MOST).map(({ muscle, planned, sets }) => {
      const words = by.names[muscle] || muscle, span = daysBetween(from, today) + 1, nextDate = nextFor(muscle), next = nextDate && dayWords(nextDate);
      const count = !sets ? 'no sets' : sets < 1 ? 'less than one set' : `${Number.isInteger(sets) ? '' : 'about '}${some(Math.round(sets), 'set')}`;
      return { muscle, words, sets, days: span, planned, next, nextDate, line: `${words}: ${count} in the last ${span} days.${next ? ` Next up ${nextDate === today ? 'today' : 'on ' + next}.` : ''}` };
    });
}

/* ---------- records ---------- */

/** His bests, with what each was before. Pull-ups come first, then tests, circuits and weights, newest first in each.
    A circuit that was also a test is told once, as the test.
    Pull-ups are his best test, or a set that beat it: the plan asks for about half his best in a set, so an ordinary set says nothing. */
export function records(entries, tests, plan) {
  const all = sessionsIn(entries), marks = new Map();
  /* seen in order, so the one before is the best he had until that day */
  const saw = (key, value, date, better, about) => {
    const m = marks.get(key); if (!(value > 0)) return;
    if (!m) marks.set(key, { ...about, better, value, before: null, date });
    else if (better === 'lower' ? value < m.value : value > m.value) marks.set(key, { ...about, better, value, before: m.value, words0: m.words, date });
  };
  const list = plan.tests.list, results = (tests || []).filter(t => t?.type === 'test' && !t.gone && list.some(x => x.id === t.name)).map(t => ({ ...t, date: t.on || t.day }));
  const said = { reps: v => some(v, 'rep'), sec: v => `${v} sec`, kg: v => `${v}kg`, time: clock }, nameOf = id => plan.moves[id]?.name || id;
  const events = [...results.map(t => ({ date: t.date, at: t.at, t })), ...all.map(e => ({ date: e.day, at: e.at, e }))].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.at - b.at);
  for (const { date, t, e } of events) {
    if (t) {
      const x = list.find(q => q.id === t.name), pull = t.name === 'pullups';
      saw(pull ? 'pull' : 'test:' + t.name, t.value, date, x.better, { kind: pull ? 'pull-ups' : 'test', what: x.name, detail: '', words: (said[x.unit] || (v => `${v} ${x.unit}`))(t.value) });
      continue;
    }
    if (marks.has('pull')) for (const r of e.sets || []) if (r.move === 'pull' && r.unit === 'reps') saw('pull', r.did, date, 'higher', { kind: 'pull-ups', what: list.find(q => q.id === 'pullups').name, detail: '', words: some(r.did, 'rep') });
    const circuits = circuitsOf(e, plan, entries), top = new Map();
    const lifts = [...(e.sets || []).filter(r => r.did > 0).map(r => [r.move, r.load]), ...circuits.filter(x => x.sure).flatMap(x => x.gone.map(i => [i.move, i.load]))];
    for (const [move, load] of lifts) { const kg = kgOf(load) + (load?.kgB || 0); if (kg > (top.get(move)?.kg || 0)) top.set(move, { kg, load }); }
    for (const [move, { kg, load }] of top) saw('kg:' + move, kg, date, 'higher', { kind: 'weight', what: nameOf(move), detail: '', words: loadWords(load) });
    for (const x of circuits) {
      const { c, items, done } = x, timed = c.target != null, value = timed ? c.time : done;
      if (x.mixed || !value) continue;
      const detail = items.map(i => [nameOf(i.move), i.metres ? `${i.metres}m` : i.reps ? some(i.reps, 'rep') : `${i.seconds} sec`, i.each && 'each side', kgOf(i.load) && loadWords(i.load)].filter(Boolean).join(' ')).join(', ');
      const name = e.version === 'min' ? 'Ten minute version' : e.name, tested = timed && results.some(t => t.name === x.seg?.test && t.date === date);
      saw(`circuit:${timed ? c.target : c.block}|${detail}`, value, date, timed ? 'lower' : 'higher', { kind: 'circuit', tested, what: !name || c.block.startsWith(name) ? c.block : `${name}: ${c.block}`, detail, words: timed ? clock(value) : `${some(c.rounds, 'round')}${c.items ? ` and ${some(c.items, 'move')}` : ''}` });
    }
  }
  const order = ['pull-ups', 'test', 'circuit', 'weight'];
  return [...marks.values()].filter(m => !m.tested).map(m => ({ kind: m.kind, what: m.what, detail: m.detail, now: m.words, was: m.words0 ?? null, date: m.date, value: m.value, before: m.before }))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.date < b.date ? 1 : a.date > b.date ? -1 : a.what < b.what ? -1 : 1));
}

/* ---------- the block so far ---------- */

const kilosOf = (load, reps, each) => (kgOf(load) + (load?.kgB || 0)) * (load?.pair ? 2 : 1) * reps * (each ? 2 : 1);

/** The block that today falls in. A day done twice counts once, and a class counts as that day's session. Kilos are reps times weight: a pair is two,
    each side is two. Left out: his own bodyweight, holds and carries, and tests, whose reps are kept apart. sure is false if a circuit's weight had to
    be worked out, because no laps were saved with it. */
export function blockSoFar(entries, plan, today) {
  const at = Math.floor(Math.max(0, Math.min(weeksOf(plan) * 7 - 1, daysBetween(plan.start, today))) / 7) + 1, i = plan.blocks.findIndex(b => b.weeks.includes(at)), block = plan.blocks[i];
  const days = calendar(plan).filter(d => block.weeks.includes(d.week + 1)), of = days.filter(d => d.session.type !== 'off').length, end = days[days.length - 1].date;
  const mine = sessionsIn(entries).filter(e => e.day >= days[0].date && e.day <= end && e.day <= today);
  let kilos = 0, seconds = 0, sure = true;
  for (const e of mine) {
    seconds += e.seconds || 0;
    for (const r of e.sets || []) if (r.unit === 'reps') kilos += kilosOf(r.load, r.did, r.each);
    for (const x of circuitsOf(e, plan, entries)) for (const g of x.gone) if (g.reps && kgOf(g.load)) { kilos += kilosOf(g.load, g.reps, g.each); sure &&= x.sure; }
  }
  return { block: i, name: block.name, done: Math.min(of, new Set(mine.map(e => e.key || e.day)).size), of, kilos: Math.round(kilos), minutes: Math.round(seconds / 60), sure };
}
