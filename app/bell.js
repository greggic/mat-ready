/* The kettlebell. Lifted out of concepts/iron and rebuilt as one module: no page, no timer, no storage, no web font.

   const bell = createBell(canvas, { reduced: false, titles: ['Learn it', 'Build it', 'Own it'] });
   bell.set({ block, marks, older: [marksOfEarlierBells] });        marks come from marks.js
   bell.place(rect, { closeUp: markId });  requestAnimationFrame(function go(t) { bell.frame(t); requestAnimationFrame(go); });

   All positions (place, at) are CSS pixels from the canvas's own top left corner.

   How it stays quick. Each mark has its own small layer in the graphics memory. Its strokes are worked out here as plain numbers, never on
   a drawing canvas, and only the layer that changed is sent. While a mark is being cut nothing is sent at all: the layer goes over once,
   with a note of when each stroke lands, and the shader is only told how far along it is. Colour is one number for each mark.
   Work waits for a quiet frame, frame() draws nothing when nothing has changed, and the number of pixels has a limit. */

import { heatColour, ROOMS } from './heat.js';

/* ================= colours ================= */
const clamp = (a, b, x) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { x = clamp(0, 1, (x - a) / (b - a)); return x * x * (3 - 2 * x); };
const bytes = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), heatRGB = t => bytes(heatColour(t)), DAY = bytes(ROOMS.day.field), NIGHT = bytes(ROOMS.forge.field);
export { heatColour };
const EFFORT = [[169, 165, 157], [159, 153, 145], [196, 166, 96], [204, 168, 92], [190, 132, 52], [178, 108, 36], [140, 62, 38], [112, 44, 62], [86, 33, 92], [28, 44, 122], [52, 98, 150]];
/** The colour a mark takes for an effort of 1 to 10. Nothing said yet is plain steel. For buttons and lists that should match the bell. */
export const effortColour = e => `rgb(${EFFORT[clamp(0, 10, Math.round(e || 0))].join(', ')})`;
const TEMPER = [0, .06, .17, .26, .33, .41, .52, .645, .705, .80, .94], temperOf = e => { if (!e) return 0; e = clamp(1, 10, e); const i = Math.floor(e); return mix(TEMPER[i], TEMPER[Math.min(10, i + 1)], e - i); };

/* ================= the strokes of a mark =================
   A mark's place is 600 by 210. The number sits on the left, the work on the right, the day along the bottom.
   A path: {p: [x, y, x, y...], w: half width, taper, flat, gold, o: which blow cuts it} */
const PW = 600, PH = 210, X0 = 214, X1 = 584, Y0 = 20, Y1 = 152;
const FONT = {
  0: 'M0 2Q0 0 2 0Q4 0 4 2L4 5Q4 7 2 7Q0 7 0 5L0 2', 1: 'M0 1.5L1.7 0L1.7 7', 2: 'M0 2Q0 0 2 0Q4 0 4 2Q4 3.2 3 4.2L0 7L4 7', 3: 'M0 1.6Q.2 0 2 0Q4 0 4 1.75Q4 3.4 1.5 3.4M2 3.4Q4 3.4 4 5.2Q4 7 2 7Q.1 7 0 5.3',
  4: 'M3 7L3 0L0 4.9L4.2 4.9', 5: 'M3.8 0L.5 0L.3 3Q1 2.5 2 2.5Q4 2.5 4 4.7Q4 7 2 7Q.3 7 0 5.5', 6: 'M3.8 1.5Q3.5 0 2 0Q0 0 0 2.2L0 5Q0 7 2 7Q4 7 4 4.9Q4 3 2 3Q.4 3 0 4.5', 7: 'M0 0L4 0L1.5 7',
  8: 'M2 3.3Q.3 3.3 .3 1.7Q.3 0 2 0Q3.7 0 3.7 1.7Q3.7 3.3 2 3.3Q0 3.3 0 5.1Q0 7 2 7Q4 7 4 5.1Q4 3.3 2 3.3', 9: 'M.2 5.5Q.5 7 2 7Q4 7 4 4.8L4 2Q4 0 2 0Q0 0 0 2.1Q0 4 2 4Q3.6 4 4 2.5',
  ':': 'M.4 2.1L.4 2.3M.4 5.1L.4 5.3', '.': 'M.4 6.8L.4 7', A: 'M0 7L2 0L4 7M.8 4.7L3.2 4.7', B: 'M2 3.4Q3.7 3.4 3.7 1.7Q3.7 0 2 0L0 0L0 7L2 7Q4 7 4 5.2Q4 3.4 2 3.4L0 3.4', C: 'M4 1.8Q3.8 0 2 0Q0 0 0 2L0 5Q0 7 2 7Q3.8 7 4 5.2',
  D: 'M0 0L0 7L1.6 7Q4 7 4 4.6L4 2.4Q4 0 1.6 0L0 0', E: 'M3.5 0L0 0L0 7L3.5 7M0 3.4L3 3.4', F: 'M3.5 0L0 0L0 7M0 3.4L3 3.4', G: 'M4 1.8Q3.8 0 2 0Q0 0 0 2L0 5Q0 7 2 7Q4 7 4 5L4 3.8L2.3 3.8', H: 'M0 0L0 7M4 0L4 7M0 3.4L4 3.4', I: 'M.3 0L.3 7',
  J: 'M3 0L3 5.2Q3 7 1.5 7Q0 7 0 5.4', K: 'M0 0L0 7M3.8 0L0 4M1.4 2.7L4 7', L: 'M0 0L0 7L3.4 7', M: 'M0 7L0 0L2.4 4.4L4.8 0L4.8 7', N: 'M0 7L0 0L4 7L4 0', O: 'M0 2Q0 0 2 0Q4 0 4 2L4 5Q4 7 2 7Q0 7 0 5L0 2', P: 'M0 7L0 0L2 0Q4 0 4 2Q4 4 2 4L0 4',
  Q: 'M0 2Q0 0 2 0Q4 0 4 2L4 5Q4 7 2 7Q0 7 0 5L0 2M2.6 5L4.3 7.4', R: 'M0 7L0 0L2 0Q4 0 4 1.9Q4 3.8 2 3.8L0 3.8M2 3.8L4 7', S: 'M3.9 1.6Q3.6 0 2 0Q0 0 0 1.7Q0 3 2 3.4Q4 3.9 4 5.3Q4 7 2 7Q.2 7 0 5.4', T: 'M0 0L4 0M2 0L2 7', U: 'M0 0L0 5Q0 7 2 7Q4 7 4 5L4 0',
  V: 'M0 0L2 7L4 0', W: 'M0 0L1.3 7L2.7 1.5L4.1 7L5.4 0', X: 'M0 0L4 7M4 0L0 7', Y: 'M0 0L2 3.6L4 0M2 3.6L2 7', Z: 'M0 0L4 0L0 7L4 7',
};
const glyphs = new Map();
function glyph(ch) {
  if (glyphs.has(ch)) return glyphs.get(ch);
  const subs = []; let w = 0;
  for (const [, c, a] of (FONT[ch] || '').matchAll(/([MLQ])([^MLQ]*)/g)) {
    const n = a.trim().split(/\s+/).map(Number);
    if (c === 'M') subs.push([...n]);
    else { const s = subs[subs.length - 1], x = s[s.length - 2], y = s[s.length - 1]; if (c === 'L') s.push(...n); else for (let i = 1; i <= 7; i++) { const t = i / 7, u = 1 - t; s.push(u * u * x + 2 * u * t * n[0] + t * t * n[2], u * u * y + 2 * u * t * n[1] + t * t * n[3]); } }
  }
  for (const s of subs) for (let i = 0; i < s.length; i += 2) w = Math.max(w, s[i]);
  const g = { subs, w: ch === ' ' ? 1.6 : w }; glyphs.set(ch, g); return g;
}
/* text cut with strokes. h is the height, w half the stroke's width. Squeezed to fit max. align: 0 left, .5 centre */
function lettering(text, x, y, h, w, max, extra = {}, align = 0) {
  const s = h / 7, gap = w * 2 + h * .085, G = [...text.toUpperCase()].map(glyph), full = G.reduce((a, g) => a + g.w * s + gap, -gap) + w * 2, sq = Math.min(1, max / full), out = [];
  let at = x - full * sq * align + w * sq;
  for (const g of G) { for (const p of g.subs) out.push({ p: p.map((v, i) => i % 2 ? y + v * s : at + v * s * sq), w: w * Math.max(.72, sq), ...extra }); at += (g.w * s + gap) * sq; }
  return out;
}
const straight = (x, y, u, v) => { const n = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / 16)), p = []; for (let i = 0; i <= n; i++) p.push(mix(x, u, i / n), mix(y, v, i / n)); return p; };
const arc = (cx, cy, rx, ry, a, b) => { const n = Math.max(4, Math.ceil(Math.abs(b - a) * Math.max(4, Math.max(rx, ry) / 9))), p = []; for (let i = 0; i <= n; i++) { const t = mix(a, b, i / n); p.push(cx + Math.cos(t) * rx, cy - Math.sin(t) * ry); } return p; };
const dot = (x, y, w, more) => ({ p: [x, y, x + .1, y], w, ...more });

