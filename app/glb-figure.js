/* glb-figure.js: someone who shows the moves from a 3D model file (.glb) instead of being sculpted in code.
   Made by a friend of the owner, January 2027, and merged here. figure.js loads it, with the three.js library in vendor/, only when a person in
   people.js has `glb`. It follows the same poses, camera, turning and kit as figure.js. The muscles are never lit here: Form tips shows those.
   What a model needs: one skinned body standing up straight, facing forwards (+z), with the usual Mixamo bone names. Arms down or out both work. */
import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const PI = Math.PI;
const FLOOR = 157;
const FOV_RAD = 0.4; // figure.js uses FOV = 1 / tan(0.2) -> vertical fov = 0.4 rad (22.92 deg)
const FOV = 1 / Math.tan(0.2);
const TALL = 138.7; // how tall a model stands, in the move files' units: the same as everyone in people.js

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const mix = (a, b, f) => a + (b - a) * f;
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);
const nrm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, f) => [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f)];
const mv = (R, v) => [
  R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2],
  R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2],
  R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2],
];
const rz = a => [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
const ID = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/* Bone indices matching figure.js B */
const B = { pelvis: 0, belly: 1, chest: 2, neck: 3, head: 4, side: 5 };
const PER = 10;

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _m0 = new THREE.Matrix4();

function mat3ToQuat(R, out = new THREE.Quaternion()) {
  _m0.set(
    R[0][0], R[1][0], R[2][0], 0,
    R[0][1], R[1][1], R[2][1], 0,
    R[0][2], R[1][2], R[2][2], 0,
    0, 0, 0, 1
  );
  return out.setFromRotationMatrix(_m0);
}

function basisToQuat(x, y, z, out = new THREE.Quaternion()) {
  _m0.set(
    x.x, y.x, z.x, 0,
    x.y, y.y, z.y, 0,
    x.z, y.z, z.z, 0,
    0, 0, 0, 1
  );
  return out.setFromRotationMatrix(_m0);
}

function swingTwistDelta(restDir, restFront, targetDir, targetFront, out = new THREE.Quaternion()) {
  _q0.setFromUnitVectors(restDir, targetDir);
  if (!restFront || !targetFront) return out.copy(_q0);
  _v0.copy(restFront).applyQuaternion(_q0);
  _v0.addScaledVector(targetDir, -_v0.dot(targetDir));
  _v1.copy(targetFront);
  _v1.addScaledVector(targetDir, -_v1.dot(targetDir));
  if (_v0.lengthSq() < 1e-5 || _v1.lengthSq() < 1e-5) return out.copy(_q0);
  _v0.normalize();
  _v1.normalize();
  const c = clamp(_v0.dot(_v1), -1, 1);
  _v2.crossVectors(_v0, _v1);
  const s = _v2.dot(targetDir);
  const angle = Math.atan2(s, c);
  _q1.setFromAxisAngle(targetDir, angle);
  return out.copy(_q1).multiply(_q0);
}

function frameQuat(x, y) {
  const X = x.clone().normalize();
  const Y = y.clone().addScaledVector(X, -y.dot(X)).normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y).normalize();
  return basisToQuat(X, Y, Z);
}

/* Cancel each foot's own rest yaw while keeping its natural ankle-to-toe slope and a flat sole. */
function footDelta(restFootDir, R, sg) {
  const angle = 18 * PI / 180;
  const restLeg = new THREE.Vector3(0, -Math.cos(angle), sg * Math.sin(angle));
  const restLegFront = new THREE.Vector3(1, 0, 0).addScaledVector(restLeg, -restLeg.x).normalize();
  const sourceDown = new THREE.Vector3(...mv(R, restLeg.toArray()));
  const forward = new THREE.Vector3(...mv(R, restLegFront.toArray())).normalize();
  const down = sourceDown.normalize();

  // Standing feet: reduce the procedural 9-degree-plus outward turn to a slight natural turn.
  const planted = clamp((-down.y - .7) / .3);
  if (planted > 0 && forward.x > 0) {
    const yaw = Math.atan2(forward.z, forward.x);
    const next = yaw * (1 - .55 * planted);
    const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw - next);
    forward.applyQuaternion(rot);
  }

  const restForward = new THREE.Vector3(restFootDir.x, 0, restFootDir.z);
  if (restForward.lengthSq() < 1e-8) restForward.set(1, 0, 0);
  restForward.normalize();
  const restUp = new THREE.Vector3(0, 1, 0);
  const targetUp = down.clone().negate();
  const restQ = frameQuat(restForward, restUp);
  const targetQ = frameQuat(forward, targetUp);
  const delta = targetQ.multiply(restQ.invert());

  // Keep flat feet flat. When the foot is pointed (plank, hanging, back foot of a lunge),
  // turn its steep ankle-to-toe line towards the procedural foot direction instead of letting it point backwards.
  if (planted < 1) {
    const rigid = restFootDir.clone().normalize().applyQuaternion(delta);
    const desired = rigid.clone().lerp(forward, 1 - planted);
    if (desired.lengthSq() > 1e-8) {
      const correction = new THREE.Quaternion().setFromUnitVectors(rigid, desired.normalize());
      delta.premultiply(correction);
    }
  }
  return delta;
}

function toBufferGeometry(meshData) {
  const { V, N, I } = meshData;
  const pos = new Float32Array(V.length * 3);
  const norm = new Float32Array(N.length * 3);
  for (let i = 0; i < V.length; i++) {
    pos[i * 3] = V[i][0]; pos[i * 3 + 1] = V[i][1]; pos[i * 3 + 2] = V[i][2];
    norm[i * 3] = N[i][0]; norm[i * 3 + 1] = N[i][1]; norm[i * 3 + 2] = N[i][2];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  g.setIndex(I);
  return g;
}

function toThreeColor(c) {
  if (typeof c === 'string') return new THREE.Color(c);
  if (Array.isArray(c)) return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  return new THREE.Color(0x282c34);
}

/* ---------- the model files, each read once ---------- */
const ASKED = new Map(), MODELS = new Map();
const loader = new GLTFLoader();
const NEED = ['Hips', 'Spine2', 'Neck', 'Head', ...['Left', 'Right'].flatMap(s => ['Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot'].map(b => s + b))];
const MAIN = /^(hips|spine\d?|neck|head|(left|right)(shoulder|arm|forearm|hand|upleg|leg|foot|toebase))$/;
const WAYS = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => [x, y, z]))).filter(w => w.some(Boolean));
const boneKey = name => String(name || '').replace(/[^a-zA-Z0-9]/g, '').replace(/^mixamorig\d*/i, '').toLowerCase();

