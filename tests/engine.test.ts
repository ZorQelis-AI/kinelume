// What the engine promises about pictures, time and its cache. Where Chrome can draw the same thing by itself (a CSS
// transform instead of a Motion), its picture is the reference. Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { Browser } from 'puppeteer-core';
import { serve } from '../src/engine/server';
import { Session, type SessionOptions } from '../src/engine/session';
import { exactFps, fpsArg, fpsProblem } from '../src/shared/format';
import { resolveDocument } from '../src/shared/timeline';
import { themes } from '../src/authoring/theme';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-engine-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const PLAIN = `defineTheme({ colors: { bg: '#ffffff', text: '#111111' }, effects: {} })`;
function project(source: string, size = 'width: 480, height: 270, fps: 10') {
  const dir = mkdtempSync(join(folder, 'p-'));
  writeFileSync(join(dir, 'package.json'), '{"private":true}');
  writeFileSync(join(dir, 'video.tsx'), `import { Backdrop, HtmlClip, Layer, Live, Motion, Music, Scene, Sfx, Video, defineTheme, defineVideo, keys, tween } from 'kinelume';
const theme = ${PLAIN};
const text = { position: 'absolute' as const, left: 30, top: 30, font: '600 24px "Inter Variable"', color: '#111', whiteSpace: 'nowrap' as const };
export default defineVideo<any>({ ${size}, theme, render: (props) => (<>${source}</>) });`);
  return { dir, entry: join(dir, 'video.tsx') };
}

/** Opens a session that fails the test if Chrome reports a WebGL error: those leave an old picture in place, silently. */
async function open(entry: string, options: SessionOptions = {}) {
  const problems: string[] = [];
  const session = await Session.open(entry, { cache: false, log: (m) => { if (/WebGL: (INVALID|CONTEXT)/.test(m)) problems.push(m); }, ...options });
  return Object.assign(session, { problems });
}

let shots = 0;
/** PSNR of two PNGs in dB (Infinity when identical). */
function psnr(a: Buffer, b: Buffer) {
  const [one, two] = [join(folder, `${++shots}-a.png`), join(folder, `${shots}-b.png`)];
  writeFileSync(one, a);
  writeFileSync(two, b);
  const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', one, '-i', two, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const value = /average:(inf|[0-9.]+)/.exec(log)?.[1];
  return value === 'inf' ? Infinity : Number(value);
}
const firstOf = (session: Session, id: string) => session.doc.scenes.find((s) => s.id === id)!.first;

test('text at rest is exactly what Chrome draws, after an overshoot too, and enlarged text is sharp however it is nested', { timeout: 120_000 }, async () => {
  const { entry } = project(`
    <Scene id="rest" duration={1}><Layer><div style={text}>Crisp at rest 0123</div></Layer></Scene>
    <Scene id="pop" duration={1}><Layer><Motion enter="pop" duration={0.3} style={text}>Crisp at rest 0123</Motion></Layer></Scene>
    <Scene id="settle" duration={1}><Layer><Motion animate={{ scale: keys([0, 1.06], [0.2, 1]) }} style={text}>Crisp at rest 0123</Motion></Layer></Scene>
    <Scene id="css" duration={1}><Layer><div style={{ ...text, left: 180, top: 110, fontSize: 12, transform: 'scale(3)' }}>Sharp when large</div></Layer></Scene>
    <Scene id="own" duration={1}><Layer><Motion animate={{ scale: 3 }} style={{ ...text, left: 180, top: 110, fontSize: 12 }}>Sharp when large</Motion></Layer></Scene>
    <Scene id="nested" duration={1}><Layer><Motion animate={{ scale: 3 }} style={{ ...text, left: 180, top: 110, fontSize: 12 }}><Motion>Sharp when large</Motion></Motion></Layer></Scene>`);
  const session = await open(entry);
  try {
    const at = async (id: string) => session.png(firstOf(session, id) + 9);
    const rest = await at('rest');
    assert.equal(psnr(await at('pop'), rest), Infinity, 'after "pop"');
    assert.equal(psnr(await at('settle'), rest), Infinity, 'after a slight zoom');
    const [own, nested] = [psnr(await at('own'), await at('css')), psnr(await at('nested'), await at('css'))];
    assert.ok(own > 36 && Math.abs(own - nested) < 0.5, `enlarged: ${own} dB; inside an enlarged element: ${nested} dB`);
    assert.deepEqual(session.problems, []);
  } finally {
    await session.close();
  }
});

