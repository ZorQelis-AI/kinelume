#!/usr/bin/env node
// Runs the built command line (dist/cli.mjs). In a checkout (tests/ present) where src/ has changed since the last
// build, runs the TypeScript sources instead, so a developer never runs stale code. An installed package always
// runs dist/: installers do not keep file times in order.
import { existsSync, readdirSync, statSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

nodeModule.enableCompileCache?.(); // Node keeps the compiled code: the next start is shorter

const root = fileURLToPath(new URL('..', import.meta.url));
const built = join(root, 'dist', 'cli.mjs');

function newestSource(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestSource(path) : statSync(path).mtimeMs);
  }
  return newest;
}

const checkout = existsSync(join(root, 'tests')) && existsSync(join(root, 'src'));
const fresh = existsSync(built) && (!checkout || statSync(built).mtimeMs >= newestSource(join(root, 'src')));
if (fresh) {
  await import(pathToFileURL(built).href);
} else {
  let register;
  try {
    ({ register } = await import('tsx/esm/api'));
  } catch {
    console.error(existsSync(built)
      ? 'kinelume: src/ is newer than dist/ and tsx is not installed; run "pnpm build" (or "npm run build").'
      : 'kinelume: dist/ is missing; run "pnpm build" (or "npm run build") in the KineLume folder.');
    process.exit(1);
  }
  register();
  await import(pathToFileURL(join(root, 'src', 'cli.ts')).href);
}
