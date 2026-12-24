// The compositor: moves photographed planes, draws shader and 3D layers, applies effects and hands frames to an encoder.
// Scenes are loaded one at a time (their photographs and 3D) and dropped when they are over, so the memory a video needs
// depends on its largest scene, not on its length.
import * as THREE from 'three';
import { ease } from '../shared/anim';
import { GRADE_VECTORS, gradeNumbers, mixGrades } from '../shared/grade';
import { overlaps, sceneOf, seedOf, SHUTTER, TRANSITIONS } from '../shared/timeline';
import type { Direction, Effects, LayerDoc, LiveFrame, Measurement, Rect, SceneDoc, VideoDoc } from '../shared/types';
import { createEncoding, encoderConfig, probeEncoder } from './encode';
import { createClerks, createLive } from './live';
import { mediaUrl } from '../shared/media';
import { createLedger } from './memory';
import { colourLook } from './models';
import { createOptics } from './optics';
import { createPlanes, premultiplied } from './planes';
import { createScene3D, inspectModel, type Scene3D } from './scene3d';
import * as glsl from './shaders';
import type { FileKind } from '../kiln/files';
import { createGather, look } from './gather';
import { base64, createSheet } from './sheet';

// Worlds (project files written in three.js) must use this copy of three.js: objects of another copy would not draw.
(window as any).__klThree = THREE;

