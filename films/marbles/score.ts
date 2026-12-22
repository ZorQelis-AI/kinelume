// The sound of the machine, struck by the same numbers that move the marbles:
//   node --import tsx films/marbles/score.ts        writes films/marbles/audio/canon.m4a
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RATE, TAU, hz, mixInto, random, reverb, type Stereo } from '../../src/audio/dsp';
import { END, LANES, second } from './tune';

const LENGTH = 31, size = LENGTH * RATE;
const dry: Stereo = [new Float32Array(size), new Float32Array(size)], room: Stereo = [new Float32Array(size), new Float32Array(size)];
const put = (sound: Float32Array, at: number, gain: number, pan = 0, send = 0.3) => {
  const start = Math.round(at * RATE), l = Math.cos(((pan + 1) * Math.PI) / 4), r = Math.sin(((pan + 1) * Math.PI) / 4);
  mixInto(dry[0], sound, start, gain * l); mixInto(dry[1], sound, start, gain * r);
  mixInto(room[0], sound, start, gain * l * send); mixInto(room[1], sound, start, gain * r * send);
};
const make = (seconds: number, sample: (t: number) => number) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => sample(i / RATE));

/** A tuned bar: partials as an undercut wooden or metal bar has them, and the knock of the marble. */
function struck(pitch: number, low: boolean) {
  const f = hz(pitch), rng = random(pitch), long = low ? 1.3 : 2.4;
  const partials = low ? [[1, 1, 1.5], [3.98, 0.22, 7], [9.4, 0.06, 18]] : [[1, 1, 1.35], [3.99, 0.2, 3.4], [10.1, 0.05, 11]];
  let held = 0;
  return make(long, (t) => {
    let v = 0;
    for (const [ratio, level, fade] of partials) v += Math.sin(TAU * f * ratio! * t) * level! * Math.exp(-t * fade!);
    held += (rng() * 2 - 1 - held) * 0.35;
    return (v * 0.6 + held * 0.5 * Math.exp(-t * 260)) * Math.min(1, t * 1800) * Math.min(1, (long - t) * 12);
  });
}
const bank = new Map<string, Float32Array>();
const bar = (pitch: number, low: boolean) => { const key = `${pitch}${low}`; if (!bank.has(key)) bank.set(key, struck(pitch, low)); return bank.get(key)!; };

LANES.forEach((lane, l) => lane.entries.forEach((entry, n) => {
  for (const { beat, pitch, at } of lane.bars) {
    const strong = (entry + beat) % 4 === 0 ? 1 : (entry + beat) % 1 === 0 ? 0.86 : 0.72;
    put(bar(pitch, l === 1), second(entry + beat), (l ? 0.34 : n ? 0.24 : 0.4) * strong, at[0] / 6, l ? 0.25 : 0.4);
  }
  // Into the box at the bottom.
  const knock = random(entry + l);
  if (entry + lane.beats < END) put(make(0.16, (t) => (Math.sin(TAU * 190 * t) * 0.7 + (knock() * 2 - 1) * 0.25) * Math.exp(-t * 46)), second(entry + lane.beats), 0.16, lane.to[0] / 6, 0.2);
}));

// Under the canon, from the moment the others are let go: a slow bass and a held chord, D Bm G A, a bar each.
const CHORDS = [[38, 62, 66, 69], [35, 62, 66, 71], [31, 59, 62, 69], [33, 57, 64, 69]];
for (let b = 16; b < END; b += 4) {
  const [root, ...upper] = CHORDS[(b / 4) % 4]!, rise = Math.min(1, (b - 12) / 16);
  const low = hz(root!);
  for (const [at, gain] of [[0, 1], [2.5, 0.6]] as const) put(make(1.1, (t) => Math.tanh(1.6 * Math.sin(TAU * low * t)) * Math.exp(-t * 2.6) * Math.min(1, t * 300) * Math.min(1, (1.1 - t) * 20)), second(b + at), 0.26 * gain * (0.6 + 0.4 * rise), 0, 0.08);
  for (const [k, p] of upper.entries()) for (const side of [-1, 1]) {
    const f = hz(p) * (1 + side * 0.0016);
    put(make(2.5, (t) => (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2 * t + k)) * Math.min(1, t / 0.5) * Math.min(1, Math.max(0, (2.5 - t) / 0.55))), second(b), 0.028 * (0.5 + rise), side * 0.7, 0.6);
  }
  if (b >= 32) for (const k of [0, 1, 2, 3]) { let phase = 0; put(make(0.32, (t) => { phase += (TAU * (46 + 78 * Math.exp(-t * 34))) / RATE; return Math.sin(phase) * Math.exp(-t * 11); }), second(b + k), 0.4, 0, 0.02); }
}
// The last landing: the home chord, on everything at once.
for (const [p, gain] of [[26, 0.5], [38, 0.45], [50, 0.4], [62, 0.34], [66, 0.24], [69, 0.24], [74, 0.24], [78, 0.18], [86, 0.1]] as const) put(p < 45 ? make(5, (t) => Math.sin(TAU * hz(p) * t) * Math.exp(-t * 0.8) * Math.min(1, t * 200)) : bar(p, false), second(END), gain, (p % 5) / 5 - 0.4, 0.8);

const wet = reverb(room, { size: 0.72, damp: 0.3 });
const out = new Float32Array(size * 2);
let peak = 0;
for (let i = 0; i < size; i++) for (const c of [0, 1] as const) {
  const v = (dry[c][i]! + wet[c][i]! * 0.9) * Math.min(1, (LENGTH - i / RATE) / 1.5);
  out[i * 2 + c] = v; peak = Math.max(peak, Math.abs(v));
}
for (let i = 0; i < out.length; i++) out[i]! *= 0.8 / peak;
const file = fileURLToPath(new URL('audio/canon.m4a', import.meta.url));
const { status, stderr } = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', '-', '-c:a', 'aac', '-b:a', '192k', file], { input: Buffer.from(out.buffer) });
if (status) throw new Error(String(stderr));
console.log(`${file}, peak before levelling ${peak.toFixed(2)}`);
