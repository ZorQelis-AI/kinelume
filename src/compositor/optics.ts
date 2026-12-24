// The lens and the film of the 3D camera: scattered light (glow), flares, streaks, contact shading and tone mapping.
// Everything works on linear light, before the picture becomes sRGB, so a bright spark glows and a white card does not.
import * as THREE from 'three';
import type { ToneMapName } from '../shared/types';
import { noiseGLSL } from '../world/kit';
import { fullscreen } from './shaders';

export const TONEMAPS: ToneMapName[] = ['neutral', 'agx', 'aces'];
const LEVELS = 7;
const STREAK_LEVELS = 7;

const downFragment = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uTexel;
uniform float uFirst, uGain;
varying vec2 vUv;
vec3 tap(float x, float y) { return min(texture2D(uMap, vUv + uTexel * vec2(x, y)).rgb * uGain, vec3(600.0)); }
// The first step weighs bright samples down, so one hot pixel cannot flicker as a large blob.
float weight(vec3 c) { return uFirst > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * 0.25) : 1.0; }
void main() {
  vec3 a = tap(-2., 2.), b = tap(0., 2.), c = tap(2., 2.), d = tap(-2., 0.), e = tap(0., 0.), f = tap(2., 0.);
  vec3 g = tap(-2., -2.), h = tap(0., -2.), i = tap(2., -2.), j = tap(-1., 1.), k = tap(1., 1.), l = tap(-1., -1.), m = tap(1., -1.);
  vec3 g0 = (j + k + l + m) * 0.25, g1 = (a + b + d + e) * 0.25, g2 = (b + c + e + f) * 0.25, g3 = (d + e + g + h) * 0.25, g4 = (e + f + h + i) * 0.25;
  float w0 = 0.5 * weight(g0), w1 = 0.125 * weight(g1), w2 = 0.125 * weight(g2), w3 = 0.125 * weight(g3), w4 = 0.125 * weight(g4);
  gl_FragColor = vec4((g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4), 1.0);
}`;

const upFragment = /* glsl */ `
uniform sampler2D uMap, uSide;
uniform vec2 uTexel;
uniform float uSpread;
varying vec2 vUv;
vec3 tap(float x, float y) { return texture2D(uMap, vUv + uTexel * vec2(x, y)).rgb; }
void main() {
  vec3 wide = tap(0., 0.) * 4.0 + (tap(-1., 0.) + tap(1., 0.) + tap(0., 1.) + tap(0., -1.)) * 2.0 + tap(-1., -1.) + tap(1., -1.) + tap(-1., 1.) + tap(1., 1.);
  gl_FragColor = vec4(mix(texture2D(uSide, vUv).rgb, wide / 16.0, uSpread), 1.0);
}`;

const streakFragment = /* glsl */ `
uniform sampler2D uMap, uSide;
uniform float uTexel, uMode;
varying vec2 vUv;
vec3 tap(float x) { return texture2D(uMap, vUv + vec2(uTexel * x, 0.0)).rgb; }
void main() {
  vec3 c;
  if (uMode < 0.5) { c = texture2D(uMap, vUv).rgb; c *= smoothstep(1.5, 6.0, max(c.r, max(c.g, c.b))); }
  else if (uMode < 1.5) c = (tap(-5.) + tap(5.)) * 0.0625 + (tap(-3.) + tap(3.)) * 0.1875 + (tap(-1.) + tap(1.)) * 0.25;
  else c = mix(texture2D(uSide, vUv).rgb, tap(-1.5) * 0.25 + tap(0.) * 0.5 + tap(1.5) * 0.25, 0.82);
  gl_FragColor = vec4(c, 1.0);
}`;

/** Distance from the lens, read from the depth buffer, in scene units. */
const depthFragment = /* glsl */ `
uniform sampler2D uDepth;
uniform float uNear, uFar;
varying vec2 vUv;
void main() {
  float z = texture2D(uDepth, vUv).x * 2.0 - 1.0;
  gl_FragColor = vec4(2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)), 0.0, 0.0, 1.0);
}`;

/** Contact shading: how much of the hemisphere above each point nearby surfaces hide. Noise is averaged away by the samples. */
const occlusionFragment = /* glsl */ `
uniform sampler2D uLinear;
uniform vec4 uProjection;
uniform vec2 uSize;
uniform float uRadius, uStrength, uTurn, uFar;
uniform vec4 uPlace;
varying vec2 vUv;
vec3 at(vec2 uv) {
  float d = texture2D(uLinear, uv * uPlace.xy + uPlace.zw).r;
  vec2 ndc = uv * 2.0 - 1.0;
  return vec3(d * (ndc + uProjection.zw) / uProjection.xy, -d);
}
void main() {
  vec3 p = at(vUv);
  if (-p.z > uFar * 0.98) { gl_FragColor = vec4(1.0); return; }
  vec2 px = 1.0 / uSize;
  vec3 r = at(vUv + vec2(px.x, 0.)) - p, l = p - at(vUv - vec2(px.x, 0.));
  vec3 u = at(vUv + vec2(0., px.y)) - p, d = p - at(vUv - vec2(0., px.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float reach = uRadius * uProjection.y * 0.5 / -p.z;
  float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn);
  float jitter = fract(uTurn * 7.0 + 0.37);
  float hidden = 0.0;
  const float N = 12.0;
  for (float i = 0.0; i < N; i++) {
    float a = turn + i * 2.39996;
    float s = (i + jitter) / N;
    vec3 v = at(vUv + vec2(cos(a) * uSize.y / uSize.x, sin(a)) * s * min(reach, 0.25)) - p;
    float q = dot(v, v);
    hidden += max(0.0, dot(v, n) - 0.002 * -p.z) / (q + 1e-5) * sqrt(q) * pow(max(0.0, 1.0 - q / (uRadius * uRadius)), 2.0);
  }
  float open = pow(max(0.0, 1.0 - hidden * 1.9 / N), 1.6);
  gl_FragColor = vec4(vec3(mix(1.0, open, uStrength)), 1.0);
}`;

/**
 * The ink line. It is drawn on the nearer side of every step in depth, and thinner where a surface folds. Every sample
 * draws its own, so lines blur with the lens and the shutter like everything else. The share of ink is kept in the
 * picture's alpha (1 is none), because the brush that follows must not smear it.
 */
const inkFragment = /* glsl */ `
uniform sampler2D uLinear;
uniform vec2 uSize;
uniform vec4 uProjection;
uniform mat4 uWorld;
uniform float uStrength, uWidth, uReach, uFar;
uniform vec4 uPlace;
varying vec2 vUv;
${noiseGLSL}
float near(vec2 uv) { return 1.0 / texture2D(uLinear, uv * uPlace.xy + uPlace.zw).r; }
void main() {
  float c = near(vUv), d = 1.0 / c;
  if (d > uFar * 0.98 || uStrength <= 0.0) { gl_FragColor = vec4(1.0); return; }
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 at = (uWorld * vec4(d * (ndc + uProjection.zw) / uProjection.xy, -d, 1.0)).xyz;
  // A pen is not a ruler: the line swells and thins along the way.
  float pressure = kNoise(at * 2.3) * 0.7 + kNoise(at * 9.0) * 0.3;
  float w = max(0.75, uWidth * mix(0.45, 1.5, smoothstep(0.25, 0.75, pressure)));
  vec2 px = w / uSize;
  float tilt = w * 2.0 / (uSize.y * uProjection.y);
  float step_ = 0.0, fold = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(0.0, 1.0) : i == 2 ? vec2(0.7071, 0.7071) : vec2(0.7071, -0.7071);
    float a = near(vUv + o * px), b = near(vUv - o * px);
    // 1 / distance changes evenly along a flat surface, however steeply it is seen. What is left over is an edge.
    float sa = (c - a) / c, sb = (b - c) / c;
    float jump = max(sa - max(sb, 0.0) * 1.6, -sb - max(-sa, 0.0) * 1.6);
    step_ = max(step_, smoothstep(0.012, 0.03, jump));
    float bend = abs(atan(sa / tilt) - atan(sb / tilt));
    fold = max(fold, smoothstep(0.55, 1.15, bend) * step(abs(sa) + abs(sb), 0.3));
  }
  float ink = max(step_, fold * 0.62) * uStrength * exp(-d / uReach) * mix(0.72, 1.0, smoothstep(0.2, 0.6, pressure));
  gl_FragColor = vec4(1.0 - clamp(ink, 0.0, 1.0));
}`;

/** Light squeezed into 0 to 1 for the brush, so that a lamp does not outweigh everything round it. */
const squeezeGLSL = /* glsl */ `
vec3 squeeze(vec3 c) { c = max(c, 0.0); return sqrt(c / (1.0 + max(c.r, max(c.g, c.b)))); }
vec3 release(vec3 c) { c *= c; return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-3); }`;

/** Which way the picture runs at every point: the structure tensor. */
const flowFragment = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uTexel;
varying vec2 vUv;
${squeezeGLSL}
vec3 tap(float x, float y) { return squeeze(texture2D(uMap, vUv + uTexel * vec2(x, y)).rgb); }
void main() {
  vec3 a = tap(-1., 1.), b = tap(0., 1.), c = tap(1., 1.), d = tap(-1., 0.), e = tap(1., 0.), f = tap(-1., -1.), g = tap(0., -1.), h = tap(1., -1.);
  vec3 x = (c + 2.0 * e + h - a - 2.0 * d - f) * 0.25, y = (a + 2.0 * b + c - f - 2.0 * g - h) * 0.25;
  gl_FragColor = vec4(dot(x, x), dot(y, y), dot(x, y), 1.0);
}`;

