// What each kind of joint does, and the pose and camera that show it best.
// Written for the left side; the right side is mirrored in view().
const KICK = {
  waist_pitch: -8, waist_yaw: 14,
  far_hip_pitch: -6, far_hip_roll: -4, far_knee: 14, far_ankle_pitch: -8,
  near_hip_pitch: -78, near_hip_roll: 4, near_knee: 74, near_ankle_pitch: -14,
  near_shoulder_pitch: 42, near_shoulder_roll: 22, near_elbow: 18,
  far_shoulder_pitch: -52, far_shoulder_roll: -16, far_elbow: 6,
};
const STAND = {
  far_hip_pitch: -12, far_hip_roll: -5, far_knee: 24, far_ankle_pitch: -12,
  near_hip_pitch: -12, near_hip_roll: 5, near_knee: 24, near_ankle_pitch: -12,
  near_shoulder_pitch: 12, near_shoulder_roll: 14, near_elbow: 62,
  far_shoulder_pitch: 12, far_shoulder_roll: -14, far_elbow: 62,
};
const DOWN = [0, 0, -1], UP = [0, 0, 1], FRONT = [1, 0, 0], BACK = [-1, 0, 0];

// The robot as you meet it: standing, nothing selected.
export const HOME = { az: 56, el: 5, dist: 4, y: 0.665, near: 0, pose: { ...Object.fromEntries(Object.entries(STAND).map(([k, v]) => [k.replace('near', 'left').replace('far', 'right'), v])), left_elbow: 70, right_elbow: 70, left_hip_pitch: -10, right_hip_pitch: -10, left_knee: 20, right_knee: 20, left_ankle_pitch: -10, right_ankle_pitch: -10, left_ankle_roll: -5, right_ankle_roll: 5 } };

export const KINDS = {
  hip_pitch: { part: 'hip', does: 'Swings the whole leg', ref: DOWN, r: 0.3, side: 0.13, az: 72, dist: 4.5, y: 0.68, pose: { ...KICK, near_hip_pitch: -52, near_knee: 6, near_ankle_pitch: 0, near_shoulder_pitch: 62, near_shoulder_roll: 30 } },
  hip_roll: { part: 'hip', does: 'Lifts the leg out to the side', ref: DOWN, r: 0.3, side: 0.12, az: 16, dist: 4.5, y: 0.7, pose: { ...STAND, near_hip_pitch: 0, near_hip_roll: 48, near_knee: 0, near_ankle_pitch: 0, far_hip_roll: -6, waist_roll: -6, near_shoulder_roll: 60, near_shoulder_pitch: 0, far_shoulder_roll: -52, far_shoulder_pitch: 0, near_elbow: 80, far_elbow: 80 } },
  hip_yaw: { part: 'hip', does: 'Twists the thigh', ref: BACK, r: 0.26, side: -0.19, az: 48, el: 30, dist: 4, y: 0.62, wide: 2.4, pose: { ...STAND, near_hip_pitch: -6, near_hip_yaw: -22, near_knee: 84, near_ankle_pitch: 0, near_shoulder_roll: 40, far_shoulder_roll: -34 } },
  knee: { part: 'knee', does: 'Bends and straightens the leg', ref: DOWN, r: 0.235, side: 0.075, az: 64, dist: 3.72, y: 0.65, pose: KICK },
  ankle_pitch: { part: 'ankle', does: 'Points the toes up and down', ref: FRONT, r: 0.17, side: 0.05, az: 70, dist: 2.1, near: 0.75, pose: { ...KICK, near_ankle_pitch: 10 } },
  ankle_roll: { part: 'ankle', does: 'Tilts the sole', ref: DOWN, r: 0.09, side: 0.15, az: 10, el: 4, dist: 1.8, near: 0.8, pose: { ...KICK, near_ankle_pitch: 0, near_ankle_roll: 8 } },
  waist_yaw: { part: 'waist', does: 'Turns the chest', ref: FRONT, r: 0.34, side: 0.03, wide: 2, az: 50, el: 28, dist: 4.1, y: 0.72, ghosts: 6, soft: 0.6, pose: { ...STAND, waist_yaw: 26, near_shoulder_roll: 78, near_shoulder_pitch: 0, near_elbow: 90, far_shoulder_roll: -78, far_shoulder_pitch: 0, far_elbow: 90 } },
  waist_roll: { part: 'waist', does: 'Leans to the side', ref: UP, r: 0.27, side: 0.2, az: 14, dist: 3.8, y: 0.72, ghosts: 5, soft: 0.8, pose: { ...STAND, waist_roll: 12, near_shoulder_roll: 40, far_shoulder_roll: -40 } },
  waist_pitch: { part: 'waist', does: 'Bows and leans back', ref: UP, r: 0.27, side: 0.24, az: 80, dist: 3.8, y: 0.72, ghosts: 5, soft: 0.8, pose: { ...STAND, waist_pitch: 14, near_shoulder_pitch: 30, far_shoulder_pitch: -36 } },
  shoulder_pitch: { part: 'shoulder', does: 'Swings the arm in a full wheel', ref: DOWN, r: 0.22, side: 0.11, az: 70, dist: 3.7, y: 0.86, pose: { ...STAND, near_shoulder_pitch: -64, near_shoulder_roll: 4, near_elbow: 90, far_shoulder_pitch: 34 } },
  shoulder_roll: { part: 'shoulder', does: 'Lifts the arm away from the body', ref: DOWN, r: 0.26, side: 0.07, az: 40, el: 44, dist: 3.5, y: 0.78, wide: 1.6, pose: { ...STAND, near_shoulder_pitch: -92, near_shoulder_roll: 34, near_elbow: 90 } },
  shoulder_yaw: { part: 'shoulder', does: 'Twists the upper arm', ref: FRONT, r: 0.2, side: -0.14, az: 66, el: 8, dist: 3, y: 0.9, near: 0.35, wide: 1.4, pose: { ...STAND, near_shoulder_pitch: 0, near_shoulder_roll: 82, near_shoulder_yaw: -34, near_elbow: 0 } },
  elbow: { part: 'elbow', does: 'Bends the arm', ref: FRONT, r: 0.17, side: 0.06, az: 66, dist: 2.7, near: 0.5, pose: { ...STAND, near_shoulder_pitch: -38, near_shoulder_roll: 14, near_elbow: 12, far_shoulder_pitch: 26 } },
  wrist_roll: { part: 'wrist', does: 'Rolls the palm over', ref: UP, r: 0.1, side: 0.02, az: 34, el: 14, dist: 1.7, near: 0.86, ghosts: 6, soft: 0.8, pose: { ...STAND, near_shoulder_pitch: -34, near_shoulder_roll: 16, near_elbow: 4, near_wrist_roll: 24 } },
  wrist_pitch: { part: 'wrist', does: 'Nods the hand up and down', ref: FRONT, r: 0.13, side: 0.06, az: 68, dist: 1.75, near: 0.86, pose: { ...STAND, near_shoulder_pitch: -34, near_shoulder_roll: 16, near_elbow: 4, near_wrist_pitch: -14 } },
  wrist_yaw: { part: 'wrist', does: 'Waves the hand side to side', ref: FRONT, r: 0.13, side: 0.05, az: 52, el: 38, dist: 1.9, near: 0.8, wide: 1.5, pose: { ...STAND, near_shoulder_pitch: -58, near_shoulder_roll: 24, near_elbow: 50, near_wrist_yaw: 14 } },
};

