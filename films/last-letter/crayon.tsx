// A child's hand: letters and pictures as crayon strokes. Each letter is a few lines on a grid one unit wide and one high;
// every use of it wobbles differently. The wax is an SVG filter that breaks the stroke up on the grain of the paper.
import type { ReactNode } from 'react';

type P = [number, number];
type Strokes = P[][];
const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, n = 12): P[] => Array.from({ length: n + 1 }, (_, i) => { const a = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });

/** y runs down: 0 is the top of a capital, 1 its foot. */
const LETTERS: Record<string, { w: number; s: Strokes }> = {
  A: { w: 0.8, s: [[[0, 1], [0.38, 0.02], [0.78, 1]], [[0.14, 0.64], [0.66, 0.6]]] }, H: { w: 0.72, s: [[[0.04, 0], [0, 1]], [[0.66, 0.02], [0.68, 1]], [[0.02, 0.52], [0.66, 0.47]]] },
  K: { w: 0.7, s: [[[0.03, 0], [0, 1]], [[0.62, 0.03], [0.03, 0.56], [0.68, 1]]] }, L: { w: 0.56, s: [[[0.04, 0], [0, 0.98], [0.54, 0.94]]] },
  M: { w: 0.92, s: [[[0, 1], [0.1, 0.02], [0.44, 0.62], [0.78, 0], [0.9, 1]]] }, N: { w: 0.74, s: [[[0, 1], [0.04, 0.02], [0.66, 0.97], [0.7, 0]]] },
  O: { w: 0.8, s: [arc(0.38, 0.5, 0.37, 0.49, -100, 268, 18)] }, P: { w: 0.62, s: [[[0.05, 0.02], [0, 1]], [[0.03, 0.06], ...arc(0.24, 0.28, 0.34, 0.25, -80, 95, 9), [0.03, 0.54]]] },
  R: { w: 0.68, s: [[[0.05, 0.02], [0, 1]], [[0.03, 0.05], ...arc(0.24, 0.27, 0.34, 0.24, -80, 95, 9), [0.04, 0.52], [0.64, 1]]] }, S: { w: 0.62, s: [[...arc(0.32, 0.25, 0.27, 0.23, -20, -250, 9), ...arc(0.3, 0.74, 0.28, 0.25, -75, 150, 9)]] },
  T: { w: 0.72, s: [[[0, 0.05], [0.72, 0]], [[0.38, 0.03], [0.34, 1]]] }, U: { w: 0.74, s: [[[0.02, 0], [0.03, 0.62], ...arc(0.36, 0.66, 0.33, 0.33, 170, 10, 8), [0.71, 0.02]]] },
  W: { w: 0.98, s: [[[0, 0.02], [0.22, 0.98], [0.47, 0.3], [0.7, 0.98], [0.95, 0]]] }, Y: { w: 0.7, s: [[[0, 0.02], [0.34, 0.5], [0.7, 0]], [[0.35, 0.5], [0.31, 1]]] },
  a: { w: 0.5, s: [[...arc(0.22, 0.75, 0.21, 0.24, -30, -330, 10)], [[0.43, 0.5], [0.45, 0.99]]] }, e: { w: 0.5, s: [[[0.03, 0.76], [0.43, 0.72], ...arc(0.23, 0.75, 0.21, 0.24, -10, -310, 10)]] },
  i: { w: 0.16, s: [[[0.06, 0.52], [0.05, 1]], [[0.06, 0.28], [0.08, 0.31]]] }, l: { w: 0.18, s: [[[0.07, 0.03], [0.05, 1]]] }, m: { w: 0.72, s: [[[0.02, 0.52], [0.02, 1]], [[0.02, 0.66], [0.17, 0.51], [0.31, 0.62], [0.32, 1]], [[0.32, 0.66], [0.47, 0.51], [0.62, 0.62], [0.65, 1]]] },
  n: { w: 0.48, s: [[[0.02, 0.52], [0.02, 1]], [[0.02, 0.68], [0.2, 0.51], [0.38, 0.62], [0.41, 1]]] }, o: { w: 0.5, s: [arc(0.23, 0.75, 0.22, 0.25, -90, 275, 12)] }, r: { w: 0.4, s: [[[0.03, 0.52], [0.02, 1]], [[0.02, 0.7], [0.17, 0.53], [0.35, 0.56]]] },
  s: { w: 0.42, s: [[...arc(0.2, 0.63, 0.16, 0.12, -20, -240, 7), ...arc(0.19, 0.87, 0.17, 0.12, -70, 150, 7)]] }, t: { w: 0.4, s: [[[0.18, 0.2], [0.17, 0.9], [0.32, 1]], [[0.0, 0.5], [0.36, 0.47]]] }, w: { w: 0.7, s: [[[0, 0.52], [0.15, 0.98], [0.33, 0.6], [0.5, 0.98], [0.67, 0.5]]] },
  1: { w: 0.36, s: [[[0.02, 0.2], [0.22, 0.01], [0.21, 1]]] }, 2: { w: 0.66, s: [[...arc(0.3, 0.27, 0.28, 0.26, -170, 35, 9), [0.02, 0.97], [0.64, 0.95]]] }, ' ': { w: 0.42, s: [] },
};

