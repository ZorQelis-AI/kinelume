// Slips of the pen in a project: each is named where it was made, and none becomes a wrong picture. Also what must be the
// same on every computer. Needs Chrome.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { documentChecks } from '../src/checks/checks';
import { Session, SessionError } from '../src/engine/session';
import type { Finding } from '../src/shared/types';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-mistakes-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
let count = 0;
const project = (code: string) => {
  const dir = join(folder, String(count++));
  mkdirSync(dir);
  writeFileSync(join(dir, 'package.json'), '{}');
  writeFileSync(join(dir, 'video.tsx'), code);
  return join(dir, 'video.tsx');
};
const NAMES = 'Backdrop, Layer, Mesh, Motion, Music, Particles, Scene, Scene3D, Sfx, Words, World, defineTheme, defineVideo, material, shape, tween';
const video = (body: string, more = '') => project(`import { ${NAMES} } from 'kinelume';\nvoid [${NAMES}];\nexport default defineVideo({ width: 320, height: 180, fps: 10, ${more} render: () => <>${body}</> });\n`);
/** What is said about a video, whether it opens or not. */
async function said(entry: string): Promise<Finding[]> {
  try {
    const session = await Session.open(entry, { gl: 'auto' });
    try { return [...session.findings, ...documentChecks(session.doc)]; } finally { await session.close(); }
  } catch (error) {
    if (error instanceof SessionError) return error.findings;
    throw error;
  }
}
const text = '<Layer><h1 style={{ padding: 60 }}>Text</h1></Layer>';

test('mistakes in a video are named where they are made', { timeout: 240_000 }, async () => {
  const cases: [entry: string, expected: RegExp, level?: Finding['level']][] = [
    [project('export default 5;'), /video\.tsx has no video: it must "export default defineVideo/],
    [project("import { Layer } from 'kinelume';\nexport const other = Layer;"), /video\.tsx has no video/],
    // Thrown while the files load, before there is a video to mount: said at once, not after two minutes of waiting.
    [project('const { at } = undefined as never as { at: number };\nexport default at;'), /The video failed to load:\nTypeError: Cannot destructure property 'at'/],
    [video(`<Scene id="same" duration={1}>${text}</Scene><Scene id="same" duration={1}>${text}</Scene>`), /Two scenes are called "same"/],
    [video(`<Scene id={undefined as never} duration={1}>${text}</Scene>`), /A <Scene> has no id: give each its own/],
    [video(`<Scene id="s" duration={60000000}>${text}</Scene>`), /lasts 60000000 seconds; the longest scene is 12 hours/],
    [video(`<Scene id="a" duration={1}>${text}</Scene><Scene id="b" duration={1} transition={{ type: 'fade', duration: 3 }}>${text}</Scene>`), /takes 3 s, but the scene lasts only 1 s/, 'warning'],
    [video(`<Scene id="s" duration={1} effects={{ blooom: 1 } as never}>${text}</Scene>`), /There is no effect "blooom"/, 'warning'],
    [video(`<Scene id="s" duration={1} effects={{ bloom: NaN }}>${text}</Scene>`), /bloom is not a finite number/],
    [video(`<Scene id="s" duration={1}><Backdrop colors={['banana']} />${text}</Scene>`), /"banana" is not a colour/],
    [video(`<Scene id="s" duration={1}>${text}</Scene>`, "theme: defineTheme({ colors: { bg: 'nightblue' } }),"), /"nightblue" in the theme is not a colour/],
    [video(`<Scene id="s" duration={1}><Particles count={1e9} />${text}</Scene>`), /count is 1000000000: use 0 to 200000/],
    [video(`<Scene id="s" duration={1}>${text}<Sfx sound="whoosh" gain={NaN} /></Scene>`), /The sound whoosh: gain is not a finite number/],
    [video(`<Scene id="s" duration={1}>${text}<Sfx /></Scene>`), /<Sfx> needs a `sound` by name/],
    [video(`<Scene id="s" duration={1}><Layer><Words text={undefined as never} /></Layer></Scene>`), /<Words> needs a `text` to show, not undefined/],
    [video(`<Scene id="s" duration={1}><Scene3D><Mesh geo={{} as never} material={material.matte('#fff')} /></Scene3D></Scene>`), /<Mesh> needs a `geo` made with `shape`/],
    [video(`<Scene id="s" duration={1}><Layer><iframe src="https://example.com" /></Layer></Scene>`), /Blocked a network request to https:\/\/example\.com/],
  ];
  // A world gets its props as they are: a camera made from a missing value sees nothing, and has to say so.
  const world = video(`<Scene id="s" duration={1}><Scene3D><World src="empty.ts" props={{ shots: [{ fill: tween(undefined as never, 1.4), azimuth: tween(0, 9) }] }} /></Scene3D></Scene>`);
  writeFileSync(join(dirname(world), 'empty.ts'), "import { defineWorld } from 'kinelume/world';\nexport default defineWorld(() => ({}));\n");
  cases.push([world, /In the props of empty\.ts, shots\[0\]\.fill has a point 1 that is not \[time, value\]/]);
  const queue = [...cases];
  await Promise.all([0, 1, 2].map(async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [entry, expected, level = 'error'] = next, findings = await said(entry);
      assert.ok(findings.some((f) => f.level === level && expected.test(f.message)), `${expected} (${level}) is missing in ${JSON.stringify(findings.map((f) => [f.level, f.message.slice(0, 200)]))}`);
    }
  }));
});

