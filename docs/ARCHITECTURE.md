# KineLume architecture (0.3)

How the code is organised, what each part promises the others, and where to extend it. `DESIGN.md` explains why the engine works this way; this file is the map and the contracts.

## 1. Lifecycle of a render

```text
video.tsx
   │  bundle (esbuild, Node)            imports kept inside the project root          engine/bundle.ts
   ▼
stage.js + compositor.js + prelude.js   (per run, in .kinelume/runs/<id>/build)
   │  serve (127.0.0.1, token, CSP)                                                    engine/server.ts
   │  launch two Chromes: stage (layout) and compositor (GPU)                          engine/browser.ts
   ▼
STAGE page ── mount(props) ─ collect ─▶ RawDocument ─ resolveDocument ─▶ VideoDoc     stage/runtime.tsx, shared/timeline.ts
   │                                                                                    (props: schema, calculate)
   │  bake: photograph each still plane once (PNG, cached by content)                 engine/session.ts (bake)
   │  models: <Mesh> shapes built on the CPU (cached); Kiln models build with their     engine/model.ts, kiln/*
   │  world in the compositor page
   ▼
COMPOSITOR page ── setup(doc) ── per frame: planes + backdrops + particles + 3D + effects     compositor/*
   │  live planes: drawn into their textures by a copy of the stage page in the        compositor/main.ts (drawLive)
   │  compositor (HTML-in-canvas), only when they change; else photographed (1–8 tabs)  engine/session.ts (capture*)
   ▼
segments (one per scene, cached by content)                                            engine/output.ts plans them
   ├─ H.264 via the browser's encoder: GPU → I420 (BT.709, limited) → .h264
   └─ anything else: RGBA → FFmpeg (codec, alpha, quality) → .mkv
   ▼
join (bytes or concat list) ─▶ + soundtrack (synthesised, mixed, loudness-matched) ─▶ final file (written beside, renamed)
                                       audio/*                                         engine/session.ts (render)
```

`check` runs the same pipeline up to the compositor, then measures drawn frames (`checks/checks.ts`). `still` draws one frame. `preview` serves drawn frames to a page.

## 2. Modules

| Module | Runs in | Owns | Depends on |
|---|---|---|---|
| `index.ts`, `authoring/*` | browser (bundled with the project) | the authoring API: components write `data-kl` markers; `defineVideo`, props types | React |
| `stage/prelude.ts` | browser, before project code | the render clock (time, randomness, animation frames) | nothing |
| `stage/runtime.tsx` | browser | mounting with props, reading the page into a `RawDocument`, isolating planes for photographs | authoring, shared |
| `shared/*` | both | the document types, animation values, timing and cue resolution, format limits | nothing |
| `engine/paths.ts` | Node | where KineLume and its dependencies are | Node |
| `engine/bundle.ts` | Node | building the pages; import containment; build errors as findings | esbuild |
| `engine/server.ts` | Node | the loopback server: what pages may load and write | Node |
| `engine/browser.ts` | Node | finding and launching Chrome, offline and GL flags | puppeteer-core |
| `engine/output.ts` | Node, pure | what a render produces and the FFmpeg arguments for it | nothing |
| `engine/session.ts` | Node | one open video: browsers, pages, caches, rendering, reloads, cleanup | everything above |
| `engine/model.ts` | Node | solid modelling for `<Mesh>` shapes | manifold-3d, opentype.js, Kiln |
| `kiln/*` | browser (in worlds) and Node | `kinelume/kiln`: the modeler (outlines, forms, booleans, normals, models, GLB); `kiln/mesh.ts` is its kernel-free core, also used by the compositor | three.js, manifold-3d (loaded by `ready()`) |
| `compositor/*` | browser (GPU) | drawing frames, effects, the YUV conversion, the browser encoder; `scene3d.ts` samples 3D scenes over lens and shutter, `optics.ts` turns their light into a picture | three.js |
| `world/*` | browser (GPU), bundled with a project's worlds | `kinelume/world`: the contract and building blocks for scenes written in three.js | three.js (the compositor's copy) |
| `audio/*` | Node | sound effects, music, mixing, loudness | FFmpeg (decode, loudness) |
| `checks/checks.ts` | Node | findings from the document, the mix and drawn frames | session |
| `cli.ts`, `node.ts`, `mcp.ts` | Node | the three front ends: command line, library, agent server | session, checks, output |

