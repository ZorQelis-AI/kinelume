// Large pictures: how samples are spread, that nothing is enlarged on the way to the file, the graphics memory ledger,
// frames on their way to the encoder, and going on after the graphics card gave up. Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { halfOf, look, rounds, type Look } from '../src/compositor/gather';
import { apart } from '../src/compositor/live';
import { machineTrouble, patiently, roomFor, Stalled } from '../src/engine/graphics';
import { Session } from '../src/engine/session';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-large-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const project = (name: string, size: [number, number], seconds = 1) => {
  const dir = join(folder, name);
  mkdirSync(join(dir, 'worlds'), { recursive: true });
  writeFileSync(join(dir, 'worlds/balls.ts'), `import * as THREE from 'three'; import { defineWorld, studio } from 'kinelume/world';
export default defineWorld(async (ctx) => {
  ctx.scene.background = new THREE.Color('#20242c'); await ctx.environment(studio([{ size: [6, 2], intensity: 6, position: [0, 6, 3] }]));
  const all = []; for (let i = 0; i < 24; i++) { const m = new THREE.Mesh(i % 2 ? new THREE.SphereGeometry(0.32, 48, 32) : new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(i / 24, 0.6, 0.5), roughness: 0.3 + (i % 5) * 0.12, metalness: i % 3 ? 0 : 1 })); m.position.set((i % 6 - 2.5) * 0.9, (Math.floor(i / 6) - 1.5) * 0.9, -(i % 4) * 0.8); m.castShadow = m.receiveShadow = true; ctx.root.add(m); all.push(m); }
  const key = new THREE.DirectionalLight('#ffffff', 2.4); key.position.set(3, 5, 4); key.castShadow = true; ctx.soften(key, 0.3); ctx.root.add(key);
  return { update(t) { all.forEach((m, i) => m.rotation.set(t + i, t * 0.7 + i * 2, 0)); }, camera: (t) => ({ position: [0.4 * t, 0.3, 6], target: [0, 0, -1], fov: 34, aperture: 0.04, focus: 6.4 }) };
});`);
  writeFileSync(join(dir, 'video.tsx'), `import { Layer, Motion, Scene, Scene3D, World, defineTheme, defineVideo } from 'kinelume';
const theme = defineTheme({ effects: { grain: 0, vignette: 0, bloom: 0 } });
export default defineVideo({ width: ${size[0]}, height: ${size[1]}, fps: 10, theme, render: () => <Scene id="one" duration={${seconds}}><Scene3D lighting="none" samples={32}><World src="worlds/balls.ts" /></Scene3D><Layer><Motion id="t" as="h1" enter="none" style={{ margin: 40, fontSize: 60, color: '#fff' }}>Large</Motion></Layer></Scene> });`);
  return join(dir, 'video.tsx');
};
const psnr = (a: string, b: string) => { const out = execFileSync('ffmpeg', ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr=stats_file=-', '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); return Number(/psnr_avg:([\d.]+|inf)/.exec(out)![1]!.replace('inf', '99')); };

test('samples are spread evenly: every eight, sixteen or thirty-two of them, and both halves that are compared', () => {
  assert.deepEqual([rounds(8), rounds(20), rounds(32), rounds(48)], [[8], [8, 16, 20], [8, 16, 32], [8, 16, 32, 48]]);
  const all = Array.from({ length: 64 }, (_, i) => look(i)), half = (n: number, k: number) => all.slice(0, n).filter((_, i) => halfOf(i) === k);
  const gap = (values: number[]) => { const v = [...values].sort((a, b) => a - b); return Math.max(...v.map((x, i) => (v[i + 1] ?? v[0]! + 1) - x)); };
  for (const [name, set] of [...[8, 16, 32, 64].map((n) => [`first ${n}`, all.slice(0, n)] as const), ...[16, 32].flatMap((n) => [0, 1].map((k) => [`half ${k} of ${n}`, half(n, k)] as const))]) {
    for (const [what, of] of Object.entries<(l: Look) => number>({ x: (l) => l.pixel[0], y: (l) => l.pixel[1], moment: (l) => l.moment, lamp: (l) => l.lamp[1], turn: (l) => l.turn[0] })) assert.ok(gap(set.map(of)) < (name.startsWith('half') ? 3.01 : 2.01) / set.length, `${name}, ${what}: a gap of ${(gap(set.map(of)) * set.length).toFixed(2)} places`);
    const middle = [0, 1].map((k) => set.reduce((s, l) => s + l.lens[k as 0 | 1], 0) / set.length);
    assert.ok(Math.hypot(...middle) < 0.2, `${name} looks from one side of the lens: ${middle}`);
  }
  assert.ok(all.every((l) => Math.hypot(...l.lens) <= 1));
});

