# First Light

A 48-second 3D film made with KineLume: a spark burns along a fuse, lights a bulb, starts a projector, and the projector's light becomes an island, a planet and a name. No footage, no stock models, no recorded sound, and no other program: every model is written in TypeScript with Kiln, KineLume's modeler, and built in the render page.

```
node audio/score.mjs                                     # once: writes the music and sound effects (about 20 s)
node ../../bin/kinelume.mjs render video.tsx --motion-blur 4 --encoder ffmpeg --crf 16 -o out/first-light.mp4
node ../../bin/kinelume.mjs render video.tsx --draft --motion-blur 4 -o out/draft.mp4
node stills.mjs video.tsx out/look.png 2.6,24.8,44        # several moments side by side
```

Rendering took 16 minutes on an RTX 5060 Ti (18 December 2026; it was 19 before frames reached FFmpeg over the uplink). The title, with a mirror floor and 42 000 particles at 64 samples, is 11 of them; its reflection is now drawn at half resolution, which took a fifth off a one-second sample of it and changes only the floor's grain. Scenes that have not changed come from the cache.

| Seconds | Scene | World |
|---|---|---|
| 0 to 6 | a fuse burns across a watchmaker's bench | `worlds/fuse.ts` |
| 6 to 10 | a filament heats up | `worlds/bulb.ts` |
| 10 to 18 | clockwork and film run through a projector | `worlds/machine.ts` (two shots) |
| 18 to 20 | the iris opens, a stop per eighth note | `worlds/iris.ts` |
| 20 to 32 | an island builds itself, a day passes, the lighthouse is lit | `worlds/island.ts` |
| 32 to 38 | sunrise from orbit | `worlds/orbit.ts` |
| 38 to 48 | 42 000 stars become the name | `worlds/title.ts` |

## Where everything comes from

| Part | Made by | Rebuild |
|---|---|---|
| Gears, projector, bulb, lens, socket | `assets/machine.ts`, modelled with Kiln (`kinelume/kiln`) | nothing to rebuild: built when the world loads (about 0.3 s) |
| Island, lighthouse, village, trees, boats, gull, and where every house, tree and rock stands | `assets/island.ts`, modelled with Kiln | nothing to rebuild: built when the world loads (about 0.7 s) |
| Title letters | `assets/letters.mjs`, from Space Grotesk (SIL Open Font License) | `node assets/letters.mjs` |
| Pictures on the film strip | `assets/strip.mjs`, frames of this film | `node assets/strip.mjs` |
| Music and sound effects | `audio/score.mjs`, synthesised sample by sample | `node audio/score.mjs` |
| Fire, smoke, water, sky, planet, city lights | shaders in `worlds/` | nothing to rebuild |

The tempo is 120 beats a minute and every cut falls on a bar; the clockwork ticks, the lighthouse storeys land and the iris opens on eighth notes, in the picture and in `audio/score.mjs` alike. Change one and change the other.
