// Builds the soundtrack independently of the picture.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { plainly } from '../engine/errors';
import { atomicWrite } from '../engine/fsutil';
import { contained } from '../engine/server';
import { parseCue } from '../shared/timeline';
import { mediaFile } from '../shared/media';
import type { AudioSpec, Duck, VideoDoc } from '../shared/types';
import { EFFECTS, type EffectInfo } from '../score/effects';
import { compose } from '../score/styles';
import { gentle, sourceTime } from '../shared/timemap';
import { chained, timed } from './chain';
import { Filter, RATE, type Stereo } from './dsp';
import { effect } from './effects';
import { perform, resampled, type Helpers } from './perform';

const run = promisify(execFile);

/** The folders sound files are read from. */
export interface SoundRoots { project: string; build?: string }

/** Start time of a sound in seconds from the start of the video, or null for an unknown cue. */
export function audioStart(doc: VideoDoc, spec: AudioSpec): number | null {
  const base = doc.scenes.find((s) => s.id === spec.scene)?.start ?? 0;
  if (typeof spec.at === 'number') return Number.isFinite(spec.at) ? base + spec.at : null;
  const cue = parseCue(spec.at);
  const when = cue ? doc.cues[cue.name] : undefined;
  return when === undefined ? null : when + cue!.offset;
}

/** Media that may be read as sound. A playlist or concat list is refused: it could point FFmpeg anywhere. */
const SOUND_FILES = /\.(wav|mp3|ogg|oga|opus|flac|m4a|aac|aif|aiff|caf|mp4|m4v|mov|webm|mkv)$/i;

/** Where a sound file is on disk, if it may be read. */
async function located(roots: SoundRoots, source: string): Promise<string> {
  const { root, path: relativePath } = mediaFile(source);
  if (!SOUND_FILES.test(relativePath)) throw new Error(`Sound file "${source}" is not a supported audio or video file (wav, mp3, ogg, opus, flac, m4a, aac, aiff, mp4, mov, webm, mkv).`);
  // Follows links too, so a symlink inside the project cannot lead to a file elsewhere.
  const folder = roots[root], path = folder ? await contained(folder, relativePath) : null;
  if (!path) throw new Error(`Sound file "${source}" was not found inside the project folder.`);
  return path;
}

/** Reads a sound file as 48 kHz stereo: `seconds` of it, starting `from` seconds in. */
async function decode(roots: SoundRoots, source: string, from: number, seconds: number): Promise<Stereo> {
  const path = await located(roots, source);
  // Only what can be heard is decoded: an hour-long recording costs a 30-second video 30 seconds.
  const wanted = Math.ceil(seconds * RATE);
  const left = new Float32Array(wanted);
  const right = new Float32Array(wanted);
  let at = 0;
  await new Promise<void>((done, fail) => {
    const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-protocol_whitelist', 'file', ...(from > 0 ? ['-ss', String(from)] : []), '-i', path,
      '-t', String(seconds), '-vn', '-f', 'f32le', '-ac', '2', '-ar', String(RATE), '-'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stderr = '';
    let rest = Buffer.alloc(0);
    ffmpeg.stderr.on('data', (d: Buffer) => { stderr = (stderr + d).slice(-400); });
    ffmpeg.stdout.on('data', (chunk: Buffer) => {
      const data = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      const whole = data.length - (data.length % 8);
      for (let i = 0; i < whole && at < wanted; i += 8, at++) { left[at] = data.readFloatLE(i); right[at] = data.readFloatLE(i + 4); }
      rest = Buffer.from(data.subarray(whole));
    });
    ffmpeg.on('error', (error) => { try { plainly(error); } catch (plain) { fail(new Error(`Could not read the sound file "${source}": ${(plain as Error).message}`)); } });
    ffmpeg.on('close', (code) => (code === 0 ? done() : fail(new Error(`Could not read the sound file "${source}": ${stderr.trim().split('\n').slice(-2).join(' ').slice(0, 200)}`))));
  });
  if (!at && from === 0) throw new Error(`The sound file "${source}" has no sound in it.`);
  return [left.slice(0, at), right.slice(0, at)];
}

