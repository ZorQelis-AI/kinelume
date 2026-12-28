// Forms: 3D geometry. Every operation returns a new form; the geometry inside is never changed in place.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fromSolid, kernel, KilnError, lodge, scoped, sized, tidy, told, toSolid, whole, type Manifold } from './kernel';
import { beveled, type BevelOptions } from './cage';
import { sculpted, type Stroke } from './curve';
import { flipWinding, normals, signedVolume, weld } from './mesh';
import { shattered } from './solid';
import { fbm } from './noise';
import { islandsOf, Outline, type Vec2, type Vec3 } from './outline';

export type Axis = 'x' | 'y' | 'z';
const DEG = Math.PI / 180;
const INDEX = { x: 0, y: 1, z: 2 } as const;
const AXES: Record<Axis, Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
/** A rotation about x, then y, then z (fixed axes), in degrees. */
export const turn = (x: number, y: number, z: number) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, 'ZYX'));

/** Keeps only positions (and the index), so forms from different generators can be merged. */
function bare(geometry: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', geometry.getAttribute('position').clone());
  if (geometry.index) out.setIndex(geometry.index.clone());
  return out;
}

/** Every triangle's three vertex numbers. */
const corners = (g: THREE.BufferGeometry): ArrayLike<number> => g.index?.array ?? Uint32Array.from({ length: g.getAttribute('position').count }, (_, i) => i);

/**
 * How far each vertex of a welded surface moves for the surface to move by one: along the normal where it is smooth, and
 * further at corners, so that the walls next to them move by exactly one too.
 */
function outward1(g: THREE.BufferGeometry): Float32Array {
  const p = g.getAttribute('position').array, index = g.index!.array, count = p.length / 3;
  const faces: Vec3[][] = Array.from({ length: count }, () => []);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
    const u = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!], v = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const l = Math.hypot(...n);
    if (l < 1e-18) continue;
    const unit: Vec3 = [n[0]! / l, n[1]! / l, n[2]! / l];
    for (let k = 0; k < 3; k++) {
      const list = faces[index[i + k]!]!;
      if (!list.some((m) => m[0] * unit[0] + m[1] * unit[1] + m[2] * unit[2] > 0.99995)) list.push(unit);
    }
  }
  const out = new Float32Array(p.length);
  const m = new THREE.Matrix3(), r = new THREE.Vector3(), mean = new THREE.Vector3();
  faces.forEach((list, i) => {
    // Least squares for "n · d = 1" over the planes around the vertex, held near their mean where they leave it free.
    const s = [0, 0, 0, 0, 0, 0];
    r.set(0, 0, 0);
    for (const [x, y, z] of list) { s[0]! += x * x; s[1]! += x * y; s[2]! += x * z; s[3]! += y * y; s[4]! += y * z; s[5]! += z * z; r.x += x; r.y += y; r.z += z; }
    mean.copy(r).normalize();
    const hold = 1e-3 * Math.max(1, list.length);
    m.set(s[0]! + hold, s[1]!, s[2]!, s[1]!, s[3]! + hold, s[4]!, s[2]!, s[4]!, s[5]! + hold).invert();
    r.addScaledVector(mean, hold).applyMatrix3(m);
    // Needle-sharp corners would shoot far away.
    if (r.length() > 4) r.setLength(4);
    out.set([r.x, r.y, r.z], i * 3);
  });
  return out;
}

/** How much of a surface (by area) faces the other way once its points have moved to `to`: walls that met in the middle. */
function turnedShare(g: THREE.BufferGeometry, to: ArrayLike<number>) {
  const from = g.getAttribute('position').array, index = g.index!.array;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  const normal = (p: ArrayLike<number>, i: number, out: THREE.Vector3) => {
    a.fromArray(p, index[i]! * 3); b.fromArray(p, index[i + 1]! * 3).sub(a); c.fromArray(p, index[i + 2]! * 3).sub(a);
    return out.crossVectors(b, c);
  };
  let turned = 0, all = 0;
  for (let i = 0; i < index.length; i += 3) {
    const area = normal(to, i, m).length();
    all += area;
    if (m.dot(normal(from, i, n)) < 0) turned += area;
  }
  return all ? turned / all : 1;
}

export class Form {
  /**
   * A form is held in up to four ways, and turned from one into another only when somebody asks: as triangles, as a
   * solid in the geometry kernel, as another form that was moved, and as cuts that are still to be made. Fifty cuts one
   * after another are then made at once, which is ten times faster than one by one, and a tool that is used in fifty
   * places is handed to the kernel once.
   */
  private shape: THREE.BufferGeometry | null = null;
  /** @internal */ body: Manifold | null = null;
  private moved: { from: Form; by: THREE.Matrix4 } | null = null;
  private waiting: { what: 'union' | 'difference'; own: Form; others: Form[] } | null = null;
  /** Takes any three.js geometry; only its shape is kept. */
  constructor(geometry?: THREE.BufferGeometry) { if (geometry) this.shape = bare(geometry); }

  /** The triangles, as a three.js geometry. Not to be changed: copy it first. */
  get geometry(): THREE.BufferGeometry {
    if (this.shape) return this.shape;
    if (this.body || this.waiting) this.shape = told(() => fromSolid(this.solid()));
    else {
      const { from, by } = this.moved!;
      this.shape = from.geometry.clone().applyMatrix4(by);
      if (by.determinant() < 0) flipWinding(this.shape);
    }
    return this.shape;
  }
  /** @internal The form as a solid of the kernel, which stays there for the next operation. Throws when it is not closed. */
  solid(): Manifold {
    if (this.body) return this.body;
    const { waiting, moved } = this;
    // A form that had to leave the kernel comes back as its triangles.
    const body = this.shape ? toSolid(this.shape) : waiting ? kernel('Booleans').Manifold[waiting.what]([waiting.own, ...waiting.others].map((f) => f.solid()))
      : moved!.from.solid().transform(moved!.by.elements as unknown as Parameters<Manifold['transform']>[0]);
    lodge(this, body);
    // What it was made of is not needed any more.
    if (waiting) this.waiting = null;
    return body;
  }
  private static within(body: Manifold) { const f = new Form(); lodge(f, body); tidy(); return f; }
  private placed(by: THREE.Matrix4) {
    const f = new Form();
    // Moves of moves become one.
    f.moved = this.moved && !this.shape && !this.body ? { from: this.moved.from, by: by.clone().multiply(this.moved.by) } : { from: this, by };
    return f;
  }

