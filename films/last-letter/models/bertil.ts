// Bertil: a tall, thin letterbox that learned to walk. Every part that moves is a model of its own, built round the joint it
// turns about: `look/actor.ts` puts the joints where they belong. One unit is a metre; he faces +z, his right side is -x.
import { Form, defineModel, finish, form, model, outline, part, repeat, sdf, type Place, type Vec2, type Vec3 } from 'kinelume/kiln';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const TAU = Math.PI * 2;

export const PAINT = {
  red: finish.matte('#a3513b', { name: 'red' }), cream: finish.matte('#d5c8a4', { name: 'cream' }), iron: finish.matte('#4b4640', { name: 'iron' }), brass: finish.metal('#c0933f', { name: 'brass' }),
  navy: finish.matte('#37475a', { name: 'navy' }), leather: finish.matte('#8a5230', { name: 'leather' }), rubber: finish.matte('#33302d', { name: 'rubber' }), steel: finish.metal('#a8a99c', { name: 'steel' }),
  lens: finish.glow('#ffd98a', 1, { base: '#f7e3b0', name: 'lens' }), dead: finish.matte('#5c625c', { name: 'dead' }), paper: finish.matte('#efe4c6', { name: 'paper', double: true }), dark: finish.matte('#241f1c', { name: 'dark' }),
  lid: finish.matte('#e6e0cf', { name: 'lid' }), blue: finish.matte('#3f6a86', { name: 'blue' }),
};
const { red, cream, iron, brass, navy, leather, rubber, steel, lens, dead, dark, lid, blue } = PAINT;

/** Lengths the actor needs too. */
export const BODY = { hip: 0.115, thigh: 0.5, shin: 0.5, ankle: 0.085, waist: 0.12, torso: 0.6, shoulder: 0.225, upper: 0.37, fore: 0.36, neck: 0.42 } as const;

const ball = (r: number) => form.cylinder(r, r * 1.5, { segments: 28, bevel: r * 0.22 }).rotate(0, 0, 90);
const rivet = (r = 0.011) => form.sphere(r).scale(1, 1, 0.55);
const cuff = (r: number, h: number, y: number) => form.cylinder(r, h, { segments: 28, bevel: Math.min(r, h) * 0.3 }).move(0, y, 0);

/** The chest: a pillar box with a slot for letters, a brass plate, and rows of rivets. The origin is the waist. */
function torso() {
  const w = 0.31, d = 0.23, h = BODY.torso;
  const plan = outline.rect(w, d, { round: 0.085 });
  const shell = plan.extrude(h, { bevel: 0.022, taper: 0.9 }).rotate(-90).move(0, h / 2, 0);
  const front = (y: number) => (d / 2) * (1 - 0.1 * (y / h));
  const slot = form.box(0.19, 0.026, 0.09, { bevel: 0.008 }).move(0, 0.43, front(0.43));
  const door = outline.rect(0.2, 0.24, { round: 0.018 });
  const onDoor = (o: Form) => o.rotate(2.2).move(0, 0.185, front(0.185) + 0.004);
  return model({
    shell: part(shell.subtract(slot), red),
    band: part([plan.offset(0.008).extrude(0.045, { bevel: 0.012 }).rotate(-90).move(0, 0.03, 0), plan.scale(0.905, 0.905).offset(0.01).extrude(0.05, { bevel: 0.014 }).rotate(-90).move(0, h - 0.028, 0)], navy),
    hollow: part(form.box(0.17, 0.016, 0.02).move(0, 0.43, front(0.43) - 0.034), dark),
    lip: part([form.box(0.225, 0.02, 0.026, { bevel: 0.007 }).move(0, 0.455, front(0.45) + 0.008), form.box(0.225, 0.013, 0.014, { bevel: 0.004 }).move(0, 0.409, front(0.41) + 0.005)], brass),
    door: part(onDoor(door.frame(0.013).extrude(0.012, { bevel: 0.004 })), navy),
    plate: part(onDoor(outline.rect(0.105, 0.05, { round: 0.006 }).extrude(0.012, { bevel: 0.003 }).move(0, 0.055, 0.004)), cream),
    horn: part([onDoor(form.torus(0.024, 0.0055).move(0, -0.03, 0.006)), onDoor(form.sphere(0.01).move(0.075, 0, 0.006))], brass),
    rivets: repeat(part(rivet(), brass), [...range(6).flatMap((i): Place[] => [-1, 1].map((s) => ({ at: [s * 0.132, 0.08 + i * 0.082, front(0.08 + i * 0.082) - 0.012], turn: [0, s * 22, 0] }))), ...range(5).flatMap((i): Place[] => [-1, 1].map((s) => ({ at: [s * (0.157 - i * 0.0026), 0.1 + i * 0.095, -0.055], turn: [0, s * 90, 0] })))]),
    yoke: part(form.cylinder(0.034, BODY.shoulder * 2 - 0.02, { segments: 24, bevel: 0.008 }).rotate(0, 0, 90).move(0, h - 0.055, -0.005), iron),
    collar: part([form.cylinder(0.078, 0.05, { segments: 36, top: 0.062, bevel: 0.012 }).move(0, h + 0.018, -0.01)], iron),
    waist: part(range(4).map((i) => form.torus(0.075 - i * 0.003, 0.019).rotate(90).move(0, -BODY.waist + 0.028 + i * 0.03, 0)), rubber),
  });
}

