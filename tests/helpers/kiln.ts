// Kiln for tests, with a count of the edges that no closed body has.
import { edgesOf } from '../../src/kiln/inspect';
import type { Form } from '../../src/kiln/index';

export * from '../../src/kiln/index';
/** Edges with one face, and edges with more than two or that run the wrong way. */
export const curve3Check = (f: Form) => { const e = edgesOf(f.geometry) as { open: number; tangled: number }; return { open: e.open, tangled: e.tangled }; };
