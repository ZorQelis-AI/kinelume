// Where a segment's frames go: the browser's encoder, or FFmpeg. Both write beside the final file and rename.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fpsArg } from '../shared/format';
import type { LiveFrame } from '../shared/types';
import type { CompositorPage, Photo } from './compositor';
import { atomicWrite, publish } from './fsutil';
import { rawFormat, rawInput, segmentEncoder, type OutputPlan } from './output';
import type { serve } from './server';

const run = promisify(execFile);

export interface Sink {
  /** Encodes frames [from, to); returns how many live elements the compositor drew for them. */
  range(from: number, to: number, photos: Photo[][], live: LiveFrame[]): Promise<number>;
  finish(): Promise<void>;
  /** Stops encoding and removes what was written; safe to call after a failure. */
  abort(): Promise<void>;
}

/** FFmpeg's encoder list, read once per process. */
let encoderList: Promise<string> | null = null;
export const ffmpegEncoders = () => (encoderList ??= run('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 30_000, windowsHide: true }).then((r) => r.stdout, (error) => {
  encoderList = null;
  throw (error as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('FFmpeg was not found. Install it and make sure "ffmpeg" is on the PATH.') : error;
}));

export interface SinkContext {
  comp: CompositorPage;
  server: Awaited<ReturnType<typeof serve>>;
  /** The folder of finished segments. */
  segments: string;
  fps: number;
  plan: OutputPlan;
  /** The browser's encoder, when it is used. */
  encoder: 'hardware' | 'software' | null;
  runId: string;
  children: Set<ChildProcess>;
}

export const segmentName = (key: string, plan: OutputPlan) => `${key}.${plan.segment === 'annexb' ? 'h264' : 'mkv'}`;

export async function openSink(context: SinkContext, key: string, frames: number): Promise<Sink> {
  const { comp, server, segments, plan, fps } = context;
  const finalFile = join(segments, segmentName(key, plan));
  // The sidecar is written last: a segment without one is not trusted.
  const finalise = () => atomicWrite(join(segments, `${key}.json`), JSON.stringify({ bytes: statSync(finalFile).size, frames, plan: plan.key }));

  if (plan.path === 'webcodecs') {
    // The server writes the stream to a per-run partial file and renames it when the last part arrives.
    const partial = `${finalFile}.${server.token.slice(0, 10)}.part`;
    await comp.startSegment(context.encoder, key, plan.bitrate);
    return {
      range: (from, to, photos, live) => comp.encodeRange(from, to, photos, live),
      finish: async () => {
        await comp.finishSegment();
        await finalise();
        await comp.sent(statSync(finalFile).size);
      },
      abort: async () => { await comp.abortSegment(); await rm(partial, { force: true }); },
    };
  }

  const format = rawFormat(plan, comp.width, comp.height);
  const { args } = segmentEncoder(plan, await ffmpegEncoders(), fps, format, comp.width * comp.height);
  const frameBytes = comp.width * comp.height * (format === 'i420' ? 1.5 : 4);
  const partial = `${finalFile}.${context.runId}.part`;
  const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', ...rawInput(format, comp.width, comp.height, fpsArg(fps)), ...args, '-f', 'matroska', partial], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  context.children.add(ffmpeg);
  let failure: Error | null = null;
  let stderr = '';
  ffmpeg.stderr.on('data', (d: Buffer) => { stderr = (stderr + d).slice(-800); });
  ffmpeg.on('error', (error) => { failure = error; });
  ffmpeg.stdin.on('error', (error) => { failure ??= error; });
  const closed = new Promise<number | null>((done) => ffmpeg.on('close', (code) => { context.children.delete(ffmpeg); done(code); }));
  server.onRaw(key, async (data) => {
    if (failure) throw failure;
    if (ffmpeg.stdin.write(data)) return;
    // Wait for room, or for FFmpeg to go away (a cancelled render): a frame on its way must never wait forever.
    await new Promise<void>((resume) => {
      const go = () => { ffmpeg.stdin.off('drain', go).off('close', go); resume(); };
      ffmpeg.stdin.on('drain', go).on('close', go);
    });
    if (failure || ffmpeg.stdin.destroyed) throw failure ?? new Error('FFmpeg stopped');
  });
  const explain = (what: string) => new Error(`${what}: ${(failure as Error | null)?.message ?? ''} ${stderr.trim()}`.trim());
  return {
    range: async (from, to, photos, live) => {
      if (failure) throw explain('FFmpeg stopped');
      const drawn = await comp.sendRange(key, format, from, to, photos, live).catch((error: Error) => { throw failure ? explain('FFmpeg stopped') : error; });
      await comp.sent((to - from) * frameBytes);
      return drawn;
    },
    finish: async () => {
      await comp.flushRaw();
      ffmpeg.stdin.end();
      const code = await closed;
      server.onRaw(key, null);
      if (failure || code !== 0) {
        await rm(partial, { force: true });
        throw explain('FFmpeg could not encode the video');
      }
      await publish(partial, finalFile);
      await finalise();
    },
    abort: async () => {
      server.onRaw(key, null);
      ffmpeg.stdin.destroy();
      ffmpeg.kill();
      await closed;
      await comp.flushRaw().catch(() => {}); // the frame that was on its way
      await rm(partial, { force: true });
    },
  };
}
