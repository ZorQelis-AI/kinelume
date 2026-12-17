// Reusable, verified pieces. Copy what you need into your own project.
//   CodeWindow   a code editor that types itself            (Live: photographed each changed frame)
//   Terminal     command-line output that appears line by line (Live)
//   Bars         a bar chart whose bars wipe in, from real numbers (GPU only, cheap)
//   Mark         a simple SVG logo mark
//   roundedPolygon  points for shape.extrude with rounded corners (3D logos)
// Styles are in recipes.css and use the theme's CSS variables, so they follow whichever direction is active.
import { Live, Motion, type MotionProps } from 'kinelume';

// ---- code window ----
/** One piece of text and the class that colours it (tok-tag, tok-attr, tok-str, tok-dim, or none). */
export type Seg = [text: string, cls?: string];

const plain = (lines: Seg[][]) => lines.map((line) => line.map(([t]) => t).join('')).join('\n');

/** How long the typing takes, in seconds, so other things can be timed after it. */
export const typingSeconds = (lines: Seg[][], speed = 38) => plain(lines).length / speed;

function Typed({ lines, shown, caret }: { lines: Seg[][]; shown: number; caret: boolean }) {
  let left = shown;
  let row = 0;
  let used = 0;
  for (let r = 0; r < lines.length; r++) {
    used += lines[r]!.reduce((n, [t]) => n + t.length, 0) + 1;
    row = r;
    if (shown < used) break;
  }
  return (
    <pre>
      {lines.map((line, r) => {
        const parts = line.map(([text, cls], i) => {
          const part = text.slice(0, Math.max(0, left));
          left -= text.length;
          return part ? <span key={i} className={cls}>{part}</span> : null;
        });
        left -= 1; // the line break
        return <div key={r} style={{ minHeight: '1.55em' }}>{parts}{caret && r === row ? <span className="caret" /> : null}</div>;
      })}
    </pre>
  );
}

/** Types `lines` from scene time `from`, `speed` characters a second. Give it a position and size in CSS (class "code"). */
export function CodeWindow({ file, lines, from = 1, speed = 38, ...motion }: Omit<MotionProps, 'children'> & { file: string; lines: Seg[][]; from?: number; speed?: number }) {
  const length = plain(lines).length;
  return (
    <Live {...motion} className={`code ${motion.className ?? ''}`}>
      {({ time }) => (
        <>
          <div className="code-bar"><i /><i /><i /><span>{file}</span></div>
          <Typed lines={lines} shown={Math.floor(Math.max(0, time - from) * speed)} caret={time < from + length / speed || Math.floor(time * 2) % 2 === 0} />
        </>
      )}
    </Live>
  );
}

// ---- terminal ----
export type TerminalLine = { text: string; tone?: 'prompt' | 'error' | 'warn' | 'ok' | 'dim'; at: number };

/** Each line appears at its `at` (seconds from the start of the scene). Position and size it in CSS (class "term"). */
export function Terminal({ lines, ...motion }: Omit<MotionProps, 'children'> & { lines: TerminalLine[] }) {
  return (
    <Live {...motion} className={`term ${motion.className ?? ''}`}>
      {({ time }) => (
        <pre>
          {lines.filter((line) => time >= line.at).map((line, i) => (
            <div key={i} className={line.tone ? `t-${line.tone}` : undefined} style={{ minHeight: '1.55em' }}>{line.text}</div>
          ))}
          {Math.floor(time * 2) % 2 === 0 ? <span className="caret" /> : null}
        </pre>
      )}
    </Live>
  );
}

// ---- bar chart ----
export interface BarRow { name: string; value: number; /** The row to draw attention to. */ lead?: boolean }

/**
 * Horizontal bars from real numbers. The longest bar fills the track; each bar wipes in left to right.
 * Everything here moves on the GPU, so it costs almost nothing to render.
 */
export function Bars({ rows, at = 1, step = 0.4, unit = '', decimals = 1 }: { rows: BarRow[]; at?: number; step?: number; unit?: string; decimals?: number }) {
  const max = Math.max(...rows.map((r) => r.value));
  return (
    <div className="bars">
      {rows.map((row, i) => (
        <div className="bar-row" key={row.name}>
          <Motion enter="fade" at={at + i * step} className="bar-name">{row.name}</Motion>
          <div className="bar-track">
            <Motion enter="reveal" at={at + i * step + 0.1} duration={0.9} className={`bar-fill ${row.lead ? 'lead' : 'rest'}`} style={{ width: `${(row.value / max) * 100}%` }}>
              {row.value.toFixed(decimals)}{unit}
            </Motion>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- logo mark and 3D helper ----
/** A disc with a play triangle cut out of it. Pass the colours from the theme. */
export const Mark = ({ size, disc, cut }: { size: number; disc: string; cut: string }) => (
  <svg width={size} height={size} viewBox="0 0 200 200" fill="none">
    <circle cx="100" cy="100" r="100" fill={disc} />
    <path d="M78 56 L78 144 Q78 154 87 149 L148 108 Q156 100 148 92 L87 51 Q78 46 78 56 Z" fill={cut} />
  </svg>
);

/** A polygon with rounded corners, as points for `shape.extrude(points, depth)`. */
export function roundedPolygon(corners: [number, number][], radius: number, steps = 10): [number, number][] {
  const out: [number, number][] = [];
  const n = corners.length;
  const unit = (x: number, y: number): [number, number] => { const l = Math.hypot(x, y); return [x / l, y / l]; };
  for (let i = 0; i < n; i++) {
    const [px, py] = corners[(i + n - 1) % n]!;
    const [cx, cy] = corners[i]!;
    const [nx, ny] = corners[(i + 1) % n]!;
    const a = unit(px - cx, py - cy);
    const b = unit(nx - cx, ny - cy);
    const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])));
    const reach = radius / Math.tan(angle / 2);
    const bis = unit(a[0] + b[0], a[1] + b[1]);
    const centre: [number, number] = [cx + bis[0] * (radius / Math.sin(angle / 2)), cy + bis[1] * (radius / Math.sin(angle / 2))];
    const from = Math.atan2(cy + a[1] * reach - centre[1], cx + a[0] * reach - centre[0]);
    const to = Math.atan2(cy + b[1] * reach - centre[1], cx + b[0] * reach - centre[0]);
    let sweep = to - from;
    while (sweep > Math.PI) sweep -= Math.PI * 2;
    while (sweep < -Math.PI) sweep += Math.PI * 2;
    for (let s = 0; s <= steps; s++) {
      const t = from + (sweep * s) / steps;
      out.push([centre[0] + Math.cos(t) * radius, centre[1] + Math.sin(t) * radius]);
    }
  }
  return out;
}
