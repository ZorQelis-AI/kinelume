// Music written as code: `kinelume/score`. A score says who plays what and when; KineLume plays it.
//
//   import { chord, score } from 'kinelume/score';
//   export default score({ tempo: 90, beats: 3 }, (m) => {
//     const box = m.track('musicbox', { room: 0.4 });
//     box.play(0, 'E5 G5 B5 | D6:2 B5 | C6 . A5');
//   });
//
// The result is plain data, so it can depend on a video's props, and the picture can read it too (`times`).
import { EFFECTS, type EffectName } from './effects';
import { INSTRUMENTS, type InstrumentName, type Settings } from './instruments';
import { pitch } from './theory';

export { chord, pitch, root, scale, voicing } from './theory';
export type { EffectName } from './effects';
export type { InstrumentName } from './instruments';

/** [seconds from the start, seconds long, MIDI pitch, how hard 0 to 1] */
export type Note = [at: number, seconds: number, pitch: number, velocity: number];
export type Curve = [seconds: number, value: number][];

export interface Room {
  /** Seconds until the room is quiet again: 0.4 a small room, 1.5 a chamber, 2.5 a hall, 6 a cathedral. */
  seconds?: number;
  /** 0 to 1. */
  size?: number;
  /** The walls swallow what is above this frequency (Hz). */
  damp?: number;
  /** Seconds before the room answers. */
  before?: number;
}

export interface Mix {
  /** 1 is the instrument's own level. */
  gain?: number;
  /** -1 left to 1 right. */
  pan?: number;
  /** How much of it the room hears, 0 to 1. */
  room?: number;
  /** Repeats: `time` in beats. */
  echo?: { time: number; feedback?: number; level?: number };
  /** Cuts what is below `low` or above `high`, in Hz. */
  low?: number;
  high?: number;
  /** Warmth to dirt, 0 to 1. */
  drive?: number;
  /** Steps back whenever another track plays: its name, or `{ by, depth, release }`. */
  duck?: string | { by: string; depth?: number; release?: number };
  /** How unevenly it is played, 0 (a machine) to 1; default 0.3. */
  human?: number;
  /** Stereo width: 0 mono, 1 as it is, up to 2. */
  width?: number;
  /** A name of its own, for `duck` and `times`; the default is the instrument's. */
  name?: string;
}

/** A recording from the project, played as an instrument: `pitch` is the note it holds (without it, every note plays it as it is). */
export interface Sample { src: string; pitch?: string | number }
/** A sound effect, played on the beat; C4 is its own pitch. */
export interface Effect { effect: EffectName }

export interface ScoreTrack {
  name: string;
  /** An instrument of KineLume, `sample` with a file, or `effect` with the name of a sound effect. */
  instrument: InstrumentName | 'sample' | 'effect';
  effect?: EffectName;
  settings: Settings;
  sample?: { src: string; pitch: number | null };
  notes: Note[];
  gain: number; pan: number; room: number; human: number; width: number; drive: number;
  low: number; high: number;
  echo: { seconds: number; feedback: number; level: number } | null;
  duck: { by: string; depth: number; release: number } | null;
  /** Level over time, multiplied with `gain`. */
  volume: Curve;
  /** Position over time, added to `pan`. */
  sway: Curve;
}

export interface Score {
  kind: 'score';
  /** The end of the last note. */
  seconds: number;
  seed: number;
  room: Required<Room>;
  tracks: ScoreTrack[];
}

const MIX = ['gain', 'pan', 'room', 'echo', 'low', 'high', 'drive', 'duck', 'human', 'width', 'name'];
const tidy = (n: number, digits = 4) => Math.round(n * 10 ** digits) / 10 ** digits;
const finite = (n: number, what: string) => { if (!Number.isFinite(n)) throw new Error(`${what} is ${n}; it must be a number.`); return n; };
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** From below the lowest organ pipe to above what anyone hears. */
const heard = (p: number) => { if (!(finite(p, 'A pitch') >= -12 && p <= 140)) throw new Error(`A pitch of ${p} cannot be heard: C4 is 60, and -12 to 140 can be played.`); return p; };
const points = (list: [number, number][], what: string) => { for (const [b, v] of list) { finite(b, `A beat of ${what}`); finite(v, `A value of ${what}`); } return list; };

interface Frame { origin: number; beat: number; beats: number; swing: number }

/** One player. Times are beats from the start of the score, or of the `part` it is in. */
export class Track {
  constructor(private readonly data: ScoreTrack, private readonly frame: () => Frame) {}
  get name() { return this.data.name; }

  private when(beat: number) {
    const { origin, beat: length, swing } = this.frame();
    // Swing: the second half of every beat comes late.
    const whole = Math.floor(beat), part = beat - whole, late = swing && part > 0 ? (part < 0.5 ? part * (1 + swing) : 0.5 + swing / 2 + (part - 0.5) * (1 - swing)) : part;
    return origin + (whole + late) * length;
  }

