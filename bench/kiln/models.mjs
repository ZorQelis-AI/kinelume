// The twenty models of the comparison, written in Kiln. They are the ones Sculta measures itself with: its 12 benchmark
// tasks and its 8 boolean workloads (github.com/wrong-nebula/sculta, bench/). Sizes and segments are the same; Kiln's up is y.
//   (x, y, z) there is (x, z, -y) here.
/** Where mill_slots_bores is cut, in order: [what, x, y]. */
const MILL = [['slot', -4, 0], ['slot', -3.6, 0], ['slot', -3.2, 0], ['slot', -2.8, 0], ['slot', -2.4, 0], ['slot', -2, 0], ['slot', -1.6, 0], ['slot', -1.2, 0], ['slot', -0.8, 0], ['slot', -0.4, 0], ['slot', 0, 0], ['slot', 0.4, 0], ['slot', 0.8, 0], ['slot', 1.2, 0], ['slot', 1.6, 0], ['slot', 2, 0], ['slot', 2.4, 0], ['slot', 2.8, 0], ['slot', 3.2, 0], ['slot', 3.6, 0], ['bore', 4.5, -2.5], ['bore', 4.5, -1.95], ['bore', 4.5, -1.4], ['bore', 4.5, -0.85], ['bore', 4.5, -0.3], ['bore', 4.5, 0.25], ['bore', 4.5, 0.8], ['bore', 4.5, 1.35], ['bore', 4.5, 1.9], ['bore', 4.5, 2.45]];
export const models = ({ form, outline, cage }) => {
  const cyl = (r, h, segments = 32) => form.cylinder(r, h, { segments });
  const alongX = (f) => f.rotate(0, 0, 90), alongY = (f) => f.rotate(90);
  const range = (n, of) => Array.from({ length: n }, (_, i) => of(i));
  const lathe = (profile, segments) => form.lathe(profile, { segments });
  const upright = (o, h, base) => o.extrude(h, { center: false }).rotate(-90).move(0, base, 0);
  return {
    flange_plate: () => form.box(4, 0.4, 2).subtract(cyl(0.5, 1), ...[[1.4, 0.5], [-1.4, 0.5], [1.4, -0.5], [-1.4, -0.5]].map(([x, z]) => cyl(0.25, 1).move(x, 0, z))),
    l_bracket: () => form.box(2, 0.4, 1).move(0, -0.8, 0).add(form.box(0.4, 2, 1).move(-0.8, 0, 0)).subtract(cyl(0.25, 1).move(0.4, -0.8, 0), alongX(cyl(0.25, 1)).move(-0.8, 0.4, 0)),
    pipe_tee: () => alongX(cyl(0.6, 4, 28)).add(cyl(0.5, 2, 28).move(0, 1, 0)).subtract(alongX(cyl(0.4, 4.4, 28)), cyl(0.32, 2.4, 28).move(0, 1.2, 0)),
    slotted_block: () => form.box(3, 1.2, 2).subtract(form.box(3.4, 0.7, 1).move(0, 0.45, 0), alongY(cyl(0.25, 2.6)).move(0, -0.2, 0)),
    stepped_shaft: () => lathe([[0, 0], [0.9, 0], [0.9, 0.4], [0.5, 0.4], [0.5, 1.6], [0.75, 1.6], [0.75, 2.2], [0.4, 2.2], [0.4, 3.2], [0.25, 3.2], [0.25, 3.6], [0, 3.6]], 32),
    table_frame: () => form.box(2.4, 0.12, 1.4).move(0, 0.94, 0).add(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => form.box(0.12, 0.88, 0.12).move(1.04 * x, 0.44, 0.54 * z))),
    beveled_enclosure: () => {
      const corner = (w, d, r) => outline.rect(w, d).round(r, 3);
      return upright(corner(2.4, 1.6, 0.15), 1, 0).subtract(upright(corner(2.1, 1.3, 0.08), 1, 0.15));
    },
    hex_nut: () => outline.regular(6, 1).extrude(0.8, { bevel: 0.1, bevelSegments: 1 }).rotate(-90).subtract(cyl(0.5, 1.2)),
    subdiv_mug: () => cyl(0.6, 1.4).move(0, 0.7, 0).add(form.tube(range(17, (i) => { const a = -Math.PI / 2 + (Math.PI * i) / 16; return [0.55 + 0.42 * Math.cos(a), 0.7 + 0.35 * Math.sin(a), 0]; }), 0.08, { sides: 12 })).subtract(cyl(0.48, 1.4).move(0, 0.84, 0)),
    pedestal_bowl: () => lathe([[0, 0], [0.55, 0], [0.55, 0.15], [0.22, 0.15], [0.22, 0.6], [0.35, 0.6], [1, 1.3], [0.9, 1.3], [0.3, 0.7], [0, 0.7]], 48),
    arched_bridge: () => form.box(4, 1.6, 1.2).move(0, 0.8, 0).bevel(0.1, { segments: 2, only: 'top' }).subtract(alongY(cyl(1.1, 2, 48))),
    chess_pawn: () => { const join = 2.02 - Math.sqrt(0.38 ** 2 - 0.2 ** 2); return lathe([[0, 0], [0.65, 0], [0.65, 0.2], [0.55, 0.2], [0.28, 0.7], [0.2, 1.4], [0.36, 1.4], [0.36, 1.55], [0.2, 1.55], [0.2, join], [0.3, 1.79], [0.36, 1.9], [0.38, 2.02], [0.35, 2.17], [0.27, 2.29], [0.14, 2.37], [0, 2.4]], 32); },
    // The boolean workloads: one after another where Sculta's are, all at once where Sculta's are.
    chain40_holes: () => range(40, (i) => [-5.5 + 1.2 * (i % 10), -3 + 2 * Math.floor(i / 10)]).reduce((p, [x, z]) => p.subtract(cyl(0.2, 2).move(x, 0, -z)), form.box(12, 1, 8)),
    plate20_batch: () => form.box(10, 0.5, 6).subtract(...range(20, (i) => cyl(0.15, 1).move(-4.5 + (i % 10), 0, 1.5 - 3 * Math.floor(i / 10)))),
    plate100_batch: () => form.box(10, 0.5, 10).subtract(...range(100, (i) => cyl(0.15, 1).move(-4.5 + (i % 10), 0, 4.5 - Math.floor(i / 10)))),
    flange72_batch: () => {
      const round = (n, r, tool) => range(n, (i) => tool.move(r * Math.cos((2 * Math.PI * i) / n), 0, r * Math.sin((2 * Math.PI * i) / n)));
      return cyl(5, 1, 96).subtract(cyl(2, 2, 64)).subtract(...round(24, 3.5, cyl(0.2, 2))).subtract(...round(48, 4.4, cyl(0.12, 2)));
    },
    mill_slots_bores: () => MILL.reduce((p, [kind, x, y]) => p.subtract(kind === 'slot' ? form.box(0.25, 1, 4).move(x, 1.8, -y) : cyl(0.2, 3).move(x, 1, -y)), form.box(10, 2, 6).move(0, 1, 0)),
    seq24_bosses_union: () => range(24, (i) => [-4.2 + 1.2 * (i % 8), -2 + 2 * Math.floor(i / 8)]).reduce((p, [x, z]) => p.add(cyl(0.3, 1).move(x, 0.75, -z)), form.box(10, 0.5, 6).move(0, 0.25, 0)),
    seq30_holes: () => range(30, (i) => [-4.5 + 0.3 * i, i % 2 ? -1.2 : 1.2]).reduce((p, [x, z]) => p.subtract(cyl(0.12, 1).move(x, 0, -z)), form.box(10, 0.5, 6)),
    bracket_agent: () => {
      const t = 6;
      return form.box(120, t, 80).move(0, 3, 0).add(form.box(t, 60, 80).move(-57, 30, 0))
        .subtract(form.box(60, 3.5, 40).move(15, 4.75, 0))
        .subtract(...range(8, (i) => cyl(3.2, 20).move(-35 + 25 * (i % 4), 3, 28 - 56 * Math.floor(i / 4))))
        .subtract(...range(6, (i) => alongX(cyl(4, 20)).move(-57, 15 + 25 * Math.floor(i / 3), 25 - 25 * (i % 3))))
        .subtract(form.box(30, 20, 8).move(15, 3, 0))
        .subtract(...range(6, (i) => cyl(2.5, 20).move(5 + 5 * i, 3, -30)))
        .subtract(...range(6, (i) => cyl(2.5, 20).move(5 + 5 * i, 3, 30)));
    },
  };
};
