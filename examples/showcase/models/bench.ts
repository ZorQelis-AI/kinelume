// The optical bench: a slotted rail, carriers that clamp to it, a lamp, frames, a lens barrel with an iris, a film gate
// and three screens. Light runs along +x at y = 0; the rail's top is at RAIL.
import { form, model, outline, part, repeat, typeface, type Form, type Vec2, type Vec3 } from 'kinelume/kiln';
import { BLACK, FLARE, GLASS, INK, LIGHT, PORCELAIN, STEEL, facing, range, turned } from './finishes';

export const RAIL = -1.75;
export const GROUND = -2.42;

export async function rail(from: number, to: number, names: { text: string; at: number }[]) {
  const length = to - from, middle = (from + to) / 2;
  // The profile looks along x: a wide foot, side slots and a slot on top, like the real thing.
  const profile = outline.rect(1.5, 0.44, { round: 0.035 })
    .hole(outline.rect(0.2, 0.16).move(0, 0.15), outline.rect(0.42, 0.1).move(0, 0.07), ...[1, -1].map((s) => outline.rect(0.16, 0.12).move(s * 0.7, -0.08)))
    .round(0.012, 3);
  const face = await typeface();
  return model({
    body: part(profile.extrude(length, { bevel: 0 }).rotate(0, 90, 0).move(middle, RAIL - 0.22, 0), INK, { smooth: 20 }),
    ends: part([from, to].map((x) => outline.rect(1.56, 0.5, { round: 0.06 }).extrude(0.06, { bevel: 0.012 }).rotate(0, 90, 0).move(x, RAIL - 0.22, 0)), BLACK),
    // A ruler along the front edge: a long mark every unit, a short one every fifth.
    marks: repeat(part(form.box(0.012, 0.004, 0.16), PORCELAIN), range(Math.floor(length) + 1).map((k): Vec3 => [from + k, RAIL + 0.001, 0.62])),
    ticks: repeat(part(form.box(0.007, 0.004, 0.08), PORCELAIN), range(Math.floor(length * 5) + 1).filter((k) => k % 5).map((k): Vec3 => [from + k / 5, RAIL + 0.001, 0.66])),
    ...(names.length ? { names: part(names.map(({ text, at }) => face.outline(text, { size: 0.2, spacing: 0.01, align: 'left' }).extrude(0.012, { bevel: 0.002 }).move(at, RAIL - 0.17, 0.756)), PORCELAIN) } : {}),
    feet: repeat(part(form.lathe([[0, GROUND], [0.26, GROUND], [0.26, GROUND + 0.05], [0.14, GROUND + 0.1], [0.12, RAIL - 0.44], [0, RAIL - 0.44]], { segments: 48 }), STEEL), range(Math.floor(length / 5) + 1).flatMap((k) => [0.5, -0.5].map((z): Vec3 => [from + 0.8 + k * 5, 0, z]))),
  });
}

/** A knob with a milled edge, facing the viewer. */
const knob = (r: number, depth: number) => outline.gear({ teeth: 36, module: (2 * r) / 38 }).round(0.004, 2).extrude(depth, { bevel: 0.012 });

/** A clamp on the rail with a post up to `top`, `aside` from the rail's middle. Centred on x = 0. */
export function carrier(top: number, width = 0.62, aside = 0) {
  return model({
    block: part(form.box(width, 0.24, 1.66, { bevel: 0.03 }).move(0, RAIL + 0.122, 0), BLACK),
    lip: part([1, -1].map((s) => form.box(width, 0.4, 0.1, { bevel: 0.02 }).move(0, RAIL - 0.02, s * 0.81)), BLACK),
    knob: part(knob(0.13, 0.12).move(0, RAIL + 0.03, 0.92), STEEL),
    cap: part(facing([[0, 0], [0.07, 0], [0.07, 0.01], [0, 0.014]], 40).move(0, RAIL + 0.03, 0.98), FLARE),
    post: part(form.cylinder(0.062, top - RAIL - 0.2).move(0, (top + RAIL + 0.2) / 2, aside), STEEL),
    collar: part(form.cylinder(0.12, 0.12, { bevel: 0.02 }).move(0, RAIL + 0.3, aside), INK),
  });
}

