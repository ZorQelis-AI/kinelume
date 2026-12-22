# KineLume architecture (0.4)

How the code is organised, what each part promises the others, and where to extend it. `DESIGN.md` explains why the engine works this way; this file is the map and the contracts.

## 1. Lifecycle of a render

```text
video.tsx
   │  bundle (esbuild, Node)            imports kept inside the project root          engine/bundle.ts
   ▼
stage.js + compositor.js + prelude.js   (per run, in .kinelume/runs/<id>/build)
   │  serve (127.0.0.1, token, CSP)                                                    engine/server.ts
   │  launch two Chromes: stage (layout) and compositor (GPU)                          engine/browser.ts, page.ts
   ▼
STAGE page ── mount(props) ─ collect ─▶ RawDocument ─ resolveDocument ─▶ VideoDoc     stage/runtime.tsx, shared/timeline.ts
   │                                                                                    (props: schema, calculate)
   │  keys: every photograph, mesh, world and scene gets a name made of all that        engine/session.ts
   │  shapes it. Nothing is drawn yet: opening ends here.
   ▼
for each scene whose key is not in the cache, when it is first needed:
   │  meshes for <Mesh> (CPU, cached); worlds and Kiln models build in the page         engine/model.ts, kiln/*
   │  photographs of still planes: drawn in the compositor through HTML-in-canvas,      engine/session.ts (photographScene)
   │  or screenshots of the stage page (PNG, cached by content)
   ▼
COMPOSITOR page ── loadScene ── per frame: planes + backdrops + particles + 3D + effects ── unloadScene     compositor/*
   │  live planes: drawn into their textures by a copy of the stage page in the         compositor/live.ts
   │  compositor, only when they change; else photographed (1–8 tabs)                   engine/session.ts (capture*)
   ▼
segments (one per scene, several for a long one, cached by content)                     engine/output.ts plans, sinks.ts writes
   ├─ H.264 via the browser's encoder: GPU → I420 (BT.709, limited) → .h264
   └─ anything else: I420 or RGBA → FFmpeg (codec, alpha, quality) → .mkv
   ▼
join (bytes or concat list) ─▶ + soundtrack (mixed on a thread meanwhile, cached) ─▶ final file (written beside, renamed)
                                 audio/*                                                engine/finish.ts
```

`check` draws single frames and measures them (`checks/checks.ts`), remembering its verdict per scene. `still` and `sheet` draw frames. `preview` hands drawn frames to a page and follows edits (`engine/preview.ts`, `preview/*`). `model` builds one Kiln model and draws it from six sides with the same renderer, without a stage page (`engine/modelview.ts`).

## 2. Modules

