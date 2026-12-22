// Music for a video that has no score of its own. A style is a set of players and habits; the piece itself (harmony,
// groove, melody, which of the players take part) is written anew for every seed, so two designs never share one.
import { STYLES, type InstrumentName, type StyleName } from './instruments';
import { score, type Composer, type Mix, type Score, type Track } from './index';
import { laid } from './theory';

export type Arc = [position: number, energy: number][];

/** Where the music is quiet, where it builds and where it opens up. */
export const DEFAULT_ARC: Arc = [[0, 0.2], [0.1, 0.32], [0.26, 0.55], [0.44, 0.55], [0.5, 0.34], [0.58, 0.4], [0.62, 1], [0.9, 1], [0.96, 0.5], [1, 0.2]];
const FLAT: Record<StyleName, Arc> = { ambient: [[0, 0.3], [0.5, 0.42], [1, 0.3]], drive: [[0, 0.62], [1, 0.72]], cinematic: DEFAULT_ARC, minimal: [[0, 0.3], [0.3, 0.55], [0.6, 0.8], [0.9, 0.8], [1, 0.3]], acoustic: [[0, 0.35], [0.3, 0.6], [0.6, 0.8], [0.9, 0.8], [1, 0.3]], lofi: [[0, 0.45], [0.2, 0.65], [0.9, 0.7], [1, 0.4]], orchestral: DEFAULT_ARC, electronic: DEFAULT_ARC };
const at = (arc: Arc, p: number) => { for (let i = 0; i < arc.length; i++) { const [x1, y1] = arc[i]!; if (p <= x1) { if (!i) return y1; const [x0, y0] = arc[i - 1]!; return y0 + ((y1 - y0) * (p - x0)) / Math.max(1e-9, x1 - x0); } } return arc[arc.length - 1]?.[1] ?? 0.5; };

type Player = [InstrumentName, (Mix & Record<string, unknown>)?];
interface Band { chords: Player[]; bass: Player[]; pattern: Player[]; melody: Player[]; second: Player[]; grooves: Record<string, string>[]; room: number; swing?: number; slow?: boolean; rise: boolean }
const p = (name: InstrumentName, mix: Mix & Record<string, unknown> = {}): Player => [name, mix];

