// KineLume 3D authoring: a compact typed modeling builder and declarative scene objects.
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import type { Anim } from '../shared/anim';
import type {
  CameraSpec, EnvironmentSpec, LightingName, Look3D, MaterialSpec, ObjectSpec, PartMotion, Scene3DSpec, ShapeSpec, Theme, ToneMapName, Vec3,
} from '../shared/types';
import { useVideo } from './context';

export class Shape {
  constructor(readonly spec: ShapeSpec) {}
  private boolean(kind: 'union' | 'subtract' | 'intersect', other: Shape) {
    return new Shape({ op: 'boolean', kind, a: this.spec, b: other.spec });
  }
  union(other: Shape) { return this.boolean('union', other); }
  subtract(other: Shape) { return this.boolean('subtract', other); }
  intersect(other: Shape) { return this.boolean('intersect', other); }
  translate(x: number, y: number, z: number) {
    return new Shape({ op: 'transform', child: this.spec, translate: [x, y, z] });
  }
  /** Degrees. */
  rotate(x: number, y: number, z: number) {
    return new Shape({ op: 'transform', child: this.spec, rotate: [x, y, z] });
  }
  scale(x: number, y = x, z = x) {
    return new Shape({ op: 'transform', child: this.spec, scale: [x, y, z] });
  }
}

export const shape = {
  box: (w: number, h: number, d: number, { radius = 0, bevel }: { radius?: number; bevel?: number } = {}) =>
    new Shape({ op: 'box', size: [w, h, d], radius, bevel: bevel ?? Math.min(radius, d / 2) }),
  cylinder: (radius: number, height: number, round = 0) =>
    new Shape({ op: 'cylinder', radius, height, round }),
  sphere: (radius: number) => new Shape({ op: 'sphere', radius }),
  torus: (radius: number, tube: number) => new Shape({ op: 'torus', radius, tube }),
  /** A plate from an outline, `depth` thick along z; `holes` go through it, `bevel` rounds its edges. */
  extrude: (points: [number, number][], depth: number, { holes, bevel }: { holes?: [number, number][][]; bevel?: number } = {}) =>
    new Shape({ op: 'extrude', points, depth, ...(holes?.length ? { holes } : {}), ...(bevel ? { bevel } : {}) }),
  /** A profile of [radius, height] points turned about y; `smooth` puts that many points on a curve between each pair. */
  revolve: (profile: [number, number][], { smooth }: { smooth?: number } = {}) => new Shape({ op: 'revolve', profile, ...(smooth ? { smooth } : {}) }),
  /** A spur gear with involute teeth, facing z. Gears of the same `module` mesh at (teeth₁ + teeth₂) × module / 2 apart. */
  gear: (teeth: number, { module = 0.1, depth = 0.2, bore = 0, bevel = 0.01 }: { module?: number; depth?: number; bore?: number; bevel?: number } = {}) =>
    new Shape({ op: 'gear', teeth, module, depth, bore, bevel }),
  /** A round wire through 3D points, capped at both ends. */
  tube: (points: [number, number, number][], radius: number, { sides = 12 }: { sides?: number } = {}) => new Shape({ op: 'tube', points, radius, sides }),
  /** Lettering, centred. `font` is a .ttf, .otf or .woff file of the project; `spacing` a share of the size; `bevel` rounds the edges. */
  text: (text: string, { size = 1, depth = 0.25, font, spacing, bevel }: { size?: number; depth?: number; font?: string; spacing?: number; bevel?: number } = {}) =>
    new Shape({ op: 'text', text, size, depth, ...(font ? { font } : {}), ...(spacing ? { spacing } : {}), ...(bevel ? { bevel } : {}) }),
  /** A flat rounded rectangle with texture coordinates, for screens and cards. */
  plane: (width: number, height: number, radius = 0) => new Shape({ op: 'plane', width, height, radius }),
};

export const material = {
  metal: (color: string, o: { roughness?: number } = {}): MaterialSpec => ({ type: 'metal', color, ...o }),
  plastic: (color: string, o: { roughness?: number } = {}): MaterialSpec => ({ type: 'plastic', color, ...o }),
  matte: (color: string): MaterialSpec => ({ type: 'matte', color }),
  glass: (color = '#ffffff', o: { roughness?: number } = {}): MaterialSpec => ({ type: 'glass', color, ...o }),
  emissive: (color: string, intensity: Anim = 2): MaterialSpec => ({ type: 'emissive', color, intensity }),
  /** Shows a `<Layer texture>` of the same scene, unlit. */
  screen: (layer: string): MaterialSpec => ({ type: 'screen', color: '#ffffff', layer }),
};

