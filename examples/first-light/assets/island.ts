// The island, modelled with Kiln: terrain, a lighthouse in separate storeys, houses, a windmill, trees, rocks, boats, a
// pier and a gull, and where every tree, house and rock stands. Built with z up, as surveyed; every part is turned to
// three.js's y up at the end, and placements are given in three.js axes.
import { fbm as kilnFbm, finish, form, model, outline, part, random, type Finish, type Form, type Part, type Vec2, type Vec3 } from 'kinelume/kiln';

export interface Placement { at: Vec3; turn: number; kind: number; size: number }
export interface Places {
  trees: Placement[]; houses: Placement[]; rocks: Placement[];
  spots: { lighthouse: Vec3; mill: Vec3; harbour: Vec3; pier: { at: Vec3; turn: number } };
}

const look = (name: string, color: string, rough: number, more: Partial<Finish> = {}): Finish => ({ ...finish.plastic(color, { rough, name }), ...more });
const WHITE = look('plaster', '#f1e9dc', 0.75);
const RED = look('red_paint', '#c23a2a', 0.45);
const ROOF = [look('roof_a', '#b4512f', 0.7), look('roof_b', '#3f5266', 0.6), look('roof_c', '#8c3b2c', 0.7)];
const WALL = [look('wall_a', '#f0e4cf', 0.8), look('wall_b', '#e3b98a', 0.8), look('wall_c', '#c9d6d6', 0.8), look('wall_d', '#e2a08a', 0.8)];
const WINDOW = finish.glow('#ffc470', 1, { base: '#1c2733', name: 'window' });
const WOOD = look('wood', '#6f4a2d', 0.8);
const DARK = finish.metal('#22262c', { rough: 0.4, name: 'dark_metal' });
const LAMP = finish.glow('#ffe3b0', 1, { base: '#ffffff', name: 'lamp' });
const GLASS = look('lantern_glass', '#ffffff', 0.02);
const STONE = look('stone', '#8d8377', 0.9);
const SAIL = look('sail', '#f6efe2', 0.8);
const HULL = look('hull', '#24476b', 0.45);
const PINE = look('pine', '#2f5a3a', 0.9);
const LEAF = look('leaf', '#5f8a3c', 0.9);
const CYPRESS = look('cypress', '#3c6a3e', 0.9);
const LAND = look('land', '#7fa04f', 0.95);

const TAU = Math.PI * 2;
const DEG = 180 / Math.PI;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Kiln's fBm is normalised to about [-1, 1]; the island was tuned for a fractal about 1.8 times as strong. */
const fbm = (x: number, y: number, octaves = 5, z = 0) => 1.8 * kilnFbm(x, y, z, octaves);

/** Height of the land at (x, y), z up. */
export function height(x: number, y: number) {
  const r = Math.hypot(x, y), a = Math.atan2(y, x);
  let edge = 5.6 + 1.1 * fbm(Math.cos(a) * 1.3, Math.sin(a) * 1.3, 3, 4.2) + 0.35 * fbm(x * 0.9, y * 0.9, 3, 8);
  // A bay bitten out of the south-east shore, where the village is.
  edge -= 2 * Math.exp(-(((a + 0.72) / 0.36) ** 2));
  const land = ss(1.08, 0.7, r / edge);
  let h = -1.5 + 1.72 * land + 0.4 * land * Math.max(-0.3, fbm(x * 0.45, y * 0.45, 5));
  // The wooded hill behind the village.
  h += 1.35 * land * Math.exp(-((x - 1.3) ** 2 + (y - 2.3) ** 2) / 3.6);
  // The headland: a plateau with cliffs, for the lighthouse.
  const q = Math.hypot((x + 2.7) * 0.9, (y - 0.9) * 0.8) + 0.45 * fbm(x * 1.1, y * 1.1, 4, 2);
  const top = 1.75 + 0.1 * fbm(x, y, 3);
  const k = ss(1.95, 1.25, q);
  h = h * (1 - k) + Math.max(h, top) * k;
  // Rock ledges on the steep parts.
  if (k > 0.02 && k < 0.98) {
    const step = 0.22, f = h / step;
    const ledge = (Math.floor(f) + ss(0.25, 0.75, f - Math.floor(f))) * step;
    h = h * 0.35 + ledge * 0.65 + 0.05 * fbm(x * 4, y * 4, 3);
  }
  return h;
}
const upright = (x: number, y: number, e = 0.06) => {
  const n: Vec3 = [height(x - e, y) - height(x + e, y), height(x, y - e) - height(x, y + e), 2 * e];
  return n[2] / Math.hypot(...n);
};

