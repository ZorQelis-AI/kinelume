# Design: how to make a video that does not look generated

Contents: 1 The problem · 2 Before you design: a spec in numbers · 3 Four ready directions · 4 Inventing a direction · 5 Type · 6 Layout and density · 7 Colour · 8 Motion language · 9 3D art direction · 10 Content · 11 Plans by video type · 12 Review checklist

## 1. The problem

Most generated videos look the same: a dark background with a purple-to-teal gradient, frosted-glass cards, a gradient-filled headline, glowing orbs, floating bokeh and confetti, centred text with a letter-spaced "kicker" above it. It is the default, so it communicates nothing about the subject and viewers read it as unconsidered. A user who sees it will reject the whole video.

Treat these as banned unless the brief calls for them by name:

- gradient headline text, gradient backgrounds, `aurora` and `neon` themes left as they are
- frosted glass or translucent cards, glows, bloom as decoration, neon outlines
- bokeh, dust and confetti particles used as filler
- the same rounded card repeated three across with an icon on top
- abstract "tech" decoration with no content (orbs, swirls, rings that mean nothing)
- stock phrases ("Unlock the power of", "Seamless", "Next-generation")

Do instead: decide what the video is about, find what is true and specific, and let a deliberate visual system carry it. Show real things: the real code, the real output, the real numbers, the real product screen, the real logo. Draw only what has no source. Interpret the subject (a framework for programmable video became a printed spec sheet with a play-button disc) instead of dressing it.

## 2. Before you design: a spec in numbers

Write `STORYBOARD.md` before any code. Turn every adjective into a number or a name; "clean and modern" is not a spec.

```
Direction   print (paper #efebe2, ink #0f0f0d, accent #e5380c)
Type        Space Grotesk 700 display 104/330 px, tracking -0.05em; Inter 400 body 34 px; mono caption 24 px
Grid        1920x1080, margins 96 px, 2 px rules, one accent block per scene
Motion      outExpo entrances 0.7 s, wipes 0.6 s, no particles, no glow
Sound       score.ts: 5/4 at 150 (bars of 2 s), marimba, bass, strings; all together at 28 s when the lens lines up
Banned      gradients, glass, bokeh, confetti, glow

| # | scene | s | on-screen words (final copy) | visual | motion | sound |
|---|-------|---|------------------------------|--------|--------|-------|
| 1 | open  | 6 | "KineLume" / "Video, written as code." | 3D disc + triangle | reveal at 2.4 s | swell -> boom |
```

Write the final on-screen copy in the table. Short, concrete, with numbers; if the user gave copy, use theirs unchanged. If they did not, write it, and mark it as drafted by you.

## 3. Four ready directions

Each is a `theme.ts` and a `style.css` in `templates/directions/<name>/`, sharing one class vocabulary (`page label title display lede points point cta`) so swapping the look means copying two files over the starter's. All four pass the checker with the starter. Start from one, then adapt it to the subject (colour, type scale, one signature device); do not ship it untouched if the user has a brand.

| Direction | Palette | Type and structure | Use for |
|---|---|---|---|
| `print` | paper `#efebe2`, ink `#0f0f0d`, vermilion `#e5380c` | grotesque display, mono captions with a square marker, 2 px rules, a disc as the one graphic | launches, manifestos, developer tools, editorial brands |
| `mono-night` | `#0b0c0d`, off-white `#ecebe6`, ice blue `#7fd4ff` | tight grotesque, mono labels with `//`, 1 px hairlines and a faint column grid | technical products, APIs, security, data tooling |
| `poster` | cobalt `#1f3cff`, off-white `#f6f1e6`, yellow `#ffd400`, black `#0d0d0d` | huge type with hard shadows, thick black outlines, offset block shadows | consumer, events, music, anything loud and friendly |
| `soft-studio` | warm gray `#e9e6e1`, navy `#1c2330`, blue `#2a5cf0`, white cards | soft shadows, round corners, pill labels, three cards across | product tours, apps, calm brand films |

Finished films in KineLume's own folder show how far one idea can carry. `examples/`: `showcase` (a pipeline told as an optical bench), `first-light` (each light leads to the next), `descent` (one fall, one sentence, one number that counts), `astra` (large shapes for a tall screen). `films/`: `lighthouse` (one model built call by call), `hundred` (a template and the 100 films it really made), `marbles` (picture and sound from one list of notes), `race` (a film that shows its own render). Read a `STORYBOARD.md` and its `video.tsx` for the method, not to copy the look. What they share: one idea that fits in a sentence, copy that reads as one sentence across the scenes, one source of light in each shot, and numbers on screen that were measured.

Each direction's sound and 3D stance, so picture and sound agree:

| Direction | Music | 3D materials and light | Transitions |
|---|---|---|---|
| `print` | 120 bpm, `soft`: plucked strings, upright bass, a dry snap | matte, `soft` lighting, paper-white pedestal, ink and accent objects | `wipe`, `push` |
| `mono-night` | 112 bpm, `deep`: sub, a dark pulse, one bell | matte dark objects, one blue accent object, `studio` lighting | hard cuts and short `wipe` |
| `poster` | 124 bpm, `bright`: claps, brass stabs, cowbell | flat-colour matte blocks, strong shadows | `push`, `zoom` once |
| `soft-studio` | 100 bpm, `soft`: felt piano, vibraphone, warm pad | pastel matte (clay) objects, soft shadows, a little depth of field | `fade`, `push` |

## 4. Inventing a direction

When the brief has a brand or a mood none of these fit, build one on purpose with six decisions:

1. **Palette: three colours plus neutrals.** One ground, one ink, one accent. The accent covers under about 10% of the frame. Check contrast with numbers (section 7).
2. **Type pairing.** One display voice and one text voice, plus mono if there is code or data. Bundled: Space Grotesk (display), Inter (text). Others by `@font-face` from the project; mind the licence.
3. **One structural device** repeated everywhere: hairline rules, a caption bar, framed boxes, colour blocks, a baseline grid.
4. **One signature motion**: wipes, mask reveals, slow pushes, bouncy pops. Never all of them.
5. **A stance on depth and texture**: flat, or soft shadows, or matte 3D. Grain 0.025 to 0.04 keeps flat colour from looking like a slide. Bloom 0 unless light is the subject.
6. **A sound that matches**: tempo and tone (sound.md section 6).

Name the direction, write its tokens into `theme.ts` and `style.css`, and use only those.

## 5. Type

Video is read at a glance, on a phone as often as a monitor: bigger and fewer than web.

| Role | Size at 1080p | Notes |
|---|---|---|
| Hero title | 200 to 330 px | tracking -0.05 to -0.065em, line-height 0.86 to 0.95 |
| Headline | 90 to 120 px | tracking -0.04em, line-height 1.0 |
| Body / lede | 34 to 44 px | line-height 1.35 to 1.45; at most about 60 characters a line |
| Caption / label | 24 to 30 px | mono, uppercase, tracking 0.08 to 0.14em |

