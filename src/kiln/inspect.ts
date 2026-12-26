// Looks a model over: what it is made of, and what will go wrong with it.
import * as THREE from 'three';
import { weld } from './mesh';
import { asModel, Part, Repeat, type Child, type Finish, type Modelled } from './model';
import { Held, Rig } from './rig';
import type { ModelReport, PartReport } from '../shared/types';
import type { Vec3 } from './outline';

export type { ModelReport, PartReport };

/** Counts edges by how their faces meet. */
export function edgesOf(geometry: THREE.BufferGeometry) {
  // What the kernel made is closed as it is; joining points that lie very near each other could only spoil it.
  const own = geometry.index ? meetings(geometry) : null;
  return own && !own.open && !own.tangled ? own : meetings(weld(geometry, 1e-5));
}
function meetings(g: THREE.BufferGeometry) {
  const index = g.index!.array, count = g.getAttribute('position').count;
  const seen = new Map<number, [there: number, back: number]>();
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = index[i + k]!, b = index[i + ((k + 1) % 3)]!;
      const key = Math.min(a, b) * count + Math.max(a, b);
      const edge = seen.get(key) ?? [0, 0];
      edge[a < b ? 0 : 1]++;
      seen.set(key, edge);
    }
  }
  let open = 0, tangled = 0;
  for (const [there, back] of seen.values()) {
    if (there === 1 && back === 1) continue;
    if (there + back === 1) open++; else tangled++;
  }
  return { open, tangled };
}

const describe = (f: Finish) => f.name ?? `${f.glow ? 'glow' : f.glass ? 'glass' : f.metal > 0.5 ? 'metal' : f.coat ? 'enamel' : f.rough > 0.7 ? 'matte' : 'plastic'} ${f.glow ?? f.color}`;

export function inspect(thing: Modelled): ModelReport {
  const parts: PartReport[] = [];
  const problems: ModelReport['problems'] = [];
  const box = new THREE.Box3();
  const visit = (child: Child, path: string, places: THREE.Matrix4[]) => {
    if (child instanceof Rig) return;
    if (child instanceof Held) return visit(child.child, path, places);
    if (child instanceof Repeat) return visit(child.child, path, places.flatMap((m) => child.places.map((p) => m.clone().multiply(p))));
    if (!(child instanceof Part)) {
      for (const [name, c] of child.children) visit(c, path ? `${path}/${name}` : name, places.map((m) => m.clone().multiply(child.matrix)));
      return;
    }
    const { form } = child;
    const own = new THREE.Box3().setFromBufferAttribute(form.geometry.getAttribute('position') as THREE.BufferAttribute);
    // One bad point must not take the measure of the whole model along.
    const sound = !own.isEmpty() && [...own.min.toArray(), ...own.max.toArray()].every(Number.isFinite);
    if (sound) for (const m of places) box.union(own.clone().applyMatrix4(m));
    const { open, tangled } = edgesOf(form.geometry);
    const closed = open === 0 && tangled === 0;
    const { volume } = form;
    const problem = (message: string, fix: string) => problems.push({ part: path, message, fix });
    if (!form.triangles) problem('It has no triangles.', 'Check the size of what is cut away from it.');
    else if (!sound) problem('Some of its points are not numbers.', 'Look for a division by zero or a square root of a negative number in the code that makes it.');
    else if (closed && volume < 0) problem('It is inside out: its faces point inwards, so it looks hollow and dark.', 'Call .flip() on it, or turn the order of its points round.');
    else if (open && !child.finish.double && !child.finish.glass) problem(`It is an open surface (${open} edges with nothing behind them), which cannot be seen from behind.`, 'Give it a thickness with .thicken(t), close it, or set `double: true` on its finish.');
    if (tangled) problem(`${tangled} edges join more than two faces, or neighbours that face opposite ways: shading and booleans go wrong there.`, 'Join overlapping pieces with .add(...) instead of .merge(...), and check hand-made triangles.');
    if (child.finish.maps && !child.uv) problem('It has pictures on it but no texture coordinates.', "Add { uv: 'box' } (or 'plane', 'cylinder', 'sphere') to its part.");
    parts.push({
      name: path || 'part', triangles: form.triangles, copies: places.length, closed, openEdges: open, tangledEdges: tangled, volume: closed ? volume : null,
      size: (sound ? own.getSize(new THREE.Vector3()).toArray() : [0, 0, 0]) as Vec3, finish: describe(child.finish),
    });
  };
  const root = asModel(thing);
  visit(root, '', [new THREE.Matrix4()]);
  if (box.isEmpty()) box.set(new THREE.Vector3(), new THREE.Vector3());
  return { triangles: root.triangles, parts, min: box.min.toArray() as Vec3, max: box.max.toArray() as Vec3, size: box.getSize(new THREE.Vector3()).toArray() as Vec3, problems };
}