/** A picture frame that faces +x, on its carrier; `w` × `h` is its opening. */
export function frame(w: number, h: number, bar = 0.1) {
  const outer = outline.rect(w + bar * 2, h + bar * 2, { round: 0.09 });
  return model({
    frame: part(outer.hole(outline.rect(w, h, { round: 0.03 })).extrude(0.12, { bevel: 0.018 }).rotate(0, 90, 0), BLACK),
    glass: part(form.box(0.012, h, w), GLASS),
    clips: part([1, -1].flatMap((y) => [1, -1].map((z) => form.box(0.17, 0.06, 0.2, { bevel: 0.012 }).move(0, y * (h / 2 + bar * 0.5), z * (w / 2 - 0.3)))), STEEL),
    stand: carrier(-h / 2 - bar),
  });
}

export function lamp() {
  const fins = range(9).flatMap((k): Vec2[] => { const x = -1.75 + k * 0.13; return [[0.62, x], [0.86, x + 0.012], [0.86, x + 0.05], [0.62, x + 0.062]]; });
  return model({
    body: part(turned([[0, -1.95], [0.5, -1.95], [0.58, -1.88], [0.62, -1.8], ...fins, [0.62, -0.5], [0.78, -0.44], [0.8, -0.42], [0.8, 0.02], [0.78, 0.05], [0.66, 0.05], [0.64, 0.02], [0.6, -0.12], [0, -0.12]], 128), BLACK),
    ring: part(turned([[0.79, -0.3], [0.815, -0.29], [0.815, -0.2], [0.79, -0.19]], 128, true), FLARE),
    bulb: part(turned([[0, -0.11], [0.58, -0.11], [0.5, -0.07], [0.3, -0.03], [0, -0.01]], 96), LIGHT, { smooth: 60 }),
    lens: part(turned([[0, -0.02], [0.63, -0.02], [0.5, 0.06], [0.3, 0.12], [0, 0.14]], 96), GLASS, { smooth: 60 }),
    cable: part(form.tube([[-1.9, 0, 0], [-2.3, -0.02, 0], [-2.75, -0.5, -0.1], [-3.0, -1.5, -0.3], [-3.4, -2.25, -0.7], [-4.4, -2.34, -1.3], [-6.5, -2.34, -1.6]].flatMap((p, i, all) => (i ? range(8).map((k) => { const a = all[i - 1]!, t = (k + 1) / 8, s = t * t * (3 - 2 * t); return [a[0]! + (p[0]! - a[0]!) * t, a[1]! + (p[1]! - a[1]!) * s, a[2]! + (p[2]! - a[2]!) * s] as Vec3; }) : [p as Vec3])), 0.07, { sides: 20 }), BLACK, { smooth: 60 }),
    stand: carrier(-0.84, 0.9).move(-0.7, 0, 0),
  });
}

/** Ridges round a turned part. */
const knurl = (r: number, depth: number, n: number, x0: number, x1: number): Form =>
  outline.polygon(range(n * 4).map((i): Vec2 => { const a = (Math.PI * 2 * i) / (n * 4), rr = r + (i % 4 < 2 ? depth : 0); return [rr * Math.cos(a), rr * Math.sin(a)]; }))
    .hole(outline.circle(r - 0.04, { segments: 128 })).extrude(x1 - x0, { bevel: 0.014 }).rotate(0, 90, 0).move((x0 + x1) / 2, 0, 0);

