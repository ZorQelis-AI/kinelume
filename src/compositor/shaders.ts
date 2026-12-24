// GLSL for the compositor. 2D is blended the way browsers blend (in sRGB), so HTML looks as authored.
import { GRADE_VECTORS, gradeGLSL } from '../shared/grade';

export const fullscreen = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const planeVertex = /* glsl */ `
uniform mat4 uModel;
uniform vec4 uRect;
uniform vec2 uSize;
uniform float uDistance;
uniform float uGrow;
varying vec2 vUv;
void main() {
  vec2 local = position.xy * (uRect.zw + 2.0 * uGrow) - uGrow;
  vUv = local / uRect.zw;
  vec4 p = uModel * vec4(uRect.xy + local, 0.0, 1.0);
  vec2 c = uSize * 0.5;
  float w = (uDistance - p.z) / uDistance;
  gl_Position = vec4((p.x - c.x) / c.x, -(p.y - c.y) / c.y, 0.0, w);
}`;

/** Boxes that can cut one element off (see `Clip`). */
export const CLIPS = 3;

export const planeFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity, uBlur, uGlow, uReveal;
uniform vec2 uTexel, uSpan, uResolution;
uniform int uClips;
uniform mat3 uClipFrom[${CLIPS}];
uniform vec4 uClipRect[${CLIPS}], uClipRadii[${CLIPS}];
uniform vec4 uGrade[${GRADE_VECTORS}];
varying vec2 vUv;
${gradeGLSL}

// Four taps spread over the texels that one pixel covers. At one texel per pixel they fall together and the photograph is
// shown exactly as it was taken.
vec4 crisp() {
  vec2 dx = dFdx(vUv), dy = dFdy(vUv);
  float fx = length(dx / uTexel), fy = length(dy / uTexel);
  float lod = max(0.0, log2(max(max(fx, fy), 1e-4) * 0.5));
  dx *= max(0.0, 0.5 - 0.5 / max(fx, 1e-4));
  dy *= max(0.0, 0.5 - 0.5 / max(fy, 1e-4));
  return 0.25 * (textureLod(uMap, vUv + dx + dy, lod) + textureLod(uMap, vUv + dx - dy, lod) + textureLod(uMap, vUv - dx + dy, lod) + textureLod(uMap, vUv - dx - dy, lod));
}

vec4 soft(float radius) {
  float lod = log2(max(1.0, radius / 3.0));
  vec4 sum = textureLod(uMap, vUv, lod);
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996;
    float r = sqrt((float(i) + 0.5) / 16.0) * radius;
    sum += textureLod(uMap, vUv + vec2(cos(a), sin(a)) * r * uTexel, lod);
  }
  return sum / 17.0;
}

// How much of this pixel is inside a clipping box, measured in the box's own space, wherever the box has moved to.
float inside(mat3 from, vec4 rect, vec4 radii) {
  vec3 q = from * vec3(gl_FragCoord.xy / uResolution * 2.0 - 1.0, 1.0);
  vec2 p = q.xy / q.z - rect.xy - rect.zw * 0.5;
  float r = p.y < 0.0 ? (p.x < 0.0 ? radii.x : radii.y) : (p.x < 0.0 ? radii.w : radii.z);
  vec2 d = abs(p) - rect.zw * 0.5 + r;
  float outside = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
  return clamp(0.5 - outside / max(fwidth(outside), 1e-5), 0.0, 1.0);
}

