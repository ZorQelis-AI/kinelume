// The command line as a user and an agent meet it: errors are short, JSON is always JSON. Some tests need Chrome.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = mkdtempSync(join(tmpdir(), 'kinelume-cli-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const cli = (...args: string[]) => spawnSync(process.execPath, [join(root, 'bin/kinelume.mjs'), ...args], { encoding: 'utf8', timeout: 180_000 });

test('an unknown option is a one-line usage error with exit code 2, not a stack trace', () => {
  const out = cli('render', 'x.tsx', '--bogus');
  assert.equal(out.status, 2);
  assert.match(out.stderr, /Unknown option '--bogus'/);
  assert.doesNotMatch(out.stderr, /at .*node:internal/);
});

test('an unknown command and a bad value are usage errors', () => {
  assert.equal(cli('rendr', 'x.tsx').status, 2);
  const bad = cli('render', join(root, 'examples/showcase'), '--encoder', 'gpu');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--encoder must be auto, webcodecs, ffmpeg/);
});

test('with --json a failure is still JSON', () => {
  const missing = cli('info', join(folder, 'nope.tsx'), '--json');
  assert.equal(missing.status, 2);
  const report = JSON.parse(missing.stdout);
  assert.equal(report.ok, false);
  assert.equal(report.findings[0].code, 'usage');
});

test('check --json on a project that does not compile prints the findings list', { timeout: 120_000 }, () => {
  const dir = join(folder, 'broken');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'video.tsx'), `import { Scene, defineVideo } from 'kinelume';\nexport default defineVideo({ render: () => <Scene id="a" duration={1}> });\n`);
  const out = cli('check', dir, '--json');
  assert.equal(out.status, 1);
  const findings = JSON.parse(out.stdout) as { code: string; element?: string }[];
  assert.ok(Array.isArray(findings));
  assert.ok(findings.some((f) => f.code === 'build' && /^video\.tsx:2:/.test(f.element ?? '')), out.stdout);
});

test('a folder is accepted in place of its video.tsx', { timeout: 180_000 }, () => {
  const dir = join(folder, 'folder');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'video.tsx'), `
    import { Backdrop, Layer, Motion, Scene, defineVideo } from 'kinelume';
    export default defineVideo({ width: 320, height: 180, fps: 10, render: () => (
      <Scene id="a" duration={1}><Backdrop type="gradient" /><Layer><Motion style={{ position: 'absolute', left: 20, top: 20, color: '#fff', font: '700 30px sans-serif' }}>Folder</Motion></Layer></Scene>
    ) });`);
  const out = cli('info', dir, '--json');
  assert.equal(out.status, 0, out.stderr);
  const info = JSON.parse(out.stdout);
  assert.equal(info.frames, 10);
  assert.equal(info.scenes[0].id, 'a');
});

test('still takes a scale, sheet a stretch of time, and model shows a Kiln file', { timeout: 180_000 }, () => {
  const dir = join(folder, 'looks');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'video.tsx'), `import { Backdrop, Scene, defineVideo } from 'kinelume';
    export default defineVideo({ width: 320, height: 180, fps: 10, render: () => <Scene id="a" duration={1}><Backdrop type="gradient" /></Scene> });`);
  writeFileSync(join(dir, 'cube.ts'), "import { defineModel, form, model } from 'kinelume/kiln'; export default defineModel(() => model({ cube: form.box(1, 2, 3) }));");
  const size = (file: string) => { const png = readFileSync(join(dir, file)); return [png.readUInt32BE(16), png.readUInt32BE(20)]; };
  const good = (...args: string[]) => { const out = cli(...args); assert.equal(out.status, 0, out.stderr); return out.stdout; };
  good('still', dir, '--at', '0.5', '--scale', '2', '-o', join(dir, 'big.png'));
  assert.deepEqual(size('big.png'), [640, 360]);
  good('sheet', dir, '--count', '2', '--from', 'a.start', '--to', '0.5', '-o', join(dir, 'sheet.png'));
  assert.deepEqual(size('sheet.png'), [2 * 646 - 6, 360]);
  const report = JSON.parse(good('model', join(dir, 'cube.ts'), '-o', join(dir, 'cube.glb'), '--json'));
  assert.deepEqual([report.size, report.triangles, report.parts[0].closed], [[1, 2, 3], 12, true]);
  assert.equal(readFileSync(join(dir, 'cube.glb')).toString('latin1', 0, 4), 'glTF');
  for (const wrong of [['still', dir, '--scale', '9'], ['still', dir, '--scale', '2', '--draft'], ['sheet', dir, '--from', '2'], ['model', join(dir, 'cube.ts'), '-o', 'x.fbx']]) assert.equal(cli(...wrong).status, 2, wrong.join(' '));
});

test('props come as name=value, as JSON, and from files however Windows writes them', { timeout: 180_000 }, () => {
  const dir = join(folder, 'props');
  mkdirSync(dir);
  writeFileSync(join(dir, 'package.json'), '{}');
  writeFileSync(join(dir, 'video.tsx'), "import { Layer, Scene, defineVideo } from 'kinelume';\nexport default defineVideo<{ name: string; count: number }>({ width: 320, height: 180, props: { name: 'Ada', count: 1 }, render: (p) => <Scene id={`${p.name}-${typeof p.count}-${p.count}`.replace(/[^\\w-]/g, '_')} duration={1}><Layer><h1>{p.name}</h1></Layer></Scene> });\n");
  writeFileSync(join(dir, 'bom.json'), '\uFEFF{"name":"bom","count":2}');
  writeFileSync(join(dir, 'wide.json'), Buffer.from('\uFEFF{"name":"wide","count":3}', 'utf16le'));
  const scene = (...given: string[]) => { const out = cli('info', dir, '--json', ...given.flatMap((p) => ['--props', p])); assert.equal(out.status, 0, out.stdout + out.stderr); return (JSON.parse(out.stdout) as { scenes: { id: string }[] }).scenes[0]!.id; };
  assert.equal(scene('name=Grace Hopper'), 'Grace_Hopper-number-1');
  assert.equal(scene('{"name":"json"}', 'count=7'), 'json-number-7');
  assert.equal(scene(join(dir, 'bom.json')), 'bom-number-2');
  assert.equal(scene(join(dir, 'wide.json')), 'wide-number-3');
  // What Windows PowerShell leaves of '{"name":"Grace"}'.
  const bare = cli('info', dir, '--props', '{name:Grace}');
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /arrived without its quotes.*name=value/s);
});

test('a still is the kind of picture that its name says, and the command ends when it is written', { timeout: 180_000 }, () => {
  const dir = join(folder, 'props');
  for (const [name, magic] of [['a.jpg', 'ffd8ff'], ['a.png', '89504e47'], ['a.webp', '52494646']] as const) {
    const out = cli('still', dir, '-o', join(folder, name));
    assert.equal(out.status, 0, out.stderr);
    assert.ok(readFileSync(join(folder, name)).toString('hex').startsWith(magic), name);
  }
  const bad = cli('still', dir, '-o', join(folder, 'a.bmp'));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /\.png, \.jpg, \.jpeg, \.webp/);
});
