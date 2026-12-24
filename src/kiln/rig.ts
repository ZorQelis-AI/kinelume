// Skeletons: bones that carry a body. A rig names its bones and where they are at rest; `skin` lets a part follow them, its
// surface stretching smoothly over the joints; `hold` fixes a part to one bone. `reach` bends an arm or a leg so that its
// end arrives somewhere, and `stride` says where feet go when somebody walks.
import * as THREE from 'three';
import { KilnError } from './mesh';
import type { Child, Part } from './model';
import type { Vec3 } from './outline';

export interface BoneSpec {
  /** Where the bone turns, in model units. */
  at: Vec3;
  /** The bone it hangs on. */
  from?: string;
  /** Where it ends, for a bone that nothing hangs on (a hand, a head, a tail's tip). */
  to?: Vec3;
}
interface Bone { name: string; at: Vec3; parent: number; to: Vec3 }

export class Rig {
  constructor(readonly bones: Bone[]) {}
  index(name: string) {
    const i = this.bones.findIndex((b) => b.name === name);
    if (i < 0) throw new KilnError(`This rig has no bone "${name}". Its bones: ${this.bones.map((b) => b.name).join(', ')}.`);
    return i;
  }
  /** The bones as three.js objects at rest: none is turned, so a rotation of a bone is about the model's own axes. */
  toObject(): { group: THREE.Group; skeleton: THREE.Skeleton } {
    const bones = this.bones.map((b) => Object.assign(new THREE.Bone(), { name: b.name })), group = new THREE.Group();
    this.bones.forEach((b, i) => {
      const from = b.parent >= 0 ? this.bones[b.parent]!.at : [0, 0, 0];
      bones[i]!.position.set(b.at[0] - from[0]!, b.at[1] - from[1]!, b.at[2] - from[2]!);
      (b.parent >= 0 ? bones[b.parent]! : group).add(bones[i]!);
    });
    group.updateMatrixWorld(true);
    return { group, skeleton: new THREE.Skeleton(bones) };
  }
}

/** A skeleton. Bones named `….L` are given a twin `….R` on the other side of x = 0, unless it is there already. */
export function rig(bones: Record<string, BoneSpec>): Rig {
  const all: Record<string, BoneSpec> = {};
  const other = (name: string) => name.replace(/\.L$/, '.R'), flip = (p: Vec3): Vec3 => [-p[0], p[1], p[2]];
  for (const [name, b] of Object.entries(bones)) {
    all[name] = b;
    if (name.endsWith('.L') && !bones[other(name)]) all[other(name)] = { at: flip(b.at), ...(b.to ? { to: flip(b.to) } : {}), ...(b.from ? { from: other(b.from) } : {}) };
  }
  const names: string[] = [], add = (name: string, chain: string[]) => {
    if (names.includes(name)) return;
    const b = all[name];
    if (!b) throw new KilnError(`The bone "${chain[chain.length - 1]}" hangs on "${name}", which is not in the rig.`);
    if (chain.includes(name)) throw new KilnError(`The bones ${[...chain, name].join(' > ')} hang on each other in a circle.`);
    if (b.from) add(b.from, [...chain, name]);
    names.push(name);
  };
  for (const name of Object.keys(all)) add(name, []);
  return new Rig(names.map((name) => {
    const b = all[name]!, child = names.find((n) => all[n]!.from === name), up = b.from ? all[b.from]!.at : null;
    // A bone without an end goes on a little the way it came.
    const to = b.to ?? (child ? all[child]!.at : up ? b.at.map((v, k) => v + (v - up[k]!) * 0.5) as Vec3 : [b.at[0], b.at[1] + 0.1, b.at[2]] as Vec3);
    return { name, at: b.at, parent: b.from ? names.indexOf(b.from) : -1, to };
  }));
}

export interface SkinOptions {
  /** Only these bones move the part (default: all of them). An arm must not follow the hip that it hangs beside. */
  only?: string[];
  /** How firmly each place keeps to its nearest bone: 2 is rubber, 4 flesh (default), 10 nearly rigid. */
  firm?: number;
  /** How often the weights are evened out over the surface (default 6). */
  soft?: number;
  /** Your own weights for a point: how much each bone counts. */
  weigh?: (p: Vec3) => Record<string, number>;
}
export interface Skin extends SkinOptions { rig: Rig }

/** Lets a part follow a rig. The rig has to be in the same model: `model({ rig: bones, body: skin(body, bones) })`. */
export const skin = (body: Part, bones: Rig, options: SkinOptions = {}): Part => body.follow({ rig: bones, ...options });

