// Kiln, the modeler: outlines, forms, booleans, normals, models and GLB files. No browser needed (worlds that use Kiln
// are tested in world.test.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fbm, finish, form, KilnError, model, outline, part, random, ready, toGLB } from '../src/kiln/index';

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
