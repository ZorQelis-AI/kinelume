// Kiln: KineLume's modeler. Models are written in code: outlines, forms, parts with finishes, and models that name
// their parts. Kiln builds three.js meshes where worlds run (the compositor page), so a model needs no export step, no
// other program and no file; `toGLB` writes one for use elsewhere.
//
//   import { defineModel, finish, model, outline, part } from 'kinelume/kiln';
//   export default defineModel(() => {
//     const plate = outline.gear({ teeth: 48 }).hole(outline.circle(0.07)).extrude(0.16, { bevel: 0.008 });
//     return model({ body: part(plate, finish.metal('#c9983f', { rough: 0.24 })) });
//   });
//
//   outline  2D shapes, lettering and SVG paths      outline.ts, text.ts, path.ts
//   form     3D shapes and what can be done to them  form.ts
//   cage     faces to pull, cut and smooth           cage.ts
//   sdf      organic shapes that melt together       sdf.ts
//   path     lines through space, and places         curve.ts
//   rig      bones, skins, reaching and walking      rig.ts
//   part, model, finish, repeat                      model.ts
//   inspect  what is wrong with a model              inspect.ts
//   toGLB, toSTL, to3MF, toOBJ, toPLY  as a file      glb.ts, files.ts
//
// Booleans, smoothing and distance fields run in a geometry kernel (manifold, WebAssembly). Worlds and models have it
// loaded; scripts and tests call `await ready()` once.
export { KilnError, ready } from './kernel';
export { normals } from './mesh';
export { fbm, noise, random } from './noise';
export { outline, Outline, type ExtrudeOptions, type Vec2, type Vec3 } from './outline';
export { typeface, type TextOptions, type Typeface } from './text';
export { form, Form } from './form';
export { cage, Cage, type BevelOptions, type Edges, type Face, type Pick as FacePick } from './cage';
export { curve3 as path, Curve, ring, rows, scatter, type ScatterOptions, type Stroke } from './curve';
export { fieldOf, type Shard } from './solid';
export { hold, reach, rig, Rig, skin, stride, type BoneSpec, type SkinOptions, type Stride } from './rig';
export { SURFACES, type SurfaceName, type SurfaceOptions } from '../world/surface';
export { Field, sdf } from './sdf';
export { asModel, defineModel, finish, Model, model, Part, part, Repeat, repeat, standardMaterial } from './model';
export type { Finish, ModelContext, Modelled, ModelFactory, PartOptions, Place } from './model';
export { inspect, type ModelReport, type PartReport } from './inspect';
export { toGLB } from './glb';
export { FILE_KINDS, to3MF, toFile, toOBJ, toPLY, toSTL, type FileKind, type FileOptions } from './files';
