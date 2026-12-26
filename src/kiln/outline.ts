// Outlines: closed 2D shapes with holes, in the xy plane.
import * as THREE from 'three';
import { Form } from './form';
import { kernel, KilnError, loaded, scoped, sized, whole, type CrossSection } from './kernel';
import { pathLoops } from './path';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export interface Island { outer: Vec2[]; holes: Vec2[][] }

const DEG = Math.PI / 180;
export const area = (loop: Vec2[]) => loop.reduce((sum, p, i) => { const q = loop[(i + 1) % loop.length]!; return sum + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
export const ccw = (loop: Vec2[]) => (area(loop) < 0 ? [...loop].reverse() : loop);
export const cw = (loop: Vec2[]) => (area(loop) > 0 ? [...loop].reverse() : loop);
const arc = (r: number, segments: number, x = 0, y = 0, start = 0): Vec2[] =>
  Array.from({ length: segments }, (_, i) => [x + r * Math.cos(start + (2 * Math.PI * i) / segments), y + r * Math.sin(start + (2 * Math.PI * i) / segments)]);

type Box = [number, number, number, number];
const boxOf = (loop: Vec2[]): Box => loop.reduce<Box>((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const apart = (a: Box, b: Box) => a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1];

/** Whether a point lies inside a loop. */
export function within([x, y]: Vec2, loop: Vec2[]) {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i]!, [xj, yj] = loop[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether the edges of two loops touch or cross. */
function crosses(a: Vec2[], b: Vec2[]) {
  const box = boxOf(b);
  if (apart(boxOf(a), box)) return false;
  const side = (p: Vec2, q: Vec2, r: Vec2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!, q = a[(i + 1) % a.length]!;
    if (apart(boxOf([p, q]), box)) continue;
    for (let j = 0; j < b.length; j++) {
      const r = b[j]!, s = b[(j + 1) % b.length]!;
      if (apart(boxOf([p, q]), boxOf([r, s]))) continue;
      if (side(p, q, r) * side(p, q, s) <= 0 && side(r, s, p) * side(r, s, q) <= 0) return true;
    }
  }
  return false;
}

/** Loops that do not cross, sorted into islands: a loop inside an odd number of others is a hole in the smallest of them. */
export function islandsOf(loops: Vec2[][]): Island[] {
  const real = loops.filter((l) => l.length > 2 && Math.abs(area(l)) > 1e-14);
  const around = real.map((loop, i) => real.map((_, j) => j).filter((j) => j !== i && within(loop[0]!, real[j]!)));
  const islands = new Map<number, Island>();
  real.forEach((loop, i) => { if (around[i]!.length % 2 === 0) islands.set(i, { outer: ccw(loop), holes: [] }); });
  real.forEach((loop, i) => {
    if (around[i]!.length % 2 === 0) return;
    const owner = around[i]!.filter((j) => islands.has(j)).sort((a, b) => Math.abs(area(real[a]!)) - Math.abs(area(real[b]!)))[0];
    if (owner !== undefined) islands.get(owner)!.holes.push(cw(loop));
  });
  return [...islands.values()];
}

export interface ExtrudeOptions {
  /** Rounds every edge of the plate without changing its outline or its thickness. */
  bevel?: number;
  bevelSegments?: number;
  /** Centred on z = 0 (default), or from 0 to `depth`. */
  center?: boolean;
  /** Degrees the outline turns, and the size it reaches, from the bottom to the top (no bevel then). */
  twist?: number;
  taper?: number;
  /** Layers of a twisted plate. */
  steps?: number;
}

export class Outline {
  constructor(readonly islands: Island[]) {}

  /** Runs a 2D operation in the kernel, where loops may cross each other. */
  private solve(what: string, others: Outline[], work: (own: CrossSection, others: CrossSection[], keep: <M extends { delete(): void }>(m: M) => M) => CrossSection) {
    const { CrossSection: Section } = kernel(what);
    return scoped((keep) => {
      const section = (o: Outline) => keep(Section.nonZero(o.islands.flatMap((i) => [ccw(i.outer), ...i.holes.map(cw)])));
      const result = keep(work(section(this), others.map(section), keep));
      return new Outline(islandsOf(result.toPolygons() as Vec2[][]));
    });
  }

  /**
   * Cuts outlines out. Cuts that lie inside the outline become holes; ones that cross its edge or each other are cut
   * exactly (with the geometry kernel, which worlds have loaded).
   */
  hole(...cuts: Outline[]): Outline {
    const loops = cuts.flatMap((c) => c.islands.map((i) => i.outer));
    if (!loops.length) return this;
    const edges = this.islands.flatMap((i) => [i.outer, ...i.holes]);
    const simple = cuts.every((c) => c.islands.every((i) => !i.holes.length)) &&
      loops.every((cut, n) => !edges.some((edge) => crosses(cut, edge)) && !loops.some((other, m) => m < n && (crosses(cut, other) || within(cut[0]!, other) || within(other[0]!, cut)))) &&
      // A cut around a whole island, or one in a hole that is there already, is no hole either.
      loops.every((cut) => !edges.some((edge) => within(edge[0]!, cut)) && this.islands.filter((i) => within(cut[0]!, i.outer) && !i.holes.some((h) => within(cut[0]!, h))).length === 1);
    if (simple) return new Outline(this.islands.map((i) => ({ outer: i.outer, holes: [...i.holes, ...loops.filter((cut) => within(cut[0]!, i.outer)).map(cw)] })));
    return this.solve('Holes that cross an edge or each other', cuts, (own, others, keep) => others.reduce((a, b) => keep(a.subtract(b)), own));
  }
  /** Both outlines as one shape; where they overlap they are joined. */
  add(...others: Outline[]): Outline {
    const loops = [this, ...others].map((o) => o.islands.map((i) => i.outer));
    const touching = loops.some((a, n) => loops.some((b, m) => m < n && a.some((p) => b.some((q) => crosses(p, q) || within(p[0]!, q) || within(q[0]!, p)))));
    if (!touching) return new Outline([...this.islands, ...others.flatMap((o) => o.islands)]);
    return this.solve('Outlines that overlap', others, (own, rest, keep) => rest.reduce((a, b) => keep(a.add(b)), own));
  }
  /** Only what both outlines cover. */
  intersect(other: Outline): Outline {
    return this.solve('Intersections', [other], (own, [b]) => own.intersect(b!));
  }
  /** Grown by `distance` on every side (or shrunk, when negative); `join` shapes the corners of what grows. */
  offset(distance: number, { join = 'round' }: { join?: 'round' | 'miter' | 'square' } = {}): Outline {
    return this.solve('Offsets', [], (own) => own.offset(distance, ({ round: 'Round', miter: 'Miter', square: 'Square' } as const)[join], 4, 64));
  }
  /** A band of this width along the outline's edge, inside it. */
  frame(width: number): Outline {
    return this.solve('Frames', [], (own, _, keep) => own.subtract(keep(own.offset(-width, 'Miter', 4, 64))));
  }

  /**
   * Every corner rounded into a circular arc of radius `r`, in `steps` straight pieces. A corner too tight for that
   * radius gets the largest arc that leaves 55% of each neighbouring edge.
   */
  round(r: number, steps = 5) {
    sized('round()', { r });
    steps = whole('round(): steps', steps, 1, 256);
    const roundLoop = (loop: Vec2[]): Vec2[] => loop.flatMap((p, i): Vec2[] => {
      const a = loop[(i + loop.length - 1) % loop.length]!, b = loop[(i + 1) % loop.length]!;
      const lu = Math.hypot(a[0] - p[0], a[1] - p[1]), lv = Math.hypot(b[0] - p[0], b[1] - p[1]);
      if (r <= 0 || lu < 1e-12 || lv < 1e-12) return [p];
      const u = [(a[0] - p[0]) / lu, (a[1] - p[1]) / lu] as const, v = [(b[0] - p[0]) / lv, (b[1] - p[1]) / lv] as const;
      const angle = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
      if (angle > Math.PI - 1e-6 || angle < 1e-6) return [p];
      // Where the arc meets each edge, and the centre it turns about.
      const reach = Math.min(r / Math.tan(angle / 2), lu * 0.45, lv * 0.45);
      const radius = reach * Math.tan(angle / 2);
      const bx = u[0] + v[0], by = u[1] + v[1], bl = Math.hypot(bx, by);
      const away = radius / Math.sin(angle / 2);
      const c = [p[0] + (bx / bl) * away, p[1] + (by / bl) * away] as const;
      const from = Math.atan2(p[1] + u[1] * reach - c[1], p[0] + u[0] * reach - c[0]);
      let sweep = Math.atan2(p[1] + v[1] * reach - c[1], p[0] + v[0] * reach - c[0]) - from;
      if (sweep > Math.PI) sweep -= 2 * Math.PI;
      if (sweep < -Math.PI) sweep += 2 * Math.PI;
      return Array.from({ length: steps + 1 }, (_, j): Vec2 => [c[0] + radius * Math.cos(from + (sweep * j) / steps), c[1] + radius * Math.sin(from + (sweep * j) / steps)]);
    });
    return new Outline(this.islands.map((i) => ({ outer: roundLoop(i.outer), holes: i.holes.map(roundLoop) })));
  }
  private map(f: (p: Vec2) => Vec2, flip = false) {
    const loop = (l: Vec2[]) => (flip ? l.map(f).reverse() : l.map(f));
    return new Outline(this.islands.map((i) => ({ outer: loop(i.outer), holes: i.holes.map(loop) })));
  }
  move(x: number, y: number) { return this.map((p) => [p[0] + x, p[1] + y]); }
  /** Degrees, counter-clockwise. */
  rotate(degrees: number) {
    const c = Math.cos(degrees * DEG), s = Math.sin(degrees * DEG);
    return this.map((p) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c]);
  }
  scale(x: number, y = x) { return this.map((p) => [p[0] * x, p[1] * y], x * y < 0); }
  mirror(axis: 'x' | 'y') { return this.map((p) => (axis === 'x' ? [-p[0], p[1]] : [p[0], -p[1]]), true); }
  /** `count` copies turned evenly around the origin; copies that touch are joined. */
  radial(count: number) {
    const n = whole('radial(): count', count, 1, 2000), copies = Array.from({ length: n }, (_, k) => this.rotate((360 * k) / n));
    return copies[0]!.add(...copies.slice(1));
  }
  /** Moved so that its middle is the origin. */
  center() { const { min, max } = this.bounds; return this.move(-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2); }
  /** Centred and scaled to fit a width and a height (either may be left out), keeping its proportions. */
  fit(width = Infinity, height = Infinity) {
    const { min, max } = this.bounds;
    const s = Math.min(width / (max[0] - min[0]), height / (max[1] - min[1]));
    if (!Number.isFinite(s)) throw new KilnError('fit() needs a width or a height.');
    return this.center().scale(s);
  }

  get bounds(): { min: Vec2; max: Vec2 } {
    if (!this.islands.length) throw new KilnError('This outline is empty: everything was cut away.');
    const [a, b, c, d] = boxOf(this.islands.flatMap((i) => i.outer));
    return { min: [a, b], max: [c, d] };
  }
  /** What it covers, holes left out. */
  get area() { return this.islands.reduce((sum, i) => sum + Math.abs(area(i.outer)) - i.holes.reduce((s, h) => s + Math.abs(area(h)), 0), 0); }
  /** The outline's loops as points (outer counter-clockwise, holes clockwise). */
  get loops() { return this.islands.map((i) => ({ outer: ccw(i.outer), holes: i.holes.map(cw) })); }

  /** A plate `depth` thick along z. */
  extrude(depth: number, { bevel = 0, bevelSegments = 2, center = true, twist = 0, taper = 1, steps }: ExtrudeOptions = {}) {
    if (!(depth > 0)) throw new KilnError(`An extrusion needs a positive depth, not ${depth}.`);
    if (!this.islands.length) throw new KilnError('This outline is empty: everything was cut away.');
    if (twist || taper !== 1) {
      sized('extrude()', { twist, taper });
      const n = whole('extrude(): steps', steps ?? Math.max(1, Math.ceil(Math.abs(twist) / 6)), 1);
      return this.sweepLayers(Array.from({ length: n + 1 }, (_, i) => {
        const p = i / n, z = depth * p - (center ? depth / 2 : 0), size = 1 + (taper - 1) * p;
        return new THREE.Matrix4().makeTranslation(0, 0, z).multiply(new THREE.Matrix4().makeRotationZ(twist * DEG * p)).multiply(new THREE.Matrix4().makeScale(size, size, 1));
      }));
    }
    const b = Math.max(0, Math.min(bevel, depth / 2 - 1e-6));
    bevelSegments = whole('extrude(): bevelSegments', bevelSegments, 0, 64);
    if (b > 0 && !this.takes(b)) return this.bevelled(depth, b, Math.max(1, bevelSegments), center);
    const shapes = this.loops.map(({ outer, holes }) => {
      const shape = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
      shape.holes = holes.map((h) => new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
      return shape;
    });
    const geometry = new THREE.ExtrudeGeometry(shapes, {
      depth: depth - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments, curveSegments: 1,
    });
    geometry.translate(0, 0, center ? -(depth - 2 * b) / 2 : b);
    return new Form(geometry);
  }

  /** Whether every edge is still there when each corner moves in by `b`. Where a bevel is wider than a detail, some are not. */
  private takes(b: number): boolean {
    let around = 0, inner = 0;
    for (const { outer, holes } of this.loops) for (const loop of [outer, ...holes]) {
      const n = loop.length;
      const edge = loop.map((p, i) => { const q = loop[(i + 1) % n]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-12; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l, l] as const; });
      // Where a corner goes per unit of inset: along the middle of its two edges, further the sharper it is.
      const way = edge.map((e, i) => { const d = edge[(i + n - 1) % n]!, k = Math.max(0.12, 1 + d[0] * e[0] + d[1] * e[1]); return [-(d[1] + e[1]) / k, (d[0] + e[0]) / k] as const; });
      if (edge.some((e, i) => { const [v, w] = [way[i]!, way[(i + 1) % n]!]; return e[2] + b * ((w[0] - v[0]) * e[0] + (w[1] - v[1]) * e[1]) <= 0; })) return false;
      around += edge.reduce((sum, e) => sum + e[2], 0);
      inner += area(loop.map((p, i): Vec2 => [p[0] + way[i]![0] * b, p[1] + way[i]![1] * b]));
    }
    // Two sides of a thin wall can also meet each other: then a true offset covers something else.
    return !loaded() || Math.abs(inner - this.offset(-b, { join: 'miter' }).area) < 0.01 * b * around;
  }

  /** A plate whose bevel swallows details: each layer is a true offset, and the bands between the layers are filled in. */
  private bevelled(depth: number, b: number, steps: number, center: boolean): Form {
    const { triangulate } = kernel('Bevels wider than a detail of their outline');
    const verts: number[] = [], tris: number[] = [];
    const middle = center ? 0 : depth / 2;
    type Ring = { points: Vec2[]; from: number };
    const layer = (inset: number) => (inset ? this.offset(-inset, { join: 'miter' }) : this).islands.flatMap((i) => [ccw(i.outer), ...i.holes.map(cw)]);
    const put = (loops: Vec2[][], z: number) => loops.map((points): Ring => { const from = verts.length / 3; for (const [x, y] of points) verts.push(x, y, z); return { points, from }; });
    /** Fills between the loops of one layer and those of the next; `up` is the side it is seen from. */
    const fill = (outer: Ring[], inner: Ring[], up: boolean) => {
      const loops = [...outer.map((r) => ({ points: r.points, at: r.points.map((_, i) => r.from + i) })), ...inner.map((r) => ({ points: [...r.points].reverse(), at: r.points.map((_, i) => r.from + i).reverse() }))];
      const index = loops.flatMap((l) => l.at);
      for (const [i, j, k] of triangulate(loops.map((l) => l.points))) tris.push(index[i]!, index[up ? j : k]!, index[up ? k : j]!);
    };
    const insets = Array.from({ length: steps + 1 }, (_, j) => { const t = (j / steps) * (Math.PI / 2); return { inset: j ? b * (1 - Math.cos(t)) : 0, z: depth / 2 - b + b * Math.sin(t) }; });
    const layers = insets.map(({ inset, z }) => ({ loops: layer(inset), z }));
    const walls = [1, -1].map((side) => {
      const rings = layers.map(({ loops, z }) => put(loops, middle + side * z));
      for (let j = 0; j < steps; j++) fill(rings[j]!, rings[j + 1]!, side > 0);
      if (rings[steps]!.length) fill(rings[steps]!, [], side > 0);
      return rings[0]!;
    });
    walls[0]!.forEach((top, n) => {
      const foot = walls[1]![n]!, count = top.points.length;
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        tris.push(foot.from + i, foot.from + j, top.from + j, foot.from + i, top.from + j, top.from + i);
      }
    });
    return Form.solid(verts, tris);
  }

  /** @internal Copies of the outline placed one after another (each `matrix` takes z = 0 to its place), joined and capped. */
  sweepLayers(layers: THREE.Matrix4[], closed = false): Form {
    const verts: number[] = [], tris: number[] = [];
    const v = new THREE.Vector3();
    for (const { outer, holes } of this.loops) {
      const loops = [outer, ...holes];
      const count = loops.reduce((n, l) => n + l.length, 0);
      const base = verts.length / 3;
      for (const m of layers) for (const loop of loops) for (const [x, y] of loop) { v.set(x, y, 0).applyMatrix4(m); verts.push(v.x, v.y, v.z); }
      const last = closed ? layers.length : layers.length - 1;
      for (let i = 0; i < last; i++) {
        const a = base + i * count, b = base + ((i + 1) % layers.length) * count;
        let at = 0;
        for (const loop of loops) {
          for (let k = 0; k < loop.length; k++) {
            const p = at + k, q = at + ((k + 1) % loop.length);
            tris.push(a + p, a + q, b + p, a + q, b + q, b + p);
          }
          at += loop.length;
        }
      }
      if (closed) continue;
      const flat = (l: Vec2[]) => l.map(([x, y]) => new THREE.Vector2(x, y));
      const end = base + (layers.length - 1) * count;
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat(outer), holes.map(flat)) as [number, number, number][]) tris.push(base + c, base + b, base + a, end + a, end + b, end + c);
    }
    return Form.solid(verts, tris);
  }
}

