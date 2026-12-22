// Finishes, parts and models: what a shape is made of, and how shapes make up a thing.
import * as THREE from 'three';
import { KilnError } from './kernel';
import type { Axis } from './form';
import { Form, turn } from './form';
import { flipWinding, normals, unwrap, type Unwrap } from './mesh';
import type { Vec3 } from './outline';
import type { WorldContext } from '../world/index';
import { wear, type WearOptions } from '../world/kit';

/** How a surface looks: physically based, close to glTF's material model. */
export interface Finish {
  /** A name for the material (glTF material name; worlds can swap materials by it). */
  name?: string;
  color: string;
  metal: number;
  rough: number;
  /** 0 to 1: light passing through (glass). */
  glass?: number;
  ior?: number;
  /** A clear lacquer over the colour (enamel, paint). */
  coat?: number;
  /** Light the surface gives off, and how strong (1 is about white; more blooms). */
  glow?: string;
  strength?: number;
  opacity?: number;
  /** Seen from behind too: for open surfaces such as cloth, leaves and paper. */
  double?: boolean;
  /** The uneven gloss, dents and dirt of a used surface; needs no texture coordinates (see `wear` in kinelume/world). */
  wear?: WearOptions;
  /** Pictures on the surface, from `ctx.texture(...)`. They need texture coordinates: `part(..., { uv })`. */
  maps?: { color?: THREE.Texture; normal?: THREE.Texture; rough?: THREE.Texture; metal?: THREE.Texture; glow?: THREE.Texture };
}

type More = Pick<Finish, 'name' | 'double' | 'wear' | 'maps' | 'opacity'>;
export const finish = {
  metal: (color: string, { rough = 0.3, ...more }: { rough?: number } & More = {}): Finish => ({ color, metal: 1, rough, ...more }),
  plastic: (color: string, { rough = 0.4, ...more }: { rough?: number } & More = {}): Finish => ({ color, metal: 0, rough, ...more }),
  matte: (color: string, { rough = 0.9, ...more }: { rough?: number } & More = {}): Finish => ({ color, metal: 0, rough, ...more }),
  /** Hard, shiny paint over metal or wood. */
  enamel: (color: string, { coat = 0.7, rough = 0.3, ...more }: { coat?: number; rough?: number } & More = {}): Finish => ({ color, metal: 0.35, rough, coat, ...more }),
  glass: ({ tint = '#ffffff', ior = 1.5, rough = 0, amount = 1, ...more }: { tint?: string; ior?: number; rough?: number; amount?: number } & More = {}): Finish => ({ color: tint, metal: 0, rough, glass: amount, ior, ...more }),
  /** A surface that gives off light (lamps, windows at night, filaments). */
  glow: (color: string, strength = 1, { base = '#000000', ...more }: { base?: string } & More = {}): Finish => ({ color: base, metal: 0, rough: 0.5, glow: color, strength, ...more }),
};

export class Part {
  constructor(readonly forms: Form[], readonly finish: Finish, readonly smooth: number, readonly uv: Unwrap | null = null) {}
  get triangles() { return this.forms.reduce((s, f) => s + f.triangles, 0); }
  /** The part's forms as one. */
  get form() { return this.forms.length === 1 ? this.forms[0]! : Form.join(this.forms); }
  /**
   * The geometry with normals: edges sharper than `smooth` degrees stay crisp, gentler ones are shaded smoothly
   * (0 is faceted, 180 is smooth everywhere).
   */
  geometry() {
    const shaded = normals(this.form.geometry, this.smooth);
    return this.uv ? unwrap(shaded, this.uv) : shaded;
  }
}

export interface PartOptions {
  /** The crease angle in degrees (default 30). */
  smooth?: number;
  /**
   * Texture coordinates: 'box' (from three sides, for walls and blocks), 'plane' (flat, for labels and screens),
   * 'cylinder' or 'sphere' (wrapped around); as an object, with the `axis` it looks or turns along, and for a box the
   * `size` of one repeat in model units.
   */
  uv?: Unwrap['map'] | Unwrap;
}

