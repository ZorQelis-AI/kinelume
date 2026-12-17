// The compositor: moves photographed planes, draws shader and 3D layers, applies effects and encodes.
import * as THREE from 'three';
import { evaluate, ease } from '../shared/anim';
import { planeState, sceneAt, type PlaneState } from '../shared/timeline';
import type { Effects, LayerDoc, LiveFrame, LiveShot, Measurement, PlaneDoc, Rect, SceneDoc, VideoDoc } from '../shared/types';
import * as glsl from './shaders';
import { createOptics } from './optics';
import { createScene3D, type Scene3D } from './scene3d';

// Worlds (project files written in three.js) must use this copy of three.js: objects of another copy would not draw.
(window as any).__klThree = THREE;

const TRANSITIONS = ['fade', 'dip', 'wipe', 'push', 'zoom', 'iris'];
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

/** H.264 High profile at the lowest level that allows this many macroblocks per frame and per second. */
export function avcCodec(width: number, height: number, fps: number) {
  const frame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const rate = frame * fps;
  if (frame <= 8_704 && rate <= 522_240) return 'avc1.64002a'; // 4.2
  if (frame <= 36_864 && rate <= 983_040) return 'avc1.640033'; // 5.1
  if (frame <= 36_864 && rate <= 2_073_600) return 'avc1.640034'; // 5.2
  return 'avc1.64003e'; // 6.2
}

/** The encoder settings for a video of this size; shared by the early probe and the real encoder. */
export function encoderConfig(width: number, height: number, fps: number, bitrate: number | null | undefined): VideoEncoderConfig {
  return {
    codec: avcCodec(width, height, fps), width, height, framerate: fps,
    bitrate: bitrate ?? Math.round(width * height * fps * 0.22),
    latencyMode: 'quality', avc: { format: 'annexb' },
  };
}

