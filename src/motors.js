import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Unitree publishes the motor type and gear ratio of every joint and says what the motors are made of,
// but not their drawings. The insides below are ours, sized by the published type.
const T75 = { type: '7519', R: 0.044 }, T60 = { type: '6010', R: 0.037 }, T50 = { type: '5019', R: 0.032 }, T40 = { type: '5010', R: 0.026 };
const SPEC = {
  hip_pitch: [T75, 22.5], hip_roll: [T75, 22.5], hip_yaw: [T75, 14.3], knee: [T75, 22.5], ankle_pitch: [T50, 16], ankle_roll: [T50, 16],
  waist_yaw: [T75, 14.3], waist_roll: [T60, 32], waist_pitch: [T60, 32],
  shoulder_pitch: [T60, 32], shoulder_roll: [T50, 16], shoulder_yaw: [T50, 16], elbow: [T50, 16], wrist_roll: [T50, 16], wrist_pitch: [T40, 16], wrist_yaw: [T40, 16],
};
// Where the motor sits (at) and where it goes when taken out (out), left side.
const PLACE = {
  hip_pitch: { at: [0, -0.03, 0], out: [0.02, 0.26, 0.06] }, hip_roll: { at: [0, 0, 0], out: [-0.3, 0.02, 0] }, hip_yaw: { at: [0, 0, 0.03], out: [0, 0.2, 0.02] },
  knee: { at: [0, -0.01, 0], out: [0, 0.23, 0] },
  ankle_pitch: { on: 'knee', at: [-0.006, 0, -0.149], out: [-0.33, 0, 0.02], axis: [1, 0, 0] }, ankle_roll: { on: 'knee', at: [-0.006, 0, -0.085], out: [-0.33, 0, 0.055], axis: [1, 0, 0] },
  waist_yaw: { at: [0, 0, -0.03], out: [-0.26, 0, 0] },
  waist_roll: { on: 'waist_pitch', at: [-0.013, 0.035, 0.043], out: [-0.42, 0.06, 0], axis: [1, 0, 0] }, waist_pitch: { on: 'waist_pitch', at: [-0.013, -0.035, 0.043], out: [-0.42, -0.06, 0], axis: [1, 0, 0] },
  shoulder_pitch: { at: [0, -0.03, -0.005], out: [0, 0.13, 0.2] }, shoulder_roll: { at: [0, 0, 0], out: [-0.26, 0, 0.02] }, shoulder_yaw: { at: [0, 0, 0.02], out: [0, 0.17, 0] },
  elbow: { at: [0, 0, 0], out: [0, 0.18, 0] }, wrist_roll: { at: [-0.03, 0, 0], out: [0, 0, 0.13] }, wrist_pitch: { at: [0, 0, 0], out: [0, 0.15, 0] }, wrist_yaw: { at: [0, 0, 0], out: [0, 0, 0.15] },
};

export const LAYERS = [
  ['Rear cap', 'Closes the motor and carries heat away. Four small fans of air inside the robot help it.'],
  ['Driver board', 'Switches current through the coils thousands of times a second and talks to the main computer.'],
  ['Encoder', 'Reads the exact angle. Unitree lists two of them in every joint.'],
  ['Stator', 'Steel teeth wound with copper. Current here makes the magnetic field. This part stands still.'],
  ['Rotor', 'A steel ring lined with magnets. It is the first thing that spins, fast and with little force.'],
  ['Sun and planet gears', 'The rotor turns the small gear in the middle, the three around it roll and slow the motion down.'],
  ['Ring gear', 'The fixed toothed ring the planets roll along.'],
  ['Planet carrier', 'Collects the slow, strong motion of the three planets.'],
  ['Crossed roller bearing', 'Rollers set at right angles to each other. One thin ring takes load from every direction.'],
  ['Output flange', 'The slow end. The next piece of the limb bolts on here.'],
  ['Screws', 'Sixteen hex socket screws hold one motor together, eight on each end.'],
];
LAYERS[0][1] = 'Closes the motor and carries heat away. Unitree lists local air cooling for the joints.';

