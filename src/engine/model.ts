// KineLume 3D modeling for <Mesh>: turns shape descriptions into closed meshes on the CPU (no GPU, no browser).
// Plates with holes and bevels, gears, smoothed profiles and tubes come from Kiln (src/kiln), the modeler worlds use.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import Module from 'manifold-3d';
import opentype from 'opentype.js';
import { form } from '../kiln/form';
import type { Form } from '../kiln/form';
import { outline } from '../kiln/outline';
import { ready } from '../kiln/kernel';
import { missingLetters, textLoops } from '../kiln/text';
import type { ShapeSpec } from '../shared/types';
import { atomicWrite } from './fsutil';
import { packageDir } from './paths';
import { contained } from './server';

/** The bundled Latin font that 3D text is cut from. */
const FONT = () => join(packageDir('@fontsource/space-grotesk'), 'files/space-grotesk-latin-700-normal.woff');

type Wasm = Awaited<ReturnType<typeof Module>>;
type Solid = InstanceType<Wasm['Manifold']>;
type Point = [number, number, number];

let loading: Promise<Wasm> | null = null;
const manifold = () => (loading ??= Module().then((wasm) => { wasm.setup(); return wasm; }));

const typefaces = new Map<string, opentype.Font>();
/** A font by the hash of its file, so an edited one is read again. */
function font({ file, name }: FontFile) {
  let face = typefaces.get(name);
  if (!face) {
    const data = readFileSync(file);
    try { face = opentype.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)); } catch (error) {
      throw new Error(`The font ${file} could not be read (${(error as Error).message}). Use a .ttf, .otf or .woff file; .woff2 has to be converted first.`);
    }
    typefaces.set(name, face);
  }
  return face;
}

interface FontFile { file: string; name: string }
/** The font files a shape uses, by the path it names ('' is the bundled one). */
type Fonts = Map<string, FontFile>;
async function fontsOf(spec: ShapeSpec, project: string | undefined, fonts: Fonts = new Map()): Promise<Fonts> {
  if (spec.op === 'boolean') { await fontsOf(spec.a, project, fonts); await fontsOf(spec.b, project, fonts); }
  else if (spec.op === 'transform') await fontsOf(spec.child, project, fonts);
  else if (spec.op === 'text' && !fonts.has(spec.font ?? '')) {
    const file = spec.font ? project ? await contained(project, spec.font.replace(/^\.?[\\/]/, '')) : null : FONT();
    if (!file || !existsSync(file)) throw new Error(`Font not found in the project: ${spec.font}`);
    fonts.set(spec.font ?? '', { file, name: createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16) });
  }
  return fonts;
}

/** 3D text centred on the origin. */
function lettering(spec: Extract<ShapeSpec, { op: 'text' }>, fonts: Fonts): [number, number][][] {
  const face = font(fonts.get(spec.font ?? '')!);
  const missing = missingLetters(face, spec.text);
  if (missing.length === [...new Set([...spec.text].filter((c) => c.trim()))].length) throw new Error(`3D text "${spec.text}" has no drawable glyphs in ${spec.font ?? 'the bundled Latin font'}. Give Text3D a \`font\` that has them (a .ttf, .otf or .woff file of the project).`);
  const loops = textLoops(face, spec.text, { size: spec.size, spacing: spec.spacing });
  if (!loops.length) throw new Error(`3D text "${spec.text}" has nothing to draw.`);
  const all = loops.flat();
  const middle = (k: 0 | 1) => (all.reduce((m, p) => Math.min(m, p[k]), Infinity) + all.reduce((m, p) => Math.max(m, p[k]), -Infinity)) / 2;
  const [cx, cy] = [middle(0), middle(1)];
  return loops.map((loop) => loop.map(([x, y]): [number, number] => [x - cx, y - cy]));
}

/** The mesh library fills counter-clockwise outlines, with holes clockwise; flip a set wound the other way. */
function oriented(contours: [number, number][][]) {
  const area = (c: [number, number][]) =>
    c.reduce((sum, p, i) => { const q = c[(i + 1) % c.length]!; return sum + p[0] * q[1] - q[0] * p[1]; }, 0);
  return contours.reduce((sum, c) => sum + area(c), 0) < 0 ? contours.map((c) => [...c].reverse()) : contours;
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

function solid(wasm: Wasm, spec: ShapeSpec, scope: Scope, fonts: Fonts): Solid {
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
      // Letters of variable fonts are drawn with overlapping strokes; the union takes the inner edges out.
      return spec.bevel ? kiln(outline.fromLoops(k(new CrossSection(oriented(lettering(spec, fonts)))).toPolygons() as [number, number][][]).extrude(spec.depth, { bevel: spec.bevel }))
        : k(k(new CrossSection(oriented(lettering(spec, fonts)))).extrude(spec.depth, 0, 0, [1, 1], true));
    case 'boolean': {
      const a = solid(wasm, spec.a, scope, fonts);
      const b = solid(wasm, spec.b, scope, fonts);
      return k(spec.kind === 'union' ? a.add(b) : spec.kind === 'subtract' ? a.subtract(b) : a.intersect(b));
    }
    case 'transform': {
      let out = solid(wasm, spec.child, scope, fonts);
      if (spec.scale) out = k(out.scale(spec.scale as Point));
      if (spec.rotate) out = k(out.rotate(spec.rotate as Point));
      if (spec.translate) out = k(out.translate(spec.translate as Point));
      return out;
    }
    case 'plane':
      throw new Error('A flat plane has no volume, so it cannot be used in a boolean operation.');
  }
}

export async function buildMesh(spec: ShapeSpec, project?: string, known?: Fonts) {
  const [wasm, fonts] = [await manifold(), known ?? await fontsOf(spec, project)];
  await ready(); // Kiln's own outlines may have to be cut
  const scope = new Scope();
  try {
    const result = solid(wasm, spec, scope, fonts);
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
export async function cachedMesh(spec: ShapeSpec, cache: string, project: string) {
  const fonts = await fontsOf(spec, project);
  const key = createHash('sha256').update(`mesh3:${versions}:${[...fonts.values()].map((f) => f.name).join()}:${JSON.stringify(spec)}`).digest('hex').slice(0, 24);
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
    const built = await buildMesh(spec, project, fonts);
    await mkdir(cache, { recursive: true });
    const header = new Uint32Array([built.positions.length / 3, built.triangles]);
    await atomicWrite(file, Buffer.concat([header, built.positions, built.indices].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))));
    triangles = built.triangles;
  }
  return { key, triangles };
}
