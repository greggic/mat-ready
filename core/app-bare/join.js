/* The adapter. Everything that makes the plan, the coach, the engine, the voice and the two move files agree lives here,
   with no page in it, so any look can use it as it is. See core/README.md.

   const join = createJoin({ plan, strength, engineMoves, store });
   join.saveCheckin(date, { sleep: 3, soreness: 2, energy: 3 });
   const day = join.day(date);             today's session, ready for engine.load({ segments: day.segments }, day.about)
   const rows = join.rows(engine.result(), engine.state().segments);     what he did, to be corrected by hand
   session.log(join.logExtra(day.about, engine.result(), rows, { effort: 7 }));

   One record, not two: the engine's store holds everything, and the coach's state is worked out from it each time. */

import * as Coach from '../coach.js';
import { readSession, planDay, addDays, daysBetween, isDay } from '../engine.js';

const LB = 0.45359237, copy = x => JSON.parse(JSON.stringify(x)), sum = a => a.reduce((x, y) => x + y, 0);
const NEXT = { 'easy-engine': 2, reset: 4, saturday: 6 };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/* ---------- weights: a load is {kg}, {kg, kgB}, {lb}, {lb, pair} or {} for none ---------- */
export const loadOf = x => x?.kg ? (x.kgB ? { kg: x.kg, kgB: x.kgB } : { kg: x.kg }) : x?.lb ? (x.pair ? { lb: x.lb, pair: true } : { lb: x.lb }) : {};
export const kgOf = l => l?.kg ? l.kg : l?.lb ? +(l.lb * LB).toFixed(1) : 0;
export const loadWords = l => l?.kgB ? `${l.kg}kg and ${l.kgB}kg` : l?.kg ? `${l.kg}kg` : l?.lb ? (l.pair ? `${l.lb}lb pair` : `one ${l.lb}lb dumbbell`) : 'no weight';
const setLoad = (x, l) => { const was = loadWords(loadOf(x)); for (const k of ['kg', 'kgB', 'lb', 'pair']) delete x[k]; Object.assign(x, l); x.text = x.text.replace(was, loadWords(l)); };

/** Is this plan usable with these moves? Returns what is wrong, in words. An empty list means yes. */
export function planProblems(plan, library) {
  const out = [];
  if (!plan || typeof plan !== 'object' || !plan.sessions || !plan.moves || !isDay(plan.start) || !Array.isArray(plan.blocks)) return ['The plan file is not in the shape this app reads.'];
  for (const [id, m] of Object.entries(plan.moves)) { const d = m.drawing || m.standIn; if (d && !library.has(d)) out.push(`${id} asks for a drawing called ${d}, which is in neither move file.`); }
  for (const b of plan.blocks) for (const w of b.weeks) for (let d = 1; d <= 7; d++) {
    const s = plan.sessions[`w${w}d${d}`]; if (!s) { out.push(`w${w}d${d} is missing.`); continue; }
    for (const [name, list] of [['', s.segments], [' (10 minutes)', s.short]]) {
      if (!Array.isArray(list)) { out.push(`w${w}d${d}${name} has no list of segments.`); continue; }
      if (!list.length && s.type === 'off') continue;
      out.push(...readSession({ segments: list }).problems.map(p => `w${w}d${d}${name}: ${p}`));
      for (const x of list.flatMap(g => g.items || [g])) if (x.move && !plan.moves[x.move]) out.push(`w${w}d${d}${name} uses ${x.move}, which the plan does not describe.`);
    }
  }
  return out;
}

/* ---------- making a session shorter ---------- */
const COUNT = /\b(\d+) of (\d+)\b/;
const blocksOf = segs => segs.reduce((a, s) => { const b = a[a.length - 1]; if (b && b.name === s.block) b.segs.push(s); else a.push({ name: s.block, segs: [s] }); return a; }, []);
const secondsOf = segs => sum(segs.map(s => s.seconds || 0));
const minutesRound = s => Math.max(60, Math.round(s / 60) * 60);
const retitle = (block, rounds, seconds) => block.replace(/\d+(?= (?:steady )?rounds\b)/, rounds ?? '$&').replace(/\d+(?= min\b)/, seconds / 60).replace(/^1 (steady )?rounds/, '1 $1round');

