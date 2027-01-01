/* Time to get from one exercise to the next. Pure: no page, no clock, nothing saved.

     withGaps(segs)                       the same steps, with 5 or 10 seconds put in wherever he has to move and the plan gives him no time to
     withGaps(segs, { inside: true })     the same, taken out of the step before, so the whole is no longer than it was. For a ten minute version

   Ten seconds to change place, such as the rower to the mat, or to pick up a weight. Five when he stays where he is, such as one stretch to the next.
   No gap where there is already a rest, where the step has its own rest in it, or where it is the same thing carrying on.

   A gap is a step like any other, so the clock, the sounds and the record all work as they did: { change: true, kind: 'rest', move: null }. */
import { readStep } from './scene.js';

export const SWAP = 5;                      // seconds to change sides in the middle of a step
const NEAR = 5, FAR = 10;
const FLOOR = new Set(['bridge', 'bear', 'roll', 'side', 'swan', 'twist', 'bug', 'breathe', 'child', 'plank', 'situp', 'hipflex', 'tgu', 'shrimp', 'ab-rollout', 'strap', 'knee-hug', 'lat-stretch']);
const STATION = { row: 'rower', bike: 'bike', walkup: 'treadmill', skip: 'rope', bag: 'bag', pull: 'bar', hang: 'bar', 'negative-pull-up': 'bar', wobble: 'board', halfball: 'half ball', oneleg: 'blocks', overband: 'band', strap: 'floor band', 'db-bench-press': 'bench', 'lat-stretch': 'bench' };
const first = s => s.items ? s.items[0] : s, place = id => STATION[id] || (FLOOR.has(id) ? 'floor' : 'standing');
const sideOf = x => /^\s*(left|right)\b/i.exec(x?.text || '')?.[1].toLowerCase() || null;
export const total = segs => segs.reduce((a, s) => a + (s.seconds || 0), 0);

/** Is there already time to rest at the end of this step? */
function restsInside(s) {
  if (s.items) return false; const r = readStep(s); if (r.thenRest) return true;
  if (!s.hold && !r.upTo) return false; return s.seconds - Math.max(s.hold || 0, r.upTo || 0, ...(s.cues || [])) >= 8;
}
/** Seconds to get from one step to the next. 0: he needs none, or has some already */
export function gapBetween(a, b) {
  if (!a || !b || a.change || b.change || a.kind === 'rest' || b.kind === 'rest' || restsInside(a)) return 0;
  const from = a.items ? a.items[a.items.length - 1] : a, to = first(b); if (!to.move) return 0;
  if (!a.items && !b.items && from.move === to.move) return sideOf(from) === sideOf(to) || from.reps ? 0 : NEAR;      // the same thing carrying on, or rolling over to the other side
  return place(from.move) !== place(to.move) || (b.kind !== 'cool' && (to.kg || to.lb)) ? FAR : NEAR;
}
const gap = (seconds, next) => ({ id: `${next.id}-go`, block: next.block, kind: 'rest', change: true, seconds, move: null, text: '' });

/** 'Swap halfway', with the time to do it. The halves stay as long as they were */
function swapping(s) {
  const half = s.cues?.length === 1 && s.cues[0] * 2 === s.seconds && !s.swap && /swap halfway|each side/i.test(s.text || '') ? s.cues[0] : 0;
  return half ? { ...s, swap: SWAP, seconds: s.seconds + SWAP, cues: [half, half + SWAP] } : s;
}
export function withGaps(segs, { inside = false } = {}) {
  const out = [];
  for (const s of segs) {
    const was = out[out.length - 1]; let n = gapBetween(was, s); if (inside && was?.reps) n = Math.min(n, NEAR); if (inside && was?.items) n = 0;      // never squeeze his reps, or the clock on his rounds
    if (n && !inside) out.push(gap(n, s)); else if (n && was.seconds - n >= 20) { out[out.length - 1] = { ...was, seconds: was.seconds - n }; out.push(gap(n, s)); }
    out.push(inside ? s : swapping(s));
  }
  return out;
}
export const withoutGaps = segs => segs.filter(s => !s.change);
