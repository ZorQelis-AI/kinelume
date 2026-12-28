// Props, schemas, calculated formats, batch rendering and the Node API. Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { checkVideo, renderStill, renderVideo, Session, SessionError, validateProps } from '../src/node';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = mkdtempSync(join(tmpdir(), 'kinelume-props-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const entry = join(folder, 'video.tsx');
// A Standard Schema written by hand (what zod or valibot provide), a calculated format, and a live scene that reads props.
writeFileSync(entry, `
  import { Backdrop, Layer, Live, Motion, Scene, defineVideo, useVideo } from 'kinelume';
  type P = { name: string; count: number; vertical?: boolean };
  const schema = { '~standard': { version: 1, vendor: 'test', validate: (value: any) => {
    const issues = [];
    if (typeof value.name !== 'string' || !value.name) issues.push({ message: 'must be a non-empty string', path: ['name'] });
    if (!Number.isInteger(value.count) || value.count < 0) issues.push({ message: 'must be a whole number', path: [{ key: 'count' }] });
    return issues.length ? { issues } : { value };
  } } } as const;
  function Name() { return <>{String(useVideo().props.name)}</>; }
  export default defineVideo<P>({
    width: 320, height: 180, fps: 10, props: { name: 'Ada', count: 3 }, schema,
    calculate: (p) => (p.vertical ? { width: 180, height: 320 } : {}),
    render: (p) => (<>
      <Scene id="intro" duration={1}><Backdrop type="gradient" /><Layer><Motion style={{ position: 'absolute', left: 20, top: 20, color: '#fff', font: '700 24px sans-serif' }}>Welcome</Motion></Layer></Scene>
      <Scene id="card" duration={1}><Backdrop type="gradient" /><Layer><Motion id="hello" style={{ position: 'absolute', left: 20, top: 20, color: '#fff', font: '700 24px sans-serif' }}>Hi <Name /></Motion></Layer></Scene>
      <Scene id="count" duration={1}><Backdrop type="gradient" /><Layer><Live style={{ position: 'absolute', left: 20, top: 20, color: '#fff', font: '700 24px sans-serif' }}>{({ progress }) => <span>{Math.round(progress * p.count)}/{p.count}</span>}</Live></Layer></Scene>
    </>),
  });`);

test('props reach the picture, and a different value gives a different frame', { timeout: 180_000 }, async () => {
  const ada = await renderStill(entry, 1.5);
  const grace = await renderStill(entry, 1.5, undefined, { props: { name: 'Grace' } });
  assert.ok(!ada.equals(grace));
  assert.ok(ada.equals(await renderStill(entry, 1.5, undefined, { props: { name: 'Ada' } })), 'explicit defaults equal the defaults');
});

test('invalid props are invalid-props findings with their paths, from a Standard Schema', { timeout: 180_000 }, async () => {
  await assert.rejects(Session.open(entry, { props: { name: '', count: -1 } }), (error: unknown) => {
    assert.ok(error instanceof SessionError);
    const found = error.findings.filter((f) => f.code === 'invalid-props').map((f) => `${f.element}: ${f.message}`);
    assert.deepEqual(found.sort(), ['count: must be a whole number', 'name: must be a non-empty string']);
    return true;
  });
  const verdicts = await validateProps(entry, [{ name: 'Ok', count: 1 }, { count: 'x' }, []]);
  assert.equal(verdicts[0]!.length, 0);
  assert.equal(verdicts[1]!.length, 1, 'a missing name falls back to the default; only count is wrong');
  assert.equal(verdicts[2]![0]!.code, 'invalid-props', 'an array is not props');
});

test('calculate() changes the size; checks see the calculated video', { timeout: 180_000 }, async () => {
  const session = await Session.open(entry, { props: { vertical: true } });
  try {
    assert.deepEqual([session.doc.width, session.doc.height], [180, 320]);
  } finally {
    await session.close();
  }
  const findings = await checkVideo(entry, { props: { vertical: true } });
  assert.ok(!findings.some((f) => f.level === 'error'), JSON.stringify(findings));
});

test('reload keeps the session and reuses every scene the props do not touch', { timeout: 240_000 }, async () => {
  const session = await Session.open(entry, { props: { name: 'One', count: 2 } });
  try {
    await session.render(join(folder, 'one.mp4'));
    assert.equal(session.stats.renderedSegments, 3);
    await session.reload({ name: 'Two', count: 2 });
    await session.render(join(folder, 'two.mp4'));
    // The intro does not depend on the props; the card's markup does; the live scene may read them.
    assert.equal(session.stats.cachedSegments, 1);
    assert.equal(session.stats.renderedSegments, 2);
    await session.reload({ name: 'Two', count: 2 });
    await session.render(join(folder, 'two-again.mp4'));
    assert.equal(session.stats.cachedSegments, 3, 'the same props are all cached');
  } finally {
    await session.close();
  }
});

