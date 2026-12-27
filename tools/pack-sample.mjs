// Bakes one STEP assembly into the small file the "open" page starts with.
import fs from 'fs';
import zlib from 'zlib';
import { createRequire } from 'module';
const occt = await createRequire(import.meta.url)('occt-import-js')();
const [, , from, to] = process.argv;
const { cad } = await import('../src/read.js');
const parts = await cad('step', new Uint8Array(fs.readFileSync(from)), occt, { linearDeflection: 0.004, angularDeflection: 0.75 });
// The servo pieces have factory codes for names, so they get words here. Six loose cables have none.
const WORDS = [[/ZK 122/, 'case, part A'], [/SG-ZIJI 15/, 'case, part B'], [/XG-ZIJI 16/, 'case, part C'], [/MOTOR-1723 3/, 'motor'], [/PCB-CHAZUO 92/, 'board with sockets'], [/GE 27/, 'gear'], [/金属舵盘（驱动）/, 'metal horn, driving side'], [/金属舵盘（从动）/, 'metal horn, idle side'], [/^SO101 Assembly$/, 'Cable']];
for (const p of parts) for (const [a, b] of WORDS) p.name = p.name.replace(a, b);
const chunks = [], head = [];
let at = 0;
const put = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = Buffer.alloc((4 - (b.length % 4)) % 4), o = at; chunks.push(b, pad); at += b.length + pad.length; return o; };
for (const p of parts) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  p.pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  const q = Uint16Array.from(p.pos, (v, i) => Math.round((v - lo[i % 3]) / (hi[i % 3] - lo[i % 3] || 1) * 65535));
  head.push({ name: p.name, color: p.color?.map((v) => +v.toFixed(3)) ?? null, lo, hi, v: p.pos.length, i: p.idx.length, pos: put(q), nor: put(Int8Array.from(p.nor, (v) => Math.round(v * 127))), idx: put(Uint16Array.from(p.idx)), col: p.col ? put(Uint8Array.from(p.col, (v) => Math.round(v * 255))) : null });
  if (p.pos.length / 3 > 65535) throw new Error('too many corners');
}
const json = Buffer.from(JSON.stringify(head));
const size = Buffer.alloc(4); size.writeUInt32LE(json.length);
const out = zlib.gzipSync(Buffer.concat([size, json, Buffer.alloc((4 - (json.length % 4)) % 4), ...chunks]), { level: 9 });
fs.writeFileSync(to, out);
console.log(parts.length, 'parts', (out.length / 1e6).toFixed(2), 'MB');