export const camera = {
  orbit: ({ radius = 8 as Anim, height = 1 as Anim, azimuth = 0 as Anim, target = [0, 0, 0] as Vec3, fov = 35 as Anim, aperture = 0 } = {}): CameraSpec =>
    ({ orbit: { radius, height, azimuth }, target, fov, aperture }),
  at: ({ position = [0, 0, 8] as Vec3, target = [0, 0, 0] as Vec3, fov = 35 as Anim, aperture = 0 } = {}): CameraSpec =>
    ({ position, target, fov, aperture }),
};

interface Placement { position?: Vec3; rotation?: Vec3; scale?: Anim }
const place = (p: Placement) => ({
  position: p.position ?? ([0, 0, 0] as Vec3),
  rotation: p.rotation ?? ([0, 0, 0] as Vec3),
  scale: p.scale ?? 1,
});

type Descriptor<P> = ((props: P) => null) & { toObject: (props: P) => ObjectSpec };
const descriptor = <P,>(toObject: (props: P) => ObjectSpec): Descriptor<P> =>
  Object.assign((_: P) => null, { toObject });

/** Said here, by the name of the component, and not as a fault somewhere inside. */
const shaped = (geo: Shape | undefined, who: string) => { if (!(geo instanceof Shape)) throw new Error(`<${who}> needs a \`geo\` made with \`shape\`, such as shape.box(1, 1, 1).`); return geo.spec; };
const made = (look: MaterialSpec | undefined, who: string) => { if (!look || typeof look !== 'object' || !('type' in look)) throw new Error(`<${who}> needs a \`material\`, such as material.plastic('#7c6cff').`); return look; };

export const Mesh = descriptor<Placement & { geo: Shape; material: MaterialSpec }>((p) =>
  ({ type: 'mesh', geo: shaped(p.geo, 'Mesh'), material: made(p.material, 'Mesh'), ...place(p) }));

export const Text3D = descriptor<Placement & { text: string; size?: number; depth?: number; font?: string; spacing?: number; bevel?: number; material: MaterialSpec }>((p) =>
  ({ type: 'mesh', geo: shape.text(p.text, p).spec, material: made(p.material, 'Text3D'), ...place(p) }));

/** Where problems found while reading children are reported (set by the enclosing Scene3D). */
let notes: string[] = [];

const nameOf = (type: unknown) =>
  typeof type === 'string' ? type : (type as { displayName?: string; name?: string }).displayName || (type as { name?: string }).name || 'component';

function objectsOf(children: ReactNode): ObjectSpec[] {
  const out: ObjectSpec[] = [];
  Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (!isValidElement(child)) {
      if (String(child).trim()) notes.push(`The text "${String(child).trim().slice(0, 30)}" inside <Scene3D> is ignored.`);
      return;
    }
    if (child.type === Fragment) {
      out.push(...objectsOf((child.props as { children?: ReactNode }).children));
      return;
    }
    const toObject = (child.type as Partial<Descriptor<unknown>>).toObject;
    if (toObject) out.push(toObject(child.props));
    else notes.push(`<${nameOf(child.type)}> inside <Scene3D> is not a 3D object, so it is ignored. Use Mesh, Group, Text3D, Instances, Model, Gltf or World.`);
  });
  return out;
}

/** Moves several objects as one. */
export const Group = descriptor<Placement & { children?: ReactNode }>((p) =>
  ({ type: 'group', children: objectsOf(p.children), ...place(p) }));

interface ImportedProps extends Placement {
  src: string;
  /** Plays one of its animations, by name; the default is the first. */
  animation?: string;
  /** Makes its longest side this long, whatever units it was made in, and stands it on its position. */
  fit?: number;
  /** With `fit`: which point of it is placed (default its foot). */
  anchor?: 'floor' | 'center';
  parts?: Record<string, PartMotion>;
  materials?: Record<string, MaterialSpec>;
}
/** A model from another program: .glb, .gltf, .fbx, .obj, .stl, .ply or .usdz. `parts` and `materials` work as in `Model`. */
export const Gltf = descriptor<ImportedProps>((p) =>
  ({ type: 'gltf', src: p.src, animation: p.animation, fit: p.fit, anchor: p.anchor, parts: p.parts, materials: p.materials, ...place(p) }));

