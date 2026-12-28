// `kinelume preview`: a page that plays the video with its sound, follows edits, and lists scenes, cues and problems.
// Frames are drawn by a session here and handed to the page as images; the page itself never runs project code.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { runChecks } from '../checks/checks';
import type { Props } from '../index';
import type { PreviewEvent, PreviewState } from '../preview/protocol';
import type { Finding } from '../shared/types';
import { bundlePages } from './bundle';
import { editsIn, historyOf, operate, peaks, travel } from './editing';
import { SessionError } from './errors';
import { FRAMEWORK, packageDir } from './paths';
import { contained, foreign } from './server';
import { Session, type SessionOptions } from './session';

export interface PreviewOptions extends Pick<SessionOptions, 'gl' | 'props' | 'allowPaths' | 'log'> {
  /** 0 picks a free port. */
  port?: number;
  scale?: number;
}
export interface Preview { url: string; close(): Promise<void> }

const FONTS: Record<string, [string, string]> = {
  '/inter.woff2': ['@fontsource-variable/inter', 'files/inter-latin-wght-normal.woff2'],
  '/grotesk.woff2': ['@fontsource-variable/space-grotesk', 'files/space-grotesk-latin-wght-normal.woff2'],
};
/** Changes that are not edits: what KineLume writes itself, version control, packages. */
const IGNORED = /(^|[\\/])(\.[^\\/]+|out|node_modules)([\\/]|$)|\.(mp4|mov|webm|mkv)\.?\w*$|~$|\.tmp$/;
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

