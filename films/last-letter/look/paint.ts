// The painter's box: materials that take light in two soft tones with a brushed edge between them, and the air in front of
// everything, which carries the haze and the colour of the hour. The ink line and the brush strokes are KineLume's own
// (`look.ink`, `look.paint`); what is here gives them something to work on.
import * as THREE from 'three';
import { noise, type Finish } from 'kinelume/kiln';
import type { WorldContext } from 'kinelume/world';

type Triple = [number, number, number];
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** An hour of the day, as a painter would mix it. */
export interface Hour {
  /** Where the sun stands (from the scene), and its light. */
  sun: Triple; light: string; power: number;
  /** Light from the sky and from the ground, and how much of both. */
  sky: string; ground: string; fill: number;
  /** The haze, its colour towards the sun, how thick it is, and the height at which it thins out. */
  haze: string; glare: string; thick: number; deep: number;
  /** The sky: overhead, at the horizon, and the clouds. */
  top: string; low: string; cloud: string; clouds: number;
  /** The line of light on edges that face away from us. */
  rim: number;
}

export const HOURS = {
  morning: { sun: [0.78, 0.4, 0.34], light: '#ffdca0', power: 3.7, sky: '#b9cdc2', ground: '#8c8358', fill: 1.3, haze: '#d6d5b2', glare: '#fbe8b4', thick: 0.02, deep: 7, top: '#8db3b0', low: '#eee1b6', cloud: '#f4ecd4', clouds: 0.75, rim: 0.7 },
  noon: { sun: [-0.42, 0.72, 0.42], light: '#ffeabf', power: 3.4, sky: '#b7cbc4', ground: '#84835a', fill: 1.25, haze: '#d2d8b8', glare: '#f4e8c0', thick: 0.014, deep: 8, top: '#86adb0', low: '#e6e4c0', cloud: '#f6f0de', clouds: 0.8, rim: 0.35 },
  autumn: { sun: [-0.55, 0.46, 0.35], light: '#ffd08a', power: 3.5, sky: '#c4c0a0', ground: '#8a6b3c', fill: 1.15, haze: '#dccfa0', glare: '#f6dfa6', thick: 0.02, deep: 7, top: '#9fb0a0', low: '#ecdcae', cloud: '#f6e8c8', clouds: 0.7, rim: 0.4 },
  winter: { sun: [-0.5, 0.5, 0.3], light: '#e6e8ee', power: 2.1, sky: '#aebfce', ground: '#a9b4c0', fill: 1.55, haze: '#ccd5da', glare: '#e6e4dc', thick: 0.034, deep: 9, top: '#9fb1be', low: '#d5dcdf', cloud: '#e8ebea', clouds: 0.95, rim: 0.3 },
  thaw: { sun: [-0.45, 0.55, 0.4], light: '#ffeebc', power: 3.5, sky: '#b4cdca', ground: '#7f8a5c', fill: 1.3, haze: '#d6dfc2', glare: '#f8ecc0', thick: 0.018, deep: 7, top: '#8db4bb', low: '#e6e8c8', cloud: '#f8f4e4', clouds: 0.8, rim: 0.4 },
  gold: { sun: [-0.78, 0.2, 0.2], light: '#ffb45e', power: 4.2, sky: '#b9ae9c', ground: '#8a6844', fill: 1.2, haze: '#e6c08e', glare: '#ffd694', thick: 0.02, deep: 6, top: '#86a0a8', low: '#f6cf96', cloud: '#f8d8a8', clouds: 0.8, rim: 0.7 },
  dusk: { sun: [-0.7, 0.34, 0.3], light: '#a3bbe0', power: 0.95, sky: '#6f8cb4', ground: '#454f60', fill: 1.25, haze: '#506a83', glare: '#8a8a90', thick: 0.022, deep: 6, top: '#2f4a68', low: '#a39a93', cloud: '#7a88a0', clouds: 0.8, rim: 0.3 },
} satisfies Record<string, Hour>;

