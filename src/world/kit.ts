// Building blocks for worlds: studio light, particles, light beams, worn surfaces and reflecting floors.
// All of them are functions of time alone, so they look the same however the frames are ordered.
import * as THREE from 'three';
import type { WorldContext } from './index';

type Triple = [number, number, number];

/** Hashes, 3D value noise, fractal noise and curl noise for your own shaders. */
export const noiseGLSL = /* glsl */ `
float kHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 kHash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float kSlope(vec3 i, vec3 f) { return dot(kHash3(i) * 2.0 - 1.0, f); }
// Gradient noise, 0 to 1 around 0.5: no visible grid, unlike the cheaper value noise.
float kNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return 0.5 + 0.62 * mix(
    mix(mix(kSlope(i, f), kSlope(i + vec3(1, 0, 0), f - vec3(1, 0, 0)), u.x), mix(kSlope(i + vec3(0, 1, 0), f - vec3(0, 1, 0)), kSlope(i + vec3(1, 1, 0), f - vec3(1, 1, 0)), u.x), u.y),
    mix(mix(kSlope(i + vec3(0, 0, 1), f - vec3(0, 0, 1)), kSlope(i + vec3(1, 0, 1), f - vec3(1, 0, 1)), u.x), mix(kSlope(i + vec3(0, 1, 1), f - vec3(0, 1, 1)), kSlope(i + vec3(1, 1, 1), f - vec3(1, 1, 1)), u.x), u.y), u.z);
}
float kFbm(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * kNoise(p); p = p * 2.03 + 17.3; a *= 0.5; } return v / 0.97; }
vec3 kPotential(vec3 p) { return vec3(kNoise(p), kNoise(p + 31.4), kNoise(p + 72.9)); }
// Flow without sinks or sources: smoke and embers that follow it swirl instead of bunching up.
vec3 kCurl(vec3 p) {
  const float e = 0.12;
  vec3 x = kPotential(p + vec3(e, 0, 0)) - kPotential(p - vec3(e, 0, 0));
  vec3 y = kPotential(p + vec3(0, e, 0)) - kPotential(p - vec3(0, e, 0));
  vec3 z = kPotential(p + vec3(0, 0, e)) - kPotential(p - vec3(0, 0, e));
  return vec3(y.z - z.y, z.x - x.z, x.y - y.x) / (2.0 * e);
}`;

// ---------- colours that come out as they were chosen ----------

/**
 * `vec3 kShown(vec3 linear)`: the light that the `neutral` tone curve turns into this colour (compositor/optics.ts has the
 * curve). The curve holds back everything near white, so a page or a brand colour drawn as it is would come out duller.
 * It also turns very bright light towards white. A colour too strong or too light for that is shown a little darker (at
 * most about 5%), never in another hue.
 */
export const shownGLSL = /* glsl */ `
vec3 kShown(vec3 c) {
  float peak = max(c.r, max(c.g, c.b));
  if (peak > 0.76) {
    // The brightest that this hue can be before the curve would grey it.
    float pure = min(c.r, min(c.g, c.b)) / peak, d = 0.48 + pure / max(1.0 - pure, 1e-4) / 0.15;
    float most = min(0.96, 1.0 - 0.1152 / (d + sqrt(max(d * d - 0.2304, 0.0))));
    if (peak > most) { c *= most / peak; peak = most; }
  }
  if (peak >= 0.76) {
    float before = 0.0576 / (1.0 - peak) + 0.52;
    float grey = 1.0 - 1.0 / (0.15 * (before - peak) + 1.0);
    c = max((c - peak * grey) / (1.0 - grey), 0.0) * before / peak;
  }
  float low = min(c.r, min(c.g, c.b));
  return c + (low < 0.04 ? sqrt(low / 6.25) - low : 0.04);
}`;