  /** @internal Vertices and triangles of a closed form, turned outwards. */
  static solid(vertices: number[], triangles: number[]) { return outward(mesh(vertices, triangles)); }

  private with(change: (g: THREE.BufferGeometry) => void) {
    const g = this.geometry.clone();
    change(g);
    return new Form(g);
  }
  /** Runs an operation on closed solids in the geometry kernel. */
  private solve(what: string, others: Form[], work: (own: Manifold, others: Manifold[], keep: <M extends { delete(): void }>(m: M) => M) => Manifold): Form {
    kernel(what);
    return scoped((keep) => { const solids = this.solids(others); return Form.within(work(solids[0]!, solids.slice(1), keep)); });
  }
  /** The solids of forms, or an error that says which one is not closed. */
  private solids(others: Form[], which = (_: Form) => true): Manifold[] {
    return [this, ...others].flatMap((f, i) => {
      if (!which(f)) return [];
      try { return f.solid(); } catch (error) {
        if (error instanceof KilnError) throw error;
        throw new KilnError(`${others.length ? `Form ${i + 1} of a boolean` : 'This form'} is not a closed solid (${(error as Error).message}). Open surfaces (a lathe that does not end on the axis, a grid, a patch) cannot be cut; thicken them first.`);
      }
    });
  }
  /** A union or a difference that is made when its result is needed. */
  private later(what: 'union' | 'difference', others: Form[]): Form {
    kernel('Booleans');
    // Forms that are not closed are found here, not where the result is used. What is waiting was looked at before.
    this.solids(others, (form) => !form.waiting);
    tidy();
    const f = new Form(), { waiting } = this;
    // (a - b) - c is a - (b and c).
    f.waiting = waiting?.what === what ? { what, own: waiting.own, others: [...waiting.others, ...others] } : { what, own: this, others };
    return f;
  }

  move(x: number, y: number, z: number) { return this.placed(new THREE.Matrix4().makeTranslation(x, y, z)); }
  /** Degrees: about the x axis first, then y, then z (the axes stay put, as in Blender's XYZ rotation). */
  rotate(x: number, y = 0, z = 0) { return this.placed(turn(x, y, z)); }
  /** Turns every triangle over (for a surface that faces the wrong way). */
  flip() { return this.with(flipWinding); }
  scale(x: number, y = x, z = x) {
    return this.placed(new THREE.Matrix4().makeScale(x, y, z));
  }
  mirror(axis: Axis) { return this.scale(axis === 'x' ? -1 : 1, axis === 'y' ? -1 : 1, axis === 'z' ? -1 : 1); }
  /** Moved so that its middle is the origin; with `ground`, so that it stands on y = 0. */
  center({ ground = false } = {}) {
    const { min, max } = this.bounds;
    return this.move(-(min[0] + max[0]) / 2, ground ? -min[1] : -(min[1] + max[1]) / 2, -(min[2] + max[2]) / 2);
  }

