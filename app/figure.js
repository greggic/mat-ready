/* figure.js: one big figure that shows how a move goes, standing straight on the screen's flat colour.

   const figure = await createFigure({ files: { strength, engineMoves }, reduced });   // the two move files, already read
   figure.mount(el); figure.show('goblet', { back: '#c8432a', effort: .5 }); figure.frame(nowMs); figure.hide(); figure.destroy();

   The canvas is see-through: only the man, his kit and his shadow are drawn, so what is behind is the screen itself and can never show
   an edge. `back` is the screen's colour, used to choose clothes, kit and shadow that stand out on it.
   It never throws for want of graphics: without WebGL2, or while the context is lost, the flat drawing from core/app-bare/draw.js stands in.
   Taken from craft/figure-mesh, which came out ahead of the other two (reasons in figure.demo.html). No libraries, no downloads.
   Units are the move files' own: y is up, the floor is 0, he faces +x and his right (near) side is +z. */
import { drawMove, frameTimes, VIEW } from '../core/app-bare/draw.js';
import { PEOPLE, partOf } from './people.js';

const FLOOR = 157, PI = Math.PI;
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, mix = (a, b, f) => a + (b - a) * f;
const sst = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v) };
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(a[0], a[1], a[2]);
const nrm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, f) => [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f)];
const perp = (v, axis, fb = [0, 0, 1]) => { let r = add(v, axis, -dot(v, axis)); if (len(r) < 1e-3) r = add(fb, axis, -dot(fb, axis)); return nrm(r) };
/* rotations are three columns: x, y, z */
const mv = (R, v) => [R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];
const fromTo = (A, B) => { const c = i => { const e = [A[0][i], A[1][i], A[2][i]]; return mv(B, e) }; return [c(0), c(1), c(2)] };
const m2q = R => { const [a, b, c] = R, t = a[0] + b[1] + c[2]; let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(b[2] - c[1]) / s, (c[0] - a[2]) / s, (a[1] - b[0]) / s, s / 4] }
  else if (a[0] > b[1] && a[0] > c[2]) { const s = Math.sqrt(1 + a[0] - b[1] - c[2]) * 2; q = [s / 4, (b[0] + a[1]) / s, (c[0] + a[2]) / s, (b[2] - c[1]) / s] }
  else if (b[1] > c[2]) { const s = Math.sqrt(1 + b[1] - a[0] - c[2]) * 2; q = [(b[0] + a[1]) / s, s / 4, (c[1] + b[2]) / s, (c[0] - a[2]) / s] }
  else { const s = Math.sqrt(1 + c[2] - a[0] - b[1]) * 2; q = [(c[0] + a[2]) / s, (c[1] + b[2]) / s, s / 4, (a[1] - b[0]) / s] } return q };
const q2m = ([x, y, z, w]) => [[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]];
const between = (A, B, f) => { const p = m2q(A), q = m2q(B), s = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3] < 0 ? -1 : 1, r = p.map((v, i) => v * (1 - f) + q[i] * s * f), l = Math.hypot(...r) || 1; return q2m(r.map(v => v / l)) };
const ID = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/* ---------- the sculpture: a distance field, turned into one seamless mesh in the browser ---------- */
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25 };
const ell = (x, y, z, cx, cy, cz, a, b, c) => { x -= cx; y -= cy; z -= cz; const k = Math.sqrt(x * x / (a * a) + y * y / (b * b) + z * z / (c * c)), g = Math.sqrt(x * x / (a * a * a * a) + y * y / (b * b * b * b) + z * z / (c * c * c * c)); return g < 1e-6 ? -Math.min(a, b, c) : k * (k - 1) / g };
const cone = (x, y, z, ax, ay, az, bx, by, bz, r, R) => { const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az, h = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)); return Math.hypot(px - dx * h, py - dy * h, pz - dz * h) - r - (R - r) * h };
const ARM = { o: [-.5, 109, 15], c: Math.SQRT1_2, s: Math.SQRT1_2 }, LA = 18 * PI / 180, LEG = { o: [0, 67, 8], c: Math.cos(LA), s: Math.sin(LA) };
const loc = (L, y, z) => { const dy = y - L.o[1], dz = z - L.o[2]; return [-dy * L.c + dz * L.s, dy * L.s + dz * L.c] };
const UA = 23.5, FA = 21.5;
/* plain gym clothes: a T-shirt that hangs a little loose, with a hem and short sleeves, shorts, and tights to the ankle */
const SLEEVE = 13, HEM = 76.5;
function torsoF(x, y, z) {
  let d = ell(x, y, z, 0, 69, 0, 8.4, 9.5, 12.2);
  d = smin(d, ell(x, y, z, .3, 82, 0, 7.4, 14, 10.2), 5); d = smin(d, ell(x, y, z, -.4, 97, 0, 8.9, 15, 12.6), 5);
  d = smin(d, cone(x, y, z, -1, 108.6, 0, -.6, 108.4, 11.5, 5, 4.8), 5);
  d = smin(d, cone(x, y, z, -1.6, 117.5, 1, -1.6, 110.5, 11, 3.6, 3), 5);
  d = smin(d, cone(x, y, z, -1, 110, 0, 1, 121, 0, 5.3, 4.7), 3.5);
  d = smin(d, ell(x, y, z, 5, 102.6, 6.6, 4, 5.7, 7.4), 2.9);
  d = smin(d, ell(x, y, z, -2.2, 97.5, 10.6, 5.6, 12, 4.6), 2.6);
  d = smin(d, ell(x, y, z, -5.8, 103, 6.2, 3.7, 8.5, 6), 2);
  d = smin(d, cone(x, y, z, -5.9, 74, 2.9, -6.2, 96, 3, 2.6, 2.5), 1.8);
  d = smin(d, ell(x, y, z, -4.4, 64.6, 6.4, 7.4, 7.6, 6.5), 1.7);
  for (let i = 0; i < 3; i++) d = smin(d, ell(x, y, z, 6.9 - (i === 2 ? .5 : 0), 91.5 - i * 6.2, 2.7, 1.7, 3.1, 2.7), .9);
  return smin(d, ell(x, y, z, 2, 78.5, 8.6, 5.2, 6.5, 3.1), 2);
}
function headF(x, y, z) {
  let d = ell(x, y, z, -.4, 130.6, 0, 8.5, 8.4, 6.9); d = smin(d, ell(x, y, z, 3.1, 124.6, 0, 5.3, 5.8, 4.9), 4);
  d = smin(d, cone(x, y, z, 8, 130, 0, 9.5, 126.4, 0, .7, 1.1), 1.4); d = smin(d, ell(x, y, z, 6.7, 131.2, 0, 1.7, 1, 4.6), 1.4);
  d = smin(d, ell(x, y, z, 7.3, 122.6, 0, 1.3, .9, 2.1), 1.2); d = smin(d, ell(x, y, z, 6.6, 119.8, 0, 1.8, 1.6, 2.3), 1.6);
  return smin(d, ell(x, y, z, -.6, 127.8, 6.9, 1.9, 2.8, .9), .6);
}
/* a finer face: smaller jaw and nose, higher cheeks, fuller lips */
function headFine(x, y, z) {
  let d = ell(x, y, z, -.7, 130.4, 0, 7.9, 8.1, 6.5); d = smin(d, ell(x, y, z, 2.7, 125, 0, 4.9, 5.7, 4.5), 4);
  d = smin(d, ell(x, y, z, 5.1, 125.3, 2.7, 1.9, 1.9, 1.7), 1.8); d = smin(d, cone(x, y, z, 7.1, 128.4, 0, 8.3, 125.5, 0, .4, .62), 1.2);
  d = smin(d, ell(x, y, z, 6.9, 122.7, 0, .95, .85, 1.5), .9); d = smin(d, ell(x, y, z, 5.6, 120.4, 0, 1.6, 1.4, 1.7), 1.6);
  return smin(d, ell(x, y, z, -.6, 127.6, 6.3, 1.6, 2.3, .8), .6);
}
function armF(x, a, n) {
  let d = cone(x, a, n, 0, 0, 0, 0, UA, 0, 5, 3.6); d = smin(d, cone(x, a, n, 0, 1, .8, 0, 10, 1.4, 6.3, 3.7), 1.5);
  d = smin(d, ell(x, a, n, 2, 13.8, -.2, 3.3, 7.4, 3.3), 1.1); d = smin(d, ell(x, a, n, -2, 12.5, .3, 3.3, 8.8, 3.7), 1.1);
  d = smin(d, cone(x, a, n, 0, UA, 0, 0, 34, 0, 3.7, 3.2), 2); d = smin(d, cone(x, a, n, 0, 34, 0, 0, 46.4, 0, 3.1, 2.25), 2);
  return smin(d, ell(x, a, n, .9, 29, .7, 3.4, 7.5, 3.8), 1.6);
}
function legF(x, a, n) {
  let d = cone(x, a, n, 0, 1, 0, 0, 30, 0, 8, 4.8); d = smin(d, ell(x, a, n, 2.8, 14, .9, 5.7, 14, 5.9), 1.8);
  d = smin(d, ell(x, a, n, 3.1, 24, -2.6, 3, 5, 2.8), 1.2); d = smin(d, ell(x, a, n, 2.2, 21, 3.4, 3.1, 8, 2.8), 1.2);
  d = smin(d, ell(x, a, n, -3.4, 14.5, -.3, 4.9, 13, 5), 1.7); d = smin(d, ell(x, a, n, 3.7, 30.4, 0, 2.3, 3.2, 2.8), 1.5);
  d = smin(d, cone(x, a, n, .2, 30, 0, .2, 45, 0, 4.4, 3.4), 2.5); d = smin(d, cone(x, a, n, .2, 45, 0, 0, 61, 0, 3.3, 2.7), 2.5);
  d = smin(d, ell(x, a, n, -2.4, 38.6, -1.1, 4, 8.4, 3.5), 1.3); return smin(d, ell(x, a, n, -2.2, 37.8, 1.6, 3.6, 7.4, 3), 1);
}
function shoeF(x, a, n) {
  let d = cone(x, a, n, -3, 63.3, 0, 2, 62.6, 0, 3.6, 3.7); d = smin(d, cone(x, a, n, 1, 62.6, 0, 9.5, 64.8, .3, 3.7, 3.4), 2);
  d = smin(d, cone(x, a, n, 9, 64.8, .3, 12.4, 65.3, -.2, 3.3, 2.5), 2); d = smin(d, cone(x, a, n, -.4, 57.6, 0, -.4, 61, 0, 3.5, 3.7), 1.5);
  return Math.max(d, a - 67);
}
const bodyFor = who => { const { fat: [fatT, fatA, fatL], loose, bare, shape, fine } = who, skull = fine ? headFine : headF; return function bodyF(x, y, z) {
  z = Math.abs(z); const [a, n] = loc(ARM, y, z), [b, m] = loc(LEG, y, z); let t = 1e3, d = 1e3;
  if (y > 50) { t = torsoF(x, y, z) - fatT;
    const shirt = !loose ? 0 : sst(HEM - .8, HEM + .4, y) * Math.max(sst(113.6, 112.4, y + Math.min(0, x) * .45), sst(6.9, 7.9, Math.hypot(x + .5, z)) * sst(119, 117.5, y)); if (shirt > 0) t = mix(t, smin(t - .75, ell(x, y, z, 0, 83, 0, 8.9, 17, 11.7), 3), shirt) }
  if (y > 112 && z < 14) t = smin(t, skull(x, y, z), 2);
  if (y < 86) { let l = legF(x, b, m) - fatL; t = smin(t, l, 2.6);
    /* shorts: a skin of cloth over the hips and the top of the thighs, with a hem */
    const cloth = !loose ? 0 : Math.min(sst(18.6, 16.8, b), sst(78, 76.6, y)); t -= cloth * (.75 + .35 * sst(6, 17, b)); if (b > 52) d = shoeF(x, b, m) }
  if (z > 8 && y > 66) t = smin(t, armF(x, a, n) - fatA * sst(47, 38, a) - (bare ? 0 : .9 * sst(SLEEVE + .5, SLEEVE - .5, a) * sst(2, 8, a)), 2.4);
  t = Math.min(t, d); return shape ? shape(x, y, z, t) : t;
} };
const HANDZ = [-3.2, -1.05, 1.05, 3.1];
function handF(x, y, z) {
  let d = ell(x, y, z, 0, 3.6, 0, 1.7, 4.4, 4.1); d = smin(d, cone(x, y, z, 0, -1.6, 0, 0, 1.5, 0, 2.2, 2.2), 2); d = smin(d, ell(x, y, z, .9, 2.6, -2.4, 1.6, 2.8, 1.8), 1.2);
  for (let i = 0; i < 4; i++) { const l = [12.4, 13.3, 12.9, 11.4][i], w = HANDZ[i]; d = smin(d, cone(x, y, z, 0, 6, w * .92, 0, l - .8, w, 1.12, .86), .55) }
  return smin(d, cone(x, y, z, .7, 2.2, -3.4, 1.5, 7.6, -6.1, 1.35, .95), .9);
}
const bellF = (x, y, z) => { let d = Math.hypot(x, y + 14.4, z) - 10; d = Math.max(d, -(y + 23.4)); d = Math.min(d, 99); const a = Math.abs(z);
  let h = cone(x, y, a, 0, -7, 6.4, 0, -1.9, 5.9, 1.8, 1.5); h = smin(h, cone(x, y, a, 0, -1.9, 5.9, 0, 0, 4, 1.5, 1.5), .5); h = smin(h, cone(x, y, a, 0, 0, 4, 0, 0, 0, 1.5, 1.55), .5); return smin(d, h, 1.6) };
