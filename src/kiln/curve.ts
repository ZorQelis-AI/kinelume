// Curves and places: lines through space to build along, and many positions to put copies at.
import * as THREE from 'three';
import { Form, type Axis } from './form';
import { KilnError, whole } from './kernel';
import { weld } from './mesh';
import { fbm, random } from './noise';
import type { Place } from './model';
import type { Vec3 } from './outline';

const DEG = Math.PI / 180;
const v3 = (p: Vec3) => new THREE.Vector3(...p);
/** So many points or places at once. */
const MANY = 500_000;

/** A line through space as points, evenly spaced along it. `tube`, `sweep` and `limb` take its `points`. */
export class Curve {
  readonly length: number;
  private readonly at: number[];
  constructor(readonly points: Vec3[], readonly closed = false) {
    if (points.length < 2) throw new KilnError('A curve needs at least two points.');
    this.at = [0];
    const all = closed ? [...points, points[0]!] : points;
    for (let i = 1; i < all.length; i++) this.at.push(this.at[i - 1]! + v3(all[i]!).distanceTo(v3(all[i - 1]!)));
    this.length = this.at[this.at.length - 1]!;
  }
  /** The point at a share (0 to 1) of the way. */
  point(share: number): Vec3 {
    const want = (this.closed ? ((share % 1) + 1) % 1 : Math.max(0, Math.min(1, share))) * this.length;
    let lo = 0, hi = this.at.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.at[mid]! <= want) lo = mid; else hi = mid; }
    const a = this.points[lo]!, b = this.points[(lo + 1) % this.points.length]!, t = (want - this.at[lo]!) / Math.max(1e-12, this.at[hi]! - this.at[lo]!);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  /** Which way it runs there (length 1). */
  direction(share: number): Vec3 {
    const e = 1e-3, a = v3(this.point(this.closed ? share - e : Math.max(0, share - e))), b = v3(this.point(this.closed ? share + e : Math.min(1, share + e)));
    return b.sub(a).normalize().toArray() as Vec3;
  }
  /** The same line through `count` evenly spaced points, or through points about `every` apart. */
  resample({ count, every }: { count?: number; every?: number }): Curve {
    const n = Math.max(2, whole('resample(): count', count ?? Math.round(this.length / (every ?? this.length / 32)) + 1, 0, MANY));
    return new Curve(Array.from({ length: n }, (_, i) => this.point(i / (this.closed ? n : n - 1))), this.closed);
  }
  map(change: (p: Vec3, share: number) => Vec3): Curve { return new Curve(this.points.map((p, i) => change(p, this.at[i]! / this.length)), this.closed); }
  move(x: number, y: number, z: number): Curve { return this.map((p) => [p[0] + x, p[1] + y, p[2] + z]); }
  /** Bends it by noise: `amount` sideways, in bumps `scale` long. The ends of an open curve stay. */
  wobble(amount: number, { scale = this.length / 4, seed = 0 }: { scale?: number; seed?: number } = {}): Curve {
    return this.map((p, s) => { const hold = this.closed ? 1 : Math.min(1, 6 * s, 6 * (1 - s)); return [0, 1, 2].map((k) => p[k]! + fbm(p[0] / scale + k * 31.7 + seed * 5.1, p[1] / scale, p[2] / scale + k * 7.3, 2) * amount * hold) as Vec3; });
  }
  /** Places along it, `every` so far or `count` of them, turned to run along it (their z axis) with `up` upwards. */
  places({ every, count, from = 0, to = 1, up = [0, 1, 0], scale = 1 }: { every?: number; count?: number; from?: number; to?: number; up?: Vec3; scale?: number | ((share: number, index: number) => number) } = {}): Place[] {
    const n = whole('places(): count', count ?? Math.max(1, Math.floor((this.length * (to - from)) / (every ?? this.length / 10)) + 1), 0, MANY), step = (to - from) / (this.closed && to - from === 1 ? n : Math.max(1, n - 1));
    return Array.from({ length: n }, (_, i) => {
      const s = from + i * step, ahead = v3(this.direction(s)), side = v3(up).cross(ahead);
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      side.normalize();
      const m = new THREE.Matrix4().makeBasis(side, ahead.clone().cross(side), ahead), e = new THREE.Euler().setFromRotationMatrix(m, 'ZYX');
      return { at: this.point(s), turn: [e.x / DEG, e.y / DEG, e.z / DEG] as Vec3, scale: typeof scale === 'function' ? scale(s, i) : scale };
    });
  }
}

