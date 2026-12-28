// The package as users install it: built, its dependencies hoisted beside it (npm's layout), used from another folder.
// Needs Chrome and FFmpeg for the last test.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { FRAMEWORK, FRAMEWORK_MODULES, packageDir } from '../src/engine/paths';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  version: string; files: string[]; dependencies: Record<string, string>;
  exports: Record<string, string | { types: string; default: string }>;
};
const folder = mkdtempSync(join(tmpdir(), 'kinelume-package-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

before(() => {
  execFileSync(process.execPath, [join(root, 'scripts/build.mjs')], { stdio: 'pipe' });
});

test('every file the exports map names is built', () => {
  for (const [entry, target] of Object.entries(manifest.exports)) {
    for (const file of typeof target === 'string' ? [target] : [target.types, target.default]) {
      assert.ok(existsSync(join(root, file)), `${entry} -> ${file}`);
    }
  }
});

test('the public type declarations need only React types, not three.js or the compositor', () => {
  const reachable = new Set<string>();
  const visit = (file: string) => {
    if (reachable.has(file) || !existsSync(file)) return;
    reachable.add(file);
    for (const m of readFileSync(file, 'utf8').matchAll(/from '([^']+)'/g)) {
      if (m[1]!.startsWith('.')) visit(resolve(dirname(file), `${m[1]}.d.ts`));
      else assert.ok(['react', 'puppeteer-core'].includes(m[1]!), `${file} imports ${m[1]}`);
    }
  };
  visit(join(root, 'dist/types/index.d.ts'));
  visit(join(root, 'dist/types/node.d.ts'));
  assert.ok(![...reachable].some((f) => f.includes('compositor')), 'no compositor types');
  assert.ok('@types/react' in manifest.dependencies, 'React types ship with the package');
});

test('the package leaves out caches, renders and tests', () => {
  for (const pattern of ['!**/.kinelume', '!**/out']) assert.ok(manifest.files.includes(pattern), pattern);
  assert.ok(!manifest.files.some((f) => f.startsWith('tests') || f.startsWith('bench')));
});

test('KineLume finds itself and its dependencies the way Node does', () => {
  assert.equal(FRAMEWORK, root);
  assert.ok(FRAMEWORK_MODULES[0] === join(root, 'node_modules'));
  assert.ok(existsSync(join(packageDir('react'), 'package.json')));
  assert.throws(() => packageDir('no-such-package-kl'), /needs the package "no-such-package-kl"/);
});

/** npm's layout: kinelume/ has no node_modules; its dependencies sit beside it. */
function hoistedInstall() {
  const project = join(folder, 'consumer');
  const modules = join(project, 'node_modules');
  const home = join(modules, 'kinelume');
  mkdirSync(home, { recursive: true });
  for (const part of ['bin', 'dist', 'src', 'package.json', 'skills']) cpSync(join(root, part), join(home, part), { recursive: true });
  for (const name of Object.keys(manifest.dependencies)) {
    mkdirSync(dirname(join(modules, name)), { recursive: true });
    symlinkSync(realpathSync(join(root, 'node_modules', name)), join(modules, name), 'junction');
  }
  return { project, cli: join(home, 'bin', 'kinelume.mjs') };
}

test('installed with hoisted dependencies, the command makes a project that type-checks and renders', { timeout: 300_000 }, () => {
  const { project, cli } = hoistedInstall();
  assert.ok(!existsSync(join(project, 'node_modules', 'kinelume', 'node_modules')));
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8', timeout: 240_000 });
  assert.equal(run('--version').stdout.trim(), manifest.version);
  const init = run('init', 'demo');
  assert.equal(init.status, 0);
  // What it tells a newcomer to type has to work in this folder.
  assert.match(init.stdout, /npx kinelume preview demo\r?\n.*npx kinelume render demo\r?\n/);
  // Editor types resolve outside the repository, from the installed package.
  const tsc = join(root, 'node_modules', 'typescript', JSON.parse(readFileSync(join(root, 'node_modules', 'typescript', 'package.json'), 'utf8')).bin.tsc);
  const types = spawnSync(process.execPath, [tsc, '-p', join(project, 'demo')], { encoding: 'utf8' });
  assert.equal(types.status, 0, types.stdout + types.stderr);
  const info = run('info', 'demo', '--json');
  assert.equal(info.status, 0, info.stderr);
  assert.equal(JSON.parse(info.stdout).frames, 540);
  // The packages are links that lead out of node_modules here, as pnpm makes them: Kiln's kernel must be found all the same.
  writeFileSync(join(project, 'demo', 'cut.ts'), "import { defineModel, finish, form, part } from 'kinelume/kiln';\nexport default defineModel(() => part(form.box(2, 1, 1).subtract(form.cylinder(0.2, 2)), finish.matte('#c96')));\n");
  const model = run('model', join('demo', 'cut.ts'), '-o', 'cut.glb', '--json');
  assert.equal(model.status, 0, model.stdout + model.stderr);
  assert.ok(existsSync(join(project, 'cut.glb')));
  // Installed, KineLume is itself inside a node_modules folder; its skill still installs whole.
  const install = spawnSync(process.execPath, [join(project, 'node_modules', 'kinelume', 'skills', 'kinelume', 'scripts', 'install.mjs'), '--target', join(folder, 'agent')], { encoding: 'utf8' });
  assert.equal(install.status, 0, install.stderr);
  for (const part of ['SKILL.md', join('references', 'api.md'), join('scripts', 'verify.mjs'), join('templates', 'starter', 'video.tsx'), '.kinelume-home']) assert.ok(existsSync(join(folder, 'agent', 'kinelume', part)), part);
});
