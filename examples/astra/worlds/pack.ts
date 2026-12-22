// Astra's five shots. Each is its own place in the same winter; the wolves are the same six.
import * as THREE from 'three';
import { fbm, form, normals, random } from 'kinelume/kiln';
import { defineWorld, particles } from 'kinelume/world';
import { HOURS, ground, winter, type V3 } from './winter';
import { gallop, skin, stand, wolf } from './wolf';

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Metres in a stride (what the paws in wolf.ts cover while they are down), and strides per second. */
const STRIDE = 3.48, RATE = 2.25, SPEED = STRIDE * RATE;
/** Place in the pack: ahead, aside, how far into its stride, size, and its fur. */
const PACK = [
  [0, 0, 0, 1, '#2b2724', '#b0a798'], [-1.9, -1.25, 0.37, 0.96, '#1d1b1b', '#7f7a74'], [-2.5, 1.2, 0.71, 0.98, '#3a332c', '#c2b7a4'],
  [-4.3, -0.35, 0.18, 0.93, '#24211f', '#948d83'], [-5.2, -2.1, 0.55, 0.97, '#2f2a26', '#aaa08f'], [-6.3, 1.0, 0.86, 0.92, '#201e1d', '#8b857d'],
] as const;
export type Shot = 'ridge' | 'run' | 'beside' | 'trees' | 'edge' | 'stars';
const FURS = (i: number, more = {}) => ({ dark: PACK[i]![4], pale: PACK[i]![5], ...more });

/** Steam from a mouth. */
const steam = (ctx: Parameters<typeof particles>[0], mouth: V3, way: V3, tint: string) => particles(ctx, {
  count: 60, shape: 'smoke', uniforms: { uMouth: { value: new THREE.Vector3(...mouth) }, uWay: { value: new THREE.Vector3(...way) }, uTint: { value: new THREE.Color(tint) } }, light: { from: [0, 0.4, -1], color: tint, intensity: 2.2, fill: tint },
  motion: /* glsl */ `uniform vec3 uMouth, uWay, uTint;
    void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
      float beat = 2.4, n = floor((t + 0.5) / beat), at = n * beat - 0.5 + a.x * 0.8, age = t - at;
      if (age < 0.0) age += beat;
      float k = age / 2.2;
      p = uMouth + uWay * (0.22 * age + 0.16 * (1.0 - exp(-age * 3.0))) + vec3(0.0, 0.05 * age * age, 0.0) + (a.yzw - 0.5) * (0.03 + 0.24 * age);
      size = k > 1.0 ? 0.0 : 0.03 + 0.16 * sqrt(k); color = vec4(uTint, 0.16 * (1.0 - k) * smoothstep(0.0, 0.06, k)); angle = b.x * 6.3 + age * (b.y - 0.5);
    }`,
});

