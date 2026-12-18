# Changelog

KineLume follows semantic versioning. Before 1.0, a minor version (0.x) may contain breaking changes; each is listed with how to migrate.

## Unreleased

### 3D that looks like film

- **Worlds**: `<World src="worlds/x.ts" props={...} />` inside a `Scene3D` draws a scene written directly in three.js. The file default-exports `defineWorld(...)` from the new entry point `kinelume/world`, which also has building blocks: GPU particles (sparks, smoke, glow), volumetric light beams, worn metal, reflecting floors, studio lighting and noise for shaders. Worlds share KineLume's three.js, are kept inside the project like other code, and every file they load is part of the scene's cache key.
- **A real camera**: `samples` now cover the lens, the shutter, soft light and sub-pixel edges at once. Motion blur and depth of field average light before tone mapping, so a moving spark is a bright streak, and `--motion-blur` costs nothing extra once `samples` is higher.
- **`look`** on `Scene3D`: tone mapping (`neutral`, `agx`, `aces`), exposure, glow, flares, streaks and contact shading.
- `lighting="none"`, and `curve(...)` for smooth paths through points.
- `examples/first-light`: a 48-second film made with all of this.

### Kiln, the modeler

- **`kinelume/kiln`** models in TypeScript, built in the render page when a world loads: no other program, no export step, no model file. Outlines (circles, rounded rectangles, polygons, stars, involute gears that mesh, spoke windows) with holes and circular fillets become plates with rounded edges; profiles are turned; wires follow paths without twisting; terrain rises from a height function; surfaces are lofted, patched, roughened with noise and thickened; closed forms are joined, cut and intersected (manifold, loaded on demand). Parts carry finishes (metal, plastic, matte, enamel, glass, glow) and crease-aware, area-weighted normals; models name their parts for worlds to animate, become three.js objects, and write `.glb` files. Seeded noise and random numbers make every model the same on every machine.
- First Light's projector and island are now Kiln models (`assets/machine.ts`, `assets/island.ts`) instead of Blender scripts and the `.glb` files they wrote: the projector, 209 000 triangles, builds in 0.3 s and the island with every house, tree and rock placed in 0.7 s (Node, Ryzen-class desktop). The island's noise differs from Blender's, so its coast and village are laid out a little differently.
- `shape` (for `<Mesh>`) gains `shape.gear`, `shape.tube`, plates with `holes` and `bevel` in `shape.extrude`, and `smooth` profiles in `shape.revolve`, built by Kiln. Meshes for `<Mesh>` are shaded with Kiln's normals (area-weighted; edges over 35° stay crisp).

### Faster

- **Live content is drawn, not photographed.** Elements whose pixels change every frame (`Live`, `Gsap`, `HtmlClip`, `Video`) were photographed through Chrome's screenshot pipeline, 15 to 20 a second whatever the number of tabs. The compositor now holds a copy of the stage page in a drawable frame and draws each live element straight into its texture with Chrome's HTML-in-canvas, at the photograph's scale. The live benchmark scene (10 s, 1080p, a full-frame live layer) went from 27.0 s to 9.2 to 9.7 s from command to file, its frames from 14 to 73 to 90 a second. Against photographs over 300 frames: mean SSIM 0.998, lowest 0.997, PSNR 43.4 dB. Where Chrome lacks the API, or a live layout depends on the window size (`vw`, `vh`, media queries; checked when the video opens), KineLume photographs as before. `KINELUME_LIVE=screenshot` or `canvas` chooses.
- **Exports through FFmpeg are about 13 times faster** (`--crf`, H.265, VP9, AV1, ProRes, transparent video). Every raw frame went to FFmpeg as an HTTP request, and Chrome's request interception (what keeps renders off the network) streamed each body through the debugging connection: 0.25 to 0.6 s for a 1080p frame. Frames now travel over a WebSocket to the session's own server, which interception does not touch and the content policy already keeps local; it takes only the session's token. Opaque 4:2:0 output (H.264, H.265, VP9, AV1) also gets I420 converted on the GPU, the conversion the browser's encoder already used, 3 MB a frame instead of 8. The next frame is drawn while the last one travels. A 4-second 1080p test clip: 75.8 s to 5.6 s of rendering. PSNR against the earlier RGBA path 44 dB (different chroma filter); the I420 path itself is repeatable bit for bit.
- `--timings` lists the checks before a render as `before render`; they used to be counted as `encoder probe`.
- `mirror(ctx, { scale: 0.5 })` draws a floor's reflection at half resolution. A blurred floor looks the same (First Light's title: 44 dB once the floor's grain is averaged out) and the title scene renders a fifth faster. First Light now renders in 16 minutes instead of 19 on an RTX 5060 Ti, measured before this change.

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
| `kinelume init` creates the starter, not the showcase | The showcase is still in `examples/showcase` |
| The `kinelume` package's `exports["."]` points to `dist/index.mjs` with types | Inside KineLume's own renders nothing changes: the bundler still uses the sources |

## 0.2.0

Audit-driven reliability, safety and checker release: per-run scratch folders, atomic cache writes, validated documents, host-header and token checks, contrast measured against an element's own fill, two-tab live capture, the arranged score. See `DESIGN.md` section 11.

## 0.1.0

First version.
