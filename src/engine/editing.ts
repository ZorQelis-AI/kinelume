// Edits on disk: reading and writing them, what was done to them (so that everything can be undone), and the tools that
// listen and look for themselves: silences, cuts in footage, two recordings of the same moment, words of a transcript.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { checked, edit as newEdit, EditError, OPERATIONS, type Clip, type Edit, type OperationName } from '../edit';
import { parseCaptions, type CaptionWord } from '../shared/captions';
import { plainly } from './errors';
import { atomicWrite } from './fsutil';

const run = promisify(execFile);
/** Media is read from disk only: a playlist cannot send FFmpeg anywhere else. */
const LOCAL = ['-protocol_whitelist', 'file,pipe'];
const quiet = { maxBuffer: 1 << 28, windowsHide: true };

// ---- files ----

/** An edit as text: a clip to a line, so that version control shows what changed. */
export function written(e: Edit): string {
  const { tracks, ...rest } = e, line = (v: unknown) => JSON.stringify(v);
  const head = Object.entries(rest).map(([k, v]) => `  ${line(k)}: ${line(v)},\n`).join('');
  return `{\n${head}  "tracks": [\n${tracks.map(({ clips, ...t }) => `    { ${line(t).slice(1, -1)}, "clips": [${clips.length ? `\n${clips.map((c) => `      ${line(c)}`).join(',\n')}\n    ` : ''}] }`).join(',\n')}\n  ]\n}\n`;
}
/** Replaces a file in one step. The person's own work: a write that cannot be done is an error, never dropped. */
async function replace(file: string, text: string) {
  const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(temporary, text);
  for (let attempt = 0; ; attempt++) {
    try { return await rename(temporary, file); } catch (error) {
      if (attempt >= 12) { await rm(temporary, { force: true }); throw error; }
      await new Promise((done) => setTimeout(done, 25 * (attempt + 1)));
    }
  }
}
export async function readEdit(file: string): Promise<Edit> {
  const text = await readFile(file, 'utf8').catch(() => { throw new EditError(`There is no edit ${file}. Start one with: kinelume edit ${relative(process.cwd(), file) || file} new <media files>`); });
  let value: unknown;
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (error) { throw new EditError(`${file} is not valid JSON: ${(error as Error).message}`); }
  return checked(value);
}

// ---- history ----

export interface Step { what: string; when: string; edit: Edit }
interface History { now: number; steps: Step[] }
/** So many steps are kept, or as many as fit: every step holds the whole edit, and a feature film has thousands of clips. */
const MOST_STEPS = 300, MOST_BYTES = 12e6;
const same = (a: Edit, b: Edit) => JSON.stringify(a) === JSON.stringify(b);
const historyFile = (file: string) => join(dirname(file), '.kinelume', 'history', `${file.replace(/\\/g, '/').split('/').pop()}.json`);

/** What was done to an edit. Changes made in a text editor are steps as well. */
export async function historyOf(file: string, now?: Edit): Promise<History> {
  const text = await readFile(historyFile(file), 'utf8').catch(() => null);
  let history: History = { now: -1, steps: [] };
  try {
    const kept = text ? JSON.parse(text) as History : null;
    if (kept && Array.isArray(kept.steps) && Number.isInteger(kept.now) && kept.steps.every((s) => s && checked(s.edit))) history = kept;
  } catch { /* damaged: begun anew */ }
  const current = now ?? await readEdit(file);
  const head = history.steps[history.now];
  if (!head || !same(head.edit, current)) {
    history.steps.splice(history.now + 1);
    history.steps.push({ what: head ? 'changed by hand' : 'as it was', when: new Date().toISOString(), edit: current });
    history.now = history.steps.length - 1;
  }
  return history;
}
async function keep(file: string, history: History) {
  const sizes = history.steps.map((s) => JSON.stringify(s).length);
  let over = Math.max(0, history.steps.length - MOST_STEPS);
  for (let total = sizes.slice(over).reduce((a, b) => a + b, 0); total > MOST_BYTES && over < history.now - 1; over++) total -= sizes[over]!;
  if (over > 0) { history.steps.splice(0, over); history.now -= over; }
  await mkdir(dirname(historyFile(file)), { recursive: true });
  await atomicWrite(historyFile(file), JSON.stringify(history));
}
/** Two changes to one edit from this process wait for each other. */
const lines = new Map<string, Promise<unknown>>();
const inLine = <T>(file: string, work: () => Promise<T>): Promise<T> => { const mine = (lines.get(file) ?? Promise.resolve()).then(work, work); lines.set(file, mine.catch(() => {})); return mine; };