const rng = (seed: number) => { let s = (seed * 2654435761) >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
/** A line through points, as a hand would draw it. */
const path = (points: P[], wobble: number, next: () => number) => {
  const p = points.map(([x, y]): P => [x + (next() - 0.5) * wobble, y + (next() - 0.5) * wobble]);
  if (p.length < 3) return `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`;
  let d = `M${p[0]![0].toFixed(1)} ${p[0]![1].toFixed(1)}`;
  for (let i = 1; i < p.length - 1; i++) { const [x, y] = p[i]!, [u, v] = p[i + 1]!; d += `Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + u) / 2).toFixed(1)} ${((y + v) / 2).toFixed(1)}`; }
  const z = p.at(-1)!;
  return `${d}L${z[0].toFixed(1)} ${z[1].toFixed(1)}`;
};
/** Corners stay corners: letters are drawn segment by segment, curves are given as many points. */
const letterPath = (points: P[], wobble: number, next: () => number) => (points.length > 6 ? path(points, wobble, next) : `M${points.map(([x, y]) => `${(x + (next() - 0.5) * wobble).toFixed(1)} ${(y + (next() - 0.5) * wobble).toFixed(1)}`).join('L')}`);

export function Hand({ text, x, y, size, color, seed = 1, width = 11, tilt = 0, gap = 0.2 }: { text: string; x: number; y: number; size: number; color: string | string[]; seed?: number; width?: number; tilt?: number; gap?: number }) {
  const next = rng(seed), out: ReactNode[] = [];
  let at = 0;
  [...text].forEach((c, i) => {
    const l = LETTERS[c];
    if (!l) throw new Error(`The child never learned to write "${c}".`);
    const s = size * (0.93 + next() * 0.14), up = (next() - 0.5) * size * 0.11 + Math.tan((tilt * Math.PI) / 180) * at, lean = (next() - 0.5) * 7;
    l.s.forEach((stroke, k) => out.push(<path key={`${i}-${k}`} d={letterPath(stroke.map(([u, v]): P => [u * s, v * s]), size * 0.035, next)} transform={`translate(${(x + at).toFixed(1)} ${(y + up).toFixed(1)}) rotate(${lean.toFixed(1)})`} stroke={typeof color === 'string' ? color : color[i % color.length]} strokeWidth={width * (0.85 + next() * 0.3)} />));
    at += (l.w + gap) * s;
  });
  return <>{out}</>;
}

/** Wax on paper: strokes with ragged edges, broken by the grain. */
export const Wax = ({ id = 'wax', grain = 0.55, seed = 4, children }: { id?: string; grain?: number; seed?: number; children: ReactNode }) => (
  <>
    <filter id={id} x="0" y="0" width="100%" height="100%" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.16" numOctaves={2} seed={seed} result="edge" />
      <feDisplacementMap in="SourceGraphic" in2="edge" scale={9} xChannelSelector="R" yChannelSelector="G" result="rough" />
      <feTurbulence type="fractalNoise" baseFrequency="0.33 0.4" numOctaves={3} seed={seed + 3} result="tooth" />
      <feColorMatrix in="tooth" type="matrix" values={`0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  9 0 0 0 ${(-9 * grain + 1.0).toFixed(2)}`} result="holes" />
      <feComposite in="rough" in2="holes" operator="in" />
    </filter>
    <g filter={`url(#${id})`} fill="none" strokeLinecap="round" strokeLinejoin="round">{children}</g>
  </>
);

/** A patch filled in with to-and-fro strokes. */
function Scribble({ box: [x, y, w, h], color, seed = 1, width = 13, step = 15, slant = 0.25 }: { box: [number, number, number, number]; color: string; seed?: number; width?: number; step?: number; slant?: number }) {
  const next = rng(seed), p: P[] = [], n = Math.round(h / step);
  for (let i = 0; i <= n; i++) { const yy = y + (i / n) * h; const a: P = [x + next() * 9 - 2, yy + slant * step], b: P = [x + w - next() * 9 + 2, yy - slant * step * 2]; p.push(...(i % 2 ? [b, a] : [a, b])); }
  return <path d={`M${p.map(([u, v]) => `${u.toFixed(1)} ${v.toFixed(1)}`).join('L')}`} stroke={color} strokeWidth={width} opacity={0.92} />;
}
const Line = ({ p, color, seed = 1, width = 12, wobble = 5, sharp = false }: { p: P[]; color: string; seed?: number; width?: number; wobble?: number; sharp?: boolean }) => <path d={(sharp ? letterPath : path)(p, wobble, rng(seed))} stroke={color} strokeWidth={width} />;
const Box = ({ box: [x, y, w, h], color, seed = 1, width = 12 }: { box: [number, number, number, number]; color: string; seed?: number; width?: number }) => { const n = rng(seed), j = () => (n() - 0.5) * 9; return <path d={`M${x + j()} ${y + j()}L${x + w + j()} ${y + j()}L${x + w + j()} ${y + h + j()}L${x + j()} ${y + h + j()}L${x - 4 + j()} ${y - 6 + j()}`} stroke={color} strokeWidth={width} />; };
const Sun = ({ x, y, r, color, rays = 11, seed = 2 }: { x: number; y: number; r: number; color: string; rays?: number; seed?: number }) => {
  const next = rng(seed), spiral = Array.from({ length: 60 }, (_, i): P => { const a = i * 0.62, k = r * (1 - i / 64); return [x + Math.cos(a) * k, y + Math.sin(a) * k]; });
  return <><path d={path(spiral, 6, next)} stroke={color} strokeWidth={12} />{Array.from({ length: rays }, (_, i) => { const a = (i / rays) * Math.PI * 2 + next() * 0.2, k = r * (1.55 + next() * 0.5); return <path key={i} d={path([[x + Math.cos(a) * r * 1.25, y + Math.sin(a) * r * 1.25], [x + Math.cos(a) * k, y + Math.sin(a) * k]], 5, next)} stroke={color} strokeWidth={11} />; })}</>;
};
const Bloom = ({ x, y, h, color, seed }: { x: number; y: number; h: number; color: string; seed: number }) => { const n = rng(seed); return <><Line p={[[x, y], [x + (n() - 0.5) * 14, y - h]]} color="#5c8248" seed={seed} width={9} />{Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2 + n(); return <Line key={i} p={[[x, y - h], [x + Math.cos(a) * 20, y - h + Math.sin(a) * 20]]} color={color} seed={seed + i} width={12} wobble={3} />; })}</>; };

