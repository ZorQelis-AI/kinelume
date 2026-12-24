// The potter's kiln at night. `born`: he stands in the fire until he has cooled, and steps out. `ember`: her tongs bring him
// the last coal, and he sees for the first time.
import * as THREE from 'three';
import { model, part, random, repeat, standardMaterial, type Vec3 } from 'kinelume/kiln';
import { defineWorld, fire, noiseUniform, particles, studio, surfaceNoiseGLSL, type View } from 'kinelume/world';
import { actor, breath, clamp, mix, plus, ramp, ramp3, smooth } from '../look/actor';
import { coals, jar, kiln, lump, STUFF, tongs } from '../models/things';

export default defineWorld<{ shot: 'born' | 'ember' }>(async (ctx, { shot }) => {
  const { root, scene } = ctx, born = shot === 'born';
  scene.background = new THREE.Color('#030203');
  await ctx.environment(studio([
    { size: [3, 2], intensity: born ? 1.4 : 0.7, position: [0, 1.2, -3], color: '#ff7a30' }, { size: [5, 3], intensity: 0.34, position: [-6, 4, 4], color: '#9fb0d0' }, { size: [4, 4], intensity: 0.1, position: [6, 3, 5], color: '#7d8bb0' },
  ], { ambient: '#040304' }), { intensity: 0.55 });
  root.add(kiln().toObject());

  // The floor of the room, and pots that wait for a fire they will not get.
  const pots = model({
    tall: part(jar('tall', 1.15).move(-1.62, -0.6, 0.62), STUFF.jar), round: part(jar('round', 0.62).move(-0.98, -0.6, 1.02), STUFF.dark), bowl: part(jar('bowl', 0.34).move(1.12, -0.6, 0.98), STUFF.dark), big: part(jar('round', 1.0).move(1.86, -0.6, 0.66), STUFF.jar),
    ground: repeat(part(jar('bowl', 0.24).move(0, 0, 0), STUFF.jar), [{ at: [1.42, -0.6, 1.28] }, { at: [-1.5, -0.6, 1.3], turn: [0, 40, 0] }]),
  }).toObject();
  root.add(pots);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), standardMaterial(STUFF.mortar));
  ground.position.y = -0.6; ground.receiveShadow = true;
  root.add(ground);

  // Coals: black crusts over a heart that breathes.
  const uBed = { value: 1 }, hot = new THREE.MeshStandardMaterial({ color: '#17100d', roughness: 0.95 });
  hot.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uBed, uTime: ctx.uniforms.uTime, uNoise: noiseUniform() });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCoal;').replace('#include <project_vertex>', '#include <project_vertex>\nvCoal = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vCoal; uniform float uBed, uTime; ${surfaceNoiseGLSL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float ash = sFbm(vCoal * 9.0), wave = 0.6 + 0.6 * sNoise(vCoal * 1.7 + vec3(0.0, -uTime * 0.5, uTime * 0.2)), open = smoothstep(0.62, 0.36, ash + (vCoal.y - 0.1) * 0.5);
        totalEmissiveRadiance += (vec3(1.9, 0.30, 0.022) * open * open + vec3(0.10, 0.008, 0.0006)) * wave * uBed;`);
  };
  const bed = model({ coals: repeat(part(lump(), STUFF.soot), born ? coals(420, [0.66, 0.32, 1.0], 3) : coals(160, [0.62, 0.16, 0.9], 3)) }).toObject(() => hot);
  bed.position.set(0, 0.0, -1.55);
  root.add(bed);

  const blaze = fire(ctx, { size: [1.35, 1.7, 1.9], at: [0, 0.05, -1.75], steps: 26, wild: 0.9, bright: born ? 0.24 : 0.12, colors: ['#ffcf8c', '#ff7d1c', '#a81803'], rise: 1.6, scale: 0.36, density: 1.0 });
  root.add(blaze);
  const heart = new THREE.PointLight('#ff7a28', 0, 12, 1.6), front = new THREE.PointLight('#ff8a3c', 0, 9, 1.7);
  heart.position.set(0.05, 0.75, -1.35); front.position.set(-0.32, 0.38, -0.72);
  heart.castShadow = true; heart.shadow.mapSize.set(1024, 1024); heart.shadow.bias = -0.003; heart.shadow.normalBias = 0.02;
  ctx.soften(heart, 0.16);
  root.add(heart, front);
  const moon = new THREE.SpotLight('#a9bbe0', born ? 26 : 30, 14, 0.5, 0.8, 1.5);
  moon.position.set(-4.2, 3.6, 3.8); moon.target.position.set(0, 0.5, 0); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); moon.shadow.bias = -0.0006;
  ctx.soften(moon, 0.12);
  root.add(moon, moon.target);

  root.add(particles(ctx, {
    count: born ? 260 : 120, seed: 7, shape: 'spark', soft: 0.03,
    motion: `void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
      float life = 1.4 + a.x * 2.2, k = fract((t + b.x * 9.0) / life); angle = 0.0;
      p = vec3((a.y - 0.5) * 1.1, 0.1 + k * (1.1 + a.z * 0.9), -1.9 + a.w * 1.5 + k * k * (1.0 + b.y * 2.2));
      p += (kCurl(vec3(p.x * 1.3, p.y * 1.1 - t * 0.5, p.z + b.z * 3.0))) * 0.10 * k;
      size = (0.0035 + 0.006 * b.w) * smoothstep(0.0, 0.05, k) * (1.0 - k); color = vec4(vec3(9.0, 2.6, 0.45) * (1.2 - k), 1.0);
    }`,
  }));

  const him = await actor(ctx, { flames: !born }), tool = tongs().toObject(), carried = new THREE.Mesh(him.root.getObjectByName('ember') ? ((him.root.getObjectByName('ember') as THREE.Mesh).geometry) : undefined, new THREE.MeshStandardMaterial({ color: '#1a0a05', emissive: '#ff6a18', emissiveIntensity: 8 }));
  const own = him.root.getObjectByName('ember')!, glow = new THREE.PointLight('#ff8a3a', 0, 5, 1.7);
  glow.castShadow = true; glow.shadow.mapSize.set(512, 512); glow.shadow.camera.near = 0.03; glow.shadow.bias = -0.003;
  ctx.soften(glow, 0.03);
  if (!born) root.add(tool, carried, glow);
  const rng = random(3), beat = Array.from({ length: 64 }, () => rng());
  const flicker = (t: number) => { const x = Math.max(0, t + 5) * 9, i = Math.floor(x), k = x - i, s = k * k * (3 - 2 * k); return 0.86 + 0.28 * mix(beat[i % 64]!, beat[(i + 1) % 64]!, s); };

  /** When she lets go of the ember. */
  const GIVEN = 2.15;
  return {
    update(t) {
      const f = flicker(t);
      if (born) {
        const fall = smooth(4.6, 8.5, t);
        blaze.setAlive(1 - 0.35 * fall); uBed.value = f * (1 - 0.3 * fall);
        heart.intensity = 8.5 * f * (1 - 0.35 * fall); front.intensity = 0.9 * f;
        him.state.heat.value = ramp(t, [0, 1.45], [2.6, 0.95], [6.4, 0.0]);
        him.burn(0, t);
        own.visible = false;
        // Three steps, the first ones he has ever taken.
        const steps = [[3.7, 4.5, 'R', 0.2], [4.75, 5.6, 'L', 0.42], [5.85, 6.7, 'R', 0.6], [6.75, 7.4, 'L', 0.6]] as const, place = { L: 0, R: 0 }, up = { L: 0, R: 0 }, heel = { L: 0, R: 0 };
        for (const [a, b, s, to] of steps) { const k = smooth(a, b, t), before = place[s]; if (t > a) { place[s] = mix(before, to, k); up[s] = Math.sin(Math.PI * clamp((t - a) / (b - a))) * 0.055; heel[s] = Math.sin(Math.PI * clamp((t - a) / (b - a))) * 16; } }
        const z = (place.L + place.R) / 2, sway = up.L * 0.75 - up.R * 0.75, awake = smooth(2.5, 3.3, t);
        him.pose({
          at: [0, 0.0, -1.0], hips: [-sway, -0.012 - 0.01 * awake, z], lean: [3 * awake, 0, sway * 90],
          left: { at: [0.1, up.L, place.L], heel: heel.L }, right: { at: [-0.1, up.R, place.R], heel: heel.R },
          spine: [ramp(t, [2.3, 9], [3.2, -2], [7.4, 0]), 0, -sway * 60], head: ramp3(t, [2.2, [26, 0, 0]], [3.3, [-4, 0, 0]], [4.0, [2, 10, 3]], [5.2, [6, -8, -2]], [7.2, [0, 0, 0]], [8.4, [-9, 0, 0]]),
          armL: [0, 0, 7 + sway * 130 + 6 * Math.sin(t * 2.1) * awake], armR: [0, 0, -7 + sway * 130 - 6 * Math.sin(t * 2.3) * awake], foreL: [-14 * awake, 0, 0], foreR: [-14 * awake, 0, 0],
        });
      } else {
        uBed.value = 0.55 * f; heart.intensity = 2.6 * f; front.intensity = 0.22 * f;
        const lit = smooth(GIVEN - 0.05, GIVEN + 0.9, t), catches = lit * (1 + 0.8 * Math.exp(-((t - GIVEN - 0.55) ** 2) / 0.03));
        him.burn(catches, t); own.visible = t >= GIVEN;
        him.state.heat.value = 0;
        him.pose({
          at: [0, 0, -0.36], hips: [0, -0.008 + 0.004 * Math.sin(t * 1.9), 0],
          spine: [ramp(t, [0.4, 0], [1.8, -4], [2.5, -4], [3.4, 1]), 0, 0], head: ramp3(t, [0, [-6, 0, 0]], [0.5, [-6, -10, 0]], [1.5, [22, -4, 0]], [3.0, [27, 0, 2]], [3.7, [16, 0, 0]], [4.7, [-15, 5, -3]], [6, [-19, 6, -3]]),
          armL: [0, 0, 9], armR: [0, 0, -9],
          handL: t > 2.6 ? ramp3(t, [2.7, [0.25, 0.32, 0.05]], [3.6, [0.112, 0.44, 0.2]], [6, [0.108, 0.445, 0.2]]) : undefined, foreL: [-8, 0, 0], foreR: [-8, 0, 0],
        });
        // The tongs come in from her side, let go, and leave.
        const at = ramp3(t, [-0.2, [0.42, 0.62, 1.0]], [1.75, [0.0, 0.40, -0.335]], [GIVEN, [0.0, 0.386, -0.348]]), away = smooth(GIVEN + 0.1, GIVEN + 1.2, t), hand: Vec3 = plus(at, [away * 0.34, away * 0.22, away * 1.25]);
        tool.position.set(...plus(t < GIVEN ? at : hand, breath(t * 3, 0.0016)));
        tool.rotation.set(-0.16 - 0.1 * away, 0.34 + 0.15 * away, 0.05, 'YXZ');
        carried.visible = t < GIVEN; carried.position.set(tool.position.x - 0, tool.position.y - 0.386, tool.position.z - 0.012);
        glow.position.copy(tool.position).add(new THREE.Vector3(0, 0.03, 0.02)); glow.intensity = t < GIVEN ? 0.55 * f : 0;
      }
    },
    camera(t): View {
      if (born) {
        const p = ramp3(t, [-1, [0.62, 0.36, 3.5]], [9, [0.16, 0.6, 1.72]]);
        return { position: plus(p, breath(t, 0.006)), target: [0, mix(0.66, 0.62, smooth(0, 8, t)), ramp(t, [3, -1.0], [8, -0.45])], fov: 32, aperture: 0.018, focus: Math.abs(p[2] - ramp(t, [3, -0.9], [7.2, -0.28])) };
      }
      const p = ramp3(t, [-1, [-0.5, 0.7, 1.42]], [6.5, [-0.16, 0.6, 1.3]]);
      return { position: plus(p, breath(t, 0.003)), target: [0.0, ramp(t, [1.8, 0.6], [4.4, 0.68]), -0.3], fov: 31, aperture: 0.0102, focus: ramp(t, [0, 1.72], [1.6, 1.66], [3.4, 1.56], [6, 1.53]) };
    },
    look: (t) => ({ exposure: born ? ramp(t, [0, -0.1], [6, 0.35]) : 0.35 }),
  };
});
