// Surfaces: materials worked out from a point in space, as a modelling program's shader nodes do it. They need no texture
// coordinates and no pictures, have no seams and no repeats, and are as sharp in a close-up as from far away. Edges can
// wear: where a surface bends sharply (a bevel, a corner) paint comes off and metal shines through.
import * as THREE from 'three';

export type SurfaceKind = 'wood' | 'marble' | 'stone' | 'concrete' | 'brushed' | 'rust' | 'paint' | 'leather' | 'cloth' | 'skin' | 'bark' | 'ground' | 'snow' | 'ice' | 'carbon' | 'flakes' | 'scales' | 'glaze';

export interface SurfaceSpec {
  kind: SurfaceKind;
  /** The colours it is made of: the main one, the second (grain, veins, rust, dirt), and what is underneath. */
  colors: [string, string, string];
  /** Size of its pattern in model units (one wood ring, one stone, one stitch). */
  scale: number;
  /** How rough, and how much that varies. */
  rough: [number, number];
  /** Metal, 0 to 1, of the main colour and of what is underneath. */
  metal: [number, number];
  /** How deep its relief is (0 to 1). */
  bump: number;
  /** How clear its finest marks are, those of a pixel or two: 1 is what the material has, 0 none. */
  fine: number;
  /** How much of the second colour there is (rust, dirt, veins), 0 to 1. */
  amount: number;
  /** How far worn off sharp edges are (0 to 1), and about how wide an edge is, in model units. */
  edges: [number, number];
  /** What lies on everything that faces up: snow, dust, ash, moss. `amount` 0.5 covers level ground, 1 nearly everything. */
  cover?: { color: string; amount?: number; rough?: number };
  /** Another piece of the same material. */
  seed: number;
}

