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
const shove = (t, body, f, secs) => [[t, () => L.grab(body, [0, 0, 0.15], f)], [t + secs, () => L.release()]];
const near = (dx, dy) => () => { const b = L.bodies.torso_link * 3, X = L.data.xpos; return [X[b] + dx, X[b + 1] + dy, X[b + 2] + 0.15]; };
const push = (t, dx, dy, secs) => [[t, () => L.grab('torso_link', [0, 0, 0.15], near(dx, dy)())], [t + secs, () => L.release()]];
for (const c of ['stand', 'wave', 'box', 'squat', 'bow', 'dance', 'walk', 'turn']) go(c, [[1, () => L.command(c)]], 14);
go('walk then stand', [[1, () => L.command('walk')], [6, () => L.command('stand')]], 14);
go('all in a row', ['wave', 'walk', 'squat', 'turn', 'box', 'walk', 'dance', 'stand'].map((c, i) => [1 + i * 5, () => L.command(c)]), 46);
for (const [x, y] of [[0.1, 0], [0.2, 0], [0.35, 0], [-0.2, 0], [0, 0.2], [0, 0.35]]) go(`pull ${x},${y} .25s`, push(2, x, y, 0.25), 10);
go('pull 0.35 .6s', push(2, 0.35, 0, 0.6), 14);
go('off, then stand', [[1, () => L.command('off')], [4, () => L.command('stand')]], 14);
go('off in walk', [[1, () => L.command('walk')], [4, () => L.command('off')], [7, () => L.command('stand')], [13, () => L.command('wave')]], 20);