const LEG = ['hip_pitch', 'hip_roll', 'hip_yaw', 'knee', 'ankle_pitch', 'ankle_roll'];
const ARM = ['shoulder_pitch', 'shoulder_roll', 'shoulder_yaw', 'elbow', 'wrist_roll', 'wrist_pitch', 'wrist_yaw'];
const both = (side, list) => list.map((k) => `${side}_${k}`);
export const LIMBS = [
  ['Left leg', both('left', LEG)],
  ['Right leg', both('right', LEG)],
  ['Waist', ['waist_yaw', 'waist_roll', 'waist_pitch']],
  ['Left arm', both('left', ARM)],
  ['Right arm', both('right', ARM)],
];
export const HINTS = ['waist_yaw', ...['left', 'right'].flatMap((s) => both(s, ['hip_roll', 'knee', 'ankle_pitch', 'shoulder_yaw', 'elbow', 'wrist_pitch']))];

const kindOf = (id) => id.replace(/^(left|right)_/, '');
export const nameOf = (id) => {
  const { part } = KINDS[kindOf(id)];
  const s = id.startsWith('left') ? `Left ${part}` : id.startsWith('right') ? `Right ${part}` : part;
  return s[0].toUpperCase() + s.slice(1);
};
export const doesOf = (id) => KINDS[kindOf(id)].does;

export function viewOf(id) {
  const k = KINDS[kindOf(id)];
  const right = id.startsWith('right');
  const flip = right ? -1 : 1;
  const pose = {};
  for (const [key, deg] of Object.entries(k.pose)) {
    const name = key.replace('near', right ? 'right' : 'left').replace('far', right ? 'left' : 'right');
    pose[name] = deg * (/roll|yaw/.test(key) ? flip : 1);
  }
  const pitch = /pitch|knee|elbow/.test(id);
  return { ghosts: 8, soft: 1, wide: 1, el: 4, near: 0, y: 0.66, ...k, pose, az: k.az * flip, side: pitch ? k.side * flip : k.side };
}