// Parts are modelled z up; `p` turns them to three.js's y up.
const up = (f: Form) => f.rotate(-90);
const p = (forms: Form | Form[], finishing: Finish, smooth = 32): Part => part((Array.isArray(forms) ? forms : [forms]).map(up), finishing, { smooth });
const flat = (forms: Form | Form[], finishing: Finish) => p(forms, finishing, 0);
const lathe = (profile: Vec2[], segments = 64, closed = false) => form.lathe(profile, { segments, closed, axis: 'z' });
const box = (x: number, y: number, z: number, bevel = 0) => form.box(x, y, z, { bevel, segments: 2 });
const tube = (points: Vec3[], radius: number | number[], sides = 8, closed = false) => form.tube(points, radius, { sides, closed });

function lighthouse() {
  const storeys: Record<string, ReturnType<typeof model>> = {};
  storeys.lh_0 = model({ plinth: p(lathe([[0, 0], [0.62, 0], [0.62, 0.12], [0.56, 0.16], [0.5, 0.2], [0, 0.2]], 64), STONE) });
  const R = (z: number) => 0.46 - 0.2 * (z / 2.6);
  for (const k of range(5)) {
    const z0 = 0.2 + k * 0.5, z1 = 0.2 + (k + 1) * 0.5;
    const parts: Record<string, Part> = { wall: p(lathe([[R(z0) - 0.05, z0], [R(z0), z0], [R(z1), z1], [R(z1) - 0.05, z1]], 64, true), k % 2 ? RED : WHITE) };
    if (k === 1 || k === 3) parts.window = flat(box(0.1, 0.05, 0.17, 0.01).move(0, -R(z0 + 0.25) + 0.005, z0 + 0.25), WINDOW);
    if (k === 0) {
      parts.door = flat(box(0.2, 0.06, 0.34, 0.015).move(0, -R(0.4), 0.37), WOOD);
      parts.lintel = flat(box(0.26, 0.08, 0.05, 0.01).move(0, -R(0.4), 0.56), STONE);
    }
    storeys[`lh_${k + 1}`] = model(parts);
  }
  const ring = (z: number) => range(64).map((i): Vec3 => [0.42 * Math.cos((TAU * i) / 64), 0.42 * Math.sin((TAU * i) / 64), z]);
  storeys.lh_6 = model({
    deck: p(lathe([[0.2, 2.7], [0.3, 2.7], [0.42, 2.8], [0.44, 2.82], [0.44, 2.86], [0, 2.86]], 64), DARK),
    rails: p([tube(ring(3.04), 0.009, 6, true), tube(ring(2.95), 0.006, 6, true)], DARK, 60),
    posts: p(range(16).map((i) => {
      const a = (TAU * i) / 16;
      return tube([[0.42 * Math.cos(a), 0.42 * Math.sin(a), 2.85], [0.42 * Math.cos(a), 0.42 * Math.sin(a), 3.04]], 0.008, 6);
    }), DARK),
  });
  storeys.lh_7 = model({
    base: p(lathe([[0, 2.86], [0.23, 2.86], [0.23, 2.94], [0, 2.94]], 48), WHITE),
    bars: p(range(8).map((i) => {
      const a = (TAU * i) / 8;
      return tube([[0.21 * Math.cos(a), 0.21 * Math.sin(a), 2.93], [0.21 * Math.cos(a), 0.21 * Math.sin(a), 3.28]], 0.01, 6);
    }), DARK),
  });
  storeys.lh_lamp = model({ lamp: p(lathe([[0, 2.98], [0.07, 2.99], [0.1, 3.06], [0.11, 3.1], [0.1, 3.15], [0.07, 3.22], [0, 3.23]], 32), LAMP) });
  storeys.lh_glass = model({ glass: p(lathe([[0.2, 2.94], [0.2, 3.28]], 48), GLASS) });
  storeys.lh_8 = model({ dome: p(lathe([[0, 3.27], [0.27, 3.27], [0.28, 3.29], [0.25, 3.33], [0.18, 3.43], [0.08, 3.5], [0.03, 3.52], [0.03, 3.57], [0.05, 3.6], [0.03, 3.63], [0.008, 3.66], [0.005, 3.82], [0, 3.82]], 48), RED) });
  return storeys;
}

