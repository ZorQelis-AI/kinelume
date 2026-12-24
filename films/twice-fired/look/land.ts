// The high country: its shape, its sky and the towers on it. `night`, `climb` and `answer` are three views of one place.
import * as THREE from 'three';
import { finish, form, model, noise, outline, part, path, random, repeat, ring, standardMaterial, type Place, type Vec3 } from 'kinelume/kiln';
import { noiseGLSL, type WorldContext } from 'kinelume/world';
import { clamp, mix, smooth } from './actor';

const ridged = (x: number, z: number, seed: number) => { let sum = 0, a = 0.5, f = 1, before = 1; for (let i = 0; i < 6; i++) { const n = 1 - Math.abs(noise(x * f + seed, seed * 1.7, z * f - seed)) * 1.35; const v = n * n * before; sum += v * a; before = clamp(v * 1.6); a *= 0.5; f *= 2.07; } return sum; };

/** The peaks with a tower: where they stand, how high they are, how wide. The first is the one he climbs. */
export const PEAKS = [
  { x: 0, z: 0, h: 34, r: 46 }, { x: -58, z: -62, h: 27, r: 40 }, { x: 34, z: -118, h: 33, r: 52 }, { x: -96, z: -168, h: 36, r: 58 }, { x: 118, z: -196, h: 38, r: 60 }, { x: 18, z: -262, h: 42, r: 70 }, { x: -170, z: -300, h: 47, r: 76 }, { x: 214, z: -330, h: 48, r: 80 },
] as const;
const flat = (d: number, r: number) => smooth(r, r * 2.4, d);

/** Where the stair runs, seen from the tower: down the ridge towards +z. */
export const STAIR = { from: [1.2, 26.6, 21] as Vec3, to: [0, 34, 3.6] as Vec3 };
const spur = (x: number, z: number) => { const t = clamp((STAIR.from[2] + 9 - z) / (STAIR.from[2] + 9 - STAIR.to[2])), line = mix(1.8, 0, t), y = mix(22.6, 34, t ** 0.92), d = Math.abs(x - line - 0.5 * Math.sin(z * 0.33)); return z > 1 && z < STAIR.from[2] + 12 ? y - Math.max(0, d - 1.5) ** 1.25 * 1.05 : -1e3; };

export function height(x: number, z: number): number {
  // Ridges that branch: the big ones are bent by a slower noise, or they would all run straight.
  const wx = x + 14 * noise(x * 0.013, 8, z * 0.013), wz = z + 14 * noise(x * 0.013, 21, z * 0.013), rough = ridged(wx * 0.021, wz * 0.021, 7.7);
  let y = -13 + rough * 25 + 7 * noise(x * 0.008, 2, z * 0.008);
  for (const p of PEAKS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d > p.r * 1.5) continue;
    const k = Math.exp(-((d / (p.r * 0.52)) ** 1.25) * 1.6);
    y = Math.max(y, mix(p.h, y * (1 - k) + k * (p.h * 0.86 + (rough - 0.62) * 17), flat(d, 2.5)));
  }
  // The potter's valley, in front.
  const valley = smooth(70, 26, Math.hypot((x + 22) * 0.8, z - 96)); y = mix(y, -7 + 1.5 * noise(x * 0.06, 1, z * 0.06), valley);
  const ridge = spur(x, z), beside = Math.abs(x - stairX(z));
  y = Math.max(y, ridge + noise(x * 0.9, 4, z * 0.9) * 0.3 * flat(Math.hypot(x, z), 2.6));
  // Nothing lies on the stair but the snow of tonight.
  if (z > STAIR.to[2] - 1 && z < STAIR.from[2] + 3) y = mix(stairY(z) - 0.22 + 0.10 * noise(x * 1.4, 2, z * 1.4), y, smooth(1.36, 2.7, beside + 0.16 * noise(z * 1.7, 6)));
  return y;
}

const STONE = finish.surface('rock', { name: 'stone', color: '#5f5e63', second: '#38363a', scale: 0.55, cover: { color: '#c9d4e6', amount: 0.42, rough: 0.8 } });
const MASONRY = finish.surface('slate', { name: 'masonry', color: '#5b5a60', second: '#3a393e', scale: 0.4, edges: [0.5, 0.05], cover: { color: '#c9d4e6', amount: 0.36, rough: 0.8 } });

