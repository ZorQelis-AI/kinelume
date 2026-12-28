# Security

This document says what KineLume protects against, how, and what it does not. It describes version 0.1.

## What runs where

| Code | Runs in | Can reach |
|---|---|---|
| Your `video.tsx` and everything it imports | Headless Chrome only (the renderer process, inside Chrome's sandbox). **Never in Node**, except a model file with `--trust` (below). | The page's own origin (a local server KineLume starts for this run), nothing else |
| KineLume's engine | Node | Your project folder, its `.kinelume/` cache, Chrome, FFmpeg |
| FFmpeg | A child process | The files KineLume hands it |

The bundler (esbuild) reads project files to build the page but never executes them.

**The one exception is yours to make.** `kinelume model <file> --trust` runs that model file, and what it imports, directly in Node, with all the rights of your user account: it is quicker because no browser starts. Use it only for files you wrote or have read. It is off unless asked for, it does not exist in the MCP server, and no other command has it.

## Threat model

KineLume is built for three situations, with different trust:

1. **You render your own code.** The project is trusted. The protections below still prevent accidents: a render that silently depends on the network, or that picks up a file from elsewhere on disk.
2. **An agent writes the video and you render it.** The code is written by a model that may have read untrusted text (a web page, an issue, a document). It must not be able to read your files outside the project or send anything anywhere. This is the case the hardening targets.
3. **A service renders projects submitted by other people.** KineLume's protections are necessary but **not sufficient**. Run each render in a disposable container or VM with no credentials, no network and a read-only view of everything but its own folder. See "Not protected" below.

## Protections

| Risk | Protection | Where |
|---|---|---|
| Project code reads a file elsewhere on disk by importing it (`import key from '../../AppData/.../credentials.json'`) | Imports must resolve inside the project root (the workspace with `pnpm-workspace.yaml` or `"workspaces"`, else the nearest `package.json`, else the video's folder; never the home folder or a drive root), inside a `node_modules` folder, inside KineLume, or inside a folder listed in `KINELUME_ALLOW_PATHS`. Dotfiles and dot folders in the project are refused. Refusals are `import-outside-project` errors. | `src/engine/bundle.ts` |
| Project code sends data out (fetch, XHR, images, scripts) | Every request from every page is intercepted; only the run's own local origin, `data:` and `blob:` are allowed. Others are aborted and reported as `network` errors. | `src/engine/page.ts` |
| The frame uplink (`/uplink`, a WebSocket the compositor sends raw frames and finished photographs over, because request interception makes HTTP uploads slow) | Accepts only the session's token (as the WebSocket subprotocol) and only at `127.0.0.1:<port>`; only frames for an encoder that is waiting, and PNG photographs under a cache key (24 hexadecimal digits, checked for the PNG signature), are accepted; size-limited. A page can only open it because the content policy allows its own origin, and it reaches nothing but FFmpeg's input and the project's photograph cache. | `src/engine/uplink.ts` |
| Project code sends data out over WebSocket, EventSource or `sendBeacon` (request interception cannot see WebSockets) | A Content-Security-Policy on every reply of the server, whatever its kind (an SVG or a worker script too): `connect-src 'self'`, `object-src 'none'`, `form-action 'none'`. Refusals are reported as `network` errors. | `src/engine/server.ts` (`CONTENT_POLICY`) |
| Project code reaches the internet, or another program on this computer (a database, a development server), in a way the page's rules do not cover: a worker, a pop-up, a link, WebRTC over TCP | Chrome itself is started so that exactly one address exists for it: this run's own server, port included. Every other name and every other port of `127.0.0.1` leads nowhere. WebRTC is limited to proxied UDP (and there is no proxy). Windows that a video opens are closed and reported. | `src/engine/browser.ts` (`offline`), `src/engine/page.ts` |
| A web page in your own browser talks to KineLume's local server (DNS rebinding, cross-site requests) | The server listens on `127.0.0.1` only, answers only requests whose `Host` is exactly its own address, refuses requests that a browser marks as coming from another site, marks every reply as not to be used by other sites (`Cross-Origin-Resource-Policy`), and accepts writes only with a per-run random token. The `preview` server applies the same checks, never runs project code in its page (it shows images), sends a content policy that allows only its own files, and takes changes (props, size) only with its own random token. | `src/engine/server.ts`, `src/engine/preview.ts` |
| The server leaks files | It serves only known media types, never dotfiles, and refuses paths that leave the project, including through symbolic links and junctions. Dotfiles are judged by the real name of the file, so neither a link nor a short Windows name (`SECRET~1`) leads to one. | `src/engine/server.ts` (`contained`) |
| A sound or model file leads outside the project | Sound files and glTF models are resolved with the same symlink-aware check. Sound files must have a media extension (no playlists or concat lists), and FFmpeg reads them with `-protocol_whitelist file`, so a file cannot make FFmpeg fetch a URL. | `src/audio/mix.ts`, `src/engine/session.ts` |
| An edit (`cut.json`) from somebody else names files elsewhere, or a playlist that names them | `kinelume edit` listens to and looks at media only inside the project, after links are followed, never at playlists, and FFmpeg may read files only (`-protocol_whitelist file,pipe`). An edit is checked before it is used, written or taken from its history: numbers must be numbers, names unique. | `src/editcli.ts`, `src/engine/editing.ts`, `src/edit/index.ts` |
| Somebody else changes an edit through the preview | Changes need the preview page's random token and go only to the edit the video is made from; waveforms are given only of files that edit names. | `src/engine/preview.ts` |
| Output names from data (`--batch -o "out/{name}.mp4"`) escape the folder | Values are made safe as one file name: path separators and reserved characters become `-`, leading and trailing dots are removed. | `src/cli.ts` (`fillTemplate`) |
| Props break out of the page | Props are embedded as JSON with `<`, U+2028 and U+2029 escaped, so a value cannot close the script element. | `src/engine/server.ts` |
| Resource exhaustion | Bounded request bodies (512 MB), bounded browser tabs (1 to 8), capped findings (500), 3D instances (50 000), sizes (8192 px), scene lengths (12 hours), frame rates (240), particles, counts in models, tempos, gains and the settings of sound effects. The cache of a project is kept under 20 GB (`KINELUME_CACHE_GB`). | various |
| Chrome's profile (cookies, history) of a render is left behind, or a stopped run leaves folders | Every browser gets its own profile folder in the system's temporary folder, deleted when it closes; folders of runs that no longer exist are swept at the next start. | `src/engine/browser.ts` |
| Damaged or racing cache files | Content-addressed names, atomic writes, size-checked sidecars, per-run scratch folders. A damaged file is rebuilt, never trusted. | `src/engine/fsutil.ts`, `src/engine/session.ts` |

Each protection has a regression test: `tests/security.test.ts` (imports, the content policy, egress to the internet and to other programs of this computer, hidden files), `tests/audit.test.ts` (server, containment), `tests/props.test.ts` (output names), `tests/edit.test.ts` and `tests/sequence.test.ts` (edits).

## Not protected

- **Chrome and FFmpeg bugs.** A malicious image, font, video or sound file could exploit a parser bug in Chrome or FFmpeg. KineLume relies on Chrome's sandbox and keeps both up to date only as far as your system does. For untrusted projects, isolate the whole render (situation 3).
- **Resource use.** A project can make a render slow or memory-hungry (an enormous scene, a long video, heavy 3D). There is no CPU or memory quota. Use container limits.
- **Timing side channels, and anything Chrome itself allows inside its sandbox.**
- **Worlds, models and live elements can write to the project's own cache.** A `World` or `Model` file runs in the page that draws and encodes, which holds the token for saving finished scenes; so does the project's own page when its live elements are drawn in the canvas (it sits in a same-origin frame there, and draws only from its own origin). A hostile one could save a false scene or photograph into this project's `.kinelume` cache (plain names only, size-limited). It gets no other file access and no network: the same import containment, request blocking and content policy apply. Run `kinelume clean` before reusing a cache that untrusted worlds have touched. A transition shader (`type: 'glsl'`) is a program for the graphics card: it can make drawing slow, and reaches nothing. Models written with Kiln run in the same page under the same limits; the only file they add is the geometry kernel's WebAssembly, served from `/npm/manifold-3d/` like any package (the project's copy if it has one, else KineLume's).
- **`KINELUME_ALLOW_PATHS`** widens what can be imported. Do not set it when rendering code you do not trust.
- **`--no-sandbox`.** KineLume never passes it, but some Docker images run Chrome as root, which requires it. Do not render untrusted projects that way.

## Reporting a vulnerability

Please report security problems privately, through "Report a vulnerability" on the repository's Security tab, rather than in a public issue, with a project or command that reproduces the problem. You will get an acknowledgement and, once fixed, credit in the changelog if you want it.
