// Builds the soundtrack independently of the picture.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { atomicWrite } from '../engine/fsutil';
import { contained } from '../engine/server';
import { parseCue } from '../shared/timeline';
import type { AudioSpec, VideoDoc } from '../shared/types';
import { RATE, music, sfxStereo } from './synth';

const run = promisify(execFile);
type Stereo = [Float32Array, Float32Array];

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

/** Reads a sound file as 48 kHz stereo: `seconds` of it, starting `from` seconds in. */
async function decode(project: string, source: string, from: number, seconds: number): Promise<Stereo> {
  const relativePath = source.replace(/^\.?[\\/]/, '');
  if (!SOUND_FILES.test(relativePath)) throw new Error(`Sound file "${source}" is not a supported audio or video file (wav, mp3, ogg, opus, flac, m4a, aac, aiff, mp4, mov, webm, mkv).`);
  // Follows links too, so a symlink inside the project cannot lead to a file elsewhere.
  const path = await contained(project, relativePath);
  if (!path) throw new Error(`Sound file "${source}" was not found inside the project folder.`);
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
    ffmpeg.on('error', (error) => fail(new Error(`Could not read the sound file "${source}": ${error.message}`)));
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

function addInto(bus: Stereo, clip: Stereo, start: number, gain: number) {
  const offset = Math.round(start * RATE);
  for (let c = 0; c < 2; c++) {
    const to = bus[c]!;
    const from = clip[c]!;
    for (let i = Math.max(0, -offset); i < from.length && i + offset < to.length; i++) to[i + offset]! += from[i]! * gain;
  }
}

/** Lowers the music while someone is speaking. */
function duck(bed: Stereo, voice: Stereo) {
  const attack = Math.exp(-1 / (0.08 * RATE));
  const release = Math.exp(-1 / (0.35 * RATE));
  let level = 0;
  for (let i = 0; i < bed[0].length; i++) {
    const input = Math.min(1, (Math.abs(voice[0][i]!) + Math.abs(voice[1][i]!)) * 6);
    level = input + (level - input) * (input > level ? attack : release);
    const gain = 1 - 0.7 * level;
    bed[0][i]! *= gain;
    bed[1][i]! *= gain;
  }
}

/** What a streaming service aims for, and headroom for AAC, whose encoding adds a little overshoot. */
const LOUDNESS = -14, CEILING = -2;
/** Peaks are lowered by this much at most; a mix whose peaks stand out further stays quieter instead of being squashed. */
const MOST_LIMITING = 6;

async function loudness(file: string) {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { maxBuffer: 1 << 26, windowsHide: true });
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
export async function normalise(input: string, output: string): Promise<{ before: number; after: number }> {
  const { integrated, peak } = await loudness(input);
  const most = CEILING - peak + MOST_LIMITING;
  let gain = integrated > -70 ? Math.min(LOUDNESS - integrated, most) : 0;
  const apply = () => run('ffmpeg', ['-v', 'error', '-y', '-i', input, '-af',
    `volume=${gain.toFixed(3)}dB,aresample=${RATE * 4},alimiter=limit=${(10 ** (CEILING / 20)).toFixed(5)}:attack=4:release=60:level=false:latency=true,aresample=${RATE}`,
    '-c:a', 'pcm_s16le', '-f', 'wav', output], { windowsHide: true });
  await apply();
  let after = (await loudness(output)).integrated;
  // Holding the peaks takes a little loudness away: made up for once.
  if (integrated > -70 && LOUDNESS - after > 0.3 && gain < most) {
    gain = Math.min(gain + LOUDNESS - after, most);
    await apply();
    after = (await loudness(output)).integrated;
  }
  return { before: integrated, after };
}

/** Generated music takes seconds to make, so it is kept on disk under a hash of everything that shapes it. */
async function cachedMusic(spec: AudioSpec, seconds: number, doc: VideoDoc, cache?: string): Promise<Stereo> {
  const make = () => music(spec.style ?? 'ambient', seconds, doc.theme.sound, { arc: spec.arc });
  if (!cache) return make();
  const key = createHash('sha256').update(JSON.stringify(['music2', spec.style, spec.arc, seconds.toFixed(3), doc.theme.sound])).digest('hex').slice(0, 24);
  const file = join(cache, `music-${key}.f32`);
  try {
    const data = await readFile(file);
    const half = data.length / 8;
    if (Number.isInteger(half) && half > 0) {
      const all = new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
      return [all.slice(0, half), all.slice(half)];
    }
  } catch { /* not cached yet */ }
  const clip = make();
  await mkdir(cache, { recursive: true });
  await atomicWrite(file, Buffer.concat(clip.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))));
  return clip;
}

