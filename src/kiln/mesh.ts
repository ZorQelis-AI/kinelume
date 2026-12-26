// Kiln's mesh core, without the geometry kernel: welding, normals with crisp edges, winding and volume. The compositor
// uses it too, for the meshes it is given.
import * as THREE from 'three';

/** Thrown for a model that cannot be built, with what to change. */
export class KilnError extends Error {}

/**
 * A number of pieces, as a whole number. Too few make no shape, and a slip (1e6 sides, a count that is not a number)
 * would freeze the program for minutes instead of saying what is wrong.
 */
export function whole(what: string, value: number, least: number, most = 4096): number {
  if (typeof value !== 'number' || !(value >= least && value <= most)) throw new KilnError(`${what} is ${value}: use a whole number from ${least} to ${most}.`);
  return Math.floor(value);
}
/** Sizes that must be numbers; a shape made of others would silently not be drawn. */
export function sized(what: string, sizes: Record<string, number>) {
  for (const [name, value] of Object.entries(sizes)) if (!Number.isFinite(value)) throw new KilnError(`${what}: ${name} is ${value}, which is not a number it can have.`);
}

const DEG = Math.PI / 180;

/**
 * Joins vertices that round to the same point on a grid `tolerance` wide (and, given normals, that also share a
 * normal), with a hash table rather than string keys (much faster than three.js's mergeVertices on large meshes).
 */
export function weldArrays(position: ArrayLike<number>, index: ArrayLike<number> | null, normal: ArrayLike<number> | null, tolerance: number) {
  const count = position.length / 3;
  const stride = normal ? 6 : 3;
  const size = 2 ** Math.ceil(Math.log2(count * 2 + 16));
  const table = new Int32Array(size).fill(-1);
  const keys = new Float64Array(count * stride);
  const remap = new Uint32Array(count);
  const outPosition = new Float32Array(count * 3), outNormal = normal ? new Float32Array(count * 3) : null;
  const q = new Float64Array(stride);
  const scale = 1 / tolerance, normalScale = 1e4;
  let unique = 0;
  for (let i = 0; i < count; i++) {
    let h = 0x811c9dc5;
    for (let c = 0; c < stride; c++) {
      const v = c < 3 ? Math.round(position[i * 3 + c]! * scale) : Math.round(normal![i * 3 + c - 3]! * normalScale);
      q[c] = v;
      h = Math.imul(h ^ (v | 0) ^ ((v / 4294967296) | 0), 0x01000193);
    }
    let slot = (h ^ (h >>> 15)) & (size - 1);
    let found = -1;
    while (table[slot] !== -1) {
      const u = table[slot]!;
      let same = true;
      for (let c = 0; c < stride; c++) if (keys[u * stride + c] !== q[c]) { same = false; break; }
      if (same) { found = u; break; }
      slot = (slot + 1) & (size - 1);
    }
    if (found < 0) {
      found = unique++;
      table[slot] = found;
      keys.set(q, found * stride);
      for (let c = 0; c < 3; c++) outPosition[found * 3 + c] = position[i * 3 + c]!;
      if (outNormal) for (let c = 0; c < 3; c++) outNormal[found * 3 + c] = normal![i * 3 + c]!;
    }
    remap[i] = found;
  }
  // Triangles that collapse to a line or a point (a cone's tip, a lathe's poles) are dropped.
  const corners = index ? index.length : count;
  const triangles = new Uint32Array(corners);
  let kept = 0;
  for (let i = 0; i < corners; i += 3) {
    const a = remap[index ? index[i]! : i]!, b = remap[index ? index[i + 1]! : i + 1]!, c = remap[index ? index[i + 2]! : i + 2]!;
    if (a === b || b === c || c === a) continue;
    triangles[kept++] = a; triangles[kept++] = b; triangles[kept++] = c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(outPosition.slice(0, unique * 3), 3));
  if (outNormal) g.setAttribute('normal', new THREE.BufferAttribute(outNormal.slice(0, unique * 3), 3));
  g.setIndex(new THREE.BufferAttribute(triangles.slice(0, kept), 1));
  return g;
}

/** Joins vertices at the same place and drops the triangles that collapse (a cone's tip, a lathe's poles). */
export function weld(g: THREE.BufferGeometry, tolerance = 1e-6) {
  return weldArrays(g.getAttribute('position').array, g.index ? g.index.array : null, null, tolerance);
}

