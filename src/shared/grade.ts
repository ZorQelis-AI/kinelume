// Colour grading, as colourists do it: exposure and contrast, three wheels for the dark, middle and bright parts, rolls
// for shadows and highlights, white balance, and one colour at a time. One small shader does it for a whole picture and
// for a single clip.

export type Triple = [red: number, green: number, blue: number];
export interface Grade {
  /** Stops. */
  exposure?: number;
  /** -1 to 1, around `pivot` (default 0.42: middle grey stays where it is). */
  contrast?: number;
  pivot?: number;
  /** -1 (grey) to 1. */
  saturation?: number;
  /** Like saturation, but mostly for pale colours: skin and strong colours are spared. */
  vibrance?: number;
  /** Warm (1) or cool (-1), and towards magenta (1) or green (-1). */
  temperature?: number;
  tint?: number;
  /** Degrees. */
  hue?: number;
  /** Lighter or darker shadows and highlights, -1 to 1. */
  shadows?: number;
  highlights?: number;
  /** The wheels: what is added to black (0), the bend of the middle (1), what white is multiplied by (1). A number is all three colours. */
  lift?: number | Triple;
  gamma?: number | Triple;
  gain?: number | Triple;
  /** Changes one colour and leaves the others: greener leaves, a calmer red, a bluer sky. */
  only?: { color: string; /** How far around it, in degrees of the colour circle (default 28). */ range?: number; saturation?: number; hue?: number; exposure?: number };
}
const NUMBERS = ['exposure', 'contrast', 'pivot', 'saturation', 'vibrance', 'temperature', 'tint', 'hue', 'shadows', 'highlights'], WHEELS = ['lift', 'gamma', 'gain'];
/** What is wrong with a grade, in words; null when nothing is. */
export function gradeProblem(grade: unknown): string | null {
  if (grade === undefined || grade === null) return null;
  if (typeof grade !== 'object' || Array.isArray(grade)) return `is ${JSON.stringify(grade)}, not a set of changes like { exposure: 0.3 }`;
  const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  for (const [name, v] of Object.entries(grade)) {
    if (v === undefined) continue;
    if (NUMBERS.includes(name)) { if (!number(v)) return `has ${name} ${JSON.stringify(v)}: use a number`; } else if (WHEELS.includes(name)) {
      if (!number(v) && !(Array.isArray(v) && v.length === 3 && v.every(number))) return `has ${name} ${JSON.stringify(v)}: use a number, or [red, green, blue]`;
    } else if (name === 'only') {
      const { color, ...rest } = (v ?? {}) as Record<string, unknown>;
      if (typeof color !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) return `changes only the colour ${JSON.stringify(color)}: write it as #rrggbb`;
      for (const [key, value] of Object.entries(rest)) if (!['range', 'saturation', 'hue', 'exposure'].includes(key) || !number(value)) return `has only.${key} ${JSON.stringify(value)}: use numbers for range, saturation, hue and exposure`;
    } else return `has no "${name}": it takes ${[...NUMBERS, ...WHEELS, 'only'].join(', ')}`;
  }
  return null;
}
export const GRADE_VECTORS = 7;