test('waiting has an end, and trouble with the machine is told from mistakes in a video', async () => {
  assert.equal(await patiently(Promise.resolve(3), 1, 'x'), 3);
  await assert.rejects(patiently(new Promise(() => {}), 0.05, 'Drawing'), (e) => e instanceof Stalled && machineTrouble(e));
  assert.ok(machineTrouble(new Error('Protocol error: Target closed'))); assert.ok(!machineTrouble(new Error('Cannot read properties of undefined')));
  process.env.KINELUME_FREE_GPU_MB = '1200'; try { assert.equal(await roomFor(4, 3840, 2160), 1); } finally { delete process.env.KINELUME_FREE_GPU_MB; }
});

test('a 4K picture is drawn at its size, and a tile that is done early looks as if it had every sample', { timeout: 240_000 }, async () => {
  // Without a graphics card 4K takes minutes; which tiles are done is decided the same way at any size.
  const scale = process.env.KINELUME_GL === 'software' ? 1.5 : 3;
  for (const [name, size] of [['wide', [1280, 720]], ['tall', [720, 1280]]] as const) {
    const entry = project(name, [...size]), shots: string[] = [], spent: number[] = [];
    for (const all of [true, false]) {
      if (all) process.env.KINELUME_SAMPLES = 'all';
      try {
        const session = await Session.open(entry, { scale, cache: false }), file = join(folder, `${name}-${all}.png`);
        try {
          writeFileSync(file, await session.png(4)); shots.push(file);
          spent.push(((await (await (session as unknown as { compositor(): Promise<{ page: import('puppeteer-core').Page }> }).compositor()).page.evaluate('__comp.spent()')) as { mean: number }).mean);
        } finally { await session.close(); }
      } finally { delete process.env.KINELUME_SAMPLES; }
    }
    const like = psnr(shots[0]!, shots[1]!);
    assert.ok(like > 44, `${name}: ${like} dB`);
    assert.equal(spent[0], 32); assert.ok(spent[1]! < 24, `${name}: ${spent[1]} samples per pixel`);
  }
});

/** How much neighbouring pixels differ in a part of a picture, as a share of black to white. */
const contrast = (png: Buffer, crop: string) => {
  const grey = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', `crop=${crop}`, '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { input: png, windowsHide: true, maxBuffer: 1e8 }), wide = Number(crop.split(':')[0]);
  let sum = 0, n = 0; for (let i = 1; i < grey.length; i++) if (i % wide) { sum += Math.abs(grey[i]! - grey[i - 1]!); n++; }
  return sum / n / 255;
};

