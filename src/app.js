import * as THREE from 'three';
import { loadRobot } from './robot.js';
import { makeSweep } from './sweep.js';
import { makeStage } from './stage.js';
import { makeMotors, LAYERS } from './motors.js';
import { VISOR } from './parts.js';
import { COMMANDS } from './commands.js';
import { WALKS } from './life.js';
import { LIMBS, HINTS, nameOf, doesOf, viewOf } from './joints.js';

const rad = THREE.MathUtils.degToRad;
// Taken apart, the robot spreads its limbs so the pieces do not cover each other.
const SPREAD = Object.fromEntries(Object.entries({ left_hip_roll: 17, right_hip_roll: -17, left_ankle_roll: -8, right_ankle_roll: 8, left_shoulder_roll: 62, right_shoulder_roll: -62, left_elbow: 88, right_elbow: 88 }).map(([k, v]) => [k, rad(v)]));
const toDeg = (r) => Math.round(THREE.MathUtils.radToDeg(r));
const signed = (n) => (n < 0 ? `−${-n}` : `${n}`);
const { clamp, lerp } = THREE.MathUtils;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const V3 = (...a) => new THREE.Vector3(...a);
const $ = (s) => document.querySelector(s);
const root = document.documentElement;
const query = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(pointer: coarse)').matches;
const wide = matchMedia('(min-aspect-ratio: 9/10)'); // bars stand along the right edge

const canvas = $('#stage');
const stage = makeStage(canvas, { tier: query.has('tier') ? Number(query.get('tier')) : coarse ? 2 : 0 });
const { scene, camera, key, see } = stage;

const finishes = {
  shell: new THREE.MeshPhysicalMaterial({ color: '#f4f5f6', roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
  dark: new THREE.MeshPhysicalMaterial({ color: '#17191c', roughness: 0.38, metalness: 0.2, clearcoat: 0.5, clearcoatRoughness: 0.3 }),
  alloy: new THREE.MeshStandardMaterial({ color: '#9aa0a7', roughness: 0.3, metalness: 0.88 }),
  grey: new THREE.MeshPhysicalMaterial({ color: '#565c65', roughness: 0.5, clearcoat: 0.2, clearcoatRoughness: 0.5 }),
  rubber: new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.72 }),
  glass: new THREE.MeshPhysicalMaterial({ color: '#050608', roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03 }),
};
const robot = await loadRobot((_, __, finish) => finishes[finish], (p) => $('main').style.setProperty('--loaded', p));
scene.add(robot.root);

// The open file ships without the face plate, so the visor is ours.
const head = robot.meshes.find((m) => m.name === 'head_link');
const visor = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), finishes.glass.clone());
visor.scale.set(0.05, 0.047, 0.066);
visor.position.set(0.006, 0, 0.438);
visor.castShadow = visor.receiveShadow = true;
{
  const [name, note, , dir, dist] = VISOR;
  visor.userData = { joint: 'waist_pitch', link: 'torso_link', part: { name, note, region: 'Head', drawn: true, size: [100, 94, 132] }, home: visor.position.clone(), move: V3(...dir).multiplyScalar(dist) };
}
head.add(visor);
robot.meshes.push(visor);
const ORANGE = new THREE.Color('#ff4b1f');
for (const m of robot.meshes) { m.material.emissive = new THREE.Color(0, 0, 0); m.userData.paint = m.material.color.clone(); }

const motors = makeMotors(robot);
scene.add(motors.group);
const REAL = robot.meshes.length - 1, DRAWN = motors.pieces + 1;

