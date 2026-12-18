# KineLume

A code-to-video framework for people and AI agents. **React + TypeScript** says what exists and when, **HTML + CSS** says how it looks, the **GPU** moves it, and **GSAP, frame-driven React or plain HTML** takes over when motion has to change the pixels themselves. Built in: 3D modelling (Kiln: models written in TypeScript, from gears that mesh to whole islands), generated music and sound effects, and a checker that measures rendered frames and tells an agent what is wrong before it renders.

Version 0.3. Apache 2.0, no telemetry. Not yet published to npm.

## Requirements

- Node.js 22 or newer
- Chrome or Edge (the installed one is used; set `KINELUME_BROWSER` to choose)
- FFmpeg on the PATH (a full build for H.265, VP9, AV1 and ProRes output)
- A GPU with WebGL2, or `--gl software` to draw on the CPU (much slower)

Developed and tested on Windows 11 with an NVIDIA GPU. Linux and macOS paths exist (browser discovery, a CI workflow) but have not been run; see "Platforms" below.

## Start

```powershell
pnpm install
```

```powershell
node bin/kinelume.mjs init my-video
```

```powershell
node bin/kinelume.mjs render my-video
```

`init` creates a project from the starter (three scenes, music, sound effects) with `tsconfig.json` so your editor has types, and `render` writes `my-video/out/video.mp4`. `examples/first-light` is a 48-second 3D film (every model written with Kiln, particles, light beams, an original score); `examples/film` is a 52-second launch film; `examples/showcase` shows every feature.

## Commands

| Command | Does |
|---|---|
| `init <folder>` | Starts a project in an empty folder |
| `check <video>` | Finds defects; `--json` for agents; exit code 1 on errors |
| `still <video> --at <s or cue>` | One frame as a PNG |
| `sheet <video>` | Contact sheet |
| `info <video>` | Size, scenes, cues, what needs the browser |
| `render <video>` | Renders (formats below). `--draft`, `--motion-blur 4`, `--no-cache`, `--no-check`, `--force`, `--workers 2` |
| `preview <video>` | Scrubbable preview in your browser (random local port) |
| `clean <video>` | Deletes the project's cache |
| `mcp` | A local MCP server for agents (below) |

`<video>` is a `video.tsx` or the folder that holds it. Every command takes `--props`, `--gl auto|hardware|software`, `--timings` and `--json` (machine-readable, also on failure). Exit codes: 0 done, 1 the video has errors or the render failed, 2 the command line is wrong. `render` runs the same checks as `check` first and stops on errors.

## Formats

The format follows the output extension.

| `-o` | Video | Transparency (`--transparent`) |
|---|---|---|
| `.mp4` (default) | H.264 through the browser's hardware encoder; `--codec h265`, `av1`, `vp9` through FFmpeg | no |
| `.mov` | H.264, H.265, ProRes 422 HQ | ProRes 4444 |
| `.webm` | VP9, AV1 | VP9 with alpha |
| `.mkv` | any | VP9, ProRes |
| `.gif` | palette made from the whole video | 1-bit |
| a folder with `--format png` | one PNG per frame | full alpha |

`--crf N` sets constant quality for FFmpeg's encoders and `--bitrate 8M` a target bitrate for any encoder. Every output is tagged BT.709, limited range. Impossible combinations (a transparent MP4) are refused before anything starts.

## Templates and data

```tsx
export default defineVideo<{ name: string; vertical?: boolean }>({
  props: { name: 'Ada' },
  schema: (p) => { if (!p.name) throw new Error('name is required'); return p; },
  calculate: (p) => (p.vertical ? { width: 1080, height: 1920 } : {}),
  render: (p) => <Scene id="hello" duration={3}><Layer><Motion enter="rise">Hello {p.name}</Motion></Layer></Scene>,
});
```

```powershell
node bin/kinelume.mjs render video.tsx --props '{"name":"Grace"}'
```

```powershell
node bin/kinelume.mjs render video.tsx --batch rows.json -o "out/{index}-{name}.mp4"
```

