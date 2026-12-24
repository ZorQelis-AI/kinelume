# KineLume design, version 0.5

The map of the code and the contracts between its parts are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); what changed in 0.5 is in section 15 and [CHANGELOG.md](CHANGELOG.md).

Replaces the v0.1 proposal (a native engine without a browser). The change: HTML, CSS, React and GSAP are now first-class, so the engine keeps a browser and instead makes it do far less work.

## 1. The authoring decision

| Option | Agents know it | Full CSS | Typed, checkable | Render cost | Verdict |
|---|---|---|---|---|---|
| Native engine, own components (v0.1) | No | No | Yes | Lowest, if built | Too big a bet; unfamiliar to agents |
| HTML + GSAP only | Yes | Yes | Weakly | Screenshot every frame | Hard to check, hard to skip work |
| Frame-driven React only | Yes | Yes | Yes | Screenshot every frame | Engine cannot know what changed |
| **Hybrid (chosen)** | **Yes** | **Yes** | **Yes** | **Browser only when pixels change** | |

**The KineLume hybrid gives each technology one job:**

| Job | Tool |
|---|---|
| What exists and when | React + TypeScript components |
| What it looks like | HTML + CSS, any that Chrome supports |
| How it moves | Typed motion, performed by the GPU |
| Motion that changes the pixels themselves | GSAP or frame-driven React |
| Anything else | A plain HTML + CSS + JS clip |

## 2. The core idea: bake, then composite

Most motion in a video moves, scales, fades, blurs or reveals something that does not otherwise change. So:

1. **Bake.** The browser lays out each scene and photographs each moving element once, on transparency. Each photograph is a **plane**.
2. **Composite.** The GPU moves the planes, draws backgrounds, particles and 3D, applies effects and encodes. The browser's layout engine is idle.
3. **Live planes.** Only an element whose pixels change (GSAP, frame-driven React, CSS animation, canvas) is photographed again, and only that element, only when it changed.

The typed structure is what makes this possible: the engine knows what moves before drawing anything.

## 3. Pipeline

```text
 video.tsx --bundle--> STAGE page --collect--> scene document --> checks
                           |                        |
                        planes (PNG, cached)        +--> 3D models (CPU)
                           |                        +--> audio mix (CPU)
                           v                        |
                    COMPOSITOR page (GPU) --> segments (cached) --> FFmpeg --> MP4
```

- **The scene document** is plain data: scenes, layers, planes, motion, effects, sound, cues.
- **A frame is a pure function of the document and the time.** That gives exact seeking, motion blur by averaging sub-frames, and independent segments.
- **One segment per scene,** cached by content. A scene without live elements is reused after edits elsewhere; scenes with live elements, and scenes that transition from them, re-render when project code changes.
- **No network during a render.**

## 4. Authoring model

| Element | Use |
|---|---|
| `Video`, `Scene` | Timeline, transitions, effects, 2D camera |
| `Layer` | An HTML/CSS surface; order in the scene is stacking order |
| `Motion`, `Words`, `Stagger` | Entrances, exits, keyframes: GPU, cheapest |
| `Gsap`, `Live` | GSAP timeline or time-driven React: live plane |
| `HtmlClip` | Plain HTML/CSS/JS/GSAP file: live, fullest freedom |
| `Backdrop`, `Particles` | Shader backgrounds and seeded particles |
| `Scene3D` | KineLume 3D |
| `Music`, `Voice`, `Sfx` | Sound |

**One stacking rule:** inside a layer, static content sits under its moving elements. To put something static on top, wrap it in `Motion` or use a later layer. The checker warns when this matters.

**Effects that look at what is underneath** (`backdrop-filter`, `mix-blend-mode`) cannot cross planes. The checker rejects them and points to the `blend` property or a live layer.

**Cues** are named moments (`title.land`, `intro.start`, `beat.4`). Motion and sound can be placed on them.

## 5. KineLume 3D

Inspired by Sculta's ideas, written independently (Sculta is GPL-3.0).

- **Model** on the CPU with a compact typed builder: box, rounded box, cylinder, sphere, torus, extrude, revolve, 3D text, union, subtract, intersect. Booleans use Manifold, which guarantees closed meshes.
- **Animate** objects, groups, instances, emissive glow and the camera with the same keyframe values as 2D. Play glTF animation (node animation is tested; skeletal and morph animation rely on three.js and are untested here).
- **Render** on the GPU: physically based materials, environment reflections, studio/neon/soft lighting, shadows, depth of field, motion blur by sampling.
- **Mix with 2D:** 3D sits between HTML layers, and an HTML layer can be the screen of a 3D device.

## 6. Visual quality

- **Theme:** colours, fonts, motion timing, grade, sound palette and lighting in one object. HTML reads it as CSS variables; 3D, effects and sound read it directly.
- **Craft:** motion presets with tuned easing, bloom, grain, vignette, grading, dithering, high-precision buffers.
- **Checks:** off-screen and clipped text, safe area, text size, reading time, overlaps, contrast against the real background, missing assets, non-deterministic code, broken geometry, audio peaks.
- **Eyes for agents:** stills and contact sheets.

