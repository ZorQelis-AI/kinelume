// Pictures for the film strip in the projector: twelve moments of the island scene, drawn by KineLume itself.
// Run from the film's folder: node assets/strip.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Session } from '../../../dist/node.mjs';
const session = await Session.open('video.tsx', { scale: 0.25 });
mkdirSync('out/pictures', { recursive: true });
for (let i = 0; i < 12; i++) writeFileSync(`out/pictures/${i}.png`, await session.png(Math.round((session.doc.cues['island.start'] + 1.6 + i * 0.62) * session.doc.fps)));
await session.close();
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', 'out/pictures/%d.png', '-frames:v', '1', '-vf', 'scale=384:256:force_original_aspect_ratio=increase,crop=384:256,transpose=1,transpose=2,tile=1x12', '-q:v', '3', 'assets/strip.jpg']);
console.log('assets/strip.jpg');
