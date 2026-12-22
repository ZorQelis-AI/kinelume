// A lighthouse on its rock, modelled with Kiln. One unit is about two metres; the sea is y = 0.
import { defineModel, fbm, finish, form, model, noise, outline, part, random, repeat, sdf, type Outline, type Place, type Vec2, type Vec3 } from 'kinelume/kiln';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const DEG = Math.PI / 180;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const WHITE = finish.enamel('#f3f1ec', { coat: 0.25, rough: 0.5, name: 'white' });
const RED = finish.enamel('#ff5a2b', { coat: 0.35, rough: 0.42, name: 'red' });
const STONE = finish.matte('#6d6f72', { name: 'stone' });
const ROCK = finish.matte('#4b4d50', { name: 'rock', double: true });
const GRASS = finish.matte('#5e6650', { name: 'grass', double: true });
const IRON = finish.metal('#22262c', { rough: 0.45, name: 'iron' });
const SLATE = finish.matte('#30343b', { rough: 0.7, name: 'slate' });
const WOOD = finish.matte('#7b6a55', { name: 'wood' });
const GLASS = finish.glass({ name: 'glass' });
const WINDOW = finish.glow('#ffb066', 1, { base: '#1a120a', name: 'window' });
/** What the door and the windows are cut out with. */
const CUT = finish.glow('#ff7a2a', 1, { base: '#2a0d04', name: 'cut' });
const LAMP = finish.glow('#fff1d6', 1, { base: '#fff1d6', name: 'lamp' });

/** Where the ground is flat enough to build on. */
export const TOP = 1.5;
const TOWER = 5.2;
const GALLERY = TOP + TOWER;

/** The land: a rock with steep sides, flat on top, that runs out to a low point where the jetty is. */
export function ground(x: number, z: number) {
  const far = Math.hypot((x + 0.2) / 1.18, z * 1.08);
  const point = Math.hypot((x - 3.6) / 1.5, (z - 1.9) / 0.8);
  const rough = (fbm(x * 0.8 + 4, 0.3, z * 0.8, 5) - 0.5) * 1.5 + (noise(x * 3.1, 7, z * 3.1) - 0.5) * 0.22;
  const cliff = TOP * (1 - ease(2.2, 3.9, far + rough * 0.9)) - 1.2 * ease(3, 5, far);
  const low = 0.5 * (1 - ease(0.6, 1.6, point + rough * 0.35)) - 0.9 * ease(0.9, 2.3, point);
  const flat = 1 - ease(1.6, 2.9, far);
  return Math.max(cliff + rough * 0.34 * (1 - flat), low + rough * 0.1);
}

/** The tower's radius at a height above its foot. */
const girth = (y: number) => 0.62 + 0.4 * (1 - y / TOWER) ** 1.5;
/** A door- or window-shaped outline, its foot on y = 0. */
const arch = (w: number, h: number): Outline => outline.polygon([[-w / 2, 0], [w / 2, 0], ...range(17).map((i): Vec2 => { const a = (Math.PI * i) / 16; return [(w / 2) * Math.cos(a), h - w / 2 + (w / 2) * Math.sin(a)]; })]);
export const WINDOWS = range(4).map((i) => ({ y: 1.25 + i * 0.95, turn: 28 + i * 62 }));

/** The tower's wall between two heights, and what is cut out of it: the door and four windows that climb round. */
function turned() {
  const bands = [0, 1.02, 1.9, 2.86, 3.7, 4.56, TOWER];
  const holes = [
    arch(0.44, 0.86).extrude(1).move(0, 0.02, 1),
    ...WINDOWS.map(({ y, turn }) => arch(0.2, 0.4).extrude(1).move(0, y, 0.9).rotate(0, turn, 0)),
  ];
  const wall = (from: number, to: number, grow = 0) => {
    const at = range(9).map((i) => from + ((to - from) * i) / 8);
    return form.lathe([...at.map((y): Vec2 => [girth(y) + grow, y]), ...[...at].reverse().map((y): Vec2 => [girth(y) - 0.14, y])], { segments: 128, closed: true });
  };
  return { bands, holes, wall };
}