/** Old paper: creases, stains, and edges that have been in a bag for years. */
const Sheet = ({ w, h, color, seed, folds, children }: { w: number; h: number; color: string; seed: number; folds: [P, P][]; children: ReactNode }) => (
  <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
    <defs>
      <filter id={`fibre${seed}`} x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.011 0.014" numOctaves={4} seed={seed} /><feColorMatrix type="matrix" values="0 0 0 0 0.42  0 0 0 0 0.27  0 0 0 0 0.10  1.5 0 0 0 -0.62" /></filter>
      <filter id={`speck${seed}`} x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves={2} seed={seed + 5} /><feColorMatrix type="matrix" values="0 0 0 0 0.3  0 0 0 0 0.2  0 0 0 0 0.1  0.9 0 0 0 -0.44" /></filter>
      <radialGradient id={`edge${seed}`} cx="50%" cy="50%" r="72%"><stop offset="62%" stopColor="#7a5122" stopOpacity="0" /><stop offset="100%" stopColor="#7a5122" stopOpacity="0.38" /></radialGradient>
    </defs>
    <rect width={w} height={h} fill={color} /><rect width={w} height={h} filter={`url(#fibre${seed})`} opacity={0.22} /><rect width={w} height={h} filter={`url(#speck${seed})`} opacity={0.5} />
    {children}
    {folds.map(([a, b], i) => <g key={i}><path d={`M${a.join(' ')}L${b.join(' ')}`} stroke="#6d4a22" strokeOpacity={0.36} strokeWidth={3.5} /><path d={`M${a[0] + 3} ${a[1] + 3}L${b[0] + 3} ${b[1] + 3}`} stroke="#fff6dc" strokeOpacity={0.6} strokeWidth={3.5} /></g>)}
    <rect width={w} height={h} fill={`url(#edge${seed})`} />
  </svg>
);

