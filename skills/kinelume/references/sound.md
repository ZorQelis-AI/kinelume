# Sound: scores, music, effects, your own recordings, loudness

Contents: 1 What you get · 2 Write a score for this film · 3 Instruments · 4 Styles, when there is no time for a score · 5 Effects · 6 Your own files · 7 Mixing and loudness · 8 Designing the sound of a film

All sound is worked out from code (no samples, nothing to license) unless you supply a file. The same description gives the same audio. It has been checked by measurement (tuning, levels, structure, loudness); nobody has judged it by ear, so ask the user to listen and say that you could not.

**Never give two films the same music.** The default for a finished film is a score of its own (section 2) and effects chosen for what is seen. A bare `<Music style="..." />` is for drafts.

## 1. What you get

A video with no `Music`, `Sfx` or `Voice` has no audio track at all. With any of them, `render` mixes everything, brings it to about -14 LUFS with a true-peak ceiling of -2 dB (section 7), and muxes AAC at 48 kHz stereo.

## 2. Write a score for this film

A score is a file beside the video. It is plain data, so it may depend on the video's props, and the picture can read it too.

```tsx
// score.ts
import { score, voicing, root } from 'kinelume/score';
const CHORDS = ['Am9', 'Fmaj7', 'C', 'G/B'];
export default score({ tempo: 90, beats: 3, room: { seconds: 2 } }, (m) => {
  const box = m.track('musicbox', { gain: 0.7, pan: 0.2, room: 0.4 });
  const cello = m.track('strings', { gain: 0.8, attack: 0.3 });
  const kick = m.track('kick', { gain: 0.45 }), pad = m.track('pad', { duck: 'kick' });
  box.play(m.bar(0), 'E5 G5 B5 | D6:2 B5 | [C6 E6]! . A5? | _ _ .', { velocity: 0.6 });
  voicing(CHORDS, 'G3', 'E5').forEach((notes, bar) => { pad.note(m.bar(bar), notes, 3, 0.5); cello.note(m.bar(bar), root(CHORDS[bar]!, 2), 3, 0.6); });
  kick.hits(m.bar(2), 'x..o.x', { step: 0.5 });
  m.part({ at: 14, tempo: 135, beats: 4 }, () => { kick.hits(0, 'x.xx x.x.'); });   // from second 14: its own tempo and metre
  box.note(m.at(20.5), 'E6', 2, 0.8);                                                  // on something seen at 20.5 s
});
// video.tsx:  import score from './score';  <Music score={score} gain={0.9} />
```

- `score({ tempo, beats, swing, seed, room }, write)`: beats a minute, beats in a bar (4), `swing` (0.33 is a shuffle), the shared `room` (`seconds` it rings, `size` 0 to 1, `damp` in Hz, `before` in seconds).
- `m.track(instrument, options)` adds a player (a `Track`) and returns it; `m` itself is a `Composer`, for helpers of your own that take it. Options are the instrument's own settings (section 3) and the mix: `gain`, `pan`, `room` (0 to 1), `echo: { time (beats), feedback, level }`, `low` and `high` (cut below / above, Hz), `drive`, `duck` (`'kick'`, or `{ by, depth, release }`: steps back whenever that track plays), `human` (0 a machine, default 0.3), `width`, `name`.
- `track.note(beat, 'C4' | 60 | ['C4', 'E4'], beats, velocity)`. `track.play(beat, line, { step, velocity, hold, transpose })` reads a written line, one word a step: a note, `[a chord]`, `.` rest, `_` hold, `:2` two steps long, `!` loud, `?` soft; `|` is for the reader; returns the beat after it. `track.hits(beat, 'x..xo.X.', { step, velocity, note })` is for rhythms: `x`, `X` loud, `o` soft.
- `track.volume([[beat, level], ...])` and `track.move([[beat, pan], ...])` change its level and place over time.
- `m.bar(n)` is the beat where bar n begins, `m.at(seconds)` the beat at a moment of the video, `m.part({ at, tempo, beats, swing }, write)` a section that counts from its own second, `m.random()` a repeatable number from 0 to 1.
- Harmony: `chord('Am9', octave)`, `root('D/F#', octave)` (the bass note), `voicing(names, low, high)` (chords laid out so that every note moves as little as it can), `scale('D4 dorian')` (a function: degree to pitch), `pitch('F#3')`. Chord endings: `5`, `6`, `7`, `9`, `11`, `69`, `m`, `m6`, `maj7`, `m7`, `mmaj7`, `maj9`, `m9`, `add9`, `madd9`, `m11`, `maj7#11`, `sus2`, `sus4`, `7sus4`, `9sus4`, `dim`, `dim7`, `m7b5`, `aug`, `7b9`, none for major. Scales: major, minor, dorian, phrygian, lydian, mixolydian, harmonic minor, melodic minor, pentatonic, minor pentatonic, blues, whole tone, hirajoshi.
- `times(score, 'kick')` lists when a track plays, in seconds: move the picture with it. The other way round works too: compute both from one list, as `films/marbles` does (`tune.ts` moves the marbles, `score.ts` plays them).
- `m.track({ src: 'audio/snare.wav', pitch: 'C4' })` plays a recording of the project as an instrument (leave `pitch` out for drums and hits); `m.track({ effect: 'riser' })` plays a sound effect on the beat.

