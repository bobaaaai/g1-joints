# 29 robot joints

Click any joint of a Unitree G1 humanoid, watch it run between its two stops, then pull it yourself.

**Live:** https://bobaaaai.github.io/g1-joints/

![Left knee selected, with the whole range of the leg drawn as a fan](public/preview.png)

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes the static site to `dist/`.

## Where the data comes from

Shape, joint limits, torque and weights are read from the open G1 model (29 joint version) in Google DeepMind's [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/tree/main/unitree_g1). `tools/pack.mjs` turns its 19 MB of STL files into one 1.4 MB file. The face plate and the colours are ours.

Each joint is shown on its own. On the real robot, other parts can get in the way.

Direct links work for every joint, for example `#right-shoulder-pitch`.

## Credits

The model is © Unitree Robotics, BSD 3-Clause, see [UNITREE-LICENSE.txt](public/UNITREE-LICENSE.txt). The Archivo font is under the SIL Open Font License. Not affiliated with Unitree or Google.
