// What the five places share: values over time, worn paths, things in the air, letters in the hand.
import * as THREE from 'three';
import { noise, random, type Model, type Vec3 } from 'kinelume/kiln';
import type { WorldContext } from 'kinelume/world';
import { STUFF } from '../models/things';
import type { Step } from '../story';
import { between, walk, type Actor, type HandPose, type Pose, type V } from './actor';
import { plain } from './nature';
import { clamp, mix, natureGLSL, smooth, type Look, type PaintOptions } from './paint';

/** A value that rests at each of its points and eases from one to the next: `ramp(t, [0, 1], [2, 5])`. */
export function ramp(t: number, ...points: [number, number][]): number {
  if (t <= points[0]![0]) return points[0]![1];
  for (let i = 1; i < points.length; i++) { const [at, v] = points[i]!, [from, before] = points[i - 1]!; if (t < at) return mix(before, v, smooth(from, at, t)); }
  return points.at(-1)![1];
}
export const ramp3 = (t: number, ...points: [number, V][]): V => [0, 1, 2].map((k) => ramp(t, ...points.map(([at, v]): [number, number] => [at, v[k]!]))) as V;
/** A small overshoot that settles: for anything that lands. */
export const settle = (since: number, size: number, pace = 9) => (since < 0 ? 0 : size * Math.exp(-since * 5) * Math.cos(since * pace));

/** How things along the way are painted: old, sun-bleached and rusty. */
export const WEATHER: Record<string, PaintOptions & { color?: string }> = {
  // The bird. Its head looks along -x; positions are its own, in metres.
  titface: { patch: 0.02, stray: 0.05, shine: 0.1, extra: `
    { vec3 q = vPaint; q.y += (fine - 0.5) * 0.0011; vec3 ink = vec3(0.028, 0.045, 0.075), blue = vec3(0.075, 0.215, 0.37) * (0.75 + 0.5 * blotch);
      float brow = 0.0262 - 0.10 * (q.x + 0.022), middle = 0.0188 - 0.05 * (q.x + 0.025), half_ = mix(-0.0012, 0.0033, smoothstep(-0.029, -0.004, q.x));
      diffuseColor.rgb = mix(diffuseColor.rgb, blue, smoothstep(-0.0005, 0.0009, q.y - brow - 0.0022));
      diffuseColor.rgb = mix(diffuseColor.rgb, ink, smoothstep(0.0005, -0.0004, abs(q.y - middle) - half_));
      diffuseColor.rgb = mix(diffuseColor.rgb, blue * 0.7, smoothstep(0.011, 0.015, q.x + (blotch - 0.5) * 0.004));
      diffuseColor.rgb = mix(diffuseColor.rgb, ink, smoothstep(0.0085, 0.0065, length((q - vec3(-0.0235, -0.0062, 0.0)) * vec3(0.8, 1.0, 0.8)))); }` },
  tit: { patch: 0.03, stray: 0.06, shine: 0.08, extra: `
    { vec3 q = vPaint; float back = (q.y - 0.0635) + (q.x + 0.004) * 0.62 + (blotch - 0.5) * 0.008;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.60, 0.46), smoothstep(0.034, 0.018, q.y) * 0.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.27, 0.155) * (0.8 + 0.4 * fine), smoothstep(-0.002, 0.003, back));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.075, 0.11), smoothstep(0.0026, 0.0012, abs(q.z) + (fine - 0.5) * 0.0012) * smoothstep(-0.006, -0.012, q.x) * smoothstep(0.032, 0.042, q.y) * 0.75); }` },
  coach: { patch: 0.55, stray: 0.16, rust: 0.62, rustColor: '#80472a', shine: 0.1, extra: `
    // Two colours of an old bus company, and rust that climbs from below.
    float low_ = smoothstep(1.45, 1.43, vPaint.y + (fine - 0.5) * 0.012); vec3 lower = vec3(0.12, 0.24, 0.2) * (0.8 + 0.5 * blotch);
    diffuseColor.rgb = mix(diffuseColor.rgb, lower, low_ * (1.0 - bare) * (1.0 - run * 0.4));
    float climb = smoothstep(1.25, 0.45, vPaint.y + (blotch - 0.5) * 1.7); diffuseColor.rgb = mix(diffuseColor.rgb, uRust * (0.7 + 0.7 * fine), climb * 0.85);` },
  pane: { patch: 0.3, stray: 0.3, shine: 0.5 }, chrome: { patch: 0.2, stray: 0.2, rust: 0.6 }, pole: { patch: 0.2, stray: 0.24 }, timber: { patch: 0.16, stray: 0.26 }, bark: { patch: 0.12, stray: 0.34 }, stone: { patch: 0.3, stray: 0.22 },
  box: { patch: 0.13, stray: 0.14, rust: 0.55, rustColor: '#8a4f2f', shine: 0.2 }, hollow: { patch: 0.1, stray: 0.2, rust: 0.5 }, flag: { patch: 0.05, stray: 0.14, rust: 0.4 }, plate: { patch: 0.05, stray: 0.08 },
  bikeframe: { patch: 0.1, stray: 0.2, rust: 0.5 }, steel: { patch: 0.05, stray: 0.2, rust: 0.45 }, enamel: { patch: 0.1, stray: 0.07, shine: 0.4 }, white: { patch: 0.3, stray: 0.1, rust: 0.25, rustColor: '#8f8163' },
  boards: { patch: 0.7, stray: 0.14, grain: 0.17, rust: 0.24, rustColor: '#a58a55' }, slate: { patch: 0.5, stray: 0.26, rust: 0.42, rustColor: '#6d7a45' }, brick: { patch: 0.12, stray: 0.24 }, door: { patch: 0.25, stray: 0.14, rust: 0.24, rustColor: '#8b8465' },
};

