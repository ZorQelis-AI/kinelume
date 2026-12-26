// A local MCP server (Model Context Protocol, stdio transport): `kinelume mcp`. Agents get KineLume's info, check,
// still, sheet, model, render and props validation as tools, with every render setting available. Messages are JSON-RPC 2.0, one
// per line on stdin and stdout; logs go to stderr so they never corrupt the stream.
import { createInterface } from 'node:readline';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { runChecks } from './checks/checks';
import { EditError } from './edit';
import { EDIT_HELP, editArguments, editCommand, EditUsage } from './editcli';
import { FRAMEWORK } from './engine/paths';
import { viewModel } from './engine/modelview';
import { FILE_KINDS } from './shared/filekinds';
import { CODECS, FORMATS, OutputError, planOutput, type OutputRequest } from './engine/output';
import { Session, SessionError, SIZES, validateProps, type SizeName } from './engine/session';
import type { Props } from './index';
import { momentOf } from './shared/timeline';
import type { Finding } from './shared/types';

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

interface Content { type: 'text'; text: string }
interface ImageContent { type: 'image'; data: string; mimeType: string }
type ToolResult = { content: (Content | ImageContent)[]; isError?: boolean; structuredContent?: unknown };

const video = { type: 'string', description: 'Path to the video file (video.tsx) or the folder that holds it.' };
const props = { type: 'object', description: 'Props merged over the video\'s defaults (plain JSON values).' };

const TOOLS = [
  {
    name: 'kinelume_info',
    description: 'Size, frame rate, duration, scenes, layers, live elements and every cue of a KineLume video.',
    inputSchema: { type: 'object', properties: { video, props }, required: ['video'] },
  },
  {
    name: 'kinelume_check',
    description: 'Finds defects (contrast measured on rendered frames, clipped or off-screen text, reading time, missing assets, audio level, invalid props...). Returns every finding with its code, place, message and fix. Run after every change.',
    inputSchema: { type: 'object', properties: { video, props }, required: ['video'] },
  },
  {
    name: 'kinelume_still',
    description: 'Renders one frame and returns it as a PNG image, to look at a moment of the video. `at` is seconds or a cue such as "title.land+0.5".',
    inputSchema: {
      type: 'object',
      properties: { video, props, at: { type: ['number', 'string'], description: 'Seconds, or a cue name with an optional offset.' }, draft: { type: 'boolean', description: 'Half size (faster).' }, transparent: { type: 'boolean' } },
      required: ['video'],
    },
  },
  {
    name: 'kinelume_sheet',
    description: 'Renders several frames side by side in one PNG, each labelled with its time and scene. The quickest way to see a whole video, or how one movement runs (give `from` and `to`).',
    inputSchema: {
      type: 'object',
      properties: {
        video, props, count: { type: 'integer', minimum: 1, maximum: 48, description: 'Frames, evenly spread (default 12).' },
        from: { type: ['number', 'string'], description: 'Seconds or a cue; default the start.' }, to: { type: ['number', 'string'], description: 'Seconds or a cue; default the end.' },
      },
      required: ['video'],
    },
  },
  {
    name: 'kinelume_model',
    description: 'Builds one Kiln model file (`export default defineModel(...)`) and returns a picture of it from six sides, its parts with sizes and triangle counts, and its defects (gaps, faces turned inside out). Can also write it as a GLB file.',
    inputSchema: {
      type: 'object',
      properties: { model: { type: 'string', description: 'Path to the model file (.ts).' }, props: { type: 'object', description: 'Plain JSON handed to the model.' }, glb: { type: 'string', description: 'Also write the model to this file: .glb, .stl, .3mf, .obj or .ply.' } },
      required: ['model'],
    },
  },
  {
    name: 'kinelume_edit',
    description: 'Cuts footage and sound: works on an edit file (cut.json), which <Sequence edit={cut} /> shows. `command` is what follows the file name of `kinelume edit`, as a list: ["new","a.mp4","b.mp4"], ["trim","talk","--end","4.5","--ripple"], ["silence","talk"], ["sync","mic","camera"], ["undo"]; an empty list shows the edit. ["help"] lists every operation. Returns the edit after it, and notes such as clips that run past the end of their file.',
    inputSchema: { type: 'object', properties: { edit: { type: 'string', description: 'Path to the edit (.json).' }, command: { type: 'array', items: { type: ['string', 'number'] }, description: 'The operation and its arguments.' } }, required: ['edit'] },
  },
  {
    name: 'kinelume_render',
    description: 'Renders the video to a file after checking it. The format follows the output extension (.mp4 .mov .webm .mkv .gif, or a folder with format "png"). Unchanged scenes come from the cache.',
    inputSchema: {
      type: 'object',
      properties: {
        video, props,
        out: { type: 'string', description: 'Output file; default out/video.mp4 beside the video.' },
        format: { type: 'string', enum: [...FORMATS] },
        codec: { type: 'string', enum: CODECS.filter((c) => c !== 'gif' && c !== 'png') },
        transparent: { type: 'boolean', description: 'Keep alpha (WebM VP9, MOV ProRes 4444, PNG, GIF).' },
        crf: { type: 'integer', description: 'Constant quality for FFmpeg encoders; lower is better and larger.' },
        bitrate: { type: 'integer', description: 'Target bits per second.' },
        draft: { type: 'boolean', description: 'Half size.' },
        scale: { type: 'number', minimum: 0.1, maximum: 8, description: 'Output size as a share of the video\'s: 2 renders a 1080p video in 4K.' },
        size: { type: 'string', enum: Object.keys(SIZES), description: 'Output size by name (4k draws everything at 3840 pixels, nothing is enlarged); instead of scale.' },
        motionBlur: { type: 'integer', minimum: 1, maximum: 32 },
        force: { type: 'boolean', description: 'Render even if the checks find errors.' },
      },
      required: ['video'],
    },
  },
  {
    name: 'kinelume_validate_props',
    description: 'Checks several sets of props against the video\'s defaults and schema without rendering; returns the findings for each set.',
    inputSchema: { type: 'object', properties: { video, sets: { type: 'array', items: { type: 'object' } } }, required: ['video', 'sets'] },
  },
];

