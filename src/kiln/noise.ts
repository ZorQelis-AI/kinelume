// Deterministic noise and random numbers for models: the same seed gives the same shape on every machine and run.

/** Hash of three integers. */
function lattice(x: number, y: number, z: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483587);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Improved Perlin noise's gradients: twelve cube edges, four of them twice, picked by the low bits of a hash. */
function grad(hash: number, x: number, y: number, z: number) {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Smooth gradient noise (improved Perlin), in about [-1, 1], 0 at whole numbers. */
export function noise(x: number, y = 0, z = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  return mix(
    mix(mix(grad(lattice(xi, yi, zi), fx, fy, fz), grad(lattice(xi + 1, yi, zi), fx - 1, fy, fz), u),
      mix(grad(lattice(xi, yi + 1, zi), fx, fy - 1, fz), grad(lattice(xi + 1, yi + 1, zi), fx - 1, fy - 1, fz), u), v),
    mix(mix(grad(lattice(xi, yi, zi + 1), fx, fy, fz - 1), grad(lattice(xi + 1, yi, zi + 1), fx - 1, fy, fz - 1), u),
      mix(grad(lattice(xi, yi + 1, zi + 1), fx, fy - 1, fz - 1), grad(lattice(xi + 1, yi + 1, zi + 1), fx - 1, fy - 1, fz - 1), u), v),
    w,
  );
}

/** Noise in `octaves` layers, each twice as fine and half as strong; about [-1, 1]. */
export function fbm(x: number, y = 0, z = 0, octaves = 4) {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x * f + o * 19.19, y * f + o * 7.7, z * f + o * 3.3);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

export interface Random {
  (): number;
  /** A number from `a` to `b`. */
  range(a: number, b: number): number;
  /** A whole number from 0 to n - 1. */
  int(n: number): number;
  pick<T>(items: readonly T[]): T;
}

/** A seeded random number generator (mulberry32): `random(7)()` is the same on every run. */
export function random(seed: number): Random {
  let s = seed >>> 0 || 0x9e3779b9;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Object.assign(next, {
    range: (a: number, b: number) => a + (b - a) * next(),
    int: (n: number) => Math.floor(next() * n),
    pick: <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)]!,
  });
}