function house(w: number, d: number, h: number, roof: number, wall: Finish, roofing: Finish) {
  const s = 25;
  const front = outline.polygon([[-w / 2, 0], [w / 2, 0], [w / 2, h], [0, h + roof], [-w / 2, h]]).round(0.008, 2);
  const slope = Math.atan2(roof, w / 2) * DEG, length = Math.hypot(w / 2, roof) + 0.07;
  const windows: Form[] = [];
  for (const x of w < 0.36 ? [-w * 0.22] : [-w * 0.28, -w * 0.02]) windows.push(box(0.06, 0.02, 0.07).move(x, -d / 2, h * 0.55));
  if (h > 0.3) for (const x of [-w * 0.22, w * 0.22]) windows.push(box(0.055, 0.02, 0.065).move(x, -d / 2, h * 0.86));
  windows.push(box(0.05, 0.02, 0.05).move(0, -d / 2, h + roof * 0.35));
  for (const side of [-1, 1]) for (const y of [-d * 0.22, d * 0.22]) windows.push(box(0.02, 0.06, 0.07).move((side * w) / 2, y, h * 0.55));
  return model({
    body: p(front.extrude(d, { bevel: 0.008 }).rotate(90), wall, s),
    roof: p([-1, 1].map((side) => box(length, d + 0.1, 0.035, 0.008).rotate(0, side * slope, 0).move(side * (w / 4 + 0.012), 0, h + roof / 2 + 0.005)), roofing, s),
    chimney: p(box(0.06, 0.06, 0.2, 0.006).move(w * 0.22, d * 0.2, h + roof * 0.85), STONE, s),
    door: p(box(0.075, 0.03, 0.14, 0.006).move(w * 0.18, -d / 2, 0.07), WOOD, s),
    windows: p(windows, WINDOW, s),
  });
}

/** A rough ball: rocks, bushes. `detail` 1 is 80 faces, 3 is 320. */
function blob(r: number, seed: number, squash = 1, detail = 1, rough = 0.22) {
  return form.blob(r, { detail }).warp((v) => {
    v.multiplyScalar(1 + rough * kilnFbm((v.x * 1.6) / r + seed, (v.y * 1.6) / r, (v.z * 1.6) / r, 3) * 1.8);
    v.z *= squash;
  });
}

function pine(seed: number, tiers: number) {
  const rng = random(seed);
  return model({
    trunk: p(lathe([[0, 0], [0.035, 0], [0.02, 0.3], [0, 0.3]], 8), WOOD),
    tiers: p(range(tiers).map((i) => {
      const t = i / tiers, R0 = 0.2 * (1 - t * 0.72), z = 0.14 + i * 0.125;
      return lathe([[0, z + 0.22], [R0 * 0.42, z + 0.1], [R0, z - 0.02], [R0 * 0.75, z + 0.01], [0, z + 0.05]], 14).warp((v) => {
        if (Math.hypot(v.x, v.y) <= R0 * 0.6) return;
        const k = 1 + rng.range(-0.2, 0.2);
        v.x *= k; v.y *= k; v.z += rng.range(-0.03, 0.015);
      });
    }), PINE, 70),
  });
}

