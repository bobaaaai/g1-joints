// Where the joints should be at a moment in time, in degrees. The balance controller decides how to get there.
const { sin, cos, PI, min, max, acos, atan2, hypot } = Math;
const LOW = 0.42, ARMS = -62, BEND = 14, SWAY = 2.5;
const D = 180 / PI, L1 = 0.3366, L2 = 0.3;
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => { t = min(1, max(0, t)); return t * t * (3 - 2 * t); };

// Hip, knee and ankle angles that put a flat foot at (x forward, h below the hip).
function leg(side, x, h, tilt = 0, roll = 0) {
  const d = min(hypot(x, h), (L1 + L2) * 0.998);
  const k = PI - acos((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2));
  const hip = atan2(-x, h) - atan2(L2 * sin(k), L1 + L2 * cos(k));
  return { [`${side}_hip_pitch`]: hip * D, [`${side}_knee`]: k * D, [`${side}_ankle_pitch`]: -(hip + k) * D + tilt, [`${side}_hip_roll`]: roll, [`${side}_ankle_roll`]: -roll };
}
const arm = (side, pitch, roll, elbow, yaw = 0) => { const f = side === 'left' ? 1 : -1; return { [`${side}_shoulder_pitch`]: pitch, [`${side}_shoulder_roll`]: roll * f, [`${side}_shoulder_yaw`]: yaw * f, [`${side}_elbow`]: elbow }; };

// Keyframes: [time, pose], looped.
const frames = (keys, period) => (t) => {
  t %= period;
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1][0] <= t) i++;
  const [t0, a] = keys[i], [t1, b] = keys[i + 1] ?? [period, keys[0][1]];
  const k = ease((t - t0) / (t1 - t0)), out = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) out[id] = mix(a[id] ?? 0, b[id] ?? 0, k);
  return out;
};
const stance = (h = 0.605, w = 4) => ({ ...leg('left', 0, h, 0, w), ...leg('right', 0, h, 0, -w) });
const guard = { ...leg('left', 0, 0.58, 0, 5), ...leg('right', 0, 0.58, 0, -5), ...arm('left', -48, 12, -34, 18), ...arm('right', -40, 12, -40, 18) };

