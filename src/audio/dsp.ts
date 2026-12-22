// Small building blocks for generated sound: random numbers, filters, oscillators, rooms, echoes and loudness.
export const RATE = 48000;
export const TAU = Math.PI * 2;
export type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export const silence = (length: number): Stereo => [new Float32Array(Math.max(0, length)), new Float32Array(Math.max(0, length))];

/** A state-variable filter that stays stable while its cutoff moves. After `run`, `low`, `band` and `high` hold the three outputs. */
export class Filter {
  low = 0; band = 0; high = 0;
  private one = 0; private two = 0; private g = 0; private k = 1; private a = 1;
  constructor(cutoff = 1000, q = 0.7071) { this.set(cutoff, q); }
  set(cutoff: number, q = 0.7071) {
    this.g = Math.tan((Math.PI * Math.min(Math.max(cutoff, 5), RATE * 0.45)) / RATE);
    this.k = 1 / q;
    this.a = 1 / (1 + this.g * (this.g + this.k));
  }
  run(input: number) {
    // Never quite zero: numbers that fade away for ever become so small that a processor takes a hundred times as long.
    const x = input + 1e-18, rest = x - this.two, v1 = this.a * (this.one + this.g * rest), v2 = this.two + this.g * v1;
    this.one = 2 * v1 - this.one; this.two = 2 * v2 - this.two;
    this.low = v2; this.band = v1 * this.k; this.high = x - this.k * v1 - v2;
    return v2;
  }
}

/** Runs a whole signal through a filter, in place. */
export function filtered(signal: Float32Array, kind: 'low' | 'band' | 'high', cutoff: number, q = 0.7071) {
  const filter = new Filter(cutoff, q);
  for (let i = 0; i < signal.length; i++) { filter.run(signal[i]!); signal[i] = filter[kind]; }
  return signal;
}

/** Rounds the corner of a wave's jump, so that it does not fold back as noise. `phase` 0 to 1, `step` its advance per sample. */
const corner = (phase: number, step: number) => {
  if (phase < step) { const x = phase / step; return x + x - x * x - 1; }
  if (phase > 1 - step) { const x = (phase - 1) / step; return x * x + x + x + 1; }
  return 0;
};
export type Shape = 'sine' | 'triangle' | 'saw' | 'square' | 'pulse';
export function wave(shape: Shape, phase: number, step: number): number {
  switch (shape) {
    case 'sine': return Math.sin(TAU * phase);
    case 'triangle': return 1 - 4 * Math.abs(phase - 0.5);
    case 'saw': return 2 * phase - 1 - corner(phase, step);
    case 'square': case 'pulse': {
      const width = shape === 'square' ? 0.5 : 0.22, other = phase + 1 - width - Math.floor(phase + 1 - width);
      return (phase < width ? 1 : -1) + corner(phase, step) - corner(other, step) + (1 - 2 * width);
    }
  }
}

export interface RoomSpec {
  /** How long it rings: seconds until the sound has fallen by 60 dB. */
  seconds: number;
  /** How large it feels, 0 to 1: the distance between its echoes. */
  size?: number;
  /** Above this frequency (Hz) the walls swallow the sound. */
  damp?: number;
  /** Seconds before the room answers. */
  before?: number;
}
const LINES = [1433, 1601, 1867, 2053, 2251, 2399, 2617, 2797];

/**
 * The answer of a room to a sound (without the sound itself): eight delays that feed one another, each losing its highs
 * at every turn, two of them drifting a little so that no tone is favoured. The input should have room for the tail.
 */
