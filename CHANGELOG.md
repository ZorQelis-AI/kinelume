# Changelog

KineLume follows semantic versioning. Before 1.0, a minor version (0.x) may contain breaking changes; each is listed with how to migrate.

## 0.5.0

True 4K, a cutting room, and a modeler that needs no other 3D program beside it.

### 4K

- **Every pixel is drawn.** `--size 4k` (also `720p`, `1080p`, `1440p`, `8k`) draws text, photographs, footage and every sample of 3D at the size of the output. Nothing is enlarged anywhere: stripes one pixel wide come out of every kind of layer as stripes one pixel wide, and a test holds that.
- **Clean where it is hard, quick where it is easy.** A frame of 3D is the mean of many samples. They are spread better (a Sobol sequence over pixel, lens, shutter and lamps), and each small tile of the picture gets as many as it needs: it stops when two halves of its samples agree, and gets up to twice the usual number where they do not (blur, glitter, thin bright edges). Against frames with 256 samples the finished picture is within 46 to 51 dB; a 1080p frame enlarged reaches 43 to 47.
- **Materials show more at 4K, not the same larger**: every `finish.surface` has marks as fine as a pixel (`fine`). Grain is as fine as the output, and gentler in 4K, where a video encoder would spend its bits on it.
- **The browser's encoder works at constant quality** instead of towards a bitrate, so the first seconds of a scene are as good as the rest. FFmpeg's encoders get a finer setting above 1440p.
- **Ready sooner.** Elements that do not touch each other are photographed together, without the other scenes in the way: 144 photographs of one scene take 2 s instead of 16. What is checked before a render of a 145-second film in 4K takes 19 s instead of 84.
- **Lighter encoding**: x264 keeps 1.7 GB in memory for 4K instead of 3.7, for the same file.
- A still at the very moment a transition between two 3D scenes ends could fail when the video had motion blur.
- **The card's memory is counted**, not guessed. Buffers and shadow maps are lent from scene to scene, pictures are let go once they are on the card, and textures are no finer than the output can show. 0.4 forgot `--scale` in its estimate and gave up in films with many 3D scenes.
- **A render goes on when the graphics card gives up.** A lost context, a crashed page or a step that never ends used to stop a render for good; a fresh browser now continues with the frame that failed.
- **`verify.mjs` knows an enlarged file.** 4K without any detail finer than 1080p is reported as `enlarged`.
- **No more small steps** along bumps and fine lines of 3D surfaces, at any size: they were left by the blocks of two by two pixels a graphics card works in, and now lie differently in every sample.

### Editing (new)

- **`kinelume edit`**, **`<Sequence>`** and `kinelume/edit`: a cut as a JSON file, with split, trim, ripple, roll, slip, slide, insert, overwrite, speed, crossfades, linked sound, markers, and undo that lasts. Tools that listen and look: `silence`, `words`, `shots`, `beats`, `sync`. OpenTimelineIO and EDL in both directions. Agents have `kinelume_edit`.
- **The preview is a cutting table** when a video is made from an edit: drag, trim, roll, slip, split, ripple, zoom, waveforms, colour and levels for the chosen clip.
- **Speed** for footage and sound: slow, fast, still, backwards, and ramps; speech keeps its pitch.
- **Colour**: `grade` with lift, gamma, gain, shadows, highlights, white balance, vibrance and single colours, for a scene or one element; `halation`, `letterbox`.
- **Sound**: `fx` chains (`voice`, `narrator`, `telephone`, `hall`, ... or your own of 15 effects), `<Bus>`, `duck` for any sound, and `carve`, which lowers music only where the words are.

### Kiln

