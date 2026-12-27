import * as THREE from 'three';
import { makeStage } from './stage.js';
import sampleUrl from './model/so101.bin?url';

const { clamp } = THREE.MathUtils;
const V3 = (...a) => new THREE.Vector3(...a);
const $ = (s) => document.querySelector(s);
const root = document.documentElement;
const query = new URLSearchParams(location.search);
const coarse = matchMedia('(pointer: coarse)').matches;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = $('#stage');
const stage = makeStage(canvas, { tier: query.has('tier') ? Number(query.get('tier')) : coarse ? 2 : 0 });
const { scene, camera, key, renderer } = stage;
key.position.set(2.6, 5.2, 3.4);

const say = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const reply = (t) => { $('#reply').hidden = !t; say($('#reply'), t ?? ''); };
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const tall = () => stage.size.w / stage.size.h < 0.9;

// ---------- the open file
let parts = [], groups = [], file = null, way = 'whole', chosen = null, solo = null, moving = false, clock = 0, dirty = 3;
const crowd = new THREE.Group();
scene.add(crowd);
const ACCENT = new THREE.Color('#ff4b1f');
const PLAIN = ['#eceef0', '#c9d0d8', '#2b2e35', '#8f98a3', '#ff5a2b', '#5f6874'];

function build(data, name) {
  for (const p of parts) { p.mesh.geometry.dispose(); p.mesh.material.dispose(); }
  crowd.clear();
  chosen = solo = null; way = 'whole';
  file = { name, unit: data.unit };
  const flip = new THREE.Quaternion();
  if (data.up === 'z') flip.setFromAxisAngle(V3(1, 0, 0), -Math.PI / 2);
  const all = new THREE.Box3(), box = new THREE.Box3();
  parts = data.parts.map((p, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3));
    if (p.nor) g.setAttribute('normal', new THREE.BufferAttribute(p.nor, 3));
    if (p.col) g.setAttribute('color', new THREE.BufferAttribute(p.col, 3));
    if (p.idx) g.setIndex(new THREE.BufferAttribute(p.idx, 1));
    if (!p.nor) g.computeVertexNormals();
    const color = new THREE.Color();
    if (p.col) color.set('#ffffff'); else if (p.color) color.setRGB(...p.color); else color.set(PLAIN[data.parts.length > 1 ? i % PLAIN.length : 0]);
    color.r = Math.max(color.r, 0.026); color.g = Math.max(color.g, 0.029); color.b = Math.max(color.b, 0.036);
    const mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color, vertexColors: !!p.col, roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.25, side: THREE.DoubleSide }));
    mesh.castShadow = mesh.receiveShadow = true;
    crowd.add(mesh);
    const at = V3(...p.centre).applyQuaternion(flip), half = V3(...p.half).applyQuaternion(flip), off = V3(...p.off).applyQuaternion(flip);
    half.set(Math.abs(half.x), Math.abs(half.y), Math.abs(half.z));
    all.union(box.setFromCenterAndSize(at.clone().add(off), half.clone().multiplyScalar(2)));
    return { ...p, mesh, at, half, off, paint: color.clone(), from: { p: V3(), q: new THREE.Quaternion() }, to: { p: V3(), q: new THREE.Quaternion() }, wait: 0, away: null };
  });
  const size = all.getSize(V3()), mid = all.getCenter(V3()), s = 1.1 / Math.max(size.x, size.y, size.z, 1e-9);
  for (const p of parts) {
    p.mesh.scale.setScalar(s);
    p.at.set((p.at.x - mid.x) * s, (p.at.y - all.min.y) * s, (p.at.z - mid.z) * s);
    p.half.multiplyScalar(s); p.off.multiplyScalar(s);
    p.home = { p: p.at.clone(), q: flip.clone() };
    p.mesh.position.copy(p.home.p); p.mesh.quaternion.copy(flip);
    p.mesh.userData.item = p;
  }
  file.s = s; file.mid = V3(0, size.y * s / 2, 0);
  count(); explode();
  go('whole', true);
  panel();
  reply(null);
}

