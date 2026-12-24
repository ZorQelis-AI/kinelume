// The compositor page from the engine's side: which scenes it holds, and what it is asked to do.
import type { Browser, CDPSession, Page } from 'puppeteer-core';
import type { MemoryReport } from '../compositor/memory';
import type { Finding, LiveFrame, Measurement, ModelReport, VideoDoc } from '../shared/types';
import { SessionError } from './errors';

export interface Photo { plane: string; url: string }
export interface CompositorSettings {
  scale: number;
  motionBlur: number;
  token: string;
  transparent: boolean;
  /** For comparisons: every pixel of a 3D scene gets every sample (see compositor/gather.ts). */
  thorough?: boolean;
}

/** Bytes a page may have sent before what it sent is freed (see `sent`). */
const SENT_LIMIT = 400e6;
/** Scenes stay loaded, for coming back to, while the page holds less than this on the graphics card. */
const KEEP_BYTES = 900e6;
/** Space around each scene on the stage page (matches PAD in stage/runtime). */
export const PAD = 256;

/** Calls into the page; its functions are described in compositor/main.ts. */
const call = <T>(page: Page, name: string, ...args: unknown[]) =>
  page.evaluate((n, a) => (window as any).__comp[n](...(a as unknown[])), name, args as any) as Promise<T>;

export class CompositorPage {
  /** Scenes held by the page: their size, and when they were last used. */
  private held = new Map<number, { used: number }>();
  /** Drop every scene that is not on screen: what a render does once the graphics card has been full. */
  lean = false;
  private clock = 0;
  private pending = 0;
  width = 0;
  height = 0;
  gpu = '';

  private constructor(readonly page: Page, private heap: CDPSession, private doc: VideoDoc, private scale: number, private findings: () => Finding[], readonly browser: Browser) {}

  static async create(page: Page, browser: Browser, doc: VideoDoc, settings: CompositorSettings, scripts: Iterable<string>, findings: () => Finding[]) {
    const comp = new CompositorPage(page, await page.createCDPSession(), doc, settings.scale, findings, browser);
    await page.evaluate((d, o) => (window as any).__setup(d, o), doc as any, settings as any);
    await comp.check();
    for (const url of scripts) await page.addScriptTag({ url });
    [comp.width, comp.height, comp.gpu] = (await page.evaluate('[__comp.width, __comp.height, __comp.gpu]')) as [number, number, string];
    return comp;
  }

  /** Stops with a `gpu` finding when the graphics driver has reported a problem. */
  async check() {
    const errors = (await this.page.evaluate('window.__comp.errors()')) as string[];
    if (errors.length) throw new SessionError([...this.findings(), ...errors.map((message): Finding => ({ level: 'error', code: 'gpu', message }))]);
  }

  /** Prepares to draw elements in the page. Returns '' when it can, otherwise why not. */
  openLive() {
    return call<string>(this.page, 'openLive', PAD).catch((error: Error) => error.message.split('\n')[0]!);
  }

  holds(scene: number) {
    const known = this.held.get(scene);
    if (known) known.used = ++this.clock;
    return !!known;
  }

  /** Loads a scene, first dropping ones that are not in use when memory is short. Returns the files its worlds loaded. */
  async load(scene: number, photos: Photo[], inUse: number[]): Promise<string[]> {
    const size = (index: number) => this.doc.scenes[index]!.layers.reduce((sum, l) => sum + (l.kind === '3d' ? 60e6
      : l.kind === 'html' ? l.planes.reduce((n, p) => n + p.rect[2] * p.rect[3] * (p.capture.scale * this.scale) ** 2 * 4 * 1.34, 0) : 0), 0);
    const coming = size(scene);
    for (const [index] of [...this.held].sort((a, b) => a[1].used - b[1].used)) {
      if (!this.lean && (await call<number>(this.page, 'bytes')) + coming <= KEEP_BYTES) break;
      if (!inUse.includes(index)) await this.unload(index);
    }
    const files = await call<string[]>(this.page, 'loadScene', scene, photos).catch((error: Error) => {
      const message = error.message.split('\n')[0]!;
      throw new SessionError([...this.findings(), { level: 'error', code: 'world', scene: this.doc.scenes[scene]!.id, message, fix: 'Check the world file and the paths it loads.' }]);
    });
    await this.check();
    this.held.set(scene, { used: ++this.clock });
    return files;
  }

  async unload(scene: number) {
    if (this.held.delete(scene)) await call(this.page, 'unloadScene', scene);
  }

  setPhotos(photos: Photo[]) { return photos.length ? call<void>(this.page, 'setPhotos', photos) : Promise.resolve(); }
  prefetch(urls: string[]) { return urls.length ? call<void>(this.page, 'prefetch', urls) : Promise.resolve(); }
  drawLive(frame: LiveFrame) { return call<number>(this.page, 'drawLive', frame); }
  photograph(scene: number, items: { plane: string; key: string }[]) { return call<void>(this.page, 'photograph', scene, items); }
  /** Resolves once the photographs taken in this page are in the cache. */
  saved() { return call<void>(this.page, 'saved'); }
  putBack() { return call<void>(this.page, 'putBack'); }
  knockOut(plane: string, scene: number, t: number) { return call<void>(this.page, 'knockOut', plane, scene, t); }
  /** `quick`: only to be measured, with few samples of 3D. */
  renderFrame(frame: number, hide: string[] = [], quick = false) { return call<void>(this.page, 'renderFrame', frame, hide, quick); }
  measure(rect: [number, number, number, number] | null) { return call<Measurement>(this.page, 'measure', rect); }
  tile(index: number, count: number, columns: number, width: number, label: string) { return call<void>(this.page, 'tile', index, count, columns, width, label); }
  async sheet() { return Buffer.from(await call<string>(this.page, 'sheet'), 'base64'); }
  memory() { return call<MemoryReport>(this.page, 'memory'); }
  models(scene: number) { return call<{ src: string; report: ModelReport }[]>(this.page, 'models', scene); }
  async picture(type = 'image/png', quality = 0.9) { return Buffer.from(await call<string>(this.page, 'picture', type, quality), 'base64'); }

  startSegment(mode: string | null, name: string, bitrate: number | null) { return call<void>(this.page, 'startSegment', mode, name, bitrate); }
  encodeRange(from: number, to: number, photos: Photo[][], live: LiveFrame[]) { return call<number>(this.page, 'encodeRange', from, to, photos, live); }
  finishSegment() { return call<void>(this.page, 'finishSegment'); }
  abortSegment() { return call<void>(this.page, 'abortSegment').catch(() => {}); }
  sendRange(name: string, format: string, from: number, to: number, photos: Photo[][], live: LiveFrame[]) { return call<number>(this.page, 'sendRange', name, format, from, to, photos, live); }
  flushRaw() { return call<void>(this.page, 'flushRaw'); }

  /**
   * Counts what the page has sent and frees it now and then. Chrome stores a sent Blob until the page's garbage
   * collector runs, which a page with a small heap rarely does; after about 2 GB every further send fails.
   */
  async sent(bytes: number) {
    this.pending += bytes;
    if (this.pending < SENT_LIMIT) return;
    this.pending = 0;
    await this.heap.send('HeapProfiler.collectGarbage');
  }
}
