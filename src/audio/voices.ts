// How every instrument of kinelume/score makes one note. Each family works the way the real thing does: a plucked string is
// a wave that travels and loses its highs, a bar rings in partials of its own, a section is several players who are
// never quite together. All of it is arithmetic: there are no recordings.
import type { InstrumentName, Settings } from '../score/instruments';
import { INSTRUMENTS } from '../score/instruments';
import { Filter, RATE, TAU, filtered, hz as frequency, random, silence, wave, type Shape, type Stereo } from './dsp';

export interface Play { pitch: number; seconds: number; velocity: number; settings: Settings; seed: number; /** The pitch before, for a glide. */ from?: number }
type Voice = (p: Play & { hz: number; rng: () => number; set: (name: string) => number }) => Stereo;
const TOP = RATE * 0.42;

/** Adds a sine that dies away (`decay`: seconds to fall to 37%): what everything struck or plucked is made of. */
export function ring(out: Float32Array, hz: number, level: number, decay: number, { at = 0, phase = 0 } = {}) {
  if (hz >= TOP || hz <= 0 || !level) return;
  const w = (TAU * hz) / RATE, r = Math.exp(-1 / (decay * RATE)), c = 2 * r * Math.cos(w), d = r * r;
  let y1 = (level * Math.sin(phase - w)) / r, y2 = (level * Math.sin(phase - 2 * w)) / d;
  const end = Math.min(out.length, at + Math.ceil(decay * 8 * RATE));
  for (let i = at; i < end; i++) { const y = c * y1 - d * y2; y2 = y1; y1 = y; out[i]! += y; }
}

/** A burst of noise through a filter: hammers, breath, sticks. */
export function burst(out: Float32Array, rng: () => number, level: number, decay: number, { kind = 'low', cutoff = 2000, q = 0.7, at = 0, attack = 0 }: { kind?: 'low' | 'band' | 'high'; cutoff?: number; q?: number; at?: number; attack?: number } = {}) {
  const filter = new Filter(cutoff, q), end = Math.min(out.length, at + Math.ceil(decay * 8 * RATE)), fall = Math.exp(-1 / (decay * RATE));
  let v = level;
  for (let i = at; i < end; i++) { filter.run(rng() * 2 - 1); out[i]! += filter[kind] * v * (attack ? Math.min(1, (i - at) / (attack * RATE)) : 1); v *= fall; }
}

const room = (seconds: number) => Math.round(Math.min(seconds, 30) * RATE);
/** Stops a sound at the end of its note, with a fall of `release` seconds; and never with a click at the end of the buffer. */
function damped(sound: Stereo, seconds: number, release: number): Stereo {
  const from = Math.round(seconds * RATE), length = sound[0].length, tail = Math.min(length, Math.round(0.02 * RATE));
  for (const channel of sound) {
    if (release > 0) { const fall = Math.exp(-1 / (release * RATE)); let v = 1; for (let i = from; i < length; i++) { v *= fall; channel[i]! *= v; } }
    for (let i = 0; i < tail; i++) channel[length - 1 - i]! *= i / tail;
  }
  return sound;
}
/** Attack, decay to a level, hold, release. */
const envelope = (attack: number, decay: number, sustain: number, release: number, seconds: number) => (t: number) => {
  const held = Math.min(t, seconds), rise = attack > 0 ? Math.min(1, held / attack) : 1;
  const level = rise < 1 ? rise * rise * (3 - 2 * rise) : sustain + (1 - sustain) * Math.exp(-(held - attack) / Math.max(decay, 1e-3));
  return t > seconds ? level * Math.exp(-(t - seconds) / Math.max(release * 0.4, 1e-3)) : level;
};
const spread = (k: number, n: number) => (n < 2 ? 0 : (k / (n - 1)) * 2 - 1);
const sides = (pan: number): [number, number] => [Math.cos(((pan + 1) * Math.PI) / 4), Math.sin(((pan + 1) * Math.PI) / 4)];

const piano: Voice = ({ hz, pitch, seconds, velocity, rng, set }) => {
  const felt = set('felt'), bright = set('bright'), out = silence(room(Math.min(seconds + set('damp') * 6, 9)));
  const stiff = 0.00022 * 2 ** ((pitch - 57) / 9), cut = (700 + 6200 * velocity ** 1.4 * (0.5 + bright)) * (1 - 0.72 * felt), long = 3.4 * 2 ** (-(pitch - 52) / 17);
  for (let k = 1; k <= 34; k++) {
    const f = k * hz * Math.sqrt(1 + stiff * k * k);
    if (f > 15000) break;
    const level = (Math.abs(Math.sin(k * Math.PI * 0.121)) / k ** (0.75 + felt * 0.5)) * Math.exp(-f / cut);
    if (level < 2e-4) continue;
    const fall = long / (1 + 0.22 * (k - 1));
    // Two strings a hair apart: they agree at first, then drift and ring on.
    for (const side of [0, 1] as const) {
      const apart = 1 + (side ? 1 : -1) * (0.00018 + rng() * 0.00016);
      ring(out[side], f * apart, level * 0.5, fall, { phase: rng() * 0.4 });
      ring(out[1 - side as 0 | 1], f * apart, level * 0.2, fall * 0.9, { phase: rng() * 0.4 });
      ring(out[side], f / apart, level * 0.13, fall * 2.4);
    }
  }
  for (const channel of out) {
    burst(channel, rng, 0.05 * (1 - 0.4 * felt) * (0.4 + velocity), 0.006 + 0.008 * felt, { cutoff: 900 + 2600 * velocity * (1 - felt) });
    ring(channel, 92 + rng() * 14, 0.05 + 0.03 * felt, 0.035);
    const soft = Math.round((0.0012 + 0.006 * felt) * RATE);
    for (let i = 0; i < soft; i++) channel[i]! *= i / soft;
  }
  return damped(out, seconds, set('damp') * (pitch > 88 ? 5 : 1));
};

