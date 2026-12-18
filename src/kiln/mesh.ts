// Kiln's mesh core, without the geometry kernel: welding, normals with crisp edges, winding and volume. The compositor
// uses it too, for the meshes it is given.
import * as THREE from 'three';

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
 * vertex that bend less than that from it, weighted by their area (so long thin triangles do not streak a flat face).
 * The result is indexed again, sharing vertices wherever position and normal agree.
 */
export function creased(g: THREE.BufferGeometry, degrees: number) {
  const pos = g.getAttribute('position').array;
  const index = g.index!.array;
  const faces = index.length / 3, vertices = pos.length / 3;
  const weighted = new Float64Array(faces * 3), unit = new Float64Array(faces * 3);
  for (let f = 0; f < faces; f++) {
    const a = index[f * 3]! * 3, b = index[f * 3 + 1]! * 3, c = index[f * 3 + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    weighted[f * 3] = nx; weighted[f * 3 + 1] = ny; weighted[f * 3 + 2] = nz;
    unit[f * 3] = nx / len; unit[f * 3 + 1] = ny / len; unit[f * 3 + 2] = nz / len;
  }
  // The faces around each vertex, as one flat list.
  const start = new Uint32Array(vertices + 1);
  for (let i = 0; i < index.length; i++) start[index[i]! + 1]!++;
  for (let v = 0; v < vertices; v++) start[v + 1]! += start[v]!;
  const fill = start.slice(0, vertices), around = new Uint32Array(index.length);
  for (let i = 0; i < index.length; i++) around[fill[index[i]!]!++] = (i / 3) | 0;
  const limit = Math.cos(degrees * DEG) - 1e-6;
  const positions = new Float32Array(faces * 9), normals = new Float32Array(faces * 9);
  for (let f = 0; f < faces; f++) {
    const fx = unit[f * 3]!, fy = unit[f * 3 + 1]!, fz = unit[f * 3 + 2]!;
    for (let k = 0; k < 3; k++) {
      const v = index[f * 3 + k]!, out = (f * 3 + k) * 3;
      let nx = 0, ny = 0, nz = 0;
      for (let j = start[v]!; j < start[v + 1]!; j++) {
        const o = around[j]!;
        if (o === f || (degrees > 0 && fx * unit[o * 3]! + fy * unit[o * 3 + 1]! + fz * unit[o * 3 + 2]! >= limit)) {
          nx += weighted[o * 3]!; ny += weighted[o * 3 + 1]!; nz += weighted[o * 3 + 2]!;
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
