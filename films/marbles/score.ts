// The sound of the machine, struck by the same numbers that move the marbles (tune.ts). Every marble has a voice of its
// own; when the light goes out (16.5 s) a floor comes in under them.
import { score, voicing } from 'kinelume/score';
import { BEAT, END, FIRST, LANES } from './tune';

export default score({ tempo: 60 / BEAT, seed: 5, room: { seconds: 2, size: 0.55, damp: 6500 } }, (m) => {
  m.part({ at: FIRST }, () => {
    const sides = [-0.35, 0.35], KINDS = [['vibraphone', 'musicbox', 'glass', 'celesta', 'glockenspiel', 'musicbox'], ['steelpan', 'vibraphone', 'kalimba', 'celesta', 'glass']] as const, GAIN: Record<string, number> = { vibraphone: 0.95, kalimba: 0.95, celesta: 0.8, glockenspiel: 0.5, steelpan: 0.75, musicbox: 0.62, glass: 0.6 };
    const box = m.track('block', { name: 'box', gain: 0.4, room: 0.2 });
    LANES.forEach((lane, l) => lane.entries.forEach((entry, n) => {
      const kind = KINDS[l]![n]!, voice = m.track(kind, { gain: GAIN[kind]! * (n ? 0.78 : 1), room: 0.3, human: 0, ...(kind === 'vibraphone' ? { hard: 0.75, tremolo: 0, decay: 1.2 } : {}) });
      voice.move([[-1, sides[l]!]]);
      for (const { beat, pitch } of lane.bars) voice.note(entry + beat, pitch + 12, 1, (entry + beat) % 4 === 0 ? 0.85 : (entry + beat) % 1 === 0 ? 0.7 : 0.55);
      if (entry + lane.beats < END) box.note(entry + lane.beats, 'E3', 1, 0.6);
    }));
    // Under the canon, from the moment the others are let go: D, Bm, G (as D over a G), A, a bar each.
    const NAMES = ['Dadd9', 'Bm7', 'D', 'Asus4'], CHORDS = voicing(NAMES, 'A3', 'E5'), LOW = ['D2', 'B1', 'G1', 'A1'];
    const bass = m.track('sub', { gain: 0.27, drive: 0.35, room: 0.04, duck: 'kick' }), pad = m.track('pad', { gain: 0.65, cutoff: 1900, attack: 0.5, release: 0.8, room: 0.4, duck: { by: 'kick', depth: 0.5, release: 0.3 } }), strings = m.track('strings', { gain: 0.5, attack: 0.9, release: 1.2, bright: 0.55, room: 0.5 });
    const kick = m.track('kick', { gain: 0.36, hard: 0.2, room: 0.03 }), shaker = m.track('shaker', { gain: 0.34, pan: 0.3, room: 0.1 }), clap = m.track('snap', { gain: 0.45, room: 0.35 });
    for (let b = 16; b < END; b += 4) {
      const k = (b / 4) % 4, dark = b >= 32;
      bass.note(b, LOW[k]!, 2.3, dark ? 0.8 : 0.55).note(b + 2.5, LOW[k]!, 1.3, dark ? 0.65 : 0.4); (dark ? pad : strings).note(b, CHORDS[k]!, 3.9, dark ? 0.65 : 0.4);
      if (dark) { kick.hits(b, 'x.x.x.x.', { velocity: 0.75 }); shaker.hits(b, 'oxoxoxox', { velocity: 0.5 }); if (b >= 36) clap.hits(b, '.x.x', { step: 1, velocity: 0.6 }); if (b >= 40) strings.note(b, CHORDS[k]!.map((p) => p + 12).slice(0, 3), 3.8, 0.45); }
    }
    // The last landing: the home chord, on everything at once.
    const last = m.track('vibraphone', { name: 'home', gain: 0.9, room: 0.6 }), deep = m.track('piano', { gain: 0.8, room: 0.4 }), glass = m.track('glockenspiel', { name: 'home bells', gain: 0.35, room: 0.6 });
    last.note(END, ['D4', 'F#4', 'A4', 'E5'], 8, 0.8); deep.note(END, ['D1', 'D2', 'A2', 'D3'], 8, 0.75); bass.note(END, 'D1', 6, 0.7); glass.play(END, 'D6 A6 F#6 D7', { step: 0.25, velocity: 0.6 }); strings.note(END, CHORDS[0]!, 7, 0.45); kick.note(END, 'C4', 1, 0.9);
  });
});
