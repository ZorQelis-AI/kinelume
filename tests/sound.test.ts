// Scores, instruments, styles and effects: worked out in this process, measured as signals. Needs nothing but Node.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RATE, hz, loudnessOf, type Stereo } from '../src/audio/dsp';
import { effect } from '../src/audio/effects';
import { LEVELS } from '../src/audio/levels';
import { perform } from '../src/audio/perform';
import { voice } from '../src/audio/voices';
import { tempoOf } from '../src/engine/assets';
import { chained } from '../src/audio/chain';
import { chord, pitch, root, scale, score, times, voicing, type Track } from '../src/score';
import { EFFECTS, type EffectInfo, type EffectName } from '../src/score/effects';
import { INSTRUMENTS, STYLES, type InstrumentName } from '../src/score/instruments';
import { compose } from '../src/score/styles';

const none = async (): Promise<Stereo> => { throw new Error('no recordings here'); };
const peak = (s: Stereo) => s.reduce((top, c) => c.reduce((t, v) => Math.max(t, Math.abs(v)), top), 0);
const rms = (s: Stereo, from: number, to: number) => { let sum = 0; const [a, b] = [Math.round(from * RATE), Math.round(to * RATE)]; for (const c of s) for (let i = a; i < b; i++) sum += (c[i] ?? 0) ** 2; return Math.sqrt(sum / (2 * (b - a))); };
/** How much of a frequency there is in a stretch of a signal (Goertzel, with a soft window). */
function amount(x: Float32Array, f: number, from: number, length: number) {
  const c = 2 * Math.cos((2 * Math.PI * f) / RATE);
  let a = 0, b = 0;
  for (let i = 0; i < length; i++) { const y = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length)) + c * a - b; b = a; a = y; }
  return Math.sqrt(Math.max(0, a * a + b * b - c * a * b));
}

test('note names, chords, scales and voicings are what a musician expects', () => {
  assert.deepEqual(['C4', 'A4', 'F#3', 'Bb5', 'C-1', 61].map(pitch), [60, 69, 54, 82, 0, 61]);
  assert.deepEqual(chord('Am9', 3), [57, 60, 64, 67, 71]);
  assert.equal(root('D/F#', 2), 42);
  const d = scale('D4 dorian');
  assert.deepEqual([0, 2, 7, -1].map(d), [62, 65, 74, 60]);
  const parts = voicing(['Dm7', 'G7', 'Cmaj7'], 'A3', 'E5');
  for (const [k, notes] of parts.entries()) {
    assert.ok(notes.every((n) => n >= 57 && n <= 76), String(notes));
    if (k) for (const n of notes) assert.ok(Math.min(...parts[k - 1]!.map((m) => Math.abs(m - n))) <= 2, 'every voice moves by a step at most');
  }
  assert.throws(() => pitch('H4'), /not a note/);
  assert.throws(() => chord('Cwrong'), /not a chord/);
  assert.throws(() => scale('C4 sideways'), /not a scale/);
});

test('a line of music is read as it is written', () => {
  const made = score({ tempo: 120, beats: 4 }, (m) => {
    const box = m.track('musicbox', { human: 0 });
    assert.equal(box.play(m.bar(1), 'C4 E4:2 . [G4 B4]! _ | A4?', { hold: 1, velocity: 0.5 }), 11);
    m.track('kick').hits(0, 'x..X o');
    m.part({ at: 10, tempo: 60 }, () => { box.note(m.at(12), 'C5'); });
  });
  const [box, kick] = made.tracks;
  assert.deepEqual(box!.notes.map((n) => n.slice(0, 3)), [[2, 0.5, 60], [2.5, 1, 64], [4, 1, 67], [4, 1, 71], [5, 0.5, 69], [12, 1, 72]]);
  assert.ok(box!.notes[2]![3] > 0.6 && box!.notes[4]![3] < 0.4, 'loud and soft');
  assert.deepEqual(times(made, 'kick'), [0, 0.75, 1]);
  assert.equal(kick!.notes[1]![3] > kick!.notes[2]![3], true);
  assert.equal(made.seconds, 13);
  assert.deepEqual(JSON.parse(JSON.stringify(made)), made, 'a score is plain data');
  assert.throws(() => score({ tempo: 90 }, (m) => void m.track('kazoo' as InstrumentName)), /no instrument "kazoo"/);
  assert.throws(() => score({ tempo: 90 }, (m) => void m.track('piano', { wobble: 1 })), /"wobble" is not a setting of piano/);
  assert.throws(() => score({ tempo: 90 }, (m) => void m.track('piano').play(0, 'C4 (E4)')), /cannot be read|not a note/);
  assert.throws(() => score({ tempo: 90 }, (m) => void m.track('piano', { duck: 'kick' }).note(0, 'C4')), /there is none with that name/);
  assert.throws(() => times(made, 'oboe'), /no track "oboe"/);
});