/** A colour as light, so that the scene's tone curve gives back the colour: backgrounds, fog, unlit brand colours. */
export function shown(ctx: Pick<WorldContext, 'tonemap'>, color: THREE.ColorRepresentation): THREE.Color {
  const out = new THREE.Color(color);
  if (ctx.tonemap !== 'neutral') return out;
  let c = [out.r, out.g, out.b];
  let peak = Math.max(...c);
  if (peak > 0.76) {
    const pure = Math.min(...c) / peak, d = 0.48 + pure / Math.max(1 - pure, 1e-4) / 0.15;
    const most = Math.min(0.96, 1 - 0.1152 / (d + Math.sqrt(Math.max(d * d - 0.2304, 0))));
    if (peak > most) { c = c.map((v) => (v * most) / peak); peak = most; }
  }
  if (peak >= 0.76) {
    const before = 0.0576 / (1 - peak) + 0.52, grey = 1 - 1 / (0.15 * (before - peak) + 1);
    c = c.map((v) => (Math.max(0, (v - peak * grey) / (1 - grey)) * before) / peak);
  }
  const low = Math.min(...c), lift = low < 0.04 ? Math.sqrt(low / 6.25) - low : 0.04;
  return out.setRGB(c[0]! + lift, c[1]! + lift, c[2]! + lift, THREE.LinearSRGBColorSpace);
}

