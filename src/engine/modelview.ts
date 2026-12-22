// Looks at one Kiln model by itself: a sheet with views from all sides, what it is made of, what is wrong with it, and
// the model as a GLB file. The model is built in the browser, as in a video, and drawn by the same renderer.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import type { Browser } from 'puppeteer-core';
import type { Anim } from '../shared/anim';
import type { Finding, ModelReport, VideoDoc } from '../shared/types';
import { defineTheme } from '../authoring/theme';
import { closeBrowser, launch, type GlMode } from './browser';
import { bundlePages, bundleWorld, BuildError, projectRoot } from './bundle';
import { CompositorPage } from './compositor';
import { SessionError } from './errors';
import { openPage, until } from './page';
import { FRAMEWORK_MODULES } from './paths';
import { contained, serve } from './server';

export interface ViewModelOptions {
  /** Plain JSON for the model. */
  props?: unknown;
  /** Leave out the pictures (faster). */
  sheet?: boolean;
  /** Also make a GLB file. */
  glb?: boolean;
  /** Width of one view in pixels (default 640). */
  size?: number;
  gl?: GlMode;
  allowPaths?: string[];
  log?: (message: string) => void;
}

export interface ModelView {
  report: ModelReport;
  /** What is wrong with it, and anything its code did that can make renders differ. */
  findings: Finding[];
  /** PNG: six views. */
  sheet: Buffer | null;
  glb: Buffer | null;
}

/** Where the camera stands, seen from the middle of the model. */
const VIEWS: [label: string, from: [number, number, number]][] = [
  ['front right', [0.75, 0.5, 1]], ['front', [0, 0, 1]], ['right', [1, 0, 0]],
  ['back left, from below', [-0.75, -0.35, -1]], ['back', [0, 0, -1]], ['top', [0, 1, 1e-3]],
];
const FOV = 26;
const ASPECT = 4 / 3;

/** The folder a model's paths start from: the nearest one with a video in it, else its own. */
function homeOf(file: string) {
  const top = projectRoot(dirname(file));
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (['video.tsx', 'index.tsx', 'video.jsx', 'index.jsx'].some((name) => existsSync(join(dir, name)))) return dir;
    if (dir === top || dirname(dir) === dir || relative(top, dir).startsWith('..')) return dirname(file);
  }
}

/** Points a camera at a box from a direction, just far enough away to see all of it. */
function frame([w, h, d]: number[], direction: [number, number, number]) {
  const unit = (v: number[]) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
  const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const back = unit(direction);
  const right = unit(cross([0, 1, 0], back));
  const up = cross(back, right);
  const tall = Math.tan((FOV * Math.PI) / 360);
  let distance = 0;
  for (const x of [-w! / 2, w! / 2]) for (const y of [-h! / 2, h! / 2]) for (const z of [-d! / 2, d! / 2]) {
    const corner = [x, y, z];
    distance = Math.max(distance, dot(corner, back) + Math.max(Math.abs(dot(corner, right)) / (tall * ASPECT), Math.abs(dot(corner, up)) / tall));
  }
  return back.map((c) => c * distance * 1.12);
}

function sheetDocument(src: string, props: unknown, report: ModelReport, size: number): VideoDoc {
  const theme = defineTheme({ name: 'model', colors: { bg: '#34373d', accent: '#dfe8f5', accent2: '#fff1de' }, effects: {} });
  // Every model is shown at the same size, whatever its units.
  const scale = 4 / (Math.hypot(...report.size) || 1);
  const box = report.size.map((v) => v * scale);
  const eyes = VIEWS.map(([, from]) => frame(box, from));
  const keyed = (k: number): Anim => ({ keys: eyes.map((eye, i) => [i, eye[k]!, 'linear']) }) as Anim;
  const middle = (k: 0 | 1 | 2) => -((report.min[k] + report.max[k]) / 2) * scale;
  const count = VIEWS.length;
  return {
    width: size, height: Math.round(size / ASPECT / 2) * 2, fps: 1, duration: count, theme, audio: [], cues: {},
    scenes: [{
      id: 'views', start: 0, duration: count, first: 0, frames: count, transition: null, effects: {}, camera: {},
      layers: [{
        kind: '3d', id: 'model', spec: {
          camera: { position: [keyed(0), keyed(1), keyed(2)], target: [0, 0, 0], fov: FOV, aperture: 0 },
          lighting: 'soft', ground: -box[1]! / 2, samples: 16, at: 0,
          look: { tonemap: 'neutral', exposure: 0, glow: 0.02, flare: 0, streak: 0, ao: 0.45, aoRadius: 0.25 },
          objects: [{ type: 'model', src, props, parts: {}, materials: {}, position: [middle(0), middle(1), middle(2)], rotation: [0, 0, 0], scale }],
        },
      }],
    }],
  };
}

