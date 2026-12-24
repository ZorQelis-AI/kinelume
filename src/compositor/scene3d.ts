// KineLume 3D renderer: physically based, rendered on the same GPU context as the 2D compositor.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { gltfLoader, importModel, panorama } from './models';
import { mediaUrl } from '../shared/media';
import { normals } from '../kiln/mesh';
import { reachWith } from '../kiln/rig';
import type { FileKind, FileOptions } from '../kiln/files';
import type { ModelContext, ModelFactory, Modelled } from '../kiln/model';
import { defineTheme } from '../authoring/theme';
import { evaluate, type Anim } from '../shared/anim';
import type { EnvironmentSpec, MaterialSpec, ModelReport, ObjectSpec, PartMotion, Scene3DSpec, ShapeSpec, Theme, ToneMapName, Vec3 } from '../shared/types';
import type { Sample, View, World, WorldContext, WorldFactory } from '../world';
import { pageMaterial } from '../world/kit';
import type { DevelopSettings, Optics } from './optics';
import { look, type Hold } from './gather';

export interface Scene3DContext {
  renderer: THREE.WebGLRenderer;
  /** The size of the picture; every sample is drawn at this size (see gather.ts). */
  width: number;
  height: number;
  theme: Theme;
  /** Pixel format for intermediate buffers. */
  floatType: THREE.TextureDataType;
  /** Texture of a `<Layer texture>` by layer id. */
  screen: (layer: string) => THREE.Texture;
  /** Whether a texture belongs to the compositor rather than to the scene. */
  shared: (texture: THREE.Texture) => boolean;
  optics: Optics;
  /** The curve that will turn this scene's light into colours. */
  tonemap: ToneMapName;
  /** Told about every project file a world loads, so that editing one renders the scene again. */
  used: (path: string) => void;
}

/** What worlds and lights share while one Scene3D is built and drawn. */
interface Stage {
  scene: THREE.Scene;
  uniforms: WorldContext['uniforms'];
  soft: { light: THREE.Light; radius: number; offset: THREE.Vector3 }[];
  worlds: World[];
  models: { src: string; inspect: () => ModelReport }[];
  depth: boolean;
  /** Run when the scene is no longer needed. */
  cleanup: (() => void)[];
}

/** Objects drawn after the solid ones, once the depth of those is known. */
const SEE_THROUGH = 1;
/** Solid things that get no ink line (`userData.ink = false`): grass, foliage, crowds of small things. */
const UNINKED = 2;

const RAD = Math.PI / 180;
const vec = (v: Vec3, t: number, out: THREE.Vector3) =>
  out.set(evaluate(v[0], t, 0), evaluate(v[1], t, 0), evaluate(v[2], t, 0));

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let environment: THREE.Texture | null = null;
function studioEnvironment(renderer: THREE.WebGLRenderer) {
  environment ??= new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  return environment;
}

function roundedPlane(width: number, height: number, radius: number) {
  const x = width / 2;
  const y = height / 2;
  const r = Math.min(radius, x, y);
  const outline = new THREE.Shape()
    .moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false)
    .lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false)
    .lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false)
    .lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  const geometry = new THREE.ShapeGeometry(outline, 16);
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / width + 0.5, 0.5 + position.getY(i) / height);
  return geometry;
}

async function loadMesh(key: string) {
  const data = await (await fetch(`/cache/${key}.mesh`)).arrayBuffer();
  const [vertices, triangles] = new Uint32Array(data, 0, 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(data, 8, vertices! * 3), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(data, 8 + vertices! * 12, triangles! * 3), 1));
  return normals(geometry, 35);
}

const geometryFor = (geo: ShapeSpec, mesh: string | undefined) =>
  geo.op === 'plane' ? Promise.resolve(roundedPlane(geo.width, geo.height, geo.radius)) : loadMesh(mesh!);

function materialFor(spec: MaterialSpec, context: Scene3DContext): THREE.Material {
  const color = new THREE.Color(spec.color);
  switch (spec.type) {
    case 'metal':
      return new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness: spec.roughness ?? 0.28, clearcoat: 0.3 });
    case 'plastic':
      return new THREE.MeshPhysicalMaterial({ color, metalness: 0, roughness: spec.roughness ?? 0.35, clearcoat: 0.7, clearcoatRoughness: 0.2 });
    case 'matte':
      return new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
    case 'glass':
      return new THREE.MeshPhysicalMaterial({ color, transmission: 1, thickness: 0.8, ior: 1.45, roughness: spec.roughness ?? 0.05 });
    case 'emissive':
      return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color });
    case 'screen':
      return pageMaterial(context, spec.layer!);
  }
}

