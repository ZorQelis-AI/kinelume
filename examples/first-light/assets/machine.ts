// The projector, modelled with Kiln: gears, plates, reels, sprockets, lens, bulb and fuse socket.
// Every gear has module 0.1 (tooth size), so two gears mesh when their axes are (N1 + N2) * 0.05 apart.
// Axes as modelled: x right, y up, z towards the viewer; round parts turn about z.
import { finish, form, model, outline, part, random, ready, type Finish, type Form, type Model, type Part, type Vec2, type Vec3 } from 'kinelume/kiln';

const MODULE = 0.1;
const BRASS = finish.metal('#c9983f', { rough: 0.24, name: 'brass' });
const BRASS_DARK = finish.metal('#8a6428', { rough: 0.36, name: 'brass_dark' });
const STEEL = finish.metal('#b9bec6', { rough: 0.22, name: 'steel' });
const STEEL_DARK = finish.metal('#4a4e55', { rough: 0.38, name: 'steel_dark' });
const ENAMEL = finish.enamel('#0d1013', { rough: 0.28, name: 'enamel' });
const RUBY = finish.glass({ tint: '#8d0f1c', ior: 1.76, rough: 0.08, amount: 0.6, name: 'ruby' });
const GLASS = finish.glass({ name: 'glass' });
const FILAMENT = finish.glow('#ffb25a', 1, { base: '#2a1a10', name: 'filament' });
const CERAMIC = finish.matte('#d9d2c4', { rough: 0.35, name: 'ceramic' });
const COPPER = finish.metal('#b4683a', { rough: 0.25, name: 'copper' });

const TAU = Math.PI * 2;
const DEG = 180 / Math.PI;
const lathe = (profile: Vec2[], segments = 64, closed = false) => form.lathe(profile, { segments, closed, axis: 'z' });
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Smooth parts keep edges sharper than 32° crisp, as the plates' bevels. */
const smooth = (forms: Form | Form[], look: Finish, angle = 32) => part(forms, look, { smooth: angle });

function gear(teeth: number, thickness: number, look: Finish, spokes = 5, style: 'spokes' | 'holes' | 'solid' = 'spokes', hub = STEEL) {
  const g = outline.gear({ teeth, module: MODULE });
  const rp = g.pitch, rf = g.root;
  const holes = [outline.circle(0.07, { segments: 32 })];
  if (style === 'spokes') holes.push(outline.spokes({ inner: rp > 0.9 ? 0.3 : 0.22, outer: rf - 0.16, count: spokes, width: rp > 0.9 ? 0.14 : 0.1, curve: 0.18 }));
  if (style === 'holes') {
    const r = (rf + 0.2) / 2;
    for (const k of range(spokes)) holes.push(outline.circle((rf - 0.2) * 0.3, { segments: 32, at: [r * Math.cos((TAU * k) / spokes), r * Math.sin((TAU * k) / spokes)] }));
  }
  const parts: Record<string, Part> = { body: smooth(g.hole(...holes).extrude(thickness, { bevel: 0.008 }), look) };
  if (rp > 0.5) {
    // A raised rim on each face breaks up the flat plate.
    parts.rim = smooth([1, -1].map((side) => {
      const z = (side * thickness) / 2;
      return lathe([[rf - 0.12, z], [rf - 0.11, z + side * 0.02], [rf - 0.05, z + side * 0.02], [rf - 0.04, z]], 128);
    }), look);
  }
  const h = thickness / 2 + 0.06, r = rp > 0.9 ? 0.17 : 0.13;
  parts.hub = smooth(lathe([[0, -h], [r - 0.02, -h], [r, -h + 0.02], [r, h - 0.02], [r - 0.02, h], [0.085, h], [0.075, h - 0.015], [0.075, h + 0.06], [0.06, h + 0.085], [0, h + 0.09]], 48), hub);
  return model(parts);
}

/** A slotted screw head, its slot turned at random. */
function screw(r: number, look: Finish, at: Vec3 = [0, 0, 0], seed = 1) {
  const head = lathe([[0, 0], [r, 0], [r, r * 0.35], [r * 0.92, r * 0.48], [r * 0.6, r * 0.6], [0, r * 0.64]], 40);
  const slot = form.box(r * 2.4, r * 0.22, r * 0.5).move(0, 0, r * 0.62);
  return head.subtract(slot).rotate(0, 0, random(seed)() * 180).move(...at);
}

