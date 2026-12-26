// Plays a score (kinelume/score): every track note by note, then its own colour, place, echo and level over time, then the
// room they all share.
import type { Curve, Score, ScoreTrack } from '../score';
import { EFFECTS, type EffectInfo } from '../score/effects';
import { LEVELS } from './levels';
import { Filter, RATE, filtered, loudnessOf, random, reverb, silence, type Stereo } from './dsp';
import { effect } from './effects';
import { voice } from './voices';

/** How loud a finished score is (LUFS), so that the gain of a Music element means the same for any of them. */
const LEVEL = -17;

/** The value of a curve at a moment. */
function along(curve: Curve): (t: number) => number {
  let k = 0;
  return (t) => {
    while (k < curve.length - 1 && t >= curve[k + 1]![0]) k++;
    const [t0, v0] = curve[k]!, next = curve[k + 1];
    if (t <= t0 || !next) return v0;
    return v0 + ((next[1] - v0) * (t - t0)) / Math.max(1e-6, next[0] - t0);
  };
}

/** A recording at another pitch: played faster or slower, with a curve through four samples. */
export function resampled(sound: Stereo, ratio: number): Stereo {
  if (Math.abs(ratio - 1) < 1e-6) return sound;
  const length = Math.floor(sound[0].length / ratio), out = silence(length);
  for (const c of [0, 1] as const) {
    const x = ratio > 1.05 ? filtered(sound[c].slice(), 'low', (RATE * 0.45) / ratio) : sound[c];
    for (let i = 0; i < length; i++) {
      const at = i * ratio, k = Math.floor(at), f = at - k, a = x[k - 1] ?? 0, b = x[k] ?? 0, d = x[k + 1] ?? 0, e = x[k + 2] ?? 0;
      out[c][i] = b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)));
    }
  }
  return out;
}

function trackSound(track: ScoreTrack, seed: number, length: number, hits: Map<string, number[]>, sample: Stereo | null): Stereo {
  const out = silence(length), rng = random(seed), made = new Map<string, Stereo>(), own = track.instrument !== 'sample' && track.instrument !== 'effect' ? track.instrument : null, drum = !!own && LEVELS[own][1];
  let before: { pitch: number; end: number } | null = null;
  track.notes.forEach(([at, written, pitch, velocity], n) => {
    // What lies past the end is not worked out (a drone may be written to last for ever).
    const seconds = Math.min(written, Math.max(0.01, length / RATE - at + 2));
    // Nobody plays exactly on time or equally hard twice.
    const late = (rng() - 0.42) * 0.018 * track.human, hard = Math.min(1, Math.max(0.02, velocity * (1 + (rng() - 0.5) * 0.24 * track.human)));
    const start = Math.max(0, Math.round((at + late) * RATE));
    if (start >= length) return;
    const from = Number(track.settings.glide) > 0 && before && before.pitch !== pitch && at - before.end < 0.12 ? before.pitch : undefined;
    before = { pitch, end: at + seconds };
    let sound: Stereo;
    const tone = Math.max(1, Math.round(hard * 8)) / 8, long = Math.max(0.02, Math.round(seconds * 25) / 25), turn = drum ? n % 3 : n % 2, key = `${pitch}|${drum ? 0 : long}|${tone}|${turn}|${from ?? ''}`;
    if (made.has(key)) sound = made.get(key)!;
    else {
      sound = sample
        ? resampled(sample, track.sample!.pitch === null ? 1 : 2 ** ((pitch - track.sample!.pitch) / 12))
        : track.effect ? effect(track.effect, { pitch: pitch - 60, seconds: (EFFECTS[track.effect] as EffectInfo).lasts ? long : undefined, seed: seed + turn })
        : voice(own!, { pitch, seconds: long, velocity: tone, settings: track.settings, seed: seed + turn, from });
      made.set(key, sound);
    }
    const level = (0.08 + 0.92 * hard ** 1.7) * (own ? LEVELS[own][0] : 1);
    // A recording that is longer than its note is let go gently.
    const cut = sample ? Math.min(sound[0].length, Math.round((seconds + 0.03) * RATE)) : sound[0].length, soft = sample && cut < sound[0].length ? Math.round(0.03 * RATE) : 0;
    for (const c of [0, 1] as const) {
      const to = out[c], x = sound[c], end = Math.min(cut, length - start);
      for (let i = 0; i < end; i++) to[start + i]! += x[i]! * level * (soft && i > cut - soft ? (cut - i) / soft : 1);
    }
  });

  const [left, right] = out;
  for (const channel of out) {
    if (track.low > 0) filtered(channel, 'high', track.low);
    if (track.high > 0) filtered(channel, 'low', track.high);
    if (track.drive > 0) { const push = 1 + 9 * track.drive, back = 1 / push ** 0.62; for (let i = 0; i < length; i++) channel[i] = Math.tanh(channel[i]! * push) * back; }
  }
  if (track.echo) {
    const { feedback, level } = track.echo, delay = Math.max(1, Math.round(track.echo.seconds * RATE)), wet = silence(length), dark = [new Filter(3800), new Filter(3800)] as const;
    for (let i = delay; i < length; i++) {
      wet[0][i] = dark[0].run((right[i - delay]! + left[i - delay]!) * 0.5 * level + wet[1][i - delay]! * feedback);
      wet[1][i] = dark[1].run(wet[0][i - delay]! * feedback);
    }
    for (const c of [0, 1] as const) for (let i = 0; i < length; i++) out[c][i]! += wet[c][i]!;
  }
  const volume = track.volume.length ? along(track.volume) : null, sway = track.sway.length ? along(track.sway) : null;
  const pressed = track.duck ? hits.get(track.duck.by) ?? [] : [], { depth = 0, release = 0.25 } = track.duck ?? {};
  let level = track.gain, l = 1, r = 1, next = 0, since = Infinity;
  for (let i = 0; i < length; i++) {
    if ((i & 31) === 0) {
      const t = i / RATE;
      if (volume) level = track.gain * Math.max(0, volume(t));
      const angle = ((Math.min(1, Math.max(-1, track.pan + (sway ? sway(t) : 0))) + 1) * Math.PI) / 4;
      l = Math.cos(angle) * Math.SQRT2; r = Math.sin(angle) * Math.SQRT2;
      while (next < pressed.length && pressed[next]! <= t + 0.004) since = pressed[next++]!;
      if (since <= t + 0.004) { const age = Math.max(0, t - since); level = (volume ? level : track.gain) * (1 - depth * Math.exp(-age / release) * Math.min(1, age / 0.004 + 0.25)); }
    }
    const mid = (left[i]! + right[i]!) * 0.5, side = (left[i]! - right[i]!) * 0.5 * track.width;
    left[i] = (mid + side) * level * l; right[i] = (mid - side) * level * r;
  }
  return out;
}

