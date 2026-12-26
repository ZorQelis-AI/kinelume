// The last step of a render: joining the scenes, adding the sound and moving the file into place.
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { fpsArg } from '../shared/format';
import { plainly } from './errors';
import { finalArgs, OutputError, type OutputPlan } from './output';

const run = promisify(execFile);
/** BT.709, limited range, written into the H.264 stream itself (the browser's encoder is given exactly this). */
const H264_VUI = 'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1:video_full_range_flag=0';

/** Joins the scenes' files: raw H.264 by appending bytes (streamed, so no video has to fit in memory), Matroska with FFmpeg's concat list. */
export async function joinSegments(files: string[], plan: OutputPlan, fps: number, folder: string): Promise<string[]> {
  if (plan.segment === 'annexb') {
    const video = join(folder, 'video.h264');
    const joined = createWriteStream(video);
    for (const file of files) {
      await new Promise<void>((done, fail) => {
        const input = createReadStream(file);
        input.on('error', fail).on('end', done);
        joined.once('error', fail);
        input.pipe(joined, { end: false });
      });
      joined.removeAllListeners('error');
    }
    await new Promise<void>((done, fail) => { joined.on('error', fail).end(done); });
    return ['-r', fpsArg(fps), '-f', 'h264', '-i', video];
  }
  const list = join(folder, 'segments.txt');
  await writeFile(list, files.map((file) => `file '${file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
  return ['-f', 'concat', '-safe', '0', '-i', list];
}

/** Writes the final file beside its target and moves it into place, so a failed or stopped render never damages an earlier result. */
export async function writeOutput(plan: OutputPlan, inputs: string[], hasAudio: boolean, frames: number, runId: string, scratchFiles: Set<string>, signal?: AbortSignal) {
  await mkdir(dirname(plan.target), { recursive: true });
  const sequence = plan.format === 'png';
  const scratch = sequence ? join(dirname(plan.target), `.kinelume-${runId}`) : `${plan.target}.${runId}.tmp`;
  scratchFiles.add(scratch);
  if (sequence) await mkdir(scratch, { recursive: true });
  const written = sequence ? join(scratch, basename(plan.target)) : scratch;
  const vui = plan.segment === 'annexb' ? ['-bsf:v', H264_VUI] : [];
  try {
    await run('ffmpeg', ['-v', 'error', '-y', ...inputs, ...vui, ...finalArgs(plan, hasAudio, written, true)], {
      timeout: Math.max(30 * 60_000, frames * 250), maxBuffer: 1 << 24, signal, windowsHide: true,
    }).catch(plainly);
    if (sequence) {
      const files = (await readdir(scratch)).sort();
      for (const file of files) await rename(join(scratch, file), join(dirname(plan.target), file));
      await removeStaleFrames(plan.target, files.length);
    } else {
      await rename(scratch, plan.target).catch((error: NodeJS.ErrnoException) => {
        if (['EPERM', 'EBUSY', 'EACCES'].includes(error.code ?? '')) throw new OutputError(`${plan.target} cannot be replaced: another program has it open (a video player?). Close it and render again; the scenes are kept.`);
        throw error;
      });
    }
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error instanceof OutputError) throw error;
    throw new Error(`FFmpeg could not write the video: ${String((error as Error).message).split('\n').slice(-3).join(' ').slice(0, 300)}`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
    scratchFiles.delete(scratch);
  }
}

/** After a shorter render into a folder that held a longer one, the old frames past the end would linger. */
async function removeStaleFrames(pattern: string, count: number) {
  const name = (i: number) => pattern.replace(/%0?(\d*)d/, (_, width: string) => String(i).padStart(Number(width) || 0, '0'));
  for (let i = count; ; i++) {
    const file = name(i);
    if (!existsSync(file)) return;
    await rm(file, { force: true });
  }
}
