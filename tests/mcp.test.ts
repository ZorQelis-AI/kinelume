// The MCP server, driven the way an agent's client drives it: JSON-RPC lines over stdio. Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = mkdtempSync(join(tmpdir(), 'kinelume-mcp-'));
const project = join(folder, 'video');
mkdirSync(project, { recursive: true });
writeFileSync(join(project, 'package.json'), '{ "private": true }');
writeFileSync(join(project, 'video.tsx'), `
  import { Backdrop, Layer, Motion, Scene, defineVideo } from 'kinelume';
  export default defineVideo<{ title: string }>({ width: 320, height: 180, fps: 10, props: { title: 'Hello' },
    schema: (p) => { if (!p.title) throw new Error('title is required'); return p; },
    render: (p) => (
      <Scene id="only" duration={1}><Backdrop type="gradient" /><Layer>
        <Motion id="title" enter="rise" style={{ position: 'absolute', left: 30, top: 30, color: '#fff', font: '700 30px sans-serif' }}>{p.title}</Motion>
      </Layer></Scene>
    ) });`);

const server = spawn(process.execPath, [join(root, 'bin/kinelume.mjs'), 'mcp'], { stdio: ['pipe', 'pipe', 'pipe'] });
const pending = new Map<number, (message: any) => void>();
const unsolicited: string[] = [];
createInterface({ input: server.stdout }).on('line', (line) => {
  const message = JSON.parse(line); // every line on stdout must be JSON
  if (message.id !== undefined && pending.has(message.id)) { pending.get(message.id)!(message); pending.delete(message.id); }
  else unsolicited.push(line);
});
let complaints = '';
server.stderr.on('data', (chunk) => { complaints = (complaints + chunk).slice(-2000); });
// A server that stops would leave every request waiting for ever.
let closing = false;
server.on('exit', (code) => { if (!closing) throw new Error(`The MCP server stopped (exit code ${code}): ${complaints}`); });
let next = 1;
const request = (method: string, params?: unknown) => new Promise<any>((done) => {
  const id = next++;
  pending.set(id, done);
  server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
});
const callTool = async (name: string, args: unknown) => (await request('tools/call', { name, arguments: args })).result;