export function reverb(input: Stereo, { seconds, size = 0.6, damp = 5200, before = 0.012 }: RoomSpec): Stereo {
  const length = input[0].length, out = silence(length), scale = 0.45 + 1.1 * size;
  const delays = LINES.map((d) => Math.round(d * scale)), longest = Math.max(...delays) + 64;
  const mask = 2 ** Math.ceil(Math.log2(longest)) - 1, lines = delays.map(() => new Float32Array(mask + 1));
  const gains = delays.map((d) => 10 ** ((-3 * d) / (seconds * RATE))), held = new Float64Array(8), read = new Float64Array(8);
  const loss = Math.exp((-TAU * Math.min(damp, 20000)) / RATE), wait = Math.round(before * RATE);
  // The sound is smeared first, so that a click does not come back as a row of clicks.
  const smear = [[142, 107], [379, 277], [557, 463]].map(([a, b]) => [a!, b!].map((d) => ({ d, line: new Float32Array(1024), at: 0 })));
  const spread = (x: number, side: 0 | 1) => {
    for (const pair of smear) {
      const s = pair[side]!, back = s.line[(s.at - s.d) & 1023]!, now = x + back * -0.62;
      s.line[s.at] = now; s.at = (s.at + 1) & 1023;
      x = back + now * 0.62;
    }
    return x;
  };
  for (let i = 0; i < length; i++) {
    const l = spread(i >= wait ? input[0][i - wait]! + 1e-18 : 0, 0), r = spread(i >= wait ? input[1][i - wait]! + 1e-18 : 0, 1);
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      let y: number;
      if (k === 2 || k === 5) {
        const drift = 12 + 10 * Math.sin((TAU * (k === 2 ? 0.61 : 0.83) * i) / RATE), whole = Math.floor(drift), part = drift - whole, at = i - delays[k]! - whole;
        y = lines[k]![at & mask]! * (1 - part) + lines[k]![(at - 1) & mask]! * part;
      } else y = lines[k]![(i - delays[k]!) & mask]!;
      held[k] = y + (held[k]! - y) * loss;
      read[k] = held[k]! * gains[k]!;
      sum += read[k]!;
    }
    sum *= 0.25;
    for (let k = 0; k < 8; k++) lines[k]![i & mask] = read[k]! - sum + (k % 2 ? r : l) * 0.5;
    out[0][i] = (read[0]! - read[3]! + read[4]! - read[7]!) * 0.7;
    out[1][i] = (read[1]! - read[2]! + read[5]! - read[6]!) * 0.7;
  }
  return out;
}

/** Zero-padded copy, to leave room for a reverb or delay tail. */
export function padded(signal: Float32Array, seconds: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(signal.length + Math.round(seconds * RATE));
  out.set(signal);
  return out;
}

/** Echoes that alternate between the ears. Adds to the signal in place. */
export function pingPong([left, right]: Stereo, delaySeconds: number, feedback: number, mix: number) {
  const delay = Math.max(1, Math.round(delaySeconds * RATE));
  const echoL = new Float32Array(left.length);
  const echoR = new Float32Array(right.length);
  for (let i = delay; i < left.length; i++) {
    // What reaches one side comes from the other side's last echo, so repeats bounce across.
    echoL[i] = (right[i - delay]! * mix + echoR[i - delay]!) * feedback;
    echoR[i] = (left[i - delay]! * mix + echoL[i - delay]!) * feedback;
  }
  for (let i = 0; i < left.length; i++) {
    left[i]! += echoL[i]!;
    right[i]! += echoR[i]!;
  }
}

/** Mixes `from` into `into` at an offset, with a gain. */
export function mixInto(into: Float32Array, from: Float32Array, start = 0, gain = 1) {
  for (let i = 0; i < from.length && i + start < into.length; i++) into[i + start]! += from[i]! * gain;
}

/** The loudness of a sound in LUFS, as broadcasters measure it (ITU-R BS.1770: K-weighted, with quiet passages left out). */
export function loudnessOf(sound: Stereo): number {
  const block = Math.round(RATE * 0.1), blocks = new Float64Array(Math.max(1, Math.floor(sound[0].length / block)));
  for (const channel of sound) {
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0;
    for (let n = 0; n < blocks.length; n++) {
      let sum = 0;
      for (let i = n * block; i < (n + 1) * block; i++) {
        const x = channel[i]! + 1.69065929318241 * a1 - 0.73248077421585 * a2, y = 1.53512485958697 * x - 2.69169618940638 * a1 + 1.19839281085285 * a2;
        a2 = a1; a1 = x;
        const v = y + 1.99004745483398 * b1 - 0.99007225036621 * b2, z = v - 2 * b1 + b2;
        b2 = b1; b1 = v;
        sum += z * z;
      }
      blocks[n]! += sum / block;
    }
  }
  // Windows of 0.4 s, one every 0.1 s.
  const windows = Array.from({ length: Math.max(1, blocks.length - 3) }, (_, n) => (blocks[n]! + (blocks[n + 1] ?? 0) + (blocks[n + 2] ?? 0) + (blocks[n + 3] ?? 0)) / Math.min(4, blocks.length));
  const level = (power: number) => -0.691 + 10 * Math.log10(Math.max(power, 1e-12));
  const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  const heard = windows.filter((w) => level(w) > -70), floor = level(mean(heard)) - 10;
  return level(mean(heard.filter((w) => level(w) > floor)));
}
