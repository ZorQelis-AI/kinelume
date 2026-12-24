// A model as a file for other programs: STL and 3MF for printers and slicers, OBJ and PLY for everything else. GLB, which
// also carries skeletons, shapes and every material, is in glb.ts. Lengths are written as they are; `unit` says what they
// mean where a format can say it.
import * as THREE from 'three';
import { FILE_KINDS, type FileKind } from '../shared/filekinds';
import { toGLB } from './glb';
import { asModel, Part, Repeat, type Child, type Finish, type Modelled } from './model';
import { Held, Rig } from './rig';

export { FILE_KINDS, type FileKind };
export interface FileOptions {
  /** What one unit of the model is (3MF): default millimetres. */
  unit?: 'micron' | 'millimeter' | 'centimeter' | 'inch' | 'foot' | 'meter';
  /** Printers and CAD count z upwards, Kiln y: turned over for STL and 3MF unless this is `y`. */
  up?: 'y' | 'z';
}

interface Piece { name: string; finish: Finish; positions: Float32Array; normals: Float32Array; index: Uint32Array }
/** Every part where it stands, copies written out. */
function pieces(thing: Modelled, up: 'y' | 'z'): Piece[] {
  const out: Piece[] = [], turned = up === 'z' ? new THREE.Matrix4().makeRotationX(Math.PI / 2) : new THREE.Matrix4();
  const visit = (child: Child, name: string, at: THREE.Matrix4) => {
    if (child instanceof Rig) return;
    if (child instanceof Held) return visit(child.child, name, at);
    if (child instanceof Repeat) return child.places.forEach((p, i) => visit(child.child, `${name}.${i + 1}`, at.clone().multiply(p)));
    if (!(child instanceof Part)) return child.children.forEach((c, n) => visit(c, name ? `${name}/${n}` : n, at.clone().multiply(child.matrix)));
    const g = child.geometry().clone().applyMatrix4(at), index = new Uint32Array(g.index!.array);
    if (at.determinant() < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
    out.push({ name: name || 'part', finish: child.finish, positions: g.getAttribute('position').array as Float32Array, normals: g.getAttribute('normal').array as Float32Array, index });
  };
  visit(asModel(thing), '', turned);
  return out;
}

const number = (v: number) => String(Math.abs(v) < 1e-9 ? 0 : Number(v.toPrecision(7)));
const safe = (name: string) => name.replace(/[^\w./-]+/g, '_');
const bytes = (text: string) => new TextEncoder().encode(text);

/** Binary STL: triangles and nothing else. */
export function toSTL(thing: Modelled, { up = 'z' }: FileOptions = {}): Uint8Array {
  const all = pieces(thing, up), count = all.reduce((n, p) => n + p.index.length / 3, 0), out = new Uint8Array(84 + 50 * count), view = new DataView(out.buffer);
  out.set(bytes('KineLume Kiln'));
  view.setUint32(80, count, true);
  let at = 84;
  for (const { positions: p, index } of all) for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
    const u = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!], v = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], l = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) view.setFloat32(at + k * 4, n[k]! / l, true);
    for (const [j, corner] of [a, b, c].entries()) for (let k = 0; k < 3; k++) view.setFloat32(at + 12 + j * 12 + k * 4, p[corner + k]!, true);
    at += 50;
  }
  return out;
}

/** Wavefront OBJ, with its materials beside it as `mtl` (write that as the file the first line names). */
export function toOBJ(thing: Modelled, { up = 'y', materials = 'model.mtl' }: FileOptions & { materials?: string } = {}): { obj: Uint8Array; mtl: Uint8Array } {
  const obj = [`mtllib ${materials}`], mtl: string[] = [], looks = new Map<string, string>();
  let from = 1;
  for (const { name, finish, positions: p, normals: n, index } of pieces(thing, up)) {
    const key = JSON.stringify([finish.name, finish.color, finish.metal, finish.rough, finish.opacity, finish.glow]);
    if (!looks.has(key)) {
      // Other programs know a material by its name alone: another look under the same name gets a number.
      const wanted = safe(finish.name ?? `finish_${looks.size + 1}`), taken = new Set(looks.values());
      let called = wanted;
      for (let n = 2; taken.has(called); n++) called = `${wanted}_${n}`;
      const rgb = (hex: string) => new THREE.Color(hex).toArray().map(number).join(' ');
      looks.set(key, called);
      mtl.push(`newmtl ${called}`, `Kd ${rgb(finish.color)}`, `Pr ${number(finish.rough)}`, `Pm ${number(finish.metal)}`, `d ${number(finish.opacity ?? 1)}`, ...(finish.glow ? [`Ke ${rgb(finish.glow)}`] : []));
    }
    obj.push(`o ${safe(name)}`, `usemtl ${looks.get(key)}`);
    for (let i = 0; i < p.length; i += 3) obj.push(`v ${number(p[i]!)} ${number(p[i + 1]!)} ${number(p[i + 2]!)}`);
    for (let i = 0; i < n.length; i += 3) obj.push(`vn ${number(n[i]!)} ${number(n[i + 1]!)} ${number(n[i + 2]!)}`);
    for (let i = 0; i < index.length; i += 3) obj.push(`f ${[0, 1, 2].map((k) => { const v = index[i + k]! + from; return `${v}//${v}`; }).join(' ')}`);
    from += p.length / 3;
  }
  return { obj: bytes(`${obj.join('\n')}\n`), mtl: bytes(`${mtl.join('\n')}\n`) };
}

/** Binary PLY with the colour of every part at its corners. */
export function toPLY(thing: Modelled, { up = 'y' }: FileOptions = {}): Uint8Array {
  const all = pieces(thing, up), vertices = all.reduce((n, p) => n + p.positions.length / 3, 0), faces = all.reduce((n, p) => n + p.index.length / 3, 0);
  const head = bytes(`ply\nformat binary_little_endian 1.0\ncomment KineLume Kiln\nelement vertex ${vertices}\n${['x', 'y', 'z', 'nx', 'ny', 'nz'].map((v) => `property float ${v}\n`).join('')}${['red', 'green', 'blue'].map((v) => `property uchar ${v}\n`).join('')}element face ${faces}\nproperty list uchar int vertex_indices\nend_header\n`);
  const out = new Uint8Array(head.length + vertices * 27 + faces * 13), view = new DataView(out.buffer);
  out.set(head);
  let at = head.length;
  for (const { finish, positions: p, normals: n } of all) {
    const hex = new THREE.Color(finish.color).getHex();
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) { view.setFloat32(at + k * 4, p[i + k]!, true); view.setFloat32(at + 12 + k * 4, n[i + k]!, true); }
      out.set([hex >> 16, (hex >> 8) & 255, hex & 255], at + 24);
      at += 27;
    }
  }
  let from = 0;
  for (const { positions, index } of all) {
    for (let i = 0; i < index.length; i += 3) { out[at] = 3; for (let k = 0; k < 3; k++) view.setInt32(at + 1 + k * 4, index[i + k]! + from, true); at += 13; }
    from += positions.length / 3;
  }
  return out;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