test('every instrument sounds, in tune, at the level it was measured at, and the same every time', () => {
  for (const [name, { family }] of Object.entries(INSTRUMENTS) as [InstrumentName, { family: string }][]) {
    const play = { pitch: 57, seconds: 0.8, velocity: 0.7, settings: { vibrato: 0, tremolo: 0 }, seed: 3 }, sound = voice(name, play);
    assert.ok(sound.every((c) => c.every(Number.isFinite)), `${name} is a signal`);
    const top = peak(sound) * LEVELS[name][0];
    assert.ok(top > 0.02 && top < 1.2, `${name} peaks at ${top.toFixed(2)}`);
    assert.deepEqual(voice(name, play)[0].slice(0, 4000), sound[0].slice(0, 4000), `${name} is repeatable`);
    if (family === 'drum') continue;
    // The note itself is stronger than its neighbours a quarter tone away.
    const at = (cents: number) => amount(sound[0], hz(57) * 2 ** (cents / 1200), 4800, 28800);
    assert.ok(at(0) > at(50) && at(0) > at(-50), `${name} is in tune`);
  }
});

test('a score is played on time, in place, and ends', async () => {
  const music = score({ tempo: 60, room: { seconds: 0.3 } }, (m) => {
    m.track('block', { human: 0, room: 0, pan: -1 }).note(1, 'C5', 0.2, 1);
    m.track('block', { name: 'right', human: 0, room: 0, pan: 1 }).note(3, 'C5', 0.2, 1);
  });
  const out = await perform(music, 5, none);
  assert.equal(out[0].length, 5 * RATE);
  const first = out[0].findIndex((v) => Math.abs(v) > 0.05) / RATE;
  assert.ok(Math.abs(first - 1) < 0.004, `the first stroke comes at ${first}`);
  assert.ok(rms([out[0], out[0]], 1, 1.1) > 20 * rms([out[1], out[1]], 1, 1.1), 'on the left');
  assert.ok(rms([out[1], out[1]], 3, 3.1) > 20 * rms([out[0], out[0]], 3, 3.1), 'on the right');
  assert.ok(rms(out, 4.5, 5) < 1e-3, 'and then it is quiet');
  assert.ok(Math.abs(loudnessOf(await perform(compose({ style: 'acoustic', seconds: 12, tempo: 110, key: 45, tone: 'soft', seed: 1 }), 12, none)) + 17) < 1.5, 'every score is as loud as the next');
});

test('a recording is an instrument too: at its own pitch, and at others', async () => {
  const tone: Stereo = [0, 1].map(() => Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE))) as Stereo;
  const music = score({ tempo: 60 }, (m) => { m.track({ src: 'a.wav', pitch: 'A4' }, { human: 0, room: 0 }).note(0, 'A4', 0.9).note(1, 'A5', 0.4); });
  const [left] = await perform(music, 2, async (src) => { assert.equal(src, 'a.wav'); return tone; });
  assert.ok(amount(left, 440, 4800, 24000) > 10 * amount(left, 880, 4800, 24000));
  assert.ok(amount(left, 880, RATE + 2400, 12000) > 10 * amount(left, 440, RATE + 2400, 12000));
});