/** Repeats a clip until it fills `length` samples, blending each end into the next beginning so that the seam is not heard. */
function repeated(clip: Stereo, length: number): Stereo {
  const size = clip[0].length;
  const blend = Math.min(Math.round(RATE * 0.05), Math.floor(size / 4));
  const step = size - blend;
  if (size < RATE * 0.1 || size >= length) return clip;
  return clip.map((from) => {
    const out = new Float32Array(length);
    for (let start = 0; start < length; start += step) {
      for (let i = 0; i < size && start + i < length; i++) {
        const into = start > 0 && i < blend ? i / blend : 1;
        const outOf = i >= step ? 1 - (i - step) / blend : 1;
        out[start + i]! += from[i]! * into * outOf;
      }
    }
    return out;
  }) as Stereo;
}

/** Fades a clip in and out over some seconds (at most half of it each). */
function fade(clip: Stereo, intoSeconds: number, outSeconds: number) {
  const half = Math.floor(clip[0].length / 2);
  const into = Math.min(half, Math.round(intoSeconds * RATE));
  const out = Math.min(half, Math.round(outSeconds * RATE));
  for (const channel of clip) {
    for (let i = 0; i < out; i++) channel[channel.length - 1 - i]! *= i / out;
    for (let i = 0; i < into; i++) channel[i]! *= i / into;
  }
}

/** Adds a clip to a bus at its level and place, which may change over time. */
function addInto(bus: Stereo, clip: Stereo, start: number, { gain, pan = 0, volume }: Pick<AudioSpec, 'gain' | 'pan' | 'volume'>) {
  const offset = Math.round(start * RATE);
  if (volume?.length) {
    const points = [...volume].sort((a, b) => a[0] - b[0]);
    clip = clip.map((from) => {
      const out = new Float32Array(from.length);
      for (let i = 0, k = 0; i < from.length; i++) {
        const t = i / RATE;
        while (k < points.length - 1 && t >= points[k + 1]![0]) k++;
        const [t0, v0] = points[k]!, next = points[k + 1];
        out[i] = from[i]! * (t <= t0 || !next ? v0 : v0 + ((next[1] - v0) * (t - t0)) / Math.max(1e-6, next[0] - t0));
      }
      return out;
    }) as Stereo;
  }
  for (let c = 0; c < 2; c++) {
    const to = bus[c]!;
    const from = clip[c]!, level = gain * Math.min(1, 1 + (c ? pan : -pan));
    for (let i = Math.max(0, -offset); i < from.length && i + offset < to.length; i++) to[i + offset]! += from[i]! * level;
  }
}

/**
 * Lowers a sound while someone is speaking. Carved, it is the middle of it that steps back, where the words are: music
 * keeps its bass and its shine, and speech is understood at a higher level of music.
 */
function duck(bed: Stereo, voice: Stereo, how: Duck) {
  const { amount = 0.7, carve = false, attack: into = 0.08, release: out = 0.35 } = typeof how === 'number' ? { amount: how } : how;
  if (!(amount > 0)) return;
  const attack = Math.exp(-1 / (into * RATE));
  const release = Math.exp(-1 / (out * RATE));
  const bands = carve ? [0, 1].map(() => [new Filter(260, 0.7071), new Filter(5200, 0.7071)] as const) : null;
  let level = 0;
  for (let i = 0; i < bed[0].length; i++) {
    const input = Math.min(1, (Math.abs(voice[0][i]!) + Math.abs(voice[1][i]!)) * 6);
    level = input + (level - input) * (input > level ? attack : release);
    for (const c of [0, 1] as const) {
      const x = bed[c][i]!;
      if (!bands) { bed[c][i] = x * (1 - amount * level); continue; }
      const low = bands[c]![0].run(x);
      bands[c]![1].run(x);
      const high = bands[c]![1].high, middle = x - low - high;
      bed[c][i] = low * (1 - amount * 0.35 * level) + middle * (1 - amount * level) + high * (1 - amount * 0.4 * level);
    }
  }
}

