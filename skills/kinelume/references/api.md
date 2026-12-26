# KineLume API reference

Everything below is imported from `'kinelume'`. Props marked (default) show the value used when left out.

Contents: 1 Project and theme · 2 Structure · 3 Elements that change their pixels · 4 Backgrounds · 5 Values and easing · 6 Sound · 7 3D · 8 CLI · 9 Limits

## 1. Project and theme

```tsx
export default defineVideo({ width: 1920, height: 1080, fps: 30, theme: themes.aurora, render: () => (<>...</>) });
```

- `defineVideo({ width, height, fps, theme, props, schema, calculate, render })`: the default export of `video.tsx`. `fps` is a whole number 1 to 240, or a broadcast rate (23.976, 29.97, 47.952, 59.94, 119.88: kept as the exact fraction, such as 30000/1001); `width` and `height` are whole pixels 16 to 8192 (vertical is `1080 x 1920`). Anything else throws.
- **Props** make one video into a template: `props` are the defaults (plain JSON values); `--props name=Ada` (several are fine; or a JSON file, or JSON), a `--batch` row or the Node API merge over them (shallow) and `render(props)` receives the result. `schema` checks them first: any Standard Schema (zod, valibot, arktype; KineLume depends on none) or a function that returns the props and throws when they are wrong; problems are `invalid-props` findings with the path. `calculate(props)` may return `{ width, height, fps, theme }` for variants (a vertical cut). Typed: `defineVideo<{ name: string }>({ ... })`.

```tsx
export default defineVideo<{ name: string; vertical?: boolean }>({
  props: { name: 'Ada' },
  schema: (p) => { if (!p.name) throw new Error('name is required'); return p; },
  calculate: (p) => (p.vertical ? { width: 1080, height: 1920 } : {}),
  render: (p) => <Scene id="hello" duration={3}><Layer><Motion enter="rise">Hello {p.name}</Motion></Layer></Scene>,
});
```
- `defineTheme({ name, colors, fonts, motion, effects, lighting, sound })`: every part is optional and merges over the defaults, so a partial theme keeps the rest.
- `themes.aurora | paper | neon`: ready-made themes. `aurora` and `neon` are the generic dark glow looks; use them only on purpose (see design.md).
- `useVideo()`: `{ width, height, fps, theme, props }` inside any component (`props` as `render` received them).
- Files come into the project with `kinelume add` (section 8). Name one as `"audio/hit.wav"`, as `asset('audio/hit.wav')` or by importing it (`import hit from './audio/hit.wav'`; pictures, footage, sounds, 3D models, fonts): every `src` takes all three.
- `asset('images/logo.png')`: the URL of a project file (`/project/images/logo.png`). Throws on `..` and on web addresses. In CSS write `url('/project/images/logo.png')`.

Theme shape and defaults:

| Field | Values (default) |
|---|---|
| `colors` | `bg surface text muted accent accent2` as CSS colours (`#07080d #12141d #f4f5fb #9aa0b8 #7c6cff #27d3c3`) |
| `fonts` | `display body mono` (`'Space Grotesk Variable'`, `'Inter Variable'`, `ui-monospace, 'Cascadia Code', Consolas`) |
| `motion` | `duration` 0.8 s, `ease` outExpo, `distance` 48 px, `stagger` 0.08 s: the defaults for every Motion |
| `effects` | `{ grain 0.035, vignette 0.25 }`; also `bloom aberration exposure contrast saturation temperature` |
| `lighting` | `studio` (default), `neon`, `soft` (3D lights) |
| `sound` | `{ bpm 100, root 45, tone 'soft' }`; `tone` is `soft`, `bright` or `deep`; `root` is a MIDI note |

The theme becomes CSS variables inside every page: `var(--kl-bg) --kl-surface --kl-text --kl-muted --kl-accent --kl-accent2 --kl-display --kl-body --kl-mono`. The fonts Space Grotesk Variable and Inter Variable are bundled and always available by name. Other fonts need an `@font-face` pointing at a file in the project (`src: url('/project/fonts/x.woff2')`); mind the font's licence.