/** Every path of a mark, and the blows that cut it: {paths, hits: [{x, y, big}]} */
export function drawingOf(m) {
  const paths = [], hits = [], S = m.strokes || [], W = X1 - X0;
  const blow = (list, big = false) => { if (!list.length) return; const o = hits.length; for (const q of list) paths.push({ ...q, o }); const a = list[0].p; hits.push({ x: a[0], y: a[1], big }); };
  // the day, and when he trained
  blow([{ p: straight(22, 188, 578, 188), w: 2.6 }, { p: [300, 180, 300, 188], w: 2.4 }]);
  if (m.clock) { const a = 22 + 556 * m.clock.from / 1440, b = Math.max(a + 7, 22 + 556 * m.clock.to / 1440); blow([{ p: straight(a, 186, b, 186), w: 8 }]); }

  const arrows = (list, x0, x1) => {       // sideways arrows, one for each hard minute, in their groups
    const all = list.map(b => ({ g: b.group, n: Math.max(1, Math.round(b.seconds / 60)), b })), n = all.reduce((a, b) => a + b.n, 0), gaps = all.filter((b, i) => i && (b.g !== all[i - 1].g)).length;
    const step = Math.min(38, (x1 - x0) / (n + gaps * .75)); let x = x0 + (x1 - x0 - step * (n + gaps * .75)) * .5;
    all.forEach((b, i) => { if (i && b.g !== all[i - 1].g) x += step * .75; for (let k = 0; k < b.n; k++, x += step) { const d = Math.min(22, step * .95), y = (Y0 + Y1) / 2; blow([{ p: [...straight(x, Y0 + 8, x + d, y), ...straight(x + d, y, x, Y1 - 8).slice(2)], w: Math.min(6.4, step * .24), taper: 1 }], k === b.n - 1); } });
  };
  if (m.kind === 'strength') {
    const tail = S.filter(x => x.group === 'finish'), sets = S.filter(x => x.group !== 'finish'), end = tail.length ? X1 - 78 : X1;
    const gaps = sets.filter((x, i) => i && x.group !== sets[i - 1].group).length, step = Math.min(34, (end - X0) / (sets.length + gaps * .8)); let x = X0 + step * .5;
    sets.forEach((s, i) => {
      if (i && s.group !== sets[i - 1].group) x += step * .8;
      const gold = !!s.record, big = i === sets.length - 1 || sets[i + 1].group !== s.group;
      if (s.as === 'pulls') { const r = Math.min(8.4, step * .42), gap = Math.min(r * 2.5, 122 / Math.max(1, s.reps - 1)); blow(Array.from({ length: s.reps }, (_, k) => dot(x, Y1 - r - k * gap, r, { gold })), big); }
      else {
        const w = Math.min(3.6 + s.kg * .24, step * .47), top = Math.max(Y0, Y1 - (s.as === 'hold' ? 24 + s.seconds * 1.65 : 22 + Math.min(s.reps, 16) * 6.7));
        blow([{ p: straight(x + 2.5, top, x - 2.5, Y1 + 2), w, taper: 1, gold }, ...(s.as === 'hold' ? [{ p: straight(x - step * .4, top, x + step * .4 + 2, top), w: Math.max(2.8, w * .6), gold }] : [])], big);
      }
      x += step;
    });
    const rounds = tail.filter(t => t.as === 'round').length, extra = tail.filter(t => t.as === 'move').length, bouts = tail.filter(t => t.as === 'bout'), n = rounds + bouts.length, gold = !!m.circuit?.record, cx = X1 - 31;
    const gap = Math.min(20, 104 / Math.max(1, n));
    for (let i = 0; i < n; i++) { const y = Y1 - 4 - i * gap, w = Math.min(5, gap * .3); blow([{ p: rounds ? [cx - 26, y, cx, y - Math.min(16, gap * .9), cx + 26, y] : straight(cx - 26, y, cx + 26, y), w, gold }], i === n - 1); }
    if (extra) blow(Array.from({ length: extra }, (_, i) => dot(cx + (i - (extra - 1) / 2) * Math.min(14, 54 / extra), Math.max(Y0 + 2, Y1 - 26 - n * gap), Math.min(4.6, 20 / extra))));
  } else if (m.kind === 'circuit') {
    const c = m.circuit, cx = (X0 + X1) / 2, cy = Y1 + 2, rx = W / 2 - 4, ry = cy - Y0, per = Math.max(1, c.per), N = Math.max(1, c.rounds * per + c.items);
    const open = c.time && c.limit ? clamp(.12, 1, c.time / c.limit) : 1, ang = i => Math.PI * (1 - open * i / N), gold = !!c.record;
    blow([{ p: arc(cx, cy, rx, ry, Math.PI, Math.PI * (1 - open)), w: 4.6, gold }, { p: straight(cx - rx, cy, cx + rx, cy), w: 2.4 }]);
    const crowd = Math.PI * open * rx * .6 / N;
    for (let i = 1; i <= N; i++) { const a = ang(i), round = i <= c.rounds * per && i % per === 0, r = round ? .2 : .6, x = Math.cos(a), y = Math.sin(a); blow([{ p: straight(cx + x * rx * .9, cy - y * ry * .9, cx + x * rx * r, cy - y * ry * r), w: Math.min(round ? 7.4 : 4, crowd * (round ? .7 : .36)), taper: 1, gold: gold && round }], round); }
  } else if (m.kind === 'intervals') arrows(S, X0, X1);
  else if (m.kind === 'steady') {
    const n = S[0].n, rows = Math.max(1, Math.ceil(n / 10 - .02)), gap = Math.min(30, (Y1 - Y0) / rows), amp = Math.min(9, gap * .34), top = (Y0 + Y1) / 2 - gap * (rows - 1) / 2;
    for (let r = 0; r < rows; r++) for (let h = 0; h < 2; h++) { const a = h * 5, b = Math.min(a + 5, n - r * 10); if (b <= a + .05) continue; const p = []; for (let i = 0; i <= Math.ceil((b - a) * 9); i++) { const t = Math.min(b, a + i / 9); p.push(X0 + W * t / 10, top + r * gap - amp * Math.cos(t * Math.PI * 2)); } blow([{ p, w: Math.min(5, gap * .21) }], h === 1); }
  } else if (m.kind === 'calm') {
    const n = S[0].n / 5, all = Math.max(1, Math.ceil(n - .05)), cx = (X0 + X1) / 2;
    for (let i = 0; i < all; i++) { const u = (i + 1) / Math.max(all, 4), part = clamp(.06, 1, n - i); blow([{ p: arc(cx, Y1 + 2, (W / 2 - 6) * u, (Y1 - Y0) * u, Math.PI, Math.PI * (1 - part)), w: Math.min(5, 26 / Math.max(all, 4)) }], i === all - 1); }
    blow([dot(cx, Y1 - 2, 6.5)]);
  } else if (m.kind === 'class') {
    const n = S[0].n / 10, all = Math.max(1, Math.ceil(n - .05)), step = Math.min(62, W / (all + .45)), rx = step * .7, cx = X0 + (W - step * (all - 1)) / 2, y = (Y0 + Y1) / 2;
    for (let i = 0; i < all; i++) blow([{ p: arc(cx + i * step, y, rx - 5, 48, Math.PI, Math.PI - Math.PI * 2 * clamp(.05, 1, n - i)), w: Math.min(6.4, step * .13) }], i === all - 1);
  } else if (m.kind === 'minutes') {
    const n = Math.max(1, Math.round(S[0].n)), gates = Math.ceil(n / 5), rows = gates > 6 ? 2 : 1, per = Math.ceil(gates / rows), gw = Math.min(62, W / per), h = rows === 1 ? 92 : 56;
    for (let g = 0; g < gates; g++) { const k = Math.min(5, n - g * 5), x = X0 + (g % per) * gw + 4, y = rows === 1 ? 42 : Y0 + 2 + Math.floor(g / per) * 70, q = []; for (let i = 0; i < Math.min(4, k); i++) { const u = x + gw * (.1 + i * .2); q.push({ p: straight(u + 2, y, u - 2, y + h), w: 3.6, taper: 1 }); } if (k === 5) q.push({ p: straight(x - 1, y + h * .82, x + gw * .8, y + h * .18), w: 3.6, taper: 1 }); blow(q, k === 5); }
  } else blow([{ p: straight(X0 + 90, Y1, X1 - 90, Y0), w: 12, taper: 1 }], true);

  const notes = [...(m.tests || []).map(t => ({ p: arc(0, 0, 9.5, 9.5, 0, Math.PI * 2), w: 3.4, gold: !!t.record })), ...(m.also || []).map(() => dot(0, 0, 6.5))].slice(0, 4);
  if (notes.length) blow(notes.map((q, i) => ({ ...q, p: q.p.map((v, k) => k % 2 ? v + 146 : v + 186 - i * 28) })));
  const nth = m.nth ? m.nth + ([, 'st', 'nd', 'rd'][m.nth % 100 > 10 && m.nth % 100 < 14 ? 0 : m.nth % 10] || 'th') : '';
  if (m.number) { const t = String(m.number.text), h = t.length > 4 ? 74 : 88; blow([...lettering(t, 22, 26 + (88 - h) / 2, h, t.length > 3 ? 9 : 10.5, 172), ...lettering(m.number.unit || '', 22, 132, 25, 4.6, 172 - notes.length * 27 - (nth ? 62 : 0)), ...(nth ? lettering(nth, 194 - notes.length * 27, 132, 25, 4.2, 60, {}, 1) : [])], true); }
  else hits[hits.length - 1].big = true;
  return { paths, hits };
}

/* ================= strokes to a height map ================= */
const LEVELS = 6;
/* fills h (height, brass) and, if given, o (which blow, how far along). Both are two bytes a pixel. */
function raster(paths, TW, TH, h, o) {
  h.fill(0, 0, TW * TH * 2); if (o) o.fill(255);
  const sx = TW / PW, sy = TH / PH, spare = o ? 7 : 0;
  for (const q of paths) {
    const p = q.p, n = p.length / 2; let total = 0, run = 0; for (let i = 1; i < n; i++) total += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
    const w = q.w, R = w + spare, gold = q.gold ? 255 : 0;
    for (let i = 1; i < n; i++) {
      const ax = p[i * 2 - 2], ay = p[i * 2 - 1], bx = p[i * 2] - ax, by = p[i * 2 + 1] - ay, L = Math.hypot(bx, by), l2 = L * L || 1;
      const xa = Math.max(0, Math.floor((Math.min(ax, ax + bx) - R) * sx)), xb = Math.min(TW - 1, Math.ceil((Math.max(ax, ax + bx) + R) * sx)), ya = Math.max(0, Math.floor((Math.min(ay, ay + by) - R) * sy)), yb = Math.min(TH - 1, Math.ceil((Math.max(ay, ay + by) + R) * sy));
      const R2 = R * R, kx = 1 / sx, tdx = bx * kx / l2;
      for (let y = ya; y <= yb; y++) {
        const py = (y + .5) / sy - ay; let px = (xa + .5) * kx - ax, tt = (px * bx + py * by) / l2;
        for (let x = xa, k = (y * TW + xa) * 2; x <= xb; x++, k += 2, px += kx, tt += tdx) {
          const t = tt < 0 ? 0 : tt > 1 ? 1 : tt, dx = px - bx * t, dy = py - by * t, d2 = dx * dx + dy * dy; if (d2 > R2) continue;
          const d = Math.sqrt(d2), a = total ? (run + L * t) / total : 0; let ww = w; if (q.taper) { if (a < .3) ww = w * (.45 + 1.004 * Math.sqrt(a)); else { const z = (a - .3) / .7; ww = w * (1 - .62 * z * z); } }
          if (d < ww) { const v = (ww - d) / (q.flat ? 3.4 : 11), b = v >= 1 ? 255 : (v * 255) | 0; if (b > h[k]) { h[k] = b; h[k + 1] = gold; if (o) { o[k] = q.o; o[k + 1] = (a * 254) | 0; } } }
          else if (o && o[k] === 255 && h[k] === 0) { o[k] = q.o; o[k + 1] = (a * 254) | 0; }
        }
      }
      run += L;
    }
  }
}
/* the smaller copies of a layer, made here so that only this layer is touched */
function halve(a, w, h, out) { const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * 2 * w + x * 2) * 2, j = i + w * 2, k = (y * W + x) * 2; out[k] = (a[i] + a[i + 2] + a[j] + a[j + 2] + 2) >> 2; out[k + 1] = (a[i + 1] + a[i + 3] + a[j + 1] + a[j + 3] + 2) >> 2; } return out; }

/* ================= the shape ================= */
const D2R = Math.PI / 180, L0 = -44.5 * D2R, LR = 18.4 * D2R, FL = -.86, DIST = 7.5, BEHIND = [[-1.42, 0, -2.5], [1.5, 0, -3.1]];
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const sd = (x, y, z) => {
  const Y = y * 1.015; let b = Math.sqrt(x * x + Y * Y + z * z) - 1; b = -smin(-b, y + .86, .16);
  const w = 1 + .13 * (1.3 - y), qx = Math.abs(x / w) - .26, qy = Math.abs(y - .93) - .34, ax = qx > 0 ? qx : 0, ay = qy > 0 ? qy : 0, r = Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(qx, qy), 0) - .36, n = .152 + .06 * smooth(1.3, .75, y);
  return smin(b, Math.sqrt(r * r + z * z) - n, .30);
};