function tower() {
  const { bands, holes, wall } = turned();
  const section = (red: boolean) => bands.slice(1).flatMap((to, i) => (i % 2 === (red ? 1 : 0) ? [wall(bands[i]!, to).subtract(...holes)] : []));
  const sill = form.box(0.3, 0.05, 0.1, { bevel: 0.012 });
  return model({
    plinth: part(form.lathe([[0, -0.6], [1.24, -0.6], [1.24, 0.06], [1.2, 0.1], [1.1, 0.12], [0, 0.12]], { segments: 96 }).subtract(form.box(0.5, 0.5, 0.6).move(0, 0.26, 1.2)), STONE),
    white: part(section(false), WHITE), red: part(section(true), RED),
    inside: part(form.lathe([[0.02, 0.1], [0.72, 0.1], [0.44, TOWER - 0.1], [0.02, TOWER - 0.1]], { segments: 48, closed: true }), WINDOW),
    door: part(arch(0.4, 0.83).extrude(0.05, { bevel: 0.01 }).move(0, 0.03, 0.93), IRON),
    sills: repeat(part(sill, STONE), WINDOWS.map(({ y, turn }): Place => ({ at: [Math.sin(turn * DEG) * (girth(y) + 0.02), y - 0.03, Math.cos(turn * DEG) * (girth(y) + 0.02)], turn: [0, turn, 0] }))),
  });
}

function gallery() {
  const R = 1.06, posts = 24;
  const bracket = outline.polygon([[0, 0], [0.42, 0], [0.42, -0.05], [0.12, -0.2], [0.05, -0.42], [0, -0.44]]).extrude(0.06, { bevel: 0.01 });
  return model({
    deck: part(form.lathe([[0, -0.02], [0.66, -0.02], [0.7, -0.1], [1.0, -0.06], [1.12, -0.04], [1.14, 0], [1.14, 0.05], [1.11, 0.07], [0, 0.07]], { segments: 96 }), WHITE),
    brackets: part(bracket.move(0.6, -0.06, 0).radial(12), RED),
    railing: part([
      form.cylinder(0.016, 0.5, { segments: 12 }).move(R, 0.3, 0).radial(posts),
      ...[0.2, 0.36, 0.55].map((y, i) => form.torus(R, i === 2 ? 0.024 : 0.011).rotate(90).move(0, y, 0)),
    ], IRON, { smooth: 50 }),
  });
}

function lantern() {
  const R = 0.52, H = 0.98, sides = 12;
  // A lens of rings, each a prism that bends the lamp's light level; the middle one is a barrel of glass.
  const rings = range(9).flatMap((i) => {
    const y = (i - 4) * 0.082;
    if (i === 4) return [form.lathe([[0.2, y - 0.05], [0.235, y - 0.03], [0.245, y], [0.235, y + 0.03], [0.2, y + 0.05]], { segments: 64, closed: true })];
    const s = Math.sign(i - 4), r = 0.235 - 0.011 * (i - 4) ** 2;
    return [form.lathe([[r - 0.05, y - 0.034], [r, y - s * 0.034], [r - 0.012, y + 0.034], [r - 0.05, y + 0.034]], { segments: 64, closed: true })];
  });
  return model({
    base: part(form.lathe([[0, 0], [0.6, 0], [0.6, 0.18], [0.57, 0.22], [0, 0.22]], { segments: 96 }), RED),
    frame: part([
      form.cylinder(0.018, H, { segments: 10 }).move(R, 0.22 + H / 2, 0).radial(sides),
      ...[0.24, 0.22 + H / 2, 0.2 + H].map((y) => outline.regular(sides, R + 0.02).frame(0.035).extrude(0.03).rotate(90).move(0, y, 0)),
    ], IRON),
    panes: part(form.lathe([[R - 0.012, 0.22], [R - 0.012, 0.22 + H]], { segments: sides }), GLASS, { smooth: 0 }),
    roof: part(form.lathe([[0, 1.2], [0.68, 1.18], [0.7, 1.21], [0.66, 1.26], [0.5, 1.42], [0.3, 1.56], [0.16, 1.64], [0.15, 1.72], [0.1, 1.76], [0, 1.77]], { segments: 96, smooth: 3 }), RED),
    ball: part([form.sphere(0.085).move(0, 1.84, 0), form.cylinder(0.011, 0.6, { segments: 10 }).move(0, 2.2, 0)], IRON),
    stand: part(form.lathe([[0, 0.2], [0.16, 0.2], [0.1, 0.28], [0.1, 0.36], [0, 0.36]], { segments: 40 }), IRON),
    lens: part(rings.map((r) => r.move(0, 0.74, 0)), GLASS, { smooth: 20 }),
    lamp: part(form.capsule(0.055, 0.2).move(0, 0.74, 0), LAMP),
  });
}

