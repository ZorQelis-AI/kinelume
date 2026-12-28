// Every output format renders, decodes and has the right pixels, alpha and colour tags. Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Session } from '../src/engine/session';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-formats-'));
const entry = join(folder, 'video.tsx');
// Two scenes (one with a live counter, joined by a fade) and a sound: every path of the pipeline runs.
writeFileSync(entry, `
  import { Layer, Live, Motion, Scene, Sfx, defineVideo, defineTheme } from 'kinelume';
  const theme = defineTheme({ colors: { bg: '#202020' }, effects: {} });
  export default defineVideo({ width: 320, height: 180, fps: 10, theme, render: () => (<>
    <Scene id="one" duration={1}>
      <Layer><Motion enter="fade" duration={0.5} style={{ position: 'absolute', left: 20, top: 110, width: 120, height: 50, background: '#e8542f' }} /></Layer>
      <Sfx sound="pop" at={0.2} />
    </Scene>
    <Scene id="two" duration={1} transition="fade">
      <Layer><Live style={{ position: 'absolute', left: 20, top: 20, color: '#ffffff', font: '700 24px sans-serif' }}>{({ frame }) => <span>n {frame}</span>}</Live></Layer>
    </Scene>
  </>) });`);

let opaque: Session;
let clear: Session;
before(async () => { [opaque, clear] = await Promise.all([Session.open(entry), Session.open(entry, { transparent: true })]); });
after(async () => {
  await Promise.allSettled([opaque?.close(), clear?.close()]);
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const probe = (file: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries',
  'stream=codec_type,codec_name,pix_fmt,nb_read_frames,color_range,color_space,color_primaries,color_transfer:format=duration', '-of', 'json', file]).toString()) as {
  streams: { codec_type: string; codec_name: string; pix_fmt: string; nb_read_frames: string; color_range?: string; color_space?: string; color_primaries?: string; color_transfer?: string }[];
  format: { duration: string };
};
/** RGBA of one pixel of frame `n`. `decoder` forces a decoder (VP9 alpha needs libvpx). */
const pixel = (file: string, n: number, x: number, y: number, decoder: string[] = []) =>
  [...execFileSync('ffmpeg', ['-v', 'error', ...decoder, '-i', file, '-vf', `select=eq(n\\,${n}),format=rgba,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', '-'])];
const near = (actual: number[], expected: number[], tolerance: number, label: string) =>
  assert.ok(actual.every((v, i) => Math.abs(v - expected[i]!) <= tolerance), `${label}: ${actual} vs ${expected}`);

const ORANGE = [232, 84, 47];
const BACKGROUND = [32, 32, 32];

for (const [file, codec, audio, options] of [
  ['default.mp4', 'h264', 'aac', {}],
  ['x264.mp4', 'h264', 'aac', { encoder: 'ffmpeg' as const, crf: 20 }],
  ['hevc.mov', 'hevc', 'aac', { codec: 'h265' as const }],
  ['vp9.webm', 'vp9', 'opus', {}],
  ['av1.mkv', 'av1', 'aac', { codec: 'av1' as const }],
] as const) {
  test(`${file}: every frame, BT.709 limited range, sound, the right colours`, { timeout: 180_000 }, async () => {
    const out = join(folder, file);
    await opaque.render(out, options);
    const info = probe(out);
    const video = info.streams.find((s) => s.codec_type === 'video')!;
    assert.equal(video.codec_name, codec);
    assert.equal(Number(video.nb_read_frames), 20);
    assert.ok(Math.abs(Number(info.format.duration) - 2) < 0.05, `duration ${info.format.duration}`);
    assert.equal(video.pix_fmt, 'yuv420p');
    assert.deepEqual([video.color_range, video.color_space, video.color_primaries], ['tv', 'bt709', 'bt709']);
    assert.equal(info.streams.find((s) => s.codec_type === 'audio')?.codec_name, audio);
    near(pixel(out, 0, 60, 140).slice(0, 3), BACKGROUND, 8, 'the very first frame is itself, not a later one: the box has not faded in');
    near(pixel(out, 9, 60, 140).slice(0, 3), ORANGE, 8, 'the box after its fade-in');
    near(pixel(out, 9, 300, 10).slice(0, 3), BACKGROUND, 8, 'the background');
  });
}

for (const [file, decoder, alphaBits] of [
  ['alpha.webm', ['-c:v', 'libvpx-vp9'], 8],
  ['alpha.mov', [], 8],
  ['alpha.png', [], 8],
] as const) {
  test(`${file}: transparent background, straight alpha, true colours while fading`, { timeout: 180_000 }, async () => {
    const out = join(folder, file);
    const result = await clear.render(out, { transparent: true });
    const first = file.endsWith('.png') ? result.output.replace('%05d', '00001') : out;
    const ninth = file.endsWith('.png') ? result.output.replace('%05d', '00009') : out;
    const at = (path: string, n: number, x: number, y: number) => pixel(path, file.endsWith('.png') ? 0 : n, x, y, [...decoder]);
    assert.equal(at(ninth, 9, 300, 10)[3], 0, 'an empty corner is fully transparent');
    near(at(ninth, 9, 60, 140), [...ORANGE, 255], 6, 'the box, opaque');
    // One frame (0.1 s) into the fade, which runs 0.35 s with an out-cubic ease: opacity 1 - (1 - 0.1/0.35)^3 = 0.64.
    // The colour stays orange (straight alpha) and alpha is partial.
    const fading = at(first, 1, 60, 140);
    near(fading.slice(0, 3), ORANGE, 8, 'colour while fading');
    near([fading[3]!], [Math.round(255 * (1 - (1 - 0.1 / 0.35) ** 3))], 6, `alpha while fading (${alphaBits}-bit)`);
  });
}

test('a transparent GIF and a PNG sequence have one file or one frame per frame', { timeout: 180_000 }, async () => {
  const gif = join(folder, 'loop.gif');
  await clear.render(gif, { transparent: true });
  assert.equal(Number(probe(gif).streams[0]!.nb_read_frames), 20);
  assert.equal(pixel(gif, 9, 300, 10)[3], 0);
  const dir = join(folder, 'frames');
  mkdirSync(dir, { recursive: true });
  // A frame left over from a longer, earlier render is removed; other files are left alone.
  writeFileSync(join(dir, '00020.png'), 'stale');
  writeFileSync(join(dir, 'notes.txt'), 'mine');
  const result = await opaque.render(dir, { format: 'png' });
  assert.equal(result.output, join(dir, '%05d.png'));
  const files = readdirSync(dir).sort();
  assert.deepEqual(files.filter((f) => f.endsWith('.png')).length, 20);
  assert.ok(!existsSync(join(dir, '00020.png')), 'the stale frame is gone');
  assert.ok(files.includes('notes.txt'));
  assert.ok(!files.some((f) => f.startsWith('.kinelume')), 'no scratch folder is left');
});

test('a transparent request is refused by an opaque session, and the reverse', async () => {
  await assert.rejects(opaque.render(join(folder, 'x.webm'), { transparent: true }), /transparent: true/);
  await assert.rejects(clear.render(join(folder, 'x.mp4')), /draws with transparency/);
});

test('progress is reported up to every frame, and a cancelled render leaves the old file and no scratch', { timeout: 180_000 }, async () => {
  const out = join(folder, 'progress.mp4');
  const seen: number[] = [];
  await opaque.render(out, { encoder: 'ffmpeg', crf: 30, onProgress: (p) => seen.push(p.frames) });
  assert.equal(seen.at(-1), 20);
  assert.ok(seen.every((n, i) => i === 0 || n >= seen[i - 1]!), 'progress only grows');
  const earlier = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=size', '-of', 'csv=p=0', out]).toString();

  const controller = new AbortController();
  const cancelled = opaque.render(out, {
    encoder: 'ffmpeg', crf: 31, // a different quality, so nothing comes from the cache
    signal: controller.signal,
    onProgress: (p) => { if (p.frames >= 3) controller.abort(new Error('stop')); },
  });
  await assert.rejects(cancelled, /stop/);
  assert.equal(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=size', '-of', 'csv=p=0', out]).toString(), earlier, 'the earlier video is untouched');
  assert.ok(!readdirSync(folder).some((f) => f.endsWith('.tmp')), 'no temporary output');
  assert.ok(!readdirSync(join(folder, '.kinelume', 'segments')).some((f) => f.endsWith('.part')), 'no partial segment');
  // And the session still works after a cancel.
  await opaque.render(join(folder, 'after.mp4'), { encoder: 'ffmpeg', crf: 31 });
  assert.equal(Number(probe(join(folder, 'after.mp4')).streams.find((s) => s.codec_type === 'video')!.nb_read_frames), 20);
});

test('FFmpeg gets every frame once and in order, also after a cancelled render', { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(folder, 'order-'));
  // The grey level is the frame number, in steps wide enough to survive compression.
  writeFileSync(join(dir, 'video.tsx'), `
    import { Layer, Motion, Scene, defineTheme, defineVideo, tween } from 'kinelume';
    const theme = defineTheme({ colors: { bg: '#000000' }, effects: {} });
    export default defineVideo({ width: 320, height: 180, fps: 10, theme, render: () => (
      <Scene id="ramp" duration={2}><Layer><Motion animate={{ opacity: tween(0, 1, { duration: 1.9, ease: 'linear' }) }} style={{ position: 'absolute', inset: 0, background: '#ffffff' }} /></Layer></Scene>) });`);
  const session = await Session.open(join(dir, 'video.tsx'));
  try {
    const controller = new AbortController();
    await assert.rejects(session.render(join(dir, 'cancelled.mkv'), {
      encoder: 'ffmpeg', crf: 9, signal: controller.signal,
      onProgress: (p) => { if (p.frames >= 12) controller.abort(new Error('stop')); },
    }), /stop/);
    const out = join(dir, 'ramp.mkv');
    await session.render(out, { encoder: 'ffmpeg', crf: 10 });
    const levels = [...execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-vf', 'format=gray,crop=2:2:160:90,scale=1:1', '-f', 'rawvideo', '-'])];
    assert.equal(levels.length, 20);
    assert.ok(levels[0]! < 10 && levels[19]! > 245, `from black to white: ${levels}`);
    assert.ok(levels.every((v, i) => i === 0 || v > levels[i - 1]! + 4), `each frame brighter than the one before: ${levels}`);
  } finally {
    await session.close();
  }
});
