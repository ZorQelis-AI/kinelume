// The things along Bertil's route: a bus with a tree in it, telephone poles, mailboxes, a bicycle, a kettle, a cottage, a
// blue tit and its nest of letters. Metres; y is up and the ground is 0 unless it says otherwise.
import { defineModel, finish, form, model, outline, part, random, repeat, sdf, typeface, type Form, type Model, type Place, type Vec2, type Vec3 } from 'kinelume/kiln';
import { looseLid } from './bertil';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const TAU = Math.PI * 2, RAD = Math.PI / 180;

export const STUFF = {
  coach: finish.matte('#cfc19a', { name: 'coach' }), glass: finish.matte('#5b6b60', { name: 'pane' }), rubber: finish.matte('#37332f', { name: 'rubber' }), chrome: finish.metal('#9a978a', { name: 'chrome' }), inside: finish.matte('#3b352c', { name: 'inside' }), seat: finish.matte('#7b4a35', { name: 'seat' }),
  pole: finish.matte('#74634f', { name: 'pole' }), china: finish.matte('#c9cfc2', { name: 'china' }), iron: finish.matte('#4b4640', { name: 'iron' }),
  box: finish.matte('#879684', { name: 'box' }), hollow: finish.matte('#4c4a3c', { name: 'hollow' }), flag: finish.matte('#b0533a', { name: 'flag' }), plate: finish.matte('#e8dcbc', { name: 'plate' }), ink: finish.matte('#2b2a2c', { name: 'ink' }), timber: finish.matte('#8a7558', { name: 'timber' }),
  frame: finish.matte('#7c4632', { name: 'bikeframe' }), steel: finish.metal('#8d897c', { name: 'steel' }), leather: finish.matte('#6d452d', { name: 'leather' }), brass: finish.metal('#b88d3f', { name: 'brass' }),
  enamel: finish.matte('#e6e0cf', { name: 'enamel' }), blue: finish.matte('#3f6a86', { name: 'blue' }), bark: finish.matte('#6e5a45', { name: 'bark' }), cut: finish.matte('#c4a673', { name: 'cut' }),
  boards: finish.matte('#d3a548', { name: 'boards' }), white: finish.matte('#ece4cf', { name: 'white' }), door: finish.matte('#5f7f69', { name: 'door' }), stone: finish.matte('#958d7c', { name: 'stone' }), slate: finish.matte('#7a5a4a', { name: 'slate' }), brick: finish.matte('#a5614a', { name: 'brick' }), dark: finish.matte('#3a4143', { name: 'night' }), curtain: finish.matte('#d9cfb4', { name: 'curtain', double: true }),
  paper: finish.matte('#ebdfc0', { name: 'paper' }), paperB: finish.matte('#d5d8cb', { name: 'paperB' }), paperC: finish.matte('#e3c7ab', { name: 'paperC' }), twig: finish.matte('#7a5c3b', { name: 'twig' }), straw: finish.matte('#b3935a', { name: 'straw' }),
  tit: finish.matte('#e0b652', { name: 'tit' }), titface: finish.matte('#efe9d8', { name: 'titface' }), cheek: finish.matte('#efe9d8', { name: 'cheek' }), wing: finish.matte('#5c86a6', { name: 'wing' }), back: finish.matte('#7f8f62', { name: 'back' }), eye: finish.matte('#1c1a1c', { name: 'eye' }), beak: finish.matte('#6a5a48', { name: 'beak' }),
};
const S = STUFF;

// ---------- the bus ----------

