// The machine as data: a tune, the bars that play it, and the way of a marble from bar to bar. The world draws it and
// score.ts sounds it, from the same numbers, so what is seen and what is heard cannot drift apart.

/** Seconds per beat, and the second of the first bounce. */
export const BEAT = 0.5, FIRST = 0.5;
/** Fall in units per second squared: a unit is about the length of a short bar. */
export const G = 30;
export const RADIUS = 0.23;
/** How thick a bar is. */
export const THICK = 0.17;
export type Point = [x: number, y: number];
export interface Bar { at: Point; pitch: number; length: number; /** Degrees. */ tilt: number; center: Point; beat: number }
export interface Lane { bars: Bar[]; /** When marbles are let go, in beats. */ entries: number[]; from: Point; to: Point; beats: number }

/** [MIDI pitch, beats until the next bounce, way sideways, way down] */
type Note = [pitch: number, beats: number, side: number, drop: number];
// A canon in D: a marble let go four beats after another plays in harmony with it, so any number may be on their way.
const HIGH: Note[] = [
  [78, 1, 0.95, 0.95], [76, 0.5, 0.62, 0.72], [74, 0.5, 0.6, 0.72], [76, 1, 1.0, 1.0], [71, 1, -1.05, 1.0],
  [74, 1, -0.95, 0.95], [71, 0.5, -0.62, 0.72], [69, 0.5, -0.6, 0.72], [71, 1, 1.0, 1.0], [66, 1, 1.05, 1.0],
  [69, 1, 0.95, 0.95], [66, 0.5, 0.62, 0.72], [64, 0.5, -0.6, 0.72], [66, 1, -1.0, 1.0], [62, 1, -1.05, 1.0],
  [64, 1, -0.95, 0.95], [66, 0.5, 0.62, 0.72], [64, 0.5, 0.6, 0.72], [62, 2, 0.5, 2.0],
];
const LOW: Note[] = [
  [62, 2, -1.25, 1.55], [57, 1, -1.05, 1.15], [66, 1, 1.05, 1.15], [59, 2, 1.3, 1.55], [66, 1, 1.0, 1.15], [62, 1, -1.05, 1.15],
  [57, 2, -1.3, 1.55], [64, 1, -1.0, 1.15], [62, 1, 1.05, 1.15], [54, 1, 1.05, 1.15], [57, 1, -1.05, 1.15], [50, 2, -0.6, 2.0],
];

function lane(notes: Note[], x: number, y: number, entries: number[]): Lane {
  const bars: Bar[] = [];
  let beat = 0, before: Point = [0.35 * Math.sign(notes[0]![2]), -G * BEAT];
  for (const [pitch, beats, side, drop] of notes) {
    const time = beats * BEAT, away: Point = [side / time, (-drop + (G * time * time) / 2) / time];
    // The bar stands so that it throws the marble the way it goes: square to the change of its speed.
    const tilt = -Math.atan2(away[0] - before[0], away[1] - before[1]), length = 0.98 + (78 - pitch) * 0.032;
    // It is struck near the end that the marble leaves by, or a low bounce would graze it.
    const reach = (length / 2 - 0.22) * (beats < 1 ? 1 : 0.5) * Math.sign(side);
    const down = RADIUS + THICK / 2;
    bars.push({ at: [x, y], pitch, length, tilt: (tilt * 180) / Math.PI, center: [x - Math.cos(tilt) * reach + Math.sin(tilt) * down, y - Math.sin(tilt) * reach - Math.cos(tilt) * down], beat });
    before = [away[0], away[1] - G * time];
    x += side; y -= drop; beat += beats;
  }
  return { bars, entries, from: bars[0]!.at, to: [x, y], beats: beat };
}
export const LANES: Lane[] = [lane(HIGH, -4.1, 9.2, [0, 16, 20, 24, 28, 32]), lane(LOW, 3.35, 8.9, [16, 20, 24, 28, 32])];
/** The beat of the last landing. */
export const END = 48;
export const second = (beat: number) => FIRST + beat * BEAT;

/** Where a marble is, `beat` beats after its first bounce (one beat before that it leaves the pipe), or null when it is not there. */
export function marble({ bars, to, beats }: Lane, beat: number): Point | null {
  if (beat < -1 || beat > beats) return null;
  if (beat < 0) { const t = beat * BEAT, [x, y] = bars[0]!.at; return [x + 0.35 * Math.sign(bars[1]!.at[0] - x) * t, y - G * BEAT * t - (G * t * t) / 2]; }
  let k = bars.length - 1;
  while (k > 0 && bars[k]!.beat > beat) k--;
  const a = bars[k]!, next = bars[k + 1], end = next?.at ?? to, time = ((next?.beat ?? beats) - a.beat) * BEAT, t = (beat - a.beat) * BEAT;
  return [a.at[0] + ((end[0] - a.at[0]) * t) / time, a.at[1] + ((end[1] - a.at[1] + (G * time * time) / 2) / time) * t - (G * t * t) / 2];
}
