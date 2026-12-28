// End to end: needs Chrome or Edge and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Session } from '../src/engine/session';

/** A one-triangle glTF that turns a quarter circle in one second. */
function spinningTriangle() {
  const floats = [-1, -1, 0, 1, -1, 0, 0, 1.4, 0, /* times */ 0, 1, /* quaternions */ 0, 0, 0, 1, 0, 0, Math.SQRT1_2, Math.SQRT1_2];
  const data = Buffer.from(new Float32Array(floats).buffer);
  return JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ emissiveFactor: [1, 1, 1], doubleSided: true }],
    buffers: [{ byteLength: data.length, uri: `data:application/octet-stream;base64,${data.toString('base64')}` }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 8 }, { buffer: 0, byteOffset: 44, byteLength: 32 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, 0], max: [1, 1.4, 0] },
      { bufferView: 1, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 2, componentType: 5126, count: 2, type: 'VEC4' },
    ],
    animations: [{ name: 'turn', samplers: [{ input: 1, output: 2 }], channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }] }],
  });
}

const folder = mkdtempSync(join(tmpdir(), 'kinelume-test-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

test('a project outside the framework renders glTF animation, live React and sound', { timeout: 240_000 }, async () => {
  writeFileSync(join(folder, 'turn.gltf'), spinningTriangle());
  writeFileSync(join(folder, 'video.tsx'), `
    import { Gltf, Layer, Live, Scene, Scene3D, Sfx, camera, defineVideo } from 'kinelume';
    export default defineVideo({ width: 640, height: 360, fps: 10, render: () => (
      <Scene id="only" duration={1.2}>
        <Scene3D camera={camera.at({ position: [0, 0, 6] })}><Gltf src="turn.gltf" animation="turn" /></Scene3D>
        <Layer><Live style={{ position: 'absolute', left: 20, top: 20, font: '700 40px sans-serif' }}>{({ frame }) => <span>frame {frame}</span>}</Live></Layer>
        <Sfx sound="pop" at={0.2} />
      </Scene>
    ) });`);
  const session = await Session.open(join(folder, 'video.tsx'));
  try {
    assert.deepEqual(session.findings.filter((f) => f.level === 'error'), []);
    const first = await session.png(0);
    const later = await session.png(9);
    assert.ok(!first.equals(later), 'the model and the counter should have changed');
    assert.ok(first.equals(await session.png(0)), 'seeking back gives the same frame');
    const out = join(folder, 'out.mp4');
    await session.render(out);
    const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,nb_frames,duration', '-of', 'csv=p=0', out]).toString();
    assert.match(probe, /h264,1\.200000,12/);
    assert.match(probe, /aac/);
  } finally {
    await session.close();
  }
});

/** Red component of one pixel of a PNG. */
const red = (png: Buffer, x: number, y: number) =>
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-'], { input: png })[0]!;

test('the fallbacks work: a plain HTML file with GSAP, and GSAP inside React', { timeout: 240_000 }, async () => {
  const project = mkdtempSync(join(folder, 'fallback-'));
  writeFileSync(join(project, 'clip.html'), `<!doctype html><body style="margin:0;background:transparent">
    <div id="box" style="position:absolute;left:0;top:40px;width:80px;height:80px;background:#ff0000"></div>
    <script src="/npm/gsap/dist/gsap.min.js"></script>
    <script>window.__timelines = { main: gsap.timeline({ paused: true }).to('#box', { x: 400, duration: 1, ease: 'none' }) };</script></body>`);
  writeFileSync(join(project, 'video.tsx'), `
    import { gsap } from 'gsap';
    import { Gsap, HtmlClip, Layer, Scene, defineVideo, defineTheme } from 'kinelume';
    const theme = defineTheme({ colors: { bg: '#000000', surface: '#000000', text: '#ffffff', muted: '#888888', accent: '#ff0000', accent2: '#ff0000' }, effects: {} });
    export default defineVideo({ width: 640, height: 360, fps: 10, theme, render: () => (
      <Scene id="only" duration={1.1}>
        <Layer><HtmlClip src="clip.html" /></Layer>
        <Layer>
          <Gsap style={{ position: 'absolute', left: 0, top: 220, width: 640, height: 80 }}
            build={(root) => gsap.timeline().to(root.firstElementChild, { x: 400, duration: 1, ease: 'none' })}>
            <div style={{ width: 80, height: 80, background: '#ff0000' }} />
          </Gsap>
        </Layer>
      </Scene>
    ) });`);
  const session = await Session.open(join(project, 'video.tsx'));
  try {
    assert.deepEqual(session.findings.filter((f) => f.level === 'error'), []);
    const start = await session.png(0);
    const middle = await session.png(5);
    for (const y of [80, 260]) {
      // At t=0 the box covers x 0–80; halfway it has moved by 200.
      assert.ok(red(start, 40, y) > 200 && red(start, 240, y) < 40, `start, row ${y}`);
      assert.ok(red(middle, 240, y) > 200 && red(middle, 40, y) < 40, `middle, row ${y}`);
    }
  } finally {
    await session.close();
  }
});
