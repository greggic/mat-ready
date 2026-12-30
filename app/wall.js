/*
  The wall: giant type on flat fields of colour that heat up as he works and cool as he rests. Taken from concepts/corner.

    const wall = createWall(el, { reduced: false, heatColour, figure, inset: { top: 48 } });
    wall.show(scene);                  // from scene.js. Call it as often as you like: five times a second is plenty
    wall.frame(nowMs) -> true if it wants another frame soon. Draws at most 30 times a second whatever you call it with
    wall.resize({ top, right, bottom, left });   // on every resize or turn. The inset is kept clear of words, but the colour runs under it. Left out: as before
    wall.colours() -> { bar, ink, foot, footInk, split, barRight, inkRight }     // bar: the colour at the top edge, foot: at the bottom edge, with an ink for each.
                                       // Lying down, the top edge has two colours. split is where the second begins, in pixels from the left (null when there is one)
    wall.smallest() -> { move, reps, clock }     // the height of the smallest letters now on screen, in CSS pixels, at the lowest point of the movement
    wall.still(ms) / wall.settle()     // tests: jump to a moment of the movement / finish every change at once
    wall.destroy();

  It touches nothing outside el, and starts no timer. It needs no web font: the first draw uses the phone's own, and when Roboto Flex arrives the letters
  change shape inside the very same boxes, because where everything goes never depends on the font.
  layout(scene, size) is that decision on its own, and is pure.
*/
import { heatColour as iron, textOn, mixColour, ROOMS, CREAM } from './heat.js';
import { wide, breakName, sceneInWords, IN, BREATH } from './scene.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, sum = a => a.reduce((x, y) => x + y, 0);
export const FONT = 'Roboto Flex', SPARE = '"Avenir Next Condensed","Arial Narrow",Impact,system-ui,sans-serif';
export const READ = 48;             // no movement of the letters may squash the move below this many pixels, or 7% of the wall. If it is smaller than that to begin with, it does not squash at all

/* ============================================================ where everything goes. Pure, and blind to the font */

const NARROW = .58, TALL = 1.35, TALLEST = 2.7;       // an average letter at its narrowest, against its height, and how far beyond that it may be stretched and still read well, or at all
const reads = (t, w, h) => Math.min(h, w / (wide(t) * NARROW) * TALL);
const WEIGHT = { reps: 1, side: .8, each: .56, load: .78, words: .8, breath: .8, then: .62 };

/* Small print: sizes and line ends are worked out here, not by the browser, so they are the same in every font */
const LEAD = 1.22, CHAR = .53;
function wrap(t, w, size) {
  const max = w / (size * CHAR), out = []; let line = '';
  for (const word of t.split(' ')) { if (line && (line + ' ' + word).length > max) { out.push(line); line = word; } else line = line ? line + ' ' + word : word; }
  if (line) out.push(line); return out;
}
function print(t, w, h, most = 30, least = 15) {
  for (let s = most; s > least; s--) { const l = wrap(t, w, s); if (l.length * s * LEAD <= h && l.every(x => x.length * s * CHAR <= w)) return { size: s, lines: l, h: Math.ceil(l.length * s * LEAD) }; }
  const l = wrap(t, w, least); return { size: least, lines: l, h: Math.ceil(l.length * least * LEAD) };
}

/* A label likes one line. It gives up a little size for that before it takes a second */
const label = (t, w, size) => { for (let s = size; s >= 15; s--) if (t.length * s * CHAR <= w) return { size: s, lines: [t], h: Math.ceil(s * LEAD) }; return print(t, w, 99, size, 13); };

/* Every way of setting a few pieces in rows, in order. The best is the one whose least readable piece reads best */
function arrange(ps, w, h, gap) {
  let best = null;
  for (let m = 0; m < 1 << (ps.length - 1); m++) {
    const rows = [[ps[0]]]; for (let i = 1; i < ps.length; i++) if (m >> (i - 1) & 1) rows.push([ps[i]]); else rows[rows.length - 1].push(ps[i]);
    const wt = rows.map(r => Math.max(...r.map(p => WEIGHT[p.role]))), H = h - gap * (rows.length - 1), all = sum(wt), at = []; let y = 0, score = Infinity;
    rows.forEach((r, i) => {
      const rh = H * wt[i] / all, need = r.map(p => wide(p.t) * WEIGHT[p.role] ** .5), W = w - 16 * (r.length - 1); let x = 0;
      r.forEach((p, j) => { const pw = W * need[j] / sum(need); at.push({ p, x, y, w: pw, h: rh }); score = Math.min(score, reads(p.t, pw, rh) / WEIGHT[p.role]); x += pw + 16; });
      y += rh + gap;
    });
    if (!best || score > best.score * 1.02) best = { score, at };
  }
  return best;
}

/* A move and what to do, in one field: tag, name, amount, note */
function compose(R, { names, amount = [], note = '', tag = '', max = 4, noteShare = .3, noteMost = 28, band = false, inline = false }, pad, tagSize) {
  const out = [], x = R.x0 + pad.l, w = R.x1 - R.x0 - pad.l - pad.r; let y = R.y0 + pad.t, h = R.y1 - R.y0 - pad.t - pad.b;
  if (tag) { const p = label(tag, w, tagSize); out.push({ k: 'tag', role: 'tag', text: p, x, y, w, h: p.h }); y += p.h + 5; h -= p.h + 5; }
  if (note) { const p = print(note, w, h * noteShare, noteMost, 15); h -= p.h + 8; out.push({ k: 'note', role: 'note', text: p, x, y: y + h + 8, w, h: p.h }); }
  const gap = clamp(h * .035, 4, 9); let best = null;
  for (const lines of names.filter(n => n.length <= max)) for (let f = amount.length ? .28 : 1; f <= (amount.length ? .74 : 1); f += .046) {
    const nh = amount.length ? h * f - gap : h, lh = (nh - gap * (lines.length - 1)) / lines.length, n = Math.min(...lines.map(t => reads(t, w, lh))), a = amount.length ? arrange(amount, w, h - nh - gap, gap) : null;
    const score = Math.min(n / 1.12, a ? a.score : Infinity) + .02 * n; if (!best || score > best.score) best = { score, lines, lh, nh, a };      // the move is the bigger of the two
  }
  // a shallow strip may read better with the move and the amount side by side
  if (inline && amount.length) {
    const t = names[0][0], need = wide(t), rest = sum(amount.map(p => wide(p.t) * WEIGHT[p.role] ** .5)), W = w - 20, nw = W * need / (need + rest), a = arrange(amount, W - nw, h, gap), score = Math.min(reads(t, nw, h) / 1.12, a.score);
    if (score > best.score) { out.push({ k: 'n0', role: 'move', t, x, y, w: nw, h }); a.at.forEach(({ p, ...b }) => out.push({ k: 'a' + p.role, role: p.role, t: p.t, x: x + nw + 20 + b.x, y: y + b.y, w: b.w, h: b.h })); return out; }
  }
  // what to do stands on a hotter step of the same colour
  if (best.a && band) out.unshift({ k: 'band', role: 'band', x: R.x0, y: y + best.nh + gap / 2, w: R.x1 - R.x0, h: R.y1 - y - best.nh - gap / 2 });
  best.lines.forEach((t, i) => out.push({ k: 'n' + i, role: 'move', t, x, y: y + i * (best.lh + gap), w, h: best.lh }));
  best.a?.at.forEach(({ p, ...b }) => out.push({ k: 'a' + p.role, role: p.role, t: p.t, x: x + b.x, y: y + best.nh + gap + b.y, w: b.w, h: b.h }));
  out.score = best.score; return out;
}