Effects (per theme, overridden per scene, blended through transitions): `bloom` glow on bright areas (0 to about 0.6), `grain` (0 to about 0.06), `vignette` (0 to about 0.5), `aberration` colour fringing (0 to about 0.3), `exposure` in stops (0 = none), `contrast` and `saturation` as offsets from 0, `temperature` (-1 cool to 1 warm), `lut` a colour look from a `.cube` file of the project made for Rec.709 or sRGB, and `lutAmount` how much of it (1); `grade` with wheels, rolls and single colours (type `Grade`, editing.md section 6), `halation` the red bleed of film round highlights (0 to about 0.5), `letterbox` black bars that leave a picture this many times as wide as high (2.39).

## 2. Structure

```tsx
<Scene id="intro" duration={6} transition={{ type: 'wipe', duration: 0.6 }} effects={{ grain: 0.04 }} camera={{ scale: tween(1, 1.04, { duration: 6, ease: 'linear' }) }}>
  <Backdrop type="gradient" />
  <Layer className="page"> <Motion id="title" enter="rise" at={0.4}>Hello</Motion> </Layer>
  <Sfx sound="boom" at="title.land" />
</Scene>
```

- `Scene`: `id` (unique, becomes cues `<id>.start` and `<id>.end`), `duration` seconds above 0, `transition` (a name, or `{ type, duration, direction, ease }`, default duration 0.6; the names are in timing-and-cues.md section 5), `effects`, `camera` (`{ x, y, scale, rotate }`, each a number or animation; moves every layer of the scene). The transition belongs to the scene it leads into and is ignored on the first scene. While it runs, the outgoing scene keeps playing past its end, so leave its final state stable.
- `Layer`: a full-frame HTML surface. Props `className`, `style`, and for 3D screens `texture`, `id`, `size={[w, h]}`. Layers stack in source order. Every visible thing is inside a Layer.
- `Motion`: one element that moves as a single photograph. Props below. Accepts `as` (tag, default `div`), `className`, `style`, `children`, `elementRef`.
- `Stagger`: `at` and `step`; every Motion inside takes the next slot in document order (offset = index x step, default step is the theme's `motion.stagger`).
- `Captions`: speech as text, in step with a recording. Goes directly in a `Scene`, above the layers it should cover (it is a Layer of its own).

```tsx
import talk from './talk.srt';                       // .srt and .vtt files import as text; or a speech tool's JSON
<Voice src="audio/talk.wav" at={0.5} />
<Captions source={talk} at={0.5} mode="word" maxWords={6} />
```

  `source` (SubRip, WebVTT with or without word times, or JSON: a list of words or lines, or an object with `segments`, `words` or `captions`; times in seconds, or milliseconds when named `startMs`), `at` (when the recording starts), `clock="video"` (`at` counts from the start of the video: put the same element in every scene and each shows its own part), `mode` `line | word | karaoke | build` (line; the word being said marked, everything said so far marked, or words added as they are said), `maxWords` and `maxCharacters` (break long lines, evenly), `position` `top | middle | bottom`, `enter`, `color` and `activeStyle` (the marked words), `className`, `style` (a line's font, size and box), `id`. `parseCaptions(source)` and `splitCaptions(captions, { words, characters, pause })` give the same data for a design of your own. KineLume does not transcribe: bring the file from a speech tool.
- `Words`: kinetic type. `text`, plus `at`, `step`, `enter` (default `rise`), `className`, `style`, `wordClassName` and any Motion prop. Each word is its own Motion. Style the container with `display: block` and a width to control wrapping.

Motion props:

| Prop | Meaning (default) |
|---|---|
| `id` | name for cues; unique in the video. Creates cues `<id>.enter` and `<id>.land` |
| `enter` / `exit` | preset (none): `none fade rise drop left right scale pop blur reveal tilt` |
| `at` | seconds from scene start, or a cue string (0) |
| `offset` | extra seconds added to `at` (0) |
| `clock` | `video`: `at` and `until` count from the start of the video, and the element is left out of scenes it does not touch (`scene`) |
| `duration` | enter length (theme `motion.duration`) |
| `until` | seconds from scene start when it disappears (scene end if it has an `exit`, otherwise never) |
| `exitDuration` | exit length (the smaller of 0.45 and 0.6 x duration) |
| `distance` | pixels moved by rise/drop/left/right/tilt (theme `motion.distance`) |
| `animate` | extra tracks (below), times relative to the element's start |
| `blend` | `normal screen add multiply` (normal) |
| `depth` | parallax: 0 is the focal plane, positive moves more with the scene camera (0) |

Presets: `fade` opacity; `rise` and `drop` slide from below or above; `left` and `right` slide in from that side; `scale` 0.86 to 1; `pop` 0.6 to 1 with a spring; `blur` blurs in (28 px) while settling from 1.06; `reveal` wipes in left to right; `tilt` swings up from a 55 degree tilt. Exits are the same moves in reverse.

Tracks for `animate`: `x y z scale scaleX scaleY rotate rotateX rotateY opacity blur glow reveal` (pixels, degrees, 0 to 1). Each is a number or an animation (section 5). Prefer `enter`/`exit` for ordinary entrances and `animate` for continuous drift, a bar growing, a dot travelling.

## 3. Elements that change their pixels

These are drawn again whenever their pixels change (slower than `Motion`; see routes-and-performance.md). Use the cheapest route that does the job.

- `Live`: children is a function `({ time, frame, progress }) => JSX`, where `time` is seconds from the scene start. For typing, counters, charts that grow, anything that is a function of time. Accepts every Motion prop.
- `Gsap`: `build={(root) => timeline}` returns a paused-or-pausable GSAP timeline built on the element (`import { gsap } from 'gsap'`); `timelineAt` is when it starts (seconds). KineLume seeks it per frame. GSAP is free but not open source.
- `HtmlClip`: `src="clips/x.html"` plays a plain HTML file in a frame (default: fills the scene; size it with `style`). The page registers `window.__timelines.name = pausedGsapTimeline`, or `window.kinelume = { seek(t) {} }`, or just uses CSS animations (seeked automatically). `.clip[data-start][data-duration]` elements are shown only in their window. Keep the page background transparent. `timelineAt` offsets time. Load GSAP from `/npm/gsap/dist/gsap.min.js`.
- `Video`: `src="footage/a.mp4"`, `from` (seconds into the file), `loop`, `timelineAt`, `fit` (`cover | contain | fill`). Seeked to the exact time of every frame. Size it with `style`. Silent unless `sound` is given (`true`, or a gain such as 0.6): then the file's own sound plays in step, until the scene or the element's `until` is over. It takes whatever FFmpeg reads: H.264, VP9 and AV1 play as they are; ProRes, HEVC, camera files, AVI, MKV, GIF and animated PNG are converted once and kept in the cache, transparency included, HDR brought to normal colours. `src="smoke/%04d.png"` with `fps` plays numbered pictures. `chromaKey` takes a green or blue screen out (`true` reads its colour from the corners; or `"#00b140"`, or `{ color, similarity, blend }`, the type `KeySpec`). `blend="screen"` lays fire, smoke or light filmed on black over what is below; `multiply` and `add` work too.
  `speed` runs it slowly, fast, backwards, or along a ramp, its sound with it; `grade` colours this clip alone; `fx`, `bus`, `volume`, `fadeIn` and `fadeOut` are for its sound (editing.md).
- `Sequence`: `edit` (an edit, usually an imported JSON file), `parts` (your components for its graphics tracks), `effects`: a cut made with `kinelume edit` or in the preview, as scenes (editing.md).
- `Lottie`: an After Effects animation. `import lottie from 'lottie-web'; import data from './logo.json'`, then `<Lottie player={lottie} data={data} />` (or `src`), with `from`, `speed`, `timelineAt`, and `style` for its size. The project installs `lottie-web` itself.

## 4. Backgrounds

- `Backdrop`: `type` `gradient | aurora | grid | spotlight` (aurora), `colors` (array; default bg, accent, accent2), `speed` (1), `intensity` (1). For a flat colour pass the same colour three times: `colors={[bg, bg, bg]}`.
- `Particles`: `type` `dust | bokeh | confetti | sparks` (dust), `count` (160), `seed` (1), `colors`, `size` (1), `speed` (1), `at` (0, seconds). Decorative; most directions are better without them.

## 5. Values and easing

- A value is a number, `tween(from, to, { at, duration, ease })` (`at` 0, `duration` 1, `ease` inOutCubic), `keys([t, v, ease?], ...)` (time in seconds from the element's start, easing used to reach that key), `curve([t, v], ...)` (a smooth path through every point that does not stop at them: camera moves), or `spin(degreesPerSecond, from = 0)`.
- Eases: `linear hold inSine outSine inOutSine inQuad outQuad inOutQuad inCubic outCubic inOutCubic inQuart outQuart inOutQuart inExpo outExpo inOutExpo inCirc outCirc inOutCirc inBack outBack inOutBack outElastic outBounce spring`, or the four numbers of a CSS `cubic-bezier()`: `ease: [0.2, 0, 0, 1]`. `hold` stays and then jumps.
- In a `Live` function, `ease('outExpo', share)` gives an easing by itself (it stays at its ends below 0 and above 1), and `evaluate(value, time, 0)` reads any of the values above at a time.
- A value that cannot be evaluated (not a number, keys out of order, an unknown ease) is an `invalid-value` finding that names the element and the property.
- 3D positions, rotations (degrees) and scale accept values per component: `position={[2, keys([0, -1], [1, 0.5, 'outExpo']), 0]}`.

## 6. Sound

See sound.md for what each sound is and when to use it. All of them take `fx`, `bus`, `duck`, and for files `speed` and `keepPitch` (editing.md sections 5 and 7).

- `Bus`: `name`, `gain`, `fx`, `duck`, `volume`: one fader and one chain of effects for the sounds that name it with `bus`.

- `Music`: `score` (written with `kinelume/score`: what a finished film should have), or `src` (your own file), or a `style` (`ambient | drive | cinematic | minimal | acoustic | lofi | orchestral | electronic`) with `arc` and `seed`; `at` (0), `gain` (0.5). Outside any Scene it plays for the whole video; inside a Scene it ends with that scene.
- `Sfx`: `sound` (54 of them, sound.md section 5) or `src`, `seed` (which take), `at` (seconds, or a cue), `gain` (1).
- `Voice`: `src` (a recorded file), `at`, `gain` (1). Lowers the music while it plays. KineLume has no text-to-speech.
- All three take `duration`, `fadeIn`, `fadeOut`, `pitch` (semitones), `pan` (-1 to 1) and `volume` (`[[seconds, level], ...]`); with `src` also `from` (seconds into the file) and `loop` (until the duration, the scene or the video is over).
- `at` inside a Scene is seconds from that scene's start; outside a Scene it is seconds from the start of the video. Cues work in both.

## 7. 3D

See three-d.md. The shape of it:

```tsx
<Scene3D camera={camera.orbit({ radius: 12, height: 1, azimuth: tween(-20, 20, { duration: 6 }), fov: 30, aperture: 0.05, target: [0, 0, 0] })} samples={8} ground={-1.75} lighting="soft">
  <Mesh geo={shape.sphere(1)} material={material.matte('#e5380c')} position={[0, 0, 0]} rotation={[0, 0, 0]} scale={1} />
  <Group position={[0, 0, 0]}> ...more objects... </Group>
  <Text3D text="Hi" size={1} depth={0.25} material={material.metal('#fff')} />
  <Instances geo={shape.box(0.1, 0.1, 0.1)} material={material.matte('#000')} count={48} layout="ring" spacing={2} wave={0.2} />
  <Gltf src="models/thing.fbx" fit={2} animation="Take 001" />
  <Model src="models/clock.ts" props={{ teeth: 48 }} parts={{ wheel: { rotation: [0, 0, spin(30)] } }} />
  <World src="worlds/engine.ts" props={{ speed: 2 }} />
</Scene3D>
```

`shape.box(...)`, `shape.sphere(...)` and the rest return a `Shape`, the class that carries `union`, `subtract`, `intersect`, `translate`, `rotate` and `scale`; you do not construct one yourself.

`Scene3D` props: `camera`, `lighting` (`studio | soft | neon | none`), `ground` (height of an invisible floor that catches shadows), `environment` (a `.hdr`, `.exr` or picture that lights the scene; or `{ src, intensity, rotate, show }`), `samples` (pictures averaged per frame for depth of field, soft shadows and, from 8 on, smooth edges everywhere; default 1), `look` (below), `at` (seconds), `id`. Only the seven object components above may be its children (fragments are fine); anything else is reported as `scene3d` and ignored.

`look` is how the 3D camera turns light into a picture: `{ tonemap: 'neutral' | 'agx' | 'aces', exposure, glow, flare, streak, ao, aoRadius, ink, inkWidth, inkColor, inkReach, paint, wash, paper }`. `neutral` (default) keeps colours as authored; `agx` and `aces` roll highlights off like film. `exposure` is in stops. `glow` (0 to about 0.2) scatters light from things brighter than white, `flare` and `streak` (0 to 1) add lens ghosts and horizontal streaks, `ao` (0 to 1) darkens where surfaces meet within `aoRadius` units. `ink` (0 to 1) draws a pen line round solid things and along their edges, `paint` (0 to 1) lays the picture down in brush strokes, and `wash` (0 to 1) is how much of the painting is there yet: at 0 only the drawing on `paper` (three-d.md section 13). `exposure`, `glow`, `flare`, `streak`, `ink`, `paint` and `wash` can be animated.

`Model` puts a Kiln model in the scene: `src` is a project file that default-exports `defineModel((props) => model({ ... }))` from `'kinelume/kiln'`. `parts` moves its parts by name (`'door/handle'` for one inside another) on top of where the model puts them: `position`, `rotation`, `scale`, `pivot` (the point it turns about), `glow`, `visible`. `materials` replaces finishes by name, `material.screen(...)` included. See three-d.md section 11.

`World` draws a scene written directly in three.js: `src` is a project file that default-exports `defineWorld(...)` from `'kinelume/world'`, `props` is plain JSON. Use it when the components above are not enough: custom shaders, particles, light beams, water, anything three.js can do. See three-d.md section 10; models for worlds come from Kiln (`kinelume/kiln`, section 11).

## 8. Command line

Run through the command that `scripts/doctor.mjs` prints (called `kinelume` here).

| Command | Does |
|---|---|
| `kinelume init <folder>` | Starts a project in an empty folder from the starter template, with `package.json`, `tsconfig.json` (editor types), `kinelume-env.d.ts` and `.gitignore` |
| `kinelume check <video.tsx> [--json]` | Finds defects. Exit code 1 if there are errors. Each finding has `level code scene element time message fix` |
| `kinelume still <video.tsx> --at <seconds or cue> [-o still.png]` | One frame: PNG, JPEG or WebP, by the ending of `-o` |
| `kinelume sheet <video.tsx> [--count 12] [--from <s or cue>] [--to <s or cue>] [-o sheet.png]` | Contact sheet of evenly spaced frames (1 to 200), each labelled with its time and scene. With `--from` and `--to` it shows how one movement runs |
| `kinelume model <model.ts> [-o model.png, .glb, .stl, .3mf, .obj or .ply] [--trust] [--props ...] [--json]` | One Kiln model by itself: a picture from six sides, its parts with sizes and triangle counts, and its defects; or the model as a file for other programs (`.stl` and `.3mf` for printers). `--trust` builds it in Node instead of the browser: several times quicker, for files you wrote yourself, no picture |
| `kinelume info <video.tsx> [--json]` | Size, scenes, layers, live planes, every cue, the GPU and the encoder in use |
| `kinelume render <video.tsx> [-o out.mp4]` | Renders. Default output is `out/video.mp4` beside the project file; a path given with `-o` is relative to the current folder |
| `kinelume preview <video.tsx> [--port 0] [--props ...]` | Plays the video with its sound in the browser (random local port, Ctrl+C stops it). Follows edits, shows errors and findings where they happen, lists cues, edits props. Space plays, arrows step a frame (Shift: a second), `[` and `]` go to scenes, L repeats one |
| `kinelume add <video.tsx> <file...> [--json]` | Copies files from anywhere into the project and prints what each is and the line that uses it: sounds (length, loudness, tempo, first beat), footage, pictures (TIFF, HEIC, PSD become PNG), a folder of numbered pictures, 3D models with the files they need, fonts, `.cube` looks, `.hdr`/`.exr` panoramas, Lottie JSON, captions. Never overwrites; refuses web addresses |
| `kinelume edit <cut.json> [operation ...] [--ripple] [--overwrite] [--alone] [--start --end --length --to --track] [--drop] [--below --longer --pad] [--threshold] [--fps] [--json]` | Cuts footage and sound as data: split, trim, ripple, roll, slip, slide, speed, silences, words, beats, sync, undo, OTIO and EDL. All of it: editing.md; `kinelume edit --help` |
| `kinelume clean <video.tsx>` | Deletes the project's `.kinelume` cache (the history of its edits stays) |
| `kinelume mcp ` | A local MCP server on stdin/stdout. Tools: `kinelume_info`, `kinelume_check`, `kinelume_still` (returns the PNG), `kinelume_sheet` (several labelled frames in one PNG), `kinelume_model` (a Kiln model from six sides, with its defects), `kinelume_edit` (every operation of `kinelume edit`), `kinelume_render` (every format and quality setting, props, refuses on check errors unless `force`), `kinelume_validate_props`. Register it with an agent as the command `node <KineLume>/bin/kinelume.mjs mcp` |

Any command: the target may be a folder that holds `video.tsx`; `--gl auto|hardware|software` (`software` draws WebGL on the CPU with SwiftShader, for machines without a GPU; slow); `--timings` (print how long each phase took, to stderr); `--json` (machine-readable output, also on failure). Exit codes: 0 done, 1 the video has errors or the render failed, 2 the command line is wrong.

`render` options: `--draft` (half-size, much faster, for looking), `--size 720p|1080p|1440p|4k|8k` (drawn at that size, whatever size the video was designed in), `--scale N` (the same as a factor, 0.1 to 8: 2 renders a 1080p video in 4K), `--motion-blur N` (1 to 32 sub-frames per frame, default 1; 4 gives filmic motion), `--no-cache`, `--no-check` (skip the checks that otherwise run first and stop on errors), `--force` (render despite errors), `--encoder auto|webcodecs|ffmpeg`, `--workers N` (browsers that draw live elements side by side, 1 to 8, default 2), `--format mp4|mov|webm|mkv|gif|png`, `--codec h264|h265|vp9|av1|prores`, `--transparent`, `--crf N`, `--bitrate 8M` (see delivery.md section 2).

`--props name=value` works with every command, as often as needed; it also takes a JSON file or JSON (which Windows PowerShell strips of its quotes: use a file or `name=value` there). `render --batch rows.json` renders one video per row (a JSON array of objects, or JSON Lines), each row merged over `--props` and the defaults. `-o` is a template: `{index}` is the row number (1-based, zero-padded), `{name}` or `{user.name}` a prop's value made safe as a file name; the default is `out/video-{index}.mp4`. Every row is validated before any is rendered; names that collide or a missing field are refused. Rows share one session and its caches, so a scene that does not depend on the props renders once for the whole batch. With `--json` the result is `{ ok, rows: [{ index, out, ok, seconds, error, findings }] }`; exit code 1 when any row failed.

From Node: `import { renderVideo, renderStill, checkVideo, validateProps, viewModel, startPreview, Session } from 'kinelume/node'`. `renderVideo(entry, out, { props, format, codec, transparent, crf, bitrate, signal, onProgress })` checks, renders and closes; `session.reload(props)` reuses one open session for many props; `signal` (an `AbortController`'s) cancels a render and leaves no partial files. `still` and `render` accept `--draft`, `--size` and `--scale`; `still` also honours `--motion-blur`.

## 9. Limits that matter

| Thing | Limit |
|---|---|
| Frame rate / size | 1 to 240 fps, whole or a broadcast rate; 16 to 8192 px per side, after `--scale` too |
| One element's photograph | up to 8192 px a side and 24 million pixels; taken at the largest size it reaches on screen, camera zoom included |
| Elements outside the frame | photographed up to about 256 px beyond each edge |
| `Instances` count | 1 to 50 000 |
| `Scene3D` samples | 1 to 64 |
| Findings reported | the first 500 |
| Live element speed | drawn in the canvas: about 70 to 90 frames a second for a full-frame layer; photographed (older Chrome, or a layout that uses `vw`/`vh`): about 15 to 20 |
| Browser access | only the local server; any other address is blocked and reported as `network` |
