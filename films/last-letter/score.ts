// The Last Letter: a felt piano that walks. One tune in G, one step per beat; it stops when he stops, thins out in the snow,
// falls silent when his light does, and comes back with it. Between the two silences there is a single note for strings.
import { score } from 'kinelume/score';
import { CUTS, MOMENTS, start } from './story';

export default score({ tempo: 72, beats: 4, seed: 12, room: { seconds: 2.6, size: 0.7, damp: 3800, before: 0.02 } }, (m) => {
  const right = m.track('piano', { name: 'right hand', felt: 0.82, gain: 0.95, pan: 0.12, room: 0.34, human: 0.5 }), left = m.track('piano', { name: 'left hand', felt: 0.9, gain: 0.72, pan: -0.16, room: 0.28, human: 0.45, high: 2600 });
  const bow = m.track('solo', { name: 'the note', gain: 0.34, attack: 1.7, release: 2.2, bright: 0.38, vibrato: 0.4, room: 0.6 });
  const C = CUTS, R = right, L = left;

  // The page, then the road: a few notes with a lot of air round them.
  L.note(0.4, ['G2', 'D3'], 4.4, 0.42); R.play(1.1, 'D5:1.4 B4:0.9 G4:1.6', { velocity: 0.44 });
  // He comes closer. The left hand has begun to walk.
  L.play(C.meet, 'G2 D3 B2', { velocity: 0.44 }); R.play(C.meet, 'B4 D5 E5', { velocity: 0.5 });
  // His round: the tune, and rests exactly where he does what he always does.
  L.play(C.routine, 'G2 D3 [B2 G3]:2 | F#2:1.9 _ D3 A2', { velocity: 0.46 }); R.play(C.routine, 'B4 D5 G5:2', { velocity: 0.56 });
  R.note(12.08, 'F#5', 0.5, 0.4).note(13.1, 'A4', 1.4, 0.38).note(13.18, 'D5', 1.4, 0.42).note(13.27, 'F#5', 1.4, 0.5); R.play(14.5, 'E5:0.5 D5', { velocity: 0.48 });
  // The letter: two chords, hardly touched.
  L.note(C.letter, ['E2', 'B2', 'G3'], 2, 0.4).note(C.letter + 2, ['C3', 'G3'], 2, 0.36); R.play(C.letter, 'G5:1.5 F#5:0.5 | E5 D5:0.9', { velocity: 0.42 });
  // A year. Summer has the whole tune ...
  L.play(C.seasons, 'G2 D3 B2 D3', { velocity: 0.5 }); R.play(C.seasons, 'B4 D5 G5 A5', { velocity: 0.6 });
  // ... autumn loses the beat with the belt, and finds it again with the chain ...
  const snap = m.at(start('seasons') + MOMENTS.seasons.snap), mended = m.at(start('seasons') + MOMENTS.seasons.fitted), clap = m.at(start('seasons') + MOMENTS.seasons.clap);
  R.note(snap, ['D#4', 'E4'], 0.6, 0.5); L.note(snap + 0.7, ['E2', 'B2'], 2.0, 0.4); R.play(25.5, 'B4:0.6 A4:0.6', { velocity: 0.4 }); R.note(mended, ['G4', 'B4'], 1.1, 0.52);
  // ... winter is high and far apart ...
  L.note(28, ['C3', 'G3'], 1.8, 0.36).note(30, ['A2', 'E3'], 1.7, 0.36); R.play(28, 'E6:1.5 B5:0.5 | D6 C6:0.8', { velocity: 0.36 }); R.note(clap, ['G3', 'D4', 'A4'], 1.0, 0.5);
  // ... and the thaw climbs.
  L.play(32.6, 'D3:0.4 A2 D3 F#3', { velocity: 0.48 }); R.play(32.5, 'A4:0.5 B4:0.5 D5:0.5 E5:0.5 F#5 A5', { velocity: 0.56 });
  // Number 12. The tune begins again and is held.
  L.play(C.gate, 'G2 D3', { velocity: 0.48 }); R.play(C.gate, 'B5 G5', { velocity: 0.52 }); L.note(38, ['C3', 'G3'], 1.9, 0.4); R.note(38, 'D5', 0.9, 0.42).note(m.at(start('gate') + MOMENTS.gate.open), 'F#5', 1.2, 0.5);
  // Somebody lives here.
  L.note(C.nest, ['C3', 'E3', 'B3'], 3.6, 0.36); R.play(C.nest + 0.3, 'G5:0.5 B5:0.5 D6:1.2 . | E6:0.5 D6:0.9', { velocity: 0.42 });
  // Stuck. The day goes by on three notes, each lower than the last, and then there is nothing.
  L.note(C.stuck, ['E2', 'B2'], 3.4, 0.4); R.note(C.stuck + 0.6, 'B4', 1.4, 0.4).note(C.stuck + 1.8, 'A4', 1.3, 0.32).note(C.stuck + 3.0, 'E4', 1.6, 0.24);
  // He opens it: one note, held for as long as he looks.
  const opens = m.at(start('stuck') + MOMENTS.stuck.open);
  bow.note(opens - 0.4, 'D5', C.step + 1.2 - opens + 0.4, 0.62); bow.volume([[opens - 0.4, 0.55], [opens + 2.5, 0.85], [C.drawing + 2.5, 1.05], [C.step + 0.6, 0.6]]);
  R.play(C.drawing + 1.1, 'G5 B5:1.3', { velocity: 0.3 });
  // The step. When the light comes up the tune comes home, broader than before.
  const rise = Math.round(m.at(start('step') + MOMENTS.step.rise) * 2) / 2;                                  // 59
  L.play(rise - 0.5, 'G2:0.5 D3:0.5 B3:0.5 D4:0.5 | F#2:0.5 D3:0.5 A3:0.5 D4:0.5 | C3:0.5 G3:0.5 E4:0.5', { velocity: 0.46, hold: 2 }); R.play(rise + 0.5, 'B4 D5 G5:1.5 A5:0.5', { velocity: 0.62 });
  const home = rise + 4.5;
  L.note(home, ['G2', 'D3', 'B3'], 3.6, 0.5); R.note(home + 0.06, 'G4', 3.4, 0.42).note(home + 0.12, 'B4', 3.4, 0.46).note(home + 0.2, 'G5', 3.3, 0.6).note(home + 1.3, 'D6', 2.2, 0.32);
});
