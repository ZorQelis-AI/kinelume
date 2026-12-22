// Regression tests for the security fixes of 0.3: what project code can reach.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { bundle, BuildError, projectRoot } from '../src/engine/bundle';
import { CONTENT_POLICY, serve } from '../src/engine/server';
import { connect } from 'node:net';
import { Session, SessionError } from '../src/engine/session';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-security-'));
after(() => rmSync(folder, { recursive: true, force: true }));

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
  assert.equal(projectRoot(join(ws, 'videos', 'launch')), realpathSync(ws)); // macOS: /var is /private/var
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
    assert.equal(projectRoot(join(home, 'loose')).toLowerCase(), join(realpathSync(home), 'loose').toLowerCase());
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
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
    // A real client: three frames, each answered before the next, arrive whole and in order.
    const socket = new WebSocket(`${server.url.replace('http', 'ws')}/uplink`, [`kinelume.${server.token}`]);
    await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('refused')); });
    for (const [i, size] of [100_000, 3_110_400, 7].entries()) {
      const frame = new Uint8Array(1 + 7 + size);
      frame.set([7, ...Buffer.from('raw/seg')]);
      frame[8] = i + 1;
      const reply = new Promise((done) => { socket.onmessage = (event) => done(event.data); });
      socket.send(frame);
      assert.equal(await reply, 'ok');
    }
    socket.close();
    assert.deepEqual(received, ['seg:100000:1', 'seg:3110400:2', 'seg:7:3']);
  } finally {
    await server.close();
  }
});