/** What a streaming service aims for, and headroom for AAC, whose encoding adds a little overshoot. */
const LOUDNESS = -14, CEILING = -2;
/** Peaks are lowered by this much at most; a mix whose peaks stand out further stays quieter instead of being squashed. */
const MOST_LIMITING = 6;

export async function loudness(file: string) {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { maxBuffer: 1 << 26, windowsHide: true }).catch(plainly);
  const last = (pattern: RegExp) => { const all = [...stderr.matchAll(pattern)]; return all.length ? Number(all[all.length - 1]![1]!.replace('inf', 'Infinity')) : NaN; };
  const integrated = last(/\bI:\s+(-?[\d.]+|-inf)\s+LUFS/g), peak = last(/\bPeak:\s+(-?[\d.]+|-inf)\s+dBFS/g);
  if (Number.isNaN(integrated)) throw new Error('Could not measure the loudness of the soundtrack.');
  return { integrated, peak };
}

/**
 * Brings a mix to streaming loudness (-14 LUFS, true peak -2 dB) with one steady gain, so that quiet passages stay quiet
 * and the drop stays a drop. Only peaks above the ceiling are held, by a limiter that looks ahead. (FFmpeg's own
 * loudnorm turns the volume up and down over time as soon as a peak would pass the ceiling, whatever it is told.)
 */
export async function normalise(input: string, output: string): Promise<{ before: number; after: number; short: number }> {
  const { integrated, peak } = await loudness(input);
  const most = CEILING - peak + MOST_LIMITING;
  let gain = integrated > -70 ? Math.min(LOUDNESS - integrated, most) : 0;
  const apply = () => run('ffmpeg', ['-v', 'error', '-y', '-i', input, '-af',
    `volume=${gain.toFixed(3)}dB,aresample=${RATE * 4},alimiter=limit=${(10 ** (CEILING / 20)).toFixed(5)}:attack=4:release=60:level=false:latency=true,aresample=${RATE}`,
    '-c:a', 'pcm_s16le', '-f', 'wav', output], { windowsHide: true }).catch(plainly);
  await apply();
  let after = (await loudness(output)).integrated;
  // Holding the peaks takes a little loudness away: made up for once.
  if (integrated > -70 && LOUDNESS - after > 0.3 && gain < most) {
    gain = Math.min(gain + LOUDNESS - after, most);
    await apply();
    after = (await loudness(output)).integrated;
  }
  return { before: integrated, after, short: Math.max(0, LOUDNESS - after) };
}

/** A number that belongs to a design: two themes never get the same piece of music, and editing scenes does not change it. */
const seedOf = ({ name, colors, sound }: VideoDoc['theme']) => createHash('sha256').update(JSON.stringify([name, colors, sound])).digest().readUInt16LE(0);

/** Music takes seconds to make, so it is kept on disk under a hash of everything that shapes it. */
async function cachedMusic(spec: AudioSpec, seconds: number, doc: VideoDoc, load: (src: string) => Promise<Stereo>, cache?: string, helpers?: Helpers): Promise<Stereo> {
  const { bpm, root, tone } = doc.theme.sound;
  const score = spec.score ?? compose({ style: spec.style ?? 'ambient', seconds, tempo: bpm, key: root, tone, seed: spec.seed ?? seedOf(doc.theme), arc: spec.arc });
  const make = () => perform(score, seconds, load, helpers);
  // Recordings can change under the same name, so a score with some is always played anew.
  if (!cache || score.tracks.some((t) => t.sample)) return make();
  const key = createHash('sha256').update(JSON.stringify(['music3', score, seconds.toFixed(3)])).digest('hex').slice(0, 24);
  const file = join(cache, `music-${key}.f32`);
  try {
    const data = await readFile(file);
    const half = data.length / 8;
    if (Number.isInteger(half) && half > 0) {
      const all = new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
      return [all.slice(0, half), all.slice(half)];
    }
  } catch { /* not cached yet */ }
  const clip = await make();
  await mkdir(cache, { recursive: true });
  await atomicWrite(file, Buffer.concat(clip.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))));
  return clip;
}