/** What each kind does. `p` is the point (one unit is one pattern), `n` the normal; they set `c` (0 to 1: how much of the second colour), `h` (height) and may change `r`, `m` and `col`. */
const BODIES: Record<SurfaceKind, string> = {
  wood: `
    vec3 q = p + (sN3(p * 0.35) - 0.5) * 0.9;
    float ring = length(q.xz) + sFbm(p * vec3(0.5, 0.09, 0.5)) * 1.6;
    float late = smoothstep(0.35, 0.95, fract(ring)) * (1.0 - smoothstep(0.95, 1.0, fract(ring)));
    float fibre = sNoise(p * vec3(26.0, 0.9, 26.0)) * 0.65 + sNoise(p * vec3(60.0, 1.8, 60.0)) * 0.35;
    float pore = smoothstep(0.66, 0.8, sNoise(p * vec3(34.0, 1.3, 34.0) + 7.0));
    c = clamp(late * 0.62 + (fibre - 0.5) * 0.7 + pore * 0.35, 0.0, 1.0) * uAmount;
    col *= 0.9 + 0.2 * sNoise(p * 0.4 + 3.0);
    h = -pore * 0.5 - late * 0.12 + fibre * 0.22; r += pore * 0.12;`,
  marble: `
    vec3 w = p + (sN3(p * 0.6) - 0.5) * 2.2 + (sN3(p * 1.7 + 5.0) - 0.5) * 0.8;
    float vein = 1.0 - abs(sNoise(w * 0.55) * 2.0 - 1.0), thin = 1.0 - abs(sNoise(w * 1.3 + 9.0) * 2.0 - 1.0);
    c = (pow(vein, 14.0) * 0.95 + pow(thin, 22.0) * 0.55) * uAmount;
    col *= 0.93 + 0.14 * sFbm(p * 0.7);
    h = 0.0;`,
  stone: `
    vec4 cell = sCells(p * 2.2);
    float big = sFbm(p * 0.6), fine = sNoise(p * 9.0);
    c = smoothstep(0.52, 0.75, big * 0.55 + cell.z * 0.35 + fine * 0.18) * uAmount;
    col *= 0.72 + 0.3 * cell.z + 0.28 * fine;
    h = big * 1.1 + fine * 0.25 - smoothstep(0.12, 0.0, cell.y - cell.x) * 0.12; r += (fine - 0.5) * 0.2;`,
  concrete: `
    float cloud = sFbm(p * 0.45), fine = sNoise(p * 14.0), hole = smoothstep(0.76, 0.86, sNoise(p * 5.5 + 11.0));
    c = clamp(smoothstep(0.5, 0.72, cloud) * 0.7 + smoothstep(0.62, 0.8, sNoise(vec3(p.x, p.y * 0.12, p.z) * 2.0 + 4.0)) * 0.5, 0.0, 1.0) * uAmount;
    col *= 0.86 + 0.2 * cloud + 0.1 * fine; col *= 1.0 - hole * 0.45;
    h = fine * 0.12 - hole * 0.8 + cloud * 0.25;`,
  brushed: `
    float line = sNoise(p * vec3(1.2, 60.0, 60.0)) * 0.6 + sNoise(p * vec3(2.4, 140.0, 140.0)) * 0.4;
    float smear = sFbm(p * 0.8);
    c = smoothstep(0.6, 0.85, smear) * uAmount;
    col *= 0.94 + 0.12 * line;
    h = line * 0.10; r += (line - 0.5) * 0.35 + (smear - 0.5) * 0.12;`,
  rust: `
    float where_ = sFbm(p * 0.7), fine = sFbm(p * 4.0 + 3.0);
    c = smoothstep(1.02 - uAmount, 1.10 - uAmount * 0.92, where_ * 0.75 + fine * 0.35 + kEdge * 0.25);
    vec3 flake = mix(uSecond * 0.45, uSecond * 1.35, smoothstep(0.3, 0.75, fine));
    second = mix(flake, vec3(0.16, 0.07, 0.035), smoothstep(0.55, 0.8, sNoise(p * 11.0)) * 0.6);
    h = c * (fine * 0.9 + 0.35); r = mix(r + (fine - 0.5) * 0.15, 0.92, c); m *= 1.0 - c;`,
  paint: `
    float peel = sNoise(p * 9.0), dust = sFbm(p * 0.8);
    float chip = smoothstep(0.62, 0.66, sFbm(p * 2.6 + 8.0) + (uAmount - 0.5) * 0.35 + kEdge * 0.28);
    under = max(under, chip * step(0.001, uAmount));
    c = smoothstep(0.55, 0.85, dust) * uAmount * 0.45;
    h = peel * 0.05 - under * 0.55; r += (dust - 0.5) * 0.18;`,
  leather: `
    vec4 cell = sCells(p * 1.0 + (sN3(p * 1.5) - 0.5) * 0.5), small = sCells(p * 2.7);
    float crease = smoothstep(0.16, 0.0, cell.y - cell.x), tiny = smoothstep(0.2, 0.0, small.y - small.x);
    float worn = sFbm(p * 0.12);
    c = (crease * 0.55 + tiny * 0.2) * uAmount;
    col *= 0.85 + 0.3 * worn;
    h = -crease * 0.8 - tiny * 0.25 + (1.0 - cell.x) * 0.35; r += (worn - 0.5) * 0.25 + crease * 0.1;`,
  cloth: `
    vec3 a = abs(n); vec2 uv = a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy;
    vec2 f = fract(uv) - 0.5, id = floor(uv); float over = mod(id.x + id.y, 2.0);
    float warp = cos(f.x * 3.1416) * (0.55 + 0.45 * cos(f.y * 6.2832 + 3.1416 * over)), weft = cos(f.y * 3.1416) * (0.55 + 0.45 * cos(f.x * 6.2832 + 3.1416 * (1.0 - over)));
    float yarn = max(warp, weft), fuzz = sNoise(vec3(uv * 5.0, 2.0));
    c = (weft > warp ? 1.0 : 0.0) * uAmount;
    col *= (0.62 + 0.42 * yarn) * (0.9 + 0.2 * sFbm(p * 0.05)) * (0.9 + 0.2 * fuzz);
    h = yarn * 0.8 + fuzz * 0.15;`,
  skin: `
    float blotch = sFbm(p * 0.35), pore = sNoise(p * 7.0);
    vec4 cell = sCells(p * 3.2);
    c = smoothstep(0.42, 0.8, blotch) * uAmount;
    col *= 0.95 + 0.1 * sNoise(p * 1.7);
    h = -smoothstep(0.1, 0.0, cell.y - cell.x) * 0.25 + pore * 0.12; r += (pore - 0.5) * 0.12 + (blotch - 0.5) * 0.1;`,
  bark: `
    vec3 q = p * vec3(1.0, 0.22, 1.0) + (sN3(p * vec3(0.7, 0.3, 0.7)) - 0.5) * 1.1;
    vec4 cell = sCells(q); float ridge = smoothstep(0.02, 0.38, cell.y - cell.x), fine = sFbm(p * vec3(4.0, 1.2, 4.0));
    c = (1.0 - ridge) * uAmount;
    col *= 0.65 + 0.4 * ridge * fine + 0.25 * cell.z;
    h = ridge * 1.6 + fine * 0.5;`,
  ground: `
    float big = sFbm(p * 0.25), grain = sNoise(p * 6.0); vec4 cell = sCells(p * 1.4);
    float pebble = smoothstep(0.32, 0.12, cell.x) * step(0.72, cell.z);
    c = clamp(smoothstep(0.45, 0.7, big) + pebble * 0.6, 0.0, 1.0) * uAmount;
    col *= 0.72 + 0.3 * grain + 0.25 * big;
    h = big * 0.8 + grain * 0.35 + pebble * 0.6; r += (grain - 0.5) * 0.15;`,
  snow: `
    float soft = sFbm(p * 0.3), grain = sNoise(p * 12.0);
    float spark = step(0.965, sHash(floor(p * 26.0))) * step(0.75, sHash(floor(p * 26.0) + floor(cameraPosition * 9.0)));
    c = smoothstep(0.62, 0.35, soft) * uAmount;
    h = soft * 0.7 + grain * 0.14; r = mix(r, 0.08, spark); glint = spark;`,
  ice: `
    float cloud = sFbm(p * 0.8); vec3 w = p + (sN3(p * 1.1) - 0.5) * 1.4;
    float crack = pow(1.0 - abs(sNoise(w * 0.9) * 2.0 - 1.0), 26.0);
    c = clamp(crack + smoothstep(0.5, 0.8, cloud) * 0.6, 0.0, 1.0) * uAmount;
    h = cloud * 0.25 + crack * 0.2; r += c * 0.3;`,
  carbon: `
    vec3 a = abs(n); vec2 uv = a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy;
    vec2 id = floor(uv); float twill = step(2.0, mod(id.x + id.y, 4.0)); vec2 f = fract(uv) - 0.5;
    float along = twill > 0.5 ? f.x : f.y, line = sNoise(vec3((twill > 0.5 ? uv.yx : uv) * vec2(9.0, 0.6), 4.0));
    c = twill * uAmount * (0.75 + 0.5 * line);
    h = cos(along * 3.1416) * 0.45;`,
  flakes: `
    vec3 id = floor(p * 5.0); vec3 lean = sHash3(id) - 0.5;
    glint = pow(sHash(id + 5.0), 3.0) * 0.8; tilt = lean * 0.35;
    c = smoothstep(0.5, 0.9, sFbm(p * 0.15)) * uAmount * 0.4;
    h = sNoise(p * 1.4) * 0.02;`,
  scales: `
    vec3 a = abs(n); vec2 uv = a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy;
    float best = 0.0, name = 0.0;
    for (int k = 0; k < 2; k++) { vec2 g = uv + float(k) * vec2(0.5, 0.5); vec2 q = fract(g) - vec2(0.5, 0.72); float d = 1.0 - length(q * vec2(1.35, 1.0)) * 1.55; if (d > best) { best = d; name = sHash(vec3(floor(g), float(k))); } }
    c = smoothstep(0.35, 0.0, best) * uAmount;
    col *= 0.75 + 0.5 * name;
    h = best * 1.3; r += (name - 0.5) * 0.15;`,
  glaze: `
    vec3 w = p + (sN3(p * 1.4) - 0.5) * 0.7; vec4 cell = sCells(w * 0.8);
    float craze = smoothstep(0.035, 0.0, cell.y - cell.x), pool = sFbm(p * 0.25);
    c = clamp(craze * 0.8 + smoothstep(0.5, 0.85, pool) * 0.35, 0.0, 1.0) * uAmount;
    h = pool * 0.1 - craze * 0.12; r += craze * 0.2;`,
};

