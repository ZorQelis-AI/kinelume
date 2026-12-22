import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sfx, music } from '../src/audio/synth';
import { audioStart } from '../src/audio/mix';
import { buildMesh } from '../src/engine/model';
import { shape } from '../src/authoring/three';
import { themes } from '../src/authoring/theme';
import { evaluate, keys, spin, tween } from '../src/shared/anim';
import { parseCue, planeState, resolveDocument } from '../src/shared/timeline';
import type { MotionSpec, RawDocument, RawPlane } from '../src/shared/types';

const plane = (id: string, spec: MotionSpec): RawPlane =>
  ({ id: `a/${id}`, parent: null, isBase: false, spec: { id, ...spec }, rect: [0, 0, 10, 10], box: [0, 0, 10, 10], clips: [], live: false, solid: false, text: null });

const document = (planes: RawPlane[]): RawDocument => ({
  width: 1920, height: 1080, fps: 30, theme: themes.aurora, findings: [], audio: [],
  scenes: [
    { id: 'a', duration: 4, transition: null, effects: {}, camera: {}, audio: [{ type: 'sfx', sound: 'pop', at: 'title.land+0.5', gain: 1, scene: 'a' }], layers: [{ kind: 'html', id: 'l', texture: false, planes }] },
    { id: 'b', duration: 2, transition: { type: 'fade', duration: 0.5 }, effects: {}, camera: {}, audio: [], layers: [] },
  ],
});

test('animation values', () => {
  assert.equal(evaluate(tween(0, 10, { at: 1, duration: 2, ease: 'linear' }), 2, 0), 5);
  assert.equal(evaluate(keys([0, 3], [1, 7]), 9, 0), 7);
  assert.equal(evaluate(spin(90, 10), 2, 0), 190);
  assert.equal(evaluate(undefined, 1, 4), 4);
  assert.deepEqual(parseCue('title.land-0.25'), { name: 'title.land', offset: -0.25 });
});

test('cues place motion and sound, even when declared out of order', () => {
  const { doc, findings } = resolveDocument(document([
    plane('sub', { enter: 'fade', at: 'title.land+0.2' }),
    plane('title', { enter: 'rise', at: 1, duration: 0.5 }),
  ]));
  assert.equal(findings.length, 0);
  assert.equal(doc.cues['title.land'], 1.5);
  assert.equal(doc.cues['sub.enter'], 1.7);
  assert.equal(audioStart(doc, doc.audio[0]!), 2);
  assert.equal(doc.duration, 6);
});

test('a circular cue is reported, not silently placed', () => {
  const { findings } = resolveDocument(document([plane('x', { at: 'y.land' }), plane('y', { at: 'x.land' })]));
  assert.equal(findings.filter((f) => f.code === 'unknown-cue').length, 2);
});

test('elements without an exit stay visible after crossing into the browser as JSON', () => {
  const { doc } = resolveDocument(document([plane('title', { enter: 'rise', at: 1 })]));
  const layer = JSON.parse(JSON.stringify(doc)).scenes[0].layers[0];
  assert.equal(planeState(layer.planes[0], 0.5), null);
  assert.equal(planeState(layer.planes[0], 3.9)!.opacity, 1);
});

test('modeling gives closed solids with the expected volume', async () => {
  const cube = await buildMesh(shape.box(2, 2, 2).spec);
  assert.ok(Math.abs(cube.volume - 8) < 1e-6);
  const rounded = await buildMesh(shape.box(2, 2, 2, { radius: 0.4 }).spec);
  assert.ok(rounded.volume > 6.5 && rounded.volume < 8);
  const drilled = await buildMesh(shape.box(2, 2, 2).subtract(shape.cylinder(0.5, 3)).spec);
  assert.ok(Math.abs(drilled.volume - (8 - Math.PI * 0.25 * 2)) < 0.02);
  for (const spec of [shape.text('KineLume', { size: 1, depth: 0.2 }), shape.torus(1, 0.2), shape.extrude([[0, 0], [0, 1], [1, 0]], 1), shape.revolve([[0, 0], [1, 0], [0, 1]])]) {
    assert.ok((await buildMesh(spec.spec)).volume > 0, spec.spec.op);
  }
});

