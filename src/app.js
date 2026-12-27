import * as THREE from 'three';
import { loadRobot } from './robot.js';
import { makeSweep } from './sweep.js';
import { makeStage } from './stage.js';
import { makeMotors, LAYERS } from './motors.js';
import { VISOR } from './parts.js';
import { COMMANDS } from './commands.js';
import { WALKS } from './life.js';
import { finishes, own } from './finish.js';
import { frames } from './frame.js';
import { GUIDE } from './guide.js';
import { QUIZ } from './quiz.js';
import { understand } from './talk.js';
import { makeSound } from './music.js';
import { LIMBS, HINTS, nameOf, doesOf, viewOf, HOME } from './joints.js';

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

const robot = await loadRobot((_, __, finish) => ({ clone: () => own(finish) }), (p) => $('main').style.setProperty('--loaded', p));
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
// A ring of light in the face plate shows the mood: blue is fine, orange is falling, dark is off.
const halo = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.022, 10, 90).rotateY(Math.PI / 2).translate(0.8, 0, 0), new THREE.MeshBasicMaterial({ color: '#7cc4ff', toneMapped: false }));
visor.add(halo);
// The frame under the panels: hidden until a panel comes off.
const framed = new Map();
const cableMat = new THREE.MeshPhysicalMaterial({ color: '#ff5a2b', roughness: 0.45, clearcoat: 0.4 }), boardMat = new THREE.MeshStandardMaterial({ color: '#14694c', roughness: 0.45 });
for (const [link, f] of Object.entries(frames())) {
  const main = robot.meshes.find((m) => m.userData.link === link && m.userData.move?.lengthSq() < 1e-6), size = f.sets.alloy.computeBoundingBox() ?? f.sets.alloy.boundingBox.getSize(V3());
  const m = new THREE.Mesh(f.sets.alloy, own('alloy'));
  m.name = `${link}.frame`;
  m.userData = { joint: main.userData.joint, link, frame: true, home: V3(), move: V3(), part: { name: f.name, note: f.note, region: main.userData.part.region, finish: 'alloy', drawn: true, size: size.toArray().map((v) => Math.round(v * 1000)) } };
  for (const [k, mat] of [['dark', own('dark')], ['pcb', boardMat], ['cable', cableMat]]) if (f.sets[k]) { const c = new THREE.Mesh(f.sets[k], mat); c.userData.owner = m; c.castShadow = c.receiveShadow = true; m.add(c); }
  m.castShadow = m.receiveShadow = true;
  main.parent.add(m);
  robot.meshes.push(m);
  framed.set(link, { frame: m, main });
}
const ORANGE = new THREE.Color('#ff4b1f');
for (const m of robot.meshes) { Object.assign(m.userData, { parent: m.parent, homeQ: m.quaternion.clone(), homeS: m.scale.clone(), off: 0, offTo: 0 }); m.material.emissive = new THREE.Color(0, 0, 0); m.userData.paint = m.material.color.clone(); }

// Five coats of paint for the panels.
const COATS = [['Cloud', '#eceef0'], ['Graphite', '#2b2e35'], ['Signal', '#ff4d1c'], ['Lagoon', '#1f62d8'], ['Moss', '#8aa45a']];
let coat = '#eceef0';
function wear(hex) {
  coat = hex;
  for (const m of robot.meshes) if (m.userData.part?.finish === 'shell') { m.userData.paint.set(hex); m.material.color.set(hex); m.userData.glow = 0; }
  try { localStorage.setItem('coat', hex); } catch { /* private */ }
}
const motors = makeMotors(robot);
scene.add(motors.group);
const REAL = robot.meshes.length - 1 - framed.size, DRAWN = motors.pieces + 1;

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
let goal = 0, demo = null, shown = 0, breath = 0;
let life = null, loading = null, waiting = null;
let xray = false, note = null;
let apart = 0, apartTo = 0, stageOf = { out: 0, spread: 0 };
let chosen = null, hovered = null; // { mesh } or { motor, layer }
const pose = new Map();
const base = { x: 0, y: 0, yaw: 0 };
const blend = { w: 1, angles: new Map(), p: V3(), q: new THREE.Quaternion() };
const orbit = { az: 0, el: 0 };
const lens = { zoom: 1, now: 1, look: V3(), at: V3(), keep: false }; // how close the visitor went, and to which spot
const cam = { az: rad(64), el: rad(4), dist: 3.55, aim: V3(0.1, 0.64, 0), shift: 0.09 };

