# Rendering, verifying and delivering

Contents: 1 The render sequence · 2 Formats, quality and transparency · 3 Verifying the file · 4 The share copy · 5 Revising · 6 What to tell the user · 7 Housekeeping

## 1. The render sequence

```
kinelume check video.tsx --json                  # 0 errors, every warning resolved
kinelume sheet video.tsx -o out/sheet.png        # look at it (open the image)
kinelume still video.tsx --at <cue> -o out/a.png # look at the risky moments
kinelume render video.tsx --draft -o out/draft.mp4
node <skill>/scripts/verify.mjs out/draft.mp4 --expect-duration <s>
kinelume render video.tsx --motion-blur 4 -o out/final.mp4
node <skill>/scripts/verify.mjs out/final.mp4 --expect-duration <s> --expect-size 1920x1080 --expect-fps 30 --share --max-mb 25
```

- `--draft` renders at half size and is the default way to iterate; the structure, timing, cues and sound are identical to the full render.
- `--motion-blur 4` (1 to 32) averages sub-frames for filmic motion; it costs GPU time only. Leave it out for crisp UI-style motion or when time matters.
- `--size 4k` renders a video at 3840 pixels, whatever size it was designed in; everything is drawn at that size. When the user asks for 4K, render it so, never by enlarging a 1080p file (routes-and-performance.md section 5), and give `verify.mjs` `--expect-size 3840x2160`.
- `render` runs the checks first and stops on errors. After a clean `check` use `--no-check` to skip that step. `--force` renders despite errors: only to show the user a known problem.
- Output defaults to `out/video.mp4` beside the project file. A path given with `-o` is relative to the folder the command runs in, as usual: run from the project folder, or two projects' `-o out/draft.mp4` overwrite each other. A render is written beside its destination and renamed into place, so a failed or stopped render never damages an earlier file.
- Progress prints per scene. A first render builds caches; later ones skip unchanged scenes ("cached").
- The default file is H.264 (hardware-encoded when available) with AAC audio when there is any, tagged BT.709 limited range like any other video. The browser's encoder works at a constant, high quality, so the size follows the picture: a graphic video takes about 5 to 7 Mbit/s in 1080p and 10 to 20 in 4K, moving 3D more. `--bitrate 6M` sets a size instead, `--crf 20` (FFmpeg's x264) is usually smaller at the same look.
- On a terminal a progress line shows frames done; `--json` prints a result object (`out`, `format`, `codec`, `frames`, `seconds`, `stats`, `timings`) instead.

## 2. Formats, quality and transparency

The format follows the `-o` extension, or `--format`. Every format renders scene by scene and reuses unchanged scenes from the cache.

| `-o` | Video | Audio | Notes |
|---|---|---|---|
| `.mp4` | H.264 (default), `--codec h265`, `av1`, `vp9` | AAC | the default; H.264 without `--crf` uses the browser's (hardware) encoder, the rest FFmpeg |
| `.mov` | H.264, `--codec h265`, `--codec prores` (422 HQ) | AAC | `--transparent` gives ProRes 4444 with alpha, for editors |
| `.webm` | VP9 (default), `--codec av1` | Opus | `--transparent` gives VP9 with alpha, for the web |
| `.mkv` | any of h264, h265, vp9, av1, prores | AAC | |
| `.gif` | GIF with a palette made from the whole video | none | `--transparent` keeps 1-bit transparency |
| a folder with `--format png`, or `name.png`, or `frames/%04d.png` | one PNG per frame, numbered from 0 | none | `--transparent` keeps full alpha |

