// What a closed form is beyond its surface: the distance to it from anywhere (so that any form can melt into others), and
// the pieces it breaks into.
import * as THREE from 'three';
import { Form } from './form';
import { fromSolid, kernel, KilnError, scoped, toSolid, whole as count } from './kernel';
import { random } from './noise';
import { Field } from './sdf';
import type { Vec3 } from './outline';

/** Triangles sorted into boxes within boxes, to find the nearest one quickly. */
class Tree {
  private readonly boxes: Float64Array;
  private readonly order: Uint32Array;
  private readonly nodes: { from: number; to: number; left: number; right: number }[] = [];
  constructor(private readonly p: Float32Array, private readonly tris: Uint32Array) {
    const n = tris.length / 3, middles = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) middles[i * 3 + c] = (p[tris[i * 3]! * 3 + c]! + p[tris[i * 3 + 1]! * 3 + c]! + p[tris[i * 3 + 2]! * 3 + c]!) / 3;
    this.order = Uint32Array.from({ length: n }, (_, i) => i);
    const boxes: number[] = [];
    const build = (from: number, to: number): number => {
      const at = this.nodes.length, box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      this.nodes.push({ from, to, left: -1, right: -1 });
      for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) { const v = p[tris[this.order[i]! * 3 + k]! * 3 + c]!; if (v < box[c]!) box[c] = v; if (v > box[c + 3]!) box[c + 3] = v; }
      for (let c = 0; c < 6; c++) boxes[at * 6 + c] = box[c]!;
      if (to - from > 6) {
        const wide = [0, 1, 2].map((c) => box[c + 3]! - box[c]!), axis = wide.indexOf(Math.max(...wide));
        this.order.subarray(from, to).sort((a, b) => middles[a * 3 + axis]! - middles[b * 3 + axis]!);
        const half = (from + to) >> 1;
        this.nodes[at]!.left = build(from, half);
        this.nodes[at]!.right = build(half, to);
      }
      return at;
    };
    build(0, n);
    this.boxes = Float64Array.from(boxes);
  }
  private away(node: number, x: number, y: number, z: number) {
    const b = this.boxes, o = node * 6, dx = Math.max(b[o]! - x, 0, x - b[o + 3]!), dy = Math.max(b[o + 1]! - y, 0, y - b[o + 4]!), dz = Math.max(b[o + 2]! - z, 0, z - b[o + 5]!);
    return dx * dx + dy * dy + dz * dz;
  }
  /** The nearest triangle, the squared distance to it, and the nearest point as weights of its corners. */
  nearest(x: number, y: number, z: number) {
    let best = Infinity, tri = 0, wa = 1, wb = 0, wc = 0;
    const open = [0], { p, tris } = this;
    while (open.length) {
      const at = open.pop()!;
      if (this.away(at, x, y, z) >= best) continue;
      const node = this.nodes[at]!;
      if (node.left >= 0) {
        const [l, r] = [this.away(node.left, x, y, z), this.away(node.right, x, y, z)];
        if (l < r) open.push(node.right, node.left); else open.push(node.left, node.right);
        continue;
      }
      for (let i = node.from; i < node.to; i++) {
        const t = this.order[i]!, a = tris[t * 3]! * 3, b = tris[t * 3 + 1]! * 3, c = tris[t * 3 + 2]! * 3;
        const [ax, ay, az] = [p[a]!, p[a + 1]!, p[a + 2]!], abx = p[b]! - ax, aby = p[b + 1]! - ay, abz = p[b + 2]! - az, acx = p[c]! - ax, acy = p[c + 1]! - ay, acz = p[c + 2]! - az;
        // The nearest point of a triangle (Ericson, Real-Time Collision Detection, 5.1.5).
        const px = x - ax, py = y - ay, pz = z - az, d1 = abx * px + aby * py + abz * pz, d2 = acx * px + acy * py + acz * pz;
        let v = 0, w = 0;
        if (!(d1 <= 0 && d2 <= 0)) {
          const qx = px - abx, qy = py - aby, qz = pz - abz, d3 = abx * qx + aby * qy + abz * qz, d4 = acx * qx + acy * qy + acz * qz;
          if (d3 >= 0 && d4 <= d3) v = 1;
          else {
            const vc = d1 * d4 - d3 * d2;
            if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3);
            else {
              const rx = px - acx, ry = py - acy, rz = pz - acz, d5 = abx * rx + aby * ry + abz * rz, d6 = acx * rx + acy * ry + acz * rz;
              if (d6 >= 0 && d5 <= d6) w = 1;
              else {
                const vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
                if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6);
                else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + (d5 - d6)); v = 1 - w; }
                else { const k = 1 / (va + vb + vc); v = vb * k; w = vc * k; }
              }
            }
          }
        }
        const ox = px - abx * v - acx * w, oy = py - aby * v - acy * w, oz = pz - abz * v - acz * w, d = ox * ox + oy * oy + oz * oz;
        if (d < best) { best = d; tri = t; wb = v; wc = w; wa = 1 - v - w; }
      }
    }
    return { squared: best, tri, wa, wb, wc };
  }
}

