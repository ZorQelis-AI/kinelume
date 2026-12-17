#!/usr/bin/env node
// Builds dist/: the command line and the Node API as plain JavaScript (no TypeScript at launch), the authoring API
// for tools that import "kinelume" outside KineLume's own bundler, and type declarations for editors.
// The browser pages (stage runtime, compositor) are still bundled from src/ at render time, with the project's code.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });

const node = { bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external', logLevel: 'warning', sourcemap: 'linked' };
await esbuild.build({ ...node, entryPoints: [join(root, 'src/cli.ts')], outfile: join(dist, 'cli.mjs') });
await esbuild.build({ ...node, entryPoints: [join(root, 'src/node.ts')], outfile: join(dist, 'node.mjs') });
await esbuild.build({
  bundle: true, platform: 'neutral', format: 'esm', target: 'es2023', jsx: 'automatic', logLevel: 'warning',
  entryPoints: [join(root, 'src/index.ts')], outfile: join(dist, 'index.mjs'), external: ['react', 'react/*', 'react-dom'],
});

// TypeScript 7 does not export its bin/ files as subpaths; its package.json says where tsc is.
const manifest = createRequire(import.meta.url).resolve('typescript/package.json');
const tsc = join(dirname(manifest), JSON.parse(readFileSync(manifest, 'utf8')).bin.tsc);
execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.build.json')], { stdio: 'inherit' });
console.log(`Built ${dist}`);
