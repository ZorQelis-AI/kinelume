// A light passed from hand to hand: a few notes in the dark, a waltz for the machine, the same tune broad and in major for
// the island, and once more in C for the sun.
import { pitch, score } from 'kinelume/score';

export default score({ tempo: 60, seed: 9, room: { seconds: 2.6, size: 0.75, damp: 4600 } }, (m) => {
  const felt = m.track('piano', { felt: 0.75, gain: 0.95, room: 0.45 }), box = m.track('musicbox', { gain: 0.6, pan: 0.25, room: 0.35 }), upright = m.track('piano', { name: 'parlour', gain: 0.75, bright: 0.75, low: 180, high: 5200, pan: -0.15, room: 0.12 });
  const pizz = m.track('pizzicato', { gain: 1, pan: -0.2, room: 0.3 }), low = m.track('strings', { name: 'cellos', gain: 0.85, attack: 0.3, release: 0.5, bright: 0.35, pan: -0.15, room: 0.4 }), high = m.track('strings', { name: 'violins', gain: 0.8, attack: 0.16, release: 0.4, bright: 0.62, pan: 0.15, room: 0.45 });
  const shiver = m.track('strings', { name: 'shiver', gain: 0.45, tremolo: 0.75, attack: 1.5, release: 0.3, bright: 0.55, room: 0.5 }), horn = m.track('horn', { gain: 0.8, room: 0.5, pan: -0.3 }), harp = m.track('harp', { gain: 0.8, pan: 0.35, room: 0.45 });
  const flute = m.track('flute', { gain: 0.55, pan: 0.3, room: 0.45 }), solo = m.track('solo', { gain: 0.7, attack: 0.25, room: 0.6 }), choir = m.track('choir', { gain: 0.55, attack: 0.8, release: 1.4, room: 0.6 });
  const timpani = m.track('timpani', { gain: 0.6, room: 0.35 }), cymbal = m.track('crash', { gain: 0.32, length: 1.6, room: 0.4 }), glock = m.track('glockenspiel', { gain: 0.32, pan: 0.4, room: 0.45 }), bell = m.track('chimes', { gain: 0.4, room: 0.5 });

  // 0 s, the fuse. C minor, almost nothing, and strings that come nearer.
  felt.play(1, 'G4 . Eb5:1.5 D5:0.5', { velocity: 0.5 }); felt.play(4, 'C5:1.5', { velocity: 0.45 });
  low.note(0.3, ['C3', 'G3'], 5.6, 0.35); shiver.note(2.6, ['G4', 'Ab4'], 3.35, 0.5).volume([[2.6, 0.2], [5.9, 1.3]]);
  for (let k = 0; k < 14; k++) timpani.note(4.3 + k * 0.12, 'G2', 0.2, 0.12 + k * 0.045);
  // 6 s, the lamp: the chord opens like the filament.
  timpani.note(6.05, 'C3', 3, 0.7); low.note(6.05, ['Ab2', 'Eb3'], 3.9, 0.5);
  high.note(6.2, ['C5', 'G5'], 3.7, 0.4); for (const [k, p] of ['Ab4', 'C5', 'Eb5', 'G5', 'Bb5', 'C6'].entries()) harp.note(6.1 + k * 0.14, p, 2, 0.55);
  box.play(8, 'G5 C6 Eb6 D6', { step: 0.5, velocity: 0.45 });

  // 10 s, the clockwork: a waltz at two clicks of the gears to a beat. Two beats of pickup, so that a bar begins with the projector (14 s).
  m.part({ at: 10, tempo: 120, beats: 3 }, () => {
    pizz.play(0, 'G3 G3', { velocity: 0.6 });
    const OOM: [string, string][] = [['C3', '[Eb4 G4]'], ['G2', '[F4 G4]'], ['C3', '[Eb4 G4]'], ['F2', '[Ab3 C4]'], ['G2', '[F4 B4]'], ['G2', '[F4 B4 D5]']];
    OOM.forEach(([bass, chord], bar) => { const at = 2 + bar * 3; pizz.play(at, `${bass}! ${chord} ${chord}`, { velocity: 0.6 }); if (bar >= 2) { upright.play(at, `${bass}! ${chord}? ${chord}?`, { velocity: 0.62, hold: 0.5 }); } });
    const WALTZ = 'G5:2 C6 | Eb6:2 D6 | C6:2 G5 | Ab5 G5 F5 | D5:2 F5 | Ab5 B5 D6';
    box.play(2, WALTZ, { velocity: 0.62 }); upright.play(8, 'C6:2 G5 | Ab5 G5 F5 | D5:2 F5 | Ab5 B5 D6', { velocity: 0.7, transpose: -12 });
    flute.play(11, 'C5 . . | B4:3 | D5 F5 G5', { velocity: 0.5 });
    high.note(14, ['B4', 'D5', 'F5'], 6, 0.5).volume([[2, 1], [14, 0.4], [20, 1.35], [20.1, 1]]); for (let k = 0; k < 12; k++) timpani.note(17 + k * 0.25, 'G2', 0.3, 0.15 + k * 0.05);
  });

  // 20 s, the island: E flat major, and room to breathe. A bar is two seconds.
  m.part({ at: 20, tempo: 120, beats: 4 }, () => {
    const CHORDS: [string, string[]][] = [['Eb2', ['Bb3', 'Eb4', 'G4']], ['Bb2', ['Bb3', 'D4', 'F4']], ['C3', ['C4', 'Eb4', 'G4']], ['Ab2', ['C4', 'Eb4', 'Ab4']], ['Bb2', ['Bb3', 'Eb4', 'F4']]];
    timpani.note(0, 'Eb3', 2, 0.8); cymbal.note(0, 'C4', 4, 0.7);
    CHORDS.forEach(([bass, chord], bar) => {
      const at = bar * 4, day = bar < 3 ? 1 : bar === 3 ? 0.72 : 0.48;
      low.note(at, bass, 3.9, 0.75 * day); horn.note(at, chord, 3.8, 0.62 * day);
      for (let k = 0; k < 6; k++) harp.note(at + k * 0.5, pitch(chord[k % 3]!) + (k > 2 ? 12 : 0), 2, 0.55 * day);
    });
    high.play(0, 'Bb4:1.5 Eb5:0.5 G5:2 | F5:1.5 Eb5:0.5 D5:2 | Eb5 F5 G5 Bb5 | Ab5:2 G5 F5', { velocity: 0.78 }); flute.play(0, '. . Bb5 G5 | F5:4 | . . G5 Bb5 | C6:4', { velocity: 0.6 });
    // Seven things rise, one after the other (22 s); then the windows light up (28 s).
    glock.play(4, 'Bb5 D6 Eb6 F6 G6 Bb6 D7', { step: 0.5, velocity: 0.5 }); box.play(16.4, 'Eb6 . Bb5 G5 . F5 . Eb5', { step: 0.45, velocity: 0.5 });
  });

  // 30 s, above the world. One violin, then the sun (36 s).
  m.part({ at: 30, tempo: 60, beats: 4 }, () => {
    shiver.note(0, ['Ab3', 'C4'], 4.2, 0.35); solo.play(0.4, 'G4:1.2 C5:0.8 Eb5:1 D5:0.6 C5:0.6 G5:1.3', { velocity: 0.62 }); felt.play(0.9, '[F3 C4 Ab4] [Eb3 Bb3 G4] [D3 Ab3 F4]', { step: 0.7, velocity: 0.42 });
    low.note(4.1, ['G2', 'D3'], 1.95, 0.55); horn.note(4.1, ['G3', 'C4', 'D4', 'F4'], 1.95, 0.5).volume([[4.1, 0.5], [6, 1.25], [6.01, 1]]); high.play(4.4, 'G4 A4 B4 D5 F5', { step: 0.33, velocity: 0.6 });
    for (let k = 0; k < 13; k++) timpani.note(4.8 + k * 0.093, 'G2', 0.2, 0.15 + k * 0.05);
    timpani.note(6, 'C3', 3, 0.95); cymbal.note(6, 'C4', 4, 0.9); bell.note(6, 'C5', 4, 0.6); low.note(6, ['C2', 'C3', 'G3'], 3.4, 0.85); horn.note(6, ['E4', 'G4', 'C5'], 3.2, 0.85); choir.note(6, ['C4', 'E4', 'G4', 'C5'], 3, 0.7);
    high.play(6, 'G5:0.75 C6:0.25 E6:2.4', { velocity: 0.8 }); for (let k = 0; k < 12; k++) harp.note(6 + k * 0.125, ['C4', 'E4', 'G4'][k % 3]!.replace('4', String(4 + Math.floor(k / 3) % 3)), 2, 0.5);
  });
});