class ToolError extends Error {}

function entryOf(path: unknown): string {
  if (typeof path !== 'string' || !path) throw new ToolError('"video" must be the path of a video file or its folder.');
  const full = resolve(path);
  if (existsSync(full) && statSync(full).isDirectory()) {
    for (const name of ['video.tsx', 'index.tsx']) if (existsSync(join(full, name))) return join(full, name);
    throw new ToolError(`${full} has no video.tsx.`);
  }
  if (!existsSync(full)) throw new ToolError(`No such file: ${full}`);
  return full;
}

function propsOf(value: unknown): Props | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ToolError('"props" must be an object.');
  return value as Props;
}

const text = (value: unknown): Content => ({ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) });
const findingsResult = (findings: Finding[], isError: boolean): ToolResult => ({ content: [text(findings)], structuredContent: { findings }, isError });

async function withSession<T>(args: Record<string, unknown>, options: { scale?: number; size?: SizeName; transparent?: boolean; motionBlur?: number }, work: (session: Session) => Promise<T>) {
  const session = await Session.open(entryOf(args.video), { props: propsOf(args.props), log: (m) => process.stderr.write(`${m}\n`), ...options });
  try {
    return await work(session);
  } finally {
    await session.close();
  }
}

/** Seconds for a tool argument that is a number or a cue. */
function moment(session: Session, value: unknown, otherwise: number) {
  if (value === undefined) return otherwise;
  if (typeof value !== 'number' && typeof value !== 'string') throw new ToolError('A time must be a number of seconds or a cue.');
  try { return momentOf(session.doc, value); } catch (error) { throw new ToolError((error as Error).message); }
}

