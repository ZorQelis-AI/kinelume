// Frame rate and size limits, shared by defineVideo, calculate() and the document resolver.

/** Whole rates whose broadcast versions run 1000/1001 as fast: 24 → 23.976, 30 → 29.97, 60 → 59.94. */
const BROADCAST = [24, 30, 48, 60, 120];

/** 29.97 means exactly 30000/1001 frames a second; written out in decimals it would drift from the sound. */
export function exactFps(fps: number): number {
  const base = BROADCAST.find((n) => Math.abs(fps - (n * 1000) / 1001) < 0.006);
  return base ? (base * 1000) / 1001 : fps;
}

/** A frame rate as FFmpeg reads it without rounding: "30" or "30000/1001". */
export const fpsArg = (fps: number): string => (Number.isInteger(fps) ? String(fps) : `${Math.round(fps * 1.001) * 1000}/1001`);

const validFps = (fps: number) => (Number.isInteger(fps) && fps >= 1 && fps <= 240) || BROADCAST.some((n) => fps === (n * 1000) / 1001);

/** What is wrong with a frame rate, or null. */
export const fpsProblem = (fps: number): string | null =>
  validFps(exactFps(fps)) ? null : `fps must be a whole number from 1 to 240, or a broadcast rate (23.976, 29.97, 47.952, 59.94, 119.88), not ${fps}.`;

export function checkFormat({ width, height, fps }: { width: number; height: number; fps: number }) {
  const problem = fpsProblem(fps);
  if (problem) throw new Error(problem);
  for (const [name, value] of [['width', width], ['height', height]] as const) {
    if (!Number.isInteger(value) || value < 16 || value > 8192) throw new Error(`${name} must be whole pixels from 16 to 8192, not ${value}.`);
  }
}