const lathe = (pts, seg = 72) => new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg).rotateX(Math.PI / 2);
const ring = (r0, r1, z0, z1, b = 0.02, seg = 72) => lathe([[r0, z0 + b], [r0 + b, z0], [r1 - b, z0], [r1, z0 + b], [r1, z1 - b], [r1 - b, z1], [r0 + b, z1], [r0, z1 - b], [r0, z0 + b]], seg).toNonIndexed();
const flat = (g) => { g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals(); g.deleteAttribute('uv'); return g; };
// Deep places are darker, as if light could not reach them.
const shade = (g) => { const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)); c.fill(0.5 + 0.5 * Math.min(1, Math.max(0, (r - 0.12) / 0.75)), i * 3, i * 3 + 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
const merge = (list) => mergeGeometries(list.map((g) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g; }));
const around = (n, make) => Array.from({ length: n }, (_, i) => make(i).rotateZ((i / n) * Math.PI * 2));
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const teeth = (n, r, depth, inside) => {
  const pts = [];
  for (let i = 0; i < n; i++) for (const [f, k] of [[0, 0], [0.22, 1], [0.5, 1], [0.72, 0]]) { const a = ((i + f) / n) * Math.PI * 2, q = r + (inside ? -1 : 1) * depth * k; pts.push(new THREE.Vector2(Math.cos(a) * q, Math.sin(a) * q)); }
  return pts;
};
const extrude = (shape, z0, z1) => flat(new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1, curveSegments: 40 }).translate(0, 0, z0));
const hole = (shape, x, y, r) => shape.holes.push(new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true));
const gear = (n, r, bore, z0, z1) => { const s = new THREE.Shape(teeth(n, r, r * 0.16)); hole(s, 0, 0, bore); return extrude(s, z0, z1); };

function shapes() {
  const disc = (r, holes) => { const s = new THREE.Shape().absarc(0, 0, r, 0, Math.PI * 2, false); holes.forEach((h) => hole(s, ...h)); return s; };
  const bolts = (n, r, d) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r, d]);
  const stator = new THREE.Shape(teeth(24, 0.62, 0.0001)); // back iron
  stator.absarc(0, 0, 0.92, 0, Math.PI * 2, false);
  const annulus = (r0, r1) => { const s = new THREE.Shape().absarc(0, 0, r1, 0, Math.PI * 2, false); hole(s, 0, 0, r0); return s; };
  const outer = new THREE.Shape().absarc(0, 0, 0.96, 0, Math.PI * 2, false);
  outer.holes.push(new THREE.Path(teeth(48, 0.8, 0.05, true)));
  const S = 'steel', D = 'dark';
  return [
    [[0, 'alloy', merge([extrude(disc(1, [[0, 0, 0.2], ...bolts(8, 0.88, 0.05)]), -0.05, 0.03), ...around(28, () => box(0.3, 0.028, 0.09, 0.62, 0, -0.09))])]],
    [[1, 'pcb', extrude(disc(0.86, [[0, 0, 0.24], ...bolts(4, 0.76, 0.04)]), -0.015, 0.015)],
      [1, D, merge([...around(6, () => box(0.17, 0.15, 0.06, 0.5, 0, 0.045)), ...around(12, () => box(0.05, 0.08, 0.04, 0.7, 0, 0.035))])],
      [1, 'white', merge([box(0.24, 0.12, 0.1, -0.62, 0.2, -0.06), box(0.16, 0.1, 0.1, -0.62, -0.2, -0.06)])]],
    [[2, 'pcb', extrude(annulus(0.26, 0.5), -0.012, 0.012)], [2, S, ring(0.3, 0.44, 0.03, 0.07, 0.008)], [2, D, box(0.12, 0.1, 0.04, 0.42, 0, -0.03)]],
    [[3, S, merge([extrude(annulus(0.8, 0.94), -0.2, 0.2), ...around(24, () => box(0.2, 0.085, 0.4, 0.72, 0, 0)), ...around(24, () => box(0.035, 0.145, 0.41, 0.615, 0, 0))])],
      [3, 'copper', merge(around(24, () => { const g = new THREE.CapsuleGeometry(0.062, 0.34, 4, 10).rotateX(Math.PI / 2); return mergeGeometries([g.clone().translate(0.72, 0.045, 0), g.clone().translate(0.72, -0.045, 0)]); }))]],
    [[4, S, ring(0.42, 0.53, -0.19, 0.19, 0.012)], [4, 'magnet', merge(around(20, () => box(0.045, 0.13, 0.34, 0.545, 0, 0)))], [4, S, extrude(disc(0.44, [[0, 0, 0.16], ...bolts(6, 0.3, 0.06)]), -0.03, 0.01)]],
    [[5, 'brass', gear(16, 0.19, 0.1, -0.1, 0.1)]],
    [[6, S, extrude(outer, -0.1, 0.1)]],
    [[7, 'alloy', merge([extrude(disc(0.74, [[0, 0, 0.16]]), -0.03, 0.03), ...around(3, () => new THREE.CylinderGeometry(0.07, 0.07, 0.2, 24).rotateX(Math.PI / 2).translate(0.5, 0, -0.12))])]],
    [[8, S, merge([ring(0.82, 0.96, -0.08, 0.08), ring(0.6, 0.73, -0.08, 0.08)])], [8, 'white', merge(around(30, () => new THREE.CylinderGeometry(0.045, 0.045, 0.08, 14).rotateX(Math.PI / 4).translate(0.775, 0, 0)))]],
    [[9, 'alloy', extrude(disc(0.7, [[0, 0, 0.17], ...bolts(8, 0.55, 0.045), ...bolts(4, 0.33, 0.06)]), -0.05, 0.05)]],
  ];
}
const PLANET = () => gear(17, 0.25, 0.075, -0.1, 0.1);
const SCREW = () => {
  const head = new THREE.Shape().absarc(0, 0, 0.062, 0, Math.PI * 2, false);
  head.holes.push(new THREE.Path(Array.from({ length: 6 }, (_, i) => new THREE.Vector2(Math.cos((i / 6) * Math.PI * 2) * 0.032, Math.sin((i / 6) * Math.PI * 2) * 0.032))));
  return merge([extrude(head, 0, 0.06), new THREE.CylinderGeometry(0.032, 0.032, 0.2, 14).rotateX(Math.PI / 2).translate(0, 0, -0.1), new THREE.CylinderGeometry(0.06, 0.06, 0.012, 20).rotateX(Math.PI / 2).translate(0, 0, 0.006)]);
};
const REST = [-0.42, -0.32, -0.25, -0.02, -0.02, 0.24, 0.24, 0.36, 0.42, 0.52]; // along the axis, in radii
const GAP = 0.5;