function reel(R: number) {
  const windows = range(5).flatMap((k) => {
    const c = (TAU * k) / 5, rr = R * 0.56;
    return [
      outline.circle(R * 0.235, { segments: 40, at: [rr * Math.cos(c), rr * Math.sin(c)] }),
      outline.circle(R * 0.075, { segments: 24, at: [R * 0.8 * Math.cos(c + Math.PI / 5), R * 0.8 * Math.sin(c + Math.PI / 5)] }),
    ];
  });
  const disc = outline.circle(R, { segments: 160 }).hole(outline.circle(0.07, { segments: 32 }), ...windows).extrude(0.03, { bevel: 0.01 });
  return model({
    discs: smooth([1, -1].map((side) => disc.move(0, 0, side * 0.24)), STEEL),
    edges: smooth([1, -1].map((side) => lathe([[R - 0.03, side * 0.24 - 0.028], [R + 0.015, side * 0.24 - 0.02], [R + 0.015, side * 0.24 + 0.02], [R - 0.03, side * 0.24 + 0.028]], 160, true)), STEEL),
    core: smooth(lathe([[0, -0.3], [0.16, -0.3], [0.16, 0.3], [0.1, 0.33], [0, 0.34]], 48), BRASS),
    drum: smooth(lathe([[R * 0.26, -0.22], [R * 0.26, 0.22]], 96), STEEL_DARK),
  });
}

/** A knurled band: `n` ridges round a cylinder of radius r, from z0 to z1. */
function knurl(r: number, depth: number, n: number, z0: number, z1: number) {
  const rows = ([[z0, 0.6], [z0 + 0.015, 1], [z1 - 0.015, 1], [z1, 0.6]] as const).map(([z, k]) =>
    range(n * 4).map((i): Vec3 => {
      const a = (TAU * i) / (n * 4), rr = r + (i % 4 < 2 ? depth * k : 0);
      return [rr * Math.cos(a), rr * Math.sin(a), z];
    }));
  return form.loft(rows, { closed: true });
}

/** A lens: two spherical faces (radii `front` and `back`, negative for concave) on a disc of radius R, centred at z. */
function lensGlass(R: number, front: number, back: number, z: number) {
  const sag = (r: number, c: number) => (Math.abs(c) - Math.sqrt(c * c - r * r)) * Math.sign(c);
  const steps = range(25).map((i) => (R * i) / 24);
  const profile: Vec2[] = [...steps.map((r): Vec2 => [r, z - sag(r, front) + 0.12]), ...[...steps].reverse().map((r): Vec2 => [r, z + sag(r, back) - 0.12])];
  return smooth(lathe(profile, 96), GLASS, 60);
}

