// Effects on a sound, one after another, as on a mixing desk: filters, a compressor, a gate, warmth, echoes and rooms;
// ready-made chains by name; and stretching sound in time without changing its pitch.
import { sourceTime, type Speed } from '../shared/timemap';
import type { AudioEffect, ChainName } from '../shared/types';
import { Filter, padded, pingPong, RATE, reverb, TAU, type Stereo } from './dsp';

/** Chains for common jobs. */
export const CHAINS: Record<ChainName, AudioEffect[]> = {
  voice: [{ type: 'highpass', hz: 85 }, { type: 'peak', hz: 300, gain: -2.5, q: 1 }, { type: 'compressor', threshold: -22, ratio: 3, attack: 0.006, release: 0.14 }, { type: 'highshelf', hz: 4500, gain: 2.5 }, { type: 'deesser' }, { type: 'limiter', ceiling: -1.5 }],
  narrator: [{ type: 'highpass', hz: 65 }, { type: 'lowshelf', hz: 160, gain: 2.5 }, { type: 'peak', hz: 420, gain: -3, q: 1 }, { type: 'compressor', threshold: -24, ratio: 3.5, attack: 0.008, release: 0.18 }, { type: 'saturate', amount: 0.12 }, { type: 'highshelf', hz: 6000, gain: 2 }, { type: 'deesser' }, { type: 'reverb', seconds: 0.7, size: 0.3, mix: 0.07 }, { type: 'limiter', ceiling: -1.5 }],
  broadcast: [{ type: 'highpass', hz: 90 }, { type: 'peak', hz: 250, gain: -2, q: 1.2 }, { type: 'compressor', threshold: -26, ratio: 5, attack: 0.003, release: 0.1 }, { type: 'peak', hz: 3200, gain: 3, q: 0.8 }, { type: 'saturate', amount: 0.2 }, { type: 'deesser' }, { type: 'limiter', ceiling: -1.5 }],
  telephone: [{ type: 'highpass', hz: 420, q: 1 }, { type: 'highpass', hz: 420 }, { type: 'lowpass', hz: 3000, q: 1 }, { type: 'lowpass', hz: 3000 }, { type: 'saturate', amount: 0.5 }, { type: 'compressor', threshold: -20, ratio: 6 }],
  radio: [{ type: 'highpass', hz: 300 }, { type: 'lowpass', hz: 4200 }, { type: 'peak', hz: 1700, gain: 5, q: 0.9 }, { type: 'saturate', amount: 0.6 }, { type: 'crush', bits: 9, hold: 2 }],
  underwater: [{ type: 'lowpass', hz: 480, q: 1.1 }, { type: 'chorus', hz: 0.35, depth: 0.004, mix: 0.5 }, { type: 'reverb', seconds: 2.2, size: 0.8, damp: 900, mix: 0.4 }],
  'next room': [{ type: 'lowpass', hz: 700 }, { type: 'reverb', seconds: 0.8, size: 0.5, damp: 1200, mix: 0.35 }],
  hall: [{ type: 'reverb', seconds: 2.8, size: 0.9, damp: 5200, mix: 0.32 }],
  cave: [{ type: 'delay', seconds: 0.24, feedback: 0.35, mix: 0.25 }, { type: 'reverb', seconds: 4.5, size: 1, damp: 3000, mix: 0.45 }],
  tape: [{ type: 'saturate', amount: 0.35 }, { type: 'lowpass', hz: 9000 }, { type: 'chorus', hz: 0.7, depth: 0.0012, mix: 0.4 }, { type: 'lowshelf', hz: 120, gain: 2 }],
};
export const EFFECT_TYPES = ['highpass', 'lowpass', 'peak', 'lowshelf', 'highshelf', 'compressor', 'gate', 'limiter', 'deesser', 'saturate', 'crush', 'delay', 'reverb', 'chorus', 'width'] as const;

