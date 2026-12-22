// The compositor: moves photographed planes, draws shader and 3D layers, applies effects and hands frames to an encoder.
// Scenes are loaded one at a time (their photographs and 3D) and dropped when they are over, so the memory a video needs
// depends on its largest scene, not on its length.
import * as THREE from 'three';
import { ease } from '../shared/anim';
import { sceneOf, seedOf, TRANSITIONS } from '../shared/timeline';
import type { Direction, Effects, LayerDoc, LiveFrame, Measurement, Rect, VideoDoc } from '../shared/types';
import { createEncoding, encoderConfig, probeEncoder } from './encode';
import { createClerks, createLive } from './live';
import { mediaUrl } from '../shared/media';
import { colourLook } from './models';
import { createOptics } from './optics';
import { createPlanes, premultiplied } from './planes';
import { createScene3D, inspectModel, type Scene3D } from './scene3d';
import * as glsl from './shaders';
import { base64, createSheet } from './sheet';

// Worlds (project files written in three.js) must use this copy of three.js: objects of another copy would not draw.
(window as any).__klThree = THREE;

const WAYS: Record<Direction, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };
const BACKDROPS = ['gradient', 'aurora', 'grid', 'spotlight'];
const PARTICLES = ['dust', 'bokeh', 'confetti', 'sparks'];
const EFFECTS = ['bloom', 'grain', 'vignette', 'aberration', 'exposure', 'contrast', 'saturation', 'temperature'] as const;

export interface CompositorOptions {
  scale: number;
  motionBlur: number;
  token: string;
  /** Keep alpha: the background is transparent and frames are read back with straight (not premultiplied) alpha. */
  transparent?: boolean;
  /** Bits per second for the browser's H.264 encoder; null uses 0.22 bits per pixel per frame. */
  bitrate?: number | null;
}

