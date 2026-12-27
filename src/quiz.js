// Find the part: [question, names of right parts, what to remember]
export const QUIZ = [
  ['Where does the robot keep its energy?', /^torso_link\.(1|2|3|6|8)$/, 'The battery slides out of the side of the chest.'],
  ['What moves the foot up and down?', /knee_link\.(5|6|7)$/, 'Two thin rods. The motors that push them sit up in the shin.'],
  ['Which layer grips the floor?', /ankle_roll_link\.(1|3)$/, 'The sole. Everything the robot does pushes against the floor through it.'],
  ['Where do the ropes hook on when it falls?', /^torso_link\.(4|5)$/, 'Two small loops on the shoulders.'],
  ['What bends the leg?', /knee_link$|hip_yaw_link\.1$/, 'The knee motor, one of the strongest kind on the robot.'],
  ['Where does it feel that it is tilting?', /^(pelvis|pelvis_contour_link|pelvis_contour_link\.1|torso_link)$/, 'Motion sensors sit in the pelvis and in the chest.'],
  ['Which fingers never move?', /rubber_hand$/, 'These hands are solid rubber. Hands with moving fingers fit the same place.'],
];
