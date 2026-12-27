import fs from 'fs';
import zlib from 'zlib';
import load from '@mujoco/mujoco';
import { makeLife } from '../src/life.js';
const mj = await load();
const xml = fs.readFileSync('src/model/g1-physics.xml', 'utf8'), raw = zlib.gunzipSync(fs.readFileSync('src/model/walker.bin'));
const names = [...new Set([...xml.matchAll(/name="(\w+)_joint"/g)].map((m) => m[1]))].filter((n) => n !== 'floating_base');
const L = makeLife(mj, xml, new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), names);
const go = (label, plan, secs) => {
  L.reset(); const log = []; let mode = ''; const t0 = performance.now(); let left = plan.slice();
  for (let t = 0; t < secs; t += 1 / 60) { while (left.length && left[0][0] <= t) left.shift()[1](); L.step(1 / 60); if (L.state.mode !== mode) { mode = L.state.mode; log.push(`${t.toFixed(1)}:${mode}`); } }
  const q = L.data.qpos; console.log(label.padEnd(20), 'x', q[0].toFixed(2), 'y', q[1].toFixed(2), 'z', q[2].toFixed(2), 'up', L.upright().toFixed(2), `${((performance.now() - t0) / secs / 10).toFixed(0)}% cpu`, log.join(' '));
};
import { COMMANDS } from '../src/commands.js';
import { WALKS } from '../src/life.js';
for (const c of [...Object.keys(COMMANDS), ...Object.keys(WALKS)]) go(c, [[1, () => L.command(c)]], 18);
go('row', Object.keys(COMMANDS).map((c, i) => [1 + i * 4, () => L.command(c)]), Object.keys(COMMANDS).length * 4 + 4);
