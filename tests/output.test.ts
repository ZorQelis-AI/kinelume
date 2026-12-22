// Output planning: which combinations are allowed, what each one becomes. No browser, no FFmpeg.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { finalArgs, OutputError, planOutput, segmentEncoder, soundArgs } from '../src/engine/output';

const ALL = 'libx264 libx265 libvpx-vp9 libsvtav1 libaom-av1 prores_ks ffv1 png gif';

test('the format follows the extension, and each format has a sensible codec', () => {
  const cases: [string, string, string][] = [
    ['out.mp4', 'mp4', 'h264'], ['out.m4v', 'mp4', 'h264'], ['out.mov', 'mov', 'h264'], ['out.webm', 'webm', 'vp9'],
    ['out.mkv', 'mkv', 'h264'], ['out.gif', 'gif', 'gif'], ['out.png', 'png', 'png'], ['OUT.MP4', 'mp4', 'h264'],
  ];
  for (const [file, format, codec] of cases) {
    const plan = planOutput(file);
    assert.equal(plan.format, format, file);
    assert.equal(plan.codec, codec, file);
  }
  assert.equal(planOutput('x.mov', { transparent: true }).codec, 'prores');
  assert.equal(planOutput('x.mkv', { transparent: true }).codec, 'vp9');
});

test('H.264 without alpha or --crf goes through the browser; everything else through FFmpeg', () => {
  assert.equal(planOutput('a.mp4').path, 'webcodecs');
  assert.equal(planOutput('a.mp4').segment, 'annexb');
  assert.equal(planOutput('a.mp4', { encoder: 'ffmpeg' }).path, 'ffmpeg');
  assert.equal(planOutput('a.mp4', { crf: 20 }).path, 'ffmpeg', '--crf is an FFmpeg setting');
  assert.equal(planOutput('a.mp4', { bitrate: 8e6 }).path, 'webcodecs', '--bitrate works in the browser too');
  for (const file of ['a.webm', 'a.gif', 'a.png']) assert.equal(planOutput(file).segment, 'mkv', file);
  assert.equal(planOutput('a.mov', { codec: 'h265' }).path, 'ffmpeg');
});

test('impossible combinations are refused with a reason', () => {
  const refuse = (file: string, request: Parameters<typeof planOutput>[1], pattern: RegExp) =>
    assert.throws(() => planOutput(file, request), (e: unknown) => e instanceof OutputError && pattern.test(e.message), `${file} ${JSON.stringify(request)}`);
  refuse('a.mp4', { transparent: true }, /cannot carry transparency/);
  refuse('a.mov', { codec: 'h264', transparent: true }, /cannot carry transparency/);
  refuse('a.webm', { codec: 'prores' }, /cannot hold prores/);
  refuse('a.mp4', { codec: 'prores' }, /cannot hold prores/);
  refuse('a.gif', { codec: 'h264' }, /cannot hold h264/);
  refuse('a.txt', {}, /Cannot tell the format/);
  refuse('a.mp4', { crf: 70 }, /from 0 to 51/);
  refuse('a.mp4', { crf: 1.5 }, /whole number/);
  refuse('a.mov', { codec: 'prores', crf: 10 }, /does not apply/);
  refuse('a.mp4', { bitrate: 10 }, /--bitrate/);
  refuse('a.webm', { encoder: 'webcodecs' }, /webcodecs only makes H.264/);
  refuse('a.mp4', { encoder: 'webcodecs', transparent: true }, /transparency/);
});

test('a PNG sequence becomes a numbered pattern', () => {
  assert.equal(planOutput(join('out', 'frames', '%04d.png')).target, join('out', 'frames', '%04d.png'));
  assert.equal(planOutput(join('out', 'shot.png')).target, join('out', 'shot-%05d.png'));
  assert.equal(planOutput(join('out', 'frames'), { format: 'png' }).target, join('out', 'frames', '%05d.png'));
});

