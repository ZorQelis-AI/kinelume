// Runs in the browser: lays the video out, reports its structure and isolates elements for capture.
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { Props, VideoDefinition } from '../index';
import { checkFormat } from '../shared/format';
import { VideoContext, liveClock, seekers } from '../authoring/context';
import type { Finding, MotionSpec, RawDocument, RawLayer, RawPlane, RawScene, Rect, TextInfo } from '../shared/types';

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
  let time = from + Math.max(0, t - at);
  time = v.dataset.klLoop === '1' && Number.isFinite(length) ? time % length : Math.min(time, Math.max(0, length - 0.001));
  if (Math.abs(v.currentTime - time) < 0.0005 && !v.seeking) return Promise.resolve();
  return new Promise((done) => {
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => { v.removeEventListener('seeked', finish); clearTimeout(timer); done(); };
    timer = setTimeout(finish, 5000);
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
  h1,h2,h3,p{margin:0}`;
}

const scenes = () => all(document, '.kl-scene');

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

/** Clamp a capture rectangle to the photographable area and to whole pixels. */
function snap(rect: Rect, width: number, height: number): Rect {
  const r = intersect(rect, [-PAD, -PAD, width + PAD * 2, height + PAD * 2]);
  const x = Math.floor(r[0]);
  const y = Math.floor(r[1]);
  return [x, y, Math.max(1, Math.ceil(r[0] + r[2]) - x), Math.max(1, Math.ceil(r[1] + r[3]) - y)];
}

function clipOf(el: HTMLElement, layer: Element, origin: DOMRect): Rect | null {
  let clip: Rect | null = null;
  for (let p = el.parentElement; p && p !== layer.parentElement; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
      const r = relative(p.getBoundingClientRect(), origin);
      clip = clip ? intersect(clip, r) : r;
    }
  }
  return clip;
}

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
function rgba(color: string): [number, number, number, number] {
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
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

export async function mount(definition: VideoDefinition) {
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
  const documents = [document, ...all<HTMLIFrameElement>(document, 'iframe').map((f) => f.contentDocument!)];
  for (const doc of documents) {
    await Promise.all([...doc.fonts].map((face) => face.load().catch(() => undefined)));
    await doc.fonts.ready;
    await Promise.all([...doc.images].map((img) => img.decode().catch(() => undefined)));
  }

  const seekSync = (index: number, t: number): Promise<void>[] => {
    const scene = scenes()[index]!;
    clock().set(t, index * 1_000_003 + Math.round(t * 1000));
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

  function collect(): RawDocument {
    const findings: Finding[] = [];
    const { width, height } = video;
    const readAudio = (el: Element) => specOf<RawDocument['audio'][number]>(el);

    const rawScenes: RawScene[] = scenes().map((sceneEl, index) => {
      const spec = specOf<Omit<RawScene, 'layers' | 'audio'>>(sceneEl);
      seekSync(index, 0);
      const origin = sceneEl.getBoundingClientRect();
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

      const layers: RawLayer[] = layerEls.map((layerEl) => {
        if (layerEl.dataset.kl !== 'layer') return specOf<RawLayer>(layerEl);
        const { id, texture } = specOf<{ id: string; texture: boolean }>(layerEl);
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
          planes.push({ id: planeId, parent: null, isBase: true, spec: {}, rect: snap(box, width, height), box, clip: null, live, text: null });
          return { kind: 'html', id, texture, planes };
        }

        const staticPaint = own(layerEl).filter(paints);
        if (staticPaint.length) {
          const planeId = `${spec.id}/${id}:base`;
          let bounds: Rect | null = null;
          for (const el of staticPaint) bounds = union(bounds, relative(el.getBoundingClientRect(), origin));
          const pad = bleed(staticPaint);
          const rect = snap([bounds![0] - pad, bounds![1] - pad, bounds![2] + pad * 2, bounds![3] + pad * 2], width, height);
          const live = needsLive(layerEl);
          elements.set(planeId, { element: layerEl, kind: 'base' });
          if (live) watch(planeId, layerEl);
          planes.push({ id: planeId, parent: null, isBase: true, spec: {}, rect, box: bounds!, clip: null, live, text: textInfo(layerEl, origin) });
        }

        const seen: { el: HTMLElement; rect: Rect }[] = [];
        for (const el of planeEls) {
          const motion = specOf<MotionSpec>(el);
          const planeId = `${spec.id}/${el.dataset.klId}`;
          const parentEl = el.parentElement!.closest<HTMLElement>(PLANE);
          const live = !!motion.live || needsLive(el);
          let { rect, box } = measure(el, origin);
          if (live) {
            // A live element may move itself, so cover everywhere it goes.
            for (let t = 0; t <= spec.duration; t += 0.2) {
              seekSync(index, t);
              rect = union(rect, measure(el, origin).rect);
            }
            seekSync(index, 0);
            watch(planeId, el);
          }
          elements.set(planeId, { element: el, kind: 'plane' });
          seen.push({ el, rect: box });
          planes.push({
            id: planeId,
            parent: parentEl && layerEl.contains(parentEl) ? `${spec.id}/${parentEl.dataset.klId}` : null,
            isBase: false,
            spec: motion,
            rect: snap(rect, width, height),
            box,
            clip: clipOf(el, layerEl, origin),
            live,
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

    const rootAudio = all(document, '[data-kl="audio"]').filter((el) => !el.closest('.kl-scene')).map(readAudio);
    if (!rawScenes.length) findings.push({ level: 'error', code: 'no-scenes', message: 'The video has no <Scene>.' });
    return { width, height, fps: video.fps, theme: video.theme, scenes: rawScenes, audio: rootAudio, findings };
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

  /** With `knockOut`, the element keeps its own fills but its text becomes invisible (for contrast checks). */
  function isolate(id: string, knockOut = false) {
    const entry = elements.get(id);
    if (!entry) throw new Error(`Unknown plane ${id}`);
    const { element, kind } = entry;
    // Keep content changes that have not been photographed yet; isolation itself is not one.
    for (const watcher of watchers.values()) if (consume(watcher)) watcher.stale = true;
    restore();
    set(element, 'visibility', 'visible');
    if (kind !== 'texture') for (const nested of all(element, PLANE)) set(nested, 'visibility', 'hidden');
    // The compositor applies rectangular clipping itself, so photograph the element whole.
    for (let p = element.parentElement; p && !p.classList.contains('kl-scene'); p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflow !== 'visible' && parseFloat(s.borderTopLeftRadius) === 0) set(p, 'overflow', 'visible');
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

  /** Markup and styles of a scene, used to decide whether cached photographs are still valid. */
  function fingerprint(index: number): string {
    seekSync(index, 0);
    const scene = scenes()[index]!;
    // A stylesheet from another origin cannot be read; its address stands in for it.
    const css = [...document.styleSheets].map((sheet) => {
      try { return [...sheet.cssRules].map((r) => r.cssText).join(''); } catch { return sheet.href ?? ''; }
    }).join('');
    const frames = all<HTMLIFrameElement>(scene, 'iframe').map((f) => f.contentDocument?.documentElement.outerHTML ?? '');
    return scene.outerHTML + frames.join('') + css;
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

  (window as any).__kl = { collect, seek, prepare, textAt, changed, isolate, restore, fingerprint, size: { width: video.width, height: video.height } };
}
