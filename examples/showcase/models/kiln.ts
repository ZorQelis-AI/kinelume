// The kiln: a vaulted oven in ink enamel, lined with brick, with a door that swings on real hinges.
// It stands on y = 0 and opens towards +z. Moving parts: 'door' (about its hinge), and 'hot' surfaces to light.
import { defineModel, form, model, outline, part, repeat, type Outline, type Vec2, type Vec3 } from 'kinelume/kiln';
import { BLACK, BRICK, DEG, FLARE, GLASS, HOT, INK, PORCELAIN, STEEL, facing, range } from './finishes';

/** A door-shaped outline: straight sides up to `spring`, then half a circle. */
const vault = (radius: number, spring: number): Outline =>
  outline.polygon([[-radius, 0], [radius, 0], ...range(97).map((i): Vec2 => { const t = (Math.PI * i) / 96; return [radius * Math.cos(t), spring + radius * Math.sin(t)]; })]);

export const MOUTH = { radius: 0.98, spring: 1.05, floor: 0.62 };
const DEPTH = 2.7;

export default defineModel(() => {
  const front = DEPTH / 2;
  const up = MOUTH.floor;
  const shell = vault(1.72, 1.5);
  const mouth = vault(MOUTH.radius, MOUTH.spring).move(0, up);
  const lining = vault(1.3, 1.05).move(0, up - 0.2);

  // Wedge bricks round the arch, plain ones up the sides.
  const [r0, r1] = [MOUTH.radius + 0.005, MOUTH.radius + 0.3];
  const count = 13, step = 180 / count, joint = 0.9;
  const wedge = (k: number): Outline => {
    const [a, b] = [k * step + joint / 2, (k + 1) * step - joint / 2].map((d) => d * DEG) as [number, number];
    const arc = (r: number, from: number, to: number) => range(5).map((i): Vec2 => { const t = from + ((to - from) * i) / 4; return [r * Math.cos(t), up + MOUTH.spring + r * Math.sin(t)]; });
    return outline.polygon([...arc(r1, a, b), ...arc(r0, b, a)]);
  };
  const course = MOUTH.spring / 4;
  const jamb = (side: number) => range(4).map((k) => form.box(r1 - r0, course - 0.016, 0.34, { bevel: 0.014 }).move(side * (r0 + r1) / 2, up + course * (k + 0.5), front - 0.1));

  // Heating wire along the vault.
  const wire = (z: number): Vec3[] => {
    const r = MOUTH.radius + 0.09;
    const points: Vec3[] = [[r, up + 0.16, z]];
    for (let d = 0; d <= 180; d += 6) points.push([r * Math.cos(d * DEG), up + MOUTH.spring + r * Math.sin(d * DEG), z]);
    points.push([-r, up + 0.16, z]);
    return points;
  };

  const hoop = vault(1.765, 1.5).hole(vault(1.7, 1.5).move(0, -0.01)).extrude(0.16, { bevel: 0.015 });
  const doorShape = vault(MOUTH.radius + 0.2, MOUTH.spring + 0.12).move(0, up - 0.12);
  const porthole = [0, up + MOUTH.spring + 0.12] as Vec2;
  const hinge = -(MOUTH.radius + 0.3);
  const rivet = facing([[0, 0], [0.045, 0], [0.045, 0.012], [0.03, 0.032], [0, 0.04]], 24);

  const door = model({
    plate: part(doorShape.hole(outline.circle(0.27, { segments: 64, at: porthole })).extrude(0.14, { bevel: 0.03 }).move(0, 0, 0.2), BLACK),
    lining: part(vault(MOUTH.radius - 0.03, MOUTH.spring).move(0, up).hole(outline.circle(0.22, { segments: 64, at: porthole })).extrude(0.24, { bevel: 0.03 }).move(0, 0, 0.02), BRICK),
    ring: part(facing([[0.24, 0], [0.4, 0], [0.4, 0.05], [0.37, 0.09], [0.29, 0.09], [0.26, 0.06]], 64, true).move(porthole[0], porthole[1], 0.26), STEEL),
    pane: part(form.cylinder(0.25, 0.02).rotate(90).move(porthole[0], porthole[1], 0.29), GLASS),
    straps: part([0.95, 1.85].map((y) => outline.slot([hinge, 0], [0.55, 0], 0.17).extrude(0.05, { bevel: 0.012 }).move(0, y - 0.02, 0.3)), STEEL),
    rivets: repeat(part(rivet, INK), [0.95, 1.85].flatMap((y) => [-0.85, -0.3, 0.42].map((x): Vec3 => [x, y - 0.02, 0.325]))),
    // The hand wheel that shuts it.
    wheel: part([
      form.torus(0.2, 0.026).move(0.8, 1.4, 0.44),
      ...range(3).map((k) => form.cylinder(0.018, 0.4).rotate(0, 0, k * 60).move(0.8, 1.4, 0.44)),
      form.cylinder(0.035, 0.22).rotate(90).move(0.8, 1.4, 0.36),
    ], STEEL, { smooth: 50 }),
    hub: part(facing([[0, 0], [0.06, 0], [0.06, 0.03], [0.04, 0.05], [0, 0.055]], 32).move(0.8, 1.4, 0.45), FLARE),
  });

  return model({
    shell: part(shell.hole(lining).extrude(DEPTH - 0.1, { bevel: 0.05 }), BLACK),
    back: part(shell.extrude(0.12, { bevel: 0.03 }).move(0, 0, -front + 0.02), BLACK),
    hoops: repeat(part(hoop, STEEL), [-1.0, 0, 1.0].map((z): Vec3 => [0, 0, z])),
    face: part([...range(count).map((k) => wedge(k).extrude(0.34, { bevel: 0.014 }).move(0, 0, front - 0.1)), ...jamb(1), ...jamb(-1)], BRICK),
    sill: part(form.box(2.7, 0.16, 0.52, { bevel: 0.03 }).move(0, up - 0.09, front - 0.06), BRICK),
    lining: part(lining.hole(mouth.offset(0.16)).extrude(DEPTH - 0.4, { bevel: 0 }).move(0, 0, -0.06), BRICK),
    floor: part(form.box(2.3, 0.16, DEPTH - 0.4).move(0, up - 0.09, -0.06), BRICK),
    hot: part([lining.extrude(0.05).move(0, 0, -front + 0.2)], HOT),
    wires: part(range(6).map((k) => form.tube(wire(-0.95 + k * 0.36), 0.026, { sides: 10 })), HOT, { smooth: 60 }),
    door: model({ leaf: door.move(-hinge, 0, 0) }).move(hinge, 0, front),
    knuckles: part([0.93, 1.83].map((y) => form.cylinder(0.07, 0.34, { bevel: 0.015 }).move(hinge, y, front + 0.3)), STEEL),
    feet: repeat(part(form.lathe([[0, -0.3], [0.2, -0.3], [0.2, -0.25], [0.1, -0.2], [0.09, 0.04], [0, 0.04]], { segments: 40 }), STEEL), [-1, 1].flatMap((x) => [-1, 1].map((z): Vec3 => [x * 1.35, 0, z * 1.0]))),
    pipe: part(form.lathe([[0.3, 3.1], [0.36, 3.14], [0.36, 3.24], [0.25, 3.3], [0.25, 4.3], [0.3, 4.32], [0.3, 4.4], [0.21, 4.4], [0.21, 3.1]], { segments: 64, closed: true }).move(0, 0, -0.55), STEEL),
    // The gauge beside the door.
    gauge: part(facing([[0, 0], [0.2, 0], [0.2, 0.06], [0.17, 0.09], [0.15, 0.07], [0, 0.07]], 64).move(1.36, 2.3, front - 0.02), PORCELAIN),
    needle: part(outline.polygon([[-0.012, -0.03], [0.012, -0.03], [0.004, 0.12], [-0.004, 0.12]]).extrude(0.01).rotate(0, 0, -50).move(1.36, 2.3, front + 0.06), FLARE),
    bezel: part(facing([[0.15, 0.07], [0.17, 0.1], [0.21, 0.1], [0.225, 0.06], [0.225, 0], [0.2, 0]], 64, true).move(1.36, 2.3, front - 0.02), STEEL),
  });
});
