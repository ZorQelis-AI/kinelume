// GLSL for the compositor. 2D is blended the way browsers blend (in sRGB), so HTML looks as authored.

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

export const planeFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity, uBlur, uGlow, uReveal, uHeight, uScale;
uniform vec4 uClip;
uniform vec2 uTexel, uSpan;
varying vec2 vUv;

vec4 soft(float radius) {
  // A negative mip bias keeps text crisp when a photograph is shown slightly smaller than it was taken.
  vec4 result = texture2D(uMap, vUv, -0.6);
  if (radius >= 0.5) {
    float lod = log2(max(1.0, radius / 3.0));
    vec4 sum = textureLod(uMap, vUv, lod);
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 2.39996;
      float r = sqrt((float(i) + 0.5) / 16.0) * radius;
      sum += textureLod(uMap, vUv + vec2(cos(a), sin(a)) * r * uTexel, lod);
    }
    result = sum / 17.0;
  }
  return result;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y) / uScale;
  if (uClip.z >= 0.0 && (px.x < uClip.x || px.y < uClip.y || px.x > uClip.x + uClip.z || px.y > uClip.y + uClip.w)) discard;
  vec4 color = soft(uBlur);
  if (uGlow > 0.0) color += soft(uGlow * 2.0) * min(1.0, uGlow / 14.0);
  if (uReveal < 1.0) color *= smoothstep(0.0, 0.1, uReveal * 1.1 - (vUv.x - uSpan.x) / uSpan.y);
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
uniform float uProgress, uType, uAspect;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float p = uProgress;
  vec4 a = texture2D(uFrom, vUv), b = texture2D(uTo, vUv), color;
  if (uType < 0.5) color = mix(a, b, p);
  else if (uType < 1.5) color = p < 0.5 ? mix(a, vec4(uColor, 1.0), p * 2.0) : mix(vec4(uColor, 1.0), b, p * 2.0 - 1.0);
  else if (uType < 2.5) color = mix(a, b, smoothstep(-0.04, 0.04, p * 1.4 - 0.04 - (vUv.x + (1.0 - vUv.y) * 0.3)));
  else if (uType < 3.5) {
    color = vUv.x < 1.0 - p ? texture2D(uFrom, vUv + vec2(p, 0.0)) : texture2D(uTo, vUv - vec2(1.0 - p, 0.0));
  } else if (uType < 4.5) {
    vec4 za = texture2D(uFrom, (vUv - 0.5) / (1.0 + p * 0.35) + 0.5);
    vec4 zb = texture2D(uTo, (vUv - 0.5) / (1.18 - p * 0.18) + 0.5);
    color = mix(za, zb, smoothstep(0.15, 0.85, p));
  } else {
    float d = length((vUv - 0.5) * vec2(uAspect, 1.0));
    float r = p * (length(vec2(uAspect, 1.0)) * 0.5 + 0.03);
    color = mix(a, b, smoothstep(r + 0.01, r - 0.01, d));
  }
  gl_FragColor = color;
}`;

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
uniform float uBloom, uGrain, uVignette, uAberration, uExposure, uContrast, uSaturation, uTemperature, uSeed, uAspect, uTransparent;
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
  c *= exp2(uExposure);
  c = (c - 0.5) * (1.0 + uContrast) + 0.5;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.0 + uSaturation);
  c *= vec3(1.0 + 0.08 * uTemperature, 1.0, 1.0 - 0.08 * uTemperature);
  c *= 1.0 - uVignette * smoothstep(0.35, 0.95, length(d * vec2(uAspect, 1.0)) / length(vec2(uAspect, 1.0)) * 2.0);
  c += (film(gl_FragCoord.xy + uSeed * 61.0) + film(gl_FragCoord.xy + uSeed * 61.0 + 311.0) - 1.0) * 0.75 * uGrain;
  c += (film(gl_FragCoord.xy + 17.0) - 0.5) / 255.0;
  gl_FragColor = vec4(c * step(0.0001, a), a);
}`;

/**
 * Packs the finished frame (sRGB, 8-bit) into I420 for the video encoder: BT.709 matrix, limited range (16-235), with
 * chroma averaged over each 2x2 block. The target is ceil(W/4) texels wide and 2H rows tall; each texel holds four
 * consecutive samples. Rows [0, H) are Y, [H, 1.5H) are U and [1.5H, 2H) are V, one plane row per target row, so a
 * single readPixels returns a buffer whose planes are found by offset and stride. Row 0 is the top of the picture.
 */
export const yuvFragment = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uSize;
vec3 at(vec2 p) { return texture2D(uMap, vec2(p.x / uSize.x, 1.0 - p.y / uSize.y)).rgb; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float Y(float x, float y) { return x < uSize.x ? (16.0 + 219.0 * luma(at(vec2(x + 0.5, y + 0.5)))) / 255.0 : 0.0; }
float C(float x, float y, float u) {
  if (x >= uSize.x * 0.5) return 0.0;
  vec3 c = at(vec2(2.0 * x + 1.0, 2.0 * y + 1.0));
  float l = luma(c);
  float d = u > 0.5 ? (c.b - l) / 1.8556 : (c.r - l) / 1.5748;
  return (128.0 + 224.0 * d) / 255.0;
}
void main() {
  float x = floor(gl_FragCoord.x) * 4.0;
  float row = floor(gl_FragCoord.y);
  float h = uSize.y;
  if (row < h) {
    gl_FragColor = vec4(Y(x, row), Y(x + 1.0, row), Y(x + 2.0, row), Y(x + 3.0, row));
  } else {
    float u = row < h * 1.5 ? 1.0 : 0.0;
    float y = row - (u > 0.5 ? h : h * 1.5);
    gl_FragColor = vec4(C(x, y, u), C(x + 1.0, y, u), C(x + 2.0, y, u), C(x + 3.0, y, u));
  }
}`;

export const copyFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity;
varying vec2 vUv;
void main() { gl_FragColor = texture2D(uMap, vUv) * uOpacity; }`;

/** Adds one sample of a 3D scene. Light too bright for the buffer arrives as infinity, which would spread as black dots. */
export const gatherFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uMap, vUv);
  gl_FragColor = clamp(c, 0.0, 8192.0) * uOpacity;
}`;