// Copies of the same part, counted by shape, not by name.
function count() {
  groups = [];
  const shelf = new Map(); // by overall size first, so a big file does not compare everything with everything
  for (const p of parts) {
    const k = Math.round(p.key[3] * 20), near = [k - 1, k, k + 1].flatMap((i) => shelf.get(i) ?? []);
    let g = near.find((o) => o.key.every((v, i) => Math.abs(v - p.key[i]) < (i < 3 ? 0.08 : 0.012))) // a turned copy gets a slightly different box, but the same surface;
    if (!g) { groups.push(g = { items: [], size: p.size, key: p.key, names: new Map() }); if (!shelf.has(k)) shelf.set(k, []); shelf.get(k).push(g); }
    g.items.push(p); g.names.set(p.name, (g.names.get(p.name) ?? 0) + 1); p.group = g;
  }
  for (const g of groups) g.name = [...g.names].sort((a, b) => b[1] - a[1])[0][0];
  groups.sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]);
}

// Move everything out from the middle, then push neighbours until no two boxes overlap.
function explode() {
  const at = parts.map((p) => p.home.p.clone().add(p.off).sub(file.mid).multiplyScalar(2)), n = parts.length;
  const weight = parts.map((p) => p.half.x * p.half.y * p.half.z + 1e-9), gap = 0.012;
  const turns = clamp(Math.round(8e6 / (n * n)), 3, 70), axes = ['x', 'y', 'z'];
  for (let turn = 0; turn < turns; turn++) {
    let hits = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = at[i], b = at[j], ha = parts[i].half, hb = parts[j].half;
      const x = ha.x + hb.x + gap - Math.abs(a.x - b.x); if (x <= 0) continue;
      const y = ha.y + hb.y + gap - Math.abs(a.y - b.y); if (y <= 0) continue;
      const z = ha.z + hb.z + gap - Math.abs(a.z - b.z); if (z <= 0) continue;
      const k = x < y ? (x < z ? 0 : 2) : y < z ? 1 : 2, ax = axes[k], deep = [x, y, z][k];
      const side = a[ax] - b[ax] || ((i + j) % 2 ? 1e-3 : -1e-3), share = weight[j] / (weight[i] + weight[j]);
      a[ax] += Math.sign(side) * deep * share; b[ax] -= Math.sign(side) * deep * (1 - share);
      hits++;
    }
    if (!hits) break;
  }
  const low = Math.min(...at.map((a, i) => a.y - parts[i].half.y));
  parts.forEach((p, i) => { p.apart = { p: at[i].sub(p.off).add(V3(0, 0.03 - low, 0)), q: p.home.q.clone() }; });
}

// Like tools on a workshop floor: every part flat on its widest side, copies next to each other.
function lay() {
  const s = file.s, list = groups.flatMap((g) => g.items), r = room(), aim = clamp((r.r - r.l) / (r.b - r.t), 0.4, 3);
  const gap = 0.022, flat = list.map((p) => ({ p, w: p.size[1] * s, d: p.size[0] * s, h: p.size[2] * s })).sort((a, b) => b.d - a.d || b.w - a.w);
  const area = flat.reduce((a, f) => a + (f.w + gap) * (f.d + gap), 0), across = Math.max(Math.sqrt(area * aim) * 1.06, flat[0].w);
  let x = 0, z = 0, deep = 0, row = [];
  const rows = [];
  const close = () => { rows.push({ row, wide: x - gap, z, deep }); z += deep + gap; x = 0; deep = 0; row = []; };
  for (const f of flat) { if (x && x + f.w > across) close(); f.x = x + f.w / 2; row.push(f); x += f.w + gap; deep = Math.max(deep, f.d); }
  close();
  const m = new THREE.Matrix4();
  for (const r of rows) for (const f of r.row) {
    const [long, mid] = f.p.axes.map((a) => V3(...a)), up = long.clone().cross(mid); // long side towards the viewer
    m.makeBasis(mid, up, long).transpose();
    f.p.laid = { p: V3(f.x - r.wide / 2, f.h / 2 + 0.001, r.z + r.deep / 2 - z / 2), q: new THREE.Quaternion().setFromRotationMatrix(m), flat: V3(f.w / 2, f.h / 2, f.d / 2) };
  }
}

