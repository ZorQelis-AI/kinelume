// Runs in the browser: lays the video out, reports its structure and isolates elements for capture.
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { Props, VideoDefinition } from '../index';
import { checkFormat } from '../shared/format';
import { VideoContext, liveClock, seekers } from '../authoring/context';
import { seedOf } from '../shared/timeline';
import { sourceTime, type Speed } from '../shared/timemap';
import type { Clip, Finding, MotionSpec, RawDocument, RawLayer, RawPlane, RawScene, Rect, TextInfo } from '../shared/types';

/** Space around each frame so elements resting partly off screen can still be photographed. */
export const PAD = 256;

const PLANE = '[data-kl="plane"]';
const all = <T extends Element = HTMLElement>(root: ParentNode, selector: string) =>
  [...root.querySelectorAll<T>(selector)];
const specOf = <T,>(el: Element) => JSON.parse(el.getAttribute('data-kl-spec') ?? '{}') as T;

interface RenderClock { set(seconds: number, reseed: number): void; tick(): void; paint(): Promise<void> }
const clock = () => (window as unknown as { __klClock: RenderClock }).__klClock;

/** Moves a `<Video>` to the exact time of a frame; resolves once the browser has that frame. */
function seekVideo(v: HTMLVideoElement, t: number): Promise<void> {
  const from = Number(v.dataset.klFrom) || 0;
  const at = Number(v.dataset.klAt) || 0;
  const length = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : Infinity;
  let time = Math.max(0, sourceTime(Math.max(0, t - at), from, v.dataset.klSpeed ? JSON.parse(v.dataset.klSpeed) as Speed : 1));
  time = v.dataset.klLoop === '1' && Number.isFinite(length) ? time % length : Math.min(time, Math.max(0, length - 0.001));
  // Just inside the frame, not on its first instant: file times are rounded to microseconds or milliseconds, and a
  // moment that lands a hair before a frame shows the one before it.
  time = Math.min(time + 0.001, Math.max(0, length - 0.0005));
  // Nothing to wait for in a file that did not load; `collect` reports it.
  if (v.error || v.readyState < 1) return Promise.resolve();
  if (Math.abs(v.currentTime - time) < 0.0005 && !v.seeking) return Promise.resolve();
  return new Promise((done, fail) => {
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => { v.removeEventListener('seeked', finish); clearTimeout(timer); done(); };
    // Going on without it would put a wrong picture into the video.
    timer = setTimeout(() => { v.removeEventListener('seeked', finish); fail(new Error(`The footage ${decodeURIComponent(v.getAttribute('src') ?? '').replace(/^\/project\//, '').replace(/\?.*$/, '')} did not reach ${time.toFixed(2)} s within 30 seconds. Close other programs that use the disk or the graphics card, and render again.`)); }, 30_000);
    v.addEventListener('seeked', finish);
    v.currentTime = time;
  });
}

function baseCss(video: VideoDefinition) {
  const { colors, fonts } = video.theme;
  return `
  :root{--kl-bg:${colors.bg};--kl-surface:${colors.surface};--kl-text:${colors.text};--kl-muted:${colors.muted};
    --kl-accent:${colors.accent};--kl-accent2:${colors.accent2};--kl-display:${fonts.display};--kl-body:${fonts.body};--kl-mono:${fonts.mono};}
  *,*::before,*::after{box-sizing:border-box}
  html,body{margin:0;padding:0;background:transparent}
  ::-webkit-scrollbar{display:none}
  #root{position:relative;width:${video.width + PAD * 2}px;height:${video.height + PAD * 2}px}
  .kl-scene{position:absolute;left:${PAD}px;top:${PAD}px;width:${video.width}px;height:${video.height}px;
    visibility:hidden;color:var(--kl-text);font-family:var(--kl-body);-webkit-font-smoothing:antialiased}
  .kl-layer{position:absolute;inset:0}
  .kl-texture{inset:auto;left:0;top:0;overflow:hidden}
  .kl-clip{width:100%;height:100%;border:0;background:transparent;display:block}
  :where(clipPath,mask,pattern,marker){visibility:visible}
  h1,h2,h3,p{margin:0}`;
}

const scenes = () => all(document, '.kl-scene');

/**
 * What an SVG defines for others to refer to by name. The first of a name serves the whole page, so a drawing that two
 * scenes show takes its gradients and clips from the first of them, also while that one is hidden. Chrome keeps them
 * usable only in what is laid out, and draws what is in a clip, mask, pattern or marker only where it is not `hidden`
 * (hence the rule in `baseCss`).
 */
const DEFINITIONS = ['filter', 'linearGradient', 'radialGradient', 'clipPath', 'mask', 'pattern', 'marker'].map((name) => `${name}[id]`).join();

/** Markup with React's own ids numbered from one: React counts them over the whole video. */
function plainIds(markup: string): string {
  const known = new Map<string, string>();
  return markup.replace(/_r_[0-9a-z]+_|«r[0-9a-z]+»|:r[0-9a-z]+:/g, (id) => known.get(id) ?? (known.set(id, `#${known.size}`), known.get(id)!));
}

function relative(rect: DOMRect, origin: DOMRect): Rect {
  return [rect.left - origin.left, rect.top - origin.top, rect.width, rect.height];
}