/**
 * The finest marks of each kind: how strong they are, and how long along x, y and z (fibres, brush strokes). However close
 * the camera comes and however large the picture is, they are about two pixels wide, so a surface never runs out.
 */
const FINE: Record<SurfaceKind, [strength: number, along: string]> = {
  wood: [0.8, '1.0, 0.1, 1.0'], marble: [0.12, '1.0, 1.0, 1.0'], stone: [1, '1.0, 1.0, 1.0'], concrete: [1, '1.0, 1.0, 1.0'], brushed: [0.6, '0.05, 1.0, 1.0'], rust: [1, '1.0, 1.0, 1.0'],
  paint: [0.25, '1.0, 1.0, 1.0'], leather: [0.5, '1.0, 1.0, 1.0'], cloth: [0.6, '1.0, 1.0, 1.0'], skin: [0.35, '1.0, 1.0, 1.0'], bark: [1.1, '1.0, 0.4, 1.0'], ground: [1.2, '1.0, 1.0, 1.0'],
  snow: [0.6, '1.0, 1.0, 1.0'], ice: [0.15, '1.0, 1.0, 1.0'], carbon: [0.15, '1.0, 1.0, 1.0'], flakes: [0, '1.0, 1.0, 1.0'], scales: [0.25, '1.0, 1.0, 1.0'], glaze: [0.06, '1.0, 1.0, 1.0'],
};