/** Reads a model file. Fails, saying why, if it can't be used. A failure is forgotten, so it can be asked for again. */
export function loadModel(url) {
  const abs = new URL(url, import.meta.url).href;
  if (!ASKED.has(abs)) {
    const t0 = performance.now();
    ASKED.set(abs, loader.loadAsync(abs).then(gltf => {
      const scene = gltf.scene, bones = new Set(), skinned = [];
      scene.traverse(o => { if (o.isBone) bones.add(boneKey(o.userData?.name || o.name)); if (o.isSkinnedMesh) skinned.push(o); });
      const gone = NEED.filter(n => !bones.has(n.toLowerCase()));
      if (!skinned.length || gone.length) throw new Error(`the model ${skinned.length ? `has no ${gone.join(', ')}` : 'has no body on bones'}`);
      scene.updateMatrixWorld(true);
      for (const mesh of skinned) cleanSkinWeights(mesh);
      const box = new THREE.Box3().setFromObject(scene, true);
      let triangles = 0;
      scene.traverse(o => { if (o.isMesh) triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
      const model = { scene, scale: TALL / (box.max.y - box.min.y), low: box.min.y, triangles: Math.round(triangles), ms: performance.now() - t0 };
      MODELS.set(abs, model);
      return model;
    }).catch(e => { ASKED.delete(abs); throw e; }));
  }
  return ASKED.get(abs);
}
/** The model, if it has been read */
export const modelReady = url => MODELS.get(new URL(url, import.meta.url).href) || null;

/* The bones are copied for each figure. Without that, a second workout would take the last pose of the first one as the way he stands. */
function copyOf(scene) {
  const out = scene.clone(true), pair = new Map();
  (function walk(a, b) { pair.set(a, b); a.children.forEach((c, i) => walk(c, b.children[i])); })(scene, out);
  for (const [a, b] of pair) if (a.isSkinnedMesh) b.bind(new THREE.Skeleton(a.skeleton.bones.map(x => pair.get(x)), a.skeleton.boneInverses.map(m => m.clone())), a.bindMatrix.clone());
  return out;
}

/* ---------- Remove skin weights that bleed between arms, legs and torso ---------- */
function classifySkinBones(bones) {
  const cache = new Map();
  const classify = bone => {
    if (!bone) return { group: 'torso', lowerArm: false, hips: true, side: '' };
    if (cache.has(bone)) return cache.get(bone);
    let result = null;
    for (const raw of [bone.userData?.name, bone.name]) {
      const n = String(raw || '').replace(/[^a-zA-Z0-9]/g, '').replace(/^mixamorig\d*/i, '').toLowerCase();
      const side = n.startsWith('left') ? 'left' : n.startsWith('right') ? 'right' : '';
      const part = side ? n.slice(side.length) : n;
      if (/^(shoulder|arm|forearm|hand)/.test(part)) {
        result = { group: 'arm', lowerArm: /^(forearm|hand)/.test(part), side };
      } else if (/^(upleg|leg|foot|toe)/.test(part)) {
        result = { group: 'leg', lowerArm: false, side };
      } else if (/^(hips|pelvis|spine|neck|head)/.test(part)) {
        result = { group: 'torso', lowerArm: false, hips: /^(hips|pelvis)/.test(part), spine: /^spine$/.test(part), side: '' };
      }
      if (result) break;
    }
    if (!result) result = bone.parent ? classify(bone.parent) : { group: 'torso', lowerArm: false, hips: true, side: '' };
    cache.set(bone, result);
    return result;
  };
  return bones.map(classify);
}

/** Arms-down auto-rigs can join hands and thighs. Clean the loaded mesh only; the GLB file is unchanged. */
export function cleanSkinWeights(mesh) {
  const g = mesh.geometry;
  if (g.userData.skinClean) return g.userData.skinClean;
  const joints = g.attributes.skinIndex, weights = g.attributes.skinWeight;
  if (!joints || !weights || !mesh.skeleton) return null;
  const bones = mesh.skeleton.bones, cls = classifySkinBones(bones);
  const unknown = { group: 'torso', lowerArm: false, hips: true, side: '' };
  const C = j => cls[j] || unknown;

  // Extra influence sets are uncommon, but support them too.
  const sets = [[joints, weights]];
  for (let n = 1; g.attributes['skinIndex' + n] && g.attributes['skinWeight' + n]; n++) sets.push([g.attributes['skinIndex' + n], g.attributes['skinWeight' + n]]);

  mesh.updateMatrixWorld(true);
  const pos = g.attributes.position;
  const upperArms = bones.filter((b, i) => {
    const n = String(b.userData?.name || b.name).replace(/[^a-zA-Z0-9]/g, '').replace(/^mixamorig\d*/i, '').toLowerCase();
    return /^(left|right)?arm$/.test(n);
  }).map(b => ({ bone: b, at: b.getWorldPosition(new THREE.Vector3()), c: cls[bones.indexOf(b)] }));
  const hips = bones.find((_, i) => cls[i].hips);
  const hipAt = hips ? hips.getWorldPosition(new THREE.Vector3()) : null;
  const world = new THREE.Vector3();

  // Shoulder and upper-arm weights belong on the upper torso. They do not belong near the waist or hips.
  function nearShoulder(i, arm) {
    if (!pos) return true;
    world.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    const upper = upperArms.filter(a => !arm.side || a.c.side === arm.side);
    if (!upper.length) return false;
    return upper.some(a => {
      const elbow = a.bone.children.find(c => /forearm/i.test(c.name));
      const reach = elbow ? a.at.distanceTo(elbow.getWorldPosition(new THREE.Vector3())) : (hipAt ? a.at.distanceTo(hipAt) * .6 : 0);
      return world.distanceTo(a.at) <= reach * 1.35;
    });
  }

  let cleaned = 0, zeroBefore = 0, zeroAfter = 0;
  const byGroup = { leg: 0, torso: 0, arm: 0 };
  const dominant = new Int32Array(weights.count);
  for (let i = 0; i < weights.count; i++) {
    const inf = [];
    for (const [J, W] of sets) for (let k = 0; k < W.itemSize; k++) {
      const j = J.getComponent(i, k), raw = W.getComponent(i, k);
      inf.push({ J, W, k, j, w: Number.isFinite(raw) && raw > 0 ? raw : 0 });
    }
    let top = inf[0];
    const merged = new Map();
    for (const f of inf) merged.set(f.j, (merged.get(f.j) || 0) + f.w);
    let topJ = top.j, topW = -1;
    for (const [j, w] of merged) if (w > topW) { topJ = j; topW = w; }
    const originalSum = inf.reduce((a, f) => a + f.w, 0);
    if (originalSum <= 1e-8) zeroBefore++;

    // Choose the dominant limb from summed weights, so a split set of thigh weights still counts as a thigh.
    const sums = new Map();
    for (const f of inf) {
      const c = C(f.j), key = c.group + ':' + (c.group === 'torso' ? '' : c.side);
      sums.set(key, (sums.get(key) || 0) + f.w);
    }
    let mainKey = '', mainW = -1;
    for (const [key, w] of sums) if (w > mainW) { mainKey = key; mainW = w; }
    let dom = inf.filter(f => {
      const c = C(f.j);
      return c.group + ':' + (c.group === 'torso' ? '' : c.side) === mainKey;
    }).sort((a, b) => merged.get(b.j) - merged.get(a.j))[0];
    if (!dom) dom = top;
    const dc = C(dom.j);
    dominant[i] = dom.j;

    const touchesTorso = inf.some(f => f.w > 0 && C(f.j).group === 'torso');
    let removed = false;
    for (const f of inf) {
      if (f.w <= 0) continue;
      const c = C(f.j);
      let drop = false;
      if (dc.group === 'leg') {
        drop = c.group === 'arm';
      } else if (dc.group === 'torso') {
        drop = c.group === 'arm' && (c.lowerArm || !nearShoulder(i, c));
      } else if (dc.group === 'arm') {
        if (dc.lowerArm) drop = c.group === 'leg' || c.group === 'torso';
        else drop = c.group === 'leg' || (c.group === 'torso' && (c.hips || c.spine))
          || (c.group === 'arm' && c.lowerArm && touchesTorso);
        if (c.group === 'arm' && c.side && dc.side && c.side !== dc.side) drop = true;
      }
      if (drop) { f.w = 0; removed = true; }
    }
    let sum = inf.reduce((a, f) => a + f.w, 0);
    if (removed || originalSum <= 1e-8 || Math.abs(sum - 1) > .002) {
      if (sum <= 1e-8) {
        const fallback = originalSum > 1e-8 ? dom.j : (topW > 0 ? topJ : Math.max(0, bones.indexOf(hips)));
        inf.forEach((f, n) => { f.w = n === 0 ? 1 : 0; });
        inf[0].J.setComponent(i, inf[0].k, fallback);
        sum = 1;
      }
      for (const f of inf) f.W.setComponent(i, f.k, f.w / sum);
    }
    if (removed) { cleaned++; byGroup[dc.group]++; }
    const after = inf.reduce((a, f) => a + f.W.getComponent(i, f.k), 0);
    if (!(after > 0)) zeroAfter++;
  }

  /* Some generated meshes physically fuse the hand to the thigh. Those bridging triangles still stretch
     after the weights are cleaned, so remove only triangles between a forearm/hand and the legs or lower body. */
  let removedTriangles = 0;
  if (pos) {
    const index = g.index;
    const count = index ? index.count : pos.count;
    const at = n => index ? index.getX(n) : n;
    const bridge = (a, b) => {
      const A = C(dominant[a]), B = C(dominant[b]);
      if (A.group === 'arm' && B.group === 'arm') return !!A.side && !!B.side && A.side !== B.side;
      const arm = A.group === 'arm' ? A : B.group === 'arm' ? B : null;
      if (!arm) return false;
      const body = arm === A ? B : A;
            if (body.group === 'leg') return true;
      if (body.group === 'torso') {
        const bi = arm === A ? b : a;
        if (body.hips || body.spine) return true;
        return arm.lowerArm && !nearShoulder(bi, arm);
      }
      return false;
    };
    const kept = [], cut = [], remap = new Map();
    for (let t = 0; t + 2 < count; t += 3) {
      const a = at(t), b = at(t + 1), c = at(t + 2);
      remap.set(t, kept.length);
      if (bridge(a, b) || bridge(b, c) || bridge(c, a)) { removedTriangles++; cut.push(a, b, c); continue; }
      kept.push(a, b, c);
    }
    remap.set(count, kept.length);
    if (removedTriangles) {
      const groups = g.groups.map(gr => {
        const start = remap.get(Math.max(0, Math.min(count, gr.start))) ?? kept.length;
        const end = remap.get(Math.max(0, Math.min(count, gr.start + gr.count))) ?? kept.length;
        return { ...gr, start, count: end - start };
      });
      g.setIndex(kept);
      g.clearGroups();
      for (const gr of groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
      mendCuts(mesh, kept, cut);
    }
  }
  for (const [J, W] of sets) { J.needsUpdate = true; W.needsUpdate = true; }
  const report = { vertices: weights.count, cleaned, byGroup, removedTriangles, zeroBefore, zeroAfter };
  g.userData.skinClean = report;
  return report;
}

/* ---------- Close the holes left where a hand was cut free of a thigh ---------- */
/** Each hole gets a curved patch: it follows the surface round its edge, bends with the same bones, and takes its colour from the skin there. */
function mendCuts(mesh, kept, cut) {
  const g = mesh.geometry, { position: P, normal: N, uv: UV, skinIndex: J, skinWeight: W } = g.attributes, src = [mesh.material].flat()[0];
  if (!N || !J || !W) return;
  const ids = new Map(), same = [], of = new Int32Array(P.count), v3 = (A, i) => [A.getX(i), A.getY(i), A.getZ(i)];      // points that sit in the same place are one point here
  g.computeBoundingSphere();
  const grain = 1e5 / g.boundingSphere.radius;
  for (let i = 0; i < P.count; i++) { const key = v3(P, i).map(x => Math.round(x * grain)).join(); if (!ids.has(key)) { ids.set(key, same.length); same.push([]); } of[i] = ids.get(key); same[of[i]].push(i); }
  const edges = (list, f) => { for (let t = 0; t < list.length; t += 3) for (let k = 0; k < 3; k++) { const a = of[list[t + k]], b = of[list[t + (k + 1) % 3]]; if (a !== b) f(a, b, a * same.length + b); } };
  const has = new Set(), next = new Map();
  edges(kept, (a, b, key) => has.add(key));
  edges(cut, (a, b) => { if (has.has(b * same.length + a) && !has.has(a * same.length + b)) (next.get(a) || next.set(a, new Set()).get(a)).add(b); });      // the edge of the hole, going the way the patch goes round
  const loops = [];
  for (const start of next.keys()) while (next.get(start)?.size) {
    const loop = [start];
    for (let at = start; next.get(at)?.size;) { const [to] = next.get(at); next.get(at).delete(to); if (to === start) break; loop.push(to); at = to; }
    if (loop.length > 2) loops.push(loop);
  }
  if (!loops.length) return;

  // The way each point on the edge faces, without the triangles that went
  const face = same.map(() => null), edge = new Set(loops.flat());
  const facing = (a, b, c) => { const n = cross(sub(b, a), sub(c, a)); return n; };
  for (let t = 0; t < kept.length; t += 3) { const tri = [0, 1, 2].map(k => of[kept[t + k]]); if (!tri.some(q => edge.has(q))) continue; const n = facing(...tri.map(q => v3(P, same[q][0]))); for (const q of tri) if (edge.has(q)) face[q] = add(face[q] || [0, 0, 0], n); }
  const colour = skinReader(src, UV), pos = [], nor = [], col = [], si = [], sw = [], idx = [], RINGS = 5;
  let rough = 0, seen = 0;
  for (const loop of loops) {
    const n = loop.length, at = loop.map(q => v3(P, same[q][0])), out = loop.map(q => nrm(face[q] || v3(N, same[q][0]))), mid = at.reduce((s, q) => add(s, q, 1 / n), [0, 0, 0]), base = pos.length / 3;
    const tint = loop.map(q => colour(same[q])), plain = [0, 1, 2].map(k => tint.map(c => c[k]).sort((a, b) => a - b)[n >> 1]), even = tint.map(c => (Math.hypot(...c.map((x, k) => x - plain[k])) > 0.16 ? plain : c));      // a strap or a shadow on the edge is not skin
    tint.forEach(c => { rough += c[3]; seen++; });
    const put = (q, k) => {                                              // k: the edge point this is, or -1 inside the patch
      const w = at.map((a, i) => (k < 0 ? 1 / (1e-9 + len(sub(q, a)) ** 2) : +(i === k))), all = w.reduce((a, b) => a + b), mix3 = list => list.reduce((s, c, i) => add(s, c, w[i] / all), [0, 0, 0]);
      const bulge = at.reduce((s, a, i) => add(s, out[i], dot(sub(a, q), out[i]) * 0.5 * w[i] / all), [0, 0, 0]), bones = new Map();
      loop.forEach((o, i) => { for (let b = 0; b < 4; b++) { const j = J.getComponent(same[o][0], b), x = W.getComponent(same[o][0], b) * w[i] / all; if (x > 0) bones.set(j, (bones.get(j) || 0) + x); } });
      const four = [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4), held = four.reduce((s, b) => s + b[1], 0) || 1;
      pos.push(...(k < 0 ? add(q, bulge) : q)); col.push(...mix3(even)); nor.push(0, 0, 0);
      for (let b = 0; b < 4; b++) { si.push(four[b]?.[0] || 0); sw.push((four[b]?.[1] || 0) / held); }
    };
    for (let r = 0; r < RINGS; r++) for (let i = 0; i < n; i++) put(lerp(at[i], mid, r / RINGS), r ? -1 : i);
    put(mid, -1);
    for (let r = 0; r < RINGS; r++) for (let i = 0; i < n; i++) { const a = base + r * n + i, b = base + r * n + (i + 1) % n; if (r === RINGS - 1) idx.push(a, b, base + RINGS * n); else idx.push(a, b, b + n, a, b + n, a + n); }
    // Both sides of the join share one way of facing, so no line shows along it
    const pt = i => pos.slice(i * 3, i * 3 + 3), add3 = (i, q) => q.forEach((x, k) => { nor[i * 3 + k] += x; });
    for (let t = idx.length - 3 * n * (2 * RINGS - 1); t < idx.length; t += 3) { const tri = idx.slice(t, t + 3), f = facing(...tri.map(pt)); tri.forEach(i => add3(i, f)); }
    loop.forEach((q, i) => { add3(base + i, face[q] || [0, 0, 0]); const f = nrm(nor.slice((base + i) * 3, (base + i) * 3 + 3)); for (const o of same[q]) N.setXYZ(o, ...f); });
    for (let i = base; i < pos.length / 3; i++) { const f = nrm(nor.slice(i * 3, i * 3 + 3)); f.forEach((x, k) => { nor[i * 3 + k] = x; }); }
  }
  N.needsUpdate = true;
  const patch = new THREE.BufferGeometry(), set = (name, list, size) => patch.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  set('position', pos, 3); set('normal', nor, 3); set('color', col, 3); set('skinWeight', sw, 4); patch.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); patch.setIndex(idx);
  const mend = new THREE.SkinnedMesh(patch, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough / seen, metalness: 0, side: THREE.DoubleSide }));
  mend.name = 'Mend';
  mend.position.copy(mesh.position); mend.quaternion.copy(mesh.quaternion); mend.scale.copy(mesh.scale);
  mesh.parent.add(mend);
  mend.updateMatrixWorld(true);
  mend.bind(mesh.skeleton, mesh.bindMatrix);
}
/** Reads the colour, and how rough it is, of the model's own picture at a point */
function skinReader(mat, UV) {
  const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), tint = mat.color || new THREE.Color(1, 1, 1), q = new THREE.Color();
  c.width = c.height = 1;
  const look = (tex, i) => {
    if (!tex?.image || !UV) return null;
    const { width: w, height: h } = tex.image, u = UV.getX(i) - Math.floor(UV.getX(i)), v = UV.getY(i) - Math.floor(UV.getY(i)), s = Math.max(2, w / 256);
    x.drawImage(tex.image, clamp(u * w - s / 2, 0, w - s), clamp((tex.flipY ? 1 - v : v) * h - s / 2, 0, h - s), s, s, 0, 0, 1, 1);
    return x.getImageData(0, 0, 1, 1).data;
  };
  return list => {
    const sum = [0, 0, 0, 0];
    for (const i of list) { const a = look(mat.map, i), b = look(mat.roughnessMap, i); if (a) q.setRGB(a[0] / 255, a[1] / 255, a[2] / 255, THREE.SRGBColorSpace); else q.set(0xffffff); q.multiply(tint); [q.r, q.g, q.b, (b ? b[1] / 255 : 1) * (mat.roughness ?? 1)].forEach((e, k) => { sum[k] += e / list.length; }); }
    return sum;
  };
}

