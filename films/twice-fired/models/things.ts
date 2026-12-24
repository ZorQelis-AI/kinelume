// What stands around the bearer: the potter's kiln and her tongs, her pots, and the great jars and pillars of the way up.
import { form, finish, model, noise, outline, part, path, random, repeat, ring, type Finish, type Form, type Place, type Vec2, type Vec3 } from 'kinelume/kiln';

export const STUFF = {
  brick: finish.surface('terracotta', { name: 'brick', color: '#94553a', second: '#3c2018', scale: 0.16, amount: 0.75, rough: [0.92, 0.15], bump: 0.6 }),
  soot: finish.surface('terracotta', { name: 'soot', color: '#5b382a', second: '#1b1210', scale: 0.2, amount: 0.9, rough: [0.95, 0.1], bump: 0.6 }),
  mortar: finish.surface('concrete', { name: 'mortar', color: '#57483d', scale: 0.2, bump: 0.5 }),
  iron: finish.surface('cast iron', { name: 'iron', scale: 0.05, edges: [0.7, 0.012] }),
  jar: finish.surface('terracotta', { name: 'jar', color: '#a4623f', second: '#6d3f2a', scale: 0.12 }),
  dark: finish.surface('porcelain', { name: 'dark', color: '#2b3336', second: '#5d4a38', rough: [0.3, 0.2] }),
  board: finish.surface('oak', { name: 'board', color: '#6a4a30', second: '#33211a', scale: 0.035, edges: [0.5, 0.02] }),
} satisfies Record<string, Finish>;

export const ARCH = { half: 0.7, spring: 0.86, deep: 2.6 };
const inArch = (x: number, y: number, more = 0) => (y < ARCH.spring ? Math.abs(x) < ARCH.half + more : Math.hypot(x, y - ARCH.spring) < ARCH.half + more);

/** The potter's kiln: a front of bricks round an arch, and the vault behind it. The floor of the fire is y = 0. */
export function kiln() {
  const rng = random(5), brick = form.box(0.3, 0.1, 0.18).bevel(0.012), wedge = form.box(0.105, 0.27, 0.24).bevel(0.012).taper(1.16, 'y');
  const wall: Place[] = [], jitter = (s: number) => (rng() - 0.5) * s;
  for (let row = -5; row < 21; row++) for (let i = -9; i <= 9; i++) {
    const x = (i + (row % 2 ? 0.5 : 0)) * 0.315, y = row * 0.115 + 0.055;
    if (inArch(x, y, 0.3) || inArch(x - 0.13, y, 0.26) || inArch(x + 0.13, y, 0.26)) { if (y > 0) continue; }
    wall.push({ at: [x + jitter(0.012), y + jitter(0.006), -0.09 + jitter(0.035)], turn: [jitter(1.5), jitter(2.5), jitter(1.6)] });
  }
  const stones: Place[] = Array.from({ length: 21 }, (_, i) => { const a = ((i / 20) * 180 * Math.PI) / 180, r = ARCH.half + 0.145; return { at: [Math.cos(a) * r, ARCH.spring + Math.sin(a) * r, -0.02 + jitter(0.03)] as Vec3, turn: [0, 0, (a * 180) / Math.PI - 90 + jitter(1.5)] as Vec3 }; });
  for (const s of [-1, 1]) for (let k = 0; k < 7; k++) stones.push({ at: [s * (ARCH.half + 0.145), 0.06 + k * 0.122, -0.02 + jitter(0.03)], turn: [0, 0, 90 * s + jitter(2)] });
  // The vault: rings of bricks from front to back, seen from inside.
  const vault: Place[] = [], lying = form.box(0.2, 0.13, 0.3).bevel(0.012);
  for (let k = 0; k < 9; k++) {
    const z = -0.32 - k * 0.31;
    for (let i = 0; i <= 13; i++) { const a = (i / 13) * Math.PI, r = ARCH.half + 0.075; vault.push({ at: [Math.cos(a) * r, ARCH.spring + Math.sin(a) * r, z + jitter(0.015)], turn: [0, 0, (a * 180) / Math.PI - 90 + jitter(2)] }); }
    for (const s of [-1, 1]) for (let y = 0; y < 5; y++) vault.push({ at: [s * (ARCH.half + 0.075), 0.08 + y * 0.175, z + (y % 2) * 0.12 + jitter(0.015)], turn: [0, 0, 90 + jitter(2)] });
  }
  const back: Place[] = [];
  for (let row = 0; row < 12; row++) for (let i = -4; i <= 4; i++) back.push({ at: [(i + (row % 2) * 0.5) * 0.212, 0.065 + row * 0.142, -ARCH.deep - 0.3 + jitter(0.03)], turn: [0, jitter(2), jitter(1.5)] });
  const floor: Place[] = [];
  for (let k = 0; k < 16; k++) for (let i = -3; i <= 3; i++) floor.push({ at: [(i + (k % 2) * 0.5) * 0.315, -0.05 + jitter(0.012), 0.42 - k * 0.19], turn: [jitter(1.5), jitter(1.5), 0] });
  return model({
    wall: repeat(part(brick, STUFF.brick), wall), arch: repeat(part(wedge, STUFF.brick), stones), vault: repeat(part(lying, STUFF.soot), [...vault, ...back]), floor: repeat(part(brick, STUFF.soot), floor),
    filling: part([
      outline.rect(6.2, 3.2).move(0, 1.0).hole(outline.rect(ARCH.half * 2 + 0.2, ARCH.spring + 1.4).move(0, ARCH.spring / 2 - 0.6), outline.circle(ARCH.half + 0.1).move(0, ARCH.spring)).extrude(0.1).move(0, 0, -0.13),
      form.box(2.6, 0.5, 0.9).move(0, -0.36, 0.05),
    ], STUFF.mortar),
  });
}

