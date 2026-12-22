// The run. Bowed and struck things of the north, in A minor. While the pack runs there are 135 beats a minute: one for each
// stride, and the drums fall as the paws do. Over the edge time stretches, and at the end there is only the sky.
import { score } from 'kinelume/score';

export default score({ tempo: 60, seed: 33, room: { seconds: 3.2, size: 0.85, damp: 4200 } }, (m) => {
  const fiddle = m.track('fiddle', { gain: 0.75, pan: 0.15, room: 0.5 }), drone = m.track('fiddle', { name: 'drone', gain: 0.5, attack: 0.9, release: 0.8, bright: 0.4, pan: -0.2, room: 0.4 }), lyre = m.track('lyre', { gain: 0.85, pan: 0.35, room: 0.35 });
  const taiko = m.track('taiko', { gain: 0.5, room: 0.3 }), hoof = m.track('frame', { gain: 0.5, pan: -0.25, room: 0.22 }), stick = m.track('rim', { gain: 0.24, pan: 0.35, room: 0.25 });
  const cello = m.track('strings', { name: 'cellos', gain: 0.85, attack: 0.02, release: 0.07, bright: 0.6, players: 4, room: 0.25 }), bass = m.track('strings', { name: 'basses', gain: 0.75, attack: 0.05, release: 0.2, bright: 0.35, room: 0.25 });
  const men = m.track('choir', { name: 'low voices', vowel: 'oh', gain: 0.7, attack: 0.25, release: 0.5, room: 0.45 }), voices = m.track('choir', { vowel: 'ah', gain: 0.75, attack: 0.7, release: 1.6, room: 0.65 });
  const pad = m.track('pad', { gain: 0.6, cutoff: 1100, attack: 1.6, release: 2, room: 0.5 }), star = m.track('celesta', { gain: 0.7, room: 0.7, echo: { time: 0.5, feedback: 0.45, level: 0.35 } }), bell = m.track('bell', { gain: 0.45, room: 0.6 });

  // 0 s: one wolf, and the cold.
  drone.note(0.2, ['A2', 'E3'], 5.4, 0.5); fiddle.play(1, 'A4:1.4 E4:0.5 | G4:0.6 E4:0.5 D4:0.5 | E4:1.3', { velocity: 0.62 }); taiko.note(5.1, 'C4', 1, 0.35).note(5.55, 'C4', 1, 0.5);

  /** The gallop: long, short, short in every stride. */
  const gallop = (beats: number, loud: number, thick: boolean) => {
    for (let b = 0; b < beats; b++) {
      hoof.note(b, 'C4', 0.5, loud * (b % 4 ? 0.72 : 0.95)).note(b + 0.5, 'C4', 0.25, loud * 0.45).note(b + 0.75, 'C4', 0.25, loud * 0.6);
      if (thick && b % 2 === 0) taiko.note(b, 'C4', 1, loud * (b % 4 ? 0.62 : 1)); if (thick && b % 4 === 3) taiko.note(b + 0.5, 'C4', 0.5, loud * 0.6);
      if (thick) stick.note(b + 0.5, 'C4', 0.25, loud * 0.6);
    }
  };
  const drive = (line: string, beats: number, loud: number) => { const notes = line.split(' '); for (let b = 0; b < beats; b++) { const n = notes[Math.floor(b / 2) % notes.length]!; cello.note(b, n, 0.42, loud).note(b + 0.5, n, 0.2, loud * 0.72).note(b + 0.75, n, 0.2, loud * 0.8); if (b % 2 === 0) bass.note(b, `${n.slice(0, -1)}${Number(n.slice(-1)) - 1}`, 1.9, loud * 0.8); } };
  // 6 s: they run.
  m.part({ at: 6, tempo: 135, beats: 4 }, () => {
    gallop(18, 0.8, true); drive('A2 A2 C3 G2 A2 A2 F2 G2 A2', 18, 0.72); lyre.play(1, 'A4 . E4 G4 . A4 . C5 . A4 . G4 . E4 . D4 E4', { step: 0.5, velocity: 0.6 });
    fiddle.play(9, 'A4:1.5 C5:0.5 D5 E5 | G5:1.5 E5:0.5 D5 C5', { velocity: 0.8 }); men.note(9, ['A2', 'E3', 'A3'], 3.6, 0.6).note(13, ['F2', 'C3', 'A3'], 1.9, 0.6).note(15, ['G2', 'D3', 'B3'], 2.6, 0.65);
  });
  // 14 s: the trees. Nearer, darker, only what is under the feet; and it grows.
  m.part({ at: 14, tempo: 135, beats: 4 }, () => {
    gallop(13, 0.62, false); drive('D2 D2 F2 E2 D2 D2 E2', 13, 0.55); for (const b of [0, 4, 8]) taiko.note(b, 'C4', 1, 0.7); for (let k = 0; k < 10; k++) taiko.note(10.5 + k * 0.25, 'C4', 0.25, 0.25 + k * 0.06);
    men.note(0, ['D3', 'A3'], 7.5, 0.5).note(8, ['E3', 'B3'], 5, 0.7); lyre.play(2, 'D5 . A4 . F4 . A4 . E5 . B4 . G#4 . B4', { step: 0.5, velocity: 0.5 }); fiddle.play(8, 'E5:2 F5 E5 | G#5:1.2', { velocity: 0.75 });
  });
  // 20 s: over the edge, at a quarter of the speed. One stroke for each leap.
  voices.note(20.02, ['A3', 'E4', 'A4', 'C5'], 2.3, 0.75).note(22.5, ['F3', 'C4', 'A4', 'C5'], 1.2, 0.72).note(23.7, ['G3', 'D4', 'B4', 'D5'], 1.4, 0.72); drone.note(20, ['A2', 'E3'], 2.4, 0.55).note(22.5, 'F2', 1.2, 0.5).note(23.7, 'G2', 1.2, 0.55); taiko.note(20.02, 'C4', 2, 1);
  for (const [k, at] of [20.2, 21.45, 22.7, 23.95].entries()) { taiko.note(at + 0.02, 'C4', 2, 0.8); fiddle.note(at, ['E5', 'G5', 'A5', 'B5'][k]!, 1.1, 0.6); }
  // 25 s: the howl belongs to the wolf (it is an effect in video.tsx); the music waits for it, then the stars.
  pad.note(25.2, ['F3', 'C4', 'G4', 'A4'], 4, 0.45).note(29, ['D3', 'A3', 'F4', 'E5'], 3.4, 0.5); drone.note(25.2, ['F2', 'C3'], 3.6, 0.3);
  const SKY = ['A4', 'C5', 'E5', 'G5', 'A5', 'B5', 'D6', 'E6', 'C6', 'G5', 'A5', 'E6', 'G6', 'A6']; SKY.forEach((n, k) => { star.note(29.2 + k * 0.225, n, 1, 0.4 + k * 0.012); });
  bell.note(32.4, 'A3', 3, 0.7); taiko.note(32.4, 'C4', 2, 0.55); voices.note(32.4, ['A3', 'E4', 'A4', 'C#5', 'E5'], 2.7, 0.7); pad.note(32.4, ['A2', 'E3', 'B3', 'C#4'], 3.2, 0.6); fiddle.play(32.5, 'E5:0.8 A5:1.9', { velocity: 0.55 }); drone.note(32.4, ['A2', 'E3'], 3, 0.4);
});
