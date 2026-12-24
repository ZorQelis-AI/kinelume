// The sound effects, worked out from code: no recordings, nothing to license. `seed` gives every use of one a shape of its
// own, so that ten ticks in a row are ten ticks and not one tick ten times.
import { EFFECTS, type EffectInfo, type EffectName } from '../score/effects';
import type { Theme } from '../shared/types';
import { Filter, RATE, TAU, filtered, padded, random, reverb, silence, wave, type Stereo } from './dsp';
import { burst, ring } from './voices';

export interface EffectOptions { tone?: Theme['sound']['tone']; /** Semitones up or down. */ pitch?: number; seconds?: number; seed?: number }
interface Make { out: Stereo; rng: () => number; f: number; seconds: number; length: number }

const samples = (seconds: number) => Math.round(seconds * RATE);
const each = (out: Stereo, make: (channel: Float32Array, side: 0 | 1) => void) => { make(out[0], 0); make(out[1], 1); };
/** The same sample for both ears. */
const middle = ({ out, length, seconds }: Make, sample: (t: number, p: number, i: number) => number) => { for (let i = 0; i < length; i++) { const t = i / RATE, v = sample(t, t / seconds, i); out[0][i]! += v; out[1][i]! += v; } };
/** Noise of its own for each ear, through a filter that moves. */
const air = ({ out, rng, length, seconds }: Make, kind: 'low' | 'band' | 'high', cutoff: (t: number, p: number) => number, level: (t: number, p: number) => number, q = 0.8) => each(out, (channel) => {
  const filter = new Filter();
  for (let i = 0; i < length; i++) { const t = i / RATE, p = t / seconds; if ((i & 15) === 0) filter.set(cutoff(t, p), q); filter.run(rng() * 2 - 1); channel[i]! += filter[kind] * level(t, p); }
});
/** A tone whose pitch moves. */
const tone = (m: Make, hz: (t: number, p: number) => number, level: (t: number, p: number) => number, shape: 'sine' | 'triangle' | 'saw' = 'sine') => { let phase = 0; middle(m, (t, p) => { const step = (hz(t, p) * m.f) / RATE; phase += step; phase -= Math.floor(phase); return wave(shape, phase, step) * level(t, p); }); };
/** A tone that dies away, placed between the ears. */
const pinged = (m: Make, hz: number, level: number, decay: number, at = 0, pan = 0) => each(m.out, (c, s) => ring(c, hz * m.f, level * Math.cos(((s ? 1 - pan : 1 + pan) * Math.PI) / 4) * 1.2, decay, { at: samples(at) }));
const hit = (m: Make, level: number, decay: number, options: Parameters<typeof burst>[4] = {}) => each(m.out, (c) => burst(c, m.rng, level, decay, options));
const rise = (t: number, attack: number) => Math.min(1, t / attack);
/** A slow, uneven curve between 0 and 1. */
const wander = (rng: () => number, every: number) => { const points = Array.from({ length: 4096 }, rng); return (t: number) => { const at = t / every, k = Math.floor(at), x = at - k, s = x * x * (3 - 2 * x); return points[k & 4095]! * (1 - s) + points[(k + 1) & 4095]! * s; }; };
/** A small bubble or drop: a tone that slips upwards as it closes. */
const bubble = (m: Make, at: number, hz: number, level: number, length = 0.05, pan = 0) => {
  const from = samples(at), n = samples(length * 4); let phase = 0; const l = Math.cos(((pan + 1) * Math.PI) / 4) * 1.4, r = Math.sin(((pan + 1) * Math.PI) / 4) * 1.4;
  for (let i = 0; i < n && from + i < m.length; i++) { const t = i / RATE; phase += (hz * m.f * (1 + 0.9 * (t / length) * 0.5)) / RATE; const v = Math.sin(TAU * phase) * Math.exp(-t / length) * Math.min(1, t * 900) * level; m.out[0][from + i]! += v * l; m.out[1][from + i]! += v * r; }
};
/** Grains: short bursts at uneven moments. */
const grains = (m: Make, perSecond: number, make: (at: number) => void) => { let at = 0; while ((at += -Math.log(1 - m.rng()) / perSecond) < m.seconds) make(at); };