/** The coach's eased session, in the plan's own terms: drop the last rounds, two fewer reps, an easy finish. share is how much to keep. */
function ease(segs, session, share, { finishOnly = false } = {}) {
  const out = [], strengthDay = session.type === 'strength', keepOf = (n, light) => Math.max(1 + (light && n > 1 ? 1 : 0), Math.round(n * share));
  for (const { name, segs: b } of blocksOf(copy(segs))) {
    const first = b[0], put = list => out.push(...list), known = /^(Warm-up|Set up|Come down|Get-ups|Test)$/.test(name);
    if (first.kind === 'cool' || (known && name !== 'Get-ups' && name !== 'Test')) { put(b); continue; }
    if (strengthDay && !known && !first.group) {                       // the hard finish
      if (share < 1 || finishOnly) { const s = Math.min(300, secondsOf(b)); put([{ id: first.id, block: 'Easy finish', kind: 'work', seconds: s, move: 'row', text: 'Easy, talking pace. Nothing to beat' }]); } else put(b);
      continue;
    }
    if (finishOnly || share >= 1) { put(b); continue; }
    if (name === 'Test') { put(b.filter(s => ['bikepulse', 'balance'].includes(s.test))); continue; }    // a best effort waits for a good day
    if (first.group) {
      const groups = [...new Set(b.map(s => s.group))], n = keepOf(groups.length, b.some(s => s.light)), stay = groups.slice(0, n);
      put(b.filter(s => stay.includes(s.group)).map(s => {
        if (s.reps) { const r = Math.max(1, s.reps - 2); s.text = s.text.replace(/^\d+ reps?\b/, `${r} ${r === 1 ? 'rep' : 'reps'}`); s.reps = r; }
        s.text = s.text.replace(COUNT, (_, i) => `${i} of ${n}`); return s;
      }));
      continue;
    }
    if (first.kind === 'circuit') {
      put(b.map(s => {
        const rounds = s.rounds ? Math.max(1, Math.round(s.rounds * share)) : null, seconds = minutesRound(s.seconds * share);
        delete s.test; return { ...s, rounds, seconds, block: retitle(s.block, rounds, seconds) };
      }));
      continue;
    }
    const total = +(b.map(s => COUNT.exec(s.text || '')).find(Boolean)?.[2] || 0);
    if (total) {                                                       // 'Round 2 of 3', 'Hard, 4 of 8', 'Minute 3 of 8'
      const n = keepOf(total), list = []; let on = true;
      for (const s of b) { const m = COUNT.exec(s.text || ''); if (m) on = +m[1] <= n; if (on) { s.text = s.text.replace(COUNT, (_, i) => `${i} of ${n}`); list.push(s); } }
      while (list.length && list[list.length - 1].kind === 'rest') list.pop();
      put(list); continue;
    }
    if (name === 'Get-ups') { put(b.slice(0, Math.max(1, Math.round(b.length / 2 * share)) * 2)); continue; }
    if (b.length === 1) put([{ ...first, seconds: minutesRound(first.seconds * share) }]);
    else put(b.slice(0, Math.max(1, Math.round(b.length * share))));
  }
  return out;
}
/** Eased, and inside the time he has. The mat at the end is shortened before the lifting is. */
function easeToFit(segs, session, share, minutes) {
  const limit = minutes ? minutes * 60 : Infinity, cools = segs.filter(s => s.kind === 'cool'), trim = list => list.filter(s => s.kind !== 'cool' || [cools[0], cools[cools.length - 1]].some(c => c.id === s.id));
  for (let s = share; s > 0.15; s -= 0.08) { const a = ease(segs, session, s); if (secondsOf(a) <= limit) return a; if (secondsOf(trim(a)) <= limit) return trim(a); }
  let left = limit; const out = [];
  for (const s of trim(ease(segs, session, 0.15))) { if (s.seconds > left) break; left -= s.seconds; out.push(s); }
  return out;
}

