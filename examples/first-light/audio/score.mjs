// The soundtrack of First Light, computed sample by sample: no recordings, no libraries.
//   node audio/score.mjs   writes audio/music.wav and audio/effects.wav (48 s, 48 kHz, stereo)
// 120 beats a minute, so a beat is 0.5 s and a bar 2 s; every cut of the film is on a bar.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const RATE = 48000;
const LENGTH = 48;
const N = LENGTH * RATE;
const TAU = Math.PI * 2;

const bus = () => [new Float32Array(N), new Float32Array(N)];
let seed = 20261218;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const noise = () => rnd() * 2 - 1;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Adds `voice(time since start, sample number)` to a bus; it returns a number, or [left, right]. */
function play(to, at, seconds, gain, pan, voice) {
  const from = Math.round(at * RATE);
  const count = Math.round(seconds * RATE);
  const l = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < count; i++) {
    const k = from + i;
    if (k < 0) { voice(i / RATE, i); continue; }
    if (k >= N) break;
    const v = voice(i / RATE, i);
    if (typeof v === 'number') { to[0][k] += v * l; to[1][k] += v * r; } else { to[0][k] += v[0] * gain; to[1][k] += v[1] * gain; }
  }
}

/** A state-variable filter: call with input, cutoff and damping; read .low .band .high. */
const filter = () => {
  const s = { low: 0, band: 0, high: 0 };
  return (x, cutoff, damp = 0.7) => {
    const f = 2 * Math.sin((Math.PI * Math.min(cutoff, 11000)) / RATE / 2);
    for (let i = 0; i < 2; i++) {
      s.low += f * s.band;
      s.high = x - s.low - damp * s.band;
      s.band += f * s.high;
    }
    return s;
  };
};
/** A saw wave without the harsh aliasing of a plain one (PolyBLEP). */
const saw = (freq, phase = rnd()) => {
  let p = phase;
  return (f = freq) => {
    const d = f / RATE;
    p += d;
    if (p >= 1) p -= 1;
    let v = 2 * p - 1;
    if (p < d) { const t = p / d; v -= t + t - t * t - 1; } else if (p > 1 - d) { const t = (p - 1) / d; v -= t * t + t + t + 1; }
    return v;
  };
};
const envelope = (t, length, attack, release) => Math.min(1, t / attack) * clamp((length - t) / release);

// ---------- instruments ----------

/** Wide, slow strings: seven detuned saws a note, darker when quiet. */
function strings(to, notes, at, length, gain, { attack = 0.6, release = 1.2, bright = 2200, swell = 0 } = {}) {
  for (const note of notes) {
    const voices = [-11, -7, -3, 0, 4, 8, 12].map((cents, i) => ({ osc: saw(hz(note) * 2 ** (cents / 1200)), pan: (i - 3) / 3 }));
    const fl = filter();
    const fr = filter();
    const wobble = rnd() * TAU;
    play(to, at, length + release, gain / Math.sqrt(notes.length), 0, (t) => {
      const e = envelope(t, length + release, attack, release) * (1 + swell * (t / length));
      let l = 0;
      let r = 0;
      const vib = 1 + 0.0022 * Math.sin(TAU * 5.1 * t + wobble) * smooth(0.3, 1.2, t);
      for (const { osc, pan } of voices) { const v = osc(hz(note) * vib * 1) ; l += v * (1 - pan * 0.7); r += v * (1 + pan * 0.7); }
      const cut = 260 + bright * e;
      return [fl(l * 0.09, cut, 0.9).low * e, fr(r * 0.09, cut, 0.9).low * e];
    });
  }
}

/** Low brass: saws that open up as they get louder. */
function brass(to, notes, at, length, gain, bright = 1500) {
  for (const note of notes) {
    const a = saw(hz(note) * 0.998);
    const b = saw(hz(note) * 1.003);
    const f = filter();
    play(to, at, length + 0.5, gain / Math.sqrt(notes.length), (rnd() - 0.5) * 0.7, (t) => {
      const e = envelope(t, length + 0.5, 0.07, 0.5) * (0.72 + 0.28 * Math.exp(-t * 3));
      return Math.tanh(f((a(hz(note) * 0.998) + b(hz(note) * 1.003)) * 0.4, 180 + bright * e * e, 0.8).low * 1.6) * e * 0.6;
    });
  }
}

/** A felt-hammered piano: partials that are slightly sharp and die away faster the higher they are. */
function piano(to, note, at, gain, pan = 0, length = 4) {
  const f0 = hz(note);
  const partials = Array.from({ length: 12 }, (_, i) => {
    const n = i + 1;
    return { w: TAU * f0 * n * Math.sqrt(1 + 0.0004 * n * n), a: (1 / n ** 1.75) * (n % 7 === 0 ? 0.3 : 1), d: 0.55 + n * 0.5 + f0 / 900, p: rnd() * TAU };
  }).filter((p) => p.w < TAU * 9000);
  const thud = filter();
  play(to, at, length, gain, pan, (t) => {
    let v = 0;
    for (const p of partials) v += Math.sin(p.w * t + p.p) * p.a * (0.7 * Math.exp(-t * p.d * 1.5) + 0.3 * Math.exp(-t * p.d * 0.45));
    v += thud(noise() * Math.exp(-t * 70), 700, 1).low * 0.5;
    return v * Math.min(1, t * 220) * clamp((length - t) * 3) * 0.5;
  });
}

