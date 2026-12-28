// Kiln models in a video: placed with <Model>, moved part by part, looked over by the checker and by `kinelume model`.
// Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runChecks } from '../src/checks/checks';
import { viewModel } from '../src/engine/modelview';
import { Session, SessionError } from '../src/engine/session';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-model-test-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

/** Glowing parts, seen straight on without any light, so that a pixel says exactly what is there. */
const FLAGS = `import { defineModel, finish, form, model, part, repeat } from 'kinelume/kiln';
export default defineModel(({ colour = '#ff0000' }, { theme }) => model({
  arm: model({ flag: part(form.box(1, 1, 0.1), finish.glow(colour, 1, { name: 'flag' })) }).move(-2, 0, 0),
  lamp: part(form.box(1, 1, 0.1).move(2, 0, 0), finish.glow(theme.colors.accent, 1, { name: 'lamp' })),
  dots: repeat(part(form.box(0.4, 0.4, 0.1), finish.glow('#ffffff', 1, { name: 'dot' })), [[0, 1, 0], [0, -1, 0]]),
}));`;

function project(inside: string, files: Record<string, string>) {
  const dir = mkdtempSync(join(folder, 'p-'));
  mkdirSync(join(dir, 'models'));
  writeFileSync(join(dir, 'package.json'), '{"private":true}');
  writeFileSync(join(dir, 'video.tsx'), `import { Model, Scene, Scene3D, Layer, Text3D, Mesh, shape, camera, material, tween, keys, defineTheme, defineVideo } from 'kinelume';
    const theme = defineTheme({ colors: { bg: '#000000', surface: '#000000', text: '#ffffff', muted: '#888888', accent: '#00ff00', accent2: '#ff0000' }, effects: { grain: 0, vignette: 0 } });
    const view = camera.at({ position: [0, 0, 10], fov: 35 });
    export default defineVideo({ width: 320, height: 180, fps: 10, theme, render: () => <Scene id="one" duration={1}>${inside}</Scene> });`);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'models', name), text);
  return join(dir, 'video.tsx');
}
const scene3d = (objects: string, before = '') => `${before}<Scene3D camera={view} lighting="none">${objects}</Scene3D>`;

/** Colours of a frame at places given in scene units: x across, y up. */
function reader(png: Buffer) {
  const rgb = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { input: png });
  const unit = 90 / (10 * Math.tan((17.5 * Math.PI) / 180));
  return (x: number, y: number) => { const i = (Math.round(90 - y * unit) * 320 + Math.round(160 + x * unit)) * 3; return [...rgb.subarray(i, i + 3)].map((v) => (v > 140 ? 1 : 0)).join(''); };
}

test('a model stands in a scene, takes props, and its parts move, turn, vanish and change finish by name', { timeout: 240_000 }, async () => {
  const entry = project(scene3d(`<Model src="models/flags.ts" props={{ colour: '#0000ff' }}
    parts={{ 'arm/flag': { position: [0, tween(0, 2, { duration: 0.5, ease: 'linear' }), 0] }, lamp: { rotation: [0, 0, keys([0, 0], [0.5, 180])], pivot: [1, 0, 0], visible: keys([0, 1], [0.8, 1], [0.81, 0]) } }}
    materials={{ dot: material.emissive('#ff00ff', 1) }} />`), { 'flags.ts': FLAGS });
  const session = await Session.open(entry, { cache: false });
  try {
    const start = reader(await session.png(0));
    assert.deepEqual([start(-2, 0), start(2, 0), start(0, 1), start(0, -1), start(0, 0)], ['001', '010', '101', '101', '000'], 'where the model puts them, in the colours asked for');
    const moved = reader(await session.png(5));
    assert.deepEqual([moved(-2, 0), moved(-2, 2), moved(2, 0), moved(0, 0)], ['000', '001', '000', '010'], 'the flag has risen, the lamp has swung about its pivot');
    assert.equal(reader(await session.png(9))(0, 0), '000', 'and is gone');
    assert.deepEqual((await runChecks(session)).filter((f) => f.level !== 'info'), []);
  } finally {
    await session.close();
  }
});

test('a model can carry a live screen', { timeout: 240_000 }, async () => {
  const entry = project(scene3d(`<Model src="models/phone.ts" materials={{ glass: material.screen('app') }} />`,
    `<Layer id="app" texture width={200} height={100}><div style={{ width: 200, height: 100, background: 'linear-gradient(#ff0000 50%, #0000ff 50%)' }} /></Layer>`), {
    'phone.ts': `import { defineModel, finish, form, model, part } from 'kinelume/kiln';
      export default defineModel(() => model({ screen: part(form.box(4, 2, 0.1), finish.plastic('#111', { name: 'glass' }), { uv: 'plane' }) }));`,
  });
  const session = await Session.open(entry, { cache: false });
  try {
    const at = reader(await session.png(3));
    assert.deepEqual([at(0, 0.6), at(0, -0.6)], ['100', '001'], 'the right way up');
  } finally {
    await session.close();
  }
});

test('mistakes with a model are findings that name what is there', { timeout: 240_000 }, async () => {
  const cases: [string, string, RegExp, string][] = [
    ['parts={{ wing: { scale: 2 } }}', FLAGS, /no part called "wing".*arm, arm\/flag, lamp, dots/, 'world'],
    ['materials={{ gold: material.matte("#fff") }}', FLAGS, /no finish called "gold".*flag, lamp, dot/, 'world'],
    ['', 'export default 3;', /defineModel/, 'world'],
    ['', `import { defineModel, finish, form, model, part } from 'kinelume/kiln'; export default defineModel(() => part(form.grid(1, 1), finish.matte('#fff')));`, /open surface/, 'model-defect'],
  ];
  await Promise.all(cases.map(async ([props, file, message, code]) => {
    const session = await Session.open(project(scene3d(`<Model src="models/a.ts" ${props} />`), { 'a.ts': file }), { cache: false });
    try {
      const found = (await runChecks(session)).find((f) => f.code === code);
      assert.match(found?.message ?? 'nothing found', message);
      assert.equal(found!.scene, 'one');
    } finally {
      await session.close();
    }
  }));
});