  /** One note or chord: `note(4, 'C4', 2, 0.8)` plays middle C on beat 4, two beats long. */
  note(at: number, what: string | number | (string | number)[], beats = 1, velocity = 0.7): this {
    const start = this.when(finite(at, 'The beat of a note')), end = this.when(at + finite(beats, 'The length of a note'));
    for (const p of Array.isArray(what) ? what : [what]) {
      this.data.notes.push([tidy(start), tidy(Math.max(0.01, end - start)), tidy(heard(pitch(p)), 2), tidy(clamp(finite(velocity, 'The velocity of a note'), 0, 1), 3)]);
    }
    return this;
  }

  /**
   * A line written out: `play(0, 'C4 E4:2 . [G4 B4] _ | A4! C5?')`. Each word lasts one `step` (in beats): a note, a chord
   * in brackets, `.` a rest, `_` holds the one before. `:2` lasts that many steps, `!` is loud, `?` soft; bar lines are
   * for the reader. Returns the beat after its last step.
   */
  play(at: number, line: string, { step = 1, velocity = 0.7, hold = 0.96, transpose = 0 }: { step?: number; velocity?: number; hold?: number; transpose?: number } = {}): number {
    let beat = at;
    const found: { at: number; steps: number; notes: number[]; velocity: number }[] = [];
    for (const word of line.match(/\[[^\]]*\][^\s|]*|[^\s|]+/g) ?? []) {
      const m = /^(\[[^\]]*\]|\.|_|[^:!?]+)(?::([\d.]+))?([!?]*)$/.exec(word);
      if (!m) throw new Error(`"${word}" in "${line.slice(0, 60)}" cannot be read. Write notes (C4), chords ([C4 E4]), rests (.) and holds (_), then :steps, ! or ?.`);
      const steps = m[2] ? Number(m[2]) : 1, last = found[found.length - 1];
      if (m[1] === '_') { if (last) last.steps += steps; }
      else if (m[1] !== '.') found.push({
        at: beat, steps, notes: (m[1]!.startsWith('[') ? m[1]!.slice(1, -1).trim().split(/\s+/) : [m[1]!]).map((n) => pitch(n) + transpose),
        velocity: velocity * (1 + 0.32 * (m[3]!.split('!').length - 1) - 0.34 * (m[3]!.split('?').length - 1)),
      });
      beat += steps * step;
    }
    for (const n of found) this.note(n.at, n.notes, n.steps * step * hold, n.velocity);
    return beat;
  }

  /** A rhythm: `hits(0, 'x..xo.X.')`, one letter for each `step`: x a stroke, X a loud one, o a soft one, anything else a rest; spaces are ignored. */
  hits(at: number, pattern: string, { step = 0.5, velocity = 0.7, note = 'C4' }: { step?: number; velocity?: number; note?: string | number } = {}): number {
    const letters = [...pattern.replace(/[\s|]/g, '')];
    letters.forEach((c, i) => { if (c === 'x' || c === 'X' || c === 'o') this.note(at + i * step, note, step, velocity * (c === 'X' ? 1.35 : c === 'o' ? 0.55 : 1)); });
    return at + letters.length * step;
  }

  /** Its level over time, as [beat, level] points joined by straight lines. */
  volume(list: [beat: number, level: number][]): this { this.data.volume.push(...points(list, 'volume()').map(([b, v]): [number, number] => [tidy(this.when(b)), v])); this.data.volume.sort((a, b) => a[0] - b[0]); return this; }
  /** Its place over time, as [beat, -1 left to 1 right] points. */
  move(list: [beat: number, pan: number][]): this { this.data.sway.push(...points(list, 'move()').map(([b, v]): [number, number] => [tidy(this.when(b)), v])); this.data.sway.sort((a, b) => a[0] - b[0]); return this; }
}

export class Composer {
  readonly tracks: ScoreTrack[] = [];
  private frame: Frame;
  private state: number;
  constructor(options: { tempo: number; beats: number; swing: number; seed: number }) {
    this.frame = Composer.framed(0, options.tempo, options.beats, options.swing);
    this.state = options.seed;
  }
  private static framed(origin: number, tempo: number, beats: number, swing: number): Frame {
    if (!(tempo >= 10 && tempo <= 600)) throw new Error(`A tempo of ${tempo} beats a minute cannot be played (10 to 600).`);
    return { origin, beat: 60 / tempo, beats, swing: clamp(swing, 0, 0.6) };
  }