test('every kind of layer holds stripes one pixel wide in 4K: nothing is enlarged', { timeout: 240_000 }, async () => {
  const dir = join(folder, 'chart');
  mkdirSync(join(dir, 'media'), { recursive: true }); mkdirSync(join(dir, 'worlds'));
  const stripes = (file: string, size: string, more: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=black:s=${size}:r=10,format=gray,geq=lum='255*mod(X+1,2)'`, ...more, join(dir, 'media', file)], { windowsHide: true });
  stripes('stripes.png', '600x200', ['-frames:v', '1']); stripes('stripes.mp4', '3840x2160', ['-t', '0.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-pix_fmt', 'yuv420p']);
  // In 3D: stripes painted on a wall, and thin bars standing in a row; each of both two pixels wide, so that it can be seen half shifted.
  writeFileSync(join(dir, 'worlds/wall.ts'), `import * as THREE from 'three'; import { defineWorld } from 'kinelume/world';
export default defineWorld((ctx) => {
  const px = 1 / 1080, wall = new THREE.Mesh(new THREE.PlaneGeometry(8, 1), new THREE.ShaderMaterial({ vertexShader: 'varying float x; void main() { x = position.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying float x; void main() { gl_FragColor = vec4(vec3(step(0.5, fract(x * 540.0 / 2.0))), 1.0); }' }));
  wall.position.y = 0.5; ctx.root.add(wall);
  const bars = new THREE.InstancedMesh(new THREE.PlaneGeometry(2 * px, 0.8), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 200), m = new THREE.Matrix4(); for (let i = 0; i < 200; i++) bars.setMatrixAt(i, m.makeTranslation((i - 100) * 4 * px + px, -0.5, 0)); ctx.root.add(bars);
  // How wide a drawn pixel is, as light: relief is worked out from one to the next.
  const gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.ShaderMaterial({ vertexShader: 'varying float x; void main() { x = position.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying float x; void main() { gl_FragColor = vec4(vec3(dFdx(x) * 1080.0 > 1.5 ? 1.0 : 0.0), 1.0); }' }));
  gauge.position.set(-1.4, 0.5, 0.01); ctx.root.add(gauge);
  return { camera: () => ({ position: [0, 0, 10], target: [0, 0, 0], fov: 2 * Math.atan(0.1) * 180 / Math.PI }) };
});`);
  writeFileSync(join(dir, 'video.tsx'), `import { asset, Layer, Live, Motion, Scene, Scene3D, Video, World, defineTheme, defineVideo } from 'kinelume';
const lines = { width: 300, height: 100, backgroundImage: 'repeating-linear-gradient(90deg,#000 0 .5px,#fff .5px 1px)' } as const, at = (left: number, top: number) => ({ position: 'absolute', left, top }) as const;
export default defineVideo({ width: 1920, height: 1080, fps: 10, theme: defineTheme({ effects: { grain: 0, vignette: 0, bloom: 0 } }), render: () => <>
  <Scene id="page" duration={0.5}><Layer>
    <Motion id="photo" enter="none" style={at(0, 0)}><div style={lines} /></Motion><Motion id="image" enter="none" style={at(400, 0)}><img src={asset('media/stripes.png')} style={{ width: 300, height: 100, display: 'block' }} /></Motion>
    <Live id="live" style={{ ...at(800, 0), width: 300, height: 100 }}>{({ time }) => <div style={lines} data-t={time} />}</Live><Motion id="moved" enter="fade" duration={0.1} style={at(1200, 0)}><div style={lines} /></Motion>
  </Layer></Scene>
  <Scene id="film" duration={0.5}><Layer><Video src="media/stripes.mp4" style={{ position: 'absolute', inset: 0, width: 1920, height: 1080 }} /></Layer></Scene>
  <Scene id="solid" duration={0.5}><Scene3D lighting="none" samples={16} look={{ tonemap: 'neutral' }}><World src="worlds/wall.ts" /></Scene3D></Scene>
</> });`);
  const session = await Session.open(join(dir, 'video.tsx'), { scale: 2, cache: false });
  try {
    const page = await session.png(3); for (const [i, name] of ['photograph', 'picture', 'live element', 'moved element'].entries()) assert.ok(contrast(page, `500:100:${40 + i * 800}:40`) > 0.97, `${name}: ${contrast(page, `500:100:${40 + i * 800}:40`)}`);
    assert.ok(contrast(await session.png(7), '2000:500:900:800') > 0.9, 'footage');
    // Stripes of two pixels: between neighbours half of the steps are full ones.
    const solid = await session.png(12); assert.ok(contrast(solid, '600:300:1600:400') > 0.4, `painted in 3D: ${contrast(solid, '600:300:1600:400')}`); assert.ok(contrast(solid, '600:300:1600:1400') > 0.4, `standing in 3D: ${contrast(solid, '600:300:1600:1400')}`);
    const drawn = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', 'crop=100:100:360:490,scale=1:1:flags=area', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { input: solid, windowsHide: true })[0]!;
    assert.ok(drawn < 10, `one drawn pixel is one pixel of the picture (${drawn})`);
  } finally { await session.close(); }
});

test('a video of any size renders in 4K by name, and verify.mjs tells the file from one that was enlarged', { timeout: 240_000 }, async () => {
  const dir = join(folder, 'named'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'video.tsx'), `import { Layer, Motion, Scene, defineTheme, defineVideo } from 'kinelume';
const lines = Array.from({ length: 24 }, (_, i) => \`Line \${i + 1}: every letter is drawn as large as the file\`);
export default defineVideo({ width: 720, height: 1280, fps: 10, theme: defineTheme({}), render: () => <Scene id="page" duration={1}><Layer><Motion id="text" enter="none" style={{ position: 'absolute', left: 60, top: 80, fontSize: 18, lineHeight: 2.4 }}>{lines.map((l) => <p key={l}>{l}</p>)}</Motion></Layer></Scene> });`);
  const verify = (file: string) => JSON.parse(spawnSync(process.execPath, ['skills/kinelume/scripts/verify.mjs', file, '--silent-ok', '--json'], { encoding: 'utf8' }).stdout) as { video: { width: number; height: number }; detail?: number; problems: { code: string }[] };
  const made: Record<string, string> = {};
  for (const size of ['4k', '1080p'] as const) {
    const session = await Session.open(join(dir, 'video.tsx'), { size, cache: false });
    try { made[size] = join(dir, `${size}.mp4`); await session.render(made[size]); } finally { await session.close(); }
  }
  const real = verify(made['4k']!); assert.deepEqual([real.video.width, real.video.height], [2160, 3840], 'a tall video keeps its shape'); assert.ok(!real.problems.some((p) => p.code === 'enlarged'), `real 4K, detail ${real.detail}`);
  const large = join(dir, 'enlarged.mp4'); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', made['1080p']!, '-vf', 'scale=2160:3840:flags=lanczos', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', large], { windowsHide: true });
  const fake = verify(large); assert.ok(fake.problems.some((p) => p.code === 'enlarged'), `enlarged, detail ${fake.detail}`); assert.equal(verify(made['1080p']!).detail, undefined, 'only large files are asked');
});