/** Whether this browser can encode H.264 at this size, and how; runs before the scene is set up, in parallel with it. */
export async function probeEncoder(config: VideoEncoderConfig): Promise<'hardware' | 'software' | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const [name, acceleration] of [['hardware', 'prefer-hardware'], ['software', 'prefer-software']] as const) {
    const support = await VideoEncoder.isConfigSupported({ ...config, hardwareAcceleration: acceleration }).catch(() => ({ supported: false }));
    if (support.supported) return name;
  }
  return null;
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

  const premultiplied = {
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  } as const;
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
  const transition = material(glsl.transitionFragment, { uFrom: null, uTo: null, uProgress: 0, uType: 0, uAspect: width / height, uColor: rgb(doc.theme.colors.bg) });
  const bright = material(glsl.brightFragment, { uMap: null });
  const blur = material(glsl.blurFragment, { uMap: null, uStep: new THREE.Vector2() });
  const post = material(glsl.postFragment, {
    uMap: null, uBloom1: null, uBloom2: null, uBloom3: null, uSeed: 0, uAspect: width / height,
    uBloom: 0, uGrain: 0, uVignette: 0, uAberration: 0, uExposure: 0, uContrast: 0, uSaturation: 0, uTemperature: 0, uTransparent: transparent ? 1 : 0,
  });
  const copy = material(glsl.copyFragment, { uMap: null, uOpacity: 1 });
  const add = material(glsl.copyFragment, { uMap: null, uOpacity: 1 }, {
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });

  const gather = material(glsl.gatherFragment, { uMap: null, uOpacity: 1 }, {
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const over = material(glsl.copyFragment, { uMap: null, uOpacity: 1 }, premultiplied);

  // ---- textures of photographed planes ----
  const textures = new Map<string, THREE.Texture>();
  const screenTextures = new Map<string, THREE.Texture>();

  const sizeOf = (texture: THREE.Texture | undefined) => {
    const image = texture?.image as { width: number; height: number } | undefined;
    return image ? `${image.width}x${image.height}` : '';
  };

  // Photographs fetched and decoded ahead of use, so decoding overlaps with encoding the previous frame.
  const decoded = new Map<string, Promise<ImageBitmap>>();
  const load = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load a photograph (${response.status}): ${url}`);
    return createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
  };
  function prefetch(urls: string[]) {
    for (const url of urls) if (!decoded.has(url)) decoded.set(url, load(url));
  }

  /** `mips: false` for photographs that are replaced every frame: they are shown at about their own size. */
  async function setTexture(id: string, url: string, mips = true) {
    const pending = decoded.get(url);
    decoded.delete(url);
    useImage(id, await (pending ?? load(url)), mips);
  }

  /**
   * Puts an image behind a plane: a decoded photograph (premultiplied when decoded) or a canvas the live page was drawn
   * into (premultiplied inside the canvas, and kept so when uploaded). Either way the texture holds premultiplied colour.
   */
  function useImage(id: string, image: ImageBitmap | HTMLCanvasElement, mips: boolean) {
    const known = textures.get(id);
    const sameSize = !!known && sizeOf(known) === `${image.width}x${image.height}`;
    if (known && !sameSize) known.dispose();
    const previous = known?.image as ImageBitmap | HTMLCanvasElement | undefined;
    const texture = sameSize ? known : new THREE.Texture();
    texture.image = image;
    texture.flipY = false;
    texture.premultiplyAlpha = image instanceof HTMLCanvasElement;
    texture.colorSpace = THREE.NoColorSpace;
    texture.generateMipmaps = mips;
    texture.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    texture.anisotropy = mips ? 8 : 1;
    texture.needsUpdate = true;
    textures.set(id, texture);
    const screen = screenTextures.get(id);
    if (screen) {
      if (sizeOf(screen) !== `${image.width}x${image.height}`) screen.dispose();
      screen.image = image;
      screen.needsUpdate = true;
    }
    // The GPU has its own copy now.
    if (previous && previous !== image && 'close' in previous) previous.close();
  }

  // ---- live elements drawn in place ----
  // Chrome's HTML-in-canvas draws an element of this page into a canvas, with no screenshot, PNG or second browser.
  // A copy of the stage page sits in a frame inside a drawable canvas; each live plane is isolated there exactly as it
  // is for a photograph, drawn at the photograph's scale into a canvas of its own, and uploaded from that canvas.
  let live: { host: HTMLCanvasElement; frame: HTMLIFrameElement; win: any; pad: number } | null = null;
  const liveImages = new Map<string, HTMLCanvasElement>();
  const liveDrawn = new Set<string>();

  /** Opens the live page. Returns '' when live planes can be drawn here, otherwise why not. */
  async function openLive(pad: number, planes: { id: string; rect: Rect }[]): Promise<string> {
    if (typeof (CanvasRenderingContext2D.prototype as any).drawElementImage !== 'function' || typeof (HTMLCanvasElement.prototype as any).requestPaint !== 'function') {
      return 'this browser cannot draw elements into a canvas';
    }
    const host = document.createElement('canvas');
    host.setAttribute('layoutsubtree', '');
    host.setAttribute('content', 'drawable');
    host.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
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
    for (const end = performance.now() + 60_000; !win.__klReady && !win.__klError && performance.now() < end;) await new Promise((done) => setTimeout(done, 20));
    if (!win.__klReady) return fail(`the live page did not load (${win.__klError ?? 'timed out'})`);
    const raw = win.__kl.collect() as { scenes: { layers: { kind: string; planes?: { id: string; rect: Rect }[] }[] }[] };
    const rects = new Map(raw.scenes.flatMap((s) => s.layers.flatMap((l) => (l.planes ?? []).map((p) => [p.id, p.rect] as const))));
    // The frame is larger than the stage page's window (vw, vh and media queries see a different size): if that moved
    // anything, drawing here would not match the photographs.
    for (const p of planes) {
      const rect = rects.get(p.id);
      if (!rect || rect.some((v, i) => Math.abs(v - p.rect[i]!) > 0.5)) return fail(`the layout of ${p.id} depends on the window size`);
    }
    live = { host, frame, win, pad };
    return '';
  }

  const painted = (host: HTMLCanvasElement) => new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The live page was not painted within 5 seconds.')), 5000);
    host.addEventListener('paint', () => { clearTimeout(timer); resolve(); }, { once: true });
    (host as any).requestPaint();
  });

  /**
   * Draws the live planes of one frame. `shots` are the scenes on screen with their local time and live planes;
   * a plane is drawn again only when it changed since it was last drawn, or always when `fresh`. Returns how many
   * were drawn.
   */
  async function drawLive(shots: LiveShot[], fresh: boolean): Promise<number> {
    if (!live) throw new Error('Live planes are not drawn in this page.');
    const { host, frame, win, pad } = live;
    if (fresh) liveDrawn.clear();
    let count = 0;
    for (const shot of shots) {
      const changed = new Set((await win.__kl.prepare(shot.scene, shot.t, shot.planes.map((p) => p.id))) as string[]);
      for (const p of shot.planes) {
        if (liveDrawn.has(p.id) && !changed.has(p.id)) continue;
        const [x, y, w, h] = p.rect;
        const width = Math.max(1, Math.round(w * p.scale));
        const height = Math.max(1, Math.round(h * p.scale));
        // Resizing the canvas drops what its children last painted, so it comes before the paint that is drawn; it only
        // grows, so planes of different sizes do not resize it every time.
        if (host.width < width || host.height < height) {
          host.width = Math.max(host.width, width);
          host.height = Math.max(host.height, height);
        }
        win.__kl.isolate(p.id, false);
        await painted(host);
        const ctx = host.getContext('2d')!;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.setTransform(p.scale, 0, 0, p.scale, -(pad + x) * p.scale, -(pad + y) * p.scale);
        (ctx as any).drawElementImage(frame, 0, 0);
        let image = liveImages.get(p.id);
        if (!image) liveImages.set(p.id, (image = document.createElement('canvas')));
        if (image.width !== width || image.height !== height) { image.width = width; image.height = height; }
        const copy = image.getContext('2d')!;
        copy.clearRect(0, 0, width, height);
        copy.drawImage(host, 0, 0, width, height, 0, 0, width, height);
        useImage(p.id, image, false);
        liveDrawn.add(p.id);
        count++;
      }
    }
    return count;
  }

  /** The same photograph, tagged as sRGB so 3D lighting treats it correctly. */
  function screenTexture(id: string): THREE.Texture {
    let screen = screenTextures.get(id);
    if (!screen) {
      // Until the photograph arrives a 1×1 stand-in is used; setTexture swaps it in when it does.
      const holder = document.createElement('canvas');
      holder.width = holder.height = 1;
      screen = new THREE.Texture((textures.get(id)?.image as ImageBitmap | undefined) ?? holder);
      screen.flipY = false;
      screen.colorSpace = THREE.SRGBColorSpace;
      screen.anisotropy = 8;
      screen.needsUpdate = true;
      screenTextures.set(id, screen);
    }
    return screen;
  }

  // ---- planes ----
  const corners = new THREE.BufferGeometry();
  corners.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  corners.setIndex([0, 2, 1, 0, 3, 2]);
  const planeMaterial = new THREE.ShaderMaterial({
    vertexShader: glsl.planeVertex, fragmentShader: glsl.planeFragment, side: THREE.DoubleSide, ...premultiplied,
    uniforms: Object.fromEntries(Object.entries({
      uMap: null, uModel: new THREE.Matrix4(), uRect: new THREE.Vector4(), uSize: new THREE.Vector2(doc.width, doc.height),
      uDistance: doc.height * 2, uGrow: 0, uOpacity: 1, uBlur: 0, uGlow: 0, uReveal: 1, uHeight: height,
      uScale: width / doc.width, uClip: new THREE.Vector4(0, 0, -1, -1), uTexel: new THREE.Vector2(), uSpan: new THREE.Vector2(0, 1),
    }).map(([k, value]) => [k, { value }])),
  });
  const planeMesh = new THREE.Mesh(corners, planeMaterial);
  planeMesh.frustumCulled = false;
  const planeSceneRoot = new THREE.Scene().add(planeMesh);
  const flat = new THREE.Camera();

  const BLENDS = {
    normal: [THREE.OneFactor, THREE.OneMinusSrcAlphaFactor],
    add: [THREE.OneFactor, THREE.OneFactor],
    screen: [THREE.OneFactor, THREE.OneMinusSrcColorFactor],
    multiply: [THREE.DstColorFactor, THREE.OneMinusSrcAlphaFactor],
  } as const;

  const matrix = {
    move: (x: number, y: number, z = 0) => new THREE.Matrix4().makeTranslation(x, y, z),
    scale: (x: number, y: number) => new THREE.Matrix4().makeScale(x, y, 1),
  };

  function localMatrix(p: PlaneDoc, s: PlaneState): THREE.Matrix4 {
    const ox = p.box[0] + p.box[2] / 2;
    const oy = p.box[1] + p.box[3] / 2;
    const rad = Math.PI / 180;
    return matrix.move(ox + s.x, oy + s.y, s.z)
      .multiply(new THREE.Matrix4().makeRotationZ(s.rotate * rad))
      .multiply(new THREE.Matrix4().makeRotationX(s.rotateX * rad))
      .multiply(new THREE.Matrix4().makeRotationY(s.rotateY * rad))
      .multiply(matrix.scale(s.scaleX, s.scaleY))
      .multiply(matrix.move(-ox, -oy));
  }

  function cameraMatrix(scene: SceneDoc, t: number, depth: number): THREE.Matrix4 {
    const c = scene.camera;
    const parallax = 1 + depth;
    const zoom = 1 + (evaluate(c.scale, t, 1) - 1) * parallax;
    return matrix.move(doc.width / 2, doc.height / 2)
      .multiply(matrix.scale(zoom, zoom))
      .multiply(new THREE.Matrix4().makeRotationZ((evaluate(c.rotate, t, 0) * Math.PI) / 180))
      .multiply(matrix.move(-doc.width / 2 - evaluate(c.x, t, 0) * parallax, -doc.height / 2 - evaluate(c.y, t, 0) * parallax));
  }

  function drawPlanes(scene: SceneDoc, planes: PlaneDoc[], t: number, to: THREE.WebGLRenderTarget, hidden: Set<string>) {
    const placed = new Map<string, { world: THREE.Matrix4; opacity: number } | null>();
    const u = planeMaterial.uniforms;
    for (const p of planes) {
      const state = planeState(p, t);
      const parent = p.parent ? placed.get(p.parent) : undefined;
      if (!state || parent === null) { placed.set(p.id, null); continue; }
      const world = (parent ? parent.world.clone() : new THREE.Matrix4()).multiply(localMatrix(p, state));
      const opacity = (parent ? parent.opacity : 1) * state.opacity;
      placed.set(p.id, { world, opacity });
      const texture = textures.get(p.id);
      if (!texture || opacity <= 0.001 || hidden.has(p.id)) continue;
      const image = texture.image as ImageBitmap;
      const capture = image.width / p.rect[2];
      u.uMap!.value = texture;
      (u.uModel!.value as THREE.Matrix4).copy(cameraMatrix(scene, t, p.depth)).multiply(world);
      (u.uRect!.value as THREE.Vector4).set(...p.rect);
      (u.uTexel!.value as THREE.Vector2).set(1 / image.width, 1 / image.height);
      (u.uSpan!.value as THREE.Vector2).set((p.box[0] - p.rect[0]) / p.rect[2], p.box[2] / p.rect[2] || 1);
      (u.uClip!.value as THREE.Vector4).set(...(p.clip ?? [0, 0, -1, -1] as Rect));
      u.uOpacity!.value = opacity;
      u.uBlur!.value = state.blur * capture;
      u.uGlow!.value = state.glow * capture;
      u.uGrow!.value = state.blur + state.glow * 2;
      u.uReveal!.value = state.reveal;
      const [source, destination] = BLENDS[p.blend];
      planeMaterial.blendSrc = source;
      planeMaterial.blendDst = destination;
      renderer.setRenderTarget(to);
      renderer.render(planeSceneRoot, flat);
    }
  }

  // ---- particles and 3D, built once per layer ----
  const particleFields = new Map<LayerDoc, { scene: THREE.Scene; material: THREE.ShaderMaterial }>();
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
    field = { scene: new THREE.Scene().add(points), material: shader };
    particleFields.set(layer, field);
    return field;
  }

  const worlds = new Map<LayerDoc, Scene3D>();
  /** Builds the 3D scenes; returns the project files the worlds of each scene loaded. */
  async function prepare(): Promise<string[][]> {
    const files = doc.scenes.map(() => new Set<string>());
    for (const [index, scene] of doc.scenes.entries()) {
      for (const layer of scene.layers) {
        if (layer.kind !== '3d') continue;
        worlds.set(layer, await createScene3D(layer.spec, {
          renderer, width, height, theme: doc.theme, floatType,
          screen: (id) => screenTexture(`${scene.id}/${id}`),
          optics, used: (path) => files[index]!.add(path),
        }));
      }
    }
    return files.map((set) => [...set].sort());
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
        if (!layer.texture) drawPlanes(scene, layer.planes, t, to, hidden);
      } else {
        if (t < layer.spec.at) continue;
        over.uniforms.uMap!.value = exposeWorld(layer, worlds.get(layer)!, t - offset).texture;
        over.uniforms.uOpacity!.value = layer.spec.at > 0 ? Math.min(1, (t - layer.spec.at) / 0.6) : 1;
        draw(over, to);
      }
    }
  }

  /** Composite of the video at time `t`, `offset` seconds from its frame's own time, before effects; returns the effects to apply. */
  function composite(t: number, to: THREE.WebGLRenderTarget, hidden: Set<string>, offset: number): Effects {
    const index = sceneAt(doc, t);
    const scene = doc.scenes[index]!;
    const local = t - scene.start;
    renderScene(index, local, current, hidden, offset);
    const move = scene.transition;
    if (!move || index === 0 || local >= move.duration) {
      copy.uniforms.uMap!.value = current.texture;
      draw(copy, to);
      return scene.effects;
    }
    const before = doc.scenes[index - 1]!;
    renderScene(index - 1, before.duration + local, previous, hidden, offset);
    const progress = ease('inOutCubic', local / move.duration);
    transition.uniforms.uFrom!.value = previous.texture;
    transition.uniforms.uTo!.value = current.texture;
    transition.uniforms.uProgress!.value = progress;
    transition.uniforms.uType!.value = TRANSITIONS.indexOf(move.type);
    draw(transition, to);
    return Object.fromEntries(EFFECTS.map((k) => [k, (before.effects[k] ?? 0) * (1 - progress) + (scene.effects[k] ?? 0) * progress]));
  }

  // The finished frame, 8-bit like the canvas: the encoder, the read-back paths and the canvas all start from it.
  const final = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, depthBuffer: false });

  /** Draws frame `frame` into `final` (effects applied); nothing is shown on the canvas. */
  function renderFinal(frame: number, hide: string[] = []) {
    const hidden = new Set(hide);
    const t = frame / doc.fps;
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
      const scene = doc.scenes[sceneAt(doc, t)]!;
      const earliest = scene.transition ? -t : scene.start - t;
      for (let i = 0; i < options.motionBlur; i++) {
        const offset = Math.max(earliest, ((i + 0.5) / options.motionBlur - 0.5) * SHUTTER / doc.fps);
        const sample = composite(t + offset, composed, hidden, offset);
        if (i === Math.floor(options.motionBlur / 2)) effects = sample; // grade and bloom follow the frame's own time
        add.uniforms.uMap!.value = composed.texture;
        add.uniforms.uOpacity!.value = 1 / options.motionBlur;
        draw(add, accumulated);
      }
      source = accumulated;
    } else effects = composite(t, composed, hidden, 0);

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
    u.uSeed!.value = ((frame * 0.6180339887) % 1) * 100; // never repeats within a video
    for (const k of EFFECTS) u[`u${k[0]!.toUpperCase()}${k.slice(1)}`]!.value = effects![k] ?? 0;
    draw(post, final);
  }

  /** Draws a frame and shows it on the canvas (for stills, checks and previews). */
  function renderFrame(frame: number, hide: string[] = []) {
    renderFinal(frame, hide);
    copy.uniforms.uMap!.value = final.texture;
    copy.uniforms.uOpacity!.value = 1;
    draw(copy, null);
  }

  // ---- encoding ----
  const config = encoderConfig(width, height, doc.fps, options.bitrate);
  let chunks: Uint8Array[] = [];
  let pending = 0;
  let part = 0;
  let uploads: Promise<void> = Promise.resolve();
  let colorSpace: VideoColorSpaceInit | null = null;
  let failure: Error | null = null;

  const encoderSupport = () => probeEncoder(config);

  // Frames reach the encoder as I420 that the GPU has already converted to BT.709 limited range, so every encoder,
  // hardware or software, on every platform, writes the same, correctly tagged colours (see shaders.yuvFragment).
  const yuvColumns = Math.ceil(width / 4);
  const yuvTarget = new THREE.WebGLRenderTarget(yuvColumns, height * 2, {
    type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  const yuv = material(glsl.yuvFragment, { uMap: null, uSize: new THREE.Vector2(width, height) });
  const yuvBytes = new Uint8Array(yuvColumns * 4 * height * 2);
  const stride = yuvColumns * 4;
  const yuvLayout: PlaneLayout[] = [
    { offset: 0, stride },
    { offset: height * stride, stride },
    { offset: height * 1.5 * stride, stride },
  ];
  /** The finished frame as I420 in `yuvBytes` (rows padded to `stride`), converted on the GPU. */
  function readI420() {
    yuv.uniforms.uMap!.value = final.texture;
    draw(yuv, yuvTarget);
    renderer.readRenderTargetPixels(yuvTarget, 0, 0, yuvColumns, height * 2, yuvBytes);
  }
  /** The same, packed without padding as FFmpeg's yuv420p expects: Y, then U, then V. */
  const packed = new Uint8Array(width * height * 1.5);
  function packedI420() {
    readI420();
    const half = width / 2;
    if (stride === width) packed.set(yuvBytes.subarray(0, width * height), 0);
    else for (let y = 0; y < height; y++) packed.set(yuvBytes.subarray(y * stride, y * stride + width), y * width);
    for (const [plane, from] of [[0, height * stride], [1, height * 1.5 * stride]] as const) {
      const to = width * height + plane * half * (height / 2);
      for (let y = 0; y < height / 2; y++) packed.set(yuvBytes.subarray(from + y * stride, from + y * stride + half), to + y * half);
    }
    return packed;
  }
  const BT709: VideoColorSpaceInit = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };

  function i420Frame(timestamp: number, duration: number) {
    readI420();
    return new VideoFrame(yuvBytes, { format: 'I420', codedWidth: width, codedHeight: height, timestamp, duration, layout: yuvLayout, colorSpace: BT709 });
  }

  /** Encodes frames [from, to) with the GPU and uploads the H.264 stream. */
  let encoder: VideoEncoder | null = null;
  let count = 0;
  /** Sends what has been encoded so far; the server appends, so memory stays small however long the scene. */
  function upload(name: string, last: boolean) {
    const body = new Blob(chunks as BlobPart[]);
    chunks = [];
    pending = 0;
    const index = part++;
    uploads = uploads.then(async () => {
      const response = await fetch(`/segment/${name}?part=${index}&last=${last ? 1 : 0}`, { method: 'POST', body, headers: { 'x-kl-token': options.token } });
      if (!response.ok) throw new Error(`Saving the video failed (${response.status}).`);
    });
    return uploads;
  }

  let segmentName = '';
  async function startSegment(mode: 'hardware' | 'software', name: string, bitrate: number | null = null) {
    chunks = [];
    pending = 0;
    part = 0;
    uploads = Promise.resolve();
    failure = null;
    segmentName = name;
    count = 0;
    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        chunks.push(data);
        pending += data.length;
        if (pending >= 4 * 1024 * 1024) void upload(segmentName, false).catch((error) => { failure = error; });
        if (meta?.decoderConfig?.colorSpace) colorSpace = meta.decoderConfig.colorSpace;
      },
      error: (error) => { failure = error; },
    });
    encoder.configure({ ...encoderConfig(width, height, doc.fps, bitrate ?? options.bitrate), hardwareAcceleration: mode === 'hardware' ? 'prefer-hardware' : 'prefer-software' });
  }

  async function encodeFrame(frame: number) {
    renderFinal(frame);
    const image = i420Frame(Math.round((count * 1e6) / doc.fps), Math.round(1e6 / doc.fps));
    encoder!.encode(image, { keyFrame: count % Math.round(doc.fps * 2) === 0 });
    image.close();
    count++;
    while (encoder!.encodeQueueSize > 4) await new Promise((done) => encoder!.addEventListener('dequeue', done, { once: true }));
    if (failure) throw failure;
  }

  async function finishSegment() {
    await encoder!.flush();
    encoder!.close();
    await uploads;
    if (failure) throw failure;
    await upload(segmentName, true);
    return colorSpace;
  }

  /** Stops a segment that failed part-way, so the next one starts from a clean encoder. */
  function abortSegment() {
    try { if (encoder && encoder.state !== 'closed') encoder.close(); } catch { /* already closed */ }
    chunks = [];
    pending = 0;
  }

  const setLive = (items: { plane: string; url: string }[]) =>
    Promise.all(items.map((i) => setTexture(i.plane, i.url, false))).then(() => undefined);

  /** Takes this frame's live photographs or draws its live planes, then encodes it: one call from the engine. */
  async function encodeWith(items: { plane: string; url: string }[], frame: number, shots?: LiveFrame) {
    const drawn = shots ? await drawLive(shots.shots, shots.fresh) : 0;
    await setLive(items);
    await encodeFrame(frame);
    return drawn;
  }

  async function encodeRange(from: number, to: number) {
    for (let f = from; f < to; f++) await encodeFrame(f);
  }

  /** When FFmpeg encodes: send raw RGBA (bottom row first; straight alpha when transparent). */
  const pixels = new Uint8Array(width * height * 4);
  let sending: Promise<unknown> = Promise.resolve();
  // Frames go over a WebSocket to this page's own server (see engine/uplink.ts); HTTP is the fallback.
  let uplink: Promise<WebSocket | null> | null = null;
  const replies: ((text: string) => void)[] = [];
  const openUplink = () => (uplink ??= new Promise<WebSocket | null>((resolve) => {
    let socket: WebSocket;
    try { socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/uplink`, [`kinelume.${options.token}`]); } catch { resolve(null); return; }
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => resolve(socket);
    socket.onerror = () => resolve(null);
    socket.onclose = () => { uplink = null; for (const reply of replies.splice(0)) reply('error: the uplink closed'); };
    socket.onmessage = (event) => replies.shift()?.(String(event.data));
  }));
  async function postRaw(name: string, body: Blob) {
    const socket = await openUplink();
    if (socket && socket.readyState === WebSocket.OPEN) {
      const label = new TextEncoder().encode(name);
      const reply = new Promise<string>((done) => replies.push(done));
      socket.send(new Blob([new Uint8Array([label.length]), label, body]));
      const text = await reply;
      if (text !== 'ok') throw new Error(`Sending a frame to FFmpeg failed (${text}).`);
      return;
    }
    const response = await fetch(`/raw/${name}`, { method: 'POST', body, headers: { 'x-kl-token': options.token } });
    if (!response.ok) throw new Error(`Sending a frame to FFmpeg failed (${response.status}).`);
  }
  /**
   * Returns once the frame is on its way, so the next one is drawn while this one travels. One frame travels at a
   * time, which keeps them in order; a failure is thrown by the next frame or by flushRaw.
   */
  async function sendRaw(name: string, frame: number, items: { plane: string; url: string }[] = [], shots?: LiveFrame, format: 'rgba' | 'i420' = 'rgba') {
    const drawn = shots ? await drawLive(shots.shots, shots.fresh) : 0;
    await setLive(items);
    renderFinal(frame);
    let body: Blob;
    if (format === 'i420') body = new Blob([packedI420()]);
    else {
      renderer.readRenderTargetPixels(final, 0, 0, width, height, pixels);
      body = new Blob([pixels]);
    }
    await sending;
    sending = postRaw(name, body);
    sending.catch(() => { /* thrown where it is awaited */ });
    return drawn;
  }
  /** Waits for the last frame to arrive, and leaves the line clear for the next segment even after a failure. */
  async function flushRaw() {
    const last = sending;
    sending = Promise.resolve();
    await last;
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

  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));

  return {
    width, height, gpu, transparent, setTexture, prefetch, encodeWith, prepare, renderFrame, measure, encoderSupport,
    /** GPU problems since the last call. */
    errors: () => errors.splice(0),
    startSegment, encodeFrame, encodeRange, finishSegment, abortSegment, sendRaw, flushRaw, openLive, drawLive,
    png: () => canvas.toDataURL('image/png'),
  };
}

export type Compositor = Awaited<ReturnType<typeof setup>>;

(window as any).__setup = async (doc: VideoDoc, options: CompositorOptions) => {
  (window as any).__comp = await setup(doc, options);
};
// The browser's first encoder query takes about a second (the media stack starts up); later ones are instant. Start it
// as soon as this page loads, while the stage page is still laying the video out.
const warmUp = probeEncoder(encoderConfig(1920, 1080, 30, null)).catch(() => null);
(window as any).__probeEncoder = async (width: number, height: number, fps: number, bitrate: number | null) => {
  await warmUp;
  return probeEncoder(encoderConfig(width, height, fps, bitrate));
};