/** Turns every triangle over. Changes `g`. */
export function flipWinding(g: THREE.BufferGeometry) {
  if (g.index) {
    const a = g.index.array;
    for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]!; a[i + 1] = a[i + 2]!; a[i + 2] = t; }
    g.index.needsUpdate = true;
  } else {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 3) {
      for (let c = 0; c < 3; c++) { const t = p.array[(i + 1) * 3 + c]!; p.array[(i + 1) * 3 + c] = p.array[(i + 2) * 3 + c]!; p.array[(i + 2) * 3 + c] = t; }
    }
    p.needsUpdate = true;
  }
}

/** Six times the volume enclosed (positive when the triangles face outwards). */
export function signedVolume(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position').array;
  const index = g.index ? g.index.array : null;
  const n = index ? index.length : p.length / 3;
  let v = 0;
  for (let i = 0; i < n; i += 3) {
    const a = (index ? index[i]! : i) * 3, b = (index ? index[i + 1]! : i + 1) * 3, c = (index ? index[i + 2]! : i + 2) * 3;
    v += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
  }
  return v;
}

/**
 * Normals that keep edges sharper than `degrees` crisp: each corner of a triangle averages the triangles around its
 * vertex that bend less than that from it. A triangle counts for the area of the whole flat face it is part of, so a
 * large face next to a narrow bevel stays flat, however thin the triangles it was cut into. The result is indexed
 * again, sharing vertices wherever position and normal agree.
 */
