// Kiln beyond plates and booleans: cages, bevels of anything, breaking, bones and skins, places, surfaces; and the physics
// of worlds. No browser needed.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { cage, curve3Check, fieldOf, finish, Form, form, hold, inspect, KilnError, model, outline, part, path, reach, ready, repeat, rig, ring, rows, scatter, sdf, skin, standardMaterial, stride, SURFACES, toGLB, type Vec3 } from './helpers/kiln';
import { cloth, sourceTime, tumble } from '../src/world/index';

const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b} ± ${by}`);
const closed = (f: Form, what: string) => { const { open, tangled } = curve3Check(f); assert.deepEqual([open, tangled], [0, 0], `${what} is closed`); assert.ok(f.volume > 0, `${what} is the right way out`); };
before(() => ready());

test('cages: pulled, cut, bridged and smoothed, they stay closed', () => {
  const box = cage.box(2, 2, 2, { cells: 2 });
  closed(box.form(), 'a box');
  near(box.form().volume, 8, 1e-6, 'its volume');
  near(cage.box(1, 1, 1).extrude('+y', 1).form().volume, 2, 1e-6, 'one face pulled out by one');
  const cup = cage.box(2, 2, 2).inset('+y', 0.3).extrude('new', -1.4);
  closed(cup.form(), 'a cup'); near(cup.form().volume, 8 - 1.4 * 1.4 * 1.4, 1e-6, 'a cup');
  const tunnel = cage.box(2, 2, 2).inset('+z', 0.5, { tag: 'front' }).inset('-z', 0.5, { tag: 'back' }).bridge('front', 'back');
  closed(tunnel.form(), 'a tunnel'); near(tunnel.form().volume, 8 - 2, 1e-6, 'a tunnel');
  // Smoothed, a cube comes close to a ball; with its edges creased it stays a cube.
  const round = cage.box(2, 2, 2).smooth(4), hard = cage.box(2, 2, 2).creaseAbove(30).smooth(3);
  closed(round, 'smoothed'); assert.ok(round.volume > 2.3 && round.volume < 3); near(hard.volume, 8, 1e-6, 'creased');
  closed(cage.box(1, 2, 1, { cells: [1, 4, 1] }).slice('y', [0.2, 0.4]).extrude('+x', 0.3).mirror('x').smooth(2), 'half a thing, mirrored');
  assert.throws(() => cage.box(1, 1, 1).extrude('nothing', 1), KilnError);
});

test('bevel rounds whatever booleans leave, and takes only the edges', () => {
  const plate = form.box(3, 1, 2).subtract(form.box(1, 3, 1).move(0.6, 0, 0.3), form.cylinder(0.3, 3, { segments: 32 }).move(-0.9, 0, 0)), done = plate.bevel(0.06, { segments: 3 });
  closed(done, 'a plate with a window and a hole');
  assert.ok(done.volume < plate.volume && done.volume > plate.volume * 0.96);
  assert.deepEqual(done.bounds.max.map((v) => +v.toFixed(5)), plate.bounds.max.map((v) => +v.toFixed(5)), 'its size stays');
  near(form.sphere(1).bevel(0.05).volume, form.sphere(1).volume, 1e-6, 'nothing sharp, nothing done');
});

test('a form breaks into closed pieces that fill it', () => {
  const pillar = form.cylinder(0.5, 1.4, { segments: 40 }), shards = pillar.shatter({ pieces: 26, seed: 4, focus: [0.4, 0, 0] });
  assert.ok(shards.length >= 20 && shards.length <= 40);
  for (const [i, s] of shards.entries()) closed(s.form, `piece ${i}`);
  near(shards.reduce((v, s) => v + s.form.volume, 0), pillar.volume, pillar.volume * 1e-3, 'together');
  // Put back, a piece lies inside the pillar.
  for (const s of shards) { const b = s.form.move(...s.at).bounds; assert.ok(b.min.every((v, k) => v >= pillar.bounds.min[k]! - 1e-4) && b.max.every((v, k) => v <= pillar.bounds.max[k]! + 1e-4)); }
  assert.deepEqual(pillar.shatter({ pieces: 26, seed: 4, focus: [0.4, 0, 0] }).map((s) => s.at), shards.map((s) => s.at), 'the same every time');
  const small = (x: number) => shards.filter((s) => (s.at[0] - x) ** 2 + s.at[1] ** 2 < 0.16).length;
  assert.ok(small(0.4) > small(-0.4), 'more of them where the blow lands');
});

test('the field of a form measures the distance to it', () => {
  const f = fieldOf(form.box(2, 1, 1));
  for (const [p, d] of [[[0, 0, 0], -0.5], [[2, 0, 0], 1], [[0, 1.5, 0], 1], [[0.9, 0, 0], -0.1], [[2, 1.5, 0], Math.SQRT2]] as [Vec3, number][]) near(f.at(...p), d, 1e-6, String(p));
  closed(sdf.of(form.box(1, 1, 1)).union(sdf.sphere(0.5).move(0.6, 0.4, 0), 0.2).mesh({ detail: 40 }), 'a box melted into a ball');
});

test('bones: a skin follows them, limbs reach, feet do not slide', () => {
  const bones = rig({ hip: { at: [0, 1, 0] }, 'thigh.L': { at: [0.1, 0.95, 0], from: 'hip' }, 'shin.L': { at: [0.1, 0.5, 0.02], from: 'thigh.L' }, 'foot.L': { at: [0.1, 0.05, 0], from: 'shin.L', to: [0.1, 0, 0.1] } });
  assert.deepEqual(bones.bones.map((b) => b.name).filter((n) => n.endsWith('.R')).sort(), ['foot.R', 'shin.R', 'thigh.R']);
  assert.throws(() => rig({ a: { at: [0, 0, 0], from: 'b' }, b: { at: [0, 1, 0], from: 'a' } }), /circle/);
  assert.throws(() => rig({ a: { at: [0, 0, 0], from: 'nowhere' } }), /not in the rig/);
  const leg = sdf.limb([[0.1, 0.95, 0], [0.1, 0.5, 0.02], [0.1, 0.05, 0]], 0.06).mirror('x').mesh({ detail: 50 });
  const man = model({ bones, legs: skin(part(leg, finish.matte('#aaa')), bones, { only: ['thigh.L', 'shin.L', 'foot.L', 'thigh.R', 'shin.R', 'foot.R'] }), hat: hold(part(form.box(0.1, 0.1, 0.1).move(0, 1.2, 0), finish.matte('#333')), bones, 'hip') });
  const root = man.toObject(), mesh = root.getObjectByName('legs') as THREE.SkinnedMesh, weights = mesh.geometry.getAttribute('skinWeight');
  assert.ok(mesh.isSkinnedMesh);
  for (let i = 0; i < weights.count; i += 7) near(weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i), 1, 1e-5, 'weights');
  // At rest nothing moves.
  root.updateMatrixWorld(true);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < weights.count; i += 97) { mesh.getVertexPosition(i, p); q.fromBufferAttribute(mesh.geometry.getAttribute('position'), i); near(p.distanceTo(q), 0, 1e-5, 'at rest'); }
  for (const target of [[0.1, 0.3, 0.3], [0.3, 0.2, -0.2], [0.1, 0.06, 0.02]] as Vec3[]) {
    reach(root, ['thigh.L', 'shin.L', 'foot.L'], target, { pole: [0, 0, 1] }); root.updateMatrixWorld(true);
    near(root.getObjectByName('foot.L')!.getWorldPosition(p).distanceTo(new THREE.Vector3(...target)), 0, 1e-3, `the foot at ${target}`);
    assert.ok(root.getObjectByName('shin.L')!.getWorldPosition(p).z > -0.05 + Math.min(0, target[2] / 2), 'the knee points forwards');
  }
  // Too far away: stretched out towards it, not torn off.
  reach(root, ['thigh.L', 'shin.L', 'foot.L'], [0.1, 0.95, 5]); root.updateMatrixWorld(true);
  near(root.getObjectByName('foot.L')!.getWorldPosition(p).distanceTo(new THREE.Vector3(0.1, 0.95, 0)), 0.45 + 0.45, 0.002, 'the length of the leg');
  reach(root, ['thigh.L', 'shin.L', 'foot.L'], [0.1, 0.05, 0.5]); root.updateMatrixWorld(true);
  let moved = 0; for (let i = 0; i < weights.count; i += 13) { mesh.getVertexPosition(i, p); q.fromBufferAttribute(mesh.geometry.getAttribute('position'), i); if (q.x < -0.05) near(p.distanceTo(q), 0, 1e-3, 'the other leg stays'); else moved = Math.max(moved, p.distanceTo(q)); }
  assert.ok(moved > 0.3, 'the skin goes with the leg');

  for (let d = 0; d < 3; d += 0.013) {
    const a = stride(d), b = stride(d + 0.01);
    for (const side of ['left', 'right'] as const) if (a[side].down && b[side].down) near(b[side].at[2] - a[side].at[2], -0.01, 1e-6, 'a foot on the ground stands still under a body that moves on');
    assert.ok(a.left.down || a.right.down, 'somebody who walks always has a foot on the ground');
  }
});

test('other shapes of a part, and what goes into a file', async () => {
  const face = part(form.sphere(1, { segments: 24 }), finish.matte('#ccc'), { morphs: { wide: (p) => { p.x *= 1.5; }, up: (p) => [p.x, p.y + 1, p.z] } }), mesh = model({ face }).toObject().getObjectByName('face') as THREE.Mesh;
  assert.deepEqual(mesh.morphTargetDictionary, { wide: 0, up: 1 });
  mesh.morphTargetInfluences![1] = 0.5;
  const p = new THREE.Vector3(), q = new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), 40); mesh.getVertexPosition(40, p);
  near(p.y - q.y, 0.5, 1e-6, 'half way up');
  const bones = rig({ a: { at: [0, 0, 0] } }), whole = model({ bones, body: skin(part(form.box(1, 1, 1), finish.surface('oak')), bones) });
  assert.equal(inspect(whole).parts.length, 1, 'bones are not parts');
  assert.ok((await toGLB(whole)).length > 500);
});

test('a model with a skeleton and other shapes comes back from its file as it was', async () => {
  const bones = rig({ hip: { at: [0, 1, 0] }, 'arm.L': { at: [0.3, 1.2, 0], from: 'hip' }, 'fore.L': { at: [0.7, 1.2, 0], from: 'arm.L' }, 'hand.L': { at: [1.1, 1.2, 0], from: 'fore.L', to: [1.2, 1.2, 0] } });
  const man = model({ bones, body: skin(part(sdf.limb([[-1.1, 1.2, 0], [0, 1.2, 0], [1.1, 1.2, 0]], 0.12).mesh({ detail: 40 }), finish.matte('#aaa')), bones), ball: hold(part(form.sphere(0.1).move(1.2, 1.2, 0), finish.matte('#f00')), bones, 'hand.L'), face: part(form.box(0.2, 0.2, 0.2), finish.matte('#fff'), { morphs: { smile: (p) => { p.y += 0.5; } } }) }).move(0, 0.25, 0);
  const file = toGLB(man), back = (await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '')).scene, here = man.toObject();
  for (const root of [here, back]) { const arm = root.getObjectByName('fore.L') ?? root.getObjectByName('foreL'); assert.ok(arm, 'its bones have their names'); arm.rotation.z = Math.PI / 2; root.updateMatrixWorld(true); }
  const read = (root: THREE.Object3D, name: string) => { const mesh = root.getObjectByName(name) as THREE.Mesh, out: THREE.Vector3[] = []; for (let i = 0; i < mesh.geometry.getAttribute('position').count; i += 31) out.push(mesh.localToWorld(mesh.getVertexPosition(i, new THREE.Vector3()))); return out; };
  for (const name of ['body', 'ball']) { const [a, b] = [read(here, name), read(back, name)]; assert.equal(a.length, b.length); a.forEach((p, i) => near(p.distanceTo(b[i]!), 0, 1e-4, `${name}, point ${i}`)); }
  assert.ok(read(back, 'ball').every((p) => p.y > 1.7), 'the ball went up with the hand');
  const face = back.getObjectByName('face') as THREE.Mesh; assert.deepEqual(face.morphTargetDictionary, { smile: 0 }); face.morphTargetInfluences![0] = 1;
  near(Math.max(...read(back, 'face').map((p) => p.y)), 0.1 + 0.5 + 0.25, 1e-5, 'the other shape');
});

test('a model from another program is a form like any other', async () => {
  const file = toGLB(model({ seat: part(form.box(2, 0.2, 2).move(0, 3, 0), finish.matte('#aaa')), legs: repeat(part(form.box(0.2, 3, 0.2), finish.matte('#aaa')), [[-0.8, 1.4, -0.8], { at: [0.8, 1.4, 0.8], scale: [-1, 1, 1] }]) }).rotate(0, 30, 0));
  const chair = (await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, ''));
  const all = form.from(chair, { fit: 1 }), { min, max } = all.bounds;
  near(min[1], 0, 1e-6, 'it stands on the ground'); near(Math.max(...max.map((v, k) => v - min[k]!)), 1, 1e-6, 'as large as was asked for');
  const seat = form.from(chair.scene, { only: 'seat' }); near(seat.volume, 0.8, 1e-4, 'one part of it'); closed(seat.subtract(form.sphere(0.4).move(0, 3, 0)), 'a seat with a hole');
  assert.ok(all.volume > 0, 'copies that are mirrored still face outwards'); assert.throws(() => form.from(chair, { only: 'back' }), /no part called "back".*seat/);
});

test('places: on surfaces, in rings and rows; lines through space', () => {
  const hill = form.grid(10, 10, { cells: 40, height: (x, z) => Math.sin(x) * Math.cos(z) });
  const all = scatter(hill, { count: 300, seed: 2, apart: 0.25, keep: (at) => at[0] > 0 });
  assert.ok(all.length > 100 && all.every((p) => p.at![0] > 0 && Math.abs(p.at![1] - Math.sin(p.at![0]) * Math.cos(p.at![2])) < 0.03));
  for (let i = 0; i < 40; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(...all[i]!.at!.map((v, k) => v - all[j]!.at![k]!)) >= 0.25 - 1e-9);
  assert.deepEqual([ring(8, 2).length, rows([3, 2, 1], 1).length], [8, 6]);
  assert.ok(ring(8, 2).every((p) => Math.abs(Math.hypot(p.at![0], p.at![2]) - 2) < 1e-9));
  const rope = path.hang([0, 1, 0], [4, 1, 0], 0.1);
  near(rope.length, 4 * 1.1, 0.01, 'a rope a tenth longer than the way'); assert.ok(rope.point(0.5)[1] < 0.3);
  near(path.circle(1).length, Math.PI * 2, 0.01, 'a circle');
  near(path.line([[0, 0, 0], [3, 0, 0]]).places({ every: 0.5 }).length, 7, 0, 'places every half');
});

test('every surface is a material, and an unknown one is named', () => {
  assert.ok(SURFACES.length >= 30);
  for (const name of SURFACES) { const m = standardMaterial(finish.surface(name, { cover: { color: '#ffffff' } })); assert.ok((m as THREE.MeshStandardMaterial).isMeshStandardMaterial); assert.match(m.customProgramCacheKey(), /covered/); }
  assert.throws(() => finish.surface('cheese' as never), /no surface called "cheese"/);
});

test('things fall, bounce and come to rest on the ground, the same way every time', () => {
  const g = form.box(0.3, 0.2, 0.25).geometry, bodies = Array.from({ length: 5 }, (_, i) => ({ at: [i * 0.8, 1.5 + i * 0.3, 0] as Vec3, geometry: g, volume: 0.015, spin: [1, 2, i] as Vec3 })), a = tumble(bodies, { seconds: 5 }), b = tumble(bodies, { seconds: 5 }), o = new THREE.Object3D(), p = new THREE.Vector3();
  for (let i = 0; i < 5; i++) {
    near(a.at(0, i, o).position.y, 1.5 + i * 0.3, 1e-6, 'at the start');
    const start = o.position.y; a.at(0.2, i, o); near(o.position.y, start - 0.5 * 9.8 * 0.04, 0.02, 'free fall');
    a.at(5, i, o); const end = o.position.clone(), turn = o.quaternion.clone();
    let low = Infinity; const v = g.getAttribute('position'); for (let k = 0; k < v.count; k++) low = Math.min(low, p.fromBufferAttribute(v, k).applyQuaternion(turn).add(end).y);
    near(low, 0, 0.02, 'it lies on the ground');
    near(a.at(4.5, i, o).position.distanceTo(end), 0, 0.02, 'and stays there');
    assert.ok(b.at(5, i, o).position.equals(end));
  }
  assert.ok(a.hits.length >= 5 && a.hits[0]!.time > 0.5 && a.hits.every((h, i) => !i || h.time >= a.hits[i - 1]!.time));
  // Read in any order.
  const late = a.at(3.33, 2, o).position.clone(); a.at(0.1, 2, o); assert.ok(a.at(3.33, 2, o).position.equals(late));
  assert.equal(typeof sourceTime(1, 0, 0.5), 'number');
});

test('cloth hangs, keeps its size, stays where it is held and lies on things', () => {
  const flag = cloth({ width: 2, height: 1, cells: [16, 8], seconds: 2, wind: () => [0, 0, 6] }), v = flag.geometry.getAttribute('position');
  flag.update(1.5);
  const at = (i: number, j: number) => new THREE.Vector3().fromBufferAttribute(v, j * 17 + i);
  for (let i = 0; i <= 16; i++) near(at(i, 0).y, 0, 1e-6, 'held');
  assert.ok(at(8, 8).z > 0.3, 'the wind lifts it');
  for (let j = 0; j < 8; j++) near(at(8, j).distanceTo(at(8, j + 1)), 0.125, 0.012, 'a thread');
  const over = cloth({ width: 2, height: 2, cells: [18, 18], start: (u, w) => [(u - 0.5) * 2, 0.8, (w - 0.5) * 2], pin: () => false, balls: [{ at: [0, 0, 0], radius: 0.6 }], floor: -0.6, seconds: 2, settle: 0 });
  over.update(1.9);
  const o = over.geometry.getAttribute('position'); for (let i = 0; i < o.count; i++) assert.ok(Math.hypot(o.getX(i), o.getY(i), o.getZ(i)) > 0.595 && o.getY(i) > -0.601);
  near(o.getY((18 * 19) / 2 + 9), 0.6, 0.02, 'its middle lies on the ball');
});

test('outlines still come out of the same kernel', () => { closed(outline.rect(1, 1).extrude(0.2, { bevel: 0.02 }), 'a plate'); });