test('elements are photographed together only where they keep clear of each other', () => {
  const at = (id: string, x: number, y: number, w = 100, h = 40) => ({ id, rect: [x, y, w, h] as [number, number, number, number] });
  assert.deepEqual(apart([at('a', 0, 0), at('b', 200, 0), at('c', 50, 20), at('d', 0, 100), at('e', 105, 0)]), [['a', 'b', 'd'], ['c'], ['e']]);
  const words = Array.from({ length: 300 }, (_, i) => at(`w${i}`, (i % 6) * 130, Math.floor(i / 6) % 4 * 60)), groups = apart(words);
  assert.equal(groups.flat().length, 300); assert.ok(groups.length <= 14, `${groups.length} paints for 300 words of captions`);
});

test('every moment of a transition between two 3D scenes can be drawn by itself, the frame at its very end too', { timeout: 120_000 }, async () => {
  const video = project('fade', [320, 180]);
  writeFileSync(video, `import { Scene, Scene3D, World, defineTheme, defineVideo } from 'kinelume';
const shot = <Scene3D lighting="none" samples={8}><World src="worlds/balls.ts" /></Scene3D>;
export default defineVideo({ width: 320, height: 180, fps: 10, theme: defineTheme({}), render: () => <><Scene id="one" duration={1}>{shot}</Scene><Scene id="two" duration={1} transition={{ type: 'fade', duration: 0.5 }}>{shot}</Scene></> });`);
  // The end (frame 15) is where the shutter still sees the scene before, which nothing had loaded when a still began there.
  for (const [at, motionBlur] of [[15, 4], [14, 1]] as const) {
    const session = await Session.open(video, { motionBlur, cache: false });
    try { assert.ok((await session.png(at)).length > 1000, `frame ${at}, motion blur ${motionBlur}`); } finally { await session.close(); }
  }
});

test('an element and its child beside it are both there when they are photographed together', { timeout: 120_000 }, async () => {
  const dir = join(folder, 'beside'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'video.tsx'), `import { Layer, Motion, Scene, defineTheme, defineVideo } from 'kinelume';
const box = (color: string, left: number) => ({ position: 'absolute', left, top: 0, width: 40, height: 40, background: color }) as const;
export default defineVideo({ width: 480, height: 120, fps: 10, theme: defineTheme({ colors: { bg: '#000000' }, effects: { grain: 0, vignette: 0, bloom: 0 } }), render: () => <Scene id="one" duration={0.5}><Layer>
  <Motion id="parent" enter="none" style={{ ...box('#ff0000', 40), top: 40 }}><Motion id="child" enter="none" style={box('#00ff00', 160)}><Motion id="grandchild" enter="none" style={box('#0000ff', 160)} /></Motion></Motion>
  <div style={{ ...box('#ffffff', 420), top: 40 }} />
</Layer></Scene> });`);
  const session = await Session.open(join(dir, 'video.tsx'), { cache: false });
  try {
    const picture = await session.png(2), at = (x: number) => [...execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', `crop=20:20:${x}:50,scale=1:1:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { input: picture, windowsHide: true })].map((v) => (v > 200 ? 1 : v < 50 ? 0 : v));
    assert.deepEqual([at(50), at(210), at(370), at(430)], [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1]], 'and what the layer holds itself');
  } finally { await session.close(); }
});

