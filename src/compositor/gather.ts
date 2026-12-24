// How a 3D scene becomes a picture: the mean of many samples, each drawn at the picture's full size.
//
// A sample is the scene from one point of the lens, at one moment of the open shutter, moved by a part of a pixel. Eight
// of them are enough for a wall, a sky or a sharp face; a blurred light in the background may need sixty-four. So the
// samples are taken in rounds, and after some of the rounds every tile of the picture (8 by 8 pixels) is looked at: its
// samples went to two separate halves, and where the halves agree the tile is done. What is done is drawn no more: the
// graphics card skips it before any shader runs. Nothing is drawn small, enlarged, filtered or guessed.
import * as THREE from 'three';
import type { Drawn } from './scene3d';
import { fullscreen } from './shaders';

/** Every tile gets at least this many samples (when the scene takes samples at all). */
const FIRST = 8;
const TILE = 8;
/** How far two halves of the samples may differ, as a share of the way from black to white, until a tile counts as done. */
const AGREE = 0.0055;
/** Beyond the samples that a scene asks for only fast or far blurs are left, where nobody sees as much. */
const BLURRED = 2;

/** One sample: each number is from 0 to 1. */
export interface Look {
  /** Where in the pixel. */
  pixel: [number, number];
  /** Where on the lens: a point of a disc of radius 1. */
  lens: [number, number];
  /** When, while the shutter is open. */
  moment: number;
  /** Which point of a lamp's surface lights the scene. */
  lamp: [number, number];
  /** Turns the noise of shaders, so that it averages away. */
  turn: [number, number];
}

/** Direction numbers of the first two Sobol dimensions: any 2^n points of the pair lie evenly in squares and in strips. */
const SECOND = Array.from({ length: 32 }, (_, i) => i).reduce<number[]>((v, i) => [...v, i ? (v[i - 1]! ^ (v[i - 1]! >>> 1)) >>> 0 : 0x80000000], []);
const reversed = (x: number) => {
  x = ((x >>> 1) & 0x55555555) | ((x & 0x55555555) << 1); x = ((x >>> 2) & 0x33333333) | ((x & 0x33333333) << 2);
  x = ((x >>> 4) & 0x0f0f0f0f) | ((x & 0x0f0f0f0f) << 4); x = ((x >>> 8) & 0x00ff00ff) | ((x & 0x00ff00ff) << 8);
  return ((x >>> 16) | (x << 16)) >>> 0;
};
/** Shuffles a number so that evenly spread ones stay evenly spread (Burley, Practical Hash-based Owen Scrambling, 2020). */
const scrambled = (x: number, seed: number) => {
  x = reversed(x);
  x = (x + seed) >>> 0; x ^= Math.imul(x, 0x6c50b47c); x ^= Math.imul(x, 0xb82f1e52); x ^= Math.imul(x, 0xc7afe638); x ^= Math.imul(x, 0x8d22f6e6);
  return reversed(x >>> 0);
};
const hash = (x: number) => { x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); return (x ^ (x >>> 16)) >>> 0; };
/** Point `index` of the pair of numbers `pair`: evenly spread by itself, and without any connection to the other pairs. */
function point(index: number, pair: number): [number, number] {
  const seed = hash(pair * 0x9e37 + 0x51ab), at = scrambled(index, seed);
  let y = 0;
  for (let i = 0, rest = at; rest; rest >>>= 1, i++) if (rest & 1) y ^= SECOND[i]!;
  return [scrambled(reversed(at), hash(seed + 1)) / 2 ** 32, scrambled(y >>> 0, hash(seed + 2)) / 2 ** 32];
}

const looks: Look[] = [];
/** Sample `index`: the first eight, sixteen, thirty-two ... of them are each an even set. */
export function look(index: number): Look {
  for (let i = looks.length; i <= index; i++) {
    const [u, v] = point(i, 1), radius = Math.sqrt(u);
    looks.push({ pixel: point(i, 0), lens: [Math.cos(2 * Math.PI * v) * radius, Math.sin(2 * Math.PI * v) * radius], moment: point(i, 2)[0], lamp: point(i, 3), turn: point(i, 4) });
  }
  return looks[index]!;
}

/** Which half sample `index` goes to: by groups of four, in an order (0110 1001 ...) that leaves both evenly spread. */
export const halfOf = (index: number) => { let odd = 0; for (let n = index >> 2; n; n >>= 1) odd ^= n & 1; return odd; };

/** The numbers of samples after which the picture is looked at: doubling, since fewer than that would tell little new. */
export function rounds(count: number, asked = count): number[] {
  const at = new Set<number>();
  for (let n = FIRST; n < count; n *= 2) at.add(n);
  // Once more when a tile has what the scene asks for; the halves can be compared after a multiple of eight.
  at.add(Math.min(count, Math.ceil(asked / 8) * 8));
  return [...at, count].filter((n, i, all) => all.indexOf(n) === i).sort((a, b) => a - b);
}