/** Along x, its door side towards +z. A hole in the roof and the floor at x = `trunk` lets the tree through. */
export function bus(trunk = 0.5): Model {
  const L = 7.4, H = 2.35, W = 2.25, y0 = 0.42;
  const shell = sdf.box(L, H, W, { round: 0.46 }).mesh({ detail: 150 }).move(0, y0 + H / 2, 0);
  const inner = form.box(L - 0.2, H - 0.22, W - 0.2, { bevel: 0.3 }).move(0, y0 + H / 2, 0);
  const pane = outline.rect(0.78, 0.66, { round: 0.12 }), side = range(6).map((i) => -2.5 + i * 0.98);
  const cuts: Form[] = [...side.map((x) => pane.extrude(W + 1).move(x, y0 + 1.5, 0)), outline.rect(1.9, 0.78, { round: 0.16 }).extrude(1.4).rotate(0, 90).move(L / 2, y0 + 1.5, 0), outline.rect(1.6, 0.6, { round: 0.16 }).extrude(1.4).rotate(0, 90).move(-L / 2, y0 + 1.55, 0),
    form.cylinder(0.62, 1, { segments: 24 }).warp((p) => { const a = Math.atan2(p.z, p.x), k = 1 + 0.22 * Math.sin(a * 3) + 0.12 * Math.sin(a * 7 + 1); p.x *= k; p.z *= k; }).move(trunk, y0 + H, 0)];
  const arches = [-2.35, 2.25].map((x) => form.cylinder(0.56, W + 1, { segments: 40 }).rotate(90).move(x, 0.42, 0));
  const wheel = (z: number) => [-2.35, 2.25].map((x) => form.torus(0.36, 0.13).scale(1, 0.9, 1).move(x, 0.4, z));
  const rim = (z: number) => [-2.35, 2.25].map((x) => form.cylinder(0.25, 0.1, { segments: 30, bevel: 0.02 }).rotate(90).move(x, 0.42, z));
  const frame = pane.offset(0.03).frame(0.05).extrude(0.03, { bevel: 0.008 });
  return model({
    body: part(shell.subtract(inner, ...cuts, ...arches), S.coach, { smooth: 50 }),
    trim: part([-1, 1].flatMap((s) => [form.box(L - 0.75, 0.07, 0.04, { bevel: 0.012 }).move(0, y0 + 1.02, s * (W / 2 + 0.004)), form.box(L - 0.8, 0.045, 0.03, { bevel: 0.01 }).move(0, y0 + 0.32, s * (W / 2 + 0.002))]), S.chrome),
    frames: part([-1, 1].flatMap((s) => side.map((x) => frame.move(x, y0 + 1.5, s * (W / 2 - 0.005)))), S.rubber),
    panes: part([-1, 1].flatMap((s) => side.flatMap((x, i) => ((i + (s > 0 ? 0 : 1)) % 3 === 1 ? [] : [pane.extrude(0.012).move(x, y0 + 1.5, s * (W / 2 - 0.04))]))), S.glass),
    inside: part([form.box(L - 0.5, 0.05, W - 0.3).move(0, y0 + 0.14, 0)], S.inside),
    seats: part(side.flatMap((x) => [-1, 1].map((s) => form.box(0.14, 0.75, 0.8, { bevel: 0.06 }).rotate(0, 0, -8).move(x + 0.3, y0 + 0.85, s * 0.6))), S.seat),
    tyres: part([-1, 1].flatMap((s) => wheel(s * (W / 2 - 0.17))), S.rubber), rims: part([-1, 1].flatMap((s) => rim(s * (W / 2 - 0.12))), S.chrome),
    nose: part([...[-0.78, 0.78].map((z) => form.sphere(0.15).scale(0.5, 1, 1).move(L / 2 - 0.02, y0 + 0.68, z)), form.box(0.12, 0.16, W - 0.3, { bevel: 0.05 }).move(L / 2 + 0.02, y0 + 0.16, 0), ...range(5).map((i) => form.box(0.05, 0.03, 0.86, { bevel: 0.01 }).move(L / 2 + 0.0, y0 + 0.45 + i * 0.075, 0))], S.chrome),
    sign: part(form.box(0.16, 0.24, 1.1, { bevel: 0.05 }).move(L / 2 - 0.42, y0 + H - 0.02, 0), S.inside),
  });
}

// ---------- along the road ----------

export const POLE = { height: 6.4, arms: [6.05, 5.45], pins: [-0.72, -0.4, 0.4, 0.72] };
export const pole = (): Model => model({
  post: part([form.cylinder(0.125, POLE.height + 0.6, { top: 0.082, segments: 18 }).move(0, POLE.height / 2 - 0.3, 0)], S.pole),
  arms: part(POLE.arms.flatMap((y) => [form.box(1.72, 0.1, 0.09, { bevel: 0.015 }).move(0, y, 0.09), form.tube([[-0.5, y - 0.03, 0.1], [0, y - 0.42, 0.08]], 0.015, { sides: 8 }), form.tube([[0.5, y - 0.03, 0.1], [0, y - 0.42, 0.08]], 0.015, { sides: 8 })]), S.pole),
  pins: repeat(part(form.lathe([[0, 0], [0.012, 0], [0.012, 0.05], [0.036, 0.055], [0.042, 0.08], [0.028, 0.095], [0.038, 0.115], [0.026, 0.145], [0, 0.15]], { segments: 18 }), S.china), POLE.arms.flatMap((y) => POLE.pins.map((x): Vec3 => [x, y + 0.05, 0.09]))),
  steps: part(range(9).map((i) => form.cylinder(0.011, 0.2, { segments: 8 }).rotate(0, 0, 90).move(i % 2 ? 0.13 : -0.13, 1.9 + i * 0.38, 0)), S.iron),
});

/**
 * A mailbox on its post. The mouth looks along -x; the number is on the side towards +z. 'door' hangs on its lower edge:
 * turn it about z, 0 is shut and 100 is hanging open.
 */