/** The whole projector, one named model per piece of the film. Booleans (the screw slots) need the kernel. */
export async function machine(): Promise<Model> {
  await ready();

  // ---- the escapement: a wheel of hooked teeth and the anchor that lets it through one tooth at a time ----
  const N = 20;
  const hooked = range(N).flatMap((k) => ([[0.82, 0], [1, 0.05], [1.005, 0.075], [0.86, 0.13], [0.82, 0.2]] as const).map(([r, a]): Vec2 => {
    const c = (TAU * k) / N;
    return [r * Math.cos(c + a), r * Math.sin(c + a)];
  }));
  const escape = model({
    wheel: smooth(outline.polygon(hooked).hole(outline.circle(0.07, { segments: 32 }), outline.spokes({ inner: 0.2, outer: 0.7, count: 4, width: 0.09 })).extrude(0.08, { bevel: 0.006 }), STEEL),
    hub: smooth(lathe([[0, -0.1], [0.12, -0.1], [0.12, 0.1], [0.07, 0.12], [0, 0.13]], 40), BRASS),
  });
  const degrees = (from: number, to: number, step: number) => range(Math.floor((to - from) / step) + 1).map((i) => (from + i * step) / DEG);
  const arc = degrees(-52, 52, 4).map((a): Vec2 => [1.18 * Math.sin(a), 1.18 * Math.cos(a)]);
  const inner = degrees(-48, 48, 4).reverse().map((a): Vec2 => [1.06 * Math.sin(a), 1.06 * Math.cos(a) - 0.02]);
  const anchor = model({
    body: smooth(outline.polygon([[-0.98, 0.62], ...arc.slice(1, -1), [0.98, 0.62], ...inner.slice(1, -1)]).round(0.02, 2).extrude(0.1, { bevel: 0.01 }), STEEL_DARK),
    hub: smooth(lathe([[0, -0.1], [0.15, -0.1], [0.15, 0.1], [0.1, 0.12], [0, 0.13]], 40).move(0, 1.14, 0), BRASS),
    jewels: smooth([-0.93, 0.93].map((x) => lathe([[0, -0.07], [0.06, -0.07], [0.06, 0.07], [0, 0.07]], 24).move(x, 0.66, 0)), RUBY),
  });

  // ---- balance wheel with a hairspring ----
  const balance = model({
    rim: smooth(lathe([[0.86, -0.06], [0.98, -0.06], [1, -0.04], [1, 0.04], [0.98, 0.06], [0.86, 0.06], [0.84, 0.04], [0.84, -0.04]], 128, true), BRASS),
    arms: smooth([0, 90].map((a) => form.box(1.72, 0.09, 0.05, { bevel: 0.01 }).rotate(0, 0, a)), BRASS),
    weights: smooth(range(12).map((k) => {
      const a = (TAU * (k + 0.5)) / 12;
      return lathe([[0, 0], [0.04, 0], [0.04, 0.06], [0.03, 0.07], [0, 0.07]], 20).rotate(0, 90, a * DEG).move(Math.cos(a), Math.sin(a), 0);
    }), STEEL),
    hub: smooth(lathe([[0, -0.14], [0.1, -0.14], [0.1, 0.1], [0.05, 0.16], [0, 0.17]], 32), STEEL),
  });
  const turns = 7;
  const spiral = range(601).map((i): Vec3 => {
    const t = i / 600, r = 0.12 + 0.62 * t;
    return [r * Math.cos(TAU * turns * t), r * Math.sin(TAU * turns * t), 0];
  });

  // ---- sprocket roller: teeth that pull the film by its holes (16 teeth, one every 0.1885) ----
  const r = 0.48;
  const sprocket = model({
    drum: smooth(lathe([[0, -0.24], [r - 0.03, -0.24], [r, -0.22], [r, -0.13], [r - 0.05, -0.11], [r - 0.05, 0.11], [r, 0.13], [r, 0.22], [r - 0.03, 0.24], [0.2, 0.24], [0.18, 0.28], [0, 0.3]], 96), STEEL),
    teeth: smooth(range(16).flatMap((k) => {
      const a = (TAU * k) / 16;
      return [-0.175, 0.175].map((z) => lathe([[0, 0], [0.028, 0], [0.024, 0.05], [0.01, 0.075], [0, 0.078]], 12).rotate(0, 90, a * DEG).move(r * Math.cos(a), r * Math.sin(a), z));
    }), STEEL),
  });

  // ---- lens barrel: knurled focus ring, stepped body, glass. Looks along +z. ----
  const barrel = model({
    body: smooth(lathe([[0.62, -1.3], [0.8, -1.3], [0.82, -1.28], [0.82, -0.9], [0.9, -0.88], [0.92, -0.86], [0.92, -0.2], [0.9, -0.18], [0.98, -0.1], [1, -0.08], [1, 0.62], [1.06, 0.7], [1.08, 0.72], [1.08, 0.94], [1.06, 0.96], [1, 0.96], [0.98, 0.94], [0.94, 0.7], [0.84, 0.55], [0.84, 0.3], [0.8, 0.28], [0.8, -0.2], [0.62, -0.3]], 128, true), ENAMEL),
    knurl: smooth(knurl(1, 0.035, 72, 0, 0.5), ENAMEL, 20),
    rings: smooth([
      lathe([[0.925, -0.8], [0.945, -0.79], [0.945, -0.72], [0.925, -0.71]], 128),
      lathe([[1.082, 0.78], [1.095, 0.79], [1.095, 0.86], [1.082, 0.87]], 128),
    ], BRASS),
    retainer: smooth(lathe([[0.8, 0.36], [0.8, 0.32], [0.845, 0.3], [0.845, 0.38]], 128, true), STEEL_DARK),
  });

  // ---- bulb: blown glass, screw base, supports and a coiled filament ----
  const bulbProfile: Vec2[] = [[0, 1.46], [0.16, 1.44], [0.36, 1.36], [0.55, 1.2], [0.68, 0.98], [0.73, 0.72], [0.69, 0.45], [0.57, 0.18], [0.42, -0.1], [0.31, -0.32], [0.27, -0.5], [0.27, -0.62]];
  const thread = range(5 * 48 + 1).map((i): Vec3 => {
    const a = (TAU * i) / 48;
    return [0.275 * Math.cos(a), 0.275 * Math.sin(a), -0.66 - (0.085 * a) / TAU];
  });
  const filamentTurns = 46;
  const coil = range(filamentTurns * 14 + 1).map((i): Vec3 => {
    const t = i / (filamentTurns * 14), a = TAU * filamentTurns * t;
    const y = 0.76 + 0.1 * Math.sin(Math.PI * t) + 0.012 * Math.sin(6 * Math.PI * t);
    return [-0.3 + 0.6 * t, 0.028 * Math.cos(a), y + 0.028 * Math.sin(a)];
  });

  return model({
    gear48: gear(48, 0.16, BRASS, 6),
    gear36: gear(36, 0.14, BRASS, 5, 'holes'),
    gear24: gear(24, 0.16, STEEL, 5),
    gear18: gear(18, 0.18, BRASS_DARK, 4, 'holes'),
    gear12: gear(12, 0.24, STEEL_DARK, 4, 'solid'),
    gear72: gear(72, 0.18, BRASS, 8),
    escape,
    anchor,
    balance,
    hairspring: smooth(form.tube(spiral, 0.008, { sides: 6 }), STEEL, 60),
    screw: smooth(screw(0.12, STEEL), STEEL),
    pillar: smooth(lathe([[0, -0.5], [0.14, -0.5], [0.14, -0.42], [0.085, -0.36], [0.07, -0.1], [0.1, 0], [0.07, 0.1], [0.085, 0.36], [0.14, 0.42], [0.14, 0.5], [0, 0.5]], 40), BRASS),
    jewel_cup: smooth(lathe([[0, 0], [0.2, 0], [0.21, 0.015], [0.2, 0.03], [0.13, 0.03], [0.11, 0.012], [0, 0.012]], 48), BRASS),
    jewel_stone: smooth(lathe([[0, 0], [0.105, 0], [0.1, 0.02], [0.05, 0.035], [0, 0.04]], 40), RUBY),
    reel: reel(1.6),
    sprocket,
    roller: smooth(lathe([[0, -0.26], [0.2, -0.26], [0.22, -0.24], [0.22, -0.2], [0.16, -0.18], [0.16, 0.18], [0.22, 0.2], [0.22, 0.24], [0.2, 0.26], [0.08, 0.26], [0.06, 0.3], [0, 0.31]], 64), BRASS_DARK),
    barrel,
    lens_front: model({ glass: lensGlass(0.8, 1.5, 2.2, 0.42) }),
    lens_back: model({ glass: lensGlass(0.6, 1.6, -3, -0.7) }),
    bulb_glass: model({ glass: smooth(form.lathe(bulbProfile, { segments: 96, smooth: 8, axis: 'z' }), GLASS, 80) }),
    bulb_base: model({
      sleeve: smooth(lathe([[0, -0.58], [0.3, -0.58], [0.31, -0.6], [0.3, -0.64], [0.27, -0.66], [0.262, -1.1], [0.2, -1.16], [0, -1.16]], 64), BRASS),
      thread: smooth(form.tube(thread, 0.032, { sides: 10 }), BRASS, 60),
      insulator: smooth(lathe([[0.2, -1.16], [0.14, -1.22], [0, -1.22]], 40), ENAMEL),
      contact: smooth(lathe([[0.09, -1.21], [0.08, -1.26], [0, -1.27]], 32), STEEL),
    }),
    bulb_stem: model({ stem: smooth(lathe([[0, 0.2], [0.05, 0.19], [0.055, 0.1], [0.05, -0.1], [0.09, -0.35], [0.2, -0.56], [0.25, -0.6]], 40), GLASS) }),
    bulb_wires: model({
      leads: smooth([-1, 1].map((sx) => form.tube([[sx * 0.03, 0, -0.5], [sx * 0.035, 0, -0.1], [sx * 0.06, 0, 0.1], [sx * 0.2, 0, 0.45], [sx * 0.3, 0, 0.72], [sx * 0.3, 0, 0.76]], 0.012, { sides: 8 })), STEEL, 60),
      supports: smooth([-0.15, 0, 0.15].map((x) => form.tube([[0, 0, 0.18], [x * 0.5, 0.02, 0.4], [x, 0, 0.74 + (0.12 - Math.abs(x) * 0.4)]], 0.006, { sides: 6 })), STEEL, 60),
    }),
    bulb_filament: model({ coil: smooth(form.tube(coil, 0.0075, { sides: 8 }), FILAMENT, 80) }),

    // ---- the socket the fuse burns into: a ceramic cup with copper terminals ----
    socket: model({
      cup: smooth(lathe([[0, -0.2], [0.55, -0.2], [0.6, -0.15], [0.6, 0.12], [0.55, 0.18], [0.42, 0.18], [0.38, 0.14], [0.36, -0.06], [0, -0.06]], 96), CERAMIC),
      collar: smooth(lathe([[0.37, -0.05], [0.4, 0.2], [0.4, 0.24], [0.34, 0.24], [0.33, -0.05]], 96), COPPER),
      flange: smooth(lathe([[0.58, -0.22], [0.86, -0.22], [0.88, -0.2], [0.88, -0.14], [0.84, -0.1], [0.6, -0.1]], 96), BRASS_DARK),
      screws: smooth(range(4).map((k) => {
        const a = Math.PI / 4 + (k * Math.PI) / 2;
        return screw(0.07, STEEL, [0.73 * Math.cos(a), 0.73 * Math.sin(a), -0.1], k + 2);
      }), STEEL),
    }),
  });
}
