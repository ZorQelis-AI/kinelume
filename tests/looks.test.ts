// Transitions, easings and the sound of footage. Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { normalise } from '../src/audio/mix';
import { Session, SessionError } from '../src/engine/session';
import { ease, easingProblem, type EaseName } from '../src/shared/anim';
import { TRANSITIONS } from '../src/shared/timeline';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-looks-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
function project(body: string, files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(folder, 'p-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  writeFileSync(join(dir, 'video.tsx'), body);
  return join(dir, 'video.tsx');
}

test('every easing runs from 0 to 1, and cubic-bezier matches CSS', () => {
  const names = ['linear', 'hold', 'inSine', 'outSine', 'inOutSine', 'inQuad', 'outQuad', 'inOutQuad', 'inCubic', 'outCubic', 'inOutCubic', 'inQuart', 'outQuart', 'inOutQuart', 'inExpo', 'outExpo', 'inOutExpo', 'inCirc', 'outCirc', 'inOutCirc', 'inBack', 'outBack', 'inOutBack', 'outElastic', 'outBounce', 'spring'] satisfies EaseName[];
  for (const name of names) {
    assert.equal(easingProblem(name), null);
    assert.ok(Math.abs(ease(name, 0)) < 1e-9 && Math.abs(ease(name, 1) - 1) < 1e-9, name);
    for (let i = 1; i < 1000; i++) if (name !== 'hold') assert.ok(Math.abs(ease(name, i / 1000) - ease(name, (i - 1) / 1000)) < 0.05, `${name} never jumps`);
  }
  // CSS "ease" at a quarter, half and three quarters, as browsers compute it.
  for (const [p, value] of [[0.25, 0.4085], [0.5, 0.8024], [0.75, 0.9605]] as const) assert.ok(Math.abs(ease([0.25, 0.1, 0.25, 1], p) - value) < 0.0005, `${p}: ${ease([0.25, 0.1, 0.25, 1], p)}`);
  assert.match(easingProblem([2, 0, 1, 1])!, /four numbers/);
  assert.match(easingProblem('toString')!, /unknown easing/);
});

const FLAT = (transition: string) => `import { Layer, Scene, defineTheme, defineVideo } from 'kinelume';
const theme = defineTheme({ colors: { bg: '#00ff00', surface: '#000000', text: '#ffffff', muted: '#888888', accent: '#ff0000', accent2: '#ff0000' }, effects: { grain: 0, vignette: 0 } });
const Fill = ({ c }) => <Layer style={{ background: c }} />;
${transition}
export default defineVideo({ width: 160, height: 90, fps: 10, theme, render: () => <><Scene id="a" duration={1}><Fill c="#ff0000" /></Scene>
  {list.map((t, i) => <Scene key={i} id={'s' + i} duration={2} transition={{ duration: 1, ease: 'linear', ...t }}><Fill c={i % 2 ? '#ff0000' : '#0000ff'} /></Scene>)}</> });`;
/** Share of a frame that is blue, by columns: left half and right half. */
function halves(png: Buffer): [left: number, right: number] {
  const rgb = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', 'scale=2:1:flags=area', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { input: png });
  return [rgb[2]! / 255, rgb[5]! / 255];
}

test('every transition begins with the old scene, ends with the new one, and is on its way in between', { timeout: 240_000 }, async () => {
  const melt = 'uniform float edge; // = 0.5\nvec4 transition(vec2 uv) { return uv.x < progress * edge * 2.0 ? getToColor(uv) : getFromColor(uv); }';
  const session = await Session.open(project(FLAT(`import melt from './melt.glsl';
    const list = [...${JSON.stringify(TRANSITIONS)}.map((type) => ({ type })), { type: 'glsl', glsl: melt }, { type: 'glsl', glsl: melt, params: { edge: 1 } }, { type: 'push', direction: 'right' }, { type: 'wipe', direction: 'left' }];`), { 'melt.glsl': melt }), { cache: false });
  try {
    assert.deepEqual(session.findings.filter((f) => f.level === 'error'), []);
    const at = async (scene: number, frame: number) => { const [l, r] = halves(await session.png(10 + scene * 20 + frame)); return scene % 2 ? [1 - l, 1 - r] as const : [l, r] as const; };
    for (const [i, type] of [...TRANSITIONS, 'glsl', 'glsl with a value', 'push right', 'wipe left'].entries()) {
      const [start, middle, end] = [await at(i, 0), await at(i, 5), await at(i, 12)];
      assert.ok(Math.max(...start) < 0.03, `${type} starts with the old scene: ${start}`);
      assert.ok(Math.min(...end) > 0.97, `${type} ends with the new scene: ${end}`);
      if (type === 'glsl with a value') assert.ok(Math.min(...middle) > 0.9, 'its parameter is used');
      else if (type !== 'dip') assert.ok(middle[0] + middle[1] > 0.1 && middle[0] + middle[1] < 1.95, `${type} is under way: ${middle}`);
      if (type === 'push' || type === 'slide' || type === 'whip') assert.ok(middle[1] > middle[0] + 0.3, `${type} comes in from the right: ${middle}`);
      if (type === 'push right' || type === 'wipe') assert.ok(middle[0] > middle[1] + 0.3, `${type} comes in from the left: ${middle}`);
      if (type === 'wipe left') assert.ok(middle[1] > middle[0] + 0.3, `${type}: ${middle}`);
    }
  } finally {
    await session.close();
  }
});

test('a transition shader that cannot be used is reported', { timeout: 120_000 }, async () => {
  const wrong = async (glsl: string) => {
    const session = await Session.open(project(FLAT(`const list = [{ type: 'glsl', glsl: ${JSON.stringify(glsl)} }];`)), { cache: false });
    try {
      const early = session.findings.find((f) => f.level === 'error');
      if (early) return early.message;
      await session.png(15);
      return 'drawn';
    } catch (error) { return error instanceof SessionError ? error.findings.map((f) => `${f.code} ${f.message}`).join() : String(error); } finally { await session.close(); }
  };
  const [none, broken] = await Promise.all([wrong('void main() {}'), wrong('vec4 transition(vec2 uv) { return missing(uv); }')]);
  assert.match(none, /vec4 transition\(vec2 uv\)/);
  assert.match(broken, /gpu [\s\S]*missing/);
});

test('footage plays its own sound when asked, from the right moment', { timeout: 120_000 }, async () => {
  const entry = project(`import { Scene, Layer, Video, defineVideo } from 'kinelume';
    export default defineVideo({ width: 160, height: 90, fps: 10, render: () => <><Scene id="a" duration={1}><Layer /></Scene>
      <Scene id="b" duration={2}><Layer><Video src="clip.mp4" sound={0.8} from={1} timelineAt={0.5} style={{ width: 160, height: 90 }} /></Layer></Scene><Scene id="c" duration={1}><Layer /></Scene></> });`);
  // Silent for the first second, then a tone.
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=10:d=6', '-f', 'lavfi', '-i', "aevalsrc='if(gte(t,1),0.5*sin(2*PI*440*t),0)':s=48000:d=6", '-shortest', join(entry, '..', 'clip.mp4')]);
  const session = await Session.open(entry, { cache: false });
  try {
    const { file } = (await session.soundtrack())!;
    const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'], { maxBuffer: 1e8 });
    const level = (from: number, to: number) => { let sum = 0; for (let i = Math.round(from * 8000); i < to * 8000; i++) sum += pcm.readFloatLE(i * 4) ** 2; return Math.sqrt(sum / ((to - from) * 8000)); };
    assert.ok(level(0, 1.45) < 0.002, 'silent before it plays');
    assert.ok(level(1.55, 2.9) > 0.05, `heard while it plays: ${level(1.55, 2.9)}`);
    assert.ok(level(3.05, 3.9) < 0.002, 'over with its scene');
  } finally {
    await session.close();
  }
  assert.ok(readFileSync(entry, 'utf8').includes('sound={0.8}'));
});

test('pictures are there when they are photographed: in HTML, CSS and SVG, together with text, every time', { timeout: 240_000 }, async () => {
  const dir = mkdtempSync(join(folder, 'pictures-'));
  writeFileSync(join(dir, 'package.json'), '{"private":true}');
  // Large files, so that they take a moment to arrive and to decode.
  const colours = { a: 'red', b: 'lime', c: 'blue', d: 'yellow' };
  for (const [name, colour] of Object.entries(colours)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${colour}:s=3000x2000`, '-frames:v', '1', '-q:v', '2', join(dir, `${name}.jpg`)]);
  writeFileSync(join(dir, 'style.css'), ".b { background: url('/project/b.jpg') center / cover; } .c::after { content: ''; position: absolute; inset: 0; background-image: url('/project/c.jpg'); }");
  writeFileSync(join(dir, 'video.tsx'), `
    import { Layer, Scene, asset, defineTheme, defineVideo } from 'kinelume';
    import './style.css';
    const at = (left: number) => ({ position: 'absolute', left, top: 0, width: 80, height: 180 }) as const;
    export default defineVideo({ width: 320, height: 180, fps: 10, theme: defineTheme({ effects: { grain: 0, vignette: 0 } }), render: () => <Scene id="one" duration={0.5}><Layer>
      <img src={asset('a.jpg')} loading="lazy" style={at(0)} /><div className="b" style={at(80)} /><div className="c" style={at(160)} />
      <svg style={at(240)} viewBox="0 0 80 180"><image href="/project/d.jpg" width="80" height="180" preserveAspectRatio="none" /></svg>
      <p style={{ position: 'absolute', left: 4, top: 4, color: '#fff' }}>words</p>
    </Layer></Scene> });`);
  for (let round = 0; round < 3; round++) {
    const session = await Session.open(join(dir, 'video.tsx'), { cache: false });
    try {
      const png = await session.png(0);
      const seen = [40, 120, 200, 280].map((x) => [...execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', `format=rgb24,crop=1:1:${x}:120`, '-f', 'rawvideo', '-'], { input: png })].map((v) => (v > 128 ? 1 : 0)).join(''));
      assert.deepEqual(seen, ['100', '010', '001', '110'], `round ${round}`);
    } finally {
      await session.close();
    }
  }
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
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('compressing the sound does not let a peak out over the mix', { timeout: 120_000 }, async () => {
  const { compressed } = await import('../src/audio/soundtrack'), { loudness } = await import('../src/audio/mix');
  // Edges are what an encoder cannot keep: at the ceiling of a mix, -2 dB, this one comes back 1.5 dB louder.
  const file = join(folder, 'edges.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc=exprs='0.88*sgn(sin(2*PI*180*t))':s=48000:d=3", '-ac', '2', '-c:a', 'pcm_s16le', file]);
  for (const codec of ['aac', 'opus'] as const) {
    const { peak } = await loudness(await compressed({ file, peak: 0.88 }, codec));
    assert.ok(peak <= -1 && peak > -4, `${codec}: ${peak} dB`);
  }
});

/** A region of a frame as RGB triples. */
function pixels(png: Buffer, crop: string): number[][] {
  const rgb = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', `crop=${crop}`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { input: png, maxBuffer: 1 << 28 });
  return Array.from({ length: rgb.length / 3 }, (_, i) => [rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!]);
}
const spread = (list: number[][]) => { const mean = [0, 1, 2].map((k) => list.reduce((s, p) => s + p[k]!, 0) / list.length); return { mean, deviation: Math.sqrt(list.reduce((s, p) => s + p.reduce((q, v, k) => q + (v - mean[k]!) ** 2, 0), 0) / list.length) }; };

test('an SVG filter that makes its own picture stays in its own scene, layer and element', { timeout: 120_000 }, async () => {
  const session = await Session.open(project(`import { Layer, Motion, Scene, defineTheme, defineVideo } from 'kinelume';
const theme = defineTheme({ colors: { bg: '#000000', surface: '#000000', text: '#ffffff', muted: '#888888', accent: '#ff0000', accent2: '#ff0000' }, effects: { grain: 0, vignette: 0 } });
const Noise = ({ id }) => <svg width="320" height="180" style={{ position: 'absolute', inset: 0 }}><filter id={id} x="0" y="0" width="100%" height="100%"><feFlood floodColor="#ff0000" /></filter><rect width="320" height="180" filter={'url(#' + id + ')'} /></svg>;
export default defineVideo({ width: 320, height: 180, fps: 10, theme, render: () => <><Scene id="a" duration={1}>
    <Layer><Motion style={{ position: 'absolute', left: 40, top: 40, width: 120, height: 60 }}><i style={{ position: 'absolute', left: 10, top: 10, width: 20, height: 20, background: '#00ff00' }} /></Motion><Motion at={0.9} style={{ position: 'absolute', inset: 0 }}><Noise id="n1" /></Motion></Layer>
    <Layer id="screen" texture size={[320, 180]}><Noise id="n2" /></Layer></Scene>
  <Scene id="b" duration={1}><Layer><Noise id="n3" /></Layer></Scene></> });`), { cache: false });
  try {
    const frame = await session.png(3), { mean } = spread(pixels(frame, '60:40:90:50')), green = spread(pixels(frame, '10:10:55:55')).mean;
    assert.ok(Math.max(...mean) < 3, `nothing beside the square: ${mean}`);
    assert.ok(green[1]! > 250 && green[0]! < 5, `the square is itself: ${green}`);
    assert.ok(spread(pixels(await session.png(15), '60:40:90:50')).mean[0]! > 240, 'and in its own scene the filter paints');
  } finally { await session.close(); }
});

test('ink draws edges, paint calms texture and keeps edges, wash begins with paper', { timeout: 180_000 }, async () => {
  const world = `import * as THREE from 'three';
import { defineWorld } from 'kinelume/world';
export default defineWorld((ctx) => {
  ctx.scene.background = new THREE.Color('#9fb0a0');
  const n = 160, data = new Uint8Array(n * n * 4), rnd = ctx.random(4);
  for (let i = 0; i < n * n; i++) { const v = 90 + 120 * rnd(); data.set([v, v * 0.8, v * 0.6, 255], i * 4); }
  const map = new THREE.DataTexture(data, n, n); map.magFilter = THREE.NearestFilter; map.needsUpdate = true;
  const box = (x, ink) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshBasicMaterial({ map })); m.position.x = x; m.userData.ink = ink; ctx.root.add(m); };
  box(-1.4, true); box(1.4, false);
  return { camera: () => ({ position: [0, 0, 6], target: [0, 0, 0], fov: 35 }) };
});`;
  const frame = async (look: string) => {
    const session = await Session.open(project(`import { Scene, Scene3D, World, defineTheme, defineVideo } from 'kinelume';
const theme = defineTheme({ effects: { grain: 0, vignette: 0 } });
export default defineVideo({ width: 1280, height: 720, fps: 10, theme, render: () => <Scene id="a" duration={1}><Scene3D lighting="none" samples={8} look={${look}}><World src="world.ts" /></Scene3D></Scene> });`, { 'world.ts': world }), { cache: false });
    try { assert.deepEqual(session.findings.filter((f) => f.level === 'error'), []); return await session.png(5); } finally { await session.close(); }
  };
  const [plain, inked, painted, paper] = await Promise.all([frame('{}'), frame('{ ink: 1, inkWidth: 5 }'), frame('{ paint: 1 }'), frame('{ ink: 1, inkWidth: 5, wash: 0, paper: "#f1e8d6" }')]);
  const side = (png: Buffer, left: boolean) => Math.min(...pixels(png, left ? '80:8:156:360' : '80:8:1044:360').map((p) => p[0]! + p[1]! + p[2]!));
  assert.ok(side(inked, true) < side(plain, true) - 90, `the box has an outline: ${side(plain, true)} → ${side(inked, true)}`);
  assert.ok(Math.abs(side(inked, false) - side(plain, false)) < 40, `the one with userData.ink = false has none: ${side(plain, false)} → ${side(inked, false)}`);
  const texture = (png: Buffer) => spread(pixels(png, '160:160:300:280')).deviation;
  assert.ok(texture(painted) < texture(plain) * 0.6, `strokes instead of noise: ${texture(plain)} → ${texture(painted)}`);
  const [box, wall] = [spread(pixels(painted, '60:160:280:280')).mean, spread(pixels(painted, '60:160:40:280')).mean];
  assert.ok(Math.hypot(...box.map((v, i) => v - wall[i]!)) > 40, `the edge between them is still there: ${box} | ${wall}`);
  const sheet = spread(pixels(paper, '120:60:20:20')).mean;
  assert.ok(sheet[0]! > 215 && sheet[2]! > 180 && sheet[0]! > sheet[2]!, `paper where nothing is painted: ${sheet}`);
  assert.ok(side(paper, true) < 450, 'with the drawing on it');
});
