// What a drop of rain passes on its way down: a leaf, kelp, fish, jellyfish, and the chimneys of a hot spring in the deep.
import { fbm, finish, form, model, noise, outline, part, random, sdf, type Form } from 'kinelume/kiln';

type V3 = [number, number, number];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A broad leaf, its tip at the origin, its stem towards +x. `half` across is the way from the midrib to the edge. */
export function leaf(length = 5.2, width = 1.15): Form {
  return form.patch((u, v) => {
    const across = v * 2 - 1, along = u, half = width * Math.sin(Math.PI * along ** 0.62) ** 0.85 * (1 - 0.12 * along) + 0.004;
    const x = length * along, droop = -0.06 + 0.62 * Math.sin(along * 1.9) - 0.1 * along * along;
    // The two halves rise from the midrib like a shallow gutter, and swell between the veins.
    const swell = 0.03 * Math.sin((along * 15 - Math.abs(across) * 3.2) * Math.PI) ** 2 * (1 - across * across) * Math.sin(Math.PI * along);
    return [x, droop + 0.2 * half * Math.abs(across) ** 1.4 + swell - 0.05 * Math.exp(-((across * half) ** 2) / 0.002) * Math.sin(Math.PI * Math.min(1, along * 1.2)), across * half];
  }, { cells: [180, 60] });
}

/** One kelp plant, standing at the origin: a stem, blades to every side with a float at the foot of each. */
export function kelp(seed: number, height = 15) {
  const rng = random(seed), blades: Form[] = [], floats: Form[] = [];
  const stem = (y: number): V3 => [0.3 * Math.sin(y * 0.42 + seed), y, 0.3 * Math.cos(y * 0.37 + seed * 2)];
  for (let y = 0.9; y < height; y += rng.range(0.34, 0.56)) {
    const [cx, , cz] = stem(y), turn = rng.range(0, 6.283), long = rng.range(1.3, 2.3) * mix(1, 0.55, y / height), wide = rng.range(0.19, 0.3), curl = rng.range(0.2, 0.75);
    const blade = form.patch((u, v) => {
      const w = wide * Math.sin(Math.PI * u ** 0.55) ** 0.8, s = v * 2 - 1;
      const out = 0.12 + long * u, lift = 0.35 * u - curl * u * u * long * 0.6, wave = 0.05 * Math.sin(u * 17 + y * 5) * s;
      const px = out, py = lift + wave, pz = s * w;
      return [cx + px * Math.cos(turn) - pz * Math.sin(turn), y + py, cz + px * Math.sin(turn) + pz * Math.cos(turn)];
    }, { cells: [14, 2] });
    blades.push(blade);
    floats.push(form.sphere(0.055).scale(1.5, 1, 1).rotate(0, (-turn * 180) / Math.PI, 0).move(cx + 0.1 * Math.cos(turn), y + 0.02, cz + 0.1 * Math.sin(turn)));
  }
  const path = Array.from({ length: 40 }, (_, i) => stem((i / 39) * height));
  return model({
    blades: part(blades, finish.matte('#5d6a1c', { name: 'blade', double: true }), { smooth: 180 }),
    stem: part([form.tube(path, 0.035, { sides: 7 }), ...floats], finish.matte('#7a6a22', { name: 'stem' }), { smooth: 180 }),
  });
}

/** A small silver fish, its nose towards +x. */
export function fish() {
  const body = form.loft(Array.from({ length: 18 }, (_, i) => {
    const u = i / 17, tall = 0.115 * Math.sin(Math.PI * Math.min(1, u * 0.96 + 0.03)) ** 0.75 * (1 - 0.35 * u) + 0.012, thick = tall * 0.42;
    return Array.from({ length: 14 }, (_, k) => { const a = (k / 14) * Math.PI * 2; return [0.5 - u * 0.88, Math.sin(a) * tall, Math.cos(a) * thick] as V3; });
  }), { caps: true, closed: true });
  const fin = (points: [number, number][]) => outline.polygon(points).extrude(0.006);
  return model({
    body: part(body, finish.metal('#b9c7cc', { rough: 0.28, name: 'scale' }), { smooth: 180 }),
    fins: part([fin([[-0.36, 0.0], [-0.6, 0.14], [-0.53, 0.0], [-0.6, -0.14]]), fin([[0.08, 0.1], [-0.02, 0.19], [-0.14, 0.09]]), fin([[-0.02, -0.09], [-0.1, -0.16], [-0.16, -0.075]])], finish.matte('#7d9299', { name: 'fin', double: true })),
  });
}