- **Real materials**: `finish.surface('oak')` and 33 more, worked out in space: no pictures, no seams, no texture coordinates. Edges wear, and snow, ash or moss lies on what faces up.
- **`cage`**: pull, inset, bridge and cut faces, then smooth them (Catmull-Clark, with creases). **`.bevel`** rounds every edge of whatever booleans left.
- **`rig`, `skin`, `hold`, `reach`, `stride`**: skeletons, bodies that stretch over them, limbs that arrive where they should, feet that do not slide. `morphs` for other shapes of a part. `<Model parts>` moves bones by name, lets a hand `reach` a place, and blends `morphs`.
- **Work on models from elsewhere**: `form.from(await ctx.model('chair.glb'))` is a form like any other, to cut, bend and break. Exported `.glb` files carry skeletons, skins and morphs.
- **Files for other programs and printers**: `kinelume model x.ts -o x.stl` (`.3mf`, `.obj`, `.ply`, `.glb`), and `toFile`, `toSTL`, `to3MF`, `toOBJ`, `toPLY` in code.
- **Screw threads**: `form.thread`, for bolts, nuts, jars and lamp sockets.
- **Without a browser**: `kinelume model x.ts --trust` builds a model file of your own in Node in about a third of a second. A plain Node program can `import 'kinelume/kiln'` (also `/edit` and `/score`).
- **Booleans four to eight times as fast** when many follow each other: solids stay in the kernel between operations, and cuts in a row are made at once. Bevels can choose their edges (`only: 'top'`).
- `.shatter`, `.sculpt`, `sdf.of(form)`; `path` for lines through space; `scatter`, `ring`, `rows` for places. Finishes take `sheen`, `iridescence`, `thick`.

- **A tube can follow a curve**: `form.tube(path.through([...]), radius)`, and a list of radii is spread along it, for branches, horns and cables.

### Worlds

- `fire` and `smoke` that have an inside, `tumble` for things that fall and break, `cloth`; `near` and `far` for the camera of a landscape.
- Four sounds: `shatter`, `ignite`, `rubble`, `flap`.
- **A missing value in a world's props is named.** A camera made from `undefined` used to see nothing, and the picture was empty without a word.
- **The preview keeps up with quick changes.** Edits that come while a frame is drawn share one new start instead of waiting in line for one each, and the folders of ended browsers are cleared one file at a time, so that other file work does not stand behind a thousand deletions.

### Also

- **Installed with pnpm**, models that need the kernel of Kiln could not be built: packages there are links into a store, which KineLume's own server took for a way out of the folder.
- The agent skill could not be installed from an installed KineLume.
- With the project on another drive than KineLume (Windows), `check` warned about KineLume's own files.
- A browser that is slow to end on a busy computer no longer leaves Windows' complaints in the output.
- The mixer no longer squashes loud moments before it sets the loudness: a mix that would not fit is turned down as a whole. `audio-peak` now says when, and only if it matters.
- Soft shapes (`sdf...mesh()`) with a lot of detail are made up to 2.5 times as fast, point for point the same.
- Two renders of one project at the same moment could fail on Windows when both had made the same cache file.
- `clean` keeps the history of edits.
- **One result on every computer, also for dates and numbers.** Pages run in UTC and American English unless a video names something else (`toLocaleString('hi-IN')`), and `crypto.randomUUID()`, `Date()` and `Intl.DateTimeFormat` follow the render clock.
- **Colours are what CSS understands**, also in themes, backdrops, particles and on 3D materials: `oklch()`, names, `var(--kl-accent)`.
- **`--props name=value`** and `kinelume edit ... set clip gain=0.5`, beside JSON and JSON files: Windows PowerShell takes the quotes out of JSON. Files may be UTF-16, as PowerShell writes them.
- **`still -o x.jpg` and `.webp`** write what they say.
- **The cache has a limit** (20 GB for a project, `KINELUME_CACHE_GB`): what was not used for longest goes first.
- **Mistakes are named where they are made.** Two scenes with one name (one of them used to stay black), scenes measured in milliseconds, transitions longer than their scene, unknown effects, wrong colours, counts and settings in Kiln, music and sound effects; FFmpeg's complaints in one line; an endless loop after a minute. Kiln no longer freezes on a count that is a slip of the pen.
- **A drawing shown again keeps its gradients, filters, clips, masks, patterns and markers.** In a second scene, layer or moving element they were missing without a word. Two different ones with one name are a finding.
- **Commands end when their work is done**: a closing browser could hold them up for up to five seconds. A syntax error is said after the first look, not the second.
- Scenes with a thousand and more moving elements (long captions) could not be loaded from the cache.
- Footage that is slow to arrive stops a render instead of leaving a wrong picture in it. Interlaced H.264 is deinterlaced.
- Two models with files of the same name (`scene.gltf` with its `scene.bin`) no longer overwrite each other in `kinelume add`, and names in any script are kept.
- Splitting an edit at 23.976 frames a second could leave a clip of no length; a crossfade longer than its clips is refused.
- **Tighter walls**: a page can reach nothing but its own run's server, not even other programs of the same computer; see [SECURITY.md](SECURITY.md).
- New film: [Twice Fired](films/twice-fired), 113 s. The bird in The Last Letter is a bird now, and its flowers no longer vanish edge-on.
- An error thrown while a video's files load is reported at once, not after two minutes of waiting.
- The preview runs its checks once nobody waits for a frame, so a change is seen sooner.

