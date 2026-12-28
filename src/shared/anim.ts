// One value system for 2D, 3D and camera motion. Plain data, so it serialises into the scene document.

export type EaseName =
  | 'linear' | 'hold' | 'inSine' | 'outSine' | 'inOutSine' | 'inQuad' | 'outQuad' | 'inOutQuad' | 'inCubic' | 'outCubic' | 'inOutCubic'
  | 'inQuart' | 'outQuart' | 'inOutQuart' | 'inExpo' | 'outExpo' | 'inOutExpo' | 'inCirc' | 'outCirc' | 'inOutCirc'
  | 'inBack' | 'outBack' | 'inOutBack' | 'outElastic' | 'outBounce' | 'spring';
/** A named easing, or the four numbers of a CSS `cubic-bezier()`. */
export type Easing = EaseName | [x1: number, y1: number, x2: number, y2: number];

/** [time in seconds, value, easing used on the way to this key] */
export type Key = [time: number, value: number, ease?: Easing];
export type Anim = number | { keys: Key[] } | { curve: [time: number, value: number][] } | { spin: number; from: number };

const EASES: Record<EaseName, (p: number) => number> = {
  linear: (p) => p,
  hold: (p) => (p < 1 ? 0 : 1), // stays, then jumps
  inSine: (p) => 1 - Math.cos((p * Math.PI) / 2),
  outSine: (p) => Math.sin((p * Math.PI) / 2),
  inOutSine: (p) => (1 - Math.cos(p * Math.PI)) / 2,
  inQuad: (p) => p * p,
  outQuad: (p) => 1 - (1 - p) ** 2,
  inOutQuad: (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2),
  inCubic: (p) => p ** 3,
  outCubic: (p) => 1 - (1 - p) ** 3,
  inOutCubic: (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
  inQuart: (p) => p ** 4,
  outQuart: (p) => 1 - (1 - p) ** 4,
  inOutQuart: (p) => (p < 0.5 ? 8 * p ** 4 : 1 - (-2 * p + 2) ** 4 / 2),
  inExpo: (p) => (p === 0 ? 0 : 2 ** (10 * p - 10)),
  outExpo: (p) => (p === 1 ? 1 : 1 - 2 ** (-10 * p)),
  inOutExpo: (p) =>
    p === 0 || p === 1 ? p : p < 0.5 ? 2 ** (20 * p - 10) / 2 : (2 - 2 ** (-20 * p + 10)) / 2,
  inCirc: (p) => 1 - Math.sqrt(1 - p * p),
  outCirc: (p) => Math.sqrt(1 - (p - 1) ** 2),
  inOutCirc: (p) => (p < 0.5 ? (1 - Math.sqrt(1 - (2 * p) ** 2)) / 2 : (Math.sqrt(1 - (-2 * p + 2) ** 2) + 1) / 2),
  inBack: (p) => 2.70158 * p ** 3 - 1.70158 * p * p,
  outBack: (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2,
  inOutBack: (p) => (p < 0.5 ? ((2 * p) ** 2 * (7.189819 * p - 2.5949095)) / 2 : ((2 * p - 2) ** 2 * (3.5949095 * (p * 2 - 2) + 2.5949095) + 2) / 2),
  outElastic: (p) => (p === 0 || p === 1 ? p : 2 ** (-10 * p) * Math.sin((p * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
  outBounce: (p) => {
    const [n, d] = [7.5625, 2.75];
    if (p < 1 / d) return n * p * p;
    if (p < 2 / d) return n * (p - 1.5 / d) ** 2 + 0.75;
    if (p < 2.5 / d) return n * (p - 2.25 / d) ** 2 + 0.9375;
    return n * (p - 2.625 / d) ** 2 + 0.984375;
  },
  spring: (p) => (p === 1 ? 1 : 1 - Math.exp(-6.5 * p) * Math.cos(11 * p)),
};

/** CSS's cubic-bezier: finds the point of the curve above `p` by halving, which never fails to settle. */
function bezier([x1, y1, x2, y2]: [number, number, number, number], p: number) {
  if (p === 0 || p === 1) return p;
  const at = (a: number, b: number, t: number) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  let lo = 0, hi = 1, t = p;
  for (let i = 0; i < 40; i++) {
    const x = at(x1, x2, t);
    if (Math.abs(x - p) < 1e-9) break;
    if (x < p) lo = t; else hi = t;
    t = (lo + hi) / 2;
  }
  return at(y1, y2, t);
}

export function ease(name: Easing | undefined, p: number): number {
  const c = p <= 0 ? 0 : p >= 1 ? 1 : p;
  return Array.isArray(name) ? bezier(name, c) : EASES[name ?? 'linear'](c);
}

/** What is wrong with an easing, or null. */
export function easingProblem(e: unknown): string | null {
  if (e === undefined || e === null || (typeof e === 'string' && Object.hasOwn(EASES, e))) return null;
  if (Array.isArray(e)) return e.length === 4 && e.every((n) => Number.isFinite(n)) && e[0] >= 0 && e[0] <= 1 && e[2] >= 0 && e[2] <= 1 ? null : 'a cubic-bezier easing is four numbers, the first and third from 0 to 1';
  return `unknown easing "${String(e)}"; use one of: ${Object.keys(EASES).join(', ')}, or [x1, y1, x2, y2]`;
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

/** What is wrong with a value that should be an `Anim`, or null. Numbers that are not finite arrive here as null. */
export function animProblem(a: unknown): string | null {
  if (typeof a === 'number') return Number.isFinite(a) ? null : 'is not a finite number';
  if (!a || typeof a !== 'object') return a === null ? 'is not a finite number' : `is ${JSON.stringify(a)}, not a number or an animation`;
  const { keys: path, curve: bends, spin: speed, from } = a as { keys?: unknown; curve?: unknown; spin?: unknown; from?: unknown };
  if (speed !== undefined) return Number.isFinite(speed) && Number.isFinite(from) ? null : 'spins by something that is not a number';
  const points = path ?? bends;
  if (!Array.isArray(points)) return 'is not a number or an animation (tween, keys, curve, spin)';
  let before = -Infinity;
  for (const [i, point] of points.entries()) {
    if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return `has a point ${i + 1} that is not [time, value]; write keys([0, 0], [1, 100])`;
    if (point[0] < before) return `has points that are not in order of time (point ${i + 1})`;
    const wrong = path ? easingProblem(point[2]) : null;
    if (wrong) return `has an easing that does not work: ${wrong}`;
    before = point[0];
  }
  return null;
}

/**
 * Animations that a world was handed in its props and that cannot be evaluated, each with the place it stands at. A world
 * gets its props as they are, so without this a value that is missing becomes an empty picture and nobody says why.
 */
export function strayAnims(props: unknown, at = '', depth = 0): [path: string, problem: string][] {
  if (!props || typeof props !== 'object' || depth > 8) return [];
  if (Array.isArray(props)) return props.length > 400 ? [] : props.flatMap((v, i) => strayAnims(v, `${at}[${i}]`, depth + 1));
  const names = Object.keys(props), { keys: path, curve: bends } = props as { keys?: unknown; curve?: unknown }, points = path ?? bends;
  const anim = names.length === 1 ? Array.isArray(points) && points.length > 0 && points.every((p) => Array.isArray(p) && p.length >= 2 && p.length <= 3 && p.slice(0, 2).every((v) => v === null || typeof v === 'number')) : names.length === 2 && 'spin' in props && 'from' in props;
  if (anim) { const why = animProblem(props); return why ? [[at || 'the props', why]] : []; }
  return names.flatMap((name) => strayAnims((props as Record<string, unknown>)[name], at ? `${at}.${name}` : name, depth + 1));
}

export function tween(
  from: number,
  to: number,
  { at = 0, duration = 1, ease: e = 'inOutCubic' as Easing } = {},
): Anim {
  return { keys: [[at, from], [at + duration, to, e]] };
}

export const keys = (...k: Key[]): Anim => ({ keys: k });
/** A smooth path through `[time, value]` points: camera moves that pass through places without stopping at them. */
export const curve = (...points: [time: number, value: number][]): Anim => ({ curve: points });
export const spin = (perSecond: number, from = 0): Anim => ({ spin: perSecond, from });
