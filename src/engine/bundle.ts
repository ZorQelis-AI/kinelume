// Bundles the user's video for the stage page, and the compositor.
import * as esbuild from 'esbuild';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import type { Finding } from '../shared/types';
import { FRAMEWORK, FRAMEWORK_MODULES, packageDir } from './paths';

export { FRAMEWORK } from './paths';

const FILES: Record<string, esbuild.Loader> = Object.fromEntries(
  ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.apng', '.bmp', '.woff', '.woff2', '.ttf', '.otf', '.mp4', '.m4v', '.mov', '.webm', '.mkv', '.wav', '.mp3', '.ogg', '.oga', '.opus', '.flac', '.m4a', '.aac', '.aif', '.aiff',
    '.glb', '.gltf', '.fbx', '.obj', '.stl', '.ply', '.usdz', '.hdr', '.exr', '.cube'].map((x) => [x, 'file' as const]),
);

const shared: esbuild.BuildOptions = {
  bundle: true,
  format: 'iife',
  platform: 'browser',
  jsx: 'automatic',
  nodePaths: FRAMEWORK_MODULES,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': 'document.baseURI' },
  logLevel: 'silent',
};

// Math.random, Date.now, new Date(), performance.now and requestAnimationFrame run on the render clock (stage/prelude.ts),
// so only real timers and the network can still make frames differ.
const NONDETERMINISTIC = /\b(setTimeout|setInterval|fetch)\b/;
// Worlds run in the compositor page, where those clocks are real, so they must be told the time and the seed.
const NONDETERMINISTIC_WORLD = /\b(setTimeout|setInterval|fetch|requestAnimationFrame|Math\.random|Date\.now|performance\.now|new Date\(\))/;

/** Thrown when the project cannot be bundled; every problem is a finding with its file and line. */
export class BuildError extends Error {
  constructor(readonly findings: Finding[]) {
    super(findings.map((f) => `${f.element ? `${f.element}: ` : ''}${f.message}`).join('\n'));
  }
}

/** A path as the disk has it: links followed, and Windows' short names (RUNNER~1) written out. */
export const real = (path: string) => {
  try { return realpathSync.native(path); } catch { return resolve(path); }
};
/** Case-insensitive on Windows, where C:\A and c:\a are the same folder. */
const norm = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path);
/** Whether a path is a folder or in it. `relative` cannot tell: from one drive to another it gives back the whole path. */
export const within = (root: string, path: string) => {
  const r = norm(root);
  const p = norm(path);
  return p === r || p.startsWith(r.endsWith(sep) ? r : r + sep);
};

/**
 * The folder project code may import from, like Vite's `server.fs.allow` default: the workspace that holds the video
 * (a parent folder with pnpm-workspace.yaml, or a package.json with "workspaces"), else the nearest folder with a
 * package.json, else the video's own folder. The home folder and a drive root never count, so a stray package.json
 * there cannot open up the whole disk.
 */
export function projectRoot(videoFolder: string): string {
  const start = real(videoFolder);
  const banned = new Set([norm(real(homedir())), ...['/', parse(start).root].map((p) => norm(p))]);
  let nearest: string | null = null;
  let workspace: string | null = null;
  for (let dir = start; ; dir = dirname(dir)) {
    if (banned.has(norm(dir)) || banned.has(norm(dir + sep))) break;
    const pkg = join(dir, 'package.json');
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) workspace = dir;
    if (existsSync(pkg)) {
      nearest ??= dir;
      try { if (JSON.parse(readFileSync(pkg, 'utf8')).workspaces) workspace = dir; } catch { /* not ours to judge */ }
    }
    if (dirname(dir) === dir) break;
  }
  return workspace ?? nearest ?? start;
}

/** Folders, besides the project, that project code may import from: `KINELUME_ALLOW_PATHS` plus the caller's list. */
export function allowedRoots(extra: string[] = []): string[] {
  const fromEnv = (process.env.KINELUME_ALLOW_PATHS ?? '').split(delimiter).filter(Boolean);
  return [...fromEnv, ...extra].map((p) => real(resolve(p)));
}