// ---------- panel
const slider = $('#angle');
const sound = makeSound();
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
const button = (text, act, cls) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (cls) b.className = cls; b.addEventListener('click', act); return b; };
const quick = ['stand', 'walk', 'wave', 'dance', 'box', 'squat'];
const labelOf = (n) => (COMMANDS[n] ?? WALKS[n]).label;
for (const n of quick) { const b = button(labelOf(n), () => { queue = []; order(n); }); chips.set(n, b); $('#commands').append(b); }
$('#commands').append(button('All moves', () => { $('#moves').hidden = !$('#moves').hidden; }, 'more'), button('Throw a ball', throwBall, 'ball'));
{ const b = button('Power off', () => { queue = []; order('off'); }, 'off'); chips.set('off', b); $('#commands').append(b); }
for (const group of ['Move', 'Greet', 'Dance', 'Sport', 'Pose']) {
  const names = [...(group === 'Move' ? Object.keys(WALKS) : []), ...Object.keys(COMMANDS).filter((n) => COMMANDS[n].group === group)];
  const row = document.createElement('div');
  row.innerHTML = `<b>${group}</b>`;
  for (const n of names) { const b = button(labelOf(n), () => { queue = []; order(n); $('#moves').hidden = true; }); row.append(b); if (!chips.has(n)) chips.set(n, b); }
  $('#moves').append(row);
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
function goHome({ instant = false } = {}) {
  endSweep();
  if (current) bars.get(current).removeAttribute('aria-current');
  current = joint = null;
  demo = null;
  view = HOME;
  for (const j of robot.joints.values()) { pose.set(j.id, rad(HOME.pose[j.id] ?? 0)); if (instant) robot.set(j, pose.get(j.id)); }
  orbit.az = orbit.el = 0;
  unzoom();
  if (!instant) try { history.replaceState(null, '', location.pathname + location.search); } catch { /* framed */ }
  card();
}
function select(id, { instant = false } = {}) {
  chosen = null;
  if (broken()) whole();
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
  unzoom();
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
let queue = [], now = null;
function order(name) {
  if (!life) { waiting = name; wake(); card(); return; }
  chosen = null;
  if (mode === 'joint') {
    startBlend();
    life.place(base.x, base.y, base.yaw);
    harmDone = '';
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
  off: 'No current in the motors, so nothing holds it up. Press Stand to lift it.', hang: 'Its leg is broken, so the ropes hold it. It still does what it can. Put the leg back and it stands up.',
};
const HOWTO = coarse ? 'Drag a limb to shove it.' : 'Real physics. Grab any limb and shove it.';

// ---------- card
function card() {
  root.dataset.mode = chosen ? 'part' : mode === 'joint' && apartTo > 0.2 && demo === null ? 'apart' : mode === 'joint' && !joint ? 'home' : mode;
  const acts = $('#actions');
  acts.replaceChildren();
  if (chosen?.mesh && !(note && !wide.matches)) {
    const m = chosen.mesh, { part, link } = m.userData;
    say($('#name'), part.name); say($('#does'), part.note);
    facts([['Where', part.region], ['Size', `${part.size.join(' × ')} mm`], ['Shape', part.drawn ? 'Our drawing' : 'Unitree’s open model']]);
    const e = effect(m);
    facts([['Where', part.region], ['Size', `${part.size.join(' × ')} mm`], ['Shape', part.drawn ? 'Our drawing' : 'Unitree’s open model'], ['If it is gone', e.short]]);
    acts.append(button('Take it off', () => { chosen = null; remove([m]); }, 'main'));
    const limb = limbOf(link), [k] = motorsOf(link), moving = u0(m) || /motor/i.test(part.name);
    if (limb && !severed.has(limb.link)) acts.append(button(`Detach the ${limb.name}`, () => { chosen = null; sever(limb.link); }));
    if (k && moving) acts.append(button('Open the motor', () => openMotor(k)));
    if (m.userData.joint && !part.drawn && u0(m)) acts.append(button('Show how it turns', () => select(m.userData.joint)));
  } else if (chosen && !chosen.motor.open && apart < 0.5) {
    const k = chosen.motor;
    say($('#name'), `${nameOf(k.joint.id)} motor`); say($('#does'), `${doesOf(k.joint.id)}. Without it the joint goes limp.`);
    facts([['Type and gear', `${k.type}, ${k.ratio}:1`], ['Torque limit', `${k.joint.torque} N·m`], ['Shape', 'Our drawing']]);
    acts.append(button('Take the motor out', () => { chosen = null; k.pulled = true; sound.click(); tray(); hurt(`The ${nameOf(k.joint.id).toLowerCase()} has no motor now, so it hangs loose.`); card(); }, 'main'), button('Open it up', () => openMotor(k)));
  } else if (chosen && !(note && !wide.matches)) {
    const { motor: k, layer } = chosen, [name, text] = LAYERS[layer];
    say($('#name'), name); say($('#does'), text);
    facts([['Motor', nameOf(k.joint.id)], ['Type and gear', `${k.type}, ${k.ratio}:1`], ['Shape', 'Our drawing']]);
    acts.append(button('Next piece', () => { chosen = { motor: k, layer: (layer + 9) % 11 }; card(); }, 'main'));
    if (apart < 0.5) acts.append(button('Close the motor', () => { closeMotors(); chosen = null; card(); }));
  } else if (note && !wide.matches) {
    const [, title, text] = GUIDE.find((g) => g[0] === note);
    say($('#name'), title); say($('#does'), text); facts([]);
  } else if (waiting) {
    say($('#name'), 'Waking up'); say($('#does'), 'Loading the physics engine, about 2 MB.'); facts([]);
  } else if (mode === 'joint' && apartTo > 0.2 && demo === null) {
    say($('#name'), 'Taken apart'); say($('#does'), `Click any part to see what it does. Commands still work. ${coarse ? 'Drag' : 'Drag the background'} to look around.`);
    facts([['From Unitree’s open model', `${REAL} parts`], ['Drawn by us', `${DRAWN} parts`]]);
    acts.append(button('Put it back together', whole, 'main'));
  } else if (mode === 'joint' && !joint) {
    say($('#name'), 'Unitree G1'); say($('#does'), `${coarse ? 'Tap any part to take it off.' : 'Click any part to see what it does and take it off. Click a white dot to see how a joint turns. Scroll to look closer.'}`);
    facts([['Joints', '29'], ['Parts to take off', String(REAL)], ['Weight', `${robot.mass.toFixed(0)} kg`]]);
    acts.append(button('Take it all apart', () => setApart(1), 'main'), button('Take apart your own 3D file', () => { location.href = 'open/'; }), ...COATS.map(([name, hex]) => { const b = button('', () => { wear(hex); sound.click(); card(); }, 'coat'); b.style.setProperty('--coat', hex); b.setAttribute('aria-label', `${name} panels`); b.setAttribute('aria-pressed', hex === coat); return b; }));
  } else if (mode === 'joint') {
    say($('#name'), nameOf(current)); say($('#does'), doesOf(current));
    facts([['Torque limit', `${joint.torque} N·m`], ['Weight it moves', `${joint.mass.toFixed(1)} kg`]]);
  }
}
let slow = 0;
function aliveCard(dt) {
  if (chosen || mode !== 'alive' || waiting || (note && !wide.matches)) return;
  const { mode: m, command } = life.state, d = life.data;
  const c = COMMANDS[command] ?? WALKS[command];
  say($('#name'), m === 'off' ? (life.harm.dark ? 'No power' : 'Powered off') : m === 'hang' ? 'Hanging' : m === 'fallen' ? 'Down' : m === 'lift' ? 'Getting up' : m === 'walker' && !WALKS[command] ? (life.state.stopping ? 'Stopping' : 'Recovering') : c?.doing ?? 'Standing');
  say($('#does'), life.harm.dark ? 'The battery feeds every motor. Put it back and the robot gets up.' : life.state.stopping ? 'A walking robot cannot freeze at once. It takes a few more steps first.' : MOOD[m] && !(m === 'walker' && WALKS[command]) ? MOOD[m] : HOWTO);
  if ((slow -= dt) > 0) return;
  slow = 0.25;
  let best = 0, who = 0;
  for (let i = 0; i < 29; i++) { const f = Math.abs(life.force(i)); if (f > best) { best = f; who = i; } }
  facts([['Speed', `${Math.hypot(d.qvel[0], d.qvel[1]).toFixed(1)} m/s`], ['Hardest working motor', m === 'off' ? 'none' : `${nameOf(life.names[who])}, ${Math.round(best)} N·m`]]);
}

// ---------- taking parts off
const removed = new Set();
const u0 = (m) => m.userData.move.lengthSq() < 1e-6; // the main piece of a link
const lifted = (m) => m.userData.fly || m.userData.gone;
const severed = new Set();      // limbs cut off whole
let harmDone = '', harmTalk = 0;
const LIMB = { hip: 'hip_pitch_link', knee: 'hip_pitch_link', ankle: 'hip_pitch_link', shoulder: 'shoulder_pitch_link', elbow: 'shoulder_pitch_link', wrist: 'shoulder_pitch_link' };
const limbOf = (link) => { const m = link.match(/^(left|right)_(hip|knee|ankle|shoulder|elbow|wrist)/); return m ? { link: `${m[1]}_${LIMB[m[2]]}`, name: `${m[1]} ${/shoulder/.test(LIMB[m[2]]) ? 'arm' : 'leg'}` } : null; };
// What the robot loses with a part.
function effect(m) {
  const { link, frame, part } = m.userData, side = link.match(/^(left|right)_/)?.[0] ?? '', leg = /hip|knee|ankle/.test(link), n = m.name;
  const falls = leg ? 'The leg below falls off and it cannot stand.' : /shoulder|elbow|wrist/.test(link) ? 'The arm below falls off. The weight shifts, so it may stumble.' : 'The whole robot collapses.';
  const cutHere = { gone: link, dark: !side, short: leg ? 'the leg below falls off' : side ? 'the arm below falls off' : 'the robot collapses', say: falls };
  if (/^torso_link\.1$/.test(n)) return { dark: true, short: 'no power at all', say: 'No battery, no power. Every motor goes limp at once.' };
  if (/knee_link\.(4|6|7)$|ankle_roll_link\.4$/.test(n)) return { limp: [`${side}ankle_pitch`, `${side}ankle_roll`], short: 'the ankle goes limp', say: 'Nothing moves the foot now, so it cannot balance.' };
  if (/hip_yaw_link\.1$/.test(n)) return { limp: [`${side}knee`], short: 'the knee goes limp', say: 'The knee motor went with its housing. The knee folds.' };
  if (/^torso_link\.1[01]$/.test(n)) { const s = n.endsWith('0') ? 'left' : 'right'; return { limp: [`${s}_shoulder_pitch`], short: `the ${s} arm hangs down`, say: `The ${s} arm lost its shoulder motor and just hangs.` }; }
  if (/^torso_link\.(7|12|13)$/.test(n)) return { limp: ['waist_roll', 'waist_pitch'], short: 'the waist folds', say: 'Nothing holds the chest upright now.' };
  if (/^torso_link\.9$|^waist_yaw_link\.1$/.test(n)) return { gone: 'waist_roll_link', dark: true, short: 'the chest falls off', say: 'The chest was standing on this.' };
  if (frame || (u0(m) && !framed.has(link))) return cutHere;
  if (framed.get(link)?.main === m) return { short: 'nothing, the frame holds', say: `Only a panel. The ${framed.get(link).frame.userData.part.name.toLowerCase()} underneath carries the load, so it keeps going.` };
  return { short: 'it keeps working', say: `${part.name} is off. Nothing depends on it, so the robot keeps going.` };
}
const broken = () => severed.size || motors.list.some((k) => k.pulled) || [...removed].some((m) => { const e = effect(m); return e.gone || e.limp || e.dark; });
const damage = () => {
  const d = { gone: new Set(), loose: new Set(severed), limp: new Set(motors.list.filter((k) => k.pulled).map((k) => k.joint.id)), dark: false };
  for (const m of removed) { if (m.userData.owner) continue; const e = effect(m); if (e.gone) d.gone.add(e.gone); for (const j of e.limp ?? []) d.limp.add(j); d.dark ||= !!e.dark; }
  return d;
};
const tell = (text) => { if (game) return; answer(safe(text)); clearTimeout(harmTalk); harmTalk = setTimeout(() => { if (!queue.length && !now && !quiz && !game) answer(null); }, 6500); };
function hurt(text) { if (text) tell(text); if (broken() && mode !== 'alive') order('stand'); }
function sever(link) { severed.add(link); sound.click(); tray(); const { name } = limbOf(link); hurt(/arm/.test(name) ? `The ${name} is off. The weight shifts, so it may stumble, then it carries on with the other one.` : `The ${name} is off. Nobody stands on one leg for long.`); card(); }
const snap = new Map(); // limbs on their way back
function operate(dt) {
  if (mode !== 'alive' || !life || blend.w < 1) return;
  const d = damage(), sign = JSON.stringify([[...d.gone].sort(), [...d.loose].sort(), [...d.limp].sort(), d.dark]);
  if (sign === harmDone || (!harmDone && sign === '[[],[],[],false]')) return;
  const before = new Map([...life.harm.loose].map((l) => [l, life.pose(l)])), dark = life.harm.dark;
  life.operate({ ...d, wake: dark && !d.dark });
  harmDone = sign;
  for (const [l, p] of before) if (!life.harm.loose.has(l)) snap.set(l, { w: 1, p: V3(...p.p), q: new THREE.Quaternion(p.q[1], p.q[2], p.q[3], p.q[0]) });
  for (const l of life.harm.loose) snap.delete(l);
}
function remove(list) {
  let i = 0;
  const all = [];
  for (const m of list) {
    if (!m || lifted(m)) continue;
    all.push(m);
    const e = effect(m), { link } = m.userData;
    // What is screwed to it goes with it.
    const along = e.gone ? robot.meshes.filter((x) => (x.userData.link === e.gone || x.userData.link === link) && x !== m) : m.name === 'torso_link' ? robot.meshes.filter((x) => x.name === 'logo_link') : m.name === 'head_link' ? [visor] : m.name === 'torso_link.1' ? robot.meshes.filter((x) => /^torso_link\.(2|3|6|8)$/.test(x.name)) : [];
    for (const x of along) if (!lifted(x) && !list.includes(x)) { x.userData.owner = m; all.push(x); }
  }
  for (const m of all) {
    const u = m.userData, out = u.move.clone().transformDirection(u.parent.matrixWorld);
    scene.attach(m);
    if (!(out.lengthSq() > 0.01)) out.copy(camera.position).sub(m.position).setY(0).normalize();
    u.fly = { t: -0.04 * i++, v: out.multiplyScalar(1 + Math.random() * 0.5).add(V3(0, 1.1, 0)), w: V3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(8), hits: 0 };
    removed.add(m);
  }
  sound.click();
  tray();
  if (list[0]) hurt(effect(list[0]).say);
  card();
}
function restore(list) {
  for (const m of [...list, ...[...removed].filter((x) => list.includes(x.userData.owner))]) {
    const u = m.userData;
    if (!removed.delete(m)) continue;
    u.owner = null;
    u.fly = null; u.gone = false; u.off = 1.4; u.offTo = 0; u.show = 0;
    u.parent.add(m);
    m.position.copy(u.home).addScaledVector(u.move, 1.4); m.quaternion.copy(u.homeQ); m.scale.copy(u.homeS);
  }
  sound.click();
  tray(); card();
}
function fly(dt) {
  for (const m of removed) {
    const u = m.userData, f = u.fly;
    if (!f) continue;
    if ((f.t += dt) < 0) continue;
    f.v.y -= 9.8 * dt;
    m.position.addScaledVector(f.v, dt);
    m.rotateOnWorldAxis(spot.copy(f.w).normalize(), f.w.length() * dt);
    const r = m.geometry.boundingSphere, low = m.localToWorld(spot.copy(r.center)).y - r.radius * 0.5 * (m === visor ? 0.06 : 1);
    if (low < 0 && f.v.y < 0) { m.position.y -= low; if (f.hits++ < 3) sound.drop(Math.min(1, -f.v.y / 3)); f.v.y *= -0.32; f.v.x *= 0.55; f.v.z *= 0.55; f.w.multiplyScalar(0.4); }
    if (f.t > 2.6) { u.fly = null; u.gone = true; m.visible = false; }
  }
}
const ARM = /shoulder|elbow|wrist/;
function tray() {
  const t = $('#tray');
  t.replaceChildren();
  const pulled = motors.list.filter((k) => k.pulled), list = [...removed].filter((m) => !m.userData.owner), n = list.length + severed.size + pulled.length;
  t.hidden = !n || !!game;
  if (!n) return;
  const text = document.createElement('span'), last = list.slice(-4).reverse();
  text.textContent = 'Put back:';
  t.append(text, ...last.map((m) => { const b = button(m.userData.part.name, () => restore([m]), 'one'); b.title = m.userData.part.region; return b; }));
  for (const l of severed) t.append(button(limbOf(l).name.replace(/^./, (c) => c.toUpperCase()), () => { severed.delete(l); sound.click(); tray(); }, 'one'));
  for (const k of pulled) t.append(button(`${nameOf(k.joint.id)} motor`, () => { k.pulled = false; sound.click(); tray(); }, 'one'));
  if (!game) t.append(button('Send this robot', share, 'one share'));
  if (n > 1) t.append(button(n > 4 ? `All ${n}` : 'All', whole));
}
function openMotor(k) { closeMotors(); k.open = 1; chosen = { motor: k, layer: 3 }; sound.click(); card(); }
function closeMotors() { for (const k of motors.list) k.open = 0; }
function setApart(x) { if (x) { severed.clear(); for (const k of motors.list) k.pulled = false; restore([...removed]); closeMotors(); } apartTo = x; chosen = null; unzoom(); if (mode === 'joint' && joint) goHome(); sound.click(); card(); }
function whole() { xray = false; severed.clear(); for (const k of motors.list) k.pulled = false; for (const m of robot.meshes) m.userData.offTo = 0; closeMotors(); setApart(0); restore([...removed]); }
const byWords = (key) => {
  const has = (re) => re.test(key), side = has(/left|лев/) ? 'left' : has(/right|прав/) ? 'right' : null;
  const pick = (f) => { const l = robot.meshes.filter((m) => !lifted(m) && f(m.userData, m.name)); return l.length ? l : null; };
  if (has(/batter|батар|аккум/)) return pick((u, n) => n === 'torso_link.1');
  if (has(/face|visor|mask|лиц|маск/)) return [visor];
  if (has(/head|helmet|голов|шлем/)) return pick((u, n) => n === 'head_link');
  if (has(/logo|лого/)) return pick((u, n) => n === 'logo_link');
  if (has(/chest|torso|груд|корпус/)) return pick((u, n) => n === (robot.meshes.find((m) => m.name === 'torso_link').userData.gone ? 'torso_link.frame' : 'torso_link'));
  if (has(/hand|кист|ладон/)) return pick((u, n) => /rubber_hand/.test(n) && (!side || n.startsWith(side)));
  if (has(/\barm|рук/)) return { sever: `${side ?? 'left'}_shoulder_pitch_link` };
  if (has(/\bleg|ног/)) return { sever: `${side ?? 'left'}_hip_pitch_link` };
  if (has(/motor|мотор/)) return { motor: motors.list.find((k) => k.joint.id === (has(/knee|колен/) ? `${side ?? 'left'}_knee` : has(/shoulder|плеч/) ? `${side ?? 'left'}_shoulder_pitch` : has(/elbow|локт/) ? `${side ?? 'left'}_elbow` : has(/hip|бедр/) ? `${side ?? 'left'}_hip_pitch` : `${side ?? 'left'}_knee`)) };
  if (has(/foot|feet|shoe|sole|стоп|ботин|подош/)) return pick((u, n) => /ankle_roll/.test(n) && (!side || n.startsWith(side)));
  if (has(/cover|shell|armou?r|cloth|панцир|обшив|крышк|корпус/)) return pick((u) => u.part.finish === 'shell' && (!side || u.link.startsWith(side)));
  const words = key.split(' ').filter((w) => w.length > 2 && !/left|right|the/.test(w));
  return words.length ? pick((u) => words.every((w) => u.part.name.toLowerCase().includes(w)) && (!side || u.link.startsWith(side))) : null;
};

// ---------- doing what it is told
const answer = (html) => { const r = $('#reply'); r.hidden = !html; r.innerHTML = html ?? ''; };
const safe = (t) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
let plan = [];
const showPlan = () => answer(plan.map((p) => `<span${p === now?.step ? ' class="on"' : p.done ? ' class="done"' : ''}>${safe(p.label)}</span>`).join(' '));
let words = 0;
$('#talk').addEventListener('submit', (e) => {
  e.preventDefault();
  const box = $('#say'), text = box.value.trim();
  if (!text) return;
  const { steps, lost } = understand(text, byWords);
  box.value = '';
  $('#moves').hidden = true;
  if (!steps.length) { answer(`I do not know how to do “${safe(lost.join(', ') || text)}”. Try: walk 3 steps, raise your left arm, remove the battery.`); return; }
  game = null; quiz = null; now = null; plan = steps; queue = steps.slice(); note = null; guideMark();
  chosen = null; closeMotors(); card(); showPlan();
  if (lost.length) $('#reply').insertAdjacentHTML('beforeend', ` <em>skipped: ${safe(lost.join(', '))}</em>`);
});
function runQueue(dt) {
  if (!now) {
    if (!queue.length) return;
    const step = queue.shift();
    now = { step, t: 0 };
    if (step.kind === 'move') order(step.name);
    else if (step.kind === 'off') order('off');
    else if (step.kind === 'pose') { const key = `said${words++}`; COMMANDS[key] = step.make(); order(key); }
    else if (step.kind === 'remove') { if (step.part.sever) sever(step.part.sever); else if (step.part.motor) { step.part.motor.pulled = true; tray(); hurt(); } else remove(step.part); }
    else if (step.kind === 'apart') setApart(1);
    else if (step.kind === 'whole') whole();
    else if (step.kind === 'music') music(step.on);
    showPlan();
    return;
  }
  const { step } = now, body = ['move', 'pose', 'off'].includes(step.kind);
  if (body && (waiting || mode !== 'alive')) return;
  if (body && step.kind !== 'off' && life.harm.dark) { queue = []; now = null; answer('No battery, no power. Put it back first.'); return; }
  if (body && WALKS[step.name] && life.state.mode === 'hang' && now.t > 1.5) { queue = []; now = null; answer('It cannot walk like this. Give its leg back.'); return; }
  if (body && step.kind !== 'off' && ['lift', 'fallen', 'off'].includes(life.state.mode)) { if (life.state.mode === 'off') life.command('stand'); now.t = 0; now.x = undefined; now.again = true; return; }
  if (now.again) { now.again = false; order(step.name ?? life.state.command); }
  now.t += dt;
  if (body) {
    const q = life.data.qpos, h = life.heading();
    if (now.x === undefined) Object.assign(now, { x: q[0], y: q[1], h, turned: 0 });
    now.turned += Math.atan2(Math.sin(h - now.h), Math.cos(h - now.h)); now.h = h;
    const late = now.t > 25;
    if (step.degrees ? Math.abs(now.turned) < rad(step.degrees) - 0.12 && !late : step.meters ? Math.hypot(q[0] - now.x, q[1] - now.y) < step.meters && !late : now.t < (step.kind === 'off' ? 2.4 : step.secs) + (WALKS[step.name] ? 0.5 : 0.8)) return;
  } else if (now.t < 1.6) return;
  step.done = true;
  now = null;
  if (!queue.length) { if (body && step.kind !== 'off') order('stand'); showPlan(); setTimeout(() => { if (!now && !queue.length) answer(null); }, 2500); }
}

// ---------- balls
const balls = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 40, 28), new THREE.MeshPhysicalMaterial({ color: '#ff5a2b', roughness: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.3 })); m.castShadow = true; m.visible = false; scene.add(m); return m; });
function throwBall() {
  if (!life || mode !== 'alive') { order('stand'); if (!life) { pending = throwBall; return; } setTimeout(throwBall, 900); return; }
  const b = life.bodies.torso_link * 3, X = life.data.xpos, a = cam.az + (Math.random() - 0.5) * 0.9, d = 2.1, sp = 7.5, T = d / sp;
  const from = [X[b] + Math.cos(a) * d, X[b + 1] + Math.sin(a) * d, 1.05];
  balls[life.toss(from, [-Math.cos(a) * sp, -Math.sin(a) * sp, (X[b + 2] + 0.14 - from[2] + 4.9 * T * T) / T])].visible = true;
  sound.click();
}
let pending = null;