## 0.4.0

An audit of the whole engine and of Kiln: every defect below was reproduced on the earlier code first, fixed, and measured again.

### Sharper and truer pictures

- **Text at rest is what Chrome paints.** Settled text differed from Chrome's own rendering (35.6 dB, a slight softness); it is now identical to the pixel. Photographs are taken at whole-number scales and drawn with an area filter, so shrinking text stays crisp too; nested scaled text went from 31 to 48 dB, an 8× zoom from 33 to 36.8 dB.
- **Clipping moves with its element.** `overflow: hidden` inside a moving element was cut where the element had been laid out; rounded corners were not cut at all. Against Chrome: 11 to 24 dB before, 59 to 67 dB now. Up to three nested boxes are kept.
- **Footage shows the right frame.** `<Video>` was one frame late at most frame rates, and MP4 files with their index at the end (most phone and screen recordings) timed out on every frame. Every tested frame is now exact.
- CSS-animated content that belongs to a layer itself (not to a `Motion`) was frozen; it moves now. An `HtmlClip` in a second scene could show the first one's picture.
- A bevelled plate, gear or letter showed faint streaks across its flat face: normals now count a triangle for the whole flat face it belongs to.
- **HTML on a 3D screen keeps its own colours.** The tone curve made pages on devices duller (white came out light grey). `material.screen` now works the curve backwards; worlds have `page(ctx, layer, width, height)` for the same, and `shown(ctx, color)` for a background or a brand colour that has to match.
- `ctx.screen(layer)` gave worlds a picture that was upside down on ordinary geometry; it is the right way up.
- **Pictures are always there.** Images brought in by CSS (`background`, masks) and by SVG were not waited for, so a large one could be missing from a photograph; and a page that needed a moment longer to get ready (large images, fonts) could keep a video from opening.

### Faster

Measured on one machine (RTX 5060 Ti, i5-14400F, Windows 11), old and new in turn, a 52-second film as a draft:

| | 0.3 (with live drawing) | 0.4 |
|---|---|---|
| Empty cache | 23.4 s | 12.5 s |
| Nothing changed | 10.8 s | 1.5 s |
| One scene edited | 15.3 s | 5.7 s |

