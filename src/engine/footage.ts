// Footage as people have it, made into footage a browser can play frame by frame. H.264, VP9 and AV1 go to the page as they
// are; everything else FFmpeg can read (ProRes, HEVC, GIF, camera files, numbered pictures) is converted once and kept in
// the cache. Transparency survives, HDR is brought down to the colours of a normal screen, and a green screen can be taken out.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { plainly } from './errors';
import { publish } from './fsutil';
import { used } from './tidy';

const run = promisify(execFile);
/** What may be opened as footage. Playlists and scripts are not in it: they could point FFmpeg anywhere. */
export const FOOTAGE = /\.(mp4|m4v|mov|webm|mkv|avi|mpg|mpeg|m2v|ts|mts|m2ts|mxf|wmv|flv|ogv|3gp|gif|apng|webp|png|jpe?g|tiff?|exr|dpx|tga|bmp)$/i;
/** "smoke_%04d.png": numbered pictures. */
export const NUMBERED = /%0?(\d*)d/;

export interface Treatment {
  /** Colour to make transparent: "auto" reads it from the corners of the picture. */
  key?: string;
  /** How far from the colour still counts as it, and how soft the edge is; 0 to 1. */
  similarity?: number;
  blend?: number;
  /** Pictures a second, for numbered pictures. */
  fps?: number;
}

interface Stream { codec_name: string; pix_fmt?: string; color_transfer?: string; color_space?: string; field_order?: string; tags?: Record<string, string> }
const ALPHA = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya\d|pal8)/;

async function probe(input: string[]): Promise<Stream> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', ...input, '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,pix_fmt,color_transfer,color_space,field_order:stream_tags', '-of', 'json'], { windowsHide: true }).catch(plainly);
  const stream = (JSON.parse(stdout) as { streams?: Stream[] }).streams?.[0];
  if (!stream) throw new Error('there is no picture in it');
  return stream;
}

/** The files of numbered pictures, in order, with their first number. */
export async function numbered(pattern: string): Promise<{ files: string[]; first: number }> {
  const name = basename(pattern), [before, after] = name.split(NUMBERED.exec(name)![0]) as [string, string];
  const found = (await readdir(dirname(pattern)).catch(() => [] as string[])).filter((f) => f.startsWith(before) && f.endsWith(after) && /^\d+$/.test(f.slice(before.length, f.length - after.length)))
    .map((f) => ({ f, n: Number(f.slice(before.length, f.length - after.length)) })).sort((a, b) => a.n - b.n);
  return { files: found.map(({ f }) => join(dirname(pattern), f)), first: found[0]?.n ?? 0 };
}

/** The colour of the four corners in the first picture, where a green screen shows. */
async function corners(input: string[]): Promise<string> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-protocol_whitelist', 'file', ...input, '-frames:v', '1', '-vf', 'scale=64:36:flags=area,format=rgb24', '-f', 'rawvideo', '-'], { windowsHide: true, encoding: 'buffer' }).catch(plainly);
  const picks = [[2, 2], [61, 2], [2, 33], [61, 33]].map(([x, y]) => [0, 1, 2].map((c) => stdout[(y! * 64 + x!) * 3 + c]!));
  // The median of each channel: one corner may hold a stand or a hand.
  return [0, 1, 2].map((c) => { const v = picks.map((p) => p[c]!).sort((a, b) => a - b); return Math.round((v[1]! + v[2]!) / 2).toString(16).padStart(2, '0'); }).join('');
}

const INTERLACED = /^(tt|bb|tb|bt)$/;
const plays = (file: string, { codec_name, pix_fmt = '', color_transfer = '', field_order = '' }: Stream) => /\.(mp4|m4v|mov|webm)$/i.test(file) && !/2084|b67/.test(color_transfer) && !INTERLACED.test(field_order)
  && ((codec_name === 'h264' && /^yuvj?420p$/.test(pix_fmt)) || codec_name === 'vp8' || (codec_name === 'vp9' && pix_fmt === 'yuv420p') || (codec_name === 'av1' && /^yuv420p/.test(pix_fmt)));

const working = new Map<string, Promise<string>>();

/**
 * A file the browser can play for a piece of footage: itself, or a converted copy in `cache`. `file` has been checked to
 * lie in the project; for numbered pictures it is the pattern.
 */