// Two ropes for lifting it by the shoulder loops.
const ropes = [1, -1].map((s) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 4, 10).translate(0, 2, 0), new THREE.MeshStandardMaterial({ color: '#0c1a33', roughness: 0.8, transparent: true }));
  m.visible = false;
  scene.add(m);
  return { m, at: V3(0.003, 0.073 * s, 0.305) };
});
// Marks on the floor, so walking reads as walking.
const marks = new THREE.Mesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { uAt: { value: new THREE.Vector2() }, uShow: { value: 0 } },
  vertexShader: 'varying vec2 vP; void main(){ vec4 w = modelMatrix * vec4(position,1.); vP = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `uniform vec2 uAt; uniform float uShow; varying vec2 vP;
    void main(){ vec2 c = abs(fract(vP * 2. + .5) - .5) * .5; vec2 w = fwidth(vP) * .7 + .0022; float bar = (1. - smoothstep(w.x * .6, w.x, c.x)) * step(c.y, .028) + (1. - smoothstep(w.y * .6, w.y, c.y)) * step(c.x, .028);
      float far = 1. - smoothstep(1.2, 3.6, distance(vP, uAt)); gl_FragColor = vec4(.02, .06, .16, min(1., bar) * .42 * far * uShow); }`,
}));
marks.position.y = 0.001;
marks.renderOrder = -1;
scene.add(marks);

// ---------- state
let mode = 'joint';               // 'joint' studies one joint, 'alive' hands the body to physics
let current = null, joint = null, view = null, sweep = null, leaving = [];
let goal = 0, demo = null, shown = 170;
let life = null, loading = null, waiting = null;
let apart = 0, apartTo = 0, stageOf = { out: 0, spread: 0 };
let chosen = null, hovered = null; // { mesh } or { motor, layer }
const pose = new Map();
const base = { x: 0, y: 0, yaw: 0 };
const blend = { w: 1, angles: new Map(), p: V3(), q: new THREE.Quaternion() };
const orbit = { az: 0, el: 0 };
const cam = { az: rad(64), el: rad(4), dist: 3.55, aim: V3(0.1, 0.64, 0), shift: 0.135, rise: 0 };

// ---------- panel
const slider = $('#angle'), apartSlider = $('#apart');
const bars = new Map();
for (const [label, ids] of LIMBS) {
  const li = document.createElement('li');
  li.innerHTML = `<ol></ol><span>${label}</span>`;
  for (const id of ids) {
    const j = robot.joints.get(id), span = toDeg(j.max - j.min);
    const item = document.createElement('li'), b = document.createElement('button');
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
const chips = new Map();
for (const [name, c] of [['stand', COMMANDS.stand], ['walk', WALKS.walk], ['turn', WALKS.turn], ...Object.entries(COMMANDS).slice(1), ['off', { label: 'Power off' }]]) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = c.label;
  b.addEventListener('click', () => order(name));
  chips.set(name, b);
  $('#commands').append(b);
}
const dots = HINTS.map((id) => {
  const el = document.createElement('i');
  $('.marks').append(el);
  return { el, id, joint: robot.joints.get(id), x: 0, y: 0 };
});
const facts = (rows) => { $('#facts').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join(''); };
const say = (el, text) => { if (el.textContent !== text) el.textContent = text; };

// ---------- joint study
function endSweep() { if (sweep) leaving.push(sweep); sweep = null; }
function select(id, { instant = false } = {}) {
  chosen = null;
  if (mode === 'alive') {
    base.x = life.data.qpos[0]; base.y = life.data.qpos[1]; base.yaw = life.heading();
    startBlend();
    mode = 'joint';
    current = null;
  }
  if (id === current && demo === null) { demo = 0; card(); return; }
  if (id === current) return;
  endSweep();
  if (current) bars.get(current).removeAttribute('aria-current');
  current = id;
  joint = robot.joints.get(id);
  view = viewOf(id);
  for (const j of robot.joints.values()) pose.set(j.id, rad(view.pose[j.id] ?? 0));
  goal = pose.get(id);
  orbit.az = orbit.el = 0;
  if (instant) for (const j of robot.joints.values()) robot.set(j, pose.get(j.id));
  // Ghosts must not cover the real limb.
  const limb = new Set();
  joint.body.traverse((o) => { if (o.isMesh) limb.add(o); });
  for (const m of robot.meshes) Object.assign(m.material, { stencilWrite: limb.has(m), stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp });
  sweep = makeSweep(joint, { ...view, color: '#ff4b1f' });
  demo = calm.matches || instant ? null : -0.75;
  bars.get(id).setAttribute('aria-current', 'true');
  $('#stop-min').textContent = $('#from').textContent = `${signed(toDeg(joint.min))}°`;
  $('#stop-max').textContent = $('#to').textContent = `${signed(toDeg(joint.max))}°`;
  Object.assign(slider, { min: toDeg(joint.min), max: toDeg(joint.max) });
  slider.setAttribute('aria-label', `${nameOf(id)} angle`);
  if (instant || calm.matches) shown = toDeg(joint.max - joint.min);
  if (!instant) try { history.replaceState(null, '', `#${id.replace(/_/g, '-')}`); } catch { /* framed */ }
  card();
}
const RUN = [0.9, 1.7, 0.9]; // rest, first stop, second stop, rest
const glide = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
function runDemo(dt) {
  const rest = pose.get(current), path = [rest, joint.min, joint.max, rest];
  demo += dt;
  if (demo < 0) return rest;
  let t = demo;
  for (let i = 0; i < RUN.length; i++) { if (t < RUN[i]) return path[i] + (path[i + 1] - path[i]) * glide(t / RUN[i]); t -= RUN[i]; }
  demo = null;
  card();
  return rest;
}

