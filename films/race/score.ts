// A race. Until the render is done (7 s) everything runs at 180 beats a minute, and every second of film that is finished
// is a step up the scale: the times are the ones that were measured (assets/run.json). Then a drop, to 120.
import { score } from 'kinelume/score';
import run from './assets/run.json';

const DONE = run.total, STEPS = ['F#3', 'A3', 'B3', 'C#4', 'E4', 'F#4', 'A4', 'B4', 'C#5', 'E5', 'F#5', 'A5', 'B5', 'C#6', 'E6', 'F#6', 'A6', 'B6', 'C#7', 'E7', 'F#7'];

export default score({ tempo: 180, seed: 20, room: { seconds: 1, size: 0.35, damp: 7000 } }, (m) => {
  const step = m.track('synth', { name: 'steps', shape: 'square', cutoff: 2600, sweep: 1.4, decay: 0.12, sustain: 0.12, gain: 0.62, room: 0.25, echo: { time: 0.75, feedback: 0.35, level: 0.35 }, human: 0 }), acid = m.track('acid', { gain: 0.72, human: 0, room: 0.05, duck: { by: 'kick', depth: 0.4, release: 0.1 } });
  const sub = m.track('sub', { gain: 0.4, drive: 0.4, room: 0, human: 0 }), stab = m.track('synth', { name: 'stab', voices: 6, spread: 20, cutoff: 1900, sweep: 2, decay: 0.12, sustain: 0.1, gain: 0.62, room: 0.3, human: 0 }), siren = m.track('pad', { name: 'climb', cutoff: 1500, attack: 0.02, voices: 7, spread: 28, gain: 0.5, room: 0.25, duck: 'kick' });
  const kick = m.track('kick', { gain: 0.55, hard: 0.8, room: 0.02, human: 0 }), snare = m.track('snare', { gain: 0.5, room: 0.12, human: 0.1 }), hat = m.track('hat', { gain: 0.42, pan: 0.25, room: 0.04, human: 0.15 }), open = m.track('hat', { name: 'open hat', length: 7, gain: 0.34, pan: -0.2, room: 0.06 }), rim = m.track('rim', { gain: 0.3, pan: -0.35, room: 0.15 }), clap = m.track('clap', { gain: 0.42, room: 0.2 }), crash = m.track('crash', { gain: 0.3, room: 0.2 });
  const blip = m.track('fmbell', { gain: 0.42, pan: 0.3, room: 0.35, echo: { time: 0.5, feedback: 0.4, level: 0.35 }, human: 0 });

  // 0 s: a clock that is too fast.
  const beats = Math.round(DONE * 3);
  for (let b = 0; b < beats; b++) {
    const p = b / beats, last = b >= beats - 3;
    if (!last) kick.note(b, 'C4', 1, 0.5 + 0.35 * p); hat.hits(b, p < 0.3 ? 'o.' : 'xo', { step: 0.5, velocity: 0.45 + 0.3 * p }); if (p > 0.3 && !last) open.note(b + 0.5, 'C4', 0.4, 0.6 * p); if (p > 0.55 && b % 2) snare.note(b, 'C4', 0.5, 0.62);
    acid.play(b, ['F#1 F#2 F#1 F#1', 'F#1 F#1 A2 F#1', 'F#1 E2 F#1 F#1'][b % 3]!, { step: 0.25, velocity: 0.4 + 0.45 * p, hold: 0.7 });
  }
  for (let k = 0; k < 12; k++) snare.note(beats - 3 + k * 0.25, 'C4', 0.2, 0.2 + k * 0.05);
  run.seconds.forEach((at, k) => { step.note(m.at(at), STEPS[k]!, 0.4, 0.75); });
  siren.note(m.at(3.4), ['F#3', 'C#4'], (DONE - 3.45) * 3, 0.6).volume([[m.at(3.4), 0.05], [m.at(DONE - 0.1), 1.1], [m.at(DONE), 0]]);

  // Done. Broken beats at 120; every scene has its own two bars of toys.
  m.part({ at: DONE, tempo: 120 }, () => {
    crash.note(0, 'C4', 2, 0.9); sub.note(0, 'F#1', 2.4, 0.95); stab.note(0, ['F#3', 'A3', 'C#4', 'E4', 'G#4'], 1, 0.95); kick.note(0, 'C4', 1, 1); kick.note(1.75, 'C4', 0.5, 0.7); snare.note(1, 'C4', 1, 0.8); snare.note(2.5, 'C4', 0.5, 0.6); hat.hits(0.5, 'x.xoxxxoxx', { step: 0.25, velocity: 0.5 });
  });
  m.part({ at: 8.5, tempo: 120 }, () => {
    const LOWS = ['F#1', 'F#1', 'D1', 'D1', 'B0', 'B0', 'C#1', 'C#1'], CHORDS = [['F#3', 'A3', 'C#4', 'E4'], ['D3', 'F#3', 'A3', 'C#4'], ['B2', 'D3', 'F#3', 'A3'], ['C#3', 'E3', 'G#3', 'B3']];
    // 3 beats, then bars of four up to 17.5 s: 18 beats in all.
    for (let b = 0; b < 18; b++) {
      const bar = b < 3 ? 0 : Math.floor((b - 3) / 4) + 1, on = b < 3 ? b + 1 : (b - 3) % 4;
      kick.hits(b, ['x...', '...x', 'x...', '..x.'][on]!, { step: 0.25, velocity: 0.85 }); if (on === 1 || on === 3) snare.note(b, 'C4', 1, 0.8); if (on === 3) snare.note(b + 0.75, 'C4', 0.2, 0.35);
      hat.hits(b, on % 2 ? 'xoxx' : 'xox.', { step: 0.25, velocity: 0.55 }); if (on === 2) open.note(b + 0.5, 'C4', 0.4, 0.6); rim.hits(b, on === 0 ? '...x' : on === 2 ? '.x..' : '....', { step: 0.25, velocity: 0.6 });
      const low = LOWS[(bar * 2) % 8]!; sub.note(b, low, on === 1 ? 0.5 : 0.85, 0.85); acid.play(b + 0.5, `${low.replace(/\d/, (d) => String(Number(d) + 1))} ${low.replace(/\d/, (d) => String(Number(d) + 2))}`, { step: 0.25, velocity: 0.6, hold: 0.6 });
      if (on === 0 || on === 2) stab.note(b + (on ? 0.75 : 0), CHORDS[bar % 4]!, 0.4, on ? 0.6 : 0.8);
    }
    // 10 s, a word at a time; 12 s, seven bars that grow; 14 s, a frame that changes shape.
    [0.1, 0.55, 0.75, 1.05, 1.3].forEach((at, k) => { blip.note(3 + at * 2, ['C#5', 'E5', 'F#5', 'A5', 'C#6'][k]!, 0.4, 0.7); });
    for (let k = 0; k < 7; k++) blip.note(7 + 0.24 + k * 0.1, ['F#5', 'A5', 'B5', 'C#6', 'E6', 'F#6', 'A6'][k]!, 0.3, 0.5); clap.note(12.5, 'C4', 1, 0.8); clap.note(13.5, 'C4', 1, 0.8); blip.note(12.5, 'F#5', 0.5, 0.6); blip.note(13.5, 'C#6', 0.5, 0.6);
    // 16 s, and the sound you hear: the beat alone, with a line that shows what it is.
    blip.play(15, 'F#6 C#6 A5 E6 B5 A5 F#5 C#6 A5 E5 F#5 A5', { step: 0.25, velocity: 0.55 });
  });
  // 17.5 s: the name.
  m.part({ at: 17.5, tempo: 120 }, () => { kick.note(0, 'C4', 1, 1); crash.note(0, 'C4', 2, 0.7); sub.note(0, 'F#1', 3.6, 0.85); stab.note(0, ['F#3', 'A3', 'C#4', 'E4', 'G#4'], 1.5, 0.9); siren.note(0, ['F#3', 'C#4', 'G#4', 'A4'], 3.4, 0.5).volume([[0, 0.9], [4, 0.5]]); blip.play(0.25, 'C#6 F#6 A6 C#7', { step: 0.25, velocity: 0.5 }); clap.note(1, 'C4', 1, 0.6); });
});
