// Renders the 100 films and lays their frames out as pictures for the wall:
//   node films/hundred/make.mjs            the batch (out/films) and the pictures (assets)
//   node films/hundred/make.mjs pictures   only the pictures, from films that are already there
import { execFile, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url)), films = join(here, 'out/films'), work = join(here, 'out/sheets');
const cities = JSON.parse(readFileSync(join(here, 'clip/cities.json'), 'utf8'));
const run = promisify(execFile), number = (i) => String(i + 1).padStart(3, '0');
if (process.argv[2] !== 'pictures') {
  const started = performance.now();
  const { status } = spawnSync(process.execPath, [join(here, '../../bin/kinelume.mjs'), 'render', join(here, 'clip'), '--batch', join(here, 'clip/cities.json'), '-o', join(films, '{index}.mp4'), '--no-cache'], { stdio: 'inherit' });
  if (status) process.exit(status);
  console.log(`${cities.length} films in ${((performance.now() - started) / 1000).toFixed(1)} s`);
}
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
/** Some frames of one film, side by side. */
const strip = (film, frames, width, height, out) => run('ffmpeg', ['-v', 'error', '-y', '-i', join(films, `${number(film)}.mp4`), '-vf', `select='${frames.map((n) => `eq(n,${n})`).join('+')}',scale=${width}:${height}:flags=area,tile=${frames.length}x1`, '-frames:v', '1', '-fps_mode', 'vfr', out]);
const lay = (pattern, tile, out, quality = 84) => run('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', pattern, '-vf', `tile=${tile}`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(quality), join(here, 'assets', out)]);
/** worlds/wall.ts knows these: the frames in which the paper rises, and how the sheets are laid out. */
const RISE = [0, 3, 6, 9, 12, 15, 18, 24, 30, 36, 45, 60], HERO = [...Array.from({ length: 32 }, (_, i) => i), 34, 38, 42, 46, 50, 56, 64, 75];
for (let i = 0; i < cities.length; i += 10) {
  await Promise.all(Array.from({ length: Math.min(10, cities.length - i) }, async (_, k) => {
    await strip(i + k, RISE, 135, 240, join(work, `rise-${number(i + k)}.png`));
    await strip(i + k, [100], 360, 640, join(work, `still-${number(i + k)}.png`));
    if (i + k < 8) await strip(i + k, [100], 720, 1280, join(work, `pick-${number(i + k)}.png`));
  }));
}
await run('ffmpeg', ['-v', 'error', '-y', '-i', join(films, '001.mp4'), '-vf', `select='${HERO.map((n) => `eq(n,${n})`).join('+')}',scale=540:960:flags=area,tile=8x5`, '-frames:v', '1', '-fps_mode', 'vfr', '-c:v', 'libwebp', '-quality', '86', join(here, 'assets/first.webp')]);
await Promise.all([lay(join(work, 'rise-%03d.png'), '5x20', 'rise.webp', 80), lay(join(work, 'still-%03d.png'), '20x5', 'stills.webp'), lay(join(work, 'pick-%03d.png'), '8x1', 'picks.webp', 88)]);
rmSync(work, { recursive: true });