// ---------- how it works
const notes = GUIDE.map(([id, title, text]) => {
  const li = document.createElement('li'), b = button(title, () => scene_(id)), p = document.createElement('p');
  p.textContent = text; p.hidden = true;
  b.setAttribute('aria-expanded', 'false');
  li.append(b, p); $('#notes').append(li);
  return { id, b, p };
});
function guideMark() { root.dataset.note = note ?? ''; for (const n of notes) { n.p.hidden = n.id !== note; n.b.setAttribute('aria-expanded', n.id === note); } if (!wide.matches) $('#guide').open = false; }
function scene_(id) {
  if (note === id) { note = null; guideMark(); whole(); return; }
  quiz = null; game = null; whole(); queue = []; now = null; answer(null);
  note = id; guideMark(); unzoom();
  const find = (n) => robot.meshes.find((m) => m.name === n);
  if (id === 'battery') { chosen = { mesh: find('torso_link.1') }; for (const n of [1, 2, 3, 6, 8]) find(`torso_link.${n}`).userData.offTo = 1; }
  if (id === 'motor') { if (mode === 'joint' && current !== 'left_knee') select('left_knee'); const k = motors.list.find((x) => x.joint.id === 'left_knee'); k.open = 1; chosen = { motor: k, layer: 4 }; }
  if (id === 'ankle') { chosen = { mesh: find('left_knee_link.7') }; for (const n of [1, 3]) find(`left_knee_link.${n}`).userData.offTo = 1; }
  if (id === 'balance') { order('stand'); if (life) setTimeout(throwBall, 1200); else pending = throwBall; }
  if (id === 'walk') order('walk');
  if (id === 'xray') { xray = true; if (mode === 'joint') goHome(); }
  card();
}