const gatherFragment = /* glsl */ `
uniform sampler2D uMap;
uniform highp sampler2D uDone;
uniform float uShare;
uniform ivec2 uShift;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (texelFetch(uDone, p / ${TILE}, 0).r > 0.0) discard;
  // Light too bright for the buffer arrives as infinity, which would spread as black dots.
  gl_FragColor = clamp(texelFetch(uMap, p + uShift, 0), 0.0, 8192.0) * uShare;
}`;

/** How much the two halves differ in each tile, in what is seen of the light: the mean of the squares, and the most. */
const compareFragment = /* glsl */ `
uniform sampler2D uOne, uTwo;
uniform ivec2 uSize;
uniform float uScale;
vec4 seen(vec4 c) { c = max(c * uScale, 0.0); return vec4(pow(c.rgb / (1.0 + c.rgb), vec3(0.4545)), c.a); }
void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * ${TILE};
  float sum = 0.0, most = 0.0, n = 0.0;
  for (int y = 0; y < ${TILE}; y++) for (int x = 0; x < ${TILE}; x++) {
    ivec2 p = from + ivec2(x, y);
    if (p.x >= uSize.x || p.y >= uSize.y) continue;
    vec4 d = abs(seen(texelFetch(uOne, p, 0)) - seen(texelFetch(uTwo, p, 0)));
    float far = max(max(d.r, max(d.g, d.b)), d.a);
    sum += far * far; most = max(most, far); n += 1.0;
  }
  gl_FragColor = vec4(sum / max(n, 1.0), most, 0.0, 1.0);
}`;

/** Which tiles are done, and after how many samples (0: go on). */
const decideFragment = /* glsl */ `
uniform highp sampler2D uDiffer, uDone;
uniform float uCount, uAgree;
uniform vec2 uKeep;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), size = textureSize(uDiffer, 0);
  float before = texelFetch(uDone, p, 0).r;
  if (before > 0.0) { gl_FragColor = vec4(before); return; }
  // Eight samples can agree by chance: what is next to a tile has a say, too.
  vec2 worst = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 d = texelFetch(uDiffer, clamp(p + ivec2(x, y), ivec2(0), size - 1), 0).rg;
    worst = max(worst, x == 0 && y == 0 ? d : d * vec2(0.35, 0.6));
  }
  // The mean of both halves is half as far off as they are from each other.
  bool done = sqrt(worst.x) * 0.5 < uAgree && worst.y * 0.5 < uAgree * 5.0;
  // Behind the bars of a letterbox only the glow of a place is seen.
  float high = (float(p.y) + 0.5) / float(size.y);
  if (high < uKeep.x || high > uKeep.y) done = true;
  gl_FragColor = vec4(done ? uCount / 255.0 : 0.0);
}`;

const meanFragment = /* glsl */ `
uniform sampler2D uOne, uTwo;
uniform highp sampler2D uDone;
uniform float uCount, uDrawn;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float n = floor(texelFetch(uDone, p / ${TILE}, 0).r * 255.0 + 0.5);
  gl_FragColor = (texelFetch(uOne, p, 0) + texelFetch(uTwo, p, 0)) * uCount / (n > 0.0 ? n : uDrawn);
}`;

/** Leaves only the tiles that are not done. */
const holdFragment = /* glsl */ `
uniform highp sampler2D uDone;
uniform ivec2 uShift;
void main() {
  if (texelFetch(uDone, (ivec2(gl_FragCoord.xy) - uShift) / ${TILE}, 0).r > 0.0) discard;
  gl_FragColor = vec4(0.0);
}`;

export interface GatherOptions {
  renderer: THREE.WebGLRenderer;
  width: number;
  height: number;
  /** Draws a full-screen pass. */
  draw: (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => void;
  /** Lends a full-size buffer, and takes it back. */
  borrow: () => THREE.WebGLRenderTarget;
  giveBack: (...lent: THREE.WebGLRenderTarget[]) => void;
  /** Every tile gets every sample: slower, to compare. */
  thorough?: boolean;
}

/** Limits what is drawn next to the tiles that still need it. */
export interface Hold {
  /** Marks those tiles in `target`, whose picture lies `x`, `y` pixels from its corner. */
  mark(target: THREE.WebGLRenderTarget, x: number, y: number): void;
  /** Whether everything that is drawn stays inside the marks, whatever its material says. */
  within(marks: boolean): void;
}

export function createGather({ renderer, width, height, draw, borrow, giveBack, thorough }: GatherOptions) {
  const plain = { depthTest: false, depthWrite: false, blending: THREE.NoBlending } as const;
  const adding = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;
  const pass = (fragmentShader: string, uniforms: Record<string, unknown>, more: object = plain) => new THREE.ShaderMaterial({
    vertexShader: fullscreen, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), ...more,
  });
  const gather = pass(gatherFragment, { uMap: null, uDone: null, uShare: 1, uShift: new THREE.Vector2() }, adding);
  const compare = pass(compareFragment, { uOne: null, uTwo: null, uSize: new THREE.Vector2(width, height), uScale: 1 });
  const decide = pass(decideFragment, { uDiffer: null, uDone: null, uCount: 1, uAgree: AGREE, uKeep: new THREE.Vector2(0, 1) });
  const mean = pass(meanFragment, { uOne: null, uTwo: null, uDone: null, uCount: 1, uDrawn: 1 });
  const hold = pass(holdFragment, { uDone: null, uShift: new THREE.Vector2() }, {
    ...plain, colorWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  });