void main() {
  vec4 color = crisp();
  if (uBlur >= 0.5) color = soft(uBlur);
  if (uGlow > 0.0) color += soft(uGlow * 2.0) * min(1.0, uGlow / 14.0);
  if (uReveal < 1.0) color *= smoothstep(0.0, 0.1, uReveal * 1.1 - (vUv.x - uSpan.x) / uSpan.y);
  for (int i = 0; i < ${CLIPS}; i++) if (i < uClips) color *= inside(uClipFrom[i], uClipRect[i], uClipRadii[i]);
  if (uGrade[4].w > 0.5 && color.a > 0.0) color.rgb = graded(color.rgb / color.a, uGrade) * color.a;
  gl_FragColor = color * uOpacity;
}`;

const noise = /* glsl */ `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; } return v; }`;

export const backdropFragment = /* glsl */ `
uniform float uTime, uType, uIntensity, uAspect;
uniform vec3 uColors[3];
varying vec2 vUv;
${noise}
void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  vec2 p = vec2((uv.x - 0.5) * uAspect, uv.y - 0.5);
  vec3 color = uColors[0];
  if (uType < 0.5) {
    float a = uTime * 0.18;
    float g = dot(p, vec2(cos(a), sin(a))) * 0.8 + 0.5;
    color = mix(uColors[0], mix(uColors[1], uColors[2], smoothstep(0.45, 1.1, g)), smoothstep(0.0, 1.1, g) * 0.55 * uIntensity);
  } else if (uType < 1.5) {
    float t = uTime * 0.09;
    vec2 q = p * 1.5 + vec2(fbm(p * 1.3 + t), fbm(p * 1.3 - t + 4.0)) * 1.4;
    float one = smoothstep(0.42, 0.95, fbm(q + vec2(t, -t)));
    float two = smoothstep(0.45, 0.98, fbm(q * 1.2 - vec2(t * 1.4, t) + 9.0));
    color += (uColors[1] - color) * one * 0.55 * uIntensity;
    color += uColors[2] * two * 0.3 * uIntensity;
    color *= 1.0 - 0.35 * dot(p, p);
  } else if (uType < 2.5) {
    float horizon = 0.12;
    float y = p.y - horizon;
    color = mix(color, uColors[2] * 0.35, exp(-abs(y) * 9.0) * uIntensity);
    if (y > 0.0) {
      float z = 0.35 / y;
      vec2 g = vec2(p.x * z, z + uTime * 0.6) * 4.0;
      vec2 line = smoothstep(vec2(0.0), fwidth(g) * 1.6, abs(fract(g - 0.5) - 0.5));
      color += uColors[1] * (1.0 - min(line.x, line.y)) * smoothstep(0.0, 0.3, y) * uIntensity;
    }
  } else {
    vec2 light = vec2(sin(uTime * 0.35) * 0.12, -0.55);
    float d = length((p - light) * vec2(0.8, 0.75));
    color += uColors[1] * exp(-d * d * 3.2) * 0.55 * uIntensity;
    color += uColors[2] * exp(-length(p - vec2(0.0, 0.62)) * 4.0) * 0.2 * uIntensity;
  }
  gl_FragColor = vec4(color, 1.0);
}`;

export const particleVertex = /* glsl */ `
attribute vec4 seed;
uniform float uTime, uType, uSize, uSpeed, uScale;
uniform vec2 uComp;
uniform vec3 uColors[3];
varying vec4 vColor;
varying float vAngle, vShape;
void main() {
  vec2 p; float size; float alpha = 1.0; vShape = 0.0; vAngle = 0.0;
  float t = uTime;
  if (uType < 0.5) {
    p = vec2(fract(seed.x + sin(t * 0.12 + seed.z * 6.28) * 0.02), fract(seed.y - t * uSpeed * (0.012 + 0.03 * seed.w))) * uComp;
    size = 2.0 + 6.0 * seed.z * seed.z; alpha = 0.25 + 0.45 * abs(sin(t * (0.6 + seed.w) + seed.x * 9.0));
  } else if (uType < 1.5) {
    p = vec2(fract(seed.x + t * uSpeed * 0.008 * (seed.z - 0.5)), fract(seed.y - t * uSpeed * 0.01 * seed.w)) * uComp;
    size = 30.0 + 150.0 * seed.z * seed.z; alpha = 0.05 + 0.13 * seed.w; vShape = 1.0;
  } else if (uType < 2.5) {
    float life = max(0.0, t - seed.w * 0.7);
    p = vec2(seed.x * uComp.x + sin(life * 3.0 + seed.z * 6.28) * 50.0, -40.0 - seed.y * 260.0 + life * uSpeed * (260.0 + 340.0 * seed.z));
    size = 12.0 + 14.0 * seed.y; vShape = 2.0; vAngle = life * (3.0 + seed.z * 6.0) + seed.x * 6.28;
    alpha = step(0.001, life);
  } else {
    float life = t * uSpeed;
    float a = seed.x * 6.2832, v = 120.0 + 900.0 * seed.y;
    float k = (1.0 - exp(-2.2 * life)) / 2.2;
    p = uComp * 0.5 + vec2(cos(a), sin(a)) * v * k + vec2(0.0, 140.0 * life * life);
    size = 3.0 + 7.0 * seed.z; alpha = step(0.001, life) * max(0.0, 1.0 - life / (0.8 + seed.w * 1.4));
  }
  int index = int(min(2.0, floor(seed.w * 3.0)));
  vColor = vec4(index == 0 ? uColors[0] : index == 1 ? uColors[1] : uColors[2], alpha);
  gl_PointSize = size * uSize * uScale;
  gl_Position = vec4(p.x / uComp.x * 2.0 - 1.0, 1.0 - p.y / uComp.y * 2.0, 0.0, 1.0);
}`;

export const particleFragment = /* glsl */ `
varying vec4 vColor;
varying float vAngle, vShape;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a;
  if (vShape > 1.5) {
    p = mat2(cos(vAngle), -sin(vAngle), sin(vAngle), cos(vAngle)) * p;
    a = step(abs(p.x), 0.34) * step(abs(p.y), 0.34 * abs(cos(vAngle * 1.7)) + 0.04);
  } else if (vShape > 0.5) {
    a = smoothstep(0.5, 0.36, length(p));
  } else {
    a = smoothstep(0.5, 0.05, length(p));
  }
  a *= vColor.a;
  gl_FragColor = vec4(vColor.rgb * a, a);
}`;

export const transitionFragment = /* glsl */ `
uniform sampler2D uFrom, uTo;
uniform float uProgress, uType, uAspect, uSeed;
uniform vec2 uDirection;
uniform vec3 uColor;
varying vec2 vUv;
float rnd(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + vec2(1, 1)), f.x), f.y);
}
// Both pictures side by side along the direction of travel, moved by m (0 shows the first, 1 the second).
vec4 pan(vec2 uv, float m) {
  vec2 q = uv - uDirection * m;
  bool gone = any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0)));
  return gone ? texture2D(uTo, clamp(q + uDirection, 0.0, 1.0)) : texture2D(uFrom, q);
}
void main() {
  float p = uProgress;
  vec2 uv = vUv, turned = vec2(uDirection.y, -uDirection.x);
  float along = dot(uv - 0.5, uDirection) + 0.5, across = dot(uv - 0.5, turned) + 0.5;
  vec4 a = texture2D(uFrom, uv), b = texture2D(uTo, uv), color;
  if (uType < 0.5) color = mix(a, b, p);
  else if (uType < 1.5) color = p < 0.5 ? mix(a, vec4(uColor, 1.0), p * 2.0) : mix(vec4(uColor, 1.0), b, p * 2.0 - 1.0);
  else if (uType < 2.5) color = mix(a, b, smoothstep(-0.04, 0.04, p * 1.4 - 0.04 - (along + across * 0.3)));
  else if (uType < 3.5) color = pan(uv, p);
  else if (uType < 4.5) {
    vec4 za = texture2D(uFrom, (uv - 0.5) / (1.0 + p * 0.35) + 0.5);
    vec4 zb = texture2D(uTo, (uv - 0.5) / (1.18 - p * 0.18) + 0.5);
    color = mix(za, zb, smoothstep(0.15, 0.85, p));
  } else if (uType < 5.5) {
    float d = length((uv - 0.5) * vec2(uAspect, 1.0));
    float r = p * (length(vec2(uAspect, 1.0)) * 0.5 + 0.03);
    color = mix(a, b, smoothstep(r + 0.01, r - 0.01, d));
  } else if (uType < 6.5) {
    // slide: the new picture comes in over the old one, which gives way a little and darkens at its edge.
    float left = 1.0 - along - (1.0 - p); // how far the coming edge has passed this place
    vec4 under = texture2D(uFrom, clamp(uv - uDirection * p * 0.25, 0.0, 1.0));
    under.rgb *= 1.0 - 0.2 * p - 0.45 * p * exp(left * 14.0);
    color = left > 0.0 ? texture2D(uTo, clamp(uv + uDirection * (1.0 - p), 0.0, 1.0)) : under;
  } else if (uType < 7.5) {
    // blur: out of focus, across, and back into focus. Points on a sunflower give an even disc.
    float r = 0.055 * sin(p * 3.14159265), turn = rnd(gl_FragCoord.xy) * 6.2831853;
    vec4 sa = vec4(0.0), sb = vec4(0.0);
    for (int i = 0; i < 40; i++) {
      float k = (float(i) + 0.5) / 40.0, t = float(i) * 2.39996323 + turn;
      vec2 o = vec2(cos(t) / uAspect, sin(t)) * sqrt(k) * r;
      sa += texture2D(uFrom, clamp(uv + o, 0.0, 1.0)); sb += texture2D(uTo, clamp(uv + o, 0.0, 1.0));
    }
    color = mix(sa, sb, smoothstep(0.3, 0.7, p)) / 40.0;
  } else if (uType < 8.5) {
    // whip: a fast pan, smeared along its way by its own speed.
    float speed = 0.22 * sin(p * 3.14159265), shift = rnd(gl_FragCoord.xy) - 0.5;
    color = vec4(0.0);
    for (int i = 0; i < 32; i++) color += pan(uv, clamp(p + ((float(i) + 0.5 + shift) / 32.0 - 0.5) * speed, 0.0, 1.0));
    color /= 32.0;
  } else if (uType < 9.5) {
    // dissolve: eats through the picture in patches.
    vec2 q = uv * vec2(uAspect, 1.0);
    float n = cloud(q * 5.0) * 0.55 + cloud(q * 13.0) * 0.3 + cloud(q * 37.0) * 0.15;
    color = mix(a, b, smoothstep(n - 0.03, n + 0.03, p * 1.1 - 0.05));
  } else if (uType < 10.5) {
    // glitch: rows and blocks jump aside, the colours come apart.
    float much = sin(p * 3.14159265);
    float row = floor(uv.y * 24.0), wide = floor(uv.y * 5.0 + rnd(vec2(uSeed, 7.0)) * 5.0);
    float jump = (rnd(vec2(row, uSeed)) - 0.5) * step(0.62, rnd(vec2(row, uSeed + 3.0))) * 0.24 + (rnd(vec2(wide, uSeed + 9.0)) - 0.5) * step(0.7, rnd(vec2(wide, uSeed + 5.0))) * 0.4;
    vec2 q = vec2(fract(uv.x + jump * much), uv.y), apart = vec2(0.014 * much, 0.0);
    bool later = rnd(vec2(floor(uv.y * 9.0), uSeed + 11.0)) < smoothstep(0.2, 0.8, p);
    vec4 r = later ? texture2D(uTo, clamp(q + apart, 0.0, 1.0)) : texture2D(uFrom, clamp(q + apart, 0.0, 1.0));
    vec4 g = later ? texture2D(uTo, q) : texture2D(uFrom, q);
    vec4 l = later ? texture2D(uTo, clamp(q - apart, 0.0, 1.0)) : texture2D(uFrom, clamp(q - apart, 0.0, 1.0));
    color = p <= 0.0 ? a : p >= 1.0 ? b : vec4(r.r, g.g, l.b, max(g.a, max(r.a, l.a)));
  } else if (uType < 11.5) {
    // ripple: a ring runs outwards and leaves the new picture behind it.
    vec2 d = (uv - 0.5) * vec2(uAspect, 1.0);
    float far = length(d), edge = p * (length(vec2(uAspect, 1.0)) * 0.5 + 0.35) - 0.15, ring = far - edge;
    vec2 bend = (far > 0.0 ? d / far : vec2(0.0)) / vec2(uAspect, 1.0) * sin(ring * 46.0) * exp(-ring * ring * 70.0) * 0.028 * sin(clamp(p, 0.0, 1.0) * 3.14159265);
    color = mix(texture2D(uTo, clamp(uv + bend, 0.0, 1.0)), texture2D(uFrom, clamp(uv + bend, 0.0, 1.0)), smoothstep(-0.03, 0.03, ring));
  } else if (uType < 12.5) {
    float slat = fract(along * 9.0), late = floor(along * 9.0) / 9.0 * 0.35;
    color = mix(a, b, smoothstep(-0.02, 0.02, clamp((p - late) / 0.65, 0.0, 1.0) * 1.04 - 0.02 - slat));
  } else {
    // clock: a hand turns from the top.
    vec2 d = (uv - 0.5) * vec2(uAspect, 1.0);
    float turn = fract(atan(d.x, d.y) / 6.2831853 + 1.0), soft = 0.002 / max(0.02, length(d));
    color = p <= 0.0 ? a : p >= 1.0 ? b : mix(a, b, smoothstep(turn - soft, turn + soft, p));
  }
  gl_FragColor = color;
}`;

/** A transition written for gl-transitions.com: the names it expects, around the project's own function. */
export const broughtTransition = (source: string) => /* glsl */ `
uniform sampler2D uFrom, uTo;
uniform float progress, ratio;
varying vec2 vUv;
vec4 getFromColor(vec2 uv) { return texture2D(uFrom, clamp(uv, 0.0, 1.0)); }
vec4 getToColor(vec2 uv) { return texture2D(uTo, clamp(uv, 0.0, 1.0)); }
${source.replace(/^\s*(precision\s+\w+\s+float|uniform\s+float\s+(progress|ratio))\s*;.*$/gm, '')}
void main() { gl_FragColor = progress <= 0.0 ? getFromColor(vUv) : progress >= 1.0 ? getToColor(vUv) : transition(vUv); }`;

/** The uniforms of such a shader, at the defaults its comments give: `uniform float size; // = 0.2`. */
export function uniformsOf(source: string): Record<string, number | boolean | number[]> {
  const out: Record<string, number | boolean | number[]> = {};
  // Both ways of writing a default are in use: `size; // = 0.2` and `size /* = 0.2 */;`.
  for (const [, type, name, inside, after] of source.matchAll(/^\s*uniform\s+(float|int|bool|vec2|vec3|vec4|ivec2)\s+(\w+)\s*(?:\/\*\s*=([^*]*)\*\/)?\s*;[ \t]*(?:\/\/\s*=\s*([^;\n]*))?/gm)) {
    const note = inside ?? after ?? '';
    if (name === 'progress' || name === 'ratio') continue;
    const values = (note.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi) ?? []).map(Number);
    const size = Number(/\d/.exec(type!)?.[0] ?? 1);
    // "vec3(1.0)" names its type first.
    const given = /vec\d\s*\(/.test(note) ? values.slice(1) : values;
    out[name!] = type === 'bool' ? /true/.test(note) : size === 1 ? given[0] ?? 0 : Array.from({ length: size }, (_, i) => given[i] ?? given[0] ?? 0);
  }
  return out;
}