function cottage() {
  const [w, d, h, up] = [1.7, 1.0, 0.72, 0.5];
  const gable = outline.polygon([[-d / 2, 0], [d / 2, 0], [d / 2, h], [0, h + up], [-d / 2, h]]);
  const openings = [
    ...[-0.52, 0.52].map((x) => form.box(0.26, 0.32, 0.3).move(x, 0.42, d / 2)), arch(0.28, 0.56).extrude(0.3).move(0, 0, d / 2),
  ];
  const slope = Math.hypot(d / 2 + 0.1, up + 0.1), tilt = Math.atan2(up, d / 2) / DEG;
  return model({
    walls: part(gable.extrude(w, { bevel: 0.008 }).rotate(0, 90, 0).subtract(...openings), WHITE),
    glow: part(form.box(w - 0.2, h - 0.2, d - 0.16).move(0, h / 2, 0), WINDOW),
    bars: part([-0.52, 0.52].flatMap((x) => [form.box(0.018, 0.32, 0.02).move(x, 0.42, d / 2 - 0.02), form.box(0.26, 0.018, 0.02).move(x, 0.42, d / 2 - 0.02)]), WHITE),
    door: part(arch(0.26, 0.54).extrude(0.03, { bevel: 0.006 }).move(0, 0.01, d / 2 - 0.05), RED),
    // The roof is laid in courses of slate, each a little over the one below.
    roof: part([1, -1].flatMap((s) => range(7).map((i) => form.box(w + 0.16, 0.035, slope / 7 + 0.05, { bevel: 0.006 }).rotate(6, 0, 0).move(0, 0.03, -(slope / 7) * (i + 0.5) + slope / 2).rotate(tilt, 0, 0).move(0, h + up / 2 - 0.02, d / 4 + 0.03).rotate(0, s < 0 ? 180 : 0, 0))), SLATE),
    ridge: part(form.cylinder(0.035, w + 0.18, { segments: 20 }).rotate(0, 0, 90).move(0, h + up + 0.035, 0), IRON),
    chimney: part([form.box(0.2, 0.5, 0.2, { bevel: 0.01 }).move(0.5, h + up + 0.02, 0), form.box(0.25, 0.05, 0.25, { bevel: 0.01 }).move(0.5, h + up + 0.28, 0)], STONE),
  });
}

/** A gull: a body, a head and two bent wings that melt into each other. */
function gull(lift: number) {
  const wing = (s: number) => sdf.limb([[0, 0.02, 0], [s * 0.3, 0.02 + lift * 0.6, -0.03], [s * 0.72, lift, 0.09]], [0.055, 0.042, 0.008]);
  const bird = [sdf.ellipsoid(0.075, 0.07, 0.24), sdf.sphere(0.06).move(0, 0.055, 0.22), sdf.ellipsoid(0.06, 0.016, 0.1).move(0, 0.01, -0.25), wing(1), wing(-1)];
  return model({
    body: part(sdf.blend(0.06, ...bird).mesh({ detail: 110 }), WHITE, { smooth: 180 }),
    beak: part(form.cylinder(0.02, 0.07, { top: 0.002, segments: 12 }).rotate(90).move(0, 0.05, 0.3), RED),
  });
}

function boat() {
  // Seven ribs from bow to stern, skinned, then given a wall.
  const rib = (t: number): Vec3[] => {
    const x = -0.62 + 1.24 * t, wide = 0.25 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)) ** 0.6 + 0.004, deep = 0.17 * (1 - 0.35 * (2 * t - 1) ** 2), rise = 0.12 * (2 * t - 1) ** 2;
    return range(13).map((i): Vec3 => { const a = Math.PI * (i / 12); return [x, rise + deep * (1 - Math.sin(a) ** 0.75), wide * Math.cos(a)]; });
  };
  return model({
    hull: part(form.loft(range(15).map((i) => rib(i / 14))).thicken(0.022), RED, { smooth: 50 }),
    seats: part([-0.22, 0.2].map((x) => form.box(0.12, 0.02, 0.4).move(x, 0.1, 0)), WOOD),
  });
}

