// What the preview's server and page say to each other.
import type { Edit } from '../edit';
import type { Finding } from '../shared/types';

export interface PreviewState {
  /** Goes up whenever frames may look different. */
  version: number;
  busy: 'reading' | 'props' | 'scale' | null;
  /** Why the video cannot be drawn at the moment; the page keeps showing the last good frame. */
  broken: Finding[] | null;
  /** What the checks found; null while they run. */
  findings: Finding[] | null;
  name: string;
  file: string;
  scale: number;
  width: number;
  height: number;
  fps: number;
  frames: number;
  duration: number;
  sound: boolean;
  scenes: { id: string; first: number; frames: number; transition: number }[];
  cues: { name: string; time: number }[];
  /** What the video was drawn with: its defaults, with the given props over them. */
  props: Record<string, unknown>;
  /** The edit it is made from, when there is one: its file, and what undoing and redoing would do. */
  edit: { file: string; edit: Edit; undo: string | null; redo: string | null } | null;
}
export type PreviewEvent = { type: 'state'; state: PreviewState };
