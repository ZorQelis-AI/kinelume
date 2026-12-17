// A local MCP server (Model Context Protocol, stdio transport): `kinelume mcp`. Agents get KineLume's info, check,
// still, render and props validation as tools, with every render setting available. Messages are JSON-RPC 2.0, one
// per line on stdin and stdout; logs go to stderr so they never corrupt the stream.
import { createInterface } from 'node:readline';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runChecks } from './checks/checks';
import { FRAMEWORK } from './engine/paths';
import { CODECS, FORMATS, OutputError, planOutput, type OutputRequest } from './engine/output';
import { Session, SessionError, validateProps } from './engine/session';
import type { Props } from './index';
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

async function withSession<T>(args: Record<string, unknown>, options: { scale?: number; transparent?: boolean; motionBlur?: number }, work: (session: Session) => Promise<T>) {
  const session = await Session.open(entryOf(args.video), { props: propsOf(args.props), log: (m) => process.stderr.write(`${m}\n`), ...options });
  try {
    return await work(session);
  } finally {
    await session.close();
  }
}

async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case 'kinelume_info':
      return withSession(args, {}, async (session) => {
        const { doc } = session;
        const info = {
          width: doc.width, height: doc.height, fps: doc.fps, duration: doc.duration, frames: session.frames, gpu: session.gpu,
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
        let seconds = 0;
        if (typeof args.at === 'number') seconds = args.at;
        else if (typeof args.at === 'string') {
          const m = /^\s*([A-Za-z_][\w.-]*?)\s*(?:([+-])\s*(\d+(?:\.\d+)?))?\s*$/.exec(args.at);
          const base = m ? session.doc.cues[m[1]!] : undefined;
          if (base === undefined) throw new ToolError(`Unknown cue "${args.at}". Cues: ${Object.keys(session.doc.cues).filter((k) => !k.startsWith('beat.')).join(', ')}`);
          seconds = base + (m![2] ? Number(m![3]) * (m![2] === '-' ? -1 : 1) : 0);
        }
        const frame = Math.max(0, Math.min(session.frames - 1, Math.round(seconds * session.doc.fps)));
        const png = await session.png(frame);
        return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, text(`Frame ${frame} (${(frame / session.doc.fps).toFixed(2)} s)`)] };
      });
    case 'kinelume_render': {
      const entry = entryOf(args.video);
      const request: OutputRequest = {
        format: args.format as OutputRequest['format'], codec: args.codec as OutputRequest['codec'], transparent: !!args.transparent,
        crf: args.crf as number | undefined, bitrate: args.bitrate as number | undefined,
      };
      const out = resolve(typeof args.out === 'string' ? args.out : join(entry, '..', 'out', `video.${request.format && request.format !== 'png' ? request.format : 'mp4'}`));
      try { planOutput(out, request); } catch (error) { if (error instanceof OutputError) throw new ToolError(error.message); throw error; }
      return withSession(args, { scale: args.draft ? 0.5 : 1, transparent: request.transparent, motionBlur: (args.motionBlur as number | undefined) ?? 1 }, async (session) => {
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
  const send = (message: unknown) => output.write(`${JSON.stringify(message)}\n`);
  const lines = createInterface({ input, crlfDelay: Infinity });
  // Tools run one at a time: each opens browsers, and agents wait for results anyway.
  let queue: Promise<void> = Promise.resolve();
  for await (const line of lines) {
    if (!line.trim()) continue;
    let message: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
    try {
      message = JSON.parse(line);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      continue;
    }
    const { id, method, params = {} } = message;
    const isRequest = id !== undefined && id !== null;
    if (!method) { if (isRequest) send({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid request' } }); continue; }
    if (method.startsWith('notifications/')) continue;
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
  await queue;
}