const level = (db: number) => 10 ** (db / 20), db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
/** A number that may be a curve over time: [seconds, value] points. */
const over = (v: number | [number, number][], t: number) => {
  if (typeof v === 'number') return v;
  let i = 0;
  while (i < v.length - 1 && t >= v[i + 1]![0]) i++;
  const [t0, a] = v[i]!, next = v[i + 1];
  return t <= t0 || !next ? a : a + ((next[1] - a) * (t - t0)) / Math.max(1e-6, next[0] - t0);
};

/** The gain that keeps a sound in order: it follows the louder of both sides, so that the picture does not wander. */
function follow([l, r]: Stereo, attack: number, release: number, gain: (level: number) => number, hear: (l: number, r: number) => number = (a, b) => Math.max(Math.abs(a), Math.abs(b))) {
  const [up, down] = [Math.exp(-1 / (attack * RATE)), Math.exp(-1 / (release * RATE))];
  let now = 0;
  for (let i = 0; i < l.length; i++) {
    const x = hear(l[i]!, r[i]!);
    now = x + (now - x) * (x > now ? up : down);
    const g = gain(now);
    l[i]! *= g; r[i]! *= g;
  }
}

function apply(sound: Stereo, e: AudioEffect): Stereo {
  const n = sound[0].length, seconds = n / RATE;
  switch (e.type) {
    case 'highpass': case 'lowpass':
      for (const c of sound) { const f = new Filter(over(e.hz, 0), e.q ?? 0.7071); for (let i = 0; i < n; i++) { if (typeof e.hz !== 'number' && i % 32 === 0) f.set(over(e.hz, i / RATE), e.q ?? 0.7071); f.run(c[i]!); c[i] = e.type === 'highpass' ? f.high : f.low; } }
      return sound;
    case 'peak': case 'lowshelf': case 'highshelf': {
      const g = level(e.gain) - 1;
      for (const c of sound) { const f = new Filter(e.hz, e.type === 'peak' ? e.q ?? 1 : 0.7071); for (let i = 0; i < n; i++) { f.run(c[i]!); c[i]! += g * (e.type === 'peak' ? f.band : e.type === 'lowshelf' ? f.low : f.high); } }
      return sound;
    }
    case 'compressor': {
      const { threshold = -20, ratio = 4, attack = 0.005, release = 0.12, knee = 6 } = e;
      const less = (x: number) => { const o = db(x) - threshold; return o <= -knee / 2 ? 0 : o < knee / 2 ? ((1 / ratio - 1) * (o + knee / 2) ** 2) / (2 * knee) : (1 / ratio - 1) * o; };
      // Made up for by half of what the threshold itself would lose, unless told otherwise.
      const makeup = level(e.makeup ?? -(1 / ratio - 1) * threshold * -0.5);
      follow(sound, attack, release, (x) => level(less(x)) * makeup);
      return sound;
    }
    case 'gate': { const { threshold = -45, range = -30, attack = 0.002, release = 0.15 } = e; follow(sound, attack, release, (x) => (db(x) >= threshold ? 1 : level(Math.max(range, (db(x) - threshold) * 3)))); return sound; }
    case 'limiter': {
      const top = level(e.ceiling ?? -1), ahead = Math.round(0.004 * RATE), [l, r] = sound, down = Math.exp(-1 / ((e.release ?? 0.06) * RATE));
      let g = 1;
      // Looks ahead: the gain is down before the peak is there.
      const peaks = new Float32Array(n);
      for (let i = 0; i < n; i++) peaks[i] = Math.max(Math.abs(l[i]!), Math.abs(r[i]!));
      const need = new Float32Array(n).fill(1);
      for (let i = 0; i < n; i++) if (peaks[i]! > top) { const want = top / peaks[i]!; for (let k = Math.max(0, i - ahead); k <= i; k++) { const ease = want + (1 - want) * ((i - k) / ahead) ** 2; if (ease < need[k]!) need[k] = ease; } }
      for (let i = 0; i < n; i++) { g = Math.min(need[i]!, 1 + (g - 1) * down); l[i]! *= g; r[i]! *= g; }
      return sound;
    }
    case 'deesser': {
      const { hz = 7000, threshold = -30 } = e, [l, r] = sound, [a, b] = [new Filter(hz, 0.8), new Filter(hz, 0.8)], fast = Math.exp(-1 / (0.001 * RATE)), slow = Math.exp(-1 / (0.05 * RATE));
      let now = 0;
      for (let i = 0; i < n; i++) {
        a.run(l[i]!); b.run(r[i]!);
        // The band round the hiss is in step with the sound itself, so that taking it away takes the hiss away.
        const x = Math.max(Math.abs(a.band), Math.abs(b.band));
        now = x + (now - x) * (x > now ? fast : slow);
        const cut = 1 - level(Math.min(0, (threshold - db(now)) * 0.6));
        l[i]! -= a.band * cut; r[i]! -= b.band * cut;
      }
      return sound;
    }
    case 'saturate': { const k = 1 + (e.amount ?? 0.3) * 8, even = Math.tanh(k); for (const c of sound) for (let i = 0; i < n; i++) { const x = c[i]!; c[i] = (Math.tanh(k * (x + 0.04 * k * x * x)) / even) * (0.55 + 0.45 / k ** 0.5); } return sound; }
    case 'crush': { const { bits = 8 } = e, hold = Math.round(e.hold ?? 1), steps = 2 ** (bits - 1); for (const c of sound) { let last = 0; for (let i = 0; i < n; i++) { if (i % hold === 0) last = Math.round(c[i]! * steps) / steps; c[i] = last; } } return sound; }
    case 'delay': { const { seconds: gap = 0.3, feedback = 0.35, mix = 0.3 } = e, out: Stereo = [padded(sound[0], gap * 6), padded(sound[1], gap * 6)]; pingPong(out, gap, feedback, mix); return out; }
    case 'reverb': {
      const { mix = 0.25 } = e, room = reverb([padded(sound[0], e.seconds), padded(sound[1], e.seconds)], { seconds: e.seconds, size: e.size, damp: e.damp, before: e.before });
      return room.map((wet, c) => { const dry = sound[c]!, out = new Float32Array(wet.length); for (let i = 0; i < out.length; i++) out[i] = (dry[i] ?? 0) * (1 - mix * 0.5) + wet[i]! * mix; return out; }) as Stereo;
    }
    case 'chorus': {
      const { hz = 0.8, depth = 0.003, mix = 0.5 } = e;
      return sound.map((c, side) => { const out = new Float32Array(n); for (let i = 0; i < n; i++) { const at = i - (0.012 + depth * Math.sin(TAU * hz * (i / RATE) + side * 1.6)) * RATE, k = Math.floor(at), f = at - k; out[i] = c[i]! * (1 - mix * 0.5) + ((c[k] ?? 0) * (1 - f) + (c[k + 1] ?? 0) * f) * mix; } return out; }) as Stereo;
    }
    case 'width': { const [l, r] = sound, w = e.amount; for (let i = 0; i < n; i++) { const m = (l[i]! + r[i]!) / 2, s = ((l[i]! - r[i]!) / 2) * w; l[i] = m + s; r[i] = m - s; } return sound; }
    default: throw new Error(`There is no sound effect of type "${(e as { type: string }).type}" for \`fx\`. Use ${EFFECT_TYPES.join(', ')}, or a chain: ${Object.keys(CHAINS).join(', ')} (${seconds.toFixed(1)} s of sound).`);
  }
}
/** What each setting may be. Outside of this a filter howls, an echo grows for ever, or nothing is heard at all. */
const RANGES: Record<string, [least: number, most: number]> = {
  hz: [0.01, 24000], q: [0.05, 100], gain: [-60, 40], threshold: [-120, 0], ratio: [1, 1000], knee: [0, 60], makeup: [-60, 40], range: [-120, 0], ceiling: [-60, 0], attack: [0, 10], release: [0, 10],
  bits: [1, 24], hold: [1, 4800], feedback: [0, 0.98], mix: [0, 2], size: [0, 2], damp: [20, 24000], before: [0, 2], depth: [0, 0.05], amount: [0, 4],
};
/** One value that is not a number would silence the whole mix, and an echo of an hour would fill the memory: better said. */
function sensible(e: AudioEffect): AudioEffect {
  const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  for (const [name, v] of Object.entries(e)) {
    const [least, most] = RANGES[name] ?? [-Infinity, Infinity];
    if (number(v) && !((v as number) >= least && (v as number) <= most)) throw new Error(`"${name}" of the sound effect "${e.type}" is ${v}: use ${least} to ${most}.`);
    if (name === 'type' || v === undefined || number(v) || (name === 'hz' && Array.isArray(v) && v.length && v.every((p) => Array.isArray(p) && number(p[0]) && number(p[1])))) continue;
    throw new Error(`"${name}" of the sound effect "${e.type}" is ${JSON.stringify(v)}: use a number${name === 'hz' ? ', or [seconds, hz] points' : ''}.`);
  }
  if ((e.type === 'delay' || e.type === 'reverb') && e.seconds !== undefined && !(e.seconds > 0 && e.seconds <= (e.type === 'delay' ? 5 : 30))) throw new Error(`"seconds" of the sound effect "${e.type}" is ${e.seconds}: use up to ${e.type === 'delay' ? 5 : 30}.`);
  return e;
}
/** Runs a sound through its effects. The result may be longer: echoes ring on. */
export function chained(sound: Stereo, fx: ChainName | AudioEffect | (ChainName | AudioEffect)[]): Stereo {
  let out: Stereo = [sound[0].slice(), sound[1].slice()];
  for (const one of Array.isArray(fx) ? fx : [fx]) {
    if (typeof one === 'string' && !Object.hasOwn(CHAINS, one)) throw new Error(`There is no effect chain "${one}". Chains: ${Object.keys(CHAINS).join(', ')}.`);
    for (const e of typeof one === 'string' ? CHAINS[one] : [one]) out = apply(out, sensible(e));
  }
  return out;
}

