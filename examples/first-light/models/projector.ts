// The projector as a whole: a cast body, two reels on their arms, a lamp house that glows through its vents, and the lens.
// It throws its light along +x. The reels and the lens are the ones of models/machine.ts.
import { finish, form, model, outline, part, repeat, type Vec3 } from 'kinelume/kiln';

export const LENS: Vec3 = [2.95, 1.55, 0];
export const REELS: Vec3[] = [[-1.55, 4.35, 0], [1.5, 4.6, 0]];
export const REEL = 0.92;

export function projector() {
  const enamel = finish.enamel('#1d3a34', { coat: 0.8, rough: 0.3, name: 'cast' }), brass = finish.metal('#c9983f', { rough: 0.24, name: 'brass' }), steel = finish.metal('#b9bec6', { rough: 0.24, name: 'steel' }), dark = finish.enamel('#0d1013', { rough: 0.35, name: 'enamel' }), glow = finish.glow('#ffb25a', 1, { name: 'vent' });
  // The side of the body, with a window onto the works and slots over the lamp.
  const side = outline.polygon([[-2.6, 0.35], [2.0, 0.35], [2.0, 2.35], [1.55, 2.75], [-0.5, 2.75], [-0.75, 3.0], [-2.35, 3.0], [-2.6, 2.75]]).round(0.16, 8);
  const slots = [0, 1, 2, 3, 4, 5].map((i) => outline.slot([-2.12 + i * 0.23, 1.55], [-2.12 + i * 0.23, 2.45], 0.105));
  const cheek = side.hole(...slots).extrude(0.09, { bevel: 0.03, bevelSegments: 4 });
  const trim = side.offset(-0.12).frame(0.035).extrude(0.03, { bevel: 0.01 });
  const arm = (from: Vec3, to: Vec3) => form.tube([from, [(from[0] + to[0]) / 2 + 0.05, (from[1] + to[1]) / 2, 0], to], [0.15, 0.115, 0.13], { sides: 20 });
  const film = (from: Vec3, to: Vec3) => { const dx = to[0] - from[0], dy = to[1] - from[1], long = Math.hypot(dx, dy); return form.box(long, 0.012, 0.44).rotate(0, 0, (Math.atan2(dy, dx) * 180) / Math.PI).move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 0); };
  return model({
    cheeks: part([cheek.move(0, 0, 0.86), cheek.move(0, 0, -0.86)], enamel),
    core: part(side.offset(-0.05).extrude(1.6), dark),
    lamp: part(form.box(1.5, 1.1, 1.66).move(-1.55, 2, 0), glow),
    trim: part([trim.move(0, 0, 0.925), trim.move(0, 0, -0.925)], brass),
    foot: part(form.box(5.4, 0.34, 2.2, { bevel: 0.08 }).move(-0.3, 0.17, 0), enamel),
    feet: repeat(part(form.cylinder(0.17, 0.12, { bevel: 0.03 }), dark), [[-2.6, -0.03, 0.8], [-2.6, -0.03, -0.8], [2.0, -0.03, 0.8], [2.0, -0.03, -0.8]]),
    arms: part([arm([-1.4, 2.8, 0], [REELS[0]![0], REELS[0]![1], -0.42]), arm([0.9, 2.6, 0], [REELS[1]![0], REELS[1]![1], -0.42])], enamel, { smooth: 60 }),
    chimney: part(form.lathe([[0.3, 2.95], [0.3, 3.3], [0.42, 3.32], [0.42, 3.4], [0, 3.46]], { segments: 48 }).move(-2.05, 0, 0.35), dark),
    collar: part(form.lathe([[0.86, -0.12], [0.98, -0.1], [0.98, 0.1], [0.86, 0.12]], { segments: 96, closed: true, axis: 'z' }).rotate(0, 90, 0).move(2.05, LENS[1], 0), brass),
    knobs: part([[0.4, 0.95, 0.22], [1.25, 0.95, 0.16], [0.4, 1.95, 0.13]].flatMap(([x, y, r]) => [form.cylinder(r!, 0.16, { bevel: 0.03 }).rotate(90).move(x!, y!, 1.0), form.cylinder(r! * 0.35, 0.24, { bevel: 0.02 }).rotate(90).move(x!, y!, 1.02)]), steel),
    screws: repeat(part(form.cylinder(0.055, 0.05, { bevel: 0.012 }).rotate(90), steel), [[-2.35, 0.6, 0.92], [1.75, 0.6, 0.92], [1.75, 2.2, 0.92], [-2.35, 2.72, 0.92], [-0.6, 0.6, 0.92]] as Vec3[]),
    film: part([film([REELS[1]![0] + 0.62, REELS[1]![1] - 0.9, 0], [1.72, 2.7, 0]), film([-0.95, 2.95, 0], [REELS[0]![0] + 0.55, REELS[0]![1] - 0.62, 0])], finish.plastic('#2b1a10', { rough: 0.18, name: 'celluloid', double: true })),
  });
}