export function makeMotors(robot) {
  const group = new THREE.Group();
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const paint = {
    steel: std({ color: '#aab0b7', metalness: 0.9, roughness: 0.3 }), alloy: std({ color: '#d5d9de', metalness: 0.75, roughness: 0.34 }), dark: std({ color: '#1b1d21', roughness: 0.5 }),
    pcb: std({ color: '#14694c', roughness: 0.42 }), white: std({ color: '#f1f2f0', roughness: 0.4 }), copper: std({ color: '#d0743a', metalness: 0.8, roughness: 0.32 }), magnet: std({ color: '#3a3f49', metalness: 0.6, roughness: 0.35 }), brass: std({ color: '#d8b25a', metalness: 0.85, roughness: 0.3 }),
  };
  const list = [...robot.joints.values()].map((joint) => {
    const side = joint.id.match(/^(left|right)_/)?.[1];
    const kind = joint.id.replace(/^(left|right)_/, '');
    const f = side === 'right' ? -1 : 1;
    const { on, at, out, axis } = PLACE[kind];
    const [{ type, R }, ratio] = SPEC[kind];
    const v = (a) => new THREE.Vector3(a[0], a[1] * f, a[2]);
    return { joint, kind, type, ratio, R, frame: on ? robot.joints.get(side ? `${side}_${on}` : on).body : joint.mount, at: v(at), out: v(out), turn: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis ? new THREE.Vector3(...axis) : joint.axis), centre: new THREE.Vector3(), base: new THREE.Matrix4() };
  });
  const n = list.length;
  const make = (geometry, material, per, layer) => {
    const m = new THREE.InstancedMesh(shade(geometry), paint[material].clone(), n * per);
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    m.userData = { layer, per };
    for (let i = 0; i < n * per; i++) m.setColorAt(i, white);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
    return m;
  };
  const white = new THREE.Color('#ffffff');
  const solids = shapes().flat().map(([layer, material, g]) => make(g, material, 1, layer));
  const planets = make(PLANET(), 'brass', 3, 5);
  const screws = make(SCREW(), 'steel', 16, 10);
  const all = [...solids, planets, screws];

  const M = new THREE.Matrix4(), A = new THREE.Matrix4(), B = new THREE.Matrix4(), S = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), ZA = new THREE.Vector3(0, 0, 1);
  const z = (i, m) => REST[i] + (i - 4.5) * GAP * m;
  const spin = (layer, k) => (layer === 4 ? k.joint.angle * k.ratio : layer === 7 || layer === 9 ? k.joint.angle : 0);
  const update = (allOut, allSpread) => {
    group.visible = list.some((k) => (k.show ?? 0) > 0.01);
    if (!group.visible) return;
    list.forEach((k, i) => {
      const out = Math.max(allOut, k.o ?? 0), spread = Math.max(allSpread, k.o ?? 0);
      k.spread = spread;
      P.copy(k.out).multiplyScalar(out).add(k.at);
      k.base.multiplyMatrices(k.frame.matrixWorld, A.compose(P, k.turn, ONE)).multiply(S.makeScale(k.R * (k.show ?? 0), k.R * (k.show ?? 0), k.R * (k.show ?? 0)));
      k.centre.setFromMatrixPosition(k.base);
      for (const m of solids) {
        const { layer } = m.userData;
        const a = layer === 5 ? k.joint.angle * k.ratio : spin(layer, k);
        m.setMatrixAt(i, M.multiplyMatrices(k.base, B.compose(P.set(0, 0, z(layer, spread)), Q.setFromAxisAngle(ZA, a), ONE)));
      }
      for (let p = 0; p < 3; p++) {
        const a = k.joint.angle + (p / 3) * Math.PI * 2;
        planets.setMatrixAt(i * 3 + p, M.multiplyMatrices(k.base, B.compose(P.set(Math.cos(a) * 0.5, Math.sin(a) * 0.5, z(5, spread)), Q.setFromAxisAngle(ZA, -k.joint.angle * k.ratio * 0.6), ONE)));
      }
      for (let s = 0; s < 16; s++) {
        const front = s >= 8, a = ((s % 8) / 8) * Math.PI * 2, r = front ? 0.55 : 0.88;
        const h = front ? z(9, spread) + 0.06 + spread * 0.42 : z(0, spread) - 0.06 - spread * 0.42;
        Q.setFromAxisAngle(front ? ZA : P.set(1, 0, 0), front ? 0 : Math.PI);
        screws.setMatrixAt(i * 16 + s, M.multiplyMatrices(k.base, B.compose(P.set(Math.cos(a) * r, Math.sin(a) * r, h), Q, ONE)));
      }
    });
    for (const m of all) { m.instanceMatrix.needsUpdate = true; m.boundingSphere = null; }
  };
  const point = (k, layer, spread = k.spread) => (layer === 10 ? P.set(0.55, 0, z(9, spread) + 0.06 + spread * 0.42) : P.set(0, 0, z(layer, spread))).clone().applyMatrix4(k.base);
  let lit = null;
  const glow = (id, layer) => {
    const key = id ? `${id}/${layer}` : null;
    if (key === lit) return;
    lit = key;
    for (const m of all) for (let i = 0; i < m.count; i++) m.setColorAt(i, id && list[(i / m.userData.per) | 0].joint.id === id && m.userData.layer === layer ? ORANGE : white);
    for (const m of all) m.instanceColor.needsUpdate = true;
  };
  const ORANGE = new THREE.Color('#ff7a4d');
  const pick = (ray) => {
    if (!group.visible) return null;
    const hit = ray.intersectObjects(all, false)[0];
    return hit ? { distance: hit.distance, joint: list[(hit.instanceId / hit.object.userData.per) | 0].joint.id, layer: hit.object.userData.layer } : null;
  };
  return { group, list, update, point, glow, pick, pieces: n * (10 + 3 + 16 - 1) + n };
}
