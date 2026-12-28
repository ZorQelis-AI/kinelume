// Live elements drawn straight into the compositor's canvas (Chrome's HTML-in-canvas) must look like their
// photographs, fall back to photographs where they cannot, and keep every frame independent. Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Session } from '../src/engine/session';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-live-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

/** Opens a session with KINELUME_LIVE set to `mode` (undefined: the default). */
async function open(entry: string, mode?: string) {
  const before = process.env.KINELUME_LIVE;
  if (mode === undefined) delete process.env.KINELUME_LIVE;
  else process.env.KINELUME_LIVE = mode;
  try {
    return await Session.open(entry, { cache: false });
  } finally {
    if (before === undefined) delete process.env.KINELUME_LIVE;
    else process.env.KINELUME_LIVE = before;
  }
}

/** PSNR of two PNGs in dB (Infinity when identical). */
const measure = (a: Buffer, b: Buffer) => {
  const one = join(folder, 'a.png');
  const two = join(folder, 'b.png');
  writeFileSync(one, a);
  writeFileSync(two, b);
  const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', one, '-i', two, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const value = /average:(inf|[0-9.]+)/.exec(log)?.[1];
  return value === 'inf' ? Infinity : Number(value);
};

const video = (extra = '') => {
  const dir = mkdtempSync(join(folder, 'v-'));
  writeFileSync(join(dir, 'package.json'), '{"private":true}');
  writeFileSync(join(dir, 'video.tsx'), `
    import { Layer, Live, Motion, Scene, defineTheme, defineVideo } from 'kinelume';
    const theme = defineTheme({ colors: { bg: '#141a2e', surface: '#1f2742', text: '#f4f5fb', accent: '#e8542f' }, effects: { grain: 0, vignette: 0 } });
    const Counter = () => (
      <Live style={{ position: 'absolute', left: 30, top: 30, ${extra} font: '700 34px sans-serif', color: '#f4f5fb' }}>
        {({ time }) => (<div>
          <div>{(time * 1234).toFixed(0).padStart(5, '0')}</div>
          <div style={{ width: 40 + time * 120, height: 14, marginTop: 8, borderRadius: 7, background: 'linear-gradient(90deg, #e8542f, #ffb347)' }} />
        </div>)}
      </Live>
    );
    export default defineVideo({ width: 480, height: 270, fps: 10, theme, render: () => (<>
      <Scene id="one" duration={1}>
        <Layer><Motion enter="rise" style={{ position: 'absolute', right: 30, bottom: 30, width: 90, height: 60, borderRadius: 12, background: '#e8542f' }} /></Layer>
        <Layer><Counter /></Layer>
      </Scene>
      <Scene id="two" duration={1} transition="fade"><Layer><Counter /></Layer></Scene>
    </>) });`);
  return join(dir, 'video.tsx');
};

test('live planes drawn in the canvas look like their photographs, also across a transition', { timeout: 240_000 }, async (t) => {
  const entry = video();
  const canvas = await open(entry);
  try {
    if (await canvas.resolveLive() !== 'canvas') return t.skip(`this Chrome cannot draw elements into a canvas (${canvas.gpu})`);
    const photographed = await open(entry, 'screenshot');
    try {
      assert.equal(await photographed.resolveLive(), 'screenshot');
      // In order, out of order and repeated: a drawn frame depends only on its own time.
      for (const frame of [0, 4, 9, 11, 13, 19, 4]) {
        const a = await canvas.png(frame);
        const b = await photographed.png(frame);
        const db = measure(a, b);
        assert.ok(db > 38, `frame ${frame}: ${db.toFixed(1)} dB between the drawn and the photographed frame`);
      }
      assert.ok((await canvas.png(7)).equals(await canvas.png(7)), 'the same frame twice is the same picture');
      assert.deepEqual(canvas.findings.filter((f) => f.level === 'error'), []);
    } finally {
      await photographed.close();
    }
  } finally {
    await canvas.close();
  }
});

test('a video renders with live planes drawn in the canvas, and changes every frame', { timeout: 240_000 }, async (t) => {
  const entry = video();
  const session = await open(entry);
  try {
    if (await session.resolveLive() !== 'canvas') return t.skip('this Chrome cannot draw elements into a canvas');
    const out = join(folder, 'drawn.mp4');
    await session.render(out);
    assert.ok(session.stats.liveCaptures >= 20, `${session.stats.liveCaptures} live planes drawn`);
    const frames = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-select_streams', 'v', '-of', 'csv=p=0', out]).toString().trim();
    assert.equal(frames, '20');
  } finally {
    await session.close();
  }
});

test('a live element whose layout depends on the window size is photographed instead', { timeout: 240_000 }, async () => {
  const session = await open(video("width: '40vw',"));
  try {
    assert.equal(await session.resolveLive(), 'screenshot');
    assert.ok((await session.png(3)).length > 0);
  } finally {
    await session.close();
  }
});

test('KINELUME_LIVE=screenshot always photographs', { timeout: 240_000 }, async () => {
  const session = await open(video(), 'screenshot');
  try {
    assert.equal(await session.resolveLive(), 'screenshot');
  } finally {
    await session.close();
  }
});