const place = (p) => (p.away ?? { whole: p.home, apart: p.apart, laid: p.laid }[way]);
function go(next, now = false) {
  way = next;
  solo = null;
  if (way === 'laid') lay();
  for (const p of parts) p.away = null;
  for (const b of document.querySelectorAll('#ways button')) b.setAttribute('aria-pressed', b.dataset.way === way);
  start(now, way === 'laid' ? 1.1 : 0.45);
  lens.free = false; lens.zoom = 1;
  aim(now);
  panel();
}
function start(now, spread = 0) {
  const still = now || calm.matches, order = [...parts].sort((a, b) => b.half.length() - a.half.length());
  order.forEach((p, i) => {
    const t = place(p);
    p.from.p.copy(p.mesh.position); p.from.q.copy(p.mesh.quaternion);
    p.to.p.copy(t.p); p.to.q.copy(t.q);
    p.wait = still ? 0 : (i / parts.length) * spread;
    p.hop = still ? 0 : way === 'laid' ? 0.35 : 0;
    p.done = still;
    if (still) { p.mesh.position.copy(t.p); p.mesh.quaternion.copy(t.q); }
  });
  clock = 0; moving = !still; dirty = 3;
}
const LONG = 1.15;
function move(dt) {
  clock += dt;
  let busy = false;
  for (const p of parts) {
    if (p.done) continue;
    const t = clamp((clock - p.wait) / LONG, 0, 1), e = ease(t);
    p.mesh.position.lerpVectors(p.from.p, p.to.p, e);
    p.mesh.position.y += Math.sin(Math.PI * e) * p.hop;
    p.mesh.quaternion.slerpQuaternions(p.from.q, p.to.q, e);
    if (t < 1) busy = true; else p.done = true;
  }
  moving = busy;
}