/** Changes an edit on disk and remembers what it was. */
export const change = (file: string, what: string, work: (e: Edit) => Edit | Promise<Edit>): Promise<Edit> => inLine(file, async () => {
  let before = await readEdit(file), after = checked(await work(before));
  // Somebody else (a preview, a text editor, an agent) may have changed it meanwhile: then this is done to what is there now.
  for (let again = 0, now = await readEdit(file); again < 5 && !same(now, before); again++, now = await readEdit(file)) { before = now; after = checked(await work(before)); }
  if (same(before, after)) return after;
  const history = await historyOf(file, before);
  history.steps.splice(history.now + 1);
  history.steps.push({ what, when: new Date().toISOString(), edit: after });
  history.now = history.steps.length - 1;
  await replace(file, written(after));
  await keep(file, history);
  return after;
});
/** Goes back (-1) or forward (+1) in the history. */
export const travel = (file: string, by: number) => inLine(file, async () => {
  const history = await historyOf(file), to = history.now + by, left = history.steps[by < 0 ? history.now : to];
  if (!history.steps[to] || !left) throw new EditError(by < 0 ? 'There is nothing to undo.' : 'There is nothing to redo.');
  history.now = to;
  await replace(file, written(history.steps[to]!.edit));
  await keep(file, history);
  return { edit: history.steps[to]!.edit, what: left.what };
});
/** Runs an operation by name, as the preview's timeline and agents send it. */
export function operate(file: string, name: string, args: unknown[]) {
  if (!Object.hasOwn(OPERATIONS, name)) throw new EditError(`There is no operation "${name}". Operations: ${Object.keys(OPERATIONS).join(', ')}.`);
  const operation = OPERATIONS[name as OperationName] as (e: Edit, ...rest: unknown[]) => Edit;
  return change(file, `${name} ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`.slice(0, 160), (e) => operation(e, ...args));
}

/** The edits in a project folder, nearest first. */
export async function editsIn(project: string): Promise<{ file: string; edit: Edit }[]> {
  const found: { file: string; edit: Edit }[] = [];
  const look = async (folder: string, depth: number) => {
    const inside = await readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const f of inside) if (f.isFile() && /\.json$/i.test(f.name) && !/^(package|tsconfig)/.test(f.name)) {
      const file = join(folder, f.name);
      if ((await stat(file)).size > 8e6) continue;
      const text = await readFile(file, 'utf8');
      if (!/"tracks"\s*:/.test(text)) continue;
      try { found.push({ file, edit: checked(JSON.parse(text)) }); } catch { /* another kind of file */ }
    }
    if (depth > 0) for (const f of inside) if (f.isDirectory() && !/^(\.|node_modules$|out$)/.test(f.name)) await look(join(folder, f.name), depth - 1);
  };
  await look(project, 3);
  return found;
}

// ---- media ----

export interface MediaFacts { seconds: number; picture: boolean; sound: boolean; width?: number; height?: number; fps?: number }
export async function mediaFacts(file: string): Promise<MediaFacts> {
  const { stdout } = await run('ffprobe', ['-v', 'error', ...LOCAL, '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate:stream_disposition=attached_pic', '-of', 'json', file], quiet)
    .catch((error) => { if (error.code === 'ENOENT') plainly(error); throw new EditError(`${file} is not a sound, picture or video that FFmpeg can read.`); });
  const { format, streams = [] } = JSON.parse(stdout) as { format?: { duration?: string }; streams?: { codec_type: string; width?: number; height?: number; r_frame_rate?: string; disposition?: { attached_pic?: number } }[] };
  const picture = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic), [a, b] = (picture?.r_frame_rate ?? '0/1').split('/').map(Number);
  return { seconds: Number(format?.duration) || 0, picture: !!picture, sound: streams.some((s) => s.codec_type === 'audio'), ...(picture ? { width: picture.width, height: picture.height, fps: a! / (b || 1) } : {}) };
}
/** Starts an edit from files, one after another: pictures on V1, the sound recorded with them on A1, sound files on A2. */
export async function assembled(project: string, files: string[], { fps, still = 4 }: { fps?: number; still?: number } = {}): Promise<Edit> {
  const video: Clip[] = [], sound: Clip[] = [], other: Clip[] = [], names = new Set<string>();
  let at = 0, rate = fps;
  for (const file of files) {
    const facts = await mediaFacts(join(project, file)), isStill = facts.picture && !(facts.seconds > 0.1);
    let id = file.split('/').pop()!.replace(/\.\w+$/, '').replace(/[^\w-]+/g, '-');
    for (let n = 2, base = id; names.has(id); n++) id = `${base}-${n}`;
    names.add(id);
    if (!facts.picture) { other.push({ id, src: file, at: 0, duration: facts.seconds }); continue; }
    if (!isStill && !rate && facts.fps) rate = [24, 25, 30, 50, 60].find((r) => Math.abs(r - facts.fps!) < 0.1) ?? 30;
    const duration = isStill ? still : facts.seconds, pair = facts.sound && !isStill;
    video.push({ id, src: file, at, duration, from: 0, ...(pair ? { link: id } : {}) });
    if (pair) { names.add(`${id}-sound`); sound.push({ id: `${id}-sound`, src: file, at, duration, from: 0, link: id }); }
    at += duration;
  }
  if (!video.length && !other.length) throw new EditError('An edit is started from at least one file.');
  const round = rate ?? 30, whole = (c: Clip): Clip => ({ ...c, duration: Math.max(1, Math.floor(c.duration * round + 1e-6)) / round });
  let next = 0;
  const row = video.map((c) => { const w = { ...whole(c), at: next }; next += w.duration; return w; });
  return newEdit({ fps: round, tracks: [{ id: 'V1', kind: 'video', clips: row }, { id: 'A1', kind: 'audio', role: 'sfx', clips: sound.map((c) => { const v = row.find((r) => r.id === c.link)!; return { ...c, at: v.at, duration: v.duration }; }) }, ...(other.length ? [{ id: 'A2', kind: 'audio' as const, role: 'music' as const, clips: other.map(whole) }] : [])] });
}

