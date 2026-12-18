// The spark becomes light: a filament heats up from red to white inside blown glass.
import * as THREE from 'three';
import { curve, defineWorld, evaluate, keys, particles, studio } from 'kinelume/world';
import { glassy, metals, shelf } from './parts';
import { machine } from '../assets/machine';

/** Colour of something glowing hot, 0 (barely red) to 1 (white). */
export const ember = (k: number) => new THREE.Color(1, 0.05 + 0.66 * k ** 1.5, 0.006 + 0.42 * k ** 3);

export default defineWorld(async (ctx) => {
  const { root, scene } = ctx;
  scene.background = new THREE.Color('#020203');
  await ctx.environment(studio([
    { size: [1.1, 7], intensity: 9, position: [-6, 2, 2.5], color: '#a9c4ff' },
    { size: [0.5, 6], intensity: 11, position: [5.5, 1, 3.5], color: '#ffd2a0' },
    { size: [5, 1], intensity: 3, position: [0, 6, -2], color: '#ffffff' },
  ], { ambient: '#030304' }), { intensity: 0.4 });
  const shine = metals();
  const glass = glassy();
  const wire = new THREE.MeshStandardMaterial({ color: '#1b0f08', roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 1 });
  const part = shelf(await machine(), { ...shine, glass, filament: wire });

  const bulb = new THREE.Group();
  for (const name of ['bulb_glass', 'bulb_base', 'bulb_stem', 'bulb_wires', 'bulb_filament']) bulb.add(part(name));
  bulb.rotation.x = -Math.PI / 2;
  root.add(bulb);
  const holder = part('socket');
  holder.rotation.x = -Math.PI / 2;
  holder.position.y = -0.94;
  holder.scale.setScalar(0.86);
  root.add(holder);

  // The machine waits behind, out of focus.
  const behind: [string, number, number, number, number, number][] = [
    ['gear48', -3.4, 1.5, -4.2, 1, 0.16], ['gear36', 0.55, 2.95, -4.5, 1, -0.213], ['gear24', -0.1, -0.6, -4.1, 1, -0.32],
    ['gear72', 4.9, -0.6, -5.2, 1, 0.107], ['gear18', 2.2, 1.35, -3.4, 1, 0.43], ['reel', -5.6, -2.2, -5.4, 1.1, 0.2], ['gear12', -1.9, -1.3, -2.6, 1, 0.64],
  ];
  const wheels = behind.map(([name, x, y, z, size, speed]) => {
    const p = part(name);
    p.position.set(x, y, z);
    p.scale.setScalar(size);
    root.add(p);
    return { p, speed };
  });

  const light = new THREE.PointLight('#ffb066', 0, 30, 1.8);
  light.position.set(0, 0.82, 0);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.camera.near = 0.12;
  light.shadow.bias = -0.003;
  ctx.soften(light, 0.12);
  root.add(light);

  const uHeat = { value: 0 };
  const halo = particles(ctx, {
    count: 26, seed: 4, shape: 'glow', uniforms: { uHeat },
    motion: /* glsl */ `
      uniform float uHeat;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float x = (a.x - 0.5) * 0.58; p = vec3(x, 0.76 + 0.1 * cos(x * 5.2), 0.0); angle = 0.0;
        size = 0.05 + 0.1 * uHeat; color = vec4(mix(vec3(1.0, 0.2, 0.03), vec3(1.0, 0.68, 0.34), uHeat) * 1.6 * uHeat * uHeat, 1.0);
      }`,
  });
  const dust = particles(ctx, {
    count: 700, seed: 12, shape: 'glow', uniforms: { uHeat },
    motion: /* glsl */ `
      uniform float uHeat;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        p = (a.xyz - 0.5) * vec3(8.0, 5.0, 7.0) + vec3(0.0, 0.8, 0.4) + 0.2 * vec3(sin(t * 0.4 + b.x * 6.28), sin(t * 0.31 + b.y * 6.28) + t * 0.12, cos(t * 0.36 + b.z * 6.28));
        vec3 d = p - vec3(0.0, 0.8, 0.0); float r = dot(d, d);
        size = 0.006 + 0.007 * b.w; angle = 0.0; color = vec4(vec3(1.0, 0.72, 0.42) * 9.0 * uHeat / (0.5 + r), smoothstep(0.6, 0.9, r));
      }`,
  });
  // The spark arrives through the socket.
  const jolt = particles(ctx, {
    count: 420, seed: 7, shape: 'spark',
    motion: /* glsl */ `
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float age = t - 0.03 * a.w, life = 0.3 + 0.7 * b.x * b.x, k = 1.0 - age / life; float w = a.x * 6.2832;
        vec3 v = vec3(cos(w), 0.5 + a.y * 0.9, sin(w)) * (0.6 + 3.4 * b.y * b.y);
        p = vec3(cos(w) * 0.34, -0.72, sin(w) * 0.34) + v * (1.0 - exp(-3.0 * age)) / 3.0; p.y -= 2.2 * age * age;
        size = 0.005 + 0.007 * b.z; angle = 0.0; color = vec4(mix(vec3(1.0, 0.2, 0.03), vec3(1.0, 0.8, 0.5), k) * 120.0 * k * k, step(0.0, age) * step(0.0, k));
      }`,
  });
  root.add(halo, dust, jolt);

  // It stutters on the beat before it holds.
  const heat = keys([0, 0], [0.06, 0.5, 'outQuad'], [0.24, 0.08, 'outQuad'], [0.5, 0.1], [0.56, 0.66, 'outQuad'], [0.8, 0.18, 'outQuad'], [1.0, 0.22], [1.12, 0.9, 'outCubic'], [1.5, 0.8, 'inOutQuad'], [2.4, 1, 'inOutCubic']);
  const path = {
    x: curve([-0.1, 0.34], [1.1, 0.12], [2.6, -0.75], [4.1, -1.6]),
    y: curve([-0.1, 0.86], [1.1, 0.95], [2.6, 1.05], [4.1, 1.1]),
    z: curve([-0.1, 1.5], [1.1, 2.0], [2.6, 3.6], [4.1, 5.3]),
    ty: curve([-0.1, 0.8], [1.1, 0.76], [2.6, 0.5], [4.1, 0.4]),
  };
  return {
    update(t) {
      const k = evaluate(heat, t, 0);
      uHeat.value = k;
      wire.emissive.copy(ember(k));
      wire.emissiveIntensity = 0.6 + 46 * k * k;
      light.color.copy(ember(0.35 + 0.65 * k));
      light.intensity = 24 * k * k;
      // The wheels stir once there is light.
      const turn = Math.max(0, t - 1.5);
      for (const { p, speed } of wheels) p.rotation.z = speed * (turn - 0.8 * (1 - Math.exp(-turn / 0.8))) * 2;
    },
    camera(t) {
      const position: [number, number, number] = [evaluate(path.x, t, 0), evaluate(path.y, t, 0), evaluate(path.z, t, 0)];
      const target: [number, number, number] = [0, evaluate(path.ty, t, 0), 0];
      return { position, target, fov: 34, aperture: 0.05, focus: Math.hypot(position[0], position[1] - 0.78, position[2]) - 0.02 };
    },
    look: (t) => ({ exposure: evaluate(keys([0, 1.1], [0.25, 0.1, 'outQuad'], [4, 0]), t, 0), glow: 0.1 + 0.05 * evaluate(heat, t, 0), flare: 0.08, streak: 0.16 }),
  };
});