test('when the graphics card gives up in the middle, the render goes on in a fresh browser and nothing is missing', { timeout: 240_000 }, async () => {
  const entry = project('lost', [640, 360], 3), said: string[] = [], out = join(folder, 'lost.mp4');
  const session = await Session.open(entry, { cache: false, encoder: 'ffmpeg', log: (m) => said.push(m) });
  try {
    let done = false;
    const rendering = session.render(out).finally(() => { done = true; });
    // The context is taken away while frames are being drawn.
    const comp = await (session as unknown as { compositor(): Promise<{ page: import("puppeteer-core").Page }> }).compositor();
    await new Promise((r) => setTimeout(r, 350));
    if (!done) await comp.page.evaluate(() => { const c = document.querySelector('canvas'); (c?.getContext('webgl2') as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext(); }).catch(() => {});
    await rendering;
    assert.ok(session.renewals >= 1, `a fresh browser was opened (${said.join(' | ')})`);
  } finally { await session.close(); }
  const frames = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out], { encoding: 'utf8' });
  assert.equal(parseInt(frames, 10), 30); assert.ok(statSync(out).size > 5000);
  // Every frame shows the balls: none is black or empty.
  const means = execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-vf', 'scale=1:1:flags=area', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { windowsHide: true });
  assert.ok(means.length === 30 && [...means].every((v) => v > 25), [...means].join(' '));
});

test('the blocks of two by two pixels that a graphics card works in lie differently from sample to sample', { timeout: 120_000 }, async () => {
  const dir = join(folder, 'blocks');
  mkdirSync(join(dir, 'worlds'), { recursive: true });
  // Every block has one colour, black or white: exactly what a bump worked out from neighbouring pixels does.
  writeFileSync(join(dir, 'worlds/blocks.ts'), `import * as THREE from 'three'; import { defineWorld } from 'kinelume/world';
export default defineWorld((ctx) => { ctx.root.add(new THREE.Mesh(new THREE.PlaneGeometry(50, 50), new THREE.ShaderMaterial({ fragmentShader: 'void main() { float v = mod(floor(gl_FragCoord.x / 2.0) + floor(gl_FragCoord.y / 2.0), 2.0); gl_FragColor = vec4(vec3(v), 1.0); }' }))); return { camera: () => ({ position: [0, 0, 5], target: [0, 0, 0], fov: 30 }) }; });`);
  writeFileSync(join(dir, 'video.tsx'), `import { Scene, Scene3D, World, defineTheme, defineVideo } from 'kinelume';
export default defineVideo({ width: 160, height: 90, fps: 10, theme: defineTheme({ effects: { grain: 0, vignette: 0, bloom: 0 } }), render: () => <Scene id="one" duration={1}><Scene3D lighting="none" samples={8} look={{ tonemap: 'none' }}><World src="worlds/blocks.ts" /></Scene3D></Scene> });`);
  const session = await Session.open(join(dir, 'video.tsx'), { cache: false });
  try {
    const grey = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { input: await session.png(2), windowsHide: true });
    const values = [...grey.subarray(160 * 40 + 20, 160 * 40 + 60)], [low, high] = [Math.min(...values), Math.max(...values)];
    assert.ok(high - low < 200, `neighbours are mixed: ${low} to ${high}`); assert.ok(values.every((v) => v > 0), values.join(' '));
  } finally { await session.close(); }
});

test('the first frames of a render are their own, also when nothing was sent to the encoder before them', { timeout: 120_000 }, async () => {
  const dir = join(folder, 'first'), out = join(dir, 'first.mkv');
  mkdirSync(join(dir, 'worlds'), { recursive: true });
  // No text, so no photograph opens the line first. Every frame is a little brighter than the one before.
  writeFileSync(join(dir, 'worlds/grey.ts'), `import * as THREE from 'three'; import { defineWorld } from 'kinelume/world';
export default defineWorld((ctx) => { const m = new THREE.MeshBasicMaterial(); ctx.root.add(new THREE.Mesh(new THREE.PlaneGeometry(50, 50), m)); return { update(t) { m.color.setScalar(0.05 + 0.3 * t); }, camera: () => ({ position: [0, 0, 5], target: [0, 0, 0], fov: 30 }) }; });`);
  writeFileSync(join(dir, 'video.tsx'), `import { Scene, Scene3D, World, defineTheme, defineVideo } from 'kinelume';
export default defineVideo({ width: 1280, height: 720, fps: 10, theme: defineTheme({ effects: { grain: 0, vignette: 0, bloom: 0 } }), render: () => <Scene id="one" duration={1}><Scene3D lighting="none" samples={1} look={{ tonemap: 'none' }}><World src="worlds/grey.ts" /></Scene3D></Scene> });`);
  const session = await Session.open(join(dir, 'video.tsx'), { cache: false, encoder: 'ffmpeg' });
  try { await session.render(out, { crf: 12 }); } finally { await session.close(); }
  const grey = [...execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-vf', 'scale=1:1:flags=area', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { windowsHide: true })];
  assert.equal(grey.length, 10); for (let i = 1; i < 10; i++) assert.ok(grey[i]! > grey[i - 1]!, `brightness of the frames: ${grey.join(' ')}`);
});