const dbF = (x, y, z) => { const a = Math.abs(z), q = Math.max(Math.abs(y), Math.abs(x) * .866 + Math.abs(y) * .5) - 5.6; const h = Math.max(q, Math.abs(a - 9.2) - 3.1); return Math.min(Math.hypot(x, y) > 0 ? Math.max(Math.hypot(x, y) - 1.35, a - 8) : -1, h - .5) };

/* surface nets, then each point pulled on to the true surface so the shading stays smooth on a small mesh */
function* skinOf(F, lo, hi, h, mirror) {
  const N = lo.map((v, i) => Math.ceil((hi[i] - v) / h) + 1), [nx, ny, nz] = N, G = new Float32Array(nx * ny * nz), at = (i, j, k) => i + nx * (j + ny * k), V = [], I = [], NR = [], AO = [], id = new Int32Array(nx * ny * nz).fill(-1), e = .05, g = new Float32Array(8);
  const layer = k => { const z = lo[2] + k * h; if (mirror && k > (nz - 1) / 2) { G.copyWithin(at(0, 0, k), at(0, 0, nz - 1 - k), at(0, 0, nz - k)); return }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx;) { const d = F(lo[0] + i * h, lo[1] + j * h, z); G[at(i, j, k)] = d; let s = d > 4 * h ? Math.floor(d / h * .55) : 1; while (s-- > 1 && ++i < nx) G[at(i, j, k)] = d; i++ } };
  const cells = k => { for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { let m = 0, c = 0, X = 0, Y = 0, Z = 0;
    for (let q = 0; q < 8; q++) { const v = g[q] = G[at(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; if (v < 0) m |= 1 << q }
    if (!m || m === 255) continue;
    for (let q = 0; q < 8; q++) for (let b = 1; b < 8; b <<= 1) if (!(q & b) && (g[q] < 0) !== (g[q | b] < 0)) { const t = g[q] / (g[q] - g[q | b]); X += (q & 1) + (b === 1 ? t : 0); Y += (q >> 1 & 1) + (b === 2 ? t : 0); Z += (q >> 2) + (b === 4 ? t : 0); c++ }
    id[at(i, j, k)] = V.length; V.push([lo[0] + (i + X / c) * h, lo[1] + (j + Y / c) * h, lo[2] + (k + Z / c) * h]) } };
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; f ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c) };
  const faces = k => { for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const s = G[at(i, j, k)] < 0;
    if (s !== G[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], s);
    if (s !== G[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], s);
    if (s !== G[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], s) } };
  const settle = v => { let n; for (let r = 0; r < 2; r++) { const [x, y, z] = v, d = F(x, y, z); n = nrm([F(x + e, y, z) - F(x - e, y, z), F(x, y + e, z) - F(x, y - e, z), F(x, y, z + e) - F(x, y, z - e)]); const s = clamp(d, -h * .5, h * .5); v[0] -= n[0] * s; v[1] -= n[1] * s; v[2] -= n[2] * s } NR.push(n);
    let o = 0; for (const [s, w] of [[1.2, .5], [2.8, .3], [5.5, .16]]) { const p = add(v, n, s); o += Math.max(0, s - F(p[0], p[1], p[2])) / s * w } AO.push(clamp(1 - o * 1.25, .15, 1)) };
  /* the work is in plain functions with only the pauses out here, which a browser runs faster */
  for (let k = 0; k < nz; k++) { layer(k); yield } for (let k = 0; k < nz - 1; k++) { cells(k); yield } for (let k = 1; k < nz - 1; k++) { faces(k); yield } for (let i = 0; i < V.length; i++) { settle(V[i]); if (!(i & 63)) yield }
  return { V, N: NR, AO, I };
}

/* ---------- bones and weights ---------- */
const B = { pelvis: 0, belly: 1, chest: 2, neck: 3, head: 4, side: 5 }, PER = 10, NB = B.side + PER * 2; // per side: shoulder½ upper elbow½ fore | hip½ thigh knee½ shin | foot toe
const jointW = (s, w) => { const a = clamp(s / w, -1, 1), f = v => v * v * (3 - 2 * v); return a < 0 ? [f(-a), 1 - f(-a), 0] : [0, 1 - f(a), f(a)] };
function weigh([x, y, z], who) {
  if (who.rigid?.(x, y, Math.abs(z))) return [[B.head, 1], [0, 0], [0, 0], [0, 0]];
  const o = B.side + (z < 0 ? PER : 0), za = Math.abs(z), W = new Map(), put = (b, w) => { if (w > .002) W.set(b, (W.get(b) || 0) + w) };
  const [a, n] = loc(ARM, y, za), [b, m] = loc(LEG, y, za); let left = 1;
  const armIn = y > 64 && za > 9 ? (1 - sst(6.2, 11, Math.hypot(x, n))) * sst(-8, -3, a) : 0;
  if (armIn > 0 && (a > 12 || armIn > .01)) { const k = a > 13 ? 1 : armIn, S = jointW(a - 1, 8), E = jointW(a - UA, 5.5); left -= k; put(B.chest, k * S[0]);
    if (a < 12) { put(o, k * S[1]); put(o + 1, k * S[2]) } else { put(o + 1, k * E[0]); put(o + 2, k * E[1]); put(o + 3, k * E[2]) } }
  if (y < 80 && b > -11 && left > .002 && !(za > 26 && y > 58)) { const k = (b > 14 ? 1 : (1 - sst(10.5, 16, Math.hypot(x, m)))) * (b > 12 ? 1 : sst(0, 4.5, za)) * left, S = jointW(b - 1, 10), K = jointW(b - 30, 6.5); left -= k; put(B.pelvis, k * S[0]);
    if (b < 16) { put(o + 4, k * S[1]); put(o + 5, k * S[2]) } else if (b < 53) { put(o + 5, k * K[0]); put(o + 6, k * K[1]); put(o + 7, k * K[2]) }
    else { const f = sst(56.5, 60.5, b), t = sst(7, 10, x) * f; put(o + 7, k * (1 - f)); put(o + 8, k * (f - t)); put(o + 9, k * t) } }
  if (left > .002) { if (y > 112) { const f = jointW(y - 117.5, 5); put(B.chest, left * f[0]); put(B.neck, left * f[1]); put(B.head, left * f[2]) } else { const f = jointW(y - 86, 11); put(B.pelvis, left * f[0]); put(B.belly, left * f[1]); put(B.chest, left * f[2]) } }
  const L = [...W].sort((p, q) => q[1] - p[1]).slice(0, 4), s = L.reduce((p, q) => p + q[1], 0); while (L.length < 4) L.push([0, 0]); return L.map(([i, w]) => [i, w / s]);
}
const STRIDE = 28, STILL = [[0, 1], [0, 0], [0, 0], [0, 0]];
function pack(M, extra) { const n = M.V.length, buf = new ArrayBuffer(n * STRIDE), f = new Float32Array(buf), b = new Uint8Array(buf), s = new Int8Array(buf);
  M.V.forEach((v, i) => { const o = i * STRIDE, x = extra ? extra(v) : STILL; f.set(v, o / 4); for (let k = 0; k < 3; k++) s[o + 12 + k] = Math.round(M.N[i][k] * 127);
    let sum = 0; x.forEach(([j, w], k) => { b[o + 16 + k] = j; b[o + 20 + k] = Math.round(w * 255); sum += b[o + 20 + k] }); b[o + 20] += 255 - sum; b[o + 24] = (M.AO ? M.AO[i] : 1) * 255 });
  return { v: buf, i: n > 65535 ? new Uint32Array(M.I) : new Uint16Array(M.I), n: M.I.length } }
function boxMesh(w, h, d, r) { const H = [w / 2, h / 2, d / 2]; r = Math.min(r, ...H); const V = [], N = [], I = [], c = i => [-H[i], -H[i] + r * .35, -H[i] + r, H[i] - r, H[i] - r * .35, H[i]];
  for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) { const u = (ax + 1) % 3, v = (ax + 2) % 3, b = V.length; for (const p of c(u)) for (const q of c(v)) { const P = []; P[ax] = sg * H[ax]; P[u] = p; P[v] = q; const Q = P.map((t, i) => clamp(t, -H[i] + r, H[i] - r)), n = nrm(sub(P, Q)); V.push(add(Q, n, r)); N.push(n) }
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const a = b + i * 6 + j; sg > 0 ? I.push(a, a + 6, a + 7, a, a + 7, a + 1) : I.push(a, a + 7, a + 6, a, a + 1, a + 7) } } return { V, N, I } }
/* a lathe round z: list of [radius, z] */
function lathe(P, n = 28) { const V = [], N = [], I = [], m = P.length; for (let i = 0; i < m; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(m - 1, i + 1)], t = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; for (let j = 0; j <= n; j++) { const q = j / n * 2 * PI, c = Math.cos(q), s = Math.sin(q); V.push([P[i][0] * c, P[i][0] * s, P[i][1]]); N.push([(b[1] - a[1]) / t * c, (b[1] - a[1]) / t * s, -(b[0] - a[0]) / t]); if (i < m - 1 && j < n) { const o = i * (n + 1) + j; I.push(o, o + 1, o + n + 2, o, o + n + 2, o + n + 1) } } } return { V, N, I } }
const discProfile = (r, h, b) => [[0, -h], [r - b, -h], [r - b, -h], [r - b * .3, -h + b * .3], [r, -h + b], [r, -h + b], [r, h - b], [r, h - b], [r - b * .3, h - b * .3], [r - b, h], [r - b, h], [0, h]];
/* The sculpting takes about a quarter of a second on a Mac and several times that on a phone, so it is done once, in slices of a few
   thousandths of a second. A message channel starts each slice, because timers in a hidden page only run once a second. */
const BODIES = {}, MAKING = {}; let CACHE, SCULPT; const HANDW = ([x, y, z]) => { if (z < -3.6 - (y > 6 ? 1 : 0) && y > 2 && y < 9 && (z < -4.4 || y < 6) && (z < -4.6 || x > .9)) return [[3, 1], [0, 0], [0, 0], [0, 0]]; const a = sst(5.6, 7.6, y), b = sst(9, 10.6, y); return [[0, 1 - a], [1, a - b], [2, b], [0, 0]].sort((p, q) => q[1] - p[1]) };
async function carve(jobs) { const ch = new MessageChannel(), gap = () => new Promise(r => { ch.port1.onmessage = r; ch.port2.postMessage(0) }), out = {}; let work = 0, slices = 0;
  for (const [k, args, weights] of jobs) {
    const g = skinOf(...args); let r; do { const t0 = performance.now(); do r = g.next(); while (!r.done && performance.now() - t0 < 5); work += performance.now() - t0; slices++; await gap() } while (!r.done); const t1 = performance.now(); out[k] = pack(r.value, weights); out[k].V = r.value.V; work += performance.now() - t1; await gap() }
  ch.port1.close(); out.ms = work; out.slices = slices; return out }
/* Each person is carved the first time he or she is wanted, and kept */
const sculptBody = id => MAKING[id] ||= (async () => { const who = PEOPLE[id], x = who.box || {}, w = v => weigh(v, who), { body, ms, slices } = await carve([['body', [bodyFor(who), [x.back ?? -15, -2, -50.4], [x.front ?? 17.4, x.top ?? 142, 50.4], 1.2, true], w]]);
  body.count = body.V.length; delete body.V; body.ms = ms; body.slices = slices; return BODIES[id] = body })();