/* ---------- Build clean 3D kettlebell & dumbbell geometries ---------- */
function makeKettlebellGroup(matIron, matBand) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(9.2, 24, 20), matIron);
  body.position.set(0, -14.4, 0);
  body.scale.set(1.0, 0.96, 1.0);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 1.2, 20), matIron);
  base.position.set(0, -22.7, 0);
  base.castShadow = true;
  g.add(base);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(6.2, 1.55, 14, 28, PI * 1.15), matIron);
  handle.position.set(0, -6.2, 0);
  handle.rotation.z = -PI * 0.075;
  handle.castShadow = true;
  g.add(handle);
  const band = new THREE.Mesh(new THREE.TorusGeometry(9.25, 0.55, 8, 28), matBand);
  band.position.set(0, -15.6, 0);
  band.rotation.x = PI / 2;
  g.add(band);
  return g;
}

/** The roll-out wheel: a tyre, and a handle through the middle */
function makeWheelGroup(tyre, steel) {
  const g = new THREE.Group(), round = [[0, -2], [6.6, -2], [8.2, -2.2], [9, -1.4], [9, 1.4], [8.2, 2.2], [6.6, 2], [0, 2]].map(([x, y]) => new THREE.Vector2(x, y));
  for (const o of [new THREE.Mesh(new THREE.LatheGeometry(round, 32), tyre), new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 19, 12), steel)]) { o.rotation.x = Math.PI / 2; o.castShadow = true; g.add(o); }
  return g;
}

function makeDumbbellGroup(matIron, matSteel, matBand) {
  const g = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 21, 14), matSteel);
  bar.rotation.x = PI / 2;
  bar.castShadow = true;
  g.add(bar);
  for (const s of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 4.2, 8), matIron);
    plate.rotation.x = PI / 2;
    plate.position.z = s * 9.2;
    plate.castShadow = true;
    plate.receiveShadow = true;
    g.add(plate);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5.55, 0.4, 8, 16), matBand);
    ring.position.z = s * 9.2;
    g.add(ring);
  }
  return g;
}