const BLUE = '#2c479c', RED = '#b2402f', GOLD = '#d9971f', GREEN = '#5c8248', BROWN = '#7b4a2a', NAVY = '#263a72', PINK = '#c4707c';

/** The front of the envelope. Rain has had most of the name. */
export const ENVELOPE = [1600, 1100] as const;
export function Envelope() {
  const [w, h] = ENVELOPE;
  return (
    <Sheet w={w} h={h} color="#ead9b2" seed={7} folds={[[[1040, 0], [1062, h]]]}>
      <defs>
        <filter id="rain" x="0" y="0" width="100%" height="100%" filterUnits="userSpaceOnUse"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.02" numOctaves={3} seed={9} result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale={150} xChannelSelector="R" yChannelSelector="G" /><feGaussianBlur stdDeviation="21 25" /></filter>
        <filter id="tide" x="0" y="0" width="100%" height="100%" filterUnits="userSpaceOnUse"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves={3} seed={3} result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale={120} xChannelSelector="R" yChannelSelector="G" /></filter>
      </defs>
      <Wax>
        <Hand text="To Mr P" x={170} y={400} size={176} color={BLUE} seed={5} width={18} tilt={-1} />
        <Hand text="12 Willow Lane" x={180} y={724} size={150} color={BLUE} seed={12} width={17} tilt={-0.8} gap={0.17} />
        <Box box={[1290, 96, 214, 246]} color={RED} seed={3} width={15} />
        <Sun x={1396} y={196} r={40} color={GOLD} rays={9} seed={8} />
        <Scribble box={[1312, 286, 172, 38]} color={GREEN} seed={9} width={14} step={12} />
      </Wax>
      <g filter="url(#tide)"><ellipse cx={1210} cy={480} rx={330} ry={160} fill="#c8b48a" opacity={0.5} /><ellipse cx={1210} cy={480} rx={330} ry={160} fill="none" stroke="#8d6d3c" strokeOpacity={0.5} strokeWidth={7} /><ellipse cx={1150} cy={505} rx={205} ry={98} fill="#d9c89f" opacity={0.6} /></g>
      <g filter="url(#rain)" opacity={0.72} fill="none" strokeLinecap="round"><Hand text="ostman" x={985} y={352} size={176} color="#5f6f9c" seed={6} width={24} /></g>
      <g fill="none" stroke="#55504a" strokeOpacity={0.34} strokeWidth={6}><circle cx={1180} cy={196} r={92} strokeDasharray="210 26 150 40" /><circle cx={1180} cy={196} r={66} strokeDasharray="120 60 170 30" />{[0, 1, 2].map((i) => <path key={i} d={`M1276 ${160 + i * 32}q24 -16 48 0t48 0t48 0`} />)}</g>
    </Sheet>
  );
}

