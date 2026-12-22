// 3D files from other programs: glTF (also packed with Draco, meshopt or KTX2), FBX, OBJ, STL, PLY and USDZ.
import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { USDLoader } from 'three/examples/jsm/loaders/USDLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { parsePly } from './ply';

export interface Imported { scene: THREE.Group; animations: THREE.AnimationClip[] }

const LIBS = '/npm/three/examples/jsm/libs/';
let gltf: GLTFLoader | null = null;
/** One loader for all: its helpers start threads of their own. */
export function gltfLoader(renderer: THREE.WebGLRenderer): GLTFLoader {
  return (gltf ??= new GLTFLoader()
    .setDRACOLoader(new DRACOLoader().setDecoderPath(`${LIBS}draco/gltf/`))
    .setKTX2Loader(new KTX2Loader().setTranscoderPath(`${LIBS}basis/`).detectSupport(renderer))
    .setMeshoptDecoder(MeshoptDecoder));
}

/** Older formats describe a surface by its highlight; here everything is lit the physical way. */
function physical(material: THREE.Material): THREE.Material {
  const old = material as THREE.MeshPhongMaterial;
  if (!(old as unknown as { isMeshPhongMaterial?: boolean }).isMeshPhongMaterial && !(old as unknown as { isMeshLambertMaterial?: boolean }).isMeshLambertMaterial) return material;
  const made = new THREE.MeshStandardMaterial({
    name: old.name, color: old.color, map: old.map, normalMap: old.normalMap, bumpMap: old.bumpMap, bumpScale: old.bumpScale, aoMap: old.aoMap, alphaMap: old.alphaMap,
    emissive: old.emissive, emissiveMap: old.emissiveMap, emissiveIntensity: old.emissiveIntensity, opacity: old.opacity, transparent: old.transparent, side: old.side, alphaTest: old.alphaTest, vertexColors: old.vertexColors,
    roughness: Math.sqrt(2 / ((old.shininess ?? 30) + 2)) ** 0.5, metalness: 0,
  });
  return made;
}

export const MODEL_FILES = /\.(glb|gltf|fbx|obj|stl|ply|usdz?|usdc|usda)$/i;

export async function importModel(url: string, name: string, renderer: THREE.WebGLRenderer): Promise<Imported> {
  const kind = /\.(\w+)$/.exec(name.replace(/[?#].*$/, ''))?.[1]?.toLowerCase();
  const alone = (geometry: THREE.BufferGeometry): Imported => {
    // Without normals of its own a surface is shown as it was built: flat faces, sharp edges.
    if (!geometry.getAttribute('normal')) { if (geometry.index) geometry = geometry.toNonIndexed(); geometry.computeVertexNormals(); }
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: 'surface', color: '#a4a7ad', roughness: 0.55, vertexColors: !!geometry.getAttribute('color') }));
    // What scanners, printers and CAD programs write has z pointing up.
    mesh.rotation.x = -Math.PI / 2;
    return { scene: new THREE.Group().add(mesh), animations: [] };
  };
  const load = async (): Promise<Imported> => {
    switch (kind) {
      case 'glb': case 'gltf': { const made = await gltfLoader(renderer).loadAsync(url); return { scene: made.scene, animations: made.animations }; }
      case 'fbx': { const made = await new FBXLoader().loadAsync(url); return { scene: made, animations: made.animations }; }
      case 'obj': {
        const text = await (await fetch(url)).text(), library = /^mtllib\s+(.+?)\s*$/m.exec(text)?.[1], loader = new OBJLoader(), folder = url.slice(0, url.lastIndexOf('/') + 1);
        if (library) { const materials = await new MTLLoader().setPath(folder).setResourcePath(folder).loadAsync(encodeURIComponent(library)).catch(() => null); if (materials) { materials.preload(); loader.setMaterials(materials); } }
        return { scene: loader.parse(text), animations: [] };
      }
      case 'stl': return alone(await new STLLoader().loadAsync(url));
      case 'ply': return alone(parsePly(await (await fetch(url)).arrayBuffer()));
      case 'usdz': case 'usd': case 'usda': case 'usdc': { const made = await new USDLoader().loadAsync(url) as THREE.Group; return { scene: made, animations: made.animations ?? [] }; }
      default: throw new Error('it is not a kind of 3D file KineLume reads (glb, gltf, fbx, obj, stl, ply, usdz)');
    }
  };
  const made = await load().catch((error: Error) => { throw new Error(`The 3D model ${name} cannot be used: ${String(error?.message ?? error).slice(0, 240)}`); });
  // Pictures that belong to it may still be on their way; the first frame must have them.
  const pictures = new Set<Promise<unknown>>();
  made.scene.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if ((child as THREE.Light).isLight || (child as THREE.Camera).isCamera) { child.visible = false; return; }
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(physical) : physical(mesh.material);
    for (const material of [mesh.material].flat()) for (const value of Object.values(material)) {
      const image = value instanceof THREE.Texture ? value.image as HTMLImageElement | undefined : undefined;
      if (image instanceof HTMLImageElement && !image.complete) pictures.add(new Promise((done) => { image.addEventListener('load', done, { once: true }); image.addEventListener('error', done, { once: true }); }));
    }
  });
  await Promise.all(pictures);
  return made;
}

/** A panorama to light a scene by: .hdr, .exr, or an ordinary picture twice as wide as high. */
export async function panorama(url: string, name: string): Promise<THREE.Texture> {
  const loader = /\.hdr($|\?)/i.test(name) ? new HDRLoader() : /\.exr($|\?)/i.test(name) ? new EXRLoader() : new THREE.TextureLoader();
  const texture = await (loader as THREE.Loader<THREE.Texture>).loadAsync(url).catch((error: Error) => { throw new Error(`The panorama ${name} cannot be used: ${String(error?.message ?? 'it did not load').slice(0, 200)}`); });
  if (loader instanceof THREE.TextureLoader) texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

/** A colour look: the table of a .cube file, as a texture the last pass reads. */
export async function colourLook(url: string, name: string): Promise<THREE.Data3DTexture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The look ${name} did not load (${response.status}).`);
  const text = await response.text(), size = Number(/^\s*LUT_3D_SIZE\s+(\d+)/m.exec(text)?.[1]);
  if (!(size >= 2 && size <= 129)) throw new Error(`The look ${name} is not a 3D .cube file (LUT_3D_SIZE is missing).`);
  const rows = text.split(/\r?\n/).filter((line) => /^\s*[-+.\d]/.test(line));
  if (rows.length < size ** 3) throw new Error(`The look ${name} is cut short: ${rows.length} of ${size ** 3} colours.`);
  const [low, high] = ['MIN', 'MAX'].map((k, i) => (new RegExp(`^\\s*DOMAIN_${k}\\s+(.+)$`, 'm').exec(text)?.[1]?.trim().split(/\s+/).map(Number) ?? [i, i, i]));
  if (low!.some((v) => v !== 0) || high!.some((v) => v !== 1)) throw new Error(`The look ${name} is made for camera footage (its domain is not 0 to 1). Use one for Rec.709 or sRGB pictures.`);
  const data = new Uint16Array(size ** 3 * 4), half = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < size ** 3; i++) { const [r, g, b] = rows[i]!.trim().split(/\s+/).map(Number) as [number, number, number]; data.set([half(r), half(g), half(b), half(1)], i * 4); }
  const texture = new THREE.Data3DTexture(data, size, size, size);
  Object.assign(texture, { format: THREE.RGBAFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true });
  return texture;
}
