// Builds the soundtrack independently of the picture.
import { execFile } from 'node:child_process';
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

async function decode(project: string, source: string): Promise<Stereo> {
  const relativePath = source.replace(/^\.?[\\/]/, '');
  if (!SOUND_FILES.test(relativePath)) throw new Error(`Sound file "${source}" is not a supported audio or video file (wav, mp3, ogg, opus, flac, m4a, aac, aiff, mp4, mov, webm, mkv).`);
  // Follows links too, so a symlink inside the project cannot lead to a file elsewhere.
  const path = await contained(project, relativePath);
  if (!path) throw new Error(`Sound file "${source}" was not found inside the project folder.`);
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-protocol_whitelist', 'file', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', String(RATE), '-'], { encoding: 'buffer', maxBuffer: 1 << 29 })
    .catch((error: Error) => { throw new Error(`Could not read the sound file "${source}": ${String(error.message).split('\n').slice(-2).join(' ').slice(0, 200)}`); });
  const data = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength));
  const left = new Float32Array(data.length / 2);
  const right = new Float32Array(data.length / 2);
  for (let i = 0; i < left.length; i++) { left[i] = data[i * 2]!; right[i] = data[i * 2 + 1]!; }
  return [left, right];
}

/** Short fade in and a longer fade out, so music never starts or stops with a click. */
function fadeEnds(clip: Stereo) {
  const out = Math.min(clip[0].length / 2, RATE * 1.5);
  const into = Math.min(clip[0].length / 4, RATE * 0.35);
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

/** Mixes everything to a WAV file (or, with `out` null, only measures it). `peak` is before the limiter; 1 is full scale. */
/**
 * Brings a mix to the streaming loudness (-14 LUFS, true peak -2 dB) in two passes: the first
 * measures, the second applies one steady gain, so the music's dynamics are kept.
 */
export async function normalise(input: string, output: string): Promise<{ before: number; after: number }> {
  const target = 'I=-14:TP=-2.0:LRA=11'; // extra headroom: AAC encoding adds a little overshoot
  const measured = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', input, '-af', `loudnorm=${target}:print_format=json`, '-f', 'null', '-'], { maxBuffer: 1 << 24 });
  const json = /\{[\s\S]*"input_i"[\s\S]*?\}/.exec(measured.stderr)?.[0];
  if (!json) throw new Error('Could not measure the loudness of the soundtrack.');
  const m = JSON.parse(json) as Record<string, string>;
  const filter = `loudnorm=${target}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  await run('ffmpeg', ['-v', 'error', '-y', '-i', input, '-af', filter, '-ar', String(RATE), '-c:a', 'pcm_s16le', output]);
  return { before: Number(m.input_i), after: Number(target.slice(2, 4)) * -1 };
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

export async function mixAudio(doc: VideoDoc, project: string, out: string | null, cache?: string) {
  const length = Math.ceil(doc.duration * RATE);
  if (length * 4 > 0xfffffff0 - 44) throw new Error('The soundtrack is too long for a WAV file (over about 6 hours).');
  const bus = (): Stereo => [new Float32Array(length), new Float32Array(length)];
  const bed = bus();
  const voice = bus();
  const effects = bus();

  for (const spec of doc.audio) {
    const start = audioStart(doc, spec);
    if (start === null) throw new Error(`Unknown cue "${spec.at}" in a ${spec.type} element.`);
    const target = spec.type === 'music' ? bed : spec.type === 'voice' ? voice : effects;
    let clip: Stereo;
    if (spec.src) {
      clip = await decode(project, spec.src);
      if (spec.type === 'music') fadeEnds(clip);
    } else if (spec.type === 'music') {
      const scene = doc.scenes.find((s) => s.id === spec.scene);
      const seconds = (scene ? scene.start + scene.duration : doc.duration) - start;
      if (seconds < 0.25) continue; // placed at or after its scene's end: nothing to play
      clip = await cachedMusic(spec, seconds, doc, cache);
      fadeEnds(clip);
    } else {
      clip = sfxStereo(spec.sound ?? 'click', doc.theme.sound.tone);
    }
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
