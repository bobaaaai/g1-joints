import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// What the white panels hide. Unitree does not publish it, so the frame, the computer and the cables are our
// drawing. They follow the real joints: every beam runs from one motor to the next.
const V = (a) => new THREE.Vector3(...a);
const clean = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; };
const join = (list) => { const g = mergeVertices(mergeGeometries(list.map(clean))); const n = g.attributes.position.count; g.setAttribute('sky', new THREE.BufferAttribute(new Uint8Array(n * 2).fill(235), 2, true)); g.computeBoundingSphere(); return g; };
const Z = new THREE.Vector3(0, 0, 1);
const ring = (at, axis, r, w = 0.012, t = 0.005) => {
  const s = new THREE.Shape().absarc(0, 0, r, 0, Math.PI * 2, false); s.holes.push(new THREE.Path().absarc(0, 0, r - t, 0, Math.PI * 2, true));
  return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelSize: 0.0008, bevelThickness: 0.0008, bevelSegments: 1, curveSegments: 40 }).translate(0, 0, -w / 2).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Z, V(axis).normalize())).translate(...at);
};
// A flat bar with holes, from a to b. "wide" says which way its broad side runs.
const bar = (a, b, w, t, wide = [1, 0, 0]) => {
  const A = V(a), B = V(b), y = B.clone().sub(A), L = y.length(); y.normalize();
  const x = V(wide).addScaledVector(y, -V(wide).dot(y)).normalize(), z = new THREE.Vector3().crossVectors(x, y);
  const s = new THREE.Shape(), h = w / 2; s.moveTo(-h, 0); s.lineTo(h, 0); s.lineTo(h * 0.8, L); s.lineTo(-h * 0.8, L); s.closePath();
  const n = Math.floor(L / (w * 1.15));
  for (let i = 0; i < n; i++) s.holes.push(new THREE.Path().absarc(0, (L * (i + 0.5)) / n, w * 0.27, 0, Math.PI * 2, true));
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelSize: 0.0006, bevelThickness: 0.0006, bevelSegments: 1, curveSegments: 18 }).translate(0, 0, -t / 2).applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(A));
};
const rod = (a, b, r) => { const A = V(a), B = V(b), d = B.clone().sub(A); return new THREE.CylinderGeometry(r, r, d.length(), 14).translate(0, d.length() / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...a); };
const cable = (pts, r = 0.0022) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), 40, r, 8);
const slab = (w, h, d, at) => new THREE.BoxGeometry(w, h, d).translate(...at);

