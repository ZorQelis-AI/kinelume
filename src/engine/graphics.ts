// The graphics card is shared with everything else on the machine: a game, other renders, the desktop. How much of it is
// free, how much a browser that draws needs, and which failures mean "the machine was short", not "the video is wrong".
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SessionError } from './errors';
import { OutputError } from './output';

const run = promisify(execFile);

/** Bytes free on the graphics card with the most room; null when nothing here can say (nvidia-smi is all that can). */
export async function freeGraphicsMemory(): Promise<number | null> {
  if (process.env.KINELUME_FREE_GPU_MB) return Number(process.env.KINELUME_FREE_GPU_MB) * 1e6;
  try {
    const { stdout } = await run('nvidia-smi', ['--query-gpu=memory.free', '--format=csv,noheader,nounits'], { timeout: 3000, windowsHide: true });
    const free = stdout.split('\n').map(Number).filter((n) => n > 0);
    return free.length ? Math.max(...free) * 1048576 : null;
  } catch {
    return null;
  }
}

/** About what one drawing browser takes at this size, with a scene loaded: measured from 720p to 4K. */
export const browserNeeds = (width: number, height: number) => 450e6 + width * height * 8 * 8;

/** How many browsers may draw side by side: what was asked for, or fewer where the card has no room for them. */
export async function roomFor(browsers: number, width: number, height: number): Promise<number> {
  if (browsers <= 1) return 1;
  const free = await freeGraphicsMemory();
  if (free === null) return width * height > 4.5e6 ? 1 : browsers;
  return Math.max(1, Math.min(browsers, Math.floor((free - 700e6) / browserNeeds(width, height))));
}

/** A step of a render that did not come back. */
export class Stalled extends Error {}

/** Waits for a step, but not for ever: a graphics card that is out of memory can slow down a hundredfold instead of failing. */
export async function patiently<T>(step: Promise<T>, seconds: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([step, new Promise<never>((_, fail) => { timer = setTimeout(() => { step.catch(() => {}); fail(new Stalled(`${what} took longer than ${seconds} seconds.`)); }, seconds * 1000); })]);
  } finally {
    clearTimeout(timer!);
  }
}

const TROUBLE = /context was lost|context lost|target closed|session closed|connection closed|protocol error|callfunctionon timed out|frame (was |got )?detached|execution context was destroyed|page crashed|encoder (creation )?(error|failed|closed)|closed codec|encoding (error|failed)|not painted within|out of memory|websocket is not open|the uplink closed/i;

/** Whether starting again with a fresh browser can help. Problems of the video itself are the same the second time. */
export function machineTrouble(error: unknown): boolean {
  if (error instanceof Stalled) return true;
  if (error instanceof OutputError || /no space left|ENOSPC/i.test(String(error))) return false;
  if (error instanceof SessionError) {
    const errors = error.findings.filter((f) => f.level === 'error');
    return errors.length > 0 && errors.every((f) => f.code === 'gpu' && TROUBLE.test(f.message));
  }
  return error instanceof Error && TROUBLE.test(error.message);
}