test('quality settings reach the encoder, and change the cache key', () => {
  const crf = segmentEncoder(planOutput('a.mp4', { encoder: 'ffmpeg', crf: 23 }), ALL, 30);
  assert.equal(crf.name, 'libx264');
  assert.deepEqual(crf.args.slice(crf.args.indexOf('-crf'), crf.args.indexOf('-crf') + 2), ['-crf', '23']);
  const bitrate = segmentEncoder(planOutput('a.mp4', { encoder: 'ffmpeg', bitrate: 5e6 }), ALL, 30);
  assert.ok(bitrate.args.includes('-b:v') && !bitrate.args.includes('-crf'));
  assert.notEqual(planOutput('a.mp4', { crf: 20 }).key, planOutput('a.mp4', { crf: 21 }).key);
  assert.notEqual(planOutput('a.webm').key, planOutput('a.webm', { transparent: true }).key);
});

test('every FFmpeg segment is converted to BT.709 limited range, and alpha formats keep alpha', () => {
  for (const [file, request] of [['a.mp4', { encoder: 'ffmpeg' }], ['a.mov', { codec: 'h265' }], ['a.webm', {}], ['a.mkv', { codec: 'av1' }], ['a.mov', { codec: 'prores' }]] as const) {
    const { args } = segmentEncoder(planOutput(file, request), ALL, 30);
    const filter = args[args.indexOf('-vf') + 1]!;
    assert.match(filter, /out_color_matrix=bt709:out_range=tv/, file);
    assert.ok(args.includes('-color_range') && args[args.indexOf('-color_range') + 1] === 'tv', file);
  }
  assert.match(segmentEncoder(planOutput('a.webm', { transparent: true }), ALL, 30).args.join(' '), /yuva420p/);
  assert.match(segmentEncoder(planOutput('a.mov', { transparent: true }), ALL, 30).args.join(' '), /yuva444p10le.*-profile:v 4/);
  assert.match(segmentEncoder(planOutput('a.png', { transparent: true }), ALL, 30).args.join(' '), /bgra.*ffv1/);
});

test('a missing encoder is named, and fallbacks are used when they exist', () => {
  assert.throws(() => segmentEncoder(planOutput('a.webm'), 'libx264', 30), /no encoder for vp9/);
  assert.equal(segmentEncoder(planOutput('a.mp4', { encoder: 'ffmpeg' }), 'h264_nvenc', 30).name, 'h264_nvenc');
  assert.equal(segmentEncoder(planOutput('a.mkv', { codec: 'av1' }), 'libaom-av1', 30).name, 'libaom-av1');
});

test('the final step: audio codec per container, GIF palette, PNG numbering', () => {
  assert.ok(finalArgs(planOutput('a.webm'), true, 'o').join(' ').includes('libopus'));
  assert.ok(finalArgs(planOutput('a.mp4'), true, 'o').join(' ').includes('aac'));
  // With its noise shaping FFmpeg's encoder let one peak of films/race out 4 dB over the mix.
  assert.match(soundArgs('aac').join(' '), /-aac_tns 0/);
  assert.ok(!finalArgs(planOutput('a.mp4'), false, 'o').includes('1:a'));
  assert.match(finalArgs(planOutput('a.gif'), true, 'o').join(' '), /palettegen.*paletteuse/);
  assert.ok(!finalArgs(planOutput('a.gif'), true, 'o').includes('aac'), 'GIF has no sound');
  assert.match(finalArgs(planOutput('a.gif', { transparent: true }), false, 'o').join(' '), /reserve_transparent=1/);
  const png = finalArgs(planOutput('a.png'), false, 'o');
  assert.equal(png[png.indexOf('-pix_fmt') + 1], 'rgb24');
  assert.equal(png[png.indexOf('-start_number') + 1], '0', 'frames are numbered from 0, like the frame numbers');
  assert.equal(png[png.indexOf('-f') + 1], 'image2');
  const alpha = finalArgs(planOutput('a.png', { transparent: true }), false, 'o');
  assert.equal(alpha[alpha.indexOf('-pix_fmt') + 1], 'rgba');
  assert.ok(finalArgs(planOutput('a.mov', { codec: 'h265' }), false, 'o').includes('hvc1'), 'HEVC in MOV is tagged for Apple players');
});
