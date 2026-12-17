// One value system for 2D, 3D and camera motion. Plain data, so it serialises into the scene document.

export type EaseName =
  | 'linear' | 'inQuad' | 'outQuad' | 'inOutQuad' | 'inCubic' | 'outCubic' | 'inOutCubic'
  | 'outQuart' | 'inExpo' | 'outExpo' | 'inOutExpo' | 'inBack' | 'outBack' | 'spring';

/** [time in seconds, value, easing used on the way to this key] */
export type Key = [time: number, value: number, ease?: EaseName];
export type Anim = number | { keys: Key[] } | { curve: [time: number, value: number][] } | { spin: number; from: number };

const EASES: Record<EaseName, (p: number) => number> = {
  linear: (p) => p,
  inQuad: (p) => p * p,
  outQuad: (p) => 1 - (1 - p) ** 2,
  inOutQuad: (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2),
  inCubic: (p) => p ** 3,
  outCubic: (p) => 1 - (1 - p) ** 3,
  inOutCubic: (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
  outQuart: (p) => 1 - (1 - p) ** 4,
  inExpo: (p) => (p === 0 ? 0 : 2 ** (10 * p - 10)),
  outExpo: (p) => (p === 1 ? 1 : 1 - 2 ** (-10 * p)),
  inOutExpo: (p) =>
    p === 0 || p === 1 ? p : p < 0.5 ? 2 ** (20 * p - 10) / 2 : (2 - 2 ** (-20 * p + 10)) / 2,
  inBack: (p) => 2.70158 * p ** 3 - 1.70158 * p * p,
  outBack: (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2,
  spring: (p) => (p === 1 ? 1 : 1 - Math.exp(-6.5 * p) * Math.cos(11 * p)),
};

export function ease(name: EaseName | undefined, p: number): number {
  const c = p <= 0 ? 0 : p >= 1 ? 1 : p;
  return EASES[name ?? 'linear'](c);
}

/** A smooth line through every point (cubic Hermite, slopes from the neighbours), so speed never jumps at a point. */
function along(points: [number, number][], t: number, fallback: number): number {
  const last = points.length - 1;
  if (last < 0) return fallback;
  if (t <= points[0]![0]) return points[0]![1];
  if (t >= points[last]![0]) return points[last]![1];
  let i = 0;
  while (t > points[i + 1]![0]) i++;
  const slope = (k: number) => {
    const a = points[Math.max(0, k - 1)]!;
    const b = points[Math.min(last, k + 1)]!;
    return b[0] === a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]);
  };
  const [t0, v0] = points[i]!;
  const [t1, v1] = points[i + 1]!;
  const span = t1 - t0;
  if (span <= 0) return v1;
  const p = (t - t0) / span;
  const p2 = p * p;
  const p3 = p2 * p;
  return (2 * p3 - 3 * p2 + 1) * v0 + (p3 - 2 * p2 + p) * span * slope(i) + (3 * p2 - 2 * p3) * v1 + (p3 - p2) * span * slope(i + 1);
}

export function evaluate(a: Anim | undefined, t: number, fallback: number): number {
  if (a === undefined) return fallback;
  if (typeof a === 'number') return a;
  if ('spin' in a) return a.from + a.spin * t;
  if ('curve' in a) return along(a.curve, t, fallback);
  const k = a.keys;
  if (k.length === 0) return fallback;
  if (t <= k[0]![0]) return k[0]![1];
  for (let i = 1; i < k.length; i++) {
    const [t1, v1, e] = k[i]!;
    if (t <= t1) {
      const [t0, v0] = k[i - 1]!;
      const p = t1 === t0 ? 1 : (t - t0) / (t1 - t0);
      return v0 + (v1 - v0) * ease(e, p);
    }
  }
  return k[k.length - 1]![1];
}

export function tween(
  from: number,
  to: number,
  { at = 0, duration = 1, ease: e = 'inOutCubic' as EaseName } = {},
): Anim {
  return { keys: [[at, from], [at + duration, to, e]] };
}

export const keys = (...k: Key[]): Anim => ({ keys: k });
/** A smooth path through `[time, value]` points: camera moves that pass through places without stopping at them. */
export const curve = (...points: [time: number, value: number][]): Anim => ({ curve: points });
export const spin = (perSecond: number, from = 0): Anim => ({ spin: perSecond, from });
