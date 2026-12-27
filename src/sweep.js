import * as THREE from 'three';

const offLimb = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc };
const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, ...offLimb });
const ghostMaterial = () => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  ...offLimb,
  uniforms: { uAlpha: { value: 0 } },
  vertexShader: `varying vec3 vN; varying vec3 vV;
    void main(){ vec4 p = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix*p; }`,
  fragmentShader: `uniform float uAlpha; varying vec3 vN; varying vec3 vV;
    void main(){
      float rim = pow(1. - abs(dot(normalize(vN), normalize(vV))), 1.8);
      float lit = .5 + .5 * dot(normalize(vN), normalize(vec3(-.4,.8,.5)));
      gl_FragColor = vec4(vec3(1.), min(1., uAlpha * (.28 + .4 * lit + 1.5 * rim)));
    }`,
});
const ease = (t) => 1 - (1 - t) ** 4;

// The limb drawn at every step between its two hard stops, like a chronophotograph.
export function makeSweep(joint, { color, r: radius, side, ref, ghosts: count, soft, wide }) {
  const group = new THREE.Group();
  group.userData.sweep = true;
  const span = joint.max - joint.min;
  const links = [];
  const ghosts = Array.from({ length: count }, (_, i) => {
    const paint = ghostMaterial();
    const copy = (node) => {
      const twin = new THREE.Group();
      twin.position.copy(node.userData.rest ?? node.position);
      twin.quaternion.copy(node.quaternion);
      for (const g of node.userData.ghosts ?? []) {
        const mask = new THREE.Mesh(g.geometry, depthOnly), skin = new THREE.Mesh(g.geometry, paint);
        mask.position.copy(g.position);
        mask.quaternion.copy(g.quaternion);
        mask.renderOrder = 10 + i * 2;
        skin.renderOrder = 11 + i * 2;
        mask.add(skin);
        twin.add(mask);
      }
      if (node.userData.joint && node !== joint.body) links.push([twin, node]);
      for (const c of node.children) if (!c.isMesh && !c.userData.sweep) twin.add(copy(c));
      return twin;
    };
    const limb = copy(joint.body);
    group.add(limb);
    return { limb, paint, stop: joint.min + (span * i) / (count - 1) };
  });

  // Protractor in the plane of the joint.
  const dial = new THREE.Group();
  dial.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), joint.axis);
  dial.position.copy(joint.axis).multiplyScalar(side);
  const zero = new THREE.Vector3(...ref).applyQuaternion(dial.quaternion.clone().invert());
  const offset = Math.atan2(zero.y, zero.x);
  const ink = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true });
  const under = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, depthTest: false }); // the dial seen through the body
  const band = (r0, r1, a, b, n = 1) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, n, 1, offset + a, b - a), ink);
    m.renderOrder = 60;
    const x = new THREE.Mesh(m.geometry, under);
    x.renderOrder = 59;
    m.add(x);
    return m;
  };
  const k = Math.min(1.35, radius / 0.235);
  const ticks = [];
  const tick = (a, m) => { ticks.push({ a, m }); dial.add(m); };
  const step = THREE.MathUtils.degToRad(5);
  for (let a = Math.ceil(joint.min / step) * step; a <= joint.max + 1e-4; a += step) {
    const major = Math.round(THREE.MathUtils.radToDeg(a)) % 30 === 0;
    tick(a, band(radius, radius + (major ? 0.022 : 0.01) * k, a - 0.0045, a + 0.0045));
  }
  for (const a of [joint.min, joint.max]) tick(a, band(radius - 0.02 * k, radius + 0.03 * k, a - 0.008, a + 0.008));
  let rail = null, fill = null;
  const knob = new THREE.Mesh(new THREE.CircleGeometry(0.017 * k, 48), ink);
  knob.renderOrder = 61;
  dial.add(knob);
  group.add(dial);
  joint.mount.add(group);

  const at = (a, r) => new THREE.Vector3(Math.cos(offset + a) * r, Math.sin(offset + a) * r, 0.001);
  const redraw = (old, ...args) => { if (old) { old.geometry.dispose(); old.removeFromParent(); } const m = band(...args); dial.add(m); return m; };
  const home = joint.angle;
  let open = 0, gone = 0, clock = 0;

  const update = (dt, still) => {
    clock += dt;
    open = still ? 1 : Math.min(1, open + dt / 1.1);
    const o = ease(open);
    for (const [twin, node] of links) twin.quaternion.copy(node.quaternion);
    ghosts.forEach((g, i) => {
      const a = home + (g.stop - home) * o;
      g.limb.quaternion.setFromAxisAngle(joint.axis, a);
      const near = Math.abs(a - joint.angle) / span;
      const wave = still ? 0 : 0.16 * Math.max(0, Math.cos(clock * 1.1 - i * 0.75)) ** 6; // slow pulse along the fan
      const alpha = near < 0.03 ? 0 : (0.3 + 0.34 * Math.min(1, near * 1.6) + wave) * soft * Math.min(1, (near - 0.03) * 14) * o * (1 - gone);
      g.paint.uniforms.uAlpha.value = alpha;
      g.limb.visible = alpha > 0.004;
    });
    const lo = home + (joint.min - home) * o, hi = home + (joint.max - home) * o;
    if (open < 1 || !rail) rail = redraw(rail, radius - 0.0016 * k * wide, radius + 0.0016 * k * wide, lo, hi, 160);
    for (const t of ticks) t.m.visible = t.a >= lo - 1e-3 && t.a <= hi + 1e-3;
    fill = redraw(fill, radius - 0.005 * k * wide, radius + 0.005 * k * wide, Math.min(0, joint.angle), Math.max(0, joint.angle), 90);
    knob.position.copy(at(joint.angle, radius));
    knob.position.z = 0.002;
    ink.opacity = Math.min(1, o * 2) * (1 - gone);
    under.opacity = ink.opacity * 0.28;
  };
  const fade = (dt) => { gone = Math.min(1, gone + dt / 0.22); return gone >= 1; };
  const point = (a, r) => { dial.updateWorldMatrix(true, false); return dial.localToWorld(at(a, r)); };

  // Angle under the pointer, or null when the dial is seen edge on.
  const plane = new THREE.Plane(), normal = new THREE.Vector3(), centre = new THREE.Vector3(), hit = new THREE.Vector3();
  const angleAt = (ray, near) => {
    dial.updateWorldMatrix(true, false);
    normal.setFromMatrixColumn(dial.matrixWorld, 2).normalize();
    if (Math.abs(normal.dot(ray.direction)) < 0.12) return null;
    dial.getWorldPosition(centre);
    if (!ray.intersectPlane(plane.setFromNormalAndCoplanarPoint(normal, centre), hit)) return null;
    dial.worldToLocal(hit);
    let a = Math.atan2(hit.y, hit.x) - offset;
    while (a - near > Math.PI) a -= Math.PI * 2;
    while (a - near < -Math.PI) a += Math.PI * 2;
    return a;
  };
  const dispose = () => {
    group.removeFromParent();
    ghosts.forEach((g) => g.paint.dispose());
    dial.traverse((o) => o.geometry?.dispose());
    ink.dispose();
    under.dispose();
  };
  return { joint, group, radius, scale: k, update, fade, point, angleAt, dispose };
}