/** The distance field of a closed form: to melt it into others, thicken it, or make its triangles even with `.mesh()`. */
export function fieldOf(form: Form): Field {
  const { positions: p, indices: tris } = form.toArrays();
  if (!tris.length) throw new KilnError('An empty form has no distance field.');
  const tree = new Tree(p, tris), n = p.length / 3, faces = new Float32Array(tris.length), points = new Float32Array(n * 3);
  const edges = new Map<number, [number, number, number]>();
  const [a, b, c, u, v] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  // Normals of corners and edges, weighted by angle: with them the sign is right everywhere (Bærentzen and Aanæs, 2005).
  for (let t = 0; t < tris.length; t += 3) {
    a.fromArray(p, tris[t]! * 3); b.fromArray(p, tris[t + 1]! * 3); c.fromArray(p, tris[t + 2]! * 3);
    const face = u.copy(b).sub(a).cross(v.copy(c).sub(a)).normalize().clone();
    face.toArray(faces, t);
    [a, b, c].forEach((corner, k) => {
      const [x, y] = [[b, c, a][k]!, [c, a, b][k]!], angle = u.copy(x).sub(corner).angleTo(v.copy(y).sub(corner)) || 0, i = tris[t + k]! * 3;
      points[i]! += face.x * angle; points[i + 1]! += face.y * angle; points[i + 2]! += face.z * angle;
      const [from, to] = [tris[t + k]!, tris[t + ((k + 1) % 3)]!], key = Math.min(from, to) * n + Math.max(from, to), e = edges.get(key) ?? [0, 0, 0];
      edges.set(key, [e[0] + face.x, e[1] + face.y, e[2] + face.z]);
    });
  }
  const { min, max } = form.bounds;
  return new Field((x, y, z) => {
    const { squared, tri, wa, wb, wc } = tree.nearest(x, y, z), t = tri * 3, e = 1e-9;
    const [i, j, k] = [tris[t]!, tris[t + 1]!, tris[t + 2]!];
    const zeros = (wa <= e ? 1 : 0) + (wb <= e ? 1 : 0) + (wc <= e ? 1 : 0);
    let nx: number, ny: number, nz: number;
    if (zeros === 2) { const q = (wa > e ? i : wb > e ? j : k) * 3; [nx, ny, nz] = [points[q]!, points[q + 1]!, points[q + 2]!]; }
    else if (zeros === 1) { const [f, g] = wa <= e ? [j, k] : wb <= e ? [k, i] : [i, j]; [nx, ny, nz] = edges.get(Math.min(f, g) * n + Math.max(f, g))!; }
    else [nx, ny, nz] = [faces[t]!, faces[t + 1]!, faces[t + 2]!];
    const qx = p[i * 3]! * wa + p[j * 3]! * wb + p[k * 3]! * wc, qy = p[i * 3 + 1]! * wa + p[j * 3 + 1]! * wb + p[k * 3 + 1]! * wc, qz = p[i * 3 + 2]! * wa + p[j * 3 + 2]! * wb + p[k * 3 + 2]! * wc;
    return Math.sqrt(squared) * ((x - qx) * nx + (y - qy) * ny + (z - qz) * nz >= 0 ? 1 : -1);
  }, { min, max });
}

export interface Shard { form: Form; /** The middle of the piece where it was in the whole; `form` lies around the origin. */ at: Vec3; volume: number }
/**
 * Breaks a closed form into pieces that fit together, as glass, stone or ice would: every piece is what lies nearest to
 * one of `pieces` points. They crowd around `focus`, where the blow lands.
 */
export function shattered(form: Form, { pieces = 24, seed = 1, focus, grain = [1, 1, 1] }: { pieces?: number; seed?: number; focus?: Vec3; grain?: Vec3 } = {}): Shard[] {
  kernel('Breaking');
  const { min, max } = form.bounds, rng = random(seed), size = max.map((v, i) => v - min[i]!), whole = Math.hypot(...size);
  const at = Array.from({ length: count('shatter(): pieces', pieces, 1, 2000) }, (): Vec3 => {
    const p = min.map((v, i) => v + size[i]! * rng()) as Vec3;
    if (!focus) return p;
    const pull = rng() ** 0.6;
    return p.map((v, i) => focus[i]! + (v - focus[i]!) * pull) as Vec3;
  });
  // `grain` stretches the pieces: wood splinters along its fibres, slate splits in sheets.
  const g = grain.map((v) => 1 / Math.max(1e-3, v));
  return scoped((keep) => {
    const solid = form.solid(), out: Shard[] = [];
    at.forEach((p, i) => {
      let own = solid;
      const others = at.map((q, j) => ({ q, d: Math.hypot(...q.map((v, k) => (v - p[k]!) * g[k]!)), j })).filter(({ j }) => j !== i).sort((a, b) => a.d - b.d);
      let reach = Infinity;
      for (const { q, d } of others) {
        // Cells further than twice the piece's reach cannot touch it.
        if (d / 2 > reach) break;
        const n = q.map((v, k) => (p[k]! - v) * g[k]! * g[k]!) as Vec3, l = Math.hypot(...n), unit = n.map((v) => v / l) as Vec3;
        own = keep(own.trimByPlane(unit, q.reduce((s, v, k) => s + ((v + p[k]!) / 2) * unit[k]!, 0)));
        if (own.isEmpty()) return;
        const box = own.boundingBox();
        reach = Math.hypot(...[0, 1, 2].map((k) => Math.max(Math.abs(box.min[k]! - p[k]!), Math.abs(box.max[k]! - p[k]!)) * g[k]!));
      }
      if (own.isEmpty() || own.volume() < (whole / 400) ** 3) return;
      const piece = new Form(fromSolid(own)), { min: lo, max: hi } = piece.bounds, middle = lo.map((v, k) => (v + hi[k]!) / 2) as Vec3;
      out.push({ form: piece.move(-middle[0], -middle[1], -middle[2]), at: middle, volume: piece.volume });
    });
    return out;
  });
}