export const MAILBOX = { bottom: 1.02, w: 0.31, h: 0.375, d: 0.56 };
export async function mailbox(number: string): Promise<Model> {
  const { bottom, w, h, d } = MAILBOX, r = w / 2;
  const arch = (grow = 0, foot = 0) => outline.polygon([[-r - grow, foot], [r + grow, foot], ...range(25).map((i): Vec2 => { const a = (Math.PI * i) / 24; return [(r + grow) * Math.cos(a), h - r + (r + grow) * Math.sin(a)]; })]);
  const across = (f: Form) => f.rotate(0, 90);                                       // extruded along z, then laid along x
  const font = await typeface('fonts/InstrumentSerif-Italic.ttf'), digits = font.outline(number, { size: 0.15 });
  const { bounds } = digits, lift = -(bounds.min[1] + bounds.max[1]) / 2;
  return model({
    shell: part(across(arch().hole(arch(-0.011, 0.011)).extrude(d, { bevel: 0.003 })).move(0, bottom, 0), S.box),
    back: part(across(arch(-0.004).extrude(0.012)).move(d / 2 - 0.008, bottom, 0), S.box),
    lining: part(across(arch(-0.012, 0.012).hole(arch(-0.016, 0.016)).extrude(d - 0.03)).move(0.004, bottom, 0), S.hollow),
    hoops: part([-0.42, 0.32].map((k) => across(arch(0.006, -0.004).hole(arch(-0.004, 0.006)).extrude(0.018, { bevel: 0.004 })).move(k * d, bottom, 0)), S.box),
    door: model({
      leaf: part(across(arch(0.006, -0.004).extrude(0.016, { bevel: 0.005 })).move(-0.01, 0, 0), S.box),
      knob: part([form.sphere(0.016).move(-0.034, h * 0.8, 0), form.cylinder(0.006, 0.03, { segments: 10 }).rotate(0, 0, 90).move(-0.022, h * 0.8, 0)], S.brass),
    }).move(-d / 2, bottom, 0),
    hinge: part(form.cylinder(0.009, w * 0.9, { segments: 12 }).rotate(90).move(-d / 2 - 0.004, bottom - 0.004, 0), S.iron),
    flag: model({ arm: part([form.box(0.016, 0.25, 0.006, { bevel: 0.002 }).move(0, 0.1, 0), form.box(0.1, 0.066, 0.006, { bevel: 0.002 }).move(0.048, 0.19, 0)], S.flag), pin: part(form.cylinder(0.013, 0.014, { segments: 14 }).rotate(90), S.brass) }).move(-0.15, bottom + 0.15, w / 2 + 0.013),
    plate: part(outline.rect(Math.max(0.17, bounds.max[0] - bounds.min[0] + 0.07), 0.155, { round: 0.012 }).extrude(0.006, { bevel: 0.002 }).move(0.085, bottom + 0.175, w / 2 + 0.003), S.plate),
    number: part(digits.move(-(bounds.min[0] + bounds.max[0]) / 2, lift).extrude(0.004).move(0.085, bottom + 0.175, w / 2 + 0.0075), S.ink),
    shelf: part(form.box(d * 0.92, 0.035, w * 0.8, { bevel: 0.008 }).move(0, bottom - 0.02, 0), S.timber),
    post: part([form.box(0.095, bottom + 0.4, 0.095, { bevel: 0.012 }).move(0.05, (bottom + 0.4) / 2 - 0.44, 0), form.box(0.05, 0.42, 0.05, { bevel: 0.008 }).rotate(0, 0, 45).move(-0.09, bottom - 0.19, 0)], S.timber),
  });
}

/** Two rails and posts that no longer agree. */
export function fence(length: number, seed = 1): Model {
  const rng = random(seed), n = Math.round(length / 1.7), posts = range(n + 1).map((i): Vec3 => [i * 1.7 - length / 2, 0, 0]);
  return model({
    posts: repeat(part(form.box(0.1, 1.25, 0.09, { bevel: 0.018 }).move(0, 0.42, 0), S.timber), posts.map((at): Place => ({ at, turn: [rng.range(-7, 7), rng.range(-12, 12), rng.range(-6, 6)], scale: [1, rng.range(0.9, 1.1), 1] }))),
    rails: part(range(n).flatMap((i) => [0.42, 0.82].flatMap((y) => { const drop = rng() < 0.13 ? 0.32 : 0; return [form.box(1.78, 0.075, 0.035, { bevel: 0.01 }).rotate(0, 0, drop ? 11 : rng.range(-1.6, 1.6)).move(i * 1.7 + 0.85 - length / 2, y - drop * 0.5, 0.05)]; })), S.timber),
  });
}
/** White pickets, some missing. */
export function pickets(length: number, seed = 1, gap: [number, number] | null = null): Model {
  const rng = random(seed), n = Math.round(length / 0.15), out = (x: number) => gap && x > gap[0] && x < gap[1];
  const places = range(n).map((i) => i * 0.15 - length / 2).filter((x) => !out(x) && rng() > 0.06).map((x): Place => ({ at: [x, 0, 0], turn: [rng.range(-3, 3), 0, rng.range(-3.5, 3.5)], scale: [1, rng.range(0.92, 1.05), 1] }));
  const board = outline.polygon([[-0.036, 0], [0.036, 0], [0.036, 0.72], [0, 0.79], [-0.036, 0.72]]).extrude(0.02, { bevel: 0.004 });
  const runs: [number, number][] = gap ? [[-length / 2, gap[0]], [gap[1], length / 2]] : [[-length / 2, length / 2]];
  return model({ boards: repeat(part(board, S.white), places), rails: part(runs.filter(([a, b]) => b - a > 0.2).flatMap(([a, b]) => [0.22, 0.56].map((y) => form.box(b - a, 0.05, 0.026, { bevel: 0.006 }).move((a + b) / 2, y, -0.024))), S.white) });
}

