// Editing: the operations of a cutting room as pure functions, their files and history, the tools that listen and look, and
// edits from and for other programs. The media tests need FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checked, closeGaps, crossfade, cutFromSource, cutOut, edit, EditError, endOf, fromEDL, fromOTIO, insert, lengthOf, move, remove, roll, set, slide, slip, speed, split, toBeats, toEDL, toOTIO, trim, type Edit } from '../src/edit';
import { change, editsIn, historyOf, operate, peaks, readEdit, said, shotChanges, silences, startedLater, travel, written } from '../src/engine/editing';
import { gentle, sourceTime } from '../src/shared/timemap';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-edit-')), root = join(dirname(fileURLToPath(import.meta.url)), '..');
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const near = (a: number, b: number, by = 1e-3, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`);

/** Two pictures with their own sound, a third without, and music under all of it. */
const start = () => edit({ fps: 25, tracks: [
  { id: 'V1', kind: 'video', clips: [{ id: 'a', src: 'a.mp4', duration: 4, from: 10, link: 'a' }, { id: 'b', src: 'b.mp4', duration: 3, from: 2, link: 'b' }, { id: 'c', src: 'c.mp4', duration: 5, from: 1 }] },
  { id: 'A1', kind: 'audio', role: 'voice', clips: [{ id: 'as', src: 'a.mp4', duration: 4, from: 10, link: 'a' }, { id: 'bs', src: 'b.mp4', duration: 3, from: 2, link: 'b' }] },
  { id: 'M', kind: 'audio', role: 'music', locked: true, clips: [{ id: 'song', src: 'song.mp3', duration: 12 }] },
] });
const clip = (e: Edit, id: string) => { const c = e.tracks.flatMap((t) => t.clips).find((x) => x.id === id); assert.ok(c, `no clip ${id}`); return c; };
const row = (e: Edit, id = 'V1') => e.tracks.find((t) => t.id === id)!.clips.map((c) => [c.id, c.at, c.duration, c.from ?? 0]);

test('split, trim, roll, slip and slide move the right things and nothing else', () => {
  const e = start();
  assert.deepEqual(row(e), [['a', 0, 4, 10], ['b', 4, 3, 2], ['c', 7, 5, 1]]);
  const halves = split(e, 1.6, { clip: 'a' });
  assert.deepEqual(row(halves).slice(0, 2), [['a', 0, 1.6, 10], ['a-2', 1.6, 2.4, 11.6]]);
  assert.deepEqual(row(halves, 'A1').slice(0, 2), [['as', 0, 1.6, 10], ['as-2', 1.6, 2.4, 11.6]], 'its sound is cut with it');
  assert.notEqual(clip(halves, 'a').link, clip(halves, 'a-2').link, 'the halves are two pairs');
  // Off a frame boundary, a cut lands on the nearest frame.
  near(clip(split(e, 1.513, { clip: 'a' }), 'a-2').at, 1.52);

  const shorter = trim(e, 'a', { end: 3 });
  assert.deepEqual([clip(shorter, 'a').duration, clip(shorter, 'b').at], [3, 4], 'a gap is left');
  const closed = trim(e, 'a', { end: 3, ripple: true });
  assert.deepEqual([clip(closed, 'b').at, clip(closed, 'bs').at, clip(closed, 'c').at, clip(closed, 'song').duration], [3, 3, 6, 12], 'everything after follows; the locked track does not');
  const later = trim(e, 'b', { start: 5, ripple: true });
  assert.deepEqual([clip(later, 'b').at, clip(later, 'b').from, clip(later, 'b').duration, clip(later, 'c').at], [4, 3, 2, 6]);
  assert.throws(() => trim(e, 'c', { start: 5 }), /begins there/);

  const rolled = roll(e, 'a', 0.6);
  assert.deepEqual(row(rolled), [['a', 0, 4.6, 10], ['b', 4.6, 2.4, 2.6], ['c', 7, 5, 1]]);
  assert.deepEqual([clip(slip(e, 'b', 0.5), 'b').from, clip(slip(e, 'b', 0.5), 'bs').from, clip(slip(e, 'b', 0.5), 'b').at], [2.5, 2.5, 4]);
  assert.deepEqual(row(slide(e, 'b', -1)), [['a', 0, 3, 10], ['b', 3, 3, 2], ['c', 6, 6, 0]]);
  assert.deepEqual(start(), e, 'nothing was changed in place');
});

test('moving, removing, taking time out and inserting', () => {
  const e = start();
  const lifted = remove(e, 'b');
  assert.deepEqual([row(lifted).map((r) => r[0]), clip(lifted, 'c').at, row(lifted, 'A1').length], [['a', 'c'], 7, 1]);
  assert.equal(clip(remove(e, 'b', { ripple: true }), 'c').at, 4);
  assert.equal(row(remove(e, 'b', { alone: true }), 'A1').length, 2);
  assert.deepEqual(row(move(e, 'c', { at: 0, ripple: true })).map((r) => [r[0], r[1]]), [['c', 0], ['a', 5], ['b', 9]]);
  assert.throws(() => move(e, 'c', { at: 1 }), EditError, 'on top of another clip');
  const out = cutOut(e, 3, 5);
  assert.deepEqual(row(out).map((r) => [r[1], r[2]]), [[0, 3], [3, 2], [5, 5]]);
  near(lengthOf(out), 12, 0, 'the locked music stays as long as it was:');
  const over = insert(e, 'V1', { src: 'x.mp4', at: 3, duration: 2 }, { overwrite: true });
  assert.deepEqual(row(over).map((r) => [r[1], r[2]]), [[0, 3], [3, 2], [5, 2], [7, 5]]);
  const pushed = insert(e, 'V1', { src: 'x.mp4', at: 4, duration: 2 }, { ripple: true });
  assert.deepEqual([clip(pushed, 'b').at, clip(pushed, 'bs').at], [6, 6]);
  assert.deepEqual(row(closeGaps(lifted, 'V1')).map((r) => r[1]), [0, 4]);
});

test('speed, fades, beats and words', () => {
  const e = start();
  const fast = speed(e, 'b', 2, { ripple: true });
  assert.deepEqual([clip(fast, 'b').duration, clip(fast, 'bs').duration, clip(fast, 'c').at], [1.52, 1.52, 5.52]);
  const back = speed(e, 'b', -1);
  assert.deepEqual([clip(back, 'b').from, clip(back, 'b').duration], [5, 3], 'backwards starts at the end of what was shown');
  near(sourceTime(3, 5, -1), 2);
  const faded = crossfade(e, 'bs', 0.4);
  assert.deepEqual([clip(faded, 'bs').at, clip(faded, 'bs').from, clip(faded, 'bs').fadeIn, clip(faded, 'as').fadeOut], [3.6, 1.6, 0.4, 0.4]);
  assert.deepEqual(clip(crossfade(e, 'b', 0.5, 'wipe'), 'b').transition, { type: 'wipe', duration: 0.5 });
  assert.deepEqual(row(toBeats(e, 'V1', [0, 1.9, 3.8, 5.7, 7.6], { within: 0.3 })).map((r) => r[1]), [0, 3.8, 7]);
  const cut = cutFromSource(e, 'a', [[11, 12], [13, 13.5]]);
  assert.deepEqual(row(cut).slice(0, 3).map((r) => [r[1], r[2], r[3]]), [[0, 1, 10], [1, 1, 12], [2, 0.48, 13.52]], 'on whole frames');
  const talk = said([{ word: 'So', start: 0, end: 0.2 }, { word: 'um,', start: 0.5, end: 0.8 }, { word: 'you', start: 1, end: 1.2 }, { word: 'know', start: 1.2, end: 1.5 }, { word: 'yes.', start: 1.9, end: 2.3 }], ['um', 'you know']);
  assert.deepEqual(talk.map((w) => w.text), ['um,', 'you know']);
  assert.ok(talk[0]!.from > 0.2 && talk[0]!.from <= 0.5 && talk[0]!.to >= 0.8 && talk[0]!.to <= 1);
});

test('time maps: ramps add up, and only gentle ones keep their pitch', () => {
  near(sourceTime(2, 1, [[0, 1], [2, 0]]), 2);
  near(sourceTime(5, 0, [[0, 1], [1, 1], [1, 0.5], [3, 0.5]]), 1 + 4 * 0.5);
  // Never a jump: the source moves on by the speed between any two moments.
  const ramp: [number, number][] = [[0, 1], [0.4, 0.13], [3.3, 0.13], [3.9, 1.5]];
  for (let t = 0; t < 5; t += 0.01) { const step = sourceTime(t + 0.01, 0, ramp) - sourceTime(t, 0, ramp); assert.ok(step > 0.0012 && step < 0.0151, `${t}: ${step}`); }
  assert.deepEqual([gentle(1.5), gentle(-1), gentle(ramp)], [true, false, false]);
});

test('an edit that cannot be is refused with a reason', () => {
  const e = start();
  assert.throws(() => checked({ tracks: [] }), /version 1/);
  assert.throws(() => checked({ ...e, tracks: [{ id: 'V1', kind: 'video', clips: [{ id: 'a', src: 'a', at: 0, duration: 2 }, { id: 'b', src: 'b', at: 1, duration: 2 }] }] }), /overlap/);
  assert.throws(() => set(e, 'nobody', { gain: 1 }), /no clip "nobody"/);
  assert.throws(() => roll(e, 'c', 1), /Nothing follows/);
  assert.throws(() => insert(e, 'V9', { src: 'x', at: 0, duration: 1 }), /no track "V9"/);
  assert.throws(() => checked({ ...e, tracks: [{ id: 'V1', kind: 'video' }] }), /needs an id, a kind and clips/);
  assert.throws(() => set(e, 'a', { at: '3' as never }), /needs a place/); assert.throws(() => set(e, 'a', { speed: 'fast' as never }), /speed of "fast"/); assert.throws(() => set(e, 'a', { from: -1 }), /starts at -1/);
});

test('OpenTimelineIO and EDL carry an edit there and back', () => {
  const e = set(speed(crossfade(start(), 'b', 0.4), 'c', 0.5), 'a', { grade: { exposure: 0.3 } }), back = fromOTIO(toOTIO(e));
  assert.deepEqual(back.tracks.map((t) => [t.id, t.kind, t.role]), e.tracks.map((t) => [t.id, t.kind, t.role]));
  for (const t of e.tracks) for (const c of t.clips) { const b = clip(back, c.id); near(b.at, c.at, 0.021, `${c.id} at`); near(b.duration, c.duration, 0.021); near(b.from ?? 0, c.from ?? 0, 0.021); assert.deepEqual([b.src, b.speed, b.transition, b.grade], [c.src, c.speed, c.transition, c.grade]); }
  const list = toEDL(e, { title: 'TEST' });
  assert.match(list, /^TITLE: TEST/);
  assert.match(list, /001 {2}AX {7}V {5}C {9}00:00:10:00 00:00:14:00 00:00:00:00 00:00:04:00/);
  assert.match(list, /D {4}010 00:00:02:00/);
  const from = fromEDL(list.replace(/00:00:(\d\d:\d\d)(?= \S+$)/gm, '00:00:$1'), { fps: 25 });
  assert.deepEqual(row(from).map((r) => [r[1], r[2], r[3]]), row(e).map((r) => [r[1], r[2], r[3]]));
  assert.equal(from.tracks[0]!.clips[1]!.src, 'b.mp4');
  assert.throws(() => fromOTIO('{"OTIO_SCHEMA":"Clip.1"}'), /not a timeline/);
  assert.throws(() => fromEDL('nothing'), /No events/);
});

test('changes are written, remembered, undone and done again, also after a change by hand', async () => {
  const file = join(folder, 'history', 'cut.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, written(start()));
  assert.equal(readFileSync(file, 'utf8').split('\n').filter((l) => /"src"/.test(l)).length, 6, 'a clip to a line');
  await operate(file, 'trim', ['a', { end: 3, ripple: true }]);
  await operate(file, 'remove', ['c', {}]);
  assert.equal((await historyOf(file)).steps.length, 3);
  await travel(file, -1);
  assert.equal(clip(await readEdit(file), 'c').at, 6);
  await travel(file, 1);
  assert.throws(() => clip({ ...start(), tracks: [] }, 'c'));
  assert.equal((await readEdit(file)).tracks[0]!.clips.length, 2);
  await assert.rejects(travel(file, 1), /nothing to redo/);
  // Somebody opens the file in an editor.
  writeFileSync(file, JSON.stringify(set(await readEdit(file), 'a', { gain: 0.5 })));
  await operate(file, 'slip', ['b', 0.2]);
  await travel(file, -1);
  assert.equal(clip(await readEdit(file), 'a').gain, 0.5, 'their change is a step of its own');
  await travel(file, -1);
  assert.equal(clip(await readEdit(file), 'a').gain, undefined);
  await assert.rejects(async () => operate(file, 'constructor', []), /no operation/);
  await assert.rejects(change(file, 'nonsense', (e) => ({ ...e, fps: -1 })), EditError);
  assert.equal(clip(await readEdit(file), 'a').duration, 3, 'a refused change leaves the file alone');
  // Somebody else writes while a slow tool is still listening: both changes are there afterwards.
  let slow = 0;
  await change(file, 'slow', async (e) => { if (!slow++) writeFileSync(file, written(set(e, 'b', { gain: 0.25 }))); return set(e, 'a', { gain: 0.75 }); });
  { const now = await readEdit(file); assert.deepEqual([clip(now, 'a').gain, clip(now, 'b').gain, slow], [0.75, 0.25, 2]); }
  // A damaged history is begun anew; the edit is not lost with it.
  writeFileSync(join(dirname(file), '.kinelume/history/cut.json.json'), '{"now":3}');
  await operate(file, 'set', ['a', { gain: 1 }]); assert.equal((await historyOf(file)).steps.length, 2);
  // Two at once wait for each other.
  await Promise.all([operate(file, 'set', ['a', { note: 'x' }]), operate(file, 'set', ['b', { note: 'y' }])]);
  const both = await readEdit(file);
  assert.deepEqual([clip(both, 'a').note, clip(both, 'b').note], ['x', 'y']);
  assert.deepEqual((await editsIn(join(folder, 'history'))).map((f) => f.file), [file], 'the history itself is not taken for an edit');
});

test('the tools hear pauses, find shots, line up recordings and cut from the command line', { timeout: 120_000 }, async () => {
  const dir = join(folder, 'media'), at = (name: string) => join(dir, name), ff = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { windowsHide: true });
  mkdirSync(dir, { recursive: true });
  // "Speech": bursts of band-limited noise of uneven length, with silence and a little hiss between them.
  const says = 'between(t,0.3,1.1)+between(t,1.35,2.2)+between(t,3.4,4.3)+between(t,4.45,5.0)+between(t,6.6,7.9)';
  ff('-f', 'lavfi', '-i', `anoisesrc=color=pink:seed=3:duration=9:sample_rate=48000`, '-af', `volume='0.004+0.6*(${says})*(0.6+0.4*sin(37*t)*sin(5.3*t))':eval=frame,highpass=f=150,lowpass=f=4000`, at('mic.wav'));
  ff('-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=25:duration=7.6', '-ss', '1.3', '-i', at('mic.wav'), '-af', 'volume=0.3,highpass=f=400', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-shortest', at('camera.mp4'));
  ff('-f', 'lavfi', '-i', 'color=red:size=320x180:rate=25:duration=1', '-f', 'lavfi', '-i', 'color=blue:size=320x180:rate=25:duration=1.4', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=1', '-filter_complex', '[0][1][2]concat=n=3:v=1[v]', '-map', '[v]', '-pix_fmt', 'yuv420p', at('shots.mp4'));

  const pauses = await silences(at('mic.wav'), { longer: 0.6 });
  assert.equal(pauses.length, 3, JSON.stringify(pauses));
  near(pauses[0]![0], 2.2 + 0.12, 0.05); near(pauses[0]![1], 3.4 - 0.12, 0.05);
  const changes = await shotChanges(at('shots.mp4'));
  assert.equal(changes.length, 2); near(changes[0]!, 1, 0.05); near(changes[1]!, 2.4, 0.05);
  const later = await startedLater(at('mic.wav'), at('camera.mp4'));
  assert.ok(later.sure); near(later.seconds, 1.3, 0.03, 'the camera started');
  assert.equal((await startedLater(at('mic.wav'), at('mic.wav'))).seconds, 0);
  assert.ok((await peaks(at('mic.wav'))).length >= 449);

  const run = (...args: string[]) => { const r = spawnSync(process.execPath, ['--import', 'tsx', join(root, 'src/cli.ts'), 'edit', at('cut.json'), ...args, '--json'], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) as { ok: boolean; edit: Edit; notes: string[]; error?: string } }; };
  const made = run('new', at('camera.mp4'), at('shots.mp4'), at('mic.wav')).out;
  assert.deepEqual(made.edit.tracks.map((t) => t.clips.length), [2, 1, 1]);
  const lined = run('sync', 'mic', 'camera').out.edit;
  near(clip(lined, 'mic').at - (clip(lined, 'mic').from ?? 0), -1.3, 0.05, 'the microphone began earlier:');
  assert.equal(run('roll', 'camera', '-0.4').code, 0, 'a negative number is a number');
  const louder = clip(run('set', 'mic', 'gain=0.5', 'note=close to the voice').out.edit, 'mic');
  assert.deepEqual([louder.gain, louder.note], [0.5, 'close to the voice'], 'without JSON, whose quotes Windows PowerShell takes away');
  assert.match(run('set', 'mic', '{gain:0.5}').out.error!, /Write name=value instead/);
  assert.equal(run('undo').code, 0);
  const long = run('trim', 'shots', '--end', '14').out;
  assert.match(long.notes.join(), /past the end/);
  assert.equal(run('undo').code, 0);
  // An edit from somebody else that names what is not in the project, or a list of other files.
  writeFileSync(at('list.m3u8'), '#EXTM3U\n#EXTINF:9,\nmic.wav\n');
  for (const src of ['../../../secret.wav', 'list.m3u8']) { writeFileSync(at('theirs.json'), written(edit({ fps: 25, tracks: [{ id: 'A1', kind: 'audio', clips: [{ id: 'x', src, duration: 5 }] }] }))); const r = spawnSync(process.execPath, ['--import', 'tsx', join(root, 'src/cli.ts'), 'edit', at('theirs.json'), 'silence', 'x', '--json'], { cwd: root, encoding: 'utf8' }); assert.match(JSON.parse(r.stdout).error, /not a media file inside the project/); }
  assert.equal(run('trim', 'nobody', '--end', '2').code, 1);
  assert.equal(run('frobnicate').code, 2);
  // Names that mean something in an address come back as they were.
  ff('-f', 'lavfi', '-i', 'sine=duration=1', at('take #1 50%.wav')); assert.equal(run('insert', 'take #1 50%.wav', '--track', 'A2').code, 0);
  assert.equal(run('speed', 'shots', '2', '--ripple').code, 0); assert.equal(run('crossfade', 'shots', '0.4', 'wipe').code, 0);
  assert.equal(run('insert', join(root, 'package.json')).code, 2, 'only files of the project');
  run('export', at('cut.otio'));
  assert.match(readFileSync(at('cut.otio'), 'utf8'), /take%20%231%2050%25\.wav/);
  const again = (words: string[], file: string) => { const r = spawnSync(process.execPath, ['--import', 'tsx', join(root, 'src/cli.ts'), 'edit', file, ...words, '--json'], { cwd: root, encoding: 'utf8' }); return JSON.parse(r.stdout) as { ok: boolean; edit: Edit; missing: string[] }; };
  const back = again(['import', at('cut.otio')], at('back.json')); assert.deepEqual([back.ok, back.missing], [true, []]); assert.ok(back.edit.tracks.some((t) => t.clips.some((c) => c.src === 'take #1 50%.wav')));
  run('export', at('cut.edl')); const listed = again(['import', at('cut.edl'), '--fps', '25'], at('listed.json')); assert.equal(listed.ok, true, JSON.stringify(listed).slice(0, 300));
  assert.ok(existsSync(at('cut.otio')));
  assert.equal(endOf(clip(fromOTIO(readFileSync(at('cut.otio'), 'utf8')), 'shots')) > 7, true);
});

test('at a broadcast frame rate a cut that is there already is not made again, and a crossfade fits its clips', () => {
  const e = edit({ fps: 23.976, tracks: [{ id: 'V1', kind: 'video', clips: [{ id: 'a', src: 'a.mp4', duration: 0.626 }, { id: 'b', src: 'b.mp4', duration: 0.834, from: 2 }, { id: 'c', src: 'c.mp4', duration: 2 }] }, { id: 'A1', kind: 'audio', clips: [{ id: 'm', src: 'm.wav', at: 0, duration: 1 }, { id: 'n', src: 'n.wav', at: 1, duration: 1, from: 0.4 }] }] });
  for (const t of [1.4572985, endOf(e.tracks[0]!.clips[0]!), 1.46, 1.4597]) for (const c of checked(split(e, t)).tracks.flatMap((x) => x.clips)) assert.ok(c.duration > 0.04, `${c.id} at ${t}: ${c.duration}`);
  assert.throws(() => crossfade(e, 'c', 5), /up to 0\.83 s/);
  assert.throws(() => crossfade(e, 'n', -1), EditError);
  assert.equal(checked(crossfade(e, 'n', 0.3)).tracks[1]!.clips[1]!.fadeIn, 0.3);
  for (const wrong of [() => closeGaps(e, 'V9'), () => toBeats(e, 'V9', [1])]) assert.throws(wrong, /There is no track "V9"\. Tracks: V1, A1/);
  assert.throws(() => slip(e, 'b', NaN), EditError);
});