/** Struck wood and metal, for the clockwork's pattern. */
function mallet(to, note, at, gain, pan = 0) {
  const w = TAU * hz(note);
  play(to, at, 0.9, gain, pan, (t) => (Math.sin(w * t) * Math.exp(-t * 7) + 0.35 * Math.sin(w * 3.93 * t) * Math.exp(-t * 22) + 0.12 * Math.sin(w * 9.2 * t) * Math.exp(-t * 45)) * Math.min(1, t * 700) * 0.5);
}

/** A short low pulse that keeps time. */
function bass(to, note, at, length, gain, bright = 900) {
  const a = saw(hz(note));
  const f = filter();
  const w = TAU * hz(note);
  play(to, at, length + 0.06, gain, 0, (t) => {
    const e = envelope(t, length + 0.06, 0.006, 0.07);
    return Math.tanh((f(a(), 90 + bright * Math.exp(-t * 9), 0.55).low * 0.8 + Math.sin(w * t) * 0.65) * 1.3) * e * 0.7;
  });
}

/** The tune: a singing line with a little slide into each note and a late vibrato. */
function lead(to, tune, gain) {
  let last = tune[0][1];
  for (const [at, note, length] of tune) {
    const from = hz(last);
    const f0 = hz(note);
    const a = saw(f0);
    const b = saw(f0 * 1.004);
    const c = saw(f0 * 0.997);
    const f = filter();
    play(to, at, length + 0.35, gain, 0, (t) => {
      const slide = f0 + (from - f0) * Math.exp(-t * 38);
      const pitch = slide * (1 + 0.005 * Math.sin(TAU * 5.4 * t) * smooth(0.15, 0.6, t));
      const e = envelope(t, length + 0.35, 0.05, 0.35);
      const x = a(pitch) * 0.5;
      const v = f(x + (b(pitch * 1.004) + c(pitch * 0.997)) * 0.3, 900 + 2600 * e, 0.8).low * e * 0.5;
      const w = Math.sin(TAU * 0.9 * t) * 0.15;
      return [v * (1 - w), v * (1 + w)];
    });
    last = note;
  }
}

function drum(to, at, gain, { from = 110, to: end = 46, fall = 26, decay = 5, hit = 0.4, tone = 1500, pan = 0, length = 1.6 } = {}) {
  let p = 0;
  const f = filter();
  play(to, at, length, gain, pan, (t) => {
    p += (TAU * (end + (from - end) * Math.exp(-t * fall))) / RATE;
    return Math.tanh((Math.sin(p) * Math.exp(-t * decay) + f(noise(), tone, 0.9).low * Math.exp(-t * 34) * hit) * 1.5) * Math.min(1, t * 900) * clamp((length - t) * 8) * 0.8;
  });
}
const taiko = (to, at, gain, pan = 0) => drum(to, at, gain, { from: 128, to: 58, fall: 20, decay: 5.5, hit: 0.75, tone: 950, pan });
const kick = (to, at, gain) => drum(to, at, gain, { from: 170, to: 45, fall: 40, decay: 8, hit: 0.35, tone: 3500, length: 0.7 });
const boom = (to, at, gain) => drum(to, at, gain, { from: 92, to: 29, fall: 5, decay: 1.5, hit: 0.5, tone: 420, length: 4.5 });

function snare(to, at, gain, pan = 0) {
  const f = filter();
  play(to, at, 0.5, gain, pan, (t) => (f(noise(), 2400, 0.8).band * Math.exp(-t * 15) * 1.1 + Math.sin(TAU * 188 * t) * Math.exp(-t * 26) * 0.5) * Math.min(1, t * 900) * 0.6);
}
function hat(to, at, gain, pan = 0, decay = 60) {
  const f = filter();
  play(to, at, 0.25, gain, pan, (t) => f(noise(), 9000, 0.9).high * Math.exp(-t * decay) * 0.3);
}
/** Cymbal: many clashing high partials over noise. `back` plays it in reverse, to lead into something. */
function cymbal(to, at, length, gain, { back = false, pan = 0 } = {}) {
  const bells = Array.from({ length: 26 }, () => ({ w: TAU * (2600 + 7800 * rnd() ** 1.4), p: rnd() * TAU, d: 0.7 + rnd() }));
  const l = filter();
  const r = filter();
  play(to, at, length, gain, pan, (t) => {
    const q = back ? length - t : t;
    const e = (back ? Math.exp(-q * (4.2 / length)) * smooth(0, 0.35, t / length) : Math.exp(-q * (4.6 / length)) * Math.min(1, t * 400)) * clamp((length - t) * 200);
    let m = 0;
    for (const b of bells) m += Math.sin(b.w * t + b.p) * Math.exp(-q * b.d * 0.9);
    return [(l(noise(), 6500, 1).high * 0.32 + m * 0.018) * e, (r(noise(), 6500, 1).high * 0.32 + m * 0.018) * e];
  });
}