export const curve3 = {
  /** Straight from point to point. */
  line: (points: Vec3[], { closed = false } = {}) => new Curve(points, closed),
  /** A smooth curve that passes through every point. */
  through: (points: Vec3[], { closed = false, per = 12 }: { closed?: boolean; per?: number } = {}) => {
    const c = new THREE.CatmullRomCurve3(points.map(v3), closed, 'centripetal');
    const n = whole('path.through: per', per, 1) * (closed ? points.length : points.length - 1);
    return new Curve(Array.from({ length: closed ? n : n + 1 }, (_, i) => c.getPoint(i / n).toArray() as Vec3), closed);
  },
  /** Pulled towards two handles, as in a drawing program. */
  bezier: (a: Vec3, handleA: Vec3, handleB: Vec3, b: Vec3, { steps = 24 } = {}) => { const c = new THREE.CubicBezierCurve3(v3(a), v3(handleA), v3(handleB), v3(b)); return new Curve(c.getPoints(whole('path.bezier: steps', steps, 1)).map((p) => p.toArray() as Vec3)); },
  /** A coil about the y axis from y = 0 up: springs, threads, stairs. `radius` may run from one value to another. */
  helix: ({ radius = 1, height = 1, turns = 3, per = 32 }: { radius?: number | [number, number]; height?: number; turns?: number; per?: number } = {}) => {
    const [a, b] = Array.isArray(radius) ? radius : [radius, radius], n = Math.max(2, whole('path.helix: points (turns × per)', Math.round(turns * per), 0, MANY));
    return new Curve(Array.from({ length: n + 1 }, (_, i): Vec3 => { const t = i / n, r = a + (b - a) * t, w = t * turns * 2 * Math.PI; return [Math.cos(w) * r, t * height, Math.sin(w) * r]; }));
  },
  /** Lying flat on y = 0; `degrees` less than 360 is an arc. */
  circle: (radius: number, { degrees = 360, per = 64 } = {}) => {
    const closed = degrees >= 360, n = Math.max(3, whole('path.circle: points', Math.round((per * degrees) / 360), 0, MANY));
    return new Curve(Array.from({ length: closed ? n : n + 1 }, (_, i): Vec3 => { const w = ((degrees * DEG) * i) / n; return [Math.cos(w) * radius, 0, Math.sin(w) * radius]; }), closed);
  },
  /** A rope or cable that hangs between two points; `slack` is how much longer than straight it is (0.05 is 5 %). */
  hang: (a: Vec3, b: Vec3, slack = 0.05, { steps: asked = 24 } = {}) => {
    const steps = whole('path.hang: steps', asked, 1);
    const wide = Math.hypot(b[0] - a[0], b[2] - a[2]), rise = b[1] - a[1], long = Math.hypot(wide, rise) * (1 + Math.max(1e-4, slack));
    // The catenary's parameter, found by halving: longer ropes hang lower.
    const want = Math.sqrt(Math.max(1e-9, long * long - rise * rise)) / Math.max(1e-9, wide);
    let lo = 1e-4, hi = 20;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (Math.sinh(m) / m < want) lo = m; else hi = m; }
    const k = wide / (2 * lo), shift = k * Math.asinh(rise / (2 * k * Math.sinh(lo))), low = k * Math.cosh((-wide / 2 + shift) / k);
    return new Curve(Array.from({ length: steps + 1 }, (_, i): Vec3 => { const t = i / steps, x = (t - 0.5) * wide; return [a[0] + (b[0] - a[0]) * t, a[1] + k * Math.cosh((x + shift) / k) - low, a[2] + (b[2] - a[2]) * t]; }));
  },
};

