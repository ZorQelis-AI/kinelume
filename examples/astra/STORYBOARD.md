# Astra: from first light to the stars

A wolf stands before the rising sun. Then the pack runs: over the plain, through a forest, across a gap in slow motion. At
night the first wolf howls, the eye follows the howl upwards, and the stars draw a running wolf. *Astra* is Latin for stars.

One sentence runs through it: *At first light they run through the trees, over the edge, to the stars.*

**Direction.** For tall screens. Large simple shapes: one sun, one ridge, one animal against it. The light is always behind
the wolves, so their outline and the edge of their fur carry the picture. Two palettes, amber and blue, and green once, at the
end.

**Motion.** A stride covers 3.48 m, 2.25 strides a second: the speed of the ground follows from what the paws cover, not the
other way round, so the paws hold the snow. 120 bpm, cuts on bars.

| s | scene | on screen | picture |
|---|---|---|---|
| 0-6 | ridge | At first light | one wolf, its breath in the cold |
| 6-14 | run, beside | they run | the pack towards us, then from the side as it draws away |
| 14-20 | trees | through the trees, | blue dusk, bare trunks flying past between us and them |
| 20-25 | edge | over the edge, | one after another they leap before the sun, at a quarter of the speed |
| 25-36 | stars | to the stars. / ASTRA | the howl, the aurora, the constellation |

`models/wolf.ts` is one closed body made of soft shapes. `worlds/wolf.ts` gives it bones and works out each pose from the
phase of the stride: where every paw is, then how the leg above it has to bend. The fur is fifteen thin shells over the skin.

**Sound** (`score.ts`). Bowed lyre, low voices and skin drums, in A minor. While the pack runs there are 135 beats a minute,
one for each stride, and the drums fall long-short-short as the paws do. Over the edge the drums stop but for one stroke for
each leap. The howl is left alone; then every star that lights up is a note.
