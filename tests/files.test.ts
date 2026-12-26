// Files that KineLume takes in, keeps and throws away: names, models that share one, the cache and its limit.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { addAsset, tidy } from '../src/engine/assets';
import { atomicWrite } from '../src/engine/fsutil';
import { trimCache } from '../src/engine/tidy';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-files-'));
after(() => rmSync(folder, { recursive: true, force: true }));
const write = (path: string, data: string | Buffer) => { mkdirSync(join(folder, path, '..'), { recursive: true }); writeFileSync(join(folder, path), data); return join(folder, path); };

test('file names keep the letters of every script and nothing that gets in the way', () => {
  for (const [name, want] of [
    ['फिल्म.mp4', 'फिल्म.mp4'], ['映画 01.MOV', '映画-01.mov'], ['été à la plage.png', 'ete-a-la-plage.png'], ['100% sure?.wav', '100-sure.wav'],
    ['.png', 'file.png'], ['...hidden.png', 'hidden.png'], ['???.glb', 'file.glb'], ['a--b.tar.gz', 'a-b.tar.gz'], ['no ending', 'no-ending'],
  ] as const) assert.equal(tidy(name), want, name);
});

test('two models of one name keep their own files, and the same model is brought in once', async () => {
  const project = join(folder, 'project');
  for (const which of ['one', 'two']) {
    write(`${which}/scene.gltf`, JSON.stringify({ asset: { version: '2.0', generator: which }, buffers: [{ uri: 'scene.bin' }], images: [{ uri: 'textures/a%20b.png' }, { uri: '100%.png' }] }));
    write(`${which}/scene.bin`, which); write(`${which}/textures/a b.png`, which); write(`${which}/100%.png`, which);
  }
  const added = [];
  for (const which of ['one', 'two', 'one']) added.push((await addAsset(project, join(folder, which, 'scene.gltf'))).path);
  assert.deepEqual(added, ['models/scene/scene.gltf', 'models/scene-2/scene.gltf', 'models/scene/scene.gltf']);
  for (const [place, which] of [['scene', 'one'], ['scene-2', 'two']] as const) for (const file of ['scene.bin', 'textures/a b.png', '100%.png']) assert.equal(readFileSync(join(project, 'models', place, file), 'utf8'), which);
});

test('the cache drops what was not used for longest, and nothing that was used today', async () => {
  const work = join(folder, 'cache'), old = (days: number) => new Date(Date.now() - days * 24 * 3600 * 1000);
  const files = [['cache/planes/a.png', 9], ['segments/b.h264', 7], ['cache/footage/c.mp4', 5], ['segments/d.h264', 3], ['segments/e.h264', 0]] as const;
  for (const [name, days] of files) { const path = write(`cache/${name}`, Buffer.alloc(1000)); utimesSync(path, old(days), old(days)); }
  mkdirSync(join(work, 'history'), { recursive: true }); writeFileSync(join(work, 'history', 'cut.json'), 'x'); utimesSync(join(work, 'history', 'cut.json'), old(99), old(99));
  const left = () => files.filter(([name]) => existsSync(join(work, name))).map(([name]) => name.at(-5) === '.' ? name.at(-6) : name.split('/').at(-1)![0]).join('');
  assert.equal(await trimCache(work, 5000), 0); assert.equal(left(), 'abcde');
  assert.equal(await trimCache(work, 4000), 2000); assert.equal(left(), 'cde');
  assert.equal(await trimCache(work, 10), 2000); assert.equal(left(), 'e', 'a render that is running may need it');
  assert.ok(existsSync(join(work, 'history', 'cut.json')), 'what was done to edits is no cache');
});

test('a file of the cache is replaced whole, also while others read it', async () => {
  const file = write('atomic/a.json', '"old"');
  await Promise.all([...Array.from({ length: 6 }, () => atomicWrite(file, '"new"')), ...Array.from({ length: 40 }, async () => assert.match(readFileSync(file, 'utf8'), /^"(old|new)"$/))]);
  assert.equal(readFileSync(file, 'utf8'), '"new"');
  assert.deepEqual(readdirSync(join(folder, 'atomic')), ['a.json'], 'nothing is left behind');
});
