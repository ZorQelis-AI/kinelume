// The preview server: what it tells its page, how it follows edits and survives mistakes, and whom it answers.
// Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { closeBrowser, launch } from '../src/engine/browser';
import { startPreview } from '../src/engine/preview';
import type { PreviewState } from '../src/preview/protocol';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-preview-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const VIDEO = (title = 'Hello') => `import { Layer, Motion, Scene, Sfx, defineVideo } from 'kinelume';
export default defineVideo({ width: 320, height: 180, fps: 10, props: { title: ${JSON.stringify(title)} }, render: ({ title }) => <>
  <Scene id="one" duration={1}><Layer><Motion id="t" as="h1" enter="fade" style={{ margin: 40 }}>{title}</Motion></Layer><Sfx sound="pop" at={0.2} /></Scene>
  <Scene id="two" duration={1}><Layer><h1 style={{ margin: 40 }}>Second</h1></Layer></Scene></> });`;

test('the preview plays, follows edits, shows mistakes, takes props, and answers nobody else', { timeout: 240_000 }, async () => {
  const entry = join(folder, 'video.tsx');
  writeFileSync(entry, VIDEO());
  const preview = await startPreview(entry);
  const browser = await launch({ gpu: true, server: preview.url });
  try {
    const page = await browser.newPage();
    const faults: string[] = [];
    page.on('pageerror', (error) => faults.push(String(error)));
    await page.setViewport({ width: 1200, height: 800 });
    await page.goto(preview.url);
    const state = async () => (await (await fetch(`${preview.url}/state`)).json()) as PreviewState;
    const text = (id: string) => page.evaluate((i) => document.getElementById(i)!.textContent, id);
    const until = async (what: string, test: () => Promise<boolean>) => {
      for (const end = performance.now() + (process.env.KINELUME_GL === 'software' ? 90_000 : 30_000); performance.now() < end; await new Promise((done) => setTimeout(done, 50))) if (await test()) return;
      assert.fail(`timed out waiting: ${what}`);
    };
    const picture = () => page.evaluate(() => (document.getElementById('frame') as HTMLCanvasElement).toDataURL());
    await until('first frame', async () => (await page.evaluate(() => (document.getElementById('frame') as HTMLCanvasElement).width)) === 160);
    await until('checks', async () => (await state()).findings !== null);
    assert.deepEqual([(await state()).scenes.map((s) => s.id), (await state()).props, (await state()).sound], [['one', 'two'], { title: 'Hello' }, true]);

    // Keyboard and playing.
    await page.keyboard.press(']');
    await until('the second scene', async () => /two \+0\.00/.test((await text('where'))!));
    await page.keyboard.press('ArrowRight');
    assert.match((await text('where'))!, /frame 11 /);
    await page.keyboard.press('Home');
    const before = performance.now();
    await page.keyboard.press('Space');
    await until('the end', async () => (await page.evaluate(() => document.getElementById('play')!.getAttribute('aria-label'))) === 'Play');
    const took = (performance.now() - before) / 1000;
    assert.ok(took > 1.7 && took < 4, `two seconds are played in about two seconds, not ${took.toFixed(1)}`);

    // An edit, a mistake, and its correction.
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
    const old = await picture();
    writeFileSync(entry, VIDEO('Goodbye'));
    await until('the edit', async () => (await state()).props.title === 'Goodbye' && !(await state()).busy && (await picture()) !== old);
    writeFileSync(entry, 'export default <');
    await until('the mistake', async () => !!(await state()).broken);
    await until('the message', async () => /cannot be drawn/.test((await text('fault'))!));
    writeFileSync(entry, VIDEO('Back'));
    await until('the correction', async () => !(await state()).broken && (await state()).props.title === 'Back');

    // Props: bad ones are refused with a reason, good ones shown; the token is needed.
    const token = await page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name=token]')!.content);
    const post = (headers: Record<string, string>, body: string) => fetch(`${preview.url}/props`, { method: 'POST', headers, body });
    assert.equal((await post({}, '{"title":"x"}')).status, 403);
    assert.equal((await post({ 'x-kinelume-token': token }, '[1]')).status, 400);
    assert.equal((await post({ 'x-kinelume-token': token }, '{"title":"Given"}')).status, 202);
    await until('the props', async () => (await state()).props.title === 'Given');

    // Another host name for this machine (DNS rebinding) gets nothing.
    const { port } = new URL(preview.url);
    const status = await new Promise((done, fail) => request({ host: '127.0.0.1', port, path: '/state', headers: { host: `evil.example:${port}` } }, (r) => { r.resume(); done(r.statusCode); }).on('error', fail).end());
    assert.equal(status, 403);
    assert.deepEqual(faults, []);
  } finally {
    await Promise.all([closeBrowser(browser), preview.close()]);
  }
});
