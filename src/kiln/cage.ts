// Cages: modelling with faces, as in a modelling program. A cage is a coarse body of polygons; its faces are picked,
// pulled out, inset, cut, moved and creased, and `smooth()` turns it into a curved surface that follows it (Catmull and
// Clark's subdivision, with sharp and half-sharp edges). `bevel()` rounds the edges of any flat-sided body.
import * as THREE from 'three';
import { Form, type Axis } from './form';
import { KilnError, sized, whole } from './kernel';
import { weld } from './mesh';
import type { Vec3 } from './outline';

const DEG = Math.PI / 180;
const AXIS = { x: 0, y: 1, z: 2 } as const;
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mean = (points: Vec3[]): Vec3 => { const s: Vec3 = [0, 0, 0]; for (const p of points) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; } return [s[0] / points.length, s[1] / points.length, s[2] / points.length]; };
/** The normal of a polygon that need not be flat (Newell). */
function normalOf(points: Vec3[]): Vec3 {
  const n: Vec3 = [0, 0, 0];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]);
  });
  return unit(n);
}
const edgeKey = (a: number, b: number) => (a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a);

/** What a picking function is told about a face. */
export interface Face { index: number; center: Vec3; normal: Vec3; corners: Vec3[]; area: number; tag: string }
/** Which faces: a tag, a direction they look ('+y' is up), all, the ones just made ('new'), or a test of your own. */
export type Pick = 'all' | 'new' | `${'+' | '-'}${Axis}` | (string & {}) | ((face: Face) => boolean);

interface Data { points: Vec3[]; faces: number[][]; tags: string[]; creases: Map<number, number>; fresh: Set<number> }

export class Cage {
  /** @internal */
  constructor(readonly data: Data) {}
  private copy(): Data {
    const { points, faces, tags, creases, fresh } = this.data;
    return { points: points.map((p) => [...p] as Vec3), faces: faces.map((f) => [...f]), tags: [...tags], creases: new Map(creases), fresh: new Set(fresh) };
  }
  private look(index: number, data = this.data): Face {
    const corners = data.faces[index]!.map((v) => data.points[v]!);
    let area = 0;
    for (let i = 1; i < corners.length - 1; i++) area += length(cross(sub(corners[i]!, corners[0]!), sub(corners[i + 1]!, corners[0]!))) / 2;
    return { index, corners, center: mean(corners), normal: normalOf(corners), area, tag: data.tags[index]! };
  }
  /** The numbers of the faces that a pick means. */
  private picked(pick: Pick): number[] {
    const { faces, tags, fresh } = this.data, all = faces.map((_, i) => i);
    if (typeof pick === 'function') return all.filter((i) => pick(this.look(i)));
    if (pick === 'all') return all;
    if (pick === 'new') return all.filter((i) => fresh.has(i));
    const facing = /^([+-])([xyz])$/.exec(pick);
    const found = facing ? all.filter((i) => this.look(i).normal[AXIS[facing[2] as Axis]] * (facing[1] === '+' ? 1 : -1) > 0.7) : all.filter((i) => tags[i] === pick);
    if (!found.length) throw new KilnError(`This cage has no faces "${pick}". Tags: ${[...new Set(tags.filter(Boolean))].join(', ') || 'none'}; or use '+y', 'new', 'all' or a test.`);
    return found;
  }

  /** The faces, to measure or to choose from. */
  get faces(): Face[] { return this.data.faces.map((_, i) => this.look(i)); }
  /** Names faces, to find them again. */
  tag(pick: Pick, name: string): Cage { const d = this.copy(); for (const i of this.picked(pick)) d.tags[i] = name; return new Cage(d); }

