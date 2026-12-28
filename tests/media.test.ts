// Files from other programs: footage of every kind, 3D models, panoramas, colour looks, sounds, and `kinelume add`, which
// brings them in. Needs Chrome and FFmpeg. fixtures/ holds one red box on one blue drum, exported from Blender.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Session, SessionError } from '../src/engine/session';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), fixtures = join(root, 'tests', 'fixtures');
const folder = mkdtempSync(join(tmpdir(), 'kinelume-media-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
function project(body: string) {
  const dir = mkdtempSync(join(folder, 'p-'));
  writeFileSync(join(dir, 'video.tsx'), body);
  return dir;
}
/** Reads colours out of a drawn frame. */
async function pixels(session: Session, frame: number) {
  const { width, height } = session.doc, raw = execFileSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { input: await session.png(frame), maxBuffer: 1e8 });
  return (x: number, y: number) => { const at = (Math.min(height - 1, Math.round(y)) * width + Math.min(width - 1, Math.round(x))) * 3; return [raw[at]!, raw[at + 1]!, raw[at + 2]!] as const; };
}
const near = (got: readonly number[], want: readonly number[], by = 26) => got.every((v, i) => Math.abs(v - want[i]!) <= by);
const PLAIN = `const theme = defineTheme({ colors: { bg: '#404040' }, effects: {} });`;

test('footage of every kind plays, transparent where it should be, at the right moment', { timeout: 240_000 }, async () => {
  const dir = project(`import { Layer, Scene, Video, defineTheme, defineVideo } from 'kinelume'; ${PLAIN}
    const at = (i) => ({ position: 'absolute', left: (i % 3) * 160, top: Math.floor(i / 3) * 90, width: 160, height: 90 });
    export default defineVideo({ width: 480, height: 180, fps: 10, theme, render: () => <Scene id="a" duration={2}><Layer>
      <Video src="prores.mov" style={at(0)} /><Video src="green.mp4" chromaKey style={at(1)} /><Video src="shots/p_%03d.png" fps={10} blend="screen" style={at(2)} />
      <Video src="old.avi" style={at(3)} /><Video src="sticker.gif" loop style={at(4)} /><Video src="plain.mp4" from={1} timelineAt={0.5} style={at(5)} /></Layer></Scene> });`);
  const to = (name: string) => join(dir, name), box = (back: string, colour: string, size: string) => ['-f', 'lavfi', '-i', `${back}:s=160x90:r=10:d=2,format=rgba`, '-f', 'lavfi', '-i', `color=${colour}:s=${size}:r=10:d=2`];
  mkdirSync(to('shots'));
  // A box 30 wide that starts at x = 10 and moves 50 a second.
  const move = (format: string) => ['-filter_complex', `[0][1]overlay=x='10+50*t':y=30:format=auto,format=${format}`];
  ffmpeg(...box('color=black@0', 'red', '30x30'), ...move('yuva444p10le'), '-c:v', 'prores_ks', '-profile:v', '4444', to('prores.mov'));
  ffmpeg(...box('color=0x20B848', 'orange', '30x30'), ...move('yuv420p'), '-c:v', 'libx264', '-crf', '10', to('green.mp4'));
  ffmpeg(...box('color=black', 'blue', '30x30'), ...move('rgb24'), '-start_number', '7', to('shots/p_%03d.png'));
  ffmpeg(...box('color=yellow', 'blue', '30x30'), ...move('yuv420p'), '-c:v', 'mpeg4', '-q:v', '2', to('old.avi'));
  ffmpeg(...box('color=white', 'red', '30x30'), ...move('rgb24'), to('sticker.gif'));
  ffmpeg('-f', 'lavfi', '-i', "color=black:s=160x90:r=10:d=2,geq=r='if(gte(T,1),255,0)':g=0:b=0", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '10', to('plain.mp4'));
  const heard: string[] = [], session = await Session.open(join(dir, 'video.tsx'), { cache: false, log: (m) => heard.push(m) });
  try {
    assert.deepEqual(session.findings.filter((f) => f.level === 'error'), []);
    for (const frame of [0, 10]) {
      const at = await pixels(session, frame), x = 10 + 5 * frame + 15, away = frame ? 15 : 140, grey = [64, 64, 64];
      assert.ok(near(at(x, 45), [255, 0, 0], 40), `ProRes box at frame ${frame}: ${at(x, 45)}`);
      assert.ok(near(at(away, 45), grey), `ProRes is clear beside it: ${at(away, 45)}`);
      assert.ok(near(at(160 + x, 45), [255, 165, 0], 50), `green screen keeps the box: ${at(160 + x, 45)}`);
      assert.ok(near(at(160 + away, 45), grey), `and loses the green: ${at(160 + away, 45)}`);
      assert.ok(near(at(320 + x, 45), [64, 64, 255], 40), `numbered pictures on the screen: ${at(320 + x, 45)}`);
      assert.ok(near(at(320 + away, 45), grey), `their black adds nothing: ${at(320 + away, 45)}`);
      assert.ok(near(at(x, 135), [0, 0, 255], 40) && near(at(away, 135), [255, 255, 0], 40), `AVI: ${at(x, 135)} on ${at(away, 135)}`);
      assert.ok(near(at(160 + x, 135), [255, 0, 0], 40) && near(at(160 + away, 135), [255, 255, 255], 20), `GIF: ${at(160 + x, 135)} on ${at(160 + away, 135)}`);
      assert.ok(near(at(400, 135), [255, 0, 0], 30), 'an ordinary file still starts where it is told to');
    }
    assert.equal(heard.filter((m) => /^Preparing/.test(m)).length, 5, `converted once each, the H.264 file not at all: ${heard}`);
  } finally { await session.close(); }
  const again: string[] = [], second = await Session.open(join(dir, 'video.tsx'), { cache: false, log: (m) => again.push(m) });
  await second.close();
  assert.deepEqual(again.filter((m) => /^Preparing/.test(m)), [], 'and never again');
});

test('footage that cannot be read is reported with the reason', { timeout: 120_000 }, async () => {
  const dir = project(`import { Layer, Scene, Video, defineVideo } from 'kinelume';
    export default defineVideo({ width: 160, height: 90, fps: 10, render: () => <Scene id="a" duration={1}><Layer><Video src="broken.mov" style={{ width: 160, height: 90 }} /><Video src="none/p_%04d.png" style={{ width: 160, height: 90 }} /></Layer></Scene> });`);
  writeFileSync(join(dir, 'broken.mov'), 'not a film');
  mkdirSync(join(dir, 'none'));
  const session = await Session.open(join(dir, 'video.tsx'), { cache: false }).catch((error: SessionError) => error);
  const findings = session.findings.filter((f) => f.code === 'missing-asset').map((f) => f.message).join('\n');
  if (session instanceof Session) await session.close();
  assert.match(findings, /broken\.mov cannot be used/);
  assert.match(findings, /no pictures match p_%04d\.png/);
});

test('3D models from other programs stand where they are put, in their own colours', { timeout: 240_000 }, async () => {
  // The same shape by hand in the two formats that are plain text; the drum's faces have twelve corners.
  const ring = (z: number) => Array.from({ length: 12 }, (_, i) => [Math.cos((i * Math.PI) / 6), z, Math.sin((i * Math.PI) / 6)]);
  const cube = [0.7, 1.7].flatMap((y) => [[-0.5, y, -0.5], [0.5, y, -0.5], [0.5, y, 0.5], [-0.5, y, 0.5]]), faces = [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
  const files = ['draco.glb', 'shape.fbx', 'shape.usdz', 'shape.ply', 'hand.obj', 'hand.stl'];
  const dir = project(`import { Gltf, Model, Scene, Scene3D, camera, defineTheme, defineVideo, material, tween } from 'kinelume'; ${PLAIN}
    const shot = camera.at({ position: [0, 1.6, 7], target: [0, 1, 0], fov: 30 });
    export default defineVideo({ width: 240, height: 180, fps: 10, theme, render: () => <>
      {${JSON.stringify(files)}.map((file, i) => <Scene key={file} id={'s' + i} duration={0.2}><Scene3D camera={shot} lighting="soft">{i % 2 ? <Model src={'models/' + file} fit={2} /> : <Gltf src={'models/' + file} fit={2} />}</Scene3D></Scene>)}
      <Scene id="moved" duration={1}><Scene3D camera={shot} lighting="soft"><Model src="models/draco.glb" fit={2} parts={{ Lid: { position: [tween(0, 1.2, { duration: 0.5 }), 0, 0] } }} materials={{ Red: material.matte('#00ff00') }} /></Scene3D></Scene></> });`);
  mkdirSync(join(dir, 'models'));
  for (const name of files.slice(0, 4)) copyFileSync(join(fixtures, name), join(dir, 'models', name));
  writeFileSync(join(dir, 'models/hand.mtl'), 'newmtl red\nKd 0.9 0.1 0.1\nnewmtl blue\nKd 0.1 0.2 0.9\n');
  writeFileSync(join(dir, 'models/hand.obj'), ['mtllib hand.mtl', ...[...cube, ...ring(0), ...ring(0.6)].map((v) => `v ${v.join(' ')}`), 'usemtl red', ...faces.map((f) => `f ${f.map((k) => k + 1).join(' ')}`), 'usemtl blue',
    `f ${ring(0).map((_, i) => 9 + i).join(' ')}`, `f ${ring(0).map((_, i) => 32 - i).join(' ')}`, ...ring(0).map((_, i) => `f ${9 + i} ${21 + i} ${21 + ((i + 1) % 12)} ${9 + ((i + 1) % 12)}`)].join('\n'));
  // STL has z up.
  writeFileSync(join(dir, 'models/hand.stl'), `solid a\n${faces.flatMap(([a, b, c, d]) => [[a!, c!, b!], [a!, d!, c!]]).map((t) => `facet normal 0 0 0\nouter loop\n${t.map((k) => `vertex ${cube[k]![0]} ${-cube[k]![2]!} ${cube[k]![1]}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid a\n`);
  const session = await Session.open(join(dir, 'video.tsx'), { cache: false });
  try {
    const back = (await pixels(session, 0))(4, 4);
    for (const [i, file] of files.entries()) {
      const at = await pixels(session, i * 2), lid = at(120, 66), drum = at(120, 122), top = at(97, 101);
      assert.ok(!near(lid, back, 20), `${file} is there: ${lid}`);
      if (file === 'hand.stl') continue;
      assert.ok(!near(drum, back, 20) && !near(top, back, 20), `${file} is whole, faces with many corners too: ${drum}, ${top}`);
      if (file === 'shape.ply') continue;
      assert.ok(lid[0] > lid[2] + 40, `${file}: the box is red (${lid})`);
      assert.ok(drum[2] > drum[0] + 40, `${file}: the drum is blue (${drum})`);
    }
    const start = await pixels(session, 12), end = await pixels(session, 20);
    assert.ok(start(120, 66)[1] > start(120, 66)[0] + 40, `its material was replaced: ${start(120, 66)}`);
    assert.ok(near(end(120, 60), back, 12) && end(178, 66)[1] > 60, `the box moved away: ${end(120, 60)}, ${end(178, 66)}`);
  } finally { await session.close(); }
});

test('a panorama lights a scene, a colour look grades it, and missing files are named', { timeout: 240_000 }, async () => {
  const video = (sky: string, look: string) => `import { Backdrop, Mesh, Scene, Scene3D, camera, defineTheme, defineVideo, material, shape } from 'kinelume'; ${PLAIN}
    export default defineVideo({ width: 160, height: 120, fps: 10, theme, render: () => <>
      <Scene id="sky" duration={0.2}><Scene3D camera={camera.at({ position: [0, 0, 5], fov: 30 })} lighting="none" environment={{ src: '${sky}', show: true }}><Mesh geo={shape.sphere(1)} material={material.matte('#ffffff')} /></Scene3D></Scene>
      <Scene id="plain" duration={0.2}><Backdrop type="gradient" colors={['#808080', '#808080']} /></Scene>
      <Scene id="look" duration={0.2} effects={{ lut: '${look}' }}><Backdrop type="gradient" colors={['#808080', '#808080']} /></Scene>
      <Scene id="half" duration={0.2} effects={{ lut: '${look}', lutAmount: 0.5 }}><Backdrop type="gradient" colors={['#808080', '#808080']} /></Scene></> });`;
  const dir = project(video('sky.png', 'red.cube'));
  ffmpeg('-f', 'lavfi', '-i', 'color=0x2040FF:s=256x128', '-frames:v', '1', join(dir, 'sky.png'));
  // Red stays, green and blue go; four steps, red fastest as in every .cube file.
  const steps = [0, 1, 2, 3].map((v) => v / 3);
  writeFileSync(join(dir, 'red.cube'), `TITLE "red"\nLUT_3D_SIZE 4\n${steps.flatMap(() => steps.flatMap(() => steps.map((r) => `${r} 0 0`))).join('\n')}\n`);
  const session = await Session.open(join(dir, 'video.tsx'), { cache: false });
  try {
    const sky = await pixels(session, 0), grey = (await pixels(session, 2))(80, 60), look = (await pixels(session, 4))(80, 60), half = (await pixels(session, 6))(80, 60);
    assert.ok(sky(4, 4)[2] > sky(4, 4)[0] + 80, `the sky is behind the scene: ${sky(4, 4)}`);
    assert.ok(sky(80, 60)[2] > sky(80, 60)[0] + 40, `and lights the white ball: ${sky(80, 60)}`);
    assert.ok(near(look, [grey[0], 0, 0], 8), `the look: ${grey} becomes ${look}`);
    assert.ok(near(half, [grey[0], grey[1] / 2, grey[2] / 2], 8), `half of it: ${half}`);
  } finally { await session.close(); }
  writeFileSync(join(dir, 'video.tsx'), video('dawn.hdr', '../away.cube'));
  await assert.rejects(Session.open(join(dir, 'video.tsx'), { cache: false }), (error: SessionError) => /Panorama not found: dawn\.hdr/.test(error.message) && /outside the project folder/.test(error.message));
});

test('sound files are found however they are named, and played as asked', { timeout: 120_000 }, async () => {
  const dir = project(`import { Layer, Music, Scene, Sfx, asset, defineVideo } from 'kinelume'; import { score } from 'kinelume/score'; import bed from './sounds/bed.wav';
    const tune = score({ tempo: 60 }, (m) => { m.track({ src: './sounds/bed.wav' }, { human: 0, room: 0 }).note(6, 'C4', 1); });
    export default defineVideo({ width: 160, height: 90, fps: 10, render: () => <Scene id="a" duration={8}><Layer />
      <Music src={bed} duration={1.5} gain={0.5} volume={[[0, 1], [0.75, 1], [0.76, 0]]} fadeIn={0} fadeOut={0} /><Sfx src={asset('sounds/bed.wav')} at={2} duration={1} pan={-1} gain={0.5} />
      <Sfx src="sounds/bed.wav" at={4} duration={1} pitch={12} gain={0.5} /><Music score={tune} gain={0.5} /></Scene> });`);
  mkdirSync(join(dir, 'sounds'));
  ffmpeg('-f', 'lavfi', '-i', 'sine=f=440:d=3', '-ac', '2', join(dir, 'sounds', 'bed.wav'));
  const session = await Session.open(join(dir, 'video.tsx'), { cache: false });
  try {
    const { file } = (await session.soundtrack())!;
    const level = (from: number, length: number, side: string, tone = '') => { const text = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(from), '-t', String(length), '-i', file, '-af', `pan=mono|c0=${side}${tone},volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr; return Number(/mean_volume: (-?[\d.]+)/.exec(text)![1]); };
    assert.ok(level(0.1, 0.5, 'c0') > -40 && level(0.9, 0.5, 'c0') < -70, 'an imported file, turned down after 0.75 s');
    assert.ok(level(2.1, 0.8, 'c0') > level(2.1, 0.8, 'c1') + 40, 'on the left alone');
    assert.ok(level(4.1, 0.8, 'c0', ',bandpass=f=880:w=60') > level(4.1, 0.8, 'c0', ',bandpass=f=440:w=60') + 12, 'an octave up');
    assert.ok(level(6.1, 0.8, 'c0') > -40, 'a recording as a player of a score');
  } finally { await session.close(); }
  for (const [src, why] of [['https://example.com/a.mp3', /on the internet/], ['../a.mp3', /outside the project/], ['notes.txt', /not a supported audio/]] as const) {
    writeFileSync(join(dir, 'video.tsx'), `import { Layer, Music, Scene, defineVideo } from 'kinelume'; export default defineVideo({ width: 160, height: 90, fps: 10, render: () => <Scene id="a" duration={1}><Layer /><Music src="${src}" /></Scene> });`);
    const other = await Session.open(join(dir, 'video.tsx'), { cache: false });
    try { await assert.rejects(Promise.resolve(other.soundtrack()), why); } finally { await other.close(); }
  }
});

test('a Lottie player is driven by the time of the video', { timeout: 120_000 }, async () => {
  // Stands in for lottie-web, with the two calls that KineLume makes.
  const dir = project(`import { Layer, Lottie, Scene, defineTheme, defineVideo } from 'kinelume'; ${PLAIN}
    const player = { loadAnimation: ({ container, animationData }) => { const bar = document.createElement('div'); Object.assign(bar.style, { height: '100%', background: animationData.colour }); container.append(bar); return { goToAndStop: (ms) => { bar.style.width = ms / 10 + 'px'; }, destroy: () => bar.remove() }; } };
    export default defineVideo({ width: 200, height: 60, fps: 10, theme, render: () => <Scene id="a" duration={2}><Layer><Lottie player={player} data={{ colour: 'rgb(255, 0, 0)' }} timelineAt={0.5} speed={2} style={{ position: 'absolute', left: 0, top: 0, width: 200, height: 60 }} /></Layer></Scene> });`);
  const session = await Session.open(join(dir, 'video.tsx'), { cache: false });
  try {
    const before = await pixels(session, 3), later = await pixels(session, 10);
    assert.ok(near(before(20, 30), [64, 64, 64]), 'it has not begun');
    assert.ok(near(later(90, 30), [255, 0, 0]) && near(later(110, 30), [64, 64, 64]), 'half a second at twice the speed is a second');
  } finally { await session.close(); }
});

test('kinelume add brings files in, says what they are, and never overwrites', { timeout: 120_000 }, () => {
  const dir = project('export default 1;'), away = mkdtempSync(join(folder, 'away-'));
  ffmpeg('-f', 'lavfi', '-i', 'sine=f=440:d=1', join(away, 'My song (1).mp3'));
  ffmpeg('-f', 'lavfi', '-i', 'testsrc=s=64x36:r=25:d=1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', join(away, 'clip.mov'));
  ffmpeg('-f', 'lavfi', '-i', 'testsrc=s=64x36', '-frames:v', '1', join(away, 'scan.tiff'));
  mkdirSync(join(away, 'fire')); ffmpeg('-f', 'lavfi', '-i', 'testsrc=s=64x36:r=10:d=1', join(away, 'fire', 'f_%04d.png'));
  writeFileSync(join(away, 'a.obj'), 'mtllib sub/a.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'); mkdirSync(join(away, 'sub')); writeFileSync(join(away, 'sub', 'a.mtl'), 'newmtl m\n');
  const add = (...files: string[]) => { const run = spawnSync(process.execPath, ['--import', 'tsx', join(root, 'src/cli.ts'), 'add', dir, ...files.map((f) => (/^https?:/.test(f) ? f : join(away, f))), '--json'], { encoding: 'utf8', cwd: root }); return { ...(JSON.parse(run.stdout) as { ok: boolean; added: { path: string; kind: string; about: string; use: string }[]; failed: string[] }), status: run.status }; };
  const first = add('My song (1).mp3', 'clip.mov', 'scan.tiff', 'fire', 'a.obj');
  assert.deepEqual(first.added.map((a) => a.path), ['audio/My-song-1.mp3', 'footage/clip.mov', 'images/scan.png', 'footage/fire/f_%04d.png', 'models/a/a.obj']);
  assert.match(first.added[1]!.about, /64 × 36, 25 fps, 1 s, h264/);
  assert.match(first.added[3]!.about, /10 pictures/);
  assert.ok(existsSync(join(dir, 'models/a/sub/a.mtl')) && existsSync(join(dir, 'images/scan.png')) && readdirSync(join(dir, 'footage/fire')).length === 10);
  // The same file again is the same file; another one with its name gets a name of its own.
  assert.equal(add('clip.mov').added[0]!.path, 'footage/clip.mov');
  const kept = readFileSync(join(dir, 'footage/clip.mov'));
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=64x36:r=25:d=1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', join(away, 'clip.mov'));
  assert.equal(add('clip.mov').added[0]!.path, 'footage/clip-2.mov');
  assert.ok(kept.equals(readFileSync(join(dir, 'footage/clip.mov'))));
  writeFileSync(join(away, 'tool.exe'), 'x');
  const refused = add('tool.exe', 'gone.wav', 'https://example.com/a.mp3');
  assert.equal(refused.status, 1);
  assert.match(refused.failed.join('\n'), /does not know what to do with tool\.exe[\s\S]*There is no file[\s\S]*address on the internet/);
});