  /** Adds a player: `track('piano', { felt: 0.7, gain: 0.8, room: 0.3 })`, `track({ src: 'audio/hit.wav' })` for a recording, or `track({ effect: 'riser' })`. */
  track(instrument: InstrumentName | Sample | Effect, options: Mix & Record<string, unknown> = {}): Track {
    const own = typeof instrument === 'string' ? INSTRUMENTS[instrument] : null;
    if (typeof instrument === 'object' && 'effect' in instrument && !EFFECTS[instrument.effect]) throw new Error(`There is no sound effect "${instrument.effect}". Use ${Object.keys(EFFECTS).join(', ')}.`);
    if (typeof instrument === 'string' && !own) throw new Error(`There is no instrument "${instrument}". Use ${Object.keys(INSTRUMENTS).join(', ')}, or { src: 'audio/file.wav' }.`);
    const settings: Settings = own ? { ...own.settings } : {};
    for (const [key, value] of Object.entries(options)) {
      if (MIX.includes(key) || value === undefined) continue;
      if (!(key in settings)) throw new Error(`"${key}" is not a setting of ${typeof instrument === 'string' ? instrument : 'this track'}. ${own ? `Its settings: ${Object.keys(own.settings).join(', ')}; f` : 'F'}or the mix: ${MIX.join(', ')}.`);
      settings[key] = value as number | string;
    }
    const { gain = 1, pan = 0, room = 0.2, echo, low = 0, high = 0, drive = 0, duck, human = 0.3, width = 1 } = options;
    for (const [key, value] of Object.entries({ gain, pan, room, low, high, drive, human, width, ...(echo ? { 'echo.time': echo.time, 'echo.feedback': echo.feedback ?? 0, 'echo.level': echo.level ?? 0 } : {}), ...(typeof duck === 'object' ? { 'duck.depth': duck.depth ?? 0, 'duck.release': duck.release ?? 0 } : {}) })) finite(value, `"${key}" of the track`);
    let name = options.name ?? (typeof instrument === 'string' ? instrument : 'effect' in instrument ? instrument.effect : instrument.src.split('/').pop()!);
    // Two pianos are "piano" and "piano 2".
    for (let n = 2, first = name; this.tracks.some((t) => t.name === name); n++) name = `${first} ${n}`;
    const data: ScoreTrack = {
      name, instrument: typeof instrument === 'string' ? instrument : 'effect' in instrument ? 'effect' : 'sample', settings,
      ...(typeof instrument === 'string' ? {} : 'effect' in instrument ? { effect: instrument.effect } : { sample: { src: instrument.src, pitch: instrument.pitch === undefined ? null : pitch(instrument.pitch) } }),
      notes: [], gain, pan: clamp(pan, -1, 1), room: clamp(room, 0, 1), human: clamp(human, 0, 1), width: clamp(width, 0, 2), drive: clamp(drive, 0, 1), low, high,
      echo: echo ? { seconds: tidy(echo.time * this.frame.beat), feedback: clamp(echo.feedback ?? 0.4, 0, 0.9), level: echo.level ?? 0.35 } : null,
      duck: duck ? { depth: 0.6, release: 0.25, ...(typeof duck === 'string' ? { by: duck } : duck) } : null,
      volume: [], sway: [],
    };
    this.tracks.push(data);
    return new Track(data, () => this.frame);
  }

  /** The beat on which a bar begins (the first bar is 0). */
  bar(n: number) { return n * this.frame.beats; }
  /** The beat at a moment of the video, for notes that must fall on something seen. */
  at(seconds: number) { return (seconds - this.frame.origin) / this.frame.beat; }

  /** Another section: inside it, beats count from `at` (seconds), in a tempo and metre of its own. */
  part({ at, tempo, beats, swing }: { at: number; tempo?: number; beats?: number; swing?: number }, write: () => void) {
    const before = this.frame;
    this.frame = Composer.framed(at, tempo ?? 60 / before.beat, beats ?? before.beats, swing ?? before.swing);
    try { write(); } finally { this.frame = before; }
  }

  /** A number from 0 to 1, the same in every render. */
  random(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}
export function score({ tempo, beats = 4, swing = 0, seed = 1, room = {} }: {
  /** Beats a minute. */
  tempo: number;
  /** Beats in a bar. */
  beats?: number;
  /** 0 straight, 0.33 a shuffle. */
  swing?: number;
  /** Shapes the small unevenness of the playing, and `random()`. */
  seed?: number;
  /** The room all tracks stand in; how much of it each has is its own `room`. */
  room?: Room;
}, write: (m: Composer) => void): Score {
  const composer = new Composer({ tempo, beats, swing, seed });
  write(composer);
  for (const [key, value] of Object.entries(room)) finite(value, `"${key}" of the room`);
  const tracks = composer.tracks.filter((t) => t.notes.length);
  for (const track of tracks) {
    track.notes.sort((a, b) => a[0] - b[0]);
    if (track.duck && !composer.tracks.some((t) => t.name === track.duck!.by)) throw new Error(`"${track.name}" steps back for a track "${track.duck.by}", but there is none with that name.`);
  }
  return {
    kind: 'score', seed, tracks,
    seconds: tidy(tracks.reduce((end, t) => t.notes.reduce((e, n) => Math.max(e, n[0] + n[1]), end), 0)),
    room: { seconds: 1.6, size: 0.6, damp: 5200, before: 0.014, ...room },
  };
}

/** When a track plays, in seconds: for pictures that move with the music. */
export function times(music: Score, track: string): number[] {
  const found = music.tracks.find((t) => t.name === track);
  if (!found) throw new Error(`The score has no track "${track}". It has ${music.tracks.map((t) => t.name).join(', ')}.`);
  return [...new Set(found.notes.map((n) => n[0]))];
}
