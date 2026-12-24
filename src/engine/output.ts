// What a render produces: container, codec, transparency, quality, audio, and the FFmpeg arguments for each step.
// Everything here is pure (no FFmpeg, no browser), so every combination can be tested quickly.
import { basename, dirname, extname, join } from 'node:path';

export const FORMATS = ['mp4', 'mov', 'webm', 'mkv', 'gif', 'png'] as const;
export const CODECS = ['h264', 'h265', 'vp9', 'av1', 'prores', 'gif', 'png'] as const;
export type Format = (typeof FORMATS)[number];
export type Codec = (typeof CODECS)[number];

export interface OutputRequest {
  /** Container; inferred from the file extension when left out. */
  format?: Format;
  /** Video codec; each format has a sensible default. */
  codec?: Codec;
  /** Keep the alpha channel (VP9 in WebM or MKV, ProRes 4444 in MOV or MKV, PNG, GIF). */
  transparent?: boolean;
  /** Constant quality for software encoders: lower is better and larger. Uses the codec's own scale. */
  crf?: number;
  /** Target video bitrate in bits per second (overrides `crf`). */
  bitrate?: number;
  /** The picture is larger than 1440p (see `isLarge`): better quality when none is asked for. */
  large?: boolean;
  /** `webcodecs` (the browser's hardware or software H.264), `ffmpeg`, or `auto`. */
  encoder?: 'auto' | 'webcodecs' | 'ffmpeg';
}

export class OutputError extends Error {}

/** How each scene is stored before the scenes are joined. */
export type SegmentKind =
  /** Raw H.264 (Annex B) from the browser's encoder; scenes join by appending bytes. */
  | 'annexb'
  /** Matroska with the final codec, or a lossless one (FFV1) for GIF and PNG; scenes join with FFmpeg's concat demuxer. */
  | 'mkv';

export interface OutputPlan {
  format: Format;
  codec: Codec;
  transparent: boolean;
  /** Frames go through the browser's encoder (fast, H.264 only) or are read back and piped to FFmpeg. */
  path: 'webcodecs' | 'ffmpeg';
  segment: SegmentKind;
  crf: number | null;
  bitrate: number | null;
  audio: 'aac' | 'opus' | null;
  /** Where the result goes. For a PNG sequence this is a printf pattern such as `frames/%05d.png`. */
  target: string;
  /** Identifies everything that changes encoded bytes; part of every segment's cache key. */
  key: string;
}

const EXTENSIONS: Record<string, Format> = { '.mp4': 'mp4', '.m4v': 'mp4', '.mov': 'mov', '.webm': 'webm', '.mkv': 'mkv', '.gif': 'gif', '.png': 'png' };

const ALLOWED: Record<Format, Codec[]> = {
  mp4: ['h264', 'h265', 'av1', 'vp9'],
  mov: ['h264', 'h265', 'prores'],
  webm: ['vp9', 'av1'],
  mkv: ['h264', 'h265', 'vp9', 'av1', 'prores'],
  gif: ['gif'],
  png: ['png'],
};
const ALPHA: Codec[] = ['vp9', 'prores', 'png', 'gif'];

/** Default constant quality per codec, chosen to be visually transparent for motion graphics. */
export const DEFAULT_CRF: Partial<Record<Codec, number>> = { h264: 18, h265: 22, vp9: 30, av1: 32 };
/** Above 1440p what an encoder drops first is what the size is for, detail finer than 1080p: it gets this much less to drop. */
const LARGE_CRF = 3;
export const isLarge = (width: number, height: number) => width * height > 4.5e6;
const CRF_RANGE: Partial<Record<Codec, [number, number]>> = { h264: [0, 51], h265: [0, 51], vp9: [0, 63], av1: [0, 63] };

/** For a PNG sequence: `frames/%05d.png` stays, `frames.png` becomes `frames-%05d.png`, a folder gets `%05d.png`. */
function pngPattern(file: string) {
  if (/%0?\d*d/.test(basename(file))) return file;
  if (extname(file).toLowerCase() === '.png') return join(dirname(file), `${basename(file, extname(file))}-%05d.png`);
  return join(file, '%05d.png');
}