  const across = Math.ceil(width / TILE), down = Math.ceil(height / TILE), wide = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  const tiles = (type: THREE.TextureDataType) => new THREE.WebGLRenderTarget(across, down, { type, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  let differ: THREE.WebGLRenderTarget | null = null, done: THREE.WebGLRenderTarget | null = null, next: THREE.WebGLRenderTarget | null = null;
  const states = new Uint8Array(across * down * 4);
  const stencil = renderer.state.buffers.stencil;

  const holding: Hold = {
    mark(target, x, y) {
      hold.uniforms.uDone!.value = done!.texture;
      (hold.uniforms.uShift!.value as THREE.Vector2).set(x, y);
      draw(hold, target);
    },
    within(marks) {
      stencil.setLocked(false);
      stencil.setTest(marks);
      // Told that nothing will change the marks, the card looks at them before it runs a shader, not after.
      stencil.setMask(marks ? 0 : 0xff);
      if (!marks) return;
      stencil.setFunc(THREE.EqualStencilFunc, 1, 0xff);
      stencil.setOp(THREE.KeepStencilOp, THREE.KeepStencilOp, THREE.KeepStencilOp);
      stencil.setLocked(true);
    },
  };

  /** How many samples were drawn, and how many each pixel got on average, for the last picture. */
  const spent = { drawn: 0, mean: 0 };

  /**
   * The light of one picture, in a borrowed buffer. `sample(i, hold)` draws sample `i` at full size; when there is a
   * `hold`, only what it marks has to be drawn. `count` is the most that a tile gets, `asked` what the scene asks for;
   * `exposure` is in stops; `bars` says which part of the height is seen.
   */
  function expose(count: number, sample: (index: number, hold: Hold | null) => Drawn, { asked = count, exposure = 0, bars = [0, 1] as [number, number] } = {}): THREE.WebGLRenderTarget {
    differ ??= tiles(wide ? THREE.HalfFloatType : THREE.UnsignedByteType); done ??= tiles(THREE.UnsignedByteType); next ??= tiles(THREE.UnsignedByteType);
    const halves = [borrow(), borrow()] as const;
    renderer.setClearColor(0x000000, 0);
    for (const target of [...halves, done]) { renderer.setRenderTarget(target); renderer.clear(); }
    // Without buffers for light there is nothing to compare; every pixel then gets every sample.
    const looksAt = new Set(wide && !thorough && count > FIRST ? rounds(count, asked).slice(0, -1) : []);
    let holds = false, pixels = 0, open = 1;
    spent.drawn = count;
    for (let i = 0; i < count; i++) {
      const picture = sample(i, holds ? holding : null);
      gather.uniforms.uMap!.value = picture.texture;
      (gather.uniforms.uShift!.value as THREE.Vector2).set(picture.x, picture.y);
      gather.uniforms.uDone!.value = done.texture;
      gather.uniforms.uShare!.value = 1 / count;
      draw(gather, halves[halfOf(i)]!);
      pixels += open;
      if (!looksAt.has(i + 1)) continue;
      const u = compare.uniforms;
      u.uOne!.value = halves[0].texture; u.uTwo!.value = halves[1].texture;
      u.uScale!.value = (count / ((i + 1) / 2)) * 2 ** exposure;
      draw(compare, differ);
      decide.uniforms.uDiffer!.value = differ.texture;
      decide.uniforms.uDone!.value = done.texture;
      decide.uniforms.uCount!.value = i + 1;
      decide.uniforms.uAgree!.value = i + 1 < asked ? AGREE : AGREE * BLURRED;
      (decide.uniforms.uKeep!.value as THREE.Vector2).set(...bars);
      draw(decide, next);
      [done, next] = [next, done];
      renderer.readRenderTargetPixels(done, 0, 0, across, down, states);
      let left = 0;
      for (let k = 0; k < states.length; k += 4) if (!states[k]) left++;
      open = left / (across * down);
      // A few tiles that will not settle (a spark, a needle of light) are not worth drawing the scene for again.
      if (left <= across * down * 0.0004) { spent.drawn = i + 1; break; }
      holds = true;
    }
    const light = borrow(), u = mean.uniforms;
    u.uOne!.value = halves[0].texture; u.uTwo!.value = halves[1].texture; u.uDone!.value = done.texture;
    u.uCount!.value = count;
    u.uDrawn!.value = spent.drawn; // what is in the tiles that never settled
    draw(mean, light);
    giveBack(...halves);
    spent.mean = pixels;
    return light;
  }
  return { expose, spent };
}
