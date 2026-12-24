// Twice Fired. Two instruments tell it: a kalimba, which is him (clay, small, a little uneven), and a cello, which is the woman
// who made him. One tune that keeps reaching up a fifth and falling back; it is in D minor until the fire takes, and in D major after.
import { score } from 'kinelume/score';
import { LIT, MOMENTS as M, start } from './story';

export default score({ tempo: 80, beats: 4, seed: 5, room: { seconds: 3.6, size: 0.9, damp: 4600, before: 0.024 } }, (m) => {
  const s = (name: Parameters<typeof start>[0], beat = 0) => m.at(start(name)) + beat, at = (t: number) => m.at(t);
  const him = m.track('kalimba', { name: 'him', gain: 0.8, pan: 0.12, room: 0.34, human: 0.5, decay: 0.8 }), cello = m.track('solo', { name: 'cello', gain: 0.62, pan: -0.14, room: 0.46, attack: 0.2, release: 0.5, vibrato: 0.6, bright: 0.42 });
  const low = m.track('strings', { name: 'low strings', gain: 0.62, room: 0.42, attack: 0.5, release: 1.2, bright: 0.34 }), high = m.track('strings', { name: 'high strings', gain: 0.5, room: 0.55, attack: 0.6, release: 1.3, bright: 0.5, width: 1.3 });
  const pulse = m.track('strings', { name: 'pulse', gain: 0.42, room: 0.24, attack: 0.03, release: 0.12, bright: 0.62, pan: -0.2 }), felt = m.track('piano', { felt: 0.85, gain: 0.62, room: 0.42, pan: 0.05 });
  const choir = m.track('choir', { gain: 0.46, vowel: 'oo', attack: 0.9, release: 1.6, breath: 0.4, room: 0.7, width: 1.5 }), open = m.track('choir', { name: 'open choir', gain: 0.55, vowel: 'ah', attack: 0.35, release: 1.4, voices: 8, room: 0.65, width: 1.6 });
  const horn = m.track('horn', { gain: 0.6, room: 0.5, pan: -0.25 }), brass = m.track('brass', { gain: 0.5, room: 0.45, pan: 0.2 }), sub = m.track('sub', { gain: 0.5, room: 0 }), bowl = m.track('bowl', { gain: 0.55, room: 0.6 });
  const drum = m.track('timpani', { gain: 0.7, room: 0.4 }), skin = m.track('kick', { name: 'skin', gain: 0.55, tune: -7, length: 2.2, hard: 0.2, room: 0.45 }), harp = m.track('harp', { gain: 0.5, room: 0.45, pan: 0.3 }), light = m.track('glockenspiel', { gain: 0.24, room: 0.65, pan: 0.35 }), bell = m.track('bell', { gain: 0.42, room: 0.7 });

  // The fire goes out: a low fifth with nothing on it, and a bowl for the moment itself. She begins to speak.
  low.note(0.6, ['D2', 'A2'], 6.4, 0.42); bowl.note(at(M.out), 'D3', 6, 0.55); sub.note(at(M.out), 'D1', 5, 0.34);
  cello.play(6.4, 'A3:1.6 D3:2.4', { velocity: 0.42 }); choir.note(7.2, ['D3', 'A3'], 4.6, 0.24);
  // The kiln. He opens his eyes: the first notes that are his.
  low.note(s('born'), ['D2', 'A2'], 5.6, 0.34).note(s('born', 6), ['Bb1', 'F2', 'D3'], 5.8, 0.36); high.note(s('born', 1), ['F4', 'A4'], 4.6, 0.2);
  him.note(at(M.eyes) + 0.1, 'D5', 1, 0.42).note(at(M.eyes) + 1.2, 'A5', 1.4, 0.5); him.play(s('born', 6), 'G5 F5 E5:2 | F5 A5', { velocity: 0.44 });
  // The ember goes in, and the chord turns to face the light. "Up": the fifth, answered.
  cello.play(s('ember'), 'D3:1.4 E3 F3:0.5', { velocity: 0.46 }); const g = at(M.given);
  low.note(g, ['Bb1', 'F2', 'D3'], 3, 0.5).note(g + 3, ['C2', 'G2', 'E3'], 2.2, 0.52); high.note(g + 0.1, ['F4', 'C5', 'D5'], 2.9, 0.4).note(g + 3, ['G4', 'C5', 'E5'], 2.4, 0.44); choir.note(g, ['D4', 'F4'], 5, 0.4); harp.play(g, 'Bb3 D4 F4 A4 D5 F5', { step: 0.17, velocity: 0.5 }); light.note(g + 0.2, 'A6', 2, 0.4);
  him.note(at(M.up), 'D5', 0.5, 0.5).note(at(M.up) + 0.5, 'A5', 1.6, 0.62);

  // The long way: a pulse that does not stop, the tune in the cello, a drum for the size of the place.
  const chords = ['D3 A3 D4', 'D3 A3 D4', 'Bb2 F3 D4', 'C3 G3 E4'], walk = s('far');
  chords.forEach((c, k) => {
    const n = c.split(' '); for (let i = 0; i < 8; i++) pulse.note(walk + k * 4 + i * 0.5, [n[0]!, n[1 + (i % 2)]!], 0.42, (i % 4 ? 0.4 : 0.58) + k * 0.03);
    low.note(walk + k * 4, [n[0]!.replace(/\d/, (d) => String(+d - 1)), n[0]!], 3.8, 0.5); skin.note(walk + k * 4, 'C4', 1, 0.62).note(walk + k * 4 + 2.5, 'C4', 1, 0.36);
  });
  cello.play(walk, 'D4:3 A4 | A4:2 G4 F4 | F4:3 E4 | E4:2 G4:1.8', { velocity: 0.66 }); horn.play(walk + 8, 'D4:3 F4 | G4:2 E4:1.7', { velocity: 0.5 }); high.note(walk + 8, ['F4', 'Bb4'], 3.8, 0.36).note(walk + 12, ['G4', 'C5'], 3.6, 0.42);
  him.play(walk + 0.5, '. D5? . A5? . G5? . F5? | . D5? . A5? . D5? . A5?', { step: 0.5, velocity: 0.4 });

  // The hall holds its breath. When the pillar goes, so does the music: one high note over the slowed second, and a floor under it.
  const h = s('hall'); low.note(h, ['D2', 'Eb2'], 5.2, 0.3); choir.note(h + 0.5, ['D4', 'Eb4'], 5, 0.3); him.note(h + 1, 'D5', 1, 0.34).note(h + 2.4, 'Ab5', 1.3, 0.34); drum.note(at(M.trickle), 'D2', 1, 0.3).note(at(M.trickle) + 0.5, 'D2', 1, 0.4);
  const b = at(M.burst); drum.note(b, 'D2', 3, 1).note(b, 'A1', 3, 0.9); sub.note(b, 'D1', 5, 0.8); brass.note(b, ['D2', 'Ab2', 'Eb3'], 1.6, 0.7); high.note(b + 0.5, ['A5', 'Bb5'], 5.6, 0.34); high.volume([[b, 1], [b + 5.5, 1.5], [s('broke') - 0.05, 0.9], [s('broke') + 0.1, 0.0], [s('broke') + 4, 0.0], [s('climb'), 1]]);
  open.note(b + 0.9, ['D3', 'Eb4'], 4.6, 0.4);

  // Nothing. A heart that nobody expected (it is among the sounds), and under the first light one note of hers.
  const l = at(M.light); cello.note(l - 1.6, 'D3', 3.4, 0.3).note(l + 1.6, 'A3', 1.9, 0.44).play(l + 3.4, 'G3 F3 E3:1.2', { velocity: 0.48 }); low.note(l, ['D2', 'A2'], 4, 0.3).note(l + 4, ['Bb1', 'F2', 'D3'], 3.6, 0.42); choir.note(l + 1, ['A3', 'D4'], 6, 0.3); him.note(at(M.stands), 'D5', 0.6, 0.44).note(at(M.stands) + 0.8, 'A5', 2, 0.56);

  // The stair: the same road, steeper. Everybody plays, and nobody arrives.
  const c = s('climb');
  ['D3 A3 F4', 'Bb2 F3 D4', 'C3 G3 E4'].forEach((x, k) => { const n = x.split(' '); for (let i = 0; i < 12; i++) pulse.note(c + k * 4 + i / 3, n[i % 3]!, 0.3, i % 3 ? 0.46 : 0.68); low.note(c + k * 4, [n[0]!.replace(/\d/, (d) => String(+d - 1)), n[0]!], 3.8, 0.6 + k * 0.05); skin.note(c + k * 4, 'C4', 1, 0.8).note(c + k * 4 + 1.5, 'C4', 1, 0.5).note(c + k * 4 + 2, 'C4', 1, 0.66).note(c + k * 4 + 3.5, 'C4', 1, 0.5); });
  cello.play(c, 'D4:2 A4:2 | D5:2 C5 Bb4 | C5:3 A4', { velocity: 0.76 }); horn.play(c, 'A3:4 | D4:2 F4:2 | E4:2 G4:1.8', { velocity: 0.62 }); high.play(c, '[F4 D5]:4 | [F4 D5]:4 | [G4 E5]:3.7', { velocity: 0.52 }); open.note(c + 4, ['D4', 'F4'], 3.8, 0.36).note(c + 8, ['E4', 'G4'], 3.7, 0.44);

  // The top. Wind, his two notes, and no answer.
  const a = s('arrive'); him.play(a + 1, 'D5 A5:2 . | D5 A5:1.5', { velocity: 0.4 }); felt.note(a + 2, ['D2', 'A2'], 5, 0.34); choir.note(a + 3, ['A3', 'E4'], 4.6, 0.2);
  // He sits down. What is in him begins to rise.
  const t = at(M.takes), q = s('sit'); cello.play(q + 0.4, 'F3:1.6 E3:1.6 D3:1.4', { velocity: 0.42 }); low.note(q + 1, ['D2', 'A2'], t - q - 1.1, 0.5); choir.note(q + 2.4, ['D4', 'A4'], t - q - 2.5, 0.44); high.note(q + 3, ['A4', 'E5'], t - q - 3.1, 0.4).note(q + 4.6, ['B4', 'F#5'], t - q - 4.7, 0.5); drum.volume([[q, 1], [t - 3, 0.35], [t - 0.1, 1.1], [t, 1.15]]); for (let i = 0; i < 24; i++) drum.note(t - 3 + i / 8, 'A2', 0.2, 0.3 + i * 0.022);
  low.volume([[q + 1, 0.6], [t - 0.1, 1.35], [t, 1]]);

  // D major. The tune at last finishes its sentence.
  m.part({ at: M.takes, tempo: 80 }, () => {
    drum.note(0, 'D2', 4, 1).note(0, 'A1', 4, 0.9); sub.note(0, 'D1', 6, 0.9); bell.note(0, 'D3', 6, 0.7); skin.note(0, 'C4', 1, 1);
    const H: [string[], string[], string][] = [[['D2', 'A2', 'D3'], ['F#4', 'A4', 'D5'], 'D3'], [['G1', 'D2', 'B2'], ['G4', 'B4', 'D5'], 'G2'], [['A1', 'E2', 'C#3'], ['A4', 'C#5', 'E5'], 'A2'], [['D2', 'A2', 'F#3'], ['F#4', 'A4', 'D5'], 'D3']];
    H.forEach(([lo, hi], k) => { const from = k * 4, long = k === 3 ? 5.6 : 3.95; low.note(from, lo, long, 0.78); high.note(from, hi, long, 0.66); open.note(from, hi.map((n) => n.replace('5', '4')), long, 0.6); brass.note(from, [lo[0]!.replace(/\d/, '2'), lo[2]!], long * 0.9, 0.5); for (let i = 0; i < 12 && from + i / 3 < 15; i++) pulse.note(from + i / 3, [lo[2]!, hi[i % 3]!], 0.3, i % 3 ? 0.4 : 0.6); harp.play(from, `${lo[1]} ${lo[2]} ${hi.join(' ')}`, { step: 0.25, velocity: 0.55 }); if (k) { drum.note(from, lo[0]!.replace(/\d/, '2'), 2, 0.8); skin.note(from, 'C4', 1, 0.9).note(from + 2.5, 'C4', 1, 0.5); } });
    horn.play(0, 'D4:3 A4 | B4:2 A4 F#4 | G4:1 A4:2 E4 | F#4:5', { velocity: 0.8 }); cello.play(0, 'D4:3 A4 | B4:2 A4 F#4 | G4:1 A4:2 E4 | F#4:5', { velocity: 0.78 });
  });
  // Every beacon is a bell, further and further off.
  LIT.slice(1).forEach((x, i) => { bell.note(at(start('answer') + x), ['A3', 'D4', 'F#4', 'A4', 'D5', 'F#5', 'A5'][i]!, 3, 0.62 - i * 0.06); light.note(at(start('answer') + x) + 0.05, ['A5', 'D6', 'F#6', 'A6', 'D7', 'F#7', 'A7'][i]!, 2, 0.34 - i * 0.02); });

  // Morning: his notes and hers, together for the first time.
  const w = s('morning'); felt.play(w + 1, '[D3 A3 F#4]:4 | [G2 D3 B3]:4 | [E3 B3 G4]:2 [A2 E3 C#4]:2', { velocity: 0.4, hold: 1.1 }); high.note(w + 4, ['F#5', 'A5'], 4, 0.18).note(w + 9, ['E5', 'G5'], 3.8, 0.2);
  const k = at(M.wakes); him.note(k, 'D5', 0.5, 0.44).note(k + 0.5, 'A5', 2, 0.52); cello.play(w + 7, 'B3:1.5 A3:0.5 F#3:2 | G3:1.5 A3:1.5 E3', { velocity: 0.44 }); him.play(w + 9, 'B5 A5 F#5:2 | G5 E5:2', { velocity: 0.42 });
  // The name.
  const e = s('title'); felt.note(e, ['D2', 'A2', 'D3', 'F#3'], 8, 0.46); low.note(e, ['D2', 'A2'], 8, 0.34); high.note(e + 0.5, ['F#4', 'A4', 'D5'], 7.4, 0.24); choir.note(e + 1, ['D4', 'A4'], 6.4, 0.24); cello.note(e, 'D3', 7, 0.42); him.note(e + 1, 'D5', 1, 0.42).note(e + 2, 'A5', 4, 0.5); bell.note(e, 'D3', 6, 0.4); light.note(e + 2.1, 'A6', 3, 0.26);
});