export function planOutput(file: string, request: OutputRequest = {}): OutputPlan {
  const inferred = EXTENSIONS[extname(file).toLowerCase()];
  const format = request.format ?? inferred;
  if (!format) throw new OutputError(`Cannot tell the format of "${basename(file)}". Use one of .${Object.keys(EXTENSIONS).map((e) => e.slice(1)).join(', .')}, or pass --format.`);
  if (!FORMATS.includes(format)) throw new OutputError(`Unknown format "${format}". Formats: ${FORMATS.join(', ')}.`);
  const transparent = !!request.transparent;
  const codec: Codec = request.codec ?? ({
    mp4: 'h264', mov: transparent ? 'prores' : 'h264', webm: 'vp9', mkv: transparent ? 'vp9' : 'h264', gif: 'gif', png: 'png',
  } as const)[format];
  if (!CODECS.includes(codec)) throw new OutputError(`Unknown codec "${codec}". Codecs: ${CODECS.join(', ')}.`);
  if (!ALLOWED[format].includes(codec)) throw new OutputError(`A .${format} file cannot hold ${codec}. Use ${ALLOWED[format].join(' or ')}, or another format.`);
  if (transparent && !ALPHA.includes(codec)) {
    throw new OutputError(`${codec} cannot carry transparency. For a transparent video use .webm (VP9) or .mov (ProRes 4444); for images, .png or .gif.`);
  }

  const range = CRF_RANGE[codec];
  if (request.crf !== undefined) {
    if (!range) throw new OutputError(`--crf does not apply to ${codec}.`);
    if (!Number.isInteger(request.crf) || request.crf < range[0] || request.crf > range[1]) throw new OutputError(`--crf for ${codec} must be a whole number from ${range[0]} to ${range[1]}, not ${request.crf}.`);
  }
  if (request.bitrate !== undefined && !(Number.isFinite(request.bitrate) && request.bitrate >= 100_000 && request.bitrate <= 500_000_000)) {
    throw new OutputError(`--bitrate must be from 100k to 500M bits per second, not ${request.bitrate}.`);
  }
  if (request.bitrate !== undefined && (codec === 'gif' || codec === 'png' || codec === 'prores')) throw new OutputError(`--bitrate does not apply to ${codec}.`);

  // The browser encodes H.264 only, has no constant-quality mode we rely on, and cannot keep alpha.
  const encoder = request.encoder ?? 'auto';
  const browserCan = codec === 'h264' && !transparent && request.crf === undefined;
  if (encoder === 'webcodecs' && !browserCan) {
    throw new OutputError(`--encoder webcodecs only makes H.264 without --crf or transparency; use --encoder auto or ffmpeg for ${codec}${transparent ? ' with transparency' : ''}${request.crf !== undefined ? ' with --crf' : ''}.`);
  }
  const path = browserCan && encoder !== 'ffmpeg' ? 'webcodecs' : 'ffmpeg';
  const crf = path === 'ffmpeg' && request.bitrate === undefined ? request.crf ?? (DEFAULT_CRF[codec] === undefined ? null : DEFAULT_CRF[codec] - (request.large ? LARGE_CRF : 0)) : null;
  const bitrate = request.bitrate ?? null;
  const audio = format === 'gif' || format === 'png' ? null : format === 'webm' ? 'opus' : 'aac';
  const target = format === 'png' ? pngPattern(file) : file;
  const key = JSON.stringify(['out1', codec, transparent, path, crf, bitrate]);
  return { format, codec, transparent, path, segment: path === 'webcodecs' ? 'annexb' : 'mkv', crf, bitrate, audio, target, key };
}

/** BT.709 tags, limited range: what players, browsers and platforms expect from SDR video. */
export const COLOR_TAGS = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'];

export interface EncoderChoice { name: string; args: string[] }

