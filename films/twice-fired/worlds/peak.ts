// The mountain. `night`: the great fire goes out, and one window is left in the valley. `climb`: the stair in the storm.
// `answer`: his fire, and all the others.
import * as THREE from 'three';
import { type Vec3 } from 'kinelume/kiln';
import { defineWorld, fire, particles, smoke, studio, type View } from 'kinelume/world';
import { actor, breath, clamp, mix, plus, ramp, ramp3, smooth } from '../look/actor';
import { haze, height, house, mountains, PEAKS, RIM, sky, STAIR, stairX, stairY, steps, tower } from '../look/land';
import { LIT } from '../story';

export default defineWorld<{ shot: 'night' | 'climb' | 'answer' }>(async (ctx, { shot }) => {
  const { root, scene } = ctx, climb = shot === 'climb', answer = shot === 'answer', night = shot === 'night';
  scene.background = new THREE.Color('#05070c');
  await ctx.environment(studio([
    { size: [30, 14], intensity: climb ? 0.75 : 0.32, position: [-10, 14, -18], color: '#8fa9d8' }, { size: [40, 40], intensity: climb ? 0.42 : 0.13, position: [0, 30, 0], color: '#6d86b8' },
  ], { ambient: '#05070b' }), { intensity: 1 });
  const air = haze(ctx, climb ? '#28364f' : '#101a2c', climb ? 0.013 : 0.0032);
  mountains(ctx, climb ? { near: 420, far: 120 } : {});
  const heavens = sky(ctx, { stars: climb ? 0 : 1, moon: climb ? [-0.5, 0.5, -0.5] : [-0.66, 0.1, -0.76] });
  heavens.uDawn.value = climb ? 0.10 : 0;

  const moon = new THREE.DirectionalLight('#a8c0f0', climb ? 1.1 : 1.15);
  moon.position.set(-60, climb ? 58 : 62, climb ? 34 : -46); moon.target.position.set(0, 26, climb ? 10 : 0);
  moon.castShadow = true; moon.shadow.mapSize.set(4096, 4096);
  const wide = climb ? 24 : 78; Object.assign(moon.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide, near: 1, far: 260 });
  moon.shadow.bias = -0.0008; moon.shadow.normalBias = climb ? 0.03 : 0.12;
  ctx.soften(moon, 1.2);
  root.add(moon, moon.target);

  // ---- the towers and their fires ----
  const towers = PEAKS.map((p, i) => { const g = tower({ fine: i === 0 }).toObject(), y = height(p.x, p.z) - 0.25; g.position.set(p.x, y, p.z); root.add(g); return { ...p, y: y + RIM }; });
  const fires = towers.filter((_, i) => i === 0 || answer).map((p, i) => {
    const flame = fire(ctx, { size: [7.4, 13, 7.4], at: [p.x, p.y - 0.9, p.z], steps: i ? 14 : 26, wild: 1, bright: i ? 1.2 : 0.34, colors: ['#ffcf8c', '#ff7d1c', '#a81803'], rise: 9, scale: 2.1, seed: i }), light = new THREE.PointLight('#ff8432', 0, 95, 1.6);
    light.position.set(p.x, p.y + 4, p.z);
    if (!i) { light.castShadow = true; light.shadow.mapSize.set(1024, 1024); light.shadow.camera.near = 3.4; light.shadow.bias = -0.0015; light.shadow.normalBias = 0.03; ctx.soften(light, 0.7); }
    root.add(flame);
    if (i < 4) root.add(light);
    return { flame, light, i };
  });
  const uGlow = { value: new Float32Array(8) };
  root.add(particles(ctx, {
    count: 8, shape: 'glow', uniforms: { uGlow, uAt: { value: towers.map((p) => new THREE.Vector3(p.x, p.y + 3, p.z)) } },
    motion: `uniform float uGlow[8]; uniform vec3 uAt[8];
    void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) { int i = gl_InstanceID; p = uAt[i]; angle = 0.0; size = 13.0 + 0.03 * length(p); color = vec4(vec3(0.13, 0.036, 0.006) * uGlow[i], uGlow[i] > 0.001 ? 1.0 : 0.0); }`,
  }));
  if (!climb) root.add(particles(ctx, {
    count: answer ? 900 : 260, seed: 5, shape: 'spark', uniforms: { uBase: { value: new THREE.Vector3(0, towers[0]!.y, 0) }, uFade: { value: answer ? 1 : 0 } },
    motion: `uniform vec3 uBase; uniform float uFade;
    void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
      float life = 2.4 + a.x * 3.4, born = b.x * 11.0, k = fract((t + born) / life); angle = 0.0;
      float at = t - k * life; // the moment it left the fire
      p = uBase + vec3((a.y - 0.5) * 3.6, k * (9.0 + 16.0 * a.z), (a.w - 0.5) * 3.6) + vec3(4.0, 0.0, 2.0) * k * k * 3.0; p += kCurl(p * 0.16 + vec3(0.0, -t * 0.5, b.z * 4.0)) * 1.7 * k;
      size = (0.035 + 0.05 * b.w) * (1.0 - k) * (uFade > 0.5 ? 1.0 : smoothstep(3.4, 2.6, at)); color = vec4(vec3(8.0, 2.3, 0.4) * (1.1 - k), 1.0);
    }`,
  }));

  // ---- weather ----
  if (!climb) root.add(smoke(ctx, { size: [1500, 17, 1300], at: [0, -9, -300], shape: 'ground', color: '#c4c9d4', light: [-60, 62, -46], glow: '#5a70a0', ambient: '#141d30', density: 0.9, scale: 34, rise: 0, drift: [1.4, 0, 0.5], steps: 22 }));
  const breathOut = smoke(ctx, { size: [9, 26, 9], at: [0, towers[0]!.y - 0.5, 0], shape: 'column', color: '#8b8d96', light: [-60, 62, -46], glow: '#93a2c4', ambient: '#0b0f1a', density: 0.55, scale: 3.1, rise: 2.4, drift: [1.0, 0, 0.4], steps: 18 });
  if (night) root.add(breathOut);

  // The potter's house: one window.
  const home: Vec3 = [-19, height(-19, 84) - 0.15, 84], hearth = new THREE.PointLight('#ff9040', 0, 16, 1.6);
  if (night) {
    const cottage = house().toObject();
    cottage.position.set(...home); cottage.rotation.y = 0.5; cottage.scale.setScalar(0.8); root.add(cottage);
    hearth.position.set(home[0] + 1.3, home[1] + 1.0, home[2] + 1.7); root.add(hearth);
    root.add(smoke(ctx, { size: [2.4, 9, 2.4], at: [home[0] - 0.8, home[1] + 2.8, home[2] + 0.3], shape: 'column', color: '#a9abb4', light: [-60, 62, -46], glow: '#93a2c4', ambient: '#141b2b', density: 0.6, scale: 1.1, rise: 0.9, drift: [0.5, 0, 0.1], steps: 12 }));
  }

  const stair = steps().toObject();
  root.add(stair);
  const him = climb ? await actor(ctx) : null;
  if (climb) {
    const wind = 'vec3 blow = vec3(5.6 + 2.0 * sin(t * 0.7 + p.y * 0.2), -1.5, 1.7);';
    root.add(particles(ctx, {
      count: 5200, seed: 11, shape: 'glow', blend: 'over', soft: 0.15, uniforms: { uEye: { value: new THREE.Vector3(1, 28.5, 17) } },
      motion: `uniform vec3 uEye;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        p = a.xyz * vec3(20.0, 13.0, 22.0); ${wind} p += blow * (0.7 + 0.6 * a.w) * t + (kCurl(p * 0.22 + t * 0.2) * 0.7); p = uEye + mod(p, vec3(20.0, 13.0, 22.0)) - vec3(10.0, 5.0, 14.0);
        size = 0.012 + 0.018 * b.x * b.x; color = vec4(vec3(0.62, 0.72, 0.92), 0.85); angle = 0.0;
      }`,
    }));
    root.add(smoke(ctx, { size: [34, 11, 34], at: [0, 25, 6], shape: 'cloud', color: '#c4c9d4', light: [-60, 74, -46], glow: '#8292b4', ambient: '#26324a', density: 0.2, scale: 5.5, rise: 0, drift: [6.5, 0.2, 1.8], steps: 16 }));
  }

  /** The climb: a step up, a rest, a step up. The right leg is the bad one. */
  const RUN = (21 - 3.6) / 46, PACE = 0.98;
  const climbing = (t: number) => {
    const n = (t + 1.5) / PACE, i = Math.floor(n), k = n - i, first = 12, at = (j: number) => 21 - (first + j) * RUN;
    // Left foot leads, right follows onto the same step.
    const left = i + smooth(0.02, 0.42, k), right = i + smooth(0.5, 0.92, k), z = (j: number) => at(j);
    const y = (from: number, share: number, lift: number) => { const a = stairY(at(from)), b = stairY(at(from + 1)); return mix(a, b, smooth(0, 0.7, share)) + Math.sin(Math.PI * share) * lift; };
    const sl = smooth(0.02, 0.42, k), sr = smooth(0.5, 0.92, k), body = i + smooth(0.12, 0.95, k) * 1;
    return { zl: z(left), yl: y(i, sl, 0.09), zr: z(right), yr: y(i, sr, 0.05), body: at(body), yb: mix(stairY(at(i)), stairY(at(i + 1)), smooth(0.25, 0.95, k)), k, sl, sr };
  };

  return {
    update(t) {
      if (night) {
        // It burns low, breathes in once more, and is gone.
        const left = ramp(t, [0, 0.62], [1.1, 0.5], [1.7, 0.66], [3.1, 0]);
        fires[0]!.flame.setAlive(left); fires[0]!.light.intensity = 210 * left * (0.9 + 0.2 * Math.sin(t * 17) * Math.sin(t * 9.1)); uGlow.value[0] = left * 0.9;
        breathOut.setAlive(smooth(1.2, 4.2, t)); hearth.intensity = 26 * (0.92 + 0.12 * Math.sin(t * 13));
        heavens.uFireglow.value = 0;
      }
      if (answer) {
        for (const { flame, light, i } of fires) { const on = t < LIT[i]! ? 0 : smooth(0, 0.5, t - LIT[i]!) * (1 + 0.7 * Math.exp(-(t - LIT[i]!) * 2.6)); flame.setAlive(Math.min(1, on)); light.intensity = (i ? 520 : 780) * on * (0.94 + 0.1 * Math.sin(t * (13 + i)) * Math.sin(t * 7.7 + i)); uGlow.value[i] = on * (i ? 1.0 : 0.9); }
        heavens.uFireglow.value = 0.12 * smooth(2, 8, t); heavens.uDawn.value = 0.10 * smooth(5, 9, t);
        air.color.set('#101a2c').lerp(new THREE.Color('#2a2030'), smooth(3, 8, t));
      }
      if (him) {
        const c = climbing(t), x = stairX(c.body), slip = Math.exp(-((t - 5.35) ** 2) / 0.05);
        him.state.crack.value = 1; him.state.leak.value = 0.2 + 0.05 * Math.sin(t * 5.1); him.state.ash.value = 0.5;
        him.burn(0.78 + 0.1 * Math.sin(t * 2.3), t);
        const foot = (sx: number, y: number, z: number) => ({ at: [sx, y - c.yb, -(z - c.body)] as Vec3, heel: 0 });
        him.pose({
          at: [x, c.yb, c.body], face: 180, hips: [-0.02 + 0.045 * (c.sl - c.sr), -0.035 - 0.05 * slip, 0.02], lean: [15 + 7 * Math.sin(c.k * Math.PI) + 14 * slip, 0, -5 + 9 * (c.sl - c.sr)],
          left: foot(0.1, c.yl, c.zl), right: foot(-0.1, c.yr, c.zr), spine: [8, 6 * (c.sl - c.sr), 0], head: ramp3(t, [0, [4, 0, 0]], [2.6, [6, -6, 0]], [3.4, [-22, 0, 0]], [5.1, [-22, 0, 0]], [5.5, [10, 0, 0]], [6.6, [-24, 0, 0]]),
          handL: [0.13, 0.42, 0.21], armR: [-26 + 20 * (c.sl - c.sr), 0, -34 - 30 * slip], foreR: [-34, 0, 0],
        });
      }
    },
    camera(t): View {
      if (night) {
        const look = ramp3(t, [3.0, [-4, 39, 0]], [7.4, [-15.5, home[1] + 2.6, 84]]), from = ramp3(t, [-1, [27, 41, 58]], [3.4, [23, 42.5, 55]], [9, [6, home[1] + 11, 124]]);
        return { position: plus(from, breath(t, 0.05)), target: look, fov: ramp(t, [3.2, 30], [8, 22]), aperture: 0, near: 1, far: 1900 };
      }
      if (climb) {
        // It climbs as he does, but evenly.
        const even = 21 - (12 + (t + 1.5) / PACE - 0.3) * RUN, up = mix(STAIR.from[1], STAIR.to[1], clamp((STAIR.from[2] - even) / (STAIR.from[2] - STAIR.to[2]))), p = ramp3(t, [-1, [1.9, 0.85, 2.5]], [9, [1.35, 0.3, 2.3]]), x = stairX(even);
        return { position: plus(plus([x, up, even], p), breath(t * 2.2, 0.018)), target: [x + 0.12, up + mix(0.82, 1.04, smooth(3, 8.5, t)), even - 0.6], fov: ramp(t, [2.5, 38], [8.5, 46]), aperture: 0.012, focus: Math.hypot(p[0], p[2]), near: 0.2, far: 1900 };
      }
      const p = ramp3(t, [-1, [8, 47, 20]], [2.2, [13, 50, 34]], [9, [24, 62, 72]]);
      return { position: plus(p, breath(t, 0.05)), target: ramp3(t, [-1, [0, 45.5, 0]], [2.4, [-3, 43, -14]], [9, [-6, 33, -70]]), fov: 36, aperture: 0, near: 1, far: 1900 };
    },
    look: (t) => ({ exposure: night ? ramp(t, [0, 0.3], [3.4, 0.9]) : climb ? 0.25 : ramp(t, [0, 0.0], [6, 0.35]) }),
  };
});