/** Air: filtered noise whose colour and loudness follow two curves of 0..1. */
function air(to, at, length, gain, { colour, level, pan = () => 0, sharp = 0.5, wide = true }) {
  const l = filter();
  const r = filter();
  play(to, at, length, gain, 0, (t) => {
    const p = t / length;
    const c = colour(p);
    const a = noise();
    const b = wide ? noise() : a;
    const e = level(p);
    const x = pan(p);
    return [l(a, c, sharp).band * e * Math.sqrt(0.5 - x / 2) * 1.4, r(b, c, sharp).band * e * Math.sqrt(0.5 + x / 2) * 1.4];
  });
}
/** A tone that climbs, for the second before something happens. */
function riser(to, at, length, gain, from = 45, up = 24) {
  const voices = [-9, 0, 8].map((c) => saw(hz(from) * 2 ** (c / 1200)));
  const f = filter();
  play(to, at, length, gain, 0, (t) => {
    const p = t / length;
    let v = 0;
    voices.forEach((o, i) => { v += o(hz(from + up * p * p) * 2 ** (((i - 1) * 8) / 1200)); });
    return f(v * 0.2, 200 + 5200 * p ** 2.2, 0.5).low * p ** 1.7 * clamp((length - t) * 120);
  });
}
const bell = (to, note, at, gain, pan = 0, decay = 2.4) => {
  const w = TAU * hz(note);
  play(to, at, 4 / decay + 0.6, gain, pan, (t) => (Math.sin(w * t) * Math.exp(-t * decay) + 0.5 * Math.sin(w * 2.76 * t) * Math.exp(-t * decay * 1.9) + 0.28 * Math.sin(w * 5.4 * t) * Math.exp(-t * decay * 3.2)) * Math.min(1, t * 900) * 0.4);
};

// ---------- reverb: the sound convolved with a hall made of decaying noise ----------

function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (TAU / len) * (inverse ? 1 : -1);
    const half = len >> 1;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let k = 0; k < half; k++) { cos[k] = Math.cos(ang * k); sin[k] = Math.sin(ang * k); }
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const xr = re[b] * cos[k] - im[b] * sin[k];
        const xi = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
function reverb(dry, { seconds = 3, dark = 3200, wait = 0.025, amount = 0.3 }) {
  const size = 2 ** Math.ceil(Math.log2(N + seconds * RATE));
  for (let c = 0; c < 2; c++) {
    const hr = new Float64Array(size);
    const hi = new Float64Array(size);
    const f = filter();
    let energy = 0;
    for (let i = 0; i < seconds * RATE; i++) {
      const t = i / RATE;
      const v = f(noise(), dark * Math.exp((-t * 1.3) / seconds) + 300, 1).low * Math.exp((-6.9 * t) / seconds) * Math.min(1, t * 60);
      hr[Math.round(wait * RATE) + i] = v;
      energy += v * v;
    }
    const k = 1 / Math.sqrt(energy);
    const xr = new Float64Array(size);
    const xi = new Float64Array(size);
    for (let i = 0; i < N; i++) xr[i] = dry[c][i];
    fft(hr, hi, false);
    fft(xr, xi, false);
    for (let i = 0; i < size; i++) {
      const a = (xr[i] * hr[i] - xi[i] * hi[i]) * k;
      xi[i] = (xr[i] * hi[i] + xi[i] * hr[i]) * k;
      xr[i] = a;
    }
    fft(xr, xi, true);
    for (let i = 0; i < N; i++) dry[c][i] += xr[i] * amount;
  }
}
const mix = (to, from, gain = 1) => { for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) to[c][i] += from[c][i] * gain; };
/** Echoes that bounce between the sides. */
function echo(b, time, feedback, gain) {
  const d = Math.round(time * RATE);
  const el = new Float32Array(N);
  const er = new Float32Array(N);
  for (let i = d; i < N; i++) { el[i] = b[1][i - d] + er[i - d] * feedback; er[i] = b[0][i - d] + el[i - d] * feedback; }
  for (let i = 0; i < N; i++) { b[0][i] += el[i] * gain; b[1][i] += er[i] * gain; }
}
function duck(b, times, depth, seconds) {
  const g = new Float32Array(N).fill(1);
  for (const at of times) { const s = Math.round(at * RATE); for (let i = 0; i < seconds * RATE && s + i < N; i++) g[s + i] = Math.min(g[s + i], 1 - depth * (1 - smooth(0, 1, i / (seconds * RATE)))); }
  for (let i = 0; i < N; i++) { b[0][i] *= g[i]; b[1][i] *= g[i]; }
}

/** Rides a bus's level over the film: [second, gain] points, straight lines between them. */
function ride(b, points) {
  let k = 1;
  for (let i = 0; i < N; i++) {
    const t = i / RATE;
    while (k < points.length - 1 && t > points[k][0]) k++;
    const [t0, g0] = points[k - 1];
    const [t1, g1] = points[k];
    const g = g0 + (g1 - g0) * clamp((t - t0) / (t1 - t0));
    b[0][i] *= g;
    b[1][i] *= g;
  }
}
/** Loudness of each scene in dB, to balance by. */
function levels(name, b) {
  const cuts = [0, 6, 10, 14, 18, 20, 24, 28, 32, 36, 38, 40, 44, 48];
  console.log(name.padEnd(9), cuts.slice(1).map((end, i) => {
    let e = 0;
    for (let k = cuts[i] * RATE; k < end * RATE; k++) e += b[0][k] ** 2 + b[1][k] ** 2;
    return (10 * Math.log10(e / ((end - cuts[i]) * RATE * 2) + 1e-9)).toFixed(0).padStart(4);
  }).join(''));
}