export default defineWorld<{ shot: Shot }>(async (ctx, { shot }) => {
  const { root } = ctx, geometry = skin(shot === 'ridge' || shot === 'beside' ? 190 : 130);

  if (shot === 'ridge' || shot === 'stars') {
    const night = shot === 'stars', hour = night ? HOURS.night : { ...HOURS.dawn, from: [0.03, 0.118, -1] as V3, strength: 5 };
    // A crest that falls away behind, so that only sky stands behind the wolf.
    const crest = (x: number, z: number) => 0.62 * Math.exp(-((x + 0.1) ** 2) / 26) * Math.exp(-(z * z) / 7) - 0.05 * z * z * (z < 0 ? 0.55 : 0.02) + 0.05 * Math.sin(x * 1.1 + z) + 0.04 * Math.sin(z * 2.3 - x * 0.7) - 0.58 + ground(x, z) * 0.25;
    const place = await winter(ctx, hour, { width: 60, depth: 60, heights: crest, aurora: night ? 0.6 : 0, hills: !night, flakes: night ? 500 : 700 });
    const one = wolf(geometry, FURS(0, { fur: 0.04, shells: 20, eyes: night ? 0 : 0.4 }));
    const foot = Math.max(crest(0.3, 0), crest(-0.45, 0)) - 0.015;
    one.group.position.set(0, foot, 0);
    root.add(one.group);
    root.add(night ? steam(ctx, [0.82, foot + 1.6, 0], [0.35, 0.9, 0], '#9fb8e6') : steam(ctx, [1.0, foot + 1.0, 0], [0.9, -0.12, 0.1], '#ffc492'));

    // ---- the constellation: the pack's own stride, drawn in stars ----
    const lines: { mesh: THREE.Mesh; at: number }[] = [], points: { mesh: THREE.Mesh; at: number }[] = [];
    const sky = new THREE.Group();
    if (night) {
      const p = gallop(0.36), end = (k: number, dx: number, dy: number): [number, number] => { const { at, turn } = p[k]!; return [at[0] + dx * Math.cos(turn) - dy * Math.sin(turn), at[1] + dx * Math.sin(turn) + dy * Math.cos(turn)]; };
      const at = (k: number) => p[k]!.at as [number, number];
      const nose = end(4, 0.28, -0.08), ear = end(4, -0.06, 0.19), head = at(4), neck = at(3), chest = at(2), back = at(0), rump = end(0, -0.34, -0.03), tail = at(6), tip = end(6, -0.22, -0.14);
      const leg = (first: number, last: [number, number]) => [at(first), at(first + 1), at(first + 2), end(first + 3, ...last)] as [number, number][];
      const paths: [number, number][][] = [[nose, head, neck, chest, back, rump, tail, tip], [head, ear, neck], [chest, ...leg(7, [0.09, 0])], [chest, ...leg(11, [0.09, 0])], [rump, ...leg(15, [0.09, 0])], [rump, ...leg(19, [0.09, 0])]];
      const S = 17, seen = new Map<string, number>();
      const star = (q: [number, number], when: number) => {
        const key = q.map((v) => v.toFixed(3)).join();
        if (seen.has(key)) return;
        seen.set(key, when);
        const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.34 + 0.2 * ((seen.size * 0.37) % 1), 24), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
        mesh.position.set(q[0] * S, q[1] * S, 0.1);
        sky.add(mesh); points.push({ mesh, at: when });
      };
      let clock = 0;
      paths.forEach((path, n) => { let when = n === 0 ? 0 : 0.55 + n * 0.22; path.forEach((q, i) => {
        star(q, when);
        if (i) { const a = path[i - 1]!, dx = (q[0] - a[0]) * S, dy = (q[1] - a[1]) * S, long = Math.hypot(dx, dy); const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.14).translate(0.5, 0, 0), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); mesh.position.set(a[0] * S, a[1] * S, 0); mesh.rotation.z = Math.atan2(dy, dx); mesh.userData.long = long; sky.add(mesh); lines.push({ mesh, at: when - 0.16 }); }
        when += 0.2; clock = Math.max(clock, when);
      }); });
      sky.position.set(-1.4, 56, -100);
      root.add(sky);
    }
    const LIGHT = 4.6; // when the first star of the figure is lit
    return {
      update(t) {
        one.pose(stand(night ? smooth(0.5, 1.9, t) * (1 - 0.0 * t) : 0.1 * smooth(3.4, 4.6, t), Math.sin(t * 1.5)));
        place.follow(0, 0, view(t).position);
        for (const { mesh, at } of points) { const k = smooth(0, 0.25, t - LIGHT - at), flash = 1 + 2.5 * Math.exp(-4 * Math.max(0, t - LIGHT - at)); (mesh.material as THREE.MeshBasicMaterial).color.set('#e8f0ff').multiplyScalar(2.6 * k * flash); mesh.scale.setScalar(0.001 + k); }
        for (const { mesh, at } of lines) { const k = smooth(0, 0.22, t - LIGHT - at); (mesh.material as THREE.MeshBasicMaterial).color.set('#8fb2f0').multiplyScalar(0.9 * k); mesh.scale.x = Math.max(0.001, mesh.userData.long * k); }
      },
      camera: view,
      look: (t) => ({ exposure: night ? 0.75 : mix(-0.5, 0.15, smooth(0, 2.2, t)) }),
    };
    function view(t: number): { position: V3; target: V3; fov: number; aperture: number } {
      if (!night) { const r = mix(10.4, 8.6, t / 6); return { position: [-0.5 + t * 0.05, 0.55, r], target: [0.12, 1.42, 0], fov: 30, aperture: 0.02 }; }
      // The eye follows the howl upwards, into the sky.
      const up = smooth(2.2, 5.6, t), far = 9.4;
      return { position: [0.2, 0.5, far], target: [0.12 + 0.05 * up, mix(1.75, 6.1, up), 0], fov: mix(31, 37, up), aperture: 0.004 };
    }
  }

  if (shot === 'edge') {
    // A gap in the snow, crossed in slow motion against the sun.
    const HALF = 1.95;
    const place = await winter(ctx, { ...HOURS.dawn, from: [0.02, 0.235, -1] as V3, disc: 0.1, strength: 4.6 }, { width: 4, depth: 4, hills: false, flakes: 700 });
    place.field.visible = false;
    // Two cliffs of broken rock, level on top, where the snow lies.
    for (const side of [-1, 1]) {
      const rock = form.box(9, 11, 9).refine(0.16).warp(({ x, y, z }) => {
        const deep = Math.min(1, Math.max(0, (5.5 - y) / 0.7)), inward = side * -1, n = fbm(x * 0.55 + side * 7, y * 0.9, z * 0.55, 5) - 0.5, slab = Math.floor(fbm(x * 0.4, y * 1.6 + side, z * 0.4, 2) * 9) / 9 - 0.5;
        const face = Math.max(0, (x * inward) / 4.5);
        return [x + inward * (n * 0.8 + slab * 0.7 + 0.1 + 0.07 * (5.5 - y)) * deep * face, y + 0.1 * (fbm(x * 0.8, z * 0.8, side, 3) - 0.5) * (1 - deep), z + n * 0.9 * deep];
      });
      const mesh = new THREE.Mesh(normals(rock.move(side * (HALF + 4.55), -5.5, -1.5).geometry, 35), place.field.material);
      mesh.castShadow = mesh.receiveShadow = true;
      root.add(mesh);
    }
    // The first is already in the air at the cut; one follows on every fifth beat.
    const SLOW = SPEED * 0.25, pack = [0, 1, 2, 3, 4].map((i) => { const w = wolf(geometry, FURS(i, { fur: 0.036, shells: 16 })); root.add(w.group); return { w, start: -1.05 + i * 1.25, z: [0, -0.7, 0.45, -0.3, 0.2][i]!, size: PACK[i]![3] }; });
    return {
      update(t) {
        for (const { w, start, z, size } of pack) {
          const x = -HALF - 1.4 + (t - start) * SLOW, u = (x + HALF - 0.1) / (2 * HALF - 0.2);
          // In the air the body stays stretched, front paws reaching for the other side.
          const phase = u < 0 ? 0.31 + ((x + HALF - 0.1) / STRIDE) : u > 1 ? 0.45 + (x - HALF + 0.1) / STRIDE : mix(0.31, 0.45, u);
          const air = u > 0 && u < 1 ? 4 * u * (1 - u) : 0;
          w.pose(gallop(phase));
          w.group.scale.setScalar(size);
          w.group.position.set(x, 1.15 * air, z);
          w.group.rotation.z = u > 0 && u < 1 ? 0.17 * Math.sin(u * Math.PI * 2) : 0;
          w.group.visible = Math.abs(x) < 9;
        }
        place.follow(0, 0, [0, 0, 8]);
      },
      camera: (t) => ({ position: [mix(-0.5, 0.5, t / 5), -0.9, 14.2], target: [0, 1.75, 0], fov: 31, aperture: 0.015 }),
      look: () => ({ exposure: -0.05 }),
    };
  }

  // ---- running: the plain, close beside them, and the trees ----
  const wood = shot === 'trees', rng = random(5), start = -30;
  const trees = wood ? Array.from({ length: 330 }, () => { const x = start + rng.range(-14, 82), z = -5 - rng() ** 1.1 * 50; return { at: [x, ground(x, z) - 0.1, z] as V3, size: rng.range(1.0, 2.1), turn: rng.range(0, 6.28) }; })
    : Array.from({ length: 60 }, () => { const x = start + rng.range(-30, 110), z = -16 - rng() * 46; return { at: [x, ground(x, z) - 0.1, z] as V3, size: rng.range(0.9, 1.9), turn: rng.range(0, 6.28) }; });
  const place = await winter(ctx, wood ? HOURS.dusk : { ...HOURS.dawn, from: (shot === 'run' ? [-1, 0.17, -0.42] : [-0.1, 0.15, -1]) as V3 }, { trees, center: [10, -18], width: 190, depth: 100, flakes: wood ? 1500 : 900, hills: !wood, haze: wood ? 0.03 : 0.0125 });
  // Bare trunks between us and them: they pass quickly, and never hide the pack.
  if (wood) for (let x = start - 6; x < start + 70; x += rng.range(3.2, 7.5)) {
    const z = rng.range(4.1, 5.3), trunk = new THREE.Mesh(new THREE.CylinderGeometry(rng.range(0.045, 0.07), rng.range(0.08, 0.13), 11, 14), new THREE.MeshStandardMaterial({ color: '#1a2233', roughness: 0.95 }));
    trunk.position.set(x, ground(x, z) + 5.3, z); trunk.rotation.z = rng.range(-0.05, 0.05); trunk.castShadow = true;
    root.add(trunk);
  }
  const pack = PACK.map(([ahead, aside, phase, size], i) => { const w = wolf(geometry, FURS(i, shot === 'beside' && i === 0 ? { fur: 0.04, shells: 20, eyes: 0.3 } : {})); w.group.scale.setScalar(size); root.add(w.group); return { w, ahead, aside, phase }; });
  const lead = (t: number) => start + SPEED * t;
  // What their paws throw up.
  root.add(particles(ctx, {
    count: 5200, shape: 'glow', blend: 'over', soft: 0.1,
    uniforms: { uPack: { value: PACK.map(([ahead, aside, phase]) => new THREE.Vector3(ahead, aside, phase)) }, uBright: { value: new THREE.Color(wood ? '#aebfde' : '#ffd9b8').multiplyScalar(wood ? 0.8 : 1.25) } },
    motion: /* glsl */ `uniform vec3 uPack[6]; uniform vec3 uBright;
      float lie(vec2 p) { return 0.28 * sin(p.x * 0.09 + 0.6) * cos(p.y * 0.13) + 0.12 * sin(p.x * 0.23 + p.y * 0.31) + 0.05 * sin(p.x * 0.61 - p.y * 0.47 + 1.3); }
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float life = 0.55 + 0.6 * b.y, age = mod(t + a.x * life, life), born = t - age;
        vec3 one = uPack[int(floor(b.x * 5.999))];
        float turn = fract(born * ${RATE.toFixed(3)} + one.z), front = step(0.5, a.w), push = fract(turn - (front > 0.5 ? 0.58 : 0.18));
        float burst = exp(-push * 9.0);
        vec2 from = vec2(${start.toFixed(1)} + ${SPEED.toFixed(4)} * born + one.x + (front > 0.5 ? 0.1 : -0.55), one.y + (a.y - 0.5) * 0.3);
        vec3 v = vec3(${(SPEED * 0.42).toFixed(3)} * (0.4 + b.z), 0.8 + 2.7 * a.z * b.w, (a.y - 0.5) * 2.4);
        p = vec3(from.x, lie(from) + 0.03, from.y) + v * (1.0 - exp(-1.6 * age)) / 1.6 + vec3(0.0, -2.9 * age * age, 0.0);
        float k = age / life; size = burst < 0.18 ? 0.0 : (0.012 + 0.055 * a.z * a.z) * (1.0 + 1.6 * k);
        color = vec4(uBright, (0.2 + 0.6 * b.w) * burst * (1.0 - k)); angle = 0.0;
      }`,
  }));
  return {
    update(t) {
      const x = lead(t);
      for (const { w, ahead, aside, phase } of pack) {
        const px = x + ahead + 0.25 * Math.sin(t * 0.8 + phase * 9), pz = aside + 0.12 * Math.sin(t * 0.6 + phase * 5), slope = (ground(px + 0.4, pz) - ground(px - 0.4, pz)) / 0.8;
        w.group.position.set(px, ground(px, pz) - 0.02, pz);
        w.group.rotation.z = Math.atan(slope);
        // Paws hold still on the snow only if the stride follows the way, not the clock.
        w.pose(gallop(((px - start - ahead) / STRIDE + phase) % 1));
      }
      place.follow(x - 1, 0, view(t).position);
    },
    camera: view,
    look: () => ({ exposure: wood ? 0.35 : 0.1 }),
  };
  function view(t: number): { position: V3; target: V3; fov: number; aperture: number } {
    const x = lead(t), y = ground(x - 1, 0);
    if (shot === 'run') return { position: [x + mix(6.2, 5.2, t / 4), y + mix(0.7, 0.95, t / 4), mix(2.6, 2.0, t / 4)], target: [x - 1.7, y + 1.35, -0.1], fov: 38, aperture: 0.035 };
    if (shot === 'beside') return { position: [x + mix(0.6, -1.6, smooth(0.3, 4, t)), y + mix(0.55, 1.2, smooth(0, 4, t)), mix(3.4, 8.6, smooth(0.3, 4, t))], target: [x + mix(0.15, -2.6, smooth(0.3, 4, t)), y + mix(0.78, 1.5, smooth(0, 4, t)), 0], fov: 34, aperture: 0.03 };
    return { position: [x + mix(1.4, -2.6, t / 6), y + 1.1, 8.2], target: [x + mix(-0.9, -2.4, t / 6), y + 1.75, 0], fov: 36, aperture: 0.03 };
  }
});