const softenFragment = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 sum = texture2D(uMap, vUv) * 0.2;
  for (float i = 1.0; i < 6.0; i++) { float w = 0.2 * exp(-i * i / 12.0); sum += w * (texture2D(uMap, vUv + uTexel * i) + texture2D(uMap, vUv - uTexel * i)); }
  gl_FragColor = sum;
}`;

/**
 * The brush: an anisotropic Kuwahara filter (Kyprianidis, Semmo, Kang and Döllner, 2010, with polynomial weights). Around
 * every point it compares eight sectors of an ellipse laid along the picture's flow and takes the calmest ones, which
 * flattens texture into strokes and keeps edges.
 */
const paintFragment = /* glsl */ `
uniform sampler2D uMap, uFlow;
uniform vec2 uSize;
uniform float uRadius, uWash, uInked, uAspect, uUnit;
uniform vec3 uInk, uPaper;
varying vec2 vUv;
${squeezeGLSL}
${noiseGLSL}
void main() {
  vec4 here = texture2D(uMap, vUv);
  vec4 flow = texture2D(uFlow, vUv);
  float root = sqrt(max(0.0, (flow.y - flow.x) * (flow.y - flow.x) + 4.0 * flow.z * flow.z));
  float l1 = 0.5 * (flow.x + flow.y + root), l2 = 0.5 * (flow.x + flow.y - root);
  vec2 v = vec2(l1 - flow.x, -flow.z);
  vec2 along = length(v) > 1e-7 ? normalize(v) : vec2(0.0, 1.0);
  float directed = l1 + l2 > 1e-7 ? (l1 - l2) / (l1 + l2) : 0.0;
  vec3 light = here.rgb;
  float alpha = here.a;
  if (uRadius >= 1.0) {
    float a = uRadius * clamp(1.0 + directed, 0.1, 2.0), b = uRadius * clamp(1.0 / (1.0 + directed), 0.1, 2.0);
    vec2 across = vec2(-along.y, along.x);
    // In a large picture strokes are larger, not finer: the brush takes the same number of steps, each as much longer.
    float stride = max(1.0, uUnit);
    int mx = int(sqrt(a * a * along.x * along.x + b * b * along.y * along.y) / stride), my = int(sqrt(a * a * along.y * along.y + b * b * along.x * along.x) / stride);
    float zeta = 2.0 / uRadius, eta = (zeta + cos(0.58)) / (sin(0.58) * sin(0.58));
    vec4 m[8]; vec4 s[8];
    for (int k = 0; k < 8; k++) { m[k] = vec4(0.0); s[k] = vec4(0.0); }
    for (int y = -my; y <= my; y++) for (int x = -mx; x <= mx; x++) {
      vec2 o = vec2(float(x), float(y)) * stride;
      vec2 p = vec2(dot(o, along) / a, dot(o, across) / b);
      float far = dot(p, p);
      if (far > 1.0) continue;
      vec4 raw = texture2D(uMap, vUv + o / uSize);
      vec4 c = vec4(squeeze(raw.rgb), uInked > 0.5 ? 1.0 : raw.a);
      float w[8]; float sum = 0.0, z, xx, yy;
      xx = zeta - eta * p.x * p.x; yy = zeta - eta * p.y * p.y;
      z = max(0.0, p.y + xx); w[0] = z * z; sum += w[0];
      z = max(0.0, -p.x + yy); w[2] = z * z; sum += w[2];
      z = max(0.0, -p.y + xx); w[4] = z * z; sum += w[4];
      z = max(0.0, p.x + yy); w[6] = z * z; sum += w[6];
      p = 0.70710678 * vec2(p.x - p.y, p.x + p.y);
      xx = zeta - eta * p.x * p.x; yy = zeta - eta * p.y * p.y;
      z = max(0.0, p.y + xx); w[1] = z * z; sum += w[1];
      z = max(0.0, -p.x + yy); w[3] = z * z; sum += w[3];
      z = max(0.0, -p.y + xx); w[5] = z * z; sum += w[5];
      z = max(0.0, p.x + yy); w[7] = z * z; sum += w[7];
      float g = exp(-3.125 * far) / max(sum, 1e-5);
      for (int k = 0; k < 8; k++) { float q = w[k] * g; m[k] += vec4(c.rgb, 1.0) * q; s[k] += vec4(c.rgb * c.rgb, c.a) * q; }
    }
    vec4 total = vec4(0.0); float weight = 0.0;
    for (int k = 0; k < 8; k++) {
      if (m[k].w <= 0.0) continue;
      vec3 mean = m[k].rgb / m[k].w, spread = abs(s[k].rgb / m[k].w - mean * mean);
      float q = 1.0 / (1.0 + pow(1200.0 * (spread.r + spread.g + spread.b), 4.0));
      total += vec4(mean, s[k].a / m[k].w) * q; weight += q;
    }
    total /= max(weight, 1e-20);
    if (weight > 0.0) { light = release(total.rgb); alpha = total.a; }
    // Hairs of the brush: noise drawn out along the stroke.
    float hair = 0.0;
    vec2 at = gl_FragCoord.xy / uUnit;
    for (float i = -5.0; i <= 5.0; i++) hair += kHash(vec3(floor((at + along * i * 1.7) * 0.75), 7.0));
    light *= 1.0 + (hair / 11.0 - 0.5) * 0.4 * min(1.0, uRadius / uUnit / 5.0) * mix(0.18, 1.0, smoothstep(0.0, 0.06, sqrt(max(l1, 0.0))) * directed);
  }
  if (uInked > 0.5) {
    float line = 1.0 - clamp(here.a, 0.0, 1.0);
    if (uWash < 1.0) {
      // The painting arrives from the middle in dry strokes; until it does there is paper, and a pencil's idea of the rest.
      vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
      vec2 r = mat2(0.86, -0.5, 0.5, 0.86) * q;
      float edge = 0.50 * kFbm(vec3(q * 2.1, 2.0)) + 0.32 * kNoise(vec3(r * vec2(3.0, 34.0), 5.0)) + 0.18 * kNoise(vec3(r * vec2(9.0, 120.0), 9.0));
      float there = smoothstep(-0.02, 0.05, uWash * 1.2 + 0.22 - edge * 0.95 - length(q) * 0.42);
      vec2 px = 1.1 * uUnit / uSize;
      vec3 gx = squeeze(texture2D(uMap, vUv + vec2(px.x, 0.0)).rgb) - squeeze(texture2D(uMap, vUv - vec2(px.x, 0.0)).rgb), gy = squeeze(texture2D(uMap, vUv + vec2(0.0, px.y)).rgb) - squeeze(texture2D(uMap, vUv - vec2(0.0, px.y)).rgb);
      float pencil = smoothstep(0.025, 0.2, sqrt(dot(gx, gx) + dot(gy, gy))) * 0.62 * (0.75 + 0.5 * kHash(vec3(floor(gl_FragCoord.xy / uUnit * 0.7), 3.0)));
      vec3 sheet = uPaper * (0.965 + 0.07 * kFbm(vec3(gl_FragCoord.xy / uUnit * 0.12, 1.0)));
      light = mix(sheet * mix(vec3(1.0), uInk * 2.2 + 0.25, pencil), light, there);
    }
    light = mix(light, uInk * (0.35 + 0.65 * min(1.0, max(light.r, max(light.g, light.b)) * 2.0)), line);
    alpha = 1.0;
  }
  gl_FragColor = vec4(light, alpha);
}`;

const developFragment = /* glsl */ `
uniform sampler2D uMap, uGlowMap, uGhostMap, uStreakMap;
uniform float uOpacity, uExposure, uGlow, uFlare, uStreak, uTone, uAspect;
varying vec2 vUv;

vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= offset;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float next = 1.0 - 0.0576 / (peak + 0.24 - 0.76);
  c *= next / peak;
  return mix(c, vec3(next), 1.0 - 1.0 / (0.15 * (peak - next) + 1.0));
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

// ACES, fitted by Stephen Hill (RRT + ODT).
vec3 aces(vec3 c) {
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
}

// AgX (Troy Sobotka), the polynomial fit by Benjamin Wrensch, with a mild contrast and saturation look.
vec3 agx(vec3 c) {
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / (4.026069 + 12.47393), 0.0, 1.0);
  vec3 x2 = c * c, x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232;
  c = pow(max(c, 0.0), vec3(1.22));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l + 1.28 * (c - l);
  c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
  return clamp(c, 0.0, 1.0);
}

// Only light far brighter than white reflects visibly between the glass elements, and it does not grow without limit.
vec3 spill(vec2 p) { vec3 c = max(texture2D(uGhostMap, p).rgb - 2.0, 0.0); return c / (1.0 + 0.06 * max(c.r, max(c.g, c.b))); }
vec3 split(vec2 p, vec2 s) { return vec3(spill(p + s).r, spill(p).g, spill(p - s).b); }
vec3 ghosts() {
  vec2 d = vUv - 0.5;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float k = i == 0 ? -0.55 : i == 1 ? -1.35 : i == 2 ? 0.42 : i == 3 ? -2.3 : 1.7;
    vec2 p = 0.5 + d * k;
    float edge = smoothstep(0.6, 0.1, length(p - 0.5));
    vec3 tint = i == 0 ? vec3(1.0, 0.72, 0.45) : i == 1 ? vec3(0.45, 0.75, 1.0) : i == 2 ? vec3(1.0, 0.5, 0.3) : i == 3 ? vec3(0.5, 1.0, 0.75) : vec3(0.7, 0.55, 1.0);
    sum += split(p, d * (0.01 + 0.004 * float(i))) * edge * tint;
  }
  // The halo: light bent by the edge of the lens into a ring.
  vec2 a = d * vec2(uAspect, 1.0);
  vec2 h = normalize(-a + 1e-5) * 0.42 / vec2(uAspect, 1.0);
  float ring = smoothstep(0.2, 0.0, abs(length(a) - 0.42));
  return sum + split(vUv + h, h * 0.03) * ring * 0.7;
}

