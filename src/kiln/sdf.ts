// Organic shapes from distance fields: solids that melt into each other instead of being cut together. Build with
// spheres, limbs and boxes, blend them with a radius, and `mesh()` the result into a form.
//
//   const body = sdf.ellipsoid(1, 0.7, 1.4).union(sdf.limb([[0, 0.3, 1.2], [0, 1, 1.7]], [0.4, 0.3]), 0.25);
//   const wolf = part(body.mesh({ detail: 96 }), finish.matte('#777'), { smooth: 80 });
import * as THREE from 'three';
import { Form, turn, type Axis } from './form';
import { fromSolid, kernel, KilnError, scoped, whole } from './kernel';
import { fieldOf } from './solid';
import type { Vec3 } from './outline';

/** Distance to the surface: negative inside, positive outside. It may be too short, never too long. */
type Distance = (x: number, y: number, z: number) => number;
interface Box { min: Vec3; max: Vec3 }

const grown = ({ min, max }: Box, by: number): Box => ({ min: min.map((v) => v - by) as Vec3, max: max.map((v) => v + by) as Vec3 });
const around = (a: Box, b: Box): Box => ({ min: a.min.map((v, i) => Math.min(v, b.min[i]!)) as Vec3, max: a.max.map((v, i) => Math.max(v, b.max[i]!)) as Vec3 });
const toBox = (b: Box, x: number, y: number, z: number) =>
  Math.hypot(Math.max(b.min[0] - x, 0, x - b.max[0]), Math.max(b.min[1] - y, 0, y - b.max[1]), Math.max(b.min[2] - z, 0, z - b.max[2]));

/**
 * The same field (turned inside out, as the kernel wants it) for a grid of points `edge` apart, without working it out where
 * nothing is: most points of a grid are far from any surface, and the distance at the middle of a block of them says so.
 */
function near(at: Distance, { min, max }: Box, edge: number) {
  const step = edge * 3, [nx, ny, nz] = max.map((v, i) => Math.ceil((v - min[i]!) / step) + 1) as Vec3, known = new Float64Array(nx * ny * nz).fill(NaN);
  // Half the diagonal of a block and what the kernel looks at round a point, with room for fields that are not quite true.
  const far = 1.15 * (step * 0.8661 + edge * 1.75);
  const cell = (v: number, from: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor((v - from) / step)));
  return ([x, y, z]: readonly [number, number, number]) => {
    const i = cell(x, min[0], nx), j = cell(y, min[1], ny), k = cell(z, min[2], nz), n = i + nx * (j + ny * k);
    let middle = known[n]!;
    if (middle !== middle) known[n] = middle = at(min[0] + (i + 0.5) * step, min[1] + (j + 0.5) * step, min[2] + (k + 0.5) * step);
    return middle > far || middle < -far ? -middle : -at(x, y, z);
  };
}

export class Field {
  constructor(readonly at: Distance, readonly box: Box) {}

