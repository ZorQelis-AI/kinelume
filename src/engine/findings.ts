// What is wrong with a Kiln model, as findings. Apart from modelview.ts, which needs the browser.
import type { Finding, ModelReport } from '../shared/types';

/** From this many triangles on, a model slows drawing down. */
export const HEAVY = 300_000;

/** Problems of a model as findings. A part that is not drawn at all is an error; the others are seen, but not as they should be. */
export function modelFindings(src: string, report: ModelReport): Finding[] {
  const out = report.problems.map(({ part, message, fix }): Finding => ({ level: /not numbers|no triangles/.test(message) ? 'error' : 'warning', code: 'model-defect', element: `${src} ${part}`, message, fix }));
  if (report.triangles > HEAVY) {
    const [largest] = [...report.parts].sort((a, b) => b.triangles * b.copies - a.triangles * a.copies);
    out.push({
      level: 'warning', code: 'heavy-model', element: src, message: `The model has ${report.triangles} triangles, ${largest!.triangles * largest!.copies} of them in "${largest!.name}".`,
      fix: 'Use fewer segments or less detail, or .simplify(tolerance).',
    });
  }
  return out;
}