/* ---------- the join itself ---------- */
export function createJoin({ plan, strength, engineMoves, store, coach = Coach }) {
  const library = new Map([...strength.moves, ...engineMoves.moves].map(m => [m.id, m]));
  const problems = planProblems(plan, library), weeks = Math.max(...plan.blocks.flatMap(b => b.weeks)), bells = plan.kit.kettlebellsKg, pairs = plan.kit.dumbbellPairsLb;
  const oneArm = new Set(['rowkb', 'overhead-press', 'half-kneeling-press']), singles = (plan.progression.oneArmSteps || []).filter(x => x.lb).map(x => x.lb);
  const isPair = id => !!plan.moves[id]?.pair, name = id => plan.moves[id]?.name || library.get(id)?.name || id;

  /** The drawing for a move. standIn is true when it is only the nearest one we have, so say so. */
  function drawing(id) {
    const m = plan.moves[id], own = library.get(m ? m.drawing : id), near = own ? null : library.get(m?.standIn);
    return { move: own || near || null, standIn: !!near };
  }
  const steps = id => {
    if (isPair(id)) return [...(plan.moves[id].defaultLb && id !== 'db-bench-press' ? [{}] : []), ...pairs.map(lb => ({ lb, pair: true }))];
    const most = id === 'tgu' ? plan.progression.getUps?.ceilingKg ?? 16 : Infinity;
    return [...bells.filter(kg => kg <= most).map(kg => ({ kg })), ...(oneArm.has(id) ? singles.map(lb => ({ lb })) : [])].sort((a, b) => kgOf(a) - kgOf(b));
  };
  const nearest = (list, kg) => { let i = 0; list.forEach((l, n) => { if (kgOf(l) <= kg + 0.05) i = n; }); return i; };

  /* The coach's numbers, taken from the plan's own ranges, so the two ask for the same reps. No ladder of slower versions: the plan
     says weight first. once: the plan says one good session at the top of the range is enough. Get-ups and carries have no range to
     climb, so finishing one proves little, and they still take two. A pair of dumbbells is looked up in a kit that holds only pairs (see coachFor). */
  const coachMoves = Object.fromEntries([...Object.entries(plan.progression.ranges || {}), ['carry', plan.progression.holds?.carry]].filter(([id, r]) => r && plan.moves[id]).map(([id, [lo, hi]]) => {
    const m = plan.moves[id], body = m.pattern === 'push' && !m.defaultKg && !m.defaultLb, big = ['squat', 'hinge', 'get-up'].includes(m.pattern), once = !body && hi > lo;
    return [id, { name: m.name, start: kgOf(loadOf({ kg: m.defaultKg, lb: m.defaultLb })), sets: 2, lo, hi, once, jump: big ? 0.34 : 0.26, body, dumbbell: oneArm.has(id), ladder: body ? ['as written'] : [], startV: 0, ...(id === 'carry' ? { unit: 'sec', step: 5 } : {}) }];
  }));

  const coachId = s => s.strength ? 'strength-' + s.strength.toLowerCase() : Object.keys(NEXT).find(k => NEXT[k] === s.day) || 'day-' + s.day;
  const weekOf = date => planDay(plan.start, date, weeks);
  const sessionsOf = w => [1, 2, 3, 4, 5, 6, 7].map(d => plan.sessions[`w${w + 1}d${d}`]);
  const coachWeek = w => sessionsOf(w).filter(s => s.type !== 'off').map(s => ({
    day: s.day - 1, id: coachId(s), name: s.name, minutes: s.minutes,
    kind: s.type === 'strength' ? 'strength' : s.day === 4 ? 'mobility' : 'engine', hard: s.type === 'strength' || s.type === 'hard',
    priority: { A: 1, B: 2, C: 3 }[s.strength] ?? { hard: 4, easy: s.day === 4 ? 6 : 5 }[s.type] ?? 9,
    moves: [...new Set(s.segments.map(x => x.move))].filter(id => coachMoves[id]),
  }));

  /* A session from the original app has no coach entry, so it is described by the day it was planned for. */
  function entryOf(e) {
    if (e.coach) return e.coach;
    const d = +(/^w\dd(\d)$/.exec(e.key || '')?.[1] || 0);
    return { date: e.day, id: 'extra', kind: { 1: 'strength', 3: 'strength', 4: 'mobility' }[d] || 'engine', hard: [1, 3, 5, 6].includes(d), version: 'full', minutes: e.seconds ? Math.round(e.seconds / 60) : null, effort: e.effort ?? null };
  }
  const settings = prefix => store.entries().filter(e => e.type === 'setting' && !e.gone && e.name.startsWith(prefix));
  function coachState(date) {
    return coach.newState({
      start: plan.start, week: coachWeek(weekOf(date).week), moves: coachMoves, hold: store.get('hold'), classes: store.get('classes', {}),
      profile: { swingShown: store.get('swingShown', false), pullMax: plan.tests.list.find(t => t.id === 'pullups')?.week1 ?? 3 },
      kit: { kettlebells: bells, dumbbells: singles.map(lb => kgOf({ lb })) },
      checkins: Object.fromEntries(settings('checkin:').map(e => [e.name.slice(8), e.value])),
      log: store.sessions({ done: true }).map(entryOf), tests: store.tests('pullups').map(t => ({ date: t.day, max: t.value })),
    });
  }
  const coachFor = (state, id) => isPair(id) ? coach.newState({ ...state, kit: { kettlebells: pairs.map(lb => kgOf({ lb, pair: true })), dumbbells: [] } }) : state;

  /** What the coach says about one move: {change, back, load, why}. null if it has no numbers for it, or he last did it with no weight. */
  function advice(state, id, date, opts) {
    if (!coachMoves[id]) return null;
    const last = [...state.log].reverse().find(e => e.date < date && e.moves[id])?.moves[id];
    if (!coachMoves[id].body && (!last || !last.kg)) return null;
    const l = coach.nextLoad(coachFor(state, id), id, date, opts); if (!l) return null;
    const list = steps(id), load = coachMoves[id].body ? null : list[nearest(list, l.kg)];
    const words = kg => { const x = list.find(q => Math.abs(kgOf(q) - kg) < 0.06); return x ? loadWords(x) : `${kg}kg`; };
    return { id, name: name(id), change: l.change, back: l.back, load, why: l.why.replace(/(\d+(?:\.\d+)?)kg/g, (_, n) => words(+n)) };
  }

  /* Which weight a segment uses. Lifts share one saved weight per move. Rounds against the clock keep their own, or the squat he lifts
     would turn up in the Grinder. Two bells at once are left as the plan has them. */
  const weightKey = (x, inCircuit) => x.track || (inCircuit ? 'circuit:' + x.move : x.move);
  const weighed = x => !!x.move && !x.kgB && (x.kg || x.lb || (isPair(x.move) && /no weight/.test(x.text || '')));
  function* parts(segs) { for (const s of segs) if (s.items) for (const i of s.items) yield [i, true, s]; else yield [s, false, s]; }
  const savedLoad = key => { const e = store.weights(key).reduce((a, b) => !a || b.updated > a.updated ? b : a, null); return e ? { load: loadOf(e), at: e } : null; };
  const saveWeight = (key, load) => store.setWeight(key, kgOf(load), load.lb ? { lb: load.lb, pair: !!load.pair } : {});

  /** Puts one weight through a whole list of segments: lighter sets stay lighter, by the same number of steps. from is the first index to change. */
  function setWeight(segs, key, load, from = 0) {
    const mine = [...parts(segs.slice(from))].filter(([x, c]) => weighed(x) && weightKey(x, c) === key); if (!mine.length) return segs;
    const list = steps(mine[0][0].move), at = x => nearest(list, kgOf(loadOf(x))), top = Math.max(...mine.map(([x]) => at(x))), to = nearest(list, kgOf(load));
    for (const [x] of mine) { let i = Math.max(0, at(x) + to - top); if (x.light && to > 0) i = Math.min(i, to - 1); setLoad(x, list[i]); }
    return segs;
  }
  function weigh(segs, state, date, mayGoUp) {
    const out = [];
    for (const [x, c] of parts(segs)) {
      const key = weightKey(x, c); if (!weighed(x) || out.some(w => w.key === key)) continue;
      const same = [...parts(segs)].filter(([y, d]) => weighed(y) && weightKey(y, d) === key).map(([y]) => y), list = steps(x.move);
      const planned = list[Math.max(...same.map(y => nearest(list, kgOf(loadOf(y)))))], saved = savedLoad(key), a = c ? null : advice(state, x.move, date, { mayGoUp });
      let load = saved ? list[nearest(list, kgOf(saved.load))] : planned, from = saved ? 'saved' : 'plan', why = null;
      if (a?.load && (a.back || a.change === 'down') && kgOf(a.load) < kgOf(load)) { load = a.load; from = 'coach'; why = a.why; }
      /* one size up at a time. Two would mean he has asked for something lighter since he last used it */
      const up = a?.change === 'up' && kgOf(a.load) > kgOf(load) && !(saved && nearest(list, kgOf(a.load)) - nearest(list, kgOf(load)) > 1) ? { load: a.load, why: a.why } : null;
      setWeight(segs, key, load); out.push({ key, move: x.move, name: name(x.move), circuit: c, load, planned, from, why, up });
    }
    const ups = out.filter(w => w.up); ups.slice(1).forEach(w => { w.up = null; });      // one thing gets heavier at a time
    return out;
  }

  /* ---------- the week: a missed lifting day moves on to the next lifting slot, in order, as PLAN.md asks ---------- */
  function strengthFor(state, date) {
    const w = weekOf(date), from = addDays(plan.start, w.week * 7), done = new Set(state.log.filter(e => e.date >= from && e.date < date).map(e => e.id));
    return sessionsOf(w.week).filter(s => s.strength).sort((a, b) => a.strength < b.strength ? -1 : 1).find(s => !done.has(coachId(s))) || null;
  }
  function planned(state, date, slot) {
    if (!slot || slot.kind === 'class') return null;
    return (slot.kind === 'strength' && strengthFor(state, date)) || sessionsOf(weekOf(date).week).find(s => coachId(s) === slot.id) || null;
  }
  /** The seven days as they stand: {date, name, status: done, missed, off, class or planned, title}. */
  function week(date) {
    const state = coachState(date), w = coach.arrangeWeek(state, date); let left = null;
    const wk = weekOf(date), done = new Set(state.log.filter(e => e.date >= w.monday && e.date <= date).map(e => e.id));
    left = sessionsOf(wk.week).filter(s => s.strength && !done.has(coachId(s))).sort((a, b) => a.strength < b.strength ? -1 : 1);
    const first = left[0], where = [];
    const days = w.days.map(d => {
      const log = store.sessions({ done: true }).filter(e => e.day === d.date), lift = d.status === 'planned' && d.session.kind === 'strength' ? left.shift() : null, s = sessionsOf(wk.week)[d.day];
      if (lift) where.push({ lift, day: d.name, own: s === lift });
      const title = log.length ? log.map(e => e.name || 'Session').join(', ') : d.status === 'class' ? 'Class' : lift ? lift.name : d.status === 'planned' ? d.session.name : d.status === 'missed' ? s.name : '';
      /* what there is, or was, to do that day. Nothing on a day off, even if the plan had something there before it was moved */
      const did = log.length ? sessionsOf(wk.week).find(q => log.some(e => e.coach?.id === coachId(q))) : null;
      const session = d.status === 'off' ? null : did || lift || (d.status === 'planned' && sessionsOf(wk.week).find(q => coachId(q) === d.session.id)) || (s?.type === 'off' ? null : s) || null;
      return { date: d.date, name: d.name, isToday: d.isToday, status: d.status, title, session };
    });
    // The coach says a missed day is gone. The plan moves its lifting on to the next lifting day, so say what really happens.
    const moved = where.find(x => x.lift === first && !x.own), waits = left.map(x => x.name);
    const why = moved && !w.changes.length ? `${first.name} has not been done yet, so it goes on ${moved.day}${waits.length ? `, and ${waits.join(' and ')} waits until next week` : ''}. Nothing else is owed.` : w.why;
    return { days, why };
  }

  const convert = list => list.map((x, i) => ({ id: 'g' + (i + 1), block: 'Ten gentle minutes', kind: 'cool', seconds: x.t, move: x.m, text: x.d }));

  function tune(segs, best) {
    for (const seg of segs) {
      if (seg.items) seg.items = seg.items.map(i => { const { swap, ...rest } = i; return swap && store.get(swap.when, false) ? { move: swap.move, text: swap.text, reps: swap.reps, kg: swap.kg } : rest; });
      const machine = store.get('machine'); if (seg.alt && machine && seg.alt.includes(machine)) { seg.alt = [seg.move, ...seg.alt.filter(a => a !== machine)]; seg.move = machine; }
      if (seg.rule === 'pullups' && seg.reps > Math.max(1, best - 1)) { const r = Math.max(1, best - 1); seg.text = seg.text.replace(/^\d+ reps?\b/, `${r} ${r === 1 ? 'rep' : 'reps'}`); seg.reps = r; }
    }
  }
  const testsIn = segs => [...new Set(segs.map(x => x.test).filter(Boolean))].map(id => plan.tests.list.find(x => x.id === id)).filter(Boolean);
  /** A session on a day still to come, done in full, with the weights as they stand on date. */
  function preview(s, date) {
    const state = coachState(date), segs = copy(s.segments); tune(segs, state.tests[state.tests.length - 1]?.max ?? state.profile.pullMax); const weights = weigh(segs, state, date, false);
    return { date, session: s, version: 'full', segments: segs, weights, effort: s.effort, minutes: Math.round(secondsOf(segs) / 60), tests: testsIn(segs) };
  }

  /** Everything the page needs for one day. segments is null when there is nothing to do at home. */
  function day(date, { atMost = 'full' } = {}) {
    const pos = weekOf(date), state = coachState(date), t = coach.today(state, date, { atMost });
    const base = { date, pos, state, coach: t, version: t.version, why: t.why, notes: [...t.notes], classToday: t.classToday, session: null, segments: null, weights: [], effort: null, minutes: 0, tests: [] };
    if (pos.after) return { ...base, version: 'rest', why: `The ${weeks} weeks are done.`, over: true };
    const s = planned(state, date, t.session); if (!s) return base;
    base.session = s; if (t.version === 'rest') return base;
    let { version, why } = base;
    // The plan has already made its easier weeks easier. The coach would cut them a second time.
    const eases = t.trace.filter(r => r.hit && r.limit === 'eased');
    const planEasy = version === 'eased' && atMost !== 'eased' && s.easierWeek && eases.length > 0 && eases.every(r => r.id === 'easy-week');
    if (planEasy) why = 'This is the easier week, and the plan has already made it lighter, so do it as written.';
    const slotDay = coach.weekday(date) + 1, late = s.strength && s.day < slotDay, gentle = t.readiness.poor.length >= 2 || state.checkins[date]?.flag === 'pain';
    if (late && version === 'full' && !t.session.movedFrom) why = `${DAYS[s.day - 1]}'s session is still to do, so it comes first. ${why}`;
    let segs;
    if (version === 'min') segs = gentle ? convert(t.minimum) : copy(s.short);
    else if (version === 'eased' && !planEasy) segs = easeToFit(s.segments, s, t.setsShare, state.checkins[date]?.minutes);
    else segs = copy(s.segments);
    const easyFinish = late && slotDay === 5 && version === 'full';      // the hard one is tomorrow
    if (easyFinish) { segs = ease(segs, s, 1, { finishOnly: true }); base.notes.push('An easy finish today, because Saturday is the hard one.'); }
    if (version === 'min' && !gentle && s.short[0]?.kind === 'work' && s.type === 'strength') base.notes.push('There is no warm-up in this one, so make the first round light and slow.');
    // Swings only once he has been shown, the machine he has picked, and no pull-up set at his limit.
    const best = t.pull?.max ?? state.tests[state.tests.length - 1]?.max ?? state.profile.pullMax;
    tune(segs, best);
    const mayGoUp = t.mayGoUp && version === 'full', weights = weigh(segs, state, date, mayGoUp);
    const effort = version === 'full' || planEasy ? s.effort : Math.min(t.effort ?? s.effort, s.effort), minutes = Math.round(secondsOf(segs) / 60);
    const tests = testsIn(segs);
    const id = coachId(s), entry = coach.entryFor({ ...t, session: { ...t.session, id, kind: t.session.kind, hard: t.session.hard }, minutes, pull: null, loads: [], back: t.back || weights.some(w => w.from === 'coach') });
    const about = { key: `w${s.week}d${s.day}`, name: s.name, date, version, planned: { minutes, effort }, weights: weights.map(({ key, move, load, from, planned: p }) => ({ key, move, load, from, planned: p })), base: entry };
    return { ...base, session: s, version, planEasy, why, segments: segs, weights, effort, minutes, tests, about, alt: segs.find(x => x.alt) ? [segs.find(x => x.alt).move, ...segs.find(x => x.alt).alt] : null };
  }

  /* ---------- after the session ---------- */

  /** One row for each set, in order: {index, move, name, key, load, unit, target, did, each, light}. did starts as what was asked for, or 0
      if he was there for under 10 seconds. Nobody counted the reps, so the page must ask him to put them right. */
  function rows(result, segments) {
    return (result?.segments || []).flatMap((r, index) => {
      const s = segments[index]; if (!s || s.items || s.test || s.kind !== 'work' || !(s.reps || s.hold)) return [];
      const target = s.reps || s.hold, there = r.why === 'time' || r.seconds >= 10;
      return [{ index, move: s.move, name: name(s.move), key: weightKey(s, false), load: loadOf(s), unit: s.reps ? 'reps' : 'seconds', target, did: there ? target : 0, each: !!s.each, light: !!s.light, side: /^\s*(left|right)\b/i.exec(s.text || '')?.[1].toLowerCase() || null }];
    });
  }
  /** What to hand to session.log(): the coach's entry and his sets go in the same record as the engine's result. */
  function logExtra(about, result, rows = [], { effort = null } = {}) {
    const moves = {}, minutes = Math.round((result?.seconds || 0) / 60), work = rows.filter(r => !r.light && r.did > 0);
    for (const id of new Set(work.map(r => r.move))) {
      if (!coachMoves[id]) continue;
      const mine = work.filter(r => r.move === id), kg = Math.max(...mine.map(r => kgOf(r.load))), sets = mine.filter(r => kgOf(r.load) === kg);
      moves[id] = { kg: coachMoves[id].body || !kg ? null : kg, v: 0, reps: sets.map(r => r.did) };
    }
    const pulls = rows.filter(r => r.move === 'pull'), base = about?.base || { date: about?.date, id: 'extra', version: 'full' };
    const entry = { ...base, minutes, effort, moves, ...(pulls.some(r => r.did) ? { pull: { target: sum(pulls.map(r => r.target)), reps: pulls.map(r => r.did).filter(Boolean) } } : {}) };
    if (result?.early && entry.kind === 'strength' && !Object.keys(moves).length && !entry.pull) { entry.id = 'extra'; entry.version = 'min'; }      // he never got to the lifting, so that day is still to do
    return { effort, coach: entry, sets: rows.map(({ index, name: n, ...r }) => r), base: undefined, weights: undefined };
  }
  /** Call after logging. A weight the coach brought down is kept, so the next session starts from it. */
  function settle(about) { for (const w of about?.weights || []) if (w.from === 'coach') saveWeight(w.key, w.load); }
  /** What each lift does next time, assuming a good day. The coach has its own idea of the next rep target. The plan sets the reps, so only
      the weight is passed on. */
  function nextTime(date) {
    const state = coachState(date), ids = [...new Set(state.log.filter(e => e.date === date).flatMap(e => Object.keys(e.moves)))];
    return ids.map(id => advice(state, id, addDays(date, 1), {})).filter(Boolean).filter(a => a.change !== 'same' || a.load).map(a => a.change === 'same' ? { ...a, why: `Stay with ${loadWords(a.load)}. The plan sets the reps.` } : a);
  }
  const logTest = (id, value, date) => store.addTest(id, value, { on: date });

  function saveCheckin(date, answers) {
    const was = coachState(date), now = coach.checkIn(was, date, answers);
    store.set('checkin:' + date, now.checkins[date] || null);
    if (now.hold !== was.hold) store.set('hold', now.hold);
  }
  const clearHold = () => store.set('hold', null);
  const checkin = date => store.get('checkin:' + date);
  /** A class he went to. It counts as the day's session. */
  function logClass(date, { minutes = 60, effort = null } = {}) {
    const t = coach.today(coachState(date), date), entry = { ...coach.entryFor(t), minutes, effort };
    return store.addSession({ done: true, seconds: minutes * 60 }, { name: 'Class', effort, coach: entry });
  }

  return { plan, problems, library, weeks, coachMoves, drawing, name, steps, weightKey, weighed, setWeight, saveWeight, savedLoad, coachState, unknown: date => coach.unknownMoves(coachState(date)), day, preview, week, rows, logExtra, settle, nextTime, logTest, saveCheckin, clearHold, checkin, logClass, daysBetween };
}
