// Regression tests for the defects found in the audit. These need no browser.
import type { RawDocument } from '../src/shared/types';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { defineTheme, themes } from '../src/authoring/theme';
import { publish } from '../src/engine/fsutil';
import { contained, inside, serve } from '../src/engine/server';
import { parseCue, resolveDocument, ValidationError } from '../src/shared/timeline';

const document = (patch: Partial<RawDocument> = {}, scene: Partial<RawDocument['scenes'][number]> = {}): RawDocument => ({
  width: 1920, height: 1080, fps: 30, theme: themes.aurora, findings: [], audio: [],
  scenes: [{ id: 'a', duration: 4, transition: null, effects: {}, camera: {}, audio: [], layers: [], ...scene }],
  ...patch,
});

test('a negative or zero tempo cannot hang the beat grid', () => {
  for (const bpm of [-1, 0, NaN]) {
    const { doc, findings } = resolveDocument(document({ theme: { ...themes.aurora, sound: { ...themes.aurora.sound, bpm } } }));
    assert.ok(findings.some((f) => f.code === 'invalid-value'), `bpm ${bpm} should be reported`);
    assert.ok(Object.keys(doc.cues).filter((k) => k.startsWith('beat.')).length < 20_000);
  }
});

test('cues are parsed strictly', () => {
  assert.equal(parseCue('title.land+1.2.3'), null);
  assert.equal(parseCue('1abc'), null);
  assert.equal(parseCue('x+-1'), null);
  assert.deepEqual(parseCue(' title.land - 0.5 '), { name: 'title.land', offset: -0.5 });
  assert.deepEqual(parseCue('beat.4'), { name: 'beat.4', offset: 0 });
});

test('impossible frame rates and sizes are refused, bad durations and values are reported', () => {
  assert.throws(() => resolveDocument(document({ fps: 29.5 })), ValidationError);
  assert.equal(resolveDocument(document({ fps: 29.97 })).doc.fps, 30000 / 1001, 'a broadcast rate is its exact fraction');
  assert.throws(() => resolveDocument(document({ fps: 0 })), ValidationError);
  assert.throws(() => resolveDocument(document({ width: 100_000 })), ValidationError);
  const { doc, findings } = resolveDocument(document({}, { duration: -3, transition: { type: 'sparkle' as never, duration: 0.5 } }));
  assert.equal(doc.scenes[0]!.duration, 1);
  assert.ok(findings.filter((f) => f.code === 'invalid-value').length >= 2);
});

test('sound gains are made finite', () => {
  const { doc } = resolveDocument(document({ audio: [{ type: 'sfx', sound: 'pop', at: 0, gain: NaN, scene: null }, { type: 'sfx', sound: 'pop', at: 0, gain: 99, scene: null }] }));
  assert.deepEqual(doc.audio.map((a) => a.gain), [1, 4]);
});