function sculpt(id) { return (SCULPT ||= (async () => { const out = await carve([['hand', [handF, [-3.4, -4.4, -8.4], [4.4, 15, 5.8], .55], HANDW], ['bell', [bellF, [-11.6, -26, -11.6], [11.6, 3, 11.6], .95]], ['db', [dbF, [-8, -7.6, -14], [8, 7.6, 14], .8]]]);
  out.ball = pack(lathe(Array.from({ length: 17 }, (_, i) => [Math.sin(i / 16 * PI), -Math.cos(i / 16 * PI)]))); return CACHE = out })()).then(() => sculptBody(id)) }

/** One person's finished body, for checks */
export const carved = id => sculpt(id).then(() => BODIES[id]);

/* ---------- moves ---------- */
/* how far each foot and hand sits from the middle, and which way the elbows and knees open */
const LAY = { 'overhead-press': { h: 21, e: .5 }, 'half-kneeling-press': { h: 21, e: .5 }, 'bottoms-up-hold': { h: 20, e: .4 }, goblet: { f: 12, k: .55, e: .15 }, 'bench-squat': { f: 11, k: .4, h: 7 }, squat: { f: 12, k: .5, h: 6 }, swing: { f: 13.5, k: .35, h: 2.7 }, 'kettlebell-deadlift': { f: 12.5, k: .4, h: 2.7 }, pull: { f: 5, h: 19, e: .75 }, 'band-pull-up': { f: 4, h: 19, e: .75 }, 'negative-pull-up': { f: 6, h: 19, e: .75 }, hang: { f: 5, h: 18, e: .6 }, 'hanging-knee-raise': { f: 5, h: 18, e: .6 }, press: { f: 6, h: 20, e: .62 }, 'incline-press-up': { f: 6, h: 19, e: .62 }, 'feet-up-press-up': { f: 6, h: 20, e: .62 }, burpee: { f: 9, h: 17, e: .4, k: .3 }, sprawl: { f: 9, h: 17, e: .4, k: .3 }, carry: { f: 5, h: 21, e: .1 }, 'farmers-carry': { f: 5, h: 21.5, e: .1 }, 'rack-carry': { f: 5, h: 15, e: .35 }, 'overhead-carry': { f: 5, h: 17, e: .3 }, tgu: { f: 13, fb: 12, h: 16, hb: 29, e: .2, k: .1 }, 'half-get-up': { f: 13, fb: 12, h: 16, hb: 29, e: .2, k: .1 }, row: { f: 7, h: 9, k: .12, e: .35 }, 'dead-bug': { f: 8, h: 14, k: 0 }, rowkb: { f: 8, h: 16, hb: 13, e: .12 }, 'bent-over-row': { f: 9, h: 18, e: .2 }, plank: { f: 6, h: 14, e: 0 }, 'heavy-hold': { f: 9, h: 21, e: .1 }, 'db-bench-press': { f: 14, h: 19, e: .7, k: .15 }, lunge: { f: 7 }, bag: { h: 8, f: 9, e: .5 }, bike: { f: 6, h: 14 }, sprint: { f: 6, h: 14 }, skip: { f: 5, h: 24, e: -.2 }, run: { f: 4, h: 16 }, climber: { f: 6, h: 17 }, 'ab-rollout': { h: 5, f: 6 }, oneleg: { f: 3 }, overband: { h: 34, e: .1 }, breathe: { f: 9, h: 8, e: 1.4 },
  'thigh-stretch': { f: 6, h: 10, hb: 19, e: .1 }, 'knee-hug': { f: 8, h: 7, e: .9 }, 'calf-stretch': { f: 7, h: 13, e: .2 }, 'chest-opener': { h: 2.6, e: .1 }, 'lat-stretch': { f: 9, h: 13, e: .2 }, 'round-reach': { h: 2.6, e: .8 }, 'triceps-stretch': { h: 5, hb: 15, e: .1 }, 'forearm-stretch': { h: 9, hb: 7, e: .3 } };
/* where the camera stands for each move: turn round from side on, and height, both in radians */
const VIEWS = { 'overhead-press': [1.02, .1], 'half-kneeling-press': [.98, .12], 'rack-carry': [.95, .1], 'overhead-carry': [.95, .1], 'bottoms-up-hold': [.3, .1], swing: [.36, .12], goblet: [.66, .13], 'db-rdl': [.62, .13], press: [.5, .2], 'feet-up-press-up': [.5, .2], pull: [.95, .08], 'band-pull-up': [.95, .08], 'negative-pull-up': [.8, .1], hang: [.95, .08], 'hanging-knee-raise': [.8, .08],
  row: [.42, .15], bike: [.5, .14], sprint: [.5, .14], bag: [.4, .1], skip: [.7, .12], twist: [.7, .26], lunge: [.38, .2], side: [.3, .3], 'side-plank': [.3, .2], roller: [.24, .14], overband: [.72, .12], breathe: [.4, .24], 'dead-bug': [.45, .24], 'hip-bridge': [.42, .18], 'single-leg-bridge': [.42, .18], roll: [.42, .18], hundred: [.42, .2], strap: [.45, .18], child: [.5, .24], swim: [.45, .24], swan: [.45, .2], 'farmers-carry': [.72, .12], tgu: [.45, .16], 'half-get-up': [.45, .2],
  'thigh-stretch': [-.3, .12], 'knee-hug': [.45, .22], 'calf-stretch': [-.42, .14], 'chest-opener': [-.75, .14], 'lat-stretch': [.42, .2], 'round-reach': [.6, .14], 'cross-body': [1.15, .1], 'triceps-stretch': [-.6, .14], 'forearm-stretch': [.75, .14], 'side-bend': [.12, .1], 'neck-stretch': [.12, .1] };
const viewOf = m => VIEWS[m.id] || [.55, .15];
/* Changes the flat pose needs before it stands up in the round. The move files are never touched. */
const flip = k => [240 - k[0], k[1] - 2, 188 - k[2], 240 - k[3], k[4], 240 - k[5], k[6], 240 - k[7], k[8], 240 - k[9], k[10]];
const FIX = {
  side: m => ({ ...m, face: 1, ea: -1, k: m.k.map(flip) }), // lying on his side, chest to us, so the leg that lifts is the top one
  roller: m => ({ ...m, toes: 1, k: m.k.map(k => [k[0], k[1], k[2], k[5], k[6], k[3], k[4], k[9], k[10], k[7], k[8]]) }), // he faces us, so his right is on our left
  'band-pull-up': m => ({ ...m, k: m.k.map(k => k.map((v, i) => i === 3 ? v + 23 : i === 5 ? v + 39 : i === 6 ? k[4] : v)) }), // the band hangs in front of him, with his feet in it
  breathe: m => ({ ...m, k: m.k.map((k, i) => k.map((v, j) => j === 7 ? 101 : j === 9 ? 101 : j === 8 || j === 10 ? (i ? 131 : 133.5) : v)) }), // hands resting on his ribs
  'bulgarian-split-squat': m => ({ ...m, loads: [{ hand: 'b', type: 'db', r: 6.2 }, { hand: 'a', type: 'db', r: 6.2 }] }),
};
const FIXED = new WeakMap(), solid = m => { if (!FIX[m.id]) return m; if (!FIXED.has(m)) FIXED.set(m, FIX[m.id](m)); return FIXED.get(m) };
/* how far his chest turns against his hips, in radians. Minus opens it towards us */
const turnOf = (id, k) => id === 'twist' ? (k[7] - k[9]) / 84 * .85 : id === 'lunge' ? -1.05 * sst(148, 74, k[8]) : id === 'bag' ? (k[7] - k[9]) / 44 * .4 : id === 'sprint' || id === 'run' || id === 'walkup' ? (k[7] - k[9]) / 60 * .12 : 0;
const turned = (R, a) => { if (!a) return R; const c = Math.cos(a), s = Math.sin(a), [x, y, z] = R; return [add(x.map(v => v * c), z, -s), y, add(z.map(v => v * c), x, s)] };
const flowSlope = (K, T, i, c) => { const n = K.length, p = (i + n - 1) % n, q = (i + 1) % n, a = (K[i][c] - K[p][c]) / T[p], b = (K[q][c] - K[i][c]) / T[i]; return a * b <= 0 ? 0 : 3 * (T[p] + T[i]) / ((2 * T[i] + T[p]) / a + (T[i] + 2 * T[p]) / b) };
function frameAt(m, time, effort) {
  const K = m.k, n = K.length, T = m.t || K.map(() => m.s / n); let u = ((time % m.s) + m.s) % m.s, i = 0; while (i < n - 1 && u >= T[i]) u -= T[i++]; const j = (i + 1) % n; let f = clamp(u / T[i]);
  /* lifts: drive hard, meet the hard part, then settle. Lowering: ease away and brake late */
  const sh = k => k[1] - 44 * Math.sin(k[2] * PI / 180), dh = (sh(K[i]) - sh(K[j])) + (m.loads ? K[i][8] - K[j][8] : 0) * .4;
  if (!m.lin && Math.abs(dh) > 5 && n < 7) { if (m.id === 'swing') f = dh > 0 ? f ** .82 : f ** 1.18; else if (dh > 0) { f = f ** mix(.92, .8, effort); f += Math.sin(2 * PI * f) * .035 * effort } else f = 1 - (1 - f) ** 1.12 }
  const h00 = (1 + 2 * f) * (1 - f) ** 2, h10 = f * (1 - f) ** 2, h01 = f * f * (3 - 2 * f), h11 = f * f * (f - 1);
  const P = K[i].map((v, c) => v === K[j][c] ? v : h00 * v + h10 * T[i] * flowSlope(K, T, i, c) + h01 * K[j][c] + h11 * T[i] * flowSlope(K, T, j, c));
  return { P, i, j, f, w: h01, lift: dh > 5 ? 1 : dh < -5 ? -1 : 0, u };
}
/* two bones from a towards t; pole is the way the joint points */
function ik(a, t, l1, l2, pole, least = 0) { const v = sub(t, a), d0 = len(v), d = clamp(d0, Math.max(least, Math.abs(l1 - l2) + 1), l1 + l2 - .12), x = nrm(v), k = (l1 * l1 - l2 * l2 + d * d) / 2 / d, h = Math.sqrt(Math.max(0, l1 * l1 - k * k)), p = perp(pole, x); return { j: add(add(a, x, k), p, h), e: add(a, x, d), p, n: cross(p, x) } }
function liftElbow(a, C, y) { const x = nrm(sub(C.e, a)), k = dot(sub(C.j, a), x), o = add(a, x, k), h = len(sub(C.j, o)), up = perp([0, 1, 0], x, C.p), side = cross(x, up), top = o[1] + up[1] * h; if (h < .1 || up[1] < .05) return;
  const q = clamp((y - o[1]) / (up[1] * h), -1, 1), s = Math.sqrt(1 - q * q) * (dot(sub(C.j, o), side) < 0 ? -1 : 1); C.j = add(add(o, up, q * h), side, s * h); C.p = nrm(sub(C.j, o)); C.n = cross(C.p, x) }
const limb = (dir, front) => { const f = perp(front, dir, [0, 1, 0]); return [f, dir, cross(f, dir)] };
/* both bones of a limb share one hinge line, so a deeply folded elbow or knee can't flip over */
const hinge = (dir, n) => { const f = nrm(cross(dir, n)); return [f, dir, cross(f, dir)] };
const REST = [1, -1].map(s => ({ sh: [ARM.o[0], ARM.o[1], s * ARM.o[2]], ad: [0, -ARM.c, s * ARM.s], hp: [LEG.o[0], LEG.o[1], s * LEG.o[2]], ld: [0, -LEG.c, s * LEG.s] }));