  /**
   * Pulls faces out (or pushes them in) along their normals. Neighbouring faces move as one block, unless `each`. The end
   * may be made smaller (`scale`), turned about the normal (`turn`, degrees) or pulled somewhere else (`towards`). The
   * ends are 'new' afterwards, for the next step.
   */
  extrude(pick: Pick, distance: number, { scale = 1, turn = 0, towards, each = false, tag }: { scale?: number; turn?: number; towards?: Vec3; each?: boolean; tag?: string } = {}): Cage {
    const chosen = this.picked(pick), d = this.copy();
    d.fresh.clear();
    for (const block of each ? chosen.map((i) => [i]) : this.blocks(chosen)) {
      const inside = new Set(block), seen = block.map((i) => this.look(i));
      const middle = mean(seen.map((f) => f.center)), away = unit(seen.reduce<Vec3>((n, f) => add(n, f.normal, f.area), [0, 0, 0]));
      const normals = new Map<number, Vec3>();
      for (const f of seen) for (const v of d.faces[f.index]!) normals.set(v, add(normals.get(v) ?? [0, 0, 0], f.normal));
      // The rim of the block: edges with a chosen face on one side only.
      const rim = this.rim(block);
      const moved = new Map<number, number>();
      const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...away), turn * DEG);
      for (const [v, n] of normals) {
        const along = towards ?? (seen.length > 1 ? unit(n) : away), p = d.points[v]!;
        // Around a corner a point goes further, so that every wall moves by the whole distance.
        const far = towards || seen.length === 1 ? 1 : 1 / Math.max(0.35, Math.min(...seen.filter((f) => d.faces[f.index]!.includes(v)).map((f) => dot(unit(n), f.normal))));
        let to = add(p, along, distance * (towards ? 1 : far));
        if (scale !== 1 || turn) {
          const base = add(middle, away, distance), off = new THREE.Vector3(...sub(to, base)).applyQuaternion(spin);
          const up = off.dot(new THREE.Vector3(...away));
          off.addScaledVector(new THREE.Vector3(...away), -up).multiplyScalar(scale).addScaledVector(new THREE.Vector3(...away), up);
          to = add(base, off.toArray() as Vec3);
        }
        d.points.push(to);
        moved.set(v, d.points.length - 1);
      }
      for (const i of inside) { d.faces[i] = d.faces[i]!.map((v) => moved.get(v)!); d.fresh.add(i); if (tag) d.tags[i] = tag; }
      for (const [a, b] of rim) { d.faces.push([a, b, moved.get(b)!, moved.get(a)!]); d.tags.push(''); }
      // A crease along the rim goes with the block.
      for (const [a, b] of rim) { const c = d.creases.get(edgeKey(a, b)); if (c) d.creases.set(edgeKey(moved.get(a)!, moved.get(b)!), c); }
    }
    return new Cage(d).tidy();
  }
  /** Draws a smaller face inside each face (or each block of faces), `amount` from its edge. */
  inset(pick: Pick, amount: number, { each = true, tag }: { each?: boolean; tag?: string } = {}): Cage {
    const d = this.copy();
    d.fresh.clear();
    for (const block of each ? this.picked(pick).map((i) => [i]) : this.blocks(this.picked(pick))) {
      const rim = this.rim(block), next = new Map(rim), before = new Map(rim.map(([a, b]) => [b, a]));
      const normals = new Map<number, Vec3>();
      for (const i of block) for (const v of d.faces[i]!) normals.set(v, add(normals.get(v) ?? [0, 0, 0], this.look(i).normal));
      const moved = new Map<number, number>();
      for (const [v] of rim) {
        const p = d.points[v]!, n = unit(normals.get(v)!), u = unit(sub(p, d.points[before.get(v)!]!)), w = unit(sub(d.points[next.get(v)!]!, p));
        const one = unit(cross(n, u)), two = unit(cross(n, w)), half = unit(add(one, two));
        d.points.push(add(p, half, amount / Math.max(0.25, dot(half, one))));
        moved.set(v, d.points.length - 1);
      }
      for (const i of block) { d.faces[i] = d.faces[i]!.map((v) => moved.get(v) ?? v); d.fresh.add(i); if (tag) d.tags[i] = tag; }
      for (const [a, b] of rim) { d.faces.push([a, b, moved.get(b)!, moved.get(a)!]); d.tags.push(''); }
    }
    return new Cage(d).tidy();
  }
  /** Takes faces away: an opening. */
  remove(pick: Pick): Cage {
    const gone = new Set(this.picked(pick)), d = this.copy();
    d.faces = d.faces.filter((_, i) => !gone.has(i));
    d.tags = d.tags.filter((_, i) => !gone.has(i));
    d.fresh.clear();
    return new Cage(d).tidy();
  }
  /** Joins two openings or two faces of the same number of corners by a tunnel; the faces go. */
  bridge(from: Pick, to: Pick): Cage {
    const [a, b] = [this.picked(from), this.picked(to)];
    if (a.length !== 1 || b.length !== 1) throw new KilnError('bridge() joins one face to one other face.');
    const one = this.data.faces[a[0]!]!, two = [...this.data.faces[b[0]!]!].reverse();
    if (one.length !== two.length) throw new KilnError(`bridge() needs faces with the same number of corners, not ${one.length} and ${two.length}.`);
    const { points } = this.data;
    let best = 0, least = Infinity;
    for (let k = 0; k < two.length; k++) { const sum = one.reduce((s, v, i) => s + length(sub(points[v]!, points[two[(i + k) % two.length]!]!)), 0); if (sum < least) { least = sum; best = k; } }
    const d = this.copy();
    d.fresh.clear();
    one.forEach((v, i) => { const j = (i + 1) % one.length; d.faces.push([v, one[j]!, two[(j + best) % two.length]!, two[(i + best) % two.length]!]); d.tags.push(''); d.fresh.add(d.faces.length - 1); });
    const gone = new Set([a[0], b[0]]);
    const keep = d.faces.map((_, i) => i).filter((i) => !gone.has(i));
    d.fresh = new Set([...d.fresh].map((i) => keep.indexOf(i)));
    d.tags = keep.map((i) => d.tags[i]!);
    d.faces = keep.map((i) => d.faces[i]!);
    return new Cage(d).tidy();
  }
  /** Cuts every face that a plane across `axis` passes through: new edges to pull on, like a loop cut. Several at once with a list. */
  slice(axis: Axis, at: number | number[]): Cage {
    if (Array.isArray(at)) return at.reduce<Cage>((c, one) => c.slice(axis, one), this);
    const d = this.copy(), k = AXIS[axis], cut = new Map<number, number>();
    const side = (v: number) => { const off = d.points[v]![k] - at; return Math.abs(off) < 1e-9 ? 0 : Math.sign(off); };
    const between = (a: number, b: number) => {
      const key = edgeKey(a, b);
      let v = cut.get(key);
      if (v === undefined) {
        const [p, q] = [d.points[a]!, d.points[b]!];
        d.points.push(mix(p, q, (at - p[k]) / (q[k] - p[k])));
        cut.set(key, (v = d.points.length - 1));
        const crease = d.creases.get(key);
        if (crease) { d.creases.set(edgeKey(a, v), crease); d.creases.set(edgeKey(v, b), crease); }
      }
      return v;
    };
    const faces: number[][] = [], tags: string[] = [];
    d.faces.forEach((face, i) => {
      const [low, high]: [number[], number[]] = [[], []];
      face.forEach((v, j) => {
        const w = face[(j + 1) % face.length]!, s = side(v), t = side(w);
        if (s <= 0) low.push(v);
        if (s >= 0) high.push(v);
        if (s * t < 0) { const m = between(v, w); low.push(m); high.push(m); }
      });
      const whole = !face.some((v) => side(v) < 0) || !face.some((v) => side(v) > 0);
      for (const part of whole ? [face] : [low, high]) { faces.push(part); tags.push(d.tags[i]!); }
    });
    return new Cage({ ...d, faces, tags, fresh: new Set() }).tidy();
  }
  /** Moves the corners of faces; or, with a function, any point: `move((p) => ...)` returns where it goes. */
  move(pick: Pick | ((p: Vec3) => Vec3), by?: Vec3): Cage {
    const d = this.copy();
    if (!by) { d.points = d.points.map((p) => (pick as (p: Vec3) => Vec3)(p) ?? p); return new Cage(d); }
    for (const v of this.corners(pick as Pick)) d.points[v] = add(d.points[v]!, by);
    return new Cage(d);
  }
  /** Scales faces about their common middle (one number, or one per axis). */
  scale(pick: Pick, size: number | Vec3): Cage {
    const d = this.copy(), corners = this.corners(pick), middle = mean(corners.map((v) => d.points[v]!)), s = typeof size === 'number' ? [size, size, size] : size;
    for (const v of corners) d.points[v] = d.points[v]!.map((p, k) => middle[k]! + (p - middle[k]!) * s[k]!) as Vec3;
    return new Cage(d);
  }
  /** Turns faces about their common middle: degrees about x, then y, then z. */
  rotate(pick: Pick, x: number, y = 0, z = 0): Cage {
    const d = this.copy(), corners = this.corners(pick), middle = mean(corners.map((v) => d.points[v]!));
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, 'ZYX')), p = new THREE.Vector3();
    for (const v of corners) d.points[v] = add(middle, p.set(...sub(d.points[v]!, middle)).applyMatrix4(m).toArray() as Vec3);
    return new Cage(d);
  }
  /**
   * Keeps edges sharp when the cage is smoothed: 0 is round, 1 a soft edge, 2 or 3 a firm one, 10 always sharp. Of faces it
   * takes the rim (`rim: true`, default) or every edge.
   */
  crease(pick: Pick, sharpness = 10, { rim = true }: { rim?: boolean } = {}): Cage {
    const d = this.copy(), chosen = this.picked(pick);
    const edges = rim ? this.rim(chosen) : chosen.flatMap((i) => d.faces[i]!.map((v, j): [number, number] => [v, d.faces[i]![(j + 1) % d.faces[i]!.length]!]));
    for (const [a, b] of edges) d.creases.set(edgeKey(a, b), sharpness);
    return new Cage(d);
  }
  /** Creases every edge that bends more than `angle` degrees. */
  creaseAbove(angle: number, sharpness = 10): Cage {
    const d = this.copy();
    for (const [key, sides] of this.edges()) if (sides.length === 2 && dot(this.look(sides[0]!).normal, this.look(sides[1]!).normal) < Math.cos(angle * DEG)) d.creases.set(key, sharpness);
    return new Cage(d);
  }
  /** Adds the mirror image and joins the two along the plane: model one side, get both. Faces that lie in the plane go. */
  mirror(axis: Axis, tolerance = 1e-4): Cage {
    const k = AXIS[axis], d = this.copy();
    for (const p of d.points) if (Math.abs(p[k]) < tolerance) p[k] = 0;
    const keep = d.faces.map((_, i) => i).filter((i) => !d.faces[i]!.every((v) => d.points[v]![k] === 0));
    const faces = keep.map((i) => d.faces[i]!), tags = keep.map((i) => d.tags[i]!);
    const other = d.points.map((p, v) => { if (p[k] === 0) return v; const q = [...p] as Vec3; q[k] = -q[k]; d.points.push(q); return d.points.length - 1; });
    for (const [key, sharp] of [...d.creases]) d.creases.set(edgeKey(other[Math.floor(key / 2 ** 26)]!, other[key % 2 ** 26]!), sharp);
    return new Cage({ ...d, faces: [...faces, ...faces.map((f) => f.map((v) => other[v]!).reverse())], tags: [...tags, ...tags], fresh: new Set() }).tidy();
  }
  /** Both cages as one (nothing is joined; see `bridge`). */
  merge(other: Cage): Cage {
    const d = this.copy(), n = d.points.length, m = d.faces.length;
    d.points.push(...other.data.points.map((p) => [...p] as Vec3));
    d.faces.push(...other.data.faces.map((f) => f.map((v) => v + n)));
    d.tags.push(...other.data.tags);
    for (const [key, sharp] of other.data.creases) d.creases.set(edgeKey(Math.floor(key / 2 ** 26) + n, (key % 2 ** 26) + n), sharp);
    d.fresh = new Set([...other.data.fresh].map((i) => i + m));
    return new Cage(d);
  }

  /**
   * The curved surface the cage describes. Every level makes four faces of one; 2 is right for most things, 3 for a close
   * look. Edges are round unless creased; the rim of an opening stays a smooth line.
   */
  smooth(levels = 2): Form {
    let d: Data = this.data;
    levels = whole('smooth(): levels', levels, 0, 12);
    const count = d.faces.length * 4 ** levels;
    if (count > 1.5e6) throw new KilnError(`smooth(${levels}) would make ${Math.round(count / 1e6)} million faces; use fewer levels.`);
    for (let i = 0; i < levels; i++) d = subdivided(d);
    return new Cage(d).form();
  }
  /** The cage itself as a form, flat sides and all. */
  form(): Form {
    const { points, faces } = this.data, tris: number[] = [];
    for (const f of faces) tris.push(...triangles(f, points));
    return fromArrays(points, tris);
  }

  private corners(pick: Pick) { return [...new Set(this.picked(pick).flatMap((i) => this.data.faces[i]!))]; }
  private edges() {
    const edges = new Map<number, number[]>();
    this.data.faces.forEach((f, i) => f.forEach((v, j) => { const key = edgeKey(v, f[(j + 1) % f.length]!); const list = edges.get(key); if (list) list.push(i); else edges.set(key, [i]); }));
    return edges;
  }
  /** The outer edges of some faces, each running the way its face does. */
  private rim(block: number[]): [number, number][] {
    const seen = new Map<number, [number, number] | null>();
    for (const i of block) { const f = this.data.faces[i]!; f.forEach((v, j) => { const w = f[(j + 1) % f.length]!, key = edgeKey(v, w); seen.set(key, seen.has(key) ? null : [v, w]); }); }
    return [...seen.values()].filter((e): e is [number, number] => e !== null);
  }
  /** Chosen faces that touch along edges, block by block. */
  private blocks(chosen: number[]): number[][] {
    const open = new Set(chosen), edges = this.edges(), out: number[][] = [];
    for (const start of chosen) {
      if (!open.delete(start)) continue;
      const block = [start];
      for (let i = 0; i < block.length; i++) { const f = this.data.faces[block[i]!]!; f.forEach((v, j) => { for (const n of edges.get(edgeKey(v, f[(j + 1) % f.length]!))!) if (open.delete(n)) block.push(n); }); }
      out.push(block);
    }
    return out;
  }
  /** Drops points that nothing uses and faces that have collapsed. */
  private tidy(): Cage {
    const { points, faces, tags, creases, fresh } = this.data, used = new Map<number, number>(), out: Vec3[] = [];
    const at = (v: number) => { let n = used.get(v); if (n === undefined) { used.set(v, (n = out.length)); out.push(points[v]!); } return n; };
    const kept = faces.map((f, i) => ({ f: f.filter((v, j) => v !== f[(j + 1) % f.length]), i })).filter(({ f }) => f.length > 2);
    const next = kept.map(({ f }) => f.map(at));
    const sharp = new Map<number, number>();
    for (const [key, s] of creases) { const [a, b] = [used.get(Math.floor(key / 2 ** 26)), used.get(key % 2 ** 26)]; if (a !== undefined && b !== undefined) sharp.set(edgeKey(a, b), s); }
    return new Cage({ points: out, faces: next, tags: kept.map(({ i }) => tags[i]!), creases: sharp, fresh: new Set(kept.flatMap(({ i }, n) => (fresh.has(i) ? [n] : []))) });
  }
}

