// Small building blocks for generated sound: random numbers, reverb and delay.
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

/** A comb filter with a low-pass in its feedback path, which makes the tail darker as it fades. */
function comb(input: Float32Array, delay: number, feedback: number, damp: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(input.length);
  const buffer = new Float32Array(delay);
  let at = 0;
  let store = 0;
  for (let i = 0; i < input.length; i++) {
    const y = buffer[at]!;
    store = y * (1 - damp) + store * damp;
    buffer[at] = input[i]! + store * feedback;
    if (++at >= delay) at = 0;
    out[i] = y;
  }
  return out;
}

function allpass(input: Float32Array, delay: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(input.length);
  const buffer = new Float32Array(delay);
  let at = 0;
  for (let i = 0; i < input.length; i++) {
    const held = buffer[at]!;
    out[i] = held - input[i]!;
    buffer[at] = input[i]! + held * 0.5;
    if (++at >= delay) at = 0;
  }
  return out;
}

const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASSES = [556, 441, 341, 225];

/**
 * Reverb in the Schroeder–Moorer style (parallel combs into series all-passes). Returns only the
 * wet signal, so callers decide how much of it to add. `size` 0–1 sets the tail, `damp` 0–1 how
 * quickly it darkens. The input should already have room for the tail.
 */
export function reverb([left, right]: Stereo, { size = 0.7, damp = 0.35 } = {}): Stereo {
  const scale = RATE / 44100;
  const feedback = 0.7 + 0.26 * size;
  const channel = (input: Float32Array, spread: number) => {
    let wet = new Float32Array(input.length);
    for (const delay of COMBS) {
      const tail = comb(input, Math.round((delay + spread) * scale), feedback, damp);
      for (let i = 0; i < wet.length; i++) wet[i]! += tail[i]! * 0.125;
    }
    for (const delay of ALLPASSES) wet = allpass(wet, Math.round((delay + spread) * scale));
    return wet;
  };
  return [channel(left, 0), channel(right, 23)];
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
