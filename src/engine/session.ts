// One open project: scene document, photographed planes and a compositor ready to draw any frame.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, createReadStream, createWriteStream, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Browser, CDPSession, Page } from 'puppeteer-core';
import { mixAudio, normalise } from '../audio/mix';
import { planeState, resolveDocument, sceneAt, ValidationError } from '../shared/timeline';
import type { Finding, LiveFrame, LiveShot, Measurement, PlaneDoc, RawDocument, SceneDoc, VideoDoc } from '../shared/types';
import type { Props } from '../index';
import type { PropsIssue } from '../stage/runtime';
import { glMode, launch, type GlMode } from './browser';
import { bundle, bundleWorld, BuildError } from './bundle';
import { FRAMEWORK_MODULES } from './paths';
import { cachedMesh } from './model';
import { atomicWrite } from './fsutil';
import { finalArgs, OutputError, planOutput, rawFormat, rawInput, segmentEncoder, type OutputPlan, type OutputRequest } from './output';
import { contained, inside, serve } from './server';

const run = promisify(execFile);
const ENGINE = 'kinelume-0.3';
/** Frames the browser encodes per call when nothing is live: short enough for prompt progress and cancelling. */
const STEP = 30;
/** BT.709, limited range, written into the H.264 stream itself (the browser's encoder is given exactly this). */
const H264_VUI = 'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1:video_full_range_flag=0';
/** Space around each scene on the stage page (matches PAD in stage/runtime). */
const PAD = 256;
/** Frames photographed together by one worker; short enough to keep the workers in step. */
const CHUNK = 12;
const MAX_FINDINGS = 500;

/** Hash of its parts, each length-prefixed so that part boundaries can never blur together. */
const hash = (...parts: (string | Buffer)[]) => {
  const h = createHash('sha256');
  for (const part of parts) {
    const data = typeof part === 'string' ? Buffer.from(part) : part;
    const size = Buffer.alloc(8);
    size.writeBigUInt64LE(BigInt(data.length));
    h.update(size).update(data);
  }
  return h.digest('hex').slice(0, 24);
};

function looksLikePng(file: string) {
  try {
    if (statSync(file).size < 67) return false;
    const fd = openSync(file, 'r');
    const head = Buffer.alloc(8);
    readSync(fd, head, 0, 8, 0);
    closeSync(fd);
    return head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  } catch {
    return false;
  }
}

const safeDecode = (text: string) => {
  try { return decodeURIComponent(text); } catch { return text; }
};

export class SessionError extends Error {
  /** `hint` says what to do next, for example "pass --force to render anyway". */
  constructor(readonly findings: Finding[], readonly hint?: string) {
    super(findings.filter((f) => f.level === 'error').map((f) => f.message).join('\n') || 'The video could not be opened.');
  }
}

export interface SessionOptions {
  /** 0.5 renders a half-size draft. */
  scale?: number;
  /** Sub-frames averaged per frame; 1 turns motion blur off. */
  motionBlur?: number;
  cache?: boolean;
  /** Browser tabs photographing live elements at once. Default 2: Chrome's screenshot pipeline is the limit, and more tabs only add memory. */
  workers?: number;
  /** `ffmpeg` encodes with FFmpeg's x264 instead of the browser's encoder: smaller files, more CPU. */
  encoder?: 'auto' | 'webcodecs' | 'ffmpeg';
  /** WebGL on the graphics card or on the CPU (SwiftShader); see `GlMode`. */
  gl?: GlMode;
  /** Folders outside the project that project code may import from. */
  allowPaths?: string[];
  /** Draw on a transparent background, for transparent formats (see `OutputRequest.transparent`). */
  transparent?: boolean;
  /** Props merged over the video's defaults (see `defineVideo`). Plain JSON values. */
  props?: Props;
  log?: (message: string) => void;
}

/** Bytes of raw frames the compositor page may have sent before they are freed (see `freeSent`). */
const SENT_LIMIT = 400e6;

const freshStats = () => ({ bakedPlanes: 0, cachedPlanes: 0, liveCaptures: 0, renderedSegments: 0, cachedSegments: 0, bakeSeconds: 0, workers: 1, waitSeconds: 0, textureSeconds: 0, encodeSeconds: 0 });

/** Props problems as findings; `element` is the path inside the props, such as "rows.2.name". */
export const propsFindings = (issues: PropsIssue[]): Finding[] => issues.map((issue) => ({
  level: 'error', code: 'invalid-props', element: issue.path || undefined, message: issue.message,
  fix: 'Change the props (--props, the batch row) or the defaults and schema in defineVideo.',
}));

/** Workers from the environment, kept to the range the engine supports. */
function defaultWorkers() {
  const fromEnv = Number(process.env.KINELUME_WORKERS);
  if (Number.isInteger(fromEnv) && fromEnv >= 1) return Math.min(8, fromEnv);
  return Math.max(1, Math.min(2, Math.floor(cpus().length / 4)));
}

type Live = PlaneDoc & { scene: number; texture: boolean };
interface FrameCaptures { frame: number; items: { plane: string; key: string }[] }
interface Sink {
  /** Encodes a frame; returns how many live planes the compositor drew for it. */
  frame(frame: number, items?: { plane: string; url: string }[], live?: LiveFrame): Promise<number>;
  finish(): Promise<void>;
  /** Stops encoding and removes what was written; safe to call after a failure. */
  abort(): Promise<void>;
}

/** FFmpeg's encoder list, read once per process. */
let encoderList: Promise<string> | null = null;
const ffmpegEncoders = () => (encoderList ??= run('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 30_000, windowsHide: true }).then((r) => r.stdout));

export interface RenderProgress {
  /** Frames finished so far; a scene taken from the cache counts all at once. */
  frames: number;
  total: number;
  /** The scene being rendered. */
  scene: string;
  cached: boolean;
}

export interface RenderOptions extends OutputRequest {
  /** Cancels the render; the promise then rejects with the signal's reason. */
  signal?: AbortSignal;
  onProgress?: (progress: RenderProgress) => void;
}

export interface RenderResult {
  /** The file written; for a PNG sequence, the printf pattern of its files. */
  output: string;
  plan: OutputPlan;
  frames: number;
}

const sessions = new Set<Session>();
let handlersInstalled = false;
function installSignalHandlers() {
  if (handlersInstalled) return;
  handlersInstalled = true;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      void Promise.allSettled([...sessions].map((s) => s.close())).then(() => process.exit(signal === 'SIGINT' ? 130 : 143));
    });
  }
}

