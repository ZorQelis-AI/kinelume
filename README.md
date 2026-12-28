<p align="center"><img src="brand/images/hero.jpg" alt="KineLume: video, written as code" width="100%"></p>

<p align="center">
<a href="https://kinelumestudio.com">Website</a> · <a href="https://kinelumestudio.com/docs/">Documentation</a> · <a href="https://kinelumestudio.com/films/">Films</a> · <a href="https://zorqelisai.com/blog/introducing-kinelume">Announcement</a>
</p>

<p align="center">
<a href="https://www.npmjs.com/package/kinelume"><img src="https://img.shields.io/npm/v/kinelume?color=ff5a36&label=npm" alt="Version on npm"></a>
<a href="https://github.com/ZorQelis-AI/kinelume/actions/workflows/ci.yml"><img src="https://github.com/ZorQelis-AI/kinelume/actions/workflows/ci.yml/badge.svg?branch=main" alt="Tests"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/licence-Apache%202.0-informational" alt="Apache 2.0"></a>
</p>

KineLume turns a TypeScript file into a finished video. **React** says what exists and when, **CSS** says how it looks, the **GPU** moves it, and **Kiln**, its own 3D modeler, builds the objects. Music is written as code too, with 59 instruments and 54 sound effects that KineLume plays itself; your own footage, recordings and 3D files work beside it. Captions and a live preview are built in, and a checker measures the rendered frames and says what is wrong before you render.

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

