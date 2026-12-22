// A jig from the coast, in G: six quick beats to a bar of two seconds. Every part of the building brings one more player
// in; then it is dark, and when the lamp is lit (24 s) the whole horizon answers.
import { score } from 'kinelume/score';

export default score({ tempo: 180, beats: 6, seed: 12, room: { seconds: 1.5, size: 0.5 } }, (m) => {
  const whistle = m.track('whistle', { gain: 0.55, pan: 0.15, room: 0.35, human: 0.5 }), box = m.track('accordion', { gain: 0.55, pan: -0.3, room: 0.2 }), fiddle = m.track('solo', { gain: 0.6, pan: 0.35, attack: 0.04, release: 0.1, vibrato: 0.35, bright: 0.65, room: 0.3 });
  const guitar = m.track('steel', { gain: 0.8, pan: -0.15, damp: 0.12, room: 0.15, human: 0.4 }), bass = m.track('upright', { gain: 1, room: 0.08 }), drone = m.track('harmonium', { gain: 0.45, room: 0.3 });
  const drum = m.track('frame', { gain: 0.5, room: 0.18, human: 0.4 }), jingle = m.track('tambourine', { gain: 0.3, pan: 0.4, room: 0.2 }), glock = m.track('glockenspiel', { gain: 0.42, pan: 0.45, room: 0.35 }), spoons = m.track('block', { gain: 0.32, pan: -0.45, room: 0.15 });
  const strings = m.track('strings', { gain: 0.8, attack: 0.5, release: 0.9, bright: 0.55, room: 0.5 }), horn = m.track('horn', { gain: 0.8, attack: 0.2, room: 0.5 }), sweep = m.track('pad', { gain: 0.6, cutoff: 1700, attack: 0.6, release: 1.4, room: 0.45 }), timpani = m.track('timpani', { gain: 0.6, room: 0.4 }), bell = m.track('bell', { gain: 0.4, room: 0.5 });

  /** A tune of eight bars, and the two chords under each of them. */
  const TUNE = ['G4 B4 D5 G5 D5 B4', 'C5 E5 C5 B4 D5 B4', 'A4 B4 C5 D5 E5 F#5', 'G5:2 E5 D5:3', 'G5 F#5 G5 E5 D5 B4', 'C5 E5 G5 D5 B4 G4', 'A4 C5 E5 D5 C5 A4', 'G4:3 G5:3'];
  const CHORDS: [string, string, string, string][] = [['G2', '[G3 B3 D4 G4]', 'D3', '[G3 B3 D4 G4]'], ['C3', '[G3 C4 E4]', 'G2', '[G3 B3 D4]'], ['A2', '[A3 C4 E4]', 'D3', '[A3 D4 F#4]'], ['G2', '[B3 D4 G4]', 'D3', '[A3 D4 F#4]'], ['E3', '[G3 B3 E4]', 'G2', '[G3 B3 D4]'], ['C3', '[G3 C4 E4]', 'G2', '[G3 B3 D4]'], ['A2', '[A3 C4 E4]', 'D3', '[A3 C4 F#4]'], ['G2', '[G3 B3 D4 G4]', 'G2', '[G3 B3 D4 G4]']];

  // 0 s: the harbour. A drone and a whistle, no hurry.
  drone.note(0.5, ['G3', 'D4'], 11, 0.45); whistle.play(3.5, 'D5:1.5 G5:2.5 F#5 E5 D5:2.5', { velocity: 0.55 });
  // 4 s: the building, a part and a player for every bar.
  for (let bar = 0; bar < 7; bar++) {
    const at = 12 + bar * 6, [b1, c1, b2, c2] = CHORDS[bar]!, loud = 0.62 + bar * 0.018;
    drum.hits(at, bar < 1 ? 'X..x..' : 'X.xx.x', { step: 1, velocity: 0.6 }); bass.play(at, `${b1}:2 . ${b2}:2 .`, { velocity: loud });
    if (bar >= 1) guitar.play(at, `${c1}! . ${c1}? ${c2} . ${c2}?`, { velocity: loud });
    if (bar >= 2) spoons.hits(at, 'x.ox.o', { step: 1, velocity: 0.55, note: 'E4' }); if (bar >= 3) jingle.hits(at, 'o.xo.x', { step: 1, velocity: 0.6 });
    if (bar >= 4) glock.play(at, TUNE[bar]!, { velocity: 0.42, transpose: 12 }); if (bar >= 5) fiddle.play(at, TUNE[bar]!, { velocity: 0.62, transpose: -12, hold: 0.8 }); if (bar >= 6) box.play(at, `${c1}:3 ${c2}:3`, { velocity: 0.55 });
    whistle.play(at, TUNE[bar]!, { velocity: loud, hold: 0.72 });
  }
  // 18 s: all of it. The band stops for each of the three lines, then plays the tune out.
  const [, c] = CHORDS[0]!;
  for (const [k, beat] of [54.5, 56, 57.5].entries()) { guitar.play(beat, c, { velocity: 0.85 }); box.play(beat, c, { velocity: 0.7, hold: 0.7 }); bass.note(beat, 'G2', 1, 0.85); drum.note(beat, 'C4', 1, 0.9); fiddle.note(beat, ['B4', 'D5', 'G5'][k]!, 0.9, 0.75); whistle.note(beat, ['D5', 'G5', 'B5'][k]!, 0.8, 0.7); }
  for (const who of [whistle, fiddle]) who.play(60, 'A4 C5 E5 D5 C5 A4', { velocity: 0.72, hold: 0.75, transpose: who === fiddle ? -12 : 0 }); guitar.play(60, '[A3 C4 E4]! . [A3 C4 E4] [A3 C4 F#4] . [A3 C4 F#4]', { velocity: 0.75 }); box.play(60, '[A3 C4 E4]:3 [A3 C4 F#4]:3', { velocity: 0.6 }); bass.play(60, 'A2:2 . D3:2 .', { velocity: 0.78 }); drum.hits(60, 'X.xx.x', { step: 1, velocity: 0.75 }); jingle.hits(60, 'o.xo.x', { step: 1, velocity: 0.7 });
  // 22 s: night. One held breath, and the light (24 s): it goes round, and the sound goes round with it.
  strings.note(66, ['D3', 'A3', 'C4'], 5.9, 0.4).volume([[66, 0.3], [71.9, 1.2], [72, 1]]); drone.note(66, ['D3', 'A3'], 5.8, 0.35); for (let k = 0; k < 10; k++) timpani.note(68.5 + k * 0.34, 'D3', 0.4, 0.14 + k * 0.055);
  timpani.note(72, 'G2', 5, 0.95); bell.note(72, 'G4', 6, 0.5); horn.play(72, '[G3 B3 D4]:6 [E3 G3 C4]:3 [D3 G3 B3]:3', { velocity: 0.85 }); strings.play(72, '[G2 D3 B3 D4 G4]:6 [C3 G3 E4 G4 C5]:3 [G2 D3 D4 G4 B4]:3', { velocity: 0.8 });
  sweep.note(72, ['G3', 'D4', 'B4', 'D5'], 12, 0.7).move([[72, -1], [75, 1], [78, -1], [81, 1], [84, -1]]); fiddle.play(72, 'D5:3 G5:2 A5 | B5:3 A5:1.5 G5:1.5', { velocity: 0.75, hold: 1 }); glock.play(72, 'D6 G6 B6 D7 B6 G6 C7 G6 E6 B6 G6 D6', { velocity: 0.4 });
  // 28 s: ashore. The last line of the tune, and a stamp.
  whistle.play(84, 'A4 C5 E5 D5 C5 A4 | G4:2 B4 G5:3', { velocity: 0.68, hold: 0.8 }); guitar.play(84, '[A3 C4 E4]! . [A3 C4 E4]? [A3 C4 F#4] . [A3 C4 F#4]? | [G3 B3 D4 G4]:6', { velocity: 0.75, hold: 1 }); box.play(84, '[A3 C4 E4]:3 [A3 C4 F#4]:3 | [G3 B3 D4]:5', { velocity: 0.55 }); bass.play(84, 'A2:2 . D3:2 . | G2:5', { velocity: 0.8 }); drum.hits(84, 'X.xx.xX..X', { step: 1, velocity: 0.7 }); glock.play(90, 'G5 B5 D6 G6', { step: 0.5, velocity: 0.45 }); drone.note(90, ['G3', 'D4', 'B4'], 11, 0.42);
});