const BANDS: Record<StyleName, Band> = {
  ambient: {
    room: 3.6, rise: false, grooves: [{}],
    chords: [p('pad', { gain: 0.75, room: 0.5 }), p('strings', { gain: 0.6, attack: 1.2, release: 1.4, bright: 0.25, room: 0.6 }), p('choir', { gain: 0.55, vowel: 'oo', attack: 1, release: 1.4, room: 0.6 }), p('harmonium', { gain: 0.5, attack: 0.8, release: 1, room: 0.5 })],
    bass: [p('sub', { gain: 0.28, attack: 0.25, release: 0.5 }), p('bowl', { gain: 0.35, room: 0.5 })],
    pattern: [p('piano', { felt: 0.8, room: 0.6 }), p('harp', { room: 0.6 }), p('vibraphone', { room: 0.6 }), p('kalimba', { room: 0.6, echo: { time: 1.5, level: 0.3 } }), p('epiano', { room: 0.5, echo: { time: 1.5, level: 0.3 } })],
    melody: [p('flute', { gain: 0.6, room: 0.6 }), p('celesta', { gain: 0.7, room: 0.7 }), p('solo', { gain: 0.5, room: 0.7, attack: 0.3 })], second: [p('glass', { gain: 0.4, room: 0.8 }), p('chimes', { gain: 0.3, room: 0.8 })],
  },
  drive: {
    room: 1.3, rise: true,
    grooves: [{ kick: 'x...x...x...x...', hat: '..x...x...x...x.', clap: '....x.......x...' }, { kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.xo' }, { kick: 'x..x..x.....x.x.', clap: '....x.......x...', shaker: 'xoxoxoxoxoxoxoxo' }, { kick: 'x...x...x...x..x', rim: '...x..x....x..x.', hat: 'o.x.o.x.o.x.o.xo' }],
    chords: [p('synth', { gain: 0.5, voices: 4, cutoff: 1500, sweep: 1.4, decay: 0.2, sustain: 0.3, room: 0.3 }), p('pad', { gain: 0.6, attack: 0.1, duck: 'kick' }), p('organ', { gain: 0.45, room: 0.3 }), p('epiano', { gain: 0.6, room: 0.3 })],
    bass: [p('bass', { gain: 0.7 }), p('acid', { gain: 0.5 }), p('synth', { shape: 'square', cutoff: 500, sweep: 1.2, decay: 0.15, gain: 0.7, sub: 0.4 })],
    pattern: [p('synth', { shape: 'square', cutoff: 1900, sweep: 1.5, decay: 0.09, sustain: 0.05, gain: 0.5, echo: { time: 0.75, level: 0.4 } }), p('marimba', { gain: 0.8 }), p('steel', { gain: 0.6 }), p('fmbell', { gain: 0.4, echo: { time: 0.75, level: 0.4 } })],
    melody: [p('lead', { gain: 0.45, room: 0.35, echo: { time: 0.75, level: 0.3 } }), p('steelpan', { gain: 0.6, room: 0.3 }), p('whistle', { gain: 0.4, room: 0.4 })], second: [p('glockenspiel', { gain: 0.4, room: 0.4 }), p('strings', { gain: 0.5, bright: 0.7, attack: 0.06 })],
  },
  cinematic: {
    room: 2.4, rise: true,
    grooves: [{ taiko: 'x.....x.x.......', frame: '..x.x...o.x.x.o.', shaker: 'xoxoxoxoxoxoxoxo' }, { kick: 'x.......x.......', taiko: 'x..x..x.x..x..x.', rim: '....x.......x...' }, { taiko: 'X...o.x...x.o...', hat: 'x.x.x.x.x.x.x.x.', clap: '....x.......x...' }, { kick: 'x...x...x...x...', frame: 'x.xx.xx.x.xx.xx.', hat: '..x...x...x...x.' }],
    chords: [p('strings', { gain: 0.8, attack: 0.5, release: 0.8, room: 0.5 }), p('choir', { gain: 0.6, vowel: 'ah', attack: 0.6, room: 0.6 }), p('pad', { gain: 0.65, room: 0.4 }), p('horn', { gain: 0.6, attack: 0.3, room: 0.5 })],
    bass: [p('strings', { gain: 0.8, attack: 0.05, release: 0.15, bright: 0.4, players: 4 }), p('sub', { gain: 0.37 }), p('bass', { gain: 0.7, cutoff: 300 })],
    pattern: [p('piano', { gain: 0.8, room: 0.4 }), p('pizzicato', { gain: 0.8, room: 0.4 }), p('celesta', { gain: 0.6, room: 0.5 }), p('harp', { gain: 0.8, room: 0.5 }), p('synth', { cutoff: 900, sweep: 1.6, decay: 0.12, sustain: 0.1, gain: 0.5, room: 0.3 })],
    melody: [p('horn', { gain: 0.75, room: 0.5 }), p('strings', { gain: 0.75, bright: 0.65, attack: 0.12, room: 0.5 }), p('solo', { gain: 0.7, room: 0.6 }), p('lead', { gain: 0.4, room: 0.5 })], second: [p('glockenspiel', { gain: 0.35, room: 0.6 }), p('choir', { gain: 0.45, vowel: 'oh', room: 0.7 })],
  },
  minimal: {
    room: 1.6, rise: false, grooves: [{ block: 'x..x..x.x..x..x.' }, { shaker: 'xoxoxoxoxoxoxoxo', kick: 'x.......x.......' }, { rim: '..x..x....x..x..', kick: 'x.........x.....' }, { snap: '....x.......x...', shaker: 'o.x.o.x.o.x.o.x.' }],
    chords: [p('vibraphone', { gain: 0.7, room: 0.4 }), p('strings', { gain: 0.5, attack: 0.4, bright: 0.3, room: 0.4 }), p('epiano', { gain: 0.6, room: 0.4 })],
    bass: [p('upright', { gain: 0.9 }), p('marimba', { gain: 0.9 }), p('sub', { gain: 0.28 })],
    pattern: [p('marimba', { gain: 0.9, pan: -0.35 }), p('piano', { felt: 0.4, gain: 0.8, pan: -0.25 }), p('kalimba', { gain: 0.9, pan: -0.3 }), p('pizzicato', { gain: 0.9, pan: -0.3 })],
    melody: [p('vibraphone', { gain: 0.7, pan: 0.3, room: 0.4 }), p('flute', { gain: 0.5, room: 0.4 }), p('glockenspiel', { gain: 0.45, pan: 0.3, room: 0.4 })], second: [p('xylophone', { gain: 0.4, pan: 0.4 }), p('celesta', { gain: 0.5, pan: 0.4, room: 0.4 })],
  },
  acoustic: {
    room: 1.1, rise: false, grooves: [{ frame: 'x.....x.x.......', shaker: 'x.xox.xox.xox.xo' }, { brush: '....x.......x...', kick: 'x.......x.x.....' }, { snap: '....x.......x...', frame: 'x..o..x.x..o..x.' }, { tambourine: '....x.......x...', kick: 'x.....x.x.....x.', shaker: 'xoxoxoxoxoxoxoxo' }],
    chords: [p('accordion', { gain: 0.45, musette: 0.3, room: 0.25 }), p('harmonium', { gain: 0.45, room: 0.3 }), p('strings', { gain: 0.45, bright: 0.35, room: 0.35 }), p('piano', { gain: 0.6, felt: 0.3 })],
    bass: [p('upright', { gain: 1 })],
    pattern: [p('guitar', { gain: 0.95, pan: -0.2 }), p('steel', { gain: 0.85, pan: -0.2 }), p('harp', { gain: 0.8 }), p('piano', { gain: 0.8, felt: 0.4 })],
    melody: [p('whistle', { gain: 0.5, room: 0.35 }), p('flute', { gain: 0.6, room: 0.35 }), p('accordion', { gain: 0.5, room: 0.25 }), p('solo', { gain: 0.6, room: 0.35 })], second: [p('glockenspiel', { gain: 0.4, room: 0.3 }), p('kalimba', { gain: 0.6 })],
  },
  lofi: {
    room: 0.9, rise: false, swing: 0.28, slow: true, grooves: [{ kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' }, { kick: 'x..x......x.....', brush: '....x.......x..o', hat: 'x.xox.x.x.xox.x.' }, { kick: 'x.....x...x..x..', rim: '....x.......x...', shaker: 'x.x.x.x.x.x.x.x.' }],
    chords: [p('epiano', { gain: 0.9, room: 0.25, high: 2600 }), p('piano', { gain: 0.8, felt: 0.9, high: 2400 }), p('guitar', { gain: 0.8, high: 2800 })],
    bass: [p('upright', { gain: 1, high: 900 }), p('sub', { gain: 0.43 })],
    pattern: [p('vibraphone', { gain: 0.5, high: 3200, room: 0.4 }), p('guitar', { gain: 0.6, high: 3000 }), p('kalimba', { gain: 0.6, high: 3500, room: 0.4 })],
    melody: [p('flute', { gain: 0.4, high: 3000, room: 0.4 }), p('epiano', { gain: 0.6, high: 3600, echo: { time: 0.75, level: 0.35 } }), p('vibraphone', { gain: 0.6, high: 3600, room: 0.4 })], second: [p('musicbox', { gain: 0.35, high: 4000, room: 0.5 })],
  },
  orchestral: {
    room: 2.8, rise: true, grooves: [{ timpani: 'x.......x.....x.' }, { taiko: 'x...........x.x.', snare: 'o.ooo.ooo.ooo.oo' }, { timpani: 'x...........x...', triangle: '........x.......' }],
    chords: [p('strings', { gain: 0.9, attack: 0.25, room: 0.5 }), p('horn', { gain: 0.65, room: 0.5 })],
    bass: [p('strings', { gain: 0.9, attack: 0.12, bright: 0.35, room: 0.4 }), p('pizzicato', { gain: 1, room: 0.4 })],
    pattern: [p('pizzicato', { gain: 0.9, room: 0.4 }), p('harp', { gain: 0.9, room: 0.5 }), p('strings', { gain: 0.6, attack: 0.02, release: 0.08, bright: 0.6, room: 0.4 })],
    melody: [p('horn', { gain: 0.85, room: 0.5 }), p('flute', { gain: 0.7, room: 0.5 }), p('solo', { gain: 0.8, room: 0.6 }), p('brass', { gain: 0.7, room: 0.4 })], second: [p('celesta', { gain: 0.5, room: 0.5 }), p('glockenspiel', { gain: 0.35, room: 0.5 }), p('choir', { gain: 0.5, room: 0.6 })],
  },
  electronic: {
    room: 1.8, rise: true, grooves: [{ kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.', ride: 'x...x...x...x...' }, { kick: 'x.........x.....', snare: '....x.......x...', hat: 'x.x.xxx.x.x.x.xx' }, { kick: 'x..x....x..x....', snare: '........x.......', hat: 'xxxxxxxxxxxxxxxx' }, { kick: 'x...x...x...x...', shaker: 'xoxxxoxxxoxxxoxx', cowbell: '..x..x....x..x..' }],
    chords: [p('pad', { gain: 0.7, voices: 7, spread: 22, cutoff: 1900, attack: 0.08, duck: 'kick', room: 0.35 }), p('synth', { voices: 5, spread: 18, cutoff: 1100, sweep: 1.8, decay: 0.25, sustain: 0.35, gain: 0.55, duck: 'kick', room: 0.35 })],
    bass: [p('sub', { gain: 0.5, drive: 0.5, duck: 'kick' }), p('bass', { gain: 0.9, duck: 'kick' }), p('acid', { gain: 0.6 })],
    pattern: [p('synth', { cutoff: 1300, sweep: 2, decay: 0.1, sustain: 0.05, gain: 0.55, echo: { time: 0.75, level: 0.45 }, room: 0.35 }), p('fmbell', { gain: 0.4, echo: { time: 0.75, level: 0.4 }, room: 0.4 }), p('synth', { shape: 'triangle', cutoff: 2600, decay: 0.12, sustain: 0.1, gain: 0.6, echo: { time: 0.5, level: 0.4 } })],
    melody: [p('lead', { gain: 0.45, room: 0.4, echo: { time: 0.75, level: 0.35 } }), p('synth', { shape: 'square', voices: 2, cutoff: 2100, sustain: 0.6, glide: 0.04, vibrato: 0.4, gain: 0.45, room: 0.4 })], second: [p('choir', { gain: 0.4, vowel: 'oh', room: 0.6 }), p('glass', { gain: 0.35, room: 0.6, echo: { time: 1.5, level: 0.4 } })],
  },
};
/** What each part of a kit is worth in the mix. */
const KIT: Record<string, Mix & Record<string, unknown>> = { kick: { gain: 0.5, room: 0.04 }, snare: { gain: 0.5, room: 0.2 }, brush: { gain: 0.45, room: 0.15 }, clap: { gain: 0.5, room: 0.25 }, snap: { gain: 0.5, room: 0.3 }, rim: { gain: 0.35, room: 0.2, pan: 0.25 }, hat: { gain: 0.42, pan: 0.2, room: 0.06 }, ride: { gain: 0.2, pan: -0.25, room: 0.15 }, shaker: { gain: 0.36, pan: -0.3, room: 0.1 }, tambourine: { gain: 0.25, pan: 0.3, room: 0.2 }, taiko: { gain: 0.45, room: 0.35 }, frame: { gain: 0.42, room: 0.25, pan: -0.15 }, timpani: { gain: 0.5, room: 0.4 }, block: { gain: 0.3, pan: 0.35, room: 0.25 }, cowbell: { gain: 0.18, pan: 0.3, room: 0.15 }, triangle: { gain: 0.2, pan: 0.4, room: 0.4 } };

const HARMONY = {
  major: [[0, 4, 5, 3], [0, 5, 3, 4], [5, 3, 0, 4], [0, 3, 5, 4], [3, 4, 0, 5], [0, 2, 3, 4], [0, 3, 0, 4], [3, 0, 4, 5]],
  minor: [[0, 5, 2, 6], [0, 3, 5, 4], [0, 6, 5, 6], [5, 6, 0, 0], [0, 2, 6, 3], [0, 5, 3, 4], [0, 2, 5, 6], [3, 0, 5, 6]],
};
const MODES = { major: [[0, 2, 4, 5, 7, 9, 11], [0, 2, 4, 6, 7, 9, 11], [0, 2, 4, 5, 7, 9, 10]], minor: [[0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 9, 10]] };
/** Two bars of a melody's rhythm, in beats: [when, how long]. */
const PHRASES: [number, number][][] = [
  [[0, 1.5], [1.5, 0.5], [2, 2], [4, 1.5], [5.5, 0.5], [6, 1], [7, 1]], [[0, 3], [3, 1], [4, 2], [6, 2]], [[0.5, 0.5], [1, 1], [2, 1.5], [4.5, 0.5], [5, 1], [6, 2]],
  [[0, 1], [1, 0.5], [1.5, 1.5], [3, 1], [4, 3]], [[0, 0.75], [0.75, 0.75], [1.5, 1.5], [4, 0.75], [4.75, 0.75], [5.5, 2]], [[0, 2], [2, 2], [4, 1], [5, 1], [6, 2]],
];

export interface Wish { style: StyleName; seconds: number; tempo: number; /** MIDI note of the key. */ key: number; tone: 'soft' | 'bright' | 'deep'; seed: number; arc?: Arc }

export function compose({ style, seconds, tempo, key, tone, seed, arc = FLAT[style] }: Wish): Score {
  const band = BANDS[style], pace = band.slow && tempo > 100 ? tempo / 2 : tempo;
  return score({ tempo: pace, seed: seed & 0xffff, swing: band.swing ?? 0, room: { seconds: band.room, size: Math.min(1, 0.35 + band.room / 5) } }, (m) => {
    const any = <T,>(list: readonly T[]) => list[Math.floor(m.random() * list.length)]!;
    // Each style reads the same seed in its own way.
    for (let i = 0; i < 5 + STYLES.indexOf(style) * 3; i++) m.random();
    const mood = m.random() < (tone === 'bright' ? 0.85 : tone === 'deep' ? 0.12 : 0.5) ? 'major' : 'minor', mode = any(MODES[mood]), degrees = any(HARMONY[mood]), slower = (4 * 60) / pace < 1.9 && style !== 'drive' ? 2 : 1;
    const tonic = 12 + (((Math.round(key) % 12) + 12) % 12), step = (d: number) => tonic + 12 * Math.floor(d / 7) + mode[((d % 7) + 7) % 7]!;
    const rich = style === 'lofi' ? 5 : style === 'ambient' || style === 'minimal' ? 4 : 3;
    const tones = degrees.map((d) => Array.from({ length: rich }, (_, k) => step(d + k * 2) % 12)), chords = laid(tones, 55, 74);
    const players = (list: Player[]) => { const [name, mix] = any(list); return m.track(name, mix); };
    const chordal = players(band.chords), bass = players(band.bass), pattern = players(band.pattern), melody = players(band.melody), second = players(band.second);
    const groove = any(band.grooves), kit = Object.fromEntries(Object.keys(groove).map((name) => [name, m.track(name as InstrumentName, KIT[name])])) as Record<string, Track>;
    const riser = band.rise ? m.track({ effect: 'riser' }, { gain: 0.45, room: 0.2 }) : null, landing = band.rise ? m.track({ effect: 'boom' }, { gain: 0.6, room: 0.2 }) : null, crash = band.rise ? m.track('crash', { gain: 0.35, room: 0.4 }) : null;

    // The habits of this piece: how the pattern runs through a chord, and how the bass walks.
    const figure = any([[0, 1, 2, 1], [0, 2, 1, 3], [0, 1, 2, 3, 2, 1], [2, 1, 0, 1], [0, 2, 3, 1, 2], [3, 2, 1, 0]]), quick = any([0.5, 0.5, 0.25]), lift = any([0, 12]);
    const walk = any([[[0, 0, 1.5], [1.5, 0, 0.5], [2, 7, 1], [3, 0, 1]], [[0, 0, 0.75], [0.75, 0, 0.75], [1.5, 0, 0.5], [2.5, 12, 0.5], [3, 7, 1]], [[0, 0, 2], [2, 7, 1.5], [3.5, 12, 0.5]], [[0, 0, 0.5], [0.5, 0, 0.5], [1.5, 0, 0.5], [2, 0, 0.5], [2.5, 12, 0.5], [3.5, 7, 0.5]]] as [number, number, number][][]);
    const tune = phrase(m, any(PHRASES)), answer = phrase(m, any(PHRASES));

    const bar = 240 / pace, bars = Math.ceil(seconds / bar), energy = Array.from({ length: bars + 1 }, (_, b) => at(arc, Math.min(1, ((b + 0.5) * bar) / Math.max(seconds, 1e-6))));
    for (let b = 0; b < bars; b++) {
      const e = energy[b]!, now = Math.floor(b / slower) % 4, start = b * 4, chord = chords[now]!, base = step(degrees[now]!) % 12, low = base >= 4 ? 24 + base : 36 + base, last = b === bars - 1;
      const loud = 0.42 + 0.45 * e;
      if (b % slower === 0) chordal.note(start, chord, 4 * slower * 0.98, loud * 0.9);
      if (e >= 0.28 || style === 'ambient') { if (e < 0.5 || style === 'ambient' || last) bass.note(start, low, 3.9, loud); else for (const [when, up, long] of walk) bass.note(start + when, low + up, long * 0.92, loud + (when ? 0 : 0.12)); }
      if (e >= 0.2 && !last) for (let k = 0, n = 4 / quick; k < n; k++) {
        const share = style === 'ambient' ? 0.38 : 0.45 + 0.6 * e;
        if (m.random() > share && k) continue;
        const i = figure[k % figure.length]!;
        pattern.note(start + k * quick, chord[i % chord.length]! + 12 * Math.floor(i / chord.length) + lift, quick * 1.6, loud * (k % 4 ? 0.72 : 0.95));
      }
      if (e >= 0.42 && !last) for (const [name, line] of Object.entries(groove)) if (e >= 0.58 || !['clap', 'snare', 'ride', 'cowbell'].includes(name)) {
        kit[name]!.hits(start, b % 4 === 3 && e > 0.7 ? `${line.slice(0, 12)}${name === 'hat' || name === 'shaker' ? line.slice(12) : 'x.xx'}` : line, { step: 0.25, velocity: 0.5 + 0.35 * e, note: name === 'timpani' ? low + 12 : 'C4' });
      }
      if (e >= 0.74 && b % 2 === 0 && !last) for (const [when, long, d] of b % 4 ? answer : tune) {
        // Where the beat is heavy the tune touches the chord that sounds just then.
        const under = degrees[Math.floor((b + when / 4) / slower) % 4]!, fits = (x: number) => [0, 2, 4].includes((((x - under) % 7) + 7) % 7);
        const degree = when % 2 ? d : [d, d - 1, d + 1, d - 2, d + 2].find(fits) ?? d;
        if (start + when < bars * 4 - 1) melody.note(start + when, step(degree) + (tonic > 18 ? 48 : 60) - 12, long * 0.95, 0.5 + 0.3 * e);
      }
      if (e >= 0.88 && !last) for (const k of [0, 1.5, 3]) second.note(start + k, chord[(b + Math.round(k)) % chord.length]! + 24, 1.4, 0.45);
      // Into every big step upwards a climb, and a landing on it.
      if (energy[b + 1]! - e > 0.2 && b + 1 < bars) { riser?.note(start + 4 - Math.min(4, (1.6 * pace) / 60), 60, 4, 0.8); landing?.note(start + 4, 60, 4, 0.9); crash?.note(start + 4, 60, 4, 0.8); }
    }
    // The curve is heard as loudness too.
    const swell = Array.from({ length: Math.max(2, Math.ceil(seconds / 1.5)) }, (_, k, n = Math.max(2, Math.ceil(seconds / 1.5))): [number, number] => { const q = k / (n - 1); return [(q * seconds * pace) / 60, 0.45 + 0.55 * at(arc, q)]; });
    for (const track of [chordal, bass, pattern, melody, second, ...Object.values(kit)]) track.volume(swell);
  });
}

/** Degrees of the scale for a rhythm: a line that moves by steps and small leaps, and turns back when it has gone far. */
function phrase(m: Composer, rhythm: [number, number][]): [when: number, long: number, degree: number][] {
  let d = [7, 9, 11][Math.floor(m.random() * 3)]!;
  return rhythm.map(([when, long]) => {
    const now = d;
    d += m.random() < (d > 11 ? 0.25 : d < 8 ? 0.8 : 0.5) ? 1 + Math.floor(m.random() * 2) : -1 - Math.floor(m.random() * 2);
    return [when, long, now];
  });
}
