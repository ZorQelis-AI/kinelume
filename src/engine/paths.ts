// Where KineLume and the packages it depends on are, however it was installed: from this repository, hoisted by
// npm (dependencies beside it in the project's node_modules), nested, or linked by pnpm (.pnpm/…/node_modules).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The KineLume package folder: the nearest folder above this file whose package.json is named "kinelume". */
export const FRAMEWORK = (() => {
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest)) {
      try { if (JSON.parse(readFileSync(manifest, 'utf8')).name === 'kinelume') return dir; } catch { /* keep looking */ }
    }
    if (dirname(dir) === dir) throw new Error('KineLume cannot find its own package.json; the installation is incomplete.');
  }
})();

/** Every node_modules folder Node would search from KineLume's own folder, nearest first. */
export const FRAMEWORK_MODULES: string[] = (() => {
  const out: string[] = [];
  for (let dir = FRAMEWORK; ; dir = dirname(dir)) {
    if (!dir.endsWith('node_modules') && existsSync(join(dir, 'node_modules'))) out.push(join(dir, 'node_modules'));
    if (dirname(dir) === dir) return out;
  }
})();

const found = new Map<string, string>();

/** The folder of a package KineLume depends on, found the way Node finds it (no exports map can hide it). */
export function packageDir(name: string): string {
  let dir = found.get(name);
  if (!dir) {
    dir = FRAMEWORK_MODULES.map((modules) => join(modules, name)).find((candidate) => existsSync(join(candidate, 'package.json')));
    if (!dir) throw new Error(`KineLume needs the package "${name}", which is not installed. Run "npm install" (or "pnpm install") where KineLume is installed.`);
    found.set(name, dir);
  }
  return dir;
}
