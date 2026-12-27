import { COMMANDS as BOOK } from './commands.js';
import { cut, below } from './surgery.js';

// The robot lives in MuJoCo. Two controllers share its 29 motors:
//   steady  holds a pose with both feet planted and keeps the centre of mass over them
//   walker  the network Google DeepMind trained to walk this robot (MuJoCo Playground, Apache-2.0)
// Nothing here moves the body directly. Motors push, the floor pushes back, and it can fall.
const { PI, hypot, atan2, sin, cos, min, max, abs } = Math;
const RAD = PI / 180;
const clamp = (v, a, b) => min(b, max(a, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const kind = (n) => (/knee|hip/.test(n) ? 0 : /ankle/.test(n) ? 1 : /waist/.test(n) ? 2 : /wrist/.test(n) ? 4 : 3);
const STEADY = [[260, 6], [120, 3], [220, 6], [60, 2], [12, 0.4]];
const WALKER = [[75, 0], [20, 0], [75, 0], [75, 0], [2, 0]];
const COMMANDS = BOOK;
export const WALKS = { walk: { label: 'Walk', doing: 'Walking', go: [0.7, 0, 0] }, turn: { label: 'Turn left', doing: 'Turning left', go: [0.2, 0, 0.9] },
  back: { label: 'Back up', doing: 'Backing up', go: [-0.5, 0, 0] }, left: { label: 'Step left', doing: 'Stepping left', go: [0, 0.45, 0] }, right: { label: 'Step right', doing: 'Stepping right', go: [0, -0.45, 0] },
  turnright: { label: 'Turn right', doing: 'Turning right', go: [0.2, 0, -0.9] }, run: { label: 'Hurry', doing: 'Hurrying', go: [1, 0, 0] }, march: { label: 'March', doing: 'Marching on the spot', go: [0, 0, 0] } };

function readBrain(floats) {
  const sizes = [103, 512, 256, 128, 58];
  let at = 0;
  const take = (n) => floats.subarray(at, (at += n));
  const mean = take(103), scale = take(103);
  const layers = [0, 1, 2, 3].map((l) => ({ n: sizes[l + 1], W: take(sizes[l] * sizes[l + 1]), B: take(sizes[l + 1]) }));
  return (obs) => {
    let x = new Float32Array(103);
    for (let i = 0; i < 103; i++) x[i] = (obs[i] - mean[i]) * scale[i];
    layers.forEach(({ n, W, B }, l) => {
      const y = Float32Array.from(B);
      for (let i = 0; i < x.length; i++) { const v = x[i], o = i * n; for (let j = 0; j < n; j++) y[j] += v * W[o + j]; }
      if (l < 3) for (let j = 0; j < n; j++) y[j] /= 1 + Math.exp(-y[j]);
      x = y;
    });
    return Array.from(x.subarray(0, 29), Math.tanh);
  };
}

export function makeLife(mj, xml, floats, order) {
  let model = mj.MjModel.from_xml_string(xml), data = new mj.MjData(model);
  const think = readBrain(floats), tree = below(xml);
  const id = (type, name) => mj.mj_name2id(model, mj.mjtObj[type].value, name);
  const names = Array(29);
  for (const n of order) names[id('mjOBJ_JOINT', `${n}_joint`) - 1] = n;
  const I = Object.fromEntries(names.map((n, i) => [n, i]));
  const links = ['pelvis', 'torso_link', 'waist_yaw_link', 'waist_roll_link', ...names.filter((n) => !/^waist/.test(n)).map((n) => `${n}_link`)];
  // What is broken: links taken out, links cut free, joints without a motor, no battery.
  const harm = { gone: new Set(), loose: new Set(), limp: new Set(), dark: false };
  let LV, GY, IMU, LF, RF, TORSO, FOOT, bodies = {}, Q, V, U, BALLS, ballQ, ballV, root;
  const wire = () => { // numbers move around when the body is cut, names do not
    const sensor = (n) => model.sensor_adr[id('mjOBJ_SENSOR', n)], jq = (n) => { const j = id('mjOBJ_JOINT', n); return j < 0 ? [-1, -1] : [model.jnt_qposadr[j], model.jnt_dofadr[j]]; };
    LV = sensor('local_linvel_pelvis'); GY = sensor('gyro_pelvis'); IMU = id('mjOBJ_SITE', 'imu_in_pelvis');
    LF = id('mjOBJ_SITE', 'left_foot'); RF = id('mjOBJ_SITE', 'right_foot');
    for (const l of links) bodies[l] = id('mjOBJ_BODY', l);
    TORSO = bodies.torso_link; root = bodies.pelvis; FOOT = [bodies.left_ankle_roll_link, bodies.right_ankle_roll_link];
    const j = names.map((n) => jq(`${n}_joint`)); Q = j.map((x) => x[0]); V = j.map((x) => x[1]);
    U = names.map((n) => id('mjOBJ_ACTUATOR', `${n}_joint`));
    BALLS = [0, 1, 2].map((i) => id('mjOBJ_BODY', `ball${i}`));
    ballQ = [0, 1, 2].map((i) => jq(`ball${i}_free`)[0]); ballV = [0, 1, 2].map((i) => jq(`ball${i}_free`)[1]);
  };
  wire();
  const angles = () => Q.map((a, i) => (a < 0 ? rest?.[i] ?? 0 : data.qpos[a]));
  const drive = (ctrl) => ctrl.forEach((v, i) => { if (U[i] >= 0) data.ctrl[U[i]] = v; });
  const gains = (set) => names.forEach((n, i) => { const u = U[i]; if (u < 0) return; const [p, d] = set && !harm.limp.has(n) ? set[kind(n)] : [0, 0]; model.actuator_gainprm[u * 10] = p; model.actuator_biasprm[u * 10 + 1] = -p; model.actuator_biasprm[u * 10 + 2] = -d; });
  let rest;

  mj.mj_resetDataKeyframe(model, data, 1);
  rest = angles();
  const s = { mode: 'steady', command: 'stand', since: 0, clock: 0, calm: 0, down: 0, lift: 0, home: [0, 0, 0], from: rest.slice(), last: Array(29).fill(0), phase: [0, PI], ex: 0, ey: 0, sx: 0, sy: 0, vx: 0, vy: 0, split: 0, fresh: 3, pull: null, go: [0, 0, 0], ticks: 0 };

  const heading = () => { const q = data.qpos; return atan2(2 * (q[3] * q[6] + q[4] * q[5]), 1 - 2 * (q[5] ** 2 + q[6] ** 2)); };
  const upright = () => data.xmat[TORSO * 9 + 8];
  const split = () => { const x = data.xpos, a = heading(); return (x[FOOT[0] * 3] - x[FOOT[1] * 3]) * cos(a) + (x[FOOT[0] * 3 + 1] - x[FOOT[1] * 3 + 1]) * sin(a); };
  const enter = (mode) => {
    s.split = mode === 'steady' && s.mode === 'walker' ? split() : 0; // feet stay where they landed
    s.mode = mode; s.stopping = false; s.since = 0; s.calm = 0;
    s.from = angles(); s.sx = s.sy = s.vx = s.vy = 0; s.fresh = 3;
    if (mode === 'walker') { s.last.fill(0); s.go = [0, 0, 0]; s.phase = data.xpos[FOOT[0] * 3 + 2] > data.xpos[FOOT[1] * 3 + 2] ? [0, PI] : [PI, 0]; s.phase = s.phase.map((p) => (p === PI ? -PI : p)); }
    gains(mode === 'steady' || mode === 'lift' || mode === 'hang' ? STEADY : mode === 'walker' ? WALKER : null);
  };

  const steady = (dt) => {
    const pose = COMMANDS[WALKS[s.command] ? 'stand' : s.command].run(max(0, s.since - 0.8)), b = smooth(s.since / 0.8);
    const ctrl = s.from.map((v, i) => v + ((pose[names[i]] ?? 0) * RAD - v) * b);
    if (s.mode === 'hang') { drive(ctrl); return; }
    const c = data.subtree_com, S = data.site_xpos, a = heading();
    const rx = c[root * 3] - (S[LF * 3] + S[RF * 3]) / 2, ry = c[root * 3 + 1] - (S[LF * 3 + 1] + S[RF * 3 + 1]) / 2;
    const ex = rx * cos(a) + ry * sin(a) - 0.035, ey = -rx * sin(a) + ry * cos(a);
    const vx = s.fresh ? 0 : (ex - s.ex) / dt, vy = s.fresh ? 0 : (ey - s.ey) / dt;
    if (s.fresh) s.fresh -= 1;
    s.ex = ex; s.ey = ey;
    s.sx = clamp(s.sx + ex * dt, -0.2, 0.2); s.sy = clamp(s.sy + ey * dt, -0.2, 0.2);
    const fast = 2.2 * ex + 0.35 * vx, slow = 1.2 * s.sx, uy = 1.6 * ey + 0.3 * vy + 0.8 * s.sy;
    const stride = Math.asin(clamp(s.split / 1.2, -0.3, 0.3)) * b;
    for (const side of ['left', 'right']) {
      const d = side === 'left' ? stride : -stride;
      ctrl[I[`${side}_hip_pitch`]] -= d;
      ctrl[I[`${side}_ankle_pitch`]] += fast + slow + d;
      ctrl[I[`${side}_hip_pitch`]] -= 0.35 * fast + slow;
      ctrl[I[`${side}_ankle_roll`]] -= uy;
      ctrl[I[`${side}_hip_roll`]] += 0.6 * uy;
    }
    drive(ctrl);
    // Leaning too far to save it with the ankles: take a step.
    s.vx += (vx - s.vx) * 0.25; s.vy += (vy - s.vy) * 0.25;
    const reach = s.pull ? 0.085 : 0.1;
    if (s.mode === 'steady' && s.since > 0.3 && (abs(ex + 0.22 * s.vx) > reach || abs(ey + 0.22 * s.vy) > reach + 0.02 || upright() < 0.72)) enter('walker');
    else if (s.mode === 'steady' && WALKS[s.command] && s.since > 0.5) enter('walker');
  };

  const walker = (dt) => {
    const want = WALKS[s.command]?.go;
    let go = want;
    if (go && s.command === 'march') { const v = data.sensordata; go = [clamp(-0.8 * v[LV], -0.4, 0.4), clamp(-0.8 * v[LV + 1], -0.3, 0.3), 0]; }
    if (!go) { // hold the spot: creep back against its own drift
      const v = data.sensordata;
      go = [clamp(-0.9 * v[LV], -0.5, 0.5), clamp(-0.9 * v[LV + 1], -0.4, 0.4), 0];
    }
    s.go = s.go.map((v, i) => v + clamp(go[i] - v, -2 * dt, 2 * dt));
    const m = data.site_xmat, o = IMU * 9, d = data.sensordata, q = data.qpos, w = data.qvel;
    const obs = [d[LV], d[LV + 1], d[LV + 2], d[GY], d[GY + 1], d[GY + 2], -m[o + 6], -m[o + 7], -m[o + 8], ...s.go];
    for (let i = 0; i < 29; i++) obs.push(Q[i] < 0 ? 0 : q[Q[i]] - rest[i]);
    for (let i = 0; i < 29; i++) obs.push(V[i] < 0 ? 0 : w[V[i]]);
    obs.push(...s.last, cos(s.phase[0]), cos(s.phase[1]), sin(s.phase[0]), sin(s.phase[1]));
    s.last = think(obs);
    drive(s.last.map((v, i) => v * 0.5 + rest[i]));
    s.phase = s.phase.map((p) => { p += 2 * PI * 1.5 * dt; return p > PI ? p - 2 * PI : p; });
    // Once it is quiet and both feet are down side by side, stand still again.
    const x = data.xpos, stagger = abs(split()), level = abs(x[FOOT[0] * 3 + 2] - x[FOOT[1] * 3 + 2]);
    const still = hypot(d[LV], d[LV + 1]) < 0.28 && upright() > 0.97;
    s.calm = !want && still ? s.calm + dt : 0;
    if (!crippled() && s.calm > 0.3 && stagger < 0.11 && level < 0.01 && s.since > 1 && !s.pull) enter('steady');
  };

  // The robot hangs from its two shoulder loops while it is set back on its feet.
  const hoist = (dt) => {
    s.lift += dt;
    const hung = crippled();
    const top = 0.9, z = hung ? s.home[2] + (0.98 - s.home[2]) * smooth(s.lift / 1.8) : s.lift < 1.8 ? s.home[2] + (top - s.home[2]) * smooth(s.lift / 1.8) : top - (top - 0.772) * smooth((s.lift - 2.1) / 1.1);
    const t = TORSO, X = data.xpos, V = data.cvel, F = data.xfrc_applied, R = data.xmat, slack = hung ? 1 : 1 - smooth((s.lift - 3.2) / 0.5);
    steady(dt);
    const p = [s.home[0], s.home[1], z + 0.044];
    const g = 33.4 * 9.81;
    for (let k = 0; k < 3; k++) F[t * 6 + k] = slack * clamp(900 * (p[k] - X[t * 3 + k]) - 190 * V[t * 6 + 3 + k] + (k === 2 ? g * smooth((0.8 - z) * 8 + 1) : 0), -700, 900);
    // Turn the chest upright and back to the way it faced.
    const h = s.home[3], ux = [R[t * 9 + 2], R[t * 9 + 5], R[t * 9 + 8]], fx = [R[t * 9], R[t * 9 + 3], R[t * 9 + 6]];
    const T = [ux[1], -ux[0], 0], yaw = fx[0] * sin(h) - fx[1] * cos(h);
    for (let k = 0; k < 3; k++) F[t * 6 + 3 + k] = slack * ((k === 2 ? 40 * yaw : 160 * T[k]) - 14 * V[t * 6 + k]);
    if (hung) { if (s.mode === 'lift' && s.lift > 2.2) { s.mode = 'hang'; s.since = 0; s.from = angles(); } return; }
    if (s.lift > 3.8) { s.command = 'stand'; enter('steady'); s.since = 0.79; }
  };

  let owed = 0;
  const step = (dt) => {
    owed = min(owed + dt, 0.06);
    while (owed >= 0.002) {
      owed -= 0.002;
      const every = s.mode === 'walker' ? 10 : 4, h = every * 0.002;
      if (s.ticks++ % every === 0) {
        data.xfrc_applied.fill(0);
        s.since += h; s.clock += h;
        if (s.mode === 'steady') steady(h);
        else if (s.mode === 'walker') walker(h);
        else if (s.mode === 'lift' || s.mode === 'hang') hoist(h);
        else { s.down += h; if (s.mode === 'fallen' && s.down > 2.6 && !s.pull && !harm.dark) raise(); }
        if (s.mode === 'walker' && (data.qpos[2] < 0.5 || upright() < 0.45)) { enter('fallen'); s.down = 0; }
        if (s.pull) pullNow();
      }
      mj.mj_step(model, data);
    }
  };
  const LEG = /hip|knee|ankle/;
  const crippled = () => [...harm.gone, ...harm.loose, ...harm.limp].some((n) => LEG.test(n) || n === 'pelvis');
  const raise = () => {
    if (harm.dark) return;
    const t = TORSO * 3; s.home = [data.xpos[t], data.xpos[t + 1], max(0.15, data.xpos[t + 2]), heading()]; s.lift = 0; s.command = 'stand'; enter('lift'); };
  const pullNow = () => { // a hand on the limb: a spring of at most 170 N
    const { body, local, to } = s.pull, R = data.xmat, X = data.xpos, F = data.xfrc_applied, V = data.cvel, r = [0, 0, 0];
    for (let k = 0; k < 3; k++) r[k] = R[body * 9 + k * 3] * local[0] + R[body * 9 + k * 3 + 1] * local[1] + R[body * 9 + k * 3 + 2] * local[2];
    const f = [0, 1, 2].map((k) => 520 * (to[k] - X[body * 3 + k] - r[k]) - 22 * V[body * 6 + 3 + k]);
    const n = hypot(...f), cap = min(1, 170 / (n || 1));
    for (let k = 0; k < 3; k++) f[k] *= cap;
    const T = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    for (let k = 0; k < 3; k++) { F[body * 6 + k] += f[k]; F[body * 6 + 3 + k] += T[k]; }
  };

  let nextBall = 0;
  const toss = (from, v) => { const i = nextBall++ % 3, q = ballQ[i], d = ballV[i]; data.qpos.set([...from, 1, 0, 0, 0], q); data.qvel.set([...v, 6, 3, 0], d); return i; };
  // Rebuild the body with today's damage and carry on from exactly where it was.
  const operate = (next) => {
    const was = { q: Array.from(data.qpos.slice(0, 7)), v: Array.from(data.qvel.slice(0, 6)), a: Q.map((k) => (k < 0 ? null : data.qpos[k])), w: V.map((k) => (k < 0 ? 0 : data.qvel[k])), balls: ballQ.map((k, i) => [Array.from(data.qpos.slice(k, k + 7)), Array.from(data.qvel.slice(ballV[i], ballV[i] + 6))]) };
    const place = {}, speed = {};
    for (const l of links) { const b = bodies[l]; place[l] = { pos: Array.from(data.xpos.slice(b * 3, b * 3 + 3)), quat: Array.from(data.xquat.slice(b * 4, b * 4 + 4)) }; speed[l] = Array.from(data.cvel.slice(b * 6 + 3, b * 6 + 6)); }
    harm.gone = new Set(next.gone); harm.limp = new Set(next.limp); harm.dark = !!next.dark;
    harm.loose = new Set([...next.loose, ...[...harm.gone].flatMap((l) => tree[l] ?? [])]);
    data.delete(); model.delete();
    model = mj.MjModel.from_xml_string(cut(xml, harm.gone, new Map([...harm.loose].map((l) => [l, place[l]]))));
    data = new mj.MjData(model);
    wire();
    data.qpos.set(was.q, 0); data.qvel.set(was.v, 0);
    Q.forEach((k, i) => { if (k >= 0) { data.qpos[k] = was.a[i] ?? rest[i]; data.qvel[V[i]] = was.w[i]; } });
    ballQ.forEach((k, i) => { data.qpos.set(was.balls[i][0], k); data.qvel.set(was.balls[i][1], ballV[i]); });
    for (const l of harm.loose) { const j = id('mjOBJ_JOINT', `${l}_free`), k = model.jnt_qposadr[j]; data.qpos.set([...place[l].pos, ...place[l].quat], k); data.qvel.set(speed[l], model.jnt_dofadr[j]); }
    s.pull = null;
    mj.mj_forward(model, data);
    if (harm.dark) { if (s.mode !== 'off') { s.command = 'off'; enter('off'); s.down = 0; } } else if (s.mode === 'steady' && crippled()) enter('walker'); else gains(s.mode === 'steady' || s.mode === 'lift' || s.mode === 'hang' ? STEADY : s.mode === 'walker' ? WALKER : null);
    if (!harm.dark && !crippled() && s.mode === 'hang') { s.mode = 'lift'; s.lift = 1.8; s.home[2] = data.xpos[TORSO * 3 + 2]; }
    if (!harm.dark && s.mode === 'off' && s.command === 'off' && next.wake) { s.down = 1; raise(); }
  };
  const pristine = () => !harm.gone.size && !harm.loose.size;
  const reset = () => { if (!pristine()) { harm.gone.clear(); harm.loose.clear(); data.delete(); model.delete(); model = mj.MjModel.from_xml_string(xml); data = new mj.MjData(model); wire(); } harm.limp.clear(); harm.dark = false; mj.mj_resetDataKeyframe(model, data, 1); s.command = 'stand'; s.pull = null; enter('steady'); mj.mj_forward(model, data); };
  reset();
  const place = (x, y, yaw) => { reset(); nextBall = 0; const q = data.qpos; q[0] = x; q[1] = y; q[3] = cos(yaw / 2); q[4] = q[5] = 0; q[6] = sin(yaw / 2); mj.mj_forward(model, data); };
  return {
    state: s, get data() { return data; }, names, get bodies() { return bodies; }, toss, get balls() { return BALLS; }, harm, operate, crippled,
    angle: (i) => (Q[i] < 0 ? null : data.qpos[Q[i]]), force: (i) => (U[i] < 0 ? 0 : data.actuator_force[U[i]]), under: (l) => tree[l] ?? [],
    pose: (l) => { const b = bodies[l]; return { p: data.xpos.slice(b * 3, b * 3 + 3), q: data.xquat.slice(b * 4, b * 4 + 4) }; }, feet: () => [data.xpos[FOOT[0] * 3 + 2], data.xpos[FOOT[1] * 3 + 2]], step, reset, raise, place,
    command(name) {
      if (name === 'off') { if (s.mode !== 'off') { s.command = 'off'; enter('off'); s.down = 0; } return; }
      if (s.mode === 'off' || s.mode === 'fallen') { if (s.down > 0.4) raise(); return; }
      if (s.mode === 'lift' || name === s.command) return;
      s.stopping = s.mode === 'walker' && !!WALKS[s.command] && !WALKS[name];
      s.command = name;
      if (s.mode === 'steady' || s.mode === 'hang') { s.from = names.map((_, i) => (U[i] < 0 ? rest[i] : data.ctrl[U[i]])); s.since = 0; }
    },
    grab: (link, local, to) => { const body = bodies[link]; if (body) s.pull = { body, local, to }; },
    drag: (to) => { if (s.pull) s.pull.to = to; },
    release: () => { s.pull = null; },
    upright, heading,
  };
}