// Two side plates, spacers between them, rings around the motors, cables along the inside.
const limb = (a, b, { gap, w, across, wide, ra, axisA, rb, axisB }) => {
  const side = (k) => a.map((v, i) => v + across[i] * gap * k), end = (k) => b.map((v, i) => v + across[i] * gap * k), mid = (k, t) => side(k).map((v, i) => v + (end(k)[i] - v) * t);
  return {
    alloy: [bar(side(1), end(1), w, 0.0035, wide), bar(side(-1), end(-1), w, 0.0035, wide), ...[0.28, 0.5, 0.72].map((t) => rod(mid(1, t), mid(-1, t), 0.0035)), ring(a, axisA, ra), ring(b, axisB, rb)],
    cable: [0.55, 0.15, -0.35].map((k, i) => cable([mid(k, 0.02), mid(k * 1.3, 0.35).map((v, n) => v + wide[n] * (0.006 + i * 0.004)), mid(k, 0.7), mid(k, 0.98)])),
  };
};
const LINKS = {
  hip_roll_link: ['Upper thigh frame', limb([0.004, 0, -0.012], [0.025, 0, -0.108], { gap: 0.03, w: 0.03, across: [0, 1, 0], wide: [1, 0, 0], ra: 0.041, axisA: [1, 0, 0], rb: 0.04, axisB: [0, 0, 1] })],
  hip_yaw_link: ['Thigh frame', limb([-0.004, 0, -0.022], [-0.078, 0.002, -0.177], { gap: 0.024, w: 0.03, across: [0, 1, 0], wide: [1, 0, 0], ra: 0.034, axisA: [0, 0, 1], rb: 0.036, axisB: [0, 1, 0] })],
  knee_link: ['Shin frame', limb([0, 0, -0.012], [0, 0, -0.288], { gap: 0.019, w: 0.026, across: [0, 1, 0], wide: [1, 0, 0], ra: 0.027, axisA: [0, 1, 0], rb: 0.012, axisB: [0, 1, 0] })],
  shoulder_roll_link: ['Upper arm frame', limb([0, 0.003, -0.012], [0, 0.006, -0.098], { gap: 0.022, w: 0.022, across: [0, 1, 0], wide: [1, 0, 0], ra: 0.028, axisA: [1, 0, 0], rb: 0.027, axisB: [0, 0, 1] })],
  shoulder_yaw_link: ['Elbow frame', limb([0.001, 0, -0.01], [0.0157, 0, -0.08], { gap: 0.02, w: 0.02, across: [0, 1, 0], wide: [1, 0, 0], ra: 0.026, axisA: [0, 0, 1], rb: 0.026, axisB: [0, 1, 0] })],
  elbow_link: ['Forearm frame', limb([0.008, 0.001, -0.002], [0.094, 0.002, -0.01], { gap: 0.02, w: 0.022, across: [0, 1, 0], wide: [0, 0, 1], ra: 0.026, axisA: [0, 1, 0], rb: 0.026, axisB: [1, 0, 0] })],
};
const hoop = (z, rx, ry) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[1, 0.35], [0.95, 0.75], [0.3, 1], [-0.6, 0.92], [-1, 0.4], [-1, -0.4], [-0.6, -0.92], [0.3, -1], [0.95, -0.75], [1, -0.35]].map(([x, y]) => new THREE.Vector3(0.004 + x * rx, y * ry, z)), false), 70, 0.0036, 10);
const TORSO = {
  alloy: [
    ...[1, -1].map((k) => bar([-0.046, 0.017 * k, 0.04], [-0.044, 0.014 * k, 0.285], 0.026, 0.004, [1, 0, 0])), ...[0.07, 0.115, 0.16, 0.205, 0.25].map((z) => rod([-0.045, 0.017, z], [-0.045, -0.017, z], 0.0045)),
    bar([-0.03, -0.09, 0.262], [-0.03, 0.09, 0.262], 0.028, 0.005, [1, 0, 0]), bar([0.034, -0.072, 0.268], [0.034, 0.072, 0.268], 0.02, 0.004, [1, 0, 0]), ...[1, -1].map((k) => bar([-0.034, 0.05 * k, 0.266], [0.036, 0.05 * k, 0.27], 0.018, 0.004, [0, 1, 0])),
    hoop(0.215, 0.056, 0.066), hoop(0.14, 0.056, 0.05), hoop(0.075, 0.05, 0.052), ...[1, -1].map((k) => rod([0.055, 0.022 * k, 0.072], [0.036, 0.03 * k, 0.266], 0.0034)),
    ...[1, -1].map((k) => ring([0.004, 0.07 * k, 0.24], [0, 1, 0], 0.037, 0.012)), ring([0.004, 0, 0.292], [0, 0, 1], 0.034, 0.01), slab(0.075, 0.11, 0.005, [-0.004, 0, 0.022]),
  ],
  dark: [slab(0.024, 0.074, 0.088, [0.022, -0.012, 0.172]), ...Array.from({ length: 11 }, (_, i) => slab(0.01, 0.0022, 0.074, [0.039, -0.043 + i * 0.0062, 0.172]))],
  pcb: [slab(0.0025, 0.086, 0.1, [0.0085, -0.012, 0.172])],
  cable: [[0.03, 0.05], [-0.03, -0.05]].flatMap(([y, y2]) => [0, 1, 2].map((i) => cable([[0.0, y * 0.4, 0.13 - i * 0.006], [-0.028, y * (0.9 + i * 0.12), 0.15 + i * 0.012], [-0.026, y2 * 0.9, 0.215], [-0.006, y2 * 1.15, 0.238 + i * 0.004]]))).concat([0, 1, 2, 3].map((i) => cable([[0.0, -0.02 + i * 0.012, 0.125], [-0.02, -0.018 + i * 0.012, 0.085], [-0.022, -0.012 + i * 0.008, 0.03]])), [cable([[0.01, 0.052, 0.14], [0.012, 0.035, 0.125], [0.014, 0.02, 0.135]], 0.004)]),
};
export function frames() {
  const out = {};
  const put = (link, name, note, set) => { out[link] = { name, note, sets: Object.fromEntries(Object.entries(set).map(([k, l]) => [k, join(l)])) }; };
  for (const side of ['left', 'right']) for (const [key, [name, set]] of Object.entries(LINKS)) put(`${side}_${key}`, name, 'The bone inside the panel. It carries the load from one motor to the next, with cables running through it. Take it off and everything below comes with it.', set);
  put('torso_link', 'Chest frame', 'Spine, shoulder beam and ribs. Arms, head, battery and the computer all hang on it. The black box with fins is the computer.', TORSO);
  return out;
}
