// Reads PLY, the format of 3D scanners: text or binary, with normals, colours and texture coordinates. Faces may have any
// number of corners (the reader that comes with three.js leaves out those with more than four).
import * as THREE from 'three';

const SIZE: Record<string, number> = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
interface Property { name: string; type: string; count?: string }

/** Where a property of a vertex goes, and what it is divided by when it is a whole number. */
const KNOWN: Record<string, [attribute: string, whole: number]> = {
  x: ['position', 1], y: ['position', 1], z: ['position', 1], nx: ['normal', 1], ny: ['normal', 1], nz: ['normal', 1],
  red: ['color', 255], green: ['color', 255], blue: ['color', 255], r: ['color', 255], g: ['color', 255], b: ['color', 255],
  s: ['uv', 1], t: ['uv', 1], u: ['uv', 1], v: ['uv', 1], texture_u: ['uv', 1], texture_v: ['uv', 1],
};

export function parsePly(buffer: ArrayBuffer): THREE.BufferGeometry {
  const bytes = new Uint8Array(buffer), head = new TextDecoder('latin1').decode(bytes.subarray(0, 65536)), end = /end_header\r?\n/.exec(head);
  if (!head.startsWith('ply') || !end) throw new Error('it is not a PLY file');
  const elements: { name: string; count: number; properties: Property[] }[] = [];
  let format = 'ascii';
  for (const line of head.slice(0, end.index).split(/\r?\n/)) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'format') format = w[1]!;
    else if (w[0] === 'element') elements.push({ name: w[1]!, count: Number(w[2]), properties: [] });
    else if (w[0] === 'property') elements[elements.length - 1]!.properties.push(w[1] === 'list' ? { name: w[4]!, type: w[3]!, count: w[2]! } : { name: w[2]!, type: w[1]! });
  }

  let next: (type: string) => number;
  if (format === 'ascii') {
    const words = new TextDecoder().decode(bytes.subarray(end.index + end[0].length)).trim().split(/\s+/);
    let k = 0;
    next = () => Number(words[k++]);
  } else {
    const data = new DataView(buffer), small = format === 'binary_little_endian';
    let at = end.index + end[0].length;
    next = (type) => {
      const from = at;
      at += SIZE[type] ?? 4;
      switch (type) {
        case 'char': case 'int8': return data.getInt8(from);
        case 'uchar': case 'uint8': return data.getUint8(from);
        case 'short': case 'int16': return data.getInt16(from, small);
        case 'ushort': case 'uint16': return data.getUint16(from, small);
        case 'int': case 'int32': return data.getInt32(from, small);
        case 'uint': case 'uint32': return data.getUint32(from, small);
        case 'double': case 'float64': return data.getFloat64(from, small);
        default: return data.getFloat32(from, small);
      }
    };
  }

  const found: Record<string, number[]> = {}, index: number[] = [];
  for (const { name, count, properties } of elements) {
    for (let i = 0; i < count; i++) for (const p of properties) {
      if (p.count) {
        const corners = Array.from({ length: next(p.count) }, () => next(p.type));
        // A fan from the first corner.
        if (name === 'face' && /^vertex_ind/.test(p.name)) for (let k = 2; k < corners.length; k++) index.push(corners[0]!, corners[k - 1]!, corners[k]!);
      } else {
        const value = next(p.type), use = name === 'vertex' ? KNOWN[p.name] : undefined;
        if (use) (found[use[0]] ??= []).push(/float|double/.test(p.type) ? value : value / use[1]);
      }
    }
  }
  if (!found.position?.length || !index.length) throw new Error('it has no surface (a cloud of points cannot be lit)');

  const geometry = new THREE.BufferGeometry();
  if (found.color) {
    // Colours are written as they look on a screen; light is worked out from linear ones.
    const c = new THREE.Color();
    for (let i = 0; i < found.color.length; i += 3) c.setRGB(found.color[i]!, found.color[i + 1]!, found.color[i + 2]!, THREE.SRGBColorSpace).toArray(found.color, i);
  }
  for (const [name, values] of Object.entries(found)) geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, name === 'uv' ? 2 : 3));
  geometry.setIndex(index);
  return geometry;
}