- **Nothing is made before it is needed.** Opening a video only lays it out. A still builds one scene; a render of an unchanged video builds none. Scenes are loaded one at a time and dropped when they are over, so memory depends on the largest scene, not on the length of the video.
- **A scene's cache belongs to the scene.** Making an earlier scene longer used to re-render everything after it. Scenes longer than 15 s are kept in pieces, so a stopped render resumes.
- The sound is mixed on a thread of its own while the pictures are drawn, and kept; so are the checks' verdicts, scene by scene, and the encoder's probe. Joining the finished file takes 0.13 s instead of 1.36 s.
- **A quicker start.** KineLume's own page loads while the project is bundled; imports are checked after bundling instead of one by one; photographs are drawn at once and saved on other threads; the program itself starts in 0.15 s instead of 0.34 s. A 10-second clip takes 3.8 s from command to file instead of 4.5 s.
- `ease` and `evaluate` are exported from `kinelume` too, for `Live` elements.
- Rendering from `node --input-type=module -e ...` works: the sound mixer's thread took over flags it cannot have.
- A closed browser's folder that Windows still holds is deleted as soon as it lets go, instead of being left for the next run.
- Rebuilding KineLume while it runs is safe: new files are moved in one by one instead of emptying `dist/` first.
- Closing no longer hangs under load: each browser has its own profile folder and is asked to quit (the old way could retry for minutes on Windows).

### Kiln

- **`<Model src="models/x.ts" parts={...} />`** puts a model straight into a `Scene3D`: no world needed. `parts` moves, turns, scales, lights and hides its parts by name; `materials` replaces finishes by name, live screens included.
- **`kinelume model models/x.ts`** shows a model from six sides, lists its parts and names its defects; `-o x.glb` exports it. Agents have `kinelume_model`. `check` reports `model-defect`.
- **Outlines are cut properly.** A hole in one of two plates, a hole across an edge and overlapping holes gave broken meshes (up to 512 open edges), and overlapping plates were counted twice. Now they are real cuts and unions; also `intersect`, `offset`, `frame`, `slot`, `center`, `fit`.
- **New ways to make shapes:** lettering from any font (`typeface`), SVG paths for logos (`outline.path`), `form.sweep` and `form.hull`, twisted and tapered plates, `sdf` shapes that melt into each other; and to change them: `bend`, `twist`, `taper`, `shell` (open on a side), `round`, `fillet`, `smooth`, `cut`, `simplify`, `slice`.
- `repeat` stores and draws a part once for many places. Finishes take pictures (`maps`, with `uv`), wear, and two sides. `inspect(model)` gives the report in code.
- `Text3D` takes a `font` file, `spacing` and a `bevel`. Letters a font does not have are an error instead of empty boxes.
- **A bevel may be wider than a detail.** Fine teeth, thin strokes and thin walls broke the mesh open (432 open edges on a small knob); they are taken away at the edge now, and the solid stays closed.
- **Limbs without seams.** `sdf.limb`, `blend` and `union` jumped where parts met inside one another, which left rings on creatures as soon as they were blended or roughened.
- `form.warp` also takes a returned point; a function that returned one used to change nothing, silently.
- `standardMaterial(finish)` returned one shared material, so changing it for one part changed every part of that finish. It returns a new one; parts still share by default.
- `cells` takes one number, `form.polygon` takes flat points, and points that are not numbers, or a part without forms, are named instead of failing deep inside.

### New

- **`<Captions>`** from SubRip, WebVTT or a speech tool's JSON: by line, word by word, karaoke or build-up, across scenes, in lines of even length. Each is a photograph, so minutes of them cost next to nothing.
- **Eight more transitions** (`slide blur whip dissolve glitch ripple blinds clock`), `direction` and `ease` for all, and **your own as GLSL** in the form published on gl-transitions.com.
- **Twelve more easings** and `[x1, y1, x2, y2]` for any cubic-bezier.
- **The preview is a real one**: plays in time with the sound, follows edits, shows errors and findings where they happen, with a timeline, cues and a props editor.
- `--scale 2` renders a 1080p video in 4K, text and 3D drawn at that size. `sheet` labels its frames and takes `--from` and `--to`.
- Broadcast frame rates (23.976, 29.97, 59.94 and so on) as exact fractions.
- `<Video sound>`; `from`, `duration`, `loop`, `fadeIn` and `fadeOut` for every sound file.
- Animations that cannot be evaluated (a value that is not a number, keys out of order, an unknown easing) are findings that name the element; they used to draw nonsense or stop the page.
- Agents: `kinelume_sheet` and `kinelume_model`. Node: `viewModel`, `startPreview`, `Session.refresh()`, `sheet()`, `image()`.

