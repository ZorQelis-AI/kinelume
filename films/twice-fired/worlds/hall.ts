// The hall under the mountain. `hall`: he walks between the pillars. `fall`: one of them gives way, in a second that lasts
// four. `broke`: what is left of it, and of him. The pieces are worked out once, so the rubble he lies in is the rubble that fell.
import * as THREE from 'three';
import { finish, form, random, standardMaterial, stride, type Vec3 } from 'kinelume/kiln';
import { beam, defineWorld, particles, smoke, sourceTime, studio, tumble, type Speed, type TumbleBody, type View } from 'kinelume/world';
import { actor, breath, clamp, mix, plus, ramp, ramp3, smooth } from '../look/actor';
import { haze } from '../look/land';
import { drum, PILLAR } from '../models/things';

const AISLE = 2.35, GAP = 3.1, HIGH = 6;
/** The pillar that breaks: on his left, a little ahead of him. It bursts at `BREAK` of the shot `fall`, and time with it. */
const BAD: Vec3 = [AISLE, 0, -1.0], BREAK = 1.25;
export const PACE: Speed = [[0, 1], [0.16, 0.9], [0.42, 0.13], [3.3, 0.13], [3.9, 0.95]];
const HIM: Vec3 = [-0.05, 0, 0.35];

export default defineWorld<{ shot: 'hall' | 'fall' | 'broke' }>(async (ctx, { shot }) => {
  const { root, scene } = ctx, hall = shot === 'hall', fall = shot === 'fall', broke = shot === 'broke';
  scene.background = new THREE.Color('#04070a');
  await ctx.environment(studio([
    { size: [10, 20], intensity: 0.5, position: [-14, 14, -4], color: '#9cc4cc' }, { size: [30, 30], intensity: 0.075, position: [0, 20, 0], color: '#6d93a0' },
  ], { ambient: '#04070a' }), { intensity: 1 });
  haze(ctx, '#0b171c', 0.034);
  const look = { name: 'pillar', color: '#6b6c68', second: '#3a3f3e', scale: 0.5, edges: [0.45, 0.05] as [number, number], cover: { color: '#8b8984', amount: 0.3, rough: 0.95 } };
  const stone = standardMaterial(finish.surface('rock', { ...look, bump: 0.35 })), inside = standardMaterial(finish.surface('rock', { ...look, color: '#7d7b75', bump: 0.5, scale: 0.3 }));

  // ---- the hall ----
  const o = new THREE.Object3D(), rng = random(4), drums = [0, 1, 2].map((k) => drum(PILLAR.drum, k).geometry), put: Vec3[][] = [[], [], []];
  for (let k = -9; k <= 3; k++) for (const s of [-1, 1]) for (let j = 0; j < HIGH; j++) {
    const at: Vec3 = [s * AISLE, 0.3 + (j + 0.5) * PILLAR.drum, k * GAP + BAD[2]];
    if (s > 0 && k === 0 && (j >= 1 && j <= 4)) continue; // the bad one is made of pieces
    put[Math.floor(rng() * 3)]!.push(at);
  }
  put.forEach((places, v) => { const m = new THREE.InstancedMesh(drums[v]!, stone, places.length); places.forEach((p, i) => { o.position.set(p[0] + (rng() - 0.5) * 0.03, p[1], p[2] + (rng() - 0.5) * 0.03); o.rotation.set(0, rng() * 6.3, 0); o.scale.setScalar(1); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; root.add(m); });
  const solid = (g: THREE.BufferGeometry, places: [Vec3, Vec3?][], m = stone) => { const mesh = new THREE.InstancedMesh(g, m, places.length); places.forEach(([p, r = [0, 0, 0]], i) => { o.position.set(...p); o.rotation.set(...r); o.scale.setScalar(1); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; root.add(mesh); return mesh; };
  const rows = Array.from({ length: 13 }, (_, i) => (i - 9) * GAP + BAD[2]);
  solid(form.box(1.6, 0.3, 1.6).bevel(0.04).geometry, rows.flatMap((z) => [-1, 1].map((s): [Vec3] => [[s * AISLE, 0.15, z]])));
  solid(form.box(1.7, 0.5, 1.7).taper(1.12).bevel(0.05).geometry, rows.flatMap((z) => [-1, 1].map((s): [Vec3] => [[s * AISLE, 0.3 + HIGH * PILLAR.drum + 0.25, z]])));
  solid(form.box(1.3, 1.0, GAP - 0.04).refine(0.3).displace({ amount: 0.03, scale: 0.5 }).geometry, rows.flatMap((z) => [-1, 1].map((s): [Vec3] => [[s * AISLE, 9.4, z + GAP / 2]])));
  solid(form.box(5.8, 0.5, 1.15).geometry, rows.filter((_, i) => i % 3 !== 1).map((z): [Vec3] => [[0, 10.1, z]]));
  const flags: [Vec3, Vec3][] = [];
  for (let i = -5; i <= 5; i++) for (let k = -30; k <= 11; k++) flags.push([[(i + (k % 2) * 0.5) * 0.98, -0.09 + (rng() - 0.5) * 0.03, k * 0.98], [(rng() - 0.5) * 0.02, (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.02]]);
  solid(form.box(0.95, 0.18, 0.95).bevel(0.022).geometry, flags, standardMaterial(finish.surface('slate', { color: '#4c5150', second: '#2a2f30', scale: 0.35, edges: [0.5, 0.03], cover: { color: '#85837e', amount: 0.36, rough: 0.95 } })));
  const wall = new THREE.Mesh(form.box(0.6, 12, 44).refine(1).displace({ amount: 0.35, scale: 1.4 }).geometry, stone);
  wall.position.set(5.6, 6, -12); wall.castShadow = wall.receiveShadow = true; root.add(wall);

  // ---- the pieces ----
  const pieces: { mesh: THREE.Mesh; body: TumbleBody }[] = [];
  if (!hall) {
    for (const [j, count] of [[1, 34], [2, 30], [3, 16]] as const) {
      const whole = drum(PILLAR.drum, j).simplify(0.004);
      for (const { form: f, at, volume } of whole.shatter({ pieces: count, seed: 30 + j, focus: [-0.45, j === 1 ? 0.35 : -0.3, 0.2] })) {
        const mesh = new THREE.Mesh(f.geometry, inside), p: Vec3 = [BAD[0] + at[0], 0.3 + (j + 0.5) * PILLAR.drum + at[1], BAD[2] + at[2]];
        pieces.push({ mesh, body: { at: p, geometry: f.geometry, volume: Math.abs(volume) } });
      }
    }
    const top = drum(PILLAR.drum, 4); pieces.push({ mesh: new THREE.Mesh(top.geometry, stone), body: { at: [BAD[0], 0.3 + 4.5 * PILLAR.drum, BAD[2]], geometry: top.geometry, volume: 1.6, velocity: [-0.6, 0, 0.35], spin: [0.5, 0.1, 0.9] } });
    for (const { mesh } of pieces) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; root.add(mesh); }
  }
  const burst = hall ? null : tumble(pieces.map((p) => p.body), { floor: (x, z) => (Math.abs(x - BAD[0]) < 0.8 && Math.abs(z - BAD[2]) < 0.8 ? 0.3 + PILLAR.drum : 0), blow: { at: [BAD[0] + 0.35, 2.2, BAD[2] - 0.25], speed: 5.6, reach: 1.7, up: 0.16 }, bounce: 0.24, grip: 0.6, apart: 0.55, seconds: 5, seed: 6 });
  // What would lie on him or in front of the lens has rolled a little further.
  if (broke) pieces.forEach(({ mesh }, i) => { burst!.at(5, i, mesh); const k = clamp((mesh.position.z - 0.3) / 2, 0, 1), dx = mesh.position.x - mix(-0.15, 0.6, k); if (mesh.position.z > -0.25 && Math.abs(dx) < 0.62 && mesh.position.y < 1.2) mesh.userData.aside = [dx < 0 ? -0.75 : 0.75, 0, -0.2]; });
  /** Physics seconds since the pillar gave way, at second `t` of the shot. */
  const since = (t: number) => (broke ? 5 : t < BREAK ? 0 : sourceTime(t - BREAK, 0, PACE));

  // ---- light and air ----
  const day = new THREE.SpotLight('#b5dbe2', 0, 60, 0.5, 0.6, 1.1);
  day.position.set(-11, 19, -7); day.target.position.set(1.2, 0, -0.6); day.intensity = 330; day.castShadow = true; day.shadow.mapSize.set(4096, 4096); day.shadow.bias = -0.0005; day.shadow.camera.near = 4;
  ctx.soften(day, 0.45);
  root.add(day, day.target);
  for (const [x, z, power] of [[-6.5, -13, 0.5], [-6.5, -6.2, 0.75], [-6.5, 0.9, 0.6], [-6.5, -19.5, 0.4]] as const) { const b = beam(ctx, { length: 17, from: 0.75, to: 1.9, color: '#9fcbd4', intensity: power * (broke ? 0.30 : 0.42), dust: 0.65, grain: 1.7, drift: [0.03, 0.02, 0.05], steps: 16 }); b.position.set(x, 13.5, z - 2); b.lookAt(1.6, 0, z + 0.6); root.add(b); }
  const fill = new THREE.SpotLight('#a9c6cc', broke ? 5.5 : 7, 9, 0.5, 0.9, 1.4); fill.position.set(-2.0, broke ? 2.6 : 2.1, 3.1); fill.target.position.set(0, 0.45, 0.4); fill.castShadow = true; fill.shadow.mapSize.set(1024, 1024); fill.shadow.bias = -0.001; ctx.soften(fill, 0.35);
  if (!hall) root.add(fill, fill.target);
  const back = new THREE.DirectionalLight('#86b3bf', 0.5); back.position.set(-3, 7, -20); root.add(back);

  const dust = smoke(ctx, { size: [8.5, 5.2, 9], at: [0.6, 0, -0.4], shape: broke ? 'ground' : 'cloud', color: '#b9b4aa', light: [-11, 19, -7], glow: '#8fb1b6', ambient: '#1c2628', density: broke ? 0.1 : 1.15, scale: 1.35, rise: broke ? 0.03 : 0.14, drift: [-0.12, 0, 0.06], steps: 22 });
  if (!hall) root.add(dust);
  const uAge = { value: 0 }, uFall = { value: 0 };
  // Grit: from the joints above at first, then from the break itself.
  root.add(particles(ctx, {
    count: hall ? 260 : 2600, seed: 3, shape: 'glow', blend: 'over', uniforms: { uAge, uFall, uFrom: { value: new THREE.Vector3(BAD[0] - 0.3, 2.3, BAD[2] + 0.1) } },
    motion: `uniform float uAge, uFall; uniform vec3 uFrom;
    void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
      angle = 0.0; color = vec4(vec3(0.34, 0.36, 0.35) * (0.5 + 0.8 * b.y), 0.9);
      if (b.x < ${hall ? '1.1' : '0.18'}) { float life = 1.5, k = t * 0.8 + a.x * 5.0, on = fract(k / 1.9), y = 8.7 - 4.9 * on * on * 3.6; p = vec3(mix(-1.0, 1.0, step(0.5, a.y)) * ${AISLE.toFixed(2)} + (a.z - 0.5) * 1.5, y, (floor(a.w * 6.0) - 4.0) * ${GAP.toFixed(2)} + (b.z - 0.5) * 1.4); size = y > 0.0 ? 0.007 + 0.012 * b.w : 0.0; size *= uFall; }
      else { float u = a.x * 6.2832, c = a.y * 2.0 - 1.0; vec3 way = normalize(vec3(sqrt(1.0 - c * c) * cos(u) - 0.55, c * 0.8 + 0.12, sqrt(1.0 - c * c) * sin(u) + 0.25)); float v = 1.2 + 9.5 * a.z * a.z, drag = (1.0 - exp(-uAge * 2.1)) / 2.1;
        p = uFrom + (vec3(b.y, b.z, b.w) - 0.5) * vec3(0.7, 1.6, 0.7) + way * v * drag; p.y -= 2.2 * uAge * uAge * (0.35 + 0.65 * a.w); size = uAge > 0.0 && p.y > 0.0 ? 0.004 + 0.018 * pow(b.w, 4.0) : 0.0; }
    }`,
  }));

  const him = await actor(ctx, { shadow: 1024 });
  return {
    update(t) {
      him.state.ash.value = broke ? 0.95 : 0.6;
      if (hall) {
        const gone = 0.52 * t, s = stride(gone, { step: 0.29, lift: 0.06, width: 0.19 }), z = -4.6 + gone, wary = smooth(3.4, 4.2, t);
        uFall.value = 0.25 + 0.75 * smooth(3.0, 3.4, t);
        him.burn(1.1, t);
        him.pose({ at: [-0.05, 0, z], hips: [s.sway, -0.018 - s.dip, 0], lean: [4, 0, -s.sway * 80], spine: [2, s.turn, 0], head: ramp3(t, [0.8, [0, 0, 0]], [1.6, [-12, 26, 0]], [2.8, [-10, -22, 0]], [3.4, [0, 0, 0]], [3.9, [-26, 14, 4]], [5, [-26, 14, 4]]), left: s.left, right: s.right, handL: [0.125, 0.44, 0.21], armR: [15 * Math.sin((gone / 0.29) * Math.PI) * (1 - wary), 0, -11], foreR: [-16, 0, 0] });
        return;
      }
      const p = since(t), hits = smooth(0, 0.5, p);
      uAge.value = p; uFall.value = fall ? 1 - hits : 0;
      pieces.forEach(({ mesh }, i) => { burst!.at(p, i, mesh); const aside = mesh.userData.aside as Vec3 | undefined; if (aside) mesh.position.add(new THREE.Vector3(...aside)); });
      if (fall) {
        dust.setAlive(smooth(0.05, 1.5, p));
        const duck = smooth(BREAK + 0.25, BREAK + 1.7, t), up = smooth(0.1, 0.5, t) * (1 - duck), jolt = Math.exp(-((t - BREAK) ** 2) / 0.012);
        him.burn(mix(1.1, 0.75, duck), t);
        him.pose({
          at: HIM, face: mix(8, -28, duck), hips: [-0.03 * duck, -0.02 - 0.10 * duck + 0.012 * jolt, -0.03 * duck], lean: [4 + 14 * duck, 0, 8 * duck], spine: [2 + 11 * duck, -10 * duck, 0], head: [-24 * up + 9 * duck, 40 * up + 24 * duck, 0],
          left: { at: [0.11, 0, 0.07] }, right: { at: [-0.12, 0, -0.10 - 0.05 * duck], heel: 18 * duck }, handL: ramp3(t, [BREAK, [0.2, 0.36, 0.12]], [BREAK + 1.3, [0.05, 0.47, 0.235]]), handR: ramp3(t, [BREAK, [-0.22, 0.34, 0.08]], [BREAK + 1.5, [-0.06, 0.42, 0.235]]),
        });
      } else {
        dust.setAlive(1);
        // Face down, one arm out. Then a knee, a hand, and up.
        const k = (...points: [number, Vec3][]) => ramp3(t, ...points), stand = smooth(8.4, 10.9, t), shiver = Math.sin(t * 31) * 0.4 * smooth(6.2, 6.9, t) * (1 - stand);
        him.state.crack.value = ramp(t, [2.0, 0.05], [2.45, 0.34], [2.9, 0.36], [3.5, 0.62], [4.6, 0.66], [6.4, 1]);
        him.state.leak.value = ramp(t, [1.9, 0.0], [2.5, 0.10], [3.6, 0.045], [5.4, 0.02], [7.2, 0.5], [9, 0.32], [12, 0.28]);
        him.burn(ramp(t, [0, 0.42], [2.2, 0.3], [4.8, 0.05], [5.6, 0.04], [7.4, 0.8], [12, 0.95]) * (t < 5.6 ? 0.8 + 0.35 * Math.sin(t * 14) * Math.sin(t * 5.3) : 1), t);
        him.pose({
          at: [HIM[0] - 0.12, 0, HIM[2] + 0.25], face: 34, hips: k([5.9, [0, -0.175, -0.02]], [7.8, [0, -0.10, -0.06]], [8.6, [0.0, -0.125, -0.02]], [10.9, [0.01, -0.035, 0.02]]), lean: k([5.9, [83, 0, 12]], [7.8, [58, 0, 4]], [8.6, [40, 0, 2]], [10.9, [12, 0, -3]]),
          spine: k([5.9, [4, 0, 0]], [7.8, [12 + shiver, 0, 0]], [10.9, [7, 0, 0]]), head: k([6.0, [-10, 48, 8]], [7.4, [8, 10, 0]], [8.6, [-4, 0, 0]], [9.6, [-10, 0, 0]], [11, [4, 0, 0]], [12, [-16, 0, 0]]),
          left: { at: k([6.6, [0.12, 0.02, -0.33]], [8.4, [0.12, 0, 0.16]], [12, [0.11, 0, 0.05]]), heel: ramp(t, [6.6, 74], [8.2, 0]) }, right: { at: k([7.8, [-0.10, 0.02, -0.36]], [8.8, [-0.10, 0.01, -0.28]], [10.4, [-0.10, 0, -0.02]]), heel: ramp(t, [8.8, 72], [10.2, 0]) },
          handL: k([5.9, [0.30, 0.03, 0.62]], [7.2, [0.24, 0.035, 0.48]], [8.6, [0.20, 0.12, 0.40]], [10.2, [0.115, 0.44, 0.23]]), handR: k([5.9, [-0.24, 0.03, 0.30]], [7.2, [-0.22, 0.035, 0.42]], [8.8, [-0.20, 0.06, 0.40]], [10.6, [-0.24, 0.32, 0.06]]),
        });
      }
    },
    camera(t): View {
      if (hall) { const p = ramp3(t, [-1, [0.55, 0.42, 1.55]], [6, [0.35, 0.5, 0.75]]); return { position: plus(p, breath(t, 0.008)), target: [0.0, ramp(t, [2.8, 1.0], [5, 1.5]), -4], fov: 36, aperture: 0.0096, focus: p[2] + 4.6 - 0.52 * t, near: 0.05, far: 300 }; }
      if (fall) { const p = ramp3(t, [-1, [-1.35, 0.42, 3.0]], [1.2, [-1.3, 0.42, 2.85]], [6.5, [-0.72, 0.36, 2.45]]), shake = 0.03 * Math.exp(-Math.max(0, t - BREAK) * 2.2) * (t > BREAK ? 1 : 0.25 * smooth(0, 0.6, t)); return { position: plus(plus(p, breath(t, 0.006)), [shake * Math.sin(t * 61), shake * Math.sin(t * 53 + 1), 0]), target: ramp3(t, [0, [0.62, 1.12, -0.4]], [3, [0.5, 0.86, -0.2]], [6.5, [0.3, 0.6, 0.0]]), fov: 42, aperture: 0.0072, focus: 2.6, near: 0.05, far: 300 }; }
      const p = ramp3(t, [-1, [0.62, 0.20, 2.32]], [6, [0.55, 0.19, 2.05]], [8.4, [0.62, 0.27, 2.0]], [12, [0.70, 0.42, 2.12]]);
      return { position: plus(p, breath(t, 0.004)), target: ramp3(t, [6.2, [-0.12, 0.20, 0.72]], [9.4, [-0.14, 0.50, 0.62]], [12, [-0.14, 0.60, 0.62]]), fov: 34, aperture: 0.0084, focus: Math.hypot(p[0] + 0.1, p[2] - 0.78), near: 0.03, far: 300 };
    },
    look: (t) => ({ exposure: hall ? 0.35 : fall ? ramp(t, [6.72, 0.4], [6.88, -11]) : ramp(t, [0.15, -11], [0.6, -5], [2.0, 0.15], [5, 0.0], [8, 0.35]) }),
  };
});
