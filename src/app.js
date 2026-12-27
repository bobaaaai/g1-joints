import * as THREE from 'three';
import { loadRobot } from './robot.js';
import { makeSweep } from './sweep.js';
import { makeStage } from './stage.js';
import { LIMBS, HINTS, nameOf, doesOf, viewOf } from './joints.js';

const rad = THREE.MathUtils.degToRad;
const toDeg = (r) => Math.round(THREE.MathUtils.radToDeg(r));
const signed = (n) => (n < 0 ? `−${-n}` : `${n}`);
const clamp = THREE.MathUtils.clamp;
const $ = (s) => document.querySelector(s);
const query = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(pointer: coarse)').matches;

const canvas = $('#stage');
const stage = makeStage(canvas, { tier: query.has('tier') ? Number(query.get('tier')) : coarse ? 2 : 0 });
const { scene, camera, key, see } = stage;

const shell = new THREE.MeshPhysicalMaterial({ color: '#f4f5f6', roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.22 });
const graphite = new THREE.MeshPhysicalMaterial({ color: '#17191c', roughness: 0.38, metalness: 0.2, clearcoat: 0.5, clearcoatRoughness: 0.3 });
const alloy = new THREE.MeshStandardMaterial({ color: '#8d9399', roughness: 0.34, metalness: 0.85 });
const ALLOY = /ankle_pitch|waist_roll|waist_yaw|wrist_pitch/;
const materials = (name, material) => (material === 'black' || /rubber_hand/.test(name) ? graphite : ALLOY.test(name) ? alloy : shell);

const robot = await loadRobot(materials, (p) => $('main').style.setProperty('--loaded', p));
scene.add(robot.root);
for (const m of robot.meshes) m.material.emissive = new THREE.Color('#ff4b1f').multiplyScalar(0);

// The open file ships without the face plate, so the visor is ours.
const visor = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.MeshPhysicalMaterial({ color: '#050608', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04 }));
visor.scale.set(0.05, 0.047, 0.066);
visor.position.set(0.006, 0, 0.438);
visor.userData.joint = 'waist_pitch';
robot.meshes.find((m) => m.name === 'head_link').add(visor);

// State
let current = null, joint = null, view = null, sweep = null;
let leaving = [];
let goal = 0;            // where the chosen joint is heading
let demo = null;         // seconds into the automatic run between the stops
let shown = 170;
const pose = new Map();  // target angle of every joint
const orbit = { az: 0, el: 0 };
const cam = { az: rad(64), el: rad(4), dist: 3.55, aim: new THREE.Vector3(0.1, 0.64, 0), shift: 0.135 };
const HOME = new THREE.Vector3(0.1, 0, 0);

// Panel
const slider = $('#angle');
const bars = new Map();
for (const [label, ids] of LIMBS) {
  const li = document.createElement('li');
  li.innerHTML = `<ol></ol><span>${label}</span>`;
  for (const id of ids) {
    const j = robot.joints.get(id);
    const span = toDeg(j.max - j.min);
    const item = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.style.setProperty('--h', span / 330);
    b.setAttribute('aria-label', `${nameOf(id)}: ${doesOf(id).toLowerCase()}, ${span} degrees`);
    b.addEventListener('click', () => select(id));
    b.addEventListener('focus', () => b.matches(':focus-visible') && tip(id, b));
    b.addEventListener('blur', () => tip(null));
    bars.set(id, b);
    item.append(b);
    li.firstChild.append(item);
  }
  $('#rail').append(li);
}

const dots = HINTS.map((id) => {
  const el = document.createElement('i');
  $('.marks').append(el);
  return { el, id, joint: robot.joints.get(id), x: 0, y: 0 };
});

