// What can be played: the name of every instrument, how it makes its sound (audio/voices.ts), and the settings it takes
// with their defaults. This file is data only, because the pages that lay out a video check names against it.
export type Settings = Record<string, number | string>;
export interface InstrumentInfo { family: 'piano' | 'string' | 'struck' | 'bowed' | 'choir' | 'brass' | 'flute' | 'reed' | 'organ' | 'synth' | 'fm' | 'drum'; settings: Settings; about: string }

const STRING = { decay: 3, bright: 0.5, pick: 0.18, body: 0.5, damp: 0.25 };
const STRUCK = { decay: 1, hard: 0.5, tremolo: 0, damp: 0 };
const BOWED = { attack: 0.18, release: 0.35, bright: 0.5, vibrato: 0.5, tremolo: 0, players: 5 };
const SYNTH = { shape: 'saw', voices: 1, spread: 12, cutoff: 2400, resonance: 0.8, sweep: 0, decay: 0.3, sustain: 0.7, attack: 0.005, release: 0.12, sub: 0, drive: 0, glide: 0, vibrato: 0 };
const DRUM = { tune: 0, length: 1, hard: 0.5 };

const info = (family: InstrumentInfo['family'], about: string, settings: Settings): InstrumentInfo => ({ family, about, settings });
export const INSTRUMENTS = {
  piano: info('piano', 'a grand piano; `felt` 0 to 1 puts cloth between hammer and string', { felt: 0, damp: 0.14, bright: 0.5 }),
  guitar: info('string', 'nylon-string guitar', { ...STRING, decay: 2.6, bright: 0.42 }),
  steel: info('string', 'steel-string guitar', { ...STRING, decay: 4, bright: 0.72, pick: 0.12 }),
  harp: info('string', 'concert harp; rings on', { ...STRING, decay: 3.6, bright: 0.38, pick: 0.42, body: 0.3, damp: 2 }),
  lyre: info('string', 'an old, dark plucked lyre', { ...STRING, decay: 2, bright: 0.3, pick: 0.3, body: 0.9, damp: 0.9 }),
  koto: info('string', 'a bright zither', { ...STRING, decay: 2.2, bright: 0.85, pick: 0.08, body: 0.6, damp: 1.2 }),
  upright: info('string', 'plucked double bass', { ...STRING, decay: 1.8, bright: 0.24, pick: 0.25, body: 0.8, damp: 0.12 }),
  pizzicato: info('string', 'plucked orchestral strings', { ...STRING, decay: 0.5, bright: 0.4, pick: 0.35, body: 1, damp: 0.2 }),
  marimba: info('struck', 'warm wooden bars', { ...STRUCK, decay: 0.42, hard: 0.35 }),
  vibraphone: info('struck', 'metal bars with a slow motor', { ...STRUCK, decay: 1.9, hard: 0.35, tremolo: 0.35 }),
  xylophone: info('struck', 'dry, hard wooden bars', { ...STRUCK, decay: 0.16, hard: 0.8 }),
  glockenspiel: info('struck', 'small steel bars, very high', { ...STRUCK, decay: 1.1, hard: 0.7 }),
  celesta: info('struck', 'soft bells from a keyboard', { ...STRUCK, decay: 0.9, hard: 0.4 }),
  musicbox: info('struck', 'the comb of a music box', { ...STRUCK, decay: 0.8, hard: 0.9 }),
  kalimba: info('struck', 'thumb piano', { ...STRUCK, decay: 0.6, hard: 0.45 }),
  bell: info('struck', 'a cast bell, with its slow beating', { ...STRUCK, decay: 3.6, hard: 0.55 }),
  chimes: info('struck', 'tubular bells', { ...STRUCK, decay: 2.8, hard: 0.6 }),
  bowl: info('struck', 'a singing bowl', { ...STRUCK, decay: 5, hard: 0.15 }),
  glass: info('struck', 'a struck glass', { ...STRUCK, decay: 0.7, hard: 0.6 }),
  steelpan: info('struck', 'steel drum', { ...STRUCK, decay: 0.5, hard: 0.5 }),
  timpani: info('struck', 'kettledrum, tuned', { ...STRUCK, decay: 0.75, hard: 0.4 }),
  strings: info('bowed', 'a string section; cello to violin by pitch', { ...BOWED }),
  solo: info('bowed', 'one bowed string', { ...BOWED, players: 1, vibrato: 0.8, attack: 0.09, release: 0.2 }),
  fiddle: info('bowed', 'an old bowed lyre: raw, no vibrato', { ...BOWED, players: 1, vibrato: 0.08, attack: 0.05, release: 0.12, bright: 0.75 }),
  choir: info('choir', 'voices; `vowel` is "ah", "oh", "oo" or "eh"', { vowel: 'ah', attack: 0.35, release: 0.6, breath: 0.25, voices: 6, vibrato: 0.5 }),
  brass: info('brass', 'horns and trombones; louder is brighter', { attack: 0.07, release: 0.18, bright: 0.5, players: 3 }),
  horn: info('brass', 'a mellow French horn', { attack: 0.1, release: 0.25, bright: 0.22, players: 2 }),
  flute: info('flute', 'flute', { attack: 0.06, release: 0.12, breath: 0.35, vibrato: 0.5 }),
  whistle: info('flute', 'tin whistle: thin, high, quick', { attack: 0.02, release: 0.06, breath: 0.2, vibrato: 0.3 }),
  accordion: info('reed', 'two reeds that beat against each other', { attack: 0.05, release: 0.09, musette: 0.5, bright: 0.5 }),
  harmonium: info('reed', 'a pumped reed organ', { attack: 0.16, release: 0.25, musette: 0.15, bright: 0.3 }),
  organ: info('organ', 'drawbar organ', { attack: 0.01, release: 0.07, bright: 0.5, spin: 0.4 }),
  synth: info('synth', 'a synthesiser: `shape` is sine, triangle, saw, square or pulse', { ...SYNTH }),
  bass: info('synth', 'round synthesiser bass', { ...SYNTH, shape: 'saw', cutoff: 420, sweep: 1.6, decay: 0.16, sustain: 0.55, sub: 0.6, release: 0.06 }),
  sub: info('synth', 'a sine far down', { ...SYNTH, shape: 'sine', cutoff: 900, attack: 0.012, sustain: 1, release: 0.08, drive: 0.25 }),
  acid: info('synth', 'a squelching bass line', { ...SYNTH, shape: 'saw', cutoff: 320, resonance: 7, sweep: 3, decay: 0.14, sustain: 0.2, drive: 0.6, release: 0.03 }),
  lead: info('synth', 'a singing synthesiser', { ...SYNTH, shape: 'pulse', voices: 2, spread: 7, cutoff: 3200, sweep: 0.6, vibrato: 0.35, glide: 0.03, release: 0.16 }),
  pad: info('synth', 'a wide, slow chord sound', { ...SYNTH, voices: 5, spread: 16, cutoff: 1300, sweep: 0.5, decay: 2.5, sustain: 0.85, attack: 0.7, release: 1.1 }),
  epiano: info('fm', 'electric piano', { ratio: 1, index: 1.5, fade: 0.5, decay: 1.6, tine: 0.35, release: 0.12, attack: 0.002 }),
  fmbell: info('fm', 'a glassy synthetic bell', { ratio: 3.5, index: 2.2, fade: 0.8, decay: 1.5, tine: 0, release: 1.5, attack: 0.002 }),
  kick: info('drum', 'bass drum', { ...DRUM }),
  snare: info('drum', 'snare drum', { ...DRUM }),
  brush: info('drum', 'snare drum stroked with a brush', { ...DRUM }),
  clap: info('drum', 'hand claps', { ...DRUM }),
  snap: info('drum', 'a finger snap', { ...DRUM }),
  rim: info('drum', 'a stick on the rim', { ...DRUM }),
  hat: info('drum', 'closed hi-hat; `length` 6 opens it', { ...DRUM }),
  ride: info('drum', 'ride cymbal', { ...DRUM }),
  crash: info('drum', 'crash cymbal', { ...DRUM }),
  shaker: info('drum', 'shaker', { ...DRUM }),
  tambourine: info('drum', 'tambourine', { ...DRUM }),
  tom: info('drum', 'tom, tuned by its note', { ...DRUM }),
  taiko: info('drum', 'a huge skin drum', { ...DRUM }),
  frame: info('drum', 'frame drum, played by hand', { ...DRUM }),
  conga: info('drum', 'conga, tuned by its note', { ...DRUM }),
  clave: info('drum', 'two sticks of hard wood', { ...DRUM }),
  block: info('drum', 'wood block, tuned by its note', { ...DRUM }),
  cowbell: info('drum', 'cowbell', { ...DRUM }),
  triangle: info('drum', 'triangle', { ...DRUM }),
} satisfies Record<string, InstrumentInfo>;
export type InstrumentName = keyof typeof INSTRUMENTS;

/** The styles KineLume writes music in by itself (styles.ts). */
export const STYLES = ['ambient', 'drive', 'cinematic', 'minimal', 'acoustic', 'lofi', 'orchestral', 'electronic'] as const;
export type StyleName = (typeof STYLES)[number];