export const IRIS = { blades: 14, inner: 1.0, outer: 1.42, at: -0.62 };
/** The lens: 2.4 long, open 1.1 in radius, engraved round its front ring. */
export async function barrel() {
  const face = await typeface();
  const name = 'KINELUME   ·   1:0.4   ·   KILN   ·   1080 × 1920   ·   ';
  const letters = [...name.replaceAll('·', '/')];
  return model({
    body: part(turned([[1.1, -1.2], [1.42, -1.2], [1.46, -1.16], [1.46, -0.7], [1.54, -0.66], [1.62, -0.6], [1.62, 0.62], [1.7, 0.7], [1.74, 0.74], [1.74, 1.14], [1.7, 1.2], [1.52, 1.2], [1.46, 1.12], [1.3, 0.86], [1.24, 0.5], [1.24, -0.3], [1.1, -0.42]], 160, true), BLACK),
    grip: part(knurl(1.62, 0.05, 90, -0.42, 0.42), INK, { smooth: 20 }),
    band: part(turned([[1.73, 0.84], [1.756, 0.85], [1.756, 0.94], [1.73, 0.95]], 160, true), FLARE),
    rear: part(turned([[1.12, -1.26], [1.36, -1.26], [1.38, -1.2], [1.12, -1.2]], 128, true), STEEL),
    letters: part(letters.flatMap((c, i) => (c.trim() ? [face.outline(c === '/' ? '|' : c, { size: 0.13 }).extrude(0.01).move(0, 1.555, 0).rotate(0, 0, (-360 * i) / letters.length).move(0, 0, 1.205).rotate(0, 90, 0)] : [])), PORCELAIN),
    stand: carrier(-1.45, 1.1),
    yoke: part(turned([[1.5, -0.55], [1.66, -0.55], [1.68, -0.53], [1.68, -0.47], [1.66, -0.45], [1.5, -0.45]], 128, true), STEEL),
  });
}

/** One blade of the iris, in the xy plane, with its pin at the origin: a piece of a ring that swings in over the opening. */
export function blade() {
  const { inner, outer } = IRIS;
  const arc = (r: number, from: number, to: number) => range(41).map((i): Vec2 => { const t = from + ((to - from) * i) / 40; return [r * Math.cos(t), r * Math.sin(t)]; });
  return model({ blade: part(outline.polygon([...arc(outer, -0.12, 2.3), ...arc(inner, 2.3, -0.12)]).extrude(0.008, { bevel: 0.002 }).move(-(inner + outer) / 2, 0, 0), INK) });
}

/** A screen of `w` × `h` that faces +z, its picture on 'glass' (texture coordinates 0 to 1). */
export function screen(w: number, h: number, round: number, bar: number) {
  return model({
    body: part(outline.rect(w + bar * 2, h + bar * 2, { round: round + bar }).extrude(0.16, { bevel: 0.035, bevelSegments: 4 }), BLACK),
    edge: part(outline.rect(w + bar * 2 + 0.012, h + bar * 2 + 0.012, { round: round + bar }).hole(outline.rect(w + bar * 2 - 0.02, h + bar * 2 - 0.02, { round: round + bar })).extrude(0.05, { bevel: 0.01 }), STEEL),
    glass: part(form.polygon(outline.rect(w, h, { round }).loops[0]!.outer).move(0, 0, 0.084), LIGHT, { uv: 'plane' }),
  });
}

/** One length of film: `cells` pictures wide, with its two rows of holes. */
export function film(cells: number, cell: number, height: number) {
  const w = cells * cell, edge = 0.17;
  const holes = range(cells * 4).flatMap((k) => [1, -1].map((s) => outline.rect(cell * 0.12, 0.085, { round: 0.02 }).move(-w / 2 + (k + 0.5) * (cell / 4), s * (height / 2 + edge / 2))));
  return model({
    base: part(outline.rect(w - 0.012, height + edge * 2, { round: 0.02 }).hole(...holes).extrude(0.014), BLACK),
    pictures: part(form.polygon(outline.rect(w - 0.05, height).loops[0]!.outer).move(0, 0, 0.009), LIGHT, { uv: 'plane' }),
  });
}
