// Paper landscapes for the city films: eight kinds, each city its own, from the letters of its name.
export type Kind = 'dunes' | 'skyline' | 'peaks' | 'coast' | 'savanna' | 'pines' | 'hills' | 'palms';

/** Random numbers that belong to a name. */
export function seeded(name: string) {
  let a = 2166136261;
  for (const c of name) a = Math.imul(a ^ c.codePointAt(0)!, 16777619);
  return (from = 0, to = 1) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return from + (to - from) * (((t ^ (t >>> 14)) >>> 0) / 4294967296);
  };
}
type Rng = ReturnType<typeof seeded>;
const W = 1080, H = 1100; // each sheet of paper is a frame wide and hangs below the frame's edge
const f = (n: number) => n.toFixed(1);

/** A soft line across the page: sines of falling size, from the city's own numbers. */
function wave(r: Rng, base: number, height: number, waves = 1.4) {
  const parts = [1, 2.1, 3.7].map((k) => [k * waves * r(0.8, 1.2), r(0, 6.28), height / k] as const);
  return (x: number) => base - parts.reduce((sum, [k, phase, size]) => sum + Math.sin((x / W) * k * Math.PI * 2 + phase) * size * 0.5, 0);
}
const sheet = (top: (x: number) => number, step = 20) => { let d = `M-40 ${H}`; for (let x = -40; x <= W + 40; x += step) d += `L${x} ${f(top(x))}`; return `${d}L${W + 40} ${H}Z`; };

