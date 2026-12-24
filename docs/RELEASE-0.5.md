# KineLume 0.5

KineLume turns a TypeScript file into a finished video. This release draws true 4K, adds a cutting room for footage and sound, and completes Kiln, the 3D modeler, up to characters that walk.

- **True 4K.** `--size 4k` draws every element and every sample of 3D at 3840 pixels. Each part of the picture gets as many samples as it needs, materials have detail down to the pixel, and the checker tells an enlarged file from a real one. When the graphics card gives up in the middle, the render goes on by itself.
- **Editing.** `kinelume edit` splits, trims, ripples, rolls, slips and slides clips in a JSON file, takes out pauses and words, finds cuts, follows the beat, and lines up cameras with microphones. Everything can be undone. `preview` shows the tracks under the picture. OpenTimelineIO and EDL go to and come from DaVinci Resolve, Premiere and Avid.
- **Colour and sound** as on a grading and a mixing desk: wheels, rolls, single colours; effect chains, buses, music that makes room only where the words are; speed ramps whose speech keeps its pitch.
- **Kiln.** 34 real materials that need no pictures, cages to pull and smooth, bevels of anything, skeletons and skins, hands that reach, feet that stay put, things that shatter, and models from other programs as forms to work on. Writes GLB, STL, 3MF, OBJ and PLY.
- **Worlds.** Fire and smoke with an inside, falling and breaking bodies, cloth in the wind.
- **Twice Fired**, a 113-second film with all of it, with its full source in `films/`.

Before 1.0, a minor version may break things. What changed: [CHANGELOG.md](../CHANGELOG.md).

Known limits: KineLume needs Chrome or Edge and FFmpeg on the machine, and it is developed on Windows with an NVIDIA card; Linux and macOS are tested in CI without a graphics card.
