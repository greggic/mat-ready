/* Draws a move from either half of the library as SVG text. The two files share one figure but not one way of moving it
   (the strength file has its own time for each step and frames he passes straight through), so each half keeps its own
   drawing code here, copied from its demo page: moves-strength.demo.html and moves-engine.demo.html.

   drawMove(move, seconds)   move is an entry from moves-strength.json or moves-engine.json
   The page sets three colours: --far (the far side), --belt (belt and weights), --halo (the page behind him).          */

export const VIEW = '20 -22 200 184';
const FLOOR = 157, r1 = n => +n.toFixed(1), mod = (a, n) => ((a % n) + n) % n;
const line = (p, w, c) => `<path d="M${p.map(r1).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x, y, r, c) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${c}"/>`;
const colour = { far: 'var(--far)', belt: 'var(--belt)', body: 'currentColor' };
const ends = q => ({ ax: q.A[2], ay: q.A[3], bx: q.B[2], by: q.B[3], fx: q.L[2], fy: q.L[3], gx: q.R[2], gy: q.R[3] });

/* ---------- the strength half ---------- */
const strength = (() => {
  const ik = (ax, ay, bx, by, u, l, sg, st) => {
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1, e = st ? u + l - .5 : Math.max(Math.abs(u - l) + .1, Math.min(d, u + l - .5));
    const X = dx / d, Y = dy / d, a = (u * u - l * l + e * e) / 2 / e, h = Math.sqrt(Math.max(0, u * u - a * a));
    return [ax + X * a + Y * h * sg, ay + Y * a - X * h * sg, ax + X * e, ay + Y * e];
  };
  const at = (m, t) => {
    const n = m.k.length, T = m.t || m.k.map(() => m.s / n);
    let u = mod(t, m.s), i = 0;
    while (i < n - 1 && u >= T[i]) { u -= T[i]; i++; }
    const f = Math.min(1, u / T[i]), j = (i + 1) % n;
    if (m.lin) return [[i, 1 - f], [j, f]];
    const e = f * f * (3 - 2 * f), w = [[i, 1 - e], [j, e]];
    const pass = (q, c) => { if (!m.flow?.includes(q)) return; const p = mod(q - 1, n), v = c * T[i] / (T[p] + T[q]); w.push([(q + 1) % n, v], [p, -v]); };
    pass(i, f * (1 - f) * (1 - f)); pass(j, -f * f * (1 - f));
    return w;
  };
  const mix = (ks, w) => ks[0].map((v, x) => typeof v === 'string' ? v : w.reduce((a, [i, c]) => a + ks[i][x] * c, 0));
  function solve(m, t) {
    const w = at(m, t), [hx, hy, ta, fx, fy, gx, gy, ax, ay, bx, by] = mix(m.k, w), r = ta * Math.PI / 180, sx = hx + 44 * Math.cos(r), sy = hy - 44 * Math.sin(r);
    const L = ik(hx, hy, fx, fy, 30, 30, 1, m.sla), R = ik(hx, hy, gx, gy, 30, 30, 1, m.slb);
    const A = ik(sx, sy, ax, ay, 23, 23, m.ea || -1, m.sa), B = ik(sx, sy, bx, by, ...(m.lb || [23, 23]), m.eb || -1, m.sb && !m.lb);
    const hd = [sx + 17 * Math.cos(r), sy - 17 * Math.sin(r)];
    A[1] = Math.min(A[1], 151.5); B[1] = Math.min(B[1], 151.5);
    if (hd[1] > 146) { const o = Math.max(-16, 146 - sy); hd[1] = sy + o; hd[0] = sx + Math.sign(Math.cos(r)) * Math.sqrt(289 - o * o); }
    return { w, r, h: [hx, hy], s: [sx, sy], L, R, A, B, hd };
  }
  const toe = (m, P) => {
    if (m.face) return null;
    const dx = P[2] - P[0], dy = P[3] - P[1], d = Math.hypot(dx, dy) || 1;
    if (Math.abs(P[3] - 150) < 2.5 && dy / d > .45) return [P[2] + 8, Math.max(P[3], 150) + 1.5];
    return [P[2] + dy / d * 9, Math.min(P[3] - dx / d * 9, FLOOR - 5)];
  };
  const shape = (z, q) => {
    const n = ends(q), v = (z.k ? mix(z.k, q.w) : z.v).map(x => typeof x === 'string' ? n[x] : x), c = colour[z.c];
    return z.t === 'line' ? line(v, z.w, c) : z.f ? dot(v[0], v[1], v[2], c) : `<circle cx="${r1(v[0])}" cy="${r1(v[1])}" r="${r1(v[2])}" fill="none" stroke="${c}" stroke-width="${z.w}"/>`;
  };
  const centre = (o, P) => {
    const [ex, ey, x, y] = P, d = Math.hypot(x - ex, y - ey) || 1, X = (x - ex) / d, Y = (y - ey) / d, g = o.r + 4;
    return o.type === 'kb' ? [x, y + g] : o.type === 'kb-up' ? [x, y - g] : o.type === 'kb-swing' ? [x + X * g, y + Y * g] : o.type === 'kb-rest' ? [x - X * (o.r + 1), y - Y * (o.r + 1)] : [x, y];
  };
  const load = (o, P) => {
    const c = 'var(--belt)', [x, y] = [P[2], P[3]], [cx, cy] = centre(o, P);
    if (o.type === 'wheel') return `<circle cx="${r1(x)}" cy="${r1(y + 2)}" r="${o.r}" fill="none" stroke="${c}" stroke-width="5"/>`;
    if (o.type === 'db') return line([x - 10, y, x + 10, y], 4, c) + line([x - 10, y - o.r + 3, x - 10, y + o.r - 3], 6, c) + line([x + 10, y - o.r + 3, x + 10, y + o.r - 3], 6, c);
    if (o.type === 'db-end') return dot(x, y, o.r, c) + dot(x, y, 2.2, 'var(--halo)');
    if (o.type === 'kb-rest') return dot(cx, cy, o.r, c) + line([x - 4, y, x + 4, y], 4, c);
    const d = Math.hypot(cx - x, cy - y), X = (cx - x) / d, Y = (cy - y) / d, p = (a, b) => r1(x + X * a - Y * b) + ' ' + r1(y + Y * a + X * b);
    return `<path d="M${p(o.r - 1, -6)}L${p(1, -5)}Q${p(-3, 0)} ${p(1, 5)}L${p(o.r - 1, 6)}" fill="none" stroke="${c}" stroke-width="4" stroke-linejoin="round"/>` + dot(cx, cy, o.r, c);
  };
  return (m, t) => {
    const q = solve(m, t), { h, s, L, R, A, B, hd, r } = q, c = 'currentColor', far = 'var(--far)', halo = 'var(--halo)', sc = m.scene || [];
    const held = (k, P) => (m.loads || []).filter(o => o.hand === k).map(o => load(o, P)).join('');
    const leg = (P, k) => { const e = toe(m, P); return line([...h, ...P], 14, k) + (e ? line([P[2], P[3], ...e], 10, k) : ''); };
    const over = (m.loads || []).some(o => o.hand === 'a' && /rest|end|db/.test(o.type)), px = Math.sin(r) * 11, py = Math.cos(r) * 11, ox = h[0] + 9 * Math.cos(r), oy = h[1] - 9 * Math.sin(r);
    const arm = line([...s, ...A], 15, halo) + line([s[0], s[1], s[0], s[1]], 15, c) + line([...s, ...A], 11, c);
    return line([20, 158, 220, 158], 2, far) + sc.filter(z => !z.front).map(z => shape(z, q)).join('') + line([...s, ...B], 11, far) + held('b', B) + leg(R, far) + line([...h, ...s], 22, c) + leg(L, c)
      + line([ox - px, oy - py, ox + px, oy + py], 5, 'var(--belt)') + dot(hd[0], hd[1], 11, c) + (over ? arm + held('a', A) : held('a', A) + arm) + sc.filter(z => z.front).map(z => shape(z, q)).join('');
  };
})();

