// Kiln as a tool of its own: cuts that wait for each other, bevels on chosen edges, files for other programs, and the
// package used from a plain Node program and from `kinelume model --trust`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32, inflateRawSync } from 'node:zlib';
import { finish, form, inspect, KilnError, model, part, ready, repeat, to3MF, toFile, toOBJ, toPLY, toSTL } from '../src/kiln';
import { edgesOf } from '../src/kiln/inspect';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), folder = mkdtempSync(join(tmpdir(), 'kinelume-kiln-files-'));
before(() => ready());
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const near = (a: number, b: number, by = 1e-3) => assert.ok(Math.abs(a - b) <= by * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const hole = (x: number, z: number) => form.cylinder(0.2, 2, { segments: 32 }).move(x, 0, z);
/** What a hole with 32 sides takes out of a plate of thickness 1. */
const HOLE = 16 * 0.2 ** 2 * Math.sin(Math.PI / 16);

test('cuts one after another give what cuts at once give, and take about as long', () => {
  const at = Array.from({ length: 40 }, (_, i) => [-5.5 + 1.2 * (i % 10), -3 + 2 * Math.floor(i / 10)] as const);
  const run = (make: () => InstanceType<typeof import('../src/kiln').Form>) => { const t = performance.now(), f = make(), triangles = f.triangles; return { f, triangles, ms: performance.now() - t }; };
  run(() => form.box(1, 1, 1).subtract(hole(0, 0))); // warm
  const once = run(() => form.box(12, 1, 8).subtract(...at.map((p) => hole(...p)))), chain = run(() => at.reduce((f, p) => f.subtract(hole(...p)), form.box(12, 1, 8)));
  for (const { f } of [once, chain]) { near(f.volume, 96 - 40 * HOLE); assert.deepEqual(edgesOf(f.geometry), { open: 0, tangled: 0 }); }
  assert.equal(chain.triangles, once.triangles); assert.ok(chain.ms < once.ms * 4 + 40, `one by one ${chain.ms.toFixed(0)} ms, at once ${once.ms.toFixed(0)} ms`);
});

test('a form that waits is used, moved, joined and cut again like any other', () => {
  const plate = form.box(4, 1, 4), one = plate.subtract(hole(1, 0)), two = one.subtract(hole(-1, 0));
  // `one` is what it was, though `two` was made from it.
  near(one.volume, 16 - HOLE); near(two.volume, 16 - 2 * HOLE); near(plate.volume, 16);
  near(two.add(form.cylinder(0.2, 1, { segments: 32 }).move(1, 0, 0)).volume, 16 - HOLE, 1e-2);
  near(two.move(3, 0, 0).rotate(0, 30, 0).scale(2).volume, 8 * (16 - 2 * HOLE));
  near(two.mirror('x').volume, 16 - 2 * HOLE); assert.ok(two.mirror('x').volume > 0, 'a mirrored form still faces outwards');
  near(two.intersect(form.box(2, 1, 4).move(1, 0, 0)).volume, 8 - HOLE); assert.equal(two.subtract(two).triangles, 0);
  assert.deepEqual(two.move(1, 2, 3).move(-1, -2, -3).bounds.max.map((v) => Math.round(v * 1e5) / 1e5), [2, 0.5, 2]);
  // What is not closed is refused where it is given, not where the result is used.
  const open = form.lathe([[1, 0], [1, 1]]);
  assert.throws(() => plate.subtract(hole(0, 0), open), (e) => e instanceof KilnError && /Form 3 of a boolean/.test(e.message)); assert.throws(() => one.subtract(open), /Form 2 of a boolean/);
});

test('more solids than the kernel has room for go in and out of it without a loss', () => {
  const small = form.box(0.5, 1, 0.5), many = Array.from({ length: 700 }, (_, i) => small.move((i % 40) * 1, 0, Math.floor(i / 40)).subtract(form.box(0.1, 2, 0.1).move((i % 40) * 1, 0, Math.floor(i / 40))));
  for (const f of many) assert.ok(f.triangles > 12);
  near(many[0]!.volume, 0.25 - 0.01); near(form.box(60, 1, 60).subtract(...many).volume, 3600 - 700 * 0.24 + edge(many));
  /** What of the row of tools lies outside the plate. */
  function edge(all: typeof many) { return all.reduce((sum, f) => { const { min, max } = f.bounds; const inside = Math.max(0, Math.min(30, max[0]) - Math.max(-30, min[0])) / 0.5; return sum + (inside < 1 ? 0.24 * (1 - inside) : 0); }, 0); }
});

test('a thread is a closed rod with the volume of its profile, and a nut fits over a bolt', () => {
  const pitch = 0.2, depth = pitch * 0.5413, rod = form.thread(1, 2, { pitch, lead: false, segments: 96 });
  // Mean of r squared over one turn: flat, flank, flat, flank.
  const root = 1 - depth, flank = (1 + root + root * root) / 3, square = 0.25 * root * root + 0.625 * flank + 0.125;
  near(rod.volume, 2 * square * 48 * Math.sin(Math.PI / 48), 2e-3); assert.deepEqual(edgesOf(rod.geometry), { open: 0, tangled: 0 });
  assert.deepEqual([rod.bounds.min[1], rod.bounds.max[1]].map((v) => Math.round(v * 1e5) / 1e5), [-1, 1]);
  near(rod.volume, form.thread(1, 2, { pitch, lead: false, left: true, segments: 96 }).volume); assert.ok(form.thread(1, 2, { pitch }).volume < rod.volume);
  const bolt = form.thread(0.5, 2, { pitch: 0.12 }).add(form.cylinder(0.9, 0.4, { segments: 6 }).move(0, 1.2, 0)), nut = form.cylinder(0.9, 0.5, { segments: 6 }).subtract(form.thread(0.52, 1.2, { pitch: 0.12, lead: false }));
  for (const f of [bolt, nut]) assert.deepEqual(edgesOf(f.geometry), { open: 0, tangled: 0 });
  assert.ok(nut.intersect(bolt).volume < 1e-3, 'they do not touch'); assert.ok(nut.move(0, 0.06, 0).intersect(bolt).volume > 0.01, 'half a pitch on they do');
  assert.throws(() => form.thread(0.1, 1, { pitch: 0.5 }), /radius larger than its depth/);
});

test('bevels go where they are asked for', () => {
  const box = form.box(2, 1, 1);
  const top = box.bevel(0.1, { only: 'top', segments: 1 }), bottom = box.bevel(0.1, { only: 'bottom', segments: 1 }), upright = box.bevel(0.1, { only: 'upright', segments: 1 }), all = box.bevel(0.1, { segments: 1 }), mine = box.bevel(0.1, { segments: 1, only: (a, b) => a[0] > 0.9 && b[0] > 0.9 && a[1] > 0.4 && b[1] > 0.4 });
  for (const f of [top, bottom, upright, all, mine]) assert.deepEqual(edgesOf(f.geometry), { open: 0, tangled: 0 });
  near(upright.volume, 2 - 4 * 0.005); near(mine.volume, 2 - 0.005); near(top.volume, bottom.volume); assert.ok(top.volume < 2 && top.volume > all.volume);
  // The foot of a box whose top is bevelled is as it was.
  const footprint = (f: typeof box) => { const p = f.geometry.getAttribute('position'); const xs = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) < -0.499).map((i) => Math.abs(p.getX(i))); return [Math.min(...xs), Math.max(...xs)]; };
  assert.deepEqual(footprint(top), [1, 1]); assert.deepEqual(footprint(bottom).map((v) => Math.round(v * 1e6) / 1e6), [0.9, 0.9]);
});