// ---------- camera: turns with a drag, frames whatever is on screen by itself
const lens = { az: 0.62, el: 0.26, dist: 4, look: V3(0, 0.5, 0), zoom: 1, free: false, goal: { az: 0.62, el: 0.26, dist: 4, look: V3(0, 0.5, 0) } };
const room = () => {
  if (window.frameRoom) return window.frameRoom; // set by the film script
  const { w, h } = stage.size, bar = $('.bar').getBoundingClientRect(), card = $('#card').getBoundingClientRect();
  root.style.setProperty('--bar', `${Math.round(h - bar.top)}px`);
  if (tall()) return { l: 10, r: w - 10, t: 74, b: (card.height > 8 ? card.top : bar.top) - 10 };
  const list = $('#list');
  return { l: chosen || way === 'laid' ? card.right + 24 : 30, r: list.hidden ? w - 30 : list.getBoundingClientRect().left - 20, t: 70, b: bar.top - 14 };
};
function aim(now) {
  const g = lens.goal, inView = parts.filter((p) => p.mesh.visible);
  if (!inView.length) return;
  if (!lens.free) { g.az = way === 'laid' ? 0 : 0.62; g.el = way === 'laid' ? 1.3 : way === 'apart' ? 0.3 : 0.26; }
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-g.el, g.az, 0, 'YXZ')), X = V3(1, 0, 0).applyQuaternion(q), Y = V3(0, 1, 0).applyQuaternion(q), Z = V3(0, 0, 1).applyQuaternion(q);
  const pts = inView.map((p) => { const t = place(p), h = t.flat ?? p.half, c = t.flat ? t.p : t.p.clone().add(p.off); return { c, h }; });
  const box = new THREE.Box3();
  for (const { c, h } of pts) box.union(new THREE.Box3(c.clone().sub(h), c.clone().add(h)));
  box.getCenter(g.look);
  const r = room(), { h: H } = stage.size, tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), ty = tan * Math.max(80, r.b - r.t) / H, tx = tan * Math.max(80, r.r - r.l) / H;
  const reach = (h, a) => h.x * Math.abs(a.x) + h.y * Math.abs(a.y) + h.z * Math.abs(a.z);
  let d = 0.2;
  for (let pass = 0; pass < 2; pass++) { // second pass recentres what perspective pushed aside
    let l = 1e9, ri = -1e9, b = 1e9, t = -1e9;
    d = 0.2;
    for (const { c, h } of pts) {
      const v = c.clone().sub(g.look), z = v.dot(Z) + reach(h, Z);
      d = Math.max(d, (Math.abs(v.dot(X)) + reach(h, X)) / tx + z, (Math.abs(v.dot(Y)) + reach(h, Y)) / ty + z);
    }
    if (pass) break;
    for (const { c, h } of pts) { const v = c.clone().sub(g.look), k = d / (d - v.dot(Z)); l = Math.min(l, (v.dot(X) - reach(h, X)) * k); ri = Math.max(ri, (v.dot(X) + reach(h, X)) * k); b = Math.min(b, (v.dot(Y) - reach(h, Y)) * k); t = Math.max(t, (v.dot(Y) + reach(h, Y)) * k); }
    g.look.addScaledVector(X, (l + ri) / 2).addScaledVector(Y, (b + t) / 2);
  }
  g.dist = d * 1.04;
  if (now) { Object.assign(lens, { az: g.az, el: g.el, dist: g.dist }); lens.look.copy(g.look); }
  dirty = 3;
}
let shift = null;
function look(dt) {
  const g = lens.goal, k = calm.matches ? 1 : 1 - Math.exp(-5 * dt), before = lens.az + lens.el * 3 + lens.dist * 7 + lens.look.x + lens.look.y * 5;
  const turn = lens.held ? 1 : k;
  lens.az += (g.az - lens.az) * turn; lens.el += (g.el - lens.el) * turn;
  lens.dist += (g.dist * lens.zoom - lens.dist) * k; lens.look.lerp(g.look, k);
  const r = room(), { w, h } = stage.size, to = { x: w / 2 - (r.l + r.r) / 2, y: h / 2 - (r.t + r.b) / 2 };
  shift = shift ? { x: shift.x + (to.x - shift.x) * k, y: shift.y + (to.y - shift.y) * k } : to;
  camera.position.set(Math.sin(lens.az) * Math.cos(lens.el), Math.sin(lens.el), Math.cos(lens.az) * Math.cos(lens.el)).multiplyScalar(lens.dist).add(lens.look);
  camera.lookAt(lens.look);
  camera.near = Math.max(0.02, lens.dist * 0.05); camera.far = lens.dist * 4 + 12;
  camera.setViewOffset(w, h, shift.x, shift.y, w, h);
  if (Math.abs(before - (lens.az + lens.el * 3 + lens.dist * 7 + lens.look.x + lens.look.y * 5)) > 1e-4 || Math.abs(to.x - shift.x) + Math.abs(to.y - shift.y) > 0.3) dirty = Math.max(dirty, 2);
}
function light() {
  const box = new THREE.Box3();
  for (const p of parts) if (p.mesh.visible) box.expandByPoint(p.mesh.position);
  const c = box.getCenter(V3()), r = box.getSize(V3()).length() / 2 + 0.35, s = key.shadow.camera;
  key.target.position.copy(c);
  key.position.copy(c).add(V3(2.2, 5.4, 2.6).normalize().multiplyScalar(r + 3));
  Object.assign(s, { left: -r, right: r, top: r, bottom: -r, near: 0.5, far: r * 2 + 6 });
  s.updateProjectionMatrix();
  renderer.shadowMap.needsUpdate = true;
}