/** An unlit material that shows an HTML layer in its own colours, see-through where the page is. */
export function pageMaterial(ctx: Pick<WorldContext, 'tonemap' | 'screen'>, layer: string, { transparent = false }: { transparent?: boolean } = {}): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ map: ctx.screen(layer), transparent, depthWrite: !transparent });
  const neutral = ctx.tonemap === 'neutral';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${shownGLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Photographs are stored with their colour multiplied by alpha: undone here, or soft edges would turn dark.
        if (diffuseColor.a > 0.0 && diffuseColor.a < 1.0) {
          vec3 flat_ = sRGBTransferOETF(vec4(diffuseColor.rgb, 1.0)).rgb / diffuseColor.a;
          diffuseColor.rgb = sRGBTransferEOTF(vec4(min(flat_, 1.0), 1.0)).rgb;
        }
        ${neutral ? 'diffuseColor.rgb = kShown(diffuseColor.rgb);' : ''}`);
  };
  material.customProgramCacheKey = () => `kinelume-page-${neutral}`;
  return material;
}

/**
 * A `<Layer texture>` of the scene as a flat piece of the world, facing +z, in its own colours. `order` above 0 lets
 * what is behind it show through where the page is transparent; pieces with a higher order are drawn later.
 */
export function page(ctx: WorldContext, layer: string, width: number, height: number, { order = 0 }: { order?: number } = {}): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), pageMaterial(ctx, layer, { transparent: order > 0 }));
  mesh.renderOrder = order;
  return mesh;
}

export interface Softbox {
  size: [width: number, height: number];
  color?: string;
  /** Brightness; a wall in a lit room is about 1, a studio softbox 10 to 60. */
  intensity: number;
  position: Triple;
  /** Where it faces (default: the centre). */
  target?: Triple;
}

/** A dark room with bright panels, for `ctx.environment`: what polished metal and glass have to reflect. */
export function studio(boxes: Softbox[], { ambient = '#0a0a0c', floor }: { ambient?: string; floor?: string } = {}): THREE.Scene {
  const room = new THREE.Scene();
  room.background = new THREE.Color(ambient);
  for (const { size, color = '#ffffff', intensity, position, target = [0, 0, 0] as Triple } of boxes) {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(size[0], size[1]),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }),
    );
    panel.position.set(...position);
    panel.lookAt(new THREE.Vector3(...target));
    room.add(panel);
  }
  if (floor) {
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshBasicMaterial({ color: floor }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -3;
    room.add(ground);
  }
  return room;
}

export interface ParticleOptions {
  count: number;
  seed?: number;
  /**
   * GLSL that says where one particle is at time `t`:
   * `void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) { ... }`
   * `a` and `b` are eight random numbers of this particle. `size` 0 hides it. Colour is linear and may exceed 1.
   * The functions of `noiseGLSL` and your `uniforms` are available.
   */
  motion: string;
  uniforms?: Record<string, { value: unknown }>;
  /** `glow` a soft point, `spark` a hard core in a faint halo, `disc` an out-of-focus light, `smoke` a lit, torn puff. */
  shape?: 'glow' | 'spark' | 'disc' | 'smoke';
  /** `add` for light (default), `over` for things that cover what is behind them (default for smoke). */
  blend?: 'add' | 'over';
  /** Distance over which a particle fades where it meets a solid object; 0 cuts hard. */
  soft?: number;
  /** For smoke: the direction the light comes from, and its colour. */
  light?: { from: Triple; color: string; intensity?: number; /** Light from everywhere else (default: a dim grey). */ fill?: string };
}

/** Particles that live entirely on the GPU: thousands of sparks, embers or puffs as one draw call. */
export function particles(ctx: WorldContext, o: ParticleOptions): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const { count, seed = 1, motion, shape = 'glow', soft = 0 } = o;
  const over = (o.blend ?? (shape === 'smoke' ? 'over' : 'add')) === 'over';
  if (soft > 0) ctx.needsDepth();
  const rng = ctx.random(seed);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('seedA', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, rng), 4));
  geometry.setAttribute('seedB', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, rng), 4));
  geometry.instanceCount = count;
  const light: NonNullable<ParticleOptions['light']> = o.light ?? { from: [0.4, 1, 0.3], color: '#ffffff' };
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...ctx.uniforms, uSoft: { value: soft },
      uLightFrom: { value: new THREE.Vector3(...light.from).normalize() },
      uLightColor: { value: new THREE.Color(light.color).multiplyScalar(light.intensity ?? 1) },
      uLightFill: { value: light.fill ? new THREE.Color(light.fill) : new THREE.Color(0.12, 0.12, 0.12) },
      ...o.uniforms,
    },
    vertexShader: /* glsl */ `
      attribute vec4 seedA, seedB;
      uniform float uTime;
      uniform mat4 uLensView, uLensProjection;
      uniform vec3 uLens;
      varying vec4 vColor;
      varying vec2 vAt;
      varying float vDepth, vSeed, vSize, vFocus;
      varying vec3 vRight, vUp;
      ${noiseGLSL}
      ${motion}
      void main() {
        vec3 p = vec3(0.0); float size = 0.0; vec4 color = vec4(1.0); float angle = 0.0;
        particle(seedA, seedB, uTime, p, size, color, angle);
        // Out of focus, a point of light is a disc. It is drawn as one here, from the middle of the lens, because the few
        // points on the lens that blur solid objects would show up as separate dots.
        bool lens = uLens.z > 0.5;
        mat4 view = lens ? uLensView : viewMatrix;
        vec4 mv = view * modelMatrix * vec4(p, 1.0);
        float focused = size;
        if (lens && size > 0.0) {
          float blur = uLens.x * abs(-mv.z - uLens.y) / uLens.y;
          size += blur;
          color.a *= focused * focused / (size * size);
        }
        float c = cos(angle), s = sin(angle);
        mv.xy += mat2(c, s, -s, c) * position.xy * size;
        vRight = vec3(view[0][0], view[1][0], view[2][0]) * c + vec3(view[0][1], view[1][1], view[2][1]) * s;
        vUp = vec3(view[0][1], view[1][1], view[2][1]) * c - vec3(view[0][0], view[1][0], view[2][0]) * s;
        vFocus = size > 0.0 ? focused / size : 1.0;
        vColor = color; vAt = position.xy; vDepth = -mv.z; vSeed = seedB.w; vSize = size;
        gl_Position = size > 0.0 && color.a > 0.0 ? (lens ? uLensProjection : projectionMatrix) * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDepth;
      uniform vec2 uResolution;
      uniform float uSoft, uTime;
      uniform vec3 uLightFrom, uLightColor, uLightFill;
      varying vec4 vColor;
      varying vec2 vAt;
      varying float vDepth, vSeed, vSize, vFocus;
      varying vec3 vRight, vUp;
      ${noiseGLSL}
      void main() {
        float d = length(vAt);
        if (d > 1.0) discard;
        vec3 color = vColor.rgb;
        ${{
          glow: 'float a = exp(-d * d * 5.0) * smoothstep(1.0, 0.6, d);',
          spark: 'float a = smoothstep(0.34, 0.12, d) + exp(-d * 7.0) * 0.12 * smoothstep(1.0, 0.5, d);',
          disc: 'float a = smoothstep(1.0, 0.9, d) * (0.75 + 0.25 * smoothstep(0.6, 0.95, d));',
          smoke: `
            float n = kFbm(vec3(vAt * 1.3 + vSeed * 40.0, uTime * 0.12 + vSeed * 9.0));
            float a = smoothstep(1.0, 0.15, d + (n - 0.5) * 1.1) * smoothstep(1.0, 0.7, d);
            vec3 normal = normalize(vRight * vAt.x + vUp * vAt.y + cross(vRight, vUp) * sqrt(max(0.0, 1.0 - d * d)) + (n - 0.5));
            color *= uLightColor * (0.5 + 0.5 * dot(normal, uLightFrom)) * (0.55 + 0.9 * n) + uLightFill;`,
        }[shape]}
        ${shape === 'smoke' ? '' : 'a = mix(smoothstep(1.0, 0.82, d) * 0.5, a, smoothstep(0.15, 0.75, vFocus));'}
        a *= vColor.a;
        if (uSoft > 0.0) a *= clamp((texture2D(uDepth, gl_FragCoord.xy / uResolution).r - vDepth) / uSoft, 0.0, 1.0);
        gl_FragColor = vec4(color * a, ${over ? 'a' : '0.0'});
      }`,
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: over ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: over ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

export interface BeamOptions {
  length: number;
  /** Radius where the light leaves, and at the far end. */
  from: number;
  to: number;
  color: string;
  intensity?: number;
  /** How much the dust in the air varies (0 to 1), its size, and how fast it drifts. */
  dust?: number;
  grain?: number;
  drift?: Triple;
  /** Steps through the volume (default 20); the samples of a picture share them. */
  steps?: number;
}

/** Light made visible by dust: a cone from the object's origin along its +z axis, stopping at solid objects. */
export function beam(ctx: WorldContext, o: BeamOptions): THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial> {
  ctx.needsDepth();
  const wide = Math.max(o.from, o.to);
  const geometry = new THREE.CylinderGeometry(wide * 1.02, wide * 1.02, o.length, 32, 1).rotateX(Math.PI / 2).translate(0, 0, o.length / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...ctx.uniforms,
      uColor: { value: new THREE.Color(o.color) }, uPower: { value: o.intensity ?? 1 },
      uShape: { value: new THREE.Vector3(o.length, o.from, o.to) }, uDust: { value: new THREE.Vector2(o.dust ?? 0.6, o.grain ?? 1) },
      uDrift: { value: new THREE.Vector3(...(o.drift ?? [0.05, 0.08, 0.02])) }, uInverse: { value: new THREE.Matrix4() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying float vDepth;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDepth;
      uniform vec2 uResolution, uDust;
      uniform vec3 uColor, uShape, uDrift;
      uniform mat4 uInverse;
      uniform float uPower, uTurn, uTime, uEase;
      varying vec3 vWorld;
      varying float vDepth;
      ${noiseGLSL}
      void main() {
        vec3 o = (uInverse * vec4(cameraPosition, 1.0)).xyz;
        vec3 exit = (uInverse * vec4(vWorld, 1.0)).xyz;
        vec3 d = exit - o;
        float full = length(d);
        d /= full;
        // Solid objects cut the beam: compare distances along the same ray.
        float reach = min(full, full * texture2D(uDepth, gl_FragCoord.xy / uResolution).r / vDepth);
        float wide = max(uShape.y, uShape.z) * 1.02;
        float a = dot(d.xy, d.xy), b = dot(o.xy, d.xy), c = dot(o.xy, o.xy) - wide * wide;
        float near = 0.0;
        if (a > 1e-6) near = max(near, (-b - sqrt(max(0.0, b * b - a * c))) / a);
        if (abs(d.z) > 1e-6) { float z0 = -o.z / d.z, z1 = (uShape.x - o.z) / d.z; near = max(near, min(z0, z1)); }
        if (reach <= near) discard;
        float N = max(4.0, ceil(${(o.steps ?? 20).toFixed(1)} * uEase));
        float stride = (reach - near) / N;
        float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn);
        float sum = 0.0;
        for (float i = 0.0; i < N; i++) {
          vec3 p = o + d * (near + (i + start) * stride);
          float along = clamp(p.z / uShape.x, 0.0, 1.0);
          float r = mix(uShape.y, uShape.z, along);
          float edge = smoothstep(1.0, 0.25, length(p.xy) / r);
          // The same light spreads over a wider circle further out.
          float spread = (uShape.y * uShape.y + 0.02) / (r * r + 0.02);
          float dust = mix(1.0, smoothstep(0.25, 0.8, kFbm(p / uDust.y + uDrift * uTime * 4.0)) * 1.8, uDust.x);
          sum += edge * spread * dust * smoothstep(1.0, 0.35, along) * step(0.0, p.z);
        }
        gl_FragColor = vec4(uColor * uPower * sum * stride, 0.0);
      }`,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.onBeforeRender = () => { material.uniforms.uInverse!.value.copy(mesh.matrixWorld).invert(); };
  return mesh;
}