function pine(x: number, y: number, h: number) {
  let d = `M${f(x - h * 0.03)} ${f(y + 6)}V${f(y - h * 0.2)}`;
  const tiers = 4;
  for (let i = 0; i < tiers; i++) { const w = h * (0.24 - i * 0.045), at = y - h * (0.14 + i * 0.2); d += `H${f(x - w)}L${f(x - w * 0.36)} ${f(at - h * 0.2)}`; }
  d += `L${f(x)} ${f(y - h)}`;
  for (let i = tiers - 1; i >= 0; i--) { const w = h * (0.24 - i * 0.045), at = y - h * (0.14 + i * 0.2); d += `L${f(x + w * 0.36)} ${f(at - h * 0.2)}L${f(x + w)} ${f(at)}`; }
  return `${d}H${f(x + h * 0.03)}V${f(y + 6)}Z`;
}
function palm(x: number, y: number, h: number, lean: number) {
  const tx = x + lean * h, ty = y - h, w = h * 0.022;
  let d = `M${f(x - w * 1.5)} ${f(y + 8)}Q${f(x + lean * h * 0.15 - w)} ${f(y - h * 0.6)} ${f(tx - w * 0.7)} ${f(ty)}L${f(tx + w * 0.7)} ${f(ty)}Q${f(x + lean * h * 0.15 + w)} ${f(y - h * 0.6)} ${f(x + w * 1.5)} ${f(y + 8)}Z`;
  for (const [a, l] of [[-168, 0.42], [-138, 0.44], [-104, 0.36], [-70, 0.37], [-38, 0.45], [-8, 0.42]] as const) {
    const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180), L = l * h, ex = tx + c * L, ey = ty + s * L * 0.6 + L * 0.42;
    const mx = tx + c * L * 0.55, my = ty + s * L * 0.95 - L * 0.06;
    d += `M${f(tx)} ${f(ty)}Q${f(mx)} ${f(my)} ${f(ex)} ${f(ey)}Q${f(mx - s * L * 0.02)} ${f(my + L * 0.24)} ${f(tx)} ${f(ty + h * 0.02)}Z`;
  }
  return d;
}
function acacia(x: number, y: number, h: number) {
  const w = h * 0.62;
  return `M${f(x - h * 0.03)} ${f(y + 6)}L${f(x - h * 0.02)} ${f(y - h * 0.45)}L${f(x - w * 0.55)} ${f(y - h * 0.78)}H${f(x - w * 0.45)}L${f(x)} ${f(y - h * 0.52)}L${f(x + w * 0.4)} ${f(y - h * 0.78)}H${f(x + w * 0.5)}L${f(x + h * 0.025)} ${f(y - h * 0.42)}L${f(x + h * 0.03)} ${f(y + 6)}Z`
    + `M${f(x - w)} ${f(y - h * 0.76)}Q${f(x - w * 0.8)} ${f(y - h)} ${f(x - w * 0.1)} ${f(y - h)}Q${f(x + w * 0.8)} ${f(y - h * 1.02)} ${f(x + w * 0.95)} ${f(y - h * 0.76)}Z`;
}
function peaks(r: Rng, base: number, height: number, count: number) {
  const points: [number, number][] = [[-60, base]];
  for (let i = 0; i < count; i++) {
    const x = ((i + 0.5) / count) * W + r(-60, 60), y = base - height * r(0.55, 1);
    points.push([x - W / count / 2 + r(-20, 20), base - height * r(0.05, 0.28)], [x, y]);
  }
  points.push([W + 60, base - height * 0.2]);
  const snow = points.flatMap(([x, y], i) => {
    if (i % 2 || !i || i === points.length - 1) return [];
    const [lx, ly] = points[i - 1]!, [rx, ry] = points[i + 1]!, k = 0.34, a = [x + (lx - x) * k, y + (ly - y) * k] as const, b = [x + (rx - x) * k, y + (ry - y) * k] as const;
    const m = (s: number, dy: number) => `L${f(a[0] + (b[0] - a[0]) * s)} ${f(a[1] + (b[1] - a[1]) * s + dy)}`;
    return [`M${f(x)} ${f(y)}L${f(b[0])} ${f(b[1])}${m(0.76, -26)}${m(0.56, 16)}${m(0.36, -22)}${m(0.18, 12)}L${f(a[0])} ${f(a[1])}Z`];
  });
  return { d: `M-60 ${H}${points.map(([x, y]) => `L${f(x)} ${f(y)}`).join('')}L${W + 60} ${H}Z`, snow: snow.join('') };
}
function towers(r: Rng, base: number, low: number, high: number, width: [number, number]) {
  let d = '', windows = '';
  for (let x = -30; x < W + 30;) {
    const w = r(...width), h = r() < 0.2 ? high * r(0.85, 1.1) : r(low, high * 0.8), y = base - h, kind = r();
    d += kind < 0.2 ? `M${f(x)} ${H}V${f(y)}L${f(x + w / 2)} ${f(y - w * 0.7)}L${f(x + w)} ${f(y)}V${H}Z` : kind < 0.36 ? `M${f(x)} ${H}V${f(y)}H${f(x + w * 0.46)}V${f(y - 90)}H${f(x + w * 0.54)}V${f(y)}H${f(x + w)}V${H}Z`
      : kind < 0.55 ? `M${f(x)} ${H}V${f(y + w * 0.5)}A${f(w / 2)} ${f(w / 2)} 0 0 1 ${f(x + w)} ${f(y + w * 0.5)}V${H}Z` : `M${f(x)} ${H}V${f(y)}H${f(x + w)}V${H}Z`;
    for (let wy = y + 46; wy < base + 60; wy += 44) for (let wx = x + 20; wx < x + w - 26; wx += 34) if (r() < 0.26) windows += `M${f(wx)} ${f(wy)}h14v20h-14z`;
    x += w + (r() < 0.3 ? r(6, 26) : 0);
  }
  return { d, windows };
}

export interface Paper { far: string; mid: string; near: string; /** Drawn in the light's colour on the far or near sheet. */ snow?: string; windows?: string; glints?: string; sunX: number; }