function select(id, { instant = false } = {}) {
  if (id === current && demo === null) { demo = 0; return; }
  if (id === current) return;
  if (sweep) leaving.push(sweep);
  if (joint) bars.get(current).removeAttribute('aria-current');
  current = id;
  joint = robot.joints.get(id);
  view = viewOf(id);
  for (const j of robot.joints.values()) pose.set(j.id, rad(view.pose[j.id] ?? 0));
  goal = pose.get(id);
  orbit.az = orbit.el = 0;
  if (instant) {
    for (const j of robot.joints.values()) robot.set(j, pose.get(j.id));
    robot.ground();
  }
  // Ghosts must not cover the real limb.
  const limb = new Set();
  joint.body.traverse((o) => { if (o.isMesh) limb.add(o); });
  for (const m of [...robot.meshes, visor]) {
    const on = limb.has(m);
    Object.assign(m.material, { stencilWrite: on, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp });
  }
  sweep = makeSweep(joint, { ...view, color: '#ff4b1f' });
  demo = calm.matches || instant ? null : -0.75;

  const span = toDeg(joint.max - joint.min);
  bars.get(id).setAttribute('aria-current', 'true');
  $('#name').textContent = nameOf(id);
  $('#does').textContent = doesOf(id);
  $('#torque').textContent = `${joint.torque} N·m`;
  $('#moves').textContent = `${joint.mass.toFixed(1)} kg`;
  $('#stop-min').textContent = $('#from').textContent = `${signed(toDeg(joint.min))}°`;
  $('#stop-max').textContent = $('#to').textContent = `${signed(toDeg(joint.max))}°`;
  Object.assign(slider, { min: toDeg(joint.min), max: toDeg(joint.max) });
  slider.setAttribute('aria-label', `${nameOf(id)} angle`);
  if (instant || calm.matches) shown = span;
  if (!instant) try { history.replaceState(null, '', `#${id.replace(/_/g, '-')}`); } catch { /* framed */ }
}

// Rest, first stop, second stop, rest.
const RUN = [0.9, 1.7, 0.9];
const glide = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
function runDemo(dt) {
  const rest = pose.get(current);
  demo += dt;
  if (demo < 0) return rest;
  const path = [rest, joint.min, joint.max, rest];
  let t = demo;
  for (let i = 0; i < RUN.length; i++) {
    if (t < RUN[i]) return path[i] + (path[i + 1] - path[i]) * glide(t / RUN[i]);
    t -= RUN[i];
  }
  demo = null;
  return rest;
}

