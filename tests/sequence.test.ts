// An edit as a video: cuts, titles over cuts, speed, colour, bars; and the cutting table of the preview. Needs Chrome and
// FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { Edit } from '../src/edit';
import { closeBrowser, launch } from '../src/engine/browser';
import { written } from '../src/engine/editing';
import { startPreview } from '../src/engine/preview';
import { Session } from '../src/engine/session';
import type { PreviewState } from '../src/preview/protocol';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-sequence-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
/** Footage whose brightness says which moment it is: grey level = 20 + 40 for each second. */
const footage = (dir: string) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', "color=black:size=320x180:rate=20:duration=5,format=yuv444p,geq=lum='16+219*(20+40*T)/255':cb=128:cr=128", '-f', 'lavfi', '-i', 'sine=frequency=500:duration=5', '-c:v', 'libx264', '-qp', '8', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_range', 'tv', '-c:a', 'aac', join(dir, 'time.mp4')], { windowsHide: true });
const CUT: Edit = { version: 1, fps: 20, tracks: [
  { id: 'V1', kind: 'video', clips: [{ id: 'one', src: 'time.mp4', at: 0, duration: 1, from: 1, link: 'one' }, { id: 'two', src: 'time.mp4', at: 1, duration: 1, from: 4, speed: -1 }, { id: 'three', src: 'time.mp4', at: 2, duration: 1, from: 2, speed: [[0, 0], [1, 0]], grade: { exposure: -1 } }] },
  { id: 'T1', kind: 'graphics', clips: [{ id: 'name', part: 'Mark', props: { color: '#ff0000' }, at: 0.5, duration: 1 }] },
  { id: 'A1', kind: 'audio', clips: [{ id: 'one-sound', src: 'time.mp4', at: 0, duration: 1, from: 1, link: 'one' }] },
] };
const project = (name: string) => {
  const dir = join(folder, name); mkdirSync(dir, { recursive: true }); footage(dir);
  writeFileSync(join(dir, 'package.json'), '{"private":true}'); writeFileSync(join(dir, 'cut.json'), written(CUT));
  writeFileSync(join(dir, 'video.tsx'), `import { Motion, Sequence, defineTheme, defineVideo } from 'kinelume'; import cut from './cut.json';
const theme = defineTheme({ effects: { grain: 0, vignette: 0, bloom: 0 } });
const Mark = ({ color, id, at, until }) => <Motion id={id} at={at} until={until} enter="none" style={{ position: 'absolute', left: 0, top: 80, width: 40, height: 40, background: color }} />;
export default defineVideo({ width: 320, height: 180, fps: 20, theme, render: () => <Sequence edit={cut} parts={{ Mark }} effects={{ letterbox: 2.2 }} /> });`);
  return dir;
};
const pixels = (png: Buffer) => { const rgb = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { input: png }); return (x: number, y: number) => [...rgb.subarray((y * 320 + x) * 3, (y * 320 + x) * 3 + 3)]; };

test('an edit is shown clip by clip: forwards, backwards and still, graded, with a title over a cut', { timeout: 240_000 }, async () => {
  const session = await Session.open(join(project('shown'), 'video.tsx'));
  try {
    assert.deepEqual(session.findings.filter((f) => f.level === 'error'), []);
    assert.deepEqual([session.doc.scenes.map((s) => [s.id, s.start, s.duration]), session.doc.audio.length], [[['one', 0, 1], ['two', 1, 1], ['three', 2, 1]], 1]);
    const ids = session.doc.scenes.flatMap((s) => s.layers.flatMap((l) => (l.kind === 'html' ? l.planes.map((p) => p.id) : []))); assert.equal(new Set(ids).size, ids.length, 'every id once');
    const grey = async (frame: number) => pixels(await session.png(frame))(250, 90);
    const near = (rgb: number[], level: number, what: string) => assert.ok(rgb.every((v) => Math.abs(v - level) < 6), `${what}: ${rgb} is not ${level}`);
    near(await grey(0), 20 + 40 * 1, 'from its first second'); near(await grey(10), 20 + 40 * 1.5, 'half a second on');
    near(await grey(20), 20 + 40 * 4, 'the second clip starts at 4 s'); near(await grey(36), 20 + 40 * 3.2, 'and runs backwards');
    // One stop darker, in light: 100 becomes 100 * 2^(-1/2.2).
    near(await grey(45), 100 * 2 ** (-1 / 2.2), 'a still, one stop darker'); near(await grey(58), 100 * 2 ** (-1 / 2.2), 'still a still');
    const red = async (frame: number) => { const [r, g] = pixels(await session.png(frame))(20, 95); return r! > 200 && g! < 60; };
    assert.deepEqual([await red(5), await red(12), await red(25), await red(35)], [false, true, true, false], 'the title goes on over the cut');
    // 320 / 2.2 = 145: about 17 lines of black above and below.
    const p = pixels(await session.png(10)); assert.deepEqual([p(250, 10), p(250, 169)], [[0, 0, 0], [0, 0, 0]]); assert.ok(p(250, 24)[0]! > 60);
  } finally { await session.close(); }
});