/* ---------- the engine, mobility and Pilates half ---------- */
const engine = (() => {
  const ik = (ax, ay, bx, by, l, sg) => {
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1, e = Math.min(d, l * 2 - .5), x = ax + dx / d * e, y = ay + dy / d * e, h = Math.sqrt(l * l - e * e / 4);
    return [(ax + x) / 2 + dy / d * h * sg, (ay + y) / 2 - dx / d * h * sg, x, y];
  };
  const at = (m, t) => { const n = m.k.length, u = mod(t / m.s, 1) * n, i = Math.floor(u) % n; let f = u - Math.floor(u); if (!m.lin) f = f * f * (3 - 2 * f); return [i, (i + 1) % n, f]; };
  const mix = (ks, [i, j, f]) => ks[i].map((v, x) => typeof v === 'string' ? v : v + (ks[j][x] - v) * f);
  function solve(m, t) {
    const w = at(m, t), [hx, hy, ta, fx, fy, gx, gy, ax, ay, bx, by] = mix(m.k, w), r = ta * Math.PI / 180, sx = hx + 44 * Math.cos(r), sy = hy - 44 * Math.sin(r);
    const L = ik(hx, hy, fx, fy, 30, 1), R = ik(hx, hy, gx, gy, 30, m.kneeb ? -1 : 1), A = ik(sx, sy, ax, ay, 23, m.ea || -1), B = ik(sx, sy, bx, by, 23, m.eb || -1);
    const hd = [sx + 17 * Math.cos(r), sy - 17 * Math.sin(r)];
    A[1] = Math.min(A[1], 151); B[1] = Math.min(B[1], 151);
    if (hd[1] > 146) { const o = Math.max(-14, 146 - sy); hd[1] = sy + o; hd[0] = sx + Math.sign(Math.cos(r)) * Math.sqrt(289 - o * o); }
    return { w, r, h: [hx, hy], s: [sx, sy], L, R, A, B, hd };
  }
  function shape(z, q) {
    const n = ends(q), c = colour[z.c], v = z.t === 'path' ? z.v : (z.k ? mix(z.k, q.w) : z.v).map(x => typeof x === 'string' ? n[x] : x);
    const fs = z.f ? `fill="${c}"` : `fill="none" stroke="${c}" stroke-width="${z.w}"`;
    if (z.t === 'line') return line(v, z.w, c);
    if (z.t === 'circle') return `<circle cx="${r1(v[0])}" cy="${r1(v[1])}" r="${r1(v[2])}" ${fs}/>`;
    if (z.t === 'path') return `<path d="${v}" ${fs}/>`;
    if (z.t !== 'loop') return '';
    const [x, y, ex, ey, w] = v, dx = (ex - x) * 4 / 3, dy = (ey - y) * 4 / 3, d = Math.hypot(dx, dy) || 1, px = -dy / d * w, py = dx / d * w;
    return `<path d="M${r1(x)} ${r1(y)}C${r1(x + dx + px)} ${r1(y + dy + py)} ${r1(x + dx - px)} ${r1(y + dy - py)} ${r1(x)} ${r1(y)}" ${fs}/>`;
  }
  const toe = (m, q, P) => m.face ? 0 : m.toes || (Math.abs(P[3] - 150) < 5 && Math.abs(P[2] - q.h[0]) < 34) ? 7 : 0;
  return (m, t) => {
    const q = solve(m, t), { h, s, L, R, A, B, hd, r } = q, c = 'currentColor', far = 'var(--far)', sc = m.scene || [];
    const leg = (P, k) => line([...h, ...P], 14, k) + line([P[2], P[3], P[2] + toe(m, q, P), P[3]], 10, k);
    const px = Math.sin(r) * 11, py = Math.cos(r) * 11, ox = h[0] + 9 * Math.cos(r), oy = h[1] - 9 * Math.sin(r);
    return line([20, 157, 220, 157], 2, far) + sc.filter(z => !z.front).map(z => shape(z, q)).join('') + line([...s, ...B], 11, far) + leg(R, far) + line([...h, ...s], 22, c) + leg(L, c)
      + line([ox - px, oy - py, ox + px, oy + py], 5, 'var(--belt)') + dot(hd[0], hd[1], 11, c) + line([...s, ...A], 11, c) + sc.filter(z => z.front).map(z => shape(z, q)).join('');
  };
})();

/* Strength moves carry a pattern, the others an effort. That is how the two files tell themselves apart. */
export const drawMove = (m, t) => (m.pattern ? strength : engine)(m, t);
/** When each frame of the loop is reached, in seconds. For anyone who has asked for less movement: show these one at a time. */
export const frameTimes = m => { let u = 0; return m.k.map((_, i) => { const t = u; u += m.t ? m.t[i] : m.s / m.k.length; return t + 1e-6; }); };
