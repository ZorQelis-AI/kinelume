// The teapot: a turned body, a poured spout, a bent handle and a lid with a knob.
import { defineModel, finish, form, model, outline, part, type Vec2, type Vec3 } from 'kinelume/kiln';

export default defineModel(() => {
  const porcelain = finish.enamel('#f7f4ee', { coat: 1, rough: 0.22, name: 'porcelain' });
  const ink = finish.enamel('#14171c', { coat: 0.8, rough: 0.3, name: 'ink' });
  const flare = finish.enamel('#ff5a2b', { coat: 0.9, rough: 0.28, name: 'flare' });

  // Everything stands on y = 0. The wall is a closed profile, so the pot is hollow where the lid sits.
  const body: Vec2[] = [[0, 0.05], [0.3, 0.05], [0.33, 0], [0.4, 0], [0.42, 0.05], [0.56, 0.13], [0.68, 0.3], [0.715, 0.48], [0.665, 0.68], [0.52, 0.84], [0.36, 0.9], [0.345, 0.925], [0.3, 0.925], [0.3, 0.86], [0, 0.86]];
  const spout: Vec3[] = [[0.5, 0.3, 0], [0.7, 0.34, 0], [0.86, 0.47, 0], [0.95, 0.66, 0], [1.05, 0.83, 0], [1.14, 0.91, 0]];
  const mouth = outline.circle(0.1, { segments: 40 });
  const handle: Vec3[] = [[-0.46, 0.8, 0], [-0.62, 0.93, 0], [-0.86, 0.93, 0], [-1.02, 0.76, 0], [-1.02, 0.52, 0], [-0.88, 0.32, 0], [-0.62, 0.24, 0]];
  const lid: Vec2[] = [[0, 0.9], [0.36, 0.9], [0.372, 0.915], [0.36, 0.935], [0.24, 0.99], [0.1, 1.02], [0.05, 1.03], [0, 1.03]];
  const knob: Vec2[] = [[0, 1.02], [0.045, 1.02], [0.05, 1.06], [0.085, 1.095], [0.095, 1.135], [0.075, 1.175], [0.03, 1.195], [0, 1.197]];
  const turned = (profile: Vec2[], segments = 128) => form.lathe(profile, { segments, smooth: 8 });
  return model({
    body: part(turned(body, 160), porcelain, { smooth: 50 }),
    spout: part(form.sweep(mouth, bend(spout), { size: (s) => 1.65 - 1.05 * s ** 0.7 }).subtract(form.sweep(mouth.scale(0.72), bend(spout), { size: (s) => 1.65 - 1.05 * s ** 0.7 }).move(0.02, 0.02, 0)), porcelain, { smooth: 50 }),
    lid: part(turned(lid), porcelain, { smooth: 50 }),
    knob: part(turned(knob, 64), flare, { smooth: 60 }),
    handle: part(form.sweep(outline.ellipse(0.045, 0.075, { segments: 40 }), bend(handle), { up: [0, 0, 1] }), ink, { smooth: 60 }),
  });
});

/** A smooth path through the points (Catmull-Rom), so that swept forms have no corners. */
function bend(points: Vec3[], steps = 12): Vec3[] {
  const at = (i: number) => points[Math.min(points.length - 1, Math.max(0, i))]!;
  return points.flatMap((_, i) => (i === points.length - 1 ? [at(i)] : Array.from({ length: steps }, (_, k): Vec3 => {
    const t = k / steps, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return [0, 1, 2].map((n) => 0.5 * (2 * b[n]! + (c[n]! - a[n]!) * t + (2 * a[n]! - 5 * b[n]! + 4 * c[n]! - d[n]!) * t * t + (3 * b[n]! - a[n]! - 3 * c[n]! + d[n]!) * t ** 3)) as Vec3;
  })));
}