/** A bicycle along x, its front to +x, standing on the ground. 'chain' can be taken. */
export const BIKE = { r: 0.34, axle: [-0.5, 0.52] as const, crank: [-0.06, 0.29] as const };
export function bicycle(): Model {
  const { r, axle, crank } = BIKE, spokes = range(18).map((i) => form.tube([[0, 0, i % 2 ? 0.02 : -0.02], [Math.cos((i / 18) * TAU) * r, Math.sin((i / 18) * TAU) * r, 0]], 0.0028, { sides: 5 }));
  const wheel = (x: number) => [form.torus(r, 0.016).move(x, r + 0.016, 0)], at = (x: number, f: Form) => f.move(x, r + 0.016, 0);
  const seat: Vec3 = [-0.2, 0.8, 0], head: Vec3 = [0.36, 0.78, 0], low: Vec3 = [crank[0], crank[1], 0], rear: Vec3 = [axle[0], r + 0.016, 0], front: Vec3 = [axle[1], r + 0.016, 0];
  const pipe = (a: Vec3, b: Vec3, t = 0.015) => form.tube([a, b], t, { sides: 12 });
  const ring = outline.gear({ teeth: 28, module: 0.0066 }).hole(outline.circle(0.02), outline.spokes({ inner: 0.03, outer: 0.07, count: 5, width: 0.014 })).extrude(0.006).move(crank[0], crank[1], 0.045);
  const links: Place[] = range(64).map((i) => { const k = (i / 64) * 2, back = k > 1, u = back ? 2 - k : k; return { at: [crank[0] + (axle[0] - crank[0]) * u, (crank[1] + (back ? -0.09 : 0.09)) * (1 - u) + (r + 0.016 + (back ? -0.034 : 0.034)) * u, 0.045], turn: [0, 0, 3] }; });
  return model({
    tyres: part([...wheel(axle[0]), ...wheel(axle[1])], S.rubber), spokes: part([...axle].flatMap((x) => spokes.map((s) => at(x, s))), S.steel), hubs: part([...axle].map((x) => at(x, form.cylinder(0.022, 0.09, { segments: 16 }).rotate(90))), S.steel),
    frame: part([pipe(low, [seat[0] + 0.02, seat[1] - 0.06, 0]), pipe([seat[0] + 0.02, seat[1] - 0.1, 0], [head[0], head[1] - 0.04, 0]), pipe(low, [head[0] + 0.02, head[1] - 0.12, 0], 0.017), ...[-0.03, 0.03].flatMap((z) => [pipe([low[0], low[1], z], [rear[0], rear[1], z], 0.009), pipe([seat[0] + 0.01, seat[1] - 0.1, z * 0.6], [rear[0], rear[1], z], 0.008), form.tube([[head[0] + 0.015, head[1] - 0.12, z * 0.7], [head[0] + 0.07, 0.52, z], [front[0], front[1], z]], 0.01, { sides: 10 })]), pipe([head[0] - 0.01, head[1] + 0.06, 0], [head[0] + 0.02, head[1] - 0.14, 0], 0.019)], S.frame),
    guards: part([...axle].map((x) => form.sweep(outline.rect(0.045, 0.006, { round: 0.002 }), range(15).map((i): Vec3 => { const a = (0.12 + (i / 14) * 0.78) * Math.PI; return [x + Math.cos(a) * (r + 0.04), r + 0.016 + Math.sin(a) * (r + 0.04), 0]; }), { up: [0, 0, 1] })), S.frame),
    bars: part([form.tube([[head[0] - 0.16, head[1] + 0.12, -0.26], [head[0] - 0.02, head[1] + 0.15, -0.2], [head[0] + 0.03, head[1] + 0.09, 0], [head[0] - 0.02, head[1] + 0.15, 0.2], [head[0] - 0.16, head[1] + 0.12, 0.26]], 0.011, { sides: 10 }), form.tube([seat, [low[0] - 0.1, low[1] + 0.35, 0]], 0.012, { sides: 10 })], S.steel),
    saddle: part(sdf.blend(0.05, sdf.ellipsoid(0.085, 0.03, 0.075).move(-0.05, 0, 0), sdf.ellipsoid(0.09, 0.022, 0.03).move(0.08, 0.004, 0)).mesh({ detail: 40 }).move(seat[0], seat[1] + 0.03, 0), S.leather), grips: part([-0.23, 0.23].map((z) => form.tube([[head[0] - 0.19, head[1] + 0.115, z * 1.13], [head[0] - 0.09, head[1] + 0.133, z]], 0.018, { sides: 12 })), S.leather),
    crank: part([ring, form.box(0.016, 0.3, 0.012, { bevel: 0.003 }).rotate(0, 0, 35).move(crank[0], crank[1], 0.0), form.box(0.09, 0.02, 0.055, { bevel: 0.006 }).move(crank[0] - 0.086, crank[1] + 0.123, 0.08), form.box(0.09, 0.02, 0.055, { bevel: 0.006 }).move(crank[0] + 0.086, crank[1] - 0.123, -0.06)], S.steel),
    chain: repeat(part(outline.slot([-0.006, 0], [0.006, 0], 0.011).extrude(0.008), S.brass), links),
    basket: model({ wires: part([...[0, 0.06, 0.12, 0.18].map((y) => outline.rect(0.24 + y * 0.3, 0.3 + y * 0.3, { round: 0.04 }).frame(0.006).extrude(0.006).rotate(90).move(0, y, 0)), ...range(20).map((i) => { const a = (i / 20) * TAU, c = Math.cos(a), s = Math.sin(a), k = 1 / Math.max(Math.abs(c), Math.abs(s)); return form.tube([[c * k * 0.118, 0, s * k * 0.148], [c * k * 0.146, 0.18, s * k * 0.176]], 0.003, { sides: 5 }); })], S.leather) }).move(head[0] + 0.2, head[1] - 0.04, 0),
  });
}