### Music written as code, and no two films alike

- **`kinelume/score`**: a score says who plays what and when, as plain data. 59 instruments worked out from how the real ones sound (plucked and bowed strings, piano, bars and bells, voices, brass, flutes, reeds, synthesisers, drums), recordings and sound effects as players, written lines (`'C4 E4:2 . [G4 B4]!'`) and rhythms (`'x..xo.X.'`), chords laid out by voice leading, sections with a tempo and metre of their own, echo, ducking, automation and one shared room. `times(score, track)` hands the picture the beats.
- **`Music style`** had one chord sequence and one arrangement for every video. It now writes a piece: harmony, groove, melody and players follow a `seed`, which by default belongs to the theme. Five new styles: `minimal`, `acoustic`, `lofi`, `orchestral`, `electronic`.
- **50 sound effects** instead of 12, among them places that last as long as a scene (`rain`, `sea`, `wind`, `fire`, `projector`, `night`). Every use is another take. `pitch`, `pan` and `volume` over time for every sound.
- Compressing the sound could push single peaks over full scale (by 4 dB in one film). The compressed sound is measured now and stays below -1 dB; AAC has 256 kbit/s.
- A new reverb, stable filters, and band-limited oscillators. Existing videos with generated sound will sound different.

### Drawn and painted

- **`look.ink`** draws a pen line round solid things and along their edges; it swells and thins, and blurs with the lens. **`look.paint`** lays a 3D scene down in brush strokes that follow its shapes. **`look.wash`** lets the painting arrive on the paper. All three can be animated, and a world can return them from `look(t)`.
- **`films/last-letter`**, a 55-second animated short made with them: a character who walks on listed footfalls, reaches, mends himself and sits down; meadows, trees and four seasons.
- Four sound effects: `step`, `creak`, `chirp` and `grass`.
- Two renders of one project at the same time could fail on Windows with "Permission denied": the second replaced a finished cache file with the same bytes while the first was opening it. It is left alone now.
- An SVG filter that makes its own picture (`feTurbulence`, `feFlood`, `feImage`) showed up in the photographs of elements in other scenes and layers.

### Files from anywhere

- **`kinelume add`** brings sounds, footage, pictures, 3D models with their textures, fonts, looks and captions into a project, and says what each is and how to use it: also the tempo and first beat of a song.
- **`Video`** plays whatever FFmpeg reads. ProRes, HEVC, camera files, AVI, MKV, GIF and numbered pictures are converted once, transparency included; HDR is brought to normal colours. `chromaKey` takes out a green screen, whose colour it finds by itself.
- **`Gltf`** and `Model` read FBX, OBJ, STL, PLY and USDZ as well, and glTF packed with Draco, meshopt or KTX2; `fit` sizes a model whatever its units, and `parts` and `materials` work on imported models too. PLY faces may have any number of corners.
- **`environment`** lights a scene by an HDR, EXR or ordinary panorama. **`effects.lut`** grades it with a `.cube` file. **`Lottie`** plays After Effects animations.
- Every `src` takes a path, `asset(...)` or an import. A file outside the project or on the internet is refused with what to do about it.
- Chrome that ends while it starts, as happens on a busy machine, is started again.

### Sound that keeps its shape

- **The drop stays a drop.** Soundtracks were matched to -14 LUFS with FFmpeg's `loudnorm`, which turned quiet passages up and loud ones down whenever a peak came close to the limit. Now one steady gain is applied and only peaks are held (by 6 dB at most). A film with loud effects over quiet music ends a little under -14 LUFS.

### Changed: how to migrate

- **Every scene renders once more**, and film grain looks different in detail: it is now counted from the start of its scene.
- **Problems inside a world are reported when its scene is first drawn** (by `check`, `still` or `render`), not by `Session.open`.
- In the Node API, `session.liveMode` and `session.encoder` are known after `await session.resolveLive()` and `await session.resolveEncoder()`.
- `outline.hole` and `outline.add` with crossing shapes, lettering and `sdf` need the geometry kernel: worlds and models have it; a Node script calls `await ready()` once (as for booleans before).
- Music longer than the video now fades out at the end instead of being cut.