const NAMED: Record<string, Partial<SurfaceSpec> & Pick<SurfaceSpec, 'kind' | 'colors'>> = {
  oak: { kind: 'wood', colors: ['#b98a55', '#6d4524', '#6d4524'], scale: 0.05, rough: [0.55, 0.25], bump: 0.35, amount: 0.85 },
  walnut: { kind: 'wood', colors: ['#6f4a30', '#2c1a10', '#2c1a10'], scale: 0.045, rough: [0.45, 0.25], bump: 0.3, amount: 0.9 },
  pine: { kind: 'wood', colors: ['#dcb27a', '#a9672f', '#a9672f'], scale: 0.06, rough: [0.6, 0.2], bump: 0.25, amount: 0.75 },
  driftwood: { kind: 'wood', colors: ['#9b948a', '#5a534b', '#5a534b'], scale: 0.05, rough: [0.85, 0.15], bump: 0.9, amount: 0.9 },
  marble: { kind: 'marble', colors: ['#e9e7e3', '#6d7178', '#6d7178'], scale: 0.35, rough: [0.12, 0.05], bump: 0, amount: 0.9 },
  'black marble': { kind: 'marble', colors: ['#15161a', '#d8c9a4', '#d8c9a4'], scale: 0.35, rough: [0.1, 0.05], bump: 0, amount: 0.8 },
  granite: { kind: 'stone', colors: ['#8d8a87', '#2f2e30', '#8d8a87'], scale: 0.02, rough: [0.45, 0.2], bump: 0.05, amount: 0.9 },
  rock: { kind: 'stone', colors: ['#77716a', '#4a4540', '#77716a'], scale: 0.18, rough: [0.92, 0.1], bump: 0.9, amount: 0.8 },
  slate: { kind: 'stone', colors: ['#4a5057', '#2d3136', '#4a5057'], scale: 0.12, rough: [0.7, 0.2], bump: 0.5, amount: 0.7 },
  concrete: { kind: 'concrete', colors: ['#a5a29b', '#6f6b64', '#a5a29b'], scale: 0.18, rough: [0.88, 0.12], bump: 0.35, amount: 0.7 },
  plaster: { kind: 'concrete', colors: ['#e6e0d4', '#c9bda6', '#e6e0d4'], scale: 0.2, rough: [0.92, 0.06], bump: 0.18, amount: 0.5 },
  asphalt: { kind: 'ground', colors: ['#35363a', '#1e1f22', '#35363a'], scale: 0.03, rough: [0.9, 0.12], bump: 0.6, amount: 0.7 },
  soil: { kind: 'ground', colors: ['#5d4632', '#33251a', '#5d4632'], scale: 0.08, rough: [0.97, 0.03], bump: 0.9, amount: 0.9 },
  sand: { kind: 'ground', colors: ['#d3b483', '#a98656', '#d3b483'], scale: 0.05, rough: [0.95, 0.05], bump: 0.35, amount: 0.5 },
  snow: { kind: 'snow', colors: ['#f2f6fb', '#b9cbe2', '#f2f6fb'], scale: 0.2, rough: [0.75, 0.1], bump: 0.4, amount: 0.7 },
  ice: { kind: 'ice', colors: ['#a9cfe2', '#eef8fd', '#a9cfe2'], scale: 0.3, rough: [0.08, 0.1], bump: 0.25, amount: 0.8 },
  bark: { kind: 'bark', colors: ['#6a5442', '#2a2019', '#6a5442'], scale: 0.09, rough: [0.95, 0.05], bump: 1, amount: 0.9 },
  steel: { kind: 'brushed', colors: ['#b9bec6', '#7d838c', '#dfe3e8'], scale: 0.12, rough: [0.32, 0.4], metal: [1, 1], bump: 0.12, amount: 0.3 },
  brass: { kind: 'brushed', colors: ['#c79a44', '#6b4a1c', '#f0cf86'], scale: 0.12, rough: [0.28, 0.35], metal: [1, 1], bump: 0.08, amount: 0.5, edges: [0.5, 0.02] },
  copper: { kind: 'rust', colors: ['#b8683f', '#4f9a86', '#e2a077'], scale: 0.3, rough: [0.35, 0.2], metal: [1, 1], bump: 0.2, amount: 0.45, edges: [0.6, 0.02] },
  'cast iron': { kind: 'stone', colors: ['#3a3c40', '#232427', '#7b7f86'], scale: 0.015, rough: [0.55, 0.2], metal: [0.9, 1], bump: 0.25, amount: 0.5, edges: [0.6, 0.02] },
  rust: { kind: 'rust', colors: ['#5d5f63', '#a04e1f', '#9a9ea5'], scale: 0.25, rough: [0.5, 0.2], metal: [0.9, 1], bump: 0.6, amount: 0.65 },
  paint: { kind: 'paint', colors: ['#b8402a', '#2a2320', '#8b8f96'], scale: 0.1, rough: [0.35, 0.2], metal: [0, 0.9], bump: 0.4, amount: 0.35, edges: [0.7, 0.02] },
  'car paint': { kind: 'flakes', colors: ['#a3121a', '#3a0407', '#a3121a'], scale: 0.01, rough: [0.32, 0.05], metal: [0.75, 0.75], bump: 0.02, amount: 0.6 },
  leather: { kind: 'leather', colors: ['#6b3f26', '#2a160c', '#a87850'], scale: 0.02, rough: [0.55, 0.25], bump: 0.55, amount: 0.8, edges: [0.5, 0.02] },
  canvas: { kind: 'cloth', colors: ['#c9bfa8', '#a99d83', '#c9bfa8'], scale: 0.008, rough: [0.95, 0.05], bump: 0.6, amount: 0.4 },
  denim: { kind: 'cloth', colors: ['#2f4668', '#8e9db3', '#c9d2de'], scale: 0.006, rough: [0.95, 0.05], bump: 0.6, amount: 0.55, edges: [0.6, 0.02] },
  wool: { kind: 'cloth', colors: ['#7a7d86', '#5b5e68', '#7a7d86'], scale: 0.02, rough: [1, 0], bump: 1, amount: 0.5 },
  skin: { kind: 'skin', colors: ['#c98f72', '#b0573f', '#c98f72'], scale: 0.02, rough: [0.48, 0.15], bump: 0.2, amount: 0.45 },
  carbon: { kind: 'carbon', colors: ['#101114', '#33363c', '#101114'], scale: 0.012, rough: [0.3, 0.05], metal: [0.4, 0.4], bump: 0.2, amount: 0.9 },
  scales: { kind: 'scales', colors: ['#3f7a5a', '#142a20', '#3f7a5a'], scale: 0.05, rough: [0.35, 0.2], metal: [0.3, 0.3], bump: 0.9, amount: 0.8 },
  porcelain: { kind: 'glaze', colors: ['#f0ede4', '#b9b6a4', '#f0ede4'], scale: 0.12, rough: [0.1, 0.1], bump: 0.1, amount: 0.25 },
  celadon: { kind: 'glaze', colors: ['#9dbba5', '#4f6a57', '#d8c7a5'], scale: 0.1, rough: [0.12, 0.1], bump: 0.15, amount: 0.8, edges: [0.5, 0.02] },
  terracotta: { kind: 'concrete', colors: ['#b7673f', '#8a4526', '#b7673f'], scale: 0.1, rough: [0.92, 0.05], bump: 0.2, amount: 0.6 },
};
export type SurfaceName = 'oak' | 'walnut' | 'pine' | 'driftwood' | 'marble' | 'black marble' | 'granite' | 'rock' | 'slate' | 'concrete' | 'plaster' | 'asphalt' | 'soil' | 'sand' | 'snow' | 'ice' | 'bark' | 'steel' | 'brass' | 'copper' | 'cast iron' | 'rust' | 'paint' | 'car paint' | 'leather' | 'canvas' | 'denim' | 'wool' | 'skin' | 'carbon' | 'scales' | 'porcelain' | 'celadon' | 'terracotta';
export const SURFACES = Object.keys(NAMED) as SurfaceName[];