// ---------- a game: find the part
let quiz = null;
const quizLi = document.createElement('li');
quizLi.append(button('Play: find the part', () => (quiz ? endQuiz() : startQuiz()), 'play'));
quizLi.append(button('Play: strip it in 30 seconds', () => (game ? endGame() : startGame()), 'play'));
$('#notes').append(quizLi);
const ask = () => { const [q] = QUIZ[quiz.i]; quiz.first = true; quiz.busy = false; answer(`<small>${quiz.i + 1} of ${QUIZ.length}</small> ${safe(q)}`); };
function startQuiz() { whole(); note = null; guideMark(); chosen = null; queue = []; now = null; quiz = { i: 0, score: 0 }; if (joint) goHome(); order('stand'); ask(); if (!wide.matches) $('#guide').open = false; }
function endQuiz() { quiz = null; answer(null); card(); }
function guess(p) {
  if (quiz.busy) return;
  const [, right, fact] = QUIZ[quiz.i], name = p.mesh?.name ?? '';
  if (right.test(name)) {
    quiz.busy = true;
    if (quiz.first) quiz.score += 1;
    p.mesh.userData.offTo = 1; sound.click();
    order(['clap', 'handsup', 'flex', 'fly'][quiz.i % 4]);
    answer(`<b>Yes!</b> ${safe(fact)}`);
    setTimeout(() => {
      p.mesh.userData.offTo = 0;
      if (!quiz) return;
      if (++quiz.i < QUIZ.length) { order('stand'); ask(); return; }
      answer(`<b>${quiz.score} of ${QUIZ.length}</b> on the first try. ${quiz.score > 5 ? 'You could work in its repair shop.' : 'Take it apart once more and play again.'}`);
      quiz = null; order('dance');
      setTimeout(() => { if (!quiz && !queue.length && !now) answer(null); }, 7000);
    }, 4200);
  } else {
    quiz.first = false;
    order('no');
    answer(`That is the ${safe((p.mesh?.userData.part.name ?? 'motor').toLowerCase())}. ${safe(QUIZ[quiz.i][0])}`);
    setTimeout(() => { if (quiz && !quiz.busy) order('stand'); }, 1900);
  }
}

