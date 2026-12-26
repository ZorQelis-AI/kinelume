// `kinelume add`: brings files from anywhere on the computer into a project, says what each of them is, and gives the line
// that uses it. A render reads nothing outside the project, so this is the way in for music, footage, effects and models.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { RATE, loudnessOf, type Stereo } from '../audio/dsp';
import { plainly } from './errors';
import { FOOTAGE } from './footage';

const run = promisify(execFile);
export interface Added { /** Path in the project. */ path: string; kind: string; /** What it is: length, size, loudness. */ about: string; /** The code that uses it. */ use: string }

const SOUND = /\.(wav|mp3|ogg|oga|opus|flac|m4a|aac|aif|aiff|caf|wma)$/i, PICTURE = /\.(png|jpe?g|webp|avif|svg|gif|apng)$/i, FOREIGN = /\.(tiff?|heic|heif|psd|tga|bmp|dpx|jp2)$/i;
const MODEL = /\.(glb|gltf|fbx|obj|stl|ply|usdz)$/i, FONT = /\.(ttf|otf|woff2?)$/i, WORDS = /\.(srt|vtt)$/i;

const media = async (file: string) => {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,nb_frames:stream_tags=alpha_mode', '-of', 'json', file], { windowsHide: true }).catch(plainly);
  return JSON.parse(stdout) as { format: { duration?: string }; streams: { codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string; pix_fmt?: string; tags?: Record<string, string> }[] };
};
const seconds = (text?: string) => (Number.isFinite(Number(text)) ? `${Number(Number(text).toFixed(2))} s` : 'unknown length');

/** Tempo and first beat of a recording, from how its loudness jumps; null when it has no steady beat. */
export function tempoOf([left, right]: Stereo): { bpm: number; first: number } | null {
  const hop = Math.round(RATE / 200), length = Math.floor(left.length / hop), jumps = new Float64Array(length);
  // Two bands: the kick below, sticks and hands above.
  for (const slope of [0.02, 0.35]) {
    let low = 0, before = 0;
    for (let k = 0; k < length; k++) {
      let sum = 0;
      for (let i = k * hop; i < (k + 1) * hop; i++) { const x = (left[i]! + right[i]!) * 0.5; low += (x - low) * slope; const y = slope < 0.1 ? low : x - low; sum += y * y; }
      const level = Math.log1p(4000 * (sum / hop));
      jumps[k]! += Math.max(0, level - before); before = level;
    }
  }
  const mean = jumps.reduce((a, b) => a + b, 0) / Math.max(1, length);
  for (let k = 0; k < length; k++) jumps[k]! -= mean;
  const at = (lag: number) => { let sum = 0; const whole = Math.floor(lag), part = lag - whole; for (let k = 0; k + whole + 1 < length; k++) sum += jumps[k]! * (jumps[k + whole]! * (1 - part) + jumps[k + whole + 1]! * part); return sum / length; };
  const energy = at(0);
  if (length < 1000 || !(energy > 0)) return null;
  let best = { bpm: 0, score: 0 };
  for (let bpm = 60; bpm <= 185; bpm += 0.25) {
    const lag = (60 / bpm) * 200, score = (at(lag) + 0.6 * at(lag * 2) + 0.4 * at(lag * 4)) * Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.9) ** 2);
    if (score > best.score) best = { bpm, score };
  }
  if (best.score < energy * 0.16) return null;
  // The exact tempo is the one whose beats still fall on the jumps at the far end.
  let exact = { bpm: best.bpm, first: 0, sum: -Infinity };
  for (let bpm = best.bpm * 0.975; bpm <= best.bpm * 1.025; bpm += 0.05) {
    const step = (60 / bpm) * 200;
    for (let from = 0; from < step; from++) {
      let sum = 0, n = 0;
      for (let k = from; k < length - 1; k += step, n++) { const at = Math.round(k); sum += jumps[at]! + 0.5 * ((jumps[at - 1] ?? 0) + jumps[at + 1]!); }
      if (sum / n > exact.sum) exact = { bpm, first: from / 200, sum: sum / n };
    }
  }
  // A steady beat jumps out of the rest; a held chord or speech has moments, but none that come back so clearly.
  if (exact.sum < 1.1 * Math.sqrt(energy) || exact.sum < 0.12) return null;
  return { bpm: Math.round(exact.bpm * 10) / 10, first: exact.first };
}

