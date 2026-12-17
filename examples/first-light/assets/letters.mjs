// The outlines of the name in Space Grotesk Bold (SIL Open Font License), for the 3D title: models/letters.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../../../package.json'));
const { default: opentype } = await import('file://' + require.resolve('opentype.js').replace(/\\/g, '/'));
const file = readFileSync(join(here, '../../../node_modules/@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff'));
const font = opentype.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const round = (v) => Math.round(v * 1e5) / 1e5;
let x = 0;
const tracking = 0.012;
const glyphs = [];
const all = font.stringToGlyphs('KineLume');
all.forEach((glyph, i) => {
  glyphs.push({ x: round(x), commands: glyph.getPath(0, 0, 1).commands.map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => /^(type|[xy][12]?)$/.test(k)).map(([k, v]) => [k, typeof v === 'number' ? round(v) : v]))) });
  x += glyph.advanceWidth / font.unitsPerEm + (all[i + 1] ? font.getKerningValue(glyph, all[i + 1]) / font.unitsPerEm : 0) + tracking;
});
writeFileSync(join(here, '../models/letters.json'), JSON.stringify({ advance: round(x - tracking), glyphs }));
console.log(`${glyphs.length} letters, ${x.toFixed(2)} em wide`);