test('dates, numbers and random names are the same on every computer', { timeout: 120_000 }, async () => {
  const entry = project(`import { Layer, Scene, defineVideo } from 'kinelume';
    const all = () => [(1234567.5).toLocaleString(), new Date(0).toLocaleString(), new Intl.DateTimeFormat().format(), Date().slice(0, 33), new Date().getTimezoneOffset(), crypto.randomUUID(), (1234567).toLocaleString('hi-IN')].join(' | ');
    export default defineVideo({ width: 1920, height: 200, fps: 10, render: () => <Scene id="s" duration={1}><Layer><p>{all()}</p></Layer></Scene> });`);
  const read = async () => {
    const session = await Session.open(entry);
    try { const [layer] = session.doc.scenes[0]!.layers; return layer!.kind === 'html' ? layer!.planes[0]!.text!.content : ''; } finally { await session.close(); }
  };
  const [one, two] = await Promise.all([read(), read()]);
  assert.equal(one, two);
  // Newer versions of Chrome put a narrow space before AM.
  assert.match(one.replace(/\u202f/g, ' '), /^1,234,567\.5 \| 1\/1\/1970, 12:00:00 AM \| 1\/1\/2000 \| Sat Jan 01 2000 00:00:00 GMT\+0000 \| 0 \| [\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12} \| 12,34,567$/);
});

test('colours mean the same in a theme, a backdrop and on a 3D material as in CSS', { timeout: 120_000 }, async () => {
  const session = await Session.open(video(`<Scene id="s" duration={1}><Backdrop type="gradient" colors={['var(--kl-accent)', 'rgb(255 0 0)', '#abc']} /><Scene3D><Mesh geo={shape.box(1, 1, 1)} material={material.matte('oklch(0.628 0.2577 29.23)')} /></Scene3D></Scene>`, "theme: defineTheme({ colors: { accent: 'tomato' } }),"));
  try {
    assert.deepEqual(session.findings, []);
    assert.equal(session.doc.theme.colors.accent, '#ff6347');
    const [backdrop, solid] = session.doc.scenes[0]!.layers;
    assert.deepEqual(backdrop!.kind === 'backdrop' && backdrop!.colors, ['#ff6347', '#ff0000', '#abc']);
    const [box] = solid!.kind === '3d' ? solid!.spec.objects : [], colour = box!.type === 'mesh' ? box!.material.color : '';
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)) as [number, number, number];
    assert.ok(r >= 253 && g <= 3 && b <= 3, `red in oklch is ${colour}`);
  } finally { await session.close(); }
});

test('a scene with more than a thousand moving elements is drawn, and drawn again from the cache', { timeout: 240_000 }, async () => {
  const entry = video(`<Scene id="s" duration={1}><Layer style={{ fontSize: 5 }}>{Array.from({ length: 1300 }, (_, i) => <Motion key={i} as="span">{i % 10} </Motion>)}</Layer></Scene>`);
  const draw = async () => { const session = await Session.open(entry); try { return { picture: await session.png(0), ...session.stats }; } finally { await session.close(); } };
  const first = await draw(), second = await draw();
  assert.ok(first.bakedPlanes >= 1300, `${first.bakedPlanes} photographs`);
  assert.equal(second.bakedPlanes, 0);
  assert.ok(first.picture.equals(second.picture));
});