function union(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  const x = Math.min(a[0], b[0]);
  const y = Math.min(a[1], b[1]);
  return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y];
}

function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a[0], b[0]);
  const y = Math.max(a[1], b[1]);
  return [x, y, Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - x), Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - y)];
}

const overlaps = (a: Rect, b: Rect) => {
  const r = intersect(a, b);
  return r[2] > 1 && r[3] > 1;
};

/** Elements belonging to `root`, leaving out nested planes and their contents. */
function own(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [root];
  const walk = (el: Element) => {
    for (const child of el.children) {
      if (child.matches(PLANE) || child.getAttribute('data-kl') === 'audio') continue;
      if (child instanceof HTMLElement || child instanceof SVGElement) {
        out.push(child as HTMLElement);
        if (!(child instanceof SVGSVGElement)) walk(child);
      }
    }
  };
  walk(root);
  return out;
}

const textNodes = (el: Element) =>
  [...el.childNodes].filter((n): n is Text => n.nodeType === Node.TEXT_NODE && !!n.textContent?.trim());

function paints(el: HTMLElement): boolean {
  const s = getComputedStyle(el);
  if (s.display === 'none' || s.visibility === 'collapse') return false;
  if (textNodes(el).length) return true;
  if (/^(img|svg|canvas|video|iframe|input|textarea)$/i.test(el.tagName)) return true;
  if (s.backgroundImage !== 'none' || !/rgba\(.*,\s*0\)|transparent/.test(s.backgroundColor)) return true;
  if (s.boxShadow !== 'none' || (s.borderStyle !== 'none' && parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth) > 0)) return true;
  return ['::before', '::after'].some((p) => !['none', 'normal'].includes(getComputedStyle(el, p).content));
}

/** Whether an element paints more than its letters: something that can stand between its text and what is behind it. */
function fills(el: HTMLElement): boolean {
  if (/^(img|svg|canvas|video|iframe|input|textarea)$/i.test(el.tagName)) return true;
  const s = getComputedStyle(el);
  if (s.display === 'none') return false;
  if (s.backgroundImage !== 'none' || !/rgba\(.*,\s*0\)|transparent/.test(s.backgroundColor)) return true;
  return ['::before', '::after'].some((p) => !['none', 'normal'].includes(getComputedStyle(el, p).content));
}

/** How far shadows and filters reach outside an element's box. */
function bleed(elements: HTMLElement[]): number {
  let pad = 24;
  for (const el of elements) {
    const s = getComputedStyle(el);
    const effects = [s.boxShadow, s.textShadow, s.filter].filter((v) => v !== 'none').join(' ');
    const lengths = (effects.replace(/(rgba?|color)\([^)]*\)/g, '').match(/-?[\d.]+px/g) ?? []).map((v) => Math.abs(parseFloat(v)));
    if (lengths.length) pad = Math.max(pad, Math.min(240, Math.max(...lengths) * 2.5));
    // Glyphs with tight line heights draw outside their line box.
    if (textNodes(el).length) pad = Math.max(pad, parseFloat(s.fontSize) * 0.35);
  }
  return pad;
}

function measure(el: HTMLElement, origin: DOMRect): { rect: Rect; box: Rect } {
  const elements = own(el);
  let bounds: Rect | null = null;
  for (const item of elements) {
    const r = item.getBoundingClientRect();
    if (r.width && r.height) bounds = union(bounds, relative(r, origin));
    for (const node of textNodes(item)) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) if (line.width) bounds = union(bounds, relative(line, origin));
    }
  }
  const box = relative(el.getBoundingClientRect(), origin);
  const b = bounds ?? box;
  const pad = bleed(elements);
  return { rect: [b[0] - pad, b[1] - pad, b[2] + pad * 2, b[3] + pad * 2], box };
}

/** Photographs begin and end on multiples of this many pixels, so that they are whole pixels in drafts too. */
const GRID = 4;

/** Clamp a capture rectangle to the photographable area and to whole pixels. */
function snap(rect: Rect, width: number, height: number): Rect {
  const r = intersect(rect, [-PAD, -PAD, width + PAD * 2, height + PAD * 2]);
  const x = Math.floor(r[0] / GRID) * GRID;
  const y = Math.floor(r[1] / GRID) * GRID;
  return [x, y, Math.max(GRID, Math.ceil((r[0] + r[2]) / GRID) * GRID - x), Math.max(GRID, Math.ceil((r[1] + r[3]) / GRID) * GRID - y)];
}

/** More boxes than this around one element are merged into their overlap. */
const MAX_CLIPS = 3;