export function creased(g: THREE.BufferGeometry, degrees: number) {
  const pos = g.getAttribute('position').array;
  const index = g.index!.array;
  const faces = index.length / 3, vertices = pos.length / 3;
  const unit = new Float64Array(faces * 3), area = new Float64Array(faces);
  for (let f = 0; f < faces; f++) {
    const a = index[f * 3]! * 3, b = index[f * 3 + 1]! * 3, c = index[f * 3 + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    area[f] = len;
    unit[f * 3] = nx / len; unit[f * 3 + 1] = ny / len; unit[f * 3 + 2] = nz / len;
  }
  // The faces around each vertex, as one flat list.
  const start = new Uint32Array(vertices + 1);
  for (let i = 0; i < index.length; i++) start[index[i]! + 1]!++;
  for (let v = 0; v < vertices; v++) start[v + 1]! += start[v]!;
  const fill = start.slice(0, vertices), around = new Uint32Array(index.length);
  for (let i = 0; i < index.length; i++) around[fill[index[i]!]!++] = (i / 3) | 0;
  // Triangles of one flat face: those that share a corner and face the same way.
  const group = Uint32Array.from({ length: faces }, (_, i) => i);
  const root = (f: number) => { while (group[f] !== f) f = group[f] = group[group[f]!]!; return f; };
  for (let v = 0; v < vertices; v++) {
    for (let i = start[v]! + 1; i < start[v + 1]!; i++) {
      const a = around[i]! * 3;
      for (let j = start[v]!; j < i; j++) {
        const b = around[j]! * 3;
        if (unit[a]! * unit[b]! + unit[a + 1]! * unit[b + 1]! + unit[a + 2]! * unit[b + 2]! < 1 - 1e-6) continue;
        const [p, q] = [root(a / 3), root(b / 3)];
        if (p !== q) { group[p] = q; area[q] = area[q]! + area[p]!; }
        break;
      }
    }
  }
  const limit = Math.cos(degrees * DEG) - 1e-6;
  const weight = Float64Array.from(area, (_, f) => area[root(f)]!);
  const positions = new Float32Array(faces * 9), normals = new Float32Array(faces * 9);
  for (let f = 0; f < faces; f++) {
    const fx = unit[f * 3]!, fy = unit[f * 3 + 1]!, fz = unit[f * 3 + 2]!;
    for (let k = 0; k < 3; k++) {
      const v = index[f * 3 + k]!, out = (f * 3 + k) * 3;
      let nx = 0, ny = 0, nz = 0;
      for (let j = start[v]!; j < start[v + 1]!; j++) {
        const o = around[j]!;
        if (o === f || (degrees > 0 && fx * unit[o * 3]! + fy * unit[o * 3 + 1]! + fz * unit[o * 3 + 2]! >= limit)) {
          const w = weight[o]!;
          nx += unit[o * 3]! * w; ny += unit[o * 3 + 1]! * w; nz += unit[o * 3 + 2]! * w;
        }
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      positions[out] = pos[v * 3]!; positions[out + 1] = pos[v * 3 + 1]!; positions[out + 2] = pos[v * 3 + 2]!;
      normals[out] = nx / len; normals[out + 1] = ny / len; normals[out + 2] = nz / len;
    }
  }
  return weldArrays(positions, null, normals, 1e-6);
}

/**
 * Normals for any mesh: edges sharper than `crease` degrees stay crisp, gentler ones are shaded smoothly, each face
 * weighted by its area. Returns a new indexed geometry (positions and normals) that shares vertices where it can.
 */
export function normals(geometry: THREE.BufferGeometry, crease = 30) {
  const welded = weld(geometry);
  if (crease >= 180) { welded.computeVertexNormals(); return welded; }
  return creased(welded, Math.max(0, crease));
}

/** How a picture is laid on a surface (see `PartOptions.uv`). */
export interface Unwrap {
  map: 'box' | 'plane' | 'cylinder' | 'sphere';
  /** The axis a plane is seen along, or a cylinder or sphere turns about. */
  axis?: 'x' | 'y' | 'z';
  /** Model units per repeat of the picture, for `box`. */
  size?: number;
}

/**
 * Adds texture coordinates to a geometry with normals. Vertices on a seam (where a box turns a corner, or a cylinder
 * comes round to its start) are doubled, so no triangle runs the picture backwards across it.
 */
export function unwrap(geometry: THREE.BufferGeometry, { map, axis = map === 'plane' ? 'z' : 'y', size = 1 }: Unwrap) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const p = g.getAttribute('position').array;
  const uv = new Float32Array((p.length / 3) * 2);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const lo = min.toArray(), span = max.clone().sub(min).toArray().map((v) => v || 1);
  // The two directions of the picture for an axis: right and up, as seen looking at the model along it.
  const ACROSS = { x: [2, 1, -1], y: [0, 2, 1], z: [0, 1, 1] } as const;
  const a = 'xyz'.indexOf(axis);
  const [r, u, side] = ACROSS[axis];
  const middle = min.clone().add(max).multiplyScalar(0.5).toArray();
  for (let t = 0; t < p.length; t += 9) {
    const at = (k: number, c: number) => p[t + k * 3 + c]!;
    if (map === 'box') {
      const e1 = [0, 1, 2].map((c) => at(1, c) - at(0, c)), e2 = [0, 1, 2].map((c) => at(2, c) - at(0, c));
      const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const f = Math.abs(n[0]!) > Math.abs(n[1]!) ? (Math.abs(n[0]!) > Math.abs(n[2]!) ? 0 : 2) : Math.abs(n[1]!) > Math.abs(n[2]!) ? 1 : 2;
      const [right, up, way] = ACROSS[(['x', 'y', 'z'] as const)[f]!];
      for (let k = 0; k < 3; k++) {
        uv[((t / 3) + k) * 2] = (at(k, right) * way * Math.sign(n[f]!)) / size;
        uv[((t / 3) + k) * 2 + 1] = (at(k, up) * (f === 1 ? -Math.sign(n[1]!) : 1)) / size;
      }
    } else if (map === 'plane') {
      for (let k = 0; k < 3; k++) {
        const x = (at(k, r) - lo[r]!) / span[r]!;
        uv[((t / 3) + k) * 2] = side > 0 ? x : 1 - x;
        uv[((t / 3) + k) * 2 + 1] = (at(k, u) - lo[u]!) / span[u]!;
      }
    } else {
      const turn = [0, 1, 2].map((k) => Math.atan2(at(k, r) - middle[r]!, (at(k, u) - middle[u]!) * (axis === 'y' ? 1 : -1)) / (2 * Math.PI) + 0.5);
      // A corner on the axis has no direction of its own: it takes its neighbours'.
      const off = [0, 1, 2].map((k) => Math.hypot(at(k, r) - middle[r]!, at(k, u) - middle[u]!) > 1e-6 * (span[r]! + span[u]!));
      const high = Math.max(...turn.filter((_, k) => off[k]));
      for (let k = 0; k < 3; k++) if (off[k] && high - turn[k]! > 0.5) turn[k]!++;
      const known = turn.filter((_, k) => off[k]);
      for (let k = 0; k < 3; k++) {
        const x = off[k] ? turn[k]! : known.reduce((s, v) => s + v, 0) / Math.max(1, known.length);
        const h = at(k, a) - middle[a]!;
        uv[((t / 3) + k) * 2] = x;
        uv[((t / 3) + k) * 2 + 1] = map === 'cylinder' ? (at(k, a) - lo[a]!) / span[a]! : Math.asin(Math.max(-1, Math.min(1, h / (Math.hypot(at(k, r) - middle[r]!, h, at(k, u) - middle[u]!) || 1)))) / Math.PI + 0.5;
      }
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
