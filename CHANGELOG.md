# Changelog

KineLume follows semantic versioning. Before 1.0, a minor version (0.x) may contain breaking changes; each is listed with how to migrate.

## 0.1.0

The first public release, 29 December 2026.

### Video as code

- Scenes are React components and CSS. Each moving element is photographed once and composed on the GPU; a change renders only the scene it touches.
- **True 4K** with `--size 4k` (also `720p`, `1080p`, `1440p`, `8k`): text, photographs, footage and 3D are drawn at the size of the output, not enlarged.
- MP4 (H.264, H.265, AV1, VP9), MOV with ProRes, WebM, MKV, GIF and PNG sequences, with transparency where the format allows.
- Props with a schema, batches from a list of rows, captions from SRT and VTT, a live preview, and a checker that measures the rendered pixels and names what is wrong.

### Kiln, the 3D modeler

- Models are code: profiles, sweeps, booleans, bevels, gears, screw threads, terrain, soft shapes, cages, skeletons and skins, with 34 real materials that need no pictures.
- Exports GLB, STL, 3MF, OBJ and PLY. Imports GLB and glTF, FBX, OBJ, STL, PLY and USDZ.
- Worlds with fire, smoke, falling and breaking bodies, and cloth.

### Sound and editing

- Music and effects written as code: 59 instruments and 54 effects played by KineLume, with ducking, buses and effect chains. Your own audio files work beside them.
- `kinelume edit` cuts footage and sound in a JSON file (split, trim, ripple, roll, slip, slide, speed, crossfades, undo), with tools that find silence, words, shots and beats. OpenTimelineIO and EDL in both directions.

### For agents and programs

- An agent skill, an MCP server (`kinelume mcp`), a Node API and `--json` on every command.

### Known limits

- Needs Node 22 or newer, Chrome or Edge, and FFmpeg. Developed on Windows with an NVIDIA card; Linux and macOS are tested in CI without a graphics card.
- No cloud rendering, embeddable player, visual editor, HDR output, transcription or text-to-speech.