/** A boat's hull: a lofted half-ellipse, closed at the stern and given a thickness. */
function hull(L: number, W: number, H: number) {
  const rows = range(17).map((i) => {
    const t = i / 16, x = -L / 2 + L * t;
    const half = (W / 2) * Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.78)) ** 0.7;
    const lift = 0.25 * H * (2 * t - 1) ** 2 + 0.25 * H * Math.max(0, t - 0.6);
    return range(13).map((j): Vec3 => {
      const a = (Math.PI * j) / 12;
      return [x, -half * Math.cos(a), lift + H * (1 - Math.sin(a) ** 0.8)];
    });
  });
  // The stern faces back, the way the hull's sides face out.
  return form.loft(rows).merge(form.polygon(rows[0]!).flip()).thicken(0.02);
}

/** A sail through three corners, bellied out sideways by `belly`. */
function sail([a, b, c]: [Vec3, Vec3, Vec3], belly: number) {
  return form.patch((u, v) => {
    const at = (k: number) => a[k]! * (1 - u) + (b[k]! * (1 - v) + c[k]! * v) * u;
    return [at(0), at(1) + belly * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.max(0.05, v)), at(2)];
  }, { cells: [8, 8] });
}

export function island() {
  const rng = random(11);
  // ---- terrain: a fine grid in three.js axes (y up, z towards the south), cut off under the water ----
  const terrain = form.grid(15, 15, { cells: [300, 300], height: (x, z) => height(x, -z), keep: (_x, _z, y) => y > -1.35 });

  const mill = model({
    tower: p(lathe([[0, 0], [0.3, 0], [0.29, 0.04], [0.2, 0.78], [0.215, 0.8], [0.215, 0.83], [0, 0.83]], 48), WHITE, 30),
    cap: p(lathe([[0, 0.83], [0.23, 0.83], [0.23, 0.87], [0.18, 0.99], [0.08, 1.07], [0, 1.09]], 48), ROOF[1]!, 30),
    door: p(box(0.13, 0.04, 0.24, 0.008).move(0, -0.285, 0.12), WOOD, 30),
    window: p(box(0.07, 0.03, 0.09).move(0, -0.24, 0.5), WINDOW, 30),
    axle: p(tube([[0, -0.1, 0.93], [0, -0.34, 0.93]], 0.03, 12), WOOD, 30),
  });
  const blade = (a: number, f: Form) => f.rotate(0, a, 0);
  const sails = model({
    hub: p(lathe([[0, -0.04], [0.05, -0.04], [0.05, 0.04], [0, 0.04]], 20).rotate(90), DARK),
    arms: flat(range(4).map((k) => blade(k * 90 + 0.3 * DEG, box(0.03, 0.025, 0.72).move(0, 0, 0.36))), WOOD),
    cloth: flat(range(4).map((k) => blade(k * 90 + 0.3 * DEG, box(0.16, 0.008, 0.52).move(0.085, 0, 0.44))), SAIL),
    bars: flat(range(4).flatMap((k) => range(5).map((j) => blade(k * 90 + 0.3 * DEG, box(0.17, 0.016, 0.012).move(0.085, -0.004, 0.2 + j * 0.12)))), WOOD),
  });

  const trunk = (r: number, top: number, h: number) => p(lathe([[0, 0], [r, 0], [top, h], [0, h]], 8), WOOD);
  const trees = {
    tree_0: pine(1, 5),
    tree_1: pine(2, 4),
    tree_2: model({
      trunk: trunk(0.035, 0.025, 0.25),
      leaves: p(([[0, 0, 0.36, 0.17, 1], [0.1, 0.03, 0.3, 0.12, 2], [-0.09, 0.05, 0.31, 0.12, 3], [0, -0.09, 0.32, 0.12, 4], [0.03, 0.04, 0.46, 0.11, 5]] as const)
        .map(([x, y, z, r, s]) => blob(r, s * 3.1, 0.9).move(x, y, z)), LEAF, 80),
    }),
    tree_3: model({ trunk: trunk(0.02, 0.015, 0.12), leaves: p(blob(0.1, 7.7, 3, 3, 0.16).move(0, 0, 0.37), CYPRESS, 80) }),
  };
  const rocks = Object.fromEntries(range(3).map((k) => [`rock_${k}`, model({ stone: flat(blob(0.2, 20 + k * 5, 0.7, 1, 0.55), STONE) })]));

  const pier = model({
    planks: flat(range(15).map((i) => box(0.07, 0.26, 0.02, 0.003).rotate(0, 0, rng.range(-0.03, 0.03) * DEG).move(i * 0.078, 0, 0.13 + rng.range(-0.004, 0.004))), WOOD),
    piles: p(range(5).flatMap((i) => [-0.12, 0.12].map((y) => tube([[i * 0.27, y, -0.7], [i * 0.27, y, 0.2]], 0.016))), WOOD),
  });
  const wing = (s: number) => {
    const outlinePoints: Vec2[] = [[0.05, 0], [0.065, 0.1], [0.03, 0.22], [-0.03, 0.3], [-0.02, 0.2], [-0.015, 0.1], [-0.03, 0]];
    return model({ wing: p(form.polygon(outlinePoints.map(([x, y]): Vec3 => [x, s * y, 0.006 * Math.sin(y * 12)])).thicken(0.005, { centre: true }), SAIL) });
  };

  const parts = model({
    terrain: model({ land: part(terrain, LAND, { smooth: 180 }) }),
    ...lighthouse(),
    house_0: house(0.34, 0.42, 0.22, 0.16, WALL[0]!, ROOF[0]!),
    house_1: house(0.42, 0.36, 0.34, 0.17, WALL[1]!, ROOF[2]!),
    house_2: house(0.3, 0.5, 0.2, 0.18, WALL[2]!, ROOF[1]!),
    house_3: house(0.38, 0.4, 0.36, 0.2, WALL[3]!, ROOF[0]!),
    mill,
    mill_sails: sails,
    ...trees,
    ...rocks,
    sailboat: model({
      hull: p(hull(0.9, 0.28, 0.16), HULL, 50),
      deck: flat(box(0.62, 0.17, 0.015, 0.004).move(-0.02, 0, 0.12), WOOD),
      spars: p([tube([[0.06, 0, 0.1], [0.06, 0, 1.12]], 0.011), tube([[0.06, 0, 0.26], [-0.4, 0, 0.25]], 0.008)], WOOD),
      sails: p([sail([[0.05, 0, 1.08], [0.05, 0, 0.28], [-0.4, 0, 0.27]], 0.07), sail([[0.07, 0, 0.98], [0.44, 0, 0.2], [0.09, 0, 0.24]], 0.06)], SAIL, 80),
    }),
    rowboat: model({
      hull: p(hull(0.36, 0.15, 0.08), RED, 50),
      seats: flat([0, -0.09].map((x) => box(0.03, 0.12, 0.01).move(x, 0, 0.06)), WOOD),
    }),
    pier,
    gull_body: model({ body: p(tube([[0.12, 0, 0], [0.09, 0, 0.005], [0.04, 0, 0.01], [-0.04, 0, 0.006], [-0.1, 0, 0], [-0.14, 0, 0]], [0.004, 0.014, 0.022, 0.02, 0.01, 0.004], 10), SAIL, 80) }),
    gull_left: wing(1),
    gull_right: wing(-1),
  });

  return { model: parts, places: place(rng) };
}

