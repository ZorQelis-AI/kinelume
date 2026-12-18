// Kiln: KineLume's modeler. Models are written in code: outlines, forms, parts with finishes, and models that name
// their parts. Kiln builds three.js meshes where worlds run (the compositor page), so a model needs no export step, no
// other program and no file; `toGLB` writes one for use elsewhere. Booleans use manifold (WebAssembly), loaded by
// `await ready()`; everything else is plain geometry and synchronous.
//
//   const { outline, form, part, model, finish } = await import('kinelume/kiln');
//   const plate = outline.gear({ teeth: 48 }).hole(outline.circle(0.07)).extrude(0.16, { bevel: 0.008 });
//   const gear = model({ body: part(plate, finish.metal('#c9983f', { rough: 0.24 })) });
//   ctx.root.add(gear.toObject());
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { flipWinding, normals, signedVolume, weld } from './mesh';
import { fbm, noise, random } from './noise';

export { fbm, noise, normals, random };
export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

/** Thrown for a model that cannot be built, with what to change. */
export class KilnError extends Error {}

const DEG = Math.PI / 180;
const area = (loop: Vec2[]) => loop.reduce((sum, p, i) => { const q = loop[(i + 1) % loop.length]!; return sum + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const ccw = (loop: Vec2[]) => (area(loop) < 0 ? [...loop].reverse() : loop);
const cw = (loop: Vec2[]) => (area(loop) > 0 ? [...loop].reverse() : loop);
const arc = (r: number, segments: number, x = 0, y = 0, start = 0): Vec2[] =>
  Array.from({ length: segments }, (_, i) => [x + r * Math.cos(start + (2 * Math.PI * i) / segments), y + r * Math.sin(start + (2 * Math.PI * i) / segments)]);

// ---------------------------------------------------------------------------------------------------------------
// Outlines: closed 2D shapes with holes, in the xy plane.

interface Island { outer: Vec2[]; holes: Vec2[][] }

export class Outline {
  constructor(readonly islands: Island[]) {}

  /** Cuts these outlines out of every island (their outer loops become holes). */
  hole(...cuts: Outline[]) {
    const holes = cuts.flatMap((c) => c.islands.map((i) => cw(i.outer)));
    return new Outline(this.islands.map((i) => ({ outer: i.outer, holes: [...i.holes, ...holes] })));
  }
  /** Both outlines side by side; overlapping islands are not merged (use a boolean on the extruded forms for that). */
  add(...others: Outline[]) {
    return new Outline([...this.islands, ...others.flatMap((o) => o.islands)]);
  }
  /**
   * Every corner rounded into a circular arc of radius `r`, in `steps` straight pieces. A corner too tight for that
   * radius gets the largest arc that leaves 55% of each neighbouring edge.
   */
  round(r: number, steps = 5) {
    const roundLoop = (loop: Vec2[]): Vec2[] => loop.flatMap((p, i): Vec2[] => {
      const a = loop[(i + loop.length - 1) % loop.length]!, b = loop[(i + 1) % loop.length]!;
      const lu = Math.hypot(a[0] - p[0], a[1] - p[1]), lv = Math.hypot(b[0] - p[0], b[1] - p[1]);
      if (r <= 0 || lu < 1e-12 || lv < 1e-12) return [p];
      const u = [(a[0] - p[0]) / lu, (a[1] - p[1]) / lu] as const, v = [(b[0] - p[0]) / lv, (b[1] - p[1]) / lv] as const;
      const angle = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
      if (angle > Math.PI - 1e-6) return [p];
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
  /** `count` copies turned evenly around the origin. */
  radial(count: number) {
    return new Outline(Array.from({ length: count }, (_, k) => this.rotate((360 * k) / count).islands).flat());
  }

  /**
   * A plate `depth` thick along z, centred on z = 0 unless `center: false` (then from 0 to depth). `bevel` rounds
   * every edge of the plate (in `bevelSegments` steps) without changing its outline or its thickness.
   */
  extrude(depth: number, { bevel = 0, bevelSegments = 2, center = true }: { bevel?: number; bevelSegments?: number; center?: boolean } = {}) {
    if (!(depth > 0)) throw new KilnError(`An extrusion needs a positive depth, not ${depth}.`);
    const b = Math.max(0, Math.min(bevel, depth / 2 - 1e-6));
    const shapes = this.islands.map((island) => {
      const shape = new THREE.Shape(ccw(island.outer).map(([x, y]) => new THREE.Vector2(x, y)));
      shape.holes = island.holes.map((h) => new THREE.Path(cw(h).map(([x, y]) => new THREE.Vector2(x, y))));
      return shape;
    });
    const geometry = new THREE.ExtrudeGeometry(shapes, {
      depth: depth - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments, curveSegments: 1,
    });
    geometry.deleteAttribute('uv');
    geometry.translate(0, 0, center ? -(depth - 2 * b) / 2 : b);
    return new Form(geometry);
  }

  /** The outline's loops as points (outer counter-clockwise, holes clockwise). */
  get loops() { return this.islands.map((i) => ({ outer: ccw(i.outer), holes: i.holes.map(cw) })); }
}

export const outline = {
  circle: (r: number, { segments = 64, at = [0, 0] as Vec2 } = {}) => new Outline([{ outer: arc(r, segments, ...at), holes: [] }]),
  ellipse: (rx: number, ry: number, { segments = 64 } = {}) => outline.circle(1, { segments }).scale(rx, ry),
  rect: (w: number, h: number, { round = 0, at = [0, 0] as Vec2 } = {}) => {
    const base = new Outline([{ outer: [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], holes: [] }]);
    return (round > 0 ? base.round(round, 6) : base).move(...at);
  },
  /** Any closed polygon; the winding does not matter. */
  polygon: (points: Vec2[]) => new Outline([{ outer: points, holes: [] }]),
  regular: (sides: number, r: number) => new Outline([{ outer: arc(r, sides, 0, 0, Math.PI / 2), holes: [] }]),
  ring: (outer: number, inner: number, { segments = 96 } = {}) => outline.circle(outer, { segments }).hole(outline.circle(inner, { segments })),
  star: (points: number, outer: number, inner: number) =>
    new Outline([{ outer: Array.from({ length: points * 2 }, (_, i): Vec2 => {
      const r = i % 2 ? inner : outer, a = Math.PI / 2 + (Math.PI * i) / points;
      return [r * Math.cos(a), r * Math.sin(a)];
    }), holes: [] }]),
  /**
   * A spur gear with true involute teeth (20° pressure angle). Gears of the same `module` mesh when their axes are
   * (teeth₁ + teeth₂) × module / 2 apart. `pitch` gives the pitch radius back for placing it.
   */
  gear: ({ teeth, module = 0.1, samples = 7 }: { teeth: number; module?: number; samples?: number }) => {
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
  spokes: ({ inner, outer, count, width, curve = 0, round = 0.05 }: { inner: number; outer: number; count: number; width: number; curve?: number; round?: number }) => {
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

// ---------------------------------------------------------------------------------------------------------------
// Forms: 3D geometry. Every operation returns a new form; the geometry inside is never changed in place.

type Axis = 'x' | 'y' | 'z';
/** A rotation about x, then y, then z (fixed axes), in degrees. */
const turn = (x: number, y: number, z: number) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, 'ZYX'));

const AXES: Record<Axis, Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** Keeps only positions (and the index), so forms from different generators can be merged. */
function bare(geometry: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', geometry.getAttribute('position').clone());
  if (geometry.index) out.setIndex(geometry.index.clone());
  return out;
}

export class Form {
  readonly geometry: THREE.BufferGeometry;
  constructor(geometry: THREE.BufferGeometry) { this.geometry = bare(geometry); }

  private with(change: (g: THREE.BufferGeometry) => void) {
    const g = this.geometry.clone();
    change(g);
    return new Form(g);
  }
  move(x: number, y: number, z: number) { return this.with((g) => g.translate(x, y, z)); }
  /** Degrees: about the x axis first, then y, then z (the axes stay put, as in Blender's XYZ rotation). */
  rotate(x: number, y = 0, z = 0) { return this.with((g) => g.applyMatrix4(turn(x, y, z))); }
  /** Turns every triangle over (for a surface that faces the wrong way). */
  flip() { return this.with(flipWinding); }
  scale(x: number, y = x, z = x) {
    return this.with((g) => { g.scale(x, y, z); if (x * y * z < 0) flipWinding(g); });
  }
  mirror(axis: Axis) { return this.scale(axis === 'x' ? -1 : 1, axis === 'y' ? -1 : 1, axis === 'z' ? -1 : 1); }
  /**
   * Moves every point: `change(p, i)` may modify `p` (a vector in model space). Vertices at the same place are one
   * point, moved once, so random changes cannot open seams.
   */
  warp(change: (p: THREE.Vector3, index: number) => void) {
    const g = weld(this.geometry);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i); change(p, i); pos.setXYZ(i, p.x, p.y, p.z); }
    return new Form(g);
  }
  /**
   * Roughens the surface with smooth noise: `amount` is the largest offset, `scale` the size of the bumps,
   * `along` the direction ('normal', 'radial' from the origin, or an axis). Coincident vertices move together.
   */
  displace({ amount, scale = 1, octaves = 3, seed = 0, along = 'normal' }: { amount: number; scale?: number; octaves?: number; seed?: number; along?: 'normal' | 'radial' | Axis }) {
    const welded = weld(this.geometry, 1e-5);
    if (along === 'normal') welded.computeVertexNormals();
    const pos = welded.getAttribute('position') as THREE.BufferAttribute;
    const nor = welded.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const p = new THREE.Vector3(), d = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      const n = fbm(p.x / scale + seed * 17.13, p.y / scale, p.z / scale, octaves);
      if (along === 'normal') d.fromBufferAttribute(nor!, i);
      else if (along === 'radial') d.copy(p).normalize();
      else d.set(...AXES[along]);
      p.addScaledVector(d, n * amount);
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    welded.deleteAttribute('normal');
    return new Form(welded);
  }
  /** Gives an open surface a thickness `t` (outwards along its normals; `centre` splits it both ways). */
  thicken(t: number, { centre = false } = {}) {
    const g = weld(this.geometry, 1e-5);
    g.computeVertexNormals();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    const index = g.index!.array;
    const n = pos.count;
    const out = new Float32Array(n * 6);
    const lo = centre ? -t / 2 : 0, hi = centre ? t / 2 : t;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) {
        out[i * 3 + c] = pos.array[i * 3 + c]! + nor.array[i * 3 + c]! * hi;
        out[(n + i) * 3 + c] = pos.array[i * 3 + c]! + nor.array[i * 3 + c]! * lo;
      }
    }
    const tris: number[] = [];
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]!, b = index[i + 1]!, c = index[i + 2]!;
      tris.push(a, b, c, n + c, n + b, n + a);
    }
    // Close the rim: every edge used by one triangle only is a boundary.
    const edges = new Map<string, [number, number]>();
    for (let i = 0; i < index.length; i += 3) {
      for (const [a, b] of [[index[i]!, index[i + 1]!], [index[i + 1]!, index[i + 2]!], [index[i + 2]!, index[i]!]] as const) {
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        if (edges.has(key)) edges.delete(key); else edges.set(key, [a, b]);
      }
    }
    for (const [a, b] of edges.values()) tris.push(b, a, n + a, b, n + a, n + b);
    const solid = new THREE.BufferGeometry();
    solid.setAttribute('position', new THREE.BufferAttribute(out, 3));
    solid.setIndex(tris);
    return new Form(solid);
  }
  /** This form and others as one geometry (no boolean: overlaps stay). */
  merge(...others: Form[]) { return Form.join([this, ...others]); }
  /** `count` copies turned evenly about an axis through the origin. */
  radial(count: number, axis: Axis = 'y') {
    const spin = (k: number) => new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...AXES[axis]), (2 * Math.PI * k) / count);
    return Form.join(Array.from({ length: count }, (_, k) => this.with((g) => g.applyMatrix4(spin(k)))));
  }
  /** `count` copies, each `step` further. */
  array(count: number, step: Vec3) {
    return Form.join(Array.from({ length: count }, (_, k) => this.move(step[0] * k, step[1] * k, step[2] * k)));
  }
  /** Copies at each point. */
  at(points: Vec3[]) { return Form.join(points.map((p) => this.move(...p))); }

  /** Boolean union. Both forms must be closed (see `ready`). */
  add(...others: Form[]) { return boolean('add', [this, ...others]); }
  subtract(...others: Form[]) { return boolean('subtract', [this, ...others]); }
  intersect(other: Form) { return boolean('intersect', [this, other]); }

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
    const parts = forms.map((f) => (f.geometry.index ? f.geometry.toNonIndexed() : f.geometry));
    return new Form(mergeGeometries(parts, false)!);
  }
}