export const brightFragment = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(uMap, vUv).rgb;
  float level = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(0.55, 0.95, level), 1.0);
}`;

export const blurFragment = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec3 sum = texture2D(uMap, vUv).rgb * 0.227;
  sum += (texture2D(uMap, vUv + uStep * 1.385).rgb + texture2D(uMap, vUv - uStep * 1.385).rgb) * 0.316;
  sum += (texture2D(uMap, vUv + uStep * 3.231).rgb + texture2D(uMap, vUv - uStep * 3.231).rgb) * 0.070;
  gl_FragColor = vec4(sum, 1.0);
}`;

export const postFragment = /* glsl */ `
uniform sampler2D uMap, uBloom1, uBloom2, uBloom3;
uniform float uBloom, uGrain, uVignette, uAberration, uExposure, uContrast, uSaturation, uTemperature, uSeed, uAspect, uTransparent, uLutAmount, uLutSize, uHalation, uLetterbox;
uniform vec4 uGrade[${GRADE_VECTORS}];
${gradeGLSL}
uniform highp sampler3D uLut;
varying vec2 vUv;
// Even noise for whole pixel coordinates (Dave Hoskins); simpler hashes leave a visible weave on flat areas.
float film(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 d = vUv - 0.5;
  vec2 shift = d * dot(d, d) * uAberration * 0.03;
  vec4 base = texture2D(uMap, vUv);
  vec3 c = vec3(texture2D(uMap, vUv + shift).r, base.g, texture2D(uMap, vUv - shift).b);
  // A transparent video keeps the composite's alpha; effects work on the colour without it (straight alpha out).
  float a = 1.0;
  if (uTransparent > 0.5) {
    a = clamp(base.a, 0.0, 1.0);
    c = a > 0.0 ? c / a : vec3(0.0);
  }
  c += (texture2D(uBloom1, vUv).rgb + texture2D(uBloom2, vUv).rgb + texture2D(uBloom3, vUv).rgb) * uBloom * 0.45;
  if (uHalation > 0.0) { vec3 h = texture2D(uBloom2, vUv).rgb * 0.6 + texture2D(uBloom3, vUv).rgb; c += vec3(1.0, 0.22, 0.05) * max(max(h.r, h.g), h.b) * uHalation * 0.5; }
  c *= exp2(uExposure);
  c = (c - 0.5) * (1.0 + uContrast) + 0.5;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.0 + uSaturation);
  c *= vec3(1.0 + 0.08 * uTemperature, 1.0, 1.0 - 0.08 * uTemperature);
  if (uGrade[4].w > 0.5) c = graded(c, uGrade);
  if (uLutAmount > 0.0) c = mix(c, texture(uLut, clamp(c, 0.0, 1.0) * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize).rgb, uLutAmount);
  c *= 1.0 - uVignette * smoothstep(0.35, 0.95, length(d * vec2(uAspect, 1.0)) / length(vec2(uAspect, 1.0)) * 2.0);
  c += (film(gl_FragCoord.xy + uSeed * 61.0) + film(gl_FragCoord.xy + uSeed * 61.0 + 311.0) - 1.0) * 0.75 * uGrain;
  c += (film(gl_FragCoord.xy + 17.0) - 0.5) / 255.0;
  // The bars are black: no grain, no glow.
  if (uLetterbox > 0.0) { vec2 keep = vec2(uLetterbox < uAspect ? uLetterbox / uAspect : 1.0, uLetterbox > uAspect ? uAspect / uLetterbox : 1.0) * 0.5; c *= step(abs(d.x), keep.x) * step(abs(d.y), keep.y); }
  gl_FragColor = vec4(c * step(0.0001, a), a);
}`;