/** Three sheets of paper for a city, far to near, each in a box of 1080 x 1100. */
export function landscape(kind: Kind, r: Rng): Paper {
  const sunX = r(330, 750), sheets = { sunX };
  const plant = (top: (x: number) => number, count: number, draw: (x: number, y: number) => string, from = 0, to = W) => Array.from({ length: count }, (_, i) => { const x = from + ((i + r(0.15, 0.85)) / count) * (to - from); return draw(x, top(x)); }).join('');
  if (kind === 'dunes') { const a = wave(r, 250, 120, 0.8), b = wave(r, 460, 210, 0.7), c = wave(r, 760, 200, 0.55); return { ...sheets, far: sheet(a), mid: sheet((x) => b(x) - 70 * Math.abs(Math.sin((x / W) * 3.6 + 1))), near: sheet((x) => c(x) - 90 * Math.abs(Math.sin((x / W) * 2.6 + 0.4))) }; }
  if (kind === 'skyline') { const a = towers(r, 380, 90, 330, [70, 130]), b = towers(r, 620, 80, 330, [100, 190]), c = wave(r, 860, 60, 0.6); return { ...sheets, far: a.d, mid: b.d, windows: b.windows, near: sheet(c) }; }
  if (kind === 'peaks') { const a = peaks(r, 420, 420, 3), b = peaks(r, 640, 300, 4), c = wave(r, 820, 90, 0.7); return { ...sheets, far: a.d, snow: a.snow, mid: b.d, near: sheet(c) + plant(c, 11, (x, y) => pine(x, y + 6, r(90, 190))) }; }
  if (kind === 'coast') {
    const left = r() < 0.5, cliff = (x: number) => { const u = left ? x / W : 1 - x / W; return 370 - 210 * Math.max(0, 1 - u * 1.9) ** 0.7 + 12 * Math.sin(u * 40) * Math.max(0, 1 - u * 2); };
    let glints = '';
    for (let y = 408; y < 800; y += 34) { const w = 40 + (y - 380) * 0.55 * r(0.6, 1.2); glints += `M${f(sunX - w + r(-30, 30))} ${y}h${f(w * 2)}a7 7 0 0 1 0 14h${f(-w * 2)}a7 7 0 0 1 0 -14z`; }
    const c = wave(r, 850, 130, 0.5);
    return { ...sheets, far: sheet(cliff, 12), mid: sheet(() => 372), glints, near: sheet(c) + plant(c, 3, (x, y) => palm(x, y + 4, r(220, 360), r(-0.25, 0.25)), left ? 560 : 40, left ? 1040 : 520) };
  }
  if (kind === 'savanna') { const a = wave(r, 330, 70, 0.8), b = wave(r, 560, 60, 0.6), c = wave(r, 800, 60, 0.5); return { ...sheets, far: sheet(a), mid: sheet(b) + plant(b, 4, (x, y) => acacia(x, y, r(110, 170))), near: sheet(c) + plant(c, 2, (x, y) => acacia(x, y, r(330, 450))) }; }
  if (kind === 'pines') { const a = wave(r, 300, 120, 0.8), b = wave(r, 540, 110, 0.7), c = wave(r, 830, 100, 0.6); return { ...sheets, far: sheet(a) + plant(a, 22, (x, y) => pine(x, y + 6, r(70, 120))), mid: sheet(b) + plant(b, 14, (x, y) => pine(x, y + 8, r(140, 230))), near: sheet(c) + plant(c, 6, (x, y) => pine(x, y + 10, r(300, 470))) }; }
  if (kind === 'hills') {
    const a = wave(r, 300, 150, 0.9), b = wave(r, 540, 170, 0.8), c = wave(r, 820, 150, 0.6);
    const tree = (x: number, y: number, h: number) => `M${f(x - h * 0.04)} ${f(y + 6)}V${f(y - h * 0.4)}A${f(h * 0.3)} ${f(h * 0.3)} 0 1 1 ${f(x + h * 0.04)} ${f(y - h * 0.4)}V${f(y + 6)}Z`;
    return { ...sheets, far: sheet(a), mid: sheet(b) + plant(b, 9, (x, y) => tree(x, y, r(60, 120))), near: sheet(c) + plant(c, 5, (x, y) => tree(x, y, r(150, 260))) };
  }
  const a = wave(r, 310, 110, 0.8), b = wave(r, 600, 80, 0.7), c = wave(r, 860, 90, 0.5);
  return { ...sheets, far: sheet(a), mid: sheet(b) + plant(b, 7, (x, y) => palm(x, y, r(170, 290), r(-0.25, 0.25))), near: sheet(c) + plant(c, 3, (x, y) => palm(x, y, r(460, 680), r(-0.22, 0.22))) };
}