/* ================= the metal: shaders ================= */
const SDF=`
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float sd(vec3 p){float b=length(p*vec3(1.,1.015,1.))-1.;b=-smin(-b,p.y+.86,.16);
 float w=1.+.13*(1.3-p.y);vec2 q=abs(vec2(p.x/w,p.y-.93))-vec2(.62,.70)+.36;float r=length(max(q,0.))+min(max(q.x,q.y),0.)-.36;
 float t=length(vec2(r,p.z))-(.152+.06*smoothstep(1.3,.75,p.y));return smin(b,t,.30);}`;
const NOI=`uniform sampler3D uNoi;
vec4 nz(vec3 p){vec4 t=texture(uNoi,p*.125);return vec4(t.xyz*2.-1.,t.w);}
const mat3 RT=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);vec4 nr(vec3 p){vec4 t=nz(RT*p);t.xyz=t.xyz*RT;return t;}`;
const COL=`
vec3 bb(float t){t=clamp(t,0.,1.25);vec3 c=vec3(smoothstep(.02,.45,t),pow(smoothstep(.20,1.3,t),1.75)*.56,pow(smoothstep(.62,1.35,t),1.6)*.42);return c*(.10+2.0*t*t);}
vec3 tone(vec3 c){c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);return pow(clamp(c,0.,1.),vec3(.4545));}`;
const VS=`#version 300 es
in vec3 a;uniform mat3 uV;uniform vec3 uEye,uOff;uniform vec2 uS,uO,uYaw;out vec3 vP,vW;
void main(){vP=a;vec3 w=vec3(uYaw.x*a.x+uYaw.y*a.z,a.y,-uYaw.y*a.x+uYaw.x*a.z)+uOff;vW=w;vec3 c=uV*(w-uEye);gl_Position=vec4(c.xy*uS+uO*-c.z,(-c.z-3.)/12.*-c.z,-c.z);}`;
const FS=`#version 300 es
precision highp float;precision highp sampler3D;precision highp sampler2DArray;in vec3 vP,vW;out vec4 o;
uniform sampler2DArray uEng;uniform sampler2D uOrd;uniform vec4 uPan[24],uFlat;uniform vec2 uYaw,uTex;uniform vec3 uEye,uHit,uOff,uCut;uniform float uRoom,uFront,uHot,uBurn,uPull,uFlash,uFar,uLamp;uniform vec2 uCool;
${NOI}${SDF}${COL}
vec3 grd(vec3 p){vec2 e=vec2(.004,-.004);return normalize(e.xyy*sd(p+e.xyy)+e.yyx*sd(p+e.yyx)+e.yxy*sd(p+e.yxy)+e.xxx*sd(p+e.xxx));}
vec3 rot(vec3 a){return vec3(uYaw.x*a.x+uYaw.y*a.z,a.y,-uYaw.y*a.x+uYaw.x*a.z);}
float bx(vec3 d,vec3 L,vec2 s,float f){float k=dot(d,L);if(k<=.02)return 0.;vec3 U=normalize(cross(vec3(0,1,0),L)),V=cross(L,U);vec2 q=abs(vec2(dot(d,U),dot(d,V))/k)-s;return smoothstep(f,-f,q.x)*smoothstep(f,-f,q.y);}
vec3 env(vec3 d,float r,vec3 heat){
 float f=.03+r*.9;
 vec3 wall=vec3(.50,.51,.50);
 vec3 day=mix(wall*.62,wall*.42,smoothstep(-.2,.9,d.y));                       /* dim ceiling so the lights read */
 day=mix(day,wall*.95,smoothstep(.25+r,-.55-r,d.y));                            /* bright floor */
 day*=mix(1.,.34,smoothstep(.1-r,.85+r*.4,d.x)*smoothstep(-.7,.1,d.y));          /* a dark side */
 vec3 win=vec3(3.6,3.65,3.6)*bx(d,normalize(vec3(-.72,.62,.55)),vec2(.42,.62),f)*(1.-.72*uLamp);
 float gr=1.-.8*(1.-smoothstep(.0,.05+r,abs(dot(d,normalize(vec3(.6,0,.8)))+.02)))*(1.-smoothstep(.15,.4,r));win*=gr;
 vec3 strip=vec3(2.2,2.25,2.3)*bx(d,normalize(vec3(.93,.22,-.12)),vec2(.13,.9),f*.7);
 vec3 top=vec3(1.1)*bx(d,normalize(vec3(.1,1.,-.25)),vec2(.7,.35),f);
 day+=win+strip+top;
 vec3 nig=vec3(.018,.014,.012)+vec3(.55,.42,.34)*bx(d,normalize(vec3(-.72,.62,.55)),vec2(.42,.62),f)*.55+vec3(.75,.62,.5)*bx(d,normalize(vec3(.93,.22,-.12)),vec2(.13,.9),f*.7)*.8;
 nig+=heat*.35*smoothstep(.1,-.7,d.y);
 /* a work lamp behind his shoulder, close up only, so the colour of a mark is fair in either room */
 float front=smoothstep(.25,1.,d.z),lamp=front*uLamp;nig+=vec3(.62,.58,.53)*max(lamp,front*.34);day=mix(day,vec3(.95,.94,.91),lamp*.7);
 return mix(day,nig,uRoom)+heat*.06*(1.-uRoom)*smoothstep(.1,-.7,d.y);}
vec3 temper(float t){
 vec3 c=mix(vec3(.62,.60,.57),vec3(.80,.66,.36),smoothstep(.05,.26,t));c=mix(c,vec3(.70,.42,.13),smoothstep(.28,.44,t));c=mix(c,vec3(.50,.20,.13),smoothstep(.44,.57,t));
 c=mix(c,vec3(.32,.15,.30),smoothstep(.57,.68,t));c=mix(c,vec3(.10,.17,.38),smoothstep(.68,.79,t));c=mix(c,vec3(.24,.38,.50),smoothstep(.82,.95,t));float l=dot(c,vec3(.35,.45,.2));return mix(vec3(l),c,.80)*1.04;}
vec2 h2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453);}
void main(){
 vec3 p=vP,N=grd(p);p-=N*sd(p);N=grd(p);
 float len=length(p),lat=asin(clamp(p.y/len,-1.,1.)),lon=atan(p.x,p.z);
 float px=max(length(dFdx(vP)),length(dFdy(vP)));
 float bm=1.-smoothstep(.10,.20,abs(length(p*vec3(1.,1.015,1.))-1.));
 float u=fract(lon/6.2831853+.0833333),v=(lat-(${L0.toFixed(5)}))/${LR.toFixed(5)};
 float cu=u*6.,row=floor(v),col=min(floor(cu),5.);float inP=step(0.,row)*step(row,3.)*bm;
 int id=int(clamp(row,0.,3.))*6+int(col);vec4 pn=uPan[id];
 vec4 n1=nr(p*6.),n2=nz(p*17.+3.),n3=nr(p*41.+7.),n4=nr(p*2.3+1.);
 float fu=fract(cu),fv=fract(v),cl=cos(lat);
 float ed=min(min(fu,1.-fu)*1.047*cl,min(fv,1.-fv)*.3211);
 /* polished from the left, only as far as the work went */
 float far=step(.001,pn.x)*smoothstep(-.04,.04,pn.x*1.20-.05-fu+(n1.w-.5)*.12);
 float forged=inP*far*smoothstep(.004,.03,ed+(n1.w-.5)*.035+(n2.w-.5)*.02);
 float hand=smoothstep(1.02,1.42,p.y);
 float burn=hand*uBurn*smoothstep(.15,.6,uBurn+.35*(n1.w-.3));
 float work=max(forged,burn);
 /* rough sand casting, ground away where it has been worked */
 float raw=1.-.93*work;
 vec3 g=(n1.xyz*.05+n2.xyz*.13+n3.xyz*.17)*raw*mix(1.,.72,uBurn);
 float pit=smoothstep(.74,.90,n2.w)*raw;g+=n2.xyz*pit*.35;
 /* hammer facets */
 vec3 Tu=normalize(vec3(p.z,0,-p.x)+1e-5),Tv=normalize(cross(N,Tu));if(Tv.y<0.)Tv=-Tv;
 vec2 hc=vec2(lon*cl*10.5,lat*10.5);vec2 ic=floor(hc),fc=fract(hc);float b1=9.;vec2 bd=vec2(0),bi=vec2(0);
 for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 q=vec2(i,j),r=q+h2(ic+q)*.9-fc;float d=dot(r,r);if(d<b1){b1=d;bd=r;bi=ic+q;}}
 vec2 tilt=((h2(bi+7.)-.5)*.012-bd*.075)*smoothstep(.75,.0,b1);g+=(Tu*tilt.x+Tv*tilt.y)*forged;
 /* the mark: its own layer, or the raised name on the shoulder */
 float lod=clamp(log2(px*uTex.x*.95)+.15,0.,5.);vec2 lt=vec2((abs(lon)>1.5708?lon-sign(lon)*3.14159:lon)/1.5+.5,(lat-.63)/.29);
 float nam=bm*step(4.02,v)*step(0.,lt.x)*step(lt.x,1.)*step(0.,lt.y)*step(lt.y,1.);float h0=0.,gold=0.,isE=inP*pn.w+nam,age=99.;
 if(isE>0.){vec3 tc=nam>.5?vec3(lt.x,1.-lt.y,24.):vec3(fu,1.-fv,float(id));vec2 e=1.2/uTex*max(1.,exp2(lod)*.7);
  vec2 hg=textureLod(uEng,tc,lod).rg;h0=hg.r;gold=hg.g/max(hg.r,.02)*step(.004,hg.g);gold=min(gold,1.);
  float hx=textureLod(uEng,tc+vec3(e.x,0,0),lod).r-textureLod(uEng,tc-vec3(e.x,0,0),lod).r,hy=textureLod(uEng,tc-vec3(0,e.y,0),lod).r-textureLod(uEng,tc+vec3(0,e.y,0),lod).r;
  vec2 sz=nam>.5?vec2(1.5,.29):vec2(1.0472,.32114);float vis=1.;
  if(nam<.5&&uCut.x==float(id)){vec2 od=texelFetch(uOrd,ivec2(tc.xy*uTex),0).rg*255.;age=uCut.y-od.r-od.g/255.;vis=od.r>254.?0.:smoothstep(0.,.05,age);}
  float dep=nam>.5?.020:-.020;vec2 s=vec2(hx/(2.*e.x*sz.x*cl),hy/(2.*e.y*sz.y))*dep;s=clamp(s,-1.5,1.5)*vis*(1.-.45*gold);h0*=vis;gold*=vis;g+=(Tu*s.x+Tv*s.y)*isE;}
 float cut=smoothstep(.02,.34,h0)*inP*pn.w;gold*=cut;
 /* pull-up rings filed into the handle */
 float ring=0.;if(p.y>1.3){for(int i=0;i<12;i++){if(float(i)>=uPull)break;float x=(float(i)-(uPull-1.)*.5)*.088,dxr=(p.x-x)/.016;float e=exp(-dxr*dxr)*min(1.,uPull-float(i));ring+=e;g.x+=dxr*e*.95;}}
 g-=N*dot(g,N);vec3 n=normalize(N-g);
 /* occlusion */
 float ao=1.;ao-=max(0.,.10-sd(p+N*.10))*2.6;ao-=max(0.,.26-sd(p+N*.26))*1.35;ao=clamp(ao,.12,1.);
 float fl=clamp((p.y+.86)*.9+.30+max(N.y,0.)*.6,0.,1.);ao*=mix(1.,fl,.85);
 ao*=1.-.62*cut*(1.-gold*.8)*work;ao*=1.-.6*min(ring,1.);
 vec3 Nw=rot(n),Vw=normalize(uEye-vW),R=reflect(-Vw,Nw);float nv=clamp(dot(Nw,Vw),0.,1.);
 float tq=pn.y+(n4.w-.5)*.10-.26*(1.-smoothstep(.0,.07,ed+(n2.w-.5)*.03))+(n1.w-.5)*.05;
 vec3 tc0=temper(tq);vec3 steel=mix(vec3(.60,.585,.56),pow(tc0,vec3(1.5))*1.12,inP*forged*smoothstep(.0,.05,pn.y));
 vec3 f0=mix(vec3(.050,.050,.052),steel,work);float dark=min(1.,cut*1.25+ring)*max(work,0.);f0=mix(f0,vec3(.03,.026,.024),dark);
 /* on metal he did not get to, a cut shows bright instead of dark */
 float bare=cut*(1.-work);f0=mix(f0,vec3(.42,.41,.39),bare*.8);f0=mix(f0,vec3(.98,.70,.27),gold);
 float ro=mix(.50+.2*n2.w,.21+.10*n1.w,work);ro=mix(ro,.6,cut*work);ro=mix(ro,.30,max(gold,bare*.8));
 vec3 alb=mix(vec3(.030,.030,.032),vec3(.082,.043,.024),smoothstep(.50,.78,n4.w*.45+n1.w*.35+n2.w*.2)*raw*.75*(1.-uBurn*.7))*(1.-work);
 float y=(p.y+.86)/2.68+(n4.w-.5)*.05+(n1.w-.5)*.025;
 float sm=smoothstep(uFront+.035,uFront-.05,y);float T=uHot*(sm+(1.-sm)*.42*exp(-max(y-uFront,0.)/.085))*step(.001,uFront);
 T*=mix(1.,.84,smoothstep(.0,uFront+.01,y)*sm);
 /* the mark he is colouring has cooled, so its colour can be seen, and the metal round it still glows */
 float cool=uCool.y*step(abs(float(id)-uCool.x),.5)*inP*smoothstep(0.,.05,ed);T*=1.-.97*cool;
 float hd=length(vP-uHit);T+=uFlash*1.15*exp(-hd*hd*16.);T+=pn.z*inP*smoothstep(0.,.06,ed);
 float scale=smoothstep(.50,.66,n1.w*.35+n2.w*.40+n3.w*.25);T*=mix(1.,.93,scale*(1.-forged*.6))*mix(1.,.965,smoothstep(.35,.6,n2.w))*(.90+.20*n4.w);T*=1.+.30*cut*step(.05,T);
 float fresh=uCut.z*cut*exp(-max(age,0.)*.5)*step(0.,age);
 vec3 em=bb(T)*mix(.40,1.,nv)*(.62+.5*clamp(dot(Nw,vec3(-.45,.35,.82)),0.,1.))*mix(1.,2.4,cut)*mix(1.,ao,.75)+bb(1.05)*fresh*1.25;
 vec3 heat=bb(uHot*clamp(uFront*1.4,0.,1.));
 vec3 F=f0+(1.-f0)*pow(1.-nv,5.)*mix(.35,.75,work);
 vec3 c=env(R,ro,heat)*F*ao;
 vec3 Lk=normalize(vec3(-.62,.68,.52));float nl=max(dot(Nw,Lk),0.);
 vec3 irr=mix(vec3(.62),vec3(.035,.03,.027),uRoom)*(.55+.45*Nw.y)+nl*mix(vec3(2.1),vec3(.30,.23,.18),uRoom)+heat*.25*uRoom*max(0.,.3-Nw.y);
 c+=alb*irr*ao;
 /* the forge is dark and polished metal only shows what is round it: his lamp on the mark, or the colour he is choosing can't be told from black */
 c+=steel*work*cool*uRoom*(1.-.92*cut)*(.30+.25*Nw.y)*(.8+.4*n1.w);
 vec3 Hh=normalize(Lk+Vw);float a2=pow(ro,4.),nh=max(dot(Nw,Hh),0.),dn=nh*nh*(a2-1.)+1.;c+=min(a2/(3.14*dn*dn),9.)*nl*F*.55*ao*mix(1.,.16,uRoom);
 c=c*(1.-clamp(T*.8,0.,.8))+em;
 c=tone(c*1.12);if(uFar>0.)c=mix(c,mix(vec3(.77,.78,.785),vec3(.06,.05,.045),uRoom),uFar);o=vec4(mix(c,uFlat.rgb,uFlat.a),1.);}`;