function pelvis() {
  return model({
    block: part([form.box(0.2, 0.11, 0.15, { bevel: 0.032 }).move(0, 0.045, 0), form.cylinder(0.07, 0.06, { segments: 30, bevel: 0.012 }).move(0, 0.1, 0)], iron),
    axle: part(form.cylinder(0.03, BODY.hip * 2 + 0.02, { segments: 20 }).rotate(0, 0, 90), steel),
  });
}

/** A tube between two joints along -y, with cuffs at both ends. */
const bone = (length: number, r: number, bottom = r * 0.86) => form.lathe([[0, -length + 0.03], [bottom, -length + 0.03], [bottom * 1.02, -length + 0.06], [r, -0.085], [r * 0.95, -0.032], [0, -0.032]], { segments: 28 });

/** Belt or chain: the path round two wheels, for the outside of the right thigh. */
const loop = (r1: number, r2: number, length: number, n: number): { at: Vec2; turn: number }[] => {
  const straight = Math.hypot(length, r1 - r2), a1 = Math.PI * r1, a2 = Math.PI * r2, all = 2 * straight + a1 + a2;
  return range(n).map((i) => {
    let s = (i / n) * all;
    if (s < straight) { const k = s / straight; return { at: [r1 + (r2 - r1) * k, -length * k], turn: -90 }; }
    s -= straight;
    if (s < a2) { const a = -s / r2; return { at: [Math.cos(a) * r2, -length + Math.sin(a) * r2], turn: (a * 180) / Math.PI - 90 }; }
    s -= a2;
    if (s < straight) { const k = s / straight; return { at: [-(r2 + (r1 - r2) * k), -length + length * k], turn: 90 }; }
    s -= straight;
    const a = Math.PI - s / r1;
    return { at: [Math.cos(a) * r1, Math.sin(a) * r1], turn: (a * 180) / Math.PI - 90 };
  });
};

const DRIVE = { hip: 0.062, knee: 0.046, out: 0.062 };
function thigh(side: number) {
  const s = side, L = BODY.thigh;
  const wheel = (teeth: number, r: number) => outline.gear({ teeth, module: (2 * r) / teeth }).hole(outline.circle(r * 0.28), outline.spokes({ inner: r * 0.4, outer: r * 0.74, count: 5, width: r * 0.2 })).extrude(0.014, { bevel: 0.002 });
  return model({
    hip: part(ball(0.056), iron),
    tube: part(bone(L, 0.041, 0.035), cream),
    cuffs: part([cuff(0.047, 0.035, -0.085), cuff(0.041, 0.03, -L + 0.075)], navy),
    ...(side < 0 ? {
      wheels: part([wheel(18, DRIVE.hip).rotate(0, 90), wheel(14, DRIVE.knee).rotate(0, 90).move(0, -L, 0)].map((w) => w.move(s * DRIVE.out, 0, 0)), steel),
      belt: part(form.sweep(outline.rect(0.008, 0.02, { round: 0.003 }), loop(DRIVE.hip, DRIVE.knee, L, 72).map(({ at }): Vec3 => [s * DRIVE.out, at[1], at[0]]), { closed: true, up: [1, 0, 0] }), rubber),
      chain: repeat(part([outline.slot([-0.008, 0], [0.008, 0], 0.013).extrude(0.005).move(0, 0, 0.007), outline.slot([-0.008, 0], [0.008, 0], 0.013).extrude(0.005).move(0, 0, -0.007), form.cylinder(0.0045, 0.02, { segments: 8 }).rotate(90)], brass),
        loop(DRIVE.hip + 0.004, DRIVE.knee + 0.004, L, 58).map(({ at, turn }): Place => ({ at: [s * DRIVE.out, at[1], -at[0]], turn: [0, 90, turn] }))),
    } : {}),
  });
}

