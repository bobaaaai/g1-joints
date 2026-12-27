import * as THREE from 'three';

// Baked soft shadow plus fine surface grain, added to the standard materials.
const NOISE = `
  float h3(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
    return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
function dress(material, { grain = 0, scale = 900, brush = 0, blotch = 0 }) {
  material.userData.loose = { value: 0 };
  material.onBeforeCompile = (s) => {
    s.uniforms.uLoose = material.userData.loose;
    s.vertexShader = `attribute vec2 sky; varying vec2 vSky; varying vec3 vAt;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSky = sky; vAt = position;');
    s.fragmentShader = `uniform float uLoose; varying vec2 vSky; varying vec3 vAt;${NOISE}\n${s.fragmentShader}`
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + ${blotch.toFixed(3)} * (n3(vAt * 38.) + .5 * n3(vAt * 140.) - .75) + ${brush.toFixed(3)} * (n3(vAt * vec3(60., 60., 2600.)) - .5), .04, 1.);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float fine = 1. - smoothstep(.25, .9, length(fwidth(vAt)) * ${scale.toFixed(1)}); vec3 q = vAt * ${scale.toFixed(1)};
          float g = n3(q); normal = normalize(normal + ${grain.toFixed(3)} * fine * (vec3(n3(q + 11.3), n3(q + 27.1), g) - .5)); }`)
      .replace('#include <aomap_fragment>', `
        float open = mix(vSky.y, vSky.x, uLoose); float ao = pow(clamp(open * 1.08, 0., 1.), 1.35);
        vec3 lift = mix(vec3(ao), vec3(1.), .25 * diffuseColor.rgb * ao);
        reflectedLight.indirectDiffuse *= lift; reflectedLight.directDiffuse *= mix(.45, 1., ao); reflectedLight.directSpecular *= mix(.25, 1., ao);
        float so = clamp(pow(saturate(dot(geometryNormal, geometryViewDir)) + ao, exp2(-16. * roughnessFactor - 1.)) - 1. + ao, 0., 1.);
        reflectedLight.indirectSpecular *= so;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= so; clearcoatSpecularDirect *= mix(.2, 1., ao);
        #endif`);
  };
  material.customProgramCacheKey = () => `${grain}/${scale}/${brush}/${blotch}`;
  material.userData.look = { grain, scale, brush, blotch };
  return material;
}
const physical = (o) => new THREE.MeshPhysicalMaterial(o);
export const finishes = {
  shell: dress(physical({ color: '#eceef0', roughness: 0.46, clearcoat: 1, clearcoatRoughness: 0.13, ior: 1.5 }), { grain: 0.05, scale: 1100, blotch: 0.05 }),
  dark: dress(physical({ color: '#14161a', roughness: 0.46, clearcoat: 0.55, clearcoatRoughness: 0.26 }), { grain: 0.12, scale: 1300, blotch: 0.1 }),
  alloy: dress(physical({ color: '#a9afb6', roughness: 0.34, metalness: 1 }), { grain: 0.05, scale: 900, brush: 0.3, blotch: 0.08 }),
  grey: dress(physical({ color: '#4d535c', roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.5 }), { grain: 0.14, scale: 1200, blotch: 0.08 }),
  rubber: dress(physical({ color: '#18191c', roughness: 0.78, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color('#5a616c') }), { grain: 0.3, scale: 1000, blotch: 0.1 }),
  glass: physical({ color: '#030406', roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 }),
};
export function own(finish) { const m = finishes[finish].clone(); return finishes[finish].userData.look ? dress(m, finishes[finish].userData.look) : m; }
