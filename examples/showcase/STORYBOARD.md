# The bench: KineLume's architecture as a machine

KineLume's name means moving light, so its pipeline is built as an optical bench. A lamp shines through the code; the page
comes apart into photographs; a kiln fires the 3D model; a lens lines everything up into one picture; the picture becomes
film. Every object is a Kiln model, every label is HTML, every sound is KineLume's own synthesiser.

**Direction.** Daylight product photography. Porcelain ground `#f3f1ec`, ink metal `#14171c`, one accent, flare `#ff5a2b`,
which always means light or heat. Space Grotesk for display, Inter for the supporting line. No gradients in type, no glass
cards, no glow for decoration, no labels that say nothing.

**Motion.** One camera travels the bench from left to right with the light. Words rise once and hold. 120 bpm: a bar is 2 s
and every cut is on a bar.

**The picture being made** is a real clip (`clip/video.tsx`): a sun, two words and a teapot. The code on the first plate is
its code, the plates carry its layers, the strip carries its frames, and the screens show it in three shapes.

| s | scene | on screen | picture | sound |
|---|---|---|---|---|
| 0-4 | lamp | Every frame starts as code. | the lamp lights; the camera follows the light along the whole bench | swell, impact |
| 4-10 | write | Write the scene. / React says what. CSS says how it looks. | the code plate, lit from behind | ticks |
| 10-16 | photograph | Photograph it once. / Chrome draws each element one time. After that, it only moves. | the page comes apart into three plates, a flash for each | three shutters |
| 16-24 | kiln | Fire the models. / Kiln is KineLume's own 3D modeler. Its models are code too. | the kiln opens, a white-hot teapot comes out and cools | heat, boom |
| 24-30 | compose | Line it all up. / The GPU moves every layer, adds light and lens, 30 times a second. | the camera turns until plates and teapot fall into one picture, which then plays | drop |
| 30-34 | change | Change one scene. Render one scene. | a strip of film; one length is swapped, the rest stays | clicks |
| 34-38 | formats | One file. Every shape. | the clip on a wide screen, a phone and a square | pops |
| 38-42 | speed | 10 seconds of video. Rendered in 3.8 s | type on flare, with how it was measured | impact |
| 42-48 | mark | KineLume / Video, written as code. Now with Kiln, its own 3D modeler. / by ZorQelis AI | the mark, modelled in Kiln, assembles; its upper beam lights | stinger |

Both shapes come from one file: `--props '{"vertical":true}'` turns the frame and moves the camera and the words.

**Sound** (`score.ts`). Small wooden and metal parts that interlock, five beats to a bar of two seconds, one player more with
every part of the machine. At 28 s, when the lens lines everything up, they all play together. Switches, keys, shutters and
the fire of the kiln are effects at the moment they are seen.