/** A zip archive of files that are stored as they are; always the same bytes for the same files. */
function zip(files: [name: string, data: Uint8Array][]): Uint8Array {
  const parts: Uint8Array[] = [], index: Uint8Array[] = [];
  let at = 0;
  for (const [name, data] of files) {
    const called = bytes(name);
    let crc = 0xffffffff;
    for (const b of data) crc = CRC[(crc ^ b) & 255]! ^ (crc >>> 8);
    crc = (crc ^ 0xffffffff) >>> 0;
    const entry = (signature: number, more: number) => {
      const h = new Uint8Array(more + called.length), v = new DataView(h.buffer), o = more === 46 ? 2 : 0;
      v.setUint32(0, signature, true); if (o) v.setUint16(4, 20, true); v.setUint16(4 + o, 20, true); v.setUint32(10 + o, 0x5a210000, true);
      v.setUint32(14 + o, crc, true); v.setUint32(18 + o, data.length, true); v.setUint32(22 + o, data.length, true); v.setUint16(26 + o, called.length, true);
      if (o) v.setUint32(42, at, true);
      h.set(called, more);
      return h;
    };
    index.push(entry(0x02014b50, 46));
    const head = entry(0x04034b50, 30);
    parts.push(head, data);
    at += head.length + data.length;
  }
  const size = index.reduce((n, e) => n + e.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
  const out = new Uint8Array(at + size + 22);
  let to = 0;
  for (const part of [...parts, ...index, end]) { out.set(part, to); to += part.length; }
  return out;
}

/** 3MF, what slicers prefer: closed bodies with names, colours and a unit. */
export function to3MF(thing: Modelled, { unit = 'millimeter', up = 'z' }: FileOptions = {}): Uint8Array {
  const all = pieces(thing, up), xml = (text: string) => text.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`), colours = [...new Set(all.map((p) => p.finish.color))];
  const body = all.map(({ name, finish, positions, index }, i) => {
    // Corners that differ only in how they are shaded are one point here, or the body would not be closed.
    const points = new Map<string, number>(), at = new Uint32Array(positions.length / 3), vertices: string[] = [];
    for (let v = 0; v < at.length; v++) {
      const [x, y, z] = [0, 1, 2].map((k) => number(positions[v * 3 + k]!)), key = `x="${x}" y="${y}" z="${z}"`;
      let known = points.get(key);
      if (known === undefined) { points.set(key, (known = vertices.length)); vertices.push(`<vertex ${key}/>`); }
      at[v] = known;
    }
    const triangles: string[] = [];
    for (let t = 0; t < index.length; t += 3) { const [a, b, c] = [at[index[t]!]!, at[index[t + 1]!]!, at[index[t + 2]!]!]; if (a !== b && b !== c && c !== a) triangles.push(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`); }
    return `<object id="${i + 2}" type="model" name="${xml(name)}" pid="1" pindex="${colours.indexOf(finish.color)}"><mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh></object>`;
  });
  const hex = (c: string) => `#${new THREE.Color(c).getHexString().toUpperCase()}`;
  return zip([
    ['[Content_Types].xml', bytes('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>')],
    ['_rels/.rels', bytes('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')],
    ['3D/3dmodel.model', bytes(`<?xml version="1.0" encoding="UTF-8"?><model unit="${unit}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">KineLume Kiln</metadata><resources><basematerials id="1">${colours.map((c) => `<base name="${xml(c)}" displaycolor="${hex(c)}"/>`).join('')}</basematerials>${body.join('')}</resources><build>${all.map((_, i) => `<item objectid="${i + 2}"/>`).join('')}</build></model>`)],
  ]);
}

/** A model as a file of a kind. OBJ comes without its materials here; `toOBJ` gives both. */
export function toFile(thing: Modelled, kind: FileKind, options: FileOptions = {}): Uint8Array {
  switch (kind) {
    case 'glb': return toGLB(thing);
    case 'stl': return toSTL(thing, options);
    case 'obj': return toOBJ(thing, options).obj;
    case 'ply': return toPLY(thing, options);
    case '3mf': return to3MF(thing, options);
  }
}