function solve(m, time, effort, life = 0) {
  const F = frameAt(m, time, effort), k = F.P.slice(), lay = LAY[m.id] || {}, X = m.id, loads = m.loads || [];
  const breathe = Math.sin(life * 1.7), strain = effort * effort * (F.lift > 0 ? 1 : .4) * (loads.length || m.pattern ? 1 : 0), jit = (a, b) => (Math.sin(life * a) + Math.sin(life * b)) * .09 * strain;
  k[1] += jit(47, 61); if (F.lift === 0 && !m.lin && m.t) k[1] -= Math.sin(F.u * 9) * Math.exp(-F.u * 5) * .5;
  const swing = X === 'swing'; let ta = k[2];
  const hip = [k[0], FLOOR - k[1], 0], pose = { bones: [], loads: [], props: [], blobs: [], F };
  const face = !!m.face, ang = d => { const r = d * PI / 180; return [Math.cos(r), Math.sin(r), 0] }, frame = d => { const up = ang(d), fr = face ? [0, 0, 1] : [up[1], -up[0], 0]; return [fr, up, cross(fr, up)] };
  let bend = ta > 60 && ta < 120 ? -2.5 : 0; if (/situp|rock|hundred|roll$|ballcurl/.test(X)) bend = 13; if (X === 'dead-bug') bend = 3; if (X === 'swan') bend = -12; if (X === 'row') bend = 4; if (X === 'round-reach') bend = 13; if (X === 'chest-opener') bend = -5; if (X === 'side-bend') bend = 8;
  const Rp = frame(ta + bend), Rc = turned(frame(ta - bend), turnOf(X, k)), mid = add(hip, Rp[1], 20), Rb = between(Rp, Rc, .5);
  const chestAt = r => add(mid, mv(Rc, sub(r, [0, 87, 0]))), set = (b, R, rest, p) => { pose.bones[b] = [R, rest, p] };
  set(B.pelvis, Rp, [0, 67, 0], hip); set(B.belly, Rb, [0, 87, 0], mid); set(B.chest, Rc, [0, 87, 0], mid);
  let nod = ta < 88 ? Math.min(26, (88 - ta) * .38) : ta > 150 ? -4 : 0; if (X === 'goblet') nod *= .8; if (/pull|hang/.test(X)) nod = F.P[1] < 80 ? 6 : 12; if (X === 'neck-stretch') nod = -12 - 16 * (F.i ? 1 - F.w : F.w); if (X === 'round-reach') nod = -14; if (X === 'lat-stretch') nod = 4; const Rh = frame(ta - bend + nod), nk = chestAt([-.5, 115, 0]), Rn = between(Rc, Rh, .5);
  set(B.neck, Rn, [-.5, 115, 0], nk); const hd = add(nk, mv(Rn, [1, 5, 0])); set(B.head, Rh, [.5, 120, 0], hd); pose.head = add(hd, mv(Rh, [0, 9, 0]));
  const lift = Math.max(0, 9.5 - pose.head[1]); if (lift) { pose.bones[B.head][2] = add(hd, [0, lift, 0]); pose.bones[B.neck][2] = add(nk, [0, lift * .5, 0]); pose.head = add(pose.head, [0, lift, 0]) }
  pose.hip = hip; if (X === 'breathe') pose.ribs = F.i ? 1 - F.w : F.w; pose.hands = []; pose.feet = [];
  for (let s = 0; s < 2; s++) { const sg = s ? -1 : 1, o = B.side + s * PER, R0 = REST[s];
    /* leg */
    const fz = sg * (s && lay.fb || lay.f || 8), hj = add(hip, mv(Rp, [0, 0, sg * 8])), fx = k[3 + s * 2], fy = FLOOR - k[4 + s * 2]; let ank = [fx, fy, fz];
    if (face) ank[2] = X === 'roller' ? 0 : sg * 3.2; const d2 = nrm([ank[0] - hj[0], ank[1] - hj[1], 0]), kp = [-d2[1], d2[0], sg * (lay.k ?? .12)]; if (face) kp[2] = 2;
    let L, Rf, fl; const flatten = m.toes ? 1 : 0, yaw = sg * .16 + sg * (lay.k ?? 0) * .35, ahead = face ? [.2, .1, 1] : [Math.cos(yaw), 0, Math.sin(yaw)];
    /* how flat the foot is gets settled once, on the first pass, so it can't flicker between flat and on its toes */
    for (let r = 0; r < 3; r++) { L = ik(hj, ank, 30, 30, kp); const sd = nrm(sub(L.e, L.j)), sf = nrm(cross(sd, L.n)); if (!r) fl = Math.max(flatten, sst(13, 7.5, fy) * sst(-.42, -.8, sd[1]), planted(m, s, F) && fy > 12 ? sst(-.42, -.85, sd[1]) : 0);
      let fw = nrm(lerp(add(sf, sd, .25 * (1 - sst(20, 9, fy))), ahead, fl)), dn = perp(lerp(sd, [0, -1, 0], fl), fw, sd); Rf = [fw, dn, cross(fw, dn)];
      let low = 1e3; for (const [a, b] of [[-5.5, 6.6], [8.6, 7]]) low = Math.min(low, L.e[1] + fw[1] * a + dn[1] * b); if (low < -.05 && !flatten && r < 2) ank = add(ank, [0, -low, 0]); else break }
    const thd = nrm(sub(L.j, hj)), shd = nrm(sub(L.e, L.j)), rl = limb(R0.ld, [1, 0, 0]), Rth = fromTo(rl, hinge(thd, L.n)), Rsh = fromTo(rl, hinge(shd, L.n)), Rfo = fromTo(rl, Rf), kn = add(R0.hp, R0.ld, 30), an = add(R0.hp, R0.ld, 60);
    set(o + 4, between(Rp, Rth, .5), R0.hp, hj); set(o + 5, Rth, R0.hp, hj); set(o + 6, between(Rth, Rsh, .5), kn, L.j); set(o + 7, Rsh, kn, L.j); set(o + 8, Rfo, an, L.e);
    const ballR = add(add(an, [8.4, 0, 0]), R0.ld, 5.4), ballP = add(L.e, mv(Rfo, sub(ballR, an))), up = sst(5, 1.8, ballP[1]) * sst(.05, -.35, Rf[0][1]) * (flatten ? 0 : 1); let tf = Rfo; if (up > 0) { const h = nrm([Math.max(.25, Rf[0][0]), 0, Rf[0][2]]), T = fromTo(rl, [h, [0, -1, 0], cross(h, [0, -1, 0])]); tf = between(Rfo, T, up) } set(o + 9, tf, ballR, ballP);
    pose.feet[s] = L.e; pose['knee' + s] = L.j;
    /* arm */
    const ld = loads.find(l => l.hand === (s ? 'b' : 'a')), lock = !s && /tgu|get-up|overhead-carry/.test(X); const two = loads.length === 1 && /^kb$|swing|wheel/.test(loads[0].type) && !m.sides, held = ld || (two && loads[0]), bar = m.p === 'bar', grip = held || bar || /rower|bike|rope/.test(m.p || '') || /strap|overband/.test(X), hx = k[7 + s * 2], hy = FLOOR - k[8 + s * 2];
    let hz = sg * (s && lay.hb || lay.h || (two ? 2.8 : 17)); const gob = two && !swing && X !== 'kettlebell-deadlift' && hy > 40; if (gob) hz = sg * 5.6;
    let tgt = [hx, hy, hz]; const flat = grip ? 0 : ((m.planted || []).includes(s ? 'handB' : 'handA') ? 1 : sst(10, 6.6, hy));
    if (X === 'cross-body') tgt[2] = s ? -1 : -19; if (X === 'tgu' && s) tgt[2] = mix(-20, -30, sst(20, 6, hy)); if (face) tgt = X === 'side' ? (s ? [k[9] - 14, 4.5, 14] : [hx + 14, 6.5, 24]) : X === 'roller' ? [hx, hy, 12] : /side-bend|neck-/.test(X) ? [hx, hy, s ? 3 : 1] : s ? [k[9] - 4, 4.5, 20] : [hx, hy, 0];
    let sj = add(mid, mv(Rc, sub(add(R0.sh, [0, breathe * .15, 0]), [0, 87, 0]))); const to = nrm(sub(tgt, sj)), upness = clamp(dot(to, Rc[1])); sj = add(sj, Rc[1], upness * 3); sj = add(sj, Rc[2], -sg * upness * 1.5);
    const reach = len(sub(tgt, sj)) - 47.5; if (reach > 0) sj = add(sj, to, Math.min(reach, 4.5));
    const dd = nrm([tgt[0] - sj[0], tgt[1] - sj[1], 0]), es = (s ? m.eb : m.ea) || -1, ep = [-dd[1] * es, dd[0] * es, sg * (lay.e ?? .25)]; if (X === 'roller') { ep[0] = 0; ep[1] = -1; ep[2] = 0 } else if (bar) { ep[0] = .3; ep[1] = -1; ep[2] = sg * .55 } else { /* hands close to the shoulder: elbows hang from the chest, so they can't snap round */ const near = sst(27, 15, Math.hypot(tgt[0] - sj[0], tgt[1] - sj[1])); if (near > 0) { const q = nrm(add(add([0, 0, sg * .5], Rc[1], -1), Rc[0], .25)); for (let i = 0; i < 3; i++) ep[i] = mix(ep[i], q[i], near) } }
    if (X === 'triceps-stretch' && !s) { ep[0] = .25; ep[1] = 1; ep[2] = .35 } if (X === 'cross-body' && s) { ep[0] = .5; ep[1] = -.7; ep[2] = -.8 } if (X === 'chest-opener') { ep[0] = 0; ep[1] = 0; ep[2] = sg } if (X === 'knee-hug') { ep[0] = 0; ep[1] = .3; ep[2] = sg }
    const straight = lock || (s ? m.sb : m.sa) && !(s && m.lb); if (straight) { let v = nrm(sub(tgt, sj));
      /* straight arms pass in front of the belly and thighs, never through them */
      if (!lock && !face && m.t && X !== 'dead-bug' && dot(v, Rc[1]) < -.3) { const fr = Rc[0], got = dot(v, fr), need = two ? .37 : .16; if (got < need) v = nrm(add(v, fr, need - got)) } tgt = add(sj, v, two ? 48.4 : 48.6) }
    let palm = [0, -.0, -sg]; if (ld && /kb-rest|kb-up/.test(ld.type)) palm = lerp([1, 0, 0], [0, 0, -sg], .3); else if (bar) palm = [1, 0, 0]; else if (swing || X === 'kettlebell-deadlift') palm = [-.75, -.66, 0]; else if (ld && ld.type === 'db-end') palm = X === 'db-bench-press' ? [1, 0, 0] : [-1, 0, 0]; else if (m.p === 'rower' || /bike/.test(m.p || '') || X === 'ab-rollout') palm = [0, -1, 0]; if (X === 'breathe') palm = [0, -1, 0]; if (gob) palm = [.15, 0, -sg];
    let al = to, C, w, pn; for (let r = 0; r < 4; r++) { pn = perp(palm, al, [0, -1, 0]); const gripW = add(add(tgt, al, -4.6), pn, -1.9), flatW = add(tgt, [-2.5, -3.7, 0]); w = lerp(gripW, flatW, flat); C = ik(sj, w, UA, FA, ep, 14); if (C.j[1] < 4.2) liftElbow(sj, C, 4.2); al = nrm(sub(C.e, C.j)) }
    /* flat palms: fingers forward, or out to the side when he is propped up behind himself */
    let hy1 = al, hx1 = pn; if (flat > 0) { const f0 = ta > 100 && !/bridge/.test(X) ? nrm([-.35, 0, sg]) : nrm([1, 0, sg * .12]); hy1 = nrm(lerp(al, f0, flat)); hx1 = perp(lerp(pn, [0, -1, 0], flat), hy1) }
    if (X === 'forearm-stretch' && !s) { hy1 = nrm([.15, -1, 0]); hx1 = perp([1, 0, 0], hy1) }      // fingers drawn down and back
    const ud = nrm(sub(C.j, sj)), ra = limb(R0.ad, [1, 0, 0]), fr = [-C.n[0], -C.n[1], -C.n[2]], Rua = fromTo(ra, hinge(ud, fr)), Rfa = fromTo(ra, hinge(al, fr)), el = add(R0.sh, R0.ad, UA);
    set(o, between(Rc, Rua, .5), R0.sh, sj); set(o + 1, Rua, R0.sh, sj); set(o + 2, between(Rua, Rfa, .5), el, C.j); set(o + 3, Rfa, el, C.j);
    const Rha = [hx1, hy1, cross(hx1, hy1)], curl = held || grip ? 1 : flat > .5 ? 0 : X === 'bag' ? 1 : .3, g = add(add(C.e, hy1, 4.6), hx1, 1.9); pose.hands[s] = { R: Rha, p: C.e, curl, g, el: C.j, al, flat }; pose['sh' + s] = sj;
    if (ank[1] < 14) pose.blobs.push([L.e[0] + Rf[0][0] * 4, L.e[2] + Rf[0][2] * 4, 8.5, sst(13, 6.5, L.e[1])]); if (flat > .3) pose.blobs.push([g[0], g[2], 7, sst(9, 3, C.e[1])]);
  }
  if (hip[1] < 30) pose.blobs.push([hip[0], 0, 17, sst(30, 10, hip[1])]); if (mid[1] < 34) pose.blobs.push([mid[0] + Rc[1][0] * 12, 0, 18, sst(34, 10, mid[1] + Rc[1][1] * 12)]);
  /* the weights go where the hands really ended up */
  const [ha, hb] = pose.hands; for (const l of loads) { const h = l.hand === 'b' ? hb : ha, two = loads.length === 1 && /^kb$|swing|wheel/.test(l.type) && !m.sides, at = two ? lerp(ha.g, hb.g, .5) : h.g; let dn = [0, -1, 0], ax = two ? [0, 0, 1] : h.R[2], pos = at, sc = l.r / 10 * .84;
    if (l.type === 'kb-swing') { const c = (time % m.s) / m.s, lag = Math.cos(c * 2 * PI - .5) * .16; dn = nrm(add(lerp(ha.al, hb.al, .5), [0, -1, 0], .12 + lag)) } else if (l.type === 'kb-rest') dn = nrm(add([-h.al[0] * .8, -h.al[1] * .8, -h.al[2] * .8], h.R[0], -.62)); else if (l.type === 'kb-up') dn = h.al.map(v => v); else if (two && X !== 'kettlebell-deadlift') pos = add(at, [0, 3.6, 0]); else if (!two && m.walk) dn = nrm([Math.sin(time / m.s * 4 * PI) * .05, -1, 0]);
    if (l.type === 'wheel') { pose.loads.push({ g: 'wheel', R: ID, p: [at[0], 9, 0], s: 1 }); continue } if (/^db/.test(l.type)) { pose.loads.push({ g: 'db', R: [h.R[0], h.R[1], h.R[2]], p: h.g, s: l.r / 7.4 }); continue }
    ax = perp(ax, dn); const y = [-dn[0], -dn[1], -dn[2]]; pose.loads.push({ g: 'bell', R: [cross(y, ax), y, ax], p: pos, s: sc }) }
  return pose;
}
const planted = (m, s, F) => (m.planted || []).includes(s ? 'footB' : 'footA');