// ==================== music ====================
// D minor until the world appears, then its relative major.
const D = { root: 38, chord: [50, 57, 60, 65, 69] };   // D F A C
const Bb = { root: 34, chord: [46, 53, 58, 62, 69] };
const F = { root: 41, chord: [53, 57, 60, 65, 72] };
const C = { root: 36, chord: [48, 55, 60, 64, 67] };
const Am = { root: 33, chord: [45, 52, 57, 60, 64] };
const Gm = { root: 31, chord: [43, 50, 58, 62, 65] };

const pads = bus();
const keys = bus();
const low = bus();
const drums = bus();
const tune = bus();

// 0-6: the fuse. One held note, and a question on the piano.
strings(pads, [38, 45], 0.5, 5.3, 0.5, { attack: 2.4, release: 0.5, bright: 700, swell: 0.9 });
strings(pads, [62, 65], 2.5, 3.3, 0.2, { attack: 2, release: 0.4, bright: 1500, swell: 1 });
for (const [at, note, g] of [[1.5, 74, 0.3], [2.0, 69, 0.26], [2.5, 77, 0.32], [3.5, 76, 0.3], [4.0, 72, 0.26], [4.5, 69, 0.3], [5.0, 74, 0.32], [5.5, 81, 0.34]]) piano(keys, note, at, g, (note - 74) / 22);
riser(pads, 4, 1.96, 0.34, 38, 24);
cymbal(drums, 4.3, 1.68, 0.5, { back: true });

// 6-10: the bulb. Warmth blooms when the filament holds.
boom(drums, 6, 0.55);
strings(pads, [38, 50, 57], 6, 2, 0.34, { attack: 0.3, release: 0.8, bright: 700 });
strings(pads, [...Bb.chord, 74], 8, 2, 0.62, { attack: 0.5, release: 0.6, bright: 2000, swell: 0.4 });
strings(pads, [57, 64, 65, 72], 7.1, 1.2, 0.34, { attack: 0.5, release: 0.7, bright: 1900 });
for (const [at, note] of [[7.12, 69], [7.5, 72], [7.75, 76], [8, 77], [8.5, 74], [9, 72], [9.25, 69], [9.5, 65]]) piano(keys, note, at, 0.34, (note - 71) / 18);
bass(low, 34, 8, 1.8, 0.4, 250);

// 10-18: the clockwork. A pattern in sixteenths over a ticking bass; every two seconds another layer.
[[10, D], [12, Bb], [14, F], [16, C]].forEach(([at, chord], bar) => {
  const figure = [0, 2, 4, 3, 1, 4, 2, 3, 0, 3, 4, 2, 1, 3, 4, 2];
  figure.forEach((k, i) => {
    const note = chord.chord[k] + (i % 8 === 6 ? 24 : 12);
    mallet(keys, note, at + i * 0.125, (0.2 + 0.05 * bar) * (i % 4 === 0 ? 1.25 : 0.85), i % 2 ? 0.45 : -0.45);
  });
  for (let i = 0; i < 8; i++) bass(low, chord.root + (i === 7 ? 12 : 0), at + i * 0.25, 0.17, 0.42 + 0.05 * bar, 500 + 260 * bar);
  strings(pads, chord.chord, at, 2, 0.3 + 0.09 * bar, { attack: 0.18, release: 0.35, bright: 900 + 550 * bar });
  if (bar >= 1) strings(pads, [chord.chord[4] + 12], at, 2, 0.1 + 0.05 * bar, { attack: 0.25, release: 0.3, bright: 2600 });
  for (let i = 0; i < 4; i++) {
    if (bar >= 1) taiko(drums, at + i * 0.5, (0.26 + 0.11 * bar) * (i === 0 ? 1.2 : 0.8), i % 2 ? 0.3 : -0.3);
    if (bar >= 2) taiko(drums, at + i * 0.5 + 0.375, 0.2, 0.2);
  }
  if (bar >= 1) for (let i = 0; i < 16; i++) hat(drums, at + i * 0.125, (i % 2 ? 0.14 : 0.24) * (0.6 + 0.2 * bar), i % 2 ? 0.35 : -0.2);
  if (bar >= 1) brass(low, [chord.root, chord.root + 12], at, 0.4, 0.26 + 0.07 * bar, 900);
});

// 18-20: the iris. The floor drops out; a roll, a climb, a breath.
strings(pads, [45, 57, 64, 69, 76], 18, 1.72, 0.44, { attack: 0.5, release: 0.08, bright: 3200, swell: 1.4 });
riser(pads, 18, 1.74, 0.62, 45, 31);
cymbal(drums, 18.2, 1.56, 0.85, { back: true });
for (let i = 0; i < 12; i++) taiko(drums, 18 + i * 0.125 + (i >= 8 ? 0.125 * (0) : 0), 0.13 + 0.035 * i, i % 2 ? 0.4 : -0.4);
for (let i = 0; i < 6; i++) snare(drums, 19 + i * 0.125, 0.1 + 0.05 * i, i % 2 ? 0.25 : -0.25);

