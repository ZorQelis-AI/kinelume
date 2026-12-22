// What the film's worlds share: materials, daylight, light rays, and pictures of the clip.
import * as THREE from 'three';
import { standardMaterial, type Model } from 'kinelume/kiln';
import { shown, shownGLSL, studio, type WorldContext } from 'kinelume/world';
import { colours } from '../../../brand/mark';

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** 0 before `a`, 1 after `b`, eased in between. */
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Fast away, long settle. */
export const settle = (a: number, b: number, x: number) => 1 - (1 - clamp((x - a) / (b - a))) ** 4;

/** Thin glass: it shows what it reflects, most at its edges. */
export function pane(edge = 0.4): THREE.MeshPhysicalMaterial {
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#000000', roughness: 0.03, envMapIntensity: 0.9, ior: 1.5, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular = vec3(0.0);')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\ngl_FragColor = vec4(outgoingLight * 0.55, ${edge.toFixed(2)} * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5));`);
  };
  return glass;
}

/** Turns Kiln models into objects, with one shared material per finish. */
export function workshop(own: Record<string, THREE.Material> = {}) {
  const made = new Map<string, THREE.Material>(Object.entries({ glass: pane(), ...own }));
  return (model: Model) => {
    const object = model.toObject((look) => {
      const key = look.name ?? JSON.stringify(look);
      if (!made.has(key)) made.set(key, standardMaterial(look));
      return made.get(key)!;
    });
    object.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m?.transparent) o.castShadow = o.receiveShadow = false; });
    return object;
  };
}

/** A white studio: soft panels to reflect, a key light that follows the camera's subject, and a floor without an end. */
export async function daylight(ctx: WorldContext, floor: number, { ground = colours.porcelain as string, near = 24, far = 62 } = {}) {
  const { scene, root } = ctx;
  const paper = shown(ctx, ground);
  scene.background = paper;
  scene.fog = new THREE.Fog(paper, near, far);
  await ctx.environment(studio([
    { size: [16, 7], intensity: 3.2, position: [0, 13, 3] },
    { size: [5, 12], intensity: 2.6, position: [-14, 4, 8] },
    { size: [4, 12], intensity: 2.0, position: [14, 3, 6] },
    { size: [22, 1.2], intensity: 3.4, position: [0, 3.5, 15] },
  ], { ambient: '#a9a6a0', floor: '#d6d2ca' }), { intensity: 0.8 });
  const key = new THREE.DirectionalLight('#fff6ea', 2.5);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  Object.assign(key.shadow.camera, { left: -13, right: 13, top: 11, bottom: -11, near: 1, far: 60 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  ctx.soften(key, 0.9);
  root.add(key, key.target);
  // Only the shadow is drawn: the floor is the background's own colour, so the horizon cannot show.
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ color: '#2a2018', opacity: 0.3 }));
  shade.rotation.x = -Math.PI / 2;
  shade.position.y = floor;
  shade.receiveShadow = true;
  root.add(shade);
  return {
    /** Keeps the light and its shadow over the place that is looked at. */
    follow(x: number, z = 0) { key.target.position.set(x, -1, z); key.position.set(x - 7, 17, z + 12); key.target.updateMatrixWorld(); },
    key, shade,
  };
}

/** A shaft of light along +x from 0, soft at its edges, drawn over what is behind it. */
export function shaft(color: string, strength: number) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uFade: { value: new THREE.Vector2(0, 1) } },
    vertexShader: /* glsl */ `
      attribute float along; varying float vAlong; varying vec3 vN, vV;
      void main() { vAlong = along; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength; uniform vec2 uFade; varying float vAlong; varying vec3 vN, vV;
      void main() { float body = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(uColor, uStrength * body * mix(uFade.x, uFade.y, vAlong)); }`,
  });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  const SIDES = 48;
  /** Gives it its ends: from `x0` with radius `r0` to `x1` with radius `r1`. */
  const set = (x0: number, r0: number, x1: number, r1: number) => {
    mesh.visible = x1 > x0 + 1e-3;
    if (!mesh.visible) return;
    const position: number[] = [], normal: number[] = [], along: number[] = [], index: number[] = [];
    const slope = (r0 - r1) / (x1 - x0);
    for (let i = 0; i <= SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      position.push(x0, c * r0, s * r0, x1, c * r1, s * r1);
      normal.push(slope, c, s, slope, c, s);
      along.push(0, 1);
      if (i < SIDES) { const k = i * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    mesh.geometry.dispose();
    const g = mesh.geometry = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
    g.setIndex(index);
  };
  return { mesh, material, set };
}

/** Columns of each picture sheet that make.mjs writes: 49 frames of every thirtieth of a second, then ten of every fourth. */
const SHEET = { wide: 8, tall: 12, square: 8, evening: 8 } as const;
const FRAMES = 59;
const cellAt = (seconds: number) => { const f = seconds * 30; return clamp(f <= 48 ? f : 48 + (f - 48) / 4, 0, FRAMES - 1); };
export type Sheet = keyof typeof SHEET;
/** A frame of the rendered clip as a material: `at(seconds)` shows that moment, blended between the frames that are stored. */
export async function clip(ctx: WorldContext, sheet: Sheet, { repeat = 1 } = {}) {
  const map = await ctx.texture(`assets/${sheet}.jpg`);
  const columns = SHEET[sheet], rows = Math.ceil(FRAMES / columns);
  const material = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uGrid: { value: new THREE.Vector3(columns, rows, repeat) }, uAt: { value: new THREE.Vector4() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      ${shownGLSL}
      uniform sampler2D uMap; uniform vec3 uGrid; uniform vec4 uAt; varying vec2 vUv;
      vec3 cell(float n, vec2 uv) {
        vec2 at = vec2(mod(n, uGrid.x), floor(n / uGrid.x));
        // A hair inside the cell, so that filtering does not pick up its neighbour.
        vec2 inside = clamp(uv, 0.002, 0.998);
        return textureGrad(uMap, vec2((at.x + inside.x) / uGrid.x, 1.0 - (at.y + 1.0 - inside.y) / uGrid.y), dFdx(uv) / uGrid.xy, dFdy(uv) / uGrid.xy).rgb;
      }
      void main() {
        float x = vUv.x * uGrid.z, k = min(floor(x), uGrid.z - 1.0);
        float n = clamp(uAt.x + k * uAt.z, 0.0, ${FRAMES - 1}.0);
        vec2 uv = vec2(x - k, vUv.y);
        gl_FragColor = vec4(kShown(mix(cell(floor(n), uv), cell(min(floor(n) + 1.0, ${FRAMES - 1}.0), uv), uAt.y > 0.5 ? 0.0 : fract(n))), 1.0);
      }`,
  });
  return { material, at(seconds: number, perCell = 0) { material.uniforms.uAt!.value.set(cellAt(seconds), perCell ? 1 : 0, perCell, 0); } };
}
