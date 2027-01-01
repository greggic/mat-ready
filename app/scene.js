/*
  What the workout screen should show and say, worked out from core/engine.js state(). Pure: no page, no clock of its own, nothing saved.

    const scene = sceneFrom(engine.state(), { name: join.name, plan, lead: lead(...), draw: join.drawing, reduced });
    view.show(scene);      // follow.js

  extra, all optional
    name      a function, id -> 'Goblet squat', or the name itself. Without it, plan.moves is used
    plan      plan.json, for names
    lead      facts.lead(): { words: '0:21 ahead of last week' }. Only shown on a circuit
    draw      a function, id -> join.drawing(id): { move: null } means there is no drawing of it, { standIn: true } is said on screen
    rested    true when he has told the app his reps are done: the rest of the time then shows as a rest
    reduced   true: no breathing in and out

  The scene, as in BUILD.md, and a little more
    mode, lines, detail, load, side, clock, clockMeans, lastTen, heat, round { now, of, label }, next { lines, amount, detail, load, tag, move }, figure, breath, note
    names     every sensible way to break the move across lines: [['BULGARIAN SPLIT SQUAT'], ['BULGARIAN', 'SPLIT SQUAT'], ...]. The screen picks what reads biggest
    amount    the detail, side and load as separate big pieces, most important first: [{ role: 'reps', t: '8 REPS' }, { role: 'each', t: 'EACH SIDE' }, { role: 'load', t: '16KG' }]
    clockTag  the words beside the clock, always there, so the number is never bare. They say what it counts: this side, both sides, or the rest as well. Never
              'left', which could be a side
    split     how far through the step he changes sides, 0 to 1, or null. The bar has a cut in it there
    change    true while he gets from one exercise to the next (change.js)
    id        changes when the step, the side or the round does. The same id means the same screen with a newer clock
    key       which step this is. next.key is the key the next one will have, so two scenes can be told apart
    move      the move's id, or null when he is not doing one
    p         how far through this step, 0 to 1. The clock grows with it
    showNext  'big' | 'strip' | null. A set with work in it always has the strip, so he can fetch the next bell in time
    figure    who to show moving, or null: { id, from, mirror, standIn, ahead, then }. The move he is doing, for as long as he does it. Resting or setting up, the one
              that comes next (ahead: true). from: how many seconds of it have gone. mirror: his left side, or his other side, as the drawings are right-handed
    next.then true when only the effort changes: the words are then THEN HARD, or THEN EASY
    lead      words, or null
    was       when paused: the scene underneath

  Every word in the plan's text ends up in one of these, and nothing is cut short. One thing is dropped: the choice of machine, which he has made by then.
*/