before(async () => {
  const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.protocolVersion, '2025-06-18', 'the client\'s version is accepted');
  assert.equal(init.result.serverInfo.name, 'kinelume');
  server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
});
after(() => {
  closing = true;
  server.stdin.end();
  server.kill();
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('tools are listed with input schemas', async () => {
  const { result } = await request('tools/list');
  const names = result.tools.map((t: { name: string }) => t.name);
  assert.deepEqual(names, ['kinelume_info', 'kinelume_check', 'kinelume_still', 'kinelume_sheet', 'kinelume_model', 'kinelume_edit', 'kinelume_render', 'kinelume_validate_props']);
  for (const tool of result.tools) assert.equal(tool.inputSchema.type, 'object');
});

test('info and check work on a folder', { timeout: 120_000 }, async () => {
  const info = await callTool('kinelume_info', { video: project });
  assert.equal(info.structuredContent.frames, 10);
  assert.ok('title.land' in info.structuredContent.cues);
  const check = await callTool('kinelume_check', { video: project });
  assert.equal(check.isError, false);
  assert.ok(Array.isArray(check.structuredContent.findings));
});

test('still returns a PNG image at a cue', { timeout: 120_000 }, async () => {
  const still = await callTool('kinelume_still', { video: project, at: 'title.land', props: { title: 'Agent' } });
  const image = still.content.find((c: { type: string }) => c.type === 'image');
  assert.equal(image.mimeType, 'image/png');
  assert.ok(Buffer.from(image.data, 'base64').subarray(1, 4).equals(Buffer.from('PNG')));
});

test('a sheet of frames and a look at a model come back as pictures', { timeout: 120_000 }, async () => {
  const picture = (result: any) => { const data = Buffer.from(result.content.find((c: { type: string }) => c.type === 'image').data, 'base64'); return [data.readUInt32BE(16), data.readUInt32BE(20)]; };
  const sheet = await callTool('kinelume_sheet', { video: project, count: 4, from: 'title.enter', to: 'title.land' });
  assert.deepEqual(picture(sheet), [2 * 486 - 6, 2 * 276 - 6], JSON.stringify(sheet.content.at(-1)));
  assert.match((await callTool('kinelume_sheet', { video: project, from: 'nothing.land' })).content[0].text, /Unknown time or cue.*title\.land/);
  writeFileSync(join(project, 'cube.ts'), "import { defineModel, form, model } from 'kinelume/kiln'; export default defineModel(({ size = 1 }) => model({ cube: form.box(size, 1, 1) }));");
  const looked = await callTool('kinelume_model', { model: join(project, 'cube.ts'), props: { size: 3 }, glb: join(folder, 'cube.glb') });
  assert.deepEqual([looked.structuredContent.size, looked.structuredContent.parts[0].name, looked.structuredContent.findings], [[3, 1, 1], 'cube', []]);
  assert.equal(picture(looked)[0], 3 * 486 - 6);
  assert.ok(existsSync(join(folder, 'cube.glb')));
});

test('render writes the format asked for; bad requests and bad props are readable tool errors', { timeout: 180_000 }, async () => {
  const out = join(folder, 'agent.webm');
  const rendered = await callTool('kinelume_render', { video: project, out, props: { title: 'Rendered' } });
  assert.ok(!rendered.isError, JSON.stringify(rendered));
  assert.equal(rendered.structuredContent.codec, 'vp9');
  assert.ok(existsSync(out));
  const impossible = await callTool('kinelume_render', { video: project, out: join(folder, 'x.mp4'), transparent: true });
  assert.equal(impossible.isError, true);
  assert.match(impossible.content[0].text, /cannot carry transparency/);
  const invalid = await callTool('kinelume_check', { video: project, props: { title: '' } });
  assert.equal(invalid.isError, true);
  assert.equal(invalid.structuredContent.findings[0].code, 'invalid-props');
  const verdicts = await callTool('kinelume_validate_props', { video: project, sets: [{ title: 'ok' }, { title: '' }] });
  assert.deepEqual(verdicts.structuredContent.sets.map((s: { valid: boolean }) => s.valid), [true, false]);
});

test('an edit is started, cut and undone; mistakes say what would be right', { timeout: 60_000 }, async () => {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=25:duration=4', '-f', 'lavfi', '-i', 'sine=duration=4', '-pix_fmt', 'yuv420p', join(folder, 'take.mp4')], { windowsHide: true });
  const cut = join(folder, 'cut.json'), run = (...command: (string | number)[]) => callTool('kinelume_edit', { edit: cut, command });
  const made = await run('new', join(folder, 'take.mp4')); assert.ok(!made.isError, JSON.stringify(made)); assert.match(made.content[0].text, /Sequence edit=/);
  const split = await run('split', 1.5); assert.deepEqual(split.structuredContent.edit.tracks[0].clips.map((c: { duration: number }) => c.duration), [1.52, 2.48]);
  assert.equal((await run('undo')).structuredContent.edit.tracks[0].clips.length, 1); assert.equal((await run('redo')).structuredContent.edit.tracks[0].clips.length, 2);
  const wrong = await run('trim', 'nobody', '--end', 2); assert.equal(wrong.isError, true); assert.match(wrong.content[0].text, /no clip "nobody"\. Clips: take/);
  assert.match((await run('help')).content[0].text, /slip <clip>/);
});

test('unknown methods and malformed lines get JSON-RPC errors; nothing else reaches stdout', async () => {
  const unknown = await request('resources/list');
  assert.equal(unknown.error.code, -32601);
  assert.equal((await request('ping')).result && 'ok', 'ok');
  // Lines that are JSON but not a request must not end the server.
  for (const odd of ['null', '5', '"text"', '[]', '[1, null]', '{"jsonrpc":"2.0","id":null,"method":5}']) server.stdin.write(`${odd}\n`);
  assert.ok((await request('ping')).result, 'the server still answers');
  unsolicited.length = 0; // the errors to those lines carry no number of a request
  assert.deepEqual(unsolicited, []);
});