test('no two designs get the same music, and one design always gets the same', async () => {
  const wish = { seconds: 16, tempo: 112, key: 45, tone: 'soft' as const };
  const line = (seed: number, style: (typeof STYLES)[number]) => JSON.stringify(compose({ ...wish, style, seed }).tracks.map((t) => [t.instrument, t.notes.slice(0, 40).map((n) => n[2])]));
  for (const style of STYLES) {
    assert.equal(line(5, style), line(5, style));
    assert.equal(new Set(Array.from({ length: 12 }, (_, seed) => line(seed, style))).size, 12, `${style}: twelve seeds, twelve pieces`);
  }
  assert.equal(new Set(STYLES.map((style) => line(5, style))).size, STYLES.length);
  // Loud where the curve is high.
  const out = await perform(compose({ ...wish, style: 'cinematic', seconds: 24, seed: 2, arc: [[0, 0.15], [0.45, 0.15], [0.5, 1], [1, 1]] }), 24, none);
  assert.ok(rms(out, 14, 23) > 1.6 * rms(out, 1, 10), 'the music follows its curve');
  assert.equal((await perform(compose({ ...wish, style: 'ambient', seconds: 0, seed: 1 }), 0, none))[0].length, 0);
});

test('every sound effect is heard, stays under its limit, and is another take each time', () => {
  for (const [name, info] of Object.entries(EFFECTS) as [EffectName, EffectInfo][]) {
    const [a, again, b] = [effect(name, { seed: 1 }), effect(name, { seed: 1 }), effect(name, { seed: 2 })], top = peak(a);
    assert.ok(top > 0.05 && top <= info.top + 1e-6, `${name} peaks at ${top.toFixed(2)}`);
    assert.deepEqual(a[0].slice(0, 6000), again[0].slice(0, 6000), `${name} is repeatable`);
    assert.notDeepEqual(a[0].slice(0, 24000), b[0].slice(0, 24000), `${name} has takes`);
    if (info.lasts) assert.equal(effect(name, { seconds: 1.5 })[0].length, 1.5 * RATE, `${name} lasts as long as it is asked to`);
  }
});

test('the tempo of a recording is found', async () => {
  const beat = await perform(score({ tempo: 97 }, (m) => { const kick = m.track('kick', { human: 0 }), hat = m.track('hat', { human: 0 }); for (let b = 0; b < 40; b++) { kick.note(b + 0.5, 'C4'); hat.note(b + 1, 'C4', 1, 0.4); } }), 24, none);
  const found = tempoOf(beat)!;
  assert.ok(Math.abs(found.bpm - 97) < 0.5, `${found.bpm}`);
  assert.ok(Math.abs(found.first - 0.309) < 0.03, `${found.first}`);
  assert.equal(tempoOf(await perform(score({ tempo: 60 }, (m) => { m.track('pad').note(0, 'C4', 20); }), 20, none)), null, 'a held chord has none');
});

test('settings that would silence or shatter a sound are refused with what is possible', async () => {
  const clip = (): Stereo => [new Float32Array(4800).fill(0.1), new Float32Array(4800).fill(0.1)];
  for (const [fx, says] of [[{ type: 'compressor', ratio: 0 }, /"ratio" of the sound effect "compressor" is 0: use 1 to 1000/], [{ type: 'peak', hz: 800, gain: 3, q: 0 }, /"q".*0\.05 to 100/], [{ type: 'delay', feedback: 3 }, /"feedback".*0 to 0\.98/], [{ type: 'reverb', seconds: 1, size: 1e6 }, /"size"/]] as const) assert.throws(() => chained(clip(), fx as never), says);
  const track = (use: (t: Track) => void, mix: object = {}) => () => score({ tempo: 90 }, (m) => use(m.track('piano', mix as never)));
  assert.throws(track((t) => { t.note(0, 1e6); }), /cannot be heard/);
  assert.throws(track((t) => { t.note(0, 'C4', 1, NaN); }), /velocity of a note is NaN/);
  assert.throws(track((t) => { t.note(0, 'C4'); }, { gain: NaN }), /"gain" of the track is NaN/);
  // A drone may be written to last for ever; only what is heard is worked out.
  const [left] = await perform(score({ tempo: 90 }, (m) => { m.track('strings').note(0, 'C3', 1e9); }), 1.5, async () => { throw new Error('no recordings here'); });
  assert.equal(left.length, 1.5 * RATE);
  assert.ok(left.slice(-4800).some((x) => Math.abs(x) > 0.01));
});
