# Findings: what `check` reports and how to fix it

`kinelume check video.tsx --json` prints a list; each item has `level` (`error`, `warning`), `code`, `scene`, `element`, `time`, `message` and usually `fix`. Errors stop `render` (unless `--force`). Warnings do not, but each one is either fixed or deliberately kept (say why in your report). `check` also renders a frame in the middle of every text's readable window and measures it, so run it after every layout change.

Contents: Structure · Assets and network · Timing and cues · Text and layout · 3D · Sound · Environment

## Structure

| Code | Level | Cause | Fix |
|---|---|---|---|
| `no-scenes` | error | the video renders no `Scene` | return one or more `<Scene>` from `render` |
| `outside-layer` | error | an element sits directly in a Scene, or a Motion is not inside a Layer | wrap it in `<Layer>` |
| `static-above-motion` | warning | static content overlaps an earlier moving element and would draw under it | wrap it in `Motion`, or put it in a later `Layer` |
| `cross-plane-css` | warning | `backdrop-filter` or `mix-blend-mode` only sees its own element | use the `blend` prop, or put both sides in one `Live` or `HtmlClip` |
| `duplicate-id` | warning, for scenes an error | two Motions share an `id`, so cues overwrite each other; or two Scenes do, and one would show the pictures of the other; or two different SVG gradients, filters, clips, masks, patterns or markers do, and the first is used for both | give each its own `id` (`useId()` for a component) |
| `never-visible` | warning | an element starts after its scene has ended | lower its `at`, or lengthen the scene |
| `build` | error | the project does not compile: a syntax error, a missing import or an unknown file type (`element` is `file:line:column`) | fix the line named; the fix field quotes it |
| `import-outside-project` | error | project code imports a file outside the project folder (or a dotfile inside it), which could put any file on the machine into the video | copy the file into the project, install it as a package, or list its folder in `KINELUME_ALLOW_PATHS` (separated like `PATH`) |
| `invalid-props` | error | the props (defaults merged with `--props` or a batch row) were rejected by the video's `schema`, or `calculate` gave an impossible size or frame rate; `element` is the path inside the props, such as `rows.2.name` | change the value named, or the defaults and schema in `defineVideo` |
| `script` | error | the project threw while loading (the message has the stack) | fix the exception; commonly a bad import path or a component used outside `defineVideo` |
| `nondeterministic` | warning | project code uses `setTimeout`, `setInterval` or `fetch`, which run in real time; in a world also `Math.random`, `Date.now` and other clocks | derive everything from the `time` given to `Live` or `update(t)`; in a world take random numbers from `ctx.random(seed)`; the network is blocked anyway |

## Assets and network

| Code | Level | Cause | Fix |
|---|---|---|---|
| `missing-asset` | error | an image, video, 3D model, panorama or colour look did not load, or footage could not be converted (the message has the reason) | check the path; bring files in with `kinelume add`; project files are `/project/<path>` (`asset('x.png')`); put the file in the project folder |
| `network` | error | the page asked for another address (including a WebSocket or EventSource, which the content policy refuses); nothing is fetched during a render | copy the file into the project folder (fonts, images, scripts) and reference it locally |

## Timing and cues

| Code | Level | Cause | Fix |
|---|---|---|---|
| `unknown-cue` | error | a cue names an element that does not exist, depends on itself, or is malformed | use a number, or `<id>.land`, `<scene>.start`, `beat.N`; check the `id` spelling with `kinelume info video.tsx` (it lists every cue) |
| `invalid-value` | error | a bad number or name: a duration of 0 or less, an unknown transition, preset, easing, backdrop or particle type, a tempo that is not positive, a colour that CSS does not know, a scene without an `id` or longer than 12 hours, a non-number `at`, an animation with keys that are not `[time, value]` or not in order | use the value the message names; the engine uses a safe default in the meantime |
| `reading-time` | warning | text is fully visible for less than 0.25 s a word (minimum 0.8 s); captions are left out, they go at the speed of speech | lengthen the scene, enter the text earlier, or cut words |
| `sound-after-end` | warning | a sound starts after the video ends | move it earlier or lengthen the video |

## Text and layout

| Code | Level | Cause | Fix |
|---|---|---|---|
| `text-clipped` | error | text does not fit its box (overflow hidden) | shorten, shrink the font, or enlarge the box |
| `text-offscreen` | error | text extends outside the frame | move it in or reduce the size |
| `safe-area` | warning | text is within 3.5% of an edge | give it at least 96 px margins |
| `text-small` | warning | text is under 22 px at 1080p | enlarge (scales with the video size) |
| `text-overlap` | warning | two pieces of text overlap while both are readable | move one, or stagger their times |
| `contrast` | error below 2:1, otherwise warning | text against what is behind it (its own fill counts) is under 4.5:1 (3:1 for text 36 px or larger), or part of the background behind it is much worse than average | change the colour, darken or lighten what is behind it, or move the text; see design.md section 7 |
| `blank-frame` | warning | a scene's frame is almost a single flat colour | the scene may be empty: check the layers and timing |

## 3D

| Code | Level | Cause | Fix |
|---|---|---|---|
| `scene3d` | warning | a `Scene3D` has a child that is not a Mesh, Group, Text3D, Instances, Model, Gltf or World, or an `Instances` count outside 1 to 50 000 | remove or replace it |
| `world` | error | a `World` or `Model` file failed while it was being built: no default export, a file it loads is missing, a part or finish that is not there (the message lists those that are), or an exception. Reported when its scene is first drawn | read the message; check the file and the paths given to `ctx.gltf`, `ctx.texture` and `ctx.json` |
| `model-defect` | warning, error when a part is not drawn at all | a part of a Kiln model has points that are not numbers, no triangles, gaps, faces turned inside out, or edges where more than two faces meet; `element` names the file and the part | do what the fix says; look at it with `kinelume model <file>` |
| `model` | error | a shape could not be built (empty result, bad boolean, a font without the letters), or `kinelume model` could not build the file | check sizes and boolean order; a flat `plane` cannot be used in a boolean; give `Text3D` a `font` that has the letters |
| `heavy-model` | warning | a mesh or a model has more than 300 000 triangles; the message names the largest part | fewer segments, less `detail`, or `.simplify(tolerance)` |
| `gpu` | error | a shader failed to compile or the graphics context was lost | close other graphics-heavy programs and render again; if it persists, report the message |

## Sound

| Code | Level | Cause | Fix |
|---|---|---|---|
| `audio-peak` | warning | one moment (`time`) stands out so far that the whole video has to stay quieter than -14 LUFS | lower what plays there, or raise the rest |
| `audio-silent` | warning | the soundtrack is almost silent | raise gains |
| `audio` | error | a sound file could not be read, or the mix failed | check the `src` path and that FFmpeg can read the file |

## Environment

With `--json`, a command that fails still prints JSON. For `check` that is the usual list of findings; other commands print `{ "ok": false, "error", "findings" }`. Two codes appear only there:

| Code | Level | Cause | Fix |
|---|---|---|---|
| `usage` | error | the command line is wrong: an unknown command or option, a bad value, a missing file (exit code 2) | run `kinelume --help` |
| `failed` | error | something outside the video failed: Chrome, FFmpeg, the disk (exit code 1) | read the message; run `node scripts/doctor.mjs --smoke` |

"No such file", "Chrome not found" and "FFmpeg" problems are also reported by `node scripts/doctor.mjs --smoke`, with the fix.
