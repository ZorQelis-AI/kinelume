// `kinelume/world`: 3D scenes written directly in three.js, drawn by KineLume's camera.
//
// A world is a file that default-exports `defineWorld(async (ctx, props) => ({ update, camera, look }))`. KineLume bundles
// it, builds it once, and then asks for moments: `update(t)` must place everything for time `t` and nothing else, because
// frames are drawn in any order and several times each (motion blur, depth of field, soft shadows).
import type * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Look3D, Theme, ToneMapName } from '../shared/types';

export { curve, ease, evaluate, keys, spin, tween } from '../shared/anim';
export type { Anim, EaseName, Easing } from '../shared/anim';
export { sourceTime, type Speed } from '../shared/timemap';
export * from './kit';
export { cloth, tumble, type ClothOptions, type Hit, type TumbleBody, type TumbleOptions } from './physics';
export { fire, smoke, type FireOptions, type SmokeOptions, type VolumeOptions } from './volume';
export { noiseUniform, surfaced, surfaceNoiseGLSL, surfaceSpec, SURFACES } from './surface';
export type { SurfaceKind, SurfaceName, SurfaceOptions, SurfaceSpec } from './surface';

type Triple = [number, number, number];

/** Where the camera is and what it is focused on. */
export interface View {
  position: Triple;
  target: Triple;
  /** Vertical, degrees (default 35). */
  fov?: number;
  /** Degrees, clockwise. */
  roll?: number;
  /** Lens radius in scene units; 0 keeps everything sharp. Needs `samples` on the Scene3D. */
  aperture?: number;
  /** Distance that is in focus (default: the target's). */
  focus?: number;
  /** Nothing nearer or farther than this is drawn (default 0.1 to 200). For landscapes: 1 and 2000. */
  near?: number;
  far?: number;
}

export interface Sample {
  /** Which of the frame's samples this is, and how many there are. */
  index: number;
  count: number;
}

export interface World {
  /** Places everything for time `t` (seconds from the scene's start; slightly before 0 is possible at a cut). */
  update?(t: number, sample: Sample): void;
  /** Replaces the Scene3D's `camera`. */
  camera?(t: number): View;
  /** Replaces parts of the Scene3D's look over time. */
  look?(t: number): Partial<{ exposure: number; glow: number; flare: number; streak: number; ao: number; ink: number; paint: number; wash: number }>;
}

export interface WorldContext {
  /** The whole 3D scene: its fog, background and lights. */
  scene: THREE.Scene;
  /** Add objects here; it carries the position, rotation and scale given to `<World>`. */
  root: THREE.Group;
  renderer: THREE.WebGLRenderer;
  theme: Theme;
  /** The curve that turns this scene's light into colours (`look.tonemap`): see `shown`. */
  tonemap: ToneMapName;
  width: number;
  height: number;
  /** Uniforms KineLume keeps current; share them with your ShaderMaterials. */
  uniforms: {
    uTime: { value: number };
    /** Distance from the lens of the solid objects behind a transparent one (see `needsDepth`). */
    uDepth: { value: THREE.Texture | null };
    uResolution: { value: THREE.Vector2 };
    /** A number that differs in every sample, to turn noise patterns so that they average away. */
    uTurn: { value: number };
    /** A second one, independent of the first: the pair covers a square evenly. */
    uTurn2: { value: number };
    /**
     * How much of its work one sample may leave to the others, for shaders that go through something in steps: every
     * sample begins at another point (`uTurn`), so many samples with few steps see as much as few with many. 1 is all of it.
     */
    uEase: { value: number };
    /** The camera at the middle of its lens: radius of the lens, distance in focus, and 1 while the main view is drawn. */
    uLens: { value: THREE.Vector3 };
    uLensView: { value: THREE.Matrix4 };
    uLensProjection: { value: THREE.Matrix4 };
  };
  /** Loads a .glb or .gltf from the project. */
  gltf(path: string): Promise<GLTF>;
  /** Loads a model of any kind `Gltf` takes (.glb, .fbx, .obj, .stl, .ply, .usdz), with its animations. */
  model(path: string): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>;
  /** Loads an image from the project. `srgb` for colour (default), not for roughness or normal maps. */
  texture(path: string, options?: { srgb?: boolean; repeat?: number }): Promise<THREE.Texture>;
  /** Loads JSON from the project. */
  json<T = unknown>(path: string): Promise<T>;
  /** A `<Layer texture>` of the same scene, as a texture. */
  screen(layer: string): THREE.Texture;
  /** Lights the scene by a small scene of bright shapes, or by a panorama (.hdr, .exr or a picture) from the project. */
  environment(source: THREE.Scene | string, options?: { intensity?: number; blur?: number }): Promise<THREE.Texture>;
  /** Numbers from 0 to 1 that are the same in every render. */
  random(seed: number): () => number;
  /** Gives a shadow-casting light a size, so its shadows soften with distance. Needs `samples`. */
  soften(light: THREE.Light, radius: number): void;
  /** Asks for `uniforms.uDepth` to be filled before transparent objects are drawn. */
  needsDepth(): void;
  /** Runs `done` when the scene is over, to free what KineLume cannot find by itself (render targets of your own). */
  cleanup(done: () => void): void;
}

export type WorldFactory<P = unknown> = (context: WorldContext, props: P) => World | Promise<World>;

export function defineWorld<P = unknown>(factory: WorldFactory<P>): WorldFactory<P> {
  return factory;
}

export type WorldLook = Partial<Look3D>;