export type SurfaceOptions = Partial<Omit<SurfaceSpec, 'kind' | 'colors' | 'rough' | 'metal' | 'edges'>> & {
  /** Another main colour, second colour, or colour underneath, than the named one's. */
  color?: string; second?: string; under?: string;
  rough?: number | [number, number]; metal?: number | [number, number]; edges?: number | [number, number];
};

/** Everything about a named surface, with your changes. */
export function surfaceSpec(name: SurfaceName, o: SurfaceOptions = {}): SurfaceSpec {
  const known = NAMED[name];
  if (!known) throw new Error(`There is no surface called "${name}". Surfaces: ${SURFACES.join(', ')}.`);
  const pair = (given: number | [number, number] | undefined, own: [number, number]): [number, number] => (given === undefined ? own : typeof given === 'number' ? [given, own[1]] : given);
  return {
    kind: known.kind, colors: [o.color ?? known.colors[0], o.second ?? known.colors[1], o.under ?? known.colors[2]], scale: o.scale ?? known.scale ?? 0.1,
    rough: pair(o.rough, known.rough ?? [0.6, 0.2]), metal: pair(o.metal, known.metal ?? [0, 0]), bump: o.bump ?? known.bump ?? 0.3, fine: o.fine ?? known.fine ?? 1, amount: o.amount ?? known.amount ?? 0.5,
    edges: pair(o.edges, known.edges ?? [0, 0.02]), seed: o.seed ?? 0, ...(o.cover ? { cover: o.cover } : {}),
  };
}