/** Coals that a fire has left: each lump at its own place, larger ones below. */
export const coals = (count: number, [w, h, d]: Vec3, seed = 1): Place[] => {
  const rng = random(seed);
  return Array.from({ length: count }, () => { const a = rng() * Math.PI * 2, r = Math.sqrt(rng()), y = rng() ** 1.6 * (1 - r * r); return { at: [Math.cos(a) * r * w, y * h, Math.sin(a) * r * d] as Vec3, turn: [rng() * 360, rng() * 360, rng() * 360] as Vec3, scale: (0.55 + rng() * 0.8) * (1.15 - y * 0.4) }; });
};
export const lump = () => form.blob(0.075, { detail: 3 }).displace({ amount: 0.035, scale: 0.06, seed: 2, octaves: 3 }).scale(1.25, 0.85, 1);

/** The potter's tongs. They close on something at the origin; the handles go off along +z. */
export const tongs = () => {
  const half = (s: number) => form.sweep(outline.rect(0.012, 0.02, { round: 0.004 }), path.through([[s * 0.036, 0, -0.03], [s * 0.043, 0, 0.02], [s * 0.028, 0, 0.12], [-s * 0.004, 0.0, 0.34], [-s * 0.032, 0, 0.7], [-s * 0.04, 0, 1.5]]).points);
  return model({ arms: part([half(1), half(-1).move(0, 0.013, 0), form.cylinder(0.014, 0.05).move(0, 0.006, 0.325)], STUFF.iron, { smooth: 40 }) });
};

const JARS: Record<string, Vec2[]> = {
  tall: [[0, 0], [0.3, 0], [0.34, 0.06], [0.52, 0.5], [0.56, 0.9], [0.46, 1.32], [0.25, 1.6], [0.2, 1.74], [0.24, 1.88], [0.31, 1.93]],
  round: [[0, 0], [0.34, 0], [0.4, 0.05], [0.68, 0.42], [0.72, 0.74], [0.55, 1.05], [0.36, 1.17], [0.37, 1.26], [0.45, 1.31]],
  bowl: [[0, 0], [0.22, 0], [0.24, 0.07], [0.52, 0.28], [0.68, 0.55], [0.72, 0.62]],
};
/** A thrown pot with a wall: `size` is its height in units. */
export function jar(kind: keyof typeof JARS, size: number, { wall = 0.045, segments = 96 } = {}): Form {
  const outer = JARS[kind]!, s = size / outer.at(-1)![1], line = outer.map(([r, y]): Vec2 => [r * s, y * s]), t = wall * s;
  const inner = line.slice(1).reverse().map(([r, y], i, all): Vec2 => [Math.max(0.001, r - t), i === all.length - 1 ? t : Math.max(t, y)]);
  return form.lathe([...line, ...inner, [0, t]], { segments, smooth: 5 });
}

/** A pillar of the old hall: drums of stone, fluted, on a square foot. */
export const PILLAR = { r: 0.62, drum: 1.35 };
export const drum = (h = PILLAR.drum, seed = 0) => outline.circle(PILLAR.r, { segments: 80 }).hole(...ring(16, PILLAR.r + 0.035, { axis: 'z' }).map((p) => outline.circle(0.085, { segments: 14 }).move(p.at![0], p.at![1]))).extrude(h - 0.02).rotate(90, 0, 0)
  .refine(0.16).warp((p) => { const n = noise(p.x * 2 + seed * 9, p.y * 2, p.z * 2) - 0.5; p.x *= 1 + n * 0.03; p.z *= 1 + n * 0.03; }).simplify(0.0025);
