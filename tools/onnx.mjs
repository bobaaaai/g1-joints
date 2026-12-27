// Just enough protobuf to read an MLP out of an ONNX file.
export function readOnnx(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), td = new TextDecoder();
  const msg = (a, b) => { const out = []; let p = a; const vi = () => { let r = 0n, s = 0n, c; do { c = u8[p++]; r |= BigInt(c & 127) << s; s += 7n; } while (c & 128); return Number(BigInt.asIntN(64, r)); };
    while (p < b) { const t = vi(), f = t >>> 3, w = t & 7; if (w === 0) out.push([f, vi()]); else if (w === 2) { const l = vi(); out.push([f, [p, p + l]]); p += l; } else if (w === 5) { out.push([f, dv.getFloat32(p, true)]); p += 4; } else { out.push([f, 0]); p += 8; } } return out; };
  const get = (m, f) => m.filter((x) => x[0] === f).map((x) => x[1]); const str = (r) => td.decode(u8.subarray(...r));
  const graph = msg(...get(msg(0, u8.length), 7)[0]); const init = {}, nodes = [];
  for (const r of get(graph, 5)) { const t = msg(...r); let dims = get(t, 1).flatMap((d) => Array.isArray(d) ? [] : [d]); const raw = get(t, 9)[0], fl = get(t, 4)[0], type = get(t, 2)[0]; const q = raw ?? fl; if (!q || type !== 1) { init[str(get(t, 8)[0])] = { dims, type }; continue; } init[str(get(t, 8)[0])] = { dims, data: new Float32Array(u8.slice(...q).buffer) }; }
  for (const r of get(graph, 1)) { const n = msg(...r); nodes.push({ op: str(get(n, 4)[0]), in: get(n, 1).map(str), out: get(n, 2).map(str) }); }
  return { init, nodes };
}