void main() {
  vec4 s = texture2D(uMap, vUv);
  vec3 light = s.rgb;
  float a = clamp(s.a, 0.0, 1.0);
  if (uGlow > 0.0) light = mix(light, texture2D(uGlowMap, vUv).rgb, uGlow);
  if (uFlare > 0.0) light += ghosts() * uFlare * 0.09;
  if (uStreak > 0.0) light += texture2D(uStreakMap, vUv).rgb * uStreak * vec3(0.55, 0.75, 1.25);
  // Light that spills past the edge of a cut-out scene brings its own coverage.
  if (uGlow + uFlare + uStreak > 0.0) a = max(a, clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0));
  vec3 c = a > 0.0 ? light / a : vec3(0.0);
  c *= exp2(uExposure);
  c = uTone < 0.5 ? srgb(clamp(neutral(c), 0.0, 1.0)) : uTone < 1.5 ? agx(c) : srgb(aces(c));
  gl_FragColor = vec4(c, 1.0) * a * uOpacity;
}`;

export interface DevelopSettings {
  tonemap: ToneMapName;
  exposure: number;
  glow: number;
  flare: number;
  streak: number;
  /** Null when the scene has no ink line; its alpha is then ordinary coverage. */
  ink: number | null;
  inkColor: string;
  paint: number;
  wash: number;
  paper: string;
}

/**
 * Buffers and passes shared by every 3D scene of a video; made on first use.
 */
export function createOptics(renderer: THREE.WebGLRenderer, width: number, height: number, floatType: THREE.TextureDataType) {
  const view = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const root = new THREE.Scene().add(quad);
  const plain = { depthTest: false, depthWrite: false, blending: THREE.NoBlending } as const;
  const shader = (fragmentShader: string, uniforms: Record<string, unknown>, blend: object = plain) => new THREE.ShaderMaterial({
    vertexShader: fullscreen, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), ...blend,
  });
  const draw = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => {
    quad.material = m;
    renderer.setRenderTarget(to);
    renderer.render(root, view);
  };
  const target = (w: number, h: number) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), { type: floatType, depthBuffer: false });

  const down = shader(downFragment, { uMap: null, uTexel: new THREE.Vector2(), uFirst: 0, uGain: 1 });
  const up = shader(upFragment, { uMap: null, uSide: null, uTexel: new THREE.Vector2(), uSpread: 0.6 });
  const streak = shader(streakFragment, { uMap: null, uSide: null, uTexel: 0, uMode: 0 });
  const develop = shader(developFragment, {
    uMap: null, uGlowMap: null, uGhostMap: null, uStreakMap: null, uOpacity: 1, uExposure: 0, uGlow: 0, uFlare: 0, uStreak: 0, uTone: 0, uAspect: width / height,
  }, { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });

  let pyramid: { small: THREE.WebGLRenderTarget[]; wide: THREE.WebGLRenderTarget[] } | null = null;
  let streaks: { down: THREE.WebGLRenderTarget[]; up: THREE.WebGLRenderTarget[] } | null = null;

  function scatter(source: THREE.Texture) {
    pyramid ??= {
      small: Array.from({ length: LEVELS }, (_, i) => target(width / 2 ** (i + 1), height / 2 ** (i + 1))),
      wide: Array.from({ length: LEVELS - 1 }, (_, i) => target(width / 2 ** (i + 1), height / 2 ** (i + 1))),
    };
    const { small, wide } = pyramid;
    let input = source;
    let size = { width, height };
    small.forEach((to, i) => {
      const u = down.uniforms;
      u.uMap!.value = input;
      (u.uTexel!.value as THREE.Vector2).set(1 / size.width, 1 / size.height);
      u.uFirst!.value = i === 0 ? 1 : 0;
      draw(down, to);
      input = to.texture;
      size = to;
    });
    for (let i = LEVELS - 2; i >= 0; i--) {
      const from = i === LEVELS - 2 ? small[i + 1]! : wide[i + 1]!;
      const u = up.uniforms;
      u.uMap!.value = from.texture;
      u.uSide!.value = small[i]!.texture;
      (u.uTexel!.value as THREE.Vector2).set(1 / from.width, 1 / from.height);
      draw(up, wide[i]!);
    }
    return pyramid;
  }

  function smear(source: THREE.Texture) {
    const h = height / 4;
    streaks ??= {
      down: Array.from({ length: STREAK_LEVELS }, (_, i) => target(width / 2 ** (i + 1), h)),
      up: Array.from({ length: STREAK_LEVELS - 1 }, (_, i) => target(width / 2 ** (i + 1), h)),
    };
    const u = streak.uniforms;
    let input = source;
    let w = width / 4;
    streaks.down.forEach((to, i) => {
      u.uMap!.value = input;
      // Never leave last frame's image here: it is the one being drawn to, and the GPU skips a draw that reads its own target.
      u.uSide!.value = source;
      u.uTexel!.value = 1 / w / 2;
      u.uMode!.value = i === 0 ? 0 : 1;
      draw(streak, to);
      input = to.texture;
      w = to.width;
    });
    for (let i = STREAK_LEVELS - 2; i >= 0; i--) {
      const from = i === STREAK_LEVELS - 2 ? streaks.down[i + 1]! : streaks.up[i + 1]!;
      u.uMap!.value = from.texture;
      u.uSide!.value = streaks.down[i]!.texture;
      u.uTexel!.value = 1 / from.width;
      u.uMode!.value = 2;
      draw(streak, streaks.up[i]!);
    }
    return streaks.up[0]!.texture;
  }

  // ---- depth, for contact shading and soft particles ----
  const wide = renderer.extensions.has('EXT_color_buffer_float');
  let linear: THREE.WebGLRenderTarget | null = null;
  /** From places in the picture to places in the depth texture, which is a pixel larger (see `buffer` in scene3d.ts). */
  const place = new THREE.Vector4(1, 1, 0, 0);
  const depthPass = shader(depthFragment, { uDepth: null, uNear: 0.1, uFar: 200 });
  const occlusion = shader(occlusionFragment, {
    uLinear: null, uProjection: new THREE.Vector4(), uSize: new THREE.Vector2(width, height), uRadius: 1, uStrength: 1, uTurn: 0, uFar: 200, uPlace: place,
  }, { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });

  // ---- ink and paint ----
  const unit = height / 1080;
  const line = shader(inkFragment, {
    uLinear: null, uSize: new THREE.Vector2(width, height), uProjection: new THREE.Vector4(), uWorld: new THREE.Matrix4(), uStrength: 1, uWidth: 1.6, uReach: 60, uFar: 200, uPlace: place,
  }, { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor });
  const flow = shader(flowFragment, { uMap: null, uTexel: new THREE.Vector2(1 / width, 1 / height) });
  const soften = shader(softenFragment, { uMap: null, uTexel: new THREE.Vector2() });
  const brush = shader(paintFragment, {
    uMap: null, uFlow: null, uSize: new THREE.Vector2(width, height), uRadius: 0, uWash: 1, uInked: 0, uAspect: width / height, uUnit: unit, uInk: new THREE.Color(), uPaper: new THREE.Color(),
  });
  let easel: { flow: THREE.WebGLRenderTarget; other: THREE.WebGLRenderTarget; picture: THREE.WebGLRenderTarget } | null = null;

  /** The picture as it would be drawn and painted. */
  function painted(source: THREE.Texture, settings: DevelopSettings): THREE.Texture {
    easel ??= { flow: target(width / 2, height / 2), other: target(width / 2, height / 2), picture: target(width, height) };
    flow.uniforms.uMap!.value = source;
    draw(flow, easel.flow);
    soften.uniforms.uMap!.value = easel.flow.texture;
    (soften.uniforms.uTexel!.value as THREE.Vector2).set(unit / easel.flow.width, 0);
    draw(soften, easel.other);
    soften.uniforms.uMap!.value = easel.other.texture;
    (soften.uniforms.uTexel!.value as THREE.Vector2).set(0, unit / easel.flow.height);
    draw(soften, easel.flow);
    const u = brush.uniforms;
    u.uMap!.value = source;
    u.uFlow!.value = easel.flow.texture;
    u.uRadius!.value = Math.min(1, Math.max(0, settings.paint)) * 10 * unit;
    u.uWash!.value = settings.wash;
    u.uInked!.value = settings.ink === null ? 0 : 1;
    (u.uInk!.value as THREE.Color).set(settings.inkColor);
    (u.uPaper!.value as THREE.Color).set(settings.paper);
    draw(brush, easel.picture);
    return easel.picture.texture;
  }

  return {
    /** Draws the ink line over `to`, into its alpha. */
    ink(to: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera, { strength, width: wide, reach }: { strength: number; width: number; reach: number }) {
      const p = camera.projectionMatrix.elements;
      const u = line.uniforms;
      u.uLinear!.value = linear!.texture;
      (u.uProjection!.value as THREE.Vector4).set(p[0]!, p[5]!, p[8]!, p[9]!);
      (u.uWorld!.value as THREE.Matrix4).copy(camera.matrixWorld);
      u.uStrength!.value = strength;
      u.uWidth!.value = (wide * height) / 1080;
      u.uReach!.value = reach;
      u.uFar!.value = camera.far;
      draw(line, to);
    },
    /** Copies the depth buffer into a texture that shaders can read (distance in scene units). */
    readDepth(depth: THREE.DepthTexture, camera: THREE.PerspectiveCamera, x: number, y: number) {
      place.set(width / (width + 1), height / (height + 1), x / (width + 1), y / (height + 1));
      linear ??= new THREE.WebGLRenderTarget(width + 1, height + 1, {
        type: wide ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      });
      depthPass.uniforms.uDepth!.value = depth;
      depthPass.uniforms.uNear!.value = camera.near;
      depthPass.uniforms.uFar!.value = camera.far;
      draw(depthPass, linear);
      return linear.texture;
    },
    /** Darkens `to` where surfaces meet; `turn` differs per sample so the pattern averages out. */
    occlude(to: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera, strength: number, radius: number, turn: number) {
      const p = camera.projectionMatrix.elements;
      const u = occlusion.uniforms;
      u.uLinear!.value = linear!.texture;
      (u.uProjection!.value as THREE.Vector4).set(p[0]!, p[5]!, p[8]!, p[9]!);
      u.uRadius!.value = radius;
      u.uStrength!.value = strength;
      u.uTurn!.value = turn;
      u.uFar!.value = camera.far;
      draw(occlusion, to);
    },
    /** Turns linear light into the picture and lays it over `to`. */
    develop(source: THREE.Texture, to: THREE.WebGLRenderTarget, settings: DevelopSettings, opacity: number) {
      const u = develop.uniforms;
      if (settings.ink !== null || settings.paint > 0) source = painted(source, settings);
      if (settings.glow > 0 || settings.flare > 0 || settings.streak > 0) {
        const { small, wide } = scatter(source);
        u.uGlowMap!.value = wide[0]!.texture;
        u.uGhostMap!.value = small[2]!.texture;
        if (settings.streak > 0) u.uStreakMap!.value = smear(small[1]!.texture);
      }
      u.uMap!.value = source;
      u.uGlow!.value = settings.glow;
      u.uFlare!.value = settings.flare;
      u.uStreak!.value = settings.streak;
      u.uExposure!.value = settings.exposure;
      u.uTone!.value = Math.max(0, TONEMAPS.indexOf(settings.tonemap));
      u.uOpacity!.value = opacity;
      draw(develop, to);
    },
  };
}

export type Optics = ReturnType<typeof createOptics>;