const c = new THREE.Color(), d = new THREE.Color();
const blend = (a: string, b: string, t: number, into: THREE.Color) => into.copy(c.set(a)).lerp(d.set(b), t);

/**
 * Noise as a small block of numbers that repeats every 16 units. Every material here asks for a lot of it, and reading it
 * is far quicker than working it out: for the picture, and above all for the driver that has to translate the shaders.
 */
const noiseGLSL = /* glsl */ `
uniform mediump sampler3D uNoise;
float kHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float kNoise(vec3 p) { return texture(uNoise, p * 0.0625).r; }
float kFbm(vec3 p) { return kNoise(p) * 0.54 + kNoise(p * 2.03 + 17.3) * 0.29 + kNoise(p * 4.1 + 5.7) * 0.17; }`;
const PERIOD = 16, SIZE = 64;
function noiseBlock() {
  const data = new Uint16Array(SIZE ** 3), at = (i: number) => (i / SIZE) * PERIOD;
  // Fading each axis into a copy of itself one period earlier makes the ends meet.
  const fade = (i: number) => smooth(0.75, 1, i / SIZE);
  for (let z = 0; z < SIZE; z++) for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const X = at(x), Y = at(y), Z = at(z), fx = fade(x), fy = fade(y), fz = fade(z);
    let v = 0, w = 0;
    for (const [dx, kx] of [[0, 1 - fx], [PERIOD, fx]] as const) if (kx > 0) for (const [dy, ky] of [[0, 1 - fy], [PERIOD, fy]] as const) if (ky > 0) for (const [dz, kz] of [[0, 1 - fz], [PERIOD, fz]] as const) if (kz > 0) { const k = kx * ky * kz; v += (noise(X - dx + 40.5, Y - dy + 40.5, Z - dz + 40.5) - 0.5) * k; w += k * k; }
    data[(z * SIZE + y) * SIZE + x] = THREE.DataUtils.toHalfFloat(0.5 + v / Math.sqrt(w));
  }
  const t = new THREE.Data3DTexture(data, SIZE, SIZE, SIZE);
  Object.assign(t, { format: THREE.RedFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping, needsUpdate: true });
  return t;
}

/** GLSL for the air between the eye and a thing. */
const airGLSL = /* glsl */ `
// The camera's tone curve takes the grey out of dark colours, which makes them glow. A painter's shadows are muted: it is put
// back here (the first part of kShown in kinelume/world).
vec3 lift(vec3 c) { float low = max(0.0, min(c.r, min(c.g, c.b))); return c + (low < 0.04 ? sqrt(low / 6.25) - low : 0.04); }
uniform vec3 uSun, uHaze, uGlare; uniform vec2 uAir;
vec3 airTint(vec3 dir) { float s = max(dot(dir, uSun), 0.0); return mix(uHaze, uGlare, clamp(pow(s, 9.0) * 0.8 + pow(s, 2.5) * 0.4, 0.0, 1.0)); }
vec3 air(vec3 c, vec3 at) {
  vec3 r = at - cameraPosition; float far = length(r), k = r.y / uAir.y;
  float path = far * exp(-max(cameraPosition.y, 0.0) / uAir.y) * (abs(k) > 0.01 ? (1.0 - exp(-clamp(k, -4.0, 30.0))) / clamp(k, -4.0, 30.0) : 1.0);
  return lift(mix(c, airTint(r / far), 1.0 - exp(-pow(uAir.x * path, 1.25))));
}`;

/**
 * The seasons, for the walk through the year: each arrives as a ragged front that sweeps over the land. `x` summer,
 * `y` autumn, `z` winter, `w` the thaw; they add up to 1.
 */