// ---------- alive
function startBlend() {
  blend.w = 0;
  for (const j of robot.joints.values()) blend.angles.set(j.id, j.angle);
  blend.p.copy(robot.pelvis.position);
  blend.q.copy(robot.pelvis.quaternion);
}
function wake() {
  loading ??= import('./physics.js').then((m) => m.boot([...robot.joints.keys()])).then((l) => { life = l; if (waiting) { const n = waiting; waiting = null; order(n); } })
    .catch((e) => { console.error(e); loading = null; waiting = null; say($('#does'), 'The physics engine did not load. Check the connection and press the button again.'); });
  return loading;
}
function order(name) {
  if (!life) { waiting = name; wake(); card(); return; }
  chosen = null;
  if (mode === 'joint') {
    startBlend();
    life.place(base.x, base.y, base.yaw);
    mode = 'alive';
    demo = null;
    endSweep();
    if (current) bars.get(current).removeAttribute('aria-current');
    current = null;
    orbit.az = orbit.el = 0;
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* framed */ }
  }
  life.command(name);
  card();
}
const MOOD = {
  walker: 'Taking steps to catch its balance.', fallen: 'It fell. Two ropes will lift it by the shoulder loops.', lift: 'Hoisted by its shoulder loops, the way test stands do it.',
  off: 'No current in the motors, so nothing holds it up. Press Stand to lift it.',
};
const HOWTO = coarse ? 'Real physics. Drag a limb to shove it.' : 'Real physics. Grab any limb and shove it.';

// ---------- card
function card() {
  root.dataset.mode = chosen ? 'part' : mode === 'joint' && apartTo > 0.2 && demo === null ? 'apart' : mode;
  if (chosen?.mesh) {
    const { part } = chosen.mesh.userData;
    say($('#name'), part.name); say($('#does'), part.note);
    facts([['Where', part.region], ['Size', `${part.size.join(' × ')} mm`], ['Shape', part.drawn ? 'Our drawing' : 'Unitree’s open model']]);
  } else if (chosen) {
    const { motor: k, layer } = chosen, [name, note] = LAYERS[layer];
    say($('#name'), name); say($('#does'), note);
    facts([['Motor', nameOf(k.joint.id)], ['Type and gear', `${k.type}, ${k.ratio}:1`], ['Shape', 'Our drawing']]);
  } else if (waiting) {
    say($('#name'), 'Waking up'); say($('#does'), 'Loading the physics engine, about 2 MB.'); facts([]);
  } else if (mode === 'joint' && apartTo > 0.2 && demo === null) {
    say($('#name'), 'Taken apart'); say($('#does'), `Click any part to see what it does. ${coarse ? 'Drag' : 'Drag the background'} to look around.`);
    facts([['From Unitree’s open model', `${REAL} parts`], ['Drawn by us', `${DRAWN} parts`]]);
  } else if (mode === 'joint') {
    say($('#name'), nameOf(current)); say($('#does'), doesOf(current));
    facts([['Torque limit', `${joint.torque} N·m`], ['Weight it moves', `${joint.mass.toFixed(1)} kg`]]);
  }
}
let slow = 0;
function aliveCard(dt) {
  if (chosen || mode !== 'alive' || waiting) return;
  const { mode: m, command } = life.state, d = life.data;
  const c = COMMANDS[command] ?? WALKS[command];
  say($('#name'), m === 'off' ? 'Powered off' : m === 'fallen' ? 'Down' : m === 'lift' ? 'Getting up' : m === 'walker' && !WALKS[command] ? 'Recovering' : c?.doing ?? 'Standing');
  say($('#does'), MOOD[m] && !(m === 'walker' && WALKS[command]) ? MOOD[m] : HOWTO);
  if ((slow -= dt) > 0) return;
  slow = 0.25;
  let best = 0, who = 0;
  for (let i = 0; i < 29; i++) { const f = Math.abs(d.actuator_force[i]); if (f > best) { best = f; who = i; } }
  facts([['Speed', `${Math.hypot(d.qvel[0], d.qvel[1]).toFixed(1)} m/s`], ['Hardest working motor', m === 'off' ? 'none' : `${nameOf(life.names[who])}, ${Math.round(best)} N·m`]]);
}