// ---- tools that listen and look ----

/** One channel of a file's sound at a low rate: enough to find things in it. */
async function mono(file: string, rate: number, from = 0, seconds?: number): Promise<Float32Array> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', ...LOCAL, ...(from > 0 ? ['-ss', String(from)] : []), '-i', file, ...(seconds ? ['-t', String(seconds)] : []), '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { ...quiet, maxBuffer: 1 << 30, encoding: 'buffer' }).catch(plainly);
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~3)));
}
/** How loud a file is over its length, `rate` times a second, 0 to 255: for drawing its waveform. */
export async function peaks(file: string, rate = 50): Promise<Uint8Array> {
  const sound = await mono(file, 8000), step = 8000 / rate, out = new Uint8Array(Math.ceil(sound.length / step));
  for (let i = 0; i < out.length; i++) { let top = 0; for (let k = Math.floor(i * step); k < Math.min(sound.length, (i + 1) * step); k++) top = Math.max(top, Math.abs(sound[k]!)); out[i] = Math.min(255, Math.round(Math.sqrt(top) * 255)); }
  return out;
}

/** Stretches of a file in which nobody says anything, in seconds of the file. */
export async function silences(file: string, { from = 0, seconds, below, longer = 0.5, pad = 0.12 }: { from?: number; seconds?: number; /** Level in dB; found from the recording itself when left out. */ below?: number; longer?: number; pad?: number } = {}): Promise<[from: number, to: number][]> {
  const rate = 8000, sound = await mono(file, rate, from, seconds), step = rate / 100, n = Math.floor(sound.length / step), level = new Float32Array(n);
  for (let i = 0; i < n; i++) { let sum = 0; for (let k = i * step; k < (i + 1) * step; k++) sum += sound[k]! ** 2; level[i] = 10 * Math.log10(sum / step + 1e-10); }
  // Between the room's own noise and the voice; a recording without either end keeps everything.
  const sorted = [...level].sort((a, b) => a - b), noise = sorted[Math.floor(n * 0.08)] ?? -100, voice = sorted[Math.floor(n * 0.9)] ?? -100;
  const limit = below ?? (voice - noise < 12 ? -Infinity : Math.max(-65, noise + (voice - noise) * 0.35));
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const still = i < n && level[i]! < limit;
    if (still && start < 0) start = i;
    if (!still && start >= 0) {
      const a = start === 0 ? 0 : start / 100 + pad, b = i === n ? n / 100 : i / 100 - pad;
      if ((i - start) / 100 >= longer && b > a) out.push([from + a, from + b]);
      start = -1;
    }
  }
  return out;
}
/** Where one shot ends and the next begins in finished footage, in seconds of the file. */
export async function shotChanges(file: string, { from = 0, seconds, threshold = 10 }: { from?: number; seconds?: number; threshold?: number } = {}): Promise<number[]> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', ...LOCAL, ...(from > 0 ? ['-ss', String(from)] : []), '-i', file, ...(seconds ? ['-t', String(seconds)] : []), '-an', '-vf', `scale=320:-2,scdet=s=1:t=${threshold},metadata=print:file=-`, '-f', 'null', '-'], quiet).catch(plainly);
  return [...stdout.matchAll(/pts_time:([\d.]+)/g)].map((m) => from + Number(m[1])).filter((t) => t > from + 0.05);
}

