// The bowl on top of the tower. `arrive`: over the rim, into cold ash, and nobody there. `sit`: what he does then.
// `morning`: what is left in the ash when the fire has burnt down.
import * as THREE from 'three';
import { finish, form, model, part, random, repeat, ring, scatter, standardMaterial, type Vec3 } from 'kinelume/kiln';
import { defineWorld, fire, noiseGLSL, particles, smoke, studio, type View } from 'kinelume/world';
import { actor, breath, clamp, mix, plus, ramp, ramp3, smooth, type Pose } from '../look/actor';
import { haze, sky } from '../look/land';
import { lump } from '../models/things';

/** When the fire takes. */
export const TAKES = 5.6;
const SEAT: Vec3 = [0, 0.05, 0];
const ashAt = (x: number, z: number) => { const r = Math.hypot(x, z); return 0.05 + 0.10 * smooth(1.0, 3.2, r) - 0.03 * smooth(0.45, 0, r); };
/** Knees drawn up, arms round them, as anyone sits who has come a long way. */
const seated = (rest: number): Pose => ({
  at: SEAT, hips: [0, -0.226, -0.05], lean: [-10, 0, 0], spine: [15 + 5 * rest, 0, 0], head: [4 + 16 * rest, 0, 0], left: { at: [0.088, 0, 0.27] }, right: { at: [-0.088, 0, 0.27] }, knees: [0.1, 1, 0.35], elbows: [1, 0.05, 0.1],
  handL: [0.045, 0.215, 0.315], handR: [-0.045, 0.2, 0.32],
});

