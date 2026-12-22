// The bench, in sound: small wooden and metal parts that interlock, one more with every part of the machine, until the
// lens lines everything up (28 s) and they all play at once. D major, and like a machine it does not walk on two legs: five
// beats to a bar of two seconds, counted 3 + 3 + 2 + 2.
import { root, score, voicing } from 'kinelume/score';

/** One chord a bar. */
const CHORDS = ['D', 'D', 'Dadd9', 'Dadd9', 'Gmaj7', 'Em9', 'Gmaj9', 'A7sus4', 'Bm9', 'Gmaj9', 'Em9', 'A7sus4', 'Gmaj9', 'A7sus4', 'Dadd9', 'Bm9', 'Gmaj9', 'Dadd9', 'A7sus4', 'Bm7', 'Gmaj9', 'D', 'Gmaj9', 'Dadd9'];

export default score({ tempo: 150, beats: 5, seed: 4, room: { seconds: 1.3, size: 0.45 } }, (m) => {
  const bars = voicing(CHORDS, 'A3', 'F#5');
  const left = m.track('marimba', { pan: -0.45, gain: 0.95, room: 0.22 }), right = m.track('marimba', { name: 'answer', pan: 0.45, gain: 0.8, room: 0.22, hard: 0.55 });
  const vibes = m.track('vibraphone', { gain: 0.75, pan: 0.2, room: 0.4 }), piano = m.track('piano', { gain: 0.8, pan: -0.1, room: 0.25 });
  const bass = m.track('upright', { gain: 1.05, room: 0.08 }), pizz = m.track('pizzicato', { gain: 0.8, pan: 0.35, room: 0.3 });
  const strings = m.track('strings', { gain: 0.62, attack: 0.5, release: 0.7, bright: 0.45, room: 0.4 }), bells = m.track('glockenspiel', { gain: 0.4, pan: -0.25, room: 0.4 });
  const kick = m.track('kick', { gain: 0.42, hard: 0.3, room: 0.05 }), snap = m.track('snap', { gain: 0.5, room: 0.3, pan: 0.15 }), shaker = m.track('shaker', { gain: 0.34, pan: -0.35, room: 0.12 }), block = m.track('block', { gain: 0.3, pan: 0.55, room: 0.2 });

  // The two marimbas share one line: what one leaves out the other plays.
  const HOCKET = ['x.xx.xx.x.', '.x..x..x.x'];
  bars.forEach((chord, bar) => {
    const at = m.bar(bar), notes = [...chord, chord[0]! + 12];
    const full = bar >= 14 && bar < 21, quiet = bar < 2 || bar === 13 || bar >= 21, loud = full ? 0.74 : 0.5 + Math.min(bar, 12) * 0.014;
    if (bar === 0) left.play(at + 1.25, 'D4 . A4 D5 . A4 D5 .', { step: 0.5, velocity: 0.5 });
    else if (bar < 21) [left, right].forEach((player, n) => {
      if (n === 1 && (bar < 3 || bar === 13)) return;
      [...HOCKET[n]!].forEach((c, k) => { if (c === 'x' && !(quiet && k % 5 === 2)) player.note(at + k / 2, notes[(k * 3 + n * 2 + bar) % notes.length]! + (n && k === 7 ? 12 : 0), 0.5, loud * ([0, 3, 6, 8].includes(k) ? 1.08 : 0.78)); });
    });
    const low = root(CHORDS[bar]!, 2);
    if (bar >= 2 && bar < 13) bass.note(at, low, 2.6, 0.72).note(at + 3, low + 7, 1.6, 0.55);
    if (full) { bass.note(at, low, 1.3, 0.85).note(at + 1.5, low + 12, 1.2, 0.65).note(at + 3, low + 7, 0.9, 0.75).note(at + 4, low, 0.9, 0.65); }
    if (bar >= 5 && bar < 21 && bar !== 13) vibes.note(at + 0.02, chord.slice(-3), 4.5, 0.5);
    if (bar >= 8 && bar < 21) strings.note(at, chord.slice(0, 4), 5, full ? 0.62 : 0.42);
    if (bar >= 6 && bar < 13) pizz.hits(at, '...x....x.', { note: chord[1]! + 12, velocity: 0.5 });
    if (bar >= 4 && bar < 13) shaker.hits(at, 'x.oxo.x.xo', { velocity: 0.5 });
    if (bar >= 8 && bar < 13) block.hits(at, '..x..x.x..', { velocity: 0.5, note: 'G4' });
    if (bar >= 10 && bar < 13) snap.hits(at, '...x....x.', { velocity: 0.55 });
    if (full) { kick.hits(at, 'x..o..x..o', { velocity: 0.8 }); snap.hits(at, '...x....x.', { velocity: 0.8 }); shaker.hits(at, 'xooxooxooxooxoooxooo', { step: 0.25, velocity: 0.62 }); block.hits(at, '..x..x.x.x', { velocity: 0.6, note: 'G4' }); }
  });
  // Everything in line: the tune, on piano and bells.
  const TUNE = 'F#5:3 A5:2 | B5:1.5 A5:1.5 F#5:2 | E5:3 D5:2 | F#5:5 | E5:1.5 G5:1.5 A5:2 | D6:3 B5:2 | A5:5';
  piano.play(m.bar(14), TUNE, { velocity: 0.72 }); piano.play(m.bar(14), TUNE, { velocity: 0.5, transpose: -12 }); bells.play(m.bar(14), TUNE, { velocity: 0.5, transpose: 12 });
  // The three shapes (34 s), and the seconds (39 s).
  bells.play(m.at(34.35), 'D6 F#6 A6', { step: 0.875, velocity: 0.7 });
  // Home: the switch clicks, and one chord is left standing.
  for (const [k, p] of [38, 50, 57, 62, 66, 69, 74, 78].entries()) piano.note(m.at(43.45) + k * 0.06, p, 10, 0.62 - k * 0.02);
  strings.note(m.at(43.3), ['D3', 'A3', 'D4', 'F#4', 'A4'], 11, 0.5); vibes.note(m.at(43.5), ['A4', 'D5', 'E5'], 10, 0.5);
  left.play(m.at(45), 'D4 . A4 D5 . A4 F#5', { step: 0.5, velocity: 0.4 });
});
