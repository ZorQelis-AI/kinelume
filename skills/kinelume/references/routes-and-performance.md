# Choosing a route, and making renders fast

Contents: 1 Why routes matter · 2 The routes · 3 Rules of thumb · 4 Measured numbers · 5 4K and larger · 6 Cache and drafts · 7 When a render is slow

## 1. Why routes matter

KineLume's speed comes from photographing each moving element once and moving the photograph on the GPU. An element whose pixels change over time cannot be moved that way; it has to be drawn again for each changed frame. Where Chrome supports drawing an element into a canvas (HTML-in-canvas, Chrome 159 here), the compositor draws it straight into its texture: about 70 to 90 frames a second for a full-frame live layer on the reference machine. Elsewhere, and for layouts that depend on the window size (`vw`, `vh`, media queries), it is photographed instead: about 15 to 20 a second. Choosing the right route is still the main performance decision.

## 2. The routes

| Need | Use | Cost per frame |
|---|---|---|
| Something enters, leaves, moves, scales, fades, blurs, wipes | `Motion`, `Words`, `Stagger`, `enter` / `exit` / `animate` | GPU only: the cheapest |
| A bar growing, a dot travelling, a drifting layer | `Motion` with `animate` (or `enter="reveal"`) | GPU only |
| Text typed out, a counter, a chart drawn from a formula | `Live` (function of `time`) | drawn again on each changed frame |
| Complex choreography inside one element | `Gsap` | same |
| An existing HTML/CSS/JS page | `HtmlClip` | same, for the whole frame unless sized |
| Footage | `Video` | same |
| Depth, objects, product shots, device screens | `Scene3D` | GPU only |
| Backgrounds, particles | `Backdrop`, `Particles` | GPU only |

## 3. Rules of thumb

- Default to `Motion`. Reach for `Live` only when the pixels truly change.
- Keep live elements small: the photograph is the element's own rectangle. A 800 x 440 code window costs far less than a full-frame live layer. Never wrap a whole page in one `Live`.
- Split static from live: put the title in a `Motion` and only the typing area in a `Live`.
- Elements that are live only for part of the scene still cost until the pixels stop changing: unchanged frames are not drawn again.
- `Captions` are photographs, one or two per word at most: minutes of them cost next to nothing.
- Size live layouts in pixels or percentages, not `vw` and `vh`: a layout that depends on the window size is photographed, which is about five times slower.
- `KINELUME_LIVE=screenshot` forces photographs (to compare, or to work around a Chrome problem); `KINELUME_LIVE=canvas` makes it an error when live elements cannot be drawn in the canvas.
- 3D, bars, wipes, reveals, staggers and sound are free by comparison; prefer them.
- `Gsap` is for choreography you cannot express otherwise (path drawing, text morphs). Build the timeline in `build(root)` and return it; KineLume pauses and seeks it.

## 4. Measured numbers

Reference machine: RTX 5060 Ti, 16 threads, Windows 11, Chrome 159, hardware H.264. Other programs ran at the same time, so expect plus or minus 20%.

| Scene (10 s of 1080p at 30 fps) | Time from command to file |
|---|---|
| Elements moving over steady content | about 4 s |
| Content changing every frame (one full-frame live layer) | about 4.5 s drawn in the canvas; 20 s and more photographed |
| A 52 s film with small live elements and two 3D scenes, as a draft | 12.5 s from an empty cache, 1.5 s when nothing changed, about 6 s after an edit to one scene |

Scenes without live elements render at 70 to 240 frames per second, and live layers drawn in the canvas at about 70 to 90; photographed live layers are bounded by the screenshot rate.

## 5. 4K and larger

`--size 4k` (or `720p`, `1080p`, `1440p`, `8k`) renders a video at that size, whatever size it was designed in: text, photographs, footage and 3D are drawn at that size, not enlarged. `--scale 2` is the same thing as a factor. Do not design in 3840 pixels; design at 1080p and choose the size when rendering.

- **Every sample is drawn at the full size.** A frame of 3D is the mean of `samples` pictures, each as large as the finished frame. `samples` is what a tile of the picture gets at first; where they do not yet agree (blur, glitter, thin bright edges, fast motion) it gets up to twice as many, and where they agree early it stops early. So a still, sharp area costs little and a difficult one comes out clean.
- **Materials have detail down to the pixel.** `finish.surface` adds marks as fine as the picture can show, so 4K shows more of the wood, not the same wood larger. `fine: 0` turns them off, `fine: 2` doubles them.
- **Never enlarge a smaller file** with FFmpeg or an editor: it has the size of 4K and the detail of 1080p, and platforms compress it like the soft picture it is. `skills/kinelume/scripts/verify.mjs` says `enlarged` when a file is one.
- **Encode once.** The file KineLume writes is the master: at 4K it is made at a constant high quality (about 15 to 25 Mbit/s for film-like pictures). For the best that 8-bit video can hold, `--crf 14`. A second encode of that file loses detail that no player can bring back.
- What makes 4K look soft although it is real: a wide `aperture` (whatever is out of focus has no 4K detail; at 4K the same blur looks wider, so 0.02 to 0.04 is plenty), strong `grain`, pictures and footage smaller than the place they fill, and heavy `glow` over fine lines.
- **It fits the card.** KineLume counts what it has on the graphics card, lends buffers and shadow maps from scene to scene, and opens a second browser only when there is room.
- **It goes on.** When the card gives up in the middle (another program took its memory, a driver was reset), a fresh browser continues with the next frame. A render that says it opened a fresh browser is complete; nothing has to be done.
- A look costs the same at any size, so work with `--draft`, look at a few stills with `--size 4k`, and render 4K once.
- `KINELUME_SAMPLES=all` gives every tile every sample, to compare (about twice as slow, and no difference to see); `KINELUME_FREE_GPU_MB=3000` tells KineLume to use no more than that.

## 6. Cache and drafts

- Photographs, encoded scenes, meshes, the finished sound mix and the checks' verdicts are cached under `.kinelume/` next to the project file, keyed by content. A scene keeps its cache when others before it change length; a scene longer than 15 s is kept in pieces of about 10 s, so a stopped render resumes. Changing one scene re-renders only that scene (and the next one, when it transitions from it). A damaged cache file is rebuilt, never trusted.
- Scenes with live elements, and scenes that transition out of one, are re-rendered whenever project code changes, because their pixels depend on code.
- Use `--draft` (half size) for every look; it is several times quicker. Render full size only when the draft is right.
- `kinelume clean video.tsx` deletes the cache. It is safe at any time; the next render is slower once.
- Two renders of the same project at once are safe (each has its own scratch folder), but they compete for the GPU.

## 7. When a render is slow

1. `kinelume info video.tsx` lists live planes per scene. Many or large live planes are the cause nine times out of ten.
2. Shrink or remove live elements; replace typing with `Words` or a `reveal` where the effect allows.
3. Lower `samples` on 3D scenes (8 to 6), and use `--motion-blur` only on the final render.
4. `--encoder ffmpeg` is slower than the browser's hardware encoder; leave `auto`.
5. `--workers` is the number of browsers that draw live content side by side; it starts a second one only when there are two or more live scenes (or pieces of a long one) and at least 300 live frames to draw. More than 2 seldom helps: the graphics card's encoder is shared.
6. Close other heavy programs: the GPU and CPU are shared.