Whole scores to learn from, all different: `examples/*/score.ts` and `films/*/score.ts` in KineLume's own folder (a machine in five, a waltz, no beat at all, a gallop, a jig, twelve-eight, a canon, breakbeats).

## 3. Instruments

Gain 1 makes them about equally loud; drums stand out a little. Settings are written after the name in `m.track`.

| Keys, plucked | |
|---|---|
| `piano` | a grand piano; `felt` 0 to 1 puts cloth between hammer and string |
| `guitar` | nylon-string guitar |
| `steel` | steel-string guitar |
| `harp` | concert harp; rings on |
| `lyre` | an old, dark plucked lyre |
| `koto` | a bright zither |
| `upright` | plucked double bass |
| `pizzicato` | plucked orchestral strings |

Settings: piano `felt` (0 to 1), `bright`, `damp`; strings `decay` (s), `bright`, `pick` (0.05 near the bridge to 0.5), `body`, `damp`.

| Struck | |
|---|---|
| `marimba` | warm wooden bars |
| `vibraphone` | metal bars with a slow motor |
| `xylophone` | dry, hard wooden bars |
| `glockenspiel` | small steel bars, very high |
| `celesta` | soft bells from a keyboard |
| `musicbox` | the comb of a music box |
| `kalimba` | thumb piano |
| `bell` | a cast bell, with its slow beating |
| `chimes` | tubular bells |
| `bowl` | a singing bowl |
| `glass` | a struck glass |
| `steelpan` | steel drum |
| `timpani` | kettledrum, tuned |

Settings: `decay`, `hard` (the mallet, 0 to 1), `tremolo`, `damp` (0 rings on).

| Bowed, sung, blown | |
|---|---|
| `strings` | a string section; cello to violin by pitch |
| `solo` | one bowed string |
| `fiddle` | an old bowed lyre: raw, no vibrato |
| `choir` | voices; `vowel` is "ah", "oh", "oo" or "eh" |
| `brass` | horns and trombones; louder is brighter |
| `horn` | a mellow French horn |
| `flute` | flute |
| `whistle` | tin whistle: thin, high, quick |
| `accordion` | two reeds that beat against each other |
| `harmonium` | a pumped reed organ |
| `organ` | drawbar organ |

Settings: `attack`, `release`, `bright`, `vibrato`; `strings` also `tremolo`, `players`; `choir` `vowel` (`ah` `oh` `oo` `eh`), `breath`, `voices`; reeds `musette`; `organ` `spin`.

| Electronic | |
|---|---|
| `synth` | a synthesiser: `shape` is sine, triangle, saw, square or pulse |
| `bass` | round synthesiser bass |
| `sub` | a sine far down |
| `acid` | a squelching bass line |
| `lead` | a singing synthesiser |
| `pad` | a wide, slow chord sound |
| `epiano` | electric piano |
| `fmbell` | a glassy synthetic bell |

Settings: `shape` (`sine` `triangle` `saw` `square` `pulse`), `voices` and `spread` (cents), `cutoff` (Hz), `resonance`, `sweep` (octaves the filter falls), `decay`, `sustain`, `attack`, `release`, `sub`, `drive`, `glide` (s), `vibrato`; `epiano` and `fmbell` `ratio`, `index`, `fade`, `decay`, `tine`.

