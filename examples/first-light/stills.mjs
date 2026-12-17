// Several stills from one session, side by side: node stills.mjs video.tsx out/look.png 2.6,24.8,44 [--full]
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { Session } from '../../dist/node.mjs';
const [file, out, times, full] = process.argv.slice(2);
const session = await Session.open(file, { scale: full ? 1 : 0.5, motionBlur: 2, log: (m) => { if (/rror|missing/i.test(m)) console.log(m); } });
mkdirSync('out/strip', { recursive: true });
const list = times.split(',').map(Number);
const started = performance.now();
for (const [i, t] of list.entries()) writeFileSync(`out/strip/${i}.png`, await session.png(Math.round(t * session.doc.fps)));
console.log(`${list.length} stills, ${Math.round((performance.now() - started) / list.length)} ms each`);
for (const f of session.findings) console.log(f.level, f.code, f.message);
await session.close();
const columns = list.length <= 2 ? list.length : list.length <= 6 ? 2 : 3;
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', 'out/strip/%d.png', '-frames:v', '1', '-vf', `tile=${columns}x${Math.ceil(list.length / columns)}:padding=6`, out]);