## Also in 0.4.0: worlds, Kiln and live drawing

### 3D that looks like film

- **Worlds**: `<World src="worlds/x.ts" props={...} />` inside a `Scene3D` draws a scene written directly in three.js. The file default-exports `defineWorld(...)` from the new entry point `kinelume/world`, which also has building blocks: GPU particles (sparks, smoke, glow), volumetric light beams, worn metal, reflecting floors, studio lighting and noise for shaders. Worlds share KineLume's three.js, are kept inside the project like other code, and every file they load is part of the scene's cache key.
- **A real camera**: `samples` now cover the lens, the shutter, soft light and sub-pixel edges at once. Motion blur and depth of field average light before tone mapping, so a moving spark is a bright streak, and `--motion-blur` costs nothing extra once `samples` is higher.
- **`look`** on `Scene3D`: tone mapping (`neutral`, `agx`, `aces`), exposure, glow, flares, streaks and contact shading.
- `lighting="none"`, and `curve(...)` for smooth paths through points.
- Eight films made with all of this: four examples (`examples/`: showcase, and First Light, Descent and Astra made anew) and four for social media (`films/`).

### Kiln, the modeler

- **`kinelume/kiln`** models in TypeScript, built in the render page when a world loads: no other program, no export step, no model file. Outlines (circles, rounded rectangles, polygons, stars, involute gears that mesh, spoke windows) with holes and circular fillets become plates with rounded edges; profiles are turned; wires follow paths without twisting; terrain rises from a height function; surfaces are lofted, patched, roughened with noise and thickened; closed forms are joined, cut and intersected (manifold, loaded on demand). Parts carry finishes (metal, plastic, matte, enamel, glass, glow) and crease-aware, area-weighted normals; models name their parts for worlds to animate, become three.js objects, and write `.glb` files. Seeded noise and random numbers make every model the same on every machine.
- `shape` (for `<Mesh>`) gains `shape.gear`, `shape.tube`, plates with `holes` and `bevel` in `shape.extrude`, and `smooth` profiles in `shape.revolve`, built by Kiln. Meshes for `<Mesh>` are shaded with Kiln's normals (area-weighted; edges over 35° stay crisp).

### Faster

- **Live content is drawn, not photographed.** Elements whose pixels change every frame (`Live`, `Gsap`, `HtmlClip`, `Video`) were photographed through Chrome's screenshot pipeline, 15 to 20 a second whatever the number of tabs. The compositor now holds a copy of the stage page in a drawable frame and draws each live element straight into its texture with Chrome's HTML-in-canvas, at the photograph's scale. The live benchmark scene (10 s, 1080p, a full-frame live layer) went from 27.0 s to 9.2 to 9.7 s from command to file, its frames from 14 to 73 to 90 a second. Against photographs over 300 frames: mean SSIM 0.998, lowest 0.997, PSNR 43.4 dB. Where Chrome lacks the API, or a live layout depends on the window size (`vw`, `vh`, media queries; checked when the video opens), KineLume photographs as before. `KINELUME_LIVE=screenshot` or `canvas` chooses.
- **Exports through FFmpeg are about 13 times faster** (`--crf`, H.265, VP9, AV1, ProRes, transparent video). Every raw frame went to FFmpeg as an HTTP request, and Chrome's request interception (what keeps renders off the network) streamed each body through the debugging connection: 0.25 to 0.6 s for a 1080p frame. Frames now travel over a WebSocket to the session's own server, which interception does not touch and the content policy already keeps local; it takes only the session's token. Opaque 4:2:0 output (H.264, H.265, VP9, AV1) also gets I420 converted on the GPU, the conversion the browser's encoder already used, 3 MB a frame instead of 8. The next frame is drawn while the last one travels. A 4-second 1080p test clip: 75.8 s to 5.6 s of rendering. PSNR against the earlier RGBA path 44 dB (different chroma filter); the I420 path itself is repeatable bit for bit.
- `--timings` lists the checks before a render as `before render`; they used to be counted as `encoder probe`.
- `mirror(ctx, { scale: 0.5 })` draws a floor's reflection at half resolution. A blurred floor looks the same (a mirrored title: 44 dB once the floor's grain is averaged out) and the title scene renders a fifth faster. First Light now renders in 16 minutes instead of 19 on an RTX 5060 Ti, measured before this change.