Version 0.1, by [ZorQelis AI](https://zorqelisai.com). Apache 2.0, no telemetry, nothing leaves your machine.

## How it works

<p align="center"><img src="brand/images/architecture.jpg" alt="Write, photograph, Kiln, compose, cache, deliver" width="100%"></p>

Most code-to-video tools take a screenshot of the whole page for every frame. KineLume photographs each moving element **once**. From then on the GPU moves the photographs, draws the 3D, adds light and focus, converts the frame to video colour and encodes it. The browser is asked again only for elements whose pixels really change (typing, footage, GSAP, canvas), and those are drawn straight into the picture. Finished scenes are kept, so a change renders one scene.

Contracts and internals: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Reasons: [DESIGN.md](DESIGN.md).

## Kiln

<p align="center"><img src="brand/images/cover-lighthouse-wide.jpg" alt="A lighthouse at dusk: this lighthouse is a text file" width="100%"></p>

This lighthouse is [one TypeScript file](films/lighthouse/models/lighthouse.ts): 38 parts, 200,000 triangles, no 3D software. Kiln has outlines, lettering and SVG logos, plates with rounded edges, turned and swept forms, gears that mesh, screw threads, terrain, soft shapes that melt together, cages to pull and smooth, true booleans, shells, fillets and bevels of anything, 34 real materials that need no pictures, and skeletons with skins for characters that walk and reach. It names what is wrong with a model before you film it.

```ts
const wall = form.lathe(profile, { closed: true }).subtract(door, ...windows);
const railing = post.radial(24);
const gull = sdf.blend(0.06, body, head, ...wings).mesh();

export default defineModel(() => model({ wall: part(wall, white), railing: part(railing, iron), gull: part(gull, white) }));
```

```powershell
npx kinelume model films/lighthouse/models/lighthouse.ts
```

### Kiln, Sculta and headless Blender

[Sculta](https://github.com/wrong-nebula/sculta) is a small, fast modeler for agents; Blender can be run without its window. All three built the same twenty models: Sculta's own twelve tasks and its eight tests of cutting. Every file was then measured by the same program.

| Metric | Headless Blender 5.1 | Sculta 0.4.7 | **Kiln** (KineLume 0.1) | Kiln against them |
|---|---|---|---|---|
| All twenty models in a program that is running, each to its `.glb` | 1,960 ms | 454 ms | **316 ms** | 6 times as fast as Blender, 1.4 times as fast as Sculta |
| 40 holes cut one after another | 663 ms | 55 ms | **32 ms** | 20 times and 1.7 times as fast |
| A plate with 100 holes | 143 ms | 119 ms | **82 ms** | 1.7 times and 1.5 times as fast |
| A new process, from the command to the file (median) | 817 ms | **19 ms** | 126 ms | 6 times as fast as Blender; Sculta starts 6 times as fast as Kiln |
| Closed models, volumes that agree | 20 of 20 | 20 of 20 | 20 of 20 | the same |
| Most memory held | 231 MB | **14 MB** | 95 MB | less than half of Blender; Sculta needs the least |
| Size on disk | 993 MB | 4.7 MB | **1.7 MB**, plus Node.js | |
| Text to write for Sculta's twelve tasks | 4,750 characters | **1,440** | 2,520 | half of Blender's; Sculta's language is shorter |
| Tools an agent has to know (MCP) | none of its own | 4 tools, 3.5 KB | **1 tool, 0.6 KB** (of KineLume's 8) | |
| Materials | node graphs, baked to leave Blender | colour, metal, roughness | the same, and **34 real materials** without pictures: oak, marble, rust, leather | seen in KineLume; a `.glb` keeps their colour and shine |
| Characters: skeletons, skins, other shapes to blend to | yes | no | **yes** | |
| Licence | GPL | GPL 3.0 | **Apache 2.0** | |

Measured on 24 December 2026 on one machine (i5-14400F, Windows 11, Node 24), one tool after the other in turn: seven rounds, two for Blender, whose booleans used its fastest solver. Closed means that every edge of the file joins as many faces one way as the other. Sculta was ahead on six of the smallest models, by a millisecond or two, and it also has things that Kiln does not: STEP files, more formats, tests of a model written beside it, and a picture drawn without a graphics card. If you need one small part in a new process, take Sculta; for objects that are seen, moved and filmed, Kiln was made. Run it yourself: [bench/kiln](bench/kiln).

## Start

You need Node.js 22 or newer, Chrome or Edge, and FFmpeg on the PATH. A graphics card helps; `--gl software` works without one, much slower.

```powershell
npm install kinelume
```

```powershell
npx kinelume init my-video
```

```powershell
npx kinelume preview my-video
```

```powershell
npx kinelume render my-video
```

`init` writes a starter with three scenes, music and sound effects, and a `tsconfig.json` so your editor knows the types. `preview` plays it with sound and follows your edits. `render` writes `my-video/out/video.mp4`.

To work on KineLume itself, or to render the films below, take a copy of this repository, run `pnpm install` and `pnpm run build` in it, and write `node bin/kinelume.mjs` where this page says `npx kinelume`.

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
npx kinelume add my-video C:\Users\me\Downloads\explosion.mov C:\Users\me\Music\bed.mp3 C:\Users\me\models\chair.fbx
```

`add` copies files into the project and prints what each one is (a song's tempo and first beat, a clip's size and whether it is transparent) and the line that uses it. Then they are part of the video like anything else:

| | |
|---|---|
| Footage | Anything FFmpeg reads: H.264, HEVC, ProRes with transparency, camera files, GIF, numbered pictures. HDR is brought to normal colours, `chromaKey` takes out a green screen, `blend="screen"` lays fire or smoke over a scene |
| Sound | Music, effects and voice from any audio or video file, with pitch, place, fades and level over time; also as an instrument in a score |
| 3D | GLB and glTF (Draco, meshopt and KTX2 too), FBX, OBJ, STL, PLY, USDZ: sized with `fit`, moved part by part, given new materials; HDR and EXR panoramas as light |
| Looks and motion | `.cube` colour looks, Lottie animations, fonts, SRT and VTT captions |

## Editing

```powershell
npx kinelume edit my-video/cut.json new my-video/footage/talk.mp4 my-video/footage/street.mp4 my-video/audio/mic.wav
```

```powershell
npx kinelume edit my-video/cut.json silence talk
```

```tsx
<Sequence edit={cut} parts={{ LowerThird }} />
```

An edit is a JSON file: tracks of clips, one clip to a line. Nothing is done to your media, everything can be undone, and version control shows what was cut. The command line has the operations of a cutting room (split, trim, ripple, roll, slip, slide, speed ramps, crossfades) and tools that listen and look: they take out pauses and words, find the cuts in finished footage, move cuts to the beat, and line up a camera with a microphone by their sound. `preview` shows the same tracks under the picture, to drag and trim by hand. Edits go to DaVinci Resolve, Premiere and Avid and back as OpenTimelineIO or EDL.

Colour has wheels, rolls and single-colour changes for a scene or one clip. Sound has chains of effects (`fx="narrator"`, or your own list), buses, and music that makes room for speech only where the words are.

## Examples

<p align="center"><img src="brand/images/films.jpg" alt="Four frames: a wolf before the rising sun, a jellyfish in the deep, a film projector, and a workbench where a video is made" width="100%"></p>

Whole films with their source. The objects are Kiln models, the water, fur and skies are shaders, and nothing was filmed or downloaded.

| | |
|---|---|
| [showcase](examples/showcase) | 48 s. How KineLume works, as an optical bench. In 16:9 and 9:16 from one file |
| [first-light](examples/first-light) | 40 s. A spark lights a lamp, the lamp a picture, and the picture becomes a world |
| [descent](examples/descent) | 40 s. A drop of rain falls 2,400 metres to the floor of the sea |
| [astra](examples/astra) | 36 s, 9:16. A wolf pack runs from first light to the stars, with real gaits and fur |

<p align="center"><img src="brand/images/cover-twice-fired-wide.jpg" alt="Twice Fired: a small clay figure whose cracks glow from inside" width="100%"></p>

[films/](films) has two stories and four shorter films. [Twice Fired](films/twice-fired) (113 s) is the largest: a clay figure, itself a small kiln, carries the last fire up a mountain, with a character on a skeleton, a pillar that bursts in slow motion, fire, smoke, cloth, a score and a narrator. [The Last Letter](films/last-letter) (55 s) is drawn in ink and paint. The four short ones were made for social media: a lighthouse that is a text file, one file that becomes 100 videos, an instrument played by marbles, and a film that shows its own rendering.

## Commands

| Command | Does |
|---|---|
| `init <folder>` | Starts a project in an empty folder |
| `check <video>` | Finds defects; `--json` for agents; exit code 1 on errors |
| `still <video> --at <s or cue>` | One frame, as a PNG, JPEG or WebP |
| `sheet <video>` | Contact sheet, each frame labelled with its time; `--from` and `--to` for one movement |
| `model <model.ts>` | A Kiln model from six sides, its parts and its defects; `-o x.glb` (or `.stl`, `.3mf`, `.obj`, `.ply`) exports it. `--trust` does so without a browser, for files you wrote |
| `info <video>` | Size, scenes, cues, what needs the browser |
| `render <video>` | Renders (formats below). `--draft`, `--size 4k`, `--motion-blur 4`, `--no-cache`, `--no-check`, `--force`, `--workers 2` |
| `add <video> <file...>` | Brings sounds, footage, pictures, 3D models, fonts and looks into a project, says what they are and how to use them |
| `preview <video>` | Plays the video with its sound in your browser and follows your edits; cues, findings and props beside it |
| `edit <cut.json> ...` | Cuts footage and sound: split, trim, ripple, slip, speed, silences, sync, undo; `edit --help` |
| `clean <video>` | Deletes the project's cache (which keeps itself under 20 GB; `KINELUME_CACHE_GB` sets another limit, 0 none) |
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
npx kinelume render video.tsx --props name=Grace
```

```powershell
npx kinelume render video.tsx --batch rows.json -o "out/{index}-{name}.mp4"
```

`--props` takes `name=value` (as often as needed), a JSON file, or JSON. `schema` accepts any [Standard Schema](https://standardschema.dev) (zod, valibot, arktype) or a function. A batch validates every row before rendering any, and renders all rows in one session: a scene whose content does not depend on the row renders once for the whole batch.

## For agents and programs

- **The agent skill** in [skills/kinelume](skills/kinelume) teaches an agent the whole workflow (brief, storyboard, compose, check, look, render, verify, deliver), the API, art direction and every checker message; it ships a starter, four art directions, verified recipes, a Kiln template in two shapes, and scripts (`doctor`, `verify`, `install`). Install it for Claude Code with `node node_modules/kinelume/skills/kinelume/scripts/install.mjs`. Tests tie its documents to the source, so it cannot drift silently.
- **MCP**: `npx kinelume mcp` serves `kinelume_info`, `kinelume_check`, `kinelume_still` and `kinelume_sheet` (return the image), `kinelume_model`, `kinelume_render` (every format and setting) and `kinelume_validate_props` over stdio. Register that command with any MCP client.
- **Node**: `import { renderVideo, renderStill, checkVideo, validateProps, viewModel, startPreview, Session } from 'kinelume/node'`. Renders take an `AbortSignal` and report progress; `session.reload(props)` reuses one session for many props.

## KineLume, Remotion and HyperFrames

The same two ten-second scenes, 30 frames a second, written for each tool; from the command to the finished file.

| Metric | Remotion 4.0.551 | HyperFrames 0.10.60 | **KineLume 0.1** | KineLume against them |
|---|---|---|---|---|
| 4K, moving elements over steady content | 22.1 s | 24.5 s | **7.5 s** | 3 times as fast |
| 4K, content that changes in every frame | 21.8 s | 24.6 s | **7.7 s** | 3 times as fast |
| 1080p, moving elements | 10.6 s | 18.7 s | **3.9 s** | 2.7 and 4.8 times as fast |
| 1080p, content that changes | 13.4 s | 19.1 s | **4.9 s** | 2.7 and 3.9 times as fast |
| Processor time, 4K, moving elements | 48 s | 102 s | **16 s** | a third and a sixth |
| Most memory, 4K, moving elements | 5.6 GB | 8.5 GB | **4.0 GB** | |
| Size of that file | **2.7 MB** | 29 MB | 23 MB | each at its own default quality; Remotion's is the smallest |
| 3D objects | bring your own models | bring your own models | **Kiln**, a modeler, is built in | |
| Music and sound effects | files | files, found or generated by its own tools | files, or **written as code** and played by 59 instruments | |
| Working on it by hand | a studio | a studio with a timeline, a desktop app | a live preview with a cutting table | theirs do more |
| Rendering in the cloud, a player for web pages | **yes** | **yes** | no | |
| Speech from text, transcription, cut-outs of people | transcription | **all three** | no, but it takes the files | |
| Ready-made parts | templates and packages | **about 450 blocks** | a starter, four looks, recipes | |
| Licence | free for people and firms of up to 3 | Apache 2.0 | Apache 2.0 | |

Measured on 24 December 2026 on one machine (RTX 5060 Ti, i5-14400F, Windows 11): three rounds, one tool at a time, in a rotating order; the median, and for each rival the better of two settings. All three really draw 4K, and their text is equally sharp. Both scenes were written by KineLume's author and suit its design, the computer has a graphics card, and other programs were running: read this as one honest measurement, not as a verdict. The scenes and the script are in [bench/](bench).

## 4K

`--size 4k` draws every element, every frame of footage and every sample of 3D at 3840 × 2160. Nothing is enlarged on the way: stripes one pixel wide come out one pixel wide, from every kind of layer. A frame of 3D is the mean of many samples; each small tile of the picture gets as many as it needs, so blur and glitter come out clean and flat areas cost little. Materials have marks as fine as a pixel, so 4K shows more of the wood, not the same wood larger.

| Against a frame with 256 samples per pixel (five shots of [Twice Fired](films/twice-fired)) | Difference (higher is nearer) |
|---|---|
| KineLume in 4K | 46 to 51 dB |
| KineLume in 1080p, enlarged to 4K | 43 to 47 dB |

Heavy 3D takes its time: Twice Fired (113 s, 14 shots with 32 to 64 samples, fire and smoke) took 23 minutes in 4K, and [The Last Letter](films/last-letter) (55 s, painted) 12, while other programs used the same computer. FFmpeg's H.264 for 4K needs less than half the memory that x264 takes by itself, with the same picture.

## Caching

Photographs, scenes, meshes, the sound mix and the checks' verdicts are stored under `.kinelume/` by a hash of everything that shapes them. Change one scene and only that scene renders again, also when it gets longer. A damaged cache file is rebuilt, never trusted; two renders of one project at once are safe; a failed or cancelled render never damages an earlier output.

## Safety

Project code runs only in headless Chrome, never in Node (except a model file that you name with `--trust`). It can reach nothing but the run's own local server: other addresses, WebSockets and EventSources are refused and reported, and imports must stay inside the project. The threat model, and what is not protected (a render service needs container isolation), are in [SECURITY.md](SECURITY.md).

## Tests

```powershell
pnpm run typecheck
```

```powershell
pnpm test
```

259 tests: unit tests; every instrument in tune and every effect within its level; footage, 3D files and sounds from other programs, down to their pixels; pictures compared with Chrome's own rendering; output planning; security (imports, egress, the server); every output format decoded and checked for frames, colour tags, pixel colours and alpha; Kiln's solids by their volume and closedness; captions, transitions and footage; props, batch and the Node API; the preview, the MCP server and the command line driven from outside; the installed package in npm's layout; and the agent skill against the source. `pnpm run test:unit` runs only the ones that need no browser.

## Platforms

| | Status |
|---|---|
| Windows 11, NVIDIA GPU | Developed and tested |
| Windows, no GPU (`--gl software`) | The whole test suite passes here with WebGL on the processor; about 13 times slower |
| Linux, macOS | The whole test suite runs in CI with WebGL on the processor; 0.4 passed it on 22 December 2026. Not tried on a graphics card there |

## Not in this version

Distributed rendering, an embeddable player, a visual editor, HDR, transcription and text-to-speech (captions come from a file), a library of ready-made blocks, Remotion or HyperFrames project compatibility, live (changing) content inside a 3D screen texture. The music and effects have been checked by measurement, not by ear.

See [CHANGELOG.md](CHANGELOG.md) for what this release contains.

## Questions

**What is KineLume?** An open-source tool that turns a TypeScript file into a finished video. You write scenes in React and CSS, 3D models with its built-in modeler Kiln and music as code; it renders the file on your own computer.

**Is it a text-to-video AI model?** No. No AI model runs inside it: the video is exactly what the code says. An AI agent can write that code for you, using the bundled skill or the MCP server.

**Does it need a cloud or an account?** No. It renders on your machine with Chrome or Edge and FFmpeg, and sends nothing anywhere.

**How is it different from Remotion and HyperFrames?** It photographs each moving element once and composes the frames on the graphics card, and it has a 3D modeler and synthesised sound built in. Both of the others have cloud rendering and far more ready-made parts. The table above has the measurements.

**Can I use it commercially?** Yes, KineLume is Apache 2.0. GSAP, an optional extra, has its own licence.

**Which systems does it run on?** It is developed on Windows with an NVIDIA card. Linux and macOS are tested without a graphics card.

## Licences

KineLume is Apache 2.0. Its dependencies are listed in [NOTICE](NOTICE). **GSAP is free to use but not open source**; it is an optional peer dependency, only needed if your project imports it.