| Module | Runs in | Owns | Depends on |
|---|---|---|---|
| `index.ts`, `authoring/*` | browser (bundled with the project) | the authoring API: components write `data-kl` markers; `defineVideo`, props types | React |
| `stage/prelude.ts` | browser, before project code | the render clock (time, randomness, animation frames) | nothing |
| `stage/runtime.tsx` | browser | mounting with props, reading the page into a `RawDocument`, isolating planes for photographs | authoring, shared |
| `shared/*` | both | the document types, animation values, timing and cue resolution, format limits, captions | nothing |
| `engine/paths.ts` | Node | where KineLume and its dependencies are | Node |
| `engine/bundle.ts` | Node | building the pages; import containment; build errors as findings | esbuild |
| `engine/server.ts`, `uplink.ts` | Node | the loopback server: what pages may load (byte ranges included) and write | Node |
| `engine/browser.ts`, `page.ts` | Node | finding, launching and closing Chrome with a profile of its own; offline and GL flags; pages that reach only this machine | puppeteer-core |
| `engine/compositor.ts` | Node | the compositor page from outside: which scenes it holds, memory limits, calls into it | puppeteer-core |
| `engine/sinks.ts`, `finish.ts` | Node | where encoded frames go (the browser's encoder or FFmpeg); joining, sound, and the final file | output |
| `engine/preview.ts`, `preview/*` | Node; browser | the preview server and its page, and the messages between them (`protocol.ts`) | session, checks |
| `engine/modelview.ts` | Node | one Kiln model by itself: views, report, GLB | bundle, compositor |
| `engine/output.ts` | Node, pure | what a render produces and the FFmpeg arguments for it | nothing |
| `engine/session.ts` | Node | one open video: browsers, pages, caches, rendering, reloads and refreshes, cleanup | everything above |
| `engine/model.ts` | Node | solid modelling for `<Mesh>` shapes | manifold-3d, opentype.js, Kiln |
| `kiln/*` | browser (in worlds) and Node | `kinelume/kiln`: the modeler. `outline.ts`, `path.ts`, `text.ts` (2D), `form.ts` (3D), `sdf.ts` (soft shapes), `model.ts` (finishes, parts, models), `inspect.ts`, `glb.ts`; `kernel.ts` holds the geometry kernel and `mesh.ts` what needs none, also used by the compositor | three.js, manifold-3d (loaded by `ready()`), opentype.js (loaded by `typeface()`) |
| `compositor/*` | browser (GPU) | `main.ts` draws frames from scenes it loads and drops; `planes.ts` textures and clipping, `live.ts` elements drawn in the page, `encode.ts` the YUV conversion, the browser encoder and the uplink, `scene3d.ts` samples 3D scenes over lens and shutter, `optics.ts` turns their light into a picture, `sheet.ts` contact sheets | three.js |
| `world/*` | browser (GPU), bundled with a project's worlds | `kinelume/world`: the contract and building blocks for scenes written in three.js | three.js (the compositor's copy) |
| `audio/*` | Node | instruments (`voices.ts`), scores played (`perform.ts`), effects (`effects.ts`), mixing (`mix.ts`), loudness; `soundtrack.ts` runs it on a worker thread (`mixer.ts`) and caches the result | FFmpeg (decode, loudness) |
| `checks/checks.ts` | Node | findings from the document, the mix and drawn frames | session |
| `cli.ts`, `node.ts`, `mcp.ts` | Node | the three front ends: command line, library, agent server | session, checks, output |

Dependencies point downwards: front ends → session → (bundle, server, browser, output, model, audio) → shared. Browser-side modules never import Node modules.

## 3. Contracts

### Session (`engine/session.ts`)

- **Ownership.** A `Session` owns two Chrome processes, a local server, its FFmpeg child processes, a per-run scratch folder and any temporary outputs. `close()` releases all of them, is idempotent, and is also called on SIGINT and SIGTERM.
- **Opening is cheap; making is lazy.** `Session.open` lays the video out and works out the key of everything it is made of. Photographs, worlds, sound and segments are made when they are first needed. A still loads one scene; a render of an unchanged video loads none.
- **Opening.** `Session.open(entry, options)` either returns a ready session or throws, having released everything. Problems inside a world or a model show when its scene is first built: the call that needs the scene throws them as findings, and `check` lists them. Problems with the video throw `SessionError` with findings (`build`, `import-outside-project`, `invalid-props`, `script`, `model`, `gpu`, `invalid-value`...). Problems with the machine (no Chrome, no FFmpeg) throw a plain `Error`.
- **Concurrency.** One session does one thing at a time: do not call `render`, `png` or `draw` concurrently on the same session. Several sessions in one process, and several processes on one project, are safe: shared cache files are content-addressed and written atomically, scratch files are per run.
- **Reloading.** `reload(props)` keeps the bundle, browsers and caches and loads the video again with other props (or another `scale`); `refresh()` bundles the project's files again first, and leaves the session as it was when they do not compile. If loading itself throws, the session has no pages: reload, refresh or close it.
- **Cancelling.** `render(out, { signal })` checks the signal between frames and steps of 30 frames. On abort it stops the browser encoder, kills FFmpeg, deletes partial segments and the temporary output, and rejects with the signal's reason. The session stays usable. An earlier file at `out` is never touched.
- **Progress.** `onProgress({ frames, total, scene, cached })` is called after each step; `frames` only grows and ends at `total`.
- **Live elements and encoder.** `resolveLive()` says how live elements will be drawn and `resolveEncoder()` what will encode; both are worked out on first use, and the encoder's answer is kept for this browser, size and GL mode.
- **Side by side.** When a lot of live content has to be drawn, other browsers take scenes from the end of the list (`workers`).