/** Half the bell of a jellyfish, from the crown (v = 0) to the rim: radius and height. The world makes it beat. */
export const bell = (v: number): [number, number] => { const a = v * 1.72; return [Math.sin(Math.min(a, Math.PI / 2 + 0.15)) ** 0.9 * (1 - 0.05 * Math.max(0, v - 0.85) * 6), Math.cos(a) * 0.78]; };

/** A chimney of a black smoker, `height` tall, grown crooked and crusted. */
export function chimney(seed: number, height: number, girth = 0.5) {
  const rng = random(seed), points: V3[] = [], radii: number[] = [];
  for (let i = 0; i <= 6; i++) { const u = i / 6; points.push([0.22 * Math.sin(u * 4 + seed) * height * 0.16, u * height, 0.2 * Math.cos(u * 3.1 + seed * 1.7) * height * 0.14]); radii.push(girth * mix(1.25, 0.46, u ** 0.7) * rng.range(0.88, 1.12)); }
  const top = points[6]!;
  const spire = [0, 1, 2].map((k) => { const at = points[2 + k]!, turn = rng.range(0, 6.28), up = rng.range(0.7, 1.5); return sdf.limb([at, [at[0] + Math.cos(turn) * girth * 1.1, at[1] + up * 0.45, at[2] + Math.sin(turn) * girth * 1.1], [at[0] + Math.cos(turn) * girth * 1.25, at[1] + up, at[2] + Math.sin(turn) * girth * 1.25]], [girth * 0.42, girth * 0.32, girth * 0.17]); });
  const rock = sdf.blend(0.16, sdf.limb(points, radii), ...spire).subtract(sdf.limb([[top[0], top[1] - 0.5, top[2]], [top[0], top[1] + 1, top[2]]], [girth * 0.2, girth * 0.36]), 0.05)
    .ripple(0.12, (x, y, z) => 0.24 * (fbm(x * 2.6, y * 1.7 + seed, z * 2.6, 4) - 0.5) + 0.05 * Math.sin(y * 9 + 3 * noise(x * 2, y, z * 2)));
  // The crust may break off a crumb or two: only the chimney itself stays.
  const whole = rock.mesh({ detail: 110 }).pieces().sort((a, b) => b.triangles - a.triangles)[0]!, { positions } = whole.toArrays();
  let rim = 0;
  for (let i = 0; i < positions.length; i += 3) if (Math.hypot(positions[i]! - top[0], positions[i + 2]! - top[2]) < girth * 0.7) rim = Math.max(rim, positions[i + 1]!);
  return { form: whole, mouth: [top[0], rim, top[2]] as V3 };
}

/** The floor around the chimneys. */
export const floor = (x: number, z: number) => 1.6 * (fbm(x * 0.13 + 4, 1, z * 0.13, 5) - 0.5) + 0.35 * (fbm(x * 0.9, 7, z * 0.9, 3) - 0.5);

/** Tube worms: white sheaths with red plumes, a clump of them. */
export function worms(seed: number, count = 26) {
  const rng = random(seed), sheaths: Form[] = [], plumes: Form[] = [];
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, 6.28), r = 0.42 * Math.sqrt(rng()), lean = 0.35 + 0.5 * r, h = rng.range(0.5, 1.15), x = Math.cos(a) * r, z = Math.sin(a) * r;
    const path: V3[] = [0, 0.33, 0.66, 1].map((u) => [x + Math.cos(a) * lean * h * u * u * 0.6 + 0.05 * Math.sin(u * 5 + i), u * h, z + Math.sin(a) * lean * h * u * u * 0.6 + 0.05 * Math.cos(u * 4 + i)]);
    sheaths.push(form.tube(path, [0.032, 0.034, 0.036, 0.04], { sides: 9 }));
    const [tx, ty, tz] = path[3]!;
    plumes.push(form.blob(0.062, { detail: 2 }).scale(0.8, 2.3, 0.8).displace({ amount: 0.018, scale: 30, octaves: 2, seed: i }).move(tx, ty + 0.1, tz));
  }
  return model({ sheaths: part(sheaths, finish.matte('#d8d0c2', { name: 'sheath' }), { smooth: 180 }), plumes: part(plumes, finish.matte('#8e1a14', { name: 'plume' }), { smooth: 60 }) });
}