async function heard(file: string): Promise<Stereo> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-protocol_whitelist', 'file', '-i', file, '-t', '90', '-vn', '-f', 'f32le', '-ac', '2', '-ar', String(RATE), '-'], { windowsHide: true, encoding: 'buffer', maxBuffer: 1 << 28 }).catch(plainly);
  const n = Math.floor(stdout.length / 8), out: Stereo = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) { out[0][i] = stdout.readFloatLE(i * 8); out[1][i] = stdout.readFloatLE(i * 8 + 4); }
  return out;
}

/** The tempo of a recording, from its first minute and a half. */
export const tempoIn = async (file: string) => tempoOf(await heard(file));

/** A name that works on every system and in every address: letters of any script stay, Latin ones without their accents. */
export const tidy = (name: string) => {
  const end = /\.[a-z0-9]+$/i.exec(name)?.[0] ?? '';
  const stem = name.slice(0, name.length - end.length).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
  return (stem.replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'file') + end.toLowerCase();
};
const digest = async (file: string) => createHash('sha256').update(await readFile(file)).digest('hex');

/** Copies one file in; the same file twice is kept once, and another file of that name is never overwritten. */
async function bring(from: string, folder: string, name = tidy(basename(from))): Promise<string> {
  await mkdir(folder, { recursive: true });
  const [stem, end] = [name.slice(0, name.length - extname(name).length), extname(name)];
  for (let n = 1; ; n++) {
    const to = join(folder, n === 1 ? name : `${stem}-${n}${end}`), there = await stat(to).catch(() => null);
    if (there && (there.size !== (await stat(from)).size || await digest(to) !== await digest(from))) continue;
    if (!there) await copyFile(from, to);
    return to;
  }
}

/** The files a 3D model names: buffers, pictures, materials. Only those in its own folder or below come along. */
async function companions(file: string): Promise<string[]> {
  const home = dirname(file), found = new Set<string>();
  const plain = (name: string) => { try { return decodeURIComponent(name); } catch { return name; } };
  const add = async (name: string) => { const path = join(home, plain(name.replace(/\\/g, '/'))); if (!relative(home, path).startsWith('..') && await stat(path).then((s) => s.isFile(), () => false)) { found.add(path); return path; } return null; };
  if (/\.gltf$/i.test(file)) { const json = JSON.parse(await readFile(file, 'utf8')) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] }; for (const { uri } of [...(json.buffers ?? []), ...(json.images ?? [])]) if (uri && !uri.startsWith('data:')) await add(uri); }
  if (/\.obj$/i.test(file)) for (const [, library] of (await readFile(file, 'utf8')).matchAll(/^mtllib\s+(.+?)\s*$/gm)) {
    const path = await add(library!);
    if (path) for (const [, picture] of (await readFile(path, 'utf8')).matchAll(/^\s*(?:map_\w+|bump|disp|norm)\s+(?:-\S+\s+[-\d.]+\s+)*(.+?)\s*$/gm)) await add(picture!);
  }
  if (/\.fbx$/i.test(file)) { const text = (await readFile(file)).toString('latin1'); for (const name of await readdir(home)) if (/\.(png|jpe?g|tga|bmp|tiff?)$/i.test(name) && text.includes(name)) found.add(join(home, name)); }
  return [...found];
}

/**
 * Copies a model and the files that it names into a folder of their own, where its paths go on working. Half of all
 * downloads are called scene.gltf: another model of that name gets another folder, the same one its old place.
 */