const BODY: [hz: number, level: number, q: number][] = [[104, 0.9, 5], [205, 1, 7], [285, 0.5, 9], [410, 0.6, 9], [620, 0.35, 8]];
const string: Voice = ({ hz, seconds, velocity, rng, set }) => {
  const damp = set('damp'), long = set('decay') * Math.min(2.2, (220 / hz) ** 0.45), out = silence(room(Math.min(seconds + damp * 5, long * 1.05)));
  const soft = 0.12 + 0.55 * (1 - set('bright')) * (1.15 - 0.5 * velocity);
  for (const side of [0, 1] as const) {
    const channel = out[side], period = RATE / (hz * (side ? 1.0004 : 0.9996)), whole = Math.max(2, Math.floor(period - soft - 0.1)), part = period - soft - whole, all = (1 - part) / (1 + part);
    const line = new Float32Array(whole), pluck = new Filter((500 + 7500 * set('bright')) * (0.45 + velocity * 0.9), 0.6);
    let mean = 0;
    for (let n = 0; n < 2; n++) for (let i = 0; i < whole; i++) { const x = pluck.run(rng() * 2 - 1); if (n) { line[i] = x; mean += x / whole; } }
    // Plucked at a point, a string lacks the partials that have a node there.
    const point = Math.max(1, Math.round(whole * set('pick'))), raw = line.slice();
    let loud = 0;
    for (let i = 0; i < whole; i++) { line[i] = raw[i]! - mean - (raw[(i + whole - point) % whole]! - mean) * 0.9; loud += line[i]! ** 2; }
    loud = Math.sqrt(loud / whole) || 1;
    const loss = 10 ** (-3 / (hz * long));
    let at = 0, x1 = 0, a1 = 0, b1 = 0;
    for (let i = 0; i < channel.length; i++) {
      const x = line[at]!, y = (1 - soft) * x + soft * x1;
      x1 = x;
      const z = all * (y - b1) + a1; a1 = y; b1 = z;
      line[at] = z * loss;
      if (++at >= whole) at = 0;
      channel[i] = (x / loud) * 0.3;
    }
    const body = set('body');
    if (body) {
      const resonators = BODY.map(([f, level, q]) => ({ filter: new Filter(f * (side ? 1.03 : 0.98), q), level: level * body * 0.55 }));
      for (let i = 0; i < channel.length; i++) { const x = channel[i]!; let y = x * (1 - 0.3 * body); for (const r of resonators) { r.filter.run(x); y += r.filter.band * r.level; } channel[i] = y; }
    }
    const rise = Math.round(0.0006 * RATE);
    for (let i = 0; i < rise; i++) channel[i]! *= i / rise;
  }
  return damped(out, seconds, damp);
};

