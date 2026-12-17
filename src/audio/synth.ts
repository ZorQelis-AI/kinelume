// Sound effects and music generated from code, so there are no samples to license.
import type { MusicStyle, SfxName, Theme } from '../shared/types';
import { RATE, TAU, hz, padded, random, reverb, type Stereo } from './dsp';
import { cinematic } from './score';

export { RATE } from './dsp';

const make = (seconds: number, sample: (t: number, p: number, i: number) => number) => {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) out[i] = sample(i / RATE, i / out.length, i);
  return out;
};

export function sfx(name: SfxName, tone: Theme['sound']['tone']): Float32Array {
  const rng = random(name.length * 7919 + name.charCodeAt(0));
  const noise = () => rng() * 2 - 1;
  const pitch = tone === 'deep' ? 0.75 : tone === 'bright' ? 1.3 : 1;
  let low = 0;
  let band = 0;
  /** State-variable filter; returns [low-pass, band-pass, high-pass]. */
  const filter = (input: number, cutoff: number, damping = 0.6): [number, number, number] => {
    const f = 2 * Math.sin((Math.PI * Math.min(cutoff, 7000)) / RATE);
    low += f * band;
    const high = input - low - damping * band;
    band += f * high;
    return [low, band, high];
  };
  switch (name) {
    case 'whoosh':
      return make(0.7, (_, p) => {
        const sweep = Math.sin(Math.PI * p);
        return filter(noise(), (250 + 3200 * sweep * sweep) * pitch, 0.5)[1] * sweep ** 2 * 0.55;
      });
    case 'impact': {
      let phase = 0;
      return make(1.4, (t) => {
        phase += (TAU * (42 + 70 * Math.exp(-t * 14)) * pitch) / RATE;
        const thump = Math.sin(phase) * Math.exp(-t * 4);
        const crack = filter(noise(), 2200 * pitch)[0] * Math.exp(-t * 28);
        return (thump * 0.85 + crack * 0.5) * Math.min(1, t * 400);
      });
    }
    case 'boom': {
      // Deeper and longer than an impact: a falling sub tone and a slow rumble.
      let phase = 0;
      return make(2.6, (t) => {
        phase += (TAU * (30 + 52 * Math.exp(-t * 6)) * pitch) / RATE;
        const sub = Math.sin(phase) * Math.exp(-t * 1.7);
        const rumble = filter(noise(), 140 * pitch, 0.9)[0] * Math.exp(-t * 2.2) * 3.2;
        const snap = filter(noise(), 3000)[0] * Math.exp(-t * 60) * 0.6;
        return (sub * 0.9 + rumble * 0.5 + snap) * Math.min(1, t * 500);
      });
    }
    case 'click':
      return make(0.05, (t) => (Math.sin(TAU * 2100 * pitch * t) * 0.5 + noise() * 0.3) * Math.exp(-t * 190));
    case 'tick':
      return make(0.03, (t) => Math.sin(TAU * 3400 * pitch * t) * 0.35 * Math.exp(-t * 320));
    case 'pop': {
      let phase = 0;
      return make(0.16, (t) => {
        phase += (TAU * (380 + 900 * (1 - Math.exp(-t * 40))) * pitch) / RATE;
        return Math.sin(phase) * Math.exp(-t * 32) * Math.min(1, t * 900) * 0.7;
      });
    }
    case 'riser': {
      let phase = 0;
      return make(1.6, (_, p) => {
        phase += (TAU * (110 + 620 * p * p) * pitch) / RATE;
        const air = filter(noise(), (300 + 5200 * p * p) * pitch, 0.4)[1];
        return (Math.sin(phase) * 0.18 + air * 0.4) * p ** 2 * Math.min(1, (1 - p) * 30);
      });
    }
    case 'swell':
      // A reversed cymbal: air that grows and is cut off exactly where the hit lands.
      return make(1.5, (_, p) => {
        const air = filter(noise(), (1800 + 5200 * p) * pitch, 0.35)[2];
        return air * p ** 2.6 * Math.min(1, (1 - p) * 60) * 0.5;
      });
    case 'shimmer': {
      const partials = [1, 1.5, 2, 2.667, 3.333].map((m, i) => ({ f: 660 * m * pitch, late: i * 0.07, wobble: 5 + rng() * 6 }));
      return make(1.8, (t) => partials.reduce((sum, { f, late, wobble }) => {
        const age = t - late;
        return age < 0 ? sum : sum + Math.sin(TAU * f * age) * Math.exp(-age * 3) * (0.75 + 0.25 * Math.sin(TAU * wobble * age)) * Math.min(1, age * 120);
      }, 0) * 0.11);
    }
    case 'sparkle': {
      // Seven glassy notes climbing a pentatonic scale, each a little quieter than the last.
      const steps = [0, 2, 4, 7, 9, 12, 14].map((s) => 1318.5 * 2 ** (s / 12) * pitch);
      return make(1.3, (t) => steps.reduce((sum, f, i) => {
        const age = t - i * 0.055;
        if (age < 0) return sum;
        const v = Math.sin(TAU * f * age) + 0.35 * Math.sin(TAU * f * 2.01 * age);
        return sum + v * Math.exp(-age * 7) * Math.min(1, age * 700) * (1 - i * 0.08);
      }, 0) * 0.075);
    }
    case 'glitch': {
      // Short stuttering slices, crushed to a few bits and a low sample rate.
      const slices = Array.from({ length: 10 }, () => ({ f: 300 + rng() * 2600, gate: rng() > 0.25, grit: rng() }));
      let held = 0;
      return make(0.42, (t, p, i) => {
        const slice = slices[Math.min(slices.length - 1, Math.floor(p * slices.length))]!;
        const inside = (p * slices.length) % 1;
        if (i % 5 === 0) {
          const raw = slice.gate ? Math.sin(TAU * slice.f * t * (1 + inside)) * 0.6 + noise() * slice.grit * 0.5 : 0;
          held = Math.round(raw * 5) / 5;
        }
        return held * (1 - inside * 0.5) * (1 - p * 0.4) * 0.5;
      });
    }
    case 'stinger': {
      // A bright major chord that blooms and rings: the end-of-film "ta-da".
      const notes = [0, 7, 12, 16, 19, 24].map((s) => 220 * pitch * 2 ** (s / 12));
      return make(3, (t) => notes.reduce((sum, f, i) => {
        const x = TAU * f * t;
        const body = Math.sin(x) + 0.5 * Math.sin(2 * x) * Math.exp(-t * 2) + 0.25 * Math.sin(3 * x) * Math.exp(-t * 3);
        return sum + body * Math.exp(-t * (1.1 + i * 0.12)) * Math.min(1, t * 300) * (i === 0 ? 1.2 : 0.7);
      }, 0) * 0.13);
    }
  }
}