### Output planning (`engine/output.ts`)

- `planOutput(file, request)` is pure and throws `OutputError` for anything impossible. Its `key` names everything that changes encoded bytes and is part of every segment's cache key.
- H.264 without `--crf` or alpha goes through the browser; everything else through FFmpeg with RGBA input. Raw frames travel over a WebSocket to the session's server (`engine/uplink.ts`; HTTP bodies pass through request interception, which is slow), one at a time while the next frame is drawn; opaque 4:2:0 output gets I420 converted on the GPU, everything else RGBA. Every path writes BT.709 limited range.

### The cache (`.kinelume/`)

| Entry | Key includes |
|---|---|
| `cache/planes/<key>.png` | the scene's own markup and styles (not its place in the video), hashes of every project file it refers to, the plane, its capture scale, the draft scale, the engine version |
| `cache/<key>.mesh` | the shape description, the modelling library, the font files it uses |
| `cache/worlds/<key>.json` | which project files a scene's worlds and models loaded, so that its key is known without building it |
| `cache/footage/*` | footage converted for the browser, by file, size, time and treatment |
| `cache/audio/*` | music by its score and length; the finished mix by every sound, its file and its place; the mix as AAC or Opus |
| `cache/checks/<key>.json` | a scene's pictures and the version of the checks: its findings |
| `cache/encoder-<key>.json` | browser, size, frame rate and GL mode: what the encoder probe found |
| `segments/<key>.{h264,mkv}` + `.json` | the scene (and the one it transitions from) as data without its position, their markup keys, meshes, worlds and the files those loaded, scale, motion blur, encoder, output plan, GL mode, the compositor code; for scenes with live elements also the stage code and the props |

A file is trusted only with its sidecar or a valid header; damaged files are rebuilt. `kinelume clean` deletes the folder.

### Errors and findings

- A finding is `{ level, code, scene?, element?, time?, message, fix? }`. Every code is documented in `skills/kinelume/references/findings.md`; a test fails if one is not.
- Front ends report findings; with `--json` the command line always prints JSON. Exit codes: 0 done, 1 the video has errors or rendering failed, 2 the command line is wrong.

## 4. Extension points

| To add | Where | Notes |
|---|---|---|
| A component | `authoring/components.tsx` (or your own React component built from `Motion`, `Live`, `Gsap`, `HtmlClip`) | Anything inside `Motion` is photographed once; anything that changes its pixels must be `Live`, `Gsap`, `HtmlClip` or a CSS animation |
| A transition | in a project: `{ type: 'glsl', glsl }`. In KineLume: `compositor/shaders.ts` and `TRANSITIONS` in `shared/timeline.ts`, in the same order | The skill tests require every name to be documented; `tests/looks.test.ts` draws each one |
| A backdrop or particle style | `compositor/shaders.ts` and the name lists in `shared/timeline.ts` and `compositor/main.ts` | The same |
| An output format or codec | `engine/output.ts` (`ALLOWED`, `segmentEncoder`, `finalArgs`) | Add a case to `tests/output.test.ts` and `tests/formats.test.ts` |
| A check | `checks/checks.ts` | Add its code to `findings.md` |
| A tool for agents | `mcp.ts` (`TOOLS`, `call`) | Tools return findings as results, not protocol errors |
| A front end (a server, a queue worker) | `kinelume/node` | `Session` with `reload` for many props; `AbortSignal` for timeouts |
