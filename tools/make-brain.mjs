// g1_policy.onnx (MuJoCo Playground, Apache-2.0) -> plain list of floats: mean, scale, then weights and bias of each layer.
import fs from 'fs';
import zlib from 'zlib';
import { readOnnx } from './onnx.mjs';
const { init } = readOnnx(new Uint8Array(fs.readFileSync(process.argv[2])));
const P = (s) => Object.entries(init).find(([k]) => k.includes(s))[1].data;
const list = [P('mlp_1/sub/Read'), P('truediv_recip'), ...[0, 1, 2, 3].flatMap((i) => [P(`hidden_${i}_1/Cast`), P(`hidden_${i}_1/Bias`)])];
const all = Float32Array.from(list.flatMap((l) => Array.from(l)));
fs.writeFileSync('src/model/walker.bin', zlib.gzipSync(Buffer.from(all.buffer), { level: 9 }));
console.log(all.length, 'numbers', fs.statSync('src/model/walker.bin').size, 'bytes');
