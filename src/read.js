// Turns a STEP, IGES, STL, OBJ or GLB file into separate parts. Runs in a worker, the file stays on the device.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const MOST = 3000; // parts on screen
const CREASE = Math.cos(0.6);

// Triangles that share corners belong to the same solid.
export function split(pos) {
  const n = pos.length / 3, corner = new Uint32Array(n), id = new Map(), par = [];
  let size = 0;
  for (let i = 0; i < pos.length; i++) size = Math.max(size, Math.abs(pos[i]));
  const k = 2e5 / (size || 1);
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(pos[i * 3] * k)},${Math.round(pos[i * 3 + 1] * k)},${Math.round(pos[i * 3 + 2] * k)}`;
    let v = id.get(key);
    if (v === undefined) { v = par.length; id.set(key, v); par.push(v); }
    corner[i] = v;
  }
  const find = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let i = 0; i < n; i += 3) { par[find(corner[i])] = find(corner[i + 1]); par[find(corner[i + 1])] = find(corner[i + 2]); }
  const sets = new Map();
  for (let i = 0; i < n; i += 3) { const r = find(corner[i]); let s = sets.get(r); if (!s) sets.set(r, s = []); s.push(i / 3); }
  const list = [...sets.values()].sort((a, b) => b.length - a.length);
  if (list.length > MOST) list.push(list.splice(MOST - 1).flat());
  return { list, corner };
}

// Smooth where faces meet softly, keep hard edges hard.
function solid(pos, tris, corner) {
  const P = new Float32Array(tris.length * 9), N = new Float32Array(tris.length * 9), F = [], at = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  tris.forEach((t, i) => {
    P.set(pos.subarray(t * 9, t * 9 + 9), i * 9);
    a.fromArray(P, i * 9); b.fromArray(P, i * 9 + 3); c.fromArray(P, i * 9 + 6);
    F.push(b.sub(a).cross(c.sub(a)).clone());
    for (let k = 0; k < 3; k++) { const v = corner[t * 3 + k]; let l = at.get(v); if (!l) at.set(v, l = []); l.push(i * 3 + k); }
  });
  const U = F.map((f) => f.clone().normalize());
  for (const l of at.values()) for (const p of l) {
    const u = U[(p / 3) | 0];
    a.set(0, 0, 0);
    for (const q of l) if (u.dot(U[(q / 3) | 0]) >= CREASE) a.add(F[(q / 3) | 0]);
    a.normalize().toArray(N, p * 3);
  }
  return { pos: P, nor: N, idx: null };
}
const cut = (pos, name, color) => { const { list, corner } = split(pos); return list.filter((t) => t.length > 3 || list.length < 9).map((t, i) => ({ name: list.length > 1 ? `${name} ${i + 1}` : name, color, ...solid(pos, t, corner) })); };

function fromScene(scene, scale) {
  scene.updateMatrixWorld(true);
  const found = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    if (!g.attributes.position?.count) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    const pos = Float32Array.from(g.attributes.position.array, (v) => v * scale);
    found.push({ pos, name: o.name || o.parent?.name || 'Part', color: m?.color && !m.map ? m.color.toArray() : null });
  });
  return found.length > 40 ? found.map(({ pos, name, color }) => ({ name, color, ...solid(pos, Array.from({ length: pos.length / 9 }, (_, i) => i), split(pos).corner) })) : found.flatMap(({ pos, name, color }) => cut(pos, name, color));
}

async function reader() {
  const [{ default: start }, { default: wasm }] = await Promise.all([import('occt-import-js'), import('occt-import-js/dist/occt-import-js.wasm?url')]);
  return start({ locateFile: () => wasm });
}
export async function cad(kind, bytes, occt, fine = { linearDeflection: 0.002, angularDeflection: 0.5 }) {
  occt ??= await reader();
  const how = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', ...fine };
  const r = kind === 'iges' ? occt.ReadIgesFile(bytes, how) : occt.ReadStepFile(bytes, how);
  if (!r.success) throw new Error('This file could not be read. Export it again as STEP AP214 or AP242.');
  const parts = [];
  const tidy = (t) => t.replace(/_/g, ' ').replace(/\s+v\d+$/i, '').replace(/\s+/g, ' ').trim();
  const dull = /^(solid|extruded|compound|component|part|body|shell|user library|[\d ]|$)/i;
  const visit = (node, above) => {
    const here = tidy(node.name), name = here && !dull.test(here) ? here : above || here;
    node.meshes.forEach((i) => {
      const m = r.meshes[i], pos = new Float32Array(m.attributes.position.array), idx = new Uint32Array(m.index.array);
      const piece = tidy(m.name), own = !piece || piece === name || dull.test(piece) ? (node.meshes.length > 1 ? `${name}, piece` : name) : name && node.meshes.length > 1 ? `${name}, ${piece}` : piece;
      let col = null;
      if (m.brep_faces?.some((f) => f.color)) {
        col = new Float32Array(pos.length).fill(0.6);
        const base = m.color ?? [0.6, 0.62, 0.65];
        for (const f of m.brep_faces) for (let t = f.first; t <= f.last; t++) for (let k = 0; k < 3; k++) col.set(f.color ?? base, idx[t * 3 + k] * 3);
      }
      parts.push({ name: own || 'Part', color: m.color ?? null, pos, nor: m.attributes.normal ? new Float32Array(m.attributes.normal.array) : null, idx, col });
    });
    node.children.forEach((c) => visit(c, name));
  };
  visit(r.root, '');
  return parts.slice(0, MOST);
}

// STL and OBJ have no units. A whole model under 3 mm is a model in metres, as robot files are.
const metres = (v) => (v.reduce((a, x) => Math.max(a, Math.abs(x)), 0) < 3 ? 1000 : 1);

export async function read(name, buffer) {
  const kind = name.split('.').pop().toLowerCase(), stem = name.replace(/\.[^.]+$/, '');
  if (kind === 'step' || kind === 'stp') return { up: 'z', unit: 'mm', parts: await cad('step', new Uint8Array(buffer)) };
  if (kind === 'iges' || kind === 'igs') return { up: 'z', unit: 'mm', parts: await cad('iges', new Uint8Array(buffer)) };
  if (kind === 'stl') {
    let g;
    try { g = new STLLoader().parse(buffer); } catch { throw new Error('This STL could not be read.'); }
    const pos = new Float32Array(g.attributes.position.array), k = metres(pos);
    return { up: 'z', unit: k > 1 ? 'm' : '', parts: cut(pos.map((v) => v * k), stem, null) };
  }
  if (kind === 'obj') {
    const o = new OBJLoader().parse(new TextDecoder().decode(buffer)), k = metres(new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()).toArray());
    return { up: 'y', unit: k > 1 ? 'm' : '', parts: fromScene(o, k) };
  }
  if (kind === 'glb') {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const g = await loader.parseAsync(buffer, '').catch((e) => { throw new Error(/draco/i.test(e.message) ? 'This GLB is packed with Draco. Export it without compression and try again.' : 'This GLB could not be read.'); });
    const size = Math.max(...new THREE.Box3().setFromObject(g.scene).getSize(new THREE.Vector3()).toArray());
    return { up: 'y', unit: 'mm', parts: fromScene(g.scene, size > 20 ? 1 : 1000) }; // metres by the book, but many CAD exports write millimetres
  }
  throw new Error('That file type is not supported. Use STEP, IGES, STL, OBJ or GLB.');
}

// The tightest box around a part, its centre, and a fingerprint that is the same for every copy.
export function measure(p) {
  const { pos, idx } = p, n = pos.length / 3, mean = [0, 0, 0];
  for (let i = 0; i < pos.length; i++) mean[i % 3] += pos[i] / n;
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) for (let b = a; b < 3; b++) m[a][b] += (pos[i * 3 + a] - mean[a]) * (pos[i * 3 + b] - mean[b]);
  m[1][0] = m[0][1]; m[2][0] = m[0][2]; m[2][1] = m[1][2];
  const e = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; // columns become the main directions
  for (let pass = 0; pass < 24; pass++) for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(m[a][b]) < 1e-12 * (m[a][a] + m[b][b])) continue;
    const t = 0.5 * Math.atan2(2 * m[a][b], m[b][b] - m[a][a]), c = Math.cos(t), s = Math.sin(t);
    for (let k = 0; k < 3; k++) { const x = m[k][a], y = m[k][b]; m[k][a] = c * x - s * y; m[k][b] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = m[a][k], y = m[b][k]; m[a][k] = c * x - s * y; m[b][k] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = e[k][a], y = e[k][b]; e[k][a] = c * x - s * y; e[k][b] = s * x + c * y; }
  }
  const box = (axes) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], lean = [0, 0, 0];
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
      const v = pos[i * 3] * axes[a][0] + pos[i * 3 + 1] * axes[a][1] + pos[i * 3 + 2] * axes[a][2], d = v - (mean[0] * axes[a][0] + mean[1] * axes[a][1] + mean[2] * axes[a][2]);
      if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; lean[a] += d ** 3;
    }
    return { axes, lo, hi, lean, size: hi.map((h, a) => h - lo[a]) };
  };
  const plain = box([[1, 0, 0], [0, 1, 0], [0, 0, 1]]), main = box([0, 1, 2].map((a) => e.map((row) => row[a])));
  const vol = (b) => b.size.reduce((a, s) => a * (s + 1e-6), 1), best = vol(main) < vol(plain) * 0.93 ? main : plain;
  const mid = best.lo.map((l, a) => (l + best.hi[a]) / 2);
  p.centre = [0, 1, 2].map((k) => best.axes.reduce((s, ax, a) => s + ax[k] * mid[a], 0));
  p.half = plain.size.map((s) => s / 2);
  p.off = [0, 1, 2].map((k) => (plain.lo[k] + plain.hi[k]) / 2 - p.centre[k]);
  const order = [0, 1, 2].sort((a, b) => best.size[b] - best.size[a]);
  p.size = order.map((a) => best.size[a]);
  p.axes = order.map((a) => best.axes[a].map((v) => (best.lean[a] < 0 ? -v : v)));
  let area = 0;
  const at = (i) => (idx ? idx[i] : i) * 3, count = idx ? idx.length : n;
  for (let i = 0; i < count; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2), u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), v = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  p.key = [...p.size, Math.sqrt(area)].map((v) => Math.log(v + 0.02));
  for (let i = 0; i < pos.length; i++) pos[i] -= p.centre[i % 3];
  return p;
}

if (typeof WorkerGlobalScope !== 'undefined') self.onmessage = async ({ data }) => {
  try {
    const r = await read(data.name, data.buffer);
    if (!r.parts.length) throw new Error('There is no 3D shape in this file.');
    r.parts.forEach(measure);
    self.postMessage(r, r.parts.flatMap((p) => [p.pos, p.nor, p.idx, p.col].filter(Boolean).map((a) => a.buffer)));
  } catch (e) { self.postMessage({ error: e.message || 'This file could not be read.' }); }
};
