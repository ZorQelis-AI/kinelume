// The worker thread behind soundtrack.ts: mixes one soundtrack and matches its loudness.
import { rename, rm } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import { mixAudio, normalise } from './mix';
import type { MixReply, MixRequest } from './soundtrack';

const { doc, project, out, cache } = workerData as MixRequest;
const plain = `${out}.plain`;

async function mix(): Promise<MixReply> {
  const { peak } = await mixAudio(doc, project, plain, cache);
  let note: string | undefined;
  // Silence has no loudness to match.
  const matched = peak > 0.002 && await normalise(plain, out).then(() => true, (error: Error) => { note = `Loudness matching skipped: ${error.message}`; return false; });
  if (!matched) await rename(plain, out);
  return { peak, note };
}

const reply = await mix().catch((error: Error): MixReply => ({ error: error.message }));
await rm(plain, { force: true });
parentPort!.postMessage(reply);