test('overflow cuts moving elements where Chrome does: carried by their card, rounded, and under a camera', { timeout: 120_000 }, async () => {
  const card = `position: 'absolute' as const, left: 80, top: 50, width: 200, height: 140, overflow: 'hidden' as const, background: '#2244cc'`;
  const strip = `position: 'absolute' as const, left: 0, top: 0, width: 200, height: 140, background: '#ee3322'`;
  const { entry } = project(`
    <Scene id="a1" duration={0.5}><Layer><Motion animate={{ x: 120 }} style={{ ${card} }}><Motion style={{ ${strip} }} /></Motion></Layer></Scene>
    <Scene id="a2" duration={0.5}><Layer><div style={{ ${card}, transform: 'translateX(120px)' }}><div style={{ ${strip} }} /></div></Layer></Scene>
    <Scene id="b1" duration={0.5}><Layer><div style={{ ${card}, borderRadius: 40, border: '6px solid #111' }}><Motion animate={{ x: 90 }} style={{ ${strip} }} /></div></Layer></Scene>
    <Scene id="b2" duration={0.5}><Layer><div style={{ ${card}, borderRadius: 40, border: '6px solid #111' }}><div style={{ ${strip}, transform: 'translateX(90px)' }} /></div></Layer></Scene>
    <Scene id="c1" duration={0.5} camera={{ scale: 1.5 }}><Layer><div style={{ ${card} }}><Motion animate={{ x: 20 }} style={{ ${strip} }} /></div></Layer></Scene>
    <Scene id="c2" duration={0.5}><Layer><div style={{ position: 'absolute', inset: 0, transform: 'scale(1.5)' }}><div style={{ ${card} }}><div style={{ ${strip}, transform: 'translateX(20px)' }} /></div></div></Layer></Scene>`);
  const session = await open(entry);
  try {
    for (const [name, what] of [['a', 'a card that moves'], ['b', 'a rounded card with a border'], ['c', 'a zoomed camera']] as const) {
      const db = psnr(await session.png(firstOf(session, `${name}1`) + 2), await session.png(firstOf(session, `${name}2`) + 2));
      assert.ok(db > 36, `${what}: ${db} dB against Chrome`);
    }
  } finally {
    await session.close();
  }
});

test('live elements follow their time while they change size on screen, HTML clips included', { timeout: 120_000 }, async (t) => {
  const { dir, entry } = project(`
    <Scene id="a" duration={2}><Layer><HtmlClip src="clip.html" enter="scale" at={0.2} style={{ left: 200, top: 20, width: 220, height: 220 }} /></Layer></Scene>
    <Scene id="b" duration={1}><Layer><div className="slide" style={{ position: 'absolute', left: 10, top: 100, width: 40, height: 40, background: '#111', animation: 'go 1s linear forwards' }} /><style>{'@keyframes go { to { transform: translateX(400px) } }'}</style></Layer></Scene>`);
  writeFileSync(join(dir, 'clip.html'), `<!doctype html><style>body{margin:0;overflow:hidden}div{position:absolute;left:0;top:90px;width:40px;height:40px;background:#e00;animation:go 2s linear both}@keyframes go{to{transform:translateX(180px)}}</style><div></div>`);
  const drawn = await open(entry);
  const before = process.env.KINELUME_LIVE;
  process.env.KINELUME_LIVE = 'screenshot';
  const photographed = await open(entry).finally(() => { if (before === undefined) delete process.env.KINELUME_LIVE; else process.env.KINELUME_LIVE = before; });
  try {
    if (await drawn.resolveLive() !== 'canvas') return t.skip('this Chrome cannot draw elements into a canvas');
    assert.equal(await photographed.resolveLive(), 'screenshot');
    // The element is small at frame 3 (it is still arriving) and full size later.
    for (const frame of [3, 15, 6, 19]) {
      const db = psnr(await drawn.png(frame), await photographed.png(frame));
      assert.ok(db > 38, `frame ${frame}: ${db} dB`);
    }
    const png = await drawn.png(firstOf(drawn, 'b') + 8);
    const pixel = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', 'format=gray,crop=1:1:350:120', '-f', 'rawvideo', '-'], { input: png })[0]!;
    assert.ok(pixel < 60, `a CSS animation in a plain layer is drawn where it goes (${pixel})`);
    assert.deepEqual(drawn.problems, []);
  } finally {
    await Promise.all([drawn.close(), photographed.close()]);
  }
});