export const outline = {
  circle: (r: number, { segments = 64, at = [0, 0] as Vec2 } = {}) => {
    if (!(r > 0 && Number.isFinite(r))) throw new KilnError(`A circle needs a radius above 0, not ${r}.`);
    return new Outline([{ outer: arc(r, whole('outline.circle: segments', segments, 3), ...at), holes: [] }]);
  },
  ellipse: (rx: number, ry: number, { segments = 64 } = {}) => outline.circle(1, { segments }).scale(rx, ry),
  rect: (w: number, h: number, { round = 0, at = [0, 0] as Vec2 } = {}) => {
    sized('outline.rect', { w, h, round });
    const base = new Outline([{ outer: [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], holes: [] }]);
    return (round > 0 ? base.round(round, 6) : base).move(...at);
  },
  /** Any closed polygon; the winding does not matter. */
  polygon: (points: Vec2[]) => {
    if (points.length < 3) throw new KilnError(`A polygon needs at least three points, not ${points.length}.`);
    points.forEach(([x, y], i) => sized(`outline.polygon: point ${i + 1}`, { x, y }));
    return new Outline([{ outer: points, holes: [] }]);
  },
  /**
   * An SVG path (`d`), for logos and icons: every command, arcs included. SVG counts y downwards, so the shape is turned
   * the right way up. `rule` is SVG's `fill-rule`; `detail` is the number of straight pieces per curve.
   */
  path: (d: string | string[], { rule = 'nonzero', detail = 12 }: { rule?: 'nonzero' | 'evenodd'; detail?: number } = {}) => {
    const pieces = whole('outline.path: detail', detail, 1, 1024), loops = [d].flat().flatMap((text) => pathLoops(text, pieces)).map((l) => l.map(([x, y]): Vec2 => [x, -y]));
    if (!loops.length) throw new KilnError('This SVG path has no closed shape in it.');
    return outline.fromLoops(loops, rule);
  },
  /** Loops that may cross and nest, filled by a rule. */
  fromLoops: (loops: Vec2[][], rule: 'nonzero' | 'evenodd' = 'nonzero') => {
    // Without the kernel, loops that do not cross can still be sorted into shapes and holes.
    if (!loaded()) return new Outline(islandsOf(loops));
    const { CrossSection: Section } = kernel('Paths');
    return scoped((keep) => new Outline(islandsOf(keep(rule === 'evenodd' ? Section.evenOdd(loops) : Section.nonZero(loops)).toPolygons() as Vec2[][])));
  },
  regular: (sides: number, r: number) => { sized('outline.regular', { r }); return new Outline([{ outer: arc(r, whole('outline.regular: sides', sides, 3), 0, 0, Math.PI / 2), holes: [] }]); },
  ring: (outer: number, inner: number, { segments = 96 } = {}) => { const disc = outline.circle(outer, { segments }); return inner === 0 ? disc : disc.hole(outline.circle(inner, { segments })); },
  /** A rounded bar between two points, `width` wide. */
  slot: (from: Vec2, to: Vec2, width: number, { segments = 32 } = {}) => {
    sized('outline.slot', { width });
    const a = Math.atan2(to[1] - from[1], to[0] - from[0]), n = Math.ceil(whole('outline.slot: segments', segments, 2) / 2), r = width / 2;
    const half = (c: Vec2, start: number) => Array.from({ length: n + 1 }, (_, i): Vec2 => [c[0] + r * Math.cos(start + (Math.PI * i) / n), c[1] + r * Math.sin(start + (Math.PI * i) / n)]);
    return new Outline([{ outer: [...half(to, a - Math.PI / 2), ...half(from, a + Math.PI / 2)], holes: [] }]);
  },
  star: (points: number, outer: number, inner: number) => {
    sized('outline.star', { outer, inner });
    const n = whole('outline.star: points', points, 2, 2048);
    return new Outline([{ outer: Array.from({ length: n * 2 }, (_, i): Vec2 => {
      const r = i % 2 ? inner : outer, a = Math.PI / 2 + (Math.PI * i) / n;
      return [r * Math.cos(a), r * Math.sin(a)];
    }), holes: [] }]);
  },
  /**
   * A spur gear with true involute teeth (20° pressure angle). Gears of the same `module` mesh when their axes are
   * (teeth₁ + teeth₂) × module / 2 apart. `pitch` gives the pitch radius back for placing it.
   */
  gear: ({ teeth: asked, module = 0.1, samples: fine = 7 }: { teeth: number; module?: number; samples?: number }) => {
    if (!(module > 0 && Number.isFinite(module))) throw new KilnError(`A gear needs a module above 0, not ${module}.`);
    const teeth = whole('outline.gear: teeth', asked, 3, 2000), samples = whole('outline.gear: samples', fine, 2, 64);
    const rp = (teeth * module) / 2, rb = rp * Math.cos(20 * DEG), ra = rp + module * 0.95, rf = rp - module * 1.2;
    const inv = (r: number) => (r <= rb ? 0 : Math.sqrt((r / rb) ** 2 - 1) - Math.atan(Math.sqrt((r / rb) ** 2 - 1)));
    const half = (Math.PI / (2 * teeth)) * 0.96 + inv(rp);
    const start = Math.max(rb, rf);
    const flank = Array.from({ length: samples }, (_, i) => start + ((ra - start) * i) / (samples - 1));
    const at = (r: number, a: number): Vec2 => [r * Math.cos(a), r * Math.sin(a)];
    const points: Vec2[] = [];
    for (let k = 0; k < teeth; k++) {
      const c = (2 * Math.PI * k) / teeth;
      points.push(at(rf, c - Math.PI / teeth), at(rf, c - half * 1.06));
      for (const r of flank) points.push(at(r, c - half + inv(r)));
      for (const r of [...flank].reverse()) points.push(at(r, c + half - inv(r)));
      points.push(at(rf, c + half * 1.06));
    }
    return Object.assign(new Outline([{ outer: points, holes: [] }]), { pitch: rp, root: rf, tip: ra });
  },
  /** `count` windows between radii `inner` and `outer`, separated by spokes `width` wide; `curve` bends them (radians). */
  spokes: ({ inner, outer, count: asked, width, curve = 0, round = 0.05 }: { inner: number; outer: number; count: number; width: number; curve?: number; round?: number }) => {
    sized('outline.spokes', { inner, outer, width, curve });
    const count = whole('outline.spokes: count', asked, 1, 720);
    const windows: Island[] = [];
    for (let k = 0; k < count; k++) {
      const a0 = (2 * Math.PI * k) / count, a1 = (2 * Math.PI * (k + 1)) / count;
      const loop: Vec2[] = [];
      const steps = 14;
      const g1 = Math.asin(Math.min(0.9, width / 2 / outer)), g0 = Math.asin(Math.min(0.9, width / 2 / inner));
      for (let i = 0; i <= steps; i++) { const a = a0 + g1 + ((a1 - a0 - 2 * g1) * i) / steps; loop.push([outer * Math.cos(a + curve), outer * Math.sin(a + curve)]); }
      for (let i = 0; i <= steps; i++) { const a = a1 - g0 - ((a1 - a0 - 2 * g0) * i) / steps; loop.push([inner * Math.cos(a), inner * Math.sin(a)]); }
      windows.push({ outer: loop, holes: [] });
    }
    const o = new Outline(windows);
    return round > 0 ? o.round(round, 4) : o;
  },
};