// ---------- pointer
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), plane = new THREE.Plane(), spot = V3();
let press = null, hoverAt = null;
const aim = (e) => {
  const b = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
  ray.setFromCamera(mouse, camera);
};
const studying = () => mode === 'joint' && apart < 0.12;
const pick = (e) => {
  aim(e);
  if (studying()) {
    const reach = e.pointerType === 'touch' ? 26 : 13;
    let best = null, d = reach;
    for (const dot of dots) { if (dot.el.hidden) continue; const l = Math.hypot(dot.x - e.clientX, dot.y - e.clientY); if (l < d) { d = l; best = dot.id; } }
    if (best) return { id: best };
    const k = sweep.point(joint.angle, sweep.radius).project(camera);
    if (Math.hypot(((k.x + 1) / 2) * stage.size.w - e.clientX, ((1 - k.y) / 2) * stage.size.h - e.clientY) < reach * 1.8) return { id: current, own: true };
  }
  const hit = ray.intersectObjects(robot.meshes, false)[0], inner = motors.pick(ray);
  if (inner && (!hit || inner.distance < hit.distance)) return { motor: motors.list.find((k) => k.joint.id === inner.joint), layer: inner.layer };
  if (!hit) return null;
  let own = false;
  if (mode === 'joint') for (let o = hit.object; o; o = o.parent) if (o === joint.body) own = true;
  return { id: hit.object.userData.joint, own, mesh: hit.object, point: hit.point };
};
const toSim = (v) => [v.x, -v.z, v.y];
canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  const p = pick(e);
  canvas.setPointerCapture(e.pointerId);
  press = { x: e.clientX, y: e.clientY, p, moved: false, from: { ...orbit }, start: goal, own: studying() && p?.own, grab: null };
  if (press.own) press.grab = sweep.angleAt(ray.ray, joint.angle);
  if (mode === 'alive' && p?.mesh) press.hold = p;
});
canvas.addEventListener('pointermove', (e) => {
  if (!press) { if (e.pointerType !== 'touch') hoverAt = e; return; }
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  if (!press.moved && Math.hypot(dx, dy) < 5) return;
  if (!press.moved) {
    if (press.own) press.start = goal = joint.angle;
    if (press.hold) { // take the limb where it was touched
      const body = robotBody(press.hold.mesh.userData.link);
      press.local = body.worldToLocal(press.hold.point.clone());
      press.body = body;
      life.grab(press.hold.mesh.userData.link, press.local.toArray(), toSim(press.hold.point));
    }
  }
  press.moved = true;
  aim(e);
  if (press.own) {
    demo = null;
    const a = press.grab === null ? null : sweep.angleAt(ray.ray, press.last ?? press.grab);
    if (a !== null) { press.last = a; goal = press.start + a - press.grab; } else goal = press.start + (dx - dy) * 0.008;
    goal = clamp(goal, joint.min, joint.max);
  } else if (!press.hold) {
    orbit.az = press.from.az - dx * 0.006;
    orbit.el = clamp(press.from.el + dy * 0.004, -0.12, 1.1);
  }
  root.dataset.drag = press.own || press.hold ? 'joint' : 'view';
  tip(null);
});
const robotBody = (link) => robot.meshes.find((m) => m.userData.link === link && m !== visor).parent;
const done = (click) => {
  if (click && press && !press.moved) {
    const { p } = press;
    if (!p) { if (chosen) { chosen = null; card(); } } else if (studying() && p.id) select(p.id);
    else if (p.mesh || p.motor) { const same = chosen && chosen.mesh === p.mesh && chosen.motor === p.motor && chosen.layer === p.layer; chosen = same ? null : p; if (chosen) orbit.az = orbit.el = 0; card(); }
  }
  life?.release();
  press = null;
  delete root.dataset.drag;
};
canvas.addEventListener('pointerup', () => done(true));
canvas.addEventListener('pointercancel', () => done(false));
canvas.addEventListener('pointerleave', () => { hoverAt = null; hovered = null; canvas.style.cursor = ''; tip(null); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && chosen) { chosen = null; card(); } });
slider.addEventListener('input', () => { demo = null; goal = rad(Number(slider.value)); });
apartSlider.addEventListener('input', () => { apartTo = Number(apartSlider.value) / 100; if (apartTo < 0.12 && chosen?.motor) chosen = null; card(); });
$('#take').addEventListener('click', () => { apartTo = apartTo > 0.5 ? 0 : 1; if (!apartTo) chosen = null; card(); });

// The bars are thin, so the whole strip listens and takes the nearest one.
const rail = $('#rail');
let scrub = false, tipped = null;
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
function tip(id, el, x, y, html) {
  const t = $('#tip');
  t.hidden = !id;
  if (tipped && tipped !== id) bars.get(tipped)?.classList.remove('on');
  tipped = id;
  if (!id) return;
  const beside = el && wide.matches;
  if (el) { el.classList.add('on'); const r = el.getBoundingClientRect(); x = beside ? r.left - 14 : r.left + r.width / 2; y = beside ? r.top + r.height / 2 : rail.getBoundingClientRect().top - 8; }
  t.dataset.side = beside ? 'left' : 'top';
  t.innerHTML = html ?? `<b>${nameOf(id)}</b> ${doesOf(id)}`;
  const w = t.offsetWidth / 2 + 12;
  t.style.translate = `${beside ? x : clamp(x, w, innerWidth - w)}px ${y}px`;
}