export class Session {
  doc!: VideoDoc;
  findings: Finding[] = [];
  /** The browser's H.264 encoder: known after `resolveEncoder()` (render calls it); null means FFmpeg encodes. */
  encoder: 'hardware' | 'software' | null = null;
  private encoderProbe: Promise<Session['encoder']> = Promise.resolve(null);
  gpu = '';
  stats = freshStats();
  private sourceFindings: Finding[] = [];
  /** Milliseconds spent in each phase, in the order they ran; for `--timings` and for finding slow steps. */
  timings: Record<string, number> = {};
  private mark = performance.now();
  /** Records the time since the previous lap under `phase`. */
  private lap(phase: string) {
    const now = performance.now();
    this.timings[phase] = (this.timings[phase] ?? 0) + (now - this.mark);
    this.mark = now;
  }

  /** Draws with the GPU: compositing and encoding. */
  private browser!: Browser;
  /** Hosts the pages that are photographed, apart from the compositor so that the two do not queue behind each other. */
  private stageBrowser!: Browser;
  private stages: Page[] = [];
  private comp!: Page;
  private compHeap!: CDPSession;
  /**
   * How live planes reach the compositor: drawn there with Chrome's HTML-in-canvas, or photographed in stage tabs.
   * `KINELUME_LIVE=screenshot` forces photographs; `canvas` makes an unsupported browser an error instead of a fallback.
   */
  liveMode: 'canvas' | 'screenshot' = 'screenshot';
  private server!: Awaited<ReturnType<typeof serve>>;
  private live: Live[] = [];
  /** Per scene: everything its 3D is made of (meshes, models, worlds and the files those load). */
  private modelKeys: string[][] = [];
  private worldScripts = new Set<string>();
  private sceneKeys: string[] = [];
  private liveCounter = 0;
  private closing = false;
  /** FFmpeg processes this session started, killed on close. */
  private children = new Set<ChildProcess>();
  /** Temporary outputs that close() removes if a render is interrupted. */
  private scratch = new Set<string>();

  /** Whether frames are drawn on a transparent background. */
  get transparent() {
    return !!this.options.transparent;
  }

  private constructor(
    readonly entry: string,
    readonly project: string,
    readonly work: string,
    private runId: string,
    private options: Required<Omit<SessionOptions, 'props'>> & Pick<SessionOptions, 'props'>,
  ) {}

