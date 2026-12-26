# Editing: cutting footage, sound and graphics

Contents: 1 What an edit is · 2 Showing one · 3 The command line · 4 By hand, in the preview · 5 Speed · 6 Colour · 7 Sound: chains, buses, ducking · 8 In code · 9 To and from other editors

## 1. What an edit is

An edit is a JSON file in the project: tracks of clips, each a stretch of a file at a place in time. Nothing is ever done to the media. The command line, the preview's timeline and your own code work on the same file with the same operations, every change can be undone (also tomorrow: the history is kept in `.kinelume/history`), and a clip is one line, so version control shows what was cut.

```json
{
  "version": 1,
  "fps": 30,
  "tracks": [
    { "id": "V1", "kind": "video", "clips": [
      { "id": "talk", "src": "footage/talk.mp4", "at": 0, "duration": 6.2, "from": 12.4, "link": "talk" },
      { "id": "hands", "src": "footage/hands.mp4", "at": 6.2, "duration": 3, "from": 2, "speed": 0.5, "transition": { "type": "fade", "duration": 0.5 } }
    ] },
    { "id": "T1", "kind": "graphics", "clips": [{ "id": "name", "part": "LowerThird", "props": { "name": "Ada" }, "at": 1, "duration": 3 }] },
    { "id": "A1", "kind": "audio", "role": "voice", "fx": "voice", "clips": [{ "id": "talk-sound", "src": "footage/talk.mp4", "at": 0, "duration": 6.2, "from": 12.4, "link": "talk" }] }
  ]
}
```

- Tracks are `video` (files), `graphics` (your own components) or `audio` (`role`: `voice`, `music` or `sfx`, which decides what ducks under what). A track can be `muted`, `hidden` or `locked` (ripples leave it alone), and has a `gain`, an `fx` chain and a `duck` of its own.
- Clips: `at`, `duration`, `from` (where in the file), `speed`, `transition` (from the clip before), `gain`, `volume` ([seconds, level] points), `fadeIn`, `fadeOut`, `fx`, `pan`, `fit`, `box` (`{ x, y, width, height }` for split screens), `animate` (`{ "scale": { "keys": [[0, 1], [3, 1.1]] } }` for a slow push), `grade`, `effects`, `blend`, `chromaKey`, `off`, `note`.
- Clips with the same `link` are cut, moved and removed together. That is how a picture keeps its sound. Cutting only one of them (`--alone`) makes a J or L cut.

## 2. Showing one

```tsx
import { Sequence, defineVideo } from 'kinelume';
import cut from './cut.json';
import { LowerThird } from './titles';

export default defineVideo({ render: () => <Sequence edit={cut} parts={{ LowerThird }} /> });
```

The first video track is cut into scenes, one per clip, named by the clip's id: every transition works between clips, and after a change only the clips that changed are drawn again. Other tracks lie over it. A component in `parts` is given its clip's `props` plus `id`, `at` and `until` (seconds of the scene) for its `Motion`; a part that goes on over a cut is there again in the next scene with `began` below 0, and should then leave out its entrance: `enter={began < 0 ? 'none' : 'rise'}`. Anything else (music from a score, captions) goes beside the `Sequence`.

## 3. The command line

`kinelume edit cut.json new a.mp4 b.mp4 music.wav` starts an edit; `kinelume edit cut.json` shows it with the id of every clip. Then:

| | |
|---|---|
| `split <time> [clip]` | cuts one clip, or everything there |
| `trim <clip> --start <s> --end <s> [--ripple]` | moves its ends, in seconds of the video |
| `roll <clip> <by>`, `slip <clip> <by>`, `slide <clip> <by>` | the cut after it; which part of the file it shows; the clip between its neighbours |
| `move <clip> --to <s> [--track V2] [--ripple]`, `remove <clip> [--ripple]`, `cut <from> <to>`, `close <track>` | moving, lifting, taking time out of every track, closing gaps |
| `insert <file> --track V1 --to <s> [--start <s>] [--length <s>] [--ripple \| --overwrite]` | adds a file |
| `speed <clip> <n>`, `crossfade <clip> <s> [type]`, `set <clip> gain=0.5 fit=contain` (or JSON) | everything else |
| `silence <clip> [--below <dB>] [--longer 0.5] [--pad 0.12]` | takes out pauses. The level is found from the recording itself unless `--below` gives one |
| `words <clip> talk.json --drop "um,uh,you know"` | takes out words or whole sentences, by a transcript with times (.srt, .vtt, or a speech tool's JSON) |
| `shots <clip> [--threshold 10]` | cuts finished footage where its own cuts are |
| `beats <track> <music clip>` | moves cuts to the nearest beat of a recording |
| `sync <clip> <to clip>` | lines up two recordings of one moment (camera and microphone, two cameras) by their sound, to the sample. It refuses when they do not hear the same thing (`--force` overrides) |
| `undo`, `redo`, `history` | |
| `export cut.otio`, `export cut.edl`, `import cut.otio [--fps 25]` | section 9 |

`--ripple` moves everything after the change; `--alone` leaves linked clips where they are; `--json` prints the whole result, with `notes` such as a clip that runs past the end of its file. Negative amounts are written as they are: `roll talk -0.5`.

**A way of working that holds:** `new`, `sync` the microphone, mute or remove the camera's sound, `silence`, `words`, then look (`kinelume sheet`), then `trim` and `roll` by eye, transitions and colour last.

## 4. By hand, in the preview

`kinelume preview video.tsx` shows the tracks under the picture when the video is made from an edit. Drag a clip to move it, its edges to trim, with Alt to slip, an edge with Ctrl to roll. `S` splits at the playhead, `Delete` removes, `R` switches rippling, `,` and `.` nudge by a frame, `Ctrl+Z` and `Ctrl+Y` undo and redo, Ctrl and the wheel zoom. Clips snap to each other, the playhead and markers. The Clip panel has numbers, levels, fades and colour. Everything is written to the edit file at once; edits of that file elsewhere show up in the page.

## 5. Speed

`speed` on a clip, a `Video`, an `Sfx`, a `Music` or a `Voice`: `0.5` slow motion, `2` fast, `-1` backwards (`from` is then where it starts, near the end), `0` a still; or a ramp of `[seconds, speed]` points with smooth changes between them: `[[0, 1], [1, 0.2], [2.5, 0.2], [2.8, 1.5]]`. A `Video`'s `sound` runs with it. Between 0.4 and 2.5 times, sound keeps its pitch (`keepPitch={false}` for a tape effect); outside that it changes, as on a record. Footage has only the frames that were filmed: slow motion below about 0.4 wants footage shot at a high frame rate.

## 6. Colour

`grade` on a `Scene`'s `effects` grades the whole picture; on a `Motion`, a `Video` or a clip it grades that alone.

```tsx
<Scene effects={{ grade: { exposure: 0.2, contrast: 0.15, lift: [0, 0.005, 0.02], gain: [1.04, 1, 0.95], only: { color: '#3f7fd0', saturation: 0.3 } }, halation: 0.3, letterbox: 2.39 }}>
```

| | |
|---|---|
| `exposure` (stops), `contrast` (-1 to 1, round `pivot` 0.42), `shadows`, `highlights` | light |
| `temperature`, `tint`, `saturation`, `vibrance` (spares skin and strong colours), `hue` (degrees) | colour |
| `lift`, `gamma`, `gain` | the three wheels: a number, or `[red, green, blue]` round 0, 1 and 1 |
| `only: { color, range, saturation, hue, exposure }` | one colour, the others untouched |

Order: match the shots to each other first (exposure, then temperature), then one look over all of them (`lut`, or a grade on the theme's effects). `halation` is the red bleed of film round highlights; `letterbox` puts black bars that leave a picture that many times as wide as high.

## 7. Sound: chains, buses, ducking

`fx` on `Sfx`, `Music`, `Voice`, `Video`, `Bus`, a clip or a track: a chain by name, one effect, or a list.

- Chains: `voice` (cleans and levels speech), `narrator` (closer and warmer), `broadcast`, `telephone`, `radio`, `underwater`, `next room`, `hall`, `cave`, `tape`.
- Effects: `highpass`, `lowpass` (`hz` may be a curve: `[[0, 900], [1, 160]]`), `peak`, `lowshelf`, `highshelf`, `compressor`, `gate`, `limiter`, `deesser`, `saturate`, `crush`, `delay`, `reverb`, `chorus`, `width`: `{ type: 'peak', hz: 3000, gain: 3, q: 1 }`. Levels in dB, times in seconds.
- `<Bus name="fx" fx="hall" gain={0.8} duck={0.3} />` and `bus="fx"` on the sounds: one fader and one chain for a group. `music`, `sfx` and `voice` exist already; a `<Bus>` of that name sets them.
- `duck`: how far a sound steps back while somebody speaks, 0 to 1 (music: 0.7). `{ amount: 0.6, carve: true }` lowers mostly the middle, where words are, so the music stays full.

## 8. In code

```ts
import { cutFromSource, edit, endOf, lengthOf, split, toBeats, trim } from 'kinelume/edit';
let cut = edit({ fps: 25, tracks: [{ id: 'V1', kind: 'video', clips: [{ src: 'footage/a.mp4', duration: 4 }, { src: 'footage/b.mp4', duration: 3, from: 2 }] }] });   // `at` left out: one after another
cut = trim(split(cut, 2), 'a-2', { end: 3.5, ripple: true });
```

Every operation takes an edit and returns a new one: `split trim roll slip slide move remove cutOut insert speed set crossfade closeGaps cutFromSource toBeats` (also by name in `OPERATIONS`). `checked(value)` reads one from JSON and says what is wrong with it; `EditError` is what they throw. Agents have the same through `kinelume_edit`.

## 9. To and from other editors

`export cut.otio` writes OpenTimelineIO, which DaVinci Resolve, Premiere, Avid and Nuke tools read; `export cut.edl` writes a CMX 3600 list of one track. `import` reads both, finds the media in the project by name, and says what is missing. Tracks, cuts, transitions, constant speeds and markers survive the trip; grades, effect chains and ramps come back only from KineLume's own files (they travel as metadata). In code: `toOTIO fromOTIO toEDL fromEDL`.