/** Tidied, not judged: a path that leads nowhere, or out of the project, is reported when the file is looked for. */
const projectPath = (path: string) => path.replace(/\\/g, '/').replace(/^\/project\//, '').replace(/^(\.?\/)+/, '');

/**
 * A model written with Kiln: `src` is a project file that default-exports `defineModel(...)`, `props` is plain JSON for
 * it; a .glb or any other file `Gltf` reads works too. `parts` moves its named parts: `parts={{ wheel: { rotation: [0, 0, spin(40)] }, 'door/handle': { ... } }}`.
 */
export const Model = descriptor<ImportedProps & { props?: unknown }>((p) =>
  !/\.[cm]?[jt]sx?$/.test(p.src) ? Gltf.toObject(p) : ({ type: 'model', src: projectPath(p.src), props: p.props ?? {}, parts: p.parts ?? {}, materials: p.materials ?? {}, ...place(p) }));

/** A 3D scene written in three.js: `src` is a project file that default-exports `defineWorld(...)`. `props` is plain JSON. */
export const World = descriptor<Placement & { src: string; props?: unknown }>((p) =>
  ({ type: 'world', src: projectPath(p.src), props: p.props ?? {}, ...place(p) }));

export const Instances = descriptor<Placement & {
  geo: Shape; material: MaterialSpec; count: number;
  layout?: 'grid' | 'ring' | 'sphere' | 'scatter'; spacing?: number; seed?: number; wave?: number;
}>((p) => {
  const count = Math.max(1, Math.min(50_000, Math.floor(p.count) || 1));
  if (count !== p.count) notes.push(`Instances count ${p.count} was changed to ${count} (allowed: 1 to 50000).`);
  return { ...instances(p), count };
});

const instances = (p: Placement & {
  geo: Shape; material: MaterialSpec; count: number;
  layout?: 'grid' | 'ring' | 'sphere' | 'scatter'; spacing?: number; seed?: number; wave?: number;
}): ObjectSpec => ({
  type: 'instances', geo: shaped(p.geo, 'Instances'), material: made(p.material, 'Instances'), count: p.count,
  layout: p.layout ?? 'grid', spacing: p.spacing ?? 1, seed: p.seed ?? 1, wave: p.wave ?? 0, ...place(p),
});

const TONEMAPS: readonly string[] = ['neutral', 'agx', 'aces'] satisfies ToneMapName[];
const LOOK: Look3D = { tonemap: 'neutral', exposure: 0, glow: 0, flare: 0, streak: 0, ao: 0, aoRadius: 0.5 };

export function Scene3D({ id = 'scene3d', camera: cam, lighting, environment, ground, samples = 1, at = 0, look, children }: {
  id?: string;
  camera?: CameraSpec;
  lighting?: LightingName;
  /** Lights the scene by a panorama of the project (.hdr, .exr or a picture) in place of the built-in studio. */
  environment?: string | EnvironmentSpec;
  /** Height of an invisible floor that receives shadows. */
  ground?: number;
  /** Samples per frame, for depth of field, soft shadows and smooth edges (1 to 64). */
  samples?: number;
  at?: number;
  /** Exposure, tone mapping, glow, flares and contact shading. */
  look?: Partial<Look3D>;
  children?: ReactNode;
}) {
  const theme: Theme = useVideo().theme;
  notes = [];
  const objects = objectsOf(children);
  if (look?.tonemap !== undefined && !TONEMAPS.includes(look.tonemap)) {
    notes.push(`Tone mapping "${look.tonemap}" does not exist, so "neutral" is used. Use ${TONEMAPS.map((t) => `"${t}"`).join(', ')}.`);
  }
  const spec: Scene3DSpec = {
    notes,
    camera: cam ?? camera.orbit(),
    lighting: lighting ?? theme.lighting,
    environment: typeof environment === 'string' ? { src: environment } : environment ?? null,
    ground: ground ?? null,
    samples,
    at,
    look: { ...LOOK, ...look },
    objects,
  };
  return <div data-kl="3d" data-kl-spec={JSON.stringify({ kind: '3d', id, spec })} />;
}