/** Photographs being saved may hold this many bytes at once. */
const IN_FLIGHT = 120e6;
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
  /** Give every pixel of a 3D scene every sample, also where fewer are enough (see gather.ts): slower, to compare. */
  thorough?: boolean;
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
  const ledger = createLedger(renderer.getContext() as WebGL2RenderingContext);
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
  /**
   * Full-size buffers, lent for as long as they are needed. At 4K one takes 66 MB, so what a frame does not use must not
   * take any: a video without transitions never makes the buffers for them.
   */
  const idle: THREE.WebGLRenderTarget[] = [];
  const borrow = () => idle.pop() ?? target(width, height);
  const giveBack = (...lent: THREE.WebGLRenderTarget[]) => { idle.push(...lent); };
  const optics = createOptics(renderer, width, height, floatType);
  let bloom: (readonly [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget])[] | null = null;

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

  const gather = createGather({ renderer, width, height, draw, borrow, giveBack, thorough: options.thorough });
  const backdrop = material(glsl.backdropFragment, { uTime: 0, uType: 0, uIntensity: 1, uAspect: width / height, uColors: [] }, { depthTest: false, depthWrite: false });
  const transition = material(glsl.transitionFragment, { uFrom: null, uTo: null, uProgress: 0, uType: 0, uAspect: width / height, uDirection: new THREE.Vector2(), uSeed: 0, uColor: rgb(doc.theme.colors.bg) });
  /** Shaders that projects bring for their transitions, by source. */
  const brought = new Map<string, THREE.ShaderMaterial>();
  const bright = material(glsl.brightFragment, { uMap: null });
  const blur = material(glsl.blurFragment, { uMap: null, uStep: new THREE.Vector2() });
  const post = material(glsl.postFragment, {
    uMap: null, uBloom1: null, uBloom2: null, uBloom3: null, uSeed: 0, uAspect: width / height,
    uBloom: 0, uGrain: 0, uVignette: 0, uAberration: 0, uExposure: 0, uContrast: 0, uSaturation: 0, uTemperature: 0, uTransparent: transparent ? 1 : 0,
    uLut: null, uLutAmount: 0, uLutSize: 2, uHalation: 0, uLetterbox: 0, uGrade: Array.from({ length: GRADE_VECTORS }, () => new THREE.Vector4()),
  });
  const copy = material(glsl.copyFragment, { uMap: null, uOpacity: 1 });
  /** Colour looks (.cube files), by path. */
  const looks = new Map<string, THREE.Data3DTexture>();
  const add = material(glsl.copyFragment, { uMap: null, uOpacity: 1 }, {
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

  /** The 3D images of the frame being drawn: motion blur of the 2D layers must not draw them again. */
  const images = new Map<LayerDoc, THREE.WebGLRenderTarget>();

  /** A frame that is only measured (is this text readable?) needs no more samples than smooth edges take. */
  let hasty = false;
  /**
   * How many samples a tile may get when `asked` are asked for. What a scene asks for is enough for most of a picture; what
   * races past or lies far out of focus shows as separate copies then, so it may have twice as many. Drafts do without, and
   * so does a painted picture: its brush strokes smooth away what the others would, at nearly half the time.
   */
  const limit = (asked: number, painted: boolean) => (hasty ? Math.min(8, asked) : asked < 16 || options.scale < 1 || options.thorough ? asked : Math.min(128, Math.max(32, painted ? asked : asked * 2)));

  /** The part of the height that a letterbox leaves open (from 0 to 1), and a little more. */
  const seen = (shape = 0): [number, number] => {
    const share = shape > width / height ? width / height / shape : 1;
    return [Math.max(0, 0.48 - share / 2), Math.min(1, 0.52 + share / 2)];
  };

  /**
   * The light a 3D scene sends to the film during one frame: an average of samples spread over the shutter's opening and
   * the lens. Averaging light, before tone mapping, is what makes a moving spark a bright streak instead of a grey one.
   */
  function exposeWorld(layer: LayerDoc, world: Scene3D, centre: number, bars?: [number, number]): THREE.WebGLRenderTarget {
    const known = images.get(layer);
    if (known) return known;
    const settings = world.settings(centre), asked = world.count(options.motionBlur), count = limit(asked, settings.paint > 0);
    const light = gather.expose(count, (i, hold) => {
      const offset = options.motionBlur > 1 ? ((look(i).moment - 0.5) * SHUTTER) / doc.fps : 0;
      return world.sampleAt(centre + offset, i, count, hold);
    }, { asked, exposure: settings.exposure, bars });
    const image = borrow();
    renderer.setRenderTarget(image);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    optics.develop(light.texture, image, settings, 1);
    giveBack(light);
    images.set(layer, image);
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
  function composite(index: number, local: number, to: THREE.WebGLRenderTarget, hidden: Set<string>, offset: number): Effects & { grading?: number[] } {
    if (local < 0 && index > 0) return composite(index - 1, doc.scenes[index - 1]!.duration + local, to, hidden, offset);
    const scene = doc.scenes[index]!;
    const move = scene.transition;
    if (!move || index === 0 || local >= move.duration) {
      renderScene(index, local, to, hidden, offset);
      return scene.effects;
    }
    const before = doc.scenes[index - 1]!;
    const current = borrow(), previous = borrow();
    renderScene(index, local, current, hidden, offset);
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
    giveBack(current, previous);
    // One look at a time: it fades out with its scene, and the other one in.
    const look = (progress < 0.5 ? before : scene).effects.lut ?? before.effects.lut ?? scene.effects.lut, share = (e: Effects) => (look && e.lut === look ? e.lutAmount ?? 1 : 0);
    const [one, two] = [before.effects, scene.effects];
    return { ...Object.fromEntries(EFFECTS.map((k) => [k, (before.effects[k] ?? 0) * (1 - progress) + (scene.effects[k] ?? 0) * progress])),
      halation: (one.halation ?? 0) * (1 - progress) + (two.halation ?? 0) * progress, letterbox: progress < 0.5 ? one.letterbox : two.letterbox,
      grading: mixGrades(gradeNumbers(one.grade), gradeNumbers(two.grade), progress), lut: look, lutAmount: share(before.effects) * (1 - progress) + share(scene.effects) * progress };
  }

  // The finished frame, 8-bit like the canvas: the encoder, the read-back paths and the canvas all start from it.
  const final = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, depthBuffer: false });

  /** Whether the flat layers of a scene look the same at all these moments: then one of them is enough. */
  function resting(scene: SceneDoc, moments: number[]) {
    for (const layer of scene.layers) {
      if (layer.kind === 'backdrop') { if (layer.speed) return false; }
      else if (layer.kind === 'particles') { if (moments.some((t) => t >= layer.at)) return false; }
      else if (layer.kind === '3d') { if (layer.spec.at > 0 && moments.some((t) => t >= layer.spec.at && t < layer.spec.at + 0.6 || (t < layer.spec.at) !== (moments[0]! < layer.spec.at))) return false; }
      else if (!layer.texture) {
        const [first, ...rest] = moments.map((t) => planes.place(scene, layer.planes, t));
        for (const other of rest) {
          if (other.size !== first!.size) return false;
          for (const [id, a] of first!) {
            const b = other.get(id);
            if (!b || a.opacity !== b.opacity || a.blur !== b.blur || a.state.glow !== b.state.glow || a.state.reveal !== b.state.reveal || !a.matrix.equals(b.matrix)) return false;
          }
        }
      }
    }
    return true;
  }

  /** Draws frame `frame` into `final` (effects applied); nothing is shown on the canvas. */
  function renderFinal(frame: number, hide: string[] = []) {
    const hidden = new Set(hide);
    // Counted from the scene's own first frame, so the same scene gives the same pictures wherever it stands in the video.
    const index = sceneOf(doc, frame);
    const scene = doc.scenes[index]!;
    const local = frame - scene.first;
    const t = local / doc.fps;
    let effects: Effects & { grading?: number[] };
    giveBack(...images.values());
    images.clear();
    // The 3D first: the buffers it is gathered in are free again when the flat layers need theirs.
    const moving = index > 0 && overlaps(scene, t, doc.fps, options.motionBlur);
    for (const layer of scene.layers) if (layer.kind === '3d' && t >= layer.spec.at) exposeWorld(layer, worlds.get(layer)!, t, moving ? undefined : seen(scene.effects.letterbox));
    if (moving) for (const layer of doc.scenes[index - 1]!.layers) if (layer.kind === '3d') exposeWorld(layer, worlds.get(layer)!, doc.scenes[index - 1]!.duration + t);
    let source = borrow();
    // A shutter never stays open across a cut: the first frame of a scene shows nothing of the scene before it.
    const earliest = scene.transition ? -Infinity : -t;
    const moments = Array.from({ length: Math.max(1, options.motionBlur) }, (_, i) => (options.motionBlur > 1 ? Math.max(earliest, ((i + 0.5) / options.motionBlur - 0.5) * SHUTTER / doc.fps) : 0));
    if (moments.length > 1 && (moving || !resting(scene, moments.map((offset) => t + offset)))) {
      // Every frame is a pure function of time, so motion blur is an average of nearby times.
      const sum = borrow();
      renderer.setRenderTarget(sum);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      for (const [i, offset] of moments.entries()) {
        const sample = composite(index, t + offset, source, hidden, offset);
        if (i === Math.floor(moments.length / 2)) effects = sample; // grade and bloom follow the frame's own time
        add.uniforms.uMap!.value = source.texture;
        add.uniforms.uOpacity!.value = 1 / moments.length;
        draw(add, sum);
      }
      giveBack(source);
      source = sum;
    } else effects = composite(index, t, source, hidden, 0);

    if ((effects!.bloom ?? 0) > 0 || (effects!.halation ?? 0) > 0) {
      bloom ??= [2, 4, 8].map((d) => [target(width / d, height / d), target(width / d, height / d)] as const);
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
    for (const i of [0, 1, 2]) u[`uBloom${i + 1}`]!.value = bloom?.[i]![0].texture ?? null;
    u.uSeed!.value = ((local * 0.6180339887 + (seedOf(scene.id) % 9973) / 9973) % 1) * 100; // never repeats within a scene
    for (const k of EFFECTS) u[`u${k[0]!.toUpperCase()}${k.slice(1)}`]!.value = effects![k] ?? 0;
    // Grain is one pixel wide. A larger picture has more of it, each less seen, and to an encoder it is all detail to keep.
    u.uGrain!.value *= Math.min(1, 1080 / Math.min(width, height));
    u.uHalation!.value = effects!.halation ?? 0;
    u.uLetterbox!.value = effects!.letterbox ?? 0;
    const grading = effects!.grading ?? gradeNumbers(effects!.grade);
    (u.uGrade!.value as THREE.Vector4[]).forEach((v, i) => v.fromArray(grading, i * 4));
    const look = effects!.lut ? looks.get(effects!.lut) : undefined;
    u.uLut!.value = look ?? null;
    u.uLutAmount!.value = look ? effects!.lutAmount ?? 1 : 0;
    u.uLutSize!.value = look?.image.width ?? 2;
    draw(post, final);
    giveBack(source);
  }

  /** Draws a frame and shows it on the canvas (for stills, checks and previews). */
  function renderFrame(frame: number, hide: string[] = [], quick = false) {
    hasty = quick;
    try { renderFinal(frame, hide); } finally { hasty = false; }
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
    const files: { done: Promise<void>; bytes: number }[] = [];
    const keys = new Map(items.map(({ plane, key }) => [plane, key]));
    await live.photograph(items.map(({ plane }) => plane), sceneIndex, 0, false, async (plane, picture) => {
      const { shown, saved } = take(picture), key = keys.get(plane)!;
      const file = saved.then((png) => encoding.post('photo', key, png));
      file.catch(() => { /* reported by `saved` */ });
      const [, , w, h] = planes.rects.get(plane)!;
      files.push({ done: file, bytes: w * h * (planes.scales.get(plane)! * options.scale) ** 2 * 4 });
      saving.add(file);
      void file.then(() => saving.delete(file), () => {});
      const show = shown.then((image) => { planes.show(plane, image, planes.rects.get(plane)!, true); inHand.add(plane); });
      show.catch(() => { /* thrown below */ });
      ready.push(show);
      // A few pictures ahead of the threads is enough; more would only fill memory, and large ones fill it quickly.
      while (files.length >= 12 || files.reduce((sum, f) => sum + f.bytes, 0) > IN_FLIGHT) await files.shift()!.done;
    });
    await Promise.all(ready);
  }
  /** Resolves once every photograph taken so far is in the cache. */
  const saved = () => Promise.all(saving).then(() => undefined);

  /** Shows an element without its letters until `putBack` (see `Session.drawWithoutText`). */
  let putBack: (() => void) | null = null;
  async function knockOut(plane: string, sceneIndex: number, t: number) {
    await live.photograph([plane], sceneIndex, t, true, (id, picture) => { putBack = planes.lend(id, picture); });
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
    /** What this page holds on the graphics card. */
    memory: ledger.report, bytes: ledger.bytes,
    /** What the last 3D picture took: samples drawn, and samples per pixel on average. */
    spent: () => ({ ...gather.spent }),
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
/** Builds a model on its own: what it is made of, and a file of it when asked for (an OBJ brings its materials). */
(window as any).__inspectModel = async (src: string, props: unknown, kind: FileKind | null, materials?: string) => {
  const { report, file } = await inspectModel(src, props), made = kind && file(kind, { materials });
  return { report, file: made ? await base64(made.obj) : null, mtl: made?.mtl ? await base64(made.mtl) : null };
};
// The browser's first encoder query takes about a second (the media stack starts up); later ones are instant. Start it
// as soon as this page loads, while the stage page is still laying the video out.
const warmUp = probeEncoder(encoderConfig(1920, 1080, 30, null)).catch(() => null);
(window as any).__probeEncoder = async (width: number, height: number, fps: number, bitrate: number | null) => {
  await warmUp;
  return probeEncoder(encoderConfig(width, height, fps, bitrate));
};
