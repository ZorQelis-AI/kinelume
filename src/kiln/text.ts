// Lettering: any TrueType, OpenType or WOFF font as outlines.
import type { Font } from 'opentype.js';
import { KilnError } from './kernel';
import { outline, type Outline, type Vec2 } from './outline';

export interface TextOptions {
  /** Height of the letters' em square, in model units. */
  size?: number;
  /** Extra space between letters, as a share of the size. */
  spacing?: number;
  /** Lines are separated by "\n"; `line` is their distance as a share of the size. */
  line?: number;
  align?: 'left' | 'center' | 'right';
  /** Straight pieces per curve. */
  detail?: number;
}

/** The loops of some text, y up, its first baseline on y = 0. */
export function textLoops(font: Font, text: string, { size = 1, spacing = 0, line = 1.2, align = 'center', detail = 10 }: TextOptions = {}): Vec2[][] {
  const loops: Vec2[][] = [];
  const options = { kerning: true, letterSpacing: spacing };
  text.split('\n').forEach((row, n) => {
    const width = font.getAdvanceWidth(row, size, options);
    const left = align === 'left' ? 0 : align === 'right' ? -width : -width / 2;
    let loop: Vec2[] = [];
    let x = 0, y = 0;
    // Repeated points would make edges of no length.
    const put = (px: number, py: number) => { const q = loop[loop.length - 1]; if (!q || Math.hypot(q[0] - px, q[1] + py) > size * 1e-4) loop.push([px, -py]); };
    const close = () => {
      const [a, b] = [loop[0], loop[loop.length - 1]];
      if (a && b && loop.length > 1 && Math.hypot(a[0] - b[0], a[1] - b[1]) <= size * 1e-4) loop.pop();
      if (loop.length > 2) loops.push(loop);
      loop = [];
    };
    for (const c of font.getPath(row, left, n * line * size, size, options).commands) {
      if (c.type === 'Z') { close(); continue; }
      if (c.type === 'M') { close(); put(c.x, c.y); }
      else if (c.type === 'L') put(c.x, c.y);
      else for (let i = 1; i <= detail; i++) {
        const t = i / detail, u = 1 - t;
        if (c.type === 'Q') put(u * u * x + 2 * u * t * c.x1 + t * t * c.x, u * u * y + 2 * u * t * c.y1 + t * t * c.y);
        else put(u ** 3 * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x, u ** 3 * y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y);
      }
      x = c.x; y = c.y;
    }
    close();
  });
  return loops;
}

/** Characters a font has no picture for (they would come out as empty boxes). */
export const missingLetters = (font: Font, text: string) => [...new Set([...text].filter((c) => c.trim() && font.charToGlyphIndex(c) === 0))];

export interface Typeface {
  /** Text as an outline: centred on x = 0 (see `align`), its first baseline on y = 0. */
  outline(text: string, options?: TextOptions): Outline;
}

const BUNDLED = '@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff';

/** The bytes of a font: from the project (or the bundled one) in a page, from disk in Node. */
async function read(path: string | undefined): Promise<ArrayBuffer> {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    if (path) (window as any).__klUsed?.(path);
    const response = await fetch(path ? `/project/${path.replace(/\\/g, '/').replace(/^\.?\//, '')}` : `/npm/${BUNDLED}`);
    if (!response.ok) throw new KilnError(`Font not found: ${path ?? 'the bundled font'} (${response.status}). Paths start at the project folder.`);
    return response.arrayBuffer();
  }
  const [{ readFileSync }, { createRequire }] = await Promise.all([import('node:fs'), import('node:module')]);
  const data = readFileSync(path ?? createRequire(import.meta.url).resolve(BUNDLED));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

const faces = new Map<string, Promise<Typeface>>();

/** Loads a font for lettering: a .ttf, .otf or .woff file of the project, or Space Grotesk Bold when no path is given. */
export function typeface(path?: string): Promise<Typeface> {
  let face = faces.get(path ?? '');
  if (!face) {
    face = (async () => {
      const [{ default: opentype }, data] = await Promise.all([import('opentype.js'), read(path)]);
      let font: Font;
      try { font = opentype.parse(data); } catch (error) {
        throw new KilnError(`${path ?? 'The bundled font'} could not be read (${(error as Error).message}). Use a .ttf, .otf or .woff file; .woff2 has to be converted first.`);
      }
      return {
        outline(text: string, options?: TextOptions) {
          const missing = missingLetters(font, text);
          if (missing.length) throw new KilnError(`The font ${path ?? 'Space Grotesk'} has no ${missing.map((c) => `"${c}"`).join(', ')}. Use a font that has, or other text.`);
          const loops = textLoops(font, text, options);
          if (!loops.length) throw new KilnError(`"${text}" has nothing to draw.`);
          return outline.fromLoops(loops);
        },
      };
    })();
    faces.set(path ?? '', face);
    face.catch(() => faces.delete(path ?? ''));
  }
  return face;
}
