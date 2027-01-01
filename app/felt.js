/* How each move felt: too easy, too hard, too long, too short. He taps only what was off, at the end of a workout. Pure, but for act(), which saves.

   It is kept with the session as felt: { all: ['long'], goblet: ['easy'], 'stretch:strap': ['long'] }. 'all' is the whole workout. Nothing tapped, nothing kept.

   What it does by itself
     a weight that was too heavy goes down one size next time. Too light and it goes up one, if it was a full session
     a move with no weight loses a rep or two when it was too hard, and gains them when it was too easy
     a stretch that was too long is held for less next time, and one that was too short for more
     everything else is kept with the session, and goes in what he sends from 'Tell us what you think' */
import { HOLDS, HOLD, BLOCK } from './stretch.js';
import { kgOf, loadOf, loadWords } from '../core/app-bare/join.js';

export const SAID = { easy: 'too easy', hard: 'too hard', long: 'too long', short: 'too short' };
const OTHER = { easy: 'hard', hard: 'easy', long: 'short', short: 'long' }, NOT = new Set(['ready', 'walk', 'breathe']);
const cap = s => s[0].toUpperCase() + s.slice(1), isStretch = k => k.startsWith('stretch:'), moveOf = k => k.replace('stretch:', '');

/** What he did, to be asked about: [{ key, move, stretch }], each once, in the order he did them. Under ten seconds is not doing it */
export function askAbout(result, segments) {
  const out = [], add = (move, stretch) => { const key = (stretch ? 'stretch:' : '') + move; if (move && !NOT.has(move) && !out.some(x => x.key === key)) out.push({ key, move, stretch }); };
  (result?.segments || []).forEach((r, i) => {
    const s = segments[i]; if (!s || s.change || s.kind === 'rest' || r.seconds < 10) return;
    if (!s.items) return add(s.move, s.block === BLOCK);
    const c = result.circuits.find(x => x.index === i); s.items.slice(0, c?.rounds ? undefined : Math.max(1, c?.items || 0)).forEach(x => add(x.move, false));
  });
  return out;
}
/** One tap: on, off, or over from the opposite. Gives back a new one */
export function tap(felt, key, what) {
  const was = felt[key] || [], now = was.includes(what) ? was.filter(x => x !== what) : [...was.filter(x => x !== OTHER[what]), what], out = { ...felt, [key]: now }; if (!now.length) delete out[key]; return out;
}
export const okay = f => f == null || (typeof f === 'object' && !Array.isArray(f) && Object.values(f).every(l => Array.isArray(l) && l.every(x => SAID[x])));
/** ['The whole workout: too long', 'Goblet squat: too easy'] */
export const inWords = (felt, name) => Object.entries(felt || {}).map(([k, l]) => `${k === 'all' ? 'The whole workout' : name(moveOf(k)) + (isStretch(k) && ['squat', 'swan', 'twist', 'child'].includes(moveOf(k)) ? ' stretch' : '')}: ${l.map(x => SAID[x]).join(' and ')}`);

/** Puts it to work, once, when he saves. Gives back what changes: [{ move, name, why }] */
export function act(felt, { join, store, segments, rows, version, circuits = [], knobs = [], week }) {
  const out = [], holds = { ...store.get('holds', {}) }; let held = false;
  for (const [k, l] of Object.entries(felt || {})) {
    const move = moveOf(k); if (k === 'all') continue;
    if (isStretch(k)) {
      const by = l.includes('long') ? -1 : l.includes('short') ? 1 : 0, was = join.holdFor(move), at = Math.max(0, HOLDS.indexOf(was)), to = HOLDS[Math.min(HOLDS.length - 1, Math.max(0, at + by))]; if (!by || to === was) continue;
      holds[move] = to; held = true; out.push({ move, name: join.name(move), why: by < 0 ? 'a shorter hold from now on.' : 'a longer hold from now on.' }); continue;
    }
    const by = l.includes('hard') ? -1 : l.includes('easy') && version === 'full' ? 1 : 0; if (!by) continue;
    /* The heaviest he used. A lift and the same move against the clock each have their own weight */
    const used = new Map(), saw = (key, load, clock) => { if (kgOf(load) && !load.kgB && !(used.has(key) && kgOf(used.get(key).load) >= kgOf(load))) used.set(key, { load, clock }); };
    for (const r of rows) if (r.move === move && !r.light && r.did) saw(r.key, r.load, false);
    for (const c of circuits) if (c.rounds || c.items) for (const x of segments[c.index]?.items || []) if (x.move === move && join.weighed(x)) saw(join.weightKey(x, true), loadOf(x), true);
    for (const [key, { load, clock }] of used) {
      const all = join.steps(move), at = all.findIndex(x => kgOf(x) === kgOf(load)), to = all[at + by], now = join.savedLoad(key)?.load; if (at < 0 || !to) continue;
      const gone = now && (by < 0 ? kgOf(now) <= kgOf(to) : kgOf(now) >= kgOf(to)); if (!gone) join.saveWeight(key, to);      // already moved that far during the workout
      out.push({ move, name: join.name(move) + (clock ? ', against the clock' : ''), why: `${loadWords(gone ? now : to)} next time, as ${loadWords(load)} was ${by < 0 ? 'too hard' : 'too easy'}.` });
    }
    /* No weight to change, so the reps do it: one where there are few, two where there are more */
    if (!used.size && join.setNumber) for (const q of knobs) if (q.kind === 'reps' && q.move === move) { const to = Math.max(1, q.now + by * (q.now < 6 ? 1 : 2)); if (to === q.now) continue; join.setNumber(q.key, to, q.plan, week); out.push({ move, name: join.name(move) + (/^reps:circuit:/.test(q.key) ? ', against the clock' : ''), why: `${to} ${to === 1 ? 'rep' : 'reps'} next time, as ${q.now} ${q.now === 1 ? 'was' : 'were'} ${by < 0 ? 'too hard' : 'too easy'}.` }); }
  }
  if (held) store.set('holds', holds); return out.map(x => ({ ...x, why: cap(x.why) }));
}
