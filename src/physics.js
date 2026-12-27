import load from '@mujoco/mujoco';
import wasm from '../node_modules/@mujoco/mujoco/mujoco.wasm?url';
import xml from './model/g1-physics.xml?raw';
import brain from './model/walker.bin?url';
import { makeLife } from './life.js';

export async function boot(joints) {
  const [mj, floats] = await Promise.all([
    load({ locateFile: (f) => (f.endsWith('.wasm') ? wasm : f) }),
    fetch(brain).then((r) => r.arrayBuffer()).then((b) => { const u = new Uint8Array(b); return u[0] === 0x1f && u[1] === 0x8b ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b; }),
  ]);
  return makeLife(mj, xml, new Float32Array(floats), joints);
}