const BV=`#version 300 es
in vec2 a;out vec2 q;void main(){q=a;gl_Position=vec4(a,1.,1.);}`;
const BF=`#version 300 es
precision highp float;in vec2 q;out vec4 o;uniform mat3 uV;uniform vec3 uEye,uOff2[2];uniform vec4 uFill;uniform vec2 uS,uO,uAt;uniform float uRoom,uFront,uHot,uFlash,uTwo;${COL}
float hs(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float occ(vec2 q){float d=length(vec2(length(q),.80));return min(1.,.86/(d*d*d)*.80);}
float shd(vec2 q){vec2 s=q-vec2(.95,-.62);vec2 ax=normalize(vec2(.84,-.54));vec2 k=vec2(dot(s,ax),dot(s,vec2(-ax.y,ax.x)));return exp(-sq(k.x/1.35)-sq(k.y/.95));}
void main(){vec3 c=normalize(vec3((q-uO)/uS,-1.)),d=c*uV;
 vec3 day=vec3(${DAY.map(v => (v / 255 / 1.02).toFixed(4))}),nig=vec3(${NIGHT.map(v => (v / 255).toFixed(4))});
 vec2 s=(q-uO)/uS;float vg=dot(s*vec2(2.2,1.6),s*vec2(2.2,1.6));
 day*=1.05-.10*smoothstep(.0,.6,vg)-.05*smoothstep(.1,-.6,s.y);
 vec3 heat=bb(uHot*clamp(uFront*1.35+.02,0.,1.)*.92+uFlash*.35);
 vec3 lin=vec3(0);
 if(d.y<-.001){float t=(${FL.toFixed(3)}-uEye.y)/d.y;vec2 f=(uEye+d*t).xz;float r=length(f);
  float a=occ(f)*.80+shd(f)*.34;for(int i=0;i<2;i++)if(uTwo>float(i)+.5){vec2 g=f-uOff2[i].xz;a+=occ(g)*.55+shd(g)*.2;}
  a*=1.-.55*clamp(uHot*uFront*1.3,0.,1.);day*=1.-min(a,.92);nig*=1.-.7*occ(f);
  float e=1.2/pow(r*r+1.2,1.5);lin+=heat*e*mix(.17,.115,uRoom)*(1.-.75*smoothstep(1.02,.55,r));}
 float g1=length((s-vec2(0,-.02))*vec2(1.,.82));lin+=heat*exp(-g1*g1*34.)*mix(.0,.055,uRoom);
 vec3 bas=mix(day,nig,uRoom);bas=pow(bas,vec3(2.2))+lin;bas=pow(bas,vec3(.4545));
 bas=min(bas,1.)+(hs(gl_FragCoord.xy)-.5)*.012;
 /* the bell's colour spreading from under it: a flat field with a crisp edge */
 o=vec4(mix(bas,uFill.rgb,smoothstep(uFill.a+1.2,uFill.a-1.2,distance(gl_FragCoord.xy,uAt))),1.);}`;
const PV=`#version 300 es
in vec2 a;in vec4 b;in vec2 c;out vec4 k;out vec2 t;void main(){k=b;t=c;gl_Position=vec4(a,0.,1.);}`;
const PF=`#version 300 es
precision mediump float;in vec4 k;in vec2 t;out vec4 o;void main(){float r=length(t);float f=k.a<0.?smoothstep(1.,.0,r)*-k.a:smoothstep(1.,.2,r)*k.a;o=k.a<0.?vec4(k.rgb*f,f):vec4(k.rgb*f,0.);}`;

function mesh(){const s=.034,o=[-1.12,-.96,-1.1],n=[67,84,65],[nx,ny,nz]=n,g=new Float32Array(nx*ny*nz),id=new Int32Array(nx*ny*nz).fill(-1),P=[],I=[],at=(x,y,z)=>x+nx*(y+ny*z);
 /* blocks nowhere near the surface are filled in without measuring every point */
 for(let Z=0;Z<nz;Z+=6)for(let Y=0;Y<ny;Y+=6)for(let X=0;X<nx;X+=6){const m=sd(o[0]+(X+2.5)*s,o[1]+(Y+2.5)*s,o[2]+(Z+2.5)*s),far=Math.abs(m)>.24;
  for(let z=Z;z<Math.min(nz,Z+6);z++)for(let y=Y;y<Math.min(ny,Y+6);y++)for(let x=X;x<Math.min(nx,X+6);x++)g[at(x,y,z)]=far?m:sd(o[0]+x*s,o[1]+y*s,o[2]+z*s)}
 const C=[[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]],E=[[0,1],[0,2],[0,4],[1,3],[1,5],[2,3],[2,6],[3,7],[4,5],[4,6],[5,7],[6,7]];
 for(let z=0;z<nz-1;z++)for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){const q=at(x,y,z),w=g[q]<0,k=nx*ny;if(g[q+1]<0===w&&g[q+nx]<0===w&&g[q+nx+1]<0===w&&g[q+k]<0===w&&g[q+k+1]<0===w&&g[q+k+nx]<0===w&&g[q+k+nx+1]<0===w)continue;const v=C.map(c=>g[at(x+c[0],y+c[1],z+c[2])]);let m=0,a=0,b=0,c=0;for(const[i,j]of E)if(v[i]<0!==v[j]<0){const t=v[i]/(v[i]-v[j]);a+=C[i][0]+(C[j][0]-C[i][0])*t;b+=C[i][1]+(C[j][1]-C[i][1])*t;c+=C[i][2]+(C[j][2]-C[i][2])*t;m++}
  if(m){let X=o[0]+(x+a/m)*s,Y=o[1]+(y+b/m)*s,Z=o[2]+(z+c/m)*s;for(let k=0;k<2;k++){const e=.003,d=sd(X,Y,Z);let q=sd(X+e,Y,Z)-d,r=sd(X,Y+e,Z)-d,w=sd(X,Y,Z+e)-d,l=(q*q+r*r+w*w)/e||1;X-=d*q/l;Y-=d*r/l;Z-=d*w/l}id[at(x,y,z)]=P.length/3;P.push(X,Y,Z)}}
 const quad=(a,b,c,d,f)=>f?I.push(a,b,c,a,c,d):I.push(a,c,b,a,d,c);
 for(let z=1;z<nz-1;z++)for(let y=1;y<ny-1;y++)for(let x=1;x<nx-1;x++){const a=g[at(x,y,z)]<0;if(a!==g[at(x+1,y,z)]<0)quad(id[at(x,y-1,z-1)],id[at(x,y,z-1)],id[at(x,y,z)],id[at(x,y-1,z)],a);if(a!==g[at(x,y+1,z)]<0)quad(id[at(x-1,y,z-1)],id[at(x-1,y,z)],id[at(x,y,z)],id[at(x,y,z-1)],a);if(a!==g[at(x,y,z+1)]<0)quad(id[at(x-1,y-1,z)],id[at(x,y-1,z)],id[at(x,y,z)],id[at(x-1,y,z)],a)}
 return{P:new Float32Array(P),I:new Uint32Array(I)}}