// Pointer: press a limb to choose it, pull the chosen one to turn it, pull anything else to look around.
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let press = null, hover = null, hoverAt = null;
const aim = (e) => {
  const b = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
  ray.setFromCamera(mouse, camera);
};
const pick = (e) => {
  aim(e);
  const reach = e.pointerType === 'touch' ? 26 : 13;
  let best = null, d = reach;
  for (const dot of dots) {
    if (dot.el.hidden) continue;
    const l = Math.hypot(dot.x - e.clientX, dot.y - e.clientY);
    if (l < d) { d = l; best = dot.id; }
  }
  if (best) return { id: best, own: false };
  const k = sweep.point(joint.angle, sweep.radius).project(camera);
  if (Math.hypot(((k.x + 1) / 2) * stage.size.w - e.clientX, ((1 - k.y) / 2) * stage.size.h - e.clientY) < reach * 1.8) return { id: current, own: true };
  const hit = ray.intersectObjects(robot.meshes, false)[0];
  if (!hit) return null;
  let own = false;
  for (let o = hit.object; o; o = o.parent) if (o === joint.body) own = true;
  return { id: hit.object.userData.joint, own };
};
canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  const p = pick(e);
  canvas.setPointerCapture(e.pointerId);
  press = { x: e.clientX, y: e.clientY, id: p?.id ?? null, own: p?.own ?? false, moved: false, from: { ...orbit }, start: goal, grab: p?.own ? sweep.angleAt(ray.ray, joint.angle) : null };
});
canvas.addEventListener('pointermove', (e) => {
  if (!press) { if (e.pointerType !== 'touch') hoverAt = e; return; }
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  if (!press.moved && Math.hypot(dx, dy) < 5) return;
  if (!press.moved && press.own) press.start = goal = joint.angle;
  press.moved = true;
  if (press.own) {
    demo = null;
    aim(e);
    const a = press.grab === null ? null : sweep.angleAt(ray.ray, press.last ?? press.grab);
    if (a !== null) { press.last = a; goal = press.start + a - press.grab; } else goal = press.start + (dx - dy) * 0.008;
    goal = clamp(goal, joint.min, joint.max);
  } else {
    orbit.az = clamp(press.from.az - dx * 0.006, -1.5, 1.5);
    orbit.el = clamp(press.from.el + dy * 0.004, -0.12, 0.8);
  }
  document.documentElement.dataset.drag = press.own ? 'joint' : 'view';
  tip(null);
});
const release = () => {
  if (press && !press.moved && press.id) select(press.id);
  press = null;
  delete document.documentElement.dataset.drag;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', () => { press = null; delete document.documentElement.dataset.drag; });
canvas.addEventListener('pointerleave', () => { hoverAt = null; hover = null; canvas.style.cursor = ''; tip(null); });

slider.addEventListener('input', () => { demo = null; goal = rad(Number(slider.value)); });

// The bars are thin, so the whole strip listens and takes the nearest one.
const rail = $('#rail');
const wide = matchMedia('(min-aspect-ratio: 9/10)'); // bars stand along the right edge
let scrub = false;
const nearest = (e) => {
  let id = null, d = Infinity;
  for (const [k, b] of bars) { const r = b.getBoundingClientRect(); const l = wide.matches ? Math.abs(r.top + r.height / 2 - e.clientY) : Math.abs(r.left + r.width / 2 - e.clientX); if (l < d) { d = l; id = k; } }
  return id;
};
rail.addEventListener('pointerdown', (e) => { scrub = true; rail.setPointerCapture(e.pointerId); tip(nearest(e), bars.get(nearest(e))); });
rail.addEventListener('pointermove', (e) => { const id = nearest(e); tip(id, bars.get(id)); });
rail.addEventListener('pointerup', (e) => { if (scrub) select(nearest(e)); scrub = false; if (e.pointerType === 'touch') tip(null); });
rail.addEventListener('pointerleave', () => tip(null));
rail.addEventListener('pointercancel', () => { scrub = false; tip(null); });

let tipped = null;
function tip(id, el, x, y) {
  const t = $('#tip');
  t.hidden = !id;
  if (tipped && tipped !== id) bars.get(tipped).classList.remove('on');
  tipped = id;
  if (!id) return;
  if (el) { el.classList.add('on'); const r = el.getBoundingClientRect(); x = r.left + r.width / 2; y = rail.getBoundingClientRect().top - 8; if (wide.matches) { x = r.left - 14; y = r.top + r.height / 2; } }
  t.dataset.side = el && wide.matches ? 'left' : 'top';
  t.innerHTML = `<b>${nameOf(id)}</b> ${doesOf(id)}`;
  const w = t.offsetWidth / 2 + 12;
  t.style.translate = `${t.dataset.side === 'left' ? x : clamp(x, w, innerWidth - w)}px ${y}px`;
}

const put = (el, p, dot) => {
  p.project(camera);
  const x = ((p.x + 1) / 2) * stage.size.w, y = ((1 - p.y) / 2) * stage.size.h;
  el.style.translate = `${x}px ${y}px`;
  if (dot) Object.assign(dot, { x, y });
};
const spot = new THREE.Vector3();
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

function frameCamera(dt) {
  const { w, h } = stage.size;
  const tall = w / h < 0.9;
  const fit = tall ? Math.max(1.12, 0.98 / (w / h) * 0.72) : Math.max(1, 1.62 / (w / h));
  const k = dt === null ? null : 4.2;
  const to = (a, b) => (k === null ? b : damp(a, b, k, dt));
  joint.body.getWorldPosition(spot);
  HOME.y = view.y;
  const want = spot.clone().lerp(HOME, 1 - view.near);
  cam.aim.set(to(cam.aim.x, want.x), to(cam.aim.y, want.y), to(cam.aim.z, want.z));
  cam.az = to(cam.az, rad(view.az) + orbit.az);
  cam.el = to(cam.el, rad(view.el) + orbit.el);
  cam.dist = to(cam.dist, view.dist * fit);
  cam.shift = to(cam.shift, tall ? 0 : view.az < 0 ? 0.09 : 0.135);
  camera.position.set(Math.cos(cam.az) * Math.cos(cam.el), Math.sin(cam.el), -Math.sin(cam.az) * Math.cos(cam.el)).multiplyScalar(cam.dist).add(cam.aim);
  camera.position.y = Math.max(0.06, camera.position.y);
  camera.lookAt(cam.aim);
  camera.setViewOffset(w, h, -w * cam.shift, tall ? h * 0.075 : 0, w, h);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  // The key light stands next to the camera, on the side the robot faces.
  const s = Math.sin(cam.az) >= 0 ? 1 : -1;
  key.position.x = to(key.position.x, 2.1);
  key.position.y = 5.2;
  key.position.z = to(key.position.z, -2.9 * s);
}

function tick(dt, draw = true) {
  if (demo !== null) goal = runDemo(dt);
  for (const j of robot.joints.values()) {
    const mine = j === joint;
    const to = mine ? goal : pose.get(j.id);
    robot.set(j, calm.matches ? to : damp(j.angle, to, mine ? 16 : 5.5, dt));
  }
  robot.ground();
  frameCamera(calm.matches ? null : dt);

  leaving = leaving.filter((s) => { s.update(0, true); if (!s.fade(calm.matches ? 1 : dt)) return true; s.dispose(); return false; });
  sweep.update(dt, calm.matches);
  see.hidden = [see.hidden[0], sweep.group, ...leaving.map((s) => s.group)];

  if (hoverAt && !press) {
    const p = pick(hoverAt);
    hover = p && p.id !== current ? p.id : null;
    canvas.style.cursor = p?.own ? 'grab' : p?.id ? 'pointer' : '';
    if (!scrub) tip(hover, null, hoverAt.clientX, hoverAt.clientY - 22);
    hoverAt = null;
  }
  for (const m of robot.meshes) {
    const e = damp(m.userData.glow ?? 0, hover && m.userData.joint === hover ? 0.42 : 0, 14, dt);
    if (Math.abs(e - (m.userData.glow ?? 0)) > 1e-4) { m.userData.glow = e; m.material.emissive.set('#ff4b1f').multiplyScalar(e); }
  }

  const span = toDeg(joint.max - joint.min);
  shown = Math.abs(span - shown) < 0.6 ? span : damp(shown, span, 7, dt);
  const n = String(Math.round(shown));
  if ($('#span').textContent !== n) $('#span').textContent = n;
  const now = toDeg(joint.angle);
  $('#now').textContent = `${signed(now)}°`;
  if (document.activeElement !== slider || demo !== null) slider.value = now;
  slider.style.setProperty('--at', (joint.angle - joint.min) / (joint.max - joint.min));
  slider.setAttribute('aria-valuetext', `${now} degrees`);

  const r = sweep.radius, k = sweep.scale;
  put($('#stop-min'), sweep.point(joint.min, r + 0.06 * k));
  put($('#stop-max'), sweep.point(joint.max, r + 0.06 * k));
  put($('#now'), sweep.point(joint.angle, r - 0.05 * k));
  const edge = stage.size.w / stage.size.h < 0.9 ? stage.size.h - 250 : Infinity; // the panel starts here on phones
  for (const d of dots) {
    put(d.el, d.joint.body.getWorldPosition(spot), d);
    d.el.hidden = d.id === current || d.y > edge;
  }
  if (!draw) return;
  stage.renderer.shadowMap.needsUpdate = true;
  stage.render();
}

const fromHash = () => { const id = location.hash.slice(1).replace(/-/g, '_'); return robot.joints.has(id) ? id : null; };
addEventListener('hashchange', () => { const id = fromHash(); if (id) select(id); });

stage.resize(innerWidth, innerHeight);
select(fromHash() ?? 'left_knee', { instant: true });
frameCamera(null);
await document.fonts.ready;

const watched = !query.has('tier');
if (query.has('still')) {
  // Frame by frame, for recording: window.step(seconds, draw)
  sweep.update(9, false);
  tick(1e-3);
  window.step = tick;
  window.pickJoint = select;
} else {
  let last = performance.now();
  const loop = (t) => {
    const raw = (t - last) / 1000;
    last = t;
    if (watched && raw < 0.4) stage.watch(raw);
    tick(Math.min(raw, 0.05));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
let queued = 0;
addEventListener('resize', () => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => { stage.resize(innerWidth, innerHeight); frameCamera(null); if (query.has('still')) tick(1e-3); }); });
document.documentElement.dataset.ready = 'true';