const colours = new Map<string, THREE.Vector3>();
const rgb = (hex: string) => {
  let known = colours.get(hex);
  if (!known) {
    const c = new THREE.Color();
    c.setStyle(hex, THREE.LinearSRGBColorSpace);
    known = new THREE.Vector3(c.r, c.g, c.b);
    colours.set(hex, known);
  }
  return known;
};

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function setup(doc: VideoDoc, options: CompositorOptions) {
  const width = Math.round((doc.width * options.scale) / 2) * 2;
  const height = Math.round((doc.height * options.scale) / 2) * 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  document.body.append(canvas);
  const transparent = !!options.transparent;
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: false, alpha: transparent, premultipliedAlpha: !transparent, preserveDrawingBuffer: true, powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setSize(width, height, false);

  // Problems the GPU reports are collected, so the render can stop instead of producing black frames.
  const errors: string[] = [];
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    errors.push(`A shader failed to compile: ${gl.getProgramInfoLog(program) ?? ''} ${gl.getShaderInfoLog(vertex) ?? ''} ${gl.getShaderInfoLog(fragment) ?? ''}`.trim());
  };
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    errors.push('The GPU context was lost. Close other graphics-heavy programs and render again.');
  });
  // Half-float buffers keep gradients smooth; fall back to 8-bit where the GPU cannot render to them.
  const floatType = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
    ? THREE.HalfFloatType : THREE.UnsignedByteType;

  const target = (w: number, h: number) => new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: floatType, depthBuffer: false });
  const current = target(width, height);
  const previous = target(width, height);
  const composed = target(width, height);
  const accumulated = target(width, height);
  const sum3d = target(width, height);
  const optics = createOptics(renderer, width, height, floatType);
  const bloom = [2, 4, 8].map((d) => [target(width / d, height / d), target(width / d, height / d)] as const);

  const view = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene().add(quad);

  const material = (fragmentShader: string, uniforms: Record<string, unknown>, blend: object = { depthTest: false, depthWrite: false, blending: THREE.NoBlending }) =>
    new THREE.ShaderMaterial({
      vertexShader: glsl.fullscreen, fragmentShader,
      uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
      ...blend,
    });

  const draw = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => {
    quad.material = m;
    renderer.setRenderTarget(to);
    renderer.render(quadScene, view);
  };

  const backdrop = material(glsl.backdropFragment, { uTime: 0, uType: 0, uIntensity: 1, uAspect: width / height, uColors: [] }, { depthTest: false, depthWrite: false });
  const transition = material(glsl.transitionFragment, { uFrom: null, uTo: null, uProgress: 0, uType: 0, uAspect: width / height, uDirection: new THREE.Vector2(), uSeed: 0, uColor: rgb(doc.theme.colors.bg) });
  /** Shaders that projects bring for their transitions, by source. */
  const brought = new Map<string, THREE.ShaderMaterial>();
  const bright = material(glsl.brightFragment, { uMap: null });
  const blur = material(glsl.blurFragment, { uMap: null, uStep: new THREE.Vector2() });
  const post = material(glsl.postFragment, {
    uMap: null, uBloom1: null, uBloom2: null, uBloom3: null, uSeed: 0, uAspect: width / height,
    uBloom: 0, uGrain: 0, uVignette: 0, uAberration: 0, uExposure: 0, uContrast: 0, uSaturation: 0, uTemperature: 0, uTransparent: transparent ? 1 : 0,
    uLut: null, uLutAmount: 0, uLutSize: 2,
  });
  const copy = material(glsl.copyFragment, { uMap: null, uOpacity: 1 });
  /** Colour looks (.cube files), by path. */
  const looks = new Map<string, THREE.Data3DTexture>();
  const add = material(glsl.copyFragment, { uMap: null, uOpacity: 1 }, {
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });

  const gather = material(glsl.gatherFragment, { uMap: null, uOpacity: 1 }, {
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const over = material(glsl.copyFragment, { uMap: null, uOpacity: 1 }, premultiplied);

  // Shaders are compiled by the graphics driver, on its own time. Asked for now, they are ready when the first frame is.
  const kinds = new Set(doc.scenes.flatMap((s) => s.layers.map((l) => l.kind)));
  for (const m of [copy, post, ...(kinds.has('backdrop') ? [backdrop] : []), ...(doc.scenes.some((s) => s.transition && s.transition.type !== 'glsl') ? [transition] : [])]) {
    quad.material = m;
    renderer.compile(quadScene, view);
  }

  const planes = createPlanes(renderer, doc, width, height);
  const live = createLive(doc, planes, width, height, options.scale);
  const flat = new THREE.Camera();

  // ---- particles and 3D, built once per layer ----
  const particleFields = new Map<LayerDoc, { scene: THREE.Scene; points: THREE.Points; material: THREE.ShaderMaterial }>();
  function particles(layer: Extract<LayerDoc, { kind: 'particles' }>) {
    let field = particleFields.get(layer);
    if (field) return field;
    const rng = random(layer.seed);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(layer.count * 3), 3));
    geometry.setAttribute('seed', new THREE.Float32BufferAttribute(Float32Array.from({ length: layer.count * 4 }, rng), 4));
    const shader = new THREE.ShaderMaterial({
      vertexShader: glsl.particleVertex, fragmentShader: glsl.particleFragment, ...premultiplied,
      uniforms: {
        uTime: { value: 0 }, uType: { value: PARTICLES.indexOf(layer.type) }, uSize: { value: layer.size }, uSpeed: { value: layer.speed },
        uScale: { value: width / doc.width }, uComp: { value: new THREE.Vector2(doc.width, doc.height) },
        uColors: { value: [0, 1, 2].map((i) => rgb(layer.colors[i % layer.colors.length]!)) },
      },
    });
    const points = new THREE.Points(geometry, shader);
    points.frustumCulled = false;
    field = { scene: new THREE.Scene().add(points), points, material: shader };
    particleFields.set(layer, field);
    return field;
  }

  const worlds = new Map<LayerDoc, Scene3D>();
  const loaded = new Set<number>();

  /**
   * Makes a scene ready to draw: its photographs become textures and its 3D is built. Live 3D screens must have been
   * drawn once before. Returns the project files its worlds loaded.
   */
  async function loadScene(index: number, photos: { plane: string; url: string }[]): Promise<string[]> {
    const scene = doc.scenes[index]!;
    await Promise.all(photos.filter((p) => !inHand.delete(p.plane)).map((p) => planes.setPhoto(p.plane, p.url)));
    const files = new Set<string>();
    for (const layer of scene.layers) {
      if (layer.kind !== '3d' || worlds.has(layer)) continue;
      worlds.set(layer, await createScene3D(layer.spec, {
        renderer, width, height, theme: doc.theme, floatType,
        screen: (id) => planes.screen(`${scene.id}/${id}`),
        shared: planes.owns, optics, used: (path) => files.add(path),
      }));
    }
    const { lut } = scene.effects;
    if (lut && !looks.has(lut)) looks.set(lut, await colourLook(mediaUrl(lut), lut));
    loaded.add(index);
    return [...files].sort();
  }

  /** Frees everything a scene holds on the GPU. */
  function unloadScene(index: number) {
    const ids: string[] = [];
    for (const layer of doc.scenes[index]!.layers) {
      if (layer.kind === 'html') ids.push(...layer.planes.map((p) => p.id));
      worlds.get(layer)?.dispose();
      worlds.delete(layer);
      const field = particleFields.get(layer);
      if (field) { field.points.geometry.dispose(); field.material.dispose(); particleFields.delete(layer); }
    }
    planes.drop(ids);
    live.drop(ids);
    for (const id of ids) inHand.delete(id);
    loaded.delete(index);
  }

  /** The frame being drawn. Its 3D images are kept, so that motion blur of the 2D layers does not draw them again. */
  const shot = { images: new Map<LayerDoc, THREE.WebGLRenderTarget>(), spare: [] as THREE.WebGLRenderTarget[] };
  const SHUTTER = 0.5;

  /** 0 to count - 1 in a fixed random order: moments must not follow the order of the points on the lens. */
  const orders = new Map<number, number[]>();
  function shuffled(count: number) {
    let order = orders.get(count);
    if (!order) {
      order = Array.from({ length: count }, (_, i) => i);
      const rng = random(count);
      for (let i = count - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [order[i], order[j]] = [order[j]!, order[i]!];
      }
      orders.set(count, order);
    }
    return order;
  }

  /**
   * The light a 3D scene sends to the film during one frame: an average of samples spread over the shutter's opening and
   * the lens. Averaging light, before tone mapping, is what makes a moving spark a bright streak instead of a grey one.
   */
  function exposeWorld(layer: LayerDoc, world: Scene3D, centre: number): THREE.WebGLRenderTarget {
    const known = shot.images.get(layer);
    if (known) return known;
    const count = world.count(options.motionBlur);
    renderer.setRenderTarget(sum3d);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    const moments = shuffled(count);
    for (let i = 0; i < count; i++) {
      const moment = moments[i]!;
      const offset = options.motionBlur > 1 ? ((moment + 0.5) / count - 0.5) * SHUTTER / doc.fps : 0;
      gather.uniforms.uMap!.value = world.sampleAt(centre + offset, i, count);
      gather.uniforms.uOpacity!.value = 1 / count;
      draw(gather, sum3d);
    }
    const image = shot.spare.pop() ?? target(width, height);
    renderer.setRenderTarget(image);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    optics.develop(sum3d.texture, image, world.settings(centre), 1);
    shot.images.set(layer, image);
    return image;
  }

  function renderScene(index: number, t: number, to: THREE.WebGLRenderTarget, hidden: Set<string>, offset: number) {
    const scene = doc.scenes[index]!;
    renderer.setRenderTarget(to);
    if (transparent) renderer.setClearColor(0x000000, 0);
    else renderer.setClearColor(new THREE.Color().setStyle(doc.theme.colors.bg, THREE.LinearSRGBColorSpace), 1);
    renderer.clear();
    for (const layer of scene.layers) {
      if (layer.kind === 'backdrop') {
        const u = backdrop.uniforms;
        u.uTime!.value = t * layer.speed;
        u.uType!.value = BACKDROPS.indexOf(layer.type);
        u.uIntensity!.value = layer.intensity;
        u.uColors!.value = [0, 1, 2].map((i) => rgb(layer.colors[i % layer.colors.length]!));
        draw(backdrop, to);
      } else if (layer.kind === 'particles') {
        if (t < layer.at) continue;
        const field = particles(layer);
        field.material.uniforms.uTime!.value = t - layer.at;
        renderer.setRenderTarget(to);
        renderer.render(field.scene, flat);
      } else if (layer.kind === 'html') {
        if (!layer.texture) planes.draw(scene, layer.planes, t, to, hidden);
      } else {
        if (t < layer.spec.at) continue;
        over.uniforms.uMap!.value = exposeWorld(layer, worlds.get(layer)!, t - offset).texture;
        over.uniforms.uOpacity!.value = layer.spec.at > 0 ? Math.min(1, (t - layer.spec.at) / 0.6) : 1;
        draw(over, to);
      }
    }
  }

  /**
   * Composite of a scene at local time `local`, `offset` seconds from its frame's own time, before effects; returns the
   * effects to apply. Time before a scene's start belongs to the scene before it.
   */
  function composite(index: number, local: number, to: THREE.WebGLRenderTarget, hidden: Set<string>, offset: number): Effects {
    if (local < 0 && index > 0) return composite(index - 1, doc.scenes[index - 1]!.duration + local, to, hidden, offset);
    const scene = doc.scenes[index]!;
    renderScene(index, local, current, hidden, offset);
    const move = scene.transition;
    if (!move || index === 0 || local >= move.duration) {
      copy.uniforms.uMap!.value = current.texture;
      draw(copy, to);
      return scene.effects;
    }
    const before = doc.scenes[index - 1]!;
    renderScene(index - 1, before.duration + local, previous, hidden, offset);
    const progress = ease(move.ease ?? 'inOutCubic', local / move.duration);
    if (move.type === 'glsl') {
      let shader = brought.get(move.glsl!);
      if (!shader) brought.set(move.glsl!, (shader = material(glsl.broughtTransition(move.glsl!), glsl.uniformsOf(move.glsl!))));
      const u = shader.uniforms;
      for (const [name, value] of Object.entries({ ...glsl.uniformsOf(move.glsl!), ...move.params })) (u[name] ??= { value: 0 }).value = value;
      Object.assign(u, { uFrom: { value: previous.texture }, uTo: { value: current.texture }, progress: { value: progress }, ratio: { value: width / height } });
      draw(shader, to);
    } else {
      const u = transition.uniforms;
      u.uFrom!.value = previous.texture;
      u.uTo!.value = current.texture;
      u.uProgress!.value = progress;
      u.uType!.value = TRANSITIONS.indexOf(move.type);
      u.uSeed!.value = Math.floor(local * 14); // glitches jump, they do not glide
      u.uDirection!.value.set(...WAYS[move.direction ?? (move.type === 'wipe' ? 'right' : 'left')]);
      draw(transition, to);
    }
    // One look at a time: it fades out with its scene, and the other one in.
    const look = (progress < 0.5 ? before : scene).effects.lut ?? before.effects.lut ?? scene.effects.lut, share = (e: Effects) => (look && e.lut === look ? e.lutAmount ?? 1 : 0);
    return { ...Object.fromEntries(EFFECTS.map((k) => [k, (before.effects[k] ?? 0) * (1 - progress) + (scene.effects[k] ?? 0) * progress])), lut: look, lutAmount: share(before.effects) * (1 - progress) + share(scene.effects) * progress };
  }

  // The finished frame, 8-bit like the canvas: the encoder, the read-back paths and the canvas all start from it.
  const final = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, depthBuffer: false });

  /** Draws frame `frame` into `final` (effects applied); nothing is shown on the canvas. */
  function renderFinal(frame: number, hide: string[] = []) {
    const hidden = new Set(hide);
    // Counted from the scene's own first frame, so the same scene gives the same pictures wherever it stands in the video.
    const index = sceneOf(doc, frame);
    const scene = doc.scenes[index]!;
    const local = frame - scene.first;
    const t = local / doc.fps;
    let effects: Effects;
    let source = composed;
    shot.spare.push(...shot.images.values());
    shot.images.clear();
    if (options.motionBlur > 1) {
      // Every frame is a pure function of time, so motion blur is an average of nearby times.
      renderer.setRenderTarget(accumulated);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      // A shutter never stays open across a cut: the first frame of a scene shows nothing of the scene before it.
      const earliest = scene.transition ? -Infinity : -t;
      for (let i = 0; i < options.motionBlur; i++) {
        const offset = Math.max(earliest, ((i + 0.5) / options.motionBlur - 0.5) * SHUTTER / doc.fps);
        const sample = composite(index, t + offset, composed, hidden, offset);
        if (i === Math.floor(options.motionBlur / 2)) effects = sample; // grade and bloom follow the frame's own time
        add.uniforms.uMap!.value = composed.texture;
        add.uniforms.uOpacity!.value = 1 / options.motionBlur;
        draw(add, accumulated);
      }
      source = accumulated;
    } else effects = composite(index, t, composed, hidden, 0);

    const amount = effects!.bloom ?? 0;
    if (amount > 0) {
      let input = source;
      bloom.forEach(([a, b], level) => {
        if (level === 0) { bright.uniforms.uMap!.value = input.texture; draw(bright, a); }
        else { copy.uniforms.uMap!.value = input.texture; draw(copy, a); }
        (blur.uniforms.uStep!.value as THREE.Vector2).set(1 / a.width, 0);
        blur.uniforms.uMap!.value = a.texture;
        draw(blur, b);
        (blur.uniforms.uStep!.value as THREE.Vector2).set(0, 1 / a.height);
        blur.uniforms.uMap!.value = b.texture;
        draw(blur, a);
        input = a;
      });
    }
    const u = post.uniforms;
    u.uMap!.value = source.texture;
    u.uBloom1!.value = bloom[0]![0].texture;
    u.uBloom2!.value = bloom[1]![0].texture;
    u.uBloom3!.value = bloom[2]![0].texture;
    u.uSeed!.value = ((local * 0.6180339887 + (seedOf(scene.id) % 9973) / 9973) % 1) * 100; // never repeats within a scene
    for (const k of EFFECTS) u[`u${k[0]!.toUpperCase()}${k.slice(1)}`]!.value = effects![k] ?? 0;
    const look = effects!.lut ? looks.get(effects!.lut) : undefined;
    u.uLut!.value = look ?? null;
    u.uLutAmount!.value = look ? effects!.lutAmount ?? 1 : 0;
    u.uLutSize!.value = look?.image.width ?? 2;
    draw(post, final);
  }

  /** Draws a frame and shows it on the canvas (for stills, checks and previews). */
  function renderFrame(frame: number, hide: string[] = []) {
    renderFinal(frame, hide);
    copy.uniforms.uMap!.value = final.texture;
    copy.uniforms.uOpacity!.value = 1;
    draw(copy, null);
  }

  const encoding = createEncoding({ renderer, doc, width, height, token: options.token, bitrate: options.bitrate, final, pass: draw, material }, renderFinal);

  const setLive = (items: { plane: string; url: string }[]) =>
    Promise.all(items.map((i) => planes.setPhoto(i.plane, i.url, false))).then(() => undefined);

  /** Takes a frame's live photographs, or draws its live elements; returns how many were drawn. */
  async function setMoment(items: { plane: string; url: string }[], shots?: LiveFrame) {
    const drawn = shots ? await live.draw(shots) : 0;
    if (items.length) await setLive(items);
    return drawn;
  }

  /** Encodes frames [from, to) with the browser's encoder. `shots` holds each frame's live elements, `items` its photographs. */
  async function encodeRange(from: number, to: number, items: { plane: string; url: string }[][] = [], shots: LiveFrame[] = []) {
    let drawn = 0;
    for (let f = from; f < to; f++) {
      drawn += await setMoment(items[f - from] ?? [], shots[f - from]);
      await encoding.encodeFrame(f);
    }
    return drawn;
  }

  /** The same, sending raw frames to FFmpeg. */
  async function sendRange(segment: string, format: 'rgba' | 'i420', from: number, to: number, items: { plane: string; url: string }[][] = [], shots: LiveFrame[] = []) {
    let drawn = 0;
    for (let f = from; f < to; f++) {
      drawn += await setMoment(items[f - from] ?? [], shots[f - from]);
      await encoding.sendRaw(segment, f, format);
    }
    return drawn;
  }

  const take = createClerks();
  /** Photographs on their way to the cache, and those a scene that is loaded next need not fetch. */
  const saving = new Set<Promise<void>>();
  const inHand = new Set<string>();
  /**
   * Photographs still elements of a scene here instead of through a screenshot. They are ready to draw when this
   * returns; their files reach the engine's cache a little later (see `saved`).
   */
  async function photograph(sceneIndex: number, items: { plane: string; key: string }[]) {
    const ready: Promise<void>[] = [];
    const files: Promise<void>[] = [];
    for (const { plane, key } of items) {
      const { shown, saved } = take(await live.photograph(plane, sceneIndex, 0, false));
      const file = saved.then((png) => encoding.post('photo', key, png));
      file.catch(() => { /* reported by `saved` */ });
      files.push(file);
      saving.add(file);
      void file.then(() => saving.delete(file), () => {});
      const show = shown.then((image) => { planes.show(plane, image, planes.rects.get(plane)!, true); inHand.add(plane); });
      show.catch(() => { /* thrown below */ });
      ready.push(show);
      // A few pictures ahead of the threads is enough; more would only fill memory.
      if (files.length >= 12) await files[files.length - 12];
    }
    await Promise.all(ready);
  }
  /** Resolves once every photograph taken so far is in the cache. */
  const saved = () => Promise.all(saving).then(() => undefined);

  /** Shows an element without its letters until `putBack` (see `Session.drawWithoutText`). */
  let putBack: (() => void) | null = null;
  async function knockOut(plane: string, sceneIndex: number, t: number) {
    putBack = planes.lend(plane, await live.photograph(plane, sceneIndex, t, true));
  }

  /** Mean and spread of luminance in a rectangle of the composition, for checks. */
  const behind = rgb(doc.theme.colors.bg);
  function measure(rect: Rect | null): Measurement {
    const s = width / doc.width;
    const [x, y, w, h] = rect ?? [0, 0, doc.width, doc.height];
    const x0 = Math.max(0, Math.floor(x * s));
    const y0 = Math.max(0, Math.floor(y * s));
    const w0 = Math.max(1, Math.min(width - x0, Math.ceil(w * s)));
    const h0 = Math.max(1, Math.min(height - y0, Math.ceil(h * s)));
    const data = new Uint8Array(w0 * h0 * 4);
    const gl = renderer.getContext();
    renderer.setRenderTarget(null);
    gl.readPixels(x0, height - y0 - h0, w0, h0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    const linear = (v: number) => (v <= 10.31 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    // A transparent video is judged over its theme's background: the only backdrop its author has named.
    const over = (i: number, c: 0 | 1 | 2) => {
      if (!transparent) return data[i + c]!;
      const a = data[i + 3]! / 255;
      // rgb() keeps the hex value as written (sRGB-encoded), like the pixels read back here.
      const bg = [behind.x, behind.y, behind.z][c]! * 255;
      return data[i + c]! * a + bg * (1 - a);
    };
    const step = data.length > 4 * 40_000 ? 4 * 3 : 4; // every pixel of a small area, a sample of a large one
    const bins = new Uint32Array(512);
    let sum = 0, squares = 0, n = 0;
    for (let i = 0; i < data.length; i += step) {
      const l = 0.2126 * linear(over(i, 0)) + 0.7152 * linear(over(i, 1)) + 0.0722 * linear(over(i, 2));
      sum += l;
      squares += l * l;
      bins[Math.min(511, Math.floor(l * 512))]!++;
      n++;
    }
    const mean = sum / n;
    const percentile = (p: number) => {
      let seen = 0;
      for (let b = 0; b < 512; b++) { seen += bins[b]!; if (seen >= p * n) return (b + 0.5) / 512; }
      return 1;
    };
    // p10 and p90 are the darkest and brightest parts of what lies behind something, for contrast checks.
    return { mean, deviation: Math.sqrt(Math.max(0, squares / n - mean * mean)), p10: percentile(0.1), p90: percentile(0.9) };
  }

  const sheet = createSheet(canvas);
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));

  return {
    width, height, gpu, transparent, renderFrame, measure, loadScene, unloadScene, encodeRange, sendRange, photograph, knockOut,
    saved, putBack: () => { putBack?.(); putBack = null; },
    setPhotos: (items: { plane: string; url: string }[]) => Promise.all(items.map((i) => planes.setPhoto(i.plane, i.url))).then(() => undefined),
    prefetch: planes.prefetch, openLive: live.open, drawLive: live.draw,
    startSegment: encoding.startSegment, finishSegment: encoding.finishSegment, abortSegment: encoding.abortSegment, flushRaw: encoding.flushRaw,
    /** GPU problems since the last call. */
    errors: () => errors.splice(0),
    tile: sheet.tile, sheet: sheet.picture,
    models: (index: number) => doc.scenes[index]!.layers.flatMap((layer) => worlds.get(layer)?.models() ?? []),
    /** The canvas as an image file, in base64. */
    picture: async (type: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png', quality = 0.9) => {
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
      if (!blob) throw new Error('The frame could not be saved as an image.');
      return base64(blob);
    },
  };
}

export type Compositor = Awaited<ReturnType<typeof setup>>;

(window as any).__setup = async (doc: VideoDoc, options: CompositorOptions) => {
  (window as any).__comp = await setup(doc, options);
};
/** Builds a model on its own: what it is made of, and its GLB file when asked for. */
(window as any).__inspectModel = async (src: string, props: unknown, glb: boolean) => {
  const { report, file } = await inspectModel(src, props);
  return { report, glb: glb ? await base64(file()) : null };
};
// The browser's first encoder query takes about a second (the media stack starts up); later ones are instant. Start it
// as soon as this page loads, while the stage page is still laying the video out.
const warmUp = probeEncoder(encoderConfig(1920, 1080, 30, null)).catch(() => null);
(window as any).__probeEncoder = async (width: number, height: number, fps: number, bitrate: number | null) => {
  await warmUp;
  return probeEncoder(encoderConfig(width, height, fps, bitrate));
};