/** Plays a sound along a time map. `from` is where the clip starts in the file and `origin` where `clip` itself does. */
export function timed(clip: Stereo, origin: number, from: number, speed: Speed, seconds: number, keepPitch: boolean): Stereo {
  const n = Math.round(seconds * RATE), size = clip[0].length;
  const place = (i: number) => (sourceTime(i / RATE, from, speed) - origin) * RATE;
  if (!keepPitch) {
    return clip.map((c) => {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = place(i), k = Math.floor(x), f = x - k, step = Math.abs(place(i + 1) - x); out[i] = step < 0.02 ? 0 : (c[k] ?? 0) * (1 - f) + (c[k + 1] ?? 0) * f; }
      return out;
    }) as Stereo;
  }
  // Short overlapping pieces, each taken from near where it should be, shifted so that its waves join the last one's (WSOLA).
  const hop = Math.round(0.012 * RATE), window = hop * 2, search = Math.round(0.009 * RATE), [l, r] = clip, out: Stereo = [new Float32Array(n + window), new Float32Array(n + window)];
  const shape = Float32Array.from({ length: window }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / window)), mono = (i: number) => (l[i] ?? 0) + (r[i] ?? 0);
  let next = Math.round(place(0));
  for (let at = 0; at < n; at += hop) {
    const want = Math.round(place(at));
    let best = want;
    if (at > 0 && want !== next) {
      let top = -Infinity;
      for (let d = -search; d <= search; d += 4) { let s = 0, e = 1e-9; for (let i = 0; i < hop; i += 4) { const x = mono(want + d + i); s += x * mono(next + i); e += x * x; } const like = s / Math.sqrt(e); if (like > top) { top = like; best = want + d; } }
      const rough = best;
      for (let d = -3; d <= 3; d++) { let s = 0, e = 1e-9; for (let i = 0; i < hop; i += 2) { const x = mono(rough + d + i); s += x * mono(next + i); e += x * x; } const like = s / Math.sqrt(e); if (like > top) { top = like; best = rough + d; } }
    }
    for (let i = 0; i < window; i++) { const k = best + i; if (k < 0 || k >= size) continue; const w = at === 0 && i < hop ? 1 : shape[i]!; out[0][at + i]! += l[k]! * w; out[1][at + i]! += r[k]! * w; }
    next = best + hop;
  }
  return [out[0].slice(0, n), out[1].slice(0, n)];
}
