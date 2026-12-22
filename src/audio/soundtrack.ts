// The finished soundtrack of a video, made on a thread of its own: mixing is minutes of arithmetic for a long video, and
// the engine's thread has browsers to talk to.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import { atomicWrite, publish } from '../engine/fsutil';
import { soundArgs } from '../engine/output';
import { inside } from '../engine/server';
import type { VideoDoc } from '../shared/types';

export interface Soundtrack {
  /** 48 kHz stereo, at streaming loudness. */
  file: string;
  /** Loudest sample before the limiter; 1 is full scale. */
  peak: number;
}

const run = promisify(execFile);
let serial = 0;
/** A name for a file that is still being written, unique to this process and call. */
const unfinished = (file: string) => `${file}.${process.pid}-${++serial}.tmp`;

export interface MixRequest { doc: VideoDoc; project: string; out: string; cache: string }
export interface MixReply { peak?: number; note?: string; error?: string }

/** Everything that shapes the sound, so that an unchanged soundtrack is not mixed again. */
function key(doc: VideoDoc, project: string) {
  const files = [...new Set(doc.audio.flatMap((a) => (a.src ? [a.src] : [])))].sort().map((src) => {
    const file = inside(project, src.replace(/^\.?[\\/]/, ''));
    if (!file || !existsSync(file)) return src;
    const { size, mtimeMs } = statSync(file);
    return `${src}:${size > 64e6 ? `${size}@${mtimeMs}` : createHash('sha256').update(readFileSync(file)).digest('hex')}`;
  });
  const cues = Object.fromEntries(doc.audio.flatMap((a) => (typeof a.at === 'string' ? [[a.at, Object.entries(doc.cues).filter(([name]) => String(a.at).trim().startsWith(name))]] : [])));
  const scenes = doc.scenes.map(({ id, start, duration }) => [id, start, duration]);
  return createHash('sha256').update(JSON.stringify(['mix4', doc.audio, cues, scenes, doc.duration, doc.theme.sound, files])).digest('hex').slice(0, 24);
}

/** Runs the mixer (mixer.ts) in a worker thread; from the sources it needs the TypeScript loader. */
function mixInWorker(request: MixRequest): Promise<MixReply> {
  const source = import.meta.url.endsWith('.ts');
  const worker = new Worker(new URL(source ? './mixer.ts' : './mixer.mjs', import.meta.url), {
    workerData: request,
    // Its own flags, not the program's: `node --input-type=module -e ...` would be refused by a worker that has a file.
    execArgv: source ? ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href] : [],
  });
  return new Promise((done, fail) => {
    worker.once('message', done);
    worker.once('error', fail);
    worker.once('exit', (code) => fail(new Error(`The sound mixer stopped (${code}).`)));
  });
}

export async function soundtrack(doc: VideoDoc, project: string, cache: string, useCache: boolean, log: (message: string) => void): Promise<Soundtrack> {
  const file = join(cache, `mix-${key(doc, project)}.wav`);
  if (useCache) {
    try {
      const { peak, bytes } = JSON.parse(await readFile(`${file}.json`, 'utf8')) as { peak: number; bytes: number };
      if (statSync(file).size === bytes) return { file, peak };
    } catch { /* not made yet */ }
  }
  await mkdir(cache, { recursive: true });
  const partial = unfinished(file);
  try {
    const reply = await mixInWorker({ doc, project, out: partial, cache });
    if (reply.error !== undefined) throw new Error(reply.error);
    if (reply.note) log(reply.note);
    const bytes = statSync(partial).size;
    await publish(partial, file);
    await atomicWrite(`${file}.json`, JSON.stringify({ peak: reply.peak, bytes }));
    return { file, peak: reply.peak! };
  } finally {
    await rm(partial, { force: true });
  }
}

/** The soundtrack compressed for a format, made once; it can run while the pictures are rendered. */
export async function compressed({ file }: Soundtrack, codec: 'aac' | 'opus'): Promise<string> {
  const out = `${file}.${codec === 'aac' ? 'm4a' : 'webm'}`;
  if (existsSync(out)) return out;
  const partial = unfinished(out);
  try {
    await run('ffmpeg', ['-v', 'error', '-y', '-i', file, ...soundArgs(codec), '-f', codec === 'aac' ? 'ipod' : 'webm', partial], { windowsHide: true, maxBuffer: 1 << 24 });
    await publish(partial, out);
    return out;
  } catch (error) {
    throw new Error(`FFmpeg could not compress the soundtrack: ${String((error as Error).message).split('\n').slice(-2).join(' ').slice(0, 300)}`);
  } finally {
    await rm(partial, { force: true });
  }
}
