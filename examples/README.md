# Examples

Four films, each a KineLume project. The objects are Kiln models, the words are HTML, each has its own score (`score.ts`) that KineLume plays, and nothing was filmed or downloaded. Each has a `STORYBOARD.md` with its idea and rundown.

| Film | Look here for |
|---|---|
| [showcase](showcase) (48 s, 16:9 and 9:16) | One world through seven scenes; HTML layers hanging in 3D; a KineLume clip playing on screens inside another; two shapes from one file |
| [first-light](first-light) (40 s, 16:9) | Sparks, clockwork that meshes, a projector, an island that builds itself, a planet: one world for each shot, and a cut that matches because the picture on the wall is the next shot's first frame |
| [descent](descent) (40 s, 16:9) | Water at any depth (`worlds/water.ts`), a raindrop as a lens, a school of fish, jellyfish in shaders, smoke, particles that write a word |
| [astra](astra) (36 s, 9:16) | Animals: one soft body on a skeleton, a gallop whose paws stay on the ground, fur (`worlds/wolf.ts`); snow, trees, an aurora |

```powershell
node bin/kinelume.mjs preview examples/showcase
```

```powershell
node bin/kinelume.mjs render examples/descent --motion-blur 8
```

The showcase imports the mark and the colours from `brand/`; the other three stand alone. `showcase/make.mjs` and `first-light/make.mjs` draw the pictures that those films show inside themselves; run them after a change to what is shown.
