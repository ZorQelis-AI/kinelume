// Fire, smoke and mist: things with an inside but no surface. A ray is followed through a box in steps, and every sample
// of a frame starts at another place, so that a few steps each become a smooth whole. Solid things stand in it.
import * as THREE from 'three';
import type { WorldContext } from './index';
import { noiseUniform, surfaceNoiseGLSL } from './surface';

type Triple = [number, number, number];

export interface VolumeOptions {
  /** Its box: how wide, high and deep, and where the middle of its bottom is. */
  size: Triple;
  at?: Triple;
  /** Steps along the ray (default 18); the samples of a picture share them. */
  steps?: number;
  /** How thick it is (1 is usual). */
  density?: number;
  /** Size of its billows, in scene units. */
  scale?: number;
  /** How fast it rises and drifts, in units a second. */
  rise?: number;
  drift?: Triple;
  seed?: number;
}
export interface FireOptions extends VolumeOptions {
  /** How bright (1 is a camp fire at arm's length). */
  bright?: number;
  /** Colours from the hot middle to the tips. */
  colors?: [string, string, string];
  /** How torn the flames are, 0 (a candle) to 1 (a furnace). */
  wild?: number;
}
export interface SmokeOptions extends VolumeOptions {
  color?: string;
  /** Where light comes from, its colour, and how strongly it shines through. */
  light?: Triple;
  glow?: string;
  ambient?: string;
  /** What of the box it fills: 'column' (rising and widening), 'ground' (mist that lies low) or 'cloud'. */
  shape?: 'column' | 'ground' | 'cloud';
}

const vertex = /* glsl */ `
varying vec3 vAt; varying vec3 vEye; varying float vFar;
void main() {
  vAt = position;
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vFar = -view.z;
  gl_Position = projectionMatrix * view;
}`;
const head = /* glsl */ `
varying vec3 vAt; varying vec3 vEye; varying float vFar;
uniform vec3 uSize, uDrift, uSeed; uniform float uTime, uTurn, uEase, uDensity, uScale, uRise, uAlive;
uniform sampler2D uDepth; uniform vec2 uResolution;
${surfaceNoiseGLSL}
int steps() { return max(4, int(ceil(float(STEPS) * uEase))); }
float dither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn); }
/** Where the ray enters and leaves the box, and where something solid ends it. */
vec2 span(vec3 eye, vec3 way) {
  vec3 lo = vec3(-0.5 * uSize.x, 0.0, -0.5 * uSize.z), hi = vec3(0.5 * uSize.x, uSize.y, 0.5 * uSize.z);
  vec3 a = (lo - eye) / way, b = (hi - eye) / way, s = min(a, b), l = max(a, b);
  float from = max(0.0, max(s.x, max(s.y, s.z))), to = min(l.x, min(l.y, l.z));
  float solid = texture2D(uDepth, gl_FragCoord.xy / uResolution).r;
  // Depth is measured straight ahead; along this ray it is as much longer as the back of the box is.
  to = min(to, solid * length(vAt - eye) / max(vFar, 1e-4));
  return vec2(from, to);
}`;

