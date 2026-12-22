// Writes the logo files (brand/svg) from the mark's geometry: node --import tsx brand/build.ts
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import { box, colours, mark } from './mark';

const out = join(dirname(fileURLToPath(import.meta.url)), 'svg');
mkdirSync(out, { recursive: true });
for (const file of readdirSync(out)) if (file.endsWith('.svg')) rmSync(join(out, file));

const bytes = readFileSync(createRequire(import.meta.url).resolve('@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff'));
const font = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);

const f = (v: number) => String(Math.round(v * 100) / 100);
/** Text as one path, and the box of its ink. */
function letters(text: string, x: number, baseline: number, size: number, spacing = -0.035) {
  const path = font.getPath(text, x, baseline, size, { kerning: true, letterSpacing: spacing });
  const { x1, x2, y1, y2 } = path.getBoundingBox();
  return { d: path.toPathData(2), x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}
const drawn = (body: string, beam: string) => `<path fill="${body}" d="${mark.body}"/><path fill="${beam}" d="${mark.beam}"/>`;
const write = (name: string, { x, y, width, height }: typeof box, body: string) =>
  writeFileSync(join(out, `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x, y, width, height].map(f).join(' ')}" role="img" aria-label="KineLume">${body}</svg>\n`);

for (const [suffix, body] of [['', colours.ink], ['-reversed', colours.porcelain]] as const) {
  write(`kinelume-mark${suffix}`, box, drawn(body, colours.flare));

  // The name beside the mark, its capitals centred on it.
  const size = 72, capital = 0.7 * size;
  const name = letters('KineLume', 112, 50 + capital / 2, size);
  write(`kinelume-lockup${suffix}`, { ...box, width: name.x + name.width - box.x }, `${drawn(body, colours.flare)}<path fill="${body}" d="${name.d}"/>`);

  // The name with the mark as its K: the rest of the word stands as high as the mark.
  const rest = letters('ineLume', 92, 90, 80 / 0.7);
  const top = Math.min(box.y, rest.y), foot = Math.max(90, rest.y + rest.height);
  write(`kinelume-wordmark${suffix}`, { x: box.x, y: top, width: rest.x + rest.width - box.x, height: foot - top }, `${drawn(body, colours.flare)}<path fill="${body}" d="${rest.d}"/>`);
}
write('kinelume-mark-mono', box, drawn('currentColor', 'currentColor'));
// The app icon. The K's weight is on its left, so it sits a little to the right of the exact middle.
write('kinelume-icon', { x: 0, y: 0, width: 512, height: 512 }, `<rect width="512" height="512" rx="114" fill="${colours.ink}"/><g transform="translate(${f(256 - 53 * 3.5 + 6)} ${f(256 - 50 * 3.5)}) scale(3.5)">${drawn(colours.porcelain, colours.flare)}</g>`);
write('favicon', { x: 13, y: 10, width: 80, height: 80 }, `<style>.b{fill:${colours.ink}}@media (prefers-color-scheme:dark){.b{fill:${colours.porcelain}}}</style><path class="b" d="${mark.body}"/><path fill="${colours.flare}" d="${mark.beam}"/>`);
console.log('brand/svg written');