/** scene + { w, h, inset } -> { land, fields: [{ key, role, x0, y0, x1, y1, pieces }] }. Pieces are in the same coordinates as the fields. */
export function layout(s, { w, h, inset = {}, figure = false }) {
  const T = inset.top || 0, B = inset.bottom || 0, L = inset.left || 0, Rt = inset.right || 0, land = w > h * 1.2, H = h - T - B, W = w - L - Rt, fields = [];
  const P = Math.round(s.p * 12) / 12, tagSize = Math.round(clamp(Math.min(H * .034, W * .046), 15, 21)), teach = figure && s.teach, circuit = s.mode === 'circuit', rest = s.mode === 'rest', ends = s.lastTen, active = rest && !!s.move && s.move !== 'walk' && s.move !== 'ready';      // active: easy rowing between hard rows is still something to do, so it stays the biggest thing
  const nextTag = s.next?.tag, big = s.showNext === 'big' && s.next, strip = s.showNext === 'strip' && s.next;
  // Words keep clear of the inset and of the edge. Colour does not
  const pads = R => ({ l: Math.max(12, R.x0 < L + 1 ? L + 12 - R.x0 : 0), r: Math.max(12, R.x1 > w - Rt - 1 ? Rt + 12 - (w - R.x1) : 0), t: Math.max(clamp((R.y1 - R.y0) * .06, 6, 12), R.y0 < T ? T + 4 - R.y0 : 0), b: Math.max(clamp((R.y1 - R.y0) * .06, 6, 12), R.y1 > h - B ? B + 8 - (h - R.y1) : 0) });
  const field = (key, role, x0, y0, x1, y1, make) => {
    const R = { x0, y0, x1, y1 }, pieces = make ? make(R, pads(R)) : [];
    for (const q of pieces) if (q.t) { const most = q.w / (wide(q.t) * NARROW) * TALLEST; if (q.h > most) { q.y += (q.h - most) / 2; q.h = most; } }      // decided here, not by the letters, so it is the same in every font
    fields.push({ key, role, ...R, pieces });
  };
  const now = (R, pad) => compose(R, { names: s.names, amount: rest && (ends || (big && land && H < 170 && !active)) ? [] : s.amount, note: ends || (teach && !land) ? '' : s.note, max: ends ? 2 : 4, band: s.mode !== 'rest' && s.mode !== 'ready', noteMost: rest && s.amount.length ? 20 : 28, noteShare: rest ? (s.amount.length ? .26 : .42) : s.amount.length ? .24 : .34 }, pad, tagSize);
  const nextUp = (R, pad) => compose(R, { names: s.next.names, amount: strip && land && H < 200 ? s.next.amount.filter(a => a.role === 'load') : s.next.amount, tag: nextTag, max: big ? 4 : land ? 2 : 1, inline: !big }, pad, big ? Math.round(tagSize * 1.35) : tagSize);
  const clock = (R, pad) => {
    const out = []; let { x0, y0, x1, y1 } = R; x0 += pad.l; x1 -= pad.r; y0 += pad.t; y1 -= pad.b;
    if (s.round) {                                       // Round 2 of 5, in a panel of its own at the right
      const pw = clamp((x1 - x0) * .25, 62, 130), px = x1 - pw, a = label(s.round.label, pw, tagSize), b = s.round.of && y1 - y0 > 74 ? label('of ' + s.round.of, pw, tagSize) : { h: -5 };
      out.push({ k: 'rl', role: 'tag', text: a, x: px, y: y0, w: pw, h: a.h }, { k: 'rn', role: 'round', t: String(s.round.now), x: px, y: y0 + a.h + 5, w: pw, h: y1 - y0 - a.h - b.h - 10 });
      if (b.lines) out.push({ k: 'ro', role: 'tag', text: b, x: px, y: y1 - b.h, w: pw, h: b.h });
      out.push({ k: 'rule', role: 'rule', x: px - 11, y: R.y0, w: 2, h: R.y1 - R.y0 }); x1 = px - 22;
    }
    const cw = x1 - x0, tag = label(s.clockTag, cw, tagSize); out.push({ k: 'ct', role: 'tag', text: tag, x: x0, y: y0, w: cw, h: tag.h }); y0 += tag.h + 5;
    if (s.lead) { const one = label(s.lead, cw, Math.min(24, tagSize + 4)), p = one.lines.length === 1 ? one : print(s.lead, cw, (y1 - y0) * .3, 26, 15); y1 -= p.h; out.push({ k: 'lead', role: 'lead', text: p, x: x0, y: y1, w: cw, h: p.h }); y1 -= 6; }
    if (s.clock) out.push({ k: 'c', role: 'clock', t: s.clock, x: x0, y: y0, w: cw, h: y1 - y0 });
    return out;
  };
  const key = 'm' + s.key, nk = 'm' + (s.next?.key ?? 'x'), ck = 'c' + s.key;

  if (s.mode === 'paused') {      // fallen: the letters have dropped out of sight, and the words take the room they left
    const was = s.was, tell = (R, pad) => compose(R, { names: was.names, amount: was.amount.filter(a => a.role !== 'breath'), max: land ? 2 : 1, inline: true }, pad, tagSize);
    if (s.fallen && land) { const m = L + W * .5; field('p1', 'pale', 0, 0, m, h, (R, p) => compose(R, { names: s.names }, p, tagSize)); field('p2', 'pale2', m, 0, w, T + H * .5, tell); field('clock', 'pale3', m, T + H * .5, w, h, clock); }
    else if (s.fallen) { const y1 = T + H * .3, y3 = T + H * .66; field('p1', 'pale', 0, 0, w, y1, (R, p) => compose(R, { names: s.names }, p, tagSize)); field('p2', 'pale2', 0, y1, w, y3, tell); field('clock', 'pale3', 0, y3, w, h, clock); }
    else if (land) { const m = L + W * .56, a = T + H * .4; field('p1', 'pale', 0, 0, m, a, (R, p) => compose(R, { names: s.names }, p, tagSize)); field('heap', 'pale', 0, a, m, h); field('p2', 'pale2', m, 0, w, T + H * .5, tell); field('clock', 'pale3', m, T + H * .5, w, h, clock); }
    else { const y1 = T + H * .22, y2 = T + H * .53, y3 = T + H * .77; field('p1', 'pale', 0, 0, w, y1, (R, p) => compose(R, { names: s.names }, p, tagSize)); field('heap', 'pale', 0, y1, w, y2); field('p2', 'pale2', 0, y2, w, y3, tell); field('clock', 'pale3', 0, y3, w, h, clock); }
    return { land, fields };
  }
  if (!s.clock) { field(key, 'now', 0, 0, w, h, (R, p) => { const out = now(R, p); for (const q of out) if (q.t) { const most = q.w / wide(q.t) * 1.6; if (q.h > most) { q.y += (q.h - most) / 2; q.h = most; } } return out; }); return { land, fields }; }

  if (!land) {
    const least = Math.min(H * .32, s.round ? 112 : 100); let c = H * (ends ? big ? .38 : strip ? .42 : .54 : teach ? .23 : rest || big ? mix(.22, .28, P) : circuit ? .27 : s.amount.length ? mix(.25, .36, P) : mix(.32, .42, P)); c = Math.max(c, least) + (s.lead ? Math.min(28, H * .05) : 0);
    let n = big ? H * (ends ? .42 : active ? .25 : rest && s.amount.length ? .4 : .45) : strip ? Math.max(H * (ends ? .24 : .18), 78) : 0, g = teach ? H * (circuit ? .32 : .42) : 0, y;
    // A long name takes room back from the figure, and then from a clock that has plenty, until it can be read again. The small print waits until he has gone
    const goal = teach ? Math.min(READ, H * .083) : Math.min(58, H * .1), score = () => { const R = { x0: 0, y0: teach ? T + g : 0, x1: w, y1: T + H - c - n }; return now(R, pads(R)).score; };
    while (teach && g > H * (circuit ? .24 : .33) && score() < goal) g -= H * .02; while (c > Math.max(least, H * .24) && score() < goal) c -= H * .02; y = T + g;
    if (teach) field('teach', 'teach', 0, 0, w, y);
    const y1 = T + H - c - n; field(key, 'now', 0, teach ? y : 0, w, y1, now); y = y1;
    if (rest || (s.mode === 'ready' && big)) { const e = Math.round(3 + 9 * s.heat); field('edge', 'edge', 0, y, w, y + e); y += e; }
    field(ck, 'clock', 0, y, w, y1 + c + (n ? 0 : B), clock); if (n) field(nk, 'next', 0, y1 + c, w, h, nextUp);
  } else if (big) {                                    // rest: now over the clock on the left, what is next on the right
    const m = L + W * (active && !ends ? .64 : .44), y = T + H * (H < 170 ? .4 : rest && s.amount.length ? .56 : mix(.52, .46, P)), e = Math.round(3 + 9 * s.heat); field(key, 'now', 0, 0, m, y, now); field('edge', 'edge', 0, y, m, y + e); field(ck, 'clock', 0, y + e, m, h, clock); field(nk, 'next', m, 0, w, h, nextUp);
  } else if (ends && strip) {                          // the last ten seconds: the clock takes the right half
    const m = L + W * .5, y = T + H * .54; field(key, 'now', 0, 0, m, y, now); field(nk, 'next', 0, y, m, h, nextUp); field(ck, 'clock', m, 0, w, h, clock);
  } else {
    const g = teach ? L + W * .28 : 0, m = L + W * (ends ? .46 : teach ? .66 : mix(.6, .55, P)); if (teach) field('teach', 'teach', 0, 0, g, h);
    field(key, 'now', g, 0, m, h, now); const y = strip ? T + H * (H < 240 ? .62 : .58) : h; field(ck, 'clock', m, 0, w, y, clock); if (strip) field(nk, 'next', m, y, w, h, nextUp);
  }
  return { land, fields };
}