/** The pieces that were cut out of the tower, for a film that shows the cut: 'c0' is the door, then the windows. */
export function cuttings() {
  const { holes, wall } = turned();
  const whole = wall(0, TOWER, 0.004);
  return model(Object.fromEntries(holes.map((h, i) => [`c${i}`, part(whole.intersect(h), CUT)]))).move(0, TOP, 0);
}

export default defineModel(() => {
  const rng = random(11);
  const shore = range(46).flatMap((i): Place[] => {
    const a = (i / 46) * Math.PI * 2 + rng() * 0.1;
    for (let r = 2.6; r < 6.4; r += 0.08) {
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      if (ground(x, z) < 0.02) return [{ at: [x + rng() * 0.2, -0.06 - rng() * 0.1, z + rng() * 0.2], turn: [rng() * 360, rng() * 360, 0], scale: 0.13 + 0.26 * rng() ** 2 }];
    }
    return [];
  });
  const boulder = form.blob(1, { detail: 5 }).displace({ amount: 0.5, scale: 1.1, octaves: 3, seed: 3 });
  // From the tower's door down to the jetty: flat stones laid on the ground, then steps.
  const path = range(15).map((i): Place => {
    const t = i / 14, x = 0.1 + 2.9 * t + 0.35 * Math.sin(t * 5), z = 1.45 + 0.75 * t;
    return { at: [x, ground(x, z) + 0.025, z], turn: [0, rng() * 50 - 25, 0], scale: [0.9 + rng() * 0.3, 1, 0.8 + rng() * 0.3] };
  });
  const land = form.grid(14, 12, { cells: 200, height: ground, keep: (_x, _z, y) => y > -0.55 });
  const steep = (x: number, z: number) => Math.hypot(ground(x + 0.05, z) - ground(x - 0.05, z), ground(x, z + 0.05) - ground(x, z - 0.05)) / 0.1;
  // The grass lies on the rock and dips under it where it gets steep, so its edge is a line and not a row of cells.
  const lie = (x: number, z: number) => 0.03 - 0.16 * ease(0.42, 0.95, steep(x, z) + 0.35 * (noise(x * 3, 2, z * 3) - 0.5)) - 0.2 * ease(0.5, 0.3, ground(x, z));
  const grass = form.grid(14, 12, { cells: 200, height: (x, z) => ground(x, z) + lie(x, z), keep: (x, z) => lie(x, z) > -0.09 });
  return model({
    land: part(land, ROCK, { smooth: 26 }),
    grass: part(grass, GRASS, { smooth: 60 }),
    rocks: repeat(part(boulder, ROCK, { smooth: 26 }), shore),
    path: repeat(part(outline.regular(7, 0.16).scale(1.2, 1).extrude(0.05, { bevel: 0.012 }).rotate(90), STONE), path),
    tower: tower().move(0, TOP, 0),
    gallery: gallery().move(0, GALLERY, 0),
    lantern: lantern().move(0, GALLERY + 0.06, 0),
    cottage: cottage().rotate(0, 22, 0).move(-1.95, TOP - 0.05, 0.25),
    jetty: model({
      planks: repeat(part(form.box(0.13, 0.035, 0.72, { bevel: 0.008 }), WOOD), range(15).map((i): Place => ({ at: [3.7 + i * 0.145, 0.3, 2.45], turn: [0, rng() * 3 - 1.5, 0] }))),
      piles: repeat(part(form.cylinder(0.045, 1.1, { segments: 16, bevel: 0.01 }), WOOD), range(4).flatMap((i) => [2.13, 2.77].map((z): Vec3 => [3.9 + i * 0.58, -0.05, z]))),
    }),
    boat: boat().rotate(0, 12, 0).move(5.1, -0.02, 3.25),
    gulls: model({ one: gull(0.2).scale(1.0).rotate(0, 70, 14).move(1.9, 6.3, 2.1), two: gull(0.3).scale(0.9).rotate(0, 48, -10).move(3.0, 5.1, 1.2), three: gull(0.08).scale(0.85).rotate(0, 95, 8).move(-2.4, 5.5, 1.6) }),
  });
});
