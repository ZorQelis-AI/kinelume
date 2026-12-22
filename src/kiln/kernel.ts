// The geometry kernel (manifold, WebAssembly): 2D and 3D booleans, hulls, smoothing and surfaces from distance fields.
// Worlds have it loaded before they are built; elsewhere `await ready()` loads it once.
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import * as THREE from 'three';
import { weld } from './mesh';

export type { CrossSection, Manifold };

/** Thrown for a model that cannot be built, with what to change. */
export class KilnError extends Error {}

let api: ManifoldToplevel | null = null;
let loading: Promise<ManifoldToplevel> | null = null;

/** Loads the kernel (about 600 KB of WebAssembly). Worlds do this themselves; call it once in scripts and tests. */
export async function ready(): Promise<void> {
  loading ??= (async () => {
    const { default: Module } = await import('manifold-3d');
    const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
    const wasm = await Module(inBrowser ? { locateFile: () => '/npm/manifold-3d/manifold.wasm' } : undefined);
    wasm.setup();
    return wasm;
  })();
  api = await loading;
}

// The compositor runs these before it builds a world (see compositor/scene3d.ts); every bundled world has a kernel of its own.
if (typeof window !== 'undefined') ((window as any).__klKernels ??= new Set<() => Promise<void>>()).add(ready);

/** The kernel, or an error that names what needs it. */
export function kernel(what: string): ManifoldToplevel {
  if (!api) throw new KilnError(`${what} need the geometry kernel: call \`await ready()\` (from kinelume/kiln) once before.`);
  return api;
}
export const loaded = () => api !== null;

/** Runs `work` and gives back the kernel's memory of everything passed to `keep`: WebAssembly has no garbage collector. */
export function scoped<T>(work: (keep: <M extends { delete(): void }>(item: M) => M) => T): T {
  const made: { delete(): void }[] = [];
  try {
    return work((item) => { made.push(item); return item; });
  } finally {
    for (const item of made) { try { item.delete(); } catch { /* freed already */ } }
  }
}

/** A geometry as a solid of the kernel; throws the kernel's own error when it is not closed. */
export function toSolid(geometry: THREE.BufferGeometry): Manifold {
  const { Manifold: Solid, Mesh } = kernel('Solids');
  const g = weld(geometry, 1e-5);
  return new Solid(new Mesh({ numProp: 3, vertProperties: new Float32Array(g.getAttribute('position').array), triVerts: new Uint32Array(g.index!.array) }));
}

export function fromSolid(solid: Manifold): THREE.BufferGeometry {
  const { vertProperties, triVerts, numProp } = solid.getMesh();
  const count = vertProperties.length / numProp;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) positions[i * 3 + c] = vertProperties[i * numProp + c]!;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(triVerts), 1));
  return g;
}
