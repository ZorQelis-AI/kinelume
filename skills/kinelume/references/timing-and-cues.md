# Timing, cues and pacing

Contents: 1 Cues · 2 The grid: bars and beats · 3 How long things last · 4 Easing and motion feel · 5 Transitions · 6 Putting sound on the picture

## 1. Cues

A cue is a named moment. Use cues instead of guessed seconds: move one thing and everything placed on it follows, and the checker can tell when a cue does not exist.

| Cue | Moment |
|---|---|
| `<id>.enter` | when the Motion with that `id` starts to enter |
| `<id>.land` | when its entrance finishes (equal to `enter` if it has no `enter` preset) |
| `<scene>.start`, `<scene>.end` | the scene's first and last instant |
| `beat.N` | the Nth beat from the start of the video (`N x 60 / bpm` seconds) |

Write a cue with an optional offset, in seconds, glued to it: `"title.land"`, `"title.land+0.2"`, `"card-2.enter-0.1"`. The grammar is strict: a name that starts with a letter (letters, digits, dots, hyphens, underscores), then optionally `+` or `-` and a plain number. `"a+1.2.3"` and `"1abc"` are rejected.

Cues work in `at` of a Motion, Words, Sfx and Music. They may refer forward (a sound placed on an element declared later) and to each other; a cue that does not exist or that depends on itself is reported as `unknown-cue`. Cue times are in video seconds; `at` numbers inside a Scene are scene seconds, so write cues whenever a thing must line up with something else.

An `id` must be unique across the whole video, not only within a scene: two elements with the same `id` overwrite each other's cues (`duplicate-id`).

## 2. The grid: bars and beats

Music has a tempo (`theme.sound.bpm`). A bar is four beats: `240 / bpm` seconds. At 120 bpm a bar is exactly 2 seconds, at 100 bpm 2.4 s. Make scene lengths whole bars, and place key moments on beats (`beat.4`, `beat.8`) or on bar starts, and cuts feel deliberate because they land on the music. Anything else drifts against the score.

Work backwards from the story: write the beat or bar each scene starts on in the storyboard, then derive `duration`.

## 3. How long things last

- **Reading time.** Allow 0.25 s per word, never less than 0.8 s, counted from when the text has finished entering until it leaves. The checker warns (`reading-time`). A headline of 6 words needs 1.5 s; a caption of 16 words needs 4 s. Words that arrive one at a time on the same line count as one line.
- **Scene length.** One idea per scene. Typical: title 4 to 6 s, an explanatory scene 6 to 8 s, a data scene 6 to 8 s, a closing 4 to 6 s. A launch film of 30 to 60 s has 5 to 8 scenes.
- **Entrances.** 0.5 to 0.9 s for text and cards, 1.0 to 1.2 s for a hero element, 0.3 to 0.5 s for small UI. Stagger groups by 0.06 to 0.12 s per item (0.35 to 0.5 s for large cards so each one is read).
- **Holds.** Let the important thing sit still for at least a second after it lands. Constant motion everywhere reads as noise.
- **First seconds.** Show the subject or the promise within 3 seconds; do not open on a logo animation that says nothing.
- **Last frame.** It should work as a still: the name, the one thing to remember, the next step.

## 4. Easing and motion feel

Pick a small set of eases and use them everywhere, so motion has one voice.

| Use | Ease |
|---|---|
| Things entering (text, cards, objects) | `outExpo` (the theme default): fast start, long settle |
| Camera moves and slow drifts | `inOutCubic`; `linear` for a very slow push |
| A playful pop or a bounce | `spring` or `outBack` |
| Things leaving | `inCubic` (exits already use it) |

A slow camera push (`camera={{ scale: tween(1, 1.04, { duration: sceneLength, ease: 'linear' }) }}` on a Scene) keeps still layouts alive. `depth` on Motions adds parallax when the scene camera moves.

## 5. Transitions

`transition="wipe"`, or `transition={{ type: 'push', duration: 0.6, direction: 'up', ease: 'inOutQuart' }}`:

| Type | Looks like |
|---|---|
| `fade` `dip` | a dissolve; through the theme's background colour |
| `wipe` `blinds` `clock` `iris` | an edge crosses: slanted, in slats, like a clock's hand, a growing circle |
| `push` `slide` `whip` | the new scene pushes the old one out, slides over it, or a fast pan with its own blur |
| `zoom` `blur` | the camera goes through; out of focus and back |
| `dissolve` `ripple` `glitch` | eaten away in patches; a ring in water; rows jump and colours come apart |
| `glsl` | your own: `{ type: 'glsl', glsl: melt, params: { size: 0.3 } }` with `import melt from './melt.glsl'`, a shader with `vec4 transition(vec2 uv)` that uses `getFromColor(uv)`, `getToColor(uv)`, `progress` and `ratio`: the form published on gl-transitions.com (mind each one's licence) |

`direction` (`left right up down`) is the way things move, for `push`, `slide`, `whip`, `wipe` and `blinds`.

The default is 0.6 s with `inOutCubic`; 0.6 to 0.9 s reads well, 0.35 to 0.5 for `whip` and `glitch`. One or two kinds in a film are enough.

- Editorial and print looks: `wipe` and `push`, hard and fast; or hard cuts (a transition of 0.3 s or none).
- Chapter changes: `dip`.
- `zoom` and `iris` are strong; use at most once or twice, at a deliberate moment (the drop, the finale).
- Use the same one or two types across the video.

The transition is declared on the scene it leads into. It overlaps the start of the new scene; the outgoing scene keeps running underneath, so do not rely on elements of the outgoing scene finishing a move at its very end.

## 6. Putting sound on the picture

Place sound on cues, not on numbers:

```tsx
<Motion id="title" enter="rise" at={1.0} duration={0.9}>...</Motion>
<Sfx sound="boom" at="title.enter+0.3" gain={0.8} />   {/* lands with the move */}
<Sfx sound="sparkle" at="title.land" />                 {/* settles with the text */}
```

- A `swell` (1.5 s) or `riser` (1.6 s) leading into a hit: start it its own length before the hit: `at="hero.enter-1.15"` for a swell that ends 0.35 s into the entrance.
- Entrances of a group: `Sfx sound="click"` (or `pop`) at `"<id>.enter+0.15"` for each item.
- Typing: a `tick` every 3 characters (see templates/recipes).
- Scene starts: a `whoosh` at `"<scene>.start"` for a wipe or push.
- Music: one `Music` outside any scene with a `score` written along the storyboard (sound.md section 2). `m.at(seconds)` puts a note on something seen; `times(score, 'kick')` gives the picture the beats of a player.