function noise(){const n=64,c=8,q=n/c,G=[];let r=7;const rnd=()=>(r=(r*16807)%2147483647)/2147483647;for(let i=0;i<q*q*q;i++){let x,y,z,l;do{x=rnd()*2-1;y=rnd()*2-1;z=rnd()*2-1;l=Math.hypot(x,y,z)}while(l>1||l<.1);G.push([x/l,y/l,z/l])}
 const V=new Float32Array(n*n*n),f=[],k=[],h=[];for(let i=0;i<n;i++){const t=(i%c+.5)/c;h[i]=t;f[i]=t*t*t*(t*(t*6-15)+10);k[i]=(i/c)|0}
 const m=(p,s,t)=>p+(s-p)*t,l=(a,b,d,x,y,z)=>{const g=G[(a%q)+q*((b%q)+q*(d%q))];return g[0]*x+g[1]*y+g[2]*z};
 for(let z=0,i=0;z<n;z++)for(let y=0;y<n;y++)for(let x=0;x<n;x++,i++){const a=k[x],b=k[y],d=k[z],u=f[x],v=f[y],w=f[z],X=h[x],Y=h[y],Z=h[z];
  V[i]=.5+.85*m(m(m(l(a,b,d,X,Y,Z),l(a+1,b,d,X-1,Y,Z),u),m(l(a,b+1,d,X,Y-1,Z),l(a+1,b+1,d,X-1,Y-1,Z),u),v),m(m(l(a,b,d+1,X,Y,Z-1),l(a+1,b,d+1,X-1,Y,Z-1),u),m(l(a,b+1,d+1,X,Y-1,Z-1),l(a+1,b+1,d+1,X-1,Y-1,Z-1),u),v),w)}
 const D=new Uint8Array(n*n*n*4),w=(x,y,z)=>V[(x&63)+64*((y&63)+64*(z&63))],b=x=>Math.max(0,Math.min(255,127.5+x*480));
 for(let z=0,i=0;z<n;z++)for(let y=0;y<n;y++)for(let x=0;x<n;x++,i+=4){D[i]=b(w(x+1,y,z)-w(x-1,y,z));D[i+1]=b(w(x,y+1,z)-w(x,y-1,z));D[i+2]=b(w(x,y,z+1)-w(x,y,z-1));D[i+3]=Math.max(0,Math.min(255,V[i/4]*255))}return D}
let shape = null, grain = null;      // worked out once, kept for a second bell or a lost context

/* ================= the bell ================= */
const DAYS = 6, WEEKS = 4, NAME = DAYS * WEEKS, FULL = [768, 256], HALF = [384, 128], TURN = Math.PI / 3;
const YAW = [.0, .42, -.5];
const surface = (week, day, fu = .5, fv = .5) => { const la = L0 + (week + fv) * LR, lo = (day + fu - .5) * TURN; return [Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)]; };
const slotOf = m => m.week * DAYS + m.day;

/** Never throws. opts: reduced (less movement), titles (the three names cast into the bells), plain (force the flat drawing, for tests),
    maxPixels, onWake (called when the bell has something new to draw, if your loop stops while frame() says false),
    onCanvas (called with a new canvas, already in the page, when the phone took the old one's graphics away for good: put your listeners on it). */