test('a scene keeps its pictures when others change: length, styles and elements elsewhere do not touch it', { timeout: 120_000 }, async () => {
  const { dir, entry } = project(`
    <Scene id="a" duration={props.first ?? 0.5}><Layer>{props.extra && <Motion style={{ ...text, top: 90 }}>More</Motion>}<Motion enter="rise" style={text}>{props.word ?? 'one'}</Motion></Layer></Scene>
    <Scene id="b" duration={0.5}><Backdrop type="aurora" /><Layer><Motion enter="rise" style={text}>two</Motion></Layer></Scene>
    <Scene id="c" duration={0.5}><Layer><Motion style={text}>three</Motion></Layer></Scene>`);
  const session = await Session.open(entry);
  const render = async (props: Record<string, unknown>) => {
    await session.reload(props);
    await session.render(join(dir, 'out.mp4'));
    return [session.stats.renderedSegments, session.stats.cachedSegments];
  };
  try {
    assert.deepEqual(await render({}), [3, 0]);
    assert.deepEqual(await render({ first: 0.8 }), [1, 2], 'a longer first scene');
    assert.deepEqual(await render({ extra: true }), [1, 2], 'one more element in the first scene');
    // 0.53 s ends between frames 5 and 6: the cut goes to a whole frame, and the edited scene shows its edit to the end.
    assert.deepEqual(await render({ first: 0.53, word: 'edited' }), [1, 2]);
    assert.deepEqual(session.doc.scenes.map((s) => [s.first, s.frames]), [[0, 5], [5, 5], [10, 5]]);
    assert.deepEqual(await render({ first: 0.53, word: 'edited' }), [0, 3], 'nothing changed');
  } finally {
    await session.close();
  }
});