/** A beacon: courses of stone, and a bowl for the fire that is as wide as a house. Its foot is y = 0; its fire starts at `RIM`. */
export const RIM = 8.6;
export function tower({ fine = true } = {}) {
  const rng = random(8), stones: Place[] = [], n = fine ? 18 : 10, rows = fine ? 15 : 7, h = 6.6 / rows;
  for (let row = 0; row < rows; row++) { const r = mix(2.05, 1.5, row / rows); for (const p of ring(n, r, { from: (row % 2) * (180 / n) })) stones.push({ at: [p.at![0], row * h + h / 2, p.at![2]], turn: [0, (p.turn?.[1] ?? 0) + (rng() - 0.5) * 3, 0], scale: [r / 1.75, 1, 1] }); }
  const block = form.box((2 * Math.PI * 1.75) / n - 0.03, h - 0.03, 0.62).bevel(0.05).rotate(0, 90, 0);
  const bowl = form.lathe([[0, 6.15], [1.86, 6.15], [1.95, 6.75], [2.55, 7.6], [2.95, 8.5], [2.98, 8.72], [2.62, 8.74], [2.5, 8.45], [1.9, 7.75], [0, 7.5]], { segments: fine ? 96 : 32, smooth: 3 });
  const horns = ring(8, 2.84).map((p) => ({ ...p, at: [p.at![0], 8.62, p.at![2]] as Vec3 }));
  return model({ courses: repeat(part(block, MASONRY), stones), core: part(form.cylinder(1.72, 6.6, { top: 1.2 }).move(0, 3.3, 0), MASONRY), bowl: part(bowl, MASONRY), horns: repeat(part(form.cylinder(0.24, 1.1, { top: 0.13, segments: 10 }).bevel(0.03).move(0, 0.4, 0), MASONRY), horns) });
}

/** The potter's house in the valley: one room, one window, one chimney. */
export const house = () => model({
  walls: part(form.box(3.4, 1.9, 2.4).move(0, 0.95, 0).subtract(form.box(0.62, 0.78, 0.6).move(0.55, 1.1, 1.2)).bevel(0.03), finish.surface('plaster', { color: '#6f6a66', scale: 0.4 })),
  roof: part(outline.polygon([[-1.75, 0], [0, 1.35], [1.75, 0], [1.95, 0], [0, 1.62], [-1.95, 0]]).extrude(3.9).rotate(0, 90, 0).move(0, 1.82, 0), finish.surface('slate', { scale: 0.25, cover: { color: '#c9d4e6', amount: 0.95, rough: 0.8 } })),
  chimney: part(form.box(0.5, 1.5, 0.5).bevel(0.03).move(-1.1, 2.9, -0.2), MASONRY), window: part(form.box(0.6, 0.76, 0.05).move(0.55, 1.1, 1.0), finish.glow('#ff9a40', 9)), bars: part([form.box(0.05, 0.78, 0.06).move(0.55, 1.1, 1.05), form.box(0.62, 0.05, 0.06).move(0.55, 1.12, 1.05)], finish.matte('#120c08')),
});

export function steps() {
  const rng = random(21), slab = form.box(1.9, 0.2, 0.62).refine(0.14).displace({ amount: 0.045, scale: 0.4, seed: 5 }), way = path.line([STAIR.from, STAIR.to]), all: Place[] = [];
  const count = 46;
  for (let i = 0; i <= count; i++) { const p = way.point(i / count); all.push({ at: [stairX(p[2]) + (rng() - 0.5) * 0.12, stairY(p[2]) - 0.1, p[2]], turn: [(rng() - 0.5) * 4, (rng() - 0.5) * 9, (rng() - 0.5) * 5], scale: [0.9 + rng() * 0.25, 1, 1] }); }
  return model({ steps: repeat(part(slab, MASONRY, { smooth: 40 }), all) });
}
/** The middle of the stair, and the height of the step under a place on it. */
export const stairX = (z: number) => mix(STAIR.from[0], STAIR.to[0], clamp((STAIR.from[2] - z) / (STAIR.from[2] - STAIR.to[2]))) + 0.45 * Math.sin(z * 0.33);
export const stairY = (z: number) => { const run = (STAIR.from[2] - STAIR.to[2]) / 46, i = Math.round((STAIR.from[2] - z) / run); return mix(STAIR.from[1], STAIR.to[1], clamp(i / 46)); };

