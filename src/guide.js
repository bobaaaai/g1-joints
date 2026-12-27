// How the robot is built, in six notes. Each note comes with a scene.
export const GUIDE = [
  ['battery', 'Battery', 'One battery in the chest feeds everything. Unitree lists a 13 string lithium pack, 9,000 mAh, about two hours of work. Squeeze two latches and it slides out of the side.'],
  ['motor', 'Motors', 'Every joint has its own motor, 29 in all. A motor spins fast but weakly, so gears trade speed for force. In the knee, 22.5 turns of the motor make one turn of the leg.'],
  ['ankle', 'Ankles', 'There is no motor in the foot. The ankle motors sit up in the shin and move the foot with two rods. Less weight at the end of the leg means faster steps.'],
  ['balance', 'Balance', 'Motion sensors in the pelvis and chest feel every tilt. To stay up, the robot presses with its toes or heels. When that is not enough, it takes a step. Throw a ball and see.'],
  ['walk', 'Walking', 'Nobody drew these steps. A neural network learned them in simulation by trial and error. 50 times a second it reads 103 numbers about the body and answers with a target for each of the 29 joints.'],
  ['xray', 'Inside', 'The white shells cover the motors. Look through them: wherever the body bends, a motor sits inside. The motors here are our drawing, placed at the real joints.'],
];
