/* The end of a workout: stretches for the muscles that workout used, and nothing else.

     const segs = finishWith(day.segments, about);                         before he starts, from the steps he is about to be given
     const segs = finishWith(state.segments, about, { did, from: i });     as he gets there, from what he really did. did: seconds of work, by step

   about(id) says which muscles a move works: { name, main: [ids], help: [ids], strength }. Pure: no page, no clock, nothing saved.

   How it chooses
   1. Every step he does adds its minutes to the muscles it works: all of them to the main ones, some to the ones that help. Lifting counts for
      more than steady work, a warm-up for less, and each move in a circuit gets its share of the time.
   2. The stretch that covers the most of that goes in first, those muscles are then mostly dealt with, and it looks again.
   3. On a day that used few muscles, such as the bike, the ones that worked hardest get two minutes in place of one.
   4. They are put in an order that goes standing, kneeling, floor, so he gets down once.
   The plan's own ten minutes on the mat set how long it all takes, so the workout is never longer or shorter for it. */

import { MUSCLES } from './muscles.js';

/* what each stretch reaches, 0 to 1, and where he is for it: 0 standing, 1 kneeling, 2 on his front, 3 sitting, 4 on his back. The rest of what is known about it is in the move file */
export const STRETCHES = {
  'thigh-stretch': { at: 0, for: { quads: 1, 'hip-flexors': .3 } },
  'calf-stretch': { at: 0, for: { calves: 1, ankles: .6, shins: .2 } },
  'chest-opener': { at: 0, both: true, for: { chest: 1, 'front-shoulders': .9, biceps: .5 } },
  'triceps-stretch': { at: 0, for: { triceps: 1, lats: .15 } },
  'cross-body': { at: 0, for: { 'rear-shoulders': 1, 'side-shoulders': .9, 'upper-back': .4 } },
  'round-reach': { at: 0, both: true, for: { 'upper-back': 1, 'rear-shoulders': .4 } },
  'forearm-stretch': { at: 0, for: { forearms: 1, biceps: .3 } },
  'neck-stretch': { at: 0, for: { 'upper-traps': 1 } },
  'side-bend': { at: 0, for: { obliques: 1, lats: .4, serratus: .6 } },
  squat: { at: 0, both: true, for: { adductors: 1, ankles: .5, 'lower-back': .2 } },
  hipflex: { at: 1, for: { 'hip-flexors': 1, quads: .3 } },
  'lat-stretch': { at: 1, both: true, for: { lats: 1, 'upper-back': .4, triceps: .3 } },
  'knee-hug': { at: 4, for: { glutes: 1, 'side-glutes': .6, 'lower-back': .5 } },
  strap: { at: 4, for: { hamstrings: 1, calves: .3 } },
  swan: { at: 2, both: true, for: { abs: 1, 'hip-flexors': .2 } },
  twist: { at: 3, for: { obliques: .8, 'lower-back': .3, 'upper-back': .2 } },
  child: { at: 1.5, both: true, for: { 'lower-back': 1, lats: .3 } },
};
/** What a stretch reaches, for Form tips: { main, help } or null */
export const reaches = id => { const s = STRETCHES[id]; return s ? { main: Object.keys(s.for).filter(m => s.for[m] >= .75), help: Object.keys(s.for).filter(m => s.for[m] < .75) } : null; };
/** These are only ever stretches. The others are exercises too, and are stretches when they come at the end */
export const onlyStretch = id => !!STRETCHES[id] && !['squat', 'swan', 'twist'].includes(id);
export const BLOCK = 'Stretch';
const HELPS = .35, LIFTING = 2, WARMING = .3, DEALT = .85, HALF = .5, WORTH = .1, MOST = 120, STEP = 60;

/** What the steps before the mat asked of each muscle: Map of muscle to { score, main: it did the work of a lift, by: Map of move name to how much it did, those that work it directly first }. did: how long he spent on each, if it is known */
export function asked(segs, about, did = null) {
  const need = new Map(), put = (id, minutes) => {
    const m = id && about(id); if (!m || !(minutes > 0)) return; const k = minutes * (m.strength ? LIFTING : 1);
    for (const [list, share] of [[m.main, 1], [m.help, HELPS]]) for (const muscle of list || []) { const n = need.get(muscle) || { score: 0, main: false, by: new Map() }; n.score += k * share; if (share === 1 && m.strength) n.main = true; n.by.set(m.name, (n.by.get(m.name) || 0) + k * (share === 1 ? 1 : .01)); need.set(muscle, n); }
  };
  segs.forEach((s, i) => { if (s.kind === 'cool' || s.kind === 'rest') return; const t = (did ? did[i] || 0 : s.seconds || 0) / 60 * (s.kind === 'warm' ? WARMING : 1); if (s.items) s.items.forEach(x => put(x.move, t / s.items.length)); else put(s.move, t); });
  return need;
}