// ---------- labels with leader lines
const LABELS = 26;
const tags = Array.from({ length: LABELS }, () => { const b = document.createElement('b'); b.hidden = true; $('.labels').append(b); return b; });
const wires = $('#wires');
const KEYPARTS = ['head_link', 'torso_link', 'torso_link.1', 'torso_link.10', 'pelvis_contour_link.1', 'waist_yaw_link.1', 'left_hip_yaw_link', 'left_hip_yaw_link.1', 'left_knee_link.1', 'left_knee_link.7', 'left_ankle_roll_link.3', 'left_elbow_link', 'left_rubber_hand', 'right_shoulder_roll_link', 'right_knee_link', 'right_ankle_roll_link', 'right_wrist_pitch_link'];
const centre = (m) => m.localToWorld(spot.copy(m.geometry.boundingSphere.center)).clone();
function labelSet() {
  if (apart < 0.3) return chosen ? [chosen.mesh ? { text: chosen.mesh.userData.part.name, at: centre(chosen.mesh), on: true } : null].filter(Boolean) : [];
  const motorTag = (k) => ({ text: `${nameOf(k.joint.id)} motor`, at: k.centre.clone() });
  if (chosen?.motor) return LAYERS.map(([name], i) => ({ text: name, at: motors.point(chosen.motor, i, stageOf.spread), on: i === chosen.layer }));
  if (chosen?.mesh) {
    const { link } = chosen.mesh.userData;
    return [...robot.meshes.filter((m) => m.userData.link === link).map((m) => ({ text: m.userData.part.name, at: centre(m), on: m === chosen.mesh })),
      ...motorsOf(link).map(motorTag)];
  }
  return [...KEYPARTS.map((n) => robot.meshes.find((m) => m.name === n)).filter(Boolean).map((m) => ({ text: m.userData.part.name, at: centre(m) })), ...motors.list.filter((k) => /left_(hip_pitch|shoulder_yaw)|right_knee|right_elbow/.test(k.joint.id)).map(motorTag)];
}
function drawLabels() {
  const { w, h } = stage.size, tall = w / h < 0.9;
  let list = labelSet().slice(0, LABELS);
  const box = tall ? [10, w - 10, 96, h - panelTop - 8] : [w * 0.31, w * 0.835, 92, h - 150];
  list.forEach((l) => { l.at.project(camera); l.x = ((l.at.x + 1) / 2) * w; l.y = ((1 - l.at.y) / 2) * h; });
  list = list.filter((l) => l.x > box[0] && l.x < box[1] && l.y > 20 && l.y < box[3] + 40);
  if (tall && !chosen) list = list.filter((_, i) => i % 2 === 0);
  const mid = list.reduce((s, l) => s + l.x, 0) / (list.length || 1);
  let lines = '';
  const gap = tall ? 19 : 25;
  for (const side of [-1, 1]) {
    const col = list.filter((l) => (l.x < mid ? -1 : 1) === side).sort((a, b) => a.y - b.y);
    let y = box[2];
    const room = (box[3] - box[2]) / Math.max(1, col.length);
    col.forEach((l, i) => { l.ly = Math.max(y, Math.min(l.y, box[3] - (col.length - i) * Math.min(gap, room))); y = l.ly + Math.min(gap, room); l.side = side; });
  }
  tags.forEach((b, i) => {
    const l = list[i];
    b.hidden = !l;
    if (!l) return;
    say(b, l.text);
    b.className = l.on ? 'on' : '';
    b.dataset.side = l.side;
    const x = l.side < 0 ? box[0] : box[1];
    b.style.translate = `${x}px ${l.ly}px`;
    const edge = x - l.side * (b.offsetWidth + 7);
    lines += `<path${l.on ? ' class="on"' : ''} d="M${edge.toFixed(1)} ${l.ly.toFixed(1)}L${l.x.toFixed(1)} ${l.y.toFixed(1)}"/><circle cx="${l.x.toFixed(1)}" cy="${l.y.toFixed(1)}" r="2.6"/>`;
  });
  if (press?.hold && press.moved) { // the hand's string
    press.body.localToWorld(spot.copy(press.local)).project(camera);
    lines += `<path class="pull" d="M${((spot.x + 1) / 2) * w} ${((1 - spot.y) / 2) * h}L${((mouse.x + 1) / 2) * w} ${((1 - mouse.y) / 2) * h}"/>`;
  }
  wires.innerHTML = lines;
}

const put = (el, p, dot) => {
  p.project(camera);
  const x = ((p.x + 1) / 2) * stage.size.w, y = ((1 - p.y) / 2) * stage.size.h;
  el.style.translate = `${x}px ${y}px`;
  if (dot) Object.assign(dot, { x, y });
};