const image = (png: Buffer): ImageContent => ({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' });

async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case 'kinelume_info':
      return withSession(args, {}, async (session) => {
        const { doc } = session;
        const info = {
          width: doc.width, height: doc.height, fps: doc.fps, duration: doc.duration, frames: session.frames, gpu: await session.card(),
          scenes: doc.scenes.map((s) => ({ id: s.id, start: s.start, duration: s.duration, layers: s.layers.map((l) => `${l.kind}:${l.id}`) })),
          cues: Object.fromEntries(Object.entries(doc.cues).filter(([k]) => !k.startsWith('beat.'))),
        };
        return { content: [text(info)], structuredContent: info };
      });
    case 'kinelume_check':
      return withSession(args, {}, async (session) => {
        const findings = await runChecks(session);
        return findingsResult(findings, false);
      });
    case 'kinelume_still':
      return withSession(args, { scale: args.draft ? 0.5 : 1, transparent: !!args.transparent }, async (session) => {
        const seconds = moment(session, args.at, 0);
        const frame = Math.max(0, Math.min(session.frames - 1, Math.round(seconds * session.doc.fps)));
        const png = await session.png(frame);
        return { content: [image(png), text(`Frame ${frame} (${(frame / session.doc.fps).toFixed(2)} s)`)] };
      });
    case 'kinelume_sheet':
      return withSession(args, { scale: 0.5 }, async (session) => {
        const { duration, fps } = session.doc;
        const count = Math.max(1, Math.min(48, Math.round(Number(args.count ?? 12)) || 12));
        const from = Math.max(0, moment(session, args.from, 0)), to = Math.min(duration, moment(session, args.to, duration));
        if (!(to > from)) throw new ToolError(`"from" and "to" must name a stretch of the video, which is ${duration.toFixed(2)} s long.`);
        const frames = Array.from({ length: count }, (_, i) => Math.min(session.frames - 1, Math.round((from + ((i + 0.5) / count) * (to - from)) * fps)));
        return { content: [image(await session.sheet(frames, { width: 480 })), text(`${count} frames from ${from.toFixed(2)} s to ${to.toFixed(2)} s, left to right, then down.`)] };
      });
    case 'kinelume_model': {
      if (typeof args.model !== 'string' || !existsSync(resolve(args.model))) throw new ToolError(`No such model file: ${String(args.model)}`);
      const out = typeof args.glb === 'string' ? resolve(args.glb) : null, kind = out ? FILE_KINDS.find((k) => `.${k}` === extname(out).toLowerCase()) : undefined;
      if (out && !kind) throw new ToolError(`A model can be written as .${FILE_KINDS.join(', .')}, not ${String(args.glb)}.`);
      const made = await viewModel(args.model, { props: propsOf(args.props), file: kind, materials: kind === 'obj' ? `${basename(out!, extname(out!))}.mtl` : undefined, size: 480, log: (m) => process.stderr.write(`${m}\n`) });
      if (out && made.file) { await mkdir(dirname(out), { recursive: true }); await writeFile(out, made.file); if (made.mtl) await writeFile(join(dirname(out), `${basename(out, extname(out))}.mtl`), made.mtl); }
      const result = { ...made.report, findings: made.findings, ...(out ? { glb: out } : {}) };
      return { content: [...(made.sheet ? [image(made.sheet)] : []), text(result)], structuredContent: result };
    }
    case 'kinelume_edit': {
      if (typeof args.edit !== 'string') throw new ToolError('"edit" must be the path of an edit file (.json).');
      const words = Array.isArray(args.command) ? args.command.map(String) : [];
      if (words[0] === 'help') return { content: [text(EDIT_HELP)] };
      let shown = '';
      try {
        const { values, positionals } = editArguments(words), result = await editCommand(args.edit, positionals[0], positionals.slice(1), values, (m) => { shown += `${m}\n`; }) as Record<string, unknown>;
        return { content: [text(shown.trim())], structuredContent: result };
      } catch (error) { if (error instanceof EditUsage || error instanceof EditError) throw new ToolError(error.message); throw error; }
    }
    case 'kinelume_render': {
      const entry = entryOf(args.video);
      const request: OutputRequest = {
        format: args.format as OutputRequest['format'], codec: args.codec as OutputRequest['codec'], transparent: !!args.transparent,
        crf: args.crf as number | undefined, bitrate: args.bitrate as number | undefined,
      };
      const out = resolve(typeof args.out === 'string' ? args.out : join(entry, '..', 'out', `video.${request.format && request.format !== 'png' ? request.format : 'mp4'}`));
      try { planOutput(out, request); } catch (error) { if (error instanceof OutputError) throw new ToolError(error.message); throw error; }
      return withSession(args, { scale: typeof args.scale === 'number' ? args.scale : args.draft ? 0.5 : 1, size: args.draft ? undefined : (args.size as SizeName | undefined), transparent: request.transparent, motionBlur: (args.motionBlur as number | undefined) ?? 1 }, async (session) => {
        const findings = await runChecks(session);
        const errors = findings.filter((f) => f.level === 'error');
        if (errors.length && !args.force) return { ...findingsResult(errors, true), content: [text('The checks found errors; nothing was rendered. Fix them, or pass force: true.'), text(errors)] };
        const started = performance.now();
        const result = await session.render(out, request);
        const summary = { out: result.output, format: result.plan.format, codec: result.plan.codec, transparent: result.plan.transparent, frames: result.frames, seconds: (performance.now() - started) / 1000, scenesRendered: session.stats.renderedSegments, scenesCached: session.stats.cachedSegments, warnings: findings.filter((f) => f.level !== 'error') };
        return { content: [text(summary)], structuredContent: summary };
      });
    }
    case 'kinelume_validate_props': {
      if (!Array.isArray(args.sets)) throw new ToolError('"sets" must be an array of props objects.');
      const verdicts = await validateProps(entryOf(args.video), args.sets);
      const result = { sets: verdicts.map((findings, index) => ({ index, valid: findings.length === 0, findings })) };
      return { content: [text(result)], structuredContent: result, isError: false };
    }
    default:
      throw new ToolError(`Unknown tool "${name}".`);
  }
}

