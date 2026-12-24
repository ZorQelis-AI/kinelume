// A model as a binary glTF (.glb): named nodes, one mesh per part, physically based materials with the extensions
// three.js, Blender and most engines read (emissive strength, transmission, IOR, clearcoat), skeletons with skins, and the
// other shapes of a part (morph targets).
import * as THREE from 'three';
import { asModel, finishKey, Model, Part, type Child, type Finish, type Modelled } from './model';
import { Held, Rig } from './rig';

const linear = (hex: string) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** Pictures (`maps`) are left out: a browser cannot hand their files over again. */
export function toGLB(thing: Modelled): Uint8Array {
  const root = asModel(thing);
  const json: any = { asset: { version: '2.0', generator: 'KineLume Kiln' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
  const chunks: Uint8Array[] = [];
  let length = 0;
  const used = new Set<string>();
  const materials = new Map<string, number>();

  const view = (data: ArrayBufferView, target?: number) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const pad = (4 - (length % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); length += pad; }
    json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    chunks.push(bytes);
    length += bytes.byteLength;
    return json.bufferViews.length - 1;
  };
  const material = (look: Finish) => {
    const key = finishKey(look);
    if (materials.has(key)) return materials.get(key)!;
    const extensions: Record<string, object> = {};
    const m: any = {
      ...(look.name ? { name: look.name } : {}),
      pbrMetallicRoughness: { baseColorFactor: [...linear(look.color), look.opacity ?? 1], metallicFactor: look.metal, roughnessFactor: look.rough },
    };
    if (look.glow) {
      m.emissiveFactor = linear(look.glow);
      if ((look.strength ?? 1) !== 1) extensions.KHR_materials_emissive_strength = { emissiveStrength: look.strength ?? 1 };
    }
    if (look.glass) extensions.KHR_materials_transmission = { transmissionFactor: look.glass };
    if (look.ior) extensions.KHR_materials_ior = { ior: look.ior };
    if (look.coat) extensions.KHR_materials_clearcoat = { clearcoatFactor: look.coat, clearcoatRoughnessFactor: 0.1 };
    if ((look.opacity ?? 1) < 1) m.alphaMode = 'BLEND';
    if (look.double) m.doubleSided = true;
    if (Object.keys(extensions).length) { m.extensions = extensions; for (const k of Object.keys(extensions)) used.add(k); }
    json.materials.push(m);
    materials.set(key, json.materials.length - 1);
    return json.materials.length - 1;
  };
  const meshes = new Map<Part, number>();
  /** The skeletons of the model being written: where its bones are among the nodes, and the skin that uses them. */
  const skeletons = new Map<Rig, { bones: number[]; skin?: number }>();
  const skinOf = (bones: Rig) => {
    const at = skeletons.get(bones)!;
    if (at.skin === undefined) {
      // At rest no bone is turned: the way back to a bone is only the way back to its place.
      const back = new Float32Array(bones.bones.flatMap(({ at: [x, y, z] }) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1]));
      json.accessors.push({ bufferView: view(back), componentType: 5126, count: bones.bones.length, type: 'MAT4' });
      (json.skins ??= []).push({ joints: at.bones, inverseBindMatrices: json.accessors.length - 1 });
      at.skin = json.skins.length - 1;
    }
    return at.skin!;
  };
  const mesh = (part: Part): number => {
    const known = meshes.get(part);
    if (known !== undefined) return known;
    const g = part.geometry();
    const position = g.getAttribute('position') as THREE.BufferAttribute;
    const normal = g.getAttribute('normal') as THREE.BufferAttribute;
    g.computeBoundingBox();
    const box = g.boundingBox!;
    const accessor = (data: ArrayBufferView, type: string, count: number, componentType: number, target: number, extra = {}) => {
      json.accessors.push({ bufferView: view(data, target), componentType, count, type, ...extra });
      return json.accessors.length - 1;
    };
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const joints = g.getAttribute('skinIndex') as THREE.BufferAttribute | undefined, weights = g.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
    const attributes = {
      ...(joints && weights ? { JOINTS_0: accessor(new Uint16Array(joints.array), 'VEC4', joints.count, 5123, 34962), WEIGHTS_0: accessor(new Float32Array(weights.array), 'VEC4', weights.count, 5126, 34962) } : {}),
      // glTF counts a picture's rows from the top.
      ...(uv ? { TEXCOORD_0: accessor(Float32Array.from(uv.array, (v, i) => (i % 2 ? 1 - v : v)), 'VEC2', uv.count, 5126, 34962) } : {}),
      POSITION: accessor(new Float32Array(position.array), 'VEC3', position.count, 5126, 34962, { min: box.min.toArray(), max: box.max.toArray() }),
      NORMAL: accessor(new Float32Array(normal.array), 'VEC3', normal.count, 5126, 34962),
    };
    const primitive: any = { attributes, material: material(part.finish) };
    if (g.index) primitive.indices = accessor(new Uint32Array(g.index.array), 'SCALAR', g.index.count, 5125, 34963);
    const shapes = Object.keys(part.morphs), { position: moved = [], normal: turned = [] } = g.morphAttributes as { position?: THREE.BufferAttribute[]; normal?: THREE.BufferAttribute[] };
    if (shapes.length) primitive.targets = moved.map((m, i) => {
      const box3 = new THREE.Box3().setFromBufferAttribute(m);
      return { POSITION: accessor(new Float32Array(m.array), 'VEC3', m.count, 5126, 34962, { min: box3.min.toArray(), max: box3.max.toArray() }), ...(turned[i] ? { NORMAL: accessor(new Float32Array(turned[i]!.array), 'VEC3', m.count, 5126, 34962) } : {}) };
    });
    json.meshes.push({ primitives: [primitive], ...(shapes.length ? { weights: shapes.map(() => 0), extras: { targetNames: shapes } } : {}) });
    meshes.set(part, json.meshes.length - 1);
    return json.meshes.length - 1;
  };
  const node = (name: string, child: Child, place?: THREE.Matrix4): number => {
    const n: any = { name };
    json.nodes.push(n);
    const index = json.nodes.length - 1;
    const own = child instanceof Model ? child.matrix : new THREE.Matrix4();
    const matrix = place ? place.clone().multiply(own) : own;
    if (!matrix.equals(new THREE.Matrix4())) n.matrix = matrix.toArray();
    if (child instanceof Model) {
      const inside: number[] = [];
      // Skeletons first: what follows them has to find them.
      const boned = (bones: Rig, called: string) => {
        if (skeletons.has(bones)) return skeletons.get(bones)!;
        const first = json.nodes.length + 1;
        json.nodes.push({ name: called, children: bones.bones.flatMap((b, i) => (b.parent < 0 ? [first + i] : [])) });
        inside.push(first - 1);
        bones.bones.forEach((b, i) => {
          const from = b.parent >= 0 ? bones.bones[b.parent]!.at : [0, 0, 0], on = bones.bones.flatMap((c, k) => (c.parent === i ? [first + k] : []));
          json.nodes.push({ name: b.name, translation: b.at.map((v, k) => v - from[k]!), ...(on.length ? { children: on } : {}) });
        });
        const made = { bones: bones.bones.map((_, i) => first + i) };
        skeletons.set(bones, made);
        return made as { bones: number[]; skin?: number };
      };
      for (const [childName, c] of child.children) if (c instanceof Rig) boned(c, childName);
      for (const [childName, c] of child.children) {
        if (c instanceof Rig) continue;
        if (c instanceof Part && c.skin) boned(c.skin.rig, 'rig');
        if (c instanceof Held) {
          const { rig: bones, bone } = c, i = bones.index(bone), [x, y, z] = bones.bones[i]!.at, on = json.nodes[boned(bones, 'rig').bones[i]!];
          (on.children ??= []).push(node(childName, c.child as Child, new THREE.Matrix4().makeTranslation(-x, -y, -z)));
        } else inside.push(node(childName, c));
      }
      n.children = inside;
    } else if (child instanceof Rig || child instanceof Held) { /* written with the model they are in */ }
    else if (child instanceof Part) { n.mesh = mesh(child); if (child.skin && skeletons.has(child.skin.rig)) n.skin = skinOf(child.skin.rig); }
    // Copies share one mesh; each has a node of its own, which every program can read.
    else n.children = child.places.map((m, i) => node(`${name}.${i + 1}`, child.child, m));
    return index;
  };
  json.scenes[0].nodes.push(node('model', root));
  if (used.size) json.extensionsUsed = [...used];
  json.buffers.push({ byteLength: length });

  const text = new TextEncoder().encode(JSON.stringify(json));
  const textPad = (4 - (text.byteLength % 4)) % 4;
  const binPad = (4 - (length % 4)) % 4;
  const total = 12 + 8 + text.byteLength + textPad + 8 + length + binPad;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, text.byteLength + textPad, true);
  dv.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(text, 20);
  out.fill(0x20, 20 + text.byteLength, 20 + text.byteLength + textPad);
  let at = 20 + text.byteLength + textPad;
  dv.setUint32(at, length + binPad, true);
  dv.setUint32(at + 4, 0x004e4942, true); // "BIN"
  at += 8;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.byteLength; }
  return out;
}
