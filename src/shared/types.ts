// The scene document: plain data that describes a whole video.
import type { Anim, EaseName } from './anim';

export type Rect = [x: number, y: number, width: number, height: number];
export type Vec3 = [Anim, Anim, Anim];

export type Prop =
  | 'x' | 'y' | 'z' | 'scale' | 'scaleX' | 'scaleY' | 'rotate' | 'rotateX' | 'rotateY'
  | 'opacity' | 'blur' | 'glow' | 'reveal';
export type Tracks = Partial<Record<Prop, Anim>>;

export type PresetName =
  | 'none' | 'fade' | 'rise' | 'drop' | 'left' | 'right' | 'scale' | 'pop' | 'blur' | 'reveal' | 'tilt';
export type Blend = 'normal' | 'add' | 'screen' | 'multiply';
export type TransitionName = 'fade' | 'dip' | 'wipe' | 'push' | 'zoom' | 'iris';

export interface Effects {
  bloom?: number;
  grain?: number;
  vignette?: number;
  aberration?: number;
  exposure?: number;
  contrast?: number;
  saturation?: number;
  temperature?: number;
}

export interface Theme {
  name: string;
  colors: { bg: string; surface: string; text: string; muted: string; accent: string; accent2: string };
  fonts: { display: string; body: string; mono: string };
  motion: { duration: number; ease: EaseName; distance: number; stagger: number };
  effects: Effects;
  lighting: LightingName;
  sound: { bpm: number; root: number; tone: 'soft' | 'bright' | 'deep' };
}

export interface MotionSpec {
  id?: string;
  enter?: PresetName;
  exit?: PresetName;
  /** Seconds from scene start, or a cue such as "title.land+0.2". */
  at?: number | string;
  offset?: number;
  duration?: number;
  /** Seconds from scene start at which the element is gone. */
  until?: number;
  exitDuration?: number;
  /** Extra tracks; their times are relative to the element's start. */
  animate?: Tracks;
  distance?: number;
  blend?: Blend;
  /** 0 = the focal plane; positive is nearer the camera and moves more with it. */
  depth?: number;
  live?: boolean;
  /** Set by `Stagger`: the offset is worked out from document order once the page has been read. */
  stagger?: { group: string; step?: number };
}

export interface TextInfo {
  content: string;
  words: number;
  fontSize: number;
  color: [number, number, number, number];
  rect: Rect;
  clipped: boolean;
  /** Each block of text on its own (a plane can hold several, with other things between them). */
  runs?: { content: string; fontSize: number; color: [number, number, number, number]; rect: Rect }[];
}

export interface Capture {
  /** Cache key of the PNG, or null when the plane is captured live. */
  key: string | null;
  scale: number;
}

export interface PlaneDoc {
  id: string;
  parent: string | null;
  isBase: boolean;
  rect: Rect;
  box: Rect;
  clip: Rect | null;
  live: boolean;
  text: TextInfo | null;
  start: number;
  end: number;
  enter: Tracks;
  animate: Tracks;
  exit: Tracks;
  exitStart: number;
  blend: Blend;
  depth: number;
  capture: Capture;
}

export type ShapeSpec =
  | { op: 'box'; size: [number, number, number]; radius: number; bevel: number }
  | { op: 'cylinder'; radius: number; height: number; round: number }
  | { op: 'sphere'; radius: number }
  | { op: 'torus'; radius: number; tube: number }
  | { op: 'extrude'; points: [number, number][]; depth: number; holes?: [number, number][][]; bevel?: number }
  | { op: 'revolve'; profile: [number, number][]; smooth?: number }
  | { op: 'gear'; teeth: number; module: number; depth: number; bore: number; bevel: number }
  | { op: 'tube'; points: [number, number, number][]; radius: number; sides: number }
  | { op: 'text'; text: string; size: number; depth: number }
  | { op: 'plane'; width: number; height: number; radius: number }
  | { op: 'boolean'; kind: 'union' | 'subtract' | 'intersect'; a: ShapeSpec; b: ShapeSpec }
  | { op: 'transform'; child: ShapeSpec; translate?: number[]; rotate?: number[]; scale?: number[] };

export interface MaterialSpec {
  type: 'metal' | 'plastic' | 'matte' | 'glass' | 'emissive' | 'screen';
  color: string;
  roughness?: number;
  intensity?: Anim;
  /** For `screen`: id of a texture layer in the same scene. */
  layer?: string;
}

export interface Transform3D {
  position: Vec3;
  rotation: Vec3;
  scale: Anim;
}

export type ObjectSpec =
  | (Transform3D & { type: 'mesh'; geo: ShapeSpec; material: MaterialSpec; mesh?: string })
  | (Transform3D & { type: 'gltf'; src: string; animation?: string })
  | (Transform3D & { type: 'group'; children: ObjectSpec[] })
  | (Transform3D & {
      type: 'instances'; geo: ShapeSpec; material: MaterialSpec; mesh?: string;
      count: number; layout: 'grid' | 'ring' | 'sphere' | 'scatter'; spacing: number; seed: number; wave: number;
    })
  | (Transform3D & {
      type: 'world';
      /** Project file that default-exports `defineWorld(...)`. */
      src: string;
      /** Plain JSON handed to the world. */
      props: unknown;
    });

