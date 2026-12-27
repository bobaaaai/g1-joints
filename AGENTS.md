# Build this for another robot

Notes for a coding agent, written from building the G1. They have not been tried on a second robot yet. Goal: the same site, where a visitor takes a machine apart, reads what each part does and makes it move, for a robot other than the Unitree G1.

## Pick a robot

[MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie) has dozens of robots: arms, dogs, hands, humanoids. Check the LICENSE in the robot's own folder and carry it into `public/`. Prefer robots with STL meshes, one folder of assets and one XML file.

## Steps

1. **Pack the parts.** `node tools/pack-parts.mjs <robot folder>` splits every STL into separate solids, smooths normals, bakes soft shadows and writes `src/model/parts.bin`. It expects `g1.xml`: change that name at the top. OBJ meshes need a loader first.
2. **Look before naming.** Render each link with its solids pulled apart and numbered. Name only what you can recognise. Say so in the note when the file does not tell what a part is.
3. **Name the parts** in `src/parts.js`: name, one plain sentence, finish, direction it comes off, distance. Order inside a link is by triangle count.
4. **Joints and poses** in `src/joints.js`: for each joint a pose and camera that show its range.
5. **Physics** in `src/life.js`, model in `src/model/g1-physics.xml`. `tools/make-physics.py` strips pictures from a MuJoCo model and adds shapes so a fallen body meets the floor. A fixed arm needs no balance: drop `steady` and `walker`, keep the joint targets.
6. **Walking** needs a trained controller for that exact robot. MuJoCo Playground ships several (G1, Go1, T1, Apollo, Berkeley Humanoid). `tools/make-brain.mjs` turns its ONNX file into plain numbers. Copy the observation order from the matching `play_*_joystick.py`.
7. **Consequences** in `effect()` in `src/app.js`: what falls off, what goes limp, what loses power. `src/surgery.js` cuts the simulation accordingly.
8. **Test without graphics** first: `node tools/life-test.mjs`. Then look at screenshots of every state on a phone size and a desktop size.

## Rules worth keeping

- Mark everything you drew yourself as drawn. Take numbers from the model file or the maker's page, never from memory.
- Every action has a consequence. Removing a part that carries load must drop what hangs on it.
- One part, one sentence, no jargon.