Dependencies point downwards: front ends → session → (bundle, server, browser, output, model, audio) → shared. Browser-side modules never import Node modules.

## 3. Contracts

### Session (`engine/session.ts`)

- **Ownership.** A `Session` owns two Chrome processes, a local server, its FFmpeg child processes, a per-run scratch folder and any temporary outputs. `close()` releases all of them, is idempotent, and is also called on SIGINT and SIGTERM.
- **Opening.** `Session.open(entry, options)` either returns a ready session or throws, having released everything. Problems with the video throw `SessionError` with findings (`build`, `import-outside-project`, `invalid-props`, `script`, `model`, `gpu`, `invalid-value`...). Problems with the machine (no Chrome, no FFmpeg) throw a plain `Error`.
- **Concurrency.** One session does one thing at a time: do not call `render`, `png` or `draw` concurrently on the same session. Several sessions in one process, and several processes on one project, are safe: shared cache files are content-addressed and written atomically, scratch files are per run.
- **Reloading.** `reload(props)` keeps the bundle, browsers and caches and loads the video again with other props. If it throws, the session has no pages: close it.
- **Cancelling.** `render(out, { signal })` checks the signal between frames and steps of 30 frames. On abort it stops the browser encoder, kills FFmpeg, deletes partial segments and the temporary output, and rejects with the signal's reason. The session stays usable. An earlier file at `out` is never touched.
- **Progress.** `onProgress({ frames, total, scene, cached })` is called after each step; `frames` only grows and ends at `total`.
- **Encoder.** The browser's H.264 support is probed in the background when the session opens; `resolveEncoder()` waits for it. `render` calls it; `still` and `check` never wait for it.

### Output planning (`engine/output.ts`)

- `planOutput(file, request)` is pure and throws `OutputError` for anything impossible. Its `key` names everything that changes encoded bytes and is part of every segment's cache key.
- H.264 without `--crf` or alpha goes through the browser; everything else through FFmpeg with RGBA input. Raw frames travel over a WebSocket to the session's server (`engine/uplink.ts`; HTTP bodies pass through request interception, which is slow), one at a time while the next frame is drawn; opaque 4:2:0 output gets I420 converted on the GPU, everything else RGBA. Every path writes BT.709 limited range.

### The cache (`.kinelume/`)

| Entry | Key includes |
|---|---|
| `cache/planes/<key>.png` | the scene's markup and styles, hashes of every project file it refers to, the plane, its capture scale, the draft scale, the engine version |
| `cache/<key>.mesh` | the shape description, the modelling library and font versions |
| `cache/audio/music-<key>.f32` | style, energy arc, length, theme sound |
| `segments/<key>.{h264,mkv}` + `.json` | the scene (and the one it transitions from) as data, their markup keys, meshes, scale, motion blur, encoder, output plan, GL mode, the compositor code; for scenes with live elements also the stage code and the props |

A file is trusted only with its sidecar or a valid header; damaged files are rebuilt. `kinelume clean` deletes the folder.

### Errors and findings

- A finding is `{ level, code, scene?, element?, time?, message, fix? }`. Every code is documented in `skills/kinelume/references/findings.md`; a test fails if one is not.
- Front ends report findings; with `--json` the command line always prints JSON. Exit codes: 0 done, 1 the video has errors or rendering failed, 2 the command line is wrong.

## 4. Extension points

| To add | Where | Notes |
|---|---|---|
| A component | `authoring/components.tsx` (or your own React component built from `Motion`, `Live`, `Gsap`, `HtmlClip`) | Anything inside `Motion` is photographed once; anything that changes its pixels must be `Live`, `Gsap`, `HtmlClip` or a CSS animation |
| A transition, backdrop or particle style | `compositor/shaders.ts` and the name lists in `shared/timeline.ts` and `compositor/main.ts` | The skill tests require every name to be documented |
| An output format or codec | `engine/output.ts` (`ALLOWED`, `segmentEncoder`, `finalArgs`) | Add a case to `tests/output.test.ts` and `tests/formats.test.ts` |
| A check | `checks/checks.ts` | Add its code to `findings.md` |
| A tool for agents | `mcp.ts` (`TOOLS`, `call`) | Tools return findings as results, not protocol errors |
| A front end (a server, a queue worker) | `kinelume/node` | `Session` with `reload` for many props; `AbortSignal` for timeouts |