/** The boxes that cut `el` off, nearest first; each belongs to the moving element that carries it. */
function clipsOf(el: HTMLElement, layer: Element, origin: DOMRect, idOf: (plane: HTMLElement) => string): Clip[] {
  const clips: Clip[] = [];
  for (let p = el.parentElement; p && p !== layer.parentElement; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    // Content is cut at the inside of the border.
    const r = p.getBoundingClientRect();
    const inner: Rect = [r.left - origin.left + p.clientLeft, r.top - origin.top + p.clientTop, p.clientWidth, p.clientHeight];
    // One direction can be left open.
    if (s.overflowX === 'visible') { inner[0] = -1e5; inner[2] = 2e5; }
    if (s.overflowY === 'visible') { inner[1] = -1e5; inner[3] = 2e5; }
    const radius = (corner: string, border: string) => {
      const [first = '0'] = corner.split(' ');
      const value = first.endsWith('%') ? (parseFloat(first) / 100) * Math.min(r.width, r.height) : parseFloat(first) || 0;
      return Math.max(0, Math.min(value, r.width / 2, r.height / 2) - (parseFloat(border) || 0));
    };
    const radii: Clip['radii'] = [
      radius(s.borderTopLeftRadius, s.borderTopWidth), radius(s.borderTopRightRadius, s.borderTopWidth),
      radius(s.borderBottomRightRadius, s.borderBottomWidth), radius(s.borderBottomLeftRadius, s.borderBottomWidth),
    ];
    const carrier = p.closest<HTMLElement>(PLANE);
    const plane = carrier && layer.contains(carrier) ? idOf(carrier) : null;
    const square = (clip: Clip) => clip.radii.every((v) => v === 0);
    const clip: Clip = { plane, rect: inner, radii };
    const same = clips.find((c) => c.plane === plane && square(c) && square(clip)) ?? (clips.length === MAX_CLIPS ? clips.find((c) => c.plane === plane) : undefined);
    if (same) same.rect = intersect(same.rect, inner);
    else if (clips.length < MAX_CLIPS) clips.push(clip);
  }
  return clips;
}

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
function rgba(color: string): [number, number, number, number] {
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
}

/**
 * Colours that the compositor draws with, as plain hex: what CSS understands (names, `oklch()`, `var(--kl-accent)`) means the
 * same in a backdrop or on a 3D material. Changes `value` in place; returns what is not a colour.
 */