/** The bicycle's chain, off its wheels: a loop that hangs from a hand at the origin. */
export function slackChain(): Model {
  const at = (u: number): Vec2 => { const a = u * TAU; return [0.062 * Math.sin(a) * (0.35 + 0.65 * (1 - Math.cos(a)) / 2), -0.215 * (1 - Math.cos(a))]; }, n = 52;
  const places = range(n).map((i): Place => { const [x, y] = at(i / n), [u, v] = at((i + 0.5) / n); return { at: [x, y, 0], turn: [0, 0, Math.atan2(v - y, u - x) / RAD] }; });
  return model({ links: repeat(part([outline.slot([-0.009, 0], [0.009, 0], 0.017).extrude(0.006).move(0, 0, 0.006), outline.slot([-0.009, 0], [0.009, 0], 0.017).extrude(0.006).move(0, 0, -0.006), form.cylinder(0.005, 0.02, { segments: 8 }).rotate(90)], S.brass), places) });
}

/** A stump with a kettle on it. 'lid' can be taken. */
export const KETTLE = { stump: 0.62, lid: 0.62 + 0.262 };
export function kettle(): Model {
  const y = KETTLE.stump;
  return model({
    stump: part(form.lathe([[0, -0.2], [0.36, -0.2], [0.31, 0.03], [0.27, 0.2], [0.255, y], [0, y]], { segments: 40 }).warp((p) => { const a = Math.atan2(p.z, p.x), k = 1 + 0.05 * Math.sin(a * 5) + 0.03 * Math.sin(a * 11 + 2) + (p.y < 0.1 ? 0.16 * Math.max(0, Math.sin(a * 4)) : 0); p.x *= k; p.z *= k; }), S.bark), top: part(form.cylinder(0.236, 0.012, { segments: 40 }).move(0, y + 0.004, 0), S.cut),
    pot: part([form.lathe([[0, 0.012], [0.15, 0.012], [0.172, 0.03], [0.178, 0.085], [0.165, 0.16], [0.13, 0.225], [0.115, 0.24], [0.11, 0.25], [0, 0.25]], { segments: 56, smooth: 2 }).move(0, y, 0), form.tube([[0.14, y + 0.075, 0], [0.22, y + 0.11, 0], [0.255, y + 0.19, 0], [0.3, y + 0.235, 0]], [0.036, 0.028, 0.02, 0.018], { sides: 18 })], S.enamel, { smooth: 60 }),
    rim: part([form.torus(0.114, 0.007).rotate(90).move(0, y + 0.248, 0), form.torus(0.151, 0.006).rotate(90).move(0, y + 0.018, 0), form.torus(0.0185, 0.004).rotate(0, 90, 38).move(0.3, y + 0.235, 0)], S.blue),
    handle: part([form.tube(range(13).map((i): Vec3 => { const a = Math.PI * (0.04 + (0.92 * i) / 12); return [Math.cos(a) * 0.15, y + 0.2 + Math.sin(a) * 0.23, 0]; }), 0.008, { sides: 10 }), form.cylinder(0.018, 0.12, { segments: 16, bevel: 0.005 }).rotate(0, 0, 90).move(0, y + 0.43, 0)], S.blue),
    lid: looseLid().move(0, KETTLE.lid - 0.012, 0),
  });
}

// ---------- the cottage ----------

