// An arranged track: pads, bass, drums, plucks and a lead that enter and leave with an energy curve.
import type { Theme } from '../shared/types';
import { RATE, TAU, hz, mixInto, padded, pingPong, random, reverb, type Stereo } from './dsp';

/** Where the music is quiet, where it builds and where it opens up: [position 0–1, energy 0–1]. */
export const DEFAULT_ARC: [number, number][] = [
  [0, 0.15], [0.1, 0.28], [0.26, 0.55], [0.44, 0.52], [0.5, 0.3], [0.58, 0.36], [0.62, 1], [0.9, 1], [0.96, 0.5], [1, 0.2],
];

const interpolate = (arc: [number, number][], p: number) => {
  if (p <= arc[0]![0]) return arc[0]![1];
  for (let i = 1; i < arc.length; i++) {
    const [x1, y1] = arc[i]!;
    const [x0, y0] = arc[i - 1]!;
    if (p <= x1) return y0 + ((y1 - y0) * (p - x0)) / Math.max(1e-9, x1 - x0);
  }
  return arc[arc.length - 1]![1];
};

const bus = (length: number): Stereo => [new Float32Array(length), new Float32Array(length)];

/** i – VI – III – VII in semitones above the root, with a ninth on the first and third chords. */
const CHORDS = [[0, 7, 10, 14], [-4, 3, 7, 12], [3, 7, 10, 14], [-2, 5, 9, 14]];

/** Two bars of melody, in semitones above the root: [beat, semitone, beats long]. */
const MOTIF: [number, number, number][][] = [
  [[0, 19, 1.5], [1.5, 22, 0.5], [2, 24, 1], [3, 22, 1]],
  [[0, 19, 1.5], [1.5, 17, 0.5], [2, 19, 1], [3.5, 15, 0.5]],
];