/**
 * Keeps the bundle inside the project (see `projectRoot`). Without this, `import secret from '../../.ssh/config.json'` would put a file
 * from anywhere on the machine into the page, where it could be drawn into the video. Allowed: the project folder
 * (no dotfiles), any `node_modules` folder (packages, including pnpm's linked store), KineLume itself, and folders
 * named in `KINELUME_ALLOW_PATHS` (for example a monorepo's shared packages).
 */
function boundary(project: string, extra: string[] = []) {
  const root = projectRoot(project);
  const roots = [real(FRAMEWORK), ...allowedRoots(extra)];
  const allowed = (path: string) => {
    const parts = path.split(/[\\/]/);
    const modules = parts.lastIndexOf('node_modules');
    if (modules >= 0 && modules < parts.length - 1) return true;
    if (roots.some((root) => within(root, path))) return true;
    if (!within(root, path)) return false;
    // Inside the project, but never a dotfile or a file in a dot folder (.env, .git, .kinelume).
    return !relative(root, path).split(/[\\/]/).some((part) => part.startsWith('.'));
  };
  return { root, allowed };
}

/** Refuses an import outside the boundary where it is written, so that the message can name the line. */
function containment(project: string, extra: string[] = []): esbuild.Plugin {
  const { root, allowed } = boundary(project, extra);
  const SKIP = { kinelume: 'containment' };
  return {
    name: 'kinelume-containment',
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.pluginData === SKIP || args.kind === 'entry-point') return undefined;
        const result = await build.resolve(args.path, {
          kind: args.kind, importer: args.importer, resolveDir: args.resolveDir, namespace: args.namespace, pluginData: SKIP,
        });
        if (result.errors.length) return { errors: result.errors, warnings: result.warnings };
        if (result.external || result.namespace !== 'file' || !result.path) {
          return { path: result.path, external: result.external, namespace: result.namespace, sideEffects: result.sideEffects, suffix: result.suffix };
        }
        if (!allowed(real(result.path))) {
          return {
            errors: [{
              text: `"${args.path}" is outside the project folder ${root} (it resolves to ${result.path}).`,
              detail: { code: 'import-outside-project' },
            }],
          };
        }
        return { path: result.path, sideEffects: result.sideEffects, suffix: result.suffix };
      });
    },
  };
}

/** Files esbuild lists that are not files: what it was handed, KineLume's own stand-ins, and packages switched off for browsers. */
const NOT_FILES = /^(<stdin>|kinelume-three:three)$|^\(disabled\):/;

/**
 * Bundles project code and returns the files without writing them. What was read is checked against the boundary
 * afterwards, before anything is used: asking about every import while bundling takes three times as long. Only when
 * something is wrong is it done again that way, to find the line.
 */
async function build(project: string, extra: string[] | undefined, options: esbuild.BuildOptions) {
  const all = { ...options, absWorkingDir: project, write: false as const, metafile: true as const };
  const { allowed } = boundary(project, extra);
  const strays = (result: { metafile: esbuild.Metafile }) => Object.keys(result.metafile.inputs).filter((input) => !NOT_FILES.test(input) && !allowed(real(resolve(project, input))));
  let failure: esbuild.BuildFailure | null = null;
  const quick = await esbuild.build(all).catch((error: esbuild.BuildFailure) => { failure = error; return null; });
  if (quick && !strays(quick).length) return quick;
  // A mistake in the project's own files is said at once. Anything else is looked at again, so that a message never quotes
  // a file from elsewhere.
  const errors = (failure as esbuild.BuildFailure | null)?.errors ?? [];
  if (errors.length && errors.every(({ location }) => location && !NOT_FILES.test(location.file) && allowed(real(resolve(project, location.file))))) throw failure!;
  const careful = await esbuild.build({ ...all, plugins: [...(options.plugins ?? []), containment(project, extra)] });
  const left = strays(careful);
  if (left.length) throw new BuildError(left.map((path): Finding => ({ level: 'error', code: 'import-outside-project', element: path, message: `${path} is outside the project folder.`, fix: 'Copy the file into the project folder.' })));
  return careful;
}