const seasonGLSL = /* glsl */ `
uniform vec3 uFronts;
vec4 seasonAt(vec3 at) {
  float ragged = at.x + (kNoise(vec3(at.xz * 0.55, 4.0)) - 0.5) * 2.6 + (kNoise(vec3(at.xz * 2.3, 9.0)) - 0.5) * 0.7 - at.z * 0.12;
  vec3 s = smoothstep(uFronts - 0.55, uFronts + 0.55, vec3(ragged));
  return vec4(1.0 - s.x, s.x * (1.0 - s.y), s.y * (1.0 - s.z), s.z);
}`;
export const natureGLSL = `${noiseGLSL}\n${airGLSL}\n${seasonGLSL}`;

export interface PaintOptions {
  /** Size of the blotches (metres) and how far they stray from the colour. */
  patch?: number; stray?: number;
  /** Rust that has eaten through, 0 to 1, and its colour. */
  rust?: number; rustColor?: string;
  /** A painted highlight, 0 to 1. */
  shine?: number;
  /** Banded like polished metal. */
  metal?: boolean;
  double?: boolean;
  /** Lit the same from both sides: leaves, blades, petals. */
  thin?: boolean;
  map?: THREE.Texture;
  /** Planks or bark: darker lines along y this far apart (metres). */
  grain?: number;
  /** Catches snow where the seasons say so (default true). */
  snow?: boolean;
  glow?: string;
  /** More GLSL after the colour is known (`diffuseColor`, `vPaint` local place, `vWorld_`, `season`). */
  extra?: string;
  /** GLSL declarations for it. */
  declare?: string;
  uniforms?: Record<string, { value: unknown }>;
  /** GLSL that moves `transformed` in the vertex shader. */
  move?: string;
  key?: string;
}

export type Look = ReturnType<typeof createLook>;