test('3D lettering takes a font file of the project; editing the file makes it anew', { timeout: 240_000 }, async () => {
  const entry = project(scene3d(`<Text3D text="IIII" font="./models/face.woff" size={3} bevel={0.02} material={material.emissive('#ffffff', 1)} />`), {});
  const face = (weight: number) => copyFileSync(createRequire(import.meta.url).resolve(`@fontsource/space-grotesk/files/space-grotesk-latin-${weight}-normal.woff`), join(entry, '..', 'models', 'face.woff'));
  const ink = async () => {
    const session = await Session.open(entry);
    try { await session.draw(0); return (await session.measure(null)).mean; } finally { await session.close(); }
  };
  face(300);
  const light = await ink();
  face(700);
  assert.ok(await ink() > light * 1.3, 'a bolder font paints more');
  rmSync(join(entry, '..', 'models', 'face.woff'));
  await assert.rejects(Session.open(entry), (e: Error) => e instanceof SessionError && /Font not found/.test(e.message));
});

test('a model is looked over on its own: views, parts, defects and a GLB', { timeout: 240_000 }, async () => {
  const entry = project('<div>nothing</div>', { 'flags.ts': FLAGS, 'broken.ts': 'export default () => { throw new Error("the wheel is missing"); };' });
  const file = join(entry, '..', 'models', 'flags.ts');
  const { report, findings, sheet, glb } = await viewModel(file, { props: { colour: '#ffff00' }, glb: true, size: 200 });
  assert.deepEqual(report.parts.map((p) => [p.name, p.copies]), [['arm/flag', 1], ['lamp', 1], ['dots', 2]]);
  assert.deepEqual(report.size.map((v) => +v.toFixed(3)), [5, 2.4, 0.1]);
  assert.deepEqual(findings, []);
  assert.deepEqual([sheet!.readUInt32BE(16), sheet!.readUInt32BE(20)], [3 * 206 - 6, 2 * 156 - 6], 'six views');
  assert.equal(glb!.toString('latin1', 0, 4), 'glTF');
  await assert.rejects(viewModel(join(entry, '..', 'models', 'broken.ts')), (e: Error) => e instanceof SessionError && /the wheel is missing/.test(e.message));
});

test('the model in the documentation builds as written, without defects', { timeout: 120_000 }, async () => {
  const text = readFileSync(new URL('../skills/kinelume/references/three-d.md', import.meta.url), 'utf8');
  const code = /```ts\r?\n(\/\/ models\/clock\.ts[\s\S]*?)```/.exec(text)![1]!;
  const entry = project('<div>nothing</div>', { 'clock.ts': code });
  const { report, findings } = await viewModel(join(entry, '..', 'models', 'clock.ts'), { sheet: false });
  assert.deepEqual(findings, []);
  assert.deepEqual(report.parts.map((p) => [p.name, p.copies, p.closed]), [['wheel', 1, true], ['pinion/gear', 1, true], ['bolts', 4, true]]);
});

test('bones by name: a hand reaches a place, its skin goes with it, and a part takes another shape', { timeout: 240_000 }, async () => {
  const arm = `import { defineModel, finish, form, model, part, rig, sdf, skin } from 'kinelume/kiln';
const bones = rig({ upper: { at: [-2, 0, 0] }, fore: { at: [-0.8, 0, 0], from: 'upper' }, hand: { at: [0.4, 0, 0], from: 'fore', to: [0.6, 0, 0] } });
export default defineModel(() => model({
  bones, arm: skin(part(sdf.limb([[-2, 0, 0], [-0.8, 0, 0], [0.6, 0, 0]], 0.2).mesh({ detail: 40 }), finish.glow('#ff0000', 1, { name: 'arm' })), bones),
  face: part(form.box(0.5, 0.5, 0.1).move(2.2, -1.6, 0), finish.glow('#ffffff', 1, { name: 'face' }), { morphs: { up: (p) => { p.y += 2.4; } } }),
}));`;
  const inside = scene3d(`<Model src="models/arm.ts" parts={{ hand: { reach: [-2, keys([0, 0], [0.4, 1.8]), 0], pole: [1, 0.2, 0] }, face: { morphs: { up: keys([0, 0], [0.4, 1]) } } }} />`);
  const session = await Session.open(project(inside, { 'arm.ts': arm }));
  try {
    const before = reader(await session.png(0)), after = reader(await session.png(6));
    assert.deepEqual([after(-2, 1.75), before(2.2, -1.6), before(2.2, 0.8), after(2.2, -1.6), after(2.2, 0.8)], ['100', '111', '000', '000', '111']);
    assert.equal(after(0.3, 0), '000', 'the arm is not where it was drawn');
    assert.notEqual(after(-1.2, 0.8), '000', 'its elbow is out to the side');
  } finally { await session.close(); }
  for (const [parts, message] of [[`{ upper: { reach: [0, 0, 0] } }`, /two bones before it/], [`{ face: { morphs: { grin: 1 } } }`, /no shape called "grin"/]] as const) {
    await assert.rejects(Session.open(project(scene3d(`<Model src="models/arm.ts" parts={${parts}} />`), { 'arm.ts': arm })).then(async (s) => { try { await s.png(0); } finally { await s.close(); } }), (e) => message.test(e instanceof SessionError ? e.findings.map((f) => f.message).join('\n') : String(e)));
  }
});