/** A fast Fourier transform in place, for comparing long recordings. */
function fft(re: Float64Array, im: Float64Array, back = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, angle = ((back ? 2 : -2) * Math.PI) / size, cos = Float64Array.from({ length: half }, (_, k) => Math.cos(angle * k)), sin = Float64Array.from({ length: half }, (_, k) => Math.sin(angle * k));
    for (let i = 0; i < n; i += size) for (let k = 0; k < half; k++) {
      const a = i + k, b = a + half, x = re[b]! * cos[k]! - im[b]! * sin[k]!, y = re[b]! * sin[k]! + im[b]! * cos[k]!;
      re[b] = re[a]! - x; im[b] = im[a]! - y; re[a]! += x; im[a]! += y;
    }
  }
}
/** How well `b` fits `a` when moved by each number of steps; the best step and how clearly it stands out. */
function bestShift(a: Float32Array, b: Float32Array): { shift: number; clear: number } {
  let n = 1; while (n < a.length + b.length) n <<= 1;
  const [ar, ai, br, bi] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  ar.set(a); br.set(b);
  fft(ar, ai); fft(br, bi);
  for (let i = 0; i < n; i++) { const re = ar[i]! * br[i]! + ai[i]! * bi[i]!, im = ai[i]! * br[i]! - ar[i]! * bi[i]!; ar[i] = re; ai[i] = im; }
  fft(ar, ai, true);
  let best = 0, sum = 0;
  for (let i = 0; i < n; i++) { if (ar[i]! > ar[best]!) best = i; sum += ar[i]! ** 2; }
  return { shift: best > n / 2 ? best - n : best, clear: ar[best]! / Math.sqrt(sum / n + 1e-12) };
}
/**
 * Two recordings of the same moment (a camera and a microphone, two cameras): how many seconds later than `a` the file `b`
 * was started. `sure` says whether they really hear the same thing.
 */
export async function startedLater(a: string, b: string): Promise<{ seconds: number; sure: boolean }> {
  const rate = 8000, [x, y] = await Promise.all([mono(a, rate), mono(b, rate)]), step = 80;
  // First roughly, by when things get louder; then exactly, by the waves themselves around the loudest stretch.
  const rises = (s: Float32Array) => { const out = new Float32Array(Math.floor(s.length / step)); let before = 0; for (let i = 0; i < out.length; i++) { let e = 0; for (let k = i * step; k < (i + 1) * step; k++) e += s[k]! ** 2; const l = Math.log1p(2000 * (e / step)); out[i] = Math.max(0, l - before); before = l; } const mean = out.reduce((p, v) => p + v, 0) / Math.max(1, out.length); return out.map((v) => v - mean); };
  const rough = bestShift(rises(x), rises(y)), coarse = rough.shift * step;
  const from = Math.max(0, coarse), to = Math.min(x.length, y.length + coarse), length = Math.min(to - from, rate * 20);
  if (length < rate / 2) return { seconds: coarse / rate, sure: false };
  let at = from, loud = -1;
  for (let i = from; i + length <= to; i += rate) { let e = 0; for (let k = i; k < i + length; k += 16) e += Math.abs(x[k]!); if (e > loud) { loud = e; at = i; } }
  const near = rate / 10, one = x.slice(at, at + length), two = y.slice(Math.max(0, at - coarse - near), at - coarse + length + near), lead = at - coarse - Math.max(0, at - coarse - near);
  const fine = bestShift(two, one), exact = Math.abs(fine.shift - lead) <= near ? coarse + (lead - fine.shift) : coarse;
  return { seconds: exact / rate, sure: rough.clear > 9 || fine.clear > 12 };
}

// ---- transcripts ----

const plain = (w: string) => w.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}']+/gu, '');
/** Where words or whole sentences are said, up to the start of the next word: what to cut to be rid of them. */
export function said(transcript: string | object, phrases: string[]): { text: string; from: number; to: number }[] {
  const words: CaptionWord[] = parseCaptions(transcript).flatMap((c) => c.words), clean = words.map((w) => plain(w.text)), out: { text: string; from: number; to: number }[] = [];
  for (const phrase of phrases) {
    const wanted = phrase.split(/\s+/).map(plain).filter(Boolean);
    if (!wanted.length) continue;
    for (let i = 0; i + wanted.length <= clean.length; i++) if (wanted.every((w, k) => clean[i + k] === w)) {
      const last = words[i + wanted.length - 1]!, next = words[i + wanted.length], before = words[i - 1];
      // Cut from the middle of the pause before to the middle of the pause after, but not more than a breath.
      const start = before ? Math.max(words[i]!.from - 0.08, (before.to + words[i]!.from) / 2) : words[i]!.from, end = next ? Math.max(last.to, next.from - 0.08) : last.to;
      out.push({ text: words.slice(i, i + wanted.length).map((w) => w.text).join(' '), from: start, to: Math.min(end, last.to + 0.6) });
      i += wanted.length - 1;
    }
  }
  return out.sort((a, b) => a.from - b.from);
}