async function bringModel(file: string, extra: string[], project: string): Promise<string> {
  const name = tidy(basename(file)), stem = name.slice(0, name.length - extname(name).length);
  for (let n = 1; ; n++) {
    const folder = join(project, 'models', n === 1 ? stem : `${stem}-${n}`);
    const copies = [[file, join(folder, name)], ...extra.map((other) => [other, join(folder, relative(dirname(file), other))])] as [string, string][];
    const there = await Promise.all(copies.map(async ([from, to]) => { const [a, b] = await Promise.all([stat(from), stat(to).catch(() => null)]); return b ? (a.size === b.size && await digest(from) === await digest(to) ? 'same' : 'other') : 'free'; }));
    if (there.includes('other')) continue;
    for (const [i, [from, to]] of copies.entries()) if (there[i] === 'free') { await mkdir(dirname(to), { recursive: true }); await copyFile(from, to); }
    return copies[0]![1];
  }
}

/** Brings one file (or a folder of numbered pictures) into a project. */
export async function addAsset(project: string, file: string): Promise<Added> {
  if (/^[a-z]{2,}:\/\//i.test(file)) throw new Error(`"${file}" is an address on the internet. Download it first, check that its licence lets you use it, then add the file.`);
  const info = await stat(file).catch(() => null);
  if (!info) throw new Error(`There is no file ${file}.`);
  const within = (path: string) => relative(project, path).replace(/\\/g, '/');

  if (info.isDirectory()) {
    const numbered = (await readdir(file)).map((name) => /^(.*?)(\d+)(\.(?:png|jpe?g|webp|tiff?|exr|tga))$/i.exec(name)).filter((m) => m !== null), first = numbered[0];
    const same = first ? numbered.filter((m) => m[1] === first[1] && m[3] === first[3]) : [];
    if (same.length < 2) throw new Error(`${file} is a folder without numbered pictures. Name the files themselves.`);
    const folder = join(project, 'footage', tidy(basename(file))), pad = same.every((m) => m[2]!.length === first![2]!.length) ? `%0${first![2]!.length}d` : '%d';
    for (const m of same) await bring(join(file, m[0]!), folder, m[0]!);
    const path = `${within(folder)}/${first![1]}${pad}${first![3]}`;
    return { path, kind: 'numbered pictures', about: `${same.length} pictures, ${(same.length / 30).toFixed(2)} s at 30 a second`, use: `<Video src="${path}" fps={30} style={{ position: 'absolute', inset: 0 }} />` };
  }
  const put = async (folder: string) => within(await bring(file, join(project, folder)));

  if (SOUND.test(file)) {
    const { format } = await media(file), sound = await heard(file), loud = loudnessOf(sound), long = Number(format.duration) || 0, beat = long > 8 ? tempoOf(sound) : null, path = await put('audio');
    return { path, kind: 'sound', about: `${seconds(format.duration)}, ${loud.toFixed(1)} LUFS${beat ? `, about ${beat.bpm} beats a minute, first beat at ${beat.first.toFixed(2)} s` : ''}`, use: long > 12 ? `<Music src="${path}" gain={0.8} />` : `<Sfx src="${path}" at={0} />` };
  }
  if (WORDS.test(file)) { const path = await put('captions'); return { path, kind: 'captions', about: `${(await readFile(file, 'utf8')).split('-->').length - 1} lines`, use: `import talk from './${path}';  <Captions source={talk} />` }; }
  if (MODEL.test(file)) {
    const extra = await companions(file), path = extra.length ? within(await bringModel(file, extra, project)) : await put('models');
    return { path, kind: '3D model', about: `${(info.size / 1e6).toFixed(1)} MB${extra.length ? `, with ${extra.length} file${extra.length > 1 ? 's' : ''} it needs` : ''}`, use: `<Scene3D ground={0}><Gltf src="${path}" fit={2} /></Scene3D>` };
  }
  if (FONT.test(file)) { const path = await put('fonts'), family = basename(file, extname(file)).replace(/[-_](regular|bold|medium|light|variable.*|\d+)$/i, '').replace(/[-_]/g, ' '); return { path, kind: 'font', about: family, use: `@font-face { font-family: '${family}'; src: url('/project/${path}'); }` }; }
  if (/\.cube$/i.test(file)) { const path = await put('looks'); return { path, kind: 'colour look', about: `${/LUT_3D_SIZE\s+(\d+)/.exec(await readFile(file, 'utf8'))?.[1] ?? 'no'} steps`, use: `<Scene effects={{ lut: '${path}' }} ...>` }; }
  if (/\.(hdr|exr)$/i.test(file)) { const path = await put('environments'); return { path, kind: 'panorama', about: `${(info.size / 1e6).toFixed(1)} MB`, use: `<Scene3D environment="${path}">` }; }
  if (/\.json$/i.test(file)) {
    const json = JSON.parse(await readFile(file, 'utf8')) as { layers?: unknown[]; fr?: number; op?: number; ip?: number; w?: number; h?: number };
    if (!Array.isArray(json.layers) || !json.fr) throw new Error(`${file} is JSON, but not a Lottie animation. Data can be imported from anywhere in the project: import rows from './data.json'.`);
    const path = await put('animations');
    return { path, kind: 'Lottie animation', about: `${((json.op! - (json.ip ?? 0)) / json.fr).toFixed(2)} s, ${json.w} × ${json.h}`, use: `import lottie from 'lottie-web'; import data from './${path}';  <Lottie player={lottie} data={data} />` };
  }
  if (FOREIGN.test(file)) {
    const name = `${tidy(basename(file, extname(file)))}.png`, folder = join(project, 'images');
    await mkdir(folder, { recursive: true });
    if (await stat(join(folder, name)).catch(() => null)) throw new Error(`images/${name} is there already. Rename one of them.`);
    await run('ffmpeg', ['-v', 'error', '-n', '-protocol_whitelist', 'file', '-i', file, '-frames:v', '1', join(folder, name)], { windowsHide: true }).catch(plainly);
    const { streams } = await media(join(folder, name));
    return { path: `images/${name}`, kind: 'picture', about: `${streams[0]?.width} × ${streams[0]?.height}, converted to PNG`, use: `<img src={asset('images/${name}')} />` };
  }
  if (/\.svg$/i.test(file)) { const path = await put('images'); return { path, kind: 'drawing', about: 'SVG', use: `<img src={asset('${path}')} />` }; }
  if (PICTURE.test(file) || FOOTAGE.test(file)) {
    const { streams, format } = await media(file), picture = streams.find((s) => s.codec_type === 'video'), moves = !/\.(png|jpe?g|avif|bmp)$/i.test(file) && Number(format.duration) > 0.1;
    if (!picture) throw new Error(`There is no picture in ${file}.`);
    const size = `${picture.width} × ${picture.height}`;
    if (!moves) { const path = await put('images'); return { path, kind: 'picture', about: size, use: `<img src={asset('${path}')} />` }; }
    const clear = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya\d)/.test(picture.pix_fmt ?? '') || picture.tags?.alpha_mode === '1', rate = (picture.r_frame_rate ?? '0/1').split('/').map(Number), path = await put('footage');
    return { path, kind: 'footage', about: `${size}, ${Number((rate[0]! / (rate[1] || 1)).toFixed(2))} fps, ${seconds(format.duration)}, ${picture.codec_name}${clear ? ', transparent' : ''}${streams.some((s) => s.codec_type === 'audio') ? ', with sound' : ''}`, use: `<Video src="${path}"${streams.some((s) => s.codec_type === 'audio') ? ' sound' : ''} style={{ position: 'absolute', inset: 0 }} />` };
  }
  throw new Error(`KineLume does not know what to do with ${basename(file)}. It takes sounds, footage, pictures, numbered pictures, 3D models (glb, gltf, fbx, obj, stl, ply, usdz), fonts, .cube looks, .hdr and .exr panoramas, Lottie JSON and captions.`);
}
