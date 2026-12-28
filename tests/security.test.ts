// Regression tests for the security fixes of 0.3: what project code can reach.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createListener } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { bundle, BuildError, projectRoot } from '../src/engine/bundle';
import { CONTENT_POLICY, contained, packaged, serve } from '../src/engine/server';
import { connect } from 'node:net';
import { Session, SessionError } from '../src/engine/session';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-security-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const VIDEO = (body: string, imports = '') => `
  import { Layer, Motion, Scene, defineVideo } from 'kinelume';
  ${imports}
  export default defineVideo({ width: 320, height: 180, fps: 10, render: () => (
    <Scene id="a" duration={1}><Layer><Motion style={{ position: 'absolute', left: 20, top: 20, color: '#fff', font: '700 30px sans-serif' }}>${body}</Motion></Layer></Scene>
  ) });`;

/** A project as users have them: a folder with a package.json (so the temp folder's surroundings do not matter). */
function project(name: string, source: string, files: Record<string, string> = {}) {
  const dir = join(folder, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'video.tsx'), source);
  if (!('package.json' in files)) writeFileSync(join(dir, 'package.json'), '{ "private": true }');
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return join(dir, 'video.tsx');
}

const buildCodes = async (entry: string, allowPaths?: string[]) => {
  try {
    await bundle(entry, join(folder, 'build', String(Math.random()).slice(2)), { allowPaths });
    return [];
  } catch (error) {
    assert.ok(error instanceof BuildError, String(error));
    return error.findings.map((f) => f.code);
  }
};

test('project code cannot import files from outside the project folder', async () => {
  mkdirSync(join(folder, 'secrets'), { recursive: true });
  writeFileSync(join(folder, 'secrets', 'creds.json'), '{"key":"secret"}');
  const entry = project('outside', VIDEO('{creds.key}', "import creds from '../secrets/creds.json';"));
  assert.deepEqual(await buildCodes(entry), ['import-outside-project']);
});

test('dotfiles inside the project cannot be imported either', async () => {
  const entry = project('dotfile', VIDEO('{env.key}', "import env from './.private/env.json';"), { '.private/env.json': '{"key":"x"}' });
  assert.deepEqual(await buildCodes(entry), ['import-outside-project']);
});

test('ordinary project files, packages and explicitly allowed folders still import', async () => {
  mkdirSync(join(folder, 'shared'), { recursive: true });
  writeFileSync(join(folder, 'shared', 'brand.json'), '{"name":"Acme"}');
  const inside = project('inside', VIDEO('{data.name} {String(!!gsap)}', "import data from './data/brand.json'; import { gsap } from 'gsap';"), { 'data/brand.json': '{"name":"Acme"}' });
  assert.deepEqual(await buildCodes(inside), []);
  const shared = project('shared-user', VIDEO('{brand.name}', "import brand from '../shared/brand.json';"));
  assert.deepEqual(await buildCodes(shared), ['import-outside-project']);
  assert.deepEqual(await buildCodes(shared, [join(folder, 'shared')]), [], 'a folder listed in allowPaths is allowed');
});

test('a workspace (pnpm-workspace.yaml or "workspaces") is one project: its packages can be imported', async () => {
  const ws = join(folder, 'workspace');
  mkdirSync(join(ws, 'packages', 'brand'), { recursive: true });
  writeFileSync(join(ws, 'pnpm-workspace.yaml'), 'packages: ["packages/*", "videos/*"]');
  writeFileSync(join(ws, 'packages', 'brand', 'brand.json'), '{"name":"Acme"}');
  const entry = project('workspace/videos/launch', VIDEO('{brand.name}', "import brand from '../../packages/brand/brand.json';"));
  assert.equal(projectRoot(join(ws, 'videos', 'launch')), realpathSync.native(ws)); // macOS: /var is /private/var; Windows: RUNNER~1 is runneradmin
  assert.deepEqual(await buildCodes(entry), []);
});