test('renderVideo renders with props and reports progress; cancelling rejects', { timeout: 240_000 }, async () => {
  const frames: number[] = [];
  const result = await renderVideo(entry, join(folder, 'api.webm'), { props: { name: 'Api' }, onProgress: (p) => frames.push(p.frames), cache: false });
  assert.equal(result.plan.codec, 'vp9');
  assert.equal(frames.at(-1), 30);
  const controller = new AbortController();
  controller.abort(new Error('cancelled early'));
  await assert.rejects(renderVideo(entry, join(folder, 'never.mp4'), { signal: controller.signal }), /cancelled early/);
  assert.ok(!existsSync(join(folder, 'never.mp4')));
});

const cli = (...args: string[]) => spawnSync(process.execPath, [join(root, 'bin/kinelume.mjs'), ...args], { encoding: 'utf8', timeout: 300_000 });

test('--batch checks every row first and renders nothing when any is invalid', { timeout: 240_000 }, () => {
  const rows = join(folder, 'bad.json');
  writeFileSync(rows, JSON.stringify([{ name: 'Ok', count: 1 }, { name: '', count: 1 }, { name: 'Bad', count: -1 }]));
  const out = cli('render', entry, '--batch', rows, '-o', join(folder, 'bad-out', '{index}.mp4'), '--json');
  assert.equal(out.status, 1);
  const report = JSON.parse(out.stdout);
  assert.deepEqual(report.rows.map((r: { index: number }) => r.index), [2, 3]);
  assert.ok(!existsSync(join(folder, 'bad-out')), 'nothing was rendered');
});

test('--batch renders one file per row, named from the props, and JSON Lines works too', { timeout: 300_000 }, () => {
  const rows = join(folder, 'rows.jsonl');
  writeFileSync(rows, ['{"name":"Ada","count":2}', '{"name":"Lin/../us","count":4,"vertical":true}', ''].join('\n'));
  const dir = join(folder, 'batch');
  const out = cli('render', entry, '--batch', rows, '-o', join(dir, '{index}-{name}.mp4'), '--no-check', '--json');
  assert.equal(out.status, 0, out.stdout + out.stderr);
  const report = JSON.parse(out.stdout) as { ok: boolean; rows: { out: string; ok: boolean }[] };
  assert.ok(report.ok);
  assert.deepEqual(readdirSync(dir).sort(), ['1-Ada.mp4', '2-Lin-..-us.mp4'], 'a slash in a value cannot leave the folder');
  const size = (file: string) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', join(dir, file)]).toString().trim();
  assert.equal(size('1-Ada.mp4'), '320,180');
  assert.equal(size('2-Lin-..-us.mp4'), '180,320');
});

test('a batch whose names collide, or name a missing field, is refused before rendering', () => {
  const rows = join(folder, 'same.json');
  writeFileSync(rows, JSON.stringify([{ name: 'A', count: 1 }, { name: 'A', count: 2 }]));
  const clash = cli('render', entry, '--batch', rows, '-o', join(folder, 'x', '{name}.mp4'));
  assert.equal(clash.status, 2);
  assert.match(clash.stderr, /Two rows would write/);
  const missing = cli('render', entry, '--batch', rows, '-o', join(folder, 'x', '{title}.mp4'));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /no value for \{title\}/);
  mkdirSync(join(folder, 'x'), { recursive: true });
  assert.equal(readdirSync(join(folder, 'x')).length, 0);
});

test('a program given to node on its command line can render a video with sound', { timeout: 120_000 }, () => {
  const dir = mkdtempSync(join(folder, 'inline-'));
  writeFileSync(join(dir, 'video.tsx'), `import { Backdrop, Live, Layer, Scene, Sfx, defineVideo, ease } from 'kinelume';
    export default defineVideo({ width: 160, height: 90, fps: 10, render: () => <Scene id="a" duration={0.5}><Backdrop type="gradient" /><Layer><Live>{({ progress }) => <b style={{ opacity: ease('outCubic', progress) }}>hi</b>}</Live></Layer><Sfx sound="click" at={0.1} /></Scene> });`);
  const program = `import { renderVideo } from 'kinelume/node'; await renderVideo(${JSON.stringify(join(dir, 'video.tsx'))}, ${JSON.stringify(join(dir, 'a.mp4'))}, { log: () => {} });`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', program], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(statSync(join(dir, 'a.mp4')).size > 1000);
});