function shin() {
  const L = BODY.shin;
  return model({
    knee: part(ball(0.047), iron),
    cap: part(sdf.sphere(0.052).subtract(sdf.box(0.2, 0.2, 0.1).move(0, 0, -0.045), 0.006).mesh({ detail: 36 }).move(0, 0.002, 0.012), red),
    tube: part(bone(L, 0.034, 0.042), cream),
    cuffs: part([cuff(0.04, 0.03, -0.08), cuff(0.05, 0.05, -L + 0.07)], navy),
    ankle: part(ball(0.034).move(0, -L, 0), iron),
  });
}

/** An iron boot with a round toe. The origin is the ankle; the sole is BODY.ankle below. */
function foot() {
  const y = -BODY.ankle;
  const sole = outline.polygon([[-0.05, -0.075], [0.05, -0.075], [0.058, 0.0], [0.066, 0.09], [0.05, 0.155], [0, 0.178], [-0.05, 0.155], [-0.066, 0.09], [-0.058, 0]]).round(0.02);
  return model({
    boot: part(sdf.blend(0.045, sdf.ellipsoid(0.06, 0.045, 0.082).move(0, y + 0.05, 0.088), sdf.box(0.09, 0.075, 0.11, { round: 0.03 }).move(0, y + 0.06, -0.012), sdf.cylinder(0.042, 0.06).move(0, -0.012, -0.004))
      .intersect(sdf.box(0.4, 0.4, 0.6).move(0, y + 0.214, 0), 0.004).mesh({ detail: 60 }), iron),
    sole: part(sole.extrude(0.018, { bevel: 0.005 }).rotate(90).move(0, y + 0.009, 0), leather),
    toe: part(form.torus(0.05, 0.007).scale(1.02, 0.9, 1).rotate(68).move(0, y + 0.046, 0.104), brass),
  });
}

/** The shoulder: a round cap over the joint. It is lost in the snow, and a kettle's lid takes its place. */
function upper(side: number) {
  const L = BODY.upper, s = side;
  return model({
    joint: part(ball(0.047), iron),
    guard: part(form.lathe([[0.088, 0], [0.086, 0.012], [0.066, 0.038], [0.034, 0.052], [0, 0.056]], { segments: 40, smooth: 3 }).thicken(0.007).rotate(0, 0, -s * 90).move(s * 0.034, 0, 0), red),
    guardRim: part([form.torus(0.088, 0.007).rotate(0, 90).move(s * 0.035, 0, 0), form.sphere(0.014).move(s * 0.09, 0, 0)], brass),
    ...(side < 0 ? kettleLid(s) : {}),
    tube: part(bone(L, 0.032, 0.028), cream), cuffs: part([cuff(0.038, 0.028, -0.09), cuff(0.034, 0.024, -L + 0.07)], navy),
  });
}
const lidParts = () => ({
  dome: form.lathe([[0.118, 0], [0.12, 0.007], [0.112, 0.013], [0.096, 0.02], [0.06, 0.042], [0.026, 0.052], [0, 0.054]], { segments: 48, smooth: 3 }).thicken(0.006),
  rim: form.torus(0.118, 0.006).rotate(90).move(0, 0.004, 0), knob: [form.cylinder(0.009, 0.03, { segments: 14 }).move(0, 0.066, 0), form.sphere(0.021).scale(1, 0.8, 1).move(0, 0.088, 0)],
});
function kettleLid(s: number) {
  const { dome, rim, knob } = lidParts(), on = (f: Form) => f.rotate(0, 0, -s * 90).move(s * 0.036, 0, 0);
  return { lid: model({ dome: part(on(dome), lid), rim: part(on(rim), blue), knob: part(knob.map(on), blue) }) };
}
/** The same lid on its own, standing, for the kettle and for his hand. */
export const looseLid = () => { const { dome, rim, knob } = lidParts(); return model({ dome: part(dome, lid), rim: part(rim, blue), knob: part(knob, blue) }); };