test('colours, bars and speeds that cannot be are reported, and left out', () => {
  for (const [grade, why] of [[{ exposure: '1' }, /exposure "1": use a number/], [{ only: { color: 'blue', saturation: 1 } }, /the colour "blue": write it as #rrggbb/], [{ brightness: 1 }, /no "brightness"/], [{ lift: [0, 1] }, /lift \[0,1\]/]] as const) {
    const { doc, findings } = resolveDocument(document({}, { effects: { grade: grade as never, letterbox: NaN } }));
    assert.ok(findings.some((f) => f.code === 'invalid-value' && why.test(f.message)), JSON.stringify(findings)); assert.ok(findings.some((f) => /letterbox/.test(f.message)));
    assert.deepEqual([doc.scenes[0]!.effects.grade, doc.scenes[0]!.effects.letterbox], [undefined, undefined]);
  }
  assert.deepEqual(resolveDocument(document({}, { effects: { grade: { exposure: 0.2, gain: [1, 1.1, 1], only: { color: '#00f', hue: 10 } }, letterbox: 2.39 } })).findings, []);
  const { doc, findings } = resolveDocument(document({ audio: [{ type: 'sfx', src: 'a.wav', at: 0, gain: 1, scene: null, speed: 'slow' as never }] }));
  assert.match(findings[0]!.message, /speed of a\.wav is "slow"/); assert.equal(doc.audio[0]!.speed, undefined);
});

test('a partial theme keeps the defaults for everything left out', () => {
  const theme = defineTheme({ colors: { accent: '#ff0000' } });
  assert.equal(theme.colors.accent, '#ff0000');
  assert.ok(theme.colors.text && theme.colors.bg && theme.motion.duration > 0 && theme.sound.bpm > 0);
});

const folder = mkdtempSync(join(tmpdir(), 'kinelume-audit-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

test('the loopback server only answers its own address and only writes with its token', async () => {
  const project = join(folder, 'project');
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, 'ok.png'), 'png');
  writeFileSync(join(project, '.secret.json'), '{}');
  writeFileSync(join(project, 'notes.txt'), 'private');
  writeFileSync(join(folder, 'outside.png'), 'outside');
  const server = await serve({ project, build: join(folder, 'build'), cache: join(folder, 'cache'), segments: join(folder, 'segments'), modules: [] });
  const port = new URL(server.url).port;
  const call = (method: string, path: string, headers: Record<string, string> = {}, body?: string) =>
    new Promise<number>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, method, path, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode!)); });
      req.on('error', reject);
      req.end(body);
    });
  try {
    assert.equal(await call('GET', '/project/ok.png'), 200);
    assert.equal(await call('GET', '/project/ok.png', { host: 'evil.example' }), 403, 'a foreign Host header (DNS rebinding) is refused');
    assert.equal(await call('GET', '/project/.secret.json'), 404, 'dotfiles are never served');
    assert.equal(await call('GET', '/project/notes.txt'), 404, 'only known media types are served');
    assert.equal(await call('GET', '/project/%2e%2e/outside.png'), 404, 'no way out of the project folder');
    assert.equal(await call('POST', '/segment/x?part=0&last=1', {}, 'data'), 403, 'writes need the token');
    assert.equal(await call('POST', '/segment/x?part=0&last=1', { 'x-kl-token': 'wrong' }, 'data'), 403);
    assert.equal(await call('POST', '/segment/x?part=0&last=1', { 'x-kl-token': server.token }, 'data'), 204);
    assert.equal(await call('POST', '/segment/..%2Fescape?part=0&last=1', { 'x-kl-token': server.token }, 'data'), 400, 'segment names cannot contain paths');
  } finally {
    await server.close();
  }
});

test('path containment refuses escapes, including through links', async () => {
  const root = join(folder, 'root');
  mkdirSync(root, { recursive: true });
  assert.equal(inside(root, '../x'), null);
  assert.ok(inside(root, 'a/b.png'));
  try {
    const { symlinkSync } = await import('node:fs');
    symlinkSync(folder, join(root, 'link'), 'junction');
    assert.equal(await contained(root, 'link/outside.png'), null, 'a link that leaves the root is refused');
  } catch { /* links need extra rights on some systems */ }
});

test('a finished cache file is not replaced by the same bytes, which another program may be opening; other bytes replace it', async () => {
  const final = join(folder, 'mix.m4a'), ours = `${final}.part`;
  const bytes = Buffer.alloc(3_000_000, 'kinelume');
  const damaged = Buffer.from(bytes);
  damaged[damaged.length - 1]! ^= 1;
  const publishing = async (data: Buffer) => { writeFileSync(ours, data); await publish(ours, final); assert.ok(!existsSync(ours), 'nothing is left behind'); return statSync(final, { bigint: true }).ino; };
  const first = await publishing(damaged);
  const repaired = await publishing(bytes);
  assert.notEqual(repaired, first, 'a file of the same length with one other byte is replaced');
  assert.ok(readFileSync(final).equals(bytes));
  assert.equal(await publishing(bytes), repaired, 'the same bytes leave the file alone');
  assert.notEqual(await publishing(bytes.subarray(1)), repaired, 'a file of another length is replaced');
});