/** Some tracks of a score, by their numbers, added up: as they are, and as the room hears them. */
export async function play(score: Score, tracks: number[], length: number, load: (src: string) => Promise<Stereo>): Promise<[dry: Stereo, sent: Stereo]> {
  const out = silence(length), send = silence(length), hits = new Map(score.tracks.map((t) => [t.name, [...new Set(t.notes.map((n) => n[0]))]]));
  for (const n of tracks) {
    const track = score.tracks[n]!, sound = trackSound(track, score.seed * 131 + n * 7 + 1, length, hits, track.sample ? await load(track.sample.src) : null);
    for (const c of [0, 1] as const) for (let i = 0; i < length; i++) { const v = sound[c][i]!; out[c][i]! += v; send[c][i]! += v * track.room; }
  }
  return [out, send];
}

/** Whoever else can play: takes a share of the tracks (none with recordings) and hands back what `play` does. */
export type Helpers = { count: number; play: (score: Score, tracks: number[], length: number) => Promise<[Stereo, Stereo]> };

/** Deals tracks out so that everybody has about as much to do: long tones and many notes are work. */
function dealt(score: Score, hands: number): number[][] {
  const work = score.tracks.map((t, n) => ({ n, own: !!t.sample, cost: 40 + t.notes.reduce((sum, [, seconds]) => sum + 1 + seconds, 0) * (/^(strings|choir|brass|horn|piano|pad|organ|accordion)$/.test(t.instrument) ? 6 : 2) })).sort((a, b) => Number(b.own) - Number(a.own) || b.cost - a.cost);
  const shares = Array.from({ length: hands }, () => ({ tracks: [] as number[], cost: 0 }));
  // Recordings are read here, so their tracks stay in the first share.
  for (const { n, own, cost } of work) { const to = own ? shares[0]! : shares.reduce((a, b) => (b.cost < a.cost ? b : a)); to.tracks.push(n); to.cost += cost; }
  return shares.map((s) => s.tracks);
}

/** The sound of a score, `seconds` long. `load` reads the recordings it uses. */
export async function perform(score: Score, seconds: number, load: (src: string) => Promise<Stereo>, helpers?: Helpers): Promise<Stereo> {
  const length = Math.max(0, Math.round(seconds * RATE));
  if (!length) return silence(0);
  const [mine, ...theirs] = dealt(score, 1 + (score.tracks.length > 2 ? helpers?.count ?? 0 : 0));
  const others = theirs.filter((t) => t.length).map((tracks) => helpers!.play(score, tracks, length));
  const [out, send] = await play(score, mine!, length, load);
  for (const [dry, sent] of await Promise.all(others)) for (const c of [0, 1] as const) for (let i = 0; i < length; i++) { out[c][i]! += dry[c][i]!; send[c][i]! += sent[c][i]!; }
  for (const channel of send) filtered(channel, 'high', 170);
  const wet = reverb(send, score.room);
  for (const c of [0, 1] as const) for (let i = 0; i < length; i++) out[c][i]! += wet[c][i]! * 1.1;
  for (const channel of out) filtered(channel, 'high', 24);
  const loud = loudnessOf(out), gain = loud > -70 ? 10 ** ((LEVEL - loud) / 20) : 1;
  // Peaks are rounded off rather than cut; everything below them stays as it is.
  for (const channel of out) for (let i = 0; i < length; i++) { const v = channel[i]! * gain, a = Math.abs(v); channel[i] = a > 0.5 ? Math.sign(v) * (0.5 + 0.45 * Math.tanh((a - 0.5) / 0.45)) : v; }
  return out;
}