// 20-28: the world. Everything, in the major.
const drop = [[20, F], [22, C], [24, D], [26, Bb]];
const kicks = [];
drop.forEach(([at, chord], bar) => {
  const quiet = bar === 3 ? 0.82 : 1;
  strings(pads, [...chord.chord, chord.chord[2] + 12, chord.chord[4] + 12], at, 2, 0.92 * quiet, { attack: 0.05, release: 0.5, bright: 3400 });
  strings(pads, [chord.root + 12, chord.root], at, 2, 0.5, { attack: 0.04, release: 0.4, bright: 900 });
  brass(low, [chord.root + 12, chord.root + 19, chord.root + 24], at, 1.5, 0.62 * quiet, 1900);
  for (const [b, note] of [[0, 0], [0.75, 0], [1, 12], [1.5, 0], [1.75, 7]]) bass(low, chord.root + note, at + b, 0.22, 0.62, 900);
  for (const b of [0, 0.75, 1.25]) { kick(drums, at + b, 0.85 * quiet); kicks.push(at + b); }
  for (const b of [0.5, 1.5]) { snare(drums, at + b, 0.62 * quiet); taiko(drums, at + b, 0.5, 0.15); }
  for (let i = 0; i < 16; i++) hat(drums, at + i * 0.125, i % 4 === 2 ? 0.42 : 0.2, i % 2 ? 0.4 : -0.3, i % 4 === 2 ? 22 : 60);
  [1, 2, 4, 2, 3, 4, 2, 4].forEach((k, i) => mallet(keys, chord.chord[k] + 24, at + i * 0.25, 0.15, i % 2 ? 0.6 : -0.6));
  if (bar === 1 || bar === 3) for (const [b, pan] of [[1.625, -0.5], [1.75, 0], [1.875, 0.5]]) taiko(drums, at + b, 0.5, pan);
});
boom(drums, 20, 1.0);
cymbal(drums, 20, 4.2, 1.05);
cymbal(drums, 24, 3, 0.7);
lead(tune, [[20, 72, 0.7], [20.75, 77, 0.45], [21.25, 79, 0.25], [21.5, 81, 0.45], [22, 79, 0.95], [23, 76, 0.45], [23.5, 72, 0.45],
  [24, 74, 0.7], [24.75, 77, 0.45], [25.25, 81, 0.25], [25.5, 84, 0.45], [26, 82, 0.95], [27, 81, 0.45], [27.5, 77, 0.45]], 0.5);

// 28-32: dusk. The drums stop; the piano has the tune now.
strings(pads, [...Gm.chord, 74], 28, 2, 0.5, { attack: 0.25, release: 0.8, bright: 1500 });
strings(pads, [...C.chord, 72], 30, 2, 0.46, { attack: 0.5, release: 0.9, bright: 1300 });
bass(low, 31, 28, 1.8, 0.4, 200);
bass(low, 36, 30, 1.8, 0.36, 200);
for (const [at, note, g] of [[28, 79, 0.42], [28.5, 77, 0.34], [29, 74, 0.44], [29.5, 70, 0.3], [30, 76, 0.4], [30.5, 72, 0.3], [31, 79, 0.36], [31.5, 72, 0.28]]) piano(keys, note, at, g, (note - 75) / 14);
for (const at of [28, 30]) piano(keys, at === 28 ? 43 : 48, at, 0.36, -0.2);
cymbal(drums, 30.4, 1.6, 0.4, { back: true });

// 32-38: orbit. Very little: a high held chord, a slow pulse under each line of text.
strings(pads, [50, 57, 64, 69, 76], 32, 3, 0.46, { attack: 1.1, release: 1.4, bright: 1500, swell: 0.4 });
strings(pads, [46, 58, 65, 69, 77], 35, 2.8, 0.6, { attack: 0.9, release: 0.25, bright: 2400, swell: 1 });
strings(pads, [81, 88], 33.6, 4, 0.16, { attack: 1.6, release: 0.4, bright: 3600, swell: 0.8 });
for (const [at, g] of [[33, 0.5], [34, 0.58], [35, 0.72]]) { boom(drums, at, g); bass(low, 26, at, 0.8, 0.36, 160); }
for (const [at, note] of [[33, 81], [33.25, 76], [33.5, 69], [34, 84], [34.25, 81], [34.5, 76], [35, 89], [35.25, 84], [35.5, 81], [35.75, 77]]) piano(keys, note, at, 0.26, (note - 80) / 12);
riser(pads, 36, 1.96, 0.5, 38, 24);
cymbal(drums, 36.2, 1.78, 0.75, { back: true });
for (let i = 0; i < 8; i++) taiko(drums, 37 + i * 0.125, 0.12 + 0.05 * i, i % 2 ? 0.4 : -0.4);

