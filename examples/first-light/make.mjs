// The picture that the projector throws on the wall is the first frame of the shot that follows it, so that one becomes the
// other. After a change to worlds/island.ts:
//   node examples/first-light/make.mjs        writes assets/sea.jpg
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session } from 'kinelume/node';

const here = dirname(fileURLToPath(import.meta.url)), session = await Session.open(join(here, 'video.tsx'), { log: () => {} });
try {
  const png = await session.png(20 * 30);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'png_pipe', '-i', '-', '-q:v', '2', join(here, 'assets/sea.jpg')], { input: png });
} finally {
  await session.close();
}