/** How much of each effect goes through the room, and how wide it is. */
const ROOM: Record<SfxName, { wet: number; size: number; tail: number; widen: number; ceiling: number }> = {
  whoosh: { wet: 0.18, size: 0.5, tail: 0.8, widen: 0.011, ceiling: 0.55 },
  impact: { wet: 0.32, size: 0.8, tail: 2, widen: 0, ceiling: 0.85 },
  boom: { wet: 0.28, size: 0.85, tail: 2.4, widen: 0, ceiling: 0.9 },
  click: { wet: 0.06, size: 0.3, tail: 0.3, widen: 0.004, ceiling: 0.5 },
  tick: { wet: 0.04, size: 0.3, tail: 0.3, widen: 0.006, ceiling: 0.3 },
  pop: { wet: 0.14, size: 0.4, tail: 0.6, widen: 0.007, ceiling: 0.55 },
  riser: { wet: 0.22, size: 0.7, tail: 1.2, widen: 0.013, ceiling: 0.6 },
  swell: { wet: 0.2, size: 0.7, tail: 1.2, widen: 0.013, ceiling: 0.6 },
  shimmer: { wet: 0.4, size: 0.85, tail: 2.2, widen: 0.01, ceiling: 0.4 },
  sparkle: { wet: 0.42, size: 0.85, tail: 2.2, widen: 0.009, ceiling: 0.4 },
  glitch: { wet: 0.12, size: 0.4, tail: 0.5, widen: 0.008, ceiling: 0.45 },
  stinger: { wet: 0.38, size: 0.9, tail: 2.8, widen: 0.006, ceiling: 0.7 },
};

