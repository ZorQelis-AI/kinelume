// Regression tests for the engine defects found in the audit. Needs Chrome or Edge and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { runChecks } from '../src/checks/checks';
import { Session } from '../src/engine/session';

const here = dirname(fileURLToPath(import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'kinelume-audit-render-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const project = (name: string, source: string) => {
  const dir = join(folder, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'video.tsx'), source);
  return join(dir, 'video.tsx');
};

const tiny = (body: string) => `
  import { Backdrop, Layer, Live, Motion, Scene, Sfx, defineVideo } from 'kinelume';
  export default defineVideo({ width: 480, height: 270, fps: 10, render: () => (
    <Scene id="only" duration={1}>${body}</Scene>
  ) });`;

const frames = (file: string) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', file]).toString().trim());

test('the checker still finds every planted defect', { timeout: 120_000 }, async () => {
  const session = await Session.open(join(here, 'fixtures/defects/video.tsx'));
  try {
    const codes = new Set((await runChecks(session)).map((f) => f.code));
    for (const code of ['contrast', 'missing-asset', 'network', 'static-above-motion', 'text-clipped', 'text-offscreen', 'text-small', 'unknown-cue']) {
      assert.ok(codes.has(code), `expected a "${code}" finding, got ${[...codes].join(', ')}`);
    }
  } finally {
    await session.close();
  }
});

test('contrast is judged against the element\'s own fill, not only what is behind it', { timeout: 120_000 }, async () => {
  const entry = project('contrast', tiny(`
    <Backdrop type="gradient" colors={['#111111', '#111111', '#111111']} />
    <Layer>
      <Motion id="good" style={{ position: 'absolute', left: 40, top: 40, padding: '10px 20px', background: '#f2f2f2', color: '#101010', font: '600 32px sans-serif' }}>Dark ink on a bright pill</Motion>
      <Motion id="bad" style={{ position: 'absolute', left: 40, top: 140, padding: '10px 20px', background: '#f2f2f2', color: '#e4e4e4', font: '600 32px sans-serif' }}>Pale ink on a bright pill</Motion>
    </Layer>`));
  const session = await Session.open(entry);
  try {
    const contrast = (await runChecks(session)).filter((f) => f.code === 'contrast');
    assert.ok(!contrast.some((f) => f.element?.endsWith('good')), 'dark ink on a bright fill is readable');
    assert.ok(contrast.some((f) => f.element?.endsWith('bad')), 'pale ink on a bright fill is not');
  } finally {
    await session.close();
  }
});

test('time, randomness and animation frames come from the render clock, so seeking order does not matter', { timeout: 120_000 }, async () => {
  const entry = project('determinism', tiny(`
    <Layer><Live style={{ position: 'absolute', left: 10, top: 10, font: '700 22px monospace' }}>{({ frame }) => (
      <span>{frame} {Math.random().toFixed(6)} {Date.now() % 100000} {Math.round(performance.now())}</span>
    )}</Live></Layer>`));
  const session = await Session.open(entry);
  try {
    const seven = await session.png(7);
    const two = await session.png(2);
    assert.ok(!seven.equals(two));
    assert.ok(seven.equals(await session.png(7)), 'frame 7 is the same after visiting frame 2');
    assert.ok(two.equals(await session.png(2)));
  } finally {
    await session.close();
  }
});

test('a damaged cache file is photographed again instead of trusted', { timeout: 180_000 }, async () => {
  const entry = project('cache', tiny(`
    <Backdrop type="gradient" />
    <Layer><Motion enter="rise" style={{ position: 'absolute', left: 40, top: 40, font: '700 40px sans-serif' }}>Cached</Motion></Layer>`));
  let first: Buffer;
  { const s = await Session.open(entry); first = await s.png(5); await s.close(); }
  const planes = join(dirname(entry), '.kinelume/cache/planes');
  const files = readdirSync(planes).filter((f) => f.endsWith('.png'));
  assert.ok(files.length > 0);
  for (const f of files) truncateSync(join(planes, f), 20);
  const s = await Session.open(entry);
  try {
    const again = await s.png(5);
    assert.ok(s.stats.bakedPlanes > 0, 'truncated photographs must be rebuilt');
    assert.ok(first.equals(again));
  } finally {
    await s.close();
  }
});

test('the FFmpeg encoder path produces a complete video', { timeout: 180_000 }, async () => {
  const entry = project('ffmpeg', tiny(`
    <Backdrop type="aurora" />
    <Layer><Motion enter="rise" style={{ position: 'absolute', left: 40, top: 40, font: '700 40px sans-serif' }}>Fallback</Motion></Layer>
    <Sfx sound="pop" at={0.2} />`));
  const session = await Session.open(entry, { encoder: 'ffmpeg' });
  try {
    assert.equal(session.encoder, null);
    const out = join(dirname(entry), 'out.mp4');
    await session.render(out);
    assert.equal(frames(out), 10);
  } finally {
    await session.close();
  }
});

test('two renders of one project at the same time do not damage each other, and leave no scratch files', { timeout: 240_000 }, async () => {
  const entry = project('parallel', tiny(`
    <Backdrop type="aurora" />
    <Layer><Motion enter="rise" style={{ position: 'absolute', left: 40, top: 40, font: '700 40px sans-serif' }}>Twins</Motion></Layer>
    <Sfx sound="pop" at={0.2} />`).replace('<Scene id="only" duration={1}>', '<Scene id="only" duration={1}><Music style="cinematic" />').replace('Sfx, defineVideo', 'Sfx, Music, defineVideo'));
  // Three renders of identical content in one process: they share every content-addressed cache file.
  const sessions = await Promise.all([Session.open(entry, { cache: false }), Session.open(entry), Session.open(entry)]);
  const dir = dirname(entry);
  try {
    await Promise.all(sessions.map((s, i) => s.render(join(dir, `r${i}.mp4`))));
    for (let i = 0; i < sessions.length; i++) assert.equal(frames(join(dir, `r${i}.mp4`)), 10, `render ${i}`);
  } finally {
    await Promise.all(sessions.map((s) => s.close()));
  }
  const runs = join(dir, '.kinelume/runs');
  assert.ok(!existsSync(runs) || readdirSync(runs).length === 0, 'per-run scratch folders are removed on close');
});

test('footage is seeked to the exact time of each frame', { timeout: 180_000 }, async () => {
  const entry = project('footage', tiny(`
    <Backdrop type="gradient" />
    <Layer><Video src="clip.mp4" style={{ position: 'absolute', left: 0, top: 0, width: 480, height: 270 }} /></Layer>`).replace("Live, ", "Live, Video, "));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', join(dirname(entry), 'clip.mp4')]);
  const session = await Session.open(entry);
  try {
    assert.deepEqual(session.findings.filter((f) => f.level === 'error'), []);
    const early = await session.png(1);
    const late = await session.png(8);
    assert.ok(!early.equals(late), 'different times show different footage');
    assert.ok(early.equals(await session.png(1)), 'seeking back shows the same footage');
  } finally {
    await session.close();
  }
});
