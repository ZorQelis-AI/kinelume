// The scene document: plain data that describes a whole video.
import type { Score } from '../score';
import type { EffectName } from '../score/effects';
import type { StyleName } from '../score/instruments';
import type { Anim, Easing } from './anim';
import type { Grade } from './grade';
import type { Speed } from './timemap';

export type { Grade } from './grade';
export type { Speed } from './timemap';

export type Rect = [x: number, y: number, width: number, height: number];
export type Vec3 = [Anim, Anim, Anim];

export type Prop =
  | 'x' | 'y' | 'z' | 'scale' | 'scaleX' | 'scaleY' | 'rotate' | 'rotateX' | 'rotateY'
  | 'opacity' | 'blur' | 'glow' | 'reveal';
export type Tracks = Partial<Record<Prop, Anim>>;

export type PresetName =
  | 'none' | 'fade' | 'rise' | 'drop' | 'left' | 'right' | 'scale' | 'pop' | 'blur' | 'reveal' | 'tilt';
export type Blend = 'normal' | 'add' | 'screen' | 'multiply';
export type TransitionName =
  | 'fade' | 'dip' | 'wipe' | 'push' | 'zoom' | 'iris' | 'slide' | 'blur' | 'whip' | 'dissolve' | 'glitch' | 'ripple' | 'blinds' | 'clock';
export type Direction = 'left' | 'right' | 'up' | 'down';

export interface TransitionSpec {
  type: TransitionName | 'glsl';
  duration: number;
  /** Which way things move, for `push`, `slide`, `whip`, `wipe` and `blinds`. */
  direction?: Direction;
  /** How it runs over its duration (default `inOutCubic`). */
  ease?: Easing;
  /** For `glsl`: a shader with `vec4 transition(vec2 uv)`, as published on gl-transitions.com. */
  glsl?: string;
  /** For `glsl`: values for its uniforms; the others keep the defaults written in its comments. */
  params?: Record<string, number | boolean | number[]>;
}

export interface Effects {
  bloom?: number;
  grain?: number;
  vignette?: number;
  aberration?: number;
  exposure?: number;
  contrast?: number;
  saturation?: number;
  temperature?: number;
  /** A colour look from a .cube file of the project (a "LUT"), and how much of it (default 1). */
  lut?: string;
  lutAmount?: number;
  /** Colour grading with wheels, rolls and single colours (see `Grade`). */
  grade?: Grade;
  /** Red light that bleeds round what is very bright, as in film stock (0 to 1). */
  halation?: number;
  /** Black bars that leave a picture this many times as wide as it is high: 2.39 is a cinema's. */
  letterbox?: number;
}

