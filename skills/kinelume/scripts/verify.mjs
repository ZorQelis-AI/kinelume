#!/usr/bin/env node
// Checks a rendered video the way a viewer's player would, and can make a copy that plays everywhere.
//
//   node verify.mjs <video.mp4> [--expect-duration 52] [--expect-size 1920x1080] [--expect-fps 30]
//                               [--silent-ok] [--json]
//                               [--share [out.mp4]] [--max-mb 25]
//
// Reports: duration, frame count against duration, resolution, whether a large picture holds detail of its size or was
// enlarged, frame rate, codecs, colour tagging, the
// audio track and its loudness (integrated LUFS, loudness range, true peak). Exit code 1 when a problem
// would be visible or audible to a viewer; 0 otherwise (warnings do not fail it).
//
// --share writes "<name>-share.mp4": H.264 High, 8-bit 4:2:0, limited range, BT.709, faststart: the format
// every browser, phone and chat app accepts. With --max-mb it raises the CRF until the file fits.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : undefined;
};
// The video is the first argument that is not a flag or a flag's value; --share may be followed by an output name.
const valued = ['--expect-duration', '--expect-size', '--expect-fps', '--max-mb'];
const positional = args.map((a, i) => ({ a, i })).filter(({ a, i }) => !a.startsWith('--') && !valued.includes(args[i - 1]));
const file = positional[0]?.a;
const shareAt = args.indexOf('--share');
const sharePath = shareAt >= 0 ? positional.find((p) => p.i === shareAt + 1 && p.a !== file)?.a : undefined;
if (!file || flag('help')) {
  console.log('Usage: node verify.mjs <video.mp4> [--expect-duration S] [--expect-size WxH] [--expect-fps N] [--silent-ok] [--share [out.mp4]] [--max-mb N] [--json]');
  process.exit(file ? 0 : 2);
}
const path = resolve(file);
if (!existsSync(path)) {
  console.error(`No such file: ${path}`);
  process.exit(2);
}

const run = (command, commandArgs, options = {}) => {
  const out = spawnSync(command, commandArgs, { encoding: 'utf8', maxBuffer: 1 << 27, windowsHide: true, ...options });
  if (out.error) throw new Error(`Could not run ${command}: ${out.error.message}. Is FFmpeg on the PATH?`);
  return out;
};

/**
 * The clearest thing in a large picture that a picture of half its width could not hold: the greatest difference (0 to
 * 255) between a frame and itself made half as large and enlarged again, over ten frames. Real 4K with text or edges in
 * focus was measured at 86 to 141; 1080p that somebody enlarged stays under 30 on Windows and reached 36 on Linux, whose
 * fonts are drawn differently.
 */
function detail(target, duration) {
  let most = 0;
  for (let i = 0; i < 10; i++) {
    const out = run('ffmpeg', ['-v', 'error', '-ss', String((duration * (i + 0.5)) / 10), '-i', target, '-frames:v', '1', '-filter_complex',
      '[0:v]format=gray,split[a][b];[b]scale=trunc(iw/2):trunc(ih/2):flags=lanczos,scale=2*iw:2*ih:flags=lanczos[c];[a]crop=trunc(iw/2)*2:trunc(ih/2)*2[d];[d][c]blend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YMAX:file=-',
      '-f', 'null', '-']).stdout;
    most = Math.max(most, Number(/YMAX=([\d.]+)/.exec(out)?.[1] ?? 0));
  }
  return most;
}

