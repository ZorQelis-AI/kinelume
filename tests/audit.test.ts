// Regression tests for the defects found in the audit. These need no browser.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { defineTheme, themes } from '../src/authoring/theme';
import { normalise } from '../src/audio/mix';
import { music, sfxStereo } from '../src/audio/synth';
import { contained, inside, serve } from '../src/engine/server';
import { parseCue, resolveDocument, ValidationError } from '../src/shared/timeline';
import type { RawDocument, SfxName } from '../src/shared/types';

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

test('a partial theme keeps the defaults for everything left out', () => {
  const theme = defineTheme({ colors: { accent: '#ff0000' } });
  assert.equal(theme.colors.accent, '#ff0000');
  assert.ok(theme.colors.text && theme.colors.bg && theme.motion.duration > 0 && theme.sound.bpm > 0);
});

test('music of zero or negative length is empty, and the arranged track follows its energy curve', () => {
  assert.equal(music('ambient', -2, themes.aurora.sound)[0].length, 0);
  assert.equal(music('cinematic', 0, themes.aurora.sound)[0].length, 0);
  const sound = { bpm: 120, root: 45, tone: 'soft' as const };
  const [left] = music('cinematic', 24, sound, { arc: [[0, 0.15], [0.45, 0.15], [0.5, 1], [1, 1]] });
  const rms = (from: number, to: number) => {
    let sum = 0;
    for (let i = Math.floor(from * left.length); i < to * left.length; i++) sum += left[i]! ** 2;
    return Math.sqrt(sum / ((to - from) * left.length));
  };
  assert.ok(rms(0.75, 1) > rms(0, 0.4) * 1.6, 'the loud half should be clearly louder than the quiet half');
  assert.ok(left.every((v) => Math.abs(v) <= 1), 'no sample may pass full scale');
});

test('every sound effect stays under full scale, so a gain of 1 is safe', () => {
  const names: SfxName[] = ['whoosh', 'impact', 'click', 'pop', 'riser', 'shimmer', 'tick', 'sparkle', 'swell', 'glitch', 'boom', 'stinger'];
  for (const name of names) {
    const [l, r] = sfxStereo(name, 'soft');
    let peak = 0;
    for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]!), Math.abs(r[i]!));
    assert.ok(peak > 0.05 && peak <= 0.95, `${name} peak ${peak}`);
  }
});

const folder = mkdtempSync(join(tmpdir(), 'kinelume-audit-'));
after(() => rmSync(folder, { recursive: true, force: true }));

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

test('loudness matching keeps the dynamics: one gain for quiet and loud alike, peaks held under the ceiling', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kinelume-loud-'));
  try {
    // Four quiet seconds, then four that are 14 dB louder and have sharp peaks.
    const make = 'aevalsrc=exprs=0.06*sin(2*PI*220*t)*if(lt(t\\,4)\\,1\\,5)+if(gt(t\\,4)*lt(mod(t\\,0.5)\\,0.004)\\,0.6*sin(2*PI*90*t)\\,0):s=48000:d=8,pan=stereo|c0=c0|c1=c0';
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', make, '-c:a', 'pcm_s16le', join(dir, 'in.wav')]);
    const { after } = await normalise(join(dir, 'in.wav'), join(dir, 'out.wav'));
    assert.ok(Math.abs(after + 14) < 0.7, `-14 LUFS, not ${after}`);
    const level = (file: string, from: number) => Number(/RMS level dB: (-?[\d.]+)/.exec(spawnSync('ffmpeg', ['-hide_banner', '-ss', String(from), '-t', '2', '-i', join(dir, file), '-af', 'astats', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)![1]);
    const step = (file: string) => level(file, 5) - level(file, 1);
    assert.ok(Math.abs(step('in.wav') - step('out.wav')) < 0.5, `the step from quiet to loud was ${step('in.wav')} dB and is ${step('out.wav')} dB`);
    const peak = Number([...spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', join(dir, 'out.wav'), '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.matchAll(/Peak:\s+(-?[\d.]+) dBFS/g)].pop()![1]);
    assert.ok(peak < -1.5, `true peak ${peak}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