  /** Opens the project; throws `SessionError` (with every finding) if it cannot be used. */
  static async open(entryPath: string, options: SessionOptions = {}) {
    const entry = resolve(entryPath);
    if (!existsSync(entry)) throw new Error(`No such file: ${entry}`);
    const project = dirname(entry);
    const session = new Session(entry, project, join(project, '.kinelume'), `${process.pid}-${randomBytes(3).toString('hex')}`, {
      scale: 1, motionBlur: 1, cache: true, workers: defaultWorkers(), encoder: 'auto', gl: 'auto', allowPaths: [], transparent: false, props: undefined,
      log: () => {}, ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)),
    });
    installSignalHandlers();
    sessions.add(session);
    try {
      await session.init();
    } catch (error) {
      await session.close();
      if (error instanceof ValidationError || error instanceof BuildError) throw new SessionError([...session.findings, ...error.findings]);
      throw error;
    }
    return session;
  }

  /** Removes everything KineLume has stored for a project. */
  static async clean(entryPath: string) {
    await rm(join(dirname(resolve(entryPath)), '.kinelume'), { recursive: true, force: true });
  }

  /** Files that belong to this run alone, so that two renders of one project cannot overwrite each other. */
  private runDir(...parts: string[]) {
    return join(this.work, 'runs', this.runId, ...parts);
  }

  /** Photographs, meshes and finished segments, named by what is in them, shared between runs. */
  private shared(...parts: string[]) {
    return join(this.work, ...parts);
  }

  /** A folder inside the project's cache, for things made from the document alone. */
  cacheDir(name: string) {
    return this.shared('cache', name);
  }

  private note(finding: Finding) {
    if (this.findings.length < MAX_FINDINGS) this.findings.push(finding);
  }

  private async init() {
    const { log } = this.options;
    await mkdir(this.shared('cache', 'planes'), { recursive: true });
    await mkdir(this.shared('segments'), { recursive: true });
    await mkdir(this.runDir('build'), { recursive: true });
    void this.pruneOldRuns();

    log('Bundling');
    this.sourceFindings = await bundle(this.entry, this.runDir('build'), { allowPaths: this.options.allowPaths });
    this.lap('bundle');
    this.server = await serve({
      project: this.project, build: this.runDir('build'), cache: this.shared('cache'), segments: this.shared('segments'),
      modules: [join(this.project, 'node_modules'), ...FRAMEWORK_MODULES],
    });
    this.server.setProps(this.options.props);
    [this.browser, this.stageBrowser] = await Promise.all([
      launch({ gpu: true, gl: this.options.gl }),
      launch({ gpu: process.env.KINELUME_STAGE_GPU !== '0', gl: this.options.gl }),
    ]);
    this.lap('launch');
    await this.load();
  }

  /** Lays the video out, reads its document, photographs it and sets up the compositor: everything props change. */
  private async load() {
    const { log } = this.options;
    for (const finding of this.sourceFindings) this.note(finding);
    // The compositor page (three.js, WebGL) loads in its own browser while the stage lays the video out.
    const compositor = this.open(`${this.server.url}/comp.html`).then(async (page) => {
      await page.waitForFunction('typeof window.__setup === "function"', { timeout: 60_000 });
      return page;
    });
    compositor.catch(() => { /* awaited below; a failure there is reported once */ });

    this.stages.push(await this.openStage());
    const size = (await this.stages[0]!.evaluate('window.__kl.size')) as { width: number; height: number };
    await this.stages[0]!.setViewport({ width: size.width, height: size.height });
    this.lap('stage load');

    log('Reading the scene document');
    const raw = (await this.stages[0]!.evaluate('window.__kl.collect()')) as RawDocument;
    const { doc, findings } = resolveDocument(raw);
    this.doc = doc;
    for (const finding of findings) this.note(finding);
    this.lap('collect');
    // Asking the browser whether it can encode takes about a second; it runs while the scenes are baked.
    const even = (n: number) => Math.round((n * this.options.scale) / 2) * 2;
    const probe = this.options.encoder === 'ffmpeg'
      ? Promise.resolve(null)
      : compositor.then((page) => page.evaluate((w, h, fps) => (window as any).__probeEncoder(w, h, fps, null), even(doc.width), even(doc.height), doc.fps) as Promise<Session['encoder']>);
    probe.catch(() => { /* awaited in resolveEncoder */ });

    await this.buildModels();
    this.lap('models');
    await this.bake();
    this.lap('bake');

    this.comp = await compositor;
    this.compHeap = await this.comp.createCDPSession();
    this.lap('compositor load');
    await this.comp.evaluate(
      (doc, options) => (window as any).__setup(doc, options),
      this.doc as any,
      { scale: this.options.scale, motionBlur: this.options.motionBlur, token: this.server.token, transparent: this.options.transparent },
    );
    await this.gpuCheck();
    for (const url of this.worldScripts) await this.comp.addScriptTag({ url });
    const planes = this.doc.scenes.flatMap((s) => s.layers.flatMap((l) => (l.kind === 'html' ? l.planes : [])));
    await this.setTextures(planes.filter((p) => p.capture.key).map((p) => ({ plane: p.id, url: `/cache/planes/${p.capture.key}.png` })));
    // 3D screens need their texture before the 3D scene is built.
    for (const sceneIndex of new Set(this.live.filter((p) => p.texture).map((p) => p.scene))) {
      await this.useCaptures((await this.captureShots(this.stages[0]!, -1, [[sceneIndex, 0]], new Set(), true)).items);
    }
    this.lap('textures');
    const loaded = (await this.comp.evaluate('window.__comp.prepare()').catch((error: Error) => {
      const message = error.message.split('\n')[0]!;
      throw new SessionError([...this.findings, { level: 'error', code: 'world', message, fix: 'Check the world file and the paths it loads.' }]);
    })) as string[][];
    loaded.forEach((files, i) => this.modelKeys[i]!.push(...files.map((file) => this.fileKey(file))));
    await this.gpuCheck();
    this.lap('3d setup');
    this.liveMode = 'screenshot';
    const wanted = process.env.KINELUME_LIVE ?? 'auto';
    if (this.live.length && wanted !== 'screenshot') {
      const why = (await this.comp.evaluate(
        (pad, planes) => (window as any).__comp.openLive(pad, planes), PAD, this.live.map((p) => ({ id: p.id, rect: p.rect })),
      ).catch((error: Error) => error.message.split('\n')[0]!)) as string;
      if (!why) this.liveMode = 'canvas';
      else if (wanted === 'canvas') throw new Error(`KINELUME_LIVE=canvas, but live elements cannot be drawn in the canvas: ${why}.`);
      else this.options.log(`Live elements are photographed: ${why}.`);
      this.lap('live page');
    }
    // Only rendering needs the answer (see resolveEncoder), so stills and checks never wait for it.
    this.encoderProbe = probe;
    this.gpu = (await this.comp.evaluate('window.__comp.gpu')) as string;
  }

  /**
   * Shows the same video with other props, keeping the bundle, the browsers and every cache: what a batch does for
   * each row. Scenes whose pixels do not depend on the props are taken from the cache. Throws SessionError (with
   * `invalid-props` findings) when the props are rejected; the session must then be closed.
   */
  async reload(props?: Props) {
    this.options.props = props;
    this.server.setProps(props);
    const pages = [...this.stages, this.comp];
    this.stages = [];
    await Promise.allSettled(pages.filter(Boolean).map((page) => page.browserContext().close()));
    this.live = [];
    this.sceneKeys = [];
    this.worldScripts.clear();
    this.modelKeys = [];
    this.findings = [];
    this.encoder = null;
    this.stats = freshStats();
    this.timings = {};
    this.mark = performance.now();
    try {
      await this.load();
    } catch (error) {
      if (error instanceof ValidationError) throw new SessionError([...this.findings, ...error.findings]);
      throw error;
    }
  }

  /** The props the video was opened (or last reloaded) with; undefined means its defaults. */
  get props(): Props | undefined {
    return this.options.props;
  }

  /** Whether the browser will encode (and how); waits for the probe started when the session opened. */
  async resolveEncoder(): Promise<Session['encoder']> {
    const support = this.options.encoder === 'ffmpeg' ? null : await this.encoderProbe.catch(() => null);
    if (this.options.encoder === 'webcodecs' && !support) throw new Error('This browser cannot encode H.264. Use --encoder ffmpeg.');
    this.encoder = support;
    return support;
  }

  /** Removes scratch folders left by runs that were stopped long ago. */
  private async pruneOldRuns() {
    try {
      const base = this.shared('runs');
      for (const name of await readdir(base)) {
        if (name === this.runId) continue;
        const age = Date.now() - (await stat(join(base, name))).mtimeMs;
        if (age > 24 * 3600 * 1000) await rm(join(base, name), { recursive: true, force: true });
      }
    } catch { /* nothing to prune */ }
  }

  /** A page that may only talk to this machine, so renders cannot depend on the network. */
  private async open(url: string, browser: Browser = this.browser) {
    const origin = new URL(this.server.url).origin;
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width: 1920, height: 1080 });
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const target = request.url();
      let allowed = target.startsWith('data:') || target.startsWith('blob:') || target === 'about:blank';
      if (!allowed) {
        try { allowed = new URL(target).origin === origin; } catch { allowed = false; }
      }
      if (allowed) request.continue().catch(() => {});
      else {
        this.note({ level: 'error', code: 'network', message: `Blocked a network request to ${target.slice(0, 120)}`, fix: 'Put the file in the project folder.' });
        request.abort().catch(() => {});
      }
    });
    page.on('pageerror', (error) => this.note({ level: 'error', code: 'script', message: String((error as Error).message ?? error) }));
    page.on('console', (message) => {
      if (message.type() !== 'error' && message.type() !== 'warn') return;
      const text = message.text();
      // The content policy refuses WebSocket and EventSource connections, which request interception cannot see.
      const refused = text.includes('Content Security Policy') ? /'([^']+)'/.exec(text) : null;
      if (refused) this.note({ level: 'error', code: 'network', message: `Blocked a network request to ${refused[1]!.slice(0, 120)}`, fix: 'Put the file in the project folder; renders never use the network.' });
      else this.options.log(`browser: ${text}`);
    });
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
    return page;
  }

  private async openStage() {
    const page = await this.open(`${this.server.url}/stage.html`, this.stageBrowser);
    await page.waitForFunction('window.__klReady || window.__klError', { timeout: 120_000 });
    const failure = await page.evaluate('window.__klError');
    if (failure) {
      const issues = (await page.evaluate('window.__klPropsIssues').catch(() => null)) as PropsIssue[] | null;
      await page.browserContext().close().catch(() => {});
      throw new SessionError([...this.findings, ...(issues?.length ? propsFindings(issues) : [{ level: 'error' as const, code: 'script', message: `The video failed to load:\n${failure}` }])]);
    }
    return page;
  }

  /** Makes sure `count` stage tabs exist; each one reads the document too, so its elements are known to it. */
  private async workersFor(count: number) {
    const missing = Math.max(0, count - this.stages.length);
    if (missing) {
      const size = (await this.stages[0]!.evaluate('window.__kl.size')) as { width: number; height: number };
      const extra = await Promise.all(Array.from({ length: missing }, async () => {
        const page = await this.openStage();
        await page.setViewport({ width: size.width, height: size.height });
        await page.evaluate('window.__kl.collect()');
        return page;
      }));
      this.stages.push(...extra);
    }
    return this.stages.slice(0, count);
  }

  /**
   * Frees the frames and video the compositor page has already sent. Chrome stores a sent Blob until the page's garbage
   * collector runs, which a page with a small heap rarely does; after about 2 GB every further send fails.
   */
  private async freeSent() {
    await this.compHeap.send('HeapProfiler.collectGarbage');
  }

  private async gpuCheck() {
    const errors = (await this.comp.evaluate('window.__comp.errors()')) as string[];
    if (errors.length) throw new SessionError([...this.findings, ...errors.map((message): Finding => ({ level: 'error', code: 'gpu', message }))]);
  }

  private async buildModels() {
    let failed = false;
    const fail = (code: string, scene: string, message: string) => {
      this.note({ level: 'error', code, scene, message });
      failed = true;
    };
    const worlds = new Map<string, string>();
    for (const scene of this.doc.scenes) {
      const keys: string[] = [];
      this.modelKeys.push(keys);
      for (const layer of scene.layers) {
        if (layer.kind !== '3d') continue;
        const objects = [...layer.spec.objects];
        for (const object of objects) {
          if (object.type === 'group') objects.push(...object.children);
          else if (object.type === 'gltf') {
            const file = await contained(this.project, object.src.replace(/^\.?[\\/]/, ''));
            if (!file || !existsSync(file)) fail('missing-asset', scene.id, `3D model not found: ${object.src}`);
            else keys.push(this.modelHash(file));
          } else if (object.type === 'world') {
            let key = worlds.get(object.src);
            if (key === undefined) {
              key = await this.addWorld(object.src, scene.id, fail);
              worlds.set(object.src, key);
            }
            keys.push(key);
          } else if (object.geo.op !== 'plane') {
            try {
              const mesh = await cachedMesh(object.geo, this.shared('cache'));
              object.mesh = mesh.key;
              keys.push(mesh.key);
              if (mesh.triangles > 300_000) {
                this.note({ level: 'warning', code: 'heavy-model', scene: scene.id, message: `A ${object.geo.op} has ${mesh.triangles} triangles.` });
              }
            } catch (error) {
              fail('model', scene.id, (error as Error).message);
            }
          }
        }
      }
    }
    // A model that cannot be built means there is nothing to draw; other problems are left to `check` to report together.
    if (failed) throw new SessionError(this.findings);
  }

  /** Bundles a world for the compositor page; returns a key for its code. */
  private async addWorld(src: string, scene: string, fail: (code: string, scene: string, message: string) => void): Promise<string> {
    const file = await contained(this.project, src);
    if (!file || !existsSync(file)) {
      fail('missing-asset', scene, `World not found: ${src}`);
      return '';
    }
    const { code, findings } = await bundleWorld(this.project, src, file, { allowPaths: this.options.allowPaths });
    for (const finding of findings) this.note({ ...finding, scene });
    const key = hash(code);
    await writeFile(this.runDir('build', `world-${key}.js`), code);
    this.worldScripts.add(`/build/world-${key}.js`);
    return key;
  }

  /** A key for a project file a world loaded, by its path and contents. */
  private fileKey(path: string) {
    const file = inside(this.project, path.replace(/^\/?project\//, '').replace(/^\.?\//, ''));
    return file && existsSync(file) ? `${path}:${this.modelHash(file)}` : path;
  }

  /** A glTF file and the buffers and images it points at, so editing any of them invalidates the cache. */
  private modelHash(file: string): string {
    const parts: (string | Buffer)[] = [readFileSync(file)];
    if (file.toLowerCase().endsWith('.gltf')) {
      try {
        const json = JSON.parse(readFileSync(file, 'utf8')) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
        for (const { uri } of [...(json.buffers ?? []), ...(json.images ?? [])]) {
          if (!uri || uri.startsWith('data:')) continue;
          // Linked files may sit in sibling folders (../textures); anything outside the project is ignored.
          const linked = inside(this.project, relative(this.project, resolve(dirname(file), safeDecode(uri))));
          if (linked && existsSync(linked)) parts.push(readFileSync(linked));
        }
      } catch { /* an unreadable glTF is reported when it is loaded */ }
    }
    return hash(...parts);
  }

  /** Hashes of project files a piece of markup refers to, so edited images are photographed again. */
  private assetHashes(markup: string) {
    const names = new Set([...markup.matchAll(/\/project\/([^"'()\s?#<>]+)/g)].map((m) => safeDecode(m[1]!)));
    return [...names].sort().map((name) => {
      const file = inside(this.project, name);
      return file && existsSync(file) ? `${name}:${hash(readFileSync(file))}` : name;
    }).join('\n');
  }

  /** Photographs one plane. With `release`, the page is put back afterwards; live capture leaves that to its next step. */
  private async photograph(page: Page, plane: PlaneDoc, release: boolean, knockOut = false): Promise<Buffer> {
    try {
      await page.evaluate((id, hideText) => (window as any).__kl.isolate(id, hideText), plane.id, knockOut);
      const [x, y, width, height] = plane.rect;
      const png = await page.screenshot({
        type: 'png', omitBackground: true, captureBeyondViewport: true, optimizeForSpeed: true,
        clip: { x: PAD + x, y: PAD + y, width, height, scale: this.captureScale(plane) },
      });
      return Buffer.from(png);
    } finally {
      if (release) await page.evaluate(() => (window as any).__kl.restore()).catch(() => {});
    }
  }

  private async bake() {
    const started = performance.now();
    const stage = this.stages[0]!;
    for (let i = 0; i < this.doc.scenes.length; i++) {
      const scene = this.doc.scenes[i]!;
      const markup = (await stage.evaluate((index) => (window as any).__kl.fingerprint(index), i)) as string;
      const sceneKey = hash(ENGINE, markup, this.assetHashes(markup));
      this.sceneKeys.push(sceneKey);
      for (const layer of scene.layers) {
        if (layer.kind !== 'html') continue;
        for (const plane of layer.planes) {
          if (plane.live) {
            this.live.push(Object.assign(plane, { scene: i, texture: layer.texture }));
            continue;
          }
          const key = hash(sceneKey, plane.id, JSON.stringify(plane.rect), String(plane.capture.scale), String(this.options.scale));
          const file = this.shared('cache', 'planes', `${key}.png`);
          if (this.options.cache && looksLikePng(file)) this.stats.cachedPlanes++;
          else {
            await stage.evaluate((index) => (window as any).__kl.seek(index, 0), i);
            await atomicWrite(file, await this.photograph(stage, plane, true));
            this.stats.bakedPlanes++;
          }
          plane.capture.key = key;
        }
      }
    }
    this.stats.bakeSeconds = (performance.now() - started) / 1000;
    this.options.log(`Photographed ${this.stats.bakedPlanes} planes (${this.stats.cachedPlanes} from cache), ${this.live.length} live`);
  }

  private async setTextures(list: { plane: string; url: string }[]) {
    if (!list.length) return;
    await this.comp.evaluate(
      (items) => Promise.all(items.map((i) => (window as any).__comp.setTexture(i.plane, i.url))).then(() => undefined),
      list,
    );
  }

  /** Gives the compositor freshly photographed live planes, then frees them. */
  private async useCaptures(items: FrameCaptures['items']) {
    await this.setTextures(items.map((i) => ({ plane: i.plane, url: `/live/${i.key}` })));
    for (const item of items) this.server.releaseLive(item.key);
  }

  /** The scale a plane is photographed or drawn at: sharper when the camera enlarges it, smaller for drafts. */
  private captureScale(plane: PlaneDoc) {
    return plane.capture.scale * Math.min(1, this.options.scale * 1.5);
  }

  /** What the compositor draws of the live planes at a frame (see `LiveShot`). */
  private liveShots(frame: number): LiveShot[] {
    return this.onScreen(frame).map(([index, local]) => ({
      scene: index,
      t: local,
      planes: this.live.filter((p) => p.scene === index && (p.texture || planeState(p, local))).map((p) => ({ id: p.id, rect: p.rect, scale: this.captureScale(p) })),
    })).filter((shot) => shot.planes.length);
  }

  /** Scenes on screen at a frame: the current one, and the previous one during a transition. */
  private onScreen(frame: number): [index: number, local: number][] {
    const t = frame / this.doc.fps;
    const i = sceneAt(this.doc, t);
    const scene = this.doc.scenes[i]!;
    const local = t - scene.start;
    const out: [number, number][] = [[i, local]];
    if (i > 0 && scene.transition && local < scene.transition.duration) {
      out.push([i - 1, this.doc.scenes[i - 1]!.duration + local]);
    }
    return out;
  }

  /** Photographs what has to be (re)photographed for one frame's worth of scenes, in one tab. */
  private async captureShots(
    page: Page, frame: number, shots: [index: number, local: number][], have: Set<string>, onlyTextures: boolean,
  ): Promise<FrameCaptures> {
    const items: FrameCaptures['items'] = [];
    for (const [index, local] of shots) {
      const planes = this.live.filter((p) => p.scene === index && (onlyTextures ? p.texture : p.texture || planeState(p, local)));
      if (!planes.length) continue;
      const changed = (await page.evaluate(
        (i, t, ids) => (window as any).__kl.prepare(i, t, ids), index, local, planes.map((p) => p.id),
      )) as string[];
      for (const plane of planes) {
        if (have.has(plane.id) && !changed.includes(plane.id)) continue;
        const key = String(this.liveCounter++);
        this.server.putLive(key, await this.photograph(page, plane, false));
        items.push({ plane: plane.id, key });
        have.add(plane.id);
        this.stats.liveCaptures++;
      }
    }
    return { frame, items };
  }

  /**
   * Photographs the live planes of frames [from, to) in one tab. Within the run only planes that
   * changed are photographed again, and the first frame photographs everything on screen.
   */
  private async captureChunk(page: Page, from: number, to: number): Promise<FrameCaptures[]> {
    const have = new Set<string>();
    const out: FrameCaptures[] = [];
    for (let f = from; f < to; f++) out.push(await this.captureShots(page, f, this.onScreen(f), have, false));
    return out;
  }

  get frames() {
    return Math.round(this.doc.duration * this.doc.fps);
  }

  /** Draws a frame into the compositor's canvas (not encoded). */
  async draw(frame: number, hide: string[] = []) {
    if (this.live.length && this.liveMode === 'canvas') {
      this.stats.liveCaptures += (await this.comp.evaluate((shots) => (window as any).__comp.drawLive(shots, true), this.liveShots(frame) as any)) as number;
    } else if (this.live.length) {
      const [captured] = await this.captureChunk(this.stages[0]!, frame, frame + 1);
      await this.useCaptures(captured!.items);
    }
    await this.comp.evaluate((f, h) => (window as any).__comp.renderFrame(f, h), frame, hide);
    await this.gpuCheck();
  }

  /**
   * Draws a frame with one element's text made invisible but its own background kept, so that what
   * is measured behind the text is what a viewer sees behind it (a button's fill, a card's gradient).
   */
  async drawWithoutText(frame: number, sceneIndex: number, plane: PlaneDoc) {
    await this.draw(frame);
    const stage = this.stages[0]!;
    const local = frame / this.doc.fps - this.doc.scenes[sceneIndex]!.start;
    await stage.evaluate((i, t) => (window as any).__kl.seek(i, t), sceneIndex, local);
    const key = String(this.liveCounter++);
    this.server.putLive(key, await this.photograph(stage, plane, true, true));
    await this.setTextures([{ plane: plane.id, url: `/live/${key}` }]);
    this.server.releaseLive(key);
    await this.comp.evaluate((f) => (window as any).__comp.renderFrame(f, []), frame);
    // Put the real photograph back; a live plane is photographed again on the next draw anyway.
    if (plane.capture.key) await this.setTextures([{ plane: plane.id, url: `/cache/planes/${plane.capture.key}.png` }]);
  }

  /** An element's text as laid out at a frame; live elements change their layout over time. */
  textAt(frame: number, sceneIndex: number, plane: PlaneDoc) {
    const local = frame / this.doc.fps - this.doc.scenes[sceneIndex]!.start;
    return this.stages[0]!.evaluate((id, i, t) => (window as any).__kl.textAt(id, i, t), plane.id, sceneIndex, local) as Promise<PlaneDoc['text']>;
  }

  async png(frame: number): Promise<Buffer> {
    await this.draw(frame);
    const url = (await this.comp.evaluate('window.__comp.png()')) as string;
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  }

  measure(rect: [number, number, number, number] | null): Promise<Measurement> {
    return this.comp.evaluate((r) => (window as any).__comp.measure(r), rect) as Promise<Measurement>;
  }

  private segmentKey(index: number, from: number, to: number, plan: OutputPlan) {
    const scene: SceneDoc = this.doc.scenes[index]!;
    const before = scene.transition ? this.doc.scenes[index - 1] : undefined;
    // Live content depends on project code, not just on the markup at time zero.
    const usesLive = this.live.some((p) => p.scene === index || (before && p.scene === index - 1));
    return hash(
      ENGINE,
      JSON.stringify([scene, before ?? null, this.doc.theme, this.doc.width, this.doc.height, this.doc.fps, from, to]),
      this.sceneKeys[index]!, before ? this.sceneKeys[index - 1]! : '',
      // SwiftShader rounds differently from a graphics card, so the two never share scenes.
      this.modelKeys[index]!.join(), before ? this.modelKeys[index - 1]!.join() : '', String(this.options.scale), String(this.options.motionBlur), String(this.encoder ?? 'ffmpeg'), plan.key, glMode(this.options.gl),
      readFileSync(this.runDir('build', 'compositor.js')),
      usesLive ? readFileSync(this.runDir('build', 'stage.js')) : '',
      usesLive ? readFileSync(this.runDir('build', 'prelude.js')) : '',
      // Live elements run project code, which may read the props; everything else is covered by the markup.
      usesLive ? JSON.stringify(this.options.props ?? null) : '',
    );
  }

  private segmentFile(key: string, plan: OutputPlan) {
    return this.shared('segments', `${key}.${plan.segment === 'annexb' ? 'h264' : 'mkv'}`);
  }

  /** A finished segment is its video file plus a sidecar that records its size; either alone is not trusted. */
  private async cachedSegment(key: string, plan: OutputPlan): Promise<boolean> {
    if (!this.options.cache) return false;
    try {
      const meta = JSON.parse(await readFile(this.shared('segments', `${key}.json`), 'utf8')) as { bytes: number };
      return (await stat(this.segmentFile(key, plan))).size === meta.bytes && meta.bytes > 0;
    } catch {
      return false;
    }
  }

  /** Where a segment's frames go: the browser's encoder, or FFmpeg. Both finish by renaming into place. */
  private async openSink(key: string, frames: number, plan: OutputPlan): Promise<Sink> {
    const finalFile = this.segmentFile(key, plan);
    const meta = this.shared('segments', `${key}.json`);
    const finalise = async () => {
      await atomicWrite(meta, JSON.stringify({ bytes: statSync(finalFile).size, frames, plan: plan.key }));
    };

    if (plan.path === 'webcodecs') {
      // The server writes the stream to a per-run partial file and renames it when the last part arrives.
      const partial = `${finalFile}.${this.server.token.slice(0, 10)}.part`;
      await this.comp.evaluate((mode, name, bitrate) => (window as any).__comp.startSegment(mode, name, bitrate), this.encoder, key, plan.bitrate);
      return {
        frame: (f, items = [], live) => this.comp.evaluate((list, frame, shots) => (window as any).__comp.encodeWith(list, frame, shots), items, f, live) as Promise<number>,
        finish: async () => { await this.comp.evaluate('window.__comp.finishSegment()'); await this.freeSent(); await finalise(); },
        abort: async () => {
          await this.comp.evaluate('window.__comp.abortSegment && window.__comp.abortSegment()').catch(() => {});
          await rm(partial, { force: true });
        },
      };
    }

    const size = (await this.comp.evaluate('[window.__comp.width, window.__comp.height]')) as [number, number];
    const format = rawFormat(plan, size[0], size[1]);
    const { args } = segmentEncoder(plan, await ffmpegEncoders(), this.doc.fps, format);
    const frameBytes = size[0] * size[1] * (format === 'i420' ? 1.5 : 4);
    const partial = `${finalFile}.${this.runId}.part`;
    const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', ...rawInput(format, size[0], size[1], this.doc.fps),
      ...args, '-f', 'matroska', partial], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    this.children.add(ffmpeg);
    let failure: Error | null = null;
    let sent = 0;
    let stderr = '';
    ffmpeg.stderr.on('data', (d: Buffer) => { stderr = (stderr + d).slice(-800); });
    ffmpeg.on('error', (error) => { failure = error; });
    ffmpeg.stdin.on('error', (error) => { failure ??= error; });
    const closed = new Promise<number | null>((done) => ffmpeg.on('close', (code) => { this.children.delete(ffmpeg); done(code); }));
    this.server.onRaw(async (_, data) => {
      if (failure) throw failure;
      if (ffmpeg.stdin.write(data)) return;
      // Wait for room, or for FFmpeg to go away (a cancelled render): a frame on its way must never wait forever.
      await new Promise<void>((resume) => {
        const go = () => { ffmpeg.stdin.off('drain', go).off('close', go); resume(); };
        ffmpeg.stdin.on('drain', go).on('close', go);
      });
      if (failure || ffmpeg.stdin.destroyed) throw failure ?? new Error('FFmpeg stopped');
    });
    return {
      frame: async (f, items = [], live) => {
        if (failure) throw new Error(`FFmpeg stopped: ${(failure as Error).message} ${stderr.trim()}`.trim());
        const drawn = (await this.comp.evaluate((name, frame, list, shots, raw) => (window as any).__comp.sendRaw(name, frame, list, shots, raw), key, f, items, live, format)) as number;
        sent += frameBytes;
        if (sent > SENT_LIMIT) {
          sent = 0;
          await this.freeSent();
        }
        return drawn;
      },
      finish: async () => {
        await this.comp.evaluate('window.__comp.flushRaw()');
        await this.freeSent();
        ffmpeg.stdin.end();
        const code = await closed;
        this.server.onRaw(null);
        if (failure || code !== 0) {
          await rm(partial, { force: true });
          throw new Error(`FFmpeg could not encode the video: ${(failure as Error | null)?.message ?? stderr.trim()}`);
        }
        await rename(partial, finalFile);
        await finalise();
      },
      abort: async () => {
        this.server.onRaw(null);
        ffmpeg.stdin.destroy();
        ffmpeg.kill();
        await closed;
        await this.comp.evaluate('window.__comp.flushRaw()').catch(() => {}); // the frame that was on its way
        await rm(partial, { force: true });
      },
    };
  }

  private async encodeSegment(key: string, from: number, to: number, live: boolean, plan: OutputPlan, done: (frames: number) => void, signal?: AbortSignal) {
    const sink = await this.openSink(key, to - from, plan);
    try {
      if (!live) {
        if (plan.path === 'webcodecs') {
          // In steps, so that no browser call outlasts the protocol timeout and progress and cancelling stay prompt.
          for (let f = from; f < to; f += STEP) {
            signal?.throwIfAborted();
            const end = Math.min(to, f + STEP);
            await this.comp.evaluate((a, b) => (window as any).__comp.encodeRange(a, b), f, end);
            done(end - f);
          }
        } else {
          for (let f = from; f < to; f++) {
            signal?.throwIfAborted();
            await sink.frame(f);
            done(1);
          }
        }
      } else if (this.liveMode === 'canvas') {
        // The compositor draws live planes itself: no screenshots, no stage tabs.
        this.stats.workers = 0;
        for (let f = from; f < to; f++) {
          signal?.throwIfAborted();
          const mark = performance.now();
          this.stats.liveCaptures += await sink.frame(f, [], { shots: this.liveShots(f), fresh: f === from });
          this.stats.encodeSeconds += (performance.now() - mark) / 1000;
          done(1);
        }
      } else {
        const tabs = await this.workersFor(Math.min(this.options.workers, Math.ceil((to - from) / CHUNK)));
        this.stats.workers = tabs.length;
        const chunks: [number, number][] = [];
        for (let f = from; f < to; f += CHUNK) chunks.push([f, Math.min(to, f + CHUNK)]);
        const running = new Map<number, Promise<FrameCaptures[]>>();
        const start = (i: number) => running.set(i, this.captureChunk(tabs[i % tabs.length]!, chunks[i]![0], chunks[i]![1]));
        try {
          for (let i = 0; i < Math.min(tabs.length, chunks.length); i++) start(i);
          for (let i = 0; i < chunks.length; i++) {
            signal?.throwIfAborted();
            let mark = performance.now();
            const captured = await running.get(i)!;
            this.stats.waitSeconds += (performance.now() - mark) / 1000;
            running.delete(i);
            // That tab is free again, so it can begin the chunk one window ahead.
            if (i + tabs.length < chunks.length) start(i + tabs.length);
            // Start decoding every photograph of the chunk now; the frames below then find them ready.
            const urls = captured.flatMap(({ items }) => items.map((item) => `/live/${item.key}`));
            if (urls.length) await this.comp.evaluate((list) => (window as any).__comp.prefetch(list), urls);
            for (const { frame, items } of captured) {
              mark = performance.now();
              await sink.frame(frame, items.map((item) => ({ plane: item.plane, url: `/live/${item.key}` })));
              for (const item of items) this.server.releaseLive(item.key);
              this.stats.encodeSeconds += (performance.now() - mark) / 1000;
              done(1);
            }
          }
        } finally {
          await Promise.allSettled([...running.values()]);
        }
      }
      await this.gpuCheck();
      await sink.finish();
    } catch (error) {
      await sink.abort();
      throw error;
    }
  }

  /**
   * Renders the video to `out`. The format follows the file extension unless `format` says otherwise (mp4, mov, webm,
   * mkv, gif, or png for an image sequence); see `OutputRequest` for codec, quality and transparency. Scenes whose
   * content has not changed come from the cache. `signal` cancels: the encoders stop, partial files are removed and
   * the promise rejects with the signal's reason; an earlier file at `out` is never damaged.
   */
  async render(out: string, options: RenderOptions = {}): Promise<RenderResult> {
    const { signal, onProgress } = options;
    signal?.throwIfAborted();
    this.lap('before render'); // the caller's own work since the session opened: `render` draws frames for its checks
    await this.resolveEncoder();
    this.lap('encoder probe');
    const target = resolve(out);
    let plan = planOutput(target, { ...options, encoder: options.encoder ?? this.options.encoder });
    // The browser said it cannot encode H.264 (checked when the session opened): FFmpeg does it instead.
    if (plan.path === 'webcodecs' && !this.encoder) plan = planOutput(target, { ...options, encoder: 'ffmpeg' });
    if (plan.transparent !== this.transparent) {
      throw new OutputError(plan.transparent
        ? 'A transparent video needs a session opened with { transparent: true } (the command line does this for --transparent).'
        : 'This session draws with transparency; open one without it for an opaque video, or ask for a format that keeps alpha.');
    }
    // Fail before rendering anything if this FFmpeg cannot make the format.
    if (plan.path === 'ffmpeg') segmentEncoder(plan, await ffmpegEncoders(), this.doc.fps);

    const { fps, scenes } = this.doc;
    const total = this.frames;
    let finished = 0;
    const report = (scene: string, cached: boolean) => (frames: number) => {
      finished += frames;
      onProgress?.({ frames: finished, total, scene, cached });
    };
    this.lap('render setup');
    const keys: string[] = [];
    for (let i = 0; i < scenes.length; i++) {
      signal?.throwIfAborted();
      const scene = scenes[i]!;
      const from = Math.round(scene.start * fps);
      const to = Math.round((scene.start + scene.duration) * fps);
      const key = this.segmentKey(i, from, to, plan);
      if (await this.cachedSegment(key, plan)) {
        this.stats.cachedSegments++;
        this.options.log(`Scene "${scene.id}": cached`);
        report(scene.id, true)(to - from);
      } else {
        const live = this.live.some((p) => p.scene === i || (scene.transition && p.scene === i - 1));
        const started = performance.now();
        await this.encodeSegment(key, from, to, !!live, plan, report(scene.id, false), signal);
        this.stats.renderedSegments++;
        const seconds = (performance.now() - started) / 1000;
        this.options.log(`Scene "${scene.id}": ${to - from} frames in ${seconds.toFixed(1)}s (${((to - from) / seconds).toFixed(0)} fps${live ? `, live, ${this.liveMode === 'canvas' ? 'drawn in the canvas' : `${this.stats.workers} tabs`}` : ''})`);
      }
      keys.push(key);
    }
    this.lap('encode');

    // Join the scenes: raw H.264 by appending bytes (streamed, so no video has to fit in memory), Matroska with FFmpeg's concat list.
    const inputs: string[] = [];
    if (plan.segment === 'annexb') {
      const video = this.runDir('video.h264');
      const joined = createWriteStream(video);
      for (const key of keys) {
        await new Promise<void>((done, fail) => {
          const input = createReadStream(this.segmentFile(key, plan));
          input.on('error', fail).on('end', done);
          input.pipe(joined, { end: false });
        });
      }
      await new Promise<void>((done, fail) => { joined.on('error', fail).end(done); });
      inputs.push('-r', String(fps), '-f', 'h264', '-i', video);
    } else {
      const list = this.runDir('segments.txt');
      await writeFile(list, keys.map((key) => `file '${this.segmentFile(key, plan).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
      inputs.push('-f', 'concat', '-safe', '0', '-i', list);
    }
    this.lap('join');

    let hasAudio = false;
    if (this.doc.audio.length && plan.audio) {
      signal?.throwIfAborted();
      const wav = this.runDir('mix.wav');
      const { peak } = await mixAudio(this.doc, this.project, wav, this.shared('cache', 'audio'));
      let track = wav;
      if (peak > 0.002) {
        track = this.runDir('mix-loud.wav');
        try { await normalise(wav, track); } catch (error) { this.options.log(`Loudness matching skipped: ${(error as Error).message}`); track = wav; }
      }
      inputs.push('-i', track);
      hasAudio = true;
      this.lap('audio');
    }

    await mkdir(dirname(plan.target), { recursive: true });
    // Written beside the target and moved into place, so a failed or stopped render never damages an earlier result.
    const sequence = plan.format === 'png';
    const scratch = sequence ? join(dirname(plan.target), `.kinelume-${this.runId}`) : `${plan.target}.${this.runId}.tmp`;
    this.scratch.add(scratch);
    if (sequence) await mkdir(scratch, { recursive: true });
    const written = sequence ? join(scratch, basename(plan.target)) : scratch;
    const vui = plan.segment === 'annexb' ? ['-bsf:v', H264_VUI] : [];
    try {
      await run('ffmpeg', ['-v', 'error', '-y', ...inputs, ...vui, ...finalArgs(plan, hasAudio, written)], {
        timeout: Math.max(30 * 60_000, total * 250), maxBuffer: 1 << 24, signal, windowsHide: true,
      });
      if (sequence) {
        const files = (await readdir(scratch)).sort();
        for (const file of files) await rename(join(scratch, file), join(dirname(plan.target), file));
        await removeStaleFrames(plan.target, files.length);
      } else await rename(scratch, plan.target);
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      throw new Error(`FFmpeg could not write the video: ${String((error as Error).message).split('\n').slice(-3).join(' ').slice(0, 300)}`);
    } finally {
      await rm(scratch, { recursive: true, force: true });
      this.scratch.delete(scratch);
    }
    this.lap('mux');
    return { output: plan.target, plan, frames: total };
  }

  async close() {
    if (this.closing) return;
    this.closing = true;
    sessions.delete(this);
    for (const child of this.children) child.kill();
    await Promise.allSettled([this.browser?.close(), this.stageBrowser?.close(), this.server?.close()]);
    await Promise.allSettled([...this.scratch].map((path) => rm(path, { recursive: true, force: true })));
    await rm(this.runDir(), { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Checks many sets of props against a video's defaults and schema with one browser, before anything is rendered:
 * a batch reports every bad row at once. Returns one list of findings per set (empty when it is valid).
 */
export async function validateProps(entryPath: string, sets: unknown[], options: Pick<SessionOptions, 'allowPaths' | 'gl'> = {}): Promise<Finding[][]> {
  const entry = resolve(entryPath);
  const work = await mkdtemp(join(tmpdir(), 'kinelume-validate-'));
  let server: Awaited<ReturnType<typeof serve>> | null = null;
  let browser: Browser | null = null;
  try {
    await bundle(entry, work, { allowPaths: options.allowPaths });
    server = await serve({ project: dirname(entry), build: work, cache: work, segments: work, modules: [join(dirname(entry), 'node_modules'), ...FRAMEWORK_MODULES] });
    browser = await launch({ gpu: false, gl: options.gl });
    const page = await (await browser.createBrowserContext()).newPage();
    await page.goto(`${server.url}/stage.html`, { waitUntil: 'load', timeout: 60_000 });
    await page.waitForFunction('typeof window.__klValidate === "function"', { timeout: 60_000 });
    const results: Finding[][] = [];
    for (const set of sets) {
      const issues = (await page.evaluate((value) => (window as any).__klValidate(value), set as never)) as PropsIssue[];
      results.push(propsFindings(issues));
    }
    return results;
  } catch (error) {
    if (error instanceof BuildError) throw new SessionError(error.findings);
    throw error;
  } finally {
    await Promise.allSettled([browser?.close(), server?.close()]);
    await rm(work, { recursive: true, force: true });
  }
}

/** After a shorter render into a folder that held a longer one, the old frames past the end would linger. */
async function removeStaleFrames(pattern: string, count: number) {
  const name = (i: number) => pattern.replace(/%0?(\d*)d/, (_, width: string) => String(i).padStart(Number(width) || 0, '0'));
  for (let i = count; ; i++) {
    const file = name(i);
    if (!existsSync(file)) return;
    await rm(file, { force: true });
  }
}