/** Something fixed to one bone, where it was modelled: a hat, a tool, a wheel. */
export class Held { constructor(readonly child: Child, readonly bone: string, readonly rig: Rig) { rig.index(bone); } get triangles(): number { return this.child instanceof Rig ? 0 : this.child.triangles; } }
export const hold = (child: Child, bones: Rig, bone: string) => new Held(child, bone, bones);

/** Works out which bones move each point, and how much: the four that count most. */
export function weigh(geometry: THREE.BufferGeometry, { rig: bones, only, firm = 4, soft = 6, weigh: own }: Skin) {
  const p = geometry.getAttribute('position').array, index = geometry.index!.array, count = p.length / 3, n = bones.bones.length;
  const used = only ? only.map((name) => bones.index(name)) : bones.bones.map((_, i) => i);
  let weights = new Float32Array(count * n);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
    if (own) { for (const [name, w] of Object.entries(own([x, y, z]))) weights[i * n + bones.index(name)] = w; } else {
      for (const b of used) {
        const { at, to } = bones.bones[b]!, [dx, dy, dz] = [to[0] - at[0], to[1] - at[1], to[2] - at[2]];
        const t = Math.max(0, Math.min(1, ((x - at[0]) * dx + (y - at[1]) * dy + (z - at[2]) * dz) / Math.max(1e-12, dx * dx + dy * dy + dz * dz)));
        weights[i * n + b] = 1 / Math.max(1e-9, Math.hypot(x - at[0] - dx * t, y - at[1] - dy * t, z - at[2] - dz * t)) ** (firm * 2);
      }
    }
    let sum = 0;
    for (let b = 0; b < n; b++) sum += weights[i * n + b]!;
    if (!(sum > 0)) throw new KilnError('A point of a skinned part follows no bone: check `weigh`, or `only`.');
    for (let b = 0; b < n; b++) weights[i * n + b]! /= sum;
  }
  if (!own && soft > 0) {
    // Points at the same place (on either side of a crease) are one, or the surface would tear there.
    const same = new Map<string, number>(), first = new Uint32Array(count);
    for (let i = 0; i < count; i++) { const key = `${Math.round(p[i * 3]! * 1e5)},${Math.round(p[i * 3 + 1]! * 1e5)},${Math.round(p[i * 3 + 2]! * 1e5)}`; const known = same.get(key); if (known === undefined) same.set(key, i); first[i] = known ?? i; }
    const near = new Map<number, Set<number>>();
    for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) { const a = first[index[i + k]!]!, b = first[index[i + ((k + 1) % 3)]!]!; (near.get(a) ?? near.set(a, new Set()).get(a)!).add(b); (near.get(b) ?? near.set(b, new Set()).get(b)!).add(a); }
    for (let pass = 0; pass < soft; pass++) {
      const next = weights.slice();
      for (const [i, set] of near) for (let b = 0; b < n; b++) { let sum = 0; for (const o of set) sum += weights[o * n + b]!; next[i * n + b] = weights[i * n + b]! * 0.5 + (sum / set.size) * 0.5; }
      weights = next;
    }
    for (let i = 0; i < count; i++) if (first[i] !== i) weights.copyWithin(i * n, first[i]! * n, first[i]! * n + n);
  }
  const bone = new Uint16Array(count * 4), share = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const best = Array.from({ length: n }, (_, b) => b).sort((a, b) => weights[i * n + b]! - weights[i * n + a]!).slice(0, 4), sum = best.reduce((s, b) => s + weights[i * n + b]!, 0);
    best.forEach((b, k) => { bone[i * 4 + k] = b; share[i * 4 + k] = weights[i * n + b]! / sum; });
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(bone, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(share, 4));
  return geometry;
}

const [one, two, side, from, to, knee, q, inverse] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Quaternion()];
const [basisA, basisB] = [new THREE.Matrix4(), new THREE.Matrix4()];
/** The turn that takes direction `a` to `b`, and what lies towards `hintA` to `hintB`. */
function aim(a: THREE.Vector3, hintA: THREE.Vector3, b: THREE.Vector3, hintB: THREE.Vector3, out: THREE.Quaternion) {
  const frame = (m: THREE.Matrix4, d: THREE.Vector3, hint: THREE.Vector3) => { const x = d.clone().normalize(), z = x.clone().cross(hint); if (z.lengthSq() < 1e-10) z.set(x.y, x.z, -x.x).cross(x); z.normalize(); return m.makeBasis(x, z.clone().cross(x), z); };
  frame(basisA, a, hintA); frame(basisB, b, hintB);
  return out.setFromRotationMatrix(basisB.multiply(basisA.transpose()));
}
/**
 * Bends two bones so that the end of the second arrives at `target` (in the space the model stands in), with the joint
 * between them towards `pole`. Further than the limb is long it stretches out straight. Turns `end` too, when given.
 */