/* ---------- kit, built from the same scene data ---------- */
function kitOf(m) { const L = [], ID0 = m.id, dome = (r, h, d) => lathe([[0, 0], [r, 0], [r, 0], ...Array.from({ length: 11 }, (_, i) => [r * Math.cos(i / 20 * PI), d * h * Math.sin(i / 20 * PI)]), [0, d * h]], 40), box = (x, y, z, w, h, d, r, c, a = 0) => L.push({ mesh: boxMesh(w, h, d, r), p: [x, y, z], a, c }), disc = (x, y, z, r, h, b, c, a) => L.push({ mesh: lathe(discProfile(r, h, b)), p: [x, y, z], a: a || 0, c });
  const seg = (a, b, w, d, z, c, r) => { const X = a[0] - 0, dx = b[0] - a[0], dy = a[1] - b[1], l = Math.hypot(dx, dy); box((a[0] + b[0]) / 2, FLOOR - (a[1] + b[1]) / 2, z, l + w, w, d, r ?? w * .45, c, Math.atan2(dy, dx)) };
  let mat = false; if ((m.kit || []).includes('mat')) mat = true;
  if (m.p === 'bar') { L.push({ mesh: lathe(discProfile(1.7, 43, .5)), p: [120, FLOOR - 6, 0], c: 'steel' }); for (const z of [-42, 42]) { box(120, (FLOOR - 4) / 2, z, 3.4, FLOOR - 4, 3.4, .8, 'frame'); box(120, 1.5, z, 44, 3, 4.4, 1, 'frame') } }
  if (m.p === 'rower') { for (const z of [-5.5, 5.5]) box(138, 24, z, 112, 4.4, 3, 1.2, 'wood'); box(86, 11.5, 0, 5, 23, 24, 1.6, 'wood'); box(182, 11.5, 0, 6, 23, 26, 1.6, 'wood'); disc(208, 24, 0, 19, 8.5, 3, 'water'); for (const z of [-10.6, 10.6]) disc(208, 24, z, 20.5, 1.7, .6, 'wood'); for (const z of [-7, 7]) box(180.5, 27, z, 2.2, 19, 8.5, .9, 'dark', -.5); L.push({ mesh: boxMesh(17, 4, 19, 1.8), hip: [0, -13, 0], c: 'dark' }); L.push({ mesh: lathe(discProfile(1.5, 17, .5), 14), grip: 1, c: 'wood' }); L.push({ strap: [197, 40.5, 0], c: 'accent' }) }
  else if (m.p === 'wall') box(176, 63, 0, 4, 126, 58, 1, 'frame');
  else for (const q of m.scene || []) { if (m.p === 'bar' && q.v.every(e => typeof e === 'number') && q.v[1] < 50) continue; if (!q.v && q.t !== 'loop' && q.t !== 'circle' && q.t !== 'line') continue; const v = q.v;
    if (q.t === 'line') { if (!v) { L.push({ dyn: q, c: q.c === 'belt' ? 'accent' : 'steel', w: q.w }); continue } if (v.some(e => typeof e === 'string')) { L.push({ dyn: q, c: 'accent', w: q.w }); continue } if (v[1] === 159) continue;
      for (let i = 0; i + 3 < v.length; i += 2) { const a = [v[i], v[i + 1]], b = [v[i + 2], v[i + 3]], flat = Math.abs(a[1] - b[1]) < Math.abs(a[0] - b[0]) * .4; if (q.w >= 9) { seg([a[0] + 2, a[1]], [b[0] - 2, b[1]], 9, 26, 0, 'pad', 3); continue } if (/tread/.test(m.p || '') && i === 0 && flat) { seg(a, b, 6, 36, 0, 'dark', 1.5); continue } if (flat || m.p === 'bike') { ID0 === 'bar-dip' ? [-16, 16].forEach(z => seg(a, b, 3.4, 3.4, z, 'steel')) : seg(a, b, q.w * .7, m.p === 'bike' ? 5 : 22, 0, 'frame'); continue } for (const z of [-9, 9]) seg(a, b, 3.4, 3.4, /tread/.test(m.p || '') ? z * 1.9 : ID0 === 'bar-dip' ? z * 1.8 : z, 'frame', 1) } }
    else if (q.t === 'circle') { if (ID0 === 'breathe') continue; if (!v) L.push({ dyn: q, c: 'accent' }); else disc(v[0], FLOOR - v[1], 0, v[2], q.f ? 6 : 2.6, 2, 'dark') } else if (q.t === 'loop') L.push({ rope: 1, dyn: q, c: 'accent' }) }
  if (ID0 === 'bag') L.push({ mesh: lathe([[0, -57], [9, -56], [14, -52], [15, -46], [15, 46], [14, 52], [9, 56], [0, 57]]), p: [180, 101, 0], stand: 1, c: 'accent' }); if (ID0 === 'dog') for (const z of [-17, 17]) box(176, 5, z, 24, 10, 15, 1, 'cork'); if (ID0 === 'oneleg') { box(154, 6, 0, 24, 12, 22, 1, 'cork'); box(154, 18, 0, 22, 12, 20, 1, 'cork') }
  if (ID0 === 'halfball') L.push({ mesh: dome(34, 21, 1), p: [110, 0, 0], stand: 1, c: 'accent' }); if (ID0 === 'wobble') L.push({ mesh: dome(14, 14, -1), p: [110, 14, 0], stand: 1, c: 'dark' });
  if (ID0 === 'bag') { box(200, FLOOR + 23, 0, 48, 4, 6, 1, 'frame'); box(222, 90, 0, 5, 180, 6, 1, 'frame'); box(216, 1.5, 0, 56, 3, 34, 1, 'frame') }
  if (m.p === 'bike') L.push({ pedals: [128, 30], c: 'steel' }); if (m.p === 'bike') box(98, FLOOR - 94, 0, 25, 5, 15, 2.4, 'dark');
 
  return { L, mat } }

/* ---------- drawing ---------- */
const VS = `#version 300 es
precision highp float;precision highp int;
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in uvec4 aB;layout(location=3)in vec4 aW;layout(location=4)in vec4 aX;
uniform vec4 uB[${NB * 3}];uniform mat4 uVP;uniform mat4 uSM;uniform vec3 uScale;uniform float uHull;
out vec3 vP;out vec3 vN;out vec3 vS;out float vA;out vec3 vO;
void main(){vO=aP;vec3 p=aP*uScale;vec4 a=vec4(0),b=a,c=a;for(int i=0;i<4;i++){int k=int(aB[i])*3;a+=uB[k]*aW[i];b+=uB[k+1]*aW[i];c+=uB[k+2]*aW[i];}
vec4 q=vec4(p,1);vec3 w=vec3(dot(a,q),dot(b,q),dot(c,q)),n=aN/uScale;vN=vec3(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n));if(uHull>0.)w+=normalize(vN)*uHull;vP=w;vA=aX.x;
vec4 s=uSM*vec4(w,1);vS=s.xyz*.5+.5;gl_Position=uVP*vec4(w,1);}`;
/* what he wears is worked out from where a point sat on the standing sculpture. 0 skin, 1 shorts, 2 shoes, 3 hair, 4 sole, 5 T-shirt, 6 tights */
const FS = id => `#version 300 es
precision highp float;precision highp int;precision mediump sampler2DShadow;
in vec3 vP;in vec3 vN;in vec3 vS;in float vA;in vec3 vO;uniform vec3 uCol[12];uniform float uShiny;uniform vec3 uOne;uniform int uProp;uniform float uGloss;uniform float uHull;uniform vec3 uEdge;uniform vec3 uBand;uniform vec3 uEye;uniform vec3 uL;uniform vec3 uKey;uniform vec3 uSky;uniform vec3 uGround;uniform sampler2DShadow uSh;out vec4 o;
${partOf(id)}
void main(){if(uHull>0.){o=vec4(uEdge,1);return;}if(uProp==4){o=vec4(pow(uOne,vec3(1./2.2)),1);return;}
vec3 n=normalize(vN),v=normalize(uEye-vP);if(dot(n,v)<-.2)n=-n;vec3 c=uOne;float gl=uGloss;
if(uProp==0){int r=part();c=uCol[r];gl=r==8&&uShiny>0.?1.:r==0?.22:r==2||r==4?.3:r==3?.04+uShiny*.4:.06;}else if(uProp==2)c=mix(uBand,c,smoothstep(1.7,2.1,abs(vO.y+15.6)));else if(uProp==3&&abs(vO.z)>5.)c=mix(uBand,c,smoothstep(.9,1.2,abs(abs(vO.z)-9.2)));
float nl=dot(n,uL),sh=0.;vec3 s=vS;s.z-=.0035+.004*(1.-clamp(nl,0.,1.));for(int i=0;i<4;i++)sh+=texture(uSh,vec3(s.xy+(vec2(i&1,i>>1)-.5)*.0028,s.z));sh*=.25;
float d=clamp((nl+.15)/1.15,0.,1.);d*=mix(1.,mix(.1,1.,sh),smoothstep(-.1,.2,nl));
float ao=vA*(.75+.25*smoothstep(0.,22.,vP.y));vec3 amb=mix(uGround,uSky,n.y*.5+.5)*ao;float fr=pow(1.-clamp(dot(n,v),0.,1.),3.5);vec3 h=normalize(uL+v);float sp=pow(max(dot(n,h),0.),mix(10.,70.,gl))*gl*sh;
vec3 cl=c*(amb+uKey*d*1.1)+c*vec3(1.,.55,.4)*.1*smoothstep(.45,0.,abs(nl))*ao+uKey*sp*.5+uSky*fr*.3*ao;
cl=cl/(cl*.22+.86);o=vec4(pow(clamp(cl,0.,1.),vec3(1./2.2)),1.);}`;
const GV = `#version 300 es
precision highp float;layout(location=0)in vec3 aP;uniform mat4 uVP;uniform mat4 uSM;uniform vec3 uC;out vec3 vP;out vec3 vS;void main(){vP=vec3(aP.x*190.+uC.x,uC.y,aP.y*190.);vec4 s=uSM*vec4(vP,1);vS=s.xyz*.5+.5;gl_Position=uVP*vec4(vP,1);}`;
/* The floor is only its shadow: a see-through dark, nothing at all where no shadow falls, and nothing at the canvas's own edge. */
const GF = `#version 300 es
precision highp float;precision mediump sampler2DShadow;in vec3 vP;in vec3 vS;uniform vec3 uC;uniform vec4 uBl[8];uniform vec3 uShade;uniform vec2 uSize;uniform float uDeep;uniform float uSlide;uniform float uMark;uniform vec3 uLine;uniform sampler2DShadow uSh;out vec4 o;
void main(){vec2 e0=min(gl_FragCoord.xy,uSize-gl_FragCoord.xy)/uSize;float edge=smoothstep(.004,.075,e0.x)*smoothstep(.004,.05,e0.y);
float a=fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.2)))*43758.5)*6.283,sh=0.,c=cos(a),s=sin(a);
for(int i=0;i<8;i++){float f=(float(i)+.5)/8.,t=f*15.1;vec2 e=vec2(cos(t),sin(t))*sqrt(f)*.011;sh+=texture(uSh,vec3(vS.xy+vec2(e.x*c-e.y*s,e.x*s+e.y*c),vS.z-.002));}sh=1.-sh/8.;
float b=0.;for(int i=0;i<8;i++){vec2 e=(vP.xz-uBl[i].xy)/max(uBl[i].z,.1);b=max(b,uBl[i].w*exp(-dot(e,e)*2.2));}
float k=(1.-(1.-sh*uDeep)*(1.-b*uDeep*.9))*edge,m=0.;if(uMark>.5){float x=abs(fract((vP.x+uSlide)/40.)-.5)*40.;m=(1.-smoothstep(.5,1.,abs(x-19.2)))*(1.-smoothstep(24.,30.,abs(vP.z)))*(1.-smoothstep(50.,85.,abs(vP.x-uC.x)))*.55*edge;}
o=vec4(uShade*k,k)+vec4(uLine*m,m)*(1.-k);if(o.a<.004)discard;}`;

