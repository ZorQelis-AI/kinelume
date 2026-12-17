// KineLume 3D renderer: physically based, rendered on the same GPU context as the 2D compositor.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { evaluate } from '../shared/anim';
import type { MaterialSpec, ObjectSpec, Scene3DSpec, ShapeSpec, Theme, Vec3 } from '../shared/types';
import type { Sample, View, World, WorldContext, WorldFactory } from '../world';
import type { DevelopSettings, Optics } from './optics';

export interface Scene3DContext {
  renderer: THREE.WebGLRenderer;
  width: number;
  height: number;
  theme: Theme;
  /** Pixel format for intermediate buffers. */
  floatType: THREE.TextureDataType;
  /** Texture of a `<Layer texture>` by layer id. */
  screen: (layer: string) => THREE.Texture;
  optics: Optics;
  /** Told about every project file a world loads, so that editing one renders the scene again. */
  used: (path: string) => void;
}

/** What worlds and lights share while one Scene3D is built and drawn. */
interface Stage {
  scene: THREE.Scene;
  uniforms: WorldContext['uniforms'];
  soft: { light: THREE.Light; radius: number; offset: THREE.Vector3 }[];
  worlds: World[];
  depth: boolean;
}

/** Objects drawn after the solid ones, once the depth of those is known. */
const SEE_THROUGH = 1;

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
  // Screen textures are stored top row first.
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / width + 0.5, 0.5 - position.getY(i) / height);
  return geometry;
}

async function loadMesh(key: string) {
  const data = await (await fetch(`/cache/${key}.mesh`)).arrayBuffer();
  const [vertices, triangles] = new Uint32Array(data, 0, 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(data, 8, vertices! * 3), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(data, 8 + vertices! * 12, triangles! * 3), 1));
  return toCreasedNormals(geometry, 35 * RAD);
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
    case 'screen': {
      return new THREE.MeshBasicMaterial({ color: 0xffffff, map: context.screen(spec.layer!) });
    }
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

type Updater = (t: number, sample: Sample) => void;

const projectUrl = (path: string) => `/project/${path.replace(/^\/?project\//, '').replace(/^\.?\//, '')}`;

/** Bundled world files, by path; each was loaded as a script before the scene is built (see engine/session.ts). */
const factories = () => ((window as any).__klWorlds ?? {}) as Record<string, { default?: WorldFactory }>;

