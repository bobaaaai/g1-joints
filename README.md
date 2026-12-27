# Take a robot apart

A Unitree G1 humanoid in your browser. Take it apart down to the motor screws, click any part to see what it does, then make it walk, in one piece or in 935.

**Live:** https://bobaaaai.github.io/g1-joints/

![The robot taken apart, with every group of parts labelled](public/preview.png)

## What it does

- **Take parts off.** Click a part: a card says what it does and offers to take it off, open the motor or show how the joint turns. Parts you removed can go back one by one. 93 parts come from the open model, and 29 motors open up into boards, coils, magnets, gears, bearings and screws.
- **Tell it what to do.** Type "walk 3 steps, then wave twice" or "remove the battery and squat" in English or Russian. Simple rules in `src/talk.js` read it, nothing leaves the page.
- **Look closer.** Scroll, pinch or press + and −. Double click the background to step back.
- **How it works.** Six short notes, each with a live scene, and two games: find the part, and strip the robot in 30 seconds without dropping it.
- **Send your robot.** The link remembers which parts are off, so a friend opens the same broken robot.
- **Move, for real.** 33 moves. The body is simulated by MuJoCo in the browser: motors push, the floor pushes back.
- **Shove it, or throw a ball.** It leans, takes a step, or falls and gets hoisted by its shoulder loops.
- **Study a joint.** The bars at the edge show how far each of the 29 joints turns.

Taking things off has consequences. White panels only cover the frame, so nothing happens. Take out a piece of the frame and everything below it falls off: the simulation is rebuilt on the spot, the leg lies on the floor and the robot falls. Take out a motor and the joint goes limp. Take out the battery and it collapses.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes the static site to `dist/`. `node tools/life-test.mjs` runs the physics without graphics.

## What is real and what is drawn

| | Source |
|---|---|
| Outer parts, joint limits, torque, weights | Unitree's open G1 model, 29 joint version, from [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/tree/main/unitree_g1) |
| Motor types and gear ratios | Unitree's [motor table](https://github.com/unitreerobotics/unitree_ros/blob/master/robots/g1_description/motor_info.md) |
| Walking and catching its balance | The G1 controller from [MuJoCo Playground](https://github.com/google-deepmind/mujoco_playground) |
| Standing moves and balance | `src/life.js` and `src/commands.js` |
| Inner frame, computer, cables, insides of the motors, face plate, colours | Our drawing. Unitree does not publish these |

## Credits

G1 model © Unitree Robotics, BSD 3-Clause, see [UNITREE-LICENSE.txt](public/UNITREE-LICENSE.txt). MuJoCo and MuJoCo Playground are by Google DeepMind, Apache-2.0, see [NOTICE.txt](public/NOTICE.txt). Archivo font: SIL Open Font License. Not affiliated with Unitree or Google.
