// Photographs on the GPU: their textures, where each one is at a moment, and drawing them.
import * as THREE from 'three';
import { evaluate } from '../shared/anim';
import { GRADE_VECTORS, gradeNumbers } from '../shared/grade';
import { planeState, type PlaneState } from '../shared/timeline';
import type { PlaneDoc, Rect, SceneDoc, VideoDoc } from '../shared/types';
import * as glsl from './shaders';

/**
 * What a plane shows, and the part of the scene (in CSS pixels) that it covers. `size` is that of the picture on the GPU:
 * the image cannot tell, since a live element's canvas is reused and changes size itself.
 */
interface Shown { texture: THREE.Texture; rect: Rect; size: string }

/** A plane at a moment. `matrix` takes a point of the scene as laid out to where the camera sees it, in CSS pixels. */
export interface Placed { matrix: THREE.Matrix4; world: THREE.Matrix4; opacity: number; state: PlaneState; blur: number }

/** So many photographs are fetched and decoded side by side. */
const AT_ONCE = 24;

const RAD = Math.PI / 180;
const move = (x: number, y: number, z = 0) => new THREE.Matrix4().makeTranslation(x, y, z);
const scale = (x: number, y: number) => new THREE.Matrix4().makeScale(x, y, 1);

export const premultiplied = {
  transparent: true, depthTest: false, depthWrite: false,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

const BLENDS = {
  normal: [THREE.OneFactor, THREE.OneMinusSrcAlphaFactor],
  add: [THREE.OneFactor, THREE.OneFactor],
  screen: [THREE.OneFactor, THREE.OneMinusSrcColorFactor],
  multiply: [THREE.DstColorFactor, THREE.OneMinusSrcAlphaFactor],
} as const;

export function createPlanes(renderer: THREE.WebGLRenderer, doc: VideoDoc, width: number, height: number) {
  const shown = new Map<string, Shown>();
  /** Elements that 3D surfaces show: worlds may still take copies of their pictures. */
  const textured = new Set(doc.scenes.flatMap((s) => s.layers.flatMap((l) => (l.kind === 'html' && l.texture ? l.planes.map((p) => p.id) : []))));
  const screens = new Map<string, THREE.Texture>();
  const scales = new Map(doc.scenes.flatMap((s) => s.layers.flatMap((l) => (l.kind === 'html' ? l.planes.map((p) => [p.id, p.capture.scale] as const) : []))));
  const rects = new Map(doc.scenes.flatMap((s) => s.layers.flatMap((l) => (l.kind === 'html' ? l.planes.map((p) => [p.id, p.rect] as const) : []))));

  // Photographs fetched and decoded ahead of use, so decoding overlaps with encoding the previous frame.
  const decoded = new Map<string, Promise<ImageBitmap>>();
  const decode = (blob: Blob) => createImageBitmap(blob, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
  // A few at a time: a scene with a thousand small elements (long captions) would ask for more at once than Chrome can take.
  let loading = 0;
  const queue: (() => void)[] = [];
  const load = async (url: string) => {
    if (loading >= AT_ONCE) await new Promise<void>((go) => { queue.push(go); });
    loading++;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load a photograph (${response.status}): ${url}`);
      return await decode(await response.blob());
    } finally {
      loading--;
      queue.shift()?.();
    }
  };
  function prefetch(urls: string[]) {
    for (const url of urls) {
      if (decoded.has(url)) continue;
      const picture = load(url);
      picture.catch(() => { /* thrown where it is used */ });
      decoded.set(url, picture);
    }
  }

  /** `mips: false` for photographs that are replaced every frame: they are shown at about their own size. */
  async function setPhoto(id: string, source: string | Blob, mips = true) {
    const pending = typeof source === 'string' ? decoded.get(source) : decode(source);
    if (typeof source === 'string') decoded.delete(source);
    show(id, await (pending ?? load(source as string)), rects.get(id)!, mips);
  }

  /**
   * Puts an image behind a plane: a decoded photograph (premultiplied when decoded) or a canvas the live page was drawn
   * into (premultiplied inside the canvas, and kept so when uploaded). Either way the texture holds premultiplied colour.
   */
  function show(id: string, image: ImageBitmap | HTMLCanvasElement, rect: Rect, mips: boolean) {
    const before = shown.get(id);
    const known = before?.texture;
    const size = `${image.width}x${image.height}`;
    const fits = !!known && before!.size === size && known.generateMipmaps === mips;
    if (known && !fits) known.dispose();
    const previous = known?.image as ImageBitmap | HTMLCanvasElement | undefined;
    const texture = fits ? known : new THREE.Texture();
    texture.image = image;
    texture.flipY = false;
    texture.premultiplyAlpha = image instanceof HTMLCanvasElement;
    texture.colorSpace = THREE.NoColorSpace;
    texture.generateMipmaps = mips;
    texture.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    texture.needsUpdate = true;
    // Once a photograph is on the graphics card, the copy in this page's memory is not needed.
    texture.onUpdate = mips && 'close' in image && !textured.has(id) ? () => { texture.onUpdate = null; texture.image = { width: image.width, height: image.height }; image.close(); } : null;
    shown.set(id, { texture, rect, size });
    const screen = screens.get(id);
    if (screen) {
      if (before?.size !== size) screen.dispose();
      screen.image = image;
      screen.needsUpdate = true;
    }
    // The GPU has its own copy now.
    if (previous && previous !== image && 'close' in previous) previous.close();
  }

  /** Shows another image in a plane's place for a moment; returns what puts the first one back. */
  function lend(id: string, image: ImageBitmap): () => void {
    const own = shown.get(id);
    shown.delete(id);
    show(id, image, rects.get(id)!, true);
    return () => {
      shown.get(id)?.texture.dispose();
      image.close();
      if (own) shown.set(id, own); else shown.delete(id);
    };
  }

  /** The same photograph, tagged as sRGB so 3D lighting treats it correctly. */
  function screen(id: string): THREE.Texture {
    let texture = screens.get(id);
    if (!texture) {
      // Until the photograph arrives a 1×1 stand-in is used; `show` swaps it in when it does.
      const holder = document.createElement('canvas');
      holder.width = holder.height = 1;
      texture = new THREE.Texture((shown.get(id)?.texture.image as ImageBitmap | undefined) ?? holder);
      // The image is stored top row first; this turns it the right way up for ordinary texture coordinates (v upwards).
      texture.flipY = false;
      texture.repeat.set(1, -1);
      texture.offset.set(0, 1);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      texture.needsUpdate = true;
      screens.set(id, texture);
    }
    return texture;
  }

  /** Frees the photographs of planes that are no longer needed. */
  function drop(ids: string[]) {
    for (const id of ids) {
      const texture = shown.get(id)?.texture;
      screens.get(id)?.dispose();
      screens.delete(id);
      if (!texture) continue;
      texture.dispose();
      const image = texture.image as ImageBitmap | HTMLCanvasElement;
      if ('close' in image) image.close();
      shown.delete(id);
    }
  }

  function camera(scene: SceneDoc, t: number, depth: number): THREE.Matrix4 {
    const c = scene.camera;
    const parallax = 1 + depth;
    const zoom = 1 + (evaluate(c.scale, t, 1) - 1) * parallax;
    return move(doc.width / 2, doc.height / 2)
      .multiply(scale(zoom, zoom))
      .multiply(new THREE.Matrix4().makeRotationZ(evaluate(c.rotate, t, 0) * RAD))
      .multiply(move(-doc.width / 2 - evaluate(c.x, t, 0) * parallax, -doc.height / 2 - evaluate(c.y, t, 0) * parallax));
  }

  function local(p: PlaneDoc, s: PlaneState): THREE.Matrix4 {
    const ox = p.box[0] + p.box[2] / 2;
    const oy = p.box[1] + p.box[3] / 2;
    return move(ox + s.x, oy + s.y, s.z)
      .multiply(new THREE.Matrix4().makeRotationZ(s.rotate * RAD))
      .multiply(new THREE.Matrix4().makeRotationX(s.rotateX * RAD))
      .multiply(new THREE.Matrix4().makeRotationY(s.rotateY * RAD))
      .multiply(scale(s.scaleX, s.scaleY))
      .multiply(move(-ox, -oy));
  }

  /** Where every plane of a layer is at local time `t`; planes that are not on screen are missing. */
  function place(scene: SceneDoc, planes: PlaneDoc[], t: number): Map<string, Placed> {
    const placed = new Map<string, Placed>();
    for (const p of planes) {
      const state = planeState(p, t);
      const parent = p.parent ? placed.get(p.parent) : undefined;
      if (!state || (p.parent && !parent)) continue;
      const world = (parent ? parent.world.clone() : new THREE.Matrix4()).multiply(local(p, state));
      placed.set(p.id, {
        world, matrix: camera(scene, t, p.depth).multiply(world), state,
        // What an element does to itself it does to what is inside it.
        opacity: (parent ? parent.opacity : 1) * state.opacity, blur: state.blur + (parent ? parent.blur : 0),
      });
    }
    return placed;
  }

  // Row-major: a point of the scene as laid out (x, y, 1) to clip space (x, y, w), as the vertex shader does it.
  const half = [doc.width / 2, doc.height / 2] as const;
  const distance = doc.height * 2;
  function toLayout(matrix: THREE.Matrix4, out: THREE.Matrix3) {
    const m = matrix.elements;
    out.set(
      m[0]! / half[0], m[4]! / half[0], m[12]! / half[0] - 1,
      -m[1]! / half[1], -m[5]! / half[1], 1 - m[13]! / half[1],
      -m[2]! / distance, -m[6]! / distance, 1 - m[14]! / distance,
    );
    return out.invert();
  }

  const corners = new THREE.BufferGeometry();
  corners.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  corners.setIndex([0, 2, 1, 0, 3, 2]);
  const vectors = <T,>(make: () => T) => Array.from({ length: glsl.CLIPS }, make);
  const material = new THREE.ShaderMaterial({
    vertexShader: glsl.planeVertex, fragmentShader: glsl.planeFragment, side: THREE.DoubleSide, ...premultiplied,
    uniforms: Object.fromEntries(Object.entries({
      uMap: null, uModel: new THREE.Matrix4(), uRect: new THREE.Vector4(), uSize: new THREE.Vector2(doc.width, doc.height),
      uDistance: distance, uGrow: 0, uOpacity: 1, uBlur: 0, uGlow: 0, uReveal: 1, uResolution: new THREE.Vector2(width, height),
      uTexel: new THREE.Vector2(), uSpan: new THREE.Vector2(0, 1),
      uGrade: Array.from({ length: GRADE_VECTORS }, () => new THREE.Vector4()), uClips: 0, uClipFrom: vectors(() => new THREE.Matrix3()), uClipRect: vectors(() => new THREE.Vector4()), uClipRadii: vectors(() => new THREE.Vector4()),
    }).map(([k, value]) => [k, { value }])),
  });
  const grades = new Map<PlaneDoc, number[]>();
  const mesh = new THREE.Mesh(corners, material);
  mesh.frustumCulled = false;
  const root = new THREE.Scene().add(mesh);
  const flat = new THREE.Camera();

  function draw(scene: SceneDoc, planes: PlaneDoc[], t: number, to: THREE.WebGLRenderTarget, hidden: Set<string>) {
    const placed = place(scene, planes, t);
    const u = material.uniforms;
    let ground: THREE.Matrix4 | undefined;
    for (const p of planes) {
      const at = placed.get(p.id);
      const known = shown.get(p.id);
      if (!at || !known || at.opacity <= 0.001 || hidden.has(p.id)) continue;
      const { state } = at;
      const { rect, texture } = known;
      const image = texture.image as ImageBitmap;
      const perPixel = image.width / rect[2];
      u.uMap!.value = texture;
      (u.uModel!.value as THREE.Matrix4).copy(at.matrix);
      (u.uRect!.value as THREE.Vector4).set(...rect);
      (u.uTexel!.value as THREE.Vector2).set(1 / image.width, 1 / image.height);
      // An element inside one that is being wiped in is wiped with it.
      let wipe = p;
      let reveal = state.reveal;
      for (let q = p.parent ? planes.find((x) => x.id === p.parent) : undefined; q && reveal >= 1; q = q.parent ? planes.find((x) => x.id === q!.parent) : undefined) {
        reveal = placed.get(q.id)?.state.reveal ?? 1;
        wipe = q;
      }
      (u.uSpan!.value as THREE.Vector2).set((wipe.box[0] - rect[0]) / rect[2], wipe.box[2] / rect[2] || 1);
      u.uClips!.value = Math.min(glsl.CLIPS, p.clips.length);
      p.clips.slice(0, glsl.CLIPS).forEach((clip, i) => {
        const carrier = clip.plane ? placed.get(clip.plane)?.matrix : (ground ??= camera(scene, t, 0));
        toLayout(carrier ?? at.matrix, (u.uClipFrom!.value as THREE.Matrix3[])[i]!);
        (u.uClipRect!.value as THREE.Vector4[])[i]!.set(...clip.rect);
        (u.uClipRadii!.value as THREE.Vector4[])[i]!.set(...clip.radii);
      });
      const grade = grades.get(p) ?? grades.set(p, gradeNumbers(p.grade)).get(p)!;
      (u.uGrade!.value as THREE.Vector4[]).forEach((v, i) => v.fromArray(grade, i * 4));
      u.uOpacity!.value = at.opacity;
      u.uBlur!.value = at.blur * perPixel;
      u.uGlow!.value = state.glow * perPixel;
      u.uGrow!.value = at.blur + state.glow * 2;
      u.uReveal!.value = reveal;
      const [source, destination] = BLENDS[p.blend];
      material.blendSrc = source;
      material.blendDst = destination;
      renderer.setRenderTarget(to);
      renderer.render(root, flat);
    }
  }

  const owns = (texture: THREE.Texture) => [...screens.values()].includes(texture);

  return { rects, scales, setPhoto, prefetch, show, lend, screen, owns, drop, place, draw };
}

export type Planes = ReturnType<typeof createPlanes>;
