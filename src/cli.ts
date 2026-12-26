import { existsSync, readFileSync, statSync } from 'node:fs';
import { cp, mkdir, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { SessionError, SIZES, type SizeName } from './engine/errors';
import { buildHere } from './engine/here';
import { modelFindings } from './engine/findings';
import { FRAMEWORK, packageDir } from './engine/paths';
import { CODECS, FORMATS, OutputError, planOutput, type OutputRequest } from './engine/output';
import type { Added } from './engine/assets';
import type { Session, SessionOptions } from './engine/session';
import type { Props } from './index';
import { FILE_KINDS } from './shared/filekinds';
import { momentOf } from './shared/timeline';
import type { Finding } from './shared/types';

// The rest is loaded by the commands that need it: a command that opens no browser starts in a fraction of the time.
const engine = () => import('./engine/session');
const checks = () => import('./checks/checks');

const HELP = `KineLume

  kinelume init <folder>                 start a project (the starter template, with editor types)
  kinelume check <video.tsx> [--json]    find defects
  kinelume still <video.tsx> --at <s|cue> [--draft | --size 4k] [-o still.png]
  kinelume sheet <video.tsx> [--count 12] [--from <s|cue>] [--to <s|cue>] [-o sheet.png]
  kinelume model <model.ts> [-o model.png | model.glb | .stl | .3mf | .obj | .ply] [--props name=value] [--json] [--trust]
                 look at a Kiln model from all sides: its parts, sizes and defects, or write it as a file. --trust
                 builds it without the browser, in a tenth of the time: for files that you wrote or have read
  kinelume info  <video.tsx> [--json]    scenes, cues and what needs the browser
  kinelume render <video.tsx> [-o out.mp4] [--draft | --size 4k | --scale 2] [--motion-blur 6] [--no-cache] [--force] [--no-check]
                 [--format mp4|mov|webm|mkv|gif|png] [--codec h264|h265|vp9|av1|prores] [--transparent]
                 [--crf 18] [--bitrate 8M] [--encoder auto|webcodecs|ffmpeg] [--workers 2] [--timings]
                 [--props name=Ada | --props props.json] [--batch rows.json -o "out/{name}.mp4"]
  kinelume preview <video.tsx> [--port 0] [--props name=value]
                 play it with sound in the browser; follows edits, lists problems and cues
  kinelume add <video.tsx> <file...>     copy sounds, footage, pictures, 3D models, fonts and looks into a project,
                 with what they are and the line that uses them
  kinelume edit <cut.json> [...]         cut footage: split, trim, ripple, slip, speed, silences, sync, undo, export
                 (kinelume edit --help lists it all)
  kinelume clean <video.tsx>             delete the cache of a project
  kinelume mcp                           serve info, check, still, render and props validation to an agent (MCP, stdio)

  <video.tsx> may also be a folder that contains video.tsx.
  Common: --gl auto|hardware|software   --json   --version   --help`;

/** Exit codes: 0 done, 1 the video has errors or rendering failed, 2 the command line is wrong. */
const USAGE = 2;

const OPTIONS = {
  out: { type: 'string', short: 'o' },
  at: { type: 'string' },
  count: { type: 'string', default: '12' },
  from: { type: 'string' },
  to: { type: 'string' },
  port: { type: 'string', default: '0' },
  'motion-blur': { type: 'string', default: '1' },
  encoder: { type: 'string', default: 'auto' },
  workers: { type: 'string' },
  gl: { type: 'string', default: 'auto' },
  format: { type: 'string' },
  codec: { type: 'string' },
  crf: { type: 'string' },
  bitrate: { type: 'string' },
  transparent: { type: 'boolean', default: false },
  props: { type: 'string', multiple: true },
  batch: { type: 'string' },
  version: { type: 'boolean', default: false },
  draft: { type: 'boolean', default: false },
  scale: { type: 'string' },
  'no-cache': { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
  'no-check': { type: 'boolean', default: false },
  timings: { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
  trust: { type: 'boolean', default: false },
  size: { type: 'string' },
  // kinelume edit
  start: { type: 'string' },
  end: { type: 'string' },
  length: { type: 'string' },
  track: { type: 'string' },
  drop: { type: 'string' },
  below: { type: 'string' },
  longer: { type: 'string' },
  pad: { type: 'string' },
  threshold: { type: 'string' },
  fps: { type: 'string' },
  ripple: { type: 'boolean', default: false },
  overwrite: { type: 'boolean', default: false },
  alone: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
} as const;

class UsageError extends Error {}

function parse() {
  try {
    // "-0.5" is a number here, not an option: `kinelume edit cut.json roll talk -0.5`.
    const number = /^-\.?\d/, args = process.argv.slice(2).map((a) => (number.test(a) ? `\0${a}` : a)), plain = <T>(v: T) => (typeof v === 'string' ? v.replace(/^\0/, '') as T & string : v);
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: OPTIONS });
    return { values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Array.isArray(v) ? v.map(plain) : plain(v)])) as typeof values, positionals: positionals.map(plain) };
  } catch (error) {
    // Node's own message names the option; its advice about "--" is noise here.
    throw new UsageError(String((error as Error).message).split('. To specify')[0]!);
  }
}