/** Builds an indexed geometry from vertices and triangles. */
function mesh(vertices: number[], triangles: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(triangles);
  return new Form(g);
}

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

export const form = {
  /** A box, centred; `bevel` rounds its edges. */
  box: (w: number, h: number, d: number, { bevel = 0, segments = 2 }: { bevel?: number; segments?: number } = {}) =>
    new Form(bevel > 0 ? new RoundedBoxGeometry(w, h, d, segments, Math.min(bevel, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d)),
  /** Along y, centred; `top` makes it a cone or frustum. */
  cylinder: (r: number, h: number, { top = r, segments = 48 } = {}) => new Form(new THREE.CylinderGeometry(top, r, h, segments)),
  sphere: (r: number, { segments = 48 } = {}) => new Form(new THREE.SphereGeometry(r, segments, Math.max(8, Math.round(segments / 2)))),
  /** A geodesic ball: the start for rocks, bushes and clouds (`displace` it). */
  blob: (r: number, { detail = 2 } = {}) => new Form(new THREE.IcosahedronGeometry(r, detail)),
  /** In the xy plane. */
  torus: (radius: number, tube: number, { segments = 96, sides = 24 } = {}) => new Form(new THREE.TorusGeometry(radius, tube, sides, segments)),
  capsule: (r: number, length: number, { segments = 24 } = {}) => new Form(new THREE.CapsuleGeometry(r, length, 8, segments)),
  /**
   * Turns a profile of [radius, height] points about the y axis (or `axis`). A profile that starts and ends on the
   * axis is a closed solid; `closed` joins the last point to the first (a ring); `smooth` puts that many points along
   * a curve through each pair. An open profile (a bowl, a bulb's glass) is a surface that faces away from the axis.
   */
  lathe: (profile: Vec2[], { segments = 64, closed = false, smooth = 0, axis = 'y' }: { segments?: number; closed?: boolean; smooth?: number; axis?: Axis } = {}) => {
    let points = smooth > 0 ? spline(profile, smooth) : profile;
    if (closed) points = [...points, points[0]!];
    const g = new Form(weld(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), segments)));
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
   * A round wire through `points`: `radius` is one number or one per point. Rings are carried along the path without
   * twisting. Ends are capped unless `closed` (a loop).
   */
  tube: (points: Vec3[], radius: number | number[], { sides = 8, closed = false }: { sides?: number; closed?: boolean } = {}) => {
    const n = points.length;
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
   * A height field over x and z: `width` by `depth`, centred, `cells` squares a side. `height(x, z)` gives y;
   * cells for which `keep(x, z, y)` is false are left out (an island cut off under water).
   */
  grid: (width: number, depth: number, { cells = [64, 64] as [number, number], height = (_x: number, _z: number) => 0, keep }: {
    cells?: [number, number]; height?: (x: number, z: number) => number; keep?: (x: number, z: number, y: number) => boolean;
  } = {}) => {
    const [nx, nz] = cells;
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
  patch: (point: (u: number, v: number) => Vec3, { cells = [8, 8] as [number, number] } = {}) => {
    const [nu, nv] = cells;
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
  /** A flat polygon in 3D (concave is fine), facing the way its points turn counter-clockwise; `thicken` it into a plate. */
  polygon: (points: Vec3[]) => {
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
};

// ---------------------------------------------------------------------------------------------------------------
// Booleans, with manifold. `ready()` loads it once; until then booleans throw.

type Manifold = { delete(): void; getMesh(): { vertProperties: Float32Array; triVerts: Uint32Array; numProp: number }; isEmpty(): boolean };
interface ManifoldApi { Manifold: { new(mesh: unknown): Manifold; union(a: Manifold[]): Manifold; intersection(a: Manifold[]): Manifold; difference(a: Manifold[]): Manifold }; Mesh: new (o: object) => unknown }
let api: ManifoldApi | null = null;
let loading: Promise<ManifoldApi> | null = null;

/** Loads what booleans need (about 600 KB of WebAssembly). Call once, before the first `add`, `subtract` or `intersect`. */
export async function ready(): Promise<void> {
  loading ??= (async () => {
    const { default: Module } = await import('manifold-3d');
    const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
    const wasm = await (Module as unknown as (o?: object) => Promise<ManifoldApi & { setup(): void }>)(inBrowser ? { locateFile: () => '/npm/manifold-3d/manifold.wasm' } : undefined);
    wasm.setup();
    return wasm;
  })();
  api = await loading;
}

function toManifold(f: Form): Manifold {
  const g = weld(f.geometry, 1e-5);
  return new api!.Manifold(new api!.Mesh({
    numProp: 3, vertProperties: new Float32Array(g.getAttribute('position').array), triVerts: new Uint32Array(g.index!.array),
  }));
}

function boolean(op: 'add' | 'subtract' | 'intersect', forms: Form[]) {
  if (!api) throw new KilnError('Booleans need the geometry kernel: call `await ready()` (from kinelume/kiln) once before using add, subtract or intersect.');
  const made: Manifold[] = [];
  try {
    for (const [i, f] of forms.entries()) {
      try { made.push(toManifold(f)); } catch (error) {
        throw new KilnError(`Form ${i + 1} of a boolean is not a closed solid (${(error as Error).message}). Open surfaces (a lathe that does not end on the axis, a grid, a patch) cannot be cut; thicken them first.`);
      }
    }
    const result = op === 'add' ? api.Manifold.union(made) : op === 'subtract' ? api.Manifold.difference(made) : api.Manifold.intersection(made);
    made.push(result);
    const { vertProperties, triVerts, numProp } = result.getMesh();
    const positions = new Float32Array((vertProperties.length / numProp) * 3);
    for (let i = 0; i < positions.length / 3; i++) positions.set(vertProperties.subarray(i * numProp, i * numProp + 3), i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(triVerts), 1));
    return new Form(g);
  } finally {
    for (const m of made) { try { m.delete(); } catch { /* freed */ } }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Finishes, parts and models.

/** How a surface looks: physically based, close to glTF's material model. */
export interface Finish {
  /** A name for the material (glTF material name; worlds can swap materials by it). */
  name?: string;
  color: string;
  metal: number;
  rough: number;
  /** 0 to 1: light passing through (glass). */
  glass?: number;
  ior?: number;
  /** A clear lacquer over the colour (enamel, paint). */
  coat?: number;
  /** Light the surface gives off, and how strong (1 is about white; more blooms). */
  glow?: string;
  strength?: number;
  opacity?: number;
}

type Named = { name?: string };
export const finish = {
  metal: (color: string, { rough = 0.3, name }: { rough?: number } & Named = {}): Finish => ({ name, color, metal: 1, rough }),
  plastic: (color: string, { rough = 0.4, name }: { rough?: number } & Named = {}): Finish => ({ name, color, metal: 0, rough }),
  matte: (color: string, { rough = 0.9, name }: { rough?: number } & Named = {}): Finish => ({ name, color, metal: 0, rough }),
  /** Hard, shiny paint over metal or wood. */
  enamel: (color: string, { coat = 0.7, rough = 0.3, name }: { coat?: number; rough?: number } & Named = {}): Finish => ({ name, color, metal: 0.35, rough, coat }),
  glass: ({ tint = '#ffffff', ior = 1.5, rough = 0, amount = 1, name }: { tint?: string; ior?: number; rough?: number; amount?: number } & Named = {}): Finish => ({ name, color: tint, metal: 0, rough, glass: amount, ior }),
  /** A surface that gives off light (lamps, windows at night, filaments). */
  glow: (color: string, strength = 1, { base = '#000000', name }: { base?: string } & Named = {}): Finish => ({ name, color: base, metal: 0, rough: 0.5, glow: color, strength }),
};

export class Part {
  constructor(readonly forms: Form[], readonly finish: Finish, readonly smooth: number) {}
  get triangles() { return this.forms.reduce((s, f) => s + f.triangles, 0); }
  /**
   * The geometry with normals: edges sharper than `smooth` degrees stay crisp, gentler ones are shaded smoothly
   * (0 is faceted, 180 is smooth everywhere).
   */
  geometry() {
    const joined = this.forms.length === 1 ? this.forms[0]!.geometry : Form.join(this.forms).geometry;
    return normals(joined, this.smooth);
  }
}


/** A part: one or more forms with one finish. `smooth` is the crease angle in degrees (default 30). */
export function part(forms: Form | Form[], look: Finish, { smooth = 30 } = {}) {
  return new Part(Array.isArray(forms) ? forms : [forms], look, smooth);
}

type Child = Part | Model;

export class Model {
  constructor(readonly children: Map<string, Child>, readonly matrix = new THREE.Matrix4()) {}
  private transformed(m: THREE.Matrix4) { return new Model(this.children, m.clone().multiply(this.matrix)); }
  move(x: number, y: number, z: number) { return this.transformed(new THREE.Matrix4().makeTranslation(x, y, z)); }
  /** Degrees: about x first, then y, then z. */
  rotate(x: number, y = 0, z = 0) { return this.transformed(turn(x, y, z)); }
  scale(s: number) { return this.transformed(new THREE.Matrix4().makeScale(s, s, s)); }
  /** A copy with one more named child. */
  with(name: string, child: Child) { return new Model(new Map([...this.children, [name, child]]), this.matrix); }
  get triangles(): number { return [...this.children.values()].reduce((s, c) => s + c.triangles, 0); }

  /**
   * three.js objects: a Group per model, a Mesh per part, named as in the model, with a physically based material
   * from each finish (`materials` can supply your own per finish).
   */
  toObject(materials: (look: Finish, name: string) => THREE.Material = standardMaterial): THREE.Group {
    const group = new THREE.Group();
    group.matrixAutoUpdate = true;
    this.matrix.decompose(group.position, group.quaternion, group.scale);
    for (const [name, child] of this.children) {
      if (child instanceof Model) {
        const sub = child.toObject(materials);
        sub.name = name;
        group.add(sub);
      } else {
        const meshObject = new THREE.Mesh(child.geometry(), materials(child.finish, name));
        meshObject.name = name;
        meshObject.castShadow = meshObject.receiveShadow = true;
        group.add(meshObject);
      }
    }
    return group;
  }
}

/** A model: named parts and models. Names are how a world finds a part to move it (`getObjectByName`). */
export function model(children: Record<string, Child | Form>) {
  const plain = finish.plastic('#bbbbbb', { name: 'plain' });
  return new Model(new Map(Object.entries(children).map(([name, c]) => [name, c instanceof Form ? part(c, plain) : c])));
}

const materialCache = new Map<string, THREE.MeshPhysicalMaterial>();
/** The default material for a finish (shared between parts with the same finish). */
export function standardMaterial(look: Finish): THREE.Material {
  const key = JSON.stringify(look);
  let m = materialCache.get(key);
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({
      name: look.name ?? '',
      color: new THREE.Color(look.color), metalness: look.metal, roughness: look.rough,
      transmission: look.glass ?? 0, ior: look.ior ?? 1.5, thickness: look.glass ? 0.1 : 0,
      clearcoat: look.coat ?? 0, clearcoatRoughness: 0.1,
      emissive: new THREE.Color(look.glow ?? '#000000'), emissiveIntensity: look.strength ?? 0,
      transparent: (look.opacity ?? 1) < 1, opacity: look.opacity ?? 1,
    });
    materialCache.set(key, m);
  }
  return m;
}

export { toGLB } from './glb';