// 38-48: the name. Two seconds of gathering, the landing, and a long way down.
strings(pads, [46, 53, 58, 62, 65], 38, 1.9, 0.5, { attack: 0.5, release: 0.12, bright: 2600, swell: 1.2 });
cymbal(drums, 38.6, 1.38, 0.7, { back: true });
boom(drums, 40, 1.1);
kick(drums, 40, 0.9);
taiko(drums, 40, 0.8);
cymbal(drums, 40, 5.5, 1.1);
strings(pads, [41, 48, 53, 57, 60, 65, 69, 72, 77], 40, 4, 1.15, { attack: 0.03, release: 1.4, bright: 3600 });
brass(low, [29, 41, 48, 53], 40, 2.6, 0.85, 1900);
strings(pads, [46, 53, 58, 62, 65, 74], 44, 2, 0.6, { attack: 0.5, release: 1, bright: 1700 });
strings(pads, [41, 48, 53, 57, 60, 67, 72], 46, 0.9, 0.5, { attack: 0.6, release: 1.1, bright: 1200 });
lead(tune, [[40, 77, 0.95], [41, 79, 0.45], [41.5, 81, 0.45], [42, 84, 1.7]], 0.42);
for (const [at, note, g] of [[42, 84, 0.3], [42.5, 81, 0.3], [43, 77, 0.3], [43.5, 72, 0.28], [44, 74, 0.36], [44.5, 77, 0.3], [45, 81, 0.32], [45.5, 79, 0.28], [46, 77, 0.4]]) piano(keys, note, at, g, (note - 78) / 14);
piano(keys, 41, 46, 0.42, -0.2);
piano(keys, 53, 46, 0.3, 0);

ride(pads, [[0, 0.3], [4, 0.34], [5.9, 0.46], [6, 0.3], [9.9, 0.42], [10, 0.3], [14, 0.38], [18, 0.5], [19.7, 0.95], [20, 0.82], [27.9, 0.8], [28, 0.62], [32, 0.4], [35, 0.42], [37.9, 0.9], [38, 0.5], [39.9, 0.8], [40, 1], [48, 0.8]]);
duck(pads, kicks, 0.5, 0.3);
echo(tune, 0.375, 0.35, 0.32);
echo(keys, 0.375, 0.28, 0.16);
const music = bus();
reverb(pads, { seconds: 3.6, dark: 3600, amount: 0.42 });
reverb(keys, { seconds: 3.0, dark: 4200, amount: 0.4 });
reverb(tune, { seconds: 3.2, dark: 4200, amount: 0.42 });
reverb(drums, { seconds: 2.4, dark: 2600, amount: 0.2 });
for (const [name, b] of Object.entries({ pads, keys, low, drums, tune })) levels(name, b);
mix(music, pads, 0.95);
mix(music, keys, 1.35);
mix(music, low, 0.72);
mix(music, drums, 1.25);
mix(music, tune, 1.1);
levels('music', music);

// ==================== effects ====================
const near = bus();   // dry and close
const room = bus();   // placed in a space

// The strike, then fire eating along a cord, from left to right.
drum(near, 0.5, 0.7, { from: 240, to: 60, fall: 34, decay: 7, hit: 1.6, tone: 5200, length: 0.9 });
air(room, 0.48, 1.3, 0.8, { colour: (p) => 7200 - 4200 * p, level: (p) => Math.exp(-p * 5) * Math.min(1, p * 60) });
{
  const hp = filter();
  const body = filter();
  let snap = 0;
  play(near, 0.5, 5.5, 1.25, 0, (t) => {
    if (rnd() < (95 + 60 * Math.sin(t * 7)) / RATE) snap = 0.5 + 1.5 * rnd() ** 3;
    snap *= 0.9965;
    const hiss = hp(noise(), 5200, 0.9).high * (0.16 + 0.07 * Math.sin(t * 31) + 0.05 * Math.sin(t * 47));
    const crack = body(noise() * snap, 2600 + 1800 * Math.sin(t * 13), 0.5).band * 0.85;
    const e = Math.min(1, t * 20) * (0.75 + 0.5 * smooth(4, 5.5, t));
    const pan = -0.45 + 0.75 * (t / 5.5);
    return [(hiss + crack) * e * Math.sqrt(0.5 - pan / 2) * 1.4, (hiss + crack) * e * Math.sqrt(0.5 + pan / 2) * 1.4];
  });
}
air(room, 5.1, 0.9, 0.55, { colour: (p) => 400 + 6400 * p * p, level: (p) => p ** 2.4 });

// The filament: mains hum that follows its light, and the stutters.
{
  const heat = (t) => { const k = [[0, 0], [0.06, 0.5], [0.24, 0.08], [0.5, 0.1], [0.56, 0.66], [0.8, 0.18], [1, 0.22], [1.12, 0.9], [1.5, 0.8], [2.4, 1], [3.6, 0.7], [4, 0.2]]; for (let i = 1; i < k.length; i++) if (t <= k[i][0]) return k[i - 1][1] + ((k[i][1] - k[i - 1][1]) * (t - k[i - 1][0])) / (k[i][0] - k[i - 1][0]); return 0; };
  const f = filter();
  play(near, 6, 4, 0.34, 0, (t) => { const h = heat(t); const s = Math.sign(Math.sin(TAU * 100 * t)) * 0.5 + Math.sign(Math.sin(TAU * 200.7 * t)) * 0.25; return f(s + noise() * 0.12, 260 + 1900 * h * Math.exp(-t * 0.9), 0.4).low * h * (0.35 + 0.65 * Math.exp(-t * 0.8)); });
}
for (const [at, g] of [[6, 1], [6.5, 0.75], [7.06, 1]]) {
  air(room, at, 0.28, 1.5 * g, { colour: () => 4200 + 2600 * rnd(), level: (p) => Math.exp(-p * 7) * (rnd() > 0.45 ? 1 : 0.2), sharp: 0.35 });
  bell(room, 98, at, 0.1 * g, 0.2, 7);
}