/** esbuild's messages as findings, with paths relative to the project. */
function toFindings(failure: unknown, project: string): Finding[] {
  const messages = (failure as { errors?: esbuild.Message[] }).errors;
  if (!messages?.length) return [{ level: 'error', code: 'build', message: String((failure as Error)?.message ?? failure) }];
  return messages.map((m): Finding => {
    const location = m.location;
    const file = location ? (isAbsolute(location.file) ? relative(project, location.file) : location.file) : undefined;
    const outside = (m.detail as { code?: string } | undefined)?.code === 'import-outside-project';
    return {
      level: 'error',
      code: outside ? 'import-outside-project' : 'build',
      element: location ? `${file}:${location.line}:${location.column + 1}` : undefined,
      message: m.text,
      fix: outside
        ? 'Copy the file into the project folder, install it as a package, or list its folder in KINELUME_ALLOW_PATHS.'
        : location?.lineText ? `Check this line: ${location.lineText.trim().slice(0, 120)}` : undefined,
    };
  });
}

export interface BundleOptions {
  /** Extra folders project code may import from (see `containment`). */
  allowPaths?: string[];
}

/** Bundles everything a session needs; returns what the project's code does that can make renders differ. */
export async function bundle(entry: string, outdir: string, options: BundleOptions = {}): Promise<Finding[]> {
  const [findings] = await Promise.all([bundleStage(entry, outdir, options), bundlePages(outdir)]);
  return findings;
}

/** Bundles the project's own code for the stage page. */
export async function bundleStage(entry: string, outdir: string, options: BundleOptions = {}): Promise<Finding[]> {
  const project = dirname(entry);
  let stage: Awaited<ReturnType<typeof build>>;
  try {
    stage = await build(project, options.allowPaths, {
      ...shared,
      stdin: {
        contents: `
          import '@fontsource-variable/inter';
          import '@fontsource-variable/space-grotesk';
          import * as file from ${JSON.stringify(entry)};
          import { mount, validateProps } from ${JSON.stringify(join(FRAMEWORK, 'src/stage/runtime.tsx'))};
          window.__klStarted = true;
          const video = file.default;
          // Available even when this page's own props are rejected, so a batch can check every row in one page.
          window.__klValidate = (props) => validateProps(video, props);
          mount(video, ${JSON.stringify(basename(entry))}).then(() => { window.__klReady = true; }, (e) => { window.__klError = String(e && e.stack || e); });`,
        resolveDir: project,
        loader: 'tsx',
      },
      outfile: join(outdir, 'stage.js'),
      // What the project throws while its files load happens before `mount`, which would otherwise be waited for in vain.
      banner: { js: "addEventListener('error', (e) => { if (!window.__klStarted) window.__klError ??= String((e.error && e.error.stack) || e.message); });" },
      alias: {
        kinelume: join(FRAMEWORK, 'src/index.ts'),
        'kinelume/score': join(FRAMEWORK, 'src/score/index.ts'),
        'kinelume/edit': join(FRAMEWORK, 'src/edit/index.ts'),
        // One React for KineLume and the project, wherever the package manager put it.
        react: packageDir('react'),
        'react-dom': packageDir('react-dom'),
        '@fontsource-variable/inter': packageDir('@fontsource-variable/inter'),
        '@fontsource-variable/space-grotesk': packageDir('@fontsource-variable/space-grotesk'),
      },
      loader: { ...FILES, '.srt': 'text', '.vtt': 'text', '.glsl': 'text' },
      publicPath: '/build',
      // Project URLs in CSS are served as they are.
      external: ['/project/*', '/npm/*'],
      assetNames: 'assets/[name]-[hash]',
    });
  } catch (failure) {
    throw failure instanceof BuildError ? failure : new BuildError(toFindings(failure, project));
  }
  await Promise.all(stage.outputFiles.map(async ({ path, contents }) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, contents); }));

  return repeatable(project, Object.keys(stage.metafile.inputs), NONDETERMINISTIC, 'Drive everything from the time passed to <Live>; the network is blocked during renders.');
}