/** A sound effect placed in a small room, slightly widened, ready for the mix. */
export function sfxStereo(name: SfxName, tone: Theme['sound']['tone']): Stereo {
  const room = ROOM[name];
  const dry = padded(sfx(name, tone), room.tail);
  const [wetL, wetR] = reverb([dry, dry], { size: room.size, damp: 0.45 });
  const left = new Float32Array(dry.length);
  const right = new Float32Array(dry.length);
  const shift = Math.round(room.widen * RATE);
  for (let i = 0; i < dry.length; i++) {
    left[i] = dry[i]! + wetL[i]! * room.wet;
    right[i] = (i >= shift ? dry[i - shift]! : 0) + wetR[i]! * room.wet;
  }
  // Every effect has a level ceiling (never raised), so a gain of 1 means the same thing for all of them.
  let top = 0;
  for (let i = 0; i < left.length; i++) top = Math.max(top, Math.abs(left[i]!), Math.abs(right[i]!));
  if (top > room.ceiling) {
    const scale = room.ceiling / top;
    for (let i = 0; i < left.length; i++) { left[i]! *= scale; right[i]! *= scale; }
  }
  return [left, right];
}

/** A generative bed in a minor key, on the theme's tempo. */
export function music(style: MusicStyle, seconds: number, sound: Theme['sound'], options: { arc?: [number, number][] } = {}): Stereo {
  if (style === 'cinematic') return cinematic(seconds, sound, options.arc);
  const length = Math.max(0, Math.round(seconds * RATE));
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const rng = random(sound.root * 31 + sound.bpm);
  const beat = 60 / sound.bpm;
  // i – VI – III – VII, one chord per bar.
  const chords = [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 9]];
  const root = sound.root + 12;

  const note = (start: number, dur: number, freq: number, gain: number, pan: number, attack: number, release: number, rich: number) => {
    const from = Math.max(0, Math.round(start * RATE));
    const to = Math.min(length, Math.round((start + dur + release) * RATE));
    for (let i = from; i < to; i++) {
      const t = i / RATE - start;
      const env = Math.min(1, t / attack) * (t > dur ? Math.max(0, 1 - (t - dur) / release) : 1);
      const x = TAU * freq * t;
      const v = (Math.sin(x) + rich * (Math.sin(2 * x) / 3 + Math.sin(3 * x) / 6)) * env * gain;
      left[i]! += v * (1 - pan);
      right[i]! += v * pan;
    }
  };

  for (let bar = 0; bar * beat * 4 < seconds; bar++) {
    const at = bar * beat * 4;
    const chord = chords[bar % chords.length]!;
    chord.forEach((step, i) => {
      const pan = 0.3 + (i / 3) * 0.4;
      note(at, beat * 4, hz(root + step) * 0.997, 0.05, pan, beat, beat * 1.2, 0.5);
      note(at, beat * 4, hz(root + step) * 1.003, 0.05, 1 - pan, beat, beat * 1.2, 0.5);
    });
    note(at, beat * 3.6, hz(root + chord[0]! - 24), style === 'drive' ? 0.1 : 0.12, 0.5, 0.08, beat, 0.2);
    for (let step = 0; step < 8; step++) {
      if (style === 'ambient' && rng() < 0.45) continue;
      const pick = chord[Math.floor(rng() * chord.length)]! + 12;
      note(at + step * beat * 0.5, 0.09, hz(root + pick), 0.035, 0.2 + rng() * 0.6, 0.004, style === 'ambient' ? 0.9 : 0.35, 0.3);
    }
  }

  if (style === 'drive') {
    for (let b = 0; b * beat < seconds; b++) {
      const start = Math.round(b * beat * RATE);
      let phase = 0;
      for (let i = 0; i < RATE * 0.28 && start + i < length; i++) {
        const t = i / RATE;
        phase += (TAU * (46 + 90 * Math.exp(-t * 30))) / RATE;
        const v = Math.sin(phase) * Math.exp(-t * 14) * 0.38;
        left[start + i]! += v;
        right[start + i]! += v;
      }
      const hat = Math.round((b + 0.5) * beat * RATE);
      let previous = 0;
      for (let i = 0; i < RATE * 0.05 && hat + i < length; i++) {
        const n = rng() * 2 - 1;
        const v = (n - previous) * Math.exp(-(i / RATE) * 110) * 0.06;
        previous = n;
        left[hat + i]! += v * 0.8;
        right[hat + i]! += v;
      }
    }
  }
  return [left, right];
}
