// A model as a binary glTF (.glb): named nodes, one mesh per part, physically based materials with the extensions
// three.js, Blender and most engines read (emissive strength, transmission, IOR, clearcoat).
import * as THREE from 'three';
import { asModel, finishKey, Model, Part, type Child, type Finish, type Modelled } from './model';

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

  const view = (data: ArrayBufferView, target: number) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const pad = (4 - (length % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); length += pad; }
    json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, target });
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
    const attributes = {
      // glTF counts a picture's rows from the top.
      ...(uv ? { TEXCOORD_0: accessor(Float32Array.from(uv.array, (v, i) => (i % 2 ? 1 - v : v)), 'VEC2', uv.count, 5126, 34962) } : {}),
      POSITION: accessor(new Float32Array(position.array), 'VEC3', position.count, 5126, 34962, { min: box.min.toArray(), max: box.max.toArray() }),
      NORMAL: accessor(new Float32Array(normal.array), 'VEC3', normal.count, 5126, 34962),
    };
    const primitive: any = { attributes, material: material(part.finish) };
    if (g.index) primitive.indices = accessor(new Uint32Array(g.index.array), 'SCALAR', g.index.count, 5125, 34963);
    json.meshes.push({ primitives: [primitive] });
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
    if (child instanceof Model) n.children = [...child.children].map(([childName, c]) => node(childName, c));
    else if (child instanceof Part) n.mesh = mesh(child);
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