test('gradients, filters, clips, masks, patterns and markers work wherever a drawing is shown again', { timeout: 120_000 }, async () => {
  // Right only if its reference works: a green flood, a red gradient, the left halves of two blue boxes, magenta, cyan.
  const card = (y: number, red = 'props.red ?? "#ff0000"') => `<svg width={360} height={60} viewBox="0 0 360 60" style={{ position: 'absolute', left: 0, top: ${y} }}>
    <defs><filter id="fl"><feFlood floodColor="#00ff00" /></filter><linearGradient id="gr"><stop offset="0" stopColor={${red}} /><stop offset="1" stopColor={${red}} /></linearGradient>
      <clipPath id="cl"><rect x={120} width={30} height={60} /></clipPath><mask id="ma" maskUnits="userSpaceOnUse" x={180} y={0} width={60} height={60}><rect x={180} width={30} height={60} fill="#fff" /></mask>
      <pattern id="pa" width={10} height={10} patternUnits="userSpaceOnUse"><rect width={10} height={10} fill="#ff00ff" /></pattern><marker id="mk" markerWidth={60} markerHeight={60} markerUnits="userSpaceOnUse" orient="0"><rect width={50} height={50} fill="#00ffff" /></marker></defs>
    <rect width={55} height={60} filter="url(#fl)" /><rect x={60} width={55} height={60} fill="url(#gr)" /><rect x={120} width={60} height={60} fill="#0000ff" clipPath="url(#cl)" /><rect x={180} width={60} height={60} fill="#0000ff" mask="url(#ma)" />
    <rect x={240} width={55} height={60} fill="url(#pa)" /><path d="M300 5L301 5" fill="none" markerStart="url(#mk)" /></svg>`;
  const scene = (id: string) => `<Scene id="${id}" duration={0.5}><Layer>${card(0)}</Layer><Layer>${card(60)}</Layer><Layer><Motion enter="fade">${card(120)}</Motion><Motion enter="fade">${card(180)}</Motion></Layer></Scene>`;
  const size = 'width: 360, height: 240, fps: 10';
  const { entry } = project(scene('a') + scene('b'), size);
  const wanted = [[25, 0, 255, 0], [85, 255, 0, 0], [135, 0, 0, 255], [165, 255, 255, 255], [195, 0, 0, 255], [225, 255, 255, 255], [265, 255, 0, 255], [325, 0, 255, 255]] as const;
  const session = await Session.open(entry);
  const see = async (frame: number) => {
    const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { input: await session.png(frame) }).stdout;
    return [30, 90, 150, 210].map((y) => wanted.map(([x]) => [...raw.subarray((y * 360 + x) * 3, (y * 360 + x) * 3 + 3)].map((v) => (v > 200 ? 255 : v < 55 ? 0 : v))));
  };
  const rows = (red: number[]) => [0, 1, 2, 3].map(() => wanted.map(([, ...colour], i) => (i === 1 ? red : colour)));
  try {
    assert.deepEqual(session.findings.filter((f) => f.code === 'duplicate-id'), [], 'one drawing shown twice is no mistake');
    for (const frame of [4, 9]) assert.deepEqual(await see(frame), rows([255, 0, 0]), `frame ${frame}`);
    await session.reload({ red: '#ffff00' });
    assert.deepEqual(await see(9), rows([255, 255, 0]), 'a picture is not kept when what it refers to has changed');
  } finally {
    await session.close();
  }
  // The second scene has no definition of its own: it takes the first one's, and is drawn anew when that changes.
  const lent = project(`<Scene id="a" duration={0.5}><Layer>${card(0)}</Layer></Scene><Scene id="b" duration={0.5}><Layer><svg width={360} height={240} style={{ position: 'absolute', left: 0, top: 0 }}><rect width={360} height={240} fill="url(#gr)" /></svg></Layer></Scene>
    <Scene id="c" duration={0.5}><Layer>${card(0, '"#123456"')}</Layer></Scene>`, size);
  const second = await Session.open(lent.entry);
  const middle = async () => [...spawnSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { input: await second.png(7) }).stdout.subarray(0, 3)].map((v) => (v > 200 ? 255 : v < 55 ? 0 : v));
  try {
    assert.deepEqual(second.findings.filter((f) => f.code === 'duplicate-id').map((f) => [f.scene, f.element]), [['c', '#gr']], 'two different ones with one name are');
    assert.deepEqual(await middle(), [255, 0, 0]);
    await second.reload({ red: '#ffff00' });
    assert.deepEqual(await middle(), [255, 255, 0]);
  } finally {
    await second.close();
  }
});