/** Triangles of a polygon, which may be concave. */
function triangles(face: number[], points: Vec3[]): number[] {
  if (face.length === 3) return face;
  const p = face.map((v) => points[v]!);
  if (face.length === 4) {
    // The shorter diagonal, unless the corner between makes the polygon concave.
    const n = normalOf(p), bends = p.map((q, i) => dot(cross(sub(q, p[(i + 3) % 4]!), sub(p[(i + 1) % 4]!, q)), n) >= -1e-12);
    const first = !bends[1] || !bends[3] ? false : !bends[0] || !bends[2] ? true : length(sub(p[0]!, p[2]!)) <= length(sub(p[1]!, p[3]!));
    return first ? [face[0]!, face[1]!, face[2]!, face[0]!, face[2]!, face[3]!] : [face[1]!, face[2]!, face[3]!, face[1]!, face[3]!, face[0]!];
  }
  const n = normalOf(p), side = unit(sub(p[1]!, p[0]!)), up = cross(n, side);
  const flat = p.map((q) => new THREE.Vector2(dot(q, side), dot(q, up)));
  return THREE.ShapeUtils.triangulateShape(flat, []).flat().map((i) => face[i]!);
}
function fromArrays(points: Vec3[], tris: number[]): Form {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  g.setIndex(new THREE.Uint32BufferAttribute(tris, 1));
  return new Form(g);
}