/** Partials of struck things: [ratio, level, share of the decay], and the knock of the stick. */
const PARTIALS: Partial<Record<InstrumentName, { list: [number, number, number][]; knock: number; beat?: number; knee?: number }>> = {
  marimba: { list: [[1, 1, 1], [3.93, 0.2, 0.22], [9.4, 0.07, 0.08], [16.1, 0.02, 0.04]], knock: 0.13 },
  vibraphone: { list: [[1, 1, 1], [3.99, 0.17, 0.34], [10.4, 0.05, 0.12]], knock: 0.05 },
  xylophone: { list: [[1, 1, 1], [3.01, 0.42, 0.55], [6.1, 0.2, 0.3], [10.3, 0.08, 0.2]], knock: 0.22 },
  glockenspiel: { list: [[1, 1, 1], [2.756, 0.34, 0.5], [5.404, 0.18, 0.24], [8.933, 0.07, 0.12]], knock: 0.05, beat: 0.0004 },
  celesta: { list: [[1, 1, 1], [2.02, 0.14, 0.6], [4.01, 0.12, 0.3], [6.9, 0.03, 0.12]], knock: 0.05 },
  musicbox: { list: [[1, 1, 1], [2.0, 0.1, 0.7], [6.27, 0.3, 0.25], [17.5, 0.05, 0.07]], knock: 0.1, beat: 0.0003 },
  kalimba: { list: [[1, 1, 1], [2.02, 0.08, 0.5], [5.95, 0.22, 0.14], [11.6, 0.08, 0.06]], knock: 0.14 },
  bell: { list: [[0.5, 0.55, 1.6], [1, 1, 1], [1.183, 0.5, 0.8], [1.506, 0.32, 0.6], [2, 0.62, 0.66], [2.514, 0.22, 0.4], [2.662, 0.18, 0.36], [3.011, 0.25, 0.32], [4.166, 0.14, 0.22], [5.433, 0.08, 0.14], [6.796, 0.05, 0.1]], knock: 0.05, beat: 0.0009 },
  chimes: { list: [[0.5, 0.16, 1.1], [1, 1, 1], [1.5, 0.35, 0.8], [2, 0.7, 0.75], [2.99, 0.36, 0.5], [4.2, 0.22, 0.34], [5.43, 0.1, 0.22]], knock: 0.08, beat: 0.0006 },
  bowl: { list: [[1, 1, 1], [2.71, 0.5, 0.7], [5.15, 0.22, 0.42], [8.2, 0.08, 0.24]], knock: 0.01, beat: 0.0022 },
  glass: { list: [[1, 1, 1], [2.32, 0.32, 0.6], [4.25, 0.2, 0.36], [6.63, 0.1, 0.22]], knock: 0.04, beat: 0.0012 },
  steelpan: { list: [[1, 1, 1], [2, 0.62, 0.8], [3.01, 0.26, 0.5], [4.04, 0.16, 0.36], [5.1, 0.06, 0.2]], knock: 0.08, beat: 0.0014, knee: 0.012 },
  timpani: { list: [[1, 1, 1], [1.5, 0.62, 0.72], [1.98, 0.42, 0.52], [2.44, 0.24, 0.4], [0.62, 0.3, 0.12]], knock: 0.2, beat: 0.0005 },
};
const struck: Voice = ({ hz, pitch, seconds, velocity, rng, set, settings }) => {
  const { list, knock, beat = 0, knee = 0 } = PARTIALS[settings.is as InstrumentName]!;
  const hard = set('hard'), long = set('decay') * 2 ** (-(pitch - 72) / 26), damp = set('damp'), out = silence(room(Math.min(damp ? seconds + damp * 6 : 12, long * 6 * Math.max(...list.map((p) => p[2])))));
  list.forEach(([ratio, level, share], k) => {
    const f = ratio * hz, tilt = k ? (0.35 + 0.9 * hard) * (0.4 + 0.8 * velocity) : 1, fall = long * share;
    for (const side of [0, 1] as const) {
      const place = 1 + 0.12 * Math.sin(k * 2.4 + side * 2.1), off = beat ? 1 + (side ? beat : -beat) * (0.7 + rng() * 0.6) : 1;
      ring(out[side], f * off, 0.5 * level * tilt * place, fall, { phase: 0 });
      if (beat) ring(out[side], f / off, 0.24 * level * tilt, fall * 1.1);
    }
  });
  for (const channel of out) burst(channel, rng, knock * (0.3 + hard) * (0.4 + velocity), 0.004 + 0.006 * (1 - hard), { cutoff: 700 + 5200 * hard * velocity, kind: 'low' });
  const tremolo = set('tremolo'), soft = Math.round((0.0005 + 0.004 * (1 - hard) + knee) * RATE);
  for (const side of [0, 1] as const) {
    const channel = out[side];
    for (let i = 0; i < soft && i < channel.length; i++) channel[i]! *= i / soft;
    if (tremolo) for (let i = 0; i < channel.length; i++) channel[i]! *= 1 - tremolo * (0.5 - 0.5 * Math.cos((TAU * 4.6 * i) / RATE + side * 0.8));
  }
  return damped(out, seconds, damp);
};

/** Several players of one line: each with a pitch, a vibrato and a loudness that wander on their own. */
function ensemble(length: number, players: number, rng: () => number, { hz, cents, vibrato, rate, shape, width }: { hz: number; cents: number; vibrato: number; rate: number; shape: (phase: number, step: number) => number; width: number }): Stereo {
  const out = silence(length);
  for (let n = 0; n < players; n++) {
    const base = hz * 2 ** ((players > 1 ? spread(n, players) * cents + (rng() - 0.5) * cents * 0.7 : 0) / 1200), [l, r] = sides(players > 1 ? spread((n * 2) % players + (n * 2 >= players && players % 2 === 0 ? 1 : 0), players) * width : 0);
    const speed = rate * (0.9 + rng() * 0.2), turn = rng() * TAU, late = 0.12 + rng() * 0.25, drift = 0.17 + rng() * 0.3, tide = rng() * TAU, share = 1 / Math.sqrt(players);
    let phase = rng(), step = base / RATE, level = 1;
    for (let i = 0; i < length; i++) {
      if ((i & 15) === 0) {
        const t = i / RATE, grow = Math.min(1, Math.max(0, (t - late) / 0.5));
        step = (base * (1 + (vibrato * grow * 0.0075 * Math.sin(TAU * speed * t + turn)) + 0.0011 * Math.sin(TAU * drift * t + tide))) / RATE;
        level = share * (1 + 0.1 * Math.sin(TAU * drift * 1.7 * t + turn));
      }
      phase += step; if (phase >= 1) phase -= 1;
      const v = shape(phase, step) * level;
      out[0][i]! += v * l; out[1][i]! += v * r;
    }
  }
  return out;
}

