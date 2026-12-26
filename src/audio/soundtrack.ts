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
import { plainly } from '../engine/errors';
import { atomicWrite, publish } from '../engine/fsutil';
import { soundArgs } from '../engine/output';
import { inside } from '../engine/server';
import { mediaFile } from '../shared/media';
import type { VideoDoc } from '../shared/types';
import { loudness, type SoundRoots } from './mix';

export interface Soundtrack {
  /** 48 kHz stereo, at streaming loudness. */
  file: string;
  /** Loudest sample of the sounds added up; 1 is full scale. */
  peak: number;
  /** Where it is, in seconds. */
  loudest?: number;
  /** How many dB below streaming loudness the whole had to stay, because that moment stands out so far. */
  short?: number;
}

const run = promisify(execFile);
let serial = 0;
/** A name for a file that is still being written, unique to this process and call. */
const unfinished = (file: string) => `${file}.${process.pid}-${++serial}.tmp`;

export interface MixRequest { doc: VideoDoc; roots: SoundRoots; out: string; cache: string }
export interface MixReply { peak?: number; loudest?: number; short?: number; note?: string; error?: string }

/** Everything that shapes the sound, so that an unchanged soundtrack is not mixed again. */
function key(doc: VideoDoc, roots: SoundRoots) {
  const files = [...new Set(doc.audio.flatMap((a) => [...(a.src ? [a.src] : []), ...(a.score?.tracks.flatMap((t) => (t.sample ? [t.sample.src] : [])) ?? [])]))].sort().map((src) => {
    let file: string | null = null;
    try { const { root, path } = mediaFile(src); file = roots[root] ? inside(roots[root], path) : null; } catch { /* the mixer says what is wrong with it */ }
    if (!file || !existsSync(file)) return src;
    const { size, mtimeMs } = statSync(file);
    return `${src}:${size > 64e6 ? `${size}@${mtimeMs}` : createHash('sha256').update(readFileSync(file)).digest('hex')}`;
  });
  const cues = Object.fromEntries(doc.audio.flatMap((a) => (typeof a.at === 'string' ? [[a.at, Object.entries(doc.cues).filter(([name]) => String(a.at).trim().startsWith(name))]] : [])));
  const scenes = doc.scenes.map(({ id, start, duration }) => [id, start, duration]);
  return createHash('sha256').update(JSON.stringify(['mix6', doc.audio, cues, scenes, doc.duration, [doc.theme.name, doc.theme.colors, doc.theme.sound], files])).digest('hex').slice(0, 24);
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

export async function soundtrack(doc: VideoDoc, roots: SoundRoots, cache: string, useCache: boolean, log: (message: string) => void): Promise<Soundtrack> {
  const file = join(cache, `mix-${key(doc, roots)}.wav`);
  if (useCache) {
    try {
      const { bytes, ...known } = JSON.parse(await readFile(`${file}.json`, 'utf8')) as Omit<Soundtrack, 'file'> & { bytes: number };
      if (statSync(file).size === bytes) return { file, ...known };
    } catch { /* not made yet */ }
  }
  await mkdir(cache, { recursive: true });
  const partial = unfinished(file);
  try {
    const reply = await mixInWorker({ doc, roots, out: partial, cache });
    if (reply.error !== undefined) throw new Error(reply.error);
    if (reply.note) log(reply.note);
    const bytes = statSync(partial).size;
    await publish(partial, file);
    const known = { peak: reply.peak!, loudest: reply.loudest, short: reply.short };
    await atomicWrite(`${file}.json`, JSON.stringify({ ...known, bytes }));
    return { file, ...known };
  } finally {
    await rm(partial, { force: true });
  }
}

/** No peak of a finished file may be louder, in dB: what sites compress once more would clip above it. */
const HIGHEST = -1;

/**
 * The soundtrack compressed for a format, made once; it can run while the pictures are rendered. Compressing moves peaks,
 * by 2 dB at times, so the result is measured, and made again that much quieter if one stands out.
 */
export async function compressed({ file }: Soundtrack, codec: 'aac' | 'opus'): Promise<string> {
  // Named by its settings too, so that a change of them is not hidden by an older file.
  const out = `${file}.${createHash('sha256').update([HIGHEST, ...soundArgs(codec)].join(' ')).digest('hex').slice(0, 6)}.${codec === 'aac' ? 'm4a' : 'webm'}`;
  if (existsSync(out)) return out;
  const partial = unfinished(out);
  try {
    for (let quieter = 0, round = 0; round < 4; round++) {
      await run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-af', `volume=${(-quieter).toFixed(2)}dB`, ...soundArgs(codec), '-f', codec === 'aac' ? 'ipod' : 'webm', partial], { windowsHide: true, maxBuffer: 1 << 24 }).catch(plainly);
      const over = (await loudness(partial)).peak - HIGHEST;
      if (!(over > 0)) break;
      quieter += over + 0.2;
    }
    await publish(partial, out);
    return out;
  } catch (error) {
    throw new Error(`FFmpeg could not compress the soundtrack: ${String((error as Error).message).split('\n').slice(-2).join(' ').slice(0, 300)}`);
  } finally {
    await rm(partial, { force: true });
  }
}