/**
 * How frames reach FFmpeg. `i420`: converted to BT.709 limited range on the GPU (the same conversion the browser's
 * encoder gets) and packed as 4:2:0, about three eighths of RGBA; for opaque 4:2:0 output of even size. `rgba`:
 * everything else (alpha, 4:2:2 or 4:4:4, RGB intermediates), converted by FFmpeg.
 */
export type RawFormat = 'rgba' | 'i420';
export function rawFormat(plan: OutputPlan, width: number, height: number): RawFormat {
  const four20 = ['h264', 'h265', 'vp9', 'av1'].includes(plan.codec);
  return four20 && !plan.transparent && width % 2 === 0 && height % 2 === 0 ? 'i420' : 'rgba';
}

/** FFmpeg's input arguments for raw frames in `format`. */
export function rawInput(format: RawFormat, width: number, height: number, fps: number | string): string[] {
  const pixels = format === 'i420' ? ['-pix_fmt', 'yuv420p', ...COLOR_TAGS] : ['-pix_fmt', 'rgba'];
  return ['-f', 'rawvideo', ...pixels, '-s', `${width}x${height}`, '-r', String(fps), '-i', '-'];
}

/**
 * The FFmpeg encoder and its arguments for one scene, given the encoders this FFmpeg has. RGBA frames (straight
 * alpha, bottom row first) are converted to BT.709 limited range here; I420 frames arrive converted and top row first.
 * `pixels` is the size of a frame: above 1440p x264's `faster` came out as true as `medium` at the same --crf (SSIM 0.9945
 * against 0.9940 on rendered 4K), a quarter smaller and more than twice as fast. With 8 threads and a look-ahead of 10 frames
 * instead of what x264 chooses by itself, the file is the same and its memory 1.7 GB instead of 3.7.
 */
export function segmentEncoder(plan: OutputPlan, available: string, fps: number, input: RawFormat = 'rgba', pixels = 0): EncoderChoice {
  const pace = pixels > 4.5e6 ? 'faster' : 'medium', light = pixels > 4.5e6 ? ['-threads', '8', '-rc-lookahead', '10'] : [];
  const has = (name: string) => new RegExp(`\\b${name}\\b`).test(available);
  const quality = (crfFlag = '-crf') => (plan.bitrate !== null ? ['-b:v', String(plan.bitrate)] : plan.crf !== null ? [crfFlag, String(plan.crf)] : []);
  // setparams tags the frames themselves: some FFmpeg builds (Ubuntu's 8.x) let untagged frames override -color_primaries.
  const tags = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';
  const yuv = (pix: string) => input === 'i420' && pix === 'yuv420p'
    ? ['-vf', tags, ...COLOR_TAGS]
    : ['-vf', `vflip,scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=${pix},${tags}`, ...COLOR_TAGS];
  const gop = ['-g', String(Math.max(1, Math.round(fps * 2)))];
  switch (plan.codec) {
    case 'h264':
      if (has('libx264')) return { name: 'libx264', args: [...yuv('yuv420p'), '-c:v', 'libx264', '-preset', pace, ...light, ...quality(), ...gop] };
      for (const name of ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf', 'libopenh264']) {
        if (has(name)) return { name, args: [...yuv('yuv420p'), '-c:v', name, ...(plan.bitrate !== null ? ['-b:v', String(plan.bitrate)] : ['-b:v', '16M']), ...gop] };
      }
      break;
    case 'h265':
      if (has('libx265')) return { name: 'libx265', args: [...yuv('yuv420p'), '-c:v', 'libx265', '-preset', pace, ...quality(), '-x265-params', 'log-level=error', ...gop] };
      for (const name of ['hevc_nvenc', 'hevc_qsv', 'hevc_amf']) {
        if (has(name)) return { name, args: [...yuv('yuv420p'), '-c:v', name, ...(plan.bitrate !== null ? ['-b:v', String(plan.bitrate)] : ['-b:v', '12M']), ...gop] };
      }
      break;
    case 'vp9':
      if (has('libvpx-vp9')) {
        return {
          name: 'libvpx-vp9',
          args: [...yuv(plan.transparent ? 'yuva420p' : 'yuv420p'), '-c:v', 'libvpx-vp9', ...quality(), ...(plan.bitrate === null ? ['-b:v', '0'] : []),
            '-deadline', 'good', '-cpu-used', '2', '-row-mt', '1', ...(plan.transparent ? ['-auto-alt-ref', '0'] : []), ...gop],
        };
      }
      break;
    case 'av1':
      if (has('libsvtav1')) return { name: 'libsvtav1', args: [...yuv('yuv420p'), '-c:v', 'libsvtav1', '-preset', '8', ...quality(), '-svtav1-params', 'tune=0', ...gop] };
      if (has('libaom-av1')) return { name: 'libaom-av1', args: [...yuv('yuv420p'), '-c:v', 'libaom-av1', '-cpu-used', '6', '-row-mt', '1', ...quality(), ...(plan.bitrate === null ? ['-b:v', '0'] : []), ...gop] };
      break;
    case 'prores':
      if (has('prores_ks')) {
        return plan.transparent
          ? { name: 'prores_ks', args: [...yuv('yuva444p10le'), '-c:v', 'prores_ks', '-profile:v', '4', '-vendor', 'apl0', '-alpha_bits', '16'] }
          : { name: 'prores_ks', args: [...yuv('yuv422p10le'), '-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0'] };
      }
      break;
    case 'gif':
    case 'png':
      // Lossless RGB(A) per scene; the GIF palette or the PNG files are made from the joined scenes.
      if (has('ffv1')) return { name: 'ffv1', args: ['-vf', `vflip,format=${plan.transparent ? 'bgra' : 'bgr0'}`, '-c:v', 'ffv1', '-level', '3', '-g', '1'] };
      break;
  }
  throw new OutputError(`This FFmpeg has no encoder for ${plan.codec}${plan.codec === 'gif' || plan.codec === 'png' ? ' (needs ffv1)' : ''}. Install a full FFmpeg build.`);
}