/** Mixes everything to a WAV file (or, with `out` null, only measures it). `peak` is before the limiter; 1 is full scale. */
export async function mixAudio(doc: VideoDoc, project: string, out: string | null, cache?: string) {
  const length = Math.ceil(doc.duration * RATE);
  if (length * 4 > 0xfffffff0 - 44) throw new Error('The soundtrack is too long for a WAV file (over about 6 hours).');
  const bus = (): Stereo => [new Float32Array(length), new Float32Array(length)];
  const bed = bus();
  const voice = bus();
  const effects = bus();
  // The same effect or file is often used many times over.
  const made = new Map<string, Promise<Stereo> | Stereo>();
  const once = (key: string, make: () => Promise<Stereo> | Stereo) => made.get(key) ?? (made.set(key, make()), made.get(key)!);

  for (const spec of doc.audio) {
    const start = audioStart(doc, spec);
    if (start === null) throw new Error(`Unknown cue "${spec.at}" in a ${spec.type} element.`);
    const target = spec.type === 'music' ? bed : spec.type === 'voice' ? voice : effects;
    const scene = doc.scenes.find((s) => s.id === spec.scene);
    // Music inside a scene ends with it; everything ends with the video, and nothing is worked out past its end.
    const last = spec.type === 'music' && scene ? scene.start + scene.duration : doc.duration;
    const seconds = Math.min(last - start, spec.duration ?? Infinity);
    if (seconds < (spec.type === 'music' ? 0.25 : 1 / RATE)) continue;
    let clip: Stereo;
    if (spec.src) {
      const from = spec.from ?? 0;
      const file = await once(`${spec.src}|${from}|${seconds}`, () => decode(project, spec.src!, from, seconds));
      clip = [file[0].slice(), file[1].slice()];
      if (spec.loop) clip = repeated(clip, Math.round(seconds * RATE));
    } else if (spec.type === 'music') clip = await cachedMusic(spec, seconds, doc, cache);
    else {
      const effect = await once(`sfx:${spec.sound}`, () => sfxStereo(spec.sound ?? 'click', doc.theme.sound.tone));
      clip = spec.duration === undefined && spec.fadeIn === undefined && spec.fadeOut === undefined ? effect
        : effect.map((channel) => channel.slice(0, Math.round(seconds * RATE))) as Stereo;
    }
    // Music never starts or stops with a click, and neither does a recording that is cut short.
    const cut = !!spec.src && clip[0].length >= Math.floor(seconds * RATE) - 1;
    const music = spec.type === 'music';
    if (music || spec.fadeIn || spec.fadeOut || cut) fade(clip, spec.fadeIn ?? (music ? 0.35 : 0), spec.fadeOut ?? (music ? 1.5 : cut ? 0.03 : 0));
    addInto(target, clip, start, spec.gain);
  }

  if (doc.audio.some((a) => a.type === 'voice')) duck(bed, voice);

  let peak = 0;
  const mixed = new Int16Array(out ? length * 2 : 0);
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < 2; c++) {
      let v = bed[c]![i]! + voice[c]![i]! + effects[c]![i]!;
      peak = Math.max(peak, Math.abs(v));
      // Soft knee above -3 dB instead of hard clipping.
      const a = Math.abs(v);
      if (a > 0.7) v = Math.sign(v) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28));
      if (out) mixed[i * 2 + c] = Math.round(v * 32767);
    }
  }
  if (!out) return { peak };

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
  return { peak };
}
