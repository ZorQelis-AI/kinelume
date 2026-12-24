// Makes every picture of brand/images/video.tsx: node brand/images/make.mjs [name ...]
// First the moments of the two films they are built from, then the pictures. Everything is drawn by KineLume.
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Session } from 'kinelume/node';

const here = dirname(fileURLToPath(import.meta.url));
const examples = join(here, '../../examples'), films = join(here, '../../films');
const [assets, out] = [join(here, 'assets'), join(here, 'out')];
mkdirSync(assets, { recursive: true });
mkdirSync(out, { recursive: true });
const wanted = process.argv.slice(2);

const jpeg = async (png, file) => {
  const raw = `${file}.png`;
  writeFileSync(raw, png);
  await promisify(execFile)('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-q:v', '2', file]);
  rmSync(raw);
};
/** One session, many frames: `props` for each, the first frame of the video that they give. */
async function frames(entry, jobs, scale = 1) {
  let session = null;
  for (const [props, frame, save] of jobs) {
    if (session) await session.reload(props);
    else session = await Session.open(entry, { props, scale, log: () => {} });
    await save(await session.png(frame));
    for (const f of session.findings) if (f.level === 'error') throw new Error(f.message);
  }
  await session?.close();
}

if (!wanted.length || wanted.includes('assets')) {
  const at = (name, second, width = 1200, height = 900) => [{ second, width, height }, 0, (png) => jpeg(png, join(assets, `${name}.jpg`))];
  await frames(join(examples, 'showcase/stills.tsx'), [
    at('write', 8), at('photograph', 14.4), at('kiln', 19.5), at('compose', 27.45), at('cache', 32.5), at('deliver', 37.4),
    at('cover-wide', 20.4, 1920, 1080), at('cover-tall', 20.6, 1080, 1920),
  ]);
  await frames(join(examples, 'showcase/clip/video.tsx'), [[{ shape: 'wide', evening: false }, 84, (png) => jpeg(png, join(assets, 'morning.jpg'))]]);
}
if (!wanted.length || wanted.includes('films')) {
  const second = (t, name) => [{}, Math.round(t * 30), (png) => jpeg(png, join(assets, `film-${name}.jpg`))];
  await frames(join(examples, 'astra/video.tsx'), [second(5.6, 'astra')]);
  await frames(join(examples, 'descent/video.tsx'), [second(20.6, 'descent')]);
  await frames(join(examples, 'first-light/video.tsx'), [second(15.4, 'first-light')]);
  await frames(join(examples, 'showcase/stills.tsx'), [[{ second: 21, width: 1920, height: 1080 }, 0, (png) => jpeg(png, join(assets, 'film-showcase.jpg'))]]);
}
if (!wanted.length || wanted.includes('stories')) {
  const story = (t, fps, name) => [{}, Math.round(t * fps), (png) => jpeg(png, join(assets, `film-${name}.jpg`))];
  await frames(join(films, 'twice-fired/video.tsx'), [story(58.6, 24, 'twice-fired')]);
  await frames(join(films, 'last-letter/video.tsx'), [story(3.1, 30, 'last-letter')]);
}
// The covers of the other films are moments of theirs, words and all.
if (!wanted.length || wanted.includes('covers')) {
  const cover = (name, props, t) => [props, Math.round(t * 30), (png) => writeFileSync(join(out, `cover-${name}.png`), png)];
  await frames(join(films, 'hundred/video.tsx'), [cover('hundred-wide', { vertical: false }, 14.5), cover('hundred-tall', { vertical: true }, 14.5)]);
  await frames(join(films, 'marbles/video.tsx'), [cover('marbles-tall', {}, 3.1)]);
  await frames(join(films, 'race/video.tsx'), [cover('race-tall', {}, 7.9)]);
}
const SIZES = ['hero', 'architecture', 'films', 'social', 'cover-showcase-wide', 'cover-showcase-tall', 'cover-lighthouse-wide', 'cover-lighthouse-tall', 'cover-twice-fired-wide', 'cover-last-letter-wide', 'card-announce', 'card-kiln', 'card-code', 'card-speed', 'avatar', 'avatar-light'];
const names = wanted.filter((n) => SIZES.includes(n)), needs = wanted.length && !names.length;
await frames(join(here, 'video.tsx'), (names.length ? names : needs ? [] : SIZES).map((name) => [{ name }, 0, (png) => writeFileSync(join(out, `${name}.png`), png)]));
// The README's own copies are kept with the sources.
for (const name of ['hero', 'architecture', 'films', 'cover-lighthouse-wide', 'cover-twice-fired-wide']) {
  if (names.length ? names.includes(name) : !needs) await jpeg(readFileSync(join(out, `${name}.png`)), join(here, `${name}.jpg`));
}
console.log(`Pictures in ${out}`);
