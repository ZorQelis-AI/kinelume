# KineLume 0.1.0

KineLume turns a TypeScript file into a finished video. This is its first public release.

- **Video as code.** React says what exists and when, CSS says how it looks, the graphics card moves it. A change renders only the scene it touches.
- **True 4K** with `--size 4k`, drawn at that size and not enlarged.
- **Kiln**, a 3D modeler inside: shapes, booleans, bevels, rigs and 34 real materials, all written as code.
- **Sound as code**: 59 instruments and 54 effects, played by KineLume itself.
- **Editing** of footage and sound in a JSON file, with undo.
- **For agents**: a skill, an MCP server and a Node API.

```
npm install kinelume
npx kinelume init my-video
```

You need Node.js 22 or newer, Chrome or Edge, and FFmpeg. Apache 2.0.

Website: https://kinelumestudio.com · Documentation: https://kinelumestudio.com/docs/ · What changed: [CHANGELOG.md](../CHANGELOG.md)

Known limits: it is developed on Windows with an NVIDIA card; Linux and macOS are tested in CI without a graphics card. There is no cloud rendering and no visual editor yet.
