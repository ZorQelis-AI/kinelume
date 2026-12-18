// KineLume 3D modeling for <Mesh>: turns shape descriptions into closed meshes on the CPU (no GPU, no browser).
// Plates with holes and bevels, gears, smoothed profiles and tubes come from Kiln (src/kiln), the modeler worlds use.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import Module from 'manifold-3d';
import opentype from 'opentype.js';
import { form, outline, type Form } from '../kiln/index';
import type { ShapeSpec } from '../shared/types';
import { atomicWrite } from './fsutil';
import { packageDir } from './paths';

/** The bundled Latin font that 3D text is cut from. */
const FONT = () => join(packageDir('@fontsource/space-grotesk'), 'files/space-grotesk-latin-700-normal.woff');

type Wasm = Awaited<ReturnType<typeof Module>>;
type Solid = InstanceType<Wasm['Manifold']>;
type Point = [number, number, number];

let loading: Promise<Wasm> | null = null;
const manifold = () => (loading ??= Module().then((wasm) => { wasm.setup(); return wasm; }));

let typeface: opentype.Font | null = null;
function font() {
  if (!typeface) {
    const file = readFileSync(FONT());
    typeface = opentype.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  }
  return typeface;
}

/** The mesh library fills counter-clockwise outlines, with holes clockwise; flip a set wound the other way. */
function oriented(contours: [number, number][][]) {
  const area = (c: [number, number][]) =>
    c.reduce((sum, p, i) => { const q = c[(i + 1) % c.length]!; return sum + p[0] * q[1] - q[0] * p[1]; }, 0);
  return contours.reduce((sum, c) => sum + area(c), 0) < 0 ? contours.map((c) => [...c].reverse()) : contours;
}

/** Outlines of a line of text, curves flattened, y pointing up, centred on the origin. */
function outlines(text: string, size: number): [number, number][][] {
  const contours: [number, number][][] = [];
  let contour: [number, number][] = [];
  let x = 0, y = 0;
  const close = () => { if (contour.length > 2) contours.push(contour); contour = []; };
  for (const c of font().getPath(text, 0, 0, size).commands) {
    if (c.type === 'M') { close(); contour.push([c.x, -c.y]); }
    else if (c.type === 'L') contour.push([c.x, -c.y]);
    else if (c.type === 'Q' || c.type === 'C') {
      for (let i = 1; i <= 10; i++) {
        const t = i / 10;
        const u = 1 - t;
        const at = c.type === 'Q'
          ? [u * u * x + 2 * u * t * c.x1 + t * t * c.x, u * u * y + 2 * u * t * c.y1 + t * t * c.y]
          : [u ** 3 * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x, u ** 3 * y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y];
        contour.push([at[0]!, -at[1]!]);
      }
    } else close();
    if (c.type !== 'Z') { x = c.x; y = c.y; }
  }
  close();
  if (!contours.length) throw new Error(`3D text "${text}" has no drawable glyphs in the bundled Latin font.`);
  const all = contours.flat();
  const cx = (Math.min(...all.map((p) => p[0])) + Math.max(...all.map((p) => p[0]))) / 2;
  const cy = (Math.min(...all.map((p) => p[1])) + Math.max(...all.map((p) => p[1]))) / 2;
  // Drop repeated points, which would make degenerate edges.
  return contours.map((c) => c.filter((p, i) => {
    const q = c[(i + c.length - 1) % c.length]!;
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > size * 1e-4;
  }).map((p): [number, number] => [p[0] - cx, p[1] - cy]));
}

/** A slab with rounded corners (radius) and softened front and back edges (bevel). */
function roundedSlab(w: number, h: number, d: number, radius: number, bevel: number): Point[] {
  const R = Math.min(radius, w / 2, h / 2);
  const b = Math.min(bevel, R, d / 2);
  const points: Point[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    for (let i = 0; i <= 16; i++) {
      for (let j = 0; j <= 6; j++) {
        const a = (i / 16) * (Math.PI / 2);
        const e = (j / 6) * (Math.PI / 2);
        const rho = R - b + b * Math.cos(e);
        points.push([sx * (w / 2 - R + rho * Math.cos(a)), sy * (h / 2 - R + rho * Math.sin(a)), sz * (d / 2 - b + b * Math.sin(e))]);
      }
    }
  }
  return points;
}

/** Everything built while making one shape, so its memory in the WebAssembly heap can be given back. */
class Scope {
  private made: { delete(): void }[] = [];
  keep<T extends { delete(): void }>(item: T): T {
    this.made.push(item);
    return item;
  }
  release() {
    for (const item of this.made.splice(0)) {
      try { item.delete(); } catch { /* already freed */ }
    }
  }
}