// The clockwork: tick and tock on every eighth note, the train's weight under it.
for (let i = 0; i < 32; i++) {
  const at = 10 + i * 0.25;
  const far = i >= 16 ? 0.5 : 1;
  const tone = i % 2 ? 2350 : 3150;
  play(room, at, 0.14, 1.15 * far, i % 2 ? 0.3 : -0.3, (t) => (Math.sin(TAU * tone * t) * Math.exp(-t * 85) + 0.6 * Math.sin(TAU * tone * 2.31 * t) * Math.exp(-t * 130) + noise() * Math.exp(-t * 420) * 0.9) * 0.55);
  drum(room, at + 0.012, 0.34 * far, { from: 330, to: 190, fall: 60, decay: 30, hit: 0.8, tone: 1400, length: 0.2, pan: i % 2 ? -0.2 : 0.2 });
}
// The projector: a motor, and film pulled through the gate seven times a second.
{
  const f = filter();
  const g = filter();
  play(near, 13.9, 4.1, 0.72, 0.1, (t) => {
    const e = smooth(0, 0.5, t) * clamp((4.1 - t) * 6);
    const pull = (t * 7.16) % 1;
    const flap = Math.exp(-pull * 11);
    return (f(noise(), 1700, 0.6).band * (0.12 + 0.75 * flap) + g(Math.sin(TAU * 74 * t) + 0.5 * Math.sin(TAU * 148.6 * t) + noise() * 0.3, 420, 0.8).low * 0.25) * e * 0.8;
  });
}
air(room, 16.4, 1.6, 0.4, { colour: (p) => 300 + 3600 * p * p, level: (p) => p * p, pan: (p) => 0.6 - 0.6 * p });

// The iris: a stop on every eighth, each a little brighter, then the light.
for (let i = 0; i < 5; i++) {
  const at = 18.25 + i * 0.25;
  play(near, at, 0.3, 0.6, (i % 2 ? 1 : -1) * 0.25, (t) => (noise() * Math.exp(-t * 190) * 0.9 + (Math.sin(TAU * (2900 + i * 330) * t) + 0.6 * Math.sin(TAU * (4730 + i * 410) * t)) * Math.exp(-t * 32) * 0.22) * Math.min(1, t * 2000));
  air(near, at - 0.02, 0.12, 0.35, { colour: (p) => 3000 + 3500 * p + i * 300, level: (p) => Math.sin(Math.PI * p), sharp: 0.4 });
}
air(room, 19.35, 0.5, 0.7, { colour: (p) => 900 + 8200 * p, level: (p) => p ** 1.5 * clamp((1 - p) * 20) });

// The island heaves out of the sea.
air(room, 20, 3.4, 1.5, { colour: (p) => 170 + 420 * Math.sin(Math.PI * p), level: (p) => Math.sin(Math.PI * p ** 0.45) ** 1.4, sharp: 0.9 });
air(room, 20.02, 2.6, 0.55, { colour: (p) => 5200 - 3600 * p, level: (p) => Math.exp(-p * 2.6) * Math.min(1, p * 30) });
// Surf, then night air.
{
  const l = filter();
  const r = filter();
  play(near, 20.5, 11.5, 0.34, 0, (t) => { const s = 0.5 + 0.5 * Math.sin(TAU * 0.21 * t - 1); const e = smooth(0, 1.5, t) * clamp((11.5 - t) * 0.8) * (0.35 + 0.65 * s * s); return [l(noise(), 700 + 1500 * s, 0.9).band * e, r(noise(), 650 + 1500 * (0.5 + 0.5 * Math.sin(TAU * 0.21 * t - 0.4)), 0.9).band * e]; });
}
// Nine storeys land, one an eighth note apart, up a scale.
[41, 48, 53, 55, 57, 60, 65, 67, 72].forEach((note, i) => {
  const at = 22 + i * 0.25;
  drum(room, at, 0.5, { from: 260 + i * 16, to: 80 + i * 7, fall: 40, decay: 13, hit: 0.9, tone: 1300 + i * 160, length: 0.5, pan: -0.25 });
  mallet(room, note + 12, at, 0.42, -0.25);
  air(room, at - 0.28, 0.28, 0.34, { colour: (p) => 2600 - 1700 * p, level: (p) => p * p, pan: () => -0.25 });
});
// Trees and houses pop up.
for (let i = 0; i < 46; i++) {
  const p = rnd();
  const at = 21.4 + 2.7 * p;
  const f0 = 420 + 900 * rnd();
  play(room, at, 0.12, 0.17 + 0.08 * rnd(), -0.6 + 1.4 * p * rnd() + 0.2, (t) => Math.sin(TAU * (f0 * t + f0 * 4.5 * t * t)) * Math.exp(-t * 38) * Math.min(1, t * 500));
}
for (const [at, p, g] of [[22.6, -0.6, 0.5], [22.95, -0.5, 0.4], [24.9, 0.5, 0.45], [25.2, 0.55, 0.35], [26.7, -0.2, 0.3]]) {
  let ph = 0;
  play(room, at, 0.34, 0.12 * g, p, (t) => { ph += (TAU * (1500 + 900 * Math.sin(Math.PI * t * 2.9) - 400 * t)) / RATE; return (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.35 * Math.sin(3 * ph)) * Math.sin((Math.PI * t) / 0.34) ** 1.5; });
}
// A day goes by in two seconds.
air(room, 25.6, 3, 0.42, { colour: (p) => 380 + 1700 * Math.sin(Math.PI * p), level: (p) => Math.sin(Math.PI * p) ** 2, pan: (p) => 0.8 - 1.6 * p });
for (let i = 0; i < 26; i++) bell(room, [77, 81, 84, 88, 89][i % 5], 27.9 + ((i * 7) % 26) * 0.07, 0.03, (rnd() - 0.5) * 1.4, 9);
for (let k = 0; k < 10; k++) for (let c = 0; c < 3; c++) play(near, 28.7 + k * 0.33 + c * 0.045, 0.034, 0.028, k % 2 ? 0.7 : -0.65, (t) => Math.sin(TAU * (4300 + 120 * (k % 2)) * t) * Math.sin((Math.PI * t) / 0.034));
// The lamp: a heavy switch, a glow, and the beam going by.
drum(room, 28.98, 0.85, { from: 190, to: 54, fall: 30, decay: 6, hit: 1.1, tone: 2200, length: 1.2 });
for (const [note, d] of [[77, 0], [84, 0.02], [89, 0.05]]) bell(room, note, 29 + d, 0.22, (note - 83) / 12, 1.3);
for (const at of [29.7, 30.95]) air(room, at - 0.5, 1.1, 0.34, { colour: (p) => 500 + 900 * Math.sin(Math.PI * p), level: (p) => Math.sin(Math.PI * p) ** 2, pan: (p) => -0.9 + 1.8 * p, sharp: 0.7 });

