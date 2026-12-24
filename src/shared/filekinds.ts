/** The files a Kiln model can be written as. Apart from kiln/files.ts, which needs three.js. */
export type FileKind = 'glb' | 'stl' | 'obj' | 'ply' | '3mf';
export const FILE_KINDS: FileKind[] = ['glb', 'stl', 'obj', 'ply', '3mf'];
