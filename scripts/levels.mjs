// Measures every instrument of kinelume/score and writes the gains that make them equally loud: src/audio/levels.ts.
//   node --import tsx scripts/levels.mjs
import { writeFileSync } from 'node:fs';
import { RATE, loudnessOf } from '../src/audio/dsp.ts';
import { voice } from '../src/audio/voices.ts';
import { INSTRUMENTS } from '../src/score/instruments.ts';

/** The note each is judged by: somewhere in the middle of what it usually plays. */
const NOTE = { upright: 38, bass: 36, sub: 33, acid: 38, timpani: 45, glockenspiel: 84, celesta: 76, musicbox: 79, kalimba: 72, whistle: 79, flute: 74, chimes: 65, bell: 60, bowl: 55, glass: 76, xylophone: 76, lyre: 50, fiddle: 57, brass: 53, horn: 53, tom: 50 };
const lines = [];
for (const [name, { family }] of Object.entries(INSTRUMENTS)) {
  const drum = family === 'drum', pitch = NOTE[name] ?? 60;
  let loud = 0, peak = 0;
  // Three notes, as the ear judges an instrument by more than one; eight strokes, as no two are alike.
  for (const [k, p] of (drum ? [pitch, pitch, pitch, pitch, pitch, pitch, pitch, pitch] : [pitch - 5, pitch, pitch + 7]).entries()) {
    const sound = voice(name, { pitch: drum && name !== 'tom' ? 60 : p, seconds: 0.9, velocity: 0.7, settings: {}, seed: k });
    const head = sound.map((c) => { const x = new Float32Array(Math.round(RATE * (drum ? 0.4 : 1))); x.set(c.subarray(0, x.length)); return x; });
    loud += loudnessOf(head) / (drum ? 8 : 3);
    for (const c of sound) for (const v of c) peak = Math.max(peak, Math.abs(v));
    if (!Number.isFinite(peak) || Number.isNaN(loud)) throw new Error(`${name} makes a sound that is not a number.`);
  }
  // Strokes are meant to stand out of the notes; nothing peaks over 0.9.
  const gain = Math.min(10 ** (((drum ? -17 : -21) - loud) / 20), 0.9 / peak);
  lines.push(`  ${name}: [${gain.toFixed(3)}, ${drum}],`);
  console.log(name.padEnd(14), loud.toFixed(1).padStart(6), 'LUFS  peak', peak.toFixed(2), ' gain', gain.toFixed(3));
}
writeFileSync(new URL('../src/audio/levels.ts', import.meta.url), `// Written by scripts/levels.mjs: the gain that makes each instrument as loud as the others, and whether its notes have no length.
import type { InstrumentName } from '../score/instruments';

export const LEVELS: Record<InstrumentName, [gain: number, stroke: boolean]> = {
${lines.join('\n')}
};
`);