/** Turns a raw wave into an instrument: a filter that opens with the loudness, and the resonances of a body. */
function shaped(out: Stereo, body: [number, number, number][], level: (t: number) => number, cutoff: (level: number) => number, dry: number) {
  for (const channel of out) {
    const open = new Filter(), peaks = body.map(([f, gain, q]) => ({ filter: new Filter(f, q), gain }));
    let now = 0;
    for (let i = 0; i < channel.length; i++) {
      if ((i & 15) === 0) { now = level(i / RATE); open.set(cutoff(now), 0.62); }
      const x = channel[i]!;
      let y = x * dry;
      for (const p of peaks) { p.filter.run(x); y += p.filter.band * p.gain; }
      channel[i] = open.run(y) * now;
    }
  }
  return out;
}

const bowed: Voice = ({ hz, seconds, velocity, rng, set }) => {
  const release = set('release'), attack = Math.min(set('attack'), seconds * 0.6), out = ensemble(room(seconds + release * 2.6), Math.round(set('players')), rng, { hz, cents: 11, vibrato: set('vibrato'), rate: 5.4, width: 0.75, shape: (p, s) => wave('saw', p, s) });
  // The bow scrapes a little.
  for (const channel of out) burst(channel, rng, 0.35, Math.max(0.05, attack * 0.6), { kind: 'band', cutoff: Math.min(6000, hz * 4.2), q: 1.2, attack: 0.01 });
  const env = envelope(attack, 1.6, 0.82, release, seconds), shake = set('tremolo');
  const level = (t: number) => env(t) * (shake ? 1 - shake * (0.5 + 0.5 * Math.sin(TAU * 11.5 * t + Math.sin(t * 7))) : 1);
  const big = hz < 180 ? 0.6 : 1;
  shaped(out, [[285 * big, 0.5, 2.2], [510 * big, 0.45, 2.6], [1150 * big, 0.5, 2], [2700, 0.3, 1.6]], level, (l) => 350 + hz * 1.6 + (1200 + 6200 * set('bright')) * l * (0.35 + velocity), 0.42);
  for (const channel of out) { filtered(channel, 'high', hz * 0.72, 0.6); for (let i = 0; i < channel.length; i++) channel[i]! *= 0.34; }
  return damped(out, seconds + release * 2.4, 0.05);
};

const VOWELS: Record<string, [number, number, number][]> = {
  ah: [[760, 1, 7], [1180, 0.55, 9], [2750, 0.2, 12], [3500, 0.12, 12]], oh: [[480, 1, 7], [830, 0.5, 8], [2650, 0.12, 12], [3300, 0.07, 12]],
  oo: [[330, 1, 6], [690, 0.28, 8], [2500, 0.05, 12]], eh: [[560, 1, 7], [1750, 0.42, 10], [2550, 0.26, 12], [3500, 0.12, 12]],
};
const choir: Voice = ({ hz, seconds, velocity, rng, set, settings }) => {
  const release = set('release'), attack = Math.min(set('attack'), seconds * 0.7), vowel = VOWELS[String(settings.vowel)] ?? VOWELS.ah!;
  const out = ensemble(room(seconds + release * 2.6), Math.round(set('voices')), rng, { hz, cents: 14, vibrato: set('vibrato') * 1.3, rate: 5.1, width: 0.85, shape: (p, s) => wave('saw', p, s) });
  const big = hz > 420 ? 1.14 : hz < 160 ? 0.88 : 1, breath = set('breath');
  if (breath) for (const channel of out) for (let i = 0; i < channel.length; i++) channel[i]! += (rng() * 2 - 1) * breath * 0.35;
  shaped(out, vowel.map(([f, g, q]) => [Math.max(f * big, hz * (f < 800 ? 1.02 : 1)), g, q]), envelope(attack, 2, 0.85, release, seconds), (l) => 700 + hz + 5200 * l * (0.3 + 0.7 * velocity), 0.05);
  return damped(out, seconds + release * 2.4, 0.05);
};