## 7. Sound, assets, effects

- Sound effects and music are synthesised by KineLume, so there are no licensing strings. Music is a score: plain data written in TypeScript, which the picture can read. Your own files work too, whatever their format. Voice ducks the music. Loudness is normalised.
- Assets are local files; a missing one is an error.
- Effects: blur, glow, reveal, bloom, grain, vignette, chromatic aberration, grade, transitions.

## 8. Ecosystem and licence

- Components are ordinary React, so npm is the package system. Three.js, GSAP and any web library work.
- KineLume is Apache 2.0. **GSAP is free but not open source** (its licence forbids use in competing no-code animation builders), so it is optional and never part of the core.
- Chrome or Edge already installed on the machine is used; nothing is downloaded at render time.

## 9. What this version does not include

Distributed rendering, an embeddable player or editor, HDR output, transcription and speech, asset generators and library search, shape morphing, automatic rigging, compatibility layers for Remotion or HyperFrames projects. (0.3 added the MCP server, props and batch rendering, and WebM, ProRes, GIF and PNG output with transparency.)

## 10. Honest limits

- A browser is still required. The saving is in how little it is asked to do. Without a GPU, `--gl software` works but is about 13 times slower (measured on one machine).
- Measured on one machine: 93–125 fps at 1080p for scenes without live elements, 37–58 fps with them. See the README for conditions.
- A scene made entirely of live planes gains nothing from photographs: it is as fast as Chrome can draw into a canvas, and where Chrome cannot, as slow as a screenshot renderer.
- Speed against Remotion and HyperFrames is measured only on two scenes written by KineLume's author (README).

## 11. Version 0.2: what the audit changed

