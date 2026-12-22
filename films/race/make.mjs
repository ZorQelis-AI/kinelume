// The film shows its own making, so it is made in two passes: rendered once with a clock running, then again with what
// that showed (assets/run.json: when each frame was done; assets/frames.webp: all 600 of them; assets/wave.json: its sound).
//   node films/race/make.mjs             measures too: on a quiet machine
//   node films/race/make.mjs pictures    only the frames and the sound, after a change to what is seen or heard
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url)), run = promisify(execFile), root = join(here, '../..');
const film = join(here, 'out/pass.mp4'), save = (name, data) => writeFileSync(join(here, 'assets', name), `${JSON.stringify(data)}\n`);
mkdirSync(join(here, 'out'), { recursive: true });
// What the first pass shows before anything is known.
if (!existsSync(join(here, 'assets/run.json'))) {
  save('run.json', { frames: 600, total: 6, seconds: Array.from({ length: 21 }, (_, i) => 1 + i * 0.25) });
  save('wave.json', Array.from({ length: 60 }, () => 0.5));
  await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0x2b3038:s=1800x2140', '-frames:v', '1', join(here, 'assets/frames.webp')]);
}
/** One render in a process of its own, as from the command line: from its start to the finished file, and when each frame was done. */
const timed = `
import { renderVideo } from 'kinelume/node';
const started = Number(process.argv[1]), marks = [];
await renderVideo(process.argv[2], process.argv[3], { cache: false, check: false, log: () => {}, onProgress: (p) => marks.push([(Date.now() - started) / 1000, p]) });
console.log(JSON.stringify({ total: (Date.now() - started) / 1000, marks }));`;
const measuring = process.argv[2] !== 'pictures';
for (let pass = 1; pass <= 2; pass++) {
  const runs = [];
  for (let i = 0; i < (measuring ? 3 : 1); i++) runs.push(JSON.parse((await run(process.execPath, ['--input-type=module', '-e', timed, String(Date.now()), join(here, 'video.tsx'), film], { cwd: root, maxBuffer: 1 << 26 })).stdout.trim().split('\n').at(-1)));
  const { total, marks } = runs.sort((a, b) => a.total - b.total)[runs.length >> 1];
  console.log(`pass ${pass}: ${runs.map((r) => r.total.toFixed(2)).join(', ')} s; first mark ${JSON.stringify(marks[0])}, last ${JSON.stringify(marks.at(-1))}`);
  /** When this many frames were done. */
  const count = ([, p]) => p.frame ?? p.done ?? p.frames ?? 0;
  const when = (n) => { const k = marks.findIndex((m) => count(m) >= n); return k < 0 ? total : k === 0 ? marks[0][0] : marks[k - 1][0] + ((n - count(marks[k - 1])) / Math.max(1, count(marks[k]) - count(marks[k - 1]))) * (marks[k][0] - marks[k - 1][0]); };
  if (measuring) save('run.json', { frames: 600, total: Number(total.toFixed(1)), seconds: Array.from({ length: 21 }, (_, i) => Number(when(Math.max(1, i * 30)).toFixed(3))) });
  await run('ffmpeg', ['-v', 'error', '-y', '-i', film, '-vf', 'scale=60:107:flags=area,tile=30x20', '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', join(here, 'assets/frames.webp')]);
  // The loudness of the second and a half in which the film shows its sound, in 60 steps.
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-ss', '16', '-t', '1.5', '-i', film, '-ac', '1', '-ar', '24000', '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 1 << 26 });
  const step = Math.floor(stdout.length / 2 / 60), levels = Array.from({ length: 60 }, (_, k) => { let e = 0; for (let i = 0; i < step; i++) e = Math.max(e, Math.abs(stdout.readInt16LE((k * step + i) * 2))); return e; });
  save('wave.json', levels.map((v) => Number((v / Math.max(...levels)).toFixed(3))));
}
rmSync(film);
