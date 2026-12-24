// Builds a Kiln model in this process, without a browser: ten times faster to start than Chrome, and without its sandbox.
// Only for files that whoever runs KineLume wrote or has read (`kinelume model --trust`); everything else is built by
// modelview.ts, in the page.
import { existsSync, readFileSync, statSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineTheme } from '../authoring/theme';
import type { ModelReport } from '../shared/types';
import type { FileKind, FileOptions } from '../kiln/files';
import { FRAMEWORK, packageDir } from './paths';

type Kiln = typeof import('../kiln/index');

const KILN = join(FRAMEWORK, 'dist/kiln.mjs');

let hooked = false;
/** Lets a model file import what it imports in a video: Kiln, three.js, and its own neighbours without their endings. */
function hook() {
  if (hooked) return;
  const { registerHooks } = nodeModule as unknown as { registerHooks?: (hooks: { resolve: (specifier: string, context: { parentURL?: string }, next: (s: string, c?: unknown) => { url: string }) => { url: string; format?: string; shortCircuit?: boolean } }) => void };
  if (!existsSync(KILN)) throw new Error('dist/kiln.mjs is missing: run "pnpm build" in the KineLume folder.');
  if (!registerHooks) throw new Error('--trust needs Node 22.15 or newer (or 23.5). Leave it out: the model is then built in Chrome.');
  hooked = true;
  const at = (path: string) => ({ url: pathToFileURL(path).href, format: /\.[cm]?ts$/.test(path) ? 'module-typescript' : 'module', shortCircuit: true });
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'kinelume/kiln') return at(KILN);
      if (specifier.startsWith('file:') && /\.[cm]?ts$/.test(specifier)) return at(fileURLToPath(specifier));
      if (specifier === 'three') return at(join(packageDir('three'), 'build/three.module.js'));
      if (/^\.\.?\//.test(specifier) && !extname(specifier) && context.parentURL?.startsWith('file:')) {
        const path = resolve(dirname(fileURLToPath(context.parentURL)), specifier);
        for (const more of ['.ts', '.js', '.mjs', '/index.ts', '/index.js']) if (existsSync(path + more) && statSync(path + more).isFile()) return at(path + more);
      }
      return next(specifier, context);
    },
  });
}

export interface HereResult { report: ModelReport; file: Uint8Array | null; mtl: Uint8Array | null }

export async function buildHere(path: string, { props = {}, kind, ...options }: FileOptions & { props?: unknown; kind?: FileKind; materials?: string } = {}): Promise<HereResult> {
  hook();
  // By the name that the model uses, so that both have the same copy of Kiln.
  const own: string = 'kinelume/kiln', file = resolve(path), folder = dirname(file), kiln = (await import(own)) as Kiln;
  const [{ default: made }] = await Promise.all([import(pathToFileURL(file).href), kiln.ready()]);
  const thing = await (typeof made === 'function' ? made(props, {
    theme: defineTheme({}),
    // Pictures are not part of any file that is written here.
    texture: async () => new (await import('three')).Texture(),
    json: async (name: string) => JSON.parse(readFileSync(join(folder, name), 'utf8')),
    model: async () => { throw new Error('This model takes in another model file, which needs the browser: leave out --trust.'); },
  }) : made);
  if (!thing || typeof thing !== 'object') throw new Error(`${path} must "export default defineModel(...)" and return a model, a part or a form.`);
  const obj = kind === 'obj' ? kiln.toOBJ(thing, options) : null;
  return { report: kiln.inspect(thing), file: obj ? obj.obj : kind ? kiln.toFile(thing, kind, options) : null, mtl: obj?.mtl ?? null };
}