export function reach(root: THREE.Object3D, chain: [upper: string, lower: string, end: string], target: Vec3, { pole = [0, 0, 1], end }: { pole?: Vec3; /** Rotation of the end in the space of the model, degrees; by default it keeps the lower bone's. */ end?: Vec3 } = {}) {
  reachWith(root, chain.map((name) => { const o = root.getObjectByName(name); if (!o) throw new KilnError(`There is no bone "${name}" here.`); return o; }) as [THREE.Object3D, THREE.Object3D, THREE.Object3D], target, { pole, end });
}
/** @internal The same with the bones themselves. */
export function reachWith(root: THREE.Object3D, [upper, lower, tip]: [THREE.Object3D, THREE.Object3D, THREE.Object3D], target: Vec3, { pole = [0, 0, 1], end }: { pole?: Vec3; end?: Vec3 } = {}) {
  // Everything is worked out in the model's own space.
  root.updateWorldMatrix(true, false);
  upper.parent!.updateWorldMatrix(true, false);
  const space = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(upper.parent!.matrixWorld);
  from.copy(upper.position).applyMatrix4(space);
  to.set(...target);
  const l1 = lower.position.length(), l2 = tip.position.length(), away = to.clone().sub(from), d = Math.min(Math.max(away.length(), Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.9999);
  away.normalize();
  const bend = side.set(...pole).clone().addScaledVector(away, -side.dot(away));
  if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(away, -away.z);
  bend.normalize();
  const cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  knee.copy(away).multiplyScalar(cos * l1).addScaledVector(bend, sin * l1);
  // At rest the joint bends the way the bones were drawn; the pole takes that side with it.
  const parent = new THREE.Quaternion().setFromRotationMatrix(space), rest = new THREE.Vector3(...pole);
  inverse.copy(parent).invert();
  one.copy(knee).normalize().applyQuaternion(inverse);
  aim(lower.position, rest, one, bend.clone().applyQuaternion(inverse), upper.quaternion);
  q.copy(parent).multiply(upper.quaternion).invert();
  two.copy(away).multiplyScalar(d).sub(knee).normalize().applyQuaternion(q);
  aim(tip.position, rest, two, bend.clone().applyQuaternion(q), lower.quaternion);
  if (end) { const RAD = Math.PI / 180; q.copy(parent).multiply(upper.quaternion).multiply(lower.quaternion).invert(); tip.quaternion.copy(q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(end[0] * RAD, end[1] * RAD, end[2] * RAD, 'ZYX')))); }
}

export interface Stride {
  /** Where each foot is, relative to a body that has walked `distance` along z: `at` is its ankle or sole, `heel` how far the heel is off the ground (degrees), `down` whether it carries weight. */
  left: { at: Vec3; heel: number; down: boolean };
  right: { at: Vec3; heel: number; down: boolean };
  /** How much the hips sink, sway sideways and turn (degrees) at this moment. */
  dip: number; sway: number; turn: number;
}
/** Where the feet are when somebody has walked so far: they stand still on the ground while the body passes over them. */
export function stride(distance: number, { step = 0.7, lift = 0.12, width = 0.2, stand = 0.6 }: { step?: number; lift?: number; width?: number; /** Share of the time that a foot is on the ground: over 0.5 walks, under it runs. */ stand?: number } = {}): Stride {
  const foot = (offset: number, x: number) => {
    // Over one round of two steps the body moves 2 · step; the foot stands for `stand` of it and swings for the rest.
    const phase = (((distance / (2 * step) + offset) % 1) + 1) % 1, planted = phase < stand;
    const reachBack = 2 * step * stand;
    if (planted) return { at: [x, 0, reachBack / 2 - phase * 2 * step] as Vec3, heel: Math.max(0, (phase / stand - 0.72) / 0.28) ** 2 * 38, down: true };
    const t = (phase - stand) / (1 - stand), s = t * t * (3 - 2 * t);
    return { at: [x, Math.sin(Math.PI * Math.min(1, t * 1.05)) * lift, -reachBack / 2 + s * reachBack] as Vec3, heel: 38 * (1 - t) ** 2 - 16 * t * t * (t < 1 ? 1 : 0), down: false };
  };
  const w = (distance / step) * Math.PI;
  return { left: foot(0, width / 2), right: foot(0.5, -width / 2), dip: (0.5 - 0.5 * Math.cos(2 * w)) * step * 0.045, sway: Math.cos(w) * width * 0.16, turn: Math.sin(w) * 6 };
}