export type LightingName = 'studio' | 'neon' | 'soft' | 'none';

export type ToneMapName = 'neutral' | 'agx' | 'aces';

/** How the camera develops the linear light of a 3D scene into a picture. */
export interface Look3D {
  /** `neutral` keeps colours as authored (products, print); `agx` and `aces` roll highlights off like film. */
  tonemap: ToneMapName;
  /** Stops. */
  exposure: Anim;
  /** Share of the light that scatters in the lens (0 to about 0.3); bright things glow, dim ones do not. */
  glow: Anim;
  /** Ghosts and a halo from very bright sources (0 to 1). */
  flare: Anim;
  /** Horizontal streaks from very bright sources, as from an anamorphic lens (0 to 1). */
  streak: Anim;
  /** Darkening where surfaces meet (0 to 1). */
  ao: number;
  /** How far that darkening reaches, in scene units. */
  aoRadius: number;
}

export interface CameraSpec {
  position?: Vec3;
  orbit?: { radius: Anim; height: Anim; azimuth: Anim };
  target: Vec3;
  fov: Anim;
  aperture: number;
}

export interface Scene3DSpec {
  camera: CameraSpec;
  lighting: LightingName;
  ground: number | null;
  samples: number;
  at: number;
  look: Look3D;
  objects: ObjectSpec[];
  /** Problems found while building the scene (for example a child that is not a 3D object). */
  notes?: string[];
}

export type LayerDoc =
  | { kind: 'html'; id: string; texture: boolean; planes: PlaneDoc[] }
  | { kind: 'backdrop'; id: string; type: 'gradient' | 'aurora' | 'grid' | 'spotlight'; colors: string[]; speed: number; intensity: number }
  | { kind: 'particles'; id: string; type: 'dust' | 'bokeh' | 'confetti' | 'sparks'; count: number; seed: number; colors: string[]; size: number; speed: number; at: number }
  | { kind: '3d'; id: string; spec: Scene3DSpec };

export interface SceneDoc {
  id: string;
  start: number;
  duration: number;
  transition: { type: TransitionName; duration: number } | null;
  layers: LayerDoc[];
  effects: Effects;
  camera: { x?: Anim; y?: Anim; scale?: Anim; rotate?: Anim };
}

export type SfxName = 'whoosh' | 'impact' | 'click' | 'pop' | 'riser' | 'shimmer' | 'tick' | 'sparkle' | 'swell' | 'glitch' | 'boom' | 'stinger';
export type MusicStyle = 'ambient' | 'drive' | 'cinematic';

export interface AudioSpec {
  type: 'sfx' | 'music' | 'voice';
  sound?: SfxName;
  style?: MusicStyle;
  /** How intense the music is over its length: [position 0–1, energy 0–1] pairs. Used by `cinematic`. */
  arc?: [number, number][];
  src?: string;
  /** Seconds from the start of its scene (or of the video), or a cue. */
  at: number | string;
  gain: number;
  scene: string | null;
}

export interface VideoDoc {
  width: number;
  height: number;
  fps: number;
  duration: number;
  theme: Theme;
  scenes: SceneDoc[];
  audio: AudioSpec[];
  /** Named moments in seconds from the start of the video. */
  cues: Record<string, number>;
}

// What the stage page reports before timing is resolved.
export interface RawPlane {
  id: string;
  parent: string | null;
  isBase: boolean;
  spec: MotionSpec;
  rect: Rect;
  box: Rect;
  clip: Rect | null;
  live: boolean;
  text: TextInfo | null;
}

export type RawLayer =
  | { kind: 'html'; id: string; texture: boolean; planes: RawPlane[] }
  | Exclude<LayerDoc, { kind: 'html' }>;

export interface RawScene {
  id: string;
  duration: number;
  transition: SceneDoc['transition'];
  effects: Effects;
  camera: SceneDoc['camera'];
  layers: RawLayer[];
  audio: AudioSpec[];
}

/** Luminance of a region of a drawn frame (linear, 0 to 1): what contrast and blank-frame checks read. */
export interface Measurement {
  mean: number;
  deviation: number;
  /** The darkest and brightest tenth of the region. */
  p10: number;
  p90: number;
}

export interface Finding {
  level: 'error' | 'warning' | 'info';
  code: string;
  scene?: string;
  element?: string;
  time?: number;
  message: string;
  fix?: string;
}

export interface RawDocument {
  width: number;
  height: number;
  fps: number;
  theme: Theme;
  scenes: RawScene[];
  audio: AudioSpec[];
  findings: Finding[];
}

/** The live planes of one scene on screen at a frame, with the scene's local time and each plane's drawing scale. */
export interface LiveShot { scene: number; t: number; planes: { id: string; rect: Rect; scale: number }[] }
/** A frame's live planes; `fresh` draws all of them, otherwise only those that changed since the previous frame. */
export interface LiveFrame { shots: LiveShot[]; fresh: boolean }
