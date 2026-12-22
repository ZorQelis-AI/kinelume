# KineLume 0.4

KineLume turns a TypeScript file into a finished video. This release makes its pictures exact, its renders about twice as fast from an empty cache, and brings Kiln, a 3D modeler written for it.

- **Kiln.** 3D models in TypeScript: turned, swept, lettered and bevelled forms, real cuts and unions, soft shapes that melt together, terrain, gears. `kinelume model` shows a model from six sides and names its defects.
- **Pictures as Chrome paints them.** Text at rest is identical to the pixel. Clipping, footage and nested scaling were wrong before and are measured against Chrome now.
- **Faster.** A 52-second film as a draft: 12.5 s instead of 23.4 s from an empty cache, 1.5 s instead of 10.8 s when nothing changed (RTX 5060 Ti, Windows 11).
- **Music written as code**: `kinelume/score`, 59 instruments, 50 sound effects, and a different piece for every design.
- **Ink and paint**: `look.ink`, `look.paint` and `look.wash` turn a 3D scene into a storybook.
- **Your own files**: `kinelume add`, footage of any kind with green screens taken out, FBX, OBJ, STL, PLY and USDZ models, HDR light, colour looks and Lottie.
- **Captions, eight transitions and your own in GLSL, 4K output, broadcast frame rates**, and a preview that plays with sound and follows your edits.
- **A better agent skill**, with a Kiln template that renders in 16:9 and 9:16.
- **Nine films** with their full source: four examples (Showcase, First Light, Descent, Astra), four short ones for social media and an animated short, The Last Letter, in `films/`.

Before 1.0, a minor version may break things. What changed and how to migrate: [CHANGELOG.md](../CHANGELOG.md).

Known limits: KineLume needs Chrome or Edge and FFmpeg on the machine, and it is developed on Windows with an NVIDIA card; Linux and macOS are tested in CI without a graphics card.