/** What ffprobe says about a file, plus loudness when there is audio. */
function inspect(target) {
  const probe = run('ffprobe', ['-v', 'error', '-count_packets', '-show_entries',
    'format=duration,size,format_name:stream=codec_type,codec_name,profile,width,height,pix_fmt,avg_frame_rate,nb_read_packets,duration,sample_rate,channels,color_range,color_space,color_transfer,color_primaries',
    '-of', 'json', target]);
  if (probe.status !== 0) throw new Error(`ffprobe could not read the file: ${probe.stderr.trim().split(/\r?\n/).pop()}`);
  const data = JSON.parse(probe.stdout);
  const video = data.streams.find((s) => s.codec_type === 'video');
  const audio = data.streams.find((s) => s.codec_type === 'audio');
  const [num, den] = (video?.avg_frame_rate ?? '0/1').split('/').map(Number);
  const info = {
    bytes: Number(data.format.size),
    duration: Number(data.format.duration),
    video: video && {
      codec: video.codec_name, profile: video.profile, width: video.width, height: video.height, pixFmt: video.pix_fmt,
      fps: den ? num / den : 0, frames: Number(video.nb_read_packets),
      range: video.color_range, matrix: video.color_space, transfer: video.color_transfer, primaries: video.color_primaries,
      duration: Number(video.duration),
    },
    audio: audio && { codec: audio.codec_name, sampleRate: Number(audio.sample_rate), channels: audio.channels, duration: Number(audio.duration) },
  };
  if (video && video.width * video.height > 3.2e6) info.detail = detail(target, info.video.duration || info.duration);
  if (audio) {
    const loud = run('ffmpeg', ['-hide_banner', '-nostats', '-i', target, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr;
    // ebur128 prints "-inf" for true silence.
    const last = (pattern) => { const all = [...loud.matchAll(pattern)]; return all.length ? Number(all[all.length - 1][1].replace('-inf', '-Infinity')) : null; };
    info.loudness = {
      integrated: last(/\bI:\s+(-?[\d.]+|-inf)\s+LUFS/g),
      range: last(/\bLRA:\s+([\d.]+)\s+LU/g),
      truePeak: last(/\bPeak:\s+(-?[\d.]+|-inf)\s+dBFS/g),
    };
  }
  return info;
}

/** The problems a viewer would notice (errors) and the ones worth a look (warnings). */
function judge(info) {
  const problems = [];
  const bad = (level, code, message) => problems.push({ level, code, message });
  const v = info.video;
  if (!v) return [{ level: 'error', code: 'no-video', message: 'The file has no video stream.' }];
  if (!(info.duration > 0)) bad('error', 'no-duration', 'The file has no duration.');
  if (v.codec !== 'h264') bad('warn', 'codec', `The video is ${v.codec}, not H.264; some players and chat apps will not play it.`);
  const expected = Math.round(v.fps * (v.duration || info.duration));
  if (Math.abs(v.frames - expected) > 1) bad('error', 'frame-count', `The video has ${v.frames} frames but ${(v.duration || info.duration).toFixed(2)} s at ${v.fps.toFixed(2)} fps should have about ${expected}; frames were dropped or repeated.`);
  if (v.width % 2 || v.height % 2) bad('warn', 'odd-size', `${v.width}×${v.height} has an odd side; H.264 players may refuse it.`);
  if (info.detail !== undefined && info.detail < 48) bad('warn', 'enlarged', `The file is ${v.width}×${v.height}, but nothing in it is finer than a picture of half that size could show: it was probably enlarged, or everything is out of focus. Render the video itself at this size (kinelume render --size 4k) instead of enlarging a smaller file.`);
  if (v.pixFmt === 'yuvj420p' || v.range === 'pc') bad('warn', 'full-range', 'The video is tagged full-range (yuvj420p). Most players handle it, but some show washed-out or crushed colours; --share makes a limited-range copy.');
  if (v.matrix && v.matrix !== 'bt709') bad('warn', 'matrix', `The colour matrix is ${v.matrix}, not bt709; colours may shift slightly in some players.`);
  const a = info.audio;
  if (a) {
    if (Math.abs((a.duration || info.duration) - (v.duration || info.duration)) > 0.25) bad('error', 'av-length', `Audio is ${(a.duration || 0).toFixed(2)} s but video is ${(v.duration || 0).toFixed(2)} s: they will drift or end early.`);
    const l = info.loudness;
    if (l?.integrated !== null && l?.integrated !== undefined) {
      if (l.integrated < -40) bad('error', 'silent', `The soundtrack is almost silent (${l.integrated} LUFS).`);
      else if (l.integrated < -18) bad('warn', 'quiet', `The soundtrack is quiet (${l.integrated} LUFS; streaming services aim for about -14).`);
      else if (l.integrated > -10) bad('warn', 'loud', `The soundtrack is very loud (${l.integrated} LUFS); players may turn it down or it may distort.`);
    }
    if (l?.truePeak !== null && l?.truePeak !== undefined && l.truePeak > -0.5) bad('warn', 'peak', `The true peak is ${l.truePeak} dBFS; lossy encoders can clip above about -1.`);
  } else if (!flag('silent-ok')) {
    bad('warn', 'no-audio', 'The file has no audio track (pass --silent-ok if that is intended).');
  }
  const wantDuration = option('expect-duration');
  if (wantDuration && Math.abs(info.duration - Number(wantDuration)) > 0.1) bad('error', 'duration', `Expected ${wantDuration} s but the file is ${info.duration.toFixed(2)} s.`);
  const wantSize = option('expect-size');
  if (wantSize && wantSize !== `${v.width}x${v.height}`) bad('error', 'size', `Expected ${wantSize} but the file is ${v.width}x${v.height}.`);
  const wantFps = option('expect-fps');
  if (wantFps && Math.abs(v.fps - Number(wantFps)) > 0.01) bad('error', 'fps', `Expected ${wantFps} fps but the file is ${v.fps.toFixed(3)}.`);
  if (info.bytes > 100 * 1024 * 1024) bad('warn', 'size-on-disk', `The file is ${(info.bytes / 1048576).toFixed(0)} MB; use --share --max-mb to make a smaller copy.`);
  return problems;
}

/** Writes a compatible copy; returns its path, or throws with FFmpeg's last lines. */
function share(info) {
  const out = sharePath ? resolve(sharePath) : join(dirname(path), `${basename(path, extname(path))}-share.mp4`);
  if (out === path) throw new Error('The share copy would overwrite the original; give --share a different file name.');
  const v = info.video;
  const full = v.pixFmt === 'yuvj420p' || v.range === 'pc';
  const evenly = v.width % 2 || v.height % 2 ? 'scale=trunc(iw/2)*2:trunc(ih/2)*2,' : '';
  const filter = `${evenly}${full ? 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,' : ''}format=yuv420p`;
  const limit = option('max-mb') ? Number(option('max-mb')) : null;
  const ladder = limit ? [20, 23, 26, 29, 32, 35] : [20];
  let size = 0;
  for (const crf of ladder) {
    const done = run('ffmpeg', ['-v', 'error', '-y', '-i', path, '-map', '0:v:0', '-map', '0:a?', '-vf', filter, '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf),
      '-profile:v', 'high', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      ...(info.audio ? ['-c:a', info.audio.codec === 'aac' ? 'copy' : 'aac', ...(info.audio.codec === 'aac' ? [] : ['-b:a', '192k'])] : []),
      '-movflags', '+faststart', out]);
    if (done.status !== 0) throw new Error(`FFmpeg could not write the share copy: ${done.stderr.trim().split(/\r?\n/).slice(-2).join(' ')}`);
    size = statSync(out).size;
    if (!limit || size <= limit * 1048576) return { path: out, bytes: size, crf, fits: true };
  }
  return { path: out, bytes: size, crf: ladder[ladder.length - 1], fits: false };
}

let report;
try {
  const info = inspect(path);
  const problems = judge(info);
  report = { file: path, ...info, problems, ok: !problems.some((p) => p.level === 'error') };
  if (flag('share') && info.video) {
    report.share = share(info);
    const copy = inspect(report.share.path);
    report.share.problems = judge(copy).filter((p) => p.code !== 'no-audio' || !info.audio);
    report.share.frames = copy.video?.frames;
    if (copy.video && copy.video.frames !== info.video.frames) report.share.problems.push({ level: 'error', code: 'frame-count', message: `The copy has ${copy.video.frames} frames, the original ${info.video.frames}.` });
    if (report.share.problems.some((p) => p.level === 'error')) report.ok = false;
    if (option('max-mb') && !report.share.fits) report.share.problems.push({ level: 'warn', code: 'too-big', message: `Even at CRF ${report.share.crf} the copy is ${(report.share.bytes / 1048576).toFixed(1)} MB, over ${option('max-mb')} MB; shorten the video or lower its resolution.` });
  }
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

if (flag('json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const v = report.video;
  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
  console.log(`${basename(path)}  ${report.duration.toFixed(2)} s, ${mb(report.bytes)}`);
  if (v) console.log(`  video  ${v.codec} ${v.profile ?? ''} ${v.width}×${v.height} @ ${v.fps.toFixed(2)} fps, ${v.frames} frames, ${v.pixFmt}, ${v.range ?? 'range untagged'}, ${v.matrix ?? 'matrix untagged'}`);
  if (report.audio) {
    const l = report.loudness ?? {};
    const db = (n) => (n === -Infinity ? '-inf' : n);
    console.log(`  audio  ${report.audio.codec} ${report.audio.sampleRate} Hz ${report.audio.channels} ch, ${db(l.integrated)} LUFS, range ${l.range} LU, true peak ${db(l.truePeak)} dBFS`);
  } else console.log('  audio  none');
  for (const p of report.problems) console.log(`  ${p.level === 'error' ? 'ERROR' : 'warn '} ${p.code}: ${p.message}`);
  if (report.share) {
    console.log(`  share  ${report.share.path}  ${mb(report.share.bytes)} (CRF ${report.share.crf})`);
    for (const p of report.share.problems) console.log(`  ${p.level === 'error' ? 'ERROR' : 'warn '} share ${p.code}: ${p.message}`);
  }
  console.log(report.ok ? (report.problems.length ? 'OK, with warnings.' : 'OK.') : 'PROBLEMS FOUND.');
}
process.exit(report.ok ? 0 : 1);