- `--transparent` draws on a transparent background: leave out `Backdrop` (it is opaque) and the theme background is not painted. Effects (grain, bloom, vignette) apply to the visible pixels. Contrast is checked against the theme's `bg` colour, the only background the video names; say so when you deliver an overlay. MP4 and H.264 cannot carry alpha, and the command refuses before rendering.
- `--crf N` sets constant quality for FFmpeg's encoders (lower is better and larger): H.264 0 to 51 (default 18), H.265 0 to 51 (default 22), VP9 and AV1 0 to 63 (default 30 and 32); above 1440p each default is 3 lower. For a 4K master `--crf 14` keeps what 8-bit video can hold. `--bitrate 8M` (or `800k`) sets a target bitrate instead, for any codec but ProRes, GIF and PNG.
- `--encoder ffmpeg` encodes H.264 with x264 instead of the browser (smaller files, more CPU); `--crf` implies it.
- Impossible combinations (a transparent MP4, ProRes in WebM, `--crf` for ProRes) are refused with the reason and exit code 2, before any browser starts.

## 3. Verifying the file

`node scripts/verify.mjs <video.mp4> [options]` reads the file the way a player would. It reports duration, frame count against duration, size, frame rate, codecs, colour tagging and the audio's loudness (integrated LUFS, loudness range, true peak). Exit code 1 when a viewer would notice a problem; warnings do not fail it.

| Option | Meaning |
|---|---|
| `--expect-duration S`, `--expect-size WxH`, `--expect-fps N` | fail if the file differs from what you built |
| `--silent-ok` | no warning for a file without audio |
| `--share [out.mp4]` | also write a compatible copy (below) |
| `--max-mb N` | with `--share`: raise the CRF until the copy is at most N MB |
| `--json` | machine-readable report |

Errors it raises: no video; frames missing or repeated; audio shorter or longer than the video by more than 0.25 s; a silent soundtrack; a wrong duration, size or fps. Warnings: no audio track, quiet (under -18 LUFS) or very loud (over -10), true peak above -0.5 dBFS, not H.264, odd dimensions, full-range or non-BT.709 colour, over 100 MB, and `enlarged`: a file larger than 1440p in which nothing is finer than a picture of half its size could show. Then the video was enlarged somewhere (or everything is out of focus): render it with `--size 4k`.

## 4. The share copy

KineLume's own files are already limited range and BT.709 (versions before 0.3 wrote full range from the hardware encoder; `--share` fixes such older files too). The share copy is for size: the browser's encoder writes a large file for messaging. `--share` re-encodes to H.264 High, 8-bit 4:2:0, limited range, BT.709, faststart, with the audio copied untouched. A 52 s graphic film comes out near 15 MB at CRF 20. Give the user both: the original as the master, the share copy for sending. `--max-mb` trades quality for size; if even CRF 35 does not fit it says so (shorten the video or lower the resolution).

## 5. Revising

1. Change `video.tsx` or the CSS; keep ids stable so cues keep working.
2. `kinelume check`, then `kinelume still --at <cue>` for each affected scene and look.
3. `kinelume render`; unchanged scenes come from the cache, so a small edit re-renders only its scene (and the next one if it transitions from it).
4. Verify again.

When the user asks for "the same but ..." read their `video.tsx` first, preserve their direction, copy and ids, and change only what was asked.

## 6. What to tell the user

Report in this order, briefly and plainly:

1. The files: paths of the final video and the share copy (and the project folder).
2. What it is: duration, size, frame rate, and a line on the structure (scenes and their purpose).
3. What you verified and how: `check` result (0 errors, warnings and why kept), `verify.mjs` output (frames, loudness), which stills or sheet you looked at.
4. What you could not verify: the audio was checked by measurement, not heard; fonts or brand details you assumed; text you wrote yourself (mark it as drafted).
5. Provenance of any number or claim on screen, and any limit you chose to show.
6. Assumptions you made and the one decision, if any, that is the user's.

Do not claim something is "perfect" or "production ready"; say what was checked.

## 7. Housekeeping

- `.kinelume/` (cache) and `out/` are generated; add them to `.gitignore`. `kinelume clean video.tsx` deletes the cache.
- Per-run scratch folders under `.kinelume/runs/` are removed on exit; after a crash old ones are pruned after a day.
- A stopped render (Ctrl+C) closes its browsers; partial cache files are never trusted.