/** Its front looks along +z; the front wall is at z = 0, the middle of the door at x = 0. */
export const HOUSE = { w: 7.4, d: 4.2, h: 2.62, rise: 1.75, step: 0.37, porch: 1.05 };
export function house(): Model {
  const { w, d, h, rise, step, porch } = HOUSE, y0 = 0.3, rng = random(12), over = 0.42;
  const windows: Vec2[] = [[-2.35, 1.72], [2.35, 1.72]], hole = (x: number, y: number, ww: number, hh: number) => form.box(ww, hh, 1).move(x, y, 0);
  const wall = form.box(w, h, 0.14).move(0, y0 + h / 2, -0.07).subtract(hole(0, y0 + 1.06, 0.98, 2.14), ...windows.map(([x, y]) => hole(x, y, 1.02, 1.12)));
  const gable = (x: number) => outline.polygon([[-d / 2, 0], [d / 2, 0], [d / 2, h], [0, h + rise], [-d / 2, h]]).extrude(0.14).rotate(0, 90).move(x, y0, -d / 2);
  const slope = Math.hypot(d / 2, rise), tilt = Math.atan2(rise, d / 2) / RAD, rows = 15;
  const shingle = form.box(0.3, 0.032, 0.34, { bevel: 0.008 });
  const roofs = [1, -1].flatMap((s) => range(rows).flatMap((r): Place[] => range(Math.round((w + over * 2) / 0.29)).map((i) => {
    const along = (r / (rows - 1)) * (slope + 0.28) - 0.1, x = -w / 2 - over + 0.145 + i * 0.29 + (r % 2 ? 0.12 : 0) + rng.range(-0.015, 0.015), t = s * tilt;
    return { at: [x, y0 + h + rise - along * Math.sin(tilt * RAD) + 0.075 + rng.range(-0.008, 0.008), -d / 2 + s * along * Math.cos(tilt * RAD)], turn: [t - s * 4 + rng.range(-2, 2), 0, rng.range(-1.6, 1.6)], scale: [rng.range(0.9, 1.05), 1, rng.range(0.95, 1.12)] };
  })));
  const casing = (ww: number, hh: number) => outline.rect(ww + 0.2, hh + 0.2).hole(outline.rect(ww, hh)).extrude(0.06, { bevel: 0.01 });
  const bars = (ww: number, hh: number) => [form.box(0.04, hh, 0.04), ...[-0.17, 0.17].map((k) => form.box(ww, 0.035, 0.04).move(0, hh * k, 0)), outline.rect(ww, hh).frame(0.045).extrude(0.04)];
  const curtain = (side: number) => form.patch((u, v) => [side * (0.5 - 0.3 * u * (0.55 + 0.45 * Math.abs(v - 0.35))), 0.55 - 1.1 * v, 0.03 * Math.sin(u * 16)], { cells: [24, 6] });
  // The porch: two posts, a small gable, and the steps he will sit on.
  const pw = 1.72, py = 2.28, pr = 0.62, pslope = Math.hypot(pw / 2 + 0.2, pr), ptilt = Math.atan2(pr, pw / 2 + 0.2) / RAD;
  return model({
    base: part([form.box(w + 0.1, y0 + 0.02, d + 0.06, { bevel: 0.03 }).move(0, y0 / 2 - 0.01, -d / 2)], S.stone),
    walls: part([wall, form.box(w, h, 0.14).move(0, y0 + h / 2, -d + 0.07)], S.boards), ends: part([gable(-w / 2 + 0.07), gable(w / 2 - 0.07)], S.boards),
    corners: part([...[-1, 1].map((s) => form.box(0.16, h, 0.16, { bevel: 0.012 }).move(s * (w / 2 - 0.04), y0 + h / 2, -0.03)), form.box(w + 0.1, 0.16, 0.05, { bevel: 0.01 }).move(0, y0 + h - 0.06, 0.01), form.box(w + over * 2, 0.16, 0.04, { bevel: 0.008 }).move(0, y0 + h - 0.12 + 0.02, over * 0.72)], S.white),
    casings: part([...windows.map(([x, y]) => casing(1.02, 1.12).move(x, y, 0.02)), ...windows.map(([x, y]) => form.box(1.36, 0.06, 0.16, { bevel: 0.012 }).move(x, y - 0.68, 0.06)), casing(0.98, 2.14).move(0, y0 + 1.06, 0.02), ...windows.flatMap(([x, y]) => bars(1.02, 1.12).map((b) => b.move(x, y, -0.04)))], S.white),
    glass: part(windows.map(([x, y]) => form.box(1.02, 1.12, 0.01).move(x, y, -0.08)), S.dark), curtains: part(windows.flatMap(([x, y]) => [-1, 1].map((s) => curtain(s).move(x, y, -0.065))), S.curtain),
    door: part([form.box(0.98, 2.14, 0.06).move(0, y0 + 1.06, -0.06), ...[[-0.23, 0.5], [0.23, 0.5], [-0.23, 1.02], [0.23, 1.02]].map(([x, y]) => outline.rect(0.34, 0.4).frame(0.03).extrude(0.02, { bevel: 0.006 }).move(x!, y0 + y!, -0.025)), outline.rect(0.62, 0.42, { round: 0.04 }).frame(0.05).extrude(0.03, { bevel: 0.008 }).move(0, y0 + 1.68, -0.02)], S.door),
    peep: part(outline.rect(0.54, 0.34).extrude(0.01).move(0, y0 + 1.68, -0.028), S.dark), brass: part([form.sphere(0.034).move(0.38, y0 + 0.98, 0.01), form.box(0.24, 0.05, 0.012, { bevel: 0.004 }).move(0, y0 + 1.3, -0.022)], S.brass),
    roof: repeat(part(shingle, S.slate), roofs), under: part([1, -1].map((s) => form.box(w + over * 2 - 0.02, 0.05, slope + 0.24).rotate(s * tilt, 0, 0).move(0, y0 + h + rise / 2 - 0.03, -d / 2 + s * (d / 4 + 0.03))), S.timber),
    chimney: part([form.box(0.62, 1.5, 0.5, { bevel: 0.015 }).move(1.9, y0 + h + rise + 0.1, -d / 2 - 0.2), form.box(0.74, 0.12, 0.62, { bevel: 0.02 }).move(1.9, y0 + h + rise + 0.82, -d / 2 - 0.2)], S.brick), pots: part([-0.14, 0.14].map((x) => form.cylinder(0.09, 0.3, { top: 0.07, segments: 20 }).move(1.9 + x, y0 + h + rise + 1.02, -d / 2 - 0.2)), S.brick),
    porch: part([...[-1, 1].flatMap((s) => [form.box(0.1, py - 0.1, 0.1, { bevel: 0.012 }).move(s * pw / 2, step + (py - 0.1) / 2, porch - 0.08), form.box(0.06, 0.4, 0.06, { bevel: 0.006 }).rotate(0, 0, s * 42).move(s * (pw / 2 - 0.14), step + py - 0.3, porch - 0.08)]), form.box(pw + 0.12, 0.12, 0.1, { bevel: 0.012 }).move(0, step + py - 0.1, porch - 0.08), ...[-1, 1].map((s) => form.box(0.08, 0.12, porch, { bevel: 0.01 }).move(s * pw / 2, step + py - 0.1, porch / 2)), outline.polygon([[-pw / 2 - 0.1, 0], [pw / 2 + 0.1, 0], [0, pr - 0.02]]).extrude(0.04).move(0, step + py - 0.04, porch - 0.1)], S.white),
    porchRoof: part([-1, 1].flatMap((s) => range(5).map((i) => form.box(0.27, 0.03, porch + 0.34, { bevel: 0.008 }).rotate(0, 0, -s * (ptilt - 3)).move(s * ((i + 0.5) / 5) * pslope * Math.cos(ptilt * RAD), step + py + pr + 0.02 - ((i + 0.5) / 5) * pslope * Math.sin(ptilt * RAD), porch / 2 + 0.06))), S.slate),
    deck: part([...range(8).map((i) => form.box(pw + 0.3, 0.05, porch / 8 - 0.008, { bevel: 0.008 }).move(0, step - 0.025, ((i + 0.5) / 8) * porch)), form.box(pw + 0.24, step - 0.05, 0.05).move(0, (step - 0.05) / 2, porch - 0.05)], S.timber),
    stoop: part([form.box(1.35, 0.17, 0.42, { bevel: 0.03 }).move(0.02, 0.07, porch + 0.2)], S.stone),
  });
}