/** One step of Catmull and Clark's subdivision, with creases after DeRose, Kass and Truong (1998). */
function subdivided({ points, faces, tags, creases }: Data): Data {
  const out: Vec3[] = [], sharp = new Map<number, number>();
  const centers = faces.map((f) => mean(f.map((v) => points[v]!)));
  interface Edge { a: number; b: number; faces: number[]; sharp: number; at: number }
  const edges = new Map<number, Edge>(), around = points.map(() => ({ faces: [] as number[], edges: [] as Edge[] }));
  faces.forEach((f, i) => f.forEach((v, j) => {
    const w = f[(j + 1) % f.length]!, key = edgeKey(v, w);
    let e = edges.get(key);
    if (!e) { edges.set(key, (e = { a: v, b: w, faces: [], sharp: creases.get(key) ?? 0, at: 0 })); around[v]!.edges.push(e); around[w]!.edges.push(e); }
    e.faces.push(i);
    around[v]!.faces.push(i);
  }));
  for (const e of edges.values()) if (e.faces.length !== 2) e.sharp = Infinity;
  // Points first: their numbers stay as they were.
  points.forEach((p, v) => {
    const { faces: near, edges: spokes } = around[v]!;
    if (!spokes.length) { out.push(p); return; }
    const hard = spokes.filter((e) => e.sharp > 0), n = near.length;
    const smooth = (): Vec3 => {
      const f = mean(near.map((i) => centers[i]!)), r = mean(spokes.map((e) => mix(points[e.a]!, points[e.b]!, 0.5)));
      return [0, 1, 2].map((k) => (f[k]! + 2 * r[k]! + (n - 3) * p[k]!) / n) as Vec3;
    };
    if (hard.length < 2) { out.push(smooth()); return; }
    const firm = hard.length > 2 ? p : add(add([p[0] * 0.75, p[1] * 0.75, p[2] * 0.75], points[hard[0]!.a === v ? hard[0]!.b : hard[0]!.a]!, 0.125), points[hard[1]!.a === v ? hard[1]!.b : hard[1]!.a]!, 0.125);
    const s = Math.min(1, hard.reduce((sum, e) => sum + Math.min(e.sharp, 1), 0) / hard.length);
    out.push(s >= 1 ? firm : mix(smooth(), firm, s));
  });
  for (const e of edges.values()) {
    const middle = mix(points[e.a]!, points[e.b]!, 0.5);
    const round = e.faces.length === 2 ? mix(middle, mix(centers[e.faces[0]!]!, centers[e.faces[1]!]!, 0.5), 0.5) : middle;
    e.at = out.length;
    out.push(e.sharp >= 1 ? middle : mix(round, middle, e.sharp));
    if (e.sharp > 1 && e.sharp !== Infinity) { sharp.set(edgeKey(e.a, e.at), e.sharp - 1); sharp.set(edgeKey(e.at, e.b), e.sharp - 1); }
  }
  const next: number[][] = [], names: string[] = [];
  faces.forEach((f, i) => {
    const middle = out.length;
    out.push(centers[i]!);
    f.forEach((v, j) => {
      const after = edges.get(edgeKey(v, f[(j + 1) % f.length]!))!.at, before = edges.get(edgeKey(f[(j + f.length - 1) % f.length]!, v))!.at;
      next.push([v, after, middle, before]);
      names.push(tags[i]!);
    });
  });
  return { points: out, faces: next, tags: names, creases: sharp, fresh: new Set() };
}

