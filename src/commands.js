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
};
