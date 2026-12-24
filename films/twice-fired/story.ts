// The film's clock: where every shot begins, and the moments that the picture, the voice and the music share.
export const SHOTS = [
  ['night', 'peak', 9], ['born', 'kiln', 9], ['ember', 'kiln', 6], ['far', 'ash', 6], ['near', 'ash', 6], ['hall', 'hall', 5], ['fall', 'hall', 7], ['broke', 'hall', 12],
  ['climb', 'peak', 9], ['arrive', 'hearth', 6], ['sit', 'hearth', 9], ['answer', 'peak', 9], ['morning', 'hearth', 12], ['title', 'title', 8],
] as const;
export type ShotName = (typeof SHOTS)[number][0];
export const start = (name: ShotName) => { let at = 0; for (const [id, , seconds] of SHOTS) { if (id === name) return at; at += seconds; } return at; };
export const LENGTH = SHOTS.reduce((sum, [, , seconds]) => sum + seconds, 0);

/** Seconds of the film. */
export const MOMENTS = {
  out: start('night') + 3.1, eyes: start('born') + 3.0, given: start('ember') + 2.15, up: start('ember') + 4.5, trickle: start('hall') + 3.1, burst: start('fall') + 1.25, slow: start('fall') + 1.7, crack: start('broke') + 2.35,
  light: start('broke') + 6.4, stands: start('broke') + 9.4, slip: start('climb') + 5.35, takes: start('sit') + 5.6, wakes: start('morning') + 4.4,
};
/** When each beacon sees the one before it (seconds of `answer`; the first is his). */
export const LIT = [-9, 2.1, 3.0, 4.1, 4.7, 5.5, 6.3, 6.9];
/** Feet on the ground, for the sound: seconds of the film, and which foot. */
export const STEPS: [at: number, side: -1 | 1, on: 'brick' | 'ash' | 'stone' | 'snow'][] = [
  ...([[4.5, -1], [5.6, 1], [6.7, -1], [7.4, 1]] as const).map(([t, s]): [number, -1 | 1, 'brick'] => [start('born') + t, s, 'brick']),
  ...Array.from({ length: 24 }, (_, i): [number, -1 | 1, 'ash'] => [start('far') + i * 0.5, i % 2 ? 1 : -1, 'ash']),
  ...Array.from({ length: 8 }, (_, i): [number, -1 | 1, 'stone'] => [start('hall') + (i * 0.29) / 0.52, i % 2 ? 1 : -1, 'stone']),
  ...Array.from({ length: 9 }, (_, i): [number, -1 | 1, 'snow'][] => [[start('climb') - 1.5 + (i + 1) * 0.98 + 0.42 * 0.98, 1, 'snow'], [start('climb') - 1.5 + (i + 1) * 0.98 + 0.92 * 0.98, -1, 'snow']]).flat().filter(([t]) => t > start('climb') && t < start('climb') + 8.9),
  ...([[0.7, 1], [1.6, -1], [2.5, 1], [3.2, -1]] as const).map(([t, s]): [number, -1 | 1, 'snow'] => [start('arrive') + t, s, 'snow']),
];
