import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export function makeStage(canvas, { tier, onTier = () => {} }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, stencil: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 30);

  // Photo studio: big soft boxes, the only thing the shell has to reflect.
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0.42, 0.5, 0.62);
  const box = (w, h, x, y, z, i, tint = '#ffffff') => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(i), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0.6, 0);
    studio.add(m);
  };
  box(6, 3, 1.5, 5, -1.5, 5.2);           // top
  box(2.2, 5, 5.5, 2, -1.2, 4.2);         // front, along the chest
  box(0.7, 5, -4.2, 1.8, -4.2, 6.5);      // thin strips behind the back
  box(0.7, 5, -4.2, 1.8, 4.2, 6.5);
  box(12, 12, 0, -3, 0, 0.55, '#6fa4ea'); // floor bounce
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(studio, 0.02).texture;
  scene.environmentIntensity = 0.6;

  const key = new THREE.DirectionalLight('#fff4e6', 2.05);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(tier > 1 ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -1.3, right: 1.3, top: 1.5, bottom: -1.3, near: 2, far: 10 });
  key.shadow.radius = 4;
  key.shadow.bias = -0.0002;
  key.shadow.normalBias = 0.006;
  key.target.position.set(0, 0.6, 0);
  scene.add(key, key.target);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ color: '#0b1d3a', opacity: 0.24 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true });
  const composer = new EffectComposer(renderer, target);
  const ao = new GTAOPass(scene, camera, 1, 1);
  ao.updateGtaoMaterial({ radius: 0.09, distanceExponent: 1.4, thickness: 1, scale: 1.15, samples: 16 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 16 });
  const see = { hidden: [floor] };
  const shade = ao.render.bind(ao);
  ao.render = (...args) => { // contact shading belongs to the solid robot only
    see.hidden.forEach((o) => { o.visible = false; });
    shade(...args);
    see.hidden.forEach((o) => { o.visible = true; });
  };
  composer.addPass(new RenderPass(scene, camera, null, null, 0));
  composer.addPass(ao);
  // The page shows through the canvas, so tone and encode the colour without its alpha.
  composer.addPass(new ShaderPass(new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, toneMappingExposure: { value: 1 } },
    toneMapped: false,
    blending: THREE.NoBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      #include <tonemapping_pars_fragment>
      void main(){
        vec4 c = texture2D(tDiffuse, vUv);
        vec3 rgb = c.a > 0. ? c.rgb / c.a : vec3(0.);
        rgb = sRGBTransferOETF(vec4(NeutralToneMapping(rgb), 1.)).rgb;
        gl_FragColor = vec4(rgb * c.a, c.a);
      }`,
  })));

  const size = { w: 1, h: 1 };
  const resize = (w = size.w, h = size.h) => {
    Object.assign(size, { w, h });
    const dpr = Math.min(devicePixelRatio, [2, 1.5, 1.5, 1][tier]);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    camera.aspect = w / h;
    ao.enabled = tier < 2;
  };
  // Step the quality down until the page keeps up with the screen.
  const times = [];
  const watch = (dt) => {
    times.push(dt);
    if (times.length < 40) return;
    const slow = times.sort((a, b) => a - b)[20] > 1 / 38;
    times.length = 0;
    if (slow && tier < 3) { tier += 1; resize(); onTier(tier); }
  };
  return { renderer, scene, camera, key, see, size, resize, watch, render: () => composer.render() };
}