function solid(wasm: Wasm, spec: ShapeSpec, scope: Scope): Solid {
  const { Manifold, CrossSection } = wasm;
  const k = scope.keep.bind(scope);
  const kiln = (f: Form) => {
    const { positions, indices } = f.toArrays();
    return k(new Manifold(new wasm.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices })));
  };
  switch (spec.op) {
    case 'box':
      return spec.radius > 0
        ? k(Manifold.hull(roundedSlab(...spec.size, spec.radius, spec.bevel)))
        : k(Manifold.cube(spec.size, true));
    case 'cylinder': {
      const { radius: r, height: h } = spec;
      const round = Math.min(spec.round, r, h / 2);
      if (round <= 0) return k(k(Manifold.cylinder(h, r, r, 96, true)).rotate([-90, 0, 0]));
      const arc = (cy: number, from: number) => Array.from({ length: 9 }, (_, i): [number, number] => {
        const a = from + (i / 8) * (Math.PI / 2);
        return [r - round + round * Math.cos(a), cy + round * Math.sin(a)];
      });
      const profile: [number, number][] = [[0, -h / 2], ...arc(-h / 2 + round, -Math.PI / 2), ...arc(h / 2 - round, 0), [0, h / 2]];
      return k(k(k(new CrossSection(oriented([profile]))).revolve(96)).rotate([-90, 0, 0]));
    }
    case 'sphere':
      return k(Manifold.sphere(spec.radius, 96));
    case 'torus':
      return k(k(k(CrossSection.circle(spec.tube, 48)).translate([spec.radius, 0])).revolve(144));
    case 'extrude':
      if (spec.holes?.length || spec.bevel) {
        return kiln(outline.polygon(spec.points).hole(...(spec.holes ?? []).map(outline.polygon)).extrude(spec.depth, { bevel: spec.bevel ?? 0 }));
      }
      return k(k(new CrossSection(oriented([spec.points]))).extrude(spec.depth, 0, 0, [1, 1], true));
    case 'revolve':
      if (spec.smooth) return kiln(form.lathe(spec.profile, { segments: 96, smooth: spec.smooth, closed: true }));
      return k(k(k(new CrossSection(oriented([spec.profile]))).revolve(96)).rotate([-90, 0, 0]));
    case 'gear': {
      const gear = outline.gear({ teeth: spec.teeth, module: spec.module });
      return kiln((spec.bore > 0 ? gear.hole(outline.circle(spec.bore, { segments: 48 })) : gear).extrude(spec.depth, { bevel: spec.bevel }));
    }
    case 'tube':
      return kiln(form.tube(spec.points, spec.radius, { sides: spec.sides }));
    case 'text':
      return k(k(new CrossSection(oriented(outlines(spec.text, spec.size)))).extrude(spec.depth, 0, 0, [1, 1], true));
    case 'boolean': {
      const a = solid(wasm, spec.a, scope);
      const b = solid(wasm, spec.b, scope);
      return k(spec.kind === 'union' ? a.add(b) : spec.kind === 'subtract' ? a.subtract(b) : a.intersect(b));
    }
    case 'transform': {
      let out = solid(wasm, spec.child, scope);
      if (spec.scale) out = k(out.scale(spec.scale as Point));
      if (spec.rotate) out = k(out.rotate(spec.rotate as Point));
      if (spec.translate) out = k(out.translate(spec.translate as Point));
      return out;
    }
    case 'plane':
      throw new Error('A flat plane has no volume, so it cannot be used in a boolean operation.');
  }
}

export async function buildMesh(spec: ShapeSpec) {
  const wasm = await manifold();
  const scope = new Scope();
  try {
    const result = solid(wasm, spec, scope);
    if (result.isEmpty()) throw new Error(`The "${spec.op}" shape is empty. Check its size or boolean order.`);
    const mesh = result.getMesh();
    const stride = mesh.numProp;
    const vertices = mesh.vertProperties.length / stride;
    const positions = new Float32Array(vertices * 3);
    for (let i = 0; i < vertices; i++) positions.set(mesh.vertProperties.subarray(i * stride, i * stride + 3), i * 3);
    return { positions, indices: Uint32Array.from(mesh.triVerts), triangles: mesh.triVerts.length / 3, volume: result.volume() };
  } finally {
    scope.release();
  }
}

const versions = (() => {
  const read = (file: string) => (existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12) : '');
  return `${read(join(packageDir('manifold-3d'), 'package.json'))}:${read(FONT())}`;
})();

/** Builds a mesh once and stores it by the hash of its description, library versions and font. */
export async function cachedMesh(spec: ShapeSpec, cache: string) {
  const key = createHash('sha256').update(`mesh2:${versions}:${JSON.stringify(spec)}`).digest('hex').slice(0, 24);
  const file = join(cache, `${key}.mesh`);
  const valid = () => {
    if (!existsSync(file)) return null;
    const data = readFileSync(file);
    if (data.length < 8) return null;
    const vertices = data.readUInt32LE(0);
    const triangles = data.readUInt32LE(4);
    return data.length === 8 + vertices * 12 + triangles * 12 ? triangles : null;
  };
  let triangles = valid();
  if (triangles === null) {
    const built = await buildMesh(spec);
    await mkdir(cache, { recursive: true });
    const header = new Uint32Array([built.positions.length / 3, built.triangles]);
    await atomicWrite(file, Buffer.concat([header, built.positions, built.indices].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))));
    triangles = built.triangles;
  }
  return { key, triangles };
}