async function clientScript() {
  const folder = await mkdtemp(join(tmpdir(), 'kinelume-preview-'));
  try {
    await bundlePages(folder, ['preview']);
    return await readFile(join(folder, 'preview.js'), 'utf8');
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

const findingsOf = (error: unknown): Finding[] => (error instanceof SessionError ? error.findings
  : [{ level: 'error', code: 'failed', message: error instanceof Error ? error.message : String(error) }]);

export async function startPreview(entry: string, options: PreviewOptions = {}): Promise<Preview> {
  const { port = 0, scale = 0.5, log = () => {}, ...rest } = options;
  const token = randomBytes(18).toString('hex');
  const [page, client] = await Promise.all([
    readFile(join(FRAMEWORK, 'src/preview/page.html'), 'utf8'),
    clientScript(),
  ]);
  const session = await Session.open(entry, { ...rest, log, scale });
  let { props } = options;
  let closed = false;

  // ---- what the page is told ----
  let version = 1;
  let broken: Finding[] | null = null;
  let problems: Finding[] | null = null;
  let busy: PreviewState['busy'] = null;
  const listeners = new Set<ServerResponse>();
  const tell = (event: PreviewEvent) => { for (const response of listeners) response.write(`data: ${JSON.stringify(event)}\n\n`); };
  const state = (): PreviewState => {
    const { doc } = session;
    return {
      version, busy, broken, findings: problems, name: basename(session.project), file: basename(entry), scale: session.scale,
      width: doc.width, height: doc.height, fps: doc.fps, frames: session.frames, duration: doc.duration, sound: doc.audio.length > 0,
      scenes: doc.scenes.map(({ id, first, frames, transition }) => ({ id, first, frames, transition: transition?.duration ?? 0 })),
      cues: Object.entries(doc.cues).filter(([name]) => !name.startsWith('beat.')).map(([name, time]) => ({ name, time })).sort((a, b) => a.time - b.time),
      props: session.shownProps, edit: cutting,
    };
  };
  /** The edit this video is made from: the one whose clips are its scenes. */
  let cutting: PreviewState['edit'] = null, editFile = '';
  /** Waveforms of its files, worked out once. */
  const heard = new Map<string, Promise<Uint8Array>>();
  const findEdit = async () => {
    const ids = new Set(session.doc.scenes.map((s) => s.id));
    const found = (await editsIn(session.project).catch(() => [])).find(({ edit }) => { const main = edit.tracks.find((t) => t.kind === 'video' && !t.hidden) ?? edit.tracks.find((t) => t.kind === 'graphics'); const on = main?.clips.filter((c) => !c.off) ?? []; return on.length > 0 && on.every((c) => ids.has(c.id)); });
    if (!found) { cutting = null; return; }
    const { now, steps } = await historyOf(found.file, found.edit);
    editFile = found.file;
    cutting = { file: relative(session.project, found.file).replace(/\\/g, '/'), edit: found.edit, undo: now > 0 ? steps[now]!.what : null, redo: steps[now + 1]?.what ?? null };
  };
  await findEdit();
  const publish = () => tell({ type: 'state', state: state() });

  // ---- one thing at a time: the session draws one frame at a time ----
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = queue.then(work);
    queue = mine.catch(() => {});
    return mine;
  };

  /** When a frame was last asked for. */
  let drawn = 0;
  /** Checks in a session of their own, so that playing goes on meanwhile; a newer version makes the answer worthless. */
  let checking: Promise<void> | null = null;
  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  const checkSoon = (wait = 700) => {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(() => {
      // Both would draw on the same graphics card, and somebody is waiting for the frame.
      if (Date.now() - drawn < 1200) return checkSoon(600);
      if (checking) return void checking.finally(() => checkSoon(0));
      const about = version;
      checking = (async () => {
        let found: Finding[];
        try {
          const other = await Session.open(entry, { ...rest, props });
          try { found = await runChecks(other); } finally { await other.close(); }
        } catch (error) { found = findingsOf(error); }
        if (closed || about !== version) return;
        problems = found;
        publish();
      })().finally(() => { checking = null; });
    }, wait);
  };

  /** Runs a change to the session and tells the page how it went. */
  const change = (what: NonNullable<PreviewState['busy']>, work: () => Promise<void>) => {
    busy = what;
    publish();
    return inTurn(async () => {
      try {
        await work();
        await findEdit();
        broken = null;
      } catch (error) {
        broken = findingsOf(error);
      }
      version++;
      problems = null;
      busy = null;
      publish();
      if (!broken) checkSoon();
    });
  };

  // ---- edits ----
  let edited: ReturnType<typeof setTimeout> | undefined, waiting = false;
  let watcher: FSWatcher | null = null;
  try {
    watcher = watch(session.project, { recursive: true }, (_, name) => {
      if (name && IGNORED.test(String(name))) return;
      clearTimeout(edited);
      // Editors save in several steps.
      edited = setTimeout(() => {
        // Quick changes would each wait for the one before to be drawn. One that has not begun reads the newest files anyway.
        if (waiting) return;
        waiting = true;
        void change('reading', () => { waiting = false; return session.refresh(); });
      }, 150);
    });
    watcher.on('error', (error) => log(`No longer following edits: ${error.message}`));
  } catch (error) {
    log(`Edits are not followed here: ${(error as Error).message}`);
  }

  // ---- the server ----
  const authorised = (request: IncomingMessage) => {
    const given = Buffer.from(String(request.headers['x-kinelume-token'] ?? '')), wanted = Buffer.from(token);
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  };
  const body = async (request: IncomingMessage) => {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of request as AsyncIterable<Buffer>) {
      if ((size += part.length) > 1e6) throw new Error('Too large');
      parts.push(part);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;
  };
  const send = (response: ServerResponse, status: number, type = 'text/plain; charset=utf-8', data?: string | Uint8Array) => {
    response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': POLICY, 'cross-origin-resource-policy': 'same-origin' }).end(data);
  };
  /** The frame each viewer asked for last: when several wait, only the newest are worth drawing. */
  let asked = 0;

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://local');
    if (request.method === 'POST') {
      if (!authorised(request)) return send(response, 403);
      const sent = await body(request);
      if (url.pathname === '/props') {
        if (sent !== null && (typeof sent !== 'object' || Array.isArray(sent))) return send(response, 400, undefined, 'Props must be an object.');
        props = (sent as Props | null) ?? undefined;
        void change('props', () => session.reload(props));
      } else if (url.pathname === '/scale') {
        const wanted = Number(sent);
        if (![0.25, 0.5, 1].includes(wanted)) return send(response, 400);
        void change('scale', () => session.reload(props, { scale: wanted }));
      } else if (url.pathname === '/edit' || url.pathname === '/undo') {
        if (!cutting) return send(response, 409, undefined, 'This video is not made from an edit.');
        try {
          if (url.pathname === '/undo') await travel(editFile, Number(sent) < 0 ? -1 : 1);
          else {
            const { do: name, args } = sent as { do?: unknown; args?: unknown };
            if (typeof name !== 'string' || !Array.isArray(args)) return send(response, 400, undefined, 'An operation needs a name and its arguments.');
            await operate(editFile, name, args);
          }
        } catch (error) { return send(response, 422, undefined, (error as Error).message); }
        // The watcher sees the new file and draws the video again.
      } else return send(response, 404);
      return send(response, 202);
    }
    if (request.method !== 'GET') return send(response, 405);
    if (url.pathname === '/') return send(response, 200, 'text/html; charset=utf-8', page.replace('{{token}}', token));
    if (url.pathname === '/client.js') return send(response, 200, 'text/javascript', client);
    const font = FONTS[url.pathname];
    if (font) return send(response, 200, 'font/woff2', await readFile(join(packageDir(font[0]), font[1])));
    if (url.pathname === '/state') return send(response, 200, 'application/json', JSON.stringify(state()));
    if (url.pathname === '/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      response.write(`data: ${JSON.stringify({ type: 'state', state: state() } satisfies PreviewEvent)}\n\n`);
      listeners.add(response);
      request.on('close', () => listeners.delete(response));
      return;
    }
    if (url.pathname === '/frame') {
      drawn = Date.now();
      const mine = ++asked;
      const frame = Math.max(0, Math.min(session.frames - 1, Math.round(Number(url.searchParams.get('f'))) || 0));
      return inTurn(async () => {
        // While scrubbing, requests pile up faster than frames can be drawn; the surplus is skipped.
        if (closed || broken || response.destroyed || asked - mine >= 4) return send(response, 503);
        try {
          send(response, 200, 'image/jpeg', await session.image(frame, 'image/jpeg', 0.9));
        } catch (error) {
          broken = findingsOf(error);
          publish();
          send(response, 500);
        }
      });
    }
    if (url.pathname === '/peaks') {
      const wanted = url.searchParams.get('src') ?? '';
      // Only files that the edit names, and only inside the project.
      const path = cutting?.edit.tracks.some((t) => t.clips.some((c) => c.src === wanted)) ? await contained(session.project, wanted) : null;
      if (!path) return send(response, 404);
      const known = heard.get(path) ?? peaks(path);
      heard.set(path, known);
      known.catch(() => heard.delete(path));
      return send(response, 200, 'application/octet-stream', await known);
    }
    if (url.pathname === '/sound') {
      // Mixed on a thread of its own, so frames go on meanwhile.
      const track = session.soundtrack();
      if (!track) return send(response, 404);
      return send(response, 200, 'audio/wav', await readFile((await track).file));
    }
    send(response, 404);
  };

  const server = createServer((request, response) => {
    const address = server.address();
    // Only requests that name this exact address are answered, so a web page elsewhere cannot use it. A link to the preview may stand anywhere.
    if (!address || typeof address === 'string' || request.headers.host !== `127.0.0.1:${address.port}` || (foreign(request) && request.headers['sec-fetch-dest'] !== 'document')) return void send(response, 403);
    answer(request, response).catch((error: Error) => { if (response.headersSent) response.destroy(); else send(response, 500, undefined, error.message); });
  });
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', done); })
    .catch(async (error: NodeJS.ErrnoException) => { watcher?.close(); await session.close(); throw error.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use; choose another with --port.`) : error; });
  checkSoon();

  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    async close() {
      closed = true;
      clearTimeout(edited);
      clearTimeout(checkTimer);
      watcher?.close();
      for (const response of listeners) response.end();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await Promise.allSettled([queue, checking]);
      await session.close();
    },
  };
}
