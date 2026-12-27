// Every separate solid inside the STL files becomes its own part, at close to full detail.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const dir = path.resolve(process.argv[2] ?? '../vendor/mujoco_menagerie/unitree_g1');
const xml = fs.readFileSync(`${dir}/g1.xml`, 'utf8');
const CREASE = Math.cos(0.6);
const files = [...xml.matchAll(/<mesh (?:name="(\w+)" )?file="([^"]+)"/g)].map((m) => [m[1] ?? m[2].replace('.STL', ''), m[2]]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const head = [], chunks = [];
let offset = 0, before = 0, after = 0;
const put = (v) => { const b = Buffer.from(v.buffer, v.byteOffset, v.byteLength), pad = Buffer.alloc((4 - (b.length % 4)) % 4), at = offset; chunks.push(b, pad); offset += b.length + pad.length; return at; };

function solids(tris) {
  const id = new Map(), par = [];
  const find = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  const roots = tris.map((t) => {
    const v = t.map((p) => { const k = p.map((x) => Math.round(x * 1e5)).join(); if (!id.has(k)) { id.set(k, par.length); par.push(par.length); } return id.get(k); });
    par[find(v[0])] = find(v[1]); par[find(v[1])] = find(v[2]);
    return v[0];
  });
  const out = new Map();
  tris.forEach((t, i) => { const r = find(roots[i]); if (!out.has(r)) out.set(r, []); out.get(r).push(t); });
  return [...out.values()].sort((a, b) => b.length - a.length);
}

for (const [link, file] of files) {
  const b = fs.readFileSync(`${dir}/assets/${file}`);
  const tris = Array.from({ length: b.readUInt32LE(80) }, (_, t) => [0, 1, 2].map((k) => [0, 1, 2].map((c) => b.readFloatLE(84 + t * 50 + 12 + k * 12 + c * 4))));
  const list = link === 'logo_link' ? [tris] : solids(tris).filter((t) => t.length > 24); // skip stray slivers
  list.forEach((part, n) => {
    const P = [], F = [], W = [], at = new Map();
    for (const v of part) {
      F.push(unit(cross(sub(v[1], v[0]), sub(v[2], v[0]))));
      v.forEach((p, k) => {
        const id = p.map((x) => Math.round(x * 2e4)).join();
        if (!at.has(id)) at.set(id, []);
        at.get(id).push(P.length);
        W.push(Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(v[(k + 1) % 3], p)), unit(sub(v[(k + 2) % 3], p)))))));
        P.push(p);
      });
    }
    const index = new Uint32Array(P.length), pos = [], nor = [], seen = new Map();
    for (const [id, l] of at) for (const c of l) {
      const f = F[(c / 3) | 0], s = [0, 0, 0];
      for (const d of l) { const g = F[(d / 3) | 0]; if (dot(f, g) >= CREASE) for (let k = 0; k < 3; k++) s[k] += g[k] * W[d]; }
      const u = unit(s), key = `${id}|${u.map((x) => Math.round(x * 60)).join()}`;
      if (!seen.has(key)) { seen.set(key, pos.length / 3); pos.push(...P[l[0]]); nor.push(...u); }
      index[c] = seen.get(key);
    }
    const clean = [];
    for (let i = 0; i < index.length; i += 3) if (index[i] !== index[i + 1] && index[i + 1] !== index[i + 2] && index[i] !== index[i + 2]) clean.push(index[i], index[i + 1], index[i + 2]);
    const vp = new Float32Array(pos), vn = new Float32Array(nor);
    const lo = [9, 9, 9], hi = [-9, -9, -9];
    pos.forEach((x, i) => { lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); });
    const extent = Math.max(...hi.map((h, k) => h - lo[k]));
    const [low] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(clean), vp, 3, vn, 3, [0.25, 0.25, 0.25], null, 0, 0.0001 / extent, []); // a tenth of a millimetre
    const [remap, count] = MeshoptSimplifier.compactMesh(low);
    const q = new Uint16Array(count * 3), m = new Int16Array(count * 4);
    remap.forEach((to, from) => { if (to === 0xffffffff) return; for (let k = 0; k < 3; k++) { q[to * 3 + k] = Math.round(((vp[from * 3 + k] - lo[k]) / (hi[k] - lo[k] || 1)) * 65535); m[to * 4 + k] = Math.round(vn[from * 3 + k] * 32767); } });
    const ix = count < 65536 ? new Uint16Array(low) : new Uint32Array(low);
    before += part.length; after += low.length / 3;
    head.push({ link, n, lo, hi, count, tris: low.length, wide: count >= 65536, p: put(q), n16: put(m), i: put(ix) });
  });
}
const json = Buffer.from(JSON.stringify(head));
const out = Buffer.concat([Buffer.from(new Uint32Array([json.length]).buffer), json, Buffer.alloc((4 - (json.length % 4)) % 4), ...chunks]);
fs.writeFileSync('src/model/parts.bin', zlib.gzipSync(out, { level: 9 }));
console.log({ parts: head.length, before, after, raw: out.length, gz: fs.statSync('src/model/parts.bin').size });