test('a long scene is kept in pieces, so a stopped render goes on where it was', { timeout: 120_000 }, async () => {
  const { dir, entry } = project(`<Scene id="long" duration={40}><Backdrop type="gradient" /><Layer><Motion style={text}>Long</Motion></Layer></Scene>`, 'width: 160, height: 90, fps: 10');
  const session = await Session.open(entry);
  try {
    const stop = new AbortController();
    await assert.rejects(session.render(join(dir, 'out.mp4'), { signal: stop.signal, onProgress: (p) => { if (p.frames >= 210) stop.abort(new Error('enough')); } }), /enough/);
    const kept = readdirSync(join(dir, '.kinelume', 'segments')).filter((f) => f.endsWith('.json')).length;
    assert.ok(kept >= 2, `${kept} pieces kept`);
    const seen: boolean[] = [];
    await session.render(join(dir, 'out.mp4'), { onProgress: (p) => seen.push(p.cached) });
    assert.ok(seen.includes(true) && seen.includes(false), 'finished pieces are reused and the rest is rendered');
    const frames = execFileSync('ffprobe', ['-v', 'error', '-count_packets', '-select_streams', 'v', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', join(dir, 'out.mp4')]).toString().trim();
    assert.equal(frames, '400');
  } finally {
    await session.close();
  }
});

test('footage shows exactly the frame of its time, also from a file whose index is at the end', { timeout: 120_000 }, async () => {
  const { dir, entry } = project(`<Scene id="a" duration={4}><Layer><Video src="clip.mp4" style={{ position: 'absolute', left: 0, top: 0, width: 480, height: 270 }} /></Layer></Scene>`, 'width: 480, height: 270, fps: 30');
  // Every frame has its own grey level; the index (moov) comes last, FFmpeg's default.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', "color=black:s=480x270:r=30:d=4,geq=lum='16+mod(N*37\\,200)':cb=128:cr=128,noise=alls=12:allf=t", '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-b:v', '20M', '-g', '40', join(dir, 'clip.mp4')]);
  const session = await open(entry);
  const level = (png: Buffer) => { const data = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', 'format=gray', '-f', 'rawvideo', '-'], { input: png }); return data.reduce((s, v) => s + v, 0) / data.length; };
  try {
    assert.deepEqual(session.findings.filter((f) => f.level === 'error'), []);
    for (const frame of [0, 1, 2, 50, 101, 119, 7]) {
      const expected = ((frame * 37) % 200) * (255 / 219);
      const got = level(await session.png(frame));
      assert.ok(Math.abs(got - expected) < 8, `frame ${frame}: grey ${got.toFixed(1)}, not ${expected.toFixed(1)}`);
    }
  } finally {
    await session.close();
  }
});

test('the server answers byte ranges, and refuses impossible ones', async () => {
  const root = join(folder, 'ranges');
  mkdirSync(root);
  writeFileSync(join(root, 'a.mp4'), Buffer.from('0123456789'));
  const server = await serve({ project: root, build: root, cache: root, segments: root, modules: [] });
  const { port } = new URL(server.url);
  const get = (range?: string, method = 'GET') => new Promise<{ status: number; body: string; range?: string; length?: string }>((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path: '/project/a.mp4', headers: { host: `127.0.0.1:${port}`, ...(range ? { range } : {}) } }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; }).on('end', () => done({ status: res.statusCode!, body, range: res.headers['content-range'], length: res.headers['content-length'] }));
    });
    req.on('error', fail).end();
  });
  try {
    assert.deepEqual(await get(), { status: 200, body: '0123456789', range: undefined, length: '10' });
    assert.deepEqual(await get('bytes=2-4'), { status: 206, body: '234', range: 'bytes 2-4/10', length: '3' });
    assert.deepEqual(await get('bytes=7-'), { status: 206, body: '789', range: 'bytes 7-9/10', length: '3' });
    assert.deepEqual(await get('bytes=-2'), { status: 206, body: '89', range: 'bytes 8-9/10', length: '2' });
    assert.equal((await get('bytes=20-30')).status, 416);
    assert.deepEqual(await get(undefined, 'HEAD'), { status: 200, body: '', range: undefined, length: '10' });
  } finally {
    await server.close();
  }
});

test('broadcast frame rates are exact fractions, in the document and in the file', { timeout: 120_000 }, async () => {
  assert.equal(exactFps(29.97), 30000 / 1001);
  assert.equal(fpsArg(exactFps(23.976)), '24000/1001');
  assert.equal(fpsArg(60), '60');
  assert.equal(fpsProblem(59.94), null);
  assert.match(fpsProblem(29.5)!, /broadcast rate/);
  const { dir, entry } = project(`<Scene id="a" duration={2}><Backdrop type="gradient" /></Scene>`, 'width: 160, height: 90, fps: 29.97');
  const session = await Session.open(entry);
  try {
    for (const file of ['a.mp4', 'b.webm']) {
      await session.render(join(dir, file));
      const rate = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', join(dir, file)]).toString().trim();
      const [n, d] = rate.split('/').map(Number);
      assert.ok(Math.abs(n! / d! - 30000 / 1001) < 0.02, `${file}: ${rate}`);
    }
  } finally {
    await session.close();
  }
});

test('scenes begin on whole frames, and rounding never adds up', () => {
  const { doc } = resolveDocument({
    width: 1920, height: 1080, fps: 30, theme: themes.aurora, findings: [], audio: [],
    scenes: Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, duration: 1.01, transition: null, effects: {}, camera: {}, audio: [], layers: [] })),
  });
  doc.scenes.forEach((s, i) => {
    assert.equal(s.first, i ? doc.scenes[i - 1]!.first + doc.scenes[i - 1]!.frames : 0);
    assert.ok(Math.abs(s.start - i * 1.01) <= 0.5 / 30 + 1e-9, `scene ${i} starts at ${s.start}`);
  });
  assert.equal(Math.round(doc.duration * 30), Math.round(30 * 1.01 * 30));
});

