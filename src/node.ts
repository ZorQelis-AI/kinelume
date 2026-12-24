// The Node API: what the command line does, for scripts, servers and agents. Import from "kinelume/node".
//
//   import { renderVideo } from 'kinelume/node';
//   const { output } = await renderVideo('video.tsx', 'out/video.webm', { props: { name: 'Ada' }, transparent: true });
//
// Project code runs only inside the browser (the Chrome renderer sandbox), never in this Node process.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { audioChecks, checksBeforeRender, runChecks } from './checks/checks';
import { Session, SessionError, type RenderOptions, type RenderResult, type SessionOptions } from './engine/session';
import type { Finding } from './shared/types';

export { Session, SessionError, propsFindings, validateProps } from './engine/session';
export type { RenderOptions, RenderProgress, RenderResult, SessionOptions, SizeName } from './engine/session';
export { CODECS, FORMATS, OutputError, planOutput } from './engine/output';
export type { Codec, Format, OutputPlan, OutputRequest } from './engine/output';
export { runChecks } from './checks/checks';
export { startPreview, type Preview, type PreviewOptions } from './engine/preview';
export { viewModel, type ModelView, type ViewModelOptions } from './engine/modelview';
export type { ModelReport, PartReport } from './shared/types';
export type { Finding } from './shared/types';
export type { Props } from './index';

export interface RenderVideoOptions extends Omit<SessionOptions, 'transparent'>, RenderOptions {
  /** Run the checks first and refuse to render on errors (default true), like `kinelume render`. */
  check?: boolean;
  /** Render even when the checks find errors. */
  force?: boolean;
}

/** Opens the video, checks it, renders it and closes it. Throws SessionError (with findings) when checks fail. */
export async function renderVideo(entry: string, out: string, options: RenderVideoOptions = {}): Promise<RenderResult & { findings: Finding[] }> {
  const { check = true, force = false, signal, onProgress, format, codec, transparent, crf, bitrate, ...session } = options;
  signal?.throwIfAborted();
  const video = await Session.open(entry, { ...session, transparent });
  try {
    const findings = check ? await checksBeforeRender(video) : video.findings;
    const errors = findings.filter((f) => f.level === 'error');
    if (errors.length && !force) throw new SessionError(errors, 'Fix these errors, or pass force: true to render anyway.');
    const result = await video.render(out, { signal, onProgress, format, codec, transparent, crf, bitrate, encoder: session.encoder });
    // By now the soundtrack is done, so what there is to say about it is known.
    const sound = check ? (await audioChecks(video)).filter((f) => !findings.some((g) => g.code === f.code)) : [];
    return { ...result, findings: [...findings, ...sound] };
  } finally {
    await video.close();
  }
}

/** One frame as a PNG file (or, without `out`, as a Buffer). `at` is in seconds. */
export async function renderStill(entry: string, at: number, out?: string, options: Omit<SessionOptions, 'transparent'> & { transparent?: boolean } = {}): Promise<Buffer> {
  const video = await Session.open(entry, options);
  try {
    const png = await video.png(Math.max(0, Math.min(video.frames - 1, Math.round(at * video.doc.fps))));
    if (out) {
      await mkdir(dirname(resolve(out)), { recursive: true });
      await writeFile(out, png);
    }
    return png;
  } finally {
    await video.close();
  }
}

/** The checker on its own: every finding, errors first. */
export async function checkVideo(entry: string, options: Omit<SessionOptions, 'transparent'> = {}): Promise<Finding[]> {
  const video = await Session.open(entry, { ...options, cache: options.cache ?? true });
  try {
    return await runChecks(video);
  } finally {
    await video.close();
  }
}