test('the cutting table: dragged, split and undone in the page, written to the file, closed to strangers', { timeout: 240_000 }, async () => {
  const dir = project('table'), preview = await startPreview(join(dir, 'video.tsx')), browser = await launch({ gpu: true, server: preview.url });
  const cut = () => JSON.parse(readFileSync(join(dir, 'cut.json'), 'utf8')) as Edit, clip = (id: string) => cut().tracks.flatMap((t) => t.clips).find((c) => c.id === id);
  const until = async (what: string, ok: () => boolean | Promise<boolean>) => { for (const end = performance.now() + 30_000; performance.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await ok()) return; assert.fail(`timed out waiting: ${what}`); };
  const state = async () => (await (await fetch(`${preview.url}/state`)).json()) as PreviewState;
  try {
    const page = await browser.newPage(), faults: string[] = []; page.on('pageerror', (e) => faults.push(String(e)));
    await page.setViewport({ width: 1200, height: 800 }); await page.goto(preview.url);
    await until('the tracks', () => page.evaluate(() => document.querySelectorAll('.clip').length === 5));
    assert.equal((await state()).edit?.file, 'cut.json');
    const box = (id: string) => page.evaluate((i) => { const b = document.querySelector(`[data-clip="${i}"]`)!.getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2, w: b.width }; }, id);
    const idle = () => until('the video is read again', async () => { const s = await state(); return !s.busy && !s.broken && JSON.stringify(s.edit?.edit) === JSON.stringify(cut()); });
    const three = await box('three');
    await page.mouse.move(three.x + three.w - 3, three.y); await page.mouse.down(); await page.mouse.move(three.x + three.w * 0.7, three.y, { steps: 5 }); await page.mouse.up();
    await until('a trim', () => clip('three')!.duration < 0.85); await idle();
    // Split at the playhead: the first quarter of the line.
    const line = await page.evaluate(() => { const b = document.getElementById('strip')!.getBoundingClientRect(); return { x: b.x, y: b.y + 8, w: b.width }; });
    await page.mouse.click(line.x + line.w * 0.18, line.y); await page.keyboard.press('s');
    await until('a split', () => !!clip('one-2') && !!clip('one-sound-2')); await idle();
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
    await until('undone', () => !clip('one-2')); await idle();
    assert.ok(clip('three')!.duration < 0.85, 'only the last step');
    assert.deepEqual(faults, []);
    // Without the page's token nobody edits anything, and only sounds of the edit are read.
    assert.equal((await fetch(`${preview.url}/edit`, { method: 'POST', body: '{"do":"remove","args":["one"]}' })).status, 403);
    assert.equal((await fetch(`${preview.url}/peaks?src=${encodeURIComponent('../../x.wav')}`)).status, 404);
    const heard = await fetch(`${preview.url}/peaks?src=time.mp4`); assert.equal(heard.status, 200); assert.ok((await heard.arrayBuffer()).byteLength > 200);
  } finally { await closeBrowser(browser); await preview.close(); }
});
