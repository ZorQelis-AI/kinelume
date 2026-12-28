// One open project: the scene document, and everything needed to draw and render any frame of it.
//
// Opening reads the document and works out a key for everything that has to be made. The making (photographs, 3D scenes,
// encoded segments, sound) happens when it is first needed and is kept under its key, so a still loads one scene, and a
// render of an unchanged video loads none.
import type { ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { cpus, freemem, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import type { Browser, Page } from 'puppeteer-core';
import { compressed, soundtrack, type Soundtrack } from '../audio/soundtrack';
import type { Props } from '../index';
import { overlaps, planeState, resolveDocument, sceneOf, ValidationError } from '../shared/timeline';
import type { Finding, LiveFrame, LiveMode, LiveShot, Measurement, PlaneDoc, RawDocument, SceneDoc, VideoDoc } from '../shared/types';
import type { PropsIssue } from '../stage/runtime';
import { closeBrowser, findBrowser, glMode, launch, within, type GlMode } from './browser';
import { bundle, bundlePages, bundleStage, bundleWorld, BuildError } from './bundle';
import { CompositorPage, PAD, type Photo } from './compositor';
import { SessionError, SIZES, type SizeName } from './errors';
import { machineTrouble, patiently, roomFor } from './graphics';
import { joinSegments, writeOutput } from './finish';
import { atomicWrite } from './fsutil';
import { cachedMesh } from './model';
import { HEAVY } from './findings';
import { openPage, until } from './page';
import { isLarge, OutputError, planOutput, segmentEncoder, type OutputPlan, type OutputRequest } from './output';
import { FRAMEWORK, FRAMEWORK_MODULES } from './paths';
import { contained, inside, serve } from './server';
import { NUMBERED, converting, numberedKey } from './footage';
import { mediaFile } from '../shared/media';
import { ffmpegEncoders, openSink, segmentName, type Sink } from './sinks';
import { trimCache, used } from './tidy';

export { SessionError, SIZES, type SizeName } from './errors';

/** Photographs of one version of KineLume are never taken for those of another. */
const ENGINE = `kinelume-${(JSON.parse(readFileSync(join(FRAMEWORK, 'package.json'), 'utf8')) as { version: string }).version}`;
/** A step of encoding should take about this long: short enough for prompt progress and cancelling. */
const STEP_MS = 400;
const MAX_STEP = 90;
/** Scenes much longer than this many seconds are kept in pieces: a stopped render resumes, and pieces are drawn side by side. */
const PIECE = 10;
/** Frames photographed together by one tab; short enough to keep the tabs in step. */
const CHUNK = 12;
const MAX_FINDINGS = 500;

/** Hash of its parts, each length-prefixed so that part boundaries can never blur together. */
export const hash = (...parts: (string | Buffer)[]) => {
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


export interface SessionOptions {
  /** Output size as a share of the video's: 0.5 is a half-size draft, 2 renders a 1080p video in 4K. */
  scale?: number;
  /** The size to draw at by its name, whatever the size of the design; instead of `scale`. */
  size?: SizeName;
  /** Sub-frames averaged per frame; 1 turns motion blur off. */
  motionBlur?: number;
  cache?: boolean;
  /**
   * How many browsers draw live elements side by side (1 to 8). Default 2 on machines with 8 or more threads and memory
   * to spare. Where live elements have to be photographed, the number of tabs that do it.
   */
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

const freshStats = () => ({ bakedPlanes: 0, cachedPlanes: 0, liveCaptures: 0, renderedSegments: 0, cachedSegments: 0, bakeSeconds: 0, workers: 1, waitSeconds: 0, encodeSeconds: 0 });

/** Props problems as findings; `element` is the path inside the props, such as "rows.2.name". */
export const propsFindings = (issues: PropsIssue[]): Finding[] => issues.map((issue) => ({
  level: 'error', code: 'invalid-props', element: issue.path || undefined, message: issue.message,
  fix: 'Change the props (--props, the batch row) or the defaults and schema in defineVideo.',
}));

/** Workers from the environment, kept to the range the engine supports. */
function defaultWorkers() {
  const fromEnv = Number(process.env.KINELUME_WORKERS);
  if (Number.isInteger(fromEnv) && fromEnv >= 1) return Math.min(8, fromEnv);
  return cpus().length >= 8 && freemem() > 4e9 ? 2 : 1;
}

type LivePlane = PlaneDoc & { scene: number; texture: boolean };
interface FrameCaptures { frame: number; items: { plane: string; key: string }[] }
/** Frames [from, to) of the video, all of one scene, encoded as one file. */
interface Piece { scene: number; from: number; to: number; key: string; live: boolean }
/** A piece to encode, or a scene whose pieces are only known once its worlds have been built. */
type Job = Piece | { scene: number; from: number; to: number; key: null; live: boolean };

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
const closing = new Set<Promise<void>>();
let handlersInstalled = false;
/** When the program is told to stop, the browsers, encoders and unfinished files go first. Told twice, it stops at once. */
function installSignalHandlers() {
  if (handlersInstalled) return;
  handlersInstalled = true;
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) {
    let told = false;
    process.on(signal, () => {
      // A program that uses KineLume and listens for this itself decides on its own when to end.
      const end = () => { if (process.listenerCount(signal) === 1) process.exit(code); };
      if (told) return end();
      told = true;
      void Promise.allSettled([...sessions].map((s) => s.close())).then(() => { told = false; end(); });
    });
  }
}

/** Keeps a promise that is awaited later from being reported as unhandled before then. */
const later = <T>(promise: Promise<T>) => { promise.catch(() => {}); return promise; };
const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

export class Session {
  doc!: VideoDoc;
  findings: Finding[] = [];
  /** The browser's H.264 encoder: known after `resolveEncoder()` (render calls it); null means FFmpeg encodes. */
  encoder: 'hardware' | 'software' | null = null;
  /** The graphics card: known once something has been drawn, or after `resolveEncoder()`. */
  gpu = '';
  /**
   * How live elements reach the compositor: drawn there with Chrome's HTML-in-canvas, or photographed in stage tabs.
   * Known after `resolveLive()`. `KINELUME_LIVE=screenshot` forces photographs; `canvas` makes an unsupported browser
   * an error instead of a fallback.
   */
  liveMode: LiveMode = 'screenshot';
  stats = freshStats();
  /** Milliseconds spent in each phase, in the order they ran; for `--timings` and for finding slow steps. */
  timings: Record<string, number> = {};
  /** The props the video was drawn with: its defaults with the given ones over them, as JSON. */
  shownProps: Props = {};
  private sourceFindings: Finding[] = [];
  private mark = performance.now();
  /** Records the time since the previous lap under `phase`. */
  private lap(phase: string) {
    const now = performance.now();
    this.timings[phase] = (this.timings[phase] ?? 0) + (now - this.mark);
    this.mark = now;
  }

  /** Draws with the GPU: compositing and encoding. */
  private browser!: Promise<Browser>;
  /** Hosts the pages that are laid out and photographed, apart from the compositor so that the two do not queue behind each other. */
  private stageBrowser!: Promise<Browser>;
  private stages: Page[] = [];
  private compPage!: Promise<Page>;
  private comp: Promise<CompositorPage> | null = null;
  private lanes: Promise<CompositorPage>[] = [];
  private liveModes = new Map<CompositorPage, Promise<LiveMode>>();
  private wantedLive = 'auto';
  private server!: Awaited<ReturnType<typeof serve>>;
  private live: LivePlane[] = [];
  private sceneKeys: string[] = [];
  /** Per scene: meshes, models and the code of its worlds. */
  private modelKeys: string[][] = [];
  /** Per scene: the project files its worlds load, once known. */
  private worldFiles: (string[] | null)[] = [];
  private worldScripts = new Set<string>();
  private photographed = new Map<number, { by: CompositorPage; ready: Promise<void> }>();
  private codeKeys = { compositor: '', stage: '' };
  private liveCounter = 0;
  private sound: Promise<Soundtrack> | null = null;
  private closing: Promise<void> | null = null;
  /** FFmpeg processes this session started, killed on close. */
  private children = new Set<ChildProcess>();
  /** Temporary outputs that close() removes if a render is interrupted. */
  private scratch = new Set<string>();

  /** Whether frames are drawn on a transparent background. */
  get transparent() { return !!this.options.transparent; }

  /** Output size as a share of the video's. */
  get scale() { return this.options.scale; }

  /** Whether results of earlier runs may be used. */
  get caching() { return this.options.cache; }

  /** The props the video was opened (or last reloaded) with; undefined means its defaults. */
  get props(): Props | undefined { return this.options.props; }

  get frames() { return this.doc.scenes.reduce((sum, s) => sum + s.frames, 0); }

  private constructor(
    readonly entry: string,
    readonly project: string,
    readonly work: string,
    private runId: string,
    private options: Required<Omit<SessionOptions, 'props' | 'size'>> & Pick<SessionOptions, 'props' | 'size'>,
  ) {}

  /**
   * Opens the project; throws `SessionError` (with every finding) if it cannot be used. Problems that only show when a
   * scene is built (a world that fails) are thrown by the first call that needs that scene.
   */
  static async open(entryPath: string, options: SessionOptions = {}) {
    const entry = resolve(entryPath);
    if (!existsSync(entry)) throw new Error(`No such file: ${entry}`);
    const project = dirname(entry);
    const session = new Session(entry, project, join(project, '.kinelume'), `${process.pid}-${randomBytes(3).toString('hex')}`, {
      scale: 1, motionBlur: 1, cache: true, workers: defaultWorkers(), encoder: 'auto', gl: 'auto', allowPaths: [], transparent: false, props: undefined, size: undefined,
      log: () => {}, ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)),
    });
    const { scale } = session.options;
    if (!(Number.isFinite(scale) && scale >= 0.1 && scale <= 8)) throw new Error(`scale must be from 0.1 to 8, not ${scale}.`);
    installSignalHandlers();
    sessions.add(session);
    try {
      await session.init();
    } catch (error) {
      // What is wrong is said at once; `Session.closed()` waits for the browsers.
      later(session.close());
      if (error instanceof ValidationError || error instanceof BuildError) throw new SessionError([...session.findings, ...error.findings]);
      throw error;
    }
    return session;
  }

  /** Resolves when every session that is closing has gone. */
  static async closed() { await Promise.allSettled([...closing]); }

  /** Removes everything KineLume has stored for a project. */
  static async clean(entryPath: string) {
    const folder = join(dirname(resolve(entryPath)), '.kinelume');
    // What was done to edits is the person's work, not a cache.
    for (const name of await readdir(folder).catch(() => [])) if (name !== 'history') await rm(join(folder, name), { recursive: true, force: true });
  }

  /** Files that belong to this run alone, so that two renders of one project cannot overwrite each other. */
  private runDir(...parts: string[]) { return join(this.work, 'runs', this.runId, ...parts); }
  /** Photographs, meshes and finished segments, named by what is in them, shared between runs. */
  private shared(...parts: string[]) { return join(this.work, ...parts); }
  /** A folder inside the project's cache, for things made from the document alone. */
  cacheDir(name: string) { return this.shared('cache', name); }

  private note(finding: Finding) {
    if (this.findings.length < MAX_FINDINGS) this.findings.push(finding);
  }

  private async init() {
    const { log, gl } = this.options;
    await mkdir(this.shared('cache', 'planes'), { recursive: true });
    await mkdir(this.shared('segments'), { recursive: true });
    await mkdir(this.runDir('build'), { recursive: true });
    void this.pruneOldRuns();
    void trimCache(this.work).then((freed) => { if (freed) log(`Removed ${(freed / 1e9).toFixed(1)} GB of the cache that had not been used for longest.`); });
    const build = this.runDir('build');
    this.server = await serve({
      project: this.project, build, cache: this.shared('cache'), segments: this.shared('segments'), modules: [join(this.project, 'node_modules'), ...FRAMEWORK_MODULES],
    }, log);
    // The browsers start while the code is bundled. They are told the server's address, the only one they can reach.
    this.browser = later(launch({ gpu: true, gl, server: this.server.url }));
    this.stageBrowser = later(launch({ gpu: process.env.KINELUME_STAGE_GPU !== '0', gl, server: this.server.url }));

    // KineLume's own page needs nothing of the project: it loads while the project is bundled.
    await bundlePages(build);
    this.compPage = later(this.openCompositor(this.browser));
    log('Bundling');
    this.sourceFindings = await bundleStage(this.entry, build, { allowPaths: this.options.allowPaths });
    this.keyCode();
    this.lap('bundle');
    this.server.setProps(this.options.props);
    await this.load();
  }

  /** Lays the video out, reads its document and works out the key of everything it is made of: everything props change. */
  private async load() {
    const { log } = this.options;
    for (const finding of this.sourceFindings) this.note(finding);
    this.wantedLive = process.env.KINELUME_LIVE ?? 'auto';
    this.stages.push(await this.openStage());
    const { props, ...size } = (await this.stages[0]!.evaluate('({ ...window.__kl.size, props: window.__kl.props })')) as { width: number; height: number; props: Props };
    this.shownProps = props;
    await this.stages[0]!.setViewport(size);
    this.lap('stage load');

    log('Reading the scene document');
    const raw = (await this.stages[0]!.evaluate('window.__kl.collect()')) as RawDocument;
    const { doc, findings } = resolveDocument(raw);
    this.doc = doc;
    for (const finding of findings) this.note(finding);
    if (this.options.size) this.options.scale = SIZES[this.options.size] / Math.max(this.doc.width, this.doc.height);
    const [width, height] = this.outputSize;
    if (width > 8192 || height > 8192) throw new ValidationError([{ level: 'error', code: 'invalid-value', message: `At scale ${this.options.scale} the output would be ${width}×${height}; the largest side is 8192.` }]);
    // A surface in 3D is photographed large enough to fill the picture and half as much again. Twice the size of a video
    // that is itself drawn twice as large would be sixteen times the memory for detail that nobody can see.
    for (const layer of this.doc.scenes.flatMap((s) => s.layers)) {
      if (layer.kind !== 'html' || !layer.texture) continue;
      for (const plane of layer.planes) {
        const enough = Math.sqrt((1.5 * width * height) / Math.max(1, plane.rect[2] * plane.rect[3])) / this.options.scale;
        if (this.options.scale > 1) plane.capture.scale = Math.min(plane.capture.scale, Math.max(1, enough));
      }
    }
    this.lap('collect');

    await this.buildModels();
    this.lap('models');
    await this.keyScenes();
    this.lap('scene keys');
    // Get ahead: most callers draw something next, and what has never been photographed will need the copy of the page.
    const unseen = this.doc.scenes.some((_, i) => this.stillPlanes(i).some((p) => !this.options.cache || !existsSync(this.photoFile(p.capture.key!))));
    void later(this.compositor().then((comp) => (unseen ? this.liveIn(comp) : null)));
  }

  /** The size frames are drawn at. */
  private get outputSize(): [number, number] {
    const even = (n: number) => Math.round((n * this.options.scale) / 2) * 2;
    return [even(this.doc.width), even(this.doc.height)];
  }

  private async openCompositor(browser: Promise<Browser>) {
    const page = await this.open(`${this.server.url}/comp.html`, await browser);
    await until(page, 'typeof window.__setup === "function"');
    return page;
  }

  private setUp(page: Page) {
    return CompositorPage.create(page, page.browser(), this.doc, {
      scale: this.options.scale, motionBlur: this.options.motionBlur, token: this.server.token, transparent: this.transparent,
      thorough: process.env.KINELUME_SAMPLES === 'all',
    }, this.worldScripts, () => this.findings);
  }

  /** The page that draws, set up for this document; made on first use. */
  private compositor(): Promise<CompositorPage> {
    return (this.comp ??= later(this.compPage.then((page) => this.setUp(page)).then((comp) => { this.gpu = comp.gpu; return comp; })));
  }

  /**
   * Shows the same video with other props, keeping the bundle, the browsers and every cache: what a batch does for
   * each row. Scenes whose pixels do not depend on the props are taken from the cache. Throws SessionError (with
   * `invalid-props` findings) when the props are rejected; the session can then only be reloaded or closed.
   */
  async reload(props?: Props, { scale }: { scale?: number } = {}) {
    if (scale === undefined) scale = this.options.scale; else this.options.size = undefined;
    this.options.props = props;
    this.options.scale = scale;
    this.server.setProps(props);
    await this.again();
  }

  /**
   * Reads the project's files again, for a preview that follows edits. When they cannot be bundled the session throws
   * and stays as it was.
   */
  async refresh() {
    let findings: Finding[];
    try {
      findings = await bundleStage(this.entry, this.runDir('build'), { allowPaths: this.options.allowPaths });
    } catch (error) {
      throw error instanceof BuildError ? new SessionError(error.findings) : error;
    }
    this.sourceFindings = findings;
    this.keyCode();
    await this.again();
  }

  private keyCode() {
    this.codeKeys = { compositor: hash(readFileSync(this.runDir('build', 'compositor.js'))), stage: hash(readFileSync(this.runDir('build', 'stage.js')), readFileSync(this.runDir('build', 'prelude.js'))) };
  }

  /** Gives photographs that are still being saved a moment to reach the cache; the pages may already be gone. */
  private photographsSaved() {
    const pages = new Set([...this.photographed.values()].map(({ by }) => by));
    return pages.size ? within(3000, Promise.allSettled([...pages].map((comp) => comp.saved()))) : undefined;
  }

  private async again() {
    await this.photographsSaved();
    const pages = [...this.stages, await this.compPage.catch(() => null)];
    const lanes = this.lanes.splice(0);
    this.stages = [];
    await Promise.allSettled(pages.map((page) => page?.browserContext().close()));
    await Promise.allSettled(lanes.map(async (lane) => closeBrowser((await lane).browser)));
    this.comp = null;
    this.sound = null;
    this.live = [];
    this.sceneKeys = [];
    this.worldScripts.clear();
    this.modelKeys = [];
    this.worldFiles = [];
    this.photographed.clear();
    this.liveModes.clear();
    this.findings = [];
    this.encoder = null;
    this.stats = freshStats();
    this.timings = {};
    this.mark = performance.now();
    this.compPage = later(this.openCompositor(this.browser));
    try {
      await this.load();
    } catch (error) {
      if (error instanceof ValidationError) throw new SessionError([...this.findings, ...error.findings]);
      throw error;
    }
  }

  /**
   * Whether the browser will encode (and how). Asking it takes about a second the first time, so the answer is kept for
   * this browser, size and graphics mode.
   */
  async resolveEncoder(): Promise<Session['encoder']> {
    if (this.options.encoder === 'ffmpeg') return (this.encoder = null);
    const [width, height] = this.outputSize;
    const browser = findBrowser();
    const { mtimeMs, size } = statSync(browser);
    const file = this.shared('cache', `encoder-${hash(browser, String(mtimeMs), String(size), glMode(this.options.gl), `${width}x${height}@${this.doc.fps}`)}.json`);
    let support: Session['encoder'] | undefined;
    if (this.options.cache) try { support = JSON.parse(readFileSync(file, 'utf8')).encoder; } catch { /* not asked yet */ }
    if (support !== 'hardware' && support !== 'software') {
      const page = await this.compPage;
      support = (await page.evaluate((w, h, fps) => (window as any).__probeEncoder(w, h, fps, null), width, height, this.doc.fps).catch(() => null)) as Session['encoder'];
      await this.compositor();
      if (support) await atomicWrite(file, JSON.stringify({ encoder: support }));
    }
    if (this.options.encoder === 'webcodecs' && !support) throw new Error('This browser cannot encode H.264. Use --encoder ffmpeg.');
    return (this.encoder = support ?? null);
  }

  /** The name of the graphics card that draws. */
  async card(): Promise<string> { await this.compositor(); return this.gpu; }

  /** How live elements will be drawn (see `liveMode`); opens the live page on first use. */
  async resolveLive(): Promise<LiveMode> {
    return (this.liveMode = await this.liveIn(await this.compositor()));
  }

  private liveIn(comp: CompositorPage): Promise<LiveMode> {
    let mode = this.liveModes.get(comp);
    if (!mode) {
      mode = later((async (): Promise<LiveMode> => {
        if (this.wantedLive === 'screenshot') return 'screenshot';
        const why = await comp.openLive();
        if (!why) return 'canvas';
        if (this.wantedLive === 'canvas') throw new Error(`KINELUME_LIVE=canvas, but live elements cannot be drawn in the canvas: ${why}.`);
        if (this.live.length) this.options.log(`Live elements are photographed: ${why}.`);
        return 'screenshot';
      })());
      this.liveModes.set(comp, mode);
    }
    return mode;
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

  private open(url: string, browser: Browser) {
    // What a page complains about while everything is being closed is no news.
    return openPage(browser, url, { note: (finding) => this.note(finding), log: (message) => { if (!this.closing) this.options.log(message); } });
  }

  private async openStage() {
    const page = await this.open(`${this.server.url}/stage.html`, await this.stageBrowser);
    for (;;) {
      try { await until(page, 'window.__klReady || window.__klError', 120_000); break; } catch (error) { if (!converting()) throw error; } // a long clip takes its time, once
    }
    for (const [path, why] of this.server.footageProblems()) this.note({ level: 'error', code: 'missing-asset', message: `The footage ${path} cannot be used: ${why}`, fix: 'Check the file and its path.' });
    const failure = await page.evaluate('window.__klError');
    if (failure) {
      const issues = (await page.evaluate('window.__klPropsIssues').catch(() => null)) as PropsIssue[] | null;
      await page.browserContext().close().catch(() => {});
      throw new SessionError([...this.findings, ...(issues?.length ? propsFindings(issues) : [{ level: 'error' as const, code: 'script', message: `The video failed to load:\n${failure}` }])]);
    }
    return page;
  }

  /** Makes sure `count` stage tabs exist; each one reads the document too, so its elements are known to it. */
  private async tabs(count: number) {
    const missing = Math.max(0, count - this.stages.length);
    if (missing) {
      const { width, height } = this.doc;
      this.stages.push(...await Promise.all(Array.from({ length: missing }, async () => {
        const page = await this.openStage();
        await page.setViewport({ width, height });
        await page.evaluate('window.__kl.collect()');
        return page;
      })));
    }
    return this.stages.slice(0, count);
  }

  private async buildModels() {
    let failed = false;
    const fail = (code: string, scene: string, message: string) => {
      this.note({ level: 'error', code, scene, message });
      failed = true;
    };
    const worlds = new Map<string, Promise<string>>();
    this.worldFiles = this.doc.scenes.map(() => []);
    await Promise.all(this.doc.scenes.map(async (scene, index) => {
      const found: Promise<string | null>[] = [];
      const file = (src: string, what: string) => found.push(this.mediaPath(src).then((path) => {
        if (path) return this.modelHash(path);
        fail('missing-asset', scene.id, `${what} not found: ${src}`);
        return null;
      }, (error: Error) => { fail('missing-asset', scene.id, error.message); return null; }));
      if (scene.effects.lut) file(scene.effects.lut, 'Colour look');
      for (const layer of scene.layers) {
        if (layer.kind !== '3d') continue;
        const objects = [...layer.spec.objects];
        if (layer.spec.environment) file(layer.spec.environment.src, 'Panorama');
        for (const object of objects) {
          if (object.type === 'group') objects.push(...object.children);
          else if (object.type === 'gltf') file(object.src, '3D model');
          else if (object.type === 'world' || object.type === 'model') {
            this.worldFiles[index] = null;
            const name = `${object.type}:${object.src}`;
            if (!worlds.has(name)) worlds.set(name, this.addWorld(object, scene.id, fail));
            found.push(worlds.get(name)!);
          } else if (object.geo.op !== 'plane') {
            found.push(cachedMesh(object.geo, this.shared('cache'), this.project).then((mesh) => {
              object.mesh = mesh.key;
              if (mesh.triangles > HEAVY) this.note({ level: 'warning', code: 'heavy-model', scene: scene.id, message: `A ${object.geo.op} has ${mesh.triangles} triangles.` });
              return mesh.key;
            }, (error: Error) => { fail('model', scene.id, error.message); return null; }));
          }
        }
      }
      this.modelKeys[index] = (await Promise.all(found)).filter((key): key is string => key !== null);
    }));
    // A model that cannot be built means there is nothing to draw; other problems are left to `check` to report together.
    if (failed) throw new SessionError(this.findings);
  }

  /** Bundles a world or a model for the compositor page; returns a key for its code. */
  private async addWorld({ type, src }: { type: 'world' | 'model'; src: string }, scene: string, fail: (code: string, scene: string, message: string) => void): Promise<string> {
    const file = await contained(this.project, src);
    if (!file || !existsSync(file)) {
      fail('missing-asset', scene, `Not found in the project: ${src}`);
      return '';
    }
    const { code, findings } = await bundleWorld(this.project, src, file, { allowPaths: this.options.allowPaths, model: type === 'model' });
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

  /** Where a file named in the video is on disk; null when it is not in the project. */
  private async mediaPath(src: string): Promise<string | null> {
    const { root, path } = mediaFile(src), file = await contained(root === 'build' ? this.runDir('build') : this.project, path);
    return file && existsSync(file) ? file : null;
  }

  /** A 3D file and the buffers and images it points at, so editing any of them invalidates the cache. */
  private modelHash(file: string): string {
    const parts: (string | Buffer)[] = [readFileSync(file)];
    // These name their pictures and materials in ways of their own: all that lie beside them, or in folders there, count.
    if (/\.(fbx|obj)$/i.test(file)) {
      const home = dirname(file), look = readdirSync(home, { withFileTypes: true }), list = (folder: string) => { try { return readdirSync(join(home, folder)); } catch { return []; } };
      const folders = ['', ...look.filter((f) => f.isDirectory() && !/^\.|^node_modules$/.test(f.name)).map((f) => f.name)];
      for (const name of folders.flatMap((folder) => list(folder).map((f) => join(folder, f))).filter((f) => /\.(mtl|png|jpe?g|webp|tga|bmp)$/i.test(f)).sort()) {
        const { size, mtimeMs } = statSync(join(home, name));
        parts.push(`${name}:${size}@${mtimeMs}`);
      }
    }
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

  /** Where the files a scene's worlds loaded are remembered, so that the scene's key is known without building it. */
  private traceFile(index: number) {
    const { theme, width, height } = this.doc;
    const specs = this.doc.scenes[index]!.layers.filter((l) => l.kind === '3d');
    return this.shared('cache', 'worlds', `${hash(this.modelKeys[index]!.join(), JSON.stringify([specs, theme, width, height]))}.json`);
  }

  /** Hashes of project files a piece of markup refers to, so edited images are photographed again. */
  private async assetHashes(markup: string) {
    const names = new Set([...markup.matchAll(/\/project\/([^"'()\s?#<>]+)/g)].map((m) => safeDecode(m[1]!)));
    const pictures = new Map<string, string>();
    for (const name of names) if (NUMBERED.test(name)) { const file = inside(this.project, name); if (file) pictures.set(file, await numberedKey(file)); }
    return [...names].sort().map((name) => {
      const file = inside(this.project, name);
      if (file && NUMBERED.test(name)) return `${name}:${pictures.get(file) ?? ''}`;
      if (!file || !existsSync(file)) return name;
      // Footage can be gigabytes: its size and time stand in for its contents.
      const { size, mtimeMs } = statSync(file);
      return `${name}:${size > 64e6 ? `${size}@${mtimeMs}` : hash(readFileSync(file))}`;
    }).join('\n');
  }

  /** Names every photograph by all that shapes it, and lists the live elements. */
  private async keyScenes() {
    const stage = this.stages[0]!;
    for (const [i, scene] of this.doc.scenes.entries()) {
      const markup = (await stage.evaluate((index) => (window as any).__kl.fingerprint(index), i)) as string;
      const sceneKey = hash(ENGINE, markup, await this.assetHashes(markup));
      this.sceneKeys.push(sceneKey);
      for (const layer of scene.layers) {
        if (layer.kind !== 'html') continue;
        for (const plane of layer.planes) {
          if (plane.live) this.live.push(Object.assign(plane, { scene: i, texture: layer.texture }));
          else plane.capture.key = hash(sceneKey, plane.id, JSON.stringify(plane.rect), String(plane.capture.scale), String(this.options.scale));
        }
      }
    }
    for (const [i, files] of this.worldFiles.entries()) {
      if (files === null && this.options.cache) try { this.worldFiles[i] = JSON.parse(await readFile(this.traceFile(i), 'utf8')) as string[]; } catch { /* built once to find out */ }
    }
  }

  private photoFile(key: string) { return this.shared('cache', 'planes', `${key}.png`); }

  private stillPlanes(index: number): PlaneDoc[] {
    return this.doc.scenes[index]!.layers.flatMap((l) => (l.kind === 'html' ? l.planes.filter((p) => !p.live) : []));
  }

  /** Photographs what a scene still lacks: drawn in `comp` where Chrome can, else through screenshots. */
  private photographScene(index: number, comp: CompositorPage): Promise<void> {
    const known = this.photographed.get(index);
    // Asked for again, by another page or after this one has dropped the scene: they are read from their files.
    if (known) return known.ready.then(() => known.by.saved());
    const ready = later((async () => {
      const started = performance.now();
      const planes = this.stillPlanes(index);
      const missing = planes.filter((p) => !(this.options.cache && looksLikePng(this.photoFile(p.capture.key!))));
      this.stats.cachedPlanes += planes.length - missing.length;
      if (missing.length) {
        if (await this.liveIn(comp) === 'canvas') await comp.photograph(index, missing.map((p) => ({ plane: p.id, key: p.capture.key! })));
        else {
          const tabs = await this.tabs(Math.min(4, Math.ceil(missing.length / 4)));
          await Promise.all(tabs.map(async (tab, n) => {
            await tab.evaluate((i) => (window as any).__kl.seek(i, 0), index);
            for (let k = n; k < missing.length; k += tabs.length) await atomicWrite(this.photoFile(missing[k]!.capture.key!), await this.screenshot(tab, missing[k]!));
            await tab.evaluate(() => (window as any).__kl.restore());
          }));
        }
        this.stats.bakedPlanes += missing.length;
      }
      this.stats.bakeSeconds += (performance.now() - started) / 1000;
    })());
    this.photographed.set(index, { by: comp, ready });
    return ready;
  }

  /** Photographs one plane through Chrome's screenshots; the page is left with the plane isolated. */
  private async screenshot(page: Page, plane: PlaneDoc, knockOut = false): Promise<Buffer> {
    await page.evaluate((id, hideText) => (window as any).__kl.isolate(id, hideText), plane.id, knockOut);
    const [x, y, width, height] = plane.rect;
    return Buffer.from(await page.screenshot({
      type: 'png', omitBackground: true, captureBeyondViewport: true, optimizeForSpeed: true,
      clip: { x: PAD + x, y: PAD + y, width, height, scale: plane.capture.scale * this.options.scale },
    }));
  }

  /** Makes scenes ready to draw in `comp`. */
  private async prepare(comp: CompositorPage, scenes: number[]) {
    for (const index of scenes) {
      if (comp.holds(index)) continue;
      await this.photographScene(index, comp);
      // 3D screens need their texture before the 3D scene is built.
      const screens = this.live.filter((p) => p.scene === index && p.texture).map((p) => p.id);
      if (screens.length) {
        if (await this.liveIn(comp) === 'canvas') await comp.drawLive({ shots: [{ scene: index, t: 0, planes: screens }], fresh: true });
        else await this.useCaptures(comp, (await this.captureShots(this.stages[0]!, -1, [[index, 0]], new Set(), true)).items);
      }
      const files = await comp.load(index, this.stillPlanes(index).map((p): Photo => ({ plane: p.id, url: `/cache/planes/${p.capture.key}.png` })), scenes);
      if (JSON.stringify(files) !== JSON.stringify(this.worldFiles[index])) {
        this.worldFiles[index] = files;
        await mkdir(this.shared('cache', 'worlds'), { recursive: true });
        await atomicWrite(this.traceFile(index), JSON.stringify(files));
      }
    }
  }

  /** Gives the compositor freshly photographed live planes, then frees them. */
  private async useCaptures(comp: CompositorPage, items: FrameCaptures['items']) {
    await comp.setPhotos(items.map((i) => ({ plane: i.plane, url: `/live/${i.key}` })));
    for (const item of items) this.server.releaseLive(item.key);
  }

  /** What the compositor draws of the live planes at a frame (see `LiveShot`). */
  private liveShots(frame: number): LiveShot[] {
    return this.onScreen(frame).map(([index, local]) => ({
      scene: index, t: local, planes: this.live.filter((p) => p.scene === index && (p.texture || planeState(p, local))).map((p) => p.id),
    })).filter((shot) => shot.planes.length);
  }

  /** Scenes on screen at a frame, with their local time: the current one, and the previous one during a transition. */
  private onScreen(frame: number): [index: number, local: number][] {
    const i = sceneOf(this.doc, frame);
    const scene = this.doc.scenes[i]!;
    const local = (frame - scene.first) / this.doc.fps;
    const out: [number, number][] = [[i, local]];
    if (i > 0 && overlaps(scene, local, this.doc.fps, this.options.motionBlur)) out.push([i - 1, this.doc.scenes[i - 1]!.duration + local]);
    return out;
  }

  /** Photographs what has to be (re)photographed for one frame's worth of scenes, in one tab. */
  private async captureShots(page: Page, frame: number, shots: [index: number, local: number][], have: Set<string>, onlyTextures: boolean): Promise<FrameCaptures> {
    const items: FrameCaptures['items'] = [];
    for (const [index, local] of shots) {
      const planes = this.live.filter((p) => p.scene === index && (onlyTextures ? p.texture : p.texture || planeState(p, local)));
      if (!planes.length) continue;
      const changed = (await page.evaluate((i, t, ids) => (window as any).__kl.prepare(i, t, ids), index, local, planes.map((p) => p.id))) as string[];
      for (const plane of planes) {
        if (have.has(plane.id) && !changed.includes(plane.id)) continue;
        const key = String(this.liveCounter++);
        this.server.putLive(key, await this.screenshot(page, plane));
        items.push({ plane: plane.id, key });
        have.add(plane.id);
        this.stats.liveCaptures++;
      }
    }
    return { frame, items };
  }

  /**
   * Photographs the live planes of frames [from, to) in one tab. Within the run only planes that changed are
   * photographed again, and the first frame photographs everything on screen.
   */
  private async captureChunk(page: Page, from: number, to: number): Promise<FrameCaptures[]> {
    const have = new Set<string>();
    const out: FrameCaptures[] = [];
    for (let f = from; f < to; f++) out.push(await this.captureShots(page, f, this.onScreen(f), have, false));
    return out;
  }

  /**
   * Another browser in place of one that lost the graphics card or stopped answering. From now on only what is on
   * screen stays loaded, and helpers stop after the piece they are at: something else needs the card as well.
   */
  private async renew(comp: CompositorPage): Promise<CompositorPage> {
    this.crowded = true;
    this.renewals++;
    // Its photographs that reached the cache are there; the others are taken again.
    for (const [index, { by }] of this.photographed) if (by === comp) this.photographed.delete(index);
    const own = await this.comp?.catch(() => null) === comp;
    const lane = this.laneOf.get(comp);
    await closeBrowser(comp.browser).catch(() => {});
    let fresh: CompositorPage;
    if (own || lane === undefined) {
      this.browser = later(launch({ gpu: true, gl: this.options.gl, server: this.server.url }));
      this.compPage = later(this.openCompositor(this.browser));
      this.comp = null;
      fresh = await this.compositor();
    } else {
      delete this.lanes[lane];
      fresh = await this.lane(lane);
    }
    fresh.lean = true;
    return fresh;
  }
  private laneOf = new Map<CompositorPage, number>();
  /** Set once the graphics card has been too full for this video. */
  private crowded = false;
  /** How often a browser had to be started again. */
  renewals = 0;

  /** Draws a frame into the compositor's canvas (not encoded). A lost graphics card is tried again in a fresh browser. */
  async draw(frame: number, hide: string[] = [], quick = false) {
    for (let tries = 0; ; tries++) {
      try { return await this.drawOnce(frame, hide, quick); } catch (error) {
        if (tries >= 2 || this.closing || !machineTrouble(error)) throw error;
        this.options.log(`The graphics card gave up (${(error as Error).message.split('\n')[0]!.slice(0, 120)}). Trying again with less in its memory.`);
        await this.renew(await this.compositor());
      }
    }
  }

  private async drawOnce(frame: number, hide: string[], quick = false) {
    const comp = await this.compositor();
    const scenes = this.onScreen(frame).map(([index]) => index);
    await this.prepare(comp, scenes);
    if (this.live.some((p) => scenes.includes(p.scene))) {
      if (await this.resolveLive() === 'canvas') this.stats.liveCaptures += await comp.drawLive({ shots: this.liveShots(frame), fresh: true });
      else await this.useCaptures(comp, (await this.captureChunk(this.stages[0]!, frame, frame + 1))[0]!.items);
    }
    await comp.renderFrame(frame, hide, quick);
    await comp.check();
  }

  /**
   * Draws a frame with one element's text made invisible but its own background kept, so that what is measured behind
   * the text is what a viewer sees behind it (a button's fill, a card's gradient). `drawn` says the frame is on the
   * canvas already.
   */
  async drawWithoutText(frame: number, sceneIndex: number, plane: PlaneDoc) {
    // An element that is nothing but text hides nothing: leave it out.
    if (!plane.solid) return this.draw(frame, [plane.id], true);
    await this.draw(frame, [], true);
    const comp = await this.compositor();
    const local = (frame - this.doc.scenes[sceneIndex]!.first) / this.doc.fps;
    if (await this.resolveLive() === 'canvas') {
      await comp.knockOut(plane.id, sceneIndex, local);
      await comp.renderFrame(frame, [], true);
      await comp.putBack();
      return;
    }
    const stage = this.stages[0]!;
    await stage.evaluate((i, t) => (window as any).__kl.seek(i, t), sceneIndex, local);
    const key = String(this.liveCounter++);
    this.server.putLive(key, await this.screenshot(stage, plane, true));
    await stage.evaluate(() => (window as any).__kl.restore());
    await this.useCaptures(comp, [{ plane: plane.id, key }]);
    await comp.renderFrame(frame, [], true);
    // Put the real photograph back; a live plane is drawn again on the next draw anyway.
    if (plane.capture.key) await comp.setPhotos([{ plane: plane.id, url: `/cache/planes/${plane.capture.key}.png` }]);
  }

  /** An element's text as laid out at a frame; live elements change their layout over time. */
  textAt(frame: number, sceneIndex: number, plane: PlaneDoc) {
    const local = (frame - this.doc.scenes[sceneIndex]!.first) / this.doc.fps;
    return this.stages[0]!.evaluate((id, i, t) => (window as any).__kl.textAt(id, i, t), plane.id, sceneIndex, local) as Promise<PlaneDoc['text']>;
  }

  async png(frame: number): Promise<Buffer> { return this.image(frame); }

  /** A frame as an image file; JPEG and WebP are for previews. */
  async image(frame: number, type: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png', quality = 0.9): Promise<Buffer> {
    await this.draw(frame);
    return (await this.compositor()).picture(type, quality);
  }

  /** Frames side by side in one PNG, each labelled with its scene and time. */
  async sheet(frames: number[], { columns = Math.ceil(Math.sqrt(frames.length * 0.75)), width = 640 }: { columns?: number; width?: number } = {}): Promise<Buffer> {
    const comp = await this.compositor();
    for (const [i, frame] of frames.entries()) {
      await this.draw(frame);
      await comp.tile(i, frames.length, columns, width, `${(frame / this.doc.fps).toFixed(2)} s  ${this.doc.scenes[sceneOf(this.doc, frame)]!.id}`);
    }
    return comp.sheet();
  }

  /** What the Kiln models of a scene are made of, and what is wrong with them. */
  async models(index: number) {
    const comp = await this.compositor();
    await this.prepare(comp, [index]);
    return comp.models(index);
  }

  async measure(rect: [number, number, number, number] | null): Promise<Measurement> {
    return (await this.compositor()).measure(rect);
  }

  /** The soundtrack, mixed and loudness-matched; made once, on a thread of its own. Null when the video has no sound. */
  soundtrack(): Promise<Soundtrack> | null {
    if (!this.doc.audio.length) return null;
    return (this.sound ??= later(soundtrack(this.doc, { project: this.project, build: this.runDir('build') }, this.cacheDir('audio'), this.options.cache, this.options.log)));
  }

  /**
   * Everything that decides a scene's pictures, whoever encodes them; null while a world of it has never been built.
   * Neither the scene's place in the video nor anything about other scenes (but the one it fades from) is part of it.
   */
  pictureKey(index: number): string | null {
    const scene = this.doc.scenes[index]!;
    const before = scene.transition ? this.doc.scenes[index - 1] : undefined;
    const of = [index, ...(before ? [index - 1] : [])];
    if (of.some((i) => this.worldFiles[i] === null)) return null;
    const plain = ({ start, first, ...rest }: SceneDoc) => rest;
    const { colors, lighting } = this.doc.theme;
    const usesLive = this.live.some((p) => of.includes(p.scene));
    return hash(
      ENGINE,
      JSON.stringify([plain(scene), before ? plain(before) : null, this.doc.width, this.doc.height, this.doc.fps]),
      // Worlds are handed the whole theme; everything else takes its colours and light.
      JSON.stringify(of.some((i) => this.worldFiles[i]!.length || this.doc.scenes[i]!.layers.some((l) => l.kind === '3d')) ? this.doc.theme : { colors, lighting }),
      ...of.flatMap((i) => [this.sceneKeys[i]!, this.modelKeys[i]!.join(), this.worldFiles[i]!.map((f) => this.fileKey(f)).join()]),
      // SwiftShader rounds differently from a graphics card, so the two never share scenes.
      String(this.options.scale), String(this.options.motionBlur), String(this.transparent), glMode(this.options.gl), process.env.KINELUME_SAMPLES ?? '', this.codeKeys.compositor,
      // Live content depends on project code, which may read the props, not just on the markup at time zero.
      usesLive ? this.codeKeys.stage : '', usesLive ? JSON.stringify(this.options.props ?? null) : '',
    );
  }

  /** The files a scene is encoded into: one, or several for a long scene. */
  private pieces(index: number, pictures: string, plan: OutputPlan): Piece[] {
    const { first, frames, transition } = this.doc.scenes[index]!;
    const { fps } = this.doc;
    const group = Math.max(1, Math.round(fps * 2)); // pieces end where a group of pictures would
    const count = frames > PIECE * fps * 1.5 ? Math.ceil(frames / (PIECE * fps)) : 1;
    const step = count === 1 ? frames : Math.ceil(frames / count / group) * group;
    const live = this.live.some((p) => p.scene === index || (transition && p.scene === index - 1));
    return Array.from({ length: Math.ceil(frames / step) }, (_, i) => {
      const [a, b] = [i * step, Math.min(frames, (i + 1) * step)];
      return { scene: index, from: first + a, to: first + b, live: !!live, key: hash(pictures, plan.path === 'webcodecs' ? String(this.encoder) : 'ffmpeg', plan.key, `${a}-${b}`) };
    });
  }

  /** A finished segment is its video file plus a sidecar that records its size; either alone is not trusted. */
  private async cachedSegment(key: string, plan: OutputPlan): Promise<boolean> {
    if (!this.options.cache) return false;
    try {
      const meta = JSON.parse(await readFile(this.shared('segments', `${key}.json`), 'utf8')) as { bytes: number };
      const file = this.shared('segments', segmentName(key, plan)), whole = (await stat(file)).size === meta.bytes && meta.bytes > 0;
      if (whole) await Promise.all([used(file), used(this.shared('segments', `${key}.json`))]);
      return whole;
    } catch {
      return false;
    }
  }

  /** The scenes that frames [from, to) of a scene show: it, and the one it takes over from while it does. */
  private needs({ scene, from }: Pick<Piece, 'scene' | 'from'>): number[] {
    const shown = this.doc.scenes[scene]!;
    return scene > 0 && overlaps(shown, (from - shown.first) / this.doc.fps, this.doc.fps, this.options.motionBlur) ? [scene, scene - 1] : [scene];
  }

  private async encodePiece(comp: CompositorPage, piece: Piece, plan: OutputPlan, done: (frames: number) => void, signal?: AbortSignal) {
    await this.prepare(comp, this.needs(piece));
    const sink = await openSink({
      comp, server: this.server, segments: this.shared('segments'), fps: this.doc.fps, plan, encoder: this.encoder, runId: this.runId, children: this.children,
    }, piece.key, piece.to - piece.from);
    try {
      if (piece.live && await this.liveIn(comp) === 'screenshot') await this.encodePhotographed(comp, sink, piece, done, signal);
      else {
        // In steps, so that no browser call outlasts the protocol timeout and progress and cancelling stay prompt.
        let step = 4;
        // A processor that draws in place of a graphics card may take minutes for a step. A card is given ten times as long as
        // the frames before took: a small one is slow from the first frame on, one that has run out of memory becomes slow.
        let patience = glMode(this.options.gl) === 'software' ? 590 : 400;
        for (let f = piece.from, end: number; f < piece.to; f = end) {
          signal?.throwIfAborted();
          end = Math.min(piece.to, f + step);
          const started = performance.now();
          const live = piece.live ? Array.from({ length: end - f }, (_, i): LiveFrame => ({ shots: this.liveShots(f + i), fresh: f + i === piece.from })) : [];
          this.stats.liveCaptures += await patiently(sink.range(f, end, [], live), patience, `Drawing ${end - f} frames of scene "${this.doc.scenes[piece.scene]!.id}"`);
          const ms = Math.max(1, performance.now() - started);
          this.stats.encodeSeconds += ms / 1000;
          done(end - f);
          step = Math.max(1, Math.min(MAX_STEP, step * 3, Math.round((step * STEP_MS) / ms)));
          if (patience < 590) patience = Math.min(400, Math.max(60, (ms / 1000 / (end - f)) * step * 10));
        }
      }
      await comp.check();
      await sink.finish();
    } catch (error) {
      await within(5000, sink.abort()); // a page that has stopped answering cannot tidy up
      throw error;
    }
  }

  /** Encodes a piece whose live elements are photographed in stage tabs, a chunk of frames per tab at a time. */
  private async encodePhotographed(comp: CompositorPage, sink: Sink, { from, to }: Piece, done: (frames: number) => void, signal?: AbortSignal) {
    const tabs = await this.tabs(Math.min(this.options.workers, Math.ceil((to - from) / CHUNK)));
    this.stats.workers = tabs.length;
    const chunks: [number, number][] = [];
    for (let f = from; f < to; f += CHUNK) chunks.push([f, Math.min(to, f + CHUNK)]);
    const running = new Map<number, Promise<FrameCaptures[]>>();
    const start = (i: number) => running.set(i, later(this.captureChunk(tabs[i % tabs.length]!, chunks[i]![0], chunks[i]![1])));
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
        await comp.prefetch(captured.flatMap(({ items }) => items.map((item) => `/live/${item.key}`)));
        mark = performance.now();
        await sink.range(chunks[i]![0], chunks[i]![1], captured.map(({ items }) => items.map((item) => ({ plane: item.plane, url: `/live/${item.key}` }))), []);
        for (const { items } of captured) for (const item of items) this.server.releaseLive(item.key);
        this.stats.encodeSeconds += (performance.now() - mark) / 1000;
        done(chunks[i]![1] - chunks[i]![0]);
      }
    } finally {
      await Promise.allSettled([...running.values()]);
    }
  }

  /** Another browser that draws this video, for live content: what is slow about it is one page's drawing. */
  private lane(n: number): Promise<CompositorPage> {
    if (this.lanes[n]) return this.lanes[n]!;
    return (this.lanes[n] = later((async () => {
      const browser = launch({ gpu: true, gl: this.options.gl, server: this.server.url });
      try {
        const comp = await this.setUp(await this.openCompositor(browser));
        if (await this.liveIn(comp) !== 'canvas') throw new Error('no live drawing in a second browser');
        this.laneOf.set(comp, n);
        return comp;
      } catch (error) {
        await browser.then(closeBrowser, () => {});
        throw error;
      }
    })()));
  }

  /**
   * Renders the video to `out`. The format follows the file extension unless `format` says otherwise (mp4, mov, webm,
   * mkv, gif, or png for an image sequence); see `OutputRequest` for codec, quality and transparency. Scenes whose
   * content has not changed come from the cache. `signal` cancels: the encoders stop, partial files are removed and
   * the promise rejects with the signal's reason; an earlier file at `out` is never damaged.
   */
  async render(out: string, options: RenderOptions = {}): Promise<RenderResult> {
    try {
      return await this.renderOnce(out, options);
    } catch (error) {
      // The browser's encoder can accept its settings and still fail on the way. FFmpeg then does the whole video.
      const chosen = options.encoder ?? this.options.encoder ?? 'auto';
      if (chosen !== 'auto' || options.signal?.aborted || !String((error as Error)?.message ?? error).includes('EncodingError')) throw error;
      this.options.log("The browser's video encoder failed, so FFmpeg encodes this video instead.");
      return this.renderOnce(out, { ...options, encoder: 'ffmpeg' });
    }
  }

  private async renderOnce(out: string, options: RenderOptions): Promise<RenderResult> {
    const { signal, onProgress } = options;
    signal?.throwIfAborted();
    this.lap('before render'); // the caller's own work since the session opened: `render` draws frames for its checks
    const target = resolve(out);
    const request = { ...options, large: isLarge(this.doc.width * this.options.scale, this.doc.height * this.options.scale) };
    let plan = planOutput(target, { ...request, encoder: options.encoder ?? this.options.encoder });
    if (plan.transparent !== this.transparent) {
      throw new OutputError(plan.transparent
        ? 'A transparent video needs a session opened with { transparent: true } (the command line does this for --transparent).'
        : 'This session draws with transparency; open one without it for an opaque video, or ask for a format that keeps alpha.');
    }
    if (plan.path === 'webcodecs') {
      await this.resolveEncoder();
      // The browser says it cannot encode H.264: FFmpeg does it instead.
      if (!this.encoder) plan = planOutput(target, { ...request, encoder: 'ffmpeg' });
    }
    // Fail before rendering anything if this FFmpeg cannot make the format.
    if (plan.path === 'ffmpeg') segmentEncoder(plan, await ffmpegEncoders(), this.doc.fps);
    this.lap('encoder probe');
    // The sound is made while the pictures are.
    const codec = plan.audio;
    const sound = codec ? this.soundtrack() : null;
    const track = sound && codec ? later(sound.then((made) => compressed(made, codec))) : null;

    const total = this.frames;
    let finished = 0;
    const report = (scene: number, cached: boolean) => (frames: number) => {
      finished += frames;
      onProgress?.({ frames: finished, total, scene: this.doc.scenes[scene]!.id, cached });
    };
    /** Each scene's files, filled in as they become known. */
    const files: string[][] = this.doc.scenes.map(() => []);
    const settle = async (scene: number, pictures: string): Promise<Piece[]> => {
      const pieces = this.pieces(scene, pictures, plan);
      files[scene] = pieces.map((piece) => this.shared('segments', segmentName(piece.key, plan)));
      const cached = await Promise.all(pieces.map((piece) => this.cachedSegment(piece.key, plan)));
      if (cached.every(Boolean)) {
        this.stats.cachedSegments++;
        this.options.log(`Scene "${this.doc.scenes[scene]!.id}": cached`);
      } else this.stats.renderedSegments++;
      pieces.forEach((piece, i) => { if (cached[i]) report(scene, true)(piece.to - piece.from); });
      return pieces.filter((_, i) => !cached[i]);
    };
    const todo: Job[] = [];
    for (const [index, { first, frames }] of this.doc.scenes.entries()) {
      signal?.throwIfAborted();
      const pictures = this.pictureKey(index);
      if (pictures) todo.push(...await settle(index, pictures));
      else todo.push({ scene: index, from: first, to: first + frames, key: null, live: false });
    }
    this.lap('scene lookup');
    await this.encodeAll(todo, plan, settle, report, signal);
    this.lap('encode');

    const inputs = await joinSegments(files.flat(), plan, this.doc.fps, this.runDir());
    this.lap('join');
    if (track) inputs.push('-i', await track);
    this.lap('sound');
    await writeOutput(plan, inputs, !!track, total, this.runId, this.scratch, signal);
    this.lap('mux');
    return { output: plan.target, plan, frames: total };
  }

  /** Encodes pieces in order; when a lot of them hold live elements, other browsers take those from the end. */
  private async encodeAll(
    todo: Job[], plan: OutputPlan, settle: (scene: number, pictures: string) => Promise<Piece[]>,
    report: (scene: number, cached: boolean) => (frames: number) => void, signal?: AbortSignal,
  ) {
    if (!todo.length) return;
    const main = await this.compositor();
    const stop = new AbortController();
    const halt = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
    const work = async (comp: CompositorPage, next: () => Job | undefined) => {
      /** Does a piece of work, and does it again in a fresh browser when the machine, not the video, was the trouble. */
      const surely = async <T>(scene: number, task: () => Promise<T>): Promise<T> => {
        for (let tries = 0; ; tries++) {
          try { return await task(); } catch (error) {
            if (halt.aborted || tries >= 3 || !machineTrouble(error)) throw error;
            this.options.log(`Scene "${this.doc.scenes[scene]!.id}": ${(error as Error).message.split('\n')[0]!.slice(0, 140)} Going on in a fresh browser, with less in its memory.`);
            await wait(1500 * tries);
            comp = await this.renew(comp);
          }
        }
      };
      for (let job = next(); job; job = next()) {
        halt.throwIfAborted();
        let pieces: Piece[];
        const { scene } = job;
        if (job.key === null) {
          const unknown = job;
          pieces = await surely(scene, async () => { await this.prepare(comp, this.needs(unknown)); return settle(scene, this.pictureKey(scene)!); });
        } else pieces = [job];
        for (const piece of pieces) {
          const started = performance.now();
          // Frames that are drawn a second time are not counted twice.
          let counted = 0;
          const done = report(piece.scene, false);
          await surely(piece.scene, () => {
            let at = 0;
            return this.encodePiece(comp, piece, plan, (frames) => { at += frames; if (at > counted) { done(at - counted); counted = at; } }, halt);
          });
          const frames = piece.to - piece.from;
          const seconds = (performance.now() - started) / 1000;
          const how = piece.live ? `, live, ${await this.liveIn(comp) === 'canvas' ? 'drawn in the canvas' : 'photographed'}` : '';
          this.options.log(`Scene "${this.doc.scenes[piece.scene]!.id}": ${frames} frames in ${seconds.toFixed(1)}s (${(frames / seconds).toFixed(0)} fps${how})`);
        }
      }
    };
    // A second browser takes about a second to start, so it has to have a few seconds of drawing to take over.
    const live = todo.filter((job) => job.live);
    const wanted = Math.max(0, Math.min(this.options.workers - 1, Math.floor(live.reduce((sum, p) => sum + p.to - p.from, 0) / 300), live.length - 1));
    const helpers = wanted && await roomFor(wanted + 1, ...this.outputSize) - 1;
    const extra = Array.from({ length: helpers }, async (_, n) => {
      const comp = await this.lane(n).catch((error: Error) => { this.options.log(`Drawing in one browser: ${error.message}`); return null; });
      if (comp) await work(comp, () => { const at = this.crowded ? -1 : todo.findLastIndex((job) => job.live); return at < 0 ? undefined : todo.splice(at, 1)[0]; });
    });
    this.stats.workers = 1 + extra.length;
    const jobs = [work(main, () => todo.shift()), ...extra];
    // When one browser fails the others stop at their next step, and the first failure is the one reported.
    for (const job of jobs) job.catch(() => stop.abort());
    const failed = (await Promise.allSettled(jobs)).filter((r) => r.status === 'rejected');
    if (signal?.aborted) throw signal.reason;
    if (failed.length) throw (failed.find((r) => r.reason !== stop.signal.reason) ?? failed[0]!).reason;
  }

  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closing = (async () => {
      sessions.delete(this);
      for (const child of this.children) child.kill();
      await this.photographsSaved();
      const browsers = [this.browser, this.stageBrowser, ...this.lanes.filter(Boolean).map((lane) => lane.then((comp) => comp.browser))];
      await Promise.allSettled([...browsers.map(async (browser) => { if (browser) await closeBrowser(await browser); }), this.server?.close()]);
      await Promise.allSettled([...this.scratch].map((path) => rm(path, { recursive: true, force: true })));
      await rm(this.runDir(), { recursive: true, force: true }).catch(() => {});
    })().finally(() => closing.delete(this.closing!));
    closing.add(this.closing);
    return this.closing;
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
    browser = await launch({ gpu: false, gl: options.gl, server: server.url });
    // What this page tries to reach is refused as in a render; what matters here is only what it says about the props.
    const page = await openPage(browser, `${server.url}/stage.html`, { note: () => {}, log: () => {} });
    await until(page, 'typeof window.__klValidate === "function"');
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
    await Promise.allSettled([browser && closeBrowser(browser), server?.close()]);
    await rm(work, { recursive: true, force: true });
  }
}