/** Puts a Kiln model into the world in the film's paint. */
export function put(look: Look, model: Model, at: Vec3 = [0, 0, 0], turn: Vec3 = [0, 0, 0], more: Record<string, PaintOptions & { color?: string }> = {}) {
  const g = model.toObject(look.finished({ ...WEATHER, ...more }));
  g.position.set(...at); g.rotation.set(...(turn.map((d) => (d * Math.PI) / 180) as Vec3));
  look.ctx.root.add(g);
  return g;
}

/** The lay of the land: gentle, and flat where people walk. `way` is the distance from the path. */
export const lie = (way: (x: number, z: number) => number, rise = 0.12) => (x: number, z: number) => { const d = way(x, z); return (noise(x * 0.23, 3, z * 0.23) - 0.42) * rise * 3 * smooth(0.5, 3.5, d) + rise * 0.5 * smooth(0.45, 1.3, d); };

/** The painting of a worn path into the ground's colour: `way` is GLSL giving metres from its middle at `p`. */
export const worn = (way: string, bare = '#a08a63', half = 0.42): PaintOptions => ({
  uniforms: { uBare: { value: new THREE.Color(bare) } }, declare: 'uniform vec3 uBare;', key: `worn${way.length}`,
  extra: `{ vec2 p = vWorld_.xz; float d = ${way}; float edge = d + (kNoise(vWorld_ * 2.6) - 0.5) * 0.35; diffuseColor.rgb = mix(uBare * (0.8 + 0.45 * fine), diffuseColor.rgb, smoothstep(${half.toFixed(2)}, ${(half + 0.24).toFixed(2)}, edge)); }
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 0.9, 0.5), season.y);`,
});