  private placed(m: THREE.Matrix4, stretch = 1) {
    const e = m.clone().invert().elements;
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? this.box.max[0] : this.box.min[0], i & 2 ? this.box.max[1] : this.box.min[1], i & 4 ? this.box.max[2] : this.box.min[2]).applyMatrix4(m));
    const b = new THREE.Box3().setFromPoints(corners);
    const { at } = this;
    return new Field((x, y, z) => at(e[0]! * x + e[4]! * y + e[8]! * z + e[12]!, e[1]! * x + e[5]! * y + e[9]! * z + e[13]!, e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) * stretch,
      { min: b.min.toArray() as Vec3, max: b.max.toArray() as Vec3 });
  }
  move(x: number, y: number, z: number) { return this.placed(new THREE.Matrix4().makeTranslation(x, y, z)); }
  /** Degrees: about x first, then y, then z. */
  rotate(x: number, y = 0, z = 0) { return this.placed(turn(x, y, z)); }
  scale(s: number) { return this.placed(new THREE.Matrix4().makeScale(s, s, s), s); }
  /** This field and its mirror image: one side of a creature makes both. */
  mirror(axis: Axis, blend = 0) {
    const m = new THREE.Matrix4().makeScale(axis === 'x' ? -1 : 1, axis === 'y' ? -1 : 1, axis === 'z' ? -1 : 1);
    return this.union(this.placed(m), blend);
  }

  /** Both together; `blend` is the radius over which they melt into each other. */
  union(other: Field, blend = 0): Field {
    const [a, b, box, k] = [this.at, other.at, other.box, blend];
    return new Field((x, y, z) => {
      const p = a(x, y, z), away = toBox(box, x, y, z);
      // Far from the other one it cannot matter. Within its box it can, however deep inside this one the point is.
      if (away > 0 && away > p + k) return p;
      const q = b(x, y, z), h = k > 0 ? Math.max(0, k - Math.abs(p - q)) / k : 0;
      return Math.min(p, q) - (h * h * k) / 4;
    }, grown(around(this.box, box), blend / 4));
  }
  /** This without the other; `blend` rounds the edge of the cut. */
  subtract(other: Field, blend = 0): Field {
    const [a, b, k] = [this.at, other.at, blend];
    return new Field((x, y, z) => {
      const p = a(x, y, z), q = -b(x, y, z), h = k > 0 ? Math.max(0, k - Math.abs(p - q)) / k : 0;
      return Math.max(p, q) + (h * h * k) / 4;
    }, this.box);
  }
  /** Only where both are. */
  intersect(other: Field, blend = 0): Field {
    const [a, b, k] = [this.at, other.at, blend];
    return new Field((x, y, z) => {
      const p = a(x, y, z), q = b(x, y, z), h = k > 0 ? Math.max(0, k - Math.abs(p - q)) / k : 0;
      return Math.max(p, q) + (h * h * k) / 4;
    }, { min: this.box.min.map((v, i) => Math.max(v, other.box.min[i]!)) as Vec3, max: this.box.max.map((v, i) => Math.min(v, other.box.max[i]!)) as Vec3 });
  }
  /** Fatter by `r` all round, which also rounds every edge (or thinner, when negative). */
  grow(r: number) { const { at } = this; return new Field((x, y, z) => at(x, y, z) - r, grown(this.box, r)); }
  /** Only a wall `t` thick, inside the surface. */
  shell(t: number) { const { at } = this; return new Field((x, y, z) => Math.abs(at(x, y, z) + t / 2) - t / 2, this.box); }
  /** Pushes the surface in and out: `offset(x, y, z)` is added to the distance; it stays within ±`most`. */
  ripple(most: number, offset: (x: number, y: number, z: number) => number) {
    const { at } = this;
    return new Field((x, y, z) => { const d = at(x, y, z); return d > most * 3 ? d - most : d - Math.max(-most, Math.min(most, offset(x, y, z))); }, grown(this.box, most));
  }

  /**
   * The surface as a closed form. `detail` is how many triangle edges span its longest side: 48 is a sketch, 96 is good
   * for most, 200 shows fingers. Time and triangles grow with it (cubed and squared).
   */
  mesh({ detail = 96 }: { detail?: number } = {}): Form {
    const { Manifold: Solid } = kernel('Distance fields');
    const size = this.box.max.map((v, i) => v - this.box.min[i]!);
    if (size.some((s) => !(s > 0)) || size.some((s) => !Number.isFinite(s))) throw new KilnError('This field is empty: its parts do not overlap.');
    const n = Math.max(8, Math.min(400, whole('mesh(): detail', detail, 1))), edge = Math.max(...size) / n;
    const { at } = this, space = grown(this.box, edge * 1.5);
    return scoped((keep) => {
      const solid = keep(Solid.levelSet(near(at, space, edge), space, edge));
      if (solid.isEmpty()) throw new KilnError('This field has no inside: everything was cut away, or it is thinner than one step of its detail.');
      return new Form(fromSolid(solid));
    });
  }
}