let noise: THREE.Data3DTexture | null = null;
/**
 * Smooth noise in a small cube that repeats. Reading it costs one texture fetch where working it out takes hundreds of
 * operations, in a shader that runs for every sample of every pixel; and shaders without written-out noise compile many
 * times faster.
 */
function noiseCube() {
  if (noise) return noise;
  const n = 64, data = new Uint8Array(n ** 3 * 4), cells = 8;
  for (let channel = 0; channel < 4; channel++) {
    let seed = 7919 * (channel + 1);
    const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const slopes = Float32Array.from({ length: cells ** 3 * 3 }, () => random() * 2 - 1);
    const at = (x: number, y: number, z: number) => (((x % cells) * cells + (y % cells)) * cells + (z % cells)) * 3;
    const curve = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    for (let i = 0, k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let l = 0; l < n; l++, i++) {
      const [x, y, z] = [(l / n) * cells, (j / n) * cells, (k / n) * cells], [a, b, c] = [Math.floor(x), Math.floor(y), Math.floor(z)], [u, v, w] = [x - a, y - b, z - c];
      let sum = 0;
      for (let corner = 0; corner < 8; corner++) {
        const [p, q, r] = [corner & 1, (corner >> 1) & 1, corner >> 2], s = at(a + p, b + q, c + r);
        sum += (slopes[s]! * (u - p) + slopes[s + 1]! * (v - q) + slopes[s + 2]! * (w - r)) * (p ? curve(u) : 1 - curve(u)) * (q ? curve(v) : 1 - curve(v)) * (r ? curve(w) : 1 - curve(w));
      }
      data[i * 4 + channel] = Math.max(0, Math.min(255, Math.round((0.5 + sum * 0.72) * 255)));
    }
  }
  noise = new THREE.Data3DTexture(data, n, n, n);
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
  noise.minFilter = noise.magFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  // Every scene uses the same one: a scene that ends must not take it along.
  noise.dispose = () => {};
  return noise;
}

