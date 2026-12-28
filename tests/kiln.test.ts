// Kiln, the modeler: outlines, forms, booleans, normals, models and GLB files. No browser needed (worlds that use Kiln
// are tested in world.test.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fbm, finish, Form, form, inspect, KilnError, model, outline, part, path, random, ready, repeat, sdf, standardMaterial, toGLB, typeface } from '../src/kiln/index';
import { edgesOf } from '../src/kiln/inspect';

const near = (a: number, b: number, tolerance: number, what: string) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} is not ${b} ± ${tolerance}`);

test('booleans say how to load the kernel before it is loaded', () => {
  assert.throws(() => form.box(1, 1, 1).subtract(form.sphere(0.5)), (e: Error) => e instanceof KilnError && /await ready\(\)/.test(e.message));
});

test('closed forms are solids with the volume they should have, and booleans cut them', async () => {
  await ready();
  near(form.box(2, 2, 2).volume, 8, 1e-9, 'box');
  near(form.box(2, 2, 2, { bevel: 0.2, segments: 8 }).volume, 8 - 12 * 1.6 * 0.04 * (1 - Math.PI / 4) - (8 - (4 / 3) * Math.PI) * 0.008, 0.02, 'bevelled box');
  near(form.lathe([[0, -1], [1, -1], [1, 1], [0, 1]], { segments: 256 }).volume, 2 * Math.PI, 0.01, 'lathed cylinder');
  near(form.tube([[0, 0, 0], [0, 0, 2]], 0.5, { sides: 256 }).volume, Math.PI * 0.25 * 2, 0.01, 'tube');
  near(form.tube([[0, 0, 2], [0, 0, 0]], 0.5, { sides: 256 }).volume, Math.PI * 0.25 * 2, 0.01, 'tube, the other way');
  near(form.tube(path.line([[0, 0, 0], [0, 0, 1], [0, 0, 2]]), 0.5, { sides: 256 }).volume, Math.PI * 0.25 * 2, 0.01, 'tube along a curve');
  // Two radii over many points are a cone: a third of the height times both circles and their mean.
  near(form.tube(path.line(Array.from({ length: 11 }, (_, i) => [0, 0, i / 5] as [number, number, number])), [0.5, 0.25], { sides: 256 }).volume, (Math.PI * 2 / 3) * (0.25 + 0.125 + 0.0625), 0.01, 'tapered tube');
  assert.equal(form.tube(path.circle(1), 0.1).volume > 0.19, true, 'a ring closes by itself');
  const ring = (z: number) => Array.from({ length: 256 }, (_, i): [number, number, number] => [Math.cos((i / 256) * 2 * Math.PI), Math.sin((i / 256) * 2 * Math.PI), z]);
  near(form.loft([ring(0), ring(1)], { closed: true, caps: true }).volume, Math.PI, 0.01, 'capped loft');
  const drilled = form.box(2, 2, 2).subtract(form.cylinder(0.5, 3, { segments: 256 }));
  near(drilled.volume, 8 - Math.PI * 0.25 * 2, 0.01, 'box minus cylinder');
  near(form.sphere(1, { segments: 128 }).intersect(form.box(4, 4, 4).move(2, 0, 0)).volume, (2 / 3) * Math.PI, 0.01, 'half a sphere');
  // A plate with holes and rounded edges keeps its outline and thickness; the holes go through.
  const plate = outline.rect(2, 1).hole(outline.circle(0.2, { segments: 128 })).extrude(0.5, { bevel: 0.05 });
  assert.deepEqual(plate.bounds.min.map((v) => +v.toFixed(6)), [-1, -0.5, -0.25]);
  assert.deepEqual(plate.bounds.max.map((v) => +v.toFixed(6)), [1, 0.5, 0.25]);
  near(plate.volume, (2 - Math.PI * 0.04) * 0.5, 0.03, 'plate with a hole');
  assert.ok(plate.add(form.box(0.1, 0.1, 2)).volume > plate.volume, 'and it can be used in a boolean');
  // Open surfaces cannot be cut, and the error says what to do.
  assert.throws(() => form.grid(1, 1).subtract(form.box(1, 1, 1)), /thicken them first/);
});

test('gears of the same module have the pitch radius that makes them mesh', () => {
  const a = outline.gear({ teeth: 48, module: 0.1 }), b = outline.gear({ teeth: 12, module: 0.1 });
  near(a.pitch + b.pitch, ((48 + 12) * 0.1) / 2, 1e-12, 'centre distance');
  const radii = a.loops[0]!.outer.map(([x, y]) => Math.hypot(x, y));
  near(Math.max(...radii), a.tip, 1e-9, 'tips');
  near(Math.min(...radii), a.root, 1e-9, 'roots');
});

test('outlines: concave polygons, rounding, mirroring and holes keep their area', () => {
  const area = (o: ReturnType<typeof outline.rect>) => o.extrude(1, { center: false }).volume;
  const ell = outline.polygon([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]);
  near(area(ell), 3, 1e-9, 'an L');
  near(area(ell.mirror('x')), 3, 1e-9, 'mirrored');
  near(area(outline.rect(2, 2, { round: 0.5 })), 4 - 0.25 * (4 - Math.PI), 0.02, 'rounded rectangle');
  near(area(outline.ring(1, 0.5)), Math.PI * 0.75, 0.01, 'ring');
  near(area(outline.circle(1).radial(1)), Math.PI, 0.01, 'circle');
  near(form.polygon([[0, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0], [1, 2, 0], [0, 2, 0]]).thicken(1).volume, 3, 1e-6, 'a concave polygon, thickened');
});

test('an open lathe faces away from its axis, and a closed one outwards', () => {
  const bowl = form.lathe([[0, 1.46], [0.36, 1.36], [0.68, 0.98], [0.73, 0.72], [0.57, 0.18], [0.27, -0.5]], { smooth: 8, segments: 48 });
  const g = part(bowl, finish.glass(), { smooth: 80 }).geometry();
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  let outwards = 0;
  for (let i = 0; i < pos.count; i++) outwards += pos.getX(i) * nor.getX(i) + pos.getZ(i) * nor.getZ(i) > 0 ? 1 : -1;
  assert.ok(outwards > pos.count * 0.8, `${outwards} of ${pos.count}`);
  assert.ok(form.lathe([[0, 0], [1, 0], [0, 1]]).volume > 0);
  assert.ok(form.lathe([[0, 1], [1, 0], [0, 0]]).volume > 0, 'whichever way the profile runs');
  // Turned about z, the height runs along z.
  assert.deepEqual(form.lathe([[0, 0], [1, 0], [0, 3]], { axis: 'z' }).bounds.max.map((v) => +v.toFixed(6)), [1, 1, 3]);
});

test('normals keep sharp edges sharp and smooth curves smooth', () => {
  const box = part(form.box(1, 1, 1), finish.matte('#fff')).geometry();
  assert.equal(box.getAttribute('position').count, 24, 'a box has a corner per face');
  const ball = part(form.sphere(1, { segments: 32 }), finish.matte('#fff'), { smooth: 60 }).geometry();
  const unique = new Set<string>();
  const pos = ball.getAttribute('position');
  for (let i = 0; i < pos.count; i++) unique.add([pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v.toFixed(5)).join());
  assert.equal(pos.count, unique.size, 'a sphere shares every vertex');
  const nor = ball.getAttribute('normal');
  for (let i = 0; i < pos.count; i += 37) near(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize().dot(new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i))), 1, 0.01, 'sphere normal');
});

test('rotations go about x, then y, then z', () => {
  const p = form.box(1, 0.001, 0.001).move(0.5, 0, 0).rotate(0, 90, 90).bounds;
  // x goes to -z (turned about y), then stays there (turned about z).
  near(p.min[2], -1, 1e-6, 'z');
  near(p.max[0], 0.0005, 1e-3, 'x');
});

test('noise and random numbers are the same on every run, and noise is smooth', () => {
  assert.equal(fbm(1.3, 2.7, 0.4), fbm(1.3, 2.7, 0.4));
  assert.deepEqual([random(7)(), random(7)(), random(8)()].map((v) => v.toFixed(12)), [random(7)(), random(7)(), random(8)()].map((v) => v.toFixed(12)));
  assert.notEqual(random(7)(), random(8)());
  assert.ok(Math.abs(fbm(1, 1, 1) - fbm(1.001, 1, 1)) < 0.01);
  const r = random(3);
  const values = Array.from({ length: 10000 }, () => r());
  near(values.reduce((s, v) => s + v, 0) / values.length, 0.5, 0.02, 'mean');
});

test('a model becomes named three.js objects and a GLB that loads back with its parts and finishes', async () => {
  await ready();
  const brass = finish.metal('#c9983f', { rough: 0.24, name: 'brass' });
  const lamp = finish.glow('#ffd9a0', 4, { name: 'lamp' });
  const gear = outline.gear({ teeth: 18 }).hole(outline.circle(0.1)).extrude(0.2, { bevel: 0.01 });
  const build = () => model({
    gear: model({ body: part(gear, brass), axle: part(form.cylinder(0.08, 0.6).rotate(90), finish.metal('#999', { name: 'steel' })) }).move(1, 0, 0),
    bulb: part(form.sphere(0.3), lamp, { smooth: 60 }),
  });
  const object = build().toObject();
  assert.ok(object.getObjectByName('gear') instanceof THREE.Group);
  assert.equal(object.getObjectByName('gear')!.position.x, 1);
  assert.equal(((object.getObjectByName('body') as THREE.Mesh).material as THREE.MeshPhysicalMaterial).name, 'brass');
  const glb = toGLB(build());
  assert.deepEqual([...toGLB(build())], [...glb], 'the same model writes the same bytes');
  const loaded = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, '');
  const body = loaded.scene.getObjectByName('body') as THREE.Mesh;
  assert.ok(body?.isMesh, 'parts keep their names');
  assert.equal((body.material as THREE.MeshStandardMaterial).name, 'brass');
  assert.equal((body.material as THREE.MeshStandardMaterial).metalness, 1);
  const bulb = loaded.scene.getObjectByName('bulb') as THREE.Mesh;
  assert.equal((bulb.material as THREE.MeshStandardMaterial).emissiveIntensity, 4, 'glow strength survives');
  assert.equal(body.geometry.index!.count / 3, part(gear, brass).geometry().index!.count / 3, 'every triangle is written');
  near(loaded.scene.getObjectByName('gear')!.position.x, 1, 1e-9, 'placement survives');
});

/** Edges that do not have exactly one face on each side. */
const gaps = (f: { geometry: THREE.BufferGeometry }) => { const { open, tangled } = edgesOf(f.geometry); return open + tangled; };

test('outlines are cut and joined for good: crossing holes, overlapping plates, several islands', async () => {
  await ready();
  const plates = outline.rect(1, 1).move(-1, 0).add(outline.rect(1, 1).move(1, 0));
  const cases: [string, ReturnType<typeof outline.rect>, number][] = [
    ['a hole in one of two plates', plates.hole(outline.circle(0.2, { segments: 256 }).move(-1, 0)), 2 - Math.PI * 0.04],
    ['a hole across the edge', outline.rect(1, 1).hole(outline.circle(0.3, { segments: 256 }).move(0.5, 0)), 1 - Math.PI * 0.045],
    ['overlapping holes', outline.rect(3, 1).hole(outline.rect(0.6, 0.5), outline.rect(0.6, 0.5).move(0.3, 0)), 3 - 0.45],
    ['overlapping plates', outline.rect(1, 1).add(outline.rect(1, 1).move(0.5, 0)), 1.5],
    ['what two share', outline.rect(1, 1).intersect(outline.rect(1, 1).move(0.5, 0)), 0.5],
    ['a frame', outline.rect(2, 2).frame(0.25), 4 - 2.25],
  ];
  for (const [name, o, area] of cases) {
    near(o.area, area, 0.001, `${name}: area`);
    for (const bevel of [0, 0.03]) {
      const f = o.extrude(1, { bevel });
      assert.equal(gaps(f), 0, `${name}${bevel ? ', bevelled' : ''}: closed`);
      if (!bevel) near(f.volume, area, 0.001, `${name}: volume`);
    }
  }
});

test('SVG paths become outlines: curves, arcs, relative commands, holes and fill rules', async () => {
  await ready();
  near(outline.path('M0 0H10V10H0Z').area, 100, 1e-9, 'a square');
  near(outline.path('m5 5 h10 v10 h-10 z m2 2 v6 h6 v-6 z').area, 64, 1e-9, 'a relative path with a hole the other way round');
  near(outline.path('M0 0H10V10H0Z M2 2H8V8H2Z').area, 100, 1e-9, 'nonzero fills a hole drawn the same way');
  near(outline.path('M0 0H10V10H0Z M2 2H8V8H2Z', { rule: 'evenodd' }).area, 64, 1e-9, 'evenodd does not');
  near(outline.path('M-5 0A5 5 0 1 0 5 0A5 5 0 1 0-5 0Z', { detail: 64 }).area, Math.PI * 25, 0.05, 'arcs');
  near(outline.path('M0,0 C0,5.523 4.477,10 10,10 L10,0 Z', { detail: 64 }).area, Math.PI * 25, 0.03, 'a cubic curve');
  const { min, max } = outline.path('M0 0L10 0L0 20Z').bounds;
  assert.deepEqual([...min, ...max].map((v) => v + 0), [0, -20, 10, 0], 'the right way up: what was lower is lower');
  assert.throws(() => outline.path('M0 0'), KilnError);
});

test('lettering uses the bundled font or a font file, and says which letters are missing', async () => {
  await ready();
  const face = await typeface();
  const word = face.outline('Kiln B8', { size: 2 });
  assert.equal(gaps(word.extrude(0.3, { bevel: 0.02 })), 0, 'letters with holes are closed');
  const { min, max } = word.bounds;
  near(min[0], -max[0], 0.2, 'centred');
  assert.ok(max[1] > 1.2 && max[1] < 1.6 && min[1] > -0.1, `capitals stand on the baseline: ${min[1]} to ${max[1]}`);
  assert.ok(face.outline('a\nb').bounds.min[1] < -1, 'lines go down');
  assert.throws(() => face.outline('नमस्ते'), /has no "न"/);
  const { createRequire } = await import('node:module');
  const file = createRequire(import.meta.url).resolve('@fontsource/space-grotesk/files/space-grotesk-latin-400-normal.woff');
  assert.ok((await typeface(file)).outline('I').area < face.outline('I').area, 'a lighter font from a file');
});

test('forms are hollowed, rounded, bent, cut and swept, and stay solid', async () => {
  await ready();
  const box = form.box(2, 1, 1);
  near(box.shell(0.1).volume, 2 - 1.8 * 0.8 * 0.8, 0.01, 'a closed shell');
  for (const [side, hollow] of [['+y', 1.8 * 0.9 * 0.8], ['-y', 1.8 * 0.9 * 0.8], ['+x', 1.9 * 0.8 * 0.8], ['-z', 1.8 * 0.8 * 0.9]] as const) {
    const open = box.shell(0.1, { open: side });
    near(open.volume, 2 - hollow, 0.001, `a box open at ${side}`);
    assert.deepEqual(open.bounds.max.map((v) => +v.toFixed(5)), [1, 0.5, 0.5], 'the outside keeps its size');
  }
  const bowl = form.sphere(1, { segments: 96 }).shell(0.1, { open: '+y' });
  assert.ok(bowl.volume < form.sphere(1, { segments: 96 }).shell(0.1).volume - 0.05 && gaps(bowl) === 0, 'a ball gets a round opening');
  assert.throws(() => box.shell(0.6), /nothing hollow/);
  near(box.cut('x', 0.5).volume, 1.5, 1e-6, 'cut');
  near(box.cut('x', 0.5, { keep: 'above' }).volume, 0.5, 1e-6, 'the other side');
  const round = box.round(0.1);
  assert.ok(round.volume < 2 && round.volume > 1.95, `rounded edges take a little away: ${round.volume}`);
  near(round.bounds.max[0], 1, 0.01, 'and keep the size');
  const pin = form.cylinder(1, 1, { bevel: 0.2, segments: 256 });
  // Pappus: what a rounded corner takes away, turned about the axis.
  const corner = 0.04 * (1 - Math.PI / 4), away = 1 - 0.2 * ((10 - 3 * Math.PI) / (12 - 3 * Math.PI));
  near(pin.volume, Math.PI - 2 * 2 * Math.PI * away * corner, 0.01, 'a cylinder with rounded edges');
  assert.deepEqual([gaps(pin), pin.bounds.max.map((v) => +v.toFixed(4))], [0, [1, 0.5, 1]]);
  assert.ok(form.cylinder(1, 1, { top: 0.4, bevel: 0.1 }).volume < form.cylinder(1, 1, { top: 0.4 }).volume, 'a cone too');
  const step = form.box(2, 0.5, 1).move(0, 0.25, 0).add(form.box(0.5, 1, 1).move(0, 0.5, 0));
  assert.ok(step.fillet(0.1).volume > step.volume, 'a fillet fills the inner corner');
  const bar = form.box(0.2, 2, 0.2).refine(0.1);
  const bent = bar.bend(180);
  near(bent.volume, bar.volume, 0.01, 'bending keeps the volume');
  assert.ok(bent.bounds.max[1] - bent.bounds.min[1] < 1.1, 'a half turn halves the height, roughly');
  near(bar.twist(90).volume, bar.volume, 0.01, 'twisting too');
  near(form.box(1, 1, 1).taper(0).volume, 1 / 3, 0.01, 'tapered to a point: a pyramid');
  const ring = form.sweep(outline.circle(0.1, { segments: 48 }), Array.from({ length: 64 }, (_, i): [number, number, number] => [Math.cos((i / 64) * 2 * Math.PI), 0, Math.sin((i / 64) * 2 * Math.PI)]), { closed: true });
  near(ring.volume, 2 * Math.PI * Math.PI * 0.01, 0.005, 'a profile swept round a circle: a torus');
  near(form.hull([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]).volume, 1 / 6, 1e-6, 'a hull');
  assert.equal(form.box(1, 1, 1).merge(form.box(1, 1, 1).move(3, 0, 0)).pieces().length, 2, 'pieces');
  near(form.sphere(1, { segments: 128 }).slice(0).area, Math.PI, 0.01, 'a slice');
  near(form.box(1, 2, 3).silhouette().area, 2, 1e-6, 'a silhouette');
  const ball = form.sphere(1, { segments: 128 });
  assert.ok(ball.simplify(0.02).triangles < ball.triangles / 4, 'simplified');
  for (const [name, f] of Object.entries({ shell: box.shell(0.1), open: box.shell(0.1, { open: '+y' }), round, fillet: step.fillet(0.1), bent, twist: bar.twist(90), ring, simplify: ball.simplify(0.02) })) assert.equal(gaps(f), 0, `${name} is closed`);
});

test('distance fields melt shapes together', async () => {
  await ready();
  near(sdf.sphere(1).mesh({ detail: 64 }).volume, (4 / 3) * Math.PI, 0.05, 'a ball');
  const apart = sdf.sphere(0.5).move(-0.45, 0, 0).union(sdf.sphere(0.5).move(0.45, 0, 0)).mesh({ detail: 64 });
  const melted = sdf.blend(0.4, sdf.sphere(0.5).move(-0.45, 0, 0), sdf.sphere(0.5).move(0.45, 0, 0)).mesh({ detail: 64 });
  assert.ok(melted.volume > apart.volume + 0.01, 'the crease is filled');
  near(sdf.box(1, 1, 1).subtract(sdf.box(1, 1, 1).move(0.5, 0, 0)).mesh({ detail: 64 }).volume, 0.5, 0.03, 'cut away');
  near(sdf.limb([[0, 0, 0], [0, 1, 0]], 0.2).mesh({ detail: 64 }).volume, Math.PI * 0.04 + (4 / 3) * Math.PI * 0.008, 0.01, 'a limb');
  assert.equal(gaps(melted), 0);
  assert.throws(() => sdf.sphere(0.5).subtract(sdf.sphere(1)).mesh(), KilnError);
});

test('a flat face beside a bevel is shaded flat', async () => {
  await ready();
  const g = part(outline.gear({ teeth: 24 }).hole(outline.circle(0.2)).extrude(0.3, { bevel: 0.02 }), finish.metal('#fff')).geometry();
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), index = g.index!;
  let worst = 1, seen = 0;
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((k) => index.getX(i + k));
    if (!corners.every((v) => pos.getZ(v) > 0.15 - 1e-5)) continue;
    seen++;
    for (const v of corners) worst = Math.min(worst, nor.getZ(v));
  }
  assert.ok(seen > 100 && worst > 0.9999, `${seen} triangles, the most tilted corner at ${((Math.acos(worst) * 180) / Math.PI).toFixed(2)}°`);
});

test('repeated parts are drawn once per copy, mirrored ones the right way round, and share one mesh in a GLB', async () => {
  await ready();
  const bolt = part(form.box(0.1, 0.2, 0.3).move(0.2, 0, 0), finish.metal('#fff', { name: 'steel' }));
  const wheel = model({ rim: part(form.torus(1, 0.1), finish.matte('#222')), bolts: repeat(bolt, [[0, 0, 0], [1, 0, 0], { at: [2, 0, 0], turn: [0, 90, 0] }]) });
  const car = model({ wheels: repeat(wheel, [[-1, 0, 0], { at: [1, 0, 0], scale: [-1, 1, 1] }]) });
  assert.equal(car.triangles, 2 * wheel.triangles);
  const object = car.toObject();
  object.updateMatrixWorld(true);
  let copies = 0;
  object.traverse((o) => {
    const mesh = o as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) return;
    copies += mesh.count;
    const m = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); assert.ok(m.determinant() > 0, 'every copy faces outwards'); }
    assert.ok(form.from(mesh.geometry).volume > 0);
  });
  assert.equal(copies, 2 * (1 + 3));
  const glb = toGLB(car);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer).getUint32(12, true))));
  assert.equal(json.meshes.length, 2, 'a rim and a bolt');
  const loaded = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, '');
  const box = new THREE.Box3().setFromObject(loaded.scene), own = new THREE.Box3().setFromObject(object);
  near(box.min.distanceTo(own.min) + box.max.distanceTo(own.max), 0, 1e-4, 'the same size as in KineLume');
});

test('texture coordinates: a label reads the right way, a box repeats by size, a seam does not run backwards', async () => {
  const uvOf = (f: InstanceType<typeof Form>, uv: 'plane' | 'cylinder' | { map: 'box'; size: number }) => part(f, finish.matte('#fff'), { uv }).geometry();
  const label = uvOf(form.box(4, 2, 0.1), 'plane');
  const p = label.getAttribute('position'), t = label.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    near(t.getX(i), (p.getX(i) + 2) / 4, 1e-6, 'left to right');
    near(t.getY(i), (p.getY(i) + 1) / 2, 1e-6, 'bottom to top');
  }
  const wall = uvOf(form.box(4, 2, 1), { map: 'box', size: 0.5 });
  const u = Array.from({ length: wall.getAttribute('uv').count }, (_, i) => wall.getAttribute('uv').getX(i));
  near(Math.max(...u) - Math.min(...u), 8, 1e-6, 'a wall 4 wide repeats 8 times');
  const can = uvOf(form.cylinder(1, 2, { segments: 32 }), 'cylinder');
  const index = can.index, uv = can.getAttribute('uv'), count = index ? index.count : uv.count;
  for (let i = 0; i < count; i += 3) {
    const x = [0, 1, 2].map((k) => uv.getX(index ? index.getX(i + k) : i + k));
    assert.ok(Math.max(...x) - Math.min(...x) < 0.5, 'no triangle spans the picture backwards');
  }
});

test('inspect lists parts and finds gaps, tangles and faces turned inside out', async () => {
  await ready();
  const good = inspect(model({ box: form.box(1, 2, 3) }));
  assert.deepEqual([good.problems, good.size, good.parts[0]!.closed, good.parts[0]!.name], [[], [1, 2, 3], true, 'box']);
  near(good.parts[0]!.volume!, 6, 1e-6, 'volume');
  const bad = inspect(model({
    sheet: part(form.grid(1, 1), finish.matte('#fff')),
    cloth: part(form.grid(1, 1), finish.matte('#fff', { double: true })),
    inside: form.box(1, 1, 1).flip(),
    joined: form.box(1, 1, 1).merge(form.box(1, 1, 1).move(1, 1, 0)),
    print: part(form.box(1, 1, 1), finish.matte('#fff', { maps: { color: new THREE.Texture() } })),
  }));
  const about = (name: string) => bad.problems.filter((p) => p.part === name).map((p) => p.message).join();
  assert.match(about('sheet'), /open surface/);
  assert.equal(about('cloth'), '', 'cloth is meant to be seen from both sides');
  assert.match(about('inside'), /inside out/);
  assert.match(about('joined'), /join more than two faces/);
  assert.match(about('print'), /no texture coordinates/);
});

test('a bevel wider than a detail of its outline swallows the detail and stays closed', async () => {
  await ready();
  const knob = outline.gear({ teeth: 36, module: 0.007 });
  const cases = {
    'fine teeth': knob.extrude(0.12, { bevel: 0.012 }),
    'letters': (await typeface()).outline('Kiln & 8', { size: 1 }).extrude(0.4, { bevel: 0.08, bevelSegments: 4 }),
    'a thin wall': outline.rect(2, 1).hole(outline.rect(1.9, 0.9)).extrude(0.6, { bevel: 0.04 }),
    'a small disc beside a large one': outline.circle(0.1).add(outline.circle(0.5).move(1, 0)).extrude(0.6, { bevel: 0.15 }),
  };
  for (const [name, solid] of Object.entries(cases)) assert.equal(gaps(solid), 0, `${name}: closed`);
  const flat = knob.extrude(0.12).volume;
  assert.ok(cases['fine teeth'].volume > flat * 0.96 && cases['fine teeth'].volume < flat, 'only the edges are taken away');
  assert.throws(() => part([], finish.matte('#fff')), /no forms/);
});

test('points: flat ones lie on z = 0, and bad ones are named instead of failing inside', () => {
  const square = form.polygon([[0, 0], [1, 0], [1, 1], [0, 1]]);
  assert.deepEqual([square.triangles, square.bounds.max[2]], [2, 0]);
  assert.throws(() => form.polygon([[0, 0, 0], [1, NaN, 0], [1, 1, 0]]), /three finite numbers/);
});

test('a surface takes one number of cells, or two', () => {
  assert.equal(form.grid(2, 2, { cells: 4 }).triangles, form.grid(2, 2, { cells: [4, 4] }).triangles);
  assert.equal(form.patch((u, v) => [u, v, 0], { cells: 3 }).triangles, 18);
  assert.throws(() => form.grid(1, 1, { cells: 0 }), /cells is a whole number/);
});

test('parts with one finish share a material, but a material asked for is the caller\'s own', () => {
  const look = finish.enamel('#ff5a2b');
  const pair = model({ a: part(form.box(1, 1, 1), look), b: part(form.box(1, 1, 1), { ...look }) }).toObject();
  const [a, b] = pair.children as THREE.Mesh[];
  assert.equal(a!.material, b!.material);
  assert.notEqual(standardMaterial(look), standardMaterial(look), 'changing one must not change the other');
});

test('soft shapes have no jumps where the parts of a limb meet, so blends and ripples leave no seams', () => {
  const limb = sdf.limb([[-0.49, 0.8, 0], [-0.18, 0.815, 0], [0.18, 0.755, 0], [0.36, 0.78, 0]], [0.135, 0.13, 0.19, 0.175]);
  const creature = sdf.blend(0.055, limb, sdf.limb([[0.34, 0.74, 0.09], [0.23, 0.5, 0.105], [0.32, 0.24, 0.105]], [0.098, 0.058, 0.035]));
  for (const [name, field] of Object.entries({ limb, creature })) for (const [a, b] of [[[-0.6, 0.93, 0], [0.5, 0.93, 0]], [[-0.6, 0.8, 0.13], [0.5, 0.8, 0.13]], [[0.23, 0.6, 0.16], [0.28, 0.3, 0.16]]] as const) {
    const n = 20000, step = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / n;
    let last = field.at(...(a as unknown as [number, number, number])), worst = 0;
    for (let i = 1; i <= n; i++) { const v = field.at(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, a[2] + ((b[2] - a[2]) * i) / n); worst = Math.max(worst, Math.abs(v - last) / step); last = v; }
    assert.ok(worst < 1.6, `${name}: a distance cannot change faster than the way (${worst.toFixed(1)})`);
  }
  const rough = inspect(model({ m: part(creature.ripple(0.012, (x, y, z) => 0.012 * Math.sin(x * 60) * Math.sin(y * 60 + z * 60)).mesh({ detail: 120 }), finish.matte('#888')) })).parts[0]!;
  assert.ok(rough.closed && !rough.tangledEdges && !rough.openEdges, JSON.stringify(rough));
});

test('warp moves points in place or to a returned point', () => {
  const a = form.box(1, 1, 1).warp((p) => { p.y *= 2; }), b = form.box(1, 1, 1).warp(({ x, y, z }) => [x, y * 2, z]);
  assert.deepEqual(a.bounds, b.bounds);
  assert.ok(Math.abs(b.bounds.max[1] - 1) < 1e-6);
});

test('a count that is a slip of the pen is refused at once, by name, and never freezes the program', async () => {
  await ready();
  const wrong: [make: () => unknown, says: RegExp][] = [
    [() => form.sphere(1, { segments: 1e6 }), /form\.sphere: segments is 1000000: use a whole number from 3 to 2048/], [() => form.box(NaN, 1, 1), /form\.box: w is NaN/], [() => form.blob(1, { detail: Infinity }), /form\.blob: detail is Infinity/],
    [() => outline.gear({ teeth: 0 }), /teeth is 0/], [() => outline.star(NaN, 1, 0.5), /points is NaN/], [() => outline.circle(0), /radius above 0, not 0/], [() => outline.rect(1, 1).radial(0), /count is 0/],
    [() => form.box(1, 1, 1).array(1e7, [1, 0, 0]), /count is 10000000/], [() => form.box(1, 1, 1).shatter({ pieces: 1e6 }), /pieces is 1000000/], [() => form.box(1, 1, 1).refine(0.4).displace({ amount: 0.1, octaves: 1e9 }), /octaves is 1000000000/],
    [() => form.box(1, 1, 1).cut('y', NaN).triangles, /zero, negative or not a number/], [() => sdf.sphere(1).mesh({ detail: NaN }), /detail is NaN/], [() => form.lathe([[0, 0], [1, 'x' as never], [0, 1]]), /point 2: y is x/],
  ];
  const began = performance.now();
  for (const [make, says] of wrong) assert.throws(make, (e: Error) => e instanceof KilnError && says.test(e.message), String(says));
  assert.ok(performance.now() - began < 2000);
  // A size that goes wrong later is found when the model is looked over, and does not hide the size of the rest.
  const report = inspect(model({ good: part(form.box(1, 2, 3), finish.matte('#888')), bad: part(form.box(1, 1, 1).scale(NaN), finish.matte('#888')) }));
  assert.deepEqual(report.size, [1, 2, 3]);
  assert.match(report.problems[0]!.message, /not numbers/);
});

test('fractions of a count are rounded down, and a ring without a hole is a disc', () => {
  assert.equal(form.cylinder(1, 1, { segments: 12.9 }).triangles, form.cylinder(1, 1, { segments: 12 }).triangles);
  assert.equal(outline.ring(1, 0).islands[0]!.holes.length, 0);
});