An audit of 0.1 (ours plus a second agent's report, each claim checked against the code) led to these changes. Claims that did not hold up were not acted on: Ctrl+C does not orphan Chrome (puppeteer already handles the signals), and the shader's grow/blur units are consistent.

- **Lifecycle.** Per-run scratch folders; atomic writes for every cache file; validated cache entries; streamed segment upload and concat (no whole video in memory); the output is written beside its target and renamed; signal handlers close browsers; timeouts on browser calls.
- **Safety.** Host-header check, per-run write token, file-type allowlist, dotfile and symlink refusal, exact-origin network allowlist, strict asset paths.
- **Correctness.** Validation of fps, size, durations, tempo, gains and cue syntax; stagger order computed from the page, not from render order; `defineTheme` merges deeply; `Scene3D` reports children it ignores; `<video>` is seeked per frame; the render clock replaces time and randomness; lens-sample accumulation no longer re-runs instance placement; shader and context errors fail loudly; the key-frame interval is right for any frame rate.
- **Checker.** Contrast is measured against the element's own fill (its letters are knocked out, not the whole element), per text block, at the moment and layout being judged; overlap and edge checks use each block, not the union of a plane's text; cross-scene duplicate ids and audio level are checked; rendered errors now stop `render`.
- **Speed.** Live elements are photographed by two tabs with ordered, bounded hand-off; decoding of the next photographs overlaps encoding. Measured effect: steadier and modestly faster for changing content, nothing for static content (see the README).
- **Sound.** Reverb, ping-pong delay, level ceilings per effect, five new effects, an arranged `cinematic` score with an energy curve, two-pass loudness matching.
- **Found by the new tests.** The FFmpeg encoder path lost the last frame of every scene (B-frames); the checker flagged text against itself on layers; the server accepted a segment named `..`.
- **Found while building the agent skill.** Simultaneous renders of one project raced on cache files: two runs encoding the identical scene shared one temporary file, and on Windows renaming over a file another run was reading failed with `EPERM` (about one run in four under a three-way stress test). Cache files are named by their content, so a publish that finds the file already present now keeps it and drops its own copy (`src/engine/fsutil.ts`); temporary names are per-run. The stale `nondeterministic` warning (it still flagged `Math.random` and `Date.now` after they became render-clock deterministic) now flags only real timers and `fetch`.

## 12. Version 0.3: what changed and why

An engineering pass on the 0.2 audit (`../kinelume-audit-and-roadmap.md`), each claim checked against the code first, plus an independent review. The report is `../kinelume-0.3-engineering-report.md`.

- **Security boundary made real.** The 0.2 safety list said the pages could only reach the local server; WebSockets bypassed request interception, and the bundler could pull any file on disk into the page. Now a content policy covers WebSocket and EventSource, the render browsers have no DNS and no WebRTC, and imports must stay inside the project root (`SECURITY.md`).
- **Output pipeline generalised.** A pure planner (`engine/output.ts`) decides container, codec, alpha, quality and audio and refuses impossible combinations. H.264 without alpha keeps the fast path through the browser's encoder; every other format goes through FFmpeg per scene into Matroska segments joined by FFmpeg's concat list, so per-scene caching works for every format. GIF and PNG go through a lossless intermediate.
- **Colour fixed at the source.** The browser's encoder chose full range when given RGB frames. The compositor now converts each frame to I420 itself (BT.709, limited range, chroma averaged per 2x2 block) and gives the encoder that, tagged. Fidelity against the canvas is the same as before; the files are standard.
- **Transparency.** The compositor can clear to transparent; the post-effects pass keeps alpha and writes straight (not premultiplied) colour, which is what VP9, ProRes 4444, PNG and GIF expect. Checks judge a transparent video over its theme background.
- **Props without re-bundling.** Props are embedded in the stage page, so new props need a page reload, not a new bundle or new browsers. Live scenes include the props in their cache key; other scenes are keyed by their markup, so a batch renders each scene once per distinct content.
- **Packaging.** Dependencies are found the way Node finds them (they were assumed to be in `kinelume/node_modules`, which npm does not guarantee). The command line ships built.

## 13. Version 0.4: what the second audit changed

Every claim was reproduced on the earlier code before anything was changed, and measured again after. The report is `../kinelume-0.4-engineering-report.md`.

- **The picture is the reference.** The compositor was compared with Chrome's own rendering of the same moment, pixel by pixel. That showed what no test had: settled text was resampled at a scale of 1.06, clip boxes did not travel with their elements, footage was a frame late. Photographs are now taken at whole-number scales on a 4-pixel grid, drawn at rest without any filtering, and through a four-tap area filter when they shrink.
- **Keys first, making later.** A session used to photograph, build and probe everything when it opened. Now it works out what everything would be called, and makes only what is asked for and not yet there. Lazy making is why a still, a cached render and an edited scene got faster; hardly anything in the per-frame loop did, because the graphics card's encoder sets that pace.
- **A scene is a thing of its own.** Its key holds nothing about its place in the video, its grain and random numbers are seeded by its name, and it starts on a whole frame. So it can be moved, and drawn alone or by another browser, and stay the same picture.
- **Tried and dropped:** reading frames back through pixel buffers (slower than reading directly at this size), several hardware encoder sessions at once and FFmpeg's NVENC (no faster: the encoder is one unit).
- **Kiln stands on its kernel.** Its 2D cuts were bookkeeping (a list of holes), so crossing shapes gave broken meshes. They now go through the same kernel as the solids, and everything that kernel offers cheaply (hulls, rounding, smoothing, distance fields) is a method on a form.
- **One renderer.** `kinelume model`, contact sheets, the preview and the checks all draw with the compositor that renders the video, so what is looked at is what will be filmed.

## 14. What making two films taught (0.4)

The two films in `examples/` were made with the skill's own instructions, and every place where that went wrong was fixed in the framework or the skill rather than worked around in the film.

- **Colour is a promise.** A tone curve is right for light and wrong for a page or a brand colour. `kShown` inverts the `neutral` curve, so a designed colour goes in as the light that comes out as that colour. Where the curve cannot reach a colour (very bright and very saturated at once), brightness gives way and hue does not.
- **One gain.** Loudness matching that changes over time destroys the arc the composer was asked for. The mix gets one gain and a look-ahead limiter with a bound (6 dB); past the bound the film is allowed to be quieter.
- **Never wait for a page to draw.** Anything that completes only when a tab paints (`img.decode()`, `requestAnimationFrame`) can wait for ever in a page behind another one, and on the stage animation frames belong to the render clock anyway. The browser driver's own `waitForFunction` polls with them by default: a page that was not ready at the first look was never looked at again. The stage now waits for files, and is asked by a timer.
- **A default may be shared, a result may not.** `standardMaterial` cached its result; the first caller who changed one changed them all. Sharing now happens where nobody holds the object.
- **Offsets, not mitres, when details vanish.** A bevel moves each corner inwards while that keeps the outline's shape. When it would not, the layers are true offsets and the bands between them are triangulated, which holds for any outline.

## 15. Version 0.5: a large picture, a cutting room, a figure that walks

- **Draw at the size you promise.** An earlier build of 0.5 drew each sample at half the width and height, every one at another place between the pixels, and laid them together. It was quick, and it was wrong: relief and texture were measured across large pixels, and thin bright lines came out as dots. Compared with a frame of 256 full samples it was hardly nearer than an enlarged 1080p frame in some shots. Now every sample is drawn whole, and the time is won where it does not show: a tile stops when two halves of its samples agree.
- **Trouble of the machine is not trouble of the video.** A lost graphics context used to end a render that was fine. The two are told apart in one function (`machineTrouble`), and only the first kind is tried again.
- **An edit is data, and an operation is a function.** The command line, the agent and the mouse all call the same pure functions, so no two of them can disagree about what a ripple trim is. The file is JSON with a clip to a line: a cut is a change that a colleague can review.
- **Nothing of the person's is ever dropped.** Edits are written with a rename that retries, compared with the disk before they are written, and remembered in a history that `clean` leaves alone.
- **Materials in space.** Wood, stone and glaze are worked out from the place of a point, not looked up in a picture. There is no unwrapping, no seam and no download, and a broken pillar is stone on the inside as well.
- **Look at it at full size.** Two flaws of the earlier 4K (stairs along bumps, dotted highlights) could not be seen in any reduced frame and hardly in one number for the whole picture. They were found by looking at 100 % and more, and by measuring the finest detail by itself.