  // ---- bending the surface ----
  /**
   * Moves every point: `change(p, i)` may modify `p` (a vector in model space). Vertices at the same place are one
   * point, moved once, so random changes cannot open seams.
   */
  warp(change: (p: THREE.Vector3, index: number) => unknown) {
    const g = weld(this.geometry);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i); const to = change(p, i); if (Array.isArray(to)) p.set(...(to as Vec3)); pos.setXYZ(i, p.x, p.y, p.z); }
    return new Form(g);
  }
  /** Splits edges longer than `length`, without changing the shape: bends and noise need points to move. */
  refine(length: number) {
    if (!(length > 0)) throw new KilnError(`refine() needs a length above zero, not ${length}.`);
    const g = weld(this.geometry);
    const p = Array.from(g.getAttribute('position').array);
    let tris = Array.from(g.index!.array);
    for (let pass = 0; pass < 12; pass++) {
      const middles = new Map<number, number>();
      const count = p.length / 3;
      const middle = (a: number, b: number) => {
        const key = Math.min(a, b) * count + Math.max(a, b);
        const known = middles.get(key);
        if (known !== undefined) return known;
        if (Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!) <= length) { middles.set(key, -1); return -1; }
        p.push((p[a * 3]! + p[b * 3]!) / 2, (p[a * 3 + 1]! + p[b * 3 + 1]!) / 2, (p[a * 3 + 2]! + p[b * 3 + 2]!) / 2);
        middles.set(key, p.length / 3 - 1);
        return p.length / 3 - 1;
      };
      const next: number[] = [];
      for (let i = 0; i < tris.length; i += 3) {
        let [a, b, c] = [tris[i]!, tris[i + 1]!, tris[i + 2]!];
        let [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
        const split = [ab, bc, ca].filter((v) => v >= 0).length;
        if (split === 0) next.push(a, b, c);
        else if (split === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
        else {
          // Turn the triangle so that one split edge is ab (and with two, the whole edge is ca).
          while (!(ab >= 0 && (split === 1 || ca < 0))) { [a, b, c] = [b, c, a]; [ab, bc, ca] = [bc, ca, ab]; }
          if (split === 1) next.push(a, ab, c, ab, b, c);
          else next.push(ab, b, bc, a, ab, bc, a, bc, c);
        }
      }
      const done = next.length === tris.length;
      tris = next;
      if (done) break;
      if (tris.length > 9e6) throw new KilnError(`refine(${length}) would make more than 3 million triangles; use a larger length.`);
    }
    return mesh(p, tris);
  }
  /** Bends a form that runs along one axis into an arc of `degrees`, towards another; its lower end stays where it is. */
  bend(degrees: number, { along = 'y', towards = along === 'x' ? 'y' : 'x' }: { along?: Axis; towards?: Axis } = {}) {
    if (!degrees) return this;
    const [a, w] = [INDEX[along], INDEX[towards]];
    if (a === w) throw new KilnError('bend() needs two different axes.');
    const { min, max } = this.bounds;
    const length = max[a] - min[a], angle = degrees * DEG, radius = length / angle;
    return this.refine(length / Math.max(4, Math.abs(degrees) / 6)).warp((p) => {
      const at = ((p.getComponent(a) - min[a]) / length) * angle, off = radius - p.getComponent(w);
      p.setComponent(a, min[a] + off * Math.sin(at));
      p.setComponent(w, radius - off * Math.cos(at));
    });
  }
  /** Turns the form about an axis, more and more along it: `degrees` from one end to the other. */
  twist(degrees: number, axis: Axis = 'y') {
    const { min, max } = this.bounds;
    const a = INDEX[axis], length = max[a] - min[a], about = new THREE.Vector3(...AXES[axis]);
    return this.refine(length / Math.max(4, Math.abs(degrees) / 6)).warp((p) => p.applyAxisAngle(about, ((p.getComponent(a) - min[a]) / length) * degrees * DEG));
  }
  /** Narrows (or widens) the form along an axis: full size at its lower end, `size` times that at the other. */
  taper(size: number, axis: Axis = 'y') {
    const { min, max } = this.bounds;
    const a = INDEX[axis], length = max[a] - min[a];
    return this.warp((p) => {
      const k = 1 + (size - 1) * ((p.getComponent(a) - min[a]) / length), keep = p.getComponent(a);
      p.multiplyScalar(k).setComponent(a, keep);
    });
  }
  /**
   * Roughens the surface with smooth noise: `amount` is the largest offset, `scale` the size of the bumps,
   * `along` the direction ('normal', 'radial' from the origin, or an axis). Coincident vertices move together.
   */
  displace({ amount, scale = 1, octaves = 3, seed = 0, along = 'normal' }: { amount: number; scale?: number; octaves?: number; seed?: number; along?: 'normal' | 'radial' | Axis }) {
    sized('displace()', { amount, 'the pattern (1 / scale)': 1 / scale });
    const layers = whole('displace(): octaves', octaves, 1, 16), welded = weld(this.geometry, 1e-5);
    if (along === 'normal') welded.computeVertexNormals();
    const pos = welded.getAttribute('position') as THREE.BufferAttribute;
    const nor = welded.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const p = new THREE.Vector3(), d = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      const n = fbm(p.x / scale + seed * 17.13, p.y / scale, p.z / scale, layers);
      if (along === 'normal') d.fromBufferAttribute(nor!, i);
      else if (along === 'radial') d.copy(p).normalize();
      else d.set(...AXES[along]);
      p.addScaledVector(d, n * amount);
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    return new Form(welded);
  }

  // ---- walls ----
  /** Gives an open surface a thickness `t` (outwards along its normals; `centre` splits it both ways). */
  thicken(t: number, { centre = false } = {}) {
    const g = weld(this.geometry, 1e-5);
    const pos = g.getAttribute('position').array, away = outward1(g);
    const index = g.index!.array;
    const n = pos.length / 3;
    const out = new Float32Array(n * 6);
    const lo = centre ? -t / 2 : 0, hi = centre ? t / 2 : t;
    for (let i = 0; i < n * 3; i++) { out[i] = pos[i]! + away[i]! * hi; out[n * 3 + i] = pos[i]! + away[i]! * lo; }
    const tris: number[] = [];
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]!, b = index[i + 1]!, c = index[i + 2]!;
      tris.push(a, b, c, n + c, n + b, n + a);
    }
    // Close the rim: every edge used by one triangle only is a boundary.
    const edges = new Map<number, [number, number]>();
    for (let i = 0; i < index.length; i += 3) {
      for (const [a, b] of [[index[i]!, index[i + 1]!], [index[i + 1]!, index[i + 2]!], [index[i + 2]!, index[i]!]] as const) {
        const key = Math.min(a, b) * n + Math.max(a, b);
        if (edges.has(key)) edges.delete(key); else edges.set(key, [a, b]);
      }
    }
    for (const [a, b] of edges.values()) tris.push(b, a, n + a, b, n + a, n + b);
    const solid = new THREE.BufferGeometry();
    solid.setAttribute('position', new THREE.BufferAttribute(out, 3));
    solid.setIndex(tris);
    return new Form(solid);
  }
  /**
   * Hollows a closed form, leaving walls `t` thick. `open` takes the wall off a flat side ('+y' is the top), which makes
   * a cup, a case or a drawer; the outside keeps its size.
   */
  shell(t: number, { open }: { open?: `${'+' | '-'}${Axis}` } = {}) {
    const g = weld(this.geometry, 1e-5);
    const pos = g.getAttribute('position').array as Float32Array, away = outward1(g);
    const at = pos.map((v, i) => v - away[i]! * t);
    const inner = new Form(g.clone().setAttribute('position', new THREE.BufferAttribute(at, 3)));
    if (inner.volume <= 0 || turnedShare(g, at) > 0.2) throw new KilnError(`Walls ${t} thick leave nothing hollow in this form; use a thinner one.`);
    if (!open) return this.subtract(inner);
    // With the open side turned to face z, the hollow is carried on through the wall.
    const facing = new THREE.Vector3(...AXES[open[1] as Axis]).multiplyScalar(open[0] === '+' ? 1 : -1);
    const upright = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(facing, new THREE.Vector3(0, 0, 1)));
    const stood = inner.with((h) => h.applyMatrix4(upright));
    const { min, max } = stood.bounds;
    const from = Math.max(max[2] - t, (min[2] + max[2]) / 2);
    const mouth = stood.slice(from);
    if (!mouth.islands.length) throw new KilnError(`The ${open} side of this form is not flat enough to be left open; use .shell(${t}) and cut it with .cut(...).`);
    const way = mouth.extrude(max[2] - from + t * 1.5, { center: false }).move(0, 0, from).with((h) => h.applyMatrix4(upright.clone().invert()));
    return this.subtract(inner.add(way));
  }

  // ---- copies ----
  /** How many copies: together they may have a few million triangles. For more, `repeat` places one part many times. */
  private copies(name: string, count: number) { return whole(`${name}(): count`, count, 1, Math.max(1, Math.floor(6e6 / Math.max(1, this.triangles)))); }
  /** This form and others as one geometry (no boolean: overlaps stay). */
  merge(...others: Form[]) { return Form.join([this, ...others]); }
  /** `count` copies turned evenly about an axis through the origin. */
  radial(count: number, axis: Axis = 'y') {
    const n = this.copies('radial', count), spin = (k: number) => new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...AXES[axis]), (2 * Math.PI * k) / n);
    return Form.join(Array.from({ length: n }, (_, k) => this.placed(spin(k))));
  }
  /** `count` copies, each `step` further. */
  array(count: number, step: Vec3) {
    return Form.join(Array.from({ length: this.copies('array', count) }, (_, k) => this.move(step[0] * k, step[1] * k, step[2] * k)));
  }
  /** Copies at each point. */
  at(points: Vec3[]) { return Form.join(points.map((p) => this.move(...p))); }

  // ---- solids (these need closed forms) ----
  /** Boolean union. */
  add(...others: Form[]) { return this.later('union', others); }
  subtract(...others: Form[]) { return this.later('difference', others); }
  intersect(...others: Form[]) { return this.solve('Booleans', others, (own, rest) => kernel('Booleans').Manifold.intersection([own, ...rest])); }
  /** Cuts the form with a plane across `axis` at a position, and keeps what is below it (or above). The cut is closed. */
  cut(axis: Axis, at = 0, { keep = 'below' }: { keep?: 'below' | 'above' } = {}) {
    const sign = keep === 'above' ? 1 : -1;
    return this.solve('Cuts', [], (own) => own.trimByPlane(AXES[axis].map((v) => v * sign) as Vec3, at * sign));
  }
  /**
   * Rounds the outer edges to a radius `r`, as if a ball of that size had been rolled inside. The work grows with the
   * number of triangles: use it on forms of up to a few thousand.
   */
  round(r: number, { segments = 16 }: { segments?: number } = {}) { return this.roll('round', r, segments, (own, ball, keep) => keep(own.minkowskiDifference(ball)).minkowskiSum(ball)); }
  /** Fills the inner corners with a radius `r`, like a weld or a casting. The same limits as `round`. */
  fillet(r: number, { segments = 16 }: { segments?: number } = {}) { return this.roll('fillet', r, segments, (own, ball, keep) => keep(own.minkowskiSum(ball)).minkowskiDifference(ball)); }
  private roll(name: string, r: number, segments: number, work: (own: Manifold, ball: Manifold, keep: <M extends { delete(): void }>(m: M) => M) => Manifold) {
    if (r <= 0) return this;
    sized(`${name}()`, { r });
    const around = whole(`${name}(): segments`, segments, 3, 256);
    if (this.triangles > 6000) throw new KilnError(`${name}() on ${Math.round(this.triangles)} triangles would take very long; round the parts before they get their detail, or give the outline or box a bevel.`);
    const rolled = this.solve('Rounded edges', [], (own, _, keep) => work(own, keep(kernel('Rounded edges').Manifold.sphere(r, around)), keep));
    if (!rolled.triangles) throw new KilnError(`${name}(${r}) leaves nothing: the form is thinner than twice that radius.`);
    return rolled;
  }
  /**
   * Rounds every edge that bends more than `angle` degrees with a strip `width` wide on each side, in `segments` steps.
   * For bodies with flat sides (boxes, plates, whatever booleans leave); it is quick on forms of any size. Things made by
   * hand or machine have no perfectly sharp edges: the light that a bevel catches is what makes them look real.
   * `only` picks edges: 'top', 'bottom', 'upright', or a function of an edge's two ends.
   */
  bevel(width: number, options: BevelOptions = {}): Form { return beveled(this, width, options); }
  /** Works the surface with a round brush, stroke by stroke (see `Stroke`). Coarse forms need `refine()` first. */
  sculpt(strokes: Stroke[]): Form { return sculpted(this, strokes); }
  /** Breaks a closed form into pieces that fit together (see `Shard`); they crowd around `focus`, where the blow lands. */
  shatter(options: { pieces?: number; seed?: number; focus?: Vec3; grain?: Vec3 } = {}) { return shattered(this, options); }
  /**
   * Turns a coarse form into a curved one: edges sharper than `angle` degrees stay, the rest flow into each other.
   * `detail` is the length of the new edges (default: a fortieth of the form's size).
   */
  smooth({ angle = 60, detail }: { angle?: number; detail?: number } = {}) {
    const { min, max } = this.bounds;
    const length = detail ?? Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 40;
    if (!(length > 0)) throw new KilnError(`smooth() needs a detail above zero, not ${length}.`);
    return this.solve('Smoothing', [], (own, _, keep) => keep(keep(own.calculateNormals(angle)).smoothByNormals()).refineToLength(length));
  }
  /** Fewer triangles, nowhere further than `tolerance` from this form. */
  simplify(tolerance: number) { return this.solve('Simplifying', [], (own) => own.simplify(tolerance)); }
  /** The separate pieces of a form. */
  pieces(): Form[] {
    kernel('Pieces');
    return this.solid().decompose().map((piece) => Form.within(piece));
  }
  /** The outline where a level plane across z cuts the form; `silhouette` is its whole shadow along z. */
  slice(z = 0): Outline { return this.flat((own) => own.slice(z)); }
  silhouette(): Outline { return this.flat((own) => own.project()); }
  private flat(work: (own: Manifold) => { toPolygons(): unknown; delete(): void }) {
    kernel('Slices');
    return scoped((keep) => new Outline(islandsOf(keep(work(this.solid())).toPolygons() as Vec2[][])));
  }

  // ---- measuring ----
  get triangles() { return (this.geometry.index ? this.geometry.index.count : this.geometry.getAttribute('position').count) / 3; }
  /** The form as welded arrays: three numbers per vertex, three vertex numbers per triangle. */
  toArrays() {
    const g = weld(this.geometry);
    return { positions: g.getAttribute('position').array as Float32Array, indices: g.index!.array as Uint32Array };
  }
  /** The volume a closed form encloses (negative if it is inside out; meaningless for an open surface). */
  get volume() { return signedVolume(this.geometry) / 6; }
  get bounds() {
    this.geometry.computeBoundingBox();
    const b = this.geometry.boundingBox!;
    return { min: b.min.toArray() as Vec3, max: b.max.toArray() as Vec3 };
  }

  static join(forms: Form[]) {
    if (!forms.length) throw new KilnError('Nothing to join.');
    const total = forms.reduce((n, f) => n + f.geometry.getAttribute('position').count, 0);
    const positions = new Float32Array(total * 3), index = new Uint32Array(forms.reduce((n, f) => n + f.triangles * 3, 0));
    let vertex = 0, at = 0;
    for (const { geometry } of forms) {
      positions.set(geometry.getAttribute('position').array, vertex * 3);
      const own = corners(geometry);
      for (let i = 0; i < own.length; i++) index[at++] = own[i]! + vertex;
      vertex += geometry.getAttribute('position').count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    return new Form(g);
  }
}