/** Volume and open edges of plain triangles, worked out without Kiln. */
function solid(points: number[][], faces: number[][]) {
  const key = (p: number[]) => p.map((v) => Math.round(v * 1e4)).join(), ids = new Map<string, number>(), at = points.map((p) => { const k = key(p); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k)!; }), edges = new Set<string>();
  let volume = 0;
  for (const [a, b, c] of faces as [number, number, number][]) { const [p, q, r] = [points[a]!, points[b]!, points[c]!] as [number[], number[], number[]]; volume += (p[0]! * (q[1]! * r[2]! - q[2]! * r[1]!) - p[1]! * (q[0]! * r[2]! - q[2]! * r[0]!) + p[2]! * (q[0]! * r[1]! - q[1]! * r[0]!)) / 6; for (const [s, t] of [[a, b], [b, c], [c, a]] as const) edges.add(`${at[s]}>${at[t]}`); }
  return { volume, open: [...edges].filter((e) => !edges.has(e.split('>').reverse().join('>'))).length, size: [0, 1, 2].map((k) => Math.round((Math.max(...points.map((p) => p[k]!)) - Math.min(...points.map((p) => p[k]!))) * 1e3) / 1e3) };
}
/** The files in a zip archive, their checksums compared. */
function unzipped(zip: Uint8Array) {
  const b = Buffer.from(zip), out: Record<string, string> = {}; let at = 0;
  while (b.readUInt32LE(at) === 0x04034b50) {
    const [method, crc, packed, size, name, extra] = [b.readUInt16LE(at + 8), b.readUInt32LE(at + 14), b.readUInt32LE(at + 18), b.readUInt32LE(at + 22), b.readUInt16LE(at + 26), b.readUInt16LE(at + 28)], from = at + 30 + name + extra;
    const data = method === 8 ? inflateRawSync(b.subarray(from, from + packed)) : b.subarray(from, from + packed);
    assert.deepEqual([data.length, crc32(data)], [size, crc]); out[b.toString('utf8', at + 30, at + 30 + name)] = data.toString('utf8'); at = from + packed;
  }
  assert.equal(b.readUInt32LE(at), 0x02014b50, 'the list of files follows the files');
  return out;
}
const thing = () => model({ plate: part(form.box(4, 1, 2).subtract(hole(0, 0)), finish.metal('#8899aa', { name: 'steel' })), pegs: repeat(part(form.box(0.2, 1, 0.2), finish.matte('#cc5533')), [{ at: [1.5, 1, 0] }, { at: [-1.5, 1, 0], turn: [0, 45, 0] }]) });
const VOLUME = 8 - HOLE + 2 * 0.04;