function lights(scene: THREE.Scene, spec: Scene3DSpec, context: Scene3DContext) {
  if (spec.lighting === 'none') return;
  const { theme } = context;
  const add = (color: THREE.ColorRepresentation, intensity: number, x: number, y: number, z: number, shadow = false) => {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(2048, 2048);
      light.shadow.radius = 6;
      const c = light.shadow.camera;
      c.left = c.bottom = -10;
      c.right = c.top = 10;
      c.far = 50;
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.02;
    }
    scene.add(light);
  };
  scene.environment = studioEnvironment(context.renderer);
  if (spec.lighting === 'neon') {
    scene.environmentIntensity = 0.2;
    add(theme.colors.accent, 4.5, -5, 2, 2);
    add(theme.colors.accent2, 4.5, 5, 1, 1);
    add(0xffffff, 0.8, 1, 6, 5, true);
  } else if (spec.lighting === 'soft') {
    scene.environmentIntensity = 0.95;
    add(0xffffff, 1.1, 2, 6, 5, true);
    add(0xfff2e6, 0.5, -5, 2, 3);
  } else {
    scene.environmentIntensity = 0.55;
    add(0xffffff, 2.2, 3, 6, 5, true);
    add(theme.colors.accent, 2.6, -6, 2, -3);
    add(theme.colors.accent2, 1.4, 6, -1, -2);
  }
}

/** Lights a scene by a panorama, and shows it behind the scene when asked. */
async function surround(scene: THREE.Scene, { src, intensity = 1, rotate = 0, show }: EnvironmentSpec, context: Scene3DContext, cleanup: (() => void)[]) {
  const picture = await panorama(projectUrl(src), src), maker = new THREE.PMREMGenerator(context.renderer), map = maker.fromEquirectangular(picture).texture;
  maker.dispose();
  scene.environment = map;
  scene.environmentIntensity = intensity;
  scene.environmentRotation.set(0, rotate * RAD, 0);
  if (show !== undefined && show !== false) {
    const soft = show === true ? 0 : show;
    scene.background = soft ? map : picture;
    scene.backgroundBlurriness = soft;
    scene.backgroundIntensity = intensity;
    scene.backgroundRotation.set(0, rotate * RAD, 0);
  } else picture.dispose();
  cleanup.push(() => { map.dispose(); picture.dispose(); });
}

type Updater = (t: number, sample: Sample) => void;

const projectUrl = (path: string) => mediaUrl(path);

/** Bundled world and model files, by path; each was loaded as a script before the scene is built (see engine/session.ts). */
const worldFiles = () => ((window as any).__klWorlds ?? {}) as Record<string, { default?: unknown }>;
interface ModelFile {
  file: { default?: unknown };
  /** Kiln, from the same copy the file was bundled with. */
  asModel: (thing: Modelled) => { toObject(): THREE.Group };
  inspect: (thing: Modelled) => ModelReport;
  toFile: (thing: Modelled, kind: FileKind, options?: FileOptions) => Uint8Array;
  toOBJ: (thing: Modelled, options?: { materials?: string }) => { obj: Uint8Array; mtl: Uint8Array };
}
const modelFiles = () => ((window as any).__klModels ?? {}) as Record<string, ModelFile>;

/** Loads the geometry kernel of every bundle that models with Kiln, and tells Kiln where to report the files it reads. */
async function kilnReady(used: Scene3DContext['used']) {
  (window as any).__klUsed = used;
  for (const ready of ((window as any).__klKernels ?? []) as Set<() => Promise<void>>) await ready();
}