const made = (points: Vec3[], faces: number[][], tags = faces.map(() => '')): Cage => new Cage({ points, faces, tags, creases: new Map(), fresh: new Set() });

/** Starts of a cage. */
export const cage = {
  /** A block, centred; `cells` divides its sides, for more to pull on. */
  box(w: number, h: number, d: number, { cells = [1, 1, 1] as Vec3 | number }: { cells?: Vec3 | number } = {}): Cage {
    sized('cage.box', { w, h, d });
    const n = (Array.isArray(cells) ? cells : [cells, cells, cells]).map((c) => whole('cage.box: cells', c, 1, 256)), size = [w, h, d], points: Vec3[] = [], faces: number[][] = [], known = new Map<string, number>();
    const at = (i: number, j: number, k: number) => {
      const key = `${i},${j},${k}`;
      let v = known.get(key);
      if (v === undefined) { known.set(key, (v = points.length)); points.push([i, j, k].map((c, a) => (c / n[a]! - 0.5) * size[a]!) as Vec3); }
      return v;
    };
    for (let a = 0; a < 3; a++) {
      const [u, v] = [(a + 1) % 3, (a + 2) % 3];
      for (const end of [0, n[a]!]) for (let i = 0; i < n[u]!; i++) for (let j = 0; j < n[v]!; j++) {
        const corner = (di: number, dj: number) => { const c = [0, 0, 0]; c[a] = end; c[u] = i + di; c[v] = j + dj; return at(c[0]!, c[1]!, c[2]!); };
        const f = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
        faces.push(end ? f : f.reverse());
      }
    }
    return made(points, faces);
  },
  /** An upright prism of `sides`, divided into `rings` along its height. */
  cylinder(r: number, h: number, { sides: around = 8, rings: along = 1, top = r }: { sides?: number; rings?: number; top?: number } = {}): Cage {
    sized('cage.cylinder', { r, h, top });
    const sides = whole('cage.cylinder: sides', around, 3, 1024), rings = whole('cage.cylinder: rings', along, 1, 1024);
    const points: Vec3[] = [], faces: number[][] = [];
    for (let i = 0; i <= rings; i++) for (let k = 0; k < sides; k++) { const a = (2 * Math.PI * k) / sides, s = r + (top - r) * (i / rings); points.push([Math.sin(a) * s, (i / rings - 0.5) * h, Math.cos(a) * s]); }
    for (let i = 0; i < rings; i++) for (let k = 0; k < sides; k++) { const n = (k + 1) % sides; faces.push([i * sides + k, i * sides + n, (i + 1) * sides + n, (i + 1) * sides + k]); }
    faces.push(Array.from({ length: sides }, (_, k) => sides - 1 - k), Array.from({ length: sides }, (_, k) => rings * sides + k));
    return made(points, faces, [...Array(rings * sides).fill(''), 'bottom', 'top']);
  },
  /** A flat sheet on y = 0, facing up. */
  sheet(w: number, d: number, { cells = [1, 1] as [number, number] }: { cells?: [number, number] } = {}): Cage {
    sized('cage.sheet', { w, d });
    const [n, m] = cells.map((c) => whole('cage.sheet: cells', c, 1, 1024)) as [number, number], points: Vec3[] = [], faces: number[][] = [];
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) points.push([(i / n - 0.5) * w, 0, (j / m - 0.5) * d]);
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; faces.push([a, a + n + 1, a + n + 2, a + 1]); }
    return made(points, faces);
  },
  /** Your own points and faces (corners counter-clockwise, seen from outside). */
  from(points: Vec3[], faces: number[][], tags?: string[]): Cage {
    for (const f of faces) for (const v of f) if (!points[v]) throw new KilnError(`A face names point ${v}, but there are ${points.length}.`);
    return made(points.map((p) => [...p] as Vec3), faces.map((f) => [...f]), tags);
  },
  /** A flat-sided form as a cage: triangles that lie in one plane become one face. */
  of(form: Form): Cage { const { points, loops } = polygons(form); return made(points, loops.map((l) => l[0]!)); },
};

