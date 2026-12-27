// Names, notes, finish and the way each part comes off. Written for the left side, mirrored for the right.
// [name, note, finish, direction, distance in metres]
const X = [1, 0, 0], BX = [-1, 0, 0], Y = [0, 1, 0], IY = [0, -1, 0], Z = [0, 0, 1], DZ = [0, 0, -1], O = [0, 0, 0];
export const PARTS = {
  pelvis: [['Pelvis frame', 'The hub of the robot. The waist motor sits on top and a leg hangs from each side.', 'dark', O, 0]],
  pelvis_contour_link: [
    ['Rear pelvis cover', 'Shell that closes the hips from behind. It carries no load.', 'shell', BX, 0.15],
    ['Front pelvis cover', 'Shell that closes the hips from the front. It carries no load.', 'shell', X, 0.15],
  ],
  hip_pitch_link: [
    ['Hip housing', 'First moving piece of the leg. It holds the motor that lifts the leg out to the side.', 'dark', O, 0],
    ['Hip motor cap', 'Closes the back of the side lift motor.', 'dark', BX, 0.09],
  ],
  hip_roll_link: [
    ['Upper thigh shell', 'Panel around the motor that twists the thigh.', 'shell', O, 0],
    ['Thigh collar', 'Trim that hides the gap where the thigh turns.', 'shell', BX, 0.1],
  ],
  hip_yaw_link: [
    ['Thigh shell', 'Panel of the thigh. The frame, cables and the knee motor are inside.', 'shell', O, 0],
    ['Knee motor housing', 'Case of the motor that bends the leg. Knees and hips have the strongest motors on the robot.', 'dark', IY, 0.1],
    ['Seal ring', 'One millimetre ring between the turning halves of the thigh.', 'alloy', Z, 0.035],
    ['Front clamp half', 'Two halves clamp the thigh to the output of the twist motor.', 'alloy', X, 0.08],
    ['Rear clamp half', 'Two halves clamp the thigh to the output of the twist motor.', 'alloy', BX, 0.08],
  ],
  knee_link: [
    ['Shin shell', 'Panel of the lower leg. The frame and the ankle motors are inside.', 'shell', O, 0],
    ['Shin cover', 'Front panel of the lower leg.', 'shell', X, 0.13],
    ['Calf trim', 'Small panel behind the shin.', 'dark', BX, 0.08],
    ['Calf cover', 'Closes the back of the lower leg above the heel.', 'shell', BX, 0.12],
    ['Ankle motor housing', 'The ankle motors sit up here in the shin, so the foot stays light.', 'dark', BX, 0.17],
    ['Rod bracket', 'Guides the two rods that run down to the foot.', 'dark', X, 0.08],
    ['Inner ankle rod', 'Pushes and pulls the foot. Both rods together point the toes, one against the other tilts the sole.', 'alloy', [0.8, -0.6, 0], 0.12],
    ['Outer ankle rod', 'Pushes and pulls the foot. Both rods together point the toes, one against the other tilts the sole.', 'alloy', [0.8, 0.6, 0], 0.12],
  ],
  ankle_pitch_link: [['Ankle cross', 'Two crossed axes in one small block. It lets the foot tip in both directions.', 'alloy', O, 0]],
  ankle_roll_link: [
    ['Foot upper', 'Top of the foot. The ankle cross and both rods bolt to it.', 'dark', O, 0],
    ['Midsole', 'Middle layer of the sole.', 'grey', DZ, 0.045],
    ['Rear pivot cap', 'Covers the back end of the ankle axis.', 'alloy', BX, 0.12],
    ['Outsole', 'The layer that touches the floor.', 'rubber', DZ, 0.085],
    ['Rod pin', 'Joins the ankle rods to the foot.', 'alloy', X, 0.06],
  ],
  waist_yaw_link: [
    ['Waist flange', 'Bolts to the output of the motor that turns the chest.', 'alloy', O, 0],
    ['Waist yoke', 'Carries the crossed axes that let the chest lean.', 'alloy', Z, 0.035],
    ['Rod joint, left', 'Lower end of a waist rod.', 'alloy', [0.7, 0.7, 0], 0.08],
    ['Rod joint, right', 'Lower end of a waist rod.', 'alloy', [0.7, -0.7, 0], 0.08],
    ['Rear waist hinge', 'Back support of the lean axis.', 'alloy', BX, 0.1],
    ['Waist motor cover', 'Ring around the motor that turns the chest.', 'dark', DZ, 0.03],
  ],
  waist_roll_link: [['Waist cross', 'Two crossed axes: one to lean sideways, one to bow.', 'alloy', O, 0]],
  torso_link: [
    ['Chest shell', 'The big panel of the body. Take it off to see the frame, the computer, the battery and four motors.', 'shell', O, 0],
    ['Battery pack', 'Slides out of the side. Unitree lists a 13 string lithium pack, 9,000 mAh and about two hours of work.', 'dark', Y, 0.24],
    ['Upper battery latch', 'Squeeze both latches to pull the battery out.', 'grey', Y, 0.31],
    ['Lower battery latch', 'Squeeze both latches to pull the battery out.', 'grey', Y, 0.31],
    ['Lifting loop, right', 'The robot hangs from these two loops when it is off or being tested.', 'alloy', Z, 0.09],
    ['Lifting loop, left', 'The robot hangs from these two loops when it is off or being tested.', 'alloy', Z, 0.09],
    ['Battery strip', 'Small strip between the latches. The open file does not say what it does.', 'grey', Y, 0.35],
    ['Waist crank', 'Takes the pull of the two waist motors down to the waist yoke.', 'alloy', DZ, 0.05],
    ['Battery tab', 'Small block beside the strip. The open file does not say what it does.', 'grey', Y, 0.37],
    ['Waist mount', 'Joins the chest to the waist cross.', 'alloy', DZ, 0.03],
    ['Shoulder motor housing, left', 'Case of the motor that swings the whole left arm.', 'dark', [-0.5, 0.86, 0], 0.17],
    ['Shoulder motor housing, right', 'Case of the motor that swings the whole right arm.', 'dark', [-0.5, -0.86, 0], 0.17],
    ['Waist motor housing, right', 'Two motors share the work: together they bow the chest, against each other they lean it.', 'dark', [-0.94, -0.34, 0], 0.2],
    ['Waist motor housing, left', 'Two motors share the work: together they bow the chest, against each other they lean it.', 'dark', [-0.94, 0.34, 0], 0.2],
    ['Rear port 1', 'Connector on the back of the shoulder.', 'grey', BX, 0.1],
    ['Rear port 2', 'Connector on the back of the shoulder.', 'grey', BX, 0.13],
    ['Rear port 3', 'Connector on the back of the shoulder.', 'grey', BX, 0.16],
  ],
  logo_link: [['Chest logo', 'Raised letters on the front and back.', 'dark', X, 0.07]],
  head_link: [['Head shell', 'Helmet and neck in one piece. In this version the head does not turn.', 'dark', Z, 0.1]],
  shoulder_pitch_link: [['Shoulder housing', 'Turns with the arm and holds the motor that lifts it sideways.', 'shell', O, 0]],
  shoulder_roll_link: [['Upper arm shell', 'Panel around the motor that twists the upper arm.', 'shell', O, 0]],
  shoulder_yaw_link: [
    ['Elbow shell', 'Panel of the lower upper arm. The elbow motor sits across it.', 'shell', O, 0],
    ['Elbow motor cap', 'Closes the inner side of the elbow motor.', 'dark', IY, 0.08],
  ],
  elbow_link: [['Forearm shell', 'Panel around the motor that rolls the wrist.', 'shell', O, 0]],
  wrist_roll_link: [['Wrist housing', 'Turns the palm up and down.', 'shell', O, 0]],
  wrist_pitch_link: [['Wrist bracket', 'Holds the two smallest motors on the robot, one for each way the hand tips.', 'alloy', O, 0]],
  wrist_yaw_link: [['Hand mount', 'The hand bolts on here. Grippers and hands with moving fingers fit the same place.', 'shell', O, 0]],
  rubber_hand: [['Rubber hand', 'A fixed hand. Its fingers do not move.', 'rubber', X, 0.07]],
};
export const VISOR = ['Face plate', 'Our drawing. The open model leaves a hole here.', 'glass', X, 0.12];