/** How the soundtrack is compressed. */
// Without temporal noise shaping: FFmpeg's encoder now and then lets a peak out with it that is 4 dB over the mix.
export const soundArgs = (codec: 'aac' | 'opus') => ['-ar', '48000', ...(codec === 'opus' ? ['-c:a', 'libopus', '-b:a', '160k'] : ['-c:a', 'aac', '-b:a', '256k', '-aac_tns', '0'])];

/**
 * Arguments that turn the joined scenes (input 0) and the soundtrack (input 1, if any) into the final file. `compressed`
 * says the soundtrack already is in the plan's codec.
 */
export function finalArgs(plan: OutputPlan, hasAudio: boolean, output: string, compressed = false): string[] {
  const audio = hasAudio && plan.audio ? ['-map', '0:v', '-map', '1:a', ...(compressed ? ['-c:a', 'copy'] : soundArgs(plan.audio))] : [];
  switch (plan.format) {
    case 'gif': {
      const palette = plan.transparent ? 'palettegen=reserve_transparent=1:stats_mode=diff' : 'palettegen=stats_mode=diff';
      const use = plan.transparent ? 'paletteuse=dither=sierra2_4a:alpha_threshold=128' : 'paletteuse=dither=sierra2_4a';
      return ['-filter_complex', `[0:v]split[a][b];[a]${palette}[p];[b][p]${use}`, '-loop', '0', '-f', 'gif', output];
    }
    case 'png':
      return ['-map', '0:v', '-c:v', 'png', '-pix_fmt', plan.transparent ? 'rgba' : 'rgb24', '-start_number', '0', '-f', 'image2', output];
    default: {
      const muxer = { mp4: 'mp4', mov: 'mov', webm: 'webm', mkv: 'matroska' }[plan.format];
      const apple = plan.codec === 'h265' && (plan.format === 'mp4' || plan.format === 'mov') ? ['-tag:v', 'hvc1'] : [];
      const fast = plan.format === 'mp4' || plan.format === 'mov' ? ['-movflags', '+faststart'] : [];
      return [...(audio.length ? audio : ['-map', '0:v']), '-c:v', 'copy', ...apple, ...COLOR_TAGS, ...fast, '-f', muxer, output];
    }
  }
}