export default defineWorld<{ shot: 'arrive' | 'sit' | 'morning' }>(async (ctx, { shot }) => {
  const { root, scene } = ctx, arrive = shot === 'arrive', sit = shot === 'sit', dawn = shot === 'morning';
  scene.background = new THREE.Color('#05070c');
  await ctx.environment(studio(dawn ? [
    { size: [14, 7], intensity: 2.6, position: [7, 3, -14], color: '#ffc08a' }, { size: [30, 30], intensity: 0.75, position: [0, 20, 0], color: '#a9bfe0' }, { size: [8, 10], intensity: 0.9, position: [-12, 6, 8], color: '#e8d9cc' }, { size: [2, 5], intensity: 5, position: [4, 5, 7], color: '#fff2e2', target: [0, 0.4, 0] },
  ] : [{ size: [30, 14], intensity: 0.4, position: [-10, 14, -18], color: '#8fa9d8' }, { size: [40, 40], intensity: 0.13, position: [0, 30, 0], color: '#6d86b8' }], { ambient: dawn ? '#2a2c33' : '#05070b' }), { intensity: 1 });
  haze(ctx, dawn ? '#b98f78' : '#101a2c', dawn ? 0.008 : 0.01);
  const heavens = sky(ctx, { stars: 0, moon: [-0.42, 0.34, -0.84] });
  heavens.uDawn.value = dawn ? 1 : 0.02;

  // ---- the bowl ----
  const warm = dawn ? { color: '#8b827c', amount: 0.4 } : { color: '#c9d4e6', amount: 0.4 }, rng = random(12);
  const block = finish.surface('slate', { name: 'block', color: dawn ? '#5a5250' : '#54545a', second: '#2f2c2e', scale: 0.35, edges: [0.5, 0.05], cover: { ...warm, rough: 0.9 } });
  const courses = [[3.35, 0.10, 30, 0.42], [3.62, 0.50, 32, 0.44], [3.86, 0.92, 34, 0.44]] as const;
  const wall = model(Object.fromEntries(courses.map(([r, y, n, h], k) => [`course${k}`, repeat(part(form.box((2 * Math.PI * r) / n - 0.035, h - 0.02, 0.6).refine(0.12).displace({ amount: 0.018, scale: 0.25, seed: k }).rotate(0, 90, 0), block, { smooth: 40 }), ring(n, r, { from: k * 5 }).map((p) => ({ ...p, at: [p.at![0], y + (rng() - 0.5) * 0.02, p.at![2]] as Vec3, turn: [0, (p.turn?.[1] ?? 0) + (rng() - 0.5) * 2, 0] as Vec3 })))])));
  const horns = model({ horns: repeat(part(form.cylinder(0.36, 1.7, { top: 0.2, segments: 12 }).bevel(0.05).move(0, 0.8, 0), block), ring(8, 3.95, { from: 22.5 }).map((p) => ({ ...p, at: [p.at![0], 1.05, p.at![2]] as Vec3 }))) });
  root.add(wall.toObject(), horns.toObject());
  const bed = form.grid(7.4, 7.4, { cells: 260, height: (x, z) => ashAt(x, z) }).displace({ amount: 0.05, scale: 0.5, seed: 3, along: 'y', octaves: 4 }), ash = standardMaterial(finish.surface('sand', { color: dawn ? '#8f8781' : '#5b5a5e', second: dawn ? '#5a5350' : '#35343a', scale: 0.05, bump: 0.5, amount: 0.6 })), floor = new THREE.Mesh(bed.geometry, ash);
  floor.receiveShadow = floor.castShadow = true; root.add(floor);
  const uHot = { value: 0 }, char = new THREE.MeshStandardMaterial({ color: dawn ? '#2b2624' : '#121112', roughness: 0.95 });
  char.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uHot });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCoal;').replace('#include <project_vertex>', '#include <project_vertex>\nvCoal = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vCoal; uniform float uHot; ${noiseGLSL}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      // The heat runs outwards from where he sits.
      float reach_ = smoothstep(uHot * 3.6, uHot * 3.6 - 0.9, length(vCoal.xz)) * step(0.001, uHot), open = smoothstep(0.62, 0.35, kNoise(vCoal * 9.0));
      totalEmissiveRadiance += (vec3(2.4, 0.42, 0.03) * open + vec3(0.30, 0.03, 0.002)) * reach_;`);
  };
  const coalAt = scatter(bed, { count: dawn ? 150 : 260, seed: 4, scale: [0.35, 1.25], align: 0.4, sink: 0.02, keep: (p: Vec3) => { const r = Math.hypot(p[0], p[2]); return r > 0.62 && r < 3.0; } });
  root.add(model({ coals: repeat(part(lump(), finish.matte('#121112')), coalAt) }).toObject(() => char));
  const beams = scatter(bed, { count: 9, seed: 9, keep: (p: Vec3) => { const r = Math.hypot(p[0], p[2]); return r > 1.2 && r < 2.6 && p[2] < 1; } });
  root.add(model({ wood: repeat(part(form.cylinder(0.09, 1.7, { top: 0.06, segments: 14 }).refine(0.1).displace({ amount: 0.03, scale: 0.16, seed: 6 }).rotate(74, 0, 0).move(0, 0.16, 0), finish.matte('#121112')), beams) }).toObject(() => char));

  // ---- light ----
  const moon = new THREE.DirectionalLight(dawn ? '#ffb27c' : '#a8c0f0', dawn ? 4.2 : 1.5);
  moon.position.set(...(dawn ? [17, 7.5, -26] : [-16, 15, -17]) as Vec3); moon.castShadow = true; moon.shadow.mapSize.set(4096, 4096); Object.assign(moon.shadow.camera, { left: -6, right: 6, top: 5, bottom: -5, near: 1, far: 70 }); moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.01;
  ctx.soften(moon, dawn ? 0.55 : 0.5);
  root.add(moon);
  if (dawn) { const fill = new THREE.DirectionalLight('#b9c9e6', 0.9); fill.position.set(-6, 5, 7); root.add(fill); }
  const blast = new THREE.PointLight('#ff9440', 0, 60, 1.4); blast.position.set(0, 1.1, 0.1); root.add(blast);

  const flames = fire(ctx, { size: [3.7, 8.2, 3.7], at: [0, -0.15, -0.1], steps: 26, wild: 1, bright: 0.36, colors: ['#ffbe6a', '#ff6d14', '#8f1002'], rise: 6.0, scale: 0.62, density: 0.5, seed: 2 });
  if (sit) root.add(flames);
  if (dawn) root.add(smoke(ctx, { size: [2.6, 4.4, 2.6], at: [-1.7, 0.1, -1.2], shape: 'column', color: '#d8d2cc', light: [17, 7.5, -26], glow: '#e8a57c', ambient: '#4d4a50', density: 0.42, scale: 0.75, rise: 0.5, drift: [0.22, 0, 0.05], steps: 16 }));
  const uTook = { value: -1 };
  root.add(particles(ctx, dawn ? {
    count: 420, seed: 5, shape: 'glow', blend: 'over', soft: 0.03,
    motion: `void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) { p = a.xyz * vec3(5.0, 3.0, 5.0); p += vec3(0.10, -0.13, 0.03) * (0.5 + a.w) * t + kCurl(p * 0.6 + t * 0.06) * 0.25; p = mod(p, vec3(5.0, 3.0, 5.0)) - vec3(2.5, 0.0, 2.5); size = 0.004 + 0.008 * b.x * b.x; color = vec4(vec3(1.0, 0.82, 0.66) * (0.5 + 0.6 * b.y), 0.75); angle = 0.0; }`,
  } : {
    count: sit ? 2600 : 500, seed: 6, shape: sit ? 'spark' : 'glow', blend: sit ? 'add' : 'over', soft: 0.03, uniforms: { uTook },
    motion: sit ? `uniform float uTook;
    void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
      float life = 1.0 + a.x * 2.0, late = b.x * 1.6 * step(0.35, b.y), k = (uTook - late) / life; angle = 0.0; float u = a.y * 6.2832, out_ = (0.6 + 3.4 * a.z) * (1.0 - exp(-max(k, 0.0) * life * 1.8)) / 1.8;
      p = vec3(cos(u) * (0.2 + out_), 0.2 + (2.0 + 7.0 * a.w) * max(k, 0.0) * life - 0.7 * k * k, sin(u) * (0.2 + out_)); p += kCurl(p * 0.5 + b.z * 5.0 - t * 0.6) * 0.5 * clamp(k * 3.0, 0.0, 1.0);
      size = k > 0.0 && k < 1.0 ? (0.008 + 0.016 * b.w) * (1.0 - k) : 0.0; color = vec4(vec3(9.0, 2.9, 0.55) * (1.2 - k), 1.0); }`
      : `void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) { p = a.xyz * vec3(9.0, 5.0, 9.0) + vec3(1.6, -0.45, 0.5) * (0.6 + 0.8 * a.w) * t; p += kCurl(p * 0.4 + t * 0.1) * 0.4; p = mod(p, vec3(9.0, 5.0, 9.0)) - vec3(4.5, 0.0, 4.5); size = 0.007 + 0.012 * b.x * b.x; color = vec4(vec3(0.62, 0.72, 0.92), 0.85); angle = 0.0; }`,
  }));

  const him = await actor(ctx, { glazed: dawn, flames: !dawn });
  if (dawn) him.root.getObjectByName('ember')!.visible = false;
  return {
    update(t) {
      if (arrive) {
        // Down from the rim in three tired steps; he stops, and looks for somebody.
        const steps = [[-0.2, 0.7, 'L', -0.62], [0.75, 1.6, 'R', -0.3], [1.65, 2.5, 'L', 0.0], [2.55, 3.2, 'R', 0.0]] as const, place = { L: -1.0, R: -0.95 }, lift = { L: 0, R: 0 };
        for (const [a, b, s, to] of steps) { const k = smooth(a, b, t), before = place[s]; if (t > a) { place[s] = mix(before, to, k); lift[s] = Math.sin(Math.PI * clamp((t - a) / (b - a))) * 0.05; } }
        const z = (place.L + place.R) / 2, y = ashAt(0, z), sway = (lift.L - lift.R) * 0.7;
        him.state.crack.value = 1; him.state.leak.value = 0.2; him.state.ash.value = 0.5; him.burn(0.62 + 0.07 * Math.sin(t * 2.6), t);
        him.pose({ at: [0, y, 0], hips: [-sway, -0.03, z], lean: [10, 0, sway * 90], spine: [7, 0, 0], head: ramp3(t, [1.8, [6, 0, 0]], [2.9, [-12, 34, 0]], [3.7, [-12, 34, 0]], [4.7, [-10, -36, 0]], [5.3, [-10, -36, 0]], [6, [16, 0, 0]]), left: { at: [0.1, lift.L, place.L] }, right: { at: [-0.1, lift.R, place.R] }, handL: [0.12, 0.44, 0.215], armR: [6, 0, -12], foreR: [-20, 0, 0] });
      } else if (sit) {
        const k = smooth(0.1, 1.9, t), a: Pose = { at: SEAT, hips: [0, -0.03, 0], lean: [10, 0, 0], spine: [7, 0, 0], head: [16, 0, 0], left: { at: [0.1, 0, 0] }, right: { at: [-0.1, 0, 0] }, knees: [0, 0, 1], elbows: [0.8, -0.3, -0.6], handL: [0.12, 0.44, 0.215], handR: [-0.24, 0.32, 0.06] };
        const rest = smooth(2.4, 4.2, t), b = seated(rest), v = (p?: Vec3, q?: Vec3): Vec3 => [0, 1, 2].map((i) => mix(p![i]!, q![i]!, k)) as Vec3;
        him.pose({ at: SEAT, hips: v(a.hips, b.hips), lean: plus(v(a.lean, b.lean), [34 * Math.sin(Math.PI * k), 0, 0]), spine: v(a.spine, b.spine), head: v(a.head, b.head), left: { at: v(a.left!.at, b.left!.at) }, right: { at: v(a.right!.at, b.right!.at) }, knees: v(a.knees, b.knees), elbows: v(a.elbows, b.elbows), handL: v(a.handL, b.handL), handR: v(a.handR, b.handR) });
        const heat = smooth(3.1, TAKES, t), on = smooth(TAKES, TAKES + 0.35, t);
        him.state.crack.value = 1; him.state.ash.value = 0.5 * (1 - heat); him.state.leak.value = ramp(t, [0, 0.2], [3.0, 0.16], [TAKES, 1.5], [8, 2.4]); him.state.heat.value = ramp(t, [3.6, 0], [TAKES, 1.1], [7.4, 1.7]);
        him.burn(ramp(t, [2.8, 0.62], [3.4, 0.5], [TAKES, 1.9]), t);
        uHot.value = smooth(TAKES - 0.9, TAKES + 1.0, t); uTook.value = t - TAKES;
        flames.setAlive(ramp(t, [TAKES - 0.05, 0], [TAKES + 0.3, 0.62], [TAKES + 1.3, 1])); blast.intensity = 11 * on * (1 + 2.6 * Math.exp(-(t - TAKES) * 3.2)) * (0.94 + 0.1 * Math.sin(t * 19) * Math.sin(t * 8.3));
      } else {
        const wake = smooth(4.4, 5.4, t);
        him.burn(0, t); him.light.intensity = 0; uHot.value = 0;
        // The hollow behind his eyes comes on by itself.
        const hollow = him.bone('head').children.find((c) => (c as THREE.Mesh).isMesh && ((c as THREE.Mesh).material as THREE.Material).type === 'MeshBasicMaterial') as THREE.Mesh;
        (hollow.material as THREE.MeshBasicMaterial).color.setRGB(1.0, 0.5, 0.16).multiplyScalar(1.5 * wake * (0.94 + 0.06 * Math.sin(t * 3)));
        const b = seated(1), lift = smooth(4.9, 6.5, t), look = smooth(7.4, 8.8, t), hand = smooth(6.2, 7.6, t), hold = hand * (1 - smooth(8.2, 9.8, t));
        him.pose({ ...b, face: 0, spine: [20 - 12 * lift, 0, 0], head: [20 - 27 * lift + 24 * hand * (1 - look), 8 * hand * (1 - look) + 26 * look, 0], handL: [mix(0.045, 0.10, hold), mix(0.215, 0.42, hold), mix(0.315, 0.35, hold)] });
      }
    },
    camera(t): View {
      if (arrive) { const p = ramp3(t, [-1, [1.5, 0.62, 2.5]], [6.5, [1.05, 0.66, 2.15]]); return { position: plus(p, breath(t, 0.007)), target: [-0.05, 0.72, ramp(t, [0, -0.7], [3.2, -0.2])], fov: 35, aperture: 0.0096, focus: Math.hypot(p[0], p[2] - ramp(t, [0, -0.9], [3.2, 0.05])), near: 0.05, far: 1900 }; }
      if (sit) { const p = ramp3(t, [-1, [0.55, 0.5, 1.75]], [TAKES - 0.3, [0.22, 0.46, 1.45]], [TAKES + 0.8, [0.3, 1.25, 2.9]], [9, [0.5, 2.7, 7.4]]); return { position: plus(plus(p, breath(t, 0.005)), t > TAKES ? [0.02 * Math.sin(t * 57) * Math.exp(-(t - TAKES) * 1.6), 0.02 * Math.sin(t * 47) * Math.exp(-(t - TAKES) * 1.6), 0] : [0, 0, 0]), target: ramp3(t, [0, [0, 0.56, 0]], [2, [0, 0.4, 0]], [TAKES, [0, 0.4, 0]], [9, [0, 1.7, 0]]), fov: 34, aperture: 0.0084, focus: p[2] - 0.12, near: 0.05, far: 1900 }; }
      const p = ramp3(t, [-1, [-0.95, 0.7, 2.7]], [12, [-0.26, 0.5, 1.42]]); return { position: plus(p, breath(t, 0.004)), target: ramp3(t, [0, [0.05, 0.42, 0]], [12, [0.02, 0.47, 0]]), fov: 33, aperture: 0.0072, focus: Math.hypot(p[0], p[2] - 0.1), near: 0.05, far: 1900 };
    },
    look: (t) => ({ exposure: arrive ? 0.45 : sit ? ramp(t, [0, 0.45], [TAKES, 0.1], [TAKES + 0.12, 0.3], [TAKES + 0.9, -0.7], [9, -0.6]) : ramp(t, [0, -0.25], [3, 0.05]) }),
  };
});