export function cinematic(seconds: number, sound: Theme['sound'], arc: [number, number][] = DEFAULT_ARC): Stereo {
  const length = Math.max(0, Math.round(seconds * RATE));
  const rng = random(sound.root * 131 + Math.round(sound.bpm));
  const beat = 60 / sound.bpm;
  const barLength = beat * 4;
  const bars = Math.ceil(seconds / barLength);
  const root = sound.root + 12;
  const energy = Array.from({ length: bars }, (_, b) => interpolate(arc, ((b + 0.5) * barLength) / Math.max(seconds, 1e-6)));
  const peak = Math.max(...energy);

  const pad = bus(length), bass = bus(length), drums = bus(length), arp = bus(length), lead = bus(length), air = bus(length);
  const kicks: number[] = [];

  const put = (target: Stereo, at: number, pan: number, voice: (t: number) => number, seconds: number) => {
    const from = Math.max(0, Math.round(at * RATE));
    const to = Math.min(length, from + Math.round(seconds * RATE));
    for (let i = from; i < to; i++) {
      const v = voice((i - Math.round(at * RATE)) / RATE);
      target[0][i]! += v * (1 - pan);
      target[1][i]! += v * pan;
    }
  };

  for (let bar = 0; bar < bars; bar++) {
    const start = bar * barLength;
    const e = energy[bar]!;
    const chord = CHORDS[bar % CHORDS.length]!;
    const bright = 0.25 + 0.75 * e;

    // Pad: slow, detuned, warmer when quiet and brighter as the energy rises.
    chord.forEach((step, n) => {
      const base = hz(root + step);
      for (const [detune, pan] of [[0.9975, 0.3 + 0.1 * n], [1.0025, 0.7 - 0.1 * n]] as const) {
        put(pad, start, pan, (t) => {
          const env = Math.min(1, t / (beat * 1.5)) * Math.min(1, Math.max(0, (barLength * 1.25 - t) / (beat * 1.5)));
          const x = TAU * base * detune * t;
          return (Math.sin(x) + 0.5 * bright * Math.sin(2 * x) + 0.25 * bright * bright * Math.sin(3 * x) + 0.12 * bright ** 3 * Math.sin(4 * x)) * env * 0.032 * (0.4 + 0.6 * e);
        }, barLength * 1.25);
      }
    });

    // Bass: one long note at first, then a moving eighth-note line.
    const low = hz(root + chord[0]! - 24);
    if (e < 0.5) {
      put(bass, start, 0.5, (t) => (Math.sin(TAU * low * t) + 0.25 * Math.sin(TAU * low * 2 * t)) * Math.min(1, t / 0.05) * Math.exp(-t * 0.5) * 0.17, barLength);
    } else {
      const line = [0, 0, 12, 0, 0, 12, 7, 0];
      line.forEach((jump, k) => {
        const f = low * 2 ** (jump / 12);
        put(bass, start + k * beat * 0.5, 0.5, (t) => (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 2 * t)) * Math.min(1, t / 0.006) * Math.exp(-t * 7) * 0.2, beat * 0.5 + 0.1);
      });
    }

    // Kick: a single soft thump at first, four on the floor when the energy is high.
    const hits = e >= 0.6 ? [0, 1, 2, 3] : e >= 0.32 ? [0, 2] : [];
    for (const k of hits) {
      const at = start + k * beat;
      kicks.push(at);
      let phase = 0;
      put(drums, at, 0.5, (t) => {
        phase += (TAU * (44 + 95 * Math.exp(-t * 32))) / RATE;
        return (Math.sin(phase) * Math.exp(-t * 11) + (t < 0.004 ? 0.3 : 0)) * 0.46 * Math.min(1, 0.5 + e);
      }, 0.32);
    }

    // Clap on two and four, hats between the kicks.
    if (e >= 0.58) {
      for (const k of [1, 3]) {
        let low1 = 0, band1 = 0;
        put(air, start + k * beat, 0.5, (t) => {
          const n = rng() * 2 - 1;
          const f = 2 * Math.sin((Math.PI * 1400) / RATE);
          low1 += f * band1;
          band1 += f * (n - low1 - 0.55 * band1);
          const burst = t < 0.03 ? (Math.floor(t / 0.01) % 2 === 0 ? 1 : 0.55) : 1;
          return band1 * burst * Math.exp(-t * 26) * 0.5;
        }, 0.3);
      }
    }
    if (e >= 0.45) {
      const sixteenth = e >= 0.9;
      const slots = sixteenth ? 16 : 8;
      for (let s = 0; s < slots; s++) {
        if (!sixteenth && s % 2 === 0) continue; // eighth-note offbeats only
        let previous = 0;
        const open = !sixteenth && s % 4 === 3;
        put(drums, start + s * (barLength / slots), 0.35 + (s % 2) * 0.3, (t) => {
          const n = rng() * 2 - 1;
          const v = (n - previous) * Math.exp(-t * (open ? 38 : 120));
          previous = n;
          return v * (open ? 0.05 : 0.04) * (sixteenth && s % 4 !== 2 ? 0.7 : 1);
        }, open ? 0.2 : 0.06);
      }
    }

    // Plucks: more notes as the energy grows.
    if (e >= 0.22) {
      const slots = e >= 0.9 ? 16 : 8;
      for (let s = 0; s < slots; s++) {
        if (rng() > 0.35 + e * 0.7) continue;
        const pick = chord[Math.floor(rng() * chord.length)]! + 24;
        const f = hz(root + pick);
        put(arp, start + s * (barLength / slots), 0.2 + rng() * 0.6, (t) =>
          (Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * f * 2 * t) * Math.exp(-t * 14) + 0.15 * Math.sin(TAU * f * 3 * t)) * Math.exp(-t * 8) * Math.min(1, t / 0.003) * (0.026 + 0.03 * e), 0.5);
      }
    }

    // Lead: the two-bar motif, once the track has opened up.
    if (e >= 0.8) {
      for (const [at, semitone, long] of MOTIF[bar % 2]!) {
        const f = hz(root + semitone);
        put(lead, start + at * beat, 0.5 + (rng() - 0.5) * 0.2, (t) => {
          const bell = Math.sin(TAU * f * t + 1.6 * Math.exp(-t * 5) * Math.sin(TAU * f * 3.01 * t));
          return bell * Math.min(1, t / 0.004) * Math.exp(-t * (2.6 / Math.max(0.5, long))) * 0.062;
        }, long * beat + 1.2);
      }
    }

    // A riser into every big step up, and a hit when it lands.
    const next = bar + 1 < bars ? energy[bar + 1]! : e;
    if (next - e > 0.22) {
      const span = barLength * 0.95;
      let low2 = 0, band2 = 0;
      put(air, start + barLength - span, 0.5, (t) => {
        const p = t / span;
        const n = rng() * 2 - 1;
        const f = 2 * Math.sin((Math.PI * (500 + 5200 * p * p)) / RATE);
        low2 += f * band2;
        band2 += f * (n - low2 - 0.4 * band2);
        return band2 * p ** 2.2 * 0.5 + Math.sin(TAU * (160 + 900 * p * p) * t) * p ** 3 * 0.05;
      }, span);
      let phase = 0;
      put(drums, start + barLength, 0.5, (t) => {
        phase += (TAU * (34 + 40 * Math.exp(-t * 5))) / RATE;
        return Math.sin(phase) * Math.exp(-t * 1.8) * 0.55 * Math.min(1, t * 400);
      }, 2.2);
    }
  }

  // The kicks make the other parts breathe.
  const duck = new Float32Array(length).fill(1);
  const depth = 0.28 + 0.4 * peak;
  for (const at of kicks) {
    const from = Math.round(at * RATE);
    for (let i = 0; i < RATE * 0.4 && from + i < length; i++) {
      duck[from + i] = Math.min(duck[from + i]!, 1 - depth * Math.exp((-i / RATE) * 7));
    }
  }
  for (const stem of [pad, arp, bass]) for (const channel of stem) for (let i = 0; i < length; i++) channel[i]! *= duck[i]!;

  // Room and echoes: pad and lead go far back, claps and plucks less so.
  const tail = (stem: Stereo): Stereo => [padded(stem[0], 2.5), padded(stem[1], 2.5)];
  const sendFrom = (stems: [Stereo, number][]) => {
    const sum = bus(length + Math.round(2.5 * RATE));
    for (const [stem, amount] of stems) {
      const [l, r] = tail(stem);
      mixInto(sum[0], l, 0, amount);
      mixInto(sum[1], r, 0, amount);
    }
    return reverb(sum, { size: 0.82, damp: 0.5 });
  };
  const room = sendFrom([[pad, 0.5], [arp, 0.55], [lead, 0.9], [air, 0.45]]);
  pingPong(arp, beat * 0.75, 0.42, 0.55);
  pingPong(lead, beat * 0.75, 0.38, 0.5);

  const out = bus(length);
  for (let c = 0; c < 2; c++) {
    const target = out[c]!;
    mixInto(target, pad[c]!, 0, 1);
    mixInto(target, bass[c]!, 0, 1);
    mixInto(target, drums[c]!, 0, 1);
    mixInto(target, arp[c]!, 0, 1);
    mixInto(target, lead[c]!, 0, 1);
    mixInto(target, air[c]!, 0, 0.8);
    mixInto(target, room[c]!, 0, 0.55);
  }

  // The whole mix swells with the arc, then gentle glue and a fixed level so the Music gain means the same thing for any arc.
  const swell = Float32Array.from({ length: Math.ceil(seconds * 20) }, (_, k) => 0.5 + 0.5 * interpolate(arc, k / (seconds * 20)));
  let top = 0;
  for (const channel of out) for (let i = 0; i < length; i++) {
    const at = (i / length) * (swell.length - 1);
    const lower = Math.floor(at);
    const level = swell[lower]! + (swell[Math.min(swell.length - 1, lower + 1)]! - swell[lower]!) * (at - lower);
    channel[i] = Math.tanh(channel[i]! * level * 1.5) / 1.5;
    top = Math.max(top, Math.abs(channel[i]!));
  }
  const scale = top > 0 ? 0.8 / top : 1;
  for (const channel of out) for (let i = 0; i < length; i++) channel[i]! *= scale;
  return out;
}