export interface Theme {
  name: string;
  colors: { bg: string; surface: string; text: string; muted: string; accent: string; accent2: string };
  fonts: { display: string; body: string; mono: string };
  motion: { duration: number; ease: Easing; distance: number; stagger: number };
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
  /** Grades this element alone: one clip among others. */
  grade?: Grade;
  /** 0 = the focal plane; positive is nearer the camera and moves more with it. */
  depth?: number;
  live?: boolean;
  /** `video` counts `at` and `until` from the start of the video; the element is left out of scenes it does not touch. */
  clock?: 'scene' | 'video';
  /** Part of captions: read at the speed of speech, so it is not judged by how long it stays. */
  spoken?: 'line' | 'word';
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

/** A box that cuts an element off: the padding box of an ancestor with `overflow`. */
export interface Clip {
  /** The moving element that carries the box (the box moves with it), or null when it belongs to the layer itself. */
  plane: string | null;
  rect: Rect;
  /** Corner radii: top left, top right, bottom right, bottom left. */
  radii: [number, number, number, number];
}

export interface PlaneDoc {
  id: string;
  parent: string | null;
  isBase: boolean;
  rect: Rect;
  box: Rect;
  clips: Clip[];
  live: boolean;
  /** Something other than text is painted in it, so it can hide what is behind its own text. */
  solid: boolean;
  text: TextInfo | null;
  spoken?: 'line' | 'word';
  start: number;
  end: number;
  enter: Tracks;
  animate: Tracks;
  exit: Tracks;
  exitStart: number;
  blend: Blend;
  grade?: Grade;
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
  | { op: 'text'; text: string; size: number; depth: number; font?: string; spacing?: number; bevel?: number }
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

/** Moves a named part on top of where its model puts it. */
export interface PartMotion {
  position?: Vec3;
  /** Degrees. */
  rotation?: Vec3;
  scale?: Anim;
  /** The point the part turns and grows about, in its own space (default: its origin). */
  pivot?: [number, number, number];
  /** Brightness of a glowing part. */
  glow?: Anim;
  visible?: Anim;
  /** Other shapes it takes, by name, and how much of each (0 to 1): the part's `morphs`. */
  morphs?: Record<string, Anim>;
  /** For the bone at the end of a limb: the place it reaches for, in the model's space. The two bones before it bend, with their joint towards `pole`. */
  reach?: Vec3;
  pole?: [number, number, number];
}

export type ObjectSpec =
  | (Transform3D & { type: 'mesh'; geo: ShapeSpec; material: MaterialSpec; mesh?: string })
  | (Transform3D & {
      type: 'gltf'; src: string; animation?: string;
      /** Its longest side in scene units, and which point of it stands at its position. */
      fit?: number; anchor?: 'floor' | 'center';
      parts?: Record<string, PartMotion>; materials?: Record<string, MaterialSpec>;
    })
  | (Transform3D & { type: 'group'; children: ObjectSpec[] })
  | (Transform3D & {
      type: 'instances'; geo: ShapeSpec; material: MaterialSpec; mesh?: string;
      count: number; layout: 'grid' | 'ring' | 'sphere' | 'scatter'; spacing: number; seed: number; wave: number;
    })
  | (Transform3D & {
      type: 'model';
      /** Project file that default-exports a Kiln model, or a function that makes one from `props`. */
      src: string;
      props: unknown;
      /** Placement and motion of parts, by the names the model gives them ("wheel", "door/handle"). */
      parts: Record<string, PartMotion>;
      /** Replaces the finishes of the model's materials, by name. */
      materials: Record<string, MaterialSpec>;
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
  /** An ink line around solid things and along their edges (0 to 1). It needs a background: the scene fills the frame. */
  ink?: Anim;
  /** Width of the line in pixels of a 1080-line picture (1.6), its colour, and the distance at which it has thinned to a third (60). */
  inkWidth?: number;
  inkColor?: string;
  inkReach?: number;
  /** Lays the picture down in brush strokes that follow its shapes (0 to 1). */
  paint?: Anim;
  /** How much of the painting is there: at 0 only the drawing on `paper`, at 1 all of it (default). */
  wash?: Anim;
  paper?: string;
}

export interface CameraSpec {
  position?: Vec3;
  orbit?: { radius: Anim; height: Anim; azimuth: Anim };
  target: Vec3;
  fov: Anim;
  aperture: number;
}

/** A panorama that lights a scene and is mirrored in it. */
export interface EnvironmentSpec {
  /** A .hdr, .exr or ordinary picture of the project, twice as wide as high. */
  src: string;
  intensity?: number;
  /** Turns it, in degrees. */
  rotate?: number;
  /** Shows it behind the scene too; a number blurs it (0 to 1). */
  show?: boolean | number;
}

export interface Scene3DSpec {
  camera: CameraSpec;
  lighting: LightingName;
  environment?: EnvironmentSpec | null;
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
  /** Seconds from the start of the video. Scenes begin and end exactly on frames. */
  start: number;
  duration: number;
  /** The same in frames: the scene's first frame, and how many it has. */
  first: number;
  frames: number;
  transition: TransitionSpec | null;
  layers: LayerDoc[];
  effects: Effects;
  camera: { x?: Anim; y?: Anim; scale?: Anim; rotate?: Anim };
}

export type SfxName = EffectName;
export type MusicStyle = StyleName;

/** One effect of a chain (`fx`). Frequencies are in Hz, levels in dB, times in seconds; `hz` may be a curve of [seconds, Hz] points. */
export type AudioEffect =
  | { type: 'highpass' | 'lowpass'; hz: number | [seconds: number, hz: number][]; q?: number }
  | { type: 'peak'; hz: number; gain: number; q?: number }
  | { type: 'lowshelf' | 'highshelf'; hz: number; gain: number }
  | { type: 'compressor'; threshold?: number; ratio?: number; attack?: number; release?: number; knee?: number; makeup?: number }
  | { type: 'gate'; threshold?: number; range?: number; attack?: number; release?: number }
  | { type: 'limiter'; ceiling?: number; release?: number }
  | { type: 'deesser'; hz?: number; threshold?: number }
  | { type: 'saturate'; amount?: number }
  | { type: 'crush'; bits?: number; hold?: number }
  | { type: 'delay'; seconds?: number; feedback?: number; mix?: number }
  | { type: 'reverb'; seconds: number; size?: number; damp?: number; before?: number; mix?: number }
  | { type: 'chorus'; hz?: number; depth?: number; mix?: number }
  | { type: 'width'; amount: number };
export type ChainName = 'voice' | 'narrator' | 'broadcast' | 'telephone' | 'radio' | 'underwater' | 'next room' | 'hall' | 'cave' | 'tape';
export type AudioFx = ChainName | AudioEffect | (ChainName | AudioEffect)[];
/** How much a sound steps back while someone speaks: 0 not at all, 1 silent (music does by 0.7). `carve` lowers mostly the middle, where speech is. */
export type Duck = number | { amount?: number; carve?: boolean; attack?: number; release?: number };

export interface AudioSpec {
  type: 'sfx' | 'music' | 'voice' | 'bus';
  /** Effects, in order. */
  fx?: AudioFx;
  /** The bus it is sent to; for a bus, its own name. */
  bus?: string;
  duck?: Duck;
  /** How a file runs (see `Speed`), and whether it keeps its pitch then (by default where that sounds right). */
  speed?: Speed;
  keepPitch?: boolean;
  sound?: SfxName;
  style?: MusicStyle;
  /** How intense a style is over its length: [position 0–1, energy 0–1] pairs. */
  arc?: [number, number][];
  /** Which piece a style writes, or which take of an effect is played. */
  seed?: number;
  /** Music written with kinelume/score. */
  score?: Score;
  src?: string;
  /** Seconds from the start of its scene (or of the video), or a cue. */
  at: number | string;
  gain: number;
  /** For files: where in the file to start, in seconds. */
  from?: number;
  /** Seconds to play; the default is all of it. */
  duration?: number;
  /** Semitones up or down. */
  pitch?: number;
  /** -1 left to 1 right. */
  pan?: number;
  /** Level over time, on top of `gain`: [seconds from its start, level] points. */
  volume?: [number, number][];
  /** Repeats a file until its duration (or its scene, or the video) is filled. */
  loop?: boolean;
  /** Seconds of fading at the ends. Music fades by itself (0.35 in, 1.5 out). */
  fadeIn?: number;
  fadeOut?: number;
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
  clips: Clip[];
  live: boolean;
  solid: boolean;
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

/** The live planes of one scene on screen at a frame, with the scene's local time. */
export interface LiveShot { scene: number; t: number; planes: string[] }
/** A frame's live planes; `fresh` draws all of them, otherwise only those that changed since the previous frame. */
export interface LiveFrame { shots: LiveShot[]; fresh: boolean }
/** How live elements are drawn: in the compositor with Chrome's HTML-in-canvas, or photographed in stage tabs. */
export type LiveMode = 'canvas' | 'screenshot';

/** What `kinelume model` and Kiln's `inspect` tell about a part of a model. */
export interface PartReport {
  /** Where it is in the model, such as "gear/body". */
  name: string;
  triangles: number;
  /** How many copies there are of it. */
  copies: number;
  /** A solid without gaps. */
  closed: boolean;
  /** Edges with a face on one side only (gaps), and edges where three or more faces meet or neighbours face opposite ways. */
  openEdges: number;
  tangledEdges: number;
  /** For closed parts. */
  volume: number | null;
  size: [number, number, number];
  finish: string;
}
export interface ModelReport {
  triangles: number;
  parts: PartReport[];
  min: [number, number, number];
  max: [number, number, number];
  size: [number, number, number];
  problems: { part: string; message: string; fix: string }[];
}