/** Builds an indexed geometry from vertices and triangles. */
function mesh(vertices: number[], triangles: number[]) {
  if (vertices.length % 3 || !vertices.every(Number.isFinite)) throw new KilnError('Every point of a form needs three finite numbers: [x, y, z].');
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(new THREE.Uint32BufferAttribute(triangles, 1));
  return new Form(g);
}

/** How finely a surface is divided: the same both ways, or [first, second]. */
export type Cells = number | [number, number];
const pair = (cells: Cells): [number, number] => {
  const [a, b] = Array.isArray(cells) ? cells : [cells, cells];
  if (!(a >= 1 && b >= 1 && a * b <= 4e6)) throw new KilnError(`cells is a whole number from 1, or two of them (together up to 4 million squares), not ${Array.isArray(cells) ? cells.join(' by ') : cells}.`);
  return [Math.round(a), Math.round(b)];
};

/** Turns a closed form's triangles outwards. */
function outward(f: Form) {
  if (signedVolume(f.geometry) < 0) flipWinding(f.geometry);
  return f;
}

/** Catmull-Rom points through `points`, `per` per segment. */
function spline<T extends number[]>(points: T[], per: number): T[] {
  const out: T[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!, p1 = points[i]!, p2 = points[i + 1]!, p3 = points[Math.min(points.length - 1, i + 2)]!;
    for (let k = 0; k < per; k++) {
      const t = k / per;
      out.push(p1.map((_, j) => 0.5 * (2 * p1[j]! + (-p0[j]! + p2[j]!) * t + (2 * p0[j]! - 5 * p1[j]! + 4 * p2[j]! - p3[j]!) * t * t + (-p0[j]! + 3 * p1[j]! - 3 * p2[j]! + p3[j]!) * t ** 3)) as T);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

/** The corner at `p`, between `a` and `b`, as an arc of radius `r` (smaller where the sides are too short for it). */
function rounded(a: Vec2, p: Vec2, b: Vec2, r: number, steps = 4): Vec2[] {
  const to = (q: Vec2) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return { l, u: [(q[0] - p[0]) / l, (q[1] - p[1]) / l] as const }; };
  const [one, two] = [to(a), to(b)];
  const cos = one.u[0] * two.u[0] + one.u[1] * two.u[1], half = Math.acos(Math.max(-1, Math.min(1, cos))) / 2;
  if (!(one.l > 0 && two.l > 0) || Math.sin(half) > 0.9999) return [p];
  const back = Math.min(r / Math.tan(half), one.l * 0.499, two.l * 0.499), radius = back * Math.tan(half);
  const middle = [one.u[0] + two.u[0], one.u[1] + two.u[1]], far = radius / Math.sin(half) / Math.hypot(middle[0]!, middle[1]!);
  const c: Vec2 = [p[0] + middle[0]! * far, p[1] + middle[1]! * far];
  const from = Math.atan2(p[1] + one.u[1] * back - c[1], p[0] + one.u[0] * back - c[0]);
  let turn = Math.atan2(p[1] + two.u[1] * back - c[1], p[0] + two.u[0] * back - c[0]) - from;
  if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
  return Array.from({ length: steps + 1 }, (_, i): Vec2 => [c[0] + radius * Math.cos(from + (turn * i) / steps), c[1] + radius * Math.sin(from + (turn * i) / steps)]);
}

export const form = {
  /**
   * Any three.js geometry as a form (only its shape is kept), or a model from another program, to be cut, bent, melted into others and given finishes like any form:
   * `form.from(await ctx.model('models/chair.glb'), { fit: 1 })`. `only` takes one of its parts by name; `fit` makes its
   * longest side that long and stands it on the ground.
   */
  from: (model: THREE.BufferGeometry | THREE.Object3D | { scene: THREE.Object3D }, { only, fit }: { only?: string; fit?: number } = {}): Form => {
    if (model instanceof THREE.BufferGeometry) return new Form(model);
    const root = 'scene' in model ? model.scene : model, names: string[] = [];
    root.updateMatrixWorld(true);
    root.traverse((o) => { if (o.name) names.push(o.name); });
    const from = only === undefined ? root : root.getObjectByName(only);
    if (!from) throw new KilnError(`This model has no part called "${only}". Its parts: ${names.slice(0, 40).join(', ') || 'none has a name'}.`);
    const found: Form[] = [];
    from.traverse((o) => {
      const mesh = o as THREE.Mesh, copies = mesh as THREE.InstancedMesh;
      if (!mesh.isMesh || !mesh.geometry.getAttribute('position')) return;
      // Packed files store places as whole numbers: read through the accessor, which knows what they stand for.
      const packed = mesh.geometry.getAttribute('position'), plain = new Float32Array(packed.count * 3);
      for (let i = 0; i < packed.count; i++) { plain[i * 3] = packed.getX(i); plain[i * 3 + 1] = packed.getY(i); plain[i * 3 + 2] = packed.getZ(i); }
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(plain, 3)).setIndex(mesh.geometry.index ? mesh.geometry.index.clone() : null);
      for (let i = 0; i < (copies.isInstancedMesh ? copies.count : 1); i++) {
        const at = mesh.matrixWorld.clone();
        if (copies.isInstancedMesh) { const own = new THREE.Matrix4(); copies.getMatrixAt(i, own); at.multiply(own); }
        const placed = weld(g.clone().applyMatrix4(at), 1e-6);
        if (at.determinant() < 0) flipWinding(placed);
        found.push(new Form(placed));
      }
    });
    if (!found.length) throw new KilnError(`There are no surfaces in ${only ? `"${only}"` : 'this model'}.`);
    const all = Form.join(found);
    if (!fit) return all;
    const { min, max } = all.bounds, scale = fit / Math.max(...max.map((v, k) => v - min[k]!), 1e-9);
    return all.move(-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2).scale(scale);
  },
  /** A box, centred; `bevel` rounds its edges. */
  box: (w: number, h: number, d: number, { bevel = 0, segments = 2 }: { bevel?: number; segments?: number } = {}) => {
    sized('form.box', { w, h, d, bevel });
    return new Form(bevel > 0 ? new RoundedBoxGeometry(w, h, d, whole('form.box: segments', segments, 1, 256), Math.min(bevel, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d));
  },
  /** Along y, centred; `top` makes it a cone or frustum. */
  cylinder: (r: number, h: number, { top = r, segments = 48, bevel = 0 }: { top?: number; segments?: number; bevel?: number } = {}) => {
    sized('form.cylinder', { r, h, top, bevel });
    const around = whole('form.cylinder: segments', segments, 3);
    return bevel > 0 ? form.lathe([[0, -h / 2], ...rounded([0, -h / 2], [r, -h / 2], [top, h / 2], bevel), ...rounded([r, -h / 2], [top, h / 2], [0, h / 2], bevel), [0, h / 2]], { segments: around })
      : new Form(new THREE.CylinderGeometry(top, r, h, around));
  },
  /**
   * A screw thread about the y axis, centred: a solid rod of `radius` over the crests, to add to a bolt's head or a
   * jar's neck. For the nut, subtract one that is a little wider, longer than the hole and has no `lead`. `depth` is
   * what a metric thread has for its `pitch`; `lead` narrows the ends so that they find their way in.
   */
  thread: (radius: number, height: number, { pitch = radius / 4, depth = pitch * 0.5413, segments: around = 48, lead = true, left = false }: { pitch?: number; depth?: number; segments?: number; lead?: boolean; left?: boolean } = {}) => {
    if (!(pitch > 0 && depth > 0 && radius > depth && height > 0)) throw new KilnError(`A thread needs a pitch, a height and a depth above 0, and a radius larger than its depth; not radius ${radius}, depth ${depth}, pitch ${pitch}, height ${height}.`);
    const segments = whole('form.thread: segments', around, 3, 1024);
    whole('form.thread: turns (height / pitch)', height / pitch, 0, 2000);
    // One turn of the profile, from the root up: a quarter flat, a flank, an eighth flat, a flank. Point j + 4 of the last
    // column is point j of the first one, a turn further on.
    const root = radius - depth, shape = [[0, root], [0.25, root], [0.5625, radius], [0.6875, radius]] as const, m = shape.length, turns = Math.ceil(height / 2 / pitch) + 2, rows = 2 * m * turns, from = -pitch * turns; // from the middle, so that threads of any length fit each other
    const at: number[] = [], faces: number[] = [], v = (i: number, j: number) => (i < segments ? i * (rows + 1) + j : j + m);
    for (let i = 0; i < segments; i++) for (let j = 0; j <= rows; j++) { const a = (2 * Math.PI * i) / segments, [u, r] = shape[j % m]!; at.push(r * Math.cos(a), from + pitch * (Math.floor(j / m) + u + i / segments), -r * Math.sin(a)); }
    const low = at.length / 3, high = low + 1; at.push(0, from + pitch / 2, 0, 0, from + pitch * (rows / m + 0.5), 0);
    for (let i = 0; i < segments; i++) {
      const top = i < segments - 1 ? rows : rows - m;
      for (let j = 0; j < top; j++) faces.push(v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j), v(i + 1, j + 1), v(i, j + 1));
      faces.push(v(i + 1, 0), v(i, 0), low, v(i, top), v(i + 1, top), high);
    }
    for (let j = 0; j < m; j++) faces.push(v(0, j), v(0, j + 1), low, v(segments - 1, rows - j), v(segments - 1, rows - j - 1), high);
    const h = height / 2, wide = radius + depth, slope = Math.min(2 * depth, h);
    const rod = Form.solid(at, faces).intersect(form.lathe(lead ? [[0, -h], [root, -h], [root + slope, -h + slope], [root + slope, h - slope], [root, h], [0, h]] : [[0, -h], [wide, -h], [wide, h], [0, h]], { segments }));
    return left ? rod.mirror('x') : rod;
  },
  sphere: (r: number, { segments = 48 } = {}) => {
    sized('form.sphere', { r });
    const around = whole('form.sphere: segments', segments, 3, 2048);
    return new Form(new THREE.SphereGeometry(r, around, Math.max(8, Math.round(around / 2))));
  },
  /** A geodesic ball: the start for rocks, bushes and clouds (`displace` it). */
  blob: (r: number, { detail = 2 } = {}) => { sized('form.blob', { r }); return new Form(new THREE.IcosahedronGeometry(r, whole('form.blob: detail', detail, 0, 200))); },
  /** In the xy plane. */
  torus: (radius: number, tube: number, { segments = 96, sides = 24 } = {}) => {
    sized('form.torus', { radius, tube });
    return new Form(new THREE.TorusGeometry(radius, tube, whole('form.torus: sides', sides, 3, 512), whole('form.torus: segments', segments, 3)));
  },
  capsule: (r: number, length: number, { segments = 24 } = {}) => { sized('form.capsule', { r, length }); return new Form(new THREE.CapsuleGeometry(r, length, 8, whole('form.capsule: segments', segments, 3))); },
  /**
   * Turns a profile of [radius, height] points about the y axis (or `axis`). A profile that starts and ends on the
   * axis is a closed solid; `closed` joins the last point to the first (a ring); `smooth` puts that many points along
   * a curve through each pair. An open profile (a bowl, a bulb's glass) is a surface that faces away from the axis.
   */
  lathe: (profile: Vec2[], { segments = 64, closed = false, smooth = 0, axis = 'y' }: { segments?: number; closed?: boolean; smooth?: number; axis?: Axis } = {}) => {
    if (profile.length < 2) throw new KilnError('A lathe needs a profile of at least two points.');
    profile.forEach(([r, y], i) => sized(`form.lathe: point ${i + 1}`, { r, y }));
    let points = smooth > 0 ? spline(profile, whole('form.lathe: smooth', smooth, 1, 256)) : profile;
    if (closed) points = [...points, points[0]!];
    const g = new Form(weld(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), whole('form.lathe: segments', segments, 3))));
    const ends = points[0]![0] <= 1e-9 && points[points.length - 1]![0] <= 1e-9;
    if (closed || ends) outward(g);
    else {
      // An open surface faces away from the axis where it is widest.
      let widest = 0;
      for (let i = 1; i < points.length - 1; i++) if (points[i]![0] + points[i + 1]![0] > points[widest]![0] + points[widest + 1]![0]) widest = i;
      if (points[widest + 1]![1] < points[widest]![1]) flipWinding(g.geometry);
    }
    return axis === 'y' ? g : axis === 'z' ? g.rotate(90) : g.rotate(0, 0, -90);
  },
  /**
   * A round wire through `points`, or along a curve of `path`: `radius` is one number or one per point; along a curve the
   * radii are spread over its length, so `[0.2, 0.1]` is a taper. Rings are carried along the path without
   * twisting. Ends are capped unless `closed` (a loop).
   */
  tube: (along: Vec3[] | { readonly points: Vec3[]; readonly closed: boolean }, radius: number | number[], { sides: around, closed: round }: { sides?: number; closed?: boolean } = {}) => {
    // A curve of `path` is followed as it is; its radii are spread evenly over its length, so two are enough for a taper.
    const curve = Array.isArray(along) ? null : along, points = curve ? curve.points : along as Vec3[], closed = round ?? curve?.closed ?? false;
    const sides = whole('form.tube: sides', around ?? (curve ? 24 : 8), 3, 1024);
    const n = points.length;
    if (curve && Array.isArray(radius)) {
      const given = radius, last = given.length - 1;
      if (last < 0) throw new KilnError('form.tube: the list of radii is empty.');
      radius = points.map((_, i) => { const at = (i / Math.max(1, n - 1)) * last, k = Math.min(last - 1, Math.floor(at)); return last ? given[k]! + (given[k + 1]! - given[k]!) * (at - k) : given[0]!; });
    }
    if (n < 2) throw new KilnError('A tube needs at least two points.');
    const pts = points.map((p) => new THREE.Vector3(...p));
    const verts: number[] = [], tris: number[] = [];
    let normal: THREE.Vector3 | null = null;
    for (let i = 0; i < n; i++) {
      const a = pts[i > 0 || closed ? (i - 1 + n) % n : i]!, b = pts[i < n - 1 || closed ? (i + 1) % n : i]!;
      const t = b.clone().sub(a).normalize();
      if (!normal) {
        normal = Math.abs(t.y) < 0.9 ? new THREE.Vector3(0, 1, 0).cross(t).normalize() : new THREE.Vector3(1, 0, 0).cross(t).normalize();
      } else normal.sub(t.clone().multiplyScalar(normal.dot(t))).normalize();
      const side = t.clone().cross(normal);
      const r = Array.isArray(radius) ? radius[i] ?? radius[radius.length - 1]! : radius;
      for (let k = 0; k < sides; k++) {
        const a2 = (2 * Math.PI * k) / sides;
        const v = pts[i]!.clone().addScaledVector(normal, Math.cos(a2) * r).addScaledVector(side, Math.sin(a2) * r);
        verts.push(v.x, v.y, v.z);
      }
    }
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = i * sides, b = ((i + 1) % n) * sides;
      for (let k = 0; k < sides; k++) {
        const k1 = (k + 1) % sides;
        tris.push(a + k, a + k1, b + k, a + k1, b + k1, b + k);
      }
    }
    if (!closed) {
      const first = verts.length / 3; verts.push(...points[0]!);
      const last = verts.length / 3; verts.push(...points[n - 1]!);
      for (let k = 0; k < sides; k++) {
        const k1 = (k + 1) % sides;
        tris.push(first, k1, k, last, (n - 1) * sides + k, (n - 1) * sides + k1);
      }
    }
    return outward(mesh(verts, tris));
  },
  /**
   * A height field over x and z: `width` by `depth`, centred, `cells` squares a side (one number, or [across, along]). `height(x, z)` gives y;
   * cells for which `keep(x, z, y)` is false are left out (an island cut off under water).
   */
  grid: (width: number, depth: number, { cells = 64, height = (_x: number, _z: number) => 0, keep }: {
    cells?: Cells; height?: (x: number, z: number) => number; keep?: (x: number, z: number, y: number) => boolean;
  } = {}) => {
    const [nx, nz] = pair(cells);
    const verts: number[] = [], tris: number[] = [];
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = -width / 2 + (width * i) / nx, z = -depth / 2 + (depth * j) / nz;
        verts.push(x, height(x, z), z);
      }
    }
    const at = (i: number, j: number) => j * (nx + 1) + i;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        if (keep && !q.some((v) => keep(verts[v * 3]!, verts[v * 3 + 2]!, verts[v * 3 + 1]!))) continue;
        tris.push(q[0]!, q[3]!, q[1]!, q[1]!, q[3]!, q[2]!);
      }
    }
    return mesh(verts, tris);
  },
  /** A surface from `point(u, v)` for u and v from 0 to 1: sails, flags, shells. It faces the way u × v points. */
  patch: (point: (u: number, v: number) => Vec3, { cells = 8 }: { cells?: Cells } = {}) => {
    const [nu, nv] = pair(cells);
    const verts: number[] = [], tris: number[] = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) verts.push(...point(i / nu, j / nv));
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = i * (nv + 1) + j, b = a + nv + 1;
        tris.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    return new Form(weld(mesh(verts, tris).geometry));
  },
  /**
   * Joins rows of points (all the same length) into a surface; `caps` closes the first and last rows. Rows that run
   * counter-clockwise, seen from where the rows are heading, face outwards.
   */
  loft: (rows: Vec3[][], { caps = false, closed = false }: { caps?: boolean; closed?: boolean } = {}) => {
    if (rows.length < 2 || rows[0]!.length < 2) throw new KilnError('A loft needs at least two rows of at least two points.');
    const m = rows[0]!.length;
    if (rows.some((r) => r.length !== m)) throw new KilnError('Every row of a loft needs the same number of points.');
    const verts = rows.flat().flat(), tris: number[] = [];
    const span = closed ? m : m - 1;
    for (let i = 0; i < rows.length - 1; i++) {
      for (let j = 0; j < span; j++) {
        const a = i * m + j, b = (i + 1) * m + j, a1 = i * m + ((j + 1) % m), b1 = (i + 1) * m + ((j + 1) % m);
        tris.push(a, a1, b, a1, b1, b);
      }
    }
    if (caps) {
      for (const [row, flip] of [[0, true], [rows.length - 1, false]] as const) {
        const c = verts.length / 3;
        const centre = rows[row]!.reduce((s, p) => [s[0] + p[0] / m, s[1] + p[1] / m, s[2] + p[2] / m], [0, 0, 0]);
        verts.push(...centre);
        for (let j = 0; j < span; j++) {
          const a = row * m + j, b = row * m + ((j + 1) % m);
          tris.push(...(flip ? [c, b, a] : [c, a, b]));
        }
      }
    }
    const lofted = mesh(verts, tris);
    return caps && closed ? outward(lofted) : lofted;
  },
  /** A flat polygon (concave is fine; points without a z lie on z = 0), facing the way its points turn counter-clockwise; `thicken` it into a plate. */
  polygon: (corners: (Vec2 | Vec3)[]) => {
    if (corners.length < 3) throw new KilnError('A polygon needs at least three corners.');
    const points = corners.map(([x, y, z = 0]): Vec3 => [x, y, z]);
    const n = new THREE.Vector3();
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length]!;
      n.x += (p[1] - q[1]) * (p[2] + q[2]); n.y += (p[2] - q[2]) * (p[0] + q[0]); n.z += (p[0] - q[0]) * (p[1] + q[1]);
    });
    // Drop the axis the polygon faces most, and triangulate what is left.
    const drop = Math.abs(n.x) > Math.abs(n.y) ? (Math.abs(n.x) > Math.abs(n.z) ? 0 : 2) : Math.abs(n.y) > Math.abs(n.z) ? 1 : 2;
    const [u, v] = drop === 0 ? [1, 2] : drop === 1 ? [2, 0] : [0, 1];
    const flat = points.map((p) => new THREE.Vector2(p[u]!, p[v]!));
    const tris = THREE.ShapeUtils.triangulateShape(flat, []).flat();
    const f = mesh(points.flat(), tris);
    const [a, b, c] = tris.slice(0, 3).map((i) => new THREE.Vector3(...points[i]!));
    return b!.clone().sub(a!).cross(c!.clone().sub(a!)).dot(n) < 0 ? f.flip() : f;
  },
  /**
   * Carries an outline along a path through 3D points: rails, mouldings, belts, ribbons, frames. The outline's y stays as
   * upright as the path allows (`up` says which way that is); corners are mitred. `closed` joins the ends of a loop.
   * `twist` turns it by so many degrees over the whole path, `size` scales it at each share of the way (0 to 1).
   */
  sweep: (profile: Outline, path: Vec3[], { closed = false, up = [0, 1, 0] as Vec3, twist = 0, size = (_: number) => 1 }: { closed?: boolean; up?: Vec3; twist?: number; size?: (share: number) => number } = {}) => {
    const n = path.length;
    if (n < 2) throw new KilnError('A sweep needs at least two points.');
    const points = path.map((p) => new THREE.Vector3(...p));
    const along = (i: number, j: number) => points[j]!.clone().sub(points[i]!).normalize();
    let upright = new THREE.Vector3(...up).normalize();
    const layers = points.map((p, i) => {
      const before = i > 0 || closed ? along((i - 1 + n) % n, i) : along(0, 1);
      const after = i < n - 1 || closed ? along(i, (i + 1) % n) : along(n - 2, n - 1);
      const ahead = before.clone().add(after);
      if (ahead.lengthSq() < 1e-8) ahead.copy(after); // the path turns straight back
      ahead.normalize();
      // Upright, unless the path runs straight up: then as it was.
      const reference = Math.abs(ahead.dot(upright)) < 0.98 ? upright : new THREE.Vector3(0, 0, 1).cross(ahead).lengthSq() > 0.01 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      const side = reference.clone().cross(ahead).normalize(), top = ahead.clone().cross(side);
      const m = new THREE.Matrix4().makeBasis(side, top, ahead).setPosition(p);
      const share = i / Math.max(1, closed ? n : n - 1), s = size(share);
      const shape = new THREE.Matrix4().makeRotationZ(twist * DEG * share).multiply(new THREE.Matrix4().makeScale(s, s, 1));
      // The cut at a corner is longer than the profile is wide, in the direction of the turn.
      const lean = after.clone().sub(before), l = lean.length();
      if (l > 1e-4) {
        const cos = Math.sqrt(Math.max(0.06, 1 - (l / 2) ** 2)), k = 1 / cos - 1;
        lean.divideScalar(l);
        const x = lean.dot(side), y = lean.dot(top);
        shape.premultiply(new THREE.Matrix4().set(1 + k * x * x, k * x * y, 0, 0, k * x * y, 1 + k * y * y, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
      }
      return m.multiply(shape);
    });
    return profile.sweepLayers(layers, closed);
  },
  /** The tightest convex solid around forms and points: a quick way to a sculpted block, a hull or a keel. */
  hull: (...things: (Form | Vec3)[]) => {
    const { Manifold: Solid } = kernel('Hulls');
    const points = things.flatMap((t) => {
      if (Array.isArray(t)) return [t];
      const { positions } = t.toArrays();
      return Array.from({ length: positions.length / 3 }, (_, i): Vec3 => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]);
    });
    return scoped((keep) => {
      const hull = keep(Solid.hull(points));
      if (hull.isEmpty()) throw new KilnError('A hull needs at least four points that do not lie in one plane.');
      return new Form(fromSolid(hull));
    });
  },
};