// ---------- a game: take off as much as you can, do not drop it
let game = null;
const best = () => { try { return Number(localStorage.getItem('best')) || 0; } catch { return 0; } };
const SITE = 'https://bobaaaai.github.io/g1-joints/';
const post = (text, url) => `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
function startGame() {
  whole(); quiz = null; note = null; guideMark(); chosen = null; queue = []; now = null; if (joint) goHome();
  game = { n: 0, left: 30, on: false }; order('stand'); clearTimeout(harmTalk);
  answer('Take off everything you can in 30 seconds. If it falls, the game is over. Get ready.');
  if (!wide.matches) $('#guide').open = false;
}
function endGame() { game = null; answer(null); card(); }
function strip(p) {
  if (!game.on) return;
  if (p.motor) { if (!p.motor.pulled) { p.motor.pulled = true; game.n += 1; sound.click(); tray(); } } else if (p.mesh && !lifted(p.mesh)) { game.n += 1; remove([p.mesh]); }
}
function runGame(dt) {
  if (!game || !life || mode !== 'alive' || blend.w < 1) return;
  const m = life.state.mode;
  if (!game.on) { if (m === 'steady' && (game.wait = (game.wait ?? 0) + dt) > 1.6) { game.on = true; sound.fanfare(true); } return; }
  game.left -= dt;
  const fell = ['fallen', 'off', 'lift', 'hang'].includes(m);
  if (!fell && game.left > 0) { const t = `<b>${game.n}</b> ${game.n === 1 ? 'part' : 'parts'} off, <b>${Math.ceil(game.left)}</b> s left`; if ($('#reply').innerHTML !== t) answer(t); return; }
  const { n } = game, top = Math.max(best(), n), record = n > best(), url = SITE + robotLink();
  try { localStorage.setItem('best', top); } catch { /* private */ }
  const line = fell ? `It fell after ${n} ${n === 1 ? 'part' : 'parts'}.` : `${n} ${n === 1 ? 'part' : 'parts'} off and it still stands!`;
  const tweet = fell ? `I took ${n} ${n === 1 ? 'part' : 'parts'} off a humanoid robot before it fell over. Your turn:` : `I took ${n} ${n === 1 ? 'part' : 'parts'} off a humanoid robot in 30 seconds and it is still standing. Your turn:`;
  game = null; sound.fanfare(!fell); clearTimeout(harmTalk);
  answer(`<b>${line}</b> ${record ? 'Your best so far.' : `Your best is ${top}.`} <a href="${safe(post(tweet, url))}" target="_blank" rel="noopener">Post it on X</a>`);
  $('#reply').append(' ', button('Again', startGame));
}

// ---------- your own robot in a link: which parts are gone, which limbs are cut, which motors are out
const LIMBS4 = ['left_shoulder_pitch_link', 'right_shoulder_pitch_link', 'left_hip_pitch_link', 'right_hip_pitch_link'];
const robotLink = () => {
  const off = robot.meshes.map((m, i) => (removed.has(m) && !m.userData.owner ? i.toString(36) : null)).filter(Boolean).join('.');
  const cut = LIMBS4.map((l, i) => (severed.has(l) ? i : '')).join(''), out = motors.list.map((k, i) => (k.pulled ? i.toString(36) : null)).filter(Boolean).join('.');
  return off || cut || out ? `#robot_${off}-${cut}-${out}` : '';
};
function openLink() {
  const m = location.hash.match(/^#robot_([a-z0-9.]*)-([0-3]*)-([a-z0-9.]*)$/);
  if (!m) return;
  const list = m[1].split('.').filter(Boolean).map((x) => robot.meshes[parseInt(x, 36)]).filter(Boolean);
  for (const i of m[2]) severed.add(LIMBS4[i]);
  for (const i of m[3].split('.').filter(Boolean)) if (motors.list[parseInt(i, 36)]) motors.list[parseInt(i, 36)].pulled = true;
  if (list.length) remove(list);
  tray(); hurt('Someone took this robot apart and sent it to you. Fix it, or take off more.');
  harmTalk = clearTimeout(harmTalk) ?? setTimeout(() => { if (!queue.length && !now && !quiz && !game) answer(null); }, 12000);
}
async function share() {
  const url = SITE + robotLink(), text = 'I took this humanoid robot apart. Can you fix it?';
  if (coarse && navigator.share) { try { await navigator.share({ text, url }); } catch { /* closed */ } return; }
  let copied = true;
  try { await navigator.clipboard.writeText(url); } catch { copied = false; }
  clearTimeout(harmTalk);
  answer(`${copied ? 'Link copied. Whoever opens it gets this robot.' : `Copy this link: ${safe(url)}`} <a href="${safe(post(text, url))}" target="_blank" rel="noopener">Post it on X</a>`);
  harmTalk = setTimeout(() => { if (!queue.length && !now && !quiz && !game) answer(null); }, 12000);
}

// ---------- music
const VOICES = ['Music on', 'Sounds only', 'Silent'];
let voice = 0, woken = false;
try { voice = clamp(Number(localStorage.getItem('voice') ?? 0) || 0, 0, 2); } catch { /* private */ }
function speak(v) {
  voice = v;
  if (v === 0) sound.play(); else { sound.stop(); if (v === 1) sound.wake(); else sound.hush(); }
  $('#music').textContent = VOICES[v]; $('#music').setAttribute('aria-label', `Sound: ${VOICES[v].toLowerCase()}. Press to change.`);
  try { localStorage.setItem('voice', v); } catch { /* private */ }
}
const music = (on) => speak(on ? 0 : 1);
$('#music').addEventListener('click', () => { if (!woken) { woken = true; speak(voice); } else speak((voice + 1) % 3); });
addEventListener('click', (e) => { if (!woken && !e.target.closest?.('#music')) { woken = true; speak(voice); } }, true); // browsers allow sound only after a click
document.addEventListener('visibilitychange', () => { if (!woken) return; if (document.hidden) { sound.stop(); sound.hush(); } else speak(voice); });

// ---------- pointer
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), plane = new THREE.Plane(), spot = V3();
let press = null, hoverAt = null;
const MOST = 9;
// Zoom so that the spot under the pointer stays under the pointer.
function zoomAt(x, y, factor) {
  const b = canvas.getBoundingClientRect(), was = lens.zoom, next = clamp(was * factor, 1, MOST);
  if (next === was) return;
  mouse.set(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2);
  ray.setFromCamera(mouse, camera);
  const middle = cam.aim.clone().add(lens.at);
  if (ray.ray.intersectPlane(plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(V3()), middle), spot)) lens.look.add(spot.sub(middle).multiplyScalar((1 - was / next) * (lens.now / was)));
  lens.zoom = next;
  lens.look.clampLength(0, 1.6).multiplyScalar(next < 1.02 ? 0 : Math.min(1, (next - 1) * 4));
  tip(null);
}
const unzoom = () => { lens.zoom = 1; lens.look.set(0, 0, 0); };
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const px = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1);
  zoomAt(e.clientX, e.clientY, Math.exp(-clamp(px, -160, 160) * (e.ctrlKey ? 0.012 : 0.0022)));
}, { passive: false });
canvas.addEventListener('dblclick', (e) => { if (!pick(e)) unzoom(); });
addEventListener('keydown', (e) => {
  if (/INPUT/.test(e.target.tagName) || e.metaKey || e.ctrlKey) return;
  if (e.key === '+' || e.key === '=') zoomAt(innerWidth * 0.59, innerHeight * 0.45, 1.3);
  if (e.key === '-') zoomAt(innerWidth * 0.59, innerHeight * 0.45, 1 / 1.3);
  if (e.key === '0') unzoom();
});
// Two fingers: spread to come closer, move together to slide the view.
const fingers = new Map();
let pinch = null;
const hands = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  if (e.isPrimary) fingers.clear();
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 2) { life?.release(); press = null; delete root.dataset.drag; pinch = hands(); }
}, true);
canvas.addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!pinch || fingers.size !== 2) return;
  const n = hands(), size = (2 * cam.dist * Math.tan(rad(12))) / lens.zoom / stage.size.h;
  zoomAt(n.x, n.y, n.d / Math.max(1, pinch.d));
  if (lens.zoom > 1.02) lens.look.addScaledVector(V3().setFromMatrixColumn(camera.matrixWorld, 0), (pinch.x - n.x) * size).addScaledVector(V3().setFromMatrixColumn(camera.matrixWorld, 1), (n.y - pinch.y) * size).clampLength(0, 1.6);
  pinch = n;
}, true);
const lift = (e) => { fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null; };
canvas.addEventListener('pointerup', lift, true);
canvas.addEventListener('pointercancel', lift, true);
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
    if (best) return { id: best, dot: true };
    const k = sweep?.point(joint.angle, sweep.radius).project(camera);
    if (k && Math.hypot(((k.x + 1) / 2) * stage.size.w - e.clientX, ((1 - k.y) / 2) * stage.size.h - e.clientY) < reach * 1.8) return { id: current, own: true };
  }
  const hit = ray.intersectObjects(robot.meshes.flatMap((m) => (m.userData.frame ? [m, ...m.children] : [m])).map((m) => m).filter((m) => (m.userData.owner?.isMesh && !m.userData.part ? m.userData.owner.visible && !lifted(m.userData.owner) : m.visible && !lifted(m)) && !(m.userData.part && xray && m.userData.part.finish === 'shell')), false)[0], inner = motors.pick(ray);
  if (hit?.object.userData.owner && !hit.object.userData.part) hit.object = hit.object.userData.owner;
  if (inner && (!hit || inner.distance < hit.distance)) return { motor: motors.list.find((k) => k.joint.id === inner.joint), layer: inner.layer };
  if (!hit) return null;
  let own = false;
  if (mode === 'joint' && joint) for (let o = hit.object; o; o = o.parent) if (o === joint.body) own = true;
  return { id: hit.object.userData.joint, own, mesh: hit.object, point: hit.point };
};
const toSim = (v) => [v.x, -v.z, v.y];
canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || fingers.size > 1) return;
  const p = pick(e);
  canvas.setPointerCapture(e.pointerId);
  press = { x: e.clientX, y: e.clientY, p, moved: false, from: { ...orbit }, start: goal, own: studying() && p?.own, grab: null };
  if (press.own) press.grab = sweep.angleAt(ray.ray, joint.angle);
  if (mode === 'alive' && p?.mesh) press.hold = p;
});
canvas.addEventListener('pointermove', (e) => {
  if (pinch) return;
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
const robotBody = (link) => robot.meshes.find((m) => m.userData.link === link && m !== visor).userData.parent;
const done = (click) => {
  if (click && press && !press.moved) {
    const { p } = press;
    if (game) { if (p) strip(p); press = null; delete root.dataset.drag; return; }
    if (quiz && p?.mesh) { guess(p); press = null; delete root.dataset.drag; return; }
    if (!p) { $('#moves').hidden = true; if (chosen) { chosen = null; closeMotors(); card(); } else if (studying() && joint) goHome(); } else if (p.dot) select(p.id);
    else if (p.mesh || p.motor) { const same = chosen && chosen.mesh === p.mesh && chosen.motor === p.motor && chosen.layer === p.layer; chosen = same ? null : p; if (chosen) { orbit.az = orbit.el = 0; lens.keep = lens.zoom > 1.05; } else lens.look.set(0, 0, 0); note = null; guideMark(); card(); }
  }
  life?.release();
  press = null;
  delete root.dataset.drag;
};
canvas.addEventListener('pointerup', () => done(true));
canvas.addEventListener('pointercancel', () => done(false));
canvas.addEventListener('pointerleave', () => { hoverAt = null; hovered = null; canvas.style.cursor = ''; tip(null); });
addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (chosen) { chosen = null; closeMotors(); card(); } else if (studying() && joint) goHome(); });
slider.addEventListener('input', () => { demo = null; goal = rad(Number(slider.value)); });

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
  const motorTag = (k) => ({ text: `${nameOf(k.joint.id)} motor`, at: k.centre.clone() });
  if (chosen?.motor && (chosen.motor.open || apart > 0.3)) return LAYERS.map(([name], i) => ({ text: name, at: motors.point(chosen.motor, i), on: i === chosen.layer }));
  if (apart < 0.3) return [];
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
const measure = () => {
  if (wide.matches) { panelTop = 0; return; }
  const bar = ['#tray', '#reply', '#talk', '#commands'].reduce((n, q) => { const e = $(q).offsetHeight; return n + (e ? e + 6 : 0); }, 0);
  root.style.setProperty('--bar', `${bar}px`);
  panelTop = innerHeight - $('.card').getBoundingClientRect().top;
  root.style.setProperty('--panel', `${panelTop}px`);
};
const sizes = new ResizeObserver(() => measure());
for (const q of ['#tray', '#reply', '#talk', '#card']) sizes.observe($(q));
function frameCamera(dt) {
  const { w, h } = stage.size, tall = w / h < 0.9;
  const roof = 74, room = Math.max(160, h - panelTop - roof - 6); // free space between the links and the panel on a phone
  const fit = tall ? Math.max(0.68 / (w / h), (chosen ? 1.05 : 1.46) * h / (room * 0.425) / (chosen ? 3.2 : 4)) : Math.max(1, 1.62 / (w / h));
  const to = (a, b, k = 4.2) => (dt === null ? b : damp(a, b, k, dt));
  let az, el, dist, want, shift = 0.09;
  const at = V3(base.x, 0, -base.y);
  if (chosen) {
    if (chosen.mesh) {
      const c = centre(chosen.mesh), g = apart > 0.12 ? robot.meshes.filter((m) => m.userData.link === chosen.mesh.userData.link) : [chosen.mesh];
      const b = new THREE.Box3();
      for (const m of g) b.expandByPoint(centre(m));
      want = b.getCenter(V3()).lerp(c, 0.35);
      dist = apart > 0.12 ? clamp(b.getSize(V3()).length() * 2.7 + chosen.mesh.geometry.boundingSphere.radius * 2.4 + 0.7, 1.15, 2.7) : clamp(chosen.mesh.geometry.boundingSphere.radius * 9 + 0.6, 1.5, 2.9);
      az = cam.az - orbit.az; el = rad(8);
      const side = chosen.mesh.userData.link.startsWith('right') ? -1 : chosen.mesh.userData.link.startsWith('left') ? 1 : 0;
      az = base.yaw + rad(side < 0 ? -58 : 58);
    } else {
      const k = chosen.motor;
      want = k.centre.clone();
      dist = !k.open && apart < 0.5 ? 1.7 : k.R * 26 * (0.45 + 0.55 * (k.spread ?? 0));
      const dir = V3(0, 0, 1).transformDirection(k.base);
      az = Math.atan2(-dir.z, dir.x) + Math.PI / 2 - 0.42; el = rad(12);
      if (Math.abs(dir.y) > 0.7) az = base.yaw + rad(k.joint.id.startsWith('right') ? -60 : 60);
      while (az - cam.az > Math.PI) az -= Math.PI * 2;
      while (az - cam.az < -Math.PI) az += Math.PI * 2;
    }
    shift = 0.09;
  } else if (mode === 'joint') {
    if (joint) joint.body.getWorldPosition(spot);
    const full = at.clone().add(V3(0.1 * Math.cos(base.yaw), lerp(view.y, 0.98, Math.min(1, apart * 1.6)), -0.1 * Math.sin(base.yaw)));
    want = spot.clone().lerp(full, 1 - view.near * (1 - apart));
    az = lerp(rad(view.az), rad(34), Math.min(1, apart * 2)) + base.yaw; el = lerp(rad(view.el), rad(8), apart); dist = lerp(view.dist, 6.7, Math.min(1, apart * 1.6));
    shift = 0.09;
  } else {
    want = at.clone().setY(lerp(0.66, 0.98, Math.min(1, apart * 1.6)));
    az = base.yaw0 + rad(52); el = rad(7); dist = lerp(4.3, 6.9, Math.min(1, apart * 1.6)); shift = 0.07;
    const lying = clamp((0.55 - life.data.qpos[2]) * 3, 0, 1); // look down at a robot on the floor
    want.y = lerp(want.y, 0.12, lying); el = lerp(el, rad(24), lying); dist = lerp(dist, 4.6, lying);
  }
  if (apart > 0.2 && !chosen) shift = 0.07;
  if (lens.keep) { lens.keep = false; lens.look.set(0, 0, 0); lens.zoom = clamp((dist * fit * lens.now) / cam.dist, 1, MOST); }
  lens.now = to(lens.now, lens.zoom, 11);
  lens.at.set(to(lens.at.x, lens.look.x, 11), to(lens.at.y, lens.look.y, 11), to(lens.at.z, lens.look.z, 11));
  const quick = mode === 'alive' ? 6 : 4.2;
  cam.aim.set(to(cam.aim.x, want.x, quick), to(cam.aim.y, want.y), to(cam.aim.z, want.z, quick));
  cam.az = to(cam.az, az + orbit.az); cam.el = to(cam.el, el + orbit.el);
  cam.dist = to(cam.dist, dist * fit); cam.shift = to(cam.shift, tall ? 0 : shift);
  camera.position.set(Math.cos(cam.az) * Math.cos(cam.el), Math.sin(cam.el), -Math.sin(cam.az) * Math.cos(cam.el)).multiplyScalar(cam.dist / lens.now).add(cam.aim).add(lens.at);
  camera.position.y = Math.max(0.03, camera.position.y);
  camera.lookAt(spot.copy(cam.aim).add(lens.at));
  camera.setViewOffset(w, h, -w * cam.shift, tall ? h / 2 - roof - room / 2 : h * lerp(0.045, 0.075, Math.max(apart, mode === 'alive' ? 0.8 : 0)), w, h);
  if (window.film) { const f = window.film; camera.position.set(...f.eye); camera.lookAt(...f.at); if (f.roll) camera.rotateZ(f.roll); camera.fov = f.fov ?? 24; camera.setViewOffset(w, h, -w * (f.x ?? 0), -h * (f.y ?? 0), w, h); } // directed shots for the trailer
  camera.near = 0.02;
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
  const on = chosen && (apart > 0.12 || (chosen.motor && chosen.motor.open)), link = chosen?.mesh?.userData.link ?? (chosen?.motor && (chosen.motor.frame.name || chosen.motor.frame.parent?.name));
  for (const m of robot.meshes) {
    const keep = !on || (chosen.mesh ? m.userData.link === link : false);
    const u = m.userData;
    if (u.gone) continue;
    if (m.material.userData.loose) m.material.userData.loose.value = Math.min(1, Math.max(u.fly ? 1 : 0, u.off * 2, apart * 2.5));
    if (u.frame) { m.visible = !!u.fly || (keep && apart < 0.02 && (xray || !!framed.get(u.link).main.userData.gone || !!framed.get(u.link).main.userData.fly)); if (u.fly && u.fly.t > 2.3) m.visible = false; continue; }
    const glass = xray && !u.fly && u.part.finish !== 'alloy' && m !== visor;
    const o = damp(u.show ?? 1, u.fly ? (u.fly.t > 1.7 ? 0 : 1) : !keep ? 0 : glass ? 0.17 : 1, u.fly ? 5 : 9, dt);
    if (Math.abs(o - (m.userData.show ?? 1)) < 1e-4) continue;
    m.userData.show = o;
    if (m.material.transparent !== o < 0.995) { m.material.transparent = o < 0.995; m.material.needsUpdate = true; }
    m.material.opacity = o;
    m.material.depthWrite = o > 0.6;
    m.castShadow = o > 0.5;
    m.visible = o > 0.03 || (m === head && !u.fly && !removed.has(visor)); // the face plate hangs from the head
  }
  const near = on ? (chosen.motor ? [chosen.motor] : motorsOf(link)) : motors.list;
  const bare = new Set([...removed].map((m) => m.userData.link));
  for (const k of motors.list) {
    const home = k.frame.name || k.frame.parent?.name;
    const seen = !k.pulled && !(life && mode === 'alive' && life.harm.gone.has(home)) && near.includes(k) && (apart > 0.02 || k.open || k.o > 0.02 || xray || bare.has(k.frame.name || k.frame.parent?.name) || bare.has(`${k.joint.id}_link`) || (k.joint.id === 'waist_pitch' && bare.has('torso_link')));
    k.show = damp(k.show ?? 0, seen ? 1 : 0, 9, dt);
  }
}