function volume(ctx: WorldContext, o: VolumeOptions, body: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending) {
  ctx.needsDepth();
  const [w, h, d] = o.size, geometry = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
  const material = new THREE.ShaderMaterial({
    vertexShader: vertex, fragmentShader: `${head}\n${body}`, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false, blending,
    premultipliedAlpha: true, defines: { STEPS: o.steps ?? 18 },
    uniforms: {
      ...uniforms, uNoise: noiseUniform(), uTime: ctx.uniforms.uTime, uTurn: ctx.uniforms.uTurn, uEase: ctx.uniforms.uEase, uDepth: ctx.uniforms.uDepth, uResolution: ctx.uniforms.uResolution,
      uSize: { value: new THREE.Vector3(w, h, d) }, uDrift: { value: new THREE.Vector3(...(o.drift ?? [0, 0, 0])) }, uDensity: { value: o.density ?? 1 }, uScale: { value: 1 / (o.scale ?? h * 0.3) },
      uRise: { value: o.rise ?? h * 0.6 }, uAlive: { value: 1 }, uSeed: { value: new THREE.Vector3((o.seed ?? 0) * 3.7, (o.seed ?? 0) * 1.3, (o.seed ?? 0) * 5.1) },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...(o.at ?? [0, 0, 0]));
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  /** How much of it there is, 0 to 1: for lighting it and letting it die. */
  return Object.assign(mesh, { setAlive(v: number) { material.uniforms.uAlive!.value = v; mesh.visible = v > 0.001; } });
}

/** Flames that fill a box from its bottom up. It gives light only to the eye: put a lamp beside it for everything else. */
export function fire(ctx: WorldContext, { bright = 1, colors = ['#ffe9b0', '#ff8a1e', '#b01804'], wild = 0.5, ...o }: FireOptions) {
  return volume(ctx, { steps: 20, ...o }, /* glsl */ `
uniform vec3 uHot, uWarm, uTip; uniform float uBright, uWild;
float flame(vec3 p, out float up) {
  up = p.y / uSize.y;
  vec2 side = p.xz / (0.5 * uSize.xz);
  vec3 q = p * uScale - vec3(uDrift.x, uRise, uDrift.z) * uTime * uScale + uSeed;
  // Tongues: narrow noise drawn out upwards, bent more the higher they are.
  vec3 bend = (sN3(q * 0.7) - 0.5) * (0.5 + 1.6 * up) * (0.4 + uWild);
  float n = sFbm(vec3(q.x, q.y * 0.55, q.z) + bend), fine = sNoise(vec3(q.x, q.y * 0.6, q.z) * 2.7 + bend * 2.0);
  // The higher, the further a tongue strays from the middle, and the more it is on its own.
  float edge = 1.0 - smoothstep(0.4, 1.0, length(side + bend.xz * (0.2 + (0.35 + 0.5 * uWild) * up)) * (0.86 + up * (0.62 - 0.3 * uWild)));
  float body = (n - 0.5) * (1.1 + 0.9 * uWild * up) + (fine - 0.5) * (0.3 + 0.4 * up) + edge * 0.62 - up * (0.62 - uWild * 0.1) + 0.02 - (1.0 - uAlive) * 0.9;
  return max(0.0, body) * smoothstep(0.0, 0.05, up) * smoothstep(1.0, 0.78, up) * edge;
}
void main() {
  vec3 way = normalize(vAt - vEye); vec2 s = span(vEye, way);
  if (s.y <= s.x) discard;
  int count = steps(); float len = (s.y - s.x) / float(count), t = s.x + len * dither();
  vec3 light = vec3(0.0); float through = 1.0;
  for (int i = 0; i < count; i++, t += len) {
    float up, d = flame(vEye + way * t, up) * uDensity;
    if (d <= 0.0) continue;
    float heat = clamp(d * 3.4 - up * 0.25, 0.0, 1.0);
    vec3 c = mix(uTip, uWarm, smoothstep(0.02, 0.4, heat)); c = mix(c, uHot, smoothstep(0.4, 0.95, heat));
    light += c * (0.25 + heat * heat * 5.0) * d * len * through * 13.0 / uSize.x;
    through *= exp(-d * len * 2.2 / uSize.x);
  }
  gl_FragColor = vec4(light * uBright, (1.0 - through) * 0.35);
}`, { uHot: { value: new THREE.Color(colors[0]) }, uWarm: { value: new THREE.Color(colors[1]) }, uTip: { value: new THREE.Color(colors[2]) }, uBright: { value: bright }, uWild: { value: wild } }, THREE.NormalBlending);
}

/** Smoke, steam, dust or mist in a box, lit from one side. */
export function smoke(ctx: WorldContext, { color = '#8d8f96', light = [2, 4, 2], glow = '#fff1dc', ambient = '#39404c', shape = 'column', ...o }: SmokeOptions) {
  const fill = {
    column: 'float r = length(p.xz / (0.5 * uSize.xz)); float fit = (1.0 - smoothstep(0.25 + up * 0.35, 0.6 + up * 0.4, r)) * smoothstep(1.0, 0.55, up) * smoothstep(0.0, 0.08, up);',
    ground: 'vec2 e = abs(p.xz) / (0.5 * uSize.xz); float fit = (1.0 - smoothstep(0.7, 1.0, max(e.x, e.y))) * exp(-up * 3.4);',
    cloud: 'vec3 e = (p - vec3(0.0, 0.5 * uSize.y, 0.0)) / (0.5 * uSize); float fit = 1.0 - smoothstep(0.35, 1.0, length(e));',
  }[shape];
  return volume(ctx, o, /* glsl */ `
uniform vec3 uColor, uLight, uGlow, uAmbient;
float thick(vec3 p) {
  float up = clamp(p.y / uSize.y, 0.0, 1.0);
  ${fill}
  if (fit <= 0.0) return 0.0;
  vec3 q = p * uScale - (vec3(0.0, uRise, 0.0) + uDrift) * uTime * uScale + uSeed;
  float n = sFbm(q + (sN3(q * 0.45) - 0.5) * 1.4);
  return max(0.0, n - 0.62 + fit * 0.3) * fit * 5.0 * uDensity * uAlive;
}
void main() {
  vec3 way = normalize(vAt - vEye); vec2 s = span(vEye, way);
  if (s.y <= s.x) discard;
  int count = steps(); float len = (s.y - s.x) / float(count), t = s.x + len * dither(), scale = 1.0 / ${shape === 'ground' ? '(uSize.y * 4.0)' : 'max(uSize.x, uSize.y)'};
  vec3 sum = vec3(0.0), sun = normalize(uLight); float through = 1.0, along = pow(0.5 + 0.5 * dot(way, sun), 6.0);
  for (int i = 0; i < count; i++, t += len) {
    vec3 p = vEye + way * t; float d = thick(p);
    if (d <= 0.001) continue;
    // Two looks towards the light: how much smoke stands between.
    float hidden = thick(p + sun * 0.05 / scale) + thick(p + sun * 0.14 / scale);
    float lit = exp(-hidden * 0.8), a = 1.0 - exp(-d * len * scale * 9.0);
    sum += (uAmbient + uGlow * lit * (0.55 + 1.6 * along)) * uColor * a * through;
    through *= 1.0 - a;
    if (through < 0.02) break;
  }
  gl_FragColor = vec4(sum, 1.0 - through);
}`, { uColor: { value: new THREE.Color(color) }, uLight: { value: new THREE.Vector3(...light) }, uGlow: { value: new THREE.Color(glow) }, uAmbient: { value: new THREE.Color(ambient) } }, THREE.NormalBlending);
}
