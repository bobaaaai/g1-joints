import * as THREE from 'three';
import text from './model/g1.xml?raw';
import packed from './model/g1.bin?url';

const nums = (s) => s.trim().split(/\s+/).map(Number);

async function unpack(onProgress) {
  let bytes;
  if (packed.startsWith('data:')) {
    const s = atob(packed.slice(packed.indexOf(',') + 1));
    bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
  } else {
    const res = await fetch(packed);
    if (!res.ok) throw new Error(`model ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 1433358;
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

function readGeometries(buffer) {
  const size = new Uint32Array(buffer, 0, 1)[0];
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const base = 4 + Math.ceil(size / 4) * 4;
  const out = new Map();
  for (const [name, m] of Object.entries(head)) {
    const q = new Uint16Array(buffer, base + m.p, m.count * 3);
    const pos = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) pos[i] = m.lo[i % 3] + (q[i] / 65535) * (m.hi[i % 3] - m.lo[i % 3]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const n = new THREE.InterleavedBuffer(new Int8Array(buffer, base + m.n, m.count * 4), 4);
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(n, 3, 0, true));
    g.setIndex(new THREE.BufferAttribute(new (m.wide ? Uint32Array : Uint16Array)(buffer, base + m.i, m.tris), 1));
    g.computeBoundingSphere();
    out.set(name, g);
  }
  return out;
}

// Bodies, joints, limits, torques and masses are read from the MuJoCo file as is.
export async function loadRobot(materials, onProgress = () => {}) {
  const geometries = readGeometries(await unpack(onProgress));
  const xml = new DOMParser().parseFromString(text, 'text/xml');

  const torque = new Map();
  for (const a of xml.querySelectorAll('actuator > position')) {
    torque.set(a.getAttribute('joint'), nums(a.getAttribute('forcerange'))[1]);
  }

  const joints = new Map();
  const meshes = [];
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
      }
    }
    for (const c of el.children) {
      if (c.tagName === 'geom' && c.getAttribute('class') === 'visual') {
        const name = c.getAttribute('mesh');
        const mesh = new THREE.Mesh(geometries.get(name), materials(name, c.getAttribute('material')).clone());
        mesh.name = name;
        place(mesh, c);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.joint = self?.id ?? null;
        meshes.push(mesh);
        body.add(mesh);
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
    const p = geometries.get(`${side}_ankle_roll_link`).attributes.position;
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
  const ground = () => {
    root.position.y = 0;
    root.updateMatrixWorld(true);
    let low = Infinity;
    for (const { body, points } of soles) for (const p of points) low = Math.min(low, probe.copy(p).applyMatrix4(body.matrixWorld).y);
    root.position.y = -low;
    root.updateMatrixWorld(true);
  };
  return { root, joints, meshes, set, ground, mass: pelvis.mass };
}
