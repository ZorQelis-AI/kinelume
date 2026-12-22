// Renders the inner clip (clip/video.tsx) and lays its frames out as pictures for the film strip and the screens:
//   node make.mjs        writes assets/{wide,tall,square,evening}.jpg
import { execFile } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Session } from 'kinelume/node';

const here = dirname(fileURLToPath(import.meta.url));
/** Every frame while the sun rises (49), then every fourth. worlds/kit.ts knows this order and the columns. */
const FRAMES = [...Array.from({ length: 49 }, (_, i) => i), ...Array.from({ length: 10 }, (_, i) => 52 + i * 4)];
const SHEETS = { wide: { columns: 8 }, tall: { columns: 12 }, square: { columns: 8 }, evening: { columns: 8, shape: 'wide' } };
const scale = 0.375;

await Promise.all(Object.entries(SHEETS).map(async ([name, { columns, shape = name }]) => {
  const folder = join(here, 'out', 'frames', name);
  mkdirSync(folder, { recursive: true });
  const session = await Session.open(join(here, 'clip/video.tsx'), { scale, props: { shape, evening: name === 'evening' }, log: () => {} });
  try {
    for (const [i, frame] of FRAMES.entries()) writeFileSync(join(folder, `${String(i).padStart(2, '0')}.png`), await session.png(frame));
  } finally {
    await session.close();
  }
  await promisify(execFile)('ffmpeg', ['-v', 'error', '-y', '-i', join(folder, '%02d.png'), '-frames:v', '1', '-q:v', '3', '-vf', `tile=${columns}x${Math.ceil(FRAMES.length / columns)}`, join(here, 'assets', `${name}.jpg`)]);
}));
rmSync(join(here, 'out', 'frames'), { recursive: true });