/** From this many triangles on, a model slows drawing down. */
export const HEAVY = 300_000;

/** Problems of a model as findings. */
export function modelFindings(src: string, report: ModelReport): Finding[] {
  const out = report.problems.map(({ part, message, fix }): Finding => ({ level: 'warning', code: 'model-defect', element: `${src} ${part}`, message, fix }));
  if (report.triangles > HEAVY) {
    const [largest] = [...report.parts].sort((a, b) => b.triangles * b.copies - a.triangles * a.copies);
    out.push({
      level: 'warning', code: 'heavy-model', element: src, message: `The model has ${report.triangles} triangles, ${largest!.triangles * largest!.copies} of them in "${largest!.name}".`,
      fix: 'Use fewer segments or less detail, or .simplify(tolerance).',
    });
  }
  return out;
}

/** Builds a model file and looks at it from all sides. Throws SessionError when it cannot be built. */
export async function viewModel(path: string, options: ViewModelOptions = {}): Promise<ModelView> {
  const file = resolve(path);
  if (!existsSync(file)) throw new Error(`No such file: ${file}`);
  const project = homeOf(file);
  const src = relative(project, file).replace(/\\/g, '/');
  const { props = {}, sheet: draw = true, glb = false, size = 640, gl, allowPaths, log = () => {} } = options;
  if (!(size >= 160 && size <= 2048)) throw new Error(`size must be from 160 to 2048, not ${size}.`);
  const work = await mkdtemp(join(tmpdir(), 'kinelume-model-'));
  const findings: Finding[] = [];
  const note = (finding: Finding) => { if (findings.length < 100) findings.push(finding); };
  let server: Awaited<ReturnType<typeof serve>> | null = null;
  let browser: Promise<Browser> | null = null;
  try {
    if (!await contained(project, src)) throw new Error(`${file} is not a project file.`);
    browser = launch({ gpu: true, gl });
    browser.catch(() => {});
    const [{ code, findings: notes }] = await Promise.all([bundleWorld(project, src, file, { allowPaths, model: true }), bundlePages(work)]);
    notes.forEach(note);
    const script = `model-${randomBytes(4).toString('hex')}.js`;
    await writeFile(join(work, script), code);
    server = await serve({ project, build: work, cache: work, segments: work, modules: [join(project, 'node_modules'), ...FRAMEWORK_MODULES] });
    const page = await openPage(await browser, `${server.url}/comp.html`, { note, log });
    await until(page, 'typeof window.__setup === "function"');
    await page.addScriptTag({ url: `/build/${script}` });
    const made = (await page.evaluate((s, p, g) => (window as any).__inspectModel(s, p, g), src, props as never, glb).catch((error: Error) => {
      throw new SessionError([...findings, { level: 'error', code: 'model', element: src, message: error.message.split('\n')[0]!, fix: 'Check the model file and the paths it loads.' }]);
    })) as { report: ModelReport; glb: string | null };
    findings.push(...modelFindings(src, made.report));
    let sheet: Buffer | null = null;
    if (draw && made.report.triangles) {
      const doc = sheetDocument(src, props, made.report, size);
      const comp = await CompositorPage.create(page, page.browser(), doc, { scale: 1, motionBlur: 1, token: server.token, transparent: false }, [], () => findings);
      await comp.load(0, [], [0]);
      for (const [i, [label]] of VIEWS.entries()) {
        await comp.renderFrame(i);
        await comp.tile(i, VIEWS.length, 3, size, label);
      }
      await comp.check();
      sheet = await comp.sheet();
    }
    return { report: made.report, findings, sheet, glb: made.glb === null ? null : Buffer.from(made.glb, 'base64') };
  } catch (error) {
    if (error instanceof BuildError) throw new SessionError(error.findings);
    throw error;
  } finally {
    await Promise.allSettled([browser?.then(closeBrowser), server?.close()]);
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}