// ---------- words
const mm = (v) => (v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100);
const sizes = (s) => `${s.map(mm).join(' × ')} mm`;
function button(text, act, main) { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (main) b.className = 'main'; b.addEventListener('click', act); return b; }
function panel() {
  const box = $('#actions');
  box.replaceChildren();
  for (const p of parts) p.mesh.visible = !solo || solo.has(p);
  if (chosen) {
    const p = chosen, n = p.group.items.length;
    say($('#name'), p.name);
    say($('#does'), `${sizes(p.size)}${n > 1 ? `. There are ${n} of these.` : ''}`);
    if (way !== 'laid' && !solo) box.append(p.away ? button('Put it back', () => { p.away = null; shiftTo(); }, true) : button('Take it off', () => takeOff(p), true));
    box.append(solo ? button('Show everything', () => { solo = null; panel(); aim(); }, true) : button(n > 1 ? `Show only these ${n}` : 'Show only this', () => { solo = new Set(p.group.items); panel(); aim(); }));
    box.append(button('Save as STL', () => saveStl(p)));
  } else {
    const gone = parts.some((p) => p.away);
    say($('#name'), file ? file.name : '');
    say($('#does'), file ? `${parts.length} ${parts.length === 1 ? 'part' : 'parts'}, ${groups.length} different. ${coarse ? 'Tap' : 'Click'} one to ${way === 'laid' ? 'see what it is' : 'take it off'}.` : '');
    if (gone) box.append(button('Put everything back', () => { for (const p of parts) p.away = null; shiftTo(); }, true));
  }
  for (const p of parts) {
    const on = chosen && p.group === chosen.group;
    p.mesh.material.color.copy(p.paint).lerp(ACCENT, on ? (p === chosen ? 1 : 0.75) : 0);
    p.mesh.material.emissive.copy(ACCENT).multiplyScalar(on ? 0.12 : 0);
  }
  for (const b of document.querySelectorAll('#rows button')) b.setAttribute('aria-pressed', !!chosen && b.group === chosen.group);
  dirty = 3; light();
}
const shiftTo = () => { start(false); panel(); aim(); };
// A part you take off lands on the floor in front.
function takeOff(p) {
  if (!p.laid) lay();
  const row = parts.filter((o) => o.away), front = Math.max(...parts.map((o) => { const t = way === 'whole' ? o.home : o.apart; return t.p.z + o.off.z + o.half.z; }));
  const flat = p.laid.flat, last = row.at(-1)?.slot;
  let x = last ? last.x + last.w + 0.04 + flat.x : -0.35 + flat.x, z = last ? last.z : front + 0.12;
  if (x > 0.95) { x = -0.35 + flat.x; z = Math.max(...row.map((o) => o.slot.z + o.slot.d)) + 0.05; }
  p.slot = { x, w: flat.x, z, d: flat.z * 2 };
  p.away = { p: V3(x, flat.y + 0.001, z + flat.z), q: p.laid.q, flat };
  parts.push(parts.splice(parts.indexOf(p), 1)[0]);
  shiftTo();
}
function list() {
  $('#rows').replaceChildren(...groups.map((g) => {
    const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), t = document.createElement('span'), s = document.createElement('small');
    b.type = 'button'; b.group = g;
    n.textContent = `${g.items.length}×`; t.textContent = g.name; s.textContent = sizes(g.size);
    b.append(n, t, s);
    b.addEventListener('click', () => choose(chosen?.group === g ? null : g.items[0]));
    li.append(b);
    return li;
  }));
  say($('#total'), `${parts.length} parts, ${groups.length} different`);
  say($('#units'), { mm: '', m: 'This format has no units, read as metres' }[file.unit] ?? 'This format has no units, read as mm');
}
function choose(p) {
  chosen = p; solo = p && solo?.has(p) ? solo : null;
  panel(); aim();
}