test('music that is longer than the video fades out with it, and loops when asked', { timeout: 120_000 }, async () => {
  const { dir, entry } = project(`<Music src={props.src} loop={props.loop} gain={0.5} /><Scene id="a" duration={4}><Backdrop type="gradient" /></Scene>`, 'width: 160, height: 90, fps: 10');
  for (const [name, seconds] of [['long.wav', 20], ['short.wav', 1.5]] as const) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-ar', '48000', join(dir, name)]);
  const levels = async (props: Record<string, unknown>) => {
    const session = await Session.open(entry, { props });
    try {
      const { file } = (await session.soundtrack())!;
      const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 's16le', '-ac', '1', '-ar', '8000', '-'], { maxBuffer: 1 << 26 });
      return (from: number) => { let e = 0; for (let i = 0; i < 800; i++) e += (pcm.readInt16LE((Math.round(from * 8000) + i) * 2) / 32768) ** 2; return Math.sqrt(e / 800); };
    } finally {
      await session.close();
    }
  };
  const long = await levels({ src: 'long.wav' });
  assert.ok(long(3.88) < long(1.5) * 0.15, `the end is faded: ${long(3.88)} against ${long(1.5)}`);
  const once = await levels({ src: 'short.wav' });
  assert.ok(once(2.4) < 0.001, 'a short song ends');
  const loop = await levels({ src: 'short.wav', loop: true });
  assert.ok(loop(2.2) > loop(0.8) * 0.6, `a looped one goes on: ${loop(2.2)}`);
});

test('a finished process ends at once and leaves no browser profile behind', { timeout: 240_000 }, async (t) => {
  const { entry } = project(`<Scene id="a" duration={0.5}><Backdrop type="gradient" /></Scene>`, 'width: 160, height: 90, fps: 10');
  const started = performance.now();
  const session = await Session.open(entry);
  await session.png(0);
  // Its helpers are asked for while it lives: ended by the head alone, the graphics process sometimes stayed for minutes.
  const browser = await (session as unknown as { browser: Promise<Browser> }).browser, main = browser.process()!;
  const { processInfo } = await (await browser.target().createCDPSession()).send('SystemInfo.getProcessInfo');
  assert.ok(processInfo.length > 1);
  await session.close();
  assert.ok(performance.now() - started < 60_000);
  const alive = () => processInfo.filter(({ id }) => { try { process.kill(id, 0); return true; } catch { return false; } });
  for (let i = 0; i < 120 && alive().length; i++) await new Promise((done) => { setTimeout(done, 500); });
  assert.deepEqual(alive(), [], 'the browser takes its helpers along');
  const mine = () => readdirSync(tmpdir()).filter((name) => name.startsWith(`kinelume-chrome-${process.pid}-`));
  // All processes have ended by now (seen above). A Windows that is busy with other things can still take minutes to clear
  // them away, and keeps their files until then: the next run sweeps those folders.
  const ended = () => main.exitCode !== null || main.signalCode !== null;
  for (let i = 0; i < 120 && mine().length && !ended(); i++) await new Promise((done) => { setTimeout(done, 500); });
  if (mine().length && !ended()) return t.skip('Windows has not cleared the ended browser away yet');
  // From here on nothing holds them, and they are tried again every two seconds.
  for (let i = 0; i < 60 && mine().length; i++) await new Promise((done) => { setTimeout(done, 500); });
  assert.deepEqual(mine(), [], 'profiles are removed when the session closes');
});

test('a photograph drawn at once and one read back from its file are the same picture', { timeout: 120_000 }, async () => {
  // Soft shadows and half-transparent colours: where rounding would show.
  const { entry } = project(`<Scene id="one" duration={1}><Layer>
    <Motion style={{ position: 'absolute', left: 30, top: 30, width: 500, height: 200, background: 'linear-gradient(90deg, rgba(255,80,10,0.05), rgba(20,120,255,0.9))', boxShadow: '0 10px 60px rgba(120,20,200,0.7)' }}>Soft edges</Motion>
  </Layer></Scene>`);
  const frame = async () => {
    const session = await Session.open(entry);
    try { const png = await session.png(3); return { png, baked: session.stats.bakedPlanes, cached: session.stats.cachedPlanes }; } finally { await session.close(); }
  };
  const first = await frame(), second = await frame();
  assert.ok(first.baked > 0 && second.baked === 0 && second.cached > 0, 'photographed once, then read');
  assert.ok(first.png.equals(second.png), 'the same to the pixel');
});