/** Bertil walking: everything about his gait that follows from his footfalls. `turned` maps metres along the way to x and z. */
export function gait(list: Step[], start: number, { heading, place, swing = 0.62, apart = 0.1 }: { heading: number; place: (s: number) => [x: number, z: number]; swing?: number; apart?: number }) {
  const w = walk(list, start, swing), a = (heading * Math.PI) / 180, side: [number, number] = [Math.cos(a), -Math.sin(a)];
  return (t: number): Pose & { rock: number; on: number; s: number; feet: Pose['feet'] } => {
    const now = w.at(t), [x, z] = place(now.s);
    const foot = (f: { s: number; y: number; pitch: number }, k: number) => { const [fx, fz] = place(f.s); return { at: [fx + side[0] * apart * k, 0.085 + f.y, fz + side[1] * apart * k] as V, pitch: f.pitch }; };
    const r = now.rock;
    return {
      s: now.s, rock: r, on: now.on, x, z, heading, drop: 0.012, back: -0.015, lean: 11 + 2.5 * now.on, roll: 1.8 * r, twist: 5 * r, neck: [0, 0.25, 0.22], head: [7, 0, -2.5 * r],
      feet: { R: foot(now.R, -1), L: foot(now.L, 1) }, hands: { R: { swing: 5 + 17 * r }, L: { swing: 5 - 17 * r } }, bag: { swing: 5 * r }, lamp: 0.5,
    };
  };
}

// ---------- things in the air ----------

/**
 * Leaves, snow, petals or seeds that drift through a box. They come round again on the other side, so there are always
 * enough; `when` is GLSL (`season`) saying how many there are where one is. Follow the camera with `at`.
 */
export function drift(look: Look, o: { kind: 'leaf' | 'snow' | 'petal' | 'seed'; count: number; size: number; box: Vec3; colors: string[]; fall: number; wind: number; when?: string; seed?: number }) {
  const rng = random(o.seed ?? 2), at: number[] = [], own: number[] = [], color: number[] = [], c = new THREE.Color();
  for (let i = 0; i < o.count; i++) { at.push(rng(), rng(), rng()); own.push(rng(), rng(), rng(), rng()); c.set(rng.pick(o.colors)); color.push(c.r, c.g, c.b); }
  const g = new THREE.InstancedBufferGeometry(), leaf = o.kind === 'leaf' ? [0, -1, 0, 0.42, -0.2, 0.1, -0.42, -0.2, 0.1, 0.3, 0.45, 0.06, -0.3, 0.45, 0.06, 0, 1, 0] : [0, -0.62, 0, 0.55, -0.3, 0.05, -0.55, -0.3, 0.05, 0.55, 0.3, 0.05, -0.55, 0.3, 0.05, 0, 0.62, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(leaf, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(leaf.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3)); g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]);
  g.setAttribute('homeAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 3)); g.setAttribute('own', new THREE.InstancedBufferAttribute(new Float32Array(own), 4)); g.setAttribute('color', new THREE.InstancedBufferAttribute(new Float32Array(color), 3)); g.instanceCount = o.count;
  const uAt = { value: new THREE.Vector3() }, m = look.paint('#ffffff', { double: true, thin: true, stray: 0, snow: false, key: `drift${o.kind}`, uniforms: { uAt, uBox: { value: new THREE.Vector3(...o.box) }, uFall: { value: new THREE.Vector3(o.fall, o.wind, o.size) } } });
  m.vertexColors = true;
  const first = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    first.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('void main() {', `attribute vec3 homeAt; attribute vec4 own; uniform vec3 uAt, uBox, uFall;
        void main() {`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(own.x - 0.5, 1.0, 0.6));')
      .replace('vPaint = position;', `
        float pace = 0.7 + 0.6 * own.x;
        vec3 q = homeAt * uBox + vec3(uFall.y * uTime * pace, -uFall.x * uTime * pace, 0.12 * uFall.y * uTime * pace);
        q.xz += vec2(sin(uTime * (0.9 + own.y) + own.z * 30.0), cos(uTime * (0.7 + own.z) + own.y * 30.0)) * ${o.kind === 'snow' ? '0.12' : '0.24'};
        vec3 low = uAt - uBox * 0.5; q = low + mod(q - low, uBox);
        vec4 season = seasonAt(q); float many = ${o.when ?? '1.0'};
        float size = uFall.z * (0.6 + 0.8 * own.w) * step(own.y, many) * smoothstep(0.0, 0.25, q.y);
        float a = uTime * (1.4 + 2.0 * own.x) + own.z * 40.0, b = own.w * 6.28 + uTime * 0.7;
        vec3 u = vec3(cos(b), 0.35 * sin(a), sin(b)), n = normalize(vec3(sin(a) * 0.8, 0.6, cos(a) * 0.8)), r = normalize(cross(u, n)), f = cross(n, r);
        transformed = q + (r * position.x + f * position.y + n * position.z) * size; vPaint = transformed;`);
  };
  m.customProgramCacheKey = () => `ll-drift-${o.kind}`;
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  look.ctx.root.add(plain(mesh));
  return { mesh, follow: (x: number, y: number, z: number) => uAt.value.set(x, y, z) };
}