// ---------- the bird and its nest ----------

/**
 * A blue tit, about life size times 1.3, looking along -x, its feet at y = 0. 'head' turns about the neck. Its markings are
 * painted, not modelled (`tit` and `titface` in look/stage.ts): a cap, a line through the eye, a green back, a line down
 * the front.
 */
export function tit(): Model {
  const soft = (x: number, y: number, z: number) => 0.00022 * Math.sin(x * 520 + 3 * Math.sin(z * 260)) * Math.sin(y * 430 + z * 190);
  const body = sdf.blend(0.03, sdf.ellipsoid(0.041, 0.037, 0.0355).rotate(0, 0, -30).move(0.003, 0.048, 0), sdf.ellipsoid(0.028, 0.029, 0.029).move(-0.022, 0.07, 0), sdf.ellipsoid(0.03, 0.014, 0.015).rotate(0, 0, -34).move(0.036, 0.036, 0)).ripple(0.001, soft);
  const skull = sdf.blend(0.014, sdf.ellipsoid(0.0285, 0.0265, 0.0262).move(-0.006, 0.0155, 0), sdf.ellipsoid(0.022, 0.017, 0.0225).move(0.0, 0.0, 0), sdf.ellipsoid(0.008, 0.0065, 0.0065).move(-0.0315, 0.0135, 0)).ripple(0.0006, soft);
  // A folded wing: shoulder, and three rows of feathers that lie over each other.
  const wing = (s: number) => [[0.0, 0.066, 0.026, 0.0185, 0], [0.017, 0.0555, 0.031, 0.0135, 1], [0.034, 0.0455, 0.032, 0.0095, 2], [0.05, 0.036, 0.029, 0.006, 3]].map(([x, y, long, high, k]) => sdf.ellipsoid(long!, high!, 0.0052).rotate(s * 9, 0, -31).move(x!, y!, s * (0.0335 - k! * 0.0052)).mesh({ detail: 34 }));
  const both = <T,>(make: (s: number) => T) => [make(1), make(-1)];
  return model({
    body: part(body.mesh({ detail: 84 }), S.tit, { smooth: 180 }), wings: part(both(wing).flat(), S.wing, { smooth: 180 }),
    bars: part(both((s) => sdf.ellipsoid(0.0125, 0.0021, 0.0022).rotate(s * 9, 0, 52).move(0.0105, 0.0605, s * 0.0352).mesh({ detail: 24 })), S.cheek, { smooth: 180 }),
    tail: part([0, 1, 2].map((k) => sdf.ellipsoid(0.036, 0.0022, 0.0085).rotate((k - 1) * 9, (k - 1) * 5, -31).move(0.074, 0.018 - Math.abs(k - 1) * 0.0012, (k - 1) * 0.005).mesh({ detail: 34 })), S.wing, { smooth: 180 }),
    legs: part([-1, 1].flatMap((s) => [form.tube([[0.0, 0.026, s * 0.012], [-0.004, 0.002, s * 0.014]], 0.0016, { sides: 6 }), ...[-28, 0, 28].map((a) => form.tube([[-0.004, 0.002, s * 0.014], [-0.004 - Math.cos(a * RAD) * 0.014, 0.001, s * 0.014 + Math.sin(a * RAD) * 0.014]], 0.0013, { sides: 5 }))]), S.beak),
    head: model({
      skull: part(skull.mesh({ detail: 84 }), S.titface, { smooth: 180 }),
      eyes: part(both((s) => form.sphere(0.0056, { segments: 28 }).move(-0.0252, 0.0195, s * 0.0158)), S.eye), glint: part(both((s) => form.sphere(0.0017).move(-0.0297, 0.0223, s * 0.0176)), S.cheek),
      beak: part([form.cylinder(0.0052, 0.0125, { top: 0.0006, segments: 16 }).scale(1, 1, 0.8).rotate(0, 0, 94).move(-0.0425, 0.0142, 0), form.cylinder(0.0042, 0.0095, { top: 0.0006, segments: 16 }).scale(1, 1, 0.8).rotate(0, 0, 84).move(-0.041, 0.0112, 0)], S.beak),
    }).move(-0.029, 0.083, 0),
  });
}