const three = (v: number | Triple | undefined, plain: number): Triple => (v === undefined ? [plain, plain, plain] : typeof v === 'number' ? [v, v, v] : v);
/** A colour's place on the circle, in turns. */
function hueOf(hex: string) {
  const n = parseInt(hex.replace('#', '').replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3'), 16), [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255], hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
  if (!d) return 0;
  return (((hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d) / 6) % 1 + 1) % 1;
}
/** The numbers the shader takes: seven groups of four. The last of them says whether there is anything to do. */
export function gradeNumbers(g: Grade | undefined | null): number[] {
  if (!g) return Array(GRADE_VECTORS * 4).fill(0).map((_, i) => ([8 + 3].includes(i) ? 0.42 : i >= 12 && i < 15 ? 1 : i >= 16 && i < 19 ? 1 : 0));
  const lift = three(g.lift, 0), gamma = three(g.gamma, 1), gain = three(g.gain, 1);
  return [
    g.exposure ?? 0, g.contrast ?? 0, g.saturation ?? 0, g.vibrance ?? 0,
    g.temperature ?? 0, g.tint ?? 0, g.shadows ?? 0, g.highlights ?? 0,
    ...lift, g.pivot ?? 0.42,
    ...gamma, ((g.hue ?? 0) * Math.PI) / 180,
    ...gain, 1,
    g.only ? hueOf(g.only.color) : 0, (g.only?.range ?? 28) / 360, g.only ? 1 : 0, 0,
    g.only?.saturation ?? 0, (g.only?.hue ?? 0) / 360, g.only?.exposure ?? 0, 0,
  ];
}
/** A grade part of the way between two (for a transition). */
export const mixGrades = (a: number[], b: number[], t: number) => a.map((v, i) => (i === 19 ? Math.max(v, b[i]!) : i === 20 ? (b[22]! > a[22]! ? b[i]! : v) : v + (b[i]! - v) * t));

export const gradeGLSL = /* glsl */ `
vec3 gHsv(vec3 c) { vec4 k = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0); vec4 p = mix(vec4(c.bg, k.wz), vec4(c.gb, k.xy), step(c.b, c.g)); vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y); return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-6)), d / (q.x + 1e-6), q.x); }
vec3 gRgb(vec3 c) { vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
vec3 graded(vec3 c, vec4 g[${GRADE_VECTORS}]) {
  c = max(c, 0.0);
  // Exposure and white balance belong to light, not to its coded values.
  vec3 light = pow(c, vec3(2.2)) * exp2(g[0].x) * vec3(1.0 + 0.22 * g[1].x + 0.07 * g[1].y, 1.0 - 0.10 * g[1].y, 1.0 - 0.22 * g[1].x + 0.07 * g[1].y);
  c = pow(max(light, 0.0), vec3(1.0 / 2.2));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += c * (1.0 - smoothstep(0.0, 0.5, l)) * g[1].z * 0.9 + (1.0 - smoothstep(0.0, 0.35, l)) * max(g[1].z, 0.0) * 0.035;
  c += (g[1].w > 0.0 ? (1.0 - min(c, 1.0)) * 0.7 : c * 0.4) * smoothstep(0.45, 1.0, l) * g[1].w;
  c = c * g[4].rgb + g[2].rgb * (1.0 - min(c, 1.0));
  c = pow(max(c, 0.0), 1.0 / max(g[3].rgb, 0.05));
  // An S around the pivot: contrast without clipped ends.
  if (g[0].y != 0.0) { float k = 1.0 + g[0].y; vec3 x = min(c, 1.0); vec3 s = mix(g[2].w * pow(x / g[2].w, vec3(k)), 1.0 - (1.0 - g[2].w) * pow((1.0 - x) / (1.0 - g[2].w), vec3(k)), step(g[2].w, x)); c = s + max(c - 1.0, 0.0); }
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float strong = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3(l), c, (1.0 + g[0].z) * (1.0 + g[0].w * (1.0 - smoothstep(0.1, 0.6, strong))));
  if (g[3].w != 0.0) { vec3 k = vec3(0.57735); float s = sin(g[3].w), n = cos(g[3].w); c = c * n + cross(k, c) * s + k * dot(k, c) * (1.0 - n); }
  if (g[5].z > 0.5) {
    vec3 h = gHsv(max(c, 0.0)); float d = abs(fract(h.x - g[5].x + 0.5) - 0.5);
    float in_ = (1.0 - smoothstep(g[5].y * 0.6, g[5].y * 1.4, d)) * smoothstep(0.04, 0.18, h.y);
    vec3 o = gRgb(vec3(fract(h.x + g[6].y), clamp(h.y * (1.0 + g[6].x), 0.0, 1.0), h.z)) * exp2(g[6].z);
    c = mix(c, o, in_);
  }
  return c;
}`;