export const COMMANDS = {
  stand: { label: 'Stand', doing: 'Standing', run: (t) => ({ ...stance(0.612 + 0.003 * sin(t * 1.6)), ...arm('left', 8, 13, 66 + 2 * sin(t * 1.6)), ...arm('right', 8, 13, 66 + 2 * sin(t * 1.6)), waist_yaw: 3 * sin(t * 0.5) }) },
  wave: { label: 'Wave', doing: 'Waving', run: (t) => ({ ...stance(), ...arm('left', 10, 14, 66), ...arm('right', 0, 88, 4 + 32 * sin(t * 6.5), 88), right_wrist_yaw: 18 * sin(t * 6.5 - 0.7), waist_roll: -3 + 1.5 * sin(t * 3.2), waist_yaw: -6 }) },
  squat: { label: 'Squat', doing: 'Squatting', run: (t) => { const k = ease(0.5 - 0.5 * cos(t * 1.7)), h = mix(0.615, LOW, k); return { ...leg('left', 0.012 * k, h, 0, 5), ...leg('right', 0.012 * k, h, 0, -5), ...arm('left', mix(5, ARMS, k), 8, mix(70, 86, k)), ...arm('right', mix(5, ARMS, k), 8, mix(70, 86, k)), waist_pitch: BEND * k }; } },
  box: { label: 'Box', doing: 'Boxing', run: frames([
    [0, guard], [0.35, guard], [0.62, { ...guard, ...arm('left', -88, 6, 84, 0), waist_yaw: -26 }], [0.95, guard],
    [1.25, { ...guard, ...arm('right', -88, 4, 86, 0), waist_yaw: 32 }], [1.55, guard], [1.95, { ...guard, waist_pitch: 18, waist_roll: 14, ...leg('left', 0, 0.52, 0, 5), ...leg('right', 0, 0.52, 0, -5) }],
    [2.25, { ...guard, ...arm('left', -66, 58, -20, -40), waist_yaw: -34 }],
  ], 2.7) },
  bow: { label: 'Bow', doing: 'Bowing', run: (t) => { const k = ease(1.1 * sin(min(PI, (t % 6) * 0.75))); return { ...leg('left', 0.02 * k, 0.612, 0, 4), ...leg('right', 0.02 * k, 0.612, 0, -4), waist_pitch: 29 * k, ...arm('left', mix(8, 2, k), 11, 74), ...arm('right', mix(8, 2, k), 11, 74) }; } },
  dance: { label: 'Dance', doing: 'Dancing', run: (t) => {
    const b = t * PI * 2 * 0.85, k = ease(t / 2.5), s = k * sin(b / 2), c = k * cos(b), up = k * ease((sin(b / 8) + 0.3) * 1.4);
    return { ...leg('left', 0, 0.565 + 0.022 * c, 0, 5 + SWAY * s), ...leg('right', 0, 0.565 + 0.022 * c, 0, -5 + SWAY * s),
      waist_yaw: 24 * s, waist_roll: 7 * sin(b / 2 + 0.5), waist_pitch: 3 + 3 * c,
      ...arm('left', mix(-28 + 30 * s, -140, up), 24 + 14 * up, mix(20 - 22 * c, 58 - 24 * c, up), 12 * s), ...arm('right', mix(-28 - 30 * s, -140, up), 24 + 14 * up, mix(20 - 22 * c, 58 - 24 * c, up), -12 * s),
      left_wrist_roll: 40 * s, right_wrist_roll: 40 * s };
  } },
  // Arms: pitch below zero lifts forward, roll above zero lifts outward, elbow 90 is straight, 0 is a right angle.
  handsup: { label: 'Hands up', group: 'Pose', doing: 'Hands up', once: 3.5, run: (t) => { const w = 4 * sin(t * 2); return { ...stance(), ...arm('left', -168, 14 + w, 78), ...arm('right', -168, 14 + w, 78) }; } },
  tpose: { label: 'T-pose', group: 'Pose', doing: 'Holding a T-pose', once: 3.5, run: () => ({ ...stance(), ...arm('left', 0, 88, 90), ...arm('right', 0, 88, 90) }) },
  flex: { label: 'Flex', group: 'Pose', doing: 'Flexing', once: 5, run: (t) => { const k = 0.5 + 0.5 * sin(t * 3); return { ...stance(0.6), ...arm('left', 0, 86, -20 - 32 * k, 88), ...arm('right', 0, 86, -20 - 32 * k, 88), waist_yaw: 14 * sin(t * 1.5), left_wrist_roll: 60, right_wrist_roll: -60 }; } },
  salute: { label: 'Salute', group: 'Greet', doing: 'Saluting', once: 3.5, run: (t) => { const k = ease(t / 0.7); return { ...stance(0.614, 3), ...arm('left', 6, 9, 84), ...arm('right', mix(6, -52, k), mix(9, 64, k), mix(84, -54, k), mix(0, 40, k)), right_wrist_roll: -40 * k }; } },
  clap: { label: 'Clap', group: 'Greet', doing: 'Clapping', once: 4, run: (t) => { const k = 0.5 + 0.5 * cos(t * 11); return { ...stance(), ...arm('left', -48, 2 + 10 * k, 6, -16 + 26 * k), ...arm('right', -48, 2 + 10 * k, 6, -16 + 26 * k), left_wrist_roll: 0, waist_pitch: 4 }; } },
  hug: { label: 'Hug', group: 'Greet', doing: 'Offering a hug', once: 5, run: (t) => { const k = ease((t % 5) / 1.2) * (1 - ease(((t % 5) - 3) / 1)); return { ...stance(), ...arm('left', mix(-30, -62, k), mix(52, 12, k), mix(60, 34, k), mix(20, -34, k)), ...arm('right', mix(-30, -62, k), mix(52, 12, k), mix(60, 34, k), mix(20, -34, k)), waist_pitch: 8 * k }; } },
  point: { label: 'Point', group: 'Pose', doing: 'Pointing', once: 3.5, run: (t) => ({ ...stance(), ...arm('left', 8, 12, 68), ...arm('right', -82, 4 + 3 * sin(t * 2), 88), waist_yaw: 12 }) },
  no: { label: 'Say no', group: 'Greet', doing: 'Saying no', once: 3.5, run: (t) => ({ ...stance(), ...arm('left', 8, 12, 68), ...arm('right', -58, 12, -10, 20 * sin(t * 8)), waist_yaw: 9 * sin(t * 8 + 1) }) },
  shrug: { label: 'Shrug', group: 'Greet', doing: 'Shrugging', once: 3.5, run: (t) => { const k = ease(1.2 * sin(min(PI, (t % 3.2) * 1.05))); return { ...stance(), ...arm('left', mix(8, -8, k), mix(12, 34, k), mix(68, 4, k), 34 * k), ...arm('right', mix(8, -8, k), mix(12, 34, k), mix(68, 4, k), 34 * k), left_wrist_roll: -80 * k, right_wrist_roll: 80 * k, waist_roll: 5 * k }; } },
  twist: { label: 'Twist', group: 'Dance', doing: 'Doing the twist', run: (t) => { const k = ease(t / 2), s = k * sin(t * 5.2); return { ...stance(0.575 + 0.018 * sin(t * 2.6)), waist_yaw: 30 * s, ...arm('left', -34 + 26 * s, 22, 6), ...arm('right', -34 - 26 * s, 22, 6) }; } },
  robot: { label: 'Robot dance', group: 'Dance', doing: 'Doing the robot', run: (t) => { const n = Math.floor(t / 0.9), p = ease(((t / 0.9) % 1) * 3.2), P = ROBOT; const a = P[n % P.length], b = P[(n + 1) % P.length]; const v = a.map((x, i) => mix(x, b[i], p)); return { ...stance(0.595), ...arm('left', v[0], v[1], v[2], v[3]), ...arm('right', v[4], v[5], v[6], v[7]), waist_yaw: v[8], waist_roll: v[9] }; } },
  fly: { label: 'Fly', group: 'Dance', doing: 'Flapping its wings', run: (t) => { const k = ease(t / 1.2), s = sin(t * 5); return { ...stance(0.59 + 0.012 * s), ...arm('left', 0, k * (62 + 34 * s), 84), ...arm('right', 0, k * (62 + 34 * s), 84), waist_pitch: 6 }; } },
  guitar: { label: 'Air guitar', group: 'Dance', doing: 'Playing air guitar', run: (t) => { const k = ease(t / 1.2), s = sin(t * 9), h = sin(t * 4.5); return { ...stance(0.585 + 0.01 * h, 6), ...arm('left', k * -44, 34, mix(60, 18, k) + 4 * h, 26 * k), ...arm('right', k * -14, 18, mix(60, 2, k) + 14 * s * k, -28 * k), waist_pitch: 7 + 6 * h * k, waist_yaw: -10 * k }; } },
  drums: { label: 'Drums', group: 'Dance', doing: 'Drumming', run: (t) => { const k = ease(t / 1), l = max(0, sin(t * 9)), r = max(0, -sin(t * 9)); return { ...stance(0.565), ...arm('left', -34 * k, 14, 4 - 34 * l * k, -10), ...arm('right', -34 * k, 14, 4 - 34 * r * k, -10), waist_pitch: 8, waist_yaw: 10 * sin(t * 2.25) * k }; } },
  conduct: { label: 'Conduct', group: 'Dance', doing: 'Conducting', run: (t) => { const k = ease(t / 1.2), a = sin(t * 3.4), b = cos(t * 3.4); return { ...stance(), ...arm('left', k * (-62 + 20 * a), 26 + 16 * b * k, 30 + 14 * a), ...arm('right', k * (-62 + 20 * a), 26 + 16 * b * k, 30 + 14 * a), waist_yaw: 8 * sin(t * 1.7) * k }; } },
  swim: { label: 'Swim', group: 'Sport', doing: 'Swimming on dry land', run: (t) => { const k = ease(t / 1.5), a = -88 + 72 * sin(t * 2.6), b = -88 - 72 * sin(t * 2.6); return { ...stance(0.6), ...arm('left', mix(8, a, k), 14, 82), ...arm('right', mix(8, b, k), 14, 82), waist_yaw: 14 * sin(t * 2.6 + 1.2) * k, waist_pitch: 12 * k }; } },
  jacks: { label: 'Star arms', group: 'Sport', doing: 'Star arms', run: (t) => { const k = (0.5 - 0.5 * cos(t * 3.4)) * ease(t / 1); return { ...stance(0.61 - 0.03 * sin(t * 3.4) ** 2), ...arm('left', 0, mix(12, 124, k), 86), ...arm('right', 0, mix(12, 124, k), 86) }; } },
  stretch: { label: 'Stretch', group: 'Sport', doing: 'Stretching', once: 8, run: (t) => { const s = sin(t * 0.9); return { ...stance(0.612, 6), ...arm('left', -165, 16, 80), ...arm('right', -165, 16, 80), waist_roll: 24 * s }; } },
  toes: { label: 'Reach down', group: 'Sport', doing: 'Reaching down', once: 6, run: (t) => { const k = ease(1.1 * sin(min(PI, (t % 6) * 0.65))); return { ...stance(mix(0.612, 0.5, k)), ...arm('left', mix(8, -26, k), 8, mix(68, 90, k)), ...arm('right', mix(8, -26, k), 8, mix(68, 90, k)), waist_pitch: 29 * k }; } },
};
const ROBOT = [[-90, 8, 90, 0, 20, 14, 0, 0, -18, 0], [0, 84, 0, 88, 0, 84, 0, -88, 0, 12], [20, 14, 0, 0, -90, 8, 90, 0, 18, 0], [0, 84, 0, -88, 0, 84, 0, 88, 0, -12], [-60, 10, -40, 0, -60, 10, -40, 0, 26, 0], [-150, 14, 80, 0, 10, 20, 0, 0, -26, 6]];
const GROUPS = { stand: 'Move', wave: 'Greet', squat: 'Sport', box: 'Sport', bow: 'Greet', dance: 'Dance' };
for (const [k, g] of Object.entries(GROUPS)) COMMANDS[k].group = g;
Object.assign(COMMANDS.wave, { once: 4 }); Object.assign(COMMANDS.bow, { once: 4.6 }); Object.assign(COMMANDS.squat, { once: 4.4 }); Object.assign(COMMANDS.box, { once: 6 }); Object.assign(COMMANDS.dance, { once: 9 });
for (const c of Object.values(COMMANDS)) c.once ??= 7;

// A pose written in words: 'raise your left arm', 'bend the right elbow 40 degrees'.
export const custom = (pose, doing) => ({ label: doing, doing, once: 2.6, run: () => ({ ...stance(), ...arm('left', 8, 13, 66), ...arm('right', 8, 13, 66), ...pose }) });