// ---------- camera
let panelTop = 0;
const measure = () => { panelTop = wide.matches ? 0 : innerHeight - $('.card').getBoundingClientRect().top; };
function frameCamera(dt) {
  const { w, h } = stage.size, tall = w / h < 0.9;
  const fit = tall ? Math.max(1.12, 0.74 / (w / h)) : Math.max(1, 1.62 / (w / h));
  const to = (a, b, k = 4.2) => (dt === null ? b : damp(a, b, k, dt));
  let az, el, dist, want, shift = 0.135;
  const at = V3(base.x, 0, -base.y);
  if (chosen && (apart > 0.12 || mode === 'alive')) {
    if (chosen.mesh) {
      const c = centre(chosen.mesh), g = apart > 0.12 ? robot.meshes.filter((m) => m.userData.link === chosen.mesh.userData.link) : [chosen.mesh];
      const b = new THREE.Box3();
      for (const m of g) b.expandByPoint(centre(m));
      want = b.getCenter(V3()).lerp(c, 0.35);
      dist = clamp(b.getSize(V3()).length() * 2.7 + chosen.mesh.geometry.boundingSphere.radius * 2.4 + 0.7, 1.15, 2.7);
      az = cam.az - orbit.az; el = rad(8);
      const side = chosen.mesh.userData.link.startsWith('right') ? -1 : chosen.mesh.userData.link.startsWith('left') ? 1 : 0;
      az = base.yaw + rad(side < 0 ? -58 : 58);
    } else {
      const k = chosen.motor;
      want = k.centre.clone();
      dist = k.R * 26 * (0.45 + 0.55 * stageOf.spread);
      const dir = V3(0, 0, 1).transformDirection(k.base);
      az = Math.atan2(-dir.z, dir.x) + Math.PI / 2 - 0.42; el = rad(12);
      if (Math.abs(dir.y) > 0.7) az = base.yaw + rad(k.joint.id.startsWith('right') ? -60 : 60);
      while (az - cam.az > Math.PI) az -= Math.PI * 2;
      while (az - cam.az < -Math.PI) az += Math.PI * 2;
    }
    shift = 0.09;
  } else if (mode === 'joint') {
    joint.body.getWorldPosition(spot);
    const full = at.clone().add(V3(0.1 * Math.cos(base.yaw), lerp(view.y, 0.98, Math.min(1, apart * 1.6)), -0.1 * Math.sin(base.yaw)));
    want = spot.clone().lerp(full, 1 - view.near * (1 - apart));
    az = lerp(rad(view.az), rad(34), Math.min(1, apart * 2)) + base.yaw; el = lerp(rad(view.el), rad(8), apart); dist = lerp(view.dist, 6.7, Math.min(1, apart * 1.6));
    shift = view.az < 0 ? 0.09 : 0.135;
  } else {
    want = at.clone().setY(lerp(0.66, 0.98, Math.min(1, apart * 1.6)));
    az = base.yaw0 + rad(52); el = rad(7); dist = lerp(4.3, 6.9, Math.min(1, apart * 1.6)); shift = 0.07;
  }
  if (apart > 0.2 && !chosen) shift = 0.07;
  const quick = mode === 'alive' ? 6 : 4.2;
  cam.aim.set(to(cam.aim.x, want.x, quick), to(cam.aim.y, want.y), to(cam.aim.z, want.z, quick));
  cam.az = to(cam.az, az + orbit.az); cam.el = to(cam.el, el + orbit.el);
  cam.dist = to(cam.dist, dist * fit); cam.shift = to(cam.shift, tall ? 0 : shift);
  camera.position.set(Math.cos(cam.az) * Math.cos(cam.el), Math.sin(cam.el), -Math.sin(cam.az) * Math.cos(cam.el)).multiplyScalar(cam.dist).add(cam.aim);
  camera.position.y = Math.max(0.06, camera.position.y);
  camera.lookAt(cam.aim);
  camera.setViewOffset(w, h, -w * cam.shift, tall ? h * 0.14 : h * lerp(0.045, 0.075, Math.max(apart, mode === 'alive' ? 0.8 : 0)), w, h);
  camera.near = 0.05;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  // The key light stands beside the camera, on the side the robot faces.
  const s = Math.sin(cam.az - base.yaw) >= 0 ? 1 : -1, a = base.yaw + s * 0.945;
  key.position.set(to(key.position.x, base.x + 3.58 * Math.cos(a)), 5.2, to(key.position.z, -base.y - 3.58 * Math.sin(a)));
  key.target.position.set(base.x, 0.6 + 0.3 * apart, -base.y);
  key.target.updateMatrixWorld();
  see.hidden[0].position.set(base.x, 0, -base.y);
}

// A chosen part keeps its neighbours, everything else steps aside.
const motorsOf = (link) => motors.list.filter((k) => k.frame.name === link || k.frame.parent?.name === link);
function soloUpdate(dt) {
  const on = chosen && apart > 0.12, link = chosen?.mesh?.userData.link ?? (chosen?.motor && (chosen.motor.frame.name || chosen.motor.frame.parent?.name));
  for (const m of robot.meshes) {
    const keep = !on || (chosen.mesh ? m.userData.link === link : false);
    const o = damp(m.userData.show ?? 1, keep ? 1 : 0, 9, dt);
    if (Math.abs(o - (m.userData.show ?? 1)) < 1e-4) continue;
    m.userData.show = o;
    if (m.material.transparent !== o < 0.995) { m.material.transparent = o < 0.995; m.material.needsUpdate = true; }
    m.material.opacity = o;
    m.castShadow = o > 0.5;
    m.visible = o > 0.03 || m === head; // the face plate hangs from the head
  }
  const near = on ? (chosen.motor ? [chosen.motor] : motorsOf(link)) : motors.list;
  for (const k of motors.list) k.show = damp(k.show ?? 1, near.includes(k) ? 1 : 0, 9, dt);
}