export function mountains(ctx: WorldContext, { near = 340, far = 400 } = {}) {
  const stone = standardMaterial(STONE) as THREE.MeshStandardMaterial, coarse = standardMaterial(finish.surface('rock', { color: '#4d4e56', second: '#2c2c33', scale: 5, bump: 0.5, cover: { color: '#c3cfe4', amount: 0.55, rough: 0.8 } }));
  const inner = form.grid(110, 110, { cells: near, height: (x, z) => height(x, z + 12) }).move(0, 0, 12);
  // Away from the middle the net gets coarser with distance; under the near piece it lies lower.
  const outer = form.grid(1, 1, { cells: far }).warp((p) => { const x = Math.sign(p.x) * Math.abs(p.x * 2) ** 1.7 * 520, z = Math.sign(p.z) * Math.abs(p.z * 2) ** 1.7 * 520 - 90; p.set(x, height(x, z) - 5 * smooth(51, 42, Math.max(Math.abs(x), Math.abs(z - 12))) , z); });
  const all = new THREE.Group();
  for (const [f, m] of [[inner, stone], [outer, coarse]] as const) { const mesh = new THREE.Mesh(f.geometry.clone(), m); mesh.geometry.computeVertexNormals(); mesh.castShadow = mesh.receiveShadow = true; all.add(mesh); }
  ctx.root.add(all);
  return all;
}

/** The sky: stars and a moon, and as `dawn` goes from 0 to 1 the day that comes up behind the range. */
export function sky(ctx: WorldContext, { moon = [-0.45, 0.34, -0.82] as Vec3, stars = 1 } = {}) {
  const uniforms = { uDawn: { value: 0 }, uFireglow: { value: 0 }, uStars: { value: stars }, uMoon: { value: new THREE.Vector3(...moon).normalize() } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 64, 40), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...ctx.uniforms, ...uniforms },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uDawn, uFireglow, uStars; uniform vec3 uMoon; varying vec3 vDir; ${noiseGLSL}
      void main() {
        vec3 d = normalize(vDir); float h = max(d.y, 0.0), east = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(vec2(0.35, -1.0)));
        vec3 night = mix(vec3(0.022, 0.034, 0.062), vec3(0.0035, 0.006, 0.014), 1.0 - exp(-h * 5.0));
        vec3 day = mix(mix(vec3(0.30, 0.30, 0.36), vec3(1.25, 0.62, 0.30), pow(east, 4.0)), vec3(0.10, 0.19, 0.36), 1.0 - exp(-h * 3.4));
        vec3 c = mix(night, day, uDawn);
        // The band of the galaxy, and stars that are denser in it.
        float band = exp(-pow(dot(d, normalize(vec3(0.62, 0.55, 0.42))) * 3.2, 2.0)), cloud = kFbm(d * 3.1 + 4.0);
        c += vec3(0.020, 0.023, 0.034) * band * smoothstep(0.3, 0.75, cloud) * (1.0 - uDawn);
        for (int k = 0; k < 2; k++) {
          float n = k == 0 ? 150.0 : 330.0; vec3 cell = floor(d * n), at = normalize((cell + 0.25 + 0.5 * kHash3(cell)) / n); float r = kHash(cell + 3.0);
          float on = step(1.0 - (k == 0 ? 0.006 : 0.010 + 0.03 * band), kHash(cell)), size = (0.0009 + 0.0009 * r * r) * (k == 0 ? 1.3 : 0.7);
          c += on * smoothstep(size, size * 0.2, length(d - at)) * mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.82, 0.6), r) * (0.5 + 1.5 * r) * (0.8 + 0.2 * sin(uTime * (2.0 + 5.0 * r) + r * 40.0)) * (1.0 - uDawn) * smoothstep(0.0, 0.12, d.y) * uStars;
        }
        float m = dot(d, uMoon);
        c += (vec3(3.0, 3.1, 3.3) * smoothstep(0.99988, 0.99992, m) * (0.72 + 0.5 * kNoise(d * 260.0)) + vec3(0.10, 0.12, 0.16) * pow(max(m, 0.0), 700.0) + vec3(0.028, 0.034, 0.048) * pow(max(m, 0.0), 14.0)) * (1.0 - uDawn);
        c += vec3(0.55, 0.16, 0.035) * uFireglow * exp(-h * 7.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  dome.renderOrder = -10; dome.frustumCulled = false;
  ctx.root.add(dome);
  return uniforms;
}

/** Air between here and there: the further, the more of the horizon's colour. */
export const haze = (ctx: WorldContext, color: string, density: number) => { const fog = new THREE.FogExp2(new THREE.Color(color), density); ctx.scene.fog = fog; return fog; };
