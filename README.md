<p align="center"><img src="brand/images/hero.jpg" alt="KineLume: video, written as code" width="100%"></p>

KineLume turns a TypeScript file into a finished video. **React** says what exists and when, **CSS** says how it looks, the **GPU** moves it, and **Kiln**, its own 3D modeler, builds the objects. Music is written as code too, with 59 instruments and 50 sound effects that KineLume plays itself; your own footage, recordings and 3D files work beside it. Captions and a live preview are built in, and a checker measures the rendered frames and says what is wrong before you render.

It is made for people who write code and for AI agents that write it for them.

```tsx
export default defineVideo({
  render: () => (
    <Scene id="morning" duration={3}>
      <Layer className="sky">
        <Motion id="title" enter="rise">Good morning.</Motion>
      </Layer>
      <Scene3D camera={camera.orbit({ radius: 5, height: 1 })} ground={0}>
        <Model src="models/teapot.ts" />
      </Scene3D>
      <Sfx sound="shimmer" at="title.land" />
    </Scene>
  ),
});
```

Version 0.4, by [ZorQelis AI](https://zorqelisai.com). Apache 2.0, no telemetry, nothing leaves your machine. Not yet on npm.

## How it works

<p align="center"><img src="brand/images/architecture.jpg" alt="Write, photograph, Kiln, compose, cache, deliver" width="100%"></p>

Most code-to-video tools take a screenshot of the whole page for every frame. KineLume photographs each moving element **once**. From then on the GPU moves the photographs, draws the 3D, adds light and focus, converts the frame to video colour and encodes it. The browser is asked again only for elements whose pixels really change (typing, footage, GSAP, canvas), and those are drawn straight into the picture. Finished scenes are kept, so a change renders one scene.

Contracts and internals: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Reasons: [DESIGN.md](DESIGN.md).

## Kiln

<p align="center"><img src="brand/images/cover-lighthouse-wide.jpg" alt="A lighthouse at dusk: this lighthouse is a text file" width="100%"></p>

This lighthouse is [one TypeScript file](films/lighthouse/models/lighthouse.ts): 38 parts, 200,000 triangles, no 3D software. Kiln has outlines, lettering and SVG logos, plates with rounded edges, turned and swept forms, gears that mesh, terrain, soft shapes that melt together, true booleans, shells and fillets. It names what is wrong with a model before you film it.

```ts
const wall = form.lathe(profile, { closed: true }).subtract(door, ...windows);
const railing = post.radial(24);
const gull = sdf.blend(0.06, body, head, ...wings).mesh();

export default defineModel(() => model({ wall: part(wall, white), railing: part(railing, iron), gull: part(gull, white) }));
```

```powershell
node bin/kinelume.mjs model films/lighthouse/models/lighthouse.ts
```

## Start

You need Node.js 22 or newer, Chrome or Edge, and FFmpeg on the PATH. A graphics card helps; `--gl software` works without one, much slower.

```powershell
pnpm install
```

```powershell
pnpm run build
```

```powershell
node bin/kinelume.mjs init my-video
```

```powershell
node bin/kinelume.mjs preview my-video
```

```powershell
node bin/kinelume.mjs render my-video
```

`init` writes a starter with three scenes, music and sound effects, and a `tsconfig.json` so your editor knows the types. `preview` plays it with sound and follows your edits. `render` writes `my-video/out/video.mp4`.

## Sound

```ts
export default score({ tempo: 90, beats: 3 }, (m) => {
  const box = m.track('musicbox', { room: 0.4 }), kick = m.track('kick'), pad = m.track('pad', { duck: 'kick' });
  box.play(m.bar(0), 'E5 G5 B5 | D6:2 B5 | [C6 E6]! . A5');
  pad.note(m.bar(0), chord('Am9', 3), 9);
  kick.hits(m.bar(1), 'x..o.x', { step: 0.5 });
});
```

`<Music score={score} />` plays it. A score is plain data, so it can follow a video's props, and the picture can read it (`times(score, 'kick')`). Each instrument is modelled the way the real one works: strings that lose their highs as they ring, bars with partials of their own, sections of players who are never quite together. Every film in this repository has a score written for it: look at `score.ts` in each folder. Without one, `<Music style="..." />` writes a piece that belongs to your theme.

## Your own files

```powershell
node bin/kinelume.mjs add my-video C:\Users\me\Downloads\explosion.mov C:\Users\me\Music\bed.mp3 C:\Users\me\models\chair.fbx
```

`add` copies files into the project and prints what each one is (a song's tempo and first beat, a clip's size and whether it is transparent) and the line that uses it. Then they are part of the video like anything else:

| | |
|---|---|
| Footage | Anything FFmpeg reads: H.264, HEVC, ProRes with transparency, camera files, GIF, numbered pictures. HDR is brought to normal colours, `chromaKey` takes out a green screen, `blend="screen"` lays fire or smoke over a scene |
| Sound | Music, effects and voice from any audio or video file, with pitch, place, fades and level over time; also as an instrument in a score |
| 3D | GLB and glTF (Draco, meshopt and KTX2 too), FBX, OBJ, STL, PLY, USDZ: sized with `fit`, moved part by part, given new materials; HDR and EXR panoramas as light |
| Looks and motion | `.cube` colour looks, Lottie animations, fonts, SRT and VTT captions |

## Examples

<p align="center"><img src="brand/images/films.jpg" alt="Four frames: a wolf before the rising sun, a jellyfish in the deep, a film projector, and a workbench where a video is made" width="100%"></p>

Whole films with their source. The objects are Kiln models, the water, fur and skies are shaders, and nothing was filmed or downloaded.

| | |
|---|---|
| [showcase](examples/showcase) | 48 s. How KineLume works, as an optical bench. In 16:9 and 9:16 from one file |
| [first-light](examples/first-light) | 40 s. A spark lights a lamp, the lamp a picture, and the picture becomes a world |
| [descent](examples/descent) | 40 s. A drop of rain falls 2,400 metres to the floor of the sea |
| [astra](examples/astra) | 36 s, 9:16. A wolf pack runs from first light to the stars, with real gaits and fur |

[films/](films) has four shorter ones made for social media: a lighthouse that is a text file, one file that becomes 100 videos, an instrument played by marbles, and a film that shows its own rendering.

## Commands

| Command | Does |
|---|---|
| `init <folder>` | Starts a project in an empty folder |
| `check <video>` | Finds defects; `--json` for agents; exit code 1 on errors |
| `still <video> --at <s or cue>` | One frame as a PNG |
| `sheet <video>` | Contact sheet, each frame labelled with its time; `--from` and `--to` for one movement |
| `model <model.ts>` | A Kiln model from six sides, its parts and its defects; `-o x.glb` exports it |
| `info <video>` | Size, scenes, cues, what needs the browser |
| `render <video>` | Renders (formats below). `--draft`, `--motion-blur 4`, `--scale 2` (4K), `--no-cache`, `--no-check`, `--force`, `--workers 2` |
| `add <video> <file...>` | Brings sounds, footage, pictures, 3D models, fonts and looks into a project, says what they are and how to use them |
| `preview <video>` | Plays the video with its sound in your browser and follows your edits; cues, findings and props beside it |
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

- **The agent skill** in [skills/kinelume](skills/kinelume) teaches an agent the whole workflow (brief, storyboard, compose, check, look, render, verify, deliver), the API, art direction and every checker message; it ships a starter, four art directions, verified recipes, a Kiln template in two shapes, and scripts (`doctor`, `verify`, `install`). Install it for Claude Code with `node skills/kinelume/scripts/install.mjs`. Tests tie its documents to the source, so it cannot drift silently.
- **MCP**: `node bin/kinelume.mjs mcp` serves `kinelume_info`, `kinelume_check`, `kinelume_still` and `kinelume_sheet` (return the image), `kinelume_model`, `kinelume_render` (every format and setting) and `kinelume_validate_props` over stdio. Register that command with any MCP client.
- **Node**: `import { renderVideo, renderStill, checkVideo, validateProps, viewModel, startPreview, Session } from 'kinelume/node'`. Renders take an `AbortSignal` and report progress; `session.reload(props)` reuses one session for many props.

## Measured

All on one machine (RTX 5060 Ti, i5-14400F, Windows 11, Chrome 159, FFmpeg 2026-02), 10 s of 1080p at 30 fps, wall time from command to file. Other programs were running; swings of ±20% and more are normal here, so read these as indications, not a verdict.

**Against other tools** (22 December 2026, version 0.4; the two scenes in `bench/`; four rounds, one tool at a time, in a rotating order; median, fastest in brackets; each rival at the better of two settings):

| Scene | KineLume 0.4 | Remotion 4.0.551 | HyperFrames 0.10.60 |
|---|---|---|---|
| Moving elements over steady content ("cards") | **3.8 s** (3.6) | 10.5 s (10.3) | 16.9 s (15.6) |
| Content that changes every frame ("live") | **4.4 s** (4.4) | 10.7 s (10.0) | 16.3 s (15.5) |
| Processor time, cards | 11 s | 24 s | 58 s |
| Peak memory, cards | 2.1 GB | 2.7 GB | 4.4 GB |

What this does not say: both scenes were written by KineLume's author and suit its design; the files are not of equal size (KineLume 9.6 MB, Remotion 2.6 MB, HyperFrames 5.4 MB: each at its own default quality); and it is one machine, with a graphics card. A fair public benchmark does not exist yet.

**0.4 against 0.3** (the same machine, in turn; a 52-second film as a draft): empty cache 12.5 s instead of 23.4 s, nothing changed 1.5 s instead of 10.8 s, one scene edited 5.7 s instead of 15.3 s.

## Caching

Photographs, scenes, meshes, the sound mix and the checks' verdicts are stored under `.kinelume/` by a hash of everything that shapes them. Change one scene and only that scene renders again, also when it gets longer. A damaged cache file is rebuilt, never trusted; two renders of one project at once are safe; a failed or cancelled render never damages an earlier output.

## Safety

Project code runs only in headless Chrome, never in Node. It can reach nothing but the run's own local server: other addresses, WebSockets and EventSources are refused and reported, and imports must stay inside the project. The threat model, and what is not protected (a render service needs container isolation), are in [SECURITY.md](SECURITY.md).

## Tests

```powershell
pnpm run typecheck
```

```powershell
pnpm test
```

185 tests: unit tests; every instrument in tune and every effect within its level; footage, 3D files and sounds from other programs, down to their pixels; pictures compared with Chrome's own rendering; output planning; security (imports, egress, the server); every output format decoded and checked for frames, colour tags, pixel colours and alpha; Kiln's solids by their volume and closedness; captions, transitions and footage; props, batch and the Node API; the preview, the MCP server and the command line driven from outside; the installed package in npm's layout; and the agent skill against the source. `pnpm run test:unit` runs only the ones that need no browser.

## Platforms

| | Status |
|---|---|
| Windows 11, NVIDIA GPU | Developed and tested |
| Windows, no GPU (`--gl software`) | Tested here by forcing SwiftShader: works, about 13 times slower |
| Linux, macOS | The whole test suite passes in CI (Ubuntu, macOS; WebGL on the CPU) as of 18 December 2026, before the 0.4 changes. Not tried on a graphics card there |

## Not in this version

Distributed rendering, an embeddable player, a visual editor, HDR, transcription and text-to-speech (captions come from a file), a library of ready-made blocks, Remotion or HyperFrames project compatibility, skeletons and rigging for Kiln models, live (changing) content inside a 3D screen texture. The music and effects have been checked by measurement, not by ear.

See [CHANGELOG.md](CHANGELOG.md) for what changed in 0.4 and how to migrate.

## Licences

KineLume is Apache 2.0. Its dependencies are listed in [NOTICE](NOTICE). **GSAP is free to use but not open source**; it is an optional peer dependency, only needed if your project imports it.