/* ============================================================ the word does the rep. p runs 0 to 1 through one rep */

const hump = p => .5 - .5 * Math.cos(p * 2 * Math.PI), smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const key = (p, a) => { let i = 0; while (i < a.length - 2 && p >= a[i + 1][0]) i++; return mix(a[i][1], a[i + 1][1], smooth((p - a[i][0]) / (a[i + 1][0] - a[i][0]))); }, S = p => Math.sin(p * 2 * Math.PI);
/* y, x: height and width. a, b: which edge stays put (0 top or left, 1 bottom or right). k: lean in degrees. alt: lines step past each other */
const DO = {
  squat: p => ({ y: 1 - .46 * hump(p), a: 1 }),
  pull: p => ({ y: key(p, [[0, 1], [.12, 1], [.42, .5], [.55, .5], [1, 1]]), a: 0 }),
  swing: p => ({ k: key(p, [[0, -13], [.42, 11], [.55, 11], [1, -13]]), y: key(p, [[0, .84], [.42, 1], [.6, 1], [1, .84]]), a: 0 }),
  row: p => ({ x: key(p, [[0, .66], [.34, 1], [.44, 1], [1, .66]]), b: 0 }),
  press: p => ({ y: key(p, [[0, 1], [.45, .56], [.8, 1], [1, 1]]), a: 1 }),
  overhead: p => ({ y: key(p, [[0, .6], [.35, 1], [.55, 1], [1, .6]]), a: 1 }),
  rise: p => ({ y: key(p, [[0, .6], [.4, 1], [.58, 1], [1, .6]]), a: 1 }),
  walk: p => ({ alt: .04 * S(p), x: .92, b: .5, k: 2.5 * S(p), y: 1 - .05 * hump(p * 2 % 1), a: 1 }),
  pedal: p => ({ k: 5 * S(p), x: .95, b: .5 + .5 * Math.cos(p * 2 * Math.PI) }),
  getup: p => ({ y: key(p, [[0, .38], [.14, .5], [.28, .7], [.46, 1], [.58, 1], [.74, .7], [.88, .5], [1, .38]]), a: 1 }),
  burpee: p => ({ y: key(p, [[0, 1], [.2, .5], [.32, .34], [.48, .34], [.62, .55], [.76, 1], [1, 1]]), a: 1 }),
  sprawl: p => ({ y: key(p, [[0, 1], [.22, .34], [.42, .34], [.75, 1], [1, 1]]), a: 1 }),
  skip: p => ({ y: key(p, [[0, .9], [.4, 1], [.6, 1], [1, .9]]), a: 0 }),
  hang: p => ({ k: 3 * S(p), y: .97 + .03 * Math.cos(p * 2 * Math.PI), a: 0 }),
  bag: p => ({ x: key(p, [[0, .78], [.08, 1], [.2, .78], [.32, .78], [.39, 1], [.5, .78], [.62, .78], [.69, .96], [.8, .78], [1, .78]]), b: p > .3 && p < .55 ? 1 : 0, k: key(p, [[0, 0], [.08, -7], [.2, 0], [.39, 7], [.5, 0], [.69, -7], [.8, 0], [1, 0]]) }),
  shrimp: p => ({ x: key(p, [[0, 1], [.25, .95], [.5, .66], [1, 1]]), b: 1, y: key(p, [[0, .85], [.25, 1], [.5, .8], [1, .85]]) }),
  bug: p => ({ k: 7 * S(p), kalt: 1, x: .93, b: .5 }),
  twist: p => ({ k: 8 * S(p), x: .9, b: .5 + .5 * S(p) }),
  reach: p => ({ x: key(p, [[0, .74], [.5, 1], [1, .74]]), b: 0 }),
  sway: p => ({ k: 2.5 * S(p) }),
  settle: p => ({ y: .86 + .08 * hump(p), a: 1 }),
};
/* which movement, and the seconds one rep takes on the wall. A move that is not here holds still, which is never wrong */
const MOTION = {
  row: ['row', 2.4], bike: ['pedal', 1.5], walkup: ['walk', 1.5], walk: ['walk', 2.4], skip: ['skip', .7], bag: ['bag', 1.8], burpee: ['burpee', 3.6], sprawl: ['sprawl', 2.8], bear: ['walk', 1.6], shrimp: ['shrimp', 3.4], situp: ['rise', 2.6],
  squat: ['squat', 3.4], goblet: ['squat', 3], 'split-squat': ['squat', 3], 'bulgarian-split-squat': ['squat', 3], lunge: ['reach', 5], hipflex: ['settle', 6], overband: ['twist', 5], ankle: ['reach', 3.4], child: ['settle', 10], oneleg: ['reach', 5], wobble: ['sway', 4], halfball: ['squat', 4], 'one-leg-stand': ['sway', 5],
  roll: ['rise', 9], bridge: ['rise', 2.8], side: ['rise', 4.5], swan: ['rise', 7], twist: ['twist', 7], bug: ['bug', 6], pull: ['pull', 3.4], 'negative-pull-up': ['pull', 6], swing: ['swing', 1.7], press: ['press', 2.2], 'incline-press-up': ['press', 2.2], 'feet-up-press-up': ['press', 2.4], 'db-bench-press': ['press', 2.8],
  'overhead-press': ['overhead', 3], 'half-kneeling-press': ['overhead', 3], carry: ['walk', 1.6], 'farmers-carry': ['walk', 1.6], tgu: ['getup', 9], rowkb: ['row', 2.4], hang: ['hang', 5], plank: ['sway', 6], 'kettlebell-deadlift': ['rise', 3], 'kickstand-deadlift': ['rise', 3.2], 'single-leg-rdl': ['rise', 3.2], 'ab-rollout': ['reach', 4],
};
/* how low each one goes, so that it can be held above the smallest readable height */
const LOW = Object.fromEntries(Object.entries(DO).map(([k, f]) => [k, Math.min(...Array.from({ length: 81 }, (_, i) => f(i / 80).y ?? 1))]));

