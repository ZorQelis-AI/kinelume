// Down. No drums and no beat to hold on to: every depth has its own instruments, and the lowest note sinks with the drop.
// The number after `at` is the second of the film.
import { score } from 'kinelume/score';

export default score({ tempo: 60, seed: 21, room: { seconds: 5.5, size: 0.95, damp: 3600, before: 0.03 } }, (m) => {
  const harp = m.track('harp', { gain: 0.85, pan: 0.15, room: 0.4 }), celesta = m.track('celesta', { gain: 0.55, pan: -0.3, room: 0.55 });
  const water = m.track('pad', { gain: 0.85, cutoff: 620, attack: 1.4, release: 2, room: 0.4 }), strings = m.track('strings', { gain: 0.6, attack: 1.3, release: 1.8, bright: 0.3, room: 0.5 });
  const oo = m.track('choir', { vowel: 'oo', gain: 0.8, attack: 1.2, release: 1.8, breath: 0.4, room: 0.65 }), ah = m.track('choir', { name: 'deep voices', vowel: 'oh', gain: 0.75, attack: 1.4, release: 1.6, room: 0.6 });
  const glass = m.track('glass', { gain: 0.5, pan: 0.35, room: 0.7, echo: { time: 0.7, feedback: 0.5, level: 0.45 } }), bowl = m.track('bowl', { gain: 0.6, pan: -0.2, room: 0.5 });
  const whale = m.track('synth', { name: 'whale', shape: 'triangle', glide: 0.55, vibrato: 0.6, attack: 0.5, release: 1.1, cutoff: 700, gain: 0.5, room: 0.85, pan: -0.45 });
  const abyss = m.track('sub', { gain: 0.42, attack: 1.2, release: 1.4 }), brass = m.track('brass', { gain: 0.42, attack: 1.6, release: 1.4, bright: 0.12, room: 0.6 }), drum = m.track('timpani', { gain: 0.5, room: 0.6 });

  // The leaf. A major, wide open; the drop gathers with the notes.
  harp.play(0.6, 'E5 . A5 . C#6 . B5 . . F#5 . A5 . E6', { step: 0.29, velocity: 0.68 }); celesta.play(1.1, 'E6 . . . C#6 . . . . B6', { step: 0.28, velocity: 0.55 }); strings.note(0.2, ['A3', 'E4', 'B4'], 4.4, 0.5); celesta.note(4.75, 'E7', 1, 0.55);
  // Under the surface (6.55): the highs are gone.
  bowl.note(6.6, 'D3', 6, 0.75); abyss.note(6.6, 'D2', 4.6, 0.7); water.note(6.7, ['D3', 'A3', 'E4', 'F#4'], 4.4, 0.6); oo.note(8, ['F#4', 'A4'], 3, 0.42);
  // The kelp (11): light, and a school that turns.
  abyss.note(11, 'B1', 3.4, 0.6).note(14.4, 'G1', 3.6, 0.6); water.note(11, ['B2', 'F#3', 'D4', 'A4'], 3.5, 0.55).note(14.4, ['G2', 'D3', 'B3', 'F#4'], 3.6, 0.55); strings.note(11.2, ['F#4', 'A4', 'E5'], 3.3, 0.45).note(14.4, ['F#4', 'B4', 'D5'], 3.4, 0.5);
  const RUN = ['B3', 'D4', 'F#4', 'A4', 'B4', 'D5', 'F#5', 'A5'];
  for (let k = 0; k < 30; k++) harp.note(11.3 + k * 0.2, RUN[(k * 3 + Math.floor(k / 8)) % 8]!, 1.6, 0.34 + 0.18 * Math.sin((k / 30) * Math.PI));
  // The last daylight (18): the bells beat slowly, something very large sings.
  abyss.note(18.2, 'E1', 6.6, 0.75); water.note(18.2, ['E3', 'B3', 'D4', 'G4'], 6.3, 0.42); oo.note(18.6, ['B4', 'E5'], 2.7, 0.42).note(21.6, ['A4', 'D5'], 2.8, 0.42);
  glass.play(18.6, 'B5 . E6 . . D6 . G6 . . F#6 . B5', { step: 0.45, velocity: 0.5 }); whale.play(19.6, 'E3:1.4 B3:1.1 G3:1.5', { velocity: 0.62, hold: 1 });
  for (const at of [18.4, 20.4, 22.4]) bowl.note(at, 'E3', 4, 0.42);
  // The vent (25): a fire the sun has never seen.
  drum.note(25.1, 'E2', 3, 0.85).note(25.45, 'E2', 3, 0.5).note(28.6, 'F2', 3, 0.6).note(31, 'E2', 2, 0.4); abyss.note(25, 'E1', 3.6, 0.95).note(28.6, 'F1', 3.3, 0.9);
  ah.note(25.4, ['E2', 'B2', 'E3', 'F3'], 3.3, 0.6).note(28.6, ['F2', 'C3', 'E3', 'A3'], 3.1, 0.62); brass.note(26, ['E2', 'B2'], 2.6, 0.6).note(29, ['F2', 'C3'], 2.4, 0.6);
  // The name (32): sparks from everywhere, that find their places by 36.
  const PLACES = ['E5', 'G#5', 'B5', 'C#6', 'E6', 'F#6', 'G#6', 'B6'];
  for (let k = 0; k < 34; k++) { const at = 32.3 + 3.5 * (k / 34) ** 0.7; (k % 3 ? glass : celesta).note(at, PLACES[Math.floor(m.random() * 8)]!, 1, 0.22 + 0.3 * (k / 34)); }
  water.note(32.4, ['A2', 'E3', 'B3', 'C#4'], 3.6, 0.42); oo.note(33, ['E4', 'B4'], 3, 0.34);
  abyss.note(36, 'E1', 3.6, 0.6); bowl.note(36, 'E3', 6, 0.7); water.note(36, ['E3', 'B3', 'F#4', 'G#4'], 3.6, 0.6); oo.note(36, ['G#4', 'B4', 'E5'], 3.4, 0.55); strings.note(36, ['E4', 'B4', 'G#5'], 3.6, 0.45); harp.play(36, 'E3 B3 E4 G#4 B4 F#5 B5', { step: 0.09, velocity: 0.55 });
});
