// The mixing desk: effect chains do what their names say, sound can be stretched without changing its pitch, buses add up
// and music makes room for speech. And the colour grade, in numbers. The mixes need FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { CHAINS, chained, timed } from '../src/audio/chain';
import { RATE, type Stereo } from '../src/audio/dsp';
import { mixAudio } from '../src/audio/mix';
import { gradeNumbers, mixGrades } from '../src/shared/grade';
import type { AudioFx, AudioSpec, VideoDoc } from '../src/shared/types';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-desk-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const tone = (hz: number, seconds = 1, level = 0.5): Stereo => { const c = Float32Array.from({ length: seconds * RATE }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / RATE)); return [c, c.slice()]; };
const rms = (c: Float32Array, from = 0, to = c.length) => { let s = 0; for (let i = from; i < to; i++) s += c[i]! ** 2; return Math.sqrt(s / (to - from)); };
/** Gain in dB that a chain gives a steady tone, once it has settled. */
const gain = (fx: AudioFx, hz: number, level = 0.5) => { const x = tone(hz, 1, level), y = chained(x, fx); return 20 * Math.log10(rms(y[0], RATE / 2, RATE) / rms(x[0], RATE / 2, RATE)); };
/** The frequency of a tone, by how often it crosses zero. */
const pitch = (c: Float32Array) => { let n = 0; const a = Math.floor(c.length * 0.2), b = Math.floor(c.length * 0.8); for (let i = a; i < b; i++) if (c[i]! < 0 && c[i + 1]! >= 0) n++; return (n * RATE) / (b - a); };
const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a.toFixed(3)} is not ${b} ± ${by}`);

test('filters and shelves', () => {
  near(gain({ type: 'highpass', hz: 200 }, 200), -3, 0.2, 'a highpass at its corner'); assert.ok(gain({ type: 'highpass', hz: 200 }, 50) < -22); near(gain({ type: 'highpass', hz: 200 }, 2000), 0, 0.1, 'far above it');
  assert.ok(gain({ type: 'lowpass', hz: 500 }, 4000) < -34); near(gain({ type: 'lowpass', hz: 500 }, 60), 0, 0.1, 'below a lowpass');
  near(gain({ type: 'peak', hz: 1000, gain: 6, q: 1 }, 1000), 6, 0.2, 'a peak'); near(gain({ type: 'peak', hz: 1000, gain: 6, q: 1 }, 60), 0, 0.2, 'away from it');
  near(gain({ type: 'lowshelf', hz: 200, gain: -6 }, 25), -6, 0.3, 'a low shelf'); near(gain({ type: 'highshelf', hz: 3000, gain: 4 }, 15000), 4, 0.4, 'a high shelf');
  // A filter that opens over time.
  const swept = chained(tone(2000, 2), { type: 'lowpass', hz: [[0, 200], [2, 8000]] })[0];
  assert.ok(rms(swept, 0, RATE / 4) < 0.07 && rms(swept, RATE * 1.7, RATE * 2) > 0.33);
});

test('dynamics: loud becomes quieter, quiet stays, peaks stop at the ceiling', () => {
  const squeeze: AudioFx = { type: 'compressor', threshold: -20, ratio: 4, makeup: 0, knee: 0 };
  // -6 dB in is 14 dB over: 4 to 1 leaves 3.5 of them.
  near(gain(squeeze, 1000, 0.5), -10.5, 0.8, 'over the threshold'); near(gain(squeeze, 1000, 0.05), 0, 0.1, 'under it');
  const held = chained(tone(300, 1, 0.99), { type: 'limiter', ceiling: -6 })[0]; assert.ok(held.every((v) => Math.abs(v) <= 0.5013)); assert.ok(rms(held) > 0.34, 'and it is not turned down more than that');
  assert.ok(gain({ type: 'gate', threshold: -30, range: -40 }, 500, 0.004) < -30); near(gain({ type: 'gate', threshold: -30 }, 500, 0.5), 0, 0.1, 'an open gate');
  assert.ok(gain({ type: 'deesser' }, 8000, 0.5) < -4); near(gain({ type: 'deesser' }, 400, 0.5), 0, 0.3, 'a vowel');
});

test('every chain by name works, stays finite and in range, and a wrong name is named', () => {
  for (const name of Object.keys(CHAINS) as (keyof typeof CHAINS)[]) { const y = chained(tone(330, 0.4), name); assert.ok(y[0].every((v) => Number.isFinite(v) && Math.abs(v) < 1.6), name); assert.ok(rms(y[0]) > 0.01, `${name} is heard`); }
  assert.ok(chained(tone(330, 0.4), 'cave')[0].length > RATE * 1.5, 'a room rings on');
  const own = tone(330, 0.2), before = own[0].slice(); chained(own, ['hall', { type: 'crush', bits: 4 }]); assert.deepEqual(own[0], before, 'the recording itself is left alone');
  assert.throws(() => chained(tone(1), 'bathroom' as never), /no effect chain "bathroom"/); assert.throws(() => chained(tone(1), { type: 'fuzz' } as never), /no sound effect of type "fuzz"/);
  assert.throws(() => chained(tone(1), 'constructor' as never), /no effect chain/); assert.throws(() => chained(tone(1), { type: 'lowpass', hz: 'low' } as never), /"hz" of the sound effect "lowpass" is "low"/); assert.throws(() => chained(tone(1), { type: 'delay', seconds: 1e9 }), /use up to 5/);
});

test('sound runs along a time map, at its own pitch or not', () => {
  const x = tone(440, 4);
  near(pitch(timed(x, 0, 0, 1.6, 2, true)[0]), 440, 6, 'faster, same pitch'); near(pitch(timed(x, 0, 0, 0.6, 3, true)[0]), 440, 6, 'slower, same pitch');
  near(pitch(timed(x, 0, 0, 1.5, 2, false)[0]), 660, 3, 'like a record'); near(rms(timed(x, 0, 0, 1.6, 2, true)[0], RATE * 0.5, RATE * 1.5), 0.3535, 0.03, 'as loud as before');
  // Backwards: a click half a second from the end is heard half a second from the start.
  const click: Stereo = [new Float32Array(RATE), new Float32Array(RATE)]; click[0][RATE / 2 + 12000] = 1;
  const back = timed(click, 0, 1, -1, 1, false)[0]; near(back.findIndex((v) => Math.abs(v) > 0.4) / RATE, 0.25, 1e-3, 'backwards');
});

const doc = (audio: Partial<AudioSpec>[]): VideoDoc => ({ width: 100, height: 100, fps: 30, duration: 4, scenes: [], cues: {}, theme: { name: 't', colors: {}, sound: { bpm: 120, root: 50, tone: 'soft' } }, audio: audio.map((a) => ({ at: 0, gain: 1, scene: null, ...a })) }) as unknown as VideoDoc;
const level = (file: string, from: number, to: number, filter = 'anull') => { const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(from), '-t', String(to - from), '-i', file, '-af', filter, '-ac', '1', '-f', 'f32le', '-'], { windowsHide: true, maxBuffer: 1 << 26 }); return rms(new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))); };

test('music makes room for speech, carved only where the words are; buses add up and have one fader', { timeout: 120_000 }, async () => {
  const make = (name: string, ...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', ...args, join(folder, name)], { windowsHide: true });
  make('bed.wav', "aevalsrc='0.2*sin(2*PI*80*t)+0.2*sin(2*PI*1000*t)+0.2*sin(2*PI*9000*t)':d=4:s=48000"); make('talk.wav', "aevalsrc='0.4*sin(2*PI*350*t)*between(t,1.5,2.9)':d=4:s=48000"); make('note.wav', 'sine=frequency=3000:duration=4:sample_rate=48000');
  const mixed = async (name: string, audio: Partial<AudioSpec>[]) => { const out = join(folder, name); await mixAudio(doc(audio), { project: folder }, out); return out; };
  const drop = (file: string, hz: number) => { const f = `bandpass=f=${hz}:width_type=q:w=20`; return 20 * Math.log10(level(file, 2, 2.7, f) / level(file, 0.6, 1.3, f)); };
  const plain = await mixed('plain.wav', [{ type: 'music', src: 'bed.wav' }, { type: 'voice', src: 'talk.wav' }]);
  near(drop(plain, 1000), -10, 1, 'ducked'); near(drop(plain, 9000), drop(plain, 1000), 1.2, 'all of it alike');
  const carved = await mixed('carved.wav', [{ type: 'music', src: 'bed.wav', duck: { amount: 0.8, carve: true } }, { type: 'voice', src: 'talk.wav' }]);
  assert.ok(drop(carved, 80) > drop(carved, 1000) + 4 && drop(carved, 9000) > drop(carved, 1000) + 3, `${drop(carved, 80)} ${drop(carved, 1000)} ${drop(carved, 9000)}`);
  near(drop(await mixed('kept.wav', [{ type: 'music', src: 'bed.wav', duck: 0 }, { type: 'voice', src: 'talk.wav' }]), 1000), 0, 0.6, 'told not to duck');
  // A bus: two sounds, one fader over time.
  const bus = await mixed('bus.wav', [{ type: 'bus', bus: 'fx', volume: [[0, 1], [2, 1], [2.01, 0.1], [4, 0.1]] }, { type: 'sfx', src: 'note.wav', bus: 'fx' }, { type: 'sfx', src: 'talk.wav' }]);
  near(20 * Math.log10(level(bus, 3.1, 3.7, 'bandpass=f=3000:width_type=q:w=6') / level(bus, 0.4, 1.2, 'bandpass=f=3000:width_type=q:w=6')), -20, 1, 'the fader');
  await assert.rejects(mixed('x.wav', [{ type: 'sfx', src: 'note.wav', bus: 'nowhere' }]), /no bus "nowhere"/);
});

test('a grade that changes nothing is off, and two grades meet half way', () => {
  const none = gradeNumbers(undefined), one = gradeNumbers({ exposure: 1, gain: [1.2, 1, 1], only: { color: '#0000ff', saturation: -1 } });
  assert.equal(none.length, 28); assert.equal(none[19], 0); assert.equal(one[19], 1); near(one[20]!, 2 / 3, 1e-6, 'blue on the circle');
  const half = mixGrades(none, one, 0.5); assert.deepEqual([half[0], half[16], half[19], half[20]], [0.5, 1.1, 1, one[20]]);
});