| Drums | |
|---|---|
| `kick` | bass drum |
| `snare` | snare drum |
| `brush` | snare drum stroked with a brush |
| `clap` | hand claps |
| `snap` | a finger snap |
| `rim` | a stick on the rim |
| `hat` | closed hi-hat; `length` 6 opens it |
| `ride` | ride cymbal |
| `crash` | crash cymbal |
| `shaker` | shaker |
| `tambourine` | tambourine |
| `tom` | tom, tuned by its note |
| `taiko` | a huge skin drum |
| `frame` | frame drum, played by hand |
| `conga` | conga, tuned by its note |
| `clave` | two sticks of hard wood |
| `block` | wood block, tuned by its note |
| `cowbell` | cowbell |
| `triangle` | triangle |

Settings: `tune` (semitones), `length` (1), `hard`.

## 4. Styles, when there is no time for a score

`<Music style="cinematic" arc={[...]} seed={3} gain={0.8} />` writes a piece by itself: harmony, groove, melody and players are chosen anew for every `seed`. Without a `seed` the piece belongs to the theme (its name, colours and `sound: { bpm, root, tone }`; `root` is a MIDI note: 45 is A2), so it stays while scenes are edited, and two designs differ. `tone` `bright` leans to major, `deep` to minor.

| Style | What it is |
|---|---|
| `ambient` | slow chords, single notes, no drums |
| `drive` | steady, with a full kit |
| `cinematic` | large, with big drums, a rise and a landing before every step up |
| `minimal` | small interlocking patterns |
| `acoustic` | guitar, bass, hand drums, a whistle or an accordion |
| `lofi` | soft keys, a lazy swing, half the tempo when that is over 100 |
| `orchestral` | strings, horns, timpani |
| `electronic` | synthesisers that breathe with the kick |

**The arc**: pairs `[position, energy]`, both 0 to 1, over the length of the music. Players come in as it rises: patterns from about 0.2, bass 0.28, light percussion 0.42, the whole kit 0.58, the melody 0.74, a second one 0.88. In styles that rise, a step up of more than 0.2 between two bars puts a riser before it and a hit on the downbeat: aim it at the scene change you want to feel. Position = scene start / total length.

## 5. Effects (`Sfx sound=...`)

Every use is another take (six in turn; `seed` picks one), so repeated clicks do not sound like a machine gun. `pitch` (semitones), `pan` (-1 to 1), `gain`, `duration`, `fadeIn`, `fadeOut` and `volume` (`[[seconds, level], ...]`) shape it. Each has a loudest level, so `gain={1}` never clips on its own.

| Happens once | Length | |
|---|---|---|
| `whoosh` | 0.7 s | air that sweeps past |
| `impact` | 1.4 s | a thump with a crack |
| `boom` | 2.6 s | a falling sub and a rumble |
| `click` | 0.05 s | a dry click |
| `tick` | 0.03 s | a tiny high tick |
| `pop` | 0.16 s | a bubble that pops up |
| `riser` | 1.6 s | tone and noise that climb |
| `swell` | 1.5 s | a reversed cymbal, cut off at its end |
| `shimmer` | 1.8 s | a soft cluster of bells |
| `sparkle` | 1.3 s | seven glassy notes upwards |
| `glitch` | 0.42 s | a crushed stutter |
| `stinger` | 3 s | a bright major chord that rings |
| `thud` | 0.6 s | something soft and heavy lands |
| `knock` | 0.3 s | a knuckle on wood |
| `clank` | 1.4 s | metal on metal |
| `switch` | 0.3 s | a heavy lever or switch |
| `shutter` | 0.2 s | a camera shutter |
| `ratchet` | 0.35 s | a pawl over teeth |
| `key` | 0.12 s | a key of a keyboard |
| `page` | 0.45 s | a sheet of paper |
| `splash` | 1.5 s | something falls into water |
| `drip` | 0.35 s | a drop into still water |
| `bubbles` | 1.6 s | bubbles that rise |
| `crunch` | 0.22 s | a step in snow |
| `step` | 0.3 s | a boot on a path |
| `creak` | 0.5 s | an old joint or hinge that turns |
| `spark` | 1.1 s | a match or a fuse catches |
| `chime` | 2.4 s | wind chimes, touched |
| `zap` | 0.3 s | a falling electric tone |
| `heartbeat` | 0.7 s | lub-dub |
| `shatter` | 2.4 s | stone or clay that bursts, and its pieces coming down |
| `ignite` | 3.2 s | a great fire that catches all at once |
| `howl` | 3.6 s | a wolf, far away |
| `gull` | 1.6 s | a seagull calls |
| `chirp` | 0.7 s | one small bird, close by |
| `foghorn` | 3 s | a ship in the fog |

