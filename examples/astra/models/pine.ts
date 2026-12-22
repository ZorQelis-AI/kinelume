// A spruce: tiers of drooping boughs around a trunk, each tier one ragged skirt. The world lays the snow on it.
import { defineModel, finish, form, model, part, random } from 'kinelume/kiln';

export default defineModel(({ seed = 1, tiers = 9 }: { seed?: number; tiers?: number }) => {
  const rng = random(seed), needles = finish.matte('#1c2b25', { name: 'needles', double: true });
  const skirts = Array.from({ length: tiers }, (_, k) => {
    const share = k / (tiers - 1), radius = (1.05 - 0.93 * share ** 0.85) * rng.range(0.92, 1.08), y = 0.75 + 4.05 * share, droop = 0.55 * (1 - 0.45 * share), boughs = Math.round(15 - 7 * share), start = rng.range(0, 6.28);
    const long = Array.from({ length: boughs }, () => rng.range(0.78, 1.12)), lift = Array.from({ length: boughs }, () => rng.range(-0.06, 0.06));
    return form.patch((u, v) => {
      const at = u * boughs, i = Math.floor(at) % boughs, near = 1 - Math.abs((at % 1) - 0.5) * 2; // 1 along a bough, 0 between two
      const reach = v * radius * (0.56 + 0.44 * near ** 0.7 * long[i]!), a = start + u * Math.PI * 2;
      return [Math.cos(a) * reach, y + 0.34 * (1 - v) - droop * v ** 1.7 - 0.16 * v * (1 - near) + lift[i]! * v * near, Math.sin(a) * reach];
    }, { cells: [boughs * 4, 5] });
  });
  return model({ needles: part(skirts, needles, { smooth: 60 }), trunk: part(form.cylinder(0.11, 4.9, { top: 0.02, segments: 10 }).move(0, 2.35, 0), finish.matte('#33271f', { name: 'trunk' })) });
});
