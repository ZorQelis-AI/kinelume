// The name of the film, taken out of the fire: white heat, then red, then glaze with gold where it had cracked.
import * as THREE from 'three';
import { typeface } from 'kinelume/kiln';
import { defineWorld, particles, studio, type View } from 'kinelume/world';
import { breath, mix, plus, ramp, smooth } from '../look/actor';
import { clay } from '../look/clay';

export default defineWorld(async (ctx) => {
  const { root, scene } = ctx, font = await typeface('fonts/EBGaramond-Medium.ttf');
  scene.background = new THREE.Color('#040303');
  await ctx.environment(studio([
    { size: [9, 1.2], intensity: 5, position: [-2, 6, 4], color: '#fff0dc' }, { size: [2, 6], intensity: 2.2, position: [8, 2, 3], color: '#ffb27c' }, { size: [3, 6], intensity: 1.0, position: [-9, 1, 4], color: '#9db8dc' },
  ], { ambient: '#050404' }), { intensity: 1 });
  const { material, state } = clay({ glazed: true }), word = font.outline('TWICE FIRED', { size: 0.62, spacing: 0.055 }), { min, max } = word.bounds;
  const letters = new THREE.Mesh(word.extrude(0.13, { bevel: 0.022, bevelSegments: 4 }).refine(0.05).move(-(min[0] + max[0]) / 2, 0, 0).geometry, material);
  letters.castShadow = letters.receiveShadow = true;
  root.add(letters);
  const key = new THREE.DirectionalLight('#ffe6c8', 1.8), glow = new THREE.PointLight('#ff8a3a', 0, 9, 1.5); key.position.set(-3, 5, 5); glow.position.set(0, -0.3, 1.2); root.add(key, glow);
  root.add(particles(ctx, {
    count: 90, seed: 8, shape: 'spark', uniforms: { uHeat: state.heat },
    motion: `uniform float uHeat; void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) { float life = 2.0 + a.x * 2.0, k = fract((t + b.x * 7.0) / life); angle = 0.0; p = vec3((a.y - 0.5) * 4.4, k * (0.8 + a.z), (a.w - 0.5) * 0.7) + kCurl(vec3(a.y * 5.0, k * 1.6, b.z * 4.0)) * 0.22 * k; size = (0.003 + 0.004 * b.w) * (1.0 - k) * smoothstep(0.1, 0.7, uHeat); color = vec4(vec3(8.0, 2.4, 0.42) * (1.1 - k), 1.0); }`,
  }));
  return {
    update(t) { state.heat.value = ramp(t, [0.1, 0], [0.9, 1.7], [1.6, 1.55], [4.2, 0]); glow.intensity = 0.8 * state.heat.value; key.intensity = 0.4 + 6.5 * smooth(1.8, 4.6, t); },
    camera(t): View { return { position: plus([mix(-0.32, 0.2, smooth(-1, 9, t)), 0.12, mix(5.3, 4.9, smooth(-1, 9, t))], breath(t, 0.004)), target: [0, 0.12, 0], fov: 32, aperture: 0.012, focus: 4.95 }; },
    look: (t) => ({ exposure: ramp(t, [1, 0], [4.4, 0.55]) }),
  };
});