/** Noise read from a texture, for your own shaders: `sNoise(p)`, `sFbm(p)` (0 to 1), `sN3(p)`, and `sCells(p)` (distances to the two nearest points, and a number of the cell). Needs the uniform `uNoise`. */
export const surfaceNoiseGLSL = /* glsl */ `
uniform highp sampler3D uNoise;
float sNoise(vec3 p) { return texture(uNoise, p * 0.125).r; }
vec3 sN3(vec3 p) { return texture(uNoise, p * 0.125).gba; }
float sFbm(vec3 p) { return texture(uNoise, p * 0.125).r * 0.52 + texture(uNoise, p * 0.2587 + 0.37).g * 0.26 + texture(uNoise, p * 0.531 + 0.71).b * 0.14 + texture(uNoise, p * 1.087 + 0.13).a * 0.08; }
float sHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 sHash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
vec4 sCells(vec3 p) {
  vec3 i = floor(p), f = fract(p); float a = 9.0, b = 9.0, name = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(x, y, z), o = sHash3(i + g); vec3 d = g + o * 0.85 - f; float l = dot(d, d);
    if (l < a) { b = a; a = l; name = o.x; } else if (l < b) b = l;
  }
  return vec4(sqrt(a), sqrt(b), name, 0.0);
}`;
export const noiseUniform = () => ({ value: noiseCube() });

