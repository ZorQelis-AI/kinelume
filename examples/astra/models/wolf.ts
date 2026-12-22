// A wolf, sculpted from soft shapes that melt into one body, with the skeleton that moves it. It stands along +x, a unit
// is a metre. The body is one closed surface: worlds/pack.ts bends it, so nothing can come apart at a joint.
import { defineModel, finish, fbm, model, noise, part, sdf } from 'kinelume/kiln';

type V3 = [number, number, number];
/** The joints at rest, seen from the side: x along the body, y up. Legs stand `z` to either side. */
export const REST = {
  rump: [-0.46, 0.83], back: [-0.12, 0.86], chest: [0.3, 0.84], neck: [0.47, 0.95], head: [0.7, 1.13], nose: [0.98, 1.05],
  tail: [-0.56, 0.82], tail2: [-0.76, 0.64], tail3: [-0.98, 0.5],
  shoulder: [0.34, 0.74], elbow: [0.23, 0.5], wrist: [0.32, 0.24], paw: [0.34, 0.05], toe: [0.43, 0.04],
  hip: [-0.42, 0.76], knee: [-0.3, 0.5], hock: [-0.52, 0.27], heel: [-0.46, 0.05], tip: [-0.37, 0.04],
} as const satisfies Record<string, readonly [number, number]>;
export const SIDE = 0.105;

const at = (name: keyof typeof REST, z = 0, dx = 0, dy = 0): V3 => [REST[name][0] + dx, REST[name][1] + dy, z];

export function body(detail = 150) {
  const torso = sdf.limb([at('rump', 0, -0.03, -0.03), at('back', 0, -0.06, -0.045), at('chest', 0, -0.12, -0.085), at('chest', 0, 0.06, -0.06)], [0.135, 0.13, 0.19, 0.175]);
  const ruff = sdf.limb([at('chest', 0, 0.08, 0), at('neck', 0, 0.03, 0.02), at('head', 0, -0.07, -0.01)], [0.18, 0.155, 0.105]);
  const skull = sdf.blend(0.045, sdf.ellipsoid(0.124, 0.1, 0.094).move(...at('head', 0, 0.015, 0.01)), sdf.limb([at('head', 0, 0.08, -0.025), at('nose', 0, -0.03, 0.004)], [0.066, 0.038]), sdf.limb([at('head', 0, 0.07, -0.06), at('nose', 0, -0.07, -0.03)], [0.042, 0.022]));
  const ear = (z: number) => sdf.limb([at('head', z * 0.052, -0.035, 0.07), at('head', z * 0.07, -0.055, 0.135), at('head', z * 0.078, -0.06, 0.185)], [0.046, 0.034, 0.006]);
  const front = (z: number) => sdf.limb([at('shoulder', z * 0.09), at('elbow', z * SIDE), at('wrist', z * SIDE), at('paw', z * SIDE), at('toe', z * SIDE)], [0.102, 0.056, 0.031, 0.032, 0.03]);
  const hind = (z: number) => sdf.blend(0.05, sdf.limb([at('hip', z * 0.075, 0, -0.02), at('knee', z * SIDE, -0.02, 0.05)], [0.135, 0.085]), sdf.limb([at('knee', z * SIDE), at('hock', z * SIDE), at('heel', z * SIDE), at('tip', z * SIDE)], [0.064, 0.031, 0.03, 0.03]));
  const tail = sdf.limb([at('tail', 0, 0.05, 0), at('tail', 0, -0.06, -0.05), at('tail2'), at('tail3')], [0.055, 0.07, 0.098, 0.02]);
  return sdf.blend(0.055, torso, ruff, skull, ear(1), ear(-1), front(1), front(-1), hind(1), hind(-1), tail)
    .ripple(0.012, (x, y, z) => 0.012 * (fbm(x * 7, y * 9, z * 9, 3) - 0.5) * 2 * Math.min(1, Math.max(0, (y - 0.35) * 3)))
    .mesh({ detail });
}

/** Fur: dark along the back, pale below and on the cheeks. 0 to 1. */
export function shade(x: number, y: number, z: number) {
  // How far below the line of the back a point is: the tail, the back, the neck, the forehead.
  const line = [[-1, 0.55], [-0.76, 0.72], [-0.46, 0.92], [0.3, 0.95], [0.47, 1.08], [0.68, 1.24], [0.8, 1.17], [1.02, 1.09]] as const;
  let i = 1;
  while (i < line.length - 1 && line[i]![0] < x) i++;
  const [x0, y0] = line[i - 1]!, [x1, y1] = line[i]!, back = y0 + (y1 - y0) * Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  const saddle = 1 - (back - y) / (x > 0.6 ? 0.075 : 0.17), tip = (-0.84 - x) * 7;
  return Math.min(1, Math.max(0, Math.max(saddle, tip) + 0.7 * (noise(x * 6, y * 6, z * 6) - 0.5)));
}

export default defineModel(() => model({ wolf: part(body(), finish.matte('#77736d', { name: 'fur' }), { smooth: 180 }) }));