// How far each link moves away from the one before it.
export const GAPS = {
  hip_pitch: [0, 0.05, -0.06], hip_roll: [0, 0.03, -0.03], hip_yaw: [0, 0, -0.08], knee: [0, 0, -0.07], ankle_pitch: [0, 0, -0.06], ankle_roll: [0, 0, -0.05],
  waist_yaw: [0, 0, 0.06], waist_roll: [0, 0, 0.07], waist_pitch: [0, 0, 0.08],
  shoulder_pitch: [0, 0.1, 0.02], shoulder_roll: [0, 0.04, -0.04], shoulder_yaw: [0, 0, -0.07], elbow: [0, 0, -0.06], wrist_roll: [0.06, 0, 0], wrist_pitch: [0.05, 0, 0], wrist_yaw: [0.06, 0, 0],
};

const REGIONS = {
  pelvis: 'Pelvis', pelvis_contour_link: 'Pelvis', hip_pitch_link: 'Hip', hip_roll_link: 'Thigh', hip_yaw_link: 'Thigh', knee_link: 'Shin', ankle_pitch_link: 'Foot', ankle_roll_link: 'Foot',
  waist_yaw_link: 'Waist', waist_roll_link: 'Waist', torso_link: 'Chest', logo_link: 'Chest', head_link: 'Head',
  shoulder_pitch_link: 'Shoulder', shoulder_roll_link: 'Shoulder', shoulder_yaw_link: 'Upper arm', elbow_link: 'Forearm', wrist_roll_link: 'Hand', wrist_pitch_link: 'Hand', wrist_yaw_link: 'Hand', rubber_hand: 'Hand',
};

export function partInfo(link, n) {
  const side = link.match(/^(left|right)_/)?.[1] ?? '';
  const key = link.replace(/^(left|right)_/, '');
  const [name, note, finish, dir, dist] = PARTS[key][n];
  const f = side === 'right' ? -1 : 1;
  const region = `${side ? `${side[0].toUpperCase()}${side.slice(1)} ` : ''}${side ? REGIONS[key].toLowerCase() : REGIONS[key]}`;
  return { name, note, finish, region, move: [dir[0] * dist, dir[1] * dist * f, dir[2] * dist] };
}