function fore() {
  const L = BODY.fore;
  return model({
    elbow: part([ball(0.037), form.cylinder(0.016, 0.08, { segments: 16 }).rotate(0, 0, 90)], iron),
    tube: part(bone(L, 0.027, 0.034), cream),
    cuffs: part([cuff(0.033, 0.024, -0.08), form.lathe([[0.03, -L + 0.115], [0.047, -L + 0.095], [0.05, -L + 0.045], [0.044, -L + 0.03], [0, -L + 0.03]], { segments: 30 })], navy),
    inner: part(form.cylinder(0.0425, 0.006, { segments: 30 }).move(0, -L + 0.0285, 0), iron),
    stripe: part(form.torus(0.0475, 0.0045).rotate(90).move(0, -L + 0.088, 0), brass),
    wrist: part(form.sphere(0.026).move(0, -L, 0), iron),
  });
}

/**
 * A hand of plates and pins. The origin is the wrist, fingers along -y, the palm faces +z (towards his front when the arm
 * hangs and the thumb is turned in). Each finger is two models: 'f0' and, inside it, 'tip'.
 */
export const FINGER = { near: 0.05, far: 0.042 };
export function hand(side: number) {
  const s = side;
  const segment = (length: number, r: number) => model({
    pin: part(form.cylinder(r * 0.95, r * 2.3, { segments: 16, bevel: r * 0.2 }).rotate(0, 0, 90), iron),
    tube: part(form.capsule(r * 0.92, length * 0.62).move(0, -length * 0.55, 0), cream),
  });
  const finger = (length: number, r: number) => segment(length * FINGER.near / 0.05, r).with('tip', segment(length * FINGER.far / 0.05, r * 0.9).move(0, -length, 0));
  return model({
    palm: part([sdf.box(0.074, 0.07, 0.026, { round: 0.011 }).mesh({ detail: 40 }).move(0, -0.055, 0)], cream),
    back: part([outline.rect(0.045, 0.04, { round: 0.008 }).extrude(0.006, { bevel: 0.002 }).move(0, -0.055, -0.015), form.cylinder(0.024, 0.024, { segments: 24, bevel: 0.005 }).move(0, -0.018, 0)], navy),
    f0: finger(0.05, 0.0105).move(-0.026, -0.093, 0), f1: finger(0.054, 0.011).move(0, -0.096, 0), f2: finger(0.049, 0.0105).move(0.026, -0.093, 0),
    thumb: finger(0.044, 0.0115).rotate(0, 0, s * 48).move(s * 0.036, -0.045, 0.006),
  });
}