/** Distance to a round cone: a limb from `a` (radius `ra`) to `b` (radius `rb`). */
function roundCone(a: Vec3, b: Vec3, ra: number, rb: number): Field {
  const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = bx * bx + by * by + bz * bz, rr = ra - rb, a2 = l2 - rr * rr;
  const box: Box = around({ min: a.map((v) => v - ra) as Vec3, max: a.map((v) => v + ra) as Vec3 }, { min: b.map((v) => v - rb) as Vec3, max: b.map((v) => v + rb) as Vec3 });
  // One ball swallows the other.
  if (a2 <= 0) { const [c, r] = ra > rb ? [a, ra] : [b, rb]; return new Field((x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r, box); }
  const il2 = 1 / l2, sign = Math.sign(rr);
  return new Field((x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = px * bx + py * by + pz * bz, u = t - l2;
    const cx = px * l2 - bx * t, cy = py * l2 - by * t, cz = pz * l2 - bz * t;
    const x2 = cx * cx + cy * cy + cz * cz, y2 = t * t * l2, z2 = u * u * l2;
    const k = sign * rr * rr * x2;
    if (Math.sign(u) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(t) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + t * rr) * il2 - ra;
  }, box);
}

export const sdf = {
  sphere: (r: number) => new Field((x, y, z) => Math.hypot(x, y, z) - r, { min: [-r, -r, -r], max: [r, r, r] }),
  ellipsoid: (rx: number, ry: number, rz: number) => new Field((x, y, z) => {
    const k = Math.hypot(x / rx, y / ry, z / rz);
    return k < 1e-9 ? -Math.min(rx, ry, rz) : (k * (k - 1)) / Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  }, { min: [-rx, -ry, -rz], max: [rx, ry, rz] }),
  box: (w: number, h: number, d: number, { round = 0 } = {}) => {
    const [a, b, c] = [w / 2 - round, h / 2 - round, d / 2 - round];
    return new Field((x, y, z) => {
      const [p, q, r] = [Math.abs(x) - a, Math.abs(y) - b, Math.abs(z) - c];
      return Math.hypot(Math.max(p, 0), Math.max(q, 0), Math.max(r, 0)) + Math.min(Math.max(p, q, r), 0) - round;
    }, { min: [-w / 2, -h / 2, -d / 2], max: [w / 2, h / 2, d / 2] });
  },
  /** Along y, centred. */
  cylinder: (r: number, h: number, { round = 0 } = {}) => new Field((x, y, z) => {
    const p = Math.hypot(x, z) - r + round, q = Math.abs(y) - h / 2 + round;
    return Math.hypot(Math.max(p, 0), Math.max(q, 0)) + Math.min(Math.max(p, q), 0) - round;
  }, { min: [-r, -h / 2, -r], max: [r, h / 2, r] }),
  /** Lying flat, around the y axis. */
  torus: (radius: number, tube: number) => new Field((x, y, z) => Math.hypot(Math.hypot(x, z) - radius, y) - tube, { min: [-radius - tube, -tube, -radius - tube], max: [radius + tube, tube, radius + tube] }),
  /** An arm, a leg, a tail, a branch: through points, with a radius at each (or one for all); joints are blended. */
  limb: (points: Vec3[], radius: number | number[], { blend = 0 } = {}): Field => {
    if (points.length < 2) throw new KilnError('A limb needs at least two points.');
    const r = (i: number) => (Array.isArray(radius) ? radius[Math.min(i, radius.length - 1)]! : radius);
    return points.slice(1).map((p, i) => roundCone(points[i]!, p, r(i), r(i + 1))).reduce((a, b) => a.union(b, blend));
  },
  /** The distance field of any closed form: to melt a turned, cut or lettered shape into others, or to make its triangles even. */
  of: (form: Form) => fieldOf(form),
  /** Many fields melted together. */
  blend: (radius: number, ...fields: Field[]) => {
    if (!fields.length) throw new KilnError('Nothing to blend.');
    return fields.reduce((a, b) => a.union(b, radius));
  },
  /** Your own distance function, with the box it lies in. */
  field: (distance: Distance, min: Vec3, max: Vec3) => new Field(distance, { min, max }),
};