// Orbit: almost silence, then the sun, then speed.
air(room, 31.6, 6, 0.75, { colour: () => 120, level: (p) => Math.sin(Math.PI * p) ** 0.6, sharp: 1 });
for (let i = 0; i < 18; i++) bell(room, [81, 84, 88, 93, 96, 100][(i * 5) % 6], 33.7 + i * 0.07, 0.08 + 0.004 * i, (rnd() - 0.5) * 1.6, 2);
air(room, 36.6, 1.42, 0.95, { colour: (p) => 240 + 7200 * p ** 2.2, level: (p) => p ** 2 * clamp((1 - p) * 30) });

// Forty-two thousand stars settle into a name.
for (let i = 0; i < 300; i++) {
  const p = rnd() ** 0.8;
  bell(room, [77, 81, 84, 86, 89, 93, 96, 98][Math.floor(rnd() * 8)], 38.15 + 1.75 * p, 0.02 + 0.035 * p, (p * 2 - 1) * 0.8 * (0.5 + rnd() * 0.5), 9);
}
air(room, 38, 2, 0.45, { colour: (p) => 900 + 3600 * p, level: (p) => Math.sin(Math.PI * p ** 0.7) ** 1.2, pan: (p) => 0.9 * Math.sin(p * 11) * (1 - p) });
drum(near, 40, 0.75, { from: 300, to: 50, fall: 32, decay: 4, hit: 1.2, tone: 2600, length: 1.6 });
for (const [note, g] of [[53, 0.3], [65, 0.22], [72, 0.2], [77, 0.18], [84, 0.1]]) bell(room, note, 40, g, (note - 68) / 24, 0.9);
air(room, 40, 2.4, 0.5, { colour: (p) => 4200 - 3400 * p, level: (p) => Math.exp(-p * 3.4) * Math.min(1, p * 60) });
for (let i = 0; i < 44; i++) { const q = rnd(); bell(room, [84, 89, 93, 96, 101][i % 5], 40.1 + 1.9 * q * q, 0.02 * (1 - q * 0.6), (rnd() - 0.5) * 1.7, 11); }
air(room, 42.2, 2.6, 0.2, { colour: (p) => 2200 + 2600 * Math.sin(Math.PI * p), level: (p) => Math.sin(Math.PI * p) ** 2, pan: (p) => -0.9 + 1.8 * p });

reverb(room, { seconds: 2.2, dark: 4200, amount: 0.34 });
const effects = bus();
mix(effects, near);
mix(effects, room);
levels('effects', effects);

// ==================== out ====================
function finish(b, file, target, name) {
  // Gentle saturation holds the peaks; a very low cut removes what no speaker can play.
  let hl = 0, hr = 0, pl = 0, pr = 0, peak = 0;
  const k = Math.exp((-TAU * 24) / RATE);
  for (let i = 0; i < N; i++) {
    const l = b[0][i], r = b[1][i];
    hl = k * (hl + l - pl); hr = k * (hr + r - pr); pl = l; pr = r;
    b[0][i] = hl; b[1][i] = hr;
    peak = Math.max(peak, Math.abs(hl), Math.abs(hr));
  }
  const drive = 1.5 / peak;
  const top = Math.tanh(1.5);
  const out = Buffer.alloc(44 + N * 4);
  out.write('RIFF', 0); out.writeUInt32LE(36 + N * 4, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) for (let c = 0; c < 2; c++) out.writeInt16LE(Math.round((Math.tanh(b[c][i] * drive) / top) * target * 32767), 44 + i * 4 + c * 2);
  writeFileSync(join(here, file), out);
  console.log(`${name}: peak before saturation ${peak.toFixed(2)}`);
}
finish(music, 'music.wav', 0.72, 'music');
finish(effects, 'effects.wav', 0.6, 'effects');