/** The head: a lantern's case. The big lamp works; the small one went out long ago. The origin is where the neck holds it. */
export const LAMP: Vec3 = [0.046, 0.128, 0.205];
function head() {
  const w = 0.268, h = 0.262, d = 0.25;
  const skull = sdf.box(w, h, d, { round: 0.072 }).move(0, 0.142, 0).mesh({ detail: 40 });
  const [lx, ly] = LAMP;
  const barrel = (r: number, z0: number, z1: number) => form.lathe([[r * 0.86, z0], [r * 0.94, z0 + 0.012], [r * 0.94, z1 - 0.035], [r * 1.1, z1 - 0.022], [r * 1.12, z1 - 0.004], [r * 1.03, z1], [r * 0.93, z1 - 0.006], [r * 0.87, z1 - 0.03], [r * 0.5, z1 - 0.052], [0, z1 - 0.056], [0, z0]], { segments: 48 }).rotate(90);
  const glassy = (r: number, z: number) => form.lathe([[r, 0], [r * 0.8, 0.014], [r * 0.45, 0.024], [0, 0.028]], { segments: 40, smooth: 3 }).rotate(90).move(0, 0, z);
  const seam = outline.rect(w + 0.006, d + 0.006, { round: 0.074 }).frame(0.012).extrude(0.014, { bevel: 0.004 }).rotate(90);
  return model({
    skull: part(skull, red, { smooth: 60 }),
    seam: part(seam.move(0, 0.052, 0), iron),
    grille: part(range(4).map((i) => form.box(0.075 - i * 0.006, 0.007, 0.012, { bevel: 0.002 }).move(0.0, 0.043 - i * 0.0125 + 0.012, d / 2 - 0.004 - i * 0.0045)), iron),
    ears: part([-1, 1].flatMap((s) => [form.cylinder(0.05, 0.022, { segments: 36, bevel: 0.006 }).rotate(0, 0, 90).move(s * (w / 2 + 0.003), 0.14, -0.012), form.cylinder(0.021, 0.03, { segments: 24, bevel: 0.005 }).rotate(0, 0, 90).move(s * (w / 2 + 0.014), 0.14, -0.012)]), brass),
    barrel: part(barrel(0.088, 0.1, 0.212).move(lx, ly, 0), brass),
    lens: part(glassy(0.0815, 0.186).move(lx, ly, 0), lens, { smooth: 80 }),
    small: part(barrel(0.046, 0.1, 0.165).move(-0.083, ly + 0.012, 0), brass),
    dead: part(glassy(0.0425, 0.143).move(-0.083, ly + 0.012, 0), dead, { smooth: 80 }),
    crack: part([form.tube([[-0.11, 0.166, 0.165], [-0.09, 0.148, 0.173], [-0.096, 0.136, 0.172], [-0.07, 0.112, 0.167]], 0.0016, { sides: 5 }), form.tube([[-0.09, 0.148, 0.173], [-0.068, 0.158, 0.17]], 0.0014, { sides: 5 })], dark),
    socket: part(form.cylinder(0.052, 0.045, { segments: 30, top: 0.062, bevel: 0.01 }).move(0, 0.0, 0), iron),
  });
}

/** The cap: riveted on, long ago, so that the wind could not take it. The origin is the middle of its band. */
function cap() {
  const band = 0.152;
  const crown = form.lathe([[band - 0.004, 0.024], [band + 0.01, 0.036], [band + 0.052, 0.075], [band + 0.05, 0.092], [band + 0.018, 0.1], [0.07, 0.104], [0, 0.106]], { segments: 64, smooth: 3 }).warp((p) => { p.y += 0.036 * (p.z / 0.2) * (p.y > 0.05 ? 1 : 0.2) + 0.006 * Math.sin(Math.atan2(p.z, p.x) * 5) * (p.y > 0.06 ? 1 : 0); });
  const peak = form.patch((u, v) => {
    const a = Math.PI * (0.16 + 0.68 * u), r = band - 0.004 + 0.108 * v * Math.sin(Math.PI * (0.1 + 0.8 * u)) ** 0.75;
    return [Math.cos(a) * r, -0.012 - 0.052 * v ** 1.5 - 0.02 * v * Math.cos(a) ** 2, Math.sin(a) * r];
  }, { cells: [40, 10] }).thicken(0.009);
  return model({
    band: part(form.cylinder(band, 0.055, { segments: 64, bevel: 0.004 }).move(0, 0.002, 0), iron),
    crown: part(crown, navy, { smooth: 60 }),
    under: part(form.cylinder(band - 0.006, 0.03, { segments: 48 }).move(0, 0.036, 0), navy),
    piping: part([form.torus(band + 0.003, 0.0055).rotate(90).move(0, 0.03, 0)], brass),
    peak: part(peak, navy, { smooth: 60 }),
    badge: part([outline.star(12, 0.032, 0.026).extrude(0.01, { bevel: 0.003 }).rotate(-14).move(0, 0.058, band + 0.03), form.torus(0.013, 0.0035).rotate(-14).move(0, 0.057, band + 0.037)], brass),
    rivets: repeat(part(form.sphere(0.0115).scale(1, 1, 0.7), brass), range(12).map((i): Place => { const a = (i / 12) * 360 + 15; return { at: [Math.sin((a / 360) * TAU) * (band + 0.002), -0.006, Math.cos((a / 360) * TAU) * (band + 0.002)], turn: [0, a, 0] }; })),
  });
}