// ---------- every frame
const UP = V3(0, 0, 1), simQ = new THREE.Quaternion();
function place(dt) {
  const p = robot.pelvis;
  if (blend.w < 1) blend.w = calm.matches ? 1 : Math.min(1, blend.w + dt / 0.7);
  const b = blend.w * blend.w * (3 - 2 * blend.w);
  if (mode === 'alive') {
    life.step(dt);
    const q = life.data.qpos;
    life.names.forEach((n, i) => robot.set(robot.joints.get(n), lerp(blend.angles.get(n) ?? 0, q[7 + i], b)));
    simQ.set(q[4], q[5], q[6], q[3]);
    robot.gaps(0);
    p.position.set(q[0], q[1], q[2]).lerp(blend.p, 1 - b);
    p.quaternion.copy(simQ).slerp(blend.q, 1 - b);
    const solid = apart > 0.001 ? robot.lowest() : 0;
    stageOf = robot.explode(apart);
    if (apart > 0.001) p.position.z += (solid - robot.lowest()) * clamp(life.upright() * 2 - 0.6, 0, 1); // longer legs lift the body, not the floor
    if (blend.w < 1) p.position.z += Math.max(0, -robot.lowest());
    base.x = damp(base.x, q[0], 5, dt); base.y = damp(base.y, q[1], 5, dt);
    base.yaw = life.heading();
    base.yaw0 ??= base.yaw;
  } else {
    base.yaw0 = undefined;
    if (demo !== null) goal = runDemo(dt);
    for (const j of robot.joints.values()) {
      const mine = j === joint, to = apart > 0.12 && demo === null ? SPREAD[j.id] ?? 0 : mine ? goal : pose.get(j.id);
      robot.set(j, calm.matches ? to : damp(j.angle, to, mine ? 16 : 5.5, dt));
    }
    simQ.setFromAxisAngle(UP, base.yaw);
    p.quaternion.copy(simQ).slerp(blend.q, 1 - b);
    p.position.set(base.x, base.y, 0).lerp(blend.p.clone().setZ(0), 1 - b);
    stageOf = robot.explode(apart);
    robot.ground();
  }
  robot.root.updateMatrixWorld(true);
  motors.update(stageOf.out, stageOf.spread);
}
function tick(dt, draw = true) {
  apart = calm.matches ? apartTo : Math.abs(apartTo - apart) < 5e-4 ? apartTo : damp(apart, apartTo, document.activeElement === apartSlider && press === null ? 9 : 3.2, dt);
  if (document.activeElement !== apartSlider || Math.abs(Number(apartSlider.value) / 100 - apartTo) > 0.02) apartSlider.value = Math.round(apart * 100);
  apartSlider.style.setProperty('--at', apart);
  say($('#take'), apartTo > 0.5 ? 'Put together' : 'Take apart');
  place(dt);
  frameCamera(calm.matches ? null : dt);
  if (press?.hold && press.moved) { // where the hand is, at the depth of the limb
    const n = camera.getWorldDirection(V3());
    ray.setFromCamera(mouse, camera);
    if (ray.ray.intersectPlane(plane.setFromNormalAndCoplanarPoint(n, press.body.localToWorld(spot.copy(press.local))), spot)) {
      const real = press.body.localToWorld(press.local.clone()), b = life.bodies[press.hold.mesh.userData.link], R = life.data.xmat, X = life.data.xpos, l = press.local;
      const now = [0, 1, 2].map((k) => X[b * 3 + k] + R[b * 9 + k * 3] * l.x + R[b * 9 + k * 3 + 1] * l.y + R[b * 9 + k * 3 + 2] * l.z);
      life.drag([now[0] + spot.x - real.x, now[1] - (spot.z - real.z), now[2] + spot.y - real.y]);
    }
  }

  const study = studying();
  leaving = leaving.filter((s) => { s.update(0, true); if (!s.fade(calm.matches ? 1 : dt)) return true; s.dispose(); return false; });
  if (sweep) { sweep.group.visible = study; if (study) sweep.update(dt, calm.matches); }
  see.hidden = [see.hidden[0], marks, ...(sweep && study ? [sweep.group] : []), ...leaving.map((s) => s.group)];
  marks.position.x = base.x; marks.position.z = -base.y;
  marks.material.uniforms.uAt.value.set(base.x, -base.y);
  marks.material.uniforms.uShow.value = damp(marks.material.uniforms.uShow.value, mode === 'alive' ? 1 : 0, 4, dt);
  marks.visible = marks.material.uniforms.uShow.value > 0.01;
  const hung = mode === 'alive' && life.state.mode === 'lift' ? Math.min(1, life.state.lift * 3, (3.7 - life.state.lift) * 3) : 0;
  for (const { m, at } of ropes) { m.visible = hung > 0.01; if (m.visible) { m.material.opacity = hung; robotBody('torso_link').localToWorld(m.position.copy(at)); } }

  if (hoverAt && !press) {
    const p = pick(hoverAt);
    hovered = p;
    const x = hoverAt.clientX, y = hoverAt.clientY - 22;
    canvas.style.cursor = !p ? '' : study ? (p.own ? 'grab' : 'pointer') : mode === 'alive' && p.mesh && apart < 0.12 ? 'grab' : 'pointer';
    if (!scrub) {
      if (!p || (study && p.id === current)) tip(null);
      else if (study) tip(p.id, null, x, y);
      else tip('part', null, x, y, p.mesh ? `<b>${p.mesh.userData.part.name}</b> ${p.mesh.userData.part.region}` : `<b>${LAYERS[p.layer][0]}</b> ${nameOf(p.motor.joint.id)} motor`);
    }
    hoverAt = null;
  }
  const hot = hovered && !press ? hovered : null;
  for (const m of robot.meshes) {
    const lit = m === chosen?.mesh ? 0.5 : hot && (study ? hot.id && hot.id !== current && m.userData.joint === hot.id : m === hot.mesh) ? 0.42 : 0;
    const e = damp(m.userData.glow ?? 0, lit, 14, dt);
    if (Math.abs(e - (m.userData.glow ?? 0)) > 1e-4) { m.userData.glow = e; m.material.color.copy(m.userData.paint).lerp(ORANGE, Math.min(1, e * 1.7)); m.material.emissive.copy(ORANGE).multiplyScalar(e * 0.3); }
  }
  soloUpdate(dt);
  const inner = hot?.motor ? hot : chosen?.motor ? chosen : null;
  motors.glow(inner?.motor.joint.id, inner?.layer);

  root.dataset.study = study;
  if (study) {
    const span = toDeg(joint.max - joint.min);
    shown = Math.abs(span - shown) < 0.6 ? span : damp(shown, span, 7, dt);
    say($('#span'), String(Math.round(shown)));
    const r = sweep.radius, k = sweep.scale;
    put($('#stop-min'), sweep.point(joint.min, r + 0.06 * k));
    put($('#stop-max'), sweep.point(joint.max, r + 0.06 * k));
    put($('#now'), sweep.point(joint.angle, r - 0.05 * k));
  }
  if (mode === 'joint') {
    const now = toDeg(joint.angle);
    say($('#now'), `${signed(now)}°`);
    if (document.activeElement !== slider || demo !== null) slider.value = now;
    slider.style.setProperty('--at', (joint.angle - joint.min) / (joint.max - joint.min));
    slider.setAttribute('aria-valuetext', `${now} degrees`);
  }
  const edge = wide.matches ? Infinity : stage.size.h - panelTop;
  for (const d of dots) { put(d.el, d.joint.body.getWorldPosition(spot), d); d.el.hidden = !study || d.id === current || d.y > edge; }
  aliveCard(dt);
  const doing = mode === 'alive' ? (life.state.mode === 'off' ? 'off' : life.state.command) : waiting;
  for (const [n, b] of chips) { const on = n === doing; if ((b.getAttribute('aria-pressed') === 'true') !== on) b.setAttribute('aria-pressed', on); }
  drawLabels();
  if (!draw) return;
  stage.renderer.shadowMap.needsUpdate = true;
  stage.render();
}