/* ---------- colours: one man, dressed to stand out on whichever wall he is on ---------- */
const hex = h => { h = String(h || '#c8432a').replace('#', ''); if (h.length === 3) h = [...h].map(c => c + c).join(''); const v = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); return v.some(Number.isNaN) ? [.784, .263, .165] : v };
const lin = c => (typeof c === 'string' ? hex(c) : c).map(v => v ** 2.2), light = c => { const [r, g, b] = lin(c); return .2126 * r + .7152 * g + .0722 * b };
const ratio = (a, b) => { const p = light(a) + .05, q = light(b) + .05; return Math.max(p, q) / Math.min(p, q) }, css = c => '#' + c.map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('');
export function coloursFor(back, person = 'mack') {
  const b = hex(back), L = light(b), dark = L < .07, pale = L > .5, ink = ratio(b, '#f5eee2') > 3.2 ? '#f5eee2' : '#1a1210', white = [1, 1, 1], black = [.05, .035, .035];
  const accent = ['#ffc62e', '#fff3da', '#1b1e26'].map(hex).sort((p, q) => (ratio(q, b) >= 2.6) - (ratio(p, b) >= 2.6))[0];
  const { dark: dark9 = '#1a1210', ...own } = (PEOPLE[person] || PEOPLE.mack).colours({ dark, pale });
  return { dark, back: b, trim: '#ffc62e', face: '#f5eee2', dark9, lip: '#8c3b34', eye: '#fbf7f0', skin: '#b8734d', hair: '#1d1512', shoes: '#f4efe6', sole: '#9a9ca1', shirt: pale ? '#1f6f6a' : '#f5eee2', shorts: dark ? '#98a4b6' : '#1c2740', tights: dark ? '#5a667c' : '#3a465c',
    iron: dark ? '#6d747f' : '#20232a', band: '#ffc62e', accent, steel: dark ? '#aeb4bc' : '#8b9097', frame: dark ? '#7c828c' : '#23262d', dark: dark ? '#5b616b' : '#1b1e24', pad: dark ? '#5d6470' : '#262a33', wood: '#b57f4c', water: '#3f7d9c', cork: '#c79a63', mat: dark ? lerp(b, white, .24) : pale ? lerp(b, [.2, .27, .35], .5) : lerp(b, black, .42),
    edge: dark ? lerp(b, [1, .93, .86], .5) : lerp(b, black, .8), shade: dark ? [0, 0, 0] : lerp(b, black, .82), deep: dark ? .62 : pale ? .4 : .5, line: pale ? lerp(b, black, .4) : lerp(b, white, .6), ink, belt: ['#ffc62e', '#1a1210', '#f5eee2', '#c8321c'].map(c => [Math.min(ratio(c, b), ratio(c, ink)), c]).sort((p, q) => q[0] - p[0])[0][1], ...own };
}

/* ---------- which moves there are ---------- */
/* The plan's own names for moves whose drawing is called something else, and the one that has none and borrows the nearest, as join.js does. */
const SAME = { bridge: 'hip-bridge', bug: 'dead-bug' }, BORROW = { 'one-leg-stand': 'oneleg' };

/* One the move files do not have, made from the nearest that they do: the front foot flat, the back toes down beside its heel, just balancing. */
const OWN = { 'kickstand-deadlift': lib => { const m = lib.get('single-leg-rdl'), top = [104, 91.5, 88, 84, 141, 112, 150, 109, 93, 112, 93], low = [80, 103, 20, 84, 141, 112, 150, 118, 135, 110, 118]; return m && { ...m, id: 'kickstand-deadlift', name: 'Kickstand deadlift', k: [top, top, low, low] }; } };

const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o };
const look = (e, t) => { const z = nrm(sub(e, t)), x = nrm(cross([0, 1, 0], z)), y = cross(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1] };
const persp = (f, a, n, r) => [f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, (r + n) / (n - r), -1, 0, 0, 2 * r * n / (n - r), 0], ortho = (w, h, n, f) => [1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1];
const rz = a => [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1]], mm = (A, C) => C.map(c => mv(A, c));
/* lifts whose weight travels clear of his face and body, so its route can be shown */
const ROUTE = new Set(['swing', 'tgu', 'half-get-up']);
const FOV = 1 / Math.tan(.2), SH = 768, HOLD = 1.6, STEP = 1000 / 30, MAXPX = 525000; // 750 x 700: a 375 x 350 space at twice the pixels

/** Where every joint is at a moment, for checks. move is an entry from either file. */
/** What a model file's stage is given, for checks */
export const forChecks = { solve, kitOf, ROUTE, solid };
export const poseOf = (move, seconds, effort = .5) => solve(solid(move), seconds, effort, 0);
/** The moments worth holding still: each key position once, in order. */
export const keyTimes = m => { const T = frameTimes(m), out = []; let last = null; m.k.forEach((k, i) => { if (!last || k.some((v, j) => Math.abs(v - last[j]) > 3)) { out.push(T[i]); last = k } }); if (out.length > 1 && last.every((v, j) => Math.abs(v - m.k[0][j]) <= 3)) out.pop(); while (out.length > 8) for (let i = out.length - 1; i > 0; i -= 2) out.splice(i, 1); return out };