/** The satchel. The origin is the middle of its top edge; the flap turns about it. It hangs on his right, facing -x. */
export const BAG = { w: 0.3, h: 0.22, d: 0.085 };
function bag() {
  const { w, h, d } = BAG;
  const flap = form.patch((u, v) => { const y = -0.17 * v; return [(u - 0.5) * (w + 0.016) * (1 - 0.12 * v ** 3), y + 0.004, d / 2 + 0.006 + 0.012 * Math.sin(Math.min(1, v * 3) * Math.PI / 2) - 0.012 * v * v]; }, { cells: [16, 12] }).thicken(0.007);
  const shut = form.patch((u, v) => [(u - 0.5) * (w + 0.016), 0.006 + 0.006 * Math.sin(v * Math.PI), d / 2 + 0.012 - (d + 0.012) * v], { cells: [12, 8] }).thicken(0.007);
  return model({
    body: part(form.box(w, h, d, { bevel: 0.02 }).move(0, -h / 2, 0).shell(0.008, { open: '+y' }), leather),
    dark: part(form.box(w - 0.03, 0.004, d - 0.03).move(0, -0.05, 0), dark),
    trim: part([form.box(0.026, h - 0.02, 0.006, { bevel: 0.002 }).move(-0.085, -h / 2 - 0.004, d / 2 + 0.002), form.box(0.026, h - 0.02, 0.006, { bevel: 0.002 }).move(0.085, -h / 2 - 0.004, d / 2 + 0.002)], iron),
    flap: model({ leaf: part([flap, shut], leather, { smooth: 60 }), buckles: part([-0.085, 0.085].map((x) => outline.rect(0.034, 0.03, { round: 0.005 }).frame(0.006).extrude(0.006, { bevel: 0.0015 }).move(x, -0.14, d / 2 + 0.017)), brass) }).move(0, 0, d / 2).move(0, 0, -d / 2),
    rings: part([-1, 1].map((s) => form.torus(0.013, 0.003).move(s * (w / 2 - 0.004), 0.006, 0)), brass),
  });
}

export const pieces = () => ({
  torso: torso(), pelvis: pelvis(), thighR: thigh(-1), thighL: thigh(1), shinR: shin(), shinL: shin(), footR: foot(), footL: foot(),
  upperR: upper(-1), upperL: upper(1), foreR: fore(), foreL: fore(), handR: hand(-1), handL: hand(1), head: head(), cap: cap(), bag: bag(),
});

/** Standing straight, for a look at him: `kinelume model films/last-letter/models/bertil.ts`. */
export default defineModel(() => {
  const p = pieces(), hipY = BODY.ankle + BODY.shin + BODY.thigh, top = hipY + 0.1 + BODY.waist, sh = top + BODY.torso - 0.055;
  const arm = (s: number, u: 'upperR' | 'upperL', f: 'foreR' | 'foreL', h: 'handR' | 'handL') => ({ [u]: p[u].move(s * BODY.shoulder, sh, 0), [f]: p[f].move(s * BODY.shoulder, sh - BODY.upper, 0), [h]: p[h].move(s * BODY.shoulder, sh - BODY.upper - BODY.fore, 0) });
  const leg = (s: number, t: 'thighR' | 'thighL', k: 'shinR' | 'shinL', f: 'footR' | 'footL') => ({ [t]: p[t].move(s * BODY.hip, hipY, 0), [k]: p[k].move(s * BODY.hip, hipY - BODY.thigh, 0), [f]: p[f].move(s * BODY.hip, BODY.ankle, 0) });
  return model({
    torso: p.torso.move(0, top, 0), pelvis: p.pelvis.move(0, hipY, 0), ...arm(-1, 'upperR', 'foreR', 'handR'), ...arm(1, 'upperL', 'foreL', 'handL'), ...leg(-1, 'thighR', 'shinR', 'footR'), ...leg(1, 'thighL', 'shinL', 'footL'),
    neck: part(form.tube([[0, top + BODY.torso, 0], [0, top + BODY.torso + 0.2, 0.05], [0, top + BODY.torso + 0.3, 0.1]], 0.04), iron),
    head: p.head.move(0, top + BODY.torso + 0.3, 0.1), cap: p.cap.move(0, top + BODY.torso + 0.3 + 0.262, 0.1), bag: p.bag.rotate(0, -90, 0).move(-0.27, hipY + 0.14, 0),
  });
});