const MOODLIGHT = Object.fromEntries(Object.entries({ steady: '#6fc0ff', hang: '#ffb03a', walker: '#ffb03a', fallen: '#ff4b1f', lift: '#8dffb0', off: '#05070a' }).map(([k, v]) => [k, new THREE.Color(v)]));
const up = [false, false];
let hello = { t: 0 }, high = true, loose0 = 0;
const lastAngles = new Map();
function noises(dt) {
  let speed = 0;
  for (const j of robot.joints.values()) { speed += Math.abs(j.angle - (lastAngles.get(j.id) ?? j.angle)); lastAngles.set(j.id, j.angle); }
  const dead = mode === 'alive' && ['off', 'fallen'].includes(life.state.mode);
  sound.whirr(dead ? 0 : speed / Math.max(dt, 0.004));
  if (mode !== 'alive') return;
  const z = life.data.qpos[2];
  if (high && z < 0.3) { high = false; sound.crash(); } else if (z > 0.5) high = true;
  if (life.harm.loose.size > loose0) setTimeout(() => sound.drop(1), 380);
  loose0 = life.harm.loose.size;
}
// The note about a part opens right beside it.
const cardEl = $('#card');
let seat = null;
function placeCard() {
  const beside = chosen && !chosen.motor?.open && wide.matches && apart < 0.3;
  cardEl.classList.toggle('beside', !!beside);
  if (!beside) { cardEl.style.translate = ''; seat = null; return; }
  const { w, h } = stage.size, W = cardEl.offsetWidth, H = cardEl.offsetHeight;
  const it = chosen.mesh ?? chosen.motor;
  const p = (chosen.mesh ? centre(chosen.mesh) : chosen.motor.centre.clone()).project(camera), px = ((p.x + 1) / 2) * w, py = ((1 - p.y) / 2) * h;
  const x = px + 120 + W < w - 190 ? px + 120 : px - 120 - W, y = clamp(py - H / 2, 80, h - H - 170);
  const at = { x: Math.max(16, x), y };
  // It lands next to the part and then stays put, so its buttons are easy to hit.
  if (!seat || seat.of !== it) seat = { of: it, x: at.x, y: at.y, to: at, t: 0 };
  if (Math.hypot(at.x - seat.to.x, at.y - seat.to.y) > (seat.t < 40 ? 4 : 160)) seat.to = at;
  seat.t += 1;
  seat.x += (seat.to.x - seat.x) * 0.25; seat.y += (seat.to.y - seat.y) * 0.25;
  if (Math.hypot(seat.to.x - seat.x, seat.to.y - seat.y) < 1) Object.assign(seat, { x: Math.round(seat.to.x), y: Math.round(seat.to.y) });
  cardEl.style.translate = `${seat.x}px ${seat.y}px`;
}