test('a package.json in the home folder does not make the whole home folder the project', () => {
  const home = join(folder, 'home');
  mkdirSync(join(home, 'loose'), { recursive: true });
  writeFileSync(join(home, 'package.json'), '{}');
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    assert.equal(projectRoot(join(home, 'loose')).toLowerCase(), join(realpathSync.native(home), 'loose').toLowerCase());
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('a package may be a link into a store, but nothing leads out of a package or to a folder that is none', async () => {
  const at = join(folder, 'linked'), modules = join(at, 'node_modules'), store = join(at, 'elsewhere', 'node_modules', 'pkg'), secret = join(at, 'secret');
  for (const dir of [modules, join(modules, '@scope'), store, secret]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(store, 'a.wasm'), 'a'); writeFileSync(join(secret, 'b.json'), 'b');
  symlinkSync(store, join(modules, 'pkg'), 'junction'); symlinkSync(store, join(modules, '@scope', 'pkg'), 'junction');
  symlinkSync(secret, join(modules, 'notes'), 'junction'); symlinkSync(secret, join(store, 'out'), 'junction');
  assert.equal(await packaged(modules, 'pkg/a.wasm'), join(realpathSync.native(store), 'a.wasm')); assert.ok(await packaged(modules, '@scope/pkg/a.wasm'));
  for (const path of ['notes/b.json', 'pkg/out/b.json', 'pkg/../../secret/b.json', '../secret/b.json', 'pkg', '', '..', '@scope']) assert.equal(await packaged(modules, path), null, path);
});

test('a syntax error becomes a build finding with the file and line', async () => {
  const entry = project('syntax', `import { Scene, defineVideo } from 'kinelume';\nexport default defineVideo({ render: () => <Scene id="a" duration={1}> });\n`);
  try {
    await Session.open(entry);
    assert.fail('opening should fail');
  } catch (error) {
    assert.ok(error instanceof SessionError);
    const build = error.findings.filter((f) => f.code === 'build');
    assert.ok(build.length > 0);
    assert.match(build[0]!.element ?? '', /^video\.tsx:2:\d+$/);
  }
});

test('the content policy forbids connections to any other origin', () => {
  assert.match(CONTENT_POLICY, /connect-src 'self' data: blob:/);
  assert.match(CONTENT_POLICY, /object-src 'none'/);
  assert.doesNotMatch(CONTENT_POLICY, /\*/);
});

test('a WebSocket or EventSource from project code is blocked and reported', { timeout: 120_000 }, async () => {
  const hits: string[] = [];
  const listener = createServer((request, response) => { hits.push(`http ${request.url}`); response.end(); });
  listener.on('upgrade', (request, socket) => { hits.push(`ws ${request.url}`); socket.destroy(); });
  await new Promise<void>((done) => listener.listen(0, '127.0.0.1', done));
  const port = (listener.address() as { port: number }).port;
  const entry = project('egress', VIDEO('Hello', `
    try { new WebSocket('ws://127.0.0.1:${port}/ws'); } catch {}
    try { new EventSource('http://127.0.0.1:${port}/sse'); } catch {}
    try { navigator.sendBeacon('http://127.0.0.1:${port}/beacon', 'x'); } catch {}`));
  const session = await Session.open(entry);
  try {
    // Give a connection that slipped through time to arrive.
    await new Promise((done) => setTimeout(done, 500));
    assert.deepEqual(hits, [], 'nothing may reach another local port');
    const blocked = session.findings.filter((f) => f.code === 'network').map((f) => f.message).join('\n');
    assert.match(blocked, /ws:\/\/127\.0\.0\.1/);
    assert.match(blocked, /\/sse/);
  } finally {
    await session.close();
    listener.close();
  }
});

test('nothing that a project can start reaches another program on this computer', { timeout: 180_000 }, async () => {
  const hits: string[] = [];
  // A bare listener: it hears every kind of connection, whatever is spoken on it.
  const listener = createListener((socket) => { hits.push('a connection'); socket.on('error', () => {}); socket.once('data', (d) => hits.push(d.toString('latin1').split('\r\n')[0]!)); });
  await new Promise<void>((done) => listener.listen(0, '127.0.0.1', done));
  const at = `127.0.0.1:${(listener.address() as { port: number }).port}`;
  const calls = (from: string) => `try { new WebSocket('ws://${at}/${from}'); } catch {} try { fetch('http://${at}/${from}', { mode: 'no-cors' }).catch(() => {}); } catch {}`;
  const entry = project('reach', `
    import { Layer, Scene, defineVideo } from 'kinelume';
    const run = (what: () => unknown) => { try { Promise.resolve(what()).catch(() => {}); } catch {} };
    run(() => new Worker('/project/worker.js'));
    run(() => navigator.serviceWorker.register('/project/worker.js'));
    run(() => window.open('http://${at}/window'));
    run(() => { const a = document.createElement('a'); a.href = 'http://${at}/link'; a.target = '_blank'; document.body.append(a); a.click(); a.remove(); });
    run(() => { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = 'http://${at}'; document.head.append(l); });
    run(async () => { const p = new RTCPeerConnection({ iceServers: [{ urls: 'turn:${at}?transport=tcp', username: 'u', credential: 'c' }] }); p.createDataChannel('x'); await p.setLocalDescription(await p.createOffer()); });
    export default defineVideo({ width: 320, height: 180, fps: 10, render: () => <Scene id="a" duration={1}><Layer><h1>Hello</h1><iframe src="/project/picture.svg" /></Layer></Scene> });`,
  { 'worker.js': calls('worker'), 'picture.svg': `<svg xmlns="http://www.w3.org/2000/svg"><script>${calls('picture')}</script></svg>` });
  const session = await Session.open(entry, { scale: 0.5 });
  try {
    assert.equal((await session.png(0)).subarray(1, 4).toString(), 'PNG', 'and the video is drawn all the same');
    await new Promise((done) => setTimeout(done, 2500));
    assert.deepEqual(hits, []);
    assert.ok(session.findings.some((f) => f.code === 'network' && /window/.test(f.message)), JSON.stringify(session.findings));
  } finally {
    await session.close();
    listener.close();
  }
});

test('hidden files stay hidden whatever name leads to them, and other sites are not answered', async () => {
  const at = join(folder, 'names');
  mkdirSync(join(at, '.private'), { recursive: true });
  writeFileSync(join(at, '.private', 'data.json'), '{}'); writeFileSync(join(at, 'open.json'), '{}');
  symlinkSync(join(at, '.private'), join(at, 'link'), 'junction');
  const server = await serve({ project: at, build: at, cache: at, segments: at, modules: [] });
  const status = async (path: string, headers = {}) => (await fetch(`${server.url}/project/${path}`, { headers })).status;
  try {
    assert.equal(await status('open.json'), 200);
    // PRIVAT~1 is what Windows calls .private in its short names, where it still gives them.
    for (const path of ['.private/data.json', 'link/data.json', 'PRIVAT~1/data.json']) assert.equal(await status(path), 404, path);
    assert.equal(await contained(at, 'link/data.json'), null);
    for (const site of ['cross-site', 'same-site']) assert.equal(await status('open.json', { 'sec-fetch-site': site }), 403, site);
    const reply = await fetch(`${server.url}/project/open.json`, { headers: { 'sec-fetch-site': 'same-origin' } });
    assert.equal(reply.headers.get('content-security-policy'), CONTENT_POLICY, 'a worker or a drawing brings its policy with it');
    assert.equal(reply.headers.get('cross-origin-resource-policy'), 'same-origin');
  } finally {
    await server.close();
  }
});

test('the frame uplink takes only this session\'s token, at its own address, and delivers frames in order', async () => {
  const empty = mkdtempSync(join(folder, 'uplink-'));
  const server = await serve({ project: empty, build: empty, cache: empty, segments: empty, modules: [] });
  const received: string[] = [];
  server.onRaw('seg', async (data) => { received.push(`seg:${data.length}:${data[0]}`); });
  const port = Number(new URL(server.url).port);
  /** The status line the server answers a WebSocket handshake with. */
  const handshake = (host: string, protocol: string) => new Promise<string>((done) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('data', (d) => { done(d.toString('latin1').split('\r\n')[0]!); socket.destroy(); });
    socket.write(`GET /uplink HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: ${protocol}\r\n\r\n`);
  });
  try {
    assert.match(await handshake(`127.0.0.1:${port}`, `kinelume.${server.token}`), / 101 /);
    assert.match(await handshake(`127.0.0.1:${port}`, 'kinelume.wrong'), / 403 /);
    assert.match(await handshake(`127.0.0.1:${port}`, 'chat'), / 403 /);
    assert.match(await handshake(`evil.example:${port}`, `kinelume.${server.token}`), / 403 /);
    // A real client: frames sent one after another, large ones in many pieces, arrive whole and in order.
    const socket = new WebSocket(`${server.url.replace('http', 'ws')}/uplink`, [`kinelume.${server.token}`]);
    await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('refused')); });
    const replies: unknown[] = [], answered = (n: number) => new Promise<void>((done) => { const look = () => { if (replies.length >= n) done(); }; socket.onmessage = (event) => { replies.push(event.data); look(); }; look(); });
    const send = (label: string | null, size: number, first = 0) => { const frame = new Uint8Array(size); frame[0] = first; if (label !== null) socket.send(label); socket.send(frame); };
    for (const [i, size] of [100_000, 3_110_400, 1, 12_441_600].entries()) send('raw/seg', size, i + 1);
    await answered(4);
    assert.deepEqual([replies, received], [['ok', 'ok', 'ok', 'ok'], ['seg:100000:1', 'seg:3110400:2', 'seg:1:3', 'seg:12441600:4']]);
    // Data without a label, with one that leads elsewhere, or for an encoder that does not wait is refused; the line stays open.
    send(null, 5); send('raw/../x', 5); send('raw/other', 5); send('raw/seg', 2, 9);
    await answered(8);
    assert.ok(replies.slice(4, 7).every((r) => /^error/.test(String(r))), JSON.stringify(replies)); assert.equal(replies[7], 'ok'); assert.equal(received.at(-1), 'seg:2:9');
    socket.close();
  } finally {
    await server.close();
  }
});