/**
 * Packs the finished frame (sRGB, 8-bit) into I420 for the video encoder: BT.709 matrix, limited range (16-235). Each
 * texel of the target holds four consecutive bytes of the picture as an encoder expects it: all of Y, then U, then V,
 * in rows `uStride` bytes long (chroma rows are half that), the top row of the picture first. One read of the target
 * is a finished frame. Chroma sits where H.264 puts it, level with the left of each pair of pixels and halfway between
 * the rows, so colours do not shift against edges.
 */
export const yuvFragment = /* glsl */ `
uniform sampler2D uMap;
uniform ivec2 uSize;
uniform int uStride;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float bright(int x, int y) {
  if (x >= uSize.x) return 16.0 / 255.0;
  return (16.0 + 219.0 * luma(texelFetch(uMap, ivec2(x, uSize.y - 1 - y), 0).rgb)) / 255.0;
}
float tint(int i) {
  int wide = uStride / 2, plane = wide * (uSize.y / 2);
  bool blue = i < plane;
  if (!blue) i -= plane;
  int y = i / wide, x = i - y * wide;
  if (x * 2 >= uSize.x || y * 2 >= uSize.y) return 128.0 / 255.0;
  vec2 at = vec2(float(x * 2), float(uSize.y) - float(y * 2 + 1)) / vec2(uSize);
  vec3 c = 0.5 * (texture2D(uMap, at).rgb + texture2D(uMap, at + vec2(1.0 / float(uSize.x), 0.0)).rgb);
  float d = blue ? (c.b - luma(c)) / 1.8556 : (c.r - luma(c)) / 1.5748;
  return (128.0 + 224.0 * d) / 255.0;
}
void main() {
  int x = int(gl_FragCoord.x) * 4, row = int(gl_FragCoord.y);
  if (row < uSize.y) gl_FragColor = vec4(bright(x, row), bright(x + 1, row), bright(x + 2, row), bright(x + 3, row));
  else {
    int i = (row - uSize.y) * uStride + x;
    gl_FragColor = vec4(tint(i), tint(i + 1), tint(i + 2), tint(i + 3));
  }
}`;

export const copyFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity;
varying vec2 vUv;
void main() { gl_FragColor = texture2D(uMap, vUv) * uOpacity; }`;