/** Serves MCP on stdin/stdout until stdin closes. */
export async function serveMcp(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout) {
  const version = JSON.parse(readFileSync(join(FRAMEWORK, 'package.json'), 'utf8')).version as string;
  const send = (message: unknown) => void output.write(`${JSON.stringify(message)}\n`);
  const lines = createInterface({ input, crlfDelay: Infinity });
  // Tools run one at a time: each opens browsers, and agents wait for results anyway.
  let queue: Promise<void> = Promise.resolve();
  for await (const line of lines) {
    if (!line.trim()) continue;
    let read: unknown;
    try {
      read = JSON.parse(line);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      continue;
    }
    // Older clients may send several messages at once.
    for (const message of Array.isArray(read) && read.length ? read : [read]) take(message);
  }
  await queue;

  function take(message: unknown) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
    const { id, method } = message as { id?: string | number | null; method?: unknown };
    const params = ((message as { params?: unknown }).params ?? {}) as Record<string, unknown>;
    const isRequest = id !== undefined && id !== null;
    if (typeof method !== 'string') { if (isRequest) send({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid request' } }); return; }
    if (method.startsWith('notifications/')) return;
    queue = queue.then(async () => {
      try {
        let result: unknown;
        if (method === 'initialize') {
          const asked = String(params.protocolVersion ?? '');
          result = {
            protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'kinelume', version },
            instructions: 'KineLume renders videos written as React/TypeScript (video.tsx). Check after every change (kinelume_check), look at stills, render last. Paths are on this machine.',
          };
        } else if (method === 'ping') result = {};
        else if (method === 'tools/list') result = { tools: TOOLS };
        else if (method === 'tools/call') {
          const name = String(params.name ?? '');
          const args = (params.arguments ?? {}) as Record<string, unknown>;
          try {
            result = await call(name, args);
          } catch (error) {
            // Tool failures are results the agent can read and act on, not protocol errors.
            if (error instanceof SessionError) result = findingsResult(error.findings, true);
            else result = { content: [text(error instanceof Error ? error.message : String(error))], isError: true };
          }
        } else {
          if (isRequest) send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
          return;
        }
        if (isRequest) send({ jsonrpc: '2.0', id, result });
      } catch (error) {
        if (isRequest) send({ jsonrpc: '2.0', id, error: { code: -32603, message: error instanceof Error ? error.message : String(error) } });
      }
    });
  }
}
