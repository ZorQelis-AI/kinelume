// Captions: reading the files of speech tools (no browser), and what a video shows of them (needs Chrome and FFmpeg).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runChecks } from '../src/checks/checks';
import { Session } from '../src/engine/session';
import { parseCaptions, splitCaptions } from '../src/shared/captions';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-captions-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const brief = (list: { from: number; to: number; text: string }[]) => list.map((c) => `${+c.from.toFixed(3)}-${+c.to.toFixed(3)} ${c.text}`);

test('SubRip and WebVTT: hours or none, tags, entities, notes, Windows line ends, word times', () => {
  const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i> &amp; {\\an8}welcome,\r\nfriends\r\n\r\n2\r\n01:00:03,000 --> 01:00:04,000\r\nLater\r\n';
  assert.deepEqual(brief(parseCaptions(srt)), ['1-2.5 Hello & welcome, friends', '3603-3604 Later']);
  const vtt = 'WEBVTT\n\nNOTE made by hand\n\nintro\n00:01.000 --> 00:03.000 align:start position:0%\nOne<00:00:01.500><c> two</c><00:00:02.200><c> three</c>\n';
  const [cue] = parseCaptions(vtt);
  assert.deepEqual(brief(cue!.words), ['1-1.5 One', '1.5-2.2 two', '2.2-3 three']);
  assert.throws(() => parseCaptions('nothing here'), /No captions found/);
});

test('JSON of speech tools: segments with words, bare words, milliseconds', () => {
  const whisper = { segments: [{ start: 0, end: 2, text: ' Hi there.', words: [{ word: ' Hi', start: 0, end: 0.4 }, { word: ' there.', start: 0.5, end: 1.1 }] }] };
  assert.deepEqual(brief(parseCaptions(JSON.stringify(whisper))[0]!.words), ['0-0.4 Hi', '0.5-1.1 there.']);
  assert.deepEqual(brief(parseCaptions([{ text: 'A line of text', startMs: 500, endMs: 1500 }])), ['0.5-1.5 A line of text']);
  const words = 'So this is one. And here comes another sentence that is rather long'.split(' ').map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.25 }));
  assert.deepEqual(parseCaptions({ words }).map((c) => c.text), ['So this is one.', 'And here comes another sentence', 'that is rather long']);
});

test('lines break after sentences and pauses, and hold until the next one', () => {
  const lines = splitCaptions(parseCaptions('1\n00:00:00,000 --> 00:00:04,000\nFirst one. Then a second thing is said here\n'), { words: 4 });
  assert.deepEqual(lines.map((l) => l.text), ['First one.', 'Then a second thing', 'is said here']);
  assert.ok(lines.every((l, i) => i === 0 || Math.abs(lines[i - 1]!.to - l.from) < 1e-9), 'no blinking between lines');
});

const VIDEO = (captions: string) => `import { Captions, Layer, Scene, defineTheme, defineVideo } from 'kinelume';
import talk from './talk.srt';
const theme = defineTheme({ colors: { bg: '#000000', surface: '#000000', text: '#ffffff', muted: '#888888', accent: '#ff0000', accent2: '#ff0000' }, effects: { grain: 0, vignette: 0 } });
export default defineVideo({ width: 640, height: 360, fps: 10, theme, render: () => <>
  <Scene id="one" duration={2}><Layer id="l"><h1 style={{ marginTop: 40, marginLeft: 60 }}>Scene one</h1></Layer>${captions}</Scene>
  <Scene id="two" duration={2}><Layer id="l2"><h1 style={{ marginTop: 40, marginLeft: 60 }}>Scene two</h1></Layer>${captions}</Scene>
</> });`;
const SRT = '1\n00:00:00,500 --> 00:00:01,500\nAAAA BBBB\n\n2\n00:00:02,500 --> 00:00:03,500\nCCCC\n';

/** White and red pixels in the lower half. */
function ink(png: Buffer) {
  const rgb = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', 'crop=iw:ih/2:0:ih/2', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { input: png, maxBuffer: 1e8 });
  let white = 0, red = 0;
  for (let i = 0; i < rgb.length; i += 3) if (rgb[i]! > 160) { if (rgb[i + 1]! > 160) white++; else if (rgb[i + 1]! < 90) red++; }
  return { white, red };
}

test('captions show the right words at the right time, across scenes, in every mode, and check clean', { timeout: 240_000 }, async () => {
  const open = async (props: string) => {
    const dir = mkdtempSync(join(folder, 'p-'));
    writeFileSync(join(dir, 'video.tsx'), VIDEO(`<Captions source={talk} clock="video" ${props} />`));
    writeFileSync(join(dir, 'talk.srt'), SRT);
    return Session.open(join(dir, 'video.tsx'), { cache: false });
  };
  await Promise.all([
    ['', { 7: 'w', 12: 'w' }], ['mode="word"', { 7: 'wr', 12: 'wr' }], ['mode="karaoke"', { 7: 'wr', 12: 'r' }], ['mode="build"', { 7: 'w', 12: 'w' }],
  ].map(async ([props, shown]) => {
    const session = await open(props as string);
    try {
      const at = async (frame: number) => ink(await session.png(frame));
      const kind = ({ white, red }: { white: number; red: number }) => `${white > 60 ? 'w' : ''}${red > 60 ? 'r' : ''}`;
      for (const frame of [2, 17, 22, 37]) assert.equal(kind(await at(frame)), '', `${props}: nothing is said at frame ${frame}`);
      for (const [frame, wanted] of Object.entries(shown as object)) assert.equal(kind(await at(Number(frame))), wanted, `${props}, frame ${frame}`);
      assert.notEqual(kind(await at(30)), '', 'the second scene shows its own part');
      if (props === 'mode="build"') assert.ok((await at(12)).white > (await at(7)).white * 1.5, 'words are added');
      const planes = session.doc.scenes.map((s) => s.layers.flatMap((l) => (l.kind === 'html' && l.id.includes('captions') ? l.planes.filter((p) => p.spoken === 'line') : [])).length);
      assert.deepEqual(planes, [1, 1], 'a scene holds only the captions said in it');
      assert.deepEqual((await runChecks(session)).map((f) => `${f.code} ${f.message}`), []);
    } finally {
      await session.close();
    }
  }));
});
