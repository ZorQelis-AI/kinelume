// A mug with a mark on it. Look at it while you work: kinelume model models/mug.ts
import { defineModel, finish, form, model, outline, part, type Vec2, type Vec3 } from 'kinelume/kiln';

/** Any single-colour SVG path will do. Pieces should overlap or keep apart: two that meet in one point make a bad edge. */
const LOGO = 'M0 0H16V80H0ZM22 39.4L44 0H70ZM22 40.6L70 80H44Z';

export default defineModel(({ color = '#1f3a5f', mark = '#f4efe6' }: { color?: string; mark?: string }) => {
  const glaze = finish.enamel(color, { coat: 0.9, rough: 0.28, name: 'glaze' });
  // A closed profile, [radius, height]: up the outside, over the rim, down the inside. Smooth corners come from `smooth`.
  const wall: Vec2[] = [[0, 0], [0.42, 0], [0.47, 0.03], [0.5, 0.1], [0.5, 1.06], [0.485, 1.09], [0.465, 1.09], [0.45, 1.06], [0.45, 0.12], [0.42, 0.08], [0, 0.08]];
  const grip: Vec3[] = Array.from({ length: 25 }, (_, i) => { const a = (-80 + (160 * i) / 24) * (Math.PI / 180); return [0.46 + 0.34 * Math.cos(a), 0.56 + 0.33 * Math.sin(a), 0]; });
  // The mark, 0.42 high, bent round the wall (its radius is 0.5) and standing out by a hair.
  const logo = outline.path(LOGO).fit(Infinity, 0.42).extrude(0.02, { bevel: 0.004 }).refine(0.04).warp((p) => {
    const a = p.x / 0.5, r = 0.505 + p.z;
    p.set(r * Math.sin(a), p.y + 0.56, r * Math.cos(a));
  });
  return model({
    body: part(form.lathe(wall, { segments: 128, smooth: 4 }), glaze, { smooth: 50 }),
    handle: part(form.sweep(outline.ellipse(0.045, 0.075), grip, { up: [0, 0, 1] }), glaze, { smooth: 60 }),
    logo: part(logo, finish.enamel(mark, { coat: 0.5, rough: 0.4, name: 'mark' }), { smooth: 40 }),
  });
});