### Fixed

- macOS: an installed package printed nothing for any command when its `src/` files looked newer than `dist/`; the launcher now runs `dist/` outside a checkout.
- Ubuntu's FFmpeg 8 left out the BT.709 primaries tag in x264, H.265 and AV1 files; frames are now tagged in the filter chain as well.
- The first frame after a hard cut was a blend of both scenes when rendering with `--motion-blur`.
- Film grain had a faint weave on flat areas; it now has no pattern.
- Changing a 3D model re-rendered every scene of the video; now only the scenes that use it.

### Changed pictures

Existing 3D scenes look the same apart from softer, truer depth of field and motion blur. Grain has the same strength but a different pattern. Every cached scene renders once more.

## 0.3.0

An engineering pass driven by the audit in `../kinelume-audit-and-roadmap.md`, with every claim checked against the code first. The full report, with evidence and what remains, is `../kinelume-0.3-engineering-report.md`.

### Security

- **Imports are kept inside the project.** Project code could import any JSON, text, CSS or image file on the machine (`import key from '../../somewhere/credentials.json'`) and draw it into the video. Imports must now resolve inside the project root, a `node_modules` folder, KineLume itself, or a folder in `KINELUME_ALLOW_PATHS`; dotfiles are refused. New finding: `import-outside-project`.
- **WebSocket and EventSource no longer escape the network block.** Request interception cannot see WebSockets: a project could open one to any local port and send data out. Every page now has a Content-Security-Policy (`connect-src 'self'`); WebRTC and DNS are off in the render browsers. Refusals are reported as `network` errors.
- Sound files and glTF models use the symlink-aware containment check; sound files must be media files and FFmpeg reads them with `-protocol_whitelist file`.
- `KINELUME_WORKERS` is clamped to 1 to 8; `KINELUME_BROWSER` pointing nowhere is an error instead of a silent fall-through.
- New `SECURITY.md` with the threat model.

### Output

- **Every format renders**: MP4, MOV, WebM, MKV, GIF and PNG sequences; codecs H.264, H.265, VP9, AV1, ProRes. Formats follow the `-o` extension or `--format`; `--codec` picks a codec. Impossible combinations are refused before anything starts.
- **Transparency**: `--transparent` for WebM (VP9 with alpha), MOV (ProRes 4444), PNG and GIF. Alpha is straight (not premultiplied), so fading edges keep their true colour.
- **Quality control**: `--crf` for FFmpeg's encoders, `--bitrate` for every encoder including the browser's.
- **Colour is now standard**: limited range, BT.709, on every path. The browser's hardware encoder used to write full-range `yuvj420p`, which some players show washed out or crushed; frames now reach it as I420 that the GPU has already converted. Measured fidelity against the canvas is unchanged (PSNR 39.4 dB vs 39.6 dB on the showcase), and so is the file size.
- FFmpeg-encoded scenes are stored as Matroska and may use B-frames, so `--encoder ffmpeg` files are smaller. The default x264 CRF is 18 (was 17).
- Renders report progress and can be cancelled (`AbortSignal` in the Node API); a cancelled or failed render removes its partial files, kills its FFmpeg processes and leaves an earlier output untouched.

### Templates and data