function plainColours(value: unknown, within: Element): string[] {
  const wrong: string[] = [];
  const probe = within.appendChild(document.createElement('i'));
  const plain = (color: unknown, otherwise: string) => {
    if (typeof color === 'string' && /^#([\da-f]{3}|[\da-f]{6})$/i.test(color)) return color;
    probe.style.color = '';
    if (typeof color === 'string') probe.style.color = color;
    // A variable that does not exist leaves the element with the colour around it.
    const missing = typeof color === 'string' && /^var\(\s*(--[\w-]+)\s*\)$/.exec(color)?.[1];
    if (!probe.style.color || (missing && !getComputedStyle(probe).getPropertyValue(missing))) { wrong.push(String(color)); return otherwise; }
    return `#${rgba(getComputedStyle(probe).color).slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  };
  const walk = (thing: unknown) => {
    if (!thing || typeof thing !== 'object') return;
    for (const [key, v] of Object.entries(thing)) {
      const holder = thing as Record<string, unknown>;
      if (key === 'props') continue; // a model's or a world's own business
      if (key === 'colors' && Array.isArray(v)) holder[key] = v.map((c) => plain(c, '#808080'));
      else if (['color', 'inkColor', 'paper'].includes(key) && v !== undefined && typeof v !== 'object') holder[key] = plain(v, '#808080');
      else walk(v);
    }
  };
  walk(value);
  probe.remove();
  return wrong;
}

function textInfo(el: HTMLElement, origin: DOMRect): TextInfo | null {
  const holders = own(el).filter((e) => textNodes(e).length);
  if (!holders.length) return null;
  let rect: Rect | null = null;
  let content = '';
  let fontSize = Infinity;
  let longest = 0;
  let color: TextInfo['color'] = [0, 0, 0, 1];
  let clipped = false;
  const runs: NonNullable<TextInfo['runs']> = [];
  for (const holder of holders) {
    const style = getComputedStyle(holder);
    const text = textNodes(holder).map((n) => n.textContent!.trim()).join(' ');
    content += (content ? ' ' : '') + text;
    fontSize = Math.min(fontSize, parseFloat(style.fontSize));
    if (text.length > longest) { longest = text.length; color = rgba(style.color); }
    const box = relative(holder.getBoundingClientRect(), origin);
    for (const node of textNodes(holder)) {
      let held: Rect | null = null;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) {
        if (!line.width) continue;
        // A font's content area can be taller than its line box; measure what the layout reserves.
        const r = relative(line, origin);
        const top = Math.max(r[1], box[1]);
        const bottom = Math.min(r[1] + r[3], box[1] + box[3]);
        const fitted: Rect = bottom > top ? [r[0], top, r[2], bottom - top] : r;
        rect = union(rect, fitted);
        held = union(held, fitted);
      }
      // Each piece of text on its own: its own colour, size and rectangle, so a highlight or an icon between two pieces is not "behind" either.
      const piece = (node.textContent ?? '').trim();
      if (held && piece && runs.length < 24) {
        const owner = getComputedStyle(node.parentElement ?? holder);
        runs.push({ content: piece, fontSize: parseFloat(owner.fontSize), color: rgba(owner.color), rect: held });
      }
    }
    if (style.overflow !== 'visible' && (holder.scrollWidth > holder.clientWidth + 2 || holder.scrollHeight > holder.clientHeight + 2)) clipped = true;
  }
  if (!rect) return null;
  return { content, words: content.split(/\s+/).filter(Boolean).length, fontSize, color, rect, clipped, runs };
}

/** A problem with the props, at a path such as "rows.2.name". */
export interface PropsIssue { path: string; message: string }

class PropsError extends Error {
  constructor(readonly issues: PropsIssue[]) {
    super(issues.map((i) => `${i.path ? `${i.path}: ` : ''}${i.message}`).join('\n'));
  }
}

/** Defaults, then the given props over them; then the schema, then `calculate`. Throws PropsError. */
async function resolveProps(video: VideoDefinition, given: unknown): Promise<{ props: Props; format: Pick<VideoDefinition, 'width' | 'height' | 'fps' | 'theme'> }> {
  if (given !== undefined && (given === null || typeof given !== 'object' || Array.isArray(given))) {
    throw new PropsError([{ path: '', message: `props must be an object, not ${Array.isArray(given) ? 'an array' : given === null ? 'null' : typeof given}.` }]);
  }
  let props: Props = { ...video.props, ...(given as Props | undefined) };
  const schema = video.schema;
  if (schema && typeof schema === 'object' && '~standard' in schema) {
    const result = await schema['~standard'].validate(props);
    if (result.issues) {
      throw new PropsError(result.issues.map((issue) => ({
        path: (issue.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)).join('.'),
        message: issue.message,
      })));
    }
    props = result.value as Props;
  } else if (typeof schema === 'function') {
    try {
      props = schema(props);
    } catch (error) {
      throw new PropsError([{ path: '', message: (error as Error)?.message ?? String(error) }]);
    }
  }
  const format = { width: video.width, height: video.height, fps: video.fps, theme: video.theme, ...video.calculate?.(props) };
  try {
    checkFormat(format);
  } catch (error) {
    throw new PropsError([{ path: '', message: `calculate() gave an impossible format: ${(error as Error).message}` }]);
  }
  return { props, format };
}

/** Checks props without drawing anything: what a batch does for every row before rendering one. */
export async function validateProps(video: VideoDefinition, given: unknown): Promise<PropsIssue[]> {
  try {
    await resolveProps(video, given);
    return [];
  } catch (error) {
    if (error instanceof PropsError) return error.issues;
    return [{ path: '', message: (error as Error)?.message ?? String(error) }];
  }
}

const needsLive = (el: HTMLElement) =>
  own(el).some((e) => e.tagName === 'CANVAS' || e.tagName === 'VIDEO' || e.getAnimations().length > 0);

/**
 * Resolves when an image has arrived or failed. Not with `img.decode()`: Chrome finishes that only while the tab draws
 * frames, and this page may be behind another one, where it would wait for ever.
 */
const arrived = (img: HTMLImageElement) => new Promise<void>((done) => {
  if (img.complete) return done();
  img.addEventListener('load', () => done(), { once: true });
  img.addEventListener('error', () => done(), { once: true });
});

/** Waits for every picture of a page: images, and those that CSS and SVG bring in. */
async function picturesOf(doc: Document) {
  const wanted = new Set<string>();
  for (const el of all(doc, '*')) {
    for (const part of [undefined, '::before', '::after']) {
      const style = getComputedStyle(el, part);
      for (const value of [style.backgroundImage, style.maskImage, style.borderImageSource, style.listStyleImage, ...(part ? [style.content] : [])]) {
        if (value.includes('url(')) for (const m of value.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)) wanted.add(m[1]!);
      }
    }
  }
  for (const image of all<SVGElement>(doc, 'svg image')) wanted.add((image as SVGImageElement).href.baseVal);
  const extra = [...wanted].filter((url) => url && !url.startsWith('#')).map((url) => Object.assign(new Image(), { src: new URL(url, doc.baseURI).href }));
  for (const img of doc.images) {
    // Drawn together with the rest, never a frame later; and fetched though nobody scrolls to it.
    img.decoding = 'sync';
    img.loading = 'eager';
  }
  await Promise.all([...doc.images, ...extra].map(arrived));
}

export async function mount(definition: VideoDefinition, file = 'The file') {
  if (typeof definition?.render !== 'function') throw `${file} has no video: it must "export default defineVideo({ render: () => ... })".`;
  let resolved: Awaited<ReturnType<typeof resolveProps>>;
  try {
    resolved = await resolveProps(definition, (window as any).__klProps);
  } catch (error) {
    // Reported as invalid-props findings by the engine, not as a script error.
    if (error instanceof PropsError) (window as any).__klPropsIssues = error.issues;
    throw error;
  }
  const { props } = resolved;
  const video = { ...definition, ...resolved.format };
  const style = document.createElement('style');
  style.textContent = baseCss(video);
  document.head.prepend(style);

  const root = createRoot(document.getElementById('root')!, {
    onUncaughtError: (error) => { (window as any).__klError = String((error as Error)?.stack ?? error); },
  });
  const info = { width: video.width, height: video.height, fps: video.fps, theme: video.theme, props };
  flushSync(() => root.render(<VideoContext.Provider value={info}>{video.render(props)}</VideoContext.Provider>));

  await Promise.all(all<HTMLVideoElement>(document, 'video').map((v) =>
    v.readyState >= 1 || v.error ? Promise.resolve() : new Promise<void>((done) => {
      v.addEventListener('loadedmetadata', () => done(), { once: true });
      v.addEventListener('error', () => done(), { once: true });
    })));
  await Promise.all(all<HTMLIFrameElement>(document, 'iframe').map((frame) =>
    new Promise<void>((done) => {
      const ready = () => frame.contentDocument?.readyState === 'complete' && frame.contentDocument.URL !== 'about:blank';
      if (ready()) done();
      else frame.addEventListener('load', () => done(), { once: true });
    })));
  // The document of a page from elsewhere cannot be read; it was refused, and that is reported.
  const documents = [document, ...all<HTMLIFrameElement>(document, 'iframe').flatMap((f) => f.contentDocument ?? [])];
  for (const doc of documents) {
    await Promise.all([...doc.fonts].map((face) => face.load().catch(() => undefined)));
    await doc.fonts.ready;
    await picturesOf(doc);
  }

  const seekSync = (index: number, t: number): Promise<void>[] => {
    const scene = scenes()[index]!;
    // Seeded by the scene's name, not its place in the video, so moving a scene does not change its pictures.
    clock().set(t, seeds[index]! + Math.round(t * 1000));
    liveClock.time = t;
    flushSync(() => liveClock.listeners.forEach((listener) => listener()));
    for (const seeker of seekers) if (scene.contains(seeker.element)) seeker.seek(t);
    for (const animation of document.getAnimations()) {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      if (target && scene.contains(target)) {
        animation.pause();
        animation.currentTime = t * 1000;
      }
    }
    clock().tick();
    return all<HTMLVideoElement>(scene, 'video[data-kl-video]').map((v) => seekVideo(v, t));
  };

  const seeds = scenes().map((el) => seedOf(specOf<{ id: string }>(el).id));

  /** Moves a scene to local time `t` and waits until footage and the browser have caught up. */
  const seek = async (index: number, t: number) => {
    const pending = seekSync(index, t);
    if (pending.length) {
      await Promise.all(pending);
      await clock().paint();
    }
  };

  const watchers = new Map<string, { element: HTMLElement; observer: MutationObserver; dirty: boolean; stale?: boolean }>();
  const elements = new Map<string, { element: HTMLElement; kind: 'plane' | 'base' | 'texture' }>();

  function watch(id: string, element: HTMLElement) {
    const entry = { element, dirty: false, observer: new MutationObserver(() => { entry.dirty = true; }) };
    const options = { subtree: true, childList: true, attributes: true, characterData: true };
    entry.observer.observe(element, options);
    for (const frame of element.querySelectorAll('iframe')) {
      if (frame.contentDocument) entry.observer.observe(frame.contentDocument.documentElement, options);
    }
    watchers.set(id, entry);
  }

  /** Whether the element was mutated since the last call; also forgets those mutations. */
  const consume = (watcher: { observer: MutationObserver; dirty: boolean }) => {
    const mutated = watcher.observer.takeRecords().length > 0 || watcher.dirty;
    watcher.dirty = false;
    return mutated;
  };

  /**
   * Everywhere the live parts of some layers go: one pass over the scene's frames (at most 240 moments of it) for all
   * of them together. Moving layers are entered under the layer, moving elements under themselves.
   */
  function travel(index: number, seconds: number, layers: HTMLElement[], origin: DOMRect) {
    const paths = new Map<HTMLElement, Rect>();
    const moving = layers.flatMap((layer) => [
      ...(needsLive(layer) ? [layer] : []),
      ...all(layer, PLANE).filter((el) => specOf<MotionSpec>(el).live || needsLive(el)),
    ]);
    if (!moving.length) return paths;
    const steps = Math.max(1, Math.min(240, Math.round(seconds * video.fps)));
    for (let i = 0; i <= steps; i++) {
      seekSync(index, (seconds * i) / steps);
      for (const el of moving) {
        const painted = el.dataset.kl === 'layer' ? own(el).filter(paints).map((e) => relative(e.getBoundingClientRect(), origin)) : [measure(el, origin).rect];
        for (const rect of painted) paths.set(el, union(paths.get(el) ?? null, rect));
      }
    }
    seekSync(index, 0);
    return paths;
  }

  function collect(): RawDocument {
    const findings: Finding[] = [];
    const { width, height } = video;
    const readAudio = (el: Element) => specOf<RawDocument['audio'][number]>(el);

    const rawScenes: RawScene[] = scenes().map((sceneEl, index) => {
      const spec = specOf<Omit<RawScene, 'layers' | 'audio'>>(sceneEl);
      seekSync(index, 0);
      // Elements without an id are numbered within their scene, so a change elsewhere cannot rename them.
      all(sceneEl, PLANE).forEach((el, n) => { el.dataset.klId ??= `m${n + 1}`; });
      const origin = sceneEl.getBoundingClientRect();
      const nameOf = (el: HTMLElement) => `${spec.id}/${el.dataset.klId}`;
      const layerEls = all(sceneEl, '[data-kl="layer"],[data-kl="backdrop"],[data-kl="particles"],[data-kl="3d"]')
        .filter((el) => !el.parentElement!.closest('[data-kl="layer"]'));

      for (const child of sceneEl.children) {
        if (!child.hasAttribute('data-kl') && child.tagName !== 'STYLE') {
          findings.push({ level: 'error', code: 'outside-layer', scene: spec.id, message: `<${child.tagName.toLowerCase()}> sits directly in the scene and would not be drawn.`, fix: 'Wrap it in <Layer>.' });
        }
      }
      for (const el of all(sceneEl, PLANE)) {
        if (!el.closest('[data-kl="layer"]')) {
          findings.push({ level: 'error', code: 'outside-layer', scene: spec.id, element: el.dataset.klId, message: 'A moving element is not inside a <Layer>.', fix: 'Wrap it in <Layer>.' });
        }
      }

      const tail = specOf<{ transition: RawScene['transition'] }>(scenes()[index + 1] ?? sceneEl).transition?.duration ?? 0;
      const paths = travel(index, spec.duration + (index + 1 < scenes().length ? tail : 0), layerEls.filter((el) => el.dataset.kl === 'layer'), origin);

      const layers: RawLayer[] = layerEls.map((layerEl, order) => {
        if (layerEl.dataset.kl !== 'layer') {
          const drawn = specOf<RawLayer>(layerEl);
          for (const color of new Set(plainColours(drawn, sceneEl))) findings.push({ level: 'error', code: 'invalid-value', scene: spec.id, element: (drawn as { id?: string }).id, message: `"${color}" is not a colour, so grey is used.`, fix: 'Write colours as in CSS: #ff8800, tomato, rgb(255 136 0), oklch(0.75 0.17 60), var(--kl-accent).' });
          return drawn;
        }
        const { id = `layer${order + 1}`, texture } = specOf<{ id?: string; texture: boolean }>(layerEl);
        const planes: RawPlane[] = [];
        const planeEls = all(layerEl, PLANE);

        for (const v of all<HTMLVideoElement>(layerEl, 'video')) {
          if (v.error) {
            findings.push({ level: 'error', code: 'missing-asset', scene: spec.id, element: id, message: `Video did not load: ${v.getAttribute('src')}`, fix: 'Check the path. H.264 MP4 plays in Chrome and Edge.' });
          }
        }
        for (const img of all<HTMLImageElement>(layerEl, 'img')) {
          if (img.complete && !img.naturalWidth) {
            findings.push({ level: 'error', code: 'missing-asset', scene: spec.id, element: id, message: `Image did not load: ${img.getAttribute('src')}` });
          }
        }
        for (const el of [layerEl, ...all(layerEl, '*')]) {
          const s = getComputedStyle(el);
          const unsupported = s.backdropFilter !== 'none' ? 'backdrop-filter' : s.mixBlendMode !== 'normal' ? 'mix-blend-mode' : null;
          if (unsupported) {
            findings.push({ level: 'warning', code: 'cross-plane-css', scene: spec.id, element: id, message: `${unsupported} only sees content inside its own plane.`, fix: 'Use the `blend` prop, or put both sides in one <Live> or <HtmlClip>.' });
            break;
          }
        }

        if (texture) {
          const planeId = `${spec.id}/${id}`;
          const box = relative(layerEl.getBoundingClientRect(), origin);
          const live = planeEls.length > 0 || needsLive(layerEl);
          elements.set(planeId, { element: layerEl, kind: 'texture' });
          if (live) watch(planeId, layerEl);
          planes.push({ id: planeId, parent: null, isBase: true, spec: {}, rect: snap(box, width, height), box, clips: [], live, solid: true, text: null });
          return { kind: 'html', id, texture, planes };
        }

        const staticPaint = own(layerEl).filter(paints);
        if (staticPaint.length) {
          const planeId = `${spec.id}/${id}:base`;
          let bounds: Rect | null = null;
          for (const el of staticPaint) bounds = union(bounds, relative(el.getBoundingClientRect(), origin));
          const box = bounds!;
          const live = needsLive(layerEl);
          // A CSS animation can carry it far from where it is at the start.
          const everywhere = paths.get(layerEl) ? union(box, paths.get(layerEl)!) : box;
          const pad = bleed(staticPaint);
          const rect = snap([everywhere[0] - pad, everywhere[1] - pad, everywhere[2] + pad * 2, everywhere[3] + pad * 2], width, height);
          elements.set(planeId, { element: layerEl, kind: 'base' });
          if (live) watch(planeId, layerEl);
          planes.push({ id: planeId, parent: null, isBase: true, spec: {}, rect, box, clips: [], live, solid: staticPaint.some((el) => fills(el)), text: textInfo(layerEl, origin) });
        }

        const seen: { el: HTMLElement; rect: Rect }[] = [];
        for (const el of planeEls) {
          const motion = specOf<MotionSpec>(el);
          const planeId = nameOf(el);
          const parentEl = el.parentElement!.closest<HTMLElement>(PLANE);
          const live = !!motion.live || needsLive(el);
          let { rect, box } = measure(el, origin);
          if (live) {
            // A live element may move itself, so cover everywhere it goes.
            if (paths.get(el)) rect = union(rect, paths.get(el)!);
            watch(planeId, el);
          }
          elements.set(planeId, { element: el, kind: 'plane' });
          seen.push({ el, rect: box });
          planes.push({
            id: planeId,
            parent: parentEl && layerEl.contains(parentEl) ? nameOf(parentEl) : null,
            isBase: false,
            spec: motion,
            rect: snap(rect, width, height),
            box,
            clips: clipsOf(el, layerEl, origin, nameOf),
            live,
            solid: own(el).some((e) => fills(e)),
            text: textInfo(el, origin),
          });
        }

        // Static content is drawn under moving elements; say so when that would change the picture.
        const hidden = staticPaint.find((el) => el !== layerEl && seen.some((p) =>
          !el.contains(p.el) && (p.el.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          overlaps(relative(el.getBoundingClientRect(), origin), p.rect)));
        if (hidden) {
          findings.push({ level: 'warning', code: 'static-above-motion', scene: spec.id, element: id, message: `Static <${hidden.tagName.toLowerCase()}> overlaps an earlier moving element and will be drawn under it.`, fix: 'Wrap it in <Motion> or move it to a later <Layer>.' });
        }
        return { kind: 'html', id, texture: false, planes };
      });

      return { ...spec, layers, audio: all(sceneEl, '[data-kl="audio"]').map(readAudio) };
    });

    // Of two definitions with one name Chrome uses the first, for both. That is right when they are the same drawing twice.
    const defined = new Map<string, Element>();
    for (const el of all<Element>(document, DEFINITIONS)) {
      const first = defined.get(el.id);
      if (!first) { defined.set(el.id, el); continue; }
      if (plainIds(first.outerHTML) === plainIds(el.outerHTML)) continue;
      const [one, two] = [first, el].map((d) => (d.closest('.kl-scene') ? specOf<{ id: string }>(d.closest('.kl-scene')!).id : undefined));
      if (findings.some((f) => f.code === 'duplicate-id' && f.element === `#${el.id}`)) continue;
      findings.push({ level: 'warning', code: 'duplicate-id', scene: two, element: `#${el.id}`, message: `Two different <${el.tagName}> are called "${el.id}"${one === two ? '' : ` (the first is in scene "${one}")`}, and the first is used for both.`, fix: 'Give each a name of its own, for example with useId() of React.' });
    }

    const rootAudio = all(document, '[data-kl="audio"]').filter((el) => !el.closest('.kl-scene')).map(readAudio);
    if (!rawScenes.length) findings.push({ level: 'error', code: 'no-scenes', message: 'The video has no <Scene>.' });
    const names = Object.keys(video.theme.colors) as (keyof typeof video.theme.colors)[], drawn = { colors: names.map((name) => video.theme.colors[name]) };
    for (const color of plainColours(drawn, document.body)) findings.push({ level: 'error', code: 'invalid-value', message: `"${color}" in the theme is not a colour, so grey is used.`, fix: 'Write colours as in CSS: #ff8800, tomato, rgb(255 136 0), oklch(0.75 0.17 60).' });
    const theme = { ...video.theme, colors: Object.fromEntries(names.map((name, i) => [name, drawn.colors[i]!])) as typeof video.theme.colors };
    return { width, height, fps: video.fps, theme, scenes: rawScenes, audio: rootAudio, findings };
  }

  const touched: [HTMLElement, string, string, string][] = [];
  const set = (el: HTMLElement, property: string, value: string) => {
    touched.push([el, property, el.style.getPropertyValue(property), el.style.getPropertyPriority(property)]);
    el.style.setProperty(property, value, 'important');
  };

  /** Of the given live planes, those whose pixels may differ from the last photograph. */
  function changed(ids: string[]): string[] {
    return ids.filter((id) => {
      const watcher = watchers.get(id);
      if (!watcher) return true;
      const mutated = consume(watcher) || watcher.stale;
      watcher.stale = false;
      return mutated || needsLive(watcher.element);
    });
  }

  let shown = '';
  /**
   * Leaves out of the page's painting all scenes but these: with a film of twelve scenes that is most of the work of
   * every photograph. Nothing in them is lost, as it would be with `display: none`, except what others refer to by name:
   * scenes that define such things stay. For the page that elements are drawn from.
   */
  function only(indices: number[]) {
    const wanted = indices.join();
    if (wanted === shown) return;
    shown = wanted;
    scenes().forEach((el, i) => { if (indices.includes(i) || el.querySelector(DEFINITIONS)) el.style.removeProperty('content-visibility'); else el.style.setProperty('content-visibility', 'hidden'); });
  }

  /**
   * Shows one element by itself, or several that do not touch each other. With `knockOut`, an element keeps its own fills
   * but its text becomes invisible (for contrast checks).
   */
  function isolate(ids: string | string[], knockOut = false) {
    const entries = [ids].flat().map((id) => { const entry = elements.get(id); if (!entry) throw new Error(`Unknown plane ${id}`); return entry; });
    // Keep content changes that have not been photographed yet; isolation itself is not one.
    for (const watcher of watchers.values()) if (consume(watcher)) watcher.stale = true;
    restore();
    for (const { element, kind } of entries) {
      set(element, 'visibility', 'visible');
      if (kind !== 'texture') for (const nested of all(element, PLANE)) if (!entries.some((e) => e.element === nested)) set(nested, 'visibility', 'hidden');
    }
    // Hidden is not enough for an SVG filter that makes its own picture (feTurbulence, feFlood, feImage): Chrome paints it all
    // the same. Everything beside the elements is made see-through as well; what is around one cannot be, or it would go too.
    const clear = (within: ParentNode, selector: string) => {
      for (const other of all(within, selector)) {
        if (entries.some(({ element }) => other.contains(element))) { if (selector !== PLANE) clear(other, selector === '.kl-scene' ? '.kl-layer' : PLANE); }
        else if (!entries.some(({ element, kind }) => kind === 'texture' && element.contains(other))) set(other, 'opacity', '0');
      }
    };
    clear(document, '.kl-scene');
    for (const { element, kind } of entries) prepareOne(element, kind, knockOut);
  }

  function prepareOne(element: HTMLElement, kind: 'plane' | 'base' | 'texture', knockOut: boolean) {
    // The compositor cuts it off itself (see clipsOf), so photograph the element whole.
    if (kind === 'plane') for (let p = element.parentElement; p && !p.classList.contains('kl-scene'); p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      // `overflow` also decides how a box is laid out; hold that where it was.
      if (s.display === 'block') set(p, 'display', 'flow-root');
      if (s.minWidth === 'auto') set(p, 'min-width', '0');
      if (s.minHeight === 'auto') set(p, 'min-height', '0');
      set(p, 'overflow', 'visible');
    }
    if (knockOut) {
      for (const el of [element, ...all<HTMLElement>(element, '*')]) {
        if (!(el instanceof HTMLElement)) continue;
        // Text of nested planes is already hidden; what is left belongs to this plane or, for a layer, to the layer itself.
        if (el.closest(`${PLANE}, [data-kl="layer"]`) !== element) continue;
        const clip = getComputedStyle(el);
        // Gradient text is a background clipped to the letters: drop the background too.
        if (clip.getPropertyValue('background-clip') === 'text' || clip.getPropertyValue('-webkit-background-clip') === 'text') set(el, 'background-image', 'none');
        set(el, 'color', 'transparent');
        set(el, '-webkit-text-fill-color', 'transparent');
        set(el, 'text-shadow', 'none');
        set(el, '-webkit-text-stroke', '0');
      }
    }
  }

  function restore() {
    for (const [el, property, value, priority] of touched.splice(0).reverse()) {
      if (value) el.style.setProperty(property, value, priority);
      else el.style.removeProperty(property);
    }
    // Isolating and restoring are not content changes.
    for (const watcher of watchers.values()) consume(watcher);
  }

  /** The style rules that can touch a scene, so that editing one scene's styles leaves the others' photographs valid. */
  function stylesFor(scene: Element): string {
    const above: Element[] = [];
    for (let el: Element | null = scene; el; el = el.parentElement) above.push(el);
    const touches = (selector: string) => {
      // Pseudo-elements never match an element; what carries them does.
      const bare = selector.replace(/::[\w-]+(\([^)]*\))?|:(before|after|first-line|first-letter)\b/g, '').replace(/(^|,|[\s>+~])(?=\s*(,|$))/g, '$1*');
      try { return above.some((el) => el.matches(bare)) || !!scene.querySelector(bare); } catch { return true; }
    };
    const read = (rules: CSSRuleList): string => [...rules].map((rule) => {
      if (rule instanceof CSSStyleRule) return touches(rule.selectorText) ? rule.cssText : '';
      if (rule instanceof CSSGroupingRule) {
        const inner = read(rule.cssRules);
        return inner && `${rule.cssText.slice(0, rule.cssText.indexOf('{'))}{${inner}}`;
      }
      return rule.cssText;
    }).join('');
    // A stylesheet from another origin cannot be read; its address stands in for it.
    return [...document.styleSheets].map((sheet) => { try { return read(sheet.cssRules); } catch { return sheet.href ?? ''; } }).join('');
  }

  /** Markup and styles of a scene, used to decide whether cached photographs are still valid. */
  function fingerprint(index: number): string {
    seekSync(index, 0);
    const scene = scenes()[index]!;
    const frames = all<HTMLIFrameElement>(scene, 'iframe').map((f) => f.contentDocument?.documentElement.outerHTML ?? '');
    const styles = stylesFor(scene), used = scene.outerHTML + styles;
    // Gradients, clips and filters that it takes from another scene are part of its picture.
    const borrowed = all<Element>(document, DEFINITIONS).filter((el) => !scene.contains(el) && used.includes(`#${el.id}`) && document.getElementById(el.id) === el);
    return plainIds(scene.outerHTML + borrowed.map((el) => el.outerHTML).join('')) + frames.join('') + styles;
  }

  /** The text of an element as laid out at time `t` (live elements move their text around). */
  const textAt = async (id: string, index: number, t: number) => {
    const entry = elements.get(id);
    if (!entry) return null;
    restore();
    await seek(index, t);
    return textInfo(entry.element, scenes()[index]!.getBoundingClientRect());
  };

  /** One round trip per frame: put the page back, move to the time, and say which live planes changed. */
  const prepare = async (index: number, t: number, ids: string[]) => {
    restore();
    await seek(index, t);
    return changed(ids);
  };

  (window as any).__kl = { collect, seek, prepare, textAt, changed, isolate, only, restore, fingerprint, size: { width: video.width, height: video.height }, props };
}