export async function playable(file: string, treatment: Treatment, cache: string, log: (message: string) => void): Promise<string> {
  const pictures = NUMBERED.test(basename(file)) ? await numbered(file) : null;
  if (pictures && !pictures.files.length) throw new Error(`no pictures match ${basename(file)}`);
  const input = pictures ? ['-framerate', String(treatment.fps ?? 30), '-start_number', String(pictures.first), '-i', file] : ['-i', file];
  const sizes = await Promise.all((pictures?.files ?? [file]).map(async (f) => { const { size, mtimeMs } = await stat(f); return `${size}@${mtimeMs}`; }));
  const id = createHash('sha256').update(JSON.stringify(['footage1', file, sizes, treatment])).digest('hex').slice(0, 24);
  const known = ['.mp4', '.webm'].map((e) => join(cache, `${id}${e}`)).find((f) => existsSync(f));
  if (known) { await used(known); return known; }

  const stream = await probe(input);
  if (!pictures && !treatment.key && plays(file, stream)) return file;
  if (!working.has(id)) working.set(id, convert().finally(() => working.delete(id)));
  return working.get(id)!;

  async function convert(): Promise<string> {
    const alpha = !!treatment.key || ALPHA.test(stream.pix_fmt ?? '') || stream.tags?.alpha_mode === '1';
    log(`Preparing ${basename(file)} (${stream.codec_name}${treatment.key ? ', green screen' : alpha ? ', transparent' : ''}) for the browser; this happens once`);
    const filters: string[] = [];
    if (INTERLACED.test(stream.field_order ?? '')) filters.push('yadif');
    const hdr = /2084|b67/.test(stream.color_transfer ?? '');
    if (hdr) filters.push('zscale=t=linear:npl=100', 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv');
    if (treatment.key) {
      const colour = (treatment.key === 'auto' ? await corners(input) : treatment.key).replace(/^#/, '').replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3');
      if (!/^[0-9a-f]{6}$/i.test(colour)) throw new Error(`"${treatment.key}" is not a colour such as #00ff00`);
      const [r, g, b] = [0, 2, 4].map((k) => parseInt(colour.slice(k, k + 2), 16)) as [number, number, number];
      filters.push(`chromakey=0x${colour}:${treatment.similarity ?? 0.14}:${treatment.blend ?? 0.08}`);
      // Light from the screen that fell on the subject.
      if (g > r && g > b) filters.push('despill=type=green'); else if (b > r && b > g) filters.push('despill=type=blue');
    }
    filters.push(`scale=trunc(iw/2)*2:trunc(ih/2)*2:out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int`, `format=${alpha ? 'yuva420p' : 'yuv420p'}`);
    await mkdir(cache, { recursive: true });
    const out = join(cache, `${id}${alpha ? '.webm' : '.mp4'}`), partial = `${out}.${process.pid}.tmp`;
    // A picture the browser can start from is never far away, so that jumping to a frame is quick.
    const encode = alpha ? ['-c:v', 'libvpx-vp9', '-crf', '16', '-b:v', '0', '-g', '12', '-row-mt', '1', '-cpu-used', '4', '-auto-alt-ref', '0', '-f', 'webm'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-g', '12', '-bf', '0', '-movflags', '+faststart', '-f', 'mp4'];
    const attempt = (chain: string[]) => new Promise<void>((done, fail) => {
      const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', '-protocol_whitelist', 'file', ...input, '-an', '-vf', chain.join(','), '-fps_mode', 'vfr', ...encode, '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', partial], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      let problem = '';
      ffmpeg.stderr.on('data', (d: Buffer) => { problem = (problem + d).slice(-500); });
      ffmpeg.on('error', (error) => { try { plainly(error); } catch (plain) { fail(plain); } });
      ffmpeg.on('close', (code) => (code === 0 ? done() : fail(new Error(problem.trim().split('\n').slice(-2).join(' ').slice(0, 260) || `FFmpeg stopped with code ${code}`))));
    });
    try {
      // Some builds of FFmpeg lack the filters for HDR; the picture is then only a little flatter.
      await attempt(filters).catch((error) => { if (!hdr) throw error; return attempt(filters.filter((f) => !/zscale|gbrpf32le|tonemap/.test(f))); });
      await publish(partial, out);
    } finally { await rm(partial, { force: true }); }
    return out;
  }
}

/** How much of the work is still going on, for whoever waits for a page. */
export const converting = () => working.size > 0;
/** What the pictures of a pattern are made of, for cache keys. */
export async function numberedKey(pattern: string) { const { files } = await numbered(pattern); return (await Promise.all(files.map(async (f) => { const { size, mtimeMs } = await stat(f); return `${basename(f)}:${size}@${mtimeMs}`; }))).join('|'); }
export const isFootage = (path: string) => FOOTAGE.test(path) && extname(path) !== '';