export function createBell(canvas, { reduced = false, titles = [], plain = false, maxPixels = 1.4e6, onWake = null, onCanvas = null } = {}) {
  const st = { yaw: 0, elev: .13, cx: 0, cy: 0, k: 100, ty: .46, room: 0, front: 0, hot: 0, lamp: 0, cool: 0 }, tg = { ...st };
  const flash = { v: 0, at: [0, 0, 1] };
  let ord = null, why = null, gl = null, flatTo = null, flatCanvas = null, prog = {}, W = 1, H = 1, dpr = 1, scale = 1, dirty = true, asleep = false, dead = false, lost = false, lostAt = 0, tries = 0, idle = true, last = null, shake = 0, clock = 0;
  let parts = [], jobs = [], act = null, slow = 0, realLast = 0, rect = null, close = null, placed = false, drawn = false, far = 0;
  const fill = { r: 0, rgb: [0, 0, 0], at: [0, 0], flat: 0 }, ember = { v: 0 };
  const bells = [0, 1, 2].map(i => ({ i, size: i ? HALF : FULL, tex: null, slots: Array(NAME).fill(null), pan: new Float32Array(96), aim: new Float32Array(96), rings: 0, ringsAim: 0, wear: 0, name: null, on: i === 0 }));
  const now = bells[0], count = { layers: 0, bytes: 0, jobMs: 0, jobWorst: 0, draws: 0, drawMs: 0, start: 0 };
  let t0 = 0;
  const T = () => globalThis.performance?.now?.() ?? Date.now();
  const wakeUp = () => { dirty = true; try { onWake?.(); } catch { /* the page's own business */ } };

  /* ---------- graphics ---------- */
  /* The programs are handed over all at once and looked at later, so opening the app does not wait for them. */
  function hand(v, f) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const h = gl.createShader(t); gl.shaderSource(h, s.replaceAll('smoothstep(', 'sst(').replace(/(precision mediump float;|precision highp float;)/, '$1float sst(float a,float b,float x){x=clamp((x-a)/(b-a),0.,1.);return x*x*(3.-2.*x);}float sq(float x){return x*x;}'));
      gl.compileShader(h); gl.attachShader(p, h);
    }
    gl.linkProgram(p); return p;
  }
  function take(p) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('The drawing program would not build. ' + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s) || '').join(' ') + gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[a] = gl.getUniformLocation(p, a); }
    return { p, u };
  }
  const pd = new Float32Array(420 * 6 * 8);
  function initGL() {
    const wait = [hand(VS, FS), hand(BV, BF), hand(PV, PF)], ext = gl.getExtension('KHR_parallel_shader_compile'); blank(); gl.flush(); const t1 = T(); shape ??= mesh(); const t2 = T(); grain ??= noise(); count.parts = [t1 - t0, t2 - t1, T() - t2].map(Math.round);
    prog = { wait, ext, since: t1 };
  }
  const blank = () => { gl.clearColor(...(st.room > .5 ? NIGHT : DAY).map(v => v / 255), 1); gl.clear(gl.COLOR_BUFFER_BIT); };
  /* true once everything is ready to draw with */
  function ready() {
    if (!prog.wait) return true; count.asked = (count.asked || 0) + 1;       // after a second it stops asking politely and waits
    if (prog.ext && T() - prog.since < 1000 && !prog.wait.every(p => gl.getProgramParameter(p, prog.ext.COMPLETION_STATUS_KHR))) return false;
    const [A, B, C] = prog.wait.map(take);
    const buffer = (target, data, use) => { gl.bindBuffer(target, gl.createBuffer()); gl.bufferData(target, data, use); };
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); buffer(gl.ARRAY_BUFFER, shape.P, gl.STATIC_DRAW); let l = gl.getAttribLocation(A.p, 'a'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 0, 0); buffer(gl.ELEMENT_ARRAY_BUFFER, shape.I, gl.STATIC_DRAW);
    const bvo = gl.createVertexArray(); gl.bindVertexArray(bvo); buffer(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); l = gl.getAttribLocation(B.p, 'a'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    const pvo = gl.createVertexArray(), pb = gl.createBuffer(); gl.bindVertexArray(pvo); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, pd.byteLength, gl.DYNAMIC_DRAW);
    for (const [n, s, o] of [['a', 2, 0], ['b', 4, 8], ['c', 2, 24]]) { const q = gl.getAttribLocation(C.p, n); gl.enableVertexAttribArray(q); gl.vertexAttribPointer(q, s, gl.FLOAT, false, 32, o); }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, gl.createTexture()); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 64, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, grain); gl.generateMipmap(gl.TEXTURE_3D); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    ord = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, ord); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, ...FULL); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    for (const b of bells) b.tex = null;
    gl.activeTexture(gl.TEXTURE0); gl.enable(gl.CULL_FACE); gl.frontFace(gl.CCW);
    prog = { A, B, C, vao, bvo, pvo, pb, n: shape.I.length }; count.ready = T() - t0; return true;
  }
  function layers(b) {
    if (b.tex) return; b.tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, b.tex); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, LEVELS, gl.RG8, ...b.size, NAME + 1);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /* ---------- one layer at a time ---------- */
  const heights = [], order = new Uint8Array(FULL[0] * FULL[1] * 2);
  for (let l = 0, w = FULL[0], h = FULL[1]; l < LEVELS; l++, w >>= 1, h >>= 1) heights.push(new Uint8Array(w * h * 2));
  function sendLayer(b, layer, paths, withOrder) {
    if (gl && prog.wait) { prog.ext = null; try { ready(); } catch (e) { goFlat(e); } }
    if (!gl || lost || flatTo) return;
    const t = T(); let [w, h] = b.size; layers(b); raster(paths, w, h, heights[0], withOrder ? order : null); 
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, b.tex); let from = heights[0];
    for (let l = 0; l < LEVELS; l++) { gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, layer, w, h, 1, gl.RG, gl.UNSIGNED_BYTE, from, 0); count.bytes += w * h * 2; if (l < LEVELS - 1) { from = halve(from, w, h, heights[l + 1]); w >>= 1; h >>= 1; } }
    if (withOrder) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, ord); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ...FULL, gl.RG, gl.UNSIGNED_BYTE, order); count.bytes += order.length; gl.activeTexture(gl.TEXTURE0); }
    const ms = T() - t; count.layers++; count.jobMs += ms; count.jobWorst = Math.max(count.jobWorst, ms);
  }
  const look = m => JSON.stringify([m.kind, m.strokes, m.number, m.clock, m.tests, m.also, m.nth, m.circuit]);
  function job(b, slot) { if (!jobs.some(j => j.b === b && j.slot === slot)) jobs.push({ b, slot }); }
  function doJob({ b, slot }) {
    if (slot === NAME) { sendLayer(b, NAME, b.name ? lettering(b.name, 300, 34, 142, 15, 580, { flat: 1 }, .5) : []); return; }
    const s = b.slots[slot]; if (!s) return;
    sendLayer(b, slot, s.drawing.paths); s.ready = true; b.pan[slot * 4 + 3] = 1;
  }
  /* What needs doing, the side he can see first. Stops when the time is used up, unless this is the very first picture. */
  function work(budget) {
    if (!jobs.length || !gl || lost) { jobs = gl ? jobs : []; return; }
    const face = Math.round(-st.yaw / TURN), turn = j => j.b.i * 9 + (j.slot === NAME ? 0 : Math.min((((j.slot % DAYS) - face) % 6 + 6) % 6, ((face - (j.slot % DAYS)) % 6 + 6) % 6));
    jobs.sort((a, b) => turn(a) - turn(b)); const t = T();
    do doJob(jobs.shift()); while (jobs.length && T() - t < budget);
    dirty = true;
  }

  /* ---------- what is on each bell ---------- */
  function put(b, m, instant = true) {
    const i = slotOf(m), was = b.slots[i], sig = look(m), same = was && was.sig === sig, drawing = same ? was.drawing : drawingOf(m);
    b.slots[i] = { m, sig, drawing, ready: !!same && was.ready };
    if (!same) { b.pan[i * 4 + 3] = 0; job(b, i); }
    b.aim[i * 4] = Math.max(.34, m.share); b.aim[i * 4 + 1] = temperOf(m.effort); if (instant) { b.pan[i * 4] = b.aim[i * 4]; b.pan[i * 4 + 1] = b.aim[i * 4 + 1]; b.pan[i * 4 + 2] = 0; }
  }
  function dress(b, list, name) {
    const marks = (list || []).filter(Boolean), keep = new Set(marks.map(slotOf));
    for (let i = 0; i < NAME; i++) if (b.slots[i] && !keep.has(i)) { b.slots[i] = null; b.pan.fill(0, i * 4, i * 4 + 4); b.aim.fill(0, i * 4, i * 4 + 4); }
    for (const m of marks) put(b, m);
    if (b.name !== name) { b.name = name; job(b, NAME); }
    count_up(b);
  }
  const pullsOf = m => Math.max(m.pulls || 0, ...(m.tests || []).filter(t => t.name === 'pullups').map(t => t.value));
  function count_up(b) { const on = b.slots.filter(Boolean); b.wear = clamp(0, 1, on.length / 18); b.ringsAim = clamp(0, 12, Math.max(0, ...on.map(s => pullsOf(s.m)))); b.rings = b.ringsAim; }
  const find = id => id == null ? null : now.slots.find(s => s && s.m.id === id) || null;

  /* ---------- the camera ---------- */
  const cam = () => { const e = st.elev, s = Math.sin(e), c = Math.cos(e), jx = shake * Math.sin(clock * 90) * 3, jy = shake * Math.cos(clock * 110) * 5; return { eye: [0, st.ty + DIST * s, DIST * c], c, s, S: [st.k * DIST * 2 / W, st.k * DIST * 2 / H], O: [(st.cx + jx) / W * 2 - 1, 1 - (st.cy + jy) / H * 2] }; };
  const proj = (c, x, y, z) => { const dy = y - c.eye[1], dz = z - c.eye[2], a = c.c * dy - c.s * dz, b = c.s * dy + c.c * dz; return [x * c.S[0] / -b + c.O[0], a * c.S[1] / -b + c.O[1], 1 / -b]; };
  const spun = p => { const s = Math.sin(st.yaw), c = Math.cos(st.yaw); return [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]]; };
  const nearest = a => a + Math.round((tg.yaw - a) / (Math.PI * 2)) * Math.PI * 2;
  function aim() {
    const r = rect || { left: 0, top: 0, width: W, height: H }, s = find(close);
    tg.cx = r.left + r.width / 2; tg.cy = r.top + r.height * .505;
    if (s) { const la = L0 + (s.m.week + .5) * LR, e = .02 + s.m.week * .1; tg.k = Math.min(r.width / (1.09 * Math.cos(la) * 1.12), r.height / .42); tg.elev = e; tg.ty = Math.sin(la) - Math.cos(la) * Math.tan(e) + .005; tg.yaw = nearest(-s.m.day * TURN); tg.lamp = 1; tg.cool = s.m.effort ? 1 : 0; }
    else { tg.k = Math.min(r.height / 3.02, r.width / 2.3); tg.ty = .46; tg.elev = .13; tg.lamp = 0; tg.cool = 0; }
  }
  function resize() {
    W = Math.max(1, canvas.clientWidth || canvas.width || 1); H = Math.max(1, canvas.clientHeight || canvas.height || 1);
    dpr = Math.min(globalThis.devicePixelRatio || 1, 2, Math.sqrt(maxPixels / (W * H))) * scale;
    const w = Math.max(1, Math.round(W * dpr)), h = Math.max(1, Math.round(H * dpr)); if (canvas.width !== w) canvas.width = w; if (canvas.height !== h) canvas.height = h; if (gl && prog.wait) blank();
    if (flatCanvas) { flatCanvas.width = w; flatCanvas.height = h; }
    if (placed) { aim(); settleCamera(); } wakeUp();
  }
  const settleCamera = () => { for (const k of ['yaw', 'elev', 'cx', 'cy', 'k', 'ty', 'lamp']) st[k] = tg[k]; };

  /* ---------- drawing ---------- */
  function draw() {
    const t = T(); dirty = false; drawn = true; count.draws++;
    if (!gl) { flat(flatTo); count.drawMs += T() - t; return; }
    if (lost) return;
    if (flatTo) { flat(flatTo); show(); return; }
    const c = cam(), mv = [1, 0, 0, 0, c.c, c.s, 0, -c.s, c.c], older = bells.slice(1).filter(b => b.on), { A, B, C } = prog;
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.DEPTH_BUFFER_BIT);
    const common = P => { gl.useProgram(P.p); const u = P.u; gl.uniformMatrix3fv(u.uV, false, mv); gl.uniform3fv(u.uEye, c.eye); gl.uniform2fv(u.uS, c.S); gl.uniform2fv(u.uO, c.O); gl.uniform1f(u.uRoom, st.room); gl.uniform1f(u.uFlash, flash.v); return u; };
    gl.disable(gl.DEPTH_TEST); let u = common(B); gl.uniform1f(u.uFront, st.front); gl.uniform1f(u.uHot, st.hot); gl.uniform3fv(u.uOff2, BEHIND.flat()); gl.uniform1f(u.uTwo, older.length); gl.uniform4f(u.uFill, ...fill.rgb, fill.r > 0 ? fill.r * dpr : -9); gl.uniform2f(u.uAt, fill.at[0] * dpr, canvas.height - fill.at[1] * dpr);
    gl.bindVertexArray(prog.bvo); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST); u = common(A); gl.uniform1i(u.uEng, 0); gl.uniform1i(u.uNoi, 1); gl.uniform1i(u.uOrd, 2); gl.uniform4f(u.uFlat, ...fill.rgb, fill.flat); gl.bindVertexArray(prog.vao); gl.activeTexture(gl.TEXTURE0);
    for (const b of [...older, now]) {
      layers(b); const hot = b === now; gl.bindTexture(gl.TEXTURE_2D_ARRAY, b.tex);
      gl.uniform4fv(u.uPan, b.pan); gl.uniform2f(u.uTex, ...b.size); gl.uniform3fv(u.uOff, hot ? [0, 0, 0] : BEHIND[b.i - 1]); const yaw = hot ? st.yaw : YAW[b.i]; gl.uniform2f(u.uYaw, Math.cos(yaw), Math.sin(yaw));
      gl.uniform1f(u.uFront, hot ? st.front : 0); gl.uniform1f(u.uHot, hot ? st.hot : 0); { const s = hot && find(close); gl.uniform2f(u.uCool, s ? slotOf(s.m) : -1, s ? st.cool : 0); } gl.uniform1f(u.uBurn, b.wear); gl.uniform1f(u.uLamp, st.lamp); gl.uniform1f(u.uPull, b.rings); gl.uniform3fv(u.uHit, hot ? flash.at : [9, 9, 9]); gl.uniform1f(u.uFar, hot ? 0 : .16 + .12 * b.i);
      const cut = hot && act?.type === 'cut' ? act : null; gl.uniform3f(u.uCut, cut ? cut.slot : -1, cut ? cut.at : 0, cut ? cut.glow : 0);
      gl.drawElements(gl.TRIANGLES, prog.n, gl.UNSIGNED_INT, 0);
    }
    let n = 0;
    for (const q of parts) {
      const a = proj(c, q.x, q.y, q.z); let hx, hy, wx, wy;
      if (q.s) { const r = q.r * st.k * DIST * a[2]; hx = r / W * 2; hy = 0; wx = 0; wy = r / H * 2; }
      else { const b = proj(c, q.x - q.vx * .03, q.y - q.vy * .03, q.z - q.vz * .03); let dx = (a[0] - b[0]) * W / 4, dy = (a[1] - b[1]) * H / 4; const l = Math.hypot(dx, dy) || 1, r = q.r * Math.min(st.k, 190) * .012 + .5, m = (l + r) / l; hx = dx * m / W * 2; hy = dy * m / H * 2; wx = -dy / l * r / W * 2; wy = dx / l * r / H * 2; a[0] -= dx / W; a[1] -= dy / H; }
      const f = Math.min(1, q.l / q.m), k = q.s ? [q.g, q.g, q.g * 1.01, -.34 * Math.sin(Math.PI * f) * q.a] : [1, .35 + .6 * f, .08 + .5 * f * f, Math.min(1, f * 2)];
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pd.set([a[0] + hx * s + wx * t, a[1] + hy * s + wy * t, ...k, s, t], n); n += 8; }
    }
    if (n) { gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(C.p); gl.bindVertexArray(prog.pvo); gl.bindBuffer(gl.ARRAY_BUFFER, prog.pb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pd.subarray(0, n)); gl.drawArrays(gl.TRIANGLES, 0, n / 8); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); }
    count.drawMs += T() - t;
  }
  /* The flat bell, for a phone without WebGL2: the same outline, the same marks in the same places, the same heat. */
  function flat(x) {
    if (!x) return; const c = cam(), day = 1 - st.room, px = p => { const q = proj(c, ...p); return [(q[0] + 1) * W / 2, (1 - q[1]) * H / 2]; }, col = (a, b) => `rgb(${a.map((v, i) => Math.round(mix(b[i], v, day))).join(',')})`;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.fillStyle = col(DAY, NIGHT); x.fillRect(0, 0, W, H);
    if (fill.r > 0) { x.fillStyle = `rgb(${fill.rgb.map(v => v * 255 | 0)})`; x.beginPath(); x.arc(...fill.at, fill.r, 0, 7); x.fill(); }
    const body = (at, k, colour) => { const [cx, cy] = at; x.fillStyle = x.strokeStyle = colour; x.beginPath(); x.arc(cx, cy, k, 0, 7); x.fill(); x.lineWidth = k * .31; x.lineJoin = 'round'; x.beginPath(); x.moveTo(cx - k * .66, cy - k * .7); x.lineTo(cx - k * .6, cy - k * 1.45); x.quadraticCurveTo(cx - k * .55, cy - k * 1.63, cx - k * .3, cy - k * 1.63); x.lineTo(cx + k * .3, cy - k * 1.63); x.quadraticCurveTo(cx + k * .55, cy - k * 1.63, cx + k * .6, cy - k * 1.45); x.lineTo(cx + k * .66, cy - k * .7); x.stroke(); };
    const stand = (at, k, colour) => { x.save(); x.beginPath(); x.rect(0, 0, W, at[1] + k * .86); x.clip(); body(at, k, colour); x.restore(); };
    for (const b of bells.slice(1).filter(b => b.on)) { const o = BEHIND[b.i - 1]; stand(px(o), st.k * DIST * proj(c, ...o)[2], col([134, 136, 137], [40, 36, 34])); }
    const at = px([0, 0, 0]), k = st.k, base = at[1] + k * .86; stand(at, k, '#2c2c2f');
    if (st.front > 0) { x.save(); x.beginPath(); x.rect(0, base - 2.6 * k * Math.min(1.05, st.front), W, 2.6 * k * Math.min(1.05, st.front)); x.clip(); body(at, k, heatColour(st.hot * .85)); x.restore(); }
    for (let i = 0; i < NAME; i++) {
      const s = now.slots[i]; if (!s) continue; const { week, day: d } = s.m, mid = spun(surface(week, d)); if (mid[2] < .3) continue;
      const P = (u, v) => px(spun(surface(week, d, u, v))), share = now.pan[i * 4], edge = []; for (let j = 0; j <= 8; j++) edge.push(P(.03 + .94 * share * j / 8, .96)); for (let j = 8; j >= 0; j--) edge.push(P(.03 + .94 * share * j / 8, .04));
      x.fillStyle = effortColour(s.m.effort); x.beginPath(); edge.forEach((q, j) => j ? x.lineTo(...q) : x.moveTo(...q)); x.closePath(); x.fill();
      const cut = act?.type === 'cut' && act.slot === i ? act.at : 99, u = Math.hypot(P(.6, .5)[0] - P(.4, .5)[0], P(.6, .5)[1] - P(.4, .5)[1]) / 120; x.lineCap = x.lineJoin = 'round';
      for (const q of s.drawing.paths) { if (q.o >= cut) continue; const n = q.p.length / 2, to = Math.max(2, Math.ceil(n * clamp(0, 1, cut - q.o))); x.strokeStyle = q.gold ? '#f2b544' : q.p[0] / PW > share ? '#a9a59d' : s.m.effort > 6 ? '#f1ebe1' : '#141210'; x.lineWidth = Math.max(.6, q.w * 1.5 * u); x.beginPath(); for (let j = 0; j < to; j++) { const z = P(q.p[j * 2] / PW, 1 - q.p[j * 2 + 1] / PH); j ? x.lineTo(...z) : x.moveTo(...z); } x.stroke(); }
    }
    if (now.rings >= 1) { x.strokeStyle = ROOMS.day.field; x.lineWidth = k * .022; for (let i = 0; i < now.rings; i++) { const u = at[0] + (i - (now.rings - 1) / 2) * .088 * k; x.beginPath(); x.moveTo(u, at[1] - k * 1.76); x.lineTo(u, at[1] - k * 1.5); x.stroke(); } }
    for (const q of parts) if (!q.s) { const p = px([q.x, q.y, q.z]); x.fillStyle = '#ffb347'; x.fillRect(p[0], p[1], 2.5, 2.5); }
    if (fill.flat > 0) { x.globalAlpha = fill.flat; x.fillStyle = `rgb(${fill.rgb.map(v => v * 255 | 0)})`; x.fillRect(0, 0, W, H); x.globalAlpha = 1; }
  }
  /* If the 3D program will not build, the canvas can no longer be drawn on in 2D. The flat picture is then shown through it. */
  function show() {
    prog.quad ??= take(hand(`#version 300 es\nin vec2 a;out vec2 q;void main(){q=a*.5+.5;gl_Position=vec4(a,0.,1.);}`, `#version 300 es\nprecision mediump float;in vec2 q;out vec4 o;uniform sampler2D t;void main(){o=vec4(texture(t,q).rgb,1.);}`));
    if (!prog.qb) { prog.qb = gl.createBuffer(); prog.qt = gl.createTexture(); gl.bindBuffer(gl.ARRAY_BUFFER, prog.qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); }
    gl.viewport(0, 0, canvas.width, canvas.height); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.useProgram(prog.quad.p); gl.bindBuffer(gl.ARRAY_BUFFER, prog.qb); const l = gl.getAttribLocation(prog.quad.p, 'a'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, prog.qt); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, flatCanvas); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ---------- sparks and steam ---------- */
  function spark(n, p, power = 1) {
    if (reduced) return; const [X, y, Z] = spun(p), small = 100 / Math.max(100, st.k);       // close up, the same spark covers less iron
    for (let i = 0; i < n && parts.length < 380; i++) { const a = Math.random() * 6.28, e = Math.random(), v = (1.2 + Math.random() * 3.6) * power * mix(1, small, .55), m = (.3 + Math.random() * .6); parts.push({ x: X * 1.02, y, z: Z * 1.02, vx: Math.cos(a) * v * (.4 + e) + X * .8, vy: (Math.random() * 1.1 + .1) * v, vz: Math.abs(Math.sin(a)) * v * .5 + Z * .5, r: .6 + Math.random() * 1.3, l: m, m }); }
  }
  function steam(n, p) {
    if (reduced) return; const o = p ? spun(p) : null, z = p ? .32 : 1;
    for (let i = 0; i < n && parts.length < 380; i++) { const a = Math.random() * 6.28, r = .5 + Math.random() * .7, m = (p ? .5 : 1) + Math.random() * (p ? .9 : 2); parts.push({ s: 1, x: (o ? o[0] : 0) + Math.cos(a) * r * z * 1.3, y: (o ? o[1] - .1 : -.7) + Math.random() * 2 * z * .5, z: o ? o[2] + .1 : Math.sin(a) * r + .4, vx: Math.cos(a) * .35 * z, vy: (.5 + Math.random() * 1.1) * z * 1.4, vz: 0, r: (.22 + Math.random() * .35) * z, l: m, m, g: .92 + Math.random() * .08, a: .35 + Math.random() * .4 }); }
  }
  const strike = (p, v) => { flash.at = p; flash.v = Math.max(flash.v, v); };

  /* ---------- the moments ---------- */
  const call = (f, ...a) => { try { f?.(...a); } catch (e) { console.error(e); } };
  /* Ends whatever is under way, so a page waiting for it is never left waiting. */
  function finish() { const a = act; if (!a) return; act = null; if (a.type === 'cut') { now.pan[a.slot * 4] = now.aim[a.slot * 4]; now.pan[a.slot * 4 + 2] = 0; } else if (a.type === 'gather') { fill.r = fill.flat = 0; warm(ember.v); } dirty = true; if (!a.told) call(a.done); }
  const IN = .5, OUT = .55;
  function stepCut(a, dt) {
    a.t += dt; const i = a.slot * 4, n = a.hits.length, p = now.pan, len = a.beats[n];
    p[i] = now.aim[i] * smooth(0, IN * .9, a.t);                                      // the place is ground smooth first
    p[i + 2] = a.t < IN ? .23 * smooth(0, IN, a.t) : p[i + 2];
    const t = a.t - IN;
    while (a.n < n && t >= a.beats[a.n]) {
      const h = a.hits[a.n], q = surface(a.m.week, a.m.day, h.x / PW, 1 - h.y / PH); spark(h.big ? 30 : 12, q, h.big ? .8 : .5); strike(q, h.big ? .30 : .12);
      if (a.n === n - 1) { spark(110, q, 1.15); strike(q, .6); shake = reduced ? 0 : 1; }
      const k = a.n++; call(a.onHit, k, n, { big: h.big, last: k === n - 1 });
      if (act !== a) return;
    }
    let j = Math.max(0, a.n - 1); const slot = a.beats[j + 1] - a.beats[j]; a.at = a.n ? j + clamp(0, 1.02, (t - a.beats[j]) / (slot * .75)) : 0;
    if (a.n && a.at < j + 1 && !reduced) { const h = a.drawing.paths.find(q => q.o === j), m = h.p.length / 2, e = Math.min(m - 1, Math.floor((a.at - j) * m)); if (Math.random() < .6) spark(3, surface(a.m.week, a.m.day, h.p[e * 2] / PW, 1 - h.p[e * 2 + 1] / PH), .35); }
    a.glow = 1;
    if (t > len) {                                                                     // done: quenched, and the last heat leaves the cuts
      if (!a.quench) { a.quench = true; steam(34, surface(a.m.week, a.m.day)); }
      a.at = n + (t - len) * 9; a.glow = 1 - smooth(0, OUT, t - len); p[i + 2] = .23 * (1 - smooth(0, OUT * .8, t - len));
      if (t > len + OUT) { act = null; p[i + 2] = 0; a.told = true; call(a.done); }
    }
  }
  /* 0: no colour in the room. 1: the screen is one flat colour */
  function spill(v, rgb = fill.rgb, gathering = false) {
    const c = cam(), b = proj(c, 0, FL + .1, .55); fill.at = [(b[0] + 1) * W / 2, (1 - b[1]) * H / 2]; fill.rgb = rgb;
    const most = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(q => Math.hypot(q[0] - fill.at[0], q[1] - fill.at[1]))) + 4, s = clamp(0, 1, (v - .3) / .56);
    fill.r = most * s * s * (3 - 2 * s) * (s < 1 ? 1 : 1.01); fill.flat = smooth(.74, .98, v);
    if (gathering) { st.front = 1.12; st.hot = mix(.7, .76, v); return; }          // the bell keeps the heat it has taken in, then cools by itself
    st.front = tg.front = mix(ember.v ? tg.front : 0, 1.12, smooth(0, .62, v)); st.hot = tg.hot = v > 0 ? mix(.5, .76, smooth(0, .7, v)) : 0;
  }
  function pour(type, done, { heat = .62 } = {}) {
    finish(); const rgb = heatRGB(heat).map(v => v / 255);
    if (reduced) { if (type === 'pour') { spill(1, rgb); } else { spill(0); warm(ember.v); } wakeUp(); call(done); return; }
    act = { type, t: 0, D: type === 'pour' ? .82 : .86, done, rgb, k: tg.k }; if (type === 'gather') { aim(); settleCamera(); spill(1, rgb, true); } wakeUp();
  }
  function warm(h) { ember.v = clamp(0, 1, +h || 0); tg.front = ember.v ? .06 + ember.v * .80 : 0; tg.hot = ember.v ? .46 + ember.v * .30 : 0; }

  /* ---------- time ---------- */
  const lerp = (k, s, dt) => { const d = tg[k] - st[k]; if (!d) return false; if (Math.abs(d) < (k === 'k' || k === 'cx' || k === 'cy' ? .05 : 2e-4)) st[k] = tg[k]; else st[k] += d * (1 - Math.exp(-dt * s)); return true; };
  function step(dt) {
    let on = false; const q = reduced ? 1e4 : 1; clock += dt;
    for (const [k, s] of [['yaw', act?.drag ? 30 : 7], ['elev', 5], ['ty', 5.5], ['cx', 7], ['cy', 7], ['k', 5.5], ['room', 5], ['lamp', 4], ['cool', 6], ['front', 5], ['hot', 3.4]]) on = lerp(k, s * q, dt) || on;
    if (act) {
      on = true;
      if (act.type === 'cut') stepCut(act, dt);
      else { const a = act; a.t += dt; const v = clamp(0, 1, a.t / a.D); spill(a.type === 'pour' ? v : 1 - v, a.rgb, a.type === 'gather'); st.k = a.k * (1 + .22 * smooth(0, 1, a.type === 'pour' ? v : 1 - v)); if (v >= 1) { act = null; a.told = true; if (a.type === 'gather') { fill.r = fill.flat = 0; warm(ember.v); } call(a.done); } }
    }
    for (let i = 0; i < 96; i += 4) {
      const p = now.pan, a = now.aim, cutting = act?.type === 'cut' && act.slot === i / 4; if (!now.slots[i / 4] || cutting) continue;
      for (const [k, s] of [[0, 5], [1, 6]]) { const d = a[i + k] - p[i + k]; if (d) { p[i + k] = Math.abs(d) < .002 ? a[i + k] : p[i + k] + d * (1 - Math.exp(-dt * s * q)); on = true; } }
      if (p[i + 2] > 0) { p[i + 2] = Math.max(0, p[i + 2] - dt * (reduced ? 9 : .6)); on = true; }
    }
    if (flash.v > 0) { flash.v = Math.max(0, flash.v - dt * (1.2 + flash.v * 3)); if (flash.v < .01) flash.v = 0; on = true; }
    if (shake > 0) { shake = Math.max(0, shake - dt * 4); on = true; }
    if (parts.length) {
      on = true; const d = Math.min(dt, .05);
      for (const p of parts) { p.l -= dt; if (p.s) { p.r += d * .25; p.vx *= .985; p.vy *= .99; } else { p.vy -= 7.5 * d; if (p.y < FL + .02 && p.vy < 0) { p.vy *= -.35; p.vx *= .6; p.vz *= .6; } } p.x += p.vx * d; p.y += p.vy * d; p.z += p.vz * d; }
      parts = parts.filter(p => p.l > 0);
    }
    return on;
  }
  /* A phone that cannot keep up gets fewer pixels, never fewer frames. Only ever goes down, and never for a phone saving its battery at 30 a second. */
  function pace() { const t = T(), d = t - realLast; realLast = t; if (d < 5 || d > 250) return; slow = d > 42 ? slow + 1 : Math.max(0, slow - .5); if (slow > 14 && scale > .55) { slow = 0; scale *= .8; const k = [st.k, st.cx, st.cy]; resizeQuietly(); [st.k, st.cx, st.cy] = k; } }
  function resizeQuietly() { dpr = Math.min(globalThis.devicePixelRatio || 1, 2, Math.sqrt(maxPixels / (W * H))) * scale; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); if (flatCanvas) { flatCanvas.width = canvas.width; flatCanvas.height = canvas.height; } dirty = true; }

  /* ---------- starting up ---------- */
  function goFlat(e) { why = e.message; console.warn('The plain bell is used:', why); prog = {}; flatCanvas = canvas.ownerDocument.createElement('canvas'); flatCanvas.width = canvas.width; flatCanvas.height = canvas.height; flatTo = flatCanvas.getContext('2d'); }
  const again = () => { for (const b of bells) { job(b, NAME); b.slots.forEach((s, i) => { if (s) { s.ready = false; b.pan[i * 4 + 3] = 0; job(b, i); } }); } drawn = false; };
  const onLost = e => { e.preventDefault(); if (e.target !== canvas) return; lost = true; lostAt = T(); wakeUp(); }, onBack = e => { if (dead || e.target !== canvas) return; try { lost = false; prog = {}; initGL(); again(); } catch (e) { console.warn('The bell could not come back:', e.message); lost = true; } wakeUp(); };
  const listen = () => { canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onBack); }, deafen = () => { canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onBack); };
  /* A phone that took the graphics away while the app was in the background does not always hand them back. A canvas gets one context in its life, so
     the only cure is a new canvas. Three of those at most, and after that the plain bell, on a canvas of its own. */
  function renew() {
    const old = canvas; if (!old.parentNode) return; deafen(); canvas = old.cloneNode(false); old.replaceWith(canvas); listen(); lost = false; gl = null; prog = {}; flatTo = flatCanvas = null;
    if (++tries <= 3) try { gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' }); } catch { gl = null; }
    if (gl) try { initGL(); } catch (e) { goFlat(e); } else { why = 'the phone took its graphics away'; try { flatTo = canvas.getContext('2d'); } catch { flatTo = null; } }
    again(); if (!gl) jobs = []; onCanvas?.(canvas); resize();
  }
  listen();
  t0 = T();
  try { if (plain !== true) gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' }); } catch { gl = null; }
  if (gl) try { if (plain) throw Error('asked for'); initGL(); } catch (e) { goFlat(e); }
  else try { flatTo = canvas.getContext('2d'); } catch { flatTo = null; }
  resize(); for (const k in st) st[k] = tg[k]; count.start = T() - t0;

  const api = {
    /** block 0 to 2, marks for that bell, older: a list of marks for each finished bell, oldest first. */
    set({ block = 0, marks = [], older = [] } = {}) {
      if (dead) return; if (act?.type === 'cut' && !marks.some(m => m.id === act.m.id)) finish();
      const cutting = act?.type === 'cut' ? act.m.id : null, name = i => String(titles[i] ?? `Bell ${i + 1}`);
      dress(now, marks.map(m => m && m.id === cutting ? act.m : m), name(block));
      const back = older.slice(-2).reverse(), first = older.length - 1;       // the newest finished one stands nearer
      for (const i of [1, 2]) { const b = bells[i]; b.on = !!back[i - 1]; if (b.on) dress(b, back[i - 1], name(first - i + 1)); }
      if (placed && close) aim(); wakeUp();
    },
    room(which) { tg.room = which === 'forge' ? 1 : 0; wakeUp(); },
    place(r, { closeUp = null, instant = false } = {}) {
      const x = r.left ?? r.x ?? 0, y = r.top ?? r.y ?? 0; rect = { left: x, top: y, width: Math.max(1, r.width), height: Math.max(1, r.height) }; close = closeUp; aim();
      if (instant || !placed) { settleCamera(); if (instant) st.room = tg.room; } placed = true; wakeUp();
    },
    /** Turn to face a day of the week, 0 for Monday to 5 for Saturday. */
    face(day, { instant = false } = {}) { tg.yaw = nearest(-day * TURN); if (instant) st.yaw = tg.yaw; wakeUp(); },
    turn(dx) { if (!Number.isFinite(dx)) return; tg.yaw += dx / st.k; wakeUp(); },
    /** The mark under a point, or null. */
    at(x, y) {
      const p = api.placeAt(x, y); if (!p) return null; const s = now.slots[p.week * DAYS + p.day]; return s ? s.m.id : null;
    },
    /** The place under a point, marked or not: {week, day}, or null off the bell's side. */
    placeAt(x, y) {
      const c = cam(), a = (x / W * 2 - 1 - c.O[0]) / c.S[0], b = (1 - y / H * 2 - c.O[1]) / c.S[1], d = [a, c.c * b - c.s, -c.s * b - c.c], e = c.eye;
      const A = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, B = e[0] * d[0] + e[1] * d[1] + e[2] * d[2], q = B * B - A * (e[0] ** 2 + e[1] ** 2 + e[2] ** 2 - 1); if (q < 0) return null;
      const t = (-B - Math.sqrt(q)) / A, X = e[0] + d[0] * t, Y = e[1] + d[1] * t, Z = e[2] + d[2] * t, s = Math.sin(st.yaw), co = Math.cos(st.yaw), lon = Math.atan2(co * X - s * Z, s * X + co * Z), week = Math.floor((Math.asin(clamp(-1, 1, Y)) - L0) / LR);
      return week < 0 || week > 3 ? null : { week, day: ((Math.round(lon / TURN) % 6) + 6) % 6 };
    },
    heat(h) { warm(h); wakeUp(); },
    /** heat: which of the shared colours fills the screen, .62 if not said. Give both the same one the wall shows. */
    pourOut(done, options) { pour('pour', done, options); },
    gatherIn(done, options) { pour('gather', done, options); },
    /** Takes away whatever a pour left on the screen and ends anything half done, at once. The bell goes cold. */
    clear() { if (act?.type === 'pour') act.told = true; finish(); fill.r = fill.flat = 0; warm(0); st.front = st.hot = 0; dirty = true; wakeUp(); },
    /** Cuts a new mark. onHit(i, n, {big, last}) comes with every blow, the last one being the number. Goes close up by itself. */
    cut(mark, { onHit, onDone } = {}) {
      if (dead || !mark) { call(onDone); return; } finish(); const slot = slotOf(mark), old = now.slots[slot]; if (old) now.slots[slot] = null;
      put(now, mark); jobs = jobs.filter(j => !(j.b === now && j.slot === slot)); const s = now.slots[slot], i = slot * 4; sendLayer(now, slot, s.drawing.paths, true); s.ready = true; now.pan[i + 3] = 1; count_up(now); close = mark.id; if (placed) aim();
      if (reduced) { settleCamera(); wakeUp(); call(onDone); return; }
      const n = s.drawing.hits.length, pace = Math.min(.24, 1.45 / Math.max(1, n - 1)), beats = [0]; for (let k = 1; k <= n; k++) beats.push(beats[k - 1] + (k === n ? .3 : k === n - 1 ? Math.max(.16, pace) : pace));     // a breath before the number lands
      now.pan[i] = 0; now.pan[i + 1] = 0; act = { type: 'cut', m: mark, slot, drawing: s.drawing, hits: s.drawing.hits, beats, t: 0, n: 0, at: 0, glow: 0, onHit, done: onDone }; wakeUp();
    },
    /** Live, as he moves the slider. effort 1 to 10, or null for plain steel. */
    colour(id, effort) {
      const s = find(id); if (!s) return; const i = slotOf(s.m) * 4, e = effort ? clamp(1, 10, effort) : null; if (s.m.effort === e) return;
      s.m = { ...s.m, effort: e }; if (act?.type === 'cut' && act.slot === i / 4) act.m = s.m; else now.pan[i + 2] = reduced ? 0 : Math.max(now.pan[i + 2], .27); now.aim[i + 1] = temperOf(e); if (s.m.id === close) tg.cool = e ? 1 : 0; wakeUp();
    },
    /** Draws if there is anything to draw. true: call again next frame. false: nothing will change until you ask for something. */
    frame(t) {
      if (dead || asleep) return false; if (lost) { if (T() - lostAt < 900) return true; renew(); }      // it is given a moment to come back by itself
      if (gl && !flatTo && !lost && prog.wait) { try { if (!ready()) { last = t; return true; } } catch (e) { goFlat(e); } dirty = true; }
      let dt = last == null ? 0 : (t - last) / 1000; last = t; if (!(dt > 0)) dt = 0; dt = Math.min(dt, idle ? 1 / 60 : .25);
      const on = step(dt); if (on && !idle) pace(); else { slow = 0; realLast = T(); }
      if (jobs.length && !act) work(drawn ? (on ? 3 : 7) : Infinity);       // before the first picture, everything. After it, a little at a time
      if (on || dirty) draw();
      idle = !(on || dirty || (jobs.length > 0 && !lost)); return !idle;
    },
    sleep() { asleep = true; }, wake() { if (!asleep) return; asleep = false; idle = true; last = null; wakeUp(); }, resize,
    heatColour, effortColour,
    /** Numbers for a test page: layers sent, bytes, times, pixels, and why the flat bell is being used. */
    stats: () => ({ ...count, waiting: jobs.length, pixels: canvas.width * canvas.height, scale, mode: gl && !flatTo ? 'metal' : 'flat', lost, renewed: tries, why, act: act?.type ?? null }),
    destroy() { if (dead) return; dead = true; act = null; jobs = []; parts = []; deafen(); if (gl && !lost) { for (const b of bells) if (b.tex) gl.deleteTexture(b.tex); gl.getExtension('WEBGL_lose_context')?.loseContext(); } gl = null; flatTo = null; },
  };
  return api;
}