const brass: Voice = ({ hz, seconds, velocity, rng, set }) => {
  const release = set('release'), attack = Math.min(set('attack'), seconds * 0.5), players = Math.round(set('players'));
  const out = ensemble(room(seconds + release * 3), players, rng, { hz, cents: 6, vibrato: 0.22, rate: 4.8, width: 0.5, shape: (p, s) => wave('saw', p, s) });
  const env = envelope(attack, 0.5, 0.78, release, seconds);
  shaped(out, [[Math.max(420, hz * 1.5), 0.4, 1.4], [1250, 0.25, 1.8]], env, (l) => hz * 1.1 + (hz * 7 + 2600) * (0.25 + set('bright')) * (l * (0.25 + velocity)) ** 1.6, 0.6);
  for (const channel of out) { filtered(channel, 'high', hz * 0.6, 0.7); for (let i = 0; i < channel.length; i++) channel[i] = Math.tanh(channel[i]! * (0.9 + velocity * 0.8)) * 0.42; }
  return damped(out, seconds + release * 2.8, 0.05);
};

const flute: Voice = ({ hz, seconds, velocity, rng, set, settings }) => {
  const release = set('release'), attack = Math.min(set('attack'), seconds * 0.5), out = silence(room(seconds + release * 3)), env = envelope(attack, 1, 0.9, release, seconds), vibrato = set('vibrato'), breath = set('breath');
  const thin = settings.is === 'whistle', partials = thin ? [1, 0.42, 0.1, 0.04] : [1, 0.12 + 0.4 * velocity, 0.16 * velocity + 0.05, 0.08 * velocity, 0.03];
  const air = new Filter(hz * 1.01, 9), hiss = new Filter(Math.min(9000, hz * 3.2), 1.1), rate = 4.9 + rng() * 0.4;
  let phase = 0;
  for (let i = 0; i < out[0].length; i++) {
    const t = i / RATE, grow = Math.min(1, Math.max(0, (t - 0.25) / 0.6)) * vibrato, sway = Math.sin(TAU * rate * t), level = env(t);
    phase += (hz * (1 + 0.0035 * grow * sway - 0.022 * Math.exp(-t / 0.018))) / RATE; if (phase > 1) phase -= 1;
    let v = 0;
    for (let k = 0; k < partials.length; k++) if (hz * (k + 1) < TOP) v += partials[k]! * Math.sin(TAU * (k + 1) * phase + k);
    const n = rng() * 2 - 1; air.run(n); hiss.run(n);
    const puff = 1 + 2.2 * Math.exp(-t / 0.03), y = (v * 0.5 * (1 + 0.14 * grow * sway) + (air.band * 0.9 + hiss.band * 0.12) * breath * puff) * level * 0.5;
    out[0][i] = y; out[1][i] = y;
  }
  return damped(out, seconds + release * 2.8, 0.03);
};

const reed: Voice = ({ hz, seconds, velocity, rng, set }) => {
  const release = set('release'), musette = set('musette'), out = silence(room(seconds + release * 3)), attack = Math.min(set('attack'), seconds * 0.5), apart = musette * (2.2 + hz * 0.0032);
  for (const [detune, l, r, level] of [[0, 0.7, 0.7, 1], [apart, 0.95, 0.35, 0.8], [-apart * 0.55, 0.35, 0.95, 0.45 * Math.ceil(musette)]] as const) {
    if (!level) continue;
    let phase = rng(); const step = (hz + detune) / RATE;
    for (let i = 0; i < out[0].length; i++) { phase += step; if (phase >= 1) phase -= 1; const v = (wave('pulse', phase, step) * 0.7 + wave('saw', phase, step) * 0.3) * level * 0.5; out[0][i]! += v * l; out[1][i]! += v * r; }
  }
  const env = envelope(attack, 1.4, 0.88, release, seconds);
  shaped(out, [[620, 0.35, 1.6], [1650, 0.35, 2.2]], (t) => env(t) * (1 + 0.05 * Math.sin(TAU * 0.9 * t)), (l) => hz * 1.4 + (900 + 5200 * set('bright')) * l * (0.4 + velocity * 0.7), 0.45);
  for (const channel of out) { filtered(channel, 'high', hz * 0.7, 0.7); for (let i = 0; i < channel.length; i++) channel[i]! *= 0.6; }
  return damped(out, seconds + release * 2.8, 0.04);
};

const organ: Voice = ({ hz, seconds, rng, set }) => {
  const release = set('release'), out = silence(room(seconds + release * 4)), env = envelope(set('attack'), 1, 1, release, seconds), bright = set('bright'), spin = set('spin');
  const bars: [number, number][] = [[0.5, 0.5], [1, 0.8], [1.5, 0.35], [2, 0.5], [3, 0.4 * bright], [4, 0.35 * bright], [6, 0.18 * bright], [8, 0.16 * bright]];
  bars.forEach(([ratio, level], k) => {
    if (hz * ratio > TOP) return;
    let phase = rng();
    for (let i = 0; i < out[0].length; i++) {
      const t = i / RATE, turn = Math.sin(TAU * 1.05 * t + k * 0.4);
      phase += (hz * ratio * (1 + 0.0012 * spin * turn)) / RATE;
      const v = Math.sin(TAU * phase) * level * 0.2 * env(t);
      out[0][i]! += v * (1 + 0.35 * spin * turn); out[1][i]! += v * (1 - 0.35 * spin * turn);
    }
  });
  return damped(out, seconds + release * 3.6, 0.02);
};