export function createLook(ctx: WorldContext, { reach = 9, map = 2048 }: { reach?: number; map?: number } = {}) {
  const shared = {
    uTime: ctx.uniforms.uTime, uNoise: { value: noiseBlock() },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uHaze: { value: new THREE.Color() }, uGlare: { value: new THREE.Color() }, uAir: { value: new THREE.Vector2(0.02, 7) },
    uTop: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() }, uClouds: { value: 0.7 },
    uRim: { value: new THREE.Color() }, uFronts: { value: new THREE.Vector3(1e5, 1e5, 1e5) }, uWind: { value: 1 },
  };
  const sun = new THREE.DirectionalLight('#ffffff', 2), sky = new THREE.HemisphereLight('#ffffff', '#ffffff', 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(map, map);
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 70 });
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.025;
  ctx.soften(sun, 0.42);
  ctx.root.add(sun, sun.target, sky);

  /** Sets the hour, or something between two. `focus` is where the shadows are needed. */
  function hour(a: Hour, b: Hour = a, t = 0, focus: Triple = [0, 0, 0]) {
    const s = shared, n = (k: 'power' | 'fill' | 'thick' | 'deep' | 'clouds' | 'rim') => mix(a[k], b[k], t);
    s.uSun.value.set(mix(a.sun[0], b.sun[0], t), mix(a.sun[1], b.sun[1], t), mix(a.sun[2], b.sun[2], t)).normalize();
    blend(a.haze, b.haze, t, s.uHaze.value); blend(a.glare, b.glare, t, s.uGlare.value); s.uAir.value.set(n('thick'), n('deep'));
    blend(a.top, b.top, t, s.uTop.value); blend(a.low, b.low, t, s.uLow.value); blend(a.cloud, b.cloud, t, s.uCloud.value); s.uClouds.value = n('clouds');
    blend(a.light, b.light, t, sun.color); sun.intensity = n('power');
    s.uRim.value.copy(sun.color).multiplyScalar(n('rim') * Math.min(1, n('power') / 2));
    blend(a.sky, b.sky, t, sky.color); blend(a.ground, b.ground, t, sky.groundColor); sky.intensity = n('fill');
    sun.target.position.set(...focus);
    sun.position.set(...focus).addScaledVector(s.uSun.value, 32);
  }

  /** The seasons' fronts: where autumn, winter and the thaw begin, in x. */
  const fronts = (autumn: number, winter: number, thaw: number) => { shared.uFronts.value.set(autumn, winter, thaw); };

  function paint(color: THREE.ColorRepresentation, o: PaintOptions = {}): THREE.MeshToonMaterial {
    const m = new THREE.MeshToonMaterial({ color, side: o.double ? THREE.DoubleSide : THREE.FrontSide, map: o.map ?? null, ...(o.glow ? { emissive: new THREE.Color(o.glow) } : {}) });
    const own = {
      uPatch: { value: new THREE.Vector4(1 / (o.patch ?? 0.35), o.stray ?? 0.16, o.rust ?? 0, o.shine ?? 0) },
      uRust: { value: new THREE.Color(o.rustColor ?? '#94593a') }, uGrain: { value: o.grain ?? 0 }, ...o.uniforms,
    };
    const snowy = o.snow !== false;
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared, own);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vPaint, vWorld_; uniform float uTime, uWind; ${natureGLSL}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvPaint = position;\n${o.move ?? ''}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 place_ = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            place_ = instanceMatrix * place_; vPaint += instanceMatrix[3].xyz * 1.7;
          #endif
          vWorld_ = (modelMatrix * place_).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vPaint, vWorld_; uniform vec4 uPatch; uniform vec3 uRust, uRim; uniform float uGrain, uTime; ${natureGLSL} ${o.declare ?? ''}
          float kBrush = 0.0;`)
        .replace('#include <gradientmap_pars_fragment>', `
          // Two tones and a half: shade, light, and a little more where the light is full. The edge wanders like a brush.
          vec3 getGradientIrradiance(vec3 normal, vec3 lightDirection) {
            float f = dot(normal, lightDirection) + kBrush;
            return vec3(smoothstep(-0.08, 0.16, f) * 0.76 + smoothstep(0.4, 0.8, f) * 0.24);
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec4 season = seasonAt(vWorld_);
          float blotch = kFbm(vPaint * uPatch.x), fine = kNoise(vPaint * uPatch.x * vec3(6.0, 1.6, 6.0) + 5.0);
          kBrush = (blotch - 0.5) * 0.3 + (fine - 0.5) * 0.14;
          diffuseColor.rgb *= 1.0 + (blotch - 0.5) * uPatch.y * 3.2 + (fine - 0.5) * uPatch.y;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 0.99, 0.86), smoothstep(0.45, 0.7, blotch) * min(1.0, uPatch.y * 4.0));
          if (uGrain > 0.0) {
            float line = abs(fract(vPaint.x / uGrain + 0.5) - 0.5) * 2.0, board = kHash(vec3(floor(vPaint.x / uGrain + 0.5), 3.0, 1.0));
            diffuseColor.rgb *= (0.86 + 0.24 * board) * mix(0.62, 1.0, smoothstep(0.02, 0.09, line)) * (0.92 + 0.16 * kNoise(vec3(vPaint.x * 60.0, vPaint.y * 2.5, board * 9.0)));
          }
          float bare = 0.0, run = 0.0;
          if (uPatch.z > 0.0) {
            float eaten = kFbm(vPaint * uPatch.x * 0.8 + 11.0) + (kNoise(vPaint * uPatch.x * 7.0) - 0.5) * 0.2;
            float most = 0.76 - uPatch.z * 0.42; bare = smoothstep(most, most + 0.025, eaten); run = smoothstep(most - 0.09, most, eaten);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uRust * 2.4, run * 0.5);
            diffuseColor.rgb = mix(diffuseColor.rgb, uRust * (0.75 + 0.6 * fine), bare);
          }
          ${o.extra ?? ''}`)
        .replace('#include <normal_fragment_begin>', o.thin ? 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;' : '#include <normal_fragment_begin>')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 up_ = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          ${snowy ? 'float snow_ = season.z * smoothstep(0.35, 0.62, up_.y + (fine - 0.5) * 0.5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.95), snow_);' : ''}`)
        .replace('#include <opaque_fragment>', `
          vec3 look_ = normalize(vViewPosition), sun_ = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
          float edge_ = pow(1.0 - clamp(dot(normal, look_), 0.0, 1.0), 2.6);
          outgoingLight += uRim * diffuseColor.rgb * edge_ * smoothstep(-0.25, 0.7, dot(normal, sun_)) * 1.6;
          ${o.metal ? `
          float band_ = dot(reflect(-look_, normal), normalize(vec3(0.15, 1.0, 0.25))) + kBrush * 0.7;
          outgoingLight *= 0.72 + 0.55 * smoothstep(-0.1, 0.35, band_) + 0.7 * smoothstep(0.55, 0.72, band_) * smoothstep(1.02, 0.9, band_);` : ''}
          if (uPatch.w > 0.0) outgoingLight += (uRim + 0.12) * uPatch.w * smoothstep(0.72, 0.86, dot(normalize(look_ + normalize(vec3(-0.35, 0.8, 0.5))), normal) - 0.08 + kBrush * 0.5);
          #include <opaque_fragment>
          gl_FragColor.rgb = air(gl_FragColor.rgb, vWorld_);`);
    };
    m.customProgramCacheKey = () => `ll-${o.metal ? 1 : 0}${snowy ? 1 : 0}${o.thin ? 1 : 0}${o.key ?? ''}${(o.extra ?? '').length}${(o.move ?? '').length}`;
    return m;
  }

  /** Paint for a Kiln finish: metals get bands, the rest a wash. Finishes with the same name share one material. */
  const made = new Map<string, THREE.Material>();
  const finished = (more: Record<string, PaintOptions & { color?: string }> = {}, base: PaintOptions = {}) => (look: Finish): THREE.Material => {
    const name = look.name ?? look.color, key = `${name}/${JSON.stringify(more[name] ?? {}, (k, v) => (k === 'uniforms' || k === 'map' ? undefined : v))}/${JSON.stringify(base)}`;
    let m = made.get(key);
    if (!m) made.set(key, (m = paint(more[name]?.color ?? look.color, { metal: look.metal > 0.5, double: look.double, ...base, ...more[name] })));
    return m;
  };

  /** The painted sky. */
  function dome(): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(125, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: shared,
      vertexShader: 'varying vec3 vDir; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vDir = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir; uniform vec3 uTop, uLow, uCloud; uniform float uClouds, uTime; ${natureGLSL}
        void main() {
          vec3 dir = normalize(vDir); float h = max(dir.y, 0.0), s = max(dot(dir, uSun), 0.0);
          vec3 c = mix(uLow, uTop, smoothstep(0.0, 0.62, h));
          vec2 p = dir.xz / (dir.y + 0.22);
          float big = kFbm(vec3(p * vec2(0.75, 1.3) + uTime * 0.006, 2.0)), small = kFbm(vec3(p * vec2(2.4, 4.4) + uTime * 0.01, 8.0));
          float body = smoothstep(0.46, 0.63, big * 0.72 + small * 0.3) * uClouds * smoothstep(0.0, 0.12, h);
          float lit = smoothstep(0.36, 0.7, kFbm(vec3(p * vec2(0.9, 1.5) + uSun.xz * 0.22 + 0.1, 2.0)));
          c = mix(c, mix(uCloud, mix(uTop, uLow, 0.55), lit * 0.55), body * 0.85);
          c = mix(c, uGlare, clamp(pow(s, 22.0) * 0.8 + pow(s, 4.0) * 0.4, 0.0, 1.0));
          c = mix(c, airTint(dir), exp(-h * 13.0));
          gl_FragColor = vec4(lift(c), 1.0);
        }`,
    }));
    mesh.renderOrder = -10; mesh.frustumCulled = false;
    ctx.root.add(mesh);
    return mesh;
  }

  return { ctx, shared, sun, sky, hour, fronts, paint, finished, dome };
}