/** A part: one or more forms with one finish. */
export function part(forms: Form | Form[], look: Finish, { smooth = 30, uv }: PartOptions = {}) {
  if (Array.isArray(forms) && !forms.length) throw new KilnError('A part was given no forms (an empty list).');
  return new Part(Array.isArray(forms) ? forms : [forms], look, smooth, typeof uv === 'string' ? { map: uv } : uv ?? null);
}

/** Where a copy goes. */
export interface Place { at?: Vec3; turn?: Vec3; scale?: number | Vec3 }
const placement = (p: Place | Vec3) => {
  const { at = [0, 0, 0] as Vec3, turn: angles = [0, 0, 0] as Vec3, scale = 1 } = Array.isArray(p) ? { at: p } : p;
  const s = typeof scale === 'number' ? [scale, scale, scale] as Vec3 : scale;
  return new THREE.Matrix4().makeTranslation(...at).multiply(turn(...angles)).multiply(new THREE.Matrix4().makeScale(...s));
};

/** One part or model in many places, stored and drawn once: trees, bolts, windows, chairs. */
export class Repeat {
  constructor(readonly child: Part | Model, readonly places: THREE.Matrix4[]) {}
  get triangles() { return this.child.triangles * this.places.length; }
}
export const repeat = (child: Part | Model | Form, places: (Place | Vec3)[]) => new Repeat(child instanceof Form ? part(child, PLAIN) : child, places.map(placement));

export type Child = Part | Model | Repeat;

export class Model {
  constructor(readonly children: Map<string, Child>, readonly matrix = new THREE.Matrix4()) {}
  private transformed(m: THREE.Matrix4) { return new Model(this.children, m.clone().multiply(this.matrix)); }
  move(x: number, y: number, z: number) { return this.transformed(new THREE.Matrix4().makeTranslation(x, y, z)); }
  /** Degrees: about x first, then y, then z. */
  rotate(x: number, y = 0, z = 0) { return this.transformed(turn(x, y, z)); }
  scale(s: number) { return this.transformed(new THREE.Matrix4().makeScale(s, s, s)); }
  /** A copy with one more named child. */
  with(name: string, child: Child) { return new Model(new Map([...this.children, [name, child]]), this.matrix); }
  get triangles(): number { return [...this.children.values()].reduce((s, c) => s + c.triangles, 0); }

  /**
   * three.js objects: a Group per model, a Mesh per part (an InstancedMesh for repeated ones), named as in the model,
   * with a physically based material from each finish (`materials` can supply your own per finish).
   */
  toObject(materials: (look: Finish, name: string) => THREE.Material = sharedMaterial): THREE.Group {
    const group = new THREE.Group();
    this.matrix.decompose(group.position, group.quaternion, group.scale);
    const shaded = <M extends THREE.Mesh>(mesh: M, name: string) => { mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; return mesh; };
    const many = (child: Part | Model, name: string, places: THREE.Matrix4[], into: THREE.Group) => {
      if (child instanceof Part) {
        // A mirrored copy needs a mirrored mesh: in one drawing, all copies must face the same way round.
        const [plain, mirrored] = [places.filter((m) => m.determinant() >= 0), places.filter((m) => m.determinant() < 0)];
        const add = (geometry: THREE.BufferGeometry, where: THREE.Matrix4[]) => {
          const mesh = shaded(new THREE.InstancedMesh(geometry, materials(child.finish, name), where.length), name);
          where.forEach((m, i) => mesh.setMatrixAt(i, m));
          into.add(mesh);
        };
        if (plain.length) add(child.geometry(), plain);
        if (mirrored.length) {
          const flip = new THREE.Matrix4().makeScale(-1, 1, 1);
          const geometry = child.geometry().applyMatrix4(flip);
          flipWinding(geometry);
          add(geometry, mirrored.map((m) => m.clone().multiply(flip)));
        }
        return;
      }
      for (const [inner, c] of child.children) {
        const own = places.map((m) => m.clone().multiply(child.matrix));
        if (c instanceof Repeat) many(c.child, inner, own.flatMap((m) => c.places.map((p) => m.clone().multiply(p))), into);
        else many(c, inner, own, into);
      }
    };
    for (const [name, child] of this.children) {
      if (child instanceof Model) group.add(Object.assign(child.toObject(materials), { name }));
      else if (child instanceof Part) group.add(shaded(new THREE.Mesh(child.geometry(), materials(child.finish, name)), name));
      else if (child.child instanceof Part) many(child.child, name, child.places, group);
      else {
        const all = Object.assign(new THREE.Group(), { name });
        many(child.child, name, child.places, all);
        group.add(all);
      }
    }
    return group;
  }
}