/** Old letters, a pile `h` high, long side along x. */
export function pile(w: number, d: number, h: number, seed = 3): Model {
  const rng = random(seed), n = Math.round(h / 0.0085), sheets = range(n).map((i) => ({ y: i * 0.0085, x: rng.range(-0.022, 0.022), z: rng.range(-0.012, 0.012), t: rng.range(-7, 7), k: rng.int(6) }));
  const letter = (s: (typeof sheets)[number]) => form.box(w, 0.0052, d, { bevel: 0.0016 }).rotate(rng.range(-0.7, 0.7), s.t, rng.range(-0.8, 0.8)).move(s.x, s.y + 0.004, s.z);
  const of = (ks: number[]) => sheets.filter((s) => ks.includes(s.k)).map(letter);
  return model({ a: part([...of([0, 1, 2, 3]), form.box(w, 0.004, d).move(0, h, 0)], S.paper), b: part([...of([4]), form.box(0.01, 0.004, 0.01)], S.paperB), c: part([...of([5]), form.box(0.01, 0.004, 0.01)], S.paperC) });
}

/** A nest of twigs and straw, `r` across, its rim at y = `h`. */
export function nest(r = 0.115, h = 0.075, seed = 5): Model {
  const rng = random(seed), twig = (long: number) => form.tube([[-long / 2, 0, 0], [0, 0.004, 0.012 * long * 6], [long / 2, 0, 0]], [0.0011, 0.0019, 0.0009], { sides: 5 });
  const places = (n: number): Place[] => range(n).map(() => { const a = rng() * TAU, k = rng(), rr = r * (0.72 + 0.3 * k + rng.range(-0.08, 0.08)); return { at: [Math.cos(a) * rr, h * (0.08 + 0.92 * k) + rng.range(-0.006, 0.008), Math.sin(a) * rr], turn: [rng.range(-16, 16), -(a / RAD) + 90 + rng.range(-24, 24), rng.range(-15, 15)], scale: rng.range(0.7, 1.25) }; });
  return model({ bowl: part(form.lathe([[0, 0.004], [r * 0.8, 0.006], [r * 1.0, h * 0.7], [r * 0.92, h * 0.86], [r * 0.7, h * 0.72], [r * 0.4, h * 0.36], [0, h * 0.28]], { segments: 40 }), S.twig), twigs: repeat(part(twig(0.11), S.twig), places(300)), straws: repeat(part(twig(0.13), S.straw), places(130)) });
}

/** All of it side by side, for a look: `kinelume model films/last-letter/models/things.ts`. */
export default defineModel(async ({ what = 'bus' }: { what?: string }) => {
  if (what === 'bus') return bus();
  if (what === 'mailbox') return mailbox('12');
  if (what === 'bicycle') return bicycle();
  if (what === 'kettle') return kettle();
  if (what === 'house') return house();
  if (what === 'tit') return model({ nest: nest().move(0, 0, 0), tit: tit().move(0, 0.045, 0), pile: pile(0.24, 0.16, 0.07).move(0, -0.08, 0) });
  if (what === 'fence') return model({ a: fence(10), b: pickets(6).move(0, 0, 2), pole: pole().move(0, 0, -2) });
  return bus();
});