`schema` accepts any [Standard Schema](https://standardschema.dev) (zod, valibot, arktype) or a function. A batch validates every row before rendering any, and renders all rows in one session: a scene whose content does not depend on the row renders once for the whole batch.

## For agents and programs

- **The agent skill** in [skills/kinelume](skills/kinelume) teaches an agent the whole workflow (brief, storyboard, compose, check, look, render, verify, deliver), the API, art direction and every checker message; it ships a starter, four art directions, verified recipes and scripts (`doctor`, `verify`, `install`). Install it for Claude Code with `node skills/kinelume/scripts/install.mjs`. Tests tie its documents to the source, so it cannot drift silently.
- **MCP**: `node bin/kinelume.mjs mcp` serves `kinelume_info`, `kinelume_check`, `kinelume_still` (returns the image), `kinelume_render` (every format and setting) and `kinelume_validate_props` over stdio. Register that command with any MCP client.
- **Node**: `import { renderVideo, renderStill, checkVideo, validateProps, Session } from 'kinelume/node'`. Renders take an `AbortSignal` and report progress; `session.reload(props)` reuses one session for many props.

## How it renders

Screenshot-based renderers photograph the whole page for every frame. KineLume photographs each moving element **once**, then the GPU moves those photographs, draws backgrounds, particles and 3D, applies effects, converts the frame to video colour and encodes it. The browser is asked again only for elements whose pixels really change ("live" elements: GSAP, frame-driven React, footage, canvas, CSS animation). Architecture and contracts: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); reasons: [DESIGN.md](DESIGN.md).

## Measured

All on one machine (RTX 5060 Ti, i5-14400F, Windows 11, Chrome 159, FFmpeg 2026-02), 10 s of 1080p at 30 fps, wall time from command to file. Other programs were running; swings of ±20% and more are normal here, so read these as indications, not a verdict.

**Against other tools** (0.2 engine; the series in `bench/`, fastest of three runs; the rivals at their best-tuned setting):

| Scene | KineLume 0.2 | Remotion 4.0.550 | HyperFrames 0.10.46 |
|---|---|---|---|
| Moving elements over steady content ("cards") | 4.9 s | 10.7 s | 17.8 s |
| Content that changes every frame ("live") | 24.2 s | 10.3 s | 16.9 s |

In 0.2 and 0.3 KineLume was **slower** on the second kind, where Chrome's screenshot pipeline (15 to 20 captures a second) was the limit. Since then live elements are drawn straight into the compositor's canvas (Chrome's HTML-in-canvas): the live scene takes 9.2 to 9.7 s from command to file on the same machine (27.0 s photographed, measured alongside). Remotion and HyperFrames were **not** re-measured with it, so the table above still shows the older KineLume. The benchmark scenes were written by KineLume's author and suit its design; a fair public benchmark does not exist yet.

**0.3 against 0.2** (`node bench/versus.mjs`, five interleaved runs, `--no-cache --no-check`): cards 4.4 s fastest, 7.4 s median (0.2: 5.0 s, 8.2 s); live 16.6 s, 28.6 s (0.2: 16.8 s, 27.4 s). The new colour conversion costs no measurable time; startup is shorter (the command line no longer compiles TypeScript at launch, and the encoder probe no longer blocks).

## Caching

Photographs, scenes, meshes and generated music are stored under `.kinelume/` by a hash of everything that shapes them. Change one scene and only that scene renders again. A damaged cache file is rebuilt, never trusted; two renders of one project at once are safe; a failed or cancelled render never damages an earlier output.

## Safety

Project code runs only in headless Chrome, never in Node. It can reach nothing but the run's own local server: other addresses, WebSockets and EventSources are refused and reported, and imports must stay inside the project. The threat model, and what is not protected (a render service needs container isolation), are in [SECURITY.md](SECURITY.md).

## Tests

```powershell
pnpm run typecheck
```

```powershell
pnpm test
```

93 tests: unit tests; output planning; security (imports, egress, the server); every output format decoded and checked for frames, colour tags, pixel colours and alpha; props, batch and the Node API; the MCP server; the installed package in npm's layout; end-to-end renders with real Chrome and FFmpeg; and the agent skill against the source. `pnpm run test:unit` runs only the ones that need no browser.

## Platforms

| | Status |
|---|---|
| Windows 11, NVIDIA GPU | Developed and tested |
| Windows, no GPU (`--gl software`) | Tested here by forcing SwiftShader: works, about 13 times slower |
| Linux, macOS | Not run. Browser discovery covers the usual paths; `.github/workflows/ci.yml` is ready but has not run |

## Not in this version

Distributed rendering, an embeddable player or editor, HDR, captions and speech, Remotion or HyperFrames project compatibility, deformers, custom shader packages, live (changing) content inside a 3D screen texture. 3D text uses one bundled Latin font. The music and effects have been checked by measurement, not by ear.

See [CHANGELOG.md](CHANGELOG.md) for what changed in 0.3 and how to migrate.

## Licences

KineLume is Apache 2.0. Its dependencies are listed in [NOTICE](NOTICE). **GSAP is free to use but not open source**; it is an optional peer dependency, only needed if your project imports it.