export interface ScatterOptions {
  count: number;
  seed?: number;
  /** The size of each, or a range to choose from. */
  scale?: number | [number, number];
  /** 0: they stand upright; 1: they stand on the surface. */
  align?: number;
  /** Degrees each may be turned about its own up axis (default: any way). */
  spin?: number;
  /** No two closer than this. */
  apart?: number;
  /** How likely a point is to be used: 0 to 1, or true and false. */
  keep?: (at: Vec3, normal: Vec3) => number | boolean;
  /** How deep each stands in the surface. */
  sink?: number;
}
/** Places spread evenly at random over a surface: trees on a hill, rivets, moss, crowds. Give them to `repeat`. */
export function scatter(on: Form, { count, seed = 1, scale = 1, align = 1, spin = 360, apart = 0, keep, sink = 0 }: ScatterOptions): Place[] {
  whole('scatter(): count', count, 0, MANY);
  const { positions: p, indices } = on.toArrays(), rng = random(seed), sums: number[] = [];
  const [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let total = 0;
  for (let i = 0; i < indices.length; i += 3) {
    a.fromArray(p, indices[i]! * 3); b.fromArray(p, indices[i + 1]! * 3).sub(a); c.fromArray(p, indices[i + 2]! * 3).sub(a);
    total += b.cross(c).length();
    sums.push(total);
  }
  const out: Place[] = [], cells = new Map<string, Vec3[]>(), up = new THREE.Vector3(0, 1, 0);
  for (let tries = 0; out.length < count && tries < count * 30; tries++) {
    const pick = rng() * total;
    let lo = 0, hi = sums.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sums[m]! < pick) lo = m + 1; else hi = m; }
    let [u, v] = [rng(), rng()];
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    a.fromArray(p, indices[lo * 3]! * 3); b.fromArray(p, indices[lo * 3 + 1]! * 3).sub(a); c.fromArray(p, indices[lo * 3 + 2]! * 3).sub(a);
    n.copy(b).cross(c).normalize();
    const at = a.clone().addScaledVector(b, u).addScaledVector(c, v), spot = at.toArray() as Vec3, chance = keep ? keep(spot, n.toArray() as Vec3) : 1, luck = rng();
    if (chance === false || (typeof chance === 'number' && luck >= chance)) continue;
    if (apart > 0) {
      const cell = spot.map((x) => Math.floor(x / apart));
      let free = true;
      for (let i = -1; i <= 1 && free; i++) for (let j = -1; j <= 1 && free; j++) for (let k = -1; k <= 1 && free; k++) for (const q of cells.get(`${cell[0]! + i},${cell[1]! + j},${cell[2]! + k}`) ?? []) if (Math.hypot(q[0] - spot[0], q[1] - spot[1], q[2] - spot[2]) < apart) { free = false; break; }
      if (!free) continue;
      const key = cell.join(), list = cells.get(key);
      if (list) list.push(spot); else cells.set(key, [spot]);
    }
    const stand = up.clone().lerp(n, align).normalize(), size = typeof scale === 'number' ? scale : scale[0] + (scale[1] - scale[0]) * rng();
    const q = new THREE.Quaternion().setFromUnitVectors(up, stand).multiply(new THREE.Quaternion().setFromAxisAngle(up, (rng() - 0.5) * spin * DEG)), e = new THREE.Euler().setFromQuaternion(q, 'ZYX');
    at.addScaledVector(stand, -sink * size);
    out.push({ at: at.toArray() as Vec3, turn: [e.x / DEG, e.y / DEG, e.z / DEG], scale: size });
  }
  return out;
}
/** Places in rows: `counts` along x, y and z, `gap` apart, centred on x and z and standing on y = 0. `jitter` moves each by up to so much. */
export function rows(counts: Vec3, gap: number | Vec3, { jitter = 0, seed = 1 }: { jitter?: number; seed?: number } = {}): Place[] {
  whole('rows(): places', counts[0] * counts[1] * counts[2], 0, MANY);
  const g = typeof gap === 'number' ? [gap, gap, gap] : gap, rng = random(seed), out: Place[] = [];
  for (let y = 0; y < counts[1]; y++) for (let z = 0; z < counts[2]; z++) for (let x = 0; x < counts[0]; x++) out.push({ at: [(x - (counts[0] - 1) / 2) * g[0]! + (rng() - 0.5) * 2 * jitter, y * g[1]!, (z - (counts[2] - 1) / 2) * g[2]! + (rng() - 0.5) * 2 * jitter] });
  return out;
}
/** Places on a circle about an axis, facing outwards. */
export function ring(count: number, radius: number, { axis = 'y', from = 0 }: { axis?: Axis; from?: number } = {}): Place[] {
  return Array.from({ length: whole('ring(): count', count, 0, MANY) }, (_, i): Place => {
    const w = from + (360 / count) * i, [s, c] = [Math.sin(w * DEG) * radius, Math.cos(w * DEG) * radius];
    return axis === 'y' ? { at: [s, 0, c], turn: [0, w, 0] } : axis === 'x' ? { at: [0, c, s], turn: [90 - w + 270, 0, 0] } : { at: [c, s, 0], turn: [0, 0, w] };
  });
}

