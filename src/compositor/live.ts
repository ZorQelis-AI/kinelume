// Drawing elements in place, without a screenshot, a PNG or a second browser.
//
// Chrome's HTML-in-canvas draws an element of this page into a canvas. A copy of the stage page sits in a frame inside a
// drawable canvas; each element is isolated there exactly as it is for a photograph and drawn from there. Live elements
// are drawn for every frame they change in, at the size and on the pixels they have on screen, so their text is as sharp
// as Chrome can make it. Still elements are photographed the same way, once.
import type { LiveFrame, PlaneDoc, Rect, VideoDoc } from '../shared/types';
import type { Placed, Planes } from './planes';

/** Where an element is drawn: the scene's point (left, top) lands on the canvas' corner, `x` and `y` pixels per CSS pixel. */
interface Framing { left: number; top: number; x: number; y: number; width: number; height: number }

export function createLive(doc: VideoDoc, planes: Planes, width: number, height: number, draft: number) {
  let page: { host: HTMLCanvasElement; frame: HTMLIFrameElement; win: any; pad: number } | null = null;
  const images = new Map<string, HTMLCanvasElement>();
  /** How each element was last drawn; it is drawn again when that changes, or when its content does. */
  const drawn = new Map<string, string>();
  const all = new Map(doc.scenes.flatMap((s) => s.layers.flatMap((l) => (l.kind === 'html' ? l.planes.map((p) => [p.id, { plane: p, scene: s, layer: l }] as const) : []))));
  const output = width / doc.width;

  /** Opens the copy of the stage page. Returns '' when elements can be drawn here, otherwise why not. */
  async function open(pad: number): Promise<string> {
    if (page) return '';
    if (typeof (CanvasRenderingContext2D.prototype as any).drawElementImage !== 'function' || typeof (HTMLCanvasElement.prototype as any).requestPaint !== 'function') {
      return 'this browser cannot draw elements into a canvas';
    }
    const host = document.createElement('canvas');
    host.setAttribute('layoutsubtree', '');
    host.setAttribute('content', 'drawable');
    host.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
    // Large enough for a full frame and every photograph from the start, so that it is not resized while drawing.
    const sizes = [...all.values()].map(({ plane: { rect, capture } }) => [rect[2] * capture.scale * draft, rect[3] * capture.scale * draft] as const);
    host.width = Math.ceil(Math.max(width + 256, ...sizes.map(([w]) => w)));
    host.height = Math.ceil(Math.max(height + 256, ...sizes.map(([, h]) => h)));
    const frame = document.createElement('iframe');
    frame.setAttribute('drawable', '');
    frame.style.cssText = `display:block;width:${doc.width + 2 * pad}px;height:${doc.height + 2 * pad}px;border:0;background:transparent`;
    host.appendChild(frame);
    document.body.appendChild(host);
    const fail = (why: string) => { host.remove(); return why; };
    const loaded = new Promise((done) => frame.addEventListener('load', done, { once: true }));
    frame.src = '/stage.html';
    await loaded;
    const win = frame.contentWindow as any;
    for (const end = performance.now() + 60_000; !win.__klReady && !win.__klError && performance.now() < end;) await new Promise((done) => setTimeout(done, 5));
    if (!win.__klReady) return fail(`the live page did not load (${win.__klError ?? 'timed out'})`);
    const raw = win.__kl.collect() as { scenes: { layers: { kind: string; planes?: { id: string; rect: Rect }[] }[] }[] };
    const rects = new Map(raw.scenes.flatMap((s) => s.layers.flatMap((l) => (l.planes ?? []).map((p) => [p.id, p.rect] as const))));
    // The frame is larger than the stage page's window (vw, vh and media queries see a different size): if that moved
    // anything, drawing here would not match the document.
    for (const [id, { plane }] of all) {
      const rect = rects.get(id);
      if (!rect || rect.some((v, i) => Math.abs(v - plane.rect[i]!) > 0.5)) return fail(`the layout of ${id} depends on the window size`);
    }
    page = { host, frame, win, pad };
    return '';
  }

  const painted = (host: HTMLCanvasElement) => new Promise<void>((resolve, reject) => {
    const ask = () => (host as any).requestPaint();
    // Asked again now and then: on a busy computer a request can be lost, and everything waits for it.
    const again = setInterval(ask, 400), stop = () => { clearInterval(again); clearTimeout(timer); };
    const timer = setTimeout(() => { stop(); reject(new Error('The live page was not painted within 5 seconds.')); }, 5000);
    host.addEventListener('paint', () => { stop(); resolve(); }, { once: true });
    ask();
  });

  /** Has elements painted, apart from everything else; they must not touch each other. */
  async function paint(ids: string[], frames: Framing[], knockOut: boolean) {
    const { host, win } = page!;
    // Resizing the canvas drops what its children last painted, so it comes before the paint that is drawn.
    const wide = Math.max(...frames.map((f) => f.width)), high = Math.max(...frames.map((f) => f.height));
    if (host.width < wide) host.width = wide;
    if (host.height < high) host.height = high;
    win.__kl.isolate(ids, knockOut);
    await painted(host);
  }

  /** Draws what was painted into the corner of the host canvas, as one element is framed. */
  function drawElement(f: Framing) {
    const { host, frame, pad } = page!;
    const ctx = host.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, f.width, f.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, f.width, f.height);
    ctx.clip();
    ctx.setTransform(f.x, 0, 0, f.y, -(pad + f.left) * f.x, -(pad + f.top) * f.y);
    (ctx as any).drawElementImage(frame, 0, 0);
    ctx.restore();
    return host;
  }

  /** A copy of the host canvas' corner; `into` is reused when it has the right size. */
  function copy(host: HTMLCanvasElement, w: number, h: number, into?: HTMLCanvasElement) {
    const image = into ?? document.createElement('canvas');
    if (image.width !== w || image.height !== h) { image.width = w; image.height = h; }
    const ctx = image.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(host, 0, 0, w, h, 0, 0, w, h);
    return image;
  }

  /**
   * How to draw an element so that its pixels are the screen's pixels: only what is on screen, at the size it has there,
   * starting on a whole pixel. Null when it is turned or tilted, or off screen ('none').
   */
  function onScreen(plane: PlaneDoc, at: Placed): Framing | 'none' | null {
    const m = at.matrix.elements;
    const x = m[0]! * output, y = m[5]! * output;
    if (Math.abs(m[1]!) + Math.abs(m[4]!) + Math.abs(m[2]!) + Math.abs(m[6]!) + Math.abs(m[14]!) > 1e-6 || x < 0.05 || y < 0.05) return null;
    const spill = Math.ceil((at.blur + at.state.glow * 2) * Math.max(x, y)) + 2;
    const [rx, ry, rw, rh] = plane.rect;
    const x0 = Math.max(-spill, Math.floor(rx * x + m[12]! * output)), x1 = Math.min(width + spill, Math.ceil((rx + rw) * x + m[12]! * output));
    const y0 = Math.max(-spill, Math.floor(ry * y + m[13]! * output)), y1 = Math.min(height + spill, Math.ceil((ry + rh) * y + m[13]! * output));
    if (x1 <= x0 || y1 <= y0) return 'none';
    return { left: (x0 - m[12]! * output) / x, top: (y0 - m[13]! * output) / y, x, y, width: x1 - x0, height: y1 - y0 };
  }

  /**
   * Draws the live elements of one frame. `shots` are the scenes on screen with their local time and live elements; one
   * is drawn again only when its content or its place on screen changed, or always when `fresh`. Returns how many were.
   */
  async function draw({ shots, fresh }: LiveFrame): Promise<number> {
    if (!page) throw new Error('Live elements are not drawn in this page.');
    if (fresh) drawn.clear();
    let count = 0;
    page.win.__kl.only(shots.map((s) => s.scene).sort((a, b) => a - b));
    for (const shot of shots) {
      const changed = new Set((await page.win.__kl.prepare(shot.scene, shot.t, shot.planes)) as string[]);
      const places = new Map<unknown, Map<string, Placed>>();
      for (const id of shot.planes) {
        const { plane, scene, layer } = all.get(id)!;
        if (!places.has(layer)) places.set(layer, layer.texture ? new Map() : planes.place(scene, layer.planes, shot.t));
        const at = places.get(layer)!.get(id);
        const exact = at ? onScreen(plane, at) : null;
        if (exact === 'none') continue;
        const [left, top, w, h] = plane.rect;
        const scale = plane.capture.scale * draft;
        const f = exact ?? { left, top, x: scale, y: scale, width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
        const blurred = !!at && at.blur + at.state.glow > 0;
        const how = `${Object.values(f).map((v) => v.toFixed(4)).join()},${blurred}`;
        if (drawn.get(id) === how && !changed.has(id)) continue;
        await paint([id], [f], false);
        const image = copy(drawElement(f), f.width, f.height, images.get(id));
        images.set(id, image);
        planes.show(id, image, [f.left, f.top, f.width / f.x, f.height / f.y], blurred || !exact);
        drawn.set(id, how);
        count++;
      }
    }
    return count;
  }

  /** How an element is framed for its photograph: all of it, at its photograph scale. */
  function whole(id: string): Framing {
    const { plane } = all.get(id)!, [left, top, w, h] = plane.rect, scale = plane.capture.scale * draft;
    return { left, top, x: scale, y: scale, width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
  }

  /**
   * Draws elements at their photograph scale and hands them over one by one; the page stays at the moment `t` of its
   * scene. Elements that do not touch each other are painted together: captions of a minute need a dozen paints, not
   * hundreds.
   */
  async function photograph(ids: string[], sceneIndex: number, t: number, knockOut: boolean, take: (id: string, image: ImageBitmap) => Promise<void> | void) {
    if (!page) throw new Error('Elements are not drawn in this page.');
    page.win.__kl.only([sceneIndex]);
    await page.win.__kl.prepare(sceneIndex, t, []);
    for (const group of apart(ids.map((id) => ({ id, rect: all.get(id)!.plane.rect })))) {
      const frames = group.map(whole);
      await paint(group, frames, knockOut);
      for (const [i, id] of group.entries()) {
        const f = frames[i]!;
        const image = await createImageBitmap(drawElement(f), 0, 0, f.width, f.height, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
        drawn.delete(id);
        await take(id, image);
      }
    }
  }

  /** Frees the canvases of elements that are no longer needed. */
  function drop(ids: string[]) {
    for (const id of ids) { images.delete(id); drawn.delete(id); }
  }

  return { open, draw, photograph, drop };
}

export type Live = ReturnType<typeof createLive>;

/** Space kept between elements that are painted together: a shadow may be a little wider than it was measured. */
const GAP = 12;
/** Sorts elements into groups within which none comes near another. */
export function apart(items: { id: string; rect: Rect }[]): string[][] {
  const groups: { ids: string[]; rects: Rect[] }[] = [];
  for (const { id, rect } of items) {
    const [x, y, w, h] = rect, free = groups.find((g) => g.rects.every(([a, b, c, d]) => x + w + GAP <= a || a + c + GAP <= x || y + h + GAP <= b || b + d + GAP <= y));
    if (free) { free.ids.push(id); free.rects.push(rect); } else groups.push({ ids: [id], rects: [rect] });
  }
  return groups.map((g) => g.ids);
}

const CLERK = `onmessage = async ({ data: { n, image } }) => {
  try {
    const canvas = new OffscreenCanvas(image.width, image.height);
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.drawImage(image, 0, 0);
    image.close();
    const bitmap = await createImageBitmap(c.getImageData(0, 0, canvas.width, canvas.height), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
    postMessage({ n, bitmap }, [bitmap]);
    postMessage({ n, blob: await canvas.convertToBlob({ type: 'image/png' }) });
  } catch (error) { postMessage({ n, error: String(error) }); }
}`;

/**
 * Turns pictures into PNG files on threads of their own. A large picture takes a third of a second to compress, so it
 * is handed back at once for drawing, with its colours rounded just as the file will hold them: a later run that reads
 * the file sees the same picture.
 */
export function createClerks(count = Math.max(1, Math.min(6, Math.floor(navigator.hardwareConcurrency / 2)))) {
  interface Task { shown: (image: ImageBitmap) => void; saved: (file: Blob) => void; fail: (error: Error) => void }
  const tasks = new Map<number, Task>();
  let clerks: Worker[] = [];
  let next = 0;
  const hire = () => {
    const url = URL.createObjectURL(new Blob([CLERK], { type: 'text/javascript' }));
    return Array.from({ length: count }, () => {
      const clerk = new Worker(url);
      clerk.onmessage = ({ data: { n, bitmap, blob, error } }) => {
        const task = tasks.get(n)!;
        if (bitmap) return task.shown(bitmap);
        tasks.delete(n);
        if (blob) task.saved(blob); else task.fail(new Error(`A photograph could not be saved (${error}).`));
        // Nothing left to save: let the threads go.
        if (!tasks.size) { for (const c of clerks) c.terminate(); clerks = []; }
      };
      return clerk;
    });
  };
  return function take(image: ImageBitmap): { shown: Promise<ImageBitmap>; saved: Promise<Blob> } {
    if (!clerks.length) clerks = hire();
    const n = next++;
    const task = {} as Task;
    const shown = new Promise<ImageBitmap>((done, fail) => { task.shown = done; task.fail = fail; });
    const saved = new Promise<Blob>((done, fail) => { const first = task.fail; task.saved = done; task.fail = (error) => { first(error); fail(error); }; });
    tasks.set(n, task);
    clerks[n % clerks.length]!.postMessage({ n, image }, [image]);
    return { shown, saved };
  };
}