// ---------- files out
function save(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const safe = (t) => t.replace(/[^\p{L}\p{N}.-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'part';
function saveStl(p) {
  const { pos, idx } = p, n = (idx ? idx.length : pos.length / 3) / 3, out = new DataView(new ArrayBuffer(84 + n * 50));
  out.setUint32(80, n, true);
  for (let t = 0, o = 84; t < n; t++, o += 50) {
    const v = [0, 1, 2].map((k) => { const i = (idx ? idx[t * 3 + k] : t * 3 + k) * 3; return V3(pos[i], pos[i + 1], pos[i + 2]); });
    const f = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize();
    [f, ...v].forEach((u, k) => { out.setFloat32(o + k * 12, u.x, true); out.setFloat32(o + k * 12 + 4, u.y, true); out.setFloat32(o + k * 12 + 8, u.z, true); });
  }
  save(`${safe(p.name)}.stl`, new Blob([out], { type: 'model/stl' }));
}
export function table() {
  const cell = (t) => `"${String(t).replace(/^[=+@-]/, "'$&").replaceAll('"', '""')}"`;
  return ['quantity,name,length_mm,width_mm,height_mm', ...groups.map((g) => [g.items.length, cell(g.name), ...g.size.map(mm)].join())].join('\r\n');
}
$('#csv').addEventListener('click', () => save(`${safe(file.name)}-parts.csv`, new Blob([`﻿${table()}`], { type: 'text/csv' })));
$('#shot').addEventListener('click', () => {
  stage.render();
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = canvas.width; c.height = canvas.height;
  const sky = g.createLinearGradient(0, 0, 0, c.height);
  sky.addColorStop(0, '#a4c8f4'); sky.addColorStop(1, '#8fb9ee');
  g.fillStyle = sky; g.fillRect(0, 0, c.width, c.height); g.drawImage(canvas, 0, 0);
  c.toBlob((b) => save(`${safe(file.name)}.png`, b), 'image/png');
});

// ---------- files in
let worker = null, ticker = 0;
function open(f) {
  if (!f) return;
  worker?.terminate(); clearInterval(ticker);
  if (!/\.(step|stp|iges|igs|stl|obj|glb)$/i.test(f.name)) { reply('That file type is not supported. Use STEP, IGES, STL, OBJ or GLB.'); return; }
  const began = performance.now(), big = f.size > 5e6 && /\.(st(e)?p|ige?s)$/i.test(f.name);
  const tell = () => reply(`Reading ${f.name}, ${Math.round((performance.now() - began) / 1000)} s${big ? '. Large CAD files can take a minute or two.' : ''}`);
  tell(); ticker = setInterval(tell, 1000);
  const end = (why) => { clearInterval(ticker); worker?.terminate(); worker = null; if (why) reply(why); };
  worker = new Worker(new URL('./read.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.error) return end(data.error);
    end();
    build(data, f.name.replace(/\.[^.]+$/, ''));
    list();
    if (parts.length === 1) reply('This file is one solid piece, so there is nothing to take apart.'); else setTimeout(() => go('apart'), 500);
  };
  worker.onerror = () => end('This file could not be read. It may be too large for this device.');
  f.arrayBuffer().then((buffer) => worker?.postMessage({ name: f.name, buffer }, [buffer]), () => end('This file could not be read.'));
}
if (coarse) $('#file').removeAttribute('accept'); // phones grey out file types they do not know
$('#file').addEventListener('change', (e) => { open(e.target.files[0]); e.target.value = ''; });
let over = 0;
addEventListener('dragenter', (e) => { e.preventDefault(); over++; $('#drop').hidden = false; });
addEventListener('dragleave', () => { if (--over <= 0) { over = 0; $('#drop').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); over = 0; $('#drop').hidden = true; open(e.dataTransfer.files[0]); });

async function sample() {
  const { measure } = await import('./read.js');
  const zip = (await fetch(sampleUrl)).body.pipeThrough(new DecompressionStream('gzip')), b = await new Response(zip).arrayBuffer();
  const n = new DataView(b).getUint32(0, true), start = 4 + Math.ceil(n / 4) * 4, all = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
  return { up: 'z', unit: 'mm', parts: all.map((p) => {
    const q = new Uint16Array(b, start + p.pos, p.v), i8 = new Int8Array(b, start + p.nor, p.v);
    const pos = Float32Array.from(q, (v, i) => p.lo[i % 3] + (v / 65535) * (p.hi[i % 3] - p.lo[i % 3]));
    return measure({ name: p.name, color: p.color, pos, nor: Float32Array.from(i8, (v) => v / 127), idx: Uint32Array.from(new Uint16Array(b, start + p.idx, p.i)), col: p.col === null ? null : Float32Array.from(new Uint8Array(b, start + p.col, p.v), (v) => v / 255) });
  }) };
}

// ---------- pointer
const ray = new THREE.Raycaster(), spot = new THREE.Vector2(), touches = new Map();
const under = (e) => {
  const r = canvas.getBoundingClientRect();
  spot.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
  ray.setFromCamera(spot, camera);
  return ray.intersectObjects(crowd.children.filter((m) => m.visible), false)[0]?.object.userData.item ?? null;
};
let press = null, pinch = 0, wait = 0;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  press = touches.size === 1 ? { x: e.clientX, y: e.clientY, far: 0 } : null;
  pinch = 0; $('#tip').hidden = true;
});
canvas.addEventListener('pointermove', (e) => {
  const old = touches.get(e.pointerId);
  if (!old) {
    if (coarse || moving || wait || !parts.length) return;
    wait = requestAnimationFrame(() => {
      wait = 0;
      const p = under(e), t = $('#tip');
      canvas.style.cursor = p ? 'pointer' : 'grab';
      t.hidden = !p;
      if (p) { say(t, p.name.length > 46 ? `${p.name.slice(0, 44)}…` : p.name); t.style.translate = `${clamp(e.clientX, t.offsetWidth / 2 + 8, innerWidth - t.offsetWidth / 2 - 8)}px ${e.clientY - 14}px`; }
    });
    return;
  }
  const dx = e.clientX - old[0], dy = e.clientY - old[1];
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) {
    const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) zoom(pinch / d);
    pinch = d;
    return;
  }
  if (press) press.far = Math.max(press.far, Math.hypot(e.clientX - press.x, e.clientY - press.y));
  if (press && press.far < 5) return;
  lens.free = lens.held = true;
  lens.goal.az -= dx * 0.006; lens.goal.el = clamp(lens.goal.el + dy * 0.006, -0.1, 1.5);
  dirty = 3;
});
const lift = (e) => {
  touches.delete(e.pointerId);
  if (e.type === 'pointerup' && press && press.far < 5 && !moving) choose(under(e));
  if (lens.held) { lens.held = false; if (lens.zoom === 1) aim(); }
  press = null;
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('pointerleave', () => { $('#tip').hidden = true; });
const zoom = (k) => { lens.zoom = clamp(lens.zoom * k, 0.12, 2.5); lens.free = true; dirty = 3; };
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.002)); }, { passive: false });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('#list').hidden) shut(); else choose(null); } });

