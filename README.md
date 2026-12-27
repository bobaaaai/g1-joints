# Take a robot apart

A Unitree G1 humanoid in your browser. Take it apart down to the motor screws, click any part to see what it does, then make it walk, in one piece or in 935.

**Live:** https://bobaaaai.github.io/g1-joints/

![The robot taken apart, with every group of parts labelled](public/preview.png)

## What it does

- **Take apart.** 93 separate parts from the open model come off, then 29 motors open up into boards, coils, magnets, gears, bearings and screws.
- **Explain.** Every part has a name and a note. A chosen part stays on stage with its neighbours.
- **Move, for real.** Stand, walk, turn, wave, squat, box, bow, dance. The body is simulated by MuJoCo in the browser: motors push, the floor pushes back.
- **Shove it.** Pull a limb. It leans, takes a step, or falls and gets hoisted by its shoulder loops.
- **Study a joint.** The bars at the edge show how far each of the 29 joints turns.

All of this works at any stage of being taken apart. Taking it apart is visual: weight and balance stay those of the whole robot.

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
| Insides of the motors, face plate, colours | Our drawing. Unitree does not publish these |

## Credits

G1 model © Unitree Robotics, BSD 3-Clause, see [UNITREE-LICENSE.txt](public/UNITREE-LICENSE.txt). MuJoCo and MuJoCo Playground are by Google DeepMind, Apache-2.0, see [NOTICE.txt](public/NOTICE.txt). Archivo font: SIL Open Font License. Not affiliated with Unitree or Google.
