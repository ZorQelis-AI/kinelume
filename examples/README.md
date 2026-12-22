# Examples

Two films, each a KineLume project that renders in 16:9 and 9:16 from one file. All objects are Kiln models, all words are HTML, all sound comes from KineLume's own synthesiser.

| Film | What it shows |
|---|---|
| [showcase](showcase) (48 s) | How KineLume works, as an optical bench. `STORYBOARD.md` has the idea and the rundown. One world runs through seven scenes; HTML layers hang in 3D; a little KineLume clip (`showcase/clip`) plays on the screens inside |
| [lighthouse](lighthouse) (34 s) | What Kiln can do: `models/lighthouse.ts` is the whole model. Sea, sky and the glowing edge of new parts are shaders in `worlds/lighthouse.ts` |

```powershell
node bin/kinelume.mjs preview examples/showcase
```

```powershell
node bin/kinelume.mjs render examples/showcase --motion-blur 8
```

```powershell
node bin/kinelume.mjs render examples/lighthouse --motion-blur 8 --props '{"vertical":true}' -o examples/lighthouse/out/lighthouse-9x16.mp4
```

They import the mark and the colours from `brand/`, so copy that folder too if you take one out of the repository. `showcase/make.mjs` renders the inner clip's frames again after a change to it.