for (const b of document.querySelectorAll('#ways button')) b.addEventListener('click', () => { chosen = null; go(b.dataset.way); });
const shut = () => { $('#list').hidden = true; $('#parts').setAttribute('aria-pressed', false); $('#card').style.visibility = ''; aim(); };
$('#parts').addEventListener('click', () => {
  if (!$('#list').hidden) return shut();
  $('#list').hidden = false; $('#parts').setAttribute('aria-pressed', true);
  if (tall()) $('#card').style.visibility = 'hidden';
  aim();
});
$('#shut').addEventListener('click', shut);

// ---------- loop
new ResizeObserver(() => { stage.resize(innerWidth, innerHeight); if (parts.length) { if (way === 'laid') { lay(); start(true); } aim(); } dirty = 3; }).observe(document.body);
stage.resize(innerWidth, innerHeight);
let last = 0;
function frame(dt, draw = true) {
  if (moving) { move(dt); light(); dirty = 3; }
  look(dt);
  if (dirty > 0 && draw) { dirty--; stage.render(); }
}
const tick = (t) => { const dt = Math.min(0.05, (t - last) / 1000); last = t; if (!query.has('still')) { if (moving) stage.watch(dt); frame(dt); } requestAnimationFrame(tick); };
if (query.has('still') || query.has('film')) window.g1 = { stage, light, flat: () => new THREE.Plane(V3(0, -1, 0), 0), go, choose, open, build, table, frame, lens, aim, takeOff, find: (n) => parts.find((p) => p.name.includes(n)), get parts() { return parts; }, get groups() { return groups; }, list: () => $('#parts').click() };
try {
  build(await sample(), 'SO-101 robot arm');
  list();
  root.dataset.ready = 'true';
  if (!query.has('still')) setTimeout(() => { if (way === 'whole' && !chosen && file.name === 'SO-101 robot arm') go('apart'); }, 1400);
} catch (e) { console.error(e); root.dataset.ready = 'failed'; }
requestAnimationFrame(tick);