/* ============================================================ colours */

const HOLE = '#120e0d';
function paintbox(s, heat) {
  const next = !s.next ? null : s.next.kind === 'rest' ? ROOMS.rest.field : s.next.kind === 'cool' ? ROOMS.ash.field : s.next.kind === 'warm' ? heat(.24) : heat(.6);
  const pale = { pale: '#e6e2da', pale2: '#d3cec4', pale3: '#b9b2a6', edge: heat(.1) }, k = Math.round(s.heat * 60) / 60;
  if (s.mode === 'paused') return pale;
  if (s.mode === 'rest') return { now: ROOMS.rest.field, teach: ROOMS.rest.field, clock: s.lastTen ? ROOMS.rest.lift : '#24313c', next: s.lastTen || !next ? next : '#2e2320', edge: heat(.12 + .5 * k), rule: '#3d5060' };
  if (s.mode === 'cool') { const c = clamp(k / .3); return { now: mixColour(ROOMS.ash.lift, '#a79184', c), teach: mixColour(ROOMS.ash.lift, '#a79184', c), clock: mixColour(ROOMS.ash.deep, '#3a2b26', c * .999 > .5 ? 1 : 0), band: mixColour('#f1eee8', '#b8a497', c), next: ROOMS.ash.field, edge: heat(k), rule: '#8a8176' }; }
  if (s.mode === 'ready') return { now: s.heat ? heat(k) : HOLE, teach: HOLE, clock: '#241c19', next: next || HOLE, edge: heat(.62), rule: '#4a3a34' };      // heat 0 is dark: the app cools it from the bell's colour while he gets ready
  return { now: heat(k), teach: heat(k), band: heat(k + (s.mode === 'warm' ? .1 : .13)), clock: s.lastTen ? heat(s.mode === 'warm' ? .62 : 1) : HOLE, next: s.lastTen || next === ROOMS.rest.field ? next : '#2e2320', edge: heat(1), rule: s.lastTen ? '#140d0a' : '#4a3a34' };
}

/* ============================================================ the wall itself */

const STOPS = [25, 31, 38, 47, 58, 70, 84, 100, 118, 134, 151], TOP = STOPS.length - 1, STEP = 33;
const CSS = `.mw{position:absolute;inset:0;overflow:hidden;contain:strict;font-weight:700;-webkit-user-select:none;user-select:none;-webkit-text-size-adjust:100%}
.mw div,.mw span{box-sizing:border-box;margin:0;padding:0}
.mw .f{position:absolute;left:0;top:0;overflow:hidden;contain:strict}
.mw .l{position:absolute;left:0;top:0;font-size:100px;line-height:1;white-space:pre;transform-origin:0 0;font-optical-sizing:none;font-kerning:none;font-feature-settings:"tnum" 1,"kern" 0;letter-spacing:.03em;pointer-events:none}
.mw .t{position:absolute;left:0;top:0;font-weight:650;font-stretch:88%;letter-spacing:.002em;font-variant-numeric:tabular-nums}.mw .t span{display:block;width:max-content;white-space:pre;transform-origin:0 50%}
.mw .g{position:absolute;left:0;top:0}.mw .r{position:absolute;left:0;top:0}
.mw .h{position:absolute;inset:0;z-index:2;pointer-events:none}.mw .h span{position:absolute;left:0;top:0;font-size:100px;line-height:1;white-space:pre;transform-origin:0 0;font-variation-settings:"wdth" 100,"wght" 1000,"opsz" 144;font-weight:900;font-kerning:none}
.mw .z{position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden}`;