/** Where things stand, in three.js axes. Houses face the harbour; trees keep to gentle ground, thickest on the hill. */
function place(rng: ReturnType<typeof random>): Places {
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  const three = (x: number, y: number, z: number): Vec3 => [round(x), round(z), round(-y)];
  const LH = [-2.75, 0.75] as const, MILL = [0.55, 2.2] as const, HARBOUR = [3.1, -2.55] as const;
  const taken: [number, number, number][] = [[LH[0], LH[1], 0.95], [MILL[0], MILL[1], 0.55]];
  const free = (x: number, y: number, r: number) => taken.every(([a, b, c]) => (x - a) ** 2 + (y - b) ** 2 > (r + c) ** 2);
  const places: Places = { trees: [], houses: [], rocks: [], spots: {} as Places['spots'] };

  for (let i = 0; i < 9000 && places.houses.length < 26; i++) {
    const a = rng.range(0, TAU), r = 2.75 * Math.sqrt(rng());
    const x = HARBOUR[0] - 0.9 + r * Math.cos(a), y = HARBOUR[1] + 1 + r * Math.sin(a);
    const h = height(x, y);
    if (!(h > 0.14 && h < 1) || upright(x, y) < 0.9 || !free(x, y, 0.27)) continue;
    taken.push([x, y, 0.27]);
    const ground = Math.min(...[-0.18, 0.18].flatMap((dx) => [-0.18, 0.18].map((dy) => height(x + dx, y + dy)))) - 0.01;
    places.houses.push({ at: three(x, y, ground), turn: round(Math.atan2(HARBOUR[1] - y, HARBOUR[0] - x) + Math.PI / 2 + rng.range(-0.25, 0.25)), kind: rng.int(4), size: round(rng.range(0.9, 1.12)) });
  }
  const weighted = (weights: number[]) => {
    let pick = rng() * weights.reduce((s, w) => s + w, 0);
    for (const [i, w] of weights.entries()) if ((pick -= w) < 0) return i;
    return weights.length - 1;
  };
  for (let i = 0; i < 60000 && places.trees.length < 1150; i++) {
    const x = rng.range(-6, 6), y = rng.range(-6, 6);
    const h = height(x, y);
    if (h < 0.2 || upright(x, y) < 0.8 || !free(x, y, 0.07)) continue;
    const wood = fbm(x * 0.7, y * 0.7, 3, 12) + 0.9 * Math.exp(-((x - 1.3) ** 2 + (y - 2.6) ** 2) / 3)
      - (Math.hypot(x - 2.3, y + 1.6) < 1.9 ? 0.55 : 0) - (h > 1.6 && x < -1 ? 0.5 : 0);
    if (wood < rng.range(-0.15, 0.45)) continue;
    taken.push([x, y, 0.075]);
    const kind = weighted(h < 0.45 ? [1, 1, 5, 2] : [6, 5, 2, 0.4]);
    places.trees.push({ at: three(x, y, h - 0.02), turn: round(rng.range(0, 6.28)), kind, size: round(rng.range(0.6, 1.15)) });
  }
  for (let i = 0; i < 20000 && places.rocks.length < 130; i++) {
    const x = rng.range(-7, 7), y = rng.range(-7, 7);
    const h = height(x, y);
    const near = Math.hypot(x + 2.7, y - 0.9) < 2.6;
    if (!(h > -0.35 && h < 0.12) || (!near && rng() < 0.75)) continue;
    places.rocks.push({ at: three(x, y, h), turn: round(rng.range(0, 6.28)), kind: rng.int(3), size: round(rng.range(0.35, near ? 1.9 : 0.9)) });
  }
  // The pier starts where the bay's shore meets the water, heading out to sea.
  const len = Math.hypot(...HARBOUR), d = [HARBOUR[0] / len, HARBOUR[1] / len] as const;
  const s = range(340).map((i) => (i + 60) * 0.02).find((t) => height(d[0] * t, d[1] * t) < 0.06) ?? 4;
  places.spots = {
    lighthouse: three(LH[0], LH[1], height(...LH) - 0.04),
    mill: three(MILL[0], MILL[1], height(...MILL) - 0.05),
    harbour: three(HARBOUR[0], HARBOUR[1], 0),
    pier: { at: three(d[0] * (s - 0.1), d[1] * (s - 0.1), 0), turn: round(Math.atan2(d[1], d[0])) },
  };
  return places;
}