/** What was inside. */
export const DRAWING = [1600, 1130] as const;
export function Drawing() {
  const [w, h] = DRAWING, X = 1310;
  return (
    <Sheet w={w} h={h} color="#f0e5c8" seed={21} folds={[[[800, 0], [796, h]], [[0, 566], [w, 560]]]}>
      <Wax id="waxd" grain={0.53} seed={11}>
        <Hand text="THANK YOU" x={96} y={112} size={126} color={[RED, GOLD, BLUE, GREEN, RED, RED, PINK, GOLD, BLUE]} seed={31} width={19} tilt={-0.6} gap={0.17} />
        <Hand text="MR POSTMAN" x={100} y={312} size={112} color={[BLUE, RED, RED, GREEN, GOLD, PINK, BLUE, RED, GREEN, GOLD]} seed={37} width={18} tilt={-0.6} gap={0.16} />
        {/* The postman: cap, one great lamp, a red body, a bag, and legs that go on and on. */}
        <g transform={`translate(${2 * X + 6} 0) scale(-1 1)`}>
        <Scribble box={[X - 74, 128, 160, 44]} color={NAVY} seed={41} width={15} step={12} /><Line p={[[X - 96, 184], [X + 10, 180], [X + 118, 188]]} color={NAVY} seed={42} width={19} />
        <Box box={[X - 62, 196, 134, 128]} color={RED} seed={43} width={15} />
        <Sun x={X + 24} y={256} r={42} color={GOLD} rays={0} seed={44} />
        {[-24, -6, 13, 31].map((a, i) => { const r = (a * Math.PI) / 180; return <Line key={a} p={[[X + 98 + Math.cos(r) * 6, 256 + Math.sin(r) * 50], [X + 98 + Math.cos(r) * (92 + (i % 2) * 26), 256 + Math.sin(r) * 150]]} color={GOLD} seed={45 + i} width={14} />; })}
        <Line p={[[X - 34, 250], [X - 20, 254]]} color={NAVY} seed={49} width={17} /><Line p={[[X - 26, 300], [X + 4, 310], [X + 34, 298]]} color={NAVY} seed={50} width={11} />
        <Line p={[[X + 2, 328], [X + 2, 368]]} color={NAVY} seed={51} width={15} />
        <Box box={[X - 66, 372, 138, 218]} color={RED} seed={52} width={16} /><Scribble box={[X - 54, 384, 114, 194]} color={RED} seed={53} width={14} step={19} />
        <Line p={[[X - 68, 396], [X - 132, 470], [X - 176, 420], [X - 190, 372]]} color={NAVY} seed={54} width={15} /><Line p={[[X + 74, 398], [X + 122, 486], [X + 134, 580]]} color={NAVY} seed={55} width={15} />
        <Line p={[[X - 60, 378], [X + 20, 470], [X + 96, 566]]} color={BROWN} seed={56} width={13} /><Scribble box={[X + 78, 574, 106, 78]} color={BROWN} seed={57} width={15} step={14} />
        <Line p={[[X - 36, 594], [X - 40, 780], [X - 38, 966]]} color={NAVY} seed={58} width={16} /><Line p={[[X + 38, 594], [X + 44, 780], [X + 42, 966]]} color={NAVY} seed={59} width={16} />
        <Line p={[[X - 38, 966], [X - 84, 972]]} color={BROWN} seed={60} width={22} /><Line p={[[X + 42, 966], [X + 92, 972]]} color={BROWN} seed={61} width={22} />
        {/* His hand up, a letter in it. */}
        <Box box={[X - 246, 296, 96, 66]} color={BLUE} seed={62} width={10} /><Line p={[[X - 244, 300], [X - 198, 334], [X - 152, 298]]} color={BLUE} seed={63} width={9} />
        </g>
        {/* The house, and who lived there. */}
        <Box box={[150, 756, 236, 208]} color={GOLD} seed={64} width={16} /><Scribble box={[164, 772, 208, 180]} color={GOLD} seed={65} width={12} step={24} /><Line sharp p={[[118, 764], [268, 612], [420, 762]]} color={RED} seed={66} width={18} /><Box box={[246, 852, 62, 110]} color={GREEN} seed={67} width={14} /><Scribble box={[254, 862, 46, 92]} color={GREEN} seed={68} width={12} step={16} />
        <Sun x={566} y={756} r={25} color={PINK} rays={0} seed={69} /><Line p={[[534, 742], [544, 716], [572, 712], [600, 724], [604, 752]]} color={BROWN} seed={70} width={13} />
        <Line sharp p={[[566, 790], [518, 904], [618, 902], [568, 790]]} color={PINK} seed={71} width={14} /><Scribble box={[540, 836, 52, 60]} color={PINK} seed={72} width={11} step={14} /><Line p={[[560, 816], [634, 760], [650, 718]]} color={BROWN} seed={73} width={11} /><Line p={[[556, 820], [500, 862]]} color={BROWN} seed={74} width={11} /><Line p={[[550, 906], [548, 966]]} color={BROWN} seed={75} width={11} /><Line p={[[588, 906], [590, 966]]} color={BROWN} seed={76} width={11} />
        {Array.from({ length: 46 }, (_, i) => { const n = rng(80 + i), x = 60 + i * 33 + n() * 14; return <Line key={i} p={[[x, 1004], [x + 8, 984 - n() * 26]]} color={GREEN} seed={90 + i} width={10} wobble={3} />; })}
        <Scribble box={[50, 1000, 1496, 40]} color={GREEN} seed={140} width={14} step={14} slant={0.1} />
        {([[690, 118, GOLD], [772, 92, RED], [858, 128, BLUE], [938, 96, PINK], [1040, 126, RED], [1476, 104, GOLD], [1120, 84, PINK], [462, 74, BLUE]] as const).map(([x, hh, c], i) => <Bloom key={x} x={x} y={996} h={hh} color={c} seed={150 + i * 9} />)}
      </Wax>
    </Sheet>
  );
}