export function createWall(el, { reduced = false, heatColour = iron, figure = null, inset = {}, webFont = true, whenHidden = false } = {}) {
  const make = (tag, cls, into) => { const e = document.createElement(tag); if (cls) e.className = cls; into?.append(e); return e; };
  const root = make('div', 'mw'), style = make('style', '', root); style.textContent = CSS; root.setAttribute('role', 'img');
  const stage = make('div', '', root), heap = make('div', 'h', root), hide = make('div', 'z', root), ruler = make('span', 'l', hide); stage.style.cssText = 'position:absolute;inset:0'; for (const e of [stage, heap, hide]) e.setAttribute('aria-hidden', 'true');
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.append(root);
  const pen = document.createElement('canvas').getContext('2d'), size = { w: 0, h: 0, inset: { ...inset } };
  let CAP = 71, BASE = 80, widths = new Map(), edges = new Map(), family = SPARE, fields = [], scene = null, sig = '', id = '', last = null, clockNow = 0, t0 = 0, amp = 0, moving = false, dirty = true, dead = false, held = null, figEl = null, figOn = null, figWho = '', kick = 0, drop = null, fallen = false, landed = false, plan = null;

  /* ---------- the font ---------- */
  function calibrate() {
    widths.clear(); edges.clear(); root.style.fontFamily = family; pen.font = `900 100px ${family}`; CAP = pen.measureText('H').actualBoundingBoxAscent || 71;
    ruler.style.fontWeight = 900; ruler.textContent = 'H'; const i = make('i', '', ruler); i.style.cssText = 'display:inline-block;width:1px;height:0'; BASE = i.getBoundingClientRect().bottom - ruler.getBoundingClientRect().top;
    // a scaled parent, as in a demo, scales this measure too
    const k = ruler.getBoundingClientRect().height / (ruler.offsetHeight || 1); if (k > 0 && Number.isFinite(k)) BASE /= k;
    for (const f of fields) for (const q of f.pieces.values()) q.shaped = null;
  }
  const useWeb = () => { if (dead || family !== SPARE) return; family = `"${FONT}",${SPARE}`; calibrate(); dirty = true; draw(clockNow, 0); };
  let asked = -1;
  function askFont() {
    if (!webFont || family !== SPARE || typeof document.fonts?.load !== 'function' || asked === document.fonts.size) return;
    asked = document.fonts.size;      // asks again only if a font sheet has turned up since
    document.fonts.load(`900 100px "${FONT}"`, 'WORK 0123').then(got => { if (got.length) useWeb(); else asked = document.fonts.size; }, () => { asked = document.fonts.size; });
  }
  if (webFont) document.fonts?.addEventListener?.('loadingdone', askFont);

  /* widths of a word at eleven widths of the font, and the sliver of nothing beside its first and last letters */
  function natural(t, wg) {
    const k = (/^[\d:]+$/.test(t) ? t.replace(/\d/g, '0') : t) + '|' + wg; let r = widths.get(k); if (r) return r;
    ruler.textContent = k.slice(0, k.lastIndexOf('|'));
    r = STOPS.map(s => { ruler.style.fontVariationSettings = `"wdth" ${s},"wght" ${wg},"opsz" 144`; return Math.max(1, ruler.offsetWidth - 3); });
    if (widths.size > 600) widths.clear(); widths.set(k, r); return r;
  }
  function edge(t) {
    let e = edges.get(t); if (e) return e; const a = t[0], b = t[t.length - 1], A = pen.measureText(a), Z = pen.measureText(b);
    const share = (v, c) => clamp(v / (c.width || 1), 0, .05);      // held low: guessing short keeps the ink inside its box
    e = [a, share(-A.actualBoundingBoxLeft, A), b, share(Z.width - Z.actualBoundingBoxRight, Z)]; if (edges.size > 400) edges.clear(); edges.set(t, e); return e;
  }
  /* Choose the letters for a box: the font's own width first, stretching only for what is left. Done once for each box, so that while things move only the
     transform changes and the phone stays cool */
  function shape(q, w, h, wg) {
    const t = q.t, tail = /[Q,]/.test(t) ? .88 : 1; let use = h * tail, want = w / use * CAP;
    if (wg >= 860) { const r = natural(t, wg)[0] / want; if (r > 1) wg = Math.round(clamp(wg - (r - 1) * 110, 780, wg) / 40) * 40; }      // tall letters need open middles
    const ws = natural(t, wg); let W = STOPS[0]; if (want >= ws[TOP]) W = 151; else if (want > ws[0]) { let i = 0; while (want > ws[i + 1]) i++; W = Math.round(mix(STOPS[i], STOPS[i + 1], (want - ws[i]) / ((ws[i + 1] - ws[i]) || 1))); }
    const at = c => { const a = natural(c, wg); let i = 0; while (i < TOP - 1 && W > STOPS[i + 1]) i++; return mix(a[i], a[i + 1], clamp((W - STOPS[i]) / (STOPS[i + 1] - STOPS[i]))); };
    const E = edge(t), l = at(E[0]) * E[1], r = at(E[2]) * E[3], ink = Math.max(1, at(t) - l - r); let sx = w / ink, sy = use / CAP, fx = 1, fy = tail;
    const spare = family === SPARE, broad = spare ? 2.3 : 1.5, high = spare ? 7 : 3.4;      // the phone's own font has one width, so it stretches further to land where the web font will
    if (sx > sy * broad) { fx = sy * broad / sx; sx *= fx; } else if (sy > sx * high) { fy *= sx * high / sy; sy = sx * high; }
    const tall = sy / sx, y = Math.round(clamp(tall > 1 ? 88 / tall ** .75 : 88, 34, 88) / 3) * 3, v = `"wdth" ${W},"wght" ${wg},"opsz" 144,"YOPQ" ${wg < 780 ? 79 : y}`;
    if (q.v !== v) q.el.style.fontVariationSettings = q.v = v; if (q.weight !== wg) q.el.style.fontWeight = q.weight = Math.min(900, wg);
    q.shaped = { l, ink, fx, fy, tail };
  }
  function place(q, x, y, w, h, lean = 0) {
    if (h < 3 || w < 3) { if (!q.off) { q.el.style.visibility = 'hidden'; q.off = true; } return; } if (q.off) { q.el.style.visibility = ''; q.off = false; }
    const s = q.shaped, k = Math.tan(lean * Math.PI / 180); let hh = h * s.fy; const room = Math.min(w * .3, Math.abs(k) * hh); if (lean) { w -= room; if (lean < 0) x += room; }
    const sy = hh / CAP, sx = w * s.fx / s.ink, c = -k * sy, y1 = y + (h * s.tail + hh) / 2;      // set shorter than its box, it sits in the middle
    const m = `matrix(${sx.toFixed(4)},0,${c.toFixed(4)},${sy.toFixed(4)},${(x - s.l * sx - c * BASE).toFixed(2)},${(y1 - BASE * sy).toFixed(2)})`; if (q.m !== m) q.el.style.transform = q.m = m; q.high = hh;
  }

  /* ---------- springs. Every edge of every box has one, all alike, so edges that touch stay touching ---------- */
  const E4 = ['x0', 'y0', 'x1', 'y1'];
  const box = (o, r) => { o.to = { ...r }; }, snap = o => { o.at = { ...o.to }; o.vel = { x0: 0, y0: 0, x1: 0, y1: 0 }; };
  function spring(o, dt) {
    let busy = false; const n = Math.max(1, Math.ceil(dt / .012)), d = dt / n;
    for (const e of E4) {
      let x = o.at[e], v = o.vel[e]; const to = o.to[e]; if (x === to && v === 0) continue;
      for (let i = 0; i < n; i++) { v += ((to - x) * 210 - v * 27) * d; x += v * d; }
      if (Math.abs(to - x) < .3 && Math.abs(v) < 6) { x = to; v = 0; } else busy = true; o.at[e] = x; o.vel[e] = v;
    }
    return busy;
  }
  const rect = p => ({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
  /* where a piece would be if its field were squeezed into where the field is now */
  const squeeze = (r, F, A) => { const fx = (F.x1 - F.x0) || 1, fy = (F.y1 - F.y0) || 1, X = v => A.x0 + (v - F.x0) / fx * (A.x1 - A.x0), Y = v => A.y0 + (v - F.y0) / fy * (A.y1 - A.y0); return { x0: X(r.x0), y0: Y(r.y0), x1: X(r.x1), y1: Y(r.y1) }; };

  function apply(instant) {
    plan = layout(scene, { ...size, figure: !!(figure && scene.teach && (!figure.has || figure.has(scene.teach))) });
    const old = fields, tones = paintbox(scene, heatColour), first = !old.length, still = instant || reduced || first; let list = [];
    root.style.backgroundColor = tones.now || tones.pale || HOLE;      // what shows if two fields part for a moment on the way
    plan.fields.forEach((s, i) => {
      let f = old.find(o => o.key === s.key && !o.dead); const fresh = !f;
      if (fresh) { f = { key: s.key, el: make('div', 'f', stage), pieces: new Map(), at: null, vel: null, bg: null }; }
      box(f, s); f.role = s.role; f.dead = false; f.order = i;
      if (still) snap(f);
      else if (fresh) {                                 // opens out of the line where its neighbours meet, at the speed they are going
        const a = list[i - 1], b = plan.fields.slice(i + 1).map(x => old.find(o => o.key === x.key && !o.dead)).find(Boolean), L = plan.land;
        const y = L ? size.h : a ? a.at.y1 : b ? b.at.y0 : size.h, v = L ? 0 : a ? a.vel.y1 : b ? b.vel.y0 : 0; f.at = { x0: s.x0, x1: s.x1, y0: y, y1: y }; f.vel = { x0: 0, x1: 0, y0: v, y1: v };
      }
      const seen = new Set; let before = null;
      for (const p of s.pieces) {
        seen.add(p.k); let q = f.pieces.get(p.k); const isNew = !q, sort = p.text ? 't' : p.role === 'rule' || p.role === 'band' ? 'r' : 'l';
        if (isNew) { q = { el: make('div', sort, f.el), sort }; if (p.role === 'band') { q.el.dataset.b = 1; f.el.prepend(q.el); } f.pieces.set(p.k, q); }
        const r = rect(p); q.role = p.role; q.dead = false;
        if (still) { q.to = r; snap(q); } else { if (isNew) { q.at = !fresh && before && sort === 'l' ? { x0: r.x0, x1: r.x1, y0: before.at.y1, y1: before.at.y1 } : squeeze(r, f.to, f.at); q.vel = { x0: 0, y0: f.vel.y0, x1: 0, y1: f.vel.y1 }; } q.to = r; }
        if (sort === 'l') before = q;       // a new line opens under the one above it
        if (sort === 'l') { const wg = scene.mode === 'cool' ? Math.round(mix(640, 900, clamp(scene.heat / .3)) / 20) * 20 : p.role === 'clock' ? 880 : 960; if (q.t !== p.t) q.el.textContent = q.t = p.t; if (!q.shaped || q.for !== `${p.t}|${p.w.toFixed(1)}|${p.h.toFixed(1)}|${wg}`) { q.for = `${p.t}|${p.w.toFixed(1)}|${p.h.toFixed(1)}|${wg}`; q.shaped = null; q.box = [p.w, p.h, wg]; } }
        else if (sort === 't') { const k = p.text.size + '|' + p.text.lines.join('\n'); if (q.for !== k) { q.for = k; q.el.replaceChildren(...p.text.lines.map(t => { const e = make('span'); e.textContent = t; return e; })); q.el.style.fontSize = p.text.size + 'px'; q.el.style.lineHeight = p.text.size * LEAD + 'px'; q.shaped = null; } q.wide = p.w; }
      }
      for (const [k, q] of f.pieces) if (!seen.has(k)) { q.el.remove(); f.pieces.delete(k); }
      const bg = tones[s.role] || HOLE; if (f.bg == null) { f.bg = bg; f.c = null; } else if (f.want !== bg) f.c = still ? null : { from: f.now || f.bg, band: f.bandNow, t: 0 }; f.want = bg; if (still) f.bg = bg; f.rule = tones.rule; f.band = tones.band;
      list.push(f);
    });
    old.forEach((o, i) => {                             // closes into the line where its neighbours will meet
      if (list.includes(o)) return; if (still || o.dead && o.at.y1 - o.at.y0 < 1) { o.el.remove(); return; }
      if (!o.dead) {
        o.dead = true; if (o.c) o.c = null; o.want = o.now || o.want;
        if (plan.land) { o.to = { ...o.at }; o.under = true; for (const q of o.pieces.values()) q.to = { ...q.at }; }      // lying down, the new fields rise over the old ones
        else {
          const kept = x => list.includes(x) && old.includes(x), after = old.slice(i + 1).find(kept), before = old.slice(0, i).reverse().find(kept); let y = before && !after ? before.to.y1 : 0;
          if (after) { let n = plan.fields.findIndex(x => x.key === after.key); while (n > 0 && !old.some(x => x.key === plan.fields[n - 1].key && kept(x))) n--; y = plan.fields[n].y0; }
          const to = { x0: o.to.x0, x1: o.to.x1, y0: y, y1: y }; for (const q of o.pieces.values()) q.to = squeeze(q.to, o.to, to); o.to = to;
        }
      }
      list.push(o);
    });
    fields = list; for (const f of fields) f.el.style.zIndex = f.dead ? 0 : 1;
    teachUp();
  }

  /* ---------- the figure: one box of a fixed size, uncovered and covered by its field ---------- */
  function teachUp() {
    const f = fields.find(x => x.key === 'teach' && !x.dead); if (!f || !figure) return;
    const r = f.to, T0 = Math.max(r.y0, size.inset.top || 0), T = T0 + (scene.standIn ? 26 : 0), l = Math.max(r.x0, size.inset.left || 0);
    if (!figEl) { figEl = make('div', 'g'); } if (figEl.parentNode !== f.el) f.el.append(figEl);
    const s = `width:${Math.round(r.x1 - l)}px;height:${Math.round(r.y1 - T)}px;transform:translate(${Math.round(l - r.x0)}px,${Math.round(T - r.y0)}px)${scene.mirror ? ' scaleX(-1)' : ''}`; if (figEl._s !== s) { figEl.style.cssText = figEl._s = s; figure.mount(figEl); }
    const who = scene.teach + (scene.mirror ? '|left' : ''), k = who + f.want; if (figOn !== k) { figure.show(scene.teach, { back: f.want, effort: scene.heat, from: scene.teachFrom || 0, again: who !== figWho }); figOn = k; figWho = who; }
    let tag = f.near; if (scene.standIn) { if (!tag) { tag = f.near = make('div', 't', f.el); tag.textContent = 'The nearest drawing we have'; } tag.style.cssText = `font-size:17px;line-height:20px;left:${l - r.x0 + 12}px;top:${T0 - r.y0 + 4}px`; } else if (tag) { tag.remove(); f.near = null; }
  }

  /* ---------- drawing ---------- */
  function draw(now, dt) {
    let busy = false;
    const live = scene && !reduced && !scene.lastTen && scene.mode !== 'paused' && scene.mode !== 'ready', want = live ? 1 : 0; if (reduced) amp = 0; else { amp += (want - amp) * (1 - Math.exp(-dt * 6)); if (Math.abs(want - amp) < .01) amp = want; else busy = true; }
    kick = kick < .01 ? 0 : kick * Math.exp(-dt * 9); if (kick) busy = true;
    const [kind, secs] = MOTION[scene?.move] || [], t = held ?? now - t0, z = kind && amp ? DO[kind]((t / 1000 % secs) / secs) : null; moving = !!(z || (scene?.breath && amp));
    const gone = []; let moved = false;
    for (const f of fields) {
      if (spring(f, dt)) { busy = true; if (!f.dead) moved = true; } else if (f.dead && !f.under) { gone.push(f); continue; }
      const { x0, y0, x1, y1 } = f.at, X = Math.floor(x0), Y = Math.floor(y0), b = `${X},${Y},${Math.max(0, Math.ceil(x1) - X)},${Math.max(0, Math.ceil(y1) - Y)}`;
      if (f.b !== b) { f.b = b; const [p, q, r, s] = b.split(','); f.el.style.transform = `translate(${p}px,${q}px)`; f.el.style.width = r + 'px'; f.el.style.height = s + 'px'; }
      if (f.c) { f.c.t += dt / .25; if (f.c.t >= 1) { f.bg = f.want; f.c = null; } else { f.bg = mixColour(f.c.from, f.want, f.c.t); busy = true; } } else f.bg = f.want; f.now = f.bg;
      if (f.on !== f.bg) { f.on = f.bg; f.el.style.backgroundColor = f.bg; f.el.style.color = f.ink = textOn(f.bg); }
      f.bandNow = f.c && f.band ? mixColour(f.c.band || f.bg, f.band, f.c.t) : f.band;
      const names = []; for (const q of f.pieces.values()) { if (spring(q, dt)) busy = true; if (q.role === 'move') names.push(q); }
      const nowField = f.role === 'now' && !f.dead, G = names.length && nowField && z ? { x0: names[0].at.x0, x1: names[0].at.x1, y0: names[0].at.y0, y1: names[names.length - 1].at.y1 } : null;
      let g = null; if (G) {
        // the whole name is one block that squashes, stretches and leans. It never goes lower than can be read
        const rest = names[0].to.y1 - names[0].to.y0, deep = 1 - LOW[kind], may = clamp(1 - Math.max(READ, size.h * .07) / Math.max(1, rest * Math.min(...names.map(q => q.shaped?.fy ?? 1)))), A = amp * (deep > 0 ? Math.min(1, may / deep) : 1), sy = 1 - (1 - (z.y ?? 1)) * A, sx = 1 - (1 - (z.x ?? 1)) * amp, w = (G.x1 - G.x0) * sx, h = (G.y1 - G.y0) * sy;
        g = { sx, sy, x: G.x0 + (G.x1 - G.x0 - w) * (z.b ?? 0), y: G.y0 + (G.y1 - G.y0 - h) * (z.a ?? 1), w, k: (z.k || 0) * amp };
      }
      for (const [k, q] of f.pieces) {
        const x = q.at.x0 - X, y = q.at.y0 - Y, w = q.at.x1 - q.at.x0, h = q.at.y1 - q.at.y0;
        if (q.sort === 'l') {
          if (!q.shaped) shape(q, ...q.box);
          if (g && q.role === 'move') { const i = +k.slice(1), alt = z.alt ? (i % 2 ? -1 : 1) * z.alt * amp * w / 2 : 0; place(q, g.x - X + alt, g.y - Y + (q.at.y0 - G.y0) * g.sy, g.w, h * g.sy, g.k * (z.kalt && i % 2 ? -1 : 1)); }
          else if (scene.breath && amp && nowField && q.role === 'breath') { const o = scene.breath === 'IN' ? .8 + .2 * smooth((sinceBreath(now)) / IN) : 1 - .2 * smooth(sinceBreath(now) / (BREATH - IN)); place(q, x, y, w * mix(1, o, amp), h); }
          else if (q.role === 'clock' && kick) place(q, x, y + h * .07 * kick, w * (1 - .06 * kick), h * (1 - .07 * kick)); else place(q, x, y, w, h);
        } else if (q.sort === 't') {
          const m = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; if (q.m !== m) q.el.style.transform = q.m = m;
          if (!q.shaped) { q.shaped = true; for (const e of q.el.children) { const n = e.offsetWidth; e.style.transform = n > q.wide ? `scaleX(${(q.wide / n).toFixed(4)})` : ''; } }
        } else { const s = `width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px);background:${q.role === 'band' ? f.bandNow : f.rule}`; if (q.m !== s) q.el.style.cssText = q.m = s; }
      }
    }
    if (!moved) for (const f of fields) if (f.under) gone.push(f); if (gone.length) busy = true;
    for (const f of gone) { if (figEl && figEl.parentNode === f.el) { figEl.remove(); figEl._s = null; figure?.hide(); figOn = null; figWho = ''; } f.el.remove(); }
    if (gone.length) fields = fields.filter(f => !gone.includes(f));
    if (figOn && fields.some(f => f.key === 'teach')) { figure.frame?.(now); if (!reduced) moving = true; }
    if (letters(now)) busy = true;
    dirty = false; return busy;
  }
  let breathAt = 0; const sinceBreath = now => clamp((now - breathAt) / 1000, 0, 60);

  /* ---------- paused: the word drops its letters out of sight, once ---------- */
  const TIP = [-78, 13, 96, -22, 168, 74, -104, 9, -64, 101, 24, -90, 188, 62];
  function letters(now) {
    const f = scene?.mode === 'paused' ? fields.find(x => x.key === 'heap' && !x.dead) : null; if (!f) { if (drop) { drop = null; heap.replaceChildren(); } return false; }
    const word = (scene.was?.lines || []).join('').replace(/[ -]/g, '').slice(0, 14) || 'REST';
    if (!drop || drop.word !== word) { drop = { word, at: now }; heap.replaceChildren(...[...word].map(c => { const e = make('span'); e.textContent = c; return e; })); }
    heap.style.clipPath = `inset(${Math.max(0, f.to.y0)}px ${Math.max(0, size.w - f.to.x1)}px ${Math.max(0, size.h - f.to.y1)}px 0)`; const L = plan.land ? size.inset.left || 0 : 0, X = f.to.x0 + 12 + L, W = f.to.x1 - X - 12, B = f.to.y1 >= size.h ? size.inset.bottom || 0 : 0, Y = f.to.y0, H = f.to.y1 - Y - B, age = (now - drop.at) / 1000;
    const all = [...word].map((c, i) => { const a = TIP[(i * 5 + word.length) % TIP.length], r = a * Math.PI / 180, gw = natural(c, 960)[7]; return { i, a, gw, bw: Math.abs(gw * Math.cos(r)) + Math.abs(CAP * Math.sin(r)), bh: Math.abs(gw * Math.sin(r)) + Math.abs(CAP * Math.cos(r)) }; });
    const two = all.length > 6, cut = Math.ceil(all.length * .56), piles = two ? [all.slice(0, cut), all.slice(cut)] : [all], width = p => sum(p.map(g => g.bw)), k = Math.min(W / Math.max(...piles.map(width)) * 1.1, (H - 12) / (Math.max(...all.map(g => g.bh)) * (two ? 1.62 : 1)));
    const ink = textOn(f.bg); if (heap._c !== ink) heap.style.color = heap._c = ink;
    piles.forEach((p, n) => { let x = X + Math.max(0, (W - width(p) * k * .865) / 2); for (const g of p) {
      const u = clamp((age - .05 - g.i * .035) / .62), floor = Y + H + g.bh * k, y = mix(Y - g.bh * k * (.5 + n * .4), floor, u * u), cx = x + g.bw * k / 2; x += g.bw * k * .865;
      heap.children[g.i].style.transform = `translate(${cx.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(g.a * Math.min(1, u / .6)).toFixed(1)}deg) scale(${k.toFixed(3)}) translate(${(-g.gw / 2).toFixed(1)}px,${(-(BASE - CAP / 2)).toFixed(1)}px)`;
    } });
    if (age >= .05 + all.length * .035 + .64) landed = true; return true;
  }

  /* ---------- what the app calls ---------- */
  function sizeUp(next) { if (next) size.inset = { ...next }; const w = el.clientWidth, h = el.clientHeight, same = w === size.w && h === size.h && !next; size.w = w; size.h = h; return !same; }
  const usable = () => size.w > 40 && size.h > 40;
  const signature = s => JSON.stringify([s.id, s.key, s.mode, s.names, s.amount, s.clock.length, s.clockTag, s.round, s.showNext, s.next && [s.next.key, s.next.tag, s.next.names, s.next.amount], s.note, s.lead, s.lastTen, figure && s.teach && [s.teach, s.mirror], s.breath, s.fallen, Math.round(s.p * 12), Math.round(s.heat * 60)]);
  const api = {
    show(s) {
      if (dead || !s) return; const was = scene; scene = normal(s); if (scene.mode !== 'paused') fallen = landed = false; else { fallen ||= reduced; scene.fallen = fallen; }
      if (!size.w) sizeUp(); if (!usable()) { dirty = true; return; }
      if (was?.breath !== scene.breath) breathAt = clockNow;
      if (scene.id !== id) { id = scene.id; t0 = clockNow; const words = sceneInWords(scene); if (words) root.setAttribute('aria-label', words); }
      const g = signature(scene);
      if (g !== sig) { sig = g; apply(false); dirty = true; }
      else { const c = fields.find(f => (f.role === 'clock' || f.role === 'pale3') && !f.dead)?.pieces.get('c'); if (c && c.t !== scene.clock) { c.el.textContent = c.t = scene.clock; c.for = null; dirty = true; } }
      if (scene.lastTen && was?.clock !== scene.clock && !reduced) kick = 1;
    },
    frame(now) {
      if (dead) return false; if (!whenHidden && document.hidden) { last = null; return false; }
      askFont(); if (last != null && now - last < STEP - 4 && now >= last) return true;
      const dt = last == null ? 0 : clamp((now - last) / 1000, 0, .05); last = clockNow = now; if (!scene || !usable()) return false;
      if (!sig) api.show(scene); if (landed && !fallen) { fallen = true; api.show(scene); }
      if (!dirty && !moving && !fields.busy) return false;
      const more = draw(now, dt); fields.busy = more; return !!(more || moving || scene.lastTen);
    },
    resize(next) { if (dead) return; const changed = sizeUp(next); if (!scene || !usable()) return; if (changed || !sig) { sig = signature(scene); apply(true); draw(clockNow, 0); } },
    settle() { if (scene?.mode === 'paused' && !fallen) { fallen = true; api.show(scene); } for (const f of fields) { if (f.dead) { f.at = { ...f.to }; f.vel = { x0: 0, y0: 0, x1: 0, y1: 0 }; } else { snap(f); f.c = null; } for (const q of f.pieces.values()) snap(q); } kick = 0; amp = scene && !reduced && !scene.lastTen && !['paused', 'ready'].includes(scene.mode) ? 1 : 0; if (scene) draw(clockNow, 0); },
    still(ms) { held = ms; if (scene) draw(clockNow, 0); },
    colours() {
      const at = plan?.fields || [], top = at.find(f => f.y0 <= 0), low = [...at].reverse().find(f => f.y1 >= size.h - 1), bg = f => fields.find(x => x.key === f?.key)?.want || HOLE;
      const across = at.filter(f => f.y0 <= 0).sort((a, b) => a.x0 - b.x0), other = across.find(f => bg(f) !== bg(across[0])), far = bg(across[across.length - 1]);
      return { bar: bg(top), ink: textOn(bg(top)), foot: bg(low), footInk: textOn(bg(low)), split: other ? Math.round(other.x0) : null, barRight: far, inkRight: textOn(far) };
    },
    smallest() {
      const out = {}; for (const f of fields) if (!f.dead && ['now', 'clock', 'pale2', 'pale3'].includes(f.role)) for (const q of f.pieces.values()) if (q.sort === 'l') { const r = q.role; if (r) out[r] = Math.min(out[r] ?? 1e9, q.high); } return out;
    },
    get font() { return family === SPARE ? 'spare' : 'web'; },
    destroy() { if (dead) return; dead = true; document.fonts?.removeEventListener?.('loadingdone', askFont); if (figOn) figure?.hide(); root.remove(); fields = []; scene = null; },
  };
  /* a scene written by hand, with only the fields in BUILD.md, works too */
  function normal(s) {
    const names = s.names?.length ? s.names : [s.lines?.length ? s.lines : ['GO']], amount = s.amount || [s.side && { role: 'side', t: s.side }, s.detail && { role: 'reps', t: s.detail }, s.load && { role: 'load', t: s.load }].filter(Boolean);
    const next = s.next && { key: 'next', tag: 'Next', kind: 'work', ...s.next, names: s.next.names?.length ? s.next.names : [s.next.lines], amount: s.next.amount || (s.next.detail ? [{ role: 'reps', t: s.next.detail }] : []) };
    return { id: s.lines?.join(' '), key: s.lines?.join(' ') ?? '', clockTag: s.clockMeans || 'left', p: 0, heat: 0, note: '', move: null, round: null, showNext: next ? s.mode === 'rest' ? 'big' : 'strip' : null, lead: null, ...s, clock: s.clock || '', names, amount, next: next || null, was: s.was ? normal(s.was) : s.mode === 'paused' ? { names, amount, lines: names[0] } : null };
  }
  calibrate(); askFont(); return api;
}