const MAKERS: Record<EffectName, (m: Make) => void> = {
  whoosh: (m) => { const lean = 0.4 + m.rng() * 0.2, bell = (p: number) => Math.exp(-(((p - lean) / 0.2) ** 2)) * Math.min(1, p * 12, (1 - p) * 8); air(m, 'band', (_, p) => (260 + 3300 * bell(p) ** 1.5) * m.f, (_, p) => bell(p) * 0.85, 1.1); air(m, 'low', (_, p) => 160 + 420 * bell(p), (_, p) => bell(p) * 0.6); },
  impact: (m) => { tone(m, (t) => 42 + 74 * Math.exp(-t * 15), (t) => Math.exp(-t * 4) * 0.85 * rise(t, 0.002)); hit(m, 0.7, 0.03, { cutoff: 2300 * m.f }); hit(m, 0.16, 0.22, { cutoff: 480 }); pinged(m, 171, 0.12, 0.16); },
  boom: (m) => { tone(m, (t) => 30 + 54 * Math.exp(-t * 6), (t) => Math.exp(-t * 1.7) * 0.9 * rise(t, 0.003)); air(m, 'low', (t) => 90 + 400 * Math.exp(-t * 3), (t) => Math.exp(-t * 2.1) * 1.5); hit(m, 0.5, 0.014, { cutoff: 3000 }); },
  click: (m) => { pinged(m, 2050 * (0.96 + m.rng() * 0.08), 0.5, 0.005); hit(m, 0.45, 0.0035, { cutoff: 6500 }); },
  tick: (m) => { pinged(m, 3350 * (0.94 + m.rng() * 0.12), 0.32, 0.003); hit(m, 0.14, 0.001, { kind: 'high', cutoff: 5000 }); },
  pop: (m) => tone(m, (t) => 380 + 900 * (1 - Math.exp(-t * 40)), (t) => Math.exp(-t * 32) * rise(t, 0.0011) * 0.7),
  riser: (m) => { tone(m, (_, p) => 110 + 640 * p * p, (_, p) => 0.16 * p * p * Math.min(1, (1 - p) * 30), 'triangle'); tone(m, (_, p) => 111.3 + 650 * p * p, (_, p) => 0.1 * p * p * Math.min(1, (1 - p) * 30), 'saw'); air(m, 'band', (_, p) => (320 + 6200 * p * p) * m.f, (_, p) => 0.7 * p * p * Math.min(1, (1 - p) * 30), 1.4); },
  swell: (m) => air(m, 'high', (_, p) => (1700 + 4300 * p) * m.f, (_, p) => p ** 2.6 * Math.min(1, (1 - p) * 60) * 0.5),
  shimmer: (m) => [1, 1.5, 2, 2.667, 3.333, 4].forEach((k, i) => pinged(m, 660 * k * (1 + (m.rng() - 0.5) * 0.006), 0.12, 0.34, i * 0.07 + m.rng() * 0.02, (i % 2 ? 0.6 : -0.6) * m.rng())),
  sparkle: (m) => [0, 2, 4, 7, 9, 12, 14].forEach((s, i) => { pinged(m, 1318.5 * 2 ** (s / 12), 0.085 * (1 - i * 0.08), 0.15, i * 0.055, i / 4 - 0.75); pinged(m, 2650 * 2 ** (s / 12), 0.03, 0.1, i * 0.055); }),
  glitch: (m) => {
    const slices = Array.from({ length: 10 }, () => ({ hz: 300 + m.rng() * 2600, gate: m.rng() > 0.25, grit: m.rng() })); let held = 0;
    middle(m, (t, p, i) => { const s = slices[Math.min(9, Math.floor(p * 10))]!, inside = (p * 10) % 1; if (i % 5 === 0) held = Math.round((s.gate ? Math.sin(TAU * s.hz * m.f * t * (1 + inside)) * 0.6 + (m.rng() * 2 - 1) * s.grit * 0.5 : 0) * 5) / 5; return held * (1 - inside * 0.5) * (1 - p * 0.4) * 0.5; });
  },
  stinger: (m) => [0, 7, 12, 16, 19, 24].forEach((s, i) => { const hz = 220 * 2 ** (s / 12), level = (i ? 0.7 : 1.2) * 0.13; for (const [k, l, d] of [[1, 1, 0.9], [2, 0.5, 0.42], [3, 0.25, 0.26]] as const) pinged(m, hz * k, level * l, d / (1 + i * 0.1), 0, spreadOf(i)); }),
  thud: (m) => { tone(m, (t) => 58 + 70 * Math.exp(-t * 26), (t) => Math.exp(-t * 11) * 0.8 * rise(t, 0.003)); hit(m, 0.9, 0.022, { cutoff: 420 * m.f }); },
  knock: (m) => { for (const [hz, l, d] of [[318, 0.5, 0.03], [522, 0.36, 0.022], [884, 0.16, 0.014]] as const) pinged(m, hz * (0.97 + m.rng() * 0.06), l, d); hit(m, 0.4, 0.004, { cutoff: 2400 }); },
  clank: (m) => { for (const k of [1, 1.47, 2.09, 2.56, 3.39, 4.18, 5.31, 6.7]) pinged(m, 520 * k * (0.985 + m.rng() * 0.03), 0.17 / k ** 0.45, 0.34 / k ** 0.6, 0, m.rng() * 1.2 - 0.6); hit(m, 0.35, 0.004, { cutoff: 7000 }); },
  switch: (m) => { hit(m, 0.5, 0.004, { cutoff: 4500 }); pinged(m, 1240, 0.2, 0.01); const at = 0.055 + m.rng() * 0.015; hit(m, 0.8, 0.012, { cutoff: 1300, at: samples(at) }); pinged(m, 186, 0.5, 0.035, at); pinged(m, 640, 0.2, 0.02, at); },
  shutter: (m) => { hit(m, 0.6, 0.003, { cutoff: 6000 }); hit(m, 0.16, 0.03, { kind: 'high', cutoff: 3500, at: samples(0.008) }); const at = 0.07; hit(m, 0.8, 0.005, { cutoff: 4200, at: samples(at) }); pinged(m, 430, 0.24, 0.014, at); },
  ratchet: (m) => { for (let k = 0; k < 6; k++) { const at = k * 0.045 * (1 + m.rng() * 0.12); pinged(m, 1850 * (0.95 + m.rng() * 0.1), 0.24, 0.006, at); hit(m, 0.4, 0.004, { cutoff: 3200, at: samples(at) }); } },
  key: (m) => { hit(m, 0.55, 0.003, { cutoff: 5200 }); pinged(m, 385 * (0.92 + m.rng() * 0.16), 0.24, 0.011); hit(m, 0.18, 0.004, { cutoff: 3000, at: samples(0.06 + m.rng() * 0.02) }); },
  page: (m) => { const rough = wander(m.rng, 0.018); air(m, 'high', (_, p) => (1500 + 2600 * p) * m.f, (t, p) => Math.sin(Math.PI * Math.min(1, p)) ** 0.7 * (0.12 + 0.7 * rough(t) ** 2) * 0.5); },
  splash: (m) => { tone(m, (t) => 70 + 130 * Math.exp(-t * 9), (t) => Math.exp(-t * 7) * 0.45 * rise(t, 0.004)); air(m, 'band', (t) => 700 + 2600 * Math.exp(-t * 3.2), (t) => (Math.exp(-t * 5) + 0.25 * Math.exp(-((t - 0.3) ** 2) / 0.02)) * rise(t, 0.012) * 1.1, 0.6); for (let k = 0; k < 26; k++) bubble(m, 0.08 + m.rng() ** 1.6 * 1.1, 420 + m.rng() * 1500, 0.07 * (0.4 + m.rng()), 0.012 + m.rng() * 0.03, m.rng() * 1.6 - 0.8); },
  drip: (m) => { bubble(m, 0.004, 760 * (0.9 + m.rng() * 0.25), 0.5, 0.034); bubble(m, 0.085 + m.rng() * 0.02, 1180 * (0.9 + m.rng() * 0.2), 0.16, 0.02); hit(m, 0.1, 0.002, { cutoff: 6000 }); },
  bubbles: (m) => { for (let k = 0; k < 14 * m.seconds; k++) { const p = m.rng(); bubble(m, p * m.seconds * 0.9, (260 + 900 * m.rng()) * (0.8 + 0.6 * p), 0.16 * (0.3 + m.rng() * 0.7) * (1 - p * 0.5), 0.02 + m.rng() * 0.035, m.rng() * 1.6 - 0.8); } },
  crunch: (m) => { for (let k = 0; k < 46; k++) { const p = m.rng(); hit(m, 1.3 * m.rng() * Math.sin(Math.PI * Math.min(1, p * 1.05)) ** 0.6, 0.0018 + m.rng() * 0.004, { kind: 'band', cutoff: 900 + m.rng() * 3800, q: 1.4, at: samples(p * 0.16) }); } hit(m, 0.9, 0.03, { cutoff: 260 }); },
  spark: (m) => { for (let k = 0; k < 12; k++) hit(m, 0.5 * m.rng(), 0.002, { kind: 'high', cutoff: 3500, at: samples(m.rng() * 0.16) }); air(m, 'band', (t) => 5200 - 2600 * Math.min(1, t * 2.5), (t) => rise(Math.max(0, t - 0.1), 0.07) * Math.exp(-Math.max(0, t - 0.18) * 3.4) * 0.9, 0.7); air(m, 'low', () => 380, (t) => rise(Math.max(0, t - 0.1), 0.1) * Math.exp(-Math.max(0, t - 0.2) * 5) * 0.9); },
  chime: (m) => { const notes = [0, 2, 5, 7, 9, 12, 14, 17]; for (let k = 0; k < 9; k++) { const hz = 1046 * 2 ** (notes[Math.floor(m.rng() * 8)]! / 12), at = m.rng() ** 1.5 * 1.1, pan = m.rng() * 1.6 - 0.8, l = 0.08 + m.rng() * 0.08; pinged(m, hz, l, 0.5, at, pan); pinged(m, hz * 2.76, l * 0.4, 0.25, at, pan); } },
  zap: (m) => { let a = 0, b = 0; middle(m, (t) => { a += (220 + 2400 * Math.exp(-t * 16)) * m.f / RATE; b += (330 + 900 * Math.exp(-t * 9)) * m.f / RATE; return Math.sin(TAU * a + 2.6 * Math.exp(-t * 9) * Math.sin(TAU * b)) * Math.exp(-t * 12) * rise(t, 0.001) * 0.55; }); },
  heartbeat: (m) => { for (const [at, l] of [[0, 1], [0.23, 0.72]] as const) { const from = samples(at); let phase = 0; for (let i = 0; i < samples(0.3) && from + i < m.length; i++) { const t = i / RATE; phase += ((46 + 34 * Math.exp(-t * 30)) * m.f) / RATE; const v = Math.sin(TAU * phase) * Math.exp(-t * 15) * rise(t, 0.006) * l * 0.85; m.out[0][from + i]! += v; m.out[1][from + i]! += v; } hit(m, 0.3 * l, 0.02, { cutoff: 170, at: from }); } },
  howl: (m) => {
    const top = 390 * (0.94 + m.rng() * 0.14), sway = 5 + m.rng(), voices: [number, number][] = [[1, 1], [2, 0.34], [3, 0.16], [4, 0.05]]; let phase = 0;
    const path = (p: number) => (p < 0.16 ? 0.58 + 0.42 * Math.sin((p / 0.16) * Math.PI * 0.5) : p < 0.62 ? 1 + 0.035 * Math.sin((p - 0.16) * 9) : 1 - 0.36 * ((p - 0.62) / 0.38) ** 1.4);
    const breath = new Filter(900, 2);
    middle(m, (t, p) => { const vib = 1 + 0.008 * Math.sin(TAU * sway * t) * Math.min(1, Math.max(0, (p - 0.25) * 4)); phase += (top * m.f * path(p) * vib) / RATE; let v = 0; for (const [k, l] of voices) v += Math.sin(TAU * phase * k) * l; breath.run(m.rng() * 2 - 1); return (v * 0.5 + breath.band * 0.06) * Math.sin(Math.PI * Math.min(1, p) ** 0.6) ** 1.2 * 0.5; });
  },
  // A heel, then the sole, on earth and small stones.
  step: (m) => { tone(m, (t) => 52 + 46 * Math.exp(-t * 34), (t) => Math.exp(-t * 19) * 0.6 * rise(t, 0.004)); hit(m, 0.8, 0.016, { cutoff: 520 * m.f }); const roll = 0.07 + m.rng() * 0.03; hit(m, 0.42, 0.02, { cutoff: 700 * m.f, at: samples(roll) }); for (let k = 0; k < 16; k++) hit(m, 0.34 * m.rng(), 0.0016 + m.rng() * 0.003, { kind: 'band', cutoff: 1500 + m.rng() * 3200, q: 1.2, at: samples(m.rng() ** 0.8 * 0.17) }); },
  // Rust holds, lets go, and holds again, many times a second: each release rings the metal round it. The pace of that is the pitch one hears.
  creak: (m) => {
    const from = 78 + m.rng() * 44, bend = 0.35 + m.rng() * 0.5, way = m.rng() < 0.5 ? 1 : -1, body = [560, 1130, 1870, 3050].map((hz) => hz * (0.9 + m.rng() * 0.2)), rough = wander(m.rng, 0.03), end = m.seconds * 0.86;
    for (let at = 0.004; at < end;) { const p = at / end, level = Math.sin(Math.PI * p ** 0.8) ** 0.8 * (0.35 + 0.65 * rough(at)); body.forEach((hz, k) => pinged(m, hz * (1 + way * bend * 0.12 * p), (0.15 / (1 + k * 0.55)) * level, 0.008 / (1 + k * 0.5), at)); at += (1 + (m.rng() - 0.5) * 0.24) / (from * m.f * (1 + way * bend * Math.sin(Math.PI * p * 0.9))); }
  },
  // A tit: two thin high notes, then a quick run lower down.
  chirp: (m) => { const top = 6100 * (0.95 + m.rng() * 0.1), run = 3 + Math.floor(m.rng() * 3), notes = [[0, 0.085, top], [0.12, 0.085, top * 0.985], ...Array.from({ length: run }, (_, k) => [0.25 + k * 0.062, 0.042, 4300 * (1 - k * 0.022)])]; for (const [at, long, hz] of notes as [number, number, number][]) { const start = samples(at); let phase = 0; for (let i = 0; i < samples(long) && start + i < m.length; i++) { const p = i / samples(long); phase += (hz * m.f * (1 + 0.05 * Math.cos(p * 5) + 0.012 * Math.sin(p * 40))) / RATE; const v = Math.sin(TAU * phase) * Math.sin(Math.PI * p) ** 0.9 * (at < 0.2 ? 0.3 : 0.42); m.out[0][start + i]! += v; m.out[1][start + i]! += v; } } },
  gull: (m) => { let at = 0; for (let k = 0; k < 3; k++) { const long = 0.2 + m.rng() * 0.16, hz = 1050 * (0.92 + m.rng() * 0.18), from = samples(at), band = new Filter(2300 * m.f, 1.6); let phase = 0; for (let i = 0; i < samples(long) && from + i < m.length; i++) { const p = i / samples(long), step = (hz * m.f * (1 + 0.62 * Math.sin(Math.PI * p ** 0.55) - 0.28 * p)) / RATE; phase += step; phase -= Math.floor(phase); band.run(wave('saw', phase, step) + (m.rng() * 2 - 1) * 0.12); const v = (band.band * 0.9 + band.low * 0.1) * Math.sin(Math.PI * p) ** 0.7 * 0.6 * (1 - k * 0.18); m.out[0][from + i]! += v; m.out[1][from + i]! += v; } at += long + 0.09 + m.rng() * 0.16; } },
  foghorn: (m) => { const level = (_: number, p: number) => Math.min(1, p * 7, (1 - p) * 5); for (const [hz, l] of [[87.3, 0.42], [130.8, 0.24], [87.9, 0.3]] as const) tone(m, (t) => hz * (1 - 0.05 * Math.exp(-t * 6)), (t, p) => level(t, p) * l, 'saw'); each(m.out, (c) => filtered(c, 'low', 620, 0.9)); air(m, 'band', () => 320, (t, p) => level(t, p) * 0.14); },

  rain: (m) => { air(m, 'high', () => 2600, () => 0.075); air(m, 'band', () => 900, () => 0.07, 0.5); grains(m, 95, (at) => { const pan = m.rng() * 1.8 - 0.9; if (m.rng() < 0.35) bubble(m, at, 900 + m.rng() * 2600, 0.09 * m.rng(), 0.006 + m.rng() * 0.008, pan); else each(m.out, (c, s) => burst(c, m.rng, 0.2 * m.rng() ** 2 * (s ? 1 + pan : 1 - pan), 0.0016, { kind: 'high', cutoff: 2000 + m.rng() * 4000, at: samples(at) })); }); },
  wind: (m) => { const gust = wander(m.rng, 1.7), hue = wander(m.rng, 0.9); air(m, 'band', (t) => (240 + 720 * gust(t) + 260 * hue(t)) * m.f, (t) => 0.12 + 0.75 * gust(t) ** 1.6, 1.3); air(m, 'low', () => 210, (t) => 0.25 + 0.5 * gust(t)); air(m, 'band', (t) => (1250 + 900 * gust(t)) * m.f, (t) => 0.1 * gust(t) ** 3, 9); },
  // Thousands of blades: a hiss that opens and closes with the gusts, and a dry rustle where they touch.
  grass: (m) => { const gust = wander(m.rng, 1.9), flutter = wander(m.rng, 0.11); air(m, 'band', (t) => (2100 + 2900 * gust(t)) * m.f, (t) => 0.12 + 0.85 * gust(t) ** 1.8 * (0.72 + 0.28 * flutter(t)), 0.6); air(m, 'low', (t) => 260 + 320 * gust(t), (t) => 0.35 * gust(t)); grains(m, 22, (at) => { const g = gust(at); if (g > 0.35) hit(m, 0.09 * g * m.rng(), 0.002 + m.rng() * 0.004, { kind: 'high', cutoff: 4200, at: samples(at) }); }); },
  sea: (m) => { const every = 5.4 + m.rng(), from = m.rng() * 0.4, wash = (t: number) => { const p = ((t / every + from) % 1 + 1) % 1; return p < 0.38 ? (p / 0.38) ** 2 : Math.exp(-(p - 0.38) * 5.2); }; air(m, 'low', (t) => 260 + 900 * wash(t), (t) => 0.3 + 0.75 * wash(t)); air(m, 'high', (t) => 3800 - 1500 * wash(t), (t) => 0.012 + 0.17 * wash(t - 0.12) ** 1.5); air(m, 'band', () => 620, (t) => 0.16 * wash(t + every * 0.45), 0.6); },
  fire: (m) => { const breath = wander(m.rng, 0.35); air(m, 'low', (t) => 260 + 300 * breath(t), (t) => 0.3 + 0.4 * breath(t)); air(m, 'high', () => 3000, (t) => 0.012 + 0.03 * breath(t)); grains(m, 15, (at) => { const l = m.rng() ** 2.4, pan = m.rng() - 0.5; each(m.out, (c, s) => burst(c, m.rng, 1.5 * l * (s ? 1 + pan : 1 - pan), 0.0012 + 0.005 * l, { kind: 'band', cutoff: 900 + m.rng() * 4200, q: 1.8, at: samples(at) })); }); },
  fuse: (m) => { const spit = wander(m.rng, 0.03), breath = wander(m.rng, 0.24); air(m, 'high', () => 4200 * m.f, (t) => 0.1 + 0.32 * spit(t) ** 2 * (0.5 + breath(t))); air(m, 'band', () => 1900, (t) => 0.1 + 0.2 * breath(t), 0.7); grains(m, 42, (at) => each(m.out, (c) => burst(c, m.rng, 0.55 * m.rng() ** 2, 0.0012, { kind: 'high', cutoff: 5000, at: samples(at) }))); },
  underwater: (m) => { const slow = wander(m.rng, 2.2), near = wander(m.rng, 0.7); air(m, 'low', (t) => (130 + 170 * slow(t)) * m.f, (t) => 1.3 + 0.9 * near(t), 1.2); air(m, 'band', (t) => 420 + 240 * near(t), (t) => 0.06 + 0.12 * slow(t), 3); grains(m, 1.5, (at) => bubble(m, at, 210 + m.rng() * 420, 0.12 * m.rng(), 0.03 + m.rng() * 0.04, m.rng() * 1.6 - 0.8)); },
  rumble: (m) => { const slow = wander(m.rng, 0.8); air(m, 'low', (t) => (52 + 46 * slow(t)) * m.f, (t) => 2.6 + 2.4 * slow(t), 1); },
  hum: (m) => { const live = wander(m.rng, 0.5); for (const [k, l] of [[1, 0.3], [2, 0.5], [3, 0.12], [4, 0.2], [6, 0.08], [10, 0.03]] as const) tone(m, () => 50 * k, (t) => l * 0.36 * (0.85 + 0.15 * live(t))); air(m, 'band', () => 2400, (t) => 0.012 + 0.02 * live(t), 3); },
  projector: (m) => { for (let k = 0, at = 0; at < m.seconds; k++, at += (1 / 18) * (0.985 + m.rng() * 0.03)) { hit(m, 0.55 * (k % 2 ? 0.7 : 1), 0.0045, { kind: 'band', cutoff: k % 2 ? 1500 : 2300, q: 1.2, at: samples(at) }); pinged(m, k % 2 ? 340 : 415, 0.09, 0.009, at); } const load = wander(m.rng, 0.9); air(m, 'band', () => 780, (t) => 0.05 + 0.03 * load(t), 1); for (const k of [1, 2, 5]) tone(m, (t) => 49 * k * (1 + 0.006 * load(t)), () => 0.05 / k); },
  clockwork: (m) => { for (let k = 0; k * 0.25 < m.seconds; k++) { const at = k * 0.25; pinged(m, k % 2 ? 2150 : 2680, k % 4 ? 0.2 : 0.3, 0.008, at); hit(m, 0.3, 0.003, { cutoff: 4200, at: samples(at) }); pinged(m, k % 2 ? 410 : 520, 0.13, 0.018, at + 0.004); if (k % 8 === 0) { hit(m, 0.5, 0.012, { cutoff: 900, at: samples(at) }); pinged(m, 196, 0.24, 0.05, at); } } const turn = wander(m.rng, 0.06); air(m, 'band', () => 3100, (t) => 0.012 + 0.03 * turn(t), 2); },
  night: (m) => { for (const [hz, rate, pan, l] of [[4350, 1.9, -0.6, 0.1], [4720, 2.35, 0.5, 0.07], [3980, 1.3, 0.1, 0.05]] as const) { const from = m.rng(); let phase = 0; for (let i = 0; i < m.length; i++) { const t = i / RATE, p = (t * rate + from) % 1; phase += (hz * m.f) / RATE; if (p < 0.42) { const v = Math.sin(TAU * phase) * Math.max(0, Math.sin(TAU * p * 7.15)) * Math.sin((Math.PI * p) / 0.42) * l; m.out[0][i]! += v * (1 - pan); m.out[1][i]! += v * (1 + pan); } } } air(m, 'low', () => 420, () => 0.09); },
  birds: (m) => { grains(m, 1.25, (at) => { const pan = m.rng() * 1.8 - 0.9, base = 2300 + m.rng() * 2200, notes = 1 + Math.floor(m.rng() * 5), way = m.rng() * 1.2 - 0.6, l = 0.05 + 0.1 * m.rng(); for (let n = 0; n < notes; n++) { const from = samples(at + n * (0.08 + m.rng() * 0.03)), long = 0.035 + m.rng() * 0.05; let phase = 0; for (let i = 0; i < samples(long) && from + i < m.length; i++) { const p = i / samples(long); phase += (base * m.f * (1 + way * p * 0.5 + 0.06 * Math.sin(p * 20))) / RATE; const v = Math.sin(TAU * phase) * Math.sin(Math.PI * p) ** 1.2 * l; m.out[0][from + i]! += v * (1 - pan); m.out[1][from + i]! += v * (1 + pan); } } }); air(m, 'low', () => 600, () => 0.03); },
  static: (m) => { air(m, 'high', () => 3500, () => 0.02); air(m, 'low', () => 90, () => 0.35); grains(m, 14, (at) => { const pan = m.rng() - 0.5; each(m.out, (c, s) => burst(c, m.rng, 0.7 * m.rng() ** 3 * (s ? 1 + pan : 1 - pan), 0.0008, { cutoff: 5200, at: samples(at) })); }); },
  drone: (m) => { const slow = wander(m.rng, 2.6); for (const [k, l, d] of [[1, 0.3, 0], [1, 0.3, 0.37], [1.5, 0.16, 0.21], [2, 0.12, -0.3], [3, 0.04, 0.5]] as const) tone(m, () => 55 * k + d, (t) => l * (0.65 + 0.35 * slow(t + k * 7)), 'triangle'); each(m.out, (c) => { const f = new Filter(); for (let i = 0; i < c.length; i++) { if ((i & 31) === 0) f.set(180 + 520 * slow(i / RATE), 0.9); c[i] = f.run(c[i]!); } }); air(m, 'band', (t) => 260 + 200 * slow(t), (t) => 0.05 + 0.05 * slow(t + 9), 2.5); },
  // A crack, the body of it breaking, then pieces: each rings by itself, the big ones first and low, and lands more than once.
  shatter: (m) => {
    hit(m, 1.1, 0.004, { kind: 'high', cutoff: 2600 }); hit(m, 0.9, 0.05, { kind: 'band', cutoff: 900 * m.f, at: samples(0.004) }); hit(m, 1.2, 0.16, { cutoff: 210 * m.f }); tone(m, (t) => 38 + 60 * Math.exp(-t * 18), (t) => Math.exp(-t * 7) * 0.6 * rise(t, 0.002));
    for (let k = 0; k < 90; k++) {
      const at = 0.02 + m.rng() ** 1.7 * m.seconds * 0.8, size = m.rng() ** 2 * (1 - (at / m.seconds) * 0.5), pan = m.rng() * 1.8 - 0.9, l = (0.05 + 0.3 * size) * Math.exp(-at * 0.9), hz = 420 + 2600 * (1 - size) * (0.5 + m.rng());
      for (let j = 0, when = at, still = 1; j < 1 + Math.floor(m.rng() * 3) && when < m.seconds * 0.95; j++, when += 0.05 + 0.09 * m.rng(), still *= 0.45) { pinged(m, hz * (1 + 0.02 * j), l * 0.45 * still, 0.007 + 0.03 * size, when, pan); pinged(m, hz * 1.83, l * 0.2 * still, 0.005, when, pan); hit(m, l * 0.6 * still, 0.002 + 0.012 * size, { kind: 'band', cutoff: hz * 0.8, at: samples(when) }); }
    }
  },
  // Air is pushed away, and then rushes in: a low blast, a roar that opens, and crackling over it.
  ignite: (m) => {
    air(m, 'band', (_, p) => 300 + 900 * Math.min(1, p * 9), (t) => 0.55 * Math.min(1, t / 0.09) * Math.exp(-Math.max(0, t - 0.09) * 9)); tone(m, (t) => 27 + 58 * Math.exp(-Math.max(0, t - 0.07) * 5), (t) => 0.95 * rise(Math.max(0, t - 0.06), 0.03) * Math.exp(-Math.max(0, t - 0.09) * 1.7));
    const breath = wander(m.rng, 0.12); air(m, 'low', (t) => 160 + 1500 * Math.exp(-Math.abs(t - 0.28) * 2.6), (t, p) => (0.5 + 1.1 * breath(t)) * rise(Math.max(0, t - 0.07), 0.12) * (1 - p) ** 1.5 * 1.5); air(m, 'high', () => 2800, (t, p) => 0.07 * breath(t) * rise(t, 0.2) * (1 - p));
    grains(m, 34, (at) => { if (m.rng() > at / m.seconds) hit(m, 0.45 * m.rng() ** 2, 0.0012 + 0.003 * m.rng(), { kind: 'band', cutoff: 1500 + 3500 * m.rng(), at: samples(at) }); });
  },
  rubble: (m) => { const slow = wander(m.rng, 0.5); air(m, 'low', (t) => 90 + 130 * slow(t), (t) => 0.5 * slow(t)); grains(m, 15, (at) => { const size = m.rng() ** 2.4, pan = m.rng() * 1.6 - 0.8, hz = 210 + 1300 * (1 - size) * (0.5 + m.rng()), l = (0.05 + 0.32 * size) * (0.3 + slow(at)); pinged(m, hz, l * 0.6, 0.006 + 0.022 * size, at, pan); hit(m, l, 0.003 + 0.02 * size, { kind: 'band', cutoff: hz * 0.9, at: samples(at) }); }); },
  flap: (m) => { const blow = wander(m.rng, 0.6), fine = wander(m.rng, 0.06); air(m, 'band', (t) => 260 + 420 * blow(t), (t) => 0.25 * blow(t) * (0.4 + fine(t))); let at = 0; while (at < m.seconds) { const l = 0.25 + 0.75 * blow(at); hit(m, 0.55 * l * (0.6 + 0.6 * m.rng()), 0.016 + 0.02 * m.rng(), { kind: 'band', cutoff: 300 + 700 * m.rng() * l, at: samples(at) }); hit(m, 0.2 * l * m.rng(), 0.004, { kind: 'high', cutoff: 1800, at: samples(at) }); at += (0.075 + 0.07 * m.rng()) * (1.5 - 0.7 * blow(at)); } },
  air: (m) => { air(m, 'low', () => 520, () => 0.16); air(m, 'high', () => 5000, () => 0.006); },
};
const spreadOf = (i: number) => (i % 2 ? 0.45 : -0.45) * (i / 5);