const synth: Voice = ({ hz, seconds, velocity, rng, set, settings, from }) => {
  const release = set('release'), attack = Math.min(set('attack'), seconds * 0.9), voices = Math.max(1, Math.round(set('voices'))), shape = String(settings.shape) as Shape, drive = set('drive'), out = silence(room(seconds + release * 2.6));
  const glide = from !== undefined && set('glide') > 0 ? frequency(from) / hz : 1, bend = Math.max(set('glide'), 1e-4), vibrato = set('vibrato'), plain = glide === 1 && !vibrato;
  for (let n = 0; n < voices; n++) {
    const base = hz * 2 ** ((spread(n, voices) * set('spread') + (voices > 1 ? (rng() - 0.5) * 3 : 0)) / 1200), [l, r] = sides(voices > 1 ? spread((n * 2) % voices + (n * 2 >= voices && voices % 2 === 0 ? 1 : 0), voices) * 0.8 : 0), level = 1 / Math.sqrt(voices);
    let phase = voices > 1 ? rng() : 0, step = base / RATE;
    for (let i = 0; i < out[0].length; i++) {
      if (!plain && (i & 15) === 0) { const t = i / RATE; step = (base * (1 + (glide - 1) * Math.exp(-t / bend) + vibrato * 0.006 * Math.min(1, Math.max(0, (t - 0.2) / 0.4)) * Math.sin(TAU * 5.3 * t))) / RATE; }
      phase += step; if (phase >= 1) phase -= 1;
      const v = wave(shape, phase, step) * level;
      out[0][i]! += v * l; out[1][i]! += v * r;
    }
  }
  const sub = set('sub'), env = envelope(attack, set('decay') * 2, set('sustain'), release, seconds), sweep = set('sweep') * (0.4 + 0.6 * velocity), fall = set('decay'), cutoff = set('cutoff') * (0.7 + 0.5 * velocity) * (hz / 220) ** 0.35, q = Math.max(0.5, set('resonance'));
  for (const channel of out) {
    const filter = new Filter(), second = new Filter();
    let level = 0;
    for (let i = 0; i < channel.length; i++) {
      const t = i / RATE;
      if ((i & 7) === 0) { level = env(t); const f = cutoff * 2 ** (sweep * (attack > 0.2 ? Math.min(1, t / attack) * Math.exp(-Math.max(0, t - attack) / fall) : Math.exp(-t / fall))); filter.set(f, q); second.set(f * 1.15, 0.6); }
      let v = second.run(filter.run(channel[i]!)) + (sub ? Math.sin((TAU * hz * (shape === 'sine' ? 1 : 0.5) * i) / RATE) * sub : 0);
      if (drive) v = Math.tanh(v * (1 + 5 * drive)) / (1 + 1.4 * drive);
      channel[i] = v * level * 0.5;
    }
  }
  return damped(out, seconds + release * 2.4, 0.02);
};

const fm: Voice = ({ hz, seconds, velocity, set }) => {
  const release = set('release'), long = set('decay') * 2 ** (-(Math.log2(hz / 261) * 0.35)), out = silence(room(Math.min(seconds + release * 4, long * 5.5))), tine = set('tine');
  const depth = set('index') * (0.25 + 1.1 * velocity), fade = set('fade'), ratio = set('ratio');
  for (const side of [0, 1] as const) {
    const off = side ? 1.0006 : 0.9994, channel = out[side];
    const stepA = (TAU * hz * off) / RATE, stepB = stepA * ratio, dim = Math.exp(-1 / (fade * RATE)), fall = Math.exp(-1 / (long * RATE)), rise = 0.0015 * RATE;
    let index = depth, level = 0.5;
    for (let i = 0; i < channel.length; i++) {
      channel[i] = Math.sin(stepA * i + index * Math.sin(stepB * i)) * level * (i < rise ? i / rise : 1);
      index *= dim; level *= fall;
    }
    if (tine) ring(channel, hz * 14.1 > TOP ? hz * 7.05 : hz * 14.1, 0.06 * tine * (0.3 + velocity), 0.12);
  }
  return damped(out, seconds, release);
};