/** Which stretches, for how long, and what each is for: [{ move, seconds, muscle, after }] */
export function choose(need, seconds) {
  const first = pick(need, seconds, STEP); if (!first.owed) return first.list;
  /* more muscles lifted than there are minutes: the same time cut a little finer, never under 25 seconds a side */
  for (let n = Math.floor(seconds / STEP) + 1; seconds / n >= 50; n++) { const step = seconds / n; if (step % 2) continue; const next = pick(need, seconds, step); if (next.owed < first.owed) return next.list; }
  return first.list;
}
function pick(need, seconds, size) {
  const left = new Map([...need].map(([m, n]) => [m, n.score])), picked = new Map(), worth = id => Object.entries(STRETCHES[id].for).reduce((a, [m, c]) => a + (left.get(m) || 0) * c, 0);
  const covers = (id, m) => (STRETCHES[id].for[m] || 0) >= HALF, owed = new Set([...need].filter(([m, n]) => n.main && Object.keys(STRETCHES).some(id => covers(id, m))).map(([m]) => m));
  let room = Math.floor(seconds / size), first = 0;
  for (; room > 0; room--) {
    /* every muscle that did the work of a lift is stretched, if there is time for them all: once there is only just enough left, the rest are kept for them */
    const must = owed.size && room <= owed.size;
    let best = null, most = 0; for (const id of Object.keys(STRETCHES)) { if (must && ![...owed].some(m => covers(id, m))) continue; const w = worth(id); if (w > most + 1e-9 && (picked.get(id) || 0) + size <= MOST) { most = w; best = id; } }
    if (!best) break; first ||= most;
    if (!must && ![...owed].some(m => covers(best, m)) && most < first * WORTH && !picked.has(best) && picked.size >= 3) {                          // hardly used: better to give the time to one that was
      const again = [...picked].filter(([, s]) => s + size <= MOST).map(([id]) => [id, Object.entries(STRETCHES[id].for).reduce((a, [m, c]) => a + (need.get(m)?.score || 0) * c, 0)]).sort((a, b) => b[1] - a[1])[0]; if (again) best = again[0];
    }
    for (const m of [...owed]) if (covers(best, m)) owed.delete(m);
    picked.set(best, (picked.get(best) || 0) + size); for (const [m, c] of Object.entries(STRETCHES[best].for)) if (left.has(m)) left.set(m, left.get(m) * (1 - c * DEALT));
  }
  return { owed: owed.size, list: [...picked].map(([move, s]) => {
    /* called after what it reaches best, unless he only worked something else it reaches well */
    const all = Object.entries(STRETCHES[move].for), top = all.find(([, c]) => c === Math.max(...all.map(x => x[1])))[0], [most, share] = all.filter(([m]) => need.has(m)).sort(([a, x], [b, y]) => need.get(b).score * y - need.get(a).score * x)[0];
    const used = need.has(top) ? top : most, muscle = need.has(top) || share < .4 ? top : most, by = [...need.get(used).by].sort((a, b) => b[1] - a[1]);
    return { move, seconds: s, muscle, after: by[0][0], got: need.get(most).score };
  }).sort((a, b) => STRETCHES[a.move].at - STRETCHES[b.move].at || b.got - a.got) };
}

/** The same steps, with the time on the mat spent on what they worked. Left alone if there is nothing to go on, or no time on the mat */
export function finishWith(segs, about, { did = null, from = -1 } = {}) {
  const at = segs.findIndex(s => s.kind === 'cool' && (s.block === 'Pilates' || s.block === BLOCK)); if (at < 1) return segs;
  const mat = segs.slice(at); if (mat.some(s => s.kind !== 'cool')) return segs;
  const need = asked(segs.slice(0, at), about, did); if (!need.size) return segs;
  const total = mat.reduce((a, s) => a + s.seconds, 0), breathe = total >= 300 ? 60 : 0, list = choose(need, total - breathe); if (!list.length) return segs;
  const calm = total - breathe - list.reduce((a, x) => a + x.seconds, 0), step = (x, i) => ({ id: `t${i + 1}`, block: BLOCK, kind: 'cool', ...x });
  const out = [
    ...(breathe ? [{ seconds: breathe, move: 'breathe', text: 'Settle your breathing' }] : []),
    ...list.map(x => { const why = `${MUSCLES[x.muscle]}, after the ${x.after.toLowerCase().replace('turkish', 'Turkish')}`; return STRETCHES[x.move].both ? { seconds: x.seconds, move: x.move, text: `Slow breaths. ${why}` } : { seconds: x.seconds, move: x.move, text: `Swap halfway. ${why}`, cues: [x.seconds / 2] }; }),
    ...(calm >= 1 ? [{ seconds: calm, move: 'child', text: 'Let go. Slow breaths' }] : []),
  ].map(step);
  /* As he gets there, the step he is on stays as it is and only what is still to come can change */
  if (from >= at) { const keep = segs.slice(0, from + 1); if (from !== at || !breathe || segs[at].move !== 'breathe' || segs[at].seconds !== breathe) return segs; return [...keep, ...out.slice(1)]; }
  return [...segs.slice(0, at), ...out];
}