/** Mixes everything to a WAV file (or, with `out` null, only measures it). `peak` is that of the sum, 1 is full scale; `loudest` is its second. */
export async function mixAudio(doc: VideoDoc, roots: SoundRoots, out: string | null, cache?: string, helpers?: Helpers) {
  const length = Math.ceil(doc.duration * RATE);
  if (length * 4 > 0xfffffff0 - 44) throw new Error('The soundtrack is too long for a WAV file (over about 6 hours).');
  const bus = (): Stereo => [new Float32Array(length), new Float32Array(length)];
  /**
   * Where sounds are added up: music, effects, voices, and the buses that the video names. Each is made when the first
   * sound arrives: for half an hour of video one takes 700 MB.
   */
  const buses = new Map<string, Stereo | null>([['music', null], ['sfx', null], ['voice', null]]);
  const busOf = (name: string) => { const known = buses.get(name); if (known !== null) return known; const made = bus(); buses.set(name, made); return made; };
  /** Sounds that step back for speech by an amount of their own. */
  const stepping = new Map<string, { bus: Stereo; how: Duck }>();
  const named = doc.audio.filter((a) => a.type === 'bus');
  for (const { bus: name } of named) if (name && !buses.has(name)) buses.set(name, null);
  // Files that cannot be used are reported at once, not after the music has been worked out.
  for (const src of new Set(doc.audio.flatMap((a) => [...(a.src ? [a.src] : []), ...(a.score?.tracks.flatMap((t) => (t.sample ? [t.sample.src] : [])) ?? [])]))) await located(roots, src);
  // The same effect or file is often used many times over.
  const made = new Map<string, Promise<Stereo> | Stereo>();
  const once = (key: string, make: () => Promise<Stereo> | Stereo) => made.get(key) ?? (made.set(key, make()), made.get(key)!);
  const sample = async (src: string) => once(`sample|${src}`, () => decode(roots, src, 0, 120));
  /** How often each effect has been heard: every use is another take of it (of six). */
  const takes = new Map<string, number>();

  for (const spec of doc.audio) {
    if (spec.type === 'bus') continue;
    const start = audioStart(doc, spec);
    if (start === null) throw new Error(`Unknown cue "${spec.at}" in a ${spec.type} element.`);
    const to = spec.bus ?? spec.type;
    if (!buses.has(to)) throw new Error(`There is no bus "${to}": add <Bus name="${to}" />. Buses: ${[...buses.keys()].join(', ')}.`);
    let target: Stereo;
    if (spec.duck !== undefined && spec.type !== 'voice') {
      const key = JSON.stringify([to, spec.duck]);
      if (!stepping.has(key)) stepping.set(key, { bus: bus(), how: spec.duck });
      target = stepping.get(key)!.bus;
    } else target = busOf(to)!;
    const scene = doc.scenes.find((s) => s.id === spec.scene);
    // Music inside a scene ends with it; everything ends with the video, and nothing is worked out past its end.
    const last = spec.type === 'music' && scene ? scene.start + scene.duration : doc.duration;
    const seconds = Math.min(last - start, spec.duration ?? Infinity);
    if (seconds < (spec.type === 'music' ? 0.25 : 1 / RATE)) continue;
    let clip: Stereo;
    if (spec.src) {
      const from = spec.from ?? 0;
      const ratio = 2 ** ((spec.pitch ?? 0) / 12), wanted = seconds * ratio;
      if (spec.speed !== undefined && spec.speed !== 1) {
        // The part of the file that the clip runs through, forwards or backwards.
        let [lo, hi] = [from, from];
        for (let i = 0; i <= 400; i++) { const x = sourceTime((seconds * i) / 400, from, spec.speed); lo = Math.min(lo, x); hi = Math.max(hi, x); }
        const origin = Math.max(0, lo - 0.05), span = Math.max(0.05, hi - origin + 0.1);
        const file = await once(`${spec.src}|${origin}|${span}`, () => decode(roots, spec.src!, origin, span));
        clip = timed(file, origin, from, spec.speed, seconds, spec.keepPitch ?? gentle(spec.speed));
      } else {
        const file = await once(`${spec.src}|${from}|${wanted}`, () => decode(roots, spec.src!, from, wanted));
        clip = ratio === 1 ? [file[0].slice(), file[1].slice()] : resampled(file, ratio);
      }
      if (spec.loop) clip = repeated(clip, Math.round(seconds * RATE));
    } else if (spec.type === 'music') clip = await cachedMusic(spec, seconds, doc, sample, cache, helpers);
    else {
      const name = spec.sound ?? 'click', info: EffectInfo = EFFECTS[name], take = spec.seed ?? takes.get(name) ?? 0;
      if (spec.seed === undefined) takes.set(name, (take + 1) % 6);
      // Rain goes on until it is told to stop, or its scene is over.
      const until = info.lasts ? Math.min(seconds, spec.duration ?? (scene ? scene.start + scene.duration - start : Infinity)) : spec.duration;
      clip = await once(`sfx:${name}|${take}|${spec.pitch ?? 0}|${until ?? ''}`, () => effect(name, { tone: doc.theme.sound.tone, pitch: spec.pitch, seconds: until, seed: take }));
      if (info.lasts || spec.fadeIn !== undefined || spec.fadeOut !== undefined) clip = clip.map((channel) => channel.slice(0, Math.round(seconds * RATE))) as Stereo;
      if (info.lasts) fade(clip, spec.fadeIn ?? 0.3, spec.fadeOut ?? 0.4);
      else if (spec.fadeIn || spec.fadeOut) fade(clip, spec.fadeIn ?? 0, spec.fadeOut ?? 0);
      addInto(target, spec.fx ? chained(clip, spec.fx) : clip, start, spec);
      continue;
    }
    // Music never starts or stops with a click, and neither does a recording that is cut short.
    const cut = !!spec.src && clip[0].length >= Math.floor(seconds * RATE) - 1;
    const music = spec.type === 'music';
    if (music || spec.fadeIn || spec.fadeOut || cut) fade(clip, spec.fadeIn ?? (music ? 0.35 : 0), spec.fadeOut ?? (music ? 1.5 : cut ? 0.03 : 0));
    addInto(target, spec.fx ? chained(clip, spec.fx) : clip, start, spec);
  }

  const voice = buses.get('voice');
  const mix: Stereo = bus();
  const sum = (from: Stereo, gain = 1) => { for (const c of [0, 1] as const) { const [to, x] = [mix[c], from[c]]; for (let i = 0; i < length; i++) to[i]! += x[i]! * gain; } };
  for (const { bus: own, how } of stepping.values()) { if (voice) duck(own, voice, how); sum(own); }
  for (const [name, own] of buses) {
    if (!own) continue;
    const desk = named.find((b) => b.bus === name);
    if (voice && own !== voice) { const how = desk?.duck ?? (name === 'music' ? 0.7 : 0); if (how) duck(own, voice, how); }
    let out = own;
    if (desk?.fx) { const made = chained(own, desk.fx); out = [made[0].slice(0, length), made[1].slice(0, length)]; }
    if (desk?.volume?.length) { const moved = bus(); addInto(moved, out, 0, { gain: 1, pan: 0, volume: desk.volume }); out = moved; }
    sum(out, desk?.gain ?? 1);
  }

  let peak = 0, loudest = 0;
  for (const side of mix) for (let i = 0; i < length; i++) { const a = Math.abs(side[i]!); if (a > peak) { peak = a; loudest = i / RATE; } else if (a !== a) throw new Error(`The sound is broken ${(i / RATE).toFixed(1)} seconds into the video: an effect or a level there gives something that is not a number.`); }
  // Turned down as a whole where it would not fit, never squashed: loudness is set afterwards.
  const fit = peak > 0.98 ? 0.98 / peak : 1;
  const mixed = new Int16Array(out ? length * 2 : 0);
  if (!out) return { peak, loudest };
  for (let i = 0; i < length; i++) for (let c = 0; c < 2; c++) mixed[i * 2 + c] = Math.round(mix[c]![i]! * fit * 32767);

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + mixed.byteLength, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(mixed.byteLength, 40);
  await writeFile(out, Buffer.concat([header, Buffer.from(mixed.buffer)]));
  return { peak, loudest };
}