- **Props**: `defineVideo({ props, schema, calculate, render: (props) => ... })`. `schema` takes any Standard Schema (zod, valibot, arktype) or a function; `calculate` derives size, frame rate or theme (a vertical variant). `--props` on every command; `useVideo().props` in components. New finding: `invalid-props`, with the path inside the props.
- **Batch**: `render --batch rows.json` (or JSON Lines) with an output template (`-o "out/{index}-{name}.mp4"`). Every row is validated before any is rendered; rows share one session, so scenes that do not depend on the props render once for the whole batch.

### For agents and tools

- `kinelume mcp`: a local MCP server (stdio) with `kinelume_info`, `kinelume_check`, `kinelume_still` (returns the PNG), `kinelume_render` (every setting) and `kinelume_validate_props`.
- `kinelume/node`: `renderVideo`, `renderStill`, `checkVideo`, `validateProps`, `Session` (with `reload(props)`), output planning.
- With `--json`, failures are JSON too (`check` keeps its list shape). Usage errors exit with code 2 and a one-line message instead of a stack trace. A build error is a `build` finding with `file:line:column`.
- `--timings` prints how long each phase took.
- The target of any command may be a folder that holds `video.tsx`.

### Packaging and startup

- `npm`/`pnpm` installs work: KineLume found React, its fonts and other dependencies at hard-coded `kinelume/node_modules/...` paths, which do not exist when a package manager hoists dependencies; rendering failed with "Could not resolve react". Dependencies are now found the way Node finds them.
- `dist/` is built (`pnpm build`, and automatically when packing): the command line no longer compiles TypeScript at launch (about 30% faster to start), and `exports` has types for `kinelume` and `kinelume/node`. `tsx` is now a development dependency.
- The package no longer ships the examples' render caches and videos (244 MB down to 0.4 MB).
- `kinelume init` now starts from the starter template (which needs no GSAP) and writes `package.json`, `tsconfig.json` (editor types without installing anything), `kinelume-env.d.ts` and `.gitignore`.
- The browser's encoder probe (about one second) no longer delays `still`, `check` or `preview`; the compositor page loads while the stage lays the video out.
- `--gl software` (or `KINELUME_GL=software`) renders WebGL with SwiftShader on machines without a GPU. Measured here at about 13 frames a second at 960×540, against 150 to 200 on the GPU.
- A CI workflow (`.github/workflows/ci.yml`) for Windows, Linux and macOS. It has not been run yet.

### Breaking changes and migration

| Change | What to do |
|---|---|
| Imports from outside the project root fail with `import-outside-project` | Put a `package.json` (or `pnpm-workspace.yaml`) at the folder that holds everything the video imports, or list extra folders in `KINELUME_ALLOW_PATHS` (separated like `PATH`) or `allowPaths` in the Node API |
| Project HTML clips and code cannot open WebSockets or EventSources | Renders never used the network by design; put the data in the project |
| Every cached scene renders once more (the engine version and output settings are part of the cache key) | Nothing; the second render is cached again |
| Output files are limited range BT.709 instead of full range | Nothing for viewers. If you post-processed KineLume's files assuming full range, remove that step. `verify.mjs --share` is no longer needed for colour |
| `Session.render(out)` returns `{ output, plan, frames }` and takes an options object | Read the result if you need the path of a PNG sequence |
| `Session.encoder` is known after `await session.resolveEncoder()` (render calls it) instead of right after `open` | Call `resolveEncoder()` before reading it |
| `--encoder webcodecs` on a browser that cannot encode H.264 fails when rendering, not when opening | Nothing |
| Usage errors exit with code 2 (was 1) | Scripts that test for 1 should test for non-zero |
| `kinelume init` creates the starter, not the showcase | Finished films are in `examples/` |
| The `kinelume` package's `exports["."]` points to `dist/index.mjs` with types | Inside KineLume's own renders nothing changes: the bundler still uses the sources |

## 0.2.0

Audit-driven reliability, safety and checker release: per-run scratch folders, atomic cache writes, validated documents, host-header and token checks, contrast measured against an element's own fill, two-tab live capture, the arranged score. See `DESIGN.md` section 11.

## 0.1.0

First version.