/** The flat faces of a form: for each its loops of points, the outer one first. */
function polygons(form: Form) {
  const g = weld(form.geometry, 1e-5), p = g.getAttribute('position').array, index = g.index!.array, count = index.length / 3;
  const points = Array.from({ length: p.length / 3 }, (_, i): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!]);
  const normals = Array.from({ length: count }, (_, f) => normalOf([0, 1, 2].map((k) => points[index[f * 3 + k]!]!)));
  const beside = new Map<number, number[]>();
  for (let f = 0; f < count; f++) for (let k = 0; k < 3; k++) { const key = edgeKey(index[f * 3 + k]!, index[f * 3 + ((k + 1) % 3)]!); const list = beside.get(key); if (list) list.push(f); else beside.set(key, [f]); }
  const group = new Int32Array(count).fill(-1);
  let groups = 0;
  for (let f = 0; f < count; f++) {
    if (group[f]! >= 0) continue;
    const open = [f];
    group[f] = groups;
    while (open.length) {
      const at = open.pop()!;
      for (let k = 0; k < 3; k++) for (const n of beside.get(edgeKey(index[at * 3 + k]!, index[at * 3 + ((k + 1) % 3)]!))!) if (group[n]! < 0 && dot(normals[n]!, normals[f]!) > 1 - 1e-6) { group[n] = groups; open.push(n); }
    }
    groups++;
  }
  const loops: number[][][] = [], facing: Vec3[] = [];
  const next = Array.from({ length: groups }, () => new Map<number, number[]>());
  for (let f = 0; f < count; f++) for (let k = 0; k < 3; k++) {
    const a = index[f * 3 + k]!, b = index[f * 3 + ((k + 1) % 3)]!, sides = beside.get(edgeKey(a, b))!;
    if (sides.length === 2 && group[sides[0]!] === group[sides[1]!]) continue;
    const from = next[group[f]!]!, list = from.get(a);
    if (list) list.push(b); else from.set(a, [b]);
  }
  next.forEach((from, i) => {
    const own: number[][] = [], n = normals[group.indexOf(i)]!;
    for (const start of from.keys()) while (from.get(start)?.length) {
      const loop = [start];
      for (let at = from.get(start)!.pop()!; at !== start; ) {
        loop.push(at);
        const ways = from.get(at);
        if (!ways?.length) break;
        // Where two loops touch in a point, turn as sharply as possible, so that they stay two.
        const back = sub(points[loop[loop.length - 2]!]!, points[at]!);
        const angle = (v: number) => { const d = sub(points[v]!, points[at]!); return Math.atan2(dot(cross(back, d), n), dot(back, d)); };
        ways.sort((x, y) => angle(y) - angle(x));
        at = ways.pop()!;
      }
      // Points in the middle of a straight side say nothing.
      own.push(loop);
    }
    const area = (l: number[]) => Math.abs(l.reduce((s, v, j) => s + dot(cross(points[v]!, points[l[(j + 1) % l.length]!]!), n), 0));
    own.sort((a, b) => area(b) - area(a));
    loops.push(own);
    facing.push(n);
  });
  return { points, loops, normals: facing };
}