let values = {} as ReturnType<typeof parse>['values'];
let command: string | undefined;
let target: string | undefined;

/** A whole number from a command-line option, or a clear error. */
function whole(name: string, value: string | undefined, min: number, max: number, fallback: number) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new UsageError(`--${name} must be a whole number from ${min} to ${max}, not "${value}".`);
  return n;
}
function oneOf<T extends string>(name: string, value: string | undefined, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw new UsageError(`--${name} must be ${allowed.join(', ')}, not "${value}".`);
  return value as T;
}
const log = (message: string) => { if (!values.json) console.log(message); };

/** "8M", "800k" or a plain number of bits per second. */
function bits(value: string | undefined) {
  if (value === undefined) return undefined;
  const m = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec(value.trim());
  if (!m) throw new UsageError(`--bitrate must look like 8M, 800k or 8000000, not "${value}".`);
  return Math.round(Number(m[1]) * (m[2]!.toLowerCase() === 'm' ? 1e6 : m[2]!.toLowerCase() === 'k' ? 1e3 : 1));
}

/** A text file as Windows programs write them too: with a mark at its start, or in UTF-16 (what PowerShell 5 makes of `>`). */
function readText(file: string): string {
  const data = readFileSync(file);
  return new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8').decode(data);
}

/** --props: `name=value`, a JSON object, or a JSON file; given several times, later ones win. */
function readProps(given: string[] | undefined): Props | undefined {
  if (!given) return undefined;
  return Object.assign({}, ...given.map((value): Props => {
    const pair = /^([\p{L}_$][\p{L}\p{N}_$-]*)=([^]*)$/u.exec(value);
    if (pair && !existsSync(value)) {
      // 12, true and [1, 2] are what they look like; everything else is text.
      try { return { [pair[1]!]: JSON.parse(pair[2]!) as unknown }; } catch { return { [pair[1]!]: pair[2]! }; }
    }
    const inline = value.trim().startsWith('{');
    if (!inline && !existsSync(value)) throw new UsageError(`--props must be name=value, a JSON object or a JSON file; "${value}" is none of these.`);
    let parsed: unknown;
    try { parsed = JSON.parse(inline ? value : readText(value)); } catch (error) {
      throw new UsageError(inline && !value.includes('"')
        ? `--props arrived without its quotes: ${value}. Windows PowerShell takes them away. Write --props name=value instead, or put the JSON in a file.`
        : `--props is not valid JSON: ${(error as Error).message}`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new UsageError('--props must be a JSON object.');
    return parsed as Props;
  })) as Props;
}

/** --batch: a JSON array of objects, or JSON Lines (one object per line). */
function readRows(file: string): Props[] {
  if (!existsSync(file)) throw new UsageError(`No such batch file: ${resolve(file)}`);
  const text = readText(file);
  let rows: unknown;
  try {
    rows = text.trim().startsWith('[') ? JSON.parse(text) : text.split(/\r?\n/).filter((line) => line.trim()).map((line) => JSON.parse(line));
  } catch (error) {
    throw new UsageError(`${file} is not a JSON array or JSON Lines: ${(error as Error).message}`);
  }
  if (!Array.isArray(rows) || !rows.length) throw new UsageError(`${file} has no rows.`);
  rows.forEach((row, i) => { if (!row || typeof row !== 'object' || Array.isArray(row)) throw new UsageError(`Row ${i + 1} of ${file} is not an object.`); });
  return rows as Props[];
}

/** A file name from a template: {index} is the row number (1-based, zero-padded), {a.b} a prop's value. */
export function fillTemplate(template: string, props: Props, index: number, count: number) {
  return template.replace(/\{([A-Za-z0-9_.-]+)\}/g, (_, path: string) => {
    if (path === 'index') return String(index + 1).padStart(String(count).length, '0');
    let value: unknown = props;
    for (const part of path.split('.')) value = value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined;
    if (value === undefined || value === null || typeof value === 'object') throw new UsageError(`Row ${index + 1} has no value for {${path}} in the output name.`);
    // Safe as one path segment on every system.
    const name = String(value).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 100);
    // Windows keeps some names for its devices, whatever their ending.
    return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? `${name}_` : name || '_';
  });
}

/** The render's output settings from the command line, checked before any browser starts. */
function outputRequest(encoder: OutputRequest['encoder']): OutputRequest {
  return {
    format: values.format === undefined ? undefined : oneOf('format', values.format, FORMATS),
    codec: values.codec === undefined ? undefined : oneOf('codec', values.codec, CODECS),
    transparent: values.transparent,
    crf: values.crf === undefined ? undefined : whole('crf', values.crf, 0, 63, 0),
    bitrate: bits(values.bitrate),
    encoder,
  };
}

const describe = (f: Finding) => {
  const where = f.scene ? ` [${f.scene}${f.element ? ` › ${f.element.split('/').pop()}` : ''}]` : f.element ? ` [${f.element}]` : '';
  return `${f.level.toUpperCase().padEnd(7)} ${f.code}${where} ${f.message}${f.fix ? `\n        fix: ${f.fix}` : ''}`;
};

/** A video file, or a folder holding video.tsx (or index.tsx). */
function resolveTarget(path: string): string {
  const full = resolve(path);
  if (existsSync(full) && statSync(full).isDirectory()) {
    for (const name of ['video.tsx', 'index.tsx', 'video.jsx', 'index.jsx']) if (existsSync(join(full, name))) return join(full, name);
    throw new UsageError(`${full} is a folder without a video.tsx.`);
  }
  if (!existsSync(full)) throw new UsageError(`No such file: ${full}`);
  return full;
}

async function withSession(options: SessionOptions, work: (session: Session) => Promise<void>) {
  const props = readProps(values.props);
  const session = await (await engine()).Session.open(target!, { log, gl: oneOf('gl', values.gl, ['auto', 'hardware', 'software'] as const), props, ...options });
  try {
    await work(session);
  } finally {
    await session.close();
  }
}

/** A time in seconds, or a cue such as "title.land+0.5". */
function when(session: Session, value: string) {
  try { return momentOf(session.doc, value); } catch (error) { throw new UsageError((error as Error).message); }
}

const frameOf = (session: Session, t: number) => Math.max(0, Math.min(session.frames - 1, Math.round(t * session.doc.fps)));

async function init(folder: string) {
  const destination = resolve(folder);
  if (existsSync(destination) && (await readdir(destination)).length) throw new UsageError(`${destination} is not empty; start in a new folder.`);
  // The starter: checks clean, renders, and needs nothing beyond KineLume (the showcase needs GSAP).
  await cp(join(FRAMEWORK, 'skills/kinelume/templates/starter'), destination, { recursive: true, force: false, errorOnExist: true, filter: (path) => !/[\\/](\.kinelume|out)([\\/]|$)/.test(path) });
  await writeFile(join(destination, 'kinelume-env.d.ts'), [
    '// Lets TypeScript accept the files a KineLume project imports.',
    "declare module '*.css';",
    ...['srt', 'vtt', 'glsl'].map((x) => `declare module '*.${x}' { const text: string; export default text; }`),
    ...['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'woff', 'woff2', 'ttf', 'otf', 'mp4', 'm4v', 'mov', 'webm', 'mkv', 'wav', 'mp3', 'ogg', 'opus', 'flac', 'm4a', 'aac', 'aif', 'aiff', 'glb', 'gltf', 'fbx', 'obj', 'stl', 'ply', 'usdz', 'hdr', 'exr', 'cube'].map((x) => `declare module '*.${x}' { const url: string; export default url; }`),
    '',
  ].join('\n'));
  // The project's root for imports (see projectRoot), and its scripts.
  const version = JSON.parse(readFileSync(join(FRAMEWORK, 'package.json'), 'utf8')).version as string;
  await writeFile(join(destination, 'package.json'), `${JSON.stringify({
    name: basename(destination).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'video',
    private: true,
    type: 'module',
    scripts: { check: 'kinelume check video.tsx', render: 'kinelume render video.tsx', preview: 'kinelume preview video.tsx' },
    kinelume: { version },
  }, null, 2)}\n`);
  await writeFile(join(destination, '.gitignore'), '.kinelume/\nout/\nnode_modules/\n');
  // Editor types without installing anything: point TypeScript at this KineLume and its React types.
  const types = (path: string) => path.replace(/\\/g, '/');
  await writeFile(join(destination, 'tsconfig.json'), `${JSON.stringify({
    compilerOptions: {
      target: 'es2023', module: 'esnext', moduleResolution: 'bundler', jsx: 'react-jsx', strict: true, noEmit: true, skipLibCheck: true,
      lib: ['es2023', 'dom', 'dom.iterable'], types: [],
      paths: {
        kinelume: [types(join(FRAMEWORK, existsSync(join(FRAMEWORK, 'dist/types/index.d.ts')) ? 'dist/types/index.d.ts' : 'src/index.ts'))],
        'kinelume/world': [types(join(FRAMEWORK, existsSync(join(FRAMEWORK, 'dist/types/world/index.d.ts')) ? 'dist/types/world/index.d.ts' : 'src/world/index.ts'))],
        'kinelume/kiln': [types(join(FRAMEWORK, existsSync(join(FRAMEWORK, 'dist/types/kiln/index.d.ts')) ? 'dist/types/kiln/index.d.ts' : 'src/kiln/index.ts'))],
        'kinelume/score': [types(join(FRAMEWORK, existsSync(join(FRAMEWORK, 'dist/types/score/index.d.ts')) ? 'dist/types/score/index.d.ts' : 'src/score/index.ts'))],
        'kinelume/edit': [types(join(FRAMEWORK, existsSync(join(FRAMEWORK, 'dist/types/edit/index.d.ts')) ? 'dist/types/edit/index.d.ts' : 'src/edit/index.ts'))],
        react: [types(join(packageDir('@types/react'), 'index.d.ts'))],
        'react/*': [types(join(packageDir('@types/react'), '*'))],
      },
    },
    include: ['**/*.ts', '**/*.tsx'],
    exclude: ['node_modules', '.kinelume', 'out'],
  }, null, 2)}\n`);
  // The command as it works here: installed in a project it is npx's, in a copy of the sources it is a file.
  const file = join(FRAMEWORK, 'bin/kinelume.mjs'), near = relative(process.cwd(), file);
  const command = /[\\/]node_modules[\\/]/.test(FRAMEWORK) ? 'npx kinelume' : `node ${quoted(near.length < file.length ? near : file)}`;
  console.log(`Created ${destination}.\nWatch it:   ${command} preview ${quoted(folder)}\nRender it:  ${command} render ${quoted(folder)}\nEditor types come from ${FRAMEWORK} (tsconfig.json).`);
}

const quoted = (path: string) => (/\s/.test(path) ? `"${path}"` : path);
const round = (n: number | null) => (typeof n === 'number' && Number.isFinite(n) ? String(Number(n.toPrecision(3))) : '?');

/** Looks at a Kiln model on its own. */
async function showModel(path: string) {
  const file = resolve(path);
  if (!existsSync(file) || statSync(file).isDirectory()) throw new UsageError(`No such model file: ${file}`);
  const out = values.out === undefined ? null : resolve(values.out);
  const ending = out ? extname(out).toLowerCase().slice(1) : values.trust ? '' : 'png', kind = FILE_KINDS.find((k) => k === ending);
  if (ending && ending !== 'png' && !kind) throw new UsageError(`A model can be written as .png (a sheet of views), .glb, .stl, .3mf, .obj or .ply, not ${values.out}.`);
  if (values.trust && ending === 'png') throw new UsageError('--trust builds without the browser, which draws the sheet: leave it out for a .png.');
  const props = readProps(values.props), materials = out && kind === 'obj' ? `${basename(out, extname(out))}.mtl` : undefined;
  const made = values.trust ? await buildHere(file, { props, kind, materials }).then((m) => ({ ...m, sheet: null, findings: modelFindings(basename(file), m.report) }))
    : await (await import('./engine/modelview')).viewModel(file, { props, file: kind, materials, sheet: ending === 'png', gl: oneOf('gl', values.gl, ['auto', 'hardware', 'software'] as const), log });
  const target = out ?? resolve(`${basename(file, extname(file))}.png`);
  const data = kind ? made.file : made.sheet;
  if (data) {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data);
    if (made.mtl && materials) await writeFile(join(dirname(target), materials), made.mtl);
  }
  const { report, findings } = made;
  if (values.json) console.log(JSON.stringify({ ok: true, out: data ? target : null, ...report, findings }, null, 2));
  else {
    console.log(`${report.size.map(round).join(' × ')}, ${report.triangles} triangles`);
    console.table(report.parts.map((p) => ({ part: p.name, copies: p.copies, triangles: p.triangles, size: p.size.map(round).join(' × '), volume: p.volume === null ? 'open' : round(p.volume), finish: p.finish })));
    for (const f of findings) console.log(describe(f));
    if (data) console.log(target);
  }
}

async function preview() {
  const running = await (await import('./engine/preview')).startPreview(target!, {
    log, port: whole('port', values.port, 0, 65535, 0), gl: oneOf('gl', values.gl, ['auto', 'hardware', 'software'] as const),
    props: readProps(values.props),
  });
  console.log(`Preview: ${running.url}  (follows your edits; Ctrl+C to stop)`);
}

const printTimings = (session: Session) => {
  if (!values.timings) return;
  console.error(Object.entries(session.timings).map(([phase, ms]) => `${phase.padEnd(16)} ${(ms / 1000).toFixed(2)}s`).join('\n'));
};

interface RowResult { index: number; out: string; ok: boolean; seconds: number; error?: string; findings?: Finding[] }

/** Renders one video per row: rows are checked first, then rendered in one session, reusing every unchanged scene. */
async function batch(file: string, request: OutputRequest, options: SessionOptions) {
  const base = readProps(values.props) ?? {};
  const sets = readRows(file).map((row) => ({ ...base, ...row }));
  const template = values.out ?? join(dirname(target!), 'out', `video-{index}.${request.format === 'png' ? 'png' : request.format ?? 'mp4'}`);
  const outs = sets.map((props, i) => resolve(fillTemplate(template, props, i, sets.length)));
  // Ada.mp4 and ada.mp4 are one file on Windows and on most Macs.
  const names = outs.map((out) => (process.platform === 'linux' ? out : out.toLowerCase())), clash = outs.find((_, i) => names.indexOf(names[i]!) !== i);
  if (clash) throw new UsageError(`Two rows would write ${clash}; put {index} or a unique field in -o.`);
  try { planOutput(outs[0]!, request); } catch (error) { if (error instanceof OutputError) throw new UsageError(error.message); throw error; }

  log(`Checking the props of ${sets.length} rows`);
  const gl = oneOf('gl', values.gl, ['auto', 'hardware', 'software'] as const);
  const verdicts = await (await engine()).validateProps(target!, sets, { gl });
  const invalid = verdicts.map((findings, index) => ({ index: index + 1, findings })).filter((row) => row.findings.length);
  if (invalid.length) {
    if (values.json) console.log(JSON.stringify({ ok: false, error: `${invalid.length} of ${sets.length} rows have invalid props; nothing was rendered.`, rows: invalid }, null, 2));
    else {
      for (const row of invalid) for (const f of row.findings) console.error(`row ${row.index}: ${describe(f)}`);
      console.error(`${invalid.length} of ${sets.length} rows have invalid props; nothing was rendered.`);
    }
    process.exitCode = 1;
    return;
  }

  const results: RowResult[] = [];
  let session: Session | null = null;
  try {
    for (let i = 0; i < sets.length; i++) {
      const started = performance.now();
      let loaded = false;
      try {
        if (session) await session.reload(sets[i]);
        else session = await (await engine()).Session.open(target!, { ...options, log, gl, props: sets[i], transparent: request.transparent });
        loaded = true;
        const blocking = values['no-check'] ? session.findings.filter((f) => f.level === 'error') : (await (await checks()).checksBeforeRender(session)).filter((f) => f.level === 'error');
        if (blocking.length && !values.force) throw new SessionError(blocking, 'Fix these errors, or pass --force to render anyway.');
        await session.render(outs[i]!, request);
        results.push({ index: i + 1, out: outs[i]!, ok: true, seconds: (performance.now() - started) / 1000 });
        log(`[${i + 1}/${sets.length}] ${outs[i]} (${session.stats.renderedSegments} scenes rendered, ${session.stats.cachedSegments} cached)`);
      } catch (error) {
        const findings = error instanceof SessionError ? error.findings : undefined;
        results.push({ index: i + 1, out: outs[i]!, ok: false, seconds: (performance.now() - started) / 1000, error: (error as Error).message, findings });
        if (!values.json) console.error(`[${i + 1}/${sets.length}] failed: ${(error as Error).message.split('\n')[0]}`);
        // A row that could not be loaded leaves the session without pages; the next row opens a fresh one.
        if (!loaded) { await session?.close(); session = null; }
      }
    }
  } finally {
    await session?.close();
  }
  finishBatch(results);
}

function finishBatch(results: RowResult[]) {
  const failed = results.filter((r) => !r.ok).length;
  if (values.json) console.log(JSON.stringify({ ok: failed === 0, rows: results }, null, 2));
  else log(`${results.length - failed} of ${results.length} videos rendered${failed ? `, ${failed} failed` : ''}.`);
  if (failed) process.exitCode = 1;
}

/** Copies files into the project and prints what they are and how to use them. */
async function add(entry: string, files: string[]) {
  if (!files.length) throw new UsageError('kinelume add needs the files to bring in: kinelume add <video.tsx> <file...>.');
  const added: Added[] = [], failed: string[] = [];
  for (const file of files) try {
    const one = await (await import('./engine/assets')).addAsset(dirname(entry), /^[a-z]{2,}:\/\//i.test(file) ? file : resolve(file));
    added.push(one);
    log(`${one.path}\n  ${one.kind}: ${one.about}\n  ${one.use}`);
  } catch (error) { failed.push((error as Error).message); if (!values.json) console.error((error as Error).message); }
  if (values.json) console.log(JSON.stringify({ ok: !failed.length, added, failed }, null, 2));
  if (failed.length) process.exitCode = 1;
}

async function main() {
  const parsed = parse();
  values = parsed.values;
  [command, target] = parsed.positionals;
  if (values.version) return console.log(JSON.parse(readFileSync(join(FRAMEWORK, 'package.json'), 'utf8')).version);
  if (command === 'edit' && (values.help || !target)) return console.log((await import('./editcli')).EDIT_HELP);
  if (values.help || !command) return console.log(HELP);
  if (command === 'mcp') return (await import('./mcp')).serveMcp();
  const commands = ['init', 'preview', 'clean', 'check', 'still', 'sheet', 'model', 'info', 'render', 'add', 'edit', 'mcp'];
  if (!commands.includes(command)) throw new UsageError(`Unknown command "${command}". Commands: ${commands.join(', ')}.`);
  if (!target) throw new UsageError(`kinelume ${command} needs a ${command === 'init' ? 'folder' : command === 'model' ? 'model file' : 'video file or folder'}.`);
  if (command === 'init') return init(target);
  if (command === 'edit') {
    const { editCommand, EditUsage } = await import('./editcli');
    try {
      const result = await editCommand(target, parsed.positionals[2], parsed.positionals.slice(3), { ...values, props: undefined }, log);
      if (values.json) console.log(JSON.stringify(result, null, 2));
      return;
    } catch (error) { if (error instanceof EditUsage) throw new UsageError(error.message); throw error; }
  }
  if (command === 'model') return showModel(target);
  target = resolveTarget(target);
  if (command === 'add') return add(target, parsed.positionals.slice(2));

  const scale = values.scale === undefined ? values.draft ? 0.5 : 1 : Number(values.scale);
  if (!(scale >= 0.1 && scale <= 8)) throw new UsageError(`--scale must be from 0.1 to 8 (2 renders a 1080p video in 4K), not "${values.scale}".`);
  if (values.draft && values.scale !== undefined) throw new UsageError('--draft is --scale 0.5; give one of the two.');
  const size = values.size === undefined ? undefined : oneOf('size', values.size.toLowerCase(), Object.keys(SIZES) as SizeName[]);
  if (size && (values.draft || values.scale !== undefined)) throw new UsageError('--size, --scale and --draft all say how large the video is drawn; give one of them.');
  const motionBlur = whole('motion-blur', values['motion-blur'], 1, 32, 1);
  const cache = !values['no-cache'];
  const encoder = oneOf('encoder', values.encoder, ['auto', 'webcodecs', 'ffmpeg'] as const);
  const workers = values.workers === undefined ? undefined : whole('workers', values.workers, 1, 8, 2);

  /** Pictures are written as what their name says. */
  const PICTURES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' } as const;
  const picture = (name: string, kinds: (keyof typeof PICTURES)[]) => {
    const out = resolve(values.out ?? name), end = extname(out).toLowerCase() as keyof typeof PICTURES;
    if (!kinds.includes(end)) throw new UsageError(`kinelume ${command} writes ${kinds.join(', ')}, not "${basename(out)}".`);
    return { out, type: PICTURES[end] };
  };
  const still = command === 'still' ? picture('still.png', ['.png', '.jpg', '.jpeg', '.webp']) : null, sheet = command === 'sheet' ? picture('sheet.png', ['.png']) : null;

  switch (command) {
    case 'preview':
      return preview();
    case 'clean':
      await (await engine()).Session.clean(target);
      return log('Cache removed.');
    case 'check':
      return withSession({ cache }, async (session) => {
        const findings = await (await checks()).runChecks(session);
        if (values.json) console.log(JSON.stringify(findings, null, 2));
        else {
          for (const f of findings) console.log(describe(f));
          const errors = findings.filter((f) => f.level === 'error').length;
          console.log(`${errors} errors, ${findings.length - errors} other findings.`);
        }
        printTimings(session);
        if (findings.some((f) => f.level === 'error')) process.exitCode = 1;
      });
    case 'still':
      return withSession({ scale, size, motionBlur }, async (session) => {
        await mkdir(dirname(still!.out), { recursive: true });
        await writeFile(still!.out, await session.image(frameOf(session, when(session, values.at ?? '0')), still!.type, 0.95));
        const { out } = still!;
        log(out);
        printTimings(session);
      });
    case 'sheet':
      return withSession({ scale: 0.5 }, async (session) => {
        const count = whole('count', values.count, 1, 200, 12);
        const { duration } = session.doc;
        const from = values.from === undefined ? 0 : when(session, values.from), to = values.to === undefined ? duration : when(session, values.to);
        if (!(from >= 0 && to > from && from < duration)) throw new UsageError(`--from and --to must name a stretch of the video, which is ${duration.toFixed(2)} s long.`);
        // The middle of each of `count` equal stretches.
        const frames = Array.from({ length: count }, (_, i) => frameOf(session, from + ((i + 0.5) / count) * (to - from)));
        const { out } = sheet!;
        await mkdir(dirname(out), { recursive: true });
        await writeFile(out, await session.sheet(frames));
        log(out);
        printTimings(session);
      });
    case 'info':
      return withSession({}, async (session) => {
        const { doc } = session;
        const scenes = doc.scenes.map((s) => {
          const planes = s.layers.flatMap((l) => (l.kind === 'html' ? l.planes : []));
          return { id: s.id, start: s.start, duration: s.duration, layers: s.layers.map((l) => `${l.kind}:${l.id}`), planes: planes.length, livePlanes: planes.filter((p) => p.live).length };
        });
        const encoder = (await session.resolveEncoder()) ?? 'ffmpeg';
        const info = { width: doc.width, height: doc.height, fps: doc.fps, duration: doc.duration, frames: session.frames, gpu: await session.card(), encoder, scenes, cues: doc.cues };
        if (values.json) console.log(JSON.stringify(info, null, 2));
        else {
          console.log(`${doc.width}×${doc.height} @ ${doc.fps}fps, ${doc.duration}s\nGPU: ${info.gpu}\nEncoder: ${info.encoder}`);
          console.table(scenes.map((s) => ({ ...s, layers: s.layers.join(' ') })));
          console.log('Cues:', Object.entries(doc.cues).filter(([k]) => !k.startsWith('beat.')).map(([k, v]) => `${k}=${v.toFixed(2)}`).join('  '));
        }
        printTimings(session);
      });
    case 'render': {
      const request = outputRequest(encoder);
      if (values.batch !== undefined) return batch(values.batch, request, { scale, size, motionBlur, cache, encoder, workers });
      const out = resolve(values.out ?? join(dirname(target), 'out', `video.${request.format === 'png' ? 'png' : request.format ?? 'mp4'}`));
      // Refuse an impossible combination (a transparent MP4, ProRes in WebM) before opening anything.
      try { planOutput(out, request); } catch (error) { if (error instanceof OutputError) throw new UsageError(error.message); throw error; }
      return withSession({ scale, size, motionBlur, cache, encoder, workers, transparent: request.transparent }, async (session) => {
        const started = performance.now();
        // Errors from the document and from the rendered frames (contrast, clipping) stop a render.
        // `--no-check` skips the (slower) rendered checks, for when `check` has just been run; load-time errors still stop it.
        const blocking = values['no-check'] ? session.findings.filter((f) => f.level === 'error') : (await (await checks()).checksBeforeRender(session)).filter((f) => f.level === 'error');
        if (blocking.length && !values.force) throw new SessionError(blocking, 'Fix these errors, or pass --force to render anyway.');
        // A progress line on a terminal; nothing in JSON mode or when output is piped.
        const progress = !values.json && process.stderr.isTTY;
        const result = await session.render(out, {
          ...request,
          onProgress: progress ? (p) => process.stderr.write(`\r${p.scene.slice(0, 24).padEnd(24)} ${String(p.frames).padStart(6)}/${p.total} frames ${(100 * p.frames / p.total).toFixed(0).padStart(3)}%`) : undefined,
        });
        if (progress) process.stderr.write('\n');
        const seconds = (performance.now() - started) / 1000;
        const s = session.stats;
        const { plan } = result;
        if (values.json) console.log(JSON.stringify({ ok: true, out: result.output, format: plan.format, codec: plan.codec, transparent: plan.transparent, frames: result.frames, seconds, stats: s, timings: session.timings }, null, 2));
        log(`${result.output}\n${result.frames} frames in ${seconds.toFixed(1)}s after loading · ${plan.format}/${plan.codec}${plan.transparent ? ' with alpha' : ''} via ${plan.path === 'webcodecs' ? `the browser (${session.encoder})` : 'FFmpeg'} · ${s.renderedSegments} scenes rendered, ${s.cachedSegments} cached · ${s.liveCaptures} live captures`);
        printTimings(session);
      });
    }
  }
}

/**
 * Ends the program when everything that was written has gone out. It is not left to end by itself: on a busy computer the
 * system takes many seconds to clear a closed browser away, and the connection to it lasts as long.
 */
async function end() {
  for (const stream of [process.stdout, process.stderr]) await new Promise<void>((done) => { stream.write('', () => done()); });
  process.exit();
}

main().then(() => (command === 'preview' || command === 'mcp' ? undefined : end()), async (error) => {
  const findings: Finding[] = error instanceof SessionError
    ? error.findings
    : [{ level: 'error', code: error instanceof UsageError ? 'usage' : 'failed', message: error instanceof Error ? error.message : String(error) }];
  if (values.json) {
    // Agents read JSON: a failure is still JSON. `check` keeps its shape (a list of findings).
    console.log(JSON.stringify(command === 'check' ? findings : { ok: false, error: error instanceof Error ? error.message : String(error), findings }, null, 2));
  } else {
    if (error instanceof SessionError) {
      for (const f of findings) console.error(describe(f));
      if (error.hint) console.error(error.hint);
    } else console.error(`kinelume: ${findings[0]!.message}`);
    if (error instanceof UsageError) console.error('Run "kinelume --help" for the commands and options.');
  }
  process.exitCode = error instanceof UsageError ? USAGE : 1;
  // The message is out; the browsers of a video that could not be opened are still closing.
  if (command && !['edit', 'init', 'add'].includes(command) && !(error instanceof UsageError)) await (await engine()).Session.closed();
  await end();
});