`whoosh`, `riser`, `swell`, `howl`, `foghorn`, `bubbles`, `page`, `spark` and `creak` stretch to their `duration`.

| Goes on (until its `duration` or its scene is over) | |
|---|---|
| `rain` | steady rain |
| `wind` | wind that rises and falls |
| `grass` | wind in long grass |
| `sea` | waves on a shore |
| `fire` | a fire that crackles |
| `fuse` | a burning fuse |
| `underwater` | the dull world under water |
| `rumble` | the ground, far down |
| `hum` | electric hum |
| `projector` | a film projector running |
| `clockwork` | gears and an escapement |
| `night` | crickets at night |
| `birds` | birds in the morning |
| `static` | a needle on an old record |
| `drone` | a dark, slow tone |
| `air` | the sound of a quiet room |
| `rubble` | stones that roll and settle |
| `flap` | heavy cloth in a strong wind |

Choose what the picture shows: a lever is `switch`, not `click`; a page `page`, not `whoosh`. Places want a bed (`sea`, `rain`, `wind`, `hum`, `air`) at a gain of 0.2 to 0.6 under the music. Gains in practice: 0.4 to 0.7 for whooshes, clicks and ticks, 0.7 to 0.95 for impacts and booms. Not more than three loud effects within half a second.

## 6. Your own files

- `kinelume add video.tsx ~/Music/bed.mp3` copies a file into the project and prints its length, loudness, tempo and first beat (so you can cut on `first + n * 60 / bpm`), with the line that uses it.
- `Music`, `Sfx` and `Voice` take `src`: a path in the project (`"audio/bed.mp3"`), `asset('audio/bed.mp3')`, or an import (`import bed from './audio/bed.mp3'`). Any sound or video file FFmpeg reads. A path outside the project or a web address is refused with a message that says what to do.
- `from`, `duration`, `loop`, `fadeIn`, `fadeOut`, `pitch` (the file gets shorter or longer with it, like a record), `pan` and `volume` work on files too.
- `Voice src="audio/line1.wav"`: narration. The music ducks while it plays. KineLume cannot synthesise speech; the user must provide recordings.
- Put each file's source and licence in the project's notes.

## 7. Mixing and loudness

- Every sound takes `fx` (a chain such as `voice`, `hall`, `telephone`, or your own list), `bus`, `duck` and, for files, `speed`: editing.md sections 5 and 7. `<Bus>` gives a group one fader and one chain.
- Music, effects and voice are summed; the music ducks under voice; a soft knee above about -3 dB stops hard clipping. Every score comes out of its player equally loud, so `gain` means the same for all.
- Loudness: measured, then one steady gain, so quiet passages stay quiet and the drop stays a drop; only peaks are held, by at most 6 dB. Target -14 LUFS integrated (what streaming services aim for), true peak -2 dB (headroom for AAC). A mix whose loudest effects stand far out of the music ends quieter than -14: lower those effects, not the music.
- `check` reports `audio-peak` when the sounds add up to more than about 3.5 dB over full scale before limiting, and `audio-silent` when nothing is audible. After rendering, `scripts/verify.mjs` measures the real file.

## 8. Designing the sound of a film

1. Say in one sentence what the film sounds like, from its own subject: a workshop, a harbour, the bottom of the sea, a race. Choose two to five instruments that belong there and leave the rest out.
2. Choose the metre before the notes. Scenes cut on whole bars, but a bar of two seconds can be four beats at 120, three at 90, five at 150, six quick ones at 180 or twelve at 360: the cuts stay, the feel changes completely.
3. Give the picture's events to the music: a new player with each new part, a chord where the light comes on, silence before the biggest moment. Use `m.at(seconds)` for what must land on the frame.
4. Vary: a tune is stated, answered, moved to another instrument, played broad at the end. Eight identical bars are a loop, not a score.
5. Then the effects: what is seen makes its own sound; no sound for things that do not have one. Pan them where they are.
6. Mix by role: one thing in front at a time. Bass and kick at 0.3 to 0.6, pads and shakers low, `room` larger for what is far.
7. Check by measuring: `verify.mjs` for loudness and peak; and tell the user it was checked by measurement, not by ear.