export interface WearOptions {
  /** Size of the marks in scene units. */
  scale?: number;
  /** How much roughness varies (0 to 1). */
  smudge?: number;
  /** How uneven the surface is (0 to about 0.5). */
  bump?: number;
  /** Colour of dirt in the low spots, and how much of it there is (0 to 1). */
  dirt?: string;
  amount?: number;
  /** Stretches the marks along the object's x axis: brushed or turned metal. */
  brushed?: number;
}

/** Gives a perfect material the uneven gloss, small dents and dirt of a used one. Works without texture coordinates. */
export function wear<M extends THREE.MeshStandardMaterial>(material: M, o: WearOptions = {}): M {
  const uniforms = {
    uWear: { value: new THREE.Vector4(1 / (o.scale ?? 0.3), o.smudge ?? 0.35, o.bump ?? 0.05, o.amount ?? 0) },
    uDirt: { value: new THREE.Color(o.dirt ?? '#1a120a') }, uBrushed: { value: o.brushed ?? 1 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWearAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWearAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWearAt; uniform vec4 uWear; uniform vec3 uDirt; uniform float uBrushed; ${noiseGLSL}
        vec3 wearAt() { return vWearAt * uWear.x / vec3(uBrushed, 1.0, 1.0); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float kMarks = kFbm(wearAt()); float kFine = kNoise(wearAt() * 9.0);
        float kDirt = uWear.w * smoothstep(0.42, 0.7, kMarks + kFine * 0.12);
        diffuseColor.rgb = mix(diffuseColor.rgb, uDirt, kDirt);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (kMarks - 0.5) * uWear.y + (kFine - 0.5) * uWear.y * 0.35 + kDirt * 0.4, 0.03, 1.0);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - kDirt * 0.8;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float h = kFbm(wearAt() * 1.7) + kFine * 0.15;
          vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
          vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
          float det = dot(dx, r1);
          vec3 slope = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
          normal = normalize(abs(det) * normal - uWear.z / uWear.x * slope);
        }`);
  };
  material.customProgramCacheKey = () => 'kinelume-wear';
  return material;
}

export interface MirrorOptions {
  size: number;
  color?: string;
  /** Share of light reflected when looking straight down; grazing views reflect more. */
  strength?: number;
  /** 0 is a mirror; 0.1 to 0.4 is polished to brushed. Needs `samples` to be smooth. */
  blur?: number;
  /** Uneven, wet-looking patches (0 to 1). */
  wet?: number;
  /** Distance at which the floor fades into `fade` (default: never). */
  fadeAt?: number;
  fade?: string;
  /**
   * Resolution of the reflection, as a share of the frame's (default 1). A blurred floor (blur 0.15 and up) looks
   * the same at 0.5 and draws the reflection in a quarter of the pixels.
   */
  scale?: number;
}

/**
 * Draws what a level surface at `object` (a floor, water) reflects, each time the object is drawn. Use the result in your
 * own shader: `texture2D(uMirror, (uMatrix * world).xy / (uMatrix * world).w)`.
 */
export function reflection(ctx: WorldContext, object: THREE.Mesh, { scale = 1 }: { scale?: number } = {}) {
  const target = new THREE.WebGLRenderTarget(Math.round(ctx.width * scale), Math.round(ctx.height * scale), { type: THREE.HalfFloatType });
  ctx.cleanup(() => target.dispose());
  const uniforms = { uMirror: { value: target.texture }, uMatrix: { value: new THREE.Matrix4() } };
  const eye = new THREE.PerspectiveCamera();
  const flip = new THREE.Matrix4();
  const swap = new THREE.Matrix4().makeScale(-1, 1, 1);
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const at = new THREE.Vector3();
  // The depth picture belongs to the main view, and to the sample before this one: beams and soft particles must not be
  // cut off by it in the mirrored view.
  const nothingNear = new THREE.DataTexture(new Float32Array([1e6, 0, 0, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  nothingNear.needsUpdate = true;
  let drawing = false;
  object.onBeforeRender = (renderer, scene, camera) => {
    if (drawing) return;
    drawing = true;
    at.setFromMatrixPosition(object.matrixWorld);
    // Reflect the camera through the surface (y → 2h − y). The picture is then flipped left to right, which keeps
    // triangles the right way round; looking points up through the same matrices undoes it.
    flip.set(1, 0, 0, 0, 0, -1, 0, 2 * at.y, 0, 0, 1, 0, 0, 0, 0, 1);
    eye.matrixAutoUpdate = false;
    eye.matrixWorldAutoUpdate = false;
    eye.matrixWorld.multiplyMatrices(flip, camera.matrixWorld).multiply(swap);
    eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
    eye.projectionMatrix.copy((camera as THREE.PerspectiveCamera).projectionMatrix);
    const p = eye.projectionMatrix.elements;
    p[8] = -p[8]!;
    uniforms.uMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    // Cut off what is under the surface with the near plane (Lengyel's oblique projection).
    plane.setComponents(0, 1, 0, -at.y - 0.002).applyMatrix4(eye.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    q.set((Math.sign(clip.x) + p[8]!) / p[0]!, (Math.sign(clip.y) + p[9]!) / p[5]!, -1, (1 + p[10]!) / p[14]!);
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    eye.layers.enableAll();

    const before = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.autoUpdate;
    const lens = ctx.uniforms.uLens.value;
    const lensOn = lens.z;
    lens.z = 0;
    const depth = ctx.uniforms.uDepth.value;
    ctx.uniforms.uDepth.value = nothingNear;
    renderer.shadowMap.autoUpdate = false;
    object.visible = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, eye);
    object.visible = true;
    lens.z = lensOn;
    ctx.uniforms.uDepth.value = depth;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.setRenderTarget(before);
    drawing = false;
  };
  return uniforms;
}

/** A floor (facing +y, at the object's origin) that reflects the scene above it. */
export function mirror(ctx: WorldContext, o: MirrorOptions): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const floor = new THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(o.size, o.size).rotateX(-Math.PI / 2));
  floor.material = new THREE.ShaderMaterial({
    uniforms: {
      ...ctx.uniforms, ...reflection(ctx, floor, { scale: o.scale ?? 1 }),
      uColor: { value: new THREE.Color(o.color ?? '#050506') }, uFade: { value: new THREE.Color(o.fade ?? '#000000') },
      uSet: { value: new THREE.Vector4(o.strength ?? 0.5, o.blur ?? 0.1, o.wet ?? 0, o.fadeAt ?? 1e9) },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uMatrix;
      varying vec4 vAt; varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; vAt = uMatrix * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMirror; uniform vec3 uColor, uFade; uniform vec4 uSet; uniform float uTurn, uTurn2;
      varying vec4 vAt; varying vec3 vWorld;
      ${noiseGLSL}
      void main() {
        vec3 v = cameraPosition - vWorld;
        float far = length(v);
        float facing = clamp(v.y / far, 0.0, 1.0);
        float patches = kFbm(vWorld * vec3(0.9, 1.0, 0.9));
        float wet = mix(1.0, smoothstep(0.38, 0.62, patches), uSet.z);
        float blur = uSet.y * mix(1.8, 0.35, wet * step(0.001, uSet.z) + 0.5 * step(uSet.z, 0.001));
        // Each sample looks in a slightly different direction; the average is a blurred reflection.
        float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn);
        float m = fract(kHash(vec3(gl_FragCoord.xy, 3.0)) + uTurn2);
        vec2 s = vec2(cos(n * 6.2832), sin(n * 6.2832) * 2.2) * sqrt(-log(max(1.0 - m, 0.002))) * blur * 0.06;
        s += (vec2(kNoise(vWorld * 6.0), kNoise(vWorld * 6.0 + 9.0)) - 0.5) * 0.012 * uSet.z;
        // Limited, or a single glint would show up as scattered dots.
        vec3 seen = min(texture2D(uMirror, vAt.xy / vAt.w + s).rgb, vec3(6.0));
        float share = mix(uSet.x, 1.0, pow(1.0 - facing, 5.0)) * mix(0.45, 1.0, wet);
        vec3 c = uColor * (0.7 + 0.6 * patches) + seen * share;
        gl_FragColor = vec4(mix(c, uFade, smoothstep(uSet.w * 0.35, uSet.w, far)), 1.0);
      }`,
  });
  return floor;
}
