// One little tune. Then each city plays it on an instrument of its own, and when there are a hundred of them, all at once.
// F major, twelve quick beats to a bar of two seconds: the rolling time that so much of the world's music shares.
import { score } from 'kinelume/score';

/** The tune, a bar long: a phrase of two halves. */
const TUNE = 'F5 . A5 . C6 . D6 C6 . A5 . G5', ANSWER = 'F5 . G5 . A5 . C6 A5 . G5 . F5';

export default score({ tempo: 360, beats: 12, seed: 100, room: { seconds: 1.2, size: 0.45 } }, (m) => {
  const thumb = m.track('kalimba', { gain: 1, room: 0.25 });
  /** Whoever steps in when the line changes: Tokyo, Reykjavik, Rio, Nairobi, Zurich, Sydney. */
  const CITIES = [m.track('koto', { gain: 0.95, pan: -0.4, room: 0.3 }), m.track('glass', { gain: 0.6, pan: 0.4, room: 0.55 }), m.track('steelpan', { gain: 0.75, pan: -0.25, room: 0.25 }), m.track('marimba', { gain: 1, pan: 0.3, room: 0.2 }), m.track('glockenspiel', { gain: 0.5, pan: -0.45, room: 0.35 }), m.track('steel', { gain: 0.9, pan: 0.25, room: 0.2 })];
  const bass = m.track('bass', { gain: 0.72, cutoff: 480, room: 0.03, duck: { by: 'kick', depth: 0.45, release: 0.12 } }), kick = m.track('kick', { gain: 0.48, room: 0.03 }), clap = m.track('clap', { gain: 0.5, room: 0.25 }), bell = m.track('cowbell', { gain: 0.2, pan: 0.45, room: 0.15, tune: 3 });
  const shaker = m.track('shaker', { gain: 0.4, pan: -0.4, room: 0.1 }), conga = m.track('conga', { gain: 0.5, pan: 0.25, room: 0.15 }), voices = m.track('choir', { vowel: 'eh', gain: 0.6, attack: 0.04, release: 0.18, voices: 8, room: 0.3 }), brass = m.track('brass', { gain: 0.5, attack: 0.03, release: 0.08, pan: -0.15, room: 0.2 }), organ = m.track('organ', { gain: 0.4, pan: 0.15, room: 0.2 });
  const harp = m.track('harp', { gain: 0.8, room: 0.4 });

  // 0 s: one video, one player.
  thumb.play(1.5, 'F5 . A5 . C6 . D6 C6 . A5', { velocity: 0.62 }); thumb.play(12, `${ANSWER}`, { velocity: 0.62 }); thumb.play(12, 'F4 . . . . . C4 . . . . .', { velocity: 0.45 });
  // 4 s: a line changes every half second, and with it the player.
  thumb.play(24, 'F5 . A5 . C6 .', { velocity: 0.7 }); shaker.hits(24, 'xoxxoxxoxxox xoxxoxxoxxox', { step: 1, velocity: 0.5 });
  const PIECES = ['F5 A5 C6', 'A5 C6 F6', 'C6 D6 C6', 'A5 G5 F5', 'C6 A5 C6', 'D6 C6 A5'];
  CITIES.forEach((who, k) => { who.play(30 + k * 3, PIECES[k]!, { velocity: 0.75 }); conga.note(30 + k * 3, k % 2 ? 'G3' : 'C4', 1, 0.6); });
  // 8 s: a list. Everybody breathes in.
  shaker.hits(48, 'xxxxxxxxxxxx', { step: 1, velocity: 0.4 }); for (let k = 0; k < 11; k++) conga.note(48 + k, k % 3 ? 'C4' : 'E4', 1, 0.25 + k * 0.055); for (let k = 0; k < 24; k++) harp.note(48 + k * 0.48, 53 + [0, 4, 7, 9, 12][k % 5]! + 12 * Math.floor(k / 9), 2, 0.25 + k * 0.018); clap.play(57, 'C4 C4 C4', { velocity: 0.55 });

  // 10 s: a hundred. Six bars; the harmony goes once round in four.
  const GROOVE: [string, string[], number][] = [['F2', ['F4', 'A4', 'C5'], 0], ['D2', ['F4', 'A4', 'D5'], 1], ['Bb1', ['F4', 'Bb4', 'D5'], 0], ['C2', ['E4', 'G4', 'C5'], 2]];
  for (let bar = 0; bar < 6; bar++) {
    const at = 60 + bar * 12, [low, chord] = GROOVE[bar % 4]!, light = bar >= 4 ? 0.8 : 1;
    kick.hits(at, 'x..x..x..x..', { step: 1, velocity: 0.85 * light }); clap.hits(at, '...x.....x..', { step: 1, velocity: 0.72 * light }); bell.hits(at, 'x.x.xx.x.x.x', { step: 1, velocity: 0.7 }); shaker.hits(at, 'xoxxoxxoxxox', { step: 1, velocity: 0.62 }); conga.play(at, 'C4 . G3 . C4 C4 . G3 . C4 . E4', { velocity: 0.6 });
    bass.play(at, `${low}:2 . ${low} . ${low}? ${low}:2 . ${low.replace(/\d/, (d) => String(Number(d) + 1))} . ${low}`, { velocity: 0.8 });
    organ.play(at, `. . [${chord.join(' ')}] . . [${chord.join(' ')}] . . [${chord.join(' ')}] . . .`, { velocity: 0.6, hold: 0.7 });
    const line = bar % 2 ? ANSWER : TUNE; thumb.play(at, line, { velocity: 0.8 * light }); if (bar < 4) CITIES.forEach((who, k) => { who.play(at, line, { velocity: 0.52, transpose: [-12, 0, -12, -12, 0, -12][k]! }); });
    else CITIES[(bar * 2) % 6]!.play(at, line, { velocity: 0.7 });
    if (bar < 4) { voices.play(at, bar % 2 ? '. . . . . . [F4 C5]:2 . [A4 F5]:2 . .' : '[A4 C5]:2 . . . . . . . . . .', { velocity: 0.75, transpose: 0 }); brass.play(at, bar % 2 ? '. . . . . . . . . [C4 F4 A4] . [D4 G4 Bb4]' : '[C4 F4 A4]! . . . . . . . . . . .', { velocity: 0.72 }); }
  }
  // 22 s: how long it took. Three strokes and the number.
  for (const who of [thumb, ...CITIES.slice(0, 4)]) who.play(133.5, 'F5 A5 C6 F6:6', { velocity: 0.62, transpose: who === thumb ? 0 : -12 }); kick.play(132, 'C4 . . C4', { velocity: 0.85 }); clap.note(135, 'C4', 1, 0.8); brass.note(135, ['C4', 'F4', 'A4'], 4, 0.8); voices.note(135, ['F4', 'A4', 'C5', 'F5'], 9, 0.7); organ.note(135, ['F4', 'A4', 'C5'], 20, 0.5); thumb.play(146, 'C5 . F5 . A5 . . G5 .', { velocity: 0.5 }); bass.note(135, 'F1', 8, 0.85); shaker.hits(138, 'o.xo.xo.xo.xo.xo.x', { step: 1, velocity: 0.4 });
  // 26 s: and one again.
  thumb.play(156, TUNE, { velocity: 0.62 }); thumb.play(168, 'F5 . A5 . C6 . F6:6 . . . C6 . F6:6', { velocity: 0.55 }); bass.note(156, 'Bb1', 11, 0.55).note(168, 'F1', 21, 0.6); organ.note(156, ['F4', 'Bb4', 'D5'], 11.5, 0.42).note(168, ['F4', 'A4', 'C5'], 21, 0.45); shaker.hits(156, 'o.xo.xo.xo.x', { step: 1, velocity: 0.4 }); kick.hits(156, 'x.....x.....x', { step: 1, velocity: 0.55 }); harp.play(168, 'F3 C4 F4 A4 C5 F5 A5 C6', { step: 0.4, velocity: 0.5 }); CITIES[1]!.play(171, 'C6 F6 A6', { step: 1.5, velocity: 0.45 });
});