async function buildWorld(spec: Extract<ObjectSpec, { type: 'world' }>, root: THREE.Group, stage: Stage, context: Scene3DContext): Promise<World> {
  const factory = factories()[spec.src]?.default;
  if (typeof factory !== 'function') throw new Error(`${spec.src} must "export default defineWorld(...)".`);
  const { renderer } = context;
  const url = (path: string) => { context.used(path); return projectUrl(path); };
  const world = await factory({
    scene: stage.scene, root, renderer, theme: context.theme, width: context.width, height: context.height,
    uniforms: stage.uniforms,
    gltf: (path) => new GLTFLoader().loadAsync(url(path)),
    async texture(path, { srgb = true, repeat } = {}) {
      const texture = await new THREE.TextureLoader().loadAsync(url(path));
      texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.anisotropy = 8;
      if (repeat) {
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.setScalar(repeat);
      }
      return texture;
    },
    async json(path) {
      const response = await fetch(url(path));
      if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`);
      return response.json();
    },
    screen: context.screen,
    async environment(source, { intensity = 1, blur = 0 } = {}) {
      const maker = new THREE.PMREMGenerator(renderer);
      let map: THREE.Texture;
      if (typeof source === 'string') {
        const panorama = await new HDRLoader().loadAsync(url(source));
        panorama.mapping = THREE.EquirectangularReflectionMapping;
        map = maker.fromEquirectangular(panorama).texture;
        panorama.dispose();
      } else map = maker.fromScene(source, blur, 0.1, 1000).texture;
      maker.dispose();
      stage.scene.environment = map;
      stage.scene.environmentIntensity = intensity;
      return map;
    },
    random,
    soften(light, radius) { stage.soft.push({ light, radius, offset: new THREE.Vector3() }); },
    needsDepth() { stage.depth = true; },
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
  } else if (object.type === 'world') {
    const root = new THREE.Group();
    node = root;
    const world = await buildWorld(object, root, stage, context);
    extra = (t, sample) => world.update?.(t, sample);
  } else if (object.type === 'gltf') {
    const gltf = await new GLTFLoader().loadAsync(`/project/${object.src.replace(/^\.?\//, '')}`);
    node = new THREE.Group().add(gltf.scene);
    gltf.scene.traverse((child) => { child.castShadow = true; child.receiveShadow = true; });
    const clip = object.animation ? THREE.AnimationClip.findByName(gltf.animations, object.animation) : gltf.animations[0];
    if (object.animation && !clip) throw new Error(`${object.src} has no animation "${object.animation}"`);
    if (clip) {
      const mixer = new THREE.AnimationMixer(gltf.scene);
      mixer.clipAction(clip).play();
      extra = (t) => mixer.setTime(t);
    }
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

/** Solid objects are drawn into this; shared by all scenes because only one is drawn at a time. */
const buffers = new Map<string, THREE.WebGLRenderTarget>();
function buffer(context: Scene3DContext, kind: 'smooth' | 'depth' | 'sum') {
  let target = buffers.get(kind);
  if (!target) {
    target = new THREE.WebGLRenderTarget(context.width, context.height, { type: context.floatType, samples: kind === 'smooth' ? 4 : 0, depthBuffer: kind !== 'sum' });
    if (kind === 'depth') target.depthTexture = new THREE.DepthTexture(context.width, context.height, THREE.UnsignedIntType);
    buffers.set(kind, target);
  }
  return target;
}

/** Evenly spread points in (0, 1), in an order that covers the range early (van der Corput). */
function halton(index: number, base: number) {
  let f = 1;
  let r = 0;
  for (let i = index + 1; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); }
  return r;
}

/** From this many samples on, sub-pixel shifts between them replace multisampling. */
const SELF_SMOOTHING = 8;

export async function createScene3D(spec: Scene3DSpec, context: Scene3DContext) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, context.width / context.height, 0.1, 200);
  const stage: Stage = {
    scene, soft: [], worlds: [], depth: false,
    uniforms: {
      uTime: { value: 0 }, uDepth: { value: null }, uTurn: { value: 0 }, uTurn2: { value: 0 },
      uResolution: { value: new THREE.Vector2(context.width, context.height) },
      uLens: { value: new THREE.Vector3(0, 1, 1) }, uLensView: { value: new THREE.Matrix4() }, uLensProjection: { value: new THREE.Matrix4() },
    },
  };
  lights(scene, spec, context);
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
  const staged = spec.look.ao > 0 || stage.depth;
  if (staged) {
    scene.traverse((object) => {
      if ((object as THREE.Light).isLight) object.layers.enable(SEE_THROUGH);
      const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (material && [material].flat().every((m) => m.transparent)) object.layers.set(SEE_THROUGH);
    });
  }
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

  /** Draws the scene at time `t` from point `index` of `count` on the lens. */
  function sampleAt(t: number, index: number, count: number): THREE.Texture {
    const { renderer, width, height, optics } = context;
    const { uniforms } = stage;
    const target = buffer(context, staged || count >= SELF_SMOOTHING ? 'depth' : 'smooth');
    for (const s of stage.soft) s.light.position.sub(s.offset);
    const sample = { index, count };
    uniforms.uTime.value = t;
    // The R2 sequence: both numbers, and the pair of them, spread evenly however many samples there are.
    uniforms.uTurn.value = (index * 0.7548776662) % 1;
    uniforms.uTurn2.value = (index * 0.5698402910) % 1;
    for (const update of updaters) update(t, sample);
    for (const s of stage.soft) {
      // Every sample sees the light from another point of its surface; together they make a soft shadow.
      const z = 1 - 2 * halton(index, 5);
      const a = 2 * Math.PI * halton(index, 7);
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
    if (count > 1 && target.samples === 0) {
      // Sub-pixel shifts: the average of the samples has smooth edges everywhere, shaders included.
      p[8] = p[8]! + (halton(index, 2) - 0.5) * 2 / width;
      p[9] = p[9]! + (halton(index, 3) - 0.5) * 2 / height;
    }
    uniforms.uLens.value.set(count > 1 ? aperture : 0, distance, 1);
    uniforms.uLensView.value.copy(camera.matrixWorldInverse);
    uniforms.uLensProjection.value.copy(camera.projectionMatrix);
    if (count > 1 && aperture > 0) {
      // A thin lens: move across it, and shear the view so that the plane in focus stays where it is.
      const angle = index * 2.39996;
      const radius = Math.sqrt((index + 0.5) / count) * aperture;
      const dx = Math.cos(angle) * radius;
      const dy = Math.sin(angle) * radius;
      side.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      camera.position.addScaledVector(side, dx).addScaledVector(up, dy);
      p[8] = p[8]! - (p[0]! * dx) / distance;
      p[9] = p[9]! - (p[5]! * dy) / distance;
    }
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    camera.layers.set(0);
    renderer.render(scene, camera);
    if (staged) {
      const strength = looks.reduce((v, w) => w.look!(t).ao ?? v, spec.look.ao);
      uniforms.uDepth.value = optics.readDepth(target.depthTexture!, camera);
      if (strength > 0) optics.occlude(target, camera, strength, spec.look.aoRadius, uniforms.uTurn.value);
      const { background } = scene;
      scene.background = null;
      renderer.shadowMap.autoUpdate = false;
      camera.layers.set(SEE_THROUGH);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.shadowMap.autoUpdate = true;
      scene.background = background;
    }
    return target.texture;
  }

  return {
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
      };
      return looks.reduce((settings, w) => ({ ...settings, ...w.look!(t) }), base);
    },
  };
}

export type Scene3D = Awaited<ReturnType<typeof createScene3D>>;