test('STL, PLY, OBJ and 3MF hold the whole model, closed, the right way up and the same every time', () => {
  const stl = toSTL(thing()), v = new DataView(stl.buffer), n = v.getUint32(80, true); assert.equal(stl.length, 84 + 50 * n);
  const points = Array.from({ length: n * 3 }, (_, i) => [0, 1, 2].map((k) => v.getFloat32(84 + Math.floor(i / 3) * 50 + 12 + (i % 3) * 12 + k * 4, true))), read = solid(points, Array.from({ length: n }, (_, i) => [i * 3, i * 3 + 1, i * 3 + 2]));
  near(read.volume, VOLUME); assert.equal(read.open, 0); assert.deepEqual(read.size, [4, 2, 2], 'z is up in a file for printers');
  const { obj, mtl } = toOBJ(thing(), { materials: 'thing.mtl' }), lines = new TextDecoder().decode(obj).split('\n');
  assert.equal(lines[0], 'mtllib thing.mtl'); assert.match(new TextDecoder().decode(mtl), /newmtl steel\n/); assert.deepEqual(lines.filter((l) => l.startsWith('o ')), ['o plate', 'o pegs.1', 'o pegs.2']);
  const o = solid(lines.filter((l) => l.startsWith('v ')).map((l) => l.split(' ').slice(1).map(Number)), lines.filter((l) => l.startsWith('f ')).map((l) => l.split(' ').slice(1).map((c) => parseInt(c, 10) - 1)));
  near(o.volume, VOLUME); assert.equal(o.open, 0); assert.deepEqual(o.size, [4, 2, 2]);
  // Two finishes of one name and different colours stay two.
  const two = toOBJ(model({ a: part(form.box(1, 1, 1), finish.metal('#ff0000', { name: 'steel' })), b: part(form.box(1, 1, 1).move(2, 0, 0), finish.metal('#0000ff', { name: 'steel' })), c: part(form.box(1, 1, 1).move(4, 0, 0), finish.metal('#ff0000', { name: 'steel' })) }));
  assert.deepEqual([...new TextDecoder().decode(two.mtl).matchAll(/newmtl (\S+)\nKd (.*)/g)].map((m) => [m[1], m[2]]), [['steel', '1 0 0'], ['steel_2', '0 0 1']]);
  assert.deepEqual([...new TextDecoder().decode(two.obj).matchAll(/usemtl (\S+)/g)].map((m) => m[1]), ['steel', 'steel_2', 'steel']);
  const ply = toPLY(thing()), head = new TextDecoder().decode(ply.slice(0, 600)), [, vertices] = /element vertex (\d+)/.exec(head)!, [, faces] = /element face (\d+)/.exec(head)!; assert.equal(ply.length, head.indexOf('end_header\n') + 11 + Number(vertices) * 27 + Number(faces) * 13);
  const listed = unzipped(to3MF(thing(), { unit: 'centimeter' }))['3D/3dmodel.model']!;
  assert.match(listed, /unit="centimeter"/); assert.equal((listed.match(/<object /g) ?? []).length, 3); assert.equal((listed.match(/<item /g) ?? []).length, 3);
  const plate = /name="plate"[^]*?<\/mesh>/.exec(listed)![0], m = solid([...plate.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map((x) => x.slice(1, 4).map(Number)), [...plate.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].map((x) => x.slice(1, 4).map(Number)));
  near(m.volume, 8 - HOLE); assert.equal(m.open, 0);
  for (const kind of ['glb', 'stl', 'obj', 'ply', '3mf'] as const) assert.deepEqual(toFile(thing(), kind), toFile(thing(), kind), `${kind} is the same twice`);
});

test('a plain Node program can use the installed package: Kiln, edits and scores', { timeout: 120_000 }, () => {
  execFileSync(process.execPath, [join(root, 'scripts/build.mjs')], { stdio: 'pipe' });
  const at = (name: string) => pathToFileURL(join(root, 'dist', `${name}.mjs`)).href, file = join(folder, 'use.mjs');
  writeFileSync(file, `import { form, finish, part, ready, toGLB, inspect } from '${at('kiln')}'; import * as edit from '${at('edit')}'; import * as score from '${at('score')}';
await ready(); const p = part(form.box(2, 1, 1).subtract(form.cylinder(0.2, 2)), finish.surface('oak')); console.log(JSON.stringify({ bytes: toGLB(p).length, parts: inspect(p).parts.length, edit: typeof edit.edit, score: typeof score.score }));`);
  const said = JSON.parse(execFileSync(process.execPath, [file], { encoding: 'utf8' })) as Record<string, unknown>;
  assert.ok((said.bytes as number) > 2000); assert.deepEqual({ ...said, bytes: 0 }, { bytes: 0, parts: 1, edit: 'function', score: 'function' });
  const { exports } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { exports: Record<string, { node?: string }> };
  for (const name of ['kiln', 'edit', 'score']) assert.ok(existsSync(join(root, exports[`./${name}`]!.node!)), name);
});

test('kinelume model writes any kind of file, in the browser and, when trusted, without it', { timeout: 120_000 }, () => {
  writeFileSync(join(folder, 'package.json'), '{}');
  writeFileSync(join(folder, 'size.ts'), 'export const SIZE: number = 2;'); writeFileSync(join(folder, 'peg.ts'), `import { defineModel, finish, form, model, part } from 'kinelume/kiln'; import * as THREE from 'three'; import { SIZE } from './size';
interface Props { long?: number }
export default defineModel<Props>(({ long = 1 }) => { const up = new THREE.Vector3(0, 1, 0); return model({ peg: part(form.cylinder(0.2, SIZE * long).move(0, up.y, 0), finish.matte('#c96')) }); });`);
  const cli = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', join(root, 'src/cli.ts'), 'model', join(folder, 'peg.ts'), ...args], { encoding: 'utf8', cwd: root });
  const [safe, quick] = [join(folder, 'a.stl'), join(folder, 'b.stl')];
  for (const [file, more] of [[safe, []], [quick, ['--trust']]] as const) { const r = cli('-o', file, '--props', '{"long":2}', ...more); assert.equal(r.status, 0, r.stderr + r.stdout); }
  assert.deepEqual(readFileSync(safe), readFileSync(quick), 'both ways give the same file');
  const obj = cli('-o', join(folder, 'c.obj')); assert.equal(obj.status, 0, obj.stderr); assert.ok(existsSync(join(folder, 'c.mtl')));
  const report = JSON.parse(cli('--trust', '--json').stdout) as { triangles: number; size: number[] }; assert.ok(report.triangles > 0); assert.equal(report.size[1], 2);
  assert.match(cli('-o', join(folder, 'd.fbx')).stderr, /\.stl, \.3mf/); assert.match(cli('--trust', '-o', join(folder, 'e.png')).stderr, /draws the sheet/);
});

test('inspect takes a closed solid as closed, however small its details are', () => {
  const tiny = form.box(200, 100, 100).subtract(form.box(1e-5, 200, 200).move(3, 0, 0)); assert.deepEqual(edgesOf(tiny.geometry), { open: 0, tangled: 0 });
  assert.equal(inspect(tiny).parts[0]!.closed, true); 
});