/** Light between trees: soft slanted sheets that brighten and fade. */
export function shafts(look: Look, o: { at: Vec3; count: number; width: number; length: number; spread: number; power: number; color: string; lean?: number; seed?: number }) {
  const rng = random(o.seed ?? 8), g = new THREE.Group(), uPower = { value: o.power };
  for (let i = 0; i < o.count; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(o.width * rng.range(0.5, 1.4), o.length), new THREE.ShaderMaterial({
      uniforms: { uTime: look.shared.uTime, uNoise: look.shared.uNoise, uPower, uColor: { value: new THREE.Color(o.color) }, uSeed: { value: rng() * 40 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime, uPower, uSeed; uniform vec3 uColor; uniform mediump sampler3D uNoise;
        void main() { float across = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x); float n = texture(uNoise, vec3(vUv.x * 0.22 + uSeed, uTime * 0.012, uSeed)).r;
          gl_FragColor = vec4(uColor * uPower * across * smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.75, vUv.y) * smoothstep(0.3, 0.72, n), 0.0); }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));
    m.position.set(o.at[0] + rng.range(-1, 1) * o.spread, o.at[1], o.at[2] + rng.range(-1, 1) * o.spread * 0.4); m.rotation.z = ((o.lean ?? 28) * Math.PI) / 180 + rng.range(-0.05, 0.05);
    g.add(m);
  }
  look.ctx.root.add(g);
  return { group: g, uPower };
}

// ---------- paper ----------

/** A sheet with a picture of an HTML layer on its face (+z), a little curled. `back` is plain paper. */
export function sheet(look: Look, ctx: WorldContext, layer: string, w: number, h: number, { curl = 0.01, back = '#dccaa0' }: { curl?: number; back?: string } = {}) {
  const g = new THREE.PlaneGeometry(w, h, 24, 16), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / w, y = p.getY(i) / h; p.setZ(i, curl * (1.4 * x * x - 0.7 * y * y + 0.5 * x * y * 2 + 0.25 * Math.sin(x * 5 + y * 3))); }
  g.computeVertexNormals();
  const face = new THREE.Mesh(g, look.paint('#ffffff', { map: ctx.screen(layer), stray: 0, snow: false, key: 'sheet' })), rear = new THREE.Mesh(g.clone().scale(1, 1, 1), look.paint(back, { stray: 0.05, patch: 0.05, snow: false, double: true }));
  rear.position.z = -0.0016;
  for (const m of [face, rear]) m.castShadow = m.receiveShadow = true;
  return Object.assign(new THREE.Group().add(face, rear), { face, /** Light that comes through from the other side. */ shine: (k: number) => { (rear.material as THREE.MeshToonMaterial).emissive.setRGB(0.95 * k, 0.6 * k, 0.26 * k); } });
}

