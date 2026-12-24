// The film's clock. Bertil takes one step per beat, 72 a minute, and everything hangs on that: cuts fall on beats, and the
// footfalls below move his feet in the worlds and are heard in the soundtrack. A beat is 25 frames.
export const BEAT = 60 / 72;

/** The beat on which each shot begins. */
export const CUTS = { road: 0, meet: 5, routine: 8, letter: 16, seasons: 20, gate: 36, nest: 40, stuck: 44, drawing: 51, step: 56, end: 66 } as const;
export type Shot = Exclude<keyof typeof CUTS, 'end'>;
const order = Object.keys(CUTS) as (keyof typeof CUTS)[];
export const start = (shot: keyof typeof CUTS) => CUTS[shot] * BEAT;
export const seconds = (shot: Shot) => start(order[order.indexOf(shot) + 1]!) - start(shot);

/** A footfall: when (seconds in the shot), which foot, and how far along his way (metres). */
export interface Step { at: number; foot: 'R' | 'L'; s: number }
/** Steps of `size` metres on given beats of the shot; a last one brings the feet together. */
const go = (from: number, beats: number[], size: number, first: 'R' | 'L' = 'L', close = true): Step[] => {
  const out = beats.map((b, i): Step => ({ at: b * BEAT, foot: (i % 2 === 0) === (first === 'L') ? 'L' : 'R', s: from + size * (i + 0.5) }));
  const last = out.at(-1)!;
  return close ? [...out, { at: last.at + 0.62, foot: last.foot === 'L' ? 'R' : 'L', s: last.s + 0.05 }] : out;
};
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export const STEPS: Partial<Record<Shot, Step[]>> = {
  road: go(-24.5, range(-2, 6), 0.62, 'L', false),
  meet: go(-4.6, range(-2, 4), 0.6, 'L', false),
  routine: [...go(-2.95, [-2, -1, 0, 1], 0.58), ...go(-0.63, [6, 7, 8, 9], 0.6, 'L', false)],
  seasons: [...go(-1.3, [-2, -1, 0, 1, 2, 3], 0.7, 'L', false), { at: 4 * BEAT, foot: 'L', s: 3.0 }, { at: 5.05 * BEAT, foot: 'R', s: 3.22 }, { at: 5.7 * BEAT, foot: 'L', s: 3.26 },
    { at: 8 * BEAT, foot: 'R', s: 3.72 }, { at: 9 * BEAT, foot: 'L', s: 4.36 }, { at: 10 * BEAT, foot: 'R', s: 4.92 }, { at: 10.8 * BEAT, foot: 'L', s: 4.98 },
    { at: 13 * BEAT, foot: 'R', s: 5.5 }, { at: 14 * BEAT, foot: 'L', s: 6.2 }, { at: 15 * BEAT, foot: 'R', s: 6.9 }, { at: 16 * BEAT, foot: 'L', s: 7.6 }, { at: 17 * BEAT, foot: 'R', s: 8.3 }],
  gate: go(-2.95, [-2, -1, 0, 1], 0.58),
};

/** Moments that are both seen and heard, in seconds of their shot. */
export const MOMENTS = {
  routine: { peer: 1.35, flap: 2.45, shut: 3.4, touch: 4.05, tip: 4.25 },
  seasons: { autumn: 1.75, snap: 3.45, chain: 4.75, fitted: 5.65, winter: 5.9, lost: 7.35, lid: 9.0, clap: 9.85, thaw: 10.1 },
  gate: { look: 1.3, hand: 1.85, open: 2.45 },
  nest: { chirp: 0.95, again: 1.95 },
  stuck: { dim: 0.7, still: 2.1, look: 2.75, glow: 3.35, open: 4.15 },
  drawing: { unfold: 0.15 },
  step: { sit: 0.35, sat: 1.5, rise: 1.9, full: 5.7, bird: 5.3 },
} as const;
