// What grows: grass, flowers, trees and the land under them. Everything here is one draw call per kind, moved by the wind in
// the vertex shader, and knows the seasons (`seasonAt` in paint.ts), so the walk through the year costs nothing extra.
import * as THREE from 'three';
import { fbm, form, noise, normals, random, type Form, type Vec3 } from 'kinelume/kiln';
import { clamp, mix, natureGLSL, smooth, type Look, type PaintOptions } from './paint';

const TAU = Math.PI * 2;
type Rng = ReturnType<typeof random>;

/** Marks things that are too fine for an ink line. */
export const plain = <T extends THREE.Object3D>(object: T): T => { object.traverse((o) => { o.userData.ink = false; }); return object; };

// ---------- grass ----------

export interface GrassOptions {
  count: number; seed?: number;
  /** Where a blade may stand: draws a place, or null to leave it out. The third number is its height. */
  place: (rng: Rng) => [x: number, z: number, height: number] | null;
  /** The ground under it. */
  ground?: (x: number, z: number) => number;
  /** Foot and tip, and the colour that some of it strays to. */
  dark?: string; light?: string; dry?: string;
  width?: number;
  /** Blades with an ear of seeds, 0 to 1. */
  seeds?: number;
  wind?: number;
}

export function grass(look: Look, o: GrassOptions): THREE.Mesh {
  const rng = random(o.seed ?? 5), rows = 5;
  const a: number[] = [], b: number[] = [];
  for (let i = 0; i < o.count; i++) {
    const at = o.place(rng);
    if (!at) continue;
    const [x, z, h] = at;
    a.push(x, o.ground?.(x, z) ?? 0, z, h * rng.range(0.6, 1.15));
    b.push(rng() * TAU, rng.range(0.08, 0.55), rng(), rng() < (o.seeds ?? 0) ? 1 : 0);
  }
  const g = new THREE.InstancedBufferGeometry(), p: number[] = [], index: number[] = [];
  for (let i = 0; i <= rows; i++) p.push(-1, i / rows, 0, 1, i / rows, 0);
  for (let i = 0; i < rows; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(index);
  g.setAttribute('bladeA', new THREE.InstancedBufferAttribute(new Float32Array(a), 4));
  g.setAttribute('bladeB', new THREE.InstancedBufferAttribute(new Float32Array(b), 4));
  g.instanceCount = a.length / 4;
  const m = look.paint('#ffffff', {
    double: true, thin: true, stray: 0, snow: false, key: 'grass',
    uniforms: { uDark: { value: new THREE.Color(o.dark ?? '#5a6b34') }, uLight: { value: new THREE.Color(o.light ?? '#a3ad5c') }, uDry: { value: new THREE.Color(o.dry ?? '#bfb072') }, uBlade: { value: new THREE.Vector2(o.width ?? 0.011, o.wind ?? 1) } },
  });
  const first = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    first.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute vec4 bladeA, bladeB; uniform vec2 uBlade; varying vec4 vBlade; varying float vGust;\nvoid main() {')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(cos(bladeB.x * 3.0) * 0.4, 1.0, sin(bladeB.x * 3.0) * 0.4));')
      .replace('vPaint = position;', `
        float v = position.y, h = bladeA.w;
        vec4 year = seasonAt(bladeA.xyz);
        h *= dot(year, vec4(1.0, 0.85, 0.5, 0.55));
        vec2 dir = vec2(cos(bladeB.x), sin(bladeB.x));
        float gust = kNoise(vec3(bladeA.xz * 0.22 - uTime * vec2(0.85, 0.12), 1.0)) - 0.42;
        float sway = (gust * 1.5 + sin(uTime * 2.6 + bladeA.x * 4.0 + bladeA.z * 2.7 + bladeB.x) * 0.07) * uWind * uBlade.y;
        vec2 lean = dir * bladeB.y + vec2(0.95, 0.12) * sway;
        float ear = bladeB.w * smoothstep(0.7, 0.8, v) * smoothstep(1.02, 0.86, v);
        float w = uBlade.x * (1.0 - pow(v, 1.7)) * (0.75 + 0.5 * bladeB.z) + ear * uBlade.x * 1.3;
        // Blades never get thinner than a pixel can show: far away they widen, as a brush would do them.
        float far = length((modelViewMatrix * vec4(bladeA.xyz, 1.0)).xyz);
        w = max(w, far * 0.00085 * (1.0 - v * 0.8));
        vec3 side = normalize(vec3(-dir.y, 0.0, dir.x));
        transformed = bladeA.xyz + side * position.x * w;
        float reach = length(lean);
        transformed.xz += lean * h * v * v * 0.8;
        transformed.y += h * v * (1.0 - 0.28 * reach * reach * v);
        vPaint = transformed; vBlade = vec4(v, bladeB.z, bladeB.w, h); vGust = gust;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uDark, uLight, uDry; varying vec4 vBlade; varying float vGust;\nvoid main() {')
      .replace('vec4 season = seasonAt(vWorld_);', `vec4 season = seasonAt(vWorld_);
        float field = kFbm(vec3(vWorld_.xz * 0.35, 6.0));
        vec3 dark = uDark, light = mix(uLight, uDry, smoothstep(0.52, 0.72, field + (vBlade.y - 0.5) * 0.35));
        dark = mix(dark, vec3(0.30, 0.17, 0.045), season.y); light = mix(light, mix(vec3(0.78, 0.47, 0.13), vec3(0.62, 0.30, 0.08), vBlade.y), season.y);
        dark = mix(dark, vec3(0.42, 0.44, 0.43), season.z); light = mix(light, vec3(0.62, 0.6, 0.5), season.z);
        dark = mix(dark, vec3(0.10, 0.17, 0.05), season.w); light = mix(light, vec3(0.34, 0.45, 0.12), season.w);
        float rise = pow(vBlade.x, 0.8);
        diffuseColor.rgb = mix(dark * (0.75 + 0.5 * field), light * (0.8 + 0.4 * vBlade.y), rise);
        diffuseColor.rgb = mix(diffuseColor.rgb, uDry * 0.9, vBlade.z * smoothstep(0.66, 0.78, vBlade.x) * (1.0 - season.z));
        diffuseColor.rgb *= 1.0 + 0.5 * vGust * vBlade.x;`);
  };
  m.customProgramCacheKey = () => 'll-grass';
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  look.ctx.root.add(plain(mesh));
  return mesh;
}

// ---------- flowers ----------

export type FlowerKind = 'daisy' | 'cornflower' | 'buttercup' | 'poppy' | 'sunflower' | 'dandelion';
const FLOWERS: Record<FlowerKind, { petals: number; size: number; petal: string; heart: string; core: number; cup: number; wide: number }> = {
  daisy: { petals: 12, size: 0.046, petal: '#f3eedd', heart: '#d9a531', core: 0.32, cup: 0.12, wide: 0.17 },
  cornflower: { petals: 9, size: 0.04, petal: '#6d8bb8', heart: '#4a4f7c', core: 0.3, cup: 0.45, wide: 0.26 },
  buttercup: { petals: 6, size: 0.027, petal: '#e6bb3e', heart: '#c08a22', core: 0.3, cup: 0.6, wide: 0.5 },
  poppy: { petals: 5, size: 0.044, petal: '#b8604a', heart: '#3a2a26', core: 0.22, cup: 0.55, wide: 0.66 },
  sunflower: { petals: 18, size: 0.15, petal: '#e0a02e', heart: '#5d3c20', core: 0.46, cup: 0.18, wide: 0.13 },
  dandelion: { petals: 16, size: 0.032, petal: '#efeadb', heart: '#d8d2bd', core: 0.5, cup: 1.0, wide: 0.1 },
};

/** One flower's head, facing +z, about 1 across; its colours are in the vertices. */
function flowerHead(kind: FlowerKind) {
  const f = FLOWERS[kind], p: number[] = [], col: number[] = [], index: number[] = [];
  const petal = new THREE.Color(f.petal), heart = new THREE.Color(f.heart);
  const push = (x: number, y: number, z: number, c: THREE.Color, k = 1) => { p.push(x, y, z); col.push(c.r * k, c.g * k, c.b * k); return p.length / 3 - 1; };
  for (let ring = 0; ring < (kind === 'sunflower' ? 2 : 1); ring++) for (let i = 0; i < f.petals; i++) {
    const a = ((i + ring * 0.5) / f.petals) * TAU, wide = f.wide * (0.9 + 0.2 * ((i * 7) % 5) / 5), l = ring ? 0.86 : 1 - 0.08 * ((i * 3) % 4) / 3;
    const at = (r: number, s: number, z: number, k: number) => push(Math.cos(a) * r - Math.sin(a) * s, Math.sin(a) * r + Math.cos(a) * s, z, petal, k);
    const n = [at(f.core * 0.6, 0, 0, 0.72), at(f.core + (l - f.core) * 0.5, -wide, f.cup * 0.4, 0.95), at(f.core + (l - f.core) * 0.5, wide, f.cup * 0.4, 0.9), at(l, 0, f.cup, 1.05), at(l * 0.93, -wide * 0.55, f.cup * 0.85, 1), at(l * 0.93, wide * 0.55, f.cup * 0.85, 1)];
    index.push(n[0]!, n[1]!, n[2]!, n[1]!, n[4]!, n[2]!, n[2]!, n[4]!, n[5]!, n[4]!, n[3]!, n[5]!);
  }
  const top = push(0, 0, 0.1 + f.core * 0.3, heart, 1.15), first = p.length / 3;
  for (let i = 0; i < 10; i++) push(Math.cos((i / 10) * TAU) * f.core, Math.sin((i / 10) * TAU) * f.core, 0.05, heart, 0.8);
  for (let i = 0; i < 10; i++) index.push(top, first + i, first + ((i + 1) % 10));
  return { p, col, index };
}

export interface FlowerOptions {
  kind: FlowerKind; count: number; seed?: number;
  place: (rng: Rng) => [x: number, z: number, height: number] | null;
  ground?: (x: number, z: number) => number;
  /** Shared by all beds: where they turn to (xyz), and how far they have turned (0 to 1, spreading outwards). */
  turn?: { value: THREE.Vector4 };
  scale?: number;
  /** Which way they lean to of their own accord (towards the lens, as a rule: a painter paints faces). */
  face?: Vec3;
}

/** Flowers on stems that nod in the wind, and can turn their heads. */
export function flowers(look: Look, o: FlowerOptions): THREE.Mesh {
  const rng = random(o.seed ?? 11), { p, col, index } = flowerHead(o.kind), n = p.length / 3;
  // The stem: a strip whose points are marked by part = 1; a pair of leaves for the tall ones.
  const part: number[] = Array.from({ length: n }, () => 0), stem = new THREE.Color('#6f7f3c'), rows = 5;
  const s0 = n;
  for (let i = 0; i <= rows; i++) for (const s of [-1, 1]) { p.push(s, i / rows, 0); part.push(1); col.push(stem.r, stem.g, stem.b); }
  for (let i = 0; i < rows; i++) index.push(s0 + i * 2, s0 + i * 2 + 1, s0 + i * 2 + 2, s0 + i * 2 + 1, s0 + i * 2 + 3, s0 + i * 2 + 2);
  if (o.kind === 'sunflower') for (const [h, way] of [[0.3, 1], [0.5, -1], [0.68, 1]] as const) {
    const b = p.length / 3;
    for (const [x, y] of [[0, 0], [0.5, 0.42], [0.55, -0.32], [1, 0]] as const) { p.push(x * way, h, y); part.push(2); col.push(stem.r * 0.95, stem.g, stem.b); }
    index.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const a: number[] = [], b: number[] = [];
  for (let i = 0; i < o.count; i++) {
    const at = o.place(rng);
    if (!at) continue;
    a.push(at[0], o.ground?.(at[0], at[1]) ?? 0, at[1], at[2] * rng.range(0.75, 1.2));
    b.push(rng() * TAU, rng.range(0.3, 1.1), rng(), rng.range(0.8, 1.25));
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(index);
  g.setAttribute('bladeA', new THREE.InstancedBufferAttribute(new Float32Array(a), 4));
  g.setAttribute('bladeB', new THREE.InstancedBufferAttribute(new Float32Array(b), 4));
  g.instanceCount = a.length / 4;
  const f = FLOWERS[o.kind], turn = o.turn ?? { value: new THREE.Vector4(0, 1, 0, 0) };
  const m = look.paint('#ffffff', { double: true, thin: true, stray: 0.05, snow: false, key: 'flower', uniforms: { uTurnTo: turn, uFace: { value: new THREE.Vector3(...(o.face ?? [0, 0, 0.6])) }, uHead: { value: new THREE.Vector2(f.size * (o.scale ?? 1), o.kind === 'sunflower' ? 0.012 : 0.004) } } });
  m.vertexColors = true;
  const first = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    first.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `attribute vec4 bladeA, bladeB; attribute float part; uniform vec4 uTurnTo; uniform vec3 uFace; uniform vec2 uHead; varying float vHead;
        vec3 headway, headAt; float stemH;
        void grow() {
          vec4 year = seasonAt(bladeA.xyz);
          stemH = bladeA.w * (year.x + year.w * 0.8 + year.y * 0.55);
          float gust = kNoise(vec3(bladeA.xz * 0.22 - uTime * vec2(0.85, 0.12), 1.0)) - 0.42;
          vec2 lean = vec2(cos(bladeB.x), sin(bladeB.x)) * 0.1 + vec2(0.95, 0.12) * (gust * 0.42 + sin(uTime * 2.1 + bladeB.x * 3.0) * 0.035) * uWind;
          // Where it looks of its own accord, and where the light is. The nearest turn first. They turn most of the way, not
          // all of it: seen from in front, a flower that looks at him is a line.
          vec3 own = normalize(vec3(cos(bladeB.x * 2.0) * bladeB.y, 0.7, sin(bladeB.x * 2.0) * bladeB.y) + uFace);
          vec3 to = uTurnTo.xyz - bladeA.xyz; float far = length(to.xz);
          float when = smoothstep(0.0, 0.42, uTurnTo.w * 1.45 - clamp(far * 0.12, 0.0, 0.75) - bladeB.z * 0.22);
          headway = normalize(mix(own, normalize(to + vec3(0.0, 0.25, 0.0)), when * 0.62));
          lean += normalize(to.xz) * when * 0.16;
          headAt = bladeA.xyz + vec3(lean.x, 1.0 - 0.3 * dot(lean, lean), lean.y) * stemH;
        }
        void main() {`)
      .replace('#include <beginnormal_vertex>', `grow();
        vec3 objectNormal = part < 0.5 ? normalize(headway + vec3(0.0, 0.5, 0.0)) : normalize(vec3(cos(bladeB.x), 1.0, sin(bladeB.x)));`)
      .replace('vPaint = position;', `
        if (part < 0.5) {
          vec3 right = normalize(cross(vec3(0.02, 1.0, 0.03), headway)), up = cross(headway, right);
          vec3 q = position * uHead.x * bladeB.w * step(0.02, stemH);
          transformed = headAt + right * q.x + up * q.y + headway * (q.z + uHead.x * 0.12);
        } else if (part < 1.5) {
          float v = position.y, w = max(uHead.y, length((modelViewMatrix * vec4(bladeA.xyz, 1.0)).xyz) * 0.0006);
          vec3 foot = bladeA.xyz, mid = foot + vec3(0.0, stemH * 0.62, 0.0);
          transformed = mix(mix(foot, mid, v), mix(mid, headAt, v), v) + vec3(-sin(bladeB.x), 0.0, cos(bladeB.x)) * position.x * w;
        } else {
          float turn_ = bladeB.x + position.y * 5.0; vec3 out_ = vec3(cos(turn_), 0.0, sin(turn_));
          transformed = mix(bladeA.xyz, headAt, position.y) + (out_ * position.x + vec3(-out_.z, 0.0, out_.x) * position.z) * 0.2 * stemH + vec3(0.0, 0.05 * abs(position.x) - 0.12 * position.x * position.x, 0.0) * stemH;
        }
        vPaint = transformed; vHead = part;`);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying float vHead;\nvoid main() {');
  };
  m.customProgramCacheKey = () => 'll-flower';
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  look.ctx.root.add(plain(mesh));
  return mesh;
}

// ---------- trees ----------

/** A ball of foliage: where, how big. */
export interface Tuft { at: Vec3; r: number }
export interface TreeOptions { seed?: number; height?: number; girth?: number; lean?: number; spread?: number; tufts?: number; /** Where the first branches leave, as a share of the height. */ fork?: number; crown?: number }

/** Trunk and branches as one form, and the tufts at their ends. */
export function tree({ seed = 1, height = 5, girth = 0.2, lean = 0.1, spread = 1.7, tufts = 11, fork = 0.42, crown = 0.95 }: TreeOptions = {}): { wood: Form; tufts: Tuft[] } {
  const rng = random(seed), wood: Form[] = [], out: Tuft[] = [];
  const turn = rng() * TAU, sway = (y: number): Vec3 => [Math.cos(turn) * lean * y * (y / height) + (noise(y * 0.7, seed, 0) - 0.5) * 0.3 * (y / height), y, Math.sin(turn) * lean * y * (y / height) + (noise(0, seed, y * 0.7) - 0.5) * 0.3 * (y / height)];
  const N = 9, trunk = Array.from({ length: N + 1 }, (_, i) => sway((i / N) * height * 0.86));
  wood.push(form.tube(trunk, trunk.map((_, i) => girth * (1 - 0.8 * (i / N)) * (i === 0 ? 1.55 : i === 1 ? 1.12 : 1)), { sides: 18 }));
  for (let i = 0; i < tufts; i++) {
    const k = (i + 0.5) / tufts, a = i * 2.39996 + rng() * 0.6, y0 = height * mix(fork, 0.82, k), from = sway(y0), out_ = spread * Math.sin(Math.PI * mix(0.32, 0.98, k)) * rng.range(0.72, 1.12);
    const to: Vec3 = [from[0] + Math.cos(a) * out_, y0 + (height - y0) * mix(0.35, 0.8, k) + rng.range(-0.1, 0.25), from[2] + Math.sin(a) * out_];
    const mid: Vec3 = [mix(from[0], to[0], 0.5), mix(from[1], to[1], 0.36), mix(from[2], to[2], 0.5)], g = girth * mix(0.42, 0.2, k);
    wood.push(form.tube([from, mid, to], [g, g * 0.66, g * 0.18], { sides: 12 }));
    for (let j = 0; j < 3; j++) {
      const b = a + (j - 1) * 0.8 + rng.range(-0.3, 0.3), t = 0.5 + j * 0.17, s: Vec3 = [mix(mid[0], to[0], (t - 0.5) * 2), mix(mid[1], to[1], (t - 0.5) * 2), mix(mid[2], to[2], (t - 0.5) * 2)], l = out_ * 0.42;
      wood.push(form.tube([s, [s[0] + Math.cos(b) * l * 0.5, s[1] + l * 0.22, s[2] + Math.sin(b) * l * 0.5], [s[0] + Math.cos(b) * l, s[1] + l * 0.62, s[2] + Math.sin(b) * l]], [g * 0.42, g * 0.26, g * 0.07], { sides: 5 }));
    }
    out.push({ at: to, r: crown * rng.range(0.7, 1.1) * (spread / 1.7) });
  }
  const top = sway(height * 0.9);
  out.push({ at: [top[0], height * 0.95, top[2]], r: crown * (spread / 1.7) });
  return { wood: form.sphere(0.01).merge(...wood), tufts: out };
}

export interface LeafOptions {
  seed?: number;
  /** Clusters per square metre of tuft. */
  density?: number; size?: number;
  dark?: string; light?: string;
  /** Falls in autumn, is gone in winter, blossoms in the thaw (default true); a fir does not. */
  turns?: boolean;
  /** Casts no shadow (far away). */
  far?: boolean;
  ink?: boolean;
}

/** Leaves in small sprays all over the tufts, shaded as if each tuft were a ball. */
export function leaves(look: Look, tufts: Tuft[], o: LeafOptions = {}): THREE.Mesh {
  const rng = random(o.seed ?? 3), size = o.size ?? 0.17;
  const p: number[] = [], index: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + rng() * 0.6, tilt = rng.range(-0.5, 0.5), l = rng.range(0.75, 1.1), w = 0.2, b = p.length / 3, r = (d: number, s: number, z: number) => p.push(Math.cos(a) * d - Math.sin(a) * s, Math.sin(a) * d + Math.cos(a) * s, z + tilt * d);
    r(0.08, 0, 0); r(l * 0.48, -w, 0.05); r(l * 0.48, w, 0.05); r(l, 0, -0.03);
    index.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const middle = tufts.reduce((s, t) => s.addScaledVector(new THREE.Vector3(...t.at), 1 / tufts.length), new THREE.Vector3());
  const at: number[] = [], out: number[] = [], own: number[] = [];
  const n = new THREE.Vector3(), q = new THREE.Vector3();
  for (const t of tufts) {
    const count = Math.round(4 * Math.PI * t.r * t.r * (o.density ?? 26));
    for (let i = 0; i < count; i++) {
      const z = rng.range(-1, 1), a = rng() * TAU, s = Math.sqrt(1 - z * z);
      n.set(Math.cos(a) * s, z, Math.sin(a) * s);
      const lump = 0.78 + 0.42 * noise(n.x * 1.9 + t.at[0], n.y * 1.9 + t.at[1], n.z * 1.9 + t.at[2]), r = t.r * lump * rng.range(0.8, 1.03);
      q.set(t.at[0] + n.x * r, t.at[1] + n.y * r * 0.84, t.at[2] + n.z * r);
      at.push(q.x, q.y, q.z, size * rng.range(0.7, 1.35));
      n.multiplyScalar(0.75).addScaledVector(q.clone().sub(middle).normalize(), 0.5).normalize();
      out.push(n.x, n.y, n.z);
      own.push(rng(), rng(), rng(), rng());
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setIndex(index);
  g.setAttribute('leafAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  g.setAttribute('leafOut', new THREE.InstancedBufferAttribute(new Float32Array(out), 3));
  g.setAttribute('leafOwn', new THREE.InstancedBufferAttribute(new Float32Array(own), 4));
  g.instanceCount = at.length / 4;
  const turns = o.turns !== false;
  const place = /* glsl */ `
    vec3 leafPlace() {
      vec3 home = (modelMatrix * vec4(leafAt.xyz, 1.0)).xyz;
      vec4 year = seasonAt(home);
      float there = ${turns ? 'year.x + year.y * step(0.24, leafOwn.x) + year.w * step(0.3, leafOwn.x) * 0.9' : '1.0'};
      vec3 up = normalize(mix(leafOut, vec3(leafOwn.y, leafOwn.z, leafOwn.w) * 2.0 - 1.0, 0.55)), right = normalize(cross(up, vec3(leafOwn.w - 0.5, 0.3, leafOwn.y - 0.5))), ahead = cross(right, up);
      float flutter = sin(uTime * (2.0 + leafOwn.y * 2.0) + leafOwn.z * 20.0) * 0.12 * uWind;
      vec3 q = (right * position.x + ahead * position.y + up * (position.z + flutter * position.x)) * leafAt.w * there;
      float gust = kNoise(vec3(home.xz * 0.15 - uTime * vec2(0.5, 0.08), 2.0)) - 0.45;
      return leafAt.xyz + q + vec3(0.95, -0.1, 0.12) * gust * 0.2 * uWind;
    }`;
  const m = look.paint('#ffffff', { double: true, thin: true, stray: 0, snow: false, key: `leaf${turns}`, uniforms: { uDark: { value: new THREE.Color(o.dark ?? '#4e6132') }, uLight: { value: new THREE.Color(o.light ?? '#93a24d') } } });
  const first = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    first.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `attribute vec4 leafAt, leafOwn; attribute vec3 leafOut; varying vec4 vLeaf; varying vec3 vOut;\n${place}\nvoid main() {`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = leafOut;')
      .replace('vPaint = position;', 'transformed = leafPlace(); vPaint = transformed; vLeaf = leafOwn; vOut = leafOut;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uDark, uLight; varying vec4 vLeaf; varying vec3 vOut;\nvoid main() {')
      .replace('vec4 season = seasonAt(vWorld_);', `vec4 season = seasonAt(vWorld_);
        float mass = kFbm(vWorld_ * 0.8);
        float up = clamp(vOut.y * 0.5 + 0.5 + (vLeaf.x - 0.5) * 0.35 + (mass - 0.5) * 0.9, 0.0, 1.0);
        vec3 dark = uDark, light = uLight;
        ${turns ? `dark = mix(dark, vec3(0.36, 0.11, 0.03), season.y); light = mix(light, mix(vec3(0.80, 0.36, 0.06), vec3(0.83, 0.55, 0.12), smoothstep(0.3, 0.7, mass + (vLeaf.y - 0.5) * 0.4)), season.y);
        dark = mix(dark, vec3(0.24, 0.34, 0.10), season.w); light = mix(light, mix(vec3(0.52, 0.62, 0.22), vec3(0.90, 0.78, 0.72), step(0.62, vLeaf.y)), season.w);` : `
        light = mix(light, vec3(0.8, 0.85, 0.9), season.z * smoothstep(0.45, 0.7, up)); dark = mix(dark, vec3(0.2, 0.27, 0.27), season.z);`}
        diffuseColor.rgb = mix(dark, light, smoothstep(0.12, 0.92, up)) * (0.86 + 0.28 * vLeaf.z);`);
  };
  m.customProgramCacheKey = () => `ll-leaf${turns}`;
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  if (!o.ink) mesh.userData.ink = false;
  if (!o.far) {
    // The shadow is cast by a twin that is not seen: things without a line are drawn after the shadows are made.
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    depth.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, look.shared);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime, uWind; ${natureGLSL}`)
        .replace('void main() {', `attribute vec4 leafAt, leafOwn; attribute vec3 leafOut;\n${place}\nvoid main() {`)
        .replace('#include <begin_vertex>', 'vec3 transformed = leafPlace();');
    };
    const twin = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    twin.customDepthMaterial = depth; twin.castShadow = true; twin.frustumCulled = false; twin.name = 'shade';
    mesh.add(twin);
  }
  return mesh;
}

/** A whole tree at a place: wood with an ink line, leaves without. */
export function plant(look: Look, o: TreeOptions & LeafOptions & { at: Vec3; turn?: number; scale?: number; bark?: string }): THREE.Group {
  const t = tree(o), g = new THREE.Group();
  const wood = new THREE.Mesh(normals(t.wood.geometry, 60), look.paint(o.bark ?? '#6d5a45', { patch: 0.25, stray: 0.2 }));
  wood.castShadow = wood.receiveShadow = true;
  g.add(wood, leaves(look, t.tufts, o));
  g.position.set(...o.at); g.rotation.y = o.turn ?? 0; g.scale.setScalar(o.scale ?? 1);
  look.ctx.root.add(g);
  return g;
}

/** A fir as a painter does it: ragged skirts, one over the other. */
export function fir(look: Look, o: { at: Vec3; height?: number; seed?: number; far?: boolean }): THREE.Group {
  const h = o.height ?? 6, rng = random(o.seed ?? 4), tufts: Tuft[] = [], g = new THREE.Group(), rows = 13;
  for (let i = 0; i < rows; i++) { const k = i / (rows - 1), r = h * 0.21 * (1 - k) ** 0.9, n = Math.max(1, Math.round(8 * (1 - k))); for (let j = 0; j < n; j++) { const a = (j / n) * TAU + i * 1.3; tufts.push({ at: [Math.cos(a) * r * 0.8, h * (0.14 + 0.83 * k) + rng.range(-0.015, 0.015) * h, Math.sin(a) * r * 0.8], r: h * 0.042 + r * 0.31 }); } }
  const wood = new THREE.Mesh(normals(form.cylinder(h * 0.02, h * 0.5, { segments: 8 }).move(0, h * 0.25, 0).geometry, 60), look.paint('#5c4a3a', {}));
  g.add(wood, leaves(look, tufts, { seed: o.seed, dark: '#3c5140', light: '#6f8563', turns: false, density: 20, size: h * 0.034, far: o.far }));
  g.position.set(...o.at);
  look.ctx.root.add(g);
  return g;
}

/** Bushes: tufts close to the ground. */
export function bush(look: Look, at: Vec3, r: number, o: LeafOptions = {}): THREE.Mesh {
  const rng = random((o.seed ?? 1) * 7 + 1), tufts: Tuft[] = Array.from({ length: 5 }, (_, i) => ({ at: [Math.cos(i * 2.4) * r * 0.75 * Math.sqrt(i / 4), r * rng.range(0.3, 0.62), Math.sin(i * 2.4) * r * 0.55 * Math.sqrt(i / 4)] as Vec3, r: r * rng.range(0.42, 0.62) }));
  const m = leaves(look, tufts, o);
  m.position.set(...at);
  look.ctx.root.add(m);
  return m;
}

// ---------- land ----------

/** The ground, from its height; painted, not detailed. */
export function land(look: Look, width: number, depth: number, height: (x: number, z: number) => number, color: string, o: PaintOptions & { cells?: [number, number]; at?: [number, number] } = {}): THREE.Mesh {
  const [cx, cz] = o.at ?? [0, 0];
  const mesh = new THREE.Mesh(normals(form.grid(width, depth, { cells: o.cells ?? [90, 90], height: (x, z) => height(x + cx, z + cz) }).geometry, 180), look.paint(color, { patch: 1.4, stray: 0.22, double: true, snow: false, ...o }));
  mesh.position.set(cx, 0, cz);
  mesh.receiveShadow = true;
  look.ctx.root.add(mesh);
  return mesh;
}

/** A line of hills or of far woods: one flat shape with a ragged top, standing in the haze. */
export function ridge(look: Look, { z, width, height, color, seed = 1, rough = 0.5, trees = 0, y = 0, x = 0, turn = 0 }: { z: number; width: number; height: number; color: string; seed?: number; rough?: number; trees?: number; y?: number; x?: number; turn?: number }): THREE.Mesh {
  const n = 420, p: number[] = [], index: number[] = [];
  for (let i = 0; i <= n; i++) {
    const u = (i / n - 0.5) * width, hill = height * (0.55 + rough * (fbm(u * 0.035 + seed * 9, seed, 0, 3) - 0.5) * 2);
    const crown = trees * (0.4 + 0.9 * fbm(u * 0.55, seed, 5, 4)) * (0.7 + 0.6 * Math.abs(Math.sin(u * 1.7 + noise(u * 0.8, seed, 2) * 6)));
    p.push(u, -3, 0, u, Math.max(0.05, hill + crown), 0);
    if (i < n) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 0 ? 0 : 0.7071)), 3));
  g.setIndex(index);
  const m = new THREE.Mesh(g, look.paint(color, { patch: 5, stray: 0.16, double: true, extra: `
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.55, 0.95, 0.45), season.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.72) * (0.8 + 0.4 * blotch), season.z * 0.85);` }));
  m.position.set(x, y, z); m.rotation.y = turn;
  m.userData.ink = false;
  look.ctx.root.add(m);
  return m;
}

export { clamp, mix, smooth, TAU };
