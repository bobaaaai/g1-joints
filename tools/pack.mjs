// STL from MuJoCo Menagerie -> one small quantised file: smooth normals, fewer triangles.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
// git clone https://github.com/google-deepmind/mujoco_menagerie next to this folder's parent, or pass a path.
const dir = path.resolve(process.argv[2] ?? '../vendor/mujoco_menagerie/unitree_g1');
const xml = fs.readFileSync(`${dir}/g1.xml`, 'utf8');
const CREASE = Math.cos(0.7);
const files = [...xml.matchAll(/<mesh (?:name="(\w+)" )?file="([^"]+)"/g)].map((m) => [m[1] ?? m[2].replace('.STL', ''), m[2]]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const head = {}, chunks = [];
let offset = 0, before = 0, after = 0;
const put = (view) => {
  const buf = Buffer.from(view.buffer, view.byteOffset, view.byteLength);
  const pad = Buffer.alloc((4 - (buf.length % 4)) % 4);
  const at = offset;
  chunks.push(buf, pad);
  offset += buf.length + pad.length;
  return at;
};
for (const [name, file] of files) {
  const b = fs.readFileSync(`${dir}/assets/${file}`);
  const tris = b.readUInt32LE(80);
  const P = [], F = [], W = [], at = new Map();
  for (let t = 0; t < tris; t++) {
    const v = [0, 1, 2].map((k) => [0, 1, 2].map((c) => b.readFloatLE(84 + t * 50 + 12 + k * 12 + c * 4)));
    F.push(unit(cross(sub(v[1], v[0]), sub(v[2], v[0]))));
    v.forEach((p, k) => {
      const id = p.map((x) => Math.round(x * 2e4)).join();
      if (!at.has(id)) at.set(id, []);
      at.get(id).push(P.length);
      const e = unit(sub(v[(k + 1) % 3], p)), f = unit(sub(v[(k + 2) % 3], p));
      W.push(Math.acos(Math.max(-1, Math.min(1, dot(e, f)))));
      P.push(p);
    });
  }
  const index = new Uint32Array(P.length), pos = [], nor = [], seen = new Map();
  for (const [id, list] of at) for (const c of list) {
    const f = F[(c / 3) | 0], n = [0, 0, 0];
    for (const d of list) { const g = F[(d / 3) | 0]; if (dot(f, g) >= CREASE) for (let k = 0; k < 3; k++) n[k] += g[k] * W[d]; }
    const u = unit(n);
    const key = `${id}|${u.map((x) => Math.round(x * 40)).join()}`;
    if (!seen.has(key)) { seen.set(key, pos.length / 3); pos.push(...P[list[0]]); nor.push(...u); }
    index[c] = seen.get(key);
  }
  const clean = [];
  for (let i = 0; i < index.length; i += 3) if (index[i] !== index[i + 1] && index[i + 1] !== index[i + 2] && index[i] !== index[i + 2]) clean.push(index[i], index[i + 1], index[i + 2]);
  const vp = new Float32Array(pos), vn = new Float32Array(nor);
  const [low] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(clean), vp, 3, vn, 3, [0.4, 0.4, 0.4], null, Math.floor(clean.length * 0.35 / 3) * 3, 0.0035, []);
  const [remap, count] = MeshoptSimplifier.compactMesh(low);
  const lo = [0, 1, 2].map((k) => Math.min(...pos.filter((_, i) => i % 3 === k))), hi = [0, 1, 2].map((k) => Math.max(...pos.filter((_, i) => i % 3 === k)));
  const q = new Uint16Array(count * 3), m = new Int8Array(count * 4);
  remap.forEach((to, from) => { if (to === 0xffffffff) return; for (let k = 0; k < 3; k++) { q[to * 3 + k] = Math.round(((vp[from * 3 + k] - lo[k]) / (hi[k] - lo[k])) * 65535); m[to * 4 + k] = Math.round(vn[from * 3 + k] * 127); } });
  const ix = count < 65536 ? new Uint16Array(low) : new Uint32Array(low);
  before += tris; after += low.length / 3;
  head[name] = { lo, hi, count, tris: low.length, wide: count >= 65536, p: put(q), n: put(m), i: put(ix) };
}
const json = Buffer.from(JSON.stringify(head));
const out = Buffer.concat([Buffer.from(new Uint32Array([json.length]).buffer), json, Buffer.alloc((4 - (json.length % 4)) % 4), ...chunks]);
fs.writeFileSync('src/model/g1.bin', zlib.gzipSync(out, { level: 9 }));
fs.copyFileSync(`${dir}/g1.xml`, 'src/model/g1.xml');
fs.copyFileSync(`${dir}/LICENSE`, 'public/UNITREE-LICENSE.txt');
console.log({ before, after, raw: out.length, gz: fs.statSync('src/model/g1.bin').size });