// ---------- every frame
const UP = V3(0, 0, 1), simQ = new THREE.Quaternion();
// Limbs that came off follow their own bodies. Limbs coming back glide into place.
const mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), one = V3(1, 1, 1), at0 = V3(), qt0 = new THREE.Quaternion(), sc0 = V3();
function limbsApart(dt) {
  let any = false;
  for (const j of robot.joints.values()) {
    const link = j.body.name, free = mode === 'alive' && life?.harm.loose.has(link), back = snap.get(link);
    if (!free && !back) { if (!j.mount.matrixAutoUpdate) { j.mount.matrixAutoUpdate = true; j.mount.updateMatrix(); any = true; } continue; }
    any = true;
    j.mount.parent.updateWorldMatrix(true, false);
    if (free) {
      const { p, q } = life.pose(link);
      j.body.quaternion.identity();
      mA.compose(at0.set(p[0], p[1], p[2]), qt0.set(q[1], q[2], q[3], q[0]), one).premultiply(robot.root.matrixWorld);
    } else {
      back.w = Math.max(0, back.w - dt / 0.55);
      if (!back.w) snap.delete(link);
      const k = back.w * back.w * (3 - 2 * back.w);
      j.mount.updateMatrix();
      mA.multiplyMatrices(mB.copy(robot.root.matrixWorld).invert().multiply(j.mount.parent.matrixWorld), j.mount.matrix).decompose(at0, qt0, sc0);
      mA.compose(at0.lerp(back.p, k), qt0.slerp(back.q, k), one).premultiply(robot.root.matrixWorld);
    }
    j.mount.matrixAutoUpdate = false;
    j.mount.matrix.copy(mB.copy(j.mount.parent.matrixWorld).invert().multiply(mA));
    j.mount.updateMatrixWorld(true);
  }
  if (any) robot.root.updateMatrixWorld(true);
}
function place(dt) {
  const p = robot.pelvis;
  if (blend.w < 1) blend.w = calm.matches ? 1 : Math.min(1, blend.w + dt / 0.7);
  const b = blend.w * blend.w * (3 - 2 * blend.w);
  if (mode === 'alive') {
    operate(dt);
    life.step(dt);
    const q = life.data.qpos;
    life.names.forEach((n, i) => robot.set(robot.joints.get(n), lerp(blend.angles.get(n) ?? 0, life.angle(i) ?? 0, b)));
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
    breath += dt;
    const hi = joint || calm.matches || apart > 0.12 || !hello ? 0 : clamp(Math.min(hello.t, 3.4 - hello.t) * 2.2, 0, 1), greet = hi ? COMMANDS.wave.run(hello.t) : null;
    if (hello && (hello.t += dt) > 3.4) hello = null;
    const air = joint || calm.matches || apart > 0.12 ? 0 : Math.sin(breath * 1.6);
    for (const j of robot.joints.values()) {
      const mine = j === joint, to = apart > 0.12 && demo === null ? SPREAD[j.id] ?? 0 : mine ? goal : pose.get(j.id);
      const sway = air && (j.id === 'waist_pitch' ? 0.012 : /shoulder_roll|elbow/.test(j.id) ? 0.025 * (j.id.startsWith('left') ? 1 : -1) : 0) * air;
      const wave = greet && /shoulder|elbow|wrist|waist/.test(j.id) ? (rad(greet[j.id] ?? 0) - to) * hi : 0;
      robot.set(j, calm.matches ? to : damp(j.angle, to + sway + wave, mine ? 16 : 5.5, dt));
    }
    simQ.setFromAxisAngle(UP, base.yaw);
    p.quaternion.copy(simQ).slerp(blend.q, 1 - b);
    p.position.set(base.x, base.y, 0).lerp(blend.p.clone().setZ(0), 1 - b);
    stageOf = robot.explode(apart);
    robot.ground();
  }
  robot.root.updateMatrixWorld(true);
  limbsApart(dt);
  fly(dt);
  for (const k of motors.list) k.o = damp(k.o ?? 0, k.open ?? 0, 4, dt);
  motors.update(stageOf.out, stageOf.spread);
  balls.forEach((m, i) => { if (mode !== 'alive') m.visible = false; if (!m.visible) return; const p = life.balls[i] * 3, q = life.balls[i] * 4, d = life.data; m.position.set(d.xpos[p], d.xpos[p + 2], -d.xpos[p + 1]); m.quaternion.set(d.xquat[q + 1], d.xquat[q + 3], -d.xquat[q + 2], d.xquat[q]); });
}
function tick(dt, draw = true) {
  apart = calm.matches ? apartTo : Math.abs(apartTo - apart) < 5e-4 ? apartTo : damp(apart, apartTo, 3.2, dt);
  for (const m of robot.meshes) { const u = m.userData; u.off = Math.abs(u.off - u.offTo) < 1e-3 ? u.offTo : damp(u.off, u.offTo, 5, dt); }
  runQueue(dt);
  runGame(dt);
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
  const hung = mode === 'alive' && life.state.mode === 'hang' ? 1 : mode === 'alive' && life.state.mode === 'lift' ? Math.min(1, life.state.lift * 3, (3.7 - life.state.lift) * 3) : 0;
  for (const { m, at } of ropes) { m.visible = hung > 0.01; if (m.visible) { m.material.opacity = hung; robotBody('torso_link').localToWorld(m.position.copy(at)); } }

  if (hoverAt && !press) {
    const p = pick(hoverAt);
    hovered = p;
    const x = hoverAt.clientX, y = hoverAt.clientY - 22;
    canvas.style.cursor = !p ? '' : study ? (p.own ? 'grab' : 'pointer') : mode === 'alive' && p.mesh && apart < 0.12 ? 'grab' : 'pointer';
    if (!scrub) {
      if (!p || (p.dot && p.id === current) || p.own) tip(null);
      else if (p.dot) tip(p.id, null, x, y);
      else tip('part', null, x, y, p.mesh ? `<b>${p.mesh.userData.part.name}</b> ${p.mesh.userData.part.region}` : `<b>${LAYERS[p.layer][0]}</b> ${nameOf(p.motor.joint.id)} motor`);
    }
    hoverAt = null;
  }
  const hot = hovered && !press ? hovered : null;
  for (const m of robot.meshes) {
    const lit = m === chosen?.mesh ? (lens.now > 2 ? 0.16 : 0.5) : hot && (hot.dot ? m.userData.joint === hot.id : m === hot.mesh) ? (lens.now > 1.6 ? 0.02 : 0.1) : 0;
    const e = damp(m.userData.glow ?? 0, lit, 14, dt);
    if (Math.abs(e - (m.userData.glow ?? 0)) > 1e-4) { m.userData.glow = e; m.material.color.copy(m.userData.paint).lerp(ORANGE, Math.min(1, e * 1.7)); m.material.emissive.copy(ORANGE).multiplyScalar(e * 0.3); }
  }
  soloUpdate(dt);
  const inner = hot?.motor ? hot : chosen?.motor ? chosen : null;
  motors.glow(inner?.motor.joint.id, inner?.layer);

  root.dataset.study = study;
  root.dataset.close = lens.now > 1.5;
  if (study && sweep) {
    const span = toDeg(joint.max - joint.min);
    shown = Math.abs(span - shown) < 0.6 ? span : damp(shown, span, 7, dt);
    say($('#span'), `${Math.round(shown)}°`);
    const r = sweep.radius, k = sweep.scale;
    put($('#stop-min'), sweep.point(joint.min, r + 0.06 * k));
    put($('#stop-max'), sweep.point(joint.max, r + 0.06 * k));
    put($('#now'), sweep.point(joint.angle, r - 0.05 * k));
  }
  if (mode === 'joint' && joint) {
    const now = toDeg(joint.angle);
    say($('#now'), `${signed(now)}°`);
    if (document.activeElement !== slider || demo !== null) slider.value = now;
    slider.style.setProperty('--at', (joint.angle - joint.min) / (joint.max - joint.min));
    slider.setAttribute('aria-valuetext', `${now} degrees`);
  }
  const edge = wide.matches ? Infinity : stage.size.h - panelTop;
  for (const d of dots) { put(d.el, d.joint.body.getWorldPosition(spot), d); d.el.hidden = !study || d.id === current || d.y > edge || !!chosen || !!quiz || !!game; }
  aliveCard(dt);
  noises(dt);
  { const m = mode === 'alive' ? life.state.mode : 'steady'; halo.material.color.lerp(MOODLIGHT[m === 'walker' && WALKS[life.state.command] ? 'steady' : m], 1 - Math.exp(-8 * dt)); }
  if (mode === 'alive') {
    life.feet().forEach((z, i) => { if (z > 0.075) up[i] = true; else if (up[i] && z < 0.052) { up[i] = false; if (life.state.mode === 'walker') sound.step(1); } });
    if (pending && blend.w >= 1) { const f = pending; pending = null; setTimeout(f, 700); }
  }
  placeCard();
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

if (!wide.matches) $('#guide').open = false;
stage.resize(innerWidth, innerHeight);
try { const c = localStorage.getItem('coat'); if (COATS.some(([, h]) => h === c)) wear(c); } catch { /* private */ }
if (fromHash()) select(fromHash(), { instant: true }); else goHome({ instant: true });
measure();
place(1e-3);
frameCamera(null);
await document.fonts.ready;

if (query.has('still')) {
  // Frame by frame, for recording: g1.step(seconds, draw)
  sweep?.update(9, false);
  tick(1e-3);
  window.g1 = { step: tick, select, order, wake, apart: (x, now) => { setApart(x); if (now) apart = x; }, say: (t) => { $('#say').value = t; $('#talk').requestSubmit(); }, note: scene_, ball: throwBall, quiz: startQuiz, game: startGame, strip: (n) => strip({ mesh: robot.meshes.find((m) => m.name === n) }), link: robotLink, wear, robot, motors, stage, toss: (from, v) => { balls[life.toss(from, v)].visible = true; }, guess: (n) => guess({ mesh: robot.meshes.find((m) => m.name === n) }), put: (n) => restore(robot.meshes.filter((m) => m.name === n)), remove: (t) => remove(byWords(t)), part2: (n) => remove(robot.meshes.filter((m) => m.name === n)), sever, open: (id) => openMotor(motors.list.find((k) => k.joint.id === id)), whole, sound, look: (az, el) => { orbit.az = az; orbit.el = el; }, part: (name) => { chosen = name ? { mesh: robot.meshes.find((m) => m.name === name) } : null; card(); }, motor: (id, layer) => { chosen = { motor: motors.list.find((k) => k.joint.id === id), layer }; card(); }, lens, cam, get life() { return life; } };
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
setTimeout(openLink, query.has('still') ? 0 : 1400);