/** Which edges: those of the top or the bottom, those that stand upright, or your own choice from the two ends of an edge. */
export type Edges = 'top' | 'bottom' | 'upright' | ((from: Vec3, to: Vec3) => boolean);
export interface BevelOptions {
  /** Edges that bend more than this are bevelled (degrees, default 25). */
  angle?: number;
  /** Steps across a bevel: 1 is a chamfer (default 2). */
  segments?: number;
  /** Only these edges; without it, all of them. */
  only?: Edges;
}
function chooser(only: Edges | undefined, form: Form): (a: Vec3, b: Vec3) => boolean {
  if (!only) return () => true;
  // An edge is the same whichever end it is looked at from.
  if (typeof only === 'function') return (a, b) => only(a, b) || only(b, a);
  const { min, max } = form.bounds, near = 1e-4 * Math.hypot(...max.map((v, i) => v - min[i]!));
  if (only === 'upright') return (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]) < near;
  const level = only === 'top' ? max[1] : min[1];
  return (a, b) => Math.abs(a[1] - level) < near && Math.abs(b[1] - level) < near;
}

/**
 * Rounds the edges of a flat-sided body where it bends more than `angle` degrees: a strip `width` wide (measured on each
 * side of the edge) in `segments` steps, and a small patch at every corner. Inner edges are filled in the same way.
 */