test('shapes from Kiln: plates with holes and bevels, gears, smooth profiles and tubes, and booleans between them', async () => {
  const square = (r: number): [number, number][] => [[-r, -r], [r, -r], [r, r], [-r, r]];
  const plate = await buildMesh(shape.extrude(square(1), 0.5, { holes: [square(0.2)], bevel: 0.05 }).spec);
  assert.ok(Math.abs(plate.volume - (4 - 0.16) * 0.5) < 0.05, `plate ${plate.volume}`);
  const gear = await buildMesh(shape.gear(24, { module: 0.1, depth: 0.2, bore: 0.1 }).spec);
  const pitch = Math.PI * 1.2 ** 2 * 0.2;
  assert.ok(gear.volume > pitch * 0.8 && gear.volume < pitch * 1.1, `gear ${gear.volume}`);
  const wire = await buildMesh(shape.tube([[0, 0, 0], [0, 1, 0], [1, 1, 0]], 0.05).spec);
  assert.ok(wire.volume > 0 && wire.volume < Math.PI * 0.0025 * 2.2, `tube ${wire.volume}`);
  const vase = await buildMesh(shape.revolve([[0, 0], [0.5, 0], [0.7, 0.6], [0.3, 1.2], [0, 1.2]], { smooth: 6 }).spec);
  assert.ok(vase.volume > 0.5 && vase.volume < 2, `vase ${vase.volume}`);
  const axle = await buildMesh(shape.gear(24, { bore: 0.2 }).union(shape.cylinder(0.1, 1).rotate(90, 0, 0)).spec);
  assert.ok(axle.volume > gear.volume, 'a boolean with a gear');
});

test('generated sound is audible and repeatable', () => {
  for (const name of ['whoosh', 'impact', 'click', 'pop', 'riser', 'shimmer', 'tick'] as const) {
    const a = sfx(name, 'soft');
    assert.ok(a.some((v) => Math.abs(v) > 0.05), name);
    assert.ok(a.every((v) => Math.abs(v) <= 1.2), name);
    assert.deepEqual(a, sfx(name, 'soft'));
  }
  const [left] = music('drive', 2, themes.aurora.sound);
  assert.ok(left.some((v) => Math.abs(v) > 0.1));
});

test('animations that cannot be evaluated are reported and replaced, wherever they are', () => {
  const plane = { id: 'p', parent: null, isBase: false, rect: [0, 0, 10, 10], box: [0, 0, 10, 10], clips: [], live: false, solid: true, text: null, spec: {
    id: 'p', animate: { x: { keys: [[[0, 1], [1, 2]]] }, opacity: { keys: [[0, 0], [1, 1, 'wobble']] }, y: { keys: [[1, 0], [0, 5]] }, scale: { spin: 90, from: 0 } }, until: null,
  } };
  const at = { position: [0, null, 0], rotation: [0, 0, 0], scale: 1 };
  const model = { ...at, type: 'model', src: 'models/car.ts', props: {}, materials: {}, parts: { wheel: { rotation: [0, 0, 'fast'] } } };
  const spec = { camera: { position: [0, 0, 8], target: [0, 0, 0], fov: null, aperture: 0 }, lighting: 'studio', ground: null, samples: 1, at: 0, look: { tonemap: 'neutral', exposure: 0, glow: 0, flare: 0, streak: 0, ao: 0, aoRadius: 0.5 }, objects: [{ ...at, position: [0, 0, 0], type: 'group', children: [model] }] };
  const { doc, findings } = resolveDocument({
    width: 320, height: 180, fps: 30, theme: themes.aurora, audio: [], findings: [],
    scenes: [{ id: 's', duration: 1, transition: null, effects: {}, camera: { scale: null }, audio: [], layers: [{ kind: 'html', id: 'l', texture: false, planes: [plane] }, { kind: '3d', id: 'd', spec }] }],
  } as never);
  const said = findings.map((f) => `${f.element ?? f.scene}: ${f.message}`).join('\n');
  for (const part of [/camera's scale is not a finite/, /p: The animated x has a point 1 that is not \[time, value\]; write keys/, /animated opacity .*unknown easing "wobble"; use one of: linear/, /animated y .* not in order/,
    /camera's fov/, /position of models\/car\.ts: y is not a finite/, /rotation of "wheel": z is "fast"/]) assert.match(said, part);
  assert.equal(findings.length, 7, said);
  const drawn = doc.scenes[0]!.layers[0]!;
  assert.deepEqual(drawn.kind === 'html' && drawn.planes[0]!.animate, { x: 0, opacity: 1, y: 0, scale: { spin: 90, from: 0 } });
});
