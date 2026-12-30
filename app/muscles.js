/* Which muscles a move works, and where each one sits on the figure.
   Every move in the two move files says which muscles do the work (primary) and which help (secondary). The names are theirs.
   A place on the body is measured on the standing sculpture in figure.js: x is forwards, y is up, z is out to the side.
   a and n run down the arm and across it, b and m down the leg and across it. */
const sst = (a, b, v) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
const within = (v, lo, hi, s = 1.4) => sst(lo - s, lo + s, v) * sst(hi + s, hi - s, v);
const patch = (x, y, z, cx, cy, cz, a, b, c) => sst(1.16, .84, Math.hypot((x - cx) / a, (y - cy) / b, (z - cz) / c));

export const MUSCLES = {
  quads: ['Front of thighs', p => p.leg * within(p.b, 5, 27) * sst(-.6, 1.6, p.x)],
  hamstrings: ['Back of thighs', p => p.leg * within(p.b, 8, 28) * sst(.4, -1.8, p.x)],
  glutes: ['Backside', p => sst(-.3, -2.2, p.x) * patch(p.x, p.y, p.z, -5, 66, 7, 9, 9.2, 7.6)],
  'side-glutes': ['Sides of hips', p => within(p.y, 63, 77) * sst(8, 10, p.z) * within(p.x, -4, 4)],
  adductors: ['Inner thighs', p => p.leg * within(p.b, 4, 20) * sst(-.8, -3, p.m)],
  calves: ['Calves', p => p.leg * within(p.b, 32, 46) * sst(.6, -1.2, p.x)],
  shins: ['Shins', p => p.leg * within(p.b, 34, 53) * sst(.4, 1.8, p.x)],
  ankles: ['Ankles and feet', p => p.leg * within(p.b, 53, 70)],
  'hip-flexors': ['Front of hips', p => sst(.6, 2.4, p.x) * within(p.y, 55, 73) * within(p.z, 3, 17)],
  abs: ['Stomach', p => p.torso * sst(.8, 2.6, p.x) * patch(p.x, p.y, p.z, 6, 84.5, 0, 10, 13.5, 8.2)],
  obliques: ['Waist', p => p.torso * within(p.y, 74, 92) * sst(6.4, 8, p.z) * within(p.x, -3.5, 6)],
  'lower-back': ['Lower back', p => p.torso * sst(-1.6, -3.4, p.x) * patch(p.x, p.y, p.z, -7, 79, 3.4, 8, 10, 4.4)],
  'upper-back': ['Upper back', p => p.torso * sst(-1.6, -3.4, p.x) * within(p.y, 88, 111) * sst(1.2, -1.2, p.z - 1 - (p.y - 87) * .42)],
  lats: ['Sides of back', p => p.torso * sst(1.4, -.8, p.x) * within(p.y, 80, 101) * sst(-1.2, 1.2, p.z - 1.6 - (p.y - 80) * .3)],
  'upper-traps': ['Tops of shoulders', p => (1 - p.arm) * within(p.y, 109.5, 118.5) * within(p.z, 2.5, 13) * sst(4, 2, p.x)],
  chest: ['Chest', p => p.torso * sst(1, 3, p.x) * patch(p.x, p.y, p.z, 5, 102.8, 6.6, 8, 6.8, 7.2)],
  serratus: ['Side ribs', p => p.torso * within(p.y, 87, 97) * sst(7, 8.6, p.z) * within(p.x, -1, 6)],
  'front-shoulders': ['Front of shoulders', p => sst(11.5, 13.5, p.z) * within(p.a, -4.5, 9) * sst(.4, 2.2, p.x)],
  'side-shoulders': ['Side of shoulders', p => sst(11.5, 13.5, p.z) * within(p.a, -4.5, 9) * sst(1.4, 3, p.n) * within(p.x, -3.2, 3.2)],
  'rear-shoulders': ['Back of shoulders', p => sst(11.5, 13.5, p.z) * within(p.a, -4.5, 9) * sst(-.4, -2.2, p.x)],
  biceps: ['Front of upper arms', p => p.arm * within(p.a, 8, 21.5) * sst(.2, 1.7, p.x)],
  triceps: ['Back of upper arms', p => p.arm * within(p.a, 5.5, 22) * sst(-.2, -1.7, p.x)],
  forearms: ['Forearms and grip', p => p.arm * within(p.a, 25.5, 43)],
  breathing: ['Breathing muscles', p => p.torso * sst(1, 3, p.x) * within(p.y, 80, 101) * sst(9.5, 7.5, p.z)],
};
export const NAMES = Object.keys(MUSCLES);
const ONE_ARM = new Set(['lats', 'upper-back', 'upper-traps', 'front-shoulders', 'side-shoulders', 'rear-shoulders', 'biceps', 'triceps', 'forearms', 'serratus', 'chest']);

/** What to light for a move: { main: [names], help: [names], side: 0 both arms, 1 his right only, -1 his left only } */
export function worked(move) {
  const known = l => (l || []).filter(n => MUSCLES[n]), main = known(move?.muscles?.primary), help = known(move?.muscles?.secondary).filter(n => !main.includes(n)), one = move?.sides && move.loads?.length === 1 ? move.loads[0] : null;
  return { main, help, side: one ? (one.hand === 'b' ? -1 : 1) : 0 };
}
export const inWords = names => names.map(n => MUSCLES[n][0]);

/** For every point of a body, how far inside each muscle it is, 0 to 255. Done once for each body. points: [{ x, y, z, a, n, b, m, arm, leg }] */
export function mapMuscles(points) {
  const at = NAMES.map(() => new Uint8Array(points.length)), side = new Int8Array(points.length);
  points.forEach((p, i) => { const q = { ...p, z: Math.abs(p.z), torso: (1 - p.arm) * (1 - p.leg) }; side[i] = p.z < 0 ? -1 : 1; NAMES.forEach((name, k) => { at[k][i] = Math.round(MUSCLES[name][1](q) * 255); }); });
  return { at, side, count: points.length };
}
/** Four bytes a point for the graphics: how much it is a main muscle, how much a helping one, and two spare */
export function lightUp(map, { main, help, side }) {
  const out = new Uint8Array(map.count * 4), put = (names, o) => { for (const name of names) { const v = map.at[NAMES.indexOf(name)], one = side && ONE_ARM.has(name); for (let i = 0; i < map.count; i++) if (v[i] > out[i * 4 + o] && (!one || map.side[i] === side)) out[i * 4 + o] = v[i]; } };
  put(main, 0); put(help, 1); return out;
}
