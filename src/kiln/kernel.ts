// The geometry kernel (manifold, WebAssembly): 2D and 3D booleans, hulls, smoothing and surfaces from distance fields.
// Worlds have it loaded before they are built; elsewhere `await ready()` loads it once.
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import * as THREE from 'three';
import { KilnError, sized, weld, whole } from './mesh';

export type { CrossSection, Manifold };

export { KilnError, sized, whole };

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

/** The kernel's own errors in words that say what to change. */
export function told<T>(work: () => T): T {
  try { return work(); } catch (error) {
    const { name, message } = error as Error;
    if (name !== 'ManifoldError') throw error;
    throw new KilnError(/maximum size/i.test(message) ? 'This would have far too many triangles; use fewer segments or a larger length.'
      : /finite|invalid parameters/i.test(message) ? `A size or a place in this form is zero, negative or not a number (the kernel says: ${message}).` : `The geometry kernel could not make this form (${message}).`);
  }
}

/** Runs `work` and gives back the kernel's memory of everything passed to `keep`: WebAssembly has no garbage collector. */
export function scoped<T>(work: (keep: <M extends { delete(): void }>(item: M) => M) => T): T {
  const made: { delete(): void }[] = [];
  try {
    return told(() => work((item) => { made.push(item); return item; }));
  } finally {
    for (const item of made) { try { item.delete(); } catch { /* freed already */ } }
  }
}

/** What holds a solid between operations (see form.ts). */
interface Lodger { body: Manifold | null; geometry: unknown }
const lodgers: { who: WeakRef<Lodger>; body: Manifold }[] = [];
const left = typeof FinalizationRegistry === 'undefined' ? null : new FinalizationRegistry<Manifold>((body) => { const i = lodgers.findIndex((l) => l.body === body); if (i >= 0) { lodgers.splice(i, 1); body.delete(); } });
/** So many solids stay in the kernel at once; a longer program puts the oldest ones back into triangles. */
const ROOM = 600;

/**
 * Lets a solid stay in the kernel for as long as its form is in use. WebAssembly has no garbage collector, so it is freed
 * when JavaScript has dropped the form, or when many others came after it.
 */
export function lodge(who: Lodger, body: Manifold) {
  who.body = body;
  lodgers.push({ who: new WeakRef(who), body });
  left?.register(who, body);
}

/** Makes room again; called when an operation is over, since one may need more solids than there is room for. */
export function tidy() {
  while (lodgers.length > ROOM) {
    const { who: old, body: theirs } = lodgers.shift()!, form = old.deref();
    // Asking for the triangles keeps them.
    if (form) { void form.geometry; form.body = null; }
    theirs.delete();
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