/* ---------- one graphics context: everything that has to be made again if the phone takes it away ---------- */
function createStage(canvas, first) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' }); if (!gl) return null;
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h) || 'shader'); gl.attachShader(p, h) } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p) || 'program'); const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n) } return { p, u } };
  const upload = g => { const a = gl.createVertexArray(), v = gl.createBuffer(), i = gl.createBuffer(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, v); gl.bufferData(gl.ARRAY_BUFFER, g.v, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.i, gl.STATIC_DRAW);
    for (let k = 0; k < 5; k++) gl.enableVertexAttribArray(k); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0); gl.vertexAttribPointer(1, 3, gl.BYTE, true, STRIDE, 12); gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_BYTE, STRIDE, 16); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, STRIDE, 20); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, STRIDE, 24); gl.bindVertexArray(null);
    return { a, n: g.n, t: g.i.BYTES_PER_ELEMENT === 4 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, free() { gl.deleteVertexArray(a); gl.deleteBuffer(v); gl.deleteBuffer(i) } } };
  const progs = {}, gr = prog(GV, GF), bufs = {}; let pr = null, who = null; for (const k of ['hand', 'bell', 'db', 'ball']) bufs[k] = upload(CACHE[k]); bufs.rod = upload(pack(lathe(discProfile(1, .5, .02), 12))); bufs.slab = upload(pack(boxMesh(1, 1, 1, .04))); bufs.wheel = upload(pack(lathe(discProfile(9, 2.4, 1))));
  const fa = gl.createVertexArray(), fb = gl.createBuffer(); gl.bindVertexArray(fa); gl.bindBuffer(gl.ARRAY_BUFFER, fb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  const depth = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, depth); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, SH, SH); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0); gl.drawBuffers([gl.NONE]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  let kit = [], cam = null, path = []; const spin = { yaw: 0, pit: 0, zoom: 1 };
  function setWho(id) { if (id === who || !BODIES[id]) return; bufs.body?.free(); who = id; pr = progs[id] ||= prog(VS, FS(id)); bufs.body = upload(BODIES[id]); }
  setWho(first);
  const bone = new Float32Array(NB * 12), putB = (i, R, rest, p) => { const o = i * 12, t = sub(p, mv(R, rest)); for (let r = 0; r < 3; r++) { bone[o + r * 4] = R[0][r]; bone[o + r * 4 + 1] = R[1][r]; bone[o + r * 4 + 2] = R[2][r]; bone[o + r * 4 + 3] = t[r] } };

  /* Everything he touches or stands on this frame. */
  function items(m, p) { const L = [], one = (b, R, at, c, sc = [1, 1, 1], kind = 1) => L.push({ b, R, at, c, sc, kind });
    for (const l of p.loads) one(bufs[l.g], l.R, l.p, 'iron', [l.s, l.s, l.s], l.g === 'bell' ? 2 : l.g === 'db' ? 3 : 1);
    const rod = (a, b, r, c) => { const d = sub(b, a), z = nrm(d), x = perp([0, 1, 0], z, [1, 0, 0]); one(bufs.rod, [x, cross(z, x), z], lerp(a, b, .5), c, [r, r, len(d)]) }, [ha, hb] = p.hands, F = p.F;
    for (const k of kit) { if (k.gpu) { let at = k.p, R = k.stand ? [[1, 0, 0], [0, 0, -1], [0, 1, 0]] : k.a ? rz(k.a) : ID; if (k.hip) at = add(p.hip, k.hip); if (k.grip) at = lerp(ha.g, hb.g, .5); one(k.gpu, R, at, k.c) }
      else if (k.ball) one(bufs.ball, ID, k.p, k.c, k.ball); else if (k.strap) rod(lerp(ha.g, hb.g, .5), k.strap, .55, k.c);
      else if (k.pedals) { const [x, y] = k.pedals; for (const s of [0, 1]) { const f = p.feet[s], z = f[2], at = [f[0] + 5, f[1] - 8.6, z], zi = Math.sign(z) * 3.4; one(bufs.slab, ID, at, 'dark', [11, 2.6, 9]); rod([x, y, zi], [at[0], at[1], zi], 1.5, k.c); rod([at[0], at[1], zi], at, 1, k.c) } rod([x, y, -4], [x, y, 4], 3, 'frame'); rod(ha.g, hb.g, 1.7, 'frame'); rod(lerp(ha.g, hb.g, .5), [162, 76, 0], 2, 'frame') }
      else if (k.dyn) { const q = k.dyn, v = q.k ? q.k[F.i].map((a, i) => typeof a === 'string' ? a : mix(a, q.k[F.j][i], m.lin ? F.f : F.w)) : q.v, N = { ax: ha.g[0], ay: ha.g[1], bx: hb.g[0], by: hb.g[1], fx: p.feet[0][0] + 3, fy: p.feet[0][1] - 5, gx: p.feet[1][0], gy: p.feet[1][1] }, g = i => typeof v[i] === 'string' ? N[v[i]] : i % 2 ? FLOOR - v[i] : v[i];
        if (k.rope) { const far = [v[2], FLOOR - v[3], 0], c = lerp(ha.g, hb.g, .5), P = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * PI, w = Math.sin(a) ** .7, z = Math.cos(a); P.push([mix(c[0], far[0], w), mix(c[1], far[1], w), z * 30]) } P[0] = ha.g; P[14] = hb.g; for (let i = 0; i < 14; i++) rod(P[i], P[i + 1], .9, k.c) }
        else if (m.id === 'wobble' && q.t === 'line') { const n = nrm([v[1] - v[3], v[2] - v[0], 0]).map(e => -e * Math.sign(v[0] - v[2])), y = n[1] < 0 ? n.map(e => -e) : n; one(bufs.rod, [[y[1], -y[0], 0], [0, 0, -1], y], [(v[0] + v[2]) / 2, FLOOR - (v[1] + v[3]) / 2, 0], 'wood', [27, 27, 3.4]) }
        else if (m.id === 'roller') { if (q.t === 'circle') one(bufs.rod, ID, [v[0], FLOOR - v[1], 0], 'dark', [v[2], v[2], 36]); else { const x = nrm([v[2] - v[0], v[1] - v[3], 0]); one(bufs.slab, [x, [-x[1], x[0], 0], [0, 0, 1]], [(v[0] + v[2]) / 2, FLOOR - (v[1] + v[3]) / 2, 0], 'wood', [Math.hypot(v[2] - v[0], v[3] - v[1]), 3.4, 30]) } }
        else if (q.t === 'circle') { const r = v[2]; one(bufs.ball, ID, [g(0), g(1), 0], k.c, [r, r, r]) }
        else if (m.id === 'overband') rod(ha.g, hb.g, 1.5, k.c); else for (const z of m.id === 'overband' || m.id === 'band-pull-up' ? [0] : m.p === 'band' ? [ha.g[2]] : [-14, 0, 14]) rod([g(0), g(1), z], [g(2), g(3), m.id === 'strap' || m.id === 'band-pull-up' ? p.feet[0][2] : z], m.id === 'overband' ? 1.4 : (q.w || 3) * .28 + .3, k.c) } }
    for (const q of path) one(bufs.ball, ID, q, 'accent', [1.25, 1.25, 1.25], 4);
    return L }

  /* Everything he and his kit fill over a whole rep, so the camera can be set once and nothing leaves the picture. */
  function setMove(m) { kit.forEach(k => k.gpu && k.gpu.free()); const K = kitOf(m), pts = [], put = (p, r) => pts.push([p, r]);
    for (let i = 0; i < 32; i++) { const p = solve(m, m.s * i / 32, .5); put(p.head, 13); put(p.hip, 10); for (const s of [0, 1]) { put(p['sh' + s], 6); put(p['knee' + s], 5); put(p.hands[s].el, 4); put(p.hands[s].g, 5); const f = p.bones[B.side + s * PER + 8][0], h = p.hands[s]; for (const [a, b] of [[-5, -5], [13, -5], [0, 2]]) put(add(p.feet[s], mv(f, [a, b, 0])), 4.5); if (h.curl < 1) put(add(h.p, h.R[1], 12), 3) } p.loads.forEach(l => put(l.g === 'bell' ? add(l.p, l.R[1], -14.4 * l.s) : l.p, 11 * l.s)) }
    const heart = l => l.g === 'bell' ? add(l.p, l.R[1], -14.4 * l.s) : l.p; path = [];
    if (ROUTE.has(m.id)) { const way = Array.from({ length: 97 }, (_, i) => { const p = solve(m, m.s * i / 96, .5); return heart(p.loads[p.loads.length - 1]) }); for (const p of way) if (path.every(q => len(sub(p, q)) > 6.2)) path.push(p) }
    if (K.mat) { let a = 1e3, b = -1e3; for (const [p, r] of pts) if (p[1] < 45) { a = Math.min(a, p[0] - r); b = Math.max(b, p[0] + r) } K.L.push({ mesh: boxMesh(b - a + 10, 2.5, 52, 1.1), p: [(a + b) / 2, -1.25, 0], a: 0, c: 'mat' }) }
    for (const k of K.L) { if (k.mesh) { k.gpu = upload(pack(k.mesh)); if (!k.p) continue; const V = k.mesh.V, lo = [0, 1, 2].map(i => V.reduce((q, v) => Math.min(q, v[i]), 1e3)), hi = [0, 1, 2].map(i => V.reduce((q, v) => Math.max(q, v[i]), -1e3)), R = k.stand ? [[1, 0, 0], [0, 0, -1], [0, 1, 0]] : k.a ? rz(k.a) : ID; for (let i = 0; i < 8; i++) put(add(k.p, mv(R, [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]])), .5); k.mesh = null } else if (k.ball) { for (const s of [-1, 1]) { put(add(k.p, [s * k.ball[0], 0, 0]), 0); put(add(k.p, [0, 0, s * k.ball[2]]), 0) } } else if (k.dyn && k.dyn.k) for (const v of k.dyn.k) if (k.dyn.t === 'circle') for (const z of m.p === 'roller' ? [-18, 18] : [0]) put([v[0], FLOOR - v[1], z], v[2]); else if (k.rope) put([v[2], FLOOR - v[3], 0], 1); else for (let i = 0; i + 1 < v.length; i += 2) if (typeof v[i] === 'number') for (const z of m.p === 'roller' || m.p === 'wobble' ? [-16, 16] : [0]) put([v[i], FLOOR - v[i + 1], z], 2.5) }
    kit = K.L; kit.mat = K.mat; cam = { pts } }

  /* The nearest camera that keeps every one of those points inside the frame, feet towards the bottom. */
  function camera(asp) { if (cam.asp === asp) return cam; const yaw = cam.view[0] + spin.yaw, pit = cam.view[1] + spin.pit, dir = [Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)], right = nrm(cross([0, 1, 0], dir)), up = cross(dir, right), P = cam.pts.map(([p, r]) => [dot(p, right), dot(p, up), dot(p, dir), r]);
    let D = 500, cx = 0, cy = 0; const span = (j, c, k) => { let a = 1e9, b = -1e9; for (const p of P) { const q = k / (D - p[2]); a = Math.min(a, (p[j] - c - p[3]) * q); b = Math.max(b, (p[j] - c + p[3]) * q) } return [a, b] };
    for (let i = 0; i < 14; i++) { const [a, b] = span(0, cx, FOV / asp), [l, h] = span(1, cy, FOV); cx += (a + b) / 2 * D * asp / FOV; cy += (l + h) / 2 * D / FOV; D *= Math.max((b - a) / 1.87, (h - l) / 1.86) ** .9; D = clamp(D, 200, 3000) }
    const [l, h] = span(1, cy, FOV); cy -= Math.max(0, .93 + l) * .35 * D / FOV; // spare height goes mostly above him
    D = Math.max(120, D / spin.zoom); if (cam.on) { const [p, r] = cam.on; D = r * FOV * 1.04; Object.assign(cam, { asp, dir, right, up, D, c: p }); return cam } Object.assign(cam, { asp, dir, right, up, D, c: add(mv([right, up, dir], [cx, cy, 0]), [0, 0, 0]) }); return cam }

  function people(p, L, U, pass, hull) { const M3 = gl.uniform4fv.bind(gl, U.uB), go = b => { gl.bindVertexArray(b.a); gl.drawElements(gl.TRIANGLES, b.n, b.t, 0) }, out = hull ? gl.FRONT : gl.BACK, inn = hull ? gl.BACK : gl.FRONT, C = cam.col;
    gl.uniform1f(U.uHull, hull); gl.uniform3f(U.uScale, 1, 1, 1); gl.uniform1i(U.uProp, 0); gl.enable(gl.CULL_FACE); gl.cullFace(out); p.bones.forEach((b, i) => putB(i, ...b)); if (p.ribs) { const [R, rest, at] = p.bones[B.chest], g = 1 + p.ribs * .2; putB(B.chest, [R[0].map(v => v * g), R[1], R[2].map(v => v * (1 + p.ribs * .1))], rest, at); const [r2, s2, a2] = p.bones[B.belly]; putB(B.belly, [r2[0].map(v => v * (1 + p.ribs * .12)), r2[1], r2[2]], s2, a2) } M3(bone); go(bufs.body);
    gl.uniform1i(U.uProp, 1); if (pass) { gl.uniform3fv(U.uOne, C.hand || C.skin); gl.uniform1f(U.uGloss, .22); }
    p.hands.forEach((h, s) => { const m = s ? -1 : 1, R = h.R, c = h.curl, a1 = -c * 1.45, a2 = -c * 1.5, P1 = [.2, 6.6, 0], P2 = [0, 9.8, 0], R1 = mm(R, rz(a1)), p1 = add(h.p, mv(R, P1)); putB(0, R, [0, 0, 0], h.p); putB(1, R1, P1, p1); putB(2, mm(R1, rz(a2)), P2, add(p1, mv(R1, sub(P2, P1)))); const ty = m * c * 1.15, tr = [[Math.cos(ty), 0, -Math.sin(ty)], [0, 1, 0], [Math.sin(ty), 0, Math.cos(ty)]], T = [.5, 2, m * -2.4]; putB(3, mm(R, mm(tr, rz(-c * .95))), T, add(h.p, mv(R, T))); gl.uniform3f(U.uScale, 1, 1, m); gl.cullFace(s ? inn : out); M3(bone); go(bufs.hand) });
    gl.cullFace(out); if (!hull) gl.disable(gl.CULL_FACE);
    for (const q of L) { if (hull && q.kind !== 2 && q.kind !== 3) continue; putB(0, q.R, [0, 0, 0], q.at); gl.uniform4fv(U.uB, bone.subarray(0, 12)); gl.uniform3fv(U.uScale, q.sc); if (pass) { gl.uniform1i(U.uProp, q.kind); gl.uniform3fv(U.uOne, C[q.c]); gl.uniform1f(U.uGloss, q.c === 'steel' || q.c === 'iron' ? .6 : q.c === 'water' ? .8 : .15) } go(q.b) }
    gl.enable(gl.CULL_FACE) }

  function draw(m, t, effort, life, w, h, cssH) { const p = solve(m, t, effort, life), L = items(m, p), { c, dir, right, up, D, col: C } = camera(w / h), eye = add(c, dir, D);
    const VP = mul(persp(FOV, w / h, Math.max(20, D - 300), D + 420), look(eye, c)), ld = nrm(add(add(add([0, 0, 0], right, -.34), [0, .95, 0]), [dir[0], 0, dir[2]], .5)), mid = [(cam.lo + cam.hi) / 2, 55, 0], SM = mul(ortho(118, 108, 10, 330), look(add(mid, ld, 170), mid));
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.useProgram(pr.p); const U = pr.u; gl.uniform1i(U.uSh, 0); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, SH, SH); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(U.uVP, false, SM); gl.uniformMatrix4fv(U.uSM, false, SM); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3); people(p, L.filter(q => q.c !== 'mat' && q.kind < 4), U, false, 0); gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.bindTexture(gl.TEXTURE_2D, depth);
    const Q = gr.u, bl = new Float32Array(32); gl.useProgram(gr.p); p.blobs.slice(0, 8).forEach((b, i) => bl.set(b, i * 4)); gl.uniform1i(Q.uSh, 0); gl.uniformMatrix4fv(Q.uVP, false, VP); gl.uniformMatrix4fv(Q.uSM, false, SM); gl.uniform3f(Q.uC, mid[0], kit.mat ? -2.5 : 0, 0); gl.uniform4fv(Q.uBl, bl); gl.uniform3fv(Q.uShade, C.shade); gl.uniform1f(Q.uDeep, C.deep); gl.uniform2f(Q.uSize, w, h); gl.uniform3fv(Q.uLine, C.line); gl.uniform1f(Q.uMark, m.walk ? 1 : 0); gl.uniform1f(Q.uSlide, (t * 52) % 40); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.bindVertexArray(fa); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.useProgram(pr.p); gl.uniformMatrix4fv(U.uVP, false, VP); gl.uniform3fv(U.uCol, C.wear); gl.uniform1f(U.uShiny, PEOPLE[who].shiny || 0); gl.uniform3fv(U.uEdge, C.edge); gl.uniform3fv(U.uBand, C.band); gl.uniform3fv(U.uEye, eye); gl.uniform3fv(U.uL, ld); gl.uniform3f(U.uKey, .92, .85, .74); gl.uniform3f(U.uSky, .44, .47, .52); gl.uniform3f(U.uGround, .24, .19, .17);
    people(p, L, U, true, 0); people(p, L, U, false, 1.25 * 2 * D / FOV / cssH);
    gl.bindVertexArray(null); return p }

  return { gl, setMove, setWho, draw, camera: () => cam, spin, turned() { if (cam) cam.asp = 0 },
    look(view, colours) { const C = {}; for (const [k, v] of Object.entries(colours)) if (typeof v === 'string' || Array.isArray(v)) C[k] = lin(v); C.wear = new Float32Array([C.skin, C.shorts, C.shoes, C.hair, C.sole, C.shirt, C.tights, C.trim, C.face, C.dark9, C.lip, C.eye].flat()); C.edge = colours.edge; C.shade = colours.shade; C.line = colours.line; C.deep = colours.deep; cam.col = C; cam.view = view; cam.asp = 0; cam.lo = Math.min(...cam.pts.map(p => p[0][0])); cam.hi = Math.max(...cam.pts.map(p => p[0][0])) },
    clear() { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT) } };
}

