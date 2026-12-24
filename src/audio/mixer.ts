// The worker thread behind soundtrack.ts: mixes one soundtrack and matches its loudness. Copies of itself play some of the
// tracks of a score beside it.
import { rename, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import type { Score } from '../score';
import type { Stereo } from './dsp';
import { mixAudio, normalise } from './mix';
import { play, type Helpers } from './perform';
import type { MixReply, MixRequest } from './soundtrack';

interface Share { score: Score; tracks: number[]; length: number }

/** Two or three more hands, where the machine has cores to spare: the browsers need some too. */
const helpers: Helpers = {
  count: Math.min(3, Math.max(0, Math.floor(availableParallelism() / 3) - 1)),
  play: (score, tracks, length) => new Promise((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { score, tracks, length } satisfies Share, execArgv: process.execArgv });
    worker.once('message', done);
    worker.once('error', fail);
    worker.once('exit', (code) => fail(new Error(`A player stopped (${code}).`)));
  }),
};

async function mix({ doc, roots, out, cache }: MixRequest): Promise<MixReply> {
  const plain = `${out}.plain`;
  try {
    const { peak, loudest } = await mixAudio(doc, roots, plain, cache, helpers);
    let note: string | undefined, short = 0;
    // Silence has no loudness to match.
    const matched = peak > 0.002 && await normalise(plain, out).then((made) => { short = made.short; return true; }, (error: Error) => { note = `Loudness matching skipped: ${error.message}`; return false; });
    if (!matched) await rename(plain, out);
    return { peak, loudest, short, note };
  } finally {
    await rm(plain, { force: true });
  }
}

if ('tracks' in workerData) {
  const { score, tracks, length } = workerData as Share;
  const made: [Stereo, Stereo] = await play(score, tracks, length, async (src) => { throw new Error(`"${src}" belongs to another player.`); });
  parentPort!.postMessage(made, made.flat().map((c) => c.buffer));
} else parentPort!.postMessage(await mix(workerData as MixRequest).catch((error: Error): MixReply => ({ error: error.message })));