export const IN = 4, BREATH = 10;     // seconds: breathing in, and one whole breath
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mmss = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const sum = a => a.reduce((x, y) => x + y, 0), up = s => s.toUpperCase().replace(/'/g, '’'), cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- names across lines ---------- */

/* How wide a letter is, for choosing breaks. A fixed table, on purpose: the choice must not change when the web font arrives. */
const LETTER = { I: .5, J: .85, L: .77, E: .82, F: .78, T: .84, M: 1.5, W: 1.56, ' ': .42, '-': .6, '.': .45, ',': .45, ':': .48, '’': .4 };
export const wide = t => sum([...t].map(c => LETTER[c] ?? 1));
const HANG = /^(?:and|of|or|on|a|an|the|from|your|to|for|with)$/i;      // words that should not end a line

const cache = new Map();
/** 'Bulgarian split squat' -> one entry for each number of lines, up to four, each the most even break there is. */
export function breakName(name) {
  const key = String(name || '').trim(); if (cache.has(key)) return cache.get(key);
  const words = up(key).split(/\s+/).filter(Boolean), out = [];
  if (!words.length) return [];
  if (words.length === 1) {
    out.push([words[0]]);
    const h = words[0].split('-'); if (h.length === 2) out.push(h);                       // PULL-UP, or PULL over UP
  } else {
    // a long hyphenated word may also break after its hyphen
    const bits = words.flatMap(w => { const i = w.indexOf('-'); return w.length > 11 && i > 0 ? [{ t: w.slice(0, i + 1), tight: true }, { t: w.slice(i + 1) }] : [{ t: w }]; });
    for (let k = 1; k <= Math.min(4, bits.length); k++) {
      let best = null, bestCost = Infinity;
      const go = (from, left, lines) => {
        if (!left) { if (from < bits.length) return; const cost = Math.max(...lines.map(l => wide(l.t))) + sum(lines.slice(0, -1).map(l => (l.tight ? 1.6 : 0) + (HANG.test(l.t.split(' ').pop()) ? 3 : 0))) + .02 * wide(lines[0].t); if (cost < bestCost) { bestCost = cost; best = lines.map(l => l.t); } return; }
        for (let to = from + 1; to <= bits.length - left + 1; to++) { const part = bits.slice(from, to); go(to, left - 1, [...lines, { t: part.map((b, i) => b.t + (i < part.length - 1 && !b.tight ? ' ' : '')).join(''), tight: part[part.length - 1].tight }]); }
      };
      go(0, k, []); if (best) out.push(best);
    }
  }
  cache.set(key, out); return out;
}

/* ---------- reading the words of a step ---------- */

const SENTENCE = /.+?(?:[.?!](?=\s|$)|$)/g;
/** Takes the text of one segment or one circuit move to pieces. What it does not know becomes the note, word for word. */
export function readStep(x, { short = true } = {}) {
  const r = { reps: null, each: null, load: null, side: null, hold: null, words: null, round: null, thenRest: false, note: '', upTo: null, twice: null };
  let text = String(x?.text || '').trim();
  const twice = /^(\d+) sec, step down, (\d+) sec again\.?\s*/i.exec(text); if (twice) { r.twice = [+twice[1], +twice[2]]; text = text.slice(twice[0].length); }
  const each = w => 'EACH ' + (w || 'side').toUpperCase(), notes = [];
  for (const raw of text.match(SENTENCE) || []) {
    const s = raw.trim(); if (!s || (x.alt && /same one all session/i.test(s))) continue;
    const end = /[.?!]$/.test(s) ? s.slice(-1) : '.', kept = [];
    for (const c of s.replace(/[.?!]$/, '').split(/,\s+/)) {
      let m;
      if (m = /^(\d+) (slow )?reps?(?: each (side|arm|leg))?$/i.exec(c)) { r.reps = `${m[1]} ${m[2] ? 'SLOW ' : ''}${+m[1] === 1 ? 'REP' : 'REPS'}`; if (m[3]) r.each = each(m[3]); }
      else if (x.reps && (m = /^(\d+) [a-z-]+s$/i.exec(c)) && +m[1] === x.reps) r.reps = `${m[1]} REPS`;
      else if (m = /^(\d+(?:\.\d+)?)kg(?: and (\d+(?:\.\d+)?)kg)?$/i.exec(c)) r.load = m[2] ? `${m[1]}KG AND ${m[2]}KG` : `${m[1]}KG`;
      else if (m = /^(\d+)lb pair$/i.exec(c)) r.load = `${m[1]}LB PAIR`;
      else if (m = /^one (\d+)lb dumbbell$/i.exec(c)) r.load = `ONE ${m[1]}LB DUMBBELL`;
      else if (/^no weight$/i.test(c)) r.load = 'NO WEIGHT';
      else if (/^then rest$/i.test(c)) r.thenRest = true;
      else if (/^both (arms|legs) at once$/i.test(c)) r.words = up(c);
      else if (m = /^(round |minute )?(\d+) of (\d+)$/i.exec(c)) r.round = { now: +m[2], of: +m[3], label: m[1] ? cap(m[1].trim().toLowerCase()) : 'Round' };
      else if (m = /^(left|right) (arm|leg|side)$/i.exec(c)) r.side = up(c);
      else if (m = /^(\d+) ?m$/i.exec(c)) r.reps = `${m[1]}M`;
      else if (m = /^up to (\d+) sec$/i.exec(c)) { r.upTo = +m[1]; r.words = up(c); }
      else if ((m = /^(\d+) (sec|min)(?:ond|ute)?s?(?: each (side|arm|leg))?(?: (steady|hard|easy))?$/i.exec(c)) && r.hold == null) {
        const n = +m[1] * (/^min/i.test(m[2]) ? 60 : 1); if (m[4]) r.words = up(m[4]);
        if (n !== x.seconds || m[3] || x.sides) { r.hold = n; r.reps = `${m[1]} ${m[2].toUpperCase()}`; if (m[3]) r.each = each(m[3]); }      // the whole length needs no saying: the clock does
      } else kept.push(c);
    }
    if (!kept.length) continue;
    // A few plain words with nothing to count are worth saying big: 'Easy pace', 'Sit tall', 'Hard'
    if (short && !notes.length && !r.words && !r.reps && !r.hold && !x.reps && !x.test && kept[0].length <= 17 && end !== '?') { r.words = up(kept.shift()); if (!kept.length) continue; }
    notes.push(cap(kept.join(', ')) + end);
  }
  if (x?.reps && !r.reps) r.reps = `${x.reps} ${x.reps === 1 ? 'REP' : 'REPS'}`;
  if (x?.reps && x.each && !r.each && !r.side) r.each = 'EACH SIDE';
  if (x?.metres && !r.reps) r.reps = `${x.metres}M`;
  if (!r.load && x?.kg) r.load = x.kgB ? `${x.kg}KG AND ${x.kgB}KG` : `${x.kg}KG`;
  if (!r.load && x?.lb) r.load = x.pair ? `${x.lb}LB PAIR` : `ONE ${x.lb}LB DUMBBELL`;
  if (x?.hold && !r.hold) { r.hold = x.hold; r.reps = `${x.hold} SEC`; if (x.each) r.each = 'EACH SIDE'; }
  if (x?.test && !r.reps && !r.words) r.words = 'TEST';
  r.note = notes.join(' ');
  return r;
}
const amountOf = r => [r.side && { role: 'side', t: r.side }, r.reps && { role: 'reps', t: r.reps }, r.each && { role: 'each', t: r.each }, r.load && { role: 'load', t: r.load }, r.words && { role: 'words', t: r.words }].filter(Boolean);
/* once the screen says which side he is on, 'each side' has nothing left to say */
const sided = (t, a) => [{ role: 'side', t }, ...a.filter(x => x.role !== 'side' && x.role !== 'each')];
const detailOf = a => a.filter(x => ['reps', 'each', 'words', 'breath'].includes(x.role)).map(x => x.t).join(' ') || '';

/* ---------- the scene ---------- */

const ONE = 'SIDE 1 OF 2', TWO = 'SIDE 2 OF 2', THIS1 = 'on this side, then swap', THIS2 = 'on this side, then done', start0 = g => ({ rest: 'rest', cool: 'cool', warm: 'warm' })[g.kind];

const namer = extra => { const m = extra.plan?.moves || {}; return id => (typeof extra.name === 'function' ? extra.name(id) : null) || m[id]?.name || cap(String(id || '').replace(/-/g, ' ')); };

/** Which side a step is for, when the plan gives each side a step of its own */
const sideOf = x => /^\s*(left|right)\b/i.exec(x?.text || '')?.[1].toLowerCase() || null;

/** What to have ready for the steps from here to the next break: '12kg and 16kg for the kickstand deadlift' */
function kitFor(segs, from, nameOf) {
  const out = new Map();
  for (const s of segs.slice(from + 1)) {
    if (s.move === 'ready' || s.move === 'walk' || s.kind === 'cool') break;
    for (const x of s.items || [s]) { const l = readStep(x).load; if (!x.move || !l || l === 'NO WEIGHT') continue; if (!out.has(x.move)) out.set(x.move, new Set()); out.get(x.move).add(l.toLowerCase()); }
  }
  return out.size ? `Get out: ${[...out].map(([id, l]) => `${[...l].join(' and ')} for the ${nameOf(id).toLowerCase()}`).join(', ')}.` : '';
}

function nextOf(x, nameOf, tag, key, now) {
  if (!x) return null;
  const item = x.items ? x.items[0] : x, r = readStep(item, { short: item.move !== 'ready' }), names = breakName(item.move ? nameOf(item.move) : x.kind === 'rest' ? 'Rest' : x.block || 'Next');
  /* The same machine, harder or easier: the change is the news, not the name of the machine again */
  if (now?.move && now.words && !x.items && x.move === now.move && r.words && r.words !== now.words && !r.reps) { const n = breakName('Then ' + r.words); return { names: n, lines: n[n.length - 1], amount: [], detail: '', load: null, kind: x.kind || 'work', tag: '', key, move: x.move, side: sideOf(item), then: true }; }
  const amount = amountOf(r); return { names, lines: names[Math.min(1, names.length - 1)], amount, detail: detailOf(amount), load: r.load, kind: x.kind || 'work', tag, key, move: item.move ?? null, side: sideOf(item) };
}

/* the same key from strip to screen, so that what was next grows into what is now */
const keyOf = (i, c) => `${i}.${c ? c.rounds : 0}.${c ? c.item : 0}`;

/** The scene for this instant. Never throws on a state the engine can be in. Returns null if nothing is loaded. */
export function sceneFrom(s, extra = {}) {
  if (!s?.segment) return null;
  const nameOf = namer(extra), segs = s.segments || [s.segment], g = s.segment, c = s.circuit;
  const base = { mode: 'work', id: '', key: '', move: s.move ?? null, names: [], lines: [], amount: [], detail: '', load: null, side: null, clock: '', clockMeans: 'left', clockTag: 'to go', split: null, change: false, lastTen: false, heat: 0, p: 0, round: null, next: null, showNext: null, figure: null, breath: null, lead: null, note: '', was: null };
  const put = o => { const out = { ...base, ...o }; out.clockTag = cap(out.clockTag); out.lines = out.lines.length ? out.lines : out.names[Math.min(out.names.length - 1, 2)] || []; out.detail = detailOf(out.amount); out.load = out.amount.find(a => a.role === 'load')?.t ?? null; out.side = out.amount.find(a => a.role === 'side')?.t ?? null; return out; };

  const figureOf = (id, side, from = 0, ahead = false) => { const d = id && id !== 'ready' ? extra.draw ? extra.draw(id) : { move: {} } : null; return d?.move ? { id, from, mirror: side === 'left', standIn: !!d.standIn, ahead } : null; };
  /* Setting up and walking have no drawing, so look past them to the move they are for. then: its name, as it is not what comes straight after */
  const coming = (from = s.index + 1) => { for (let i = from; i < segs.length; i++) { const y = segs[i].items ? segs[i].items[0] : segs[i]; if (!y.move || y.move === 'ready' || y.move === 'walk') continue; const f = figureOf(y.move, sideOf(y), 0, true); return f && { ...f, then: i > from ? nameOf(y.move) : null }; } return null; };

  if (s.status === 'ready') { const next = nextOf(g, nameOf, 'First', keyOf(0)); return put({ mode: 'ready', id: 'ready', move: null, key: 'ready', names: breakName('Get ready'), clock: mmss(s.total), clockTag: 'in all', next, figure: coming(0), showNext: 'big' }); }
  if (s.status === 'finished' || s.status === 'ended') return put({ mode: 'ready', id: 'done', key: 'done', move: null, names: [['DONE']], heat: 1, p: 1 });

  const len = g.seconds, el = len == null || s.leftMs == null ? s.elapsed || 0 : len - s.leftMs / 1000, left = len == null ? null : Math.max(0, Math.ceil(len - el - 1e-6)), p = len ? clamp(el / len) : 0;
  /* Heat. Warm-up comes up from cold. Work starts red-hot and climbs through the session, and a little within each step. The mat cools */
  const cool = g.kind === 'cool', warm = g.kind === 'warm', group = x => x.kind === 'cool' ? 2 : x.kind === 'warm' ? 0 : 1, mine = segs.map((x, i) => [x, i]).filter(([x]) => group(x) === group(g));
  const all = sum(mine.map(([x]) => x.seconds || 0)) || 1, q = clamp((sum(mine.filter(([, i]) => i < s.index).map(([x]) => x.seconds || 0)) + el) / all);
  const heat = warm ? .06 + .36 * q : cool ? .3 * (1 - q) : g.kind === 'rest' ? 1 - p : clamp(.6 + .24 * q + .12 * p, .6, .96);

  const item = c ? c.items[c.item] : g, breathing = !extra.reduced && !g.change && ((g.kind === 'rest' && (!item.move || item.move === 'walk')) || (cool && item.move === 'breathe')), r = readStep(item, { short: item.move !== 'ready' && !breathing }), names = item.move ? breakName(nameOf(item.move)) : breakName(g.kind === 'rest' ? 'Rest' : g.block || 'Go');
  const breath = breathing ? (el % BREATH < IN ? 'IN' : 'OUT') : null;
  /* what comes next is the next exercise, not the few seconds to get to it */
  const ni = segs[s.index + 1]?.change ? s.index + 2 : s.index + 1, after = segs[ni];
  const nextSeg = nextOf(after, nameOf, after?.items ? `Next: ${after.block || 'rounds'}` : 'Next', keyOf(ni), c ? null : { move: item.move, words: r.words });
  if (item.move === 'ready') r.note = [r.note, kitFor(segs, s.index, nameOf)].filter(Boolean).join(' ');

  const side = sideOf(item), since = c ? c.itemElapsed : el, own = figureOf(item.move, side, since);
  const live = { key: keyOf(s.index, c), move: item.move ?? null, names, amount: amountOf(r), note: r.note, round: r.round, heat, p, figure: own || coming(), breath, next: nextSeg };
  const other = own && { ...own, mirror: true };      // his other side
  let out;

  if (c) {
    const capped = c.target != null, soon = left != null && left <= 10, lastItem = c.item === c.items.length - 1, lastRound = capped && c.rounds + 1 >= c.target, over = lastItem && lastRound;
    const one = c.target === 1, half = item.sides === 2 && item.seconds ? (c.itemElapsed < item.seconds ? ONE : c.itemElapsed < item.seconds * 2 ? TWO : null) : null;
    out = put({
      ...live, mode: 'circuit', id: `${s.index}.${c.rounds}.${c.item}.${half || ''}`, amount: half ? sided(half, live.amount) : live.amount, figure: half === TWO ? other : live.figure,
      clock: soon ? String(left) : capped || left == null ? mmss(Math.floor(el)) : mmss(left), clockMeans: soon || !(capped || left == null) ? 'left' : 'so far', clockTag: soon ? 'seconds to go' : capped || left == null ? 'so far' : 'to go', lastTen: soon,
      round: one ? { now: c.item + 1, of: c.items.length, label: 'Move' } : { now: c.rounds + 1, of: c.target, label: 'Round' },
      next: over ? nextSeg && { ...nextSeg, tag: 'Then' } : nextOf(c.nextItem, nameOf, lastItem ? 'Next round' : 'Next', `${s.index}.${c.rounds + (lastItem ? 1 : 0)}.${lastItem ? 0 : c.item + 1}`), showNext: 'strip', lead: extra.lead?.words || null,
    });
  } else {
    /* Timed steps that have parts: holds, sides, a stretch that swaps halfway. The clock always counts the part he is in */
    let part = null, cues = g.cues || [];
    const swap = cues.length === 1 && /swap halfway|each side/i.test(g.text) ? cues[0] : null, pulse = /count your pulse for (\d+) sec/i.exec(g.text), end = /(?:^|\. )([a-z ]+?) for the last (\d+) sec/i.exec(g.text);
    if (r.twice) { const [a, b] = r.twice, c1 = cues[0] ?? a, c2 = cues[1] ?? len - b; part = el < c1 ? { k: 'a', to: c1, words: `${a} SEC`, tag: 'then step down' } : el < c2 ? { k: 'b', to: c2, words: 'STEP DOWN', tag: 'then hang again' } : { k: 'c', to: Math.min(len, c2 + b), words: `${b} SEC AGAIN`, tag: 'to go' }; }
    else if (r.upTo && cues.length && g.test) part = el < cues[0] ? { k: 'a', from: 0, tag: 'so far' } : { k: 'z', rest: true };
    else if (g.swap && cues.length) part = el < cues[0] ? { k: 'a', to: cues[0], side: ONE, tag: THIS1 } : el < cues[0] + g.swap ? { k: 'b', to: cues[0] + g.swap, swap: true, tag: 'to swap sides' } : { k: 'c', to: len, side: TWO, tag: THIS2 };
    else if (swap != null) part = el < swap ? { k: 'a', to: swap, side: ONE, tag: THIS1 } : { k: 'b', to: len, side: TWO, tag: THIS2 };
    else if (r.hold && r.each && r.hold * 2 < len + 1) {
      const c1 = cues[0] ?? r.hold, c2 = cues[1] ?? c1 + r.hold;
      part = el < c1 ? { k: 'a', to: c1, side: ONE, tag: THIS1 } : el < c2 - r.hold ? { k: 'b', to: c2 - r.hold, swap: true, tag: 'to swap sides' } : el < c2 ? { k: 'c', to: c2, side: TWO, tag: THIS2 } : { k: 'z', rest: true };
    } else if (r.hold && r.hold < len) part = el < r.hold ? { k: cues.length > 1 && el >= cues[0] ? 'b' : 'a', to: r.hold, tag: 'to hold', side: cues.length > 1 && /swap hands/i.test(g.text) ? (el < cues[0] ? null : 'OTHER HANDS') : null } : { k: 'z', rest: true };
    else if (pulse && left <= +pulse[1]) part = { k: 'p', to: len, count: true, tag: 'seconds to go' };
    if (part && !cues.length && r.hold && !g.hold && !r.thenRest && !r.each) part = null;
    const resting = extra.rested || part?.rest, split = part && !part.rest && cues.length && (part.side || part.swap) && part.side !== 'OTHER HANDS' ? cues[0] / len : null;
    /* what the whole of the clock is for, when he is not in one part of it */
    const withRest = r.thenRest && !start0(g), covers = r.side ? 'to go on this side' : r.each ? withRest ? 'for both sides and a rest' : 'for both sides' : withRest ? 'to go, rest included' : g.both ? 'to go, no swap' : 'to go';

    const start = start0(g) || (part ? 'hold' : 'work');
    const soon = left != null && !cool && left <= Math.min(10, len / 4) && (!part || resting || (part.to === len && !part.count));
    const holdLeft = part?.to != null ? Math.max(0, Math.ceil(part.to - el - 1e-6)) : null;
    const lookUp = end && left <= +end[2] ? [{ role: 'words', t: up(end[1].trim()) }] : null;
    let amount = lookUp || (part?.words ? [{ role: 'words', t: part.words }] : part?.side ? sided(part.side, live.amount) : live.amount);
    if (part?.words && r.words) { live.note = [cap(r.words.toLowerCase()) + '.', r.note].filter(Boolean).join(' '); }
    if (breath) amount = [{ role: 'breath', t: 'BREATHE ' + breath }, ...amount];
    if (r.thenRest && !resting && !soon && start === 'work') amount = [...amount, { role: 'then', t: 'THEN REST' }];
    out = put({
      ...live, mode: start, id: `${s.index}.${part?.k || ''}${resting ? 'r' : ''}`, amount, split, figure: start === 'rest' ? coming() : part?.swap || part?.side === TWO ? other : live.figure,
      clock: soon ? String(left) : part?.from != null || left == null ? mmss(Math.floor(el)) : mmss(holdLeft != null && !resting ? holdLeft : left), clockMeans: part?.from != null || left == null ? 'so far' : 'left',
      clockTag: left == null ? 'so far' : part && !resting ? part.tag : resting || start === 'rest' ? soon ? 'seconds to go' : 'to go' : soon && covers === 'to go' ? 'seconds to go' : covers,
      lastTen: soon, showNext: !nextSeg ? null : start === 'rest' ? 'big' : 'strip', next: nextSeg,
    });
    if (g.change) out = put({ ...out, change: true, calm: after?.kind === 'cool', clockTag: 'to get into place', amount: [], lastTen: false });
    if (part?.swap) out = put({ ...out, names: [['SWAP SIDES'], ['SWAP', 'SIDES']], lines: ['SWAP', 'SIDES'], amount: live.amount.filter(a => a.role === 'load'), move: null, note: '' });
    if (part?.count) out = put({ ...out, names: [['COUNT YOUR PULSE'], ['COUNT', 'YOUR PULSE'], ['COUNT', 'YOUR', 'PULSE']], lines: ['COUNT', 'YOUR PULSE'], amount: [], note: '', move: null, clock: String(left), lastTen: false });
    if (resting) out = put({ ...out, mode: 'rest', names: [['REST']], lines: ['REST'], amount: extra.reduced ? [] : [{ role: 'breath', t: 'BREATHE ' + (el % BREATH < IN ? 'IN' : 'OUT') }], breath: extra.reduced ? null : el % BREATH < IN ? 'IN' : 'OUT', move: null, note: '', figure: coming(), showNext: nextSeg ? 'big' : null, heat: 1 - p });
  }
  if (s.status === 'paused') return put({ mode: 'paused', id: 'paused', key: 'paused', move: null, names: [['PAUSED']], lines: ['PAUSED'], clock: /^\d+$/.test(out.clock) ? mmss(+out.clock) : out.clock, clockMeans: out.clockMeans, clockTag: out.clockMeans, heat: 0, p: out.p, figure: out.figure, was: out });
  return out;
}