export function beveled(form: Form, width: number, { angle = 25, segments = 2, only }: BevelOptions = {}): Form {
  if (!(width > 0)) return form;
  segments = whole('bevel(): segments', segments, 1, 64);
  const { points, loops, normals } = polygons(form);
  interface Corner { face: number; loop: number; i: number; v: number; at: Vec3 }
  /** Which corner of a face an edge starts at, by "from > to" as the face runs. */
  const starts = new Map<string, Corner>(), corners: Corner[][] = loops.map(() => []);
  loops.forEach((own, face) => own.forEach((loop, l) => loop.forEach((v, i) => {
    const c: Corner = { face, loop: l, i, v, at: points[v]! };
    corners[face]!.push(c);
    starts.set(`${v}>${loop[(i + 1) % loop.length]}`, c);
  })));
  const nextOf = (c: Corner) => { const l = loops[c.face]![c.loop]!; return l[(c.i + 1) % l.length]!; };
  const beforeOf = (c: Corner) => { const l = loops[c.face]![c.loop]!; return l[(c.i + l.length - 1) % l.length]!; };
  const limit = Math.cos(angle * DEG);
  const chosen = chooser(only, form);
  const bends = (a: number, b: number) => { const [x, y] = [starts.get(`${a}>${b}`), starts.get(`${b}>${a}`)]; return !!x && !!y && dot(normals[x.face]!, normals[y.face]!) < limit && chosen(points[a]!, points[b]!); };
  // How wide an edge can be: never more than a little under half of the shortest side it would eat into.
  let shortest = Infinity;
  for (const c of corners.flat()) { const n = nextOf(c); if (bends(beforeOf(c), c.v) || bends(n, nextOf(starts.get(`${c.v}>${n}`)!))) shortest = Math.min(shortest, length(sub(points[n]!, points[c.v]!))); }
  const w = Math.min(width, shortest * 0.45);
  for (const c of corners.flat()) {
    const n = normals[c.face]!, p = points[c.v]!, a = beforeOf(c), b = nextOf(c);
    const into = unit(sub(p, points[a]!)), out = unit(sub(points[b]!, p)), [one, two] = [bends(a, c.v), bends(c.v, b)];
    const inA = unit(cross(n, into)), inB = unit(cross(n, out)), sin = dot(cross(into, out), n);
    if (one && two) {
      // Where the two moved sides meet.
      const half = add(inA, inB), l = dot(half, inA);
      c.at = Math.abs(l) < 0.05 ? add(p, inA, w) : add(p, half, w / l);
    } else if (one) c.at = add(p, out, w / Math.max(0.3, Math.abs(sin)));
    else if (two) c.at = add(p, into, -w / Math.max(0.3, Math.abs(sin)));
  }
  const verts: Vec3[] = [], tris: number[] = [];
  const put = (p: Vec3) => { verts.push(p); return verts.length - 1; };
  loops.forEach((own, face) => {
    const n = normals[face]!, side = unit(sub(points[own[0]![1]!]!, points[own[0]![0]!]!)), up = cross(n, side);
    const rings = own.map((_, l) => corners[face]!.filter((c) => c.loop === l));
    const flat = rings.map((r) => r.map((c) => new THREE.Vector2(dot(c.at, side), dot(c.at, up)))), at = rings.flat().map((c) => put(c.at));
    for (const t of THREE.ShapeUtils.triangulateShape(flat[0]!, flat.slice(1))) tris.push(at[t[0]!]!, at[t[1]!]!, at[t[2]!]!);
  });
  /** The arc across an edge at one of its ends, from one face to the other. */
  const arc = (from: Vec3, to: Vec3, edge: Vec3): Vec3[] => (length(sub(from, to)) < 1e-7 ? Array.from({ length: segments + 1 }, () => from) : Array.from({ length: segments + 1 }, (_, k) => {
    const t = k / segments;
    // Between the two faces the curve leans towards the old edge: a quarter circle for a right angle.
    const h = 0.828 * t * (1 - t) * 2;
    return add(mix(from, to, t), sub(edge, mix(from, to, 0.5)), h * 0.72 * (segments > 1 ? 1 : 0));
  }));
  const spokes = new Map<number, { from: Corner; to: Corner; points: Vec3[] }[]>();
  for (const c of corners.flat()) {
    const other = starts.get(`${nextOf(c)}>${c.v}`);
    if (!other || c.v > other.v) continue;
    const end = corners[c.face]!.find((x) => x.loop === c.loop && x.i === (c.i + 1) % loops[c.face]![c.loop]!.length)!, back = corners[other.face]!.find((x) => x.loop === other.loop && x.i === (other.i + 1) % loops[other.face]![other.loop]!.length)!;
    // At this end the edge runs between corner `c` and the corner after `other`.
    const near = arc(back.at, c.at, points[c.v]!), far = arc(other.at, end.at, points[other.v]!);
    if (length(sub(c.at, back.at)) + length(sub(end.at, other.at)) > 1e-7) {
      const [m, n] = [near.map(put), far.map(put)];
      for (let k = 0; k < segments; k++) tris.push(m[k]!, n[k]!, n[k + 1]!, m[k]!, n[k + 1]!, m[k + 1]!);
    }
    const note = (v: number, spoke: { from: Corner; to: Corner; points: Vec3[] }) => { const list = spokes.get(v); if (list) list.push(spoke); else spokes.set(v, [spoke]); };
    note(c.v, { from: back, to: c, points: near });
    note(other.v, { from: end, to: other, points: [...far].reverse() });
  }
  // Around every old corner the strips leave a hole, which is closed by a patch that bulges like they do.
  for (const [v, list] of spokes) {
    const left = [...list];
    while (left.length) {
      const ring = [left.pop()!];
      for (;;) { const last = ring[ring.length - 1]!, i = left.findIndex((s) => s.from === last.to); if (i < 0) break; ring.push(left.splice(i, 1)[0]!); }
      const rim = ring.flatMap((s) => s.points.slice(0, -1)).filter((p, i, all) => length(sub(p, all[(i + 1) % all.length]!)) > 1e-7);
      // Where the edge just goes on, the strips meet and there is no hole.
      const spread = rim.reduce<Vec3>((n, p, i) => add(n, cross(p, rim[(i + 1) % rim.length]!)), [0, 0, 0]);
      if (rim.length < 3 || length(spread) < 1e-4 * w * w) continue;
      const middle = mean(rim), towards = sub(points[v]!, middle);
      const top = add(middle, towards, ring.length > 2 && segments > 1 ? 0.3 : 0), at = rim.map(put), center = put(top);
      at.forEach((a, i) => tris.push(center, a, at[(i + 1) % at.length]!));
    }
  }
  const g = weld(fromArrays(verts, tris).geometry, 1e-6), out = new Form(g);
  return out.volume < 0 ? out.flip() : out;
}
