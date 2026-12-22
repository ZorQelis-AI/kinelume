# The lighthouse: Kiln, one call at a time

A lighthouse stands in the dusk. Then the film says what it is: a text file. It goes back to an empty sea and builds the
place again, one Kiln call per beat, each call shown as it is written. When it is whole, it is lit.

**Direction.** The last light of a day at sea: a burning horizon under a deep blue sky, white and red paint, dark rock. The
opposite of the showcase, which is a studio at noon. The accent is again flare `#ff5a2b`: the edge of whatever is being made
glows with it. Space Grotesk for the words, a monospaced face for the call, both on solid labels so that they read over
anything.

**Motion.** 120 bpm. A building step is one bar (2 s) and one move of the camera, so the eye has one thing to follow. The
parts grow by a shader that hides what is not made yet; the model itself is never rebuilt.

| s | scene | on screen | picture |
|---|---|---|---|
| 0-4 | hook | This lighthouse is a text file. | the finished place, beam turning, gulls |
| 4-6 | land | Raise the land. `form.grid(14, 12, { height })` | rock rises out of the sea |
| 6-8 | tower | Turn the tower. `form.lathe(profile)` | the tower grows, banded in two paints |
| 8-10 | windows | Cut the windows. `wall.subtract(...holes)` | the cutters leave the openings that they made |
| 10-12 | railing | Repeat a railing. `post.radial(24)` | posts go round the gallery |
| 12-14 | lens | Stack a lens. `form.lathe(prism)` | glass rings and the lamp inside |
| 14-16 | gulls | Blend a gull. `sdf.blend(0.06, ...bird)` | soft shapes melt into one bird |
| 16-18 | path | Lay a path. `repeat(stone, path)` | stones set themselves down to the shore |
| 18-22 | whole | 38 parts. 200,000 triangles. No 3D software. | the camera goes round what was built |
| 22-28 | light | Now light it. | night falls, the lamp lights, the beam comes round into the lens |
| 28-34 | end | Kiln / 3D models, written as code. Built into KineLume. / by ZorQelis AI | out of the white: the mark |

`models/lighthouse.ts` is the whole model. `worlds/lighthouse.ts` has the sea, the sky, the growing edge and the light. Both
shapes come from one file: `--props '{"vertical":true}'`.

**Sound** (`score.ts`). A jig in G, six quick beats to a bar. Each part of the building brings one more player in: drum and
bass, guitar, spoons, tambourine, bells, fiddle, accordion. When the lamp is lit the horns answer, and the sound goes round
with the beam. Sea, gulls and a foghorn.