/* Someone who comes as a model file (`glb` in people.js) is drawn by glb-figure.js, which is read only if there is such a person */
let models = null;
const file = id => PEOPLE[id].glb, prepare = id => file(id) ? import('./glb-figure.js').then(m => (models = m).loadModel(file(id))) : sculpt(id);
const isReady = id => file(id) ? !!models?.modelReady(file(id)) : !!(CACHE && BODIES[id]);
const stageFor = (cv, id) => { if (!file(id)) return createStage(cv, id); const s = models.createGlbStage(cv, { solve, kitOf, ROUTE }); s.setWho(models.modelReady(file(id))); return s };

/* ---------- the figure ---------- */
export async function createFigure({ files = {}, reduced = false, flat = false, onWake = null, who = 'mack' } = {}) {
  let person = PEOPLE[who] ? who : 'mack', glide = 0, drawnFrom = null, on = null;      // on: who the stage is really drawing
  const library = new Map([...(files.strength?.moves || []), ...(files.engineMoves?.moves || [])].map(m => [m.id, m]));
  for (const [id, make] of Object.entries(OWN)) if (!library.has(id)) { const m = make(library); if (m) library.set(id, m); }
  const find = id => { const key = SAME[id] || BORROW[id] || id; return library.get(library.has(id) ? id : key) || null };
  const canvas = () => { const c = document.createElement('canvas'); c.style.cssText = 'display:none;width:100%;height:100%'; c.setAttribute('role', 'img'); c.addEventListener('webglcontextlost', onLost); c.addEventListener('webglcontextrestored', onBack); return c };
  const onLost = e => { e.preventDefault(); if (e.target === cv) { stage?.destroy?.(); stage = null; lost = true; dirty = true } }, onBack = e => { if (e.target === cv && !dead) { lost = false; begin() } };
  let cv = null, svg = null, el = null, stage = null, lost = false, broken = flat, tries = 0, dead = false, ro = null;
  let move = null, id = null, colours = null, effort = .5, start = null, from = 0, last = -1e9, real = 0, late = 0, scale = 1, held = -1, times = [], dirty = false, W = 0, H = 0, shown = '', cost = 0, drawn = 0;

  /* sculpted people and model files are drawn in different ways, so going from one to the other takes a fresh canvas. Only one is ever kept: a phone has little room */
  function retire() { const old = cv; stage?.destroy?.(); stage = null; cv = null; shown = ''; lost = false; if (!old) return; old.removeEventListener('webglcontextlost', onLost); old.removeEventListener('webglcontextrestored', onBack); old.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); old.remove() }
  function begin() { if (broken || dead || stage || !isReady(person)) return; if (cv && drawnFrom !== !!file(person)) retire(); drawnFrom = !!file(person); try { cv ||= canvas(); if (el && cv.parentNode !== el) el.append(cv); stage = stageFor(cv, person); on = person; if (!stage) broken = true; else if (move) { stage.setMove(solid(move)); stage.look(viewOf(move), colours) } } catch (e) { stage = null; if (!cv.getContext('webgl2')?.isContextLost()) { broken = true; console.warn('The figure is drawn flat:', e.message) } } dirty = true; onWake?.() }
  /* whoever was asked for last goes on the stage, still turned the way the last one was left */
  function adopt() { const again = () => { if (move) colours = coloursFor(css(colours.back), person) };
    if (!stage) { again(); return begin() }
    if (drawnFrom !== !!file(person)) { const { spin } = stage; retire(); again(); begin(); if (stage) { Object.assign(stage.spin, spin); stage.turned() } return }
    stage.setWho(file(person) ? models.modelReady(file(person)) : person); on = person; if (move) { again(); stage.look(viewOf(move), colours) } dirty = true; onWake?.() }
  function measure() { if (!el) return; W = el.clientWidth; H = el.clientHeight; dirty = true }
  function swap(kind) { if (shown === kind) return; shown = kind; if (cv) cv.style.display = kind === 'solid' ? 'block' : 'none'; if (svg) svg.style.display = kind === 'flat' ? 'block' : 'none' }
  function drawFlat(t) { if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', VIEW); svg.setAttribute('preserveAspectRatio', 'xMidYMax meet'); svg.setAttribute('role', 'img'); svg.style.cssText = 'display:none;width:100%;height:100%' } if (svg.parentNode !== el) el.append(svg);
    const C = colours; svg.style.color = C.ink; svg.style.setProperty('--halo', css(C.back)); svg.style.setProperty('--far', css(lerp(C.back, hex(C.ink), .45))); svg.style.setProperty('--belt', C.belt); svg.setAttribute('aria-label', label()); svg.innerHTML = drawMove(move, t); swap('flat') }
  const label = () => `${move.name}: how it goes`;
  function drawSolid(t, life) { const dpr = Math.min(globalThis.devicePixelRatio || 1, 2), k = Math.min(dpr, Math.sqrt(MAXPX / (W * H))) * scale, w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k)); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h } cv.setAttribute('aria-label', label()); stage.draw(solid(move), t, effort, life, w, h, H); swap('solid') }
  function paint(t, life) { if (!move || !el || W < 2 || H < 2) return; const t0 = performance.now(); if (stage && stage.gl.isContextLost()) { stage.destroy?.(); stage = null; lost = true } if (stage) drawSolid(t, life); else drawFlat(t); const ms = performance.now() - t0; cost = cost ? mix(cost, ms, .1) : ms; drawn++; dirty = false }

  const api = {
    /** Settles once he has been sculpted. Until then, and if it can't be done, the flat drawing stands in. */
    ready: null,
    has: moveId => !!find(moveId),
    /** The id of the drawing this move borrows, or null if the drawing is its own. Say so on screen, as core/app-bare does. */
    borrowed: moveId => !library.has(moveId) && BORROW[moveId] && find(moveId) ? BORROW[moveId] : null,
    /** The drawing itself, for its name, its cues and the seconds one rep takes. */
    move: moveId => find(moveId),
    mount(target) { if (dead || !target) return api; el = target; if (cv) el.append(cv); if (svg) el.append(svg); ro?.disconnect(); if (globalThis.ResizeObserver) { ro = new ResizeObserver(measure); ro.observe(el) } measure(); return api },
    show(moveId, opt = {}) { const m = find(moveId); if (dead || !m) { api.hide(); return false } const changed = m !== move, going = !changed && moveId === id && !opt.again; id = moveId; move = m; colours = coloursFor(opt.back, person); if (changed) { glide = 0; if (stage) Object.assign(stage.spin, { yaw: 0, pit: 0, zoom: 1 }) } effort = clamp(opt.effort > 1 ? opt.effort / 10 : opt.effort ?? .5); last = -1e9; held = -1; times = reduced ? keyTimes(m) : []; if (!going) { start = null; from = opt.from || 0 }      // only the wall's colour changed: he carries on with the rep he is in
      /* a phone that took the context away while the app was in the background doesn't always hand it back: ask for a new one, a few times at most */
      if (lost && !stage && tries < 3) { tries++; const old = cv; cv = null; old?.remove(); lost = false; shown = '' }
      if (!stage) begin(); else { if (changed) stage.setMove(solid(m)); stage.look(viewOf(m), colours) } measure(); return true },
    hide() { move = null; id = null; shown = 'none'; if (cv) cv.style.display = 'none'; if (svg) { svg.style.display = 'none'; svg.innerHTML = '' } },
    /** Call on every animation frame while he is on screen. Draws at most 30 times a second. True if it wants another call. */
    frame(now) { if (dead || !move || !el) return false; if (start === null) start = now - from * 1000; const u = Math.max(0, now - start) / 1000;
      if (reduced) { const i = Math.floor(u / HOLD) % times.length; if (i !== held || dirty) { held = i; paint(times[i], 0) } return true }
      const gap = now - last; if (glide && stage) { stage.spin.yaw += glide * Math.min(50, Math.max(0, gap)); glide *= .9; if (Math.abs(glide) < 2e-5) glide = 0; stage.turned(); }
      if (gap >= 0 && gap < STEP - 4 && !dirty) return true;
      /* if real frames keep arriving late, draw fewer pixels rather than lose the rhythm */
      const clock = performance.now(), lag = clock - real; if (gap > STEP * 1.7 && gap < 250 && lag > STEP * 1.7 && lag < 250) late++; else late = Math.max(0, late - .25); if (late > 15 && scale > .6) { scale = Math.max(.6, scale * .84); late = 0 }
      real = clock; last = now; paint(u, u); return true },
    /** Draw one exact moment of the move now, for tests and stills. */
    still(seconds) { if (move) paint(seconds, 0); return api },
    /** Head and shoulders, for the little pictures of everyone (portraits.html). Standing still, turned this far round. */
    portrait(yaw = .9, r = 15, lift = 0) { if (!stage || !move) return api; const p = poseOf(move, 0).head, c = stage.camera(); c.view = [yaw, .06]; c.on = [[p[0] + 1, p[1] - 1.5 + lift, p[2]], r]; Object.assign(stage.spin, { yaw: 0, pit: 0, zoom: 1 }); c.asp = 0; paint(0, 0); c.on = null; c.asp = 0; return api },
    /** True when what is on screen is out of date: he has just been sculpted, or the phone has given the graphics back */
    stale: () => !!move && dirty,
    /** Carry on from this many seconds into the move */
    seek(seconds) { from = seconds; start = null; return api },
    resize: measure,
    /** Turn him by hand: how far round and how far up, in radians, and how many times nearer. He stays as he was left until the move changes. */
    turn(round = 0, up = 0, nearer = 1) { if (!stage || !move) return false; const s = stage.spin, [, base] = viewOf(move); glide = 0; s.yaw += round; s.pit = clamp(base + s.pit + up, .02, 1.35) - base; s.zoom = clamp(s.zoom * nearer, 1, 3); stage.turned(); dirty = true; onWake?.(); return true },
    /** Let go while still turning: he carries on and slows down. radians a millisecond */
    fling(speed) { if (!reduced) { glide = clamp(speed, -.012, .012); onWake?.() } },
    /** Face him 'front', 'side' or 'back' to the screen, or null for the way this move is best seen */
    face(way) { if (!stage || !move) return false; const [yaw] = viewOf(move), at = { front: PI / 2 - .12, side: 0, back: -PI / 2 + .12 }[way]; glide = 0; Object.assign(stage.spin, { yaw: at === undefined ? 0 : at - yaw, pit: 0, zoom: 1 }); stage.turned(); dirty = true; onWake?.(); return true },
    spin: () => stage ? { ...stage.spin } : null,
    /** Someone else shows the moves. Carved the first time, about a second on a phone. Whoever was there stays until then. */
    async who(next) { if (!PEOPLE[next] || next === person || broken) return person; person = next;
      try { await prepare(next) } catch (e) { console.warn(`${PEOPLE[next].name} can't show the moves:`, e.message); if (person !== next) return person;
        const back = person = on && isReady(on) ? on : 'mack'; await prepare(back).catch(() => 0); if (!dead && person === back) adopt(); return person }
      if (!dead && person === next) adopt(); return person },
    get person() { return person },
    stats: () => ({ kind: shown, move: id, cpuMs: cost, width: cv?.width || 0, height: cv?.height || 0, scale, drawn, ...(file(person) ? { sculptMs: models?.modelReady(file(person))?.ms || 0, slices: 0, triangles: models?.modelReady(file(person))?.triangles || 0 } : { sculptMs: (CACHE?.ms || 0) + (BODIES[person]?.ms || 0), slices: (CACHE?.slices || 0) + (BODIES[person]?.slices || 0), triangles: CACHE && BODIES[person] ? (BODIES[person].n + CACHE.hand.n * 2) / 3 : 0 }) }),
    get canvas() { return cv },
    /** The stage itself, for checks */
    get stage() { return stage },
    /** Who the stage is really drawing, for checks */
    get on() { return stage ? on : null },
    destroy() { if (dead) return; api.hide(); dead = true; ro?.disconnect(); retire(); svg?.remove(); svg = el = null }
  };
  const first = id => prepare(id).then(() => { begin(); return api }, e => { if (person !== id) return api;      // someone else has been asked for since, and who() is seeing to it
    if (!file(id)) { broken = true; return api } console.warn(`${PEOPLE[id].name} can't show the moves:`, e.message); person = 'mack'; return first('mack') });
  api.ready = broken ? Promise.resolve(api) : first(person);
  return api;
}