/** Makes a physically based material look like a surface. */
export function surfaced<M extends THREE.MeshStandardMaterial>(material: M, spec: SurfaceSpec): M {
  const uniforms = {
    uNoise: noiseUniform(), uMain: { value: new THREE.Color(spec.colors[0]) }, uSecond: { value: new THREE.Color(spec.colors[1]) }, uUnder: { value: new THREE.Color(spec.colors[2]) },
    uScale: { value: 1 / spec.scale }, uAmount: { value: spec.amount }, uBump: { value: spec.bump * spec.scale * 0.35 }, uFine: { value: spec.fine * FINE[spec.kind][0] }, uEdges: { value: new THREE.Vector2(...spec.edges) },
    ...(spec.cover ? { uCovered: { value: new THREE.Color(spec.cover.color) }, uCover: { value: new THREE.Vector2(1.05 - 0.95 * (spec.cover.amount ?? 0.5), spec.cover.rough ?? 0.9) } } : {}),
    uRough: { value: new THREE.Vector2(...spec.rough) }, uMetal: { value: new THREE.Vector2(...spec.metal) }, uPiece: { value: new THREE.Vector3((spec.seed * 7.31) % 8, (spec.seed * 3.77) % 8, (spec.seed * 5.13) % 8) },
  };
  material.color.set('#ffffff');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfaceAt; varying vec3 vSurfaceNormal; uniform float uScale;')
      // Before bones, waves and copies move it: the pattern belongs to the body.
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvSurfaceNormal = objectNormal;')
      // Copies of one form are other pieces of the material.
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSurfaceAt = position;
        #ifdef USE_INSTANCING
          vSurfaceAt += fract(instanceMatrix[3].xyz * vec3(7.31, 5.17, 3.77)) * 8.0 / uScale;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSurfaceAt; varying vec3 vSurfaceNormal;
        uniform vec3 uMain, uSecond, uUnder, uPiece; uniform float uScale, uAmount, uBump, uFine; uniform vec2 uEdges, uRough, uMetal; uniform vec3 uCovered; uniform vec2 uCover;
        ${surfaceNoiseGLSL}
        float kHeight, kRough, kMetal, kGlint; vec3 kTilt; float kFine;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vSurfaceAt * uScale + uPiece, n = normalize(vSurfaceNormal), col = uMain, second = uSecond, tilt = vec3(0.0);
          float c = 0.0, h = 0.0, r = uRough.x, m = uMetal.x, under = 0.0, glint = 0.0;
          // How sharply the surface bends outwards here: 1 on an edge about as wide as uEdges.y, 0 on flat ground.
          vec3 ax = dFdx(vSurfaceAt), ay = dFdy(vSurfaceAt), bx = dFdx(n), by = dFdy(n);
          float bend = max(dot(ax, bx) / max(dot(ax, ax), 1e-12), dot(ay, by) / max(dot(ay, ay), 1e-12));
          float kEdge = clamp(bend * uEdges.y, 0.0, 1.0);
          if (uEdges.x > 0.0) under = smoothstep(0.62, 0.95, kEdge * (0.55 + uEdges.x) + (sFbm(vSurfaceAt / uEdges.y * 0.35 + 5.0) - 0.5) * 0.9);
          ${BODIES[spec.kind]}
          // Three sizes of marks, each half the one before; as the camera moves the next one fades in and the last one out.
          kFine = 0.0;
          if (uFine > 0.0) {
            // A surface seen from the side is squeezed one way only: its marks may be finer than a pixel that way.
            float wide = max(length(ax), length(ay)), slim = min(length(ax), length(ay)), level = -log2(max(wide, 1e-9) * 1.5) + 0.35 * clamp(log2(max(wide, 1e-9) / max(slim, 1e-9)), 0.0, 5.0), whole = floor(level), marks = 0.0;
            for (float k = 0.0; k < 3.0; k++) {
              float size = whole - k, often = exp2(size), share = (k < 0.5 ? level - whole : k > 1.5 ? 1.0 - level + whole : 1.0) * smoothstep(4.0, 10.0, often / uScale);
              // Turned differently for each size, so that the noise does not repeat in a pattern.
              float a = size * 2.39996, s = sin(a) * 0.57735, o = (1.0 - cos(a)) / 3.0; vec3 q = vSurfaceAt * vec3(${FINE[spec.kind][1]}) * often + size * 3.1;
              q = q * (cos(a) + o) + q.yzx * (o - s) + q.zxy * (o + s);
              float n0 = (sNoise(q) + sNoise(q.zxy * 1.29 + 4.7) - 1.0) * share;
              marks += n0; kFine += n0 / often;
            }
            // Here clearer, there worn away.
            float worn = 0.35 + 1.3 * smoothstep(0.3, 0.7, sFbm(p * 0.9 + 6.0)); marks *= worn;
            kFine *= uFine * 0.085 * worn; col *= 1.0 + marks * uFine * 0.16; second *= 1.0 + marks * uFine * 0.16; r += marks * uFine * 0.12;
          }
          vec3 shade = mix(mix(col, second, clamp(c, 0.0, 1.0)), uUnder, under);
          diffuseColor.rgb *= shade;
          kHeight = h - under * 0.2; kRough = clamp(mix(r + (sNoise(p * 0.7 + 2.0) - 0.5) * uRough.y, uRough.x * 0.8, under), 0.03, 1.0); kMetal = mix(m, uMetal.y, under); kGlint = glint; kTilt = tilt;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = kRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = kMetal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
          vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
          float det = dot(dx, r1);
          vec3 slope = sign(det) * (dFdx(kHeight) * r1 + dFdy(kHeight) * r2);
          // Relief finer than a pixel is not relief but roughness: seen from afar it goes away before it can flicker.
          vec3 step_ = fwidth(vSurfaceAt) * uScale, flat_ = normal; float near = 1.0 - smoothstep(0.015, 0.1, max(step_.x, max(step_.y, step_.z)));
          vec3 fine = sign(det) * (dFdx(kFine) * r1 + dFdy(kFine) * r2);
          slope = slope * near * uBump + fine;
          float steep = length(slope) / max(abs(det), 1e-12);
          normal = normalize(abs(det) * normal - slope / max(1.0, steep * 0.6) + abs(det) * kTilt * kGlint);
          ${spec.cover ? `
          vec3 up = inverseTransformDirection(normalize(mix(flat_, normal, 0.35)), viewMatrix);
          float lies = smoothstep(uCover.x - 0.12, uCover.x + 0.12, up.y + (sFbm(vSurfaceAt * uScale * 0.7 + 3.0) - 0.5) * 0.7);
          diffuseColor.rgb = mix(diffuseColor.rgb, uCovered * (0.92 + 0.16 * sNoise(vSurfaceAt * uScale * 9.0)), lies);
          // It fills the relief that it lies on.
          normal = normalize(mix(normal, normalize(abs(det) * flat_ - fine * 0.5), lies * 0.92));
          roughnessFactor = mix(roughnessFactor, uCover.y, lies); metalnessFactor *= 1.0 - lies;` : ''}
        }`)
      .replace('#include <opaque_fragment>', 'outgoingLight *= 1.0 + kGlint * 0.35;\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => `kinelume-surface-${spec.kind}${spec.cover ? '-covered' : ''}`;
  return material;
}
