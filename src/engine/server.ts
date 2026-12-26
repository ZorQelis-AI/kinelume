// A loopback-only server for the browser pages. It only answers requests that name this server's
// own address, serves a fixed set of file types, and accepts writes only with this session's token.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { NUMBERED, isFootage, playable, type Treatment } from './footage';
import { atomicWrite, publish } from './fsutil';
import { acceptUplink, type Receive } from './uplink';
import { mkdir, realpath, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.avif': 'image/avif', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.hdr': 'application/octet-stream',
  '.wasm': 'application/wasm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.mesh': 'application/octet-stream',
  '.apng': 'image/apng', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.m4v': 'video/mp4', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.opus': 'audio/ogg',
  ...Object.fromEntries(['.fbx', '.obj', '.mtl', '.stl', '.ply', '.usdz', '.exr', '.cube', '.ktx2', '.tga'].map((e) => [e, 'application/octet-stream'])),
};

/** JSON that is safe inside a <script> element: no "</script>", no line separators that end a JS string. */
const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** The stage page; the video's props are part of it, so a reload is all a new set of props needs. */
const stage = (props: unknown) => `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/build/stage.css"></head>
<body><div id="root"></div><script>window.__klProps = ${props === undefined ? 'undefined' : scriptJson(props)};</script><script src="/build/prelude.js"></script><script src="/build/stage.js"></script></body></html>`;
const COMPOSITOR = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">
<script src="/build/compositor.js"></script></body></html>`;

const MAX_BODY = 512 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** One "bytes=a-b" range of a file `size` bytes long; null for none (or several, which nothing here needs). */
function range(header: string | undefined, size: number): { start: number; end: number } | 'invalid' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  return start > end || start >= size ? 'invalid' : { start, end };
}

/**
 * Everything here, including a project's own HTML clips, may only talk to this server. The browser itself can reach no
 * other address (browser.ts); request interception reports what is tried, but cannot see WebSocket and EventSource
 * traffic, which this policy refuses and reports. It goes with every reply, not only with pages: a script that runs as a
 * worker and an SVG shown in a frame are ruled by the policy they came with. Scripts may still be inline or evaluated,
 * since project code and libraries such as GSAP rely on that.
 */
export const CONTENT_POLICY = [
  "default-src 'self' data: blob:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:",
  "style-src 'self' 'unsafe-inline' data: blob:",
  "connect-src 'self' data: blob:",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "frame-src 'self' data: blob:",
  "worker-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const headers = (type: string) => ({
  'content-type': type,
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
  'content-security-policy': CONTENT_POLICY,
  'cross-origin-resource-policy': 'same-origin',
});

/** Whether a page of another site asks for a part of ours, such as a script or a picture: browsers say so with every request. */
export const foreign = ({ headers }: IncomingMessage) => !['same-origin', 'none', undefined].includes(headers['sec-fetch-site'] as string | undefined);

export interface ServerRoots {
  /** Project files, served at /project/. */
  project: string;
  /** Per-run bundles, served at /build/. */
  build: string;
  /** Photographs and meshes, served at /cache/. */
  cache: string;
  /** Where encoded segments are written. */
  segments: string;
  /** Folders searched, in order, for /npm/<package>/… (the project's own, then KineLume's). */
  modules: string[];
}

/** Dotfiles and folders (.env, .git, .kinelume) are never served. */
const hidden = (path: string) => path.split(/[\\/]/).some((part) => part.startsWith('.') && part !== '.' && part !== '..');
/** Whether a full path lies in a folder; the folder may be a whole drive (D:\), which ends with its separator already. */
const lies = (root: string, full: string) => full.startsWith(root.endsWith(sep) ? root : root + sep);

/** Resolves a URL path inside a root, refusing anything that escapes it. Lexical only; see `contained`. */
export function inside(root: string, path: string): string | null {
  const full = resolve(root, `.${sep}${path}`);
  return lies(resolve(root), full) ? full : null;
}

/**
 * Like `inside`, but asks the disk what the path really is, so that no link leads out of the root, and no link and no
 * short name (SECRET~1 on Windows) leads to a hidden file in it.
 */
export async function contained(root: string, path: string): Promise<string | null> {
  const lexical = inside(root, path);
  if (!lexical) return null;
  try {
    const [real, base] = await Promise.all([realpath(lexical), realpath(root)]);
    return lies(base, real) && !hidden(relative(base, real)) ? real : null;
  } catch {
    return null;
  }
}

/**
 * A file of an installed package. pnpm links every package to its place in a store (.pnpm/three@0.187/node_modules/three),
 * so the package's own link is followed, as Node does; from there on nothing may lead out of the package. A link to a
 * folder that is not in any node_modules is not a package, and stays closed.
 */
export async function packaged(modules: string, path: string): Promise<string | null> {
  const parts = path.split('/'), name = parts.splice(0, path.startsWith('@') ? 2 : 1).join('/');
  const link = inside(modules, name);
  if (!link || !parts.length) return null;
  const home = await realpath(link).catch(() => null);
  return home && /[\\/]node_modules[\\/]/.test(home) ? contained(home, parts.join('/')) : null;
}

function send(response: ServerResponse, status: number, type = 'text/plain', body?: string | Buffer) {
  response.writeHead(status, headers(type));
  response.end(body);
}

async function readBody(request: IncomingMessage, limit = MAX_BODY) {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > limit) throw Object.assign(new Error('Request too large'), { status: 413 });
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export async function serve(roots: ServerRoots, log: (message: string) => void = () => {}) {
  const token = randomBytes(24).toString('hex');
  const live = new Map<string, Buffer>();
  const sinks = new Map<string, (data: Buffer) => Promise<void>>();
  /** What pages may hand in: frames for an encoder that is waiting, and photographs for the cache. */
  const receive: Receive = async (kind, name, data) => {
    if (kind === 'raw') {
      const sink = sinks.get(name);
      if (!sink) throw new Error('no encoder is waiting for this frame');
      await sink(data);
    } else if (kind === 'photo') {
      if (!/^[0-9a-f]{24}$/.test(name) || !data.subarray(0, 8).equals(PNG)) throw new Error('not a photograph');
      await atomicWrite(join(roots.cache, 'planes', `${name}.png`), data);
    } else throw new Error(`"${kind}" is not accepted`);
  };
  let port = 0;
  let props: unknown;
  /** Footage that could not be made playable, and why. */
  const problems = new Map<string, string>();

  /** The file to send for a piece of footage (footage.ts), or null when there is none. */
  const footage = async (mount: string, path: string, query: URLSearchParams): Promise<string | null> => {
    const folder = mount === '/build/' ? roots.build : roots.project, name = basename(path);
    if (!isFootage(path) || hidden(path)) return null;
    const home = NUMBERED.test(name) ? (dirname(path) === '.' ? await realpath(folder) : await contained(folder, dirname(path))) : null;
    const file = home ? join(home, name) : await contained(folder, path);
    if (!file) return null;
    const number = (key: string) => (query.has(key) && Number.isFinite(Number(query.get(key))) ? Number(query.get(key)) : undefined);
    const treatment: Treatment = { key: query.get('key') ?? undefined, similarity: number('similarity'), blend: number('blend'), fps: number('fps') };
    try { return await playable(file, JSON.parse(JSON.stringify(treatment)), join(roots.cache, 'footage'), log); } catch (error) {
      problems.set(path, String((error as Error).message));
      return null;
    }
  };

  const mounts: [string, string[], boolean][] = [
    ['/build/', [roots.build], false],
    ['/project/', [roots.project], true],
    ['/cache/', [roots.cache], false],
    ['/npm/', roots.modules, true],
  ];

  const authorised = (request: IncomingMessage) => {
    const given = Buffer.from(String(request.headers['x-kl-token'] ?? ''));
    const wanted = Buffer.from(token);
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  };

  const server = createServer(async (request, response) => {
    try {
      // A page on another site can reach this port, but cannot make it believe it is addressed as 127.0.0.1.
      if (request.headers.host !== `127.0.0.1:${port}` || foreign(request)) return send(response, 403);
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const path = decodeURIComponent(url.pathname);

      if (request.method === 'POST') {
        if (!authorised(request)) return send(response, 403);
        const parts = path.split('/');
        const [, kind, name] = parts;
        // Exactly /<kind>/<name>, with a plain name: no dots at the start, no further path.
        if (parts.length !== 3 || !name || !/^[A-Za-z0-9_][\w.-]*$/.test(name)) return send(response, 400);
        if (kind === 'segment') {
          // Segments arrive in parts, so no whole video is ever held in memory.
          const part = Number(url.searchParams.get('part') ?? 0);
          const final = join(roots.segments, `${name}.h264`);
          // Named by this run's token: another run encoding the identical scene must never share the file.
          const partial = `${final}.${token.slice(0, 10)}.part`;
          if (!Number.isInteger(part) || part < 0) return send(response, 400);
          if (part === 0) await mkdir(roots.segments, { recursive: true });
          const out = createWriteStream(partial, { flags: part === 0 ? 'w' : 'a' });
          let size = 0;
          await new Promise<void>((done, fail) => {
            request.on('data', (chunk: Buffer) => { size += chunk.length; if (size > MAX_BODY) request.destroy(new Error('Request too large')); });
            request.on('error', fail);
            out.on('error', fail);
            out.on('finish', done);
            request.pipe(out);
          });
          if (url.searchParams.get('last') === '1') {
            await publish(partial, final);
          }
          return send(response, 204);
        }
        if (kind === 'raw' || kind === 'photo') {
          await receive(kind, name, await readBody(request));
          return send(response, 204);
        }
        return send(response, 404);
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') return send(response, 405);

      if (path === '/favicon.ico') return send(response, 204);
      if (path === '/stage.html') return send(response, 200, TYPES['.html'], stage(props));
      if (path === '/comp.html') return send(response, 200, TYPES['.html'], COMPOSITOR);
      if (path.startsWith('/live/')) {
        const data = live.get(path.slice(6));
        return data ? send(response, 200, 'image/png', data) : send(response, 404);
      }
      for (const [prefix, folders, strict] of mounts) {
        if (!path.startsWith(prefix)) continue;
        let relative = path.slice(prefix.length);
        if (strict && hidden(relative)) return send(response, 404);
        const ready = url.searchParams.has('footage') && (prefix === '/project/' || prefix === '/build/') ? await footage(prefix, relative, url.searchParams) : null;
        if (url.searchParams.has('footage') && !ready) return send(response, 404);
        if (ready) relative = basename(ready);
        const type = TYPES[extname(relative).toLowerCase()];
        if (strict && !type) return send(response, 404);
        for (const folder of folders) {
          const file = ready ?? await (prefix === '/npm/' ? packaged : contained)(folder, relative);
          const info = file ? await stat(file).catch(() => null) : null;
          if (!file || !info?.isFile()) continue;
          // Footage is read from the middle, and most MP4 files keep their index at the end: both need byte ranges.
          const part = range(request.headers.range, info.size);
          if (part === 'invalid') {
            response.writeHead(416, { ...headers(type ?? 'application/octet-stream'), 'content-range': `bytes */${info.size}` });
            return void response.end();
          }
          const { start, end } = part ?? { start: 0, end: info.size - 1 };
          response.writeHead(part ? 206 : 200, {
            ...headers(type ?? 'application/octet-stream'), 'accept-ranges': 'bytes', 'content-length': Math.max(0, end - start + 1),
            ...(part ? { 'content-range': `bytes ${start}-${end}/${info.size}` } : {}),
          });
          if (request.method === 'HEAD' || !info.size) return void response.end();
          const stream = createReadStream(file, { start, end });
          stream.on('error', () => response.destroy());
          return void stream.pipe(response);
        }
        break;
      }
      send(response, 404);
    } catch (error) {
      const status = (error as { status?: number }).status ?? 500;
      if (!response.headersSent) send(response, status);
      else response.destroy();
    }
  });

  // Raw frames for FFmpeg arrive over a WebSocket: see uplink.ts for why and how it is guarded.
  const uplinks = new Set<import('node:stream').Duplex>();
  server.on('upgrade', (request, socket) => {
    if (acceptUplink(request, socket, `127.0.0.1:${port}`, token, receive, MAX_BODY)) {
      uplinks.add(socket);
      socket.on('close', () => uplinks.delete(socket));
    }
  });
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    /** Secret the pages must send with every write. */
    token,
    /** Takes the raw frames sent for a segment; null when it is finished. */
    onRaw(segment: string, sink: ((data: Buffer) => Promise<void>) | null) { if (sink) sinks.set(segment, sink); else sinks.delete(segment); },
    /** Props for stage pages loaded from now on (undefined: the video's defaults). */
    setProps(value: unknown) { props = value === undefined ? undefined : JSON.parse(JSON.stringify(value)); },
    /** What went wrong with footage since this was last asked. */
    footageProblems() { const found = [...problems]; problems.clear(); return found; },
    /** Hands a freshly photographed live plane to the compositor page. */
    putLive(key: string, data: Buffer) { live.set(key, data); },
    releaseLive(key: string) { live.delete(key); },
    close: () => new Promise<void>((done) => { for (const socket of uplinks) socket.destroy(); server.closeAllConnections(); server.close(() => done()); }),
  };
}