/** Set to true in dist/ by scripts/build.mjs, which has bundled these pages already. */
declare const KINELUME_BUILT: boolean | undefined;
const PAGES = { compositor: 'src/compositor/main.ts', prelude: 'src/stage/prelude.ts', preview: 'src/preview/client.ts' };

/** Puts scripts of KineLume's own pages into a folder; they hold nothing of the project. */
export async function bundlePages(outdir: string, names: (keyof typeof PAGES)[] = ['compositor', 'prelude']): Promise<void> {
  await Promise.all(names.map((name) => {
    const [built, outfile] = [join(FRAMEWORK, 'dist', 'pages', `${name}.js`), join(outdir, `${name}.js`)];
    return typeof KINELUME_BUILT !== 'undefined' && KINELUME_BUILT && existsSync(built)
      ? copyFile(built, outfile)
      : esbuild.build({ ...shared, absWorkingDir: FRAMEWORK, entryPoints: [join(FRAMEWORK, PAGES[name])], outfile });
  }));
}

/** Rendering must be repeatable, so point out sources of randomness and timing in project files. */
function repeatable(project: string, inputs: string[], pattern: RegExp, fix: string): Finding[] {
  const findings: Finding[] = [], home = real(project);
  for (const input of inputs) {
    const path = real(resolve(project, input));
    const inProject = within(home, path) && !input.includes('node_modules');
    if (!inProject || !/\.[jt]sx?$/.test(path)) continue;
    const match = pattern.exec(readFileSync(path, 'utf8'));
    if (match) {
      findings.push({
        level: 'warning', code: 'nondeterministic', element: relative(home, path),
        message: `${match[1]} is different in every run, so frames can differ between renders.`,
        fix,
      });
    }
  }
  return findings;
}

/** Worlds share the compositor's three.js: two copies in one page cannot draw each other's objects. */
const sharedThree: esbuild.Plugin = {
  name: 'kinelume-three',
  setup(build) {
    build.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'kinelume-three' }));
    build.onLoad({ filter: /.*/, namespace: 'kinelume-three' }, () => ({ contents: 'module.exports = window.__klThree;', loader: 'js' }));
  },
};

/**
 * Bundles one world (a project file written in three.js) into a script for the compositor page. With `model` the file is
 * a Kiln model: the parts of Kiln that place, inspect and export it come along, from the same copy the file itself uses.
 */
export async function bundleWorld(project: string, src: string, file: string, options: BundleOptions & { model?: boolean } = {}): Promise<{ code: string; findings: Finding[] }> {
  try {
    const result = await build(project, options.allowPaths, {
      ...shared,
      stdin: {
        contents: `import * as file from ${JSON.stringify(file)};\n${options.model
          ? `import { asModel, inspect, toFile, toOBJ } from 'kinelume/kiln';\n(window.__klModels ??= {})[${JSON.stringify(src)}] = { file, asModel, inspect, toFile, toOBJ };`
          : `(window.__klWorlds ??= {})[${JSON.stringify(src)}] = file;`}`,
        resolveDir: project,
        loader: 'ts',
      },
      alias: { 'kinelume/world': join(FRAMEWORK, 'src/world/index.ts'), 'kinelume/kiln': join(FRAMEWORK, 'src/kiln/index.ts'), 'kinelume/score': join(FRAMEWORK, 'src/score/index.ts') },
      // The geometry kernel's Node-only branch (it loads its WebAssembly from disk there) is never run in the page.
      external: ['node:*'],
      loader: { '.glsl': 'text', '.vert': 'text', '.frag': 'text' },
      plugins: [sharedThree],
    });
    const findings = repeatable(project, Object.keys(result.metafile.inputs), NONDETERMINISTIC_WORLD,
      options.model ? 'Take random numbers from random(seed) of kinelume/kiln.' : 'Derive everything from the time given to update(t), and take random numbers from ctx.random(seed).');
    return { code: result.outputFiles[0]!.text, findings };
  } catch (failure) {
    throw failure instanceof BuildError ? failure : new BuildError(toFindings(failure, project));
  }
}