/** One stroke of `sculpt`. */
export interface Stroke {
  at: Vec3;
  radius: number;
  /** How far, along the surface ('push' in, 'pull' out), or how strongly (0 to 1) for 'smooth', 'flatten' and 'pinch'. */
  amount: number;
  kind?: 'pull' | 'push' | 'smooth' | 'flatten' | 'pinch' | 'move';
  /** For 'move': which way and how far. */
  by?: Vec3;
  /** The same stroke on the other side of x = 0. */
  mirror?: boolean;
}
/** Works a surface with a round brush, stroke by stroke. It needs points to move: `refine()` or `smooth()` a coarse form first. */
export function sculpted(form: Form, strokes: Stroke[]): Form {
  const g = weld(form.geometry, 1e-6), pos = g.getAttribute('position') as THREE.BufferAttribute, count = pos.count, index = g.index!.array;
  const p = pos.array as Float32Array, near = Array.from({ length: count }, () => [] as number[]);
  for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) { const a = index[i + k]!, b = index[i + ((k + 1) % 3)]!; near[a]!.push(b); near[b]!.push(a); }
  const all = strokes.flatMap((s): Stroke[] => (s.mirror ? [s, { ...s, at: [-s.at[0], s.at[1], s.at[2]], by: s.by ? [-s.by[0], s.by[1], s.by[2]] : undefined }] : [s]));
  const [v, n, m, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const { at, radius, amount, kind = 'pull', by } of all) {
    g.computeVertexNormals();
    const nor = g.getAttribute('normal').array, hit: [number, number][] = [];
    m.set(0, 0, 0); c.set(0, 0, 0);
    let weight = 0;
    for (let i = 0; i < count; i++) {
      const d = Math.hypot(p[i * 3]! - at[0], p[i * 3 + 1]! - at[1], p[i * 3 + 2]! - at[2]) / radius;
      if (d >= 1) continue;
      const w = (1 - d * d) ** 2;
      hit.push([i, w]);
      m.x += nor[i * 3]! * w; m.y += nor[i * 3 + 1]! * w; m.z += nor[i * 3 + 2]! * w;
      c.x += p[i * 3]! * w; c.y += p[i * 3 + 1]! * w; c.z += p[i * 3 + 2]! * w;
      weight += w;
    }
    if (!hit.length) throw new KilnError(`A stroke at ${at.map((x) => +x.toFixed(3)).join(', ')} touches no point of the form: move it nearer, make it wider, or refine() the form.`);
    m.normalize(); c.divideScalar(weight);
    const moves = hit.map(([i, w]): [number, number, number, number] => {
      v.fromArray(p, i * 3);
      if (kind === 'move') n.set(...(by ?? [0, 0, 0])).multiplyScalar(w * amount);
      else if (kind === 'smooth') { n.set(0, 0, 0); for (const o of near[i]!) n.add(new THREE.Vector3().fromArray(p, o * 3)); n.divideScalar(near[i]!.length).sub(v).multiplyScalar(Math.min(1, amount) * w); }
      else if (kind === 'flatten') n.copy(m).multiplyScalar(-(v.clone().sub(c).dot(m)) * Math.min(1, amount) * w);
      else if (kind === 'pinch') { n.set(...at).sub(v); n.addScaledVector(m, -n.dot(m)).multiplyScalar(Math.min(1, amount) * w); }
      else n.copy(m).multiplyScalar(w * amount * (kind === 'push' ? -1 : 1));
      return [i, n.x, n.y, n.z];
    });
    for (const [i, x, y, z] of moves) { p[i * 3]! += x; p[i * 3 + 1]! += y; p[i * 3 + 2]! += z; }
  }
  return new Form(g);
}