/** Leaves that have come to rest on him: a few on the shoulders and the cap. */
export function caught(look: Look, actor: Actor) {
  const make = (color: string, size: number) => { const g = new THREE.BufferGeometry(); const s = size; g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -s, s * 0.44, 0.006, -s * 0.2, -s * 0.44, 0.006, -s * 0.2, s * 0.32, 0.004, s * 0.45, -s * 0.32, 0.004, s * 0.45, 0, -0.004, s], 3)); g.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5]); g.computeVertexNormals(); const m = new THREE.Mesh(g, look.paint(color, { double: true, stray: 0.2, patch: 0.03, snow: false })); m.castShadow = true; return m; };
  // On the side that the lens sees: the shoulder, the brim of the cap, the bag; the rest lie on top.
  const flat = Math.PI / 2, spots: [keyof Actor['parts'], V, V, string, number][] = [
    ['upperR', [-0.094, 0.034, 0.012], [0.5, 0.12, flat - 0.2], '#e5a83c', 0.074], ['cap', [-0.118, 0.128, 0.02], [0.9, 0.3, flat - 0.55], '#d98a34', 0.07], ['torso', [-0.13, 0.672, 0.03], [-0.5, 0.5, flat - 0.7], '#c9622c', 0.066],
    ['bag', [0.07, -0.045, 0.064], [flat - 0.05, 0.6, 0], '#e2a13a', 0.066], ['cap', [-0.03, 0.132, 0.1], [0.3, 1.9, 0.5], '#bf5a2b', 0.062], ['torso', [-0.02, 0.662, -0.07], [-0.3, 2.3, 0.7], '#e0a444', 0.06], ['bag', [-0.08, 0.02, 0.012], [0.35, 1.2, 0.1], '#c9762f', 0.06],
  ];
  const all = spots.map(([part, at, turn, color, size]) => { const m = make(color, size); m.position.set(...at); m.rotation.set(...turn); actor.parts[part].add(m); return m; });
  return (amount: number) => all.forEach((m, i) => { const k = clamp(amount * all.length - i); m.visible = k > 0.02; m.scale.setScalar(0.2 + 0.8 * k); });
}

/** Snow that has settled on him: on the cap, the shoulders and the bag. It grows with the winter and slides off with the thaw. */
export function snowed(look: Look, actor: Actor) {
  const paint = look.paint('#eef2f4', { patch: 0.06, stray: 0.05, snow: false });
  const heap = (part: keyof Actor['parts'], at: V, size: V, seed: number) => {
    const g = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.35 * (noise(x * 2 + seed, y * 2, z * 2) - 0.5); p.setXYZ(i, x * k, y ** 0.7 * k, z * k); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, paint);
    m.position.set(...at); m.castShadow = m.receiveShadow = true; actor.parts[part].add(m);
    return { m, size };
  };
  const all = [heap('cap', [0, 0.1, 0.012], [0.185, 0.085, 0.185], 3), heap('torso', [-0.1, 0.628, 0], [0.085, 0.05, 0.095], 5), heap('torso', [0.1, 0.628, 0], [0.08, 0.045, 0.09], 6), heap('upperL', [0.062, 0.076, 0], [0.032, 0.022, 0.055], 7), heap('bag', [0, 0.004, 0], [0.14, 0.03, 0.045], 8), heap('head', [0, 0.196, 0.2], [0.0, 0.0, 0.0], 9)];
  return (amount: number) => all.forEach(({ m, size }) => { m.visible = amount > 0.03 && size[0] > 0; m.scale.set(size[0] * (0.7 + 0.3 * amount), Math.max(0.001, size[1] * amount), size[2] * (0.7 + 0.3 * amount)); });
}

/** The grip on a flat thing held upright in front: the arm that belongs to `side`, palms inwards, thumb on the face. */
export const grip = (side: 'R' | 'L', at: V, more: Partial<HandPose> = {}): HandPose => ({ at, curl: 0.42, thumb: 0.5, elbow: [side === 'R' ? -0.9 : 0.9, -1, -0.25], palm: [side === 'R' ? 0.9 : -0.9, 0.15, 0.3], fingers: [side === 'R' ? 0.35 : -0.35, 0.25, 1], ...more });

export { STUFF, between, natureGLSL };