const fromHash = () => { const id = location.hash.slice(1).replace(/-/g, '_'); return robot.joints.has(id) ? id : null; };
addEventListener('hashchange', () => { const id = fromHash(); if (id) select(id); });
say($('#count'), `${REAL} parts from Unitree’s open model, ${DRAWN} drawn by us`);

stage.resize(innerWidth, innerHeight);
select(fromHash() ?? 'left_knee', { instant: true });
measure();
place(1e-3);
frameCamera(null);
await document.fonts.ready;

if (query.has('still')) {
  // Frame by frame, for recording: g1.step(seconds, draw)
  sweep.update(9, false);
  tick(1e-3);
  window.g1 = { step: tick, select, order, wake, apart: (x, now) => { apartTo = x; if (now) apart = x; }, look: (az, el) => { orbit.az = az; orbit.el = el; }, part: (name) => { chosen = name ? { mesh: robot.meshes.find((m) => m.name === name) } : null; card(); }, motor: (id, layer) => { chosen = { motor: motors.list.find((k) => k.joint.id === id), layer }; card(); }, get life() { return life; } };
} else {
  let last = performance.now();
  const watched = !query.has('tier');
  const loop = (t) => {
    const raw = (t - last) / 1000;
    last = t;
    if (watched && raw < 0.4) stage.watch(raw);
    tick(Math.min(raw, 0.05));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  if (!coarse && !navigator.connection?.saveData) setTimeout(wake, 3500);
}
let queued = 0;
addEventListener('resize', () => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => { stage.resize(innerWidth, innerHeight); measure(); frameCamera(null); if (query.has('still')) tick(1e-3); }); });
root.dataset.ready = 'true';
