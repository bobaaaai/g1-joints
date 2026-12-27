import * as THREE from 'three';
import text from './model/g1.xml?raw';
import packed from './model/parts.bin?url';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { partInfo, GAPS } from './parts.js';

const nums = (s) => s.trim().split(/\s+/).map(Number);

async function unpack(onProgress) {
  let bytes;
  if (packed.startsWith('data:')) {
    const s = atob(packed.slice(packed.indexOf(',') + 1));
    bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
  } else {
    const res = await fetch(packed);
    if (!res.ok) throw new Error(`model ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 2218707;
    const parts = [];
    let got = 0;
    for (const reader = res.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      onProgress(Math.min(1, got / total));
    }
    bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  }
  // Some servers already undo the gzip.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// link name -> its separate solids
function readSolids(buffer) {
  const size = new Uint32Array(buffer, 0, 1)[0];
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const base = 4 + Math.ceil(size / 4) * 4;
  const out = new Map();
  for (const m of head) {
    const q = new Uint16Array(buffer, base + m.p, m.count * 3);
    const pos = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) pos[i] = m.lo[i % 3] + (q[i] / 65535) * (m.hi[i % 3] - m.lo[i % 3]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const raw = new Int16Array(buffer, base + m.n16, m.count * 4), nor = new Float32Array(m.count * 3);
    for (let i = 0; i < m.count; i++) for (let k = 0; k < 3; k++) nor[i * 3 + k] = raw[i * 4 + k] / 32704;
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const sky = new Uint8Array(m.count * 2); // open sky: the part alone, and with its neighbours
    for (let i = 0; i < m.count; i++) { sky[i * 2] = raw[i * 4 + 3] & 255; sky[i * 2 + 1] = (raw[i * 4 + 3] >> 8) & 255; }
    g.setAttribute('sky', new THREE.BufferAttribute(sky, 2, true));
    g.setIndex(new THREE.BufferAttribute(new (m.wide ? Uint32Array : Uint16Array)(buffer, base + m.i, m.tris), 1));
    g.computeBoundingSphere();
    if (!out.has(m.link)) out.set(m.link, []);
    out.get(m.link).push({ geometry: g, n: m.n, size: m.hi.map((h, k) => Math.round((h - m.lo[k]) * 1000)) });
  }
  return out;
}

// Bodies, joints, limits, torques and masses are read from the MuJoCo file as is.
export async function loadRobot(materials, onProgress = () => {}) {
  const solids = readSolids(await unpack(onProgress));
  const xml = new DOMParser().parseFromString(text, 'text/xml');

  const torque = new Map();
  for (const a of xml.querySelectorAll('actuator > position')) {
    torque.set(a.getAttribute('joint'), nums(a.getAttribute('forcerange'))[1]);
  }

  const joints = new Map();
  const meshes = [];
  const mounts = [];
  const place = (node, el) => {
    if (el.hasAttribute('pos')) node.position.fromArray(nums(el.getAttribute('pos')));
    if (el.hasAttribute('quat')) {
      const [w, x, y, z] = nums(el.getAttribute('quat'));
      node.quaternion.set(x, y, z, w).normalize();
    }
  };
  const build = (el, owner) => {
    const mount = new THREE.Group();
    place(mount, el);
    const body = new THREE.Group(); // turns around the joint axis
    body.name = el.getAttribute('name');
    mount.add(body);
    let self = owner;
    let mass = 0;
    for (const c of el.children) {
      if (c.tagName === 'inertial') mass = Number(c.getAttribute('mass'));
      if (c.tagName === 'joint') {
        const id = c.getAttribute('name').replace(/_joint$/, '');
        const [min, max] = nums(c.getAttribute('range'));
        self = { id, min, max, axis: new THREE.Vector3(...nums(c.getAttribute('axis'))), torque: torque.get(`${id}_joint`), body, mount, angle: 0, mass: 0 };
        body.userData.joint = id;
        joints.set(id, self);
        const g = GAPS[id.replace(/^(left|right)_/, '')];
        mounts.push({ mount, home: mount.position.clone(), gap: new THREE.Vector3(g[0], g[1] * (id.startsWith('right') ? -1 : 1), g[2]) });
      }
    }
    for (const c of el.children) {
      if (c.tagName === 'geom' && c.getAttribute('class') === 'visual') {
        const name = c.getAttribute('mesh');
        const list = solids.get(name);
        for (const { geometry, n, size } of list) {
          const info = partInfo(name, n);
          const mesh = new THREE.Mesh(geometry, materials(name, c.getAttribute('material'), info.finish).clone());
          mesh.name = n ? `${name}.${n}` : name;
          place(mesh, c);
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.userData = { joint: self?.id ?? null, link: body.name, part: { ...info, size }, home: mesh.position.clone(), move: new THREE.Vector3(...info.move) };
          meshes.push(mesh);
          body.add(mesh);
        }
        const ghost = { geometry: list.length > 1 ? mergeGeometries(list.map((x) => x.geometry)) : list[0].geometry, position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
        place(ghost, c);
        (body.userData.ghosts ??= []).push(ghost);
      }
      if (c.tagName === 'body') {
        const child = build(c, self);
        body.add(child.mount);
        mass += child.mass;
      }
    }
    if (self && self.body === body) self.mass = mass; // everything this joint has to move
    return { mount, mass };
  };

  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2; // MuJoCo is Z up
  const pelvis = build(xml.querySelector('worldbody > body'), null);
  pelvis.mount.position.set(0, 0, 0);
  root.add(pelvis.mount);

  const set = (joint, angle) => {
    joint.angle = angle;
    joint.body.quaternion.setFromAxisAngle(joint.axis, angle);
  };

  // The outermost points of each sole are enough to stand the robot on the floor.
  const soles = ['left', 'right'].map((side) => {
    const { body } = joints.get(`${side}_ankle_roll`);
    const p = body.userData.ghosts[0].geometry.attributes.position;
    const best = Array.from({ length: 60 }, () => ({ d: -Infinity, v: new THREE.Vector3() }));
    const v = new THREE.Vector3();
    const dirs = best.map((_, i) => {
      const y = 1 - (2 * (i + 0.5)) / best.length, r = Math.sqrt(1 - y * y), t = i * 2.39996;
      return new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), y);
    });
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      dirs.forEach((dir, k) => { const d = dir.dot(v); if (d > best[k].d) { best[k].d = d; best[k].v.copy(v); } });
    }
    return { body, points: best.map((b) => b.v) };
  });
  const probe = new THREE.Vector3();
  const lowest = () => {
    root.updateMatrixWorld(true);
    let low = Infinity;
    for (const { body, points } of soles) for (const p of points) low = Math.min(low, probe.copy(p).applyMatrix4(body.matrixWorld).y);
    return low;
  };
  // Stand on the floor: the pelvis goes as high as the lowest sole needs.
  const ground = () => { pelvis.mount.position.z -= lowest(); root.updateMatrixWorld(true); };

  // First the covers come off, then the links move apart. Motors follow in motors.js.
  const span = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const gaps = (k) => { for (const m of mounts) m.mount.position.copy(m.home).addScaledVector(m.gap, k); };
  const explode = (x) => {
    const covers = span(x, 0, 0.55);
    for (const m of meshes) if (m.userData.home && !m.userData.fly && !m.userData.gone) m.position.copy(m.userData.home).addScaledVector(m.userData.move, Math.max(covers, m.userData.off ?? 0));
    gaps(1.3 * span(x, 0.12, 0.75));
    return { out: span(x, 0.28, 0.85), spread: span(x, 0.5, 1) };
  };
  return { root, pelvis: pelvis.mount, joints, meshes, set, ground, lowest, gaps, explode, mass: pelvis.mass };
}