// ---- drums ----
type Drum = (d: { out: Stereo; rng: () => number; velocity: number; tune: number; long: number; hard: number; hz: number }) => void;
/** A skin: its tone falls as it relaxes. */
function skin(out: Stereo, from: number, to: number, bend: number, level: number, decay: number, drive = 0) {
  let phase = 0;
  for (let i = 0; i < out[0].length; i++) {
    const t = i / RATE;
    phase += (to + (from - to) * Math.exp(-t / bend)) / RATE;
    const v = Math.sin(TAU * phase) * Math.exp(-t / decay) * Math.min(1, t * 1400), y = level * (drive ? Math.tanh(v * (1 + drive * 3)) / Math.tanh(1 + drive * 3) : v);
    out[0][i]! += y; out[1][i]! += y;
  }
}
const both = (out: Stereo, make: (channel: Float32Array, side: 0 | 1) => void) => { make(out[0], 0); make(out[1], 1); };
/** Six metal plates that do not agree: cymbals and hats. */
const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];
function metal(channel: Float32Array, rng: () => number, tune: number, level: number, decay: number, cutoff: number, noise: number) {
  const phases = Float64Array.from(METAL, () => rng()), steps = Float64Array.from(METAL, (hz) => (hz * 1.9 * tune) / RATE), high = new Filter(cutoff, 0.8), band = new Filter(cutoff * 1.25, 1.1), fall = Math.exp(-1 / (RATE * decay));
  let loud = level;
  for (let i = 0; i < channel.length; i++) {
    let v = 0;
    for (let k = 0; k < 6; k++) { let p = phases[k]! + steps[k]!; if (p >= 1) p -= 1; phases[k] = p; v += p < 0.5 ? 1 : -1; }
    band.run(v / 6 + (rng() * 2 - 1) * noise); high.run(band.band);
    channel[i]! += high.high * loud; loud *= fall;
  }
}
const DRUMS: Partial<Record<InstrumentName, [seconds: number, make: Drum]>> = {
  kick: [0.9, ({ out, rng, velocity, tune, long, hard }) => { skin(out, (120 + 90 * hard) * tune, 47 * tune, 0.028, 0.95, 0.16 * long, 0.35); both(out, (c) => burst(c, rng, 0.16 * (0.3 + hard) * (0.4 + velocity), 0.004, { cutoff: 3800 })); }],
  snare: [0.6, ({ out, rng, velocity, tune, long, hard }) => { skin(out, 260 * tune, 186 * tune, 0.02, 0.42, 0.07 * long); both(out, (c) => { ring(c, 331 * tune, 0.16, 0.05 * long); burst(c, rng, 0.42 * (0.6 + velocity * 0.5), 0.085 * long, { kind: 'high', cutoff: 1500 + 900 * hard, q: 0.6 }); burst(c, rng, 0.3, 0.012, { kind: 'band', cutoff: 4200, q: 0.8 }); }); }],
  brush: [0.7, ({ out, rng, long, hard }) => both(out, (c) => { burst(c, rng, 0.34, 0.13 * long, { kind: 'band', cutoff: 3300 + 1500 * hard, q: 0.5, attack: 0.045 * long }); burst(c, rng, 0.1, 0.02, { cutoff: 900 }); })],
  clap: [0.6, ({ out, rng, tune, long }) => both(out, (c) => { for (const [at, level] of [[0, 0.6], [0.011, 0.5], [0.021, 0.7], [0.031, 1]] as const) burst(c, rng, 0.85 * level, at === 0.031 ? 0.075 * long : 0.006, { kind: 'band', cutoff: 1250 * tune, q: 1.3, at: Math.round((at + rng() * 0.002) * RATE) }); })],
  snap: [0.4, ({ out, rng, tune, long }) => both(out, (c) => { burst(c, rng, 0.2, 0.004, { kind: 'high', cutoff: 3000 }); burst(c, rng, 1.3, 0.022 * long, { kind: 'band', cutoff: 2100 * tune, q: 3.2, at: Math.round(0.006 * RATE) }); ring(c, 1700 * tune, 0.14, 0.014, { at: Math.round(0.006 * RATE) }); })],
  rim: [0.3, ({ out, rng, tune, long }) => both(out, (c) => { ring(c, 1720 * tune, 0.34, 0.016 * long); ring(c, 540 * tune, 0.3, 0.022 * long); burst(c, rng, 0.2, 0.003, { cutoff: 5000 }); })],
  hat: [0.24, ({ out, rng, tune, long, hard }) => both(out, (c) => metal(c, rng, tune, 0.55, 0.026 * long, 6600 + 1800 * hard, 0.9))],
  ride: [2.8, ({ out, rng, tune, long }) => both(out, (c, s) => { metal(c, rng, tune * (s ? 1.01 : 1), 0.18, 0.55 * long, 5200, 0.4); ring(c, 3150 * tune, 0.06, 0.4 * long); ring(c, 4870 * tune, 0.04, 0.3 * long); burst(c, rng, 0.1, 0.004, { cutoff: 7000 }); })],
  crash: [4, ({ out, rng, tune, long }) => both(out, (c, s) => { metal(c, rng, tune * (s ? 1.013 : 1), 0.34, 0.85 * long, 3300, 1.4); burst(c, rng, 0.3, 0.7 * long, { kind: 'high', cutoff: 4200, attack: 0.004 }); })],
  shaker: [0.35, ({ out, rng, tune, long, hard }) => both(out, (c) => burst(c, rng, 0.5, 0.028 * long, { kind: 'band', cutoff: 6400 * tune, q: 0.9 + hard, attack: 0.018 }))],
  tambourine: [0.6, ({ out, rng, tune, long }) => both(out, (c) => { for (const f of [4120, 5630, 7040, 8860]) ring(c, f * tune * (1 + rng() * 0.01), 0.1, 0.07 * long, { phase: rng() * 6 }); burst(c, rng, 0.3, 0.05 * long, { kind: 'high', cutoff: 6000 }); })],
  tom: [1.2, ({ out, rng, velocity, tune, long, hz }) => { skin(out, hz * 0.62 * tune, hz * 0.42 * tune, 0.05, 0.8, 0.2 * long, 0.1); both(out, (c) => burst(c, rng, 0.2 * (0.4 + velocity), 0.012, { cutoff: 2600 })); }],
  taiko: [2.6, ({ out, rng, velocity, tune, long, hard }) => { skin(out, 112 * tune, 58 * tune, 0.045, 0.95, 0.42 * long, 0.25); skin(out, 190 * tune, 121 * tune, 0.03, 0.3, 0.16 * long); both(out, (c, s) => { ring(c, 158 * tune * (s ? 1.01 : 1), 0.2, 0.2 * long); burst(c, rng, 0.5 * (0.35 + velocity * 0.8), 0.014 + 0.01 * hard, { cutoff: 1100 + 2600 * hard }); burst(c, rng, 0.12, 0.12 * long, { cutoff: 420 }); }); }],
  frame: [1.4, ({ out, rng, velocity, tune, long }) => { skin(out, 148 * tune, 92 * tune, 0.03, 0.62, 0.17 * long); both(out, (c, s) => { ring(c, 214 * tune * (s ? 1.012 : 1), 0.18, 0.09 * long); ring(c, 343 * tune, 0.09, 0.06 * long); burst(c, rng, 0.26 * (0.4 + velocity), 0.01, { cutoff: 1900 }); }); }],
  conga: [0.9, ({ out, rng, velocity, tune, long, hz }) => { skin(out, hz * 0.9 * tune, hz * 0.8 * tune, 0.02, 0.6, 0.11 * long); both(out, (c) => { ring(c, hz * 1.9 * tune, 0.14, 0.04 * long); burst(c, rng, 0.24 * (0.4 + velocity), 0.006, { cutoff: 3000 }); }); }],
  clave: [0.3, ({ out, tune, long }) => both(out, (c) => { ring(c, 2480 * tune, 0.5, 0.03 * long); ring(c, 2480 * 1.52 * tune, 0.1, 0.014 * long); })],
  block: [0.4, ({ out, rng, tune, long, hz }) => both(out, (c) => { ring(c, hz * 3 * tune, 0.5, 0.03 * long); ring(c, hz * 4.7 * tune, 0.18, 0.018 * long); burst(c, rng, 0.12, 0.003, { cutoff: 4000 }); })],
  cowbell: [0.8, ({ out, tune, long }) => both(out, (c) => { const line = new Float32Array(c.length); let a = 0, b = 0; for (let i = 0; i < c.length; i++) { a += (562 * tune) / RATE; b += (845 * tune) / RATE; line[i] = ((a % 1 < 0.5 ? 1 : -1) + (b % 1 < 0.5 ? 1 : -1)) * 0.3 * (Math.exp(-i / RATE / 0.02) * 0.7 + Math.exp(-i / RATE / (0.11 * long)) * 0.5); } filtered(line, 'band', 1500 * tune, 0.9); for (let i = 0; i < c.length; i++) c[i]! += line[i]!; })],
  triangle: [3.5, ({ out, tune, long }) => both(out, (c, s) => { for (const [f, l, d] of [[1240, 0.05, 0.9], [3410, 0.2, 0.9], [4870, 0.16, 0.7], [6980, 0.14, 0.5], [9320, 0.08, 0.3]] as const) ring(c, f * tune * (s ? 1.0008 : 1), l, d * long, { phase: f % 6 }); })],
};
const drum: Voice = ({ hz, velocity, rng, set, settings }) => {
  const [seconds, make] = DRUMS[settings.is as InstrumentName]!, long = Math.max(0.1, set('length')), out = silence(room(seconds * Math.max(0.5, long)));
  make({ out, rng, velocity, tune: 2 ** (set('tune') / 12), long, hard: set('hard'), hz });
  return damped(out, out[0].length / RATE, 0);
};

const FAMILIES: Record<string, Voice> = { piano, string, struck, bowed, choir, brass, flute, reed, organ, synth, fm, drum };

/** One note of an instrument at full level; its loudness is applied by the caller, but `velocity` already shapes its tone. */
export function voice(instrument: InstrumentName, play: Play): Stereo {
  const settings = { ...INSTRUMENTS[instrument].settings, ...play.settings, is: instrument };
  const set = (name: string) => Number((settings as Settings)[name] ?? 0);
  return FAMILIES[INSTRUMENTS[instrument].family]!({ ...play, settings, hz: frequency(play.pitch), rng: random(play.seed * 7919 + Math.round(play.pitch * 100) + 17), set });
}