/** A sound effect in its small room, ready for the mix. */
export function effect(name: EffectName, { tone = 'soft', pitch = 0, seconds, seed = 0 }: EffectOptions = {}): Stereo {
  const info: EffectInfo = EFFECTS[name], long = Math.min(Math.max(seconds ?? info.seconds, 0.02), 6 * 3600), [wet, rings] = info.room;
  // One that happens once keeps its shape when it is made longer or shorter; only the sweeps are stretched.
  const stretch = info.lasts || ['whoosh', 'riser', 'swell', 'howl', 'foghorn', 'bubbles', 'page', 'spark'].includes(name) ? long : info.seconds;
  const length = samples(stretch), out = silence(length), rng = random(name.length * 7919 + name.charCodeAt(0) * 31 + seed * 104729);
  const f = (tone === 'deep' ? 0.8 : tone === 'bright' ? 1.22 : 1) * 2 ** (pitch / 12) * (seed && !info.lasts ? 1 + (rng() - 0.5) * 0.05 : 1);
  MAKERS[name]({ out, rng, f, seconds: stretch, length });
  for (const c of out) { filtered(c, 'high', 26); if (!info.lasts) for (let i = 0, n = Math.min(length, samples(0.004)); i < n; i++) c[length - 1 - i]! *= i / n; }
  const whole = [padded(out[0], info.lasts ? 0 : rings), padded(out[1], info.lasts ? 0 : rings)] as Stereo, back = reverb(whole, { seconds: rings, size: Math.min(1, rings / 3), damp: 5600 });
  let top = 0;
  for (const c of [0, 1] as const) for (let i = 0; i < whole[c].length; i++) { whole[c][i]! += back[c][i]! * wet; top = Math.max(top, Math.abs(whole[c][i]!)); }
  // Every effect has a loudest level (it is never raised), so a gain of 1 means the same thing for all of them.
  if (top > info.top) for (const c of whole) for (let i = 0; i < c.length; i++) c[i]! *= info.top / top;
  return whole;
}