/** Loads files of the project, and says which. */
const loaders = (used: Scene3DContext['used']) => {
  const url = (path: string) => { used(path); return projectUrl(path); };
  return {
    url,
    async texture(path: string, { srgb = true, repeat }: { srgb?: boolean; repeat?: number } = {}) {
      const texture = await new THREE.TextureLoader().loadAsync(url(path)).catch(() => { throw new Error(`Could not load the picture ${path}.`); });
      texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.anisotropy = 8;
      if (repeat) {
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.setScalar(repeat);
      }
      return texture;
    },
    async json(path: string) {
      const response = await fetch(url(path));
      if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`);
      return response.json();
    },
  };
};

/** Runs a model file. */
async function makeModel(src: string, props: unknown, theme: Theme, used: Scene3DContext['used'], renderer?: THREE.WebGLRenderer) {
  const kiln = modelFiles()[src];
  await kilnReady(used);
  const { texture, json, url } = loaders(used);
  const context: ModelContext = { texture, json, theme, model: (path) => importModel(url(path), path, renderer ?? new THREE.WebGLRenderer()) };
  const made = await (typeof kiln?.file.default === 'function' ? (kiln.file.default as ModelFactory)(props, context) : kiln?.file.default) as Modelled | undefined;
  if (!kiln || !made || typeof made !== 'object') throw new Error(`${src} must "export default defineModel(...)" and return a model, a part or a form.`);
  return { kiln, made };
}

/** Builds a model by itself, to look it over. */
export async function inspectModel(src: string, props: unknown, theme = defineTheme({})) {
  const { kiln, made } = await makeModel(src, props, theme, () => {});
  return { report: kiln.inspect(made), file: (kind: FileKind, options: { materials?: string } = {}) => (kind === 'obj' ? kiln.toOBJ(made, options) : { obj: kiln.toFile(made, kind), mtl: null }) };
}

/** Builds a Kiln model and returns what moves its parts. */
async function buildModel(spec: Extract<ObjectSpec, { type: 'model' }>, root: THREE.Group, stage: Stage, context: Scene3DContext): Promise<Updater> {
  const { kiln, made } = await makeModel(spec.src, spec.props, context.theme, context.used, context.renderer);
  const object = kiln.asModel(made).toObject();
  stage.models.push({ src: spec.src, inspect: () => kiln.inspect(made) });
  root.add(object);
  return articulated(object, spec, context);
}

/** Moves the parts of a model by their names, and replaces its materials. */
function articulated(object: THREE.Object3D, spec: { src: string; parts: Record<string, PartMotion>; materials: Record<string, MaterialSpec> }, context: Scene3DContext): Updater {
  const lamps: { material: THREE.MeshStandardMaterial; intensity: Anim | undefined; otherwise: number }[] = [];

  for (const [name, look] of Object.entries(spec.materials)) {
    let found = false;
    const replacement = Object.assign(materialFor(look, context), { name });
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (Array.isArray(mesh.material)) { if (mesh.material.some((m) => m.name === name)) { mesh.material = mesh.material.map((m) => (m.name === name ? replacement : m)); found = true; } return; }
      if (mesh.material.name !== name) return;
      if (look.type === 'screen' && !mesh.geometry.getAttribute('uv')) {
        throw new Error(`"${name}" of ${spec.src} cannot show a screen: its part has no texture coordinates. Add { uv: 'plane' } to it.`);
      }
      mesh.material = replacement;
      found = true;
    });
    if (look.type === 'emissive') lamps.push({ material: replacement as THREE.MeshStandardMaterial, intensity: look.intensity, otherwise: 2 });
    if (!found) throw new Error(`${spec.src} has no finish called "${name}". Its finishes: ${materialNames(object)}.`);
  }
  const moves = Object.entries(spec.parts).map(([path, motion]) => {
    let part: THREE.Object3D | undefined = object;
    for (const name of path.split('/')) part = part?.getObjectByName(name);
    if (!part || part === object) throw new Error(`${spec.src} has no part called "${path}". Its parts: ${partNames(object).join(', ')}.`);
    // A part that glows by itself must not take others with the same finish along.
    if (motion.glow !== undefined) {
      const own = new Map<THREE.Material, THREE.Material>();
      part.traverse((child) => {
        const mesh = child as THREE.Mesh;
        const known = mesh.isMesh ? mesh.material as THREE.MeshStandardMaterial : null;
        if (!known?.emissive || known.emissive.getHex() === 0) return;
        if (!own.has(known)) {
          const material = known.clone();
          own.set(known, material);
          lamps.push({ material, intensity: motion.glow, otherwise: known.emissiveIntensity });
        }
        mesh.material = own.get(known)!;
      });
      if (!own.size) throw new Error(`"${path}" of ${spec.src} does not glow: give it a finish.glow(...).`);
    }
    const bends = motion.reach ? [part.parent?.parent, part.parent] : [];
    if (motion.reach && !bends.every((b) => (b as THREE.Bone | undefined)?.isBone)) throw new Error(`"${path}" of ${spec.src} cannot reach: it needs two bones before it, as a hand has an upper arm and a forearm.`);
    const shapes = Object.entries(motion.morphs ?? {}).map(([name, share]) => {
      const meshes: { mesh: THREE.Mesh; at: number }[] = [];
      part.traverse((child) => { const mesh = child as THREE.Mesh, at = mesh.morphTargetDictionary?.[name]; if (at !== undefined) meshes.push({ mesh, at }); });
      if (!meshes.length) throw new Error(`"${path}" of ${spec.src} has no shape called "${name}": give its part { morphs: { ${name}: (p) => ... } }.`);
      return { share, meshes };
    });
    return { part, motion, shapes, chain: motion.reach ? [...bends, part] as [THREE.Object3D, THREE.Object3D, THREE.Object3D] : null, rest: part.matrix.compose(part.position, part.quaternion, part.scale).clone(), pivot: new THREE.Vector3(...(motion.pivot ?? [0, 0, 0])) };
  });
  const [offset, turned, facing, size, m, back] = [new THREE.Vector3(), new THREE.Euler(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Matrix4(), new THREE.Matrix4()];
  return (t) => {
    for (const { part, motion, rest, pivot, shapes } of moves) {
      if (motion.position) vec(motion.position, t, offset); else offset.set(0, 0, 0);
      const [x, y, z] = motion.rotation ?? [0, 0, 0];
      turned.set(evaluate(x, t, 0) * RAD, evaluate(y, t, 0) * RAD, evaluate(z, t, 0) * RAD);
      m.compose(offset.add(pivot), facing.setFromEuler(turned), size.setScalar(evaluate(motion.scale, t, 1)));
      m.multiply(back.makeTranslation(-pivot.x, -pivot.y, -pivot.z)).premultiply(rest).decompose(part.position, part.quaternion, part.scale);
      if (motion.visible !== undefined) part.visible = evaluate(motion.visible, t, 1) > 0.5;
      for (const { share, meshes } of shapes) for (const { mesh, at } of meshes) mesh.morphTargetInfluences![at] = evaluate(share, t, 0);
    }
    // Limbs last: where they start has moved by now.
    for (const { chain, motion } of moves) if (chain) reachWith(object, chain, vec(motion.reach!, t, offset).toArray() as [number, number, number], { pole: motion.pole });
    for (const { material, intensity, otherwise } of lamps) material.emissiveIntensity = evaluate(intensity, t, otherwise);
  };
}

/** The names of a model's parts, as `parts` takes them. */
function partNames(object: THREE.Object3D, above = ''): string[] {
  return object.children.flatMap((child) => (child.name ? [above + child.name, ...partNames(child, `${above}${child.name}/`)] : partNames(child, above)));
}
const materialNames = (object: THREE.Object3D) => {
  const names = new Set<string>();
  object.traverse((child) => { const { material } = child as THREE.Mesh; if (material && !Array.isArray(material) && material.name) names.add(material.name); });
  return [...names].join(', ') || 'none has a name';
};

async function buildWorld(spec: Extract<ObjectSpec, { type: 'world' }>, root: THREE.Group, stage: Stage, context: Scene3DContext): Promise<World> {
  const factory = worldFiles()[spec.src]?.default as WorldFactory | undefined;
  if (typeof factory !== 'function') throw new Error(`${spec.src} must "export default defineWorld(...)".`);
  await kilnReady(context.used);
  const { renderer } = context;
  const { url, texture, json } = loaders(context.used);
  const world = await factory({
    scene: stage.scene, root, renderer, theme: context.theme, tonemap: context.tonemap, width: context.width, height: context.height,
    uniforms: stage.uniforms,
    gltf: (path) => gltfLoader(renderer).loadAsync(url(path)),
    model: (path) => importModel(url(path), path, renderer),
    texture, json,
    screen: context.screen,
    async environment(source, { intensity = 1, blur = 0 } = {}) {
      const maker = new THREE.PMREMGenerator(renderer);
      let map: THREE.Texture;
      if (typeof source === 'string') {
        const picture = await panorama(url(source), source);
        map = maker.fromEquirectangular(picture).texture;
        picture.dispose();
      } else map = maker.fromScene(source, blur, 0.1, 1000).texture;
      maker.dispose();
      stage.cleanup.push(() => map.dispose());
      stage.scene.environment = map;
      stage.scene.environmentIntensity = intensity;
      return map;
    },
    random,
    soften(light, radius) { stage.soft.push({ light, radius, offset: new THREE.Vector3() }); },
    needsDepth() { stage.depth = true; },
    cleanup(done) { stage.cleanup.push(done); },
  }, spec.props);
  if (!world || typeof world !== 'object') throw new Error(`${spec.src}: the world function must return an object such as { update, camera }.`);
  stage.worlds.push(world);
  return world;
}

async function build(object: ObjectSpec, scene: THREE.Object3D, context: Scene3DContext, stage: Stage): Promise<Updater> {
  let node: THREE.Object3D;
  let extra: Updater = () => {};

  if (object.type === 'group') {
    node = new THREE.Group();
    const parts = await Promise.all(object.children.map((child) => build(child, node, context, stage)));
    extra = (t, sample) => parts.forEach((update) => update(t, sample));
  } else if (object.type === 'model') {
    const root = new THREE.Group();
    node = root;
    extra = await buildModel(object, root, stage, context);
  } else if (object.type === 'world') {
    const root = new THREE.Group();
    node = root;
    const world = await buildWorld(object, root, stage, context);
    extra = (t, sample) => world.update?.(t, sample);
  } else if (object.type === 'gltf') {
    const made = await importModel(projectUrl(object.src), object.src, context.renderer), holder = new THREE.Group().add(made.scene);
    node = new THREE.Group().add(holder);
    const clip = object.animation ? THREE.AnimationClip.findByName(made.animations, object.animation) : made.animations[0];
    if (object.animation && !clip) throw new Error(`${object.src} has no animation "${object.animation}". It has ${made.animations.map((a) => `"${a.name}"`).join(', ') || 'none'}.`);
    const mixer = clip ? new THREE.AnimationMixer(made.scene) : null;
    if (mixer) { mixer.clipAction(clip!).play(); mixer.setTime(0); }
    if (object.fit) {
      made.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(made.scene, true), size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3()), k = object.fit / Math.max(size.x, size.y, size.z, 1e-9);
      if (box.isEmpty()) throw new Error(`${object.src} has nothing to see in it.`);
      holder.scale.setScalar(k);
      holder.position.set(-middle.x * k, -(object.anchor === 'center' ? middle.y : box.min.y) * k, -middle.z * k);
    }
    const move = object.parts || object.materials ? articulated(made.scene, { src: object.src, parts: object.parts ?? {}, materials: object.materials ?? {} }, context) : null;
    extra = (t, sample) => { mixer?.setTime(t); move?.(t, sample); };
  } else {
    const geometry = await geometryFor(object.geo, object.mesh);
    const material = materialFor(object.material, context);
    if (object.type === 'mesh') {
      node = new THREE.Mesh(geometry, material);
    } else {
      const mesh = new THREE.InstancedMesh(geometry, material, object.count);
      mesh.frustumCulled = false; // instances move around, so the mesh's own bounds mean nothing
      const rng = random(object.seed);
      const side = Math.ceil(Math.sqrt(object.count));
      const homes = Array.from({ length: object.count }, (_, i) => {
        const gap = object.spacing;
        if (object.layout === 'ring') {
          const a = (i / object.count) * Math.PI * 2;
          return new THREE.Vector3(Math.cos(a) * gap, 0, Math.sin(a) * gap);
        }
        if (object.layout === 'sphere') {
          const y = 1 - (2 * (i + 0.5)) / object.count;
          const r = Math.sqrt(1 - y * y);
          return new THREE.Vector3(Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r).multiplyScalar(gap);
        }
        if (object.layout === 'scatter') return new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(gap * 2);
        return new THREE.Vector3(((i % side) - (side - 1) / 2) * gap, 0, (Math.floor(i / side) - (side - 1) / 2) * gap);
      });
      const phases = homes.map(() => rng() * Math.PI * 2);
      const dummy = new THREE.Object3D();
      let drawnAt = NaN;
      extra = (t) => {
        // Depth of field draws the scene many times at one moment; the instances only need placing once.
        if (t === drawnAt) return;
        drawnAt = t;
        homes.forEach((home, i) => {
          dummy.position.copy(home);
          dummy.position.y += object.wave * Math.sin(t * 2 + phases[i]!);
          dummy.rotation.set(phases[i]! + t * 0.3, phases[i]! * 2 + t * 0.2, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      };
      node = mesh;
    }
    node.castShadow = object.material.type !== 'glass' && object.material.type !== 'emissive' && object.material.type !== 'screen';
    node.receiveShadow = true;
  }
  scene.add(node);

  return (t, sample) => {
    vec(object.position, t, node.position);
    node.rotation.set(evaluate(object.rotation[0], t, 0) * RAD, evaluate(object.rotation[1], t, 0) * RAD, evaluate(object.rotation[2], t, 0) * RAD);
    node.scale.setScalar(evaluate(object.scale, t, 1));
    if ('material' in object && object.material.type === 'emissive') {
      ((node as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = evaluate(object.material.intensity, t, 2);
    }
    extra(t, sample);
  };
}

/**
 * What samples are drawn into; shared by all scenes because only one is drawn at a time. `smooth` smooths edges by itself,
 * for a scene that takes few samples. `moving` is a pixel wider and higher than the picture: a graphics card works out
 * how something changes from pixel to pixel (a bump, the width of a line) once for every block of two by two, and blocks
 * that always lie the same way leave steps two pixels high that no number of samples removes. So the picture lies in it
 * at its corner, or one pixel further each way.
 */
const buffers = new Map<string, THREE.WebGLRenderTarget>();
function buffer(context: Scene3DContext, kind: 'smooth' | 'moving') {
  let target = buffers.get(kind);
  if (!target) {
    const staged = kind === 'moving', more = staged ? 1 : 0;
    target = new THREE.WebGLRenderTarget(context.width + more, context.height + more, { type: context.floatType, samples: staged ? 0 : 4, stencilBuffer: staged });
    if (staged) target.depthTexture = new THREE.DepthTexture(context.width + more, context.height + more, THREE.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat);
    buffers.set(kind, target);
  }
  return target;
}

/**
 * Shadow maps, by size. Every sample draws the shadows again, so scenes can share them: a video of twenty scenes needs
 * the maps of one. three.js would also give each a colour buffer that nothing reads; one byte per point is the least.
 */
const shadowMaps = new Map<string, THREE.WebGLRenderTarget[]>();
function lendShadowMaps(lights: THREE.DirectionalLight[]) {
  const used = new Map<string, number>();
  for (const { shadow } of lights) {
    const { x, y } = shadow.mapSize, key = `${x}x${y}`, n = used.get(key) ?? 0;
    used.set(key, n + 1);
    const maps = shadowMaps.get(key) ?? [];
    shadowMaps.set(key, maps);
    if (!maps[n]) {
      const map = (maps[n] = new THREE.WebGLRenderTarget(x, y, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
      map.depthTexture = Object.assign(new THREE.DepthTexture(x, y, THREE.UnsignedIntType), { format: THREE.DepthFormat, compareFunction: THREE.LessEqualCompare, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    }
    if (shadow.map === maps[n]) continue;
    shadow.map?.dispose();
    shadow.map = maps[n];
    shadow.camera.updateProjectionMatrix();
  }
}

/** A sample, and where in the texture the picture begins. */
export interface Drawn { texture: THREE.Texture; x: number; y: number }

/** From this many samples on, sub-pixel shifts between them replace multisampling. */
const SELF_SMOOTHING = 8;

export async function createScene3D(spec: Scene3DSpec, shared: Omit<Scene3DContext, 'tonemap'>) {
  const context: Scene3DContext = { ...shared, tonemap: spec.look.tonemap };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, context.width / context.height, 0.1, 200);
  const stage: Stage = {
    scene, soft: [], worlds: [], models: [], depth: false, cleanup: [],
    uniforms: {
      uTime: { value: 0 }, uDepth: { value: null }, uTurn: { value: 0 }, uTurn2: { value: 0 }, uEase: { value: 1 },
      uResolution: { value: new THREE.Vector2(context.width, context.height) },
      uLens: { value: new THREE.Vector3(0, 1, 1) }, uLensView: { value: new THREE.Matrix4() }, uLensProjection: { value: new THREE.Matrix4() },
    },
  };
  lights(scene, spec, context);
  if (spec.environment) await surround(scene, spec.environment, context, stage.cleanup);
  if (spec.ground !== null) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.45 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = spec.ground;
    ground.receiveShadow = true;
    scene.add(ground);
  }
  const updaters = await Promise.all(spec.objects.map((object) => build(object, scene, context, stage)));
  const world = stage.worlds.find((w) => w.camera);
  const looks = stage.worlds.filter((w) => w.look);
  const inked = spec.look.ink !== undefined || looks.some((w) => w.look!(0).ink !== undefined);
  const staged = spec.look.ao > 0 || stage.depth || inked;
  if (staged) {
    scene.traverse((object) => {
      if ((object as THREE.Light).isLight) { object.layers.enable(SEE_THROUGH); object.layers.enable(UNINKED); }
      const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (material && [material].flat().every((m) => m.transparent)) object.layers.set(SEE_THROUGH);
      else if (inked && object.userData.ink === false) object.layers.set(UNINKED);
    });
  }
  const shadowed: THREE.DirectionalLight[] = [];
  /** Glass draws what is behind it by itself, each time that it is drawn. */
  let glassy = false;
  scene.traverse((object) => {
    for (const m of [(object as THREE.Mesh).material ?? []].flat()) if ((m as THREE.MeshPhysicalMaterial).transmission > 0) glassy = true;
    const light = object as THREE.DirectionalLight;
    if (light.isLight && light.castShadow && light.shadow?.autoUpdate && !(light as unknown as THREE.PointLight).isPointLight) shadowed.push(light);
  });
  const eye = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  let roll = 0;
  let aperture = spec.camera.aperture;
  let distance = 0;

  function pose(t: number) {
    const view: View | undefined = world?.camera!(t);
    if (view) {
      eye.set(...view.position);
      focus.set(...view.target);
      camera.fov = view.fov ?? 35;
      camera.near = view.near ?? 0.1;
      camera.far = view.far ?? 200;
      roll = (view.roll ?? 0) * RAD;
      aperture = view.aperture ?? 0;
      distance = view.focus ?? eye.distanceTo(focus);
      return;
    }
    vec(spec.camera.target, t, focus);
    const orbit = spec.camera.orbit;
    if (orbit) {
      const a = evaluate(orbit.azimuth, t, 0) * RAD;
      const r = evaluate(orbit.radius, t, 8);
      eye.set(focus.x + Math.sin(a) * r, focus.y + evaluate(orbit.height, t, 1), focus.z + Math.cos(a) * r);
    } else vec(spec.camera.position!, t, eye);
    camera.fov = evaluate(spec.camera.fov, t, 35);
    distance = eye.distanceTo(focus);
  }

  /** Draws sample `index` of `count` of the scene at time `t`; with a `hold`, only the tiles that it marks matter. */
  function sampleAt(t: number, index: number, count: number, hold: Hold | null = null): Drawn {
    const { renderer, width, height, optics } = context;
    const { uniforms } = stage;
    const moving = staged || count >= SELF_SMOOTHING, target = buffer(context, moving ? 'moving' : 'smooth');
    const x = moving ? index & 1 : 0, y = moving ? (index >> 1) & 1 : 0;
    uniforms.uResolution.value.set(target.width, target.height);
    for (const s of stage.soft) s.light.position.sub(s.offset);
    const sample = { index, count };
    uniforms.uTime.value = t;
    const at = look(index);
    [uniforms.uTurn.value, uniforms.uTurn2.value] = at.turn;
    uniforms.uEase.value = count >= 16 ? 0.5 : count >= SELF_SMOOTHING ? 0.7 : 1;
    for (const update of updaters) update(t, sample);
    for (const s of stage.soft) {
      // Every sample sees the light from another point of its surface; together they make a soft shadow.
      const z = 1 - 2 * at.lamp[0];
      const a = 2 * Math.PI * at.lamp[1];
      const r = Math.sqrt(1 - z * z);
      s.offset.set(Math.cos(a) * r, z, Math.sin(a) * r).multiplyScalar(count > 1 ? s.radius : 0);
      s.light.position.add(s.offset);
    }

    pose(t);
    camera.updateProjectionMatrix();
    camera.position.copy(eye);
    camera.up.set(0, 1, 0);
    camera.lookAt(focus);
    if (roll) camera.rotateZ(-roll);
    camera.updateMatrixWorld();
    const p = camera.projectionMatrix.elements;
    if (count > 1 && moving) {
      // Shifts of less than a pixel: the average of the samples has smooth edges everywhere, shaders included.
      p[8] = p[8]! + ((at.pixel[0] - 0.5) * 2) / width;
      p[9] = p[9]! + ((at.pixel[1] - 0.5) * 2) / height;
    }
    uniforms.uLens.value.set(count > 1 ? aperture : 0, distance, 1);
    uniforms.uLensView.value.copy(camera.matrixWorldInverse);
    uniforms.uLensProjection.value.copy(camera.projectionMatrix);
    if (count > 1 && aperture > 0) {
      // A thin lens: move across it, and shear the view so that the plane in focus stays where it is.
      const [dx, dy] = at.lens.map((v) => v * aperture) as [number, number];
      side.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      camera.position.addScaledVector(side, dx).addScaledVector(up, dy);
      p[8] = p[8]! - (p[0]! * dx) / distance;
      p[9] = p[9]! - (p[5]! * dy) / distance;
    }
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    lendShadowMaps(shadowed);
    target.viewport.set(0, 0, target.width, target.height);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    camera.layers.set(0);
    if (hold) {
      hold.mark(target, x, y);
      // A scene whose background is one colour clears everything when it is drawn; the marks have to stay.
      renderer.autoClearDepth = renderer.autoClearStencil = false;
      if (staged && !glassy) {
        // First how far away everything is, all over the picture: contact shading looks beyond the marks.
        const { color } = renderer.state.buffers;
        target.viewport.set(x, y, width, height);
        renderer.setRenderTarget(target);
        color.setMask(false);
        color.setLocked(true);
        renderer.render(scene, camera);
        color.setLocked(false);
        color.setMask(true);
        renderer.shadowMap.autoUpdate = false;
      }
      hold.within(true);
    }
    target.viewport.set(x, y, width, height);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.shadowMap.autoUpdate = renderer.autoClearDepth = renderer.autoClearStencil = true;
    if (staged) {
      const strength = looks.reduce((v, w) => w.look!(t).ao ?? v, spec.look.ao);
      uniforms.uDepth.value = optics.readDepth(target.depthTexture!, camera, x, y);
      if (strength > 0) optics.occlude(target, camera, strength, spec.look.aoRadius, uniforms.uTurn.value);
      const { background } = scene;
      scene.background = null;
      renderer.shadowMap.autoUpdate = false;
      if (inked) {
        const ink = looks.reduce((v, w) => w.look!(t).ink ?? v, evaluate(spec.look.ink, t, 0));
        optics.ink(target, camera, { strength: ink, width: spec.look.inkWidth ?? 1.6, reach: spec.look.inkReach ?? 60 });
        // Grass and foliage come after the line, so that they cover the lines of what they stand before.
        camera.layers.set(UNINKED);
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      }
      camera.layers.set(SEE_THROUGH);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.shadowMap.autoUpdate = true;
      scene.background = background;
    }
    hold?.within(false);
    return { texture: target.texture, x, y };
  }

  /** Gives back the GPU memory of everything in the scene. */
  function dispose() {
    for (const done of stage.cleanup.splice(0)) done();
    const seen = new Set<{ dispose(): void }>();
    scene.traverse((object) => {
      const { geometry, material } = object as THREE.Mesh;
      if (geometry) seen.add(geometry);
      for (const m of material ? [material].flat() : []) {
        seen.add(m);
        for (const value of Object.values(m)) if (value instanceof THREE.Texture && value !== environment && !context.shared(value)) seen.add(value);
      }
      if ((object as THREE.InstancedMesh).isInstancedMesh) (object as THREE.InstancedMesh).dispose();
      const { shadow } = object as THREE.DirectionalLight;
      if (shadow) { if (shadowed.includes(object as THREE.DirectionalLight)) shadow.map = null; shadow.dispose(); }
    });
    for (const item of seen) item.dispose();
    scene.clear();
  }

  return {
    dispose,
    /** The Kiln models in the scene, looked over. */
    models: () => stage.models.map(({ src, inspect }) => ({ src, report: inspect() })),
    /** Samples per frame: the lens needs `samples`, motion blur needs `blur`; every sample serves both. */
    count: (blur: number) => {
      const lens = world ? spec.samples : spec.camera.aperture > 0 || stage.soft.length ? spec.samples : 1;
      return Math.max(1, lens, blur, staged ? SELF_SMOOTHING : 1);
    },
    sampleAt,
    settings(t: number): DevelopSettings {
      const { look } = spec;
      const base: DevelopSettings = {
        tonemap: look.tonemap, exposure: evaluate(look.exposure, t, 0), glow: evaluate(look.glow, t, 0),
        flare: evaluate(look.flare, t, 0), streak: evaluate(look.streak, t, 0),
        ink: inked ? evaluate(look.ink, t, 0) : null, inkColor: look.inkColor ?? '#2b211b',
        paint: evaluate(look.paint, t, 0), wash: evaluate(look.wash, t, 1), paper: look.paper ?? '#f1e8d6',
      };
      return looks.reduce((settings, w) => ({ ...settings, ...w.look!(t) }), base);
    },
  };
}

export type Scene3D = Awaited<ReturnType<typeof createScene3D>>;