- Never below 22 px at 1080p (the checker warns `text-small`; it scales with resolution).
- Width estimate to avoid overflow: about 0.5 x font-size per character for bold grotesques (0.6 for mono). A 10-character title at 210 px is about 1050 px wide. Set display text by the longest real string: a 5-letter name can go to 320 px or more (the starter's `.title` reads `--title-size`).
- Hierarchy by size and weight first, colour second. At most two families plus mono.
- Tabular numerals (`font-variant-numeric: tabular-nums`) for anything that counts or lines up.
- Break lines on meaning, not at the container width: set a `width` so the break falls where you want ("Write the scene. / Not the pixels.").

## 6. Layout and density

- Margins at least 96 px on 1920 (the checker warns inside 3.5%: 67 px at the sides, 38 px at the top and bottom). Vertical 1080x1920: apps cover the top, the bottom and the right edge (see "Two shapes" below).
- One focal point per scene; let it land before the next thing moves. Two columns (copy left, evidence right) or one big statement beat any grid of equal cards.
- Align to a few shared edges. Use whitespace deliberately; an empty third of the frame is fine when the rest is sharp.
- **Two shapes from one film.** Asked for 16:9 and 9:16, write one `video.tsx` with a `vertical` prop: `calculate: ({ vertical }) => (vertical ? { width: 1080, height: 1920 } : {})`, a `@media (max-aspect-ratio: 1/1)` block in the CSS for the type, and `vertical` passed on to worlds and cameras. Then `render --props '{"vertical":true}'`. Reframe, do not crop: in the tall cut the words go above, the subject below and nearer, side-by-side things are stacked, and long lines break earlier. Keep words inside x 120 to 888 and y 288 to 1248 of 1080x1920: the area that TikTok, Reels and Shorts all leave free. Check and look at both cuts.
- Real density: a scene of three well-sized elements reads better than ten small ones. Fewer, larger, closer to the edge of what fits.
- Position with flex, grid or absolute coordinates. Remember static content in a Layer draws under Motion elements.
- Words over a 3D scene or footage: keep a calm part of the picture free for them (put it into the camera's framing, section 8 of three-d.md), and check it at the start and the end of the camera move. Where that is not possible, give the words a solid ground of their own (a block in the theme's colours), not a shadow or a dark gradient.
- Text must not collide: the checker reports `text-overlap`, `text-clipped`, `text-offscreen`. Collisions between text and a 3D object are not detected: look at the stills.

## 7. Colour

- Text under 36 px needs contrast 4.5:1 against what is behind it; 36 px and larger needs 3:1. The checker measures the rendered frame (against the element's own fill) and reports `contrast`; below 2:1 is an error.
- Accent colour as large text needs checking: vermilion `#f23f12` on paper is about 2.9 to 3.0:1 (borderline, the checker warns), `#e5380c` is about 3.6:1 (passes). Put dark text on a bright accent fill (`#0d0d0d` on vermilion, yellow or ice blue) and white on a deep blue.
- Compute before choosing: relative luminance L = 0.2126 R + 0.7152 G + 0.0722 B on linearised sRGB; ratio = (L1 + 0.05) / (L2 + 0.05) with L1 the lighter.
- Muted text still needs 4.5:1: `#3b3a34` on paper, `#a3a39b` on near-black.
- Avoid pure `#000` and `#fff` as flat grounds; warm paper and soft black photograph better. Keep the accent for the thing that matters.

## 8. Motion language

- One ease for entrances (`outExpo`), one for camera (`inOutCubic`), a spring only for deliberate pops.
- Move one group at a time; stagger items 0.06 to 0.12 s (0.35 to 0.5 s for big cards).
- Wipes and pushes for editorial looks; slow scale pushes (1 to 1.04 over the scene) for stills that must breathe; no endless loops of floating shapes.
- Give the camera something to do in 3D scenes (a slow orbit of 40 to 60 degrees over the scene).
- Enter with intent: a title reveal (`enter="reveal"` plus `animate={{ y: tween(60, 0, ...) }}`) is stronger than a plain fade.
- Motion blur (`--motion-blur 4`) at render time adds filmic smoothness to fast moves for little cost.

## 9. 3D art direction

- Treat it as a product photo: 3 to 5 objects, one hero, a ground that catches shadows, a slow orbit, a little depth of field (`aperture` 0.03 to 0.07, `samples` 6 to 8).
- Matte materials in the theme's colours for print, soft and poster looks; metal reflects a small built-in studio (bright under `soft`, dark under `neon`) so judge it on a still; glass only refracts other 3D objects, not the page.
- Compose against the copy: keep the 3D on one side, push it there by moving the camera `target` (three-d.md), and never let objects sit behind text.
- Rotating flat shapes (an extruded logo) look like a slab when edge-on: keep them within about 30 degrees of face-on, or spin them only briefly.
- Put real HTML on screens (`<Layer texture>` + `material.screen`): a real UI beats a gradient rectangle.

## 10. Content

- Use the user's facts, copy, logo and screens. Never invent statistics, customers, quotes or logos. If a number is needed and none was given, leave it out or ask.
- Numbers on screen come with their provenance in a small caption ("10 s of 1080p30, best of three runs, one machine"). State limits where they matter; one honest caveat builds more trust than a flawless claim.
- Show the mechanism: typed code (`CodeWindow`), command output (`Terminal`), charts from real data (`Bars`), a real UI on a 3D screen. See templates/recipes.
- Copy: short, concrete, active. Verbs and nouns, numbers, no filler adjectives. One idea per line.
- Do not narrate with a synthetic voice or add captions unless asked; KineLume has no text-to-speech.

## 11. Plans by video type

- **Launch film (30 to 60 s)**: hook (name + promise) -> the problem or the idea -> how it works -> proof (real numbers, real UI) -> what it is for -> name and next step. Music with a drop at the proof or the 3D scene.
- **Explainer (45 to 90 s)**: one question, one answer in steps; each step a scene with one diagram or demo; recap on the last frame.
- **Data video (20 to 45 s)**: the headline finding first, then the chart that proves it, then the caveat; bars and counters from real numbers.
- **Social vertical (15 to 30 s)**: `width: 1080, height: 1920`; text 56 px or more, one idea per scene, hook in 2 s, key content within the central 80%; shorter scenes (2 to 4 s).
- **Title card or loop (3 to 8 s)**: one strong composition, one move, a clean end frame.

## 12. Review checklist

Run it on real images (`kinelume sheet`, then `still --at <cue>` for each scene), not from memory. The checker covers contrast, overlap, size, margins and reading time; it does not judge taste.

1. Can I say in one sentence what each scene is for?
2. Is there one focal point, and does the eye start there?
3. Hierarchy: title, then support, then caption, clear at thumbnail size?
4. Are margins even and nothing touching an edge or the sheet's rules?
5. Is the palette within three colours plus neutrals, with the accent used sparingly?
6. Is any banned element present (gradient text, glass, bokeh, glow, generic cards)?
7. Is every number and claim true, sourced and labelled?
8. Does every scene hold long enough to read (0.25 s a word)?
9. Do motion and sound share one voice, and do the sounds land on the picture?
10. Does the first 3 seconds show the subject, and the last frame work as a still?
