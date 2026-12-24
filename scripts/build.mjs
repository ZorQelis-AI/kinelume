#!/usr/bin/env node
// Builds dist/: the command line and the Node API as plain JavaScript (no TypeScript at launch), the authoring API
// for tools that import "kinelume" outside KineLume's own bundler, and type declarations for editors.
// The page with the project's code (the stage) is bundled from src/ at render time; KineLume's own pages are ready here.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'dist');
// Built beside dist/ and moved in file by file at the end: a command that starts meanwhile finds a whole program.
const dist = join(root, `.dist-${process.pid}`);
process.on('exit', () => rmSync(dist, { recursive: true, force: true }));

/** Packages whose code ends up inside dist/, for the licence notices written at the end. */
const inside = new Set();
const build = async (options) => {
  const { metafile } = await esbuild.build({ logLevel: 'warning', absWorkingDir: root, metafile: true, ...options });
  for (const input of Object.keys(metafile.inputs)) {
    const at = input.lastIndexOf('node_modules/');
    if (at >= 0) inside.add(join(root, input.slice(0, at), 'node_modules', ...input.slice(at + 13).split('/').slice(0, input[at + 13] === '@' ? 2 : 1)));
  }
};

const node = { bundle: true, platform: 'node', format: 'esm', target: 'node22', sourcemap: 'linked', define: { KINELUME_BUILT: 'true' } };
// The browser driver is hundreds of small files, which take longer to read at every start than all the rest: it goes in.
const outside = Object.keys(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies).filter((name) => name !== 'puppeteer-core');
await build({
  ...node, splitting: true, entryPoints: { cli: join(root, 'src/cli.ts'), node: join(root, 'src/node.ts') }, outdir: dist, outExtension: { '.js': '.mjs' }, chunkNames: 'shared-[hash]',
  external: [...outside.flatMap((name) => [name, `${name}/*`]), 'bufferutil', 'utf-8-validate', 'typescript'],
  banner: { js: "import { createRequire as kinelumeRequire } from 'node:module'; const require = kinelumeRequire(import.meta.url);" },
});
await build({ ...node, packages: 'external', entryPoints: [join(root, 'src/audio/mixer.ts')], outfile: join(dist, 'mixer.mjs') });
// The parts a Node program can import by itself. Node reads no TypeScript inside node_modules, and of three.js Kiln needs
// a small part, so it goes in: the whole of it takes longer to load than a model takes to build.
await build({ ...node, sourcemap: false, minify: true, keepNames: false, entryPoints: { kiln: join(root, 'src/kiln/index.ts'), edit: join(root, 'src/edit/index.ts'), score: join(root, 'src/score/index.ts') }, outdir: dist, outExtension: { '.js': '.mjs' }, external: ['manifold-3d', 'opentype.js'] });
// The same settings as `shared` in src/engine/bundle.ts.
for (const [name, source] of [['compositor', 'src/compositor/main.ts'], ['prelude', 'src/stage/prelude.ts'], ['preview', 'src/preview/client.ts']]) {
  await build({
    bundle: true, format: 'iife', platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': 'document.baseURI' }, entryPoints: [join(root, source)], outfile: join(dist, 'pages', `${name}.js`),
  });
}
await build({
  bundle: true, platform: 'neutral', format: 'esm', target: 'es2023', jsx: 'automatic',
  entryPoints: [join(root, 'src/index.ts')], outfile: join(dist, 'index.mjs'), external: ['react', 'react/*', 'react-dom'],
});

// TypeScript 7 does not export its bin/ files as subpaths; its package.json says where tsc is.
const manifest = createRequire(import.meta.url).resolve('typescript/package.json');
const tsc = join(dirname(manifest), JSON.parse(readFileSync(manifest, 'utf8')).bin.tsc);
execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.build.json'), '--outDir', join(dist, 'types')], { stdio: 'inherit' });

writeFileSync(join(dist, 'THIRD-PARTY.txt'), `Code of these packages is part of the files in this folder.\n\n${[...inside].sort().map((folder) => {
  const { name, version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  const text = readdirSync(folder).find((file) => /^licen[cs]e/i.test(file));
  return `==== ${name} ${version} (${license}) ====\n\n${text && existsSync(join(folder, text)) ? readFileSync(join(folder, text), 'utf8').trim() : `Licence: ${license}`}\n`;
}).join('\n')}`);

const filesIn = (folder) => (existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => relative(folder, join(e.parentPath, e.name))) : []);
/** On Windows a file that is being read just now cannot be replaced: tried again for a moment. */
async function put(file) {
  mkdirSync(dirname(join(target, file)), { recursive: true });
  for (let tries = 0; ; tries++) {
    try { return renameSync(join(dist, file), join(target, file)); } catch (error) { if (tries >= 40) throw error; await wait(50); }
  }
}
const made = filesIn(dist);
// What the programs load goes in before the programs themselves.
const programs = made.filter((file) => /^(cli|node|index|mixer|kiln|edit|score)\.mjs$/.test(file));
for (const file of [...made.filter((f) => !programs.includes(f)), ...programs]) await put(file);
const stale = filesIn(target).filter((file) => !made.includes(file));
if (stale.length) {
  await wait(1000); // for one that started on the last build
  for (const file of stale) rmSync(join(target, file), { force: true });
}
console.log(`Built ${target}`);
