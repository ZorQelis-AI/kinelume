// Frame rate and size limits, shared by defineVideo, calculate() and the document resolver.
export function checkFormat({ width, height, fps }: { width: number; height: number; fps: number }) {
  if (!Number.isInteger(fps) || fps < 1 || fps > 240) throw new Error(`fps must be a whole number from 1 to 240, not ${fps}.`);
  for (const [name, value] of [['width', width], ['height', height]] as const) {
    if (!Number.isInteger(value) || value < 16 || value > 8192) throw new Error(`${name} must be whole pixels from 16 to 8192, not ${value}.`);
  }
}
