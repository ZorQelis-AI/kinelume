// The bearer in a scene: his bones, his fire and the light that falls out of him.
import * as THREE from 'three';
import { reach, type Model, type Vec3 } from 'kinelume/kiln';
import { fire, type WorldContext } from 'kinelume/world';
import bearer, { AT } from '../models/bearer';
import { clay } from './clay';

const RAD = Math.PI / 180;
export interface Pose {
  /** Where he stands, which way he faces (degrees about y), and his hips from their rest: in his own directions. */
  at: Vec3; face?: number; hips?: Vec3; lean?: Vec3;
  spine?: Vec3; head?: Vec3;
  /** Soles of the feet in his own space (at rest ±0.094, 0, 0) and how far the heels are up, degrees. */
  left?: { at: Vec3; heel?: number }; right?: { at: Vec3; heel?: number };
  /** Hands: a place to reach in his own space, or turns of the arm and the elbow, degrees. */
  handL?: Vec3; handR?: Vec3; armL?: Vec3; armR?: Vec3; foreL?: Vec3; foreR?: Vec3;
  /** Which way elbows and knees point. */
  elbows?: Vec3; knees?: Vec3;
}

export async function actor(ctx: WorldContext, { glazed = false, flames = true, shadow = 1024 }: { glazed?: boolean; flames?: boolean; shadow?: number } = {}) {
  const skin = clay({ glazed }), model = (await bearer({}, ctx as never)) as Model;
  const coal = new THREE.MeshStandardMaterial({ color: '#1a0a05', roughness: 1, emissive: new THREE.Color('#ff6a18'), emissiveIntensity: 6 });
  const root = model.toObject((look) => (look.name === 'ember' ? coal : skin.material)), bone = (name: string) => root.getObjectByName(name)!;
  const rest = new Map(['hips', 'spine', 'head', 'arm.L', 'arm.R', 'fore.L', 'fore.R', 'hand.L', 'hand.R', 'leg.L', 'leg.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R'].map((n) => [n, bone(n).position.clone()]));
  ctx.root.add(root);

  // The light stands inside him: what leaves through the arch and the eyes draws their shapes on the world.
  // The fire is inside: both faces of the wall hold its light back, or it would leak where an arm lies against the trunk.
  skin.material.shadowSide = THREE.DoubleSide;
  const light = new THREE.PointLight('#ff9a4a', 0, 14, 1.7);
  light.position.set(0, 0.47 - AT.spine[1]!, 0.035);
  light.castShadow = true;
  light.shadow.mapSize.set(shadow, shadow);
  light.shadow.camera.near = 0.015; light.shadow.camera.far = 14;
  light.shadow.bias = -0.002; light.shadow.normalBias = 0.004;
  ctx.soften(light, 0.012);
  bone('spine').add(light);
  // What the ground and the air in front of him throw back on his face.
  const bounce = new THREE.PointLight('#ff9550', 0, 1.6, 1.5);
  bounce.position.set(0, 0.36 - AT.spine[1]!, 0.5);
  bone('spine').add(bounce);
  const inside = new THREE.PointLight('#ffb070', 0, 0.5, 1.2);
  inside.position.set(0, 0.79 - AT.head[1]!, 0.0);
  bone('head').add(inside);
  // Behind the eyes: a warm hollow, not two lamps.
  const back = new THREE.MeshBasicMaterial({ color: '#000000', side: THREE.BackSide }), hollow = new THREE.Mesh(new THREE.SphereGeometry(0.115, 32, 20).scale(1.06, 0.84, 0.9), back);
  hollow.position.set(0, 0.79 - AT.head[1]!, 0);
  bone('head').add(hollow);
  const flame = flames ? fire(ctx, { size: [0.13, 0.17, 0.12], steps: 14, wild: 0.35, bright: 0.55, density: 1.2, rise: 0.22, scale: 0.05, seed: 3 }) : null;
  if (flame) { flame.position.set(0, 0.375 - AT.spine[1]!, 0.012); bone('spine').add(flame); }

  const turn = (name: string, r: Vec3 = [0, 0, 0]) => bone(name).rotation.set(r[0] * RAD, r[1] * RAD, r[2] * RAD, 'YXZ');
  return {
    root, bone, state: skin.state, light,
    /** How strongly the ember burns: 0 out, 1 as at home. `t` makes it breathe. */
    burn(amount: number, t: number) {
      const flicker = 1 + 0.10 * Math.sin(t * 11.3) * Math.sin(t * 7.1 + 1) + 0.06 * Math.sin(t * 23.7 + 2);
      light.intensity = 2.3 * amount * flicker;
      bounce.intensity = 0.13 * amount * flicker;
      inside.intensity = 0.1 * amount * flicker;
      coal.emissiveIntensity = 0.25 + 4 * amount * flicker;
      back.color.setRGB(1.0, 0.36, 0.07).multiplyScalar(1.1 * amount * flicker);
      flame?.setAlive(Math.min(1, amount));
    },
    pose(p: Pose) {
      root.position.set(...p.at);
      root.rotation.set(0, (p.face ?? 0) * RAD, 0);
      const hips = bone('hips'), h = rest.get('hips')!, move = p.hips ?? [0, 0, 0];
      hips.position.set(h.x + move[0], h.y + move[1], h.z + move[2]);
      turn('hips', p.lean); turn('spine', p.spine); turn('head', p.head);
      for (const [s, side] of [['L', 1], ['R', -1]] as const) {
        turn(`arm.${s}`, s === 'L' ? p.armL : p.armR); turn(`fore.${s}`, s === 'L' ? p.foreL : p.foreR); turn(`hand.${s}`);
        root.updateMatrixWorld(true);
        const hand = s === 'L' ? p.handL : p.handR, foot = (s === 'L' ? p.left : p.right) ?? { at: [side * 0.094, 0, 0] as Vec3 }, heel = (foot.heel ?? 0) * RAD;
        if (hand) reach(root, [`arm.${s}`, `fore.${s}`, `hand.${s}`], hand, { pole: p.elbows ? [p.elbows[0] * side, p.elbows[1], p.elbows[2]] : [side * 0.8, -0.3, -0.6] });
        // The ankle is above and behind the ball of the foot, which stays where the sole is.
        const ball = 0.075, up = 0.055, y = foot.at[1] + up * Math.cos(heel) + ball * Math.sin(Math.max(0, heel)), z = foot.at[2] + ball - ball * Math.cos(heel) + up * Math.sin(heel) * 0.6;
        reach(root, [`leg.${s}`, `shin.${s}`, `foot.${s}`], [foot.at[0], y, z], { pole: p.knees ? [p.knees[0] * side, p.knees[1], p.knees[2]] : [0, 0, 1], end: [foot.heel ?? 0, 0, 0] });
      }
      root.updateMatrixWorld(true);
    },
  };
}
export type Actor = Awaited<ReturnType<typeof actor>>;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Rests at each point and eases to the next: `ramp(t, [0, 1], [2, 5])`. */
export function ramp(t: number, ...points: [number, number][]): number {
  if (t <= points[0]![0]) return points[0]![1];
  for (let i = 1; i < points.length; i++) { const [at, v] = points[i]!, [from, before] = points[i - 1]!; if (t < at) return mix(before, v, smooth(from, at, t)); }
  return points.at(-1)![1];
}
export const ramp3 = (t: number, ...points: [number, Vec3][]): Vec3 => [0, 1, 2].map((k) => ramp(t, ...points.map(([at, v]): [number, number] => [at, v[k]!]))) as Vec3;
/** Hands do not hold a camera still, and neither does a crane: a slow drift of a few millimetres. */
export const breath = (t: number, size = 0.01, seed = 0): Vec3 => [Math.sin(t * 0.61 + seed) + 0.5 * Math.sin(t * 1.37 + seed * 2), Math.sin(t * 0.47 + 1.7 + seed) + 0.4 * Math.sin(t * 1.13 + seed), Math.sin(t * 0.53 + 3.1 + seed)].map((v) => v * size) as Vec3;
export const plus = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
