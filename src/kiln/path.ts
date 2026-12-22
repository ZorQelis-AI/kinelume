// SVG path data as loops of points.

type Vec2 = [number, number];
const COUNTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** The numbers of one command; an arc's two flags may be written without any separator ("a1 1 0 011 1"). */
function numbers(text: string, arc: boolean): number[] {
  const out: number[] = [];
  const next = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/y;
  let i = 0;
  while (i < text.length) {
    if (/[\s,]/.test(text[i]!)) { i++; continue; }
    if (arc && (out.length % 7 === 3 || out.length % 7 === 4) && /[01]/.test(text[i]!)) { out.push(Number(text[i++])); continue; }
    next.lastIndex = i;
    const m = next.exec(text);
    if (!m) throw new Error(`Unreadable number in an SVG path at "${text.slice(i, i + 12)}".`);
    out.push(Number(m[0]));
    i = next.lastIndex;
  }
  return out;
}

/** The points of an elliptical arc after its first (SVG 1.1, appendix F.6). */
function arcPoints(from: Vec2, [rx0, ry0, turn, large, sweep, x, y]: number[], detail: number): Vec2[] {
  let rx = Math.abs(rx0!), ry = Math.abs(ry0!);
  if (!rx || !ry || (from[0] === x && from[1] === y)) return [[x!, y!]];
  const phi = (turn! * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (from[0] - x!) / 2, dy = (from[1] - y!) / 2;
  const px = c * dx + s * dy, py = -s * dx + c * dy;
  const grow = (px / rx) ** 2 + (py / ry) ** 2;
  if (grow > 1) { rx *= Math.sqrt(grow); ry *= Math.sqrt(grow); }
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * ry) ** 2 - (rx * py) ** 2 - (ry * px) ** 2) / ((rx * py) ** 2 + (ry * px) ** 2));
  const cx1 = (k * rx * py) / ry, cy1 = (-k * ry * px) / rx;
  const cx = c * cx1 - s * cy1 + (from[0] + x!) / 2, cy = s * cx1 + c * cy1 + (from[1] + y!) / 2;
  const start = Math.atan2((py - cy1) / ry, (px - cx1) / rx);
  let span = Math.atan2((-py - cy1) / ry, (-px - cx1) / rx) - start;
  if (sweep && span < 0) span += 2 * Math.PI;
  if (!sweep && span > 0) span -= 2 * Math.PI;
  const n = Math.max(2, Math.ceil((Math.abs(span) / (Math.PI / 2)) * detail));
  return Array.from({ length: n }, (_, i): Vec2 => {
    if (i === n - 1) return [x!, y!];
    const a = start + (span * (i + 1)) / n;
    return [cx + c * rx * Math.cos(a) - s * ry * Math.sin(a), cy + s * rx * Math.cos(a) + c * ry * Math.sin(a)];
  });
}

/** Closed loops of a path's `d`; subpaths that are left open are closed, as filling them does. */
export function pathLoops(d: string, detail: number): Vec2[][] {
  const loops: Vec2[][] = [];
  let loop: Vec2[] = [];
  let at: Vec2 = [0, 0], first: Vec2 = [0, 0];
  /** The last control point, for the smooth commands S and T. */
  let held: { kind: 'C' | 'Q'; p: Vec2 } | null = null;
  const finish = () => {
    const clean = loop.filter((p, i) => { const q = loop[(i + loop.length - 1) % loop.length]!; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9; });
    if (clean.length > 2) loops.push(clean);
    loop = [];
  };
  const curve = (points: Vec2[]) => {
    const [a, ...rest] = [at, ...points];
    for (let i = 1; i <= detail; i++) {
      const t = i / detail, u = 1 - t;
      const w = rest.length === 3 ? [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3] : [u * u, 2 * u * t, t * t];
      loop.push([a, ...rest].reduce<Vec2>((sum, p, k) => [sum[0] + p![0] * w[k]!, sum[1] + p![1] * w[k]!], [0, 0]));
    }
    at = rest[rest.length - 1]!;
  };
  for (const [, letter, body] of d.matchAll(/([MLHVCSQTAZmlhvcsqtaz])([^MLHVCSQTAZmlhvcsqtaz]*)/g)) {
    let kind = letter!.toUpperCase();
    const relative = letter !== kind;
    const count = COUNTS[kind]!;
    const all = numbers(body!, kind === 'A');
    if (kind === 'Z') { finish(); at = first; held = null; continue; }
    if (!all.length || all.length % count) throw new Error(`The SVG path command "${letter}" needs ${count} numbers at a time, not ${all.length}.`);
    for (let i = 0; i < all.length; i += count) {
      const n = all.slice(i, i + count);
      const [ox, oy] = relative ? at : [0, 0];
      const point = (k: number): Vec2 => [n[k]! + ox, n[k + 1]! + oy];
      if (kind === 'M') { finish(); at = first = point(0); loop.push(at); kind = 'L'; held = null; continue; }
      if (!loop.length) loop.push(at);
      const mirrored = (of: 'C' | 'Q'): Vec2 => (held?.kind === of ? [2 * at[0] - held.p[0], 2 * at[1] - held.p[1]] : at);
      if (kind === 'L') { at = point(0); loop.push(at); held = null; }
      else if (kind === 'H') { at = [n[0]! + ox, at[1]]; loop.push(at); held = null; }
      else if (kind === 'V') { at = [at[0], n[0]! + oy]; loop.push(at); held = null; }
      else if (kind === 'C') { const p = point(2); curve([point(0), p, point(4)]); held = { kind: 'C', p }; }
      else if (kind === 'S') { const p = point(0); curve([mirrored('C'), p, point(2)]); held = { kind: 'C', p }; }
      else if (kind === 'Q') { const p = point(0); curve([p, point(2)]); held = { kind: 'Q', p }; }
      else if (kind === 'T') { const p = mirrored('Q'); curve([p, point(0)]); held = { kind: 'Q', p }; }
      else if (kind === 'A') { const [x, y] = point(5); const points = arcPoints(at, [...n.slice(0, 5), x, y], detail); loop.push(...points); at = [x, y]; held = null; }
    }
  }
  finish();
  return loops;
}