/* ---------- Create the Three.js GLB Stage ---------- */
export function createGlbStage(canvas, helpers) {
  const { solve, kitOf, ROUTE } = helpers;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'low-power',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const threeCam = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(FOV_RAD), 1, 20, 2500);

  // Studio PBR lighting: neutral-cool sky, warm key with soft shadow, cool rim, gentle fill
  const hemi = new THREE.HemisphereLight(0xf2f5ff, 0x3b333a, 1.15);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff5ea, 2.35);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 40;
  keyLight.shadow.camera.far = 520;
  keyLight.shadow.camera.left = -130;
  keyLight.shadow.camera.right = 130;
  keyLight.shadow.camera.top = 140;
  keyLight.shadow.camera.bottom = -120;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.04;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const rimLight = new THREE.DirectionalLight(0xc4dcff, 1.25);
  scene.add(rimLight);
  scene.add(rimLight.target);

  const fillLight = new THREE.DirectionalLight(0xffeae4, 0.55);
  scene.add(fillLight);

  // Transparent shadow-receiving studio floor
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.34, color: 0x0b0809 });
  const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), shadowMat);
  floorPlane.rotation.x = -PI / 2;
  floorPlane.position.y = 0;
  floorPlane.receiveShadow = true;
  scene.add(floorPlane);

  // Prop containers
  const kitGroup = new THREE.Group();
  const dynGroup = new THREE.Group();
  const loadGroup = new THREE.Group();
  const pathGroup = new THREE.Group();
  scene.add(kitGroup, dynGroup, loadGroup, pathGroup);

  const propMats = {
    iron: new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.42, metalness: 0.72 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa2ad, roughness: 0.28, metalness: 0.85 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x252932, roughness: 0.5, metalness: 0.55 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.65, metalness: 0.2 }),
    pad: new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.75, metalness: 0.1 }),
    wood: new THREE.MeshStandardMaterial({ color: 0xb57f4c, roughness: 0.65, metalness: 0.05 }),
    water: new THREE.MeshStandardMaterial({ color: 0x3f7d9c, roughness: 0.15, metalness: 0.1 }),
    cork: new THREE.MeshStandardMaterial({ color: 0xc79a63, roughness: 0.82, metalness: 0.02 }),
    mat: new THREE.MeshStandardMaterial({ color: 0x242830, roughness: 0.88, metalness: 0.02 }),
    band: new THREE.MeshStandardMaterial({ color: 0xffc62e, roughness: 0.4, metalness: 0.15 }),
    accent: new THREE.MeshStandardMaterial({ color: 0xffc62e, roughness: 0.45, metalness: 0.15 }),
  };

  const rodGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
  const sphereGeo = new THREE.SphereGeometry(1, 16, 12);
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  let rig = null;
  let width = 0, height = 0;
  const pool = { bell: [], db: [], other: [] };      // the weights are built once and moved, never rebuilt
  let kitMeta = [];
  let kitHasMat = false;
  let cam = null;
  let path = [];
  let playing = null, anchor = null, still = [null, null];      // still: where a hand that lies on the floor all through, carrying nothing, stays
  const spin = { yaw: 0, pit: 0, zoom: 1 };

  function findBone(bonesByName, shortName) {
    const want = boneKey(shortName);
    if (bonesByName.has(shortName)) return bonesByName.get(shortName);
    for (const [name, bone] of bonesByName) if (boneKey(name) === want) return bone;
    return null;
  }

  /* gives the graphics memory back. The model itself stays read, and goes up again if it is wanted */
  function dropRig() {
    if (!rig) return;
    scene.remove(rig.root);
    rig.root.traverse(o => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      o.skeleton?.dispose();
      for (const m of [o.material].flat()) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); }
    });
    rig = null;
  }

  function setupRig(asset) {
    dropRig();
    const root = new THREE.Group();
    const model = copyOf(asset.scene);
    model.rotation.set(0, PI / 2, 0);
    model.scale.setScalar(asset.scale);
    model.position.set(0, -asset.low * asset.scale, 0);
    root.add(model);
    scene.add(root);
    root.updateMatrixWorld(true);

    const bonesByName = new Map();
    const skinnedMeshes = [];
    model.traverse(o => {
      if (o.isBone) {
          bonesByName.set(o.name, o);
          if (o.userData?.name) bonesByName.set(o.userData.name, o);
        }
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m && m.isMeshStandardMaterial) {
            if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
            m.envMapIntensity = 1.0;
          }
        }
        if (o.isSkinnedMesh) skinnedMeshes.push(o);
      }
    });

    const rest = new Map();
    for (const [, bone] of bonesByName) {
      rest.set(bone, {
        localQ: bone.quaternion.clone(),
        localP: bone.position.clone(),
        worldQ: bone.getWorldQuaternion(new THREE.Quaternion()),
        worldP: bone.getWorldPosition(new THREE.Vector3()),
      });
    }

    const BONE = {
      hips: findBone(bonesByName, 'Hips'),
      spine: findBone(bonesByName, 'Spine'),
      spine1: findBone(bonesByName, 'Spine1'),
      spine2: findBone(bonesByName, 'Spine2'),
      neck: findBone(bonesByName, 'Neck'),
      head: findBone(bonesByName, 'Head'),
      sides: [
        {
          shoulder: findBone(bonesByName, 'RightShoulder'),
          arm: findBone(bonesByName, 'RightArm'),
          foreArm: findBone(bonesByName, 'RightForeArm'),
          hand: findBone(bonesByName, 'RightHand'),
          upLeg: findBone(bonesByName, 'RightUpLeg'),
          leg: findBone(bonesByName, 'RightLeg'),
          foot: findBone(bonesByName, 'RightFoot'),
          toe: findBone(bonesByName, 'RightToeBase'),
          fingers: ['Index', 'Middle', 'Ring', 'Pinky'].map(f => [1, 2, 3].map(n => findBone(bonesByName, 'RightHand' + f + n)).filter(Boolean)),
          thumb: [1, 2, 3].map(n => findBone(bonesByName, 'RightHandThumb' + n)).filter(Boolean),
          sg: 1,
        },
        {
          shoulder: findBone(bonesByName, 'LeftShoulder'),
          arm: findBone(bonesByName, 'LeftArm'),
          foreArm: findBone(bonesByName, 'LeftForeArm'),
          hand: findBone(bonesByName, 'LeftHand'),
          upLeg: findBone(bonesByName, 'LeftUpLeg'),
          leg: findBone(bonesByName, 'LeftLeg'),
          foot: findBone(bonesByName, 'LeftFoot'),
          toe: findBone(bonesByName, 'LeftToeBase'),
          fingers: ['Index', 'Middle', 'Ring', 'Pinky'].map(f => [1, 2, 3].map(n => findBone(bonesByName, 'LeftHand' + f + n)).filter(Boolean)),
          thumb: [1, 2, 3].map(n => findBone(bonesByName, 'LeftHandThumb' + n)).filter(Boolean),
          sg: -1,
        },
      ],
    };

    const dirBetween = (a, b, fallback) => {
      if (!a || !b) return fallback.clone();
      return rest.get(b).worldP.clone().sub(rest.get(a).worldP).normalize();
    };

    // Exact rest pelvis & chest orthonormal frames to cancel contrapposto rest twist
    const rUpLeg = BONE.sides[0].upLeg, lUpLeg = BONE.sides[1].upLeg;
    const pRight = dirBetween(lUpLeg, rUpLeg, new THREE.Vector3(0, 0, 1));
    const pUp = dirBetween(BONE.hips, BONE.spine, new THREE.Vector3(0, 1, 0));
    const pFront = new THREE.Vector3().crossVectors(pUp, pRight).normalize();
    pRight.crossVectors(pFront, pUp).normalize();
    const invRestPelvisQ = basisToQuat(pFront, pUp, pRight).invert();

    const rArm = BONE.sides[0].arm, lArm = BONE.sides[1].arm;
    const cRight = dirBetween(lArm, rArm, new THREE.Vector3(0, 0, 1));
    const cUp = dirBetween(BONE.spine2, BONE.neck, new THREE.Vector3(0, 1, 0));
    const cFront = new THREE.Vector3().crossVectors(cUp, cRight).normalize();
    cRight.crossVectors(cFront, cUp).normalize();
    const invRestChestQ = basisToQuat(cFront, cUp, cRight).invert();

    const hUp = dirBetween(BONE.neck, BONE.head, new THREE.Vector3(0, 1, 0));
    const hRight = cRight.clone();
    const hFront = new THREE.Vector3().crossVectors(hUp, hRight).normalize();
    hRight.crossVectors(hFront, hUp).normalize();
    const invRestHeadQ = basisToQuat(hFront, hUp, hRight).invert();

    const sideRest = BONE.sides.map(S => ({
      upLegDir: dirBetween(S.upLeg, S.leg, new THREE.Vector3(0, -1, 0)),
      legDir: dirBetween(S.leg, S.foot, new THREE.Vector3(0, -1, 0)),
      footDir: dirBetween(S.foot, S.toe, new THREE.Vector3(1, -0.3, 0).normalize()),
      armDir: dirBetween(S.arm, S.foreArm, new THREE.Vector3(0, -1, 0)),
      foreArmDir: dirBetween(S.foreArm, S.hand, new THREE.Vector3(0, -1, 0)),
      handDir: dirBetween(S.hand, S.fingers.find(c => c.length)?.[0], dirBetween(S.foreArm, S.hand, new THREE.Vector3(0, -1, 0))),      // no finger bones: the hand carries on from the forearm
      front: new THREE.Vector3(1, 0, 0),
    }));
    // palms face in when the arms hang down, and face the floor when they are held out
    BONE.sides.forEach((S, i) => { sideRest[i].palm = new THREE.Vector3(0, 0, -S.sg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), sideRest[i].handDir));
      sideRest[i].curl = new THREE.Vector3().crossVectors(sideRest[i].handDir, sideRest[i].palm).normalize();
      sideRest[i].upper = rest.get(S.arm).worldP.distanceTo(rest.get(S.foreArm).worldP);
      sideRest[i].fore = rest.get(S.foreArm).worldP.distanceTo(rest.get(S.hand).worldP);
    });

    // The points that stick out furthest from each bone. A few hundred are enough to find the floor and to frame the picture
    const palms = [0, 0];
    const top = o => { while (o && !MAIN.test(boneKey(o.userData?.name || o.name))) o = o.parent; return o; };      // fingers count as the hand
    const lower = new Set(BONE.sides.flatMap(S => [S.foot, S.toe]).filter(Boolean)), shins = new Set(BONE.sides.flatMap(S => [S.leg, S.upLeg]));
    const sideOf = new Map(BONE.sides.flatMap((S, s) => [[S.foot, s], [S.toe, s]]));
    const outline = [], sole = [], legs = [], seat = [], back = [], skull = [], v = new THREE.Vector3();
    for (const mesh of skinnedMeshes) {
      const J = mesh.geometry.attributes.skinIndex, W = mesh.geometry.attributes.skinWeight, best = new Map();
      if (!J || !W) continue;
      for (let i = 0; i < J.count; i++) {
        let d = 0;
        for (let k = 1; k < 4; k++) if (W.getComponent(i, k) > W.getComponent(i, d)) d = k;
        const bone = top(mesh.skeleton.bones[J.getComponent(i, d)]);
        if (!bone) continue;
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        if (!best.has(bone)) best.set(bone, WAYS.map(() => [-Infinity, 0]));
        best.get(bone).forEach((b, k) => { const far = v.x * WAYS[k][0] + v.y * WAYS[k][1] + v.z * WAYS[k][2]; if (far > b[0]) { b[0] = far; b[1] = i; } });
      }
      for (const [bone, points] of best) for (const i of new Set(points.map(b => b[1]))) { outline.push([mesh, i]); if (lower.has(bone)) sole.push([mesh, i, sideOf.get(bone)]); else if (shins.has(bone)) legs.push([mesh, i]); else if (bone === BONE.hips) seat.push([mesh, i]); else if (bone === BONE.sides[0].hand || bone === BONE.sides[1].hand) { const s = bone === BONE.sides[0].hand ? 0 : 1; palms[s] = Math.max(palms[s], Math.min(6, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).sub(rest.get(bone).worldP).dot(sideRest[s].palm))); } else if (bone === BONE.head) skull.push([mesh, i]); else if (/^spine|shoulder$/.test(boneKey(bone.userData?.name || bone.name))) back.push([mesh, i]); }
    }

    rig = {
      root,
      model,
      sole,
      legs,
      seat,
      back,
      skull,
      palms,
      outline,
      torso: rest.get(BONE.hips).worldP.distanceTo(rest.get(BONE.sides[0].arm).worldP) / 44.6,      // next to the sculpted people's
      BONE,
      rest,
      invRestPelvisQ,
      invRestChestQ,
      invRestHeadQ,
      sideRest,
      triangles: asset.triangles,
      sculptMs: asset.ms,
    };
  }

  function applyWorldDelta(bone, deltaWorldQ) {
    if (!bone) return;
    const r = rig.rest.get(bone);
    _q2.copy(deltaWorldQ).multiply(r.worldQ);
    bone.parent.getWorldQuaternion(_q3);
    bone.quaternion.copy(_q3.invert()).multiply(_q2);
    bone.updateMatrixWorld(false);
  }

  /* ---------- a model is never built quite like the sculpted people the moves were drawn for ----------
     Copying the angles puts short arms off the floor, and putting the hips where theirs are leaves long legs out of place. So:
     hands that carry weight go down first, with the arm bent as it was drawn, and the body is brought to them;
     hands in the air keep the same angle from the shoulder; and whatever a hand holds goes where that hand really is. */
  const tilt = new THREE.Quaternion();                    // how far the chest has been turned from the way it was drawn
  const ease = (x, a, b) => { const f = clamp((x - a) / (b - a)); return f * f * (3 - 2 * f); };      // 0 at a, 1 at b

  /** How much weight each hand takes, 0 to 1 */
  function leaning(m, p) {
    if (m.p === 'bar' || m.p === 'bike' || m.p === 'rower') return [0, 0];
    const facing = 1 - ease(p.bones[B.chest][0][0][1], 0.3, 0.6);      // lying on the back, the hands carry nothing
    return p.hands.map((h, s) => {
      let off = h.p[1], soon = 28;                                     // how far the hand is above what would hold it up
      for (const k of kitMeta) if (k.rest && Math.abs(h.p[0] - k.rest[0]) < k.rest[2] + 4) off = Math.min(off, Math.abs(h.p[1] - k.rest[1]));
      for (const l of p.loads) if (len(sub(l.p, h.g)) < 9) { off = l.g === 'bell' ? h.p[1] - 26 * l.s : l.g === 'db' ? 99 : h.p[1] - 14; soon = 14; }      // a bell, or the wheel, standing on the floor
      return Math.max(facing, ease(p['sh' + s][1], 20, 34)) * (1 - ease(off, soon > 14 ? 5 : 2, soon));
    });
  }

  const upperOf = (p, s) => nrm(sub(p.hands[s].el, p['sh' + s])), foreOf = (p, s) => nrm(sub(p.hands[s].p, p.hands[s].el));
  function shoulders(p) {
    const { BONE, invRestChestQ } = rig, dChest = tilt.clone().multiply(mat3ToQuat(p.bones[B.chest][0], new THREE.Quaternion())).multiply(invRestChestQ);
    BONE.sides.forEach((S, s) => { if (S.shoulder) applyWorldDelta(S.shoulder, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -S.sg * clamp(upperOf(p, s)[1], 0, 1) * 0.25).multiply(dChest)); });
  }

  /* Each arm bends at its own elbow, as far as it needs to, to put the wrist where it belongs. */
  function arms(p, goal) {
    const { root, BONE, rest, sideRest } = rig;
    shoulders(p);
    for (let s = 0; s < 2; s++) {
      const S = BONE.sides[s], sr = sideRest[s], o = B.side + s * PER, h = p.hands[s];
      const armDir = new THREE.Vector3(...upperOf(p, s));
      const at = S.arm.getWorldPosition(new THREE.Vector3()), way = new THREE.Vector3(...(goal ? goal(s, at) : h.p)).sub(at), far = way.length() || 1;
      const d = clamp(far, Math.abs(sr.upper - sr.fore) + 0.5, sr.upper + sr.fore - 0.05);
      way.divideScalar(far);
      const out = armDir.addScaledVector(way, -armDir.dot(way));      // which way the elbow points
      if (out.lengthSq() < 1e-6) out.set(0, -1, 0).addScaledVector(way, way.y);
      if (out.lengthSq() < 1e-6) out.set(-1, 0, 0);
      out.normalize();
      const along = (sr.upper ** 2 + d * d - sr.fore ** 2) / (2 * d), elbow = at.clone().addScaledVector(way, along).addScaledVector(out, Math.sqrt(Math.max(0, sr.upper ** 2 - along * along)));
      const Rua = p.bones[o + 1][0], Rfa = p.bones[o + 3][0];
      const upDir = elbow.clone().sub(at).normalize(), foreDir = at.addScaledVector(way, d).sub(elbow).normalize();
      applyWorldDelta(S.arm, swingTwistDelta(sr.armDir, sr.front, upDir, new THREE.Vector3(...Rua[0]).normalize(), new THREE.Quaternion()));
      applyWorldDelta(S.foreArm, swingTwistDelta(sr.foreArmDir, sr.front, foreDir, new THREE.Vector3(...Rfa[0]).normalize(), new THREE.Quaternion()));
      applyWorldDelta(S.hand, swingTwistDelta(sr.handDir, sr.palm, new THREE.Vector3(...h.R[1]).normalize(), new THREE.Vector3(...h.R[0]).normalize(), new THREE.Quaternion()));

      // The fingers close towards the palm, whichever way round the model's finger bones were made
      const close = (h.curl || 0) * 0.95;
      for (const [chain, much] of [...S.fingers.map(c => [c, [0.85, 1.05, 1.05]]), [S.thumb, [0.45, 0.45, 0.45]]]) chain.forEach((b, k) => {
        const r = rest.get(b);
        b.quaternion.copy(r.localQ);
        if (close > 0.02) b.quaternion.multiply(_q0.setFromAxisAngle(_v0.copy(sr.curl).applyQuaternion(_q1.copy(r.worldQ).invert()), close * much[k]));
      });
    }
    root.updateMatrixWorld(true);
  }

  /* A hand, the back or the hips take the weight over half a second, not all at once, so nobody jumps. Worked out for the whole move when it is chosen:
     full weight while it is down, fading either side of that. */
  const SOON = 0.5, STEPS = 48;
  let weights = null;
  function weigh(m) {
    const raw = Array.from({ length: STEPS }, (_, i) => { const p = solve(m, m.s * i / STEPS, 0.5), r = resting(m, p); return [...leaning(m, p), r.back, r.hips, ...p.hands.map(h => 1 - ease(h.p[1], 45, 85))]; }), reach = Math.min(STEPS / 2, Math.ceil(SOON / m.s * STEPS));
    const fade = Array.from({ length: reach + 1 }, (_, j) => 1 - ease(j / STEPS * m.s, 0, SOON));
    weights = raw.map((_, i) => [0, 1, 2, 3].map(k => { let w = 0; const high = k < 2 ? raw[i][4 + k] : 1;      // a hand on its way up to the head is no longer leaning on anything
      for (let j = -reach; j <= reach; j++) w = Math.max(w, raw[(i + j + STEPS) % STEPS][k] * fade[Math.abs(j)]); return w * high; }));
  }
  function weightAt(m, t) { const at = ((t / m.s % 1 + 1) % 1) * STEPS, i = Math.floor(at) % STEPS; return weights[i].map((w, k) => mix(w, weights[(i + 1) % STEPS][k], at - Math.floor(at))); }

  const holding = (p, h) => p.loads.some(l => len(sub(l.p, h.g)) < 9);      // is this hand holding something?
  function applyPose(m, t) {
    return poseFrom(m, t, solve(m, t, 0.5));
  }
  function poseFrom(m, t, drawn) {
    if (!rig) return drawn;
    // these hands are thicker than the drawn ones, so a flat one sits that much higher
    const p = { ...drawn, hands: drawn.hands.map((h, s) => { let off = h.p[1]; for (const k of kitMeta) if (k.rest && Math.abs(h.p[0] - k.rest[0]) < k.rest[2] + 4) off = Math.min(off, Math.abs(h.p[1] - k.rest[1])); const up = m.p === 'bar' || holding(drawn, h) ? 0 : Math.max(0, rig.palms[s] - off) * (1 - ease(off, 3, 9)); return up ? { ...h, p: add(h.p, [0, up, 0]), g: add(h.g, [0, up, 0]) } : h; }) };
    const { root, BONE, sideRest } = rig, [h0, h1, onBack, onHips] = weightAt(m, t), held = [h0, h1], most = Math.max(...held);
    tilt.identity();
    torsoAndLegs(p, 0);
    if (m.p === 'bar') {
      arms(p);
      const mid = BONE.sides[0].hand.getWorldPosition(new THREE.Vector3()).add(BONE.sides[1].hand.getWorldPosition(_v0)).multiplyScalar(0.5), to = lerp(p.hands[0].p, p.hands[1].p, 0.5);
      root.position.add(_v1.set(to[0] - mid.x, to[1] - mid.y, to[2] - mid.z));
      root.updateMatrixWorld(true);
      arms(p);
      return grasp(p);
    }
    const wantAt = s => add(add(p.hands[s].p, upperOf(p, s), -sideRest[s].upper), foreOf(p, s), -sideRest[s].fore);      // where the shoulder is, if the hand is down and the arm bends as it was drawn
    if (m.id === 'bar-dip') {                                            // held up by the hands alone
      shoulders(p);
      for (const s of [0, 1]) { const at = jointAt(BONE.sides[s].arm), to = wantAt(s); root.position.x += (to[0] - at.x) / 2; root.position.y += (to[1] - at.y) / 2; }
      root.updateMatrixWorld(true);
      for (const s of [0, 1]) {                                          // long legs tuck up, clear of the floor
        const S = BONE.sides[s], foot = rig.sole.filter(q => q[2] === s);
        for (let n = 0; n < 4 && foot.length; n++) { const under = 2 - lowest(foot); if (under <= 0) break; swing(S.leg, -clamp(under / 18, 0, 0.5)); }
      }
      arms(p);
      return grasp(p);
    }
    const raised = Math.min(p.feet[0][1], p.feet[1][1]) > 40, r = { floor: resting(m, p).floor, back: onBack, hips: onHips }, down = Math.max(r.back, r.hips);      // raised: feet up on a bench or a ball. They stay on it, and the hands go down where they fall
    const settle = knees => { if (!(raised && most)) stand(m, p, knees); if (down) { root.position.y += hipsOff(p, r) * down; root.updateMatrixWorld(true); } };
    settle(false);
    const mid = (a, b) => jointAt(a).add(jointAt(b)).multiplyScalar(0.5), [R, L] = BONE.sides;
    let loose = 0;                                                       // the hands go down where they fall, as the feet are what stays put
    if (most > 0.001 || r.back > 0.001) {
      const total = held[0] + held[1] || 1, want = [wantAt(0), wantAt(1)], floorHand = p.hands.reduce((n, h, s) => n + (holding(p, h) && p.loads.some(l => l.g === 'bell') ? 0 : held[s]), 0) / total;      // leaning on a hand brings the body over it. Picking up a bell doesn't
      const gap = () => { const g = [0, 0, 0]; shoulders(p); BONE.sides.forEach((S, s) => { const at = jointAt(S.arm); g[0] += (want[s][0] - at.x) * held[s] / total; g[1] += (want[s][1] - at.y) * held[s] / total; }); return g; };
      const onFeet = () => { const at = mid(R.foot, L.foot), to = lerp(p.feet[0], p.feet[1], 0.5); if (m.p !== 'ball') root.position.x += (to[0] - at.x) * most; root.position.y += (to[1] - at.y) * most; root.updateMatrixWorld(true); };
      const rolls = raised && most && m.p === 'ball';                     // the hands stay put and the ball rolls with the feet
      if (raised && most) { onFeet(); loose = rolls ? 0 : 1; }
      // In a plank the whole body turns about the feet, so it stays straight. Bent at the hips, or with the hips down, only the back does.
      const line = nrm(sub(lerp(p.sh0, p.sh1, 0.5), p.hip)), leg = nrm(sub(p.hip, lerp(p.feet[0], p.feet[1], 0.5))), whole = ease(dot(line, leg), 0.75, 0.92) * (1 - down), bent = 1 - ease(line[1], 0.6, 0.95);      // upright, leaning would not bring the hands any lower
      // Found as if all the weight were on them, then given its share, so a hand on its way down tips nobody over
      const full = Math.max(most, r.back);
      let lean = 0, turn = 0;
      const bendTo = (lean, turn) => {
        tilt.setFromAxisAngle(_v2.set(0, 0, 1), lean);
        torsoAndLegs(p, lean);
        if (raised && most) onFeet();
        if (turn) {
          const pivot = mid(R.foot, L.foot);
          root.position.sub(pivot).applyAxisAngle(_v2.set(0, 0, 1), turn).add(pivot);
          root.rotation.z = turn;
        }
        root.updateMatrixWorld(true);
        settle(true);
        tilt.setFromAxisAngle(_v2.set(0, 0, 1), lean + turn);
      };
      for (let n = 0; n < 4; n++) {
        const flat = r.back ? Math.max(0, Math.min(p.sh0[1], p.sh1[1]) - r.floor - 10.5) + r.floor - lowest(rig.back) : 0;
        const g = (gap()[1] * most + flat * r.back) / full, sh = mid(R.arm, L.arm), hip = mid(R.upLeg, L.upLeg), feet = mid(R.foot, L.foot), a = sh.x - hip.x, b = sh.x - feet.x;
        if (n && Math.abs(g) < 0.15) break;
        lean = clamp(lean + (1 - whole) * bent * g * a / (a * a + 60), -0.5, 0.5);
        turn = clamp(turn + whole * g * b / (b * b + 60), -0.2, 0.2);
        bendTo(lean, turn);
      }
      if (full < 0.999) bendTo(lean * full, turn * full);
      if (!loose && !rolls) loose = plantFeet(m, p, down);
      if (most > 0.001) { root.position.x += gap()[0] * most * floorHand * (1 - loose); root.updateMatrixWorld(true); }
      if (rolls) p.roll = mid(R.foot, L.foot).x - (p.feet[0][0] + p.feet[1][0]) / 2;
    } else if (down) loose = plantFeet(m, p, down);
    if (down) layFlat(p, r);
    // A hand on the head, a hip, a knee or a foot goes with it. One in the air keeps its angle from the shoulder.
    const own = !p.loads.length && (!m.p || m.p === 'air' || m.p === 'ball' || m.p === 'block');
    const parts = [[BONE.head, p.bones[B.head][2], 11], [BONE.hips, p.hip, 9], [R.leg, p.knee0, 5], [L.leg, p.knee1, 5], [R.foot, p.feet[0], 5], [L.foot, p.feet[1], 5], [R.arm, p.sh0, 5], [L.arm, p.sh1, 5]].map(([b, q, size]) => { const at = jointAt(b); return [q, size, [at.x - q[0], at.y - q[1], at.z - q[2]]]; });
    arms(p, (s, at) => {
      const h = p.hands[s], from = [at.x, at.y, at.z];
      if (loose && held[s]) { const fk = add(add(from, upperOf(p, s), sideRest[s].upper), foreOf(p, s), sideRest[s].fore); h.to = lerp(h.p, [fk[0], h.p[1], h.p[2]], held[s] * loose); } else h.to = h.p;
      if (still[s]) return still[s];
      if (!own) return h.to;
      let near = 99, sum = 0, go = [0, 0, 0];
      parts.forEach(([q, size, by], i) => { if (i === 6 + s) return; const d = len(sub(q, h.p)) - size, w = Math.exp(-Math.max(0, d) / 3); near = Math.min(near, d); sum += w; go = add(go, by, w); });
      const touch = 1 - ease(near, 3, 22), size = (sideRest[s].upper + sideRest[s].fore) / (len(sub(h.el, p['sh' + s])) + len(sub(h.p, h.el))), air = add(from, sub(h.p, p['sh' + s]), size);
      const at2 = lerp(air, add(h.p, go, sum ? 1 / sum : 0), touch);
      at2[1] = mix(h.p[1], at2[1], ease(h.p[1], 5, 13));                 // a hand lying on the floor stays on it
      return lerp(at2, h.to, held[s]);
    });
    return grasp(p);
  }

  /** The same pose, with the hands, and what they hold, where this body really has them */
  function grasp(p) {
    const moved = p.hands.map((h, s) => { const at = rig.BONE.sides[s].hand.getWorldPosition(_v0); return [at.x - h.p[0], at.y - h.p[1], at.z - h.p[2]]; });
    const hands = p.hands.map((h, s) => ({ ...h, p: add(h.p, moved[s]), g: add(h.g, moved[s]) }));
    const loads = p.loads.map(l => { const far = p.hands.map(h => len(sub(l.p, h.g))), both = Math.abs(far[0] - far[1]) < 6; return { ...l, p: add(l.p, both ? lerp(moved[0], moved[1], 0.5) : moved[far[0] < far[1] ? 0 : 1]) }; }).map(l => (l.g === 'wheel' ? { ...l, p: [l.p[0], 9 * l.s, l.p[2]] } : l));      // the wheel rolls on the floor
    return { ...p, hands, loads };
  }

  function torsoAndLegs(p, lean) {
    const { root, BONE, rest, invRestPelvisQ, invRestChestQ, invRestHeadQ } = rig;

    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.updateMatrixWorld(true);

    // 1. Torso chain: Hips -> Spine -> Spine1 -> Spine2 -> Neck -> Head
    const qPelvisTarget = mat3ToQuat(p.bones[B.pelvis][0], new THREE.Quaternion());
    const qChestTarget = mat3ToQuat(p.bones[B.chest][0], new THREE.Quaternion());
    const qNeckTarget = mat3ToQuat(p.bones[B.neck][0], new THREE.Quaternion());
    const qHeadTarget = mat3ToQuat(p.bones[B.head][0], new THREE.Quaternion());

    const dPelvis = qPelvisTarget.clone().multiply(invRestPelvisQ);
    const dChest = qChestTarget.clone().multiply(invRestChestQ);
    if (lean) { const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), lean); dPelvis.premultiply(q); dChest.premultiply(q); }      // the head goes on looking the same way
    const dSpine = dPelvis.clone().slerp(dChest, 0.35);
    const dSpine1 = dPelvis.clone().slerp(dChest, 0.7);
    const dNeck = qNeckTarget.clone().multiply(invRestHeadQ);
    const dHead = qHeadTarget.clone().multiply(invRestHeadQ);

    if (BONE.hips) {
      BONE.hips.position.copy(rest.get(BONE.hips).localP);
      applyWorldDelta(BONE.hips, dPelvis);
      const curHipW = BONE.hips.getWorldPosition(new THREE.Vector3());
      root.position.set(p.hip[0] - curHipW.x, p.hip[1] - curHipW.y, p.hip[2] - curHipW.z);
      root.updateMatrixWorld(true);
    }

    applyWorldDelta(BONE.spine, dSpine);
    applyWorldDelta(BONE.spine1, dSpine1);
    applyWorldDelta(BONE.spine2, dChest);
    applyWorldDelta(BONE.neck, dNeck);
    applyWorldDelta(BONE.head, dHead);

    // 2. Legs (side 0 = Right/+Z, side 1 = Left/-Z)
    for (let s = 0; s < 2; s++) {
      const o = B.side + s * PER;
      const hj = p.bones[o + 5][2];
      const kj = p['knee' + s];
      const aj = p.feet[s];
      const Rth = p.bones[o + 5][0];
      const Rsh = p.bones[o + 7][0];

      pointLeg(s, [new THREE.Vector3(...sub(kj, hj)).normalize(), new THREE.Vector3(...Rth[0])], [new THREE.Vector3(...sub(aj, kj)).normalize(), new THREE.Vector3(...Rsh[0])]);

      pointFoot(p, s);
    }

    root.updateMatrixWorld(true);
  }

  /** Points a thigh and a shin: each is the way it goes, and the way its front faces */
  function pointLeg(s, thigh, shin) {
    const S = rig.BONE.sides[s], sr = rig.sideRest[s];
    applyWorldDelta(S.upLeg, swingTwistDelta(sr.upLegDir, sr.front, thigh[0], thigh[1].normalize(), new THREE.Quaternion()));
    applyWorldDelta(S.leg, swingTwistDelta(sr.legDir, sr.front, shin[0], shin[1].normalize(), new THREE.Quaternion()));
  }
  function pointFoot(p, s) {
    const S = rig.BONE.sides[s], sr = rig.sideRest[s], o = B.side + s * PER;
    // figure.js stores foot rotations relative to its own slanted rest leg. Recover the actual foot frame.
    applyWorldDelta(S.foot, footDelta(sr.footDir, p.bones[o + 8][0], S.sg));
    if (S.toe) applyWorldDelta(S.toe, footDelta(sr.footDir, p.bones[o + 9][0], S.sg));
  }

  function swing(bone, by) { bone.getWorldQuaternion(_q0); bone.parent.getWorldQuaternion(_q3); _q1.setFromAxisAngle(_v2.set(0, 0, 1), by); bone.quaternion.copy(_q3.invert().multiply(_q1).multiply(_q0)); bone.updateMatrixWorld(true); }
  /** A straight leg lying along the floor swings from the hip until the foot is on it, not in it. A head lying back does the same from the neck. */
  function layFlat(p, r) {
    const { BONE } = rig, w = r.hips;
    for (const s of [0, 1]) {
      const S = BONE.sides[s], foot = rig.sole.filter(q => q[2] === s), near = w * (1 - ease(p.feet[s][1] - 7, 4, 14));
      if (near < 0.001 || !foot.length) continue;
      for (let n = 0; n < 2; n++) { const hip = jointAt(S.upLeg), a = jointAt(S.foot).x - hip.x, off = (Math.max(0, p.feet[s][1] - 7) - lowest(foot)) * near; swing(S.upLeg, clamp(off * a / (a * a + 60), -0.3, 0.3)); }
    }
    if (r.back && rig.skull.length) { const under = Math.max(0, r.floor - lowest(rig.skull)), a = jointAt(BONE.head).x - jointAt(BONE.neck).x; if (under) swing(BONE.neck, clamp(Math.sign(a) * under * r.back / 14, -0.4, 0.4)); }
  }

  const lowest = list => { let low = Infinity; for (const [mesh, i] of list) low = Math.min(low, mesh.getVertexPosition(i, _v0).applyMatrix4(mesh.matrixWorld).y); return low; };
  const jointAt = b => b.getWorldPosition(new THREE.Vector3());

  /** Lying down or sitting on the floor: how much the back rests on it, how much the hips do, and how high it is (or the bench) */
  function resting(m, p) {
    const up = p.bones[B.chest][0][0][1], sh = Math.min(p.sh0[1], p.sh1[1]), pad = up > 0.7 && kitMeta.find(k => k.rest && Math.abs(p.hip[0] - k.rest[0]) < k.rest[2] + 4 && p.hip[1] > k.rest[1]), floor = pad ? pad.rest[1] : 0;
    return { floor, back: ease(up, 0.5, 0.85) * (1 - ease(sh - floor, 13, 21)), hips: m.p === 'rower' || m.p === 'bike' ? 0 : 1 - ease(p.hip[1] - floor, 13, up < -0.5 ? 17 : 27) };
  }
  /** How far up the hips have to go to rest, or hover, where they were drawn */
  function hipsOff(p, r) { const side = Math.abs(p.bones[B.pelvis][0][0][2]), want = Math.max(0, p.hip[1] - r.floor - mix(11, 13.5, side)); return r.floor + want * mix(1, rig.torso, 0.5) - lowest(rig.seat); }

  /** Lying or sitting with the feet down: the feet stay where they were drawn, and the knees bend as much as these legs need. Says how much it did. */
  function plantFeet(m, p, w) {
    const { root, BONE } = rig, todo = [];
    for (const s of [0, 1]) {
      const S = BONE.sides[s], hj = p.bones[B.side + s * PER + 5][2], kj = p['knee' + s], aj = p.feet[s], a = jointAt(S.upLeg), b = jointAt(S.leg), c = jointAt(S.foot), l1 = a.distanceTo(b), l2 = b.distanceTo(c), ratio = len(sub(aj, hj)) / (len(sub(kj, hj)) + len(sub(aj, kj)));
      const f = m.p === 'ball' ? w : w * (1 - ease(aj[1] - 7, 1, 6)) * (1 - ease(ratio, 0.94, 0.985));
      if (f < 0.001) continue;
      const rise = c.y - lowest(rig.sole.filter(q => q[2] === s)), y = Math.max(0, aj[1] - 7) + rise, d = ratio * (l1 + l2), dx = Math.sqrt(Math.max(0, d * d - (a.y - y) ** 2));
      todo.push({ s, S, f, a, c, l1, l2, to: new THREE.Vector3(aj[0], y, c.z), hx: aj[0] + Math.sign(hj[0] - aj[0]) * dx, hj, kj, aj });
    }
    if (!todo.length) return 0;
    const sum = todo.reduce((n, q) => n + q.f, 0), most = Math.max(...todo.map(q => q.f));
    // Whatever lies still through the whole move, the shoulders or the hips, stays still here too
    const now = anchor && (anchor.by === 'hip' ? jointAt(BONE.hips).x : jointAt(BONE.sides[0].arm).add(jointAt(BONE.sides[1].arm)).x / 2) - (anchor.by === 'hip' ? p.hip[0] : (p.sh0[0] + p.sh1[0]) / 2);
    const move = todo.reduce((n, q) => n + (q.hx - q.a.x) * q.f, 0) / sum;
    if (anchor?.seen) anchor.seen.push(now + move);
    root.position.x += anchor && !anchor.seen ? (anchor.at - now) * w : move * most;
    root.updateMatrixWorld(true);
    for (const { s, S, f, l1, l2, to, hj, kj, aj } of todo) {
      const a = jointAt(S.upLeg), goal = jointAt(S.foot).lerp(to, f), way = goal.sub(a), far = way.length() || 1, d = clamp(far, Math.abs(l1 - l2) + 0.5, l1 + l2 - 0.05);
      way.divideScalar(far);
      const t0 = new THREE.Vector3(...sub(kj, hj)).normalize(), s0 = new THREE.Vector3(...sub(aj, kj)).normalize(), out = t0.clone().addScaledVector(way, -t0.dot(way)).normalize();
      const along = (l1 * l1 + d * d - l2 * l2) / (2 * d), knee = way.clone().multiplyScalar(along).addScaledVector(out, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
      const t1 = knee.clone().normalize(), s1 = way.multiplyScalar(d).sub(knee).normalize(), o = B.side + s * PER, face = (i, from, to) => new THREE.Vector3(...p.bones[o + i][0][0]).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(from, to));
      pointLeg(s, [t1, face(5, t0, t1)], [s1, face(7, s0, s1)]);
      pointFoot(p, s);
    }
    root.updateMatrixWorld(true);
    return most;
  }

  /** Puts the lowest part of the body on the floor, or as far above it as it was drawn */
  function stand(m, p, knees = false) {
    if (m.p === 'bike' || m.p === 'rower') return;                       // the seat holds them, not the feet
    const { root, BONE } = rig, targetFootY = Math.min(p.feet[0][1], p.feet[1][1]);
    const share = m.p === 'treadmill' || m.p === 'treadmillUp' || /^(wobble|roller|halfball)$/.test(m.id) ? 1 : 1 - ease(targetFootY, 14, 30);      // a belt or a board is as good as the floor
    if (!share) return;
    let low = Infinity, want = Infinity;
    const v = new THREE.Vector3(), at = list => { for (const [mesh, i] of list) low = Math.min(low, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y); };
    for (let s = 0; s < 2; s++) want = Math.min(want, Math.max(0, Math.min(p.feet[s][1] - 7, p.bones[B.side + s * PER + 9][2][1] - 2)));
    at(rig.sole);
    if (knees) { at(rig.legs); want = Math.max(0, Math.min(want, p.knee0[1] - 6, p.knee1[1] - 6)); }
    if (!Number.isFinite(low)) low = Math.min(...BONE.sides.map(S => S.foot.getWorldPosition(v).y - 5.5));
    root.position.y += (want - low) * share;
    root.updateMatrixWorld(true);
  }

  function clearGroup(grp, disposeGeo = false) {
    while (grp.children.length) {
      const c = grp.children.pop();
      if (disposeGeo) {
        c.traverse?.(o => {
          if (o.isMesh && o.geometry && o.geometry !== rodGeo && o.geometry !== sphereGeo && o.geometry !== boxGeo) {
            o.geometry.dispose();
          }
        });
      }
    }
  }

  function setMove(m) {
    clearGroup(kitGroup, true);
    clearGroup(pathGroup, false);

    playing = m;
    const K = kitOf(m);
    const pts = [];
    const put = (p, r) => pts.push([p, r]);

    const heart = l => (l.g === 'bell' ? add(l.p, l.R[1], -14.4 * l.s) : l.p);
    kitMeta = [];
    for (const k of K.L) {
      if (k.mesh) {
        const box = k.p && (k.c === 'pad' || k.c === 'cork') ? [0, 1].map(i => k.mesh.V.reduce((q, v) => Math.max(q, Math.abs(v[i])), 0)) : null;
        const geo = toBufferGeometry(k.mesh);
        const mesh = new THREE.Mesh(geo, propMats[k.c] || propMats.frame);
        mesh.castShadow = k.c !== 'mat';
        mesh.receiveShadow = true;
        if (k.p) {
          mesh.position.set(k.p[0], k.p[1], k.p[2]);
          const R = k.stand ? [[1, 0, 0], [0, 0, -1], [0, 1, 0]] : k.a ? rz(k.a) : ID;
          mesh.quaternion.copy(mat3ToQuat(R));
          const V = k.mesh.V;
          const lo = [0, 1, 2].map(i => V.reduce((q, v) => Math.min(q, v[i]), 1e3));
          const hi = [0, 1, 2].map(i => V.reduce((q, v) => Math.max(q, v[i]), -1e3));
          for (let i = 0; i < 8; i++) {
            put(add(k.p, mv(R, [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]])), 0.5);
          }
        }
        kitGroup.add(mesh);
        kitMeta.push({ ...k, mesh: null, threeObj: mesh, rest: box && [k.p[0], k.p[1] + box[1], box[0]] });
      } else {
        if (k.ball) {
          for (const s of [-1, 1]) {
            put(add(k.p, [s * k.ball[0], 0, 0]), 0);
            put(add(k.p, [0, 0, s * k.ball[2]]), 0);
          }
        } else if (k.dyn && k.dyn.k) {
          for (const v of k.dyn.k) {
            if (k.dyn.t === 'circle') for (const z of m.p === 'roller' ? [-18, 18] : [0]) put([v[0], FLOOR - v[1], z], v[2]);
            else if (k.rope) put([v[2], FLOOR - v[3], 0], 1);
            else for (let i = 0; i + 1 < v.length; i += 2) if (typeof v[i] === 'number') for (const z of m.p === 'roller' || m.p === 'wobble' ? [-16, 16] : [0]) put([v[i], FLOOR - v[i + 1], z], 2.5);
          }
        }
        kitMeta.push(k);
      }
    }

    // Lying down, the shoulders or the hips stay where they are for the whole move. Where that is for this body is found first
    anchor = null;
    still = [null, null];
    weigh(m);
    if (rig) {
      const all = Array.from({ length: 12 }, (_, i) => solve(m, m.s * i / 12, 0.5)), down = all.map(p => resting(m, p)), by = down.every(r => r.back > 0.95) && down.some(r => r.hips < 0.9) ? 'shoulders' : down.every(r => r.hips > 0.95) ? 'hip' : null;
      if (by) { anchor = { by, seen: [] }; for (let i = 0; i < 12; i++) applyPose(m, m.s * i / 12); anchor = anchor.seen.length ? { by, at: anchor.seen.reduce((a, b) => a + b) / anchor.seen.length } : null; }
      for (const s of [0, 1]) if (all.every(p => p.hands[s].p[1] < 5 && len(sub(p.hands[s].p, all[0].hands[s].p)) < 2) && weights.every(w => w[s] < 0.05)) {
        const at = all.map((_, i) => applyPose(m, m.s * i / 12).hands[s].p);
        still[s] = [0, 1, 2].map(k => at.reduce((n, q) => n + q[k], 0) / at.length);
      }
    }

    path = [];
    if (ROUTE.has(m.id)) {
      const way = Array.from({ length: 61 }, (_, i) => {
        const { loads } = applyPose(m, m.s * i / 60);
        return heart(loads[loads.length - 1]);
      });
      for (const p of way) if (path.every(q => len(sub(p, q)) > 6.2)) path.push(p);
      for (const q of path) {
        const dotMesh = new THREE.Mesh(sphereGeo, propMats.accent);
        dotMesh.position.set(q[0], q[1], q[2]);
        dotMesh.scale.setScalar(1.25);
        pathGroup.add(dotMesh);
      }
    }

    // Everywhere this body, and what it holds, goes in a whole rep, so the picture is set once and nothing leaves it
    const body = [], v = new THREE.Vector3();
    if (rig) for (let i = 0; i < 24; i++) {
      const p = applyPose(m, m.s * i / 24);
      for (const [mesh, k] of rig.outline) body.push([mesh.getVertexPosition(k, v).applyMatrix4(mesh.matrixWorld).toArray(), 0.5]);
      p.loads.forEach(l => put(heart(l), 11 * l.s));
    }
    pts.push(...body);

    kitHasMat = K.mat;
    if (K.mat) {
      let a = 1e3, b = -1e3;
      for (const [p, r] of body) if (p[1] < 45) { a = Math.min(a, p[0] - r); b = Math.max(b, p[0] + r); }
      const matGeo = new THREE.BoxGeometry(b - a + 10, 2.5, 52);
      const matMesh = new THREE.Mesh(matGeo, propMats.mat);
      matMesh.position.set((a + b) / 2, -1.25, 0);
      matMesh.receiveShadow = true;
      kitGroup.add(matMesh);
      for (const x of [a - 5, b + 5]) for (const y of [-2.5, 0]) for (const z of [-26, 26]) put([x, y, z], 0.5);
    }

    cam = { pts };
    floorPlane.position.y = kitHasMat ? -2.5 : 0;
  }

  function camera(asp) {
    if (cam.asp === asp) return cam;
    const yaw = cam.view[0] + spin.yaw;
    const pit = cam.view[1] + spin.pit;
    const dir = [Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)];
    const right = nrm(cross([0, 1, 0], dir));
    const up = cross(dir, right);
    const P = cam.pts.map(([p, r]) => [dot(p, right), dot(p, up), dot(p, dir), r]);
    let D = 500, cx = 0, cy = 0;
    const span = (j, c, k) => {
      let a = 1e9, b = -1e9;
      for (const p of P) {
        const q = k / (D - p[2]);
        a = Math.min(a, (p[j] - c - p[3]) * q);
        b = Math.max(b, (p[j] - c + p[3]) * q);
      }
      return [a, b];
    };
    for (let i = 0; i < 14; i++) {
      const [a, b] = span(0, cx, FOV / asp);
      const [l, h] = span(1, cy, FOV);
      cx += (a + b) / 2 * D * asp / FOV;
      cy += (l + h) / 2 * D / FOV;
      D *= Math.max((b - a) / 1.87, (h - l) / 1.86) ** 0.9;
      D = clamp(D, 200, 3000);
    }
    const [l] = span(1, cy, FOV);
    cy -= Math.max(0, 0.93 + l) * 0.35 * D / FOV;
    D = Math.max(120, D / spin.zoom);
    if (cam.on) {
      const [p, r] = cam.on;
      D = r * FOV * 1.04;
      Object.assign(cam, { asp, dir, right, up, D, c: p });
      return cam;
    }
    Object.assign(cam, { asp, dir, right, up, D, c: mv([right, up, dir], [cx, cy, 0]) });
    return cam;
  }

  function addRod(a, b, r, cName) {
    const d = sub(b, a);
    const L = len(d);
    if (L < 0.01) return;
    const mesh = new THREE.Mesh(rodGeo, propMats[cName] || propMats.accent);
    mesh.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    mesh.scale.set(r, L, r);
    mesh.quaternion.setFromUnitVectors(_v0.set(0, 1, 0), _v1.set(d[0] / L, d[1] / L, d[2] / L));
    mesh.castShadow = true;
    dynGroup.add(mesh);
  }

  function updateProps(m, p) {
    loadGroup.children.forEach(o => { o.visible = false; });
    const used = { bell: 0, db: 0, other: 0 };
    for (const l of p.loads) {
      const kind = l.g === 'bell' || l.g === 'db' ? l.g : 'other', n = used[kind]++;
      let obj = pool[kind][n];
      if (!obj) {
        obj = kind === 'bell' ? makeKettlebellGroup(propMats.iron, propMats.band) : kind === 'db' ? makeDumbbellGroup(propMats.iron, propMats.steel, propMats.band) : makeWheelGroup(propMats.iron, propMats.steel);
        obj.castShadow = true;
        pool[kind].push(obj);
        loadGroup.add(obj);
      }
      obj.visible = true;
      obj.position.set(l.p[0], l.p[1], l.p[2]);
      obj.quaternion.copy(mat3ToQuat(l.R));
      obj.scale.setScalar(l.s);
    }

    clearGroup(dynGroup, false);
    const [ha, hb] = p.hands, F = p.F;
    for (const k of kitMeta) {
      if (k.threeObj) {
        if (k.hip) {
          const at = add(p.hip, k.hip);
          k.threeObj.position.set(at[0], at[1], at[2]);
        } else if (k.grip) {
          const at = lerp(ha.g, hb.g, 0.5);
          k.threeObj.position.set(at[0], at[1], at[2]);
        }
      } else if (k.ball) {
        const sp = new THREE.Mesh(sphereGeo, propMats[k.c] || propMats.accent);
        sp.position.set(k.p[0], k.p[1], k.p[2]);
        sp.scale.set(k.ball[0], k.ball[1], k.ball[2]);
        sp.castShadow = true;
        dynGroup.add(sp);
      } else if (k.strap) {
        addRod(lerp(ha.g, hb.g, 0.5), k.strap, 0.55, k.c);
      } else if (k.pedals) {
        const [x, y] = k.pedals;
        for (const s of [0, 1]) {
          const f = p.feet[s], z = f[2], at = [f[0] + 5, f[1] - 8.6, z], zi = Math.sign(z) * 3.4;
          const ped = new THREE.Mesh(boxGeo, propMats.dark);
          ped.position.set(at[0], at[1], at[2]);
          ped.scale.set(11, 2.6, 9);
          dynGroup.add(ped);
          addRod([x, y, zi], [at[0], at[1], zi], 1.5, k.c);
          addRod([at[0], at[1], zi], at, 1, k.c);
        }
        addRod([x, y, -4], [x, y, 4], 3, 'frame');
        addRod(ha.g, hb.g, 1.7, 'frame');
        addRod(lerp(ha.g, hb.g, 0.5), [162, 76, 0], 2, 'frame');
      } else if (k.dyn) {
        const q = k.dyn;
        const v = q.k ? q.k[F.i].map((a, i) => (typeof a === 'string' ? a : mix(a, q.k[F.j][i], m.lin ? F.f : F.w))) : q.v;
        const N = { ax: ha.g[0], ay: ha.g[1], bx: hb.g[0], by: hb.g[1], fx: p.feet[0][0] + 3, fy: p.feet[0][1] - 5, gx: p.feet[1][0], gy: p.feet[1][1] };
        const g = i => (typeof v[i] === 'string' ? N[v[i]] : i % 2 ? FLOOR - v[i] : v[i]);
        if (k.rope) {
          const far = [v[2], FLOOR - v[3], 0], c = lerp(ha.g, hb.g, 0.5), P = [];
          for (let i = 0; i <= 14; i++) {
            const a = i / 14 * PI, w = Math.sin(a) ** 0.7, z = Math.cos(a);
            P.push([mix(c[0], far[0], w), mix(c[1], far[1], w), z * 30]);
          }
          P[0] = ha.g; P[14] = hb.g;
          for (let i = 0; i < 14; i++) addRod(P[i], P[i + 1], 0.9, k.c);
        } else if (m.id === 'wobble' && q.t === 'line') {
          const n = nrm([v[1] - v[3], v[2] - v[0], 0]), y = n[1] < 0 ? n.map(e => -e) : n;
          const top = new THREE.Mesh(rodGeo, propMats.wood);
          top.position.set((v[0] + v[2]) / 2, FLOOR - (v[1] + v[3]) / 2, 0);
          top.scale.set(27, 3.4, 27);
          top.quaternion.setFromUnitVectors(_v0.set(0, 1, 0), _v1.set(...y));
          top.castShadow = true;
          dynGroup.add(top);
        } else if (m.id === 'roller') {
          const x = q.t === 'circle' ? null : nrm([v[2] - v[0], v[1] - v[3], 0]);
          const part = new THREE.Mesh(x ? boxGeo : rodGeo, x ? propMats.wood : propMats.dark);
          part.position.set(x ? (v[0] + v[2]) / 2 : v[0], x ? FLOOR - (v[1] + v[3]) / 2 : FLOOR - v[1], 0);
          if (x) { part.scale.set(Math.hypot(v[2] - v[0], v[3] - v[1]), 3.4, 30); part.rotation.z = Math.atan2(x[1], x[0]); } else { part.scale.set(v[2], 36, v[2]); part.rotation.x = PI / 2; }
          part.castShadow = true;
          dynGroup.add(part);
        } else if (q.t === 'circle') {
          const sp = new THREE.Mesh(sphereGeo, propMats[k.c] || propMats.accent);
          sp.position.set(g(0) + (p.roll || 0), g(1), 0);
          sp.scale.setScalar(v[2]);
          dynGroup.add(sp);
        } else if (m.id === 'overband') {
          addRod(ha.g, hb.g, 1.5, k.c);
        } else {
          const zs = m.id === 'band-pull-up' ? [0] : m.p === 'band' ? [ha.g[2]] : [-14, 0, 14];
          for (const z of zs) addRod([g(0), g(1), z], [g(2), g(3), m.id === 'strap' || m.id === 'band-pull-up' ? p.feet[0][2] : z], (q.w || 3) * 0.28 + 0.3, k.c);
        }
      }
    }
  }

  function applyColours(col) {
    if (!col) return;
    for (const key of ['iron', 'steel', 'frame', 'dark', 'pad', 'wood', 'water', 'cork', 'mat', 'band', 'accent']) {
      if (col[key] && propMats[key]) propMats[key].color.copy(toThreeColor(col[key]));
    }
    shadowMat.opacity = col.dark ? 0.45 : 0.30;
    rimLight.intensity = col.dark ? 1.55 : 1.15;
  }

  return {
    gl: renderer.getContext(),
    spin,
    camera: () => cam,
    turned() { if (cam) cam.asp = 0; },
    setWho(model) { setupRig(model); if (playing) setMove(playing); },      // somebody else may need more room
    setMove,
    look(view, col) {
      if (!cam) return;
      let lo = 1e9, hi = -1e9;
      for (const [p, r] of cam.pts) { lo = Math.min(lo, p[0] - r); hi = Math.max(hi, p[0] + r); }
      Object.assign(cam, { view, col, asp: 0, lo, hi });
      applyColours(col);
    },
    draw(m, t, effort, life, w, h) {
      if (!rig || !cam) return;
      if (width !== w || height !== h) {
        width = w;
        height = h;
        renderer.setSize(w, h, false);
      }
      const p = poseFrom(m, t, solve(m, t, effort, life));
      updateProps(m, p);

      const { c, dir, right, D } = camera(w / h);
      const eye = add(c, dir, D);
      threeCam.aspect = w / h;
      threeCam.near = Math.max(20, D - 300);
      threeCam.far = D + 420;
      threeCam.position.set(eye[0], eye[1], eye[2]);
      threeCam.lookAt(c[0], c[1], c[2]);
      threeCam.updateProjectionMatrix();

      const midX = (cam.lo + cam.hi) / 2;
      floorPlane.position.x = midX;
      keyLight.target.position.set(midX, 55, 0);
      keyLight.position.set(
        midX + dir[0] * 130 - right[0] * 95,
        215,
        dir[2] * 130 - right[2] * 95
      );
      rimLight.target.position.set(midX, 75, 0);
      rimLight.position.set(
        midX - dir[0] * 140 + right[0] * 75,
        155,
        -dir[2] * 140 + right[2] * 75
      );
      fillLight.position.set(
        midX + dir[0] * 100 + right[0] * 120,
        90,
        dir[2] * 100 + right[2] * 120
      );

      renderer.render(scene, threeCam);
      return p;
    },
    clear() {
      renderer.clear();
    },
    /** What the graphics chip is holding. For checks: it must not grow during a workout */
    held: () => ({ ...renderer.info.memory }),
    /** Where the joints, the ends of the hands and the lowest point of the body have ended up. For checks */
    where() {
      let low = Infinity;
      const v = new THREE.Vector3(), at = b => b.getWorldPosition(new THREE.Vector3()).toArray(), sides = rig.BONE.sides;
      const ends = sides.map(S => ({ hand: S.hand.getWorldPosition(new THREE.Vector3()), far: -1, p: null, of: new Set() }));
      sides.forEach((S, s) => S.hand.traverse(b => ends[s].of.add(b)));
      rig.root.traverse(o => {
        if (!o.isSkinnedMesh) return;
        const J = o.geometry.attributes.skinIndex;
        for (let i = 0; i < J.count; i++) {
          o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
          low = Math.min(low, v.y);
          for (const e of ends) if (e.of.has(o.skeleton.bones[J.getX(i)])) { const d = v.distanceTo(e.hand); if (d > e.far) { e.far = d; e.p = v.toArray(); } }
        }
      });
      return { low, wrists: sides.map(S => at(S.hand)), hips: sides.map(S => at(S.upLeg)), knees: sides.map(S => at(S.leg)), ankles: sides.map(S => at(S.foot)), tips: ends.map(e => e.p) };
    },
    stats() {
      return {
        sculptMs: rig?.sculptMs || 0,
        triangles: rig?.triangles || 0,
      };
    },
    destroy() {
      dropRig();
      clearGroup(kitGroup, true);
      clearGroup(dynGroup, false);
      clearGroup(loadGroup, true);
      clearGroup(pathGroup, false);
      rodGeo.dispose();
      sphereGeo.dispose();
      boxGeo.dispose();
      Object.values(propMats).forEach(m => m.dispose());
      shadowMat.dispose();
      floorPlane.geometry.dispose();
      renderer.dispose();
    },
  };
}
