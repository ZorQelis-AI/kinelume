// Notes, chords and scales by name. Pitches are MIDI numbers: C4 (middle C) is 60, A4 is 69.
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** The MIDI number of a note name ("C4", "F#3", "Bb5"); numbers pass through. */
export function pitch(name: string | number): number {
  if (typeof name === 'number') return name;
  const m = /^([A-G])([#b]*)(-?\d)$/.exec(name.trim());
  if (!m) throw new Error(`"${name}" is not a note. Write a letter, # or b, and the octave: "C4", "F#3", "Bb5".`);
  return STEPS[m[1]!]! + [...m[2]!].reduce((sum, c) => sum + (c === '#' ? 1 : -1), 0) + (Number(m[3]) + 1) * 12;
}

const CHORDS: Record<string, number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], '5': [0, 7], '6': [0, 4, 7, 9], m6: [0, 3, 7, 9], '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], mmaj7: [0, 3, 7, 11],
  '9': [0, 4, 7, 10, 14], maj9: [0, 4, 7, 11, 14], m9: [0, 3, 7, 10, 14], add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], '69': [0, 4, 7, 9, 14], '11': [0, 7, 10, 14, 17], m11: [0, 3, 7, 10, 17],
  'maj7#11': [0, 4, 7, 11, 18], sus2: [0, 2, 7], sus4: [0, 5, 7], '7sus4': [0, 5, 7, 10], '9sus4': [0, 5, 7, 10, 14], dim: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], aug: [0, 4, 8], '7b9': [0, 4, 7, 10, 13],
};
export const CHORD_NAMES = Object.keys(CHORDS);

function parts(name: string) {
  const m = /^([A-G][#b]*)([^/]*)(?:\/([A-G][#b]*))?$/.exec(name.trim());
  const steps = m && CHORDS[m[2]!];
  if (!m || !steps) throw new Error(`"${name}" is not a chord KineLume knows. Endings: ${CHORD_NAMES.filter(Boolean).join(', ')}, or none for major; "/E" sets the bass.`);
  return { root: pitch(`${m[1]}0`) % 12, steps, bass: m[3] ? pitch(`${m[3]}0`) % 12 : pitch(`${m[1]}0`) % 12 };
}

/** The notes of a chord ("Am9", "Fmaj7", "D/F#") upwards from its root in an octave. */
export function chord(name: string, octave = 4): number[] {
  const { root, steps } = parts(name);
  return steps.map((s) => root + s + (octave + 1) * 12);
}
/** The bass note of a chord in an octave: its root, or the note after the slash. */
export const root = (name: string, octave = 2) => parts(name).bass + (octave + 1) * 12;

/** Chords laid out as a pianist would: every note stays between `low` and `high` and moves as little as it can to the next chord. */
export function voicing(names: string[], low: string | number = 'G3', high: string | number = 'E5'): number[][] {
  return laid(names.map((name) => { const { root: r, steps } = parts(name); return steps.map((s) => (r + s) % 12); }), pitch(low), pitch(high));
}
/** The same for chords given as pitch classes (0 is C, 11 is B). */
export function laid(chords: number[][], bottom: number, top: number): number[][] {
  let before: number[] | null = null;
  return chords.map((tones) => {
    let best: number[] = [], least = Infinity;
    for (let turn = 0; turn < tones.length; turn++) for (let start = bottom; start < bottom + 12; start++) {
      if (((start % 12) + 12) % 12 !== tones[turn]) continue;
      const notes = [start];
      for (let k = 1; k < tones.length; k++) { let n = notes[k - 1]! + 1; while (n % 12 !== tones[(turn + k) % tones.length]) n++; notes.push(n); }
      const over = Math.max(0, notes[notes.length - 1]! - top);
      // Seconds at the bottom of a chord sound muddy.
      const mud = notes.slice(1).filter((n, k) => n - notes[k]! < 3 && n < 60).length;
      const way = before ? notes.reduce((sum, n) => sum + Math.min(...before!.map((b) => Math.abs(b - n))), 0) + before.reduce((sum, b) => sum + Math.min(...notes.map((n) => Math.abs(b - n))), 0) : Math.abs(notes[0]! + notes[notes.length - 1]! - bottom - top) / 2;
      // Nor is a ninth that is a semitone short (a root above its major seventh) anything to rest on.
      const rub = notes.filter((n, k) => notes.slice(k + 1).some((o) => o - n === 13)).length;
      const cost = way + over * 12 + mud * 4 + rub * 9;
      if (cost < least) { least = cost; best = notes; }
    }
    return (before = best);
  });
}

const SCALES: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11], 'melodic minor': [0, 2, 3, 5, 7, 9, 11], pentatonic: [0, 2, 4, 7, 9], 'minor pentatonic': [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10], 'whole tone': [0, 2, 4, 6, 8, 10], hirajoshi: [0, 2, 3, 7, 8],
};
export const SCALE_NAMES = Object.keys(SCALES);

/** A scale from a note upwards: `const d = scale('D4 dorian')`, then `d(0)` is D4, `d(2)` its third note, `d(7)` the D above, `d(-1)` the note below. */
export function scale(name: string): (degree: number) => number {
  const [first, ...rest] = name.trim().split(/\s+/), steps = SCALES[rest.join(' ') || 'major'];
  if (!steps) throw new Error(`"${rest.join(' ')}" is not a scale KineLume knows: ${SCALE_NAMES.join(', ')}.`);
  const base = pitch(first!);
  return (degree) => { const d = Math.round(degree), up = Math.floor(d / steps.length); return base + up * 12 + steps[d - up * steps.length]!; };
}