const PLAIN = finish.plastic('#bbbbbb', { name: 'plain' });
/** A model: named parts and models. Names are how a world finds a part to move it (`getObjectByName`). */
export function model(children: Record<string, Child | Form>) {
  return new Model(new Map(Object.entries(children).map(([name, c]) => [name, c instanceof Form ? part(c, PLAIN) : c])));
}

/** What a model file may give: anything that has a shape. */
export type Modelled = Model | Part | Form | Repeat;
/** What a model file is handed besides its props: the project's pictures and data, and the video's theme. */
export type ModelContext = Pick<WorldContext, 'texture' | 'json' | 'theme'>;
export type ModelFactory<P = unknown> = (props: P, context: ModelContext) => Modelled | Promise<Modelled>;
/**
 * A model in a file of its own: `export default defineModel((props) => model({ ... }))`. `<Model src="models/x.ts" />`
 * puts it in a scene, and `kinelume model models/x.ts` shows it from all sides.
 */
export const defineModel = <P = unknown>(make: ModelFactory<P>): ModelFactory<P> => make;

/** Anything modelled, as a model (a lone part or form gets the name "part"). */
export const asModel = (thing: Modelled): Model => (thing instanceof Model ? thing : model({ part: thing }));

let textures = 0;
const numbered = new WeakMap<object, number>();
/** A finish as a key: equal finishes share a material. Pictures count by identity. */
export const finishKey = (look: Finish) => JSON.stringify(look, (key, value) => {
  if (!(value as THREE.Texture)?.isTexture) return value;
  if (!numbered.has(value)) numbered.set(value, ++textures);
  return `texture ${numbered.get(value)}`;
});

/** A physically based material for a finish. It is a new one each time, so it can be changed without changing other parts. */
export function standardMaterial(look: Finish): THREE.Material {
  const { maps = {} } = look;
  const m = new THREE.MeshPhysicalMaterial({
    name: look.name ?? '',
    color: new THREE.Color(look.color), metalness: look.metal, roughness: look.rough,
    transmission: look.glass ?? 0, ior: look.ior ?? 1.5, thickness: look.glass ? 0.1 : 0,
    clearcoat: look.coat ?? 0, clearcoatRoughness: 0.1,
    emissive: new THREE.Color(look.glow ?? (maps.glow ? '#ffffff' : '#000000')), emissiveIntensity: look.strength ?? (maps.glow ? 1 : 0),
    transparent: (look.opacity ?? 1) < 1, opacity: look.opacity ?? 1, side: look.double ? THREE.DoubleSide : THREE.FrontSide,
    ...(maps.color ? { map: maps.color } : {}), ...(maps.normal ? { normalMap: maps.normal } : {}), ...(maps.rough ? { roughnessMap: maps.rough } : {}),
    ...(maps.metal ? { metalnessMap: maps.metal } : {}), ...(maps.glow ? { emissiveMap: maps.glow } : {}),
  });
  if (look.wear) wear(m, look.wear);
  return m;
}
const sharedMaterials = new Map<string, THREE.Material>();
/** The material that parts with the same finish share when a model brings its own finishes. */
function sharedMaterial(look: Finish): THREE.Material {
  const key = finishKey(look);
  let m = sharedMaterials.get(key);
  if (!m) sharedMaterials.set(key, (m = standardMaterial(look)));
  return m;
}

export type { Axis };
